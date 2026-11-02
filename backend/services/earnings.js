// Volume-based earnings calculator.
//
// Some campaigns opt into tiered pricing that can't be expressed as a simple
// per-clip formula, because a clip's CPM depends on how many clips the clipper
// submitted that DAY:
//   - daily_quota / low_cpm: on any IST calendar day, if the clipper's
//     qualifying clip count reaches daily_quota, ALL that day's clips earn the
//     campaign's default cpm; otherwise ALL that day's clips earn low_cpm.
//   - monthly_quota / monthly_bonus: if a clipper's qualifying clips in an IST
//     month reach monthly_quota, a flat monthly_bonus is added once for that
//     month.
// A "qualifying" clip is approved AND meets the campaign's min_views bar.
// When the tier fields are 0 the result is identical to the old flat formula.

const IST_OFFSET_MS = (5 * 60 + 30) * 60 * 1000; // +05:30

// Parse a SQLite UTC timestamp ("YYYY-MM-DD HH:MM:SS", no tz) and return IST
// day ("YYYY-MM-DD") and month ("YYYY-MM") keys.
function istKeys(ts) {
  if (!ts) return { day: "unknown", month: "unknown" };
  const s = String(ts);
  const iso = s.includes("T") ? s : s.replace(" ", "T") + (s.endsWith("Z") ? "" : "Z");
  const d = new Date(iso);
  if (isNaN(d)) return { day: "unknown", month: "unknown" };
  const ist = new Date(d.getTime() + IST_OFFSET_MS);
  const y = ist.getUTCFullYear();
  const m = String(ist.getUTCMonth() + 1).padStart(2, "0");
  const day = String(ist.getUTCDate()).padStart(2, "0");
  return { day: `${y}-${m}-${day}`, month: `${y}-${m}` };
}

function round2(n) {
  return Math.round((Number(n) || 0) * 100) / 100;
}

/**
 * @param {object} campaign  { cpm, flat_rate, payment_type, min_views,
 *                             daily_quota, low_cpm, monthly_quota, monthly_bonus }
 * @param {Array}  clips     [{ id, clipper_id, views, status, submitted_at }]
 * @returns {{ perClip: Object<id, number>, byClipper: Object<clipperId, {
 *   base:number, bonus:number, total:number, qualifying:number,
 *   monthsReached:string[] }> }}
 */
function computeCampaignEarnings(campaign, clips) {
  const cpm = Number(campaign.cpm || 0);
  const flatRate = Number(campaign.flat_rate || 0);
  const minViews = Number(campaign.min_views || 0);
  const isFlat = campaign.payment_type === "flat";
  const dailyQuota = Number(campaign.daily_quota || 0);
  const lowCpm = Number(campaign.low_cpm || 0);
  const monthlyQuota = Number(campaign.monthly_quota || 0);
  const monthlyBonus = Number(campaign.monthly_bonus || 0);

  // Keep only qualifying clips: approved AND (no min or views >= min).
  const qualifying = clips.filter((c) => {
    if (c.status !== "approved") return false;
    const v = Number(c.views || 0);
    return minViews === 0 || v >= minViews;
  });

  // Per clipper → per IST day count, and per IST month count.
  const dayCount = {};   // `${clipper}|${day}` -> count
  const monthCount = {}; // `${clipper}|${month}` -> count
  for (const c of qualifying) {
    const { day, month } = istKeys(c.submitted_at);
    dayCount[`${c.clipper_id}|${day}`] = (dayCount[`${c.clipper_id}|${day}`] || 0) + 1;
    monthCount[`${c.clipper_id}|${month}`] = (monthCount[`${c.clipper_id}|${month}`] || 0) + 1;
  }

  const perClip = {};
  const byClipper = {};

  for (const c of qualifying) {
    const clipperId = c.clipper_id;
    const views = Number(c.views || 0);
    const { day } = istKeys(c.submitted_at);

    let earn;
    if (isFlat) {
      // Flat = ₹ per video. With a daily quota, low_cpm is the low per-video
      // rate paid on days the clipper falls short of the quota. Tiered
      // campaigns still use the campaign's current tier rates (not locked
      // per clip) — only the plain, non-tiered rate below is rate-locked.
      if (dailyQuota > 0) {
        const reached = (dayCount[`${clipperId}|${day}`] || 0) >= dailyQuota;
        earn = reached ? flatRate : lowCpm;
      } else {
        // Rate lock: use the rate that was in effect when THIS clip was
        // submitted, not the campaign's current flat_rate — so raising the
        // rate later never changes what an already-submitted clip is worth.
        const rate = c.rate_flat_rate != null ? Number(c.rate_flat_rate) : flatRate;
        earn = rate;
      }
    } else if (dailyQuota > 0) {
      const reached = (dayCount[`${clipperId}|${day}`] || 0) >= dailyQuota;
      const rate = reached ? cpm : lowCpm;
      earn = (rate * views) / 1000;
    } else {
      // Rate lock — see the flat-rate branch above for why.
      const rate = c.rate_cpm != null ? Number(c.rate_cpm) : cpm;
      earn = (rate * views) / 1000;
    }
    earn = round2(earn);
    perClip[c.id] = earn;

    if (!byClipper[clipperId]) {
      byClipper[clipperId] = { base: 0, bonus: 0, total: 0, qualifying: 0, views: 0, monthsReached: [] };
    }
    byClipper[clipperId].base += earn;
    byClipper[clipperId].qualifying += 1;
    byClipper[clipperId].views += views;
  }

  // Monthly bonus: once per (clipper, month) that reaches the monthly quota.
  if (monthlyQuota > 0 && monthlyBonus > 0) {
    for (const key of Object.keys(monthCount)) {
      if (monthCount[key] >= monthlyQuota) {
        const [clipperId, month] = key.split("|");
        const rec = byClipper[clipperId];
        if (rec) {
          rec.bonus += monthlyBonus;
          rec.monthsReached.push(month);
        }
      }
    }
  }

  for (const id of Object.keys(byClipper)) {
    const r = byClipper[id];
    r.base = round2(r.base);
    r.bonus = round2(r.bonus);
    r.total = round2(r.base + r.bonus);
  }

  return { perClip, byClipper };
}

/**
 * Override the flat `earnings` field on a set of submission rows with the
 * correct TIERED per-clip earnings, for campaigns that use a daily-quota tier.
 * Rows must carry the campaign's tier fields (cpm, flat_rate, payment_type,
 * min_views, daily_quota, low_cpm, monthly_quota, monthly_bonus) plus
 * id, clipper_id, campaign_id, views, status, submitted_at.
 *
 * Non-tiered campaigns are left untouched (their flat SQL earnings are right).
 * Rows must include ALL of a clipper's clips for a campaign for the daily-quota
 * count to be correct — which the per-campaign and per-clipper list queries do.
 */
function applyTieredEarnings(rows) {
  const byCamp = {};
  for (const r of rows) (byCamp[r.campaign_id] = byCamp[r.campaign_id] || []).push(r);
  for (const cid of Object.keys(byCamp)) {
    const group = byCamp[cid];
    const c0 = group[0];
    if (!(Number(c0.daily_quota) > 0)) continue; // not tiered → keep flat SQL earnings
    const campaign = {
      cpm: c0.cpm, flat_rate: c0.flat_rate, payment_type: c0.payment_type, min_views: c0.min_views,
      daily_quota: c0.daily_quota, low_cpm: c0.low_cpm, monthly_quota: c0.monthly_quota, monthly_bonus: c0.monthly_bonus,
    };
    const { perClip } = computeCampaignEarnings(
      campaign,
      group.map((r) => ({ id: r.id, clipper_id: r.clipper_id, views: r.views, status: r.status, submitted_at: r.submitted_at }))
    );
    for (const r of group) {
      if (perClip[r.id] !== undefined) r.earnings = perClip[r.id];
      else if (r.status === "approved") r.earnings = 0; // approved but below min → 0
      // pending/rejected keep their flat projection
    }
  }
  return rows;
}

module.exports = { computeCampaignEarnings, applyTieredEarnings };
