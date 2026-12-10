// 클렌징 타임(2026-12-10 사용자 지정): 국내 06:00~09:00, 미국 거래소 점검 1시간(KST 10:00~11:00, 서머타임 09:00~10:00).
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const shell = fs.readFileSync('js/skin-shell.js', 'utf8');
const anchor = shell.indexOf('  var KST_OFFSET_MS');
const source = shell.slice(shell.lastIndexOf('(function (global)', anchor), shell.indexOf('})(window);', anchor) + 11);
const context = { window: {} };
vm.runInNewContext(source, context);
const hours = context.window.MarketHours;
const at = (s) => hours.cleansing(new Date(s));

// 국내: 거래일 06:00 시작, 09:00 해제, 08:45부터 주간선물만 열림.
assert.equal(at('2026-12-11T05:59:00+09:00').kr, null, '06:00 전에는 초기화 안 함');
assert.equal(at('2026-12-11T06:00:00+09:00').kr.label, '06:00 초기화 · 09:00 개장 대기');
assert.equal(at('2026-12-11T08:44:00+09:00').kr.futuresOpen, false);
assert.equal(at('2026-12-11T08:45:00+09:00').kr.futuresOpen, true);
assert.equal(at('2026-12-11T09:00:00+09:00').kr, null, '09:00 정규장부터 원래 화면');
assert.equal(at('2026-12-12T06:30:00+09:00').kr, null, '토요일은 초기화 안 함');
assert.equal(at('2026-12-25T06:30:00+09:00').kr, null, '공휴일은 초기화 안 함');
assert.equal(at('2028-03-02T06:30:00+09:00').kr, null, '휴장 표가 없는 해는 판정하지 않음');

// 미국: 23/5 확대 이후 점검 1시간만.
assert.equal(at('2026-12-10T09:59:00+09:00').us, null);
assert.equal(at('2026-12-10T10:00:00+09:00').us.label, '10:00 초기화 · 11:00 재개');
assert.equal(at('2026-12-10T10:59:00+09:00').us.label, '10:00 초기화 · 11:00 재개');
assert.equal(at('2026-12-10T11:00:00+09:00').us, null, '야간 거래 시작과 함께 해제');
assert.equal(at('2026-12-12T10:30:00+09:00').us, null, '토요일(금 20:00 ET)은 다음 거래일이 없어 점검 아님');
// 서머타임(2027-04-07 수 KST): 20:00 EDT = 09:00 KST
assert.equal(at('2027-04-07T09:30:00+09:00').us && at('2027-04-07T09:30:00+09:00').us.label, '09:00 초기화 · 10:00 재개');

// 증시온도 브리핑: 국내 클렌징 중이고 지난 거래일 브리핑이면 대기 화면.
const mt = fs.readFileSync('js/market-temp.js', 'utf8').replace('global.MarketTemp = MarketTemp;',
  'global.MarketTemp = MarketTemp; global.t={renderBriefing_,briefingCleansed_};');
const sb = { window: { MarketHours: hours }, document: { readyState: 'loading', addEventListener() {} }, console, setTimeout, clearTimeout, fetch: async () => ({ ok: true, json: async () => ({}) }) };
require('./helpers/load_http_client')(sb);
vm.runInNewContext(mt, sb);
const t = sb.window.t;
const payload = { today: '2026-12-11', briefing: { targetDate: '2026-12-10', targetLabel: '12/10(목)', status: 'final' },
  next: { targetDate: '2026-12-11', targetLabel: '12/11(금)' } };
assert.equal(t.briefingCleansed_(payload, new Date('2026-12-11T05:59:00+09:00')), false);
assert.equal(t.briefingCleansed_(payload, new Date('2026-12-11T06:00:00+09:00')), true);
assert.equal(t.briefingCleansed_(Object.assign({}, payload, { briefing: { targetDate: '2026-12-11', status: 'final' } }), new Date('2026-12-11T07:01:00+09:00')), false, '오늘 브리핑이 오면 해제');
assert.equal(t.briefingCleansed_(payload, new Date('2026-12-12T06:30:00+09:00')), false, '날짜가 다른 응답은 건드리지 않음');
const r = t.renderBriefing_(payload, { cleansed: true });
assert.equal(r.title, '새벽 미국 장 브리핑 · 12/11(금)');
assert.equal(r.meta, '06:00 초기화 · 07:00 확정 대기');
assert.ok(r.body.includes('오늘 브리핑 대기') && !r.final);
console.log('cleansing time: market hours + briefing cases passed');
