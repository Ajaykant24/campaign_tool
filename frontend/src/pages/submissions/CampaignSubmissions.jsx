import { useEffect, useState } from "react";
import { useParams, useNavigate, Link } from "react-router-dom";
import { ArrowLeft, CheckCircle, Clock, XCircle, ExternalLink, Eye, AlertTriangle, Trophy, Wallet } from "lucide-react";
import api from "../../utils/api";
import { useAutoRefresh } from "../../utils/useAutoRefresh";
import { formatDateTime } from "../../utils/format";

const STATUS_TABS = ["All", "Pending", "Accepted", "Rejected"];

export default function CampaignSubmissions() {
  const { campaignId } = useParams();
  const navigate = useNavigate();
  const me = JSON.parse(localStorage.getItem("ct_user") || "{}");

  const [submissions, setSubmissions] = useState([]);
  const [campaign, setCampaign] = useState(null);
  const [leaderboard, setLeaderboard] = useState([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState("All");
  const [sort, setSort] = useState("recent");

  const fetchAll = (showSpinner) => {
    if (showSpinner) setLoading(true);
    return Promise.all([
      api.get(`/campaigns/${campaignId}`),
      api.get(`/campaigns/${campaignId}/submissions`),
      api.get(`/campaigns/${campaignId}/leaderboard`).catch(() => ({ data: [] })),
    ])
      .then(([campRes, subRes, lbRes]) => {
        if (!campRes.data) { navigate("/dashboard/submissions"); return; }
        setCampaign(campRes.data);
        setSubmissions(subRes.data);
        setLeaderboard(lbRes.data || []);
      })
      .catch(() => navigate("/dashboard/submissions"))
      .finally(() => setLoading(false));
  };

  useEffect(() => { fetchAll(true); }, [campaignId]);
  // A clip's status/earnings here change the instant an admin reviews it
  // elsewhere — refresh in the background so this view catches up without
  // needing a manual reload.
  useAutoRefresh(() => fetchAll(false));

  if (loading) return <div className="flex items-center justify-center py-32 text-[var(--text-dim)] text-sm animate-pulse">Loading...</div>;
  if (!campaign) return null;

  const approved = submissions.filter((s) => s.status === "approved");
  const totalViews = approved.reduce((a, s) => a + parseInt(s.views || 0), 0);
  const totalEarned = approved.reduce((a, s) => a + parseFloat(s.earnings || 0), 0);
  const maxPayout = parseFloat(campaign.max_payout || 0);
  const minViews = parseInt(campaign.min_views || 0);

  // Earning rank across all clippers in this campaign (1 = top earner).
  const rankedByEarning = [...leaderboard].sort(
    (a, b) => parseFloat(b.total_earned || 0) - parseFloat(a.total_earned || 0)
  );
  const myRankIdx = rankedByEarning.findIndex((r) => String(r.clipper_id) === String(me.id));
  const myRank = myRankIdx >= 0 ? myRankIdx + 1 : null;
  const totalClippers = rankedByEarning.length;

  const earnedProgress = maxPayout > 0 ? Math.min((totalEarned / maxPayout) * 100, 100) : Math.min(totalEarned > 0 ? 40 : 0, 100);
  const viewsProgress = minViews > 0
    ? Math.min((totalViews / (minViews * Math.max(approved.length, 1))) * 100, 100)
    : totalViews > 0 ? 60 : 0;

  const rateLabel = campaign.payment_type === "flat"
    ? `₹${campaign.flat_rate}/video`
    : `₹${campaign.cpm}/1K views`;

  let filtered = filter === "All"
    ? submissions
    : submissions.filter((s) => s.status === filter.toLowerCase().replace("accepted", "approved"));

  if (sort === "views_desc") filtered = [...filtered].sort((a, b) => parseInt(b.views) - parseInt(a.views));
  else if (sort === "earnings_desc") filtered = [...filtered].sort((a, b) => parseFloat(b.earnings || 0) - parseFloat(a.earnings || 0));

  return (
    <div>
      {/* Back link */}
      <Link to="/dashboard/submissions" className="inline-flex items-center gap-1.5 text-sm text-[var(--text-muted)] hover:text-[var(--text-strong)] mb-5 transition-colors">
        <ArrowLeft size={15} /> Back to Submissions
      </Link>

      {/* Campaign header */}
      <div className="flex items-start justify-between gap-3 mb-1">
        <h1 className="text-2xl font-bold text-[var(--text-strong)]">{campaign.name}</h1>
        {myRank && (
          <span className="flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold bg-[#FF6B00]/10 text-[#FF6B00] border border-[#FF6B00]/20 flex-shrink-0 whitespace-nowrap"
            title="Your earning rank in this campaign">
            <Trophy size={12} /> Rank #{myRank} of {totalClippers}
          </span>
        )}
      </div>
      <p className="text-sm text-[var(--text-muted)] mb-5">
        {campaign.description
          ? campaign.description
          : `Earn ${rateLabel} on this campaign.`}
      </p>

      {/* Stat cards — 2×2 grid */}
      <div className="grid grid-cols-2 gap-3 mb-6">
        {/* Earned */}
        <div className="card">
          <div className="text-[10px] text-[var(--text-dim)] uppercase tracking-wider mb-2">Earned</div>
          <div className="text-2xl font-bold text-[var(--text-strong)] font-mono mb-2">₹{totalEarned.toFixed(2)}</div>
          <div className="h-1.5 rounded-full overflow-hidden mb-1.5" style={{ background: "var(--border)" }}>
            <div className="h-full rounded-full transition-all" style={{ width: `${Math.max(earnedProgress, totalEarned > 0 ? 3 : 0)}%`, background: "linear-gradient(90deg,#FF6B00,#FF9900)" }} />
          </div>
          {maxPayout > 0 && <div className="text-[10px] text-[var(--text-dim)]">of ₹{maxPayout.toLocaleString()} max</div>}
        </div>

        {/* Views */}
        <div className="card">
          <div className="text-[10px] text-[var(--text-dim)] uppercase tracking-wider mb-2">Views</div>
          <div className="text-2xl font-bold text-[var(--text-strong)] font-mono mb-2">{totalViews.toLocaleString()}</div>
          <div className="h-1.5 rounded-full overflow-hidden mb-1.5" style={{ background: "var(--border)" }}>
            <div className="h-full rounded-full transition-all" style={{ width: `${Math.max(viewsProgress, totalViews > 0 ? 3 : 0)}%`, background: "linear-gradient(90deg,#3fb950,#2ea043)" }} />
          </div>
          {minViews > 0
            ? <div className="text-[10px] text-[var(--text-dim)]">{minViews.toLocaleString()} min per clip</div>
            : <div className="text-[10px] text-[var(--text-dim)]">across {approved.length} accepted clip{approved.length !== 1 ? "s" : ""}</div>
          }
        </div>

        {/* Rate */}
        <div className="card">
          <div className="text-[10px] text-[var(--text-dim)] uppercase tracking-wider mb-2">
            {campaign.payment_type === "flat" ? "Per Video" : "Per 1,000 Views"}
          </div>
          <div className="text-2xl font-bold text-[var(--text-strong)] font-mono">
            {campaign.payment_type === "flat" ? `₹${campaign.flat_rate}` : `₹${campaign.cpm}`}
          </div>
        </div>

        {/* Clips */}
        <div className="card">
          <div className="text-[10px] text-[var(--text-dim)] uppercase tracking-wider mb-2">Clips</div>
          <div className="text-2xl font-bold text-[var(--text-strong)] font-mono">{submissions.length}</div>
          {submissions.length > 0 && (
            <div className="text-[10px] text-[var(--text-dim)] mt-1">
              {approved.length} accepted · {submissions.filter((s) => s.status === "pending").length} pending
            </div>
          )}
        </div>
      </div>

      {/* Clips list */}
      <div className="card p-0 overflow-hidden">
        <div className="flex items-center justify-between px-4 py-3 border-b border-[var(--border)]">
          <span className="text-sm font-semibold text-[var(--text-strong)]">Submitted Clips</span>
          <select value={sort} onChange={(e) => setSort(e.target.value)} style={{ width: "auto" }}>
            <option value="recent">Most Recent</option>
            <option value="views_desc">Views: High to Low</option>
            <option value="earnings_desc">Earnings: High to Low</option>
          </select>
        </div>

        <div className="flex gap-1 px-3 py-2 border-b border-[var(--border)]">
          {STATUS_TABS.map((t) => (
            <button key={t} onClick={() => setFilter(t)} className={`tab-pill ${filter === t ? "active" : ""}`}>{t}</button>
          ))}
        </div>

        {filtered.length === 0 ? (
          <div className="py-10 text-center text-[var(--text-dim)] text-sm">No clips with this status.</div>
        ) : (
          filtered.map((sub) => <ClipRow key={sub.id} sub={sub} minViews={minViews} />)
        )}
      </div>
    </div>
  );
}

function ClipRow({ sub, minViews }) {
  const statusIcon = {
    approved: <CheckCircle size={16} className="text-green-400 flex-shrink-0" />,
    pending: <Clock size={16} className="text-yellow-400 flex-shrink-0" />,
    rejected: <XCircle size={16} className="text-red-400 flex-shrink-0" />,
  };

  const platform = sub.video_url?.includes("instagram") ? "Instagram"
    : sub.video_url?.includes("tiktok") ? "TikTok"
    : sub.title || "Video";

  const views = parseInt(sub.views || 0);
  const earnings = parseFloat(sub.earnings || 0);
  const needsMore = minViews > 0 && views < minViews;
  const isPayable = sub.status === "approved" && !needsMore && earnings > 0;
  const isPaid = sub.payment_status === "paid";

  return (
    <div className="clip-row">
      {statusIcon[sub.status]}
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-2 flex-wrap">
          {sub.clipper_seq && (
            <span className="text-[10px] font-mono font-bold text-[var(--text-dim)] flex-shrink-0">#{sub.clipper_seq}</span>
          )}
          <a href={sub.video_url} target="_blank" rel="noreferrer"
            className="text-sm text-[var(--text)] hover:text-[#FF6B00] transition-colors inline-flex items-center gap-1">
            {platform} <ExternalLink size={11} className="text-[var(--text-dim)]" />
          </a>
          <span className={`text-[10px] px-1.5 py-0.5 rounded-full font-medium ${
            sub.status === "approved" ? "bg-green-400/10 text-green-400"
            : sub.status === "rejected" ? "bg-red-400/10 text-red-400"
            : "bg-yellow-400/10 text-yellow-400"
          }`}>
            {sub.status === "approved" ? "Approved" : sub.status === "rejected" ? "Rejected" : "Pending"}
          </span>
        </div>
        {needsMore && (
          <div className="text-[10px] text-[#e3b341] flex items-center gap-0.5 mt-0.5">
            <AlertTriangle size={9} /> Need {(minViews - views).toLocaleString()} more views
          </div>
        )}
        {sub.submitted_at && (
          <div className="text-[10px] text-[var(--text-dim)] flex items-center gap-1 mt-0.5">
            <Clock size={9} /> {formatDateTime(sub.submitted_at)}
          </div>
        )}
      </div>

      <div className="flex items-center gap-3 flex-shrink-0">
        <div className="text-right">
          <div className="text-xs text-[var(--text-muted)] flex items-center gap-1 justify-end">
            <Eye size={11} /> {views.toLocaleString()}
          </div>
          {needsMore && <div className="text-[10px] text-[var(--text-dim)]">of {minViews.toLocaleString()}</div>}
        </div>
        <div className="text-sm font-bold font-mono w-24 text-right">
          {sub.status === "approved" && !needsMore
            ? <span className="text-[#FF6B00]">₹{earnings.toFixed(2)}</span>
            : needsMore
              ? <span className="text-[10px] text-[var(--text-dim)] font-normal">min views</span>
              : <span className="text-[var(--text-dim)]">—</span>
          }
          {isPayable && (
            isPaid ? (
              <div className="text-[10px] text-green-400 font-normal font-sans flex items-center gap-0.5 justify-end mt-0.5">
                <CheckCircle size={9} /> Paid
              </div>
            ) : (
              <div className="text-[10px] text-[var(--text-muted)] font-normal font-sans flex items-center gap-0.5 justify-end mt-0.5">
                <Wallet size={9} /> Awaiting payout
              </div>
            )
          )}
        </div>
      </div>
    </div>
  );
}
