const express = require("express");
const router = express.Router();
const { db } = require("../db");
const { authMiddleware, adminOnly } = require("../middleware/auth");

router.get("/", authMiddleware, async (req, res) => {
  const result = await db.execute(`
    SELECT c.id, c.name, c.description, c.cpm, c.flat_rate, c.payment_type,
      c.max_payout, c.min_views, c.cover_image, c.status, c.created_at, c.approval_type,
      COUNT(s.id) as total_submissions,
      SUM(CASE WHEN s.status='approved' THEN 1 ELSE 0 END) as approved_count,
      SUM(CASE WHEN s.status='approved' THEN s.views ELSE 0 END) as total_views,
      SUM(CASE WHEN s.status='approved' THEN
        CASE WHEN c.min_views > 0 AND s.views < c.min_views THEN 0
        WHEN c.payment_type='flat' THEN c.flat_rate
        ELSE c.cpm * s.views / 1000.0 END
      ELSE 0 END) as total_earned,
      COUNT(DISTINCT s.clipper_id) as total_clippers
    FROM campaigns c
    LEFT JOIN submissions s ON c.id = s.campaign_id
    GROUP BY c.id
    ORDER BY c.created_at DESC`);
  res.json(result.rows);
});

router.get("/:id", authMiddleware, async (req, res) => {
  const result = await db.execute({ sql: "SELECT * FROM campaigns WHERE id = ?", args: [req.params.id] });
  if (!result.rows.length) return res.status(404).json({ error: "Campaign not found" });
  res.json(result.rows[0]);
});

router.post("/", authMiddleware, adminOnly, async (req, res) => {
  const { name, description, cpm, flat_rate, payment_type, max_payout, min_views, cover_image, status, approval_type } = req.body;
  if (!name) return res.status(400).json({ error: "Campaign name required" });
  if (payment_type === "flat" && !flat_rate) return res.status(400).json({ error: "Flat rate required" });
  if (payment_type !== "flat" && !cpm) return res.status(400).json({ error: "CPM rate required" });

  const result = await db.execute({
    sql: `INSERT INTO campaigns (name, description, cpm, flat_rate, payment_type, max_payout, min_views, cover_image, status, approval_type, created_by)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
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
      req.user.id,
    ],
  });
  res.json({ id: Number(result.lastInsertRowid), message: "Campaign created" });
});

router.patch("/:id", authMiddleware, adminOnly, async (req, res) => {
  const { name, description, cpm, flat_rate, payment_type, max_payout, min_views, cover_image, status, approval_type } = req.body;
  await db.execute({
    sql: `UPDATE campaigns SET
      name=COALESCE(?,name), description=COALESCE(?,description),
      cpm=COALESCE(?,cpm), flat_rate=COALESCE(?,flat_rate),
      payment_type=COALESCE(?,payment_type),
      max_payout=COALESCE(?,max_payout), min_views=COALESCE(?,min_views),
      cover_image=COALESCE(?,cover_image), status=COALESCE(?,status),
      approval_type=COALESCE(?,approval_type)
      WHERE id=?`,
    args: [
      name || null, description || null,
      cpm ? parseFloat(cpm) : null, flat_rate !== undefined ? parseFloat(flat_rate) : null,
      payment_type || null,
      max_payout !== undefined ? parseFloat(max_payout) : null,
      min_views !== undefined ? parseInt(min_views) : null,
      cover_image !== undefined ? cover_image : null,
      status || null,
      approval_type || null,
      req.params.id,
    ],
  });
  res.json({ message: "Campaign updated" });
});

router.delete("/:id", authMiddleware, adminOnly, async (req, res) => {
  await db.execute({ sql: "DELETE FROM campaigns WHERE id = ?", args: [req.params.id] });
  res.json({ message: "Campaign deleted" });
});

module.exports = router;
