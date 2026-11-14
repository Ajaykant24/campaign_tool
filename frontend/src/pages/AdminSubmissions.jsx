import { useEffect, useState, useRef } from "react";
import { Search, Eye, CheckCircle, XCircle, Clock, RefreshCw, Pencil, Upload,
  SkipForward, RotateCcw, ExternalLink, AlertTriangle, CheckSquare, Square, Plus } from "lucide-react";
import { useSearchParams } from "react-router-dom";
import api from "../utils/api";
import { getCached, useCachedState } from "../utils/cache";
import { useAutoRefresh } from "../utils/useAutoRefresh";
import { formatDateTime } from "../utils/format";
import { looksLikeUrl, normalizeVideoUrl } from "../utils/videoUrl";
import VideoModal from "../components/VideoModal";

const STATUS_TABS = ["all", "pending", "approved", "rejected", "queue"];

export default function AdminSubmissions() {
  const [searchParams, setSearchParams] = useSearchParams();
  const [submissions, setSubmissions] = useCachedState("admin_submissions", []);
  const [filtered, setFiltered] = useState([]);
  const [loading, setLoading] = useState(() => getCached("admin_submissions") === undefined);
  const [activeTab, setActiveTab] = useState("all");
  const [sort, setSort] = useState("submitted_at");
  const [search, setSearch] = useState("");
  const [campaignFilter, setCampaignFilter] = useState(searchParams.get("campaign") || "all");
  const [clipperFilter, setClipperFilter] = useState("all");
  const [selected, setSelected] = useState(null);
  // The clip the admin last tapped the "open video" link for (to go check it on
  // Instagram/etc) — kept highlighted (bold border) so they can find it again
  // after scrolling back. Persisted so it survives a reload. It's NOT set by
  // opening the review sheet — only by the link tap, since that's the actual
  // "which one was I checking" action. It clears itself automatically once that
  // clip is approved/rejected, since at that point there's nothing left to
  // come back to.
  const [lastOpenedId, setLastOpenedId] = useState(() => {
    const v = localStorage.getItem("ct_last_reviewed");
    return v ? Number(v) : null;
  });
  const markOpened = (id) => {
    setLastOpenedId(id);
    try { localStorage.setItem("ct_last_reviewed", String(id)); } catch (_) {}
  };
  const clearOpened = (id) => {
    setLastOpenedId((prev) => {
      if (prev !== id) return prev;
      try { localStorage.removeItem("ct_last_reviewed"); } catch (_) {}
      return null;
    });
  };
  const [syncing, setSyncing] = useState(false);
  const [syncResult, setSyncResult] = useState(null);
  const [skippingAll, setSkippingAll] = useState(false);

  // Admin-add: manually create a submission on behalf of any clipper, for any
  // campaign — e.g. backfilling a clip sent outside the app. Needs the full
  // campaign/clipper rosters, not just the ones already appearing in loaded
  // submissions (uniqueCampaigns/uniqueClippers below only cover those).
  const [showAddForm, setShowAddForm] = useState(false);
  const [allCampaigns, setAllCampaigns] = useState([]);
  const [allClippers, setAllClippers] = useState([]);
  const [addForm, setAddForm] = useState({ campaign_id: "", clipper_id: "", video_url: "", title: "", views: "", status: "pending" });
  const [addSaving, setAddSaving] = useState(false);
  const [addError, setAddError] = useState("");

  useEffect(() => {
    // Lightweight {id, name, status} list — the Add Submission picker only
    // needs names, not the full stats aggregate GET /campaigns runs.
    api.get("/campaigns/list").then((res) => setAllCampaigns(res.data)).catch(() => {});
    api.get("/users").then((res) => setAllClippers(res.data.filter((u) => u.role === "clipper" && u.approved))).catch(() => {});
  }, []);

  const handleAddSubmission = async () => {
    if (!addForm.campaign_id || !addForm.clipper_id || !addForm.video_url.trim()) {
      setAddError("Campaign, clipper, and video URL are required");
      return;
    }
    setAddSaving(true);
    setAddError("");
    try {
      await api.post("/submissions/admin-add", {
        campaign_id: addForm.campaign_id,
        clipper_id: addForm.clipper_id,
        video_url: addForm.video_url.trim(),
        title: addForm.title.trim(),
        views: addForm.views,
        status: addForm.status,
      });
      setShowAddForm(false);
      setAddForm({ campaign_id: "", clipper_id: "", video_url: "", title: "", views: "", status: "pending" });
      fetchSubmissions();
    } catch (err) {
      setAddError(err.response?.data?.error || "Failed to add submission");
    } finally {
      setAddSaving(false);
    }
  };

  // Bulk view-set
  const [selectedIds, setSelectedIds] = useState(new Set());
  const [bulkViews, setBulkViews] = useState("");
  const [bulkSaving, setBulkSaving] = useState(false);

  // Clips mid-way through leaving the current tab — e.g. approving a clip
  // while viewing "pending" means it no longer matches that tab's filter.
  // Without this, the row would vanish (and everything below it jump up)
  // the instant the status changed, which read as a glitch. Instead it stays
  // in place, fading out, for a moment after the action — see onReviewed/
  // onExtStatusUpdated below and the fading-aware filters further down.
  const [fadingIds, setFadingIds] = useState(new Set());
  const fadeOutThenDrop = (id) => {
    setFadingIds((prev) => new Set(prev).add(id));
    setTimeout(() => {
      setFadingIds((prev) => { const next = new Set(prev); next.delete(id); return next; });
    }, 650);
  };

  const fetchSubmissions = () => {
    // Only show the spinner if we have nothing cached to display meanwhile.
    if (getCached("admin_submissions") === undefined) setLoading(true);
    api.get(`/submissions?sort=${sort === "views" ? "views_desc" : ""}`)
      .then((res) => { setSubmissions(res.data); })
      .finally(() => setLoading(false));
  };

  useEffect(() => { fetchSubmissions(); }, [sort]);

  // Keeps this screen fresh without a manual reload: refetches on an
  // interval, and whenever the tab regains focus — so a clip another admin
  // (or a clipper's new submission) changes while this tab is in the
  // background shows up as soon as you come back to it, not just on the
  // next full navigation.
  //
  // Longer interval than the app default (10 min, not 3) — this is the
  // single heaviest poll in the app: it has no pagination by design (the
  // campaign-overview counts, status-tab counts, and the "find this link
  // anywhere" search all depend on having every submission the org has ever
  // had), so every tick re-downloads the full history. The admin's OWN
  // actions (approve/reject/views/rate edits) already trigger their own
  // immediate refetch regardless of this interval — this timer only exists
  // to catch a CHANGE SOMEONE ELSE MADE while this tab sat in the
  // background, which doesn't need to happen every 3 minutes to still feel
  // responsive.
  useAutoRefresh(fetchSubmissions, { intervalMs: 600000 });

  const uniqueCampaigns = [...new Set([
    ...submissions.map((s) => s.campaign_name),
    ...(campaignFilter !== "all" ? [campaignFilter] : []), // keep the linked-to campaign selectable even with 0 subs
  ])].filter(Boolean).sort();
  const uniqueClippers = [...new Map(
    submissions.map((s) => [String(s.clipper_id), s.clipper_name])
  ).entries()].sort((a, b) => a[1].localeCompare(b[1]));

  const linkSearchActive = activeTab !== "queue" && looksLikeUrl(search);

  useEffect(() => {
    let list = [...submissions];
    if (activeTab === "queue") {
      list = list.filter((s) => (s.status === "approved" && s.ext_status === "not_submitted") || fadingIds.has(s.id));
      list.sort((a, b) => (a.campaign_name || "").localeCompare(b.campaign_name || ""));
    } else if (search && looksLikeUrl(search)) {
      // A pasted link finds that exact submission wherever it is — any
      // campaign, any status — since a rejected clip is often hiding outside
      // whatever tab/campaign/clipper filter happens to be active right now.
      // Deliberately bypasses activeTab/campaignFilter/clipperFilter below.
      const target = normalizeVideoUrl(search);
      const rawSearch = search.toLowerCase();
      list = list.filter((s) =>
        normalizeVideoUrl(s.video_url) === target ||
        s.video_url?.toLowerCase().includes(rawSearch)
      );
    } else {
      if (activeTab !== "all") list = list.filter((s) => s.status === activeTab || fadingIds.has(s.id));
      if (campaignFilter !== "all") list = list.filter((s) => s.campaign_name === campaignFilter);
      if (clipperFilter !== "all") list = list.filter((s) => String(s.clipper_id) === clipperFilter);
      if (search) {
        // A whole-number search matches views within ±400, so typing "1000"
        // finds clips with 600–1400 views (not just exactly 1000).
        const VIEWS_TOLERANCE = 400;
        const searchViews = /^\d+$/.test(search.trim()) ? Number(search.trim()) : null;
        list = list.filter((s) =>
          s.clipper_name?.toLowerCase().includes(search.toLowerCase()) ||
          s.title?.toLowerCase().includes(search.toLowerCase()) ||
          s.campaign_name?.toLowerCase().includes(search.toLowerCase()) ||
          (searchViews !== null && Math.abs(Number(s.views) - searchViews) <= VIEWS_TOLERANCE)
        );
      }
      if (sort === "views") list.sort((a, b) => b.views - a.views);
      if (sort === "earnings") list.sort((a, b) => b.earnings - a.earnings);
    }
    setFiltered(list);
  }, [submissions, activeTab, search, sort, campaignFilter, clipperFilter, fadingIds]);

  // Clear selection only when the admin actually changes a filter — NOT every
  // time `submissions` itself refreshes (the background auto-refresh was
  // wiping an in-progress bulk selection every ~30s / tab-focus, since it
  // used to share this effect with the `submissions` dependency above).
  useEffect(() => {
    setSelectedIds(new Set());
  }, [activeTab, search, sort, campaignFilter, clipperFilter]);

  // Selection helpers
  const toggleSelect = (id) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });
  };

  const approvedInView = filtered.filter((s) => s.status === "approved");
  const pendingInView = filtered.filter((s) => s.status === "pending");
  const rejectedInView = filtered.filter((s) => s.status === "rejected");
  const allInView = filtered;
  const allSelected = allInView.length > 0 && allInView.every((s) => selectedIds.has(s.id));

  const toggleSelectAll = () => {
    if (allSelected) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(allInView.map((s) => s.id)));
    }
  };

  // Bulk status change — mirrors the single-clip review modal, which already
  // lets an admin move any clip to any of the three statuses. Only the
  // selected clips NOT already at the target status are touched.
  const handleBulkReview = async (status) => {
    const ids = [...selectedIds].filter((id) => {
      const sub = submissions.find((s) => s.id === id);
      return sub && sub.status !== status;
    });
    if (!ids.length) return;
    const verb = status === "approved" ? "Approve" : status === "rejected" ? "Reject" : "Mark pending";
    if (!confirm(`${verb} ${ids.length} submission${ids.length !== 1 ? "s" : ""}?`)) return;
    setBulkSaving(true);
    try {
      await Promise.all(ids.map((id) => api.patch(`/submissions/${id}/review`, { status })));
      if (activeTab !== "all" && activeTab !== "queue" && activeTab !== status) {
        ids.forEach(fadeOutThenDrop);
      }
      // Instant visual feedback locally, but earnings/eligibility depend on
      // server-side logic (CPM × views, min-views gating, daily-quota tiers)
      // that a local patch can't replicate — refetch right after so those
      // figures are never left showing a stale pre-approval value.
      setSubmissions((prev) => prev.map((s) => ids.includes(s.id) ? { ...s, status } : s));
      ids.forEach(clearOpened);
      fetchSubmissions();
    } catch {}
    setBulkSaving(false);
  };

  const countNotIn = (status) => [...selectedIds].filter((id) => {
    const sub = submissions.find((s) => s.id === id);
    return sub && sub.status !== status;
  }).length;
  const selectedApproveCount = countNotIn("approved");
  const selectedPendingCount = countNotIn("pending");
  const selectedRejectCount = countNotIn("rejected");

  const handleBulkSetViews = async () => {
    const v = parseInt(bulkViews);
    if (isNaN(v) || v < 0) return;
    if (!confirm(`Set views to ${v.toLocaleString()} for ${selectedIds.size} submission${selectedIds.size !== 1 ? "s" : ""}?\n\nThis will recalculate payment eligibility for each one.`)) return;
    setBulkSaving(true);
    try {
      await Promise.all([...selectedIds].map((id) =>
        api.patch(`/submissions/${id}/views`, { views: v })
      ));
      setSubmissions((prev) =>
        prev.map((s) => selectedIds.has(s.id) ? { ...s, views: v } : s)
      );
      setSelectedIds(new Set());
      setBulkViews("");
      // Refresh to get updated earnings calculations
      fetchSubmissions();
    } catch {}
    setBulkSaving(false);
  };

  const onReviewed = (id, status, note) => {
    // If the new status no longer matches the tab being viewed (e.g.
    // approving a clip while on the "pending" tab), fade it out instead of
    // letting it vanish — and everything below it jump up — the instant the
    // status changes.
    if (activeTab !== "all" && activeTab !== "queue" && activeTab !== status) {
      fadeOutThenDrop(id);
    }
    // Same reasoning as handleBulkReview: patch locally for instant feedback,
    // then refetch so earnings (which depend on server-side CPM/min-views/
    // tier logic, not just status) reconcile to the real value right after.
    setSubmissions((prev) =>
      prev.map((s) => s.id === id ? { ...s, status, admin_note: note } : s)
    );
    clearOpened(id);
    fetchSubmissions();
  };

  const onDeleted = (id) => {
    setSubmissions((prev) => prev.filter((s) => s.id !== id));
    setSelectedIds((prev) => { const next = new Set(prev); next.delete(id); return next; });
    clearOpened(id);
  };

  const onViewsUpdated = (id, views) => {
    // Same earnings-reconciliation reasoning as onReviewed — a changed view
    // count changes earnings server-side (CPM × views, min-views gating,
    // volume tiers), which this local patch can't recompute.
    setSubmissions((prev) =>
      prev.map((s) => s.id === id ? { ...s, views } : s)
    );
    fetchSubmissions();
  };

  const onRateUpdated = (id, rate) => {
    // Same reasoning as onViewsUpdated — patch locally for instant feedback,
    // then refetch so earnings (rate × views server-side) reconcile.
    setSubmissions((prev) =>
      prev.map((s) => s.id === id
        ? (s.payment_type === "flat" ? { ...s, rate_flat_rate: rate } : { ...s, rate_cpm: rate })
        : s)
    );
    fetchSubmissions();
  };

  const onExtStatusUpdated = (id, ext_status) => {
    // Same fade-out treatment: marking a clip "submitted"/"skipped" while
    // viewing the Ext. Queue tab would otherwise instantly remove it (the
    // queue only shows ext_status === "not_submitted").
    if (activeTab === "queue" && ext_status !== "not_submitted") {
      fadeOutThenDrop(id);
    }
    setSubmissions((prev) =>
      prev.map((s) => s.id === id ? { ...s, ext_status } : s)
    );
  };

  const handleSync = async () => {
    setSyncing(true);
    setSyncResult(null);
    try {
      const res = await api.post("/submissions/refresh-views");
      const { checked = 0, updated = 0, note } = res.data;
      setSyncResult({ ok: true, msg: note || `Checked ${checked} submissions — ${updated} view${updated !== 1 ? "s" : ""} updated` });
      fetchSubmissions();
    } catch (err) {
      setSyncResult({ ok: false, msg: err.response?.data?.error || "Sync failed" });
    } finally {
      setSyncing(false);
      setTimeout(() => setSyncResult(null), 6000);
    }
  };

  const handleSkipAll = async () => {
    if (!confirm(
      `Mark all ${filtered.length} clips as "Campaign Ended / Won't Submit"?\n\nThis only affects the external submission queue — it does NOT affect approvals or payments.`
    )) return;
    setSkippingAll(true);
    try {
      await Promise.all(filtered.map((s) => api.patch(`/submissions/${s.id}/ext-status`, { ext_status: "skipped" })));
      const ids = new Set(filtered.map((s) => s.id));
      setSubmissions((prev) => prev.map((s) => ids.has(s.id) ? { ...s, ext_status: "skipped" } : s));
    } catch {}
    setSkippingAll(false);
  };

  const queueCount = submissions.filter((s) => s.status === "approved" && s.ext_status === "not_submitted").length;
  const activeFilters = campaignFilter !== "all" || clipperFilter !== "all" || search;

  // Campaign-first navigation: the landing view is a grid of campaign cards;
  // picking one drills into that campaign's focused submission list. A link
  // search always collapses straight to the flat results list instead —
  // the whole point is finding a clip without knowing which campaign it's in.
  const showOverview = campaignFilter === "all" && activeTab !== "queue" && !linkSearchActive;

  // Rank: active campaigns first (matches the Campaigns page), then the ones
  // needing review / with more clips, and campaign creation date (newest
  // first) as the final tiebreaker — so the order is stable and predictable
  // instead of reshuffling every time a clip gets reviewed.
  const CAMPAIGN_STATUS_RANK = { active: 0, paused: 1, closed: 2 };
  const campaignGroups = (() => {
    const m = {};
    submissions.forEach((s) => {
      const key = s.campaign_name || "—";
      if (!m[key]) m[key] = { name: key, total: 0, pending: 0, approved: 0, rejected: 0, earned: 0, status: s.campaign_status, createdAt: s.campaign_created_at };
      m[key].total++;
      if (s.status === "pending") m[key].pending++;
      else if (s.status === "approved") { m[key].approved++; m[key].earned += parseFloat(s.earnings || 0); }
      else if (s.status === "rejected") m[key].rejected++;
    });
    return Object.values(m).sort((a, b) =>
      (CAMPAIGN_STATUS_RANK[a.status] ?? 1) - (CAMPAIGN_STATUS_RANK[b.status] ?? 1)
      || b.pending - a.pending
      || b.total - a.total
      || new Date(b.createdAt || 0) - new Date(a.createdAt || 0)
    );
  })();

  const openCampaign = (name) => {
    setActiveTab("all");
    setSearch("");
    setClipperFilter("all");
    setCampaignFilter(name);
    setSearchParams({ campaign: name }, { replace: true });
  };

  const backToOverview = () => {
    setCampaignFilter("all");
    setSearch("");
    setClipperFilter("all");
    setActiveTab("all");
    setSearchParams({}, { replace: true });
  };

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3 mb-6">
        <div>
          <h1 className="text-xl font-bold text-[var(--text-strong)] font-mono">SUBMISSIONS</h1>
          <p className="text-sm text-[var(--text-dim)]">Review and manage all video submissions</p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          {queueCount > 0 && (
            <button onClick={() => setActiveTab("queue")}
              className="px-3 py-1.5 rounded-full text-xs font-bold bg-[#FF6B00]/15 text-[#FF6B00] border border-[#FF6B00]/30 hover:bg-[#FF6B00]/25 transition-colors">
              {queueCount} awaiting submission
            </button>
          )}
          <button onClick={handleSync} disabled={syncing}
            className="flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium border border-[var(--border-strong)] text-[var(--text-muted)] hover:text-[var(--text-strong)] hover:border-[var(--text-dim)] hover:bg-[var(--border)] transition-all disabled:opacity-50">
            <RefreshCw size={14} className={syncing ? "animate-spin" : ""} />
            {syncing ? "Syncing..." : "Sync Views"}
          </button>
          <button onClick={() => { setAddError(""); setShowAddForm((v) => !v); }}
            className="flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium bg-[#FF6B00] text-white hover:bg-[#FF8533] transition-all">
            <Plus size={14} /> Add Submission
          </button>
        </div>
      </div>

      {/* Admin-add: create a submission on behalf of any clipper, for any
          campaign, as if they'd submitted it themselves. */}
      {showAddForm && (
        <div className="card mb-4 border-[#FF6B00]/20">
          <h2 className="text-sm font-bold text-[var(--text-strong)] mb-1">Add Submission</h2>
          <p className="text-xs text-[var(--text-dim)] mb-4">Creates a clip on a clipper's behalf — same earnings, tracking, and My Submissions listing as if they'd submitted it themselves.</p>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-3">
            <div>
              <label className="text-xs text-[var(--text-muted)] mb-1 block">Campaign *</label>
              <select value={addForm.campaign_id} onChange={(e) => setAddForm((p) => ({ ...p, campaign_id: e.target.value }))}>
                <option value="">Select a campaign…</option>
                {allCampaigns.map((c) => <option key={c.id} value={c.id}>{c.name}{c.status !== "active" ? ` (${c.status})` : ""}</option>)}
              </select>
            </div>
            <div>
              <label className="text-xs text-[var(--text-muted)] mb-1 block">Clipper *</label>
              <select value={addForm.clipper_id} onChange={(e) => setAddForm((p) => ({ ...p, clipper_id: e.target.value }))}>
                <option value="">Select a clipper…</option>
                {allClippers.map((c) => <option key={c.id} value={c.id}>{c.name} ({c.email})</option>)}
              </select>
            </div>
            <div className="sm:col-span-2">
              <label className="text-xs text-[var(--text-muted)] mb-1 block">Video URL *</label>
              <input placeholder="https://..." value={addForm.video_url} onChange={(e) => setAddForm((p) => ({ ...p, video_url: e.target.value }))} />
            </div>
            <div>
              <label className="text-xs text-[var(--text-muted)] mb-1 block">Title <span className="text-[var(--border-strong)]">(optional)</span></label>
              <input placeholder="Optional" value={addForm.title} onChange={(e) => setAddForm((p) => ({ ...p, title: e.target.value }))} />
            </div>
            <div>
              <label className="text-xs text-[var(--text-muted)] mb-1 block">Views <span className="text-[var(--border-strong)]">(optional — auto-tracked otherwise)</span></label>
              <input type="number" placeholder="0" value={addForm.views} onChange={(e) => setAddForm((p) => ({ ...p, views: e.target.value }))} />
            </div>
            <div className="sm:col-span-2">
              <label className="text-xs text-[var(--text-muted)] mb-2 block">Status</label>
              <div className="flex gap-2">
                {[{ value: "pending", label: "Pending — goes through normal review" }, { value: "approved", label: "Approved — counts toward payout now" }].map(({ value, label }) => (
                  <button key={value} type="button" onClick={() => setAddForm((p) => ({ ...p, status: value }))}
                    className={`flex-1 p-2.5 rounded-lg text-left text-xs border transition-all ${
                      addForm.status === value
                        ? "bg-[#FF6B00]/10 border-[#FF6B00] text-[#FF6B00]"
                        : "bg-[var(--bg)] border-[var(--border-strong)] text-[var(--text-muted)] hover:border-[var(--text-dim)]"
                    }`}>
                    {label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {addError && <div className="mb-3 px-3 py-2 rounded-lg bg-red-400/10 border border-red-400/20 text-red-400 text-xs">{addError}</div>}

          <div className="flex gap-2">
            <button className="btn-primary" onClick={handleAddSubmission} disabled={addSaving}>{addSaving ? "Adding…" : "Add Submission"}</button>
            <button className="btn-ghost" onClick={() => setShowAddForm(false)}>Cancel</button>
          </div>
        </div>
      )}

      {syncResult && (
        <div className={`mb-4 px-4 py-3 rounded-xl text-sm flex items-center gap-2 border ${
          syncResult.ok
            ? "bg-green-400/10 border-green-400/20 text-green-400"
            : "bg-red-400/10 border-red-400/20 text-red-400"
        }`}>
          {syncResult.ok ? <CheckCircle size={14} /> : <XCircle size={14} />}
          {syncResult.msg}
        </div>
      )}

      {/* Search — always visible, even on the campaign-overview landing screen,
          so a pasted link can be found without first knowing which campaign
          it's in (that's the whole point of a link search). */}
      {activeTab !== "queue" && (
        <div className="relative mb-4">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-dim)]" />
          <input style={{ paddingLeft: "2rem" }} placeholder="Search title, clipper, campaign, views (±400), or paste a video link..." value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>
      )}

      {linkSearchActive && (
        <div className="text-xs text-[#FF9900] bg-[#FF6B00]/10 border border-[#FF6B00]/30 rounded-lg px-3 py-2 mb-4">
          🔗 Link search — showing this video across every campaign and status, ignoring the filters below.
        </div>
      )}

      {/* ── CAMPAIGN OVERVIEW (landing) ── */}
      {showOverview && (
        loading ? (
          <div className="text-center py-16 text-[var(--text-dim)] text-sm animate-pulse">Loading campaigns...</div>
        ) : campaignGroups.length === 0 ? (
          <div className="text-center py-16 text-[var(--text-dim)] text-sm">No submissions yet.</div>
        ) : (
          <div>
            <p className="text-xs text-[var(--text-dim)] mb-3">Pick a campaign to review its submissions</p>
            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3">
              {campaignGroups.map((g) => (
                <button key={g.name} onClick={() => openCampaign(g.name)}
                  className="text-left card hover:border-[#FF6B00]/50 transition-all group">
                  <div className="flex items-start justify-between gap-2 mb-3">
                    <h3 className="text-sm font-bold text-[var(--text-strong)] group-hover:text-[#FF6B00] transition-colors truncate">{g.name}</h3>
                    {g.status && g.status !== "active" && (
                      <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-[var(--border)] text-[var(--text-muted)] flex-shrink-0">{g.status}</span>
                    )}
                  </div>
                  <div className="flex items-center gap-3 text-xs mb-3">
                    <span className="text-yellow-400 font-medium">{g.pending} pending</span>
                    <span className="text-green-400 font-medium">{g.approved} approved</span>
                    {g.rejected > 0 && <span className="text-red-400/80">{g.rejected} rejected</span>}
                  </div>
                  <div className="flex items-center justify-between pt-2 border-t border-[var(--border)]">
                    <span className="text-[10px] text-[var(--text-dim)] uppercase tracking-wider">{g.total} clip{g.total !== 1 ? "s" : ""}</span>
                    <span className="text-sm font-mono font-bold text-[#FF6B00]">₹{g.earned.toFixed(2)}</span>
                  </div>
                  {g.pending > 0 && (
                    <div className="mt-2 text-[10px] text-[#FF6B00] font-medium flex items-center gap-1">
                      {g.pending} awaiting review →
                    </div>
                  )}
                </button>
              ))}
            </div>
          </div>
        )
      )}

      {!showOverview && (
      <>
      {/* Back to campaign overview */}
      <button onClick={backToOverview}
        className="inline-flex items-center gap-1.5 text-sm text-[var(--text-muted)] hover:text-[var(--text-strong)] mb-4 transition-colors">
        ← All campaigns
      </button>

      {/* Filters */}
      {activeTab !== "queue" && (
        <div className="flex flex-wrap gap-2 mb-4">
          <select value={campaignFilter} onChange={(e) => {
              const v = e.target.value;
              setCampaignFilter(v);
              setSearchParams(v === "all" ? {} : { campaign: v }, { replace: true });
            }} style={{ width: "auto" }}
            className={campaignFilter !== "all" ? "border-[#FF6B00]/50 text-[#FF6B00]" : ""}>
            <option value="all">All Campaigns</option>
            {uniqueCampaigns.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
          <select value={clipperFilter} onChange={(e) => setClipperFilter(e.target.value)} style={{ width: "auto" }}
            className={clipperFilter !== "all" ? "border-[#FF6B00]/50 text-[#FF6B00]" : ""}>
            <option value="all">All Clippers</option>
            {uniqueClippers.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
          </select>
          <select value={sort} onChange={(e) => setSort(e.target.value)} style={{ width: "auto" }}>
            <option value="submitted_at">Newest first</option>
            <option value="views">Views: High to Low</option>
            <option value="earnings">Earnings: High to Low</option>
          </select>
          {activeFilters && (
            <button onClick={() => { setSearch(""); setCampaignFilter("all"); setClipperFilter("all"); }}
              className="px-3 py-1.5 text-xs text-[var(--text-muted)] hover:text-[var(--text-strong)] border border-[var(--border-strong)] rounded-lg transition-colors">
              Clear
            </button>
          )}
        </div>
      )}

      {/* Status tabs */}
      <div className="flex flex-wrap gap-1 mb-4 p-1 bg-[var(--surface)] border border-[var(--border)] rounded-xl w-fit">
        {STATUS_TABS.map((tab) => (
          <button key={tab} onClick={() => setActiveTab(tab)}
            className={`px-3 py-1.5 rounded-lg text-sm font-medium capitalize transition-all ${
              activeTab === tab ? "bg-[#FF6B00] text-white" : "text-[var(--text-muted)] hover:text-[var(--text-strong)]"
            }`}>
            {tab === "queue" ? (
              <span className="flex items-center gap-1.5">
                <Upload size={12} /> Ext. Queue
                {queueCount > 0 && (
                  <span className={`text-[11px] font-bold px-1.5 rounded-full ${
                    activeTab === "queue" ? "bg-white/25" : "bg-[#FF6B00]/20 text-[#FF6B00]"
                  }`}>{queueCount}</span>
                )}
              </span>
            ) : (
              <>{tab}<span className={`ml-1.5 text-xs ${activeTab === tab ? "opacity-80" : "opacity-50"}`}>
                ({tab === "all" ? submissions.length : submissions.filter((s) => s.status === tab).length})
              </span></>
            )}
          </button>
        ))}
      </div>

      {/* Queue context banner */}
      {activeTab === "queue" && (
        <div className="mb-4 p-3 rounded-xl bg-[var(--bg)] border border-[var(--border)]">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-xs font-semibold text-[var(--text-strong)] mb-0.5">External Submission Queue</p>
              <p className="text-xs text-[var(--text-dim)] leading-relaxed">
                Approved clips not yet sent to the original platform. Sorted by campaign.
                <br /><span className="text-[var(--border-strong)]">Marking skipped/submitted here does NOT affect approvals or payments.</span>
              </p>
            </div>
            {filtered.length > 0 && (
              <button onClick={handleSkipAll} disabled={skippingAll}
                className="flex-shrink-0 flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium text-[var(--text-muted)] hover:text-[var(--text-strong)] border border-[var(--border-strong)] hover:border-[var(--text-dim)] hover:bg-[var(--border)] transition-all disabled:opacity-50">
                <SkipForward size={12} />
                {skippingAll ? "Marking..." : "Campaign Ended — Skip All"}
              </button>
            )}
          </div>
        </div>
      )}

      {/* Active filter summary */}
      {activeTab !== "queue" && (campaignFilter !== "all" || clipperFilter !== "all") && (
        <div className="flex items-center gap-2 mb-3 text-xs text-[var(--text-dim)]">
          <span>{filtered.length} result{filtered.length !== 1 ? "s" : ""}</span>
          {campaignFilter !== "all" && (
            <span className="px-2 py-0.5 rounded-full bg-[#FF6B00]/10 text-[#FF6B00] border border-[#FF6B00]/20">{campaignFilter}</span>
          )}
          {clipperFilter !== "all" && (
            <span className="px-2 py-0.5 rounded-full bg-blue-900/20 text-blue-400 border border-blue-700/30">
              {uniqueClippers.find(([id]) => id === clipperFilter)?.[1]}
            </span>
          )}
        </div>
      )}

      {/* ── Bulk action bar ── shown when approved clips are selected */}
      {selectedIds.size > 0 && (
        <div className="mb-4 p-3 rounded-xl bg-[var(--surface)] border border-[#FF6B00]/40 flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2">
            <span className="text-sm font-bold text-[var(--text-strong)]">{selectedIds.size} selected</span>
          </div>
          <div className="flex items-center gap-2 ml-auto flex-wrap">
            <span className="text-xs text-[var(--text-dim)]">Set views to:</span>
            <input
              type="number"
              placeholder="e.g. 1000"
              value={bulkViews}
              onChange={(e) => setBulkViews(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && handleBulkSetViews()}
              className="w-28 text-sm text-right"
              style={{ padding: "0.375rem 0.625rem" }}
            />
            <button onClick={handleBulkSetViews} disabled={bulkSaving || !bulkViews}
              className="btn-primary text-xs py-1.5 disabled:opacity-40">
              {bulkSaving ? "Saving..." : `Apply to ${selectedIds.size}`}
            </button>
          </div>
          <div className="flex items-center gap-2 w-full justify-end flex-wrap border-t border-[var(--border)] pt-3">
            {selectedApproveCount > 0 && (
              <button onClick={() => handleBulkReview("approved")} disabled={bulkSaving}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-green-500/15 text-green-400 border border-green-500/40 hover:bg-green-500/25 transition-colors disabled:opacity-40">
                <CheckCircle size={13} /> Approve {selectedApproveCount}
              </button>
            )}
            {selectedPendingCount > 0 && (
              <button onClick={() => handleBulkReview("pending")} disabled={bulkSaving}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-yellow-500/15 text-yellow-400 border border-yellow-500/40 hover:bg-yellow-500/25 transition-colors disabled:opacity-40">
                <Clock size={13} /> Mark Pending {selectedPendingCount}
              </button>
            )}
            {selectedRejectCount > 0 && (
              <button onClick={() => handleBulkReview("rejected")} disabled={bulkSaving}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-red-500/15 text-red-400 border border-red-500/40 hover:bg-red-500/25 transition-colors disabled:opacity-40">
                <XCircle size={13} /> Reject {selectedRejectCount}
              </button>
            )}
            <button onClick={() => setSelectedIds(new Set())}
              className="text-xs text-[var(--text-dim)] hover:text-[var(--text-strong)] transition-colors ml-1">
              Deselect all
            </button>
          </div>
        </div>
      )}

      {/* List */}
      {loading ? (
        <div className="text-center py-16 text-[var(--text-dim)] text-sm animate-pulse">Loading submissions...</div>
      ) : filtered.length === 0 ? (
        <div className="text-center py-16 text-[var(--text-dim)] text-sm">
          {activeTab === "queue" ? "Queue is empty — all approved clips have been submitted or skipped"
            : linkSearchActive ? "No submission found with this link in any campaign"
            : "No submissions found"}
        </div>
      ) : (
        <>
          {/* Select all row */}
          {activeTab !== "queue" && allInView.length > 0 && (
            <div className="flex items-center gap-3 mb-2 px-1 flex-wrap">
              <button onClick={toggleSelectAll}
                className="flex items-center gap-1.5 text-xs text-[var(--text-dim)] hover:text-[var(--text-strong)] transition-colors">
                {allSelected
                  ? <CheckSquare size={13} className="text-[#FF6B00]" />
                  : <Square size={13} />}
                {allSelected ? "Deselect all" : `Select all ${allInView.length}`}
              </button>
              {approvedInView.length > 0 && !allSelected && (
                <button onClick={() => setSelectedIds(new Set(approvedInView.map((s) => s.id)))}
                  className="flex items-center gap-1.5 text-xs text-[var(--text-dim)] hover:text-green-400 transition-colors">
                  <CheckSquare size={13} /> Select {approvedInView.length} approved
                </button>
              )}
              {pendingInView.length > 0 && !allSelected && (
                <button onClick={() => setSelectedIds(new Set(pendingInView.map((s) => s.id)))}
                  className="flex items-center gap-1.5 text-xs text-[var(--text-dim)] hover:text-yellow-400 transition-colors">
                  <Square size={13} /> Select {pendingInView.length} pending
                </button>
              )}
              {rejectedInView.length > 0 && !allSelected && (
                <button onClick={() => setSelectedIds(new Set(rejectedInView.map((s) => s.id)))}
                  className="flex items-center gap-1.5 text-xs text-[var(--text-dim)] hover:text-red-400 transition-colors">
                  <XCircle size={13} /> Select {rejectedInView.length} rejected
                </button>
              )}
            </div>
          )}

          <div className="space-y-2">
            {filtered.map((sub) => (
              <SubmissionRow
                key={sub.id}
                sub={sub}
                onClick={() => setSelected(sub)}
                onOpenLink={() => markOpened(sub.id)}
                onViewsUpdated={onViewsUpdated}
                onExtStatusUpdated={onExtStatusUpdated}
                queueMode={activeTab === "queue"}
                isSelected={selectedIds.has(sub.id)}
                lastOpened={lastOpenedId === sub.id}
                fading={fadingIds.has(sub.id)}
                onToggleSelect={toggleSelect}
              />
            ))}
          </div>

          {/* Approved count footer */}
          {activeTab !== "queue" && approvedInView.length > 0 && (
            <div className="mt-4 pt-4 border-t border-[var(--border)]">
              <span className="text-xs text-[var(--text-dim)]">
                {approvedInView.length} approved · {filtered.length - approvedInView.length > 0 ? `${filtered.length - approvedInView.length} pending/rejected` : ""}
              </span>
            </div>
          )}
        </>
      )}
      </>
      )}

      {selected && (
        <VideoModal
          submission={selected}
          onClose={() => setSelected(null)}
          onReviewed={onReviewed}
          onViewsUpdated={onViewsUpdated}
          onRateUpdated={onRateUpdated}
          onOpenLink={() => markOpened(selected.id)}
          onDeleted={onDeleted}
        />
      )}
    </div>
  );
}

function SubmissionRow({ sub, onClick, onOpenLink, onViewsUpdated, onExtStatusUpdated, queueMode, isSelected, lastOpened, fading, onToggleSelect }) {
  const [editing, setEditing] = useState(false);
  const [viewVal, setViewVal] = useState(String(sub.views));
  const [saving, setSaving] = useState(false);
  const [extSaving, setExtSaving] = useState(false);
  const inputRef = useRef(null);

  // Tap-vs-scroll guard: on a touch screen, dragging a finger over a row to
  // scroll would otherwise fire the row's click and pop open the review sheet
  // for whatever row the finger passed over. Record where the press started and
  // only treat it as a real tap (→ open the review sheet) when the finger barely
  // moved. A scroll drag moves > threshold and is ignored.
  const downRef = useRef(null);
  const MOVE_THRESHOLD = 12; // px
  const handleDown = (e) => { downRef.current = { x: e.clientX, y: e.clientY }; };
  const handleRowClick = (e) => {
    const d = downRef.current;
    downRef.current = null;
    if (d) {
      const dx = Math.abs(e.clientX - d.x);
      const dy = Math.abs(e.clientY - d.y);
      if (dx > MOVE_THRESHOLD || dy > MOVE_THRESHOLD) return; // was a scroll/drag
    }
    onClick();
  };

  const statusIcon = {
    pending: <Clock size={14} className="text-yellow-400" />,
    approved: <CheckCircle size={14} className="text-green-400" />,
    rejected: <XCircle size={14} className="text-red-400" />,
  };

  const startEdit = (e) => {
    e.stopPropagation();
    setViewVal(String(sub.views));
    setEditing(true);
    setTimeout(() => inputRef.current?.select(), 0);
  };

  const saveViews = async (e) => {
    e?.stopPropagation();
    const v = parseInt(viewVal);
    if (isNaN(v) || v < 0) { setEditing(false); return; }
    if (v === sub.views) { setEditing(false); return; }
    setSaving(true);
    try {
      await api.patch(`/submissions/${sub.id}/views`, { views: v });
      onViewsUpdated(sub.id, v);
    } catch {}
    setSaving(false);
    setEditing(false);
  };

  const handleKeyDown = (e) => {
    if (e.key === "Enter") saveViews(e);
    if (e.key === "Escape") { e.stopPropagation(); setEditing(false); }
  };

  const setExtStatus = async (e, ext_status) => {
    e.stopPropagation();
    setExtSaving(true);
    try {
      await api.patch(`/submissions/${sub.id}/ext-status`, { ext_status });
      onExtStatusUpdated(sub.id, ext_status);
    } catch {}
    setExtSaving(false);
  };

  const minViews = parseInt(sub.min_views || 0);
  const views = parseInt(sub.views || 0);
  const earnings = parseFloat(sub.earnings || 0);
  const notEligible = sub.status === "approved" && minViews > 0 && views < minViews;

  const rowRight = () => {
    if (sub.status !== "approved") {
      return (
        <span className={`text-xs px-2.5 py-1 rounded-full font-medium flex-shrink-0 ${
          sub.status === "rejected" ? "badge-rejected" : "badge-pending"
        }`}>
          {sub.status}
        </span>
      );
    }
    if (notEligible) {
      return (
        <div className="text-right flex-shrink-0">
          <div className="flex items-center justify-end gap-1 text-xs font-medium text-[#e3b341]">
            <AlertTriangle size={11} /> {(minViews - views).toLocaleString()} more
          </div>
          <div className="text-[10px] text-[var(--text-dim)]">views needed</div>
        </div>
      );
    }
    if (earnings > 0) {
      return (
        <div className="text-right flex-shrink-0">
          <div className="text-sm font-mono font-bold text-[#FF6B00]">₹{earnings.toFixed(0)}</div>
          <div className="text-[10px] text-[var(--text-dim)]">earned</div>
        </div>
      );
    }
    return (
      <div className="text-right flex-shrink-0">
        <div className="text-sm font-mono font-bold text-[var(--text-dim)]">₹0</div>
        <div className="text-[10px] text-[var(--text-dim)]">set views</div>
      </div>
    );
  };

  const extBadge = () => {
    if (sub.status !== "approved") return null;
    if (sub.ext_status === "submitted") {
      return (
        <button onClick={(e) => setExtStatus(e, "not_submitted")} disabled={extSaving} title="Submitted — tap to undo"
          className="inline-flex items-center gap-1 text-xs px-2.5 py-1.5 sm:px-2 sm:py-1 rounded-full font-medium bg-green-400/10 text-green-400 border border-green-400/20 hover:bg-green-400/20 transition-colors flex-shrink-0">
          <CheckCircle size={12} className="sm:w-2.5 sm:h-2.5" /> <span className="hidden sm:inline">Submitted </span><RotateCcw size={9} className="opacity-40" />
        </button>
      );
    }
    if (sub.ext_status === "skipped") {
      return (
        <button onClick={(e) => setExtStatus(e, "not_submitted")} disabled={extSaving} title="Skipped — tap to undo"
          className="inline-flex items-center gap-1 text-xs px-2.5 py-1.5 sm:px-2 sm:py-1 rounded-full font-medium bg-[var(--border)] text-[var(--text-muted)] border border-[var(--border-strong)] hover:bg-[var(--border-strong)] transition-colors flex-shrink-0">
          <SkipForward size={12} className="sm:w-2.5 sm:h-2.5" /> <span className="hidden sm:inline">Skipped </span><RotateCcw size={9} className="opacity-40" />
        </button>
      );
    }
    return (
      <button onClick={(e) => setExtStatus(e, "submitted")} disabled={extSaving} title="Mark submitted"
        className="inline-flex items-center gap-1 text-xs px-2.5 py-1.5 sm:px-2 sm:py-1 rounded-full font-medium border border-dashed border-[#FF6B00]/40 text-[#FF6B00]/60 hover:bg-[#FF6B00]/10 hover:text-[#FF6B00] hover:border-[#FF6B00]/60 transition-colors flex-shrink-0">
        <Upload size={12} className="sm:w-2.5 sm:h-2.5" /> <span className="hidden sm:inline">Mark Submitted</span>
      </button>
    );
  };

  return (
    <div onPointerDown={fading ? undefined : handleDown} onClick={fading ? undefined : handleRowClick}
      className={`flex items-center gap-3 p-3 rounded-xl border transition-all duration-500 ease-out group ${
        fading
          ? "opacity-0 scale-[0.98] pointer-events-none"
          : "opacity-100 cursor-pointer"
      } ${
        lastOpened
          ? "bg-[#FF6B00]/15 border-2 border-[#FF6B00] ring-4 ring-[#FF6B00] ring-offset-2 ring-offset-[var(--bg)] shadow-lg shadow-[#FF6B00]/30"
          : isSelected
            ? "bg-[#FF6B00]/5 border-[#FF6B00]/40"
            : queueMode
              ? "bg-[var(--surface)] border-[#FF6B00]/20 hover:border-[#FF6B00]/50"
              : "bg-[var(--surface)] border-[var(--border)] hover:border-[#FF6B00]/40"
      }`}>

      {/* Checkbox — every row is selectable for bulk actions (approve / mark
          pending / reject), except in the external-submission queue view. */}
      {!queueMode ? (
        <button type="button"
          onClick={(e) => { e.stopPropagation(); onToggleSelect(sub.id); }}
          aria-label={isSelected ? "Deselect clip" : "Select clip"}
          className="flex-shrink-0 -m-2 p-2.5 rounded-lg cursor-pointer transition-colors hover:bg-[var(--border)]">
          {isSelected
            ? <CheckSquare size={16} className="text-[#FF6B00]" />
            : <Square size={16} className="text-[var(--text-dim)] hover:text-[#FF6B00]" />}
        </button>
      ) : (
        <div className="flex-shrink-0">{statusIcon[sub.status]}</div>
      )}

      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-1.5 min-w-0">
          <div className={`text-sm font-medium transition-colors truncate ${lastOpened ? "text-[#FF6B00] font-semibold" : "text-[var(--text-strong)] group-hover:text-[#FF6B00]"}`}>
            {sub.title || "Untitled Video"}
          </div>
          {lastOpened && (
            <span className="flex-shrink-0 text-[9px] font-bold uppercase tracking-wide px-1.5 py-0.5 rounded-full bg-[#FF6B00] text-white">Checked</span>
          )}
        </div>
        <div className="text-xs text-[var(--text-dim)] flex items-center gap-1.5 flex-wrap">
          <span>{sub.clipper_name}</span>
          {sub.clipper_seq && <span className="font-mono text-[var(--border-strong)]" title="This clipper's submission number">#{sub.clipper_seq}</span>}
          {sub.ig_account && <span className="text-[#E1306C]/70 font-mono">@{sub.ig_account}</span>}
          <span>·</span>
          <span className="text-[var(--text-dim)]">{sub.campaign_name}</span>
          {sub.submitted_at && (
            <>
              <span>·</span>
              <span className="text-[var(--text-dim)] inline-flex items-center gap-1"><Clock size={10} /> {formatDateTime(sub.submitted_at)}</span>
            </>
          )}
        </div>
      </div>

      {/* Views — click to edit */}
      <div className="text-right flex-shrink-0" onClick={(e) => e.stopPropagation()}>
        {editing ? (
          <input
            ref={inputRef}
            type="number"
            value={viewVal}
            onChange={(e) => setViewVal(e.target.value)}
            onBlur={saveViews}
            onKeyDown={handleKeyDown}
            className="w-24 text-right text-sm font-mono bg-[var(--bg)] border border-[#FF6B00]/50 rounded px-2 py-1 text-[var(--text-strong)] outline-none"
            disabled={saving}
          />
        ) : (
          <button onClick={startEdit}
            className="flex items-center gap-1 text-sm font-mono font-bold text-[var(--text-strong)] hover:text-[#FF6B00] transition-colors group/views">
            <Eye size={13} className="text-[var(--text-dim)]" />
            {Number(sub.views).toLocaleString()}
            <Pencil size={10} className="text-[var(--text-dim)] opacity-0 group-hover/views:opacity-100 transition-opacity" />
          </button>
        )}
        <div className="text-xs text-[var(--text-dim)]">views</div>
      </div>

      {extBadge()}
      {rowRight()}

      {/* Open video link — tapping this (not the row) is what marks the clip as
          "the one I'm checking", so it stays found after scrolling away and back. */}
      {sub.video_url && (
        <a href={sub.video_url} target="_blank" rel="noreferrer"
          onClick={(e) => { e.stopPropagation(); onOpenLink(); }}
          title="Open video — marks this clip so you can find it again"
          className="flex-shrink-0 p-1.5 rounded-lg text-[var(--text-dim)] hover:text-[var(--text-strong)] hover:bg-[var(--border)] transition-all sm:opacity-0 sm:group-hover:opacity-100">
          <ExternalLink size={14} />
        </a>
      )}

      {/* Always-visible review button — tap to approve / set pending / reject */}
      <button
        onClick={(e) => { e.stopPropagation(); onClick(); }}
        title="Review / change status"
        className="flex-shrink-0 p-1.5 rounded-lg text-[var(--text-dim)] hover:text-[#FF6B00] hover:bg-[#FF6B00]/10 transition-all">
        <Pencil size={14} />
      </button>
    </div>
  );
}
