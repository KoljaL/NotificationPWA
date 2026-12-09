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
  if (choice && choice.outcome === 'accepted') {
    isInstalled = true;
    deferredInstallPrompt = null;
    notifyListeners();
    return true;
  }
  return false;
}

export function initPwaLifecycle(onPushOpenForm) {
  isInstalled =
    window.matchMedia('(display-mode: standalone)').matches ||
    Boolean(window.navigator.standalone);

  const ua = (window.navigator.userAgent || '').toLowerCase();
  isIOS =
    /iphone|ipad|ipod/.test(ua) ||
    (window.navigator.platform === 'MacIntel' && window.navigator.maxTouchPoints > 1);

  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredInstallPrompt = e;
    notifyListeners();
  });

  window.addEventListener('appinstalled', () => {
    isInstalled = true;
    deferredInstallPrompt = null;
    notifyListeners();
  });

  window.addEventListener('online', () => {
    isOnline = true;
    notifyListeners();
  });

  window.addEventListener('offline', () => {
    isOnline = false;
    notifyListeners();
  });

  if ('serviceWorker' in navigator) {
    navigator.serviceWorker
      .register(new URL('../sw.js', import.meta.url))
      .catch((err) => {
        console.warn('Service Worker Registrierung fehlgeschlagen:', err);
      });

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
