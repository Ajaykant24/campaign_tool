const express = require("express");
const router = express.Router();
const { db } = require("../db");
const { authMiddleware, requirePermission, effectiveOrgId } = require("../middleware/auth");
const { notifyRole } = require("../services/notify");

// Loads a prompt and 404s if it doesn't exist or belongs to a different org.
async function loadPromptInOrg(req, res, id) {
  const r = await db.execute({ sql: "SELECT * FROM prompts WHERE id = ?", args: [id] });
  if (!r.rows.length || Number(r.rows[0].org_id) !== effectiveOrgId(req)) {
    res.status(404).json({ error: "Prompt not found" });
    return null;
  }
  return r.rows[0];
}

// GET /prompts — any logged-in user (clipper or staff) sees their own org's
// prompts. Shared within an org, not per-user, but still org-scoped so one
// org's official prompts never show up for another org's clippers.
router.get("/", authMiddleware, async (req, res) => {
  const result = await db.execute({ sql: "SELECT * FROM prompts WHERE org_id = ? ORDER BY id ASC", args: [effectiveOrgId(req)] });
  res.json(result.rows);
});

// POST /prompts — admin creates a new prompt.
router.post("/", authMiddleware, requirePermission("prompts"), async (req, res) => {
  const { title, description, body } = req.body;
  if (!title || !title.trim()) return res.status(400).json({ error: "Title is required" });

  const orgId = effectiveOrgId(req);
  const result = await db.execute({
    sql: "INSERT INTO prompts (title, description, body, created_by, org_id) VALUES (?, ?, ?, ?, ?)",
    args: [title.trim(), description || "", body || "", req.user.id, orgId],
  });
  const newId = Number(result.lastInsertRowid);

  // Let this org's clippers know a new official prompt is available.
  // Fire-and-forget — see the identical note on campaign creation in
  // routes/campaigns.js: awaiting a clipper-wide fan-out here made creating
  // a prompt slow in an org with many clippers for no reason the admin
  // needed to wait on.
  notifyRole("clipper", {
    type: "prompt",
    title: "New prompt added",
    body: title.trim(),
    link: "/dashboard/prompts",
  }, orgId).catch(() => {});

  res.json({ id: newId, message: "Prompt created" });
});

// PATCH /prompts/:id — admin edits a prompt.
router.patch("/:id", authMiddleware, requirePermission("prompts"), async (req, res) => {
  if (!(await loadPromptInOrg(req, res, req.params.id))) return;
  const { title, description, body } = req.body;
  await db.execute({
    sql: `UPDATE prompts SET
            title = COALESCE(?, title),
            description = COALESCE(?, description),
            body = COALESCE(?, body),
            updated_at = CURRENT_TIMESTAMP
          WHERE id = ?`,
    args: [title || null, description !== undefined ? description : null, body !== undefined ? body : null, req.params.id],
  });
  res.json({ message: "Prompt updated" });
});

// DELETE /prompts/:id — admin removes a prompt.
router.delete("/:id", authMiddleware, requirePermission("prompts"), async (req, res) => {
  if (!(await loadPromptInOrg(req, res, req.params.id))) return;
  await db.execute({ sql: "DELETE FROM prompts WHERE id = ?", args: [req.params.id] });
  res.json({ message: "Prompt deleted" });
});

module.exports = router;
