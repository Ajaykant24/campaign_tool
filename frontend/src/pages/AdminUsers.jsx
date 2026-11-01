import { useEffect, useState } from "react";
import { Plus, UserCheck, UserX, Trash2, Users, KeyRound, ShieldCheck, Download, Loader, Ban } from "lucide-react";
import api from "../utils/api";
import UserDetailPanel from "../components/UserDetailPanel";
import { downloadReport } from "../utils/downloadReport";

export default function AdminUsers() {
  const [users, setUsers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [showInvite, setShowInvite] = useState(false);
  const [invite, setInvite] = useState({ email: "", name: "", role: "clipper" });
  const [selectedUser, setSelectedUser] = useState(null);
  const [campaigns, setCampaigns] = useState([]);
  const [reportCampaignId, setReportCampaignId] = useState("");
  const [downloadingReport, setDownloadingReport] = useState(false);

  useEffect(() => {
    fetchUsers();
    // Lightweight {id, name, status} list — this page only needs it for the
    // "download report for campaign X" picker, not the full stats aggregate.
    api.get("/campaigns/list").then((res) => setCampaigns(res.data || [])).catch(() => {});
  }, []);

  const fetchUsers = () => {
    api.get("/users").then((res) => setUsers(res.data)).finally(() => setLoading(false));
  };

  const handleDownloadAllReport = async () => {
    setDownloadingReport(true);
    try {
      const params = reportCampaignId ? `?campaign_id=${reportCampaignId}` : "";
      await downloadReport(`/reports/all-clippers${params}`, `all-clippers-report-${new Date().toISOString().slice(0, 10)}.pdf`);
    } catch (err) {
      alert(err.response?.data?.error || "Failed to download report");
    } finally {
      setDownloadingReport(false);
    }
  };

  const toggleApprove = async (user) => {
    await api.patch(`/users/${user.id}/approve`, { approved: !user.approved });
    setUsers((prev) => prev.map((u) => u.id === user.id ? { ...u, approved: user.approved ? 0 : 1 } : u));
  };

  const deleteUser = async (id) => {
    if (!confirm("Remove this user?")) return;
    await api.delete(`/users/${id}`);
    setUsers((prev) => prev.filter((u) => u.id !== id));
  };

  // Banning is permanent and strong: blocks login immediately, blocks their
  // email from ever registering again (even after deleting this row), and
  // stops every notification (push or in-app) — unlike Remove, which just
  // deletes the row and leaves them free to sign up again.
  const banUser = async (user) => {
    const reason = prompt(
      `Ban "${user.name}" (${user.email})?\n\nThey will never be able to log in or register again with this email, and will stop receiving any notifications.\n\nOptional reason (shown only to you):`
    );
    if (reason === null) return;
    await api.patch(`/users/${user.id}/ban`, { banned: true, reason });
    setUsers((prev) => prev.map((u) => u.id === user.id ? { ...u, banned: 1, approved: 0, ban_reason: reason } : u));
  };

  const unbanUser = async (user) => {
    if (!confirm(`Unban "${user.name}" (${user.email})? They'll be able to register/log in again (still as Pending until you approve them).`)) return;
    await api.patch(`/users/${user.id}/ban`, { banned: false });
    setUsers((prev) => prev.map((u) => u.id === user.id ? { ...u, banned: 0, ban_reason: "" } : u));
  };

  // For banning an email with no user row left to click "Ban" on — e.g. the
  // account was already deleted. Same permanent effect: blocks that email
  // from ever registering again.
  const banEmailDirect = async () => {
    const email = prompt("Email to ban (they can never register or log in with it again):");
    if (!email || !email.trim()) return;
    const reason = prompt(`Optional reason for banning ${email.trim()} (shown only to you):`);
    if (reason === null) return;
    try {
      await api.post("/users/ban-email", { email: email.trim(), reason });
      alert(`${email.trim()} is now banned.`);
      fetchUsers();
    } catch (err) {
      alert(err.response?.data?.error || "Failed to ban email");
    }
  };

  const resetPassword = async (user) => {
    const input = prompt(
      `Set a new password for ${user.name} (${user.email}).\nLeave blank to auto-generate one:`
    );
    if (input === null) return;
    try {
      const res = await api.patch(`/users/${user.id}/password`, input ? { password: input } : {});
      const newPass = res.data.password;
      window.prompt(`New password for ${user.email}\n\nCopy it and share it with them:`, newPass);
    } catch (err) {
      alert(err.response?.data?.error || "Failed to reset password");
    }
  };

  const handleInvite = async () => {
    try {
      await api.post("/users/invite", invite);
      alert(`Invited! ${invite.email} can now register with their own password.`);
      setShowInvite(false);
      setInvite({ email: "", name: "", role: "clipper" });
      fetchUsers();
    } catch (err) {
      alert(err.response?.data?.error || "Failed to invite");
    }
  };

  const banned = users.filter((u) => u.banned);
  const pending = users.filter((u) => !u.banned && !u.approved && u.role !== "admin");
  const approved = users.filter((u) => !u.banned && (u.approved || u.role === "admin"));

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3 mb-6">
        <div>
          <h1 className="text-xl font-bold text-[var(--text-strong)] font-mono">USERS</h1>
          <p className="text-sm text-[var(--text-dim)]">Manage clipper access and approvals</p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <select value={reportCampaignId} onChange={(e) => setReportCampaignId(e.target.value)} className="text-sm" style={{ width: "auto" }}>
            <option value="">All Campaigns</option>
            {campaigns.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
          <button onClick={handleDownloadAllReport} disabled={downloadingReport}
            className="btn-ghost flex items-center gap-2 disabled:opacity-50">
            {downloadingReport ? <><Loader size={16} className="animate-spin" /> Preparing…</> : <><Download size={16} /> All Clippers Report</>}
          </button>
          <button className="btn-primary flex items-center gap-2" onClick={() => setShowInvite(true)}>
            <Plus size={16} /> Invite Clipper
          </button>
          <button onClick={banEmailDirect} title="Ban an email that has no account left (e.g. already deleted)"
            className="btn-ghost flex items-center gap-2 text-red-400 hover:text-red-300">
            <Ban size={16} /> Ban Email
          </button>
        </div>
      </div>

      {/* Invite form */}
      {showInvite && (
        <div className="card mb-5 border-[#FF6B00]/20">
          <h2 className="text-sm font-bold text-[var(--text-strong)] mb-4">Invite a Clipper</h2>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mb-3">
            <div>
              <label className="text-xs text-[var(--text-muted)] mb-1 block">Name</label>
              <input placeholder="Full Name" value={invite.name} onChange={(e) => setInvite({ ...invite, name: e.target.value })} />
            </div>
            <div>
              <label className="text-xs text-[var(--text-muted)] mb-1 block">Email</label>
              <input type="email" placeholder="clipper@email.com" value={invite.email} onChange={(e) => setInvite({ ...invite, email: e.target.value })} />
            </div>
            <div>
              <label className="text-xs text-[var(--text-muted)] mb-1 block">Role</label>
              <select value={invite.role} onChange={(e) => setInvite({ ...invite, role: e.target.value })}>
                <option value="clipper">Clipper</option>
                <option value="admin">Admin</option>
              </select>
            </div>
          </div>
          <div className="flex gap-2">
            <button className="btn-primary" onClick={handleInvite}>Send Invite</button>
            <button className="btn-ghost" onClick={() => setShowInvite(false)}>Cancel</button>
          </div>
          <p className="text-xs text-[var(--text-dim)] mt-2">* Invited user can register with this email and set their own password. They'll be pre-approved.</p>
        </div>
      )}

      {/* Banned — shown first, so they're never lost in the shuffle */}
      {banned.length > 0 && (
        <div className="mb-6">
          <h2 className="text-xs font-bold text-red-400 uppercase tracking-widest mb-3">Banned ({banned.length})</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {banned.map((u) => (
              <UserCard key={u.id} user={u} onClick={() => setSelectedUser(u)} onToggle={() => toggleApprove(u)} onDelete={() => deleteUser(u.id)} onResetPassword={() => resetPassword(u)} onBan={() => banUser(u)} onUnban={() => unbanUser(u)} />
            ))}
          </div>
        </div>
      )}

      {/* Pending approvals */}
      {pending.length > 0 && (
        <div className="mb-6">
          <h2 className="text-xs font-bold text-yellow-400 uppercase tracking-widest mb-3">Pending Approval ({pending.length})</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {pending.map((u) => (
              <UserCard key={u.id} user={u} onClick={() => setSelectedUser(u)} onToggle={() => toggleApprove(u)} onDelete={() => deleteUser(u.id)} onResetPassword={() => resetPassword(u)} onBan={() => banUser(u)} onUnban={() => unbanUser(u)} />
            ))}
          </div>
        </div>
      )}

      {/* Approved users */}
      <div>
        <h2 className="text-xs font-bold text-[var(--text-dim)] uppercase tracking-widest mb-3">Active Users ({approved.length})</h2>
        {loading ? (
          <div className="text-center py-10 text-[var(--text-dim)] text-sm animate-pulse">Loading...</div>
        ) : approved.length === 0 ? (
          <div className="text-center py-10">
            <Users size={28} className="mx-auto text-[var(--border-strong)] mb-2" />
            <p className="text-[var(--text-dim)] text-sm">No approved users yet</p>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {approved.map((u) => (
              <UserCard key={u.id} user={u} onClick={() => setSelectedUser(u)} onToggle={() => toggleApprove(u)} onDelete={() => deleteUser(u.id)} onResetPassword={() => resetPassword(u)} onBan={() => banUser(u)} onUnban={() => unbanUser(u)} />
            ))}
          </div>
        )}
      </div>

      {selectedUser && (
        <UserDetailPanel
          user={selectedUser}
          onClose={() => setSelectedUser(null)}
          onUpdated={fetchUsers}
        />
      )}
    </div>
  );
}

function UserCard({ user, onClick, onToggle, onDelete, onResetPassword, onBan, onUnban }) {
  const me = JSON.parse(localStorage.getItem("ct_user") || "{}");
  const isSelf = user.id === me.id;
  const isAdmin = user.role === "admin";

  const avatarColors = [
    "from-[#FF6B00] to-[#FF9900]",
    "from-purple-500 to-pink-500",
    "from-blue-500 to-cyan-500",
    "from-green-500 to-emerald-500",
    "from-rose-500 to-red-500",
  ];
  const colorClass = avatarColors[user.id % avatarColors.length];

  return (
    <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] overflow-hidden flex flex-col hover:border-[#FF6B00]/30 transition-colors">
      {/* Card header — clicking opens detail panel */}
      <div className="p-4 flex items-center gap-3 cursor-pointer" onClick={onClick}>
        <div className={`w-12 h-12 rounded-xl bg-gradient-to-br ${colorClass} flex items-center justify-center text-white text-lg font-bold flex-shrink-0`}>
          {user.name?.[0]?.toUpperCase() || "?"}
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5 flex-wrap">
            <span className="text-sm font-semibold text-[var(--text-strong)] truncate">{user.name}</span>
            {isAdmin && (
              <span className="flex items-center gap-0.5 text-[10px] bg-[#FF6B00]/20 text-[#FF6B00] px-1.5 py-0.5 rounded font-mono">
                <ShieldCheck size={9} /> ADMIN
              </span>
            )}
            {user.role === "moderator" && (
              <span className="flex items-center gap-0.5 text-[10px] bg-blue-400/15 text-blue-300 px-1.5 py-0.5 rounded font-mono">
                <ShieldCheck size={9} /> MOD
              </span>
            )}
          </div>
          <div className="text-xs text-[var(--text-dim)] truncate mt-0.5">{user.email}</div>
        </div>
        <div className={`text-[10px] px-2 py-1 rounded-full font-medium flex-shrink-0 ${
          user.banned
            ? "bg-red-400/10 text-red-400 border border-red-400/20"
            : user.approved || isAdmin
              ? "bg-green-400/10 text-green-400 border border-green-400/20"
              : "bg-yellow-400/10 text-yellow-400 border border-yellow-400/20"
        }`}>
          {user.banned ? "Banned" : user.approved || isAdmin ? "Approved" : "Pending"}
        </div>
      </div>

      {!!user.banned && user.ban_reason && (
        <div className="px-4 pb-2 -mt-1 text-[11px] text-[var(--text-dim)] truncate" title={user.ban_reason}>
          Reason: {user.ban_reason}
        </div>
      )}

      {/* Action buttons — stopPropagation so they don't open the panel.
          A banned account can't log in anyway, so its only actions are
          Unban or Remove — no point offering Password/Approve for it. */}
      {!isSelf && !!user.banned && (
        <div className="border-t border-[var(--border)] grid grid-cols-2 divide-x divide-[var(--border)]"
          onClick={(e) => e.stopPropagation()}>
          <button onClick={onUnban}
            className="flex flex-col items-center gap-1 py-3 text-[var(--text-muted)] hover:text-green-400 hover:bg-green-400/5 transition-colors">
            <ShieldCheck size={16} />
            <span className="text-[10px] font-medium">Unban</span>
          </button>
          <button onClick={onDelete}
            className="flex flex-col items-center gap-1 py-3 text-[var(--text-muted)] hover:text-red-400 hover:bg-red-400/5 transition-colors">
            <Trash2 size={16} />
            <span className="text-[10px] font-medium">Remove</span>
          </button>
        </div>
      )}
      {!isSelf && !user.banned && (
        <div className="border-t border-[var(--border)] grid grid-cols-4 divide-x divide-[var(--border)]"
          onClick={(e) => e.stopPropagation()}>
          <button onClick={onResetPassword}
            className="flex flex-col items-center gap-1 py-3 text-[var(--text-muted)] hover:text-[#FF6B00] hover:bg-[#FF6B00]/5 transition-colors">
            <KeyRound size={16} />
            <span className="text-[10px] font-medium">Password</span>
          </button>
          <button onClick={onToggle}
            className={`flex flex-col items-center gap-1 py-3 transition-colors ${
              user.approved
                ? "text-[var(--text-muted)] hover:text-yellow-400 hover:bg-yellow-400/5"
                : "text-[var(--text-muted)] hover:text-green-400 hover:bg-green-400/5"
            }`}>
            {user.approved ? <UserX size={16} /> : <UserCheck size={16} />}
            <span className="text-[10px] font-medium">{user.approved ? "Revoke" : "Approve"}</span>
          </button>
          <button onClick={onBan}
            className="flex flex-col items-center gap-1 py-3 text-[var(--text-muted)] hover:text-red-400 hover:bg-red-400/5 transition-colors">
            <Ban size={16} />
            <span className="text-[10px] font-medium">Ban</span>
          </button>
          <button onClick={onDelete}
            className="flex flex-col items-center gap-1 py-3 text-[var(--text-muted)] hover:text-red-400 hover:bg-red-400/5 transition-colors">
            <Trash2 size={16} />
            <span className="text-[10px] font-medium">Remove</span>
          </button>
        </div>
      )}

      {isSelf && (
        <div className="border-t border-[var(--border)] px-4 py-2.5">
          <span className="text-xs text-[var(--text-dim)]">Logged in as you</span>
        </div>
      )}
    </div>
  );
}
