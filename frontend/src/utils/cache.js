// Tiny stale-while-revalidate cache.
//
// Backed by an in-memory Map plus sessionStorage, so when you navigate back to
// a page it shows its last-known data *instantly* instead of flashing a
// "Loading…" spinner while it refetches in the background. The fetch still runs
// every time — the cache only removes the empty-state flash.
const mem = new Map();

export function getCached(key) {
  if (mem.has(key)) return mem.get(key);
  try {
    const raw = sessionStorage.getItem("ct_cache:" + key);
    if (raw != null) {
      const v = JSON.parse(raw);
      mem.set(key, v);
      return v;
    }
  } catch (_) {}
  return undefined;
}

export function setCached(key, value) {
  mem.set(key, value);
  try {
    sessionStorage.setItem("ct_cache:" + key, JSON.stringify(value));
  } catch (_) {}
}

// Wipe all cached data — call on login/logout so one user never briefly sees
// another user's cached lists.
export function clearCache() {
  mem.clear();
  try {
    Object.keys(sessionStorage)
      .filter((k) => k.startsWith("ct_cache:"))
      .forEach((k) => sessionStorage.removeItem(k));
  } catch (_) {}
}
