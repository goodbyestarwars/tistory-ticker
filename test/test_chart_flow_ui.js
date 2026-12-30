'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const source=fs.readFileSync(require.resolve('../js/foreign-flow.js'),'utf8');
const scope={scan:{},FLOW_META:['upturn','uptrend_resume','uptrend','compression','downturn','downtrend'].map(key=>({key})),flowRowCache:{},global:{KRICS_MAP:{'0127E0':{name:'한화플러스제6호스팩'}}}};
scope.swingScanData=()=>scope.scan;
scope.normalizeFlowRow=r=>r;
vm.createContext(scope);
vm.runInContext(source.slice(source.indexOf('  var FLOW_META = ['),source.indexOf('  var FLOW_SORT_META = [')),scope);
for(const [name,next] of [['flowKeyFromRecord','normalizeFlowRow'],['flowAnalysisMeta','flowRows'],['flowRows','allFlowRows'],['flowCounts','parseSwings'],['typicalRow','flowCardPicture']]){
  vm.runInContext(source.slice(source.indexOf('  function '+name+'('),source.indexOf('  function '+next+'(')),scope);
}
scope.scan={flowGroups:{upturn:[{code:'legacy',swing:{chartRegime:{key:'upturn'}}}]}};
assert.equal(scope.flowRows('upturn').length,0,'old MA-only results cannot reappear');
assert.equal(scope.flowCounts().upturn,0);
const good={code:'new',asOf:'2026-12-16',chartFlow:{version:'chart-flow-v1',key:'compression'}};
scope.scan={flowGroups:{compression:[good],upturn:[{...good,code:'misbucket'}]}};
scope.flowRowCache={};
assert.equal(scope.flowAnalysisMeta().dataDate,'2026-12-16','GAS row metadata fallback');
assert.equal(scope.flowRows('compression').length,1);
assert.equal(scope.flowRows('upturn').length,0,'wrong bucket rejected');
assert.equal(scope.flowCounts().compression,1);
assert.equal(scope.flowCounts().upturn,0);
scope.scan={flowAnalysis:{version:'chart-flow-v1',dataDate:'2026-12-16',coverage:{current:3980}},flowGroups:{}};
scope.flowRowCache={};
assert.equal(scope.flowAnalysisMeta().coverage.current,3980);
assert.equal(scope.flowCounts().upturn,0,'valid empty snapshot is not legacy fallback');
scope.scan={flowGroups:{bottoming:[{code:'kg',asOf:'2026-12-16',chartFlow:{version:'chart-flow-v2',key:'bottoming',scanAsOf:'2026-12-16'}}],
  data_stale:[{code:'old',asOf:'2026-12-15',chartFlow:{version:'chart-flow-v2',key:'data_stale',scanAsOf:'2026-12-16'}}]}};
scope.flowRowCache={};
assert.equal(scope.FLOW_META.length,17,'13 flows and 4 data states');
assert.equal(scope.FLOW_GROUPS.filter(g=>g.key!=='etc').reduce((n,g)=>n+g.flows.length,0),13);
assert.deepEqual(scope.FLOW_GROUPS.flatMap(g=>g.flows).sort().join(),scope.FLOW_META.map(m=>m.key).sort().join(),'every category has one place');
assert.equal(scope.flowCounts().bottoming,1);assert.equal(scope.flowCounts().data_stale,1);
assert.equal(scope.flowAnalysisMeta().coverage.assigned,2);assert.equal(scope.flowAnalysisMeta().coverage.current,1);
assert.equal(scope.flowAnalysisMeta().dataDate,'2026-12-16');
const kept=scope.scan,part=key=>[{code:key,asOf:'2026-12-16',chartFlow:{version:'chart-flow-v2',key}}];
scope.scan={flowGroups:{uptrend:part('uptrend'),uptrend_resume:part('uptrend_resume'),range_rebound:part('range_rebound')}};scope.flowRowCache={};
assert.equal(scope.flowCounts().uptrend,2,'resumption is counted with the trend');assert.equal(scope.flowRows('uptrend').length,2);
assert.equal(scope.flowCounts().up_forming,1);assert.equal(scope.flowRows('up_forming').length,1,'range rebound is shown even without its own bucket');
scope.scan=kept;scope.flowRowCache={};
console.log('chart-flow UI provenance, GAS fallback, counts and empty-state checks passed');
vm.runInContext(source.slice(source.indexOf('  function buildUnavailableFlowData('),source.indexOf('  function search(')),scope);
const fallback=scope.buildUnavailableFlowData({daily:[{date:'2026-12-15',close:100},{date:'2026-12-16',close:110}]},'000001','test');
assert.ok(Math.abs(fallback.daily[0].change_pct-10)<1e-9,'chart-only fallback includes computed last-day change');
assert.equal(fallback.daily[1].change_pct,null,'unknown previous-day change is not zero');
assert.equal(fallback.daily[0].foreign_net,null,'missing flow is never fabricated');
// 2026-12-27 잡주 제거: 표시만 거르고, 시총을 모르는 종목은 거래대금으로만 판단한다.
const big={name:'정상기업',code:'000010',price:5000,volume:1e6,volumeAvg20:1e6,marketCapEok:2000};
const junk=change=>scope.isJunk({...big,...change});
assert.equal(junk({}),false);assert.equal(junk({marketCapEok:null}),false,'unknown cap is not invented');
assert.equal(junk({name:'미래에셋대우',code:'006800'}),false,'common stock ending in 우');
for(const bad of [{marketCapEok:999},{volumeAvg20:1000},{price:999,volumeAvg20:1e8},{volume:0},{price:null},{name:'삼성전자우',code:'005935'},{name:'교보스팩16호'}])assert.equal(junk(bad),true,JSON.stringify(bad));
assert.equal(scope.keepRows([big,{...big,price:10}]).length,2,'default keeps every stock');
// 2026-12-31 스팩은 잡주 제거와 무관하게 목록과 건수에서 함께 빠진다(이름이 응답에 없으면 종목표에서 찾는다).
assert.equal(scope.keepRows([big,{...big,name:'교보스팩16호'},{...big,name:'에스케이증권제14호기업인수목적'},{...big,name:'스팩트럼'.replace('스팩','스펙')}]).length,2);
scope.flowRowCache={};
scope.scan={flowAnalysis:{version:'chart-flow-v2'},flowGroups:{bottoming:[{code:'1',name:'정상'},{code:'2',name:'교보스팩16호'},{code:'0127E0'}].map(r=>({...r,chartFlow:{version:'chart-flow-v2',key:'bottoming'}}))}};
assert.equal(scope.flowCounts().bottoming,1,'SPAC is not counted');
// 칸 너비: 양옆이 주고받아 합계가 같고 최소 너비 아래로 줄지 않는다.
vm.runInContext(source.slice(source.indexOf('  var FLOW_COLS = ['),source.indexOf('  function applyColumns(')),scope);
const cols=[130,90,160,90,110,90],sum=a=>a.reduce((x,y)=>x+y,0);
for(const [i,d] of [[0,40],[0,-500],[4,500],[2,-30]]){const w=Array.from(scope.moveColumn(cols,i,d));assert.equal(sum(w),sum(cols));assert.ok(Math.min(...w)>=56);assert.ok(w.every((v,k)=>k===i||k===i+1||v===cols[k]));}
assert.deepEqual(Array.from(scope.moveColumn(cols,0,40)),[170,56,160,90,110,90].map((v,k)=>k===0?164:v));
assert.equal(scope.validColumns([1,2,3]),false);assert.equal(scope.validColumns([1,2,3,4,5,null]),false);assert.equal(scope.validColumns(cols),true);
assert.equal((scope.flowTableHead().match(/ff-col-handle/g)||[]).length,5,'no handle on the last column');
const AW=require('../js/auto-wave.js'),bars=Array.from({length:160},(_,i)=>{const c=100+i*.3+12*Math.sin(i/6);return {date:new Date(Date.UTC(2026,0,1+i)).toISOString().slice(0,10),open:c,high:c+1,low:c-1,close:c,volume:1000};});
const plain=AW.chartFlowOf(bars),withSwings=AW.chartFlowOf(bars,{swings:true}),{swings,...rest}=withSwings;
assert.deepEqual(rest,plain,'swing picture never changes the classification');
const pts=swings.split(' ').map(p=>p.split(',').map(Number));
assert.ok(pts.length>=3 && pts.at(-1)[2]===2 && pts.every(p=>p[0]>=0&&p[0]<80&&p[1]>=0&&p[1]<=100));
for(let i=1;i<pts.length-1;i++)assert.notEqual(pts[i][2],pts[i-1][2],'highs and lows alternate');
console.log('junk filter and high/low line checks passed');
// 2026-12-27 카드 그림은 개념 예시가 아니라 그 흐름의 실제 종목이다.
assert.ok(!/개념 라인|형태 예시/.test(source),'no concept drawings');
const sw=(name,ys)=>({name,swings:ys.map((y,i)=>[i*10,y,i%2])});
assert.equal(scope.typicalRow([sw('a',[0,50,40,100]),sw('b',[0,40,50,80]),sw('c',[0,30,60,60]),{name:'x',swings:null}]).name,'b');
assert.equal(scope.typicalRow([]),null,'no stock, no invented picture');
console.log('real card picture checks passed');
