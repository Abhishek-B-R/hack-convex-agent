/**
 * The private change feed: an Atom document of recent changes for one browser
 * key, served by a Convex HTTP action so any feed reader (or Slack's RSS app)
 * can follow it.
 *
 * The feed address carries a token derived from the key's hash. The token
 * only reads the feed: it cannot be turned back into the key or its hash, and
 * every change to pages still needs the key itself.
 */
import { figureMove } from "./numbers";
import { sha256Hex } from "./ownerKey";
import { readableLine, toWellFormed } from "./text";

export const FEED_PATH = "/feed";
export const FEED_TOKEN_PATTERN = /^[0-9a-f]{64}$/;
/** Changes listed in a feed, newest first. */
export const FEED_MAX_ENTRIES = 30;
/** Diff lines shown per entry; the full record stays in the app. */
export const FEED_MAX_LINES_PER_ENTRY = 60;

const FEED_TOKEN_CONTEXT = "fineprint-feed-v1:";

export async function feedTokenFor(ownerHash: string): Promise<string> {
  return await sha256Hex(FEED_TOKEN_CONTEXT + ownerHash);
}

export function isFeedToken(value: string): boolean {
  return FEED_TOKEN_PATTERN.test(value);
}

/**
 * The HTTP actions address that belongs to a Convex client address: cloud
 * deployments serve them on `.convex.site`, a local backend one port higher.
 * Null when it cannot be worked out.
 */
export function convexSiteUrl(convexUrl: string): string | null {
  let parsed: URL;
  try {
    parsed = new URL(convexUrl);
  } catch {
    return null;
  }
  if (parsed.protocol === "https:" && parsed.hostname.endsWith(".convex.cloud")) {
    return `https://${parsed.hostname.slice(0, -".convex.cloud".length)}.convex.site`;
  }
  if (parsed.protocol === "http:" && (parsed.hostname === "127.0.0.1" || parsed.hostname === "localhost") && parsed.port !== "") {
    return `http://${parsed.hostname}:${Number(parsed.port) + 1}`;
  }
  return null;
}

export function feedUrl(siteUrl: string, token: string): string {
  return `${siteUrl}${FEED_PATH}?token=${token}`;
}

export type FeedDiffLine = { kind: "context" | "add" | "remove"; text: string } | { kind: "gap"; skipped: number };

export type FeedEntry = {
  id: string;
  label: string;
  pageUrl: string;
  detectedAt: number;
  added: number;
  removed: number;
  synthetic: boolean;
  numberChanges: { before: string; after: string; line: string }[];
  lines: FeedDiffLine[];
};

/** Removes characters XML 1.0 cannot carry, then escapes markup. */
export function xmlText(value: string): string {
  return (
    toWellFormed(value)
      // eslint-disable-next-line no-control-regex -- control characters are exactly what this removes
      .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&apos;")
  );
}

export function entryTitle(entry: FeedEntry): string {
  const prefix = entry.synthetic ? "[Synthetic] " : "";
  const figures = entry.numberChanges.slice(0, 3).map((figure) => {
    const move = figureMove(figure.before, figure.after);
    return `${figure.before} → ${figure.after}${move === null ? "" : ` (${move})`}`;
  });
  const summary =
    figures.length > 0
      ? figures.join(", ") + (entry.numberChanges.length > 3 ? ` and ${entry.numberChanges.length - 3} more` : "")
      : `${entry.added} added, ${entry.removed} removed`;
  return `${prefix}${entry.label}: ${summary}`;
}

/** Plain-text body: figures first, then the changed lines in diff form. */
export function entryBody(entry: FeedEntry): string {
  const parts: string[] = [];
  if (entry.synthetic) {
    parts.push("Synthetic demo data: this deployment has no Firecrawl key, so this is not the real page.", "");
  }
  parts.push(entry.pageUrl, "");
  if (entry.numberChanges.length > 0) {
    parts.push("Figures that changed:");
    for (const figure of entry.numberChanges) {
      const move = figureMove(figure.before, figure.after);
      parts.push(`  ${figure.before} → ${figure.after}${move === null ? "" : `, ${move}`}   (${readableLine(figure.line)})`);
    }
    parts.push("");
  }
  parts.push(`${entry.added} lines added, ${entry.removed} removed:`);
  const shown = entry.lines.slice(0, FEED_MAX_LINES_PER_ENTRY);
  for (const line of shown) {
    if (line.kind === "gap") {
      parts.push(`  … ${line.skipped} unchanged ${line.skipped === 1 ? "line" : "lines"}`);
    } else {
      parts.push(`${line.kind === "add" ? "+ " : line.kind === "remove" ? "- " : "  "}${line.text}`);
    }
  }
  if (entry.lines.length > shown.length) {
    parts.push(`  … ${entry.lines.length - shown.length} more lines in Fineprint`);
  }
  return parts.join("\n");
}

export function renderAtomFeed(options: { selfUrl: string; feedId: string; entries: FeedEntry[]; now: number }): string {
  const updated = options.entries.reduce((latest, entry) => Math.max(latest, entry.detectedAt), 0) || options.now;
  const out = [
    '<?xml version="1.0" encoding="utf-8"?>',
    '<feed xmlns="http://www.w3.org/2005/Atom">',
    "  <title>Fineprint: changes to your watched pages</title>",
    `  <id>${xmlText(options.feedId)}</id>`,
    `  <updated>${new Date(updated).toISOString()}</updated>`,
    `  <link rel="self" type="application/atom+xml" href="${xmlText(options.selfUrl)}"/>`,
    "  <author><name>Fineprint</name></author>",
    "  <generator>Fineprint</generator>",
  ];
  for (const entry of options.entries) {
    const when = new Date(entry.detectedAt).toISOString();
    out.push(
      "  <entry>",
      `    <id>${xmlText(entry.id)}</id>`,
      `    <title type="text">${xmlText(entryTitle(entry))}</title>`,
      `    <updated>${when}</updated>`,
      `    <published>${when}</published>`,
      `    <link rel="alternate" href="${xmlText(entry.pageUrl)}"/>`,
      `    <content type="text">${xmlText(entryBody(entry))}</content>`,
      "  </entry>",
    );
  }
  out.push("</feed>", "");
  return out.join("\n");
}
