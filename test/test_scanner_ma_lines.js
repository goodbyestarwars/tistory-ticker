'use strict';
// 차트검색 상세 차트의 이동평균선은 공통 차트(chart-core)와 기간·색이 같아야 한다.
const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const read = p => fs.readFileSync(path.join(__dirname, '..', p), 'utf8').replace(/\r\n/g, '\n');
const scan = read('js/pattern-scan.js'), core = read('js/chart-core.js'), css = read('css/pattern-scan.css');
const studies = vm.runInNewContext('(function(){' + scan.slice(scan.indexOf('  var MA_COLORS ='), scan.indexOf('  // js/foreign-flow.js와 동일한 주기')) + 'return standardMovingAverageStudies();})()',
  { document: { documentElement: { classList: { contains: () => false } } } });
assert.deepEqual([...studies].map(s => s.period), [5, 20, 60, 112, 224]);
for (const s of studies) {
  if (s.period === 224) continue;   // 224일선 색은 밝은·어두운 화면에 따라 바뀐다
  assert.ok(core.includes(`key: '${s.key}', period: ${s.period}, color: '${s.color}'`), s.key + ' 공통 색');
  assert.ok(css.includes(`.ps-${s.key} i { background: ${s.color}; }`), s.key + ' 범례 색');
}
console.log('PASS 차트검색 이동평균선');
