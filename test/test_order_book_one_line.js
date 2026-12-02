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
assert.ok(/매도 물량이 매수의 \d+\.\d배로 많지만 호가 역상으로는 상승 쪽 참고/.test(line), line);
assert.ok(line.includes('2,600원 매도벽과 2,560원 매수벽 사이'), line);
assert.ok(line.includes('매수 호가가 얇아 팔 때 크게 밀릴 수 있음'), line);
assert.ok(line.includes('최근 체결이 없어 체결 기반 판정은 보류'), line);

// 균형 호가: 역상·얇음 문구 없음.
const flatAsk = [101, 102, 103].map(p => ({ price: p * 1000, qty: 100000 }));
const flatBid = [100, 99, 98].map(p => ({ price: p * 1000, qty: 100000 }));
const flat = t.bookOneLine({ asks: flatAsk, bids: flatBid }, { price: 100500 });
assert.ok(flat.startsWith('매수·매도 물량은 비슷한 편'), flat);
assert.ok(!flat.includes('얇아'), flat);

// 한쪽 호가가 비면 요약하지 않는다(기존 전멸 배지가 담당).
assert.strictEqual(t.bookOneLine({ asks, bids: [] }, { price: 2585 }), '');
console.log('ok order-book one-line summary');
