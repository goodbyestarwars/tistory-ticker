// 2026-12-29 급등 후 20일선 눌림(surge-pullback-v1): 조건·지지선, 서버 후보, 모의 기록 없음, KOSPI 60일선 아래면 관찰만.
require('./helpers/common_runtime');
const assert=require('assert'),AW=require('../js/auto-wave.js'),fs=require('fs'),cp=require('child_process'),os=require('os'),path=require('path');
const day=i=>new Date(Date.UTC(2024,0,1)+i*86400000).toISOString().slice(0,10);
// 완만한 상승 → 하루 급등 → 거래가 줄며 20일선까지 쉬는 모양
function make(o){o=o||{};const b=[];let p=10000;const push=(c,v)=>{const i=b.length;b.push({date:day(i),open:p,high:Math.max(p,c)*1.002,low:Math.min(p,c)*.998,close:c,volume:v});p=c;};
  for(let i=0;i<250;i++)push(p*1.002,1e6);
  push(p*(o.surge||1.22),5e6);b[250].high=p*1.03;
  for(let i=0;i<13;i++)push(p*(o.drift||.995),9e5);
  push(p*.995,o.vol||2e5);return b;}
const hit=make(),copy=JSON.stringify(hit),h=AW.surgePullbackOf(hit).hit;
assert.ok(h,'기본 모양 포착');assert.strictEqual(JSON.stringify(hit),copy,'입력 봉을 바꾸지 않는다');
assert.strictEqual(h.surgeDate,hit[250].date);assert.ok(h.volumeRatio<.5&&h.aboveMa20Pct>=0&&h.fromHighPct>=-10);
assert.ok(Math.abs(h.supportPrice-Math.min(...hit.slice(-20).map(b=>b.low))*.99)<1e-6,'지지선 = 최근 20봉 저점 -1%');
assert.strictEqual(AW.surgePullbackOf(make({surge:1.1})).hit,null,'급등한 날이 없으면 제외');
assert.strictEqual(AW.surgePullbackOf(make({vol:2e6})).hit,null,'거래량이 줄지 않으면 제외');
assert.strictEqual(AW.surgePullbackOf(make({drift:1.003})).hit,null,'20일선까지 내려오지 않으면 제외');
assert.strictEqual(AW.surgePullbackOf(make({drift:.975})).hit,null,'20일선 아래로 깨지면 제외');
assert.strictEqual(AW.surgePullbackOf(hit.slice(-249)).hit,null,'봉 250개 미만은 판정 안 함');
assert.strictEqual(AW.surgePullbackOf(hit.map(b=>Object.assign({},b,{volume:b.volume/1e3}))).hit,null,'거래대금 30억 미만 제외');
const temp=fs.mkdtempSync(path.join(os.tmpdir(),'surge-')),file=path.join(temp,'in.jsonl');
try{
  const line=(code,b)=>JSON.stringify({code,name:code,industry:null,daily:b.slice(-224),older:b.slice(0,-224)});
  fs.writeFileSync(file,line('000100',hit)+'\n'+line('000200',make({surge:1.05}))+'\n');
  const out=JSON.parse(cp.execFileSync(process.execPath,['scripts/cloud-vm/shape_scan.js',file],{encoding:'utf8'})),d=out.groups.surgePullback[0].patternDetail;
  assert.deepStrictEqual(out.groups.surgePullback.map(r=>r.code),['000100']);assert.strictEqual(out.edgeSignals.counts.surgePullback,1);
  assert.strictEqual(out.paper.surgePullback,undefined,'모의 기록은 쌓지 않는다');
  assert.strictEqual(d.orderAuthorized,false);assert.strictEqual(d.promotedEdge,true);assert.ok(Math.abs(d.surgePullback.supportPrice-h.supportPrice)<1);
  assert.deepStrictEqual([d.exitPlan.version,d.exitPlan.supportLowDays,d.exitPlan.maxHoldDays],['exit-sp1',20,120]);
}finally{fs.rmSync(temp,{recursive:true,force:true});}
assert.ok(!/PAPER_KEYS = [^\n]*surgePullback/.test(fs.readFileSync('scripts/cloud-vm/shape_scan.py','utf8')));
assert.ok(!/surgePullback/.test(fs.readFileSync('data/scanner-validation.js','utf8')),'자동매매 검색기 탭에 넣지 않는다');
// 화면: 시장 조건
const src=fs.readFileSync('js/pattern-scan.js','utf8'),mt=fs.readFileSync('js/market-temp.js','utf8');
const grab=(s,n)=>{const i=s.indexOf('function '+n+'(');let k=s.indexOf('{',i),z=0;for(;k<s.length;k++){if(s[k]=='{')z++;else if(s[k]=='}'&&!--z)return s.slice(i,k+1);}};
const research=src.slice(src.indexOf('var RESEARCH_EXIT = '),src.indexOf('  // 매수후보로 볼 수 있는 날인지.'));
const api=new Function(research+grab(src,'buyGate')+grab(src,'buyGateHtml')+'return {gate:s=>buyGate("surgePullback",s),html:buyGateHtml,r:RESEARCH_EXIT.surgePullback};')();
const sel=m=>({quiet:{marketRest:m},edgeSignals:{counts:{surgePullback:2}}});
assert.strictEqual(api.gate(sel(false)).open,true);assert.strictEqual(api.gate(sel(true)).open,false);
for(const m of [null,undefined]){const g=api.gate(sel(m));assert.strictEqual(g.open,false,'지수를 모르면 매수후보로 올리지 않는다');assert.ok(api.html(g).includes('확인하지 못해'));}
assert.strictEqual(api.gate(null),null);
assert.ok(api.r.result.includes('거래당 +'+api.r.plan.avg+'%')&&api.r.result.includes('승률 '+api.r.plan.win+'%'));
const watch=new Function(/var SCAN_BUY_MIN_[^\n]*/.exec(mt)[0]+/var SCAN_MARKET_UP_[^\n]*/.exec(mt)[0]+/var SCAN_MARKET_DOWN_[^\n]*/.exec(mt)[0]+grab(mt,'scanWatchOnly_')+'return scanWatchOnly_;')();
assert.deepStrictEqual([watch('surgePullback',2,{marketRest:false}),watch('surgePullback',2,{marketRest:true}),watch('surgePullback',2,{}),watch('surgePullback',0,{}),watch('oversoldRebound',40),watch('oversoldRebound',41)],[false,true,true,false,true,false]);
// 2026-12-29 바닥 반전은 반대로 KOSPI 60일선 아래인 날만 매수후보, 모르면 관찰만.
assert.deepStrictEqual([watch('bottomTurn',2,{marketRest:true}),watch('bottomTurn',2,{marketRest:false}),watch('bottomTurn',2,{}),watch('bottomTurn',0,{marketRest:false})],[false,true,true,false]);
console.log('test_surge_pullback ok');
