import { describe, expect, it } from "vitest";
import { convexSiteUrl, entryBody, entryTitle, feedTokenFor, isFeedToken, renderAtomFeed, xmlText, type FeedEntry } from "./feed";
import { hashOwnerKey } from "./ownerKey";

const entry: FeedEntry = {
  id: "urn:fineprint:change:abc",
  label: "Acme pricing",
  pageUrl: "https://acme.com/pricing?a=1&b=2",
  detectedAt: Date.UTC(2026, 11, 24, 10, 0, 0),
  added: 1,
  removed: 1,
  synthetic: false,
  numberChanges: [{ before: "$20", after: "$25", line: "Pro: $25 per month" }],
  lines: [
    { kind: "gap", skipped: 3 },
    { kind: "remove", text: "Pro: $20 per month" },
    { kind: "add", text: "Pro: $25 per month" },
    { kind: "context", text: "Team" },
  ],
};

describe("feed tokens", () => {
  it("derives a stable token per key that is neither the key nor its hash", async () => {
    const hash = await hashOwnerKey("A".repeat(43));
    const token = await feedTokenFor(hash);
    expect(isFeedToken(token)).toBe(true);
    expect(token).toBe(await feedTokenFor(hash));
    expect(token).not.toBe(hash);
    expect(await feedTokenFor(await hashOwnerKey("B".repeat(43)))).not.toBe(token);
  });

  it("only accepts 64 lowercase hex characters", () => {
    expect(isFeedToken("a".repeat(64))).toBe(true);
    for (const bad of ["", "a".repeat(63), "a".repeat(65), "A".repeat(64), `${"a".repeat(63)}g`, `${"a".repeat(64)}\n`]) {
      expect(isFeedToken(bad)).toBe(false);
    }
  });
});

describe("convexSiteUrl", () => {
  it("maps cloud and local client addresses to their HTTP action address", () => {
    expect(convexSiteUrl("https://happy-animal-123.convex.cloud")).toBe("https://happy-animal-123.convex.site");
    expect(convexSiteUrl("https://happy-animal-123.convex.cloud/")).toBe("https://happy-animal-123.convex.site");
    expect(convexSiteUrl("http://127.0.0.1:3210")).toBe("http://127.0.0.1:3211");
    expect(convexSiteUrl("http://localhost:3210")).toBe("http://localhost:3211");
  });

  it("gives up on anything else", () => {
    for (const other of ["", "not a url", "http://happy.convex.cloud", "https://convex.cloud.evil.com", "https://self-hosted.example.com", "http://127.0.0.1"]) {
      expect(convexSiteUrl(other)).toBeNull();
    }
  });
});

describe("feed entries", () => {
  it("leads the title with the figures that moved", () => {
    expect(entryTitle(entry)).toBe("Acme pricing: $20 → $25 (up 25%)");
    expect(entryTitle({ ...entry, numberChanges: [] })).toBe("Acme pricing: 1 added, 1 removed");
    const many = Array.from({ length: 5 }, (_, i) => ({ before: `${i}`, after: `${i + 1}`, line: "x" }));
    expect(entryTitle({ ...entry, numberChanges: many })).toBe("Acme pricing: 0 → 1 (up), 1 → 2 (up 100%), 2 → 3 (up 50%) and 2 more");
    expect(entryTitle({ ...entry, synthetic: true })).toMatch(/^\[Synthetic\] /);
  });

  it("writes the diff as plain text and caps its length", () => {
    const body = entryBody(entry);
    expect(body).toContain("- Pro: $20 per month\n+ Pro: $25 per month\n  Team");
    expect(body).toContain("… 3 unchanged lines");
    expect(body).toContain("$20 → $25, up 25%   (Pro: $25 per month)");
    const long = entryBody({ ...entry, lines: Array.from({ length: 100 }, (_, i) => ({ kind: "add" as const, text: `line ${i}` })) });
    expect(long).toContain("line 59");
    expect(long).not.toContain("line 60");
    expect(long).toContain("40 more lines in Fineprint");
    expect(entryBody({ ...entry, synthetic: true })).toMatch(/^Synthetic demo data/);
  });
});

describe("renderAtomFeed", () => {
  it("escapes markup and drops characters XML cannot carry", () => {
    expect(xmlText(`<script>&"'`)).toBe("&lt;script&gt;&amp;&quot;&apos;");
    expect(xmlText("a\u0000b\u0008c\u000Bd\uFFFEe\uD800f\tg\nh")).toBe("abcde\uFFFDf\tg\nh");
  });

  it("produces a well-formed Atom document from hostile page text", () => {
    const hostile: FeedEntry = {
      ...entry,
      label: `</title><script>alert(1)</script>`,
      lines: [{ kind: "add", text: "]]> <!-- & \u0001 \uDC00 <![CDATA[" }],
    };
    const xml = renderAtomFeed({ selfUrl: "https://x.convex.site/feed?token=t&x=1", feedId: "urn:fineprint:feed:1", entries: [hostile], now: 0 });
    // Every tag in the output is one the renderer wrote; page text never adds markup.
    const tags = Array.from(xml.matchAll(/<\/?([a-z?][a-z]*)/g), (match) => match[1]);
    expect(new Set(tags)).toEqual(
      new Set(["?xml", "feed", "title", "id", "updated", "link", "author", "name", "generator", "entry", "published", "content"]),
    );
    expect(xml).not.toContain("<script");
    expect(xml).not.toContain("]]>");
    expect(xml).not.toContain("\u0001");
    expect(xml).toContain("&lt;/title&gt;&lt;script&gt;alert(1)&lt;/script&gt;");
    expect(xml).toContain('href="https://x.convex.site/feed?token=t&amp;x=1"');
    expect(xml.match(/<entry>/g)).toHaveLength(1);
  });

  it("uses the newest entry as the feed's update time, or now when empty", () => {
    const xml = renderAtomFeed({ selfUrl: "s", feedId: "f", entries: [], now: Date.UTC(2026, 0, 1) });
    expect(xml).toContain("<updated>2026-01-01T00:00:00.000Z</updated>");
    const withEntry = renderAtomFeed({ selfUrl: "s", feedId: "f", entries: [entry], now: 0 });
    expect(withEntry).toContain("<updated>2026-12-24T10:00:00.000Z</updated>");
  });
});
