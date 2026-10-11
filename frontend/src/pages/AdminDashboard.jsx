import { useEffect, useState } from "react";
import { Eye, DollarSign, CheckCircle, Clock, XCircle, TrendingUp } from "lucide-react";
import api from "../utils/api";
import { useAutoRefresh } from "../utils/useAutoRefresh";

export default function AdminDashboard() {
  const [stats, setStats] = useState(null);
  const [loading, setLoading] = useState(true);

  const fetchStats = () => {
    api.get("/submissions/admin/stats")
      .then((res) => setStats(res.data))
      .finally(() => setLoading(false));
  };

  useEffect(() => { fetchStats(); }, []);
  useAutoRefresh(fetchStats);

  const getStatusCount = (status) =>
    stats?.statusCounts?.find((s) => s.status === status)?.count || 0;

  if (loading) return (
    <div className="flex items-center justify-center h-64">
      <div className="text-[var(--text-dim)] text-sm animate-pulse">Loading stats...</div>
    </div>
  );

  return (
    <div>
      <div className="mb-6">
        <h1 className="text-xl font-bold text-[var(--text-strong)] font-mono">DASHBOARD</h1>
        <p className="text-sm text-[var(--text-dim)]">Overview of all campaigns and submissions</p>
      </div>

      {/* Top stats */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-6">
        <StatCard icon={<Eye size={18} />} label="Total Views" value={stats?.totalViews?.toLocaleString() || "0"} color="blue" />
        <StatCard icon={<DollarSign size={18} />} label="Total Earnings" value={`₹${stats?.totalEarnings?.toFixed(2) || "0.00"}`} color="orange" />
        <StatCard icon={<CheckCircle size={18} />} label="Approved" value={getStatusCount("approved")} color="green" />
        <StatCard icon={<Clock size={18} />} label="Pending" value={getStatusCount("pending")} color="yellow" />
      </div>

      {/* Top Clippers */}
      <div className="card">
        <div className="flex items-center gap-2 mb-4">
          <TrendingUp size={16} className="text-[#FF6B00]" />
          <h2 className="text-sm font-bold text-[var(--text-strong)]">Top Clippers</h2>
        </div>

        {stats?.topClippers?.length === 0 ? (
          <div className="text-center py-8 text-[var(--text-dim)] text-sm">No approved submissions yet</div>
        ) : (
          <div className="space-y-2">
            {stats?.topClippers?.map((c, i) => (
              <div key={i} className="flex items-center gap-3 p-3 rounded-xl bg-[var(--bg)] border border-[var(--border)]">
                <div className="w-7 h-7 rounded-lg bg-[#FF6B00]/10 flex items-center justify-center text-[#FF6B00] text-xs font-mono font-bold">
                  #{i + 1}
                </div>
                <div className="flex-1 min-w-0">
                  <div className="text-sm font-medium text-[var(--text-strong)] truncate">{c.name}</div>
                  <div className="text-xs text-[var(--text-dim)]">{c.submission_count} videos</div>
                </div>
                <div className="text-right">
                  <div className="text-sm font-mono font-bold text-[var(--text-strong)]">{Number(c.total_views).toLocaleString()}</div>
                  <div className="text-xs text-[#FF6B00]">₹{Number(c.total_earned).toFixed(2)}</div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function StatCard({ icon, label, value, color }) {
  const colors = {
    orange: "text-[#FF6B00] bg-[#FF6B00]/10",
    green: "text-green-400 bg-green-900/20",
    blue: "text-blue-400 bg-blue-900/20",
    yellow: "text-yellow-400 bg-yellow-900/20",
    red: "text-red-400 bg-red-900/20",
  };
  return (
    <div className="card">
      <div className={`w-8 h-8 rounded-lg flex items-center justify-center mb-3 ${colors[color]}`}>
        {icon}
      </div>
      <div className="text-xl font-bold text-[var(--text-strong)] font-mono">{value}</div>
      <div className="text-xs text-[var(--text-dim)] mt-0.5">{label}</div>
    </div>
  );
}
