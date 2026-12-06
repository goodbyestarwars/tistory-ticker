// 업종 표기 WICS 통일(마켓 대동여지도와 같은 분류) - wicsTagOf_ / hotWicsIndustry_
const fs = require('fs'), vm = require('vm'), assert = require('assert');
const src = fs.readFileSync('js/market-temp.js', 'utf8').replace('global.MarketTemp = MarketTemp;', 'global.MarketTemp = MarketTemp; global.t={wicsTagOf_,hotWicsIndustry_,wicsLabel_};');
const sb = { document: { addEventListener() {}, querySelectorAll() { return []; }, querySelector() { return null; } }, console, setTimeout, clearTimeout, Promise, Date, Math, JSON };
sb.window = sb; sb.global = sb; vm.runInNewContext(src, sb); const t = sb.t;
const wics = { '000001': { sector: 'IT', industry: '소프트웨어와서비스' }, '000002': { sector: 'IT', industry: '소프트웨어와서비스' },
  '000003': { sector: 'IT', industry: '반도체와반도체장비' }, '000004': { sector: 'IT', industry: '반도체와반도체장비' } };
// 거래대금 가중 다수결
let tag = t.wicsTagOf_([{ code: '000001', trade_amount: 10 }, { code: '000003', trade_amount: 100 }, { code: '999999', trade_amount: 500 }], wics);
assert.equal(tag.industry, '반도체와반도체장비'); assert.equal(t.wicsLabel_(tag), 'IT › 반도체와반도체장비');
assert.equal(t.wicsTagOf_([{ code: '999999' }], wics), null, 'WICS 미편입만 있으면 null');
assert.equal(t.wicsTagOf_([{ code: '000001' }], null), null, '분류 파일 없으면 null');
// HOT 업종: 테마 간 중복 종목은 한 번만
const rows = [
  { industry: '전자결재', stocks: [{ code: '000001', name: 'A', trade_amount: 300, change_rate: 5 }, { code: '000002', name: 'B', trade_amount: 100, change_rate: 9 }] },
  { industry: '반도체 장비', stocks: [{ code: '000003', name: 'C', trade_amount: 250, change_rate: 3 }, { code: '000004', name: 'D', trade_amount: 100, change_rate: 2 }] },
  { industry: '클라우드', stocks: [{ code: '000001', name: 'A', trade_amount: 300, change_rate: 5 }] }
];
const hot = t.hotWicsIndustry_(rows, wics);
assert.equal(hot.industry, '소프트웨어와서비스'); assert.equal(hot.amount, 400, '중복 종목 한 번만 합산');
assert.deepEqual(Array.from(hot.themes), ['전자결재', '클라우드']);
assert.equal(t.hotWicsIndustry_(rows, null), null);
console.log('wics ok');
