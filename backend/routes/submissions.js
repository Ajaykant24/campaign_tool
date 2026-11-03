const express = require("express");
const router = express.Router();
const { db } = require("../db");
const { authMiddleware, adminOnly, requireStaff, requirePermission, effectiveOrgId } = require("../middleware/auth");
// `X-View-As: clipper` is sent by the frontend whenever a staff user (also a
// clipper) is browsing their own clipper panel via "Switch to Clipper" — in
// that mode they must see exactly what a real clipper sees (their own data
// only), not everyone's. This only governs READ-scoping/visibility below;
// every write route is gated separately by requirePermission/adminOnly
// middleware, which this header cannot bypass.
const isStaff = (req) =>
  (req.user.role === "admin" || req.user.role === "moderator") &&
  req.headers["x-view-as"] !== "clipper";
const { fetchViews, normalizeVideoUrl, isValidVideoUrl } = require("../services/viewFetcher");
const { trackSubmission } = require("../services/viewTracker");
const { resyncIfSettled } = require("../services/paymentSync");
const { applyTieredEarnings } = require("../services/earnings");
const { buildPostAgeChecker } = require("../services/postAge");
const { createNotification, notifyRole } = require("../services/notify");

// Resolve a submission's campaign id and, if that campaign was already settled
// (closed / tracking stopped), rebuild its payout so it follows this edit.
// Fire-and-forget — never blocks the admin's response.
function resyncSubmissionCampaign(submissionId) {
  db.execute({ sql: "SELECT campaign_id FROM submissions WHERE id = ?", args: [submissionId] })
    .then((r) => (r.rows.length ? resyncIfSettled(Number(r.rows[0].campaign_id)) : null))
    .catch(() => {});
}

// Loads a submission (joined with its campaign) and 404s if it doesn't exist
// or its campaign belongs to a different org than this request's effective
// org — so an admin/moderator can never read or mutate another organization's
// submission by guessing its id.
async function loadSubmissionInOrg(req, res, id) {
  const r = await db.execute({
    sql: "SELECT s.*, c.org_id as campaign_org_id, c.payment_type as campaign_payment_type FROM submissions s JOIN campaigns c ON c.id = s.campaign_id WHERE s.id = ?",
    args: [id],
  });
  if (!r.rows.length || Number(r.rows[0].campaign_org_id) !== effectiveOrgId(req)) {
    res.status(404).json({ error: "Submission not found" });
    return null;
  }
  return r.rows[0];
}

// Per-campaign external submission queue stats
router.get("/queue-stats", authMiddleware, requireStaff, async (req, res) => {
  const result = await db.execute({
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
    args: [effectiveOrgId(req)],
  });
  res.json(result.rows);
});

// Admin stats
router.get("/admin/stats", authMiddleware, requireStaff, async (req, res) => {
  const orgId = effectiveOrgId(req);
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
        WHEN c.payment_type='flat' THEN COALESCE(s.rate_flat_rate, c.flat_rate) ELSE COALESCE(s.rate_cpm, c.cpm) * s.views / 1000.0 END) as total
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
          WHEN c.payment_type='flat' THEN COALESCE(s.rate_flat_rate, c.flat_rate) ELSE COALESCE(s.rate_cpm, c.cpm) * s.views / 1000.0 END) as total_earned,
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
  res.json({
    totalViews: Number(viewsRes.rows[0]?.total || 0),
    totalEarnings: Math.round(Number(earningsRes.rows[0]?.total || 0) * 100) / 100,
    statusCounts: statusRes.rows,
    topClippers: topRes.rows,
  });
});

// Check video URL - returns platform, views, canAutoFetch
router.post("/check-url", authMiddleware, async (req, res) => {
  const { video_url } = req.body;
  if (!video_url) return res.status(400).json({ error: "URL required" });
  try {
    const result = await fetchViews(video_url);
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: "Could not check URL" });
  }
});

// List submissions
router.get("/", authMiddleware, async (req, res) => {
  const { status, campaign_id, sort } = req.query;
  let sql = `
    SELECT s.id, s.video_url, s.title, s.views, s.status, s.admin_note, s.submitted_at, s.reviewed_at, s.posted_at,
      s.last_view_update, s.ext_status, s.payment_status, s.paid_at, s.clipper_id, s.campaign_id, s.social_account_id, s.clipper_seq,
      s.rate_cpm, s.rate_flat_rate,
      u.name as clipper_name, u.email as clipper_email,
      c.name as campaign_name, c.cpm, c.flat_rate, c.payment_type, c.min_views, c.status as campaign_status,
      c.created_at as campaign_created_at,
      c.daily_quota, c.low_cpm, c.monthly_quota, c.monthly_bonus,
      ROUND(CASE
        WHEN c.min_views > 0 AND s.views < c.min_views THEN 0
        WHEN c.payment_type='flat' THEN COALESCE(s.rate_flat_rate, c.flat_rate) ELSE COALESCE(s.rate_cpm, c.cpm) * s.views / 1000.0 END, 2) as earnings,
      sa.username as ig_account
    FROM submissions s
    JOIN users u ON s.clipper_id = u.id
    JOIN campaigns c ON s.campaign_id = c.id
    LEFT JOIN social_accounts sa ON sa.id = s.social_account_id
    WHERE c.org_id = ?`;
  const args = [effectiveOrgId(req)];
  if (!isStaff(req)) { sql += " AND s.clipper_id = ?"; args.push(req.user.id); }
  if (status) { sql += " AND s.status = ?"; args.push(status); }
  if (campaign_id) { sql += " AND s.campaign_id = ?"; args.push(campaign_id); }
  if (sort === "views_desc") sql += " ORDER BY s.views DESC";
  else if (sort === "earnings_desc") sql += " ORDER BY earnings DESC";
  else sql += " ORDER BY s.submitted_at DESC";
  const result = await db.execute({ sql, args });
  // Correct the flat earnings with the tiered per-clip rate for daily-quota campaigns.
  res.json(applyTieredEarnings(result.rows));
});

// Get single submission
router.get("/:id", authMiddleware, async (req, res) => {
  const result = await db.execute({
    sql: `SELECT s.*, u.name as clipper_name, u.email as clipper_email,
      c.name as campaign_name, c.cpm, c.flat_rate, c.payment_type, c.min_views, c.org_id as campaign_org_id,
      ROUND(CASE
        WHEN c.min_views > 0 AND s.views < c.min_views THEN 0
        WHEN c.payment_type='flat' THEN COALESCE(s.rate_flat_rate, c.flat_rate) ELSE COALESCE(s.rate_cpm, c.cpm) * s.views / 1000.0 END, 2) as earnings
      FROM submissions s JOIN users u ON s.clipper_id = u.id JOIN campaigns c ON s.campaign_id = c.id
      WHERE s.id = ?`,
    args: [req.params.id]
  });
  if (!result.rows.length) return res.status(404).json({ error: "Not found" });
  const sub = result.rows[0];
  if (Number(sub.campaign_org_id) !== effectiveOrgId(req)) return res.status(404).json({ error: "Not found" });
  if (!isStaff(req) && Number(sub.clipper_id) !== req.user.id)
    return res.status(403).json({ error: "Forbidden" });
  res.json(sub);
});

// Per-campaign, per-clipper daily submission cap (IST calendar day). A
// campaign's max_per_day of 0 (unset) means NO limit. Excludes rejected clips.
async function dailyCap(clipperId, campaignId, campaign) {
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
router.post("/", authMiddleware, async (req, res) => {
  const { campaign_id, video_url, title, social_account_id, posted_at } = req.body;
  if (!campaign_id || !video_url)
    return res.status(400).json({ error: "Campaign and video URL are required" });

  const cleanUrl = video_url.trim();
  if (!isValidVideoUrl(cleanUrl))
    return res.status(400).json({ error: "That doesn't look like a video link — paste the actual URL to your clip." });

  // Check campaign exists, is active, and belongs to this clipper's own org
  // (a clipper can never see or submit to another organization's campaign).
  const campRes = await db.execute({
    sql: "SELECT * FROM campaigns WHERE id = ? AND status = 'active' AND org_id = ?",
    args: [campaign_id, req.user.org_id]
  });
  if (!campRes.rows.length)
    return res.status(404).json({ error: "Campaign not found or inactive" });

  // Block submission if campaign requires membership approval and clipper isn't approved
  if (["approval", "private"].includes(campRes.rows[0].join_type)) {
    const memberRes = await db.execute({
      sql: "SELECT status FROM campaign_members WHERE campaign_id = ? AND clipper_id = ?",
      args: [campaign_id, req.user.id],
    });
    if (!memberRes.rows.length || memberRes.rows[0].status !== "approved") {
      return res.status(403).json({ error: "You must be an approved member of this campaign to submit clips" });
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
    return res.status(400).json({ error: "This video has already been submitted for this campaign" });

  const clipperSubs = await db.execute({ sql: "SELECT video_url FROM submissions WHERE clipper_id = ?", args: [req.user.id] });
  if (clipperSubs.rows.some((r) => normalizeVideoUrl(r.video_url) === normalizedNew))
    return res.status(400).json({ error: "You have already submitted this video in another campaign" });

  // Must-verify-first: a clip can only be attributed to a verified account the
  // clipper owns (proves they actually control the account it was posted from).
  if (social_account_id) {
    const sa = await db.execute({
      sql: "SELECT user_id, verified, username FROM social_accounts WHERE id = ?",
      args: [social_account_id],
    });
    if (!sa.rows.length || Number(sa.rows[0].user_id) !== req.user.id)
      return res.status(400).json({ error: "Invalid account selected" });
    if (Number(sa.rows[0].verified) !== 1)
      return res.status(403).json({ error: `@${sa.rows[0].username} isn't verified yet. Verify it in Settings → Social Accounts before submitting from it.` });
  }

  // Freshness deadline: reject a clip posted too long ago (Instagram auto-checked,
  // other platforms use the clipper-entered date). No-op when the campaign has no
  // deadline, so ordinary campaigns pay zero overhead.
  let resolvedPostedAt = null;
  const ageChecker = await buildPostAgeChecker(campRes.rows[0], social_account_id || null);
  if (ageChecker) {
    const verdict = ageChecker.check(cleanUrl, posted_at || null);
    if (!verdict.ok) return res.status(400).json({ error: verdict.reason });
    resolvedPostedAt = verdict.postedAt;
  }

  // Per-campaign, per-clipper daily cap (0 = unlimited).
  const { cap, remaining } = await dailyCap(req.user.id, campaign_id, campRes.rows[0]);
  if (remaining <= 0) {
    return res.status(400).json({ error: `Daily limit reached — max ${cap} clip${cap !== 1 ? "s" : ""}/day for this campaign. Try again tomorrow.` });
  }

  // Direct-approval campaigns skip the review queue
  const initialStatus = campRes.rows[0].approval_type === "direct" ? "approved" : "pending";

  // This clipper's next submission number ("Clip #N") — stable forever, even
  // if an earlier clip of theirs is later deleted (MAX, not COUNT, so it never
  // reuses a number that already went out).
  const seqRes = await db.execute({ sql: "SELECT COALESCE(MAX(clipper_seq), 0) + 1 AS n FROM submissions WHERE clipper_id = ?", args: [req.user.id] });
  const clipperSeq = Number(seqRes.rows[0].n);

  // Lock in the campaign's rate as of right now — if the admin raises the
  // CPM/flat rate later, this clip still earns at the rate that was in
  // effect when it was submitted, whatever happens to it after (approved,
  // rejected, left pending). Only clips submitted after a rate change get
  // the new rate.
  const result = await db.execute({
    sql: "INSERT INTO submissions (clipper_id, campaign_id, video_url, title, views, status, social_account_id, posted_at, clipper_seq, rate_cpm, rate_flat_rate) VALUES (?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?)",
    args: [req.user.id, campaign_id, cleanUrl, title || "", initialStatus, social_account_id || null, resolvedPostedAt, clipperSeq, campRes.rows[0].cpm, campRes.rows[0].flat_rate]
  });

  const newId = Number(result.lastInsertRowid);

  // Fire-and-forget background view fetch.
  trackSubmission(newId).catch(() => {});

  // Fire-and-forget — notifying every admin/moderator in the org isn't
  // something the clipper submitting the clip needs to wait on.
  notifyRole("admin", {
    type: "submission",
    title: "New submission",
    body: `${req.user.name || "A clipper"} submitted a clip to ${campRes.rows[0].name}`,
    link: "/admin/submissions",
  }, req.user.org_id).catch(() => {});

  res.json({ id: newId, message: "Clip submitted! Views will be tracked automatically." });
});

// Admin: add a submission on behalf of any clipper, for any campaign — e.g.
// backfilling a clip someone sent outside the app, or fixing a missed entry.
// It becomes a completely normal submission (earnings, tracking, the
// clipper's own My Submissions list) as if that clipper had posted it
// themselves. Deliberately skips the clipper-side guardrails that don't apply
// to an admin override: campaign must-be-active, membership approval, social-
// account verification, freshness deadline, and the daily cap. The duplicate-
// video check stays, so this can't quietly create a second row for a clip
// that's already in the system.
router.post("/admin-add", authMiddleware, requirePermission("submissions"), async (req, res) => {
  const { campaign_id, clipper_id, video_url, title, views, status, posted_at } = req.body;
  if (!campaign_id || !clipper_id || !video_url)
    return res.status(400).json({ error: "Campaign, clipper, and video URL are required" });
  if (status && !["pending", "approved"].includes(status))
    return res.status(400).json({ error: "Invalid status" });

  const orgId = effectiveOrgId(req);
  const cleanUrl = video_url.trim();

  const campRes = await db.execute({ sql: "SELECT * FROM campaigns WHERE id = ? AND org_id = ?", args: [campaign_id, orgId] });
  if (!campRes.rows.length) return res.status(404).json({ error: "Campaign not found" });

  const clipperRes = await db.execute({ sql: "SELECT id FROM users WHERE id = ? AND org_id = ? AND role = 'clipper'", args: [clipper_id, orgId] });
  if (!clipperRes.rows.length) return res.status(404).json({ error: "Clipper not found" });

  const normalizedNew = normalizeVideoUrl(cleanUrl);
  const campaignSubs = await db.execute({ sql: "SELECT video_url FROM submissions WHERE campaign_id = ?", args: [campaign_id] });
  if (campaignSubs.rows.some((r) => normalizeVideoUrl(r.video_url) === normalizedNew))
    return res.status(400).json({ error: "This video has already been submitted for this campaign" });

  const seqRes = await db.execute({ sql: "SELECT COALESCE(MAX(clipper_seq), 0) + 1 AS n FROM submissions WHERE clipper_id = ?", args: [clipper_id] });
  const clipperSeq = Number(seqRes.rows[0].n);

  const initialStatus = status || "pending";
  // Locks in the campaign's CURRENT rate, same as a clipper's own submission —
  // this is meant to look exactly like they submitted it themselves.
  const result = await db.execute({
    sql: `INSERT INTO submissions (clipper_id, campaign_id, video_url, title, views, status, posted_at, clipper_seq, reviewed_at, rate_cpm, rate_flat_rate)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    args: [
      clipper_id, campaign_id, cleanUrl, title || "",
      views !== undefined && views !== "" ? parseInt(views) : 0,
      initialStatus, posted_at || null, clipperSeq,
      initialStatus === "approved" ? new Date().toISOString() : null,
      campRes.rows[0].cpm, campRes.rows[0].flat_rate,
    ],
  });

  const newId = Number(result.lastInsertRowid);
  trackSubmission(newId).catch(() => {});

  res.json({ id: newId, message: "Submission added" });
});

// Bulk submit — accept many clip URLs at once. Submits every valid URL and
// reports which were skipped (duplicate / over the daily cap). No title.
router.post("/bulk", authMiddleware, async (req, res) => {
  const { campaign_id, video_urls, posted_dates } = req.body;
  if (!campaign_id || !Array.isArray(video_urls) || !video_urls.length)
    return res.status(400).json({ error: "Campaign and at least one video URL are required" });

  const campRes = await db.execute({ sql: "SELECT * FROM campaigns WHERE id = ? AND status = 'active' AND org_id = ?", args: [campaign_id, req.user.org_id] });
  if (!campRes.rows.length) return res.status(404).json({ error: "Campaign not found or inactive" });
  const campaign = campRes.rows[0];

  // Membership-approval gate (once).
  if (["approval", "private"].includes(campaign.join_type)) {
    const memberRes = await db.execute({ sql: "SELECT status FROM campaign_members WHERE campaign_id = ? AND clipper_id = ?", args: [campaign_id, req.user.id] });
    if (!memberRes.rows.length || memberRes.rows[0].status !== "approved")
      return res.status(403).json({ error: "You must be an approved member of this campaign to submit clips" });
  }

  const { cap, remaining } = await dailyCap(req.user.id, campaign_id, campaign);
  const initialStatus = campaign.approval_type === "direct" ? "approved" : "pending";

  // Freshness deadline checker (Instagram media map fetched once for the whole
  // batch). null when the campaign has no deadline. `posted_dates` maps a URL to
  // the clipper-entered post date, used for non-Instagram clips.
  const ageChecker = await buildPostAgeChecker(campaign, null);
  const manualDate = (url) => (posted_dates && typeof posted_dates === "object" ? posted_dates[url] : null) || null;

  // Duplicate detection by NORMALIZED url — two shares of the same clip
  // routinely carry different tracking query params, so an exact-string match
  // misses them. Prefetched once (not per-URL) for this campaign and this
  // clipper globally, then updated as we insert so two different-looking
  // decorations of the same video within one batch are also caught.
  const existingCampaignRes = await db.execute({ sql: "SELECT video_url FROM submissions WHERE campaign_id = ?", args: [campaign_id] });
  const existingClipperRes = await db.execute({ sql: "SELECT video_url FROM submissions WHERE clipper_id = ?", args: [req.user.id] });
  const campaignUrls = new Set(existingCampaignRes.rows.map((r) => normalizeVideoUrl(r.video_url)));
  const clipperUrls = new Set(existingClipperRes.rows.map((r) => normalizeVideoUrl(r.video_url)));

  const seen = new Set();
  const skipped = [];
  const insertedIds = [];
  let accepted = 0;

  // This clipper's next submission number — fetched once, then incremented
  // locally for each accepted clip in this batch (avoids a round-trip per clip).
  const seqRes = await db.execute({ sql: "SELECT COALESCE(MAX(clipper_seq), 0) AS n FROM submissions WHERE clipper_id = ?", args: [req.user.id] });
  let nextSeq = Number(seqRes.rows[0].n) + 1;

  for (const raw of video_urls) {
    const url = String(raw || "").trim();
    if (!url) continue;
    if (!isValidVideoUrl(url)) { skipped.push({ url, reason: "Not a valid video link" }); continue; }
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

    // Lock in the campaign's rate as of right now — see the identical note on
    // the single-clip submit route above.
    const ins = await db.execute({
      sql: "INSERT INTO submissions (clipper_id, campaign_id, video_url, title, views, status, social_account_id, posted_at, clipper_seq, rate_cpm, rate_flat_rate) VALUES (?, ?, ?, '', 0, ?, NULL, ?, ?, ?, ?)",
      args: [req.user.id, campaign_id, url, initialStatus, postedAt, nextSeq, campaign.cpm, campaign.flat_rate],
    });
    nextSeq++;
    const id = Number(ins.lastInsertRowid);
    insertedIds.push(id);
    campaignUrls.add(normalized);
    clipperUrls.add(normalized);
    trackSubmission(id).catch(() => {});
    accepted++;
  }

  if (insertedIds.length) {
    notifyRole("admin", {
      type: "submission",
      title: "New submissions",
      body: `${req.user.name || "A clipper"} submitted ${insertedIds.length} clip${insertedIds.length !== 1 ? "s" : ""} to ${campaign.name}`,
      link: "/admin/submissions",
    }, req.user.org_id).catch(() => {});
  }

  res.json({
    submitted: insertedIds.length,
    skipped,
    cap,
    remaining_after: cap === null ? null : Math.max(0, remaining - accepted),
  });
});

// Admin: manually set views for a submission
router.patch("/:id/views", authMiddleware, requirePermission("submissions"), async (req, res) => {
  if (!(await loadSubmissionInOrg(req, res, req.params.id))) return;
  const views = parseInt(req.body.views);
  if (isNaN(views) || views < 0) return res.status(400).json({ error: "Invalid views value" });

  await db.execute({
    sql: "UPDATE submissions SET views = ?, last_view_update = CURRENT_TIMESTAMP WHERE id = ?",
    args: [views, req.params.id],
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
    args: [req.params.id, views],
  });

  // Tell admins when this pending clip is close to (but hasn't reached) the
  // min-views bar — same "nearing" notification the background tracker
  // sends, now also covering a manual views edit. Fires once per clip.
  const nearRow = await db.execute({
    sql: `SELECT c.min_views, c.name AS campaign_name, c.org_id, u.name AS clipper_name
          FROM submissions s JOIN campaigns c ON s.campaign_id = c.id JOIN users u ON s.clipper_id = u.id
          WHERE s.id = ? AND s.status = 'pending' AND c.min_views > 0 AND s.near_min_notified = 0
            AND ? >= c.min_views * 0.8 AND ? < c.min_views`,
    args: [req.params.id, views, views],
  });
  if (nearRow.rows.length) {
    const row = nearRow.rows[0];
    notifyRole("admin", {
      type: "near_min_views",
      title: "Clip nearing min views",
      body: `${row.clipper_name}'s clip for ${row.campaign_name} is at ${views.toLocaleString()}/${row.min_views.toLocaleString()} views`,
      link: "/admin/submissions",
    }, row.org_id).catch(() => {});
    await db.execute({ sql: "UPDATE submissions SET near_min_notified = 1 WHERE id = ?", args: [req.params.id] });
  }

  // If this clip's campaign was already settled, keep its payout in sync.
  resyncSubmissionCampaign(req.params.id);

  res.json({ message: "Views updated" });
});

// Admin: override this one clip's rate — pays it more or less than the
// campaign's standard CPM/flat rate (a bonus clip, a special deal with one
// clipper, etc.) without touching the campaign's rate for everyone else.
// Writes straight into the same rate_cpm/rate_flat_rate column the automatic
// lock-at-submission-time uses — a "custom rate" isn't a separate concept,
// it's just changing what's locked in for this one clip. Which column
// depends on the campaign's payment_type, not on how the clip was submitted.
router.patch("/:id/rate", authMiddleware, requirePermission("submissions"), async (req, res) => {
  const sub = await loadSubmissionInOrg(req, res, req.params.id);
  if (!sub) return;
  // Always a concrete number, never NULL — NULL means "no locked rate yet,
  // follow the campaign's current rate", which is exactly the unlocked state
  // that let old clips drift when a campaign's rate changed. To "reset" a
  // clip back to the campaign's standard rate, the frontend fills this field
  // with that rate's current value and saves it as a real number instead.
  const rate = parseFloat(req.body.rate);
  if (isNaN(rate) || rate < 0) return res.status(400).json({ error: "Invalid rate" });

  const isFlat = sub.campaign_payment_type === "flat";
  await db.execute({
    sql: isFlat ? "UPDATE submissions SET rate_flat_rate = ? WHERE id = ?" : "UPDATE submissions SET rate_cpm = ? WHERE id = ?",
    args: [rate, req.params.id],
  });

  // A rate change affects earnings, so keep an already-settled campaign's
  // payout in sync, same as a views or status edit does.
  resyncSubmissionCampaign(req.params.id);

  res.json({ message: "Rate updated" });
});

// Admin: review (approve/reject)
router.patch("/:id/review", authMiddleware, requirePermission("submissions"), async (req, res) => {
  const sub = await loadSubmissionInOrg(req, res, req.params.id);
  if (!sub) return;
  const { status, admin_note, views, rate } = req.body;
  if (!["approved", "rejected", "pending"].includes(status))
    return res.status(400).json({ error: "Invalid status" });

  // If admin provides a VALID views number during review, update it too.
  // An empty/blank field arrives as null (JSON.stringify drops NaN to null),
  // and parseInt(null) is NaN — passing that straight to the DB as a bind
  // argument crashed the whole request ("Only finite numbers... can be
  // passed"), which is exactly what made approve/reject/pending fail
  // whenever the views field happened to be empty. Just skip the views
  // update in that case instead of crashing — the status change still goes
  // through.
  const parsedViews = parseInt(views);
  if (views !== undefined && views !== null && !isNaN(parsedViews)) {
    await db.execute({
      sql: "UPDATE submissions SET status = ?, admin_note = ?, views = ?, reviewed_at = CURRENT_TIMESTAMP WHERE id = ?",
      args: [status, admin_note || null, parsedViews, req.params.id]
    });
  } else {
    await db.execute({
      sql: "UPDATE submissions SET status = ?, admin_note = ?, reviewed_at = CURRENT_TIMESTAMP WHERE id = ?",
      args: [status, admin_note || null, req.params.id]
    });
  }

  // Same guarded pattern as views above — a valid custom rate (optional
  // per-clip override) saves alongside the status/views, a missing or
  // invalid one just leaves the clip's existing rate untouched.
  const parsedRate = parseFloat(rate);
  if (rate !== undefined && rate !== null && !isNaN(parsedRate) && parsedRate >= 0) {
    const isFlat = sub.campaign_payment_type === "flat";
    await db.execute({
      sql: isFlat ? "UPDATE submissions SET rate_flat_rate = ? WHERE id = ?" : "UPDATE submissions SET rate_cpm = ? WHERE id = ?",
      args: [parsedRate, req.params.id],
    });
  }

  // A re-review (approve/reject/un-approve) changes who is payable, so keep an
  // already-settled campaign's payout in sync.
  resyncSubmissionCampaign(req.params.id);

  // Notify the clipper of the review outcome (approved / rejected only).
  // Awaited so the push goes out before this serverless invocation freezes.
  if (status === "approved" || status === "rejected") {
    try {
      const r = await db.execute({
        sql: `SELECT s.clipper_id, c.name AS campaign_name FROM submissions s
              JOIN campaigns c ON s.campaign_id = c.id WHERE s.id = ?`,
        args: [req.params.id],
      });
      if (r.rows.length) {
        const row = r.rows[0];
        await createNotification(row.clipper_id, {
          type: status === "approved" ? "clip_approved" : "clip_rejected",
          title: status === "approved" ? "Clip approved ✅" : "Clip rejected",
          body: (admin_note && String(admin_note).trim())
            ? `${row.campaign_name}: ${admin_note}`
            : `Your clip for ${row.campaign_name} was ${status}`,
          link: "/dashboard/submissions",
        });
      }
    } catch (_) {}
  }

  res.json({ message: `Submission ${status}` });
});

// Admin: manually trigger view refresh for all active submissions
router.post("/refresh-views", authMiddleware, requirePermission("submissions"), async (req, res) => {
  const { runTracker } = require("../services/viewTracker");
  const result = await runTracker();
  res.json({ ok: true, checked: result.checked ?? 0, updated: result.updated ?? 0, note: result.note });
});

// Admin: check tracking config status
router.get("/tracking-status", authMiddleware, requireStaff, async (req, res) => {
  const igSession = !!process.env.INSTAGRAM_SESSION_ID;

  // Quick test if Instagram session actually works
  let igWorking = false;
  if (igSession) {
    try {
      const { fetchViews } = require("../services/viewFetcher");
      // Test with a known public reel
      const result = await fetchViews("https://www.instagram.com/reel/test_check/");
      igWorking = result.error !== "Set INSTAGRAM_SESSION_ID in .env to enable auto-tracking";
    } catch { igWorking = false; }
  }

  res.json({
    instagram: { configured: igSession, working: igWorking },
    interval: "4 hours",
  });
});

// Admin: update external submission status
router.patch("/:id/ext-status", authMiddleware, requirePermission("submissions"), async (req, res) => {
  if (!(await loadSubmissionInOrg(req, res, req.params.id))) return;
  const { ext_status } = req.body;
  if (!["not_submitted", "submitted", "skipped"].includes(ext_status))
    return res.status(400).json({ error: "Invalid ext_status" });
  await db.execute({ sql: "UPDATE submissions SET ext_status = ? WHERE id = ?", args: [ext_status, req.params.id] });
  res.json({ message: "Updated" });
});

// Admin: mark a submission as paid / unpaid
router.patch("/:id/payment-status", authMiddleware, requirePermission("submissions"), async (req, res) => {
  if (!(await loadSubmissionInOrg(req, res, req.params.id))) return;
  const { payment_status } = req.body;
  if (!["unpaid", "paid"].includes(payment_status))
    return res.status(400).json({ error: "Invalid payment_status" });
  await db.execute({
    sql: "UPDATE submissions SET payment_status = ?, paid_at = ? WHERE id = ?",
    args: [payment_status, payment_status === "paid" ? new Date().toISOString() : null, req.params.id],
  });
  res.json({ message: "Updated" });
});

router.delete("/:id", authMiddleware, requirePermission("submissions"), async (req, res) => {
  const sub = await loadSubmissionInOrg(req, res, req.params.id);
  if (!sub) return;
  await db.execute({ sql: "DELETE FROM submissions WHERE id = ?", args: [req.params.id] });
  resyncIfSettled(Number(sub.campaign_id)).catch(() => {});
  res.json({ message: "Submission deleted" });
});

module.exports = router;
