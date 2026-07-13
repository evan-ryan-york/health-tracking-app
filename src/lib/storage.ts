// The only place in the app that touches `localStorage`.
//
// Two rules make everything above it simpler:
//
//   1. Nothing here ever throws. `setItem` throws on a full quota and in
//      private-mode Safari; `getItem` can throw when storage is blocked
//      entirely; `JSON.parse` throws on anything hand-edited. Callers get
//      `null` or `false` instead, and decide what to do.
//
//   2. Everything read back is untrusted. It may come from an older build,
//      another tab, or devtools. Each read passes through a `parse` function
//      that returns `null` for anything it does not recognise — so a bad record
//      is indistinguishable from an absent one, and the app starts clean either
//      way.
//
// It is also inert on the server (no `window`), which is what keeps the store's
// hydration contract intact — see the header of store.tsx.

const browserStorage = (): Storage | null => {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage;
  } catch {
    return null; // storage disabled by policy
  }
};

/**
 * Read and validate a record. Returns `null` if there is nothing stored, if the
 * stored value is unreadable, or if `parse` rejects it.
 */
export function readRecord<T>(key: string, parse: (raw: unknown) => T | null): T | null {
  const storage = browserStorage();
  if (!storage) return null;

  try {
    const raw = storage.getItem(key);
    return raw === null ? null : parse(JSON.parse(raw));
  } catch {
    return null;
  }
}

/** Write a record. Returns false if it could not be stored (quota, private mode, SSR). */
export function writeRecord(key: string, value: unknown): boolean {
  const storage = browserStorage();
  if (!storage) return false;

  try {
    storage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

export function clearRecord(key: string): void {
  try {
    browserStorage()?.removeItem(key);
  } catch {
    // nothing to do — the record is already unreachable
  }
}
