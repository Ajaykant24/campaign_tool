const express = require("express");
const router = express.Router();
const { db } = require("../db");
const { authMiddleware, requireStaff } = require("../middleware/auth");
const {
  gatherClipperReport,
  gatherAllClippersSummary,
  renderClipperReportPDF,
  renderAllClippersSummaryPDF,
} = require("../services/reports");

// Resolve a campaign_id query param into { campaignId, campaignLabel }.
// Empty/missing = "All Campaigns" (no filter).
async function resolveCampaignFilter(req) {
  const campaignId = req.query.campaign_id ? parseInt(req.query.campaign_id) : null;
  if (!campaignId) return { campaignId: null, campaignLabel: "All Campaigns" };
  const r = await db.execute({ sql: "SELECT name FROM campaigns WHERE id = ?", args: [campaignId] });
  return { campaignId, campaignLabel: r.rows[0]?.name || "All Campaigns" };
}

function sendPdf(res, buffer, filename) {
  res.setHeader("Content-Type", "application/pdf");
  res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
  res.send(buffer);
}

// GET /reports/my — any logged-in user downloads their OWN report.
router.get("/my", authMiddleware, async (req, res) => {
  try {
    const { campaignId, campaignLabel } = await resolveCampaignFilter(req);
    const data = await gatherClipperReport(req.user.id, campaignId);
    if (!data) return res.status(404).json({ error: "User not found" });
    const buffer = await renderClipperReportPDF(data, { title: "My Report", campaignLabel });
    sendPdf(res, buffer, `my-report-${new Date().toISOString().slice(0, 10)}.pdf`);
  } catch (err) {
    console.error("GET /reports/my error:", err.message);
    res.status(500).json({ error: "Failed to generate report" });
  }
});

// GET /reports/clipper/:id — staff downloads any one clipper's full report.
router.get("/clipper/:id", authMiddleware, requireStaff, async (req, res) => {
  try {
    const { campaignId, campaignLabel } = await resolveCampaignFilter(req);
    const data = await gatherClipperReport(req.params.id, campaignId);
    if (!data) return res.status(404).json({ error: "User not found" });
    const buffer = await renderClipperReportPDF(data, { title: "Clipper Report", campaignLabel });
    const safeName = (data.user.name || "clipper").replace(/[^a-z0-9]+/gi, "-").toLowerCase();
    sendPdf(res, buffer, `${safeName}-report-${new Date().toISOString().slice(0, 10)}.pdf`);
  } catch (err) {
    console.error("GET /reports/clipper/:id error:", err.message);
    res.status(500).json({ error: "Failed to generate report" });
  }
});

// GET /reports/all-clippers — staff downloads a summary of every clipper.
router.get("/all-clippers", authMiddleware, requireStaff, async (req, res) => {
  try {
    const { campaignId, campaignLabel } = await resolveCampaignFilter(req);
    const rows = await gatherAllClippersSummary(campaignId);
    const buffer = await renderAllClippersSummaryPDF(rows, { title: "All Clippers Report", campaignLabel });
    sendPdf(res, buffer, `all-clippers-report-${new Date().toISOString().slice(0, 10)}.pdf`);
  } catch (err) {
    console.error("GET /reports/all-clippers error:", err.message);
    res.status(500).json({ error: "Failed to generate report" });
  }
});

module.exports = router;
