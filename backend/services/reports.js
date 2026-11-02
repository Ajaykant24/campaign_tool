// PDF report generation — submissions + payments, per clipper or summarized
// across all clippers, optionally scoped to one campaign. Server-side with
// pdfkit (pure JS, no headless browser/native deps) since this app runs on
// Vercel serverless and has hit platform limits before with heavier tooling.

const { db } = require("../db");
const { applyTieredEarnings } = require("./earnings");

// Loaded lazily (not at module top) so that if pdfkit ever fails to load in a
// given runtime, it only breaks report generation — never app.js's cold start,
// which would otherwise take down every other route in the app with it.
let _PDFDocument;
function getPDFDocument() {
  if (!_PDFDocument) _PDFDocument = require("pdfkit");
  return _PDFDocument;
}

const money = (n) => `Rs ${Number(n || 0).toFixed(2)}`; // pdfkit's base font lacks a ₹ glyph
const dateStr = (s) => (s ? new Date(String(s).replace(" ", "T") + "Z").toISOString().slice(0, 10) : "-");

// ─── Data gathering ─────────────────────────────────────────────────────────

// Full report for one clipper: their submissions, payment records, and a
// summary — optionally scoped to a single campaign. Submissions carry every
// field applyTieredEarnings() needs so daily-quota/tiered campaigns come out
// with the SAME corrected per-clip earnings shown everywhere else in the app
// (the older /users/:id/stats endpoint skips this correction — don't repeat that gap).
async function gatherClipperReport(clipperId, campaignId) {
  const userRes = await db.execute({
    sql: "SELECT id, email, name, upi_id, payout_qr, created_at FROM users WHERE id = ?",
    args: [clipperId],
  });
  if (!userRes.rows.length) return null;
  const user = userRes.rows[0];

  const subArgs = campaignId ? [clipperId, campaignId] : [clipperId];
  const subRes = await db.execute({
    sql: `SELECT s.id, s.video_url, s.title, s.views, s.status, s.submitted_at,
            s.campaign_id, s.clipper_id,
            c.name as campaign_name, c.payment_type, c.cpm, c.flat_rate, c.min_views,
            c.daily_quota, c.low_cpm, c.monthly_quota, c.monthly_bonus,
            ROUND(CASE WHEN c.min_views > 0 AND s.views < c.min_views THEN 0
              WHEN c.payment_type='flat' THEN COALESCE(s.rate_flat_rate, c.flat_rate) ELSE COALESCE(s.rate_cpm, c.cpm) * s.views / 1000.0 END, 2) as earnings
          FROM submissions s JOIN campaigns c ON s.campaign_id = c.id
          WHERE s.clipper_id = ? ${campaignId ? "AND s.campaign_id = ?" : ""}
          ORDER BY s.submitted_at DESC`,
    args: subArgs,
  });
  const submissions = applyTieredEarnings(subRes.rows);

  const payArgs = campaignId ? [clipperId, campaignId] : [clipperId];
  const payRes = await db.execute({
    sql: `SELECT id, campaign_id, campaign_name, source, views, cpm, clips, earning, status, note, created_at, completed_at
          FROM payment_records WHERE clipper_id = ? ${campaignId ? "AND campaign_id = ?" : ""}
          ORDER BY created_at DESC`,
    args: payArgs,
  });
  const payments = payRes.rows;

  const approved = submissions.filter((s) => s.status === "approved");
  const summary = {
    total_submissions: submissions.length,
    approved: approved.length,
    rejected: submissions.filter((s) => s.status === "rejected").length,
    pending: submissions.filter((s) => s.status === "pending").length,
    total_views: approved.reduce((a, s) => a + Number(s.views || 0), 0),
    total_earned: approved.reduce((a, s) => a + Number(s.earnings || 0), 0),
    total_paid: payments.filter((p) => p.status === "completed").reduce((a, p) => a + Number(p.earning || 0), 0),
    total_pending: payments.filter((p) => p.status === "pending").reduce((a, p) => a + Number(p.earning || 0), 0),
  };

  return { user, submissions, payments, summary };
}

// One row per clipper — submission count, views, earned, paid, pending —
// optionally scoped to a single campaign.
async function gatherAllClippersSummary(campaignId) {
  const usersRes = await db.execute("SELECT id, name, email FROM users WHERE role = 'clipper' ORDER BY name ASC");
  const clippers = usersRes.rows;

  const subArgs = campaignId ? [campaignId] : [];
  const subRes = await db.execute({
    sql: `SELECT s.id, s.clipper_id, s.campaign_id, s.views, s.status, s.submitted_at,
            c.payment_type, c.cpm, c.flat_rate, c.min_views, c.daily_quota, c.low_cpm, c.monthly_quota, c.monthly_bonus,
            ROUND(CASE WHEN c.min_views > 0 AND s.views < c.min_views THEN 0
              WHEN c.payment_type='flat' THEN COALESCE(s.rate_flat_rate, c.flat_rate) ELSE COALESCE(s.rate_cpm, c.cpm) * s.views / 1000.0 END, 2) as earnings
          FROM submissions s JOIN campaigns c ON s.campaign_id = c.id
          ${campaignId ? "WHERE s.campaign_id = ?" : ""}`,
    args: subArgs,
  });
  const submissions = applyTieredEarnings(subRes.rows);

  const payArgs = campaignId ? [campaignId] : [];
  const payRes = await db.execute({
    sql: `SELECT clipper_id, earning, status FROM payment_records ${campaignId ? "WHERE campaign_id = ?" : ""}`,
    args: payArgs,
  });
  const payments = payRes.rows;

  return clippers.map((u) => {
    const subs = submissions.filter((s) => String(s.clipper_id) === String(u.id));
    const pays = payments.filter((p) => String(p.clipper_id) === String(u.id));
    const approved = subs.filter((s) => s.status === "approved");
    return {
      clipper_id: u.id,
      name: u.name,
      email: u.email,
      submission_count: subs.length,
      total_views: approved.reduce((a, s) => a + Number(s.views || 0), 0),
      total_earned: approved.reduce((a, s) => a + Number(s.earnings || 0), 0),
      total_paid: pays.filter((p) => p.status === "completed").reduce((a, p) => a + Number(p.earning || 0), 0),
      total_pending: pays.filter((p) => p.status === "pending").reduce((a, p) => a + Number(p.earning || 0), 0),
    };
  });
}

// ─── PDF rendering ──────────────────────────────────────────────────────────

const PAGE_BOTTOM = 760;
const MARGIN_LEFT = 40;

function drawHeader(doc, title, subtitleLines) {
  doc.fontSize(18).fillColor("#111").text(title, MARGIN_LEFT, 40);
  doc.fontSize(9).fillColor("#666");
  let y = 66;
  for (const line of subtitleLines) {
    doc.text(line, MARGIN_LEFT, y);
    y += 13;
  }
  doc.fillColor("#000");
  return y + 10;
}

// Minimal table drawer: fixed column x-offsets, header row repeated on
// pagination. `cols` = [{ label, width, key, align }].
function drawTable(doc, startY, cols, rows) {
  let y = startY;
  const drawRowHeader = () => {
    doc.fontSize(8).fillColor("#fff");
    doc.rect(MARGIN_LEFT, y, cols.reduce((a, c) => a + c.width, 0), 16).fill("#FF6B00");
    let x = MARGIN_LEFT;
    for (const c of cols) {
      doc.fillColor("#fff").text(c.label, x + 3, y + 4, { width: c.width - 6, align: c.align || "left" });
      x += c.width;
    }
    doc.fillColor("#000");
    y += 18;
  };
  drawRowHeader();
  doc.fontSize(8);
  for (const row of rows) {
    if (y > PAGE_BOTTOM) {
      doc.addPage();
      y = 40;
      drawRowHeader();
    }
    let x = MARGIN_LEFT;
    for (const c of cols) {
      const val = row[c.key] ?? "-";
      doc.text(String(val), x + 3, y + 3, { width: c.width - 6, align: c.align || "left" });
      x += c.width;
    }
    doc.moveTo(MARGIN_LEFT, y + 16).lineTo(MARGIN_LEFT + cols.reduce((a, c) => a + c.width, 0), y + 16)
      .strokeColor("#eee").lineWidth(0.5).stroke();
    y += 18;
  }
  return y + 10;
}

function pdfToBuffer(doc) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    doc.on("data", (c) => chunks.push(c));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);
    doc.end();
  });
}

async function renderClipperReportPDF({ user, submissions, payments, summary }, { title, campaignLabel }) {
  const PDFDocument = getPDFDocument();
  const doc = new PDFDocument({ margin: 40, size: "A4" });
  let y = drawHeader(doc, title, [
    `${user.name}  ·  ${user.email}`,
    `Campaign: ${campaignLabel}`,
    `Generated: ${new Date().toISOString().slice(0, 10)}`,
  ]);

  doc.fontSize(11).fillColor("#111").text("Summary", MARGIN_LEFT, y);
  y += 16;
  doc.fontSize(9).fillColor("#333");
  const summaryLines = [
    `Submissions: ${summary.total_submissions}  (${summary.approved} approved, ${summary.pending} pending, ${summary.rejected} rejected)`,
    `Total Views: ${summary.total_views.toLocaleString()}`,
    `Total Earned: ${money(summary.total_earned)}`,
    `Total Paid: ${money(summary.total_paid)}`,
    `Total Pending Payout: ${money(summary.total_pending)}`,
  ];
  for (const line of summaryLines) { doc.text(line, MARGIN_LEFT, y); y += 13; }
  y += 10;
  doc.fillColor("#000");

  doc.fontSize(11).text("Submissions", MARGIN_LEFT, y);
  y += 16;
  y = drawTable(doc, y,
    [
      { label: "Campaign", key: "campaign_name", width: 110 },
      { label: "Status", key: "status", width: 60 },
      { label: "Views", key: "views_fmt", width: 65, align: "right" },
      { label: "Earnings", key: "earnings_fmt", width: 75, align: "right" },
      { label: "Submitted", key: "submitted_fmt", width: 85 },
    ],
    submissions.map((s) => ({
      ...s,
      views_fmt: Number(s.views || 0).toLocaleString(),
      earnings_fmt: money(s.earnings),
      submitted_fmt: dateStr(s.submitted_at),
    }))
  );

  if (y > PAGE_BOTTOM - 40) { doc.addPage(); y = 40; }
  doc.fontSize(11).text("Payments", MARGIN_LEFT, y);
  y += 16;
  drawTable(doc, y,
    [
      { label: "Campaign", key: "campaign_name", width: 130 },
      { label: "Source", key: "source", width: 60 },
      { label: "Status", key: "status", width: 65 },
      { label: "Amount", key: "earning_fmt", width: 75, align: "right" },
      { label: "Created", key: "created_fmt", width: 85 },
    ],
    payments.map((p) => ({
      ...p,
      earning_fmt: money(p.earning),
      created_fmt: dateStr(p.created_at),
    }))
  );

  return pdfToBuffer(doc);
}

async function renderAllClippersSummaryPDF(rows, { title, campaignLabel }) {
  const PDFDocument = getPDFDocument();
  const doc = new PDFDocument({ margin: 40, size: "A4" });
  const y = drawHeader(doc, title, [
    `Campaign: ${campaignLabel}`,
    `Generated: ${new Date().toISOString().slice(0, 10)}`,
    `${rows.length} clipper${rows.length !== 1 ? "s" : ""}`,
  ]);

  drawTable(doc, y,
    [
      { label: "Name", key: "name", width: 110 },
      { label: "Email", key: "email", width: 145 },
      { label: "Clips", key: "submission_count", width: 45, align: "right" },
      { label: "Views", key: "views_fmt", width: 65, align: "right" },
      { label: "Earned", key: "earned_fmt", width: 65, align: "right" },
      { label: "Paid", key: "paid_fmt", width: 55, align: "right" },
      { label: "Pending", key: "pending_fmt", width: 55, align: "right" },
    ],
    rows.map((r) => ({
      ...r,
      views_fmt: r.total_views.toLocaleString(),
      earned_fmt: money(r.total_earned),
      paid_fmt: money(r.total_paid),
      pending_fmt: money(r.total_pending),
    }))
  );

  return pdfToBuffer(doc);
}

module.exports = { gatherClipperReport, gatherAllClippersSummary, renderClipperReportPDF, renderAllClippersSummaryPDF };
