'use strict';
// 검색기 차트의 검출 시점 표시(2026-12-25): 날짜 선택 규칙과 상세 차트·모바일 작은 일봉의 연결.
require('./helpers/common_runtime');
const assert = require('node:assert/strict'), fs = require('fs'), vm = require('vm');
const source = fs.readFileSync('js/pattern-scan.js', 'utf8'), term = fs.readFileSync('js/scanner-terminal.js', 'utf8');
const ctx = { window: {}, document: { readyState: 'loading', addEventListener() {} }, console };
vm.runInNewContext(source, ctx);
const marks = (daily, dates) => JSON.parse(JSON.stringify(ctx.window.PatternScan.detectionMarks(daily, dates)));
const daily = ['2026-12-18', '2026-12-21', '2026-12-22', '2026-12-23'].map((date) => ({ date }));

assert.deepEqual(marks(daily, ['2026-12-23']), [{ date: '2026-12-23', index: 3, label: '검출 12/23' }]);
assert.deepEqual(marks(daily, ['2026-12-23T23:51:00+09:00', '2026-12-18', '2026-12-23']).map((m) => m.label), ['검출 12/18', '검출 12/23'], '중복 제거·날짜순');
assert.deepEqual(marks(daily, ['2026-12-19', '2026-12-24', '', null, undefined]), [], '차트에 없는 날짜는 다른 봉에 붙이지 않는다');

assert.match(source, /addDetectionMarkers\(chart, candleSeries, daily, currentDetailItem\);/);
assert.ok(!/text: '포착'/.test(source), '추적 기록의 포착 화살표와 겹쳐 두 번 표시하지 않는다');
assert.match(source, /view=all&days=90/);
assert.match(term, /miniCandles\(daily, row\.levels, row\.date\)/);
assert.match(term, /PatternScan\.detectionMarks\(rows, \[date\]\)/, '작은 일봉도 같은 함수를 쓴다');
console.log('scanner detection mark tests passed');
