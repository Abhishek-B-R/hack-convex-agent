import { v } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { env, internalAction, internalMutation, internalQuery, type MutationCtx } from "./_generated/server";
import { compactDiff, diffLines, normalizeLines } from "../shared/diff";
import {
  INACTIVE_AFTER_MS,
  MAX_CHANGES_PER_WATCH,
  MAX_CONSECUTIVE_FAILURES,
  MAX_DIFF_LINE_CHARS,
  MAX_DIFF_LINES_STORED,
  MAX_SNAPSHOT_CHARS,
  MAX_SNAPSHOTS_PER_WATCH,
  RETRY_DELAYS_MS,
  RUN_STALE_AFTER_MS,
} from "../shared/limits";
import { findNumberChanges } from "../shared/numbers";
import { sha256Hex } from "../shared/ownerKey";
import { safeSlice } from "../shared/text";
import { findOwnerRecord } from "./lib/owner";
import { isRunActive, startRun, takeCheckBudget } from "./lib/runs";
import { ScrapeError, scrapePage } from "./lib/scrape";
import { diffLineValidator, numberChangeValidator, sourceValidator } from "./schema";

/** Watches started per dispatcher pass; any backlog is picked up straight after. */
const DISPATCH_BATCH = 25;
const MINUTE_MS = 60_000;

/**
 * Runs every few minutes (see crons.ts): starts checks that are due and
 * clears runs that never reported back.
 */
export const dispatchDue = internalMutation({
  args: {},
  returns: v.object({ started: v.number(), deferred: v.number(), recovered: v.number(), paused: v.number() }),
  handler: async (ctx) => {
    const now = Date.now();
    const recovered = await recoverStaleRuns(ctx, now);

    const due = await ctx.db
      .query("watches")
      .withIndex("by_due", (q) => q.eq("paused", false).lte("nextCheckAt", now))
      .take(DISPATCH_BATCH);

    let started = 0;
    let deferred = 0;
    let paused = 0;
    for (const watch of due) {
      const owner = await findOwnerRecord(ctx, watch.ownerHash);
      if (owner === null || now - owner.lastSeenAt > INACTIVE_AFTER_MS) {
        // Nobody has opened these pages for a long time: stop spending the shared budget.
        await ctx.db.patch("watches", watch._id, { paused: true, pausedReason: "inactive" });
        paused++;
        continue;
      }
      if (isRunActive(watch, now)) {
        await ctx.db.patch("watches", watch._id, { nextCheckAt: now + watch.intervalMinutes * MINUTE_MS });
        continue;
      }
      const budget = await takeCheckBudget(ctx);
      if (!budget.ok) {
        // Out of budget: try again once the window allows, at least 15 minutes out.
        await ctx.db.patch("watches", watch._id, {
          nextCheckAt: now + Math.max(budget.retryAfter, 15 * MINUTE_MS),
        });
        deferred++;
        continue;
      }
      await ctx.db.patch("watches", watch._id, { nextCheckAt: now + watch.intervalMinutes * MINUTE_MS });
      await startRun(ctx, watch, now);
      started++;
    }

    if (due.length === DISPATCH_BATCH && started + paused > 0) {
      await ctx.scheduler.runAfter(0, internal.checker.dispatchDue, {});
    }
    if (started > 0 || deferred > 0 || recovered > 0 || paused > 0) {
      console.log(`dispatchDue: started=${started} deferred=${deferred} recovered=${recovered} paused=${paused}`);
    }
    return { started, deferred, recovered, paused };
  },
});

async function recoverStaleRuns(ctx: MutationCtx, now: number): Promise<number> {
  const stale = await ctx.db
    .query("watches")
    .withIndex("by_run_started", (q) => q.gt("runStartedAt", 0).lt("runStartedAt", now - RUN_STALE_AFTER_MS))
    .take(DISPATCH_BATCH);
  for (const watch of stale) {
    await applyFailure(ctx, watch, "The check did not finish in time and was stopped.", now);
  }
  return stale.length;
}

/** What a run needs to know, or null when the run has been superseded. */
export const loadRun = internalQuery({
  args: { watchId: v.id("watches"), runId: v.string() },
  returns: v.union(
    v.null(),
    v.object({
      url: v.string(),
      checkCount: v.number(),
      previous: v.union(v.null(), v.object({ id: v.id("snapshots"), text: v.string(), contentHash: v.string() })),
    }),
  ),
  handler: async (ctx, { watchId, runId }) => {
    const watch = await ctx.db.get("watches", watchId);
    if (watch === null || watch.activeRunId !== runId) {
      return null;
    }
    const snapshot = watch.latestSnapshotId === undefined ? null : await ctx.db.get("snapshots", watch.latestSnapshotId);
    return {
      url: watch.url,
      checkCount: watch.checkCount,
      previous: snapshot === null ? null : { id: snapshot._id, text: snapshot.text, contentHash: snapshot.contentHash },
    };
  },
});

/** Fetches the page, compares it with the latest snapshot and records the result. */
export const runCheck = internalAction({
  args: { watchId: v.id("watches"), runId: v.string(), attempt: v.number() },
  returns: v.null(),
  handler: async (ctx, { watchId, runId, attempt }) => {
    const run = await ctx.runQuery(internal.checker.loadRun, { watchId, runId });
    if (run === null) {
      return null;
    }

    let page;
    try {
      page = await scrapePage(run.url, run.checkCount, {
        apiKey: env.FIRECRAWL_API_KEY,
        apiUrl: env.FIRECRAWL_API_URL,
      });
    } catch (error) {
      if (error instanceof ScrapeError) {
        const delay = RETRY_DELAYS_MS[attempt];
        if (error.transient && delay !== undefined) {
          await ctx.runMutation(internal.checker.scheduleRetry, {
            watchId,
            runId,
            attempt: attempt + 1,
            delayMs: delay,
          });
          console.warn(`runCheck ${watchId}: transient failure, retry ${attempt + 1}: ${error.message}`);
        } else {
          await ctx.runMutation(internal.checker.recordFailure, { watchId, runId, message: error.message });
        }
        return null;
      }
      await ctx.runMutation(internal.checker.recordFailure, {
        watchId,
        runId,
        message: "Something went wrong while checking this page.",
      });
      throw error;
    }

    const cappedText = safeSlice(page.markdown, MAX_SNAPSHOT_CHARS);
    const lines = normalizeLines(cappedText);
    const text = lines.join("\n");
    const contentHash = await sha256Hex(text);
    const snapshot = {
      contentHash,
      text,
      truncated: cappedText.length < page.markdown.length,
      title: page.title,
      source: page.source,
    };

    if (run.previous !== null && run.previous.contentHash === contentHash) {
      await ctx.runMutation(internal.checker.recordResult, {
        watchId,
        runId,
        baseSnapshotId: run.previous.id,
        snapshot: null,
        change: null,
      });
      return null;
    }

    let change = null;
    if (run.previous !== null) {
      const diff = diffLines(normalizeLines(run.previous.text), lines);
      const compact = compactDiff(diff.ops, {
        context: 2,
        maxLines: MAX_DIFF_LINES_STORED,
        maxLineChars: MAX_DIFF_LINE_CHARS,
      });
      change = {
        added: compact.added,
        removed: compact.removed,
        lines: compact.lines,
        numberChanges: findNumberChanges(diff.ops),
        approximate: diff.approximate,
        truncated: compact.truncated,
      };
    }
    await ctx.runMutation(internal.checker.recordResult, {
      watchId,
      runId,
      baseSnapshotId: run.previous?.id ?? null,
      snapshot,
      change,
    });
    return null;
  },
});

export const scheduleRetry = internalMutation({
  args: { watchId: v.id("watches"), runId: v.string(), attempt: v.number(), delayMs: v.number() },
  returns: v.null(),
  handler: async (ctx, { watchId, runId, attempt, delayMs }) => {
    const watch = await ctx.db.get("watches", watchId);
    if (watch === null || watch.activeRunId !== runId) {
      return null;
    }
    // Keep the run from being swept as stale while it waits for the retry.
    await ctx.db.patch("watches", watchId, { runStartedAt: Date.now() + delayMs });
    await ctx.scheduler.runAfter(delayMs, internal.checker.runCheck, { watchId, runId, attempt });
    return null;
  },
});

export const recordFailure = internalMutation({
  args: { watchId: v.id("watches"), runId: v.string(), message: v.string() },
  returns: v.null(),
  handler: async (ctx, { watchId, runId, message }) => {
    const watch = await ctx.db.get("watches", watchId);
    if (watch === null || watch.activeRunId !== runId) {
      return null;
    }
    await applyFailure(ctx, watch, message, Date.now());
    return null;
  },
});

async function applyFailure(ctx: MutationCtx, watch: Doc<"watches">, message: string, now: number): Promise<void> {
  const failures = watch.consecutiveFailures + 1;
  const pause = failures >= MAX_CONSECUTIVE_FAILURES && !watch.paused;
  await ctx.db.patch("watches", watch._id, {
    activeRunId: undefined,
    runStartedAt: undefined,
    lastCheckedAt: now,
    lastResult: "error",
    lastError: message,
    consecutiveFailures: failures,
    ...(pause ? { paused: true, pausedReason: "failures" as const } : {}),
  });
}

export const recordResult = internalMutation({
  args: {
    watchId: v.id("watches"),
    runId: v.string(),
    baseSnapshotId: v.union(v.null(), v.id("snapshots")),
    snapshot: v.union(
      v.null(),
      v.object({
        contentHash: v.string(),
        text: v.string(),
        truncated: v.boolean(),
        title: v.string(),
        source: sourceValidator,
      }),
    ),
    change: v.union(
      v.null(),
      v.object({
        added: v.number(),
        removed: v.number(),
        lines: v.array(diffLineValidator),
        numberChanges: v.array(numberChangeValidator),
        approximate: v.boolean(),
        truncated: v.boolean(),
      }),
    ),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    const watch = await ctx.db.get("watches", args.watchId);
    if (watch === null || watch.activeRunId !== args.runId) {
      return null;
    }
    const now = Date.now();
    const cleared = { activeRunId: undefined, runStartedAt: undefined, lastCheckedAt: now, lastError: undefined, consecutiveFailures: 0 };

    if ((watch.latestSnapshotId ?? null) !== args.baseSnapshotId) {
      // Another run stored a newer snapshot after this one loaded its base.
      await ctx.db.patch("watches", watch._id, { activeRunId: undefined, runStartedAt: undefined });
      return null;
    }

    if (args.snapshot === null) {
      await ctx.db.patch("watches", watch._id, {
        ...cleared,
        lastResult: "unchanged",
        checkCount: watch.checkCount + 1,
      });
      return null;
    }

    const snapshotId = await ctx.db.insert("snapshots", {
      watchId: watch._id,
      ownerHash: watch.ownerHash,
      fetchedAt: now,
      ...args.snapshot,
    });
    let storedSnapshots = watch.storedSnapshots + 1;
    if (storedSnapshots > MAX_SNAPSHOTS_PER_WATCH) {
      storedSnapshots -= await deleteOldest(ctx, "snapshots", watch._id, storedSnapshots - MAX_SNAPSHOTS_PER_WATCH);
    }

    let storedChanges = watch.storedChanges;
    let changeCount = watch.changeCount;
    const recordChange = args.change !== null && args.baseSnapshotId !== null;
    if (args.change !== null && args.baseSnapshotId !== null) {
      await ctx.db.insert("changes", {
        watchId: watch._id,
        detectedAt: now,
        fromSnapshotId: args.baseSnapshotId,
        toSnapshotId: snapshotId,
        source: args.snapshot.source,
        ...args.change,
      });
      storedChanges++;
      changeCount++;
      if (storedChanges > MAX_CHANGES_PER_WATCH) {
        storedChanges -= await deleteOldest(ctx, "changes", watch._id, storedChanges - MAX_CHANGES_PER_WATCH);
      }
    }

    await ctx.db.patch("watches", watch._id, {
      ...cleared,
      lastResult: recordChange ? "changed" : "baseline",
      checkCount: watch.checkCount + 1,
      changeCount,
      storedSnapshots,
      storedChanges,
      latestSnapshotId: snapshotId,
      latestSource: args.snapshot.source,
      ...(recordChange ? { lastChangeAt: now } : {}),
    });
    return null;
  },
});

async function deleteOldest(
  ctx: MutationCtx,
  table: "snapshots" | "changes",
  watchId: Id<"watches">,
  count: number,
): Promise<number> {
  const oldest = await ctx.db
    .query(table)
    .withIndex("by_watch", (q) => q.eq("watchId", watchId))
    .order("asc")
    .take(count);
  for (const doc of oldest) {
    await ctx.db.delete(table, doc._id);
  }
  return oldest.length;
}
