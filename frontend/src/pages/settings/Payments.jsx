import { useEffect, useState } from "react";
import { CheckCircle, Clock } from "lucide-react";
import api from "../../utils/api";

export default function Payments() {
  const user = JSON.parse(localStorage.getItem("ct_user") || "{}");
  const [records, setRecords] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    api.get("/payments").then((res) => setRecords(res.data)).finally(() => setLoading(false));
  }, []);

  const totalPending = records.filter((r) => r.status === "pending").reduce((a, r) => a + parseFloat(r.earning), 0);
  const totalCompleted = records.filter((r) => r.status === "completed").reduce((a, r) => a + parseFloat(r.earning), 0);

  return (
    <div>
      <h1 className="text-2xl font-bold text-white mb-1">Payments</h1>
      <p className="text-sm text-[#8b949e] mb-6">Your payment records from the admin</p>

      {/* Payment Account */}
      <div className="card mb-4">
        <h2 className="text-sm font-semibold text-white mb-1">Payment Account</h2>
        <p className="text-xs text-[#484f58] mb-3">Payouts are sent via UPI, Bank Transfer, or PayPal.</p>
        <div className="flex items-center gap-3 p-3 rounded-xl bg-[#0d1117] border border-[#21262d]">
          <CheckCircle size={18} className="text-green-400 flex-shrink-0" />
          <div>
            <div className="text-sm font-medium text-white">Connected</div>
            <div className="text-xs text-[#484f58]">{user.email}</div>
          </div>
        </div>
      </div>

      {/* Summary */}
      {!loading && records.length > 0 && (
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
      )}

      {/* Payment Records */}
      <div className="card">
        <h2 className="text-sm font-semibold text-white mb-1">Payment Checklist</h2>
        <p className="text-xs text-[#484f58] mb-4">Records added by your admin</p>

        {loading ? (
          <div className="text-[#484f58] text-sm animate-pulse">Loading...</div>
        ) : records.length === 0 ? (
          <div className="text-center py-10">
            <div className="text-[#484f58] text-sm">No payment records yet</div>
            <div className="text-[#484f58] text-xs mt-1">Your admin will add them here</div>
          </div>
        ) : (
          <div className="space-y-3">
            {records.map((r) => (
              <div key={r.id} className={`rounded-xl border p-4 ${
                r.status === "completed"
                  ? "bg-green-400/5 border-green-400/20"
                  : "bg-[#0d1117] border-[#21262d]"
              }`}>
                {/* Top row: campaign name + status badge */}
                <div className="flex items-start justify-between gap-2 mb-3">
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-white leading-snug">{r.campaign_name}</div>
                    {r.note && <div className="text-xs text-[#484f58] mt-0.5">{r.note}</div>}
                  </div>
                  {r.status === "completed" ? (
                    <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-green-400/15 border border-green-400/30 flex-shrink-0">
                      <CheckCircle size={13} className="text-green-400" />
                      <span className="text-xs font-semibold text-green-400">Completed</span>
                    </div>
                  ) : (
                    <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-yellow-400/15 border border-yellow-400/30 flex-shrink-0">
                      <Clock size={13} className="text-yellow-400" />
                      <span className="text-xs font-semibold text-yellow-400">Pending</span>
                    </div>
                  )}
                </div>

                {/* Stats row */}
                <div className="grid grid-cols-3 gap-2">
                  <div className="bg-[#161b22] rounded-lg px-3 py-2">
                    <div className="text-[10px] text-[#484f58] uppercase tracking-wider mb-0.5">Views</div>
                    <div className="text-sm font-mono font-semibold text-[#c9d1d9]">{Number(r.views).toLocaleString()}</div>
                  </div>
                  <div className="bg-[#161b22] rounded-lg px-3 py-2">
                    <div className="text-[10px] text-[#484f58] uppercase tracking-wider mb-0.5">CPM</div>
                    <div className="text-sm font-mono font-semibold text-[#c9d1d9]">₹{parseFloat(r.cpm).toFixed(2)}</div>
                  </div>
                  <div className="bg-[#161b22] rounded-lg px-3 py-2">
                    <div className="text-[10px] text-[#484f58] uppercase tracking-wider mb-0.5">Earning</div>
                    <div className={`text-sm font-mono font-bold ${r.status === "completed" ? "text-green-400" : "text-[#FF6B00]"}`}>
                      ₹{parseFloat(r.earning).toFixed(2)}
                    </div>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
