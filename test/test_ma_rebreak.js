// 2026-12-13 눌림·재돌파 단순형(maRebreak) 중장기 관찰 메뉴 회귀: 엔진 판정·워커 정식 후보·화면 메뉴.
require('./helpers/common_runtime');
const assert=require('assert'),AW=require('../js/auto-wave.js'),fs=require('fs'),cp=require('child_process'),os=require('os'),path=require('path');
const day=i=>new Date(Date.UTC(2025,0,1)+i*86400000).toISOString().slice(0,10);
const VOL=5e5;
// 0~149 상승(rise), 150~(150+dip-1) 눌림(-1.2%/일), 마지막 날 반등 폭(jump)
function series(rise,dip,jump){
  const bars=[];let c=1e6;
  for(let i=0;i<150;i++){c=c*(1+rise);bars.push({date:day(i),open:c,high:c*1.01,low:c*.99,close:c,volume:VOL});}
  for(let i=0;i<dip;i++){c=c*.988;bars.push({date:day(150+i),open:c,high:c*1.005,low:c*.995,close:c,volume:VOL});}
  c=c*(1+jump);bars.push({date:day(150+dip),open:c/(1+jump),high:c*1.005,low:c/(1+jump)*.995,close:c,volume:VOL*2});
  return bars;
}
// 1) 엔진
const up=series(.004,8,.08),before=JSON.stringify(up);
const hit=AW.maRebreakOf(up).hit;
assert.strictEqual(JSON.stringify(up),before,'입력 봉을 바꾸지 않는다');
assert.ok(hit && hit.aboveMa20Pct>0 && hit.ma60Slope10Pct>0,'20일선 재돌파 첫날 & 60일선 상승');
assert.strictEqual(AW.maRebreakOf(series(.004,8,.01)).hit,null,'20일선을 못 넘으면 제외');
assert.strictEqual(AW.maRebreakOf(series(-.004,8,.08)).hit,null,'60일선이 내려가면 제외');
const twice=series(.004,8,.08);twice.push(Object.assign({},twice[twice.length-1],{date:day(400)}));
assert.strictEqual(AW.maRebreakOf(twice).hit,null,'이미 20일선 위에 있던 다음 날은 첫날이 아님');
const thin=up.map(b=>Object.assign({},b,{volume:100}));
assert.strictEqual(AW.maRebreakOf(thin).hit,null,'거래대금 30억 미만 제외');
assert.strictEqual(AW.maRebreakOf(up.slice(-70)).hit,null,'봉 75개 미만은 판정 안 함');
// 2) 워커
const temp=fs.mkdtempSync(path.join(os.tmpdir(),'marebreak-')),file=path.join(temp,'in.jsonl');
try{
  fs.writeFileSync(file,[JSON.stringify({code:'000200',name:'완만합성',daily:series(.003,8,.08)}),JSON.stringify({code:'000100',name:'가파른합성',daily:up})].join('\n')+'\n');
  const out=JSON.parse(cp.execFileSync(process.execPath,['scripts/cloud-vm/shape_scan.js',file],{encoding:'utf8'}));
  const rows=out.groups.maRebreak;
  assert.strictEqual(rows.length,2);assert.strictEqual(out.edgeSignals.counts.maRebreak,2);
  assert.strictEqual(rows[0].code,'000100','60일선이 가파른 종목이 먼저');
  const d=rows[0].patternDetail;
  assert.strictEqual(d.promotedEdge,true);assert.strictEqual(d.orderAuthorized,false);assert.strictEqual(d.observationOnly,true);
  assert.strictEqual(d.edgeSignals[0].key,'maRebreak');
  assert.strictEqual(d.exitPlan.version,'exit-mr1');assert.strictEqual(d.exitPlan.stopLossPct,-20);assert.strictEqual(d.exitPlan.maxHoldDays,250);
}finally{fs.rmSync(temp,{recursive:true,force:true});}
// 3) 화면·서버 키
const src=fs.readFileSync('js/pattern-scan.js','utf8');
assert.ok(/\{key:'maRebreak',label:'눌림·재돌파',sources:\[\]\}/.test(src));
assert.ok(src.includes("{key:'maRebreak',label:'눌림·재돌파'") && /long: \['surgePullback', 'convergeTurn'\]/.test(src),'정의는 보존, 메뉴에서는 숨김(2026-12-24)');
assert.ok(src.includes("maRebreak:{track:'maRebreak',rule:'exit-mr1'}"),'실제 추적 카드');
const py=fs.readFileSync('scripts/cloud-vm/shape_scan.py','utf8'),ex=fs.readFileSync('scripts/cloud-vm/exit_plan.py','utf8');
assert.ok(py.includes("rules=exit_plan.MAREBREAK_RULES, current='exit-mr1'"));
assert.ok(/'exit-mr1': dict\(version='exit-mr1', stopLossPct=-20, stopBasis='close', protectMa=None, maxHoldDays=250\)/.test(ex));
console.log('test_ma_rebreak ok');
