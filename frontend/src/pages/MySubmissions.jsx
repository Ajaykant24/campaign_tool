import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Eye, Film, Info, Search, Wallet, CheckCircle2, Megaphone } from "lucide-react";
import api from "../utils/api";
import { getCached, useCachedState } from "../utils/cache";
import { useAutoRefresh } from "../utils/useAutoRefresh";

const GRADIENTS = [
  "linear-gradient(135deg,#1a3a1a,#2d5a2d)",
  "linear-gradient(135deg,#3a1a00,#5a2d00)",
  "linear-gradient(135deg,#1a1a3a,#2d2d5a)",
  "linear-gradient(135deg,#3a001a,#5a002d)",
  "linear-gradient(135deg,#2a1a00,#FF6B0022)",
  "linear-gradient(135deg,#001a2a,#0044aa22)",
];

export default function MySubmissions() {
  const [submissions, setSubmissions] = useCachedState("my_submissions", []);
  const [loading, setLoading] = useState(() => getCached("my_submissions") === undefined);
  const [sort, setSort] = useState("recent");
  const [search, setSearch] = useState("");
  const navigate = useNavigate();
  const user = JSON.parse(localStorage.getItem("ct_user") || "{}");

  const fetchSubmissions = () => {
    api.get("/submissions")
      .then((res) => { setSubmissions(res.data); })
      .finally(() => setLoading(false));
  };

  useEffect(() => { fetchSubmissions(); }, []);
  // So a clip's status (and the earnings it unlocks) updates on its own once
  // an admin reviews it — no need to navigate away and back to find out.
  useAutoRefresh(fetchSubmissions);

  // Group submissions by campaign
  const campaignMap = {};
  submissions.forEach((s) => {
    if (!campaignMap[s.campaign_id]) {
      campaignMap[s.campaign_id] = {
        id: s.campaign_id,
        name: s.campaign_name,
        cpm: s.cpm,
        flat_rate: s.flat_rate,
        payment_type: s.payment_type,
        clips: [],
      };
    }
    campaignMap[s.campaign_id].clips.push(s);
  });

  let groups = Object.values(campaignMap).map((g) => {
    const approved = g.clips.filter((c) => c.status === "approved");
    const pending = g.clips.filter((c) => c.status === "pending");
    const rejected = g.clips.filter((c) => c.status === "rejected");
    const minViews = parseInt(g.clips[0]?.min_views || 0);
    // Earnings come pre-gated by min_views from the backend (0 until threshold met);
    // views always reflect real reach.
    return {
      ...g,
      minViews,
      totalEarned: approved.reduce((a, c) => a + parseFloat(c.earnings || 0), 0),
      totalViews: approved.reduce((a, c) => a + parseInt(c.views), 0),
      clipCount: g.clips.length,
      approvedCount: approved.length,
      pendingCount: pending.length,
      rejectedCount: rejected.length,
      approvalRate: g.clips.length > 0 ? Math.round((approved.length / g.clips.length) * 100) : 0,
      pendingViews: approved.filter((c) => minViews > 0 && parseInt(c.views) < minViews).length,
    };
  });

  if (sort === "views") groups.sort((a, b) => b.totalViews - a.totalViews);
  else if (sort === "earnings") groups.sort((a, b) => b.totalEarned - a.totalEarned);

  const filteredGroups = search
    ? groups.filter((g) => g.name?.toLowerCase().includes(search.toLowerCase()))
    : groups;

  // Org-wide-for-this-clipper totals across every campaign, for the summary bar.
  const allApproved = submissions.filter((s) => s.status === "approved");
  const grandTotalEarned = allApproved.reduce((a, s) => a + parseFloat(s.earnings || 0), 0);
  const grandTotalViews = allApproved.reduce((a, s) => a + parseInt(s.views || 0), 0);
  const approvalRate = submissions.length > 0 ? Math.round((allApproved.length / submissions.length) * 100) : 0;

  return (
    <div>
      {/* Summary bar */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-5">
        <div className="stat-tile">
          <div className="stat-tile-icon bg-[#FF6B00]/10"><Wallet size={14} className="text-[#FF6B00]" /></div>
          <div className="text-lg font-bold font-mono text-[var(--text-strong)]">{loading ? "—" : `₹${grandTotalEarned.toFixed(2)}`}</div>
          <div className="text-[10px] text-[var(--text-dim)] uppercase tracking-wider">Total Earned</div>
        </div>
        <div className="stat-tile">
          <div className="stat-tile-icon bg-blue-400/10"><Eye size={14} className="text-blue-400" /></div>
          <div className="text-lg font-bold font-mono text-[var(--text-strong)]">{loading ? "—" : grandTotalViews.toLocaleString()}</div>
          <div className="text-[10px] text-[var(--text-dim)] uppercase tracking-wider">Total Views</div>
        </div>
        <div className="stat-tile">
          <div className="stat-tile-icon bg-green-400/10"><CheckCircle2 size={14} className="text-green-400" /></div>
          <div className="text-lg font-bold font-mono text-[var(--text-strong)]">{loading ? "—" : `${approvalRate}%`}</div>
          <div className="text-[10px] text-[var(--text-dim)] uppercase tracking-wider">Approval Rate</div>
        </div>
        <div className="stat-tile">
          <div className="stat-tile-icon bg-purple-400/10"><Megaphone size={14} className="text-purple-400" /></div>
          <div className="text-lg font-bold font-mono text-[var(--text-strong)]">{loading ? "—" : groups.length}</div>
          <div className="text-[10px] text-[var(--text-dim)] uppercase tracking-wider">Campaigns</div>
        </div>
      </div>

      {/* Info banner */}
      <div className="info-banner mb-5">
        <Info size={14} />
        <span>Views are only counted after clips are accepted by a moderator. Stats refresh when admin reviews — changes won't appear immediately.</span>
      </div>

      {/* Search + sort */}
      <div className="flex flex-wrap items-center gap-2 mb-4">
        <div className="relative flex-1 min-w-[180px]">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-dim)]" />
          <input style={{ paddingLeft: "2rem" }} placeholder="Search campaigns by title..." value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>
        <select value={sort} onChange={(e) => setSort(e.target.value)} style={{ width: "auto" }}>
          <option value="recent">Most Recent</option>
          <option value="views">Views: High to Low</option>
          <option value="earnings">Earnings: High to Low</option>
        </select>
      </div>

      {loading ? (
        <div className="text-center py-24 text-[var(--text-dim)] text-sm animate-pulse">Loading...</div>
      ) : groups.length === 0 ? (
        <div className="text-center py-24">
          <Film size={36} className="mx-auto text-[var(--border-strong)] mb-3" />
          <p className="text-[var(--text-muted)] text-sm">No submissions yet.</p>
          <button onClick={() => navigate("/dashboard")} className="text-[#FF6B00] text-sm hover:underline mt-1">
            Browse opportunities →
          </button>
        </div>
      ) : filteredGroups.length === 0 ? (
        <div className="text-center py-24 text-[var(--text-dim)] text-sm">No campaigns match "{search}"</div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {filteredGroups.map((g, i) => (
            <CampaignSummaryCard
              key={g.id}
              group={g}
              gradient={GRADIENTS[i % GRADIENTS.length]}
              onClick={() => navigate(`/dashboard/submissions/${g.id}`)}
            />
          ))}
        </div>
      )}
    </div>
  );
}

function CampaignSummaryCard({ group: g, gradient, onClick }) {
  const rateLabel = g.payment_type === "flat" ? `₹${g.flat_rate}/video` : `₹${g.cpm}/1K views`;

  return (
    <div onClick={onClick} className="card cursor-pointer hover:border-[#FF6B00]/40 transition-all group">
      {/* Header row — small thumbnail, title + rate, same layout as Opportunities' cards */}
      <div className="flex items-start gap-3 mb-3">
        <div className="w-16 h-16 rounded-xl flex-shrink-0" style={{ background: gradient }} />
        <div className="flex-1 min-w-0">
          <div className="text-sm font-semibold text-[var(--text-strong)] leading-tight truncate group-hover:text-[#FF9900] transition-colors">
            {g.name}
          </div>
          <div className="text-[#FF6B00] text-xs font-medium mt-0.5">{rateLabel}</div>
          {g.pendingViews > 0 && (
            <div className="text-[10px] text-[#e3b341] mt-1.5 flex items-center gap-1">
              <span className="w-1.5 h-1.5 rounded-full bg-[#e3b341] inline-block" />
              {g.pendingViews} need {g.minViews.toLocaleString()} min views
            </div>
          )}
        </div>
      </div>

      {/* Stats grid — mirrors the reference's Payable Views / Paid Out / Approval Rate / Videos */}
      <div className="grid grid-cols-2 gap-3 pt-3 border-t border-[var(--border)]">
        <div>
          <div className="text-[10px] text-[var(--text-dim)] uppercase tracking-wider mb-0.5">Payable Views</div>
          <div className="text-sm font-bold font-mono text-[var(--text-strong)]">{g.totalViews.toLocaleString()}</div>
        </div>
        <div>
          <div className="text-[10px] text-[var(--text-dim)] uppercase tracking-wider mb-0.5">Paid Out</div>
          <div className="text-sm font-bold font-mono text-[#FF6B00]">₹{g.totalEarned.toFixed(2)}</div>
        </div>
        <div>
          <div className="text-[10px] text-[var(--text-dim)] uppercase tracking-wider mb-0.5">Approval Rate</div>
          <div className="text-sm font-bold font-mono text-[var(--text-strong)]">{g.approvalRate}%</div>
          <div className="text-[10px] text-[var(--text-dim)] mt-0.5">{g.approvedCount} of {g.clipCount} approved</div>
        </div>
        <div>
          <div className="text-[10px] text-[var(--text-dim)] uppercase tracking-wider mb-0.5">Clips</div>
          <div className="text-sm font-bold font-mono text-[var(--text-strong)]">{g.clipCount}</div>
          <div className="flex items-center gap-2 mt-0.5 text-[10px] text-[var(--text-dim)]">
            <span className="flex items-center gap-0.5"><span className="w-1.5 h-1.5 rounded-full bg-green-400 inline-block" />{g.approvedCount}</span>
            <span className="flex items-center gap-0.5"><span className="w-1.5 h-1.5 rounded-full bg-yellow-400 inline-block" />{g.pendingCount}</span>
            <span className="flex items-center gap-0.5"><span className="w-1.5 h-1.5 rounded-full bg-red-400 inline-block" />{g.rejectedCount}</span>
          </div>
        </div>
      </div>
    </div>
  );
}
