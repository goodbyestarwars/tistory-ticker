require('./helpers/common_runtime');
/* 파동 밴드(js/chart-core.js waveBandPoints) 검증: 인과성(새 봉이 과거를 바꾸지 않음)·전환·급각도·저변동. */
const assert = require('assert');
globalThis.window = globalThis;
globalThis.document = {};
require('../js/chart-core.js');
const Core = globalThis.NineChartCore;
function day(i) { const d = new Date(Date.UTC(2024, 0, 1 + i)); return d.toISOString().slice(0, 10); }
// ---- 파동 밴드(2026-12-03): 인과성·전환·급각도 ----
{
  const wb = [];
  let px = 10000;
  const path = [];
  for (let i = 0; i < 40; i++) path.push(-0.002);   // 완만한 하락
  for (let i = 0; i < 30; i++) path.push(0.03);     // 가파른 상승
  for (let i = 0; i < 40; i++) path.push(-0.015);   // 하락
  path.forEach(function (r, i) { px = px * (1 + r); wb.push({ date: day(i), open: px, high: px * 1.01, low: px * 0.99, close: px, volume: 1000 }); });
  const full = Core.waveBandPoints(wb);
  assert.ok(full.pts.length > 50, '중심선 점이 만들어진다');
  assert.ok(full.flips.some((f) => f.dir > 0) && full.flips.some((f) => f.dir < 0), '상승·하락 전환이 모두 나온다');
  assert.ok(full.strong.length >= 1, '완만한 하락 뒤 가파른 상승은 급각도');
  assert.strictEqual(full.strong[0].lowVol, true, 'ATR/종가 3% 이하면 저변동');
  // 인과성: 앞쪽 80봉만으로 계산한 값과 전체로 계산한 같은 봉의 값·방향이 같다(새 봉이 과거를 바꾸지 않는다).
  const part = Core.waveBandPoints(wb.slice(0, 80));
  part.pts.forEach(function (p, k) {
    const q = full.pts[k];
    assert.strictEqual(q.time, p.time);
    assert.ok(Math.abs(q.mid - p.mid) < 1e-6 && q.dir === p.dir, '과거 중심선·방향 불변');
  });
  assert.deepStrictEqual(part.flips.map((f) => f.i), full.flips.filter((f) => f.i < 80).map((f) => f.i), '과거 전환 불변');
  assert.strictEqual(Core.waveBandPoints(wb.slice(0, 10)).pts.length, 0, '봉이 부족하면 비어 있다');
  assert.ok(/파동 \d+봉째 · 각도/.test(Core.waveBandLegend(full)));
  console.log('wave band OK');
}
