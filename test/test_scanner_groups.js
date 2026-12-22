
require('./helpers/common_runtime');
const assert=require('node:assert/strict'),fs=require('fs'),vm=require('vm');
const source=fs.readFileSync('js/pattern-scan.js','utf8');
const ctx={window:{},document:{readyState:'loading',addEventListener(){}},console};vm.runInNewContext(source,ctx);
const api=ctx.window.PatternScan, menus=api.menuTabs, merge=api.mergeScannerRows;
// 2026-11-20: 주도주 조용한 눌림 독립 메뉴(이전 수치 검색기 없음) 추가로 6개.
// 2026-12-02: 역배열 끝 옆배열 돌파·상승장 강한 종목 독립 메뉴 추가로 8개, 눌림·재돌파에서 급락 후 첫 눌림목(gongpasan) 숨김.
// 2026-12-12: 낙폭과대 반등(oversoldRebound) 단타 관찰 메뉴 추가로 9개.
// 2026-12-13: 눌림·재돌파 단순형(maRebreak) 추가로 10개(기존 pullbackRebreak는 숨김·보존).
// 2026-12-23: 업종 급락 반등·급락 전환·부챗살 주도주 3종 추가로 13개.
assert.equal(menus.length,13);assert.deepEqual(JSON.parse(JSON.stringify(menus.map(m=>m.sources.length))),[2,2,4,2,0,0,0,0,0,0,0,0,1]);
assert.ok(!menus.some(m=>m.key==='openingGap'));assert.ok(source.includes('key===historySource'));assert.ok(source.includes("scannerKey(activeTab)"));
const keys=['ninepayLive','volumeBreakout','shortTermMaBreakout','angleMomentum','risingLows','doubleBottom','invHeadShoulders','boxRangeLow','pullback','firstPullbackBreakout','gongpasan','longTermQuality'];
const entries=keys.map(key=>({key,items:[{code:'005930',name:'same',patternDetail:{status:'READY'}}]}));
const before=JSON.stringify(entries), rows=merge(entries);
assert.equal(rows.length,1);assert.equal(rows[0].members.length,12);assert.equal(JSON.stringify(entries),before);
const twice=merge(entries.concat(entries));assert.equal(twice[0].members.length,12);
const stages=merge([{key:'gongpasan',items:[{code:'005930',_gpStage:'WATCH_ACCUM'},{code:'005930',_gpStage:'WAIT_PULLBACK'}]}]);assert.equal(stages.length,1);assert.equal(stages[0].members.length,2);
const realtime=merge([{key:'ninepayLive',items:[{code:'005930',price:100,at:Date.now()/1000}]},{key:'volumeBreakout',items:[{code:'005930',price:90,miniChart:[1,2]}]}]);assert.equal(realtime[0].price,100);assert.equal(realtime[0].miniChart.length,2);
console.log('PASS five menus, all 12 visible source memberships, one row per code, no input mutation, stages, duplicates, realtime price');
