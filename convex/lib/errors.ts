import { ConvexError } from "convex/values";

/** Error codes the client may show to the user. */
export type UserErrorCode =
  | "invalid_key"
  | "invalid_input"
  | "not_found"
  | "limit_reached"
  | "rate_limited"
  | "already_running"
  | "duplicate";

export type UserErrorData = { code: UserErrorCode; message: string };

/**
 * An expected failure whose message is safe to show. Anything thrown that is
 * not a ConvexError is a bug and reaches the client only as a generic error.
 */
export function userError(code: UserErrorCode, message: string): ConvexError<UserErrorData> {
  return new ConvexError({ code, message });
}
