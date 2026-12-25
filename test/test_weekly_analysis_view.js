'use strict';
// 휴장 화면 주간 분석: 답이 숫자 목록보다 먼저 나오고, 못 받은 분석을 정상처럼 보이지 않는다.
require('./helpers/common_runtime');
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), vm = require('node:vm');
const source = fs.readFileSync('js/home-weekly-report.js', 'utf8');
const WEEK = {start:'2026-12-21', end:'2026-12-25', lastTradingDay:'2026-12-24', next:'2026-12-28'};
const DATA = {status:'ok', week:WEEK, asOf:{domestic:'2026-12-24', us:'2026-12-24'}, title:'지수만 오른 주', lead:['첫 줄'], basis:'과거 횟수는 예측이 아닙니다.',
  cards:[
    {key:'index', label:'지수', question:'내 종목도 올랐을까요?', answer:'<b>아니요</b>', facts:[{label:'코스피', value:'+1.9%', tone:'up'}], note:'', meaning:'업종을 보세요.', record:{rate:40, base:52, text:'53번 중 21번'}},
    {key:'flow', label:'수급', question:'누가 샀나요?', answer:'기관', facts:[], meaning:''},
    {key:'drivers', label:'주도', question:'무엇이 올렸나요?', answer:'완성차', facts:[], bars:[{name:'완성차', value:15.1}, {name:'배터리소재', value:-6.8}], meaning:''},
    {key:'fx', label:'환율', question:'달러가 내렸습니다. 그래서요?', answer:'덜 중요', facts:[], meaning:''}],
  quiet:[{name:'미국 10년 금리', value:'+0.04%p', usual:'0.09%p', reason:'평소 폭 안에서 움직였습니다', date:'2026-12-22'}],
  watch:[{title:'외국인이 멈추나', text:'며칠 이어지는지'}]};
function fixture(answer, saved) {
  const store = new Map(saved ? [['tistoryTicker:weeklyAnalysis:v1', JSON.stringify(saved)]] : []);
  const document = {hidden:false, body:{contains:()=>true}, querySelector:()=>null, querySelectorAll:()=>[], addEventListener(){}, removeEventListener(){}};
  const window = {};
  const context = vm.createContext({window, document, console, URL, AbortController, setTimeout:()=>1, clearTimeout(){}, setInterval:()=>1, clearInterval(){},
    localStorage:{getItem:k=>store.get(k) || null, setItem:(k, v)=>store.set(k, v)}, fetch:async()=>({ok:true, json:async()=>({})})});
  require('./helpers/load_http_client')(context);
  vm.runInContext(source.replace(/global\.HomeWeeklyReport = \{ init: init, syncContent: syncContent[^}]*\};/, 'global.HomeWeeklyReport = {render:render,load:loadAnalysis,markup:analysisMarkup};'), context);
  window.NineHttp.json = answer;
  const mount = {innerHTML:''};
  return {api:window.HomeWeeklyReport, mount, store, root:{querySelector:s=>s === '[data-hwr-analysis]' ? mount : null, classList:{add(){}}, innerHTML:''}};
}
const flush = async () => { for (let i = 0; i < 8; i++) await Promise.resolve(); };

test('analysis comes before the number sections and nothing below is removed', () => {
  const f = fixture(async () => ({data:DATA}));
  f.api.render(f.root, {data:{week:WEEK, indices:[]}});
  const html = f.root.innerHTML, at = s => html.indexOf(s);
  assert.ok(at('data-hwr-analysis') > at('wd-header') && at('data-hwr-analysis') < at('wd-index-section'));
  ['wd-index-section', 'data-hwr-commodities', 'data-hwr-schedule', 'data-hwr-live', 'data-hwr-themes', 'data-wd-briefing', 'data-wd-stories'].forEach(s => assert.ok(at(s) > 0, s));
});
test('question, answer, evidence and meaning are drawn, escaped and paired two by two', async () => {
  const f = fixture(async () => ({data:DATA}));
  f.api.load(f.root, WEEK); await flush();
  const html = f.mount.innerHTML;
  assert.match(html, /지수만 오른 주/); assert.match(html, /내 종목도 올랐을까요/); assert.match(html, /그래서<\/b>업종을 보세요/);
  assert.doesNotMatch(html, /<b>아니요/); assert.match(html, /&lt;b&gt;아니요/);
  assert.match(html, /비슷한 주<\/span>.*?40%/); assert.match(html, /평소<\/span>.*?52%/);
  assert.equal((html.match(/is-wide/g) || []).length, 2); // 업종 막대 카드 + 짝 없는 환율 카드
  assert.match(html, /\(12\/22까지\)/); assert.match(html, /12\/28에 시작하는 주/);
  assert.ok(f.store.has('tistoryTicker:weeklyAnalysis:v1'));
});
test('pending and failed answers say so instead of looking complete', async () => {
  const pending = fixture(async () => ({data:{status:'pending'}}));
  pending.api.load(pending.root, WEEK); await flush();
  assert.match(pending.mount.innerHTML, /모으는 중/); assert.equal(pending.store.size, 0);
  const failed = fixture(async () => { throw new Error('offline'); });
  failed.api.load(failed.root, WEEK); await flush();
  assert.match(failed.mount.innerHTML, /불러오지 못했습니다/);
  const early = fixture(async () => { throw Object.assign(new Error('HTTP 404'), {status:404}); });
  early.api.load(early.root, WEEK); await flush();
  assert.equal(early.mount.hidden, true); // 서버 반영 전에는 오류 안내 대신 숨긴다
});
test('a saved analysis is reused only for the same week', async () => {
  const offline = async () => { throw new Error('offline'); };
  const same = fixture(offline, DATA); same.api.load(same.root, WEEK); await flush();
  assert.match(same.mount.innerHTML, /지수만 오른 주/);
  const old = fixture(offline, Object.assign({}, DATA, {week:{end:'2026-12-18'}})); old.api.load(old.root, WEEK); await flush();
  assert.doesNotMatch(old.mount.innerHTML, /지수만 오른 주/);
});
