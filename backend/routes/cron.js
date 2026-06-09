const express = require("express");
const router = express.Router();
const { runTracker } = require("../services/viewTracker");

// Protected endpoint to refresh views.
// Auth (any of): Vercel Cron's "Authorization: Bearer <CRON_SECRET>" header,
// an "x-cron-key" header, or a ?key=... query param. Set CRON_SECRET in env.
router.get("/track", async (req, res) => {
  const secret = process.env.CRON_SECRET;
  if (!secret) {
    return res.status(503).json({ error: "CRON_SECRET not configured" });
  }

  const bearer = (req.get("authorization") || "").replace(/^Bearer\s+/i, "");
  const provided = bearer || req.get("x-cron-key") || req.query.key;
  if (provided !== secret) {
    return res.status(401).json({ error: "Unauthorized" });
  }

  const result = await runTracker();
  res.json({ ok: true, ...result });
});

module.exports = router;
