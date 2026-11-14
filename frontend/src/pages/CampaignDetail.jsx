import { useEffect, useState } from "react";
import { useParams, useNavigate, Link } from "react-router-dom";
import {
  ArrowLeft, Upload, CheckCircle, Clock, XCircle, ExternalLink,
  Loader, AlertTriangle, UserCheck, Send, HardDrive, Music,
  Trophy, Film, Lock, Copy, Check as CheckIcon, X, Plus,
} from "lucide-react";
import api from "../utils/api";
import { getCached, setCached } from "../utils/cache";
import { formatDateTime, daysLeft, deadlineLabel } from "../utils/format";

const STATUS_TABS = ["All", "Pending", "Accepted", "Rejected"];

export default function CampaignDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const currentUser = JSON.parse(localStorage.getItem("ct_user") || "{}");

  const [campaign, setCampaign] = useState(null);
  const [submissions, setSubmissions] = useState([]);
  const [leaderboard, setLeaderboard] = useState([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState("All");
  const [activeSection, setActiveSection] = useState("Details");

  const [applying, setApplying] = useState(false);
  const [applyError, setApplyError] = useState("");
  const [membership, setMembership] = useState(null);

  const [copied, setCopied] = useState(false);
  const [showSubmit, setShowSubmit] = useState(false);
  const [urls, setUrls] = useState([""]);
  const [dates, setDates] = useState([""]); // parallel per-row post date (non-IG, when a deadline is set)
  const [submitting, setSubmitting] = useState(false);
  const [submitSuccess, setSubmitSuccess] = useState("");
  const [submitError, setSubmitError] = useState("");
  const [skippedList, setSkippedList] = useState([]);

  const setUrlAt = (i, v) => setUrls((u) => u.map((x, idx) => (idx === i ? v : x)));
  const setDateAt = (i, v) => setDates((d) => d.map((x, idx) => (idx === i ? v : x)));
  const addUrl = () => { setUrls((u) => [...u, ""]); setDates((d) => [...d, ""]); };
  // With only one row left there's nothing to delete down to — clear it in
  // place instead, so the remove button still does something useful (and
  // can stay visible on every row, not just once a second one's been added).
  const removeUrl = (i) => {
    if (urls.length <= 1) { setUrlAt(i, ""); setDateAt(i, ""); return; }
    setUrls((u) => u.filter((_, idx) => idx !== i));
    setDates((d) => d.filter((_, idx) => idx !== i));
  };

  // Cover/logo images are base64 (up to ~350KB combined) and never change out
  // from under an already-open campaign — they only need to be downloaded
  // once per device. getCached persists across app restarts (localStorage,
  // see utils/cache.js), so once this campaign's images have been fetched on
  // this device, every later visit (today, next week, after a PWA relaunch)
  // asks the server to skip them (?images=0) and reuses what's cached
  // instead of re-downloading them on every single open.
  const imageCacheKey = `campaign_images_${id}`;
  const loadData = () => {
    const cachedImages = getCached(imageCacheKey);
    const q = cachedImages ? "?images=0" : "";
    return Promise.all([
      api.get(`/campaigns/${id}${q}`),
      api.get(`/campaigns/${id}/submissions`),
      api.get(`/campaigns/${id}/leaderboard`),
    ]).then(([campRes, subRes, lbRes]) => {
      if (!campRes.data) { navigate("/dashboard"); return; }
      const camp = cachedImages
        ? { ...campRes.data, cover_image: cachedImages.cover_image, logo_image: cachedImages.logo_image }
        : campRes.data;
      if (!cachedImages) {
        setCached(imageCacheKey, { cover_image: camp.cover_image || "", logo_image: camp.logo_image || "" });
      }
      setCampaign(camp);
      setMembership(camp.my_membership || null);
      setSubmissions(subRes.data);
      setLeaderboard(lbRes.data);
    }).catch(() => navigate("/dashboard")).finally(() => setLoading(false));
  };

  useEffect(() => { loadData(); }, [id]);

  const handleApply = async () => {
    setApplying(true);
    setApplyError("");
    try {
      await api.post(`/campaigns/${id}/apply`);
      setMembership("pending");
    } catch (err) {
      setApplyError(err.response?.data?.error || "Failed to apply");
    } finally {
      setApplying(false);
    }
  };

  const handleSubmit = async () => {
    setSubmitError(""); setSubmitSuccess(""); setSkippedList([]);
    const list = urls.map((u) => u.trim()).filter(Boolean);
    if (!list.length) return setSubmitError("Add at least one video URL");
    // Post dates the clipper entered (used for the freshness deadline on non-IG clips).
    const posted_dates = {};
    urls.forEach((u, i) => { const url = u.trim(); if (url && dates[i]) posted_dates[url] = dates[i]; });
    setSubmitting(true);
    try {
      const res = await api.post("/submissions/bulk", { campaign_id: parseInt(id), video_urls: list, posted_dates });
      const { submitted, skipped } = res.data;
      setSkippedList(skipped || []);
      if (submitted > 0) {
        setSubmitSuccess(`${submitted} clip${submitted !== 1 ? "s" : ""} submitted! Views are tracked automatically.${skipped?.length ? ` ${skipped.length} skipped.` : ""}`);
        setUrls([""]);
        setDates([""]);
        const subRes = await api.get(`/campaigns/${id}/submissions`);
        setSubmissions(subRes.data);
        // Close on its own a moment after any successful submit — at least
        // one clip went through, so "still there" is the actual complaint
        // this is fixing. (Previously this only closed when nothing was
        // ALSO skipped, which in practice is close to "never", since a
        // skip — even an unrelated one in the same batch — kept it open
        // every time.) The success/skip summary is still visible for this
        // same window before it closes.
        setTimeout(() => { setShowSubmit(false); setSubmitSuccess(""); }, 1400);
      } else {
        setSubmitError(skipped?.length ? "Nothing submitted — see the skipped list below." : "Nothing submitted.");
      }
    } catch (err) {
      setSubmitError(err.response?.data?.error || "Submission failed");
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) return <div className="flex items-center justify-center py-32 text-[var(--text-dim)] text-sm animate-pulse">Loading...</div>;
  if (!campaign) return null;

  const approved = submissions.filter((s) => s.status === "approved");
  const totalViews = approved.reduce((a, s) => a + parseInt(s.views || 0), 0);
  const totalEarned = approved.reduce((a, s) => a + parseFloat(s.earnings || 0), 0);
  const totalPaid = parseFloat(campaign.total_earned || 0);
  const maxPayout = parseFloat(campaign.max_payout || 0);
  const progress = maxPayout > 0 ? Math.min((totalPaid / maxPayout) * 100, 100) : 5;

  const myRank = leaderboard.findIndex((r) => Number(r.clipper_id) === currentUser.id) + 1;

  const isApprovalCampaign = campaign.join_type === "approval";
  const canSubmit = !isApprovalCampaign || membership === "approved";
  const resourcesVisible = !isApprovalCampaign || membership === "approved";

  // Daily submission cap (per campaign per clipper, IST day). 0 = no limit.
  const istDayStr = (dt) => {
    const base = dt ? new Date(String(dt).replace(" ", "T") + "Z").getTime() : Date.now();
    return new Date(base + 5.5 * 3600 * 1000).toISOString().slice(0, 10);
  };
  const hasDailyCap = Number(campaign.max_per_day) > 0;
  const dailyCap = hasDailyCap ? Number(campaign.max_per_day) : Infinity;
  const usedToday = submissions.filter((s) => s.status !== "rejected" && istDayStr(s.submitted_at) === istDayStr(null)).length;
  const remainingToday = hasDailyCap ? Math.max(0, dailyCap - usedToday) : Infinity;
  const readyCount = urls.filter((u) => u.trim()).length;

  // Freshness deadline (days). Instagram is auto-checked server-side; other
  // platforms need the clipper to enter each clip's post date.
  const maxPostAge = Number(campaign.max_post_age_days) || 0;
  const isIG = (u) => /instagram\.com/i.test(u);
  const todayStr = new Date().toISOString().slice(0, 10);

  const handleCopy = () => {
    navigator.clipboard.writeText(campaign.screen_text || "");
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const filteredSubs = filter === "All"
    ? submissions
    : submissions.filter((s) => s.status === filter.toLowerCase().replace("accepted", "approved"));

  // Admin can list several content links (one per line), not just one.
  const driveLinks = (campaign.drive_link || "").split("\n").map((l) => l.trim()).filter(Boolean);

  const heroCTA = isApprovalCampaign ? (
    membership === "approved" ? (
      <button
        className="w-full py-3.5 rounded-xl font-bold text-sm bg-[#FF6B00] text-white flex items-center justify-center gap-2 hover:bg-[#e55f00] active:scale-[0.98] transition-all"
        onClick={() => { setShowSubmit(true); }}
      >
        <Upload size={16} /> Submit Clip
      </button>
    ) : membership === "pending" ? (
      <div className="w-full py-3.5 rounded-xl font-semibold text-sm bg-yellow-900/20 border border-yellow-700/30 text-yellow-400 flex items-center justify-center gap-2">
        <Clock size={15} /> Application Pending
      </div>
    ) : membership === "rejected" ? (
      <div className="w-full py-3.5 rounded-xl font-semibold text-sm bg-red-900/20 border border-red-700/30 text-red-400 flex items-center justify-center gap-2">
        <XCircle size={15} /> Application Rejected
      </div>
    ) : (
      <button
        className="w-full py-3.5 rounded-xl font-bold text-sm bg-[#FF6B00] text-white flex items-center justify-center gap-2 hover:bg-[#e55f00] active:scale-[0.98] transition-all"
        onClick={handleApply}
        disabled={applying}
      >
        {applying ? <><Loader size={15} className="animate-spin" /> Applying...</> : "Join Campaign"}
      </button>
    )
  ) : (
    <button
      className="w-full py-3.5 rounded-xl font-bold text-sm bg-[#FF6B00] text-white flex items-center justify-center gap-2 hover:bg-[#e55f00] active:scale-[0.98] transition-all"
      onClick={() => { setShowSubmit(true); }}
    >
      <Upload size={16} /> Submit Clip
    </button>
  );

  return (
    <div className="pb-6">
      {/* ── Hero card ── */}
      <div
        className="rounded-2xl overflow-hidden mb-4 relative"
        style={{ background: "linear-gradient(140deg, #ff7a1a 0%, #ec5f00 55%, #c94f00 100%)" }}
      >
        {campaign.cover_image && (
          <>
            <img
              src={campaign.cover_image}
              alt=""
              className="absolute inset-0 w-full h-full object-cover opacity-25"
              onError={(e) => { e.target.style.display = "none"; }}
            />
            <div className="absolute inset-0" style={{ background: "linear-gradient(to bottom, rgba(10,5,30,0.6) 0%, rgba(10,5,30,0.9) 100%)" }} />
          </>
        )}

        <div className="relative z-10 p-5">
          {/* Back link */}
          <Link to="/dashboard" className="inline-flex items-center gap-1 text-xs text-white/50 hover:text-[var(--text-strong)]/80 mb-4 transition-colors">
            <ArrowLeft size={13} /> Back to Opportunities
          </Link>

          {/* Approval badge */}
          {isApprovalCampaign && (
            <div className="inline-flex items-center gap-1.5 text-[10px] font-semibold text-white/60 border border-white/15 rounded-full px-2.5 py-1 mb-3">
              <UserCheck size={10} /> Verified Account Required
            </div>
          )}

          {applyError && (
            <div className="mb-3 p-2.5 rounded-lg bg-red-900/40 border border-red-800/40 text-red-300 text-xs flex items-center gap-1.5">
              <AlertTriangle size={12} /> {applyError}
            </div>
          )}

          {/* Title + rate */}
          <h1 className="text-2xl font-bold text-white leading-tight mb-1">{campaign.name}</h1>
          <div className="flex items-center gap-2 mb-4 flex-wrap">
            <p className="text-white font-semibold text-sm">
              {campaign.payment_type === "flat" ? `₹${campaign.flat_rate} / video` : `₹${campaign.cpm} / 1K views`}
            </p>
            {(() => {
              const dleft = daysLeft(campaign.created_at, campaign.duration_days);
              if (dleft === null) return null;
              return (
                <span className={`text-[11px] px-2 py-0.5 rounded-full border ${dleft <= 3 ? "bg-red-900/60 text-red-200 border-red-700/50" : "bg-white/10 text-[#FFD9B0] border-[#FF6B00]/40"}`}>
                  ⏳ {deadlineLabel(dleft)}
                </span>
              );
            })()}
          </div>

          {/* Stats grid */}
          <div className="grid grid-cols-3 gap-2 mb-4">
            <div className="bg-white/5 border border-white/10 rounded-xl p-3">
              <div className="text-[9px] text-white/40 uppercase tracking-wider mb-1">MAX PAYOUT</div>
              <div className="text-sm font-bold text-white">{maxPayout > 0 ? `₹${maxPayout.toLocaleString()}` : "—"}</div>
            </div>
            <div className="bg-white/5 border border-white/10 rounded-xl p-3">
              <div className="text-[9px] text-white/40 uppercase tracking-wider mb-1">MIN VIEWS</div>
              <div className="text-sm font-bold text-white">{campaign.min_views > 0 ? campaign.min_views.toLocaleString() : "—"}</div>
            </div>
            <div className="bg-white/5 border border-white/10 rounded-xl p-3">
              <div className="text-[9px] text-white/40 uppercase tracking-wider mb-1">CLIPPERS</div>
              <div className="text-sm font-bold text-white">{campaign.total_clippers || 0}</div>
            </div>
          </div>

          {/* Progress bar */}
          <div className="flex items-center justify-between text-[10px] text-white/35 mb-1.5">
            <span>₹{totalPaid.toFixed(0)} paid out</span>
            {maxPayout > 0 && <span>of ₹{maxPayout.toLocaleString()}</span>}
          </div>
          <div className="h-1.5 rounded-full overflow-hidden mb-4" style={{ background: "rgba(255,255,255,0.1)" }}>
            <div className="h-full rounded-full" style={{ width: `${progress}%`, background: "linear-gradient(90deg, #FF6B00, #FF9900)" }} />
          </div>

          {/* CTA button */}
          {heroCTA}
        </div>
      </div>

      {/* ── Submit sheet — slides up from the bottom ── */}
      {showSubmit && canSubmit && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center">
          <div onClick={() => { setShowSubmit(false); setSubmitError(""); setSubmitSuccess(""); }}
            className="absolute inset-0 bg-black/50 animate-fade-in" />

          <div className="relative w-full sm:max-w-lg bg-[var(--surface)] border-t sm:border border-[var(--border)] rounded-t-2xl sm:rounded-2xl max-h-[90vh] overflow-y-auto animate-sheet-up"
            style={{ paddingBottom: "env(safe-area-inset-bottom)" }}>
            {/* Drag handle */}
            <div className="sm:hidden flex justify-center pt-2.5 pb-1">
              <div className="w-10 h-1 rounded-full bg-[var(--border-strong)]" />
            </div>

            {/* Header */}
            <div className="px-5 pt-3 pb-3 border-b border-[var(--border)] flex items-start justify-between sticky top-0 bg-[var(--surface)] z-10">
              <div className="min-w-0">
                <h2 className="text-base font-bold text-[var(--text-strong)] truncate">Submit to {campaign.name}</h2>
                <p className="text-xs text-[var(--text-muted)] mt-0.5">
                  {campaign.payment_type === "flat" ? `₹${campaign.flat_rate} / video` : `₹${campaign.cpm} / 1K views`}
                  {campaign.min_views > 0 ? ` · Min ${campaign.min_views.toLocaleString()} views` : ""}
                </p>
              </div>
              <button onClick={() => { setShowSubmit(false); setSubmitError(""); setSubmitSuccess(""); }}
                className="p-1 -mr-1 text-[var(--text-muted)] hover:text-[var(--text-strong)] transition-colors flex-shrink-0">
                <X size={20} />
              </button>
            </div>

            <div className="p-5 space-y-3">
              {submitSuccess && (
                <div className="p-3 rounded-lg bg-green-500/10 border border-green-500/25 text-green-600 text-sm flex items-center gap-2">
                  <CheckCircle size={14} /> {submitSuccess}
                </div>
              )}
              {submitError && (
                <div className="p-3 rounded-lg bg-red-500/10 border border-red-500/25 text-red-600 text-sm flex items-center gap-2">
                  <AlertTriangle size={14} /> {submitError}
                </div>
              )}

            <div className="flex items-center justify-between text-xs">
              <span className="text-[var(--text-muted)]">
                {hasDailyCap
                  ? <>Up to {dailyCap} clips/day · <span className={remainingToday > 0 ? "text-[var(--text-strong)]" : "text-red-400"}>{remainingToday} left today</span></>
                  : "No daily limit"}
              </span>
              <span className="text-[var(--text-dim)]">{readyCount} ready</span>
            </div>

            {maxPostAge > 0 && (
              <div className="p-2.5 rounded-lg bg-[#FF6B00]/8 border border-[#FF6B00]/20 text-[11px] text-[var(--text-muted)] flex items-start gap-1.5">
                <Clock size={12} className="text-[#FF6B00] flex-shrink-0 mt-0.5" />
                <span>Clips must be posted within the last {maxPostAge} day{maxPostAge !== 1 ? "s" : ""}. Instagram is checked automatically; for other platforms, add each clip's post date below.</span>
              </div>
            )}

            {urls.map((u, i) => {
              const needDate = maxPostAge > 0 && u.trim() && !isIG(u);
              return (
                <div key={i} className="space-y-1.5">
                  <div className="flex items-center gap-2">
                    <input
                      placeholder="https://www.instagram.com/reel/..."
                      value={u}
                      onChange={(e) => setUrlAt(i, e.target.value)}
                      className="flex-1"
                    />
                    <button onClick={() => removeUrl(i)} title="Remove"
                      className="p-2 text-[var(--text-dim)] hover:text-red-400 hover:bg-red-400/10 rounded-lg transition-colors flex-shrink-0">
                      <X size={15} />
                    </button>
                  </div>
                  {needDate && (
                    <div className="flex items-center gap-2 pl-1">
                      <span className="text-[10px] text-[var(--text-dim)] whitespace-nowrap">Posted on</span>
                      <input type="date" max={todayStr} value={dates[i] || ""}
                        onChange={(e) => setDateAt(i, e.target.value)} className="text-xs flex-1" />
                    </div>
                  )}
                </div>
              );
            })}

            <button
              onClick={addUrl}
              disabled={urls.length >= Math.max(1, remainingToday)}
              className="flex items-center gap-2 w-full py-2.5 rounded-xl border border-dashed border-[var(--border-strong)] text-[var(--text-dim)] hover:border-[#FF6B00]/40 hover:text-[#FF6B00] transition-colors text-sm justify-center disabled:opacity-40 disabled:cursor-not-allowed">
              <Plus size={14} /> Add another clip
            </button>

            <p className="text-[10px] text-[var(--text-dim)]">Paste your clip links — no title needed. Views are tracked automatically.</p>

            {skippedList.length > 0 && (
              <div className="p-3 rounded-lg bg-[var(--surface)] border border-[var(--border)] text-xs space-y-1.5">
                <div className="text-[var(--text-muted)]">Skipped ({skippedList.length}):</div>
                {skippedList.map((s, i) => (
                  <div key={i} className="flex items-center gap-2 text-[var(--text-dim)]">
                    <X size={11} className="text-red-400 flex-shrink-0" />
                    <span className="truncate flex-1 font-mono">{s.url}</span>
                    <span className="text-[var(--text-muted)] flex-shrink-0">{s.reason}</span>
                  </div>
                ))}
              </div>
            )}

            <button onClick={handleSubmit} disabled={submitting || readyCount === 0} className="btn-primary w-full justify-center">
              {submitting
                ? <><Loader size={14} className="animate-spin" /> Submitting...</>
                : <><Upload size={15} /> Submit {readyCount || ""} clip{readyCount !== 1 ? "s" : ""}</>}
            </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Your Performance (only when you have submissions) ── */}
      {submissions.length > 0 && (
        <div className="card mb-4">
          <div className="text-xs font-semibold text-[var(--text-dim)] uppercase tracking-wider mb-3">Your Performance</div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <PerfStat label="Views" value={totalViews.toLocaleString()} />
            <PerfStat label="Earned" value={`₹${totalEarned.toFixed(2)}`} accent />
            <PerfStat
              label="Rank"
              value={myRank > 0 ? `#${myRank} of ${leaderboard.length}` : leaderboard.length > 0 ? `—/${leaderboard.length}` : "—"}
            />
            <PerfStat
              label={campaign.payment_type === "flat" ? "Per Video" : "Per 1K Views"}
              value={campaign.payment_type === "flat" ? `₹${campaign.flat_rate}` : `₹${campaign.cpm}`}
            />
          </div>
          {myRank > 1 && leaderboard[myRank - 2] && (
            <div className="mt-3 text-[11px] text-[var(--text-dim)]">
              {(parseInt(leaderboard[myRank - 2].total_views || 0) - totalViews + 1).toLocaleString()} more views to reach #{myRank - 1}
            </div>
          )}
        </div>
      )}

      {/* ── Tabs ── */}
      <div className="flex gap-1 mb-4 border-b border-[var(--border)]">
        {["Details", "Submissions", "Leaderboard"].map((s) => (
          <button
            key={s}
            onClick={() => setActiveSection(s)}
            className={`px-4 py-2.5 text-sm font-medium transition-all border-b-2 -mb-px ${
              activeSection === s ? "text-[var(--text-strong)] border-[#FF6B00]" : "text-[var(--text-muted)] border-transparent hover:text-[var(--text-strong)]"
            }`}
          >
            {s}
          </button>
        ))}
      </div>

      {/* ── Details tab ── */}
      {activeSection === "Details" && (
        <div className="space-y-4">
          {/* Campaign description */}
          {campaign.description && (
            <p className="text-sm text-[var(--text-muted)] leading-relaxed px-1">{campaign.description}</p>
          )}

          {/* Locked resources (approval campaign, not approved) */}
          {isApprovalCampaign && !resourcesVisible && (campaign.content_notes || campaign.drive_link || campaign.audio_link || campaign.screen_text || campaign.logo_image) && (
            <div className="card border-[var(--border-strong)] text-center py-7">
              <Lock size={28} className="mx-auto text-[var(--text-dim)] mb-3" />
              <p className="text-[var(--text-strong)] font-medium text-sm mb-1">Campaign Resources Locked</p>
              <p className="text-[var(--text-dim)] text-xs leading-relaxed max-w-xs mx-auto">
                Drive files, audio tracks, guidelines, and posting scripts unlock once you're approved.
              </p>
              {membership === null && (
                <button className="btn-primary mt-4 mx-auto" onClick={handleApply} disabled={applying}>
                  {applying ? <><Loader size={14} className="animate-spin" /> Applying...</> : <><Send size={14} /> Apply to Join</>}
                </button>
              )}
            </div>
          )}

          {/* Video Guidelines — shown first so clippers see the rules before
              anything else (what counts, what gets rejected). */}
          {resourcesVisible && campaign.video_guidelines && campaign.video_guidelines.trim() && (
            <BulletSection title="Video Guidelines" text={campaign.video_guidelines} />
          )}

          {/* Campaign Guidelines */}
          {resourcesVisible && campaign.content_notes && (
            <div className="card">
              <h3 className="text-sm font-bold text-[var(--text-strong)] mb-3">🔥 Campaign Guidelines</h3>
              <div className="text-sm text-[var(--text-muted)] whitespace-pre-wrap leading-relaxed">{campaign.content_notes}</div>
            </div>
          )}

          {/* Text on Screen — a small scrollable box, not a full preview.
              Clippers only need to copy this, not read it on the page. */}
          {resourcesVisible && campaign.screen_text && (
            <div className="card">
              <div className="flex items-center justify-between mb-3">
                <h3 className="text-sm font-bold text-[var(--text-strong)] uppercase tracking-wide">Text on Screen</h3>
                <button
                  onClick={handleCopy}
                  className="flex items-center gap-1.5 text-xs px-2.5 py-1 rounded-lg border border-[var(--border-strong)] text-[var(--text-muted)] hover:text-[var(--text-strong)] hover:border-[var(--text-dim)] transition-all"
                >
                  {copied ? <><CheckIcon size={11} className="text-green-400" /> Copied!</> : <><Copy size={11} /> Copy</>}
                </button>
              </div>
              <pre className="text-sm text-[var(--text)] font-mono whitespace-pre-wrap leading-relaxed bg-[var(--bg)] border border-[var(--border)] rounded-xl p-4 overflow-y-auto overflow-x-auto max-h-28">{campaign.screen_text}</pre>
            </div>
          )}

          {/* Tags */}
          {resourcesVisible && campaign.tags && campaign.tags.trim() && (
            <BulletSection title="Tags" intro="Must tag the following:" text={campaign.tags} />
          )}

          {/* Captions — same small scrollable box as Text on Screen. */}
          {resourcesVisible && campaign.captions && campaign.captions.trim() && (
            <CopyableTextCard title="Captions" text={campaign.captions} />
          )}

          {/* Campaign Resources */}
          {resourcesVisible && (campaign.drive_link || campaign.audio_link || campaign.logo_image) && (
            <div className="card">
              <h3 className="text-sm font-bold text-[var(--text-strong)] mb-3">🔗 Campaign Resources</h3>
              <div className="space-y-3">
                {campaign.logo_image && (
                  <div className="flex items-center gap-3 pb-3 border-b border-[var(--border)]">
                    <img
                      src={campaign.logo_image}
                      alt="logo"
                      className="h-10 w-10 rounded-lg object-contain bg-[var(--bg)] border border-[var(--border)] flex-shrink-0"
                      onError={(e) => (e.target.style.display = "none")}
                    />
                    <span className="text-xs text-[var(--text-muted)]">Campaign Logo</span>
                  </div>
                )}
                {driveLinks.map((link, i) => (
                  <a
                    key={i}
                    href={link}
                    target="_blank"
                    rel="noreferrer"
                    className="flex items-center gap-4 p-4 rounded-xl bg-[#0d1f35] border border-[#1a73e8]/30 hover:border-[#1a73e8]/70 transition-all group"
                  >
                    <div className="w-10 h-10 rounded-xl flex items-center justify-center flex-shrink-0" style={{ background: "linear-gradient(135deg,#1a73e8,#4285f4)" }}>
                      <HardDrive size={18} className="text-white" />
                    </div>
                    <div className="flex-1 min-w-0">
                      {/* Fixed white, not var(--text-strong) — this card's
                          background is a hardcoded dark navy in BOTH themes
                          (an intentional "Drive blue" branded card), but
                          --text-strong flips to near-black in light mode,
                          which made the title unreadable against it. */}
                      <div className="text-sm font-semibold text-white">Content Drive{driveLinks.length > 1 ? ` ${i + 1}` : ""}</div>
                      <div className="text-xs text-[#4a8fc4] mt-0.5">Campaign Files &amp; Assets</div>
                    </div>
                    <ExternalLink size={14} className="text-[#4a8fc4] flex-shrink-0 opacity-60 group-hover:opacity-100 transition-opacity" />
                  </a>
                ))}
                {campaign.audio_link && (
                  <a
                    href={campaign.audio_link}
                    target="_blank"
                    rel="noreferrer"
                    className="flex items-center gap-4 p-4 rounded-xl bg-[#1a0f1f] border border-[#833ab4]/30 hover:border-[#fd1d1d]/50 transition-all group"
                  >
                    <div className="w-10 h-10 rounded-xl flex items-center justify-center flex-shrink-0" style={{ background: "linear-gradient(135deg,#833ab4,#fd1d1d,#fcb045)" }}>
                      <Music size={18} className="text-white" />
                    </div>
                    <div className="flex-1 min-w-0">
                      {/* Same fixed-dark-card-needs-fixed-light-text fix as
                          the Drive card above. */}
                      <div className="text-sm font-semibold text-white">Instagram Audio</div>
                      <div className="text-xs text-[#c47ab4] mt-0.5">Campaign Music Track</div>
                    </div>
                    <ExternalLink size={14} className="text-[#c47ab4] flex-shrink-0 opacity-60 group-hover:opacity-100 transition-opacity" />
                  </a>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {/* ── Submissions tab ── */}
      {activeSection === "Submissions" && (
        <div className="space-y-4">
          {submissions.length === 0 ? (
            <div className="rounded-2xl p-5 border border-[var(--border)]" style={{ background: "rgba(255,255,255,0.02)" }}>
              <Film size={22} className="text-[var(--text-dim)] mb-2" />
              {canSubmit ? (
                <>
                  <p className="text-[var(--text-strong)] font-semibold text-sm">Submit your first clip to start earning!</p>
                  <p className="text-[var(--text-dim)] text-xs mt-1 mb-3">Your stats will appear here once you have views.</p>
                  {campaign.min_views > 0 && (
                    <p className="text-[#e3b341] text-xs mb-3 flex items-center gap-1">
                      <AlertTriangle size={11} /> Min. {campaign.min_views.toLocaleString()} views required per clip
                    </p>
                  )}
                  <button className="btn-primary" onClick={() => setShowSubmit(true)}>
                    <Upload size={14} /> Submit Now
                  </button>
                </>
              ) : membership === "pending" ? (
                <>
                  <p className="text-[var(--text-strong)] font-semibold text-sm">Your application is pending review</p>
                  <p className="text-[var(--text-dim)] text-xs mt-1">Once the admin approves you, you'll be able to submit clips.</p>
                </>
              ) : membership === "rejected" ? (
                <>
                  <p className="text-[var(--text-strong)] font-semibold text-sm">Your application was not approved</p>
                  <p className="text-[var(--text-dim)] text-xs mt-1">Contact the admin if you think this is a mistake.</p>
                </>
              ) : (
                <>
                  <p className="text-[var(--text-strong)] font-semibold text-sm">This campaign requires an application</p>
                  <p className="text-[var(--text-dim)] text-xs mt-1 mb-3">Apply to join and start earning once approved.</p>
                  <button className="btn-primary" onClick={handleApply} disabled={applying}>
                    {applying ? <><Loader size={14} className="animate-spin" /> Applying...</> : <><Send size={14} /> Apply to Join</>}
                  </button>
                </>
              )}
            </div>
          ) : (
            <div className="card p-0 overflow-hidden">
              <div className="flex items-center justify-between px-4 py-3 border-b border-[var(--border)]">
                <span className="text-sm font-semibold text-[var(--text-strong)]">Submitted Clips</span>
                <div className="flex gap-1">
                  {STATUS_TABS.map((t) => (
                    <button key={t} onClick={() => setFilter(t)} className={`tab-pill ${filter === t ? "active" : ""}`}>{t}</button>
                  ))}
                </div>
              </div>
              {filteredSubs.length === 0
                ? <div className="py-10 text-center text-[var(--text-dim)] text-sm">No clips with this status</div>
                : filteredSubs.map((sub) => <ClipRow key={sub.id} sub={sub} />)
              }
            </div>
          )}
        </div>
      )}

      {/* ── Leaderboard tab ── */}
      {activeSection === "Leaderboard" && (
        <div className="card">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-sm font-semibold text-[var(--text-strong)]">Leaderboard</h2>
            <span className="text-xs text-[var(--text-dim)]">{leaderboard.length} participant{leaderboard.length !== 1 ? "s" : ""}</span>
          </div>

          {leaderboard.length === 0 ? (
            <div className="py-8 text-center text-[var(--text-dim)] text-sm">No approved submissions yet.</div>
          ) : (
            <div className="space-y-2">
              {leaderboard.map((entry, i) => {
                const rank = i + 1;
                const isMe = Number(entry.clipper_id) === currentUser.id;
                const displayName = isMe ? entry.name : `${entry.name?.[0]?.toUpperCase() || "?"}****`;
                const views = parseInt(entry.total_views || 0);
                const earned = parseFloat(entry.total_earned || 0);

                return (
                  <div
                    key={entry.clipper_id}
                    className={`flex items-center gap-3 px-3 py-2.5 rounded-xl transition-colors ${
                      isMe ? "bg-[#FF6B00]/8 border border-[#FF6B00]/20" : "hover:bg-[var(--surface-3)]"
                    }`}
                  >
                    <div className="w-7 flex-shrink-0 flex items-center justify-center">
                      {rank === 1 ? <Trophy size={16} className="text-yellow-400" />
                        : rank === 2 ? <Trophy size={16} className="text-slate-300" />
                        : rank === 3 ? <Trophy size={16} className="text-amber-600" />
                        : <span className="text-xs text-[var(--text-dim)] font-mono">#{rank}</span>
                      }
                    </div>
                    <div
                      className="w-8 h-8 rounded-full flex items-center justify-center text-xs font-bold flex-shrink-0"
                      style={{ background: isMe ? "linear-gradient(135deg,#FF6B00,#FF9900)" : "linear-gradient(135deg,var(--border),var(--border-strong))", color: isMe ? "white" : "var(--text-muted)" }}
                    >
                      {entry.name?.[0]?.toUpperCase() || "?"}
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className={`text-sm font-medium ${isMe ? "text-[var(--text-strong)]" : "text-[var(--text)]"}`}>{displayName}</span>
                        {isMe && <span className="text-[10px] bg-[#FF6B00] text-white px-1.5 py-0.5 rounded-full font-semibold">YOU</span>}
                      </div>
                      <div className="text-[10px] text-[var(--text-dim)]">{parseInt(entry.clip_count || 0)} clip{entry.clip_count !== 1 ? "s" : ""}</div>
                    </div>
                    <div className="text-right flex-shrink-0">
                      <div className="text-sm font-mono text-[var(--text-strong)]">{views.toLocaleString()}</div>
                      <div className="text-[10px] text-[var(--text-dim)]">₹{earned.toFixed(0)} earned</div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function BulletSection({ title, intro, text }) {
  const lines = text.split("\n").map((l) => l.trim()).filter(Boolean);
  return (
    <div className="card">
      <h3 className="text-sm font-bold text-[var(--text-strong)] mb-3 uppercase tracking-wide">{title}</h3>
      {intro && <p className="text-sm text-[var(--text-muted)] mb-2">{intro}</p>}
      <ul className="space-y-1.5">
        {lines.map((line, i) => (
          <li key={i} className="flex gap-2 text-sm text-[var(--text-muted)] leading-relaxed">
            <span className="text-[#FF6B00] flex-shrink-0 mt-0.5">•</span>
            <span>{line}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

// A paragraph of ready-to-use text (e.g. a caption/prompt) with its own
// click-to-copy button — same look as the "Text on Screen" card, but reusable
// with an independent copied-state so multiple of these on one page don't
// share a single "Copied!" flash.
function CopyableTextCard({ title, text }) {
  const [copied, setCopied] = useState(false);
  const handleCopy = () => {
    navigator.clipboard.writeText(text || "");
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };
  return (
    <div className="card">
      <div className="flex items-center justify-between mb-3">
        <h3 className="text-sm font-bold text-[var(--text-strong)] uppercase tracking-wide">{title}</h3>
        <button
          onClick={handleCopy}
          className="flex items-center gap-1.5 text-xs px-2.5 py-1 rounded-lg border border-[var(--border-strong)] text-[var(--text-muted)] hover:text-[var(--text-strong)] hover:border-[var(--text-dim)] transition-all"
        >
          {copied ? <><CheckIcon size={11} className="text-green-400" /> Copied!</> : <><Copy size={11} /> Copy</>}
        </button>
      </div>
      <pre className="text-sm text-[var(--text)] font-mono whitespace-pre-wrap leading-relaxed bg-[var(--bg)] border border-[var(--border)] rounded-xl p-4 overflow-y-auto overflow-x-auto max-h-28">{text}</pre>
    </div>
  );
}

function PerfStat({ label, value, accent }) {
  return (
    <div className="bg-[var(--bg)] rounded-xl px-3 py-2.5 border border-[var(--border)]">
      <div className="text-[10px] text-[var(--text-dim)] uppercase tracking-wider mb-1">{label}</div>
      <div className={`text-base font-bold font-mono ${accent ? "text-[#FF6B00]" : "text-[var(--text-strong)]"}`}>{value}</div>
    </div>
  );
}

function ClipRow({ sub }) {
  const icon = {
    approved: <CheckCircle size={16} className="text-green-400 flex-shrink-0" />,
    pending: <Clock size={16} className="text-yellow-400 flex-shrink-0" />,
    rejected: <XCircle size={16} className="text-red-400 flex-shrink-0" />,
  };

  const platform = sub.video_url?.includes("instagram") ? "Instagram Reels"
    : sub.video_url?.includes("tiktok") ? "TikTok"
    : sub.title || "Video";

  const lastUpdate = sub.last_view_update
    ? new Date(sub.last_view_update).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
    : null;

  const minViews = parseInt(sub.min_views || 0);
  const views = parseInt(sub.views || 0);
  const meetsMin = minViews === 0 || views >= minViews;
  const needsMore = minViews > 0 && views < minViews;

  return (
    <div className="clip-row">
      {icon[sub.status]}
      <div className="flex-1 min-w-0">
        <a href={sub.video_url} target="_blank" rel="noreferrer"
          className="text-sm text-[var(--text)] hover:text-[#FF6B00] transition-colors inline-flex items-center gap-1">
          {platform} <ExternalLink size={11} className="text-[var(--text-dim)]" />
        </a>
        <div className="flex items-center gap-2 mt-0.5 flex-wrap">
          <span className="text-[10px] text-green-500 flex items-center gap-0.5">
            <span className="w-1.5 h-1.5 rounded-full bg-green-500 inline-block animate-pulse" />
            tracking
          </span>
          {sub.submitted_at && <span className="text-[10px] text-[var(--text-dim)]">· {formatDateTime(sub.submitted_at)}</span>}
          {lastUpdate && <span className="text-[10px] text-[var(--text-dim)]">· updated {lastUpdate}</span>}
          {sub.admin_note && <span className="text-[10px] text-[var(--text-dim)] italic">· {sub.admin_note}</span>}
        </div>
      </div>

      <div className="text-right flex-shrink-0 min-w-[90px]">
        {needsMore ? (
          <div>
            <div className="text-xs font-medium text-[#e3b341]">{views.toLocaleString()} / {minViews.toLocaleString()}</div>
            <div className="text-[10px] text-[var(--text-dim)]">Need {(minViews - views).toLocaleString()} more</div>
          </div>
        ) : (
          <div className="text-sm text-[var(--text-muted)] font-mono">{views.toLocaleString()} views</div>
        )}
      </div>

      <div className="text-sm font-bold font-mono w-20 text-right">
        {sub.status === "approved" && meetsMin
          ? <span className="text-[#FF6B00]">₹{parseFloat(sub.earnings || 0).toFixed(2)}</span>
          : needsMore
            ? <span className="text-[10px] text-[var(--text-dim)] font-normal">min {minViews.toLocaleString()} views</span>
            : <span className="text-[var(--text-dim)]">—</span>
        }
      </div>
    </div>
  );
}
