'use strict';
// 연구용(2026-11-22 사용자 지시 "ㅇㅇ"): 수렴 모양 3종 상향 돌파 신호 (주문·VM 무관, 결과 보기 전 정의 고정).
//  tri1 = 고점선 하락 + 저점선 평평(하강 삼각형형) / tri3 = 고점선 평평 + 저점선 상승(상승 삼각형형) / tri2 = 그 밖의 수렴(대칭·쐐기)
// 창 W(40·60봉)은 돌파 전날 e 까지. 스윙 점: 좌우 3봉 중 최고/최저, e-3 이전만(확정 뒤). 각 선 2개 이상.
// 윗선 = 고점 회귀 기울기로 가장 높은 스윙 고점에 맞춘 선, 아랫선 = 저점 회귀 기울기로 가장 낮은 스윙 저점에 맞춘 선.
// 수렴: 끝 간격 <= 첫 스윙 간격의 70%. 평평 |s|<=0.08%/봉, 뚜렷한 기울기 >=0.15%/봉(종가 평균 대비). 형성 안에서만(종가가 윗선+0.3ATR 넘은 적 없음).
// 매수 신호 t: 종가 > 윗선(t)+0.3ATR 이고 전날은 아님(첫 돌파일). 열은 menu_scorecard_study.py 와 같다.
// 실행: node triangle_shape_batch.js <작업 폴더(cache/ 포함)> <out.tsv> [shard=0] [shards=1] [limit]
const fs = require('node:fs'), path = require('node:path');
const [lab, out, shardArg, shardsArg, limitArg] = process.argv.slice(2);
const CUTOFF = process.env.CUTOFF || '20261113', SHARD = Number(shardArg) || 0, SHARDS = Number(shardsArg) || 1;
const K = 3, FLAT = 0.0008, STEEP = 0.0015, SHRINK = 0.7, BRK = 0.3, WINDOWS = [40, 60];
const atr = (bars, i, n = 14) => { let s = 0, c = 0; for (let k = Math.max(1, i - n + 1); k <= i; k++) { s += Math.max(bars[k].high - bars[k].low, Math.abs(bars[k].high - bars[k - 1].close), Math.abs(bars[k].low - bars[k - 1].close)); c++; } return c ? s / c : 0; };
function fit(pts) { const n = pts.length; let sx = 0, sy = 0, sxx = 0, sxy = 0; pts.forEach(([x, y]) => { sx += x; sy += y; sxx += x * x; sxy += x * y; }); const d = n * sxx - sx * sx; return d ? (n * sxy - sx * sy) / d : 0; }
function formation(bars, e, W) {
  const from = e - W + 1; if (from < 1) return null;
  const hs = [], ls = [];
  for (let i = from + K; i <= e - K; i++) {
    let ph = true, pl = true;
    for (let k = i - K; k <= i + K; k++) { if (k === i) continue; if (bars[k].high >= bars[i].high) ph = false; if (bars[k].low <= bars[i].low) pl = false; }
    if (ph) hs.push([i, bars[i].high]); if (pl) ls.push([i, bars[i].low]);
  }
  if (hs.length < 2 || ls.length < 2) return null;
  let mean = 0; for (let k = from; k <= e; k++) mean += bars[k].close; mean /= W;
  const sH = fit(hs), sL = fit(ls), nH = sH / mean, nL = sL / mean;
  const aH = Math.max(...hs.map(([x, y]) => y - sH * x)), aL = Math.min(...ls.map(([x, y]) => y - sL * x));
  const up = i => sH * i + aH, lo = i => sL * i + aL;
  const first = Math.min(hs[0][0], ls[0][0]), g0 = up(first) - lo(first), g1 = up(e) - lo(e);
  if (!(g0 > 0) || !(g1 > 0) || g1 > SHRINK * g0 || !(nH < nL)) return null;
  if (Math.max(hs[hs.length - 1][0], ls[ls.length - 1][0]) - first < 15) return null;
  const a = atr(bars, e);
  for (let i = first; i <= e; i++) if (bars[i].close > up(i) + BRK * a) return null;
  if (bars[e].close < lo(e) - BRK * a) return null;
  let cls;
  if (Math.abs(nH) <= FLAT && nL >= STEEP) cls = 'tri3';
  else if (Math.abs(nL) <= FLAT && nH <= -STEEP) cls = 'tri1';
  else cls = 'tri2';
  return { cls, up, a, n: hs.length + ls.length };
}
const files = fs.readdirSync(path.join(lab, 'cache')).filter(f => f.endsWith('.json')).sort().filter((_, i) => i % SHARDS === SHARD).slice(0, Number(limitArg) || 1e9);
const fd = fs.openSync(out, 'w');
fs.writeSync(fd, ['code', 'd', 'group', 'kind', 'stage', 'score'].join('\t') + '\n');
let n = 0, sigs = 0;
for (const f of files) {
  const px = JSON.parse(fs.readFileSync(path.join(lab, 'cache', f), 'utf8')).px.filter(r => r[0] < CUTOFF && r[1] > 0 && r[2] > 0 && r[3] > 0 && r[4] > 0);
  const bars = px.map(r => ({ open: r[1], high: r[2], low: r[3], close: r[4] }));
  const lines = [];
  for (const W of WINDOWS) {
    for (let t = 70; t < bars.length - 1; t++) {
      const fm = formation(bars, t - 1, W);
      if (!fm || !(bars[t].close > fm.up(t) + BRK * fm.a)) continue;
      // 첫 돌파일(전날은 같은 형성에서 안 뚫렸음) - 형성 조건이 전날 종가 비돌파를 이미 요구한다
      const d = px[t][0];
      lines.push([f.slice(0, 6), d, fm.cls + '_w' + W, 'primary', '', fm.n].join('\t'));
      lines.push([f.slice(0, 6), d, 'triAny_w' + W, 'primary', fm.cls, fm.n].join('\t'));
      sigs++;
    }
  }
  if (lines.length) fs.writeSync(fd, lines.join('\n') + '\n');
  if (++n % 200 === 0) console.log(n, 'files', sigs, 'signals');
}
fs.closeSync(fd);
console.log('DONE', n, 'files', sigs, 'signals');
