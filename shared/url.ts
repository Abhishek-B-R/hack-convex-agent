import { MAX_URL_LENGTH } from "./limits";

export type UrlCheck =
  | { ok: true; url: string; host: string }
  | { ok: false; reason: string };

const BLOCKED_HOST_SUFFIXES = [".localhost", ".local", ".internal", ".home.arpa", ".lan"];

/**
 * Validate and normalise a user-supplied page address.
 *
 * Only public http(s) pages are accepted. The page is fetched by the scraping
 * service, not by this app, but private and loopback targets are still refused
 * so the app can never be pointed at internal infrastructure.
 */
export function checkWatchUrl(input: string): UrlCheck {
  const trimmed = input.trim();
  if (trimmed.length === 0) {
    return { ok: false, reason: "Enter the address of the page to watch." };
  }
  if (trimmed.length > MAX_URL_LENGTH) {
    return { ok: false, reason: `Addresses can be at most ${MAX_URL_LENGTH} characters.` };
  }
  const withScheme = /^[a-z][a-z0-9+.-]*:/i.test(trimmed) ? trimmed : `https://${trimmed}`;

  let parsed: URL;
  try {
    parsed = new URL(withScheme);
  } catch {
    return { ok: false, reason: "That does not look like a web address." };
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    return { ok: false, reason: "Only http and https pages can be watched." };
  }
  if (parsed.username !== "" || parsed.password !== "") {
    return { ok: false, reason: "Addresses with a username or password are not allowed." };
  }
  if (parsed.port !== "" && parsed.port !== "80" && parsed.port !== "443") {
    return { ok: false, reason: "Only the standard web ports are allowed." };
  }

  const host = parsed.hostname.toLowerCase().replace(/\.$/, "");
  if (host.length === 0) {
    return { ok: false, reason: "The address needs a host name." };
  }
  if (isIpLiteral(host)) {
    return { ok: false, reason: "Use a domain name, not an IP address." };
  }
  if (host === "localhost" || BLOCKED_HOST_SUFFIXES.some((suffix) => host.endsWith(suffix))) {
    return { ok: false, reason: "Local and private network addresses cannot be watched." };
  }
  if (!host.includes(".")) {
    return { ok: false, reason: "The host name needs a domain, such as example.com." };
  }
  if (!/^[a-z0-9.-]+$/.test(host) || host.split(".").some((label) => label.length === 0 || label.length > 63)) {
    return { ok: false, reason: "The host name is not valid." };
  }

  parsed.hash = "";
  const url = parsed.toString();
  if (url.length > MAX_URL_LENGTH) {
    return { ok: false, reason: `Addresses can be at most ${MAX_URL_LENGTH} characters.` };
  }
  return { ok: true, url, host };
}

function isIpLiteral(host: string): boolean {
  // URL() keeps IPv6 literals in brackets and normalises IPv4 forms such as
  // 0x7f.1 or 2130706433 into dotted decimal, so both checks below are enough.
  if (host.startsWith("[")) {
    return true;
  }
  return /^\d{1,3}(\.\d{1,3}){3}$/.test(host);
}

/** Host name for display, without a leading "www.". */
export function displayHost(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}
