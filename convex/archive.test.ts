import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { setup } from "./test.setup";

const ALICE = "A".repeat(43);
const BOB = "B".repeat(43);

type T = ReturnType<typeof setup>;

async function settle(t: T): Promise<void> {
  await t.finishAllScheduledFunctions(vi.runAllTimers);
}

async function watchWithCopy(t: T, url = "https://acme.com/pricing"): Promise<Id<"watches">> {
  const watchId = await t.mutation(api.watches.create, { ownerKey: ALICE, url, intervalMinutes: 60 });
  await settle(t);
  return watchId;
}

async function watchView(t: T, watchId: Id<"watches">) {
  const result = await t.query(api.watches.get, { ownerKey: ALICE, watchId });
  if (result === null) {
    throw new Error("watch not found");
  }
  return result.watch;
}

async function changesFor(t: T, watchId: Id<"watches">) {
  const result = await t.query(api.changes.listForWatch, {
    ownerKey: ALICE,
    watchId,
    paginationOpts: { numItems: 20, cursor: null },
  });
  return result.page;
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

function firecrawlOk(markdown: string): Response {
  return json({ success: true, data: { markdown, metadata: { title: "Page", statusCode: 200 } } });
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(Date.UTC(2026, 11, 24, 12, 0, 0));
  vi.stubEnv("FIRECRAWL_API_KEY", "");
  vi.stubEnv("DAILY_CHECK_BUDGET", "");
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("comparing with an archived copy in demo mode", () => {
  it("stores a labelled synthetic change record with figure changes", async () => {
    const t = setup();
    const watchId = await watchWithCopy(t);
    const before = await watchView(t, watchId);

    const monthBefore = Date.now() - 30 * 24 * 60 * 60 * 1000;
    await t.mutation(api.archive.compare, { ownerKey: ALICE, watchId, lookbackDays: 30 });
    expect((await watchView(t, watchId)).archiveCompare).toMatchObject({ status: "running", lookbackDays: 30 });
    await settle(t);

    const watch = await watchView(t, watchId);
    expect(watch.archiveCompare).toMatchObject({ status: "done", identical: false });
    const compared = watch.archiveCompare?.status === "done" ? watch.archiveCompare.capturedAt : 0;
    expect(Math.abs(compared - monthBefore)).toBeLessThan(1000);
    // A comparison is not a newly detected change.
    expect(watch.changeCount).toBe(before.changeCount);
    expect(watch.lastChangeAt).toBe(before.lastChangeAt);

    const changes = await changesFor(t, watchId);
    expect(changes).toHaveLength(1);
    expect(changes[0]).toMatchObject({ source: "fixture", archivedAt: compared });
    expect(changes[0]!.numberChanges.map((c) => `${c.before}->${c.after}`)).toContain("$15->$20");
  });

  it("refuses before the first copy, for a bad lookback, for another key and while running", async () => {
    const t = setup();
    const watchId = await t.mutation(api.watches.create, { ownerKey: ALICE, url: "https://acme.com/pricing", intervalMinutes: 60 });
    // The first check is scheduled but has not run, so no copy is saved yet.
    await expect(t.mutation(api.archive.compare, { ownerKey: ALICE, watchId, lookbackDays: 30 })).rejects.toMatchObject({
      data: { code: "invalid_input" },
    });
    await settle(t);

    await expect(t.mutation(api.archive.compare, { ownerKey: ALICE, watchId, lookbackDays: 31 })).rejects.toMatchObject({
      data: { code: "invalid_input" },
    });
    await expect(t.mutation(api.archive.compare, { ownerKey: BOB, watchId, lookbackDays: 30 })).rejects.toMatchObject({
      data: { code: "not_found" },
    });
    await t.mutation(api.archive.compare, { ownerKey: ALICE, watchId, lookbackDays: 90 });
    await expect(t.mutation(api.archive.compare, { ownerKey: ALICE, watchId, lookbackDays: 90 })).rejects.toMatchObject({
      data: { code: "already_running" },
    });
    await settle(t);
    expect((await watchView(t, watchId)).archiveCompare?.status).toBe("done");
  });

  it("reports a synthetic failure for an unreachable host", async () => {
    const t = setup();
    const watchId = await watchWithCopy(t, "https://acme.com/pricing");
    // Swap the address for a .invalid one so only the archive read fails.
    await t.run(async (ctx) => ctx.db.patch("watches", watchId, { url: "https://down.invalid/pricing" }));
    await t.mutation(api.archive.compare, { ownerKey: ALICE, watchId, lookbackDays: 30 });
    await settle(t);
    expect((await watchView(t, watchId)).archiveCompare).toMatchObject({ status: "error" });
    expect(await changesFor(t, watchId)).toHaveLength(0);
  });

  it("ignores the result of a superseded run", async () => {
    const t = setup();
    const watchId = await watchWithCopy(t);
    const snapshotId = (await watchView(t, watchId)).latestSnapshotId!;
    await t.mutation(internal.archive.recordCompare, {
      watchId,
      runId: "not-the-current-run",
      outcome: { kind: "done", capturedAt: 1, toSnapshotId: snapshotId, source: "fixture", change: null },
    });
    expect((await watchView(t, watchId)).archiveCompare).toBeUndefined();
  });

  it("allows a new comparison once a stuck one is stale", async () => {
    const t = setup();
    const watchId = await watchWithCopy(t);
    await t.run(async (ctx) =>
      ctx.db.patch("watches", watchId, {
        archiveCompare: { status: "running", runId: "lost", startedAt: Date.now() - 11 * 60_000, lookbackDays: 30 },
      }),
    );
    await t.mutation(api.archive.compare, { ownerKey: ALICE, watchId, lookbackDays: 30 });
    await settle(t);
    expect((await watchView(t, watchId)).archiveCompare?.status).toBe("done");
  });
});

describe("comparing with an archived copy through Firecrawl", () => {
  const capture = {
    url: "https://acme.com/pricing",
    archived_snapshots: {
      closest: { status: "200", available: true, url: "http://web.archive.org/web/20261124080000/https://acme.com/pricing", timestamp: "20261124080000" },
    },
  };

  function routes(handlers: { archive: () => Response; scrape: (body: { url: string }) => Response }) {
    return vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input);
      if (url.startsWith("https://archive.org/wayback/available?")) {
        return handlers.archive();
      }
      if (url === "https://api.firecrawl.dev/v2/scrape") {
        return handlers.scrape(JSON.parse(String(init?.body)) as { url: string });
      }
      throw new Error(`unexpected request to ${url}`);
    });
  }

  it("looks up the capture, reads it through Firecrawl and diffs it against today's copy", async () => {
    vi.stubEnv("FIRECRAWL_API_KEY", "fc-test-key");
    const fetchMock = routes({
      archive: () => json(capture),
      scrape: ({ url }) =>
        firecrawlOk(url.startsWith("https://web.archive.org/") ? "# Pricing\n\nPro: $20 per month" : "# Pricing\n\nPro: $25 per month"),
    });
    vi.stubGlobal("fetch", fetchMock);
    const t = setup();
    const watchId = await watchWithCopy(t);

    await t.mutation(api.archive.compare, { ownerKey: ALICE, watchId, lookbackDays: 30 });
    await settle(t);

    const archiveCall = fetchMock.mock.calls.find(([input]) => String(input).startsWith("https://archive.org/"));
    const lookup = new URL(String(archiveCall![0]));
    expect(lookup.searchParams.get("url")).toBe("https://acme.com/pricing");
    expect(lookup.searchParams.get("timestamp")).toBe("20261124120000");
    const scrapedUrls = fetchMock.mock.calls
      .filter(([input]) => String(input) === "https://api.firecrawl.dev/v2/scrape")
      .map(([, init]) => (JSON.parse(String(init?.body)) as { url: string }).url);
    expect(scrapedUrls).toEqual(["https://acme.com/pricing", "https://web.archive.org/web/20261124080000id_/https://acme.com/pricing"]);

    const [change] = await changesFor(t, watchId);
    expect(change).toMatchObject({ source: "firecrawl", archivedAt: Date.UTC(2026, 10, 24, 8, 0, 0), added: 1, removed: 1 });
    expect(change!.numberChanges).toEqual([{ before: "$20", after: "$25", line: "Pro: $25 per month" }]);
  });

  it("stores nothing when the archived copy matches", async () => {
    vi.stubEnv("FIRECRAWL_API_KEY", "fc-test-key");
    vi.stubGlobal("fetch", routes({ archive: () => json(capture), scrape: () => firecrawlOk("# Same\n\ntext") }));
    const t = setup();
    const watchId = await watchWithCopy(t);
    await t.mutation(api.archive.compare, { ownerKey: ALICE, watchId, lookbackDays: 365 });
    await settle(t);
    expect((await watchView(t, watchId)).archiveCompare).toMatchObject({ status: "done", identical: true });
    expect(await changesFor(t, watchId)).toHaveLength(0);
  });

  it("does not count links and heading levels changed by reading through the archive", async () => {
    vi.stubEnv("FIRECRAWL_API_KEY", "fc-test-key");
    const live = "## Pro\n\n[Start](https://acme.com/start) for $25\n\n[Docs](https://acme.com/docs)";
    const archived =
      "### Pro\n\n[Start](https://web.archive.org/start) for $20\n\n[Docs](https://web.archive.org/web/20261124080000/https://acme.com/docs)";
    vi.stubGlobal(
      "fetch",
      routes({ archive: () => json(capture), scrape: ({ url }) => firecrawlOk(url.startsWith("https://web.archive.org/") ? archived : live) }),
    );
    const t = setup();
    const watchId = await watchWithCopy(t);
    await t.mutation(api.archive.compare, { ownerKey: ALICE, watchId, lookbackDays: 30 });
    await settle(t);

    const [change] = await changesFor(t, watchId);
    expect(change).toMatchObject({ added: 1, removed: 1 });
    expect(change!.lines.filter((line) => line.kind === "add" || line.kind === "remove")).toEqual([
      { kind: "remove", text: "[Start](https://acme.com/start) for $20" },
      { kind: "add", text: "[Start](https://acme.com/start) for $25" },
    ]);
  });

  it("says so when the archive has no copy, or does not answer", async () => {
    vi.stubEnv("FIRECRAWL_API_KEY", "fc-test-key");
    let archiveAnswer = (): Response => json({ url: "x", archived_snapshots: {} });
    vi.stubGlobal("fetch", routes({ archive: () => archiveAnswer(), scrape: () => firecrawlOk("# Page") }));
    const t = setup();
    const watchId = await watchWithCopy(t);

    await t.mutation(api.archive.compare, { ownerKey: ALICE, watchId, lookbackDays: 30 });
    await settle(t);
    expect((await watchView(t, watchId)).archiveCompare).toMatchObject({
      status: "error",
      message: "The Internet Archive has no saved copy of this page to compare with.",
    });

    archiveAnswer = () => json({ archived_snapshots: {}, error: { code: "timeout", message: "client timeout at 5.0 seconds" } });
    await t.mutation(api.archive.compare, { ownerKey: ALICE, watchId, lookbackDays: 30 });
    await settle(t);
    expect((await watchView(t, watchId)).archiveCompare).toMatchObject({
      status: "error",
      message: "The Internet Archive did not answer in time. Try again in a few minutes.",
    });

    archiveAnswer = () => new Response("busy", { status: 503 });
    await t.mutation(api.archive.compare, { ownerKey: ALICE, watchId, lookbackDays: 30 });
    await settle(t);
    expect((await watchView(t, watchId)).archiveCompare).toMatchObject({
      status: "error",
      message: "The Internet Archive returned HTTP 503. Try again in a few minutes.",
    });
  });

  it("refuses a capture that is newer than the latest saved copy", async () => {
    vi.stubEnv("FIRECRAWL_API_KEY", "fc-test-key");
    const future = { archived_snapshots: { closest: { status: "200", available: true, timestamp: "20261225000000" } } };
    const fetchMock = routes({ archive: () => json(future), scrape: () => firecrawlOk("# Page") });
    vi.stubGlobal("fetch", fetchMock);
    const t = setup();
    const watchId = await watchWithCopy(t);
    await t.mutation(api.archive.compare, { ownerKey: ALICE, watchId, lookbackDays: 30 });
    await settle(t);
    expect((await watchView(t, watchId)).archiveCompare).toMatchObject({ status: "error", message: expect.stringContaining("newer than the latest copy") });
    // The archived page was never read, so no Firecrawl credit was spent on it.
    expect(fetchMock.mock.calls.filter(([input]) => String(input).includes("firecrawl"))).toHaveLength(1);
    expect(await changesFor(t, watchId)).toHaveLength(0);
  });

  it("reports a Firecrawl failure on the archived copy", async () => {
    vi.stubEnv("FIRECRAWL_API_KEY", "fc-test-key");
    vi.stubGlobal(
      "fetch",
      routes({
        archive: () => json(capture),
        scrape: ({ url }) =>
          url.startsWith("https://web.archive.org/")
            ? json({ success: true, data: { markdown: "", metadata: { statusCode: 404 } } })
            : firecrawlOk("# Page"),
      }),
    );
    const t = setup();
    const watchId = await watchWithCopy(t);
    await t.mutation(api.archive.compare, { ownerKey: ALICE, watchId, lookbackDays: 30 });
    await settle(t);
    expect((await watchView(t, watchId)).archiveCompare).toMatchObject({ status: "error", message: "The page answered with HTTP 404." });
  });

  it("counts against the daily budget", async () => {
    const t = setup();
    vi.stubEnv("DAILY_CHECK_BUDGET", "1");
    const watchId = await watchWithCopy(t);
    await expect(t.mutation(api.archive.compare, { ownerKey: ALICE, watchId, lookbackDays: 30 })).rejects.toMatchObject({
      data: { code: "rate_limited" },
    });
  });
});
