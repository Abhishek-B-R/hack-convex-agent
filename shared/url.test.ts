import { describe, expect, it } from "vitest";
import { checkWatchUrl, displayHost } from "./url";

describe("checkWatchUrl", () => {
  it("accepts public pages and normalises them", () => {
    expect(checkWatchUrl("  https://Example.com/Pricing#plans ")).toEqual({
      ok: true,
      url: "https://example.com/Pricing",
      host: "example.com",
    });
  });

  it("adds https when the scheme is missing", () => {
    expect(checkWatchUrl("stripe.com/pricing")).toMatchObject({ ok: true, url: "https://stripe.com/pricing" });
  });

  it.each([
    ["", "Enter the address"],
    ["ftp://example.com/file", "Only http and https"],
    ["javascript:alert(1)", "Only http and https"],
    ["https://user:pass@example.com", "username or password"],
    ["https://example.com:8080/", "standard web ports"],
    ["http://127.0.0.1/admin", "not an IP address"],
    ["http://2130706433/", "not an IP address"],
    ["http://0x7f.1/", "not an IP address"],
    ["http://[::1]/", "not an IP address"],
    ["http://localhost:80/", "Local and private"],
    ["https://printer.local/", "Local and private"],
    ["https://db.internal/", "Local and private"],
    ["https://intranet/", "needs a domain"],
    ["https://exa mple.com/", "does not look like a web address"],
    ["https://bad_host.example.com/", "host name is not valid"],
  ])("rejects %s", (input, reason) => {
    const result = checkWatchUrl(input);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.reason).toContain(reason);
    }
  });

  it("rejects very long addresses", () => {
    expect(checkWatchUrl(`https://example.com/${"a".repeat(3000)}`).ok).toBe(false);
  });

  it("accepts internationalised domains in their encoded form", () => {
    expect(checkWatchUrl("https://bücher.de/")).toMatchObject({ ok: true, host: "xn--bcher-kva.de" });
  });
});

describe("displayHost", () => {
  it("drops www and falls back to the input", () => {
    expect(displayHost("https://www.example.com/a")).toBe("example.com");
    expect(displayHost("not a url")).toBe("not a url");
  });
});
