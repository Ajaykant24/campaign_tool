import api from "./api";

function urlBase64ToUint8Array(base64String) {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(base64);
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

// Subscribe this device to web push and register the subscription with the API.
// Returns { ok, error }. Requires notification permission (caller handles the
// prompt when interactive === true).
export async function enablePush({ interactive = false } = {}) {
  try {
    if (!("serviceWorker" in navigator) || !("PushManager" in window))
      return { ok: false, error: "Push isn't supported on this device/browser." };

    let perm = Notification.permission;
    if (perm === "default" && interactive) perm = await Notification.requestPermission();
    if (perm !== "granted")
      return { ok: false, error: perm === "denied" ? "Notifications are blocked in your browser settings." : "Notification permission not granted." };

    const keyRes = await api.get("/notifications/vapid-public-key");
    const key = keyRes.data?.key;
    if (!key) return { ok: false, error: "Push isn't configured on the server yet." };

    const reg = await navigator.serviceWorker.ready;
    let sub = await reg.pushManager.getSubscription();
    if (!sub) {
      sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(key),
      });
    }
    const json = sub.toJSON();
    await api.post("/notifications/subscribe", { endpoint: json.endpoint, keys: json.keys });
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err?.message || "Could not enable push." };
  }
}

// Silently re-subscribe on app load if permission was already granted.
export function tryAutoEnablePush() {
  try {
    if (typeof Notification !== "undefined" && Notification.permission === "granted") {
      enablePush({ interactive: false });
    }
  } catch (_) {}
}
