import { useEffect, useState } from "react";
import { useParams, useNavigate, Link } from "react-router-dom";
<<<<<<< Updated upstream
import { ArrowLeft, Upload, CheckCircle, Clock, XCircle, ExternalLink, Info, Loader, AlertTriangle, Eye } from "lucide-react";
=======
import {
  ArrowLeft, Upload, CheckCircle, Clock, XCircle, ExternalLink, Info,
  Loader, AlertTriangle, UserCheck, Send, HardDrive, Music, Link as LinkIcon,
  Trophy, Eye, Film,
} from "lucide-react";
>>>>>>> Stashed changes
import api from "../utils/api";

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

<<<<<<< Updated upstream
=======
  // Apply flow
  const [applying, setApplying] = useState(false);
  const [applyError, setApplyError] = useState("");
  const [membership, setMembership] = useState(null);

>>>>>>> Stashed changes
  // Submit form
  const [form, setForm] = useState({ video_url: "", title: "" });
  const [submitting, setSubmitting] = useState(false);
  const [submitSuccess, setSubmitSuccess] = useState("");
  const [submitError, setSubmitError] = useState("");

<<<<<<< Updated upstream
  useEffect(() => {
    Promise.all([api.get("/campaigns"), api.get("/submissions")])
      .then(([campRes, subRes]) => {
        const found = campRes.data.find((c) => c.id === parseInt(id));
        if (!found) { navigate("/dashboard"); return; }
        setCampaign(found);
        setSubmissions(subRes.data.filter((s) => s.campaign_id === parseInt(id)));
      })
      .finally(() => setLoading(false));
  }, [id]);
=======
  const loadData = () =>
    Promise.all([
      api.get("/campaigns"),
      api.get("/submissions"),
      api.get(`/campaigns/${id}/leaderboard`),
    ]).then(([campRes, subRes, lbRes]) => {
      const found = campRes.data.find((c) => c.id === parseInt(id));
      if (!found) { navigate("/dashboard"); return; }
      setCampaign(found);
      setMembership(found.my_membership || null);
      setSubmissions(subRes.data.filter((s) => s.campaign_id === parseInt(id)));
      setLeaderboard(lbRes.data);
    }).finally(() => setLoading(false));

  useEffect(() => { loadData(); }, [id]);
>>>>>>> Stashed changes

  const handleSubmit = async () => {
    setSubmitError("");
    if (!form.video_url.trim()) return setSubmitError("Video URL is required");
    setSubmitting(true);
    try {
      await api.post("/submissions", {
        campaign_id: parseInt(id),
        video_url: form.video_url.trim(),
        title: form.title,
      });
      setSubmitSuccess("Clip submitted! Views will be tracked automatically.");
      setForm({ video_url: "", title: "" });
      const subRes = await api.get("/submissions");
      setSubmissions(subRes.data.filter((s) => s.campaign_id === parseInt(id)));
      setActiveSection("Details");
    } catch (err) {
      setSubmitError(err.response?.data?.error || "Submission failed");
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) return <div className="flex items-center justify-center py-32 text-[#484f58] text-sm animate-pulse">Loading...</div>;
  if (!campaign) return null;

  const approved = submissions.filter((s) => s.status === "approved");
  const totalViews = approved.reduce((a, s) => a + parseInt(s.views || 0), 0);
  const totalEarned = approved.reduce((a, s) => a + parseFloat(s.earnings || 0), 0);
  const totalPaid = parseFloat(campaign.total_earned || 0);
  const maxPayout = parseFloat(campaign.max_payout || 0);
  const progress = maxPayout > 0 ? Math.min((totalPaid / maxPayout) * 100, 100) : 5;

  // Leaderboard rank for current user
  const myRank = leaderboard.findIndex((r) => Number(r.clipper_id) === currentUser.id) + 1;
  const myLeaderboardEntry = leaderboard.find((r) => Number(r.clipper_id) === currentUser.id);

  const filteredSubs = filter === "All"
    ? submissions
    : submissions.filter((s) => s.status === filter.toLowerCase().replace("accepted", "approved"));

<<<<<<< Updated upstream
  return (
    <div>
      <Link to="/dashboard" className="inline-flex items-center gap-1.5 text-sm text-[#8b949e] hover:text-white mb-4 transition-colors">
        <ArrowLeft size={15} /> Back to Opportunities
      </Link>

      {/* Hero */}
      <div className="campaign-hero mb-4">
        <div className="flex items-start justify-between mb-4">
          <div>
            <h1 className="text-2xl font-bold text-white">{campaign.name}</h1>
            <p className="text-[#FF6B00] text-base font-medium mt-1">
              {campaign.payment_type === "flat" ? `₹${campaign.flat_rate} / video` : `₹${campaign.cpm} / 1K views`}
            </p>
          </div>
          <button className="btn-primary" onClick={() => setActiveSection("Submit")}>
            <Upload size={15} /> Submit Clips
          </button>
        </div>

        <div className="grid grid-cols-3 sm:grid-cols-4 gap-3 mb-4">
          <HeroStat label={campaign.payment_type === "flat" ? "FLAT RATE" : "CPM RATE"}
            value={campaign.payment_type === "flat" ? `₹${campaign.flat_rate}/vid` : `₹${campaign.cpm}/1K`} />
          <HeroStat label="MIN VIEWS" value={campaign.min_views > 0 ? campaign.min_views.toLocaleString() : "None"} />
          <HeroStat label="SUBMISSIONS" value={campaign.total_submissions || 0} />
          <HeroStat label="TOTAL VIEWS" value={(campaign.total_views || 0).toLocaleString()} />
        </div>
=======
  // Hero CTA button
  const heroButton = isApprovalCampaign ? (
    membership === "approved" ? (
      <button className="btn-primary" onClick={() => setActiveSection("Submit")}>
        <Upload size={15} /> Submit Clips
      </button>
    ) : membership === "pending" ? (
      <div className="flex items-center gap-1.5 text-xs text-yellow-400 bg-yellow-900/20 border border-yellow-700/30 px-3 py-2 rounded-lg">
        <Clock size={14} /> Pending
      </div>
    ) : membership === "rejected" ? (
      <div className="flex items-center gap-1.5 text-xs text-red-400 bg-red-900/20 border border-red-700/30 px-3 py-2 rounded-lg">
        <XCircle size={14} /> Rejected
      </div>
    ) : (
      <button className="btn-primary" onClick={handleApply} disabled={applying}>
        {applying ? <><Loader size={14} className="animate-spin" /> Applying...</> : <><Send size={15} /> Apply to Join</>}
      </button>
    )
  ) : (
    <button className="btn-primary" onClick={() => setActiveSection("Submit")}>
      <Upload size={15} /> Submit Clips
    </button>
  );

  return (
    <div>
      {/* Hero — full-bleed cover or gradient */}
      <div
        className="rounded-2xl overflow-hidden mb-4 relative"
        style={{ minHeight: 240 }}
      >
        {/* Background */}
        {campaign.cover_image ? (
          <>
            <img src={campaign.cover_image} alt="" className="absolute inset-0 w-full h-full object-cover" onError={(e) => { e.target.style.display = "none"; }} />
            <div className="absolute inset-0" style={{ background: "linear-gradient(to bottom, rgba(0,0,0,0.3) 0%, rgba(0,0,0,0.75) 55%, rgba(0,0,0,0.92) 100%)" }} />
          </>
        ) : (
          <div className="absolute inset-0" style={{ background: "linear-gradient(135deg, #1a0a00 0%, #2d1200 45%, #0d1117 100%)" }}>
            <div className="absolute top-[-60px] right-[-60px] w-52 h-52 rounded-full" style={{ background: "radial-gradient(circle, rgba(255,107,0,0.22) 0%, transparent 70%)" }} />
          </div>
        )}

        {/* Content overlay */}
        <div className="relative z-10 p-5 flex flex-col" style={{ minHeight: 240 }}>
          {/* Back link */}
          <Link to="/dashboard" className="inline-flex items-center gap-1.5 text-xs text-white/60 hover:text-white mb-auto transition-colors self-start">
            <ArrowLeft size={14} /> Back
          </Link>
>>>>>>> Stashed changes

          {/* Bottom section */}
          <div>
            {applyError && (
              <div className="mb-3 p-2.5 rounded-lg bg-red-900/40 border border-red-800/40 text-red-300 text-xs flex items-center gap-1.5">
                <AlertTriangle size={12} /> {applyError}
              </div>
            )}

            <div className="flex items-end justify-between gap-3 mb-3">
              <div>
                <h1 className="text-xl font-bold text-white leading-tight">{campaign.name}</h1>
                <p className="text-[#FF6B00] font-medium mt-0.5 text-sm">
                  {campaign.payment_type === "flat" ? `₹${campaign.flat_rate} / video` : `₹${campaign.cpm} / 1K views`}
                </p>
              </div>
              {heroButton}
            </div>

            {/* Progress */}
            <div className="flex items-center justify-between text-[11px] text-white/50 mb-1.5">
              <span>₹{totalPaid.toFixed(0)} paid out</span>
              {maxPayout > 0 && <span>of ₹{maxPayout.toLocaleString()}</span>}
            </div>
            <div className="h-1.5 rounded-full overflow-hidden" style={{ background: "rgba(255,255,255,0.15)" }}>
              <div className="h-full rounded-full" style={{ width: `${progress}%`, background: "linear-gradient(90deg, #FF6B00, #FF9900)" }} />
            </div>

            {/* Stat pills */}
            <div className="flex gap-2 mt-3 flex-wrap">
              <StatPill label="MAX PAYOUT" value={maxPayout > 0 ? `₹${maxPayout.toLocaleString()}` : "None"} />
              <StatPill label="MIN VIEWS" value={campaign.min_views > 0 ? campaign.min_views.toLocaleString() : "None"} />
              <StatPill label="CLIPPERS" value={campaign.total_clippers || 0} />
              {campaign.join_type === "approval" && (
                <div className="text-[10px] bg-blue-900/50 text-blue-300 px-2.5 py-1 rounded-full border border-blue-700/40">
                  Apply to Join
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

<<<<<<< Updated upstream
      {campaign.description && <p className="text-[#8b949e] text-sm mb-4">{campaign.description}</p>}

      {/* Your stats */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-4">
        <EarnedCard label="EARNED" value={`₹${totalEarned.toFixed(2)}`} accent />
        <EarnedCard label="VIEWS" value={totalViews.toLocaleString()} />
        <EarnedCard label={campaign.payment_type === "flat" ? "PER VIDEO" : "PER 1K VIEWS"}
          value={campaign.payment_type === "flat" ? `₹${campaign.flat_rate}` : `₹${campaign.cpm}`} />
        <EarnedCard label="CLIPS" value={campaign.total_submissions || 0} />
=======
      {/* Your Performance */}
      <div className="card mb-4">
        <div className="text-xs font-semibold text-[#484f58] uppercase tracking-wider mb-3">Your Performance</div>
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
          <div className="mt-3 text-[11px] text-[#484f58]">
            {(parseInt(leaderboard[myRank - 2].total_views || 0) - totalViews + 1).toLocaleString()} more views to reach #{myRank - 1}
          </div>
        )}
>>>>>>> Stashed changes
      </div>

      {/* Section tabs */}
      <div className="flex gap-1 mb-4 border-b border-[#21262d]">
        {["Details", "Submit", "Leaderboard"].map((s) => (
          <button key={s} onClick={() => setActiveSection(s)}
            className={`px-4 py-2.5 text-sm font-medium transition-all border-b-2 -mb-px ${
              activeSection === s ? "text-white border-[#FF6B00]" : "text-[#8b949e] border-transparent hover:text-white"
            }`}>
            {s}
          </button>
        ))}
      </div>

      {/* Details tab */}
      {activeSection === "Details" && (
<<<<<<< Updated upstream
        submissions.length === 0 ? (
          <div className="card text-center py-10">
            <Upload size={28} className="mx-auto text-[#30363d] mb-3" />
            <p className="text-white font-medium text-sm">Submit your first clip to start earning!</p>
            <p className="text-[#484f58] text-xs mt-1">Your stats will appear here once you have views.</p>
            {campaign.min_views > 0 && (
              <p className="text-[#e3b341] text-xs mt-2">⚠ Min. {campaign.min_views.toLocaleString()} views required per clip</p>
            )}
            <button className="btn-primary mt-4 mx-auto" onClick={() => setActiveSection("Submit")}>
              <Upload size={14} /> Submit Now
            </button>
          </div>
        ) : (
          <div className="card p-0 overflow-hidden">
            <div className="flex items-center justify-between px-4 py-3 border-b border-[#21262d]">
              <span className="text-sm font-semibold text-white">Submitted Clips</span>
              <div className="flex gap-1">
                {STATUS_TABS.map((t) => (
                  <button key={t} onClick={() => setFilter(t)} className={`tab-pill ${filter === t ? "active" : ""}`}>{t}</button>
                ))}
=======
        <div className="space-y-4">
          {/* Campaign Guidelines */}
          {(campaign.description || campaign.content_notes) && (
            <div className="card">
              <h3 className="text-xs font-semibold text-white uppercase tracking-wider mb-3">Campaign Guidelines</h3>
              {campaign.description && <p className="text-sm text-[#8b949e] mb-2 leading-relaxed">{campaign.description}</p>}
              {campaign.content_notes && <p className="text-sm text-[#8b949e] whitespace-pre-wrap leading-relaxed">{campaign.content_notes}</p>}
            </div>
          )}

          {/* Campaign Resources */}
          {(campaign.drive_link || campaign.audio_link || campaign.logo_image) && (
            <div className="card">
              <h3 className="text-xs font-semibold text-white uppercase tracking-wider mb-3">Campaign Resources</h3>
              <div className="space-y-2.5">
                {campaign.logo_image && (
                  <div className="flex items-center gap-3">
                    <img src={campaign.logo_image} alt="logo" className="h-10 w-10 rounded-lg object-contain bg-[#0d1117] border border-[#21262d] flex-shrink-0" onError={(e) => (e.target.style.display = "none")} />
                    <span className="text-xs text-[#8b949e]">Campaign Logo</span>
                  </div>
                )}
                {campaign.drive_link && (
                  <a href={campaign.drive_link} target="_blank" rel="noreferrer"
                    className="flex items-center gap-2 text-xs text-[#8b949e] hover:text-white transition-colors group">
                    <HardDrive size={13} className="text-[#FF6B00] flex-shrink-0" />
                    <span className="flex-1 truncate">{campaign.drive_link}</span>
                    <ExternalLink size={11} className="flex-shrink-0 opacity-0 group-hover:opacity-100 transition-opacity" />
                  </a>
                )}
                {campaign.audio_link && (
                  <a href={campaign.audio_link} target="_blank" rel="noreferrer"
                    className="flex items-center gap-2 text-xs text-[#8b949e] hover:text-white transition-colors group">
                    <Music size={13} className="text-[#FF6B00] flex-shrink-0" />
                    <span className="flex-1 truncate">{campaign.audio_link}</span>
                    <ExternalLink size={11} className="flex-shrink-0 opacity-0 group-hover:opacity-100 transition-opacity" />
                  </a>
                )}
>>>>>>> Stashed changes
              </div>
            </div>
          )}

          {/* Submitted clips */}
          {submissions.length === 0 ? (
            <div className="card text-center py-10">
              <Film size={28} className="mx-auto text-[#30363d] mb-3" />
              {canSubmit ? (
                <>
                  <p className="text-white font-medium text-sm">Submit your first clip to start earning!</p>
                  <p className="text-[#484f58] text-xs mt-1">Your stats will appear here once you have views.</p>
                  {campaign.min_views > 0 && (
                    <p className="text-[#e3b341] text-xs mt-2">⚠ Min. {campaign.min_views.toLocaleString()} views required per clip</p>
                  )}
                  <button className="btn-primary mt-4 mx-auto" onClick={() => setActiveSection("Submit")}>
                    <Upload size={14} /> Submit Now
                  </button>
                </>
              ) : membership === "pending" ? (
                <>
                  <p className="text-white font-medium text-sm">Your application is pending review</p>
                  <p className="text-[#484f58] text-xs mt-1">Once the admin approves you, you'll be able to submit clips.</p>
                </>
              ) : membership === "rejected" ? (
                <>
                  <p className="text-white font-medium text-sm">Your application was not approved</p>
                  <p className="text-[#484f58] text-xs mt-1">Contact the admin if you think this is a mistake.</p>
                </>
              ) : (
                <>
                  <p className="text-white font-medium text-sm">This campaign requires an application</p>
                  <p className="text-[#484f58] text-xs mt-1">Apply to join and start earning once approved.</p>
                  <button className="btn-primary mt-4 mx-auto" onClick={handleApply} disabled={applying}>
                    {applying ? <><Loader size={14} className="animate-spin" /> Applying...</> : <><Send size={14} /> Apply to Join</>}
                  </button>
                </>
              )}
            </div>
          ) : (
            <div className="card p-0 overflow-hidden">
              <div className="flex items-center justify-between px-4 py-3 border-b border-[#21262d]">
                <span className="text-sm font-semibold text-white">Submitted Clips</span>
                <div className="flex gap-1">
                  {STATUS_TABS.map((t) => (
                    <button key={t} onClick={() => setFilter(t)} className={`tab-pill ${filter === t ? "active" : ""}`}>{t}</button>
                  ))}
                </div>
              </div>
              {filteredSubs.length === 0
                ? <div className="py-10 text-center text-[#484f58] text-sm">No clips with this status</div>
                : filteredSubs.map((sub) => <ClipRow key={sub.id} sub={sub} />)
              }
            </div>
          )}
        </div>
      )}

      {/* Submit tab */}
      {activeSection === "Submit" && (
        <div className="card max-w-lg">
<<<<<<< Updated upstream
          <h2 className="text-base font-semibold text-white mb-4">Submit a Clip</h2>

          {submitSuccess && (
            <div className="mb-4 p-3 rounded-lg bg-green-900/20 border border-green-800/30 text-green-400 text-sm flex items-center gap-2">
              <CheckCircle size={14} /> {submitSuccess}
            </div>
=======
          {!canSubmit ? (
            <div className="text-center py-8">
              {membership === "pending" ? (
                <>
                  <Clock size={32} className="mx-auto text-yellow-400 mb-3" />
                  <p className="text-white font-medium text-sm mb-1">Application Pending</p>
                  <p className="text-[#484f58] text-xs">You'll be notified when the admin reviews your application.</p>
                </>
              ) : membership === "rejected" ? (
                <>
                  <XCircle size={32} className="mx-auto text-red-400 mb-3" />
                  <p className="text-white font-medium text-sm mb-1">Application Rejected</p>
                  <p className="text-[#484f58] text-xs">Contact the admin if you think this is a mistake.</p>
                </>
              ) : (
                <>
                  <UserCheck size={32} className="mx-auto text-[#FF6B00] mb-3" />
                  <p className="text-white font-medium text-sm mb-1">Application Required</p>
                  <p className="text-[#484f58] text-xs mb-4">You need to apply and be approved before submitting clips.</p>
                  {applyError && (
                    <div className="mb-3 p-2.5 rounded-lg bg-red-900/20 border border-red-800/30 text-red-400 text-xs flex items-center gap-1.5 text-left">
                      <AlertTriangle size={12} /> {applyError}
                    </div>
                  )}
                  <button className="btn-primary mx-auto" onClick={handleApply} disabled={applying}>
                    {applying ? <><Loader size={14} className="animate-spin" /> Applying...</> : <><Send size={15} /> Apply to Join</>}
                  </button>
                </>
              )}
            </div>
          ) : (
            <>
              <h2 className="text-base font-semibold text-white mb-4">Submit a Clip</h2>

              {submitSuccess && (
                <div className="mb-4 p-3 rounded-lg bg-green-900/20 border border-green-800/30 text-green-400 text-sm flex items-center gap-2">
                  <CheckCircle size={14} /> {submitSuccess}
                </div>
              )}
              {submitError && (
                <div className="mb-4 p-3 rounded-lg bg-red-900/20 border border-red-800/30 text-red-400 text-sm flex items-center gap-2">
                  <AlertTriangle size={14} /> {submitError}
                </div>
              )}

              <div className="p-3 rounded-xl bg-[#FF6B00]/5 border border-[#FF6B00]/20 mb-4">
                <div className="text-xs text-[#FF6B00] font-medium">
                  {campaign.name} — {campaign.payment_type === "flat" ? `₹${campaign.flat_rate}/video` : `₹${campaign.cpm} CPM`}
                </div>
                {campaign.min_views > 0 && (
                  <div className="text-xs text-[#e3b341] mt-1 flex items-center gap-1">
                    <AlertTriangle size={11} /> Minimum {campaign.min_views.toLocaleString()} views required per clip
                  </div>
                )}
                {campaign.approval_type === "auto_min_views" && (
                  <div className="text-xs text-blue-400 mt-1 flex items-center gap-1">
                    <Info size={11} /> Clips auto-approved once they reach the view threshold
                  </div>
                )}
                {campaign.approval_type === "manual" && (
                  <div className="text-xs text-[#8b949e] mt-1">Views are tracked automatically. An admin reviews each clip.</div>
                )}
              </div>

              <div className="space-y-3">
                <div>
                  <label className="text-xs text-[#8b949e] mb-1.5 block">Clip Title <span className="text-[#484f58]">(optional)</span></label>
                  <input placeholder="Give your clip a title..." value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} />
                </div>
                <div>
                  <label className="text-xs text-[#8b949e] mb-1.5 block">Video URL *</label>
                  <input
                    placeholder="https://www.instagram.com/reel/..."
                    value={form.video_url}
                    onChange={(e) => setForm({ ...form, video_url: e.target.value })}
                  />
                  <p className="text-[10px] text-[#484f58] mt-1">Views are tracked automatically after submission</p>
                </div>
                <button onClick={handleSubmit} disabled={submitting} className="btn-primary w-full justify-center">
                  {submitting ? <><Loader size={14} className="animate-spin" /> Submitting...</> : <><Upload size={15} /> Submit Clip</>}
                </button>
              </div>
            </>
>>>>>>> Stashed changes
          )}
          {submitError && (
            <div className="mb-4 p-3 rounded-lg bg-red-900/20 border border-red-800/30 text-red-400 text-sm flex items-center gap-2">
              <AlertTriangle size={14} /> {submitError}
            </div>
          )}

          {/* Campaign info banner */}
          <div className="p-3 rounded-xl bg-[#FF6B00]/5 border border-[#FF6B00]/20 mb-4">
            <div className="text-xs text-[#FF6B00] font-medium">
              {campaign.name} — {campaign.payment_type === "flat" ? `₹${campaign.flat_rate}/video` : `₹${campaign.cpm} CPM`}
            </div>
            {campaign.min_views > 0 && (
              <div className="text-xs text-[#e3b341] mt-1 flex items-center gap-1">
                <AlertTriangle size={11} /> Minimum {campaign.min_views.toLocaleString()} views required per clip
              </div>
            )}
            {campaign.approval_type === "direct" && (
              <div className="text-xs text-green-400 mt-1 flex items-center gap-1">
                <CheckCircle size={11} /> Clips are approved instantly on submission
              </div>
            )}
            {campaign.approval_type === "auto_min_views" && (
              <div className="text-xs text-blue-400 mt-1 flex items-center gap-1">
                <Info size={11} /> Clips are auto-approved once they reach the view threshold
              </div>
            )}
            {campaign.approval_type === "manual" && (
              <div className="text-xs text-[#8b949e] mt-1">Views are tracked automatically. An admin reviews each clip.</div>
            )}
          </div>

          <div className="space-y-3">
            <div>
              <label className="text-xs text-[#8b949e] mb-1.5 block">Clip Title <span className="text-[#484f58]">(optional)</span></label>
              <input placeholder="Give your clip a title..." value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} />
            </div>

            <div>
              <label className="text-xs text-[#8b949e] mb-1.5 block">Video URL *</label>
              <input
                placeholder="https://www.instagram.com/reel/..."
                value={form.video_url}
                onChange={(e) => setForm({ ...form, video_url: e.target.value })}
              />
              <p className="text-[10px] text-[#484f58] mt-1">Views are tracked automatically after submission</p>
            </div>

            <button onClick={handleSubmit} disabled={submitting} className="btn-primary w-full justify-center">
              {submitting ? <><Loader size={14} className="animate-spin" /> Submitting...</> : <><Upload size={15} /> Submit Clip</>}
            </button>
          </div>
        </div>
      )}

      {/* Leaderboard tab */}
      {activeSection === "Leaderboard" && (
        <div className="card">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-sm font-semibold text-white">Leaderboard</h2>
            <span className="text-xs text-[#484f58]">{leaderboard.length} participant{leaderboard.length !== 1 ? "s" : ""}</span>
          </div>

<<<<<<< Updated upstream
      {/* Bottom CTA */}
      <div className="mt-6 card" style={{ background: "linear-gradient(135deg, #1a0a00, #0d1117)", borderColor: "#FF6B0020" }}>
        <div className="text-center py-4">
          <h3 className="text-white font-bold text-base mb-1">Ready to Submit Your Clips?</h3>
          <p className="text-[#8b949e] text-sm mb-4">Submit your best clips and get paid for your engaging content.</p>
          <button className="btn-primary mx-auto" onClick={() => setActiveSection("Submit")}>
            <Upload size={15} /> Submit Clips Now
          </button>
=======
          {leaderboard.length === 0 ? (
            <div className="py-8 text-center text-[#484f58] text-sm">No approved submissions yet.</div>
          ) : (
            <div className="space-y-2">
              {leaderboard.map((entry, i) => {
                const rank = i + 1;
                const isMe = Number(entry.clipper_id) === currentUser.id;
                const displayName = isMe
                  ? entry.name
                  : `${entry.name?.[0]?.toUpperCase() || "?"}****`;
                const views = parseInt(entry.total_views || 0);
                const earned = parseFloat(entry.total_earned || 0);

                return (
                  <div key={entry.clipper_id}
                    className={`flex items-center gap-3 px-3 py-2.5 rounded-xl transition-colors ${
                      isMe ? "bg-[#FF6B00]/8 border border-[#FF6B00]/20" : "hover:bg-[#1c2128]"
                    }`}>
                    {/* Rank / trophy */}
                    <div className="w-7 flex-shrink-0 flex items-center justify-center">
                      {rank === 1 ? <Trophy size={16} className="text-yellow-400" />
                        : rank === 2 ? <Trophy size={16} className="text-slate-300" />
                        : rank === 3 ? <Trophy size={16} className="text-amber-600" />
                        : <span className="text-xs text-[#484f58] font-mono">#{rank}</span>
                      }
                    </div>

                    {/* Avatar */}
                    <div className="w-8 h-8 rounded-full flex items-center justify-center text-xs font-bold flex-shrink-0"
                      style={{ background: isMe ? "linear-gradient(135deg,#FF6B00,#FF9900)" : "linear-gradient(135deg,#21262d,#30363d)", color: isMe ? "white" : "#8b949e" }}>
                      {entry.name?.[0]?.toUpperCase() || "?"}
                    </div>

                    {/* Name */}
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className={`text-sm font-medium ${isMe ? "text-white" : "text-[#c9d1d9]"}`}>{displayName}</span>
                        {isMe && <span className="text-[10px] bg-[#FF6B00] text-white px-1.5 py-0.5 rounded-full font-semibold">YOU</span>}
                      </div>
                      <div className="text-[10px] text-[#484f58]">{parseInt(entry.clip_count || 0)} clip{entry.clip_count !== 1 ? "s" : ""}</div>
                    </div>

                    {/* Stats */}
                    <div className="text-right flex-shrink-0">
                      <div className="text-sm font-mono text-white">{views.toLocaleString()}</div>
                      <div className="text-[10px] text-[#484f58]">₹{earned.toFixed(0)} earned</div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
>>>>>>> Stashed changes
        </div>
      </div>
    </div>
  );
}

function StatPill({ label, value }) {
  return (
    <div className="flex items-center gap-1.5 bg-white/10 rounded-full px-2.5 py-1">
      <span className="text-[9px] text-white/50 uppercase tracking-wider">{label}</span>
      <span className="text-[11px] font-semibold text-white">{value}</span>
    </div>
  );
}

function PerfStat({ label, value, accent }) {
  return (
    <div className="bg-[#0d1117] rounded-xl px-3 py-2.5 border border-[#21262d]">
      <div className="text-[10px] text-[#484f58] uppercase tracking-wider mb-1">{label}</div>
      <div className={`text-base font-bold font-mono ${accent ? "text-[#FF6B00]" : "text-white"}`}>{value}</div>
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
          className="text-sm text-[#c9d1d9] hover:text-[#FF6B00] transition-colors inline-flex items-center gap-1">
          {platform} <ExternalLink size={11} className="text-[#484f58]" />
        </a>
        <div className="flex items-center gap-2 mt-0.5 flex-wrap">
          <span className="text-[10px] text-green-500 flex items-center gap-0.5">
            <span className="w-1.5 h-1.5 rounded-full bg-green-500 inline-block animate-pulse" />
            tracking
          </span>
          {lastUpdate && <span className="text-[10px] text-[#484f58]">· updated {lastUpdate}</span>}
          {sub.admin_note && <span className="text-[10px] text-[#484f58] italic">· {sub.admin_note}</span>}
        </div>
      </div>

      {/* Views column */}
      <div className="text-right hidden sm:block min-w-[110px]">
        {needsMore ? (
          <div>
            <div className="text-xs font-medium text-[#e3b341]">{views.toLocaleString()} / {minViews.toLocaleString()}</div>
            <div className="text-[10px] text-[#484f58]">Need {(minViews - views).toLocaleString()} more</div>
          </div>
        ) : (
          <div className="text-sm text-[#8b949e] font-mono">{views.toLocaleString()} views</div>
        )}
      </div>

      {/* Earnings */}
      <div className="text-sm font-bold font-mono w-20 text-right">
        {sub.status === "approved" && meetsMin
          ? <span className="text-[#FF6B00]">₹{parseFloat(sub.earnings || 0).toFixed(2)}</span>
          : needsMore
            ? <span className="text-[10px] text-[#484f58] font-normal">min {minViews.toLocaleString()} views</span>
            : <span className="text-[#484f58]">—</span>
        }
      </div>
    </div>
  );
}
