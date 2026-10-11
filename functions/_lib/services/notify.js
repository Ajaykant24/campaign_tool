import { sendWebPush } from "./webPush.js";

// Best-effort push to all of a user's subscriptions. Removes dead ones.
async function sendPush(db, env, userId, payload) {
  if (!env.VAPID_PRIVATE_KEY_JWK) return; // push not configured — in-app notifications still work
  let subs;
  try {
    subs = await db.execute({
      sql: "SELECT id, endpoint, p256dh, auth FROM push_subscriptions WHERE user_id = ?",
      args: [userId],
    });
  } catch (_) { return; }

  const data = {
    title: payload.title || "Campaign",
    body: payload.body || "",
    link: payload.link || "/",
  };

  // Bound each send so a slow/unreachable push service can't hang the response.
  const withTimeout = (p, ms) =>
    Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error("push timeout")), ms))]);

  await Promise.all(subs.rows.map(async (s) => {
    try {
      const result = await withTimeout(
        sendWebPush({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, data, env),
        8000
      );
      // 404/410 → subscription is gone; clean it up.
      if (result.status === 404 || result.status === 410) {
        db.execute({ sql: "DELETE FROM push_subscriptions WHERE id = ?", args: [s.id] }).catch(() => {});
      }
    } catch (_) {}
  }));
}

// Create one in-app notification for a user, then fire a push (best-effort).
// Only an active account (approved, not banned) ever gets one — a pending
// clipper can't log in to see it anyway, and a banned one should get
// absolutely nothing from the app ever again.
export async function createNotification(db, env, userId, { type = "info", title, body = "", link = "" }) {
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
  // Await the push so it completes within this request — an un-awaited send
  // never gets a chance to finish once the Worker's response is sent.
  // Errors are swallowed; in-app already succeeded.
  try {
    await sendPush(db, env, userId, { title, body, link });
  } catch (_) {}
}

export async function notifyMany(db, env, userIds, payload) {
  await Promise.all((userIds || []).map((id) => createNotification(db, env, id, payload)));
}

// Notify every user with a given role (e.g. 'clipper' or 'admin') IN ONE ORG.
// orgId is required — without it this would broadcast across every
// organization (e.g. a campaign created in one org notifying every other
// org's clippers too), so every caller must pass the org the action happened in.
export async function notifyRole(db, env, role, payload, orgId) {
  try {
    const res = await db.execute({ sql: "SELECT id FROM users WHERE role = ? AND org_id = ?", args: [role, orgId] });
    await notifyMany(db, env, res.rows.map((r) => r.id), payload);
  } catch (err) {
    console.error("notifyRole error:", err.message);
  }
}

export { sendPush };
