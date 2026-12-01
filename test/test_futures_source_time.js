// 2026-11-30 "선물지수가 안맞아. 날짜도 지수도. 대시보드 선물도" 회귀.
// 네이버 주간선물은 약 20분 늦은 시계로 온다. 서버 수신 시각(updated_at)이 아니라 공급자 시각(source_at)·장 상태(source_status)로
// 시세 기준 시각을 표시하고, 현재 베이시스 짝맞춤과 오늘 종가 베이시스 포함 여부를 판정한다.
require('./helpers/common_runtime');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const source = fs.readFileSync('js/kospi-futures.js', 'utf8');
const fmtStart = source.indexOf('  function fmtPrice(v) {');
const fmtEnd = source.indexOf('  function escapeHtml(s)');
const start = source.indexOf('  // ---- 시장 베이시스(주간선물 - KOSPI200 현물)');
const end = source.indexOf('  function renderAll(container, items) {');
assert.ok(fmtStart > 0 && fmtEnd > fmtStart && start > 0 && end > start);
const context = {};
vm.createContext(context);
vm.runInContext(source.slice(fmtStart, fmtEnd) + source.slice(start, end)
  + '\nthis.api={basisNow,basisClosedRows,quoteAsOfText};', context);
const api = context.api;

// 15:50 KST 화면: 선물은 15:30 기준(20분 지연), 현물은 15:50 → 서버 수신 시각이 같아도 짝을 맞추지 않는다.
const now = Date.parse('2026-11-30T06:50:56Z');
const fut = { price: 808.2, updated_at: '2026-11-30T06:50:56Z', source_at: '2026-11-30T06:30:56Z', source_status: 'OPEN' };
const spot = { price: 810.01, updated_at: '2026-11-30T06:50:30Z', source_at: '2026-11-30T06:50:00Z' };
assert.equal(api.basisNow(fut, spot, now).reason, 'skew');
const nearNow = Date.parse('2026-11-30T06:31:30Z');
assert.equal(api.basisNow(fut, { price: 810, updated_at: '2026-11-30T06:31:20Z', source_at: '2026-11-30T06:31:00Z' }, nearNow).reason, undefined);
// 공급자 시각이 없는 이전 응답은 기존처럼 updated_at으로 비교한다.
assert.equal(api.basisNow({ price: 808, updated_at: '2026-11-30T06:50:00Z' }, { price: 810, updated_at: '2026-11-30T06:50:10Z' }, now).reason, undefined);

// 오늘 종가 베이시스: 공급자 장 상태가 오늘 CLOSE일 때만. 지연 시세가 아직 장중(OPEN)이면 16:00이어도 제외.
const rows = [{ date: '20261130' }, { date: '20261127' }];
const at1600 = Date.parse('2026-11-30T07:00:00Z');
assert.deepEqual(Array.from(api.basisClosedRows(rows, at1600, fut), r => r.date), ['20261127']);
const closed = Object.assign({}, fut, { source_at: '2026-11-30T06:34:59Z', source_status: 'CLOSE', updated_at: '2026-11-30T07:06:00Z' });
assert.deepEqual(Array.from(api.basisClosedRows(rows, Date.parse('2026-11-30T07:10:00Z'), closed), r => r.date), ['20261130', '20261127']);
// 어제의 CLOSE 상태로 오늘 행을 종가로 쓰지 않는다.
const yesterdayClose = Object.assign({}, closed, { source_at: '2026-11-27T06:34:59Z' });
assert.deepEqual(Array.from(api.basisClosedRows(rows, at1600, yesterdayClose), r => r.date), ['20261127']);
// 새 서버인데 상태가 비어 있으면 보수적으로 제외, 이전 서버 응답(필드 없음)은 기존 15:50 기준.
assert.deepEqual(Array.from(api.basisClosedRows(rows, at1600, Object.assign({}, fut, { source_status: null })), r => r.date), ['20261127']);
assert.deepEqual(Array.from(api.basisClosedRows(rows, at1600, { price: 808 }), r => r.date), ['20261130', '20261127']);

// 표 아래 기준 시각: 날짜·시각과 공급자/서버 시각을 구분해 쓴다.
let text = api.quoteAsOfText({ KOSPI200_DAY: fut, KOSPI200_NIGHT: { updated_at: '2026-11-27T20:59:00Z' } });
assert.ok(text.includes('네이버 시세 11.30 15:30 KST 기준') && text.includes('약 20분 늦은 시세') && text.includes('서버 저장 11.30 15:50 KST'), text);
assert.ok(text.includes('야간선물: KIS 마지막 수신 11.28 05:59 KST'), text);
text = api.quoteAsOfText({ KOSPI200_DAY: closed });
assert.ok(text.includes('네이버 장 마감 시세 · 마지막 체결 11.30 15:34 KST') && !text.includes('늦은 시세'), text);
assert.ok(api.quoteAsOfText({ KOSPI200_DAY: { updated_at: '2026-11-30T06:50:56Z' } }).includes('공급자 시각 미제공'));

// 홈 대시보드 주간선물 카드: 공급자 시각으로 신선도를 판정하고 문구에 표시한다.
const main = fs.readFileSync('js/skin-main.js', 'utf8');
const hs = main.indexOf('    function renderHomeDayFutures(item, failed) {');
const he = main.indexOf('    function renderHomeMetricCharts(bySymbol) {', hs);
assert.ok(hs > 0 && he > hs);
const shown = {}, freshSeen = [];
const render = new Function('dashboardSection', 'window', 'homeNum', 'homeKstTime', 'homeFresh', 'homeFill', 'homeFmt', 'homeTone',
  'renderHomeSessionChart', 'renderHomeFuturesHistory', main.slice(hs, he) + '\nreturn renderHomeDayFutures;')(
  { querySelector() { return { closest() { return null; }, querySelector() { return null; } }; } },
  { MarketHours: { krFutures() { return { phase: 'regular' }; }, isKrHoliday() { return false; } } },
  v => v == null || !isFinite(Number(v)) ? null : Number(v),
  v => { const d = new Date(Date.parse(v) + 9 * 3600000); return String(d.getUTCMonth() + 1).padStart(2, '0') + '.' + String(d.getUTCDate()).padStart(2, '0') + ' ' + String(d.getUTCHours()).padStart(2, '0') + ':' + String(d.getUTCMinutes()).padStart(2, '0') + ' KST'; },
  (item) => { freshSeen.push(item.updated_at); return false; },
  (root, attr, key, value) => { shown[key] = value; },
  (v, d) => Number(v).toFixed(d == null ? 2 : d),
  () => 'home-neutral',
  () => {}, () => {});
const realNow = Date.now;
Date.now = () => Date.parse('2026-11-30T06:51:00Z'); // 같은 날 15:51 KST 화면
render(Object.assign({ change: 51.05, change_rate: 6.74, high: 809.25, low: 768.45 }, fut), false);
assert.equal(freshSeen.pop(), fut.source_at, '신선도는 공급자 시각 기준');
assert.equal(shown.status, '시세 지연');
assert.ok(shown.time.startsWith('시세 기준 11.30 15:30 KST (네이버 지연 시세) · 서버 저장 11.30 15:50 KST · 위 고저가는 당일 전체'), shown.time);
render(Object.assign({ change: 51.05, change_rate: 6.74, high: 809.25, low: 768.45 }, closed), false);
assert.ok(shown.time.startsWith('장 마감 시세 · 마지막 체결 11.30 15:34 KST'), shown.time);
render({ price: 808.2, change: 51.05, change_rate: 6.74, updated_at: '2026-11-30T06:50:56Z' }, false);
assert.equal(freshSeen.pop(), '2026-11-30T06:50:56Z', '공급자 시각이 없으면 기존 서버 시각');
assert.ok(shown.time.startsWith('시세 갱신 11.30 15:50 KST'), shown.time);
// 2026-12-01 09:04 화면: 장이 열렸는데 원본 시각이 어제(마지막 체결 11.30 15:34)면 오늘 첫 시세 대기.
// 네이버가 새 거래일로 기준을 넘겨 0.00이 된 어제 종가를 오늘 시세처럼 보이지 않는다.
Date.now = () => Date.parse('2026-12-01T00:04:00Z');
render({ price: 808.2, change: 0, change_rate: 0, high: 809.25, low: 768.45, updated_at: '2026-11-30T22:59:00Z',
  source_at: '2026-11-30T06:34:59Z', source_status: 'CLOSE' }, false);
assert.equal(shown.status, '오늘 시세 대기');
assert.equal(shown.change, '-');
assert.equal(shown.high, '-');
assert.equal(shown.previous, '808.20');
assert.ok(shown.time.startsWith('전일 종가 · 마지막 체결 11.30 15:34 KST · 오늘 첫 시세 대기'), shown.time);
// 오늘 시세가 들어오면 다시 일반 표시.
render({ price: 826.9, change: 18.7, change_rate: 2.31, high: 827, low: 818, updated_at: '2026-12-01T00:06:00Z',
  source_at: '2026-11-30T23:45:45Z', source_status: 'OPEN' }, false);
assert.notEqual(shown.status, '오늘 시세 대기');
assert.ok(shown.time.startsWith('시세 기준 12.01 08:45 KST'), shown.time);
Date.now = realNow;

// 서버 계약: 공급자 시각·상태를 저장하고 /futures에 그대로 싣는다.
const py = fs.readFileSync('scripts/cloud-vm/domestic_futures.py', 'utf8');
assert.ok(py.includes("source_at=source_time(quote), source_status=quote.get('market_status')"));
const server = fs.readFileSync('scripts/cloud-vm/main.py', 'utf8');
assert.ok(server.includes("'source_at': p.get('source_at') if p else None") && server.includes("'source_status': p.get('source_status') if p else None"));
assert.ok(main.includes('js/kospi-futures.js?v=20261201-futures-1min'));
console.log('test_futures_source_time ok');
