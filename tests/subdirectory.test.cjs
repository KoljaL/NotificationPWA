const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { execFileSync } = require('node:child_process');

const root = path.join(__dirname, '..');
const quietConsole = { info: () => {}, debug: () => {}, warn: () => {}, error: () => {} };
const importDiagnostics = (self) => () => {
  self.NotificationDiagnostics = { flush: async () => {} };
};

for (const basePath of ['/', '/notification/']) {
  test(`app resources resolve under ${basePath}`, () => {
    const base = `https://example.test${basePath}`;
    const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
    const manifest = JSON.parse(fs.readFileSync(path.join(root, 'manifest.webmanifest'), 'utf8'));
    for (const resource of ['./css/index.css', './js/main.js', './manifest.webmanifest']) {
      assert.ok(html.includes(`"${resource}"`));
      assert.equal(new URL(resource, base).pathname, `${basePath}${resource.slice(2)}`);
    }
    assert.equal(new URL(manifest.start_url, base + 'manifest.webmanifest').pathname, basePath);
    assert.equal(new URL(manifest.scope, base + 'manifest.webmanifest').pathname, basePath);
    for (const icon of manifest.icons) {
      assert.ok(new URL(icon.src, base + 'manifest.webmanifest').pathname.startsWith(basePath + 'img/'));
    }
  });

  test(`API routing works under ${basePath}`, () => {
    const php = [
      `$_SERVER['REQUEST_METHOD'] = 'GET';`,
      `$_SERVER['REQUEST_URI'] = '${basePath}api/health';`,
      `$_SERVER['SCRIPT_NAME'] = '${basePath}api/api.php';`,
      `require 'api/api.php';`,
    ].join(' ');
    const output = execFileSync('php', ['-r', php], { cwd: root, encoding: 'utf8' });
    assert.deepEqual(JSON.parse(output), { ok: true, backend: 'php-sqlite' });
  });

  test(`service worker uses ${basePath} for cache, API and push`, async () => {
    const scope = `https://example.test${basePath}`;
    const handlers = {};
    let cachedAssets;
    let notification;
    let openedUrl;
    let openedWindowFocused = false;
    let availableClients = [];
    let openCount = 0;
    let closeCount = 0;
    const Notification = { maxActions: undefined };
    const self = {
      registration: {
        scope,
        update: async () => {},
        showNotification: async (title, options) => { notification = { title, options }; },
      },
      location: new URL(scope),
      addEventListener: (type, handler) => { handlers[type] = handler; },
      skipWaiting: () => {},
      clients: {
        claim: async () => {},
        matchAll: async () => availableClients,
        openWindow: async (url) => {
          openCount++;
          openedUrl = url;
          return {
            focus: async () => {
              openedWindowFocused = true;
            },
          };
        },
      },
    };
    const caches = {
      open: async () => ({
        addAll: async (assets) => { cachedAssets = assets; },
        match: async (url) => url === scope + 'index.html' ? 'offline page' : undefined,
      }),
      match: async (url) => url === scope + 'index.html' ? 'offline page' : undefined,
    };
    vm.runInNewContext(fs.readFileSync(path.join(root, 'sw.js'), 'utf8'), {
      self, caches, URL, Notification, console: quietConsole, importScripts: importDiagnostics(self),
      fetch: async () => { throw new Error('offline'); },
    });

    let pending;
    handlers.install({ waitUntil: (promise) => { pending = promise; } });
    await pending;
    assert.ok(cachedAssets.every((url) => url.startsWith(scope)));

    let response;
    handlers.fetch({
      request: { method: 'GET', url: scope + 'api/health', mode: 'cors' },
      respondWith: (promise) => { response = promise; },
    });
    assert.equal(response, undefined);
    handlers.fetch({
      request: { method: 'GET', url: scope, mode: 'navigate' },
      respondWith: (promise) => { response = promise; },
    });
    assert.equal(await response, 'offline page');

    pending = [];
    handlers.push({
      data: { json: () => ({ url: '?from=push' }) },
      waitUntil: (promise) => { pending.push(promise); },
    });
    await Promise.all(pending);
    assert.equal(notification.options.data.url, scope + '?from=push');
    assert.equal(notification.options.icon, scope + 'img/pwa-192x192.png');
    assert.equal(notification.options.navigate, scope + '?from=push');
    assert.equal(notification.options.actions, undefined);

    async function click(action) {
      pending = [];
      handlers.notificationclick({
        action,
        notification: { close: () => { closeCount++; }, data: notification.options.data },
        waitUntil: (promise) => { pending.push(promise); },
      });
      await Promise.all(pending);
    }

    await click('');
    assert.equal(openedUrl, scope + '?from=push');
    assert.equal(openedWindowFocused, true);

    Notification.maxActions = 1;
    pending = [];
    handlers.push({ waitUntil: (promise) => { pending.push(promise); } });
    await Promise.all(pending);
    assert.equal(notification.options.navigate, scope + '?from=push');
    assert.equal(notification.options.actions, undefined);

    Notification.maxActions = 2;
    pending = [];
    handlers.push({ waitUntil: (promise) => { pending.push(promise); } });
    await Promise.all(pending);
    assert.equal(notification.options.navigate, undefined);
    assert.equal(notification.options.actions.length, 2);
    assert.equal(notification.options.actions[0].action, 'open');
    assert.equal(notification.options.actions[1].action, 'dismiss');

    const messages = [];
    let focusCount = 0;
    availableClients = [
      { url: 'https://other.test/', focus: async () => { throw new Error('wrong client'); } },
      {
        url: scope + 'index.html',
        focus: async () => { focusCount++; },
        postMessage: (message) => { messages.push(message); },
      },
    ];
    await click('');
    await click('open');
    assert.equal(focusCount, 2);
    assert.equal(messages.length, 2);
    assert.equal(messages[0].type, 'PUSH_OPEN_FORM');
    assert.equal(messages[0].url, scope + '?from=push');
    assert.equal(openCount, 1);
    await click('dismiss');
    assert.equal(closeCount, 4);
    assert.equal(focusCount, 2);
    assert.equal(openCount, 1);
    assert.equal(pending.length, 1);

    availableClients = [{
      url: scope,
      focus: async () => { throw new Error('focus failed'); },
      postMessage: () => { throw new Error('must not send message'); },
    }];
    await click('open');
    assert.equal(openCount, 2);
    assert.equal(openedUrl, scope + '?from=push');
  });

  test(`push and notification clicks check for updates independently under ${basePath}`, async () => {
    const scope = `https://example.test${basePath}`;
    const handlers = {};
    const warnings = [];
    const messages = [];
    let update;
    let updates = 0;
    let shown = 0;
    let opened = 0;
    let focused = 0;
    let closed = 0;
    let clients = [];
    const self = {
      registration: {
        scope,
        update: () => { updates++; return update(); },
        showNotification: async () => { shown++; },
      },
      addEventListener: (type, handler) => { handlers[type] = handler; },
      clients: {
        matchAll: async () => clients,
        openWindow: async () => { opened++; },
      },
    };
    vm.runInNewContext(fs.readFileSync(path.join(root, 'sw.js'), 'utf8'), {
      self, URL, console: { ...quietConsole, warn: (...args) => warnings.push(args) },
      importScripts: importDiagnostics(self),
    });

    const dispatch = (type, extra = {}) => {
      const pending = [];
      handlers[type]({
        ...extra,
        waitUntil: (promise) => { pending.push(promise); },
      });
      return pending;
    };
    const click = (action = '') => dispatch('notificationclick', {
      action,
      notification: { close: () => { closed++; }, data: { url: scope + '?from=push' } },
    });

    let resolveUpdate;
    update = () => new Promise((resolve) => { resolveUpdate = resolve; });
    let pending = dispatch('push');
    assert.equal(updates, 1);
    assert.equal(shown, 1);
    assert.equal(pending.length, 2);
    await pending[1];
    resolveUpdate();
    await Promise.all(pending);

    clients = [{
      url: scope,
      focus: async () => { focused++; },
      postMessage: (message) => { messages.push(message); },
    }];
    pending = click('open');
    assert.equal(updates, 2);
    assert.equal(pending.length, 2);
    await pending[1];
    assert.equal(focused, 1);
    assert.equal(messages[0].type, 'PUSH_OPEN_FORM');
    resolveUpdate();
    await Promise.all(pending);

    clients = [];
    pending = click();
    assert.equal(updates, 3);
    await pending[1];
    assert.equal(opened, 1);
    resolveUpdate();
    await Promise.all(pending);

    const failure = new Error('update unavailable');
    update = () => Promise.reject(failure);
    pending = dispatch('push');
    await Promise.all(pending);
    assert.equal(shown, 2);
    pending = click('open');
    await Promise.all(pending);
    assert.equal(updates, 5);
    assert.equal(opened, 2);
    assert.equal(warnings.length, 2);
    for (const warning of warnings) {
      assert.match(warning[0], /Updateprüfung fehlgeschlagen/);
      assert.equal(warning[1], failure);
    }

    const updatesBeforeDismiss = updates;
    pending = click('dismiss');
    assert.equal(pending.length, 1);
    assert.equal(updates, updatesBeforeDismiss);
    assert.equal(opened, 2);
    assert.equal(focused, 1);
    assert.equal(closed, 4);
  });
}

test('push form opening clears the draft for direct and existing clients', async () => {
  const emptyDraft = { activity: '', note: '', has_user_input: false };
  let storedDraft = { activity: 'unsaved', note: 'note', has_user_input: true };
  let messageCallback;
  let replacedUrl;
  let failClear = false;
  const context = {
    URL, URLSearchParams, console: quietConsole,
    createEmptyDraft: () => ({ ...emptyDraft }),
    detectPushCapabilities: () => ({}),
    ensureDeviceIdentity: async () => ({}),
    getScheduleConfig: async () => ({ push_enabled: false }),
    getDraft: async () => storedDraft,
    waitForDraftWrites: async () => {},
    listEntries: async () => [],
    clearDraft: async () => {
      if (failClear) throw new Error('storage error');
      storedDraft = { ...emptyDraft };
      return storedDraft;
    },
    initPwaLifecycle: (callback) => { messageCallback = callback; },
    subscribePwaState: () => {},
    window: {
      location: { search: '?from=push' },
      history: { replaceState: (_state, _title, url) => { replacedUrl = url.href; } },
    },
  };
  const source = fs.readFileSync(path.join(root, 'js/main.js'), 'utf8')
    .replace(/import\s*{[\s\S]*?}\s*from\s*'[^']+';\s*/g, '')
    .replace(/import\.meta\.url/g, "'https://example.test/notification/js/main.js'")
    .replace('void bootstrap();', '');
  vm.runInNewContext(source + `
    render = () => {};
    setupEventListeners = () => {};
    globalThis.app = { bootstrap, state };
  `, context);

  await context.app.bootstrap();
  assert.equal(storedDraft.activity, '');
  assert.equal(context.app.state.activeTab, 'form');
  assert.match(context.app.state.pushArrivalNote, /verworfen/);
  assert.equal(replacedUrl, 'https://example.test/notification/');

  context.app.state.draft = storedDraft = { activity: 'new draft', has_user_input: true };
  context.app.state.activeTab = 'history';
  await messageCallback();
  assert.equal(storedDraft.activity, '');
  assert.equal(context.app.state.activeTab, 'form');

  context.app.state.draft = storedDraft = { activity: 'keep on error', has_user_input: true };
  failClear = true;
  context.setTimeout = () => 1;
  context.clearTimeout = () => {};
  await messageCallback();
  assert.equal(storedDraft.activity, 'keep on error');
  assert.equal(context.app.state.banner.type, 'error');

  replacedUrl = undefined;
  await context.app.bootstrap();
  assert.equal(storedDraft.activity, 'keep on error');
  assert.equal(replacedUrl, undefined);
});

test('clearing a draft waits for earlier autosaves', async () => {
  let stored;
  let finishSave;
  const database = {
    transaction: () => {
      const tx = {
        objectStore: () => ({
        put: (value) => {
          const request = {};
          finishSave = () => { stored = value; tx.oncomplete(); };
          return request;
        },
        delete: () => {
          const request = {};
          queueMicrotask(() => { stored = undefined; tx.oncomplete(); });
          return request;
        },
        }),
      };
      return tx;
    },
  };
  const indexedDB = {
    open: () => {
      const request = { result: database };
      queueMicrotask(() => request.onsuccess());
      return request;
    },
  };
  const source = fs.readFileSync(path.join(root, 'js/db.js'), 'utf8')
    .replace(/export /g, '');
  const context = { indexedDB, queueMicrotask };
  vm.runInNewContext(source + '\nglobalThis.db = { saveDraft, clearDraft };', context);
  const saving = context.db.saveDraft({ activity: 'old draft' });
  const clearing = context.db.clearDraft();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(typeof finishSave, 'function');
  finishSave();
  await Promise.all([saving, clearing]);
  assert.equal(stored, undefined);
});

test('waiting for drafts includes writes queued during an earlier transaction', async () => {
  const commits = [];
  const indexedDB = {
    open: () => {
      const request = {
        result: {
          transaction: () => {
            const tx = {
              objectStore: () => ({
                put: () => {
                  commits.push(() => tx.oncomplete());
                  return {};
                },
              }),
            };
            return tx;
          },
        },
      };
      queueMicrotask(() => request.onsuccess());
      return request;
    },
  };
  const source = fs.readFileSync(path.join(root, 'js/db.js'), 'utf8').replace(/export /g, '');
  const context = { indexedDB, queueMicrotask };
  vm.runInNewContext(source + '\nglobalThis.db = { saveDraft, waitForDraftWrites };', context);
  const first = context.db.saveDraft({ activity: 'first' });
  let finished = false;
  const waiting = context.db.waitForDraftWrites().then(() => { finished = true; });
  await new Promise((resolve) => setImmediate(resolve));
  const second = context.db.saveDraft({ activity: 'second' });
  commits.shift()();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(finished, false);
  commits.shift()();
  await Promise.all([first, second, waiting]);
  assert.equal(finished, true);
});

test('service worker refreshes successful app responses and falls back offline', async () => {
  const scope = 'https://example.test/notification/';
  const handlers = {};
  const entries = new Map();
  let networkResponse;
  let failInstall = false;
  let skipped = 0;
  const cache = {
    addAll: async () => { if (failInstall) throw new Error('incomplete deployment'); },
    put: async (key, value) => { entries.set(typeof key === 'string' ? key : key.url, value); },
    match: async (key) => entries.get(typeof key === 'string' ? key : key.url),
  };
  const self = {
    registration: { scope },
    location: new URL(scope),
    addEventListener: (type, handler) => { handlers[type] = handler; },
    skipWaiting: async () => { skipped++; },
  };
  vm.runInNewContext(fs.readFileSync(path.join(root, 'sw.js'), 'utf8'), {
    self, URL, console: quietConsole, importScripts: importDiagnostics(self), caches: { open: async () => cache },
    fetch: async () => {
      if (networkResponse instanceof Error) throw networkResponse;
      return networkResponse;
    },
  });

  let pending;
  failInstall = true;
  handlers.install({ waitUntil: (promise) => { pending = promise; } });
  await assert.rejects(pending, /incomplete deployment/);
  assert.equal(skipped, 0);
  failInstall = false;
  handlers.install({ waitUntil: (promise) => { pending = promise; } });
  await pending;
  assert.equal(skipped, 1);

  const request = { method: 'GET', url: scope + 'js/main.js', mode: 'cors' };
  const fetchRequest = async (item) => {
    let response;
    handlers.fetch({ request: item, respondWith: (promise) => { response = promise; } });
    return response;
  };
  const response = (body, ok = true) => ({ body, ok, type: 'basic', clone() { return this; } });
  entries.set(request.url, response('old'));
  networkResponse = response('new');
  assert.equal((await fetchRequest(request)).body, 'new');
  assert.equal(entries.get(request.url).body, 'new');
  networkResponse = response('server error', false);
  assert.equal((await fetchRequest(request)).body, 'server error');
  assert.equal(entries.get(request.url).body, 'new');
  networkResponse = new Error('offline');
  assert.equal((await fetchRequest(request)).body, 'new');
  await assert.rejects(fetchRequest({ ...request, url: scope + 'missing.js' }), /offline/);
  assert.equal(await fetchRequest({ ...request, url: scope + 'api' }), undefined);
  assert.equal(await fetchRequest({ ...request, url: scope + 'api/health' }), undefined);
  assert.equal(await fetchRequest({ ...request, url: 'https://example.test/other/file.js' }), undefined);
});

test('update checks and reloads preserve first install and pending draft writes', async () => {
  const workerHandlers = {};
  const windowHandlers = {};
  const documentHandlers = {};
  let interval;
  let updates = 0;
  let reloads = 0;
  let finishDraft;
  let registrationOptions;
  const serviceWorker = {
    controller: null,
    addEventListener: (type, handler) => { workerHandlers[type] = handler; },
    register: async (_url, options) => {
      registrationOptions = options;
      return { update: async () => { updates++; } };
    },
  };
  const navigator = { serviceWorker, onLine: true };
  const document = {
    visibilityState: 'visible',
    addEventListener: (type, handler) => { documentHandlers[type] = handler; },
  };
  const window = {
    navigator,
    matchMedia: () => ({ matches: false }),
    addEventListener: (type, handler) => { windowHandlers[type] = handler; },
    setInterval: (handler, delay) => { interval = { handler, delay }; },
    location: { reload: () => { reloads++; } },
  };
  const source = fs.readFileSync(path.join(root, 'js/pwa.js'), 'utf8')
    .replace(/export /g, '')
    .replace(/import\.meta\.url/g, "'https://example.test/notification/js/pwa.js'");
  const context = { window, navigator, document, URL, console };
  vm.runInNewContext(source + '\nglobalThis.init = initPwaLifecycle;', context);
  context.init(() => {}, () => new Promise((resolve) => { finishDraft = resolve; }));
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(registrationOptions.updateViaCache, 'none');
  assert.equal(updates, 1);
  assert.equal(interval.delay, 60 * 60 * 1000);
  navigator.onLine = false;
  interval.handler();
  assert.equal(updates, 1);
  navigator.onLine = true;
  windowHandlers.online();
  document.visibilityState = 'hidden';
  documentHandlers.visibilitychange();
  document.visibilityState = 'visible';
  documentHandlers.visibilitychange();
  interval.handler();
  assert.equal(updates, 4);

  workerHandlers.controllerchange();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(reloads, 0);
  workerHandlers.controllerchange();
  workerHandlers.controllerchange();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(reloads, 0);
  finishDraft();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(reloads, 1);
});

test('a controlled client does not reload when saving its draft fails', async () => {
  const handlers = {};
  const errors = [];
  let reloads = 0;
  const serviceWorker = {
    controller: {},
    addEventListener: (type, handler) => { handlers[type] = handler; },
    register: async () => ({ update: async () => {} }),
  };
  const navigator = { serviceWorker, onLine: true };
  const window = {
    navigator,
    matchMedia: () => ({ matches: false }),
    addEventListener: () => {},
    setInterval: () => {},
    location: { reload: () => { reloads++; } },
  };
  const source = fs.readFileSync(path.join(root, 'js/pwa.js'), 'utf8')
    .replace(/export /g, '')
    .replace(/import\.meta\.url/g, "'https://example.test/js/pwa.js'");
  const context = {
    window, navigator, URL,
    document: { addEventListener: () => {} },
    console: { ...quietConsole, error: (...args) => errors.push(args) },
  };
  vm.runInNewContext(source + '\nglobalThis.init = initPwaLifecycle;', context);
  context.init(() => {}, async () => { throw new Error('storage error'); });
  handlers.controllerchange();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(reloads, 0);
  assert.equal(errors.length, 1);
  assert.match(errors[0][1].message, /storage error/);
});
