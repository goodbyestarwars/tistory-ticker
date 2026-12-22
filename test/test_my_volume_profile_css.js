'use strict';
require('./helpers/common_runtime');
const assert = require('node:assert/strict');
const fs = require('node:fs');

const shared = fs.readFileSync('css/foreign-flow.css', 'utf8');
const my = fs.readFileSync('css/my-dashboard.css', 'utf8');
const render = fs.readFileSync('js/foreign-flow.js', 'utf8');
const view = fs.readFileSync('js/my-dashboard.js', 'utf8');

const from = shared.indexOf('/* 미니 매물대(2026-10-04)');
const to = shared.indexOf('#foreign-flow .ff-swing-fact b', from);
assert(from >= 0 && to > from, 'mini profile CSS section located');
const mini = shared.slice(from, to);
const scope = ':is(#foreign-flow, .ff-vp-host) ';
[
  '.ff-apt-split', '.ff-apt-mini', '.ff-apt-mini-title', '.ff-apt-mini-svg',
  '.ff-sea-water', '.ff-sea-ice', '.ff-sea-ship',
  '.ff-mini-avg', '.ff-mini-cur-label', '.ff-apt-mini-note'
].forEach(name => {
  assert(mini.includes(scope + name), name + ': shared CSS needs MY host scope');
});
assert(!/(^|\n)\s*#foreign-flow\s+\.ff-(?:apt-split|apt-mini|mini-bar|mini-cur|mini-avg)/.test(mini),
  'mini CSS must not be restricted to foreign-flow only');
assert(mini.includes('.ff-sea-ice { fill:') && mini.includes('.ff-sea-water { fill:'),
  'scene colors are explicitly defined so SVG does not default to black');
// 2026-12-20: 전체 매물대는 본 그래프와 겹치지 않는 별도 열(css/foreign-flow.css 2026-12-20 블록)이다.
assert(/\.ff-apt-split \{[^}]*display:grid;[^}]*grid-template-columns:minmax\(0, 1fr\) 2\d\dpx/.test(shared),
  'full width foreign-flow keeps its two-column mini chart');
assert(mini.includes('@media (max-width: 720px)') &&
  mini.includes('max-height: none'), 'mobile mini chart remains bounded');

assert(my.includes('#my-dashboard .ff-vp-host .ff-apt-split { grid-template-columns: minmax(0, 1fr)'),
  'MY two-column cards stack the mini under the price list');
assert(my.includes('width: 222px;') &&
  my.includes('max-width: 100%;'), 'MY thumbnail is bounded on desktop and mobile');
assert(shared.includes('.ff-mini-cur-label { fill: var(--dk-text); }'),
  'dark theme current price line stays legible');
assert(render.includes('<svg class="ff-apt-mini-svg" viewBox="0 0 ') &&
  render.includes('<polygon class="ff-sea-ice"'), 'shared SVG renderer unchanged');
assert(view.includes("api.renderVolumeProfileHtml(daily,") &&
  view.includes('class="ff-vp-host"'), 'MY still reuses shared volume profile renderer');
console.log('MY mini volume profile CSS: shared SVG fill + size + responsive + dark contract OK');
