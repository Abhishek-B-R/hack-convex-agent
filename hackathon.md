# Hackathon log

- **Project:** Fineprint
- **Event:** Build Break
- **What it does:** Watches the pricing, terms and docs pages you depend on and shows exactly which lines and figures changed.
- **Live app:** https://fineprint.abhishekbr.workers.dev
- **Repo:** https://github.com/Abhishek-B-R/hack-convex-agent
- **Frontend:** Other
- **Convex deployment:** https://youthful-snail-257.convex.cloud
- **Components:** @convex-dev/rate-limiter
- **Partner stack:** convex, firecrawl, sentry
- **Convex features:** schema, indexes, queries, mutations, actions, scheduled functions, crons, realtime queries, paginated queries, HTTP actions, registered component, typed environment variables
- **Auth:** none
- **AI models:** none
- **Started:** 2026-12-24T11:45:05Z
- **Last updated:** 2026-12-30T18:15:00Z

## Partner evidence

- **Convex:** schema, public queries and mutations, the check pipeline as an action with scheduled retries, a 5 minute cron, paginated change history, the archive comparison as a scheduled action, the change feed as an HTTP action, the rate limiter component (`convex/schema.ts`, `convex/watches.ts`, `convex/changes.ts`, `convex/checker.ts`, `convex/archive.ts`, `convex/http.ts`, `convex/feed.ts`, `convex/crons.ts`, `convex/convex.config.ts`)
- **Firecrawl:** reads each watched page, and each Internet Archive copy it is compared with, as markdown through `POST /v2/scrape`; on in the live deployment (the public `system:status` query on https://youthful-snail-257.convex.cloud returns `mode: "firecrawl"`); a checkout with no `FIRECRAWL_API_KEY` uses labelled synthetic fixtures instead (`convex/lib/scrape.ts`, `convex/checker.ts`, `convex/archive.ts`)
- **Sentry:** browser error reporting through `@sentry/react` and the app's error boundary; off unless `VITE_SENTRY_DSN` is set at build time, and not yet set on the live build (`src/lib/monitoring.ts`, `src/components/ErrorBoundary.tsx`)

## Log

### 2026-12-24 - 24a2dc6
Built the backend. Watches belong to a hashed private browser key; adding a page schedules a check that reads it with Firecrawl (or a labelled synthetic fixture with no key), normalises the text, diffs it against the last copy with a Myers line diff and stores the changed lines plus any figures that moved. A cron starts due checks; transient Firecrawl errors retry twice; repeated failures pause the watch. Convex features: schema, indexes, queries, mutations, actions, scheduled functions, crons, rate limiter component (`convex/`, `shared/`).

### 2026-12-24 - be42434
Added the React app: add a page, live list with status, detail view with change history, figure changes, diff lines, pause, rename, frequency and delete, plus a panel to move the private key to another browser. Added the Cloudflare Workers static site config with security headers and the one-command dev runner (`src/`, `wrangler.jsonc`, `public/_headers`, `scripts/dev.mjs`).

### 2026-12-24 - f1039d1
Added Playwright end-to-end tests with axe accessibility scans and a 375px layout check. They caught the delete dialog opening with focus on the wrong button; it now starts on "Keep it" (`e2e/`, `src/components/WatchDetail.tsx`).

### 2026-12-24 - e16d886 to 1ad43b0
Hardening from bug-hunt rounds. Text is now cut without splitting emoji (Convex refuses such strings), a Firecrawl 429 with a long stated wait is not retried, scheduled checks pause for keys unused for 30 days so abandoned pages do not spend the shared budget, the saved page text loads only when opened, a banner explains a lost connection, focus stays in place after closing or deleting a page, and `deploy:worker` refuses a build with no Convex address (`shared/text.ts`, `convex/lib/scrape.ts`, `convex/owners.ts`, `convex/watches.ts`, `src/components/ConnectionBanner.tsx`, `scripts/check-dist.mjs`).

### 2026-12-24 - 4d1ee28 to b3177be
Added "Compare with an older copy". A new watch used to show nothing until the page changed, which can take days. Now a Convex action asks the Wayback Machine's availability API for the capture closest to a month, 3 months or a year ago, Firecrawl reads that capture in its original form, and the diff is stored as a change record marked "Internet Archive". Demo mode uses a labelled synthetic older copy and never calls the archive. Convex features: scheduled action with run ids so a superseded result is discarded, shared diff helper (`convex/archive.ts`, `convex/lib/archive.ts`, `convex/lib/compare.ts`, `shared/archive.ts`, `src/components/ArchiveCompare.tsx`).

### 2026-12-24 - 9b0a840
Added a private Atom feed of every detected change, served by a Convex HTTP action at `/feed` on the `.convex.site` address, so changes reach a feed reader or Slack without opening the app. The token is derived from the key's hash and only reads. Convex features: HTTP actions, a new index on owners (`convex/http.ts`, `convex/feed.ts`, `shared/feed.ts`, `src/components/FeedPanel.tsx`).

### 2026-12-24 - 3dac3b9, 5ec156b
Each changed figure now says which way it moved and by how much (`$20 → $25, up 25%`, `20% → 15%, down 5 points`), and currency codes such as `USD 20` are read as figures. Fixed text typed into the add form being wiped when an earlier add, queued during a lost connection, finished (`shared/numbers.ts`, `src/components/AddWatchForm.tsx`).

### 2026-12-24 - a84fec9 to 8f67b22
Submit-day pass. A first visit can now watch Firecrawl's or Convex's real pricing page in one click. The feed reads detected changes through a new `changes` index, so archive comparisons can no longer crowd them out; a lost comparison now says so. The deploy script quotes its build command so it also runs from Windows. Restyled the app as a printed page (paper and ink, serif headings, hairline rules) and retook the README screenshot. Convex features: a second index on changes (`src/components/AddWatchForm.tsx`, `convex/schema.ts`, `convex/feed.ts`, `src/components/ArchiveCompare.tsx`, `package.json`, `src/styles.css`).

### 2026-12-25 - f432549, 5e0681d
The page list now says "changes detected", so an Internet Archive comparison shown beside "0 changes detected" no longer reads as a contradiction, and the count wraps only between its parts on a 320px screen. The example buttons no longer promise a real page in demo mode. The Convex address is written into `index.html` by a small Vite hook, so a build without one prints no warning while `deploy:worker` still refuses it (`src/components/WatchList.tsx`, `src/components/AddWatchForm.tsx`, `src/styles.css`, `vite.config.ts`, `index.html`).
