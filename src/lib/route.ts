import { useCallback, useEffect, useState } from "react";

const PREFIX = "#/watch/";

function readSelection(): string | null {
  const hash = window.location.hash;
  if (!hash.startsWith(PREFIX)) {
    return null;
  }
  const id = decodeURIComponent(hash.slice(PREFIX.length));
  return /^[A-Za-z0-9_-]{1,64}$/.test(id) ? id : null;
}

/** The selected watch lives in the URL hash so it survives reloads and the back button works. */
export function useSelectedWatch(): [string | null, (id: string | null) => void] {
  const [selected, setSelected] = useState<string | null>(readSelection);

  useEffect(() => {
    const onChange = () => setSelected(readSelection());
    window.addEventListener("hashchange", onChange);
    window.addEventListener("popstate", onChange);
    return () => {
      window.removeEventListener("hashchange", onChange);
      window.removeEventListener("popstate", onChange);
    };
  }, []);

  const select = useCallback((id: string | null) => {
    if (id === null) {
      if (window.location.hash !== "") {
        window.history.pushState(null, "", window.location.pathname + window.location.search);
      }
      setSelected(null);
      return;
    }
    const target = `${PREFIX}${encodeURIComponent(id)}`;
    if (window.location.hash !== target) {
      window.history.pushState(null, "", target);
    }
    setSelected(id);
  }, []);

  return [selected, select];
}
