'use strict';
// 관계도 데이터 구성 회귀: 브라우저·API 없이 market-map.js의 graphData만 검증한다.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const src = fs.readFileSync('js/market-map.js', 'utf8');
const graphSrc = fs.readFileSync('js/market-map-graph.js', 'utf8');
const css = fs.readFileSync('css/market-map.css', 'utf8');
const marketTemp = fs.readFileSync('js/market-temp.js', 'utf8');
const context = { window: { NineUI: { escapeHtml: s => String(s) } }, document: {} };
vm.runInNewContext(src, context, { filename: 'market-map.js' });
const map = context.window.MarketMap;
assert.equal(typeof map.graphData, 'function');

// 다중 소속: 삼성전자는 두 분야에 속한다.
const defaults = {
  '반도체': [{ code: '005930' }, { code: '000660' }],
  '코스피 3대장': [{ code: '005930' }, { code: '000660' }],   // 큐레이션 그룹은 분야에서 제외
  '2차전지': [{ code: '373220' }, { code: '005930' }]
};
const wics = {
  '005930': { name: '삼성전자', sector: 'IT', industry: '반도체' },
  '000660': { name: 'SK하이닉스', sector: 'IT', industry: '반도체' },
  '373220': { name: 'LG에너지솔루션', sector: '전기', industry: '전지' }
};
const candidates = map.chooseCandidates(wics, defaults);
const state = {
  candidates, quotes: [
    { code: '005930', price: 70000, changeRate: 1.5, market: 'KOSPI', marketCap: 4e14 },
    { code: '000660', price: 200000, changeRate: -2, market: 'KOSPI', marketCap: 1.5e14 }
  ],
  rs: null, mode: 'business', category: '', sector: '', industry: '', search: '', market: 'ALL', page: 0, groupPage: 0
};

let data = map.graphData(state);
const groups = data.nodes.filter(n => n.kind === 'group');
const stocks = data.nodes.filter(n => n.kind === 'stock');
assert.equal(stocks.length, 3, '종목은 한 번씩만 노드가 된다');
assert.ok(groups.some(g => g.key === '반도체') && groups.some(g => g.key === '2차전지'));
assert.ok(!groups.some(g => g.key === '코스피 3대장'), '시총 큐레이션 그룹은 분야 노드가 아니다');
const samsungLinks = Array.from(data.links.filter(l => l[1] === 's:005930').map(l => l[0])).sort();
assert.deepEqual(samsungLinks, ['g:2차전지', 'g:반도체'], '다중 소속 종목은 두 분야를 모두 잇는다');
// 시세가 없는 종목은 임의 등락·시총을 만들지 않는다.
const lg = stocks.find(n => n.code === '373220');
assert.equal(lg.rate, null);
assert.equal(lg.cap, null);
assert.ok(lg.tip.includes('—'));
// 분야 평균은 확인된 등락률만 사용한다.
const semi = groups.find(g => g.key === '반도체');
assert.equal(semi.rate, (1.5 + -2) / 2);
assert.equal(semi.count, 2);

// 사업분야에 없는 종목은 공식 업종 노드로 모인다(같은 이름의 사업분야와 구분).
const orphan = map.chooseCandidates({ '111111': { name: '무분류전자', sector: 'IT', industry: '반도체' } }, {});
const orphanData = map.graphData(Object.assign({}, state, { candidates: orphan, quotes: [], market: 'ALL' }));
const official = orphanData.nodes.find(n => n.kind === 'group');
assert.equal(official.name, '반도체 (KRICS 업종)');
assert.equal(official.official, true);
assert.equal(JSON.stringify(orphanData.links), JSON.stringify([[official.id, 's:111111']]));

// 전체 개요는 업종별 표본(24개)이 아니라 분류된 모든 종목을 그린다.
const many = {};
for (let i = 0; i < 60; i++) many[String(100000 + i)] = { name: '종목' + i, sector: 'IT', industry: '반도체' };
const manyData = map.graphData(Object.assign({}, state, { candidates: map.chooseCandidates(many, {}), quotes: [], extraQuotes: { '100001': { code: '100001', price: 1, changeRate: 3, market: 'KOSPI', marketCap: 1e12 } }, market: 'ALL' }));
assert.equal(manyData.nodes.filter(n => n.kind === 'stock').length, 60);
assert.equal(manyData.nodes.find(n => n.id === 's:100001').rate, 3, '표본 밖 종목 시세(extraQuotes)도 반영한다');

// 드릴다운(분야 선택): 선택한 분야가 강조되고 그 종목이 연결된다.
state.category = '반도체';
data = map.graphData(state);
assert.ok(data.nodes.find(n => n.id === 'g:반도체').focus);
assert.ok(data.links.every(l => data.nodes.some(n => n.id === l[0]) && data.nodes.some(n => n.id === l[1])));
// 시장 필터: KOSDAQ만 보면 KOSPI 종목은 빠진다(시세 없는 종목은 미분류로 유지).
state.category = '';
state.market = 'KOSDAQ';
data = map.graphData(state);
assert.ok(!data.nodes.some(n => n.id === 's:005930'));

// WICS 모드: 선택 전에는 산업, 산업 선택 뒤에는 하위 업종이 허브가 된다.
const wicsState = Object.assign({}, state, { mode: 'wics', market: 'ALL' });
data = map.graphData(wicsState);
assert.deepEqual(Array.from(data.nodes.filter(n => n.kind === 'group').map(n => n.key)).sort(), ['IT', '전기']);
wicsState.sector = 'IT';
data = map.graphData(wicsState);
assert.deepEqual(Array.from(data.nodes.filter(n => n.kind === 'group').map(n => n.key)), ['반도체']);

// 태양계 보기의 가운데: 전체는 국내 증시(행성=분야), 분야를 고르면 그 분야(행성=종목)와 확인된 종목 평균.
let center = map.graphData(Object.assign({}, state, { mode: 'wics', market: 'ALL' })).center;
assert.deepEqual([center.detail, center.name, center.note], [false, '국내 증시', '업종 2개']);
center = map.graphData(Object.assign({}, wicsState)).center;
assert.deepEqual([center.detail, center.name, center.note], [true, 'IT', '-0.25%']);
// 태양을 누르면 갈 위 단계: 세부 업종→상위 업종, 업종·검색→국내 증시, 맨 위는 없음.
const up = extra => map.graphData(Object.assign({}, state, { mode: 'wics', market: 'ALL' }, extra)).center.up;
assert.deepEqual([up({}), up({ sector: 'IT' }), up({ sector: 'IT', industry: '반도체' }), up({ search: '삼성' })], ['', '국내 증시', 'IT', '국내 증시']);
assert.ok(graphSrc.includes('opts.onUp()') && src.includes('onUp:function(){goUp(state);}'), '태양 누르기는 상위 단계 이동에 연결한다');
assert.ok(src.includes('data-mtm-view="solar"') && src.includes("graphStyle:'solar'"), '기본 보기는 태양계, 관계도는 전환으로 보존');

// 렌더러·연결·스타일 계약
assert.ok(graphSrc.includes('MarketMapGraph') && graphSrc.includes('requestAnimationFrame'));
assert.ok(!graphSrc.includes('Math.random()') || graphSrc.includes('d2 < 1'), '난수는 겹침 분리에만 쓴다');
assert.ok(src.includes('data-mtm-view="graph"') && src.includes('data-mtm-view="scatter"'), '관계도·좌표형 전환 버튼');
assert.ok(src.includes("state.view==='graph'") && src.includes('svgMarkup'), '좌표형은 삭제하지 않고 전환으로 보존한다');
assert.ok(src.includes('market-map-graph.js'));
assert.ok(src.includes('loadRestQuotes') && src.includes('restToken'), '표본 밖 시세는 순차 조회하고 새로고침 때 취소한다');
assert.ok(css.includes('.mtm-graph'));
assert.ok(marketTemp.includes('market-map.js?v=') && marketTemp.includes('market-map.css?v='));
console.log('market map graph: membership links, bridges, missing quotes, drill-down, market filter, WICS hubs PASS');
