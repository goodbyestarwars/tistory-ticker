const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const root = path.join(__dirname, '..');
const src = fs.readFileSync(path.join(root,'js/market-temp.js'),'utf8');
const context = {window:{}};
vm.runInNewContext(fs.readFileSync(path.join(root,'data/site-sector-map.js'),'utf8'),context);
const map = context.window.KRICS_MAP;
const section = (a,b) => src.slice(src.indexOf('  function '+a+'('),src.indexOf('  function '+b+'('));
const run = new Function('map','codes',`
var global={KRX_ETF_NAMES:[],NineUI:{categoryBreadth:values=>'breadth:'+values.join(',')}};
var activeCaps_={},DOMESTIC_SECTOR_FALLBACKS={},ACTIVE_STOCK_MIN_AMOUNT=1e9,ACTIVE_STOCK_QUIET_RATE=.5,ACTIVE_STOCK_QUIET_AMOUNT=5e9,ACTIVE_STOCK_MIN_CAP=1e11,ACTIVE_STOCK_MIN_VOLUME=10000;
function escapeHtml(v){return String(v);}
function universeNumber_(v){return String(v);}
function formatFlowAmount_(v){return String(v);}
${section('activeStockRows_','activeStockBoardSnapshot_')}
${section('allStockCardsHtml_','requestAllStockSnapshot_')}
function fixture(){return {data:{rows:codes.map((code,i)=>({code,name:map[code].name,price:10000,changeRate:i%2?1:-1,tradingValue:(i+1)*1e10,volume:20000,market:'KOSPI'}))}}}
var original=activeStockGroups_(fixture(),map,false),groups=activeStockGroups_(fixture(),map,true);
var group=groups.find(g=>g.sector==='반도체');
return {original,groups,html:allStockCardsHtml_(group.rows,{},{"|반도체":group}),oldHtml:allStockCardsHtml_(original[0].rows,{}, {})};
`);
const codes=['000660','005930','005935','000990','066310','042700','005380'];
const result=run(map,codes);
const group=result.groups.find(g=>g.sector==='반도체');
assert.equal(result.groups.length,2);
assert.equal(result.original.length,4);
assert.equal(group.rows.length,6);
assert.equal(group.total,210000000000);
assert.equal(new Set(group.rows.map(r=>r.code)).size,6);
// 2026-12-21: 국내 주요종목은 토스식 분류(tossIndustry)로 통일 - 대동여지도·종목 업종과 같은 이름이 나와야 한다.
assert.equal(group.rows.find(r=>r.code==='005930').subsector,'종합반도체');
assert.equal(group.rows.find(r=>r.code==='005935').subsector,'종합반도체');
for(const label of ['종합반도체','파운드리','전력·개별소자 반도체','반도체 후공정 장비']) assert.ok(result.html.includes(label));
assert.equal((result.html.match(/data-all-stock-code=/g)||[]).length,6);
assert.ok(!result.oldHtml.includes('mt-all-stock-subsector-title'));
assert.equal(map['005930'].sector,'반도체 제조');
console.log('domestic semiconductor presentation: passed');

for(const [code,row] of Object.entries(map)) {
  assert.ok(row.investorDisplay.sector, code);
  assert.deepEqual(row.investorDisplay,map[row.companyCode].investorDisplay,code);
}
const expanded=run(map,['000660','005930','005935','000990','066310','042700','005380','277880','360070','203450','140860','105560','005940','000810','017670','028260']);
assert.equal(expanded.groups.reduce((n,g)=>n+g.rows.length,0),16);
// 토스식 분류 기준(2026-12-21): 같은 16종목이 8개 토스 업종으로 묶인다.
assert.equal(expanded.groups.length,8);
for(const sector of ['2차전지','전자부품','교육·서비스','금융','통신','지주회사']) assert.ok(expanded.groups.some(g=>g.sector===sector),sector);
assert.ok(expanded.groups.find(g=>g.sector==='금융').rows.some(r=>r.subsector==='보험'));
