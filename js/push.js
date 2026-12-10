const apiUrl = (path) => new URL(`../api/${path}`, import.meta.url);

async function request(path, options) {
  const method = options?.method || 'GET';
  console.info('API-Anfrage:', method, path);
  try {
    const response = await fetch(apiUrl(path), options);
    console[response.ok ? 'info' : 'warn']('API-Antwort:', method, path, response.status);
    return response;
  } catch (error) {
    console.error('API-Netzwerkfehler:', method, path, error);
    throw error;
  }
}

function urlBase64ToUint8Array(base64String) {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; i++) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

export function detectPushCapabilities() {
  const hasServiceWorker = 'serviceWorker' in navigator;
  const hasPushApi = 'PushManager' in window;
  const hasNotificationApi = 'Notification' in window;
  const permission = hasNotificationApi ? Notification.permission : 'unsupported';

  const isStandalone =
    window.matchMedia('(display-mode: standalone)').matches ||
    Boolean(window.navigator.standalone);

  const ua = (window.navigator.userAgent || '').toLowerCase();
  const isIOS =
    /iphone|ipad|ipod/.test(ua) ||
    (window.navigator.platform === 'MacIntel' && window.navigator.maxTouchPoints > 1);

  let isInIframe;
  try {
    isInIframe = window.self !== window.top;
  } catch {
    isInIframe = true;
  }

  let reason = null;
  let isSupported = true;

  if (!hasServiceWorker || !hasPushApi || !hasNotificationApi) {
    isSupported = false;
    if (isIOS && !isStandalone) {
      reason =
        'Auf iOS/iPadOS (ab 16.4) muss die PWA zuerst über „Teilen → Zum Home-Bildschirm“ installiert werden, bevor Web-Push verfügbar ist.';
    } else {
      reason =
        'Dieser Browser unterstützt die erforderliche Web-Push- oder Service-Worker-API nicht. Das lokale Formular funktioniert weiterhin uneingeschränkt.';
    }
  } else if (isIOS && !isStandalone) {
    isSupported = false;
    reason =
      'Auf iPhone/iPad sind Push-Benachrichtigungen erst nach dem Hinzufügen zum Home-Bildschirm verfügbar.';
  } else if (permission === 'denied') {
    isSupported = false;
    reason =
      'Benachrichtigungen wurden im Browser blockiert. Bitte erlaube Mitteilungen für diese Website in den Browser-Einstellungen.';
  } else if (isInIframe) {
    reason =
      'Die App läuft aktuell in einem eingebetteten Vorschaufenster. Einige Browser blockieren Push-Berechtigungen in Iframes – öffne die App bei Bedarf direkt im eigenen Tab.';
  }

  return {
    hasServiceWorker,
    hasPushApi,
    hasNotificationApi,
    permission,
    isStandalone,
    isIOS,
    isInIframe,
    isSupported,
    reason,
  };
}

export async function getActivePushSubscription() {
  if (!('serviceWorker' in navigator) || !('PushManager' in window)) {
    return null;
  }
  const reg = await navigator.serviceWorker.ready;
  return reg.pushManager.getSubscription();
}

async function fetchVapidPublicKey() {
  const res = await request('vapid-public-key');
  if (!res.ok) {
    throw new Error('VAPID-Schlüssel konnte nicht vom Server geladen werden.');
  }
  const data = await res.json();
  if (!data.publicKey) {
    throw new Error('Server hat keinen gültigen VAPID-Schlüssel geliefert.');
  }
  return data.publicKey;
}

export async function ensurePushSubscription() {
  const caps = detectPushCapabilities();
  if (!caps.hasServiceWorker || !caps.hasPushApi || !caps.hasNotificationApi) {
    throw new Error(caps.reason || 'Push wird auf dieser Plattform nicht unterstützt.');
  }
  if (caps.isIOS && !caps.isStandalone) {
    throw new Error(caps.reason);
  }

  console.info('Benachrichtigungserlaubnis wird angefragt');
  const permResult = await Notification.requestPermission();
  console.info('Benachrichtigungserlaubnis:', permResult);
  if (permResult !== 'granted') {
    throw new Error(
      permResult === 'denied'
        ? 'Berechtigung für Benachrichtigungen wurde verweigert.'
        : 'Berechtigungsanfrage wurde abgebrochen.'
    );
  }

  const reg = await navigator.serviceWorker.ready;
  let subscription = await reg.pushManager.getSubscription();

  if (!subscription) {
    console.info('Neues Push-Abonnement wird erstellt');
    const publicKey = await fetchVapidPublicKey();
    subscription = await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(publicKey),
    });
  }

  console.info('Push-Abonnement verfügbar');
  return subscription.toJSON();
}

export async function syncDeviceWithServer(identity, config, subscriptionJson) {
  const res = await request('device', {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${identity.device_secret}`,
    },
    body: JSON.stringify({
      device_id: identity.device_id,
      subscription: subscriptionJson,
      start_minute: config.start_minute,
      end_minute: config.end_minute,
      daily_count: config.daily_count,
      min_gap_minutes: config.min_gap_minutes,
      timezone: config.timezone,
    }),
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `Serverfehler (${res.status}) beim Speichern.`);
  }
  return data;
}

export async function fetchDeviceTriggers(identity) {
  const res = await request('device/triggers', {
    headers: {
      Authorization: `Bearer ${identity.device_secret}`,
      'X-Device-Id': identity.device_id,
    },
  });

  if (res.status === 404) {
    return null;
  }

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `Trigger konnten nicht geladen werden (${res.status}).`);
  }
  return data;
}

export async function deleteDeviceFromServer(identity) {
  const res = await request('device', {
    method: 'DELETE',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${identity.device_secret}`,
      'X-Device-Id': identity.device_id,
    },
    body: JSON.stringify({ device_id: identity.device_id }),
  });

  if (!res.ok && res.status !== 404) {
    const data = await res.json().catch(() => ({}));
    throw new Error(data.error || 'Gerät konnte nicht vom Backend entfernt werden.');
  }

  const sub = await getActivePushSubscription();
  if (sub) {
    const removed = await sub.unsubscribe();
    console.info('Push-Abonnement abgemeldet:', removed);
  }
  return true;
}

export async function fetchSchedulePreview(config) {
  const res = await request('schedule-preview', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      start_minute: config.start_minute,
      end_minute: config.end_minute,
      daily_count: config.daily_count,
      min_gap_minutes: config.min_gap_minutes,
      timezone: config.timezone,
    }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || 'Vorschau fehlgeschlagen.');
  }
  return data;
}

export async function sendTestPush(identity) {
  const res = await request('device/test-push', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${identity.device_secret}`,
      'X-Device-Id': identity.device_id,
    },
    body: JSON.stringify({ device_id: identity.device_id }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `Test-Push fehlgeschlagen (${res.status}).`);
  }
  return data;
}

