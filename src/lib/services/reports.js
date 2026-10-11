// PDF report generation — submissions + payments, per clipper or summarized
// across all clippers, optionally scoped to one campaign. pdf-lib (pure JS,
// WebCrypto-runtime friendly, no filesystem access) — pdfkit reads its font
// metrics off disk via Node `fs`, which doesn't exist in the Workers runtime.
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import { applyTieredEarnings } from "./earnings.js";

const money = (n) => `Rs ${Number(n || 0).toFixed(2)}`; // base font lacks a ₹ glyph
const dateStr = (s) => (s ? new Date(String(s).replace(" ", "T") + "Z").toISOString().slice(0, 10) : "-");

// ─── Data gathering ─────────────────────────────────────────────────────────

// Full report for one clipper: their submissions, payment records, and a
// summary — optionally scoped to a single campaign. Submissions carry every
// field applyTieredEarnings() needs so daily-quota/tiered campaigns come out
// with the SAME corrected per-clip earnings shown everywhere else in the app
// (the older /users/:id/stats endpoint skips this correction — don't repeat that gap).
export async function gatherClipperReport(db, clipperId, campaignId) {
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
              WHEN c.payment_type='flat' THEN c.flat_rate ELSE c.cpm * s.views / 1000.0 END, 2) as earnings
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
export async function gatherAllClippersSummary(db, campaignId) {
  const usersRes = await db.execute("SELECT id, name, email FROM users WHERE role = 'clipper' ORDER BY name ASC");
  const clippers = usersRes.rows;

  const subArgs = campaignId ? [campaignId] : [];
  const subRes = await db.execute({
    sql: `SELECT s.id, s.clipper_id, s.campaign_id, s.views, s.status, s.submitted_at,
            c.payment_type, c.cpm, c.flat_rate, c.min_views, c.daily_quota, c.low_cpm, c.monthly_quota, c.monthly_bonus,
            ROUND(CASE WHEN c.min_views > 0 AND s.views < c.min_views THEN 0
              WHEN c.payment_type='flat' THEN c.flat_rate ELSE c.cpm * s.views / 1000.0 END, 2) as earnings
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
// pdf-lib has no auto text-flow/pagination (unlike pdfkit) — every coordinate
// below is placed explicitly, same as the original code already did (it never
// relied on pdfkit's flow either, just its top-down y-axis). PdfWriter below
// is a thin pdfkit-shaped wrapper (text/rect/line/addPage, top-down y) so the
// drawHeader/drawTable layout logic ports over almost unchanged.

const PAGE_WIDTH = 595.28;  // A4 in points
const PAGE_HEIGHT = 841.89;
const PAGE_BOTTOM = 760;
const MARGIN_LEFT = 40;
const BLACK = rgb(0, 0, 0);
const GRAY_HEAD = rgb(0.4, 0.4, 0.4);
const GRAY_BODY = rgb(0.2, 0.2, 0.2);
const GRAY_LINE = rgb(0.93, 0.93, 0.93);
const ORANGE = rgb(1, 0.42, 0);
const WHITE = rgb(1, 1, 1);
const DARK = rgb(0.07, 0.07, 0.07);

class PdfWriter {
  constructor(pdfDoc, font, boldFont) {
    this.pdfDoc = pdfDoc;
    this.font = font;
    this.boldFont = boldFont;
    this.page = pdfDoc.addPage([PAGE_WIDTH, PAGE_HEIGHT]);
  }

  addPage() {
    this.page = this.pdfDoc.addPage([PAGE_WIDTH, PAGE_HEIGHT]);
  }

  // Truncate with an ellipsis so a long value never overlaps the next column
  // (pdf-lib, unlike pdfkit, won't wrap/clip text for us).
  _fit(str, font, size, maxWidth) {
    let s = String(str);
    if (font.widthOfTextAtSize(s, size) <= maxWidth) return s;
    while (s.length > 1 && font.widthOfTextAtSize(s + "…", size) > maxWidth) s = s.slice(0, -1);
    return s + "…";
  }

  // x,y here are pdfkit-style TOP-DOWN coordinates (y=0 at the top), matching
  // the original layout code. `size` is the font size.
  text(str, x, y, { width, align = "left", size = 9, color = BLACK, bold = false } = {}) {
    const font = bold ? this.boldFont : this.font;
    const s = width ? this._fit(str, font, size, width) : String(str);
    let drawX = x;
    if (width && align !== "left") {
      const w = font.widthOfTextAtSize(s, size);
      if (align === "right") drawX = x + width - w;
      else if (align === "center") drawX = x + (width - w) / 2;
    }
    this.page.drawText(s, { x: drawX, y: PAGE_HEIGHT - y - size, size, font, color });
  }

  rect(x, y, width, height, color) {
    this.page.drawRectangle({ x, y: PAGE_HEIGHT - y - height, width, height, color });
  }

  line(x1, y1, x2, y2, color = GRAY_LINE, thickness = 0.5) {
    this.page.drawLine({
      start: { x: x1, y: PAGE_HEIGHT - y1 },
      end: { x: x2, y: PAGE_HEIGHT - y2 },
      thickness,
      color,
    });
  }
}

function drawHeader(w, title, subtitleLines) {
  w.text(title, MARGIN_LEFT, 40, { size: 18, color: DARK, bold: true });
  let y = 66;
  for (const line of subtitleLines) {
    w.text(line, MARGIN_LEFT, y, { size: 9, color: GRAY_HEAD });
    y += 13;
  }
  return y + 10;
}

// Minimal table drawer: fixed column x-offsets, header row repeated on
// pagination. `cols` = [{ label, width, key, align }].
function drawTable(w, startY, cols, rows) {
  let y = startY;
  const tableWidth = cols.reduce((a, c) => a + c.width, 0);
  const drawRowHeader = () => {
    w.rect(MARGIN_LEFT, y, tableWidth, 16, ORANGE);
    let x = MARGIN_LEFT;
    for (const c of cols) {
      w.text(c.label, x + 3, y + 4, { width: c.width - 6, align: c.align || "left", size: 8, color: WHITE, bold: true });
      x += c.width;
    }
    y += 18;
  };
  drawRowHeader();
  for (const row of rows) {
    if (y > PAGE_BOTTOM) {
      w.addPage();
      y = 40;
      drawRowHeader();
    }
    let x = MARGIN_LEFT;
    for (const c of cols) {
      const val = row[c.key] ?? "-";
      w.text(String(val), x + 3, y + 3, { width: c.width - 6, align: c.align || "left", size: 8, color: GRAY_BODY });
      x += c.width;
    }
    w.line(MARGIN_LEFT, y + 16, MARGIN_LEFT + tableWidth, y + 16);
    y += 18;
  }
  return y + 10;
}

async function newWriter() {
  const pdfDoc = await PDFDocument.create();
  const font = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const boldFont = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
  return { pdfDoc, w: new PdfWriter(pdfDoc, font, boldFont) };
}

export async function renderClipperReportPDF({ user, submissions, payments, summary }, { title, campaignLabel }) {
  const { pdfDoc, w } = await newWriter();
  let y = drawHeader(w, title, [
    `${user.name}  ·  ${user.email}`,
    `Campaign: ${campaignLabel}`,
    `Generated: ${new Date().toISOString().slice(0, 10)}`,
  ]);

  w.text("Summary", MARGIN_LEFT, y, { size: 11, color: DARK, bold: true });
  y += 16;
  const summaryLines = [
    `Submissions: ${summary.total_submissions}  (${summary.approved} approved, ${summary.pending} pending, ${summary.rejected} rejected)`,
    `Total Views: ${summary.total_views.toLocaleString()}`,
    `Total Earned: ${money(summary.total_earned)}`,
    `Total Paid: ${money(summary.total_paid)}`,
    `Total Pending Payout: ${money(summary.total_pending)}`,
  ];
  for (const line of summaryLines) { w.text(line, MARGIN_LEFT, y, { size: 9, color: GRAY_BODY }); y += 13; }
  y += 10;

  w.text("Submissions", MARGIN_LEFT, y, { size: 11, color: DARK, bold: true });
  y += 16;
  y = drawTable(w, y,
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

  if (y > PAGE_BOTTOM - 40) { w.addPage(); y = 40; }
  w.text("Payments", MARGIN_LEFT, y, { size: 11, color: DARK, bold: true });
  y += 16;
  drawTable(w, y,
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

  return pdfDoc.save();
}

export async function renderAllClippersSummaryPDF(rows, { title, campaignLabel }) {
  const { pdfDoc, w } = await newWriter();
  const y = drawHeader(w, title, [
    `Campaign: ${campaignLabel}`,
    `Generated: ${new Date().toISOString().slice(0, 10)}`,
    `${rows.length} clipper${rows.length !== 1 ? "s" : ""}`,
  ]);

  drawTable(w, y,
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

  return pdfDoc.save();
}
