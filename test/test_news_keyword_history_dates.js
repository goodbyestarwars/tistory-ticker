'use strict';
const fs=require('fs'),vm=require('vm'),assert=require('assert/strict');
class Clock extends Date { static now(){return Date.parse('2026-12-06T07:00:00+09:00');} }
const window={};
vm.runInNewContext(fs.readFileSync('js/main-news.js','utf8'),{window,document:{readyState:'loading',addEventListener(){}},Date:Clock,URL,Intl,Promise,Map});
const shift=window.MainNews.shiftKeywordDate;
assert.equal(shift('2026-12-01','day',-1),'2026-11-30');
assert.equal(shift('2026-12-06','week',-1),'2026-11-29');
assert.equal(shift('2026-12-06','week',1),'2026-12-06');
assert.equal(shift('2026-01-31','month',-1),'2025-12-01');
assert.equal(shift('2024-03-31','month',-1),'2024-02-01');
assert.equal(shift('2026-12-06','month',1),'2026-12-06');
console.log('keyword date navigation: KST today, daily/weekly/monthly boundaries, leap month, future clamp PASS');
