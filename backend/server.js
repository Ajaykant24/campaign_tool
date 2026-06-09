require("dotenv").config();
const app = require("./app");
const { ensureReady } = require("./db");
const { startTracker } = require("./services/viewTracker");

// Local-dev / VPS entry point. On Vercel the app is served via api/index.js
// (serverless) instead, so this file's listen + interval tracker never run there.
const start = async () => {
  await ensureReady();
  const PORT = process.env.PORT || 3001;
  app.listen(PORT, () => {
    console.log(`🚀 Companion Tool backend running on port ${PORT}`);
    if (process.env.DISABLE_INTERNAL_TRACKER === "1") {
      console.log("⏸️  Internal view tracker disabled — driven by external cron");
    } else {
      startTracker();
    }
  });
};

start().catch(console.error);
