'use strict';
require('./helpers/common_runtime');
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const flush=async()=>{for(let i=0;i<40;i++)await Promise.resolve();};
const EXPORT=/global\.HomeWeeklyReport = \{ init: init, syncContent: syncContent[^}]*\};/;
function fixture(market){
  const intervals=[],mount={innerHTML:'',addEventListener:(name,fn)=>{mount[name]=fn;},contains:()=>false,querySelector:()=>null};
  const root={hidden:false,classList:{add(){}},innerHTML:'',querySelector:s=>s==='[data-hwr-live]'?mount:null};
  const document={hidden:false,body:{contains:()=>true},querySelector:()=>null,addEventListener(){},removeEventListener(){}};
  const state={market,calls:0},window={CryptoMarket:{fetchKrwMarket:()=>{state.calls++;return state.market();}}};
  const context={window,document,URL,AbortController,setTimeout:()=>1,clearTimeout(){},setInterval:fn=>{intervals.push(fn);return 1;},clearInterval(){},fetch:()=>{throw Error('unexpected request');}};
  vm.runInNewContext(fs.readFileSync('js/home-weekly-report.js','utf8').replace(EXPORT,'global.HomeWeeklyReport = {live:loadWeekendLive,render:render,rows:coinBoardRows};'),context);
  return {api:window.HomeWeeklyReport,mount,root,document,intervals,state};
}
const ROWS=[{symbol:'BTC',name:'비트코인',price:66845000,changeRate:1.03,tradeValue:167500000000},
  {symbol:'XCN',name:'오닉스코인',price:5.76,changeRate:-12.33,tradeValue:95100000000},
  {symbol:'TINY',name:'소액',price:0.0123,changeRate:80,tradeValue:5000000},
  {symbol:'UP2',name:'<UP2>',price:70.1,changeRate:37.18,tradeValue:55100000000},
  {symbol:'NEW',name:'신규',price:10,changeRate:null,tradeValue:null}];
test('tab holds only the coin board, the two story series and weekly news',()=>{
  const f=fixture(async()=>({rows:ROWS,at:0}));f.api.render(f.root);const html=f.root.innerHTML,at=s=>html.indexOf(s);
  assert.ok(at('data-hwr-live')>=0&&at('data-hwr-live')<at('data-wd-briefing')&&at('data-wd-briefing')<at('data-wd-stories')&&at('data-wd-stories')<at('data-hwr-themes'));
  assert.doesNotMatch(html,/wd-header|data-hwr-analysis|wd-index|commodit|data-hwr-schedule|바이낸스/);
});
test('sorts by trade value, risers and fallers; thin coins never lead the risers',()=>{
  const {rows}=fixture(async()=>({})).api,ids=k=>Array.from(rows(ROWS,k),r=>r.symbol).join();
  assert.equal(ids('value'),'BTC,XCN,UP2,TINY,NEW');assert.equal(ids('up'),'UP2,BTC');assert.equal(ids('down'),'XCN');
});
test('failure keeps the last prices and says so; missing change is not drawn as zero; hidden tabs do not poll',async()=>{
  const f=fixture(async()=>({rows:ROWS,at:Date.parse('2026-12-25T08:00:00Z')}));await f.api.live(f.root);await flush();
  assert.match(f.mount.innerHTML,/66,845,000/);assert.match(f.mount.innerHTML,/1,675억/);assert.match(f.mount.innerHTML,/&lt;UP2&gt;/);
  assert.match(f.mount.innerHTML,/미제공/);assert.match(f.mount.innerHTML,/17:00:00 KST/);assert.doesNotMatch(f.mount.innerHTML,/갱신 지연/);
  f.state.market=async()=>{throw Error('429');};await f.api.live(f.root);await flush();
  assert.match(f.mount.innerHTML,/66,845,000/);assert.match(f.mount.innerHTML,/17:00:00 KST · 갱신 지연/);
  const before=f.state.calls;f.document.hidden=true;f.intervals[0]();f.document.hidden=false;f.root.hidden=true;f.intervals[0]();assert.equal(f.state.calls,before);
  f.mount.click({target:{closest:()=>({getAttribute:()=>'down'})}});assert.match(f.mount.innerHTML,/data-coin-sort="down" aria-pressed="true"/);assert.doesNotMatch(f.mount.innerHTML,/비트코인/);
});
test('first failure shows an error instead of an empty table',async()=>{
  const f=fixture(async()=>{throw Error('offline');});await f.api.live(f.root);await flush();assert.match(f.mount.innerHTML,/불러오지 못했습니다/);
});
test('market module makes one Upbit call, takes only names from Bithumb and shares pending requests',async()=>{
  const urls=[],window={},store=new Map();let namesFail=false;
  const context={window,document:{hidden:false,addEventListener(){},getElementById:()=>null,querySelector:()=>null},URL,AbortController,setTimeout,clearTimeout,setInterval(){},clearInterval(){},Date,
    localStorage:{getItem:k=>store.get(k)||null,setItem:(k,v)=>store.set(k,v)}};
  context.window.NineHttp={json:async url=>{urls.push(url);
    if(/bithumb/.test(url)){if(namesFail)throw Error('x');return [{market:'KRW-BTC',korean_name:'비트코인'}];}
    return [{market:'KRW-BTC',trade_price:100,signed_change_rate:.01,acc_trade_price_24h:5e9},{market:'KRW-UP2',trade_price:7,signed_change_rate:null},{market:'KRW-BAD',trade_price:0},{market:'BTC-ETH',trade_price:1}];}};
  const load=()=>{vm.runInNewContext(fs.readFileSync('js/crypto-market.js','utf8'),context);return window.CryptoMarket;};
  let M=load();const [a]=await Promise.all([M.fetchKrwMarket(),M.fetchKrwMarket()]);
  assert.equal(urls.filter(u=>/upbit/.test(u)).length,1);assert.equal(urls.length,2);
  assert.deepEqual(Array.from(a.rows,r=>[r.symbol,r.name,r.changeRate,r.tradeValue]),[['BTC','비트코인',1,5e9],['UP2','UP2',null,null]]);
  // 새로고침(모듈 재실행): 25초 안이면 보관값, 그 뒤 실패하면 보관값을 시각과 함께 넘긴다.
  M=load();const n=urls.length,again=await M.fetchKrwMarket();assert.equal(urls.length,n);assert.equal(again.at,a.at);assert.equal(again.rows.length,2);
  const old=JSON.parse(store.get('tistoryTicker:krwMarket:v1'));old.at-=60000;store.set('tistoryTicker:krwMarket:v1',JSON.stringify(old));
  const ok=window.NineHttp.json;window.NineHttp.json=async url=>{if(/upbit/.test(url))throw Error('429');return ok(url);};
  M=load();await assert.rejects(M.fetchKrwMarket(),e=>e.saved.at===old.at);
  old.at-=600000;store.set('tistoryTicker:krwMarket:v1',JSON.stringify(old));M=load();await assert.rejects(M.fetchKrwMarket(),e=>e.saved===null);window.NineHttp.json=ok;
  store.clear();namesFail=true;M=load();const b=await M.fetchKrwMarket();assert.equal(b.rows[0].name,'BTC');
});
test('switch label is 가상자산 while the stored selection value stays closed',()=>{
  const main=fs.readFileSync('js/skin-main.js','utf8');
  assert.match(main,/data-home-market-switch="closed"[^\n]*?<span>가상자산<\/span><\/button>/);assert.doesNotMatch(main,/<span>휴장<\/span>/);
});
test('a failed first load falls back to the saved prices with their own time',async()=>{
  const f=fixture(async()=>{throw Object.assign(Error('429'),{saved:{rows:ROWS,at:Date.parse('2026-12-25T08:00:00Z')}});});await f.api.live(f.root);await flush();
  assert.match(f.mount.innerHTML,/66,845,000/);assert.match(f.mount.innerHTML,/17:00:00 KST · 갱신 지연/);
});
