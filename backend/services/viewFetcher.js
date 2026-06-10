const https = require("https");
const http = require("http");

// ─── HTTP helper (follows redirects, max 2) ───────────────────────────────────
function httpsGet(url, headers = {}, redirects = 2) {
  return new Promise((resolve, reject) => {
    const lib = url.startsWith("https") ? https : http;
    const req = lib.get(url, { headers }, (res) => {
      if ([301, 302, 303, 307, 308].includes(res.statusCode) && res.headers.location && redirects > 0) {
        return httpsGet(res.headers.location, headers, redirects - 1).then(resolve).catch(reject);
      }
      let data = "";
      res.on("data", (c) => (data += c));
      res.on("end", () => resolve({ status: res.statusCode, body: data, headers: res.headers }));
    });
    req.on("error", reject);
    req.setTimeout(14000, () => { req.destroy(); reject(new Error("Timeout")); });
  });
}

// ─── Platform detection ───────────────────────────────────────────────────────
function detectPlatform(url) {
  if (url.includes("instagram.com")) return "instagram";
  if (url.includes("tiktok.com")) return "tiktok";
  if (url.includes("twitter.com") || url.includes("x.com")) return "x";
  return "other";
}

// ─── Extract shortcode from Instagram URL ────────────────────────────────────
function extractInstagramShortcode(url) {
  const m = url.match(/(?:reel|p|tv)\/([A-Za-z0-9_-]+)/);
  return m ? m[1] : null;
}

// ─── Browser-like headers ─────────────────────────────────────────────────────
const BROWSER_UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 16_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/16.6 Mobile/15E148 Safari/604.1";

// ─── Instagram view fetch ─────────────────────────────────────────────────────
async function fetchInstagramViews(url) {
  const sessionId = process.env.INSTAGRAM_SESSION_ID;
  const shortcode = extractInstagramShortcode(url);
  if (!shortcode) return { views: null, error: "Invalid Instagram URL" };

  const sessionHeaders = sessionId ? {
    "Cookie": `sessionid=${sessionId}`,
    "X-IG-App-ID": "936619743392459",
    "X-IG-WWW-Claim": "0",
  } : {};

  const BASE_HEADERS = {
    "User-Agent": BROWSER_UA,
    "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
    "Accept-Language": "en-US,en;q=0.9",
    "Accept-Encoding": "identity",
    "Cache-Control": "no-cache",
  };

  // Attempt 1: i.instagram.com media info endpoint (requires session)
  if (sessionId) {
    try {
      const { status, body } = await httpsGet(
        `https://i.instagram.com/api/v1/media/by/code/?code=${shortcode}`,
        { ...BASE_HEADERS, ...sessionHeaders, "Accept": "application/json" }
      );
      if (status === 200) {
        const data = JSON.parse(body);
        const item = data?.items?.[0];
        const views = item?.play_count ?? item?.view_count ?? item?.video_view_count;
        if (views !== undefined && views !== null) return { views: parseInt(views), error: null };
      }
    } catch {}

    // Attempt 2: web API info endpoint
    try {
      const { status, body } = await httpsGet(
        `https://www.instagram.com/api/v1/media/${shortcode}/info/`,
        { ...BASE_HEADERS, ...sessionHeaders, "Accept": "application/json" }
      );
      if (status === 200) {
        const data = JSON.parse(body);
        const item = data?.items?.[0];
        const views = item?.play_count ?? item?.view_count ?? item?.video_view_count;
        if (views !== undefined && views !== null) return { views: parseInt(views), error: null };
      }
    } catch {}
  }

  // Attempt 3: Embed page scrape (public — no session needed)
  // Instagram's captioned embed HTML contains view count data
  try {
    const { status, body } = await httpsGet(
      `https://www.instagram.com/reel/${shortcode}/embed/captioned/`,
      { ...BASE_HEADERS, "Accept": "text/html" }
    );
    if (status === 200) {
      const patterns = [
        /"play_count"\s*:\s*(\d+)/,
        /"video_view_count"\s*:\s*(\d+)/,
        /"view_count"\s*:\s*(\d+)/,
        /playCount['"]\s*:\s*['"]?(\d+)/,
        /viewCount['"]\s*:\s*['"]?(\d+)/,
        /(\d[\d,]+)\s*(?:plays|views)/i,
      ];
      for (const p of patterns) {
        const m = body.match(p);
        if (m) {
          const views = parseInt(m[1].replace(/,/g, ""));
          if (views > 0) return { views, error: null };
        }
      }
    }
  } catch {}

  // Attempt 4: Full page HTML (may contain JSON blobs in script tags)
  try {
    const { status, body } = await httpsGet(
      `https://www.instagram.com/reel/${shortcode}/`,
      { ...BASE_HEADERS, ...sessionHeaders }
    );
    if (status === 200) {
      const patterns = [
        /"play_count"\s*:\s*(\d+)/,
        /"video_view_count"\s*:\s*(\d+)/,
        /("view_count"|viewCount)\s*[":]\s*["']?(\d+)/,
      ];
      for (const p of patterns) {
        const m = body.match(p);
        if (m) {
          const raw = m[2] ?? m[1];
          const views = parseInt(raw.replace(/,/g, ""));
          if (views > 0) return { views, error: null };
        }
      }
    }
  } catch {}

  if (!sessionId) {
    return { views: null, error: "Set INSTAGRAM_SESSION_ID in Vercel env to enable auto-tracking" };
  }
  return { views: null, error: "Could not fetch Instagram views — session may have expired" };
}

// ─── Main entry ───────────────────────────────────────────────────────────────
async function fetchViews(videoUrl) {
  const platform = detectPlatform(videoUrl);

  if (platform === "instagram") {
    const result = await fetchInstagramViews(videoUrl);
    return {
      platform,
      views: result.views,
      canAutoFetch: result.views !== null,
      error: result.error,
    };
  }

  return {
    platform,
    views: null,
    canAutoFetch: false,
    error: `${platform} views must be entered manually by an admin.`,
  };
}

module.exports = { fetchViews, detectPlatform };
