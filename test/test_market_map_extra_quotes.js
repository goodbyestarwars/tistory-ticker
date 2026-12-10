'use strict';
// 2026-12-02 마켓 대동여지도: 관계도가 이어서 조회한 나머지 시세(extraQuotes)가 분야 목록·순서·평균 등락에 반영되는지.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const src = fs.readFileSync('js/market-map.js', 'utf8');
const context = {window: {NineUI: {escapeHtml: s => String(s)}}, document: {}};
vm.runInNewContext(src, context, {filename: 'market-map.js'});
const map = context.window.MarketMap;

const defaults = {
  '전력/에너지': [{code: '010120'}, {code: '006260'}],
  '보험': [{code: '000810'}]
};
const wics = {
  '010120': {name: 'LS ELECTRIC', sector: '산업재', industry: '전기장비'},
  '006260': {name: 'LS', sector: '산업재', industry: '복합기업'},
  '000810': {name: '삼성화재', sector: '금융', industry: '보험'}
};
const candidates = map.chooseCandidates(wics, defaults);
const base = {candidates, rs: {benchmarks: {}, prices: {}}, market: 'ALL', sector: '', industry: '', category: '',
  search: '', size: 'cap', zoom: 1, selectedCode: '', mode: 'business', groupPage: 0};

// 표본 시세에는 보험만 있고 전력 종목은 없다.
const sampleOnly = Object.assign({}, base, {
  quotes: [{code: '000810', market: 'KOSPI', price: 400000, changeRate: -0.8, marketCap: 19e12}]
});
let nodes = map.nodesOf(sampleOnly, true);
let power = nodes.find(n => n.key === '전력/에너지');
assert.equal(power.rate, null, '시세가 없으면 평균 등락을 만들지 않는다');
assert.equal(nodes[0].key, '보험');

// 이어서 조회한 시세가 들어오면 전력 분야가 시총·등락으로 반영되어 앞에 온다.
const withExtra = Object.assign({}, sampleOnly, {extraQuotes: {
  '010120': {code: '010120', market: 'KOSPI', price: 151700, changeRate: 7.36, marketCap: 45e12},
  '006260': {code: '006260', market: 'KOSPI', price: 208500, changeRate: 10.26, marketCap: 6e12}
}});
nodes = map.nodesOf(withExtra, true);
power = nodes.find(n => n.key === '전력/에너지');
assert.equal(nodes[0].key, '전력/에너지', '확인된 시총 합(51조) 기준으로 앞에 온다');
assert.equal(power.cap, 51e12, 'RS 자료가 없어도 확인된 시총은 합산');
assert.ok(Math.abs(power.rate - (7.36 + 10.26) / 2) < 1e-9);
assert.equal(power.rs1m, null, '좌표(RS)는 과거 비교 자료가 있을 때만');

// 표본 시세가 같은 종목의 추가 시세보다 우선한다(기존 값 유지).
const both = Object.assign({}, withExtra, {quotes: withExtra.quotes.concat([{code: '010120', market: 'KOSPI', price: 1, changeRate: 1, marketCap: 1}])});
const ls = map.nodesOf(Object.assign({}, both, {category: '전력/에너지'})).find(n => n.code === '010120');
assert.equal(ls.price, 1);
// 2026-12-10 사용자 지시: 분야 목록은 오늘 평균 상승률 높은 순(시총이 작아도 더 오른 분야가 앞). 미확인 등락은 뒤.
const hotInsurance = Object.assign({}, withExtra, {quotes: [{code: '000810', market: 'KOSPI', price: 400000, changeRate: 12, marketCap: 19e12}]});
nodes = map.nodesOf(hotInsurance, true);
assert.equal(nodes[0].key, '보험', '상승률이 더 높으면 시총이 작아도 앞에 온다');
assert.equal(nodes[1].key, '전력/에너지');
const src2 = fs.readFileSync('js/market-map.js', 'utf8');
assert.ok(src2.includes("a.rate===null?-Infinity:a.rate"), '등락 미확인은 0으로 두지 않고 뒤로');
console.log('test_market_map_extra_quotes ok');
