const CACHE = 'companion-v5';

// ── Web push ────────────────────────────────────────────────────────────────
self.addEventListener('push', (e) => {
  let data = {};
  try { data = e.data ? e.data.json() : {}; } catch (_) {}
  const title = data.title || 'Campaign';
  const options = {
    body: data.body || '',
    icon: '/icon.svg',
    badge: '/icon.svg',
    data: { link: data.link || '/' },
    // Vibrate so it registers even with the phone in a pocket/muted, and
    // stay on screen (requireInteraction) instead of auto-dismissing after
    // a few seconds — this is real "you got paid" / "clip rejected" news,
    // not something that should be easy to miss. No `tag` is set, so
    // several notifications arriving close together all stack instead of
    // silently replacing each other.
    vibrate: [200, 100, 200],
    requireInteraction: true,
  };
  e.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const link = (e.notification.data && e.notification.data.link) || '/';
  e.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
      for (const c of list) {
        if ('focus' in c) { c.focus(); if ('navigate' in c) c.navigate(link); return; }
      }
      if (self.clients.openWindow) return self.clients.openWindow(link);
    })
  );
});

self.addEventListener('install', e => {
  self.skipWaiting();
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(['/'])));
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', e => {
  // Never intercept API calls — always go to network
  if (e.request.url.includes('/api/')) return;
  // For navigation requests (HTML), network-first so the app always gets latest.
  // Refresh the cached '/' shell on every successful load so the offline
  // fallback is never a stale build that points at deleted JS chunks (which is
  // what left the installed app showing a blank screen).
  if (e.request.mode === 'navigate') {
    e.respondWith(
      fetch(e.request)
        .then(res => {
          if (res.ok) { const clone = res.clone(); caches.open(CACHE).then(c => c.put('/', clone)); }
          return res;
        })
        .catch(() => caches.match('/'))
    );
    return;
  }
  // For assets (JS/CSS/fonts), network-first with cache fallback
  e.respondWith(
    fetch(e.request)
      .then(res => {
        if (res.ok) {
          const clone = res.clone();
          caches.open(CACHE).then(c => c.put(e.request, clone));
        }
        return res;
      })
      .catch(() => caches.match(e.request))
  );
});
