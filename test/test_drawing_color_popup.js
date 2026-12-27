/* 그리기 색 창(2026-12-27): 평소에는 숨기고 색이 있는 도구를 선택했을 때만 뜬다. 색을 고르거나 다른 곳을 누르거나 스크롤하면 닫힌다. */
'use strict';
const assert = require('assert');
const ctx = new Proxy({}, { get: (t, k) => (k in t ? t[k] : () => ({ width: 0 })), set: (t, k, v) => { t[k] = v; return true; } });
function el(tag) {
  const kids = {};
  return {
    tag, style: { setProperty(k, v) { this[k] = v; } }, attrs: {}, clientWidth: 600, clientHeight: 400, offsetWidth: 200, hidden: false,
    classList: { toggle() {}, add() {}, remove() {} }, setAttribute(k, v) { this.attrs[k] = v; }, getAttribute(k) { return this.attrs[k]; }, hasAttribute(k) { return k in this.attrs; },
    appendChild(c) { c.parentNode = this; }, remove() { this.removed = true; }, contains(t) { return t === this || t.owner === this; }, getContext: () => ctx,
    getBoundingClientRect: () => ({ left: 0, top: 0, right: 200, bottom: 30, width: 200, height: 30 }),
    querySelector(q) { return kids[q] || (kids[q] = el(q)); }, querySelectorAll: () => []
  };
}
const made = [], on = [];
globalThis.innerWidth = 1000;
globalThis.localStorage = { d: {}, getItem(k) { return this.d[k] || null; }, setItem(k, v) { this.d[k] = v; } };
globalThis.document = { head: { appendChild() {} }, getElementById: () => null, createElement: (t) => { const e = el(t); made.push(e); return e; } };
const D = require('../js/chart-drawing.js');
const scale = { width: () => 600, coordinateToTime: (x) => x, timeToCoordinate: (t) => t, coordinateToLogical: () => null };
const parent = el('div'), container = el('div'), host = el('div'), buttons = {};
parent.appendChild(container);
['line', 'measure', 'clear'].forEach((k) => { buttons[k] = el('button'); host.appendChild(buttons[k]); });
const ctl = D.attach({
  core: { createScope: () => ({ on: (t, k, f) => on.push([t, k, f]), add() {}, resize() {}, dispose() {} }) },
  container, chart: { timeScale: () => scale }, series: { priceToCoordinate: (p) => p, coordinateToPrice: (y) => y },
  point: 'timePrice', key: 'T', timeframe: 'day', buttons, store: { key: () => 'x' }
});
const box = made.find((e) => e.className === 'nine-draw-color');
const fire = (target, type, event) => on.filter((r) => r[0] === target && r[1] === type).forEach((r) => r[2](event));
assert.equal(box.hidden, true, '평소에는 숨긴다');
buttons.line.onclick(); assert.equal(box.hidden, false, '도구를 선택하면 뜬다');
assert.equal(box.parentNode, parent, '밀리는 도구 줄이 아니라 차트 옆에 붙는다');
const swatch = { owner: box, getAttribute: () => '#16a34a' }; swatch.closest = () => swatch;
fire(document, 'pointerdown', { target: swatch }); assert.equal(box.hidden, false, '색 창 안을 누르면 닫지 않는다');
box.onclick({ target: swatch });
assert.equal(box.hidden, true, '색을 고르면 닫힌다'); assert.equal(ctl.mode(), 'line', '도구는 유지한다');
assert.equal(JSON.parse(localStorage.d['nine-drawing-colors']).line, '#16a34a');
buttons.measure.onclick(); assert.equal(box.hidden, true, '색이 없는 자는 띄우지 않는다');
buttons.line.onclick(); fire(document, 'pointerdown', { target: el('canvas') }); assert.equal(box.hidden, true, '그리기 시작하면 닫힌다');
ctl.setMode('line'); fire(globalThis, 'scroll', {}); assert.equal(box.hidden, true, '스크롤하면 닫힌다');
ctl.setMode('line'); ctl.setMode(null); assert.equal(box.hidden, true, '마우스 모드면 닫힌다');
ctl.detach(); assert.equal(box.removed, true, '차트를 떼면 색 창도 지운다');
console.log('drawing color popup ok');
