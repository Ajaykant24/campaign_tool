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
      // rate paid on days the clipper falls short of the quota.
      if (dailyQuota > 0) {
        const reached = (dayCount[`${clipperId}|${day}`] || 0) >= dailyQuota;
        earn = reached ? flatRate : lowCpm;
      } else {
        earn = flatRate;
      }
    } else if (dailyQuota > 0) {
      const reached = (dayCount[`${clipperId}|${day}`] || 0) >= dailyQuota;
      const rate = reached ? cpm : lowCpm;
      earn = (rate * views) / 1000;
    } else {
      earn = (cpm * views) / 1000;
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

module.exports = { computeCampaignEarnings };
