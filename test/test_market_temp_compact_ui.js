const fs=require('fs'),path=require('path'),assert=require('node:assert/strict');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const raw=fs.readFileSync('js/market-temp.js','utf8');
const cut=raw.lastIndexOf("  if (document.readyState === 'loading') {");
const script=(raw.slice(0,cut)+'})(window);').replace('global.MarketTemp = MarketTemp;','global.MarketTemp = MarketTemp; global.compactQA={buildCard,renderDayFlow_,extrasBlock_,renderSectorFlow_};');
const shell=fs.readFileSync('js/skin-shell.js','utf8');const ui='/* NineUI:'+shell.split('/* NineUI:')[1].split('/* End NineUI */')[0];
(async()=>{
 const browser=await chromium.launch({channel:'msedge',headless:true});
 for(const width of [1280,390,320])for(const dark of [false,true]){
  const page=await browser.newPage({viewport:{width,height:1000}}),errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.setContent('<html class="'+(dark?'dark':'')+'"><style>*{box-sizing:border-box}body{margin:16px}:root{--font-ui:Arial;--font-serif:Georgia;--ui-card-padding:14px;--ui-card-surface:#fff;--ui-border:#e6e6e6;--ui-section-gap:14px;--text-main:#273332;--text-sub:#69747c;--num-up:#c75c58;--num-down:#527eb6;--ui-radius-card:14px;--dk-card:#1a1b1d;--dk-text:#eee;--dk-sub:#bbb;--dk-hover:#26282b;--dk-line:#454545}.dark body{background:#111;color:#eee}</style><div id="market-temp"></div></html>');
  await page.addStyleTag({content:fs.readFileSync('css/market-temp.css','utf8')});
  await page.addStyleTag({content:fs.readFileSync('css/home-sector-rotation.css','utf8')});
  await page.route('**/css/home-sector-rotation.css*',r=>r.abort());
  await page.addScriptTag({content:ui});await page.addScriptTag({content:script});
  await page.evaluate(()=>{
   window.NineHttp={json:async()=>({data:{history:[]}})};
   document.querySelector('#market-temp').innerHTML=compactQA.buildCard({temp:50,components:{},closeOverview:{market:{asOf:'2026-12-04',markets:{KOSPI:{},KOSDAQ:{}}}}});
   document.querySelector('[data-market-extras]').innerHTML=compactQA.extrasBlock_({},[],{},null,'');
   compactQA.renderSectorFlow_(document.querySelector('[data-sector-flow]'),['반도체 장비','반도체 설계·IP','PCB·기판'].map((industry,i)=>({industry,trade_amount:1e12/(i+1),avg_change_rate:-i,stocks:[]})));
   document.querySelector('[data-mt-close-overview]').insertAdjacentHTML('beforebegin',compactQA.renderDayFlow_({date:'2026-12-04',intervalMinutes:15,rows:[]}));
   window.NineHttp={json:async url=>{const period=Number(new URL(url).searchParams.get('period')||5),p={available:true,date:'2026-12-04',final:true,period,referencePeriod:Math.max(20,period*2),neutral:[]};['emerging','leading','weakening','lagging'].forEach((k,i)=>p[k]=[{sector:['반도체 장비','로봇','자동차','소프트웨어'][i],rank:i+1,rankChange5d:2,rotationScore:70,phase:k.toUpperCase(),periodRelative:1,referenceRelative:2}]);return {data:p};}};
  });
  await page.addScriptTag({content:fs.readFileSync('js/home-sector-rotation.js','utf8')});await page.evaluate(()=>HomeSectorRotation.mount(document.querySelector('[data-home-sector-rotation]')));
  await page.waitForSelector('[data-hsr-period="40"]');
  const order=await page.evaluate(()=>['.mt-dawn','.mt-temperature-actions','.mt-front-page','.mt-day-flow','[data-mt-close-overview]','.mt-rot-wrap'].map(s=>document.querySelector(s).getBoundingClientRect().top));
  assert(order.every((v,i)=>!i||v>=order[i-1]),order.join(','));
  assert.equal(await page.locator('.mt-cx-scan,.mt-close-scan,.hsr-map').count(),0);
  assert(!(await page.locator('[data-mt-close-overview]').innerText()).includes('검색기 포착'));
  assert.equal(await page.locator('.hsr-phase-icon svg').count(),4);
  const columns=await page.locator('.mt-front-page > .mt-card').evaluateAll(a=>a.map(n=>{const b=n.getBoundingClientRect();return {x:b.x,y:b.y,width:b.width};}));
  if(width>760){assert.equal(columns.length,2);assert(Math.abs(columns[0].y-columns[1].y)<2);assert(Math.abs(columns[0].width-columns[1].width)<2);}
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  assert((await page.locator('[data-mt-history-open]').evaluate(n=>getComputedStyle(n).fontFamily)).includes('Georgia'));
  assert((await page.locator('.mt-close-card').evaluateAll(ns=>ns.every(n=>getComputedStyle(n).boxShadow==='none'))));
  await page.locator('[data-hsr-period="40"]').click();await page.waitForFunction(()=>document.querySelector('[data-hsr-period="40"]').getAttribute('aria-pressed')==='true');
  assert.deepEqual(errors,[]);
  if(process.env.COMPACT_QA_DIR)await page.screenshot({path:path.join(process.env.COMPACT_QA_DIR,'compact-'+width+'-'+(dark?'dark':'light')+'.png'),fullPage:true});
  await page.close();
 }
 await browser.close();console.log('Compact section order, no scanners/matrix, paired columns, title font, no shadow, periods, mobile/dark PASS');
})().catch(e=>{console.error(e);process.exit(1);});
