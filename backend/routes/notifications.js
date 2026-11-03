const express = require("express");
const router = express.Router();
const { db } = require("../db");
const { authMiddleware } = require("../middleware/auth");

// GET / — current user's latest notifications + unread count
router.get("/", authMiddleware, async (req, res) => {
  const [list, unread] = await Promise.all([
    db.execute({
      sql: "SELECT id, type, title, body, link, read, created_at FROM notifications WHERE user_id = ? ORDER BY id DESC LIMIT 50",
      args: [req.user.id],
    }),
    db.execute({
      sql: "SELECT COUNT(*) AS n FROM notifications WHERE user_id = ? AND read = 0",
      args: [req.user.id],
    }),
  ]);
  res.json({ notifications: list.rows, unread: Number(unread.rows[0]?.n || 0) });
});

// PATCH /read — mark all read, or one when { id } is passed
router.patch("/read", authMiddleware, async (req, res) => {
  if (req.body && req.body.id) {
    await db.execute({
      sql: "UPDATE notifications SET read = 1 WHERE id = ? AND user_id = ?",
      args: [req.body.id, req.user.id],
    });
  } else {
    await db.execute({
      sql: "UPDATE notifications SET read = 1 WHERE user_id = ? AND read = 0",
      args: [req.user.id],
    });
  }
  res.json({ message: "Marked read" });
});

// GET /vapid-public-key — public key the browser needs to subscribe to push.
// Fixed for the life of a deployment (it comes straight from an env var), so
// unlike the rest of /api it's safe to let the browser cache it instead of
// re-fetching on every push-subscribe attempt.
router.get("/vapid-public-key", authMiddleware, (req, res) => {
  res.set("Cache-Control", "private, max-age=3600");
  res.json({ key: process.env.VAPID_PUBLIC_KEY || "" });
});

// POST /subscribe — store/refresh this device's push subscription
router.post("/subscribe", authMiddleware, async (req, res) => {
  const { endpoint, keys } = req.body || {};
  if (!endpoint || !keys?.p256dh || !keys?.auth)
    return res.status(400).json({ error: "Invalid subscription" });
  try {
    // endpoint is UNIQUE — re-point it to the current user on conflict.
    await db.execute({
      sql: `INSERT INTO push_subscriptions (user_id, endpoint, p256dh, auth) VALUES (?, ?, ?, ?)
            ON CONFLICT(endpoint) DO UPDATE SET user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth`,
      args: [req.user.id, endpoint, keys.p256dh, keys.auth],
    });
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: "Could not save subscription" });
  }
});

module.exports = router;
