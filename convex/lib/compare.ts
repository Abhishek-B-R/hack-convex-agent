import { compactDiff, diffLines, normalizeLines } from "../../shared/diff";
import { MAX_DIFF_LINE_CHARS, MAX_DIFF_LINES_STORED, MAX_SNAPSHOT_CHARS } from "../../shared/limits";
import { findNumberChanges } from "../../shared/numbers";
import { safeSlice } from "../../shared/text";
import type { Infer } from "convex/values";
import type { diffLineValidator, numberChangeValidator } from "../schema";

export type PreparedText = { text: string; lines: string[]; truncated: boolean };

/** Caps and normalises scraped markdown the same way for every stored copy. */
export function prepareText(markdown: string): PreparedText {
  const capped = safeSlice(markdown, MAX_SNAPSHOT_CHARS);
  const lines = normalizeLines(capped);
  return { text: lines.join("\n"), lines, truncated: capped.length < markdown.length };
}

export type ChangeBody = {
  added: number;
  removed: number;
  lines: Infer<typeof diffLineValidator>[];
  numberChanges: Infer<typeof numberChangeValidator>[];
  approximate: boolean;
  truncated: boolean;
};

/** The stored form of the difference between an older and a newer copy. */
export function buildChange(olderText: string, newerLines: readonly string[]): ChangeBody {
  const diff = diffLines(normalizeLines(olderText), [...newerLines]);
  const compact = compactDiff(diff.ops, {
    context: 2,
    maxLines: MAX_DIFF_LINES_STORED,
    maxLineChars: MAX_DIFF_LINE_CHARS,
  });
  return {
    added: compact.added,
    removed: compact.removed,
    lines: compact.lines,
    numberChanges: findNumberChanges(diff.ops),
    approximate: diff.approximate,
    truncated: compact.truncated,
  };
}
