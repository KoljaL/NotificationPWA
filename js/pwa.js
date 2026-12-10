let deferredInstallPrompt = null;
let isInstalled = false;
let isIOS = false;
let isOnline = typeof navigator !== 'undefined' ? navigator.onLine : true;

const listeners = new Set();

function notifyListeners() {
  const snapshot = getPwaState();
  for (const fn of listeners) {
    fn(snapshot);
  }
}

export function getPwaState() {
  return {
    isInstallable: Boolean(deferredInstallPrompt),
    isInstalled,
    isIOS,
    isOnline,
  };
}

export function subscribePwaState(fn) {
  listeners.add(fn);
  fn(getPwaState());
  return () => listeners.delete(fn);
}

export async function promptPwaInstall() {
  if (!deferredInstallPrompt) return false;
  await deferredInstallPrompt.prompt();
  const choice = await deferredInstallPrompt.userChoice;
  console.info('PWA-Installationsauswahl:', choice?.outcome);
  if (choice && choice.outcome === 'accepted') {
    isInstalled = true;
    deferredInstallPrompt = null;
    notifyListeners();
    return true;
  }
  return false;
}

export function initPwaLifecycle(onPushOpenForm, beforeUpdateReload) {
  isInstalled =
    window.matchMedia('(display-mode: standalone)').matches ||
    Boolean(window.navigator.standalone);

  const ua = (window.navigator.userAgent || '').toLowerCase();
  isIOS =
    /iphone|ipad|ipod/.test(ua) ||
    (window.navigator.platform === 'MacIntel' && window.navigator.maxTouchPoints > 1);

  window.addEventListener('beforeinstallprompt', (e) => {
    console.info('PWA-Installation verfügbar');
    e.preventDefault();
    deferredInstallPrompt = e;
    notifyListeners();
  });

  window.addEventListener('appinstalled', () => {
    console.info('PWA installiert');
    isInstalled = true;
    deferredInstallPrompt = null;
    notifyListeners();
  });

  window.addEventListener('online', () => {
    console.info('Netzwerk: online');
    isOnline = true;
    notifyListeners();
  });

  window.addEventListener('offline', () => {
    console.warn('Netzwerk: offline');
    isOnline = false;
    notifyListeners();
  });

  if ('serviceWorker' in navigator) {
    let hadController = Boolean(navigator.serviceWorker.controller);
    let reloading = false;
    let registration;

    const checkForUpdate = () => {
      if (registration && navigator.onLine) {
        console.info('App: Service-Worker-Updateprüfung');
        registration.update().then(() => {
          console.info('App: Service-Worker-Updateprüfung abgeschlossen');
        }).catch((err) => {
          console.warn('Service Worker Updateprüfung fehlgeschlagen:', err);
        });
      }
    };

    navigator.serviceWorker.addEventListener('controllerchange', () => {
      console.info('Service-Worker-Controller gewechselt');
      if (!hadController) {
        hadController = true;
        return;
      }
      if (reloading) return;
      reloading = true;
      Promise.resolve()
        .then(() => typeof beforeUpdateReload === 'function' && beforeUpdateReload())
        .then(() => {
          console.info('App-Update: Entwurf gesichert, Seite wird neu geladen');
          window.location.reload();
        })
        .catch((err) => {
          reloading = false;
          console.error('App-Update konnte nicht neu geladen werden:', err);
        });
    });

    navigator.serviceWorker
      .register(new URL('../sw.js', import.meta.url), { updateViaCache: 'none' })
      .then((result) => {
        console.info('Service Worker registriert');
        registration = result;
        checkForUpdate();
      })
      .catch((err) => {
        console.warn('Service Worker Registrierung fehlgeschlagen:', err);
      });

    window.addEventListener('online', checkForUpdate);
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') checkForUpdate();
    });
    window.setInterval(checkForUpdate, 60 * 60 * 1000);

    navigator.serviceWorker.addEventListener('message', (event) => {
      if (event.data && event.data.type === 'PUSH_OPEN_FORM') {
        if (typeof onPushOpenForm === 'function') {
          onPushOpenForm();
        }
      }
    });
  }

  notifyListeners();
}
