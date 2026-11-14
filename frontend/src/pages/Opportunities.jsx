import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Search, Eye, Radio, TrendingUp } from "lucide-react";
import api from "../utils/api";
import { getCached, useCachedState } from "../utils/cache";
import { useAutoRefresh } from "../utils/useAutoRefresh";
import { daysLeft, deadlineLabel } from "../utils/format";

const GRADIENTS = [
  "linear-gradient(160deg,#1a3a1a,#2d5a2d)",
  "linear-gradient(160deg,#3a1a00,#5a2d00)",
  "linear-gradient(160deg,#1a1a3a,#2d2d5a)",
  "linear-gradient(160deg,#3a001a,#5a002d)",
  "linear-gradient(160deg,#1a2a1a,#FF6B0022)",
  "linear-gradient(160deg,#2a1a00,#FF6B0033)",
  "linear-gradient(160deg,#001a2a,#0044aa22)",
  "linear-gradient(160deg,#1a001a,#aa004422)",
];

export default function Opportunities() {
  const [campaigns, setCampaigns] = useCachedState("campaigns", []);
  const [loading, setLoading] = useState(() => getCached("campaigns") === undefined);
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("All");
  const navigate = useNavigate();

  // Active campaigns (the "Active" section below) load first and alone —
  // that's what a clipper opens this page to see. Completed/closed ones are
  // the entire campaign history, aggregated across every submission ever
  // made to them, so they're fetched separately and merged in once ready
  // instead of making the first paint wait on them.
  //
  // Cover images are base64 (up to ~200KB each) and only need to be
  // transferred once per browser session — they never change out from under
  // a mounted tab. Every refresh after the first (the 3-min backstop timer,
  // and every tab focus/visibility change) asks the server to skip them
  // (?images=0) and keeps whatever image it already has for that campaign
  // id, instead of re-downloading every cover image on every tick.
  const fetchCampaigns = (full = campaigns.length === 0) => {
    const q = full ? "" : "&images=0";
    const keepImage = (fresh, prev) => full ? fresh : { ...fresh, cover_image: prev?.cover_image || "" };
    api.get(`/campaigns?status=active${q}`)
      .then((res) => {
        setCampaigns((prev) => {
          const prevById = new Map(prev.map((c) => [c.id, c]));
          return [...res.data.map((c) => keepImage(c, prevById.get(c.id))), ...prev.filter((c) => c.status !== "active")];
        });
      })
      .finally(() => setLoading(false));
    api.get(`/campaigns?status=inactive${q}`).then((res) => {
      setCampaigns((prev) => {
        const prevById = new Map(prev.map((c) => [c.id, c]));
        return [...prev.filter((c) => c.status === "active"), ...res.data.map((c) => keepImage(c, prevById.get(c.id)))];
      });
    }).catch(() => {});
  };

  useEffect(() => { fetchCampaigns(true); }, []);
  useAutoRefresh(() => fetchCampaigns());

  const active = campaigns.filter((c) => c.status === "active");
  const completed = campaigns.filter((c) => c.status !== "active");

  const filterList = (list) => {
    if (!search) return list;
    return list.filter((c) => c.name.toLowerCase().includes(search.toLowerCase()));
  };

  const showActive = filter !== "Completed";
  const showCompleted = filter !== "Active";

  return (
    <div>
      {/* Search bar */}
      <div className="relative mb-4">
        <Search size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[var(--text-dim)]" />
        <input
          placeholder="Search opportunities..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          style={{ paddingLeft: "2.25rem" }}
        />
      </div>

      {/* Stat summary */}
      <div className="grid grid-cols-2 gap-3 mb-5">
        <div className="stat-tile">
          <div className="stat-tile-icon bg-green-400/10"><Radio size={14} className="text-green-400" /></div>
          <div className="text-lg font-bold font-mono text-[var(--text-strong)]">{loading ? "—" : active.length}</div>
          <div className="text-[10px] text-[var(--text-dim)] uppercase tracking-wider">Active Campaigns</div>
        </div>
        <div className="stat-tile">
          <div className="stat-tile-icon bg-[#FF6B00]/10"><TrendingUp size={14} className="text-[#FF6B00]" /></div>
          <div className="text-lg font-bold font-mono text-[var(--text-strong)]">
            {loading ? "—" : (() => {
              const rates = active.filter((c) => c.payment_type !== "flat").map((c) => parseFloat(c.cpm || 0));
              return rates.length ? `₹${Math.max(...rates)}/1K` : "—";
            })()}
          </div>
          <div className="text-[10px] text-[var(--text-dim)] uppercase tracking-wider">Top CPM</div>
        </div>
      </div>

      {/* Filter tabs */}
      <div className="grid grid-cols-3 sm:flex sm:w-fit gap-1 p-1 mb-6 bg-[var(--surface)] border border-[var(--border)] rounded-xl">
        {["All", "Active", "Completed"].map((t) => (
          <button key={t} onClick={() => setFilter(t)}
            className={`px-3.5 py-2 rounded-lg text-sm font-medium transition-all ${
              filter === t ? "bg-[#FF6B00] text-white" : "text-[var(--text-muted)] hover:text-[var(--text-strong)]"
            }`}>
            {t}
          </button>
        ))}
      </div>

      {loading ? (
        <div className="text-center py-24 text-[var(--text-dim)] text-sm animate-pulse">Loading campaigns...</div>
      ) : (
        <>
          {showActive && filterList(active).length > 0 && (
            <section className="mb-8">
              <h2 className="text-sm font-semibold text-[var(--text-strong)] mb-3">Active Campaigns</h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                {filterList(active).map((c, i) => (
                  <CampaignCard key={c.id} campaign={c} gradient={GRADIENTS[i % GRADIENTS.length]}
                    onClick={() => navigate(`/dashboard/campaign/${c.id}`)} />
                ))}
              </div>
            </section>
          )}

          {showCompleted && filterList(completed).length > 0 && (
            <section>
              <h2 className="text-sm font-semibold text-[var(--text-strong)] mb-3">Completed Campaigns</h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                {filterList(completed).map((c, i) => (
                  <CampaignCard key={c.id} campaign={c} gradient={GRADIENTS[(i + 4) % GRADIENTS.length]}
                    onClick={() => navigate(`/dashboard/campaign/${c.id}`)} dim />
                ))}
              </div>
            </section>
          )}

          {filterList(active).length === 0 && filterList(completed).length === 0 && (
            <div className="text-center py-24 text-[var(--text-dim)] text-sm">No campaigns found.</div>
          )}
        </>
      )}
    </div>
  );
}

function CampaignCard({ campaign: c, gradient, onClick, dim }) {
  const totalPaid = parseFloat(c.total_earned || 0);
  const maxPayout = parseFloat(c.max_payout || 0);
  const progress = maxPayout > 0 ? Math.min((totalPaid / maxPayout) * 100, 100) : 8;

  const rateLabel = c.payment_type === "flat"
    ? `₹${c.flat_rate}/video`
    : `₹${c.cpm}/1K views`;
  const dleft = daysLeft(c.created_at, c.duration_days);

  return (
    <div
      onClick={onClick}
      className="rounded-xl cursor-pointer overflow-hidden group transition-transform hover:-translate-y-0.5"
      style={{
        border: "1px solid rgba(255,107,0,0.15)",
        opacity: dim ? 0.6 : 1,
        aspectRatio: "3 / 4",
        display: "flex",
        flexDirection: "column",
        justifyContent: "flex-end",
        position: "relative",
      }}
    >
      {/* Background: cover image or gradient */}
      {c.cover_image ? (
        <>
          <img
            src={c.cover_image}
            alt=""
            className="absolute inset-0 w-full h-full object-cover"
            onError={(e) => { e.target.style.display = "none"; }}
          />
          {/* Dark overlay so text is readable */}
          <div className="absolute inset-0" style={{ background: "linear-gradient(to top, rgba(0,0,0,0.88) 0%, rgba(0,0,0,0.3) 50%, rgba(0,0,0,0.15) 100%)" }} />
        </>
      ) : (
        <div className="absolute inset-0" style={{ background: gradient }} />
      )}

      {/* Platform icons top-right */}
      <div className="absolute top-3 right-3 flex gap-1">
        <PlatformDot color="#ff0050" />
        <PlatformDot color="#E1306C" />
        <PlatformDot color="#FF0000" />
      </div>

      {/* Status / access badge */}
      <div className="absolute top-3 left-3 flex flex-col gap-1">
        {c.status !== "active" && (
          <div className="text-[10px] bg-[var(--border)] text-[var(--text-muted)] px-2 py-0.5 rounded-full border border-[var(--border-strong)]">
            {c.status}
          </div>
        )}
        {c.join_type === "approval" && (
          <div className="text-[10px] bg-blue-900/60 text-blue-300 px-2 py-0.5 rounded-full border border-blue-700/40">
            Apply to Join
          </div>
        )}
        {dleft !== null && (
          <div className={`text-[10px] px-2 py-0.5 rounded-full border ${dleft <= 3 ? "bg-red-900/70 text-red-200 border-red-700/50" : "bg-black/50 text-[#FFD9B0] border-[#FF6B00]/40"}`}>
            ⏳ {deadlineLabel(dleft)}
          </div>
        )}
        {c.fully_paid && (
          <div className="text-[10px] bg-green-900/60 text-green-300 px-2 py-0.5 rounded-full border border-green-700/40">
            ✓ Paid
          </div>
        )}
      </div>

      {/* Bottom content — this card's background is always a dark gradient/image
          regardless of the app's light/dark theme, so its text stays fixed
          white/light rather than following the theme text tokens (which flip to
          dark navy in light mode and were unreadable here). */}
      <div className="relative z-10 p-3.5">
        <div className="text-white font-semibold text-sm leading-tight mb-1 group-hover:text-[#FF9900] transition-colors" style={{ textShadow: "0 1px 3px rgba(0,0,0,0.5)" }}>
          {c.name}
        </div>
        <div className="text-[#FFB65C] text-xs font-medium mb-2.5">
          {rateLabel}
        </div>

        {/* Progress bar */}
        <div className="h-1.5 rounded-full overflow-hidden mb-1.5" style={{ background: "rgba(255,255,255,0.15)" }}>
          <div className="h-full rounded-full" style={{ width: `${progress}%`, background: "linear-gradient(90deg,#FF6B00,#FF9900)" }} />
        </div>

        <div className="flex items-center justify-between text-[10px] text-white/70">
          <span className="flex items-center gap-1">
            <Eye size={10} />
            {(c.total_views || 0).toLocaleString()} views
          </span>
          <span>₹{totalPaid.toFixed(0)} paid</span>
        </div>
      </div>
    </div>
  );
}

function PlatformDot({ color }) {
  return (
    <div className="w-4 h-4 rounded-full" style={{ background: color, opacity: 0.85 }} />
  );
}
