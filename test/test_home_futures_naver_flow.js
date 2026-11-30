'use strict';
// 2026-11-30 사용자 지시 "네이버로 교체해": 홈 'KOSPI200 주간선물 · 시간별 매매'의 수급을 네이버 공개 투자자 동향
// (당일 누적 순매수 금액, 억원)으로 바꾼다. 차트 단위 표기, 머리줄의 현재 누적 3주체, 계약 상세 표 숨김, 출처 문구를 확인한다.
const fs = require('fs'), vm = require('vm'), assert = require('assert');
const window = { NineUI: { escapeHtml: v => String(v) } };
vm.runInNewContext(fs.readFileSync(require('path').join(__dirname, '../js/investor-flow.js'), 'utf8'), { window });
const api = window.InvestorFlow;
const ts = t => Date.parse('2026-11-30T' + t + ':00+09:00') / 1000;
const rows = [{ ts: ts('09:10'), foreign: -500, institution: 600, individual: -80 }, { ts: ts('09:40'), foreign: -900, institution: 1100, individual: -150 }];

// 공통 차트: 억원 단위 옵션, 기본은 기존 계약 단위 그대로.
const eokChart = api.futuresChart(rows, { date: '2026-11-30', actor: 'all', unit: 'eok' });
assert(eokChart.includes('당일 누적 순매수 · 억원') && eokChart.includes('누적 −900억원'), eokChart.slice(0, 300));
assert(!eokChart.includes('계약'));
const contractChart = api.futuresChart(rows, { date: '2026-11-30', actor: 'all' });
assert(contractChart.includes('당일 누적 순매수 · 계약') && !contractChart.includes('억원'));

// 홈 카드 선택 동기화: 네이버 소스면 머리줄에 공급자 기준일의 현재 누적 3주체(억원)를 보이고 계약 거래량 문구는 쓰지 않는다.
const src = fs.readFileSync('js/skin-main.js', 'utf8');
const start = src.indexOf('    function syncHomeFuturesSelection() {');
const end = src.indexOf("    dashboardSection.addEventListener('click',function(e){", start);
assert(start > 0 && end > start, 'sync function found');
function el() {
  return { textContent: '', innerHTML: '', disabled: false, hidden: false, dataset: {}, classList: { toggle() {} },
    querySelector() { return null; }, querySelectorAll() { return []; }, getAttribute() { return null; }, remove() {} };
}
const heading = el(), kpis = el(), flowText = el(), priceText = el();
const card = Object.assign(el(), { querySelector(sel) { return sel === '[data-futures-flow-total]' ? heading : sel === '[data-futures-selected-kpis]' ? kpis : null; } });
const section = { querySelector(sel) { return sel === '[data-home-futures-flow]' ? card : sel === '[data-futures-flow-readout]' ? flowText : sel === '[data-futures-price-readout]' ? priceText : null; }, querySelectorAll() { return []; } };
let payload = { unit: 'eok', available: true, stale: false, sourceDate: '2026-11-30', historyDate: '2026-11-30', observations: rows,
  participants: { foreign: { net: -12840 }, institution: { net: 14557 }, individual: { net: -1733 } } };
const sync = new Function('window', 'dashboardSection', 'homeFuturesDisplayData', 'homeSessionCharts', 'homeNum', 'homeFmt', 'homeTone', 'futuresObservationTime',
  'var homeFuturesSelectedSlot=1;' + src.slice(start, end) + '\nreturn syncHomeFuturesSelection;')(
  { InvestorFlow: api }, section, () => payload, {},
  v => v == null || !isFinite(Number(v)) ? null : Number(v),
  (v, d) => Number(v).toLocaleString('ko-KR', { maximumFractionDigits: d || 0 }),
  v => v > 0 ? 'home-positive' : v < 0 ? 'home-negative' : 'home-neutral',
  t => new Date(t * 1000).toLocaleTimeString('en-GB', { timeZone: 'Asia/Seoul', hour: '2-digit', minute: '2-digit' }));
sync();
assert.equal(heading.textContent, '외국인 −12,840 · 기관 +14,557 · 개인 −1,733억원 · 11.30 누적');
assert(kpis.innerHTML.includes('당일 누적(억원)') && kpis.innerHTML.includes('선택 구간 증감(억원)') && kpis.innerHTML.includes('−900'), kpis.innerHTML);
payload = Object.assign({}, payload, { stale: true });
sync();
assert(heading.textContent.endsWith(' · 지연'));
payload = Object.assign({}, payload, { available: false });
sync();
assert.equal(heading.textContent, '네이버 투자자 동향 미수신');
// 이전 KIS(계약) 응답이면 기존 거래량 머리줄을 유지한다.
payload = { historyDate: '2026-11-30', observations: rows, available: true };
sync();
assert(heading.textContent.startsWith('선택 누적 거래량'));
assert(!kpis.innerHTML.includes('(억원)'));

// 계약 상세 표는 네이버 소스에서 숨기고, 출처·단위·지연을 문구로 밝힌다.
assert(src.includes("if(details)details.hidden=eok;"));
assert(src.includes("'KOSPI200 선물 · 네이버 공개 투자자 동향(당일 누적 순매수 금액, 억원) · 30분별 마지막 서버 관측'"));
assert(src.includes("js/investor-flow.js?v=20261130-futures-naver"));
// 서버: 네이버 소스, KIS 경로는 이름을 바꿔 보존, 단위가 다른 관측은 섞지 않는다.
const py = fs.readFileSync('scripts/cloud-vm/investor_trend.py', 'utf8');
assert(py.includes("NAVER_FUTURES_TREND_URL = 'https://m.stock.naver.com/api/index/FUT/trend'") && py.includes('def get_kis_futures_result('));
assert(py.includes("WHERE COALESCE(unit,'contracts')=?"));
console.log('PASS home futures flow uses Naver amounts (억원) with unit-aware chart/heading/details');
