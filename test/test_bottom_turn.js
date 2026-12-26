// 2026-12-26 바닥 반전(bottom-turn-v1): 세 조건·관문, 워커 정식 후보, 매도 기준 값 일치.
require('./helpers/common_runtime');
const assert=require('assert'),AW=require('../js/auto-wave.js'),fs=require('fs'),cp=require('child_process'),os=require('os'),path=require('path');
const day=i=>new Date(Date.UTC(2024,0,1)+i*86400000).toISOString().slice(0,10);
// 횡보 → 빠른 1차 급락 → 완만한 반등 → 마지막 며칠 급락(앞 저점은 살짝만 깬다)
function make(last){const b=[];let p=100000;const push=c=>{const i=b.length;b.push({date:day(i),open:p,high:Math.max(p,c)*1.005,low:Math.min(p,c)*.995,close:c,volume:1e6});p=c;};
  for(let i=0;i<220;i++)push(100000*(1+.005*Math.sin(i/3)));
  for(let i=0;i<10;i++)push(p*.935);
  for(let i=0;i<22;i++)push(p*1.002);
  for(const r of last)push(p*r);return b;}
const hit=make([.99,.97,.93]),h=AW.bottomTurnOf(hit).hit,copy=JSON.stringify(hit);
assert.ok(h && h.cci20<=-200 && h.belowMa60Pct<=-30 && h.low<h.prevLow && h.macdNow>h.macdPrev,JSON.stringify(h));
AW.bottomTurnOf(hit);assert.strictEqual(JSON.stringify(hit),copy,'입력 봉을 바꾸지 않는다');
assert.strictEqual(AW.bottomTurnOf(make([1,1,1])).hit,null,'급락이 없으면 제외');
assert.strictEqual(AW.bottomTurnOf(make([.995,.99,.985])).hit,null,'앞 저점을 깨지 않으면 제외');
assert.strictEqual(AW.bottomTurnOf(hit.slice(-130)).hit,null,'봉 131개 미만은 판정 안 함');
assert.strictEqual(AW.bottomTurnOf(hit.map(b=>Object.assign({},b,{volume:100}))).hit,null,'거래대금 30억 미만 제외');
const temp=fs.mkdtempSync(path.join(os.tmpdir(),'bottom-')),file=path.join(temp,'in.jsonl');
try{
  const flat=make([1,1,1]),line=(code,b)=>JSON.stringify({code,name:code,industry:null,daily:b.slice(-224),older:b.slice(0,-224)});
  fs.writeFileSync(file,line('000100',hit)+'\n'+line('000200',flat)+'\n');
  const out=JSON.parse(cp.execFileSync(process.execPath,['scripts/cloud-vm/shape_scan.js',file],{encoding:'utf8'})),d=out.groups.bottomTurn[0].patternDetail;
  assert.deepStrictEqual(out.groups.bottomTurn.map(r=>r.code),['000100']);assert.strictEqual(out.edgeSignals.counts.bottomTurn,1);assert.strictEqual(out.paper.bottomTurn.length,1);
  assert.strictEqual(d.orderAuthorized,false);assert.strictEqual(d.promotedEdge,true);
  const py=/'exit-bt1': dict\(version='exit-bt1', stopLossPct=(-\d+), takeProfitPct=(\d+), protectMa=None, maxHoldDays=(\d+)\)/.exec(fs.readFileSync('scripts/cloud-vm/exit_plan.py','utf8')),x=d.exitPlan;
  assert.deepStrictEqual([x.version,x.stopLossPct,x.maxHoldDays],['exit-bt1',+py[1],+py[3]]);assert.ok(x.takeProfit.includes('+'+py[2]+'%'));
  const plan=/bottomTurn:\{plan:\{stop:(\d+),take:(\d+),days:(\d+)/.exec(fs.readFileSync('js/pattern-scan.js','utf8'));
  assert.deepStrictEqual([-plan[1],+plan[2],+plan[3]],[+py[1],+py[2],+py[3]],'화면과 서버 매도 기준이 같다');
}finally{fs.rmSync(temp,{recursive:true,force:true});}
console.log('test_bottom_turn ok');
