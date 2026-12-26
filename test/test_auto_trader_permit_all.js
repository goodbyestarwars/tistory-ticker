/* [주문 허용(오늘만)] 전체 스위치(js/auto-trader.js) - 실행: node test/test_auto_trader_permit_all.js */
const fs = require('fs'), vm = require('vm'), assert = require('assert');
const src = fs.readFileSync('js/auto-trader.js', 'utf8');
function grab(marker) {
  const i = src.indexOf(marker); assert.ok(i >= 0, marker);
  let d = 0, j = src.indexOf('{', i);
  for (; j < src.length; j++) { if (src[j] === '{') d++; if (src[j] === '}') { d--; if (d === 0) break; } }
  return src.slice(i, j + 1);
}
const sb = {};
vm.runInNewContext(["var lastControl = null, PERMIT_ALL = '*', sent = [];", 'function esc(v) { return String(v); } function orderLocked() { return false; }',
  'function selectedExtra() { return null; } function controlRequest(u, b) { sent.push(b); return { then: function () { return "polling"; } }; } var Promise = { resolve: function () { return "ready"; } };',
  ...['capOn', 'permitAll', 'permitOn', 'canOrderOn', 'permBarHtml', 'ensureGranted'].map((n) => grab('  function ' + n + '(')),
  'this.set = function (c) { lastControl = c; }; this.can = canOrderOn; this.bar = permBarHtml; this.ensure = ensureGranted; this.sent = sent;'].join('\n'), sb);
const EX = 'extra-account-orders-v1', ALL = 'order-permit-all-v1', isa = (g) => ({ label: 'ISA', granted: g });
const state = (caps, on) => sb.set({ vm: { capabilities: caps, flags: on == null ? {} : { orderPermit: { on } } } });
state([EX, ALL], false);
assert.ok(!sb.can(null) && !sb.can(isa(true)), '꺼져 있으면 세 계좌 모두 주문 불가');
assert.ok(sb.bar(null).includes('data-acct-grant="*"') && sb.bar(null).includes('모든 계좌') && sb.bar(isa(true)).includes('data-acct-grant="*"'));
sb.ensure(undefined);
assert.strictEqual(JSON.stringify(sb.sent.pop()), '{"action":"account-grant","acct":"*"}');
state([EX, ALL], true);
assert.ok(sb.can(null) && sb.can(isa(false)), '한 번 켜면 세 계좌 모두 주문 가능');
assert.ok(sb.bar(null).includes('data-acct-revoke="*"'));
assert.strictEqual(sb.ensure(undefined), 'ready');
state([EX, ALL]);
assert.ok(!sb.can(null), '상태를 받지 못하면 꺼진 것으로 본다');
state([EX]);                                    // 예전 에이전트: 계좌별 허용 그대로
assert.ok(sb.can(null) && !sb.can(isa(false)) && sb.can(isa(true)));
assert.ok(sb.bar(null) === '' && sb.bar(isa(false)).includes('data-acct-grant="ISA"'));
console.log('permit all OK');
