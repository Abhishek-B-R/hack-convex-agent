import { describe, expect, it } from "vitest";
import { relativeTime } from "./time";

describe("relativeTime", () => {
  const now = 1_000_000_000_000;
  it.each([
    [now, "just now"],
    [now - 20_000, "just now"],
    [now + 20_000, "in under a minute"],
    [now - 5 * 60_000, "5 min ago"],
    [now + 3 * 3_600_000, "in 3 h"],
    [now - 86_400_000, "1 day ago"],
    [now - 3 * 86_400_000, "3 days ago"],
  ])("formats %i", (at, expected) => {
    expect(relativeTime(at, now)).toBe(expected);
  });
});
