import { describe, expect, it } from "vitest";
import { diffLines } from "./diff";
import { extractFigures, findNumberChanges } from "./numbers";

const changes = (before: string[], after: string[]) => findNumberChanges(diffLines(before, after).ops);

describe("extractFigures", () => {
  it("reads prices, percentages, units and grouped numbers", () => {
    expect(extractFigures("Pro costs $1,299.00 per year, 15% off, kept 30 days, 5 seats")).toEqual([
      "$1,299.00",
      "15%",
      "30 days",
      "5 seats",
    ]);
  });

  it("reads hyphenated units and other currencies", () => {
    expect(extractFigures("A 14-day trial for €20 or ₹1,500")).toEqual(["14-day", "€20", "₹1,500"]);
  });

  it("ignores digits inside words", () => {
    expect(extractFigures("Use the v2 API with gpt4 models")).toEqual([]);
  });
});

describe("findNumberChanges", () => {
  it("reports a changed price on an otherwise identical line", () => {
    expect(changes(["## Pro", "- $20 per month"], ["## Pro", "- $25 per month"])).toEqual([
      { before: "$20", after: "$25", line: "- $25 per month" },
    ]);
  });

  it("reports each changed figure on a line", () => {
    const result = changes(["Kept for 30 days, notice 30 days"], ["Kept for 14 days, notice 7 days"]);
    expect(result.map((c) => [c.before, c.after])).toEqual([
      ["30 days", "14 days"],
      ["30 days", "7 days"],
    ]);
  });

  it("ignores lines whose wording also changed", () => {
    expect(changes(["Pro costs $20"], ["Team plan now costs $49"])).toEqual([]);
  });

  it("ignores pure additions and removals", () => {
    expect(changes(["a"], ["a", "Now $10"])).toEqual([]);
    expect(changes(["a", "Was $10"], ["a"])).toEqual([]);
  });

  it("respects the cap", () => {
    const before = Array.from({ length: 30 }, (_, i) => `Item ${i}: $${i}`);
    const after = Array.from({ length: 30 }, (_, i) => `Item ${i}: $${i + 1}`);
    expect(findNumberChanges(diffLines(before, after).ops, { maxChanges: 5 })).toHaveLength(5);
  });

  it("truncates long context lines", () => {
    const tail = "x".repeat(300);
    const [first] = changes([`$1 ${tail}`], [`$2 ${tail}`]);
    expect(first?.line.length).toBe(161);
  });
});
