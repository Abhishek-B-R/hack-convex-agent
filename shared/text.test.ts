import { describe, expect, it } from "vitest";
import { clip, safeSlice, stripInvisible, toWellFormed } from "./text";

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
