'use strict';
require('./helpers/common_runtime');
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
let now=Date.parse('2026-12-07T16:55:15+09:00');
class Clock extends Date {static now(){return now;}}
const window={addEventListener(){},MarketHours:{krCash(date){
  const minute=new Date(+date+32400000).getUTCHours()*60+new Date(+date+32400000).getUTCMinutes();
  return {phase:minute<930?'regular':minute<960?'afterClose':minute<1200?'after':'closed',label:'시간외',nxtOpen:minute<1200};
}}};
const source=fs.readFileSync('js/order-book.js','utf8').replace('global.OrderBook = OrderBook;',
  'global.test={state,recordTrade,recordLiveTrade,bookOneLine,sessionPriceFlow,tradeSessionState,regularReferenceFromChart,buildTradesHtml}; global.OrderBook = OrderBook;');
vm.runInNewContext(source,{window,document:{readyState:'loading',addEventListener(){}},Date:Clock,setTimeout,clearTimeout,setInterval,clearInterval});
const t=window.test;t.state.code='083650';t.state.tradeFeedStatus='실시간 연결 중단';
t.recordTrade({trade:{time:'165512',price:37800,qty:2,up:true}});
assert.match(t.bookOneLine({}),/시간외 첫 가격 관측.*37,800원.*REST 가격 관측/);
assert.doesNotMatch(t.bookOneLine({}),/체결 흐름 미확인|실시간 체결 대기|매수주도/);
assert.match(t.buildTradesHtml(),/REST 체결 수신 · 매수·매도 방향 미제공/);
assert.equal(t.tradeSessionState(now).fresh,true);
now+=60000;t.recordTrade({trade:{time:'165612',price:37650,qty:1}});
assert.match(t.bookOneLine({}),/수신 구간 하락 -0.40%/);
assert.match(t.bookOneLine({}),/관측 16:55:12~16:56:12/);
const body={code:'083650',marketScope:'KRX',daily:[{date:'2026-12-07',close:37400}]};
t.state.regularReference=t.regularReferenceFromChart(body,'083650',now);
assert.match(t.bookOneLine({}),/KRX 일봉 종가 37,400원 대비 상승 \+0.67%/);
for(const bad of [{...body,marketScope:'UN'},{...body,code:'005930'},{...body,degraded:true},{...body,daily:[{date:'2026-12-04',close:37400}]},{...body,daily:[{date:'2026-12-07',close:null}]}])
  assert.equal(t.regularReferenceFromChart(bad,'083650',now),null);
// Kiwoom omits date: an actually recent same-session print still restores monitoring.
t.recordLiveTrade({time:'165614',price:37700,qty:2,direction:'buy',directionSource:'provider'});
assert.equal(t.state.liveTrades[0].date,null);
assert.equal(t.tradeSessionState(now).liveFresh,true);
now+=61000;assert.match(t.sessionPriceFlow(now),/마지막 관측값/);
// A fresh REST sample replaces a stale WS list, without mixing rows or inventing sides.
t.recordTrade({trade:{time:'165715',price:37800,qty:3}});
assert.match(t.buildTradesHtml(),/REST 체결 수신/);assert.doesNotMatch(t.buildTradesHtml(),/▲ 매수주도/);
// Day and session rollover cannot reuse yesterday's inferred date or regular-session samples.
now+=86400000;assert.equal(t.tradeSessionState(now).fresh,false);assert.equal(t.sessionPriceFlow(now),'');
now=Date.parse('2026-12-08T15:30:01+09:00');
t.recordTrade({trade:{time:'152959',price:37400,qty:10}});assert.equal(t.sessionPriceFlow(now),'');
t.recordTrade({trade:{time:'153001',price:37500,qty:10}});assert.match(t.sessionPriceFlow(now),/첫 가격 관측/);
now=Date.parse('2026-12-08T17:00:00+09:00');t.state.sessionPrices=null;
t.recordTrade({trade:{time:'164000',price:37500,qty:1}});assert.match(t.sessionPriceFlow(now),/마지막 관측값/);
console.log('PASS actual REST price flow, signed-side separation, undated Kiwoom, source fallback, reference validation, low turnover and session/day rollover');
