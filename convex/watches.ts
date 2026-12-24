import { v, type Infer } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc } from "./_generated/dataModel";
import { mutation, query } from "./_generated/server";
import { isCheckInterval, MAX_LABEL_LENGTH, MAX_WATCHES_PER_OWNER } from "../shared/limits";
import { safeSlice, stripInvisible, toWellFormed } from "../shared/text";
import { checkWatchUrl, displayHost } from "../shared/url";
import { userError, waitText } from "./lib/errors";
import { findOwnedWatch, markSeen, ownerOrNull, requireOwnedWatch, requireOwner } from "./lib/owner";
import { isRunActive, startRun, takeCheckBudget } from "./lib/runs";
import { rateLimiter } from "./rateLimits";
import { pausedReasonValidator, sourceValidator } from "./schema";

const MINUTE_MS = 60_000;
const PREVIEW_CHARS = 6_000;

/** The archive comparison status as the client sees it: the run id stays on the server. */
const archiveCompareView = v.union(
  v.object({ status: v.literal("running"), startedAt: v.number(), lookbackDays: v.number() }),
  v.object({ status: v.literal("done"), finishedAt: v.number(), capturedAt: v.number(), identical: v.boolean() }),
  v.object({ status: v.literal("error"), finishedAt: v.number(), message: v.string() }),
);

function toArchiveCompareView(state: Doc<"watches">["archiveCompare"]): Infer<typeof archiveCompareView> | undefined {
  if (state === undefined) {
    return undefined;
  }
  if (state.status === "running") {
    return { status: "running", startedAt: state.startedAt, lookbackDays: state.lookbackDays };
  }
  return state;
}

export const watchView = v.object({
  _id: v.id("watches"),
  _creationTime: v.number(),
  url: v.string(),
  host: v.string(),
  label: v.string(),
  intervalMinutes: v.number(),
  paused: v.boolean(),
  pausedReason: v.optional(pausedReasonValidator),
  nextCheckAt: v.number(),
  /** Start time of the run in progress, if any (may be in the future while a retry waits). */
  runStartedAt: v.optional(v.number()),
  lastCheckedAt: v.optional(v.number()),
  lastResult: v.optional(
    v.union(v.literal("baseline"), v.literal("changed"), v.literal("unchanged"), v.literal("error")),
  ),
  lastError: v.optional(v.string()),
  lastChangeAt: v.optional(v.number()),
  consecutiveFailures: v.number(),
  checkCount: v.number(),
  changeCount: v.number(),
  latestSource: v.optional(sourceValidator),
  latestSnapshotId: v.optional(v.id("snapshots")),
  archiveCompare: v.optional(archiveCompareView),
});
export type WatchView = Infer<typeof watchView>;

function toView(watch: Doc<"watches">): WatchView {
  return {
    _id: watch._id,
    _creationTime: watch._creationTime,
    url: watch.url,
    host: watch.host,
    label: watch.label,
    intervalMinutes: watch.intervalMinutes,
    paused: watch.paused,
    pausedReason: watch.pausedReason,
    nextCheckAt: watch.nextCheckAt,
    runStartedAt: watch.activeRunId === undefined ? undefined : watch.runStartedAt,
    lastCheckedAt: watch.lastCheckedAt,
    lastResult: watch.lastResult,
    lastError: watch.lastError,
    lastChangeAt: watch.lastChangeAt,
    consecutiveFailures: watch.consecutiveFailures,
    checkCount: watch.checkCount,
    changeCount: watch.changeCount,
    latestSource: watch.latestSource,
    latestSnapshotId: watch.latestSnapshotId,
    archiveCompare: toArchiveCompareView(watch.archiveCompare),
  };
}

export const list = query({
  args: { ownerKey: v.string() },
  returns: v.array(watchView),
  handler: async (ctx, { ownerKey }) => {
    const ownerHash = await ownerOrNull(ownerKey);
    if (ownerHash === null) {
      return [];
    }
    const watches = await ctx.db
      .query("watches")
      .withIndex("by_owner", (q) => q.eq("ownerHash", ownerHash))
      .order("desc")
      .take(MAX_WATCHES_PER_OWNER);
    return watches.map(toView);
  },
});

/**
 * One watch. Deliberately does not read the saved page text: this query re-runs
 * on every status change, and the text can be 200,000 characters. The text is
 * fetched separately by latestCopy, only when the user opens it.
 */
export const get = query({
  args: { ownerKey: v.string(), watchId: v.string() },
  returns: v.union(v.null(), v.object({ watch: watchView })),
  handler: async (ctx, { ownerKey, watchId }) => {
    const ownerHash = await ownerOrNull(ownerKey);
    if (ownerHash === null) {
      return null;
    }
    const watch = await findOwnedWatch(ctx, ownerHash, watchId);
    return watch === null ? null : { watch: toView(watch) };
  },
});

/** The start of a saved copy. Reads only the snapshot, so it never re-runs while the copy is unchanged. */
export const latestCopy = query({
  args: { ownerKey: v.string(), snapshotId: v.string() },
  returns: v.union(
    v.null(),
    v.object({
      title: v.string(),
      fetchedAt: v.number(),
      source: sourceValidator,
      preview: v.string(),
      previewTruncated: v.boolean(),
    }),
  ),
  handler: async (ctx, { ownerKey, snapshotId }) => {
    const ownerHash = await ownerOrNull(ownerKey);
    const id = ctx.db.normalizeId("snapshots", snapshotId);
    if (ownerHash === null || id === null) {
      return null;
    }
    const snapshot = await ctx.db.get("snapshots", id);
    if (snapshot === null || snapshot.ownerHash !== ownerHash) {
      return null;
    }
    return {
      title: snapshot.title,
      fetchedAt: snapshot.fetchedAt,
      source: snapshot.source,
      preview: safeSlice(snapshot.text, PREVIEW_CHARS),
      previewTruncated: snapshot.truncated || snapshot.text.length > PREVIEW_CHARS,
    };
  },
});

function cleanLabel(raw: string | undefined, fallback: string): string {
  const label = stripInvisible(toWellFormed(raw ?? ""))
    // eslint-disable-next-line no-control-regex -- control characters are exactly what this removes
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (label.length > MAX_LABEL_LENGTH) {
    throw userError("invalid_input", `Names can be at most ${MAX_LABEL_LENGTH} characters.`);
  }
  return label.length > 0 ? label : fallback;
}

function requireInterval(intervalMinutes: number): number {
  if (!isCheckInterval(intervalMinutes)) {
    throw userError("invalid_input", "Pick one of the listed check frequencies.");
  }
  return intervalMinutes;
}

export const create = mutation({
  args: {
    ownerKey: v.string(),
    url: v.string(),
    label: v.optional(v.string()),
    intervalMinutes: v.number(),
  },
  returns: v.id("watches"),
  handler: async (ctx, args) => {
    const ownerHash = await requireOwner(args.ownerKey);
    const checked = checkWatchUrl(args.url);
    if (!checked.ok) {
      throw userError("invalid_input", checked.reason);
    }
    const intervalMinutes = requireInterval(args.intervalMinutes);
    const label = cleanLabel(args.label, displayHost(checked.url));

    const existing = await ctx.db
      .query("watches")
      .withIndex("by_owner_and_url", (q) => q.eq("ownerHash", ownerHash).eq("url", checked.url))
      .first();
    if (existing !== null) {
      throw userError("duplicate", "You are already watching this page.");
    }
    const owned = await ctx.db
      .query("watches")
      .withIndex("by_owner", (q) => q.eq("ownerHash", ownerHash))
      .take(MAX_WATCHES_PER_OWNER);
    if (owned.length >= MAX_WATCHES_PER_OWNER) {
      throw userError("limit_reached", `You can watch up to ${MAX_WATCHES_PER_OWNER} pages. Remove one to add another.`);
    }

    const perOwner = await rateLimiter.limit(ctx, "createWatch", { key: ownerHash });
    if (!perOwner.ok) {
      throw userError("rate_limited", `You are adding pages too quickly. Try again in ${waitText(perOwner.retryAfter)}.`);
    }
    const global = await rateLimiter.limit(ctx, "createWatchGlobal");
    if (!global.ok) {
      throw userError("rate_limited", `The app is busy. Try again in ${waitText(global.retryAfter)}.`);
    }

    const now = Date.now();
    await markSeen(ctx, ownerHash, now);
    const watchId = await ctx.db.insert("watches", {
      ownerHash,
      url: checked.url,
      host: checked.host,
      label,
      intervalMinutes,
      paused: false,
      nextCheckAt: now + intervalMinutes * MINUTE_MS,
      consecutiveFailures: 0,
      checkCount: 0,
      changeCount: 0,
      storedSnapshots: 0,
      storedChanges: 0,
    });

    // Take the first snapshot straight away if the budget allows; otherwise
    // the dispatcher picks it up when the budget refills.
    const budget = await takeCheckBudget(ctx);
    const watch = await ctx.db.get("watches", watchId);
    if (watch === null) {
      throw new Error("Watch disappeared during creation");
    }
    if (budget.ok) {
      await startRun(ctx, watch, now);
    } else {
      await ctx.db.patch("watches", watchId, { nextCheckAt: now + budget.retryAfter });
    }
    return watchId;
  },
});

export const update = mutation({
  args: {
    ownerKey: v.string(),
    watchId: v.string(),
    label: v.optional(v.string()),
    intervalMinutes: v.optional(v.number()),
    paused: v.optional(v.boolean()),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    const ownerHash = await requireOwner(args.ownerKey);
    const watch = await requireOwnedWatch(ctx, ownerHash, args.watchId);
    const now = Date.now();
    await markSeen(ctx, ownerHash, now);
    const patch: Partial<Doc<"watches">> = {};

    if (args.label !== undefined) {
      patch.label = cleanLabel(args.label, displayHost(watch.url));
    }
    if (args.intervalMinutes !== undefined) {
      patch.intervalMinutes = requireInterval(args.intervalMinutes);
      patch.nextCheckAt = (watch.lastCheckedAt ?? now) + patch.intervalMinutes * MINUTE_MS;
    }
    if (args.paused === true && !watch.paused) {
      patch.paused = true;
      patch.pausedReason = "manual";
    } else if (args.paused === false && watch.paused) {
      patch.paused = false;
      patch.pausedReason = undefined;
      patch.consecutiveFailures = 0;
      // Due now: the next dispatcher pass checks it.
      patch.nextCheckAt = now;
    }
    if (Object.keys(patch).length > 0) {
      await ctx.db.patch("watches", watch._id, patch);
    }
    return null;
  },
});

export const checkNow = mutation({
  args: { ownerKey: v.string(), watchId: v.string() },
  returns: v.null(),
  handler: async (ctx, args) => {
    const ownerHash = await requireOwner(args.ownerKey);
    const watch = await requireOwnedWatch(ctx, ownerHash, args.watchId);
    const now = Date.now();
    await markSeen(ctx, ownerHash, now);
    if (isRunActive(watch, now)) {
      throw userError("already_running", "A check for this page is already running.");
    }
    const perOwner = await rateLimiter.limit(ctx, "manualCheck", { key: ownerHash });
    if (!perOwner.ok) {
      throw userError("rate_limited", `Too many manual checks. Try again in ${waitText(perOwner.retryAfter)}.`);
    }
    const budget = await takeCheckBudget(ctx);
    if (!budget.ok) {
      // Throwing rolls back the whole mutation, including the manualCheck token.
      throw userError("rate_limited", `The app has used its check budget for now. Try again in ${waitText(budget.retryAfter)}.`);
    }
    if (!watch.paused) {
      await ctx.db.patch("watches", watch._id, { nextCheckAt: now + watch.intervalMinutes * MINUTE_MS });
    }
    await startRun(ctx, watch, now);
    return null;
  },
});

export const remove = mutation({
  args: { ownerKey: v.string(), watchId: v.string() },
  returns: v.null(),
  handler: async (ctx, args) => {
    const ownerHash = await requireOwner(args.ownerKey);
    const watch = await requireOwnedWatch(ctx, ownerHash, args.watchId);
    await ctx.db.delete("watches", watch._id);
    // Snapshots and changes can be numerous, so they are removed in batches.
    await ctx.scheduler.runAfter(0, internal.cleanup.deleteWatchData, { watchId: watch._id });
    return null;
  },
});
