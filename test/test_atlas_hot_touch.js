const assert=require('node:assert/strict');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
(async()=>{
 const browser=await chromium.launch({channel:'msedge',headless:true});
 try{
 const p=await browser.newPage({viewport:{width:390,height:844},hasTouch:true,isMobile:true});
 p.on('pageerror',err=>console.error(err.message));
 await p.route('https://**/*',r=>r.abort());
 await p.setContent('<meta name="viewport" content="width=device-width,initial-scale=1"><div id="rank"></div><div id="market-temp"></div>');
 await p.addStyleTag({path:'css/market-map.css'});
 await p.evaluate(()=>{
  window.NineUI={escapeHtml:s=>String(s),number:String,signedPercent:n=>String(n)};
  window.NineHttp={json:async()=>({})};window.NineAPI={vmUrl:'https://example.test',domesticQuotes:async()=>[],data:async()=>({})};
  window.KRX_MAP={};window.SECTOR_MAP={};window.COMPANY_PROFILES={companies:{}};
 });
 for(const path of ['data/site-sector-map.js','js/market-temp.js','js/market-map-graph.js','js/market-map.js'])await p.addScriptTag({path});
 const results=await p.evaluate(async()=>{
  const row={industry:'항공운송',trade_amount:230,avg_change_rate:3.97,stocks:[],flow_multiple:.1,amount_rank:13};
  const rows=Array.from({length:10},(_,i)=>({...row,industry:'업종'+i,trade_amount:600-i}));
  NineHttp.json=async()=>({classification:{version:'familiar-v3'},rows,hotSector:row});
  const hot=await NineHotSector.load();
  MarketTemp.renderSectorFlow(document.querySelector('#rank'),rows,hot);
  const cells=[...document.querySelectorAll('#rank .mt-sf-row')];
  const mapped=NineHotSector.relatedIndustry(row.industry,KRICS_MAP);

  window.el=document.querySelector('#market-temp');
  MarketMap.init(el,Object.fromEntries(Object.entries(KRICS_MAP).filter(([k,v])=>v.industry==='항공운송')));
  return [cells.length,cells.at(-1).querySelector('.mt-sf-rank').textContent,!!cells.at(-1).querySelector('.mt-sf-hot'),mapped];
 });
 assert.deepEqual(results,[11,'13',true,'항공사']);
 await p.waitForFunction(()=>el.__mtm.graph&&el.__mtm.hot==='항공사'&&!el.__mtm.taxonomyLoading,null,{timeout:5000});
 assert(await p.evaluate(()=>el.__mtm.graph.snapshot().nodes.some(n=>n.name==='🔥 운송·물류')));
 assert(await p.locator('[data-mtm-category]').innerText().then(t=>t.includes('오늘 HOT')));
 await p.locator('[data-mtm-hot]').tap();
 assert.equal(await p.evaluate(()=>el.__mtm.industry),'항공사');
 const cd=await p.context().newCDPSession(p);
 async function gesture(selector,pinch){
  const node=p.locator(selector);await node.evaluate(el=>el.scrollIntoView({block:'center'}));
  const b=await node.boundingBox(),x=b.x+Math.min(b.width,360)/2,y=b.y+b.height/2;
  for(let i=0;i<=6;i++){
   const pts=pinch?[{x:x-30-i*10,y},{x:x+30+i*10,y}]:[{x:x-i*14,y}];
   await cd.send('Input.dispatchTouchEvent',{type:i?'touchMove':'touchStart',touchPoints:pts});
  }
  await cd.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
 }
 await gesture('canvas',true);
 assert(await p.evaluate(()=>el.__mtm.graph.snapshot().zoom>100));
 const before=await p.evaluate(()=>el.__mtm.graph.worldToScreen('g:항공사'));
 await gesture('canvas',false);
 const after=await p.evaluate(()=>el.__mtm.graph.worldToScreen('g:항공사'));
 assert(after.x<before.x-45);
 await p.locator('[data-mtm-view="scatter"]').click();
 await p.waitForSelector('[data-mtm-chart] svg',{timeout:2500});await gesture('[data-mtm-chart]',true);
 assert(await p.evaluate(()=>el.__mtm.zoom>1));
 await gesture('[data-mtm-chart]',false);
 assert(await p.evaluate(()=>el.querySelector('[data-mtm-chart]').scrollLeft>0||el.__mtm.viewX>0));
 await p.evaluate(()=>{
   const mount=document.createElement('section');
   mount.setAttribute('data-hsr-chart','1');mount.className='home-sector-rotation';document.body.appendChild(mount);
   window.NineHttp.json=async()=>({available:true,date:'2026-12-15',final:true,
     neutral:[{sector:'항공사',phase:'NEUTRAL',rs5:1,rs20:2},{sector:'가',phase:'NEUTRAL',rs5:-2,rs20:3},{sector:'나',phase:'NEUTRAL',rs5:3,rs20:-3}],leading:[],weakening:[],emerging:[],lagging:[]});
 });
 await p.addScriptTag({path:'js/home-sector-rotation.js'});
 await p.evaluate(()=>HomeSectorRotation.mount(document.querySelector('section.home-sector-rotation')));
 await p.waitForSelector('.hsr-pt.is-hot[data-sector="항공사"]',{timeout:3000});
 assert((await p.locator('.hsr-map-note').textContent()).includes('항공운송'));
 console.log('PASS: rank 13, aviation crosswalk, HOT tap, mobile pinch and drag in both views');
 }finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1});
