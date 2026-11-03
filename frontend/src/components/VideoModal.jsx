import { X, ExternalLink, CheckCircle, XCircle, Clock, Trash2 } from "lucide-react";
import { useState, useEffect } from "react";
import api from "../utils/api";
import { formatDateTime } from "../utils/format";

const statusColors = {
  pending: "badge-pending",
  approved: "badge-approved",
  rejected: "badge-rejected",
};

export default function VideoModal({ submission, onClose, onReviewed, onViewsUpdated, onRateUpdated, onOpenLink, onDeleted }) {
  const [note, setNote] = useState(submission.admin_note || "");
  const [manualViews, setManualViews] = useState(submission.views || 0);
  const isFlat = submission.payment_type === "flat";
  // The campaign's current standard rate — used as the fallback shown when
  // this clip has no locked rate of its own yet, and as what "Use campaign
  // rate" fills in.
  const campaignRate = isFlat ? submission.flat_rate : submission.cpm;
  const lockedRate = isFlat ? submission.rate_flat_rate : submission.rate_cpm;
  const [rate, setRate] = useState(lockedRate != null ? lockedRate : (campaignRate ?? 0));
  const [loading, setLoading] = useState(false);
  const [savingViews, setSavingViews] = useState(false);
  const [savingRate, setSavingRate] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [shown, setShown] = useState(false);

  // Slide the sheet up from the bottom after mount; slide back down on close.
  useEffect(() => {
    const t = setTimeout(() => setShown(true), 10);
    return () => clearTimeout(t);
  }, []);
  const close = () => { setShown(false); setTimeout(onClose, 220); };

  // Save just the view count (keeps the current status) — the fast path.
  const saveViews = async () => {
    const v = parseInt(manualViews);
    if (isNaN(v) || v < 0) return;
    setSavingViews(true);
    try {
      await api.patch(`/submissions/${submission.id}/views`, { views: v });
      onViewsUpdated && onViewsUpdated(submission.id, v);
      close();
    } catch (err) { alert(err.response?.data?.error || "Failed to save views"); }
    finally { setSavingViews(false); }
  };

  // Save just this clip's rate — pays it more or less than the campaign's
  // standard rate without touching the campaign itself.
  const saveRate = async () => {
    const r = parseFloat(rate);
    if (isNaN(r) || r < 0) return;
    setSavingRate(true);
    try {
      await api.patch(`/submissions/${submission.id}/rate`, { rate: r });
      onRateUpdated && onRateUpdated(submission.id, r);
      close();
    } catch (err) { alert(err.response?.data?.error || "Failed to save rate"); }
    finally { setSavingRate(false); }
  };

  // Review = set status AND save the entered views in one go. The views
  // field only gets sent when it actually holds a valid number — sending an
  // empty field as NaN used to crash the request (the backend now guards
  // against that too, but there's no reason to send a meaningless value in
  // the first place, and omitting it keeps "status changed" and "views
  // changed" from getting conflated locally).
  const review = async (status) => {
    setLoading(true);
    try {
      const v = parseInt(manualViews);
      const r = parseFloat(rate);
      const payload = { status, admin_note: note };
      if (!isNaN(v)) payload.views = v;
      if (!isNaN(r) && r >= 0) payload.rate = r;
      await api.patch(`/submissions/${submission.id}/review`, payload);
      onReviewed(submission.id, status, note);
      if (!isNaN(v)) onViewsUpdated && onViewsUpdated(submission.id, v);
      if (!isNaN(r) && r >= 0) onRateUpdated && onRateUpdated(submission.id, r);
      close();
    } catch (err) {
      alert(err.response?.data?.error || "Failed to update status");
    } finally {
      setLoading(false);
    }
  };

  // Permanently removes the submission row (not just rejecting it) — a
  // rejected/approved clip's video URL still blocks a resubmit, since the
  // duplicate check matches any existing row regardless of status. Deleting
  // is the only way to free that URL up, e.g. when it was submitted to the
  // wrong campaign and needs to go in the right one.
  const handleDelete = async () => {
    if (!confirm(
      `Permanently delete this clip?\n\nThis removes it everywhere — it will no longer count for payment — and lets "${submission.clipper_name}" submit this same video link again (e.g. to the correct campaign).\n\nThis can't be undone.`
    )) return;
    setDeleting(true);
    try {
      await api.delete(`/submissions/${submission.id}`);
      onDeleted && onDeleted(submission.id);
      close();
    } catch (err) {
      alert(err.response?.data?.error || "Failed to delete submission");
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center">
      {/* Backdrop */}
      <div onClick={close}
        className={`absolute inset-0 bg-black/80 backdrop-blur-sm transition-opacity duration-200 ${shown ? "opacity-100" : "opacity-0"}`} />

      {/* Sheet — slides up from the bottom */}
      <div className={`relative w-full sm:max-w-2xl bg-[var(--surface)] border border-[var(--border)] rounded-t-2xl sm:rounded-2xl max-h-[92vh] overflow-y-auto transition-transform duration-300 ease-out ${shown ? "translate-y-0" : "translate-y-full"}`}>
        {/* Drag handle (mobile) */}
        <div className="sm:hidden flex justify-center pt-2.5 pb-1">
          <div className="w-10 h-1 rounded-full bg-[var(--border-strong)]" />
        </div>

        {/* Header */}
        <div className="flex items-start justify-between px-5 pt-3 pb-4 border-b border-[var(--border)] sticky top-0 bg-[var(--surface)] z-10">
          <div className="min-w-0">
            <h2 className="font-bold text-[var(--text-strong)] truncate">{submission.title || "Untitled Video"}</h2>
            <p className="text-sm text-[var(--text-muted)] truncate">
              by {submission.clipper_name}{submission.clipper_seq ? ` #${submission.clipper_seq}` : ""} · {submission.campaign_name}
            </p>
            {submission.submitted_at && (
              <p className="text-xs text-[var(--text-dim)] mt-0.5 inline-flex items-center gap-1">
                <Clock size={11} /> {formatDateTime(submission.submitted_at)}
              </p>
            )}
          </div>
          <button onClick={close} className="text-[var(--text-muted)] hover:text-[var(--text-strong)] transition-colors flex-shrink-0 p-1 -mr-1">
            <X size={20} />
          </button>
        </div>

        <div className="p-5 space-y-4">
          {/* Views — right at the top so it's always reachable, no scrolling */}
          <div>
            <label className="text-xs text-[var(--text-muted)] mb-1.5 block">Views — enter the real count</label>
            <div className="flex gap-2">
              <div className="flex-1">
                <input
                  type="number"
                  value={manualViews}
                  onChange={(e) => setManualViews(e.target.value)}
                  placeholder="Enter view count"
                  className="w-full text-base font-mono"
                />
              </div>
              <button onClick={saveViews} disabled={savingViews} className="btn-primary px-5 flex-shrink-0">
                {savingViews ? "Saving…" : "Save"}
              </button>
            </div>
          </div>

          {/* Custom rate — overrides what THIS clip earns, independent of the
              campaign's standard rate. Prefilled with whatever's already
              locked for this clip (or the campaign's current rate if none is
              locked yet), so leaving it alone and saving elsewhere is a no-op. */}
          <div>
            <label className="text-xs text-[var(--text-muted)] mb-1.5 block">
              {isFlat ? "Rate — ₹ per video" : "CPM — ₹ per 1,000 views"}
            </label>
            <div className="flex gap-2">
              <div className="flex-1">
                <input
                  type="number"
                  value={rate}
                  onChange={(e) => setRate(e.target.value)}
                  placeholder={isFlat ? "e.g. 500" : "e.g. 35"}
                  className="w-full text-base font-mono"
                />
              </div>
              <button onClick={saveRate} disabled={savingRate} className="btn-primary px-5 flex-shrink-0">
                {savingRate ? "Saving…" : "Save"}
              </button>
            </div>
            {campaignRate != null && Number(rate) !== Number(campaignRate) && (
              <button type="button" onClick={() => setRate(campaignRate)}
                className="text-[10px] text-[var(--text-dim)] hover:text-[var(--text-muted)] mt-1">
                Use campaign's current rate (₹{campaignRate})
              </button>
            )}
          </div>

          {/* Open video — marks this clip so its row is found again after scrolling back */}
          <a href={submission.video_url} target="_blank" rel="noreferrer"
            onClick={() => onOpenLink && onOpenLink()}
            className="flex items-center gap-3 p-3 rounded-xl bg-[var(--bg)] border border-[var(--border)] hover:border-[#FF6B00]/50 transition-colors group">
            <div className="w-9 h-9 rounded-lg bg-[#FF6B00]/10 flex items-center justify-center flex-shrink-0">
              <ExternalLink size={16} className="text-[#FF6B00]" />
            </div>
            <div className="min-w-0">
              <div className="text-sm font-medium text-[var(--text-strong)] group-hover:text-[#FF6B00] transition-colors">Open video</div>
              <div className="text-xs text-[var(--text-dim)] truncate">{submission.video_url}</div>
            </div>
          </a>

          {/* Earnings + status */}
          <div className="grid grid-cols-2 gap-3">
            <div className="bg-[var(--bg)] rounded-xl p-3 border border-[var(--border)] text-center">
              <div className="text-base font-bold text-[#FF6B00] font-mono">₹{parseFloat(submission.earnings || 0).toFixed(2)}</div>
              <div className="text-xs text-[var(--text-dim)]">Earnings</div>
            </div>
            <div className="bg-[var(--bg)] rounded-xl p-3 border border-[var(--border)] text-center">
              <span className={`text-xs font-medium px-2 py-1 rounded-full ${statusColors[submission.status]}`}>{submission.status}</span>
              <div className="text-xs text-[var(--text-dim)] mt-1">Status</div>
            </div>
          </div>

          {/* Admin note */}
          <div>
            <label className="text-xs text-[var(--text-muted)] mb-1 block">Note (optional)</label>
            <textarea rows={2} placeholder="Add feedback for the clipper..." value={note}
              onChange={(e) => setNote(e.target.value)} className="resize-none" />
          </div>

          {/* Review — sets status and saves the entered views together */}
          <div className="flex gap-2">
            <button onClick={() => review("approved")} disabled={loading || deleting}
              className="flex items-center gap-1.5 flex-1 justify-center py-2.5 rounded-xl bg-green-900/30 text-green-400 border border-green-800/50 hover:bg-green-800/40 transition-all font-medium text-sm">
              <CheckCircle size={16} /> Approve
            </button>
            <button onClick={() => review("pending")} disabled={loading || deleting}
              className="flex items-center gap-1.5 flex-1 justify-center py-2.5 rounded-xl bg-yellow-900/30 text-yellow-400 border border-yellow-800/50 hover:bg-yellow-800/40 transition-all font-medium text-sm">
              <Clock size={16} /> Pending
            </button>
            <button onClick={() => review("rejected")} disabled={loading || deleting}
              className="flex items-center gap-1.5 flex-1 justify-center py-2.5 rounded-xl bg-red-900/30 text-red-400 border border-red-800/50 hover:bg-red-800/40 transition-all font-medium text-sm">
              <XCircle size={16} /> Reject
            </button>
          </div>

          {/* Delete — separate from Reject: this erases the row entirely so the
              clipper's video link is free to submit again (e.g. to the right
              campaign), instead of staying blocked by the duplicate-link check. */}
          <button onClick={handleDelete} disabled={deleting || loading}
            className="flex items-center gap-1.5 justify-center w-full py-2 rounded-xl text-[var(--text-dim)] hover:text-red-400 hover:bg-red-900/10 transition-all text-xs font-medium disabled:opacity-50">
            <Trash2 size={13} /> {deleting ? "Deleting…" : "Delete clip (lets them resubmit elsewhere)"}
          </button>
        </div>
      </div>
    </div>
  );
}
