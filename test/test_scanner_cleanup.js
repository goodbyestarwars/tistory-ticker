// 2026-12-31 검색기 정리: 낙폭과대 급락일 제한, 연속 포착의 지난 신호, 급락 전환 통합, 저녁 검색기 분봉, 삭제 이력 문서.
require('./helpers/common_runtime');
const assert=require('node:assert/strict'),fs=require('fs'),os=require('os'),path=require('path'),cp=require('child_process'),vm=require('vm');
const src=fs.readFileSync('js/pattern-scan.js','utf8'),term=fs.readFileSync('js/scanner-terminal.js','utf8');
const grab=(s,n)=>{const i=s.indexOf('function '+n+'(');let d=0;for(let k=s.indexOf('{',i);k<s.length;k++){if(s[k]==='{')d++;else if(s[k]==='}'&&!--d)return s.slice(i,k+1);}};
// 1) 목록 나누기
const make=n=>new Function(src.slice(src.indexOf('var RESEARCH_EXIT = '),src.indexOf('  function buyGateHtml('))+grab(src,'gateClosed')+grab(src,'pastSignal')+grab(src,'monthDay')+grab(src,'signalRunText')
  +'function shapeSelection(){return {edgeSignals:{counts:{oversoldRebound:'+n+'}}};}function detailFor(i){return i.patternDetail||{};}'+grab(src,'simpleRows')+'return {rows:simpleRows,text:signalRunText};')();
const row=(code,run)=>({code,publicStatus:{key:'confirmed'},members:[],classified:[{member:{item:{code,patternDetail:{promotedEdge:true,signalRun:run}}}}]});
const model={rows:[row('A',{firstDate:'2026-12-30',day:1,state:'open'}),row('B',{firstDate:'2026-12-23',day:5,state:'stop',exitDate:'2026-12-28'}),row('C',{firstDate:'2026-12-29',day:2,state:'open'}),row('D')]};
const codes=l=>l.map(r=>r.code).join('');
let p=make(41).rows(model,'oversoldRebound');assert.equal(codes(p.yes),'ACD');assert.equal(codes(p.past),'B');
for(const n of [1,40,null]){p=make(n).rows(model,'oversoldRebound');assert.equal(codes(p.yes)+codes(p.past)+codes(p.manual),'','급락일이 아니면 종목을 올리지 않는다');}
assert.equal(codes(make(1).rows(model,'sectorRebound').yes),'ACD','기준이 없는 검색기는 막지 않는다');
const text=make(41).text;
assert.equal(text({firstDate:'2026-12-23',day:5,state:'stop',exitDate:'2026-12-28'}),'첫 포착 12/23 · 5거래일째 · 첫 신호 매수는 손절(12/28)');
assert.equal(text({firstDate:'2026-12-30',day:1,state:'open'}),'','첫날은 적지 않는다');assert.equal(text(null),'','서버 값이 없으면 지어내지 않는다');
// 2) 서버 연속 포착: 리브스메드와 같은 모양(급락 뒤 다음 날 시가 매수, 이틀째 저가가 -10%)
const day=i=>new Date(Date.UTC(2025,0,1)+i*86400000).toISOString().slice(0,10),bars=[];
for(let i=0;i<180;i++)bars.push({date:day(i),open:40000,high:40400,low:39600,close:40000+(i%2?100:-100),volume:5e5});
const add=(o,h,l,c)=>bars.push({date:day(bars.length),open:o,high:h,low:l,close:c,volume:5e5});
add(31050,31850,28950,30650);add(30150,31000,28900,29600);add(29000,29200,27100,27450);add(27650,27900,26400,27050);
const temp=fs.mkdtempSync(path.join(os.tmpdir(),'run-')),scan=list=>{const f=path.join(temp,'in.jsonl');fs.writeFileSync(f,JSON.stringify({code:'000100',name:'합성',daily:list})+'\n');
  const out=JSON.parse(cp.execFileSync(process.execPath,['scripts/cloud-vm/shape_scan.js',f],{encoding:'utf8'}));assert.equal(out.edgeSignals.counts.oversoldRebound,1,'집계에는 그대로 들어간다');return out.groups.oversoldRebound[0].patternDetail.signalRun;};
try{
  assert.deepEqual(scan(bars.slice(0,181)),{firstDate:day(180),day:1,state:'open'});
  assert.deepEqual(scan(bars.slice(0,182)),{firstDate:day(180),day:2,state:'open'});
  assert.deepEqual(scan(bars),{firstDate:day(180),day:4,state:'stop',exitDate:day(182)},'30,150원의 -10%인 27,135원 아래');
  const flat=bars.slice(0,181).concat([1,2,3].map(k=>({date:day(180+k),open:30000,high:30300,low:29700,close:30000-k*50,volume:5e5})));
  assert.deepEqual(scan(flat),{firstDate:day(180),day:4,state:'expired',exitDate:day(183)});
}finally{fs.rmSync(temp,{recursive:true,force:true});}
// 3) 통합 표시와 저녁 분봉
assert.ok(src.includes('위 매물 적음 · 최대 10거래일 보유 가능') && /activeTab==='sectorRebound' && \(d\.sectorRebound \|\| \{\}\)\.turn===true/.test(src));
const ev=new Function('num','fmtPct',grab(term,'eveningBars')+grab(term,'eveningStatus')+'return {bars:eveningBars,status:eveningStatus};')(v=>v==null||v===''||!isFinite(Number(v))?null:Number(v),v=>'+'+v.toFixed(2)+'%');
const rows=[['2026-12-29','19:00'],['2026-12-30','08:55'],['2026-12-30','09:00'],['2026-12-30','19:55'],['2026-12-30','20:00']].map(([date,time])=>({date,time,open:1,high:1,low:1,close:1}));
assert.deepEqual(ev.bars(rows,'2026-12-30').map(b=>b.time),['09:00','19:55'],'그날 09:00~20:00만');
assert.equal(ev.status({state:'holding',buy:20550,buyTime:'1950'},20550),'저녁 19:50에 20,550원 체결');
assert.ok(ev.status({state:'unfilled'},20100).includes('미체결'));assert.ok(ev.status(null,20100).includes('20:05 이후'));
assert.ok(!/에서 3% 낮은 매수가/.test(term) && !/종가보다 3% 낮은 가격에/.test(src),'저녁 비율은 검색기마다 다르다');
// 3-1) 손절이 없는 종가배팅도 근거 칸이 새로 그려진다(빈 손절가에서 멈추면 앞 종목의 근거·분봉이 남는다)
const cells={},host={querySelector:q=>cells[q]=cells[q]||{innerHTML:''}},evidence=levels=>{new Function('state','T','esc','num','selection','classify','kst','shortDate','sourceName','cell','row','detail',grab(term,'renderEvidence')+'renderEvidence(row,detail);')(
  {host},()=>({state:()=>({tab:'eveningDip'}),rule:()=>({gate:''})}),String,Number,()=>null,()=>({key:'none',label:'',detail:'',noLevel:true}),String,String,String,(a,b)=>'<dt>'+a+'</dt><dd>'+b+'</dd>',{code:'000100',name:'합성',date:'2026-12-30',keys:[],lines:[],reasons:[],hasPlan:true,levels},{tab:'eveningDip'});return cells['#stEvidence'].innerHTML;};
const dipHtml=evidence({buyPct:-5,buy:109600,nextOpen:true,stopPct:null,stop:null,take:null,trailPct:null,after:''});
assert.ok(dipHtml.includes('109,600원 · 종가 -5%') && dipHtml.includes('손절 없음 · 다음 날 09:00 시가 매도') && !/null/.test(dipHtml),dipHtml);
assert.ok(evidence({buyPct:-3,buy:111900,stopPct:-7,stop:104100,take:null,trailPct:7,trailArm:10,after:''}).includes('104,100원'));
assert.ok(/floorLine = levels\.stop \|\| levels\.buy/.test(src) && !/minValue: levels\.stop/.test(src),'일봉 차트 축도 빈 손절가를 쓰지 않는다');
// 4) 삭제 이력: 메뉴에서 뺀 검색기는 모두 이유가 적혀 있다
const ctx={window:{},document:{readyState:'loading',addEventListener(){}},console};vm.runInNewContext(src,ctx);const api=ctx.window.PatternScan;
const V={};vm.runInNewContext(fs.readFileSync('data/scanner-validation.js','utf8'),{window:V});
const shown=Object.values(api.scannerGroups).flat().concat(V.SCANNER_VALIDATION.strategies.filter(s=>s.adopted).map(s=>s.key)),doc=fs.readFileSync('docs/stock-search/scanner/REMOVED_SCANNERS.md','utf8');
for(const m of api.menuTabs)assert.equal(doc.includes('`'+m.key+'`'),!shown.includes(m.key),m.key+': 삭제 이력과 메뉴가 어긋난다');
// 5) 운영센터 추천 목록: 삭제한 검색기는 빼고, 이미 낸 주문의 이름표는 남긴다
const ops=fs.readFileSync('js/auto-trader.js','utf8'),live=new Function(/var REMOVED_SCANNERS = .*?;/.exec(ops)[0]+grab(ops,'liveCandidates')+'return {live:liveCandidates,gone:REMOVED_SCANNERS};')();
assert.deepEqual(live.live([{scanner:'revSideBreakout'},{scanner:'quietLeaderPullback'},{scanner:'bottomTurn'}]),[{scanner:'bottomTurn'}]);assert.deepEqual(live.live(null),[]);
assert.ok(!/[^.]cand\.rows \|\| \[\];/.test(ops) && ops.includes("SIDE_ENTRY: '역배열 끝 옆배열 돌파 진입'"));
console.log('test_scanner_cleanup ok');
