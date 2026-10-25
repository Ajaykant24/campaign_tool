require("dotenv").config();
const express = require("express");
// Express 4 does NOT automatically catch a rejected promise thrown inside an
// async route handler — if a DB call throws for any reason, the request
// just hangs forever with no response ever sent (the global error handler
// below never gets reached, since nothing calls next(err)). Most routes in
// this app have no try/catch of their own, so this patches Express's router
// to forward every async rejection to next(err) automatically, for every
// route, everywhere — must be required right after express and before any
// routes are registered.
require("express-async-errors");
const cors = require("cors");

const app = express();
app.use(cors({ origin: process.env.FRONTEND_URL || "*" }));
app.use(express.json({ limit: "2mb" }));

// Belt-and-suspenders: every API response is explicitly marked
// non-cacheable, so no browser, proxy, or CDN in between can ever serve a
// stale response instead of actually hitting this server. All real data
// here changes via other people's actions (another admin's approval,
// another clipper's submission), so there's never a correct reason to
// cache a GET response — freshness always wins over the save.
app.use("/api", (req, res, next) => {
  res.set("Cache-Control", "no-store, no-cache, must-revalidate");
  next();
});

app.use("/api/auth", require("./routes/auth"));
app.use("/api/users", require("./routes/users"));
app.use("/api/campaigns", require("./routes/campaigns"));
app.use("/api/submissions", require("./routes/submissions"));
app.use("/api/cron", require("./routes/cron"));
app.use("/api/payments", require("./routes/payments"));
app.use("/api/prompts", require("./routes/prompts"));

// Mounted defensively: a route file that fails to load (e.g. a dependency
// issue at cold start) must never take the rest of the app down with it —
// that already happened once when this wasn't isolated.
try {
  app.use("/api/reports", require("./routes/reports"));
} catch (err) {
  console.error("Failed to load /api/reports:", err.message);
}

app.use("/api/social-accounts", require("./routes/socialAccounts"));
app.use("/api/notifications", require("./routes/notifications"));
app.use("/api/organizations", require("./routes/organizations"));

// Health check that actually probes the DB and reports row counts, so "is my
// data really there / am I on the right database?" is answerable in one click.
app.get("/api/health", async (req, res) => {
  const { db } = require("./db");
  const host = (() => { try { return new URL(process.env.DB_URL || "file:local").host || "local-file"; } catch { return "unknown"; } })();
  try {
    const q = async (t) => Number((await db.execute(`SELECT COUNT(*) n FROM ${t}`)).rows[0]?.n || 0);
    const [users, campaigns, submissions, payment_records] = await Promise.all([
      q("users"), q("campaigns"), q("submissions"), q("payment_records"),
    ]);
    res.json({ ok: true, db: host, counts: { users, campaigns, submissions, payment_records } });
  } catch (err) {
    res.status(503).json({ ok: false, db: host, error: err.message });
  }
});

// Global error handler — catches unhandled async route errors and returns JSON
app.use((err, req, res, next) => {
  console.error("Unhandled error:", err.message);
  res.status(err.status || 500).json({ error: err.message || "Internal server error" });
});

module.exports = app;
