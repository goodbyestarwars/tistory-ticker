// 2026-12-12 낙폭과대 반등(oversoldRebound) 단타 관찰 메뉴 회귀: 엔진 판정·워커 정식 후보·화면 메뉴.
require('./helpers/common_runtime');
const assert=require('assert'),AW=require('../js/auto-wave.js'),fs=require('fs'),cp=require('child_process'),os=require('os'),path=require('path');
const day=i=>new Date(Date.UTC(2025,0,1)+i*86400000).toISOString().slice(0,10);
const VOL=5e5;
// 0~179 완만한 하락(slopePerDay), 마지막 5봉 급락(dropPct)
function series(slopePerDay,dropPct){
  const bars=[];let c=1e6;
  for(let i=0;i<180;i++){c=c*(1+slopePerDay);bars.push({date:day(i),open:c*1.002,high:c*1.01,low:c*.99,close:c,volume:VOL});}
  const step=Math.pow(1+dropPct/100,1/5);
  for(let i=180;i<185;i++){c=c*step;bars.push({date:day(i),open:c/step,high:c/step*1.005,low:c*.995,close:c,volume:VOL*2});}
  return bars;
}
// 1) 엔진: 5일 -20% 급락이면 RSI가 낮고 신호, 가파른 하락 채널이면 강화
const steep=series(-.02,-20),before=JSON.stringify(steep);
const hit=AW.oversoldReboundOf(steep).hit;
assert.strictEqual(JSON.stringify(steep),before,'입력 봉을 바꾸지 않는다');
assert.ok(hit && hit.rsi14<=36.25 && hit.ret5Pct<=-12.77,'RSI 36↓·5일 -13%↓');
assert.strictEqual(hit.strong,true,'40일 채널 하루 -1.43% 이하면 강화');
const mild=AW.oversoldReboundOf(series(0,-20)).hit;
assert.ok(mild && mild.strong===false,'평평하던 종목의 급락은 기본 신호(강화 아님)');
assert.strictEqual(AW.oversoldReboundOf(series(0,-8)).hit,null,'5일 -8%는 제외');
const thin=steep.map(b=>Object.assign({},b,{volume:100}));
assert.strictEqual(AW.oversoldReboundOf(thin).hit,null,'거래대금 30억 미만 제외');
const cheap=steep.map(b=>Object.assign({},b,{open:b.open/1000,high:b.high/1000,low:b.low/1000,close:b.close/1000,volume:b.volume*1e4}));
assert.strictEqual(AW.oversoldReboundOf(cheap).hit,null,'종가 1,000원 미만 제외');
assert.strictEqual(AW.oversoldReboundOf(steep.slice(-50)).hit,null,'봉 60개 미만은 판정 안 함');
// 2) 워커: 정식 단타 관찰 후보(promotedEdge, 주문 권한 없음), 매도 기준 exit-or1, 강화가 위
const temp=fs.mkdtempSync(path.join(os.tmpdir(),'oversold-')),file=path.join(temp,'in.jsonl');
try{
  fs.writeFileSync(file,[JSON.stringify({code:'000200',name:'기본합성',daily:series(0,-20)}),JSON.stringify({code:'000100',name:'강화합성',daily:steep})].join('\n')+'\n');
  const out=JSON.parse(cp.execFileSync(process.execPath,['scripts/cloud-vm/shape_scan.js',file],{encoding:'utf8'}));
  const rows=out.groups.oversoldRebound;
  assert.strictEqual(rows.length,2);assert.strictEqual(out.edgeSignals.counts.oversoldRebound,2);
  assert.strictEqual(rows[0].code,'000100','강화(채널 급락)가 먼저');
  const d=rows[0].patternDetail;
  assert.strictEqual(d.promotedEdge,true);assert.strictEqual(d.orderAuthorized,false);assert.strictEqual(d.observationOnly,true);
  assert.strictEqual(d.edgeSignals[0].key,'oversoldRebound');assert.strictEqual(d.strong,true);
  assert.strictEqual(d.exitPlan.version,'exit-or1');assert.strictEqual(d.exitPlan.stopLossPct,-10);assert.strictEqual(d.exitPlan.maxHoldDays,3);
  assert.strictEqual(rows[1].patternDetail.strong,false);
}finally{fs.rmSync(temp,{recursive:true,force:true});}
// 3) 화면·서버 키
const src=fs.readFileSync('js/pattern-scan.js','utf8');
assert.ok(/\{key:'oversoldRebound',label:'낙폭과대 반등',sources:\[\]\}/.test(src));
assert.ok(src.includes("oversoldRebound:{track:'oversoldRebound',rule:'exit-or1'}"),'실제 추적 카드');
const py=fs.readFileSync('scripts/cloud-vm/shape_scan.py','utf8'),ex=fs.readFileSync('scripts/cloud-vm/exit_plan.py','utf8');
assert.ok(py.includes("rules=exit_plan.OVERSOLD_RULES, current='exit-or1'"));
assert.ok(/'exit-or1': dict\(version='exit-or1', stopLossPct=-10, takeProfitPct=20, protectMa=None, maxHoldDays=3\)/.test(ex));
console.log('test_oversold_rebound ok');
