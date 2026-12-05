const fs=require('fs'),path=require('path'),assert=require('node:assert/strict');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const raw=fs.readFileSync('js/market-temp.js','utf8');
const cut=raw.lastIndexOf("  if (document.readyState === 'loading') {");
const script=(raw.slice(0,cut)+'})(window);').replace('global.MarketTemp = MarketTemp;','global.MarketTemp = MarketTemp; global.compactQA={buildCard,renderDayFlow_,extrasBlock_,renderSectorFlow_,wireCloseHistory_};');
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
   window.__calls=[];
   window.NineHttp={json:async url=>{
    __calls.push(url);if(!url.includes('sector-rotation'))return {data:{history:[]}};
    const u=new URL(url),period=Number(u.searchParams.get('period')||5),day=u.searchParams.get('date');
    const out={available:true,date:day||'2026-12-04',requestedDate:day,final:true,period,referencePeriod:Math.max(20,period*2),neutral:[]};
    ['emerging','leading','weakening','lagging'].forEach((k,i)=>out[k]=[{sector:(day?'과거':'현재')+['반도체 장비','로봇','자동차','소프트웨어'][i],rank:i+1,rankChange5d:2,rotationScore:70,phase:k.toUpperCase(),rs5:i-1,rs20:i-2,periodRelative:i-1,referenceRelative:i-2}]);return {data:out};
   }};
   window.NineAPI={data:async url=>{
    __calls.push(url);const day=new URL(url).searchParams.get('date');
    if(url.includes('morning-briefing'))return {today:day,briefing:{targetDate:day,targetLabel:day,status:'final',firstConfirmedAt:day+' 07:00:05',revision:0,snapshot:{usSessionDate:'20261202',inputs:Object.fromEntries(['spx','nas','dji','sox','vix','fx'].map((k,i)=>[k,{pct:i-2,date:'20261202'}])),night:{included:true,gapPct:0.88,sessionDate:'20261202'},signal:{tone:'flat',zsum:0,model:7,bucket:{key:'flat',label:'방향 모름',n:41,span:'최근 232일',gap:'시초 상승 60%',close:'상승 마감 55%'}}}}};
    const values=(label,n=3)=>Array.from({length:n},(_,i)=>[123,-45.67,null][i%3]).map((value,i)=>({label:label+(i?' '+(i+1):''),value,unit:label.includes('순매수')?'억원':'원',date:day,source:'선택일 저장값'}));
    return {asOf:day,closeOverview:{market:{asOf:day,markets:{KOSPI:{},KOSDAQ:{}}}},dayFlow:{date:day,rows:[]},historySections:{date:day,glance:values('과거 코스피'),commodities:values('과거 금'),crypto:values('과거 테더'),sentiment:values('과거 외국인 순매수',9),sectorRanks:[{rank:1,industry:'과거 저장 업종'}],sectorClassification:'기록 분류'}};
   }};
   document.querySelector('#market-temp').innerHTML=compactQA.buildCard({temp:50,components:{},closeOverview:{market:{asOf:'2026-12-04',markets:{KOSPI:{},KOSDAQ:{}}}}});
   document.querySelector('[data-market-extras]').innerHTML=compactQA.extrasBlock_({},[],{},null,'');
   compactQA.renderSectorFlow_(document.querySelector('[data-sector-flow]'),[{industry:'현재 업종',trade_amount:1e12,avg_change_rate:1,stocks:[]}]);
   document.querySelector('[data-mt-close-overview]').insertAdjacentHTML('beforebegin',compactQA.renderDayFlow_({date:'2026-12-04',rows:[]}));
  });
  await page.addScriptTag({content:fs.readFileSync('js/home-sector-rotation.js','utf8')});
  assert.equal(await page.locator('[data-mt-history-open]').count(),0,'history menu removed from production page');
  await page.evaluate(()=>{const root=document.querySelector('#market-temp');HomeSectorRotation.mount(root.querySelector('[data-home-sector-rotation]'));compactQA.wireCloseHistory_(root,()=>({}));root.insertAdjacentHTML('afterbegin','<button class="mt-history-title" data-mt-history-open>helper test only</button>');compactQA.wireCloseHistory_(root,()=>({market:{asOf:'2026-12-04'}}));});
  await page.waitForSelector('.hsr-map svg');
  const main=page.locator('.mt-wrap > .mt-rot-wrap'),mainBefore=await main.innerHTML();
  assert((await page.locator('[data-mt-close-overview]').innerText()).includes('검색기 포착'));
  assert.equal(await page.locator('[data-hot-theme], [data-market-checkpoint], .mt-market-intro').count(),3,'main sections restored');
  await page.evaluate(()=>document.querySelector('#mt-close-history-date').value='2026-12-03');await page.locator('[data-mt-history-open]').click();
  const dialog=page.locator('[data-mt-history-dialog]');await dialog.locator('[data-hsr-period="40"]').waitFor();
  const order=await dialog.evaluate(d=>['[data-mt-history-brief]','[data-mt-history-cards] > section','.mt-history-pair','.mt-day-flow','.mt-close-overview','.mt-rot-wrap'].map(s=>d.querySelector(s).getBoundingClientRect().top));
  assert(order.every((v,i)=>!i||v>=order[i-1]),order.join(','));
  assert.equal(await dialog.locator('.hsr-map').count(),0,'only history excludes matrix');
  const briefTiles=await dialog.locator('.mt-tm-why > li').evaluateAll(ns=>ns.map(n=>{const r=n.getBoundingClientRect();return {x:r.x,y:r.y};}));
  assert.equal(briefTiles.length,6);
  if(width>760){assert.equal(briefTiles[0].y,briefTiles[2].y);assert(briefTiles[3].y>briefTiles[0].y);assert.equal(briefTiles[3].y,briefTiles[5].y);}
  else {assert.equal(briefTiles[0].y,briefTiles[1].y);assert(briefTiles[2].y>briefTiles[0].y);}
  assert.equal(await dialog.locator('.mt-history-metric').count(),18);
  assert.equal(await dialog.locator('.mt-history-metric.is-missing').count(),6);
  assert.equal(await dialog.locator('.mt-history-metric.is-positive').count(),3);
  assert.equal(await dialog.locator('.mt-history-metric.is-negative').count(),3);
  assert.equal(await dialog.locator('.mt-history-rank-number').count(),1);
  assert(!(await dialog.innerHTML()).includes('undefined'));

  assert(!(await dialog.innerText()).includes('검색기 포착'));
  assert((await dialog.innerText()).includes('과거 저장 업종'));
  assert(!(await dialog.innerText()).includes('현재 업종'));
  await dialog.locator('[data-hsr-period="20"]').click();await page.waitForFunction(()=>document.querySelector('dialog [data-hsr-period="20"]').getAttribute('aria-pressed')==='true');
  assert(await page.evaluate(()=>__calls.some(u=>u.includes('period=20&date=2026-12-03'))&&!__calls.some(u=>u.includes('/trend?'))));
  assert.equal(await main.innerHTML(),mainBefore,'history selection cannot mutate live rotation');
  assert(await dialog.evaluate(d=>d.scrollWidth<=d.clientWidth+1),'history dialog no horizontal overflow');
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  assert((await page.locator('[data-mt-history-open]').evaluate(n=>getComputedStyle(n).fontFamily)).includes('Georgia'));
  assert.deepEqual(errors,[]);
  await dialog.evaluate(d=>d.scrollTop=0);
  if(process.env.COMPACT_QA_DIR)await page.screenshot({path:path.join(process.env.COMPACT_QA_DIR,'history-scope-'+width+'-'+(dark?'dark':'light')+'.png'),fullPage:true});
  await dialog.locator('[data-mt-history-close]').click();assert.equal(await main.innerHTML(),mainBefore);
  await page.close();
 }
 await browser.close();console.log('Live history menu removed; retained archive helper regression and independent rotation, mobile/dark PASS');
})().catch(e=>{console.error(e);process.exit(1);});
