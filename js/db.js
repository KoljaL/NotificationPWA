// Keep the storage identifier so existing NotificationPWA installations retain their data.
const DB_NAME = 'impulslog-db';
const DB_VERSION = 1;
let draftWrite = Promise.resolve();

function queueDraftWrite(operation) {
  const next = draftWrite.then(operation, operation);
  draftWrite = next;
  return next;
}

function openDatabase() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains('identity')) {
        db.createObjectStore('identity', { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains('config')) {
        db.createObjectStore('config', { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains('draft')) {
        db.createObjectStore('draft', { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains('entries')) {
        const entriesStore = db.createObjectStore('entries', { keyPath: 'id' });
        entriesStore.createIndex('created_at', 'created_at', { unique: false });
      }
    };

    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('IndexedDB konnte nicht geöffnet werden'));
  });
}

function generateRandomSecret() {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function generateDeviceId() {
  if (typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

async function getRecord(storeName, key) {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readonly');
    const store = tx.objectStore(storeName);
    const req = store.get(key);
    req.onsuccess = () => resolve(req.result || null);
    req.onerror = () => reject(req.error);
  });
}

async function putRecord(storeName, value) {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    const store = tx.objectStore(storeName);
    const req = store.put(value);
    tx.oncomplete = () => resolve(value);
    tx.onerror = () => reject(tx.error || req.error);
    tx.onabort = () => reject(tx.error || new Error('IndexedDB-Transaktion abgebrochen'));
  });
}

async function deleteRecord(storeName, key) {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    const store = tx.objectStore(storeName);
    const req = store.delete(key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || req.error);
    tx.onabort = () => reject(tx.error || new Error('IndexedDB-Transaktion abgebrochen'));
  });
}

export async function ensureDeviceIdentity() {
  const existing = await getRecord('identity', 'primary');
  if (existing && existing.device_id && existing.device_secret) {
    return existing;
  }

  const created = {
    id: 'primary',
    device_id: generateDeviceId(),
    device_secret: generateRandomSecret(),
    created_at: new Date().toISOString(),
  };
  await putRecord('identity', created);
  return created;
}

export function getDefaultScheduleConfig() {
  let detectedTz;
  try {
    detectedTz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'Europe/Berlin';
  } catch {
    detectedTz = 'Europe/Berlin';
  }

  return {
    id: 'schedule',
    start_minute: 8 * 60,
    end_minute: 20 * 60,
    daily_count: 6,
    min_gap_minutes: 45,
    timezone: detectedTz,
    push_enabled: false,
    planned_count: null,
    last_synced_at: null,
  };
}

export async function getScheduleConfig() {
  const stored = await getRecord('config', 'schedule');
  return stored ? { ...getDefaultScheduleConfig(), ...stored } : getDefaultScheduleConfig();
}

export async function saveScheduleConfig(config) {
  const next = {
    ...getDefaultScheduleConfig(),
    ...config,
    id: 'schedule',
  };
  return putRecord('config', next);
}

export function createEmptyDraft() {
  return {
    id: 'active',
    focus_score: 3,
    energy_score: 3,
    activity: '',
    note: '',
    updated_at: new Date().toISOString(),
    has_user_input: false,
  };
}

export async function getDraft() {
  const stored = await getRecord('draft', 'active');
  return stored || createEmptyDraft();
}

export async function saveDraft(draft) {
  const next = {
    ...createEmptyDraft(),
    ...draft,
    id: 'active',
    updated_at: new Date().toISOString(),
  };
  return queueDraftWrite(() => putRecord('draft', next));
}

export async function waitForDraftWrites() {
  let pending;
  do {
    pending = draftWrite;
    await pending;
  } while (pending !== draftWrite);
}

export async function clearDraft() {
  await queueDraftWrite(() => deleteRecord('draft', 'active'));
  return createEmptyDraft();
}

export async function listEntries() {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('entries', 'readonly');
    const store = tx.objectStore('entries');
    const req = store.getAll();
    req.onsuccess = () => {
      const items = Array.isArray(req.result) ? req.result : [];
      items.sort((a, b) => b.created_at.localeCompare(a.created_at));
      resolve(items);
    };
    req.onerror = () => reject(req.error);
  });
}

export async function addEntry(entryInput) {
  const entry = {
    id: generateDeviceId(),
    created_at: new Date().toISOString(),
    focus_score: Number(entryInput.focus_score) || 3,
    energy_score: Number(entryInput.energy_score) || 3,
    activity: String(entryInput.activity || '').trim(),
    note: String(entryInput.note || '').trim(),
    triggered_by_push: Boolean(entryInput.triggered_by_push),
  };
  await putRecord('entries', entry);
  return entry;
}

export async function deleteEntry(id) {
  await deleteRecord('entries', id);
}

export async function clearAllEntries() {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('entries', 'readwrite');
    const store = tx.objectStore('entries');
    const req = store.clear();
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
  });
}
