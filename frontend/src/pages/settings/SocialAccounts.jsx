import { useState } from "react";
import { ChevronDown, ChevronUp, Plus, Info } from "lucide-react";

const PLATFORMS = [
  {
    id: "tiktok",
    label: "TikTok",
    desc: "Connect your TikTok account",
    color: "#ff0050",
    icon: (
      <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor">
        <path d="M19.59 6.69a4.83 4.83 0 0 1-3.77-4.25V2h-3.45v13.67a2.89 2.89 0 0 1-2.88 2.5 2.89 2.89 0 0 1-2.89-2.89 2.89 2.89 0 0 1 2.89-2.89c.28 0 .54.04.79.1V9.01a6.33 6.33 0 0 0-.79-.05 6.34 6.34 0 0 0-6.34 6.34 6.34 6.34 0 0 0 6.34 6.34 6.34 6.34 0 0 0 6.33-6.34V8.69a8.18 8.18 0 0 0 4.78 1.52V6.75a4.85 4.85 0 0 1-1.01-.06z"/>
      </svg>
    ),
  },
  {
    id: "instagram",
    label: "Instagram",
    desc: "Connect your Instagram account",
    color: "#E1306C",
    icon: (
      <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor">
        <path d="M12 2.163c3.204 0 3.584.012 4.85.07 3.252.148 4.771 1.691 4.919 4.919.058 1.265.069 1.645.069 4.849 0 3.205-.012 3.584-.069 4.849-.149 3.225-1.664 4.771-4.919 4.919-1.266.058-1.644.07-4.85.07-3.204 0-3.584-.012-4.849-.07-3.26-.149-4.771-1.699-4.919-4.92-.058-1.265-.07-1.644-.07-4.849 0-3.204.013-3.583.07-4.849.149-3.227 1.664-4.771 4.919-4.919 1.266-.057 1.645-.069 4.849-.069zM12 0C8.741 0 8.333.014 7.053.072 2.695.272.273 2.69.073 7.052.014 8.333 0 8.741 0 12c0 3.259.014 3.668.072 4.948.2 4.358 2.618 6.78 6.98 6.98C8.333 23.986 8.741 24 12 24c3.259 0 3.668-.014 4.948-.072 4.354-.2 6.782-2.618 6.979-6.98.059-1.28.073-1.689.073-4.948 0-3.259-.014-3.667-.072-4.947-.196-4.354-2.617-6.78-6.979-6.98C15.668.014 15.259 0 12 0zm0 5.838a6.162 6.162 0 1 0 0 12.324 6.162 6.162 0 0 0 0-12.324zM12 16a4 4 0 1 1 0-8 4 4 0 0 1 0 8zm6.406-11.845a1.44 1.44 0 1 0 0 2.881 1.44 1.44 0 0 0 0-2.881z"/>
      </svg>
    ),
  },
  {
    id: "youtube",
    label: "YouTube",
    desc: "Connect your YouTube account",
    color: "#FF0000",
    icon: (
      <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor">
        <path d="M23.495 6.205a3.007 3.007 0 0 0-2.088-2.088c-1.87-.501-9.396-.501-9.396-.501s-7.507-.01-9.396.501A3.007 3.007 0 0 0 .527 6.205a31.247 31.247 0 0 0-.522 5.805 31.247 31.247 0 0 0 .522 5.783 3.007 3.007 0 0 0 2.088 2.088c1.868.502 9.396.502 9.396.502s7.506 0 9.396-.502a3.007 3.007 0 0 0 2.088-2.088 31.247 31.247 0 0 0 .5-5.783 31.247 31.247 0 0 0-.5-5.805zM9.609 15.601V8.408l6.264 3.602z"/>
      </svg>
    ),
  },
  {
    id: "x",
    label: "X",
    desc: "Connect your X account",
    color: "#ffffff",
    icon: (
      <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor">
        <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-4.714-6.231-5.401 6.231H2.748l7.73-8.835L1.254 2.25H8.08l4.265 5.638 5.899-5.638zm-1.161 17.52h1.833L7.084 4.126H5.117z"/>
      </svg>
    ),
  },
];

export default function SocialAccounts() {
  const [connected, setConnected] = useState({});
  const [expanded, setExpanded] = useState({});
  const [toast, setToast] = useState("");

  const handleConnect = (id, label) => {
    setToast(`${label} connection is not yet integrated. Add OAuth in the backend to enable.`);
    setTimeout(() => setToast(""), 4000);
  };

  return (
    <div>
      <h1 className="text-2xl font-bold text-white mb-1">Social Accounts</h1>
      <p className="text-sm text-[#8b949e] mb-6">Link your social media accounts to verify ownership when submitting clips.</p>

      {toast && (
        <div className="info-banner mb-4">
          <Info size={14} />
          <span>{toast}</span>
        </div>
      )}

      {/* Connect New Account */}
      <div className="card mb-4">
        <h2 className="text-sm font-semibold text-white mb-1">Connect New Account</h2>
        <p className="text-xs text-[#484f58] mb-4">Link additional social media accounts to expand your submission options</p>

        <div className="space-y-2">
          {PLATFORMS.map((p) => (
            <div key={p.id} className="flex items-center gap-4 p-3 rounded-xl bg-[#0d1117] border border-[#21262d]">
              <div className="w-9 h-9 rounded-full flex items-center justify-center flex-shrink-0"
                style={{ background: `${p.color}22`, color: p.color }}>
                {p.icon}
              </div>
              <div className="flex-1 min-w-0">
                <div className="text-sm font-medium text-white">{p.label}</div>
                <div className="text-xs text-[#484f58]">{p.desc}</div>
              </div>
              <button
                onClick={() => handleConnect(p.id, p.label)}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-sm font-semibold transition-all"
                style={{ background: "#FF6B00", color: "white" }}>
                <Plus size={13} /> Connect
              </button>
            </div>
          ))}
        </div>
      </div>

      {/* Connected Accounts */}
      <div className="card mb-4">
        <h2 className="text-sm font-semibold text-white mb-1">Connected Accounts</h2>
        <p className="text-xs text-[#484f58] mb-4">Manage your linked social media accounts</p>

        <div className="text-sm text-[#484f58] text-center py-4">No accounts connected yet.</div>
      </div>

      {/* How it works */}
      <div className="rounded-xl p-4 border border-blue-900/40" style={{ background: "#0d1b2a" }}>
        <div className="flex items-center gap-2 text-blue-400 text-sm font-semibold mb-2">
          <Info size={14} /> How account verification works
        </div>
        <ul className="space-y-1 text-xs text-[#8b949e]">
          <li>• When you submit a clip, we check if you own the account that posted it</li>
          <li>• Only clips from your verified accounts can be submitted</li>
          <li>• You can connect multiple accounts per platform</li>
          <li>• Remove accounts you no longer want to use for submissions</li>
        </ul>
      </div>
    </div>
  );
}
