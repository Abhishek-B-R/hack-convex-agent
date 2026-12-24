import { useMutation, usePaginatedQuery, useQuery } from "convex/react";
import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { api } from "../../convex/_generated/api";
import { CHECK_INTERVALS, describeInterval, isCheckInterval, MAX_LABEL_LENGTH } from "../../shared/limits";
import { messageFromError } from "../lib/errors";
import { formatDateTime, relativeTime, timeAgo } from "../lib/time";
import type { WatchView } from "../types";
import { ArchiveCompare } from "./ArchiveCompare";
import { ChangeCard } from "./ChangeCard";
import { StatusBadge, watchState } from "./StatusBadge";

type Props = {
  ownerKey: string;
  watchId: string;
  now: number;
  onClose: () => void;
  onDeleted: (label: string) => void;
  announce: (message: string) => void;
};

export function WatchDetail({ ownerKey, watchId, now, onClose, onDeleted, announce }: Props) {
  const data = useQuery(api.watches.get, { ownerKey, watchId });
  const headingRef = useRef<HTMLHeadingElement>(null);

  // Move focus to the heading when a different watch opens, for keyboard and screen reader users.
  useEffect(() => {
    if (data !== undefined && data !== null) {
      headingRef.current?.focus();
    }
    // Only when the selection changes, not on every live update.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [watchId, data === undefined]);

  if (data === undefined) {
    return (
      <section className="panel detail" aria-busy="true" aria-label="Page details">
        <p className="loading">Loading…</p>
      </section>
    );
  }
  if (data === null) {
    return (
      <section className="panel detail" aria-labelledby="missing-heading">
        <h2 id="missing-heading">Page not found</h2>
        <p>This watch was removed, or it belongs to a different browser key.</p>
        <button type="button" className="button" onClick={onClose}>
          Back to your pages
        </button>
      </section>
    );
  }

  const { watch } = data;
  return (
    <section className="panel detail" aria-labelledby="detail-heading">
      <button type="button" className="link-button back" onClick={onClose}>
        ← All pages
      </button>
      <div className="detail-title">
        <h2 id="detail-heading" ref={headingRef} tabIndex={-1}>
          {watch.label}
        </h2>
        <StatusBadge state={watchState(watch, now)} />
      </div>
      <p className="detail-url">
        <a href={watch.url} target="_blank" rel="noopener noreferrer nofollow">
          {watch.url}
          <span className="sr-only"> (opens in a new tab)</span>
        </a>
      </p>

      <Schedule watch={watch} now={now} />
      {watch.lastResult === "error" && watch.lastError !== undefined ? (
        <div className="callout callout-error" role="status">
          <p>
            <strong>The last check failed:</strong> {watch.lastError}
          </p>
          {watch.paused && watch.pausedReason === "failures" ? (
            <p>Scheduled checks were paused after repeated failures. Resume them when the problem is fixed.</p>
          ) : watch.consecutiveFailures > 1 ? (
            <p>{watch.consecutiveFailures} failures in a row.</p>
          ) : null}
        </div>
      ) : null}

      {watch.paused && watch.pausedReason === "inactive" ? (
        <p className="callout callout-warning">
          Scheduled checks were paused because this key had not opened Fineprint for 30 days. Opening the app resumes
          them.
        </p>
      ) : null}

      <Actions ownerKey={ownerKey} watch={watch} now={now} onDeleted={onDeleted} announce={announce} />

      <h3 className="section-heading">Changes</h3>
      <ArchiveCompare ownerKey={ownerKey} watch={watch} now={now} announce={announce} />
      <ChangeHistory ownerKey={ownerKey} watch={watch} now={now} />

      <h3 className="section-heading">Latest copy</h3>
      {watch.latestSnapshotId === undefined ? (
        <p className="muted">No copy saved yet.</p>
      ) : (
        <LatestCopy key={watch.latestSnapshotId} ownerKey={ownerKey} snapshotId={watch.latestSnapshotId} />
      )}
    </section>
  );
}

/** Loads the saved text only while the panel is open. */
function LatestCopy({ ownerKey, snapshotId }: { ownerKey: string; snapshotId: string }) {
  const [open, setOpen] = useState(false);
  const copy = useQuery(api.watches.latestCopy, open ? { ownerKey, snapshotId } : "skip");
  return (
    <details className="snapshot" onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary>Show the saved page text</summary>
      {!open ? null : copy === undefined ? (
        <p className="loading">Loading the saved copy…</p>
      ) : copy === null ? (
        <p className="muted">This copy has been replaced by a newer one.</p>
      ) : (
        <>
          <p className="snapshot-meta">
            {copy.title === "" ? "Untitled page" : copy.title}, saved {formatDateTime(copy.fetchedAt)}
          </p>
          <pre tabIndex={0} aria-label="Saved page text">
            {copy.preview}
          </pre>
          {copy.previewTruncated ? <p className="note">Only the start of the page is shown.</p> : null}
        </>
      )}
    </details>
  );
}

function Schedule({ watch, now }: { watch: WatchView; now: number }) {
  const parts: string[] = [];
  if (watch.lastCheckedAt !== undefined) {
    parts.push(`Last checked ${timeAgo(watch.lastCheckedAt, now)}`);
  } else {
    parts.push("Not checked yet");
  }
  if (watch.paused) {
    parts.push("Paused");
  } else {
    parts.push(
      watch.nextCheckAt <= now ? "Next check due now" : `Next check ${relativeTime(watch.nextCheckAt, now)}`,
    );
    parts.push(isCheckInterval(watch.intervalMinutes) ? describeInterval(watch.intervalMinutes) : `Every ${watch.intervalMinutes} min`);
  }
  return <p className="schedule">{parts.join(" · ")}</p>;
}

function Actions({
  ownerKey,
  watch,
  now,
  onDeleted,
  announce,
}: {
  ownerKey: string;
  watch: WatchView;
  now: number;
  onDeleted: (label: string) => void;
  announce: (message: string) => void;
}) {
  const checkNow = useMutation(api.watches.checkNow);
  const update = useMutation(api.watches.update);
  const remove = useMutation(api.watches.remove);
  const [busy, setBusy] = useState<null | "check" | "pause" | "interval" | "rename" | "delete">(null);
  const [error, setError] = useState<string | null>(null);
  const [renaming, setRenaming] = useState(false);
  const [newLabel, setNewLabel] = useState(watch.label);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const keepButtonRef = useRef<HTMLButtonElement>(null);
  const ids = { interval: useId(), rename: useId(), dialogTitle: useId() };
  const running = watch.runStartedAt !== undefined;

  async function run(kind: NonNullable<typeof busy>, action: () => Promise<unknown>, success: string): Promise<boolean> {
    setBusy(kind);
    setError(null);
    try {
      await action();
      announce(success);
      return true;
    } catch (caught) {
      setError(messageFromError(caught, kind));
      return false;
    } finally {
      setBusy(null);
    }
  }

  async function onRename(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const ok = await run("rename", () => update({ ownerKey, watchId: watch._id, label: newLabel }), "Name saved.");
    if (ok) {
      setRenaming(false);
    }
  }

  async function onConfirmDelete() {
    const ok = await run("delete", () => remove({ ownerKey, watchId: watch._id }), `Stopped watching ${watch.label}.`);
    dialogRef.current?.close();
    if (ok) {
      onDeleted(watch.label);
    }
  }

  return (
    <div className="actions-block">
      <div className="actions">
        <button
          type="button"
          className="button primary"
          disabled={running || busy !== null}
          onClick={() => void run("check", () => checkNow({ ownerKey, watchId: watch._id }), "Check started.")}
        >
          {running ? (watch.runStartedAt !== undefined && watch.runStartedAt > now ? "Retrying soon…" : "Checking…") : "Check now"}
        </button>
        <button
          type="button"
          className="button"
          disabled={busy !== null}
          onClick={() =>
            void run(
              "pause",
              () => update({ ownerKey, watchId: watch._id, paused: !watch.paused }),
              watch.paused ? "Checks resumed." : "Checks paused.",
            )
          }
        >
          {watch.paused ? "Resume checks" : "Pause checks"}
        </button>
        <div className="inline-field">
          <label htmlFor={ids.interval}>Frequency</label>
          <select
            id={ids.interval}
            value={watch.intervalMinutes}
            disabled={busy !== null}
            onChange={(event) =>
              void run(
                "interval",
                () => update({ ownerKey, watchId: watch._id, intervalMinutes: Number(event.target.value) }),
                "Frequency saved.",
              )
            }
          >
            {CHECK_INTERVALS.map((minutes) => (
              <option key={minutes} value={minutes}>
                {describeInterval(minutes)}
              </option>
            ))}
          </select>
        </div>
        <button
          type="button"
          className="button"
          disabled={busy !== null}
          onClick={() => {
            setNewLabel(watch.label);
            setRenaming((value) => !value);
          }}
          aria-expanded={renaming}
        >
          Rename
        </button>
        <button
          type="button"
          className="button danger"
          disabled={busy !== null}
          onClick={() => {
            dialogRef.current?.showModal();
            // Start on the safe choice so a stray Enter does not delete.
            keepButtonRef.current?.focus();
          }}
        >
          Stop watching
        </button>
      </div>

      {renaming ? (
        <form className="rename" onSubmit={onRename}>
          <label htmlFor={ids.rename}>New name</label>
          <input
            id={ids.rename}
            type="text"
            value={newLabel}
            maxLength={MAX_LABEL_LENGTH}
            onChange={(event) => setNewLabel(event.target.value)}
          />
          <button type="submit" className="button primary" disabled={busy !== null}>
            Save
          </button>
          <button type="button" className="button" onClick={() => setRenaming(false)}>
            Cancel
          </button>
        </form>
      ) : null}

      {error !== null ? (
        <p className="form-error" role="alert">
          {error}
        </p>
      ) : null}

      <dialog ref={dialogRef} className="dialog" aria-labelledby={ids.dialogTitle}>
        <h3 id={ids.dialogTitle}>Stop watching {watch.label}?</h3>
        <p>Its saved copies and change history will be deleted. This cannot be undone.</p>
        <div className="actions">
          <button type="button" className="button danger" disabled={busy !== null} onClick={() => void onConfirmDelete()}>
            {busy === "delete" ? "Deleting…" : "Delete"}
          </button>
          <button type="button" className="button" ref={keepButtonRef} onClick={() => dialogRef.current?.close()}>
            Keep it
          </button>
        </div>
      </dialog>
    </div>
  );
}

function ChangeHistory({ ownerKey, watch, now }: { ownerKey: string; watch: WatchView; now: number }) {
  const { results, status, loadMore } = usePaginatedQuery(
    api.changes.listForWatch,
    { ownerKey, watchId: watch._id },
    { initialNumItems: 5 },
  );

  if (status === "LoadingFirstPage") {
    return <p className="loading">Loading changes…</p>;
  }
  if (results.length === 0) {
    if (watch.checkCount === 0) {
      return (
        <p className="muted">
          {watch.runStartedAt !== undefined
            ? "Saving the first copy of this page…"
            : "No copy saved yet. The first check will save one."}
        </p>
      );
    }
    return (
      <p className="muted">
        No changes yet. Each check is compared with the previous copy and any difference shows up here.
      </p>
    );
  }
  return (
    <div className="changes">
      {results.map((change) => (
        <ChangeCard key={change._id} change={change} now={now} />
      ))}
      {status === "CanLoadMore" ? (
        <button type="button" className="button" onClick={() => loadMore(5)}>
          Show older changes
        </button>
      ) : null}
      {status === "LoadingMore" ? <p className="loading">Loading older changes…</p> : null}
    </div>
  );
}
