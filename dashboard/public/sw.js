// P2G-NOC Service Worker v2026.12.15.2
const CACHE_PREFIX = 'p2g-noc-shell-';
const SHELL_CACHE = `${CACHE_PREFIX}v8`;
const SHELL_ASSETS = ['/','/manifest.json','/icon-192.png','/icon-512.png'];
const CACHE_MAX_AGE_MS = 24 * 60 * 60 * 1000;
const CACHE_TIMESTAMP_HEADER = 'X-P2G-Cached-At';
let lastCacheCleanupAt = 0;
let cacheCleanupPromise = null;

async function storeShellResponse(cache, request, response) {
  const cachedResponse = response.clone();
  const headers = new Headers(cachedResponse.headers);
  headers.set(CACHE_TIMESTAMP_HEADER, String(Date.now()));
  await cache.put(request, new Response(cachedResponse.body, {
    status: cachedResponse.status,
    statusText: cachedResponse.statusText,
    headers
  }));
}

function isShellAsset(request) {
  const url = new URL(request.url);
  return url.origin === self.location.origin && !url.search && SHELL_ASSETS.includes(url.pathname);
}

function cleanupExpiredShellEntries(cache) {
  if (cacheCleanupPromise) return cacheCleanupPromise;
  if (Date.now() - lastCacheCleanupAt < 60 * 1000) return Promise.resolve();

  const cleanup = (async () => {
    const requests = await cache.keys();
    await Promise.all(requests.map(async (request) => {
      const response = await cache.match(request);
      const cachedAt = Number(response?.headers.get(CACHE_TIMESTAMP_HEADER));
      if (!Number.isFinite(cachedAt) || cachedAt <= 0 || Date.now() - cachedAt >= CACHE_MAX_AGE_MS) {
        await cache.delete(request);
      }
    }));
    lastCacheCleanupAt = Date.now();
  })();

  cacheCleanupPromise = cleanup;
  return cleanup.finally(() => {
    cacheCleanupPromise = null;
  });
}

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(SHELL_CACHE);
    await Promise.all(SHELL_ASSETS.map(async (url) => {
      const request = new Request(url, { cache: 'reload' });
      const response = await fetch(request);
      if (!response.ok) throw new Error(`Failed to cache PWA shell asset: ${url} (${response.status})`);
      await storeShellResponse(cache, request, response);
    }));
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys
      .filter((key) => key.startsWith(CACHE_PREFIX) && key !== SHELL_CACHE)
      .map((key) => caches.delete(key)));
    const cache = await caches.open(SHELL_CACHE);
    await cleanupExpiredShellEntries(cache);
    await self.clients.claim();
  })());
});

self.addEventListener('message', (event) => {
  if (event.data?.type === 'SKIP_WAITING') self.skipWaiting();
});

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET' || new URL(event.request.url).origin !== self.location.origin) return;
  event.respondWith((async () => {
    let cache = null;
    try {
      cache = await caches.open(SHELL_CACHE);
      await cleanupExpiredShellEntries(cache);
    } catch (error) {
      console.warn('PWA cache cleanup failed:', error);
    }

    try {
      const response = await fetch(event.request);
      if (cache && response.ok && isShellAsset(event.request)) {
        try {
          await storeShellResponse(cache, event.request, response);
        } catch (error) {
          console.warn('PWA shell cache update failed:', error);
        }
      }
      return response;
    } catch {
      if (cache) {
        try {
          const cached = await cache.match(event.request);
          if (cached) return cached;
          if (event.request.mode === 'navigate') {
            const shell = await cache.match('/');
            if (shell) return shell;
          }
        } catch (error) {
          console.warn('PWA shell cache read failed:', error);
        }
      }
      return Response.error();
    }
  })());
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

