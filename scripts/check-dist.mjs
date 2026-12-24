#!/usr/bin/env node
// Refuses to deploy a build that has no Convex address baked in. Such a build
// only shows a "not configured" page, which is easy to ship by mistake after a
// plain `npm run build`. Run `npm run deploy:convex` first: it builds dist/
// with the production address.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

const indexFile = join("dist", "index.html");
if (!existsSync(indexFile)) {
  console.error("dist/ is missing. Run `npm run deploy:convex` first; it builds the site.");
  process.exit(1);
}
// index.html carries the build's VITE_CONVEX_URL in a meta tag (see index.html).
const match = /<meta name="convex-deployment" content="([^"]*)"/.exec(readFileSync(indexFile, "utf8"));
const address = match?.[1] ?? "";
if (!/^https:\/\/[a-z0-9-]+(\.[a-z0-9-]+)*\.convex\.cloud\/?$/.test(address)) {
  console.error(
    `dist/ was built without a Convex cloud address (VITE_CONVEX_URL is "${address}"), so the site would not work.\n` +
      "Run `npm run deploy:convex` to deploy the backend and rebuild dist/, then deploy again.",
  );
  process.exit(1);
}
console.log(`dist/ is built for ${address}.`);
