import { useEffect, useState, useRef } from "react";
import { Plus, Pencil, Trash2, Megaphone, ImageIcon, Users, ChevronDown, ChevronUp, Check, X, HardDrive, Music, Link as LinkIcon, Settings2, Upload, Type, Radio, PauseCircle, Video, Hash, MessageSquare, ListChecks, Eye, Wallet, PlayCircle, StopCircle, RotateCcw, Search } from "lucide-react";
import { useNavigate, useSearchParams } from "react-router-dom";
import api from "../utils/api";
import { getCached, setCached, useCachedState } from "../utils/cache";
import { useAutoRefresh } from "../utils/useAutoRefresh";
import { daysLeft, deadlineLabel } from "../utils/format";

// Same gradient palette the clipper Opportunities cards use, so admin campaign
// cards match the clipper look when no cover image is set.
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

// Ordering for the admin grid: active on top, closed at the bottom.
const STATUS_RANK = { active: 0, paused: 1, closed: 2 };

const EMPTY_FORM = {
  name: "", description: "", payment_type: "cpm", cpm: "", flat_rate: "",
  max_payout: "", min_views: "", cover_image: "", status: "active",
  approval_type: "manual", join_type: "open",
  drive_link: "", audio_link: "", logo_image: "", content_notes: "", screen_text: "",
  tags: "", captions: "", video_guidelines: "",
  daily_quota: "", low_cpm: "", monthly_quota: "", monthly_bonus: "",
  duration_days: "", max_per_day: "", max_post_age_days: "",
  member_ids: [],
};

export default function AdminCampaigns() {
  const [campaigns, setCampaigns] = useCachedState("admin_campaigns", []);
  const [queueStats, setQueueStats] = useState(() => getCached("admin_queue_stats") || {}); // { [campaign_id]: { submitted, pending_ext, skipped, approved } }
  const [loading, setLoading] = useState(() => getCached("admin_campaigns") === undefined);
  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [membersPanel, setMembersPanel] = useState(null);
  const [membersMap, setMembersMap] = useState({});
  const [earningsPanel, setEarningsPanel] = useState(null);
  const [earningsMap, setEarningsMap] = useState({});
  const [clippers, setClippers] = useState([]);          // approved clippers, for private/invite pickers
  const [clipperSearch, setClipperSearch] = useState("");
  const navigate = useNavigate();
  const formRef = useRef(null);
  const [searchParams, setSearchParams] = useSearchParams();

  // Landed here via the bottom nav's "+ New Campaign" shortcut — open the
  // form straight away instead of making them tap "New Campaign" again.
  useEffect(() => {
    if (searchParams.get("new") === "1") {
      setEditing(null);
      setForm(EMPTY_FORM);
      setShowForm(true);
      setSearchParams({}, { replace: true });
    }
  }, []);

  // Active campaigns load first and alone — that's what the admin actually
  // needs to see instantly. Closed/paused campaigns are the entire campaign
  // history (aggregated across every submission ever made to them), so
  // they're fetched separately right after and merged in whenever they
  // arrive, without making the first paint wait on them.
  //
  // Cover images are base64 (up to ~200KB each) and only need to be
  // transferred once per browser session — they never change out from under
  // a mounted tab. Every refresh after the first (the 3-min backstop timer,
  // and every tab focus/visibility change) asks the server to skip them
  // (?images=0) and keeps whatever image it already has for that campaign
  // id, instead of re-downloading every cover image on every tick. Saving a
  // campaign (which can change its cover image) always does a `full` refetch
  // so an edited image shows up immediately.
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
    api.get("/submissions/queue-stats").then((res) => {
      const map = {};
      res.data.forEach((r) => { map[r.campaign_id] = r; });
      setQueueStats(map);
      setCached("admin_queue_stats", map);
    }).catch(() => {});
  };

  useEffect(() => { fetchCampaigns(true); }, []);
  useAutoRefresh(() => fetchCampaigns());

  // Clicking "Edit" (or "New Campaign") on a campaign further down the grid
  // opens the form at the TOP of the page — without this it's invisible
  // off-screen and has to be found by scrolling up manually.
  useEffect(() => {
    if (showForm) formRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [showForm, editing]);

  // The approved-clipper roster (only used to populate private/invite member
  // pickers) changes rarely — fetch it once on mount instead of on every
  // auto-refresh tick alongside the two queries above.
  useEffect(() => {
    api.get("/users").then((res) => {
      setClippers(res.data.filter((u) => u.role === "clipper" && u.approved));
    }).catch(() => {});
  }, []);

  // Add / remove a clipper on a campaign's member list (private + approval campaigns).
  const addMember = async (campaignId, clipperId) => {
    await api.post(`/campaigns/${campaignId}/members`, { clipper_id: clipperId });
    const res = await api.get(`/campaigns/${campaignId}/members`);
    setMembersMap((p) => ({ ...p, [campaignId]: res.data }));
  };
  const removeMember = async (campaignId, userId) => {
    await api.delete(`/campaigns/${campaignId}/members/${userId}`);
    const res = await api.get(`/campaigns/${campaignId}/members`);
    setMembersMap((p) => ({ ...p, [campaignId]: res.data }));
  };

  const handleSave = async () => {
    try {
      let settlement = null;
      if (editing) {
        const res = await api.patch(`/campaigns/${editing.id}`, form);
        settlement = res.data?.settlement;
      } else {
        await api.post("/campaigns", form);
      }
      setShowForm(false);
      setEditing(null);
      setForm(EMPTY_FORM);
      fetchCampaigns(true);
      announceSettlement(settlement);
    } catch (err) {
      const e = err.response?.data?.error;
      alert(typeof e === "string" ? e : (err.response?.data?.message || "Failed to save campaign"));
    }
  };

  // Tell the admin how many payout records a close/stop-tracking just produced.
  const announceSettlement = (s) => {
    if (!s) return;
    const touched = (s.created || 0) + (s.updated || 0);
    if (touched > 0) {
      alert(`💰 Payouts settled — ${touched} clipper payment record${touched !== 1 ? "s" : ""} ready in Payments.\n\nGo to Payments to review and mark them paid.`);
    }
  };

  const handleDelete = async (id) => {
    if (!confirm("Delete this campaign?\n\nIt's moved to Trash — you can restore it from there later.")) return;
    await api.delete(`/campaigns/${id}`);
    setCampaigns((prev) => prev.filter((c) => c.id !== id));
  };

  // Trash panel: deleted campaigns are recoverable, not gone. Fetched on
  // demand (not on every page load) since it's an occasional-use view.
  const [search, setSearch] = useState("");
  const [showTrash, setShowTrash] = useState(false);
  const [trash, setTrash] = useState([]);
  const [trashLoading, setTrashLoading] = useState(false);

  const fetchTrash = async () => {
    setTrashLoading(true);
    try {
      const res = await api.get("/campaigns/trash");
      setTrash(res.data);
    } catch (_) {
    } finally {
      setTrashLoading(false);
    }
  };

  const toggleTrash = () => {
    setShowTrash((v) => {
      if (!v) fetchTrash();
      return !v;
    });
  };

  const handleRestore = async (c) => {
    await api.post(`/campaigns/${c.id}/restore`);
    setTrash((prev) => prev.filter((x) => x.id !== c.id));
    fetchCampaigns(true);
  };

  const handlePermanentDelete = async (c) => {
    if (!confirm(`Permanently delete "${c.name}"?\n\nThis cannot be undone — its submissions and payment records stay, but the campaign itself is gone for good.`)) return;
    await api.delete(`/campaigns/${c.id}/permanent`);
    setTrash((prev) => prev.filter((x) => x.id !== c.id));
  };

  // Quick status change straight from the campaign card — no need to open
  // Edit just to flip active/paused/closed. Closing still settles payouts
  // (same as picking "Closed" in the edit form), so it keeps that confirm.
  const quickSetStatus = async (c, status) => {
    if (c.status === status) return;
    if (status === "closed" && !confirm(`Close "${c.name}"?\n\nThis settles payouts for every clipper based on their current views.`)) return;
    const res = await api.patch(`/campaigns/${c.id}`, { status });
    setCampaigns((prev) => prev.map((x) => x.id === c.id ? { ...x, status } : x));
    announceSettlement(res.data?.settlement);
  };

  const toggleTracking = async (c) => {
    const enabled = Number(c.tracking_enabled) !== 1; // currently on → turning off
    if (!enabled && !confirm(`Stop view tracking for "${c.name}"?\n\nViews will freeze and a payout record will be created for each clipper from their current views.`)) return;
    const res = await api.patch(`/campaigns/${c.id}/tracking`, { enabled });
    setCampaigns((prev) => prev.map((x) => x.id === c.id ? { ...x, tracking_enabled: enabled ? 1 : 0 } : x));
    announceSettlement(res.data?.settlement);
  };

  // The campaign list response omits logo_image/content_notes/screen_text/tags/
  // captions/video_guidelines/drive_link/audio_link (see backend/routes/campaigns.js)
  // to keep the list light, so fetch the full record here for the edit form.
  const startEdit = async (c) => {
    setEditing(c);
    setForm({
      name: c.name,
      description: c.description || "",
      payment_type: c.payment_type || "cpm",
      cpm: c.cpm || "",
      flat_rate: c.flat_rate || "",
      max_payout: c.max_payout || "",
      min_views: c.min_views || "",
      cover_image: c.cover_image || "",
      status: c.status,
      approval_type: c.approval_type || "manual",
      join_type: c.join_type || "open",
      drive_link: "",
      audio_link: "",
      logo_image: "",
      content_notes: "",
      screen_text: "",
      tags: "",
      captions: "",
      video_guidelines: "",
      daily_quota: c.daily_quota || "",
      low_cpm: c.low_cpm || "",
      monthly_quota: c.monthly_quota || "",
      monthly_bonus: c.monthly_bonus || "",
      duration_days: c.duration_days || "",
      max_per_day: c.max_per_day || "",
      max_post_age_days: c.max_post_age_days || "",
    });
    setShowForm(true);
    try {
      const full = await api.get(`/campaigns/${c.id}`);
      const fc = full.data;
      setForm((p) => ({
        ...p,
        drive_link: fc.drive_link || "",
        audio_link: fc.audio_link || "",
        logo_image: fc.logo_image || "",
        content_notes: fc.content_notes || "",
        screen_text: fc.screen_text || "",
        tags: fc.tags || "",
        captions: fc.captions || "",
        video_guidelines: fc.video_guidelines || "",
      }));
    } catch (_) {}
  };

  const f = (k, v) => setForm((p) => ({ ...p, [k]: v }));

  const imgRef = useRef(null);
  const handleImageUpload = (e) => {
    const file = e.target.files[0];
    if (!file) return;
    if (file.size > 10 * 1024 * 1024) { alert("Image must be under 10 MB"); return; }
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      URL.revokeObjectURL(url);
      const MAX_DIM = 800;
      const scale = Math.min(1, MAX_DIM / img.width, MAX_DIM / img.height);
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(img.width * scale);
      canvas.height = Math.round(img.height * scale);
      canvas.getContext("2d").drawImage(img, 0, 0, canvas.width, canvas.height);
      let quality = 0.85;
      let dataUrl = canvas.toDataURL("image/jpeg", quality);
      while (dataUrl.length > 200 * 1024 && quality > 0.4) {
        quality -= 0.1;
        dataUrl = canvas.toDataURL("image/jpeg", quality);
      }
      f("cover_image", dataUrl);
    };
    img.onerror = () => { URL.revokeObjectURL(url); alert("Could not read this image file"); };
    img.src = url;
  };

  const handleLogoUpload = (e) => {
    const file = e.target.files[0];
    if (!file) return;
    if (file.size > 10 * 1024 * 1024) { alert("Image must be under 10 MB"); return; }
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      URL.revokeObjectURL(url);
      const MAX_DIM = 400;
      const scale = Math.min(1, MAX_DIM / img.width, MAX_DIM / img.height);
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(img.width * scale);
      canvas.height = Math.round(img.height * scale);
      canvas.getContext("2d").drawImage(img, 0, 0, canvas.width, canvas.height);
      let quality = 0.85;
      let dataUrl = canvas.toDataURL("image/png");
      if (dataUrl.length > 150 * 1024) dataUrl = canvas.toDataURL("image/jpeg", quality);
      while (dataUrl.length > 150 * 1024 && quality > 0.4) {
        quality -= 0.1;
        dataUrl = canvas.toDataURL("image/jpeg", quality);
      }
      f("logo_image", dataUrl);
    };
    img.onerror = () => { URL.revokeObjectURL(url); alert("Could not read this image file"); };
    img.src = url;
  };

  const toggleMembers = async (campaignId) => {
    if (membersPanel === campaignId) { setMembersPanel(null); return; }
    setMembersPanel(campaignId);
    if (!membersMap[campaignId]) {
      const res = await api.get(`/campaigns/${campaignId}/members`);
      setMembersMap((p) => ({ ...p, [campaignId]: res.data }));
    }
  };

  const handleMemberAction = async (campaignId, userId, status) => {
    await api.patch(`/campaigns/${campaignId}/members/${userId}`, { status });
    const res = await api.get(`/campaigns/${campaignId}/members`);
    setMembersMap((p) => ({ ...p, [campaignId]: res.data }));
  };

  const toggleEarnings = async (campaignId) => {
    if (earningsPanel === campaignId) { setEarningsPanel(null); return; }
    setEarningsPanel(campaignId);
    try {
      const res = await api.get(`/campaigns/${campaignId}/earnings`);
      setEarningsMap((p) => ({ ...p, [campaignId]: res.data }));
    } catch {
      setEarningsMap((p) => ({ ...p, [campaignId]: { tiered: false, rows: [] } }));
    }
  };

  const filteredCampaigns = search.trim()
    ? campaigns.filter((c) => c.name.toLowerCase().includes(search.trim().toLowerCase()))
    : campaigns;

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3 mb-6">
        <div>
          <h1 className="text-xl font-bold text-[var(--text-strong)] font-mono">CAMPAIGNS</h1>
          <p className="text-sm text-[var(--text-dim)]">Manage campaigns for your clippers</p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button onClick={toggleTrash}
            className="flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium border border-[var(--border-strong)] text-[var(--text-muted)] hover:text-[var(--text-strong)] hover:border-[var(--text-dim)] hover:bg-[var(--border)] transition-all">
            <Trash2 size={14} /> {showTrash ? "Hide Trash" : "Trash"}
          </button>
          <button className="btn-primary flex items-center gap-2"
            onClick={() => { setEditing(null); setForm(EMPTY_FORM); setShowForm(true); }}>
            <Plus size={16} /> New Campaign
          </button>
        </div>
      </div>

      <div className="relative mb-4">
        <Search size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[var(--text-dim)]" />
        <input
          placeholder="Search campaigns by name..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          style={{ paddingLeft: "2.25rem" }}
        />
      </div>

      {/* Trash — deleted campaigns, recoverable */}
      {showTrash && (
        <div className="card mb-4">
          <h2 className="text-sm font-bold text-[var(--text-strong)] mb-1">Trash</h2>
          <p className="text-xs text-[var(--text-dim)] mb-4">Deleted campaigns stay here until restored or permanently deleted.</p>
          {trashLoading ? (
            <div className="text-center py-8 text-[var(--text-dim)] text-sm animate-pulse">Loading…</div>
          ) : trash.length === 0 ? (
            <div className="text-center py-8 text-[var(--text-dim)] text-sm">Trash is empty.</div>
          ) : (
            <div className="space-y-2">
              {trash.map((c) => (
                <div key={c.id} className="flex items-center justify-between gap-3 p-3 rounded-lg bg-[var(--bg)] border border-[var(--border)]">
                  <div className="min-w-0">
                    <div className="text-sm font-medium text-[var(--text-strong)] truncate">{c.name}</div>
                    <div className="text-xs text-[var(--text-dim)]">Deleted {new Date(c.deleted_at).toLocaleDateString()}</div>
                  </div>
                  <div className="flex gap-2 shrink-0">
                    <button onClick={() => handleRestore(c)}
                      className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium text-green-400 border border-green-400/30 hover:bg-green-400/10 transition-all">
                      <RotateCcw size={13} /> Restore
                    </button>
                    <button onClick={() => handlePermanentDelete(c)}
                      className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium text-red-400 border border-red-400/30 hover:bg-red-400/10 transition-all">
                      <Trash2 size={13} /> Delete Forever
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Form */}
      {showForm && (
        <div ref={formRef} className="card mb-4 border-[#FF6B00]/20">
          <h2 className="text-sm font-bold text-[var(--text-strong)] mb-4">{editing ? "Edit Campaign" : "New Campaign"}</h2>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-3">
            {/* Name */}
            <div>
              <label className="text-xs text-[var(--text-muted)] mb-1 block">Campaign Name *</label>
              <input placeholder="e.g. June Reels Push" value={form.name} onChange={(e) => f("name", e.target.value)} />
            </div>

            {/* Cover image */}
            <div>
              <label className="text-xs text-[var(--text-muted)] mb-1 block">Cover Image <span className="text-[var(--border-strong)]">(optional, up to 10 MB — auto-compressed)</span></label>
              <input type="hidden" ref={imgRef} />
              <div className="flex gap-2 items-center">
                <button type="button" onClick={() => { const el = document.getElementById("cover-img-input"); el && el.click(); }}
                  className="flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[var(--border-strong)] bg-[var(--bg)] text-xs text-[var(--text-muted)] hover:border-[var(--text-dim)] transition-all">
                  <ImageIcon size={13} /> Upload Image
                </button>
                <input id="cover-img-input" type="file" accept="image/*" className="hidden" onChange={handleImageUpload} />
                {form.cover_image && form.cover_image.startsWith("data:") && (
                  <span className="text-[10px] text-green-500">Image uploaded</span>
                )}
                {form.cover_image && (
                  <button type="button" onClick={() => f("cover_image", "")} className="text-[10px] text-red-400 hover:text-red-300">✕ Remove</button>
                )}
              </div>
            </div>

            {/* Description */}
            <div className="sm:col-span-2">
              <label className="text-xs text-[var(--text-muted)] mb-1 block">Description <span className="text-[var(--border-strong)]">(optional)</span></label>
              <input placeholder="Details about this campaign..." value={form.description} onChange={(e) => f("description", e.target.value)} />
            </div>

            {/* Join type */}
            <div className="sm:col-span-2">
              <label className="text-xs text-[var(--text-muted)] mb-2 block">Campaign Access</label>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                {[
                  { value: "open", label: "Open", desc: "Anyone can submit clips" },
                  { value: "approval", label: "Application Required", desc: "Clippers must apply & be approved first" },
                  { value: "private", label: "Private (invite-only)", desc: "Only clippers you select can see & post" },
                ].map(({ value, label, desc }) => (
                  <button key={value} type="button" onClick={() => f("join_type", value)}
                    className={`p-2.5 rounded-lg text-left text-xs border transition-all ${
                      form.join_type === value
                        ? "bg-[#FF6B00]/10 border-[#FF6B00] text-[#FF6B00]"
                        : "bg-[var(--bg)] border-[var(--border-strong)] text-[var(--text-muted)] hover:border-[var(--text-dim)]"
                    }`}>
                    <div className="font-medium mb-0.5">{label}</div>
                    <div className={`text-[10px] leading-tight ${form.join_type === value ? "text-[#FF6B00]/70" : "text-[var(--text-dim)]"}`}>{desc}</div>
                  </button>
                ))}
              </div>

              {/* Private: pick which clippers can access (at create time) */}
              {form.join_type === "private" && !editing && (
                <div className="mt-3 p-3 rounded-lg border border-[#FF6B00]/25 bg-[#FF6B00]/5">
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-xs font-medium text-[var(--text-strong)]">Who can access this campaign</span>
                    <span className="text-[10px] text-[var(--text-dim)]">{(form.member_ids || []).length} selected</span>
                  </div>
                  <input value={clipperSearch} onChange={(e) => setClipperSearch(e.target.value)}
                    placeholder="Search clippers…" className="w-full text-xs mb-2" />
                  <div className="max-h-44 overflow-y-auto space-y-1">
                    {clippers.filter((c) => !clipperSearch || (c.name + c.email).toLowerCase().includes(clipperSearch.toLowerCase())).map((c) => {
                      const on = (form.member_ids || []).includes(c.id);
                      return (
                        <label key={c.id} className="flex items-center gap-2 p-1.5 rounded-lg hover:bg-[var(--surface-2)] cursor-pointer">
                          <input type="checkbox" checked={on} className="w-4 h-4 accent-[#FF6B00]"
                            onChange={() => f("member_ids", on ? (form.member_ids || []).filter((x) => x !== c.id) : [...(form.member_ids || []), c.id])} />
                          <span className="text-xs text-[var(--text)] truncate">{c.name} <span className="text-[var(--text-dim)]">· {c.email}</span></span>
                        </label>
                      );
                    })}
                    {clippers.length === 0 && <div className="text-[10px] text-[var(--text-dim)] py-2">No approved clippers to choose from yet.</div>}
                  </div>
                </div>
              )}
            </div>

            {/* Payment type toggle */}
            <div className="sm:col-span-2">
              <label className="text-xs text-[var(--text-muted)] mb-2 block">Payment Type *</label>
              <div className="flex gap-2">
                <button type="button" onClick={() => f("payment_type", "cpm")}
                  className={`flex-1 py-2.5 rounded-lg text-sm font-medium transition-all border ${
                    form.payment_type === "cpm"
                      ? "bg-[#FF6B00]/10 border-[#FF6B00] text-[#FF6B00]"
                      : "bg-[var(--bg)] border-[var(--border-strong)] text-[var(--text-muted)] hover:border-[var(--text-dim)]"
                  }`}>
                  CPM — per 1,000 views
                </button>
                <button type="button" onClick={() => f("payment_type", "flat")}
                  className={`flex-1 py-2.5 rounded-lg text-sm font-medium transition-all border ${
                    form.payment_type === "flat"
                      ? "bg-[#FF6B00]/10 border-[#FF6B00] text-[#FF6B00]"
                      : "bg-[var(--bg)] border-[var(--border-strong)] text-[var(--text-muted)] hover:border-[var(--text-dim)]"
                  }`}>
                  Flat Rate — per video
                </button>
              </div>
            </div>

            {/* Rate field */}
            {form.payment_type === "cpm" ? (
              <div>
                <label className="text-xs text-[var(--text-muted)] mb-1 block">CPM Rate (₹ per 1,000 views) *</label>
                <input type="number" placeholder="e.g. 50" value={form.cpm} onChange={(e) => f("cpm", e.target.value)} />
              </div>
            ) : (
              <div>
                <label className="text-xs text-[var(--text-muted)] mb-1 block">Flat Rate (₹ per approved video) *</label>
                <input type="number" placeholder="e.g. 10" value={form.flat_rate} onChange={(e) => f("flat_rate", e.target.value)} />
              </div>
            )}

            {/* Min views */}
            <div>
              <label className="text-xs text-[var(--text-muted)] mb-1 block">Min Views per Clip</label>
              <input type="number" placeholder="e.g. 500 (0 = no minimum)" value={form.min_views} onChange={(e) => f("min_views", e.target.value)} />
            </div>

            {/* Max payout */}
            <div>
              <label className="text-xs text-[var(--text-muted)] mb-1 block">Max Payout Cap (₹)</label>
              <input type="number" placeholder="e.g. 5000 (0 = no cap)" value={form.max_payout} onChange={(e) => f("max_payout", e.target.value)} />
            </div>

            {/* Auto-close deadline */}
            <div>
              <label className="text-xs text-[var(--text-muted)] mb-1 block">Auto-close after <span className="text-[var(--border-strong)]">(days, 0 = never)</span></label>
              <input type="number" placeholder="e.g. 30" value={form.duration_days} onChange={(e) => f("duration_days", e.target.value)} />
              <p className="text-[10px] text-[var(--text-dim)] mt-1">Closes this many days after the campaign was created. Clippers see a countdown.</p>
            </div>

            {/* Max clips per clipper per day */}
            <div>
              <label className="text-xs text-[var(--text-muted)] mb-1 block">Max clips per clipper/day <span className="text-[var(--border-strong)]">(0 = no limit)</span></label>
              <input type="number" placeholder="e.g. 20 (0 = no limit)" value={form.max_per_day} onChange={(e) => f("max_per_day", e.target.value)} />
              <p className="text-[10px] text-[var(--text-dim)] mt-1">Hard cap — a clipper can't submit more than this to this campaign per day.</p>
            </div>

            {/* Submission freshness deadline */}
            <div>
              <label className="text-xs text-[var(--text-muted)] mb-1 block">Submission deadline <span className="text-[var(--border-strong)]">(days, 0 = no deadline)</span></label>
              <input type="number" placeholder="e.g. 2" value={form.max_post_age_days} onChange={(e) => f("max_post_age_days", e.target.value)} />
              <p className="text-[10px] text-[var(--text-dim)] mt-1">Rejects clips posted more than this many days ago. Instagram post dates are checked automatically; for other platforms the clipper enters the date.</p>
            </div>

            {/* Status */}
            <div>
              <label className="text-xs text-[var(--text-muted)] mb-1 block">Status</label>
              <select value={form.status} onChange={(e) => f("status", e.target.value)}>
                <option value="active">Active</option>
                <option value="paused">Paused</option>
                <option value="closed">Closed</option>
              </select>
            </div>

            {/* Clip approval mode — 2 options only */}
            <div className="sm:col-span-2">
              <label className="text-xs text-[var(--text-muted)] mb-2 block">Clip Approval Mode *</label>
              <div className="grid grid-cols-2 gap-2">
                {[
                  { value: "manual", label: "Manual Review", desc: "Admin approves each clip" },
                  { value: "auto_min_views", label: "Auto on Min Views", desc: "Auto-approved when views threshold is met" },
                ].map(({ value, label, desc }) => (
                  <button key={value} type="button" onClick={() => f("approval_type", value)}
                    className={`p-2.5 rounded-lg text-left text-xs border transition-all ${
                      form.approval_type === value
                        ? "bg-[#FF6B00]/10 border-[#FF6B00] text-[#FF6B00]"
                        : "bg-[var(--bg)] border-[var(--border-strong)] text-[var(--text-muted)] hover:border-[var(--text-dim)]"
                    }`}>
                    <div className="font-medium mb-0.5">{label}</div>
                    <div className={`text-[10px] leading-tight ${form.approval_type === value ? "text-[#FF6B00]/70" : "text-[var(--text-dim)]"}`}>{desc}</div>
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Volume-based pricing (optional) — works for CPM and Flat Rate */}
          <div className="border-t border-[var(--border)] pt-3 mb-3">
            <p className="text-xs font-semibold text-[var(--text-strong)] mb-1">Volume-based pricing <span className="text-[var(--text-dim)] font-normal">(optional — leave blank/0 to disable)</span></p>
            <p className="text-[10px] text-[var(--text-dim)] mb-3 leading-relaxed">
              Rewards clippers by volume. Counts only approved clips that meet Min Views, by submission date (IST).
              These rates are applied when you close/settle the campaign.
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="text-xs text-[var(--text-muted)] mb-1 block">Daily quota <span className="text-[var(--border-strong)]">(clips/day)</span></label>
                <input type="number" placeholder="e.g. 20 (0 = off)" value={form.daily_quota} onChange={(e) => f("daily_quota", e.target.value)} />
              </div>
              <div>
                <label className="text-xs text-[var(--text-muted)] mb-1 block">
                  {form.payment_type === "flat" ? "Low rate" : "Low CPM"}{" "}
                  <span className="text-[var(--border-strong)]">({form.payment_type === "flat" ? "₹ per video" : "₹ per 1K views"}, under daily quota)</span>
                </label>
                <input type="number" placeholder="e.g. 5" value={form.low_cpm} onChange={(e) => f("low_cpm", e.target.value)} />
              </div>
              <div>
                <label className="text-xs text-[var(--text-muted)] mb-1 block">Monthly quota <span className="text-[var(--border-strong)]">(clips/month)</span></label>
                <input type="number" placeholder="e.g. 600 (0 = off)" value={form.monthly_quota} onChange={(e) => f("monthly_quota", e.target.value)} />
              </div>
              <div>
                <label className="text-xs text-[var(--text-muted)] mb-1 block">Monthly bonus <span className="text-[var(--border-strong)]">(₹ flat, when quota reached)</span></label>
                <input type="number" placeholder="e.g. 2000" value={form.monthly_bonus} onChange={(e) => f("monthly_bonus", e.target.value)} />
              </div>
            </div>
            <div className="text-[10px] text-[var(--text-dim)] mt-2 leading-relaxed">
              On a day a clipper hits the daily quota, all that day's clips earn the {form.payment_type === "flat" ? `full rate (₹${form.flat_rate || "—"}/video)` : `default CPM (₹${form.cpm || "—"})`}; below it, all earn the low {form.payment_type === "flat" ? "rate" : "CPM"}. Hitting the monthly quota adds the flat bonus once.
            </div>
          </div>

          {/* Content Resources */}
          <div className="border-t border-[var(--border)] pt-3 mb-3">
            <p className="text-xs font-semibold text-[var(--text-strong)] mb-3">Content Resources <span className="text-[var(--border-strong)] font-normal">(shown to clippers)</span></p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {/* Drive link(s) — one per line, same convention as Tags below,
                  so a campaign can point to several content folders/files
                  instead of just one. Each line renders as its own resource
                  card on the clipper's campaign page. */}
              <div className="sm:col-span-2">
                <label className="text-xs text-[var(--text-muted)] mb-1 flex items-center gap-1 block"><HardDrive size={11} /> Content Links <span className="text-[var(--border-strong)] font-normal ml-1">(one per line — Drive folders, files, anything)</span></label>
                <textarea
                  rows={3}
                  placeholder={"https://drive.google.com/...\nhttps://drive.google.com/..."}
                  value={form.drive_link}
                  onChange={(e) => f("drive_link", e.target.value)}
                  className="w-full resize-none text-sm"
                  style={{ background: "var(--input-bg, var(--bg))", border: "1px solid var(--border-strong)", borderRadius: "0.5rem", padding: "0.5rem 0.75rem", color: "var(--text)", outline: "none" }}
                />
              </div>

              {/* Audio link */}
              <div>
                <label className="text-xs text-[var(--text-muted)] mb-1 flex items-center gap-1 block"><Music size={11} /> Audio / Music Link</label>
                <input placeholder="Instagram audio, Spotify..." value={form.audio_link} onChange={(e) => f("audio_link", e.target.value)} />
              </div>

              {/* Logo upload */}
              <div>
                <label className="text-xs text-[var(--text-muted)] mb-1 block">Campaign Logo <span className="text-[var(--border-strong)]">(optional)</span></label>
                <div className="flex gap-2 items-center">
                  <button type="button" onClick={() => { const el = document.getElementById("logo-img-input"); el && el.click(); }}
                    className="flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[var(--border-strong)] bg-[var(--bg)] text-xs text-[var(--text-muted)] hover:border-[var(--text-dim)] transition-all">
                    <ImageIcon size={13} /> Upload Logo
                  </button>
                  <input id="logo-img-input" type="file" accept="image/*" className="hidden" onChange={handleLogoUpload} />
                  {form.logo_image && <span className="text-[10px] text-green-500">Logo uploaded</span>}
                  {form.logo_image && (
                    <button type="button" onClick={() => f("logo_image", "")} className="text-[10px] text-red-400 hover:text-red-300">✕ Remove</button>
                  )}
                </div>
                {form.logo_image && (
                  <img src={form.logo_image} alt="logo" className="mt-2 h-10 w-10 rounded-lg object-contain bg-[var(--bg)] border border-[var(--border)]" onError={(e) => (e.target.style.display = "none")} />
                )}
              </div>

              {/* Content notes */}
              <div>
                <label className="text-xs text-[var(--text-muted)] mb-1 flex items-center gap-1 block"><LinkIcon size={11} /> Additional Links / Notes</label>
                <textarea
                  rows={3}
                  placeholder={"Extra links, hashtags, posting instructions..."}
                  value={form.content_notes}
                  onChange={(e) => f("content_notes", e.target.value)}
                  className="w-full resize-none text-sm"
                  style={{ background: "var(--input-bg, var(--bg))", border: "1px solid var(--border-strong)", borderRadius: "0.5rem", padding: "0.5rem 0.75rem", color: "var(--text)", outline: "none" }}
                />
              </div>

              {/* Text on Screen / Caption Script */}
              <div className="sm:col-span-2">
                <label className="text-xs text-[var(--text-muted)] mb-1 flex items-center gap-1 block"><Type size={11} /> Text on Screen <span className="text-[var(--border-strong)] font-normal ml-1">(on-screen text clippers must add to videos)</span></label>
                <textarea
                  rows={4}
                  placeholder={"e.g. Nitro Circus Summer U.S. Tour"}
                  value={form.screen_text}
                  onChange={(e) => f("screen_text", e.target.value)}
                  className="w-full resize-none text-sm font-mono"
                  style={{ background: "var(--input-bg, var(--bg))", border: "1px solid var(--border-strong)", borderRadius: "0.5rem", padding: "0.5rem 0.75rem", color: "var(--text)", outline: "none" }}
                />
              </div>

              {/* Tags */}
              <div className="sm:col-span-2">
                <label className="text-xs text-[var(--text-muted)] mb-1 flex items-center gap-1 block"><Hash size={11} /> Tags <span className="text-[var(--border-strong)] font-normal ml-1">(one per line — accounts clippers must tag)</span></label>
                <textarea
                  rows={3}
                  placeholder={"Instagram: @nitrocircus\nTikTok: @nitrocircus"}
                  value={form.tags}
                  onChange={(e) => f("tags", e.target.value)}
                  className="w-full resize-none text-sm"
                  style={{ background: "var(--input-bg, var(--bg))", border: "1px solid var(--border-strong)", borderRadius: "0.5rem", padding: "0.5rem 0.75rem", color: "var(--text)", outline: "none" }}
                />
              </div>

              {/* Captions */}
              <div className="sm:col-span-2">
                <label className="text-xs text-[var(--text-muted)] mb-1 flex items-center gap-1 block"><MessageSquare size={11} /> Captions <span className="text-[var(--border-strong)] font-normal ml-1">(paste the caption/prompt clippers will copy)</span></label>
                <textarea
                  rows={5}
                  placeholder={"Ready to ride? 🏁 The new season starts now — link in bio for tickets. #NitroCircus #SummerTour"}
                  value={form.captions}
                  onChange={(e) => f("captions", e.target.value)}
                  className="w-full resize-none text-sm"
                  style={{ background: "var(--input-bg, var(--bg))", border: "1px solid var(--border-strong)", borderRadius: "0.5rem", padding: "0.5rem 0.75rem", color: "var(--text)", outline: "none" }}
                />
              </div>

              {/* Video Guidelines */}
              <div className="sm:col-span-2">
                <label className="text-xs text-[var(--text-muted)] mb-1 flex items-center gap-1 block"><ListChecks size={11} /> Video Guidelines <span className="text-[var(--border-strong)] font-normal ml-1">(one rule per line)</span></label>
                <textarea
                  rows={4}
                  placeholder={"Video MUST be from the approved clips\n10 seconds or longer\nContent must be positive"}
                  value={form.video_guidelines}
                  onChange={(e) => f("video_guidelines", e.target.value)}
                  className="w-full resize-none text-sm"
                  style={{ background: "var(--input-bg, var(--bg))", border: "1px solid var(--border-strong)", borderRadius: "0.5rem", padding: "0.5rem 0.75rem", color: "var(--text)", outline: "none" }}
                />
              </div>
            </div>
          </div>

          {/* Preview cover image */}
          {form.cover_image && (
            <div className="mb-3">
              <div className="text-xs text-[var(--text-dim)] mb-1">Cover preview:</div>
              <img src={form.cover_image} alt="cover" className="h-16 rounded-lg object-cover w-full" onError={(e) => (e.target.style.display = "none")} />
            </div>
          )}

          <div className="flex gap-2">
            <button className="btn-primary" onClick={handleSave}>{editing ? "Save Changes" : "Create Campaign"}</button>
            <button className="btn-ghost" onClick={() => setShowForm(false)}>Cancel</button>
          </div>
        </div>
      )}

      {loading ? (
        <div className="text-center py-16 text-[var(--text-dim)] text-sm animate-pulse">Loading...</div>
      ) : campaigns.length === 0 ? (
        <div className="text-center py-16">
          <Megaphone size={32} className="mx-auto text-[var(--border-strong)] mb-3" />
          <p className="text-[var(--text-dim)] text-sm">No campaigns yet. Create your first one!</p>
        </div>
      ) : filteredCampaigns.length === 0 ? (
        <div className="text-center py-16">
          <Search size={32} className="mx-auto text-[var(--border-strong)] mb-3" />
          <p className="text-[var(--text-dim)] text-sm">No campaigns match "{search}"</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          {[...filteredCampaigns].sort((a, b) => (STATUS_RANK[a.status] ?? 1) - (STATUS_RANK[b.status] ?? 1)).map((c, i) => {
            const totalPaid = parseFloat(c.total_earned || 0);
            const maxPayout = parseFloat(c.max_payout || 0);
            const progress = maxPayout > 0 ? Math.min((totalPaid / maxPayout) * 100, 100) : 8;
            const rateLabel = c.payment_type === "flat" ? `₹${c.flat_rate}/video` : `₹${c.cpm}/1K views`;
            const trackingOff = Number(c.tracking_enabled) === 0;
            const dleft = daysLeft(c.created_at, c.duration_days);
            const dim = c.status !== "active";
            return (
            <div key={c.id} className="rounded-2xl overflow-hidden border border-[var(--border)] bg-[var(--surface)] hover:border-[var(--border-strong)] transition-all flex flex-col"
              style={{ opacity: dim ? 0.6 : 1 }}>
              {/* Clipper-style visual banner */}
              <div className="relative" style={{ minHeight: 160 }}>
                {c.cover_image ? (
                  <>
                    <img src={c.cover_image} alt="" className="absolute inset-0 w-full h-full object-cover" onError={(e) => { e.target.style.display = "none"; }} />
                    <div className="absolute inset-0" style={{ background: "linear-gradient(to top, rgba(0,0,0,0.9) 0%, rgba(0,0,0,0.35) 55%, rgba(0,0,0,0.1) 100%)" }} />
                  </>
                ) : (
                  <div className="absolute inset-0" style={{ background: GRADIENTS[i % GRADIENTS.length] }} />
                )}

                {/* Platform dots */}
                <div className="absolute top-3 right-3 flex gap-1">
                  <span className="w-4 h-4 rounded-full" style={{ background: "#ff0050", opacity: 0.85 }} />
                  <span className="w-4 h-4 rounded-full" style={{ background: "#E1306C", opacity: 0.85 }} />
                  <span className="w-4 h-4 rounded-full" style={{ background: "#FF0000", opacity: 0.85 }} />
                </div>

                {/* Status / access badges */}
                <div className="absolute top-3 left-3 flex flex-wrap gap-1.5 max-w-[70%]">
                  <span className={`text-[10px] px-2 py-0.5 rounded-full border ${
                    c.status === "active"
                      ? "bg-green-900/60 text-green-300 border-green-700/40"
                      : "bg-[var(--border)] text-[var(--text-muted)] border-[var(--border-strong)]"
                  }`}>{c.status}</span>
                  {trackingOff && (
                    <span className="text-[10px] px-2 py-0.5 rounded-full bg-yellow-900/60 text-yellow-300 border border-yellow-700/40">Tracking off</span>
                  )}
                  {c.join_type === "approval" && (
                    <span className="text-[10px] px-2 py-0.5 rounded-full bg-blue-900/60 text-blue-300 border border-blue-700/40">Apply to Join</span>
                  )}
                  {dleft !== null && (
                    <span className={`text-[10px] px-2 py-0.5 rounded-full border ${dleft <= 3 ? "bg-red-900/60 text-red-300 border-red-700/40" : "bg-[#FF6B00]/20 text-[#FF9900] border-[#FF6B00]/40"}`}>
                      ⏳ {deadlineLabel(dleft)}
                    </span>
                  )}
                  {c.fully_paid && (
                    <span className="text-[10px] px-2 py-0.5 rounded-full bg-green-900/60 text-green-300 border border-green-700/40">✓ Paid</span>
                  )}
                  {!c.fully_paid && c.pending_clippers?.length > 0 && (
                    <span
                      className="text-[10px] px-2 py-0.5 rounded-full bg-yellow-900/60 text-yellow-300 border border-yellow-700/40"
                      title={c.pending_clippers.map((p) => p.name).join(", ")}
                    >
                      {c.pending_clippers.length} pending payment
                    </span>
                  )}
                </div>

                {/* Title + rate + progress */}
                <div className="absolute bottom-0 left-0 right-0 p-3.5">
                  <div className="text-white font-bold text-base leading-tight" style={{ textShadow: "0 1px 3px rgba(0,0,0,0.4)" }}>{c.name}</div>
                  <div className="text-[#FFb865] text-xs font-semibold mt-0.5 mb-2">{rateLabel}</div>
                  <div className="h-1.5 rounded-full overflow-hidden" style={{ background: "rgba(255,255,255,0.15)" }}>
                    <div className="h-full rounded-full" style={{ width: `${progress}%`, background: "linear-gradient(90deg,#FF6B00,#FF9900)" }} />
                  </div>
                  <div className="flex items-center justify-between text-[10px] text-white/70 mt-1.5">
                    <span className="flex items-center gap-1"><Eye size={10} /> {(c.total_views || 0).toLocaleString()} views</span>
                    <span>₹{totalPaid.toFixed(0)} paid{maxPayout > 0 ? ` / ₹${maxPayout.toLocaleString()}` : ""}</span>
                  </div>
                </div>
              </div>

              {/* Admin controls */}
              <div className="p-3.5 flex flex-col flex-1">
                {c.description && <p className="text-xs text-[var(--text-dim)] mb-3 line-clamp-2">{c.description}</p>}

                <div className="grid grid-cols-3 gap-2 mb-3">
                  <Stat label="Submissions" value={c.total_submissions || 0} />
                  <Stat label="Approved" value={c.approved_count || 0} />
                  <Stat label={c.min_views > 0 ? "Min Views" : "Total Views"} value={c.min_views > 0 ? c.min_views.toLocaleString() : (c.total_views || 0).toLocaleString()} />
                </div>

                {/* Quick status switch — no need to open Edit just to flip this */}
                <div className="flex gap-1.5 mb-2 p-1 rounded-lg bg-[var(--bg)] border border-[var(--border)]">
                  {[
                    { value: "active", label: "Active", icon: PlayCircle, color: "text-green-400 bg-green-400/10 border-green-400/30" },
                    { value: "paused", label: "Paused", icon: PauseCircle, color: "text-yellow-400 bg-yellow-400/10 border-yellow-400/30" },
                    { value: "closed", label: "Closed", icon: StopCircle, color: "text-red-400 bg-red-400/10 border-red-400/30" },
                  ].map(({ value, label, icon: Icon, color }) => (
                    <button key={value} onClick={() => quickSetStatus(c, value)}
                      className={`flex-1 flex items-center justify-center gap-1 py-1.5 rounded-md text-[11px] font-medium border transition-all ${
                        c.status === value ? color : "text-[var(--text-dim)] border-transparent hover:text-[var(--text-strong)] hover:bg-[var(--border)]"
                      }`}>
                      <Icon size={12} /> {label}
                    </button>
                  ))}
                </div>

                {/* Admin action buttons — their own wrapping row so nothing overlaps */}
                <div className="flex flex-wrap gap-2 mb-2">
                  <button onClick={() => toggleTracking(c)}
                    className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border transition-all ${
                      trackingOff
                        ? "text-green-400 border-green-400/30 hover:bg-green-400/10"
                        : "text-[var(--text-muted)] border-[var(--border-strong)] hover:text-yellow-400 hover:border-yellow-400/30 hover:bg-yellow-400/10"
                    }`}
                    title={trackingOff ? "Resume view tracking" : "Stop view tracking (freezes payouts)"}>
                    {trackingOff ? <><Radio size={13} /> Resume</> : <><PauseCircle size={13} /> Stop tracking</>}
                  </button>
                  <button onClick={() => startEdit(c)}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium text-[var(--text-muted)] hover:text-[var(--text-strong)] hover:bg-[var(--border)] border border-[var(--border-strong)] hover:border-[var(--text-dim)] transition-all">
                    <Pencil size={13} /> Edit
                  </button>
                  <button onClick={() => handleDelete(c.id)}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium text-[var(--text-muted)] hover:text-red-400 hover:bg-red-400/10 border border-[var(--border-strong)] hover:border-red-400/30 transition-all">
                    <Trash2 size={13} /> Delete
                  </button>
                </div>

                <button onClick={() => navigate(`/admin/submissions?campaign=${encodeURIComponent(c.name)}`)}
                  className="w-full flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium text-[var(--text-muted)] hover:text-[var(--text-strong)] bg-[var(--bg)] hover:bg-[var(--border)] border border-[var(--border-strong)] hover:border-[var(--text-dim)] transition-all">
                  <Video size={13} /> View submissions
                  {Number(c.total_submissions) > 0 && <span className="text-[#FF6B00] font-mono">({c.total_submissions})</span>}
                </button>

                {/* Payout preview (effective earnings incl. volume rules) */}
                <button onClick={() => toggleEarnings(c.id)}
                  className="mt-2 w-full flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium text-[var(--text-muted)] hover:text-[#FF6B00] bg-[var(--bg)] hover:bg-[#FF6B00]/5 border border-[var(--border-strong)] hover:border-[#FF6B00]/40 transition-all">
                  <Wallet size={13} /> Payout preview
                  {earningsPanel === c.id ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
                </button>
                {earningsPanel === c.id && (
                  <div className="mt-2 rounded-lg border border-[var(--border)] bg-[var(--bg)] p-3">
                    {!earningsMap[c.id] ? (
                      <div className="text-xs text-[var(--text-dim)] animate-pulse py-2 text-center">Calculating…</div>
                    ) : earningsMap[c.id].rows.length === 0 ? (
                      <div className="text-xs text-[var(--text-dim)] py-2 text-center">No payable clips yet.</div>
                    ) : (
                      <>
                        <div className="flex items-center justify-between mb-2">
                          <span className="text-[10px] uppercase tracking-wider text-[var(--text-dim)]">Per clipper (effective)</span>
                          {earningsMap[c.id].tiered
                            ? <span className="text-[9px] px-1.5 py-0.5 rounded-full bg-[#FF6B00]/10 text-[#FF6B00] border border-[#FF6B00]/20">volume rules on</span>
                            : <span className="text-[9px] text-[var(--text-dim)]">flat rate</span>}
                        </div>
                        <div className="space-y-1.5">
                          {earningsMap[c.id].rows.map((r) => (
                            <div key={r.clipper_id} className="flex items-center justify-between gap-2 text-xs">
                              <div className="min-w-0">
                                <div className="text-[var(--text-strong)] truncate">{r.clipper_name}</div>
                                <div className="text-[10px] text-[var(--text-dim)]">
                                  {r.qualifying} clip{r.qualifying !== 1 ? "s" : ""} · {Number(r.views).toLocaleString()} views
                                  {r.bonus > 0 && <span className="text-[#FF6B00]"> · +₹{r.bonus.toFixed(0)} bonus</span>}
                                </div>
                              </div>
                              <div className="text-sm font-mono font-bold text-[#FF6B00] flex-shrink-0">₹{Number(r.total).toFixed(2)}</div>
                            </div>
                          ))}
                        </div>
                        <div className="mt-2 pt-2 border-t border-[var(--border)] flex items-center justify-between text-xs">
                          <span className="text-[var(--text-dim)]">Total</span>
                          <span className="font-mono font-bold text-[var(--text-strong)]">
                            ₹{earningsMap[c.id].rows.reduce((a, r) => a + Number(r.total), 0).toFixed(2)}
                          </span>
                        </div>
                        <div className="text-[10px] text-[var(--text-dim)] mt-2">These become the payouts when you close / stop tracking.</div>
                      </>
                    )}
                  </div>
                )}
              {/* External submission queue progress */}
              {(() => {
                const qs = queueStats[c.id];
                if (!qs || Number(qs.approved) === 0) return null;
                const total = Number(qs.approved);
                const done = Number(qs.submitted);
                const pending = Number(qs.pending_ext);
                const pct = total > 0 ? Math.round((done / total) * 100) : 0;
                return (
                  <div className="mt-3 pt-3 border-t border-[var(--border)]">
                    <div className="flex items-center justify-between mb-1.5">
                      <div className="flex items-center gap-1.5 text-xs text-[var(--text-dim)]">
                        <Upload size={11} />
                        <span>External submissions</span>
                      </div>
                      <div className="flex items-center gap-2 text-xs">
                        <span className="text-green-400 font-medium">{done} submitted</span>
                        {pending > 0 && (
                          <button onClick={() => navigate("/admin/submissions")}
                            className="text-[#FF6B00] font-medium hover:underline">
                            {pending} pending
                          </button>
                        )}
                        {Number(qs.skipped) > 0 && <span className="text-[var(--text-dim)]">{qs.skipped} skipped</span>}
                      </div>
                    </div>
                    <div className="h-1.5 rounded-full bg-[var(--border)] overflow-hidden">
                      <div className="h-full rounded-full bg-green-500 transition-all"
                        style={{ width: `${pct}%` }} />
                    </div>
                  </div>
                );
              })()}

              <div className="mt-2 flex items-center justify-between">
                <div className="text-xs text-[#FF6B00] font-mono">
                  Total Paid Out: ₹{parseFloat(c.total_earned || 0).toFixed(2)}
                  {c.min_views > 0 && <span className="text-[var(--text-dim)] ml-3">· Min {c.min_views.toLocaleString()} views</span>}
                </div>
                {(c.join_type === "approval" || c.join_type === "private") && (
                  <button onClick={() => toggleMembers(c.id)}
                    className="flex items-center gap-1 text-xs text-[var(--text-muted)] hover:text-[var(--text-strong)] transition-colors">
                    <Users size={12} /> {c.join_type === "private" ? "Clippers" : "Applicants"}
                    {membersPanel === c.id ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
                  </button>
                )}
              </div>

              {/* Members panel — applicants (approval) + invited clippers (private) */}
              {membersPanel === c.id && (
                <div className="mt-3 border-t border-[var(--border)] pt-3">
                  {/* Add a clipper directly (approved) */}
                  {(() => {
                    const existing = new Set((membersMap[c.id] || []).map((m) => m.user_id));
                    const options = clippers.filter((cl) => !existing.has(cl.id));
                    return (
                      <div className="mb-3">
                        <select value="" onChange={(e) => { if (e.target.value) addMember(c.id, parseInt(e.target.value)); }}
                          className="w-full text-xs">
                          <option value="">+ Add a clipper…</option>
                          {options.map((cl) => <option key={cl.id} value={cl.id}>{cl.name} ({cl.email})</option>)}
                        </select>
                      </div>
                    );
                  })()}

                  {!membersMap[c.id] ? (
                    <div className="text-xs text-[var(--text-dim)] animate-pulse py-2">Loading...</div>
                  ) : membersMap[c.id].length === 0 ? (
                    <div className="text-xs text-[var(--text-dim)] py-2">No clippers yet — add one above.</div>
                  ) : (
                    <div className="space-y-2">
                      {membersMap[c.id].map((m) => (
                        <div key={m.id} className="flex items-center justify-between gap-2">
                          <div className="flex-1 min-w-0">
                            <div className="text-xs text-[var(--text-strong)] truncate">{m.name}</div>
                            <div className="text-[10px] text-[var(--text-dim)] truncate">{m.email}</div>
                          </div>
                          <span className={`text-[10px] px-1.5 py-0.5 rounded-full shrink-0 ${
                            m.status === "approved" ? "bg-green-900/30 text-green-400 border border-green-700/30"
                            : m.status === "rejected" ? "bg-red-900/30 text-red-400 border border-red-700/30"
                            : "bg-yellow-900/30 text-yellow-400 border border-yellow-700/30"
                          }`}>{m.status === "approved" ? (c.join_type === "private" ? "added" : "approved") : m.status}</span>
                          <div className="flex gap-1 shrink-0">
                            {m.status === "pending" && (
                              <>
                                <button onClick={() => handleMemberAction(c.id, m.user_id, "approved")}
                                  className="p-1 rounded bg-green-900/30 hover:bg-green-900/50 text-green-400 transition-colors" title="Approve">
                                  <Check size={12} />
                                </button>
                                <button onClick={() => handleMemberAction(c.id, m.user_id, "rejected")}
                                  className="p-1 rounded bg-red-900/30 hover:bg-red-900/50 text-red-400 transition-colors" title="Reject">
                                  <X size={12} />
                                </button>
                              </>
                            )}
                            <button onClick={() => removeMember(c.id, m.user_id)}
                              className="p-1 rounded bg-[var(--surface-2)] hover:bg-red-500/15 text-[var(--text-dim)] hover:text-red-500 transition-colors" title="Remove">
                              <Trash2 size={12} />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
              </div>
            </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

function Stat({ label, value }) {
  return (
    <div className="bg-[var(--bg)] rounded-lg p-2.5 border border-[var(--border)]">
      <div className="text-sm font-bold text-[var(--text-strong)] font-mono">{value}</div>
      <div className="text-xs text-[var(--text-dim)]">{label}</div>
    </div>
  );
}
