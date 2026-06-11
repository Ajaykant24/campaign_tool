import { useEffect, useState, useRef } from "react";
import { Search, Eye, CheckCircle, XCircle, Clock, RefreshCw, Pencil } from "lucide-react";
import api from "../utils/api";
import VideoModal from "../components/VideoModal";

const STATUS_TABS = ["all", "pending", "approved", "rejected"];

export default function AdminSubmissions() {
  const [submissions, setSubmissions] = useState([]);
  const [filtered, setFiltered] = useState([]);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState("all");
  const [sort, setSort] = useState("submitted_at");
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState(null);
  const [syncing, setSyncing] = useState(false);
  const [syncResult, setSyncResult] = useState(null);

  useEffect(() => { fetchSubmissions(); }, [sort]);

  const fetchSubmissions = () => {
    setLoading(true);
    api.get(`/submissions?sort=${sort === "views" ? "views_desc" : ""}`)
      .then((res) => setSubmissions(res.data))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    let list = [...submissions];
    if (activeTab !== "all") list = list.filter((s) => s.status === activeTab);
    if (search) list = list.filter((s) =>
      s.clipper_name?.toLowerCase().includes(search.toLowerCase()) ||
      s.title?.toLowerCase().includes(search.toLowerCase()) ||
      s.campaign_name?.toLowerCase().includes(search.toLowerCase())
    );
    if (sort === "views") list.sort((a, b) => b.views - a.views);
    if (sort === "earnings") list.sort((a, b) => b.earnings - a.earnings);
    setFiltered(list);
  }, [submissions, activeTab, search, sort]);

  const onReviewed = (id, status, note) => {
    setSubmissions((prev) =>
      prev.map((s) => s.id === id ? { ...s, status, admin_note: note } : s)
    );
  };

  const onViewsUpdated = (id, views) => {
    setSubmissions((prev) =>
      prev.map((s) => s.id === id ? { ...s, views } : s)
    );
  };

  const handleSync = async () => {
    setSyncing(true);
    setSyncResult(null);
    try {
      const res = await api.post("/submissions/refresh-views");
      const { checked = 0, updated = 0 } = res.data;
      setSyncResult({ ok: true, msg: `Checked ${checked} submissions — ${updated} view${updated !== 1 ? "s" : ""} updated` });
      fetchSubmissions();
    } catch (err) {
      setSyncResult({ ok: false, msg: err.response?.data?.error || "Sync failed" });
    } finally {
      setSyncing(false);
      setTimeout(() => setSyncResult(null), 6000);
    }
  };

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3 mb-6">
        <div>
          <h1 className="text-xl font-bold text-white font-mono">SUBMISSIONS</h1>
          <p className="text-sm text-[#555]">Review and manage all video submissions</p>
        </div>
        <button onClick={handleSync} disabled={syncing}
          className="flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium border border-[#30363d] text-[#8b949e] hover:text-white hover:border-[#555] hover:bg-[#21262d] transition-all disabled:opacity-50">
          <RefreshCw size={14} className={syncing ? "animate-spin" : ""} />
          {syncing ? "Syncing..." : "Sync Views"}
        </button>
      </div>

      {/* Sync result toast */}
      {syncResult && (
        <div className={`mb-4 px-4 py-3 rounded-xl text-sm flex items-center gap-2 border ${
          syncResult.ok
            ? "bg-green-400/10 border-green-400/20 text-green-400"
            : "bg-red-400/10 border-red-400/20 text-red-400"
        }`}>
          {syncResult.ok ? <CheckCircle size={14} /> : <XCircle size={14} />}
          {syncResult.msg}
        </div>
      )}

      {/* Controls */}
      <div className="flex flex-wrap gap-3 mb-4">
        <div className="relative flex-1 min-w-48">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-[#555]" />
          <input style={{ paddingLeft: "2rem" }} placeholder="Search clipper, video, campaign..." value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>
        <select value={sort} onChange={(e) => setSort(e.target.value)} style={{ width: "auto" }}>
          <option value="submitted_at">Newest first</option>
          <option value="views">Views: High to Low</option>
          <option value="earnings">Earnings: High to Low</option>
        </select>
      </div>

      {/* Status tabs */}
      <div className="flex gap-1 mb-4 p-1 bg-[#111] border border-[#1E1E1E] rounded-xl w-fit">
        {STATUS_TABS.map((tab) => (
          <button key={tab} onClick={() => setActiveTab(tab)}
            className={`px-4 py-1.5 rounded-lg text-sm font-medium capitalize transition-all ${
              activeTab === tab ? "bg-[#FF6B00] text-white" : "text-[#777] hover:text-white"
            }`}>
            {tab}
            <span className={`ml-1.5 text-xs ${activeTab === tab ? "opacity-80" : "opacity-50"}`}>
              ({tab === "all" ? submissions.length : submissions.filter((s) => s.status === tab).length})
            </span>
          </button>
        ))}
      </div>

      {/* Table */}
      {loading ? (
        <div className="text-center py-16 text-[#555] text-sm animate-pulse">Loading submissions...</div>
      ) : filtered.length === 0 ? (
        <div className="text-center py-16 text-[#555] text-sm">No submissions found</div>
      ) : (
        <div className="space-y-2">
          {filtered.map((sub) => (
            <SubmissionRow
              key={sub.id}
              sub={sub}
              onClick={() => setSelected(sub)}
              onViewsUpdated={onViewsUpdated}
            />
          ))}
        </div>
      )}

      {selected && (
        <VideoModal
          submission={selected}
          onClose={() => setSelected(null)}
          onReviewed={onReviewed}
        />
      )}
    </div>
  );
}

function SubmissionRow({ sub, onClick, onViewsUpdated }) {
  const [editing, setEditing] = useState(false);
  const [viewVal, setViewVal] = useState(String(sub.views));
  const [saving, setSaving] = useState(false);
  const inputRef = useRef(null);

  const statusIcon = {
    pending: <Clock size={14} className="text-yellow-400" />,
    approved: <CheckCircle size={14} className="text-green-400" />,
    rejected: <XCircle size={14} className="text-red-400" />,
  };

  const startEdit = (e) => {
    e.stopPropagation();
    setViewVal(String(sub.views));
    setEditing(true);
    setTimeout(() => inputRef.current?.select(), 0);
  };

  const saveViews = async (e) => {
    e?.stopPropagation();
    const v = parseInt(viewVal);
    if (isNaN(v) || v < 0) { setEditing(false); return; }
    if (v === sub.views) { setEditing(false); return; }
    setSaving(true);
    try {
      await api.patch(`/submissions/${sub.id}/views`, { views: v });
      onViewsUpdated(sub.id, v);
    } catch {}
    setSaving(false);
    setEditing(false);
  };

  const handleKeyDown = (e) => {
    if (e.key === "Enter") saveViews(e);
    if (e.key === "Escape") { e.stopPropagation(); setEditing(false); }
  };

  return (
    <div onClick={onClick}
      className="flex items-center gap-4 p-3 rounded-xl bg-[#111] border border-[#1E1E1E] hover:border-[#FF6B00]/40 cursor-pointer transition-all group">
      <div className="flex-shrink-0">{statusIcon[sub.status]}</div>

      <div className="flex-1 min-w-0">
        <div className="text-sm font-medium text-white group-hover:text-[#FF6B00] transition-colors truncate">
          {sub.title || "Untitled Video"}
        </div>
        <div className="text-xs text-[#555]">
          {sub.clipper_name} · {sub.campaign_name}
        </div>
      </div>

      {/* Views — click to edit */}
      <div className="text-right hidden sm:block" onClick={(e) => e.stopPropagation()}>
        {editing ? (
          <div className="flex items-center gap-1">
            <input
              ref={inputRef}
              type="number"
              value={viewVal}
              onChange={(e) => setViewVal(e.target.value)}
              onBlur={saveViews}
              onKeyDown={handleKeyDown}
              className="w-24 text-right text-sm font-mono bg-[#0d1117] border border-[#FF6B00]/50 rounded px-2 py-1 text-white outline-none"
              disabled={saving}
            />
          </div>
        ) : (
          <button onClick={startEdit}
            className="flex items-center gap-1 text-sm font-mono font-bold text-white hover:text-[#FF6B00] transition-colors group/views">
            <Eye size={13} className="text-[#555]" />
            {Number(sub.views).toLocaleString()}
            <Pencil size={10} className="text-[#555] opacity-0 group-hover/views:opacity-100 transition-opacity" />
          </button>
        )}
        <div className="text-xs text-[#555]">views</div>
      </div>

      <div className="text-right w-20">
        <div className="text-sm font-mono font-bold text-[#FF6B00]">
          ₹{parseFloat(sub.earnings || 0).toFixed(2)}
        </div>
        <div className="text-xs text-[#555]">earned</div>
      </div>

      <span className={`hidden sm:inline-flex text-xs px-2 py-1 rounded-full font-medium ${
        sub.status === "approved" ? "badge-approved" :
        sub.status === "rejected" ? "badge-rejected" : "badge-pending"
      }`}>
        {sub.status}
      </span>
    </div>
  );
}
