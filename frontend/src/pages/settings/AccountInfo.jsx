import { useEffect, useState } from "react";
import { Camera, Loader, Eye, Film, CheckCircle2, Wallet } from "lucide-react";
import api from "../../utils/api";

export default function AccountInfo() {
  const [me, setMe] = useState(() => JSON.parse(localStorage.getItem("ct_user") || "{}"));
  const [name, setName] = useState(me.name || "");
  const [avatar, setAvatar] = useState(me.avatar || "");
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);

  const [submissions, setSubmissions] = useState([]);
  const [payments, setPayments] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    api.get("/users/me").then((res) => {
      setMe(res.data);
      setName(res.data.name || "");
      setAvatar(res.data.avatar || "");
    }).catch(() => {});
    Promise.all([
      api.get("/submissions"),
      api.get("/payments").catch(() => ({ data: [] })),
    ]).then(([subRes, payRes]) => {
      setSubmissions(subRes.data);
      setPayments(payRes.data);
    }).finally(() => setLoading(false));
  }, []);

  const approved = submissions.filter((s) => s.status === "approved");
  const totalEarned = approved.reduce((a, s) => a + parseFloat(s.earnings || 0), 0);
  const totalViews = approved.reduce((a, s) => a + parseInt(s.views || 0), 0);
  const approvalRate = submissions.length > 0 ? Math.round((approved.length / submissions.length) * 100) : 0;

  // Real payout state (from payment_records), not a fabricated time-based
  // breakdown — "Available Balance" is what's actually been settled and is
  // owed to you right now; "Lifetime Earnings" is every approved clip ever,
  // whether or not a campaign has settled its payout yet.
  const totalPending = payments.filter((p) => p.status === "pending").reduce((a, p) => a + parseFloat(p.earning || 0), 0);
  const totalPaidOut = payments.filter((p) => p.status === "completed").reduce((a, p) => a + parseFloat(p.earning || 0), 0);

  const memberSince = me.created_at
    ? new Date(me.created_at.includes("T") ? me.created_at : me.created_at.replace(" ", "T") + "Z")
        .toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })
    : "—";

  const handleAvatarUpload = (e) => {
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
      let dataUrl = canvas.toDataURL("image/jpeg", quality);
      while (dataUrl.length > 150 * 1024 && quality > 0.4) {
        quality -= 0.1;
        dataUrl = canvas.toDataURL("image/jpeg", quality);
      }
      setAvatar(dataUrl);
    };
    img.onerror = () => { URL.revokeObjectURL(url); alert("Could not read this image file"); };
    img.src = url;
  };

  const hasChanges = name.trim() !== (me.name || "") || avatar !== (me.avatar || "");

  const handleSave = async () => {
    if (!name.trim()) return;
    setSaving(true);
    setSaved(false);
    try {
      const res = await api.patch("/users/me", { name: name.trim(), avatar });
      setMe(res.data);
      const cached = JSON.parse(localStorage.getItem("ct_user") || "{}");
      localStorage.setItem("ct_user", JSON.stringify({ ...cached, name: res.data.name, avatar: res.data.avatar }));
      setSaved(true);
      setTimeout(() => setSaved(false), 2000);
    } catch (err) {
      alert(err.response?.data?.error || "Failed to save");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Profile hero */}
      <div className="profile-hero">
        <div className="relative z-10 flex items-center gap-4">
          <div className="relative flex-shrink-0">
            {avatar ? (
              <img src={avatar} alt="" className="w-16 h-16 rounded-full object-cover border border-[var(--border)]" />
            ) : (
              <div className="w-16 h-16 rounded-full flex items-center justify-center text-xl font-bold text-white"
                style={{ background: "linear-gradient(135deg, var(--accent), #FF9900)" }}>
                {name?.[0]?.toUpperCase() || "C"}
              </div>
            )}
            <button type="button" onClick={() => document.getElementById("avatar-input")?.click()}
              className="absolute -bottom-1 -right-1 w-6 h-6 rounded-full bg-[var(--surface)] border border-[var(--border-strong)] flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--text-strong)] transition-colors">
              <Camera size={12} />
            </button>
            <input id="avatar-input" type="file" accept="image/*" className="hidden" onChange={handleAvatarUpload} />
          </div>
          <div className="flex-1 min-w-0">
            <label className="text-xs text-[var(--text-dim)] mb-1 block">Name</label>
            <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Your name" className="w-full max-w-xs" />
            <div className="text-xs text-[var(--text-dim)] mt-2">{me.email} · Member since {memberSince}</div>
          </div>
          <div className="flex-shrink-0 self-start flex items-center gap-2">
            <button onClick={handleSave} disabled={saving || !hasChanges} className="btn-primary disabled:opacity-40">
              {saving ? <><Loader size={14} className="animate-spin" /> Saving...</> : "Save"}
            </button>
          </div>
        </div>
        {saved && <div className="relative z-10 text-xs text-green-400 mt-3">Saved!</div>}
      </div>

      {/* Stat tiles */}
      <div className="grid grid-cols-3 gap-3">
        <div className="stat-tile">
          <div className="stat-tile-icon bg-[#FF6B00]/10"><Film size={14} className="text-[#FF6B00]" /></div>
          <div className="text-lg font-bold font-mono text-[var(--text-strong)]">{loading ? "—" : submissions.length}</div>
          <div className="text-[10px] text-[var(--text-dim)] uppercase tracking-wider">Total Clips</div>
        </div>
        <div className="stat-tile">
          <div className="stat-tile-icon bg-green-400/10"><CheckCircle2 size={14} className="text-green-400" /></div>
          <div className="text-lg font-bold font-mono text-[var(--text-strong)]">{loading ? "—" : `${approvalRate}%`}</div>
          <div className="text-[10px] text-[var(--text-dim)] uppercase tracking-wider">Approval Rate</div>
        </div>
        <div className="stat-tile">
          <div className="stat-tile-icon bg-blue-400/10"><Eye size={14} className="text-blue-400" /></div>
          <div className="text-lg font-bold font-mono text-[var(--text-strong)]">{loading ? "—" : totalViews.toLocaleString()}</div>
          <div className="text-[10px] text-[var(--text-dim)] uppercase tracking-wider">Total Views</div>
        </div>
      </div>

      {/* Earnings panel — fixed-dark in both themes, text colors below are
          deliberately literal (not var(--text-strong)/muted), see the
          .earnings-panel comment in index.css for why. */}
      <div className="earnings-panel">
        <div className="relative z-10">
          <div className="flex items-center gap-1.5 text-xs text-gray-400 mb-1">
            <Wallet size={12} /> Your Earnings
          </div>
          <div className="text-xs text-gray-500 mb-3">Available to be paid out</div>
          <div className="text-3xl font-bold font-mono text-[#5fe85f]">
            {loading ? "—" : `₹${totalPending.toFixed(2)}`}
          </div>
          <div className="grid grid-cols-2 gap-3 mt-5 pt-4 border-t border-white/10">
            <div>
              <div className="text-base font-bold font-mono text-white">{loading ? "—" : `₹${totalEarned.toFixed(2)}`}</div>
              <div className="text-[10px] text-gray-500 uppercase tracking-wider mt-0.5">Lifetime Earnings</div>
            </div>
            <div>
              <div className="text-base font-bold font-mono text-white">{loading ? "—" : `₹${totalPaidOut.toFixed(2)}`}</div>
              <div className="text-[10px] text-gray-500 uppercase tracking-wider mt-0.5">Paid Out</div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
