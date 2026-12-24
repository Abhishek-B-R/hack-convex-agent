import { useId, useState, type FormEvent } from "react";
import { isOwnerKey } from "../../shared/ownerKey";

type Props = {
  ownerKey: string;
  persisted: boolean;
  onReplace: (key: string) => void;
};

/** Lets a user carry their watches to another browser by copying the private key. */
export function KeyPanel({ ownerKey, persisted, onReplace }: Props) {
  const [revealed, setRevealed] = useState(false);
  const [copied, setCopied] = useState<null | "ok" | "failed">(null);
  const [draft, setDraft] = useState("");
  const [error, setError] = useState<string | null>(null);
  const ids = { input: useId(), error: useId() };

  async function copy() {
    try {
      await navigator.clipboard.writeText(ownerKey);
      setCopied("ok");
    } catch {
      setCopied("failed");
      setRevealed(true);
    }
  }

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const candidate = draft.trim();
    if (!isOwnerKey(candidate)) {
      setError("That is not a Fineprint key. Keys are 43 characters of letters, digits, - and _.");
      return;
    }
    if (candidate === ownerKey) {
      setError("This browser already uses that key.");
      return;
    }
    setError(null);
    setDraft("");
    onReplace(candidate);
  }

  return (
    <details className="key-panel">
      <summary>Use your pages in another browser</summary>
      <p>
        There are no accounts. Your pages are linked to a private key kept in this browser. Anyone who has the key can see
        and change your pages, so keep it to yourself.
      </p>
      {!persisted ? (
        <p className="callout callout-warning">
          This browser is blocking storage, so the key will be lost when you close this tab. Copy it now if you want to
          keep your pages.
        </p>
      ) : null}
      <div className="actions">
        <button type="button" className="button" onClick={() => void copy()}>
          Copy my key
        </button>
        <button type="button" className="button" onClick={() => setRevealed((value) => !value)} aria-expanded={revealed}>
          {revealed ? "Hide key" : "Show key"}
        </button>
      </div>
      <p className="sr-status" role="status">
        {copied === "ok" ? "Key copied." : copied === "failed" ? "Copying failed. Select the key below and copy it." : ""}
      </p>
      {revealed ? <code className="key">{ownerKey}</code> : null}
      <form onSubmit={onSubmit} className="key-form">
        <label htmlFor={ids.input}>Open the pages of another key</label>
        <input
          id={ids.input}
          type="text"
          autoComplete="off"
          spellCheck={false}
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          aria-invalid={error !== null}
          aria-describedby={error !== null ? ids.error : undefined}
        />
        <button type="submit" className="button">
          Switch key
        </button>
        {error !== null ? (
          <p id={ids.error} className="form-error" role="alert">
            {error}
          </p>
        ) : null}
      </form>
    </details>
  );
}
