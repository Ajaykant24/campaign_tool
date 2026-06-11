const express = require("express");
const router = express.Router();
const bcrypt = require("bcryptjs");
const { db } = require("../db");
const { authMiddleware, adminOnly } = require("../middleware/auth");

router.get("/", authMiddleware, adminOnly, async (req, res) => {
  const result = await db.execute("SELECT id, email, name, role, approved, created_at FROM users ORDER BY created_at DESC");
  res.json(result.rows);
});

// Full stats for a single user — submissions breakdown, per-campaign, payments
router.get("/:id/stats", authMiddleware, adminOnly, async (req, res) => {
  const uid = req.params.id;

  const [userRes, campaignRes, subRes, payRes] = await Promise.all([
    db.execute({ sql: "SELECT id, email, name, role, approved, created_at FROM users WHERE id = ?", args: [uid] }),
    db.execute({
      sql: `SELECT c.id as campaign_id, c.name as campaign_name, c.payment_type, c.cpm, c.flat_rate, c.min_views,
              COUNT(s.id) as total_submissions,
              SUM(CASE WHEN s.status='approved' THEN 1 ELSE 0 END) as approved,
              SUM(CASE WHEN s.status='rejected' THEN 1 ELSE 0 END) as rejected,
              SUM(CASE WHEN s.status='pending'  THEN 1 ELSE 0 END) as pending,
              SUM(CASE WHEN s.status='approved' THEN s.views ELSE 0 END) as total_views,
              SUM(CASE WHEN s.status='approved' THEN
                CASE WHEN c.min_views > 0 AND s.views < c.min_views THEN 0
                WHEN c.payment_type='flat' THEN c.flat_rate
                ELSE c.cpm * s.views / 1000.0 END
              ELSE 0 END) as earned
            FROM campaigns c
            JOIN submissions s ON s.campaign_id = c.id
            WHERE s.clipper_id = ?
            GROUP BY c.id ORDER BY earned DESC`,
      args: [uid],
    }),
    db.execute({
      sql: `SELECT s.id, s.video_url, s.title, s.views, s.status, s.admin_note, s.submitted_at, s.last_view_update,
              c.name as campaign_name, c.payment_type, c.cpm, c.flat_rate, c.min_views,
              ROUND(CASE WHEN c.min_views > 0 AND s.views < c.min_views THEN 0
                WHEN c.payment_type='flat' THEN c.flat_rate ELSE c.cpm * s.views / 1000.0 END, 2) as earnings
            FROM submissions s JOIN campaigns c ON s.campaign_id = c.id
            WHERE s.clipper_id = ? ORDER BY s.submitted_at DESC`,
      args: [uid],
    }),
    db.execute({
      sql: "SELECT * FROM payment_records WHERE clipper_id = ? ORDER BY created_at DESC",
      args: [uid],
    }),
  ]);

  if (!userRes.rows.length) return res.status(404).json({ error: "User not found" });

  const campaigns = campaignRes.rows;
  const submissions = subRes.rows;
  const payments = payRes.rows;

  const summary = {
    total_submissions: submissions.length,
    approved: submissions.filter((s) => s.status === "approved").length,
    rejected: submissions.filter((s) => s.status === "rejected").length,
    pending: submissions.filter((s) => s.status === "pending").length,
    total_views: campaigns.reduce((a, c) => a + Number(c.total_views || 0), 0),
    total_earned: campaigns.reduce((a, c) => a + Number(c.earned || 0), 0),
  };

  res.json({ user: userRes.rows[0], summary, campaigns, submissions, payments });
});

router.patch("/:id/approve", authMiddleware, adminOnly, async (req, res) => {
  const { approved } = req.body;
  await db.execute({ sql: "UPDATE users SET approved = ? WHERE id = ?", args: [approved ? 1 : 0, req.params.id] });
  res.json({ message: "User status updated" });
});

router.patch("/:id/role", authMiddleware, adminOnly, async (req, res) => {
  const { role } = req.body;
  if (!["admin", "clipper"].includes(role)) return res.status(400).json({ error: "Invalid role" });
  await db.execute({ sql: "UPDATE users SET role = ? WHERE id = ?", args: [role, req.params.id] });
  res.json({ message: "Role updated" });
});

router.post("/invite", authMiddleware, adminOnly, async (req, res) => {
  const { email, name, role } = req.body;
  if (!email || !name) return res.status(400).json({ error: "Email and name required" });
  const existing = await db.execute({ sql: "SELECT id FROM users WHERE email = ?", args: [email] });
  if (existing.rows.length) return res.status(400).json({ error: "Email already exists" });
  const tempPass = await bcrypt.hash("changeme123", 10);
  try {
    await db.execute({ sql: "INSERT INTO users (email, password, name, role, approved) VALUES (?, ?, ?, ?, 1)", args: [email, tempPass, name, role || "clipper"] });
    res.json({ message: `User invited. They can register with ${email} and set their own password.` });
  } catch {
    res.status(500).json({ error: "Could not invite user" });
  }
});

// Admin resets a user's password. Optionally pass { password }; otherwise one is
// generated. Returns the new plaintext password so the admin can share it.
router.patch("/:id/password", authMiddleware, adminOnly, async (req, res) => {
  let { password } = req.body;
  if (!password) {
    // Generate a readable random password, e.g. "ct-7f3a9c2b"
    password = "ct-" + Math.random().toString(36).slice(2, 10);
  }
  if (password.length < 6) return res.status(400).json({ error: "Password must be at least 6 characters" });
  try {
    const result = await db.execute({ sql: "SELECT id FROM users WHERE id = ?", args: [req.params.id] });
    if (!result.rows.length) return res.status(404).json({ error: "User not found" });
    const hashed = await bcrypt.hash(password, 10);
    await db.execute({ sql: "UPDATE users SET password = ? WHERE id = ?", args: [hashed, req.params.id] });
    res.json({ message: "Password reset", password });
  } catch {
    res.status(500).json({ error: "Could not reset password" });
  }
});

router.delete("/:id", authMiddleware, adminOnly, async (req, res) => {
  await db.execute({ sql: "DELETE FROM users WHERE id = ?", args: [req.params.id] });
  res.json({ message: "User deleted" });
});

module.exports = router;
