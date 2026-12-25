// 홈 실시간 종목판 표: MY 관심종목 표와 같은 열, 머리글 정렬, 회전율 계산(2026-12-26).
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const source = fs.readFileSync(path.join(__dirname, '../js/home-realtime-table.js'), 'utf8');
const cut = (from, to) => source.slice(source.indexOf(from), source.indexOf(to, source.indexOf(from)));
const state = { market: 'domestic', active: 'tradeAmount', sort: null };
const context = {
  state, week52Cache: { NVDA: { week52_high: 212 } }, renderRows() {}, global: {}, document: {},
  number: value => Number.isFinite(Number(value)) ? Number(value) : null,
  localizedUsName: item => item.name, industryFor: item => item.industry || '', usSectorFor: () => '반도체',
  escapeHtml: String
};
vm.createContext(context);
vm.runInContext(cut('  var TABLE_COLUMNS', '  var INDUSTRY_COLUMNS') + cut('  function columnsForMarket()', '  function tableColspan()')
  + cut('  function amountTurnoverOf(', '  function rowHtml(') + cut('  var SORT_TEXT', '  function renderTableHead('), context);

const my = fs.readFileSync(path.join(__dirname, '../js/my-dashboard.js'), 'utf8');
const myLabels = [...my.slice(my.indexOf('var SORT_COLUMNS'), my.indexOf('function sortedItems')).matchAll(/label: '([^']+)'/g)].map(m => m[1]);
const labels = () => Array.from(context.columnsForActive(), column => column[1]);
assert.deepEqual(labels(), myLabels, '국내 열은 MY 표와 같다');
state.market = 'us';
assert.deepEqual(labels(), myLabels, '미국 열도 MY 표와 같다');
state.market = 'domestic';
state.active = 'amountTurnover';
assert.equal(labels()[2], '거래대금회전율');
assert.equal(labels().filter(label => label === '거래대금회전율').length, 1, '순위 기준 열이 겹치지 않는다');
state.active = 'tradeAmount';

assert.equal(context.amountTurnoverOf({ trade_amount: 1e10, market_cap: 1000 }), 10, '국내 시총은 억원');
assert.equal(context.amountTurnoverOf({ trade_amount: 1e9, market_cap: 100000, currency: 'USD' }), 1, '미국 시총은 백만 달러');
assert.equal(context.amountTurnoverOf({ trade_amount: 1e9, market_cap: 0 }), null, '시총 미수신은 계산하지 않는다');
assert.equal(context.amountTurnoverOf({ amount_turnover_rate: 3.3, trade_amount: 1, market_cap: 1 }), 3.3, '응답 값이 우선');

const rows = [{ code: 'A', name: '나', change_rate: 1 }, { code: 'B', name: '가', change_rate: null }, { code: 'C', name: '다', change_rate: -3 }];
const order = () => Array.from(context.sortedRows(rows), entry => entry.item.code + entry.rank).join();
assert.equal(order(), 'A1,B2,C3');
context.toggleSort('falling'); assert.equal(order(), 'C3,A1,B2', '많이 내린 순, 값 없는 종목은 아래, 순위 번호는 그대로');
context.toggleSort('falling'); assert.equal(order(), 'A1,C3,B2');
context.toggleSort('falling'); assert.equal(order(), 'A1,B2,C3', '세 번째는 원래 순위');
context.toggleSort('stock'); assert.equal(order(), 'B2,A1,C3', '종목은 가나다순부터');
assert.match(context.headHtml(), /data-field="stock" aria-sort="ascending"/);
assert.equal(context.sortValue({ code: 'US:NVDA', symbol: 'NVDA' }, 'week52High'), 212, '나중에 채운 52주 값도 정렬에 쓴다');
console.log('PASS home board table columns, turnover and header sort');
