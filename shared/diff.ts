/**
 * Line diff for page text.
 *
 * Uses the Myers O(ND) algorithm after trimming the common prefix and suffix.
 * When the edit distance exceeds `maxEdits` the exact diff would cost too much
 * memory, so an order-preserving approximation is returned instead and marked
 * as such.
 */

import { clip as clipText } from "./text";

export type DiffOp = { type: "equal" | "add" | "remove"; text: string };

export type DiffResult = {
  ops: DiffOp[];
  /** True when the exact diff was too expensive and an approximation was used. */
  approximate: boolean;
};

export const DEFAULT_MAX_EDITS = 2000;

/** Split page text into comparable lines: trailing spaces and blank runs removed. */
export function normalizeLines(text: string): string[] {
  const out: string[] = [];
  let previousBlank = true;
  for (const raw of text.split(/\r\n|\r|\n/)) {
    const line = raw.replace(/\s+$/, "");
    const blank = line.length === 0;
    if (blank && previousBlank) {
      continue;
    }
    out.push(line);
    previousBlank = blank;
  }
  while (out.length > 0 && out[out.length - 1] === "") {
    out.pop();
  }
  return out;
}

export function diffLines(before: readonly string[], after: readonly string[], maxEdits = DEFAULT_MAX_EDITS): DiffResult {
  // Intern lines so the inner loop compares numbers, not strings.
  const ids = new Map<string, number>();
  const intern = (line: string): number => {
    let id = ids.get(line);
    if (id === undefined) {
      id = ids.size;
      ids.set(line, id);
    }
    return id;
  };
  const a = before.map(intern);
  const b = after.map(intern);

  let prefix = 0;
  while (prefix < a.length && prefix < b.length && a[prefix] === b[prefix]) {
    prefix++;
  }
  let suffix = 0;
  while (
    suffix < a.length - prefix &&
    suffix < b.length - prefix &&
    a[a.length - 1 - suffix] === b[b.length - 1 - suffix]
  ) {
    suffix++;
  }

  const head: DiffOp[] = before.slice(0, prefix).map((text) => ({ type: "equal", text }));
  const tail: DiffOp[] = before.slice(before.length - suffix).map((text) => ({ type: "equal", text }));
  const midA = a.slice(prefix, a.length - suffix);
  const midB = b.slice(prefix, b.length - suffix);
  const textA = before.slice(prefix, before.length - suffix);
  const textB = after.slice(prefix, after.length - suffix);

  const middle = myers(midA, midB, textA, textB, maxEdits);
  if (middle !== null) {
    return { ops: [...head, ...middle, ...tail], approximate: false };
  }
  return { ops: [...head, ...approximateDiff(midA, midB, textA, textB), ...tail], approximate: true };
}

function myers(
  a: readonly number[],
  b: readonly number[],
  textA: readonly string[],
  textB: readonly string[],
  maxEdits: number,
): DiffOp[] | null {
  const n = a.length;
  const m = b.length;
  if (n === 0 && m === 0) {
    return [];
  }
  const max = n + m;
  const limit = Math.min(max, maxEdits);
  const offset = limit + 1;
  const v = new Int32Array(2 * limit + 3);
  // Trace of v before each step d, restricted to diagonals -d-1..d+1.
  const trace: Int32Array[] = [];
  let found = -1;

  outer: for (let d = 0; d <= limit; d++) {
    trace.push(v.slice(offset - d - 1, offset + d + 2));
    for (let k = -d; k <= d; k += 2) {
      let x: number;
      if (k === -d || (k !== d && v[offset + k - 1]! < v[offset + k + 1]!)) {
        x = v[offset + k + 1]!;
      } else {
        x = v[offset + k - 1]! + 1;
      }
      let y = x - k;
      while (x < n && y < m && a[x] === b[y]) {
        x++;
        y++;
      }
      v[offset + k] = x;
      if (x >= n && y >= m) {
        found = d;
        break outer;
      }
    }
  }
  if (found < 0) {
    return null;
  }

  const reversed: DiffOp[] = [];
  let x = n;
  let y = m;
  for (let d = found; d >= 0; d--) {
    const prev = trace[d]!;
    const at = (k: number): number => prev[k + d + 1]!;
    const k = x - y;
    if (d === 0) {
      while (x > 0 && y > 0) {
        reversed.push({ type: "equal", text: textA[x - 1]! });
        x--;
        y--;
      }
      break;
    }
    const prevK = k === -d || (k !== d && at(k - 1) < at(k + 1)) ? k + 1 : k - 1;
    const prevX = at(prevK);
    const prevY = prevX - prevK;
    while (x > prevX && y > prevY) {
      reversed.push({ type: "equal", text: textA[x - 1]! });
      x--;
      y--;
    }
    if (x === prevX) {
      reversed.push({ type: "add", text: textB[y - 1]! });
    } else {
      reversed.push({ type: "remove", text: textA[x - 1]! });
    }
    x = prevX;
    y = prevY;
  }
  return reversed.reverse();
}

/**
 * Order-preserving approximation for very different inputs: walks the new
 * lines and greedily matches each one to the next equal old line within a
 * window. Both sides are always rebuilt exactly; the edit script is just not
 * guaranteed to be the shortest.
 */
const APPROXIMATE_WINDOW = 500;

function approximateDiff(
  a: readonly number[],
  b: readonly number[],
  textA: readonly string[],
  textB: readonly string[],
): DiffOp[] {
  const positions = new Map<number, number[]>();
  a.forEach((id, index) => {
    const list = positions.get(id);
    if (list === undefined) {
      positions.set(id, [index]);
    } else {
      list.push(index);
    }
  });
  const cursor = new Map<number, number>();

  const ops: DiffOp[] = [];
  let nextA = 0;
  b.forEach((id, indexB) => {
    const list = positions.get(id);
    let match = -1;
    if (list !== undefined) {
      let i = cursor.get(id) ?? 0;
      while (i < list.length && list[i]! < nextA) {
        i++;
      }
      cursor.set(id, i);
      const candidate = list[i];
      if (candidate !== undefined && candidate - nextA <= APPROXIMATE_WINDOW) {
        match = candidate;
      }
    }
    if (match < 0) {
      ops.push({ type: "add", text: textB[indexB]! });
      return;
    }
    for (; nextA < match; nextA++) {
      ops.push({ type: "remove", text: textA[nextA]! });
    }
    ops.push({ type: "equal", text: textB[indexB]! });
    nextA = match + 1;
  });
  for (; nextA < a.length; nextA++) {
    ops.push({ type: "remove", text: textA[nextA]! });
  }
  return ops;
}

export type DiffLine =
  | { kind: "context" | "add" | "remove"; text: string }
  | { kind: "gap"; skipped: number };

export type CompactDiff = {
  lines: DiffLine[];
  added: number;
  removed: number;
  /** True when lines were dropped to respect the storage limits. */
  truncated: boolean;
};

/**
 * Keep changed lines plus `context` unchanged lines around each change and
 * collapse the rest into gap markers.
 */
export function compactDiff(
  ops: readonly DiffOp[],
  options: { context?: number; maxLines?: number; maxLineChars?: number } = {},
): CompactDiff {
  const context = options.context ?? 2;
  const maxLines = options.maxLines ?? Number.POSITIVE_INFINITY;
  const maxLineChars = options.maxLineChars ?? Number.POSITIVE_INFINITY;

  let added = 0;
  let removed = 0;
  const keep = new Array<boolean>(ops.length).fill(false);
  ops.forEach((op, i) => {
    if (op.type === "equal") {
      return;
    }
    if (op.type === "add") {
      added++;
    } else {
      removed++;
    }
    for (let j = Math.max(0, i - context); j <= Math.min(ops.length - 1, i + context); j++) {
      keep[j] = true;
    }
  });

  const lines: DiffLine[] = [];
  let truncated = false;
  let skipped = 0;
  const clip = (text: string): string => {
    if (text.length <= maxLineChars) {
      return text;
    }
    truncated = true;
    return clipText(text, maxLineChars);
  };
  for (let i = 0; i < ops.length; i++) {
    const op = ops[i]!;
    if (!keep[i]) {
      skipped++;
      continue;
    }
    if (lines.length >= maxLines) {
      truncated = true;
      break;
    }
    if (skipped > 0) {
      lines.push({ kind: "gap", skipped });
      skipped = 0;
    }
    const kind = op.type === "equal" ? "context" : op.type;
    lines.push({ kind, text: clip(op.text) });
  }
  if (!truncated && skipped > 0 && lines.length > 0) {
    lines.push({ kind: "gap", skipped });
  }
  return { lines, added, removed, truncated };
}
