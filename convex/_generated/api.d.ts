/* eslint-disable */
/**
 * Generated `api` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */

import type * as archive from "../archive.js";
import type * as changes from "../changes.js";
import type * as checker from "../checker.js";
import type * as cleanup from "../cleanup.js";
import type * as crons from "../crons.js";
import type * as feed from "../feed.js";
import type * as http from "../http.js";
import type * as lib_archive from "../lib/archive.js";
import type * as lib_compare from "../lib/compare.js";
import type * as lib_errors from "../lib/errors.js";
import type * as lib_owner from "../lib/owner.js";
import type * as lib_runs from "../lib/runs.js";
import type * as lib_scrape from "../lib/scrape.js";
import type * as owners from "../owners.js";
import type * as rateLimits from "../rateLimits.js";
import type * as system from "../system.js";
import type * as watches from "../watches.js";

import type {
  ApiFromModules,
  FilterApi,
  FunctionReference,
} from "convex/server";

declare const fullApi: ApiFromModules<{
  archive: typeof archive;
  changes: typeof changes;
  checker: typeof checker;
  cleanup: typeof cleanup;
  crons: typeof crons;
  feed: typeof feed;
  http: typeof http;
  "lib/archive": typeof lib_archive;
  "lib/compare": typeof lib_compare;
  "lib/errors": typeof lib_errors;
  "lib/owner": typeof lib_owner;
  "lib/runs": typeof lib_runs;
  "lib/scrape": typeof lib_scrape;
  owners: typeof owners;
  rateLimits: typeof rateLimits;
  system: typeof system;
  watches: typeof watches;
}>;

/**
 * A utility for referencing Convex functions in your app's public API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = api.myModule.myFunction;
 * ```
 */
export declare const api: FilterApi<
  typeof fullApi,
  FunctionReference<any, "public">
>;

/**
 * A utility for referencing Convex functions in your app's internal API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = internal.myModule.myFunction;
 * ```
 */
export declare const internal: FilterApi<
  typeof fullApi,
  FunctionReference<any, "internal">
>;

export declare const components: {
  rateLimiter: import("@convex-dev/rate-limiter/_generated/component.js").ComponentApi<"rateLimiter">;
};
