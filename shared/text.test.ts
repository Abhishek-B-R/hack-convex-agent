import { describe, expect, it } from "vitest";
import { clip, readableLine, safeSlice, stripInvisible, toWellFormed } from "./text";

const LONE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;

describe("text helpers", () => {
  it("never splits a surrogate pair", () => {
    const text = "ab😀cd";
    for (let max = 0; max <= text.length + 1; max++) {
      expect(LONE.test(safeSlice(text, max))).toBe(false);
      expect(LONE.test(clip(text, max))).toBe(false);
    }
    expect(safeSlice(text, 3)).toBe("ab");
    expect(clip(text, 3)).toBe("ab…");
    expect(clip(text, 4)).toBe("ab😀…");
    expect(clip(text, 6)).toBe(text);
  });

  it("repairs lone surrogates", () => {
    expect(toWellFormed("a\uD83Db")).toBe("a\uFFFDb");
    expect(toWellFormed("a\uDE00b")).toBe("a\uFFFDb");
    expect(toWellFormed("ok 😀")).toBe("ok 😀");
  });

  it("strips zero-width and bidi control characters", () => {
    expect(stripInvisible("\u200Bab\u202Ec\u2066d\uFEFF")).toBe("abcd");
  });
});

describe("readableLine", () => {
  it("drops list, heading and quote markers", () => {
    expect(readableLine("- $25 per month")).toBe("$25 per month");
    expect(readableLine("  * Up to 5 seats")).toBe("Up to 5 seats");
    expect(readableLine("12. Notice period: 30 days")).toBe("Notice period: 30 days");
    expect(readableLine("## Pro $25")).toBe("Pro $25");
    expect(readableLine("> - quoted item")).toBe("quoted item");
  });

  it("keeps lines that only look like markers or have none", () => {
    expect(readableLine("-20% off")).toBe("-20% off");
    expect(readableLine("2026.5 release")).toBe("2026.5 release");
    expect(readableLine("-")).toBe("-");
    expect(readableLine("Price: $20")).toBe("Price: $20");
  });
});
