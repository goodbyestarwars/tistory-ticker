'use strict';
// 합친 보기(init opts.merged): 같은 값이 한 번만 나오고, 옵션이 없는 화면은 기존 구성 그대로인지 확인한다.
require('./helpers/common_runtime');
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const window={NineChartCore:require('../js/chart-core'),NineUI:global.window&&global.window.NineUI||global.NineUI,addEventListener(){}};
vm.runInNewContext(fs.readFileSync('js/order-book.js','utf8').replace('global.OrderBook = OrderBook;','global.check={state,buildShell,renderMerged,candleObservationHtml,rowHtml,rememberDepth};global.OrderBook = OrderBook;'),{window,document:{readyState:'loading',addEventListener(){}},Date});
const c=window.check,plain=c.buildShell({hideSearch:true}),merged=c.buildShell({hideSearch:true,merged:true});
for(const id of ['obOneLine','obDepth','obBookProvenance','obBreakoutNote','obToast','obBoard','obMilestones'])
  for(const html of [plain,merged])assert.equal(html.split('id="'+id+'"').length,2,id);
assert.match(plain,/obResistBar[\s\S]*obSupportBar[\s\S]*obStrengthBar[\s\S]*obHudNote/);
assert.doesNotMatch(plain,/obMerged/);
assert.doesNotMatch(merged,/obResistBar|obHudNote|obStrengthBar/);
const daily=Array.from({length:30},(_,i)=>({date:new Date(Date.UTC(2026,10,i+1)).toISOString().slice(0,10),open:100,high:110,low:90,close:105,volume:100}));daily[29].volume=400;
const el={innerHTML:''},container={querySelector:s=>s==='#obMerged'?el:null},book={asks:[{price:31050,qty:941},{price:31000,qty:813}],bids:[{price:30400,qty:2062},{price:30350,qty:1200}]};
c.renderMerged(container,book,null);assert.equal(el.innerHTML,'','옵션이 없으면 그리지 않는다');
c.state.merged=true;c.state.summary={date:'2026-11-30',daily,open:100,high:110,low:90,volume:400,previousVolume:100};c.state.lastRealStrength={value:63.4};
c.renderMerged(container,book,null);
assert.match(el.innerHTML,/11\/30 시세/);assert.match(el.innerHTML,/400주/);assert.match(el.innerHTML,/20일 평균의 4배 · 전일보다 \+300\.0%/);
assert.match(el.innerHTML,/매도 31,050원 <b>941주/);assert.match(el.innerHTML,/매수 30,400원 <b>2,062주/);
assert.equal(el.innerHTML.split('<b>63.4%</b>').length,2);assert.match(el.innerHTML,/매도 강세/);
c.state.lastRealStrength=null;c.state.summary=null;c.renderMerged(container,null,null);
assert.doesNotMatch(el.innerHTML,/체결강도|큰 잔량|NaN|undefined|>0주/,'미수신 값을 0으로 만들지 않는다');
c.rememberDepth([{price:10,qty:5}],[]);
assert.match(c.rowHtml({price:10,qty:5},5,'ask',1),/ob-delta"><\/span>/);
c.state.merged=false;assert.match(c.rowHtml({price:10,qty:5},5,'ask',1),/ob-delta">0<\/span>/);
console.log('PASS merged order book shows each value once and keeps the default layout');
