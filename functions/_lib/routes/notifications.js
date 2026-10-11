import { Hono } from "hono";
import { authMiddleware } from "../middleware/auth.js";

const router = new Hono();

// GET / — current user's latest notifications + unread count
router.get("/", authMiddleware, async (c) => {
  const db = c.get("db");
  const userId = c.get("user").id;
  const [list, unread] = await Promise.all([
    db.execute({
      sql: "SELECT id, type, title, body, link, read, created_at FROM notifications WHERE user_id = ? ORDER BY id DESC LIMIT 50",
      args: [userId],
    }),
    db.execute({
      sql: "SELECT COUNT(*) AS n FROM notifications WHERE user_id = ? AND read = 0",
      args: [userId],
    }),
  ]);
  return c.json({ notifications: list.rows, unread: Number(unread.rows[0]?.n || 0) });
});

// PATCH /read — mark all read, or one when { id } is passed
router.patch("/read", authMiddleware, async (c) => {
  const db = c.get("db");
  const userId = c.get("user").id;
  const body = await c.req.json().catch(() => ({}));
  if (body && body.id) {
    await db.execute({
      sql: "UPDATE notifications SET read = 1 WHERE id = ? AND user_id = ?",
      args: [body.id, userId],
    });
  } else {
    await db.execute({
      sql: "UPDATE notifications SET read = 1 WHERE user_id = ? AND read = 0",
      args: [userId],
    });
  }
  return c.json({ message: "Marked read" });
});

// GET /vapid-public-key — public key the browser needs to subscribe to push
router.get("/vapid-public-key", authMiddleware, (c) => {
  return c.json({ key: c.env.VAPID_PUBLIC_KEY || "" });
});

// POST /subscribe — store/refresh this device's push subscription
router.post("/subscribe", authMiddleware, async (c) => {
  const db = c.get("db");
  const { endpoint, keys } = await c.req.json().catch(() => ({}));
  if (!endpoint || !keys?.p256dh || !keys?.auth)
    return c.json({ error: "Invalid subscription" }, 400);
  try {
    // endpoint is UNIQUE — re-point it to the current user on conflict.
    await db.execute({
      sql: `INSERT INTO push_subscriptions (user_id, endpoint, p256dh, auth) VALUES (?, ?, ?, ?)
            ON CONFLICT(endpoint) DO UPDATE SET user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth`,
      args: [c.get("user").id, endpoint, keys.p256dh, keys.auth],
    });
    return c.json({ ok: true });
  } catch (err) {
    return c.json({ error: "Could not save subscription" }, 500);
  }
});

export default router;
