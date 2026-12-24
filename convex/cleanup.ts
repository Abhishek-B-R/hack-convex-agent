import { v } from "convex/values";
import { internal } from "./_generated/api";
import { internalMutation } from "./_generated/server";

const BATCH = 100;

/** Deletes a removed watch's snapshots and changes, a batch per run. */
export const deleteWatchData = internalMutation({
  args: { watchId: v.id("watches") },
  returns: v.null(),
  handler: async (ctx, { watchId }) => {
    const changes = await ctx.db
      .query("changes")
      .withIndex("by_watch", (q) => q.eq("watchId", watchId))
      .take(BATCH);
    for (const change of changes) {
      await ctx.db.delete("changes", change._id);
    }
    const snapshots = await ctx.db
      .query("snapshots")
      .withIndex("by_watch", (q) => q.eq("watchId", watchId))
      .take(BATCH - changes.length);
    for (const snapshot of snapshots) {
      await ctx.db.delete("snapshots", snapshot._id);
    }
    if (changes.length + snapshots.length === BATCH) {
      await ctx.scheduler.runAfter(0, internal.cleanup.deleteWatchData, { watchId });
    }
    return null;
  },
});
