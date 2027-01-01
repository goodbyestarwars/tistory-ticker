// 종목분석 투자자별 일별 매매 표(js/investor-daily.js): 누적·기간·표시 규칙
const assert = require('assert'), fs = require('fs'), vm = require('vm'), path = require('path');
const ctx = { window: { NineUI: { escapeHtml: String } } };
vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../js/investor-daily.js'), 'utf8'), ctx);
const T = ctx.window.NineInvestorDaily;
const amt = { kind: 'amt', side: 'net', unit: 'k' }, qty = { kind: 'qty', side: 'net', unit: 'k' };
// 0은 빈칸, 결측은 '-', 천주는 반올림(키움 화면과 같다)
assert.strictEqual(T.text(0, amt), '');
assert.strictEqual(T.text(null, amt), '-');
assert.strictEqual(T.text(16001, amt), '+16,001');
assert.strictEqual(T.text(-16712, amt), '-16,712');
assert.strictEqual(T.text(-5373, qty), '-5');
assert.strictEqual(T.text(-1500, qty), '-2');
assert.strictEqual(T.text(400, qty), '');
assert.strictEqual(T.text(-5373, { kind: 'qty', side: 'net', unit: '1' }), '-5,373');
assert.strictEqual(T.text(500, { kind: 'amt', side: 'buy', unit: 'k' }), '500');
const row = (date, a, q) => ({ date, v: [[q, a, null, null, null, null]] });
const rows = [row('2026-12-30', -500, -202), row('2026-12-29', null, null), row('2026-12-28', -60, 10), row('2026-11-30', 7, 7)];
let s = T.totals(rows, '2026-12-01', '2026-12-30', amt, 1);
assert.deepStrictEqual([s.sums[0], s.days, s.missing], [-560, 3, 1]);
s = T.totals(rows, '2026-12-29', '2026-12-29', amt, 1);
assert.strictEqual(s.sums[0], null); // 결측만 있으면 0으로 만들지 않는다
const r = (p, list) => { const x = T.rangeOf(list || rows, p); return x.from + '~' + x.to; };
assert.strictEqual(r('m1'), '2026-12-01~2026-12-30');
assert.strictEqual(r('m12'), '2026-11-30~2026-12-30'); // 보유 자료보다 앞으로 가지 않는다
assert.strictEqual(r('20'), '2026-11-30~2026-12-30');
assert.strictEqual(r('m1', [{ date: '2026-03-31' }, { date: '2025-01-02' }]), '2026-03-01~2026-03-31');
assert.strictEqual(T.weekOf('2026-12-28'), T.weekOf('2027-01-01'));
assert.notStrictEqual(T.weekOf('2026-12-27'), T.weekOf('2026-12-28'));
console.log('investor daily ok');
