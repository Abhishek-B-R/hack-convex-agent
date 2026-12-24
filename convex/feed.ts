import { v } from "convex/values";
import type { Doc } from "./_generated/dataModel";
import { internalQuery } from "./_generated/server";
import { FEED_MAX_ENTRIES, isFeedToken, type FeedEntry } from "../shared/feed";
import { MAX_WATCHES_PER_OWNER } from "../shared/limits";

/** Recent changes per page considered for the feed. */
const PER_WATCH = 10;
/** Change records read per page at most, archive comparisons included. */
const MAX_READ_PER_WATCH = 40;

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

    const entries: FeedEntry[] = [];
    for (const watch of watches) {
      // Archive comparisons share the table, so skip past them rather than
      // letting a run of comparisons hide the detected changes behind them.
      let found = 0;
      let read = 0;
      for await (const change of ctx.db
        .query("changes")
        .withIndex("by_watch", (q) => q.eq("watchId", watch._id))
        .order("desc")) {
        if (change.archivedAt === undefined) {
          entries.push(toEntry(watch, change));
          found++;
        }
        read++;
        if (found >= PER_WATCH || read >= MAX_READ_PER_WATCH) {
          break;
        }
      }
    }
    entries.sort((a, b) => b.detectedAt - a.detectedAt);
    return entries.slice(0, FEED_MAX_ENTRIES);
  },
});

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
