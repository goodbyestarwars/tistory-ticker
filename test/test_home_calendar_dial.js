'use strict';
// 홈 달력 뱃지(24시간 다이얼): 장 시간 호·휴장·서머타임·자정 넘김을 공용 MarketHours 판정으로 그리는지 확인한다.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const source = fs.readFileSync('js/home-switch-countdown.js', 'utf8');
const shell = fs.readFileSync('js/skin-shell.js', 'utf8');
const guard = shell.indexOf('if (global.MarketHours) return;');
const hoursSource = shell.slice(shell.lastIndexOf('(function (global)', guard), shell.indexOf('})(window);', guard) + 11);

function boot(iso) {
  const parts = {};
  const node = () => ({ textContent: '', innerHTML: '', attrs: {}, setAttribute(k, v) { this.attrs[k] = v; }, removeAttribute(k) { delete this.attrs[k]; }, getAttribute(k) { return this.attrs[k] ?? null; } });
  const clock = Object.assign(node(), { isConnected: true, classList: { add() {} }, querySelector: q => (parts[q] = parts[q] || node()) });
  let now = Date.parse(iso);
  class FixedDate extends Date { constructor(...a) { super(...(a.length ? a : [now])); } static now() { return now; } }
  const ticks = [], window = { addEventListener() {} };
  const context = { Date: FixedDate, Intl, window, setInterval: fn => ticks.push(fn), document: { body: { id: 'tt-body-index' }, hidden: false, querySelector: () => clock, addEventListener() {} } };
  vm.createContext(context);
  vm.runInContext(hoursSource, context);
  vm.runInContext(source, context);
  return { svg: () => parts['.hdc-orbit'].innerHTML, advance(ms) { now += ms; ticks[0](); } };
}
const count = (svg, name) => (svg.match(new RegExp('hdc-arc--' + name + '"', 'g')) || []).length;
const state = svg => /hdc-orbit-state"[^>]*>([^<]*)</.exec(svg)[1];

const day = boot('2026-12-29T19:42:00+09:00');
assert.deepEqual(['kr', 'kr-ext', 'us'].map(n => count(day.svg(), n)), [1, 2, 2], 'weekday sessions');
assert.equal(state(day.svg()), '19:42 애프터마켓');

const yearEnd = boot('2026-12-31T23:40:00+09:00');
assert.deepEqual(['kr', 'kr-ext', 'us'].map(n => count(yearEnd.svg(), n)), [0, 0, 2], 'KRX closed, US open');
assert.equal(state(yearEnd.svg()), '23:40 미국 정규장');
yearEnd.advance(30 * 60 * 1000);   // 자정을 넘기면 그날의 호로 다시 그린다.
assert.equal(count(yearEnd.svg(), 'us'), 1, 'New Year: only the dawn part of the US session');
yearEnd.advance(11 * 60 * 60 * 1000);
assert.equal(state(yearEnd.svg()), '11:10 신정 휴장');

const weekend = boot('2026-12-26T12:00:00+09:00');
assert.deepEqual(['kr', 'kr-ext', 'us'].map(n => count(weekend.svg(), n)), [0, 0, 0], 'Saturday after US Christmas');
assert.equal(state(weekend.svg()), '12:00 주말 휴장');

const [summer, winter] = ['2026-07-08', '2026-12-29'].map(d => /hdc-arc--us" d="[^"]*"/g[Symbol.match](boot(d + 'T12:00:00+09:00').svg()));
assert.notDeepEqual(summer, winter, 'daylight saving moves the US session');
console.log('PASS: calendar dial sessions, holidays, midnight rollover, DST');
