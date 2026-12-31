// 2026-12-31 정상 앞 숨고르기(summit-rest-v1): 조건별 양성·음성, 대기/신호 구분, 저유동성 종목 분리, 추적 키, 화면 값, 매도 계산.
require('./helpers/common_runtime');
const assert=require('assert'),AW=require('../js/auto-wave.js'),fs=require('fs'),cp=require('child_process'),os=require('os'),path=require('path');
const day=i=>new Date(Date.UTC(2024,0,1)+i*86400000).toISOString().slice(0,10);
// 매일 장중에 조금씩 오르는 종목. gap>0이면 밤사이에 오르고 장중에는 내린다.
function make(o){o=Object.assign({n:260,vol:3e5,base:3e5,jump:0,drop:0,gap:0},o);const b=[];let c=10000;
  for(let i=0;i<o.n;i++){let open=c*(1+o.gap),close=open*(o.gap?.998:1.002);if(o.jump&&i===o.n-10)close=open*(1+o.jump);if(o.drop&&i>=o.n-8)close=open*(1-o.drop);
    b.push({date:day(i),open,high:Math.max(open,close)*1.004,low:Math.min(open,close)*.996,close,volume:i===o.n-1?o.vol:o.base});c=close;}
  return b;}
const wait=make(),copy=JSON.stringify(wait),w=AW.summitRestOf(wait).hit,s=AW.summitRestOf(make({vol:7e5})).hit;
assert.strictEqual(JSON.stringify(wait),copy,'입력 봉을 바꾸지 않는다');
assert.strictEqual(w.state,'wait');assert.strictEqual(s.state,'signal');assert.ok(Math.abs(s.volumeRatio-7/3)<1e-9);
assert.strictEqual(w.bottomPrice,Math.min(...wait.slice(-20).map(b=>b.low)),'20일 저점');assert.ok(w.dayGainPct>0&&Math.abs(w.gapGainPct)<1e-6&&w.toBottomPct<0&&w.fromHighPct>-1);
const none=(o,t)=>assert.strictEqual(AW.summitRestOf(make(o)).hit,null,t);
none({jump:.08},'20일 안 급등 제외');none({drop:.02},'고점에서 10% 넘게 밀리면 제외');none({gap:.003},'밤사이 갭으로 오른 종목 제외');none({base:5e4,vol:5e4},'거래대금 10억원 미만 제외');none({n:130},'봉이 모자라면 판정 안 함');
const down=make({vol:7e5}),l=down[down.length-1];l.close=down[down.length-2].close*.995;l.low=Math.min(l.low,l.close*.99);assert.strictEqual(AW.summitRestOf(down).hit.state,'wait','거래가 붙어도 내린 날은 대기');
const temp=fs.mkdtempSync(path.join(os.tmpdir(),'summit-')),file=path.join(temp,'in.jsonl'),thin=path.join(temp,'thin.jsonl');
try{
  const line=(code,b)=>JSON.stringify({code,name:code,industry:null,daily:b.slice(-224),older:b.slice(0,-224)})+'\n';
  fs.writeFileSync(file,line('000100',wait)+line('000300',make({vol:7e5})));fs.writeFileSync(thin,line('000200',make({base:8e4,vol:2e5})));
  const run=x=>JSON.parse(cp.execFileSync(process.execPath,['scripts/cloud-vm/shape_scan.js',file,'','',x],{encoding:'utf8'}));
  const out=run(thin),base=run(''),g=out.groups.summitRest,by=c=>g.find(r=>r.code===c).patternDetail;
  assert.deepStrictEqual(g.map(r=>r.code).slice(-1),['000100'],'대기는 거래가 붙은 종목 아래');assert.strictEqual(g.length,3);
  assert.deepStrictEqual([out.edgeSignals.counts.summitRest,out.edgeSignals.counts.summitRestWait],[2,1]);
  assert.deepStrictEqual(['000100','000200','000300'].map(c=>by(c).edgeSignals[0].key),['summitRestWait','summitRest','summitRest'],'추적 키를 나눈다');
  const rest=o=>{const x=Object.assign({},o.groups);delete x.summitRest;return JSON.stringify([x,o.observed,o.extended,o.research,o.quiet]);};
  assert.strictEqual(rest(out),rest(base),'거래대금 10억~30억 종목은 다른 검색기 결과를 바꾸지 않는다');
  const d=by('000300');assert.strictEqual(d.orderAuthorized,false);assert.strictEqual(out.paper.summitRest,undefined);
  assert.deepStrictEqual([d.exitPlan.version,d.exitPlan.stopLossPct,d.exitPlan.stopBasis,d.exitPlan.trailArmPct,d.exitPlan.trailPct,d.exitPlan.maxHoldDays],['exit-sm1',undefined,'close',20,-20,120]);
}finally{fs.rmSync(temp,{recursive:true,force:true});}
assert.ok(!/summitRest/.test(fs.readFileSync('data/scanner-validation.js','utf8')),'자동매매 검색기 탭에 넣지 않는다');
assert.ok(!/summitRest/.test(fs.readFileSync('scripts/cloud-vm/autotrader_control.py','utf8')),'주문 연결 없음');
const src=fs.readFileSync('js/pattern-scan.js','utf8');
const grab=(t,n)=>{const i=t.indexOf('function '+n+'(');let k=t.indexOf('{',i),z=0;for(;k<t.length;k++){if(t[k]=='{')z++;else if(t[k]=='}'&&!--z)return t.slice(i,k+1);}};
const research=src.slice(src.indexOf('var RESEARCH_EXIT = '),src.indexOf('  // 매수후보로 볼 수 있는 날인지.'));
const api=new Function('global',"var activeTab='summitRest';function isGeneralScanner(){return true;}"+research+grab(src,'expectedLevels')+grab(src,'observedPatternLines')+'return {lv:(p,d)=>expectedLevels(p,null,d),lines:observedPatternLines,r:RESEARCH_EXIT.summitRest};')({NineUI:{krxPrice:Math.round}});
const x=api.lv(10000,{summitRest:{bottomPrice:9300}});assert.deepStrictEqual([x.stop,x.stopPct,x.trailPct,x.trailArm,x.closeStop],[9300,-7,20,20,true]);
assert.strictEqual(api.lv(10000,{convergeTurn:{bottomPrice:9000}}),null,'다른 검색기 값을 쓰지 않는다');
assert.deepStrictEqual(api.lines(wait,'summitRest',{signal:{date:'2024-12-31',price:1},shape:{},summitRest:w},{}).map(q=>q.tone),['support','resistance']);
assert.ok(api.r.result.includes('거래당 +'+api.r.plan.avg+'%')&&api.r.result.includes('승률 '+api.r.plan.win+'%')&&/급등장/.test(api.r.result),'급등장 성적은 따로 적는다');
// 매도 계산(exit-sm1): 저점 종가 이탈 → 다음 시가, +20% 뒤 고점 -20%, 신호일 뒤 봉은 바닥 계산에 쓰지 않는다.
const py=`
import sys;sys.path.insert(0,'scripts/cloud-vm')
import exit_plan as E
R=E.SUMMIT_RULES['exit-sm1'];B=lambda o,h,l,c:dict(date='d',open=o,high=h,low=l,close=c)
pre=[B(100,101,95,100)]*25
a=E.simulate(pre+[B(100,101,94,96),B(96,97,93,94),B(92,93,90,91)],24,R);assert a['reason']=='stopLoss' and abs(a['ret']+E.COST-(-.08))<1e-9,a
b=E.simulate(pre+[B(100,130,99,125),B(120,121,103,110)],24,R);assert b['reason']=='trailStop' and abs(b['ret']+E.COST-.04)<1e-9,b
c=E.simulate(pre+[B(100,118,99,115),B(110,111,96,97)],24,R);assert c['status']=='open' and c['reason']=='holding',c
d=E.simulate(pre+[B(100,101,94,94)],24,R);assert d['reason']=='pendingStop',d
assert E.simulate(pre,24,R)['status']=='no_entry'
`;
cp.execFileSync('python3',['-c',py],{stdio:['ignore','inherit','inherit']});
console.log('test_summit_rest ok');
