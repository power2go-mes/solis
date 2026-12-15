// P2G-NOC Service Worker v2026.12.15.1
const CACHE_PREFIX = 'p2g-noc-shell-';
const SHELL_CACHE = `${CACHE_PREFIX}v7`;
self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(SHELL_CACHE).then((cache) => cache.addAll(['/','/manifest.json','/icon-192.png','/icon-512.png'])));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((key) => key.startsWith(CACHE_PREFIX) && key !== SHELL_CACHE).map((key) => caches.delete(key))).then(() => self.clients.claim())));
});

self.addEventListener('message', (event) => {
  if (event.data?.type === 'SKIP_WAITING') self.skipWaiting();
});

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET' || new URL(event.request.url).origin !== self.location.origin) return;
  event.respondWith(fetch(event.request).catch(async () => {
    const cached = await caches.match(event.request);
    if (cached) return cached;
    if (event.request.mode === 'navigate') {
      const shell = await caches.match('/');
      if (shell) return shell;
    }
    return Response.error();
  }));
});

self.addEventListener('push', (event) => {
  let data = { title: 'P2G-NOC Alert', body: 'New system notification received.' };
  if (event.data) {
    try {
      data = event.data.json();
    } catch (e) {
      data.body = event.data.text();
    }
  }

  const options = {
    body: data.body,
    icon: data.icon || '/icon-192.png',
    // Use the branded PWA artwork for both the large notification icon and
    // the small launcher/badge slot (which otherwise falls back to Chrome).
    badge: data.badge || '/icon-192.png',
    vibrate: [300, 100, 300, 100, 300],
    silent: false,
    requireInteraction: true,
    tag: data.tag || 'p2g-alarm-' + Date.now(),
    renotify: true,
    data: {
      url: data.url || '/'
    }
  };

  event.waitUntil(
    Promise.all([
      self.registration.showNotification(data.title, options),
      // Keep an unread marker on installed PWAs even when the app is closed.
      typeof self.registration.setAppBadge === 'function'
        ? self.registration.setAppBadge(Number(data.badgeCount) || 1)
        : Promise.resolve(),
    ])
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  if (typeof self.registration.clearAppBadge === 'function') self.registration.clearAppBadge().catch(() => {});
  const urlToOpen = event.notification.data?.url || '/';

  event.waitUntil(
    clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windowClients) => {
      for (let client of windowClients) {
        if (client.url.includes(urlToOpen) && 'focus' in client) {
          return client.focus();
        }
      }
      if (clients.openWindow) {
        return clients.openWindow(urlToOpen);
      }
    })
  );
});

