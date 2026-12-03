'use strict';
// 연구용(2026-12-03): 파동 밴드의 '직전 반대 파동 각도 대비 배수'(PR #1420)가 이후 수익과 관계있는지 검증한다. 주문·VM 설정과 무관.
// 파동은 차트와 같은 공통 js/auto-wave.js 중파동(3xATR 되돌림 확정, 박스 제외)을 쓰고, 각도·배수 식은 js/chart-core.js applyWaveLegs 와 같다.
//   각도 = atan((끝값-시작값) / 시작봉 ATR(14) / 봉 수), 배수 = |이번 각도| / |직전 반대 파동 각도| (직전 2° 미만이면 '횡보').
// 차이: 하루 이틀짜리 튐 합치기(차트 표시용)는 뒤 파동을 봐야 해서 쓰지 않는다.
// 미래 정보 차단: analyze 는 확정 파동이 prefix 와 같다(auto-wave.js 머리말). 진입은 판정 봉 다음 날 시가.
//   A(상승 시작 확정): 직전 하락 파동의 저점이 확정된 봉 t. 차트가 그 순간 보여 주는 '진행 중' 상승 각도(t 종가까지)로 배수를 잰다.
//   B(상승 파동 확정): 상승 파동의 고점이 3xATR 되돌림으로 확정된 봉 t. 최종 상승 각도로 배수를 잰다(강한 상승 뒤 눌림에서 사면 어떤가).
//   C(2026-12-03 재검증, 사용자 차트 지적): A와 같은 진입이지만 '하락 파동이 직전 상승보다 몇 배 가파른가'로 나눈다.
//     고정 보유 5~120봉 외에 파동 추종 청산(이번 상승 파동의 고점이 확정된 봉 다음 날 시가 매도)과 직전 고점 회복률도 잰다.
//     파동 추종 비교군 = 같은 진입일~청산일의 전종목 동일가중 지수(종가 기준 근사).
// 출력: 이벤트 TSV(code, mode, 날짜, 각도, 배수, 5/10/20일 수익, 같은 날 전종목 평균 대비 초과, 보유 중 최저) + 요약.
// 실행: node wave_ratio_study.js <작업 폴더(cache/ 포함)> <out 폴더>   (캐시는 spring_export_cache.py 형식)
const fs = require('node:fs'), path = require('node:path');
const AW = require('../../js/auto-wave.js');
const [lab, outDir] = process.argv.slice(2);
const HS = [5, 10, 20, 60, 120], COST = Number(process.env.COST || 0.3) / 100;   // 왕복 비용(수수료+세금+슬리피지) 기본 0.3%
const CUTOFF = process.env.CUTOFF || '99999999';
fs.mkdirSync(outDir, { recursive: true });
// 보통주 필터(선택): CODES=<json 파일>에 들어 있는 6자리 코드만, 우선주(끝자리 0 아님) 제외
let CODES = null;
if (process.env.CODES) { CODES = new Set(); (function walk(v) { if (typeof v === 'string') { if (/^\d{6}$/.test(v)) CODES.add(v); } else if (Array.isArray(v)) v.forEach(walk); else if (v && typeof v === 'object') Object.entries(v).forEach(([k, x]) => { if (/^\d{6}$/.test(k)) CODES.add(k); walk(x); }); })(JSON.parse(fs.readFileSync(process.env.CODES, 'utf8'))); console.error('codes', CODES.size); }
const dayRet = {};      // d -> [sum close/prevclose-1, n] 전종목 동일가중 지수

function atrs(list) {   // chart-core waveBandPoints 와 같은 ATR(첫 봉 TR 시작, 13/14 평활)
  let atr = null; return list.map((b, i) => {
    const pc = i ? list[i - 1].close : b.close;
    const tr = Math.max(b.high - b.low, Math.abs(b.high - pc), Math.abs(b.low - pc));
    atr = atr == null ? tr : (atr * 13 + tr) / 14; return atr;
  });
}
const ang = (p0, p1, atr, n) => Math.atan((p1 - p0) / atr / n) * 180 / Math.PI;

// 1차: 같은 날짜(진입일) 전종목 평균 수익(비교군)과 이벤트를 모은다
const uni = {};          // d -> {h: [sum, n]}
const events = [];
const files = fs.readdirSync(path.join(lab, 'cache')).filter(f => f.endsWith('.json')).sort();
let nf = 0;
for (const f of files) {
  const raw = JSON.parse(fs.readFileSync(path.join(lab, 'cache', f), 'utf8')).px
    .filter(r => r[0] < CUTOFF && r[1] > 0 && r[2] > 0 && r[3] > 0 && r[4] > 0);
  if (raw.length < 120) continue;
  if (CODES && (!CODES.has(f.slice(0, 6)) || f[5] !== '0')) continue;
  const list = raw.map(r => ({ date: r[0], open: +r[1], high: +r[2], low: +r[3], close: +r[4], volume: +r[5] || 0 }));
  const A = atrs(list), N = list.length;
  // 거래대금 20일 평균(진입 판단일까지, 원)
  const tv = []; let s = 0;
  for (let i = 0; i < N; i++) { s += list[i].close * list[i].volume; if (i >= 20) s -= list[i - 20].close * list[i - 20].volume; tv[i] = i >= 19 ? s / 20 : null; }
  const fwd = t => {   // t 판정 → t+1 시가 매수, t+h 종가 매도
    const e = t + 1; if (e >= N) return null;
    const px0 = list[e].open, o = { entry: list[e].date, r: {}, mae: {} };
    let lo = Infinity;
    for (let k = e; k < N && k <= t + HS[HS.length - 1]; k++) {
      lo = Math.min(lo, list[k].low); const h = k - t;
      if (HS.includes(h)) { o.r[h] = list[k].close / px0 - 1 - COST; o.mae[h] = lo / px0 - 1; }
    }
    return o;
  };
  for (let i = 1; i < N; i++) { const dr = dayRet[list[i].date] || (dayRet[list[i].date] = [0, 0]); const r = list[i].close / list[i - 1].close - 1; if (Math.abs(r) < 0.5) { dr[0] += r; dr[1]++; } }
  for (let t = 60; t < N - 1; t++) {   // 비교군: 모든 종목·모든 날(60봉 이후) 같은 방식 진입
    const o = fwd(t); if (!o) continue;
    const u = uni[o.entry] || (uni[o.entry] = Object.fromEntries(HS.map(h => [h, [0, 0]])));
    HS.forEach(h => { if (o.r[h] != null) { u[h][0] += o.r[h]; u[h][1]++; } });
  }
  let legs;
  try { legs = AW.analyze(list).levels.medium || []; } catch (e) { legs = []; }
  legs = legs.filter(w => !w.isBox && (w.kind === 'up' || w.kind === 'down') && w.end > w.start).sort((a, b) => a.start - b.start);
  for (let k = 1; k < legs.length; k++) {
    const D = legs[k - 1], U = legs[k];
    if (D.kind !== 'down' || !D.confirmed) continue;
    const dAng = ang(D.startPrice, D.endPrice, A[D.start], D.end - D.start);
    const base = { code: f.slice(0, 6), dAng, dBars: D.end - D.start, dPct: (D.endPrice / D.startPrice - 1) * 100 };
    // A: 하락 저점 확정 봉(= 상승 파동 시작이 차트에 처음 보이는 봉)
    const tA = D.confirmedIndex;
    if (tA != null && tA > D.end && tA < N - 1 && U.kind === 'up' && U.start === D.end) {
      const uAng = ang(U.startPrice, list[tA].close, A[U.start], tA - U.start);
      const o = fwd(tA); if (o) events.push(Object.assign({ mode: 'A', t: list[tA].date, uAng, uBars: tA - U.start, tv: tv[tA] }, base, o));
      // C: 하락 파동 / 직전 상승 파동 각도 배수
      const P = k >= 2 ? legs[k - 2] : null;
      if (o && P && P.kind === 'up' && P.end === D.start) {
        const pAng = ang(P.startPrice, P.endPrice, A[P.start], P.end - P.start);
        const c = Object.assign({ mode: 'C', t: list[tA].date, uAng: pAng, uBars: P.end - P.start, tv: tv[tA], dnRatio: Math.abs(pAng) >= 2 ? Math.abs(dAng) / Math.abs(pAng) : null }, base, o);
        const e = tA + 1, px0 = list[e].open;
        // 파동 추종 청산: 이번 상승 파동 고점이 확정된 봉 다음 날 시가
        if (U.confirmed && U.confirmedIndex != null && U.confirmedIndex + 1 < N && U.confirmedIndex >= e) {
          const xi = U.confirmedIndex + 1; let lo = Infinity; for (let q = e; q <= xi; q++) lo = Math.min(lo, list[q].low);
          c.wave = { r: list[xi].open / px0 - 1 - COST, bars: xi - e, exit: list[xi].date, mae: lo / px0 - 1 };
        } else c.waveOpen = true;
        // 직전 고점(하락 시작가) 회복: 120봉 안 고가가 닿았나
        for (let q = e; q < N && q <= e + 120; q++) if (list[q].high >= D.startPrice) { c.recover = q - e; break; }
        c.recoverKnown = c.recover != null || e + 120 < N;
        events.push(c);
      }
    }
    // B: 상승 고점 확정 봉
    if (U.kind === 'up' && U.confirmed && U.start === D.end && U.confirmedIndex != null && U.confirmedIndex < N - 1) {
      const tB = U.confirmedIndex, uAng = ang(U.startPrice, U.endPrice, A[U.start], U.end - U.start);
      const o = fwd(tB); if (o) events.push(Object.assign({ mode: 'B', t: list[tB].date, uAng, uBars: U.end - U.start, tv: tv[tB] }, base, o));
    }
  }
  if (++nf % 500 === 0) console.error(nf, 'files', events.length, 'events');
}
// 2차: 초과수익·등급
const den = e => e.mode === 'C' ? e.uAng : e.dAng;   // C는 직전 상승 각도가 분모
const grade = e => Math.abs(den(e)) < 2 ? '0_횡보' : (e.ratio >= 3 ? '4_매우셈(3배↑)' : e.ratio >= 1.25 ? '3_셈(1.25~3)' : e.ratio > 0.8 ? '2_대칭(0.8~1.25)' : '1_약함(0.8↓)');
const BINS = [0, 0.5, 0.8, 1.25, 2, 3, 5, 10, Infinity];
const bin = e => { if (Math.abs(den(e)) < 2) return '횡보'; for (let i = 0; i < BINS.length - 1; i++) if (e.ratio < BINS[i + 1]) return String(i).padStart(2, '0') + '_' + BINS[i] + '~' + BINS[i + 1]; };
for (const e of events) {
  e.ratio = e.mode === 'C' ? e.dnRatio : Math.abs(e.dAng) >= 2 ? Math.abs(e.uAng) / Math.abs(e.dAng) : null;
  e.grade = grade(e); e.bin = bin(e);
  e.x = {}; HS.forEach(h => { const u = uni[e.entry] && uni[e.entry][h]; if (e.r[h] != null && u && u[1] > 50) e.x[h] = e.r[h] - u[0] / u[1]; });
  e.year = e.t.slice(0, 4);
}
// 전종목 동일가중 지수(종가)와 파동 추종 초과수익
const DATES = Object.keys(dayRet).sort(), IDX = {}, PREV = {};
let lvl = 1; DATES.forEach((d, i) => { const r = dayRet[d]; if (r[1] > 50) lvl *= 1 + r[0] / r[1]; IDX[d] = lvl; PREV[d] = i ? DATES[i - 1] : d; });
for (const e of events) if (e.wave) e.wave.x = e.wave.r - (IDX[e.wave.exit] / IDX[PREV[e.entry]] - 1);
const tsv = fs.openSync(path.join(outDir, 'events.tsv'), 'w');
fs.writeSync(tsv, ['code', 'mode', 't', 'entry', 'dAng', 'dBars', 'dPct', 'uAng', 'uBars', 'ratio', 'grade', 'tv20', ...HS.map(h => 'r' + h), ...HS.map(h => 'x' + h), ...HS.map(h => 'mae' + h)].join('\t') + '\n');
for (const e of events) fs.writeSync(tsv, [e.code, e.mode, e.t, e.entry, e.dAng.toFixed(2), e.dBars, e.dPct.toFixed(2), e.uAng.toFixed(2), e.uBars, e.ratio == null ? '' : e.ratio.toFixed(3), e.grade, e.tv == null ? '' : Math.round(e.tv),
  ...HS.map(h => e.r[h] == null ? '' : e.r[h].toFixed(5)), ...HS.map(h => e.x[h] == null ? '' : e.x[h].toFixed(5)), ...HS.map(h => e.mae[h] == null ? '' : e.mae[h].toFixed(5))].join('\t') + '\n');
fs.closeSync(tsv);

function stat(arr, h) {
  const r = arr.map(e => e.r[h]).filter(v => v != null), x = arr.map(e => e.x[h]).filter(v => v != null);
  if (!r.length) return null;
  const m = v => v.reduce((a, b) => a + b, 0) / v.length, sorted = r.slice().sort((a, b) => a - b);
  const mx = x.length ? m(x) : NaN, sd = x.length > 1 ? Math.sqrt(x.reduce((a, b) => a + (b - mx) ** 2, 0) / (x.length - 1)) : NaN;
  // 진입일별 평균 수익을 날짜순으로 누적한 곡선의 최대 낙폭(%p, 단리 누적, 동일 비중 근사)
  const byD = {}; arr.forEach(e => { if (e.r[h] != null) (byD[e.entry] = byD[e.entry] || []).push(e.r[h]); });
  let cum = 0, peak = 0, mdd = 0; Object.keys(byD).sort().forEach(d => { cum += m(byD[d]); peak = Math.max(peak, cum); mdd = Math.min(mdd, cum - peak); });
  const mae = arr.map(e => e.mae[h]).filter(v => v != null);
  return { n: r.length, mean: m(r) * 100, med: sorted[sorted.length >> 1] * 100, win: r.filter(v => v > 0).length / r.length * 100,
    ex: mx * 100, t: mx / (sd / Math.sqrt(x.length)), mae: m(mae) * 100, mdd: mdd * 100 };
}
const lines = [];
const fmt = (s) => s ? [s.n, s.mean.toFixed(2), s.med.toFixed(2), s.win.toFixed(1), s.ex.toFixed(2), s.t.toFixed(2), s.mae.toFixed(2), s.mdd.toFixed(1)].join('\t') : '';
const head = ['mode', 'filter', 'group', ...HS.flatMap(h => ['n' + h, 'mean' + h, 'med' + h, 'win' + h, 'ex' + h, 't' + h, 'mae' + h, 'mdd' + h])].join('\t');
lines.push(head);
// 비교군: 전종목·전 거래일 무작위(동일 진입 방식) 평균
const uAll = {}; HS.forEach(h => { let sm = 0, c = 0, w = 0; Object.values(uni).forEach(u => { sm += u[h][0]; c += u[h][1]; }); uAll[h] = { mean: sm / c * 100, n: c }; });
const LIQ = 1e9;   // 거래대금 20일 평균 10억 원 이상
for (const mode of ['A', 'B']) for (const flt of ['all', 'liq10억']) {
  const base = events.filter(e => e.mode === mode && (flt === 'all' || (e.tv != null && e.tv >= LIQ)));
  const row = (g, arr) => lines.push([mode, flt, g, ...HS.map(h => fmt(stat(arr, h)))].join('\t'));
  row('ALL', base);
  [...new Set(base.map(e => e.grade))].sort().forEach(g => row('grade:' + g, base.filter(e => e.grade === g)));
  [...new Set(base.map(e => e.bin))].sort().forEach(g => row('bin:' + g, base.filter(e => e.bin === g)));
  for (const y of [...new Set(base.map(e => e.year))].sort())
    [...new Set(base.map(e => e.grade))].sort().forEach(g => row('y' + y + ':' + g, base.filter(e => e.year === y && e.grade === g)));
}
for (const mode of ['C']) for (const flt of ['all', 'liq10억']) {
  const base = events.filter(e => e.mode === mode && (flt === 'all' || (e.tv != null && e.tv >= LIQ)));
  const row = (g, arr) => lines.push([mode, flt, g, ...HS.map(h => fmt(stat(arr, h)))].join('\t'));
  row('ALL', base);
  [...new Set(base.map(e => e.grade))].sort().forEach(g => row('grade:' + g, base.filter(e => e.grade === g)));
  [...new Set(base.map(e => e.bin))].sort().forEach(g => row('bin:' + g, base.filter(e => e.bin === g)));
  for (const y of [...new Set(base.map(e => e.year))].sort())
    [...new Set(base.map(e => e.grade))].sort().forEach(g => row('y' + y + ':' + g, base.filter(e => e.year === y && e.grade === g)));
}
fs.writeFileSync(path.join(outDir, 'summary.tsv'), lines.join('\n') + '\n');
// 모드 C 파동 추종 청산·고점 회복
function wstat(arr) {
  const w = arr.filter(e => e.wave).map(e => e.wave); if (!w.length) return null;
  const m = v => v.reduce((a, b) => a + b, 0) / v.length, r = w.map(v => v.r), x = w.map(v => v.x).filter(Number.isFinite), sr = r.slice().sort((a, b) => a - b);
  const mx = m(x), sd = Math.sqrt(x.reduce((a, b) => a + (b - mx) ** 2, 0) / Math.max(1, x.length - 1));
  const byD = {}; arr.forEach(e => { if (e.wave) (byD[e.wave.exit] = byD[e.wave.exit] || []).push(e.wave.r); });
  let cum = 0, peak = 0, mdd = 0; Object.keys(byD).sort().forEach(d => { cum += m(byD[d]); peak = Math.max(peak, cum); mdd = Math.min(mdd, cum - peak); });
  const rk = arr.filter(e => e.recoverKnown), rec = rk.filter(e => e.recover != null), rb = rec.map(e => e.recover).sort((a, b) => a - b);
  const bars = w.map(v => v.bars).sort((a, b) => a - b);
  return [arr.length, w.length, arr.filter(e => e.waveOpen).length, (m(r) * 100).toFixed(2), (sr[sr.length >> 1] * 100).toFixed(2), (r.filter(v => v > 0).length / r.length * 100).toFixed(1),
    (mx * 100).toFixed(2), (mx / (sd / Math.sqrt(x.length))).toFixed(2), bars[bars.length >> 1], (m(w.map(v => v.mae)) * 100).toFixed(2), (mdd * 100).toFixed(1),
    rk.length, rk.length ? (rec.length / rk.length * 100).toFixed(1) : '', rb.length ? rb[rb.length >> 1] : ''].join('\t');
}
const wl = [['filter', 'group', 'n', 'nWave', 'nOpen', 'mean', 'med', 'win', 'exIdx', 't', 'medBars', 'mae', 'mddExitCurve', 'nRecKnown', 'recover120%', 'medRecBars'].join('\t')];
for (const flt of ['all', 'liq10억']) {
  const base = events.filter(e => e.mode === 'C' && (flt === 'all' || (e.tv != null && e.tv >= LIQ)));
  const row = (g, arr) => { const s = wstat(arr); if (s) wl.push([flt, g, s].join('\t')); };
  row('ALL', base);
  [...new Set(base.map(e => e.grade))].sort().forEach(g => row('grade:' + g, base.filter(e => e.grade === g)));
  [...new Set(base.map(e => e.bin))].sort().forEach(g => row('bin:' + g, base.filter(e => e.bin === g)));
  for (const y of [...new Set(base.map(e => e.year))].sort())
    [...new Set(base.map(e => e.grade))].sort().forEach(g => row('y' + y + ':' + g, base.filter(e => e.year === y && e.grade === g)));
}
fs.writeFileSync(path.join(outDir, 'summary_wave.tsv'), wl.join('\n') + '\n');
const meta = { files: nf, events: events.length, cost_pct: COST * 100, universe: HS.map(h => ({ h, mean_pct: +uAll[h].mean.toFixed(3), n: uAll[h].n })),
  range: [events.reduce((a, e) => a < e.t ? a : e.t, '99999999'), events.reduce((a, e) => a > e.t ? a : e.t, '0')] };
fs.writeFileSync(path.join(outDir, 'meta.json'), JSON.stringify(meta, null, 1));
console.log(JSON.stringify(meta));
