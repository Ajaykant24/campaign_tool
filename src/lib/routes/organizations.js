import { Hono } from "hono";
import bcrypt from "bcryptjs";
import { authMiddleware, superAdminOnly } from "../middleware/auth.js";

const router = new Hono();

// Everything here is the platform owner's own screen — creating/listing
// organizations ("clones" of the admin panel, each with their own admin,
// clippers, campaigns and payments) and the signup code clippers use to land
// in the right one. Only an account with is_super_admin = 1 can reach it.
router.use("*", authMiddleware, superAdminOnly);

const genCode = () => Math.random().toString(36).slice(2, 8).toUpperCase();

// GET / — every organization with basic stats + its admin's contact info.
router.get("/", async (c) => {
  const db = c.get("db");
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
  return c.json(orgs.rows.map((o) => ({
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
router.post("/", async (c) => {
  const db = c.get("db");
  const { name, admin_name, admin_email, admin_password } = await c.req.json().catch(() => ({}));
  if (!name || !name.trim()) return c.json({ error: "Organization name is required" }, 400);
  if (!admin_name || !admin_email || !admin_password)
    return c.json({ error: "Admin name, email and password are required" }, 400);
  if (admin_password.length < 6) return c.json({ error: "Password must be at least 6 characters" }, 400);

  const existing = await db.execute({ sql: "SELECT id FROM users WHERE email = ?", args: [admin_email] });
  if (existing.rows.length) return c.json({ error: "That email is already registered" }, 400);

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

  return c.json({ id: orgId, name: name.trim(), signup_code: code, message: "Organization created" });
});

// PATCH /:id/code — regenerate an org's signup code (e.g. if it leaked).
router.patch("/:id/code", async (c) => {
  const db = c.get("db");
  const id = c.req.param("id");
  const org = await db.execute({ sql: "SELECT id FROM organizations WHERE id = ?", args: [id] });
  if (!org.rows.length) return c.json({ error: "Organization not found" }, 404);
  const code = genCode();
  await db.execute({ sql: "UPDATE organizations SET signup_code = ? WHERE id = ?", args: [code, id] });
  return c.json({ signup_code: code, message: "Signup code regenerated" });
});

export default router;
