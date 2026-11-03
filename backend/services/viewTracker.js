const { db } = require("../db");
const { fetchViews } = require("./viewFetcher");

const INTERVAL_MS = 4 * 60 * 60 * 1000; // 4 hours (like Dubble)
let trackerInterval = null;
let isRunning = false;

async function updateViewsForSubmission(sub, socialAccount = null) {
  try {
    const result = await fetchViews(sub.video_url, socialAccount);
    if (result.tokenInvalid) return { changed: false, tokenInvalid: true };
    if (!result.canAutoFetch || result.views === null) return { changed: false }; // can't auto-fetch

    const newViews = result.views;
    if (newViews === sub.views) return { changed: false }; // no change, skip DB write

    await db.execute({
      sql: "UPDATE submissions SET views = ?, last_view_update = CURRENT_TIMESTAMP WHERE id = ?",
      args: [newViews, sub.id],
    });
    console.log(`📊 [ViewTracker] Sub #${sub.id} (${sub.video_url.slice(0, 50)}): ${sub.views} → ${newViews} views`);
    return { changed: true };
  } catch (err) {
    console.error(`[ViewTracker] Error updating sub #${sub.id}:`, err.message);
    return { changed: false };
  }
}

async function runTracker() {
  if (isRunning) return { skipped: true, reason: "already running" };
  isRunning = true;
  console.log("🔄 [ViewTracker] Starting view refresh...");

  let checked = 0;
  let updated = 0;
  let note = null;
  try {
    // Only get submissions for ACTIVE, tracking-enabled campaigns
    // (paused/completed campaigns, or ones with tracking turned off, are skipped
    // so their payouts freeze).
    const result = await db.execute(`
      SELECT s.id, s.video_url, s.views, s.social_account_id
      FROM submissions s
      JOIN campaigns c ON s.campaign_id = c.id
      WHERE c.status = 'active'
        AND c.tracking_enabled = 1
        AND s.status != 'rejected'
      ORDER BY s.submitted_at DESC
    `);

    const subs = result.rows;
    checked = subs.length;
    console.log(`[ViewTracker] Found ${subs.length} submissions to check`);

    // Load all social accounts with tokens for Graph API use
    const accountsRes = await db.execute("SELECT id, access_token, ig_user_id FROM social_accounts WHERE access_token != ''");
    const accountsById = Object.fromEntries(accountsRes.rows.map((a) => [a.id, a]));
    // When exactly one account holds a token, use it for clips the clipper didn't
    // tag to an account (common in the admin-controlled single-account setup).
    const soleAccount = accountsRes.rows.length === 1 ? accountsRes.rows[0] : null;

    // If there's no Graph API token AND no session cookie, every Instagram
    // fetch will be blocked — so skip the network work entirely instead of
    // burning the serverless time budget and timing out (the Sync "crash").
    const hasToken = accountsRes.rows.length > 0;
    const hasSession = !!process.env.INSTAGRAM_SESSION_ID;
    if (!hasToken && !hasSession) {
      console.log("⏭️ [ViewTracker] No Graph API token or INSTAGRAM_SESSION_ID — skipping auto-fetch.");
      return {
        skipped: false,
        checked,
        updated: 0,
        note: "Instagram auto-tracking isn't set up yet. Enter views manually, or add a Graph API token / INSTAGRAM_SESSION_ID to enable it.",
      };
    }

    // Hard time budget so a slow Instagram can never push us past the
    // serverless function limit (which showed up as the Sync Views crash).
    const deadline = Date.now() + 45000;

    const invalidTokenAccts = new Set(); // account ids whose token is expired/invalid
    let graphAttempts = 0;               // submissions we actually had a token for

    // Process in batches of 5 to avoid rate limits
    for (let i = 0; i < subs.length; i += 5) {
      if (Date.now() > deadline) {
        console.log(`⏱️ [ViewTracker] Time budget reached — processed ${i}/${subs.length}, stopping early`);
        break;
      }
      const batch = subs.slice(i, i + 5);
      const results = await Promise.all(batch.map(async (sub) => {
        let acct = sub.social_account_id ? accountsById[sub.social_account_id] : null;
        if (!acct && soleAccount) acct = soleAccount; // fallback for untagged clips
        if (acct) graphAttempts++;
        const r = await updateViewsForSubmission(sub, acct);
        if (r.tokenInvalid && acct) invalidTokenAccts.add(acct.id);
        return r;
      }));
      updated += results.filter((r) => r.changed).length;
      if (i + 5 < subs.length) await sleep(1000); // 1s between batches
    }

    console.log(`✅ [ViewTracker] Refresh complete — checked ${checked}, updated ${updated}`);

    // Surface why nothing updated instead of a silent "0 updated".
    if (invalidTokenAccts.size > 0) {
      note = `${invalidTokenAccts.size} account(s) have an expired or invalid Graph API token — reconnect them in Social Accounts.`;
      try {
        const { notifyRole } = require("./notify");
        await notifyRole("admin", {
          type: "tracking",
          title: "View tracking needs attention",
          body: note,
          link: "/settings/social",
        });
      } catch (_) {}
    } else if (graphAttempts === 0 && hasToken) {
      note = "No submissions are tagged to an account that has a Graph API token — pick the posting account when submitting a clip.";
    } else if (updated === 0 && checked > 0 && !hasToken) {
      note = "No Graph API token set on any account — add one in Social Accounts to enable auto-tracking.";
    }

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

    // Tell admins when a pending clip is CLOSE to the min-views bar but
    // hasn't reached it yet — worth knowing about before it either clears
    // the bar or stalls out, not just after. Fires once per clip
    // (near_min_notified), not on every tracker run while it sits in the
    // "near" zone.
    const nearRes = await db.execute(`
      SELECT s.id, s.views, c.min_views, c.name AS campaign_name, c.org_id, u.name AS clipper_name
      FROM submissions s
      JOIN campaigns c ON s.campaign_id = c.id
      JOIN users u ON s.clipper_id = u.id
      WHERE s.status = 'pending' AND c.status = 'active'
        AND c.min_views > 0 AND s.near_min_notified = 0
        AND s.views >= c.min_views * 0.8 AND s.views < c.min_views
    `);
    if (nearRes.rows.length) {
      const { notifyRole } = require("./notify");
      for (const row of nearRes.rows) {
        notifyRole("admin", {
          type: "near_min_views",
          title: "Clip nearing min views",
          body: `${row.clipper_name}'s clip for ${row.campaign_name} is at ${row.views.toLocaleString()}/${row.min_views.toLocaleString()} views`,
          link: "/admin/submissions",
        }, row.org_id).catch(() => {});
        await db.execute({ sql: "UPDATE submissions SET near_min_notified = 1 WHERE id = ?", args: [row.id] });
      }
    }
  } catch (err) {
    console.error("[ViewTracker] Run failed:", err.message);
    return { skipped: false, checked, updated, error: err.message };
  } finally {
    isRunning = false;
  }
  return { skipped: false, checked, updated, note };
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
      sql: `SELECT s.id, s.video_url, s.views, s.social_account_id,
              sa.access_token, sa.ig_user_id
            FROM submissions s
            LEFT JOIN social_accounts sa ON sa.id = s.social_account_id
            JOIN campaigns c ON s.campaign_id = c.id
            WHERE s.id = ? AND c.status = 'active'`,
      args: [submissionId],
    });
    if (r.rows.length) {
      const sub = r.rows[0];
      const acct = sub.social_account_id ? { access_token: sub.access_token, ig_user_id: sub.ig_user_id } : null;
      await updateViewsForSubmission(sub, acct);
    }
  } catch (err) {
    console.error("[ViewTracker] trackSubmission error:", err.message);
  }
}

module.exports = { startTracker, stopTracker, runTracker, trackSubmission };
