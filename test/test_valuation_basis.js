'use strict';
// 투자지표·업종 비교·종목정보가 같은 EPS·BPS(서버 per_share)를 쓰는지 확인한다(2026-12-31).
const assert = require('node:assert/strict'), fs = require('node:fs'), vm = require('node:vm');
function cut(source, name) {
  const start = source.indexOf('  function ' + name + '(');
  assert.ok(start >= 0, name);
  return source.slice(start, source.indexOf('\n  }\n', start) + 5);
}
const shell = fs.readFileSync('js/skin-shell.js', 'utf8').replace(/\r\n/g, '\n');
const flow = fs.readFileSync('js/foreign-flow.js', 'utf8').replace(/\r\n/g, '\n');
const scope = vm.createContext({ fmtWon: (v) => v + '원' });
vm.runInContext(cut(shell, 'reportedValuation') + ['valuationSeries_', 'quarterBasisLabel', 'buildValuationGrid'].map((n) => cut(flow, n)).join('\n'), scope);
const plain = (v) => JSON.parse(JSON.stringify(v));

const quarter = { year: 2026, reprt_code: '11014' };
const common = {
  valuation: { listed_shares_thousand: 80, market_cap_eok: 0.08, per: 99, pbr: 99, eps: 1, bps: 1, foreign_hold_ratio_pct: 5 },
  fundamentals: { per_share: { shares: 100000, eps: 10, eps_year: 2025, bps: 50 }, latest_quarter: quarter,
    annual: { years: [{ year: 2024, net_income: 9e5, parent_net_income: 5e5, parent_equity: 4e6 }, { year: 2023, net_income: 9e5, parent_net_income: null }] } }
};
const fixed = scope.reportedValuation(common);
assert.deepEqual([fixed.valuation.per, fixed.valuation.pbr, fixed.valuation.eps, fixed.valuation.bps, fixed.valuation.foreign_hold_ratio_pct], [10, 2, 10, 50, 5]);
assert.equal(common.valuation.per, 99, '받은 응답은 바꾸지 않는다');
assert.deepEqual(plain(scope.valuationSeries_(fixed, [{ date: '20241230', close: 60 }])),
  [{ label: '2024', eps: 5, per: 12, pbr: 1.5 }, { label: '현재', eps: 10, per: 10, pbr: 2 }], '지배주주 몫이 없는 해는 뺀다');
assert.match(scope.buildValuationGrid(fixed.valuation, quarter), /EPS\(2025년\).*BPS\(2026년 3분기\)/);

const preferred = { valuation: { listed_shares_thousand: 20, market_cap_eok: 0.01, per: 3, pbr: 3, eps: 1, bps: 1 }, fundamentals: null };
assert.equal(scope.reportedValuation(preferred), preferred, '근거가 없으면 시세 응답 그대로');
assert.equal(scope.reportedValuation(preferred, common, 40).valuation.per, 4, '우선주는 보통주 실적에 우선주 주가');
assert.match(scope.buildValuationGrid(preferred.valuation, null), /시세 응답/);

const loss = scope.reportedValuation({ valuation: common.valuation, fundamentals: { per_share: { shares: 1, eps: -3, eps_year: 2025, bps: null } } });
assert.deepEqual([loss.valuation.per, loss.valuation.pbr], [null, null]);
assert.match(scope.buildValuationGrid(loss.valuation, null), /적자/);
console.log('valuation basis checks passed');
