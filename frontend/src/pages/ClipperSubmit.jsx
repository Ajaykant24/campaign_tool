import { useEffect, useState } from "react";
import { useNavigate, Link } from "react-router-dom";
import { Send, Info } from "lucide-react";
import api from "../utils/api";

export default function ClipperSubmit() {
  const [campaigns, setCampaigns] = useState([]);
  const [socialAccounts, setSocialAccounts] = useState([]);
  const [form, setForm] = useState({ campaign_id: "", video_url: "", title: "", views: "", social_account_id: "" });
  const [loading, setLoading] = useState(false);
  const [success, setSuccess] = useState("");
  const [error, setError] = useState("");
  const navigate = useNavigate();

  useEffect(() => {
    // This page only ever shows active campaigns — asking the backend to
    // scope to just those (instead of filtering the full historical list
    // client-side) skips aggregating every closed/paused campaign for data
    // that was just going to be thrown away.
    api.get("/campaigns?status=active").then((res) => {
      setCampaigns(res.data);
      if (res.data.length === 1) setForm((f) => ({ ...f, campaign_id: res.data[0].id }));
    });
    api.get("/social-accounts").then((res) => setSocialAccounts(res.data)).catch(() => {});
  }, []);

  const selectedCampaign = campaigns.find((c) => c.id === parseInt(form.campaign_id));
  const estimatedEarnings = selectedCampaign && form.views
    ? ((parseFloat(selectedCampaign.cpm) * parseInt(form.views)) / 1000).toFixed(2)
    : null;

  const handleSubmit = async () => {
    setError("");
    if (!form.campaign_id || !form.video_url || !form.views)
      return setError("Campaign, video URL and views are required");

    setLoading(true);
    try {
      await api.post("/submissions", {
        campaign_id: parseInt(form.campaign_id),
        video_url: form.video_url,
        title: form.title,
        views: parseInt(form.views),
        social_account_id: form.social_account_id ? parseInt(form.social_account_id) : null,
      });
      setSuccess("Video submitted! Waiting for admin review.");
      setTimeout(() => navigate("/dashboard"), 2000);
    } catch (err) {
      setError(err.response?.data?.error || "Submission failed");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="max-w-lg">
      <div className="mb-6">
        <h1 className="text-xl font-bold text-[var(--text-strong)] font-mono">SUBMIT VIDEO</h1>
        <p className="text-sm text-[var(--text-dim)]">Submit your clip for review and earnings</p>
      </div>

      {success && (
        <div className="mb-4 p-3 rounded-xl bg-green-900/20 border border-green-800/30 text-green-400 text-sm">{success}</div>
      )}
      {error && (
        <div className="mb-4 p-3 rounded-xl bg-red-900/20 border border-red-800/30 text-red-400 text-sm">{error}</div>
      )}

      <div className="card space-y-4">
        <div>
          <label className="text-xs text-[var(--text-muted)] mb-1 block">Campaign *</label>
          {campaigns.length === 0 ? (
            <div className="flex items-center gap-2 p-3 rounded-xl bg-[var(--bg)] border border-[var(--border)] text-sm text-[var(--text-dim)]">
              <Info size={14} /> No active campaigns available
            </div>
          ) : (
            <select value={form.campaign_id} onChange={(e) => setForm({ ...form, campaign_id: e.target.value })}>
              <option value="">Select campaign...</option>
              {campaigns.map((c) => (
                <option key={c.id} value={c.id}>{c.name} — ₹{c.cpm} CPM</option>
              ))}
            </select>
          )}
        </div>

        {selectedCampaign && (
          <div className="flex items-start gap-2 p-3 rounded-xl bg-[#FF6B00]/5 border border-[#FF6B00]/20">
            <Info size={14} className="text-[#FF6B00] mt-0.5 flex-shrink-0" />
            <div>
              <div className="text-xs text-[#FF6B00] font-medium">{selectedCampaign.name}</div>
              <div className="text-xs text-[var(--text-muted)] mt-0.5">{selectedCampaign.description || "No description"}</div>
            </div>
          </div>
        )}

        <div>
          <label className="text-xs text-[var(--text-muted)] mb-1 block">Video Title</label>
          <input placeholder="Give your video a title..." value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} />
        </div>

        <div>
          <label className="text-xs text-[var(--text-muted)] mb-1 block">Video URL * (Instagram, TikTok, Drive...)</label>
          <input placeholder="https://instagram.com/reel/..." value={form.video_url} onChange={(e) => setForm({ ...form, video_url: e.target.value })} />
        </div>

        <div>
          <label className="text-xs text-[var(--text-muted)] mb-1 block">Posted from account</label>
          {socialAccounts.length === 0 ? (
            <div className="text-xs text-[var(--text-dim)] flex items-center gap-1.5 p-3 rounded-xl bg-[var(--bg)] border border-[var(--border)]">
              <Info size={12} />
              <span>No accounts linked. <Link to="/settings/social" className="text-[#FF6B00] hover:underline">Add in Social Accounts →</Link></span>
            </div>
          ) : socialAccounts.filter((a) => a.verified).length === 0 ? (
            <div className="text-xs text-yellow-400/90 flex items-center gap-1.5 p-3 rounded-xl bg-yellow-400/5 border border-yellow-400/20">
              <Info size={12} />
              <span>None of your accounts are verified yet. <Link to="/settings/social" className="text-[#FF6B00] hover:underline">Verify in Social Accounts →</Link></span>
            </div>
          ) : (
            <select value={form.social_account_id} onChange={(e) => setForm({ ...form, social_account_id: e.target.value })}>
              <option value="">Not listed / Other</option>
              {socialAccounts.filter((a) => a.verified).map((a) => (
                <option key={a.id} value={a.id}>@{a.username} (Instagram)</option>
              ))}
            </select>
          )}
        </div>

        <div>
          <label className="text-xs text-[var(--text-muted)] mb-1 block">Current View Count *</label>
          <input type="number" placeholder="e.g. 25000" value={form.views} onChange={(e) => setForm({ ...form, views: e.target.value })} />
        </div>

        {estimatedEarnings && (
          <div className="p-3 rounded-xl bg-[#FF6B00]/5 border border-[#FF6B00]/20 flex items-center justify-between">
            <span className="text-xs text-[var(--text-muted)]">Estimated Earnings</span>
            <span className="text-lg font-bold text-[#FF6B00] font-mono">₹{estimatedEarnings}</span>
          </div>
        )}

        <button onClick={handleSubmit} disabled={loading || campaigns.length === 0} className="btn-primary w-full flex items-center justify-center gap-2">
          <Send size={15} />
          {loading ? "Submitting..." : "Submit Video"}
        </button>
      </div>
    </div>
  );
}
