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
app.get("/api/health", (req, res) => res.json({ status: "ok" }));

module.exports = app;
