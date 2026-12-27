// Run: node test/test_foreign_ratio_gap.js
// 외국인 보유율 추이: 값이 없는 날을 0%로 그리지 않고 빈칸으로 두는지, 툴팁이 결측일에도 동작하는지 검사한다.
const fs = require('fs'), vm = require('vm'), assert = require('assert');
const core = require('../js/chart-core.js');
const win = { NineChartCore: core, addEventListener() {}, NineUI: { escapeHtml: s => String(s) } };
const source = fs.readFileSync('js/foreign-flow.js', 'utf8').replace('global.ForeignFlow =', 'global.__r={buildRatioChart,ratioDomain,wireChartHover}; global.ForeignFlow =');
vm.runInNewContext(source, { window: win, document: { readyState: 'loading', addEventListener() {} }, console, setTimeout, clearTimeout, requestAnimationFrame: f => f() });
const { buildRatioChart, ratioDomain, wireChartHover } = win.__r;
// 오래된→최신으로 받아 화면 입력 순서(최신 우선)로 바꾼다
const rows = vals => vals.map((v, i) => ({ date: '2026-10-' + String(i + 1).padStart(2, '0'), foreign_ratio: v, foreign_shares: v == null ? null : 1000 })).reverse();
const lines = html => [...html.matchAll(/ff-line-ratio" points="([^"]+)"/g)].map(m => m[1].split(' '));

let html = buildRatioChart(rows([null, null, 9.8, 9.9, null, 10.1, null]));
assert.deepStrictEqual(lines(html).map(l => l.length), [2, 2], '실측 구간만 끊어서 그린다(하루짜리는 점)');
assert.ok(html.includes('빈 구간은 자료 없음') && html.includes('현재 10.10%') && !html.includes('NaN'));
assert.ok(ratioDomain(rows([null, 9.8, 10.1])).min > 9, '결측이 축 최솟값을 0으로 끌어내리지 않는다');

html = buildRatioChart(rows([0, 0.1, 0.2]));
assert.deepStrictEqual(lines(html).map(l => l.length), [3], '실제 0%는 그대로 그린다');
assert.ok(!html.includes('빈 구간은 자료 없음'));
assert.ok(buildRatioChart(rows([null, null])).includes('가져오지 못했어요'));

const el = () => ({ attrs: {}, hidden: true, style: {}, on: {}, setAttribute(k, v) { this.attrs[k] = v; }, addEventListener(t, f) { this.on[t] = f; }, getBoundingClientRect: () => ({ left: 0, top: 0, width: 820 }) });
const svg = el(), tt = el(), line = el(), dot = el(), host = el();
host.querySelector = s => ({ 'svg.ff-svg': svg, '.ff-tt': tt, '.ff-hover-line': line, '.ff-hover-dot-ratio': dot }[s] || null);
wireChartHover(host, rows([null, 9.8, 10.1]), 'ratio');
svg.on.click({ clientX: 804 });
assert.ok(tt.innerHTML.includes('10.10%') && tt.innerHTML.includes('1,000주') && dot.attrs.visibility === 'visible');
svg.on.click({ clientX: 68 });
assert.ok(tt.innerHTML.includes('자료 없음') && !tt.innerHTML.includes('보유주수') && dot.attrs.visibility === 'hidden');
console.log('ok');
