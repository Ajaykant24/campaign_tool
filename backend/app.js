require("dotenv").config();
const express = require("express");
const cors = require("cors");

const app = express();
app.use(cors({ origin: process.env.FRONTEND_URL || "*" }));
app.use(express.json({ limit: "2mb" }));

app.use("/api/auth", require("./routes/auth"));
app.use("/api/users", require("./routes/users"));
app.use("/api/campaigns", require("./routes/campaigns"));
app.use("/api/submissions", require("./routes/submissions"));
app.use("/api/cron", require("./routes/cron"));
app.use("/api/payments", require("./routes/payments"));
app.use("/api/social-accounts", require("./routes/socialAccounts"));
app.use("/api/notifications", require("./routes/notifications"));
app.get("/api/health", (req, res) => res.json({ status: "ok" }));

// Global error handler — catches unhandled async route errors and returns JSON
app.use((err, req, res, next) => {
  console.error("Unhandled error:", err.message);
  res.status(err.status || 500).json({ error: err.message || "Internal server error" });
});

module.exports = app;
