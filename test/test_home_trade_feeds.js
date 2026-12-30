// 홈 종목판의 외국계 매매·VI 발동 탭과 새 VI 알림(js/home-trade-feeds.js).
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
const source = read('js/home-trade-feeds.js').replace('global.HomeTradeFeeds = {', 'global.__t = { foreignRow, viRow, freshVi, matches, money, view }; global.HomeTradeFeeds = {');
const events = {};
const window = {
  document: { addEventListener() {}, querySelector: () => null, body: null },
  NineUI: { escapeHtml: v => String(v).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])), loadStyle: () => Promise.resolve() },
  addEventListener: (name, fn) => { events[name] = fn; }
};
vm.runInNewContext(source, { window, setTimeout, clearTimeout });
const t = window.__t;

const row = { time: '15:30:18', code: '058470', name: '리노공업', member: '모간서울', qty: 28, price: 52300, rate: 0.58, memberNet: 15655, amountEst: 818756500 };
const buy = t.foreignRow(row);
assert.match(buy, /<td class="hrt-down"><\/td><td class="hrt-up">28<\/td>/, '매수는 매수 칸에만');
assert.match(buy, /\+15,655/); assert.match(buy, /\+8\.2억/); assert.match(buy, /code=058470/);
assert.match(t.foreignRow({ ...row, qty: -40 }), /<td class="hrt-down">40<\/td><td class="hrt-up"><\/td>/, '매도는 매도 칸에만');
const unknown = t.foreignRow({ time: '09:00:01', code: null, name: '<새이름>', member: null, qty: 1, price: null, rate: null, memberNet: null, amountEst: null });
assert.ok(!/href=/.test(unknown), '코드를 모르면 링크를 걸지 않는다');
assert.ok(!/<새이름>/.test(unknown) && !/>0</.test(unknown), '이름은 이스케이프하고 빈 값은 0이 아니다');
assert.equal(t.money(-12340000), '-1,234만');

const vi = (code, at, status) => ({ code, name: code, triggered_at: at, status });
const first = vi('000001', '2026-12-30T09:01:00+09:00', 'active');
assert.equal(t.freshVi({ vi_available: false }).length, 0);
assert.equal(t.freshVi({ vi_today: [first] }).length, 0, '처음 목록은 알리지 않는다');
const next = [first, vi('000002', '2026-12-30T09:05:00+09:00', 'active'), vi('000003', '2026-12-30T09:04:00+09:00', 'released')];
assert.deepEqual(Array.from(t.freshVi({ vi_today: next }), r => r.code), ['000002'], '새로 발동했고 아직 발동 중인 것만');
assert.equal(t.freshVi({ vi_today: next }).length, 0, '같은 VI는 한 번만');
assert.match(t.viRow(vi('000003', '2026-12-30T09:04:00+09:00', 'released')), /09:04:00/);

assert.equal(t.matches({ '삼성전자우': '005935', '삼성전자': '005930' }, '삼성전자')[0].code, '005930');
assert.equal(t.matches({ '삼성전자': '005930' }, '005930')[0].name, '삼성전자');

const main = read('js/skin-main.js'), board = read('js/home-realtime-table.js');
const order = main.slice(main.indexOf("panelWants('market', 'disclosures', 'summary') ? loadHomeScript(HOME_WEEKLY"));
assert.ok(order.indexOf('HOME_ECONOMIC_NEWS_SCRIPT_URL') < order.indexOf('HOME_TRADE_FEEDS_SCRIPT_URL'), '뒤 모듈의 순번(modules[3]=뉴스)을 밀지 않는다');
assert.match(main, /new CustomEvent\('home-vi-data'/);
const us = board.slice(board.indexOf('var US_TABS'), board.indexOf('];', board.indexOf('var US_TABS')));
assert.ok(!/foreign|'vi'/.test(us), '미국 종목판에는 두지 않는다');
const css = read('css/home-trade-feeds.css');
assert.match(css, /\.hft-alerts \{ position: fixed; top: \d+px; right: \d+px;/, 'VI 알림은 오른쪽 위');
assert.ok(!/\.hft-alerts \{[^}]*bottom:/.test(css));
assert.match(main, /us: \['NASDAQ_INDEX'[^\]]*'KOSPI200_NIGHT'/, '미국증시 지수 줄에 야간선물');
console.log('home trade feeds tests passed');
