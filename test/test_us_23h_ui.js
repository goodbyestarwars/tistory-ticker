'use strict';
const assert = require('node:assert/strict'), fs = require('node:fs'), vm = require('node:vm');
const shell = fs.readFileSync('js/skin-shell.js','utf8');
const start = shell.indexOf('(function (global) {', shell.indexOf('기준 시간표(한국거래소'));
const end = shell.indexOf('})(window);', start) + '})(window);'.length;
const context = {Date,Intl}; context.window=context;vm.createContext(context);vm.runInContext(shell.slice(start,end),context);
const src=fs.readFileSync('js/skin-main.js','utf8');
const stateStart=src.indexOf('    function usRegularSessionState(now) {');
const stateEnd=src.indexOf('    // 2026-09-05: 코스피 야간선물', stateStart);
vm.runInContext(src.slice(stateStart,stateEnd),context);
for (const [stamp,keys] of [
  // 2026-12-09: 상단 ETF 카드 제거 → 정규장 밖에는 CME 지수선물(ETF는 주요 ETF 표 '지금' 열)
  // (이 테스트 문맥에는 nyClockParts가 없어 선물 판정이 false → 현물 지수로 떨어진다. 핵심은 QQQ·SPY가 아니라는 것)
  ['2026-12-07T01:00:00-05:00',['NASDAQ_INDEX','SP500_INDEX']],
  ['2026-12-07T20:30:00-05:00',['NASDAQ_INDEX','SP500_INDEX']],
  ['2026-12-07T10:00:00-05:00',['NASDAQ_INDEX','SP500_INDEX']]]) {
  const state=context.usIndexSessionState(new Date(stamp));
  assert.deepEqual(Array.from(state.keys),keys);
}
let now=Date.parse('2026-12-07T06:10:00Z');
context.Date=class extends Date{static now(){return now}};
context.MarketHours.us=()=>({phase:'night',label:'야간 거래',trading:true});
context.homeKstTime=value=>new Date(value).toISOString();
const statStart=src.indexOf('    function homeEquityStatus(item) {');
vm.runInContext(src.slice(statStart,src.indexOf('    function renderHomeIndices',statStart)),context);
const quote={price:100,source_at:'2026-12-07T06:09:30Z',source_status:'night',equity_monitor:{currentSession:true}};
assert.match(context.homeEquityStatus(quote),/야간 거래 · 체결/);
assert.match(context.homeEquityStatus({...quote,source_at:'2026-12-07T05:00:00Z'}),/체결 지연/);
assert.match(context.homeEquityStatus({...quote,equity_monitor:{currentSession:false}}),/이전 세션/);
assert.match(context.homeEquityStatus({price:null}),/미수신/);
context.MarketHours.us=()=>({phase:'maintenance',label:'거래소 정기 점검 · 11:00 재개'});
assert.match(context.homeEquityStatus(quote),/^거래소 정기 점검/);
// 2026-12-08 사용자 지시로 홈 '미국 야간 현물 · 한국장 비교' 카드 제거. 서버 equity_monitor 자료는 다른 화면이 계속 사용.
assert.ok(!src.includes('data-home-equity-monitor'),'equity monitor card removed from home');
assert.ok(!src.includes('function renderHomeEquityMonitor'),'equity monitor renderer removed');
console.log('PASS 23/5 ETF selection, maintenance, stale/missing quotes and removed comparison card');

context.homeNum=x=>x==null?null:Number(x);context.homeFmt=x=>Number(x).toFixed(2);
const renderLoopStart=src.indexOf('      session.keys.forEach(function (key, index) {', src.indexOf('    function renderHomeIndices'));
const renderLoopEnd=src.indexOf('\n      });',renderLoopStart)+'\n      });'.length;
const cells={price:{},change:{},status:{},chart:{}};
context.session={keys:['QQQ']};context.bySymbol={QQQ:{price:null,change:null,change_rate:null}};
context.homeIndexCard=()=>({querySelector:selector=>cells[selector.match(/"([^"\]]+)"/)[1]]});
context.homeTone=x=>x==null?'neutral':'other';context.renderHomeIndexChart=()=>{};
vm.runInContext(src.slice(renderLoopStart,renderLoopEnd),context);
assert.equal(cells.price.textContent,'-');assert.equal(cells.change.textContent,'-');
console.log('PASS missing ETF quotes never become zero prices or zero returns');
