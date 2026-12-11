// P2G-NOC Service Worker v2026.12.10.4
const SHELL_CACHE = 'p2g-noc-shell-v4';
self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(SHELL_CACHE).then((cache) => cache.addAll(['/','/manifest.json','/p2g-pwa-icon-v3.png','/icon-192.png','/icon-512.png'])));
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((key) => key !== SHELL_CACHE).map((key) => caches.delete(key))).then(() => self.clients.claim())));
});

self.addEventListener('message', (event) => {
  if (event.data?.type === 'SKIP_WAITING') self.skipWaiting();
});

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET' || !event.request.url.startsWith(self.location.origin)) return;
  event.respondWith(fetch(event.request).catch(() => caches.match(event.request).then((cached) => cached || caches.match('/'))));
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
    icon: data.icon || '/p2g-pwa-icon-v3.png',
    // Use the branded PWA artwork for both the large notification icon and
    // the small launcher/badge slot (which otherwise falls back to Chrome).
    badge: data.badge || '/p2g-pwa-icon-v3.png',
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

