import { useEffect, useState } from "react";
import { Plus, UserCheck, UserX, Trash2, Users, KeyRound } from "lucide-react";
import api from "../utils/api";

export default function AdminUsers() {
  const [users, setUsers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [showInvite, setShowInvite] = useState(false);
  const [invite, setInvite] = useState({ email: "", name: "", role: "clipper" });

  useEffect(() => { fetchUsers(); }, []);

  const fetchUsers = () => {
    api.get("/users").then((res) => setUsers(res.data)).finally(() => setLoading(false));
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

  const resetPassword = async (user) => {
    const input = prompt(
      `Set a new password for ${user.name} (${user.email}).\nLeave blank to auto-generate one:`
    );
    if (input === null) return; // cancelled
    try {
      const res = await api.patch(`/users/${user.id}/password`, input ? { password: input } : {});
      const newPass = res.data.password;
      window.prompt(
        `New password for ${user.email}\n\nCopy it and share it with them:`,
        newPass
      );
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

  const pending = users.filter((u) => !u.approved && u.role !== "admin");
  const approved = users.filter((u) => u.approved || u.role === "admin");

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3 mb-6">
        <div>
          <h1 className="text-xl font-bold text-white font-mono">USERS</h1>
          <p className="text-sm text-[#555]">Manage clipper access and approvals</p>
        </div>
        <button className="btn-primary flex items-center gap-2 shrink-0" onClick={() => setShowInvite(true)}>
          <Plus size={16} /> Invite Clipper
        </button>
      </div>

      {/* Invite form */}
      {showInvite && (
        <div className="card mb-5 border-[#FF6B00]/20">
          <h2 className="text-sm font-bold text-white mb-4">Invite a Clipper</h2>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mb-3">
            <div>
              <label className="text-xs text-[#777] mb-1 block">Name</label>
              <input placeholder="Full Name" value={invite.name} onChange={(e) => setInvite({ ...invite, name: e.target.value })} />
            </div>
            <div>
              <label className="text-xs text-[#777] mb-1 block">Email</label>
              <input type="email" placeholder="clipper@email.com" value={invite.email} onChange={(e) => setInvite({ ...invite, email: e.target.value })} />
            </div>
            <div>
              <label className="text-xs text-[#777] mb-1 block">Role</label>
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
          <p className="text-xs text-[#555] mt-2">* Invited user can register with this email and set their own password. They'll be pre-approved.</p>
        </div>
      )}

      {/* Pending approvals */}
      {pending.length > 0 && (
        <div className="mb-5">
          <h2 className="text-xs font-bold text-yellow-400 uppercase tracking-widest mb-3">Pending Approval ({pending.length})</h2>
          <div className="space-y-2">
            {pending.map((u) => (
              <UserRow key={u.id} user={u} onToggle={() => toggleApprove(u)} onDelete={() => deleteUser(u.id)} onResetPassword={() => resetPassword(u)} />
            ))}
          </div>
        </div>
      )}

      {/* Approved users */}
      <div>
        <h2 className="text-xs font-bold text-[#555] uppercase tracking-widest mb-3">Active Users ({approved.length})</h2>
        {loading ? (
          <div className="text-center py-10 text-[#555] text-sm animate-pulse">Loading...</div>
        ) : approved.length === 0 ? (
          <div className="text-center py-10">
            <Users size={28} className="mx-auto text-[#333] mb-2" />
            <p className="text-[#555] text-sm">No approved users yet</p>
          </div>
        ) : (
          <div className="space-y-2">
            {approved.map((u) => (
              <UserRow key={u.id} user={u} onToggle={() => toggleApprove(u)} onDelete={() => deleteUser(u.id)} onResetPassword={() => resetPassword(u)} />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function UserRow({ user, onToggle, onDelete, onResetPassword }) {
  const me = JSON.parse(localStorage.getItem("ct_user") || "{}");
  const isSelf = user.id === me.id;

  return (
    <div className="flex items-center gap-3 p-3 rounded-xl bg-[#111] border border-[#1E1E1E]">
      <div className="w-8 h-8 rounded-full bg-[#FF6B00]/10 flex items-center justify-center text-[#FF6B00] text-sm font-bold">
        {user.name?.[0]?.toUpperCase() || "?"}
      </div>
      <div className="flex-1 min-w-0">
        <div className="text-sm font-medium text-white flex items-center gap-2">
          {user.name}
          {user.role === "admin" && <span className="text-xs bg-[#FF6B00]/20 text-[#FF6B00] px-1.5 py-0.5 rounded font-mono">ADMIN</span>}
        </div>
        <div className="text-xs text-[#555] truncate">{user.email}</div>
      </div>
      <div className={`text-xs px-2 py-1 rounded-full ${user.approved ? "badge-approved" : "badge-pending"}`}>
        {user.approved ? "approved" : "pending"}
      </div>
      <div className="flex gap-1">
        <button onClick={onResetPassword} title="Reset password"
          className="p-1.5 rounded-lg text-[#555] hover:text-[#FF6B00] hover:bg-[#FF6B00]/10 transition-colors">
          <KeyRound size={14} />
        </button>
        {!isSelf && (
          <>
            <button onClick={onToggle} title={user.approved ? "Revoke" : "Approve"}
              className={`p-1.5 rounded-lg transition-colors ${user.approved ? "text-[#555] hover:text-yellow-400 hover:bg-yellow-900/20" : "text-[#555] hover:text-green-400 hover:bg-green-900/20"}`}>
              {user.approved ? <UserX size={14} /> : <UserCheck size={14} />}
            </button>
            <button onClick={onDelete} className="p-1.5 rounded-lg text-[#555] hover:text-red-400 hover:bg-red-900/20 transition-colors">
              <Trash2 size={14} />
            </button>
          </>
        )}
      </div>
    </div>
  );
}
