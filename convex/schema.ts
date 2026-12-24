import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";

export const pausedReasonValidator = v.union(v.literal("manual"), v.literal("failures"), v.literal("inactive"));

export const sourceValidator = v.union(v.literal("firecrawl"), v.literal("fixture"));

export const diffLineValidator = v.union(
  v.object({
    kind: v.union(v.literal("context"), v.literal("add"), v.literal("remove")),
    text: v.string(),
  }),
  v.object({ kind: v.literal("gap"), skipped: v.number() }),
);

export const numberChangeValidator = v.object({
  before: v.string(),
  after: v.string(),
  line: v.string(),
});

/** The latest "compare with an older copy" request for a watch. */
export const archiveCompareValidator = v.union(
  v.object({ status: v.literal("running"), runId: v.string(), startedAt: v.number(), lookbackDays: v.number() }),
  v.object({
    status: v.literal("done"),
    finishedAt: v.number(),
    capturedAt: v.number(),
    /** True when the archived copy matched today's copy exactly, so no change record was stored. */
    identical: v.boolean(),
  }),
  v.object({ status: v.literal("error"), finishedAt: v.number(), message: v.string() }),
);

export default defineSchema({
  /** One row per browser key: when it last used the app. */
  owners: defineTable({
    ownerHash: v.string(),
    lastSeenAt: v.number(),
    /** Read-only token for the key's change feed (see shared/feed.ts). */
    feedToken: v.optional(v.string()),
  })
    .index("by_owner", ["ownerHash"])
    .index("by_feed_token", ["feedToken"]),

  watches: defineTable({
    /** SHA-256 of the owner's private browser key. */
    ownerHash: v.string(),
    url: v.string(),
    host: v.string(),
    label: v.string(),
    intervalMinutes: v.number(),
    paused: v.boolean(),
    pausedReason: v.optional(pausedReasonValidator),
    nextCheckAt: v.number(),
    /** Set while a check is running; results from any other run are discarded. */
    activeRunId: v.optional(v.string()),
    runStartedAt: v.optional(v.number()),
    lastCheckedAt: v.optional(v.number()),
    lastResult: v.optional(
      v.union(v.literal("baseline"), v.literal("changed"), v.literal("unchanged"), v.literal("error")),
    ),
    lastError: v.optional(v.string()),
    lastChangeAt: v.optional(v.number()),
    consecutiveFailures: v.number(),
    /** Successful fetches so far. */
    checkCount: v.number(),
    /** Changes detected so far, including pruned ones. */
    changeCount: v.number(),
    storedSnapshots: v.number(),
    storedChanges: v.number(),
    latestSnapshotId: v.optional(v.id("snapshots")),
    latestSource: v.optional(sourceValidator),
    archiveCompare: v.optional(archiveCompareValidator),
  })
    .index("by_owner", ["ownerHash"])
    .index("by_owner_and_url", ["ownerHash", "url"])
    .index("by_due", ["paused", "nextCheckAt"])
    .index("by_run_started", ["runStartedAt"]),

  snapshots: defineTable({
    watchId: v.id("watches"),
    /** Copied from the watch so the saved text can be read without touching the watch row. */
    ownerHash: v.string(),
    contentHash: v.string(),
    /** Normalised page text, at most MAX_SNAPSHOT_CHARS characters. */
    text: v.string(),
    truncated: v.boolean(),
    title: v.string(),
    source: sourceValidator,
    fetchedAt: v.number(),
  }).index("by_watch", ["watchId"]),

  changes: defineTable({
    watchId: v.id("watches"),
    detectedAt: v.number(),
    /** Absent for a comparison with an Internet Archive copy, which is not stored as a snapshot. */
    fromSnapshotId: v.optional(v.id("snapshots")),
    /** Set when this record compares today's copy with an Internet Archive copy captured at this time. */
    archivedAt: v.optional(v.number()),
    toSnapshotId: v.id("snapshots"),
    added: v.number(),
    removed: v.number(),
    lines: v.array(diffLineValidator),
    numberChanges: v.array(numberChangeValidator),
    approximate: v.boolean(),
    truncated: v.boolean(),
    source: sourceValidator,
  })
    .index("by_watch", ["watchId"])
    // archivedAt is absent on detected changes, so eq(undefined) lists only those (the feed).
    .index("by_watch_and_archived", ["watchId", "archivedAt"]),
});
