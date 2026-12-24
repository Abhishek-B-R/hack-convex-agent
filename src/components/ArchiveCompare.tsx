import { useMutation } from "convex/react";
import { useId, useState } from "react";
import { api } from "../../convex/_generated/api";
import { ARCHIVE_LOOKBACK_DAYS, describeLookback, isArchiveLookback, type ArchiveLookback } from "../../shared/archive";
import { RUN_STALE_AFTER_MS } from "../../shared/limits";
import { messageFromError } from "../lib/errors";
import { formatDate } from "../lib/time";
import type { WatchView } from "../types";

type Props = { ownerKey: string; watch: WatchView; now: number; announce: (message: string) => void };

/**
 * "Compare with an older copy": diffs today's copy against the Internet
 * Archive's copy from a chosen time ago, so a new watch has history at once.
 */
export function ArchiveCompare({ ownerKey, watch, now, announce }: Props) {
  const compare = useMutation(api.archive.compare);
  const [lookback, setLookback] = useState<ArchiveLookback>(30);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const selectId = useId();
  const state = watch.archiveCompare;
  const running = state?.status === "running" && now - state.startedAt < RUN_STALE_AFTER_MS;
  const hasCopy = watch.latestSnapshotId !== undefined;

  async function onCompare() {
    setSending(true);
    setError(null);
    try {
      await compare({ ownerKey, watchId: watch._id, lookbackDays: lookback });
      announce("Comparing with the archived copy.");
    } catch (caught) {
      setError(messageFromError(caught, "archive-compare"));
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="archive-compare">
      <p className="archive-intro">
        See what changed before you started watching: compare the latest copy with the one the Internet Archive saved
        earlier.
      </p>
      <div className="actions">
        <div className="inline-field">
          <label htmlFor={selectId}>Older copy from</label>
          <select
            id={selectId}
            value={lookback}
            disabled={running || sending}
            onChange={(event) => {
              const value = Number(event.target.value);
              if (isArchiveLookback(value)) {
                setLookback(value);
              }
            }}
          >
            {ARCHIVE_LOOKBACK_DAYS.map((days) => (
              <option key={days} value={days}>
                {describeLookback(days)}
              </option>
            ))}
          </select>
        </div>
        <button type="button" className="button" disabled={!hasCopy || running || sending} onClick={() => void onCompare()}>
          {running ? "Comparing…" : "Compare"}
        </button>
      </div>
      {!hasCopy ? <p className="muted small">Available once the first copy is saved.</p> : null}
      <ArchiveStatus watch={watch} running={running} />
      {error !== null ? (
        <p className="form-error" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}

function ArchiveStatus({ watch, running }: { watch: WatchView; running: boolean }) {
  const state = watch.archiveCompare;
  if (running) {
    return (
      <p className="muted small" role="status">
        Finding and reading the archived copy. This usually takes under a minute.
      </p>
    );
  }
  if (state === undefined) {
    return null;
  }
  if (state.status === "running") {
    // Still marked as running long after it should have finished: the run was lost.
    return (
      <p className="callout callout-error" role="status">
        The last comparison did not finish. Press Compare to try again.
      </p>
    );
  }
  if (state.status === "error") {
    return (
      <p className="callout callout-error" role="status">
        {state.message}
      </p>
    );
  }
  return (
    <p className="muted small" role="status">
      {state.identical
        ? `The copy archived on ${formatDate(state.capturedAt)} matches the latest copy: nothing changed.`
        : `Compared with the copy archived on ${formatDate(state.capturedAt)}. The result is in the changes below.`}
    </p>
  );
}
