// node test/test_chart_site_colors.js - 스크립트가 그리는 그래프가 색상 설정(NineColors)을 따르고, 다크 전환·설정 변경 때 다시 칠해지는지
const assert = require('assert'), fs = require('fs'), vm = require('vm');
const shell = fs.readFileSync('js/skin-shell.js', 'utf8');
const colorsCode = shell.slice(shell.indexOf('/* NineColors('), shell.indexOf("/* 2026-12-11 홈 '시장 이야기'"));
const uiCode = shell.match(/\/\* NineUI:[\s\S]+?\/\* End NineUI \*\//)[0];
let dark = false, watch = null; const events = {}, nodes = {};
const make = () => ({ remove() { delete nodes[this.id]; } });
const document = { getElementById: (id) => nodes[id] || null, createElement: make, head: { appendChild(el) { nodes[el.id] = el; } }, body: null,
  documentElement: { classList: { contains: (c) => c === 'dark' && dark } }, addEventListener() {}, querySelectorAll: () => [] };
const win = { document, localStorage: { getItem: () => null, setItem() {}, removeItem() {} }, Event: class { constructor(type) { this.type = type; } },
  dispatchEvent(e) { (events[e.type] || []).forEach((f) => f(e)); }, addEventListener(type, f) { (events[type] = events[type] || []).push(f); },
  MutationObserver: class { constructor(f) { watch = f; } observe() {} } };
win.window = win; const ctx = vm.createContext(win);
vm.runInContext(colorsCode, ctx); vm.runInContext(uiCode, ctx);
const UI = win.NineUI, C = win.NineColors;
assert.deepStrictEqual([UI.chartTone('up'), UI.chartTone('down'), UI.chartTone('sub'), UI.chartTone('line')], ['#C8372D', '#1261C4', '#656A75', '#ECE8E1']);
assert.strictEqual(UI.chartToneRgb('up'), '200,55,45');
assert.strictEqual(UI.candleColors().borderUpColor, '#C8372D');
const root = { isConnected: true }, chart = { chartElement: () => root };
const seen = [], line = [], none = [];
UI.onChartColors(chart, () => seen.push(UI.chartTone('up')));
UI.followTone(chart, UI.chartTone('down'), (c) => line.push(c));
UI.followTone(chart, '#1261c4', (c) => none.push(c));   // 이동평균선 20일(소문자로 적은 고정 색)은 따라 바뀌지 않는다
dark = true; watch(); watch();
assert.deepStrictEqual(seen, ['#C8372D', '#E8A39E'], '다크 전환은 한 번만 다시 칠한다');
assert.strictEqual(line.pop(), '#86AEE1'); assert.strictEqual(none.length, 0);
assert.strictEqual(UI.chartTone('up', true), '#D86D66', '흰 글자 이름표는 다크에서도 진한 색');
const next = C.defaults(); next.dark.up = '#00AA55'; C.saved({ colors: next, revision: 1 });
assert.strictEqual(seen.pop(), '#00AA55', '색상 설정이 바뀌면 열린 차트도 바뀐다');
root.isConnected = false; C.saved({ colors: null }); assert.strictEqual(seen.pop(), '#E8A39E', '사라진 차트는 다시 칠하지 않는다');
// 차트 코드에 상승·하락 색을 직접 적지 않는다(이동평균선 고정 색과 불러오기 전 예비값만 예외)
for (const file of ['kospi-futures', 'overnight-market', 'domestic-market-indicators', 'chart-sr', 'chart-wave-overlay', 'chart-drawing', 'market-map-graph']) {
  assert(!/#d24f45|#1261c4|210, ?79, ?69/.test(fs.readFileSync('js/' + file + '.js', 'utf8')), file);
}
console.log('chart site color tests passed');
