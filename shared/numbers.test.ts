import { describe, expect, it } from "vitest";
import { diffLines } from "./diff";
import { extractFigures, figureMove, findNumberChanges } from "./numbers";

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

  it("reads currency codes before and after the amount", () => {
    expect(extractFigures("Pro is USD 20 a month or 200 EUR a year, CHF19.50 in Zurich")).toEqual([
      "USD 20",
      "200 EUR",
      "CHF19.50",
    ]);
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

  it("lists the same move on a repeated line once", () => {
    const result = changes(["Pro $20", "x", "Pro $20"], ["Pro $25", "x", "Pro $25"]);
    expect(result).toEqual([{ before: "$20", after: "$25", line: "Pro $25" }]);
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

describe("figureMove", () => {
  it("gives the direction and size of a change between like figures", () => {
    expect(figureMove("$20", "$25")).toBe("up 25%");
    expect(figureMove("$49", "$39")).toBe("down 20%");
    expect(figureMove("$1,299.00", "$1,499.00")).toBe("up 15%");
    expect(figureMove("30 days", "14 days")).toBe("down 53%");
    expect(figureMove("14-day", "7-day")).toBe("down 50%");
    expect(figureMove("USD 20", "USD 21")).toBe("up 5%");
    expect(figureMove("1000", "1001")).toBe("up 0.1%");
    expect(figureMove("1 day", "30 days")).toBe("up 2900%");
    expect(figureMove("10 GB", "5 GB")).toBe("down 50%");
  });

  it("uses points for percentages", () => {
    expect(figureMove("20%", "15%")).toBe("down 5 points");
    expect(figureMove("15%", "16%")).toBe("up 1 point");
    expect(figureMove("2.5%", "3%")).toBe("up 0.5 points");
  });

  it("handles a figure that starts at zero", () => {
    expect(figureMove("$0", "$5")).toBe("up");
  });

  it("refuses figures of different kinds or no change", () => {
    expect(figureMove("$20", "€25")).toBeNull();
    expect(figureMove("5 seats", "5 users")).toBeNull();
    expect(figureMove("$1k", "$1,500")).toBeNull();
    expect(figureMove("$20", "$20")).toBeNull();
    expect(figureMove("twenty", "$20")).toBeNull();
  });
});
