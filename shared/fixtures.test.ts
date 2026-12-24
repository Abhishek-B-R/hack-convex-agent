import { describe, expect, it } from "vitest";
import { compactDiff, diffLines, normalizeLines } from "./diff";
import { FIXTURE_NOTICE, FixtureFetchError, fixtureArchivePage, fixturePage, pickTemplate } from "./fixtures";
import { findNumberChanges } from "./numbers";

describe("fixturePage", () => {
  it("labels every page as synthetic", () => {
    for (const url of ["https://a.com/pricing", "https://a.com/terms", "https://a.com/changelog", "https://a.com/"]) {
      const page = fixturePage(url, 0);
      expect(page.title).toContain("synthetic fixture");
      expect(page.markdown.startsWith(FIXTURE_NOTICE)).toBe(true);
    }
  });

  it("is deterministic", () => {
    expect(fixturePage("https://a.com/pricing", 3)).toEqual(fixturePage("https://a.com/pricing", 3));
  });

  it("changes on every other check", () => {
    const url = "https://acme.com/pricing";
    expect(fixturePage(url, 1)).not.toEqual(fixturePage(url, 0));
    expect(fixturePage(url, 2)).toEqual(fixturePage(url, 1));
    expect(fixturePage(url, 3)).not.toEqual(fixturePage(url, 2));
  });

  it("produces number changes a reader can see", () => {
    const url = "https://acme.com/pricing";
    const ops = diffLines(normalizeLines(fixturePage(url, 0).markdown), normalizeLines(fixturePage(url, 1).markdown)).ops;
    expect(findNumberChanges(ops).map((c) => `${c.before}->${c.after}`)).toEqual(["$20->$25", "$49->$59"]);
    expect(compactDiff(ops).added).toBeGreaterThan(0);
  });

  it("simulates an unreachable site for .invalid hosts", () => {
    expect(() => fixturePage("https://down.invalid/", 0)).toThrow(FixtureFetchError);
  });

  it("picks a template from the path", () => {
    expect(pickTemplate("https://x.com/legal/privacy")).toBe("terms");
    expect(pickTemplate("https://x.com/plans")).toBe("pricing");
    expect(pickTemplate("https://x.com/releases")).toBe("changelog");
  });
});

describe("fixtureArchivePage", () => {
  it("is labelled synthetic and older than every checked revision", () => {
    for (const url of ["https://acme.com/pricing", "https://acme.com/terms", "https://acme.com/changelog"]) {
      const page = fixtureArchivePage(url);
      expect(page.title).toContain("synthetic archived copy");
      expect(page.markdown.startsWith(FIXTURE_NOTICE)).toBe(true);
      for (const version of [0, 1, 3, 5, 7]) {
        expect(page.markdown).not.toEqual(fixturePage(url, version).markdown);
      }
    }
  });

  it("shows figure changes against the first copy", () => {
    const url = "https://acme.com/pricing";
    const ops = diffLines(normalizeLines(fixtureArchivePage(url).markdown), normalizeLines(fixturePage(url, 0).markdown)).ops;
    expect(findNumberChanges(ops).map((c) => `${c.before}->${c.after}`)).toEqual(["$15->$20", "10 seats->5 seats", "$39->$49", "20%->15%"]);
  });

  it("simulates an unreachable archive for .invalid hosts", () => {
    expect(() => fixtureArchivePage("https://down.invalid/")).toThrow(FixtureFetchError);
  });
});
