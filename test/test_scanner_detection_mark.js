'use strict';
// 검색기 차트의 검출 시점 표시(2026-12-25): 날짜 선택 규칙과 상세 차트·모바일 작은 일봉의 연결.
require('./helpers/common_runtime');
const assert = require('node:assert/strict'), fs = require('fs'), vm = require('vm');
const source = fs.readFileSync('js/pattern-scan.js', 'utf8'), term = fs.readFileSync('js/scanner-terminal.js', 'utf8');
const ctx = { window: {}, document: { readyState: 'loading', addEventListener() {} }, console };
vm.runInNewContext(source, ctx);
const marks = (daily, dates) => JSON.parse(JSON.stringify(ctx.window.PatternScan.detectionMarks(daily, dates)));
const daily = ['2026-12-18', '2026-12-21', '2026-12-22', '2026-12-23'].map((date) => ({ date }));

assert.deepEqual(marks(daily, ['2026-12-23']), [{ date: '2026-12-23', index: 3 }]);
assert.deepEqual(marks(daily, ['2026-12-23T23:51:00+09:00', '2026-12-18', '2026-12-23']).map((m) => m.date), ['2026-12-18', '2026-12-23'], '중복 제거·날짜순');
assert.deepEqual(marks(daily, ['2026-12-19', '2026-12-24', '', null, undefined]), [], '차트에 없는 날짜는 다른 봉에 붙이지 않는다');

assert.match(source, /addDetectionMarkers\(chart, candleSeries, daily, currentDetailItem\);/);
assert.ok(!/text: '포착'/.test(source), '추적 기록의 포착 화살표와 겹쳐 두 번 표시하지 않는다');
assert.match(source, /view=all&days=90/);
assert.match(term, /PatternScan\.detectionMarks\(rows, dates\)/, '작은 일봉도 같은 함수를 쓴다');
assert.match(term, /PatternScan\.detectionLabels\(found, W/);

// 날짜 글자: 닿으면 5거래일 안의 검출만 묶고, 떨어진 검출은 화살표만 남긴다. 차트 폭을 넘지 않는다.
const labels = (list, width) => JSON.parse(JSON.stringify(ctx.window.PatternScan.detectionLabels(list, width, (t) => t.length * 6)));
const at = (date, index, x) => ({ date, index, x });
assert.deepEqual(labels([at('2026-12-23', 48, 290), at('2026-12-24', 49, 296)], 300).map((g) => g.label), ['검출 12/23 · 12/24']);
assert.deepEqual(labels([at('2026-12-21', 46, 284), at('2026-12-23', 48, 290), at('2026-12-24', 49, 296)], 300).map((g) => g.label), ['검출 12/21~12/24 3회']);
assert.deepEqual(labels([at('2026-11-30', 30, 260), at('2026-12-24', 49, 296)], 300).map((g) => g.label), ['검출 12/24']);
const far = labels([at('2026-10-08', 5, 4), at('2026-12-24', 49, 296)], 300);
assert.deepEqual(far.map((g) => g.label), ['검출 10/08', '검출 12/24']);
assert.ok(far.every((g) => g.at - 24 >= 0 && g.at + 24 <= 300), '차트 밖으로 잘리지 않는다');
assert.deepEqual(labels([], 300), []);

// 기간 버튼: 누르면 고른 버튼만 켜진다. 다크에서 선택한 검색기 이름을 검게 칠하던 규칙은 없다.
{
  const button = (range) => { const b = { on: range === '6m', attrs: { 'data-range': range } }; b.getAttribute = (k) => b.attrs[k]; b.setAttribute = (k, v) => { b.attrs[k] = v; }; b.classList = { toggle: (c, on) => { b.on = on; } }; b.closest = () => b; return b; };
  const buttons = ['1m', '6m'].map(button), wrap = { dataset: {}, querySelectorAll: () => buttons, querySelector: () => null };
  const chart = { parentElement: { querySelector: (s) => (s === '.nine-chart-ranges' ? wrap : null), children: [] } };
  const api = require('../js/chart-data.js'); let drawn = 0;
  api.installRangeButtons(chart, '005930', () => ({ daily: [] }), () => { drawn += 1; });
  wrap.onclick({ target: buttons[0] });
  assert.deepEqual(buttons.map((b) => [b.on, b.attrs['aria-pressed']]), [[true, 'true'], [false, 'false']]);
  assert.equal(drawn, 1);
}
assert.ok(!/\.st-scan\.active > span \{ color: #111/.test(fs.readFileSync('style.css', 'utf8')));
console.log('scanner detection mark tests passed');
