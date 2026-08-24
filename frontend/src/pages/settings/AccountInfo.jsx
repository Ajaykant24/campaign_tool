import { useEffect, useState } from "react";
import { Camera, Loader } from "lucide-react";
import api from "../../utils/api";

export default function AccountInfo() {
  const [me, setMe] = useState(() => JSON.parse(localStorage.getItem("ct_user") || "{}"));
  const [name, setName] = useState(me.name || "");
  const [avatar, setAvatar] = useState(me.avatar || "");
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);

  const [submissions, setSubmissions] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    api.get("/users/me").then((res) => {
      setMe(res.data);
      setName(res.data.name || "");
      setAvatar(res.data.avatar || "");
    }).catch(() => {});
    api.get("/submissions").then((res) => setSubmissions(res.data)).finally(() => setLoading(false));
  }, []);

  const approved = submissions.filter((s) => s.status === "approved");
  const totalEarned = approved.reduce((a, s) => a + parseFloat(s.earnings || 0), 0);
  const approvalRate = submissions.length > 0 ? Math.round((approved.length / submissions.length) * 100) : 0;
  const avgPerSub = approved.length > 0 ? totalEarned / approved.length : 0;

  const memberSince = me.created_at
    ? new Date(me.created_at.includes("T") ? me.created_at : me.created_at.replace(" ", "T") + "Z")
        .toLocaleDateString("en-US", { month: "numeric", day: "numeric", year: "numeric" })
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
      // Keep the cached user (nav avatar/name) in sync without a full reload.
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
    <div>
      <h1 className="text-2xl font-bold text-[var(--text-strong)] mb-1">Account Info</h1>
      <p className="text-sm text-[var(--text-muted)] mb-6">View and manage your account information</p>

      {/* Profile */}
      <div className="card mb-4">
        <h2 className="text-sm font-semibold text-[var(--text-strong)] mb-4">Profile</h2>
        <div className="flex items-center gap-4 mb-4">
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
            <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Your name" className="w-full" />
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button onClick={handleSave} disabled={saving || !hasChanges} className="btn-primary disabled:opacity-40">
            {saving ? <><Loader size={14} className="animate-spin" /> Saving...</> : "Save Changes"}
          </button>
          {saved && <span className="text-xs text-green-400">Saved!</span>}
        </div>
      </div>

      {/* Basic info */}
      <div className="card mb-4">
        <h2 className="text-sm font-semibold text-[var(--text-strong)] mb-4">Basic Information</h2>
        <div className="grid grid-cols-2 gap-x-8 gap-y-4">
          <InfoField label="Email" value={me.email} />
          <InfoField label="Member Since" value={memberSince} />
          <InfoField label="Account Balance" value={`₹${totalEarned.toFixed(2)}`} highlight />
        </div>
      </div>

      {/* Stats */}
      <div className="card">
        <h2 className="text-sm font-semibold text-[var(--text-strong)] mb-4">Statistics</h2>
        {loading ? (
          <div className="text-center py-6 text-[var(--text-dim)] text-sm animate-pulse">Loading...</div>
        ) : (
          <div className="grid grid-cols-3 gap-4 text-center">
            <StatCell value={submissions.length} label="Total Submissions" color="text-[#FF6B00]" />
            <StatCell value={`${approvalRate}%`} label="Approval Rate" color="text-green-400" />
            <StatCell value={`₹${avgPerSub.toFixed(2)}`} label="Avg per Submission" color="text-blue-400" />
          </div>
        )}
      </div>
    </div>
  );
}

function InfoField({ label, value, highlight }) {
  return (
    <div>
      <div className="text-xs text-[var(--text-dim)] mb-1">{label}</div>
      <div className={`text-sm font-medium ${highlight ? "text-[#FF6B00]" : "text-[var(--text-strong)]"}`}>{value}</div>
    </div>
  );
}

function StatCell({ value, label, color }) {
  return (
    <div>
      <div className={`text-2xl font-bold font-mono mb-1 ${color}`}>{value}</div>
      <div className="text-xs text-[var(--text-muted)]">{label}</div>
    </div>
  );
}
