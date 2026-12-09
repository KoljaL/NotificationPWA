const APP_URL = self.registration.scope;
const CACHE_PREFIX = `impulslog-shell-${encodeURIComponent(APP_URL)}-`;
const CACHE_NAME = `${CACHE_PREFIX}v2`;
const SHELL_ASSETS = [
  './',
  'index.html',
  'manifest.webmanifest',
  'img/icon.svg',
  'img/pwa-192x192.png',
  'img/pwa-512x512.png',
  'img/pwa-maskable-512x512.png',
  'img/apple-touch-icon.png',
].map((path) => new URL(path, APP_URL).href);

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(SHELL_ASSETS)).catch(() => undefined)
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME)
            .map((key) => caches.delete(key))
        )
      )
      .then(() => self.clients.claim())
  );
});

// Network-first for navigation & API-bypass; stale-while-revalidate for static assets
self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith(new URL('api/', APP_URL).pathname)) return;

  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((response) => {
          const clone = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(APP_URL, clone)).catch(() => undefined);
          return response;
        })
        .catch(async () => (await caches.match(APP_URL)) || caches.match(new URL('index.html', APP_URL).href))
    );
    return;
  }

  event.respondWith(
    caches.match(request).then((cached) => {
      const fetchPromise = fetch(request)
        .then((response) => {
          if (response && response.status === 200 && response.type === 'basic') {
            const clone = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(request, clone)).catch(() => undefined);
          }
          return response;
        })
        .catch(() => cached);

      return cached || fetchPromise;
    })
  );
});

// Neutral Web Push handler (no form data ever sent by backend)
self.addEventListener('push', (event) => {
  let payload = {};
  if (event.data) {
    try {
      payload = event.data.json();
    } catch {
      payload = { body: event.data.text() };
    }
  }

  const title = payload.title || 'Kurze Erinnerung';
  const body = payload.body || 'Zeit für einen kurzen Eintrag in deinem Formular.';
  const tag = payload.tag || 'impulslog-reminder';
  const url = new URL(payload.url || '?from=push', APP_URL).href;
  const supportsActions = typeof Notification !== 'undefined' && Notification.maxActions >= 2;
  const options = {
    body,
    tag,
    icon: new URL('img/pwa-192x192.png', APP_URL).href,
    badge: new URL('img/pwa-192x192.png', APP_URL).href,
    data: { url },
  };
  if (supportsActions) {
    options.actions = [
      { action: 'open', title: 'Öffnen' },
      { action: 'dismiss', title: 'Abbrechen' },
    ];
  } else {
    options.navigate = url;
  }

  event.waitUntil(self.registration.showNotification(title, options));
});

// Focus an existing app window or open a new one.
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  if (event.action === 'dismiss') return;

  const targetUrl =
    (event.notification.data && event.notification.data.url) || new URL('?from=push', APP_URL).href;

  event.waitUntil(
    (async () => {
      const clientsList = await self.clients.matchAll({
        type: 'window',
        includeUncontrolled: true,
      });

      for (const client of clientsList) {
        if (client.url.startsWith(APP_URL) && 'focus' in client) {
          try {
            await client.focus();
          } catch (error) {
            console.warn('App-Fenster konnte nicht fokussiert werden:', error);
            continue;
          }
          client.postMessage({ type: 'PUSH_OPEN_FORM', url: targetUrl });
          return;
        }
      }

      if (self.clients.openWindow) {
        const openedClient = await self.clients.openWindow(targetUrl);
        if (openedClient && 'focus' in openedClient) {
          try {
            await openedClient.focus();
          } catch (error) {
            console.warn('Geöffnetes App-Fenster konnte nicht fokussiert werden:', error);
          }
        }
      }
    })()
  );
});
