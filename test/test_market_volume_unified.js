const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const source=fs.readFileSync('js/skin-main.js','utf8').replace(/\r\n/g,'\n');
function extract(name){const a=source.indexOf('    function '+name+'(');assert(a>=0,name);return source.slice(a,source.indexOf('\n    }',a)+6);}
const entry=()=>({status:'ok',total:100,retrievedAt:new Date().toISOString(),delaySeconds:900,volumeIndex:{status:'ok',basis:'same-time-5m-volume-sum',lookbackDays:10,eligible:100,total:100,current:140,baseline:100,index100:140}});
let market='us';const target={innerHTML:'',parentElement:{classList:{toggle(){}}}},basis={innerHTML:''};
// 지수 줄 거래량: 다른 시장 값도 지우지 않고, 마감 뒤에는 마지막 값에 시각을 붙인다(2026-12-24).
const tickerLines={};let tickerSymbol='';const tickerText={querySelector:()=>null,appendChild(n){tickerLines[tickerSymbol]=n.textContent+(n.children||[]).map(c=>c.textContent).join('');}};
const ctx={document:{createElement:()=>({children:[],setAttribute(){},appendChild(n){this.children.push(n);}})},isFinite,escapeHomeHtml:x=>String(x),latestHomeParticipation:{},homeMarketSession:()=>({market}),usRegularSessionState:()=>({open:true}),dashboardSection:{querySelectorAll:()=>[],querySelector:s=>s==='[data-home-participation]'?target:s.includes('data-ticker-symbol')?(tickerSymbol=s.match(/data-ticker-symbol="([^"]+)/)[1],tickerText):basis}};
ctx.localStorage={setItem(){}};ctx.TICKER_VOLUME_KEY='k';ctx.tickerVolumes={};ctx.TICKER_VOLUME_SYMBOLS=vm.runInNewContext('('+source.match(/TICKER_VOLUME_SYMBOLS = (\{.*?\});/)[1]+')');
vm.createContext(ctx);vm.runInContext(['homeParticipationModel','homeVolumeScale','renderParticipationBasis','renderUsParticipation','renderDomesticParticipation','renderTickerVolumes','renderMarketParticipation'].map(extract).join('\n'),ctx);
const model=(e,m)=>ctx.homeParticipationModel(m,{byIndex:{KOSPI:e,KOSDAQ:e,SP500:e,NASDAQ:e,SOX:e}})[0];
for(const m of ['domestic','us']){
 assert.equal(model(entry(),m).volume.index100,140);
 for(const patch of [{eligible:94},{eligible:101},{eligible:0},{total:101},{lookbackDays:5},{basis:'daily'},{baseline:0},{current:null},{index100:400},{current:-1},{index100:-2},{index100:'140'},{status:'unavailable'}]){
  const e=entry();Object.assign(e.volumeIndex,patch);assert.equal(model(e,m).volume,null,m+JSON.stringify(patch));
 }
 for(const patch of [{status:'stale'},{retrievedAt:'invalid'},{retrievedAt:new Date(Date.now()-7200000).toISOString()}])assert.equal(model(Object.assign(entry(),patch),m).volume,null);
 const e=entry();delete e.volumeIndex;e.turnoverIndex={status:'ok',index100:120};assert.equal(model(e,m).volume,null);
 const zero=entry();zero.volumeIndex.current=0;zero.volumeIndex.index100=0;assert.equal(model(zero,m).volume.index100,0);
 market=m;ctx.latestHomeParticipation[m]={byIndex:{KOSPI:entry(),KOSDAQ:entry(),SP500:entry(),NASDAQ:entry(),SOX:entry()}};for(const k in tickerLines)delete tickerLines[k];ctx.renderTickerVolumes();ctx.renderMarketParticipation();
 const symbols=m==='us'?['SP500_INDEX','NASDAQ_INDEX','SOX']:['KOSPI','KOSDAQ'];
 for(const symbol of symbols)assert.equal(tickerLines[symbol],'거래량 평소의 140%');
 const old=new Date(Date.now()-7200000).toISOString();
 for(const e of Object.values(ctx.latestHomeParticipation[m].byIndex))e.retrievedAt=old;
 ctx.renderTickerVolumes();
 for(const symbol of symbols)assert.match(tickerLines[symbol],/^거래량 평소의 140% · .*\d\d:\d\d$/,'마감 뒤에도 마지막 값과 시각을 보인다');
 for(const e of Object.values(ctx.latestHomeParticipation[m].byIndex))e.retrievedAt=new Date().toISOString();
 assert(target.innerHTML.includes('>140</b>'));assert.equal((target.innerHTML.match(/class="hmp-caption"/g)||[]).length,1);assert(target.innerHTML.includes('hmp-column is-up'));
 assert(!target.innerHTML.includes('hmp-baseline-label'));assert(!target.innerHTML.includes('</b> / 100'));
 assert(!target.innerHTML.includes('거래대금'));assert(!target.innerHTML.includes('미연동'));assert(!target.innerHTML.includes('거래량 보조'));
 assert(basis.innerHTML.includes('10일 동시간대 5분봉 거래량 평균 100'));assert(basis.innerHTML.includes('원본 관측 날짜·시각 미제공'));
}
for(const [m,file] of [['domestic','../participation-domestic.json'],['us','../participation-us.json']]){
 const path=require('path').resolve(process.cwd(),file);if(!fs.existsSync(path))continue;
 market=m;const data=JSON.parse(fs.readFileSync(path,'utf8').replace(/^\uFEFF/,'')).data;
 const capturedAt=Math.max(...Object.values(data.byIndex).map(e=>Date.parse(e.retrievedAt)));
 ctx.Date=class extends Date {static now(){return capturedAt+1000;}};
 ctx.latestHomeParticipation[m]=data;ctx.renderMarketParticipation();
 assert(!target.innerHTML.includes('NaN'));assert(target.innerHTML.includes('hmp-column is-'),'live response draws volume bars');
}
console.log('PASS same KR/US volume, ratios, sample coverage, stale/missing/zero, no turnover mixing, shared UI and live API');
