// js/candle-flow.js 봉 모양 판정 시험(2026-12-18). node test/test_candle_flow.js
'use strict';
const fs = require('fs'); const vm = require('vm'); const path = require('path'); const assert = require('assert');
const ctx = {}; ctx.globalThis = ctx; vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'js', 'candle-flow.js'), 'utf8'), ctx);
const F = ctx.NineCandleFlow;
// 마감 뒤 시각(2026-12-18 16:00 KST)으로 고정한다.
const NOW = Date.UTC(2026, 11, 18, 7, 0);
function series(closes, last) {
  const out = closes.map((c, i) => ({ date: '2026-11-' + String(i + 1).padStart(2, '0'), open: c, high: c + 10, low: c - 10, close: c, volume: 1000 }));
  out.push(Object.assign({ date: '2026-12-18', volume: 1000 }, last));
  return out;
}
const flat = Array(20).fill(1000);
const down = Array.from({ length: 20 }, (_, i) => 1200 - i * 10);
const up = Array.from({ length: 20 }, (_, i) => 1000 + i * 10);
let r;
// 하락 뒤 아래꼬리 긴 봉 = 망치형 → 위쪽
r = F.analyze(series(down, { open: 1005, high: 1012, low: 960, close: 1010 }), null, { now: NOW });
assert.strictEqual(r.pattern, '망치형'); assert.strictEqual(r.verdict, 'up');
// 상승 뒤 위꼬리 긴 봉 = 유성형 → 아래쪽
r = F.analyze(series(up, { open: 1195, high: 1240, low: 1192, close: 1192 }), null, { now: NOW });
assert.strictEqual(r.pattern, '유성형'); assert.strictEqual(r.verdict, 'down');
// 하락 뒤 위꼬리 = 역망치형
r = F.analyze(series(down, { open: 1005, high: 1050, low: 1002, close: 1008 }), null, { now: NOW });
assert.strictEqual(r.pattern, '역망치형');
// 상승 뒤 아래꼬리 = 교수형
r = F.analyze(series(up, { open: 1195, high: 1198, low: 1150, close: 1196 }), null, { now: NOW });
assert.strictEqual(r.pattern, '교수형');
// 횡보 속 큰 양봉 = 장대양봉 → 위쪽
r = F.analyze(series(flat, { open: 1000, high: 1042, low: 998, close: 1040 }), null, { now: NOW });
assert.strictEqual(r.pattern, '장대양봉'); assert.strictEqual(r.verdict, 'up');
// 십자형 → 방향 미정
r = F.analyze(series(flat, { open: 1000, high: 1010, low: 990, close: 1001 }), null, { now: NOW });
assert.strictEqual(r.pattern, '십자형'); assert.strictEqual(r.verdict, 'flat');
// 오늘 봉이면 실시간 체결가로 종가를 바꾼다(장중 형성 중 표시)
const midday = Date.UTC(2026, 11, 18, 2, 0); // 11:00 KST
r = F.analyze(series(flat, { open: 1000, high: 1005, low: 995, close: 1000, volume: 300 }), { price: 1030 }, { now: midday });
assert.strictEqual(r.candle.close, 1030); assert.strictEqual(r.candle.high, 1030); assert.strictEqual(r.forming, true);
assert.ok(r.volumeRatio > 0.9 && r.volumeRatio < 1.2, 'time-scaled volume ' + r.volumeRatio);
// 자료 부족
assert.strictEqual(F.analyze([], null).ok, false);
// 체결강도 항: 2×(S−100)/(S+100) — 100에서 0, S와 10000/S 대칭, |값| < 2, 단조 증가
const ss = F.strengthScore;
assert.strictEqual(ss(100), 0);
assert.ok(Math.abs(ss(140) - 2 * 40 / 240) < 1e-12);
assert.ok(Math.abs(ss(200) + ss(50)) < 1e-12 && Math.abs(ss(400) + ss(25)) < 1e-12, 'symmetric');
assert.ok(ss(1e6) < 2 && ss(1e-6) > -2, 'bounded');
assert.ok(ss(90) < ss(100) && ss(100) < ss(110), 'monotonic');
assert.strictEqual(ss(null), null); assert.strictEqual(ss(0), null);
// 오늘 봉이면 점수에 더하고, 지난 봉이면 더하지 않는다
const base = series(flat, { open: 1000, high: 1005, low: 995, close: 1000, volume: 300 });
const a0 = F.analyze(base, { price: 1030 }, { now: midday });
const a1 = F.analyze(base, { price: 1030 }, { now: midday, strength: 300 });
assert.ok(Math.abs((a1.score - a0.score) - 1.0) <= 0.051, 'strength adds +1.0 at 300%: ' + (a1.score - a0.score));
const old = F.analyze(base, null, { now: midday + 5 * 86400000, strength: 300 });
const oldBase = F.analyze(base, null, { now: midday + 5 * 86400000 });
assert.strictEqual(old.score, oldBase.score);
console.log('candle-flow ok');
