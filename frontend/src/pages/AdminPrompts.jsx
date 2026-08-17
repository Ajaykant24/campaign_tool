import { useEffect, useState } from "react";
import { Plus, Trash2, Pencil, X } from "lucide-react";
import api from "../utils/api";

const empty = { title: "", description: "", body: "" };

export default function AdminPrompts() {
  const [prompts, setPrompts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState(empty);
  const [editId, setEditId] = useState(null);
  const [saving, setSaving] = useState(false);

  const fetchPrompts = async () => {
    const res = await api.get("/prompts");
    setPrompts(res.data);
    setLoading(false);
  };

  useEffect(() => { fetchPrompts(); }, []);

  const handleFormChange = (e) => setForm((f) => ({ ...f, [e.target.name]: e.target.value }));

  const openAdd = () => { setForm(empty); setEditId(null); setShowForm(true); };
  const openEdit = (p) => {
    setForm({ title: p.title, description: p.description || "", body: p.body || "" });
    setEditId(p.id);
    setShowForm(true);
  };
  const closeForm = () => { setShowForm(false); setEditId(null); setForm(empty); };

  const handleSave = async () => {
    if (!form.title.trim()) return;
    setSaving(true);
    try {
      if (editId) {
        await api.patch(`/prompts/${editId}`, form);
      } else {
        await api.post("/prompts", form);
      }
      closeForm();
      fetchPrompts();
    } catch (err) {
      alert(err.response?.data?.error || "Failed to save prompt");
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id) => {
    if (!confirm("Delete this prompt? Clippers will no longer be able to see or copy it.")) return;
    await api.delete(`/prompts/${id}`);
    fetchPrompts();
  };

  const textareaStyle = {
    background: "var(--input-bg, var(--bg))",
    border: "1px solid var(--border-strong)",
    borderRadius: "0.5rem",
    padding: "0.5rem 0.75rem",
    color: "var(--text)",
    outline: "none",
  };

  return (
    <div>
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-2xl font-bold text-[var(--text-strong)]">Prompts</h1>
          <p className="text-sm text-[var(--text-muted)] mt-0.5">Official text-on-screen &amp; caption prompts clippers can copy</p>
        </div>
        <button onClick={openAdd} className="btn-primary flex items-center gap-2">
          <Plus size={16} /> Add Prompt
        </button>
      </div>

      {/* Add / Edit Form */}
      {showForm && (
        <div className="card mb-6 border border-[#FF6B00]/30">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-sm font-semibold text-[var(--text-strong)]">{editId ? "Edit Prompt" : "Add Prompt"}</h2>
            <button onClick={closeForm} className="text-[var(--text-muted)] hover:text-[var(--text-strong)]"><X size={16} /></button>
          </div>
          <div className="space-y-3">
            <div>
              <label className="block text-xs text-[var(--text-muted)] mb-1">Heading</label>
              <input name="title" value={form.title} onChange={handleFormChange}
                placeholder="e.g. Text On Screen Prompt Universal" className="w-full" />
            </div>
            <div>
              <label className="block text-xs text-[var(--text-muted)] mb-1">Short description <span className="text-[var(--border-strong)]">(shown under the heading)</span></label>
              <input name="description" value={form.description} onChange={handleFormChange}
                placeholder="e.g. Use this prompt to get text on screen for general post..." className="w-full" />
            </div>
            <div>
              <label className="block text-xs text-[var(--text-muted)] mb-1">Prompt text <span className="text-[var(--border-strong)]">(what clippers copy)</span></label>
              <textarea
                name="body"
                rows={8}
                value={form.body}
                onChange={handleFormChange}
                placeholder="Paste or write the full prompt text..."
                className="w-full resize-none text-sm font-mono"
                style={textareaStyle}
              />
            </div>
          </div>
          <div className="flex gap-2 mt-4">
            <button onClick={handleSave} disabled={saving} className="btn-primary">
              {saving ? "Saving..." : editId ? "Save Changes" : "Add Prompt"}
            </button>
            <button onClick={closeForm} className="btn-secondary">Cancel</button>
          </div>
        </div>
      )}

      {loading ? (
        <div className="text-center py-16 text-[var(--text-dim)] text-sm animate-pulse">Loading...</div>
      ) : prompts.length === 0 ? (
        <div className="text-center py-16 text-[var(--text-dim)] text-sm">No prompts yet. Add your first one!</div>
      ) : (
        <div className="space-y-3">
          {prompts.map((p) => (
            <div key={p.id} className="card flex items-start justify-between gap-4">
              <div className="min-w-0 flex-1">
                <h3 className="text-sm font-bold text-[var(--text-strong)]">{p.title}</h3>
                {p.description && <p className="text-xs text-[var(--text-muted)] mt-0.5">{p.description}</p>}
                <p className="text-xs text-[var(--text-dim)] mt-2 line-clamp-2 font-mono">{p.body}</p>
              </div>
              <div className="flex gap-1 flex-shrink-0">
                <button onClick={() => openEdit(p)}
                  className="p-1.5 text-[var(--text-muted)] hover:text-[var(--text-strong)] hover:bg-[var(--border)] rounded-lg transition-colors">
                  <Pencil size={13} />
                </button>
                <button onClick={() => handleDelete(p.id)}
                  className="p-1.5 text-[var(--text-muted)] hover:text-red-400 hover:bg-red-400/10 rounded-lg transition-colors">
                  <Trash2 size={13} />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
