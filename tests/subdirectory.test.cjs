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
        matchAll: async () => [],
        openWindow: async (url) => {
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
      self, caches, URL, fetch: async () => { throw new Error('offline'); },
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

    handlers.notificationclick({
      notification: { close: () => {}, data: notification.options.data },
      waitUntil: (promise) => { pending = promise; },
    });
    await pending;
    assert.equal(openedUrl, scope + '?from=push');
    assert.equal(openedWindowFocused, true);
  });
}
