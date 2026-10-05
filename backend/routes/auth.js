const express = require("express");
const router = express.Router();
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const { db } = require("../db");

// Moderator permissions live as a JSON blob on the user; surface them (parsed)
// to the client so the frontend can gate nav/pages. Admins ignore it (full access).
const parsePerms = (u) => { try { return JSON.parse(u.permissions || "{}"); } catch { return {}; } };

// A signup code (from the Organizations screen) routes a new clipper into that
// org instead of the default "Main" one — e.g. a code shared by your brother
// makes his registrants his clippers, not yours. No code (or a blank one) =
// the default org, exactly like before this feature existed.
const DEFAULT_ORG_ID = 1;

router.post("/register", async (req, res) => {
  const { email, password, name, code } = req.body;
  if (!email || !password || !name)
    return res.status(400).json({ error: "All fields required" });
  try {
    const existing = await db.execute({ sql: "SELECT id FROM users WHERE email = ?", args: [email] });
    if (existing.rows.length) return res.status(400).json({ error: "Email already registered" });

    // banned_emails outlives the user row — banning someone and later
    // deleting their account (or them simply trying again) still permanently
    // blocks this email from ever registering.
    const banned = await db.execute({ sql: "SELECT 1 FROM banned_emails WHERE email = LOWER(?)", args: [email] });
    if (banned.rows.length) return res.status(403).json({ error: "This email is banned and cannot register." });

    let orgId = DEFAULT_ORG_ID;
    const trimmedCode = (code || "").trim();
    if (trimmedCode) {
      const org = await db.execute({ sql: "SELECT id FROM organizations WHERE signup_code = ?", args: [trimmedCode.toUpperCase()] });
      if (!org.rows.length) return res.status(400).json({ error: "Invalid access code" });
      orgId = org.rows[0].id;
    }

    const hashed = await bcrypt.hash(password, 10);
    await db.execute({
      sql: "INSERT INTO users (email, password, name, role, approved, org_id) VALUES (?, ?, ?, 'clipper', 0, ?)",
      args: [email, hashed, name, orgId],
    });
    res.json({ message: "Registered. Awaiting admin approval." });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Registration failed" });
  }
});

router.post("/login", async (req, res) => {
  const { email, password } = req.body;
  if (!email || !password) return res.status(400).json({ error: "Email and password required" });
  try {
    const result = await db.execute({ sql: "SELECT * FROM users WHERE email = ?", args: [email] });
    const user = result.rows[0];
    if (!user) return res.status(401).json({ error: "Invalid credentials" });
    if (user.banned) return res.status(403).json({ error: "This account has been banned." });
    if (!user.approved) return res.status(403).json({ error: "Account pending approval" });
    const valid = await bcrypt.compare(password, user.password);
    if (!valid) return res.status(401).json({ error: "Invalid credentials" });
    const token = jwt.sign(
      { id: user.id, email: user.email, role: user.role, name: user.name, org_id: user.org_id, is_super_admin: !!user.is_super_admin },
      process.env.JWT_SECRET,
      { expiresIn: "30d" }
    );
    res.json({ token, user: { id: user.id, email: user.email, role: user.role, name: user.name, avatar: user.avatar || "", permissions: parsePerms(user), org_id: user.org_id, is_super_admin: !!user.is_super_admin } });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Login failed" });
  }
});

// Silent token refresh — called on every app open to extend the session
router.post("/refresh", async (req, res) => {
  const token = req.headers.authorization?.split(" ")[1];
  if (!token) return res.status(401).json({ error: "No token" });
  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    const result = await db.execute({ sql: "SELECT id, email, role, name, approved, banned, permissions, avatar, org_id, is_super_admin FROM users WHERE id = ?", args: [decoded.id] });
    const user = result.rows[0];
    if (!user || !user.approved || user.banned) return res.status(403).json({ error: "Account not active" });
    const newToken = jwt.sign(
      { id: user.id, email: user.email, role: user.role, name: user.name, org_id: user.org_id, is_super_admin: !!user.is_super_admin },
      process.env.JWT_SECRET,
      { expiresIn: "30d" }
    );
    res.json({ token: newToken, user: { id: user.id, email: user.email, role: user.role, name: user.name, avatar: user.avatar || "", permissions: parsePerms(user), org_id: user.org_id, is_super_admin: !!user.is_super_admin } });
  } catch {
    res.status(401).json({ error: "Invalid or expired token" });
  }
});

module.exports = router;
