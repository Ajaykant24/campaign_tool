import { SignJWT, jwtVerify } from "jose";

// The permission areas a moderator can be granted. Admins implicitly have all.
export const PERM_AREAS = ["campaigns", "submissions", "payments", "users", "prompts"];

function secretKey(env) {
  if (!env.JWT_SECRET) throw new Error("JWT_SECRET is not set");
  return new TextEncoder().encode(env.JWT_SECRET);
}

// jsonwebtoken's "30d" expiresIn string -> jose wants the same string format
// for setExpirationTime, so this is a direct swap in signToken's caller.
export async function signToken(payload, env, expiresIn = "30d") {
  return await new SignJWT(payload)
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime(expiresIn)
    .sign(secretKey(env));
}

async function verifyToken(token, env) {
  const { payload } = await jwtVerify(token, secretKey(env));
  return payload;
}

export const authMiddleware = async (c, next) => {
  const token = (c.req.header("authorization") || "").split(" ")[1];
  if (!token) return c.json({ error: "No token provided" }, 401);
  try {
    const decoded = await verifyToken(token, c.env);
    c.set("user", decoded);
    await next();
  } catch (err) {
    return c.json({ error: "Invalid token" }, 401);
  }
};

export const adminOnly = async (c, next) => {
  if (c.get("user").role !== "admin") {
    return c.json({ error: "Admin access required" }, 403);
  }
  await next();
};

// Allow any staff member (admin or moderator) — used for read-only admin data
// that several panels share (user list, dashboard stats, campaign reports).
export const requireStaff = async (c, next) => {
  const user = c.get("user");
  if (user.role === "admin" || user.role === "moderator") return await next();
  return c.json({ error: "Staff access required" }, 403);
};

// Gate a write action behind a specific permission area. Admins always pass.
// Moderators are checked against their CURRENT permissions read live from the DB,
// so revoking a permission takes effect immediately without needing a re-login.
export const requirePermission = (area) => async (c, next) => {
  const user = c.get("user");
  if (user.role === "admin") return await next();
  if (user.role === "moderator") {
    try {
      const db = c.get("db");
      const r = await db.execute({ sql: "SELECT role, permissions FROM users WHERE id = ?", args: [user.id] });
      const u = r.rows[0];
      if (u && u.role === "admin") return await next();
      if (u && u.role === "moderator") {
        let perms = {};
        try { perms = JSON.parse(u.permissions || "{}"); } catch (_) {}
        if (perms[area]) return await next();
      }
    } catch (_) {}
  }
  return c.json({ error: "You don't have permission for this action" }, 403);
};

// Which organization's data this request should see. A super admin can switch
// into another org's panel (sets the X-Org-Id header once they pick "Switch
// into this org" in the Organizations screen) and see/manage it exactly as
// that org's own admin would. Everyone else always gets their own org —
// the header is silently ignored for them, so a regular admin/moderator/
// clipper can never escape their own org's data no matter what they send.
export const effectiveOrgId = (c) => {
  const user = c.get("user");
  const headerOrgId = c.req.header("x-org-id");
  if (user.is_super_admin && headerOrgId) {
    const id = parseInt(headerOrgId, 10);
    if (!isNaN(id)) return id;
  }
  return user.org_id;
};

// Only the platform owner — the account(s) seeded in db.js — can manage
// organizations (create sub-admin "clones", view signup codes across orgs).
export const superAdminOnly = async (c, next) => {
  if (!c.get("user").is_super_admin) return c.json({ error: "Super admin access required" }, 403);
  await next();
};
