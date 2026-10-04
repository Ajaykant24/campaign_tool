const jwt = require("jsonwebtoken");
const { db } = require("../db");

// The permission areas a moderator can be granted. Admins implicitly have all.
const PERM_AREAS = ["campaigns", "submissions", "payments", "users", "prompts"];

const authMiddleware = (req, res, next) => {
  const token = req.headers.authorization?.split(" ")[1];
  if (!token) return res.status(401).json({ error: "No token provided" });

  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    req.user = decoded;
    next();
  } catch (err) {
    return res.status(401).json({ error: "Invalid token" });
  }
};

const adminOnly = (req, res, next) => {
  if (req.user.role !== "admin") {
    return res.status(403).json({ error: "Admin access required" });
  }
  next();
};

// Allow any staff member (admin or moderator) — used for read-only admin data
// that several panels share (user list, dashboard stats, campaign reports).
const requireStaff = (req, res, next) => {
  if (req.user.role === "admin" || req.user.role === "moderator") return next();
  return res.status(403).json({ error: "Staff access required" });
};

// Gate a write action behind a specific permission area. Admins always pass.
// Moderators are checked against their CURRENT permissions read live from the DB,
// so revoking a permission takes effect immediately without needing a re-login.
const requirePermission = (area) => async (req, res, next) => {
  if (req.user.role === "admin") return next();
  if (req.user.role === "moderator") {
    try {
      const r = await db.execute({ sql: "SELECT role, permissions FROM users WHERE id = ?", args: [req.user.id] });
      const u = r.rows[0];
      if (u && u.role === "admin") return next();
      if (u && u.role === "moderator") {
        let perms = {};
        try { perms = JSON.parse(u.permissions || "{}"); } catch (_) {}
        if (perms[area]) return next();
      }
    } catch (_) {}
  }
  return res.status(403).json({ error: "You don't have permission for this action" });
};

// Which organization's data this request should see. A super admin can switch
// into another org's panel (sets the X-Org-Id header once they pick "Switch
// into this org" in the Organizations screen) and see/manage it exactly as
// that org's own admin would. Everyone else always gets their own org —
// the header is silently ignored for them, so a regular admin/moderator/
// clipper can never escape their own org's data no matter what they send.
const effectiveOrgId = (req) => {
  if (req.user.is_super_admin && req.headers["x-org-id"]) {
    const id = parseInt(req.headers["x-org-id"], 10);
    if (!isNaN(id)) return id;
  }
  return req.user.org_id;
};

// Only the platform owner — the account(s) seeded in db.js — can manage
// organizations (create sub-admin "clones", view signup codes across orgs).
const superAdminOnly = (req, res, next) => {
  if (!req.user.is_super_admin) return res.status(403).json({ error: "Super admin access required" });
  next();
};

module.exports = { authMiddleware, adminOnly, requireStaff, requirePermission, PERM_AREAS, effectiveOrgId, superAdminOnly };
