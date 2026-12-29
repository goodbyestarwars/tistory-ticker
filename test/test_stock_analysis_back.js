// 종목분석 뒤로 가기(2026-12-30): 방문 기록 남기기, 뒤로 버튼의 갈 곳, 목록 복원.
const assert = require('assert');
const fs = require('fs');
const src = fs.readFileSync('js/foreign-flow.js', 'utf8').replace(/\r\n/g, '\n');
const part = src.slice(src.indexOf("  var shownCode = '';"), src.indexOf('  function buildShell() {'));
assert(part.length > 500);

function screen(start, referrer, framed) {
  const base = 'https://example.test';
  const stack = [{ url: start, state: null }]; let at = 0, popstate;
  const location = { get href() { return base + stack[at].url; }, get search() { return new URL(this.href).search; }, host: 'example.test' };
  const els = { '#ffResult': { innerHTML: 'x' }, '#ffInput': { value: '' }, '#ffSigWrap': { hidden: true } };
  const log = { searched: [], scrolled: null, left: 0 };
  const g = {
    scrollY: 0, addEventListener: (n, f) => { popstate = f; }, requestAnimationFrame: f => f(), scrollTo: o => { log.scrolled = o.top; },
    history: {
      get length() { return stack.length + (referrer ? 1 : 0); }, get state() { return stack[at].state; },
      replaceState: s => { stack[at].state = s; },
      pushState: (s, t, url) => { stack.length = at + 1; stack.push({ url, state: s }); at++; },
      back: () => { if (at) { at--; popstate({ state: stack[at].state }); } else log.left++; }
    }
  };
  g.top = framed ? {} : g;
  const api = new Function('global', 'location', 'document', 'log', `var searchRequestSeq = 0;
    function destroyLwChart() {} function stopQuotePolling() {}
    function search(c, code, fromHistory) { shownCode = code; log.searched.push([code, fromHistory]); }
    ${part}
    return { recordStock, goBack, wireHistory, open: r => { shownCode = r.code; recordStock(r); } };`)(g, location, { referrer: referrer || '' }, log);
  const box = { querySelector: s => els[s] };
  api.wireHistory(box);
  return { ...api, box, els, log, g, url: () => stack[at].url, size: () => stack.length };
}
const A = { code: '399720', name: '가온칩스' }, B = { code: '005930', name: '삼성전자' };

// 목록 → A → B → 뒤로(A) → 뒤로(목록, 스크롤 복원)
let s = screen('/page/stock?view=analysis');
s.g.scrollY = 840; s.open(A);
assert(s.url().startsWith('/page/stock?view=analysis&code=399720&name='));
s.open(A); assert.strictEqual(s.size(), 2, '같은 종목 재조회는 기록을 늘리지 않는다');
s.open(B); s.goBack(s.box);
assert.deepStrictEqual(s.log.searched, [['399720', true]]);
assert.strictEqual(s.els['#ffInput'].value, '가온칩스');
s.goBack(s.box);
assert.strictEqual(s.url(), '/page/stock?view=analysis');
assert.strictEqual(s.els['#ffSigWrap'].hidden, false);
assert.strictEqual(s.els['#ffResult'].innerHTML, '');
assert.strictEqual(s.log.scrolled, 840);

// 새 탭·직접 주소: 돌아갈 곳이 없으면 목록
s = screen('/page/stock?view=analysis&code=399720&name=a'); s.goBack(s.box);
assert.strictEqual(s.url(), '/page/stock?view=analysis'); assert.strictEqual(s.els['#ffSigWrap'].hidden, false);
// 사이트 안 다른 화면에서 왔으면 그 화면으로, 외부에서 왔거나 안쪽 창이면 목록
s = screen('/page/stock?view=analysis&code=399720', 'https://example.test/page/stock?view=scanner'); s.goBack(s.box);
assert.strictEqual(s.log.left, 1);
s = screen('/page/stock?view=analysis&code=399720', 'https://other.test/'); s.goBack(s.box); assert.strictEqual(s.log.left, 0);
s = screen('/page/stock?view=analysis&code=399720', 'https://example.test/', true); s.goBack(s.box); assert.strictEqual(s.log.left, 0);
assert(src.includes("BACK_BUTTON + '<a class=\"ff-back-chart\" href="));
console.log('stock analysis back ok');
