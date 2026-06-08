const https = require("https");
const http = require("http");

// ─── HTTP helper (follows redirects) ─────────────────────────────────────────
function httpsGet(url, headers = {}) {
  return new Promise((resolve, reject) => {
    const lib = url.startsWith("https") ? https : http;
    const req = lib.get(url, { headers }, (res) => {
      // Follow one redirect
      if ((res.statusCode === 301 || res.statusCode === 302) && res.headers.location) {
        return httpsGet(res.headers.location, headers).then(resolve).catch(reject);
      }
      let data = "";
      res.on("data", (c) => (data += c));
      res.on("end", () => resolve({ status: res.statusCode, body: data, headers: res.headers }));
    });
    req.on("error", reject);
    req.setTimeout(12000, () => { req.destroy(); reject(new Error("Timeout")); });
  });
}

// ─── Platform detection ───────────────────────────────────────────────────────
function detectPlatform(url) {
  if (url.includes("youtube.com") || url.includes("youtu.be")) return "youtube";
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

// ─── Instagram view fetch (requires INSTAGRAM_SESSION_ID in .env) ─────────────
async function fetchInstagramViews(url) {
  const sessionId = process.env.INSTAGRAM_SESSION_ID;
  if (!sessionId) return { views: null, error: "Set INSTAGRAM_SESSION_ID in .env to enable auto-tracking" };

  const shortcode = extractInstagramShortcode(url);
  if (!shortcode) return { views: null, error: "Invalid Instagram URL" };

  const BROWSER_HEADERS = {
    "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
    "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8",
    "Accept-Language": "en-US,en;q=0.9",
    "Accept-Encoding": "identity",
    "Cookie": `sessionid=${sessionId}`,
    "Sec-Fetch-Dest": "document",
    "Sec-Fetch-Mode": "navigate",
    "Sec-Fetch-Site": "none",
    "Cache-Control": "no-cache",
  };

  // Attempt 1: Instagram internal API (works with valid session)
  try {
    const apiUrl = `https://www.instagram.com/api/v1/media/${shortcode}/info/`;
    const { status, body } = await httpsGet(apiUrl, {
      ...BROWSER_HEADERS,
      "Accept": "application/json",
      "X-IG-App-ID": "936619743392459",
      "X-Requested-With": "XMLHttpRequest",
    });
    if (status === 200) {
      const data = JSON.parse(body);
      const item = data?.items?.[0];
      const views = item?.play_count ?? item?.view_count ?? item?.video_view_count;
      if (views !== undefined) return { views: parseInt(views), error: null };
    }
  } catch {}

  // Attempt 2: GraphQL query (shortcode_media)
  try {
    const vars = encodeURIComponent(JSON.stringify({ shortcode }));
    const gqlUrl = `https://www.instagram.com/graphql/query/?query_hash=2b0673e0dc4580674a88d2953c9f759&variables=${vars}`;
    const { status, body } = await httpsGet(gqlUrl, {
      ...BROWSER_HEADERS,
      "Accept": "application/json",
      "X-IG-App-ID": "936619743392459",
    });
    if (status === 200) {
      const data = JSON.parse(body);
      const media = data?.data?.shortcode_media;
      const views = media?.video_view_count ?? media?.edge_media_preview_like?.count;
      if (views !== undefined) return { views: parseInt(views), error: null };
    }
  } catch {}

  // Attempt 3: Full page scrape — parse embedded JSON blobs
  try {
    const pageUrl = `https://www.instagram.com/reel/${shortcode}/`;
    const { status, body } = await httpsGet(pageUrl, BROWSER_HEADERS);
    if (status === 200) {
      // Instagram embeds data in script tags — search for play_count patterns
      const patterns = [
        /"play_count"\s*:\s*(\d+)/,
        /"video_view_count"\s*:\s*(\d+)/,
        /"view_count"\s*:\s*(\d+)/,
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

  return { views: null, error: "Could not auto-fetch Instagram views. Admin will verify manually." };
}

// ─── YouTube ──────────────────────────────────────────────────────────────────
function extractYouTubeId(url) {
  const patterns = [
    /youtube\.com\/watch\?v=([a-zA-Z0-9_-]{11})/,
    /youtu\.be\/([a-zA-Z0-9_-]{11})/,
    /youtube\.com\/shorts\/([a-zA-Z0-9_-]{11})/,
    /youtube\.com\/embed\/([a-zA-Z0-9_-]{11})/,
  ];
  for (const p of patterns) {
    const m = url.match(p);
    if (m) return m[1];
  }
  return null;
}

async function fetchYouTubeViews(url) {
  const apiKey = process.env.YOUTUBE_API_KEY;
  if (!apiKey) return { views: null, error: "Set YOUTUBE_API_KEY in .env to enable auto-tracking" };
  const videoId = extractYouTubeId(url);
  if (!videoId) return { views: null, error: "Invalid YouTube URL" };
  try {
    const { status, body } = await httpsGet(
      `https://www.googleapis.com/youtube/v3/videos?id=${videoId}&part=statistics&key=${apiKey}`
    );
    if (status === 200) {
      const data = JSON.parse(body);
      const views = data?.items?.[0]?.statistics?.viewCount;
      if (views) return { views: parseInt(views), error: null };
    }
  } catch {}
  return { views: null, error: "YouTube API call failed" };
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

  if (platform === "youtube") {
    const result = await fetchYouTubeViews(videoUrl);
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
    error: `${platform} views cannot be auto-fetched. Admin will verify manually.`,
  };
}

module.exports = { fetchViews, detectPlatform };
