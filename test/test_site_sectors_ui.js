// Actual source classification and names; quote/RS fixtures are synthetic.
'use strict';
const fs=require('fs'),path=require('path'),assert=require('node:assert/strict');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
(async()=>{
 const browser=await chromium.launch({channel:'msedge',headless:true});
 for(const width of [1280,390,320]){
  const p=await browser.newPage({viewport:{width,height:900}});
  const errors=[];p.on('pageerror',e=>errors.push(e.message));
  await p.setContent('<style>*{box-sizing:border-box}:root{--font-title:serif;--font-ui:Arial}</style><div id="market-temp"></div>');
  for(const file of ['style.css','css/market-map.css'])await p.addStyleTag({content:fs.readFileSync(file,'utf8')});
  await p.addScriptTag({content:fs.readFileSync('data/site-sector-map.js','utf8')});
  await p.evaluate(()=>{
   window.NineUI={escapeHtml:s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))};
   window.NineAccess={isAdmin:()=>true};window.KRX_MAP={};window.SECTOR_MAP={};window.COMPANY_PROFILES={companies:{}};
   window.NineAPI={vmUrl:'https://example.test',domesticQuotes:async codes=>codes.map(code=>({code,price:10000,changeRate:-1,market:'KOSPI',marketCap:1e12})),
    data:async url=>{const codes=new URL(url).searchParams.get('codes').split(',');return {benchmarks:{KOSPI:{asOf:'2026-12-04',base1m:'2026-11-04',base1y:'2025-12-04',index1m:0,index1y:0}},prices:Object.fromEntries(codes.map(c=>[c,{'2026-12-04':100,'2026-11-04':100,'2025-12-04':100}]))};}};
  });
  for(const file of ['js/market-map-graph.js','js/market-map.js'])await p.addScriptTag({content:fs.readFileSync(file,'utf8')});
  await p.evaluate(()=>MarketMap.init(document.querySelector('#market-temp'),KRICS_MAP));
  await p.waitForFunction(()=>{const s=document.querySelector('#market-temp').__mtm;return !s.loading&&!s.taxonomyLoading;});
  assert.equal(await p.locator('[data-mtm-mode]').inputValue(),'wics');
  assert((await p.locator('.mtm-graph').boundingBox()).height>=(width>720?740:520),'taller relationship map');
  await p.locator('[data-mtm-view="scatter"]').click();
  assert((await p.locator('.mtm-chart svg').getAttribute('viewBox')).endsWith('1000 700'),'taller market matrix');
  assert.equal(await p.evaluate(()=>document.querySelector('#market-temp').__mtm.candidates.length), await p.evaluate(()=>Object.values(KRICS_MAP).filter(r=>!/(?:ETN|스팩|SPAC)/i.test(r.name)).length));
  assert.equal(await p.locator('[data-mtm-category] option').count(),await p.evaluate(()=>SITE_SECTOR_META.groups+1));
  assert(!(await p.locator('#market-temp').innerText()).includes('사업분류 미등록'));
  await p.locator('[data-mtm-category]').selectOption(JSON.stringify(['2차전지','2차전지']));
  await p.waitForFunction(()=>!document.querySelector('#market-temp').__mtm.loading);
  assert((await p.locator('#market-temp').innerText()).includes('2차전지'));
  assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  if(process.env.MAP_SCREENSHOT_DIR)await p.screenshot({path:path.join(process.env.MAP_SCREENSHOT_DIR,'site-sector-map-'+width+'.png'),fullPage:true});
  assert.deepEqual(errors,[]);
  await p.close();
 }
 await browser.close();console.log('Actual shared business-sector names / 59 groups, default classification, drilldown, no overflow or page errors PASS (1280/390/320)');
})().catch(e=>{console.error(e);process.exit(1);});
