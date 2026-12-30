import { describe, expect, it } from "vitest";
import {
  alignHeadingLevels,
  archivedCopyUrl,
  availabilityRequestUrl,
  isArchiveLookback,
  lookbackTarget,
  parseAvailability,
  parseWaybackTimestamp,
  restoreArchivedLinks,
  toWaybackTimestamp,
} from "./archive";

describe("Wayback timestamps", () => {
  it("round-trips a UTC time", () => {
    const ms = Date.UTC(2026, 10, 24, 9, 5, 7);
    expect(toWaybackTimestamp(ms)).toBe("20261124090507");
    expect(parseWaybackTimestamp("20261124090507")).toBe(ms);
  });

  it("refuses malformed and impossible timestamps", () => {
    for (const bad of ["", "2026112409050", "202611240905070", "2026112409050x", "20261324000000", "20260230000000", "20261124250000"]) {
      expect(parseWaybackTimestamp(bad)).toBeNull();
    }
  });

  it("builds the unmodified-copy address and refuses a bad timestamp", () => {
    expect(archivedCopyUrl("20261001195740", "https://stripe.com/pricing")).toBe(
      "https://web.archive.org/web/20261001195740id_/https://stripe.com/pricing",
    );
    expect(() => archivedCopyUrl("../../evil", "https://a.com/")).toThrow();
  });

  it("encodes the page address in the availability request", () => {
    const url = availabilityRequestUrl("https://a.com/p?x=1&y=2", Date.UTC(2026, 0, 2, 3, 4, 5));
    const parsed = new URL(url);
    expect(parsed.origin + parsed.pathname).toBe("https://archive.org/wayback/available");
    expect(parsed.searchParams.get("url")).toBe("https://a.com/p?x=1&y=2");
    expect(parsed.searchParams.get("timestamp")).toBe("20260102030405");
  });

  it("only accepts the listed lookbacks", () => {
    expect(isArchiveLookback(30)).toBe(true);
    expect(isArchiveLookback(365)).toBe(true);
    expect(isArchiveLookback(31)).toBe(false);
    expect(lookbackTarget(Date.UTC(2026, 11, 24), 30)).toBe(Date.UTC(2026, 10, 24));
  });
});

describe("parseAvailability", () => {
  it("reads a capture (body recorded from the live API)", () => {
    const body = {
      url: "https://stripe.com/pricing",
      archived_snapshots: {
        closest: {
          status: "200",
          available: true,
          url: "http://web.archive.org/web/20261001195740/https://stripe.com/pricing",
          timestamp: "20261001195740",
        },
      },
      timestamp: "20261001",
    };
    expect(parseAvailability(body)).toEqual({
      kind: "found",
      copy: { timestamp: "20261001195740", capturedAt: Date.UTC(2026, 9, 1, 19, 57, 40) },
    });
  });

  it("treats the archive's own timeout answer as an error (body recorded from the live API)", () => {
    const body = {
      url: "https://www.firecrawl.dev/pricing",
      archived_snapshots: {},
      timestamp: "20261101",
      error: { code: "timeout", message: "client timeout at 5.0 seconds" },
    };
    expect(parseAvailability(body).kind).toBe("error");
  });

  it("reports no copy when nothing is archived", () => {
    expect(parseAvailability({ url: "x", archived_snapshots: {} })).toEqual({ kind: "none" });
  });

  it("ignores captures of redirects and error pages", () => {
    for (const status of ["301", "404", "500"]) {
      const body = { archived_snapshots: { closest: { status, available: true, timestamp: "20261001195740" } } };
      expect(parseAvailability(body)).toEqual({ kind: "none" });
    }
  });

  it("rejects garbage", () => {
    expect(parseAvailability(null).kind).toBe("error");
    expect(parseAvailability("nope").kind).toBe("error");
    expect(
      parseAvailability({ archived_snapshots: { closest: { status: "200", available: true, timestamp: "garbage" } } }).kind,
    ).toBe("error");
  });
});

describe("restoreArchivedLinks", () => {
  const page = "https://www.acme.com/pricing";

  it("moves links that were relative on the page back to the page's own host", () => {
    expect(restoreArchivedLinks("[Docs](https://web.archive.org/docs) and <https://web.archive.org>", page)).toBe(
      "[Docs](https://www.acme.com/docs) and <https://www.acme.com>",
    );
  });

  it("drops the archive's /web/<time>/ prefix, with or without a flag", () => {
    expect(
      restoreArchivedLinks(
        "[a](https://web.archive.org/web/20261124080000/https://other.com/x) [b](http://web.archive.org/web/20261124080000id_/http://www.acme.com/y)",
        page,
      ),
    ).toBe("[a](https://other.com/x) [b](http://www.acme.com/y)");
  });

  it("leaves other text alone", () => {
    const text = "See archive.org and https://acme.com/web.archive.org for $20";
    expect(restoreArchivedLinks(text, page)).toBe(text);
  });
});

describe("alignHeadingLevels", () => {
  it("gives a heading the level it has in the newer copy", () => {
    expect(alignHeadingLevels(["### Free", "text", "# Pro", "## Gone"], ["## Free", "text", "## Pro"])).toEqual([
      "## Free",
      "text",
      "## Pro",
      "## Gone",
    ]);
  });

  it("does not touch plain lines or headings whose text changed", () => {
    expect(alignHeadingLevels(["Free", "### Hobby plan"], ["## Free", "## Hobby"])).toEqual(["Free", "### Hobby plan"]);
  });
});
