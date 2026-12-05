'use strict';
const fs=require('fs'),path=require('path'),assert=require('node:assert/strict');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const raw=fs.readFileSync('js/market-temp.js','utf8');
const cut=raw.lastIndexOf("  if (document.readyState === 'loading') {");
const script=(raw.slice(0,cut)+'})(window);').replace('global.MarketTemp = MarketTemp;','global.MarketTemp = MarketTemp; global.historyQA={wireCloseHistory_,loadSectorFlow_,loadCommonSectorFlow_,commonSectorRows_,renderHistoryTrend_};');
const shell=fs.readFileSync('js/skin-shell.js','utf8');
const ui='/* NineUI:'+shell.split('/* NineUI:')[1].split('/* End NineUI */')[0];
const points=[1,2,3,4].map((d,i)=>({date:'2026-12-0'+d,score:50-i*5,markets:Object.fromEntries(['KOSPI','KOSDAQ'].map(m=>[m,{close:[100,110,105,90][i],indexed:[100,110,105,90][i],dailyChangePct:i?[-1,10,-4.55,-14.29][i]:null,upRatio:70-i*10,foreignNet:i<3?100:-200}]))}));
const fixture={startDate:'2026-12-01',endDate:'2026-12-05',calendarDays:5,tradingDays:4,observedSessions:4,lastConfirmedDate:'2026-12-04',points,
 summary:Object.fromEntries(['KOSPI','KOSDAQ'].map(m=>[m,{baseDate:'2026-12-01',lastDate:'2026-12-04',startClose:100,lastClose:90,periodChangePct:-10,peakDate:'2026-12-02',drawdownFromPeakPct:-18.18}])),
 briefing:[{kind:'index',text:'코스피는 선택일 종가 대비 하락했습니다.'},{kind:'flow-turn',text:'12-04 외국인 순매도 전환.'}],note:'저장 확정값만 표시합니다.'};
const payload=process.env.TREND_REAL_PAYLOAD?JSON.parse(fs.readFileSync(process.env.TREND_REAL_PAYLOAD,'utf8')):fixture;
(async()=>{
 const browser=await chromium.launch({channel:process.env.NINEPAY_QA_CHANNEL||'msedge',headless:true});
 for(const width of [1280,390,320])for(const dark of [false,true]){
  const p=await browser.newPage({viewport:{width,height:1000}}),errors=[];p.on('pageerror',e=>errors.push(e.message));
  await p.setContent('<html class="'+(dark?'dark':'')+'"><style>*{box-sizing:border-box}body{margin:16px;font-family:Arial}:root{--font-ui:Arial;--ui-card-padding:14px;--ui-card-surface:#fff;--ui-border:#dedede;--text-main:#273332;--text-sub:#69747c;--pulse-sub:#69747c;--num-up:#c75c58;--num-down:#527eb6;--ui-accent:#075759;--dk-card:#1a1b1d;--dk-text:#eee;--dk-sub:#bbb;--dk-hover:#26282b;--dk-line:#454545}.dark body{background:#111;color:#eee}</style><div id="market-temp"><span data-hot-theme></span><div data-sector-flow></div><button data-mt-history-open>과거 / 현재 추이 보기</button><dialog class="mt-close-dialog" data-mt-history-dialog><div class="mt-close-dialog-head"><h2>증시온도 과거 / 현재 추이 보기</h2><button data-mt-history-close>닫기</button></div><form class="mt-close-history-form"><label>시작일 <input type="date" required value="2026-12-01"></label><button type="submit">조회</button></form><p class="mt-close-history-status" data-mt-history-status role="status"></p><div class="mt-trend-content" data-mt-history-cards></div><div class="mt-history-brief" data-mt-history-brief></div></dialog></div></html>');
  await p.addStyleTag({content:fs.readFileSync('css/market-temp.css','utf8')});await p.addScriptTag({content:ui});
  await p.evaluate(payload=>{
   window.__qaCalls=[];
   window.NineHttp={json:async url=>{
    __qaCalls.push(url);
    if(url.includes('/industry-flow'))return {data:{classification:{version:window.__qaWrongVersion?'old':'familiar-v1'},updatedAt:'2026-12-04 16:00:00',previousDate:'2026-12-03',previousRanks:{'반도체':2,'자동차부품':1},rows:[{industry:'반도체',trade_amount:1e12,avg_change_rate:-1,stocks:[]},{industry:'자동차부품',trade_amount:2e11,avg_change_rate:2,stocks:[]}]}};
    if(url.includes('/theme-flow'))return {data:{rows:[{industry:'전자결제',trade_amount:1e11,avg_change_rate:1,stocks:[]}]}};
    if(url.includes('/money-picks'))return {data:{history:[]}};
    throw Error('unexpected URL '+url);
   }};
   window.NineAPI={domesticQuotes:async()=>[],data:async url=>{__qaCalls.push(url);return url.includes('/trend?')?payload:{briefing:null};}};
  },payload);
  await p.addScriptTag({content:script});
  await p.evaluate(async()=>{await historyQA.loadSectorFlow_(document.querySelector('#market-temp'));historyQA.wireCloseHistory_(document.querySelector('#market-temp'),()=>({}));});
  assert((await p.locator('.mt-sf-grid').innerText()).includes('반도체'));
  assert(!(await p.locator('.mt-sf-grid').innerText()).includes('전자결제'));
  assert((await p.locator('[data-hot-theme]').innerText()).includes('전자결제'));
  assert(await p.evaluate(()=>__qaCalls.some(u=>u.endsWith('/industry-flow'))&&__qaCalls.some(u=>u.endsWith('/theme-flow'))));
  const changed=await p.evaluate(()=>historyQA.commonSectorRows_({rows:[{industry:'반도체'}],previousDate:'2026-12-03',previousRanks:{'반도체':3}}));assert.equal(changed[0].rank_change,2);
  await p.locator('[data-mt-history-open]').click();
  await p.waitForSelector('.mt-trend-chart svg');
  const status=await p.locator('[data-mt-history-status]').textContent();assert(status.includes('달력 5일 / 거래일 4일')&&status.includes('최근 확정 2026-12-04'),status);
  assert.equal(await p.locator('.mt-trend-chart svg').count(),3);
  assert.equal(await p.locator('.mt-trend-table-wrap tbody tr').count(),4);
  assert(!(await p.locator('[data-mt-history-cards]').innerHTML()).match(/NaN|Infinity|undefined/));
  assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  const metrics=await p.locator('.mt-trend-summary strong').allTextContents();assert.equal(metrics.length,2);assert(metrics.every(s=>s.includes('%')));
  assert(await p.locator('.mt-trend-brief').isVisible());
  // An old membership payload cannot be presented as the shared industry map.
  assert(await p.evaluate(async()=>{window.__mtCommonSectorFetch=null;window.__qaWrongVersion=true;try{await historyQA.loadCommonSectorFlow_();return false;}catch(e){return true;}}));
  if(process.env.TREND_QA_DIR)await p.screenshot({path:path.join(process.env.TREND_QA_DIR,'history-trend-'+width+'-'+(dark?'dark':'light')+'.png'),fullPage:true});
  if(payload.startOverview){
   await p.getByText('선택일 마감 상세 지표',{exact:true}).click();
   const overlaps=await p.locator('.mt-cx-nums').evaluateAll(groups=>groups.some(g=>{
    const boxes=[...g.querySelectorAll('b')].map(x=>x.getBoundingClientRect()).filter(r=>r.width&&r.height);
    return boxes.some((a,i)=>boxes.slice(i+1).some(b=>Math.min(a.right,b.right)-Math.max(a.left,b.left)>1&&Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top)>1));
   }));assert(!overlaps,'close overview numbers must not overlap at dialog widths');
  }
  assert.deepEqual(errors,[]);await p.close();
 }
 await browser.close();console.log('Common industry ranking/HOT split; period graphs and briefing; 5 calendar/4 trading days; nulls, mobile numbers and light/dark PASS');
})().catch(e=>{console.error(e);process.exit(1);});
