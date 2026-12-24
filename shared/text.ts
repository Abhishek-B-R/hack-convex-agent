/**
 * String helpers that never produce lone UTF-16 surrogates. Convex refuses
 * strings containing them, so every cut of untrusted text goes through here.
 */

const LONE_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g;

/** Replaces lone surrogates with U+FFFD, like String.prototype.toWellFormed. */
export function toWellFormed(text: string): string {
  return text.replace(LONE_SURROGATE, "\uFFFD");
}

/** First `max` UTF-16 units, moved back one if the cut would split a surrogate pair. */
export function safeSlice(text: string, max: number): string {
  if (text.length <= max) {
    return text;
  }
  let end = Math.max(0, max);
  const last = text.charCodeAt(end - 1);
  if (end > 0 && last >= 0xd800 && last <= 0xdbff) {
    end -= 1;
  }
  return text.slice(0, end);
}

/** Like safeSlice, with an ellipsis when something was cut. */
export function clip(text: string, max: number): string {
  return text.length <= max ? text : `${safeSlice(text, max)}…`;
}

/** Zero-width characters and bidirectional overrides that can hide or reorder text. */
const INVISIBLE = /[\u200B-\u200F\u202A-\u202E\u2060-\u2064\u2066-\u2069\uFEFF]/g;

export function stripInvisible(text: string): string {
  return text.replace(INVISIBLE, "");
}

/**
 * A markdown line as a reader would see it: leading list markers, heading
 * marks and quote marks removed. Used only for display; stored text is untouched.
 */
export function readableLine(line: string): string {
  const stripped = line.replace(/^\s*(?:(?:[-*+]|\d{1,3}[.)])\s+|#{1,6}\s+|>\s*)+/, "").trim();
  return stripped === "" ? line.trim() : stripped;
}
