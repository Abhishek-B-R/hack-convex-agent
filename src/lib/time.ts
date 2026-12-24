import { useEffect, useState } from "react";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** Current time, refreshed on an interval so relative times stay correct. */
export function useNow(intervalMs = 30_000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), intervalMs);
    return () => window.clearInterval(id);
  }, [intervalMs]);
  return now;
}

/** "just now", "5 min ago", "in 3 h", "2 days ago". */
export function relativeTime(at: number, now: number): string {
  const diff = at - now;
  const abs = Math.abs(diff);
  let text: string;
  if (abs < MINUTE) {
    return diff <= 0 ? "just now" : "in under a minute";
  } else if (abs < HOUR) {
    text = `${Math.round(abs / MINUTE)} min`;
  } else if (abs < DAY) {
    text = `${Math.round(abs / HOUR)} h`;
  } else {
    const days = Math.round(abs / DAY);
    text = `${days} ${days === 1 ? "day" : "days"}`;
  }
  return diff < 0 ? `${text} ago` : `in ${text}`;
}

const dateTimeFormat = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });

export function formatDateTime(at: number): string {
  return dateTimeFormat.format(new Date(at));
}

/** For past events: a server timestamp slightly ahead of this clock still reads "just now". */
export function timeAgo(at: number, now: number): string {
  return relativeTime(Math.min(at, now), now);
}

const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: "medium" });

export function formatDate(at: number): string {
  return dateFormat.format(new Date(at));
}
