import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Bell, Check, BellRing, XCircle, CheckCircle, Wallet, Video, UserCheck, Megaphone, FileText, AlertTriangle, Eye } from "lucide-react";
import api from "../utils/api";
import { formatDateTime } from "../utils/format";
import { enablePush, tryAutoEnablePush } from "../utils/push";

// Every notification gets an icon + color for its type, so the list reads at
// a glance instead of looking identical regardless of what happened — a
// rejection in particular needs to stand out, not blend in with routine
// "new campaign posted" noise.
const TYPE_STYLE = {
  clip_rejected: { icon: XCircle, color: "text-red-500", bg: "bg-red-500/15" },
  clip_approved: { icon: CheckCircle, color: "text-green-500", bg: "bg-green-500/10" },
  application_rejected: { icon: XCircle, color: "text-red-500", bg: "bg-red-500/15" },
  application_approved: { icon: CheckCircle, color: "text-green-500", bg: "bg-green-500/10" },
  payment_completed: { icon: Wallet, color: "text-green-500", bg: "bg-green-500/10" },
  payment: { icon: Wallet, color: "text-[#FF6B00]", bg: "bg-[#FF6B00]/10" },
  submission: { icon: Video, color: "text-blue-400", bg: "bg-blue-400/10" },
  application: { icon: UserCheck, color: "text-blue-400", bg: "bg-blue-400/10" },
  campaign: { icon: Megaphone, color: "text-[#FF6B00]", bg: "bg-[#FF6B00]/10" },
  prompt: { icon: FileText, color: "text-[var(--text-muted)]", bg: "bg-[var(--border)]" },
  tracking: { icon: AlertTriangle, color: "text-yellow-500", bg: "bg-yellow-500/10" },
  near_min_views: { icon: Eye, color: "text-yellow-500", bg: "bg-yellow-500/10" },
};
const DEFAULT_STYLE = { icon: Bell, color: "text-[var(--text-muted)]", bg: "bg-[var(--border)]" };

export default function NotificationBell({ align = "right" }) {
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState([]);
  const [unread, setUnread] = useState(0);
  const [pushMsg, setPushMsg] = useState("");
  const ref = useRef(null);
  const navigate = useNavigate();

  const load = () => {
    api.get("/notifications")
      .then((res) => { setItems(res.data.notifications || []); setUnread(res.data.unread || 0); })
      .catch(() => {});
  };

  useEffect(() => {
    load();
    tryAutoEnablePush();
    // Skip the tick while the tab is in the background — this bell is mounted
    // on every page for every logged-in user, so a plain interval here polls
    // nonstop even behind a minimized window or a hidden tab.
    const tick = () => { if (document.visibilityState === "visible") load(); };
    const t = setInterval(tick, 60000);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    const onClick = (e) => { if (ref.current && !ref.current.contains(e.target)) setOpen(false); };
    document.addEventListener("mousedown", onClick);
    return () => document.removeEventListener("mousedown", onClick);
  }, []);

  const markAllRead = () => {
    api.patch("/notifications/read").then(() => { setUnread(0); setItems((p) => p.map((n) => ({ ...n, read: 1 }))); }).catch(() => {});
  };

  const openItem = (n) => {
    if (!n.read) api.patch("/notifications/read", { id: n.id }).catch(() => {});
    setOpen(false);
    if (n.link) navigate(n.link);
    setUnread((u) => Math.max(0, u - (n.read ? 0 : 1)));
  };

  const doEnablePush = async () => {
    setPushMsg("…");
    const r = await enablePush({ interactive: true });
    setPushMsg(r.ok ? "Push enabled ✓" : r.error);
    setTimeout(() => setPushMsg(""), 4000);
  };

  const pushGranted = typeof Notification !== "undefined" && Notification.permission === "granted";
  // A rejection waiting to be seen outranks routine unread count — the badge
  // turns red instead of the usual orange so it can't be mistaken for "just
  // a new campaign" at a glance.
  const hasUrgentUnread = items.some((n) => !n.read && (n.type === "clip_rejected" || n.type === "application_rejected"));

  return (
    <div className="relative" ref={ref}>
      <button onClick={() => { setOpen((o) => !o); if (!open) load(); }}
        className="relative p-2 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-strong)] hover:bg-[var(--border)] transition-colors"
        title="Notifications">
        <Bell size={18} />
        {unread > 0 && (
          <span className={`absolute -top-0.5 -right-0.5 min-w-[16px] h-[16px] px-1 rounded-full text-white text-[9px] font-bold flex items-center justify-center ${hasUrgentUnread ? "bg-red-500" : "bg-[#FF6B00]"}`}>
            {unread > 9 ? "9+" : unread}
          </span>
        )}
      </button>

      {open && (
        <div className={`absolute ${align === "right" ? "right-0" : "left-0"} top-11 w-80 max-w-[calc(100vw-2rem)] rounded-xl border border-[var(--border-strong)] bg-[var(--surface)] shadow-2xl z-50 overflow-hidden`}>
          <div className="flex items-center justify-between px-4 py-3 border-b border-[var(--border)]">
            <span className="text-sm font-semibold text-[var(--text-strong)]">Notifications</span>
            {unread > 0 && (
              <button onClick={markAllRead} className="text-[11px] text-[var(--text-muted)] hover:text-[#FF6B00] flex items-center gap-1">
                <Check size={11} /> Mark all read
              </button>
            )}
          </div>

          <div className="max-h-[60vh] overflow-y-auto">
            {items.length === 0 ? (
              <div className="text-center py-10 text-[var(--text-dim)] text-sm">No notifications yet</div>
            ) : (
              items.map((n) => {
                const style = TYPE_STYLE[n.type] || DEFAULT_STYLE;
                const Icon = style.icon;
                const isRejection = n.type === "clip_rejected" || n.type === "application_rejected";
                return (
                  <button key={n.id} onClick={() => openItem(n)}
                    className={`w-full text-left px-4 py-3 border-b border-[var(--border)] last:border-b-0 transition-colors hover:bg-[var(--surface-3)] ${
                      n.read ? "" : isRejection ? "bg-red-500/5" : "bg-[#FF6B00]/5"
                    } ${isRejection && !n.read ? "border-l-2 border-l-red-500" : ""}`}>
                    <div className="flex items-start gap-2.5">
                      <span className={`w-7 h-7 rounded-full flex items-center justify-center flex-shrink-0 ${style.bg} ${style.color}`}>
                        <Icon size={14} />
                      </span>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="text-sm font-medium text-[var(--text-strong)]">{n.title}</span>
                          {!n.read && <span className={`w-1.5 h-1.5 rounded-full flex-shrink-0 ${isRejection ? "bg-red-500" : "bg-[#FF6B00]"}`} />}
                        </div>
                        {n.body && <div className="text-xs text-[var(--text-muted)] mt-0.5 break-words">{n.body}</div>}
                        <div className="text-[10px] text-[var(--text-dim)] mt-1">{formatDateTime(n.created_at)}</div>
                      </div>
                    </div>
                  </button>
                );
              })
            )}
          </div>

          {!pushGranted && (
            <button onClick={doEnablePush}
              className="w-full flex items-center justify-center gap-1.5 px-4 py-2.5 border-t border-[var(--border)] text-xs font-medium text-[#FF6B00] hover:bg-[#FF6B00]/5 transition-colors">
              <BellRing size={13} /> {pushMsg || "Enable push notifications"}
            </button>
          )}
          {pushGranted && pushMsg && (
            <div className="px-4 py-2 border-t border-[var(--border)] text-[11px] text-[var(--text-muted)] text-center">{pushMsg}</div>
          )}
        </div>
      )}
    </div>
  );
}
