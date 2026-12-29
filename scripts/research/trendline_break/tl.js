'use strict';
// 비스듬한 지지선(dir=1)·저항선(dir=-1) 이탈 판정. 매일 그날까지의 자료만 쓴다(연구용).
// 저항선은 가격 부호를 뒤집어 같은 계산을 쓴다.
function replay(bars, o) {
  o = Object.assign({ dir: 1, tolK: .35, N: 3, pass: false, maxStay: 0, win: 60, minLen: 15, side: 3, gap: 10, touch: 3, sepTouch: 0, maxBrk: 1, hold: 10, near: 0, release: false, freeze: true }, o);
  const n = bars.length, s = o.dir;
  const C = bars.map(b => s * b.close), top = bars.map(b => Math.max(s * b.open, s * b.close)), bot = bars.map(b => Math.min(s * b.open, s * b.close));
  const tr = bars.map((b, i) => i ? Math.max(b.high - b.low, Math.abs(b.high - bars[i - 1].close), Math.abs(b.low - bars[i - 1].close)) : b.high - b.low);
  const cum = [0]; tr.forEach((v, i) => cum.push(cum[i] + v));
  const tolAt = t => Math.max(o.tolK * (cum[t] - cum[t - 14]) / 14, bars[t - 1].close * .003); // 전날까지
  function pick(t) {
    const e = t - 1, tol = tolAt(t); let b0 = e - o.win + 1; if (b0 < 0) return { why: 'short' };
    for (let i = b0, f = b0; i <= e; i++) if (C[i] < C[b0]) b0 = i;
    const st = b0 + 1; if (e - st + 1 < o.minLen) return { why: 'len' };
    const sw = [];
    for (let i = st; i <= e - o.side; i++) { let ok = true; for (let k = 1; k <= o.side && ok; k++) if (!(bot[i] < bot[i - k] && bot[i] < bot[i + k])) ok = false; if (ok) sw.push(i); }
    const L = [];
    for (let x = 0; x < sw.length; x++) for (let y = x + 1; y < sw.length; y++) {
      const a = sw[x], b = sw[y]; if (b - a < o.gap) continue;
      const m = (bot[b] - bot[a]) / (b - a); if (!(m > 0)) continue;
      let touch = 0, brk = 0, lastT = -9, sep = 0, lastSep = -9;
      for (let i = st; i <= e; i++) { const v = bot[a] + m * (i - a); if (Math.abs(bot[i] - v) <= tol) { touch++; lastT = i; if (i - lastSep >= 3) { sep++; lastSep = i; } } if (C[i] < v - tol) brk++; }
      if (o.near && e - lastT > o.near) continue; // 오래 닿지 않은 선은 뺀다
      if (touch < o.touch || sep < o.sepTouch || brk > o.maxBrk) continue;
      if (C[e] < bot[a] + m * (e - a) - tol) continue; // 이미 깨진 선으로 새로 시작하지 않는다
      L.push({ a, b, m, p: bot[a], touch, sep, brk, lastT, score: (o.sepTouch ? sep : touch) - brk });
    }
    if (!L.length) return { why: 'none' };
    L.sort((p, q) => q.score - p.score || q.lastT - p.lastT || p.m - q.m);
    return { line: L[0], second: L[1] && L[1].score >= L[0].score * .9 ? L[1] : null };
  }
  const days = [], ev = []; let line = null, cnt = 0, stay = 0, first = -1, conf = -1;
  for (let t = Math.max(o.win + 1, o.from || 0); t < n; t++) {
    const tol = tolAt(t); let unclear = false, why = '';
    if (conf >= 0 && t - conf > o.hold) { line = null; conf = -1; cnt = 0; stay = 0; }
    if (conf < 0 && (cnt === 0 || !o.freeze)) { const r = pick(t); line = r.line || null; why = r.why || ''; if (!o.freeze && !line) { cnt = 0; stay = 0; } if (line && r.second) { const f = q => C[t] < q.p + q.m * (t - q.a) - tol; unclear = f(line) !== f(r.second); } }
    if (!line) { days.push({ t, st: 'none', why }); continue; }
    const v = line.p + line.m * (t - line.a), d = C[t] - v; let st;
    if (conf >= 0 && o.release && d > tol) { line = null; conf = -1; cnt = 0; stay = 0; first = -1; days.push({ t, st: 'back', cnt: 0, v: s * v, tol }); continue; }
    if (conf >= 0) st = 'conf';
    else {
      if (d > tol) { if (cnt) ev.push({ t: first, end: t, kind: 'fail', cnt }); cnt = 0; stay = 0; first = -1; }
      else {
        if (d < -tol) { if (!cnt) { cnt = 1; first = t; } else if (!o.pass || C[t] < bot[t - 1]) cnt++; }
        if (cnt) stay++;
      }
      if (cnt >= o.N || (o.maxStay && stay >= o.maxStay && cnt)) { conf = t; ev.push({ t: first, end: t, kind: 'conf', cnt, line, v: s * v, tol, unclear }); }
      st = conf >= 0 ? 'conf' : cnt ? 'b' + Math.min(cnt, 3) : 'hold';
    }
    days.push({ t, st, cnt, v: s * v, tol, unclear, line, recov: cnt > 0 && d < -tol && C[t] > C[t - 1] });
  }
  return { days, ev, C };
}
module.exports = { replay };
