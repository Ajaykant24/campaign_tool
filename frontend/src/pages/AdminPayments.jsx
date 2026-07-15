import { useEffect, useState } from "react";
import { Plus, Trash2, Check, Clock, Pencil, X, AlertTriangle, Zap, Hand } from "lucide-react";
import api from "../utils/api";

const empty = { clipper_id: "", campaign_id: "", campaign_name: "", views: "", cpm: "", earning: "", note: "" };

export default function AdminPayments() {
  const [records, setRecords] = useState([]);
  const [users, setUsers] = useState([]);
  const [campaigns, setCampaigns] = useState([]);
  const [filterClipperId, setFilterClipperId] = useState("");
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState(empty);
  const [editId, setEditId] = useState(null);
  const [editSource, setEditSource] = useState("manual");
  const [saving, setSaving] = useState(false);
  const [confirmRecord, setConfirmRecord] = useState(null);

  const fetchAll = async (clipperId = filterClipperId) => {
    setLoading(true);
    const params = clipperId ? `?clipper_id=${clipperId}` : "";
    const [paymentsRes, usersRes, campaignsRes] = await Promise.all([
      api.get(`/payments${params}`),
      api.get("/users"),
      api.get("/campaigns"),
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

  const fetchRecords = async (clipperId = filterClipperId) => {
    const params = clipperId ? `?clipper_id=${clipperId}` : "";
    const res = await api.get(`/payments${params}`);
    setRecords(res.data);
  };

  useEffect(() => { fetchAll(); }, []);

  const handleFilterChange = (e) => {
    setFilterClipperId(e.target.value);
    fetchAll(e.target.value);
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
  const closeForm = () => { setShowForm(false); setEditId(null); setEditSource("manual"); setForm(empty); };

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
      fetchRecords();
    } catch (err) {
      alert(err.response?.data?.error || "Failed to save record");
    } finally {
      setSaving(false);
    }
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

  const totalPending = records.filter((r) => r.status === "pending").reduce((a, r) => a + parseFloat(r.earning), 0);
  const totalCompleted = records.filter((r) => r.status === "completed").reduce((a, r) => a + parseFloat(r.earning), 0);

  const newStatusLabel = confirmRecord?.status === "completed" ? "Pending" : "Completed";
  const newStatusColor = confirmRecord?.status === "completed" ? "text-yellow-400" : "text-green-400";

  return (
    <div>
      {/* Status toggle confirmation modal */}
      {confirmRecord && (
        <div className="fixed inset-0 z-50 flex items-center justify-center px-4" style={{ background: "rgba(0,0,0,0.7)" }}>
          <div className="w-full max-w-sm rounded-2xl border border-[#30363d] p-6" style={{ background: "#161b22" }}>
            <div className="flex items-center gap-3 mb-4">
              <div className="w-10 h-10 rounded-full bg-yellow-400/10 border border-yellow-400/20 flex items-center justify-center flex-shrink-0">
                <AlertTriangle size={18} className="text-yellow-400" />
              </div>
              <div>
                <div className="text-sm font-semibold text-white">Mark as {newStatusLabel}?</div>
                <div className="text-xs text-[#8b949e] mt-0.5">This will update the payment status</div>
              </div>
            </div>

            <div className="bg-[#0d1117] rounded-xl p-3 mb-5 border border-[#21262d]">
              <div className="text-sm font-medium text-white mb-0.5">{confirmRecord.campaign_name}</div>
              <div className="text-xs text-[#8b949e]">{confirmRecord.clipper_name} · ₹{parseFloat(confirmRecord.earning).toFixed(2)}</div>
              <div className="mt-2 flex items-center gap-2">
                <span className={`text-xs font-medium ${confirmRecord.status === "completed" ? "text-green-400" : "text-yellow-400"}`}>
                  {confirmRecord.status === "completed" ? "Completed" : "Pending"}
                </span>
                <span className="text-[#484f58] text-xs">→</span>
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
                className="flex-1 py-2.5 rounded-xl text-sm font-semibold text-[#8b949e] hover:text-white bg-[#21262d] hover:bg-[#30363d] transition-colors">
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}

      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-2xl font-bold text-white">Payments</h1>
          <p className="text-sm text-[#8b949e] mt-0.5">Manage payment records for clippers</p>
        </div>
        <button onClick={openAdd} className="btn-primary flex items-center gap-2">
          <Plus size={16} /> Add Record
        </button>
      </div>

      {/* Summary */}
      <div className="grid grid-cols-2 gap-4 mb-4">
        <div className="card">
          <div className="text-xs text-[#8b949e] uppercase tracking-wider mb-1">Pending</div>
          <div className="text-2xl font-bold text-[#e3b341] font-mono">₹{totalPending.toFixed(2)}</div>
        </div>
        <div className="card">
          <div className="text-xs text-[#8b949e] uppercase tracking-wider mb-1">Completed</div>
          <div className="text-2xl font-bold text-green-400 font-mono">₹{totalCompleted.toFixed(2)}</div>
        </div>
      </div>

      {/* Filter */}
      <div className="mb-4">
        <select value={filterClipperId} onChange={handleFilterChange}
          className="w-full sm:w-64 bg-[#161b22] border border-[#30363d] rounded-lg px-3 py-2 text-sm text-white">
          <option value="">All clippers</option>
          {users.map((u) => (
            <option key={u.id} value={u.id}>{u.name} ({u.email})</option>
          ))}
        </select>
      </div>

      {/* Add / Edit Form */}
      {showForm && (
        <div className="card mb-6 border border-[#FF6B00]/30">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-sm font-semibold text-white">{editId ? "Edit Record" : "Add Payment Record"}</h2>
            <button onClick={closeForm} className="text-[#8b949e] hover:text-white"><X size={16} /></button>
          </div>
          {editId && editSource === "auto" && (
            <div className="info-banner mb-3">
              <AlertTriangle size={14} />
              <span>This is an auto record from approved clips. Manual edits will be recalculated on the next view sync — to lock the amount, mark it Completed.</span>
            </div>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {!editId && (
              <div>
                <label className="block text-xs text-[#8b949e] mb-1">Clipper</label>
                <select name="clipper_id" value={form.clipper_id} onChange={handleFormChange}
                  className="w-full bg-[#0d1117] border border-[#30363d] rounded-lg px-3 py-2 text-sm text-white">
                  <option value="">Select clipper...</option>
                  {users.map((u) => (
                    <option key={u.id} value={u.id}>{u.name} ({u.email})</option>
                  ))}
                </select>
              </div>
            )}
            <div>
              <label className="block text-xs text-[#8b949e] mb-1">Campaign</label>
              <select value={form.campaign_id || ""} onChange={handleCampaignChange}
                className="w-full bg-[#0d1117] border border-[#30363d] rounded-lg px-3 py-2 text-sm text-white">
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
              <label className="block text-xs text-[#8b949e] mb-1">Views</label>
              <input name="views" type="number" value={form.views} onChange={handleFormChange}
                placeholder="0" className="w-full" />
            </div>
            <div>
              <label className="block text-xs text-[#8b949e] mb-1">CPM (₹)</label>
              <input name="cpm" type="number" step="0.01" value={form.cpm} onChange={handleFormChange}
                placeholder="0.00" className="w-full" />
            </div>
            <div>
              <label className="block text-xs text-[#8b949e] mb-1">Earning (₹) — auto or override</label>
              <input name="earning" type="number" step="0.01" value={form.earning} onChange={handleFormChange}
                placeholder="0.00" className="w-full" />
            </div>
            <div>
              <label className="block text-xs text-[#8b949e] mb-1">Note (optional)</label>
              <input name="note" value={form.note} onChange={handleFormChange}
                placeholder="Any notes..." className="w-full" />
            </div>
          </div>
          <div className="flex gap-2 mt-4">
            <button onClick={handleSave} disabled={saving} className="btn-primary">
              {saving ? "Saving..." : editId ? "Save Changes" : "Add Record"}
            </button>
            <button onClick={closeForm} className="btn-secondary">Cancel</button>
          </div>
        </div>
      )}

      <h2 className="text-sm font-semibold text-[#8b949e] mb-3">Payment Records</h2>

      {/* Table */}
      <div className="card overflow-x-auto">
        {loading ? (
          <div className="text-[#484f58] text-sm animate-pulse py-8 text-center">Loading...</div>
        ) : records.length === 0 ? (
          <div className="text-center py-12 text-[#484f58] text-sm">No payment records found.</div>
        ) : (
          <table className="w-full text-sm min-w-[760px]">
            <thead>
              <tr className="border-b border-[#21262d]">
                <th className="text-left text-xs text-[#484f58] uppercase tracking-wider pb-3 font-medium pr-4">Clipper</th>
                <th className="text-left text-xs text-[#484f58] uppercase tracking-wider pb-3 font-medium pr-4">Campaign</th>
                <th className="text-left text-xs text-[#484f58] uppercase tracking-wider pb-3 font-medium pr-4">Source</th>
                <th className="text-right text-xs text-[#484f58] uppercase tracking-wider pb-3 font-medium pr-4">Clips</th>
                <th className="text-right text-xs text-[#484f58] uppercase tracking-wider pb-3 font-medium pr-4">Views</th>
                <th className="text-right text-xs text-[#484f58] uppercase tracking-wider pb-3 font-medium pr-4">CPM</th>
                <th className="text-right text-xs text-[#484f58] uppercase tracking-wider pb-3 font-medium pr-4">Earning</th>
                <th className="text-center text-xs text-[#484f58] uppercase tracking-wider pb-3 font-medium pr-4">Status</th>
                <th className="text-right text-xs text-[#484f58] uppercase tracking-wider pb-3 font-medium">Actions</th>
              </tr>
            </thead>
            <tbody>
              {records.map((r) => (
                <tr key={r.id} className="border-b border-[#21262d] last:border-0">
                  <td className="py-3 pr-4">
                    <div className="text-[#c9d1d9] text-xs font-medium">{r.clipper_name}</div>
                    <div className="text-[#484f58] text-xs">{r.clipper_email}</div>
                  </td>
                  <td className="py-3 pr-4 text-[#c9d1d9] text-xs max-w-[160px] truncate">{r.campaign_name}</td>
                  <td className="py-3 pr-4">
                    {r.source === "auto" ? (
                      <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[10px] font-medium bg-[#FF6B00]/10 text-[#FF6B00]">
                        <Zap size={9} /> Auto
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[10px] font-medium bg-[#21262d] text-[#8b949e]">
                        <Hand size={9} /> Manual
                      </span>
                    )}
                  </td>
                  <td className="py-3 pr-4 text-right text-[#8b949e] text-xs font-mono">{r.source === "auto" ? Number(r.clips || 0) : "—"}</td>
                  <td className="py-3 pr-4 text-right text-[#8b949e] text-xs font-mono">{Number(r.views).toLocaleString()}</td>
                  <td className="py-3 pr-4 text-right text-[#8b949e] text-xs font-mono">₹{parseFloat(r.cpm).toFixed(2)}</td>
                  <td className="py-3 pr-4 text-right font-bold font-mono text-white text-xs">₹{parseFloat(r.earning).toFixed(2)}</td>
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
                        className="p-1.5 text-[#8b949e] hover:text-white hover:bg-[#21262d] rounded-lg transition-colors">
                        <Pencil size={13} />
                      </button>
                      <button onClick={() => handleDelete(r.id)}
                        className="p-1.5 text-[#8b949e] hover:text-red-400 hover:bg-red-400/10 rounded-lg transition-colors">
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
