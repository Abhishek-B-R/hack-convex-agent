import { v } from "convex/values";
import { env, query } from "./_generated/server";
import { CHECK_INTERVALS, MAX_WATCHES_PER_OWNER } from "../shared/limits";
import { scrapeMode } from "./lib/scrape";

/** Public, non-secret facts the UI needs: whether checks use the live web. */
export const status = query({
  args: {},
  returns: v.object({
    mode: v.union(v.literal("firecrawl"), v.literal("fixture")),
    maxWatches: v.number(),
    intervals: v.array(v.number()),
  }),
  handler: async () => ({
    mode: scrapeMode(env.FIRECRAWL_API_KEY),
    maxWatches: MAX_WATCHES_PER_OWNER,
    intervals: [...CHECK_INTERVALS],
  }),
});
