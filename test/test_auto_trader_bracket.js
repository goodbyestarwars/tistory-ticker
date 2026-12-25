/* 손절·익절 예약 화면(js/auto-trader.js) - 실행: node test/test_auto_trader_bracket.js */
const fs = require('fs'), vm = require('vm'), assert = require('assert');
const src = fs.readFileSync('js/auto-trader.js', 'utf8');
function grab(marker) {
  const i = src.indexOf(marker); assert.ok(i >= 0, marker);
  let d = 0, j = src.indexOf('{', i);
  for (; j < src.length; j++) { if (src[j] === '{') d++; if (src[j] === '}') { d--; if (d === 0) break; } }
  return src.slice(i, j + 1);
}
const sb = {};
vm.runInNewContext([src.match(/ {2}var BRACKET_LABEL = .*\n/)[0], 'var GRANT = true;',
  'function esc(v) { return String(v); } function pct(v) { return v.toFixed(2) + "%"; } function fmtPrice(v) { return String(v); } function fmtWon(v) { return String(v); }',
  'function actName(b) { return b.code; } function orderLocked() { return false; } function canOrderOn(e) { return !e || GRANT; }',
  grab('  function bracketRows'), grab('  function bracketTableHtml'), grab('  function bracketError'),
  'this.table = bracketTableHtml; this.error = bracketError; this.grant = function (v) { GRANT = v; };'].join('\n'), sb);
assert.strictEqual(sb.error(950, 1100, 1000), '');
assert.strictEqual(sb.error(950, 0, 1000), '');
assert.strictEqual(sb.error(1050, 1100, 0), '', '체결 뒤에는 매수가 위로 손절가를 올릴 수 있다');
[[1000, 0, 1000], [0, 1000, 1000], [1100, 1050, 0], [950.5, 0, 1000], [-1, 0, 1000]].forEach((a) => assert.ok(sb.error(...a), String(a)));
const row = (o) => Object.assign({ acct: '', code: '005930', qty: 10, price: 1000, stop: 950, take: 1100, filled: 0, state: 'WAIT', note: '' }, o);
const c = { brackets: [row(), row({ acct: 'ISA', code: '000660', state: 'ACTIVE', filled: 4 }), row({ code: '035420', state: 'SENT' }), row({ code: '068270', state: 'HALT', note: '확인' })] };
const main = sb.table(c, null), isa = sb.table(c, { label: 'ISA' });
assert.ok(main.includes('체결 대기') && !main.includes('000660'), '다른 계좌의 예약은 섞이지 않는다');
assert.strictEqual((main.match(/data-bracket-edit/g) || []).length, 1, '매도 중·중지 상태는 변경 불가');
assert.strictEqual((main.match(/data-bracket-clear/g) || []).length, 2);
assert.ok(isa.includes('감시 중') && isa.includes('4/10') && !isa.includes('주문 허용이 꺼져'));
sb.grant(false);
assert.ok(sb.table(c, { label: 'ISA' }).includes('주문 허용이 꺼져'));
assert.strictEqual(sb.table({}, null), '');
console.log('bracket UI OK');
