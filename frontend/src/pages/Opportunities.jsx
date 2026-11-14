import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Search, Radio, TrendingUp } from "lucide-react";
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
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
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
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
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
  const rateLabel = c.payment_type === "flat"
    ? `₹${c.flat_rate}/video`
    : `₹${c.cpm}/1K`;
  const dleft = daysLeft(c.created_at, c.duration_days);

  return (
    <div onClick={onClick} className={`rounded-xl overflow-hidden cursor-pointer group transition-transform hover:-translate-y-0.5 ${dim ? "opacity-60" : ""}`}
      style={{ border: "1px solid var(--border)", background: "var(--surface)" }}>
      {/* Poster — 3:4, cover image or gradient, title/rate overlaid at the bottom */}
      <div style={{ aspectRatio: "3 / 4", position: "relative" }}>
        {c.cover_image ? (
          <>
            <img src={c.cover_image} alt="" className="absolute inset-0 w-full h-full object-cover"
              onError={(e) => { e.target.style.display = "none"; }} />
            <div className="absolute inset-0" style={{ background: "linear-gradient(to top, rgba(0,0,0,0.85) 0%, rgba(0,0,0,0.15) 55%, transparent 100%)" }} />
          </>
        ) : (
          <div className="absolute inset-0" style={{ background: gradient }} />
        )}

        {/* Badges */}
        <div className="absolute top-2 left-2 right-2 flex flex-wrap gap-1">
          {c.status !== "active" && (
            <span className="text-[9px] px-1.5 py-0.5 rounded-full bg-black/50 text-white/80 capitalize">{c.status}</span>
          )}
          {c.fully_paid && (
            <span className="text-[9px] px-1.5 py-0.5 rounded-full bg-green-900/70 text-green-300">✓ Paid</span>
          )}
          {dleft !== null && (
            <span className={`text-[9px] px-1.5 py-0.5 rounded-full ${dleft <= 3 ? "bg-red-900/70 text-red-200" : "bg-black/50 text-[#FFD9B0]"}`}>
              ⏳ {deadlineLabel(dleft)}
            </span>
          )}
        </div>

        {/* Title + rate */}
        <div className="absolute bottom-0 left-0 right-0 p-2.5">
          <div className="text-white font-semibold text-xs leading-tight mb-0.5 group-hover:text-[#FF9900] transition-colors" style={{ textShadow: "0 1px 3px rgba(0,0,0,0.6)" }}>
            {c.name}
          </div>
          <div className="text-[#FFB65C] text-[11px] font-medium">{rateLabel}</div>
          {c.join_type === "approval" && (
            <div className="text-[9px] text-blue-300 mt-0.5">Apply to Join</div>
          )}
        </div>
      </div>

      {/* Compact details footer */}
      <div className="grid grid-cols-2 gap-x-2 gap-y-1.5 px-2.5 py-2">
        <div>
          <div className="text-[8px] text-[var(--text-dim)] uppercase tracking-wider">Views</div>
          <div className="text-xs font-bold font-mono text-[var(--text-strong)]">{(c.total_views || 0).toLocaleString()}</div>
        </div>
        <div>
          <div className="text-[8px] text-[var(--text-dim)] uppercase tracking-wider">Paid</div>
          <div className="text-xs font-bold font-mono text-[var(--text-strong)]">₹{totalPaid.toFixed(0)}</div>
        </div>
        <div>
          <div className="text-[8px] text-[var(--text-dim)] uppercase tracking-wider">Clippers</div>
          <div className="text-xs font-bold font-mono text-[var(--text-strong)]">{c.total_clippers || 0}</div>
        </div>
        <div>
          <div className="text-[8px] text-[var(--text-dim)] uppercase tracking-wider">Max</div>
          <div className="text-xs font-bold font-mono text-[var(--text-strong)]">{parseFloat(c.max_payout || 0) > 0 ? `₹${parseFloat(c.max_payout).toLocaleString()}` : "—"}</div>
        </div>
      </div>
    </div>
  );
}
