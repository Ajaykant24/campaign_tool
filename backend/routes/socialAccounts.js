const express = require("express");
const router = express.Router();
const { db } = require("../db");
const { authMiddleware } = require("../middleware/auth");
const { testGraphToken, fetchInstagramBio } = require("../services/viewFetcher");

// A short, unmistakable code the user pastes into their IG bio to prove ownership.
const genCode = () => "clip-" + Math.floor(100000 + Math.random() * 900000);

// GET /social-accounts — current user's accounts; admin can pass ?user_id=
router.get("/", authMiddleware, async (req, res) => {
  const userId = req.user.role === "admin" && req.query.user_id
    ? req.query.user_id
    : req.user.id;
  const result = await db.execute({
    sql: `SELECT id, user_id, platform, username, ig_user_id, created_at, verified, verify_code,
            CASE WHEN access_token != '' THEN 1 ELSE 0 END as has_token
          FROM social_accounts WHERE user_id = ? ORDER BY created_at ASC`,
    args: [userId],
  });
  res.json(result.rows);
});

// POST /social-accounts — add an account (admin can specify user_id for another user)
router.post("/", authMiddleware, async (req, res) => {
  const { platform = "instagram", username, access_token = "", ig_user_id = "" } = req.body;
  if (!username) return res.status(400).json({ error: "Username is required" });
  const clean = username.replace(/^@/, "").trim().toLowerCase();
  if (!clean) return res.status(400).json({ error: "Invalid username" });
  const targetUserId = req.user.role === "admin" && req.body.user_id ? req.body.user_id : req.user.id;
  const verifyCode = genCode();
  try {
    const result = await db.execute({
      sql: "INSERT INTO social_accounts (user_id, platform, username, access_token, ig_user_id, verified, verify_code) VALUES (?, ?, ?, ?, ?, 0, ?)",
      args: [targetUserId, platform, clean, access_token, ig_user_id, verifyCode],
    });
    res.json({ id: Number(result.lastInsertRowid), verify_code: verifyCode, verified: 0, message: "Account added — verify it to start submitting" });
  } catch (err) {
    if (err.message?.includes("UNIQUE"))
      return res.status(400).json({ error: "This account is already linked" });
    res.status(500).json({ error: "Could not add account" });
  }
});

// POST /social-accounts/:id/verify — read the IG bio and confirm the code is present
router.post("/:id/verify", authMiddleware, async (req, res) => {
  const existing = await db.execute({
    sql: "SELECT user_id, username, verified, verify_code FROM social_accounts WHERE id = ?",
    args: [req.params.id],
  });
  if (!existing.rows.length) return res.status(404).json({ error: "Not found" });
  const acct = existing.rows[0];
  if (req.user.role !== "admin" && Number(acct.user_id) !== req.user.id)
    return res.status(403).json({ error: "Forbidden" });
  if (Number(acct.verified) === 1) return res.json({ ok: true, verified: true, message: "Already verified" });

  const code = acct.verify_code;
  if (!code) return res.json({ ok: false, error: "No verification code on this account. Remove and re-add it." });

  const { bio, error } = await fetchInstagramBio(acct.username);
  if (bio === null) return res.json({ ok: false, error });

  if (bio.toLowerCase().includes(String(code).toLowerCase())) {
    await db.execute({ sql: "UPDATE social_accounts SET verified = 1 WHERE id = ?", args: [req.params.id] });
    return res.json({ ok: true, verified: true, message: "Verified! You can remove the code from your bio now." });
  }
  return res.json({ ok: false, error: `Code not found in @${acct.username}'s bio yet. Paste "${code}" into the bio and try again (give Instagram a minute to update).` });
});

// PATCH /social-accounts/:id — update token / ig_user_id (owner or admin)
router.patch("/:id", authMiddleware, async (req, res) => {
  const existing = await db.execute({
    sql: "SELECT user_id FROM social_accounts WHERE id = ?",
    args: [req.params.id],
  });
  if (!existing.rows.length) return res.status(404).json({ error: "Not found" });
  if (req.user.role !== "admin" && Number(existing.rows[0].user_id) !== req.user.id)
    return res.status(403).json({ error: "Forbidden" });
  const { access_token = "", ig_user_id = "" } = req.body;
  await db.execute({
    sql: "UPDATE social_accounts SET access_token = ?, ig_user_id = ? WHERE id = ?",
    args: [access_token, ig_user_id, req.params.id],
  });
  res.json({ message: "Updated" });
});

// POST /social-accounts/:id/test — verify the saved Graph API token works (owner or admin)
router.post("/:id/test", authMiddleware, async (req, res) => {
  const existing = await db.execute({
    sql: "SELECT user_id, username, access_token, ig_user_id FROM social_accounts WHERE id = ?",
    args: [req.params.id],
  });
  if (!existing.rows.length) return res.status(404).json({ error: "Not found" });
  const acct = existing.rows[0];
  if (req.user.role !== "admin" && Number(acct.user_id) !== req.user.id)
    return res.status(403).json({ error: "Forbidden" });
  if (!acct.access_token) return res.json({ ok: false, error: "No token saved for this account yet." });

  const result = await testGraphToken(acct.access_token, acct.ig_user_id);
  res.json(result);
});

// DELETE /social-accounts/:id (owner or admin)
router.delete("/:id", authMiddleware, async (req, res) => {
  const existing = await db.execute({
    sql: "SELECT user_id FROM social_accounts WHERE id = ?",
    args: [req.params.id],
  });
  if (!existing.rows.length) return res.status(404).json({ error: "Not found" });
  if (req.user.role !== "admin" && Number(existing.rows[0].user_id) !== req.user.id)
    return res.status(403).json({ error: "Forbidden" });
  await db.execute({ sql: "DELETE FROM social_accounts WHERE id = ?", args: [req.params.id] });
  res.json({ message: "Account removed" });
});

module.exports = router;
