'use strict';
// 연구용(2026-12-09): 운영 shape_scan.js가 쓰는 auto-wave edgeSignalsOf·breakoutEdgesOf를 5년 일봉에 매일 재현한다.
// 대상: surgeNextDay·gapVolumeClose(edge-v1), revSideBreakout·upMarketLeader(odori-edge-v1). t일 판정은 t일까지 최근 300봉만 쓴다.
// rsHighResidual은 KOSDAQ 지수 일봉이 연구 자료에 없어 재현하지 않는다(미측정). 주문·VM과 무관.
// 실행: node edge_replay.js <lab5y> <auto-wave.js> > edge_sig.tsv
const fs = require('node:fs'), path = require('node:path');
const lab = process.argv[2], AW = require(path.resolve(process.argv[3]));
const CUTOFF = '20261113', START = '20210101';
const kj = JSON.parse(fs.readFileSync(path.join(lab, 'kospi_naver.json'), 'utf8'));
const KOSPI = (kj.rows || []).map(r => ({ date: String(r.date), close: +r.close }));
const bench = { KOSPI };
const dir = path.join(lab, 'cache');
process.stdout.write('code\td\tscanner\n');
let n = 0, cnt = {};
for (const f of fs.readdirSync(dir).sort()) {
  if (!f.endsWith('.json')) continue;
  const code = f.slice(0, 6);
  let px;
  try { px = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')).px || []; } catch (_) { continue; }
  const bars = px.filter(r => r[0] < CUTOFF && r[4] > 0 && r[1] > 0 && r[2] > 0 && r[3] > 0)
    .map(r => ({ date: String(r[0]), open: +r[1], high: +r[2], low: +r[3], close: +r[4], volume: +r[5] }));
  if (bars.length < 300) continue;
  n++;
  for (let i = 260; i < bars.length; i++) {
    if (bars[i].date < START) continue;
    const win = bars.slice(Math.max(0, i - 299), i + 1);
    const e = AW.edgeSignalsOf(win, {});
    const b = AW.breakoutEdgesOf(win, bench);
    const hits = [];
    if (e.surgeNextDay) hits.push('surgeNextDay');
    if (e.gapVolumeClose) hits.push('gapVolumeClose');
    if (b.revSideBreakout) hits.push('revSideBreakout');
    if (b.upMarketLeader) hits.push('upMarketLeader');
    for (const h of hits) { process.stdout.write(code + '\t' + bars[i].date + '\t' + h + '\n'); cnt[h] = (cnt[h] || 0) + 1; }
  }
}
process.stderr.write('stocks ' + n + ' ' + JSON.stringify(cnt) + '\n');
