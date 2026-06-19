const { db } = require("../db");

// Earning expression shared with the submissions list query: respects the
// min_views gate and flat-vs-cpm payment type. Kept in one place so the auto
// payment records always match what the admin sees on the Submissions page.
const EARNING_SQL = `CASE
  WHEN c.min_views > 0 AND s.views < c.min_views THEN 0
  WHEN c.payment_type='flat' THEN c.flat_rate
  ELSE c.cpm * s.views / 1000.0 END`;

/**
 * Rebuild the pending, auto-generated payment records for a single campaign
 * from its approved+unpaid clips. One record per (clipper, campaign).
 *
 * - Inserts a pending record the first time a clipper has a payable clip.
 * - Updates views/earning/clips/cpm while the record is still pending.
 * - Deletes a stale pending record if the clipper no longer has payable clips
 *   (e.g. their only approved clip was un-approved, rejected, or deleted).
 * - Never touches completed records — settled history stays frozen.
 */
async function syncCampaignAutoPayments(campaignId) {
  if (!campaignId) return;

  const campRes = await db.execute({
    sql: "SELECT id, name, cpm FROM campaigns WHERE id = ?",
    args: [campaignId],
  });
  if (!campRes.rows.length) return;
  const campaign = campRes.rows[0];

  // Aggregate payable (approved, unpaid, earning > 0) clips per clipper.
  const agg = await db.execute({
    sql: `SELECT s.clipper_id,
            SUM(s.views) AS views,
            COUNT(*) AS clips,
            ROUND(SUM(${EARNING_SQL}), 2) AS earning
          FROM submissions s
          JOIN campaigns c ON s.campaign_id = c.id
          WHERE s.campaign_id = ?
            AND s.status = 'approved'
            AND s.payment_status = 'unpaid'
            AND (${EARNING_SQL}) > 0
          GROUP BY s.clipper_id`,
    args: [campaignId],
  });

  const activeClipperIds = [];
  for (const row of agg.rows) {
    const clipperId = Number(row.clipper_id);
    activeClipperIds.push(clipperId);

    const existing = await db.execute({
      sql: `SELECT id FROM payment_records
            WHERE campaign_id = ? AND clipper_id = ? AND source = 'auto' AND status = 'pending'`,
      args: [campaignId, clipperId],
    });

    if (existing.rows.length) {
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
    }
  }

  // Drop pending auto records whose clipper no longer has payable clips here.
  if (activeClipperIds.length) {
    const placeholders = activeClipperIds.map(() => "?").join(",");
    await db.execute({
      sql: `DELETE FROM payment_records
            WHERE campaign_id = ? AND source = 'auto' AND status = 'pending'
              AND clipper_id NOT IN (${placeholders})`,
      args: [campaignId, ...activeClipperIds],
    });
  } else {
    await db.execute({
      sql: `DELETE FROM payment_records
            WHERE campaign_id = ? AND source = 'auto' AND status = 'pending'`,
      args: [campaignId],
    });
  }
}

/**
 * Re-sync every campaign that currently has pending auto records, plus all
 * active campaigns (so newly-payable clips appear). Called after a view-tracker
 * run so payout amounts follow view growth.
 */
async function syncAllActiveAutoPayments() {
  const res = await db.execute(`
    SELECT id FROM campaigns WHERE status = 'active'
    UNION
    SELECT DISTINCT campaign_id AS id FROM payment_records
      WHERE source = 'auto' AND status = 'pending' AND campaign_id IS NOT NULL
  `);
  for (const row of res.rows) {
    await syncCampaignAutoPayments(Number(row.id));
  }
}

module.exports = { syncCampaignAutoPayments, syncAllActiveAutoPayments };
