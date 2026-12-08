'use strict';
require('./helpers/common_runtime');
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const window={addEventListener(){}};
let now=Date.parse('2026-12-04T10:00:00+09:00');
class Clock extends Date {static now(){return now;}}
const injection=`global.testFlow={state,bookOneLine,combinedFlow,resetFlow,
configure:function(current,previous,priceMove,refill,provider,scope){
 resetFlow();state.code='083650';state.lastBookMeta={ws:true};
 flowKey=[state.code,kstDay(Date.now())].concat(provider==='Kiwoom'?['Kiwoom',scope||'AL']:['KIS','H0UNCNT0']).join('/');
 flowStart=Date.now()-61000;
 flow.set(Date.now()-45000,previous);flow.set(Date.now()-15000,current);
 for(var i=60;i>=0;i--){
  flowBooks.set(Date.now()-i*1000,{at:Date.now()-i*1000,
   ask:{price:101+(i===0?priceMove:0),qty:i===0?(refill?150:50):100},
   bid:{price:100+(i===0?priceMove:0),qty:i===0?(refill?150:50):100}});
 }
},
partial:function(){flowStart=Date.now()-1000;},
stale:function(){flowBooks.clear();}};global.OrderBook=OrderBook;`;
vm.runInNewContext(fs.readFileSync('js/order-book.js','utf8').replace('global.OrderBook = OrderBook;',injection),
 {window,document:{readyState:'loading',addEventListener(){}},Date:Clock});
const t=window.testFlow;
function bucket(buy,sell,count,value,estimated=0,unknownQty=0){
 return {buyQty:buy,sellQty:sell,buy:buy*100,sell:sell*100,qty:buy+sell+unknownQty,
 value,count,estimated,unknownQty};
}
const prior=bucket(100,100,10,20000);
t.configure(bucket(300,100,30,40000),prior,1,false);
let r=t.combinedFlow(now);assert.match(r.text,/매수세 강화.*상승/);assert.equal(r.strength,300);
t.configure(bucket(100,300,30,40000),prior,-1,false);
assert.match(t.combinedFlow(now).text,/매도세 강화.*하락/);
t.configure(bucket(300,100,5,40000),prior,1,false);
assert.match(t.combinedFlow(now).text,/매수 우위.*상승/);
assert.doesNotMatch(t.combinedFlow(now).text,/강화/);
t.configure(bucket(300,100,30,10000),prior,1,false);
assert.doesNotMatch(t.combinedFlow(now).text,/강화/);
t.configure(bucket(300,100,30,40000),prior,0,true);
assert.match(t.combinedFlow(now).text,/상단 흡수 관찰/);
t.configure(bucket(100,300,30,40000),prior,0,true);
assert.match(t.combinedFlow(now).text,/하단 지지 관찰/);
t.configure(bucket(300,100,30,40000),prior,-1,false);
assert.match(t.combinedFlow(now).text,/방향 혼재/);
t.configure(bucket(100,100,30,40000),prior,0,true);
assert.match(t.combinedFlow(now).text,/체결 균형/);
t.configure(bucket(300,0,30,40000),prior,1,false);
assert.equal(t.combinedFlow(now).strength,null);assert.match(t.combinedFlow(now).text,/상승/);
t.configure(bucket(300,100,30,40000,1),prior,1,false);
assert.match(t.combinedFlow(now).text,/판단 보류/);
t.configure(bucket(300,100,30,40000,0,10),prior,1,false);
assert.match(t.combinedFlow(now).text,/방향 미확인분 제외/);
t.partial();assert.match(t.combinedFlow(now).text,/연속 60초/);
t.stale();assert.match(t.combinedFlow(now).text,/연속 60초/);
t.resetFlow();assert.match(t.combinedFlow(now).text,/관측 대기/);
assert.match(t.bookOneLine({asks:[],bids:[]},{}),/양쪽 호가/);
console.log('PASS strength, speed, money, depth, price, mixed/absorption, partial and reset');
// 키움 0B(_AL 통합) 체결이 주 피드일 때도 같은 통합 호가와 결합해 흐름을 판정한다(2026-12-04 장중 회귀).
t.configure(bucket(300,100,30,40000),prior,1,false,'Kiwoom');
assert.match(t.combinedFlow(now).text,/매수세 강화.*상승/);
// _AL 등록 거절 뒤 접미사 없이(KRX 단독) 재등록된 체결은 통합 흐름으로 판정하지 않는다(2026-12-08).
t.configure(bucket(300,100,30,40000),prior,1,false,'Kiwoom','KRX');
assert.match(t.combinedFlow(now).text,/판단 보류.*KRX 단독/);
assert.doesNotMatch(t.combinedFlow(now).text,/매수세/);
console.log('PASS Kiwoom KRX-only registration is not read as consolidated flow');
