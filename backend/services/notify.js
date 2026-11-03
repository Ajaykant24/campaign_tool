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

  // Bound each send so a slow/unreachable push service can't hang the response.
  const withTimeout = (p, ms) =>
    Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error("push timeout")), ms))]);

  await Promise.all(subs.rows.map(async (s) => {
    try {
      await withTimeout(
        webpush.sendNotification(
          { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
          data,
          // High urgency tells the push service (and the OS on the phone) to
          // wake the device and deliver this right away instead of batching
          // it for later — without this, "normal" urgency pushes can sit
          // for a while on a phone in Doze/low-power mode before showing up.
          { urgency: "high", TTL: 86400 }
        ),
        8000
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
// Only an active account (approved, not banned) ever gets one — a pending
// clipper can't log in to see it anyway, and a banned one should get
// absolutely nothing from the app ever again.
async function createNotification(userId, { type = "info", title, body = "", link = "" }) {
  if (!userId || !title) return;
  try {
    const u = await db.execute({ sql: "SELECT approved, banned FROM users WHERE id = ?", args: [userId] });
    if (!u.rows.length || !u.rows[0].approved || u.rows[0].banned) return;
  } catch (_) { return; }
  try {
    await db.execute({
      sql: "INSERT INTO notifications (user_id, type, title, body, link) VALUES (?, ?, ?, ?, ?)",
      args: [userId, type, title, body, link],
    });
  } catch (err) {
    console.error("createNotification error:", err.message);
    return;
  }
  // Await the push so it completes within this serverless invocation — an
  // un-awaited send gets frozen when the function returns and only goes out
  // (late) on the next thaw. Errors are swallowed; in-app already succeeded.
  try {
    await sendPush(userId, { title, body, link });
  } catch (_) {}
}

async function notifyMany(userIds, payload) {
  await Promise.all((userIds || []).map((id) => createNotification(id, payload)));
}

// Notify every user with a given role (e.g. 'clipper' or 'admin') IN ONE ORG.
// orgId is required — without it this would broadcast across every
// organization (e.g. a campaign created in one org notifying every other
// org's clippers too), so every caller must pass the org the action happened in.
async function notifyRole(role, payload, orgId) {
  try {
    const res = await db.execute({ sql: "SELECT id FROM users WHERE role = ? AND org_id = ?", args: [role, orgId] });
    await notifyMany(res.rows.map((r) => r.id), payload);
  } catch (err) {
    console.error("notifyRole error:", err.message);
  }
}

module.exports = { createNotification, notifyMany, notifyRole, sendPush };
