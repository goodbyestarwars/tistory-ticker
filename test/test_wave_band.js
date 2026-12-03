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

// ---- 파동 구분: 실제 고점·저점(자동 파동 중파동) 기준, 상승·하락 각도 따로 ----
{
  require('../js/auto-wave.js');
  const bars = [];
  let px = 10000;
  const steps = [];
  for (let i = 0; i < 30; i++) steps.push(0.004);
  for (let i = 0; i < 20; i++) steps.push(0.012);    // 완만한 상승 뒤 꼭지
  for (let i = 0; i < 8; i++) steps.push(-0.04);     // 짧고 가파른 하락
  for (let i = 0; i < 25; i++) steps.push(0.006);
  steps.forEach(function (r, i) { px = px * (1 + r); bars.push({ date: day(i), open: px, high: px * 1.008, low: px * 0.992, close: px, volume: 1000 }); });
  const band = Core.waveBandPoints(bars);
  assert.ok(Array.isArray(band.legs) && band.legs.length >= 2, '고점·저점 기준 파동이 나온다');
  const peakIdx = 49;
  const down = band.legs.find((l) => l.kind === 'down');
  assert.ok(down && Math.abs(down.start - peakIdx) <= 1, '하락 파동은 실제 꼭지에서 시작한다');
  const up = band.legs.filter((l) => l.kind === 'up' && l.end <= down.start + 1).pop();
  assert.ok(up && up.ang > 0 && down.ang < 0, '상승 각도는 +, 하락 각도는 -');
  assert.ok(Math.abs(down.ang) > Math.abs(up.ang), '짧고 가파른 하락은 상승보다 각도가 크다');
  assert.ok(down.ratio > 1.25, '비대칭 배수');
  const last = band.legs[band.legs.length - 1];
  assert.strictEqual(last.confirmed, false, '마지막 파동은 진행 중');
  assert.strictEqual(last.end, bars.length - 1, '진행 중 파동은 마지막 봉까지');
  const pk = band.pts.find((p) => p.i === peakIdx);
  assert.ok(pk && Math.abs(pk.mid - down.startPrice) < 1e-6, '리본 중심선이 꼭지에 닿는다');
  assert.ok(/^하락 -\d+° · \d+봉 -\d+% · 직전 상승 \+\d+°의 [\d.]+배 · 매도 (매우 )?셈/.test(Core.waveBandLegend({ last: { leg: down }, strong: [] })), '라벨 문구');
  console.log('wave legs OK');
}
