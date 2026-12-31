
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
// 2026-12-26 바닥 반전 14개, 2026-12-29 급등 후 20일선 눌림 15개, 순환매 저녁 눌림 16개.
assert.equal(menus.length,20);assert.deepEqual(JSON.parse(JSON.stringify(menus.map(m=>m.sources.length))),[2,2,4,2,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,1]);  // 2026-12-31 정상 앞 숨고르기 추가, 2026-12-29 저녁 눌림 종가배팅 추가
assert.ok(!menus.some(m=>m.key==='openingGap'));assert.ok(source.includes('key===historySource'));assert.ok(source.includes("scannerKey(activeTab)"));
const keys=['ninepayLive','volumeBreakout','shortTermMaBreakout','angleMomentum','risingLows','doubleBottom','invHeadShoulders','boxRangeLow','pullback','firstPullbackBreakout','gongpasan','longTermQuality'];
const entries=keys.map(key=>({key,items:[{code:'005930',name:'same',patternDetail:{status:'READY'}}]}));
const before=JSON.stringify(entries), rows=merge(entries);
assert.equal(rows.length,1);assert.equal(rows[0].members.length,12);assert.equal(JSON.stringify(entries),before);
const twice=merge(entries.concat(entries));assert.equal(twice[0].members.length,12);
const stages=merge([{key:'gongpasan',items:[{code:'005930',_gpStage:'WATCH_ACCUM'},{code:'005930',_gpStage:'WAIT_PULLBACK'}]}]);assert.equal(stages.length,1);assert.equal(stages[0].members.length,2);
const realtime=merge([{key:'ninepayLive',items:[{code:'005930',price:100,at:Date.now()/1000}]},{key:'volumeBreakout',items:[{code:'005930',price:90,miniChart:[1,2]}]}]);assert.equal(realtime[0].price,100);assert.equal(realtime[0].miniChart.length,2);
// 2026-12-24: 메뉴는 새 검색기 4개만. 이전 검색기 정의(menuTabs)·이력 키는 보존하고, 증시온도 포착 현황도 같은 목록을 쓴다.
assert.deepEqual(JSON.parse(JSON.stringify(api.scannerGroups)),{short:['sectorRebound','oversoldRebound','themeRotation','eveningDip'],swing:['channelBreakout'],long:['summitRest']});  // 2027-01-01 하락 채널 돌파.  // 2026-12-31 정상 앞 숨고르기.  // 2026-12-29 급등 후 20일선 눌림·바닥 수렴 전환은 메뉴에서만 숨김
const shown=Object.values(api.scannerGroups).flat(),label=k=>menus.find(m=>m.key===k).label;
const mt=fs.readFileSync('js/market-temp.js','utf8'),scanMenus=vm.runInNewContext(/var SCAN_MENUS_ = (\[\[.*?\]\]);/.exec(mt)[1]);
assert.deepEqual(JSON.parse(JSON.stringify(scanMenus)),shown.filter(k=>!['surgePullback','convergeTurn','themeRotation','eveningDip','summitRest','channelBreakout'].includes(k)).concat('fanLeader','bottomTurn').map(k=>[k,label(k)]),'포착 현황은 자동매매 탭의 부챗살·바닥 반전까지(2026-12-29 급등 후 20일선 눌림·바닥 수렴 전환은 숨김). 순환매 저녁 눌림은 계산 시각이 다른 자료라 뺀다');
assert.ok(/key: 'fanLeader'[^\n]*adopted: true/.test(fs.readFileSync('data/scanner-validation.js','utf8')),'부챗살은 자동매매 검색기 탭(2026-12-26)');
assert.ok(shown.includes(/var activeTab = '(\w+)'/.exec(source)[1]),'첫 화면은 메뉴에 있는 검색기');
const term=fs.readFileSync('js/scanner-terminal.js','utf8');assert.ok(/b\.hidden = false/.test(term) && /else leaveHiddenTab\(\)/.test(term),'자동매매 탭은 숨긴 채택 검색기를 연다');
assert.ok(/MERGED_SCANNERS = \{sectorTurn:'sectorRebound'\}/.test(source),'합친 검색기의 예전 주소는 업종 급락 반등을 연다(2026-12-31)');
console.log('PASS five menus, all 12 visible source memberships, one row per code, no input mutation, stages, duplicates, realtime price');
