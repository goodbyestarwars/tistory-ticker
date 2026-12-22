// 2026-12-23 3종 검색기(업종 급락 반등·급락 전환·부챗살 주도주) 회귀: 엔진 판정·워커 정식 후보·매도 기준·화면 메뉴.
require('./helpers/common_runtime');
const assert=require('assert'),AW=require('../js/auto-wave.js'),fs=require('fs'),cp=require('child_process'),os=require('os'),path=require('path');
const day=i=>new Date(Date.UTC(2024,0,1)+i*86400000).toISOString().slice(0,10);
const bar=(i,o,c,v)=>({date:day(i),open:o,high:Math.max(o,c)*1.01,low:Math.min(o,c)*.99,close:c,volume:v});
// 0~n-6 구간은 path(i) 가격, 마지막 5봉 급락
function crash(n,path,dropPct){const b=[];let p=path(0);for(let i=0;i<n-5;i++){const c=path(i);b.push(bar(i,p,c,5e5));p=c;}
  const s=Math.pow(1+dropPct/100,.2);for(let i=n-5;i<n;i++){const c=p*s;b.push(bar(i,p,c,5e5));p=c;}return b;}
const SEC={ret5Pct:-12,count:8};
// 1) 업종 급락 반등: 오래 비싼 값에 있다가 급락 → 위 매물대가 없는 경우/많은 경우
const wave=(b,a)=>i=>b*(1+a*Math.sin(i/3));
const far=crash(300,i=>wave(i<295?100000:100000,.01)(i),-45),near=crash(300,wave(100000,.01),-15);
const before=JSON.stringify(near),a=AW.sectorReboundOf(near,SEC).hit,f=AW.sectorReboundOf(far,SEC).hit;
assert.strictEqual(JSON.stringify(near),before,'입력 봉을 바꾸지 않는다');
assert.ok(a && a.rsi14<=36.25 && a.overheadPct>12 && a.turn===false,'바로 위에 매물대가 쌓이면 단타만');
assert.ok(f && f.overheadPct<=12 && f.turn===true,'위 20% 안 매물대가 적으면 스윙도');
assert.strictEqual(AW.sectorReboundOf(near,{ret5Pct:-9.9,count:8}).hit,null,'업종 -10% 미만 하락은 제외');
assert.strictEqual(AW.sectorReboundOf(near,{ret5Pct:-12,count:4}).hit,null,'업종 5종목 미만은 판정 안 함');
assert.strictEqual(AW.sectorReboundOf(near,null).hit,null,'업종 미확인은 판정 안 함');
assert.strictEqual(AW.sectorReboundOf(crash(300,wave(100000,.01),8),SEC).hit,null,'RSI가 높으면 제외');
assert.strictEqual(AW.sectorReboundOf(near.map(b=>Object.assign({},b,{volume:100})),SEC).hit,null,'거래대금 30억 미만 제외');
// 2) 부챗살 주도주
const up=n=>{const b=[];let p=10000;for(let i=0;i<n;i++){const c=10000*Math.pow(1.006,i)*(1+.01*Math.sin(i));b.push(bar(i,p,c,5e6));p=c;}
  for(let k=0;k<4;k++){const c=p*1.03;b.push(bar(n+k,p,c,5e6));p=c;}return b;};
const lead=up(300),h=AW.fanLeaderOf(lead).hit;
assert.ok(h && h.ma224AngleDeg>=2.5 && h.fanPct>=40 && h.bandTouch20>=3 && h.pctB>=.8,JSON.stringify(h));
assert.strictEqual(AW.fanLeaderOf(lead.slice(-243)).hit,null,'봉 244개 미만은 판정 안 함');
assert.strictEqual(AW.fanLeaderOf(near).hit,null,'횡보 뒤 급락은 제외');
// 3) 워커: 업종 평균 파일(argv[4]) → 단타/스윙/중장기 정식 관찰 후보, 앞쪽 봉(older) 이어 붙이기
const temp=fs.mkdtempSync(path.join(os.tmpdir(),'three-')),file=path.join(temp,'in.jsonl'),bench=path.join(temp,'b.json'),sec=path.join(temp,'s.json');
try{
  const line=(code,b,industry)=>JSON.stringify({code,name:code,industry,daily:b.slice(-224),older:b.slice(0,-224)});
  fs.writeFileSync(file,[line('000100',near,'반도체'),line('000200',far,'반도체'),line('000300',near,'은행'),line('000400',near,null),line('000500',lead,'조선')].join('\n')+'\n');
  fs.writeFileSync(bench,'{}');fs.writeFileSync(sec,JSON.stringify({'반도체':SEC,'은행':{ret5Pct:-3,count:9},'조선':{ret5Pct:5,count:7}}));
  const run=args=>JSON.parse(cp.execFileSync(process.execPath,['scripts/cloud-vm/shape_scan.js',file].concat(args),{encoding:'utf8'}));
  const out=run([bench,sec]),g=out.groups;
  assert.deepStrictEqual(g.sectorRebound.map(r=>r.code),['000200','000100'],'위 매물대가 적은 종목이 먼저, 다른 업종·업종 미확인 제외');
  assert.deepStrictEqual(g.sectorTurn.map(r=>r.code),['000200']);assert.deepStrictEqual(g.fanLeader.map(r=>r.code),['000500']);
  assert.deepStrictEqual(out.edgeSignals.worstSectors[0],{name:'반도체',ret5Pct:-12,count:8});
  for(const [key,rule,hold] of [['sectorRebound','exit-sr1',3],['sectorTurn','exit-st1',10],['fanLeader','exit-fl1',60]]){
    const d=g[key][0].patternDetail;assert.strictEqual(d.promotedEdge,true);assert.strictEqual(d.orderAuthorized,false);assert.strictEqual(d.observationOnly,true);
    assert.strictEqual(d.edgeSignals[0].key,key);assert.strictEqual(d.exitPlan.version,rule);assert.strictEqual(d.exitPlan.stopLossPct,-8);assert.strictEqual(d.exitPlan.maxHoldDays,hold);
  }
  const none=run([bench]);assert.strictEqual(none.groups.sectorRebound.length,0,'업종 평균이 없으면 후보를 만들지 않는다');assert.strictEqual(none.edgeSignals.worstSectors,null);
}finally{fs.rmSync(temp,{recursive:true,force:true});}
// 4) 화면
const src=fs.readFileSync('js/pattern-scan.js','utf8');
for(const [k,l,r] of [['sectorRebound','업종 급락 반등','exit-sr1'],['sectorTurn','급락 전환','exit-st1'],['fanLeader','부챗살 주도주','exit-fl1']]){
  assert.ok(src.includes("{key:'"+k+"',label:'"+l+"',sources:[]}"));assert.ok(src.includes(k+":{track:'"+k+"',rule:'"+r+"'}"),'실제 추적 카드');}
console.log('test_three_scanners ok');
