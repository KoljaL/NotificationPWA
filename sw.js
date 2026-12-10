importScripts('./js/diagnostics.js');

const APP_URL = self.registration.scope;
const CACHE_PREFIX = `notificationpwa-shell-${encodeURIComponent(APP_URL)}-`;
const LEGACY_CACHE_PREFIX = `impulslog-shell-${encodeURIComponent(APP_URL)}-`;
const CACHE_NAME = `${CACHE_PREFIX}v5`;
const SHELL_ASSETS = [
  './',
  'index.html',
  'manifest.webmanifest',
  'css/index.css',
  'js/main.js',
  'js/diagnostics.js',
  'js/db.js',
  'js/push.js',
  'js/pwa.js',
  'js/ui-helpers.js',
  'img/icon.svg',
  'img/pwa-192x192.png',
  'img/pwa-512x512.png',
  'img/pwa-maskable-512x512.png',
  'img/apple-touch-icon.png',
].map((path) => new URL(path, APP_URL).href);

self.addEventListener('install', (event) => {
  console.info('Service Worker: Installation und Vorladen gestartet', CACHE_NAME);
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => cache.addAll(SHELL_ASSETS))
      .then(() => self.skipWaiting())
      .then(() => console.info('Service Worker: App-Shell vollständig vorgeladen'))
      .catch((error) => {
        console.error('Service Worker: Installation fehlgeschlagen', error);
        throw error;
      })
      .finally(() => self.NotificationDiagnostics.flush())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => (key.startsWith(CACHE_PREFIX) || key.startsWith(LEGACY_CACHE_PREFIX)) && key !== CACHE_NAME)
            .map((key) => caches.delete(key))
        )
      )
      .then(() => self.clients.claim())
      .then(() => console.info('Service Worker: aktiviert', CACHE_NAME))
      .finally(() => self.NotificationDiagnostics.flush())
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (!url.pathname.startsWith(new URL(APP_URL).pathname)) return;
  const apiPath = new URL('api/', APP_URL).pathname;
  if (url.pathname === apiPath.slice(0, -1) || url.pathname.startsWith(apiPath)) return;

  event.respondWith(
    (async () => {
      try {
        const response = await fetch(request);
        if (response.ok && response.type === 'basic') {
          try {
            const cache = await caches.open(CACHE_NAME);
            await cache.put(request.mode === 'navigate' ? APP_URL : request, response.clone());
          } catch (error) {
            console.warn('App-Ressource konnte nicht zwischengespeichert werden:', error);
          }
        }
        return response;
      } catch (error) {
        const cache = await caches.open(CACHE_NAME);
        const cached = request.mode === 'navigate'
          ? (await cache.match(APP_URL)) || (await cache.match(new URL('index.html', APP_URL).href))
          : await cache.match(request);
        if (cached) {
          console.debug('Service Worker: Offline-Ressource aus Cache', url.pathname);
          return cached;
        }
        console.error('Service Worker: Ressource weder online noch im Cache verfügbar', url.pathname, error);
        throw error;
      }
    })().finally(() => self.NotificationDiagnostics.flush())
  );
});

async function checkForUpdate() {
  try {
    console.info('Service Worker: Updateprüfung gestartet');
    await self.registration.update();
    console.info('Service Worker: Updateprüfung abgeschlossen');
  } catch (error) {
    console.warn('Service Worker Updateprüfung fehlgeschlagen:', error);
  }
}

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
  const tag = payload.tag || 'notificationpwa-reminder';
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

  console.info('Service Worker: Push empfangen');
  event.waitUntil(checkForUpdate().finally(() => self.NotificationDiagnostics.flush()));
  event.waitUntil(self.registration.showNotification(title, options)
    .then(() => console.info('Service Worker: Benachrichtigung angezeigt'))
    .catch((error) => {
      console.error('Service Worker: Benachrichtigung konnte nicht angezeigt werden', error);
      throw error;
    })
    .finally(() => self.NotificationDiagnostics.flush()));
});

// Focus an existing app window or open a new one.
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  if (event.action === 'dismiss') {
    console.info('Service Worker: Benachrichtigung verworfen');
    event.waitUntil(self.NotificationDiagnostics.flush());
    return;
  }

  console.info('Service Worker: Benachrichtigung geöffnet', event.action || 'Standardaktion');
  event.waitUntil(checkForUpdate().finally(() => self.NotificationDiagnostics.flush()));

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
    })().finally(() => self.NotificationDiagnostics.flush())
  );
});
