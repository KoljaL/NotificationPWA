const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { webcrypto } = require('node:crypto');

const source = fs.readFileSync(path.join(__dirname, '../js/diagnostics.js'), 'utf8');

function createQueue() {
  const records = new Map();
  return {
    records,
    open: () => {
      const request = {
        result: {
          transaction: () => {
            const tx = {
              objectStore: () => ({
                put: (entry) => records.set(entry.id, entry),
                getAll: () => ({ result: [...records.values()] }),
                delete: (id) => records.delete(id),
                clear: () => records.clear(),
              }),
            };
            queueMicrotask(() => tx.oncomplete());
            return tx;
          },
        },
      };
      queueMicrotask(() => request.onsuccess());
      return request;
    },
  };
}

function createRuntime({ storage = new Map(), queue = createQueue(), worker = false, failWrite = false } = {}) {
  const handlers = {};
  const nativeCalls = [];
  const elements = new Map();
  const downloads = [];
  let exportedBlob;
  const element = (selector) => {
    if (!elements.has(selector)) {
      elements.set(selector, { textContent: '', hidden: false, addEventListener: () => {} });
    }
    return elements.get(selector);
  };
  const panel = {
    open: true,
    querySelector: element,
    addEventListener: () => {},
  };
  const context = {
    Error, Blob, performance, crypto: webcrypto,
    indexedDB: queue,
    console: Object.fromEntries(
      ['log', 'info', 'warn', 'error', 'debug', 'trace', 'table', 'dir', 'dirxml',
        'group', 'groupCollapsed', 'assert', 'time', 'timeLog', 'timeEnd', 'count', 'countReset']
        .map((method) => [method, (...args) => nativeCalls.push({ method, args })])
    ),
    addEventListener: (type, handler) => { handlers[type] = handler; },
    setTimeout: (callback) => callback(),
    URL: {
      createObjectURL: (blob) => { exportedBlob = blob; return 'blob:diagnostics'; },
      revokeObjectURL: () => {},
    },
  };
  if (worker) {
    context.self = { clients: { matchAll: async () => [] }, registration: { scope: 'https://example.test/' } };
  } else {
    context.localStorage = {
      getItem: (key) => storage.get(key) ?? null,
      setItem: (key, value) => {
        if (failWrite) throw new Error('QuotaExceededError');
        storage.set(key, value);
      },
      removeItem: (key) => storage.delete(key),
    };
    context.navigator = { onLine: true };
    context.document = {
      addEventListener: (type, handler) => { handlers[type] = handler; },
      getElementById: () => panel,
      body: { appendChild: () => {} },
      createElement: () => ({
        click() { downloads.push(this.download); },
        remove: () => {},
      }),
    };
    context.window = { addEventListener: () => {} };
  }
  vm.runInNewContext(source, context);
  if (!worker) handlers.DOMContentLoaded();
  return {
    context, handlers, storage, queue, nativeCalls, element, downloads,
    exported: async () => JSON.parse(await exportedBlob.text()),
    logs: () => JSON.parse(storage.get('notificationpwa-logs') || '[]'),
  };
}

test('console entries survive reload with metadata, safe object snapshots and original console output', async () => {
  const oldEntry = {
    id: 'previous-release',
    timestamp: '2026-01-01T00:00:00.000Z',
    version: '4',
    source: 'App',
    level: 'info',
    message: 'previous release',
  };
  const app = createRuntime({ storage: new Map([['notificationpwa-logs', JSON.stringify([oldEntry])]]) });
  await app.context.NotificationDiagnostics.importWorkerLogs();
  const circular = { value: 42, device_secret: 'private-secret', authorization: 'Bearer private' };
  circular.self = circular;
  app.context.console.log('<script>not HTML</script>', circular, 42n, undefined);
  circular.value = 99;
  app.context.console.error(new Error('failure details'));
  app.context.console.assert(true, 'not logged');
  app.context.console.assert(false, 'assertion details');
  app.context.console.count('check');
  app.context.console.count('check');
  app.context.console.time('operation');
  app.context.console.timeEnd('operation');
  app.handlers.error({ message: 'uncaught failure' });
  app.handlers.unhandledrejection({ reason: new Error('rejection details') });

  const logged = app.logs().find((entry) => entry.level === 'log');
  assert.ok(logged.id);
  assert.equal(new Date(logged.timestamp).toISOString(), logged.timestamp);
  assert.equal(logged.version, app.context.NotificationDiagnostics.version);
  assert.equal(logged.source, 'App');
  assert.match(logged.message, /"value":42/);
  assert.match(logged.message, /\[Circular\]/);
  assert.match(logged.message, /42n/);
  assert.doesNotMatch(logged.message, /private-secret|Bearer private/);
  assert.ok(app.nativeCalls.some((call) => call.method === 'log' && call.args[1] === circular));
  assert.match(app.element('[data-log-output]').textContent, /<script>not HTML<\/script>/);
  assert.ok(app.logs().some((entry) => entry.message.includes('failure details') && entry.message.includes('stack')));
  assert.ok(app.logs().some((entry) => entry.message.includes('uncaught failure')));
  assert.ok(app.logs().some((entry) => entry.message.includes('rejection details')));
  assert.ok(!app.logs().some((entry) => entry.message.includes('not logged')));
  assert.ok(app.logs().some((entry) => entry.message === 'check: 2'));
  assert.ok(app.logs().some((entry) => /^operation: \d+\.\d+ ms$/.test(entry.message)));
  const reloaded = createRuntime({ storage: app.storage, queue: app.queue });
  await reloaded.context.NotificationDiagnostics.importWorkerLogs();
  assert.ok(reloaded.logs().some((entry) => entry.id === logged.id));
  assert.deepEqual(reloaded.logs().find((entry) => entry.id === oldEntry.id), oldEntry);
});

test('worker logs without clients are imported exactly once, exported and cleared separately from app data', async () => {
  const queue = createQueue();
  const worker = createRuntime({ worker: true, queue });
  worker.context.console.info('background push received');
  await worker.context.NotificationDiagnostics.flush();
  assert.equal(queue.records.size, 1);
  const app = createRuntime({ queue });
  app.storage.set('unrelated-app-data', 'keep');
  await app.context.NotificationDiagnostics.importWorkerLogs();
  await app.context.NotificationDiagnostics.importWorkerLogs();
  assert.equal(queue.records.size, 0);
  assert.equal(app.logs().filter((entry) => entry.message === 'background push received').length, 1);
  assert.equal(app.logs().find((entry) => entry.message === 'background push received').source, 'Service Worker');
  app.context.NotificationDiagnostics.exportLogs();
  const exported = await app.exported();
  assert.equal(exported.app, 'NotificationPWA');
  assert.equal(exported.version, app.context.NotificationDiagnostics.version);
  assert.equal(exported.entries.length, app.logs().length);
  assert.equal(new Date(exported.exported_at).toISOString(), exported.exported_at);
  assert.match(app.downloads[0], /^notificationpwa-logs-.*\.json$/);

  worker.context.console.warn('pending before deletion');
  await worker.context.NotificationDiagnostics.flush();
  await app.context.NotificationDiagnostics.clearLogs();
  assert.equal(queue.records.size, 0);
  assert.equal(app.logs().length, 0);
  assert.equal(app.storage.get('unrelated-app-data'), 'keep');
  assert.equal(app.element('[data-log-output]').textContent, 'Noch keine Protokolleinträge.');
});

test('storage failures stay visible and exportable without discarding buffered worker logs', async () => {
  const queue = createQueue();
  const worker = createRuntime({ worker: true, queue });
  worker.context.console.info('retain in worker queue');
  await worker.context.NotificationDiagnostics.flush();
  const app = createRuntime({ queue, failWrite: true });
  app.context.console.warn('retain in memory');
  await app.context.NotificationDiagnostics.importWorkerLogs();
  assert.equal(queue.records.size, 1);
  assert.equal(app.element('[data-log-status]').hidden, false);
  assert.match(app.element('[data-log-status]').textContent, /QuotaExceededError/);
  app.context.NotificationDiagnostics.exportLogs();
  const exported = await app.exported();
  assert.ok(exported.entries.some((entry) => entry.message === 'retain in memory'));
  assert.ok(exported.entries.some((entry) => entry.message === 'retain in worker queue'));
});
