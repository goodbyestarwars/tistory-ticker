// 2026-12-02 역배열 끝 옆배열 장대 돌파(revSideBreakout)·상승장 강한 종목(upMarketLeader) 정식 승격 회귀.
require('./helpers/common_runtime');
const assert=require('assert'),AW=require('../js/auto-wave.js'),fs=require('fs'),cp=require('child_process'),os=require('os'),path=require('path');
const day=i=>new Date(Date.UTC(2025,0,1)+i*86400000).toISOString().slice(0,10);
const VOL=5e5,S=100; // 가격 1,000원 이상·거래대금 30억 이상이 되도록 배율
// 0~149 급한 하락(역배열), 150~259 완만한 하락·횡보(이평이 모임), 260 장대양봉 돌파
function series(lastClose, flatSlope){
  const bars=[];
  for(let i=0;i<260;i++){
    const c=i<150?200-i*(100/150):100-(i-150)*flatSlope;
    bars.push({date:day(i),open:(c+.2)*S,high:(c+1)*S,low:(c-1)*S,close:c*S,volume:VOL});
  }
  const p=bars[bars.length-1].close;
  bars.push({date:day(260),open:p,high:(lastClose+.2)*S,low:p-.2*S,close:lastClose*S,volume:VOL*3});
  return bars;
}
const kospi=(lastPct)=>{const rows=[];for(let i=0;i<260;i++)rows.push({date:day(i),close:2500});rows.push({date:day(260),close:2500*(1+lastPct/100)});return rows;};

// 1) 엔진: 옆배열 뒤 장대양봉 5봉 돌파 + 상승장 강세
const bars=series(104,.02),before=JSON.stringify(bars);
const hit=AW.breakoutEdgesOf(bars,{KOSPI:kospi(2)});
assert.strictEqual(JSON.stringify(bars),before,'입력 봉을 바꾸지 않는다');
assert.ok(hit.revSideBreakout && hit.revSideBreakout.reverseDays>=20,'역배열 이력 뒤 옆배열 돌파');
assert.ok(hit.upMarketLeader && hit.upMarketLeader.excessPct>=2,'KOSPI +2%에 지수보다 2%p 이상');
// 반례: 몸통이 작으면 장대 아님, 지수가 +0.5%면 상승장 강세 아님
const small=series(100.5,.02);small[small.length-1].open=100.1*S;
assert.strictEqual(AW.breakoutEdgesOf(small,{KOSPI:kospi(2)}).revSideBreakout,null,'5봉 고가를 못 넘거나 장대가 아니면 제외');
assert.strictEqual(AW.breakoutEdgesOf(bars,{KOSPI:kospi(.5)}).upMarketLeader,null,'지수 +1.5% 미만이면 제외');
// 반례: 아직 역배열 그대로(가파른 하락 중)면 옆배열이 아니라 제외
assert.strictEqual(AW.breakoutEdgesOf(series(104,.6),{KOSPI:kospi(2)}).revSideBreakout,null,'역배열 그대로의 바닥 돌파는 제외');
// 반례: 테마 근사(당일 +12% 초과)
assert.strictEqual(AW.breakoutEdgesOf(series(112,.02),{KOSPI:kospi(2)}).upMarketLeader,null,'당일 +12% 초과는 테마로 제외');
// 거래대금 30억 미만 / 지수 자료 없음
const thin=bars.map(b=>Object.assign({},b,{volume:1000}));
assert.strictEqual(AW.breakoutEdgesOf(thin,{KOSPI:kospi(2)}).revSideBreakout,null,'거래대금 미달 제외');
assert.strictEqual(AW.breakoutEdgesOf(bars,{}).upMarketLeader,null,'지수 없으면 판정 안 함');

// 2) 워커: 두 메뉴의 정식 매수후보(promotedEdge, 주문 권한 없음)로 올라간다
const temp=fs.mkdtempSync(path.join(os.tmpdir(),'breakout-edge-')),file=path.join(temp,'in.jsonl'),bench=path.join(temp,'b.json');
try{
  fs.writeFileSync(file,JSON.stringify({code:'000100',name:'돌파합성',daily:bars,financialScreen:{passed:false}})+'\n');
  fs.writeFileSync(bench,JSON.stringify({KOSPI:kospi(2),KOSDAQ:kospi(2)}));
  const out=JSON.parse(cp.execFileSync(process.execPath,['scripts/cloud-vm/shape_scan.js',file,bench],{encoding:'utf8'}));
  // 2026-12-09 옆배열 돌파는 단타 조건(변동성 6.6%↑·5일 +22.5%↑) 미통과면 연구 목록(restHidden)으로만 남는다.
  const side=out.research.sideBreakout.filter(r=>r.patternDetail.status==='SIDE_FILTER_OUT');
  assert.strictEqual(out.groups.sideBreakout.length,0,'합성 차트는 5일 +22.5% 미만이라 정식 후보 아님');
  assert.strictEqual(side.length,1);assert.strictEqual(out.edgeSignals.counts.revSideBreakout,1,'연구 추적 수는 그대로 센다');
  {const d=side[0].patternDetail;assert.strictEqual(d.promotedEdge,false);assert.strictEqual(d.restHidden,true);
   assert.strictEqual(d.sideFilter.pass,false);assert.ok(Number.isFinite(d.sideFilter.ret5Pct));
   assert.strictEqual(d.exitPlan.version,'exit-sb2');assert.strictEqual(d.exitPlan.stopLossPct,-3);assert.strictEqual(d.exitPlan.maxHoldDays,20);}
  for(const [group,key] of [['upMarketLeader','upMarketLeader']]){
    const rows=out.groups[group];
    assert.strictEqual(rows.length,1,group+' 후보 1건');
    const d=rows[0].patternDetail;
    assert.strictEqual(d.promotedEdge,true);assert.strictEqual(d.orderAuthorized,false);assert.strictEqual(d.listKind,'primary');
    assert.strictEqual(d.edgeSignals[0].key,key);
    assert.ok(rows[0].score>=90);
    assert.strictEqual(out.edgeSignals.counts[key],1);
    assert.strictEqual(d.exitPlan,undefined);
  }
}finally{fs.rmSync(temp,{recursive:true,force:true});}

// 3) 화면: 독립 메뉴·묶음, 급락 후 첫 눌림목은 메뉴에서만 숨김(설명·서버 보존)
const src=fs.readFileSync('js/pattern-scan.js','utf8');
assert.ok(/\{key:'sideBreakout',label:'역배열 끝 옆배열 돌파'/.test(src));
assert.ok(/\{key:'upMarketLeader',label:'상승장 강한 종목'/.test(src));
// 2026-12-09 기간 재분류: 상승장 강한 종목은 메뉴 묶음에서 숨김(정의·서버 계산 유지), 옆배열 돌파는 단타.
assert.ok(/short: \['sectorRebound', 'oversoldRebound', 'themeRotation', 'eveningDip'\],[\s\S]*?swing: \['channelBreakout'\],[\s\S]*?long: \['summitRest'\]/.test(src) && /HIDDEN_EDGES = \{gapVolumeClose:1, surgeNextDay:1, upMarketLeader:1\}/.test(src));
assert.ok(!/SCANNER_GROUPS = \{[^}]*fanLeader/.test(src),'부챗살 주도주는 자동매매 탭으로 이동(2026-12-26)');
assert.ok(/\{key:'pullbackRebreak',label:'이전 눌림·재돌파',sources:\['pullback','firstPullbackBreakout'\]\}/.test(src),'gongpasan 메뉴 숨김');
assert.ok(/\{ key: 'gongpasan', label: '급락 후 첫 눌림목'/.test(src),'gongpasan 설명은 보존');
const py=fs.readFileSync('scripts/cloud-vm/shape_scan.py','utf8');
assert.ok(/OPTIONAL_GROUPS = \('leaderPullback', 'sideBreakout', 'upMarketLeader', 'oversoldRebound', 'maRebreak',\s+'sectorRebound', 'sectorTurn', 'fanLeader', 'bottomTurn', 'surgePullback', 'convergeTurn', 'summitRest', 'channelBreakout'\)/.test(py));
assert.ok(/'revSideBreakout', 'upMarketLeader', 'oversoldRebound', 'maRebreak', 'sectorRebound', 'sectorTurn', 'fanLeader', 'bottomTurn', 'surgePullback', 'convergeTurn', 'summitRest', 'summitRestWait', 'channelBreakout'\)/.test(py),'연구 추적 키');
console.log('test_breakout_edges ok');
