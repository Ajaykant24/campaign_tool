const express = require("express");
const router = express.Router();
const { runTracker } = require("../services/viewTracker");

// Protected endpoint for the Hostinger cron job to refresh views.
// Auth: pass the secret as ?key=... or an "x-cron-key" header.
// Set CRON_SECRET in the Node.js app env vars.
router.get("/track", async (req, res) => {
  const secret = process.env.CRON_SECRET;
  if (!secret) {
    return res.status(503).json({ error: "CRON_SECRET not configured" });
  }

  const provided = req.get("x-cron-key") || req.query.key;
  if (provided !== secret) {
    return res.status(401).json({ error: "Unauthorized" });
  }

  const result = await runTracker();
  res.json({ ok: true, ...result });
});

module.exports = router;
