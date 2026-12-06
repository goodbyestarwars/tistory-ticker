require('./helpers/common_runtime');
const assert = require('node:assert/strict');
const fs = require('node:fs'), vm = require('node:vm');
let now = Date.parse('2026-12-04T10:00:00+09:00');
class Clock extends Date { static now() { return now; } }
const window = { addEventListener() {} };
const source = fs.readFileSync('js/order-book.js', 'utf8').replace('global.OrderBook = OrderBook;',
  'global.testFeed = {state, applyRealtimeQuote, combinedFlow, flowWindow}; global.OrderBook = OrderBook;');
vm.runInNewContext(source, {window, Date: Clock, document: {readyState:'loading', addEventListener() {}}, setTimeout: () => 1});
const t = window.testFeed, container = {querySelector: () => null};
t.state.code = '005930';
function quote(provider, qty) {
  const time = new Date(now + 32400000).toISOString().slice(11, 19).replace(/:/g, '');
  t.applyRealtimeQuote(container, {code:'005930', price:70000, source:provider + ' WebSocket',
    trade:{date:'20261204', time, price:70000, qty, direction:'buy', directionSource:'provider', market:provider === 'KIS' ? 'H0UNCNT0' : '1'}});
}
quote('Kiwoom', 100);
now += 5000; quote('KIS', 999);
assert.equal(t.state.liveTradeProvider, 'Kiwoom');
assert.equal(t.state.liveTrades.length, 1, '동시 피드는 중복 집계하지 않는다');
now += 6000; quote('KIS', 20);
assert.equal(t.state.liveTradeProvider, 'KIS', '키움 중계 종료 뒤 KIS로 복구');
assert.equal(t.state.liveTrades.length, 1, '공급자 전환 때 과거 체결을 분리');
assert.equal(t.flowWindow(60, now).qty, 20);
assert.match(t.combinedFlow(now).text, /통합 호가 미수신/);
t.state.lastBookMeta = {ws:true, at:now};
assert.match(t.combinedFlow(now).text, /60초/);
t.state.lastBookMeta.at = now - 60000;
assert.match(t.combinedFlow(now).text, /호가 수신 공백/);
window.MarketHours = {krCash: () => ({phase:'closed', nxtOpen:false, label:'휴장'})};
assert.match(t.combinedFlow(now).text, /휴장/);
console.log('PASS provider handover, no duplicate flow, missing/stale book, closed session');

// 최초 결과가 비어도 이유를 그리고, 같은 인스턴스가 새 박스를 그릴 수 있어야 한다.
const labels = [], frames = [];
const ctx = {setTransform(){}, clearRect(){}, fillRect(){}, beginPath(){}, moveTo(){}, lineTo(){},
  quadraticCurveTo(){}, closePath(){}, fill(){}, stroke(){}, setLineDash(){},
  measureText: text => ({width:text.length * 6}), fillText: text => labels.push(text)};
const doc = {body:{contains:()=>true}, documentElement:{classList:{contains:()=>false}},
  getElementById:()=>true, createElement:()=>({setAttribute(){}, getContext:()=>ctx, remove(){}})};
const w = {document:doc, devicePixelRatio:1, getComputedStyle:()=>({position:'relative'}),
  requestAnimationFrame: fn => (frames.push(fn), frames.length), cancelAnimationFrame(){},
  setTimeout:()=>1, clearTimeout(){}, addEventListener(){}, removeEventListener(){}};
vm.runInNewContext(fs.readFileSync('js/chart-sr.js','utf8'), {window:w, document:doc});
const chart = {priceScale:()=>({width:()=>60}), timeScale:()=>({subscribeVisibleLogicalRangeChange(){}, unsubscribeVisibleLogicalRangeChange(){}})};
const host = {clientWidth:390, clientHeight:400, insertBefore(){}, firstElementChild:null};
const off = w.NineChartSR.install(host, chart, {priceToCoordinate:p=>400-p},
  {support:[], resistance:[], buyZoneReason:'조정 바닥 없음'}, String);
frames.shift()();
assert.match(labels.join(''), /매수 관찰 박스 없음.*조정 바닥 없음/);
assert.equal(typeof off.update, 'function');
off.update({support:[], resistance:[], buyZone:{floor:100, ceiling:150, stop:90, status:'inside', visits:2, confirmed:true}});
frames.shift()();
assert(labels.some(text=>text.includes('매수 박스 상단')));
off();
console.log('PASS empty buy zone reason and live recovery on same canvas');
