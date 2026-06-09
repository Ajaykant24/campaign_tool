const app = require("../backend/app");
const { ensureReady } = require("../backend/db");

// Vercel serverless entry. ensureReady() lazily runs schema init + admin seed
// once per warm instance, then delegates the request to the Express app.
module.exports = async (req, res) => {
  await ensureReady();
  return app(req, res);
};
