import { describe, expect, it } from "vitest";
import { generateOwnerKey, hashOwnerKey, isOwnerKey } from "./ownerKey";

describe("owner keys", () => {
  it("generates valid, unique keys", () => {
    const a = generateOwnerKey();
    const b = generateOwnerKey();
    expect(isOwnerKey(a)).toBe(true);
    expect(a).not.toBe(b);
  });

  it("rejects malformed keys", () => {
    expect(isOwnerKey("")).toBe(false);
    expect(isOwnerKey("a".repeat(42))).toBe(false);
    expect(isOwnerKey(`${"a".repeat(42)}=`)).toBe(false);
  });

  it("hashes to stable hex", async () => {
    const key = "A".repeat(43);
    const hash = await hashOwnerKey(key);
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(await hashOwnerKey(key)).toBe(hash);
  });
});
