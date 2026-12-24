import { HOUR, MINUTE, RateLimiter } from "@convex-dev/rate-limiter";
import { components } from "./_generated/api";
import { env } from "./_generated/server";

export const DEFAULT_DAILY_CHECK_BUDGET = 500;
const DAY = 24 * HOUR;

export const rateLimiter = new RateLimiter(components.rateLimiter, {
  // Per browser key.
  createWatch: { kind: "token bucket", rate: 20, period: HOUR, capacity: 10 },
  manualCheck: { kind: "token bucket", rate: 30, period: HOUR, capacity: 6 },
  // Whole deployment: stops a flood of new keys from creating watches.
  createWatchGlobal: { kind: "fixed window", rate: 300, period: HOUR },
  // Whole deployment: a burst guard on top of the daily budget below.
  checkBurst: { kind: "token bucket", rate: 120, period: MINUTE, capacity: 60 },
});

/**
 * The daily number of page fetches the deployment may start. Each fetch costs
 * Firecrawl credits, so this is the hard ceiling on spend. Set
 * DAILY_CHECK_BUDGET on the deployment to change it.
 */
export function dailyCheckBudget(): number {
  const raw = env.DAILY_CHECK_BUDGET;
  if (raw === undefined || raw.trim() === "") {
    return DEFAULT_DAILY_CHECK_BUDGET;
  }
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : DEFAULT_DAILY_CHECK_BUDGET;
}

export function dailyCheckBudgetConfig() {
  return { kind: "fixed window" as const, rate: dailyCheckBudget(), period: DAY };
}
