// Workers can tear down a request's execution context shortly after the
// response is sent — unlike the old long-lived Node process, a bare
// fire-and-forget promise (no `await`) isn't guaranteed to finish. Pages
// Functions exposes the same `waitUntil` escape hatch as Workers
// (`c.executionCtx.waitUntil`) to keep a background task alive past the
// response. Falls back to just letting the promise run if executionCtx isn't
// present (e.g. a non-Cloudflare test harness) — best effort there, same as
// the original Express fire-and-forget behavior.
export function background(c, promise) {
  const p = Promise.resolve(promise).catch((e) => console.error("[background]", e?.message || e));
  if (c.executionCtx?.waitUntil) c.executionCtx.waitUntil(p);
  return p;
}
