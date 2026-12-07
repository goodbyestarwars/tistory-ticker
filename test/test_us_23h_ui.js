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
  ['2026-12-07T01:00:00-05:00',['QQQ','SPY']],
  ['2026-12-07T20:30:00-05:00',['QQQ','SPY']],
  ['2026-12-07T10:00:00-05:00',['NASDAQ_INDEX','SP500_INDEX']]]) {
  const state=context.usIndexSessionState(new Date(stamp));
  assert.deepEqual(Array.from(state.keys),keys);
}
assert.match(context.usIndexSessionState(new Date('2026-12-07T20:30:00-05:00')).statusLabel,/거래소 정기 점검/);
let now=Date.parse('2026-12-07T06:10:00Z');
context.Date=class extends Date{static now(){return now}};
context.MarketHours.us=()=>({phase:'night',label:'야간 거래',trading:true});
context.homeKstTime=value=>new Date(value).toISOString();
const statStart=src.indexOf('    function homeEquityStatus(item) {');
vm.runInContext(src.slice(statStart,src.indexOf('    function renderHomeEquityMonitor',statStart)),context);
const quote={price:100,source_at:'2026-12-07T06:09:30Z',source_status:'night',equity_monitor:{currentSession:true}};
assert.match(context.homeEquityStatus(quote),/야간 거래 · 체결/);
assert.match(context.homeEquityStatus({...quote,source_at:'2026-12-07T05:00:00Z'}),/체결 지연/);
assert.match(context.homeEquityStatus({...quote,equity_monitor:{currentSession:false}}),/이전 세션/);
assert.match(context.homeEquityStatus({price:null}),/미수신/);
context.MarketHours.us=()=>({phase:'maintenance',label:'거래소 정기 점검 · 11:00 재개'});
assert.match(context.homeEquityStatus(quote),/^거래소 정기 점검/);
// Check rendering of matched/missing pairs through actual production renderer.
const fields={'[data-equity-monitor-status]':{},'[data-equity-monitor-quotes]':{},'[data-equity-monitor-comparison]':{}};
const panel={parentNode:null,querySelector(s){return fields[s]}};
const board={appendChild(p){p.parentNode=this}};
context.dashboardSection={querySelector(s){return s==='[data-home-equity-monitor]'?panel:s==='#homeMarketBoard'?board:null}};
context.homeNum=x=>x==null?null:Number(x);context.homeFmt=x=>Number(x).toFixed(2);
context.escapeHomeHtml=x=>String(x).replaceAll('<','&lt;');
const renderStart=src.indexOf('    function renderHomeEquityMonitor(');
vm.runInContext(src.slice(renderStart,src.indexOf('    function renderHomeIndices',renderStart)),context);
context.renderHomeEquityMonitor({QQQ:{...quote,equity_monitor:{observationCount:3,comparisons:[{symbol:'KOSPI',gapPp:1,pairCount:3,firstAt:now/1000-120,lastAt:now/1000},{symbol:'KOSDAQ',gapPp:null,pairCount:0}]}}});
assert.equal(panel.parentNode,board,'monitor stays inside the shared mobile market panel');
assert.match(fields['[data-equity-monitor-comparison]'].textContent,/KOSPI−QQQ 공통 관측 시작 대비 차이 \+1.00%p/);
assert.match(fields['[data-equity-monitor-comparison]'].textContent,/KOSDAQ: 동시 관측 2개 이상 필요/);
assert.ok(!fields['[data-equity-monitor-quotes]'].innerHTML.includes('NaN'));
console.log('PASS 23/5 ETF selection, maintenance, stale/missing quotes, matched comparisons and shared mobile panel');

const renderLoopStart=src.indexOf('      session.keys.forEach(function (key, index) {', src.indexOf('    function renderHomeIndices'));
const renderLoopEnd=src.indexOf('\n      });',renderLoopStart)+'\n      });'.length;
const cells={price:{},change:{},status:{},chart:{}};
context.session={keys:['QQQ']};context.bySymbol={QQQ:{price:null,change:null,change_rate:null}};
context.homeIndexCard=()=>({querySelector:selector=>cells[selector.match(/"([^"\]]+)"/)[1]]});
context.homeTone=x=>x==null?'neutral':'other';context.renderHomeIndexChart=()=>{};
vm.runInContext(src.slice(renderLoopStart,renderLoopEnd),context);
assert.equal(cells.price.textContent,'-');assert.equal(cells.change.textContent,'-');
console.log('PASS missing ETF quotes never become zero prices or zero returns');
