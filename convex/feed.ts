import { v } from "convex/values";
import type { Doc } from "./_generated/dataModel";
import { internalQuery } from "./_generated/server";
import { FEED_MAX_ENTRIES, isFeedToken, type FeedEntry } from "../shared/feed";
import { MAX_WATCHES_PER_OWNER } from "../shared/limits";

/** Recent changes per page considered for the feed. */
const PER_WATCH = 10;

/**
 * The newest detected changes across every page of the key that owns
 * `token`, or null for an unknown token. Comparisons with archived copies are
 * left out: they are history, not news.
 */
export const entriesForToken = internalQuery({
  args: { token: v.string() },
  returns: v.union(
    v.null(),
    v.array(
      v.object({
        id: v.string(),
        label: v.string(),
        pageUrl: v.string(),
        detectedAt: v.number(),
        added: v.number(),
        removed: v.number(),
        synthetic: v.boolean(),
        numberChanges: v.array(v.object({ before: v.string(), after: v.string(), line: v.string() })),
        lines: v.array(
          v.union(
            v.object({ kind: v.union(v.literal("context"), v.literal("add"), v.literal("remove")), text: v.string() }),
            v.object({ kind: v.literal("gap"), skipped: v.number() }),
          ),
        ),
      }),
    ),
  ),
  handler: async (ctx, { token }) => {
    if (!isFeedToken(token)) {
      return null;
    }
    const owner = await ctx.db
      .query("owners")
      .withIndex("by_feed_token", (q) => q.eq("feedToken", token))
      .unique();
    if (owner === null) {
      return null;
    }
    const watches = await ctx.db
      .query("watches")
      .withIndex("by_owner", (q) => q.eq("ownerHash", owner.ownerHash))
      .take(MAX_WATCHES_PER_OWNER);
    // Pages with the most recent detected change first, so the loop can stop
    // as soon as no remaining page can beat the oldest entry kept. A change
    // record can be large, so this keeps the documents read close to
    // FEED_MAX_ENTRIES instead of PER_WATCH for every page.
    watches.sort((a, b) => (b.lastChangeAt ?? 0) - (a.lastChangeAt ?? 0));

    const entries: FeedEntry[] = [];
    const cutoff = () => entries[FEED_MAX_ENTRIES - 1]?.detectedAt ?? -Infinity;
    for (const watch of watches) {
      if (watch.lastChangeAt === undefined || watch.lastChangeAt <= cutoff()) {
        break;
      }
      // Detected changes only: archive comparisons are history, not news, and
      // must not crowd detected changes out of the per-page window.
      const changes = ctx.db
        .query("changes")
        .withIndex("by_watch_and_archived", (q) => q.eq("watchId", watch._id).eq("archivedAt", undefined))
        .order("desc");
      let taken = 0;
      for await (const change of changes) {
        if (change.detectedAt <= cutoff()) {
          break;
        }
        insertByTime(entries, toEntry(watch, change));
        entries.length = Math.min(entries.length, FEED_MAX_ENTRIES);
        taken += 1;
        if (taken >= PER_WATCH) {
          break;
        }
      }
    }
    return entries.slice(0, FEED_MAX_ENTRIES);
  },
});

/** Inserts `entry` keeping `entries` sorted newest first. */
function insertByTime(entries: FeedEntry[], entry: FeedEntry): void {
  let index = entries.findIndex((other) => other.detectedAt < entry.detectedAt);
  if (index === -1) {
    index = entries.length;
  }
  entries.splice(index, 0, entry);
}

function toEntry(watch: Doc<"watches">, change: Doc<"changes">): FeedEntry {
  return {
    id: `urn:fineprint:change:${change._id}`,
    label: watch.label,
    pageUrl: watch.url,
    detectedAt: change.detectedAt,
    added: change.added,
    removed: change.removed,
    synthetic: change.source === "fixture",
    numberChanges: change.numberChanges,
    lines: change.lines,
  };
}
