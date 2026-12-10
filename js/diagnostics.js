(() => {
  const VERSION = '5';
  const STORAGE_KEY = 'notificationpwa-logs';
  const QUEUE_DB = 'notificationpwa-diagnostics';
  const isPage = typeof document !== 'undefined';
  const original = {};
  const pending = new Set();
  let entries = [];
  let storageError = '';
  let panel;
  let database;
  let importing = Promise.resolve();

  function serialize(value) {
    if (typeof value === 'string') return value;
    const seen = new WeakSet();
    try {
      return JSON.stringify(value, (key, item) => {
        if (/secret|authorization|subscription|endpoint|p256dh|auth$/i.test(key)) return '[redacted]';
        if (typeof item === 'bigint') return `${item}n`;
        if (item instanceof Error) return { name: item.name, message: item.message, stack: item.stack };
        if (item && typeof item === 'object') {
          if (seen.has(item)) return '[Circular]';
          seen.add(item);
        }
        return item;
      }) ?? String(value);
    } catch (error) {
      return `[Nicht serialisierbar: ${String(error)}]`;
    }
  }

  function reportStorageError(error) {
    storageError = `Protokoll konnte nicht dauerhaft gespeichert/gelesen werden: ${String(error)}. Bitte exportieren und Speicher prüfen.`;
    original.error?.(storageError);
    render();
  }

  function readStored() {
    const stored = JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]');
    if (!Array.isArray(stored) || stored.some((entry) =>
      !entry || typeof entry.id !== 'string' || typeof entry.timestamp !== 'string' ||
      typeof entry.version !== 'string' || typeof entry.level !== 'string' ||
      typeof entry.source !== 'string' || typeof entry.message !== 'string')) {
      throw new Error('Ungültiges Diagnoseprotokoll im localStorage');
    }
    return stored;
  }

  function persist() {
    try {
      const merged = new Map(readStored().concat(entries).map((entry) => [entry.id, entry]));
      entries = [...merged.values()].sort((a, b) => a.timestamp.localeCompare(b.timestamp));
      localStorage.setItem(STORAGE_KEY, JSON.stringify(entries));
      storageError = '';
      return true;
    } catch (error) {
      reportStorageError(error);
      return false;
    }
  }

  function openQueue() {
    if (!database) {
      database = new Promise((resolve, reject) => {
        const request = indexedDB.open(QUEUE_DB, 1);
        request.onupgradeneeded = () => request.result.createObjectStore('logs', { keyPath: 'id' });
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
        request.onblocked = () => reject(new Error('Diagnose-Datenbank ist blockiert'));
      }).catch((error) => {
        database = null;
        throw error;
      });
    }
    return database;
  }

  async function queueTransaction(mode, operation) {
    const db = await openQueue();
    return new Promise((resolve, reject) => {
      const tx = db.transaction('logs', mode);
      const request = operation(tx.objectStore('logs'));
      tx.oncomplete = () => resolve(request?.result);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error || new Error('Diagnose-Transaktion abgebrochen'));
    });
  }

  function importWorkerLogs() {
    importing = importing.then(async () => {
      const queued = await queueTransaction('readonly', (store) => store.getAll());
      if (!queued.length) return;
      entries = [...new Map(entries.concat(queued).map((entry) => [entry.id, entry])).values()];
      if (persist()) {
        await queueTransaction('readwrite', (store) => {
          for (const entry of queued) store.delete(entry.id);
        });
      }
      render();
    }).catch(reportStorageError);
    return importing;
  }

  function record(level, args) {
    const entry = {
      id: Array.from(crypto.getRandomValues(new Uint32Array(4))).join('-'),
      timestamp: new Date().toISOString(),
      version: VERSION,
      source: isPage ? 'App' : 'Service Worker',
      level,
      message: args.map(serialize).join(' '),
    };
    if (isPage) {
      entries.push(entry);
      persist();
      render();
    } else {
      const writing = queueTransaction('readwrite', (store) => store.put(entry))
        .then(async () => {
          const clients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
          for (const client of clients) {
            if (client.url.startsWith(self.registration.scope)) {
              client.postMessage({ type: 'DIAGNOSTICS_UPDATED' });
            }
          }
        })
        .catch(async (error) => {
          original.error?.('Service-Worker-Protokoll konnte nicht gespeichert werden:', error);
          try {
            const clients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
            for (const client of clients) {
              if (client.url.startsWith(self.registration.scope)) {
                client.postMessage({ type: 'DIAGNOSTICS_ERROR', message: String(error) });
              }
            }
          } catch (notifyError) {
            original.error?.('Diagnosefehler konnte nicht an die App gemeldet werden:', notifyError);
          }
        });
      pending.add(writing);
      writing.finally(() => pending.delete(writing));
    }
  }

  for (const method of ['log', 'info', 'warn', 'error', 'debug', 'trace', 'table', 'dir', 'dirxml', 'group', 'groupCollapsed']) {
    original[method] = typeof console[method] === 'function' ? console[method].bind(console) : () => {};
    console[method] = (...args) => {
      original[method](...args);
      record(method, args);
    };
  }
  const assert = console.assert?.bind(console);
  console.assert = (condition, ...args) => {
    assert?.(condition, ...args);
    if (!condition) record('error', ['Assertion failed:', ...args]);
  };
  const timers = new Map();
  for (const method of ['time', 'timeLog', 'timeEnd']) {
    const native = console[method]?.bind(console);
    console[method] = (label = 'default', ...args) => {
      native?.(label, ...args);
      if (method === 'time') {
        if (timers.has(label)) record('warn', [`Timer ${label} existiert bereits`]);
        else timers.set(label, performance.now());
      } else if (timers.has(label)) {
        record('info', [`${label}: ${(performance.now() - timers.get(label)).toFixed(3)} ms`, ...args]);
        if (method === 'timeEnd') timers.delete(label);
      } else record('warn', [`Timer ${label} existiert nicht`]);
    };
  }
  const counts = new Map();
  for (const method of ['count', 'countReset']) {
    const native = console[method]?.bind(console);
    console[method] = (label = 'default') => {
      native?.(label);
      if (method === 'count') {
        counts.set(label, (counts.get(label) || 0) + 1);
        record('info', [`${label}: ${counts.get(label)}`]);
      } else {
        if (!counts.has(label)) record('warn', [`Zähler ${label} existiert nicht`]);
        counts.delete(label);
      }
    };
  }

  globalThis.addEventListener('error', (event) => {
    record('error', [event.error || event.message || `Ressource konnte nicht geladen werden: ${event.target?.src || event.target?.href || 'unbekannt'}`]);
  }, true);
  globalThis.addEventListener('unhandledrejection', (event) => {
    record('error', ['Unbehandelter Promise-Fehler:', event.reason]);
  });

  function render() {
    if (!panel) return;
    panel.querySelector('summary').textContent =
      `Diagnose · v${VERSION} · ${entries.length} Einträge${storageError ? ' · Speicherfehler' : ''}`;
    const status = panel.querySelector('[data-log-status]');
    status.textContent = storageError;
    status.hidden = !storageError;
    if (!panel.open) return;
    const output = panel.querySelector('[data-log-output]');
    output.textContent = entries.map((entry) =>
      `${entry.timestamp} · v${entry.version} · ${entry.source} · ${entry.level.toUpperCase()}\n${entry.message}`
    ).join('\n\n') || 'Noch keine Protokolleinträge.';
  }

  async function clearLogs() {
    await importWorkerLogs();
    try {
      await queueTransaction('readwrite', (store) => store.clear());
      localStorage.removeItem(STORAGE_KEY);
      entries = [];
      storageError = '';
      render();
    } catch (error) {
      reportStorageError(error);
      throw error;
    }
  }

  function exportLogs() {
    const blob = new Blob([JSON.stringify({
      app: 'NotificationPWA', version: VERSION, exported_at: new Date().toISOString(), entries,
    }, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `notificationpwa-logs-${new Date().toISOString().replace(/[:.]/g, '-')}.json`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  globalThis.NotificationDiagnostics = {
    version: VERSION,
    flush: async () => { while (pending.size) await Promise.all([...pending]); },
    importWorkerLogs,
    clearLogs,
    exportLogs,
  };

  if (isPage) {
    try {
      entries = readStored();
    } catch (error) {
      reportStorageError(error);
    }
    document.addEventListener('DOMContentLoaded', () => {
      panel = document.getElementById('diagnostics');
      panel.addEventListener('toggle', render);
      panel.querySelector('[data-log-export]').addEventListener('click', async () => {
        await importWorkerLogs();
        exportLogs();
      });
      panel.querySelector('[data-log-clear]').addEventListener('click', async () => {
        if (window.confirm('Alle Diagnoseprotokolle endgültig löschen?')) {
          try {
            await clearLogs();
          } catch (error) {
            original.error('Löschen der Diagnoseprotokolle fehlgeschlagen:', error);
          }
        }
      });
      render();
      void importWorkerLogs();
    });
    navigator.serviceWorker?.addEventListener('message', (event) => {
      if (event.data?.type === 'DIAGNOSTICS_UPDATED') void importWorkerLogs();
      if (event.data?.type === 'DIAGNOSTICS_ERROR') {
        console.error('Service-Worker-Protokoll konnte nicht gespeichert werden:', event.data.message);
      }
    });
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') void importWorkerLogs();
    });
    window.addEventListener('storage', (event) => {
      if (event.key === STORAGE_KEY || event.key === null) {
        try {
          entries = readStored();
          render();
        } catch (error) {
          reportStorageError(error);
        }
      }
    });
    console.info('NotificationPWA gestartet', { version: VERSION, online: navigator.onLine });
  }
})();
