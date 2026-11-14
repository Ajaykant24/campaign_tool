// Tiny stale-while-revalidate cache.
//
// Backed by an in-memory Map plus localStorage, so when you navigate back to
// a page — or reopen the app entirely, e.g. the mobile PWA closed and
// relaunched later — it shows its last-known data *instantly* instead of
// flashing a "Loading…" spinner while it refetches in the background. The
// fetch still runs every time — the cache only removes the empty-state flash.
//
// localStorage (not sessionStorage) deliberately: cached campaign rows carry
// their base64 cover_image/logo_image, and AdminCampaigns.jsx/Opportunities.jsx
// only re-request those images when this cache has none yet for a given
// campaign (see their fetchCampaigns `full` flag). sessionStorage reset that
// "already have the images" memory every time a tab/PWA session ended, which
// meant mobile clippers closing and reopening the app kept re-downloading
// every cover image — this was a real driver of Vercel's Fast Origin Transfer
// cost. localStorage survives the app actually closing, so that cost is paid
// once per device instead of once per app-open. clearCache() below still
// wipes it on login/logout so a shared device can never leak one user's
// cached data into another's session.
import { useCallback, useState } from "react";

const mem = new Map();

export function getCached(key) {
  if (mem.has(key)) return mem.get(key);
  try {
    const raw = localStorage.getItem("ct_cache:" + key);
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
    localStorage.setItem("ct_cache:" + key, JSON.stringify(value));
  } catch (_) {}
}

// A useState drop-in that keeps the cache permanently in sync with every
// update — including local optimistic patches after an approve/reject/
// delete/etc, not just the initial fetch. Using plain getCached/setCached
// and a bare useState, it's easy to update the list in memory but forget to
// also call setCached — which is exactly what caused approvals to "revert":
// the next time the component mounted (navigate away and back, browser
// back/forward), its initial state re-read the STALE pre-mutation value from
// sessionStorage before the background fetch caught up. Routing every update
// through this hook closes that gap permanently — there's no second call to
// remember.
export function useCachedState(key, initial) {
  const [state, setStateRaw] = useState(() => {
    const cached = getCached(key);
    return cached !== undefined ? cached : initial;
  });
  const setState = useCallback((updater) => {
    setStateRaw((prev) => {
      const next = typeof updater === "function" ? updater(prev) : updater;
      setCached(key, next);
      return next;
    });
  }, [key]);
  return [state, setState];
}

// Wipe all cached data — call on login/logout so one user never briefly sees
// another user's cached lists.
export function clearCache() {
  mem.clear();
  try {
    Object.keys(localStorage)
      .filter((k) => k.startsWith("ct_cache:"))
      .forEach((k) => localStorage.removeItem(k));
  } catch (_) {}
}
