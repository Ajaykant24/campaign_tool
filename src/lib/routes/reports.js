import { Hono } from "hono";
import { authMiddleware, requireStaff } from "../middleware/auth.js";
import {
  gatherClipperReport,
  gatherAllClippersSummary,
  renderClipperReportPDF,
  renderAllClippersSummaryPDF,
} from "../services/reports.js";

const router = new Hono();

// Resolve a campaign_id query param into { campaignId, campaignLabel }.
// Empty/missing = "All Campaigns" (no filter).
async function resolveCampaignFilter(c) {
  const raw = c.req.query("campaign_id");
  const campaignId = raw ? parseInt(raw) : null;
  if (!campaignId) return { campaignId: null, campaignLabel: "All Campaigns" };
  const r = await c.get("db").execute({ sql: "SELECT name FROM campaigns WHERE id = ?", args: [campaignId] });
  return { campaignId, campaignLabel: r.rows[0]?.name || "All Campaigns" };
}

function sendPdf(bytes, filename) {
  return new Response(bytes, {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="${filename}"`,
    },
  });
}

// GET /reports/my — any logged-in user downloads their OWN report.
router.get("/my", authMiddleware, async (c) => {
  const db = c.get("db");
  try {
    const { campaignId, campaignLabel } = await resolveCampaignFilter(c);
    const data = await gatherClipperReport(db, c.get("user").id, campaignId);
    if (!data) return c.json({ error: "User not found" }, 404);
    const buffer = await renderClipperReportPDF(data, { title: "My Report", campaignLabel });
    return sendPdf(buffer, `my-report-${new Date().toISOString().slice(0, 10)}.pdf`);
  } catch (err) {
    console.error("GET /reports/my error:", err.message);
    return c.json({ error: "Failed to generate report" }, 500);
  }
});

// GET /reports/clipper/:id — staff downloads any one clipper's full report.
router.get("/clipper/:id", authMiddleware, requireStaff, async (c) => {
  const db = c.get("db");
  try {
    const { campaignId, campaignLabel } = await resolveCampaignFilter(c);
    const data = await gatherClipperReport(db, c.req.param("id"), campaignId);
    if (!data) return c.json({ error: "User not found" }, 404);
    const buffer = await renderClipperReportPDF(data, { title: "Clipper Report", campaignLabel });
    const safeName = (data.user.name || "clipper").replace(/[^a-z0-9]+/gi, "-").toLowerCase();
    return sendPdf(buffer, `${safeName}-report-${new Date().toISOString().slice(0, 10)}.pdf`);
  } catch (err) {
    console.error("GET /reports/clipper/:id error:", err.message);
    return c.json({ error: "Failed to generate report" }, 500);
  }
});

// GET /reports/all-clippers — staff downloads a summary of every clipper.
router.get("/all-clippers", authMiddleware, requireStaff, async (c) => {
  const db = c.get("db");
  try {
    const { campaignId, campaignLabel } = await resolveCampaignFilter(c);
    const rows = await gatherAllClippersSummary(db, campaignId);
    const buffer = await renderAllClippersSummaryPDF(rows, { title: "All Clippers Report", campaignLabel });
    return sendPdf(buffer, `all-clippers-report-${new Date().toISOString().slice(0, 10)}.pdf`);
  } catch (err) {
    console.error("GET /reports/all-clippers error:", err.message);
    return c.json({ error: "Failed to generate report" }, 500);
  }
});

export default router;
