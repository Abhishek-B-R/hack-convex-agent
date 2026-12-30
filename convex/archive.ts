import { v } from "convex/values";
import { internal } from "./_generated/api";
import { env, internalAction, internalMutation, internalQuery, mutation } from "./_generated/server";
import { alignHeadingLevels, archivedCopyUrl, isArchiveLookback, lookbackTarget, restoreArchivedLinks } from "../shared/archive";
import { fixtureArchivePage, FixtureFetchError } from "../shared/fixtures";
import { MAX_CHANGES_PER_WATCH, RUN_STALE_AFTER_MS } from "../shared/limits";
import { deleteOldest } from "./checker";
import { findArchivedCopy } from "./lib/archive";
import { buildChange, prepareText, type ChangeBody } from "./lib/compare";
import { userError, waitText } from "./lib/errors";
import { markSeen, requireOwnedWatch, requireOwner } from "./lib/owner";
import { takeCheckBudget } from "./lib/runs";
import { ScrapeError, scrapeMode, scrapePage } from "./lib/scrape";
import { rateLimiter } from "./rateLimits";
import { diffLineValidator, numberChangeValidator, sourceValidator } from "./schema";

/**
 * Compares the latest saved copy of a page with the Internet Archive's copy
 * from about `lookbackDays` ago, so a new watch can show what changed recently
 * without waiting for the page to change again. The result is stored as a
 * change record marked with the archive capture time.
 */
export const compare = mutation({
  args: { ownerKey: v.string(), watchId: v.string(), lookbackDays: v.number() },
  returns: v.null(),
  handler: async (ctx, args) => {
    const ownerHash = await requireOwner(args.ownerKey);
    const watch = await requireOwnedWatch(ctx, ownerHash, args.watchId);
    if (!isArchiveLookback(args.lookbackDays)) {
      throw userError("invalid_input", "Pick one of the listed dates.");
    }
    if (watch.latestSnapshotId === undefined) {
      throw userError("invalid_input", "Wait for the first copy of this page, then compare.");
    }
    const now = Date.now();
    const current = watch.archiveCompare;
    if (current?.status === "running" && now - current.startedAt < RUN_STALE_AFTER_MS) {
      throw userError("already_running", "A comparison for this page is already running.");
    }
    await markSeen(ctx, ownerHash, now);
    const perOwner = await rateLimiter.limit(ctx, "manualCheck", { key: ownerHash });
    if (!perOwner.ok) {
      throw userError("rate_limited", `Too many manual checks. Try again in ${waitText(perOwner.retryAfter)}.`);
    }
    const budget = await takeCheckBudget(ctx);
    if (!budget.ok) {
      throw userError("rate_limited", `The app has used its check budget for now. Try again in ${waitText(budget.retryAfter)}.`);
    }
    const runId = crypto.randomUUID();
    await ctx.db.patch("watches", watch._id, {
      archiveCompare: { status: "running", runId, startedAt: now, lookbackDays: args.lookbackDays },
    });
    await ctx.scheduler.runAfter(0, internal.archive.runCompare, {
      watchId: watch._id,
      runId,
      snapshotId: watch.latestSnapshotId,
      targetMs: lookbackTarget(now, args.lookbackDays),
    });
    return null;
  },
});

export const loadCompare = internalQuery({
  args: { watchId: v.id("watches"), runId: v.string(), snapshotId: v.id("snapshots") },
  returns: v.union(
    v.null(),
    v.object({ url: v.string(), snapshot: v.union(v.null(), v.object({ text: v.string(), fetchedAt: v.number() })) }),
  ),
  handler: async (ctx, { watchId, runId, snapshotId }) => {
    const watch = await ctx.db.get("watches", watchId);
    if (watch === null || watch.archiveCompare?.status !== "running" || watch.archiveCompare.runId !== runId) {
      return null;
    }
    const snapshot = await ctx.db.get("snapshots", snapshotId);
    return { url: watch.url, snapshot: snapshot === null ? null : { text: snapshot.text, fetchedAt: snapshot.fetchedAt } };
  },
});

export const runCompare = internalAction({
  args: { watchId: v.id("watches"), runId: v.string(), snapshotId: v.id("snapshots"), targetMs: v.number() },
  returns: v.null(),
  handler: async (ctx, { watchId, runId, snapshotId, targetMs }) => {
    const run = await ctx.runQuery(internal.archive.loadCompare, { watchId, runId, snapshotId });
    if (run === null) {
      return null;
    }
    const fail = async (message: string) => {
      await ctx.runMutation(internal.archive.recordCompare, { watchId, runId, outcome: { kind: "error", message } });
    };
    if (run.snapshot === null) {
      await fail("The saved copy was replaced while comparing. Try again.");
      return null;
    }

    let archived: { markdown: string; capturedAt: number; source: "firecrawl" | "fixture" };
    try {
      archived = await readArchivedCopy(run.url, targetMs, run.snapshot.fetchedAt);
    } catch (error) {
      if (error instanceof NoArchivedCopy) {
        await fail(error.message);
        return null;
      }
      if (error instanceof ScrapeError) {
        await fail(error.transient ? `${error.message} Try again in a few minutes.` : error.message);
        return null;
      }
      await fail("Something went wrong while comparing with the archived copy.");
      throw error;
    }

    // Undo what reading the copy through web.archive.org changed, so only
    // edits to the page itself show up as changes.
    const newerLines = prepareText(run.snapshot.text).lines;
    const olderLines = alignHeadingLevels(prepareText(restoreArchivedLinks(archived.markdown, run.url)).lines, newerLines);
    const older = { text: olderLines.join("\n") };
    const identical = older.text === newerLines.join("\n");
    await ctx.runMutation(internal.archive.recordCompare, {
      watchId,
      runId,
      outcome: {
        kind: "done",
        capturedAt: archived.capturedAt,
        toSnapshotId: snapshotId,
        source: archived.source,
        change: identical ? null : buildChange(older.text, newerLines),
      },
    });
    return null;
  },
});

class NoArchivedCopy extends Error {}

async function readArchivedCopy(
  url: string,
  target: number,
  latestCopyAt: number,
): Promise<{ markdown: string; capturedAt: number; source: "firecrawl" | "fixture" }> {
  if (scrapeMode(env.FIRECRAWL_API_KEY) === "fixture") {
    // Demo mode never calls the archive: a labelled synthetic older copy stands in.
    try {
      return { markdown: fixtureArchivePage(url).markdown, capturedAt: target, source: "fixture" };
    } catch (error) {
      if (error instanceof FixtureFetchError) {
        throw new ScrapeError(error.message, false);
      }
      throw error;
    }
  }
  const copy = await findArchivedCopy(url, target);
  if (copy === null) {
    throw new NoArchivedCopy("The Internet Archive has no saved copy of this page to compare with.");
  }
  if (copy.capturedAt >= latestCopyAt) {
    // The archive returns the capture closest to the date asked for, which can
    // be newer than our copy. Diffing it would show the changes backwards.
    throw new NoArchivedCopy(
      "The Internet Archive's nearest copy is newer than the latest copy saved here, so there is nothing older to compare with. Try an earlier date.",
    );
  }
  const page = await scrapePage(archivedCopyUrl(copy.timestamp, url), 0, {
    apiKey: env.FIRECRAWL_API_KEY,
    apiUrl: env.FIRECRAWL_API_URL,
  });
  return { markdown: page.markdown, capturedAt: copy.capturedAt, source: page.source };
}

const changeBodyValidator = v.object({
  added: v.number(),
  removed: v.number(),
  lines: v.array(diffLineValidator),
  numberChanges: v.array(numberChangeValidator),
  approximate: v.boolean(),
  truncated: v.boolean(),
});

export const recordCompare = internalMutation({
  args: {
    watchId: v.id("watches"),
    runId: v.string(),
    outcome: v.union(
      v.object({ kind: v.literal("error"), message: v.string() }),
      v.object({
        kind: v.literal("done"),
        capturedAt: v.number(),
        toSnapshotId: v.id("snapshots"),
        source: sourceValidator,
        change: v.union(v.null(), changeBodyValidator),
      }),
    ),
  },
  returns: v.null(),
  handler: async (ctx, { watchId, runId, outcome }) => {
    const watch = await ctx.db.get("watches", watchId);
    if (watch === null || watch.archiveCompare?.status !== "running" || watch.archiveCompare.runId !== runId) {
      return null;
    }
    const now = Date.now();
    if (outcome.kind === "error") {
      await ctx.db.patch("watches", watchId, { archiveCompare: { status: "error", finishedAt: now, message: outcome.message } });
      return null;
    }
    let storedChanges = watch.storedChanges;
    if (outcome.change !== null) {
      const change: ChangeBody = outcome.change;
      await ctx.db.insert("changes", {
        watchId,
        detectedAt: now,
        toSnapshotId: outcome.toSnapshotId,
        archivedAt: outcome.capturedAt,
        source: outcome.source,
        ...change,
      });
      storedChanges++;
      if (storedChanges > MAX_CHANGES_PER_WATCH) {
        storedChanges -= await deleteOldest(ctx, "changes", watchId, storedChanges - MAX_CHANGES_PER_WATCH);
      }
    }
    await ctx.db.patch("watches", watchId, {
      storedChanges,
      archiveCompare: { status: "done", finishedAt: now, capturedAt: outcome.capturedAt, identical: outcome.change === null },
    });
    return null;
  },
});
