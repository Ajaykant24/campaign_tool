const express = require("express");
const router = express.Router();
const { db } = require("../db");
const { authMiddleware, requirePermission } = require("../middleware/auth");
const { notifyRole } = require("../services/notify");

// GET /prompts — any logged-in user (clipper or staff) can read the list.
// Global/shared content, not per-user, so no ownership scoping needed.
router.get("/", authMiddleware, async (req, res) => {
  const result = await db.execute("SELECT * FROM prompts ORDER BY id ASC");
  res.json(result.rows);
});

// POST /prompts — admin creates a new prompt.
router.post("/", authMiddleware, requirePermission("prompts"), async (req, res) => {
  const { title, description, body } = req.body;
  if (!title || !title.trim()) return res.status(400).json({ error: "Title is required" });

  const result = await db.execute({
    sql: "INSERT INTO prompts (title, description, body, created_by) VALUES (?, ?, ?, ?)",
    args: [title.trim(), description || "", body || "", req.user.id],
  });
  const newId = Number(result.lastInsertRowid);

  // Let clippers know a new official prompt is available.
  await notifyRole("clipper", {
    type: "prompt",
    title: "New prompt added",
    body: title.trim(),
    link: "/dashboard/prompts",
  }).catch(() => {});

  res.json({ id: newId, message: "Prompt created" });
});

// PATCH /prompts/:id — admin edits a prompt.
router.patch("/:id", authMiddleware, requirePermission("prompts"), async (req, res) => {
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
  await db.execute({ sql: "DELETE FROM prompts WHERE id = ?", args: [req.params.id] });
  res.json({ message: "Prompt deleted" });
});

module.exports = router;
