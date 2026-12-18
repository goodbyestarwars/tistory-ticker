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
// 2026-12-18 검증 후 방향 판정·점수 제거: 모양 이름과 사실만 돌려준다.
// 하락 뒤 아래꼬리 긴 봉 = 망치형
r = F.analyze(series(down, { open: 1005, high: 1012, low: 960, close: 1010 }), null, { now: NOW });
assert.strictEqual(r.pattern, '망치형'); assert.strictEqual(r.verdict, undefined); assert.strictEqual(r.score, undefined);
assert.ok(r.closePos > 0.9 && /고가 쪽/.test(r.reasons[1].text), r.reasons[1].text);
// 상승 뒤 위꼬리 긴 봉 = 유성형
r = F.analyze(series(up, { open: 1195, high: 1240, low: 1192, close: 1192 }), null, { now: NOW });
assert.strictEqual(r.pattern, '유성형'); assert.ok(/저가 쪽 0% 위/.test(r.reasons[1].text), r.reasons[1].text);
// 하락 뒤 위꼬리 = 역망치형
r = F.analyze(series(down, { open: 1005, high: 1050, low: 1002, close: 1008 }), null, { now: NOW });
assert.strictEqual(r.pattern, '역망치형');
// 상승 뒤 아래꼬리 = 교수형
r = F.analyze(series(up, { open: 1195, high: 1198, low: 1150, close: 1196 }), null, { now: NOW });
assert.strictEqual(r.pattern, '교수형');
// 횡보 속 큰 양봉 = 장대양봉 → 위쪽
r = F.analyze(series(flat, { open: 1000, high: 1042, low: 998, close: 1040 }), null, { now: NOW });
assert.strictEqual(r.pattern, '장대양봉');
// 십자형 → 방향 미정
r = F.analyze(series(flat, { open: 1000, high: 1010, low: 990, close: 1001 }), null, { now: NOW });
assert.strictEqual(r.pattern, '십자형');
// 오늘 봉이면 실시간 체결가로 종가를 바꾼다(장중 형성 중 표시)
const midday = Date.UTC(2026, 11, 18, 2, 0); // 11:00 KST
r = F.analyze(series(flat, { open: 1000, high: 1005, low: 995, close: 1000, volume: 300 }), { price: 1030 }, { now: midday });
assert.strictEqual(r.candle.close, 1030); assert.strictEqual(r.candle.high, 1030); assert.strictEqual(r.forming, true);
assert.ok(r.volumeRatio > 0.9 && r.volumeRatio < 1.2, 'time-scaled volume ' + r.volumeRatio);
// 자료 부족
assert.strictEqual(F.analyze([], null).ok, false);
// 체결강도는 오늘 봉일 때만 값으로 보여 주고(판정에 쓰지 않음), 지난 봉에는 섞지 않는다
const base = series(flat, { open: 1000, high: 1005, low: 995, close: 1000, volume: 300 });
const a1 = F.analyze(base, { price: 1030 }, { now: midday, strength: 139.8 });
assert.strictEqual(a1.strength, 139.8); assert.ok(/139\.8% · 매수 체결 많음/.test(a1.reasons[3].text), a1.reasons[3].text);
assert.strictEqual(F.analyze(base, { price: 1030 }, { now: midday }).reasons[3].text, '수신 대기');
const old = F.analyze(base, null, { now: midday + 5 * 86400000, strength: 300 });
assert.strictEqual(old.strength, null); assert.strictEqual(old.reasons[3].text, '—');
console.log('candle-flow ok');
