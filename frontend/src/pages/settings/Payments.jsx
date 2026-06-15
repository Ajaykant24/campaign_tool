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

  // All approved clips grouped by campaign — auto-updates when admin approves
  const approvedByCampaign = groupByCampaign(
    submissions.filter((s) => s.status === "approved")
  );

  const totalEarned = approvedByCampaign.reduce((a, c) => a + c.earned, 0);
  const totalMarkedForPayment = approvedByCampaign.reduce(
    (a, c) => a + c.subs.filter((s) => s.payment_status === "paid").reduce((x, s) => x + parseFloat(s.earnings || 0), 0), 0
  );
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
          {/* ── EARNINGS FROM APPROVED CLIPS — auto-updates on every approval ── */}
          <div className="mb-6">
            <div className="flex items-center justify-between mb-3">
              <div>
                <h2 className="text-sm font-bold text-white">Earnings from Approved Clips</h2>
                <p className="text-xs text-[#484f58] mt-0.5">Updates automatically when your clips are approved</p>
              </div>
              {totalEarned > 0 && (
                <div className="text-right">
                  <div className="text-lg font-bold font-mono text-[#FF6B00]">₹{totalEarned.toFixed(2)}</div>
                  {totalMarkedForPayment > 0 && (
                    <div className="text-[10px] text-green-400 flex items-center justify-end gap-0.5">
                      <Wallet size={9} /> ₹{totalMarkedForPayment.toFixed(2)} marked for pay
                    </div>
                  )}
                </div>
              )}
            </div>

            {approvedByCampaign.length === 0 ? (
              <div className="card text-center py-10">
                <Film size={28} className="mx-auto text-[#30363d] mb-3" />
                <p className="text-[#484f58] text-sm">No approved clips yet</p>
                <p className="text-[#333] text-xs mt-1">Submit clips and get them approved to see your earnings here</p>
              </div>
            ) : (
              <div className="space-y-3">
                {approvedByCampaign.map((c) => (
                  <CampaignEarningCard key={c.campaign_id} campaign={c} />
                ))}
              </div>
            )}
          </div>

          {/* ── PAYMENT HISTORY (admin-confirmed actual payouts) ── */}
          {(records.length > 0 || totalCompleted > 0) && (
            <div className="card">
              <h2 className="text-sm font-semibold text-white mb-1">Payment History</h2>
              <p className="text-xs text-[#484f58] mb-4">Actual payments confirmed by your admin</p>

              {records.filter((r) => r.status !== "completed").length > 0 || records.filter((r) => r.status === "completed").length > 0 ? (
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
              ) : null}

              {records.length === 0 ? (
                <div className="text-center py-8">
                  <div className="text-[#484f58] text-sm">No payment records yet</div>
                  <div className="text-[#333] text-xs mt-1">Your admin will add records when they send payment</div>
                </div>
              ) : (
                <div className="space-y-3">
                  {records.map((r) => (
                    <div key={r.id} className={`rounded-xl border p-4 ${
                      r.status === "completed" ? "bg-green-400/5 border-green-400/20" : "bg-[#0d1117] border-[#21262d]"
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
          )}
        </>
      )}
    </div>
  );
}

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

function CampaignEarningCard({ campaign }) {
  const [expanded, setExpanded] = useState(false);
  const hasViews = campaign.views > 0;
  const hasEarnings = campaign.earned > 0;
  const minViews = campaign.min_views;
  const paidCount = campaign.subs.filter((s) => s.payment_status === "paid").length;

  return (
    <div className="card p-0 overflow-hidden">
      <div className="flex items-center gap-3 p-4">
        <div className="flex-1 min-w-0">
          <div className="text-sm font-semibold text-white truncate">{campaign.campaign_name}</div>
          <div className="text-xs text-[#484f58] mt-0.5 flex items-center gap-1.5 flex-wrap">
            <span className="text-green-400 font-medium">{campaign.clips} clip{campaign.clips !== 1 ? "s" : ""} approved</span>
            {paidCount > 0 && (
              <span className="text-[#FF6B00] font-medium flex items-center gap-0.5">
                <Wallet size={9} /> {paidCount} marked for pay
              </span>
            )}
            {hasViews && <><span>·</span><span>{campaign.views.toLocaleString()} views</span></>}
          </div>
        </div>

        <div className="text-right flex-shrink-0">
          {hasEarnings ? (
            <>
              <div className="text-lg font-bold font-mono text-[#FF6B00]">₹{campaign.earned.toFixed(2)}</div>
              <div className="text-[10px] text-[#484f58]">earned</div>
            </>
          ) : !hasViews ? (
            <div className="text-xs text-[#484f58] text-right">
              <div className="flex items-center gap-1 text-[#e3b341]"><AlertTriangle size={10} /> Views not set</div>
              <div className="text-[10px] text-[#333] mt-0.5">admin will update</div>
            </div>
          ) : (
            <div className="text-xs text-[#484f58]">
              <div className="flex items-center gap-1 text-[#e3b341]"><AlertTriangle size={10} /> Min views not met</div>
              <div className="text-[10px] text-[#333] mt-0.5">{minViews.toLocaleString()} required</div>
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
            const isPaid = s.payment_status === "paid";
            return (
              <div key={s.id} className="flex items-center gap-3 px-4 py-2.5 border-b border-[#21262d] last:border-b-0 hover:bg-[#0d1117] transition-colors">
                <div className="flex-1 min-w-0">
                  <a href={s.video_url} target="_blank" rel="noreferrer"
                    className="text-xs font-medium text-[#c9d1d9] hover:text-[#FF6B00] transition-colors truncate block">
                    {s.title || "Untitled Clip"}
                  </a>
                  <div className="text-[10px] text-[#484f58] mt-0.5 flex items-center gap-1.5">
                    <span>{views.toLocaleString()} views</span>
                    {notEligible && <span className="text-[#e3b341]">· needs {(minV - views).toLocaleString()} more</span>}
                    {isPaid && <span className="text-green-400 flex items-center gap-0.5"><CheckCircle size={8} /> marked for payment</span>}
                  </div>
                </div>
                <div className={`text-sm font-mono font-bold flex-shrink-0 ${isPaid ? "text-[#FF6B00]" : earnings > 0 ? "text-[#c9d1d9]" : "text-[#484f58]"}`}>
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
