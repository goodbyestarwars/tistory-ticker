// 2026-12-29 바닥 수렴 전환(converge-turn-v1): 모양·기울기 조건, 거래대금 10억~30억 종목은 이 검색기만, 모의 기록 없음, KOSPI 60일선 아래면 관찰만, 수렴선 표시.
require('./helpers/common_runtime');
const assert=require('assert'),AW=require('../js/auto-wave.js'),fs=require('fs'),cp=require('child_process'),os=require('os'),path=require('path');
const day=i=>new Date(Date.UTC(2024,0,1)+i*86400000).toISOString().slice(0,10);
// 하락 뒤 바닥 10000은 지키고 고점은 13000에서 내려오는 파동(14봉 주기), 마지막 날 고개를 든다.
function make(o){o=Object.assign({n:69,drop:25,sink:0,base:3e5,vol:3e5,last:1},o);const c=[];for(let i=0;i<60;i++)c.push(16000-i*50);
  for(let i=0;i<o.n;i++){const low=10000-o.sink*i,top=13000-o.drop*i;c.push(low+(top-low)*(1+Math.cos(i/14*2*Math.PI))/2);}
  c[c.length-1]*=o.last;
  return c.map((v,i)=>({date:day(i),open:v,high:v*1.002,low:v*.998,close:v,volume:i===c.length-1?o.vol:o.base}));}
const hit=make();assert.ok(AW.convergeTurnOf(hit).hit,'기본 모양 포착');
const copy=JSON.stringify(hit),h=AW.convergeTurnOf(hit).hit;assert.strictEqual(JSON.stringify(hit),copy,'입력 봉을 바꾸지 않는다');
assert.ok([45,60].includes(h.days)&&h.toTopPct>=0&&h.toTopPct<=3.1&&h.widthNowPct<h.widthStartPct*.65&&h.volumeRatio<1.5);
assert.ok(h.topStart>h.topPrice&&Math.abs(h.bottomPrice/h.bottomStart-1)<.045&&h.startDate===hit[hit.length-1-h.days].date);
const none=(o,t)=>assert.strictEqual(AW.convergeTurnOf(make(o)).hit,null,t);
none({vol:6e5},'거래량이 이미 붙었으면 제외');none({drop:0},'고점이 내려오지 않으면 제외');none({sink:25},'바닥이 내려앉으면 제외');
none({base:5e4,vol:5e4},'거래대금 10억원 미만 제외');none({n:70},'돌아선 첫날이 아니면 제외');none({last:1.08},'윗선을 넘으면 제외');
assert.strictEqual(AW.convergeTurnOf(hit.slice(-60)).hit,null,'봉이 모자라면 판정 안 함');
const temp=fs.mkdtempSync(path.join(os.tmpdir(),'converge-')),file=path.join(temp,'in.jsonl'),thin=path.join(temp,'thin.jsonl');
try{
  const line=(code,b)=>JSON.stringify({code,name:code,industry:null,daily:b.slice(-224),older:b.slice(0,-224)})+'\n';
  fs.writeFileSync(file,line('000100',hit));fs.writeFileSync(thin,line('000200',make({base:1.2e5,vol:1.2e5})));
  const run=x=>JSON.parse(cp.execFileSync(process.execPath,['scripts/cloud-vm/shape_scan.js',file,'','',x],{encoding:'utf8'}));
  const out=run(thin),base=run(''),d=out.groups.convergeTurn[0].patternDetail;
  assert.deepStrictEqual(out.groups.convergeTurn.map(r=>r.code).sort(),['000100','000200']);assert.strictEqual(out.edgeSignals.counts.convergeTurn,2);
  assert.deepStrictEqual(base.groups.convergeTurn.map(r=>r.code),['000100']);
  const rest=o=>{const g=Object.assign({},o.groups);delete g.convergeTurn;return JSON.stringify([g,o.observed,o.extended,o.research,o.quiet]);};
  assert.strictEqual(rest(out),rest(base),'거래대금 10억~30억 종목은 다른 검색기 결과를 바꾸지 않는다');
  assert.strictEqual(out.paper.convergeTurn,undefined,'모의 기록은 쌓지 않는다');
  assert.strictEqual(d.orderAuthorized,false);assert.strictEqual(d.promotedEdge,true);
  assert.deepStrictEqual([d.exitPlan.version,d.exitPlan.stopLossPct,d.exitPlan.stopBasis,d.exitPlan.trailArmPct,d.exitPlan.trailPct,d.exitPlan.maxHoldDays],['exit-ct2',undefined,'close',15,-12,120]);assert.ok(d.convergeTurn.bottomPrice>0);
}finally{fs.rmSync(temp,{recursive:true,force:true});}
const py=fs.readFileSync('scripts/cloud-vm/shape_scan.py','utf8');
assert.ok(!/PAPER_KEYS = [^\n]*convergeTurn/.test(py)&&/CONVERGE_MIN_VALUE = 1_000_000_000/.test(py)&&/min_value=pd\.MIN_AVG_TRADING_VALUE_20D/.test(py));
assert.ok(!/convergeTurn/.test(fs.readFileSync('data/scanner-validation.js','utf8')),'자동매매 검색기 탭에 넣지 않는다');
// 화면: 시장 조건·예상 가격·수렴선
const src=fs.readFileSync('js/pattern-scan.js','utf8'),mt=fs.readFileSync('js/market-temp.js','utf8');
const grab=(s,n)=>{const i=s.indexOf('function '+n+'(');let k=s.indexOf('{',i),z=0;for(;k<s.length;k++){if(s[k]=='{')z++;else if(s[k]=='}'&&!--z)return s.slice(i,k+1);}};
const research=src.slice(src.indexOf('var RESEARCH_EXIT = '),src.indexOf('  // 매수후보로 볼 수 있는 날인지.'));
const api=new Function('global',"var activeTab='convergeTurn';function isGeneralScanner(){return true;}"+research+grab(src,'buyGate')+grab(src,'expectedLevels')+grab(src,'observedPatternLines')+'return {gate:s=>buyGate("convergeTurn",s),lv:(p,d)=>expectedLevels(p,null,d),lines:observedPatternLines,r:RESEARCH_EXIT.convergeTurn};')({NineUI:{krxPrice:Math.round}});
const sel=m=>({quiet:{marketRest:m},edgeSignals:{counts:{convergeTurn:2}}});
assert.deepStrictEqual([false,true,null].map(m=>api.gate(sel(m)).open),[true,false,false]);
assert.deepStrictEqual((({stop,stopPct,take,trailPct,trailArm,closeStop,floor})=>[stop,stopPct,take,trailPct,trailArm,closeStop,floor])(api.lv(10000,{convergeTurn:{bottomPrice:9610}})),[9610,-3.9,null,12,15,true,true]);
assert.strictEqual(api.lv(10000,{}),null,'바닥선 값이 없으면 손절 가격을 지어내지 않는다');
const drawn=api.lines(hit,'convergeTurn',{signal:{date:'2024-05-01',price:1},shape:{},convergeTurn:h},{});
assert.deepStrictEqual(drawn.map(l=>[l.tone,l.points[0].price,l.points[1].price]),[['resistance',h.topStart,h.topPrice],['support',h.bottomStart,h.bottomPrice]]);
assert.ok(api.r.result.includes('거래당 +'+api.r.plan.avg+'%')&&api.r.result.includes('승률 '+api.r.plan.win+'%'));
const watch=new Function(/var SCAN_BUY_MIN_[^\n]*/.exec(mt)[0]+/var SCAN_MARKET_UP_[^\n]*/.exec(mt)[0]+grab(mt,'scanWatchOnly_')+'return scanWatchOnly_;')();
assert.deepStrictEqual([watch('convergeTurn',2,{marketRest:false}),watch('convergeTurn',2,{marketRest:true}),watch('convergeTurn',2,{})],[false,true,true]);
console.log('test_converge_turn ok');
