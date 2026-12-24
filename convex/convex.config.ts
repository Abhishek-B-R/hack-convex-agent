import { defineApp } from "convex/server";
import { v } from "convex/values";
import rateLimiter from "@convex-dev/rate-limiter/convex.config.js";

const app = defineApp({
  env: {
    // Without a key every check uses synthetic fixture pages (demo mode).
    FIRECRAWL_API_KEY: v.optional(v.string()),
    // Only for a self-hosted Firecrawl. Defaults to https://api.firecrawl.dev.
    FIRECRAWL_API_URL: v.optional(v.string()),
    // Scrapes the whole deployment may start per day. Defaults to 500.
    DAILY_CHECK_BUDGET: v.optional(v.string()),
  },
});

app.use(rateLimiter);

export default app;
