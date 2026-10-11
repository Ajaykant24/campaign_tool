import { Hono } from "hono";
import { authMiddleware, requirePermission, effectiveOrgId } from "../middleware/auth.js";
import { notifyRole } from "../services/notify.js";

const router = new Hono();

// Loads a prompt and 404s if it doesn't exist or belongs to a different org.
async function loadPromptInOrg(c, id) {
  const r = await c.get("db").execute({ sql: "SELECT * FROM prompts WHERE id = ?", args: [id] });
  if (!r.rows.length || Number(r.rows[0].org_id) !== effectiveOrgId(c)) {
    return null;
  }
  return r.rows[0];
}

// GET /prompts — any logged-in user (clipper or staff) sees their own org's
// prompts. Shared within an org, not per-user, but still org-scoped so one
// org's official prompts never show up for another org's clippers.
router.get("/", authMiddleware, async (c) => {
  const result = await c.get("db").execute({ sql: "SELECT * FROM prompts WHERE org_id = ? ORDER BY id ASC", args: [effectiveOrgId(c)] });
  return c.json(result.rows);
});

// POST /prompts — admin creates a new prompt.
router.post("/", authMiddleware, requirePermission("prompts"), async (c) => {
  const db = c.get("db");
  const { title, description, body } = await c.req.json().catch(() => ({}));
  if (!title || !title.trim()) return c.json({ error: "Title is required" }, 400);

  const orgId = effectiveOrgId(c);
  const result = await db.execute({
    sql: "INSERT INTO prompts (title, description, body, created_by, org_id) VALUES (?, ?, ?, ?, ?)",
    args: [title.trim(), description || "", body || "", c.get("user").id, orgId],
  });
  const newId = Number(result.lastInsertRowid);

  // Let this org's clippers know a new official prompt is available.
  await notifyRole(db, c.env, "clipper", {
    type: "prompt",
    title: "New prompt added",
    body: title.trim(),
    link: "/dashboard/prompts",
  }, orgId).catch(() => {});

  return c.json({ id: newId, message: "Prompt created" });
});

// PATCH /prompts/:id — admin edits a prompt.
router.patch("/:id", authMiddleware, requirePermission("prompts"), async (c) => {
  const id = c.req.param("id");
  if (!(await loadPromptInOrg(c, id))) return c.json({ error: "Prompt not found" }, 404);
  const { title, description, body } = await c.req.json().catch(() => ({}));
  await c.get("db").execute({
    sql: `UPDATE prompts SET
            title = COALESCE(?, title),
            description = COALESCE(?, description),
            body = COALESCE(?, body),
            updated_at = CURRENT_TIMESTAMP
          WHERE id = ?`,
    args: [title || null, description !== undefined ? description : null, body !== undefined ? body : null, id],
  });
  return c.json({ message: "Prompt updated" });
});

// DELETE /prompts/:id — admin removes a prompt.
router.delete("/:id", authMiddleware, requirePermission("prompts"), async (c) => {
  const id = c.req.param("id");
  if (!(await loadPromptInOrg(c, id))) return c.json({ error: "Prompt not found" }, 404);
  await c.get("db").execute({ sql: "DELETE FROM prompts WHERE id = ?", args: [id] });
  return c.json({ message: "Prompt deleted" });
});

export default router;
