import { useMutation } from "convex/react";
import { useId, useState, type FormEvent } from "react";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { CHECK_INTERVALS, describeInterval, MAX_LABEL_LENGTH, type CheckInterval } from "../../shared/limits";
import { checkWatchUrl } from "../../shared/url";
import { messageFromError } from "../lib/errors";

type Props = {
  ownerKey: string;
  atLimit: boolean;
  maxWatches: number;
  /** Offer one-click example pages, for a first visit with nothing watched yet. */
  showExamples: boolean;
  onCreated: (watchId: Id<"watches">, label: string) => void;
};

/** Real public pages that change from time to time and that the Internet Archive keeps copies of. */
const EXAMPLES = [
  { url: "https://www.firecrawl.dev/pricing", label: "Firecrawl pricing" },
  { url: "https://www.convex.dev/pricing", label: "Convex pricing" },
] as const;

export function AddWatchForm({ ownerKey, atLimit, maxWatches, showExamples, onCreated }: Props) {
  const create = useMutation(api.watches.create);
  const [url, setUrl] = useState("");
  const [label, setLabel] = useState("");
  const [interval, setIntervalMinutes] = useState<CheckInterval>(1440);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const ids = { url: useId(), label: useId(), interval: useId(), error: useId() };

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    await add(url, label);
  }

  async function add(submittedUrl: string, submittedLabel: string) {
    if (submitting) {
      return;
    }
    const checked = checkWatchUrl(submittedUrl);
    if (!checked.ok) {
      setError(checked.reason);
      return;
    }
    setError(null);
    setSubmitting(true);
    try {
      const trimmedLabel = submittedLabel.trim();
      const watchId = await create({
        ownerKey,
        url: checked.url,
        intervalMinutes: interval,
        ...(trimmedLabel === "" ? {} : { label: trimmedLabel }),
      });
      // Clear only what was sent: anything typed while the add was in flight stays.
      setUrl((current) => (current === submittedUrl ? "" : current));
      setLabel((current) => (current === submittedLabel ? "" : current));
      onCreated(watchId, trimmedLabel === "" ? checked.host : trimmedLabel);
    } catch (caught) {
      setError(messageFromError(caught, "create watch"));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <section className="panel" aria-labelledby="add-heading">
      <h2 id="add-heading">Watch a page</h2>
      {atLimit ? (
        <p className="note">You are watching {maxWatches} pages, the most allowed. Remove one to add another.</p>
      ) : (
        <form onSubmit={onSubmit} noValidate>
          <div className="field">
            <label htmlFor={ids.url}>Page address</label>
            <input
              id={ids.url}
              name="url"
              type="text"
              inputMode="url"
              autoComplete="url"
              spellCheck={false}
              placeholder="https://example.com/pricing"
              value={url}
              onChange={(event) => setUrl(event.target.value)}
              aria-invalid={error !== null}
              aria-describedby={error !== null ? ids.error : undefined}
              required
            />
          </div>
          <div className="field-row">
            <div className="field">
              <label htmlFor={ids.label}>
                Name <span className="optional">(optional)</span>
              </label>
              <input
                id={ids.label}
                name="label"
                type="text"
                maxLength={MAX_LABEL_LENGTH}
                placeholder="Acme pricing"
                value={label}
                onChange={(event) => setLabel(event.target.value)}
              />
            </div>
            <div className="field">
              <label htmlFor={ids.interval}>Check</label>
              <select
                id={ids.interval}
                name="interval"
                value={interval}
                onChange={(event) => setIntervalMinutes(Number(event.target.value) as CheckInterval)}
              >
                {CHECK_INTERVALS.map((minutes) => (
                  <option key={minutes} value={minutes}>
                    {describeInterval(minutes)}
                  </option>
                ))}
              </select>
            </div>
          </div>
          {error !== null ? (
            <p id={ids.error} className="form-error" role="alert">
              {error}
            </p>
          ) : null}
          <button type="submit" className="button primary" disabled={submitting}>
            {submitting ? "Adding…" : "Start watching"}
          </button>
          {showExamples ? (
            <div className="examples">
              <p className="muted small">Or try a real page in one click:</p>
              <div className="actions">
                {EXAMPLES.map((example) => (
                  <button
                    key={example.url}
                    type="button"
                    className="button"
                    disabled={submitting}
                    onClick={() => void add(example.url, example.label)}
                  >
                    {example.label}
                  </button>
                ))}
              </div>
            </div>
          ) : null}
        </form>
      )}
    </section>
  );
}
