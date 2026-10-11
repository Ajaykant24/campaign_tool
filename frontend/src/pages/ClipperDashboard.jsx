import { useEffect, useState } from "react";
import { Eye, CheckCircle, Clock, XCircle, TrendingUp, PlusCircle } from "lucide-react";
import { Link } from "react-router-dom";
import api from "../utils/api";
import { useAutoRefresh } from "../utils/useAutoRefresh";

const statusIcon = {
  pending: <Clock size={14} className="text-yellow-400" />,
  approved: <CheckCircle size={14} className="text-green-400" />,
  rejected: <XCircle size={14} className="text-red-400" />,
};

export default function ClipperDashboard() {
  const [submissions, setSubmissions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState("all");
  const user = JSON.parse(localStorage.getItem("ct_user") || "{}");

  const fetchSubmissions = () => {
    api.get("/submissions").then((res) => setSubmissions(res.data)).finally(() => setLoading(false));
  };

  useEffect(() => { fetchSubmissions(); }, []);
  useAutoRefresh(fetchSubmissions);

  const filtered = filter === "all" ? submissions : submissions.filter((s) => s.status === filter);

  const totalViews = submissions.filter((s) => s.status === "approved").reduce((acc, s) => acc + s.views, 0);
  const totalEarned = submissions.filter((s) => s.status === "approved").reduce((acc, s) => acc + parseFloat(s.earnings || 0), 0);
  const approved = submissions.filter((s) => s.status === "approved").length;
  const pending = submissions.filter((s) => s.status === "pending").length;

  return (
    <div>
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-xl font-bold text-[var(--text-strong)] font-mono">MY VIDEOS</h1>
          <p className="text-sm text-[var(--text-dim)]">Hey {user.name} — here's your performance</p>
        </div>
        <Link to="/dashboard/submit" className="btn-primary flex items-center gap-2">
          <PlusCircle size={16} /> Submit Video
        </Link>
      </div>

      {/* Stats */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-6">
        <div className="card text-center">
          <div className="text-xl font-bold text-[var(--text-strong)] font-mono">{totalViews.toLocaleString()}</div>
          <div className="text-xs text-[var(--text-dim)]">Total Views</div>
        </div>
        <div className="card text-center">
          <div className="text-xl font-bold text-[#FF6B00] font-mono">₹{totalEarned.toFixed(2)}</div>
          <div className="text-xs text-[var(--text-dim)]">Earned</div>
        </div>
        <div className="card text-center">
          <div className="text-xl font-bold text-green-400 font-mono">{approved}</div>
          <div className="text-xs text-[var(--text-dim)]">Approved</div>
        </div>
        <div className="card text-center">
          <div className="text-xl font-bold text-yellow-400 font-mono">{pending}</div>
          <div className="text-xs text-[var(--text-dim)]">Pending</div>
        </div>
      </div>

      {/* Filter tabs */}
      <div className="flex gap-1 mb-4 p-1 bg-[var(--surface)] border border-[var(--border)] rounded-xl w-fit">
        {["all", "pending", "approved", "rejected"].map((tab) => (
          <button key={tab} onClick={() => setFilter(tab)}
            className={`px-3 py-1.5 rounded-lg text-sm font-medium capitalize transition-all ${
              filter === tab ? "bg-[#FF6B00] text-white" : "text-[var(--text-muted)] hover:text-[var(--text-strong)]"
            }`}>{tab}</button>
        ))}
      </div>

      {/* Video list */}
      {loading ? (
        <div className="text-center py-16 text-[var(--text-dim)] text-sm animate-pulse">Loading...</div>
      ) : filtered.length === 0 ? (
        <div className="text-center py-16">
          <TrendingUp size={32} className="mx-auto text-[var(--border-strong)] mb-3" />
          <p className="text-[var(--text-dim)] text-sm">No videos yet.</p>
          <Link to="/dashboard/submit" className="text-[#FF6B00] text-sm hover:underline">Submit your first video →</Link>
        </div>
      ) : (
        <div className="space-y-2">
          {filtered.map((sub) => (
            <div key={sub.id} className="flex items-center gap-4 p-3 rounded-xl bg-[var(--surface)] border border-[var(--border)]">
              <div className="flex-shrink-0">{statusIcon[sub.status]}</div>
              <div className="flex-1 min-w-0">
                <a href={sub.video_url} target="_blank" rel="noreferrer"
                  className="text-sm font-medium text-[var(--text-strong)] hover:text-[#FF6B00] transition-colors truncate block">
                  {sub.title || "Untitled Video"}
                </a>
                <div className="text-xs text-[var(--text-dim)]">{sub.campaign_name} · CPM ₹{sub.cpm}</div>
                {sub.admin_note && (
                  <div className="text-xs text-[var(--text-muted)] mt-1 italic">📝 {sub.admin_note}</div>
                )}
              </div>
              <div className="text-right flex-shrink-0">
                <div className="flex items-center gap-1 text-sm font-mono font-bold text-[var(--text-strong)]">
                  <Eye size={13} className="text-[var(--text-dim)]" />
                  {Number(sub.views).toLocaleString()}
                </div>
              </div>
              <div className="text-right w-20">
                {sub.status === "approved" &&
                parseInt(sub.min_views || 0) > 0 &&
                parseInt(sub.views) < parseInt(sub.min_views) ? (
                  <div className="text-[10px] text-[var(--text-muted)] leading-tight">
                    min {parseInt(sub.min_views).toLocaleString()} views
                  </div>
                ) : (
                  <div className="text-sm font-mono font-bold text-[#FF6B00]">
                    {sub.status === "approved" ? `₹${parseFloat(sub.earnings || 0).toFixed(2)}` : "—"}
                  </div>
                )}
                <div className="text-xs text-[var(--text-dim)]">{sub.status}</div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
