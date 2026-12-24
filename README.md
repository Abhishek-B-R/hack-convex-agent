# Fineprint

Know when the pricing, terms and docs you rely on change.

Fineprint watches the web pages your work depends on: a supplier's pricing page, an API's terms of service, a changelog. It saves a clean text copy of each page, reads it again on your schedule and shows exactly what changed, line by line. Figures that moved on an otherwise unchanged line, such as `$20 → $25` or `30 days → 14 days`, are pulled out on their own, because those are the edits people miss.

Built for [Build Break](https://buildbreak.sh) with **Convex** and **Firecrawl**, with optional **Sentry** error reporting.

## How it works

1. You add a page address and pick how often to check it (every hour, 6 hours, day or week).
2. A Convex mutation stores the watch and schedules a Convex action that asks Firecrawl for the page as markdown.
3. The action normalises the text, hashes it and compares it with the previous copy using a Myers line diff.
4. If the text changed, a change record is stored with the changed lines, a little context and any figures that changed.
5. A Convex cron runs every 5 minutes and starts the checks that are due. The React app subscribes to the data with `useQuery`, so new results appear without a reload.

There are no accounts. The browser creates a random 256-bit key on first visit and keeps it in local storage; the backend stores only its SHA-256 hash and every query and mutation that touches a page checks that the caller's key owns it. The key can be copied to another browser from the footer.

## Partner stack

| Partner | What it does here | Where |
| --- | --- | --- |
| Convex | Database, queries, mutations, actions, scheduled functions, cron, pagination, rate limiter component, typed environment variables | `convex/` |
| Firecrawl | Reads each watched page as clean markdown through the `/v2/scrape` API, always fresh (`maxAge: 0`) | `convex/lib/scrape.ts`, `convex/checker.ts` |
| Sentry | Optional browser error reporting, loaded only when `VITE_SENTRY_DSN` is set | `src/lib/monitoring.ts`, `src/components/ErrorBoundary.tsx` |

## Run it locally (no keys needed)

Requirements: Node.js 20.19 or newer.

```bash
npm install
npm run dev
```

Open http://127.0.0.1:5173.

`npm run dev` starts a Convex backend and the Vite dev server together. If you have not linked a Convex project, Convex runs a local backend on your machine without an account. With no `FIRECRAWL_API_KEY` set on the backend, the app runs in **demo mode**: every check returns a synthetic fixture page instead of the live web. Demo mode is shown in a banner, and every synthetic copy is labelled as such in its title, first line and change records. Fixture pages change on every other check so both the "changed" and "no change" paths can be seen. An address under the reserved `.invalid` domain (for example `https://down.invalid/`) simulates a site that cannot be reached.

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

`npm test` covers the diff, the figure detection, address validation, fixtures and the Convex functions: ownership checks between two keys, the full check pipeline, retries with mocked Firecrawl responses (503, network error, 429, 401, page 404), pausing after repeated failures or 30 days without a visit, the scheduler, stale-run recovery, snapshot pruning, cascading deletes and text containing emoji at every cut point. It runs in about 2 seconds.

`npm run test:e2e` starts the local stack in demo mode and drives the app in Chromium: adding a page, seeing a change with figures, failed checks, pause and resume, rename, frequency, delete, key isolation and key switching, keyboard-only use and focus placement, a lost and restored connection, blocked storage and clipboard, a 375px layout check and axe WCAG 2.1 A and AA scans. On a machine without Playwright's browser, run `npx playwright install chromium` first.

## Deploy

The backend runs on Convex; the frontend is a static site on Cloudflare Workers.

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
| `DAILY_CHECK_BUDGET` | Convex | Page fetches the whole deployment may start per day. Default 500. This is the ceiling on Firecrawl spend. |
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
- Page text is rendered as plain text, never as HTML.

## Project layout

```
convex/          Backend: schema, public API (watches.ts, changes.ts), checker pipeline, cron
convex/lib/      Ownership checks, Firecrawl client, run bookkeeping, errors
shared/          Pure logic used by both sides: diff, figure detection, URL rules, fixtures, limits
src/             React app
e2e/             Playwright tests
scripts/dev.mjs  Runs Convex and Vite together
```

## Credits and licences

This project is MIT licensed (see `LICENSE`). It uses, among others: Convex, `@convex-dev/rate-limiter` and `convex-test` (Apache-2.0), React, Vite, Vitest and `@sentry/react` (MIT), Playwright (Apache-2.0), `@axe-core/playwright` (MPL-2.0) and Wrangler (MIT or Apache-2.0). The line diff is an original implementation of the algorithm in Eugene W. Myers, "An O(ND) Difference Algorithm and Its Variations" (Algorithmica, 1986).
