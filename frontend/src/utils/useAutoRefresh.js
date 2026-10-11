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
export function useAutoRefresh(fetchFn, { intervalMs = 30000, enabled = true } = {}) {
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
