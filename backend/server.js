require("dotenv").config();
const express = require("express");
const cors = require("cors");
const bcrypt = require("bcryptjs");
const { db, initDb } = require("./db");
const { startTracker } = require("./services/viewTracker");

const app = express();
app.use(cors({ origin: process.env.FRONTEND_URL || "*" }));
app.use(express.json());

app.use("/api/auth", require("./routes/auth"));
app.use("/api/users", require("./routes/users"));
app.use("/api/campaigns", require("./routes/campaigns"));
app.use("/api/submissions", require("./routes/submissions"));
app.use("/api/cron", require("./routes/cron"));
app.get("/api/health", (req, res) => res.json({ status: "ok" }));

const seedAdmin = async () => {
  const adminEmail = process.env.ADMIN_EMAIL || "admin@compantiontool.com";
  const adminPass = process.env.ADMIN_PASSWORD || "admin123";
  const existing = await db.execute({ sql: "SELECT id FROM users WHERE email = ?", args: [adminEmail] });
  if (!existing.rows.length) {
    const hashed = await bcrypt.hash(adminPass, 10);
    await db.execute({
      sql: "INSERT INTO users (email, password, name, role, approved) VALUES (?, ?, 'Admin', 'admin', 1)",
      args: [adminEmail, hashed]
    });
    console.log(`✅ Admin seeded: ${adminEmail} / ${adminPass}`);
  }
};

const start = async () => {
  await initDb();
  await seedAdmin();
  const PORT = process.env.PORT || 3001;
  app.listen(PORT, () => {
    console.log(`🚀 Companion Tool backend running on port ${PORT}`);
    // On shared hosting the process sleeps when idle, so an external cron hits
    // /api/cron/track instead. Set DISABLE_INTERNAL_TRACKER=1 there to avoid
    // duplicate refreshes. Locally/on a VPS, leave it unset for the 4h interval.
    if (process.env.DISABLE_INTERNAL_TRACKER === "1") {
      console.log("⏸️  Internal view tracker disabled — driven by external cron");
    } else {
      startTracker();
    }
  });
};

start().catch(console.error);
