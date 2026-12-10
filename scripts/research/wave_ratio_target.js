'use strict';
// 연구용(2026-12-03, 사용자 지적 "고가 기준으로 보면 된다"): wave_ratio_study.js 가 낸 이벤트(events.tsv)를 고가 기준으로 다시 잰다. 주문·VM과 무관.
//   진입 = 판정 봉 다음 날 시가(events.tsv 의 entry). 보유 창 N = 20/60/120봉(진입 봉 포함, 판정 봉 t 기준 t+1..t+N).
//   1) 목표가 도달률: 창 안 고가가 진입가 +5/+10/+20/+30% 에 닿은 비율, 닿기까지 봉 수(진입 봉 = 1), 창 안 최대 상승폭(MFE).
//   2) 지정가 매도: 고가가 목표에 닿으면 목표가 체결(그 봉 시가가 이미 목표 위면 시가 체결), 못 닿으면 N봉째 종가 청산. 왕복 비용 차감.
//   3) 손절 -10% 병행: 저가가 손절가에 닿으면 손절가 체결(시가가 이미 아래면 시가). 같은 봉에 목표·손절이 둘 다 닿으면 손절 먼저(보수적).
// 비교군: 같은 진입일 전종목(보통주 필터 동일) 무작위 진입에 같은 규칙을 적용한 평균. 초과 = 이벤트 - 같은 날 비교군 평균.
// 실행: CODES=<보통주 json> node wave_ratio_target.js <작업 폴더(cache/)> <events.tsv> <out 폴더>
const fs = require('node:fs'), path = require('node:path');
const [lab, evFile, outDir] = process.argv.slice(2);
const COST = Number(process.env.COST || 0.3) / 100, STOP = 0.10;
const WS = [20, 60, 120], TS = [0.05, 0.10, 0.20, 0.30], MAXW = 120;
fs.mkdirSync(outDir, { recursive: true });
let CODES = null;
if (process.env.CODES) { CODES = new Set(); (function walk(v) { if (typeof v === 'string') { if (/^\d{6}$/.test(v)) CODES.add(v); } else if (Array.isArray(v)) v.forEach(walk); else if (v && typeof v === 'object') Object.entries(v).forEach(([k, x]) => { if (/^\d{6}$/.test(k)) CODES.add(k); walk(x); }); })(JSON.parse(fs.readFileSync(process.env.CODES, 'utf8'))); }

// 이벤트 읽기
const lines = fs.readFileSync(evFile, 'utf8').trim().split('\n'), H = lines[0].split('\t'), col = n => H.indexOf(n);
const evByCode = {};
for (const l of lines.slice(1)) {
  const c = l.split('\t');
  const e = { code: c[col('code')], mode: c[col('mode')], t: c[col('t')], entry: c[col('entry')], ratio: c[col('ratio')] === '' ? null : +c[col('ratio')], grade: c[col('grade')], tv: c[col('tv20')] === '' ? null : +c[col('tv20')] };
  (evByCode[e.code] = evByCode[e.code] || []).push(e);
}
const KEYS = [];   // 결과 키: hit_T_W(0/1), bars_T_W, mfe_W, lim_T_W, ls_T_W(손절 병행)
WS.forEach(w => { KEYS.push('mfe_' + w); TS.forEach(T => { const p = Math.round(T * 100); KEYS.push('hit' + p + '_' + w, 'lim' + p + '_' + w, 'ls' + p + '_' + w); }); });

function sim(list, e) {   // e = 진입 봉 인덱스
  const N = list.length, p0 = list[e].open; if (!(p0 > 0)) return null;
  const firstHit = TS.map(() => null), lvl = TS.map(T => p0 * (1 + T)), stopLv = p0 * (1 - STOP);
  let stopAt = null, mx = 0; const out = {};
  for (let k = e; k < N && k < e + MAXW; k++) {
    const b = list[k], n = k - e + 1;
    mx = Math.max(mx, b.high / p0 - 1);
    TS.forEach((T, j) => { if (firstHit[j] == null && b.high >= lvl[j]) firstHit[j] = k; });
    if (stopAt == null && b.low <= stopLv) stopAt = k;
    if (WS.includes(n)) {
      out['mfe_' + n] = mx;
      TS.forEach((T, j) => {
        const p = Math.round(T * 100), hit = firstHit[j] != null;
        out['hit' + p + '_' + n] = hit ? 1 : 0;
        if (hit) out['bars' + p + '_' + n] = firstHit[j] - e + 1;
        const fill = i => Math.max(list[i].open, lvl[j]) / p0 - 1;   // 시가가 목표 위면 시가 체결
        out['lim' + p + '_' + n] = (hit ? fill(firstHit[j]) : b.close / p0 - 1) - COST;
        const sHit = stopAt != null;
        if (sHit && (!hit || stopAt <= firstHit[j])) out['ls' + p + '_' + n] = Math.min(list[stopAt].open, stopLv) / p0 - 1 - COST;
        else out['ls' + p + '_' + n] = (hit ? fill(firstHit[j]) : b.close / p0 - 1) - COST;
        out['xd' + p + '_' + n] = list[hit ? firstHit[j] : k].date;          // 지정가 청산일(곡선용)
      });
    }
  }
  return out;
}

const uni = {};   // entry date -> {key: [sum, n]}
const events = [];
const files = fs.readdirSync(path.join(lab, 'cache')).filter(f => f.endsWith('.json')).sort();
let nf = 0;
for (const f of files) {
  const code = f.slice(0, 6);
  if (CODES && (!CODES.has(code) || code[5] !== '0')) continue;
  const raw = JSON.parse(fs.readFileSync(path.join(lab, 'cache', f), 'utf8')).px.filter(r => r[1] > 0 && r[2] > 0 && r[3] > 0 && r[4] > 0);
  if (raw.length < 120) continue;
  const list = raw.map(r => ({ date: r[0], open: +r[1], high: +r[2], low: +r[3], close: +r[4] }));
  const idx = {}; list.forEach((b, i) => { idx[b.date] = i; });
  for (let e = 61; e < list.length; e++) {
    const o = sim(list, e); if (!o) continue;
    const u = uni[list[e].date] || (uni[list[e].date] = {});
    for (const k of KEYS) if (o[k] != null) { const a = u[k] || (u[k] = [0, 0]); a[0] += o[k]; a[1]++; }
  }
  for (const ev of evByCode[code] || []) {
    const e = idx[ev.entry]; if (e == null) continue;
    const o = sim(list, e); if (o) events.push(Object.assign(ev, { o }));
  }
  if (++nf % 500 === 0) console.error(nf, 'files');
}
const m = v => v.reduce((a, b) => a + b, 0) / v.length;
function stat(arr, w) {
  const row = [];
  const has = arr.filter(e => e.o['mfe_' + w] != null); if (!has.length) return null;
  const ux = k => has.map(e => { const u = uni[e.entry] && uni[e.entry][k]; return u && u[1] > 50 ? e.o[k] - u[0] / u[1] : null; }).filter(v => v != null);
  const mfe = has.map(e => e.o['mfe_' + w]).sort((a, b) => a - b);
  row.push(has.length, (m(mfe) * 100).toFixed(1), (mfe[mfe.length >> 1] * 100).toFixed(1));
  for (const T of TS) {
    const p = Math.round(T * 100), hk = 'hit' + p + '_' + w;
    const hr = m(has.map(e => e.o[hk])) * 100, hx = ux(hk), bars = has.map(e => e.o['bars' + p + '_' + w]).filter(v => v != null).sort((a, b) => a - b);
    const lim = has.map(e => e.o['lim' + p + '_' + w]), lx = ux('lim' + p + '_' + w), ls = has.map(e => e.o['ls' + p + '_' + w]), lsx = ux('ls' + p + '_' + w);
    const t = v => { const mu = m(v), sd = Math.sqrt(v.reduce((a, b) => a + (b - mu) ** 2, 0) / Math.max(1, v.length - 1)); return (mu / (sd / Math.sqrt(v.length))).toFixed(2); };
    // 지정가 매도 청산일 기준 일별 평균 누적(단리, %p) 최대 낙폭
    const byD = {}; has.forEach(e => { const d = e.o['xd' + p + '_' + w]; (byD[d] = byD[d] || []).push(e.o['lim' + p + '_' + w]); });
    let cum = 0, peak = 0, mdd = 0; Object.keys(byD).sort().forEach(d => { cum += m(byD[d]); peak = Math.max(peak, cum); mdd = Math.min(mdd, cum - peak); });
    row.push(hr.toFixed(1), (m(hx) * 100).toFixed(1), bars.length ? bars[bars.length >> 1] : '',
      (m(lim) * 100).toFixed(2), (lim.filter(v => v > 0).length / lim.length * 100).toFixed(1), (m(lx) * 100).toFixed(2), t(lx), (mdd * 100).toFixed(0),
      (m(ls) * 100).toFixed(2), (ls.filter(v => v > 0).length / ls.length * 100).toFixed(1), (m(lsx) * 100).toFixed(2), t(lsx));
  }
  return row.join('\t');
}
const head = ['mode', 'filter', 'win', 'group', 'n', 'mfeMean', 'mfeMed', ...TS.flatMap(T => { const p = Math.round(T * 100); return ['hit' + p, 'hitEx' + p, 'medBars' + p, 'lim' + p, 'limWin' + p, 'limEx' + p, 'limT' + p, 'limMdd' + p, 'ls' + p, 'lsWin' + p, 'lsEx' + p, 'lsT' + p]; })];
const out = [head.join('\t')];
const MODES = (process.env.MODES || 'A,B,C').split(',');
for (const mode of MODES) for (const flt of ['all', 'liq10억']) {
  const base = events.filter(e => e.mode === mode && (flt === 'all' || (e.tv != null && e.tv >= 1e9)));
  for (const w of WS) {
    const row = (g, arr) => { const s = stat(arr, w); if (s) out.push([mode, flt, w, g, s].join('\t')); };
    row('ALL', base);
    [...new Set(base.map(e => e.grade))].sort().forEach(g => row('grade:' + g, base.filter(e => e.grade === g)));
    for (const y of [...new Set(base.map(e => e.t.slice(0, 4)))].sort())
      [...new Set(base.map(e => e.grade))].sort().forEach(g => row('y' + y + ':' + g, base.filter(e => e.t.slice(0, 4) === y && e.grade === g)));
  }
}
// 비교군 전체 평균(같은 규칙)
const uAll = {}; for (const k of KEYS) { let s = 0, c = 0; Object.values(uni).forEach(u => { if (u[k]) { s += u[k][0]; c += u[k][1]; } }); uAll[k] = c ? +(s / c * 100).toFixed(2) : null; }
fs.writeFileSync(path.join(outDir, 'target_summary.tsv'), out.join('\n') + '\n');
fs.writeFileSync(path.join(outDir, 'target_universe.json'), JSON.stringify({ files: nf, events: events.length, cost_pct: COST * 100, stop_pct: STOP * 100, universe_mean_pct: uAll }, null, 1));
console.log(JSON.stringify({ files: nf, events: events.length }));
