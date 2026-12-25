const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const shell = fs.readFileSync('js/skin-shell.js', 'utf8');
const anchor = shell.indexOf('  var KST_OFFSET_MS');
const calendar = {window:{}};
vm.runInNewContext(shell.slice(shell.lastIndexOf('(function (global)',anchor),shell.indexOf('})(window);',anchor)+11),calendar);
const report = fs.readFileSync('js/home-weekly-report.js','utf8');
// 2026-12-25 사용자 지시로 배너의 카운트다운 시계는 없앴다. 두 시장이 모두 쉬는 구간과 다음 개장 판정은 '다음 거래 시작일'이 계속 쓴다.
assert.doesNotMatch(report,/wd-flip|wd-countdown|startCountdown|nixie/i);
assert.match(report,/<header class="wd-header"><div class="wd-header-copy">/);
assert.match(report,/\+ sleepArtMarkup\(\) \+ '<dl>/);
const rest = iso => calendar.window.MarketHours.restOverview(new Date(iso));
// 2026-11-23 사용자 지정: 월요일 휴장→국내 화면 전환은 06:00 KST(skin-shell HOME_MONDAY_START_KST_MINUTES).
for(const iso of ['2026-10-27T00:30:00+09:00','2026-10-30T23:00:00+09:00',
  '2026-10-31T08:59:59+09:00','2026-11-07T09:59:59+09:00',
  '2026-11-02T06:00:00+09:00','2026-11-02T08:00:00+09:00','2028-01-01T12:00:00+09:00']) assert.equal(!!(rest(iso)||{}).closed,false,iso);
for(const iso of ['2026-10-31T09:00:00+09:00','2026-11-01T12:00:00+09:00',
  '2026-11-02T05:59:59+09:00','2026-11-07T10:00:00+09:00','2026-12-25T09:00:00+09:00','2027-01-01T12:00:00+09:00']) {
  const r=rest(iso);assert.equal(r.closed,true,iso);assert.ok(r.next > new Date(iso),iso);assert.match(r.market,/국내 프리마켓/);
}
assert.equal(rest('2026-10-31T09:00:00+09:00').next.toISOString(),'2026-11-01T23:00:00.000Z');
console.log('PASS closed banner without clock, weekend boundaries, US DST end, next opening, unknown calendar exclusions');
