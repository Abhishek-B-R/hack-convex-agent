import { ConvexError } from "convex/values";
import { reportError } from "./monitoring";

type UserErrorData = { code: string; message: string };

function isUserErrorData(value: unknown): value is UserErrorData {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof (value as Record<string, unknown>).code === "string" &&
    typeof (value as Record<string, unknown>).message === "string"
  );
}

/**
 * Turns a failed call into a message for the user. Expected errors carry their
 * own message; anything else is reported and replaced with a generic one.
 */
export function messageFromError(error: unknown, action: string): string {
  if (error instanceof ConvexError && isUserErrorData(error.data)) {
    return error.data.message;
  }
  reportError(error, { action });
  if (typeof navigator !== "undefined" && !navigator.onLine) {
    return "You appear to be offline. Check your connection and try again.";
  }
  return "Something went wrong. Try again in a moment.";
}
