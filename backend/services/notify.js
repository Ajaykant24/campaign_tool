const { db } = require("../db");

// Web push is optional — only active when VAPID keys are configured. In-app
// notifications always work regardless.
let webpush = null;
let pushEnabled = false;
try {
  webpush = require("web-push");
  const pub = process.env.VAPID_PUBLIC_KEY;
  const priv = process.env.VAPID_PRIVATE_KEY;
  if (pub && priv) {
    webpush.setVapidDetails(process.env.VAPID_SUBJECT || "mailto:admin@campaign.tool", pub, priv);
    pushEnabled = true;
  }
} catch (_) {
  // web-push not installed — in-app notifications still function.
}

// Best-effort push to all of a user's subscriptions. Removes dead ones.
async function sendPush(userId, payload) {
  if (!pushEnabled) return;
  let subs;
  try {
    subs = await db.execute({
      sql: "SELECT id, endpoint, p256dh, auth FROM push_subscriptions WHERE user_id = ?",
      args: [userId],
    });
  } catch (_) { return; }

  const data = JSON.stringify({
    title: payload.title || "Campaign",
    body: payload.body || "",
    link: payload.link || "/",
  });

  await Promise.all(subs.rows.map(async (s) => {
    try {
      await webpush.sendNotification(
        { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
        data
      );
    } catch (err) {
      // 404/410 → subscription is gone; clean it up.
      if (err.statusCode === 404 || err.statusCode === 410) {
        db.execute({ sql: "DELETE FROM push_subscriptions WHERE id = ?", args: [s.id] }).catch(() => {});
      }
    }
  }));
}

// Create one in-app notification for a user, then fire a push (best-effort).
async function createNotification(userId, { type = "info", title, body = "", link = "" }) {
  if (!userId || !title) return;
  try {
    await db.execute({
      sql: "INSERT INTO notifications (user_id, type, title, body, link) VALUES (?, ?, ?, ?, ?)",
      args: [userId, type, title, body, link],
    });
  } catch (err) {
    console.error("createNotification error:", err.message);
    return;
  }
  sendPush(userId, { title, body, link }).catch(() => {});
}

async function notifyMany(userIds, payload) {
  await Promise.all((userIds || []).map((id) => createNotification(id, payload)));
}

// Notify every user with a given role (e.g. 'clipper' or 'admin').
async function notifyRole(role, payload) {
  try {
    const res = await db.execute({ sql: "SELECT id FROM users WHERE role = ?", args: [role] });
    await notifyMany(res.rows.map((r) => r.id), payload);
  } catch (err) {
    console.error("notifyRole error:", err.message);
  }
}

module.exports = { createNotification, notifyMany, notifyRole, sendPush };
