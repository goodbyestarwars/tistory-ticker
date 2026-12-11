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
// 2026-12-11 "선물 --> 현물 안바뀌네": [현물] 선택은 정규장=공식 지수, 정규장 밖=현물 ETF(QQQ·SPY).
// [선물] 선택은 시간과 무관하게 CME 지수선물. 두 선택이 같은 카드를 그리면 안 된다.
context.localStorage={v:null,getItem(){return this.v},setItem(k,v){this.v=v}};
context.MarketHours.us=()=>({open:false,phase:'night',label:'야간 거래'});
assert.deepEqual(Array.from(context.usIndexSessionState(new Date('2026-12-07T20:30:00-05:00')).keys),['QQQ','SPY']);
context.MarketHours.us=()=>({open:true,phase:'regular',label:'정규장'});
assert.deepEqual(Array.from(context.usIndexSessionState(new Date('2026-12-07T10:00:00-05:00')).keys),['NASDAQ_INDEX','SP500_INDEX']);
context.localStorage.v='futures';
assert.deepEqual(Array.from(context.usIndexSessionState(new Date('2026-12-07T10:00:00-05:00')).keys),['NASDAQ100','SP500']);
context.localStorage.v=null;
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
