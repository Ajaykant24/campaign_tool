import { useEffect, useState } from "react";
import { Search, SlidersHorizontal, Eye, CheckCircle, XCircle, Clock } from "lucide-react";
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

  useEffect(() => {
    fetchSubmissions();
  }, [sort]);

  const fetchSubmissions = () => {
    setLoading(true);
    api.get(`/submissions?sort=${sort === "views" ? "views_desc" : ""}`)
      .then((res) => {
        setSubmissions(res.data);
      })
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

  return (
    <div>
      <div className="mb-6">
        <h1 className="text-xl font-bold text-white font-mono">SUBMISSIONS</h1>
        <p className="text-sm text-[#555]">Review and manage all video submissions</p>
      </div>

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
              activeTab === tab
                ? "bg-[#FF6B00] text-white"
                : "text-[#777] hover:text-white"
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
            <SubmissionRow key={sub.id} sub={sub} onClick={() => setSelected(sub)} />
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

function SubmissionRow({ sub, onClick }) {
  const statusIcon = {
    pending: <Clock size={14} className="text-yellow-400" />,
    approved: <CheckCircle size={14} className="text-green-400" />,
    rejected: <XCircle size={14} className="text-red-400" />,
  };

  return (
    <div onClick={onClick}
      className="flex items-center gap-4 p-3 rounded-xl bg-[#111] border border-[#1E1E1E] hover:border-[#FF6B00]/40 cursor-pointer transition-all group">
      {/* Status indicator */}
      <div className="flex-shrink-0">{statusIcon[sub.status]}</div>

      {/* Main info */}
      <div className="flex-1 min-w-0">
        <div className="text-sm font-medium text-white group-hover:text-[#FF6B00] transition-colors truncate">
          {sub.title || "Untitled Video"}
        </div>
        <div className="text-xs text-[#555]">
          {sub.clipper_name} · {sub.campaign_name}
        </div>
      </div>

      {/* Views */}
      <div className="text-right hidden sm:block">
        <div className="flex items-center gap-1 text-sm font-mono font-bold text-white">
          <Eye size={13} className="text-[#555]" />
          {Number(sub.views).toLocaleString()}
        </div>
        <div className="text-xs text-[#555]">views</div>
      </div>

      {/* Earnings */}
      <div className="text-right w-20">
        <div className="text-sm font-mono font-bold text-[#FF6B00]">
          ₹{parseFloat(sub.earnings || 0).toFixed(2)}
        </div>
        <div className="text-xs text-[#555]">earned</div>
      </div>

      {/* Status badge */}
      <span className={`hidden sm:inline-flex text-xs px-2 py-1 rounded-full font-medium ${
        sub.status === "approved" ? "badge-approved" :
        sub.status === "rejected" ? "badge-rejected" : "badge-pending"
      }`}>
        {sub.status}
      </span>
    </div>
  );
}
