import { useEffect, useState } from "react";
import { Plus, Trash2, Check, Clock, Pencil, X, AlertTriangle, Zap, Hand } from "lucide-react";
import api from "../utils/api";

const empty = { clipper_id: "", campaign_id: "", campaign_name: "", views: "", cpm: "", earning: "", note: "" };

export default function AdminPayments() {
  const [records, setRecords] = useState([]);
  const [users, setUsers] = useState([]);
  const [campaigns, setCampaigns] = useState([]);
  const [filterClipperId, setFilterClipperId] = useState("");
  const [filterCampaignId, setFilterCampaignId] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState(empty);
  const [editId, setEditId] = useState(null);
  const [editSource, setEditSource] = useState("manual");
  const [saving, setSaving] = useState(false);
  const [confirmRecord, setConfirmRecord] = useState(null);
  const [confirmDupSave, setConfirmDupSave] = useState(false);

  const paymentsParams = (clipperId, campaignId) => {
    const parts = [];
    if (clipperId) parts.push(`clipper_id=${clipperId}`);
    if (campaignId) parts.push(`campaign_id=${campaignId}`);
    return parts.length ? `?${parts.join("&")}` : "";
  };

  const fetchAll = async (clipperId = filterClipperId, campaignId = filterCampaignId) => {
    setLoading(true);
    const [paymentsRes, usersRes, campaignsRes] = await Promise.all([
      api.get(`/payments${paymentsParams(clipperId, campaignId)}`),
      api.get("/users"),
      // Lightweight {id, name, status} list — this page only needs names for
      // its filter/form dropdowns, not the full stats aggregate GET / runs.
      api.get("/campaigns/list"),
    ]);
    setRecords(paymentsRes.data);
    setUsers(usersRes.data.filter((u) => u.role !== "admin"));
    setCampaigns(campaignsRes.data || []);
    setLoading(false);
  };

  // Pick a campaign from the dropdown → set both id + name (or clear to custom).
  const handleCampaignChange = (e) => {
    const id = e.target.value;
    if (!id) { setForm((f) => ({ ...f, campaign_id: "", campaign_name: "" })); return; }
    const camp = campaigns.find((c) => String(c.id) === String(id));
    setForm((f) => ({ ...f, campaign_id: id, campaign_name: camp ? camp.name : f.campaign_name }));
  };

  const fetchRecords = async (clipperId = filterClipperId, campaignId = filterCampaignId) => {
    const res = await api.get(`/payments${paymentsParams(clipperId, campaignId)}`);
    setRecords(res.data);
  };

  useEffect(() => { fetchAll(); }, []);

  const handleFilterChange = (e) => {
    setFilterClipperId(e.target.value);
    fetchAll(e.target.value, filterCampaignId);
  };

  const handleCampaignFilterChange = (e) => {
    setFilterCampaignId(e.target.value);
    fetchAll(filterClipperId, e.target.value);
  };

  const calcEarning = (views, cpm) => {
    const v = parseFloat(views || 0);
    const c = parseFloat(cpm || 0);
    return v && c ? (v * c / 1000).toFixed(2) : "";
  };

  const handleFormChange = (e) => {
    const next = { ...form, [e.target.name]: e.target.value };
    if (e.target.name === "views" || e.target.name === "cpm") {
      const auto = calcEarning(next.views, next.cpm);
      if (auto) next.earning = auto;
    }
    setForm(next);
  };

  const openAdd = () => { setForm(empty); setEditId(null); setEditSource("manual"); setShowForm(true); };
  const openEdit = (r) => {
    setForm({
      clipper_id: r.clipper_id,
      campaign_id: r.campaign_id || "",
      campaign_name: r.campaign_name,
      views: r.views,
      cpm: r.cpm,
      earning: r.earning,
      note: r.note || "",
    });
    setEditId(r.id);
    setEditSource(r.source || "manual");
    setShowForm(true);
  };
  const closeForm = () => { setShowForm(false); setEditId(null); setEditSource("manual"); setForm(empty); setConfirmDupSave(false); };

  const handleSave = async () => {
    if (!form.clipper_id || !form.campaign_name || form.earning === "") return;
    setSaving(true);
    try {
      if (editId) {
        await api.patch(`/payments/${editId}`, form);
      } else {
        await api.post("/payments", form);
      }
      closeForm();
      setConfirmDupSave(false);
      fetchRecords();
    } catch (err) {
      alert(err.response?.data?.error || "Failed to save record");
    } finally {
      setSaving(false);
    }
  };

  // A payment already exists for this clipper+campaign — require an explicit
  // "yes" before saving over it instead of just a passive note, so it's never
  // possible to accidentally add a duplicate (or overwrite one) without seeing
  // exactly what will happen.
  const onSaveClick = () => {
    if (duplicateMatch) setConfirmDupSave(true);
    else handleSave();
  };

  // A COMPLETED payment means the clipper was already paid — route straight to
  // editing that exact record (pre-filled with its real values) instead of the
  // Add-form merge path, which can otherwise blank/zero it out.
  const editExistingCompleted = () => {
    if (!duplicateMatch) return;
    setConfirmDupSave(false);
    openEdit(duplicateMatch);
  };

  const confirmToggle = async () => {
    if (!confirmRecord) return;
    const newStatus = confirmRecord.status === "completed" ? "pending" : "completed";
    await api.patch(`/payments/${confirmRecord.id}`, { status: newStatus });
    setConfirmRecord(null);
    fetchRecords();
  };

  const handleDelete = async (id) => {
    if (!confirm("Delete this payment record?")) return;
    await api.delete(`/payments/${id}`);
    fetchRecords();
  };

  const pendingRecords = records.filter((r) => r.status === "pending");
  const completedRecords = records.filter((r) => r.status === "completed");
  const totalPending = pendingRecords.reduce((a, r) => a + parseFloat(r.earning), 0);
  const totalCompleted = completedRecords.reduce((a, r) => a + parseFloat(r.earning), 0);

  const filteredRecords = statusFilter === "all" ? records
    : statusFilter === "pending" ? pendingRecords
    : completedRecords;

  // While adding a NEW record, warn up front if this clipper+campaign pair
  // already has a record — saving will UPDATE that one instead of creating a
  // duplicate (mirrors the backend's own dedup match, case/whitespace-insensitive).
  const norm = (s) => String(s || "").trim().toLowerCase();
  const duplicateMatch = !editId && form.clipper_id && (form.campaign_id || form.campaign_name)
    ? records.find((r) =>
        String(r.clipper_id) === String(form.clipper_id) &&
        (form.campaign_id
          ? String(r.campaign_id) === String(form.campaign_id) || (!r.campaign_id && norm(r.campaign_name) === norm(form.campaign_name))
          : norm(r.campaign_name) === norm(form.campaign_name))
      )
    : null;

  const newStatusLabel = confirmRecord?.status === "completed" ? "Pending" : "Completed";
  const newStatusColor = confirmRecord?.status === "completed" ? "text-yellow-400" : "text-green-400";

  return (
    <div>
      {/* Status toggle confirmation modal */}
      {confirmRecord && (
        <div className="fixed inset-0 z-50 flex items-center justify-center px-4" style={{ background: "rgba(0,0,0,0.7)" }}>
          <div className="w-full max-w-sm rounded-2xl border border-[var(--border-strong)] p-6" style={{ background: "var(--surface)" }}>
            <div className="flex items-center gap-3 mb-4">
              <div className="w-10 h-10 rounded-full bg-yellow-400/10 border border-yellow-400/20 flex items-center justify-center flex-shrink-0">
                <AlertTriangle size={18} className="text-yellow-400" />
              </div>
              <div>
                <div className="text-sm font-semibold text-[var(--text-strong)]">Mark as {newStatusLabel}?</div>
                <div className="text-xs text-[var(--text-muted)] mt-0.5">This will update the payment status</div>
              </div>
            </div>

            <div className="bg-[var(--bg)] rounded-xl p-3 mb-5 border border-[var(--border)]">
              <div className="text-sm font-medium text-[var(--text-strong)] mb-0.5">{confirmRecord.campaign_name}</div>
              <div className="text-xs text-[var(--text-muted)]">{confirmRecord.clipper_name} · ₹{parseFloat(confirmRecord.earning).toFixed(2)}</div>
              <div className="mt-2 flex items-center gap-2">
                <span className={`text-xs font-medium ${confirmRecord.status === "completed" ? "text-green-400" : "text-yellow-400"}`}>
                  {confirmRecord.status === "completed" ? "Completed" : "Pending"}
                </span>
                <span className="text-[var(--text-dim)] text-xs">→</span>
                <span className={`text-xs font-medium ${newStatusColor}`}>{newStatusLabel}</span>
              </div>
            </div>

            <div className="flex gap-2">
              <button onClick={confirmToggle}
                className={`flex-1 py-2.5 rounded-xl text-sm font-semibold transition-colors ${
                  newStatusLabel === "Completed"
                    ? "bg-green-500 hover:bg-green-400 text-white"
                    : "bg-yellow-500/20 hover:bg-yellow-500/30 text-yellow-400 border border-yellow-500/30"
                }`}>
                Yes, mark as {newStatusLabel}
              </button>
              <button onClick={() => setConfirmRecord(null)}
                className="flex-1 py-2.5 rounded-xl text-sm font-semibold text-[var(--text-muted)] hover:text-[var(--text-strong)] bg-[var(--border)] hover:bg-[var(--border-strong)] transition-colors">
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Duplicate-save confirmation — a payment for this clipper+campaign
          already exists. A COMPLETED (already-paid) one can never be
          overwritten here — it's routed to the real Edit form instead, which
          is pre-filled with its actual values instead of whatever's in this
          Add form. Only a still-PENDING match can be merged via "Yes, Update". */}
      {confirmDupSave && duplicateMatch && (
        <div className="fixed inset-0 z-50 flex items-center justify-center px-4" style={{ background: "rgba(0,0,0,0.7)" }}>
          <div className="w-full max-w-sm rounded-2xl border border-[var(--border-strong)] p-6" style={{ background: "var(--surface)" }}>
            <div className="flex items-center gap-3 mb-4">
              <div className={`w-10 h-10 rounded-full flex items-center justify-center flex-shrink-0 border ${
                duplicateMatch.status === "completed" ? "bg-red-400/10 border-red-400/20" : "bg-yellow-400/10 border-yellow-400/20"
              }`}>
                <AlertTriangle size={18} className={duplicateMatch.status === "completed" ? "text-red-400" : "text-yellow-400"} />
              </div>
              <div>
                <div className="text-sm font-semibold text-[var(--text-strong)]">
                  {duplicateMatch.status === "completed" ? "This payment is already Completed" : "A payment already exists"}
                </div>
                <div className="text-xs text-[var(--text-muted)] mt-0.5">
                  {duplicateMatch.status === "completed"
                    ? "Already-paid records can't be overwritten from here"
                    : "No duplicate will be created — this will update the existing record"}
                </div>
              </div>
            </div>

            <div className="bg-[var(--bg)] rounded-xl p-3 mb-5 border border-[var(--border)]">
              <div className="text-sm font-medium text-[var(--text-strong)] mb-0.5">{form.campaign_name}</div>
              <div className="text-xs text-[var(--text-muted)]">
                {users.find((u) => String(u.id) === String(form.clipper_id))?.name || "This clipper"}
              </div>
              <div className="mt-2 flex items-center gap-2 text-xs">
                <span className="text-[var(--text-dim)]">Current:</span>
                <span className={`font-medium ${duplicateMatch.status === "completed" ? "text-green-400" : "text-yellow-400"}`}>
                  ₹{parseFloat(duplicateMatch.earning).toFixed(2)} ({duplicateMatch.status})
                </span>
                {duplicateMatch.status !== "completed" && (
                  <>
                    <span className="text-[var(--text-dim)]">→</span>
                    <span className="font-medium text-[#FF6B00]">₹{parseFloat(form.earning || 0).toFixed(2)}</span>
                  </>
                )}
              </div>
            </div>

            <div className="flex gap-2">
              {duplicateMatch.status === "completed" ? (
                <button onClick={editExistingCompleted}
                  className="flex-1 py-2.5 rounded-xl text-sm font-semibold bg-[#FF6B00]/15 hover:bg-[#FF6B00]/25 text-[#FF6B00] border border-[#FF6B00]/30 transition-colors">
                  Edit This Payment Instead
                </button>
              ) : (
                <button onClick={handleSave} disabled={saving}
                  className="flex-1 py-2.5 rounded-xl text-sm font-semibold bg-yellow-500/20 hover:bg-yellow-500/30 text-yellow-400 border border-yellow-500/30 transition-colors disabled:opacity-50">
                  {saving ? "Updating..." : "Yes, Update It"}
                </button>
              )}
              <button onClick={() => setConfirmDupSave(false)}
                className="flex-1 py-2.5 rounded-xl text-sm font-semibold text-[var(--text-muted)] hover:text-[var(--text-strong)] bg-[var(--border)] hover:bg-[var(--border-strong)] transition-colors">
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}

      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-2xl font-bold text-[var(--text-strong)]">Payments</h1>
          <p className="text-sm text-[var(--text-muted)] mt-0.5">Manage payment records for clippers</p>
        </div>
        <button onClick={openAdd} className="btn-primary flex items-center gap-2">
          <Plus size={16} /> Add Record
        </button>
      </div>

      {/* Summary — tap a card to filter the table by that status */}
      <div className="grid grid-cols-2 gap-4 mb-4">
        <button onClick={() => setStatusFilter(statusFilter === "pending" ? "all" : "pending")}
          className={`card text-left transition-all ${statusFilter === "pending" ? "border-[#e3b341]" : "hover:border-[var(--text-dim)]"}`}>
          <div className="text-xs text-[var(--text-muted)] uppercase tracking-wider mb-1">Pending</div>
          <div className="text-2xl font-bold text-[#e3b341] font-mono">₹{totalPending.toFixed(2)}</div>
        </button>
        <button onClick={() => setStatusFilter(statusFilter === "completed" ? "all" : "completed")}
          className={`card text-left transition-all ${statusFilter === "completed" ? "border-green-400" : "hover:border-[var(--text-dim)]"}`}>
          <div className="text-xs text-[var(--text-muted)] uppercase tracking-wider mb-1">Completed</div>
          <div className="text-2xl font-bold text-green-400 font-mono">₹{totalCompleted.toFixed(2)}</div>
        </button>
      </div>

      {/* Filters */}
      <div className="flex flex-wrap items-center gap-3 mb-4">
        <div className="flex gap-1 p-1 bg-[var(--surface)] border border-[var(--border)] rounded-xl w-fit">
          {[
            { key: "all", label: "All", count: records.length },
            { key: "pending", label: "Pending", count: pendingRecords.length },
            { key: "completed", label: "Completed", count: completedRecords.length },
          ].map((t) => (
            <button key={t.key} onClick={() => setStatusFilter(t.key)} className={`tab-pill ${statusFilter === t.key ? "active" : ""}`}>
              {t.label} <span className={statusFilter === t.key ? "opacity-80" : "opacity-50"}>({t.count})</span>
            </button>
          ))}
        </div>
        <select value={filterClipperId} onChange={handleFilterChange}
          className="w-full sm:w-64 bg-[var(--surface)] border border-[var(--border-strong)] rounded-lg px-3 py-2 text-sm text-[var(--text-strong)]">
          <option value="">All clippers</option>
          {users.map((u) => (
            <option key={u.id} value={u.id}>{u.name} ({u.email})</option>
          ))}
        </select>
        <select value={filterCampaignId} onChange={handleCampaignFilterChange}
          className="w-full sm:w-64 bg-[var(--surface)] border border-[var(--border-strong)] rounded-lg px-3 py-2 text-sm text-[var(--text-strong)]">
          <option value="">All campaigns</option>
          {campaigns.map((c) => (
            <option key={c.id} value={c.id}>{c.name}</option>
          ))}
        </select>
      </div>

      {/* Add / Edit Form */}
      {showForm && (
        <div className="card mb-6 border border-[#FF6B00]/30">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-sm font-semibold text-[var(--text-strong)]">{editId ? "Edit Record" : "Add Payment Record"}</h2>
            <button onClick={closeForm} className="text-[var(--text-muted)] hover:text-[var(--text-strong)]"><X size={16} /></button>
          </div>
          {editId && editSource === "auto" && (
            <div className="info-banner mb-3">
              <AlertTriangle size={14} />
              <span>This is an auto record from approved clips. Manual edits will be recalculated on the next view sync — to lock the amount, mark it Completed.</span>
            </div>
          )}
          {duplicateMatch && (
            <div className="info-banner mb-3">
              <AlertTriangle size={14} />
              <span>
                {users.find((u) => String(u.id) === String(form.clipper_id))?.name || "This clipper"} already has a
                {" "}{duplicateMatch.status} payment for this campaign (₹{parseFloat(duplicateMatch.earning).toFixed(2)}).
                Saving will update that record — it will NOT create a duplicate.
              </span>
            </div>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {!editId && (
              <div>
                <label className="block text-xs text-[var(--text-muted)] mb-1">Clipper</label>
                <select name="clipper_id" value={form.clipper_id} onChange={handleFormChange}
                  className="w-full bg-[var(--bg)] border border-[var(--border-strong)] rounded-lg px-3 py-2 text-sm text-[var(--text-strong)]">
                  <option value="">Select clipper...</option>
                  {users.map((u) => (
                    <option key={u.id} value={u.id}>{u.name} ({u.email})</option>
                  ))}
                </select>
              </div>
            )}
            <div>
              <label className="block text-xs text-[var(--text-muted)] mb-1">Campaign</label>
              <select value={form.campaign_id || ""} onChange={handleCampaignChange}
                className="w-full bg-[var(--bg)] border border-[var(--border-strong)] rounded-lg px-3 py-2 text-sm text-[var(--text-strong)]">
                <option value="">Custom / other…</option>
                {campaigns.map((c) => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </select>
              {!form.campaign_id && (
                <input name="campaign_name" value={form.campaign_name} onChange={handleFormChange}
                  placeholder="Campaign name" className="w-full mt-2" />
              )}
            </div>
            <div>
              <label className="block text-xs text-[var(--text-muted)] mb-1">Views</label>
              <input name="views" type="number" value={form.views} onChange={handleFormChange}
                placeholder="0" className="w-full" />
            </div>
            <div>
              <label className="block text-xs text-[var(--text-muted)] mb-1">CPM (₹)</label>
              <input name="cpm" type="number" step="0.01" value={form.cpm} onChange={handleFormChange}
                placeholder="0.00" className="w-full" />
            </div>
            <div>
              <label className="block text-xs text-[var(--text-muted)] mb-1">Earning (₹) — auto or override</label>
              <input name="earning" type="number" step="0.01" value={form.earning} onChange={handleFormChange}
                placeholder="0.00" className="w-full" />
            </div>
            <div>
              <label className="block text-xs text-[var(--text-muted)] mb-1">Note (optional)</label>
              <input name="note" value={form.note} onChange={handleFormChange}
                placeholder="Any notes..." className="w-full" />
            </div>
          </div>
          <div className="flex gap-2 mt-4">
            <button onClick={onSaveClick} disabled={saving} className="btn-primary">
              {saving ? "Saving..." : editId ? "Save Changes" : "Add Record"}
            </button>
            <button onClick={closeForm} className="btn-secondary">Cancel</button>
          </div>
        </div>
      )}

      <h2 className="text-sm font-semibold text-[var(--text-muted)] mb-3">Payment Records</h2>

      {/* Table */}
      <div className="card overflow-x-auto">
        {loading ? (
          <div className="text-[var(--text-dim)] text-sm animate-pulse py-8 text-center">Loading...</div>
        ) : filteredRecords.length === 0 ? (
          <div className="text-center py-12 text-[var(--text-dim)] text-sm">
            {records.length === 0 ? "No payment records found." : `No ${statusFilter} records found.`}
          </div>
        ) : (
          <table className="w-full text-sm min-w-[760px]">
            <thead>
              <tr className="border-b border-[var(--border)]">
                <th className="text-left text-xs text-[var(--text-dim)] uppercase tracking-wider pb-3 font-medium pr-4">Clipper</th>
                <th className="text-left text-xs text-[var(--text-dim)] uppercase tracking-wider pb-3 font-medium pr-4">Campaign</th>
                <th className="text-left text-xs text-[var(--text-dim)] uppercase tracking-wider pb-3 font-medium pr-4">Source</th>
                <th className="text-right text-xs text-[var(--text-dim)] uppercase tracking-wider pb-3 font-medium pr-4">Clips</th>
                <th className="text-right text-xs text-[var(--text-dim)] uppercase tracking-wider pb-3 font-medium pr-4">Views</th>
                <th className="text-right text-xs text-[var(--text-dim)] uppercase tracking-wider pb-3 font-medium pr-4">CPM</th>
                <th className="text-right text-xs text-[var(--text-dim)] uppercase tracking-wider pb-3 font-medium pr-4">Earning</th>
                <th className="text-center text-xs text-[var(--text-dim)] uppercase tracking-wider pb-3 font-medium pr-4">Status</th>
                <th className="text-right text-xs text-[var(--text-dim)] uppercase tracking-wider pb-3 font-medium">Actions</th>
              </tr>
            </thead>
            <tbody>
              {filteredRecords.map((r) => (
                <tr key={r.id} className="border-b border-[var(--border)] last:border-0">
                  <td className="py-3 pr-4">
                    <div className="text-[var(--text)] text-xs font-medium">{r.clipper_name}</div>
                    <div className="text-[var(--text-dim)] text-xs">{r.clipper_email}</div>
                  </td>
                  <td className="py-3 pr-4 text-[var(--text)] text-xs max-w-[160px] truncate">{r.campaign_name}</td>
                  <td className="py-3 pr-4">
                    {r.source === "auto" ? (
                      <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[10px] font-medium bg-[#FF6B00]/10 text-[#FF6B00]">
                        <Zap size={9} /> Auto
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[10px] font-medium bg-[var(--border)] text-[var(--text-muted)]">
                        <Hand size={9} /> Manual
                      </span>
                    )}
                  </td>
                  <td className="py-3 pr-4 text-right text-[var(--text-muted)] text-xs font-mono">{r.source === "auto" ? Number(r.clips || 0) : "—"}</td>
                  <td className="py-3 pr-4 text-right text-[var(--text-muted)] text-xs font-mono">{Number(r.views).toLocaleString()}</td>
                  <td className="py-3 pr-4 text-right text-[var(--text-muted)] text-xs font-mono">₹{parseFloat(r.cpm).toFixed(2)}</td>
                  <td className="py-3 pr-4 text-right font-bold font-mono text-[var(--text-strong)] text-xs">₹{parseFloat(r.earning).toFixed(2)}</td>
                  <td className="py-3 pr-4 text-center">
                    <button onClick={() => setConfirmRecord(r)}
                      className={`inline-flex items-center gap-1 px-2 py-1 rounded-full text-xs font-medium transition-colors ${
                        r.status === "completed"
                          ? "bg-green-400/10 text-green-400 hover:bg-green-400/20"
                          : "bg-yellow-400/10 text-yellow-400 hover:bg-yellow-400/20"
                      }`}>
                      {r.status === "completed" ? <Check size={11} /> : <Clock size={11} />}
                      {r.status === "completed" ? "Completed" : "Pending"}
                    </button>
                  </td>
                  <td className="py-3 text-right">
                    <div className="flex items-center justify-end gap-1">
                      <button onClick={() => openEdit(r)}
                        className="p-1.5 text-[var(--text-muted)] hover:text-[var(--text-strong)] hover:bg-[var(--border)] rounded-lg transition-colors">
                        <Pencil size={13} />
                      </button>
                      <button onClick={() => handleDelete(r.id)}
                        className="p-1.5 text-[var(--text-muted)] hover:text-red-400 hover:bg-red-400/10 rounded-lg transition-colors">
                        <Trash2 size={13} />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
