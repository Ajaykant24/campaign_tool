import { useEffect, useState, useRef } from "react";
import { Search, Eye, CheckCircle, XCircle, Clock, RefreshCw, Pencil, Upload,
  SkipForward, RotateCcw, ExternalLink, AlertTriangle, CheckSquare, Square, Wallet } from "lucide-react";
import { useSearchParams } from "react-router-dom";
import api from "../utils/api";
import VideoModal from "../components/VideoModal";

const STATUS_TABS = ["all", "pending", "approved", "rejected", "queue"];

export default function AdminSubmissions() {
  const [searchParams, setSearchParams] = useSearchParams();
  const [submissions, setSubmissions] = useState([]);
  const [filtered, setFiltered] = useState([]);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState("all");
  const [sort, setSort] = useState("submitted_at");
  const [search, setSearch] = useState("");
  const [campaignFilter, setCampaignFilter] = useState(searchParams.get("campaign") || "all");
  const [clipperFilter, setClipperFilter] = useState("all");
  const [selected, setSelected] = useState(null);
  const [syncing, setSyncing] = useState(false);
  const [syncResult, setSyncResult] = useState(null);
  const [skippingAll, setSkippingAll] = useState(false);

  // Bulk view-set
  const [selectedIds, setSelectedIds] = useState(new Set());
  const [bulkViews, setBulkViews] = useState("");
  const [bulkSaving, setBulkSaving] = useState(false);

  useEffect(() => { fetchSubmissions(); }, [sort]);

  const fetchSubmissions = () => {
    setLoading(true);
    api.get(`/submissions?sort=${sort === "views" ? "views_desc" : ""}`)
      .then((res) => setSubmissions(res.data))
      .finally(() => setLoading(false));
  };

  const uniqueCampaigns = [...new Set([
    ...submissions.map((s) => s.campaign_name),
    ...(campaignFilter !== "all" ? [campaignFilter] : []), // keep the linked-to campaign selectable even with 0 subs
  ])].filter(Boolean).sort();
  const uniqueClippers = [...new Map(
    submissions.map((s) => [String(s.clipper_id), s.clipper_name])
  ).entries()].sort((a, b) => a[1].localeCompare(b[1]));

  useEffect(() => {
    let list = [...submissions];
    if (activeTab === "queue") {
      list = list.filter((s) => s.status === "approved" && s.ext_status === "not_submitted");
      list.sort((a, b) => (a.campaign_name || "").localeCompare(b.campaign_name || ""));
    } else {
      if (activeTab !== "all") list = list.filter((s) => s.status === activeTab);
      if (campaignFilter !== "all") list = list.filter((s) => s.campaign_name === campaignFilter);
      if (clipperFilter !== "all") list = list.filter((s) => String(s.clipper_id) === clipperFilter);
      if (search) list = list.filter((s) =>
        s.clipper_name?.toLowerCase().includes(search.toLowerCase()) ||
        s.title?.toLowerCase().includes(search.toLowerCase()) ||
        s.campaign_name?.toLowerCase().includes(search.toLowerCase())
      );
      if (sort === "views") list.sort((a, b) => b.views - a.views);
      if (sort === "earnings") list.sort((a, b) => b.earnings - a.earnings);
    }
    setFiltered(list);
    // Clear selection when filter changes
    setSelectedIds(new Set());
  }, [submissions, activeTab, search, sort, campaignFilter, clipperFilter]);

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
  const allInView = filtered.filter((s) => s.status !== "rejected");
  const allSelected = allInView.length > 0 && allInView.every((s) => selectedIds.has(s.id));

  const toggleSelectAll = () => {
    if (allSelected) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(allInView.map((s) => s.id)));
    }
  };

  const handleBulkApprove = async () => {
    const ids = [...selectedIds].filter((id) => {
      const sub = submissions.find((s) => s.id === id);
      return sub && sub.status === "pending";
    });
    if (!ids.length) return;
    if (!confirm(`Approve ${ids.length} pending submission${ids.length !== 1 ? "s" : ""}?`)) return;
    setBulkSaving(true);
    try {
      await Promise.all(ids.map((id) => api.patch(`/submissions/${id}/review`, { status: "approved" })));
      setSubmissions((prev) => prev.map((s) => ids.includes(s.id) ? { ...s, status: "approved" } : s));
    } catch {}
    setBulkSaving(false);
  };

  const selectedPendingCount = [...selectedIds].filter((id) => {
    const sub = submissions.find((s) => s.id === id);
    return sub && sub.status === "pending";
  }).length;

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

  const selectedEarnings = filtered
    .filter((s) => selectedIds.has(s.id))
    .reduce((a, s) => a + parseFloat(s.earnings || 0), 0);

  const eligibleTotal = filtered
    .filter((s) => s.status === "approved" && parseFloat(s.earnings || 0) > 0)
    .reduce((a, s) => a + parseFloat(s.earnings || 0), 0);

  const eligibleCount = filtered.filter(
    (s) => s.status === "approved" && parseFloat(s.earnings || 0) > 0
  ).length;

  const paidCount = filtered.filter(
    (s) => s.status === "approved" && s.payment_status === "paid"
  ).length;

  const unpaidEligibleTotal = filtered
    .filter((s) => s.status === "approved" && parseFloat(s.earnings || 0) > 0 && s.payment_status !== "paid")
    .reduce((a, s) => a + parseFloat(s.earnings || 0), 0);

  const onReviewed = (id, status, note) => {
    setSubmissions((prev) =>
      prev.map((s) => s.id === id ? { ...s, status, admin_note: note } : s)
    );
  };

  const onViewsUpdated = (id, views) => {
    setSubmissions((prev) =>
      prev.map((s) => s.id === id ? { ...s, views } : s)
    );
  };

  const onExtStatusUpdated = (id, ext_status) => {
    setSubmissions((prev) =>
      prev.map((s) => s.id === id ? { ...s, ext_status } : s)
    );
  };

  const onPaymentStatusUpdated = (id, payment_status) => {
    setSubmissions((prev) =>
      prev.map((s) => s.id === id ? { ...s, payment_status } : s)
    );
  };

  const handleBulkPayment = async (payment_status) => {
    const ids = [...selectedIds];
    if (!ids.length) return;
    const label = payment_status === "paid" ? "mark as PAID" : "mark as UNPAID";
    if (!confirm(`${payment_status === "paid" ? "Mark" : "Unmark"} ${ids.length} submission${ids.length !== 1 ? "s" : ""} as ${payment_status === "paid" ? "paid" : "unpaid"}?`)) return;
    setBulkSaving(true);
    try {
      await Promise.all(ids.map((id) => api.patch(`/submissions/${id}/payment-status`, { payment_status })));
      setSubmissions((prev) => prev.map((s) => selectedIds.has(s.id) ? { ...s, payment_status } : s));
      setSelectedIds(new Set());
    } catch {}
    setBulkSaving(false);
  };

  const handleSync = async () => {
    setSyncing(true);
    setSyncResult(null);
    try {
      const res = await api.post("/submissions/refresh-views");
      const { checked = 0, updated = 0 } = res.data;
      setSyncResult({ ok: true, msg: `Checked ${checked} submissions — ${updated} view${updated !== 1 ? "s" : ""} updated` });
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
  // picking one drills into that campaign's focused submission list.
  const showOverview = campaignFilter === "all" && activeTab !== "queue";

  const campaignGroups = (() => {
    const m = {};
    submissions.forEach((s) => {
      const key = s.campaign_name || "—";
      if (!m[key]) m[key] = { name: key, total: 0, pending: 0, approved: 0, rejected: 0, earned: 0, status: s.campaign_status };
      m[key].total++;
      if (s.status === "pending") m[key].pending++;
      else if (s.status === "approved") { m[key].approved++; m[key].earned += parseFloat(s.earnings || 0); }
      else if (s.status === "rejected") m[key].rejected++;
    });
    return Object.values(m).sort((a, b) => b.pending - a.pending || b.total - a.total);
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
          <h1 className="text-xl font-bold text-white font-mono">SUBMISSIONS</h1>
          <p className="text-sm text-[#555]">Review and manage all video submissions</p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          {queueCount > 0 && (
            <button onClick={() => setActiveTab("queue")}
              className="px-3 py-1.5 rounded-full text-xs font-bold bg-[#FF6B00]/15 text-[#FF6B00] border border-[#FF6B00]/30 hover:bg-[#FF6B00]/25 transition-colors">
              {queueCount} awaiting submission
            </button>
          )}
          <button onClick={handleSync} disabled={syncing}
            className="flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium border border-[#30363d] text-[#8b949e] hover:text-white hover:border-[#555] hover:bg-[#21262d] transition-all disabled:opacity-50">
            <RefreshCw size={14} className={syncing ? "animate-spin" : ""} />
            {syncing ? "Syncing..." : "Sync Views"}
          </button>
        </div>
      </div>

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

      {/* ── CAMPAIGN OVERVIEW (landing) ── */}
      {showOverview && (
        loading ? (
          <div className="text-center py-16 text-[#555] text-sm animate-pulse">Loading campaigns...</div>
        ) : campaignGroups.length === 0 ? (
          <div className="text-center py-16 text-[#555] text-sm">No submissions yet.</div>
        ) : (
          <div>
            <p className="text-xs text-[#555] mb-3">Pick a campaign to review its submissions</p>
            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3">
              {campaignGroups.map((g) => (
                <button key={g.name} onClick={() => openCampaign(g.name)}
                  className="text-left card hover:border-[#FF6B00]/50 transition-all group">
                  <div className="flex items-start justify-between gap-2 mb-3">
                    <h3 className="text-sm font-bold text-white group-hover:text-[#FF6B00] transition-colors truncate">{g.name}</h3>
                    {g.status && g.status !== "active" && (
                      <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-[#21262d] text-[#8b949e] flex-shrink-0">{g.status}</span>
                    )}
                  </div>
                  <div className="flex items-center gap-3 text-xs mb-3">
                    <span className="text-yellow-400 font-medium">{g.pending} pending</span>
                    <span className="text-green-400 font-medium">{g.approved} approved</span>
                    {g.rejected > 0 && <span className="text-red-400/80">{g.rejected} rejected</span>}
                  </div>
                  <div className="flex items-center justify-between pt-2 border-t border-[#1E1E1E]">
                    <span className="text-[10px] text-[#555] uppercase tracking-wider">{g.total} clip{g.total !== 1 ? "s" : ""}</span>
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
        className="inline-flex items-center gap-1.5 text-sm text-[#8b949e] hover:text-white mb-4 transition-colors">
        ← All campaigns
      </button>

      {/* Filters */}
      {activeTab !== "queue" && (
        <div className="flex flex-wrap gap-2 mb-4">
          <div className="relative flex-1 min-w-48">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-[#555]" />
            <input style={{ paddingLeft: "2rem" }} placeholder="Search title, clipper, campaign..." value={search} onChange={(e) => setSearch(e.target.value)} />
          </div>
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
              className="px-3 py-1.5 text-xs text-[#8b949e] hover:text-white border border-[#30363d] rounded-lg transition-colors">
              Clear
            </button>
          )}
        </div>
      )}

      {/* Status tabs */}
      <div className="flex flex-wrap gap-1 mb-4 p-1 bg-[#111] border border-[#1E1E1E] rounded-xl w-fit">
        {STATUS_TABS.map((tab) => (
          <button key={tab} onClick={() => setActiveTab(tab)}
            className={`px-3 py-1.5 rounded-lg text-sm font-medium capitalize transition-all ${
              activeTab === tab ? "bg-[#FF6B00] text-white" : "text-[#777] hover:text-white"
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
        <div className="mb-4 p-3 rounded-xl bg-[#0d1117] border border-[#21262d]">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-xs font-semibold text-white mb-0.5">External Submission Queue</p>
              <p className="text-xs text-[#555] leading-relaxed">
                Approved clips not yet sent to the original platform. Sorted by campaign.
                <br /><span className="text-[#333]">Marking skipped/submitted here does NOT affect approvals or payments.</span>
              </p>
            </div>
            {filtered.length > 0 && (
              <button onClick={handleSkipAll} disabled={skippingAll}
                className="flex-shrink-0 flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium text-[#8b949e] hover:text-white border border-[#30363d] hover:border-[#555] hover:bg-[#21262d] transition-all disabled:opacity-50">
                <SkipForward size={12} />
                {skippingAll ? "Marking..." : "Campaign Ended — Skip All"}
              </button>
            )}
          </div>
        </div>
      )}

      {/* Active filter summary */}
      {activeTab !== "queue" && (campaignFilter !== "all" || clipperFilter !== "all") && (
        <div className="flex items-center gap-2 mb-3 text-xs text-[#555]">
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
        <div className="mb-4 p-3 rounded-xl bg-[#161b22] border border-[#FF6B00]/40 flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2">
            <span className="text-sm font-bold text-white">{selectedIds.size} selected</span>
            {selectedEarnings > 0 && (
              <span className="text-xs text-[#484f58]">· eligible: <span className="text-[#FF6B00] font-mono font-semibold">₹{selectedEarnings.toFixed(2)}</span></span>
            )}
          </div>
          <div className="flex items-center gap-2 ml-auto flex-wrap">
            <span className="text-xs text-[#555]">Set views to:</span>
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
          <div className="flex items-center gap-2 w-full justify-end flex-wrap border-t border-[#21262d] pt-3">
            {selectedPendingCount > 0 && (
              <button onClick={handleBulkApprove} disabled={bulkSaving}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-blue-500/15 text-blue-400 border border-blue-500/40 hover:bg-blue-500/25 transition-colors disabled:opacity-40">
                <CheckCircle size={13} /> Approve {selectedPendingCount}
              </button>
            )}
            <button onClick={() => handleBulkPayment("paid")} disabled={bulkSaving}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-green-500/15 text-green-400 border border-green-500/40 hover:bg-green-500/25 transition-colors disabled:opacity-40">
              <CheckCircle size={13} /> Mark Paid
            </button>
            <button onClick={() => handleBulkPayment("unpaid")} disabled={bulkSaving}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium text-[#8b949e] border border-[#30363d] hover:bg-[#21262d] hover:text-white transition-colors disabled:opacity-40">
              <RotateCcw size={12} /> Unpaid
            </button>
            <button onClick={() => setSelectedIds(new Set())}
              className="text-xs text-[#555] hover:text-white transition-colors ml-1">
              Deselect all
            </button>
          </div>
        </div>
      )}

      {/* List */}
      {loading ? (
        <div className="text-center py-16 text-[#555] text-sm animate-pulse">Loading submissions...</div>
      ) : filtered.length === 0 ? (
        <div className="text-center py-16 text-[#555] text-sm">
          {activeTab === "queue" ? "Queue is empty — all approved clips have been submitted or skipped" : "No submissions found"}
        </div>
      ) : (
        <>
          {/* Select all row */}
          {activeTab !== "queue" && allInView.length > 0 && (
            <div className="flex items-center gap-3 mb-2 px-1 flex-wrap">
              <button onClick={toggleSelectAll}
                className="flex items-center gap-1.5 text-xs text-[#555] hover:text-white transition-colors">
                {allSelected
                  ? <CheckSquare size={13} className="text-[#FF6B00]" />
                  : <Square size={13} />}
                {allSelected ? "Deselect all" : `Select all ${allInView.length}`}
              </button>
              {approvedInView.length > 0 && !allSelected && (
                <button onClick={() => setSelectedIds(new Set(approvedInView.map((s) => s.id)))}
                  className="flex items-center gap-1.5 text-xs text-[#555] hover:text-green-400 transition-colors">
                  <CheckSquare size={13} /> Select {approvedInView.length} approved
                </button>
              )}
              {pendingInView.length > 0 && !allSelected && (
                <button onClick={() => setSelectedIds(new Set(pendingInView.map((s) => s.id)))}
                  className="flex items-center gap-1.5 text-xs text-[#555] hover:text-yellow-400 transition-colors">
                  <Square size={13} /> Select {pendingInView.length} pending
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
                onViewsUpdated={onViewsUpdated}
                onExtStatusUpdated={onExtStatusUpdated}
                onPaymentStatusUpdated={onPaymentStatusUpdated}
                queueMode={activeTab === "queue"}
                isSelected={selectedIds.has(sub.id)}
                onToggleSelect={toggleSelect}
              />
            ))}
          </div>

          {/* Payment summary footer */}
          {activeTab !== "queue" && (
            <div className="mt-4 pt-4 border-t border-[#1E1E1E] flex items-center justify-between flex-wrap gap-2">
              <span className="text-xs text-[#555]">
                {approvedInView.length} approved · {eligibleCount} eligible · <span className="text-green-400">{paidCount} paid</span>
              </span>
              <div className="flex items-center gap-3">
                {unpaidEligibleTotal > 0 && (
                  <span className="text-xs text-[#8b949e]">
                    unpaid: <span className="font-mono font-semibold text-[#e3b341]">₹{unpaidEligibleTotal.toFixed(2)}</span>
                  </span>
                )}
                {eligibleTotal > 0 && (
                  <span className="text-sm font-mono font-bold text-[#FF6B00]">
                    Total: ₹{eligibleTotal.toFixed(2)}
                  </span>
                )}
              </div>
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
        />
      )}
    </div>
  );
}

function SubmissionRow({ sub, onClick, onViewsUpdated, onExtStatusUpdated, onPaymentStatusUpdated, queueMode, isSelected, onToggleSelect }) {
  const [editing, setEditing] = useState(false);
  const [viewVal, setViewVal] = useState(String(sub.views));
  const [saving, setSaving] = useState(false);
  const [extSaving, setExtSaving] = useState(false);
  const [paySaving, setPaySaving] = useState(false);
  const inputRef = useRef(null);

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

  const setPayment = async (e, payment_status) => {
    e.stopPropagation();
    setPaySaving(true);
    try {
      await api.patch(`/submissions/${sub.id}/payment-status`, { payment_status });
      onPaymentStatusUpdated(sub.id, payment_status);
    } catch {}
    setPaySaving(false);
  };

  const minViews = parseInt(sub.min_views || 0);
  const views = parseInt(sub.views || 0);
  const earnings = parseFloat(sub.earnings || 0);
  const notEligible = sub.status === "approved" && minViews > 0 && views < minViews;
  const isPaid = sub.payment_status === "paid";

  // Always-visible payment control (works on mobile too — this is the
  // tappable "mark for payment" affordance the admin was missing).
  const paymentControl = () => {
    // Non-approved: simple status chip
    if (sub.status !== "approved") {
      return (
        <span className={`text-xs px-2.5 py-1 rounded-full font-medium flex-shrink-0 ${
          sub.status === "rejected" ? "badge-rejected" : "badge-pending"
        }`}>
          {sub.status}
        </span>
      );
    }
    // Approved but below min-views threshold — not payable yet
    if (notEligible) {
      return (
        <div className="text-right flex-shrink-0">
          <div className="flex items-center justify-end gap-1 text-xs font-medium text-[#e3b341]">
            <AlertTriangle size={11} /> {(minViews - views).toLocaleString()} more
          </div>
          <div className="text-[10px] text-[#484f58]">views to pay</div>
        </div>
      );
    }
    // Approved with no earnings yet (e.g. CPM with 0 views) — set views first
    if (earnings <= 0) {
      return (
        <div className="text-right flex-shrink-0">
          <div className="text-sm font-mono font-bold text-[#484f58]">₹0.00</div>
          <div className="text-[10px] text-[#484f58]">set views</div>
        </div>
      );
    }
    // Eligible + paid → green confirmation, tap to undo
    if (isPaid) {
      return (
        <button onClick={(e) => setPayment(e, "unpaid")} disabled={paySaving} title="Marked paid — tap to undo"
          className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-green-500/15 text-green-400 border border-green-500/40 hover:bg-green-500/25 transition-colors flex-shrink-0 disabled:opacity-50">
          <CheckCircle size={13} />
          <span>Paid <span className="font-mono">₹{earnings.toFixed(0)}</span></span>
          <RotateCcw size={9} className="opacity-50" />
        </button>
      );
    }
    // Eligible + unpaid → orange call-to-action
    return (
      <button onClick={(e) => setPayment(e, "paid")} disabled={paySaving}
        className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold border border-dashed border-[#FF6B00]/50 text-[#FF6B00] hover:bg-[#FF6B00]/10 hover:border-[#FF6B00]/70 transition-colors flex-shrink-0 disabled:opacity-50">
        <Wallet size={12} /> Pay <span className="font-mono">₹{earnings.toFixed(0)}</span>
      </button>
    );
  };

  const extBadge = () => {
    if (sub.status !== "approved") return null;
    if (sub.ext_status === "submitted") {
      return (
        <button onClick={(e) => setExtStatus(e, "not_submitted")} disabled={extSaving} title="Click to undo"
          className="hidden sm:inline-flex items-center gap-1 text-xs px-2 py-1 rounded-full font-medium bg-green-400/10 text-green-400 border border-green-400/20 hover:bg-green-400/20 transition-colors flex-shrink-0">
          <CheckCircle size={10} /> Submitted <RotateCcw size={9} className="opacity-40" />
        </button>
      );
    }
    if (sub.ext_status === "skipped") {
      return (
        <button onClick={(e) => setExtStatus(e, "not_submitted")} disabled={extSaving} title="Click to undo"
          className="hidden sm:inline-flex items-center gap-1 text-xs px-2 py-1 rounded-full font-medium bg-[#21262d] text-[#8b949e] border border-[#30363d] hover:bg-[#30363d] transition-colors flex-shrink-0">
          <SkipForward size={10} /> Skipped <RotateCcw size={9} className="opacity-40" />
        </button>
      );
    }
    return (
      <button onClick={(e) => setExtStatus(e, "submitted")} disabled={extSaving}
        className="hidden sm:inline-flex items-center gap-1 text-xs px-2 py-1 rounded-full font-medium border border-dashed border-[#FF6B00]/40 text-[#FF6B00]/60 hover:bg-[#FF6B00]/10 hover:text-[#FF6B00] hover:border-[#FF6B00]/60 transition-colors flex-shrink-0">
        <Upload size={10} /> Mark Submitted
      </button>
    );
  };

  return (
    <div onClick={onClick}
      className={`flex items-center gap-3 p-3 rounded-xl border cursor-pointer transition-all group ${
        isSelected
          ? "bg-[#FF6B00]/5 border-[#FF6B00]/40"
          : queueMode
            ? "bg-[#111] border-[#FF6B00]/20 hover:border-[#FF6B00]/50"
            : "bg-[#111] border-[#1E1E1E] hover:border-[#FF6B00]/40"
      }`}>

      {/* Checkbox — all non-rejected rows are selectable for bulk actions */}
      {sub.status !== "rejected" && !queueMode ? (
        <div onClick={(e) => { e.stopPropagation(); onToggleSelect(sub.id); }}
          className="flex-shrink-0 cursor-pointer transition-colors"
          style={{ color: isSelected ? "#FF6B00" : undefined }}>
          {isSelected
            ? <CheckSquare size={16} className="text-[#FF6B00]" />
            : <Square size={16} className="text-[#484f58] hover:text-[#FF6B00]" />}
        </div>
      ) : (
        <div className="flex-shrink-0">{statusIcon[sub.status]}</div>
      )}

      <div className="flex-1 min-w-0">
        <div className="text-sm font-medium text-white group-hover:text-[#FF6B00] transition-colors truncate">
          {sub.title || "Untitled Video"}
        </div>
        <div className="text-xs text-[#555] flex items-center gap-1.5 flex-wrap">
          <span>{sub.clipper_name}</span>
          {sub.ig_account && <span className="text-[#E1306C]/70 font-mono">@{sub.ig_account}</span>}
          <span>·</span>
          <span className="text-[#666]">{sub.campaign_name}</span>
        </div>
      </div>

      {/* Views — click to edit */}
      <div className="text-right hidden sm:block" onClick={(e) => e.stopPropagation()}>
        {editing ? (
          <input
            ref={inputRef}
            type="number"
            value={viewVal}
            onChange={(e) => setViewVal(e.target.value)}
            onBlur={saveViews}
            onKeyDown={handleKeyDown}
            className="w-24 text-right text-sm font-mono bg-[#0d1117] border border-[#FF6B00]/50 rounded px-2 py-1 text-white outline-none"
            disabled={saving}
          />
        ) : (
          <button onClick={startEdit}
            className="flex items-center gap-1 text-sm font-mono font-bold text-white hover:text-[#FF6B00] transition-colors group/views">
            <Eye size={13} className="text-[#555]" />
            {Number(sub.views).toLocaleString()}
            <Pencil size={10} className="text-[#555] opacity-0 group-hover/views:opacity-100 transition-opacity" />
          </button>
        )}
        <div className="text-xs text-[#555]">views</div>
      </div>

      {extBadge()}
      {paymentControl()}

      {/* Open video link */}
      {sub.video_url && (
        <a href={sub.video_url} target="_blank" rel="noreferrer"
          onClick={(e) => e.stopPropagation()}
          title="Open video"
          className="flex-shrink-0 p-1.5 rounded-lg text-[#484f58] hover:text-white hover:bg-[#21262d] transition-all sm:opacity-0 sm:group-hover:opacity-100">
          <ExternalLink size={14} />
        </a>
      )}
    </div>
  );
}
