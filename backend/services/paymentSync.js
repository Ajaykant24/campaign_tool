const { db } = require("../db");

// Earning expression shared with the submissions list query: respects the
// min_views gate and flat-vs-cpm payment type. Kept in one place so the
// settlement records always match what the admin sees on the Submissions page.
const EARNING_SQL = `CASE
  WHEN c.min_views > 0 AND s.views < c.min_views THEN 0
  WHEN c.payment_type='flat' THEN c.flat_rate
  ELSE c.cpm * s.views / 1000.0 END`;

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
    sql: "SELECT id, name, cpm FROM campaigns WHERE id = ?",
    args: [campaignId],
  });
  if (!campRes.rows.length) return { created: 0, updated: 0, removed: 0 };
  const campaign = campRes.rows[0];

  // Aggregate payable (approved, earning > 0) clips per clipper.
  const agg = await db.execute({
    sql: `SELECT s.clipper_id,
            SUM(s.views) AS views,
            COUNT(*) AS clips,
            ROUND(SUM(${EARNING_SQL}), 2) AS earning
          FROM submissions s
          JOIN campaigns c ON s.campaign_id = c.id
          WHERE s.campaign_id = ?
            AND s.status = 'approved'
            AND (${EARNING_SQL}) > 0
          GROUP BY s.clipper_id`,
    args: [campaignId],
  });

  let created = 0;
  let updated = 0;
  let removed = 0;
  const payableClipperIds = [];

  for (const row of agg.rows) {
    const clipperId = Number(row.clipper_id);
    payableClipperIds.push(clipperId);

    // Any existing auto record for this clipper+campaign (pending OR completed)?
    const existing = await db.execute({
      sql: `SELECT id, status FROM payment_records
            WHERE campaign_id = ? AND clipper_id = ? AND source = 'auto'
            ORDER BY id DESC LIMIT 1`,
      args: [campaignId, clipperId],
    });

    if (existing.rows.length) {
      if (existing.rows[0].status === "completed") continue; // already paid — leave frozen
      await db.execute({
        sql: `UPDATE payment_records
              SET views = ?, clips = ?, earning = ?, cpm = ?, campaign_name = ?
              WHERE id = ?`,
        args: [
          Number(row.views || 0),
          Number(row.clips || 0),
          Number(row.earning || 0),
          Number(campaign.cpm || 0),
          campaign.name,
          existing.rows[0].id,
        ],
      });
      updated++;
    } else {
      await db.execute({
        sql: `INSERT INTO payment_records
                (clipper_id, campaign_id, campaign_name, source, views, cpm, clips, earning, status)
              VALUES (?, ?, ?, 'auto', ?, ?, ?, ?, 'pending')`,
        args: [
          clipperId,
          campaignId,
          campaign.name,
          Number(row.views || 0),
          Number(campaign.cpm || 0),
          Number(row.clips || 0),
          Number(row.earning || 0),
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
