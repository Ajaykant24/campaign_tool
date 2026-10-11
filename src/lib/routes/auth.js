import { Hono } from "hono";
import bcrypt from "bcryptjs";
import { jwtVerify } from "jose";
import { signToken } from "../middleware/auth.js";

const router = new Hono();

// Moderator permissions live as a JSON blob on the user; surface them (parsed)
// to the client so the frontend can gate nav/pages. Admins ignore it (full access).
const parsePerms = (u) => { try { return JSON.parse(u.permissions || "{}"); } catch { return {}; } };

// A signup code (from the Organizations screen) routes a new clipper into that
// org instead of the default "Main" one — e.g. a code shared by your brother
// makes his registrants his clippers, not yours. No code (or a blank one) =
// the default org, exactly like before this feature existed.
const DEFAULT_ORG_ID = 1;

router.post("/register", async (c) => {
  const db = c.get("db");
  const { email, password, name, code } = await c.req.json().catch(() => ({}));
  if (!email || !password || !name)
    return c.json({ error: "All fields required" }, 400);
  try {
    const existing = await db.execute({ sql: "SELECT id FROM users WHERE email = ?", args: [email] });
    if (existing.rows.length) return c.json({ error: "Email already registered" }, 400);

    // banned_emails outlives the user row — banning someone and later
    // deleting their account (or them simply trying again) still permanently
    // blocks this email from ever registering.
    const banned = await db.execute({ sql: "SELECT 1 FROM banned_emails WHERE email = LOWER(?)", args: [email] });
    if (banned.rows.length) return c.json({ error: "This email is banned and cannot register." }, 403);

    let orgId = DEFAULT_ORG_ID;
    const trimmedCode = (code || "").trim();
    if (trimmedCode) {
      const org = await db.execute({ sql: "SELECT id FROM organizations WHERE signup_code = ?", args: [trimmedCode.toUpperCase()] });
      if (!org.rows.length) return c.json({ error: "Invalid access code" }, 400);
      orgId = org.rows[0].id;
    }

    const hashed = await bcrypt.hash(password, 10);
    await db.execute({
      sql: "INSERT INTO users (email, password, name, role, approved, org_id) VALUES (?, ?, ?, 'clipper', 0, ?)",
      args: [email, hashed, name, orgId],
    });
    return c.json({ message: "Registered. Awaiting admin approval." });
  } catch (err) {
    console.error(err);
    return c.json({ error: "Registration failed" }, 500);
  }
});

router.post("/login", async (c) => {
  const db = c.get("db");
  const { email, password } = await c.req.json().catch(() => ({}));
  if (!email || !password) return c.json({ error: "Email and password required" }, 400);
  try {
    const result = await db.execute({ sql: "SELECT * FROM users WHERE email = ?", args: [email] });
    const user = result.rows[0];
    if (!user) return c.json({ error: "Invalid credentials" }, 401);
    if (user.banned) return c.json({ error: "This account has been banned." }, 403);
    if (!user.approved) return c.json({ error: "Account pending approval" }, 403);
    const valid = await bcrypt.compare(password, user.password);
    if (!valid) return c.json({ error: "Invalid credentials" }, 401);
    const token = await signToken(
      { id: user.id, email: user.email, role: user.role, name: user.name, org_id: user.org_id, is_super_admin: !!user.is_super_admin },
      c.env,
    );
    return c.json({ token, user: { id: user.id, email: user.email, role: user.role, name: user.name, avatar: user.avatar || "", permissions: parsePerms(user), org_id: user.org_id, is_super_admin: !!user.is_super_admin } });
  } catch (err) {
    console.error(err);
    return c.json({ error: "Login failed" }, 500);
  }
});

// Silent token refresh — called on every app open to extend the session
router.post("/refresh", async (c) => {
  const db = c.get("db");
  const token = (c.req.header("authorization") || "").split(" ")[1];
  if (!token) return c.json({ error: "No token" }, 401);
  try {
    const { payload: decoded } = await jwtVerify(token, new TextEncoder().encode(c.env.JWT_SECRET));
    const result = await db.execute({ sql: "SELECT id, email, role, name, approved, banned, permissions, avatar, org_id, is_super_admin FROM users WHERE id = ?", args: [decoded.id] });
    const user = result.rows[0];
    if (!user || !user.approved || user.banned) return c.json({ error: "Account not active" }, 403);
    const newToken = await signToken(
      { id: user.id, email: user.email, role: user.role, name: user.name, org_id: user.org_id, is_super_admin: !!user.is_super_admin },
      c.env,
    );
    return c.json({ token: newToken, user: { id: user.id, email: user.email, role: user.role, name: user.name, avatar: user.avatar || "", permissions: parsePerms(user), org_id: user.org_id, is_super_admin: !!user.is_super_admin } });
  } catch {
    return c.json({ error: "Invalid or expired token" }, 401);
  }
});

export default router;
