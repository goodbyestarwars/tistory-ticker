'use strict';
require('./helpers/common_runtime');
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const flush=async()=>{for(let i=0;i<120;i++)await Promise.resolve();};
const EXPORT=/global\.HomeWeeklyReport = \{ init: init, syncContent: syncContent[^}]*\};/;
// 오늘(미완성) 봉 1개 + 지난 30일. 값은 억 단위 거래대금이고 NEW1은 29일치뿐이다.
const HISTORY={AAA:90,BBB:80,CCC:70,DDD:60,EEE:50,FFF:40,NEW1:999,USD1:999};
function candles(symbol){const day=i=>new Date(Date.now()+9*36e5-i*864e5).toISOString().slice(0,10)+'T00:00:00';
  return Array.from({length:symbol==='NEW1'?30:31},(_,i)=>({trade_price:100-i,candle_date_time_kst:day(i),candle_acc_trade_volume:i?10:9999,
    candle_acc_trade_price:symbol==='FFF'&&i<4?9e12:i?(HISTORY[symbol]||1)*1e8:9e15}));}
function fixture(market,store={}){
  const intervals=[],mount={innerHTML:'',addEventListener:(name,fn)=>{mount[name]=fn;},contains:()=>false,querySelector:()=>null};
  const root={hidden:false,classList:{add(){}},innerHTML:'',querySelector:s=>s==='[data-hwr-live]'?mount:null};
  const document={hidden:false,body:{contains:()=>true},querySelector:()=>null,addEventListener(){},removeEventListener(){}};
  const state={market,calls:0,candles:[],store},window={CryptoMarket:{fetchKrwMarket:()=>{state.calls++;return state.market();},fetchTokenQuotes:()=>state.tokens?state.tokens():new Promise(()=>{})},NineHttp:{json:async url=>{const m=url.match(/api\.bithumb\.com\/v1\/candles\/days\?market=KRW-(\w+)&count=31$/);assert.ok(m,url);state.candles.push(m[1]);return candles(m[1]);}}};
  const context={window,document,localStorage:{getItem:k=>store[k]===undefined?null:store[k],setItem:(k,v)=>{store[k]=String(v);}},URL,AbortController,setTimeout:()=>1,clearTimeout(){},setInterval:fn=>{intervals.push(fn);return 1;},clearInterval(){},fetch:()=>{throw Error('unexpected request');}};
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
  assert.ok(at('data-hwr-live')>=0&&at('data-hwr-live')<at('data-hwr-themes')&&at('data-hwr-themes')<at('data-wd-briefing')&&at('data-wd-briefing')<at('data-wd-stories'));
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
test('market module reads every Bithumb KRW coin in batches, shares requests and fails whole',async()=>{
  const urls=[],window={};let broken=false,now=1e12;class Clock extends Date{static now(){return now;}}
  const context={window,document:{hidden:false,addEventListener(){},getElementById:()=>null,querySelector:()=>null},setTimeout,clearTimeout,setInterval(){},clearInterval(){},Date:Clock};
  const list=Array.from({length:230},(_,i)=>({market:'KRW-C'+i,korean_name:'코인'+i})).concat({market:'BTC-ETH',korean_name:'x'});
  window.NineHttp={json:async url=>{urls.push(url);if(/market\/all/.test(url))return list;
    const m=url.split('markets=')[1].split(',');if(broken&&m.length===30)throw Error('500');
    return m.map(x=>({market:x,trade_price:x==='KRW-C1'?0:5,signed_change_rate:x==='KRW-C2'?null:.01,acc_trade_price_24h:5e9}));}};
  vm.runInNewContext(fs.readFileSync('js/crypto-market.js','utf8'),context);const M=window.CryptoMarket;
  const [a]=await Promise.all([M.fetchKrwMarket(),M.fetchKrwMarket()]);
  assert.equal(urls.length,4);assert.ok(urls.every(u=>/api\.bithumb\.com/.test(u)));assert.equal(a.rows.length,229);
  assert.deepEqual([a.rows[0].symbol,a.rows[0].name,a.rows[0].changeRate,a.rows[1].changeRate],['C0','코인0',1,null]);
  await M.fetchKrwMarket();assert.equal(urls.length,4);
  now+=30000;broken=true;await assert.rejects(M.fetchKrwMarket());
  broken=false;assert.equal((await M.fetchKrwMarket()).rows.length,229);
});
test('coin rows open the shared chart and names are escaped',()=>{
  const src=fs.readFileSync('js/home-weekly-report.js','utf8'),chart=fs.readFileSync('js/crypto-chart.js','utf8');
  assert.match(src,/chart\.mount\(host, symbol, \{name:[^\n]*source: 'bithumb'/);
  const window={NineAsset:{base:''}};let opened=null;
  const host={hidden:true,innerHTML:'',querySelector:()=>null,querySelectorAll:()=>[]};
  window.NineHttp={json:url=>{opened=opened||url;return new Promise(()=>{});}};
  vm.runInNewContext(chart,{window,document:{},setInterval(){},clearInterval(){},setTimeout(){},fetch:()=>{throw Error('no upbit');}});
  window.NineCryptoChart.mount(host,'UP2',{name:'<b>업</b>',source:'bithumb',period:'day'});
  assert.equal(opened,'https://api.bithumb.com/v1/candles/days?market=KRW-UP2&count=200');assert.doesNotMatch(host.innerHTML,/<b>업/);
  host.innerHTML='';window.NineCryptoChart.mount(host,'UP2');assert.equal(host.innerHTML,'','차트검색 기본 경로는 등록된 코인만');
});
test('switch label is 가상자산 while the stored selection value stays closed',()=>{
  const main=fs.readFileSync('js/skin-main.js','utf8');
  assert.match(main,/data-home-market-switch="closed"[^\n]*?<span>가상자산<\/span><\/button>/);assert.doesNotMatch(main,/<span>휴장<\/span>/);
});
function board(tokens,rows=ROWS,store){
  const slots={};['[data-coin-strip]','[data-token-list]','[data-coin-list]','[data-coin-chart]'].forEach(k=>{slots[k]={innerHTML:'',hidden:k==='[data-coin-chart]',contains:()=>false,querySelector:()=>null};});
  const f=fixture(async()=>({rows,at:0}),store);f.mount.querySelector=s=>slots[s]||null;f.state.tokens=tokens;return Object.assign(f,{slots});
}
test('Korean stocks on Binance show USDT prices, keep the last value as 지연 and never wait for or block coins',async()=>{
  const pairs=[['SAMSUNGUSDT','삼성전자'],['NAVERUSDT','NAVER'],['KODEX200USDT','KODEX 200']];
  const item=(symbol,price,rate)=>({symbol,price,changeRate:rate,quoteAsset:'USDT',tradeTime:Date.parse('2026-12-25T15:40:00Z')});
  const f=board(async()=>({symbols:pairs,items:[item('SAMSUNGUSDT',165.5,1.2),item('NAVERUSDT',180,null)],updatedAt:'2026-12-25T15:41:00Z'}));
  await f.api.live(f.root);await flush();let html=f.slots['[data-token-list]'].innerHTML;
  assert.match(html,/삼성전자/);assert.match(html,/165\.5/);assert.match(html,/00:40</);assert.match(html,/00:41:00 KST/);assert.match(html,/KODEX 200[\s\S]*?미수신/);
  assert.match(html,/실제 주가가 아닌 무기한 선물 가격/);assert.doesNotMatch(html,/원화|data-coin=/);
  f.state.tokens=async()=>{throw Error('451');};await f.api.live(f.root);await flush();html=f.slots['[data-token-list]'].innerHTML;
  assert.match(html,/165\.5/);assert.match(html,/지연</);assert.match(html,/갱신 지연/);assert.match(f.slots['[data-coin-list]'].innerHTML,/66,845,000/);
});
test('top strip holds coins only, works for guests, and the big chart opens on press',async()=>{
  const f=board(async()=>({symbols:[],items:[]}));await f.api.live(f.root);await flush();const strip=f.slots['[data-coin-strip]'].innerHTML;
  assert.match(f.mount.innerHTML,/data-coin-strip[\s\S]*data-coin-chart[^>]*hidden[\s\S]*wd-market-pair"><div data-token-list><\/div><div data-coin-list><\/div><\/section>/);
  assert.equal((strip.match(/class="wd-cs-item/g)||[]).length,10);assert.match(strip,/비트코인<\/b><strong>66,845,000<\/strong><em class="is-up">\+681,484 \(1\.03%\)/);
  assert.match(strip,/이더리움<\/b><strong>-<\/strong><em class="[^"]*">-</);assert.doesNotMatch(strip,/나스닥|코스피|S&P/);
  assert.match(strip,/<polyline/);
  assert.match(strip,/^<div class="wd-cs-item is-main"[\s\S]*?비트코인[\s\S]*?<\/div><button/);assert.doesNotMatch(strip,/data-coin="BTC"/);assert.equal(f.slots['[data-coin-chart]'].hidden,true);
  assert.doesNotMatch(fs.readFileSync('js/skin-main.js','utf8'),/HomeIndexTicker/);
});
test('strip keeps five fixed coins and picks five by 30-day median trade value once a day',async()=>{
  const syms=['FFF','EEE','DDD','CCC','BBB','AAA','NEW1','USD1'],store={};
  const rows=[{symbol:'BTC',name:'비트코인',price:100,changeRate:1,change:1,tradeValue:9e12,volume:12}].concat(syms.map(s=>({symbol:s,name:s+'[x]',price:5,changeRate:0,change:0,tradeValue:1e10,volume:5})));
  const f=board(async()=>({symbols:[],items:[]}),rows,store);await f.api.live(f.root);await flush();
  const order=h=>Array.from(h.matchAll(/data-coin="(\w+)"/g),m=>m[1]).join();const strip=f.slots['[data-coin-strip]'].innerHTML;
  // 며칠 급등(FFF), 상장 30일 미만(NEW1), 달러 연동(USD1)은 뽑히지 않는다.
  assert.equal(order(strip),'ETH,USDT,DOGE,TRUMP,AAA,BBB,CCC,DDD,EEE');assert.doesNotMatch(strip,/\[x\]/);
  assert.match(strip,/비트코인<small class="wd-cs-volume"[^>]*>거래량 평소의 120%<\/small>/);assert.doesNotMatch(strip,/이더리움<small/);
  const again=board(async()=>({symbols:[],items:[]}),rows,store);await again.api.live(again.root);await flush();
  assert.equal(order(again.slots['[data-coin-strip]'].innerHTML),order(strip));assert.equal(again.state.candles.length,10,'같은 날 다시 열면 후보를 다시 조회하지 않는다');
});
test('footer notice keeps the disclaimer without the terms link',()=>{
  const notice=fs.readFileSync('js/skin-shell.js','utf8').match(/site-footer-notice" role="note">[\s\S]*?<\/p>/)[0];
  assert.match(notice,/투자 권유나 투자 자문이 아닙니다/);assert.doesNotMatch(notice,/이용약관|<a /);
});
