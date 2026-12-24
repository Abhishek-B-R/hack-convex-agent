#!/usr/bin/env node
// Runs the Convex backend and the Vite frontend together.
//
// With no Convex project configured (no .env.local and no CONVEX_DEPLOYMENT),
// Convex runs a local backend on this machine without an account, and with no
// FIRECRAWL_API_KEY set on it every check uses synthetic fixture pages.
import { spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { setTimeout as sleep } from "node:timers/promises";

const ENV_FILE = ".env.local";
const WAIT_FOR_BACKEND_MS = 180_000;

const env = { ...process.env };
if (!existsSync(ENV_FILE) && !env.CONVEX_DEPLOYMENT) {
  console.log("[dev] No Convex project configured: starting a local Convex backend (no account needed).");
  env.CONVEX_AGENT_MODE = "anonymous";
}

const children = [];
function run(name, command, args) {
  const child = spawn(command, args, { env, stdio: ["ignore", "pipe", "pipe"], shell: process.platform === "win32" });
  const prefix = (stream, target) =>
    stream.on("data", (chunk) => {
      for (const line of chunk.toString().split(/\r?\n/)) {
        if (line.trim() !== "") {
          target.write(`[${name}] ${line}\n`);
        }
      }
    });
  prefix(child.stdout, process.stdout);
  prefix(child.stderr, process.stderr);
  child.on("exit", (code, signal) => {
    console.log(`[${name}] exited (${signal ?? code})`);
    shutdown(code ?? 1);
  });
  children.push(child);
  return child;
}

let stopping = false;
function shutdown(code) {
  if (stopping) {
    return;
  }
  stopping = true;
  for (const child of children) {
    if (child.exitCode === null) {
      // SIGINT, like Ctrl+C: `convex dev` stops its local backend on SIGINT but
      // leaves it running (holding port 3210) on SIGTERM.
      child.kill("SIGINT");
    }
  }
  process.exitCode = code;
}
process.on("SIGINT", () => shutdown(0));
process.on("SIGTERM", () => shutdown(0));

const bin = (name) => (process.platform === "win32" ? `node_modules\\.bin\\${name}.cmd` : `node_modules/.bin/${name}`);

run("convex", bin("convex"), ["dev", "--typecheck", "disable", "--tail-logs", "pause-on-deploy"]);

// Vite reads VITE_CONVEX_URL from .env.local, which `convex dev` writes on first start.
const started = Date.now();
while (!stopping) {
  if (existsSync(ENV_FILE) && /^VITE_CONVEX_URL=/m.test(readFileSync(ENV_FILE, "utf8"))) {
    break;
  }
  if (Date.now() - started > WAIT_FOR_BACKEND_MS) {
    console.error("[dev] Convex did not write VITE_CONVEX_URL to .env.local in time.");
    shutdown(1);
    break;
  }
  await sleep(500);
}
if (!stopping) {
  run("vite", bin("vite"), ["--host", "127.0.0.1", "--port", process.env.PORT ?? "5173", "--strictPort"]);
}
