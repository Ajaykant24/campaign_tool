// Per-campaign clip "freshness deadline" (max_post_age_days).
//
// A campaign can require that submitted clips were POSTED on the platform within
// the last N days. The tricky part is knowing a clip's original post date:
//   - Instagram: auto-detected from the connected account's Graph API media
//     (the post `timestamp`) — tamper-proof. One media fetch per submit request
//     covers every Instagram clip in a bulk submission.
//   - Other platforms (TikTok / YouTube / X): the clipper enters the post date,
//     since no reliable API is wired up for them.
//
// Fail-open: when we genuinely can't determine a post date (no Graph token, an
// expired token, the clip isn't in the account's recent media, or the clipper
// gave no date), the clip is ALLOWED through rather than blocking submissions on
// a config problem. The admin still reviews clips and can see the stored date.

const { db } = require("../db");
const { detectPlatform, extractInstagramShortcode, fetchInstagramMediaMap } = require("./viewFetcher");

const DAY_MS = 24 * 60 * 60 * 1000;

// Find an Instagram Graph token to use for auto post-date detection: the account
// tied to this submission if given, else the sole token-bearing account (the
// common admin-controlled single-account setup, mirroring the view tracker).
async function resolveIgToken(socialAccountId) {
  if (socialAccountId) {
    const r = await db.execute({
      sql: "SELECT access_token, ig_user_id FROM social_accounts WHERE id = ? AND access_token != '' AND ig_user_id != ''",
      args: [socialAccountId],
    });
    if (r.rows.length) return r.rows[0];
  }
  const all = await db.execute("SELECT access_token, ig_user_id FROM social_accounts WHERE access_token != '' AND ig_user_id != ''");
  return all.rows.length === 1 ? all.rows[0] : null;
}

/**
 * Build a reusable post-age checker for one submit request. Returns null when the
 * campaign has no deadline (max_post_age_days <= 0) — callers then skip the check
 * entirely, so non-deadline campaigns pay zero overhead (no network calls).
 *
 * The returned object exposes `check(url, manualPostedAt)` →
 *   { ok:boolean, postedAt:string|null, reason:string|null }
 */
async function buildPostAgeChecker(campaign, socialAccountId = null) {
  const maxDays = Number(campaign.max_post_age_days) || 0;
  if (maxDays <= 0) return null;

  // Prefetch the Instagram post-date map once (best-effort). If there's no token
  // or it's invalid, igMap stays null and Instagram clips fall back to manual /
  // fail-open.
  let igMap = null;
  const igToken = await resolveIgToken(socialAccountId);
  if (igToken) {
    const res = await fetchInstagramMediaMap(igToken.access_token, igToken.ig_user_id);
    if (!res.tokenInvalid) igMap = res.map;
  }

  const nowMs = Date.now();

  return {
    maxDays,
    check(url, manualPostedAt) {
      const platform = detectPlatform(url);
      let postedAt = null;

      // Instagram → authoritative post date from the Graph media map.
      if (platform === "instagram" && igMap) {
        const sc = extractInstagramShortcode(url);
        if (sc && igMap[sc]) postedAt = igMap[sc];
      }
      // Fall back to a clipper-provided date (non-IG, or IG not found in media).
      if (!postedAt && manualPostedAt) postedAt = manualPostedAt;

      // Can't determine a date → fail-open (allow, no stored date).
      if (!postedAt) return { ok: true, postedAt: null, reason: null };

      const t = new Date(postedAt).getTime();
      if (isNaN(t)) return { ok: true, postedAt: null, reason: null };

      const ageDays = Math.floor((nowMs - t) / DAY_MS);
      if (ageDays > maxDays) {
        return {
          ok: false,
          postedAt,
          reason: `Posted ${ageDays} day${ageDays !== 1 ? "s" : ""} ago — this campaign only accepts clips posted within ${maxDays} day${maxDays !== 1 ? "s" : ""}`,
        };
      }
      return { ok: true, postedAt, reason: null };
    },
  };
}

module.exports = { buildPostAgeChecker };
