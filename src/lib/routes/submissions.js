import { Hono } from "hono";
import { authMiddleware, requireStaff, requirePermission, effectiveOrgId } from "../middleware/auth.js";
// `X-View-As: clipper` is sent by the frontend whenever a staff user (also a
// clipper) is browsing their own clipper panel via "Switch to Clipper" — in
// that mode they must see exactly what a real clipper sees (their own data
// only), not everyone's. This only governs READ-scoping/visibility below;
// every write route is gated separately by requirePermission/adminOnly
// middleware, which this header cannot bypass.
const isStaff = (c) => {
  const user = c.get("user");
  return (user.role === "admin" || user.role === "moderator") && c.req.header("x-view-as") !== "clipper";
};
import { fetchViews, normalizeVideoUrl } from "../services/viewFetcher.js";
import { trackSubmission, runTracker } from "../services/viewTracker.js";
import { resyncIfSettled } from "../services/paymentSync.js";
import { applyTieredEarnings } from "../services/earnings.js";
import { buildPostAgeChecker } from "../services/postAge.js";
import { createNotification, notifyRole } from "../services/notify.js";
import { background } from "../background.js";

const router = new Hono();

// Resolve a submission's campaign id and, if that campaign was already settled
// (closed / tracking stopped), rebuild its payout so it follows this edit.
// Fire-and-forget — never blocks the admin's response (kept alive past the
// response via c.executionCtx.waitUntil, see background.js).
function resyncSubmissionCampaign(c, db, submissionId) {
  background(c, db.execute({ sql: "SELECT campaign_id FROM submissions WHERE id = ?", args: [submissionId] })
    .then((r) => (r.rows.length ? resyncIfSettled(db, Number(r.rows[0].campaign_id)) : null)));
}

// Loads a submission (joined with its campaign) and 404s if it doesn't exist
// or its campaign belongs to a different org than this request's effective
// org — so an admin/moderator can never read or mutate another organization's
// submission by guessing its id.
async function loadSubmissionInOrg(c, id) {
  const r = await c.get("db").execute({
    sql: "SELECT s.*, c.org_id as campaign_org_id FROM submissions s JOIN campaigns c ON c.id = s.campaign_id WHERE s.id = ?",
    args: [id],
  });
  if (!r.rows.length || Number(r.rows[0].campaign_org_id) !== effectiveOrgId(c)) {
    return null;
  }
  return r.rows[0];
}

// Per-campaign external submission queue stats
router.get("/queue-stats", authMiddleware, requireStaff, async (c) => {
  const result = await c.get("db").execute({
    sql: `
    SELECT s.campaign_id,
      COUNT(CASE WHEN s.status = 'approved' THEN 1 END) as approved,
      COUNT(CASE WHEN s.status = 'approved' AND s.ext_status = 'submitted' THEN 1 END) as submitted,
      COUNT(CASE WHEN s.status = 'approved' AND s.ext_status = 'not_submitted' THEN 1 END) as pending_ext,
      COUNT(CASE WHEN s.status = 'approved' AND s.ext_status = 'skipped' THEN 1 END) as skipped
    FROM submissions s JOIN campaigns c ON c.id = s.campaign_id
    WHERE c.org_id = ?
    GROUP BY s.campaign_id
  `,
    args: [effectiveOrgId(c)],
  });
  return c.json(result.rows);
});

// Admin stats
router.get("/admin/stats", authMiddleware, requireStaff, async (c) => {
  const db = c.get("db");
  const orgId = effectiveOrgId(c);
  // Run all four aggregates in parallel — each is a separate Turso round-trip,
  // so Promise.all turns ~4x sequential latency into ~1x.
  const [viewsRes, earningsRes, statusRes, topRes] = await Promise.all([
    db.execute({
      sql: "SELECT SUM(s.views) as total FROM submissions s JOIN campaigns c ON c.id = s.campaign_id WHERE s.status='approved' AND c.org_id = ?",
      args: [orgId],
    }),
    db.execute({
      sql: `
      SELECT SUM(CASE
        WHEN c.min_views > 0 AND s.views < c.min_views THEN 0
        WHEN c.payment_type='flat' THEN c.flat_rate ELSE c.cpm * s.views / 1000.0 END) as total
      FROM submissions s JOIN campaigns c ON s.campaign_id = c.id
      WHERE s.status='approved' AND c.org_id = ?`,
      args: [orgId],
    }),
    db.execute({
      sql: "SELECT s.status, COUNT(*) as count FROM submissions s JOIN campaigns c ON c.id = s.campaign_id WHERE c.org_id = ? GROUP BY s.status",
      args: [orgId],
    }),
    db.execute({
      sql: `
      SELECT u.name, u.email, SUM(s.views) as total_views,
        SUM(CASE
          WHEN c.min_views > 0 AND s.views < c.min_views THEN 0
          WHEN c.payment_type='flat' THEN c.flat_rate ELSE c.cpm * s.views / 1000.0 END) as total_earned,
        COUNT(s.id) as submission_count
      FROM submissions s
      JOIN users u ON s.clipper_id = u.id
      JOIN campaigns c ON s.campaign_id = c.id
      WHERE s.status = 'approved' AND c.org_id = ?
      GROUP BY s.clipper_id
      ORDER BY total_views DESC
      LIMIT 10`,
      args: [orgId],
    }),
  ]);
  return c.json({
    totalViews: Number(viewsRes.rows[0]?.total || 0),
    totalEarnings: Math.round(Number(earningsRes.rows[0]?.total || 0) * 100) / 100,
    statusCounts: statusRes.rows,
    topClippers: topRes.rows,
  });
});

// Check video URL - returns platform, views, canAutoFetch
router.post("/check-url", authMiddleware, async (c) => {
  const { video_url } = await c.req.json().catch(() => ({}));
  if (!video_url) return c.json({ error: "URL required" }, 400);
  try {
    const result = await fetchViews(video_url, null, c.env);
    return c.json(result);
  } catch (err) {
    return c.json({ error: "Could not check URL" }, 500);
  }
});

// List submissions
router.get("/", authMiddleware, async (c) => {
  const status = c.req.query("status");
  const campaign_id = c.req.query("campaign_id");
  const sort = c.req.query("sort");
  let sql = `
    SELECT s.id, s.video_url, s.title, s.views, s.status, s.admin_note, s.submitted_at, s.reviewed_at, s.posted_at,
      s.last_view_update, s.ext_status, s.payment_status, s.paid_at, s.clipper_id, s.campaign_id, s.social_account_id, s.clipper_seq,
      u.name as clipper_name, u.email as clipper_email,
      c.name as campaign_name, c.cpm, c.flat_rate, c.payment_type, c.min_views, c.status as campaign_status,
      c.created_at as campaign_created_at,
      c.daily_quota, c.low_cpm, c.monthly_quota, c.monthly_bonus,
      ROUND(CASE
        WHEN c.min_views > 0 AND s.views < c.min_views THEN 0
        WHEN c.payment_type='flat' THEN c.flat_rate ELSE c.cpm * s.views / 1000.0 END, 2) as earnings,
      sa.username as ig_account
    FROM submissions s
    JOIN users u ON s.clipper_id = u.id
    JOIN campaigns c ON s.campaign_id = c.id
    LEFT JOIN social_accounts sa ON sa.id = s.social_account_id
    WHERE c.org_id = ?`;
  const args = [effectiveOrgId(c)];
  if (!isStaff(c)) { sql += " AND s.clipper_id = ?"; args.push(c.get("user").id); }
  if (status) { sql += " AND s.status = ?"; args.push(status); }
  if (campaign_id) { sql += " AND s.campaign_id = ?"; args.push(campaign_id); }
  if (sort === "views_desc") sql += " ORDER BY s.views DESC";
  else if (sort === "earnings_desc") sql += " ORDER BY earnings DESC";
  else sql += " ORDER BY s.submitted_at DESC";
  const result = await c.get("db").execute({ sql, args });
  // Correct the flat earnings with the tiered per-clip rate for daily-quota campaigns.
  return c.json(applyTieredEarnings(result.rows));
});

// Get single submission
router.get("/:id", authMiddleware, async (c) => {
  const result = await c.get("db").execute({
    sql: `SELECT s.*, u.name as clipper_name, u.email as clipper_email,
      c.name as campaign_name, c.cpm, c.flat_rate, c.payment_type, c.min_views, c.org_id as campaign_org_id,
      ROUND(CASE
        WHEN c.min_views > 0 AND s.views < c.min_views THEN 0
        WHEN c.payment_type='flat' THEN c.flat_rate ELSE c.cpm * s.views / 1000.0 END, 2) as earnings
      FROM submissions s JOIN users u ON s.clipper_id = u.id JOIN campaigns c ON s.campaign_id = c.id
      WHERE s.id = ?`,
    args: [c.req.param("id")],
  });
  if (!result.rows.length) return c.json({ error: "Not found" }, 404);
  const sub = result.rows[0];
  if (Number(sub.campaign_org_id) !== effectiveOrgId(c)) return c.json({ error: "Not found" }, 404);
  if (!isStaff(c) && Number(sub.clipper_id) !== c.get("user").id)
    return c.json({ error: "Forbidden" }, 403);
  return c.json(sub);
});

// Per-campaign, per-clipper daily submission cap (IST calendar day). A
// campaign's max_per_day of 0 (unset) means NO limit. Excludes rejected clips.
async function dailyCap(db, clipperId, campaignId, campaign) {
  const cap = Number(campaign.max_per_day) > 0 ? Number(campaign.max_per_day) : null; // null = unlimited
  const r = await db.execute({
    sql: `SELECT COUNT(*) AS n FROM submissions
          WHERE clipper_id = ? AND campaign_id = ? AND status != 'rejected'
            AND date(submitted_at, '+5 hours', '+30 minutes') = date('now', '+5 hours', '+30 minutes')`,
    args: [clipperId, campaignId],
  });
  const used = Number(r.rows[0]?.n || 0);
  const remaining = cap === null ? Infinity : Math.max(0, cap - used);
  return { cap, used, remaining };
}

// Submit a clip
router.post("/", authMiddleware, async (c) => {
  const db = c.get("db");
  const user = c.get("user");
  const { campaign_id, video_url, title, social_account_id, posted_at } = await c.req.json().catch(() => ({}));
  if (!campaign_id || !video_url)
    return c.json({ error: "Campaign and video URL are required" }, 400);

  const cleanUrl = video_url.trim();

  // Check campaign exists, is active, and belongs to this clipper's own org
  // (a clipper can never see or submit to another organization's campaign).
  const campRes = await db.execute({
    sql: "SELECT * FROM campaigns WHERE id = ? AND status = 'active' AND org_id = ?",
    args: [campaign_id, user.org_id],
  });
  if (!campRes.rows.length)
    return c.json({ error: "Campaign not found or inactive" }, 404);

  // Block submission if campaign requires membership approval and clipper isn't approved
  if (["approval", "private"].includes(campRes.rows[0].join_type)) {
    const memberRes = await db.execute({
      sql: "SELECT status FROM campaign_members WHERE campaign_id = ? AND clipper_id = ?",
      args: [campaign_id, user.id],
    });
    if (!memberRes.rows.length || memberRes.rows[0].status !== "approved") {
      return c.json({ error: "You must be an approved member of this campaign to submit clips" }, 403);
    }
  }

  // Duplicate check — same VIDEO already submitted (to this campaign, or by
  // this clipper elsewhere), regardless of status (pending/approved/rejected).
  // Compared by normalized URL, not exact string, since two shares of the same
  // clip routinely carry different tracking query params (?igsh=..., ?utm_...)
  // that an exact match would miss entirely.
  const normalizedNew = normalizeVideoUrl(cleanUrl);
  const campaignSubs = await db.execute({ sql: "SELECT video_url FROM submissions WHERE campaign_id = ?", args: [campaign_id] });
  if (campaignSubs.rows.some((r) => normalizeVideoUrl(r.video_url) === normalizedNew))
    return c.json({ error: "This video has already been submitted for this campaign" }, 400);

  const clipperSubs = await db.execute({ sql: "SELECT video_url FROM submissions WHERE clipper_id = ?", args: [user.id] });
  if (clipperSubs.rows.some((r) => normalizeVideoUrl(r.video_url) === normalizedNew))
    return c.json({ error: "You have already submitted this video in another campaign" }, 400);

  // Must-verify-first: a clip can only be attributed to a verified account the
  // clipper owns (proves they actually control the account it was posted from).
  if (social_account_id) {
    const sa = await db.execute({
      sql: "SELECT user_id, verified, username FROM social_accounts WHERE id = ?",
      args: [social_account_id],
    });
    if (!sa.rows.length || Number(sa.rows[0].user_id) !== user.id)
      return c.json({ error: "Invalid account selected" }, 400);
    if (Number(sa.rows[0].verified) !== 1)
      return c.json({ error: `@${sa.rows[0].username} isn't verified yet. Verify it in Settings → Social Accounts before submitting from it.` }, 403);
  }

  // Freshness deadline: reject a clip posted too long ago (Instagram auto-checked,
  // other platforms use the clipper-entered date). No-op when the campaign has no
  // deadline, so ordinary campaigns pay zero overhead.
  let resolvedPostedAt = null;
  const ageChecker = await buildPostAgeChecker(db, campRes.rows[0], social_account_id || null);
  if (ageChecker) {
    const verdict = ageChecker.check(cleanUrl, posted_at || null);
    if (!verdict.ok) return c.json({ error: verdict.reason }, 400);
    resolvedPostedAt = verdict.postedAt;
  }

  // Per-campaign, per-clipper daily cap (0 = unlimited).
  const { cap, remaining } = await dailyCap(db, user.id, campaign_id, campRes.rows[0]);
  if (remaining <= 0) {
    return c.json({ error: `Daily limit reached — max ${cap} clip${cap !== 1 ? "s" : ""}/day for this campaign. Try again tomorrow.` }, 400);
  }

  // Direct-approval campaigns skip the review queue
  const initialStatus = campRes.rows[0].approval_type === "direct" ? "approved" : "pending";

  // This clipper's next submission number ("Clip #N") — stable forever, even
  // if an earlier clip of theirs is later deleted (MAX, not COUNT, so it never
  // reuses a number that already went out).
  const seqRes = await db.execute({ sql: "SELECT COALESCE(MAX(clipper_seq), 0) + 1 AS n FROM submissions WHERE clipper_id = ?", args: [user.id] });
  const clipperSeq = Number(seqRes.rows[0].n);

  const result = await db.execute({
    sql: "INSERT INTO submissions (clipper_id, campaign_id, video_url, title, views, status, social_account_id, posted_at, clipper_seq) VALUES (?, ?, ?, ?, 0, ?, ?, ?, ?)",
    args: [user.id, campaign_id, cleanUrl, title || "", initialStatus, social_account_id || null, resolvedPostedAt, clipperSeq],
  });

  const newId = Number(result.lastInsertRowid);

  // Fire-and-forget background view fetch.
  background(c, trackSubmission(db, c.env, newId));

  // Notify admins there's a new clip to review.
  await notifyRole(db, c.env, "admin", {
    type: "submission",
    title: "New submission",
    body: `${user.name || "A clipper"} submitted a clip to ${campRes.rows[0].name}`,
    link: "/admin/submissions",
  }, user.org_id).catch(() => {});

  return c.json({ id: newId, message: "Clip submitted! Views will be tracked automatically." });
});

// Bulk submit — accept many clip URLs at once. Submits every valid URL and
// reports which were skipped (duplicate / over the daily cap). No title.
router.post("/bulk", authMiddleware, async (c) => {
  const db = c.get("db");
  const user = c.get("user");
  const { campaign_id, video_urls, posted_dates } = await c.req.json().catch(() => ({}));
  if (!campaign_id || !Array.isArray(video_urls) || !video_urls.length)
    return c.json({ error: "Campaign and at least one video URL are required" }, 400);

  const campRes = await db.execute({ sql: "SELECT * FROM campaigns WHERE id = ? AND status = 'active' AND org_id = ?", args: [campaign_id, user.org_id] });
  if (!campRes.rows.length) return c.json({ error: "Campaign not found or inactive" }, 404);
  const campaign = campRes.rows[0];

  // Membership-approval gate (once).
  if (["approval", "private"].includes(campaign.join_type)) {
    const memberRes = await db.execute({ sql: "SELECT status FROM campaign_members WHERE campaign_id = ? AND clipper_id = ?", args: [campaign_id, user.id] });
    if (!memberRes.rows.length || memberRes.rows[0].status !== "approved")
      return c.json({ error: "You must be an approved member of this campaign to submit clips" }, 403);
  }

  const { cap, remaining } = await dailyCap(db, user.id, campaign_id, campaign);
  const initialStatus = campaign.approval_type === "direct" ? "approved" : "pending";

  // Freshness deadline checker (Instagram media map fetched once for the whole
  // batch). null when the campaign has no deadline. `posted_dates` maps a URL to
  // the clipper-entered post date, used for non-Instagram clips.
  const ageChecker = await buildPostAgeChecker(db, campaign, null);
  const manualDate = (url) => (posted_dates && typeof posted_dates === "object" ? posted_dates[url] : null) || null;

  // Duplicate detection by NORMALIZED url — two shares of the same clip
  // routinely carry different tracking query params, so an exact-string match
  // misses them. Prefetched once (not per-URL) for this campaign and this
  // clipper globally, then updated as we insert so two different-looking
  // decorations of the same video within one batch are also caught.
  const existingCampaignRes = await db.execute({ sql: "SELECT video_url FROM submissions WHERE campaign_id = ?", args: [campaign_id] });
  const existingClipperRes = await db.execute({ sql: "SELECT video_url FROM submissions WHERE clipper_id = ?", args: [user.id] });
  const campaignUrls = new Set(existingCampaignRes.rows.map((r) => normalizeVideoUrl(r.video_url)));
  const clipperUrls = new Set(existingClipperRes.rows.map((r) => normalizeVideoUrl(r.video_url)));

  const seen = new Set();
  const skipped = [];
  const insertedIds = [];
  let accepted = 0;

  // This clipper's next submission number — fetched once, then incremented
  // locally for each accepted clip in this batch (avoids a round-trip per clip).
  const seqRes = await db.execute({ sql: "SELECT COALESCE(MAX(clipper_seq), 0) AS n FROM submissions WHERE clipper_id = ?", args: [user.id] });
  let nextSeq = Number(seqRes.rows[0].n) + 1;

  for (const raw of video_urls) {
    const url = String(raw || "").trim();
    if (!url) continue;
    const normalized = normalizeVideoUrl(url);
    if (seen.has(normalized)) { skipped.push({ url, reason: "Duplicate in your list" }); continue; }
    seen.add(normalized);

    if (campaignUrls.has(normalized)) { skipped.push({ url, reason: "Already submitted to this campaign" }); continue; }
    if (clipperUrls.has(normalized)) { skipped.push({ url, reason: "Already submitted (another campaign)" }); continue; }

    // Freshness deadline — too-old clips are skipped regardless of the daily budget.
    let postedAt = null;
    if (ageChecker) {
      const verdict = ageChecker.check(url, manualDate(url));
      if (!verdict.ok) { skipped.push({ url, reason: verdict.reason }); continue; }
      postedAt = verdict.postedAt;
    }

    // Only genuinely-new URLs count against the daily budget.
    if (accepted >= remaining) { skipped.push({ url, reason: "Daily limit reached" }); continue; }

    const ins = await db.execute({
      sql: "INSERT INTO submissions (clipper_id, campaign_id, video_url, title, views, status, social_account_id, posted_at, clipper_seq) VALUES (?, ?, ?, '', 0, ?, NULL, ?, ?)",
      args: [user.id, campaign_id, url, initialStatus, postedAt, nextSeq],
    });
    nextSeq++;
    const id = Number(ins.lastInsertRowid);
    insertedIds.push(id);
    campaignUrls.add(normalized);
    clipperUrls.add(normalized);
    background(c, trackSubmission(db, c.env, id));
    accepted++;
  }

  if (insertedIds.length) {
    await notifyRole(db, c.env, "admin", {
      type: "submission",
      title: "New submissions",
      body: `${user.name || "A clipper"} submitted ${insertedIds.length} clip${insertedIds.length !== 1 ? "s" : ""} to ${campaign.name}`,
      link: "/admin/submissions",
    }, user.org_id).catch(() => {});
  }

  return c.json({
    submitted: insertedIds.length,
    skipped,
    cap,
    remaining_after: cap === null ? null : Math.max(0, remaining - accepted),
  });
});

// Admin: manually set views for a submission
router.patch("/:id/views", authMiddleware, requirePermission("submissions"), async (c) => {
  const db = c.get("db");
  const id = c.req.param("id");
  if (!(await loadSubmissionInOrg(c, id))) return c.json({ error: "Submission not found" }, 404);
  const body = await c.req.json().catch(() => ({}));
  const views = parseInt(body.views);
  if (isNaN(views) || views < 0) return c.json({ error: "Invalid views value" }, 400);

  await db.execute({
    sql: "UPDATE submissions SET views = ?, last_view_update = CURRENT_TIMESTAMP WHERE id = ?",
    args: [views, id],
  });

  // Auto-approve if campaign uses auto_min_views and threshold is now met
  await db.execute({
    sql: `UPDATE submissions SET status = 'approved', reviewed_at = CURRENT_TIMESTAMP,
            admin_note = 'Auto-approved: min views reached'
          WHERE id = ? AND status = 'pending'
            AND EXISTS (
              SELECT 1 FROM campaigns c WHERE c.id = campaign_id
              AND c.approval_type = 'auto_min_views' AND c.min_views > 0 AND ? >= c.min_views
            )`,
    args: [id, views],
  });

  // If this clip's campaign was already settled, keep its payout in sync.
  resyncSubmissionCampaign(c, db, id);

  return c.json({ message: "Views updated" });
});

// Admin: review (approve/reject)
router.patch("/:id/review", authMiddleware, requirePermission("submissions"), async (c) => {
  const db = c.get("db");
  const id = c.req.param("id");
  if (!(await loadSubmissionInOrg(c, id))) return c.json({ error: "Submission not found" }, 404);
  const { status, admin_note, views } = await c.req.json().catch(() => ({}));
  if (!["approved", "rejected", "pending"].includes(status))
    return c.json({ error: "Invalid status" }, 400);

  // If admin provides views during review, update them too
  if (views !== undefined) {
    await db.execute({
      sql: "UPDATE submissions SET status = ?, admin_note = ?, views = ?, reviewed_at = CURRENT_TIMESTAMP WHERE id = ?",
      args: [status, admin_note || null, parseInt(views), id],
    });
  } else {
    await db.execute({
      sql: "UPDATE submissions SET status = ?, admin_note = ?, reviewed_at = CURRENT_TIMESTAMP WHERE id = ?",
      args: [status, admin_note || null, id],
    });
  }

  // A re-review (approve/reject/un-approve) changes who is payable, so keep an
  // already-settled campaign's payout in sync.
  resyncSubmissionCampaign(c, db, id);

  // Notify the clipper of the review outcome (approved / rejected only).
  if (status === "approved" || status === "rejected") {
    try {
      const r = await db.execute({
        sql: `SELECT s.clipper_id, c.name AS campaign_name FROM submissions s
              JOIN campaigns c ON s.campaign_id = c.id WHERE s.id = ?`,
        args: [id],
      });
      if (r.rows.length) {
        const row = r.rows[0];
        await createNotification(db, c.env, row.clipper_id, {
          type: "review",
          title: status === "approved" ? "Clip approved ✅" : "Clip rejected",
          body: (admin_note && String(admin_note).trim())
            ? `${row.campaign_name}: ${admin_note}`
            : `Your clip for ${row.campaign_name} was ${status}`,
          link: "/dashboard/submissions",
        });
      }
    } catch (_) {}
  }

  return c.json({ message: `Submission ${status}` });
});

// Admin: manually trigger view refresh for all active submissions
router.post("/refresh-views", authMiddleware, requirePermission("submissions"), async (c) => {
  const result = await runTracker(c.get("db"), c.env);
  return c.json({ ok: true, checked: result.checked ?? 0, updated: result.updated ?? 0, note: result.note });
});

// Admin: check tracking config status
router.get("/tracking-status", authMiddleware, requireStaff, async (c) => {
  const igSession = !!c.env.INSTAGRAM_SESSION_ID;

  // Quick test if Instagram session actually works
  let igWorking = false;
  if (igSession) {
    try {
      const result = await fetchViews("https://www.instagram.com/reel/test_check/", null, c.env);
      igWorking = result.error !== "Set INSTAGRAM_SESSION_ID in the Cloudflare Pages env to enable auto-tracking";
    } catch { igWorking = false; }
  }

  return c.json({
    instagram: { configured: igSession, working: igWorking },
    interval: "4 hours",
  });
});

// Admin: update external submission status
router.patch("/:id/ext-status", authMiddleware, requirePermission("submissions"), async (c) => {
  const id = c.req.param("id");
  if (!(await loadSubmissionInOrg(c, id))) return c.json({ error: "Submission not found" }, 404);
  const { ext_status } = await c.req.json().catch(() => ({}));
  if (!["not_submitted", "submitted", "skipped"].includes(ext_status))
    return c.json({ error: "Invalid ext_status" }, 400);
  await c.get("db").execute({ sql: "UPDATE submissions SET ext_status = ? WHERE id = ?", args: [ext_status, id] });
  return c.json({ message: "Updated" });
});

// Admin: mark a submission as paid / unpaid
router.patch("/:id/payment-status", authMiddleware, requirePermission("submissions"), async (c) => {
  const id = c.req.param("id");
  if (!(await loadSubmissionInOrg(c, id))) return c.json({ error: "Submission not found" }, 404);
  const { payment_status } = await c.req.json().catch(() => ({}));
  if (!["unpaid", "paid"].includes(payment_status))
    return c.json({ error: "Invalid payment_status" }, 400);
  await c.get("db").execute({
    sql: "UPDATE submissions SET payment_status = ?, paid_at = ? WHERE id = ?",
    args: [payment_status, payment_status === "paid" ? new Date().toISOString() : null, id],
  });
  return c.json({ message: "Updated" });
});

router.delete("/:id", authMiddleware, requirePermission("submissions"), async (c) => {
  const db = c.get("db");
  const id = c.req.param("id");
  const sub = await loadSubmissionInOrg(c, id);
  if (!sub) return c.json({ error: "Submission not found" }, 404);
  await db.execute({ sql: "DELETE FROM submissions WHERE id = ?", args: [id] });
  background(c, resyncIfSettled(db, Number(sub.campaign_id)));
  return c.json({ message: "Submission deleted" });
});

export default router;
