import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Bell, Check, BellRing } from "lucide-react";
import api from "../utils/api";
import { formatDateTime } from "../utils/format";
import { enablePush, tryAutoEnablePush } from "../utils/push";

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

  return (
    <div className="relative" ref={ref}>
      <button onClick={() => { setOpen((o) => !o); if (!open) load(); }}
        className="relative p-2 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-strong)] hover:bg-[var(--border)] transition-colors"
        title="Notifications">
        <Bell size={18} />
        {unread > 0 && (
          <span className="absolute -top-0.5 -right-0.5 min-w-[16px] h-[16px] px-1 rounded-full bg-[#FF6B00] text-white text-[9px] font-bold flex items-center justify-center">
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
              items.map((n) => (
                <button key={n.id} onClick={() => openItem(n)}
                  className={`w-full text-left px-4 py-3 border-b border-[var(--border)] last:border-b-0 transition-colors hover:bg-[var(--surface-3)] ${n.read ? "" : "bg-[#FF6B00]/5"}`}>
                  <div className="flex items-start gap-2">
                    {!n.read && <span className="w-1.5 h-1.5 rounded-full bg-[#FF6B00] mt-1.5 flex-shrink-0" />}
                    <div className={`flex-1 min-w-0 ${n.read ? "pl-3.5" : ""}`}>
                      <div className="text-sm font-medium text-[var(--text-strong)]">{n.title}</div>
                      {n.body && <div className="text-xs text-[var(--text-muted)] mt-0.5 break-words">{n.body}</div>}
                      <div className="text-[10px] text-[var(--text-dim)] mt-1">{formatDateTime(n.created_at)}</div>
                    </div>
                  </div>
                </button>
              ))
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
