// Visual regression with explicitly synthetic session observations and returns.
const fs=require('fs'),path=require('path'),assert=require('node:assert/strict');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
(async()=>{
 const browser=await chromium.launch({channel:process.env.PW_CHANNEL||'msedge',headless:true});
 for(const width of [1280,390,320])for(const dark of [false,true]){
  const page=await browser.newPage({viewport:{width,height:1000}}),errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/css/home-sector-rotation.css*',route=>route.fulfill({contentType:'text/css',body:fs.readFileSync('css/home-sector-rotation.css','utf8')}));
  await page.route('https://example.test/**',route=>route.fulfill({contentType:'text/html',body:'<html class="'+(dark?'dark':'')+'"><body><main id="preview"></main></body></html>'}));
  await page.goto('https://example.test/');
  for(const file of ['style.css','css/ui-spacing.css','css/ui-system.css','css/soft-ui.css','css/market-temp.css','css/home-sector-rotation.css'])await page.addStyleTag({content:fs.readFileSync(file,'utf8')});
  const shell=fs.readFileSync('js/skin-shell.js','utf8');
  for(const name of ['NineHttp','NineUI','NineAPI'])await page.addScriptTag({content:'/* '+name+':'+shell.split('/* '+name+':')[1].split('/* End '+name+' */')[0]});
  await page.addScriptTag({content:fs.readFileSync('js/market-temp.js','utf8').replace('global.MarketTemp = MarketTemp;','global.MarketTemp = MarketTemp; global.RedesignTest={renderDayFlow_,renderUsSectors_};')});
  await page.evaluate(()=>{
   const rows=[{time:'11:00',observedAt:'2026-12-07T11:02:00+09:00',breadth:{total:{up:55,down:45,total:100}},investors:{KOSPI:{foreign:250,institution:-100}}},
    {time:'11:15',observedAt:'2026-12-07T11:16:00+09:00',breadth:{total:{up:35,down:65,total:100}},investors:{KOSPI:{foreign:-450,institution:-200,observedAt:'2026-12-07T11:16:30+09:00'}}}];
   const names=['기술','커뮤니케이션','임의소비재','금융','헬스케어','산업재','에너지','필수소비재','소재','유틸리티','부동산'];
   const us={available:true,date:'2026-12-04',final:true,leading:names.map((sector,i)=>({sector,ticker:'XL'+i,return1d:2-i*.4}))};
   const labels=['2차전지','원자력·발전설비','조선','방산'];
   const rotation={available:true,date:'2026-12-04',final:true};
   ['emerging','leading','weakening','lagging'].forEach((phase,i)=>rotation[phase]=[{sector:labels[i],phase:phase.toUpperCase(),rank:i+1,rankChange5d:2-i,rs5:2-i,rs20:4-i}]);
   rotation.map=labels.map((sector,i)=>({sector,x:4-i*2,y:3-i*2,phase:['EMERGING','LEADING','WEAKENING','LAGGING'][i]}));
   NineHttp.json=async()=>({data:rotation});
   document.querySelector('#preview').innerHTML='<div id="market-temp" style="max-width:1200px;margin:auto;padding:12px">'
     +'<section class="mt-card" style="padding:16px">'+RedesignTest.renderUsSectors_(us)+'</section>'
     +RedesignTest.renderDayFlow_({date:'2026-12-07',rows})
     +'<div class="mt-rot-wrap"><section class="home-sector-rotation" data-home-sector-rotation data-hsr-chart="1"></section></div></div>';
  });
  await page.addScriptTag({content:fs.readFileSync('js/home-sector-rotation.js','utf8')});
  await page.evaluate(()=>HomeSectorRotation.mount(document.querySelector('[data-home-sector-rotation]')));
  await page.waitForSelector('.hsr-grid');
  // 2026-12-07: 로그 대신 처음→지금 요약 한 줄 + 접힌 숫자 표
  const flowText=await page.locator('.mt-df-visual').innerText();
  assert(flowText.includes('35%')&&flowText.includes('시작 55%')&&flowText.includes('-450억')&&flowText.includes('11:15 매도 전환'),flowText);
  assert(flowText.includes('11:16 관측'),'현재 값의 원본 관측 시각 표시: '+flowText);
  assert.equal(await page.locator('.mt-day-flow tbody tr').count(),2);
  assert.equal(await page.locator('.mt-day-flow li').count(),0);
  assert(!(await page.locator('#market-temp').innerText()).includes('오늘 신규 진입'));
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  assert(await page.locator('.mt-day-flow').evaluate(e=>parseFloat(getComputedStyle(e).paddingLeft)>=14));
  const tracks=await page.locator('.mt-us-sec-track').evaluateAll(es=>es.map(e=>e.getBoundingClientRect().width));
  assert(tracks.every(n=>n<=91));
  await page.locator('.hsr-item').first().click();
  assert(await page.locator('[data-hsr-detail]').isVisible());
  assert.deepEqual(errors,[]);
  if(process.env.MAP_SCREENSHOT_DIR)await page.screenshot({path:path.join(process.env.MAP_SCREENSHOT_DIR,'briefing-redesign-'+width+'-'+(dark?'dark':'light')+'.png'),fullPage:true});
  await page.close();
 }
 await browser.close();console.log('Briefing redesign: 15m changes, US tracks <=90px, rotation detail, no overflow/page errors (1280/390/320, light/dark) PASS');
})().catch(e=>{console.error(e);process.exit(1)});
