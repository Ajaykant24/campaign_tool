const express = require("express");
const router = express.Router();
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const { db } = require("../db");

// Moderator permissions live as a JSON blob on the user; surface them (parsed)
// to the client so the frontend can gate nav/pages. Admins ignore it (full access).
const parsePerms = (u) => { try { return JSON.parse(u.permissions || "{}"); } catch { return {}; } };

router.post("/register", async (req, res) => {
  const { email, password, name } = req.body;
  if (!email || !password || !name)
    return res.status(400).json({ error: "All fields required" });
  try {
    const existing = await db.execute({ sql: "SELECT id FROM users WHERE email = ?", args: [email] });
    if (existing.rows.length) return res.status(400).json({ error: "Email already registered" });
    const hashed = await bcrypt.hash(password, 10);
    await db.execute({ sql: "INSERT INTO users (email, password, name, role, approved) VALUES (?, ?, ?, 'clipper', 0)", args: [email, hashed, name] });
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
    if (!user.approved) return res.status(403).json({ error: "Account pending approval" });
    const valid = await bcrypt.compare(password, user.password);
    if (!valid) return res.status(401).json({ error: "Invalid credentials" });
    const token = jwt.sign(
      { id: user.id, email: user.email, role: user.role, name: user.name },
      process.env.JWT_SECRET,
      { expiresIn: "30d" }
    );
    res.json({ token, user: { id: user.id, email: user.email, role: user.role, name: user.name, avatar: user.avatar || "", permissions: parsePerms(user) } });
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
    const result = await db.execute({ sql: "SELECT id, email, role, name, approved, permissions, avatar FROM users WHERE id = ?", args: [decoded.id] });
    const user = result.rows[0];
    if (!user || !user.approved) return res.status(403).json({ error: "Account not active" });
    const newToken = jwt.sign(
      { id: user.id, email: user.email, role: user.role, name: user.name },
      process.env.JWT_SECRET,
      { expiresIn: "30d" }
    );
    res.json({ token: newToken, user: { id: user.id, email: user.email, role: user.role, name: user.name, avatar: user.avatar || "", permissions: parsePerms(user) } });
  } catch {
    res.status(401).json({ error: "Invalid or expired token" });
  }
});

module.exports = router;
