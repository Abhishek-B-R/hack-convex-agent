import type { DiffOp } from "./diff";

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

const UNIT_WORDS =
  "days?|weeks?|months?|years?|hours?|minutes?|seconds?|seats?|users?|members?|requests?|credits?|calls?|projects?|GB|MB|TB|KB";

const FIGURE = new RegExp(
  String.raw`(?<![\w.,])` + // not inside another word or number
    String.raw`(?:[$€£₹¥]\s?)?` + // optional currency symbol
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
        if (figure !== next && changes.length < maxChanges) {
          const line = after.trim();
          changes.push({
            before: figure,
            after: next,
            line: line.length > maxLineChars ? `${line.slice(0, maxLineChars)}…` : line,
          });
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
