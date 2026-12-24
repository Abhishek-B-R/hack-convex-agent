import type { Doc, Id } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";
import { hashOwnerKey, isOwnerKey } from "../../shared/ownerKey";
import { userError } from "./errors";

/** Resolves the caller's private browser key to the stored owner hash. */
export async function requireOwner(ownerKey: string): Promise<string> {
  if (!isOwnerKey(ownerKey)) {
    throw userError("invalid_key", "This browser's key is not valid. Reload the page to create a new one.");
  }
  return await hashOwnerKey(ownerKey);
}

/** Like requireOwner, but returns null for a malformed key (for read paths). */
export async function ownerOrNull(ownerKey: string): Promise<string | null> {
  return isOwnerKey(ownerKey) ? await hashOwnerKey(ownerKey) : null;
}

/**
 * Loads a watch only if it belongs to `ownerHash`. A missing watch and someone
 * else's watch look the same, so ids cannot be probed.
 */
export async function findOwnedWatch(
  ctx: QueryCtx,
  ownerHash: string,
  rawWatchId: string,
): Promise<Doc<"watches"> | null> {
  const watchId: Id<"watches"> | null = ctx.db.normalizeId("watches", rawWatchId);
  if (watchId === null) {
    return null;
  }
  const watch = await ctx.db.get("watches", watchId);
  return watch !== null && watch.ownerHash === ownerHash ? watch : null;
}

export async function requireOwnedWatch(
  ctx: QueryCtx,
  ownerHash: string,
  rawWatchId: string,
): Promise<Doc<"watches">> {
  const watch = await findOwnedWatch(ctx, ownerHash, rawWatchId);
  if (watch === null) {
    throw userError("not_found", "That watch no longer exists.");
  }
  return watch;
}
