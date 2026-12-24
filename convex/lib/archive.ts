import { availabilityRequestUrl, parseAvailability, type ArchivedCopy } from "../../shared/archive";
import { ScrapeError } from "./scrape";

const LOOKUP_TIMEOUT_MS = 20_000;
/**
 * The availability API often answers 503 or its own "client timeout" when a
 * lookup is not cached on its side, and usually succeeds moments later. A
 * lookup costs no Firecrawl credit, so transient failures are retried here.
 */
export const LOOKUP_RETRY_DELAYS_MS = [2_000, 6_000] as const;

export type LookupConfig = {
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
  retryDelaysMs?: readonly number[];
  sleep?: (ms: number) => Promise<void>;
};

/**
 * Asks the Wayback Machine for its capture of `url` closest to `targetMs`.
 * Returns null when it has none. Only the fixed archive.org endpoint is
 * called; the page itself is read later through Firecrawl.
 */
export async function findArchivedCopy(url: string, targetMs: number, config: LookupConfig = {}): Promise<ArchivedCopy | null> {
  const delays = config.retryDelaysMs ?? LOOKUP_RETRY_DELAYS_MS;
  const sleep = config.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  for (let attempt = 0; ; attempt++) {
    try {
      return await lookupOnce(url, targetMs, config);
    } catch (error) {
      const delay = delays[attempt];
      if (!(error instanceof ScrapeError) || !error.transient || delay === undefined) {
        throw error;
      }
      await sleep(delay);
    }
  }
}

async function lookupOnce(url: string, targetMs: number, config: LookupConfig): Promise<ArchivedCopy | null> {
  const fetchImpl = config.fetchImpl ?? fetch;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), config.timeoutMs ?? LOOKUP_TIMEOUT_MS);
  let response: Response;
  try {
    response = await fetchImpl(availabilityRequestUrl(url, targetMs), {
      headers: { Accept: "application/json" },
      signal: controller.signal,
      redirect: "error",
    });
  } catch (error) {
    const aborted = error instanceof Error && error.name === "AbortError";
    throw new ScrapeError(aborted ? "The Internet Archive did not answer in time." : "Could not reach the Internet Archive.", true);
  } finally {
    clearTimeout(timer);
  }
  if (!response.ok) {
    throw new ScrapeError(`The Internet Archive returned HTTP ${response.status}.`, response.status === 429 || response.status >= 500);
  }
  let body: unknown;
  try {
    body = await response.json();
  } catch {
    throw new ScrapeError("The Internet Archive returned an unexpected response.", true);
  }
  const result = parseAvailability(body);
  switch (result.kind) {
    case "found":
      return result.copy;
    case "none":
      return null;
    case "error":
      throw new ScrapeError(result.message, true);
  }
}
