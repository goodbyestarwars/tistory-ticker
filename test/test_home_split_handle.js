const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
// 종목판·뉴스 폭 손잡이: 끌기, 저장, 한계, 두 번 눌러 초기화, 방향키.
const source = fs.readFileSync('js/home-widgets.js', 'utf8');
const block = source.slice(source.indexOf("  var SPLIT_KEY"), source.indexOf('  function applyState('));
function element(width) {
  const props = {}, events = {};
  return { props, events, attrs: {}, classList: { add() {}, remove() {} },
    style: { setProperty(k, v) { props[k] = v; }, removeProperty(k) { delete props[k]; } },
    setAttribute(k, v) { this.attrs[k] = v; }, removeAttribute(k) { delete this.attrs[k]; },
    addEventListener(type, fn) { events[type] = fn; }, setPointerCapture() {},
    getBoundingClientRect: () => ({ width: width() }) };
}
const store = {};
let handle, resized = 0;
const grid = element(() => 1000);
grid.appendChild = node => { handle = node; };
const news = element(() => parseFloat(grid.props['--home-news-width'] || '43') * 10);
const scope = { grid, registry: { 'economic-news': news, 'realtime-board': element(() => 0) },
  document: { createElement: () => element(() => 20) }, Event: class {}, global: { dispatchEvent() { resized++; } },
  safeStorageGet: key => store[key] || null, safeStorageSet: (key, value) => { store[key] = value; } };
vm.runInNewContext(block + ';mountSplitHandle();', scope);
const width = () => grid.props['--home-news-width'];
const at = x => ({ button: 0, clientX: x, pointerId: 1, preventDefault() {} });
assert.equal(width(), undefined, '저장값이 없으면 기본 폭');
handle.events.pointerdown(at(500)); handle.events.pointermove(at(400));
assert.equal(width(), '53%', '왼쪽으로 끌면 뉴스가 넓어진다');
assert.deepEqual(store, {}, '끄는 중에는 저장하지 않는다');
handle.events.pointerup(at(400)); handle.events.lostpointercapture(at(400));
assert.equal(store.home_news_width_pct_v1, '53'); assert.equal(resized, 1);
handle.events.pointerdown(at(0)); handle.events.pointermove(at(5000)); handle.events.pointerup(at(5000));
assert.equal(width(), '20%', '최소 비율');
handle.events.keydown({ key: 'ArrowLeft', preventDefault() {} });
assert.equal(width(), '22%');
handle.events.pointerdown(at(0)); handle.events.pointerup(at(0));
assert.equal(resized, 3, '누르기만 하면 저장하지 않는다');
handle.events.dblclick();
assert.equal(width(), undefined, '두 번 누르면 기본 폭'); assert.equal(store.home_news_width_pct_v1, '');

// 지수 창 높이 손잡이: 같은 부품으로 아래로 끌면 커지고, 한계·저장·초기화가 같다.
const ticker = { getBoundingClientRect: () => ({ height: 250 * (Number(grid.props['--home-ticker-size']) || 1) }) };
grid.querySelector = selector => selector === '[data-home-ticker]' ? ticker : null;
vm.runInNewContext(block + ';mountTickerHandle();', scope);
const size = () => grid.props['--home-ticker-size'];
const down = y => ({ button: 0, clientX: 0, clientY: y, pointerId: 1, preventDefault() {} });
assert.equal(size(), undefined, '저장값이 없으면 처음 크기');
handle.events.pointerdown(down(100)); handle.events.pointermove(down(200));
assert.equal(size(), '1.4', '100px 끌면 높이도 100px 커진다');
handle.events.pointermove(down(225)); assert.equal(size(), '1.5', '끄는 동안에도 처음 높이 기준이다');
handle.events.pointerup(down(225)); assert.equal(store.home_ticker_size_pct_v1, '150');
handle.events.pointerdown(down(0)); handle.events.pointermove(down(9000)); handle.events.pointerup(down(9000));
assert.equal(size(), '2.2', '최대 크기');
handle.events.keydown({ key: 'ArrowUp', preventDefault() {} }); assert.equal(size(), '2.15');
handle.events.dblclick(); assert.equal(size(), undefined, '두 번 누르면 처음 크기');
store.home_ticker_size_pct_v1 = '130'; vm.runInNewContext(block + ';mountTickerHandle();', scope);
assert.equal(size(), '1.3', '저장한 크기로 시작한다');
console.log('PASS home split handle');
