# Hackathon log

- **Project:** Fineprint
- **Event:** Build Break
- **What it does:** Watches the pricing, terms and docs pages you depend on and shows exactly which lines and figures changed.
- **Live app:** not deployed
- **Repo:** https://github.com/Abhishek-B-R/hack-convex-agent
- **Frontend:** Other
- **Convex deployment:** not deployed
- **Components:** @convex-dev/rate-limiter
- **Partner stack:** convex, firecrawl, sentry
- **Convex features:** schema, indexes, queries, mutations, actions, scheduled functions, crons, realtime queries, paginated queries, registered component, typed environment variables
- **Auth:** none
- **AI models:** none
- **Started:** 2026-12-24T11:45:05Z
- **Last updated:** 2026-12-24T12:16:32Z

## Partner evidence

- **Convex:** schema, public queries and mutations, the check pipeline as an action with scheduled retries, a 5 minute cron, paginated change history, the rate limiter component (`convex/schema.ts`, `convex/watches.ts`, `convex/changes.ts`, `convex/checker.ts`, `convex/crons.ts`, `convex/convex.config.ts`)
- **Firecrawl:** reads each watched page as markdown through `POST /v2/scrape`; off until `FIRECRAWL_API_KEY` is set on the deployment, and the app uses labelled synthetic fixtures until then (`convex/lib/scrape.ts`, `convex/checker.ts`)
- **Sentry:** browser error reporting through `@sentry/react` and the app's error boundary; off unless `VITE_SENTRY_DSN` is set at build time (`src/lib/monitoring.ts`, `src/components/ErrorBoundary.tsx`)

## Log

### 2026-12-24 - 4532df6
Built the backend. Watches belong to a hashed private browser key; adding a page schedules a check that reads it with Firecrawl (or a labelled synthetic fixture with no key), normalises the text, diffs it against the last copy with a Myers line diff and stores the changed lines plus any figures that moved. A cron starts due checks; transient Firecrawl errors retry twice; repeated failures pause the watch. Convex features: schema, indexes, queries, mutations, actions, scheduled functions, crons, rate limiter component (`convex/`, `shared/`).

### 2026-12-24 - 749c9d9
Added the React app: add a page, live list with status, detail view with change history, figure changes, diff lines, pause, rename, frequency and delete, plus a panel to move the private key to another browser. Added the Cloudflare Workers static site config with security headers and the one-command dev runner (`src/`, `wrangler.jsonc`, `public/_headers`, `scripts/dev.mjs`).

### 2026-12-24 - 83e9bbf
Added Playwright end-to-end tests with axe accessibility scans and a 375px layout check. They caught the delete dialog opening with focus on the wrong button; it now starts on "Keep it" (`e2e/`, `src/components/WatchDetail.tsx`).

### 2026-12-24 - 802d9f7
Hardening from bug-hunt rounds. Text is now cut without splitting emoji (Convex refuses such strings), a Firecrawl 429 with a long stated wait is not retried, scheduled checks pause for keys unused for 30 days so abandoned pages do not spend the shared budget, the saved page text loads only when opened, a banner explains a lost connection, focus stays in place after closing or deleting a page, and `deploy:worker` refuses a build with no Convex address (`shared/text.ts`, `convex/lib/scrape.ts`, `convex/owners.ts`, `convex/watches.ts`, `src/components/ConnectionBanner.tsx`, `scripts/check-dist.mjs`).
