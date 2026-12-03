'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const src=fs.readFileSync('js/order-book.js','utf8').replace('global.OrderBook = OrderBook;',
  'global.study={depth,observed,flowWindow,recordLiveTrade,resetFlow,state,renderDepthBox};global.OrderBook=OrderBook;');
const now=Date.parse('2026-12-03T10:01:00+09:00');
class Clock extends Date { static now(){ return now; } }
const window={addEventListener(){}};
vm.runInNewContext(src,{window,document:{readyState:'loading',addEventListener(){}},Date:Clock});
const t=window.study;
const asks=[1452,438,322,543,3452,3205,7278,6888,5108,8468].map((qty,i)=>({price:2550+i*5,qty}));
const totals=t.depth(asks);
assert.equal(totals.qty,37154);
assert.equal(totals.value,95950220);
const band=t.depth(asks.filter(r=>r.price<=2547*1.01));
assert.equal(band.qty,6207);
assert.equal(band.value,15910445);
const r=window.OrderBook.sweepOrderAmount(asks,true);
assert.equal(r.first,3702600);
assert.equal(r.moved,7);
assert.equal(r.last,2585);
assert.equal(r.qty,19420);
assert.equal(r.left,2390);
assert.equal(((r.last/2547-1)*100).toFixed(2),'1.49');
function trade(time,market='H0UNCNT0'){
  t.recordLiveTrade({price:1000,qty:1,date:'20261203',time,market,direction:'buy',directionSource:'provider'});
}
for(let i=0;i<34;i++) trade('100055');
trade('100000');
assert.equal(t.state.liveTrades.length,20);
assert.equal(t.flowWindow(60,now).count,34);
assert.equal(t.flowWindow(300,now).value,35000);
trade('100101');
assert.equal(t.flowWindow(10,now).count,34);
trade('100059','H0STCNT0');
assert.equal(t.flowWindow(60,now).count,1);
t.resetFlow();
assert.equal(t.flowWindow(300,now),null);
const sections=[];
const box={querySelector(){return true;},querySelectorAll(){return Array.from({length:5},(_,i)=>sections[i]={firstElementChild:{},lastElementChild:{}});}};
t.renderDepthBox({querySelector(){return box;}},{asks:asks.slice(0,2),bids:[]},{price:2547});
assert.match(sections[1].lastElementChild.innerHTML,/부분 관측/);
assert.match(sections[1].lastElementChild.innerHTML,/매수 미수신/);
assert.match(sections[2].lastElementChild.innerHTML,/미산출/);
console.log('PASS real snapshot, integer fills, time windows, market change, partial depth and missing side');
