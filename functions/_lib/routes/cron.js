import { Hono } from "hono";
import { runTracker } from "../services/viewTracker.js";
import { runBackup, buildEncryptedBlob, getBackupStatus, runRestoreLatest } from "../services/backup.js";
import { authMiddleware, adminOnly } from "../middleware/auth.js";

const router = new Hono();

// Protected endpoint to refresh views (and run the daily backup).
// Auth (any of): GitHub Actions' "Authorization: Bearer <CRON_SECRET>" header,
// an "x-cron-key" header, or a ?key=... query param. Set CRON_SECRET in env.
router.get("/track", async (c) => {
  const secret = c.env.CRON_SECRET;

  // If CRON_SECRET is set, validate the caller; otherwise trust the invocation.
  if (secret) {
    const bearer = (c.req.header("authorization") || "").replace(/^Bearer\s+/i, "");
    const provided = bearer || c.req.header("x-cron-key") || c.req.query("key");
    if (provided !== secret) {
      return c.json({ error: "Unauthorized" }, 401);
    }
  }

  const db = c.get("db");
  const result = await runTracker(db, c.env);
  // Fold the daily backup into the one cron hit so there's only ever one
  // scheduled job to manage. Best-effort — a backup failure never fails tracking.
  const backup = await runBackup(db, c.env).catch((e) => ({ ok: false, error: e.message }));
  return c.json({ ok: true, ...result, backup });
});

// Admin: backup status (configured? last run + counts) for the admin panel.
router.get("/backup/status", authMiddleware, adminOnly, async (c) => {
  return c.json(await getBackupStatus(c.get("db"), c.env));
});

// Admin: run a backup on demand.
router.post("/backup", authMiddleware, adminOnly, async (c) => {
  const result = await runBackup(c.get("db"), c.env);
  return c.json(result, result.ok ? 200 : 500);
});

// Admin: restore the whole database from the latest backup. Guarded — the caller
// must send { confirm: "RESTORE" } so a stray click can never wipe live data.
router.post("/backup/restore-latest", authMiddleware, adminOnly, async (c) => {
  const body = await c.req.json().catch(() => ({}));
  if (body?.confirm !== "RESTORE") {
    return c.json({ error: 'Confirmation required — send { "confirm": "RESTORE" }.' }, 400);
  }
  try {
    const result = await runRestoreLatest(c.get("db"), c.env);
    return c.json(result);
  } catch (err) {
    return c.json({ error: err.message }, 500);
  }
});

// Admin: download a fresh encrypted backup blob (decrypt later with BACKUP_SECRET).
router.get("/backup/download", authMiddleware, adminOnly, async (c) => {
  try {
    const blob = await buildEncryptedBlob(c.get("db"), c.env);
    const date = new Date().toISOString().slice(0, 10);
    return new Response(blob, {
      headers: {
        "Content-Type": "application/octet-stream",
        "Content-Disposition": `attachment; filename="backup-${date}.enc"`,
      },
    });
  } catch (err) {
    return c.json({ error: err.message }, 500);
  }
});

export default router;
