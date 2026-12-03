'use strict';
require('./helpers/common_runtime');
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const window={addEventListener(){}};
vm.runInNewContext(fs.readFileSync('js/order-book.js','utf8').replace('global.OrderBook = OrderBook;',
 'global.otTest={state,overtimeObservationHtml};global.OrderBook=OrderBook;'),
 {window,document:{readyState:'loading',addEventListener(){}},Date});
const t=window.otTest,now=Date.parse('2026-12-04T02:00:00+09:00');
function result(ask,bid,at=now,checkedAt=new Date(now).toISOString(),when=now){
 t.state.overtime={ask,bid,at,checkedAt,source:'test'};
 return t.overtimeObservationHtml(when);
}
assert.match(result(100,300),/진매수 관점/);
assert.match(result(300,100),/허매수 관점/);
assert.match(result(0,300),/반대쪽 관측 잔량 0주/);
for(const pair of [[0,0],[100,100],[100,150],[null,300],[100,undefined],[-1,300]])assert.equal(result(...pair),'');
assert.equal(result(100,300,now-20000),'');
assert.equal(result(100,300,now,null),'');
assert.equal(result(100,300,now,new Date(now-20000).toISOString()),'');
const regular=Date.parse('2026-12-04T10:00:00+09:00');
assert.equal(result(100,300,regular,new Date(regular).toISOString(),regular),'');
console.log('PASS overtime direction, fresh source, regular session, missing and zero');
