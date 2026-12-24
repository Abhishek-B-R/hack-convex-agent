/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import rateLimiterTest from "@convex-dev/rate-limiter/test";
import schema from "./schema";

export const modules = import.meta.glob(["./**/*.ts", "./**/*.js", "!./**/*.test.ts"]);

export function setup() {
  const t = convexTest(schema, modules);
  rateLimiterTest.register(t);
  return t;
}
