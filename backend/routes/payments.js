const express = require("express");
const router = express.Router();
const { db } = require("../db");
const { authMiddleware, adminOnly } = require("../middleware/auth");
const { syncCampaignAutoPayments } = require("../services/paymentSync");

// GET /payments — clippers see own records; admins see all (filter by ?clipper_id=)
router.get("/", authMiddleware, async (req, res) => {
  const isAdmin = req.user.role === "admin";
  let sql, args;

  if (isAdmin) {
    const clipperId = req.query.clipper_id;
    if (clipperId) {
      sql = `SELECT pr.*, u.name as clipper_name, u.email as clipper_email
             FROM payment_records pr JOIN users u ON pr.clipper_id = u.id
             WHERE pr.clipper_id = ? ORDER BY pr.created_at DESC`;
      args = [clipperId];
    } else {
      sql = `SELECT pr.*, u.name as clipper_name, u.email as clipper_email
             FROM payment_records pr JOIN users u ON pr.clipper_id = u.id
             ORDER BY pr.created_at DESC`;
      args = [];
    }
  } else {
    sql = `SELECT pr.*, u.name as clipper_name, u.email as clipper_email
           FROM payment_records pr JOIN users u ON pr.clipper_id = u.id
           WHERE pr.clipper_id = ? ORDER BY pr.created_at DESC`;
    args = [req.user.id];
  }

  const result = await db.execute({ sql, args });
  res.json(result.rows);
});

// POST /payments — admin creates a record
router.post("/", authMiddleware, adminOnly, async (req, res) => {
  const { clipper_id, campaign_name, views, cpm, earning, note } = req.body;
  if (!clipper_id) return res.status(400).json({ error: "clipper_id required" });
  if (!campaign_name) return res.status(400).json({ error: "campaign_name required" });
  if (earning === undefined || earning === null || earning === "") return res.status(400).json({ error: "earning required" });

  const result = await db.execute({
    sql: `INSERT INTO payment_records (clipper_id, campaign_name, views, cpm, earning, status, note)
          VALUES (?, ?, ?, ?, ?, 'pending', ?)`,
    args: [
      parseInt(clipper_id),
      campaign_name,
      parseInt(views || 0),
      parseFloat(cpm || 0),
      parseFloat(earning),
      note || "",
    ],
  });
  res.json({ id: Number(result.lastInsertRowid), message: "Payment record created" });
});

// PATCH /payments/:id — admin updates a record
router.patch("/:id", authMiddleware, adminOnly, async (req, res) => {
  const { status, campaign_name, views, cpm, earning, note } = req.body;

  try {
    // Load the record first so we can settle its clips on auto records.
    const before = await db.execute({ sql: "SELECT * FROM payment_records WHERE id = ?", args: [req.params.id] });
    if (!before.rows.length) return res.status(404).json({ error: "Payment record not found" });
    const rec = before.rows[0];

    await db.execute({
      sql: `UPDATE payment_records SET
              campaign_name = COALESCE(?, campaign_name),
              views = COALESCE(?, views),
              cpm = COALESCE(?, cpm),
              earning = COALESCE(?, earning),
              status = COALESCE(?, status),
              note = COALESCE(?, note),
              completed_at = CASE WHEN ? = 'completed' THEN CURRENT_TIMESTAMP ELSE completed_at END
            WHERE id = ?`,
      args: [
        campaign_name || null,
        views !== undefined && views !== "" ? parseInt(views) : null,
        cpm !== undefined && cpm !== "" ? parseFloat(cpm) : null,
        earning !== undefined && earning !== "" ? parseFloat(earning) : null,
        status || null,
        note !== undefined ? note : null,
        status || "",
        req.params.id,
      ],
    });

    // Settlement for auto records: completing one marks its clips paid (so they
    // leave the pending pool and the record freezes); reopening reverses that.
    if (rec.source === "auto" && rec.campaign_id && status && status !== rec.status) {
      if (status === "completed") {
        await db.execute({
          sql: `UPDATE submissions SET payment_status = 'paid', paid_at = CURRENT_TIMESTAMP
                WHERE campaign_id = ? AND clipper_id = ? AND status = 'approved' AND payment_status = 'unpaid'`,
          args: [rec.campaign_id, rec.clipper_id],
        });
      } else if (rec.status === "completed") {
        // Reopening a settled record — return its clips to the unpaid pool.
        await db.execute({
          sql: `UPDATE submissions SET payment_status = 'unpaid', paid_at = NULL
                WHERE campaign_id = ? AND clipper_id = ? AND status = 'approved' AND payment_status = 'paid'`,
          args: [rec.campaign_id, rec.clipper_id],
        });
      }
      syncCampaignAutoPayments(Number(rec.campaign_id)).catch(() => {});
    }

    res.json({ message: "Payment record updated" });
  } catch (err) {
    console.error("PATCH /payments/:id error:", err.message);
    res.status(500).json({ error: err.message || "Failed to update payment record" });
  }
});

// DELETE /payments/:id — admin deletes a record
router.delete("/:id", authMiddleware, adminOnly, async (req, res) => {
  await db.execute({ sql: "DELETE FROM payment_records WHERE id = ?", args: [req.params.id] });
  res.json({ message: "Payment record deleted" });
});

module.exports = router;
