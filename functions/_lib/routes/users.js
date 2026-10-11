import { Hono } from "hono";
import bcrypt from "bcryptjs";
import { authMiddleware, adminOnly, requireStaff, requirePermission, PERM_AREAS, effectiveOrgId } from "../middleware/auth.js";

const router = new Hono();

// A moderator (non-admin) may only manage clipper accounts — never an admin or
// another moderator (prevents password-reset / delete privilege escalation).
async function targetIsProtected(c, targetId) {
  const user = c.get("user");
  if (user.role === "admin") return false;
  const t = await c.get("db").execute({ sql: "SELECT role FROM users WHERE id = ?", args: [targetId] });
  return t.rows.length ? t.rows[0].role !== "clipper" : false;
}
const protectedMsg = { error: "Moderators can only manage clipper accounts" };

// A target user must belong to this request's own org — otherwise staff in
// one organization could read/approve/reset-password/delete another org's
// users just by guessing an id. Returns true, or writes a 404 and returns false.
async function targetInOrg(c, targetId) {
  const t = await c.get("db").execute({ sql: "SELECT org_id FROM users WHERE id = ?", args: [targetId] });
  if (!t.rows.length || Number(t.rows[0].org_id) !== effectiveOrgId(c)) {
    return false;
  }
  return true;
}

router.get("/", authMiddleware, requireStaff, async (c) => {
  const result = await c.get("db").execute({
    sql: "SELECT id, email, name, role, approved, banned, ban_reason, permissions, created_at FROM users WHERE org_id = ? ORDER BY created_at DESC",
    args: [effectiveOrgId(c)],
  });
  return c.json(result.rows);
});

// GET/PATCH /me — any logged-in user reading/updating their OWN profile +
// payout method (name, avatar, UPI id, payout QR). Deliberately separate from
// the /:id admin routes below and whitelists only these four fields — never
// role/approved/permissions/email/password, so this can never be used to
// self-escalate. Registered before any /:id route so "me" can never be
// swallowed by a generic :id param.
router.get("/me", authMiddleware, async (c) => {
  const result = await c.get("db").execute({
    sql: "SELECT id, email, name, role, approved, avatar, upi_id, payout_qr, created_at FROM users WHERE id = ?",
    args: [c.get("user").id],
  });
  if (!result.rows.length) return c.json({ error: "User not found" }, 404);
  return c.json(result.rows[0]);
});

router.patch("/me", authMiddleware, async (c) => {
  const db = c.get("db");
  const { name, avatar, upi_id, payout_qr } = await c.req.json().catch(() => ({}));
  if (name !== undefined && !name.trim()) return c.json({ error: "Name can't be empty" }, 400);
  await db.execute({
    sql: `UPDATE users SET
            name = COALESCE(?, name),
            avatar = COALESCE(?, avatar),
            upi_id = COALESCE(?, upi_id),
            payout_qr = COALESCE(?, payout_qr)
          WHERE id = ?`,
    args: [
      name !== undefined ? name.trim() : null,
      avatar !== undefined ? avatar : null,
      upi_id !== undefined ? upi_id : null,
      payout_qr !== undefined ? payout_qr : null,
      c.get("user").id,
    ],
  });
  const result = await db.execute({
    sql: "SELECT id, email, name, role, approved, avatar, upi_id, payout_qr, created_at FROM users WHERE id = ?",
    args: [c.get("user").id],
  });
  return c.json(result.rows[0]);
});

// Full stats for a single user — submissions breakdown, per-campaign, payments
router.get("/:id/stats", authMiddleware, requireStaff, async (c) => {
  const db = c.get("db");
  const uid = c.req.param("id");
  if (!(await targetInOrg(c, uid))) return c.json({ error: "User not found" }, 404);

  const [userRes, campaignRes, subRes, payRes] = await Promise.all([
    db.execute({ sql: "SELECT id, email, name, role, approved, permissions, avatar, upi_id, payout_qr, created_at FROM users WHERE id = ?", args: [uid] }),
    db.execute({
      sql: `SELECT c.id as campaign_id, c.name as campaign_name, c.payment_type, c.cpm, c.flat_rate, c.min_views,
              COUNT(s.id) as total_submissions,
              SUM(CASE WHEN s.status='approved' THEN 1 ELSE 0 END) as approved,
              SUM(CASE WHEN s.status='rejected' THEN 1 ELSE 0 END) as rejected,
              SUM(CASE WHEN s.status='pending'  THEN 1 ELSE 0 END) as pending,
              SUM(CASE WHEN s.status='approved' THEN s.views ELSE 0 END) as total_views,
              SUM(CASE WHEN s.status='approved' THEN
                CASE WHEN c.min_views > 0 AND s.views < c.min_views THEN 0
                WHEN c.payment_type='flat' THEN c.flat_rate
                ELSE c.cpm * s.views / 1000.0 END
              ELSE 0 END) as earned
            FROM campaigns c
            JOIN submissions s ON s.campaign_id = c.id
            WHERE s.clipper_id = ?
            GROUP BY c.id ORDER BY earned DESC`,
      args: [uid],
    }),
    db.execute({
      sql: `SELECT s.id, s.video_url, s.title, s.views, s.status, s.admin_note, s.submitted_at, s.last_view_update, s.clipper_seq,
              c.name as campaign_name, c.payment_type, c.cpm, c.flat_rate, c.min_views,
              ROUND(CASE WHEN c.min_views > 0 AND s.views < c.min_views THEN 0
                WHEN c.payment_type='flat' THEN c.flat_rate ELSE c.cpm * s.views / 1000.0 END, 2) as earnings
            FROM submissions s JOIN campaigns c ON s.campaign_id = c.id
            WHERE s.clipper_id = ? ORDER BY s.submitted_at DESC`,
      args: [uid],
    }),
    db.execute({
      sql: "SELECT * FROM payment_records WHERE clipper_id = ? ORDER BY created_at DESC",
      args: [uid],
    }),
  ]);

  if (!userRes.rows.length) return c.json({ error: "User not found" }, 404);

  const campaigns = campaignRes.rows;
  const submissions = subRes.rows;
  const payments = payRes.rows;

  const summary = {
    total_submissions: submissions.length,
    approved: submissions.filter((s) => s.status === "approved").length,
    rejected: submissions.filter((s) => s.status === "rejected").length,
    pending: submissions.filter((s) => s.status === "pending").length,
    total_views: campaigns.reduce((a, c2) => a + Number(c2.total_views || 0), 0),
    total_earned: campaigns.reduce((a, c2) => a + Number(c2.earned || 0), 0),
  };

  return c.json({ user: userRes.rows[0], summary, campaigns, submissions, payments });
});

router.patch("/:id/approve", authMiddleware, requirePermission("users"), async (c) => {
  const id = c.req.param("id");
  if (!(await targetInOrg(c, id))) return c.json({ error: "User not found" }, 404);
  if (await targetIsProtected(c, id)) return c.json(protectedMsg, 403);
  const { approved } = await c.req.json().catch(() => ({}));
  await c.get("db").execute({ sql: "UPDATE users SET approved = ? WHERE id = ?", args: [approved ? 1 : 0, id] });
  return c.json({ message: "User status updated" });
});

// Ban an email directly — for when there's no user row left to click "Ban"
// on (e.g. the account was already deleted). Same permanent effect: that
// email can never register again. If a row with this email still exists
// (in this org), it's locked too; a row in a different org is left alone.
router.post("/ban-email", authMiddleware, requirePermission("users"), async (c) => {
  const db = c.get("db");
  const body = await c.req.json().catch(() => ({}));
  const { email, reason } = body;
  const clean = (email || "").trim().toLowerCase();
  if (!clean) return c.json({ error: "Email required" }, 400);
  await db.execute({
    sql: "INSERT OR REPLACE INTO banned_emails (email, name, reason, banned_at) VALUES (?, ?, ?, CURRENT_TIMESTAMP)",
    args: [clean, body.name || "", reason || ""],
  });
  const existing = await db.execute({ sql: "SELECT id, org_id FROM users WHERE LOWER(email) = ?", args: [clean] });
  if (existing.rows.length && Number(existing.rows[0].org_id) === effectiveOrgId(c)) {
    const id = existing.rows[0].id;
    await db.execute({
      sql: "UPDATE users SET banned = 1, banned_at = CURRENT_TIMESTAMP, ban_reason = ?, approved = 0 WHERE id = ?",
      args: [reason || "", id],
    });
    await db.execute({ sql: "DELETE FROM push_subscriptions WHERE user_id = ?", args: [id] }).catch(() => {});
  }
  return c.json({ message: "Email banned" });
});

// Ban/unban — stronger than un-approving. A banned account can never log in,
// never receives another notification (push or in-app), and its email can
// never register again, even after this row is deleted (banned_emails
// persists independently — see db.js and routes/auth.js).
router.patch("/:id/ban", authMiddleware, requirePermission("users"), async (c) => {
  const db = c.get("db");
  const id = c.req.param("id");
  if (!(await targetInOrg(c, id))) return c.json({ error: "User not found" }, 404);
  if (await targetIsProtected(c, id)) return c.json(protectedMsg, 403);
  const { banned, reason } = await c.req.json().catch(() => ({}));
  const target = await db.execute({ sql: "SELECT email, name FROM users WHERE id = ?", args: [id] });
  if (!target.rows.length) return c.json({ error: "User not found" }, 404);
  const { email, name } = target.rows[0];

  if (banned) {
    await db.execute({
      sql: "UPDATE users SET banned = 1, banned_at = CURRENT_TIMESTAMP, ban_reason = ?, approved = 0 WHERE id = ?",
      args: [reason || "", id],
    });
    await db.execute({
      sql: "INSERT OR REPLACE INTO banned_emails (email, name, reason, banned_at) VALUES (LOWER(?), ?, ?, CURRENT_TIMESTAMP)",
      args: [email, name, reason || ""],
    });
    // Nothing should ever reach this device again, by any path.
    await db.execute({ sql: "DELETE FROM push_subscriptions WHERE user_id = ?", args: [id] }).catch(() => {});
  } else {
    await db.execute({ sql: "UPDATE users SET banned = 0, ban_reason = '' WHERE id = ?", args: [id] });
    await db.execute({ sql: "DELETE FROM banned_emails WHERE email = LOWER(?)", args: [email] }).catch(() => {});
  }
  return c.json({ message: banned ? "User banned" : "User unbanned" });
});

// Assigning roles is admin-only (prevents a moderator from promoting anyone).
router.patch("/:id/role", authMiddleware, adminOnly, async (c) => {
  const db = c.get("db");
  const id = c.req.param("id");
  if (!(await targetInOrg(c, id))) return c.json({ error: "User not found" }, 404);
  const { role } = await c.req.json().catch(() => ({}));
  if (!["admin", "moderator", "clipper"].includes(role)) return c.json({ error: "Invalid role" }, 400);
  await db.execute({ sql: "UPDATE users SET role = ? WHERE id = ?", args: [role, id] });
  // Clearing moderator role also clears any permissions so they don't linger.
  if (role !== "moderator") {
    await db.execute({ sql: "UPDATE users SET permissions = '{}' WHERE id = ?", args: [id] });
  }
  return c.json({ message: "Role updated" });
});

// Set a moderator's granular permissions (admin-only). Only known areas are kept.
router.patch("/:id/permissions", authMiddleware, adminOnly, async (c) => {
  const id = c.req.param("id");
  if (!(await targetInOrg(c, id))) return c.json({ error: "User not found" }, 404);
  const body = await c.req.json().catch(() => ({}));
  const incoming = body.permissions || {};
  const clean = {};
  for (const area of PERM_AREAS) clean[area] = !!incoming[area];
  await c.get("db").execute({ sql: "UPDATE users SET permissions = ? WHERE id = ?", args: [JSON.stringify(clean), id] });
  return c.json({ message: "Permissions updated", permissions: clean });
});

router.post("/invite", authMiddleware, requirePermission("users"), async (c) => {
  const db = c.get("db");
  const user = c.get("user");
  const { email, name, role } = await c.req.json().catch(() => ({}));
  if (!email || !name) return c.json({ error: "Email and name required" }, 400);
  // Only an admin may invite non-clipper accounts; moderators invite clippers only.
  const finalRole = user.role === "admin" && ["admin", "moderator", "clipper"].includes(role) ? role : "clipper";
  const existing = await db.execute({ sql: "SELECT id FROM users WHERE email = ?", args: [email] });
  if (existing.rows.length) return c.json({ error: "Email already exists" }, 400);
  const tempPass = await bcrypt.hash("changeme123", 10);
  try {
    await db.execute({ sql: "INSERT INTO users (email, password, name, role, approved, org_id) VALUES (?, ?, ?, ?, 1, ?)", args: [email, tempPass, name, finalRole, effectiveOrgId(c)] });
    return c.json({ message: `User invited. They can register with ${email} and set their own password.` });
  } catch {
    return c.json({ error: "Could not invite user" }, 500);
  }
});

// Admin resets a user's password. Optionally pass { password }; otherwise one is
// generated. Returns the new plaintext password so the admin can share it.
router.patch("/:id/password", authMiddleware, requirePermission("users"), async (c) => {
  const id = c.req.param("id");
  if (!(await targetInOrg(c, id))) return c.json({ error: "User not found" }, 404);
  if (await targetIsProtected(c, id)) return c.json(protectedMsg, 403);
  let { password } = await c.req.json().catch(() => ({}));
  if (!password) {
    // Generate a readable random password, e.g. "ct-7f3a9c2b"
    password = "ct-" + Math.random().toString(36).slice(2, 10);
  }
  if (password.length < 6) return c.json({ error: "Password must be at least 6 characters" }, 400);
  try {
    const hashed = await bcrypt.hash(password, 10);
    await c.get("db").execute({ sql: "UPDATE users SET password = ? WHERE id = ?", args: [hashed, id] });
    return c.json({ message: "Password reset", password });
  } catch {
    return c.json({ error: "Could not reset password" }, 500);
  }
});

router.delete("/:id", authMiddleware, requirePermission("users"), async (c) => {
  const id = c.req.param("id");
  if (!(await targetInOrg(c, id))) return c.json({ error: "User not found" }, 404);
  if (await targetIsProtected(c, id)) return c.json(protectedMsg, 403);
  await c.get("db").execute({ sql: "DELETE FROM users WHERE id = ?", args: [id] });
  return c.json({ message: "User deleted" });
});

export default router;
