// 실시간 종목판: 몰려온 체결은 종목별 최신값만 한 번에 그린다(한 건마다 그리면 홈 전체가 멈춘다).
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const source = fs.readFileSync(path.join(__dirname, '../js/home-realtime-table.js'), 'utf8');
const start = source.indexOf('  var QUOTE_FLUSH_MS');
const end = source.indexOf('  function setRealtimeStatus(', start);
assert.ok(start > 0 && end > start);
const timers = [], calls = [];
let ranks = 0;
const context = {
  state: { realtimeGeneration: 0 }, number: v => v == null || v === '' || !Number.isFinite(Number(v)) ? null : Number(v),
  setTimeout: fn => timers.push(fn), clearTimeout: id => { timers[id - 1] = null; },
  updateRow: (code, quote) => { calls.push([code, { ...quote }]); if (code === 'bad') throw new Error('row'); },
  scheduleRankRefresh: () => { ranks += 1; }
};
vm.createContext(context);
vm.runInContext(source.slice(start, end), context);
for (let i = 1; i <= 100; i += 1) context.queueQuote({ code: '005930', price: i, changeRate: i / 100 });
context.queueQuote({ code: '005930', price: null, changeRate: 2 });
context.queueQuote({ code: 'bad', price: 1 });
context.queueQuote({ code: '000660', price: 7 });
assert.equal(timers.length, 1, 'one flush for a burst');
assert.equal(calls.length, 0);
timers[0]();
assert.deepEqual(calls, [['005930', { price: 100, changeRate: 2 }], ['bad', { price: 1 }], ['000660', { price: 7 }]]);
assert.equal(ranks, 1);
context.queueQuote({ code: '005930', price: 101 });
assert.equal(timers.length, 2, 'schedules again after a flush');
context.stopRealtime();
assert.equal(timers[1], null, 'stopping drops the pending flush');
assert.ok(!/getComputedStyle/.test(source), 'no forced layout per quote');
console.log('home realtime batch tests passed');
