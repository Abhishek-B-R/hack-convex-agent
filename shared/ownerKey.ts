/**
 * Watches belong to a private browser key: 32 random bytes, base64url encoded,
 * created in the browser and never shown to other users. The backend stores
 * only a SHA-256 hash of the key, so a database leak does not reveal keys.
 */

export const OWNER_KEY_PATTERN = /^[A-Za-z0-9_-]{43}$/;

export function isOwnerKey(value: string): boolean {
  return OWNER_KEY_PATTERN.test(value);
}

export function generateOwnerKey(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return toBase64Url(bytes);
}

export async function hashOwnerKey(key: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(key));
  return toHex(new Uint8Array(digest));
}

export async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return toHex(new Uint8Array(digest));
}

function toBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function toHex(bytes: Uint8Array): string {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}
