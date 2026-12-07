'use strict';
require('./helpers/common_runtime');
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
let now=Date.parse('2026-12-07T15:35:00+09:00');
let hours={phase:'nxt',label:'대체거래소 거래',nxtOpen:true};
class Clock extends Date {static now(){return now;}}
const window={addEventListener(){},MarketHours:{krCash(){return hours}}};
const source=fs.readFileSync('js/order-book.js','utf8').replace('global.OrderBook = OrderBook;',
  'global.labels={state,combinedFlow,buildTradesHtml,recordLiveTrade,tradeSessionState}; global.OrderBook = OrderBook;');
vm.runInNewContext(source,{window,document:{readyState:'loading',addEventListener(){}},Date:Clock,setTimeout,clearTimeout,setInterval,clearInterval});
const t=window.labels;t.state.code='083650';
t.state.tradeFeedStatus='실시간 체결 대기 중';
t.state.trades=[{time:'153006',price:37400,qty:2370},{time:'151956',price:37500,qty:4}];
let html=t.buildTradesHtml();
assert.match(html,/정규장 종료 · 마지막 수신 기록/);
assert.match(html,/— 방향 미제공/);
assert.doesNotMatch(html,/판정불가|ob-trade-price ob-up|ob-trade-price ob-down/);
assert.match(html,/매수·매도 방향 정보 미제공/);
assert.equal(t.combinedFlow(now).text,'정규장 종료 · 시간외 개별 체결 미수신');
// Old regular-session live prints remain original evidence, without claiming a live after-hours feed.
t.state.liveTradeProvider='Kiwoom';
t.recordLiveTrade({time:'152959',date:'20261207',price:37400,qty:10,direction:'buy',directionSource:'provider'});
t.state.sessionPrices=null; // This fixture mocks one phase for every timestamp; isolate historical-list labels.
html=t.buildTradesHtml();assert.match(html,/▲ 매수주도/);assert.equal(t.state.liveTrades[0].direction,'buy');assert.match(html,/정규장 종료 · 마지막 수신 기록/);
assert.match(t.combinedFlow(now).text,/시간외 개별 체결 미수신/);
// A dated current-session print can restore monitoring; low turnover is not a connection failure.
now=Date.parse('2026-12-07T16:01:00+09:00');hours={phase:'after',label:'애프터마켓',nxtOpen:true};
t.recordLiveTrade({time:'160059',date:'20261207',price:37410,qty:1,direction:'sell',directionSource:'provider'});
assert.equal(t.tradeSessionState(now).fresh,true);
assert.match(t.buildTradesHtml(),/키움 0B 실시간/);
assert.doesNotMatch(t.buildTradesHtml(),/정규장 종료 · 마지막 수신 기록/);
now+=61000;assert.equal(t.tradeSessionState(now).fresh,false);
assert.match(t.combinedFlow(now).text,/시간외 개별 체결 미수신/);
// Closed and holidays do not promise to wait for new prints.
hours={phase:'closed',label:'장 마감',nxtOpen:false};
assert.match(t.combinedFlow(now).text,/장 마감 · 체결 흐름 관측 종료/);
t.state.liveTrades=[];t.state.trades=[];html=t.buildTradesHtml();
assert.match(html,/장 마감 · 표시할 체결 없음/);
assert.doesNotMatch(html,/ob-trade-empty">체결 수신 대기 중/);
hours={phase:'closed',label:'휴장',nxtOpen:false};assert.match(t.combinedFlow(now).text,/휴장/);
// Auction/fixed-price periods are not modeled as continuous buy/sell flow.
hours={phase:'regular',label:'마감 동시호가',closeAuction:true,nxtOpen:true};
assert.match(t.combinedFlow(now).text,/마감 동시호가 시간대 · 거래소별 체결 방식 구분 필요/);
hours={phase:'afterClose',label:'시간외 종가',nxtOpen:true};
assert.match(t.combinedFlow(now).text,/시간외 종가 시간대 · 거래소별 체결 방식 구분 필요/);
// During normal trading the REST qualification remains visible, not a market-closure label.
hours={phase:'regular',label:'정규장',nxtOpen:true};
t.state.trades=[{time:'150000',price:37400,qty:1}];
html=t.buildTradesHtml();assert.match(html,/REST 2초 표본 · 방향 미제공 · 전체 체결 아님/);
assert.doesNotMatch(html,/정규장 종료 · 마지막 수신 기록/);
console.log('PASS regular/after-hours/closed/holiday/auction labels, stale and fresh dated prints, REST source limits and original trade direction');
