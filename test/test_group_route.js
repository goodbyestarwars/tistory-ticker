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
  // 시장 이야기: 이야기 아래 주소지만 글 목록 화면·권한은 티스토리 카테고리와 같다. 나머지 이야기는 건드리지 않는다.
  ['/page/story', '/pages/story', '/page/story/'].forEach((p) => {
    assert.strictEqual(r(p, '?view=briefing&page=2'), '/category/마켓 브리핑'); assert.strictEqual(s(p, '?view=briefing'), 'briefing');
    ['', '?view=economy-story', '?view=constructor'].forEach((q) => { assert.strictEqual(r(p, q), '/page/story'.replace('/page', p.slice(0, p.indexOf('/', 1)))); assert.strictEqual(s(p, q), 'stories'); });
  });
  assert.strictEqual(s('/category/마켓 브리핑', ''), 'briefing');
  assert(!fs.existsSync(path.join(__dirname, '..', 'learn', 'briefing.html')), 'learn/briefing.html은 시장 이야기 주소와 겹친다');
  ['skin-menu.js', 'home-editorial.js', 'home-mobile-tabs.js', 'skin-main.js'].forEach((f) => { assert(read(f).includes('/page/story?view=briefing'), f); assert(!/href="\/category\/마켓 브리핑"|href: '\/category\/마켓 브리핑'/.test(read(f)), f); });
  // 옛 주소 → 새 주소: 매개변수 보존, 옮기지 않은 화면은 그대로
  const mod = win.NineRoute.modern;
  [['/page/market-temp', '', 'view=temp'], ['/pages/market-temp/', '?view=map', 'view=map'], ['/pages/main-news', '', 'view=news'], ['/pages/kospi-futures', '?tab=domestic&section=funds', 'view=index&tab=domestic&section=funds'],
    ['/pages/overnight-market', '', 'view=index&tab=global'], ['/page/overnight-market', '?tab=etf', 'view=index&tab=etf']].forEach(([p, q, want]) => {
    const next = mod(p, q); assert.strictEqual(next, '/page/market?' + want);
    const u = new URL(next, 'https://x.test'); // 옮긴 뒤에도 같은 권한이어야 한다
    assert.strictEqual(s(u.pathname, u.search), s(p, q), p + q);
  });
  [['/page/market-temp', '?view=stocks&heatmap=us', '/page/stock?view=top&heatmap=us'], ['/page/foreign-flow', '?code=005930&name=a', '/page/stock?view=analysis&code=005930&name=a'], ['/page/pattern-scan', '', '/page/stock?view=scanner'],
    ['/page/pattern-scan', '?view=auto', '/page/stock?view=scanner&menu=auto'], ['/pages/strategy-search/', '', '/page/stock?view=strategy'], ['/page/stock-search', '?tool=index-compare', '/page/stock?view=compare'],
    ['/page/stock-search', '?market=us', '/page/stock?view=quote&market=us'], ['/page/stock-search', '?tool=independent-chart&popup=1&code=005930', '/page/tools?view=chart&popup=1&code=005930'],
    ['/page/auto-trader', '?order=buy&code=005930', '/page/admin?view=account&order=buy&code=005930'], ['/page/auto-trader', '?view=site-colors', '/page/admin?view=colors'], ['/page/auto-trader', '?view=system-health', '/page/admin?view=system'],
    ['/page/auto-trader', '?view=system-health&tab=clean', '/page/admin?view=system&tab=clean']].forEach(([p, q, want]) => {
    assert.strictEqual(mod(p, q), want, p + q);
    const u = new URL(want, 'https://x.test');
    assert.strictEqual(s(u.pathname, u.search), s(p, q), p + q);
    const before = new URLSearchParams(q), after = win.NineRoute.query(u.pathname, u.search); // 화면이 읽는 매개변수도 같아야 한다
    before.sort(); after.sort(); assert.strictEqual(after.toString(), before.toString(), p + q);
  });
  [['/page/market', '?view=map'], ['/page/stock', ''], ['/page/auto-trader', '?view=lab-data'], ['/page/watchlist', ''], ['/', '']].forEach(([p, q]) => assert.strictEqual(mod(p, q), ''));
  // 하단 안내 문서: 주소는 admin이지만 비회원도 읽는다. 모르는 view와 실제 관리자 화면은 그대로 막힌다.
  [['terms', 'legal/terms.html'], ['privacy', 'legal/privacy.html'], ['license', 'legal/opensource-license.html'], ['release', 'release-notes.html'], ['guide', 'legal/guide.html']].forEach(([view, file]) => {
    assert(fs.existsSync(path.join(__dirname, '..', file)), file);
    assert.strictEqual(win.NineRoute.fileUrl(file), '/page/admin?view=' + view);
    assert(shell.includes('<a' + (view === 'guide' ? ' class="site-footer-guide"' : '') + ' href="/page/admin?view=' + view + '">'), view);
    const b = boot('/page/admin', '?view=' + view, true).win;
    assert.strictEqual(b.NineRoute.file(), file);
    assert.strictEqual(b.NineAccess.screenOf('/page/admin', '?view=' + view), '');
    assert.strictEqual(b.NineAccess.allowsHref('/page/admin?view=' + view), true);
  });
  ['', '?view=account', '?view=system', '?view=colors', '?view=toString', '?view=nope'].forEach((q) => {
    const b = boot('/page/admin', q, true).win;
    assert.strictEqual(b.NineRoute.file(), '', q);
    assert.strictEqual(b.NineAccess.allowsHref('/page/admin' + q), false, q);
  });
  // 종목·투자도구·관리자(3단계): 새 주소 → 기존 화면·권한·매개변수
  const query = win.NineRoute.query;
  [['/page/stock', '', '/page/market-temp', 'view=stocks', 'stocks'], ['/page/stock', '?view=top&heatmap=us', '/page/market-temp', 'heatmap=us&view=stocks', 'stocks'],
    ['/page/stock', '?view=analysis&code=005930', '/page/foreign-flow', 'code=005930', 'analysis'], ['/page/stock', '?view=scanner', '/page/pattern-scan', '', 'scanner'],
    ['/page/stock', '?view=scanner&menu=auto', '/page/pattern-scan', 'view=auto', 'scanner'], ['/page/stock', '?view=strategy', '/page/strategy-search', '', 'strategy'],
    ['/page/stock', '?view=compare', '/page/stock-search', 'tool=index-compare', 'stock-search'], ['/page/stock', '?view=quote&code=US:AAPL', '/page/stock-search', 'code=US%3AAAPL', 'stock-search'],
    ['/page/stock', '?view=quote&tool=independent-chart', '/page/stock-search', '', 'stock-search'],
    ['/page/tools', '?view=chart&popup=1&code=005930', '/page/stock-search', 'popup=1&code=005930&tool=independent-chart', 'chart'],
    ['/page/admin', '', '/page/auto-trader', '', 'autotrader'], ['/page/admin', '?view=system', '/page/auto-trader', 'view=system-health', '@admin'], ['/page/admin', '?view=colors', '/page/auto-trader', 'view=site-colors', '@admin'],
    ['/page/admin', '?view=system&tab=detail', '/page/auto-trader', 'view=system-health', '@admin'], ['/page/admin', '?view=system&tab=clean', '/page/auto-trader', 'tab=clean&view=system-health', '@admin']]
    .forEach(([p, q, target, want, key]) => { assert.strictEqual(r(p, q), target, p + q); assert.strictEqual(query(p, q).toString(), want, p + q); assert.strictEqual(s(p, q), key, p + q); });
  assert.strictEqual(query('/page/stock-search', '?tool=index-compare').toString(), 'tool=index-compare');
  assert.strictEqual(win.NineRoute.modern('/page/auto-trader', '?view=system-map'), '/page/admin?view=system'); // 2026-12-28 없앤 구성도의 옛 주소는 상세 표로
  ['/page/stock?view=analysis', '/page/stock?view=scanner', '/page/tools', '/page/admin', '/page/admin?view=system', '/page/admin?view=colors'].forEach((h) => assert(!win.NineAccess.allowsHref(h), h));
  // 화면 안 탭 전환: 새 주소에서는 새 형식으로, 옛 주소에서는 옛 형식으로 남긴다
  const put = (p, q, set) => { const t = boot(p, q, true); const u = t.win.NineRoute.query(); set(u); t.win.NineRoute.writeQuery(u); return t.win.shown; };
  assert.strictEqual(put('/page/stock', '?view=scanner', (u) => u.set('view', 'auto')), '/page/stock?view=scanner&menu=auto');
  assert.strictEqual(put('/page/stock', '?view=scanner&menu=auto', (u) => u.delete('view')), '/page/stock?view=scanner');
  assert.strictEqual(put('/page/admin', '?view=system', (u) => { u.set('view', 'system-health'); u.set('tab', 'clean'); }), '/page/admin?view=system&tab=clean');
  assert.strictEqual(put('/page/admin', '?view=system&tab=detail', (u) => u.set('view', 'system-health')), '/page/admin?view=system');
  for (const p of ['/page/stock', '/page/tools', '/page/admin']) {
    let g = boot(p, '', true); await new Promise((ok) => setTimeout(ok, 30)); assert.deepStrictEqual(g.moved, ['/guestbook'], p);
    g = boot(p, '', false); await new Promise((ok) => setTimeout(ok, 30)); assert.deepStrictEqual(g.moved, ['/guestbook'], p + ' 대응표 없음');
  }
  assert(win.NineAccess.allowsHref('/page/market?view=news') && win.NineAccess.allowsHref('/page/market?view=index&tab=crypto'));
  assert(!win.NineAccess.allowsHref('/page/market?view=temp') && !win.NineAccess.allowsHref('/page/market?view=index'));
  // 서버 판정 실패·비로그인: 회원 화면은 대화방으로, 공개 화면은 그대로
  const wait = () => new Promise((ok) => setTimeout(ok, 30));
  let b = boot('/page/market', '?view=map', true); await wait(); assert.deepStrictEqual(b.moved, ['/guestbook']);
  b = boot('/page/market', '?view=news', true); await wait(); assert.deepStrictEqual(b.moved, []);
  b = boot('/page/market', '?view=news', false); await wait(); assert.deepStrictEqual(b.moved, ['/guestbook'], '대응표가 없으면 닫아 둔다');
  b = boot('/pages/kospi-futures', '?tab=fx', true); assert.strictEqual(b.win.shown, '/page/market?view=index&tab=fx');
  b = boot('/page/market-temp', '?view=stocks', true); assert.strictEqual(b.win.shown, '/page/stock?view=top');
  console.log('group route tests passed');
})().catch((e) => { console.error(e); process.exit(1); });
