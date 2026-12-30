/**
 * Comparing a page with an older copy kept by the Internet Archive's Wayback
 * Machine. Pure helpers shared by the backend (lookup and parsing) and the
 * frontend (the choice of how far back to look).
 */

/** How far back a comparison may look, in days. */
export const ARCHIVE_LOOKBACK_DAYS = [30, 90, 365] as const;
export type ArchiveLookback = (typeof ARCHIVE_LOOKBACK_DAYS)[number];

export const WAYBACK_AVAILABILITY_URL = "https://archive.org/wayback/available";

const DAY_MS = 24 * 60 * 60 * 1000;

export function isArchiveLookback(value: number): value is ArchiveLookback {
  return (ARCHIVE_LOOKBACK_DAYS as readonly number[]).includes(value);
}

export function describeLookback(days: ArchiveLookback): string {
  switch (days) {
    case 30:
      return "About a month ago";
    case 90:
      return "About 3 months ago";
    case 365:
      return "About a year ago";
  }
}

export function lookbackTarget(now: number, days: ArchiveLookback): number {
  return now - days * DAY_MS;
}

/** A Wayback timestamp (YYYYMMDDhhmmss, UTC) for a time in milliseconds. */
export function toWaybackTimestamp(ms: number): string {
  const date = new Date(ms);
  const pad = (value: number, width = 2) => String(value).padStart(width, "0");
  return (
    pad(date.getUTCFullYear(), 4) +
    pad(date.getUTCMonth() + 1) +
    pad(date.getUTCDate()) +
    pad(date.getUTCHours()) +
    pad(date.getUTCMinutes()) +
    pad(date.getUTCSeconds())
  );
}

/** Parses a 14-digit Wayback timestamp; null if it is not a real UTC date and time. */
export function parseWaybackTimestamp(timestamp: string): number | null {
  const match = /^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})$/.exec(timestamp);
  if (match === null) {
    return null;
  }
  const [year, month, day, hour, minute, second] = match.slice(1).map(Number) as [
    number,
    number,
    number,
    number,
    number,
    number,
  ];
  const ms = Date.UTC(year, month - 1, day, hour, minute, second);
  // Date.UTC rolls over out-of-range parts (month 13, day 32); refuse those.
  return toWaybackTimestamp(ms) === timestamp ? ms : null;
}

/**
 * The address of the archived copy as originally served: the `id_` flag asks
 * the Wayback Machine for the page without its toolbar and without rewriting
 * links, so the text matches what the live page would give.
 */
export function archivedCopyUrl(timestamp: string, url: string): string {
  if (parseWaybackTimestamp(timestamp) === null) {
    throw new Error("Invalid Wayback timestamp");
  }
  return `https://web.archive.org/web/${timestamp}id_/${url}`;
}

export function availabilityRequestUrl(url: string, targetMs: number): string {
  const params = new URLSearchParams({ url, timestamp: toWaybackTimestamp(targetMs) });
  return `${WAYBACK_AVAILABILITY_URL}?${params.toString()}`;
}

export type ArchivedCopy = { timestamp: string; capturedAt: number };

export type AvailabilityResult =
  | { kind: "found"; copy: ArchivedCopy }
  | { kind: "none" }
  /** The archive answered with its own error (it reports timeouts this way). */
  | { kind: "error"; message: string };

/**
 * Reads the Wayback availability API's answer. Only a capture that was served
 * with HTTP 200 counts: a capture of a redirect or an error page has nothing
 * to compare.
 */
export function parseAvailability(body: unknown): AvailabilityResult {
  if (!isRecord(body)) {
    return { kind: "error", message: "The Internet Archive returned an unexpected response." };
  }
  const snapshots = isRecord(body.archived_snapshots) ? body.archived_snapshots : {};
  const closest = isRecord(snapshots.closest) ? snapshots.closest : null;
  if (closest === null) {
    if (isRecord(body.error)) {
      return { kind: "error", message: "The Internet Archive did not answer in time." };
    }
    return { kind: "none" };
  }
  if (closest.available !== true || closest.status !== "200" || typeof closest.timestamp !== "string") {
    return { kind: "none" };
  }
  const capturedAt = parseWaybackTimestamp(closest.timestamp);
  if (capturedAt === null) {
    return { kind: "error", message: "The Internet Archive returned an unexpected response." };
  }
  return { kind: "found", copy: { timestamp: closest.timestamp, capturedAt } };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

const WAYBACK_PREFIX = /https?:\/\/web\.archive\.org\/web\/\d{1,14}(?:[a-z]{2}_)?\/(?=https?:\/\/)/gi;
// The archive host followed by a path that is not one of its own /web/<time>
// addresses, or by nothing at all: a link that was relative on the page.
const WAYBACK_HOST = /https?:\/\/web\.archive\.org(?=\/(?!web\/\d)|[\s)\]"'>]|$)/gi;

/**
 * Puts the page's own links back into the text of an archived copy.
 *
 * Firecrawl reads the copy from web.archive.org, so a link that was relative
 * on the page (`/pricing`) comes back on the archive host
 * (`https://web.archive.org/pricing`), and some links keep the archive's
 * `/web/<time>/` prefix. Left alone, every such link reads as a changed line
 * although the page never changed it.
 */
export function restoreArchivedLinks(markdown: string, pageUrl: string): string {
  const origin = new URL(pageUrl).origin;
  return markdown.replace(WAYBACK_PREFIX, "").replace(WAYBACK_HOST, origin);
}

const HEADING = /^(#{1,6})\s+(.*)$/;

/**
 * Gives a heading in the older copy the level the same heading has in the
 * newer copy. The archived and the live page are read separately, and the
 * same heading can come back one level apart (`### Free` and `## Free`),
 * which is a difference in how the page was read, not in what it says.
 * Headings whose text changed, or that the newer copy lacks, are untouched.
 */
export function alignHeadingLevels(olderLines: readonly string[], newerLines: readonly string[]): string[] {
  const levels = new Map<string, string>();
  for (const line of newerLines) {
    const [, hashes, text] = HEADING.exec(line) ?? [];
    if (hashes !== undefined && text !== undefined && !levels.has(text)) {
      levels.set(text, hashes);
    }
  }
  return olderLines.map((line) => {
    const [, hashes, text] = HEADING.exec(line) ?? [];
    const level = text === undefined ? undefined : levels.get(text);
    return hashes === undefined || level === undefined || level === hashes ? line : `${level} ${text}`;
  });
}
