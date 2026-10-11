import { Hono } from "hono";
import { cors } from "hono/cors";
import { getDb } from "./db.js";

import authRoutes from "./routes/auth.js";
import usersRoutes from "./routes/users.js";
import campaignsRoutes from "./routes/campaigns.js";
import submissionsRoutes from "./routes/submissions.js";
import cronRoutes from "./routes/cron.js";
import paymentsRoutes from "./routes/payments.js";
import promptsRoutes from "./routes/prompts.js";
import reportsRoutes from "./routes/reports.js";
import socialAccountsRoutes from "./routes/socialAccounts.js";
import notificationsRoutes from "./routes/notifications.js";
import organizationsRoutes from "./routes/organizations.js";

const app = new Hono();

// Frontend and API are colocated in the same Cloudflare Pages project
// (same-origin /api/*), so CORS doesn't need to do much — this is just a
// safety net for a preview-deployment subdomain or a future separate client.
app.use("*", cors({
  origin: (origin, c) => c.env.FRONTEND_URL || origin || "*",
  allowHeaders: ["Content-Type", "Authorization", "X-Org-Id", "X-View-As"],
  allowMethods: ["GET", "POST", "PATCH", "DELETE", "OPTIONS"],
}));

// Resolve (and lazily migrate) the DB client once per request, stash it on
// the context so every route handler just does `c.get("db")` — mirrors the
// old Express app's module-level `db` singleton.
app.use("*", async (c, next) => {
  c.set("db", await getDb(c.env));
  await next();
});

app.route("/api/auth", authRoutes);
app.route("/api/users", usersRoutes);
app.route("/api/campaigns", campaignsRoutes);
app.route("/api/submissions", submissionsRoutes);
app.route("/api/cron", cronRoutes);
app.route("/api/payments", paymentsRoutes);
app.route("/api/prompts", promptsRoutes);
app.route("/api/reports", reportsRoutes);
app.route("/api/social-accounts", socialAccountsRoutes);
app.route("/api/notifications", notificationsRoutes);
app.route("/api/organizations", organizationsRoutes);

// Health check that actually probes the DB and reports row counts, so "is my
// data really there / am I on the right database?" is answerable in one click.
app.get("/api/health", async (c) => {
  const db = c.get("db");
  const host = (() => { try { return new URL(c.env.DB_URL || "").host || "unknown"; } catch { return "unknown"; } })();
  try {
    const q = async (t) => Number((await db.execute(`SELECT COUNT(*) n FROM ${t}`)).rows[0]?.n || 0);
    const [users, campaigns, submissions, payment_records] = await Promise.all([
      q("users"), q("campaigns"), q("submissions"), q("payment_records"),
    ]);
    return c.json({ ok: true, db: host, counts: { users, campaigns, submissions, payment_records } });
  } catch (err) {
    return c.json({ ok: false, db: host, error: err.message }, 503);
  }
});

// Global error handler — catches unhandled async route errors and returns JSON
app.onError((err, c) => {
  console.error("Unhandled error:", err.message);
  return c.json({ error: err.message || "Internal server error" }, err.status || 500);
});

export default app;
