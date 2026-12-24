import { useConvexConnectionState } from "convex/react";
import { useEffect, useState } from "react";

/** Grace period so a normal first connect or a brief blip does not flash a warning. */
const SHOW_AFTER_MS = 2_500;

/**
 * Tells the user when the live connection to the backend is down. Without it,
 * actions taken while offline wait silently until the connection returns.
 */
export function ConnectionBanner() {
  const state = useConvexConnectionState();
  const disconnected = !state.isWebSocketConnected;
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    if (!disconnected) {
      return;
    }
    const timer = window.setTimeout(() => setVisible(true), SHOW_AFTER_MS);
    return () => {
      window.clearTimeout(timer);
      // Reconnected: hide, and start the grace period afresh next time.
      setVisible(false);
    };
  }, [disconnected]);

  return (
    <div role="status" aria-live="polite">
      {visible && disconnected ? (
        <p className="banner banner-offline">
          {state.hasEverConnected
            ? "Connection lost. Reconnecting… Anything you do now is sent once the connection is back."
            : "Cannot reach the Fineprint server yet. Retrying…"}
        </p>
      ) : null}
    </div>
  );
}
