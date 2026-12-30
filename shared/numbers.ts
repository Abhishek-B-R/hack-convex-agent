import type { DiffOp } from "./diff";
import { clip } from "./text";

/**
 * Finds edits where a line kept its wording but one of its figures changed,
 * such as "Pro: $20 per month" becoming "Pro: $25 per month" or "kept for 30
 * days" becoming "kept for 14 days". These are the changes people most often
 * miss when re-reading pricing pages and terms.
 */

export type NumberChange = {
  before: string;
  after: string;
  /** The changed line as it reads now, for context. */
  line: string;
};

const CURRENCY_CODES = "USD|EUR|GBP|INR|JPY|CAD|AUD|CHF|SGD";

const UNIT_WORDS =
  "days?|weeks?|months?|years?|hours?|minutes?|seconds?|seats?|users?|members?|requests?|credits?|calls?|projects?|GB|MB|TB|KB|" +
  CURRENCY_CODES;

const FIGURE = new RegExp(
  String.raw`(?<![\w.,])` + // not inside another word or number
    String.raw`(?:[$€£₹¥]\s?|(?:${CURRENCY_CODES})\s?)?` + // optional currency symbol or code
    String.raw`(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?` + // 1,299 or 1299 or 12.50
    String.raw`(?:\s?(?:%|[kKM]\b))?` + // optional percent or k/M suffix
    String.raw`(?:[\s-]?(?:${UNIT_WORDS})\b)?`, // optional unit
  "g",
);

export function extractFigures(line: string): string[] {
  return Array.from(line.matchAll(FIGURE), (match) => match[0].trim());
}

/** The line with every figure replaced by a placeholder. */
function skeleton(line: string): string {
  return line.replace(FIGURE, "#").replace(/\s+/g, " ").trim();
}

export function findNumberChanges(
  ops: readonly DiffOp[],
  options: { maxChanges?: number; maxLineChars?: number } = {},
): NumberChange[] {
  const maxChanges = options.maxChanges ?? 20;
  const maxLineChars = options.maxLineChars ?? 160;
  const changes: NumberChange[] = [];

  let removed: string[] = [];
  let added: string[] = [];
  const flush = (): void => {
    const pairs = Math.min(removed.length, added.length);
    for (let i = 0; i < pairs && changes.length < maxChanges; i++) {
      const before = removed[i]!;
      const after = added[i]!;
      if (skeleton(before) !== skeleton(after)) {
        continue;
      }
      const figuresBefore = extractFigures(before);
      const figuresAfter = extractFigures(after);
      if (figuresBefore.length !== figuresAfter.length) {
        continue;
      }
      figuresBefore.forEach((figure, index) => {
        const next = figuresAfter[index]!;
        if (figure === next || changes.length >= maxChanges) {
          return;
        }
        const line = clip(after.trim(), maxLineChars);
        // A page that repeats a line (a plan table shown twice) would list the
        // same move twice; once is enough.
        if (!changes.some((other) => other.before === figure && other.after === next && other.line === line)) {
          changes.push({ before: figure, after: next, line });
        }
      });
    }
    removed = [];
    added = [];
  };

  for (const op of ops) {
    if (op.type === "equal") {
      flush();
    } else if (op.type === "remove") {
      if (added.length > 0) {
        // A removal after additions starts a new edit block.
        flush();
      }
      removed.push(op.text);
    } else {
      added.push(op.text);
    }
  }
  flush();
  return changes;
}

/** A figure split into its number and everything else ("$#/mo", "# days"). */
function parseFigure(figure: string): { value: number; shape: string } | null {
  const match = /(\d{1,3}(?:,\d{3})+|\d+)(\.\d+)?/.exec(figure);
  if (match === null) {
    return null;
  }
  const value = Number(match[0].replace(/,/g, ""));
  if (!Number.isFinite(value)) {
    return null;
  }
  const shape = (figure.slice(0, match.index) + "#" + figure.slice(match.index + match[0].length))
    .replace(/[\s-]/g, "")
    // "1 day" and "30 days" are the same kind of figure.
    .replace(/(?<=[a-z])s$/, "");
  return { value, shape };
}

/**
 * Which way a figure moved and by how much, when both sides are the same kind
 * of figure: "up 25%" for $20 to $25, "down 5 points" for 20% to 15%. Null
 * when the two cannot be compared (different units or currencies).
 */
export function figureMove(before: string, after: string): string | null {
  const from = parseFigure(before);
  const to = parseFigure(after);
  if (from === null || to === null || from.shape !== to.shape || from.value === to.value) {
    return null;
  }
  const direction = to.value > from.value ? "up" : "down";
  if (from.shape.includes("%")) {
    const points = roundForDisplay(Math.abs(to.value - from.value));
    return `${direction} ${points} ${points === "1" ? "point" : "points"}`;
  }
  if (from.value === 0) {
    return direction;
  }
  return `${direction} ${roundForDisplay((Math.abs(to.value - from.value) / Math.abs(from.value)) * 100)}%`;
}

function roundForDisplay(value: number): string {
  const rounded = value >= 10 ? Math.round(value) : Math.round(value * 10) / 10;
  return String(rounded);
}
