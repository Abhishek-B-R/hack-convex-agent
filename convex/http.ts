import { httpRouter } from "convex/server";
import { internal } from "./_generated/api";
import { httpAction } from "./_generated/server";
import { FEED_PATH, renderAtomFeed } from "../shared/feed";
import { sha256Hex } from "../shared/ownerKey";

const http = httpRouter();

const COMMON_HEADERS = {
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
};

/** GET /feed?token=…: the key's recent changes as an Atom feed. */
http.route({
  path: FEED_PATH,
  method: "GET",
  handler: httpAction(async (ctx, request) => {
    const url = new URL(request.url);
    const token = url.searchParams.get("token") ?? "";
    const entries = await ctx.runQuery(internal.feed.entriesForToken, { token });
    if (entries === null) {
      // Unknown and malformed tokens look the same, so tokens cannot be probed.
      return new Response("Feed not found.\n", {
        status: 404,
        headers: { ...COMMON_HEADERS, "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" },
      });
    }
    const body = renderAtomFeed({
      selfUrl: `${url.origin}${FEED_PATH}?token=${token}`,
      // A stable id that does not repeat the token itself.
      feedId: `urn:fineprint:feed:${(await sha256Hex(token)).slice(0, 32)}`,
      entries,
      now: Date.now(),
    });
    return new Response(body, {
      status: 200,
      headers: {
        ...COMMON_HEADERS,
        "Content-Type": "application/atom+xml; charset=utf-8",
        // Readers poll; five minutes matches the check scheduler. Private: the address is a secret.
        "Cache-Control": "private, max-age=300",
      },
    });
  }),
});

export default http;
