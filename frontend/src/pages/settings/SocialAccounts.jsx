import { useEffect, useState } from "react";
import { Plus, Trash2, Pencil, CheckCircle, X, ExternalLink, Instagram, Activity, ShieldCheck, ShieldAlert, Copy, AlertTriangle, Clock } from "lucide-react";
import api from "../../utils/api";

const IG_ICON = (
  <svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor">
    <path d="M12 2.163c3.204 0 3.584.012 4.85.07 3.252.148 4.771 1.691 4.919 4.919.058 1.265.069 1.645.069 4.849 0 3.205-.012 3.584-.069 4.849-.149 3.225-1.664 4.771-4.919 4.919-1.266.058-1.644.07-4.85.07-3.204 0-3.584-.012-4.849-.07-3.26-.149-4.771-1.699-4.919-4.92-.058-1.265-.07-1.644-.07-4.849 0-3.204.013-3.583.07-4.849.149-3.227 1.664-4.771 4.919-4.919 1.266-.057 1.645-.069 4.849-.069zM12 0C8.741 0 8.333.014 7.053.072 2.695.272.273 2.69.073 7.052.014 8.333 0 8.741 0 12c0 3.259.014 3.668.072 4.948.2 4.358 2.618 6.78 6.98 6.98C8.333 23.986 8.741 24 12 24c3.259 0 3.668-.014 4.948-.072 4.354-.2 6.782-2.618 6.979-6.98.059-1.28.073-1.689.073-4.948 0-3.259-.014-3.667-.072-4.947-.196-4.354-2.617-6.78-6.979-6.98C15.668.014 15.259 0 12 0zm0 5.838a6.162 6.162 0 1 0 0 12.324 6.162 6.162 0 0 0 0-12.324zM12 16a4 4 0 1 1 0-8 4 4 0 0 1 0 8zm6.406-11.845a1.44 1.44 0 1 0 0 2.881 1.44 1.44 0 0 0 0-2.881z"/>
  </svg>
);

const emptyForm = { platform: "instagram", username: "", access_token: "", ig_user_id: "" };

export default function SocialAccounts() {
  const [accounts, setAccounts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [showAdd, setShowAdd] = useState(false);
  const [form, setForm] = useState(emptyForm);
  const [saving, setSaving] = useState(false);
  const [editId, setEditId] = useState(null);
  const [editForm, setEditForm] = useState({ access_token: "", ig_user_id: "" });
  const [error, setError] = useState("");
  const [testing, setTesting] = useState(null);
  const [testResults, setTestResults] = useState({});
  const [verifying, setVerifying] = useState(null);
  const [verifyResults, setVerifyResults] = useState({});
  const [copied, setCopied] = useState(null);

  const verifyAccount = async (id) => {
    setVerifying(id);
    setVerifyResults((p) => ({ ...p, [id]: null }));
    try {
      const res = await api.post(`/social-accounts/${id}/verify`);
      setVerifyResults((p) => ({ ...p, [id]: res.data }));
      if (res.data.ok) fetchAccounts();
    } catch (err) {
      setVerifyResults((p) => ({ ...p, [id]: { ok: false, error: err.response?.data?.error || "Verification failed" } }));
    } finally {
      setVerifying(null);
    }
  };

  const copyCode = (id, code) => {
    navigator.clipboard?.writeText(code);
    setCopied(id);
    setTimeout(() => setCopied(null), 1500);
  };

  const testAccount = async (id) => {
    setTesting(id);
    try {
      const res = await api.post(`/social-accounts/${id}/test`);
      setTestResults((p) => ({ ...p, [id]: res.data }));
    } catch (err) {
      setTestResults((p) => ({ ...p, [id]: { ok: false, error: err.response?.data?.error || "Test failed" } }));
    } finally {
      setTesting(null);
    }
  };

  const fetchAccounts = () => {
    api.get("/social-accounts").then((res) => setAccounts(res.data)).finally(() => setLoading(false));
  };

  useEffect(() => { fetchAccounts(); }, []);

  const handleAdd = async () => {
    if (!form.username) return setError("Username is required");
    setError("");
    setSaving(true);
    try {
      await api.post("/social-accounts", form);
      setForm(emptyForm);
      setShowAdd(false);
      fetchAccounts();
    } catch (err) {
      setError(err.response?.data?.error || "Failed to add account");
    } finally {
      setSaving(false);
    }
  };

  const handleUpdateToken = async (id) => {
    setSaving(true);
    try {
      await api.patch(`/social-accounts/${id}`, editForm);
      setEditId(null);
      fetchAccounts();
    } catch (err) {
      setError(err.response?.data?.error || "Failed to update");
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id, username) => {
    if (!confirm(`Remove @${username}?`)) return;
    await api.delete(`/social-accounts/${id}`);
    fetchAccounts();
  };

  const openEdit = (acct) => {
    setEditId(acct.id);
    setEditForm({ access_token: "", ig_user_id: acct.ig_user_id || "" });
  };

  const daysUntil = (iso) => {
    if (!iso) return null;
    return Math.max(0, Math.round((new Date(iso).getTime() - Date.now()) / 86400000));
  };

  return (
    <div>
      <p className="text-sm text-[var(--text-muted)] mb-6">
        Link your Instagram pages here. Adding a Page Access Token enables automatic view tracking.
      </p>

      {error && (
        <div className="mb-4 px-4 py-3 rounded-xl text-sm bg-red-400/10 border border-red-400/20 text-red-400">
          {error}
        </div>
      )}

      {/* Account list */}
      <div className="space-y-2 mb-4">
        {loading ? (
          <div className="text-sm text-[var(--text-dim)] animate-pulse">Loading...</div>
        ) : accounts.length === 0 ? (
          <div className="card text-center py-8 text-[var(--text-dim)] text-sm">
            No accounts linked yet — add your Instagram page below.
          </div>
        ) : (
          accounts.map((acct) => (
            <div key={acct.id} className="bg-[var(--surface)] border border-[var(--border)] rounded-2xl overflow-hidden">
              <div className="flex items-center gap-3 p-4">
                <div className="w-10 h-10 rounded-xl flex items-center justify-center flex-shrink-0 bg-[#E1306C]/15 text-[#E1306C]">
                  {IG_ICON}
                </div>
                <div className="flex-1 min-w-0">
                  <div className="text-sm font-semibold text-[var(--text-strong)]">@{acct.username}</div>
                  <div className="text-xs text-[var(--text-dim)] mt-0.5">Instagram</div>
                </div>
                {acct.verified ? (
                  <span className="inline-flex items-center gap-1 text-xs font-medium px-2.5 py-1 rounded-full bg-green-400/10 text-green-400 border border-green-400/20 flex-shrink-0"><ShieldCheck size={11} /> Verified</span>
                ) : (
                  <span className="inline-flex items-center gap-1 text-xs font-medium px-2.5 py-1 rounded-full bg-yellow-400/10 text-yellow-400 border border-yellow-400/20 flex-shrink-0"><ShieldAlert size={11} /> Unverified</span>
                )}
                <div className="flex items-center gap-1 flex-shrink-0">
                  {acct.has_token && (
                    <button onClick={() => testAccount(acct.id)} disabled={testing === acct.id}
                      title="Test this token" className="p-2 text-[var(--text-dim)] hover:text-[#FF6B00] hover:bg-[#FF6B00]/10 rounded-lg transition-colors disabled:opacity-50">
                      <Activity size={13} className={testing === acct.id ? "animate-pulse" : ""} />
                    </button>
                  )}
                  <button onClick={() => editId === acct.id ? setEditId(null) : openEdit(acct)}
                    className="p-2 text-[var(--text-dim)] hover:text-[var(--text-strong)] hover:bg-[var(--border)] rounded-lg transition-colors">
                    <Pencil size={13} />
                  </button>
                  <button onClick={() => handleDelete(acct.id, acct.username)}
                    className="p-2 text-[var(--text-dim)] hover:text-red-400 hover:bg-red-400/10 rounded-lg transition-colors">
                    <Trash2 size={13} />
                  </button>
                </div>
              </div>

              {/* Tracking status — its own row, like the reference card's stats footer */}
              <div className="mx-4 mb-4 px-3 py-2.5 rounded-xl bg-[var(--bg)] border border-[var(--border)] text-xs">
                {!acct.has_token ? (
                  <span className="text-[var(--text-dim)]">No token — views tracked manually only</span>
                ) : acct.token_expired ? (
                  <span className="flex items-center gap-1.5 text-red-400">
                    <AlertTriangle size={11} /> Token expired — reconnect to resume tracking
                  </span>
                ) : acct.token_expiring_soon ? (
                  <span className="flex items-center gap-1.5 text-yellow-400">
                    <Clock size={11} /> Token expires in {daysUntil(acct.token_expires_at)}d — regenerate soon
                  </span>
                ) : (
                  <span className="flex items-center gap-1.5 text-green-400">
                    <CheckCircle size={11} /> Auto view tracking on{acct.token_expires_at ? ` · expires in ${daysUntil(acct.token_expires_at)}d` : ""}
                  </span>
                )}
              </div>

              {/* Token test result */}
              {testResults[acct.id] && (
                <div className={`px-4 pb-3 -mt-1 text-xs flex items-center gap-1.5 ${testResults[acct.id].ok ? "text-green-400" : "text-red-400"}`}>
                  {testResults[acct.id].ok
                    ? <><CheckCircle size={11} /> Working — @{testResults[acct.id].username} · {testResults[acct.id].media_count} media</>
                    : <><X size={11} /> {testResults[acct.id].error}</>}
                </div>
              )}

              {/* Ownership verification — required before you can submit from this account */}
              {!acct.verified && (
                <div className="border-t border-[var(--border)] p-4 bg-[var(--bg)] space-y-2.5">
                  <div className="text-xs text-[var(--text-muted)] leading-relaxed">
                    To prove you own <span className="text-[var(--text-strong)] font-medium">@{acct.username}</span>, add this code anywhere in the account's Instagram <span className="text-[var(--text-strong)]">bio</span>, then tap Verify:
                  </div>
                  <div className="flex items-center gap-2">
                    <code className="flex-1 text-sm font-mono text-[#FF6B00] bg-[var(--surface)] border border-[var(--border-strong)] rounded-lg px-3 py-2 select-all">{acct.verify_code || "—"}</code>
                    <button onClick={() => copyCode(acct.id, acct.verify_code)}
                      className="flex items-center gap-1 text-xs px-2.5 py-2 rounded-lg border border-[var(--border-strong)] text-[var(--text-muted)] hover:text-[var(--text-strong)] hover:border-[var(--text-dim)] transition-colors">
                      {copied === acct.id ? <><CheckCircle size={12} className="text-green-400" /> Copied</> : <><Copy size={12} /> Copy</>}
                    </button>
                  </div>
                  <div className="flex items-center gap-2">
                    <button onClick={() => verifyAccount(acct.id)} disabled={verifying === acct.id}
                      className="btn-primary text-sm py-1.5 flex items-center gap-1.5 disabled:opacity-50">
                      <ShieldCheck size={13} /> {verifying === acct.id ? "Checking bio..." : "Verify"}
                    </button>
                    <span className="text-[10px] text-[var(--text-dim)]">You can remove the code after it verifies.</span>
                  </div>
                  {verifyResults[acct.id] && (
                    <div className={`text-xs flex items-start gap-1.5 ${verifyResults[acct.id].ok ? "text-green-400" : "text-red-400"}`}>
                      {verifyResults[acct.id].ok ? <CheckCircle size={12} className="mt-0.5 flex-shrink-0" /> : <X size={12} className="mt-0.5 flex-shrink-0" />}
                      <span>{verifyResults[acct.id].ok ? "Verified! You can submit from this account now." : verifyResults[acct.id].error}</span>
                    </div>
                  )}
                </div>
              )}

              {/* Inline token editor */}
              {editId === acct.id && (
                <div className="border-t border-[var(--border)] p-4 bg-[var(--bg)] space-y-3">
                  <div>
                    <label className="text-xs text-[var(--text-dim)] mb-1 block">
                      Page Access Token
                      <span className="ml-1 text-[var(--border-strong)]">(leave blank to keep existing)</span>
                    </label>
                    <input type="password" value={editForm.access_token}
                      onChange={(e) => setEditForm({ ...editForm, access_token: e.target.value })}
                      placeholder="EAAxxxxxxx..." className="w-full" />
                  </div>
                  <div>
                    <label className="text-xs text-[var(--text-dim)] mb-1 block">
                      Instagram Business Account ID
                      <span className="ml-1 text-[var(--border-strong)]">(numeric ID from Graph API)</span>
                    </label>
                    <input value={editForm.ig_user_id}
                      onChange={(e) => setEditForm({ ...editForm, ig_user_id: e.target.value })}
                      placeholder="17841400000000000" className="w-full" />
                  </div>
                  <div className="flex gap-2 items-center">
                    <button onClick={() => handleUpdateToken(acct.id)} disabled={saving}
                      className="btn-primary text-sm">{saving ? "Saving..." : "Save Token"}</button>
                    <button onClick={() => setEditId(null)} className="btn-ghost text-sm">Cancel</button>
                    <a href="https://developers.facebook.com/tools/explorer/" target="_blank" rel="noreferrer"
                      className="ml-auto flex items-center gap-1 text-xs text-[var(--text-dim)] hover:text-[#FF6B00] transition-colors">
                      <ExternalLink size={11} /> Graph API Explorer
                    </a>
                  </div>
                </div>
              )}
            </div>
          ))
        )}
      </div>

      {/* Add account button / form */}
      {!showAdd ? (
        <button onClick={() => { setShowAdd(true); setError(""); }}
          className="flex items-center gap-2 w-full py-3 rounded-xl border border-dashed border-[var(--border-strong)] text-[var(--text-dim)] hover:border-[#FF6B00]/40 hover:text-[#FF6B00] transition-colors text-sm justify-center">
          <Plus size={14} /> Add Instagram Account
        </button>
      ) : (
        <div className="bg-[var(--surface)] border border-[#FF6B00]/30 rounded-xl p-4 space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-sm font-semibold text-[var(--text-strong)]">Add Instagram Account</span>
            <button onClick={() => { setShowAdd(false); setForm(emptyForm); setError(""); }}
              className="text-[var(--text-dim)] hover:text-[var(--text-strong)]"><X size={14} /></button>
          </div>

          <div>
            <label className="text-xs text-[var(--text-dim)] mb-1 block">Instagram Username *</label>
            <input value={form.username} onChange={(e) => setForm({ ...form, username: e.target.value })}
              placeholder="@yourpagename" className="w-full" />
          </div>

          <div>
            <label className="text-xs text-[var(--text-dim)] mb-1 block">
              Page Access Token <span className="text-[var(--border-strong)]">(optional — enables auto view tracking)</span>
            </label>
            <input type="password" value={form.access_token}
              onChange={(e) => setForm({ ...form, access_token: e.target.value })}
              placeholder="EAAxxxxxxx..." className="w-full" />
          </div>

          {form.access_token && (
            <div>
              <label className="text-xs text-[var(--text-dim)] mb-1 block">
                Instagram Business Account ID <span className="text-[var(--border-strong)]">(required with token)</span>
              </label>
              <input value={form.ig_user_id}
                onChange={(e) => setForm({ ...form, ig_user_id: e.target.value })}
                placeholder="17841400000000000" className="w-full" />
            </div>
          )}

          <div className="flex gap-2 items-center pt-1">
            <button onClick={handleAdd} disabled={saving} className="btn-primary text-sm">
              {saving ? "Adding..." : "Add Account"}
            </button>
            <button onClick={() => { setShowAdd(false); setForm(emptyForm); setError(""); }}
              className="btn-ghost text-sm">Cancel</button>
            <a href="https://developers.facebook.com/tools/explorer/" target="_blank" rel="noreferrer"
              className="ml-auto flex items-center gap-1 text-xs text-[var(--text-dim)] hover:text-[#FF6B00] transition-colors">
              <ExternalLink size={11} /> How to get token
            </a>
          </div>
        </div>
      )}

      {/* Info box — Graph API setup. Fixed dark navy background in both
          themes, so the text is fixed light/gray too — var(--text-*) here
          flipped to near-black in light mode and disappeared against it,
          same bug as the Campaign Resources cards. */}
      <div className="mt-6 rounded-xl p-4 border border-blue-900/40 bg-[#0d1b2a]">
        <div className="text-blue-400 text-xs font-semibold mb-2">Enable automatic view tracking (Meta Graph API)</div>
        <ol className="space-y-1 text-xs text-gray-300 list-decimal list-inside">
          <li>The Instagram account must be a <span className="text-white">Professional</span> (Business/Creator) account you control, linked to a Facebook Page.</li>
          <li>Create a Meta app at developers.facebook.com and add the <span className="text-white">Instagram Graph API</span> product.</li>
          <li>Copy the account's <span className="text-white">Instagram Business Account ID</span> (a numeric ID).</li>
          <li>In the Graph API Explorer, generate a <span className="text-white">User token</span> with these permissions:
            <span className="text-gray-300"> instagram_basic, instagram_manage_insights, pages_show_list, pages_read_engagement, business_management</span>.</li>
          <li>Paste the token + ID above and Save — we automatically upgrade it to a ~60-day long-lived token and warn you before it expires.</li>
        </ol>
        <div className="text-[10px] text-gray-400 mt-2">
          Only Professional accounts you control can be auto-tracked — the Graph API can't read views on arbitrary public reels. Without a token, the admin enters views manually.
        </div>
      </div>
    </div>
  );
}
