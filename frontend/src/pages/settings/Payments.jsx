import { useEffect, useState } from "react";
import { CheckCircle, Clock, QrCode, Loader, X, Download } from "lucide-react";
import api from "../../utils/api";
import { downloadReport } from "../../utils/downloadReport";

export default function Payments() {
  const [records, setRecords] = useState([]);
  const [loading, setLoading] = useState(true);

  const [me, setMe] = useState(null);
  const [upiId, setUpiId] = useState("");
  const [qr, setQr] = useState("");
  const [savingPayout, setSavingPayout] = useState(false);
  const [payoutSaved, setPayoutSaved] = useState(false);

  const [campaigns, setCampaigns] = useState([]);
  const [reportCampaignId, setReportCampaignId] = useState("");
  const [downloading, setDownloading] = useState(false);

  useEffect(() => {
    api.get("/payments")
      .then((res) => setRecords(res.data))
      .finally(() => setLoading(false));
    api.get("/users/me").then((res) => {
      setMe(res.data);
      setUpiId(res.data.upi_id || "");
      setQr(res.data.payout_qr || "");
    }).catch(() => {});
    // Lightweight {id, name, status} list — this page only needs it to
    // populate the "download report for campaign X" picker, not the full
    // stats aggregate GET /campaigns runs.
    api.get("/campaigns/list").then((res) => setCampaigns(res.data || [])).catch(() => {});
  }, []);

  const handleDownloadReport = async () => {
    setDownloading(true);
    try {
      const params = reportCampaignId ? `?campaign_id=${reportCampaignId}` : "";
      await downloadReport(`/reports/my${params}`, `my-report-${new Date().toISOString().slice(0, 10)}.pdf`);
    } catch (err) {
      alert(err.response?.data?.error || "Failed to download report");
    } finally {
      setDownloading(false);
    }
  };

  const totalPending = records.filter((r) => r.status === "pending").reduce((a, r) => a + parseFloat(r.earning), 0);
  const totalCompleted = records.filter((r) => r.status === "completed").reduce((a, r) => a + parseFloat(r.earning), 0);

  const handleQrUpload = (e) => {
    const file = e.target.files[0];
    if (!file) return;
    if (file.size > 10 * 1024 * 1024) { alert("Image must be under 10 MB"); return; }
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      URL.revokeObjectURL(url);
      const MAX_DIM = 500;
      const scale = Math.min(1, MAX_DIM / img.width, MAX_DIM / img.height);
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(img.width * scale);
      canvas.height = Math.round(img.height * scale);
      canvas.getContext("2d").drawImage(img, 0, 0, canvas.width, canvas.height);
      // PNG first — a QR code needs to stay crisp/scannable, unlike a photo.
      let dataUrl = canvas.toDataURL("image/png");
      if (dataUrl.length > 250 * 1024) {
        let quality = 0.9;
        dataUrl = canvas.toDataURL("image/jpeg", quality);
        while (dataUrl.length > 250 * 1024 && quality > 0.5) {
          quality -= 0.1;
          dataUrl = canvas.toDataURL("image/jpeg", quality);
        }
      }
      setQr(dataUrl);
    };
    img.onerror = () => { URL.revokeObjectURL(url); alert("Could not read this image file"); };
    img.src = url;
  };

  const hasPayoutChanges = me && (upiId.trim() !== (me.upi_id || "") || qr !== (me.payout_qr || ""));

  const savePayout = async () => {
    setSavingPayout(true);
    setPayoutSaved(false);
    try {
      const res = await api.patch("/users/me", { upi_id: upiId.trim(), payout_qr: qr });
      setMe(res.data);
      setPayoutSaved(true);
      setTimeout(() => setPayoutSaved(false), 2000);
    } catch (err) {
      alert(err.response?.data?.error || "Failed to save payout method");
    } finally {
      setSavingPayout(false);
    }
  };

  return (
    <div>
      <h1 className="text-2xl font-bold text-[var(--text-strong)] mb-1">Payments</h1>
      <p className="text-sm text-[var(--text-muted)] mb-4">Your earnings and payout status</p>

      {/* Download my report — PDF of my submissions + payments */}
      <div className="flex flex-wrap items-center gap-2 mb-6">
        <select value={reportCampaignId} onChange={(e) => setReportCampaignId(e.target.value)}
          className="text-sm" style={{ width: "auto" }}>
          <option value="">All Campaigns</option>
          {campaigns.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
        <button onClick={handleDownloadReport} disabled={downloading} className="btn-ghost text-sm flex items-center gap-1.5 disabled:opacity-50">
          {downloading ? <><Loader size={14} className="animate-spin" /> Preparing…</> : <><Download size={14} /> Download My Report</>}
        </button>
      </div>

      {/* Payout Method — admin uses this to actually send you money */}
      <div className="card mb-4">
        <h2 className="text-sm font-semibold text-[var(--text-strong)] mb-1">Payout Method</h2>
        <p className="text-xs text-[var(--text-dim)] mb-3">Add your UPI ID and/or a QR code so the admin can pay you.</p>

        <label className="text-xs text-[var(--text-muted)] mb-1 block">UPI ID</label>
        <input value={upiId} onChange={(e) => setUpiId(e.target.value)} placeholder="yourname@upi" className="w-full mb-3" />

        <label className="text-xs text-[var(--text-muted)] mb-1 block">Payout QR code <span className="text-[var(--border-strong)]">(optional)</span></label>
        {qr ? (
          <div className="flex items-center gap-3 mb-3">
            <img src={qr} alt="Payout QR" className="w-24 h-24 rounded-lg object-contain bg-white border border-[var(--border)]" />
            <button type="button" onClick={() => setQr("")}
              className="flex items-center gap-1 text-xs text-red-400 hover:text-red-300">
              <X size={12} /> Remove
            </button>
          </div>
        ) : (
          <button type="button" onClick={() => document.getElementById("qr-input")?.click()}
            className="flex items-center gap-1.5 px-3 py-2 mb-3 rounded-lg border border-[var(--border-strong)] bg-[var(--bg)] text-xs text-[var(--text-muted)] hover:border-[var(--text-dim)] transition-all">
            <QrCode size={13} /> Upload QR code
          </button>
        )}
        <input id="qr-input" type="file" accept="image/*" className="hidden" onChange={handleQrUpload} />

        <div className="flex items-center gap-2">
          <button onClick={savePayout} disabled={savingPayout || !hasPayoutChanges} className="btn-primary disabled:opacity-40">
            {savingPayout ? <><Loader size={14} className="animate-spin" /> Saving...</> : "Save Payout Method"}
          </button>
          {payoutSaved && <span className="text-xs text-green-400 flex items-center gap-1"><CheckCircle size={12} /> Saved!</span>}
        </div>
      </div>

      {loading ? (
        <div className="card text-[var(--text-dim)] text-sm animate-pulse py-10 text-center">Loading...</div>
      ) : records.length === 0 ? (
        <div className="card text-center py-12">
          <Clock size={28} className="mx-auto text-[var(--border-strong)] mb-3" />
          <p className="text-[var(--text-dim)] text-sm">No payment records yet</p>
          <p className="text-[var(--border-strong)] text-xs mt-1">Your admin will add records here when they send payment</p>
        </div>
      ) : (
        <>
          {/* Summary */}
          <div className="grid grid-cols-2 gap-3 mb-5">
            <div className="bg-[var(--bg)] border border-[var(--border)] rounded-xl p-3">
              <div className="text-[10px] text-[var(--text-dim)] uppercase tracking-wider mb-1">Pending</div>
              <div className="text-xl font-bold text-[#e3b341] font-mono">₹{totalPending.toFixed(2)}</div>
            </div>
            <div className="bg-[var(--bg)] border border-[var(--border)] rounded-xl p-3">
              <div className="text-[10px] text-[var(--text-dim)] uppercase tracking-wider mb-1">Received</div>
              <div className="text-xl font-bold text-green-400 font-mono">₹{totalCompleted.toFixed(2)}</div>
            </div>
          </div>

          {/* Records */}
          <div className="space-y-3">
            {records.map((r) => (
              <div key={r.id} className={`rounded-xl border p-4 ${
                r.status === "completed" ? "bg-green-400/5 border-green-400/20" : "bg-[var(--bg)] border-[var(--border)]"
              }`}>
                <div className="flex items-start justify-between gap-2 mb-3">
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-[var(--text-strong)] leading-snug">{r.campaign_name}</div>
                    {r.note && <div className="text-xs text-[var(--text-dim)] mt-0.5">{r.note}</div>}
                  </div>
                  {r.status === "completed" ? (
                    <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-green-400/15 border border-green-400/30 flex-shrink-0">
                      <CheckCircle size={11} className="text-green-400" />
                      <span className="text-xs font-semibold text-green-400">Paid</span>
                    </div>
                  ) : (
                    <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-yellow-400/15 border border-yellow-400/30 flex-shrink-0">
                      <Clock size={11} className="text-yellow-400" />
                      <span className="text-xs font-semibold text-yellow-400">Pending</span>
                    </div>
                  )}
                </div>
                <div className="grid grid-cols-3 gap-2">
                  <div className="bg-[var(--surface)] rounded-lg px-3 py-2">
                    <div className="text-[10px] text-[var(--text-dim)] uppercase tracking-wider mb-0.5">Views</div>
                    <div className="text-sm font-mono font-semibold text-[var(--text)]">{Number(r.views).toLocaleString()}</div>
                  </div>
                  <div className="bg-[var(--surface)] rounded-lg px-3 py-2">
                    <div className="text-[10px] text-[var(--text-dim)] uppercase tracking-wider mb-0.5">CPM</div>
                    <div className="text-sm font-mono font-semibold text-[var(--text)]">₹{parseFloat(r.cpm).toFixed(2)}</div>
                  </div>
                  <div className="bg-[var(--surface)] rounded-lg px-3 py-2">
                    <div className="text-[10px] text-[var(--text-dim)] uppercase tracking-wider mb-0.5">Amount</div>
                    <div className={`text-sm font-mono font-bold ${r.status === "completed" ? "text-green-400" : "text-[#FF6B00]"}`}>
                      ₹{parseFloat(r.earning).toFixed(2)}
                    </div>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
