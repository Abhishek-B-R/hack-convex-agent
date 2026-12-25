import type { WatchView } from "../types";
import { timeAgo } from "../lib/time";
import { StatusBadge, watchState } from "./StatusBadge";

type Props = {
  watches: WatchView[] | undefined;
  selectedId: string | null;
  now: number;
  onSelect: (id: string) => void;
};

export function WatchList({ watches, selectedId, now, onSelect }: Props) {
  return (
    <section className="panel" aria-labelledby="list-heading" aria-busy={watches === undefined}>
      <h2 id="list-heading" tabIndex={-1}>
        Your pages{watches !== undefined && watches.length > 0 ? <span className="count"> ({watches.length})</span> : null}
      </h2>
      {watches === undefined ? (
        <p className="loading">Loading your pages…</p>
      ) : watches.length === 0 ? (
        <div className="empty">
          <p>You are not watching any pages yet.</p>
          <p className="muted">
            Add the pricing, terms or changelog page of a service you depend on. Fineprint saves a copy now, checks it on
            your schedule and shows exactly which lines and figures changed.
          </p>
        </div>
      ) : (
        <ul className="watch-list">
          {watches.map((watch) => {
            const state = watchState(watch, now);
            const selected = watch._id === selectedId;
            return (
              <li key={watch._id}>
                <button
                  type="button"
                  className={`watch-item${selected ? " selected" : ""}`}
                  aria-current={selected ? "true" : undefined}
                  data-watch-id={watch._id}
                  onClick={() => onSelect(watch._id)}
                >
                  <span className="watch-item-top">
                    <span className="watch-label">{watch.label}</span>
                    <StatusBadge state={state} />
                  </span>
                  <span className="watch-meta">
                    <span className="watch-host">{watch.host}</span>
                    <span>
                      <span className="watch-meta-part">
                        {watch.changeCount === 1 ? "1 change detected" : `${watch.changeCount} changes detected`}
                      </span>
                      {watch.lastCheckedAt !== undefined ? (
                        <span className="watch-meta-part"> · checked {timeAgo(watch.lastCheckedAt, now)}</span>
                      ) : null}
                    </span>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
