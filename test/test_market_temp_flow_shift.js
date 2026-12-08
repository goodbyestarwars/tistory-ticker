// 장중 흐름 변화 알림(flowShiftAlerts_) 단위 시험
const fs = require('fs'), vm = require('vm'), assert = require('assert');
const src = fs.readFileSync('js/market-temp.js', 'utf8').replace('global.MarketTemp = MarketTemp;', 'global.MarketTemp = MarketTemp; global.t={flowShiftAlerts_,flowShiftHtml_};');
const sb = { window: {}, document: { addEventListener() {}, querySelectorAll() { return []; }, querySelector() { return null; } }, console, setTimeout, clearTimeout, Promise, Date, Math, JSON };
sb.window = sb; sb.global = sb; sb.NineUI = { escapeHtml: s => String(s).replace(/[&<>"]/g, c => '&#' + c.charCodeAt(0) + ';') }; vm.runInNewContext(src, sb); const t = sb.t;
const row = (slot, frgn, orgn) => ({ slot, label: String(9 + Math.floor(slot / 2)).padStart(2, '0') + (slot % 2 ? ':30' : ':00'), frgn, orgn, ind: 0, asOf: '2026-12-05T1' + slot + ':10:00+09:00' });
const kospi = { state: 'ok', date: '2026-12-05', rows: [row(0, 500, 100), row(1, 900, 200), row(2, 300, 150), row(3, -650, 180)] };
let a = t.flowShiftAlerts_({ kospi }, '2026-12-05');
assert.equal(a.length, 1, '외국인 전환 1건');
assert.equal(a[0].text, '외국인 코스피 순매도 전환');
assert(a[0].sub.includes('+300억') && a[0].sub.includes('−650억'), a[0].sub);
assert.equal(a[0].tone, 'negative');
assert(a[0].sub.startsWith('12:10 '), '비교 시각은 슬롯 label(10:00)이 아닌 실제 관측 시각: ' + a[0].sub);
assert.equal(t.flowShiftAlerts_({ kospi }, '2026-12-04').length, 0, '오늘 자료가 아니면 없음');
// 잡음: 0 근처 부호 변화는 무시
const noise = { state: 'ok', date: '2026-12-05', rows: [row(0, 50, 10), row(1, -80, 20)] };
assert.equal(t.flowShiftAlerts_({ kospi: noise }, '2026-12-05').length, 0, '기준 미만 전환은 무시');
// 확대: 1시간 새 같은 방향 기준x3 이상
const kosdaq = { state: 'ok', date: '2026-12-05', rows: [row(0, -100, 0), row(1, -250, 0), row(2, -420, 0)] };
a = t.flowShiftAlerts_({ kosdaq }, '2026-12-05');
assert.equal(a.length, 1); assert.equal(a[0].text, '외국인 코스닥 매도 확대'); assert(a[0].sub.includes('−320억'), a[0].sub); assert(a[0].sub.startsWith('10:10 이후'), a[0].sub);
// 결측 행은 0으로 채우지 않음
const gap = { state: 'ok', date: '2026-12-05', rows: [row(0, null, null), row(1, -900, null)] };
assert.equal(t.flowShiftAlerts_({ kospi: gap }, '2026-12-05').length, 0);
assert.equal(t.flowShiftHtml_([], '10:00'), '');
assert(t.flowShiftHtml_(t.flowShiftAlerts_({ kospi }, '2026-12-05'), '10:35').includes('장중 흐름 변화'));
// 관측 시각이 없으면 슬롯 label로 대체
const noAsOf = { state: 'ok', date: '2026-12-05', rows: [{ label: '09:00', frgn: 500 }, { label: '09:30', frgn: -900 }] };
assert(t.flowShiftAlerts_({ kospi: noAsOf }, '2026-12-05')[0].sub.startsWith('09:00 '));
console.log('flow shift ok');
