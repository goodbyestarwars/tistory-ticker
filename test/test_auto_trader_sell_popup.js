/* 매도 주문 창(?order=sell)의 보유 정보 표시(js/auto-trader.js) - 실행: node test/test_auto_trader_sell_popup.js
   2026-12-21: 읽기 전용(주문 허용 전) 계좌여도 보유·매도가능·현재가·매입가·손익률·묶임이 보여야 한다. */
const fs = require('fs'), vm = require('vm'), assert = require('assert');
const src = fs.readFileSync('js/auto-trader.js', 'utf8');
function grab(marker) {
  const i = src.indexOf(marker); assert.ok(i >= 0, marker);
  let d = 0, j = src.indexOf('{', i);
  for (; j < src.length; j++) { if (src[j] === '{') d++; if (src[j] === '}') { d--; if (d === 0) break; } }
  return src.slice(i, j + 1);
}
const shell = fs.readFileSync('js/skin-shell.js', 'utf8'), g = {};
vm.runInNewContext(shell.slice(shell.indexOf('/* NineUI:'), shell.indexOf('/* End NineUI */')), { window: g, document: {} });
const code = [grab('  function esc('), grab('  function fmtPrice'), grab('  function fmtWon'), grab('  function orderPopupHtml'),
  'var orderMode = { side: "sell", code: "005930", name: "삼성전자" }; var CAPS = []; var GRANT = false;',
  'function selectedExtra(c) { return c.extra || null; }', 'function acctAsOf() { return "12:00"; }', 'function permBarHtml(e) { return e ? "<perm>" : ""; }',
  'function canOrderOn(e) { return GRANT; }', 'function buyFormOn(e) { return !e || CAPS.indexOf("extra-account-orders-v1") >= 0; }', 'function capOn(n) { return CAPS.indexOf(n) >= 0; }', 'function orderLocked() { return false; }',
  'function orderFormHtml() { return "<form>"; }', 'function orderStatusHtml() { return ""; }',
  'this.f = { run: function (c, side, grant, caps) { orderMode.side = side; GRANT = grant; CAPS = caps; return orderPopupHtml(c); } };'].join('\n');
const sb = { global: g, Number, String, Array, Object, Math };
vm.runInNewContext(code, sb);
const strip = (h) => h.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
const hold = { code: '005930', name: '삼성전자', qty: 12, sellable: 10, price: 181400, avg: 170000, locked_qty: 2 };
const readOnly = { account: null, extra: { label: 'ISA', holdings: [hold] } };
const t1 = strip(sb.f.run(readOnly, 'sell', false, []));
['보유', '12주', '매도가능', '10주', '현재가', '181,400원', '매입가', '170,000원', '+6.71%', '묶임', '2주', '오늘 주문이 꺼져 있습니다'].forEach((w) => assert.ok(t1.includes(w), w + ' | ' + t1));
assert.ok(!sb.f.run(readOnly, 'sell', false, ['manual-sell-v1']).includes('data-order-sell'), '허용 전에는 매도 버튼 없음');
assert.ok(sb.f.run({ account: { holdings: [hold] }, extra: null }, 'sell', true, ['manual-sell-v1']).includes('data-order-sell'), '허용+능력이면 매도 버튼');
assert.ok(strip(sb.f.run({ account: { holdings: [] }, extra: null }, 'sell', true, [])).includes('보유하지 않은'));
// 2026-12-27: 주문 허용 전에도 매수 칸이 보인다(계좌관리 화면과 같은 규칙). 지원하지 않는 계좌만 막는다.
const main = { account: { holdings: [] }, extra: null };
assert.ok(sb.f.run(main, 'buy', false, []).includes('<form>'), '자동매매 계좌: 허용 전 매수 칸');
assert.ok(strip(sb.f.run(main, 'buy', false, [])).includes('오늘 주문 허용이 함께 켜집니다'), '허용 전 안내');
assert.ok(!strip(sb.f.run(main, 'buy', true, [])).includes('함께 켜집니다'), '허용 뒤에는 안내 없음');
assert.ok(sb.f.run(readOnly, 'buy', false, ['extra-account-orders-v1']).includes('<form>'), '추가 계좌: 허용 전 매수 칸');
assert.ok(!sb.f.run(readOnly, 'buy', false, []).includes('<form>') && strip(sb.f.run(readOnly, 'buy', false, [])).includes('지원하지 않습니다'), '미지원 계좌는 매수 칸 없음');
console.log('sell popup holdings info OK');
