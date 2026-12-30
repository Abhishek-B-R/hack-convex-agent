import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "./_generated/api";
import { feedTokenFor } from "../shared/feed";
import { hashOwnerKey } from "../shared/ownerKey";
import { setup } from "./test.setup";

const ALICE = "A".repeat(43);
const BOB = "B".repeat(43);

type T = ReturnType<typeof setup>;

async function settle(t: T): Promise<void> {
  await t.finishAllScheduledFunctions(vi.runAllTimers);
}

async function tokenFor(key: string): Promise<string> {
  return await feedTokenFor(await hashOwnerKey(key));
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubEnv("FIRECRAWL_API_KEY", "");
  vi.stubEnv("DAILY_CHECK_BUDGET", "");
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

describe("GET /feed", () => {
  it("lists a key's detected changes as Atom, newest first, without archive comparisons", async () => {
    const t = setup();
    const watchId = await t.mutation(api.watches.create, { ownerKey: ALICE, url: "https://acme.com/pricing", label: "Acme <pricing>", intervalMinutes: 60 });
    await settle(t);
    await t.mutation(api.watches.checkNow, { ownerKey: ALICE, watchId });
    await settle(t);
    await t.mutation(api.archive.compare, { ownerKey: ALICE, watchId, lookbackDays: 30 });
    await settle(t);

    const response = await t.fetch(`/feed?token=${await tokenFor(ALICE)}`, { method: "GET" });
    expect(response.status).toBe(200);
    expect(response.headers.get("Content-Type")).toBe("application/atom+xml; charset=utf-8");
    expect(response.headers.get("Cache-Control")).toBe("private, max-age=300");
    expect(response.headers.get("X-Content-Type-Options")).toBe("nosniff");
    const xml = await response.text();
    expect(xml.match(/<entry>/g)).toHaveLength(1);
    expect(xml).toContain("[Synthetic] Acme &lt;pricing&gt;: $20 → $25 (up 25%), $49 → $59 (up 20%)");
    expect(xml).toContain('<link rel="alternate" href="https://acme.com/pricing"/>');
    expect(xml).not.toContain("archived");
  });

  it("still lists a detected change after many newer archive comparisons", async () => {
    const t = setup();
    const watchId = await t.mutation(api.watches.create, { ownerKey: ALICE, url: "https://acme.com/pricing", intervalMinutes: 60 });
    await settle(t);
    await t.mutation(api.watches.checkNow, { ownerKey: ALICE, watchId });
    await settle(t);
    // More comparisons than the per-page window, all newer than the detected change.
    await t.run(async (ctx) => {
      const watch = await ctx.db.get(watchId);
      if (watch?.latestSnapshotId === undefined) {
        throw new Error("expected a saved copy");
      }
      for (let i = 0; i < 15; i++) {
        await ctx.db.insert("changes", {
          watchId,
          detectedAt: Date.now() + i + 1,
          archivedAt: Date.now() - 86_400_000,
          toSnapshotId: watch.latestSnapshotId,
          added: 1,
          removed: 1,
          lines: [],
          numberChanges: [],
          approximate: false,
          truncated: false,
          source: "fixture",
        });
      }
    });

    const xml = await (await t.fetch(`/feed?token=${await tokenFor(ALICE)}`, { method: "GET" })).text();
    expect(xml.match(/<entry>/g)).toHaveLength(1);
  });

  it("gives one key's token nothing of another key's pages", async () => {
    const t = setup();
    const aliceWatch = await t.mutation(api.watches.create, { ownerKey: ALICE, url: "https://alice.com/pricing", intervalMinutes: 60 });
    await t.mutation(api.watches.create, { ownerKey: BOB, url: "https://bob.com/pricing", intervalMinutes: 60 });
    await settle(t);
    await t.mutation(api.watches.checkNow, { ownerKey: ALICE, watchId: aliceWatch });
    await settle(t);

    const bobFeed = await (await t.fetch(`/feed?token=${await tokenFor(BOB)}`, { method: "GET" })).text();
    expect(bobFeed).not.toContain("alice.com");
    expect(bobFeed).not.toContain("<entry>");
  });

  it("answers unknown, malformed and missing tokens with the same 404", async () => {
    const t = setup();
    await t.mutation(api.watches.create, { ownerKey: ALICE, url: "https://acme.com/pricing", intervalMinutes: 60 });
    const unknown = await tokenFor(BOB);
    for (const path of [`/feed?token=${unknown}`, "/feed?token=../../etc", "/feed?token=", "/feed", `/feed?token=${(await tokenFor(ALICE)).toUpperCase()}`]) {
      const response = await t.fetch(path, { method: "GET" });
      expect(response.status).toBe(404);
      expect(await response.text()).toBe("Feed not found.\n");
      expect(response.headers.get("Cache-Control")).toBe("no-store");
    }
  });

  it("stores the token for keys recorded before feeds existed", async () => {
    const t = setup();
    const hash = await hashOwnerKey(ALICE);
    await t.mutation(api.watches.create, { ownerKey: ALICE, url: "https://acme.com/pricing", intervalMinutes: 60 });
    await t.run(async (ctx) => {
      const owner = await ctx.db.query("owners").withIndex("by_owner", (q) => q.eq("ownerHash", hash)).unique();
      await ctx.db.patch("owners", owner!._id, { feedToken: undefined });
    });
    expect((await t.fetch(`/feed?token=${await tokenFor(ALICE)}`, { method: "GET" })).status).toBe(404);
    await t.mutation(api.owners.touch, { ownerKey: ALICE });
    expect((await t.fetch(`/feed?token=${await tokenFor(ALICE)}`, { method: "GET" })).status).toBe(200);
  });
});
