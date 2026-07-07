const express = require("express");
const router = express.Router();
const { runTracker } = require("../services/viewTracker");
const { runBackup, buildEncryptedBlob, getBackupStatus, runRestoreLatest } = require("../services/backup");
const { authMiddleware, adminOnly } = require("../middleware/auth");

// Protected endpoint to refresh views (and run the daily backup).
// Auth (any of): Vercel Cron's "Authorization: Bearer <CRON_SECRET>" header,
// an "x-cron-key" header, or a ?key=... query param. Set CRON_SECRET in env.
router.get("/track", async (req, res) => {
  const secret = process.env.CRON_SECRET;

  // If CRON_SECRET is set, validate the caller; otherwise trust Vercel's cron invocation
  if (secret) {
    const bearer = (req.get("authorization") || "").replace(/^Bearer\s+/i, "");
    const provided = bearer || req.get("x-cron-key") || req.query.key;
    if (provided !== secret) {
      return res.status(401).json({ error: "Unauthorized" });
    }
  }

  const result = await runTracker();
  // Fold the daily backup into the single Vercel Hobby cron so we stay within
  // the one-cron limit. Best-effort — a backup failure never fails tracking.
  const backup = await runBackup().catch((e) => ({ ok: false, error: e.message }));
  res.json({ ok: true, ...result, backup });
});

// Admin: backup status (configured? last run + counts) for the admin panel.
router.get("/backup/status", authMiddleware, adminOnly, async (req, res) => {
  res.json(await getBackupStatus());
});

// Admin: run a backup on demand.
router.post("/backup", authMiddleware, adminOnly, async (req, res) => {
  const result = await runBackup();
  res.status(result.ok ? 200 : 500).json(result);
});

// Admin: restore the whole database from the latest backup. Guarded — the caller
// must send { confirm: "RESTORE" } so a stray click can never wipe live data.
router.post("/backup/restore-latest", authMiddleware, adminOnly, async (req, res) => {
  if (req.body?.confirm !== "RESTORE") {
    return res.status(400).json({ error: 'Confirmation required — send { "confirm": "RESTORE" }.' });
  }
  try {
    const result = await runRestoreLatest();
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Admin: download a fresh encrypted backup blob (decrypt later with BACKUP_SECRET).
router.get("/backup/download", authMiddleware, adminOnly, async (req, res) => {
  try {
    const blob = await buildEncryptedBlob();
    const date = new Date().toISOString().slice(0, 10);
    res.setHeader("Content-Type", "application/octet-stream");
    res.setHeader("Content-Disposition", `attachment; filename="backup-${date}.enc"`);
    res.send(blob);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
