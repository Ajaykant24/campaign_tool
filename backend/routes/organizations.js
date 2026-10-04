const express = require("express");
const router = express.Router();
const bcrypt = require("bcryptjs");
const { db } = require("../db");
const { authMiddleware, superAdminOnly } = require("../middleware/auth");

// Everything here is the platform owner's own screen — creating/listing
// organizations ("clones" of the admin panel, each with their own admin,
// clippers, campaigns and payments) and the signup code clippers use to land
// in the right one. Only an account with is_super_admin = 1 can reach it.
router.use(authMiddleware, superAdminOnly);

const genCode = () => Math.random().toString(36).slice(2, 8).toUpperCase();

// GET / — every organization with basic stats + its admin's contact info.
router.get("/", async (req, res) => {
  const orgs = await db.execute("SELECT id, name, signup_code, created_at FROM organizations ORDER BY id ASC");
  const [clipperCounts, campaignCounts, admins] = await Promise.all([
    db.execute("SELECT org_id, COUNT(*) as n FROM users WHERE role = 'clipper' GROUP BY org_id"),
    db.execute("SELECT org_id, COUNT(*) as n FROM campaigns GROUP BY org_id"),
    db.execute("SELECT org_id, name, email FROM users WHERE role = 'admin' AND is_super_admin = 0 ORDER BY id ASC"),
  ]);
  const clipperByOrg = Object.fromEntries(clipperCounts.rows.map((r) => [r.org_id, Number(r.n)]));
  const campaignByOrg = Object.fromEntries(campaignCounts.rows.map((r) => [r.org_id, Number(r.n)]));
  const adminsByOrg = {};
  for (const a of admins.rows) {
    (adminsByOrg[a.org_id] ||= []).push({ name: a.name, email: a.email });
  }
  res.json(orgs.rows.map((o) => ({
    ...o,
    clipper_count: clipperByOrg[o.id] || 0,
    campaign_count: campaignByOrg[o.id] || 0,
    admins: adminsByOrg[o.id] || [],
  })));
});

// POST / — create a new organization + its admin account in one go. The
// returned signup_code is what you hand to that admin to share with their
// own clippers (entered at registration) so those clippers land in this new
// org instead of your default one.
router.post("/", async (req, res) => {
  const { name, admin_name, admin_email, admin_password } = req.body;
  if (!name || !name.trim()) return res.status(400).json({ error: "Organization name is required" });
  if (!admin_name || !admin_email || !admin_password)
    return res.status(400).json({ error: "Admin name, email and password are required" });
  if (admin_password.length < 6) return res.status(400).json({ error: "Password must be at least 6 characters" });

  const existing = await db.execute({ sql: "SELECT id FROM users WHERE email = ?", args: [admin_email] });
  if (existing.rows.length) return res.status(400).json({ error: "That email is already registered" });

  let code = genCode();
  // Astronomically unlikely to collide, but guard against it anyway.
  for (let i = 0; i < 5; i++) {
    const clash = await db.execute({ sql: "SELECT id FROM organizations WHERE signup_code = ?", args: [code] });
    if (!clash.rows.length) break;
    code = genCode();
  }

  const orgResult = await db.execute({
    sql: "INSERT INTO organizations (name, signup_code) VALUES (?, ?)",
    args: [name.trim(), code],
  });
  const orgId = Number(orgResult.lastInsertRowid);

  const hashed = await bcrypt.hash(admin_password, 10);
  await db.execute({
    sql: "INSERT INTO users (email, password, name, role, approved, org_id) VALUES (?, ?, ?, 'admin', 1, ?)",
    args: [admin_email, hashed, admin_name, orgId],
  });

  res.json({ id: orgId, name: name.trim(), signup_code: code, message: "Organization created" });
});

// PATCH /:id/code — regenerate an org's signup code (e.g. if it leaked).
router.patch("/:id/code", async (req, res) => {
  const org = await db.execute({ sql: "SELECT id FROM organizations WHERE id = ?", args: [req.params.id] });
  if (!org.rows.length) return res.status(404).json({ error: "Organization not found" });
  const code = genCode();
  await db.execute({ sql: "UPDATE organizations SET signup_code = ? WHERE id = ?", args: [code, req.params.id] });
  res.json({ signup_code: code, message: "Signup code regenerated" });
});

module.exports = router;
