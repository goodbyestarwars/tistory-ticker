'use strict';
const fs=require('fs'),path=require('path'),assert=require('node:assert/strict');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
(async()=>{
 const browser=await chromium.launch({channel:process.env.NINEPAY_QA_CHANNEL||'msedge',headless:true});
 for(const width of [1280,390,320])for(const dark of [false,true]){
  const p=await browser.newPage({viewport:{width,height:1000}}),errors=[];
  p.on('pageerror',e=>errors.push(e.message));
  await p.setContent('<html class="'+(dark?'dark':'')+'"><style>*{box-sizing:border-box}body{margin:16px;background:var(--ui-card-surface);color:var(--text-main)}:root{--font-ui:Arial;--text-main:#273332;--text-sub:#69747c;--num-up:#c75c58;--num-down:#527eb6;--ui-card-padding:16px;--ui-border:#ece8e1;--ui-radius-card:16px;--ui-card-surface:#fff;--dk-card:#1a1b1d;--dk-text:#eee;--dk-sub:#bbb;--dk-hover:#26282b;--dk-line:#454545}.dark body{background:#111;color:#eee}</style><section class="home-sector-rotation" data-hsr-chart="1" hidden></section></html>');
  await p.addStyleTag({content:fs.readFileSync('css/home-sector-rotation.css','utf8')});
  await p.route('**/css/home-sector-rotation.css*',r=>r.abort());
  await p.evaluate(()=>{
   window.NineUI={escapeHtml:s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])),signedPercent:(v,o)=>v==null?'-':(v>0?'+':'')+Number(v).toFixed(o.digits)+'%'};
   const phases=['EMERGING','LEADING','WEAKENING','LAGGING'];
   const payload={available:true,date:'2026-12-04',final:true,neutral:[]};
   phases.forEach((phase,n)=>payload[phase.toLowerCase()]=['2차전지','반도체','자동차부품'].map((s,i)=>({sector:s+' '+n,phase,rank:n*3+i+1,rankChange5d:n-1,rs20:(n%2?1:-1)*(i+1),rs5:(n<2?1:-1)*(i+1),breadthUpRatio:.5,breadthAboveMA20:.5,tradingValueRatio:1.2})));
   window.NineHttp={json:async url=>url.includes('/sector-rotation/')?{leaders:[]} : payload};
  });
  await p.addScriptTag({content:fs.readFileSync('js/home-sector-rotation.js','utf8')});
  await p.evaluate(()=>HomeSectorRotation.mount(document.querySelector('section')));
  await p.waitForSelector('.hsr-map svg');
  assert.equal(await p.locator('.hsr-phase-icon svg').count(),4);
  assert.deepEqual(await p.locator('.hsr-phase').allTextContents(),['유입','주도','둔화','이탈']);
  const visual=await p.locator('.hsr-visual').boundingBox(),grid=await p.locator('.hsr-grid').boundingBox();
  if(width>760)assert(grid.x>=visual.x+visual.width,'four phase icons to the right of chart');
  else assert(grid.y>=visual.y+visual.height,'mobile stacks chart and 2x2 phase icons');
  const tiles=await p.locator('.hsr-col').evaluateAll(nodes=>nodes.map(n=>({x:n.offsetLeft,y:n.offsetTop})));
  assert(tiles[0].x<tiles[1].x&&tiles[0].y===tiles[1].y&&tiles[2].y>tiles[0].y,'2x2 phases');
  assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  await p.locator('.hsr-item').first().click();assert(await p.locator('[data-hsr-detail]').isVisible());
  await p.locator('.hsr-close').click();assert(await p.locator('[data-hsr-detail]').isHidden());
  await p.locator('.hsr-pt').first().focus();await p.keyboard.press('Enter');assert(await p.locator('[data-hsr-detail]').isVisible());
  if(process.env.ROTATION_QA_DIR)await p.screenshot({path:path.join(process.env.ROTATION_QA_DIR,'rotation-'+width+'-'+(dark?'dark':'light')+'.png'),fullPage:true});
  assert.deepEqual(errors,[]);await p.close();
 }
 await browser.close();console.log('Rotation chart-left / four icons-right; mobile 2x2; detail and keyboard; light/dark 1280/390/320 PASS');
})().catch(e=>{console.error(e);process.exit(1);});
