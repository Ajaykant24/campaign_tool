import { useEffect, useState } from "react";
import { Database, Download, Save, RotateCcw, CheckCircle, AlertTriangle, ShieldCheck, Clock } from "lucide-react";
import api from "../utils/api";
import { formatDateTime } from "../utils/format";

export default function AdminBackup() {
  const [status, setStatus] = useState(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState("");        // "backup" | "download" | "restore"
  const [msg, setMsg] = useState(null);        // { ok, text }
  const [confirmText, setConfirmText] = useState("");

  const loadStatus = () =>
    api.get("/cron/backup/status").then((r) => setStatus(r.data)).catch(() => {}).finally(() => setLoading(false));

  useEffect(() => { loadStatus(); }, []);

  const backupNow = async () => {
    setBusy("backup"); setMsg(null);
    try {
      const r = await api.post("/cron/backup");
      const total = Object.values(r.data.counts || {}).reduce((a, b) => a + (Number(b) || 0), 0);
      setMsg({ ok: true, text: `Backup pushed to “${r.data.branch}” (${total} rows).` });
      loadStatus();
    } catch (err) {
      setMsg({ ok: false, text: err.response?.data?.error || err.response?.data?.reason || "Backup failed." });
    } finally { setBusy(""); }
  };

  const download = async () => {
    setBusy("download"); setMsg(null);
    try {
      const r = await api.get("/cron/backup/download", { responseType: "blob" });
      const url = URL.createObjectURL(r.data);
      const a = document.createElement("a");
      a.href = url;
      a.download = `campaign-backup-${new Date().toISOString().slice(0, 10)}.enc`;
      document.body.appendChild(a); a.click(); a.remove();
      URL.revokeObjectURL(url);
      setMsg({ ok: true, text: "Encrypted backup downloaded. Keep it with your BACKUP_SECRET." });
    } catch (err) {
      setMsg({ ok: false, text: err.response?.data?.error || "Download failed." });
    } finally { setBusy(""); }
  };

  const restoreLatest = async () => {
    setBusy("restore"); setMsg(null);
    try {
      const r = await api.post("/cron/backup/restore-latest", { confirm: "RESTORE" });
      const total = Object.values(r.data.restored || {}).reduce((a, b) => a + (Number(b) || 0), 0);
      setMsg({ ok: true, text: `Restored ${total} rows from the ${r.data.from ? formatDateTime(r.data.from) : "latest"} snapshot.` });
      setConfirmText("");
      loadStatus();
    } catch (err) {
      setMsg({ ok: false, text: err.response?.data?.error || "Restore failed." });
    } finally { setBusy(""); }
  };

  const configured = status?.configured;
  const last = status?.last;

  return (
    <div className="max-w-2xl">
      <div className="flex items-center gap-2 mb-1">
        <Database size={22} className="text-[#FF6B00]" />
        <h1 className="text-2xl font-bold text-[var(--text-strong)]">Backups</h1>
      </div>
      <p className="text-sm text-[var(--text-muted)] mb-6">
        Your database is backed up daily as an encrypted snapshot to a private branch. Run one now, download a copy, or restore.
      </p>

      {msg && (
        <div className={`mb-4 px-4 py-3 rounded-xl text-sm flex items-center gap-2 ${msg.ok ? "bg-green-400/10 border border-green-400/20 text-green-400" : "bg-red-400/10 border border-red-400/20 text-red-400"}`}>
          {msg.ok ? <CheckCircle size={15} /> : <AlertTriangle size={15} />} {msg.text}
        </div>
      )}

      {/* Status card */}
      <div className="bg-[var(--surface)] border border-[var(--border)] rounded-xl p-4 mb-4">
        {loading ? (
          <div className="text-sm text-[var(--text-dim)] animate-pulse">Loading…</div>
        ) : !configured ? (
          <div className="flex items-start gap-2 text-sm text-yellow-400">
            <AlertTriangle size={15} className="mt-0.5 flex-shrink-0" />
            <div>
              <div className="font-medium">Backups aren’t configured yet.</div>
              <div className="text-[var(--text-muted)] mt-1">
                Add <code className="text-[var(--text-strong)]">BACKUP_GITHUB_TOKEN</code> and <code className="text-[var(--text-strong)]">BACKUP_SECRET</code> in Vercel → Environment Variables, then redeploy.
              </div>
            </div>
          </div>
        ) : (
          <div className="space-y-2">
            <div className="flex items-center gap-1.5 text-sm text-green-400 font-medium">
              <ShieldCheck size={15} /> Backups are on
            </div>
            {last ? (
              <div className="text-xs text-[var(--text-muted)] space-y-1">
                <div className="flex items-center gap-1.5">
                  <Clock size={12} /> Last backup: <span className="text-[var(--text-strong)]">{formatDateTime(last.at)}</span>
                  {last.ok ? <span className="text-green-400">· success</span> : <span className="text-red-400">· failed{last.error ? `: ${last.error}` : ""}</span>}
                </div>
                {last.ok && last.counts && (
                  <div className="text-[var(--text-dim)]">
                    {Object.entries(last.counts).filter(([, n]) => n > 0).map(([t, n]) => `${t}: ${n}`).join(" · ")}
                  </div>
                )}
              </div>
            ) : (
              <div className="text-xs text-[var(--text-dim)]">No backup has run yet — click “Back up now”.</div>
            )}
          </div>
        )}
      </div>

      {/* Actions */}
      <div className="flex flex-wrap gap-2 mb-8">
        <button onClick={backupNow} disabled={!configured || busy === "backup"}
          className="btn-primary text-sm flex items-center gap-1.5 disabled:opacity-50">
          <Save size={14} className={busy === "backup" ? "animate-pulse" : ""} /> {busy === "backup" ? "Backing up…" : "Back up now"}
        </button>
        <button onClick={download} disabled={!configured || busy === "download"}
          className="btn-ghost text-sm flex items-center gap-1.5 disabled:opacity-50">
          <Download size={14} /> {busy === "download" ? "Preparing…" : "Download backup"}
        </button>
      </div>

      {/* Danger zone — restore */}
      <div className="rounded-xl border border-red-500/30 bg-red-500/5 p-4">
        <div className="flex items-center gap-1.5 text-sm font-semibold text-red-400 mb-1">
          <RotateCcw size={15} /> Restore from latest backup
        </div>
        <p className="text-xs text-[var(--text-muted)] mb-3">
          This <span className="text-red-400 font-medium">overwrites all current data</span> with the most recent snapshot. Only use this to recover from real data loss. Type <code className="text-[var(--text-strong)]">RESTORE</code> to enable the button.
        </p>
        <div className="flex flex-wrap gap-2 items-center">
          <input value={confirmText} onChange={(e) => setConfirmText(e.target.value)}
            placeholder="Type RESTORE" className="text-sm" style={{ maxWidth: 160 }} />
          <button onClick={restoreLatest} disabled={!configured || confirmText !== "RESTORE" || busy === "restore"}
            className="text-sm px-3 py-2 rounded-lg bg-red-500/90 hover:bg-red-500 text-white font-medium transition-colors disabled:opacity-40 disabled:cursor-not-allowed flex items-center gap-1.5">
            <RotateCcw size={13} className={busy === "restore" ? "animate-spin" : ""} /> {busy === "restore" ? "Restoring…" : "Restore now"}
          </button>
        </div>
      </div>
    </div>
  );
}
