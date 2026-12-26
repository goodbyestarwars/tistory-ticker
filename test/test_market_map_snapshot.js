'use strict';
// 2026-12-27 대동여지도: 전종목 시세를 서버 묶음 하나로 받고, 실패할 때만 300종목 단위 조회로 돌아가는지.
const assert=require('node:assert/strict'),fs=require('node:fs');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
(async()=>{
 const b=await chromium.launch({channel:'msedge',headless:true});
 for(const mode of ['ok','fail']){
  const p=await b.newPage();
  await p.setContent('<div id="market-temp"></div>');
  await p.evaluate(mode=>{
   window.NineUI={escapeHtml:s=>String(s)};window.SECTOR_MAP={'분야':[{code:'100000'}]};window.KRX_MAP={X:'100000'};
   window.COMPANY_PROFILES={companies:{'100000':{summary:'x'}}};
   window.wics=Object.fromEntries(Array.from({length:700},(_,i)=>[String(100000+i),{name:'회사'+i,sector:'S'+i%5,industry:'I'+i%5}]));
   window.calls={snapshot:0,quotes:0};
   const row=(code,rate)=>[code,100,rate,1e12,5,'KOSPI','10:00:00'],codes=Object.keys(wics);
   window.NineAPI={vmUrl:'https://x.test',domesticQuotes:async list=>{calls.quotes++;return list.map(code=>({code,price:100,changeRate:3,marketCap:1e12,market:'KOSPI'}));},
    data:async url=>{
     if(!url.endsWith('/market-atlas-quotes'))return {benchmarks:{},prices:{}};
     calls.snapshot++;if(mode==='fail')throw Error('503');
     const done=calls.snapshot>1;
     return {fields:['code','price','changeRate','marketCap','volume','market','time'],rows:(done?codes:codes.slice(0,300)).map(c=>row(c,done?2:1)),
      asOf:'2026-12-28T10:00:0'+calls.snapshot+'+09:00',complete:done,refreshing:!done};
    }};
  },mode);
  for(const f of ['js/market-map-graph.js','js/market-map.js'])await p.addScriptTag({content:fs.readFileSync(f,'utf8')});
  await p.evaluate(()=>MarketMap.init(document.querySelector('#market-temp'),wics));
  const rated=()=>p.evaluate(()=>{const s=document.querySelector('#market-temp').__mtm;return s.graph?MarketMap.graphData(s).nodes.filter(n=>n.kind==='stock'&&n.rate!==null).length:0;});
  await p.waitForFunction(()=>{const s=document.querySelector('#market-temp').__mtm;return !s.loading&&!s.taxonomyLoading&&(s.snapshot==='ready'||s.restDone);});
  assert.equal(await rated(),700,mode+': 모든 종목에 시세가 붙는다');
  const calls=await p.evaluate(()=>calls);
  if(mode==='ok'){
   assert.deepEqual(calls,{snapshot:2,quotes:0},'묶음만 쓰고 나눠 묻지 않는다');
   assert.ok((await p.locator('[data-mtm-scope]').innerText()).includes('시세 확인 700종목'));
   assert.ok((await p.locator('[data-mtm-status]').innerText()).includes('시세 조회 10:00:02'));
   assert.ok(await p.evaluate(()=>document.querySelector('#market-temp').__mtm.quotes.every(q=>q.changeRate===2)),'먼저 그린 표본도 새 값으로 바뀐다');
   const option=await p.locator('[data-mtm-category] option').nth(1).getAttribute('value');
   await p.locator('[data-mtm-category]').selectOption(option);
   await p.waitForFunction(()=>!document.querySelector('#market-temp').__mtm.loading);
   assert.equal((await p.evaluate(()=>calls)).quotes,0,'분야를 눌러도 다시 조회하지 않는다');
  }else assert.ok(calls.quotes>=3,'실패하면 기존 조회로 돌아간다');
  await p.close();
 }
 await b.close();console.log('test_market_map_snapshot ok');
})().catch(e=>{console.error(e);process.exit(1);});
