
require('./helpers/common_runtime');
// 체크포인트 '지금 할 것 / 하지 말아야 할 것' 규칙 시나리오(2026-10-23). 값이 없으면 항목을 빼고 지어내지 않는다.
const fs=require('fs'),vm=require('vm'),assert=require('node:assert/strict');
const src=fs.readFileSync('js/market-temp.js','utf8').replace('global.MarketTemp = MarketTemp;','global.MarketTemp = MarketTemp; global.t={checkpointFacts_,checkpointMarketFlows_,renderCheckpointMarketFlows_,gapReading_,strengthReading_,buildCloseOverview_,entryReading_};');
const sb={window:{NineUI:{escapeHtml:s=>String(s),number:n=>String(n)}},document:{readyState:'loading',addEventListener(){}},console,setTimeout,clearTimeout,fetch:async()=>({ok:true,json:async()=>({data:{}})}),Date:class extends Date{static now(){return Date.UTC(2026,9,23,0,0);}}};
vm.runInNewContext(src,sb);
const checkpoint=sb.window.t.checkpointFacts_;
const f=(data,models,macro,domestic)=>checkpoint(data,models,macro,domestic===undefined?{
  investor: models.some(m=>m.id==='foreign')?{KOSPI:{asOf:'2026-10-22',rows:[{date:'2026-10-22',foreign:-10,institution:-20,individual:30}]},KOSDAQ:{rows:[]}}:{}
}:domestic);
const actor=(id,v)=>({id,label:{foreign:'외국인',institution:'기관',individual:'개인'}[id],detail:'코스피·코스닥 일별 순매수',points:[{date:'2026-10-22',score:v}]});
const vol=(v,intraday=false)=>({id:'kospi-volume',label:'코스피 거래량',value:v,valueText:v+'%',date:'2026-10-22',statusText:v<80?'낮음':v>=180?'극도로 높음':'평소 수준',intraday});
const fx=d=>({id:'fx',value:1330,valueText:'1,330.0원',delta:d,changeText:d+'원',date:'2026-10-22'});
const row=(symbol,a,b)=>({symbol,chart:[{date:'20261021',close:b},{date:'20261022',close:a}]});
const macro=(vix,nq,sox)=>[row('VIX',vix[0],vix[1]),row('NASDAQ_INDEX',nq[0],nq[1]),row('SOX',sox[0],sox[1])];
const data=(up,down)=>({updatedAt:'2026-10-23 06:00:00',marketBreadth:{total:{up,down,flat:10,total:up+down+10}}});
const sell=[actor('foreign',-10e8),actor('institution',-20e8),actor('individual',30e8)];
const buy=[actor('foreign',10e8),actor('institution',20e8),actor('individual',-30e8)];
const mixed=[actor('foreign',10e8),actor('institution',-20e8),actor('individual',5e8)];
const cases=[
 ['약세',f(data(400,2100),[...sell,vol(70),fx(8)],macro([20,16],[28800,29700],[10500,11500]))],
 ['강세',f(data(2000,400),[...buy,vol(110),fx(-6)],macro([15,16],[30300,29700],[11800,11500]))],
 ['혼조',f(data(1200,1200),[...mixed,vol(100),fx(1)],macro([16,16],[29700,29650],[11500,11490]))],
 ['거래량 급증',f(data(2000,400),[...buy,vol(200)],[])],
 ['데이터 일부 없음',f(data(400,2100),[vol(70)],null)],
];
const [bear,bull,mix,surge,part]=cases.map(c=>c[1]);
assert(bear.avoid[0].includes('하락 속 거래량이 낮은 날'));assert(bear.avoid.some(s=>s.includes('환율이 크게')));assert(bear.avoid.some(s=>s.includes('공포지수')));
assert(bear.items.some(i=>i.label.includes('미국')) && bear.items.length===4 && bear.avoid.length<=4);
assert(bull.avoid.every(s=>!s.includes('공포지수')) && bull.items.length>=3);
assert(mix.avoid.length>=1 && mix.items.every(i=>i.evidence));
assert(surge.avoid.some(s=>s.includes('거래량이 급증')) && !surge.items.some(i=>i.label.includes('미국')));
assert(!part.items.some(i=>i.label.includes('환율')||i.label.includes('미국')) && part.items.length>=1 && part.avoid.length>=1);
assert.deepEqual(part.avoid, part.avoid.filter((t,i)=>part.avoid.indexOf(t)===i));
[...cases.map(c=>c[1].items.concat(c[1].avoid.map(a=>({label:a,evidence:'',check:''})))).flat()].forEach(x=>assert(!/(사세요|파세요|매수하세요|매도하세요)/.test(JSON.stringify(x)),'매매 지시 문구 금지'));
console.log('scenario | 지금 할 것(항목) | 하지 말아야 할 것');
cases.forEach(([n,r])=>console.log(n+' | '+r.items.map(i=>i.label).join(' / ')+' | '+r.avoid.join(' / ')));

// 두 시장의 반대 방향을 합산해 '외국인·기관이 팔고 개인이 받는다'고 단정하지 않는다.
const split={investor:{
 KOSPI:{asOf:'2026-11-12',rows:[{date:'2026-11-12',foreign:2436,institution:-5862,individual:-1788}]},
 KOSDAQ:{asOf:'2026-11-12',rows:[{date:'2026-11-12',foreign:-3115,institution:11,individual:3084}]}
}};
const splitFacts=f(data(1300,1400),[],[],split);
assert(splitFacts.title.includes('엇갈립니다'));
assert.equal(splitFacts.items[0].marketFlows[0].actors[0].value,2436);
assert.equal(splitFacts.items[0].marketFlows[1].actors[0].value,-3115);
const splitHtml=sb.window.t.renderCheckpointMarketFlows_(splitFacts.items[0].marketFlows);
assert(splitHtml.includes('+2,436억원')&&splitHtml.includes('−3,115억원'));
assert(!splitHtml.includes('−679억원'));
const missing={investor:{KOSPI:split.investor.KOSPI,KOSDAQ:{asOf:'2026-11-12',rows:[
 {date:'2026-11-11',foreign:999,institution:5,individual:-2},
 {date:'2026-11-12',foreign:null,institution:0,individual:null}
]}}};
const missingHtml=sb.window.t.renderCheckpointMarketFlows_(sb.window.t.checkpointMarketFlows_(missing));
assert(missingHtml.includes('미집계')&&missingHtml.includes('순매매 없음')&&!missingHtml.includes('999억원'));
console.log('코스피·코스닥 분리 수급/기준일/결측 검증 통과');

// 2026-12-04 마감 집계 해석: 괴리·시장 체력을 판정 문장으로, 체크포인트 앞에 사이트 자료 항목.
const T=sb.window.t;
assert.equal(T.gapReading_({indexChangePct:1.2,medianChangePct:-0.3,gapPp:1.5}).tag,'대형주 쏠림');
assert.equal(T.gapReading_({indexChangePct:-1,medianChangePct:0.2,gapPp:-1.2}).tag,'지수만 하락');
assert.equal(T.gapReading_({indexChangePct:0.4,medianChangePct:0.3,gapPp:0.1}).tag,'체감 일치');
assert.equal(T.gapReading_({indexChangePct:-0.5,medianChangePct:-1.5,gapPp:1}).tag,'체감이 더 나쁨');
assert.equal(T.gapReading_({indexChangePct:null,medianChangePct:0,gapPp:null}),null);
const ma=(a,b,c,d)=>({all:{aboveMA:{5:{pct:a},20:{pct:b},60:{pct:c},224:{pct:d}}}});
const st=T.strengthReading_(ma(77,55,35,30));
assert(st.lead.includes('5일선 위 77%') && st.lead.includes('약 8종목'));
assert.equal(T.strengthReading_(ma(85,70,65,62)).phase.tag,'전반 상승 추세');
assert(T.strengthReading_(ma(85,70,65,62)).phase.text.includes('단기 과열'));
assert.equal(T.strengthReading_(ma(25,30,70,65)).phase.tag,'상승 추세 속 눌림');
assert.equal(T.strengthReading_(ma(20,25,30,35)).phase.tag,'전반 약세');
assert.equal(T.strengthReading_({}),null);
const overview={market:{asOf:'2026-12-03',markets:Object.assign(ma(77,62,35,30),{
  KOSPI:{indexChangePct:1.2,medianChangePct:-0.3,gapPp:1.5,sample:900,up:300,down:550,flat:50,aboveMA:{5:{pct:70,above:630,sample:900}}},
  KOSDAQ:{indexChangePct:0.2,medianChangePct:0.1,gapPp:0.1,sample:1500,up:700,down:700,flat:100,aboveMA:{}}})},
  scanners:{asOf:'2026-12-03',groups:{sectorRebound:{candidates:0},oversoldRebound:{candidates:2},leaderPullback:{candidates:9}}}};
const withSite=f(Object.assign(data(400,2100),{closeOverview:overview}),[...sell,vol(70),fx(8)],macro([20,16],[28800,29700],[10500,11500]));
assert(withSite.items[0].label.startsWith('오늘 장의 국면: 하락 추세 속 단기 반등'));
assert(withSite.items[1].label.includes('대형주 쏠림') && withSite.items[1].evidence.includes('보통 종목 −0.30%'));
assert(withSite.items[2].evidence.includes('업종 급락 반등 0건 · 낙폭과대 반등 2건(관찰만) · 급락 전환 미집계') && withSite.items[2].check.includes('매수후보로 볼 종목이 없는 날') && withSite.items[2].link.href==='/page/stock?view=scanner');
assert(withSite.items.length===5 && withSite.avoid.length<=4);
assert(withSite.avoid.some(a=>a.includes('대형주 몇 개가 지수를 끌어올렸')));
[...withSite.items,...withSite.avoid.map(a=>({label:a}))].forEach(x=>assert(!/(사세요|파세요|매수하세요|매도하세요)/.test(JSON.stringify(x))));
const html=T.buildCloseOverview_(overview);
assert(html.includes('mt-close-read is-large') && html.includes('대형주 쏠림') && html.includes('체감 일치'));
assert(html.includes('시장별로 엇갈림') && html.includes('내 종목이 실제로 올랐는지'));
assert(html.includes('mt-close-take is-rebound') && html.includes('10종목 중 약 8종목'));
assert(html.includes('최근 1주 단기 흐름') && html.includes('10종목 중 8종목이 위') && html.includes('단기 반등: 5일선 위 77%'));
assert(html.includes('630 / 900') && html.includes('<details class="mt-cx-more">'));
// 2026-12-25 낙폭과대 반등은 41종목 이상 걸린 날만 매수후보로 센다.
assert(html.includes('오늘 후보 0건') && html.includes('매수후보 없음') && html.includes('낙폭과대 반등 2건은 관찰만(41건 이상이어야 매수후보)') && !html.includes('주도주 조용한 눌림'));
const crowded=T.buildCloseOverview_({scanners:{asOf:'2026-12-04',groups:{sectorRebound:{candidates:3},oversoldRebound:{candidates:60}}}});
assert(crowded.includes('오늘 후보 63건') && crowded.includes('후보 있음') && !crowded.includes('관찰만'));
assert(html.includes('추적 미집계') && !/사세요|파세요|매수하세요|매도하세요/.test(html));
const tracked=T.buildCloseOverview_({scanners:{asOf:'2026-12-04',previousTrackDate:'2026-12-03',groups:{sectorRebound:{candidates:7,tracked:3,trackDelta:-7},sectorTurn:{candidates:1,tracked:2},fanLeader:{candidates:0}}}});
assert(tracked.includes('신규 추적 ↘ −7') && tracked.includes('신규 추적 ↗ +2') && tracked.includes('신규 추적 없음'));
// 2026-12-05 오늘 신규 진입(종합): 지수 충격·상승하락 종목·외국인+기관·60일선 위 종목·코스피 60일선을 −2~+2로 합산.
const mk=(o)=>({all:{aboveMA:{20:{pct:o.p20},60:{pct:o.p60}}},
  KOSPI:{indexChangePct:o.idx,sample:o.s,up:o.up,down:o.down,indexMA60:o.above==null?null:{close:100,ma:90,above:o.above},investor:o.inv||null},
  KOSDAQ:{indexChangePct:o.idx,sample:o.s,up:o.up,down:o.down}});
const crashDay=T.entryReading_(mk({idx:-5.2,s:100,up:17,down:81,p20:64.9,p60:29,above:false,inv:{foreign:-12000,institution:3000,foreignPrior5:5000,institutionPrior5:1000}}));
assert.equal(crashDay.info.tag,'쉬기'); assert(crashDay.crash && crashDay.total<=-5);
assert(crashDay.factors.find(f=>f.key==='flow').note.includes('매도 전환'));
assert.equal(T.entryReading_(mk({idx:1.4,s:100,up:70,down:25,p20:65,p60:62,above:true,inv:{foreign:3000,institution:500}})).info.tag,'공격');
assert.equal(T.entryReading_(mk({idx:0.2,s:100,up:48,down:45,p20:55,p60:45,above:true})).info.tag,'보통');
assert.equal(T.entryReading_(mk({idx:-1.2,s:100,up:30,down:65,p20:40,p60:45,above:true})).info.tag,'쉬기');
assert.equal(T.entryReading_({KOSPI:{indexMA60:{close:1,ma:2,above:false}}}).info.tag,'판정 보류');
assert.equal(T.entryReading_({}),null);
const flowMissing=T.entryReading_(mk({idx:0.5,s:100,up:50,down:45,p20:55,p60:55,above:true}));
assert.equal(flowMissing.known,4); assert(flowMissing.factors.find(f=>f.key==='flow').value==='미집계');
// 폭락일 국면은 혼조가 아니라 급락장(이평선보다 하루 충격 우선).
const crashPhase=T.strengthReading_(Object.assign(mk({idx:-5.2,s:100,up:17,down:81}),{all:{aboveMA:{5:{pct:36.8},20:{pct:64.9},60:{pct:29},224:{pct:14.3}}}}));
assert.equal(crashPhase.phase.tag,'급락장');
const crashFacts=f(Object.assign(data(400,2100),{closeOverview:{market:{asOf:'2026-12-04',markets:Object.assign(mk({idx:-5.2,s:100,up:17,down:81}),{all:{aboveMA:{5:{pct:36.8},20:{pct:64.9},60:{pct:29},224:{pct:14.3}}}})}}}),[...sell,vol(70),fx(8)],macro([20,16],[28800,29700],[10500,11500]));
assert(crashFacts.items[0].label==='오늘 장의 국면: 급락장' && crashFacts.items[0].evidence.includes('하락 종목 81%'));
assert(crashFacts.avoid.some(a=>a.includes('물타기나 투매')) && !crashFacts.avoid.some(a=>a.includes('합산')));
assert(!html.includes('오늘 신규 진입') && !html.includes('mt-cx-level')); // intraday flow replaces entry verdict
assert(html.includes('미집계') && html.includes('진입 판정에 쓰지 않음') && html.includes('#scanner=oversoldRebound'));
const noData=T.buildCloseOverview_({});
assert(!noData.includes('오늘 신규 진입'));
assert(!noData.includes('mt-close-read') && !noData.includes('mt-close-take') && !noData.includes('mt-cx-verdict'));
console.log('마감 집계 해석·사이트 체크포인트 항목 통과');
