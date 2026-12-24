import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import {
  INACTIVE_AFTER_MS,
  MAX_CONSECUTIVE_FAILURES,
  MAX_SNAPSHOT_CHARS,
  MAX_SNAPSHOTS_PER_WATCH,
  MAX_WATCHES_PER_OWNER,
  RUN_STALE_AFTER_MS,
} from "../shared/limits";
import { setup } from "./test.setup";

const ALICE = "A".repeat(43);
const BOB = "B".repeat(43);
const HOUR = 60;

type T = ReturnType<typeof setup>;

async function settle(t: T): Promise<void> {
  await t.finishAllScheduledFunctions(vi.runAllTimers);
}

async function createWatch(t: T, url = "https://acme.com/pricing", ownerKey = ALICE): Promise<Id<"watches">> {
  return await t.mutation(api.watches.create, { ownerKey, url, intervalMinutes: HOUR });
}

async function getWatch(t: T, watchId: Id<"watches">, ownerKey = ALICE) {
  const result = await t.query(api.watches.get, { ownerKey, watchId });
  if (result === null) {
    throw new Error("watch not found");
  }
  return result;
}

async function latestFor(t: T, watchId: Id<"watches">, ownerKey = ALICE) {
  const { watch } = await getWatch(t, watchId, ownerKey);
  if (watch.latestSnapshotId === undefined) {
    return null;
  }
  return await t.query(api.watches.latestCopy, { ownerKey, snapshotId: watch.latestSnapshotId });
}

async function changesFor(t: T, watchId: string, ownerKey = ALICE) {
  return await t.query(api.changes.listForWatch, {
    ownerKey,
    watchId,
    paginationOpts: { numItems: 50, cursor: null },
  });
}

function expectUserError(promise: Promise<unknown>, code: string) {
  return expect(promise).rejects.toMatchObject({ data: { code } });
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubEnv("FIRECRAWL_API_KEY", "");
  vi.stubEnv("DAILY_CHECK_BUDGET", "");
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("creating watches", () => {
  it("creates a watch and takes a synthetic baseline snapshot", async () => {
    const t = setup();
    const watchId = await createWatch(t);
    await settle(t);

    const { watch } = await getWatch(t, watchId);
    const latest = await latestFor(t, watchId);
    expect(watch).toMatchObject({
      url: "https://acme.com/pricing",
      host: "acme.com",
      label: "acme.com",
      lastResult: "baseline",
      checkCount: 1,
      changeCount: 0,
      latestSource: "fixture",
    });
    expect(watch.runStartedAt).toBeUndefined();
    expect(latest?.source).toBe("fixture");
    expect(latest?.title).toContain("synthetic fixture");
    expect(latest?.preview).toContain("$20 per month");
  });

  it("rejects bad input with user-facing errors", async () => {
    const t = setup();
    await expectUserError(createWatch(t, "http://127.0.0.1/"), "invalid_input");
    await expectUserError(
      t.mutation(api.watches.create, { ownerKey: ALICE, url: "https://a.com", intervalMinutes: 5 }),
      "invalid_input",
    );
    await expectUserError(
      t.mutation(api.watches.create, { ownerKey: ALICE, url: "https://a.com", label: "x".repeat(81), intervalMinutes: HOUR }),
      "invalid_input",
    );
    await expectUserError(createWatch(t, "https://a.com", "not-a-key"), "invalid_key");
  });

  it("rejects a duplicate address for the same owner but not for another owner", async () => {
    const t = setup();
    await createWatch(t, "https://acme.com/pricing#top");
    await expectUserError(createWatch(t, "https://acme.com/pricing"), "duplicate");
    await expect(createWatch(t, "https://acme.com/pricing", BOB)).resolves.toBeDefined();
  });

  it("enforces the per-owner watch limit", async () => {
    const t = setup();
    // Insert directly so the creation rate limit does not interfere.
    const ownerHash = await crypto.subtle
      .digest("SHA-256", new TextEncoder().encode(ALICE))
      .then((d) => Array.from(new Uint8Array(d), (b) => b.toString(16).padStart(2, "0")).join(""));
    await t.run(async (ctx) => {
      for (let i = 0; i < MAX_WATCHES_PER_OWNER; i++) {
        await ctx.db.insert("watches", {
          ownerHash,
          url: `https://site${i}.com/`,
          host: `site${i}.com`,
          label: `site ${i}`,
          intervalMinutes: HOUR,
          paused: false,
          nextCheckAt: Date.now() + 3_600_000,
          consecutiveFailures: 0,
          checkCount: 0,
          changeCount: 0,
          storedSnapshots: 0,
          storedChanges: 0,
        });
      }
    });
    await expectUserError(createWatch(t, "https://one-more.com/"), "limit_reached");
    expect(await t.query(api.watches.list, { ownerKey: ALICE })).toHaveLength(MAX_WATCHES_PER_OWNER);
  });

  it("rate limits rapid creation per owner", async () => {
    const t = setup();
    for (let i = 0; i < 10; i++) {
      await createWatch(t, `https://site${i}.com/`);
    }
    await expectUserError(createWatch(t, "https://site-extra.com/"), "rate_limited");
  });
});

describe("ownership", () => {
  it("keeps each owner's watches private", async () => {
    const t = setup();
    const watchId = await createWatch(t);
    await settle(t);

    expect(await t.query(api.watches.list, { ownerKey: BOB })).toEqual([]);
    expect(await t.query(api.watches.get, { ownerKey: BOB, watchId })).toBeNull();
    const snapshotId = (await getWatch(t, watchId)).watch.latestSnapshotId!;
    expect(await t.query(api.watches.latestCopy, { ownerKey: BOB, snapshotId })).toBeNull();
    expect(await t.query(api.watches.latestCopy, { ownerKey: ALICE, snapshotId: "nope" })).toBeNull();
    expect((await changesFor(t, watchId, BOB)).page).toEqual([]);
    await expectUserError(t.mutation(api.watches.checkNow, { ownerKey: BOB, watchId }), "not_found");
    await expectUserError(t.mutation(api.watches.update, { ownerKey: BOB, watchId, paused: true }), "not_found");
    await expectUserError(t.mutation(api.watches.remove, { ownerKey: BOB, watchId }), "not_found");
    expect((await getWatch(t, watchId)).watch.paused).toBe(false);
  });

  it("treats malformed keys and ids as not found on read paths", async () => {
    const t = setup();
    const watchId = await createWatch(t);
    expect(await t.query(api.watches.list, { ownerKey: "nope" })).toEqual([]);
    expect(await t.query(api.watches.get, { ownerKey: ALICE, watchId: "not-an-id" })).toBeNull();
    expect(await t.query(api.watches.get, { ownerKey: "nope", watchId })).toBeNull();
    expect((await changesFor(t, "not-an-id")).page).toEqual([]);
  });
});

describe("checking pages", () => {
  it("records a change with a readable diff, then no change", async () => {
    const t = setup();
    const watchId = await createWatch(t);
    await settle(t);

    await t.mutation(api.watches.checkNow, { ownerKey: ALICE, watchId });
    await settle(t);
    let { watch } = await getWatch(t, watchId);
    expect(watch).toMatchObject({ lastResult: "changed", checkCount: 2, changeCount: 1 });
    expect(watch.lastChangeAt).toBeDefined();

    const { page } = await changesFor(t, watchId);
    expect(page).toHaveLength(1);
    const change = page[0]!;
    expect(change.source).toBe("fixture");
    expect(change.numberChanges.map((c) => `${c.before}->${c.after}`)).toEqual(["$20->$25", "$49->$59"]);
    expect(change.lines).toContainEqual({ kind: "add", text: "- $25 per month" });
    expect(change.lines).toContainEqual({ kind: "remove", text: "- $20 per month" });

    await t.mutation(api.watches.checkNow, { ownerKey: ALICE, watchId });
    await settle(t);
    ({ watch } = await getWatch(t, watchId));
    expect(watch).toMatchObject({ lastResult: "unchanged", checkCount: 3, changeCount: 1 });
    expect((await changesFor(t, watchId)).page).toHaveLength(1);
  });

  it("refuses a second manual check while one is running", async () => {
    const t = setup();
    const watchId = await createWatch(t);
    // The baseline run is scheduled but has not run yet.
    await expectUserError(t.mutation(api.watches.checkNow, { ownerKey: ALICE, watchId }), "already_running");
    await settle(t);
    await expect(t.mutation(api.watches.checkNow, { ownerKey: ALICE, watchId })).resolves.toBeNull();
  });

  it("rate limits manual checks per owner", async () => {
    const t = setup();
    const watchId = await createWatch(t);
    await settle(t);
    for (let i = 0; i < 6; i++) {
      await t.mutation(api.watches.checkNow, { ownerKey: ALICE, watchId });
      await settle(t);
    }
    await expectUserError(t.mutation(api.watches.checkNow, { ownerKey: ALICE, watchId }), "rate_limited");
  });

  it("records failures and pauses the watch after repeated failures", async () => {
    const t = setup();
    const watchId = await createWatch(t, "https://down.invalid/");
    await settle(t);
    let { watch } = await getWatch(t, watchId);
    expect(watch).toMatchObject({ lastResult: "error", consecutiveFailures: 1, paused: false });
    expect(watch.lastError).toContain("could not be reached");

    for (let i = 1; i < MAX_CONSECUTIVE_FAILURES; i++) {
      vi.advanceTimersByTime(60 * 60 * 1000);
      await t.mutation(api.watches.checkNow, { ownerKey: ALICE, watchId });
      await settle(t);
    }
    ({ watch } = await getWatch(t, watchId));
    expect(watch).toMatchObject({ paused: true, pausedReason: "failures", consecutiveFailures: MAX_CONSECUTIVE_FAILURES });

    await t.mutation(api.watches.update, { ownerKey: ALICE, watchId, paused: false });
    ({ watch } = await getWatch(t, watchId));
    expect(watch).toMatchObject({ paused: false, consecutiveFailures: 0 });
    expect(watch.pausedReason).toBeUndefined();
  });

  it("prunes old snapshots but keeps change history", async () => {
    const t = setup();
    const watchId = await createWatch(t);
    await settle(t);
    // Every other check changes the fixture; run enough to exceed the snapshot cap.
    for (let i = 0; i < MAX_SNAPSHOTS_PER_WATCH * 2 + 2; i++) {
      vi.advanceTimersByTime(10 * 60 * 1000);
      await t.mutation(api.watches.checkNow, { ownerKey: ALICE, watchId });
      await settle(t);
    }
    const counts = await t.run(async (ctx) => {
      const snapshots = await ctx.db
        .query("snapshots")
        .withIndex("by_watch", (q) => q.eq("watchId", watchId))
        .collect();
      const watch = await ctx.db.get("watches", watchId);
      return { snapshots: snapshots.length, stored: watch?.storedSnapshots, changes: watch?.changeCount };
    });
    expect(counts.snapshots).toBe(MAX_SNAPSHOTS_PER_WATCH);
    expect(counts.stored).toBe(MAX_SNAPSHOTS_PER_WATCH);
    expect(counts.changes).toBeGreaterThan(MAX_SNAPSHOTS_PER_WATCH);
  });
});

describe("Firecrawl mode", () => {
  function firecrawlOk(markdown: string) {
    return new Response(JSON.stringify({ success: true, data: { markdown, metadata: { title: "Live page", statusCode: 200 } } }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  }

  it("calls Firecrawl with the key and stores live snapshots", async () => {
    vi.stubEnv("FIRECRAWL_API_KEY", "fc-test-key");
    const fetchMock = vi.fn(async () => firecrawlOk("# Live\n\nPlan: $10"));
    vi.stubGlobal("fetch", fetchMock);
    const t = setup();
    expect((await t.query(api.system.status, {})).mode).toBe("firecrawl");

    const watchId = await createWatch(t, "https://live.example.com/pricing");
    await settle(t);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [endpoint, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(endpoint).toBe("https://api.firecrawl.dev/v2/scrape");
    expect((init.headers as Record<string, string>).Authorization).toBe("Bearer fc-test-key");
    expect(JSON.parse(init.body as string)).toMatchObject({
      url: "https://live.example.com/pricing",
      formats: ["markdown"],
      maxAge: 0,
    });
    const { watch } = await getWatch(t, watchId);
    const latest = await latestFor(t, watchId);
    expect(watch).toMatchObject({ lastResult: "baseline", latestSource: "firecrawl" });
    expect(latest).toMatchObject({ title: "Live page", source: "firecrawl", preview: "# Live\n\nPlan: $10" });
  });

  it("never stores a split emoji when cutting long lines and long pages", async () => {
    vi.stubEnv("FIRECRAWL_API_KEY", "fc-test-key");
    // Emoji placed so that the 400-character diff line cut and the 200,000-character
    // page cap both land in the middle of a surrogate pair.
    const longLine = (price: number) => `${"x".repeat(399)}😀 costs $${price}`;
    const page = (price: number) => `${longLine(price)}\n${"y".repeat(MAX_SNAPSHOT_CHARS - 412)}😀😀`;
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(firecrawlOk(page(1)))
      .mockResolvedValueOnce(firecrawlOk(page(2)));
    vi.stubGlobal("fetch", fetchMock);
    const t = setup();
    const watchId = await createWatch(t, "https://emoji.example.com/");
    await settle(t);
    await t.mutation(api.watches.checkNow, { ownerKey: ALICE, watchId });
    await settle(t);

    const lone = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;
    const stored = await t.run(async (ctx) => ({
      snapshots: await ctx.db.query("snapshots").collect(),
      changes: await ctx.db.query("changes").collect(),
    }));
    expect(stored.snapshots).toHaveLength(2);
    for (const snapshot of stored.snapshots) {
      expect(lone.test(snapshot.text)).toBe(false);
      expect(snapshot.truncated).toBe(true);
    }
    expect(stored.changes).toHaveLength(1);
    const change = stored.changes[0]!;
    expect(change.truncated).toBe(true);
    for (const line of change.lines) {
      if (line.kind !== "gap") {
        expect(lone.test(line.text)).toBe(false);
      }
    }
    expect(change.numberChanges.map((c) => `${c.before}->${c.after}`)).toEqual(["$1->$2"]);
    expect(lone.test(change.numberChanges[0]!.line)).toBe(false);
  });

  it("retries transient failures and then succeeds", async () => {
    vi.stubEnv("FIRECRAWL_API_KEY", "fc-test-key");
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ error: "busy" }), { status: 503 }))
      .mockRejectedValueOnce(new TypeError("network down"))
      .mockResolvedValueOnce(firecrawlOk("ok"));
    vi.stubGlobal("fetch", fetchMock);
    const t = setup();
    const watchId = await createWatch(t, "https://live.example.com/");
    await settle(t);
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect((await getWatch(t, watchId)).watch).toMatchObject({ lastResult: "baseline", consecutiveFailures: 0 });
  });

  it("gives up after the last retry", async () => {
    vi.stubEnv("FIRECRAWL_API_KEY", "fc-test-key");
    const fetchMock = vi.fn(async () => new Response("{}", { status: 429 }));
    vi.stubGlobal("fetch", fetchMock);
    const t = setup();
    const watchId = await createWatch(t, "https://live.example.com/");
    await settle(t);
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect((await getWatch(t, watchId)).watch).toMatchObject({
      lastResult: "error",
      lastError: "Firecrawl is rate limiting requests.",
    });
  });

  it("does not retry a rejected key", async () => {
    vi.stubEnv("FIRECRAWL_API_KEY", "fc-bad");
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ error: "Unauthorized" }), { status: 401 }));
    vi.stubGlobal("fetch", fetchMock);
    const t = setup();
    const watchId = await createWatch(t, "https://live.example.com/");
    await settle(t);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect((await getWatch(t, watchId)).watch.lastError).toContain("rejected the API key");
  });

  it("reports a page that answered with an error status", async () => {
    vi.stubEnv("FIRECRAWL_API_KEY", "fc-test-key");
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response(JSON.stringify({ success: true, data: { markdown: "Not found", metadata: { statusCode: 404 } } }), {
            status: 200,
          }),
      ),
    );
    const t = setup();
    const watchId = await createWatch(t, "https://live.example.com/gone");
    await settle(t);
    expect((await getWatch(t, watchId)).watch).toMatchObject({
      lastResult: "error",
      lastError: "The page answered with HTTP 404.",
    });
  });
});

describe("scheduling", () => {
  it("starts due checks and skips paused watches", async () => {
    const t = setup();
    const active = await createWatch(t, "https://a.com/pricing");
    const paused = await createWatch(t, "https://b.com/pricing");
    await settle(t);
    await t.mutation(api.watches.update, { ownerKey: ALICE, watchId: paused, paused: true });

    vi.advanceTimersByTime(HOUR * 60 * 1000 + 1);
    const result = await t.mutation(internal.checker.dispatchDue, {});
    expect(result).toEqual({ started: 1, deferred: 0, recovered: 0, paused: 0 });
    await settle(t);
    expect((await getWatch(t, active)).watch.checkCount).toBe(2);
    expect((await getWatch(t, paused)).watch.checkCount).toBe(1);
  });

  it("defers checks when the daily budget is used up", async () => {
    vi.stubEnv("DAILY_CHECK_BUDGET", "1");
    const t = setup();
    const watchId = await createWatch(t);
    await settle(t);
    expect((await getWatch(t, watchId)).watch.checkCount).toBe(1);
    await expectUserError(t.mutation(api.watches.checkNow, { ownerKey: ALICE, watchId }), "rate_limited");

    // Make the watch due without moving the clock: the daily window starts at a
    // random offset, so advancing time could cross into a fresh window.
    await t.run(async (ctx) => {
      await ctx.db.patch("watches", watchId, { nextCheckAt: Date.now() - 1 });
    });
    const result = await t.mutation(internal.checker.dispatchDue, {});
    expect(result.deferred).toBe(1);
    const { watch } = await getWatch(t, watchId);
    expect(watch.nextCheckAt).toBeGreaterThan(Date.now() + 14 * 60 * 1000);
  });

  it("recovers runs that never reported back", async () => {
    const t = setup();
    const watchId = await createWatch(t);
    // Drop the scheduled run on the floor by not running it, then move past the stale limit.
    vi.advanceTimersByTime(RUN_STALE_AFTER_MS + 1000);
    await t.run(async (ctx) => {
      for (const job of await ctx.db.system.query("_scheduled_functions").collect()) {
        if (job.state.kind === "pending") {
          await ctx.scheduler.cancel(job._id);
        }
      }
    });
    const result = await t.mutation(internal.checker.dispatchDue, {});
    expect(result.recovered).toBe(1);
    const { watch } = await getWatch(t, watchId);
    expect(watch).toMatchObject({ lastResult: "error", consecutiveFailures: 1 });
    expect(watch.runStartedAt).toBeUndefined();
  });

  it("pauses pages of keys unused for 30 days and resumes them on the next visit", async () => {
    const t = setup();
    const watchId = await createWatch(t);
    await settle(t);
    // Opening the app with no pages leaves no owner record.
    await t.mutation(api.owners.touch, { ownerKey: BOB });
    expect(await t.run(async (ctx) => (await ctx.db.query("owners").collect()).length)).toBe(1);

    vi.advanceTimersByTime(INACTIVE_AFTER_MS + 60_000);
    const result = await t.mutation(internal.checker.dispatchDue, {});
    expect(result).toMatchObject({ started: 0, paused: 1 });
    expect((await getWatch(t, watchId)).watch).toMatchObject({ paused: true, pausedReason: "inactive" });

    expect(await t.mutation(api.owners.touch, { ownerKey: ALICE })).toEqual({ resumed: 1 });
    const { watch } = await getWatch(t, watchId);
    expect(watch.paused).toBe(false);
    expect(watch.pausedReason).toBeUndefined();
    expect((await t.mutation(internal.checker.dispatchDue, {})).started).toBe(1);
  });

  it("keeps checking pages of a key that is in use", async () => {
    const t = setup();
    const watchId = await createWatch(t);
    await settle(t);
    for (let day = 0; day < 40; day += 10) {
      vi.advanceTimersByTime(10 * 24 * 60 * 60 * 1000);
      await t.mutation(api.owners.touch, { ownerKey: ALICE });
      await t.mutation(internal.checker.dispatchDue, {});
      await settle(t);
    }
    expect((await getWatch(t, watchId)).watch).toMatchObject({ paused: false, checkCount: 5 });
  });

  it("ignores results from a superseded run", async () => {
    const t = setup();
    const watchId = await createWatch(t);
    await settle(t);
    await t.mutation(internal.checker.recordFailure, { watchId, runId: "old-run", message: "late" });
    expect((await getWatch(t, watchId)).watch.lastResult).toBe("baseline");
  });
});

describe("updating and removing", () => {
  it("renames, changes frequency and pauses", async () => {
    const t = setup();
    const watchId = await createWatch(t);
    await settle(t);
    await t.mutation(api.watches.update, { ownerKey: ALICE, watchId, label: "  Acme   pricing ", intervalMinutes: 1440 });
    let { watch } = await getWatch(t, watchId);
    expect(watch.label).toBe("Acme pricing");
    expect(watch.intervalMinutes).toBe(1440);
    expect(watch.nextCheckAt).toBe((watch.lastCheckedAt ?? 0) + 1440 * 60_000);

    await t.mutation(api.watches.update, { ownerKey: ALICE, watchId, label: "\u202Egnp.exe\u200B Report\uD83D" });
    ({ watch } = await getWatch(t, watchId));
    expect(watch.label).toBe("gnp.exe Report\uFFFD");

    await t.mutation(api.watches.update, { ownerKey: ALICE, watchId, label: "" });
    ({ watch } = await getWatch(t, watchId));
    expect(watch.label).toBe("acme.com");

    await t.mutation(api.watches.update, { ownerKey: ALICE, watchId, paused: true });
    ({ watch } = await getWatch(t, watchId));
    expect(watch).toMatchObject({ paused: true, pausedReason: "manual" });
    await expectUserError(t.mutation(api.watches.update, { ownerKey: ALICE, watchId, intervalMinutes: 7 }), "invalid_input");
  });

  it("removes a watch with all its snapshots and changes", async () => {
    const t = setup();
    const watchId = await createWatch(t);
    await settle(t);
    await t.mutation(api.watches.checkNow, { ownerKey: ALICE, watchId });
    await settle(t);
    await t.mutation(api.watches.remove, { ownerKey: ALICE, watchId });
    await settle(t);
    expect(await t.query(api.watches.get, { ownerKey: ALICE, watchId })).toBeNull();
    const left = await t.run(async (ctx) => ({
      snapshots: (await ctx.db.query("snapshots").collect()).length,
      changes: (await ctx.db.query("changes").collect()).length,
    }));
    expect(left).toEqual({ snapshots: 0, changes: 0 });
  });

  it("drops the result of a run whose watch was removed mid-check", async () => {
    const t = setup();
    const watchId = await createWatch(t);
    await t.mutation(api.watches.remove, { ownerKey: ALICE, watchId });
    await settle(t);
    const left = await t.run(async (ctx) => (await ctx.db.query("snapshots").collect()).length);
    expect(left).toBe(0);
  });
});
