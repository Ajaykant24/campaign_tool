const { db } = require("../db");
const { computeCampaignEarnings } = require("./earnings");

/**
 * Settle a campaign's payouts into payment_records — one pending record per
 * clipper, built from their approved clips' (manually-entered) views.
 *
 * This is called deliberately when a campaign is CLOSED or its tracking is
 * STOPPED — i.e. when its view counts are final. It is NOT called on every
 * approval, so it never spams the Payments page mid-campaign.
 *
 * Idempotent & safe to re-run:
 *  - Inserts a pending record the first time a clipper has a payable clip.
 *  - Updates views/earning/clips while the record is still pending (so editing
 *    a clip's views after closing keeps the payout in sync).
 *  - Never touches a 'completed' record — once you've marked a payout paid, it
 *    stays frozen even if you re-close or re-settle.
 *  - Removes a stale pending record if the clipper no longer has payable clips.
 */
async function settleCampaignPayments(campaignId) {
  if (!campaignId) return { created: 0, updated: 0, removed: 0 };

  const campRes = await db.execute({
    sql: `SELECT id, name, cpm, flat_rate, payment_type, min_views,
            daily_quota, low_cpm, monthly_quota, monthly_bonus
          FROM campaigns WHERE id = ?`,
    args: [campaignId],
  });
  if (!campRes.rows.length) return { created: 0, updated: 0, removed: 0 };
  const campaign = campRes.rows[0];

  // Load this campaign's approved clips and compute effective earnings — which
  // honor the optional volume tiers (daily quota / low cpm) and monthly bonus.
  const clipsRes = await db.execute({
    sql: `SELECT id, clipper_id, views, status, submitted_at, rate_cpm, rate_flat_rate
          FROM submissions
          WHERE campaign_id = ? AND status = 'approved'`,
    args: [campaignId],
  });
  const { byClipper } = computeCampaignEarnings(campaign, clipsRes.rows);

  let created = 0;
  let updated = 0;
  let removed = 0;
  const payableClipperIds = [];

  for (const clipperIdStr of Object.keys(byClipper)) {
    const rec = byClipper[clipperIdStr];
    if (!(rec.total > 0)) continue; // nothing payable
    const clipperId = Number(clipperIdStr);
    payableClipperIds.push(clipperId);

    // Note in the record how much of the total is a volume bonus, if any.
    const note = rec.bonus > 0 ? `Includes ₹${rec.bonus.toFixed(2)} volume bonus` : "";

    // Any existing record for this clipper+campaign — from EITHER source. Match on
    // campaign_id, or on campaign_name for legacy manual records that were saved
    // without a campaign_id. This is what prevents a manual payment and an auto
    // payment coexisting as duplicates.
    const existingAll = await db.execute({
      sql: `SELECT id, status, source, campaign_id FROM payment_records
            WHERE clipper_id = ?
              AND (campaign_id = ? OR (campaign_id IS NULL AND campaign_name = ?))
            ORDER BY id DESC`,
      args: [clipperId, campaignId, campaign.name],
    });
    const manual = existingAll.rows.find((r) => r.source !== "auto");
    const auto = existingAll.rows.find((r) => r.source === "auto");

    // A manually-added payment already covers this campaign+clipper: never create
    // or overwrite it. Backfill its campaign_id (harmless, keeps future dedup
    // precise) and clear any stale PENDING auto duplicate so the books stay clean.
    // A completed auto record is money already paid — leave it frozen.
    if (manual) {
      if (manual.campaign_id == null) {
        await db.execute({ sql: "UPDATE payment_records SET campaign_id = ? WHERE id = ?", args: [campaignId, manual.id] });
      }
      // Clear every stale PENDING auto duplicate for this pair (a completed one is
      // money already paid — leave it frozen).
      for (const a of existingAll.rows.filter((r) => r.source === "auto" && r.status !== "completed")) {
        await db.execute({ sql: "DELETE FROM payment_records WHERE id = ?", args: [a.id] });
        removed++;
      }
      continue;
    }

    if (auto) {
      if (auto.status === "completed") continue; // already paid — leave frozen
      await db.execute({
        sql: `UPDATE payment_records
              SET views = ?, clips = ?, earning = ?, cpm = ?, campaign_name = ?, note = ?
              WHERE id = ?`,
        args: [
          Number(rec.views || 0),
          Number(rec.qualifying || 0),
          Number(rec.total || 0),
          Number(campaign.cpm || 0),
          campaign.name,
          note,
          auto.id,
        ],
      });
      updated++;
    } else {
      await db.execute({
        sql: `INSERT INTO payment_records
                (clipper_id, campaign_id, campaign_name, source, views, cpm, clips, earning, status, note)
              VALUES (?, ?, ?, 'auto', ?, ?, ?, ?, 'pending', ?)`,
        args: [
          clipperId,
          campaignId,
          campaign.name,
          Number(rec.views || 0),
          Number(campaign.cpm || 0),
          Number(rec.qualifying || 0),
          Number(rec.total || 0),
          note,
        ],
      });
      created++;
    }
  }

  // Drop pending auto records whose clipper no longer has payable clips here
  // (e.g. their only approved clip was un-approved, rejected, or deleted).
  if (payableClipperIds.length) {
    const placeholders = payableClipperIds.map(() => "?").join(",");
    const del = await db.execute({
      sql: `DELETE FROM payment_records
            WHERE campaign_id = ? AND source = 'auto' AND status = 'pending'
              AND clipper_id NOT IN (${placeholders})`,
      args: [campaignId, ...payableClipperIds],
    });
    removed = Number(del.rowsAffected || 0);
  } else {
    const del = await db.execute({
      sql: `DELETE FROM payment_records
            WHERE campaign_id = ? AND source = 'auto' AND status = 'pending'`,
      args: [campaignId],
    });
    removed = Number(del.rowsAffected || 0);
  }

  return { created, updated, removed };
}

/**
 * Has this campaign already been settled (does it have any auto records)?
 * Used to decide whether edits to clips should re-sync the payout. We only
 * re-sync campaigns that were already settled — we never create auto records
 * for a still-running campaign as a side effect of a clip edit.
 */
async function hasAutoPayments(campaignId) {
  if (!campaignId) return false;
  const r = await db.execute({
    sql: "SELECT 1 FROM payment_records WHERE campaign_id = ? AND source = 'auto' LIMIT 1",
    args: [campaignId],
  });
  return r.rows.length > 0;
}

/**
 * Re-sync a campaign's payout ONLY if it has already been settled. Safe to call
 * fire-and-forget after a clip's views/status/existence changes.
 */
async function resyncIfSettled(campaignId) {
  if (!campaignId) return;
  if (await hasAutoPayments(campaignId)) {
    await settleCampaignPayments(campaignId);
  }
}

module.exports = {
  settleCampaignPayments,
  hasAutoPayments,
  resyncIfSettled,
  // Back-compat alias for older call sites.
  syncCampaignAutoPayments: settleCampaignPayments,
};
