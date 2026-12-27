/* 측정 여러 개(2026-12-03): 측정을 이어 그리면 쌓이고, 마우스 모드의 오른쪽 클릭은 그 측정만, 전체 지우기는 모두 지운다. 저장하지 않는다. */
'use strict';
const assert = require('assert');
const storage = {};
globalThis.window = globalThis;
globalThis.devicePixelRatio = 1;
globalThis.localStorage = { getItem: (k) => storage[k] || null, setItem: (k, v) => { storage[k] = v; } };
globalThis.requestAnimationFrame = (cb) => { cb(); return 1; };
globalThis.NineUI = { number: (v) => Math.round(v).toLocaleString('en-US') };
const D = require('../js/chart-drawing.js');

function el() {
  const listeners = {};
  return {
    style: {}, listeners, isConnected: true, clientWidth: 600, clientHeight: 400, width: 0, height: 0,
    addEventListener(k, cb, cap) { (listeners[k + (cap ? '!' : '')] = listeners[k + (cap ? '!' : '')] || []).push(cb); },
    removeEventListener() {}, appendChild(c) { this.child = c; }, setAttribute() {},
    getBoundingClientRect() { return { left: 0, top: 0, width: 600, height: 400 }; },
    setPointerCapture() {}, hasPointerCapture() { return false }, releasePointerCapture() {},
    getContext() { return ctx; }, remove() {}
  };
}
const texts = [];
const ctx = new Proxy({}, { get: (t, k) => k === 'measureText' ? (s) => ({ width: s.length * 7 }) : k === 'fillText' ? (s) => texts.push(s) : (k in t ? t[k] : () => {}), set: (t, k, v) => { t[k] = v; return true; } });
const overlayHolder = el();
globalThis.document = { createElement: () => overlayHolder, activeElement: null, body: { appendChild() {} } };
const container = el();
const core = { createScope: () => ({ on: (e, k, f, c) => e.addEventListener(k, f, c), add() {}, resize() {}, dispose() {} }) };
const chart = { timeScale: () => ({ width: () => 600, coordinateToTime: (x) => Math.round(x), timeToCoordinate: (t) => t, subscribeVisibleLogicalRangeChange() {} }) };
const series = { coordinateToPrice: (y) => 1000 - y, priceToCoordinate: (p) => 1000 - p };
const store = { key: (c, tf) => 'test:' + c + ':' + tf, kinds: ['lines'] };
const ctl = D.attach({ core, container, chart, series, bars: [], key: 'T', timeframe: 'day', point: 'timePrice', store, tools: ['line', 'measure'] });
const ov = container.child;
function fire(target, type, x, y, extra) {
  const ev = Object.assign({ clientX: x, clientY: y, pointerId: 1, button: 0, pointerType: 'mouse', preventDefault() {}, stopPropagation() {} }, extra || {});
  (target.listeners[type + '!'] || []).forEach((f) => f(ev));
  (target.listeners[type] || []).forEach((f) => f(ev));
}
function measure(a, b) { fire(ov, 'pointerdown', a[0], a[1]); fire(ov, 'mousemove', b[0], b[1]); fire(ov, 'pointerup', b[0], b[1]); }

ctl.setMode('measure');
measure([100, 300], [200, 200]);   // 700 -> 800
measure([300, 200], [350, 250]);   // 800 -> 750
measure([400, 100], [402, 101]);   // 너무 짧음: 만들지 않는다
assert.strictEqual(ctl.shapes.measures.length, 2, '두 측정이 함께 남아야 한다');
texts.length = 0; ctl.redraw();
assert.ok(texts.some((t) => t.startsWith('#1')) && texts.some((t) => t.startsWith('#2')), '2개 이상이면 번호를 붙인다');
assert.ok(!Object.values(storage).some((v) => v.includes('measure')), '측정은 저장하지 않는다');
// 측정 중 오른쪽 클릭은 지우지 않고 마우스 모드로만 돌아간다(2026-12-27)
fire(container, 'contextmenu', 350, 230);
assert.strictEqual(ctl.mode(), null);
assert.strictEqual(ctl.shapes.measures.length, 2);
// 마우스 모드에서 두 번째 측정 세로 자(x=350)를 오른쪽 클릭하면 그것만 지운다
fire(container, 'contextmenu', 350, 230);
assert.strictEqual(ctl.shapes.measures.length, 1);
assert.strictEqual(ctl.shapes.measures[0].end.price, 800);
texts.length = 0; ctl.redraw();
assert.ok(!texts.some((t) => t.startsWith('#')), '하나만 남으면 번호를 뺀다');
ctl.clear();
assert.strictEqual(ctl.shapes.measures.length, 0);
console.log('measure multi ok');
