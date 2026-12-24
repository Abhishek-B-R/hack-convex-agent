import type { WatchView } from "../types";

export type WatchState = "checking" | "retrying" | "paused" | "error" | "changed" | "unchanged" | "baseline" | "waiting";

export function watchState(watch: WatchView, now: number): WatchState {
  if (watch.runStartedAt !== undefined) {
    return watch.runStartedAt > now ? "retrying" : "checking";
  }
  if (watch.paused) {
    return "paused";
  }
  switch (watch.lastResult) {
    case "error":
      return "error";
    case "changed":
      return "changed";
    case "unchanged":
      return "unchanged";
    case "baseline":
      return "baseline";
    case undefined:
      return "waiting";
  }
}

const LABELS: Record<WatchState, string> = {
  checking: "Checking",
  retrying: "Retrying soon",
  paused: "Paused",
  error: "Check failed",
  changed: "Changed",
  unchanged: "No change",
  baseline: "First snapshot taken",
  waiting: "Waiting for first check",
};

export function StatusBadge({ state }: { state: WatchState }) {
  return (
    <span className={`badge badge-${state}`}>
      {state === "checking" ? <span className="spinner" aria-hidden="true" /> : null}
      {LABELS[state]}
    </span>
  );
}
