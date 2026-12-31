// 2027-01-01 하락 채널 돌파(channel-breakout-v1): 조건별 양성·음성, 대기→돌파, 장중 판정과 마감 판정 일치, 추적·알림 경계, 화면 값, 매도 계산.
require('./helpers/common_runtime');
const assert=require('assert'),AW=require('../js/auto-wave.js'),fs=require('fs'),cp=require('child_process'),os=require('os'),path=require('path');
const day=i=>new Date(Date.UTC(2024,0,1)+i*86400000).toISOString().slice(0,10);
// 완만히 내려온 뒤(역배열) 물결치며 내려가는 하락 채널. flat일 동안은 채널 안에서 다진다.
function make(o){o=Object.assign({n:300,vol:4e5,slope:-.0042,wave:.05,crash:0},o);const b=[];let prev=60000;
  for(let i=0;i<o.n;i++){const x=i-(o.n-90),base=x<0?60000*Math.exp(-.0015*i):60000*Math.exp(-.0015*(o.n-90)+o.slope*x);
    let close=base*Math.exp(x<0?0:o.wave*Math.sin(x/90*Math.PI*2*3.4));if(o.crash&&i>=o.n-3)close*=1-o.crash;close=Math.round(close/10)*10;
    b.push({date:day(i),open:prev,high:Math.max(prev,close)*1.006,low:Math.min(prev,close)*.994,close,volume:o.vol});prev=close;}
  return b;}
const bars=make(),copy=JSON.stringify(bars),w=AW.channelBreakoutOf(bars).hit;
assert.ok(w&&w.state==='wait','대기');assert.strictEqual(JSON.stringify(bars),copy,'입력 봉을 바꾸지 않는다');
assert.ok(w.triggerPrice>=w.topPrice&&w.triggerPrice>=w.prevClose*1.05&&w.triggerPrice<w.ceilingPrice&&w.toTriggerPct<=10);
assert.strictEqual(w.triggerPrice%10,0,'돌파 기준은 실제로 낼 수 있는 호가');
const next=(close,o)=>bars.concat([Object.assign({date:day(300),open:w.prevClose,high:close*1.003,low:w.prevClose*.995,close,volume:9e5},o)]);
const s=AW.channelBreakoutOf(next(w.triggerPrice)).hit;assert.strictEqual(s.state,'signal','대기 가격에 닿으면 돌파');assert.ok(Math.abs(s.volumeRatio-2.25)<1e-9);
assert.strictEqual(s.triggerPrice,w.triggerPrice,'돌파 기준은 전날 정한 값 그대로');
const isSignal=b=>{const h=AW.channelBreakoutOf(b).hit;return !!h&&h.state==='signal';};
assert.ok(!isSignal(next(w.triggerPrice-10)),'기준 아래');assert.ok(!isSignal(next(w.triggerPrice,{high:w.triggerPrice*1.1})),'고가에서 밀림');
assert.ok(!isSignal(next(w.triggerPrice,{open:w.triggerPrice*1.01,high:w.triggerPrice*1.012})),'음봉');assert.ok(!isSignal(next(w.ceilingPrice*1.01)),'120일선·구름까지 오름');
// 장중 판정은 마감 판정과 같은 식이고, 값이 모자라면 통과로 보지 않는다.
const T=AW.channelTrigger,q=c=>({close:c,open:w.prevClose,high:c*1.003,low:w.prevClose*.995});
assert.deepStrictEqual([T(w,q(w.triggerPrice)),T(w,q(w.triggerPrice-10)),T(w,Object.assign(q(w.triggerPrice),{high:w.triggerPrice*1.1})),T(w,q(w.ceilingPrice)),T(w,{close:w.triggerPrice}),T(null,q(1)),T(w,null)],['hit','below','weak','over','missing','missing','missing']);
// 일품: 몸통 절반 이상이 윗선 위. 저가까지 위면 몸통 전부가 위라 따로 보지 않는다.
const G=(o,c)=>AW.channelGrade(100,{open:o,close:c});
assert.deepStrictEqual([G(95,105),G(95.1,105),G(94,105),G(101,105),G(90,99),G(105,101),G(null,105)].map(g=>g.prime),[true,true,false,true,false,false,false]);
assert.strictEqual(AW.channelGrade(null,{open:1,close:2}).prime,false);assert.strictEqual(G(101,105).bodyAbove,1);
assert.strictEqual(s.prime,AW.channelGrade(s.topPrice,next(w.triggerPrice)[300]).prime);assert.ok(AW.channelBreakoutOf(next(w.triggerPrice,{open:w.triggerPrice/1.004,low:w.triggerPrice/1.01})).hit.prime,'윗선 근처에서 시작한 양봉은 일품');
const pairs=[95,94].map(o=>({setup:{topPrice:100,triggerPrice:104,ceilingPrice:120},day:{close:105,open:o,high:105.1,low:o}}));
assert.deepStrictEqual(JSON.parse(cp.execFileSync(process.execPath,['scripts/cloud-vm/channel_trigger.js'],{input:JSON.stringify(pairs),encoding:'utf8'})),['prime','hit']);
const none=(o,t)=>assert.strictEqual(AW.channelBreakoutOf(make(o)).hit,null,t);
none({slope:.002},'오르는 종목');none({slope:-.0002},'내려오지 않은 횡보');none({crash:.25},'막판 급락');none({vol:3e4},'거래대금 10억원 미만');none({n:229},'봉 부족');
// 서버 묶음·추적 키·주문 경계
const temp=fs.mkdtempSync(path.join(os.tmpdir(),'channel-')),file=path.join(temp,'in.jsonl'),thin=path.join(temp,'thin.jsonl');
try{
  const line=(code,b)=>JSON.stringify({code,name:code,industry:null,daily:b.slice(-224),older:b.slice(0,-224)})+'\n';
  fs.writeFileSync(file,line('000100',bars)+line('000300',next(w.triggerPrice)));fs.writeFileSync(thin,line('000200',make({vol:1e5})));
  const run=x=>JSON.parse(cp.execFileSync(process.execPath,['scripts/cloud-vm/shape_scan.js',file,'','',x],{encoding:'utf8'}));
  const out=run(thin),base=run(''),g=out.groups.channelBreakout,by=c=>g.find(r=>r.code===c).patternDetail;
  assert.strictEqual(g[0].code,'000300','돌파한 종목이 대기보다 위');assert.strictEqual(g.length,3);
  assert.deepStrictEqual([out.edgeSignals.counts.channelBreakout,out.edgeSignals.counts.channelBreakoutWait],[1,2]);
  assert.deepStrictEqual(['000100','000300'].map(c=>by(c).edgeSignals[0].key),['channelBreakoutWait','channelBreakout']);
  const rest=o=>{const x=Object.assign({},o.groups);delete x.channelBreakout;return JSON.stringify([x,o.observed,o.extended,o.research,o.quiet]);};
  assert.strictEqual(rest(out),rest(base),'거래대금 10억~30억 종목은 다른 검색기 결과를 바꾸지 않는다');
  const d=by('000300');assert.strictEqual(d.orderAuthorized,false);assert.strictEqual(out.paper.channelBreakout,undefined,'모의 기록 없음');
  assert.deepStrictEqual([d.exitPlan.version,d.exitPlan.stopBasis,d.exitPlan.trailArmPct,d.exitPlan.trailPct,d.exitPlan.maxHoldDays],['exit-cb1','close',15,-12,20]);
}finally{fs.rmSync(temp,{recursive:true,force:true});}
for(const f of ['data/scanner-validation.js','scripts/cloud-vm/autotrader_control.py'])assert.ok(!/channelBreakout/.test(fs.readFileSync(f,'utf8')),'주문 연결 없음 '+f);
assert.ok(!/'channelBreakoutWait'/.test(fs.readFileSync('scripts/cloud-vm/shape_scan.py','utf8')),'대기 종목은 추적하지 않는다');
// 화면: 예상 가격·채널 선·정직한 성적
const src=fs.readFileSync('js/pattern-scan.js','utf8');
const grab=(t,n)=>{const i=t.indexOf('function '+n+'(');let k=t.indexOf('{',i),z=0;for(;k<t.length;k++){if(t[k]=='{')z++;else if(t[k]=='}'&&!--z)return t.slice(i,k+1);}};
const research=src.slice(src.indexOf('var RESEARCH_EXIT = '),src.indexOf('  // 매수후보로 볼 수 있는 날인지.'));
const api=new Function('global',"var activeTab='channelBreakout';function isGeneralScanner(){return true;}"+research+grab(src,'expectedLevels')+grab(src,'observedPatternLines')+'return {lv:(p,d)=>expectedLevels(p,null,d),lines:observedPatternLines,r:RESEARCH_EXIT.channelBreakout};')({NineUI:{krxPrice:Math.round}});
const x=api.lv(10000,{channelBreakout:{bottomPrice:9300}});assert.deepStrictEqual([x.stop,x.stopPct,x.trailPct,x.trailArm,x.closeStop],[9300,-7,12,15,true]);
assert.deepStrictEqual(api.lines(bars,'channelBreakout',{signal:{date:w.lastDate,price:1},shape:{},channelBreakout:w},{}).map(l=>l.tone),['resistance','support']);
assert.ok(api.r.plan.avg<0&&api.r.result.includes('거래당 '+api.r.plan.avg+'%')&&/차이 없음/.test(api.r.result),'손실 성적을 그대로 적는다');
// 장중 표시: 정규장이 아니거나 스캔이 직전 거래일 것이 아니거나 시세가 늦으면 돌파로 적지 않는다.
const term=fs.readFileSync('js/scanner-terminal.js','utf8');
const label=(o={})=>{const c={trade:true,last:'2027-01-04',scan:'2027-01-04',state:'regular',at:0,price:w.triggerPrice,...o},now=Date.parse('2027-01-05T10:00:00+09:00');
  class D extends Date{constructor(...a){super(...(a.length?a:[now]));}static now(){return now;}}
  const f=new Function('global','Date','selection','QUOTE_FRESH_MS',grab(term,'krToday')+grab(term,'channelScanFresh')+grab(term,'classifyChannel')+'return classifyChannel;')({AutoWave:AW,MarketHours:{isKrTradingDay:()=>c.trade,lastKrSessionDate:()=>c.last}},D,()=>({dataDate:c.scan}),120000);
  return f({channel:c.signal?s:w},c.none?null:{at:now-c.at,data:{price:c.price,dayOpen:c.noOpen?undefined:w.prevClose,dayHigh:w.triggerPrice*1.003,dayLow:w.prevClose*.995,market_state:c.state}});};
assert.deepStrictEqual([{}, {price:w.triggerPrice-10},{state:'post'},{scan:'2027-01-03'},{trade:false},{at:300000},{none:true},{noOpen:true},{price:w.bottomPrice-10}].map(o=>label(o).label),['일품 · 장중 돌파 중','돌파 대기','돌파 대기','돌파 대기','돌파 대기','시세 미수신','시세 미수신','시세 미수신','저점 이탈']);
assert.ok(/확정 아님/.test(label().detail));assert.ok(/watch\.map|picked\.watch/.test(src)&&/card\.hidden = r\.channel\.state === 'wait' && cls\.key !== 'new'/.test(term)&&/ps-pick\[hidden\] \{ display:none; \}/.test(fs.readFileSync('css/pattern-scan.css','utf8')),'넘기 전 종목은 목록에 보이지 않는다');assert.strictEqual(label({signal:true}),null,'이미 돌파한 종목은 장중 판정 대상이 아니다');
// 매도 계산(exit-cb1): 11거래일 저점 종가 이탈 → 다음 시가, +15% 뒤 고점 -12%, 20일.
cp.execFileSync('python3',['-c',`
import sys;sys.path.insert(0,'scripts/cloud-vm')
import exit_plan as E
R=E.CHANNEL_RULES['exit-cb1'];B=lambda o,h,l,c:dict(date='d',open=o,high=h,low=l,close=c)
pre=[B(100,101,50,100)]+[B(100,101,95,100)]*11
a=E.simulate(pre+[B(100,101,94,96),B(96,97,93,94),B(92,93,90,91)],11,R);assert a['reason']=='stopLoss' and abs(a['ret']+E.COST+.08)<1e-9,a
b=E.simulate(pre+[B(100,120,99,118),B(117,118,104,110)],11,R);assert b['reason']=='trailStop' and abs(b['ret']+E.COST-.056)<1e-9,b
c=E.simulate(pre+[B(100,102,98,101)]*25,11,R);assert c['reason']=='maxHold' and c['days']==20,c
`],{stdio:['ignore','inherit','inherit']});
console.log('test_channel_breakout ok');
