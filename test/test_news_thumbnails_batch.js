// news-thumbnails.js: visible articles are looked up in batches, with a per-article fallback.
'use strict';
const fs = require('fs');
const path = require('path');
const assert = require('assert');
const vm = require('vm');

const source = fs.readFileSync(path.join(__dirname, '..', 'js', 'news-thumbnails.js'), 'utf8');

function run(batchWorks) {
  const calls = [];
  const rows = Array.from({ length: 9 }, (_, i) => {
    const attrs = { href: 'https://news.example/a' + i };
    return {
      isConnected: true, classList: { add() {}, contains() { return false; } },
      getAttribute: (k) => attrs[k] || null, querySelector: () => null,
      firstChild: null, appendChild() {}, attached: 0,
    };
  });
  const sandbox = {
    URL, setTimeout, Promise, Map, Set, WeakSet, JSON, Array, Date, encodeURIComponent,
    sessionStorage: { getItem: () => null, setItem() {} },
    document: { querySelectorAll: () => rows, documentElement: {}, createElement: () => ({ appendChild() {}, classList: { add() {} } }) },
    MutationObserver: function () { this.observe = () => {}; },
    Image: function () { const img = this; setTimeout(() => img.onload && img.onload(), 0); },
    NineUI: { safeUrl: (u) => (/^https?:\/\//.test(u || '') ? u : ''), loadStyle: () => Promise.resolve() },
    NineHttp: {
      json(url) {
        calls.push(url);
        if (url.includes('/news-images?')) {
          if (!batchWorks) return Promise.reject(new Error('404'));
          const urls = url.split('?')[1].split('&').map((p) => decodeURIComponent(p.slice(2)));
          return Promise.resolve({ success: true, data: { items: urls.map((u) => ({ url: u, image: u + '.jpg', status: 'ok' })) } });
        }
        const u = decodeURIComponent(url.split('url=')[1]);
        return Promise.resolve({ success: true, data: { image: u + '.jpg', status: 'ok' } });
      },
    },
  };
  sandbox.window = sandbox;
  vm.runInNewContext(source, sandbox);
  return new Promise((resolve) => setTimeout(() => resolve(calls), 300));
}

(async () => {
  const batched = await run(true);
  const batchCalls = batched.filter((u) => u.includes('/news-images?'));
  assert.strictEqual(batched.length, batchCalls.length, 'no per-article requests when batch works');
  assert.deepStrictEqual(batchCalls.map((u) => u.split('&').length), [6, 3], '9 articles -> 6 + 3');

  const fallback = await run(false);
  const singles = fallback.filter((u) => u.includes('/news-image?url='));
  assert.strictEqual(new Set(singles).size, 9, 'every article falls back to the single route once');
  console.log('news thumbnails batch: ok');
})().catch((e) => { console.error(e); process.exit(1); });
