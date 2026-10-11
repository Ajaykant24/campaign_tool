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
import { settleCampaignPayments } from "../services/paymentSync.js";
import { computeCampaignEarnings, applyTieredEarnings } from "../services/earnings.js";
import { createNotification, notifyRole } from "../services/notify.js";

const router = new Hono();

// Loads a campaign and 404s if it doesn't exist or belongs to a different org
// than this request's effective org — so nobody (including a cross-org admin
// guessing an id) can reach another organization's campaign through any of
// the nested /:id/... routes below. Returns null (caller must respond 404).
async function loadCampaignInOrg(c, id, columns = "*") {
  const r = await c.get("db").execute({ sql: `SELECT ${columns} FROM campaigns WHERE id = ?`, args: [id] });
  if (!r.rows.length || Number(r.rows[0].org_id) !== effectiveOrgId(c)) {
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
async function closeExpiredCampaigns(db) {
  const now = Date.now();
  if (now - _lastExpiredCheck < 60_000) return;
  _lastExpiredCheck = now;
  try {
    const expired = await db.execute(`
      SELECT id FROM campaigns
      WHERE status = 'active' AND duration_days > 0
        AND datetime(created_at, '+' || duration_days || ' days') <= datetime('now')
    `);
    for (const row of expired.rows) {
      await db.execute({ sql: "UPDATE campaigns SET status = 'closed' WHERE id = ?", args: [row.id] });
      try { await settleCampaignPayments(db, row.id); }
      catch (e) { console.error("auto-close settle error:", e.message); }
      console.log(`⏰ [campaigns] Auto-closed expired campaign #${row.id}`);
    }
  } catch (e) {
    console.error("closeExpiredCampaigns error:", e.message);
  }
}

router.get("/", authMiddleware, async (c) => {
  const db = c.get("db");
  await closeExpiredCampaigns(db);
  const isAdmin = isStaff(c);
  const orgId = effectiveOrgId(c);
  // Note: this list intentionally leaves out logo_image, content_notes, screen_text,
  // tags, captions, drive_link, audio_link and video_guidelines — those are only
  // rendered on the single-campaign detail/edit views (GET /:id, which selects c.*),
  // and including them here was inflating every campaign-list load (base64 images +
  // long text on every row) for no visible benefit.
  const result = await db.execute({
    sql: `
      SELECT c.id, c.name, c.description, c.cpm, c.flat_rate, c.payment_type,
        c.max_payout, c.min_views, c.cover_image, c.status, c.created_at,
        c.approval_type, c.join_type, c.tracking_enabled,
        c.daily_quota, c.low_cpm, c.monthly_quota, c.monthly_bonus,
        c.duration_days, c.max_per_day, c.max_post_age_days,
        COUNT(s.id) as total_submissions,
        SUM(CASE WHEN s.status='approved' THEN 1 ELSE 0 END) as approved_count,
        SUM(CASE WHEN s.status='approved' THEN s.views ELSE 0 END) as total_views,
        SUM(CASE WHEN s.status='approved' THEN
          CASE WHEN c.min_views > 0 AND s.views < c.min_views THEN 0
          WHEN c.payment_type='flat' THEN c.flat_rate
          ELSE c.cpm * s.views / 1000.0 END
        ELSE 0 END) as total_earned,
        COUNT(DISTINCT s.clipper_id) as total_clippers,
        (SELECT cm.status FROM campaign_members cm
          WHERE cm.campaign_id = c.id AND cm.clipper_id = ?) as my_membership
      FROM campaigns c
      LEFT JOIN submissions s ON c.id = s.campaign_id
      WHERE c.org_id = ?
      GROUP BY c.id
      ORDER BY c.created_at DESC`,
    args: [c.get("user").id, orgId],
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

  return c.json(rows);
});

// Single campaign with aggregated stats + this user's membership.
// Lets the detail page fetch one campaign instead of the entire list.
router.get("/:id", authMiddleware, async (c) => {
  const db = c.get("db");
  const result = await db.execute({
    sql: `
      SELECT c.*,
        COUNT(s.id) as total_submissions,
        SUM(CASE WHEN s.status='approved' THEN 1 ELSE 0 END) as approved_count,
        SUM(CASE WHEN s.status='approved' THEN s.views ELSE 0 END) as total_views,
        SUM(CASE WHEN s.status='approved' THEN
          CASE WHEN c.min_views > 0 AND s.views < c.min_views THEN 0
          WHEN c.payment_type='flat' THEN c.flat_rate
          ELSE c.cpm * s.views / 1000.0 END
        ELSE 0 END) as total_earned,
        COUNT(DISTINCT s.clipper_id) as total_clippers,
        (SELECT cm.status FROM campaign_members cm
          WHERE cm.campaign_id = c.id AND cm.clipper_id = ?) as my_membership
      FROM campaigns c
      LEFT JOIN submissions s ON c.id = s.campaign_id
      WHERE c.id = ? AND c.org_id = ?
      GROUP BY c.id`,
    args: [c.get("user").id, c.req.param("id"), effectiveOrgId(c)],
  });
  if (!result.rows.length) return c.json({ error: "Campaign not found" }, 404);
  const camp = result.rows[0];
  // A private campaign is invisible to any clipper who isn't an approved member.
  if (!isStaff(c) && camp.join_type === "private" && camp.my_membership !== "approved") {
    return c.json({ error: "Campaign not found" }, 404);
  }
  return c.json(camp);
});

// Submissions for one campaign (clippers see their own, admins see all).
// Lets the detail page avoid downloading the entire submissions table.
router.get("/:id/submissions", authMiddleware, async (c) => {
  const camp = await loadCampaignInOrg(c, c.req.param("id"), "org_id");
  if (!camp) return c.json({ error: "Campaign not found" }, 404);
  let sql = `
    SELECT s.id, s.video_url, s.title, s.views, s.status, s.admin_note, s.submitted_at, s.reviewed_at, s.posted_at,
      s.last_view_update, s.ext_status, s.payment_status, s.paid_at, s.clipper_id, s.campaign_id, s.social_account_id, s.clipper_seq,
      u.name as clipper_name, u.email as clipper_email,
      c.name as campaign_name, c.cpm, c.flat_rate, c.payment_type, c.min_views, c.status as campaign_status,
      c.daily_quota, c.low_cpm, c.monthly_quota, c.monthly_bonus,
      ROUND(CASE
        WHEN c.min_views > 0 AND s.views < c.min_views THEN 0
        WHEN c.payment_type='flat' THEN c.flat_rate ELSE c.cpm * s.views / 1000.0 END, 2) as earnings,
      sa.username as ig_account
    FROM submissions s
    JOIN users u ON s.clipper_id = u.id
    JOIN campaigns c ON s.campaign_id = c.id
    LEFT JOIN social_accounts sa ON sa.id = s.social_account_id
    WHERE s.campaign_id = ?`;
  const args = [c.req.param("id")];
  if (!isStaff(c)) { sql += " AND s.clipper_id = ?"; args.push(c.get("user").id); }
  sql += " ORDER BY s.submitted_at DESC";
  const result = await c.get("db").execute({ sql, args });
  // Override flat earnings with the correct tiered per-clip rate (daily quota / low CPM).
  return c.json(applyTieredEarnings(result.rows));
});

router.post("/", authMiddleware, requirePermission("campaigns"), async (c) => {
  const db = c.get("db");
  const body = await c.req.json().catch(() => ({}));
  const { name, description, cpm, flat_rate, payment_type, max_payout, min_views, cover_image, status, approval_type, join_type, drive_link, audio_link, logo_image, content_notes, screen_text, tags, captions, video_guidelines, daily_quota, low_cpm, monthly_quota, monthly_bonus, duration_days, max_per_day, max_post_age_days } = body;
  if (!name) return c.json({ error: "Campaign name required" }, 400);
  if (payment_type === "flat" && !flat_rate) return c.json({ error: "Flat rate required" }, 400);
  if (payment_type !== "flat" && !cpm) return c.json({ error: "CPM rate required" }, 400);

  const orgId = effectiveOrgId(c);
  const insertNotify = async (id) => {
    // Notify every clipper about a newly created ACTIVE campaign — in THIS org only.
    if ((status || "active") === "active") {
      await notifyRole(db, c.env, "clipper", {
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
      c.get("user").id,
      orgId,
    ],
  });
  const newCampaignId = Number(result.lastInsertRowid);
  // Private campaign: seed the selected clippers as approved members.
  if (join_type === "private" && Array.isArray(body.member_ids)) {
    for (const cid of body.member_ids) {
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
  await insertNotify(newCampaignId);
  return c.json({ id: newCampaignId, message: "Campaign created" });
});

router.patch("/:id", authMiddleware, requirePermission("campaigns"), async (c) => {
  const db = c.get("db");
  const id = c.req.param("id");
  if (!(await loadCampaignInOrg(c, id, "org_id"))) return c.json({ error: "Campaign not found" }, 404);
  const body = await c.req.json().catch(() => ({}));
  const { name, description, cpm, flat_rate, payment_type, max_payout, min_views, cover_image, status, approval_type, join_type, drive_link, audio_link, logo_image, content_notes, screen_text, tags, captions, video_guidelines, daily_quota, low_cpm, monthly_quota, monthly_bonus, duration_days, max_per_day, max_post_age_days } = body;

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
        id,
      ],
    });
    // Closing a campaign settles its payouts: one pending payment record per
    // clipper, built from their final (manually-entered) views.
    let settlement = null;
    if (status === "closed") {
      try { settlement = await settleCampaignPayments(db, id); }
      catch (e) { console.error("settleCampaignPayments (close) error:", e.message); }
    }

    return c.json({ message: "Campaign updated", settlement });
  } catch (err) {
    console.error("PATCH /campaigns/:id error:", err.message);
    return c.json({ error: err.message || "Failed to update campaign" }, 500);
  }
});

// Admin: turn view tracking on/off for a campaign. While off, the view tracker
// skips this campaign's clips so every clipper's payout for it freezes.
router.patch("/:id/tracking", authMiddleware, requirePermission("campaigns"), async (c) => {
  const db = c.get("db");
  const id = c.req.param("id");
  if (!(await loadCampaignInOrg(c, id, "org_id"))) return c.json({ error: "Campaign not found" }, 404);
  const body = await c.req.json().catch(() => ({}));
  const enabled = body.enabled ? 1 : 0;
  await db.execute({ sql: "UPDATE campaigns SET tracking_enabled = ? WHERE id = ?", args: [enabled, id] });

  // Stopping tracking freezes views, so settle the payouts at that point too.
  let settlement = null;
  if (!enabled) {
    try { settlement = await settleCampaignPayments(db, id); }
    catch (e) { console.error("settleCampaignPayments (stop tracking) error:", e.message); }
  }

  return c.json({ message: enabled ? "Tracking resumed" : "Tracking stopped", tracking_enabled: enabled, settlement });
});

router.delete("/:id", authMiddleware, requirePermission("campaigns"), async (c) => {
  const id = c.req.param("id");
  if (!(await loadCampaignInOrg(c, id, "org_id"))) return c.json({ error: "Campaign not found" }, 404);
  await c.get("db").execute({ sql: "DELETE FROM campaigns WHERE id = ?", args: [id] });
  return c.json({ message: "Campaign deleted" });
});

// Clipper: apply to join an approval-required campaign
router.post("/:id/apply", authMiddleware, async (c) => {
  const db = c.get("db");
  if (isStaff(c)) return c.json({ error: "Staff cannot apply to campaigns" }, 400);
  const id = c.req.param("id");
  const campRes = await loadCampaignInOrg(c, id, "join_type, status, org_id");
  if (!campRes) return c.json({ error: "Campaign not found" }, 404);
  if (campRes.status !== "active") return c.json({ error: "Campaign is not active" }, 400);
  if (campRes.join_type === "private") return c.json({ error: "This campaign is invite-only" }, 403);
  if (campRes.join_type !== "approval") return c.json({ error: "This campaign is open — no application needed" }, 400);
  try {
    await db.execute({
      sql: "INSERT INTO campaign_members (campaign_id, clipper_id, status) VALUES (?, ?, 'pending')",
      args: [id, c.get("user").id],
    });
    await notifyRole(db, c.env, "admin", {
      type: "application",
      title: "New application",
      body: `${c.get("user").name || "A clipper"} applied to join a campaign`,
      link: "/admin/campaigns",
    }, campRes.org_id).catch(() => {});
    return c.json({ message: "Application submitted" });
  } catch (err) {
    if (err.message?.includes("UNIQUE")) return c.json({ error: "You have already applied to this campaign" }, 400);
    throw err;
  }
});

// Admin: list members/applicants for a campaign
router.get("/:id/members", authMiddleware, requireStaff, async (c) => {
  const id = c.req.param("id");
  if (!(await loadCampaignInOrg(c, id, "org_id"))) return c.json({ error: "Campaign not found" }, 404);
  const result = await c.get("db").execute({
    sql: `SELECT cm.id, cm.status, cm.applied_at, cm.reviewed_at,
            u.id as user_id, u.name, u.email
          FROM campaign_members cm
          JOIN users u ON cm.clipper_id = u.id
          WHERE cm.campaign_id = ?
          ORDER BY cm.applied_at DESC`,
    args: [id],
  });
  return c.json(result.rows);
});

// Leaderboard — ranked clippers for a campaign (authenticated clippers + admins)
router.get("/:id/leaderboard", authMiddleware, async (c) => {
  const db = c.get("db");
  const id = c.req.param("id");
  if (!(await loadCampaignInOrg(c, id, "org_id"))) return c.json({ error: "Campaign not found" }, 404);
  const result = await db.execute({
    sql: `SELECT s.clipper_id,
            u.name,
            SUM(s.views) as total_views,
            COUNT(s.id) as clip_count,
            SUM(CASE
              WHEN c.min_views > 0 AND s.views < c.min_views THEN 0
              WHEN c.payment_type='flat' THEN c.flat_rate
              ELSE c.cpm * s.views / 1000.0 END) as total_earned
          FROM submissions s
          JOIN users u ON s.clipper_id = u.id
          JOIN campaigns c ON s.campaign_id = c.id
          WHERE s.campaign_id = ? AND s.status = 'approved'
          GROUP BY s.clipper_id
          ORDER BY total_views DESC`,
    args: [id],
  });
  const rows = result.rows;
  // Tiered campaigns: replace the flat total_earned with the correct tiered total.
  const camp = await db.execute({
    sql: "SELECT cpm, flat_rate, payment_type, min_views, daily_quota, low_cpm, monthly_quota, monthly_bonus FROM campaigns WHERE id = ?",
    args: [id],
  });
  if (camp.rows.length && Number(camp.rows[0].daily_quota) > 0) {
    const clips = await db.execute({
      sql: "SELECT id, clipper_id, views, status, submitted_at FROM submissions WHERE campaign_id = ? AND status = 'approved'",
      args: [id],
    });
    const { byClipper } = computeCampaignEarnings(camp.rows[0], clips.rows);
    rows.forEach((r) => { r.total_earned = byClipper[r.clipper_id] ? byClipper[r.clipper_id].total : 0; });
  }
  return c.json(rows);
});

// Admin: payout preview honoring volume rules (tiered CPM + monthly bonus).
// Shows each clipper's effective total before you close/settle the campaign.
router.get("/:id/earnings", authMiddleware, requireStaff, async (c) => {
  const db = c.get("db");
  const id = c.req.param("id");
  const campaign = await loadCampaignInOrg(c, id,
    "id, name, cpm, flat_rate, payment_type, min_views, daily_quota, low_cpm, monthly_quota, monthly_bonus, org_id");
  if (!campaign) return c.json({ error: "Campaign not found" }, 404);

  const clipsRes = await db.execute({
    sql: `SELECT s.id, s.clipper_id, s.views, s.status, s.submitted_at, u.name as clipper_name
          FROM submissions s JOIN users u ON s.clipper_id = u.id
          WHERE s.campaign_id = ? AND s.status = 'approved'`,
    args: [id],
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

  return c.json({ tiered, rows });
});

// Admin: approve or reject an applicant
router.patch("/:id/members/:userId", authMiddleware, requirePermission("campaigns"), async (c) => {
  const db = c.get("db");
  const id = c.req.param("id");
  const userId = c.req.param("userId");
  if (!(await loadCampaignInOrg(c, id, "org_id"))) return c.json({ error: "Campaign not found" }, 404);
  const { status } = await c.req.json().catch(() => ({}));
  if (!["approved", "rejected"].includes(status)) return c.json({ error: "Invalid status" }, 400);
  await db.execute({
    sql: "UPDATE campaign_members SET status = ?, reviewed_at = CURRENT_TIMESTAMP WHERE campaign_id = ? AND clipper_id = ?",
    args: [status, id, userId],
  });
  // Notify the applicant of the decision.
  try {
    const cRes = await db.execute({ sql: "SELECT name FROM campaigns WHERE id = ?", args: [id] });
    const cname = cRes.rows[0]?.name || "a campaign";
    await createNotification(db, c.env, userId, {
      type: "application",
      title: status === "approved" ? "Application approved 🎉" : "Application not approved",
      body: status === "approved" ? `You can now submit clips to ${cname}` : `Your application to ${cname} was declined`,
      link: `/dashboard/campaign/${id}`,
    });
  } catch (_) {}
  return c.json({ message: `Member ${status}` });
});

// Admin: add a clipper directly as an approved member (invite to a private/approval campaign).
router.post("/:id/members", authMiddleware, requirePermission("campaigns"), async (c) => {
  const db = c.get("db");
  const id = c.req.param("id");
  if (!(await loadCampaignInOrg(c, id, "org_id"))) return c.json({ error: "Campaign not found" }, 404);
  const { clipper_id } = await c.req.json().catch(() => ({}));
  if (!clipper_id) return c.json({ error: "clipper_id required" }, 400);
  const u = await db.execute({ sql: "SELECT role, org_id FROM users WHERE id = ?", args: [clipper_id] });
  if (!u.rows.length || u.rows[0].role !== "clipper") return c.json({ error: "That user is not a clipper" }, 400);
  if (Number(u.rows[0].org_id) !== effectiveOrgId(c)) return c.json({ error: "That user is not a clipper" }, 400);
  await db.execute({
    sql: `INSERT INTO campaign_members (campaign_id, clipper_id, status, reviewed_at)
          VALUES (?, ?, 'approved', CURRENT_TIMESTAMP)
          ON CONFLICT(campaign_id, clipper_id) DO UPDATE SET status='approved', reviewed_at=CURRENT_TIMESTAMP`,
    args: [id, clipper_id],
  });
  try {
    const cRes = await db.execute({ sql: "SELECT name FROM campaigns WHERE id = ?", args: [id] });
    await createNotification(db, c.env, clipper_id, {
      type: "application",
      title: "You've been added to a campaign 🎉",
      body: `You can now post to ${cRes.rows[0]?.name || "a campaign"}`,
      link: `/dashboard/campaign/${id}`,
    });
  } catch (_) {}
  return c.json({ message: "Clipper added" });
});

// Admin: remove a member (revoke access to a private campaign / remove an applicant).
router.delete("/:id/members/:userId", authMiddleware, requirePermission("campaigns"), async (c) => {
  const id = c.req.param("id");
  if (!(await loadCampaignInOrg(c, id, "org_id"))) return c.json({ error: "Campaign not found" }, 404);
  await c.get("db").execute({ sql: "DELETE FROM campaign_members WHERE campaign_id = ? AND clipper_id = ?", args: [id, c.req.param("userId")] });
  return c.json({ message: "Member removed" });
});

export default router;
