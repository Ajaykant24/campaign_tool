import { useEffect, useState } from "react";
import { CheckCircle, Clock, Info } from "lucide-react";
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
        <p className="text-xs text-[#484f58] mb-4">Payouts are sent via UPI, Bank Transfer, or PayPal.</p>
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
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-[#21262d]">
                  <th className="text-left text-xs text-[#484f58] uppercase tracking-wider pb-2 font-medium">Campaign</th>
                  <th className="text-right text-xs text-[#484f58] uppercase tracking-wider pb-2 font-medium">Views</th>
                  <th className="text-right text-xs text-[#484f58] uppercase tracking-wider pb-2 font-medium">CPM</th>
                  <th className="text-right text-xs text-[#484f58] uppercase tracking-wider pb-2 font-medium">Earning</th>
                  <th className="text-right text-xs text-[#484f58] uppercase tracking-wider pb-2 font-medium">Status</th>
                </tr>
              </thead>
              <tbody>
                {records.map((r) => (
                  <tr key={r.id} className="border-b border-[#21262d] last:border-0">
                    <td className="py-3 text-[#c9d1d9] text-xs max-w-[160px] truncate">
                      <div>{r.campaign_name}</div>
                      {r.note && <div className="text-[#484f58] mt-0.5">{r.note}</div>}
                    </td>
                    <td className="py-3 text-right text-[#8b949e] text-xs font-mono">{Number(r.views).toLocaleString()}</td>
                    <td className="py-3 text-right text-[#8b949e] text-xs font-mono">₹{parseFloat(r.cpm).toFixed(2)}</td>
                    <td className="py-3 text-right font-bold font-mono text-white text-xs">₹{parseFloat(r.earning).toFixed(2)}</td>
                    <td className="py-3 text-right">
                      {r.status === "completed" ? (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium bg-green-400/10 text-green-400">
                          <CheckCircle size={11} /> Completed
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium bg-yellow-400/10 text-yellow-400">
                          <Clock size={11} /> Pending
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
