'use strict';
// 지수 차트 상자는 고정 높이여야 한다. min-height만 두면 전체화면에서 커진 차트가 상자를 떠받쳐 닫아도 줄지 않는다(2026-12-26).
const assert = require('node:assert/strict');
const fs = require('node:fs');
const rule = fs.readFileSync('css/stock-search.css', 'utf8').match(/^\.ss-index-chart \{([^}]*)\}/m)[1];
assert.match(rule, /(^|[ ;])height: 440px/);
assert.doesNotMatch(rule, /min-height/);
// 전체화면 창에서는 화면을 채우도록 높이를 풀어 준다.
assert.match(fs.readFileSync('css/dashboard-enhancements.css', 'utf8'), /\.de-stock-search-scope \.ss-index-chart \{[^}]*height: auto !important/);
console.log('index chart height: fixed on page, fluid in fullscreen');
