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
const { settleCampaignPayments } = require("../services/paymentSync");
const { computeCampaignEarnings, applyTieredEarnings } = require("../services/earnings");
const { createNotification, notifyRole } = require("../services/notify");

// Loads a campaign and 404s if it doesn't exist or belongs to a different org
// than this request's effective org — so nobody (including a cross-org admin
// guessing an id) can reach another organization's campaign through any of
// the nested /:id/... routes below. Returns null after already responding.
async function loadCampaignInOrg(req, res, id, columns = "*") {
  const r = await db.execute({ sql: `SELECT ${columns} FROM campaigns WHERE id = ?`, args: [id] });
  if (!r.rows.length || Number(r.rows[0].org_id) !== effectiveOrgId(req)) {
    res.status(404).json({ error: "Campaign not found" });
    return null;
  }
  return r.rows[0];
}

// Auto-close any active campaign whose deadline (created_at + duration_days) has
// passed, and settle its payouts — so a forgotten campaign can't keep paying out.
// Throttled to once per minute per warm instance — this was previously an extra
// DB round-trip on every single GET /campaigns (the most-loaded page in the app),
// which added up since campaigns rarely have anything to close.
let _lastExpiredCheck = 0;
async function closeExpiredCampaigns() {
  const now = Date.now();
  if (now - _lastExpiredCheck < 60_000) return;
  _lastExpiredCheck = now;
  try {
    const expired = await db.execute(`
      SELECT id FROM campaigns
      WHERE status = 'active' AND duration_days > 0 AND deleted_at IS NULL
        AND datetime(created_at, '+' || duration_days || ' days') <= datetime('now')
    `);
    for (const row of expired.rows) {
      await db.execute({ sql: "UPDATE campaigns SET status = 'closed' WHERE id = ?", args: [row.id] });
      try { await settleCampaignPayments(row.id); }
      catch (e) { console.error("auto-close settle error:", e.message); }
      console.log(`⏰ [campaigns] Auto-closed expired campaign #${row.id}`);
    }
  } catch (e) {
    console.error("closeExpiredCampaigns error:", e.message);
  }
}

router.get("/", authMiddleware, async (req, res) => {
  await closeExpiredCampaigns();
  const isAdmin = isStaff(req);
  const orgId = effectiveOrgId(req);
  // ?status=active | inactive narrows the JOIN+GROUP BY below to just that
  // subset of campaigns — the frontend loads active campaigns first (cheap:
  // few campaigns, few submissions to aggregate) so that's what shows
  // instantly, then fetches the rest (every closed/paused campaign ever,
  // aggregated across the whole historical submissions table) separately in
  // the background without blocking the first paint on it.
  let statusSql = "";
  if (req.query.status === "active") statusSql = " AND c.status = 'active'";
  else if (req.query.status === "inactive") statusSql = " AND c.status != 'active'";
  // ?images=0 drops the base64 cover_image from every row. The frontend's
  // useAutoRefresh backstop (3-minute interval + refetch on every tab
  // focus/visibility change) was re-downloading every campaign's full cover
  // image on every single tick, for every logged-in admin and clipper — the
  // dominant driver of this app's Vercel "Fast Origin Transfer" cost. Once a
  // session already has the images (first load), there's never a reason to
  // re-transfer bytes that haven't changed just to refresh the view/earnings
  // counters — the frontend keeps the image it already has and only asks for
  // the rest.
  const includeImages = req.query.images !== "0";
  // Note: this list intentionally leaves out logo_image, content_notes, screen_text,
  // tags, captions, drive_link, audio_link and video_guidelines — those are only
  // rendered on the single-campaign detail/edit views (GET /:id, which selects c.*),
  // and including them here was inflating every campaign-list load (base64 images +
  // long text on every row) for no visible benefit.
  const result = await db.execute({
    sql: `
      SELECT c.id, c.name, c.description, c.cpm, c.flat_rate, c.payment_type,
        c.max_payout, c.min_views, ${includeImages ? "c.cover_image" : "'' as cover_image"}, c.status, c.created_at,
        c.approval_type, c.join_type, c.tracking_enabled,
        c.daily_quota, c.low_cpm, c.monthly_quota, c.monthly_bonus,
        c.duration_days, c.max_per_day, c.max_post_age_days,
        COUNT(s.id) as total_submissions,
        SUM(CASE WHEN s.status='approved' THEN 1 ELSE 0 END) as approved_count,
        SUM(CASE WHEN s.status='approved' THEN s.views ELSE 0 END) as total_views,
        SUM(CASE WHEN s.status='approved' THEN
          CASE WHEN c.min_views > 0 AND s.views < c.min_views THEN 0
          WHEN c.payment_type='flat' THEN COALESCE(s.rate_flat_rate, c.flat_rate)
          ELSE COALESCE(s.rate_cpm, c.cpm) * s.views / 1000.0 END
        ELSE 0 END) as total_earned,
        COUNT(DISTINCT s.clipper_id) as total_clippers,
        (SELECT cm.status FROM campaign_members cm
          WHERE cm.campaign_id = c.id AND cm.clipper_id = ?) as my_membership
      FROM campaigns c
      LEFT JOIN submissions s ON c.id = s.campaign_id
      WHERE c.org_id = ? AND c.deleted_at IS NULL${statusSql}
      GROUP BY c.id
      ORDER BY c.created_at DESC`,
    args: [req.user.id, orgId],
  });
  // Private (invite-only) campaigns are hidden from clippers who aren't approved members.
  const rows = isAdmin
    ? result.rows
    : result.rows.filter((r) => r.join_type !== "private" || r.my_membership === "approved");

  // "Paid" badge: a campaign is fully_paid once every clipper with an approved
  // submission on it has a payment_records row — added counts, whether it's
  // auto-settled, manually added, still pending, or already marked completed.
  // (Requiring 'completed' here used to mean a manually-added payment sitting
  // at its normal starting "pending" status never earned the badge.) One
  // batched query across all of THIS org's campaigns (not N+1) finds who's
  // still owed.
  if (rows.length) {
    const pending = await db.execute({
      sql: `
      SELECT s.campaign_id, s.clipper_id, u.name as clipper_name
      FROM submissions s
      JOIN users u ON u.id = s.clipper_id
      JOIN campaigns c2 ON c2.id = s.campaign_id
      WHERE s.status = 'approved' AND c2.org_id = ?
        AND NOT EXISTS (
          SELECT 1 FROM payment_records p
          WHERE p.campaign_id = s.campaign_id AND p.clipper_id = s.clipper_id
        )
      GROUP BY s.campaign_id, s.clipper_id
    `,
      args: [orgId],
    });
    const pendingByCampaign = new Map();
    for (const p of pending.rows) {
      if (!pendingByCampaign.has(p.campaign_id)) pendingByCampaign.set(p.campaign_id, []);
      pendingByCampaign.get(p.campaign_id).push({ id: p.clipper_id, name: p.clipper_name });
    }
    for (const r of rows) {
      const stillOwed = pendingByCampaign.get(r.id) || [];
      r.fully_paid = Number(r.total_clippers) > 0 && stillOwed.length === 0;
      if (isAdmin) r.pending_clippers = stillOwed;
    }
  }

  res.json(rows);
});

// Minimal {id, name, status} for every campaign in this org — no joins, no
// aggregation. For UI that only needs a campaign picker (payment filters/
// forms, report downloads) without paying for the heavy GROUP BY + submission
// JOIN that GET / runs — that query was being re-run by pages that never
// show any of its stats, which is most of why Payments was slow to load.
router.get("/list", authMiddleware, async (req, res) => {
  const result = await db.execute({ sql: "SELECT id, name, status FROM campaigns WHERE org_id = ? AND deleted_at IS NULL ORDER BY name", args: [effectiveOrgId(req)] });
  res.json(result.rows);
});

// Trashed (soft-deleted) campaigns for this org — admin/moderator only, so
// the Trash panel has something to restore from. No stats aggregate needed
// here (a deleted campaign's numbers aren't the point of this view).
router.get("/trash", authMiddleware, requireStaff, async (req, res) => {
  const result = await db.execute({
    sql: `SELECT id, name, description, status, payment_type, cpm, flat_rate, cover_image, created_at, deleted_at
          FROM campaigns WHERE org_id = ? AND deleted_at IS NOT NULL ORDER BY deleted_at DESC`,
    args: [effectiveOrgId(req)],
  });
  res.json(result.rows);
});

// Single campaign with aggregated stats + this user's membership.
// Lets the detail page fetch one campaign instead of the entire list.
router.get("/:id", authMiddleware, async (req, res) => {
  const result = await db.execute({
    sql: `
      SELECT c.*,
        COUNT(s.id) as total_submissions,
        SUM(CASE WHEN s.status='approved' THEN 1 ELSE 0 END) as approved_count,
        SUM(CASE WHEN s.status='approved' THEN s.views ELSE 0 END) as total_views,
        SUM(CASE WHEN s.status='approved' THEN
          CASE WHEN c.min_views > 0 AND s.views < c.min_views THEN 0
          WHEN c.payment_type='flat' THEN COALESCE(s.rate_flat_rate, c.flat_rate)
          ELSE COALESCE(s.rate_cpm, c.cpm) * s.views / 1000.0 END
        ELSE 0 END) as total_earned,
        COUNT(DISTINCT s.clipper_id) as total_clippers,
        (SELECT cm.status FROM campaign_members cm
          WHERE cm.campaign_id = c.id AND cm.clipper_id = ?) as my_membership
      FROM campaigns c
      LEFT JOIN submissions s ON c.id = s.campaign_id
      WHERE c.id = ? AND c.org_id = ? AND c.deleted_at IS NULL
      GROUP BY c.id`,
    args: [req.user.id, req.params.id, effectiveOrgId(req)],
  });
  if (!result.rows.length) return res.status(404).json({ error: "Campaign not found" });
  const camp = result.rows[0];
  // A private campaign is invisible to any clipper who isn't an approved member.
  if (!isStaff(req) && camp.join_type === "private" && camp.my_membership !== "approved") {
    return res.status(404).json({ error: "Campaign not found" });
  }
  // ?images=0 drops the base64 cover_image/logo_image — this is the page a
  // clipper opens to view a campaign and submit a clip, so it's visited far
  // more often than the admin list ever is. The frontend fetches images once
  // per campaign per device (cached in localStorage) and asks for the
  // trimmed response on every subsequent visit, the same technique already
  // used on GET /campaigns (list).
  if (req.query.images === "0") {
    camp.cover_image = "";
    camp.logo_image = "";
  }
  res.json(camp);
});

// Submissions for one campaign (clippers see their own, admins see all).
// Lets the detail page avoid downloading the entire submissions table.
router.get("/:id/submissions", authMiddleware, async (req, res) => {
  const camp = await loadCampaignInOrg(req, res, req.params.id, "org_id");
  if (!camp) return;
  let sql = `
    SELECT s.id, s.video_url, s.title, s.views, s.status, s.admin_note, s.submitted_at, s.reviewed_at, s.posted_at,
      s.last_view_update, s.ext_status, s.payment_status, s.paid_at, s.clipper_id, s.campaign_id, s.social_account_id, s.clipper_seq,
      u.name as clipper_name, u.email as clipper_email,
      c.name as campaign_name, c.cpm, c.flat_rate, c.payment_type, c.min_views, c.status as campaign_status,
      c.daily_quota, c.low_cpm, c.monthly_quota, c.monthly_bonus,
      ROUND(CASE
        WHEN c.min_views > 0 AND s.views < c.min_views THEN 0
        WHEN c.payment_type='flat' THEN COALESCE(s.rate_flat_rate, c.flat_rate) ELSE COALESCE(s.rate_cpm, c.cpm) * s.views / 1000.0 END, 2) as earnings,
      sa.username as ig_account
    FROM submissions s
    JOIN users u ON s.clipper_id = u.id
    JOIN campaigns c ON s.campaign_id = c.id
    LEFT JOIN social_accounts sa ON sa.id = s.social_account_id
    WHERE s.campaign_id = ?`;
  const args = [req.params.id];
  if (!isStaff(req)) { sql += " AND s.clipper_id = ?"; args.push(req.user.id); }
  sql += " ORDER BY s.submitted_at DESC";
  const result = await db.execute({ sql, args });
  // Override flat earnings with the correct tiered per-clip rate (daily quota / low CPM).
  res.json(applyTieredEarnings(result.rows));
});

router.post("/", authMiddleware, requirePermission("campaigns"), async (req, res) => {
  const { name, description, cpm, flat_rate, payment_type, max_payout, min_views, cover_image, status, approval_type, join_type, drive_link, audio_link, logo_image, content_notes, screen_text, tags, captions, video_guidelines, daily_quota, low_cpm, monthly_quota, monthly_bonus, duration_days, max_per_day, max_post_age_days } = req.body;
  if (!name) return res.status(400).json({ error: "Campaign name required" });
  if (payment_type === "flat" && !flat_rate) return res.status(400).json({ error: "Flat rate required" });
  if (payment_type !== "flat" && !cpm) return res.status(400).json({ error: "CPM rate required" });

  const orgId = effectiveOrgId(req);
  // Fire-and-forget: notifying every clipper in the org fans out to several
  // DB queries (plus a push send) PER clipper. Awaiting that here meant
  // creating a campaign in an org with a large roster could take several
  // seconds — or appear to fail outright — waiting on notifications nobody
  // was blocked on. The campaign itself is already committed by the time
  // this runs; a slow/dropped notification just means a clipper finds out
  // from the campaign list instead of a push, which is a fine trade.
  const insertNotify = (id) => {
    if ((status || "active") === "active") {
      notifyRole("clipper", {
        type: "campaign",
        title: "New campaign posted",
        body: name,
        link: `/dashboard/campaign/${id}`,
      }, orgId).catch(() => {});
    }
  };

  const result = await db.execute({
    sql: `INSERT INTO campaigns (name, description, cpm, flat_rate, payment_type, max_payout, min_views, cover_image, status, approval_type, join_type, drive_link, audio_link, logo_image, content_notes, screen_text, tags, captions, video_guidelines, daily_quota, low_cpm, monthly_quota, monthly_bonus, duration_days, max_per_day, max_post_age_days, created_by, org_id)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    args: [
      name,
      description || "",
      parseFloat(cpm || 0),
      parseFloat(flat_rate || 0),
      payment_type || "cpm",
      parseFloat(max_payout || 0),
      parseInt(min_views || 0),
      cover_image || "",
      status || "active",
      approval_type || "manual",
      join_type || "open",
      drive_link || "",
      audio_link || "",
      logo_image || "",
      content_notes || "",
      screen_text || "",
      tags || "",
      captions || "",
      video_guidelines || "",
      parseInt(daily_quota || 0),
      parseFloat(low_cpm || 0),
      parseInt(monthly_quota || 0),
      parseFloat(monthly_bonus || 0),
      parseInt(duration_days || 0),
      parseInt(max_per_day || 0),
      parseInt(max_post_age_days || 0),
      req.user.id,
      orgId,
    ],
  });
  const newCampaignId = Number(result.lastInsertRowid);
  // Private campaign: seed the selected clippers as approved members.
  if (join_type === "private" && Array.isArray(req.body.member_ids)) {
    for (const cid of req.body.member_ids) {
      try {
        await db.execute({
          sql: `INSERT INTO campaign_members (campaign_id, clipper_id, status, reviewed_at)
                VALUES (?, ?, 'approved', CURRENT_TIMESTAMP)
                ON CONFLICT(campaign_id, clipper_id) DO UPDATE SET status='approved', reviewed_at=CURRENT_TIMESTAMP`,
          args: [newCampaignId, parseInt(cid)],
        });
      } catch (_) {}
    }
  }
  insertNotify(newCampaignId);
  res.json({ id: newCampaignId, message: "Campaign created" });
});

router.patch("/:id", authMiddleware, requirePermission("campaigns"), async (req, res) => {
  if (!(await loadCampaignInOrg(req, res, req.params.id, "org_id"))) return;
  const { name, description, cpm, flat_rate, payment_type, max_payout, min_views, cover_image, status, approval_type, join_type, drive_link, audio_link, logo_image, content_notes, screen_text, tags, captions, video_guidelines, daily_quota, low_cpm, monthly_quota, monthly_bonus, duration_days, max_per_day, max_post_age_days } = req.body;

  const num = (v) => (v !== undefined && v !== "" && v !== null ? parseFloat(v) : null);
  const int = (v) => (v !== undefined && v !== "" && v !== null ? parseInt(v) : null);

  try {
    await db.execute({
      sql: `UPDATE campaigns SET
        name=COALESCE(?,name), description=COALESCE(?,description),
        cpm=COALESCE(?,cpm), flat_rate=COALESCE(?,flat_rate),
        payment_type=COALESCE(?,payment_type),
        max_payout=COALESCE(?,max_payout), min_views=COALESCE(?,min_views),
        cover_image=COALESCE(?,cover_image), status=COALESCE(?,status),
        approval_type=COALESCE(?,approval_type),
        join_type=COALESCE(?,join_type),
        drive_link=COALESCE(?,drive_link), audio_link=COALESCE(?,audio_link),
        logo_image=COALESCE(?,logo_image), content_notes=COALESCE(?,content_notes),
        screen_text=COALESCE(?,screen_text),
        tags=COALESCE(?,tags), captions=COALESCE(?,captions),
        video_guidelines=COALESCE(?,video_guidelines),
        daily_quota=COALESCE(?,daily_quota), low_cpm=COALESCE(?,low_cpm),
        monthly_quota=COALESCE(?,monthly_quota), monthly_bonus=COALESCE(?,monthly_bonus),
        duration_days=COALESCE(?,duration_days), max_per_day=COALESCE(?,max_per_day),
        max_post_age_days=COALESCE(?,max_post_age_days)
        WHERE id=?`,
      args: [
        name || null, description || null,
        num(cpm), num(flat_rate),
        payment_type || null,
        num(max_payout), int(min_views),
        cover_image !== undefined ? cover_image : null,
        status || null,
        approval_type || null,
        join_type || null,
        drive_link !== undefined ? drive_link : null,
        audio_link !== undefined ? audio_link : null,
        logo_image !== undefined ? logo_image : null,
        content_notes !== undefined ? content_notes : null,
        screen_text !== undefined ? screen_text : null,
        tags !== undefined ? tags : null,
        captions !== undefined ? captions : null,
        video_guidelines !== undefined ? video_guidelines : null,
        int(daily_quota), num(low_cpm), int(monthly_quota), num(monthly_bonus),
        int(duration_days), int(max_per_day), int(max_post_age_days),
        req.params.id,
      ],
    });
    // Closing a campaign settles its payouts: one pending payment record per
    // clipper, built from their final (manually-entered) views.
    let settlement = null;
    if (status === "closed") {
      try { settlement = await settleCampaignPayments(req.params.id); }
      catch (e) { console.error("settleCampaignPayments (close) error:", e.message); }
    }

    res.json({ message: "Campaign updated", settlement });
  } catch (err) {
    console.error("PATCH /campaigns/:id error:", err.message);
    res.status(500).json({ error: err.message || "Failed to update campaign" });
  }
});

// Admin: turn view tracking on/off for a campaign. While off, the view tracker
// skips this campaign's clips so every clipper's payout for it freezes.
router.patch("/:id/tracking", authMiddleware, requirePermission("campaigns"), async (req, res) => {
  if (!(await loadCampaignInOrg(req, res, req.params.id, "org_id"))) return;
  const enabled = req.body.enabled ? 1 : 0;
  await db.execute({ sql: "UPDATE campaigns SET tracking_enabled = ? WHERE id = ?", args: [enabled, req.params.id] });

  // Stopping tracking freezes views, so settle the payouts at that point too.
  let settlement = null;
  if (!enabled) {
    try { settlement = await settleCampaignPayments(req.params.id); }
    catch (e) { console.error("settleCampaignPayments (stop tracking) error:", e.message); }
  }

  res.json({ message: enabled ? "Tracking resumed" : "Tracking stopped", tracking_enabled: enabled, settlement });
});

// Soft delete — moves the campaign to Trash instead of erasing it, so it can
// be restored. Submissions/payments/members are untouched either way.
router.delete("/:id", authMiddleware, requirePermission("campaigns"), async (req, res) => {
  if (!(await loadCampaignInOrg(req, res, req.params.id, "org_id"))) return;
  await db.execute({ sql: "UPDATE campaigns SET deleted_at = CURRENT_TIMESTAMP WHERE id = ?", args: [req.params.id] });
  res.json({ message: "Campaign moved to trash" });
});

// Restore a trashed campaign back to normal.
router.post("/:id/restore", authMiddleware, requirePermission("campaigns"), async (req, res) => {
  if (!(await loadCampaignInOrg(req, res, req.params.id, "org_id"))) return;
  await db.execute({ sql: "UPDATE campaigns SET deleted_at = NULL WHERE id = ?", args: [req.params.id] });
  res.json({ message: "Campaign restored" });
});

// Permanently erase a trashed campaign — only reachable once it's already in
// Trash, so there's no way to skip straight past the undo step.
router.delete("/:id/permanent", authMiddleware, requirePermission("campaigns"), async (req, res) => {
  const camp = await loadCampaignInOrg(req, res, req.params.id, "org_id, deleted_at");
  if (!camp) return;
  if (!camp.deleted_at) return res.status(400).json({ error: "Move this campaign to trash first before permanently deleting it" });
  await db.execute({ sql: "DELETE FROM campaigns WHERE id = ?", args: [req.params.id] });
  res.json({ message: "Campaign permanently deleted" });
});

// Clipper: apply to join an approval-required campaign
router.post("/:id/apply", authMiddleware, async (req, res) => {
  if (isStaff(req)) return res.status(400).json({ error: "Staff cannot apply to campaigns" });
  const campRes = await loadCampaignInOrg(req, res, req.params.id, "join_type, status, org_id");
  if (!campRes) return;
  if (campRes.status !== "active") return res.status(400).json({ error: "Campaign is not active" });
  if (campRes.join_type === "private") return res.status(403).json({ error: "This campaign is invite-only" });
  if (campRes.join_type !== "approval") return res.status(400).json({ error: "This campaign is open — no application needed" });
  try {
    await db.execute({
      sql: "INSERT INTO campaign_members (campaign_id, clipper_id, status) VALUES (?, ?, 'pending')",
      args: [req.params.id, req.user.id],
    });
    notifyRole("admin", {
      type: "application",
      title: "New application",
      body: `${req.user.name || "A clipper"} applied to join a campaign`,
      link: "/admin/campaigns",
    }, campRes.org_id).catch(() => {});
    res.json({ message: "Application submitted" });
  } catch (err) {
    if (err.message?.includes("UNIQUE")) return res.status(400).json({ error: "You have already applied to this campaign" });
    throw err;
  }
});

// Admin: list members/applicants for a campaign
router.get("/:id/members", authMiddleware, requireStaff, async (req, res) => {
  if (!(await loadCampaignInOrg(req, res, req.params.id, "org_id"))) return;
  const result = await db.execute({
    sql: `SELECT cm.id, cm.status, cm.applied_at, cm.reviewed_at,
            u.id as user_id, u.name, u.email
          FROM campaign_members cm
          JOIN users u ON cm.clipper_id = u.id
          WHERE cm.campaign_id = ?
          ORDER BY cm.applied_at DESC`,
    args: [req.params.id],
  });
  res.json(result.rows);
});

// Leaderboard — ranked clippers for a campaign (authenticated clippers + admins)
router.get("/:id/leaderboard", authMiddleware, async (req, res) => {
  if (!(await loadCampaignInOrg(req, res, req.params.id, "org_id"))) return;
  const result = await db.execute({
    sql: `SELECT s.clipper_id,
            u.name,
            SUM(s.views) as total_views,
            COUNT(s.id) as clip_count,
            SUM(CASE
              WHEN c.min_views > 0 AND s.views < c.min_views THEN 0
              WHEN c.payment_type='flat' THEN COALESCE(s.rate_flat_rate, c.flat_rate)
              ELSE COALESCE(s.rate_cpm, c.cpm) * s.views / 1000.0 END) as total_earned
          FROM submissions s
          JOIN users u ON s.clipper_id = u.id
          JOIN campaigns c ON s.campaign_id = c.id
          WHERE s.campaign_id = ? AND s.status = 'approved'
          GROUP BY s.clipper_id
          ORDER BY total_views DESC`,
    args: [req.params.id],
  });
  const rows = result.rows;
  // Tiered campaigns: replace the flat total_earned with the correct tiered total.
  const camp = await db.execute({
    sql: "SELECT cpm, flat_rate, payment_type, min_views, daily_quota, low_cpm, monthly_quota, monthly_bonus FROM campaigns WHERE id = ?",
    args: [req.params.id],
  });
  if (camp.rows.length && Number(camp.rows[0].daily_quota) > 0) {
    const clips = await db.execute({
      sql: "SELECT id, clipper_id, views, status, submitted_at FROM submissions WHERE campaign_id = ? AND status = 'approved'",
      args: [req.params.id],
    });
    const { byClipper } = computeCampaignEarnings(camp.rows[0], clips.rows);
    rows.forEach((r) => { r.total_earned = byClipper[r.clipper_id] ? byClipper[r.clipper_id].total : 0; });
  }
  res.json(rows);
});

// Admin: payout preview honoring volume rules (tiered CPM + monthly bonus).
// Shows each clipper's effective total before you close/settle the campaign.
router.get("/:id/earnings", authMiddleware, requireStaff, async (req, res) => {
  const campaign = await loadCampaignInOrg(req, res, req.params.id,
    "id, name, cpm, flat_rate, payment_type, min_views, daily_quota, low_cpm, monthly_quota, monthly_bonus, org_id");
  if (!campaign) return;

  const clipsRes = await db.execute({
    sql: `SELECT s.id, s.clipper_id, s.views, s.status, s.submitted_at, s.rate_cpm, s.rate_flat_rate, u.name as clipper_name
          FROM submissions s JOIN users u ON s.clipper_id = u.id
          WHERE s.campaign_id = ? AND s.status = 'approved'`,
    args: [req.params.id],
  });

  const nameById = {};
  clipsRes.rows.forEach((r) => { nameById[r.clipper_id] = r.clipper_name; });

  const { byClipper } = computeCampaignEarnings(campaign, clipsRes.rows);

  const rows = Object.keys(byClipper).map((cid) => ({
    clipper_id: Number(cid),
    clipper_name: nameById[cid] || "Unknown",
    qualifying: byClipper[cid].qualifying,
    views: byClipper[cid].views,
    base: byClipper[cid].base,
    bonus: byClipper[cid].bonus,
    total: byClipper[cid].total,
    monthsReached: byClipper[cid].monthsReached,
  })).filter((r) => r.total > 0).sort((a, b) => b.total - a.total);

  const tiered = Number(campaign.daily_quota || 0) > 0 ||
    (Number(campaign.monthly_quota || 0) > 0 && Number(campaign.monthly_bonus || 0) > 0);

  res.json({ tiered, rows });
});

// Admin: approve or reject an applicant
router.patch("/:id/members/:userId", authMiddleware, requirePermission("campaigns"), async (req, res) => {
  if (!(await loadCampaignInOrg(req, res, req.params.id, "org_id"))) return;
  const { status } = req.body;
  if (!["approved", "rejected"].includes(status)) return res.status(400).json({ error: "Invalid status" });
  await db.execute({
    sql: "UPDATE campaign_members SET status = ?, reviewed_at = CURRENT_TIMESTAMP WHERE campaign_id = ? AND clipper_id = ?",
    args: [status, req.params.id, req.params.userId],
  });
  // Notify the applicant of the decision (awaited so the push goes out before
  // this serverless invocation freezes).
  try {
    const c = await db.execute({ sql: "SELECT name FROM campaigns WHERE id = ?", args: [req.params.id] });
    const cname = c.rows[0]?.name || "a campaign";
    await createNotification(req.params.userId, {
      type: status === "approved" ? "application_approved" : "application_rejected",
      title: status === "approved" ? "Application approved 🎉" : "Application not approved",
      body: status === "approved" ? `You can now submit clips to ${cname}` : `Your application to ${cname} was declined`,
      link: `/dashboard/campaign/${req.params.id}`,
    });
  } catch (_) {}
  res.json({ message: `Member ${status}` });
});

// Admin: add a clipper directly as an approved member (invite to a private/approval campaign).
router.post("/:id/members", authMiddleware, requirePermission("campaigns"), async (req, res) => {
  if (!(await loadCampaignInOrg(req, res, req.params.id, "org_id"))) return;
  const { clipper_id } = req.body;
  if (!clipper_id) return res.status(400).json({ error: "clipper_id required" });
  const u = await db.execute({ sql: "SELECT role, org_id FROM users WHERE id = ?", args: [clipper_id] });
  if (!u.rows.length || u.rows[0].role !== "clipper") return res.status(400).json({ error: "That user is not a clipper" });
  if (Number(u.rows[0].org_id) !== effectiveOrgId(req)) return res.status(400).json({ error: "That user is not a clipper" });
  await db.execute({
    sql: `INSERT INTO campaign_members (campaign_id, clipper_id, status, reviewed_at)
          VALUES (?, ?, 'approved', CURRENT_TIMESTAMP)
          ON CONFLICT(campaign_id, clipper_id) DO UPDATE SET status='approved', reviewed_at=CURRENT_TIMESTAMP`,
    args: [req.params.id, clipper_id],
  });
  try {
    const c = await db.execute({ sql: "SELECT name FROM campaigns WHERE id = ?", args: [req.params.id] });
    await createNotification(clipper_id, {
      type: "application",
      title: "You've been added to a campaign 🎉",
      body: `You can now post to ${c.rows[0]?.name || "a campaign"}`,
      link: `/dashboard/campaign/${req.params.id}`,
    });
  } catch (_) {}
  res.json({ message: "Clipper added" });
});

// Admin: remove a member (revoke access to a private campaign / remove an applicant).
router.delete("/:id/members/:userId", authMiddleware, requirePermission("campaigns"), async (req, res) => {
  if (!(await loadCampaignInOrg(req, res, req.params.id, "org_id"))) return;
  await db.execute({ sql: "DELETE FROM campaign_members WHERE campaign_id = ? AND clipper_id = ?", args: [req.params.id, req.params.userId] });
  res.json({ message: "Member removed" });
});

module.exports = router;
