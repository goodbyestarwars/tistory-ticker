'use strict';
// 2026-12-07: 미국 카운트다운은 '다음에 시작하는 세션' 이름으로 센다(공통 MarketHours.us 경계).
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const shell=fs.readFileSync('js/skin-shell.js','utf8');
const start=shell.indexOf('(function (global) {', shell.indexOf('기준 시간표(한국거래소'));
const end=shell.indexOf('})(window);', start)+'})(window);'.length;
const c={Date,Intl};c.window=c;vm.createContext(c);vm.runInContext(shell.slice(start,end),c);
const src=fs.readFileSync('js/home-switch-countdown.js','utf8');
const f=new Function(src.slice(src.indexOf('      var US_NEXT_LABEL'),src.indexOf('      function tick() {'))+';return nextUsSessionStart;')();
const kst=t=>new Date(t+9*3600e3).toISOString().slice(5,16).replace('T',' ');
for(const [now,label,at] of [
  ['2026-12-07T08:00:00Z','프리마켓까지','12-07 18:00'],
  ['2026-12-07T12:00:00Z','정규장 시작까지','12-07 23:30'],
  ['2026-12-07T15:00:00Z','애프터마켓까지','12-08 06:00'],
  ['2026-12-07T22:00:00Z','나이트세션까지','12-08 11:00'],
  ['2026-12-08T01:30:00Z','나이트세션까지','12-08 11:00'],
  ['2026-12-12T12:00:00Z','나이트세션까지','12-14 11:00'],
  ['2026-12-24T23:00:00Z','나이트세션까지','12-28 11:00']]){
  const r=f(Date.parse(now),c.MarketHours);
  assert.equal(r.label,label,now);assert.equal(kst(r.at),at,now);
}
console.log('PASS US countdown names next session (night/pre/regular/after, weekend, holiday)');
