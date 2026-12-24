import { paginationOptsValidator } from "convex/server";
import { v } from "convex/values";
import { query } from "./_generated/server";
import { findOwnedWatch, ownerOrNull } from "./lib/owner";
import { diffLineValidator, numberChangeValidator, sourceValidator } from "./schema";

const changeView = v.object({
  _id: v.id("changes"),
  detectedAt: v.number(),
  added: v.number(),
  removed: v.number(),
  lines: v.array(diffLineValidator),
  numberChanges: v.array(numberChangeValidator),
  approximate: v.boolean(),
  truncated: v.boolean(),
  source: sourceValidator,
});

/** Detected changes for one watch, newest first. */
export const listForWatch = query({
  args: { ownerKey: v.string(), watchId: v.string(), paginationOpts: paginationOptsValidator },
  returns: v.object({
    page: v.array(changeView),
    isDone: v.boolean(),
    continueCursor: v.string(),
    splitCursor: v.optional(v.union(v.string(), v.null())),
    pageStatus: v.optional(v.union(v.literal("SplitRecommended"), v.literal("SplitRequired"), v.null())),
  }),
  handler: async (ctx, { ownerKey, watchId, paginationOpts }) => {
    const ownerHash = await ownerOrNull(ownerKey);
    const watch = ownerHash === null ? null : await findOwnedWatch(ctx, ownerHash, watchId);
    if (watch === null) {
      return { page: [], isDone: true, continueCursor: "" };
    }
    const result = await ctx.db
      .query("changes")
      .withIndex("by_watch", (q) => q.eq("watchId", watch._id))
      .order("desc")
      .paginate(paginationOpts);
    return {
      ...result,
      page: result.page.map((change) => ({
        _id: change._id,
        detectedAt: change.detectedAt,
        added: change.added,
        removed: change.removed,
        lines: change.lines,
        numberChanges: change.numberChanges,
        approximate: change.approximate,
        truncated: change.truncated,
        source: change.source,
      })),
    };
  },
});
