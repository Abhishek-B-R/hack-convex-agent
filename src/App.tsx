import { useMutation, useQuery } from "convex/react";
import { useCallback, useEffect, useState } from "react";
import { api } from "../convex/_generated/api";
import { AddWatchForm } from "./components/AddWatchForm";
import { ConnectionBanner } from "./components/ConnectionBanner";
import { FeedPanel } from "./components/FeedPanel";
import { KeyPanel } from "./components/KeyPanel";
import { WatchDetail } from "./components/WatchDetail";
import { WatchList } from "./components/WatchList";
import { reportError } from "./lib/monitoring";
import { loadOwnerKey, saveOwnerKey, type StoredKey } from "./lib/ownerKey";
import { useSelectedWatch } from "./lib/route";
import { useNow } from "./lib/time";

export function App({ convexUrl }: { convexUrl: string }) {
  const [stored, setStored] = useState<StoredKey>(loadOwnerKey);
  const ownerKey = stored.key;
  const status = useQuery(api.system.status, {});
  const watches = useQuery(api.watches.list, { ownerKey });
  const [selectedId, select] = useSelectedWatch();
  const [announcement, setAnnouncement] = useState("");
  const now = useNow();
  const touch = useMutation(api.owners.touch);

  // Tell the backend this key is in use, so its scheduled checks keep running.
  useEffect(() => {
    touch({ ownerKey }).catch((error: unknown) => reportError(error, { action: "touch" }));
  }, [ownerKey, touch]);

  const announce = useCallback((message: string) => {
    // Clear first so repeating the same message is still read out.
    setAnnouncement("");
    window.setTimeout(() => setAnnouncement(message), 50);
  }, []);

  const replaceKey = useCallback(
    (key: string) => {
      const persisted = saveOwnerKey(key);
      setStored({ key, persisted });
      select(null);
      announce("Switched to the other key.");
    },
    [announce, select],
  );

  /** After the detail view closes, put keyboard focus somewhere sensible in the list. */
  const closeDetail = useCallback(
    (returnTo: string | null) => {
      select(null);
      window.requestAnimationFrame(() => {
        const item = returnTo === null ? null : document.querySelector<HTMLElement>(`[data-watch-id="${CSS.escape(returnTo)}"]`);
        (item ?? document.getElementById("list-heading"))?.focus();
      });
    },
    [select],
  );

  const maxWatches = status?.maxWatches ?? 25;
  const atLimit = watches !== undefined && watches.length >= maxWatches;

  return (
    <div className="app">
      <a className="skip-link" href="#main">
        Skip to content
      </a>
      <header className="site-header">
        <div className="brand">
          <span className="logo" aria-hidden="true">
            ¶
          </span>
          <div>
            <p className="name">Fineprint</p>
            <p className="tagline">Know when the pricing, terms and docs you rely on change.</p>
          </div>
        </div>
      </header>

      <ConnectionBanner />

      {status?.mode === "fixture" ? (
        <div className="banner" role="note">
          <strong>Demo mode.</strong> Checks use synthetic fixture pages, not the live web, because no Firecrawl API key is
          set on this deployment. Every saved copy is labelled as synthetic.
        </div>
      ) : null}

      <main id="main" className={`layout${selectedId !== null ? " has-selection" : ""}`}>
        <div className="column column-list">
          <AddWatchForm
            ownerKey={ownerKey}
            atLimit={atLimit}
            maxWatches={maxWatches}
            showExamples={watches !== undefined && watches.length === 0}
            onCreated={(watchId, label) => {
              select(watchId);
              announce(`Now watching ${label}. Saving the first copy.`);
            }}
          />
          <WatchList watches={watches} selectedId={selectedId} now={now} onSelect={select} />
        </div>
        <div className="column column-detail">
          {selectedId !== null ? (
            <WatchDetail
              key={`${ownerKey}:${selectedId}`}
              ownerKey={ownerKey}
              watchId={selectedId}
              now={now}
              onClose={() => closeDetail(selectedId)}
              onDeleted={() => closeDetail(null)}
              announce={announce}
            />
          ) : (
            <section className="panel detail placeholder" aria-label="How it works">
              <h2>How it works</h2>
              <ol className="steps">
                <li>Add a page you depend on: a pricing page, terms of service, an API changelog.</li>
                <li>Fineprint saves a clean text copy, using Firecrawl to read the page.</li>
                <li>On your schedule it reads the page again and compares the two copies line by line.</li>
                <li>Changes show up here with the exact lines and any figures that moved, like a price or a notice period.</li>
              </ol>
              <p className="muted">Select a page on the left to see its history.</p>
            </section>
          )}
        </div>
      </main>

      <footer className="site-footer">
        {watches !== undefined && watches.length > 0 ? <FeedPanel key={ownerKey} ownerKey={ownerKey} convexUrl={convexUrl} /> : null}
        <KeyPanel ownerKey={ownerKey} persisted={stored.persisted} onReplace={replaceKey} />
        <p className="muted small">
          Built with Convex and Firecrawl.
        </p>
      </footer>

      <div className="sr-only" role="status" aria-live="polite">
        {announcement}
      </div>
    </div>
  );
}
