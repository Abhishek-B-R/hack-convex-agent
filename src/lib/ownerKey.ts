import { generateOwnerKey, isOwnerKey } from "../../shared/ownerKey";

const STORAGE_KEY = "fineprint.ownerKey";

export type StoredKey = { key: string; persisted: boolean };

/** Reads this browser's private key, creating one on first use. */
export function loadOwnerKey(): StoredKey {
  try {
    const existing = window.localStorage.getItem(STORAGE_KEY);
    if (existing !== null && isOwnerKey(existing)) {
      return { key: existing, persisted: true };
    }
    const created = generateOwnerKey();
    window.localStorage.setItem(STORAGE_KEY, created);
    return { key: created, persisted: true };
  } catch {
    // Storage blocked (for example some private windows): the key lasts for this tab only.
    return { key: generateOwnerKey(), persisted: false };
  }
}

export function saveOwnerKey(key: string): boolean {
  if (!isOwnerKey(key)) {
    return false;
  }
  try {
    window.localStorage.setItem(STORAGE_KEY, key);
    return true;
  } catch {
    return false;
  }
}
