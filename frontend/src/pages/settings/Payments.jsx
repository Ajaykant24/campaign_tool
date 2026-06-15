import { useEffect, useState } from "react";
import { CheckCircle, Clock, Film, AlertTriangle, ChevronDown, ChevronUp, Wallet } from "lucide-react";
import api from "../../utils/api";

export default function Payments() {
  const user = JSON.parse(localStorage.getItem("ct_user") || "{}");
  const [records, setRecords] = useState([]);
  const [submissions, setSubmissions] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    Promise.all([api.get("/payments"), api.get("/submissions")])
      .then(([paymentsRes, subsRes]) => {
        setRecords(paymentsRes.data);
        setSubmissions(subsRes.data);
      })
      .finally(() => setLoading(false));
  }, []);

  // Clips admin has committed to pay — grouped by campaign
  const markedForPayment = groupByCampaign(
    submissions.filter((s) => s.status === "approved" && s.payment_status === "paid")
  );

  // Approved but not yet marked for payment — informational only
  const notYetMarked = groupByCampaign(
    submissions.filter((s) => s.status === "approved" && s.payment_status !== "paid")
  );

  const totalPendingPayout = markedForPayment.reduce((a, c) => a + c.earned, 0);
  const totalCompleted = records.filter((r) => r.status === "completed").reduce((a, r) => a + parseFloat(r.earning), 0);
  const totalPendingRecords = records.filter((r) => r.status === "pending").reduce((a, r) => a + parseFloat(r.earning), 0);

  return (
    <div>
      <h1 className="text-2xl font-bold text-white mb-1">Payments</h1>
      <p className="text-sm text-[#8b949e] mb-6">Your earnings and payout status</p>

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

      {loading ? (
        <div className="card text-[#484f58] text-sm animate-pulse py-10 text-center">Loading...</div>
      ) : (
        <>
          {/* ── PENDING PAYOUT (admin has marked these for payment) ── */}
          <div className="mb-6">
            <div className="flex items-center justify-between mb-3">
              <div>
                <h2 className="text-sm font-bold text-white flex items-center gap-2">
                  <Wallet size={15} className="text-[#FF6B00]" /> Pending Payout
                </h2>
                <p className="text-xs text-[#484f58] mt-0.5">Clips your admin has committed to pay</p>
              </div>
              {totalPendingPayout > 0 && (
                <div className="text-right">
                  <div className="text-lg font-bold font-mono text-[#FF6B00]">₹{totalPendingPayout.toFixed(2)}</div>
                  <div className="text-[10px] text-[#484f58]">awaiting payment</div>
                </div>
              )}
            </div>

            {markedForPayment.length === 0 ? (
              <div className="card text-center py-8">
                <Wallet size={24} className="mx-auto text-[#30363d] mb-2" />
                <p className="text-[#484f58] text-sm">No clips marked for payment yet</p>
                <p className="text-[#333] text-xs mt-1">Your admin will mark clips for payment after approving them</p>
              </div>
            ) : (
              <div className="space-y-3">
                {markedForPayment.map((c) => (
                  <CampaignPayCard key={c.campaign_id} campaign={c} badge="paid" />
                ))}
              </div>
            )}
          </div>

          {/* ── APPROVED CLIPS NOT YET MARKED (informational) ── */}
          {notYetMarked.length > 0 && (
            <div className="mb-6">
              <div className="flex items-center justify-between mb-3">
                <div>
                  <h2 className="text-sm font-semibold text-[#8b949e]">Approved — Pending Review</h2>
                  <p className="text-xs text-[#484f58] mt-0.5">Approved clips, payment decision pending</p>
                </div>
              </div>
              <div className="space-y-3">
                {notYetMarked.map((c) => (
                  <CampaignPayCard key={c.campaign_id} campaign={c} badge="approved" />
                ))}
              </div>
            </div>
          )}

          {/* ── PAYMENT HISTORY (admin-confirmed actual payouts) ── */}
          <div className="card">
            <h2 className="text-sm font-semibold text-white mb-1">Payment History</h2>
            <p className="text-xs text-[#484f58] mb-4">Actual payments confirmed by your admin</p>

            {(records.filter((r) => r.status === "pending").length > 0 || records.filter((r) => r.status === "completed").length > 0) && (
              <div className="grid grid-cols-2 gap-3 mb-4">
                <div className="bg-[#0d1117] border border-[#21262d] rounded-xl p-3">
                  <div className="text-[10px] text-[#484f58] uppercase tracking-wider mb-1">Pending</div>
                  <div className="text-xl font-bold text-[#e3b341] font-mono">₹{totalPendingRecords.toFixed(2)}</div>
                </div>
                <div className="bg-[#0d1117] border border-[#21262d] rounded-xl p-3">
                  <div className="text-[10px] text-[#484f58] uppercase tracking-wider mb-1">Received</div>
                  <div className="text-xl font-bold text-green-400 font-mono">₹{totalCompleted.toFixed(2)}</div>
                </div>
              </div>
            )}

            {records.length === 0 ? (
              <div className="text-center py-8">
                <div className="text-[#484f58] text-sm">No payment records yet</div>
                <div className="text-[#333] text-xs mt-1">Your admin will add records here when they send payment</div>
              </div>
            ) : (
              <div className="space-y-3">
                {records.map((r) => (
                  <div key={r.id} className={`rounded-xl border p-4 ${
                    r.status === "completed"
                      ? "bg-green-400/5 border-green-400/20"
                      : "bg-[#0d1117] border-[#21262d]"
                  }`}>
                    <div className="flex items-start justify-between gap-2 mb-3">
                      <div className="min-w-0">
                        <div className="text-sm font-semibold text-white leading-snug">{r.campaign_name}</div>
                        {r.note && <div className="text-xs text-[#484f58] mt-0.5">{r.note}</div>}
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
                      <div className="bg-[#161b22] rounded-lg px-3 py-2">
                        <div className="text-[10px] text-[#484f58] uppercase tracking-wider mb-0.5">Views</div>
                        <div className="text-sm font-mono font-semibold text-[#c9d1d9]">{Number(r.views).toLocaleString()}</div>
                      </div>
                      <div className="bg-[#161b22] rounded-lg px-3 py-2">
                        <div className="text-[10px] text-[#484f58] uppercase tracking-wider mb-0.5">CPM</div>
                        <div className="text-sm font-mono font-semibold text-[#c9d1d9]">₹{parseFloat(r.cpm).toFixed(2)}</div>
                      </div>
                      <div className="bg-[#161b22] rounded-lg px-3 py-2">
                        <div className="text-[10px] text-[#484f58] uppercase tracking-wider mb-0.5">Amount</div>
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
        </>
      )}
    </div>
  );
}

// Group submissions by campaign, summing clips/views/earned
function groupByCampaign(subs) {
  const byId = {};
  subs.forEach((s) => {
    const key = s.campaign_id;
    if (!byId[key]) {
      byId[key] = {
        campaign_id: key,
        campaign_name: s.campaign_name,
        clips: 0,
        views: 0,
        earned: 0,
        min_views: parseInt(s.min_views || 0),
        subs: [],
      };
    }
    byId[key].clips++;
    byId[key].views += parseInt(s.views || 0);
    byId[key].earned += parseFloat(s.earnings || 0);
    byId[key].subs.push(s);
  });
  return Object.values(byId).sort((a, b) => b.earned - a.earned);
}

function CampaignPayCard({ campaign, badge }) {
  const [expanded, setExpanded] = useState(false);
  const isPaid = badge === "paid";

  return (
    <div className={`card p-0 overflow-hidden ${isPaid ? "border-[#FF6B00]/20" : ""}`}>
      <div className="flex items-center gap-3 p-4">
        <div className="flex-1 min-w-0">
          <div className="text-sm font-semibold text-white truncate">{campaign.campaign_name}</div>
          <div className="text-xs text-[#484f58] mt-0.5 flex items-center gap-1.5 flex-wrap">
            <span className={isPaid ? "text-[#FF6B00] font-medium" : "text-green-400 font-medium"}>
              {campaign.clips} clip{campaign.clips !== 1 ? "s" : ""}
            </span>
            {campaign.views > 0 && <><span>·</span><span>{campaign.views.toLocaleString()} views</span></>}
          </div>
        </div>

        <div className="text-right flex-shrink-0">
          {campaign.earned > 0 ? (
            <>
              <div className={`text-lg font-bold font-mono ${isPaid ? "text-[#FF6B00]" : "text-[#c9d1d9]"}`}>
                ₹{campaign.earned.toFixed(2)}
              </div>
              <div className="text-[10px] text-[#484f58]">{isPaid ? "to be paid" : "earned"}</div>
            </>
          ) : (
            <div className="text-xs text-[#484f58] text-right">
              <div className="flex items-center gap-1 text-[#e3b341]"><AlertTriangle size={10} /> Views not set</div>
              <div className="text-[10px] text-[#333] mt-0.5">admin will update</div>
            </div>
          )}
        </div>

        <button onClick={() => setExpanded((v) => !v)}
          className="flex-shrink-0 p-1.5 rounded-lg text-[#484f58] hover:text-white hover:bg-[#21262d] transition-colors">
          {expanded ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
        </button>
      </div>

      {expanded && (
        <div className="border-t border-[#21262d]">
          {campaign.subs.map((s) => {
            const views = parseInt(s.views || 0);
            const earnings = parseFloat(s.earnings || 0);
            const minV = parseInt(s.min_views || 0);
            const notEligible = minV > 0 && views < minV;
            return (
              <div key={s.id} className="flex items-center gap-3 px-4 py-2.5 border-b border-[#21262d] last:border-b-0 hover:bg-[#0d1117] transition-colors">
                <div className="flex-1 min-w-0">
                  <a href={s.video_url} target="_blank" rel="noreferrer"
                    className="text-xs font-medium text-[#c9d1d9] hover:text-[#FF6B00] transition-colors truncate block">
                    {s.title || "Untitled Clip"}
                  </a>
                  <div className="text-[10px] text-[#484f58] mt-0.5">
                    {views.toLocaleString()} views
                    {notEligible && <span className="text-[#e3b341] ml-1.5">· needs {(minV - views).toLocaleString()} more</span>}
                  </div>
                </div>
                <div className={`text-sm font-mono font-bold flex-shrink-0 ${earnings > 0 ? (isPaid ? "text-[#FF6B00]" : "text-[#c9d1d9]") : "text-[#484f58]"}`}>
                  ₹{earnings.toFixed(2)}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
