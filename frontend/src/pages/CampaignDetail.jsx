import { useEffect, useState } from "react";
import { useParams, useNavigate, Link } from "react-router-dom";
import { ArrowLeft, Upload, CheckCircle, Clock, XCircle, ExternalLink, Info, Loader, AlertTriangle, UserCheck, Send, HardDrive, Music, Link as LinkIcon } from "lucide-react";
import api from "../utils/api";

const STATUS_TABS = ["All", "Pending", "Accepted", "Rejected"];

export default function CampaignDetail() {
  const { id } = useParams();
  const navigate = useNavigate();

  const [campaign, setCampaign] = useState(null);
  const [submissions, setSubmissions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState("All");
  const [activeSection, setActiveSection] = useState("Details");

  // Apply flow
  const [applying, setApplying] = useState(false);
  const [applyError, setApplyError] = useState("");
  const [membership, setMembership] = useState(null); // null | 'pending' | 'approved' | 'rejected'

  // Submit form
  const [form, setForm] = useState({ video_url: "", title: "" });
  const [submitting, setSubmitting] = useState(false);
  const [submitSuccess, setSubmitSuccess] = useState("");
  const [submitError, setSubmitError] = useState("");

  useEffect(() => {
    Promise.all([api.get("/campaigns"), api.get("/submissions")])
      .then(([campRes, subRes]) => {
        const found = campRes.data.find((c) => c.id === parseInt(id));
        if (!found) { navigate("/dashboard"); return; }
        setCampaign(found);
        setMembership(found.my_membership || null);
        setSubmissions(subRes.data.filter((s) => s.campaign_id === parseInt(id)));
      })
      .finally(() => setLoading(false));
  }, [id]);

  const handleApply = async () => {
    setApplyError("");
    setApplying(true);
    try {
      await api.post(`/campaigns/${id}/apply`);
      setMembership("pending");
    } catch (err) {
      setApplyError(err.response?.data?.error || "Failed to submit application");
    } finally {
      setApplying(false);
    }
  };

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

  const isApprovalCampaign = campaign.join_type === "approval";
  const canSubmit = !isApprovalCampaign || membership === "approved";

  const approved = submissions.filter((s) => s.status === "approved");
  const totalViews = approved.reduce((a, s) => a + s.views, 0);
  const totalEarned = approved.reduce((a, s) => a + parseFloat(s.earnings || 0), 0);
  const totalPaid = parseFloat(campaign.total_earned || 0);
  const maxPayout = parseFloat(campaign.max_payout || 0);
  const progress = maxPayout > 0 ? Math.min((totalPaid / maxPayout) * 100, 100) : 5;

  const filteredSubs = filter === "All"
    ? submissions
    : submissions.filter((s) => s.status === filter.toLowerCase().replace("accepted", "approved"));

  // Hero CTA button
  const heroButton = isApprovalCampaign ? (
    membership === "approved" ? (
      <button className="btn-primary" onClick={() => setActiveSection("Submit")}>
        <Upload size={15} /> Submit Clips
      </button>
    ) : membership === "pending" ? (
      <div className="flex items-center gap-1.5 text-xs text-yellow-400 bg-yellow-900/20 border border-yellow-700/30 px-3 py-2 rounded-lg">
        <Clock size={14} /> Application Pending
      </div>
    ) : membership === "rejected" ? (
      <div className="flex items-center gap-1.5 text-xs text-red-400 bg-red-900/20 border border-red-700/30 px-3 py-2 rounded-lg">
        <XCircle size={14} /> Application Rejected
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
          {heroButton}
        </div>

        {applyError && (
          <div className="mb-3 p-2.5 rounded-lg bg-red-900/20 border border-red-800/30 text-red-400 text-xs flex items-center gap-1.5">
            <AlertTriangle size={12} /> {applyError}
          </div>
        )}

        <div className="grid grid-cols-3 sm:grid-cols-4 gap-3 mb-4">
          <HeroStat label={campaign.payment_type === "flat" ? "FLAT RATE" : "CPM RATE"}
            value={campaign.payment_type === "flat" ? `₹${campaign.flat_rate}/vid` : `₹${campaign.cpm}/1K`} />
          <HeroStat label="MIN VIEWS" value={campaign.min_views > 0 ? campaign.min_views.toLocaleString() : "None"} />
          <HeroStat label="SUBMISSIONS" value={campaign.total_submissions || 0} />
          <HeroStat label="TOTAL VIEWS" value={(campaign.total_views || 0).toLocaleString()} />
        </div>

        <div className="flex items-center justify-between text-xs text-[#8b949e] mb-1">
          <span>₹{totalPaid.toFixed(0)} paid out</span>
          {maxPayout > 0 && <span>of ₹{maxPayout.toLocaleString()}</span>}
        </div>
        <div className="progress-bar">
          <div className="progress-fill" style={{ width: `${progress}%` }} />
        </div>
      </div>

      {campaign.description && <p className="text-[#8b949e] text-sm mb-4">{campaign.description}</p>}

      {/* Content Resources */}
      {(campaign.drive_link || campaign.audio_link || campaign.logo_image || campaign.content_notes) && (
        <div className="card mb-4 border-[#FF6B00]/10">
          <h3 className="text-xs font-semibold text-white mb-3 uppercase tracking-wider">Content Resources</h3>
          <div className="space-y-2.5">
            {campaign.logo_image && (
              <div className="flex items-center gap-3">
                <img src={campaign.logo_image} alt="logo" className="h-10 w-10 rounded-lg object-contain bg-[#0d1117] border border-[#1E1E1E] flex-shrink-0" onError={(e) => (e.target.style.display = "none")} />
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
            {campaign.content_notes && (
              <div className="flex items-start gap-2">
                <LinkIcon size={13} className="text-[#FF6B00] flex-shrink-0 mt-0.5" />
                <p className="text-xs text-[#8b949e] whitespace-pre-wrap">{campaign.content_notes}</p>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Your stats */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-4">
        <EarnedCard label="EARNED" value={`₹${totalEarned.toFixed(2)}`} accent />
        <EarnedCard label="VIEWS" value={totalViews.toLocaleString()} />
        <EarnedCard label={campaign.payment_type === "flat" ? "PER VIDEO" : "PER 1K VIEWS"}
          value={campaign.payment_type === "flat" ? `₹${campaign.flat_rate}` : `₹${campaign.cpm}`} />
        <EarnedCard label="CLIPS" value={campaign.total_submissions || 0} />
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
        submissions.length === 0 ? (
          <div className="card text-center py-10">
            <Upload size={28} className="mx-auto text-[#30363d] mb-3" />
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
        )
      )}

      {/* Submit tab */}
      {activeSection === "Submit" && (
        <div className="card max-w-lg">
          {!canSubmit ? (
            // Not yet approved — show apply/pending/rejected state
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
            </>
          )}
        </div>
      )}

      {/* Leaderboard tab */}
      {activeSection === "Leaderboard" && (
        <div className="card">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-sm font-semibold text-white">Leaderboard</h2>
            <span className="text-xs text-[#484f58]">{campaign.total_clippers || 0} participants</span>
          </div>
          <div className="py-8 text-center text-[#484f58] text-sm">Leaderboard coming soon</div>
        </div>
      )}

      {/* Bottom CTA */}
      {canSubmit && (
        <div className="mt-6 card" style={{ background: "linear-gradient(135deg, #1a0a00, #0d1117)", borderColor: "#FF6B0020" }}>
          <div className="text-center py-4">
            <h3 className="text-white font-bold text-base mb-1">Ready to Submit Your Clips?</h3>
            <p className="text-[#8b949e] text-sm mb-4">Submit your best clips and get paid for your engaging content.</p>
            <button className="btn-primary mx-auto" onClick={() => setActiveSection("Submit")}>
              <Upload size={15} /> Submit Clips Now
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function HeroStat({ label, value }) {
  return (
    <div className="bg-[#0d1117]/60 rounded-lg px-3 py-2 border border-[#FF6B0020]">
      <div className="text-[10px] text-[#484f58] uppercase tracking-wider mb-0.5">{label}</div>
      <div className="text-sm font-bold text-white font-mono">{value}</div>
    </div>
  );
}

function EarnedCard({ label, value, accent }) {
  return (
    <div className="stat-card">
      <div className="text-[10px] text-[#484f58] uppercase tracking-wider mb-1">{label}</div>
      <div className={`text-lg font-bold font-mono ${accent ? "text-[#FF6B00]" : "text-white"}`}>{value}</div>
    </div>
  );
}

function ClipRow({ sub }) {
  const icon = {
    approved: <CheckCircle size={16} className="text-green-400 flex-shrink-0" />,
    pending:  <Clock size={16} className="text-yellow-400 flex-shrink-0" />,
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

      <div className="text-right hidden sm:block min-w-[110px]">
        {needsMore ? (
          <div>
            <div className="text-xs font-medium text-[#e3b341]">
              {views.toLocaleString()} / {minViews.toLocaleString()}
            </div>
            <div className="text-[10px] text-[#484f58]">Need {(minViews - views).toLocaleString()} more</div>
          </div>
        ) : (
          <div className="text-sm text-[#8b949e] font-mono">{views.toLocaleString()} views</div>
        )}
      </div>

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
