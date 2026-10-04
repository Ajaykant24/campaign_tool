import { useEffect, useState } from "react";
import { Plus, Copy, Check, RefreshCw, ArrowRightLeft, Building2, Users, Megaphone } from "lucide-react";
import api from "../utils/api";
import { clearCache } from "../utils/cache";

const EMPTY = { name: "", admin_name: "", admin_email: "", admin_password: "" };

export default function AdminOrganizations() {
  const [orgs, setOrgs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState(EMPTY);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [copiedId, setCopiedId] = useState(null);
  const [regeneratingId, setRegeneratingId] = useState(null);
  const actingOrgId = localStorage.getItem("ct_acting_org");

  const fetchOrgs = () => {
    api.get("/organizations").then((res) => { setOrgs(res.data); setLoading(false); });
  };
  useEffect(() => { fetchOrgs(); }, []);

  const handleCreate = async () => {
    if (!form.name.trim() || !form.admin_name.trim() || !form.admin_email.trim() || !form.admin_password) return;
    setSaving(true);
    setError("");
    try {
      await api.post("/organizations", form);
      setShowForm(false);
      setForm(EMPTY);
      fetchOrgs();
    } catch (err) {
      setError(err.response?.data?.error || "Failed to create organization");
    } finally {
      setSaving(false);
    }
  };

  const copyCode = (org) => {
    navigator.clipboard.writeText(org.signup_code).catch(() => {});
    setCopiedId(org.id);
    setTimeout(() => setCopiedId(null), 1500);
  };

  const regenerateCode = async (org) => {
    if (!confirm(`Regenerate the signup code for "${org.name}"?\n\nThe old code ("${org.signup_code}") will stop working — anyone who hasn't registered with it yet will need the new one.`)) return;
    setRegeneratingId(org.id);
    try {
      await api.patch(`/organizations/${org.id}/code`);
      fetchOrgs();
    } catch (_) {}
    setRegeneratingId(null);
  };

  const switchInto = (org) => {
    localStorage.setItem("ct_acting_org", String(org.id));
    localStorage.setItem("ct_acting_org_name", org.name);
    clearCache();
    window.location.href = "/admin";
  };

  const backToOwnOrg = () => {
    localStorage.removeItem("ct_acting_org");
    localStorage.removeItem("ct_acting_org_name");
    clearCache();
    window.location.href = "/admin";
  };

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3 mb-6">
        <div>
          <h1 className="text-xl font-bold text-[var(--text-strong)] font-mono">ORGANIZATIONS</h1>
          <p className="text-sm text-[var(--text-dim)]">Each one is a fully separate admin panel — its own clippers, campaigns and payments.</p>
        </div>
        <button onClick={() => { setShowForm(true); setError(""); }} className="btn-primary">
          <Plus size={14} /> New Organization
        </button>
      </div>

      {showForm && (
        <div className="card mb-5">
          <h2 className="text-sm font-bold text-[var(--text-strong)] mb-3">Create Organization</h2>
          <p className="text-xs text-[var(--text-dim)] mb-4">
            This creates a brand-new admin account for them. Share the signup code it gives you with their clippers —
            anyone who registers with that code becomes their clipper, not yours.
          </p>
          {error && <div className="mb-3 p-2.5 rounded-lg bg-red-900/20 border border-red-800/30 text-red-400 text-xs">{error}</div>}
          <div className="space-y-3">
            <div>
              <label className="text-xs text-[var(--text-muted)] mb-1 block">Organization name</label>
              <input placeholder="e.g. Brother's Clips" value={form.name} onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))} />
            </div>
            <div>
              <label className="text-xs text-[var(--text-muted)] mb-1 block">Admin's name</label>
              <input placeholder="Their name" value={form.admin_name} onChange={(e) => setForm((f) => ({ ...f, admin_name: e.target.value }))} />
            </div>
            <div>
              <label className="text-xs text-[var(--text-muted)] mb-1 block">Admin's email</label>
              <input type="email" placeholder="their@email.com" value={form.admin_email} onChange={(e) => setForm((f) => ({ ...f, admin_email: e.target.value }))} />
            </div>
            <div>
              <label className="text-xs text-[var(--text-muted)] mb-1 block">Admin's password</label>
              <input type="password" placeholder="At least 6 characters" value={form.admin_password} onChange={(e) => setForm((f) => ({ ...f, admin_password: e.target.value }))} />
            </div>
          </div>
          <div className="flex gap-2 mt-4">
            <button onClick={handleCreate} disabled={saving} className="btn-primary">
              {saving ? "Creating..." : "Create"}
            </button>
            <button onClick={() => { setShowForm(false); setForm(EMPTY); }} className="text-sm text-[var(--text-muted)] hover:text-[var(--text-strong)] px-3">
              Cancel
            </button>
          </div>
        </div>
      )}

      {loading ? (
        <div className="text-center py-16 text-[var(--text-dim)] text-sm animate-pulse">Loading organizations...</div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          {orgs.map((org) => {
            const isCurrent = actingOrgId ? String(org.id) === actingOrgId : false;
            return (
              <div key={org.id} className="card">
                <div className="flex items-start justify-between gap-2 mb-3">
                  <div className="flex items-center gap-2 min-w-0">
                    <Building2 size={16} className="text-[#FF6B00] flex-shrink-0" />
                    <h3 className="text-sm font-bold text-[var(--text-strong)] truncate">{org.name}</h3>
                  </div>
                  {isCurrent && (
                    <span className="text-[10px] px-2 py-0.5 rounded-full bg-[#FF6B00]/15 text-[#FF6B00] border border-[#FF6B00]/30 flex-shrink-0">Viewing now</span>
                  )}
                </div>

                <div className="flex items-center gap-4 text-xs text-[var(--text-dim)] mb-3">
                  <span className="flex items-center gap-1"><Users size={11} /> {org.clipper_count} clipper{org.clipper_count !== 1 ? "s" : ""}</span>
                  <span className="flex items-center gap-1"><Megaphone size={11} /> {org.campaign_count} campaign{org.campaign_count !== 1 ? "s" : ""}</span>
                </div>

                {org.admins.length > 0 && (
                  <p className="text-xs text-[var(--text-dim)] mb-3">
                    Admin: {org.admins.map((a) => a.name).join(", ")}
                  </p>
                )}

                <div className="flex items-center gap-2 mb-4 p-2 rounded-lg bg-[var(--bg)] border border-[var(--border)]">
                  <span className="text-[10px] text-[var(--text-dim)] uppercase tracking-wider flex-shrink-0">Signup code</span>
                  <span className="font-mono text-sm font-bold text-[var(--text-strong)] flex-1 truncate">{org.signup_code}</span>
                  <button onClick={() => copyCode(org)} title="Copy code" className="text-[var(--text-dim)] hover:text-[#FF6B00] transition-colors flex-shrink-0">
                    {copiedId === org.id ? <Check size={14} className="text-green-400" /> : <Copy size={14} />}
                  </button>
                  <button onClick={() => regenerateCode(org)} disabled={regeneratingId === org.id} title="Regenerate code"
                    className="text-[var(--text-dim)] hover:text-[#FF6B00] transition-colors flex-shrink-0 disabled:opacity-50">
                    <RefreshCw size={13} className={regeneratingId === org.id ? "animate-spin" : ""} />
                  </button>
                </div>

                {isCurrent ? (
                  <button onClick={backToOwnOrg} className="flex items-center justify-center gap-1.5 w-full py-2 rounded-lg text-xs font-semibold text-[var(--text-muted)] border border-[var(--border-strong)] hover:bg-[var(--border)] transition-colors">
                    <ArrowRightLeft size={13} /> Back to my org
                  </button>
                ) : (
                  <button onClick={() => switchInto(org)} className="flex items-center justify-center gap-1.5 w-full py-2 rounded-lg text-xs font-semibold text-[#FF6B00] border border-[#FF6B00]/40 hover:bg-[#FF6B00]/10 transition-colors">
                    <ArrowRightLeft size={13} /> Switch into this org
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
