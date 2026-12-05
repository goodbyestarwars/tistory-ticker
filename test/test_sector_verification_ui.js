'use strict';
const fs=require('fs'),assert=require('node:assert/strict');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
(async()=>{
 const browser=await chromium.launch({channel:'msedge',headless:true});
 for(const width of [1280,390])for(const dark of [false,true]){
  const p=await browser.newPage({viewport:{width,height:900}}),errors=[];
  p.on('pageerror',e=>errors.push(e.message));
  await p.setContent('<div id="market-temp"><div id="panel"></div></div>');
  await p.addStyleTag({content:fs.readFileSync('css/us-market-heatmap.css','utf8')});
  await p.addScriptTag({content:fs.readFileSync('data/site-sector-map.js','utf8')});
  await p.evaluate(dark=>{
   document.documentElement.classList.toggle('dark',dark);
   window.NineAccess={isAdmin:()=>false};
   window.NineAPI={industryMap:async()=>window.KRICS_MAP};
   window.NineHttp={json:async()=>({rows:['078930','289930','005930'].map((code,i)=>({code,name:KRICS_MAP[code].name,sector:'old',market_cap:100000/(i+1),price:50000,change_rate:i-1}))})};
  },dark);
  await p.addScriptTag({content:fs.readFileSync('js/us-market-heatmap.js','utf8')});
  await p.evaluate(()=>NineUsHeatmap.init(document.querySelector('#panel'),'kospi'));
  await p.waitForSelector('.uh-tile');
  assert.equal(await p.getByRole('button',{name:'지주·복합기업',exact:true}).count(),1);
  assert.equal(await p.getByRole('button',{name:'반도체 제조',exact:true}).count(),1);
  await p.locator('a.uh-tile[href*="005930"]').hover();
  await p.waitForSelector('[data-uh-tip]:not([hidden])');
  assert((await p.locator('[data-uh-tip]').innerText()).includes('잠정 분류'));
  const tip=await p.locator('[data-uh-tip]').boundingBox();
  assert(tip.x>=0&&tip.x+tip.width<=width+1);
  await p.getByRole('button',{name:'지주·복합기업',exact:true}).click();
  assert.equal(await p.locator('.uh-tile').count(),1);
  await p.keyboard.press('Escape');
  assert.equal(await p.locator('.uh-tile').count(),3);
  assert.deepEqual(errors,[]);
  await p.close();
 }
 await browser.close();console.log('Shared verified sectors / provisional quote card / sector focus and reset PASS (PC/mobile, light/dark)');
})().catch(error=>{console.error(error);process.exit(1);});
