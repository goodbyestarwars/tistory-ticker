'use strict';
// 연구용(2026-11-22 사용자 지시 "백데이터 돌려봐"): 하락 채널 윗선 돌파 → 눌림(쐐기) → 재상승 매수 신호를
// 공통 js/chart-wave-overlay.js trendLinesOf(+auto-wave analyze 중·소파동)로 찾는다. 주문·VM과 무관.
// 판정은 모두 t일까지의 224봉 창만 쓴다. 정의(결과 보기 전 고정)는 아래 상수와 docs 요약 참고.
// 신호 TSV 열은 menu_scorecard_study.py 와 같다(code d group kind stage score) -> 그대로 평가에 재사용.
// 실행: node channel_pullback_batch.js <작업 폴더(cache/ 포함)> <out.tsv> [shard=0] [shards=1] [limit]
const fs = require('node:fs'), path = require('node:path');
globalThis.window = globalThis; globalThis.document = {};
const AW = require('../../js/auto-wave.js');
const W = require('../../js/chart-wave-overlay.js');
const [lab, out, shardArg, shardsArg, limitArg] = process.argv.slice(2);
const WIN = 224, CUTOFF = process.env.CUTOFF || '20261113', SHARD = Number(shardArg) || 0, SHARDS = Number(shardsArg) || 1;
const MIN_SPAN = 25, BREAK_ATR = 0.3, PB_MIN = 3, PB_MAX = 20, R_MIN = 0.08, R_MAX = 0.5, SCAN = 30, SPLIT = 0.22;
const atr = (bars, i, n = 14) => { let s = 0, c = 0; for (let k = Math.max(1, i - n + 1); k <= i; k++) { s += Math.max(bars[k].high - bars[k].low, Math.abs(bars[k].high - bars[k - 1].close), Math.abs(bars[k].low - bars[k - 1].close)); c++; } return c ? s / c : 0; };
function slope(v) { const n = v.length; if (n < 3) return 0; let sx = 0, sy = 0, sxx = 0, sxy = 0; v.forEach((y, x) => { sx += x; sy += y; sxx += x * x; sxy += x * y; }); return (n * sxy - sx * sy) / (n * sxx - sx * sx); }
function channelAt(bars, j) {            // j일까지의 창으로 아래로 향한 채널(윗선 m,b는 창 기준 인덱스)과 창 시작
  const w0 = Math.max(0, j - WIN + 1), win = bars.slice(w0, j + 1);
  let res; try { res = AW.analyze(win); } catch (e) { return null; }
  const lv = res && res.levels; if (!lv || !lv.medium) return null;
  const lines = W.trendLinesOf(win, lv.medium, lv.minor || []).lines || [];
  let best = null;
  lines.forEach(t => {
    if (t.dir !== 'down' || t.edge !== 'resistance' || !(t.m < 0) || t.end - t.start < MIN_SPAN) return;
    if (!lines.some(q => q.dir === 'down' && q.edge === 'support' && q.start === t.start && q.end === t.end)) return;
    if (win.length - 1 - t.end > 5 && t.end < win.length - 1) return;
    if (!best || t.end - t.start > best.end - best.start) best = t;
  });
  return best ? { m: best.m, b: best.b, w0, span: best.end - best.start } : null;
}
const files = fs.readdirSync(path.join(lab, 'cache')).filter(f => f.endsWith('.json')).sort().filter((_, i) => i % SHARDS === SHARD).slice(0, Number(limitArg) || 1e9);
const fd = fs.openSync(out, 'w');
fs.writeSync(fd, ['code', 'd', 'group', 'kind', 'stage', 'score'].join('\t') + '\n');
let n = 0, breaks = 0, sigs = 0;
for (const f of files) {
  const px = JSON.parse(fs.readFileSync(path.join(lab, 'cache', f), 'utf8')).px.filter(r => r[0] < CUTOFF && r[1] > 0 && r[2] > 0 && r[3] > 0 && r[4] > 0);
  const bars = px.map(r => ({ date: r[0].slice(0, 4) + '-' + r[0].slice(4, 6) + '-' + r[0].slice(6, 8), open: r[1], high: r[2], low: r[3], close: r[4], volume: r[5] || 0 }));
  const lines = [];
  for (let b = 230; b < bars.length - 1; b++) {
    // 속도용 사전 거름(채널 판정 전 값싼 조건): 최근 20일 종가 신고가 & 30봉 전보다 낮음
    let hi = 0; for (let k = b - 20; k < b; k++) hi = Math.max(hi, bars[k].close);
    if (!(bars[b].close > hi && bars[b - 1].close < bars[b - 30].close)) continue;
    const ch = channelAt(bars, b - 1);
    if (!ch) continue;
    const railAt = i => ch.m * (i - ch.w0) + ch.b, a = atr(bars, b - 1);
    if (!(bars[b - 1].close <= railAt(b - 1) + 0.5 * a) || !(bars[b].close > railAt(b) + BREAK_ATR * a)) continue;
    breaks++;
    let L0 = Infinity; for (let k = b - 10; k < b; k++) L0 = Math.min(L0, bars[k].low);
    for (let t = b + PB_MIN + 1; t <= Math.min(b + SCAN, bars.length - 2); t++) {
      let p = b; for (let k = b; k < t; k++) if (bars[k].high >= bars[p].high) p = k;
      const kk = t - 1 - p; if (kk < PB_MIN || kk > PB_MAX) continue;
      let lo = Infinity, ok = true; for (let k = p + 1; k < t; k++) { lo = Math.min(lo, bars[k].low); if (bars[k].low < railAt(k) - a) ok = false; }
      const rise = bars[p].high - L0; if (!(rise > 0) || !ok) continue;
      const r = (bars[p].high - lo) / rise; if (r < R_MIN || r > R_MAX) continue;
      if (!(slope(bars.slice(p + 1, t).map(x => x.high)) < 0)) continue;
      if (!(bars[t].close > Math.max(bars[t - 1].high, bars[t - 2].high, bars[t - 3].high) && bars[t].close > bars[t].open)) continue;
      const d = px[t][0], bucket = r < SPLIT ? 'cp_small' : 'cp_mid';
      lines.push([f.slice(0, 6), d, 'cp_all', 'primary', 'r' + r.toFixed(2), kk].join('\t'));
      lines.push([f.slice(0, 6), d, bucket, 'primary', 'r' + r.toFixed(2), kk].join('\t'));
      sigs++; break;
    }
  }
  if (lines.length) fs.writeSync(fd, lines.join('\n') + '\n');
  if (++n % 100 === 0) console.log(n, 'files', breaks, 'breakouts', sigs, 'signals');
}
fs.closeSync(fd);
console.log('DONE', n, 'files', breaks, 'breakouts', sigs, 'signals');
