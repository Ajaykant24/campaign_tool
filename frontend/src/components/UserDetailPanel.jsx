import { useEffect, useState, useRef } from "react";
import {
  X, CheckCircle, XCircle, Clock, Eye, Pencil, Plus, Check,
  Trash2, AlertTriangle, ShieldCheck, ShieldAlert, ExternalLink, ChevronDown, ChevronUp, Activity, Copy, Download, Loader, Ban,
} from "lucide-react";
import api from "../utils/api";
import { formatDateTime } from "../utils/format";
import { getStoredUser, hasPerm } from "../utils/perms";
import { downloadReport } from "../utils/downloadReport";

const emptyPayment = { campaign_name: "", views: "", cpm: "", earning: "", note: "" };
const emptyAccount = { username: "", access_token: "", ig_user_id: "" };
const PERM_LIST = [
  { key: "campaigns", label: "Manage campaigns" },
  { key: "submissions", label: "Approve & manage clips" },
  { key: "payments", label: "Manage payments" },
  { key: "users", label: "Manage user accounts" },
  { key: "prompts", label: "Manage prompts" },
];

const daysUntil = (iso) => (iso ? Math.max(0, Math.round((new Date(iso).getTime() - Date.now()) / 86400000)) : null);

export default function UserDetailPanel({ user, onClose, onUpdated }) {
  const viewer = getStoredUser();
  const viewerIsAdmin = viewer?.role === "admin";
  const canPay = hasPerm(viewer, "payments");
  const canManageUsers = hasPerm(viewer, "users");
  const isSelf = viewer?.id === user.id;
  const [roleVal, setRoleVal] = useState(user.role || "clipper");
  const [permsVal, setPermsVal] = useState(() => { try { return JSON.parse(user.permissions || "{}"); } catch { return {}; } });
  const [accessSaving, setAccessSaving] = useState(false);
  const [bannedVal, setBannedVal] = useState(!!user.banned);
  const [banSaving, setBanSaving] = useState(false);

  // Banning is permanent and strong: blocks login immediately, blocks their
  // email from ever registering again, and stops every notification.
  const handleBan = async () => {
    const reason = prompt(
      `Ban "${user.name}" (${user.email})?\n\nThey will never be able to log in or register again with this email, and will stop receiving any notifications.\n\nOptional reason (shown only to you):`
    );
    if (reason === null) return;
    setBanSaving(true);
    try {
      await api.patch(`/users/${user.id}/ban`, { banned: true, reason });
      setBannedVal(true);
      onUpdated && onUpdated();
    } catch (err) { alert(err.response?.data?.error || "Failed to ban user"); }
    finally { setBanSaving(false); }
  };
  const handleUnban = async () => {
    if (!confirm(`Unban "${user.name}" (${user.email})? They'll be able to register/log in again (still as Pending until approved).`)) return;
    setBanSaving(true);
    try {
      await api.patch(`/users/${user.id}/ban`, { banned: false });
      setBannedVal(false);
      onUpdated && onUpdated();
    } catch (err) { alert(err.response?.data?.error || "Failed to unban user"); }
    finally { setBanSaving(false); }
  };

  const saveRole = async (newRole) => {
    setRoleVal(newRole);
    setAccessSaving(true);
    try {
      await api.patch(`/users/${user.id}/role`, { role: newRole });
      if (newRole !== "moderator") setPermsVal({});
      onUpdated && onUpdated();
    } catch (err) { alert(err.response?.data?.error || "Failed to update role"); }
    finally { setAccessSaving(false); }
  };
  const togglePerm = async (key) => {
    const next = { ...permsVal, [key]: !permsVal[key] };
    setPermsVal(next);
    setAccessSaving(true);
    try {
      await api.patch(`/users/${user.id}/permissions`, { permissions: next });
      onUpdated && onUpdated();
    } catch (err) { alert(err.response?.data?.error || "Failed to update permissions"); }
    finally { setAccessSaving(false); }
  };
  const [tab, setTab] = useState("overview");
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [paymentForm, setPaymentForm] = useState(null);
  const [saving, setSaving] = useState(false);
  const [confirmRecord, setConfirmRecord] = useState(null);
  const [reportCampaignId, setReportCampaignId] = useState("");
  const [downloadingReport, setDownloadingReport] = useState(false);

  const handleDownloadReport = async () => {
    setDownloadingReport(true);
    try {
      const params = reportCampaignId ? `?campaign_id=${reportCampaignId}` : "";
      const safeName = (user.name || "clipper").replace(/[^a-z0-9]+/gi, "-").toLowerCase();
      await downloadReport(`/reports/clipper/${user.id}${params}`, `${safeName}-report-${new Date().toISOString().slice(0, 10)}.pdf`);
    } catch (err) {
      alert(err.response?.data?.error || "Failed to download report");
    } finally {
      setDownloadingReport(false);
    }
  };

  // Social accounts state
  const [accounts, setAccounts] = useState([]);
  const [accountForm, setAccountForm] = useState(null); // null=closed, {}=open
  const [editAccountId, setEditAccountId] = useState(null);
  const [editTokenForm, setEditTokenForm] = useState({ access_token: "", ig_user_id: "" });
  const [accountSaving, setAccountSaving] = useState(false);
  const [testingId, setTestingId] = useState(null);
  const [accountTests, setAccountTests] = useState({});
  const [verifyingId, setVerifyingId] = useState(null);
  const [accountVerifies, setAccountVerifies] = useState({});
  const [copiedId, setCopiedId] = useState(null);

  const handleTestAccount = async (id) => {
    setTestingId(id);
    try {
      const res = await api.post(`/social-accounts/${id}/test`);
      setAccountTests((p) => ({ ...p, [id]: res.data }));
    } catch (err) {
      setAccountTests((p) => ({ ...p, [id]: { ok: false, error: err.response?.data?.error || "Test failed" } }));
    } finally {
      setTestingId(null);
    }
  };

  const handleVerifyAccount = async (id) => {
    setVerifyingId(id);
    setAccountVerifies((p) => ({ ...p, [id]: null }));
    try {
      const res = await api.post(`/social-accounts/${id}/verify`);
      setAccountVerifies((p) => ({ ...p, [id]: res.data }));
      if (res.data.ok) refreshAccounts();
    } catch (err) {
      setAccountVerifies((p) => ({ ...p, [id]: { ok: false, error: err.response?.data?.error || "Verification failed" } }));
    } finally {
      setVerifyingId(null);
    }
  };

  const copyAccountCode = (id, code) => {
    navigator.clipboard?.writeText(code);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 1500);
  };

  useEffect(() => {
    if (!user) return;
    setLoading(true);
    setData(null);
    setTab("overview");
    setAccounts([]);
    api.get(`/users/${user.id}/stats`)
      .then((res) => setData(res.data))
      .finally(() => setLoading(false));
    api.get(`/social-accounts?user_id=${user.id}`).then((res) => setAccounts(res.data)).catch(() => {});
  }, [user?.id]);

  const refresh = () => {
    api.get(`/users/${user.id}/stats`).then((res) => setData(res.data));
  };

  const refreshAccounts = () => {
    api.get(`/social-accounts?user_id=${user.id}`).then((res) => setAccounts(res.data)).catch(() => {});
  };

  const handleAddAccount = async () => {
    if (!accountForm?.username) return;
    setAccountSaving(true);
    try {
      await api.post("/social-accounts", { ...accountForm, user_id: user.id });
      setAccountForm(null);
      refreshAccounts();
    } catch (err) {
      alert(err.response?.data?.error || "Failed to add account");
    } finally {
      setAccountSaving(false);
    }
  };

  const handleUpdateToken = async (id) => {
    setAccountSaving(true);
    try {
      await api.patch(`/social-accounts/${id}`, editTokenForm);
      setEditAccountId(null);
      refreshAccounts();
    } catch (err) {
      alert(err.response?.data?.error || "Failed to update");
    } finally {
      setAccountSaving(false);
    }
  };

  const handleDeleteAccount = async (id, username) => {
    if (!confirm(`Remove @${username}?`)) return;
    await api.delete(`/social-accounts/${id}`);
    refreshAccounts();
  };

  const handlePaymentFormChange = (e) => {
    const next = { ...paymentForm, [e.target.name]: e.target.value };
    if (e.target.name === "views" || e.target.name === "cpm") {
      const v = parseFloat(next.views || 0);
      const c = parseFloat(next.cpm || 0);
      if (v && c) next.earning = (v * c / 1000).toFixed(2);
    }
    setPaymentForm(next);
  };

  // Pre-fill the payment form from a campaign's approved-clip earnings and jump
  // to the Payments tab. CPM is carried over so the earning auto-recalculates
  // from views × CPM if the admin tweaks either field.
  const prefillPaymentFromCampaign = (c) => {
    setPaymentForm({
      ...emptyPayment,
      campaign_name: c.campaign_name,
      views: String(Number(c.total_views || 0)),
      cpm: c.payment_type === "flat" ? "" : String(c.cpm ?? ""),
      earning: Number(c.earned || 0).toFixed(2),
    });
    setTab("payments");
  };

  const savePayment = async () => {
    if (!paymentForm.campaign_name || paymentForm.earning === "") return;
    setSaving(true);
    try {
      if (paymentForm.id) {
        await api.patch(`/payments/${paymentForm.id}`, paymentForm);
      } else {
        await api.post("/payments", { ...paymentForm, clipper_id: user.id });
      }
      setPaymentForm(null);
      refresh();
    } catch (err) {
      alert(err.response?.data?.error || "Failed to save");
    } finally {
      setSaving(false);
    }
  };

  const confirmToggle = async () => {
    const newStatus = confirmRecord.status === "completed" ? "pending" : "completed";
    await api.patch(`/payments/${confirmRecord.id}`, { status: newStatus });
    setConfirmRecord(null);
    refresh();
  };

  const deletePayment = async (id) => {
    if (!confirm("Delete this payment record?")) return;
    await api.delete(`/payments/${id}`);
    refresh();
  };

  // A campaign counts as "added" once a payment record exists for it (matched
  // by name). Used to flip the Pay button to "Added" so the admin doesn't
  // accidentally create duplicate payouts.
  const isCampaignPaid = (name) =>
    !!data?.payments?.some((p) => (p.campaign_name || "").trim() === (name || "").trim());

  const avatarColors = [
    "from-[#FF6B00] to-[#FF9900]",
    "from-purple-500 to-pink-500",
    "from-blue-500 to-cyan-500",
    "from-green-500 to-emerald-500",
    "from-rose-500 to-red-500",
  ];
  const colorClass = avatarColors[user.id % avatarColors.length];
  const isAdmin = user.role === "admin";

  return (
    <>
      {/* Backdrop */}
      <div className="fixed inset-0 z-40 bg-black/60" onClick={onClose} />

      {/* Slide-in panel */}
      <div className="fixed right-0 top-0 bottom-0 z-50 w-full max-w-2xl flex flex-col"
        style={{ background: "var(--bg)", borderLeft: "1px solid var(--border)" }}>

        {/* Sticky header */}
        <div className="flex-shrink-0 border-b border-[var(--border)] px-5 py-4"
          style={{ background: "var(--bg)" }}>
          <div className="flex items-center gap-3">
            {data?.user?.avatar ? (
              <img src={data.user.avatar} alt="" className="w-12 h-12 rounded-xl object-cover flex-shrink-0" />
            ) : (
              <div className={`w-12 h-12 rounded-xl bg-gradient-to-br ${colorClass} flex items-center justify-center text-white text-lg font-bold flex-shrink-0`}>
                {user.name?.[0]?.toUpperCase() || "?"}
              </div>
            )}
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-1.5 flex-wrap">
                <span className="text-base font-semibold text-[var(--text-strong)]">{user.name}</span>
                {isAdmin && (
                  <span className="flex items-center gap-0.5 text-[10px] bg-[#FF6B00]/20 text-[#FF6B00] px-1.5 py-0.5 rounded font-mono">
                    <ShieldCheck size={9} /> ADMIN
                  </span>
                )}
                {user.role === "moderator" && (
                  <span className="flex items-center gap-0.5 text-[10px] bg-blue-400/15 text-blue-300 px-1.5 py-0.5 rounded font-mono">
                    <ShieldCheck size={9} /> MODERATOR
                  </span>
                )}
              </div>
              <div className="text-xs text-[var(--text-dim)] truncate mt-0.5">{user.email}</div>
            </div>
            <span className={`text-[10px] px-2 py-1 rounded-full font-medium flex-shrink-0 ${
              bannedVal
                ? "bg-red-400/10 text-red-400 border border-red-400/20"
                : user.approved || isAdmin
                  ? "bg-green-400/10 text-green-400 border border-green-400/20"
                  : "bg-yellow-400/10 text-yellow-400 border border-yellow-400/20"
            }`}>
              {bannedVal ? "Banned" : user.approved || isAdmin ? "Approved" : "Pending"}
            </span>
            <button onClick={onClose}
              className="ml-1 p-2 text-[var(--text-dim)] hover:text-[var(--text-strong)] hover:bg-[var(--border)] rounded-lg transition-colors">
              <X size={18} />
            </button>
          </div>

          {/* Download this clipper's report */}
          <div className="flex flex-wrap items-center gap-2 mt-3">
            <select value={reportCampaignId} onChange={(e) => setReportCampaignId(e.target.value)}
              className="text-xs" style={{ width: "auto" }}>
              <option value="">All Campaigns</option>
              {(data?.campaigns || []).map((c) => (
                <option key={c.campaign_id} value={c.campaign_id}>{c.campaign_name}</option>
              ))}
            </select>
            <button onClick={handleDownloadReport} disabled={downloadingReport}
              className="btn-ghost text-xs flex items-center gap-1.5 disabled:opacity-50">
              {downloadingReport ? <><Loader size={12} className="animate-spin" /> Preparing…</> : <><Download size={12} /> Download Report</>}
            </button>
            {canManageUsers && !isSelf && (
              bannedVal ? (
                <button onClick={handleUnban} disabled={banSaving}
                  className="text-xs flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-green-400/30 text-green-400 hover:bg-green-400/10 transition-colors disabled:opacity-50">
                  <ShieldCheck size={12} /> Unban
                </button>
              ) : (
                <button onClick={handleBan} disabled={banSaving}
                  className="text-xs flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-red-400/30 text-red-400 hover:bg-red-400/10 transition-colors disabled:opacity-50">
                  <Ban size={12} /> Ban
                </button>
              )
            )}
          </div>

          {/* Tabs */}
          <div className="flex flex-wrap gap-1 mt-4 p-1 bg-[var(--surface)] border border-[var(--border)] rounded-xl w-fit">
            {["overview", "submissions", "payments", "accounts", ...(viewerIsAdmin ? ["access"] : [])].map((t) => (
              <button key={t} onClick={() => setTab(t)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium capitalize transition-all ${
                  tab === t ? "bg-[#FF6B00] text-white" : "text-[var(--text-muted)] hover:text-[var(--text-strong)]"
                }`}>
                {t}
                {t === "submissions" && data?.submissions?.length ? (
                  <span className={`ml-1 text-[10px] ${tab === t ? "opacity-80" : "opacity-50"}`}>
                    ({data.submissions.length})
                  </span>
                ) : null}
                {t === "payments" && data?.payments?.length ? (
                  <span className={`ml-1 text-[10px] ${tab === t ? "opacity-80" : "opacity-50"}`}>
                    ({data.payments.length})
                  </span>
                ) : null}
                {t === "accounts" && accounts.length ? (
                  <span className={`ml-1 text-[10px] ${tab === t ? "opacity-80" : "opacity-50"}`}>
                    ({accounts.length})
                  </span>
                ) : null}
              </button>
            ))}
          </div>
        </div>

        {/* Scrollable content */}
        <div className="flex-1 overflow-y-auto p-5">
          {loading ? (
            <div className="text-center py-16 text-[var(--text-dim)] text-sm animate-pulse">Loading user data...</div>
          ) : !data ? (
            <div className="text-center py-16 text-[var(--text-dim)] text-sm">Failed to load data</div>
          ) : (
            <>
              {/* ── OVERVIEW ── */}
              {tab === "overview" && (
                <div>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 mb-6">
                    {[
                      { label: "Total Clips", value: data.summary.total_submissions, color: "text-[var(--text-strong)]" },
                      { label: "Approved", value: data.summary.approved, color: "text-green-400" },
                      { label: "Rejected", value: data.summary.rejected, color: "text-red-400" },
                      { label: "Pending", value: data.summary.pending, color: "text-yellow-400" },
                      { label: "Total Views", value: Number(data.summary.total_views).toLocaleString(), color: "text-blue-400" },
                      { label: "Total Earned", value: `₹${Number(data.summary.total_earned).toFixed(2)}`, color: "text-[#FF6B00]" },
                    ].map((s) => (
                      <div key={s.label} className="bg-[var(--surface)] border border-[var(--border)] rounded-xl p-3">
                        <div className="text-[10px] text-[var(--text-dim)] uppercase tracking-wider mb-1">{s.label}</div>
                        <div className={`text-xl font-bold font-mono ${s.color}`}>{s.value}</div>
                      </div>
                    ))}
                  </div>

                  <h3 className="text-xs font-bold text-[var(--text-dim)] uppercase tracking-widest mb-3">Per Campaign</h3>
                  {data.campaigns.length === 0 ? (
                    <div className="text-center py-10 text-[var(--text-dim)] text-sm">No campaign activity yet</div>
                  ) : (
                    <div className="space-y-2">
                      {data.campaigns.map((c) => (
                        <div key={c.campaign_id}
                          className="bg-[var(--surface)] border border-[var(--border)] rounded-xl p-4">
                          <div className="flex items-center justify-between gap-2 mb-3">
                            <div className="text-sm font-semibold text-[var(--text-strong)] truncate">{c.campaign_name}</div>
                            <div className="text-sm font-bold font-mono text-[#FF6B00] flex-shrink-0">
                              ₹{Number(c.earned).toFixed(2)}
                            </div>
                          </div>
                          <div className="grid grid-cols-4 gap-2">
                            <div className="text-center">
                              <div className="text-base font-bold text-green-400">{c.approved}</div>
                              <div className="text-[10px] text-[var(--text-dim)]">approved</div>
                            </div>
                            <div className="text-center">
                              <div className="text-base font-bold text-red-400">{c.rejected}</div>
                              <div className="text-[10px] text-[var(--text-dim)]">rejected</div>
                            </div>
                            <div className="text-center">
                              <div className="text-base font-bold text-yellow-400">{c.pending}</div>
                              <div className="text-[10px] text-[var(--text-dim)]">pending</div>
                            </div>
                            <div className="text-center">
                              <div className="text-base font-bold text-blue-400">{Number(c.total_views).toLocaleString()}</div>
                              <div className="text-[10px] text-[var(--text-dim)]">views</div>
                            </div>
                          </div>
                          <div className="mt-3 pt-3 border-t border-[var(--border)] flex items-center justify-between gap-2">
                            <span className="text-[10px] text-[var(--text-dim)]">
                              {c.payment_type === "flat"
                                ? `Flat ₹${Number(c.flat_rate).toFixed(2)}/video`
                                : `CPM ₹${Number(c.cpm).toFixed(2)} / 1K views`}
                            </span>
                            {isCampaignPaid(c.campaign_name) ? (
                              <button
                                onClick={() => setTab("payments")}
                                className="flex-shrink-0 flex items-center gap-1 text-xs px-3 py-1.5 rounded-lg bg-green-400/10 text-green-400 border border-green-400/20 hover:bg-green-400/20 transition-colors font-medium"
                                title="Already in payments — tap to view"
                              >
                                <Check size={11} /> Added
                              </button>
                            ) : canPay ? (
                              <button
                                onClick={() => prefillPaymentFromCampaign(c)}
                                disabled={c.approved === 0}
                                className="flex-shrink-0 flex items-center gap-1 text-xs px-3 py-1.5 rounded-lg bg-[#FF6B00]/10 text-[#FF6B00] border border-[#FF6B00]/20 hover:bg-[#FF6B00]/20 transition-colors font-medium disabled:opacity-40 disabled:cursor-not-allowed"
                                title={c.approved === 0 ? "No approved clips to pay yet" : "Create a payment record for this campaign"}
                              >
                                <Plus size={11} /> Add to Payments
                              </button>
                            ) : null}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* ── SUBMISSIONS ── */}
              {tab === "submissions" && (
                <div className="space-y-2">
                  {data.submissions.length === 0 ? (
                    <div className="text-center py-16 text-[var(--text-dim)] text-sm">No submissions yet</div>
                  ) : (
                    data.submissions.map((s) => (
                      <SubmissionCard key={s.id} sub={s} onViewsUpdated={refresh} />
                    ))
                  )}
                </div>
              )}

              {/* ── PAYMENTS ── */}
              {tab === "payments" && (
                <div>
                  {/* Payout Method — how to actually send this clipper their money */}
                  <div className="rounded-xl border border-[var(--border)] p-3 mb-4" style={{ background: "var(--surface)" }}>
                    <div className="text-[10px] text-[var(--text-dim)] uppercase tracking-wider mb-2">Payout Method</div>
                    {data.user.upi_id || data.user.payout_qr ? (
                      <div className="flex items-center gap-3">
                        {data.user.payout_qr && (
                          <img src={data.user.payout_qr} alt="Payout QR" className="w-16 h-16 rounded-lg object-contain bg-white border border-[var(--border)] flex-shrink-0" />
                        )}
                        {data.user.upi_id && (
                          <div className="flex items-center gap-2 min-w-0">
                            <span className="text-sm font-mono text-[var(--text-strong)] truncate">{data.user.upi_id}</span>
                            <button onClick={() => copyAccountCode("upi", data.user.upi_id)}
                              className="flex items-center gap-1 text-[11px] px-2 py-1 rounded-lg border border-[var(--border-strong)] text-[var(--text-muted)] hover:text-[var(--text-strong)] hover:border-[var(--text-dim)] transition-colors flex-shrink-0">
                              {copiedId === "upi" ? <><CheckCircle size={11} className="text-green-400" /> Copied</> : <><Copy size={11} /> Copy</>}
                            </button>
                          </div>
                        )}
                      </div>
                    ) : (
                      <p className="text-xs text-[var(--text-dim)]">Not set yet — the clipper hasn't added a UPI ID or QR code.</p>
                    )}
                  </div>

                  {/* Summary totals */}
                  {data.payments.length > 0 && (
                    <div className="grid grid-cols-2 gap-3 mb-5">
                      <div className="bg-[var(--surface)] border border-[var(--border)] rounded-xl p-3">
                        <div className="text-[10px] text-[var(--text-dim)] uppercase tracking-wider mb-1">Pending</div>
                        <div className="text-xl font-bold font-mono text-yellow-400">
                          ₹{data.payments
                            .filter((p) => p.status === "pending")
                            .reduce((a, p) => a + parseFloat(p.earning), 0)
                            .toFixed(2)}
                        </div>
                      </div>
                      <div className="bg-[var(--surface)] border border-[var(--border)] rounded-xl p-3">
                        <div className="text-[10px] text-[var(--text-dim)] uppercase tracking-wider mb-1">Completed</div>
                        <div className="text-xl font-bold font-mono text-green-400">
                          ₹{data.payments
                            .filter((p) => p.status === "completed")
                            .reduce((a, p) => a + parseFloat(p.earning), 0)
                            .toFixed(2)}
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Submission Earnings — per campaign, with quick Pay button */}
                  {data.campaigns?.filter((c) => c.approved > 0).length > 0 && (
                    <SubmissionEarningsSection
                      campaigns={data.campaigns.filter((c) => c.approved > 0)}
                      onCreatePayment={prefillPaymentFromCampaign}
                      isPaid={isCampaignPaid}
                    />
                  )}

                  {!paymentForm && canPay && (
                    <button onClick={() => setPaymentForm({ ...emptyPayment })}
                      className="flex items-center gap-2 w-full py-3 rounded-xl border border-dashed border-[var(--border-strong)] text-[var(--text-dim)] hover:border-[#FF6B00]/40 hover:text-[#FF6B00] transition-colors text-sm mb-4 justify-center">
                      <Plus size={14} /> Add Payment Record Manually
                    </button>
                  )}

                  {paymentForm && (
                    <div className="bg-[var(--surface)] border border-[#FF6B00]/30 rounded-xl p-4 mb-4">
                      <div className="flex items-center justify-between mb-3">
                        <span className="text-sm font-semibold text-[var(--text-strong)]">
                          {paymentForm.id ? "Edit Record" : "New Payment Record"}
                        </span>
                        <button onClick={() => setPaymentForm(null)}
                          className="text-[var(--text-dim)] hover:text-[var(--text-strong)]">
                          <X size={14} />
                        </button>
                      </div>
                      <div className="grid grid-cols-2 gap-3">
                        <div className="col-span-2">
                          <label className="text-xs text-[var(--text-dim)] mb-1 block">Campaign Name</label>
                          <input name="campaign_name" value={paymentForm.campaign_name}
                            onChange={handlePaymentFormChange} placeholder="e.g. Summer Promo"
                            className="w-full" />
                        </div>
                        <div>
                          <label className="text-xs text-[var(--text-dim)] mb-1 block">Views</label>
                          <input name="views" type="number" value={paymentForm.views}
                            onChange={handlePaymentFormChange} placeholder="0" className="w-full" />
                        </div>
                        <div>
                          <label className="text-xs text-[var(--text-dim)] mb-1 block">CPM (₹)</label>
                          <input name="cpm" type="number" step="0.01" value={paymentForm.cpm}
                            onChange={handlePaymentFormChange} placeholder="0.00" className="w-full" />
                        </div>
                        <div>
                          <label className="text-xs text-[var(--text-dim)] mb-1 block">Earning (₹)</label>
                          <input name="earning" type="number" step="0.01" value={paymentForm.earning}
                            onChange={handlePaymentFormChange} placeholder="0.00" className="w-full" />
                        </div>
                        <div>
                          <label className="text-xs text-[var(--text-dim)] mb-1 block">Note (optional)</label>
                          <input name="note" value={paymentForm.note}
                            onChange={handlePaymentFormChange} placeholder="Any notes..."
                            className="w-full" />
                        </div>
                      </div>
                      <div className="flex gap-2 mt-3">
                        <button onClick={savePayment} disabled={saving} className="btn-primary text-sm">
                          {saving ? "Saving..." : paymentForm.id ? "Save Changes" : "Add Record"}
                        </button>
                        <button onClick={() => setPaymentForm(null)} className="btn-ghost text-sm">
                          Cancel
                        </button>
                      </div>
                    </div>
                  )}

                  {data.payments.length === 0 && !paymentForm ? (
                    <div className="text-center py-10 text-[var(--text-dim)] text-sm">No payment records yet</div>
                  ) : (
                    <div className="space-y-2">
                      {data.payments.map((r) => (
                        <div key={r.id}
                          className={`rounded-xl border p-3 ${
                            r.status === "completed"
                              ? "bg-green-400/5 border-green-400/20"
                              : "bg-[var(--surface)] border-[var(--border)]"
                          }`}>
                          <div className="flex items-start gap-3">
                            <div className="flex-1 min-w-0">
                              <div className="text-sm font-semibold text-[var(--text-strong)] truncate">{r.campaign_name}</div>
                              {r.note && <div className="text-xs text-[var(--text-dim)] mt-0.5">{r.note}</div>}
                              <div className="flex gap-3 mt-1.5 text-xs text-[var(--text-dim)]">
                                <span>{Number(r.views).toLocaleString()} views</span>
                                <span>CPM ₹{parseFloat(r.cpm).toFixed(2)}</span>
                              </div>
                            </div>
                            <div className="flex flex-col items-end gap-1.5 flex-shrink-0">
                              <div className="text-lg font-bold font-mono text-[#FF6B00]">
                                ₹{parseFloat(r.earning).toFixed(2)}
                              </div>
                              <button onClick={() => setConfirmRecord(r)}
                                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium transition-colors ${
                                  r.status === "completed"
                                    ? "bg-green-400/10 text-green-400 hover:bg-green-400/20"
                                    : "bg-yellow-400/10 text-yellow-400 hover:bg-yellow-400/20"
                                }`}>
                                {r.status === "completed" ? <Check size={10} /> : <Clock size={10} />}
                                {r.status === "completed" ? "Completed" : "Pending"}
                              </button>
                            </div>
                          </div>
                          <div className="flex gap-1 mt-2 pt-2 border-t border-[var(--border)]/50 justify-end">
                            <button onClick={() => setPaymentForm({ ...r })}
                              className="p-1.5 text-[var(--text-dim)] hover:text-[var(--text-strong)] hover:bg-[var(--border)] rounded-lg transition-colors">
                              <Pencil size={12} />
                            </button>
                            <button onClick={() => deletePayment(r.id)}
                              className="p-1.5 text-[var(--text-dim)] hover:text-red-400 hover:bg-red-400/10 rounded-lg transition-colors">
                              <Trash2 size={12} />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* ── ACCOUNTS ── */}
              {tab === "accounts" && (
                <div>
                  <div className="space-y-2 mb-3">
                    {accounts.length === 0 ? (
                      <div className="text-center py-8 text-[var(--text-dim)] text-sm">No Instagram accounts linked yet</div>
                    ) : (
                      accounts.map((acct) => (
                        <div key={acct.id} className="bg-[var(--surface)] border border-[var(--border)] rounded-xl overflow-hidden">
                          <div className="flex items-center gap-3 p-3">
                            <div className="w-8 h-8 rounded-full flex items-center justify-center bg-[#E1306C]/15 text-[#E1306C] flex-shrink-0 text-xs font-bold">IG</div>
                            <div className="flex-1 min-w-0">
                              <div className="text-sm font-semibold text-[var(--text-strong)] flex items-center gap-1.5">
                                @{acct.username}
                                {acct.verified ? (
                                  <span className="inline-flex items-center gap-0.5 text-[10px] px-1.5 py-0.5 rounded-full bg-green-400/10 text-green-400 border border-green-400/20"><ShieldCheck size={9} /> Verified</span>
                                ) : (
                                  <span className="inline-flex items-center gap-0.5 text-[10px] px-1.5 py-0.5 rounded-full bg-yellow-400/10 text-yellow-400 border border-yellow-400/20"><ShieldAlert size={9} /> Unverified</span>
                                )}
                              </div>
                              <div className="text-xs mt-0.5">
                                {!acct.has_token ? (
                                  <span className="text-[var(--text-dim)]">No token — manual views only</span>
                                ) : acct.token_expired ? (
                                  <span className="flex items-center gap-1 text-red-400">
                                    <AlertTriangle size={10} /> Token expired — reconnect
                                  </span>
                                ) : acct.token_expiring_soon ? (
                                  <span className="flex items-center gap-1 text-yellow-400">
                                    <Clock size={10} /> Token expires in {daysUntil(acct.token_expires_at)}d
                                  </span>
                                ) : (
                                  <span className="flex items-center gap-1 text-green-400">
                                    <CheckCircle size={10} /> Auto tracking on{acct.token_expires_at ? ` · ${daysUntil(acct.token_expires_at)}d left` : ""}
                                  </span>
                                )}
                              </div>
                            </div>
                            <div className="flex gap-1">
                              {acct.has_token && (
                                <button onClick={() => handleTestAccount(acct.id)} disabled={testingId === acct.id}
                                  title="Test this token" className="p-1.5 text-[var(--text-dim)] hover:text-[#FF6B00] hover:bg-[#FF6B00]/10 rounded-lg transition-colors disabled:opacity-50">
                                  <Activity size={12} className={testingId === acct.id ? "animate-pulse" : ""} />
                                </button>
                              )}
                              <button onClick={() => editAccountId === acct.id ? setEditAccountId(null) : (setEditAccountId(acct.id), setEditTokenForm({ access_token: "", ig_user_id: acct.ig_user_id || "" }))}
                                className="p-1.5 text-[var(--text-dim)] hover:text-[var(--text-strong)] hover:bg-[var(--border)] rounded-lg transition-colors">
                                <Pencil size={12} />
                              </button>
                              <button onClick={() => handleDeleteAccount(acct.id, acct.username)}
                                className="p-1.5 text-[var(--text-dim)] hover:text-red-400 hover:bg-red-400/10 rounded-lg transition-colors">
                                <Trash2 size={12} />
                              </button>
                            </div>
                          </div>

                          {/* Token test result */}
                          {accountTests[acct.id] && (
                            <div className={`px-3 pb-2.5 -mt-1 text-xs flex items-center gap-1.5 ${accountTests[acct.id].ok ? "text-green-400" : "text-red-400"}`}>
                              {accountTests[acct.id].ok
                                ? <><CheckCircle size={11} /> Working — @{accountTests[acct.id].username} · {accountTests[acct.id].media_count} media</>
                                : <><X size={11} /> {accountTests[acct.id].error}</>}
                            </div>
                          )}

                          {/* Ownership verification (bio code) */}
                          {!acct.verified && (
                            <div className="border-t border-[var(--border)] p-3 bg-[var(--bg)] space-y-2">
                              <div className="text-[11px] text-[var(--text-muted)] leading-relaxed">
                                Have the clipper paste this code into <span className="text-[var(--text-strong)]">@{acct.username}</span>'s Instagram bio, then Verify:
                              </div>
                              <div className="flex items-center gap-2">
                                <code className="flex-1 text-xs font-mono text-[#FF6B00] bg-[var(--surface)] border border-[var(--border-strong)] rounded-lg px-2.5 py-1.5 select-all">{acct.verify_code || "—"}</code>
                                <button onClick={() => copyAccountCode(acct.id, acct.verify_code)}
                                  className="flex items-center gap-1 text-[11px] px-2 py-1.5 rounded-lg border border-[var(--border-strong)] text-[var(--text-muted)] hover:text-[var(--text-strong)] hover:border-[var(--text-dim)] transition-colors">
                                  {copiedId === acct.id ? <><CheckCircle size={11} className="text-green-400" /> Copied</> : <><Copy size={11} /> Copy</>}
                                </button>
                                <button onClick={() => handleVerifyAccount(acct.id)} disabled={verifyingId === acct.id}
                                  className="flex items-center gap-1 text-[11px] px-2.5 py-1.5 rounded-lg bg-[#FF6B00]/10 text-[#FF6B00] border border-[#FF6B00]/20 hover:bg-[#FF6B00]/20 transition-colors disabled:opacity-50">
                                  <ShieldCheck size={11} /> {verifyingId === acct.id ? "..." : "Verify"}
                                </button>
                              </div>
                              {accountVerifies[acct.id] && (
                                <div className={`text-[11px] flex items-start gap-1.5 ${accountVerifies[acct.id].ok ? "text-green-400" : "text-red-400"}`}>
                                  {accountVerifies[acct.id].ok ? <CheckCircle size={11} className="mt-0.5 flex-shrink-0" /> : <X size={11} className="mt-0.5 flex-shrink-0" />}
                                  <span>{accountVerifies[acct.id].ok ? "Verified!" : accountVerifies[acct.id].error}</span>
                                </div>
                              )}
                            </div>
                          )}

                          {editAccountId === acct.id && (
                            <div className="border-t border-[var(--border)] p-3 bg-[var(--bg)] space-y-2">
                              <div>
                                <label className="text-xs text-[var(--text-dim)] mb-1 block">Page Access Token <span className="text-[var(--border-strong)]">(blank = keep existing)</span></label>
                                <input type="password" value={editTokenForm.access_token}
                                  onChange={(e) => setEditTokenForm({ ...editTokenForm, access_token: e.target.value })}
                                  placeholder="EAAxxxxxxx..." className="w-full" />
                              </div>
                              <div>
                                <label className="text-xs text-[var(--text-dim)] mb-1 block">IG Business Account ID</label>
                                <input value={editTokenForm.ig_user_id}
                                  onChange={(e) => setEditTokenForm({ ...editTokenForm, ig_user_id: e.target.value })}
                                  placeholder="17841400000000000" className="w-full" />
                              </div>
                              <div className="flex gap-2 items-center">
                                <button onClick={() => handleUpdateToken(acct.id)} disabled={accountSaving}
                                  className="btn-primary text-xs py-1.5">{accountSaving ? "Saving..." : "Save Token"}</button>
                                <button onClick={() => setEditAccountId(null)} className="btn-ghost text-xs py-1.5">Cancel</button>
                                <a href="https://developers.facebook.com/tools/explorer/" target="_blank" rel="noreferrer"
                                  className="ml-auto flex items-center gap-1 text-xs text-[var(--text-dim)] hover:text-[#FF6B00] transition-colors">
                                  <ExternalLink size={10} /> Graph API Explorer
                                </a>
                              </div>
                            </div>
                          )}
                        </div>
                      ))
                    )}
                  </div>

                  {/* Add account form */}
                  {!accountForm ? (
                    <button onClick={() => setAccountForm({ ...emptyAccount })}
                      className="flex items-center gap-2 w-full py-3 rounded-xl border border-dashed border-[var(--border-strong)] text-[var(--text-dim)] hover:border-[#FF6B00]/40 hover:text-[#FF6B00] transition-colors text-sm justify-center">
                      <Plus size={13} /> Add Instagram Account
                    </button>
                  ) : (
                    <div className="bg-[var(--surface)] border border-[#FF6B00]/30 rounded-xl p-4 space-y-3">
                      <div className="flex items-center justify-between">
                        <span className="text-sm font-semibold text-[var(--text-strong)]">Add Account</span>
                        <button onClick={() => setAccountForm(null)} className="text-[var(--text-dim)] hover:text-[var(--text-strong)]"><X size={13} /></button>
                      </div>
                      <div>
                        <label className="text-xs text-[var(--text-dim)] mb-1 block">Instagram Username *</label>
                        <input value={accountForm.username}
                          onChange={(e) => setAccountForm({ ...accountForm, username: e.target.value })}
                          placeholder="@pagename" className="w-full" />
                      </div>
                      <div>
                        <label className="text-xs text-[var(--text-dim)] mb-1 block">Page Access Token <span className="text-[var(--border-strong)]">(optional)</span></label>
                        <input type="password" value={accountForm.access_token}
                          onChange={(e) => setAccountForm({ ...accountForm, access_token: e.target.value })}
                          placeholder="EAAxxxxxxx..." className="w-full" />
                      </div>
                      {accountForm.access_token && (
                        <div>
                          <label className="text-xs text-[var(--text-dim)] mb-1 block">IG Business Account ID</label>
                          <input value={accountForm.ig_user_id}
                            onChange={(e) => setAccountForm({ ...accountForm, ig_user_id: e.target.value })}
                            placeholder="17841400000000000" className="w-full" />
                        </div>
                      )}
                      <div className="flex gap-2">
                        <button onClick={handleAddAccount} disabled={accountSaving} className="btn-primary text-sm">
                          {accountSaving ? "Adding..." : "Add Account"}
                        </button>
                        <button onClick={() => setAccountForm(null)} className="btn-ghost text-sm">Cancel</button>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* ── ACCESS (admin only) ── */}
              {tab === "access" && viewerIsAdmin && (
                <div className="space-y-4 max-w-md">
                  <div>
                    <label className="block text-xs text-[var(--text-muted)] mb-1">Role</label>
                    <select value={roleVal} onChange={(e) => saveRole(e.target.value)} disabled={accessSaving}
                      className="w-full bg-[var(--bg)] border border-[var(--border-strong)] rounded-lg px-3 py-2 text-sm text-[var(--text-strong)]">
                      <option value="clipper">Clipper</option>
                      <option value="moderator">Moderator</option>
                      <option value="admin">Admin</option>
                    </select>
                    <p className="text-[11px] text-[var(--text-dim)] mt-1.5 leading-relaxed">
                      Admins have full access. Moderators get only the permissions you tick below. Clippers use the normal app.
                    </p>
                  </div>

                  {roleVal === "moderator" && (
                    <div>
                      <div className="text-xs text-[var(--text-muted)] mb-2">Permissions</div>
                      <div className="space-y-2">
                        {PERM_LIST.map((p) => (
                          <label key={p.key}
                            className="flex items-center gap-2.5 p-2.5 rounded-lg bg-[var(--surface)] border border-[var(--border)] cursor-pointer hover:border-[var(--border-strong)] transition-colors">
                            <input type="checkbox" checked={!!permsVal[p.key]} onChange={() => togglePerm(p.key)} disabled={accessSaving}
                              className="w-4 h-4 accent-[#FF6B00]" />
                            <span className="text-sm text-[var(--text)]">{p.label}</span>
                          </label>
                        ))}
                      </div>
                      <p className="text-[11px] text-[var(--text-dim)] mt-2">Changes apply immediately. Backups stay admin-only.</p>
                    </div>
                  )}

                  {roleVal === "admin" && (
                    <div className="text-xs text-yellow-400/90 bg-yellow-400/10 border border-yellow-400/20 rounded-lg p-3">
                      Admins have unrestricted access to everything, including backups and assigning roles.
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </div>
      </div>

      {/* Status-toggle confirmation modal */}
      {confirmRecord && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center px-4"
          style={{ background: "rgba(0,0,0,0.7)" }}>
          <div className="w-full max-w-sm rounded-2xl border border-[var(--border-strong)] p-6"
            style={{ background: "var(--surface)" }}>
            <div className="flex items-center gap-3 mb-4">
              <div className="w-10 h-10 rounded-full bg-yellow-400/10 border border-yellow-400/20 flex items-center justify-center flex-shrink-0">
                <AlertTriangle size={18} className="text-yellow-400" />
              </div>
              <div>
                <div className="text-sm font-semibold text-[var(--text-strong)]">
                  Mark as {confirmRecord.status === "completed" ? "Pending" : "Completed"}?
                </div>
                <div className="text-xs text-[var(--text-muted)] mt-0.5">This will update the payment status</div>
              </div>
            </div>
            <div className="bg-[var(--bg)] rounded-xl p-3 mb-5 border border-[var(--border)]">
              <div className="text-sm font-medium text-[var(--text-strong)] mb-0.5">{confirmRecord.campaign_name}</div>
              <div className="text-xs text-[var(--text-muted)]">₹{parseFloat(confirmRecord.earning).toFixed(2)}</div>
              <div className="mt-2 flex items-center gap-2">
                <span className={`text-xs font-medium ${confirmRecord.status === "completed" ? "text-green-400" : "text-yellow-400"}`}>
                  {confirmRecord.status === "completed" ? "Completed" : "Pending"}
                </span>
                <span className="text-[var(--text-dim)] text-xs">→</span>
                <span className={`text-xs font-medium ${confirmRecord.status === "completed" ? "text-yellow-400" : "text-green-400"}`}>
                  {confirmRecord.status === "completed" ? "Pending" : "Completed"}
                </span>
              </div>
            </div>
            <div className="flex gap-2">
              <button onClick={confirmToggle}
                className={`flex-1 py-2.5 rounded-xl text-sm font-semibold transition-colors ${
                  confirmRecord.status !== "completed"
                    ? "bg-green-500 hover:bg-green-400 text-white"
                    : "bg-yellow-500/20 hover:bg-yellow-500/30 text-yellow-400 border border-yellow-500/30"
                }`}>
                Yes, mark as {confirmRecord.status === "completed" ? "Pending" : "Completed"}
              </button>
              <button onClick={() => setConfirmRecord(null)}
                className="flex-1 py-2.5 rounded-xl text-sm font-semibold text-[var(--text-muted)] hover:text-[var(--text-strong)] bg-[var(--border)] hover:bg-[var(--border-strong)] transition-colors">
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

function SubmissionEarningsSection({ campaigns, onCreatePayment, isPaid }) {
  const [open, setOpen] = useState(true);
  const totalEarned = campaigns.reduce((a, c) => a + Number(c.earned), 0);

  return (
    <div className="mb-5 bg-[var(--bg)] border border-[var(--border)] rounded-xl overflow-hidden">
      <button
        onClick={() => setOpen((v) => !v)}
        className="w-full flex items-center justify-between px-4 py-3 hover:bg-[var(--surface)] transition-colors"
      >
        <div className="flex items-center gap-2">
          <span className="text-xs font-bold text-[var(--text-strong)] uppercase tracking-wider">Submission Earnings</span>
          <span className="text-[10px] text-[var(--text-dim)]">from approved clips</span>
        </div>
        <div className="flex items-center gap-3">
          {totalEarned > 0 && (
            <span className="text-sm font-mono font-bold text-[#FF6B00]">₹{totalEarned.toFixed(2)}</span>
          )}
          {open ? <ChevronUp size={14} className="text-[var(--text-dim)]" /> : <ChevronDown size={14} className="text-[var(--text-dim)]" />}
        </div>
      </button>

      {open && (
        <div className="border-t border-[var(--border)]">
          {campaigns.map((c) => {
            const minViews = Number(c.min_views || 0);
            const totalViews = Number(c.total_views || 0);
            const earned = Number(c.earned || 0);
            const eligible = minViews === 0 || totalViews >= minViews * c.approved;
            return (
              <div key={c.campaign_id}
                className="flex items-center gap-3 px-4 py-3 border-b border-[var(--border)] last:border-b-0">
                <div className="flex-1 min-w-0">
                  <div className="text-sm font-medium text-[var(--text-strong)] truncate">{c.campaign_name}</div>
                  <div className="text-xs text-[var(--text-dim)] mt-0.5 flex items-center gap-2 flex-wrap">
                    <span className="text-green-400">{c.approved} approved</span>
                    <span>·</span>
                    <span>{totalViews.toLocaleString()} views</span>
                    {!eligible && minViews > 0 && (
                      <span className="flex items-center gap-0.5 text-[#e3b341]">
                        <AlertTriangle size={9} /> min views not met
                      </span>
                    )}
                  </div>
                </div>
                <div className="text-right flex-shrink-0">
                  <div className={`text-sm font-mono font-bold ${earned > 0 ? "text-[#FF6B00]" : "text-[var(--text-dim)]"}`}>
                    ₹{earned.toFixed(2)}
                  </div>
                  {earned === 0 && totalViews === 0 && (
                    <div className="text-[10px] text-[var(--border-strong)]">set views first</div>
                  )}
                </div>
                {isPaid?.(c.campaign_name) ? (
                  <span
                    className="flex-shrink-0 flex items-center gap-1 text-xs px-2.5 py-1.5 rounded-lg bg-green-400/10 text-green-400 border border-green-400/20 font-medium"
                    title="Already added to payments"
                  >
                    <Check size={11} /> Added
                  </span>
                ) : (
                  <button
                    onClick={() => onCreatePayment(c)}
                    className="flex-shrink-0 flex items-center gap-1 text-xs px-2.5 py-1.5 rounded-lg bg-[#FF6B00]/10 text-[#FF6B00] border border-[#FF6B00]/20 hover:bg-[#FF6B00]/20 transition-colors font-medium"
                  >
                    <Plus size={11} /> Pay
                  </button>
                )}
              </div>
            );
          })}
          <div className="px-4 py-2.5 text-[10px] text-[var(--border-strong)]">
            Click "+ Pay" to create a payment record pre-filled with these values. You can edit the amount before saving.
          </div>
        </div>
      )}
    </div>
  );
}

function SubmissionCard({ sub, onViewsUpdated }) {
  const [editing, setEditing] = useState(false);
  const [viewVal, setViewVal] = useState(String(sub.views));
  const [saving, setSaving] = useState(false);
  const inputRef = useRef(null);

  const statusIcon = {
    pending: <Clock size={13} className="text-yellow-400" />,
    approved: <CheckCircle size={13} className="text-green-400" />,
    rejected: <XCircle size={13} className="text-red-400" />,
  };

  const startEdit = () => {
    setViewVal(String(sub.views));
    setEditing(true);
    setTimeout(() => inputRef.current?.select(), 0);
  };

  const saveViews = async () => {
    const v = parseInt(viewVal);
    if (isNaN(v) || v < 0 || v === sub.views) { setEditing(false); return; }
    setSaving(true);
    try {
      await api.patch(`/submissions/${sub.id}/views`, { views: v });
      sub.views = v;
      onViewsUpdated();
    } catch {}
    setSaving(false);
    setEditing(false);
  };

  return (
    <div className="bg-[var(--surface)] border border-[var(--border)] rounded-xl p-3 flex items-center gap-3">
      <div className="flex-shrink-0">{statusIcon[sub.status]}</div>
      <div className="flex-1 min-w-0">
        <div className="text-sm font-medium text-[var(--text-strong)] truncate flex items-center gap-1.5">
          {sub.clipper_seq && <span className="font-mono text-[var(--text-dim)] flex-shrink-0">#{sub.clipper_seq}</span>}
          <span className="truncate">{sub.title || "Untitled Video"}</span>
        </div>
        <div className="text-xs text-[var(--text-dim)] flex items-center gap-1.5 flex-wrap">
          <span>{sub.campaign_name}</span>
          {sub.ig_account && <span className="text-[#E1306C]/70 font-mono">@{sub.ig_account}</span>}
          {sub.submitted_at && (
            <>
              <span>·</span>
              <span className="inline-flex items-center gap-1"><Clock size={9} /> {formatDateTime(sub.submitted_at)}</span>
            </>
          )}
        </div>
      </div>

      {/* Click-to-edit views */}
      <div className="text-right flex-shrink-0">
        {editing ? (
          <input
            ref={inputRef}
            type="number"
            value={viewVal}
            onChange={(e) => setViewVal(e.target.value)}
            onBlur={saveViews}
            onKeyDown={(e) => {
              if (e.key === "Enter") saveViews();
              if (e.key === "Escape") setEditing(false);
            }}
            className="w-20 text-right text-xs font-mono bg-[var(--bg)] border border-[#FF6B00]/50 rounded px-2 py-1 text-[var(--text-strong)] outline-none"
            disabled={saving}
          />
        ) : (
          <button onClick={startEdit}
            className="group/v flex items-center gap-1 text-xs font-mono text-[var(--text-strong)] hover:text-[#FF6B00] transition-colors">
            <Eye size={11} className="text-[var(--text-dim)]" />
            {Number(sub.views).toLocaleString()}
            <Pencil size={9} className="text-[var(--text-dim)] opacity-0 group-hover/v:opacity-100 transition-opacity" />
          </button>
        )}
        <div className="text-[10px] text-[var(--text-dim)]">₹{parseFloat(sub.earnings || 0).toFixed(2)}</div>
      </div>

      <span className={`text-[10px] px-2 py-0.5 rounded-full font-medium flex-shrink-0 ${
        sub.status === "approved" ? "badge-approved" :
        sub.status === "rejected" ? "badge-rejected" : "badge-pending"
      }`}>
        {sub.status}
      </span>
    </div>
  );
}
