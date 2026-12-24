/**
 * Product limits shared by the backend (enforcement) and the frontend (copy and
 * client-side validation). The backend is always the source of truth.
 */

/** Check frequencies a user can pick, in minutes. */
export const CHECK_INTERVALS = [60, 360, 1440, 10080] as const;
export type CheckInterval = (typeof CHECK_INTERVALS)[number];

export const MAX_WATCHES_PER_OWNER = 25;
export const MAX_URL_LENGTH = 2048;
export const MAX_LABEL_LENGTH = 80;

/** Snapshots kept per watch. Older ones are pruned; changes keep their own diff. */
export const MAX_SNAPSHOTS_PER_WATCH = 20;
/** Change records kept per watch. */
export const MAX_CHANGES_PER_WATCH = 200;

/** Longest page text stored per snapshot, in characters. */
export const MAX_SNAPSHOT_CHARS = 200_000;
/** Diff lines stored per change record. */
export const MAX_DIFF_LINES_STORED = 400;
/** Longest single diff line stored, in characters. */
export const MAX_DIFF_LINE_CHARS = 400;

/** A run that has not reported back after this long is treated as lost. */
export const RUN_STALE_AFTER_MS = 10 * 60 * 1000;
/**
 * Scheduled checks stop for keys whose browser has not opened the app for this
 * long, so abandoned pages do not use up the shared daily budget. They resume
 * on the next visit.
 */
export const INACTIVE_AFTER_MS = 30 * 24 * 60 * 60 * 1000;
/** How often a visit refreshes the owner's last-seen time. */
export const SEEN_REFRESH_MS = 60 * 60 * 1000;

/** Watches pause themselves after this many failed checks in a row. */
export const MAX_CONSECUTIVE_FAILURES = 5;
/** Retries for transient scrape failures, and the delay before each one. */
export const RETRY_DELAYS_MS = [30_000, 120_000] as const;

export function isCheckInterval(value: number): value is CheckInterval {
  return (CHECK_INTERVALS as readonly number[]).includes(value);
}

export function describeInterval(minutes: CheckInterval): string {
  switch (minutes) {
    case 60:
      return "Every hour";
    case 360:
      return "Every 6 hours";
    case 1440:
      return "Every day";
    case 10080:
      return "Every week";
  }
}
