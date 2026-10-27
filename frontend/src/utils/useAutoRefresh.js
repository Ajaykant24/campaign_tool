import { useEffect, useRef } from "react";

// Keeps a page's data fresh without the user having to manually reload:
// refetches on an interval, AND whenever the tab regains focus or becomes
// visible again (the common real case — someone checks another tab/app for a
// minute, comes back, and should see whatever changed while they were away,
// like a new submission or another admin's approval). The interval is a
// backstop for a tab left open and stared at continuously.
//
// `fetchFn` is called via a ref so callers don't need to useCallback it —
// passing a fresh inline function every render is fine and won't reset the
// timers.
// The interval is only a backstop for a tab left open and stared at — focus/
// visibility refetches already cover "came back to the tab" instantly, so
// this doesn't need to be aggressive. It used to be 30s on every one of these
// pages at once (several of them firing 2-3 queries per tick); left running
// continuously across open tabs for a couple weeks, that alone was enough to
// blow through Turso's free-tier monthly row-read quota and get the whole
// database account blocked — which is what actually caused the "campaigns
// won't load / blank page / can't log in" reports, not a rendering bug.
export function useAutoRefresh(fetchFn, { intervalMs = 180000, enabled = true } = {}) {
  const fetchRef = useRef(fetchFn);
  fetchRef.current = fetchFn;

  useEffect(() => {
    if (!enabled) return;
    const tick = () => fetchRef.current();
    const onVisibility = () => { if (document.visibilityState === "visible") tick(); };

    const t = setInterval(tick, intervalMs);
    window.addEventListener("focus", tick);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      clearInterval(t);
      window.removeEventListener("focus", tick);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [intervalMs, enabled]);
}
