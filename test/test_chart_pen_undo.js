/* 연필(가는 선)과 Ctrl+Z 되돌리기(2026-12-28): 연필은 봉 안쪽 위치까지 남고 형광펜과 구분돼 저장되며, 그리기·이동·삭제를 하나씩 되돌린다. */
const assert = require('assert');
const Drawing = require('../js/chart-drawing.js');
const storage = {}, ctx = new Proxy({ measureText: t => ({ width: t.length * 6 }) }, { get: (o, k) => k in o ? o[k] : () => {} });
global.localStorage = { getItem: k => storage[k] || null, setItem: (k, v) => { storage[k] = v; } };
const scale = { width: () => 600, coordinateToTime: x => 'd' + Math.round(x / 10), coordinateToLogical: x => Math.round(x / 10),
  logicalToCoordinate: l => Number.isInteger(l) ? l * 10 : 0,   // 실제 차트 라이브러리도 소수 위치는 0을 돌려준다
  timeToCoordinate: t => Number(String(t).slice(1)) * 10 };
const doc = { addEventListener() {} }; global.document = doc;
const store = { key: (k, tf) => k + ':' + tf };
function open(key) {
  const over = {}, box = {}, keys = {};
  const canvas = { style: {}, classList: { toggle() {} }, clientWidth: 600, clientHeight: 400, setAttribute() {}, getContext: () => ctx,
    getBoundingClientRect: () => ({ left: 0, top: 0, right: 600, bottom: 400, width: 600, height: 400 }) };
  doc.createElement = () => canvas;
  const container = { appendChild() {}, style: {} };
  const ctl = Drawing.attach({
    core: { createScope: () => ({ on: (el, n, f) => { (el === doc ? keys : el === container ? box : over)[n] = f; }, add() {}, resize() {}, dispose() {} }) },
    container, chart: { timeScale: () => scale }, series: { priceToCoordinate: p => 400 - p, coordinateToPrice: y => 400 - y },
    bars: [{ date: 'd50', close: 100 }], key, timeframe: 'day', store });
  const fire = (n, x, y, extra) => {
    let stop = false;
    const e = { clientX: x, clientY: y, button: 0, pointerId: 1, preventDefault() {}, stopPropagation() { stop = true; }, ...extra };
    if (box[n]) box[n](e);
    if (!stop && over[n]) over[n](e);
  };
  const drag = pts => { fire('pointerdown', ...pts[0]); pts.slice(1).forEach(p => fire('pointermove', ...p)); fire('pointerup', ...pts[pts.length - 1]); };
  const z = extra => { let hit = false; keys.keydown({ ctrlKey: true, code: 'KeyZ', key: 'ㅋ', preventDefault() { hit = true; }, ...extra }); return hit; };
  return { ctl, fire, drag, z, s: ctl.shapes };
}
const a = open('A');
a.ctl.setMode('pen');
a.drag([[101, 100], [104, 110], [107, 120], [103, 140], [101, 100]]);
assert.equal(a.s.paths[0].tool, 'pen');
assert.deepEqual(a.s.paths[0].map(p => +(p.logical * 10).toFixed(2)), [101, 107, 103, 101], '봉 안쪽 위치 유지, 곧은 점은 솎음');
a.ctl.setMode('pencil'); a.drag([[200, 100], [260, 100]]);
let saved = JSON.parse(storage['A:day']);
assert.deepEqual(saved.pathTools, ['pen', '']);
const again = Drawing.loadShapes(store, 'A', 'day');
assert.equal(again.paths[0].tool, 'pen'); assert.equal(again.paths[1].tool, undefined);

a.ctl.setMode('line'); a.drag([[300, 100], [360, 200]]);
a.ctl.setMode('measure'); a.drag([[400, 100], [450, 200]]);
assert.equal(a.s.measures.length, 1);
a.ctl.setMode(null);
a.drag([[330, 150], [330, 250]]);
assert.equal(a.s.lines[0].start.price, 200);
a.fire('contextmenu', 230, 100);
assert.equal(a.s.paths.length, 1);

assert.equal(a.z({ target: { closest: () => ({}) } }), false, '글자 입력 중에는 되돌리지 않음');
assert.equal(a.z({ shiftKey: true }), false);
assert.equal(a.z(), true); assert.equal(a.s.paths.length, 2, '삭제 되돌리기');
assert.equal(a.z(), true); assert.equal(a.s.lines[0].start.price, 300, '이동 되돌리기');
assert.equal(a.z(), true); assert.equal(a.s.measures.length, 0); assert.equal(a.s.lines.length, 1);

const other = open('B');
other.ctl.setMode('line'); other.drag([[300, 100], [360, 200]]);
assert.equal(a.z(), false, '마지막으로 쓴 차트만 되돌림');
assert.equal(other.z(), true); assert.equal(other.s.lines.length, 0);

a.ctl.setMode(null); a.ctl.detach();
const b = open('A');
assert.equal(b.z(), false, '이 차트를 누르기 전에는 B가 대상');
b.ctl.setMode('pen'); b.ctl.setMode(null);
assert.equal(b.z(), true, '차트가 다시 만들어져도 기록이 이어짐'); assert.equal(b.s.lines.length, 0);
assert.equal(b.z(), true); assert.equal(b.s.paths.length, 1); assert.equal(b.s.paths[0].tool, 'pen');
assert.equal(b.z(), true); assert.equal(b.s.paths.length, 0);
assert.equal(b.z(), false, '더 없으면 아무 일도 하지 않음');
assert.equal(JSON.parse(storage['A:day']).paths.length, 0, '되돌린 결과 저장');
console.log('pen and undo ok');
