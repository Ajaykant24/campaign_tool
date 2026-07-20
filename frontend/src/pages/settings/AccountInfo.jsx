import { useEffect, useState } from "react";
import api from "../../utils/api";

export default function AccountInfo() {
  const user = JSON.parse(localStorage.getItem("ct_user") || "{}");
  const [submissions, setSubmissions] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    api.get("/submissions").then((res) => setSubmissions(res.data)).finally(() => setLoading(false));
  }, []);

  const approved = submissions.filter((s) => s.status === "approved");
  const totalEarned = approved.reduce((a, s) => a + parseFloat(s.earnings || 0), 0);
  const approvalRate = submissions.length > 0 ? Math.round((approved.length / submissions.length) * 100) : 0;
  const avgPerSub = approved.length > 0 ? totalEarned / approved.length : 0;

  const memberSince = new Date().toLocaleDateString("en-US", { month: "numeric", day: "numeric", year: "numeric" });

  return (
    <div>
      <h1 className="text-2xl font-bold text-[var(--text-strong)] mb-1">Account Info</h1>
      <p className="text-sm text-[var(--text-muted)] mb-6">View and manage your account information</p>

      {/* Basic info */}
      <div className="card mb-4">
        <h2 className="text-sm font-semibold text-[var(--text-strong)] mb-4">Basic Information</h2>
        <div className="grid grid-cols-2 gap-x-8 gap-y-4">
          <InfoField label="Username" value={user.name} />
          <InfoField label="Email" value={user.email} />
          <InfoField label="Member Since" value={memberSince} />
          <InfoField label="Account Balance" value={`₹${totalEarned.toFixed(2)}`} highlight />
        </div>
      </div>

      {/* Stats */}
      <div className="card">
        <h2 className="text-sm font-semibold text-[var(--text-strong)] mb-4">Statistics</h2>
        {loading ? (
          <div className="text-center py-6 text-[var(--text-dim)] text-sm animate-pulse">Loading...</div>
        ) : (
          <div className="grid grid-cols-3 gap-4 text-center">
            <StatCell value={submissions.length} label="Total Submissions" color="text-[#FF6B00]" />
            <StatCell value={`${approvalRate}%`} label="Approval Rate" color="text-green-400" />
            <StatCell value={`₹${avgPerSub.toFixed(2)}`} label="Avg per Submission" color="text-blue-400" />
          </div>
        )}
      </div>
    </div>
  );
}

function InfoField({ label, value, highlight }) {
  return (
    <div>
      <div className="text-xs text-[var(--text-dim)] mb-1">{label}</div>
      <div className={`text-sm font-medium ${highlight ? "text-[#FF6B00]" : "text-[var(--text-strong)]"}`}>{value}</div>
    </div>
  );
}

function StatCell({ value, label, color }) {
  return (
    <div>
      <div className={`text-2xl font-bold font-mono mb-1 ${color}`}>{value}</div>
      <div className="text-xs text-[var(--text-muted)]">{label}</div>
    </div>
  );
}
