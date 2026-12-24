import { useEffect, useId, useState } from "react";
import { convexSiteUrl, feedTokenFor, feedUrl } from "../../shared/feed";
import { hashOwnerKey } from "../../shared/ownerKey";

type Props = { ownerKey: string; convexUrl: string };

/**
 * Shows the private Atom feed address for this key, so changes reach the user
 * without opening the app. Rendered with `key={ownerKey}`, so switching keys
 * starts from a clean state.
 */
export function FeedPanel({ ownerKey, convexUrl }: Props) {
  const siteUrl = convexSiteUrl(convexUrl);
  const [address, setAddress] = useState<string | null>(null);
  const [copied, setCopied] = useState<null | "ok" | "failed">(null);
  const fieldId = useId();

  useEffect(() => {
    let cancelled = false;
    if (siteUrl === null) {
      return;
    }
    void (async () => {
      const token = await feedTokenFor(await hashOwnerKey(ownerKey));
      if (!cancelled) {
        setAddress(feedUrl(siteUrl, token));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [ownerKey, siteUrl]);

  if (siteUrl === null) {
    return null;
  }

  async function copy() {
    if (address === null) {
      return;
    }
    try {
      await navigator.clipboard.writeText(address);
      setCopied("ok");
    } catch {
      setCopied("failed");
    }
  }

  return (
    <details className="key-panel">
      <summary>Get changes in a feed reader or Slack</summary>
      <p>
        Every change Fineprint finds on your pages is also listed in a private Atom feed. Add this address to any feed
        reader, or to Slack with <code>/feed subscribe</code>, to hear about changes without opening the app. The address
        can only read your changes, but keep it private.
      </p>
      <label htmlFor={fieldId}>Your feed address</label>
      <input
        id={fieldId}
        type="text"
        readOnly
        spellCheck={false}
        value={address ?? "Working out your address…"}
        onFocus={(event) => event.currentTarget.select()}
      />
      <div className="actions">
        <button type="button" className="button" disabled={address === null} onClick={() => void copy()}>
          Copy feed address
        </button>
      </div>
      <p className="sr-status" role="status">
        {copied === "ok" ? "Feed address copied." : copied === "failed" ? "Copying failed. Select the address above and copy it." : ""}
      </p>
    </details>
  );
}
