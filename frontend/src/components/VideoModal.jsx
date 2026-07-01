import { X, ExternalLink, CheckCircle, XCircle, Clock } from "lucide-react";
import { useState } from "react";
import api from "../utils/api";
import { formatDateTime } from "../utils/format";

const statusColors = {
  pending: "badge-pending",
  approved: "badge-approved",
  rejected: "badge-rejected",
};

const getEmbedUrl = (url) => {
  // Instagram / TikTok can't be embedded — open in a new tab instead.
  return null;
};

export default function VideoModal({ submission, onClose, onReviewed }) {
  const [note, setNote] = useState(submission.admin_note || "");
  const [manualViews, setManualViews] = useState(submission.views || 0);
  const [loading, setLoading] = useState(false);

  const review = async (status) => {
    setLoading(true);
    try {
      await api.patch(`/submissions/${submission.id}/review`, { status, admin_note: note, views: parseInt(manualViews) });
      onReviewed(submission.id, status, note);
      onClose();
    } catch (err) {
      alert("Failed to update status");
    } finally {
      setLoading(false);
    }
  };

  const embedUrl = getEmbedUrl(submission.video_url);

  return (
    <div className="fixed inset-0 bg-black/80 backdrop-blur-sm flex items-center justify-center z-50 p-4">
      <div className="bg-[#111] border border-[#1E1E1E] rounded-2xl w-full max-w-2xl max-h-[90vh] overflow-y-auto">
        {/* Header */}
        <div className="flex items-center justify-between p-5 border-b border-[#1E1E1E]">
          <div>
            <h2 className="font-bold text-white">{submission.title || "Untitled Video"}</h2>
            <p className="text-sm text-[#777]">by {submission.clipper_name} · {submission.campaign_name}</p>
            {submission.submitted_at && (
              <p className="text-xs text-[#555] mt-0.5 inline-flex items-center gap-1">
                <Clock size={11} /> Submitted {formatDateTime(submission.submitted_at)}
              </p>
            )}
          </div>
          <button onClick={onClose} className="text-[#777] hover:text-white transition-colors">
            <X size={20} />
          </button>
        </div>

        {/* Video preview or link */}
        <div className="p-5">
          {embedUrl ? (
            <div className="aspect-video rounded-xl overflow-hidden bg-black mb-4">
              <iframe src={embedUrl} className="w-full h-full" allowFullScreen title="video" />
            </div>
          ) : (
            <a href={submission.video_url} target="_blank" rel="noreferrer"
              className="flex items-center gap-3 p-4 rounded-xl bg-[#0A0A0A] border border-[#1E1E1E] mb-4 hover:border-[#FF6B00]/50 transition-colors group">
              <div className="w-10 h-10 rounded-lg bg-[#FF6B00]/10 flex items-center justify-center">
                <ExternalLink size={18} className="text-[#FF6B00]" />
              </div>
              <div>
                <div className="text-sm font-medium text-white group-hover:text-[#FF6B00] transition-colors">Open Video</div>
                <div className="text-xs text-[#555] truncate max-w-sm">{submission.video_url}</div>
              </div>
            </a>
          )}

          {/* Stats */}
          <div className="grid grid-cols-3 gap-3 mb-5">
            <div className="bg-[#0A0A0A] rounded-xl p-3 border border-[#1E1E1E] text-center">
              <div className="text-lg font-bold text-white font-mono">{submission.views?.toLocaleString()}</div>
              <div className="text-xs text-[#555]">Views</div>
            </div>
            <div className="bg-[#0A0A0A] rounded-xl p-3 border border-[#1E1E1E] text-center">
              <div className="text-lg font-bold text-[#FF6B00] font-mono">₹{parseFloat(submission.earnings || 0).toFixed(2)}</div>
              <div className="text-xs text-[#555]">Earnings</div>
            </div>
            <div className="bg-[#0A0A0A] rounded-xl p-3 border border-[#1E1E1E] text-center">
              <span className={`text-xs font-medium px-2 py-1 rounded-full ${statusColors[submission.status]}`}>
                {submission.status}
              </span>
              <div className="text-xs text-[#555] mt-1">Status</div>
            </div>
          </div>

          {/* Admin: update views */}
          <div className="mb-3">
            <label className="text-xs text-[#777] mb-1 block">View Count (update if auto-fetch failed)</label>
            <input
              type="number"
              value={manualViews}
              onChange={(e) => setManualViews(e.target.value)}
              placeholder="Enter actual view count"
            />
          </div>

          {/* Admin note */}
          <div className="mb-5">
            <label className="text-xs text-[#777] mb-1 block">Note (optional)</label>
            <textarea
              rows={2}
              placeholder="Add feedback for the clipper..."
              value={note}
              onChange={(e) => setNote(e.target.value)}
              className="resize-none"
            />
          </div>

          {/* Actions */}
          <div className="flex gap-3">
            <button onClick={() => review("approved")} disabled={loading}
              className="flex items-center gap-2 flex-1 justify-center py-2.5 rounded-xl bg-green-900/30 text-green-400 border border-green-800/50 hover:bg-green-800/40 transition-all font-medium text-sm">
              <CheckCircle size={16} /> Approve
            </button>
            <button onClick={() => review("pending")} disabled={loading}
              className="flex items-center gap-2 flex-1 justify-center py-2.5 rounded-xl bg-yellow-900/30 text-yellow-400 border border-yellow-800/50 hover:bg-yellow-800/40 transition-all font-medium text-sm">
              <Clock size={16} /> Pending
            </button>
            <button onClick={() => review("rejected")} disabled={loading}
              className="flex items-center gap-2 flex-1 justify-center py-2.5 rounded-xl bg-red-900/30 text-red-400 border border-red-800/50 hover:bg-red-800/40 transition-all font-medium text-sm">
              <XCircle size={16} /> Reject
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
