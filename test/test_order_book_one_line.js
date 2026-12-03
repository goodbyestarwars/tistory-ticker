// 호가 한 줄 요약(2026-12-02): 배지와 같은 판정으로 결론 한 줄을 만든다.
// Run: node test/test_order_book_one_line.js
'use strict';
require('./helpers/common_runtime');
const assert = require('assert');
const fs = require('fs');
const vm = require('vm');

const source = fs.readFileSync('js/order-book.js', 'utf8').replace(
  'global.OrderBook = OrderBook;',
  'global.__obTest = { state, bookOneLine, configureFlow: function(bucket,move) { flow.clear();flow.set(Date.now()-1000,bucket);flowKey=[String(state.code),kstDay(Date.now()),"KIS","H0UNCNT0"].join("/");topChange={at:Date.now(),midMove:move};state.lastBookMeta={ws:true};} }; global.OrderBook = OrderBook;'
);
const window = { addEventListener() {} };
vm.runInNewContext(source, {
  window, document: { readyState: 'loading', addEventListener() {} },
  setTimeout, clearTimeout, setInterval, clearInterval, Date, Number, Promise
});
const t = window.__obTest;

// 스크린샷과 비슷한 장외 호가: 매도 잔량 많음, 2,600 매도벽·2,560 매수벽, 매수 쪽 얇음.
const asks = [2585, 2590, 2595, 2600, 2605, 2610, 2615, 2620, 2625, 2630].map(p => ({ price: p, qty: p === 2600 ? 22908 : 3000 }));
const bids = [2580, 2575, 2570, 2565, 2560, 2555, 2550, 2545, 2540, 2535].map(p => ({ price: p, qty: p === 2560 ? 7913 : 400 }));
t.state.liveTrades = [];
const line = t.bookOneLine({ asks, bids }, { price: 2585 });
assert.ok(line.includes('매도 잔량 우위'), line);
assert.ok(line.includes('반대쪽의'), line);
assert.ok(line.includes('체결 흐름 미확인'), line);
assert.ok(!/상승 쪽|하락 쪽|허수/.test(line), line);
assert.ok(t.bookOneLine({asks,bids:[]},{}).includes('양쪽 호가'));

t.state.code='083650';
t.configureFlow({buyQty:200,sellQty:100,unknownQty:0,estimated:0},1);
assert.match(t.bookOneLine({asks,bids},{}),/상승 흐름.*200%/);
t.configureFlow({buyQty:50,sellQty:100,unknownQty:0,estimated:0},-1);
assert.match(t.bookOneLine({asks,bids},{}),/하락 흐름.*50%/);
t.configureFlow({buyQty:200,sellQty:100,unknownQty:0,estimated:0},-1);
assert.match(t.bookOneLine({asks,bids},{}),/방향 혼재/);
t.configureFlow({buyQty:200,sellQty:0,unknownQty:20,estimated:0},1);
assert.match(t.bookOneLine({asks,bids},{}),/매도주도 수신 0주.*방향 미확인분 제외/);
t.configureFlow({buyQty:200,sellQty:100,unknownQty:0,estimated:2},1);
assert.match(t.bookOneLine({asks,bids},{}),/체결 흐름 미확인/);
