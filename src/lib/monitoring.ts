/**
 * Error reporting through Sentry. It is off unless VITE_SENTRY_DSN is set at
 * build time, and the SDK is loaded lazily so it costs nothing when off.
 */

import type * as SentryNamespace from "@sentry/react";

type SentryModule = typeof SentryNamespace;

const dsn = import.meta.env.VITE_SENTRY_DSN as string | undefined;
let sentry: SentryModule | null = null;
const pending: Array<{ error: unknown; context: Record<string, string> | undefined }> = [];

export function monitoringEnabled(): boolean {
  return typeof dsn === "string" && dsn.trim() !== "";
}

export async function initMonitoring(): Promise<void> {
  if (!monitoringEnabled()) {
    return;
  }
  try {
    const module = await import("@sentry/react");
    module.init({
      dsn,
      environment: import.meta.env.MODE,
      // Errors only: no performance tracing, session replay or personal data.
      tracesSampleRate: 0,
      dataCollection: {
        userInfo: false,
        cookies: false,
        httpHeaders: false,
        httpBodies: [],
        urlQueryParams: false,
      },
      beforeSend(event) {
        // Never send the private browser key if it appears in a captured URL or breadcrumb.
        return JSON.parse(JSON.stringify(event).replace(/[A-Za-z0-9_-]{43}/g, "[redacted]")) as typeof event;
      },
    });
    sentry = module;
    for (const item of pending.splice(0)) {
      sentry.captureException(item.error, { tags: item.context });
    }
  } catch (error) {
    console.error("Error reporting could not start", error);
  }
}

/** Reports an unexpected error. Expected, user-facing errors are not reported. */
export function reportError(error: unknown, context?: Record<string, string>): void {
  console.error(error);
  if (!monitoringEnabled()) {
    return;
  }
  if (sentry === null) {
    if (pending.length < 20) {
      pending.push({ error, context });
    }
    return;
  }
  sentry.captureException(error, { tags: context });
}
