import { describe, expect, it } from "vitest";
import { compactDiff, diffLines, normalizeLines, type DiffOp } from "./diff";

/** Rebuilds both sides from the ops: the defining property of a correct diff. */
function sides(ops: DiffOp[]): { before: string[]; after: string[] } {
  return {
    before: ops.filter((op) => op.type !== "add").map((op) => op.text),
    after: ops.filter((op) => op.type !== "remove").map((op) => op.text),
  };
}

function edits(ops: DiffOp[]): number {
  return ops.filter((op) => op.type !== "equal").length;
}

describe("normalizeLines", () => {
  it("drops trailing spaces, blank runs and edge blank lines", () => {
    expect(normalizeLines("\n\nA  \r\n\n\nB\t\r\rC\n\n")).toEqual(["A", "", "B", "", "C"]);
  });

  it("returns no lines for empty or blank text", () => {
    expect(normalizeLines("")).toEqual([]);
    expect(normalizeLines(" \n \n")).toEqual([]);
  });
});

describe("diffLines", () => {
  it("reports no edits for identical input", () => {
    const result = diffLines(["a", "b"], ["a", "b"]);
    expect(result.approximate).toBe(false);
    expect(edits(result.ops)).toBe(0);
  });

  it("handles empty sides", () => {
    expect(diffLines([], []).ops).toEqual([]);
    expect(diffLines([], ["x"]).ops).toEqual([{ type: "add", text: "x" }]);
    expect(diffLines(["x"], []).ops).toEqual([{ type: "remove", text: "x" }]);
  });

  it("finds a single replaced line", () => {
    const result = diffLines(["a", "b", "c"], ["a", "B", "c"]);
    expect(result.ops).toEqual([
      { type: "equal", text: "a" },
      { type: "remove", text: "b" },
      { type: "add", text: "B" },
      { type: "equal", text: "c" },
    ]);
  });

  it("finds a minimal edit script on the classic example", () => {
    const a = "ABCABBA".split("");
    const b = "CBABAC".split("");
    const result = diffLines(a, b);
    expect(sides(result.ops)).toEqual({ before: a, after: b });
    // The shortest edit script for this pair has 5 edits.
    expect(edits(result.ops)).toBe(5);
  });

  it("rebuilds both sides for random input", () => {
    let seed = 42;
    const random = (): number => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return seed / 2147483648;
    };
    for (let round = 0; round < 200; round++) {
      const alphabet = ["a", "b", "c", "d", ""];
      const make = (): string[] =>
        Array.from({ length: Math.floor(random() * 30) }, () => alphabet[Math.floor(random() * alphabet.length)]!);
      const a = make();
      const b = make();
      const result = diffLines(a, b);
      expect(result.approximate).toBe(false);
      expect(sides(result.ops)).toEqual({ before: a, after: b });
    }
  });

  it("falls back to an approximation that still rebuilds both sides when edits exceed the cap", () => {
    const a = Array.from({ length: 50 }, (_, i) => `old ${i}`);
    const b = Array.from({ length: 50 }, (_, i) => `new ${i}`);
    const result = diffLines(a, b, 10);
    expect(result.approximate).toBe(true);
    expect(sides(result.ops)).toEqual({ before: a, after: b });
  });

  it("approximation keeps repeated lines balanced", () => {
    const a = ["x", "x", "y", "z1", "z2", "z3"];
    const b = ["x", "y", "y", "w1", "w2", "w3"];
    const result = diffLines(a, b, 1);
    expect(result.approximate).toBe(true);
    expect(sides(result.ops)).toEqual({ before: a, after: b });
  });

  it("diffs a large page with a small edit quickly", () => {
    const a = Array.from({ length: 20_000 }, (_, i) => `line ${i}`);
    const b = [...a];
    b[10_000] = "changed";
    b.splice(15_000, 0, "inserted");
    const started = performance.now();
    const result = diffLines(a, b);
    expect(performance.now() - started).toBeLessThan(1000);
    expect(edits(result.ops)).toBe(3);
  });
});

describe("compactDiff", () => {
  const ops: DiffOp[] = [
    ...Array.from({ length: 10 }, (_, i): DiffOp => ({ type: "equal", text: `e${i}` })),
    { type: "remove", text: "old" },
    { type: "add", text: "new" },
    ...Array.from({ length: 10 }, (_, i): DiffOp => ({ type: "equal", text: `f${i}` })),
  ];

  it("keeps context around changes and collapses the rest", () => {
    const result = compactDiff(ops, { context: 2 });
    expect(result.added).toBe(1);
    expect(result.removed).toBe(1);
    expect(result.truncated).toBe(false);
    expect(result.lines).toEqual([
      { kind: "gap", skipped: 8 },
      { kind: "context", text: "e8" },
      { kind: "context", text: "e9" },
      { kind: "remove", text: "old" },
      { kind: "add", text: "new" },
      { kind: "context", text: "f0" },
      { kind: "context", text: "f1" },
      { kind: "gap", skipped: 8 },
    ]);
  });

  it("returns nothing when there are no changes", () => {
    const result = compactDiff([{ type: "equal", text: "a" }]);
    expect(result).toEqual({ lines: [], added: 0, removed: 0, truncated: false });
  });

  it("caps line count and line length and says so", () => {
    const many: DiffOp[] = Array.from({ length: 50 }, (_, i) => ({ type: "add", text: `${"x".repeat(20)}${i}` }));
    const result = compactDiff(many, { maxLines: 10, maxLineChars: 5 });
    expect(result.lines).toHaveLength(10);
    expect(result.truncated).toBe(true);
    expect(result.added).toBe(50);
    expect(result.lines[0]).toEqual({ kind: "add", text: "xxxxx…" });
  });
});
