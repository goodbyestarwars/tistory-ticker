// node test/test_group_route.js - 메뉴 대분류 주소(/page/market?view=…)가 기존 화면과 같은 권한·화면으로 이어지는지 확인
const fs = require('fs'), vm = require('vm'), assert = require('assert'), path = require('path');
const read = (f) => fs.readFileSync(path.join(__dirname, '..', 'js', f), 'utf8');
const shell = read('skin-shell.js');
const start = shell.indexOf('/* NineRoute('), end = shell.indexOf('/* NineHttp: shared transport');
assert(start > 0 && end > start);
const routeSrc = shell.slice(start, end), gateSrc = read('access-gate.js');

function boot(pathname, search, withRoute) {
  const moved = [];
  const win = {
    location: { pathname, search: search || '', hash: '', origin: 'https://ghlee.tistory.com', replace: (u) => moved.push(u) },
    document: { documentElement: { classList: { add() {}, remove() {}, toggle() {}, contains: () => false } }, head: { appendChild() {} },
      addEventListener() {}, getElementById: () => null, createElement: () => ({ addEventListener() {} }) },
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} }, sessionStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    dispatchEvent() {}, CustomEvent: function () {}, AbortController, URL, URLSearchParams, Promise, setTimeout, clearTimeout, console,
    fetch: () => Promise.reject(new TypeError('network'))
  };
  win.window = win;
  win.history = { state: null, replaceState: (a, b, u) => { win.shown = u; } };
  if (withRoute) vm.runInNewContext(routeSrc, win);
  vm.runInNewContext(gateSrc, win);
  return { win, moved };
}
(async () => {
  const { win } = boot('/guestbook', '', true);
  const r = win.NineRoute.resolve, s = win.NineAccess.screenOf;
  [['?view=temp', '/page/market-temp', 'market-temp'], ['', '/page/market-temp', 'market-temp'], ['?view=map', '/page/market-temp', 'market-map'],
    ['?view=news', '/pages/main-news', 'news'], ['?view=index', '/pages/kospi-futures', 'indicators'], ['?view=index&tab=crypto', '/pages/kospi-futures', 'indicators-crypto'],
    ['?view=constructor', '/page/market-temp', 'market-temp'], ['?view=unknown', '/page/market-temp', 'market-temp']].forEach(([q, target, key]) => {
    ['/page/market', '/pages/market', '/page/market/'].forEach((p) => { assert.strictEqual(r(p, q), target, p + q); assert.strictEqual(s(p, q), key, p + q); });
  });
  // 대분류가 아닌 주소는 그대로 둔다
  ['/', '/page/market-temp', '/pages/kospi-futures', '/page/constructor', '/123', '/category/마켓 브리핑'].forEach((p) => assert.strictEqual(r(p, ''), p));
  // 옛 주소 → 새 주소: 매개변수 보존, 옮기지 않은 화면은 그대로
  const mod = win.NineRoute.modern;
  [['/page/market-temp', '', 'view=temp'], ['/pages/market-temp/', '?view=map', 'view=map'], ['/pages/main-news', '', 'view=news'], ['/pages/kospi-futures', '?tab=domestic&section=funds', 'view=index&tab=domestic&section=funds'],
    ['/pages/overnight-market', '', 'view=index&tab=global'], ['/page/overnight-market', '?tab=etf', 'view=index&tab=etf']].forEach(([p, q, want]) => {
    const next = mod(p, q); assert.strictEqual(next, '/page/market?' + want);
    const u = new URL(next, 'https://x.test'); // 옮긴 뒤에도 같은 권한이어야 한다
    assert.strictEqual(s(u.pathname, u.search), s(p, q), p + q);
  });
  [['/page/market-temp', '?view=stocks&heatmap=us'], ['/page/market', '?view=map'], ['/page/stock-search', ''], ['/', '']].forEach(([p, q]) => assert.strictEqual(mod(p, q), ''));
  assert(win.NineAccess.allowsHref('/page/market?view=news') && win.NineAccess.allowsHref('/page/market?view=index&tab=crypto'));
  assert(!win.NineAccess.allowsHref('/page/market?view=temp') && !win.NineAccess.allowsHref('/page/market?view=index'));
  // 서버 판정 실패·비로그인: 회원 화면은 대화방으로, 공개 화면은 그대로
  const wait = () => new Promise((ok) => setTimeout(ok, 30));
  let b = boot('/page/market', '?view=map', true); await wait(); assert.deepStrictEqual(b.moved, ['/guestbook']);
  b = boot('/page/market', '?view=news', true); await wait(); assert.deepStrictEqual(b.moved, []);
  b = boot('/page/market', '?view=news', false); await wait(); assert.deepStrictEqual(b.moved, ['/guestbook'], '대응표가 없으면 닫아 둔다');
  b = boot('/pages/kospi-futures', '?tab=fx', true); assert.strictEqual(b.win.shown, '/page/market?view=index&tab=fx');
  b = boot('/page/market-temp', '?view=stocks', true); assert.strictEqual(b.win.shown, undefined);
  console.log('group route tests passed');
})().catch((e) => { console.error(e); process.exit(1); });
