import { useEffect, useState } from "react";
import { CheckCircle, Info } from "lucide-react";
import api from "../../utils/api";

export default function Payments() {
  const user = JSON.parse(localStorage.getItem("ct_user") || "{}");
  const [submissions, setSubmissions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [transferAmount, setTransferAmount] = useState("");
  const [toast, setToast] = useState("");

  useEffect(() => {
    api.get("/submissions").then((res) => setSubmissions(res.data)).finally(() => setLoading(false));
  }, []);

  const approved = submissions.filter((s) => s.status === "approved");
  const pendingSubs = submissions.filter((s) => s.status === "pending");
  const totalEarned = approved.reduce((a, s) => a + parseFloat(s.earnings || 0), 0);
  const pendingBalance = pendingSubs.reduce((a, s) => a + parseFloat(s.earnings || 0), 0);

  const handleTransfer = () => {
    if (!transferAmount || parseFloat(transferAmount) < 15) {
      setToast("Minimum transfer amount is ₹15");
    } else {
      setToast("Transfer feature requires payment gateway integration.");
    }
    setTimeout(() => setToast(""), 4000);
  };

  return (
    <div>
      <h1 className="text-2xl font-bold text-white mb-1">Payments</h1>
      <p className="text-sm text-[#8b949e] mb-6">Manage your payment account and transfer earnings</p>

      {toast && (
        <div className="info-banner mb-4">
          <Info size={14} />
          <span>{toast}</span>
        </div>
      )}

      {/* Payment Account */}
      <div className="card mb-4">
        <h2 className="text-sm font-semibold text-white mb-1">Payment Account</h2>
        <p className="text-xs text-[#484f58] mb-4">You can receive payouts via UPI, Bank Transfer, or PayPal.</p>

        <div className="flex items-center gap-3 p-3 rounded-xl bg-[#0d1117] border border-[#21262d]">
          <CheckCircle size={18} className="text-green-400 flex-shrink-0" />
          <div>
            <div className="text-sm font-medium text-white">Connected</div>
            <div className="text-xs text-[#484f58]">{user.email}</div>
          </div>
        </div>
      </div>

      {/* Cash Out */}
      <div className="card mb-4">
        <h2 className="text-sm font-semibold text-white mb-4">Cash Out</h2>

        {loading ? (
          <div className="text-[#484f58] text-sm animate-pulse">Loading balances...</div>
        ) : (
          <>
            <div className="space-y-1 mb-4 text-sm">
              <div className="flex justify-between">
                <span className="text-[#8b949e]">Available balance</span>
                <span className="font-semibold text-white font-mono">₹{totalEarned.toFixed(2)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#8b949e]">Pending balance</span>
                <span className="font-semibold text-[#e3b341] font-mono">₹{pendingBalance.toFixed(2)}</span>
              </div>
            </div>

            <div className="flex gap-2">
              <input
                type="number"
                placeholder="Amount to transfer"
                value={transferAmount}
                onChange={(e) => setTransferAmount(e.target.value)}
                style={{ flex: 1 }}
              />
              <button onClick={handleTransfer} className="btn-primary flex-shrink-0">
                Transfer
              </button>
            </div>
            <div className="text-xs text-[#484f58] mt-1.5">Minimum transfer amount: ₹15</div>
          </>
        )}
      </div>

      {/* Transfer History */}
      <div className="card">
        <h2 className="text-sm font-semibold text-white mb-1">Transfer History</h2>
        <p className="text-xs text-[#484f58] mb-4">View your transfer history and status</p>

        {loading ? (
          <div className="text-[#484f58] text-sm animate-pulse">Loading...</div>
        ) : approved.length === 0 ? (
          <div className="text-center py-8 text-[#484f58] text-sm">No transfers yet.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-[#21262d]">
                  <th className="text-left text-xs text-[#484f58] uppercase tracking-wider pb-2 font-medium">Campaign</th>
                  <th className="text-left text-xs text-[#484f58] uppercase tracking-wider pb-2 font-medium">Views</th>
                  <th className="text-right text-xs text-[#484f58] uppercase tracking-wider pb-2 font-medium">Earned</th>
                  <th className="text-right text-xs text-[#484f58] uppercase tracking-wider pb-2 font-medium">Status</th>
                </tr>
              </thead>
              <tbody>
                {approved.map((s) => (
                  <tr key={s.id} className="border-b border-[#21262d] last:border-0">
                    <td className="py-3 text-[#c9d1d9] text-xs truncate max-w-[160px]">{s.campaign_name}</td>
                    <td className="py-3 text-[#8b949e] text-xs font-mono">{Number(s.views).toLocaleString()}</td>
                    <td className="py-3 text-right font-bold font-mono text-white">₹{parseFloat(s.earnings || 0).toFixed(2)}</td>
                    <td className="py-3 text-right">
                      <span className="badge-approved">Completed</span>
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
