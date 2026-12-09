const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { execFileSync } = require('node:child_process');

const root = path.join(__dirname, '..');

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
      open: async () => ({ addAll: async (assets) => { cachedAssets = assets; } }),
      match: async (url) => url === scope + 'index.html' ? 'offline page' : undefined,
    };
    vm.runInNewContext(fs.readFileSync(path.join(root, 'sw.js'), 'utf8'), {
      self, caches, URL, Notification, console: { warn: () => {} },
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

    handlers.push({
      data: { json: () => ({ url: '?from=push' }) },
      waitUntil: (promise) => { pending = promise; },
    });
    await pending;
    assert.equal(notification.options.data.url, scope + '?from=push');
    assert.equal(notification.options.icon, scope + 'img/pwa-192x192.png');
    assert.equal(notification.options.navigate, scope + '?from=push');
    assert.equal(notification.options.actions, undefined);

    async function click(action) {
      pending = undefined;
      handlers.notificationclick({
        action,
        notification: { close: () => { closeCount++; }, data: notification.options.data },
        waitUntil: (promise) => { pending = promise; },
      });
      if (pending) await pending;
    }

    await click('');
    assert.equal(openedUrl, scope + '?from=push');
    assert.equal(openedWindowFocused, true);

    Notification.maxActions = 1;
    handlers.push({ waitUntil: (promise) => { pending = promise; } });
    await pending;
    assert.equal(notification.options.navigate, scope + '?from=push');
    assert.equal(notification.options.actions, undefined);

    Notification.maxActions = 2;
    handlers.push({ waitUntil: (promise) => { pending = promise; } });
    await pending;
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
    assert.equal(pending, undefined);

    availableClients = [{
      url: scope,
      focus: async () => { throw new Error('focus failed'); },
      postMessage: () => { throw new Error('must not send message'); },
    }];
    await click('open');
    assert.equal(openCount, 2);
    assert.equal(openedUrl, scope + '?from=push');
  });
}

test('push form opening clears the draft for direct and existing clients', async () => {
  const emptyDraft = { activity: '', note: '', has_user_input: false };
  let storedDraft = { activity: 'unsaved', note: 'note', has_user_input: true };
  let messageCallback;
  let replacedUrl;
  let failClear = false;
  const context = {
    URL, URLSearchParams, console: { error: () => {} },
    createEmptyDraft: () => ({ ...emptyDraft }),
    detectPushCapabilities: () => ({}),
    ensureDeviceIdentity: async () => ({}),
    getScheduleConfig: async () => ({ push_enabled: false }),
    getDraft: async () => storedDraft,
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
    transaction: () => ({
      objectStore: () => ({
        put: (value) => {
          const request = {};
          finishSave = () => { stored = value; request.onsuccess(); };
          return request;
        },
        delete: () => {
          const request = {};
          queueMicrotask(() => { stored = undefined; request.onsuccess(); });
          return request;
        },
      }),
    }),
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
