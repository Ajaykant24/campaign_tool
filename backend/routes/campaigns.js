const express = require("express");
const router = express.Router();
const { db } = require("../db");
const { authMiddleware, adminOnly } = require("../middleware/auth");

router.get("/", authMiddleware, async (req, res) => {
  const isAdmin = req.user.role === "admin";
  const result = await db.execute({
    sql: `
      SELECT c.id, c.name, c.description, c.cpm, c.flat_rate, c.payment_type,
        c.max_payout, c.min_views, c.cover_image, c.status, c.created_at,
        c.approval_type, c.join_type,
        c.drive_link, c.audio_link, c.logo_image, c.content_notes,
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
      GROUP BY c.id
      ORDER BY c.created_at DESC`,
    args: [req.user.id],
  });
  res.json(result.rows);
});

router.get("/:id", authMiddleware, async (req, res) => {
  const result = await db.execute({ sql: "SELECT * FROM campaigns WHERE id = ?", args: [req.params.id] });
  if (!result.rows.length) return res.status(404).json({ error: "Campaign not found" });
  res.json(result.rows[0]);
});

router.post("/", authMiddleware, adminOnly, async (req, res) => {
  const { name, description, cpm, flat_rate, payment_type, max_payout, min_views, cover_image, status, approval_type, join_type, drive_link, audio_link, logo_image, content_notes } = req.body;
  if (!name) return res.status(400).json({ error: "Campaign name required" });
  if (payment_type === "flat" && !flat_rate) return res.status(400).json({ error: "Flat rate required" });
  if (payment_type !== "flat" && !cpm) return res.status(400).json({ error: "CPM rate required" });

  const result = await db.execute({
    sql: `INSERT INTO campaigns (name, description, cpm, flat_rate, payment_type, max_payout, min_views, cover_image, status, approval_type, join_type, drive_link, audio_link, logo_image, content_notes, created_by)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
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
      req.user.id,
    ],
  });
  res.json({ id: Number(result.lastInsertRowid), message: "Campaign created" });
});

router.patch("/:id", authMiddleware, adminOnly, async (req, res) => {
  const { name, description, cpm, flat_rate, payment_type, max_payout, min_views, cover_image, status, approval_type, join_type, drive_link, audio_link, logo_image, content_notes } = req.body;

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
        logo_image=COALESCE(?,logo_image), content_notes=COALESCE(?,content_notes)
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
        req.params.id,
      ],
    });
    res.json({ message: "Campaign updated" });
  } catch (err) {
    console.error("PATCH /campaigns/:id error:", err.message);
    res.status(500).json({ error: err.message || "Failed to update campaign" });
  }
});

router.delete("/:id", authMiddleware, adminOnly, async (req, res) => {
  await db.execute({ sql: "DELETE FROM campaigns WHERE id = ?", args: [req.params.id] });
  res.json({ message: "Campaign deleted" });
});

// Clipper: apply to join an approval-required campaign
router.post("/:id/apply", authMiddleware, async (req, res) => {
  if (req.user.role === "admin") return res.status(400).json({ error: "Admins cannot apply to campaigns" });
  const campRes = await db.execute({ sql: "SELECT join_type, status FROM campaigns WHERE id = ?", args: [req.params.id] });
  if (!campRes.rows.length) return res.status(404).json({ error: "Campaign not found" });
  if (campRes.rows[0].status !== "active") return res.status(400).json({ error: "Campaign is not active" });
  if (campRes.rows[0].join_type !== "approval") return res.status(400).json({ error: "This campaign is open — no application needed" });
  try {
    await db.execute({
      sql: "INSERT INTO campaign_members (campaign_id, clipper_id, status) VALUES (?, ?, 'pending')",
      args: [req.params.id, req.user.id],
    });
    res.json({ message: "Application submitted" });
  } catch (err) {
    if (err.message?.includes("UNIQUE")) return res.status(400).json({ error: "You have already applied to this campaign" });
    throw err;
  }
});

// Admin: list members/applicants for a campaign
router.get("/:id/members", authMiddleware, adminOnly, async (req, res) => {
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
    args: [req.params.id],
  });
  res.json(result.rows);
});

// Admin: approve or reject an applicant
router.patch("/:id/members/:userId", authMiddleware, adminOnly, async (req, res) => {
  const { status } = req.body;
  if (!["approved", "rejected"].includes(status)) return res.status(400).json({ error: "Invalid status" });
  await db.execute({
    sql: "UPDATE campaign_members SET status = ?, reviewed_at = CURRENT_TIMESTAMP WHERE campaign_id = ? AND clipper_id = ?",
    args: [status, req.params.id, req.params.userId],
  });
  res.json({ message: `Member ${status}` });
});

module.exports = router;
