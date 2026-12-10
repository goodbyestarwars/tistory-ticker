'use strict';
// 정규장 한 줄 '오늘 흐름'(2026-12-08): 시가 대비·당일 범위 위치·최근 5분 방향/구조, 한두 호가 흔들림에 깜빡이지 않음.
require('./helpers/common_runtime');
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
let now=Date.parse('2026-12-08T09:10:00+09:00');
class Clock extends Date {static now(){return now;}}
const window={addEventListener(){},MarketHours:{krCash(date){
  const m=new Date(+date+32400000).getUTCHours()*60+new Date(+date+32400000).getUTCMinutes();
  return {phase:m>=540&&m<930?'regular':'closed',label:'정규장',nxtOpen:false};
}}};
const source=fs.readFileSync('js/order-book.js','utf8').replace('global.OrderBook = OrderBook;',
  'global.test={state,sessionPriceFlow,recentTrend,bookTickSize,recordLiveTrade,strongFlow}; global.OrderBook = OrderBook;');
vm.runInNewContext(source,{window,document:{readyState:'loading',addEventListener(){}},Date:Clock,setTimeout,clearTimeout,setInterval,clearInterval});
const t=window.test;
const book={asks:[{price:36700,qty:10},{price:36750,qty:10},{price:36800,qty:10}],bids:[{price:36650,qty:10},{price:36600,qty:10}]};
assert.equal(t.bookTickSize(book),50);
function hhmmss(ms){return new Date(ms+32400000).toISOString().slice(11,19).replace(/:/g,'');}
function print2(price){t.recordLiveTrade({time:hhmmss(now),date:'20261210',price,qty:1,direction:'unknown'});}
function print(price){t.recordLiveTrade({time:hhmmss(now),date:'20261208',price,qty:1,direction:'unknown'});}
t.state.code='083650';
t.state.summary={date:'2026-12-08',open:37000,high:37100,low:36500};
print(36800);
assert.match(t.sessionPriceFlow(now,book),/^오늘 흐름 · 시가 대비 -0.54% · 당일 범위 중간\(50%\) · 최근 흐름 관측 중/);
// 한 호가씩 오르내리는 5분: 보합 범위(2호가) 안이라 횡보로 유지되고 매초 부호가 바뀌지 않는다.
const seen=new Set();
for(let i=1;i<=300;i++){now+=1000;print(i%2?36850:36800);if(i>60)seen.add(t.sessionPriceFlow(now,book).match(/최근 \d+분 (\S+)/)[1]);}
assert.deepEqual([...seen],['횡보']);
assert.equal(t.state.oneLineStrength,'');
// 고점·저점을 낮추며 내려가는 5분은 하락 흐름 + 구조로 표시한다.
for(let i=1;i<=300;i++){now+=1000;print(36800-Math.floor(i/30)*50+(i%2?50:0));t.sessionPriceFlow(now,book);}
let text=t.sessionPriceFlow(now,book);
assert.match(text,/최근 5분 하락 흐름 -[\d.]+%\(고점·저점 낮춤\)/,text);
assert.doesNotMatch(text,/수신 구간|REST|실시간 가격 관측/);
// 하락 흐름 + 고점·저점 낮춤 = 강한 하락(배경 파란 번개 화살표).
assert.equal(t.state.oneLineStrength,'down');
// 반등이 잠깐(20초 미만) 나와도 표시는 하락 흐름을 유지하고, 이어지면 바뀐다.
const trendNow=()=>t.recentTrend(t.state.sessionPrices,now,50).dir;
let i=0;while(trendNow()!=='up' && i<400){now+=1000;i++;print(36350+i*10);}
assert.equal(trendNow(),'up');
assert.match(t.sessionPriceFlow(now,book),/하락 흐름.*상승 전환 확인 중/);
assert.equal(t.state.oneLineStrength,'','전환 확인 중에는 강한 흐름 표시 안 함');
for(let k=0;k<40;k++){now+=1000;i++;print(36350+i*10);t.sessionPriceFlow(now,book);}
assert.match(t.sessionPriceFlow(now,book),/상승 흐름/);assert.doesNotMatch(t.sessionPriceFlow(now,book),/전환 확인 중/);
// 오늘 일봉이 아니면 시가/범위를 만들지 않는다.
t.state.summary={date:'2026-12-05',open:37000,high:37100,low:36500};
assert.doesNotMatch(t.sessionPriceFlow(now,book),/시가 대비|당일 범위/);
// 1분 넘게 새 체결이 없으면 마지막 관측값으로 표시한다.
now+=61000;assert.match(t.sessionPriceFlow(now,book),/마지막 관측값/);assert.equal(t.state.oneLineStrength,'');
// 상승 흐름 + 시가 대비 상승 + 당일 범위 상단 = 강한 상승(구조가 '같은 범위'여도).
t.state.sessionPrices.pendingDir=null;
assert.equal(t.strongFlow({},'up',{structure:'같은 범위 등락'},{rate:2,pos:0.9}),'up');
assert.equal(t.strongFlow({},'up',{structure:'같은 범위 등락'},{rate:2,pos:0.5}),'');
assert.equal(t.strongFlow({},'up',{structure:'고점·저점 높임'},null),'up');
assert.equal(t.strongFlow({pendingDir:'flat'},'up',{structure:'고점·저점 높임'},null),'');
assert.equal(t.strongFlow({},'flat',{structure:'고점·저점 높임'},{rate:2,pos:1}),'');
// 2026-12-10: 갭상승 후 밀림(전일 대비 +5.48%, 시가 대비 -4.55%, 당일 범위 하단)은 전일 대비를 함께 적고
// 당일 기준 강한 하락 화살표를 띄우지 않는다. 전일 대비도 하락이면 기존처럼 강한 하락.
assert.equal(t.strongFlow({},'down',{structure:'같은 범위 등락'},{rate:-4.55,pos:0.24,prev:5.48}),'');
assert.equal(t.strongFlow({},'down',{structure:'같은 범위 등락'},{rate:-4.55,pos:0.24,prev:-1}),'down');
assert.equal(t.strongFlow({},'down',{structure:'고점·저점 낮춤'},{rate:-4.55,pos:0.24,prev:5.48}),'down','최근 구조 하락은 유지');
now=Date.parse('2026-12-10T15:00:00+09:00');
t.state.code='0193T0';t.state.sessionPrices=null;t.state.liveTrades=[];t.state.lastLiveTradeDate=null;
t.state.summary={date:'2026-12-10',open:4940,high:5060,low:4605};
t.state.lastRealtimeQuote={code:'0193T0',price:4715,changeRate:5.48};
print2(4715);
text=t.sessionPriceFlow(now,book);
assert.match(text,/^오늘 흐름 · 전일 대비 \+5\.48% · 시가 대비 -4\.55%\(갭상승 후 밀림\) · 당일 범위 하단\(24%\)/,text);
assert.equal(t.state.oneLineStrength,'');
console.log('PASS regular-session overall flow: open/range context, 5-min trend, noise band, hold time, stale day row, strong up/down');
