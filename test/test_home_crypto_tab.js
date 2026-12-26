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
  return {window,api:window.HomeWeeklyReport,mount,root,document,intervals,state};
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
test('coins open in the stock chart page; visitors without that page get no link',async()=>{
  const f=fixture(async()=>({rows:ROWS,at:0}));await f.api.live(f.root);await flush();
  assert.match(f.mount.innerHTML,/<a class="wd-cb-name" href="\/page\/stock\?view=quote&#?\w*;?code=CRYPTO%3ABTC&#?\w+;name=%EB%B9%84/);
  assert.match(f.mount.innerHTML,/code=CRYPTO%3AUP2[^"]*%3CUP2%3E"/);assert.doesNotMatch(f.mount.innerHTML,/data-coin-chart/);
  const g=fixture(async()=>({rows:ROWS,at:0}));g.window.NineAccess={menuAllowsHref:()=>false};await g.api.live(g.root);await flush();
  assert.match(g.mount.innerHTML,/<span class="wd-cb-name"><strong class="is-up">비트코인/);assert.doesNotMatch(g.mount.innerHTML,/stock-search/);
});
function chartFixture(json){
  const nodes={},host={hidden:true,innerHTML:'',querySelector:s=>nodes[s]=nodes[s]||{textContent:''}},urls=[],mounted=[],quotes=[];
  const window={StockSearchChart:{mount:o=>{mounted.push(o);return Promise.resolve();},updateQuote:(c,q)=>quotes.push([c,q])}};
  window.NineHttp={json:async url=>{urls.push(url);return json(url);}};
  vm.runInNewContext(fs.readFileSync('js/crypto-chart.js','utf8'),{window,document:{hidden:false,body:{contains:()=>true}},setInterval:()=>1,clearInterval(){}});
  return {api:window.NineCryptoChart,host,nodes,urls,mounted,quotes};
}
const bar=(kst,price)=>({candle_date_time_kst:kst,opening_price:price,high_price:price,low_price:price,trade_price:price,candle_acc_trade_volume:2});
test('coin chart hands Bithumb candles to the shared stock chart and never leaves a hole',async()=>{
  let bad=false;const f=chartFixture(url=>{
    if(/ticker/.test(url))return [{trade_price:0.0123,signed_change_rate:-.05}];
    const to=(url.match(/&to=([^&]*)/)||[])[1];if(!to)return [bar('2026-12-26T00:00:00',3),bar('2026-12-25T00:00:00',2)];
    f.n=(f.n||0)+1;if(bad&&f.n===2)throw Error('500');return [bar('2026-12-25T00:00:00',9),bar('2020-01-'+String(20-f.n).padStart(2,'0')+'T00:00:00',1)];});
  await f.api.mount(f.host,'UP2',{name:'<b>업</b>'});await flush();
  assert.doesNotMatch(f.host.innerHTML,/<b>업/);assert.equal(f.mounted[0].key,'CRYPTO:UP2');assert.ok(f.urls.every(u=>/^https:\/\/api\.bithumb\.com\/v1\//.test(u)));
  assert.deepEqual([f.quotes[0][0],f.quotes[0][1].price,f.quotes[0][1].changeRate],['CRYPTO:UP2',.0123,-5]);assert.equal(f.nodes['[data-crypto-price]'].textContent,'0.0123원');
  const all=await f.mounted[0].load('daily');assert.equal(all.length,11);assert.equal(all[10].date,'2026-12-26');assert.equal(all[0].date,'2020-01-11');
  bad=true;f.n=0;assert.equal((await f.mounted[0].load('daily')).length,3,'실패한 쪽 앞까지만 쓴다');
  const minute=await f.mounted[0].load('minute','5');assert.equal(minute.at(-1).date,Date.parse('2026-12-26T00:00:00Z')/1000);assert.match(f.urls.at(-1),/minutes\/5\?market=KRW-UP2&count=200&to=/);
  const before=f.urls.length;await f.api.mount(f.host,'../x');assert.equal(f.urls.length,before);
});
test('Korean futures open Binance USDT candles in the same stock chart and roll at UTC midnight',async()=>{
  const at=Date.parse('2026-12-25T00:00:00Z'),k=(t,p)=>[t,p,p,p,p,'2',t+1];
  const f=chartFixture(url=>/ticker/.test(url)?{lastPrice:'6.478',priceChangePercent:'-0.5'}:/interval=1d/.test(url)?[k(at,'6.4'),k(at+864e5,'6.5')]:[k(at,'6.4'),k(at+3e5,'0')]);
  await f.api.mount(f.host,'KORUUSDT',{name:'KORU'});await flush();
  assert.ok(f.urls.every(u=>/^https:\/\/fapi\.binance\.com\/fapi\/v1\//.test(u)));assert.equal(f.mounted[0].key,'CRYPTO:KORUUSDT');
  assert.match(f.host.innerHTML,/바이낸스 무기한 선물/);assert.match(f.mounted[0].legend,/실제 주가가 아닌/);
  assert.equal(f.nodes['[data-crypto-price]'].textContent,'6.478 USDT');assert.equal(f.nodes['[data-crypto-change]'].textContent,'-0.50% (24시간)');
  assert.deepEqual(Array.from(await f.mounted[0].load('daily'),b=>b.date),['2026-12-25','2026-12-26']);
  const m=await f.mounted[0].load('minute','60');assert.equal(m.length,1);assert.equal(m[0].date,(at+9*36e5)/1000);assert.match(f.urls.at(-1),/interval=1h&/);
  assert.equal(f.api.today(),new Date().toISOString().slice(0,10));assert.equal(f.api.digitsOf(870.08),2);
  await f.api.mount(f.host,'LGELECTRONICSUSDT',{name:'LG전자'});assert.equal(f.mounted.length,2);
  await f.api.mount(f.host,'USDT',{name:'테더'});assert.match(f.host.innerHTML,/빗썸 원화/);assert.equal(f.api.unit(),'원');
});
test('KORU bars before its 20:1 split are adjusted, later bars and other symbols are not',async()=>{
  const d=s=>Date.parse(s+'T00:00:00Z'),k=(s,p)=>[d(s),p,p,p,p,'10',0];
  const f=chartFixture(url=>/ticker/.test(url)?{lastPrice:'6'}:[k('2026-07-14','500'),k('2026-07-15','400'),k('2026-07-16','21')]);
  await f.api.mount(f.host,'KORUUSDT',{name:'KORU'});const a=await f.mounted[0].load('daily');
  assert.deepEqual([a[0].close,a[0].volume,a[2].close,a[2].volume],[25,200,21,10]);assert.ok(a[1].high<30&&a[1].low>15);
  await f.api.mount(f.host,'EWYUSDT',{name:'EWY'});assert.equal((await f.mounted[1].load('daily'))[0].close,500);
});
test('switch label is 가상자산 while the stored selection value stays closed',()=>{
  const main=fs.readFileSync('js/skin-main.js','utf8');
  assert.match(main,/data-home-market-switch="closed"[^\n]*?<span>가상자산<\/span><\/button>/);assert.doesNotMatch(main,/<span>휴장<\/span>/);
});
function board(tokens,rows=ROWS,store){
  const slots={};['[data-coin-strip]','[data-token-list]','[data-coin-list]'].forEach(k=>{slots[k]={innerHTML:'',hidden:false,contains:()=>false,querySelector:()=>null};});
  const f=fixture(async()=>({rows,at:0}),store);f.mount.querySelector=s=>slots[s]||null;f.state.tokens=tokens;return Object.assign(f,{slots});
}
test('Korean stocks on Binance show USDT prices, keep the last value as 지연 and never wait for or block coins',async()=>{
  const pairs=[['SAMSUNGUSDT','삼성전자'],['NAVERUSDT','NAVER'],['KODEX200USDT','KODEX 200']];
  const item=(symbol,price,rate)=>({symbol,price,changeRate:rate,quoteAsset:'USDT',tradeTime:Date.parse('2026-12-25T15:40:00Z')});
  const f=board(async()=>({symbols:pairs,items:[item('SAMSUNGUSDT',165.5,1.2),item('NAVERUSDT',180,null)],updatedAt:'2026-12-25T15:41:00Z'}));
  await f.api.live(f.root);await flush();let html=f.slots['[data-token-list]'].innerHTML;
  assert.match(html,/삼성전자/);assert.match(html,/165\.5/);assert.match(html,/00:40</);assert.match(html,/00:41:00 KST/);assert.match(html,/KODEX 200[\s\S]*?미수신/);
  assert.match(html,/<a class="wd-cb-name" href="\/page\/stock\?view=quote&#?\w*;?code=CRYPTO%3ASAMSUNGUSDT&/);
  assert.match(html,/실제 주가가 아닌 무기한 선물 가격/);assert.doesNotMatch(html,/원화|data-coin=/);
  f.state.tokens=async()=>{throw Error('451');};await f.api.live(f.root);await flush();html=f.slots['[data-token-list]'].innerHTML;
  assert.match(html,/165\.5/);assert.match(html,/지연</);assert.match(html,/갱신 지연/);assert.match(f.slots['[data-coin-list]'].innerHTML,/66,845,000/);
});
test('top strip holds coins only, and the big bitcoin cell has no link',async()=>{
  const f=board(async()=>({symbols:[],items:[]}));await f.api.live(f.root);await flush();const strip=f.slots['[data-coin-strip]'].innerHTML;
  assert.match(f.mount.innerHTML,/data-coin-strip[^>]*><\/section><section class=\"wd-panel wd-market-pair"><div data-token-list><\/div><div data-coin-list><\/div><\/section>/);
  assert.equal((strip.match(/class="wd-cs-item/g)||[]).length,10);assert.match(strip,/비트코인<\/b><strong>66,845,000<\/strong><em class="is-up">\+681,484 \(1\.03%\)/);
  assert.match(strip,/이더리움<\/b><strong>-<\/strong><em class="[^"]*">-</);assert.doesNotMatch(strip,/나스닥|코스피|S&P/);
  assert.match(strip,/<polyline/);
  assert.match(strip,/^<div class="wd-cs-item is-main"[\s\S]*?비트코인[\s\S]*?<\/div><a /);assert.doesNotMatch(strip,/data-coin="BTC"/);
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
test('both quote tables share the MY table columns, header sort and missing-value rules',async()=>{
  const rows=[{symbol:'AA',name:'가',price:100,changeRate:2,tradeValue:3e10,volume:12340,week52High:200,week52Low:50},
    {symbol:'BB',name:'나',price:300,changeRate:-1,tradeValue:2e10,volume:null},{symbol:'CC',name:'다',price:200,changeRate:null,tradeValue:1e10,volume:5}];
  const f=board(async()=>({symbols:[['SAMSUNGUSDT','삼성전자'],['NAVERUSDT','NAVER']],updatedAt:'2026-12-25T15:41:00Z',
    items:[{symbol:'SAMSUNGUSDT',price:138,changeRate:-.5,quoteAsset:'USDT',volume:265133,tradeValue:36638075}]}),rows);
  await f.api.live(f.root);await flush();const coins=()=>f.slots['[data-coin-list]'].innerHTML,tokens=()=>f.slots['[data-token-list]'].innerHTML;
  const heads=h=>Array.from(h.matchAll(/<th data-field="(\w+)"/g),m=>m[1]).join(),order=()=>Array.from(coins().matchAll(/<tr data-coin="(\w+)"/g),m=>m[1]).join('');
  assert.equal(heads(coins()),'name,price,value,volume,rising,falling,week52High,week52Low');assert.equal(heads(tokens()),'name,price,value,volume,rising,falling,traded');
  assert.match(coins(),/1\.2만/);assert.match(coins(),/▲2\.00%/);assert.match(coins(),/▼1\.00%/);assert.match(coins(),/data-coin="CC"[\s\S]*?미제공/);
  assert.match(coins(),/data-coin="BB"[\s\S]*?data-field="volume">-</);assert.match(tokens(),/\$36\.6M/);assert.match(tokens(),/26\.5만/);
  assert.match(tokens(),/data-token="NAVERUSDT"[\s\S]*?미수신[\s\S]*?data-field="rising">-</);
  const press=(key,inTokens)=>f.mount.click({target:{closest:s=>s==='[data-grid-sort]'?{getAttribute:()=>key,closest:()=>inTokens?f.slots['[data-token-list]']:null}:null}});
  assert.equal(order(),'AABBCC');press('price');assert.equal(order(),'BBCCAA');assert.match(coins(),/data-field="price" aria-sort="descending"/);
  press('price');assert.equal(order(),'AACCBB');press('price');assert.equal(order(),'AABBCC');
  press('falling');assert.equal(order(),'BBAACC','등락률이 없는 코인은 맨 뒤');press('volume');assert.equal(order(),'AACCBB');
  press('price',true);assert.match(tokens(),/data-field="price" aria-sort="descending"/);assert.match(coins(),/data-field="volume" aria-sort="descending"/);
});
