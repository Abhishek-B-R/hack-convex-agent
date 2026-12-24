import { describe, expect, it, vi } from "vitest";
import { findArchivedCopy } from "./archive";
import { ScrapeError } from "./scrape";

const capture = {
  archived_snapshots: { closest: { status: "200", available: true, timestamp: "20261124080000" } },
};
const archiveTimeout = { archived_snapshots: {}, error: { code: "timeout", message: "client timeout at 5.0 seconds" } };

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

function sequence(...responses: Array<Response | Error>) {
  const queue = [...responses];
  return vi.fn(async () => {
    const next = queue.shift();
    if (next === undefined) {
      throw new Error("no more responses");
    }
    if (next instanceof Error) {
      throw next;
    }
    return next;
  });
}

const noSleep = { retryDelaysMs: [1, 1], sleep: async () => {} };

describe("findArchivedCopy", () => {
  it("retries the archive's transient answers, then finds the capture", async () => {
    const fetchImpl = sequence(json({}, 503), json(archiveTimeout), json(capture));
    const sleep = vi.fn(async () => {});
    const copy = await findArchivedCopy("https://a.com/", Date.UTC(2026, 10, 24), {
      fetchImpl,
      retryDelaysMs: [2_000, 6_000],
      sleep,
    });
    expect(copy).toEqual({ timestamp: "20261124080000", capturedAt: Date.UTC(2026, 10, 24, 8, 0, 0) });
    expect(fetchImpl).toHaveBeenCalledTimes(3);
    expect(sleep.mock.calls).toEqual([[2_000], [6_000]]);
  });

  it("gives up after the last retry", async () => {
    const fetchImpl = sequence(json({}, 503), json({}, 503), json({}, 503));
    await expect(findArchivedCopy("https://a.com/", 0, { fetchImpl, ...noSleep })).rejects.toMatchObject({
      message: "The Internet Archive returned HTTP 503.",
      transient: true,
    });
    expect(fetchImpl).toHaveBeenCalledTimes(3);
  });

  it("does not retry a definite answer", async () => {
    const none = sequence(json({ archived_snapshots: {} }));
    expect(await findArchivedCopy("https://a.com/", 0, { fetchImpl: none, ...noSleep })).toBeNull();
    expect(none).toHaveBeenCalledTimes(1);

    const notFound = sequence(json({}, 404));
    await expect(findArchivedCopy("https://a.com/", 0, { fetchImpl: notFound, ...noSleep })).rejects.toBeInstanceOf(ScrapeError);
    expect(notFound).toHaveBeenCalledTimes(1);
  });

  it("treats network failures and timeouts as transient", async () => {
    const abort = Object.assign(new Error("aborted"), { name: "AbortError" });
    const fetchImpl = sequence(new TypeError("fetch failed"), abort, json(capture));
    expect(await findArchivedCopy("https://a.com/", 0, { fetchImpl, ...noSleep })).not.toBeNull();
    expect(fetchImpl).toHaveBeenCalledTimes(3);
  });

  it("refuses to follow redirects and sends no credentials", async () => {
    const fetchImpl = sequence(json(capture));
    await findArchivedCopy("https://a.com/", 0, { fetchImpl, ...noSleep });
    const [, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(init.redirect).toBe("error");
    expect(JSON.stringify(init.headers)).not.toMatch(/authorization/i);
  });
});
