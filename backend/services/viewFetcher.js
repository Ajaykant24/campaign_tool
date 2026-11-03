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
    req.setTimeout(6000, () => { req.destroy(); reject(new Error("Timeout")); });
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

// ─── Normalize a video URL for duplicate detection ───────────────────────────
// Two shares of the SAME video routinely produce different URL strings —
// Instagram/TikTok share links almost always carry tracking query params
// (?igsh=..., ?utm_source=ig_web_copy_link, ?is_from_webapp=1&sender_device=pc)
// that change per share, and http vs https / www vs no-www / a trailing slash
// are all cosmetic. An exact-string duplicate check misses all of these and
// lets the same clip get submitted twice. This collapses a URL down to the
// part that actually identifies the video, so those variants compare equal.
function normalizeVideoUrl(url) {
  const raw = String(url || "").trim();
  if (!raw) return "";
  // Instagram: the shortcode alone is the canonical id — immune to every kind
  // of query-param/host decoration, including mobile share links.
  if (detectPlatform(raw) === "instagram") {
    const sc = extractInstagramShortcode(raw);
    if (sc) return `instagram:${sc}`;
  }
  // Fallback: strip protocol, "www.", query string, hash, and trailing slash.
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

// ─── Reject anything that isn't actually a link ──────────────────────────────
// Nothing stopped a clipper from typing a plain phrase ("done!", "see dm")
// into the video URL field — it would get accepted and stored as a
// "submission" with no real video behind it. This isn't full existence
// verification (that would mean fetching every URL from every platform at
// submit time), but it does catch the actual complaint: a string with no
// scheme-able domain at all isn't a URL, full stop. Any platform is allowed
// (not just Instagram) — this app already accepts TikTok/X/etc. with manual
// view entry.
function isValidVideoUrl(url) {
  const raw = String(url || "").trim();
  if (!raw || /\s/.test(raw)) return false; // a real URL never contains whitespace
  try {
    const withProtocol = /^[a-z][a-z0-9+.-]*:\/\//i.test(raw) ? raw : `https://${raw}`;
    const u = new URL(withProtocol);
    if (!["http:", "https:"].includes(u.protocol)) return false;
    return u.hostname.includes("."); // a bare word isn't a domain
  } catch (_) {
    return false;
  }
}

// ─── Browser-like headers ─────────────────────────────────────────────────────
const BROWSER_UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 16_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/16.6 Mobile/15E148 Safari/604.1";

const BASE_HEADERS = {
  "User-Agent": BROWSER_UA,
  "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
  "Accept-Language": "en-US,en;q=0.9",
  "Accept-Encoding": "identity",
  "Cache-Control": "no-cache",
  "Referer": "https://www.instagram.com/",
};

// Facebook error code 190 = OAuthException (token expired / invalid / revoked).
function isTokenError(err) {
  return err && (err.code === 190 || err.type === "OAuthException");
}

// ─── Exchange a short-lived token for a long-lived (~60-day) one ───────────────
// Graph API Explorer tokens last ~1-2h; this trades them for a ~60-day token so
// tracking doesn't die shortly after setup. No-op (returns the input token) when
// FB_APP_ID/FB_APP_SECRET aren't configured or the exchange fails — never break
// the save flow.
async function exchangeForLongLivedToken(shortToken) {
  const appId = process.env.FB_APP_ID;
  const appSecret = process.env.FB_APP_SECRET;
  if (!shortToken) return { token: shortToken || "", expiresInSec: null, error: null };
  if (!appId || !appSecret) {
    return { token: shortToken, expiresInSec: null, error: "FB_APP_ID/FB_APP_SECRET not set — stored token as-is (may expire soon)" };
  }
  try {
    const url = `https://graph.facebook.com/v22.0/oauth/access_token?grant_type=fb_exchange_token&client_id=${encodeURIComponent(appId)}&client_secret=${encodeURIComponent(appSecret)}&fb_exchange_token=${encodeURIComponent(shortToken)}`;
    const { status, body } = await httpsGet(url, { "Accept": "application/json" });
    let data; try { data = JSON.parse(body); } catch { data = null; }
    if (status !== 200 || !data?.access_token) {
      return { token: shortToken, expiresInSec: null, error: data?.error?.message || `Exchange failed (HTTP ${status})` };
    }
    console.log(`[viewFetcher] Exchanged token for long-lived (expires_in=${data.expires_in})`);
    return { token: data.access_token, expiresInSec: data.expires_in ?? null, error: null };
  } catch (e) {
    return { token: shortToken, expiresInSec: null, error: e.message };
  }
}

// ─── Instagram Graph API view fetch ──────────────────────────────────────────
async function fetchInstagramViewsViaGraph(accessToken, igUserId, videoUrl) {
  const shortcode = extractInstagramShortcode(videoUrl);
  if (!shortcode) return { views: null, error: "Invalid Instagram URL" };
  try {
    // view_count is the current Reels views field (Meta deprecated video_views in
    // Jan 2025). Keep play_count/video_views as fallbacks for older media.
    // Walk up to 3 pages (~300 items) so recent-but-not-top-100 reels are found.
    let apiUrl = `https://graph.facebook.com/v22.0/${igUserId}/media?fields=id,permalink,view_count,play_count,video_views&limit=100&access_token=${accessToken}`;
    for (let page = 0; page < 3 && apiUrl; page++) {
      const { status, body } = await httpsGet(apiUrl, { "Accept": "application/json" });
      if (status !== 200) {
        const parsed = (() => { try { return JSON.parse(body)?.error; } catch { return null; } })();
        return { views: null, error: parsed?.message || `Graph API HTTP ${status}`, tokenInvalid: isTokenError(parsed) };
      }
      const data = JSON.parse(body);
      const items = data?.data || [];
      const match = items.find((item) => extractInstagramShortcode(item.permalink || "") === shortcode);
      if (match) {
        const views = match.view_count ?? match.play_count ?? match.video_views;
        if (views === undefined || views === null) return { views: null, error: "Views not available on this media" };
        console.log(`[viewFetcher] Graph API succeeded for ${shortcode}: ${views}`);
        return { views: parseInt(views), error: null };
      }
      apiUrl = data?.paging?.next || null;
    }
    return { views: null, error: "Video not found in this account's recent media (checked ~300 items)" };
  } catch (e) {
    console.error(`[viewFetcher] Graph API error for ${shortcode}:`, e.message);
    return { views: null, error: e.message };
  }
}

// ─── Instagram post-date map (shortcode → ISO timestamp) via Graph API ────────
// Pages through the account's recent media once and returns a { shortcode:
// timestamp } map. Used to auto-verify a clip's original post date at submit
// time (the campaign "freshness deadline"). One fetch covers a whole bulk
// submission since every clip is from the same connected account.
async function fetchInstagramMediaMap(accessToken, igUserId, maxPages = 5) {
  const map = {};
  if (!accessToken || !igUserId) return { map, error: "Missing token/account", tokenInvalid: false };
  try {
    let apiUrl = `https://graph.facebook.com/v22.0/${igUserId}/media?fields=id,permalink,timestamp&limit=100&access_token=${accessToken}`;
    for (let page = 0; page < maxPages && apiUrl; page++) {
      const { status, body } = await httpsGet(apiUrl, { "Accept": "application/json" });
      if (status !== 200) {
        const parsed = (() => { try { return JSON.parse(body)?.error; } catch { return null; } })();
        return { map, error: parsed?.message || `Graph API HTTP ${status}`, tokenInvalid: isTokenError(parsed) };
      }
      const data = JSON.parse(body);
      for (const item of (data?.data || [])) {
        const sc = extractInstagramShortcode(item.permalink || "");
        if (sc && item.timestamp) map[sc] = item.timestamp;
      }
      apiUrl = data?.paging?.next || null;
    }
    return { map, error: null, tokenInvalid: false };
  } catch (e) {
    return { map, error: e.message, tokenInvalid: false };
  }
}

// ─── Verify a Graph API token + IG account ID work ───────────────────────────
// Cheap call used by the "Test" button so admins get instant feedback that a
// token is valid and has the right permissions, instead of silent failure.
async function testGraphToken(accessToken, igUserId) {
  if (!accessToken || !igUserId) return { ok: false, error: "Add both an access token and an IG Business Account ID first." };
  try {
    const url = `https://graph.facebook.com/v22.0/${igUserId}?fields=username,media_count&access_token=${accessToken}`;
    const { status, body } = await httpsGet(url, { "Accept": "application/json" });
    let data;
    try { data = JSON.parse(body); } catch { return { ok: false, error: `Graph API HTTP ${status}` }; }
    if (status !== 200 || data?.error) {
      return { ok: false, error: data?.error?.message || `Graph API HTTP ${status}` };
    }
    return { ok: true, username: data.username, media_count: data.media_count };
  } catch (e) {
    return { ok: false, error: e.message };
  }
}

// ─── Instagram view fetch ─────────────────────────────────────────────────────
async function fetchInstagramViews(url, socialAccount = null) {
  // Try Graph API first when we have a token — far more reliable than scraping
  if (socialAccount?.access_token && socialAccount?.ig_user_id) {
    const graphResult = await fetchInstagramViewsViaGraph(socialAccount.access_token, socialAccount.ig_user_id, url);
    if (graphResult.views !== null) return graphResult;
    // A dead/invalid token won't be fixed by scraping (and scraping is blocked
    // from datacenter IPs) — surface it so the tracker can flag "reconnect".
    if (graphResult.tokenInvalid) return graphResult;
    console.error(`[viewFetcher] Graph API failed, falling back to scraping: ${graphResult.error}`);
  }

  const sessionId = process.env.INSTAGRAM_SESSION_ID;
  const shortcode = extractInstagramShortcode(url);
  if (!shortcode) return { views: null, error: "Invalid Instagram URL" };

  const sessionHeaders = sessionId ? {
    "Cookie": `sessionid=${sessionId}`,
    "X-IG-App-ID": "936619743392459",
    "X-IG-WWW-Claim": "0",
  } : {};

  // Attempt 0: /?__a=1&__d=dis JSON endpoint (no session needed, semi-public)
  try {
    const { status, body } = await httpsGet(
      `https://www.instagram.com/reel/${shortcode}/?__a=1&__d=dis`,
      { ...BASE_HEADERS, "Accept": "application/json, text/plain, */*" }
    );
    if (status === 200 && body.trim().startsWith("{")) {
      const data = JSON.parse(body);
      const views = data?.graphql?.shortcode_media?.video_view_count
                 ?? data?.items?.[0]?.play_count
                 ?? data?.items?.[0]?.view_count;
      if (views !== undefined && views !== null) {
        console.log(`[viewFetcher] Attempt 0 (__a=1) succeeded for ${shortcode}: ${views}`);
        return { views: parseInt(views), error: null };
      }
    }
  } catch (e) {
    console.error(`[viewFetcher] Attempt 0 (__a=1) failed for ${shortcode}:`, e.message);
  }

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
        if (views !== undefined && views !== null) {
          console.log(`[viewFetcher] Attempt 1 (i.instagram API) succeeded for ${shortcode}: ${views}`);
          return { views: parseInt(views), error: null };
        }
      }
    } catch (e) {
      console.error(`[viewFetcher] Attempt 1 (i.instagram API) failed for ${shortcode}:`, e.message);
    }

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
        if (views !== undefined && views !== null) {
          console.log(`[viewFetcher] Attempt 2 (web API) succeeded for ${shortcode}: ${views}`);
          return { views: parseInt(views), error: null };
        }
      }
    } catch (e) {
      console.error(`[viewFetcher] Attempt 2 (web API) failed for ${shortcode}:`, e.message);
    }
  }

  // Attempt 3: Embed page scrape (public — no session needed)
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
        /"videoViewCount"\s*:\s*(\d+)/,
        /(\d[\d,]+)\s*(?:plays|views)/i,
      ];
      for (const p of patterns) {
        const m = body.match(p);
        if (m) {
          const views = parseInt(m[1].replace(/,/g, ""));
          if (views > 0) {
            console.log(`[viewFetcher] Attempt 3 (embed page) succeeded for ${shortcode}: ${views}`);
            return { views, error: null };
          }
        }
      }
      // Log a snippet so we can see what Instagram actually returned
      if (body.length < 500 || body.includes("login") || body.includes("consent")) {
        console.error(`[viewFetcher] Attempt 3 embed page returned gate/login page for ${shortcode} (${body.length} bytes)`);
      } else {
        console.error(`[viewFetcher] Attempt 3 embed page: no view count patterns matched for ${shortcode}`);
      }
    } else {
      console.error(`[viewFetcher] Attempt 3 embed page HTTP ${status} for ${shortcode}`);
    }
  } catch (e) {
    console.error(`[viewFetcher] Attempt 3 (embed page) failed for ${shortcode}:`, e.message);
  }

  // Attempt 4: Full page HTML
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
          if (views > 0) {
            console.log(`[viewFetcher] Attempt 4 (full page) succeeded for ${shortcode}: ${views}`);
            return { views, error: null };
          }
        }
      }
      console.error(`[viewFetcher] Attempt 4 full page: no patterns matched for ${shortcode}`);
    } else {
      console.error(`[viewFetcher] Attempt 4 full page HTTP ${status} for ${shortcode}`);
    }
  } catch (e) {
    console.error(`[viewFetcher] Attempt 4 (full page) failed for ${shortcode}:`, e.message);
  }

  if (!sessionId) {
    return { views: null, error: "Set INSTAGRAM_SESSION_ID in Vercel env to enable auto-tracking" };
  }
  return { views: null, error: "Could not fetch Instagram views — all 5 attempts failed (check Vercel logs)" };
}

// ─── Instagram bio fetch (for account ownership verification) ─────────────────
async function fetchInstagramBio(username) {
  const clean = String(username || "").replace(/^@/, "").trim().toLowerCase();
  if (!clean) return { bio: null, error: "Invalid username" };

  const sessionId = process.env.INSTAGRAM_SESSION_ID;
  const sessionHeaders = sessionId ? {
    "Cookie": `sessionid=${sessionId}`,
    "X-IG-App-ID": "936619743392459",
    "X-IG-WWW-Claim": "0",
  } : {};

  // Attempt 1: web_profile_info JSON (returns user.biography)
  try {
    const { status, body } = await httpsGet(
      `https://www.instagram.com/api/v1/users/web_profile_info/?username=${encodeURIComponent(clean)}`,
      { ...BASE_HEADERS, ...sessionHeaders, "Accept": "application/json" }
    );
    if (status === 200 && body.trim().startsWith("{")) {
      const bio = JSON.parse(body)?.data?.user?.biography;
      if (typeof bio === "string") { console.log(`[bioFetch] web_profile_info ok for ${clean}`); return { bio, error: null }; }
    }
  } catch (e) { console.error(`[bioFetch] web_profile_info failed for ${clean}:`, e.message); }

  // Attempt 2: /?__a=1 JSON
  try {
    const { status, body } = await httpsGet(
      `https://www.instagram.com/${encodeURIComponent(clean)}/?__a=1&__d=dis`,
      { ...BASE_HEADERS, ...sessionHeaders, "Accept": "application/json" }
    );
    if (status === 200 && body.trim().startsWith("{")) {
      const data = JSON.parse(body);
      const bio = data?.graphql?.user?.biography ?? data?.user?.biography;
      if (typeof bio === "string") { console.log(`[bioFetch] __a=1 ok for ${clean}`); return { bio, error: null }; }
    }
  } catch (e) { console.error(`[bioFetch] __a=1 failed for ${clean}:`, e.message); }

  // Attempt 3: full profile HTML — pull "biography" out of the embedded JSON
  try {
    const { status, body } = await httpsGet(
      `https://www.instagram.com/${encodeURIComponent(clean)}/`,
      { ...BASE_HEADERS, ...sessionHeaders }
    );
    if (status === 200) {
      const m = body.match(/"biography":"((?:[^"\\]|\\.)*)"/);
      if (m) {
        try { const bio = JSON.parse('"' + m[1] + '"'); console.log(`[bioFetch] full page ok for ${clean}`); return { bio, error: null }; } catch (_) {}
      }
    }
  } catch (e) { console.error(`[bioFetch] full page failed for ${clean}:`, e.message); }

  return {
    bio: null,
    error: sessionId
      ? "Couldn't read this account's bio — Instagram may be blocking the server, or the username is wrong/private."
      : "Instagram isn't reachable from the server. Set INSTAGRAM_SESSION_ID to enable verification.",
  };
}

// ─── Main entry ───────────────────────────────────────────────────────────────
async function fetchViews(videoUrl, socialAccount = null) {
  const platform = detectPlatform(videoUrl);

  if (platform === "instagram") {
    const result = await fetchInstagramViews(videoUrl, socialAccount);
    return {
      platform,
      views: result.views,
      canAutoFetch: result.views !== null,
      error: result.error,
      tokenInvalid: !!result.tokenInvalid,
    };
  }

  return {
    platform,
    views: null,
    canAutoFetch: false,
    error: `${platform} views must be entered manually by an admin.`,
  };
}

module.exports = { fetchViews, detectPlatform, extractInstagramShortcode, normalizeVideoUrl, isValidVideoUrl, fetchInstagramMediaMap, testGraphToken, fetchInstagramBio, exchangeForLongLivedToken };
