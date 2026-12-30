import { FixtureFetchError, fixturePage } from "../../shared/fixtures";
import { clip, toWellFormed } from "../../shared/text";

export type ScrapeSource = "firecrawl" | "fixture";

export type ScrapedPage = {
  markdown: string;
  title: string;
  source: ScrapeSource;
};

/**
 * A failed fetch. `transient` failures (timeouts, rate limits, server errors)
 * are retried; the rest are reported to the user straight away.
 */
export class ScrapeError extends Error {
  readonly transient: boolean;
  constructor(message: string, transient: boolean) {
    super(message);
    this.name = "ScrapeError";
    this.transient = transient;
  }
}

export type ScrapeConfig = {
  apiKey: string | undefined;
  apiUrl: string | undefined;
  fetchImpl?: typeof fetch;
  /** Abort the request after this long. */
  timeoutMs?: number;
};

export const DEFAULT_FIRECRAWL_URL = "https://api.firecrawl.dev";
const FIRECRAWL_PAGE_TIMEOUT_MS = 30_000;
const REQUEST_TIMEOUT_MS = 60_000;

export function scrapeMode(apiKey: string | undefined): ScrapeSource {
  return apiKey !== undefined && apiKey.trim() !== "" ? "firecrawl" : "fixture";
}

/**
 * Fetches a page as markdown. With no API key the synthetic fixture for
 * `fixtureVersion` is returned instead, so the app works without credentials.
 */
export async function scrapePage(url: string, fixtureVersion: number, config: ScrapeConfig): Promise<ScrapedPage> {
  if (scrapeMode(config.apiKey) === "fixture") {
    try {
      const page = fixturePage(url, fixtureVersion);
      return { ...page, source: "fixture" };
    } catch (error) {
      if (error instanceof FixtureFetchError) {
        throw new ScrapeError(error.message, false);
      }
      throw error;
    }
  }
  return await scrapeWithFirecrawl(url, config);
}

async function scrapeWithFirecrawl(url: string, config: ScrapeConfig): Promise<ScrapedPage> {
  const endpoint = `${firecrawlBaseUrl(config.apiUrl)}/v2/scrape`;
  const fetchImpl = config.fetchImpl ?? fetch;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), config.timeoutMs ?? REQUEST_TIMEOUT_MS);

  let response: Response;
  try {
    response = await fetchImpl(endpoint, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${config.apiKey ?? ""}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        url,
        formats: ["markdown"],
        onlyMainContent: true,
        // Always fetch a fresh copy: a cached page would hide changes.
        maxAge: 0,
        timeout: FIRECRAWL_PAGE_TIMEOUT_MS,
      }),
      signal: controller.signal,
    });
  } catch (error) {
    const aborted = error instanceof Error && error.name === "AbortError";
    throw new ScrapeError(
      aborted ? "Firecrawl did not answer in time." : "Could not reach Firecrawl.",
      true,
    );
  } finally {
    clearTimeout(timer);
  }

  let body: unknown;
  try {
    body = await response.json();
  } catch {
    body = undefined;
  }

  if (!response.ok) {
    throw errorForStatus(response.status, body, response.headers.get("Retry-After"));
  }
  return parseScrapeResponse(body);
}

export function firecrawlBaseUrl(apiUrl: string | undefined): string {
  if (apiUrl === undefined || apiUrl.trim() === "") {
    return DEFAULT_FIRECRAWL_URL;
  }
  let parsed: URL;
  try {
    parsed = new URL(apiUrl.trim());
  } catch {
    throw new ScrapeError("FIRECRAWL_API_URL is not a valid URL.", false);
  }
  if (parsed.protocol !== "https:") {
    throw new ScrapeError("FIRECRAWL_API_URL must use https.", false);
  }
  return parsed.toString().replace(/\/+$/, "");
}

export function errorForStatus(status: number, body: unknown, retryAfterHeader: string | null = null): ScrapeError {
  const detail = errorDetail(body);
  // A 403 with a stated reason is a refusal of this request (for example an
  // account setting), not a bad key; pass the reason on instead of guessing.
  if (status === 403 && detail !== null) {
    return new ScrapeError(`Firecrawl refused the request: ${detail}`, false);
  }
  if (status === 401 || status === 403) {
    return new ScrapeError("Firecrawl rejected the API key. Check FIRECRAWL_API_KEY on the deployment.", false);
  }
  if (status === 402) {
    return new ScrapeError("The Firecrawl account has run out of credits.", false);
  }
  if (status === 429) {
    // Firecrawl may say how long to wait. Retrying within minutes is pointless
    // when the wait is longer than our retry schedule.
    const waitSeconds = retryAfterSeconds(body, retryAfterHeader);
    if (waitSeconds !== null && waitSeconds > MAX_RETRY_WAIT_SECONDS) {
      return new ScrapeError(
        `Firecrawl is rate limiting requests for about ${Math.ceil(waitSeconds / 60)} more minutes.`,
        false,
      );
    }
    return new ScrapeError("Firecrawl is rate limiting requests.", true);
  }
  if (status === 408 || status >= 500) {
    return new ScrapeError(`Firecrawl returned HTTP ${status}.`, true);
  }
  return new ScrapeError(
    detail === null ? `Firecrawl could not fetch the page (HTTP ${status}).` : `Firecrawl could not fetch the page: ${detail}`,
    false,
  );
}

export function parseScrapeResponse(body: unknown): ScrapedPage {
  if (!isRecord(body) || body.success !== true || !isRecord(body.data)) {
    const detail = errorDetail(body);
    throw new ScrapeError(detail === null ? "Firecrawl returned an unexpected response." : `Firecrawl failed: ${detail}`, true);
  }
  const data = body.data;
  const metadata = isRecord(data.metadata) ? data.metadata : {};
  const statusCode = typeof metadata.statusCode === "number" ? metadata.statusCode : undefined;
  if (statusCode !== undefined && statusCode >= 400) {
    throw new ScrapeError(`The page answered with HTTP ${statusCode}.`, statusCode >= 500 || statusCode === 429);
  }
  if (typeof data.markdown !== "string") {
    throw new ScrapeError("Firecrawl returned no page text.", true);
  }
  const rawTitle = metadata.title;
  const title = typeof rawTitle === "string" ? rawTitle : Array.isArray(rawTitle) && typeof rawTitle[0] === "string" ? rawTitle[0] : "";
  return { markdown: toWellFormed(data.markdown), title: cleanText(title, 200), source: "firecrawl" };
}

/** Longest wait a retry can still cover (the last retry runs about 2.5 minutes after the first try). */
const MAX_RETRY_WAIT_SECONDS = 120;

/** The wait Firecrawl asked for: its body field, else a standard Retry-After header in seconds. */
function retryAfterSeconds(body: unknown, header: string | null): number | null {
  if (isRecord(body) && typeof body.retry_after_seconds === "number" && Number.isFinite(body.retry_after_seconds)) {
    return body.retry_after_seconds;
  }
  if (header !== null && /^\d+$/.test(header.trim())) {
    return Number.parseInt(header.trim(), 10);
  }
  return null;
}

function errorDetail(body: unknown): string | null {
  if (isRecord(body) && typeof body.error === "string" && body.error.trim() !== "") {
    return cleanText(body.error, 200);
  }
  return null;
}

/** Strips control characters and caps length so upstream text is safe to store and show. */
function cleanText(text: string, max: number): string {
  // eslint-disable-next-line no-control-regex
  const clean = toWellFormed(text).replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim();
  return clip(clean, max);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
