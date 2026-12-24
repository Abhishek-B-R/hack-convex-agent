import { internal } from "../_generated/api";
import type { Doc } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import { RUN_STALE_AFTER_MS } from "../../shared/limits";
import { dailyCheckBudgetConfig, rateLimiter } from "../rateLimits";

export function isRunActive(watch: Doc<"watches">, now: number): boolean {
  return (
    watch.activeRunId !== undefined &&
    watch.runStartedAt !== undefined &&
    now - watch.runStartedAt < RUN_STALE_AFTER_MS
  );
}

export type BudgetResult = { ok: true } | { ok: false; retryAfter: number };

/** Takes one fetch from the deployment-wide budgets. */
export async function takeCheckBudget(ctx: MutationCtx): Promise<BudgetResult> {
  const burst = await rateLimiter.limit(ctx, "checkBurst");
  if (!burst.ok) {
    return { ok: false, retryAfter: burst.retryAfter };
  }
  const daily = await rateLimiter.limit(ctx, "dailyCheckBudget", { config: dailyCheckBudgetConfig() });
  if (!daily.ok) {
    await rateLimiter.credit(ctx, "checkBurst");
    return { ok: false, retryAfter: daily.retryAfter };
  }
  return { ok: true };
}

/**
 * Marks a new run on the watch and schedules the fetch. Any earlier run that
 * reports back later is ignored because its run id no longer matches.
 */
export async function startRun(ctx: MutationCtx, watch: Doc<"watches">, now: number): Promise<void> {
  const runId = crypto.randomUUID();
  await ctx.db.patch("watches", watch._id, { activeRunId: runId, runStartedAt: now });
  await ctx.scheduler.runAfter(0, internal.checker.runCheck, { watchId: watch._id, runId, attempt: 0 });
}
