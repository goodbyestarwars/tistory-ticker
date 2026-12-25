'use strict';
// MY 관심종목 표: 종목명·현재가가 등락률 부호에 맞는 색 클래스를 갖고, 실시간 갱신에서도 바뀌는지 확인한다.
require('./helpers/common_runtime');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const list = [{ code: '005930', name: '삼성전자' }];
const window = { addEventListener() {}, Watchlist: { getList: () => list } };
const document = {
  readyState: 'loading', addEventListener() {},
  createElement() {
    return { set innerHTML(html) { const m = html.match(/^<td(?: class="([^"]*)")?[^>]*>([\s\S]*)<\/td>$/); this.firstChild = { className: m[1] || '', innerHTML: m[2] }; } };
  }
};
const context = vm.createContext({ window, document });
vm.runInContext(fs.readFileSync('js/stock-icon.js', 'utf8'), context);
vm.runInContext(fs.readFileSync('js/my-dashboard.js', 'utf8').replace(
  '  function number(value, fallback) {',
  '  global.toneTest = { rows: watchlistRows, apply: applyWatchlistQuote, set: function (m, q) { mount = m; state.quotes = q; } };\n  function number(value, fallback) {'), context);
const t = window.toneTest;
const tone = (rate) => {
  t.set(null, { '005930': { price: 183800, changeRate: rate } });
  const html = t.rows(list);
  return [html.match(/<strong class="([^"]*)">삼성전자/)[1], html.match(/<td class="([^"]*)">183,800/)[1]];
};
assert.deepEqual(tone(1.66), ['is-up', 'is-up']);
assert.deepEqual(tone('-0.25'), ['is-down', 'is-down']);
assert.deepEqual(tone(0), ['', '']);
assert.deepEqual(tone(null), ['', '']);

const nameEl = { className: 'is-up' };
const cells = Array.from({ length: 10 }, () => ({ className: '', innerHTML: '' }));
const row = { querySelector: (s) => (s === '.my-watchlist-name strong' ? nameEl : null), querySelectorAll: () => cells };
t.set({ querySelector: () => row }, { '005930': { price: 183800, changeRate: 1.66 } });
t.apply('005930', { price: 180000, changeRate: -0.44 });
assert.equal(nameEl.className, 'is-down');
assert.equal(cells[0].className, 'is-down');
t.apply('005930', { price: 180800, changeRate: 0 });
assert.equal(nameEl.className, '');
assert.equal(cells[0].className, '');
console.log('MY quote tone: name and price follow the change rate');
