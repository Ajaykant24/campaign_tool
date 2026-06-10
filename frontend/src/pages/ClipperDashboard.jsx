import { useEffect, useState } from "react";
import { Eye, CheckCircle, Clock, XCircle, TrendingUp, PlusCircle } from "lucide-react";
import { Link } from "react-router-dom";
import api from "../utils/api";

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

  useEffect(() => {
    api.get("/submissions").then((res) => setSubmissions(res.data)).finally(() => setLoading(false));
  }, []);

  const filtered = filter === "all" ? submissions : submissions.filter((s) => s.status === filter);

  const totalViews = submissions.filter((s) => s.status === "approved").reduce((acc, s) => acc + s.views, 0);
  const totalEarned = submissions.filter((s) => s.status === "approved").reduce((acc, s) => acc + parseFloat(s.earnings || 0), 0);
  const approved = submissions.filter((s) => s.status === "approved").length;
  const pending = submissions.filter((s) => s.status === "pending").length;

  return (
    <div>
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-xl font-bold text-white font-mono">MY VIDEOS</h1>
          <p className="text-sm text-[#555]">Hey {user.name} — here's your performance</p>
        </div>
        <Link to="/dashboard/submit" className="btn-primary flex items-center gap-2">
          <PlusCircle size={16} /> Submit Video
        </Link>
      </div>

      {/* Stats */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-6">
        <div className="card text-center">
          <div className="text-xl font-bold text-white font-mono">{totalViews.toLocaleString()}</div>
          <div className="text-xs text-[#555]">Total Views</div>
        </div>
        <div className="card text-center">
          <div className="text-xl font-bold text-[#FF6B00] font-mono">₹{totalEarned.toFixed(2)}</div>
          <div className="text-xs text-[#555]">Earned</div>
        </div>
        <div className="card text-center">
          <div className="text-xl font-bold text-green-400 font-mono">{approved}</div>
          <div className="text-xs text-[#555]">Approved</div>
        </div>
        <div className="card text-center">
          <div className="text-xl font-bold text-yellow-400 font-mono">{pending}</div>
          <div className="text-xs text-[#555]">Pending</div>
        </div>
      </div>

      {/* Filter tabs */}
      <div className="flex gap-1 mb-4 p-1 bg-[#111] border border-[#1E1E1E] rounded-xl w-fit">
        {["all", "pending", "approved", "rejected"].map((tab) => (
          <button key={tab} onClick={() => setFilter(tab)}
            className={`px-3 py-1.5 rounded-lg text-sm font-medium capitalize transition-all ${
              filter === tab ? "bg-[#FF6B00] text-white" : "text-[#777] hover:text-white"
            }`}>{tab}</button>
        ))}
      </div>

      {/* Video list */}
      {loading ? (
        <div className="text-center py-16 text-[#555] text-sm animate-pulse">Loading...</div>
      ) : filtered.length === 0 ? (
        <div className="text-center py-16">
          <TrendingUp size={32} className="mx-auto text-[#333] mb-3" />
          <p className="text-[#555] text-sm">No videos yet.</p>
          <Link to="/dashboard/submit" className="text-[#FF6B00] text-sm hover:underline">Submit your first video →</Link>
        </div>
      ) : (
        <div className="space-y-2">
          {filtered.map((sub) => (
            <div key={sub.id} className="flex items-center gap-4 p-3 rounded-xl bg-[#111] border border-[#1E1E1E]">
              <div className="flex-shrink-0">{statusIcon[sub.status]}</div>
              <div className="flex-1 min-w-0">
                <a href={sub.video_url} target="_blank" rel="noreferrer"
                  className="text-sm font-medium text-white hover:text-[#FF6B00] transition-colors truncate block">
                  {sub.title || "Untitled Video"}
                </a>
                <div className="text-xs text-[#555]">{sub.campaign_name} · CPM ₹{sub.cpm}</div>
                {sub.admin_note && (
                  <div className="text-xs text-[#777] mt-1 italic">📝 {sub.admin_note}</div>
                )}
              </div>
              <div className="text-right hidden sm:block">
                <div className="flex items-center gap-1 text-sm font-mono font-bold text-white">
                  <Eye size={13} className="text-[#555]" />
                  {Number(sub.views).toLocaleString()}
                </div>
              </div>
              <div className="text-right w-20">
                {sub.status === "approved" &&
                parseInt(sub.min_views || 0) > 0 &&
                parseInt(sub.views) < parseInt(sub.min_views) ? (
                  <div className="text-[10px] text-[#777] leading-tight">
                    min {parseInt(sub.min_views).toLocaleString()} views
                  </div>
                ) : (
                  <div className="text-sm font-mono font-bold text-[#FF6B00]">
                    {sub.status === "approved" ? `₹${parseFloat(sub.earnings || 0).toFixed(2)}` : "—"}
                  </div>
                )}
                <div className="text-xs text-[#555]">{sub.status}</div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
