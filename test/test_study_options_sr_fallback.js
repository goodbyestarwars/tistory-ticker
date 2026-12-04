require('./helpers/common_runtime');
/* 2026-12-04: 보조지표 색 선택(일목·볼린저), 파동 리본 하위 표시(각도·기간대칭),
   지지·저항 빈쪽 보충(고저점·1년 최고가)과 매물대 선의 스윙 가격 맞춤, 매수 관찰 박스 미표시 이유. */
const assert = require('assert');
globalThis.window = globalThis;
globalThis.document = { getElementById() { return 1; } };
const store = {};
globalThis.localStorage = { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); } };
require('../js/chart-core.js');
require('../js/chart-sr.js');
const Core = globalThis.NineChartCore, SR = globalThis.NineChartSR;
function day(i) { const d = new Date(Date.UTC(2024, 0, 1 + i)); return d.toISOString().slice(0, 10); }

// ---- 색 선택: 기본은 기존 색, 고르면 저장·적용, 없는 키는 무시 ----
assert.strictEqual(Core.studyPalette('ichimoku').fill, 'rgba(90,170,215,0.4)', '일목 기본은 기존 하늘색');
assert.strictEqual(Core.studyPalette('bollinger').line, '#d9a600', '볼린저 기본은 기존 노랑');
assert.ok(Core.STUDY_PALETTES.ichimoku.length >= 3 && Core.STUDY_PALETTES.ichimoku.length <= 4);
assert.ok(Core.STUDY_PALETTES.bollinger.length >= 3 && Core.STUDY_PALETTES.bollinger.length <= 4);
Core.setStudyPalette('bollinger', 'cyan');
assert.strictEqual(Core.studyPalette('bollinger').key, 'cyan');
assert.strictEqual(JSON.parse(store['nine-chart-study-colors']).bollinger, 'cyan', '브라우저에 저장');
Core.setStudyPalette('bollinger', 'nope');
assert.strictEqual(Core.studyPalette('bollinger').key, 'cyan', '없는 색은 무시');
Core.setStudyPalette('bollinger', 'gold');

// ---- 파동 리본 하위 표시 ----
assert.deepStrictEqual(Core.waveBandParts(), { angle: true, time: true }, '기본은 각도·기간대칭 모두 켬');
Core.setWaveBandParts({ angle: false, time: true });
assert.deepStrictEqual(JSON.parse(store['nine-chart-waveband-parts']), { angle: false, time: true });
const band = { last: { dir: 1, leg: { kind: 'up', confirmed: false, bars: 6, prevBars: 12, pct: 8, ang: 30, prevAng: -10, ratio: 3 } }, strong: [] };
const plain = Core.waveBandLegend(band);
assert.ok(!/°/.test(plain) && /50% 채움/.test(plain), '각도를 끄면 범례에 각도가 없고 기간대칭만: ' + plain);
Core.setWaveBandParts({ angle: true, time: true });
assert.ok(/\+30°/.test(Core.waveBandLegend(band)), '각도를 켜면 각도 표시');

// ---- 지지·저항: 신고가 부근이면 저항을 고저점·1년 최고가로 보충한다 ----
{
  const bars = [];
  let px = 1000;
  // 1) 1000 부근 박스 120봉(거래 많음) → 2) 1400까지 상승 → 3) 1300~1400 눌림 → 4) 신고가 1450
  for (let i = 0; i < 120; i++) { const c = 1000 + Math.sin(i / 3) * 30; bars.push({ date: day(i), open: c, high: c + 15, low: c - 15, close: c, volume: 50000 }); }
  for (let i = 0; i < 40; i++) { px = 1000 + i * 10; bars.push({ date: day(120 + i), open: px, high: px + 8, low: px - 8, close: px, volume: 20000 }); }
  for (let i = 0; i < 40; i++) { const c = 1340 + Math.sin(i / 2) * 50; bars.push({ date: day(160 + i), open: c, high: c + 10, low: c - 10, close: c, volume: 30000 }); }
  for (let i = 0; i < 8; i++) { px = 1380 + i * 10; bars.push({ date: day(200 + i), open: px, high: px + 12, low: px - 6, close: px, volume: 40000 }); }
  bars.push({ date: day(208), open: 1440, high: 1500, low: 1420, close: 1430, volume: 60000 });
  const r = SR.levels(bars, null, { timeframe: 'day' });
  assert.ok(r.support.length >= 1, '지지 있음');
  assert.ok(r.resistance.length >= 1, '저항이 비지 않는다');
  assert.ok(r.resistance.every((l) => l.price > 1430 && /^(swing|yearHigh)$/.test(l.source)), '보충 저항은 현재가 위·출처 표시');
  // 매수 관찰 박스: 고점 부근이면 이유를 남긴다
  const why = {};
  assert.strictEqual(SR.buyZone(bars, null, why), null);
  assert.ok(/고점/.test(why.reason), '박스가 없는 이유: ' + why.reason);
}
console.log('study options / sr fallback OK');
