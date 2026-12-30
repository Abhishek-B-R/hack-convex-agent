# Fineprint

Know when the pricing, terms and docs you rely on change.

**Live app:** https://fineprint.abhishekbr.workers.dev (reads real pages through Firecrawl)

Fineprint watches the web pages your work depends on: a supplier's pricing page, an API's terms of service, a changelog. It saves a clean text copy of each page, reads it again on your schedule and shows exactly what changed, line by line. Figures that moved on an otherwise unchanged line, such as `$20 → $25` or `30 days → 14 days`, are pulled out on their own, because those are the edits people miss.

Built for [Build Break](https://buildbreak.sh) with **Convex** and **Firecrawl**, with optional **Sentry** error reporting.

![Fineprint showing a pricing page whose Pro plan went from $20 to $25 (up 25%), in demo mode with synthetic data](docs/screenshot.png)

*Screenshot of the app in demo mode: the pages are synthetic fixtures, labelled as such in the app.*

## What it does

- **Watches pages on a schedule** (hourly to weekly) and stores a clean text copy each time something changes.
- **Shows exactly what changed**: the changed lines with context, and figures that moved on an otherwise unchanged line, with the direction and size (`$20 → $25, up 25%`; `20% → 15%, down 5 points`).
- **Shows history straight away**: "Compare with an older copy" asks the Internet Archive for its copy of the page from about a month, 3 months or a year ago, reads it with Firecrawl and diffs it against the latest copy. You see what changed recently without waiting for the page to change again.
- **One click to try it**: with nothing watched yet, two real pricing pages (Firecrawl's and Convex's) can be added with a single press, so a first visit shows the app working on the live web.
- **Tells you without opening the app**: every detected change is listed in a private Atom feed for your key. Add it to a feed reader, or to Slack with `/feed subscribe`.

## How it works

1. You add a page address and pick how often to check it (every hour, 6 hours, day or week).
2. A Convex mutation stores the watch and schedules a Convex action that asks Firecrawl for the page as markdown.
3. The action normalises the text, hashes it and compares it with the previous copy using a Myers line diff.
4. If the text changed, a change record is stored with the changed lines, a little context and any figures that changed.
5. A Convex cron runs every 5 minutes and starts the checks that are due. The React app subscribes to the data with `useQuery`, so new results appear without a reload.
6. "Compare with an older copy" runs a separate Convex action: it calls the Wayback Machine's availability API (`archive.org/wayback/available`) for the capture closest to the chosen date, has Firecrawl read that capture in its original form (`web.archive.org/web/<time>id_/<address>`), puts links that reading through `web.archive.org` moved onto the archive host back on the page's own host, gives each heading the level it has in today's copy, and stores the diff as a change record marked "Internet Archive". It is not counted as a newly detected change.
7. The change feed is a Convex HTTP action (`GET /feed?token=…` on the deployment's `.convex.site` address). The token is derived from the key's hash, can only read the feed, and an unknown token gets the same 404 as a malformed one.

There are no accounts. The browser creates a random 256-bit key on first visit and keeps it in local storage; the backend stores only its SHA-256 hash and every query and mutation that touches a page checks that the caller's key owns it. The key can be copied to another browser from the footer.

## Partner stack

| Partner | What it does here | Where |
| --- | --- | --- |
| Convex | Database, queries, mutations, actions, scheduled functions, cron, pagination, HTTP actions (the change feed), rate limiter component, typed environment variables | `convex/` |
| Firecrawl | Reads each watched page, and each Internet Archive copy, as clean markdown through the `/v2/scrape` API, always fresh (`maxAge: 0`) | `convex/lib/scrape.ts`, `convex/checker.ts`, `convex/archive.ts` |
| Sentry | Optional browser error reporting, loaded only when `VITE_SENTRY_DSN` is set (not set on the live build yet) | `src/lib/monitoring.ts`, `src/components/ErrorBoundary.tsx` |

## Run it locally (no keys needed)

Requirements: Node.js 20.19 or newer.

```bash
npm install
npm run dev
```

Open http://127.0.0.1:5173.

`npm run dev` starts a Convex backend and the Vite dev server together. If you have not linked a Convex project, Convex runs a local backend on your machine without an account. With no `FIRECRAWL_API_KEY` set on the backend, the app runs in **demo mode**: every check returns a synthetic fixture page instead of the live web. Demo mode is shown in a banner, and every synthetic copy is labelled as such in its title, first line, change records and feed entries. In demo mode "Compare with an older copy" never calls the Internet Archive; a labelled synthetic older copy stands in. Fixture pages change on every other check so both the "changed" and "no change" paths can be seen. An address under the reserved `.invalid` domain (for example `https://down.invalid/`) simulates a site that cannot be reached.

To use real pages, give the backend a Firecrawl key:

```bash
npx convex env set FIRECRAWL_API_KEY fc-your-key
```

## Tests and checks

```bash
npm run typecheck   # TypeScript, strict, for the app, the backend and the tests
npm run lint        # ESLint, zero warnings allowed
npm test            # Unit tests and Convex function tests (Vitest, convex-test)
npm run test:e2e    # Browser tests (Playwright, axe accessibility scans)
npm run build       # Production build into dist/
```

`npm test` covers the diff, the figure detection, address validation, fixtures and the Convex functions: ownership checks between two keys, the full check pipeline, retries with mocked Firecrawl responses (503, network error, 429, 401, page 404), pausing after repeated failures or 30 days without a visit, the scheduler, stale-run recovery, snapshot pruning, cascading deletes, text containing emoji at every cut point, the Internet Archive comparison (mocked answers, with the capture and timeout bodies recorded from the live archive API: a capture, no capture, the archive's own timeout answer, HTTP 503, a 404 capture, an identical copy, a stale or superseded run, another key) and the feed (Atom output from hostile page text, key isolation, the same 404 for unknown and malformed tokens). It runs in about 2 seconds.

`npm run test:e2e` starts the local stack in demo mode and drives the app in Chromium: adding a page (typed or with a one-click example), seeing a change with figures and how far they moved, comparing with an archived copy, reading the change feed (and checking that comparisons stay out of it), failed checks, pause and resume, rename, frequency, delete, key isolation and key switching, keyboard-only use and focus placement, a lost and restored connection (including typing while an add waits for it), blocked storage and clipboard, a 375px layout check and axe WCAG 2.1 A and AA scans. On a machine without Playwright's browser, run `npx playwright install chromium` first.

## Deploy

The backend runs on Convex; the frontend is a static site on Cloudflare Workers.

First link the checkout to a Convex project (once; it opens a browser to log in, then asks for a project name and a cloud dev deployment):

```bash
npx convex login
npx convex dev --once --configure new
```

Then deploy:

```bash
npm run deploy:convex   # convex deploy: pushes functions, then builds dist/ with the production VITE_CONVEX_URL
npm run deploy:worker   # wrangler deploy: uploads dist/ as a Workers static site (wrangler.jsonc)
```

`deploy:worker` refuses to upload a `dist/` that was built without a `*.convex.cloud` address, because that build can only show a "not configured" page. Run `deploy:convex` first; it rebuilds `dist/` with the production address.

Then set the backend variables on the production deployment:

```bash
npx convex env set FIRECRAWL_API_KEY fc-your-key --prod
```

Optional settings:

| Variable | Where | Purpose |
| --- | --- | --- |
| `FIRECRAWL_API_KEY` | Convex | Turns on live page reads. Without it the app stays in demo mode. |
| `DAILY_CHECK_BUDGET` | Convex | Checks the whole deployment may start per day. Default 500. This caps Firecrawl spend: a failed read can be retried twice within the same check. |
| `FIRECRAWL_API_URL` | Convex | Only for a self-hosted Firecrawl. Must be https. |
| `VITE_SENTRY_DSN` | Build time | Turns on Sentry error reporting in the browser. |

`public/_headers` sets a strict Content Security Policy and other security headers on the Workers site. If you set `VITE_SENTRY_DSN`, its ingest host (`*.sentry.io`) is already allowed.

## Limits and safeguards

- Up to 25 watched pages per key; the fastest schedule is hourly.
- Rate limits (Convex rate limiter component): adding pages and manual checks per key, page creation across the deployment, a per-minute burst limit and the daily fetch budget. When the budget runs out, scheduled checks are deferred, not dropped.
- Only public `http` and `https` addresses on standard ports are accepted. IP addresses, `localhost` and private suffixes such as `.local` and `.internal` are refused.
- Transient Firecrawl failures (timeouts, 429, 5xx, network errors) are retried twice, after 30 seconds and 2 minutes. A watch pauses itself after 5 failed checks in a row.
- Scheduled checks pause for a key whose browser has not opened the app for 30 days, so abandoned pages do not use up the shared budget. The next visit resumes them.
- Each run has an id; a late result from a superseded or removed run is discarded, and runs that never report back are cleared after 10 minutes.
- The last 20 copies and 200 change records are kept per page. Page text is capped at 200,000 characters and each change record at 400 diff lines.
- A comparison with an archived copy costs one Firecrawl request, so it counts as a manual check and against the daily budget. The archive lookup itself costs nothing and is retried twice (after 2 and 6 seconds) when the archive answers 503 or times out, which it often does for pages it has not looked up recently. The Firecrawl read is not retried; the message says when trying again may help.
- The archive returns the capture closest to the chosen date. A capture newer than Fineprint's latest copy is refused rather than diffed backwards.
- The feed lists the 30 most recent detected changes across a key's pages (up to 10 per page, read through an index that skips archive comparisons), up to 60 diff lines each, and tells readers to cache it for 5 minutes.
- Page text is rendered as plain text, never as HTML. Feed entries are plain text too (`type="text"`), so page content cannot inject markup into a feed reader.

## Project layout

```
convex/          Backend: schema, public API (watches.ts, changes.ts, archive.ts), checker pipeline, cron, feed (http.ts, feed.ts)
convex/lib/      Ownership checks, Firecrawl and Wayback clients, diff records, run bookkeeping, errors
shared/          Pure logic used by both sides: diff, figure detection, URL rules, archive and feed helpers, fixtures, limits
docs/            README screenshot
src/             React app
e2e/             Playwright tests
scripts/dev.mjs  Runs Convex and Vite together
```

## Credits and licences

This project is MIT licensed (see `LICENSE`). It uses, among others: Convex, `@convex-dev/rate-limiter` and `convex-test` (Apache-2.0), React, Vite, Vitest and `@sentry/react` (MIT), Playwright (Apache-2.0), `@axe-core/playwright` (MPL-2.0) and Wrangler (MIT or Apache-2.0). The line diff is an original implementation of the algorithm in Eugene W. Myers, "An O(ND) Difference Algorithm and Its Variations" (Algorithmica, 1986). Older copies of pages come from the Internet Archive's Wayback Machine (https://web.archive.org): Fineprint reads its public availability API and archived pages, and stores only the resulting diff.
