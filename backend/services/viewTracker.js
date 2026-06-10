const { db } = require("../db");
const { fetchViews } = require("./viewFetcher");

const INTERVAL_MS = 4 * 60 * 60 * 1000; // 4 hours (like Dubble)
let trackerInterval = null;
let isRunning = false;

async function updateViewsForSubmission(sub) {
  try {
    const result = await fetchViews(sub.video_url);
    if (!result.canAutoFetch || result.views === null) return false; // can't auto-fetch (Instagram/TikTok)

    const newViews = result.views;
    if (newViews === sub.views) return false; // no change, skip DB write

    await db.execute({
      sql: "UPDATE submissions SET views = ?, last_view_update = CURRENT_TIMESTAMP WHERE id = ?",
      args: [newViews, sub.id],
    });
    console.log(`📊 [ViewTracker] Sub #${sub.id} (${sub.video_url.slice(0, 50)}): ${sub.views} → ${newViews} views`);
    return true;
  } catch (err) {
    console.error(`[ViewTracker] Error updating sub #${sub.id}:`, err.message);
    return false;
  }
}

async function runTracker() {
  if (isRunning) return { skipped: true, reason: "already running" };
  isRunning = true;
  console.log("🔄 [ViewTracker] Starting view refresh...");

  let checked = 0;
  let updated = 0;
  try {
    // Only get submissions for ACTIVE campaigns (paused/completed = skip)
    const result = await db.execute(`
      SELECT s.id, s.video_url, s.views
      FROM submissions s
      JOIN campaigns c ON s.campaign_id = c.id
      WHERE c.status = 'active'
        AND s.status != 'rejected'
      ORDER BY s.submitted_at DESC
    `);

    const subs = result.rows;
    checked = subs.length;
    console.log(`[ViewTracker] Found ${subs.length} submissions to check`);

    // Process in batches of 5 to avoid rate limits
    for (let i = 0; i < subs.length; i += 5) {
      const batch = subs.slice(i, i + 5);
      const results = await Promise.all(batch.map(updateViewsForSubmission));
      updated += results.filter(Boolean).length;
      if (i + 5 < subs.length) await sleep(1000); // 1s between batches
    }

    console.log(`✅ [ViewTracker] Refresh complete for ${subs.length} submissions`);

    // Auto-approve pending submissions that have hit the min_views threshold
    const autoApproveRes = await db.execute(`
      SELECT s.id
      FROM submissions s
      JOIN campaigns c ON s.campaign_id = c.id
      WHERE c.approval_type = 'auto_min_views'
        AND s.status = 'pending'
        AND c.min_views > 0
        AND s.views >= c.min_views
        AND c.status = 'active'
    `);
    for (const row of autoApproveRes.rows) {
      await db.execute({
        sql: "UPDATE submissions SET status = 'approved', reviewed_at = CURRENT_TIMESTAMP, admin_note = 'Auto-approved: min views reached' WHERE id = ?",
        args: [row.id],
      });
      console.log(`✅ [ViewTracker] Auto-approved submission #${row.id}`);
    }
  } catch (err) {
    console.error("[ViewTracker] Run failed:", err.message);
    return { skipped: false, checked, updated, error: err.message };
  } finally {
    isRunning = false;
  }
  return { skipped: false, checked, updated };
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function startTracker() {
  if (trackerInterval) return;
  console.log(`🕐 [ViewTracker] Started — refreshing views every 4 hours`);

  // Run immediately on start
  runTracker();

  // Then every 4 hours
  trackerInterval = setInterval(runTracker, INTERVAL_MS);
}

function stopTracker() {
  if (trackerInterval) {
    clearInterval(trackerInterval);
    trackerInterval = null;
    console.log("[ViewTracker] Stopped");
  }
}

// Manual trigger for a single submission (called after new submission)
async function trackSubmission(submissionId) {
  try {
    const r = await db.execute({
      sql: `SELECT s.id, s.video_url, s.views FROM submissions s
            JOIN campaigns c ON s.campaign_id = c.id
            WHERE s.id = ? AND c.status = 'active'`,
      args: [submissionId],
    });
    if (r.rows.length) {
      await updateViewsForSubmission(r.rows[0]);
    }
  } catch (err) {
    console.error("[ViewTracker] trackSubmission error:", err.message);
  }
}

module.exports = { startTracker, stopTracker, runTracker, trackSubmission };
