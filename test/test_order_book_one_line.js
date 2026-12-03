// 호가 한 줄 요약(2026-12-02): 배지와 같은 판정으로 결론 한 줄을 만든다.
// Run: node test/test_order_book_one_line.js
'use strict';
require('./helpers/common_runtime');
const assert = require('assert');
const fs = require('fs');
const vm = require('vm');

const source = fs.readFileSync('js/order-book.js', 'utf8').replace(
  'global.OrderBook = OrderBook;',
  'global.__obTest = { state, bookOneLine }; global.OrderBook = OrderBook;'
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
assert.ok(line.includes('주식 수는 매도 쪽이 많습니다'), line);
assert.ok(line.includes('표시 범위를 넘어'), line);
assert.ok(line.includes('최근 1분 개별 체결은 미확인'), line);
assert.ok(!/상승 쪽|하락 쪽|허수/.test(line), line);
assert.ok(t.bookOneLine({asks,bids:[]},{}).includes('양쪽 호가'));
