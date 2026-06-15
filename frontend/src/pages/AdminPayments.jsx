import { useEffect, useState } from "react";
import { Plus, Trash2, Check, Clock, Pencil, X, AlertTriangle, ChevronDown, ChevronUp, Wallet } from "lucide-react";
import api from "../utils/api";

const empty = { clipper_id: "", campaign_name: "", views: "", cpm: "", earning: "", note: "" };

export default function AdminPayments() {
  const [records, setRecords] = useState([]);
  const [users, setUsers] = useState([]);
  const [submissions, setSubmissions] = useState([]);
  const [filterClipperId, setFilterClipperId] = useState("");
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState(empty);
  const [editId, setEditId] = useState(null);
  const [saving, setSaving] = useState(false);
  const [confirmRecord, setConfirmRecord] = useState(null);

  const fetchAll = async (clipperId = filterClipperId) => {
    setLoading(true);
    const params = clipperId ? `?clipper_id=${clipperId}` : "";
    const [paymentsRes, subsRes, usersRes] = await Promise.all([
      api.get(`/payments${params}`),
      api.get("/submissions?status=approved"),
      api.get("/users"),
    ]);
    setRecords(paymentsRes.data);
    setSubmissions(subsRes.data);
    setUsers(usersRes.data.filter((u) => u.role !== "admin"));
    setLoading(false);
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

  // Group approved submissions by clipper, then by campaign
  const pendingByCampaignAndClipper = (() => {
    const filtered = filterClipperId
      ? submissions.filter((s) => String(s.clipper_id) === filterClipperId)
      : submissions;
    // Group by clipper
    const byClipper = {};
    filtered.forEach((s) => {
      const cid = s.clipper_id;
      if (!byClipper[cid]) {
        byClipper[cid] = {
          clipper_id: cid,
          clipper_name: s.clipper_name,
          clipper_email: s.clipper_email,
          campaigns: {},
          total: 0,
          markedTotal: 0,
        };
      }
      const camp = s.campaign_name || "Unknown";
      if (!byClipper[cid].campaigns[camp]) {
        byClipper[cid].campaigns[camp] = { clips: 0, earned: 0, markedEarned: 0 };
      }
      const earn = parseFloat(s.earnings || 0);
      byClipper[cid].campaigns[camp].clips++;
      byClipper[cid].campaigns[camp].earned += earn;
      if (s.payment_status === "paid") byClipper[cid].campaigns[camp].markedEarned += earn;
      byClipper[cid].total += earn;
      if (s.payment_status === "paid") byClipper[cid].markedTotal += earn;
    });
    return Object.values(byClipper).sort((a, b) => b.markedTotal - a.markedTotal);
  })();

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

  const openAdd = () => { setForm(empty); setEditId(null); setShowForm(true); };
  const openEdit = (r) => {
    setForm({
      clipper_id: r.clipper_id,
      campaign_name: r.campaign_name,
      views: r.views,
      cpm: r.cpm,
      earning: r.earning,
      note: r.note || "",
    });
    setEditId(r.id);
    setShowForm(true);
  };
  const closeForm = () => { setShowForm(false); setEditId(null); setForm(empty); };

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

      {/* ── LIVE PENDING PAYOUTS FROM CLIPS ── */}
      {!loading && pendingByCampaignAndClipper.length > 0 && (
        <div className="mb-6">
          <div className="flex items-center justify-between mb-3">
            <div>
              <h2 className="text-sm font-bold text-white flex items-center gap-2">
                <Wallet size={14} className="text-[#FF6B00]" /> Pending Payouts from Clips
              </h2>
              <p className="text-xs text-[#484f58] mt-0.5">Auto-derived from approved submissions — updates when you approve clips</p>
            </div>
          </div>
          <div className="space-y-3">
            {pendingByCampaignAndClipper.map((clipper) => (
              <ClipperPendingCard key={clipper.clipper_id} clipper={clipper} />
            ))}
          </div>
        </div>
      )}

      {/* Summary — manual records */}
      <div className="grid grid-cols-2 gap-4 mb-4">
        <div className="card">
          <div className="text-xs text-[#8b949e] uppercase tracking-wider mb-1">Pending (Manual)</div>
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
              <label className="block text-xs text-[#8b949e] mb-1">Campaign Name</label>
              <input name="campaign_name" value={form.campaign_name} onChange={handleFormChange}
                placeholder="e.g. Summer Promo" className="w-full" />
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

      <h2 className="text-sm font-semibold text-[#8b949e] mb-3">Manual Payment Records</h2>

      {/* Table */}
      <div className="card overflow-x-auto">
        {loading ? (
          <div className="text-[#484f58] text-sm animate-pulse py-8 text-center">Loading...</div>
        ) : records.length === 0 ? (
          <div className="text-center py-12 text-[#484f58] text-sm">No payment records found.</div>
        ) : (
          <table className="w-full text-sm min-w-[640px]">
            <thead>
              <tr className="border-b border-[#21262d]">
                <th className="text-left text-xs text-[#484f58] uppercase tracking-wider pb-3 font-medium pr-4">Clipper</th>
                <th className="text-left text-xs text-[#484f58] uppercase tracking-wider pb-3 font-medium pr-4">Campaign</th>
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

function ClipperPendingCard({ clipper }) {
  const [expanded, setExpanded] = useState(false);
  const campaigns = Object.entries(clipper.campaigns);

  return (
    <div className={`card p-0 overflow-hidden ${clipper.markedTotal > 0 ? "border-[#FF6B00]/20" : ""}`}>
      <div className="flex items-center gap-3 p-4">
        <div className="flex-1 min-w-0">
          <div className="text-sm font-semibold text-white">{clipper.clipper_name}</div>
          <div className="text-xs text-[#484f58] mt-0.5">{clipper.clipper_email}</div>
        </div>
        <div className="text-right flex-shrink-0 mr-2">
          <div className="text-base font-bold font-mono text-[#FF6B00]">₹{clipper.total.toFixed(2)}</div>
          {clipper.markedTotal > 0 && clipper.markedTotal !== clipper.total && (
            <div className="text-[10px] text-green-400 flex items-center justify-end gap-0.5">
              <Wallet size={9} /> ₹{clipper.markedTotal.toFixed(2)} marked
            </div>
          )}
        </div>
        <button onClick={() => setExpanded((v) => !v)}
          className="flex-shrink-0 p-1.5 rounded-lg text-[#484f58] hover:text-white hover:bg-[#21262d] transition-colors">
          {expanded ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
        </button>
      </div>
      {expanded && (
        <div className="border-t border-[#21262d]">
          {campaigns.map(([campName, data]) => (
            <div key={campName} className="flex items-center justify-between px-4 py-2.5 border-b border-[#21262d] last:border-b-0">
              <div>
                <div className="text-xs font-medium text-[#c9d1d9]">{campName}</div>
                <div className="text-[10px] text-[#484f58] mt-0.5">
                  {data.clips} clip{data.clips !== 1 ? "s" : ""}
                  {data.markedEarned > 0 && (
                    <span className="text-green-400 ml-1.5 flex-inline items-center gap-0.5">
                      · ₹{data.markedEarned.toFixed(2)} marked
                    </span>
                  )}
                </div>
              </div>
              <div className="text-sm font-mono font-bold text-[#FF6B00]">₹{data.earned.toFixed(2)}</div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
