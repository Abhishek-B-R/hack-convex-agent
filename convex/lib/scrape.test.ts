import { describe, expect, it } from "vitest";
import { errorForStatus, firecrawlBaseUrl, parseScrapeResponse, ScrapeError, scrapeMode, scrapePage } from "./scrape";

describe("scrapeMode", () => {
  it("uses fixtures without a key", () => {
    expect(scrapeMode(undefined)).toBe("fixture");
    expect(scrapeMode("  ")).toBe("fixture");
    expect(scrapeMode("fc-1")).toBe("firecrawl");
  });
});

describe("errorForStatus", () => {
  it.each([
    [401, false, "rejected the API key"],
    [403, false, "rejected the API key"],
    [402, false, "out of credits"],
    [408, true, "HTTP 408"],
    [500, true, "HTTP 500"],
    [503, true, "HTTP 503"],
    [429, true, "rate limiting"],
    [400, false, "could not fetch the page"],
  ])("classifies HTTP %i", (status, transient, message) => {
    const error = errorForStatus(status, undefined);
    expect(error.transient).toBe(transient);
    expect(error.message).toContain(message);
  });

  it("does not retry a 429 whose wait is longer than the retry schedule", () => {
    // Body shape returned by the live API for an exhausted keyless tier, 24 Dec 2026.
    const error = errorForStatus(429, { success: false, error: "rate limit", reason: "credits", retry_after_seconds: 44803 });
    expect(error.transient).toBe(false);
    expect(error.message).toBe("Firecrawl is rate limiting requests for about 747 more minutes.");
    expect(errorForStatus(429, { retry_after_seconds: 30 }).transient).toBe(true);
  });

  it("passes on the stated reason for a 403 instead of blaming the key", () => {
    const error = errorForStatus(403, { success: false, error: "This request needs a setting the account has not enabled." });
    expect(error.message).toBe("Firecrawl refused the request: This request needs a setting the account has not enabled.");
    expect(error.transient).toBe(false);
  });

  it("reads the wait from a Retry-After header when the body has none", () => {
    expect(errorForStatus(429, { error: "rate limit" }, "3600").transient).toBe(false);
    expect(errorForStatus(429, { error: "rate limit" }, "30").transient).toBe(true);
    expect(errorForStatus(429, { error: "rate limit" }, "Wed, 21 Oct 2026 07:28:00 GMT").transient).toBe(true);
  });

  it("includes a cleaned upstream message for other client errors", () => {
    const error = errorForStatus(422, { error: "Bad\\nurl\u0000 given" + "x".repeat(400) });
    expect(error.message.startsWith("Firecrawl could not fetch the page: Bad\\nurl given")).toBe(true);
    expect(error.message.length).toBeLessThan(260);
  });
});

describe("parseScrapeResponse", () => {
  it("reads markdown and title", () => {
    expect(parseScrapeResponse({ success: true, data: { markdown: "# Hi", metadata: { title: "Hi", statusCode: 200 } } })).toEqual({
      markdown: "# Hi",
      title: "Hi",
      source: "firecrawl",
    });
  });

  it("accepts an array title and a missing title", () => {
    expect(parseScrapeResponse({ success: true, data: { markdown: "", metadata: { title: ["A", "B"] } } }).title).toBe("A");
    expect(parseScrapeResponse({ success: true, data: { markdown: "x" } }).title).toBe("");
  });

  it("rejects unexpected shapes", () => {
    expect(() => parseScrapeResponse(null)).toThrow(ScrapeError);
    expect(() => parseScrapeResponse({ success: false, error: "boom" })).toThrow("Firecrawl failed: boom");
    expect(() => parseScrapeResponse({ success: true, data: { metadata: {} } })).toThrow("no page text");
  });

  it("treats an error status from the page itself as a failure", () => {
    const notFound = () => parseScrapeResponse({ success: true, data: { markdown: "x", metadata: { statusCode: 404 } } });
    expect(notFound).toThrow("HTTP 404");
    try {
      parseScrapeResponse({ success: true, data: { markdown: "x", metadata: { statusCode: 503 } } });
    } catch (error) {
      expect((error as ScrapeError).transient).toBe(true);
    }
  });
});

describe("firecrawlBaseUrl", () => {
  it("defaults to the hosted API and accepts https overrides", () => {
    expect(firecrawlBaseUrl(undefined)).toBe("https://api.firecrawl.dev");
    expect(firecrawlBaseUrl("https://fc.example.com/")).toBe("https://fc.example.com");
  });

  it("rejects non-https and malformed overrides", () => {
    expect(() => firecrawlBaseUrl("http://fc.example.com")).toThrow("must use https");
    expect(() => firecrawlBaseUrl("not a url")).toThrow("not a valid URL");
  });
});

describe("scrapePage", () => {
  it("times out a hung request as a transient failure", async () => {
    const hang: typeof fetch = (_input, init) =>
      new Promise((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")));
      });
    const promise = scrapePage("https://a.com", 0, { apiKey: "k", apiUrl: undefined, fetchImpl: hang, timeoutMs: 20 });
    await expect(promise).rejects.toMatchObject({ transient: true, message: "Firecrawl did not answer in time." });
  });

  it("treats a non-JSON error body as the status alone", async () => {
    const html: typeof fetch = async () => new Response("<html>bad gateway</html>", { status: 502 });
    await expect(scrapePage("https://a.com", 0, { apiKey: "k", apiUrl: undefined, fetchImpl: html })).rejects.toMatchObject({
      transient: true,
      message: "Firecrawl returned HTTP 502.",
    });
  });
});
