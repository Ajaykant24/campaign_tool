import { useEffect, useState } from "react";
import { CheckCircle, Clock } from "lucide-react";
import api from "../../utils/api";

export default function Payments() {
  const user = JSON.parse(localStorage.getItem("ct_user") || "{}");
  const [records, setRecords] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    api.get("/payments")
      .then((res) => setRecords(res.data))
      .finally(() => setLoading(false));
  }, []);

  const totalPending = records.filter((r) => r.status === "pending").reduce((a, r) => a + parseFloat(r.earning), 0);
  const totalCompleted = records.filter((r) => r.status === "completed").reduce((a, r) => a + parseFloat(r.earning), 0);

  return (
    <div>
      <h1 className="text-2xl font-bold text-[var(--text-strong)] mb-1">Payments</h1>
      <p className="text-sm text-[var(--text-muted)] mb-6">Your earnings and payout status</p>

      {/* Payment Account */}
      <div className="card mb-4">
        <h2 className="text-sm font-semibold text-[var(--text-strong)] mb-1">Payment Account</h2>
        <p className="text-xs text-[var(--text-dim)] mb-3">Payouts are sent via UPI, Bank Transfer, or PayPal.</p>
        <div className="flex items-center gap-3 p-3 rounded-xl bg-[var(--bg)] border border-[var(--border)]">
          <CheckCircle size={18} className="text-green-400 flex-shrink-0" />
          <div>
            <div className="text-sm font-medium text-[var(--text-strong)]">Connected</div>
            <div className="text-xs text-[var(--text-dim)]">{user.email}</div>
          </div>
        </div>
      </div>

      {loading ? (
        <div className="card text-[var(--text-dim)] text-sm animate-pulse py-10 text-center">Loading...</div>
      ) : records.length === 0 ? (
        <div className="card text-center py-12">
          <Clock size={28} className="mx-auto text-[var(--border-strong)] mb-3" />
          <p className="text-[var(--text-dim)] text-sm">No payment records yet</p>
          <p className="text-[var(--border-strong)] text-xs mt-1">Your admin will add records here when they send payment</p>
        </div>
      ) : (
        <>
          {/* Summary */}
          <div className="grid grid-cols-2 gap-3 mb-5">
            <div className="bg-[var(--bg)] border border-[var(--border)] rounded-xl p-3">
              <div className="text-[10px] text-[var(--text-dim)] uppercase tracking-wider mb-1">Pending</div>
              <div className="text-xl font-bold text-[#e3b341] font-mono">₹{totalPending.toFixed(2)}</div>
            </div>
            <div className="bg-[var(--bg)] border border-[var(--border)] rounded-xl p-3">
              <div className="text-[10px] text-[var(--text-dim)] uppercase tracking-wider mb-1">Received</div>
              <div className="text-xl font-bold text-green-400 font-mono">₹{totalCompleted.toFixed(2)}</div>
            </div>
          </div>

          {/* Records */}
          <div className="space-y-3">
            {records.map((r) => (
              <div key={r.id} className={`rounded-xl border p-4 ${
                r.status === "completed" ? "bg-green-400/5 border-green-400/20" : "bg-[var(--bg)] border-[var(--border)]"
              }`}>
                <div className="flex items-start justify-between gap-2 mb-3">
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-[var(--text-strong)] leading-snug">{r.campaign_name}</div>
                    {r.note && <div className="text-xs text-[var(--text-dim)] mt-0.5">{r.note}</div>}
                  </div>
                  {r.status === "completed" ? (
                    <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-green-400/15 border border-green-400/30 flex-shrink-0">
                      <CheckCircle size={11} className="text-green-400" />
                      <span className="text-xs font-semibold text-green-400">Paid</span>
                    </div>
                  ) : (
                    <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-yellow-400/15 border border-yellow-400/30 flex-shrink-0">
                      <Clock size={11} className="text-yellow-400" />
                      <span className="text-xs font-semibold text-yellow-400">Pending</span>
                    </div>
                  )}
                </div>
                <div className="grid grid-cols-3 gap-2">
                  <div className="bg-[var(--surface)] rounded-lg px-3 py-2">
                    <div className="text-[10px] text-[var(--text-dim)] uppercase tracking-wider mb-0.5">Views</div>
                    <div className="text-sm font-mono font-semibold text-[var(--text)]">{Number(r.views).toLocaleString()}</div>
                  </div>
                  <div className="bg-[var(--surface)] rounded-lg px-3 py-2">
                    <div className="text-[10px] text-[var(--text-dim)] uppercase tracking-wider mb-0.5">CPM</div>
                    <div className="text-sm font-mono font-semibold text-[var(--text)]">₹{parseFloat(r.cpm).toFixed(2)}</div>
                  </div>
                  <div className="bg-[var(--surface)] rounded-lg px-3 py-2">
                    <div className="text-[10px] text-[var(--text-dim)] uppercase tracking-wider mb-0.5">Amount</div>
                    <div className={`text-sm font-mono font-bold ${r.status === "completed" ? "text-green-400" : "text-[#FF6B00]"}`}>
                      ₹{parseFloat(r.earning).toFixed(2)}
                    </div>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
