'use strict';
const assert = require('assert');
global.window = undefined;
require('../js/candle-flow.js');
const api = globalThis.NineCandleFlow;
function bars(f, n) { return Array.from({ length: n }, (_, i) => { const c = f(i); return { date: '2026-01-' + i, open: c, high: c, low: c, close: c, volume: 1 }; }); }
assert.strictEqual(api.trendOf(bars(i => 100 + i, 80)).kind, 'up');
assert.strictEqual(api.trendOf(bars(i => 200 - i, 80)).kind, 'down');
assert.strictEqual(api.trendOf(bars(() => 100, 80)).kind, 'flat');
// 오래 오르다 최근 눌림: 20일선 아래, 20일선이 60일선 위
const pull = bars(i => i < 70 ? 100 + i : 170 - (i - 69) * 1.5, 80);
assert.strictEqual(api.trendOf(pull).kind, 'pullback');
const reb = bars(i => i < 70 ? 200 - i : 130 + (i - 69) * 1.5, 80);
assert.strictEqual(api.trendOf(reb).kind, 'rebound');
assert.strictEqual(api.trendOf(bars(i => i, 10)).ok, false);
assert.strictEqual(api.trendOf(bars(i => 100 + i, 80), 50).kind !== undefined, true);
console.log('PASS trendOf: up/down/flat/pullback/rebound/short');
