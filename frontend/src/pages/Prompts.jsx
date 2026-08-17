import { useEffect, useState } from "react";
import { Copy, Check, FileText } from "lucide-react";
import api from "../utils/api";

export default function Prompts() {
  const [prompts, setPrompts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [copiedId, setCopiedId] = useState(null);

  useEffect(() => {
    api.get("/prompts")
      .then((res) => setPrompts(res.data))
      .finally(() => setLoading(false));
  }, []);

  const handleCopy = (id, body) => {
    navigator.clipboard.writeText(body || "");
    setCopiedId(id);
    setTimeout(() => setCopiedId((cur) => (cur === id ? null : cur)), 2000);
  };

  if (loading) {
    return <div className="text-center py-24 text-[var(--text-dim)] text-sm animate-pulse">Loading prompts...</div>;
  }

  if (!prompts.length) {
    return (
      <div className="text-center py-24">
        <FileText size={28} className="mx-auto text-[var(--border-strong)] mb-3" />
        <p className="text-[var(--text-dim)] text-sm">No prompts available yet.</p>
      </div>
    );
  }

  return (
    <div>
      <p className="text-sm text-[var(--text-muted)] mb-5">Official prompts — copy and use them as-is.</p>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        {prompts.map((p) => (
          <div key={p.id} className="card flex flex-col">
            <h2 className="text-base font-bold text-[var(--text-strong)]">{p.title}</h2>
            {p.description && (
              <p className="text-xs text-[var(--text-muted)] mt-1 mb-3">{p.description}</p>
            )}
            <div
              className="text-sm text-[var(--text)] whitespace-pre-wrap line-clamp-5 rounded-xl p-3 mb-3 flex-1"
              style={{ background: "var(--bg)", border: "1px solid var(--border)" }}
            >
              {p.body}
            </div>
            <button
              onClick={() => handleCopy(p.id, p.body)}
              className="self-start flex items-center gap-1.5 text-xs px-2.5 py-1.5 rounded-lg border border-[var(--border-strong)] text-[var(--text-muted)] hover:text-[var(--text-strong)] hover:border-[var(--text-dim)] transition-all"
            >
              {copiedId === p.id ? (
                <><Check size={11} className="text-green-400" /> Copied!</>
              ) : (
                <><Copy size={11} /> Copy</>
              )}
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}
