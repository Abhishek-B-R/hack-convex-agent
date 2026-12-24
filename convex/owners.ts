import { v } from "convex/values";
import { mutation } from "./_generated/server";
import { MAX_WATCHES_PER_OWNER } from "../shared/limits";
import { markSeen, requireOwner } from "./lib/owner";

/**
 * Called when the app opens. Keeps the key's scheduled checks running and
 * resumes any that were paused because the key had gone unused.
 */
export const touch = mutation({
  args: { ownerKey: v.string() },
  returns: v.object({ resumed: v.number() }),
  handler: async (ctx, { ownerKey }) => {
    const ownerHash = await requireOwner(ownerKey);
    const now = Date.now();
    const watches = await ctx.db
      .query("watches")
      .withIndex("by_owner", (q) => q.eq("ownerHash", ownerHash))
      .take(MAX_WATCHES_PER_OWNER);
    if (watches.length === 0) {
      // Visitors who never add a page leave no trace; creating a page records the key.
      return { resumed: 0 };
    }
    await markSeen(ctx, ownerHash, now);
    let resumed = 0;
    for (const watch of watches) {
      if (watch.paused && watch.pausedReason === "inactive") {
        await ctx.db.patch("watches", watch._id, { paused: false, pausedReason: undefined, nextCheckAt: now });
        resumed++;
      }
    }
    return { resumed };
  },
});
