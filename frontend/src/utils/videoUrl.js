// Video URL helpers — mirrors backend/services/viewFetcher.js's normalization
// so "same video" means the same thing on both sides (two shares of the same
// clip routinely produce different URL strings: tracking query params,
// http/https, www/no-www, a trailing slash — all cosmetic).

export function detectPlatform(url) {
  if (url.includes("instagram.com")) return "instagram";
  if (url.includes("tiktok.com")) return "tiktok";
  if (url.includes("twitter.com") || url.includes("x.com")) return "x";
  return "other";
}

export function extractInstagramShortcode(url) {
  const m = url.match(/(?:reel|p|tv)\/([A-Za-z0-9_-]+)/);
  return m ? m[1] : null;
}

export function normalizeVideoUrl(url) {
  const raw = String(url || "").trim();
  if (!raw) return "";
  if (detectPlatform(raw) === "instagram") {
    const sc = extractInstagramShortcode(raw);
    if (sc) return `instagram:${sc}`;
  }
  try {
    const withProtocol = /^[a-z][a-z0-9+.-]*:\/\//i.test(raw) ? raw : `https://${raw}`;
    const u = new URL(withProtocol);
    const host = u.hostname.toLowerCase().replace(/^www\./, "");
    const path = u.pathname.replace(/\/+$/, "");
    return `${host}${path}`.toLowerCase();
  } catch (_) {
    return raw.toLowerCase().replace(/\/+$/, "");
  }
}

// Does this search string look like a pasted link, as opposed to a name/title/
// number search? Deliberately conservative — a bare word like a clipper's name
// must never trigger link-search mode.
export function looksLikeUrl(s) {
  const trimmed = String(s || "").trim();
  if (!trimmed) return false;
  if (/^(https?:\/\/|www\.)/i.test(trimmed)) return true;
  if (detectPlatform(trimmed) !== "other") return true;
  return /[a-z0-9-]+\.[a-z]{2,}\//i.test(trimmed);
}
