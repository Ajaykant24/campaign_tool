const express = require("express");
const router = express.Router();
const { db } = require("../db");
const { authMiddleware, requirePermission } = require("../middleware/auth");
const isStaff = (req) => req.user.role === "admin" || req.user.role === "moderator";
const { createNotification } = require("../services/notify");

// GET /payments — clippers see own records; admins see all
// (filter by ?clipper_id= and/or ?campaign_id=). Rows are grouped by campaign,
// newest campaign first, so a campaign's clipper payments sit together instead
// of being interleaved by whenever each payment happened to be recorded.
router.get("/", authMiddleware, async (req, res) => {
  const isAdmin = isStaff(req);
  const clipperId = isAdmin ? req.query.clipper_id : req.user.id;
  const campaignId = isAdmin ? req.query.campaign_id : null;

  const conditions = [];
  const args = [];
  if (clipperId) { conditions.push("pr.clipper_id = ?"); args.push(clipperId); }
  if (campaignId) {
    // Some records have campaign_id NULL and are linked to a campaign only by
    // name (e.g. added via the "Custom / other…" free-text option) — same
    // fallback match already used for dedup detection below and in paymentSync.js.
    conditions.push(`(pr.campaign_id = ? OR (pr.campaign_id IS NULL AND LOWER(TRIM(pr.campaign_name)) = LOWER(TRIM((SELECT name FROM campaigns WHERE id = ?)))))`);
    args.push(campaignId, campaignId);
  }

  // Grouping by campaign only makes sense when browsing across clippers —
  // once scoped to one clipper, sort by payment recency like before (the
  // campaign-first sort put their oldest payment on top, which is confusing
  // for "when did I last pay this person").
  const orderBy = clipperId ? "pr.created_at DESC" : "c.created_at DESC, pr.created_at DESC";
  const sql = `SELECT pr.*, u.name as clipper_name, u.email as clipper_email
               FROM payment_records pr
               JOIN users u ON pr.clipper_id = u.id
               LEFT JOIN campaigns c ON pr.campaign_id = c.id
               ${conditions.length ? "WHERE " + conditions.join(" AND ") : ""}
               ORDER BY ${orderBy}`;

  const result = await db.execute({ sql, args });
  res.json(result.rows);
});

// POST /payments — admin creates a record (or updates the existing one for this
// campaign+clipper, so we never create a duplicate).
router.post("/", authMiddleware, requirePermission("payments"), async (req, res) => {
  const { clipper_id, campaign_name, views, cpm, earning, note } = req.body;
  if (!clipper_id) return res.status(400).json({ error: "clipper_id required" });
  if (!campaign_name) return res.status(400).json({ error: "campaign_name required" });
  if (earning === undefined || earning === null || earning === "") return res.status(400).json({ error: "earning required" });

  const cid = parseInt(clipper_id);
  const campId = req.body.campaign_id ? parseInt(req.body.campaign_id) : null;
  const v = parseInt(views || 0);
  const c = parseFloat(cpm || 0);
  const e = parseFloat(earning);
  const n = note || "";

  // One payment per campaign+clipper: match by campaign_id when we have one,
  // otherwise by campaign_name (also catches legacy manual records with no id).
  // Name comparisons are case/whitespace-insensitive — "Campaign One" and
  // "campaign one " must be treated as the same campaign, otherwise a retyped
  // name with a stray space or different casing silently created a duplicate
  // record instead of updating the existing one.
  const existing = await db.execute(
    campId != null
      ? { sql: `SELECT id, status, earning FROM payment_records WHERE clipper_id = ?
                  AND (campaign_id = ? OR (campaign_id IS NULL AND LOWER(TRIM(campaign_name)) = LOWER(TRIM(?))))
                ORDER BY id DESC LIMIT 1`, args: [cid, campId, campaign_name] }
      : { sql: `SELECT id, status, earning FROM payment_records WHERE clipper_id = ? AND LOWER(TRIM(campaign_name)) = LOWER(TRIM(?))
                ORDER BY id DESC LIMIT 1`, args: [cid, campaign_name] }
  );

  // A COMPLETED payment means the clipper has already been paid — it must
  // never be silently overwritten by re-adding a payment for the same
  // campaign (e.g. with blank/zeroed fields), which would erase the real
  // paid amount. Route that case here instead: edit the record directly.
  if (existing.rows.length && existing.rows[0].status === "completed") {
    return res.status(409).json({
      error: `This clipper already has a COMPLETED payment of ₹${parseFloat(existing.rows[0].earning).toFixed(2)} for this campaign. Completed payments can't be changed by adding a new one — edit the existing record directly (pencil icon) if the amount needs to change.`,
      existingId: existing.rows[0].id,
    });
  }

  let recordId;
  let updated = false;
  if (existing.rows.length) {
    recordId = existing.rows[0].id;
    updated = true;
    await db.execute({
      sql: `UPDATE payment_records
            SET campaign_id = COALESCE(?, campaign_id), campaign_name = ?, views = ?, cpm = ?, earning = ?, note = ?,
                status = 'completed', completed_at = CURRENT_TIMESTAMP
            WHERE id = ?`,
      args: [campId, campaign_name, v, c, e, n, recordId],
    });
  } else {
    // Manually adding a payment means it's already been paid — create it as
    // completed immediately rather than requiring a separate mark-paid step.
    const result = await db.execute({
      sql: `INSERT INTO payment_records (clipper_id, campaign_id, campaign_name, source, views, cpm, earning, status, note, completed_at)
            VALUES (?, ?, ?, 'manual', ?, ?, ?, 'completed', ?, CURRENT_TIMESTAMP)`,
      args: [cid, campId, campaign_name, v, c, e, n],
    });
    recordId = Number(result.lastInsertRowid);
  }

  await createNotification(cid, {
    type: "payment",
    title: updated ? "Payment updated 💰" : "Payment added 💰",
    body: `₹${e.toFixed(2)} for ${campaign_name}`,
    link: "/settings/payments",
  }).catch(() => {});
  res.json({ id: recordId, updated, message: updated ? "Existing payment updated" : "Payment record created" });
});

// PATCH /payments/:id — admin updates a record
router.patch("/:id", authMiddleware, requirePermission("payments"), async (req, res) => {
  const { status, campaign_id, campaign_name, views, cpm, earning, note } = req.body;
  // Some callers (e.g. the User Detail panel's edit form) spread the raw DB
  // row into the request body, so a field can legitimately arrive as `null`
  // (e.g. campaign_id on a manual/freeform record with no linked campaign) —
  // not just missing or "". parseInt(null)/parseFloat(null) both produce NaN,
  // which the DB driver rejects outright ("Only finite numbers... can be
  // passed as arguments"), silently failing the save. Treat null the same as
  // "no update" (COALESCE keeps the existing value) rather than parsing it.
  const int = (v) => (v !== undefined && v !== null && v !== "" ? parseInt(v) : null);
  const num = (v) => (v !== undefined && v !== null && v !== "" ? parseFloat(v) : null);

  try {
    // Load the record first so we can settle its clips on auto records.
    const before = await db.execute({ sql: "SELECT * FROM payment_records WHERE id = ?", args: [req.params.id] });
    if (!before.rows.length) return res.status(404).json({ error: "Payment record not found" });
    const rec = before.rows[0];

    await db.execute({
      sql: `UPDATE payment_records SET
              campaign_id = COALESCE(?, campaign_id),
              campaign_name = COALESCE(?, campaign_name),
              views = COALESCE(?, views),
              cpm = COALESCE(?, cpm),
              earning = COALESCE(?, earning),
              status = COALESCE(?, status),
              note = COALESCE(?, note),
              completed_at = CASE WHEN ? = 'completed' THEN CURRENT_TIMESTAMP ELSE completed_at END
            WHERE id = ?`,
      args: [
        int(campaign_id),
        campaign_name || null,
        int(views),
        num(cpm),
        num(earning),
        status || null,
        note !== undefined ? note : null,
        status || "",
        req.params.id,
      ],
    });

    res.json({ message: "Payment record updated" });
  } catch (err) {
    console.error("PATCH /payments/:id error:", err.message);
    res.status(500).json({ error: err.message || "Failed to update payment record" });
  }
});

// DELETE /payments/:id — admin deletes a record
router.delete("/:id", authMiddleware, requirePermission("payments"), async (req, res) => {
  await db.execute({ sql: "DELETE FROM payment_records WHERE id = ?", args: [req.params.id] });
  res.json({ message: "Payment record deleted" });
});

module.exports = router;
