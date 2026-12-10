'use strict';
// 연구용(2026-12-03, 사용자 지적 "상승 전환이 아니라 각도가 먼저야. 전환은 이미 늦어"): 상승 전환 확정(3xATR) 전에
// 진행 중 상승의 초기 각도가 직전 하락 각도 대비 몇 배인지로 신호를 잡는다. 주문·VM과 무관.
// 그 시점에 보이는 것만 쓴다:
//   - 하락 시작 고점: 공통 js/auto-wave.js 중파동 고점(그 고점이 3xATR 하락으로 확정된 봉 startConfirmedIndex 이후에만 사용).
//   - 현재 저점 L: 고점 이후 t일까지 가장 낮은 저가(새 저점이 나오면 바뀐다). 하락 각도 = atan((L-고점)/고점 ATR/봉 수).
//   - 상승 각도 = atan((t 종가 - L)/L 봉 ATR/(t - L 봉)). 배수 = 상승 각도/|하락 각도| (차트와 같은 식, 하락 2° 미만은 횡보).
// 신호(각 저점 후보마다 한 번, 더 낮은 저점이 나오면 다시 무장):
//   E1: 종가가 L + 1xATR 이상으로 처음 올라선 봉(1ATR 상승 시점).
//   E2: L 이후 3봉째 봉(그 사이 새 저점 없고 종가 > L).
// 평가 범위: 하락 고점 확정 봉부터 그 하락의 저점 확정 봉(상승 전환 확정)까지. 그 뒤는 전환 확정 진입(모드 C)과 같다.
// 출력: wave_ratio_target.js 가 읽는 events.tsv 형식(code, mode, t, entry, ratio, grade, tv20 + 참고 열).
// 실행: CODES=<보통주 json> node wave_angle_early.js <작업 폴더(cache/)> <out events.tsv>
const fs = require('node:fs'), path = require('node:path');
const AW = require('../../js/auto-wave.js');
const [lab, outFile] = process.argv.slice(2);
let CODES = null;
if (process.env.CODES) { CODES = new Set(); (function walk(v) { if (typeof v === 'string') { if (/^\d{6}$/.test(v)) CODES.add(v); } else if (Array.isArray(v)) v.forEach(walk); else if (v && typeof v === 'object') Object.entries(v).forEach(([k, x]) => { if (/^\d{6}$/.test(k)) CODES.add(k); walk(x); }); })(JSON.parse(fs.readFileSync(process.env.CODES, 'utf8'))); }
function atrs(list) { let atr = null; return list.map((b, i) => { const pc = i ? list[i - 1].close : b.close; const tr = Math.max(b.high - b.low, Math.abs(b.high - pc), Math.abs(b.low - pc)); atr = atr == null ? tr : (atr * 13 + tr) / 14; return atr; }); }
const ang = (p0, p1, atr, n) => Math.atan((p1 - p0) / atr / n) * 180 / Math.PI;
const grade = (r, dAng) => Math.abs(dAng) < 2 ? '0_횡보' : (r >= 3 ? '4_매우셈(3배↑)' : r >= 1.25 ? '3_셈(1.25~3)' : r > 0.8 ? '2_대칭(0.8~1.25)' : '1_약함(0.8↓)');
const fd = fs.openSync(outFile, 'w');
fs.writeSync(fd, ['code', 'mode', 't', 'entry', 'dAng', 'dBars', 'uAng', 'uBars', 'ratio', 'grade', 'tv20', 'lagToConfirm'].join('\t') + '\n');
const files = fs.readdirSync(path.join(lab, 'cache')).filter(f => f.endsWith('.json')).sort();
let nf = 0, ne = 0;
for (const f of files) {
  const code = f.slice(0, 6);
  if (CODES && (!CODES.has(code) || code[5] !== '0')) continue;
  const raw = JSON.parse(fs.readFileSync(path.join(lab, 'cache', f), 'utf8')).px.filter(r => r[1] > 0 && r[2] > 0 && r[3] > 0 && r[4] > 0);
  if (raw.length < 120) continue;
  const list = raw.map(r => ({ date: r[0], open: +r[1], high: +r[2], low: +r[3], close: +r[4], volume: +r[5] || 0 }));
  const N = list.length, A = atrs(list);
  const tv = []; let s = 0;
  for (let i = 0; i < N; i++) { s += list[i].close * list[i].volume; if (i >= 20) s -= list[i - 20].close * list[i - 20].volume; tv[i] = i >= 19 ? s / 20 : null; }
  let legs; try { legs = AW.analyze(list).levels.medium || []; } catch (e) { legs = []; }
  legs = legs.filter(w => !w.isBox && w.kind === 'down' && w.end > w.start && w.startConfirmedIndex != null);
  const rows = [];
  for (const D of legs) {
    const H = D.startPrice, h = D.start, stopAt = D.confirmed && D.confirmedIndex != null ? D.confirmedIndex : N - 2;
    let L = Infinity, iL = -1, fired1 = false, fired2 = false;
    for (let i = h + 1; i <= stopAt && i < N - 1; i++) {
      if (list[i].low < L) { L = list[i].low; iL = i; fired1 = fired2 = false; }
      if (i < D.startConfirmedIndex || i === iL) continue;   // 고점이 아직 확정 안 됐거나 오늘이 새 저점
      const dAng = ang(H, L, A[h], iL - h), uAng = ang(L, list[i].close, A[iL], i - iL);
      const ratio = Math.abs(dAng) >= 2 ? Math.abs(uAng) / Math.abs(dAng) : null;
      const emit = mode => rows.push([code, mode, list[i].date, list[i + 1].date, dAng.toFixed(2), iL - h, uAng.toFixed(2), i - iL, ratio == null ? '' : ratio.toFixed(3), grade(ratio, dAng), tv[i] == null ? '' : Math.round(tv[i]), D.confirmed ? D.confirmedIndex - i : ''].join('\t'));
      if (!fired1 && list[i].close >= L + A[iL]) { fired1 = true; emit('E1'); }
      if (!fired2 && i - iL === 3 && list[i].close > L) { fired2 = true; emit('E2'); }
    }
  }
  if (rows.length) fs.writeSync(fd, rows.join('\n') + '\n');
  ne += rows.length;
  if (++nf % 500 === 0) console.error(nf, 'files', ne);
}
fs.closeSync(fd);
console.log(JSON.stringify({ files: nf, events: ne }));
