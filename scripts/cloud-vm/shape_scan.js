'use strict';
// One bounded Node worker per existing daily scan; shared browser engine, no provider calls.
// argv[2]: stock JSONL, argv[3] (optional): {KOSPI:[{date,close}], KOSDAQ:[...]} stored index closes.
// argv[4] (optional): {업종명:{ret5Pct,count}} same-day sector mean of 5-session returns over every stored stock.
// 2026-12-26 사용자 승인("ㅇㅇ"): 바닥 반전(bottomTurn, 스윙) 추가. 자동매매 탭 전용 신호이며 주문 연결은 별도 승인.
// 2026-12-23 사용자 지시: 3종 검색기 추가 - 업종 급락 반등(sectorRebound, 단타)·급락 전환(sectorTurn, 스윙)·부챗살 주도주(fanLeader, 중장기). 관찰 전용, 주문 연결 없음.
// 2026-12-13 사용자 승인("응", 단순형 비교): 눌림·재돌파를 단순형 maRebreak(20일선 재돌파 & 60일선 상승)로 교체 - AW.maRebreakOf, 매도 기준 exit-mr1(주문 연결 없음). 기존 pullbackRebreak 계산은 보존.
// 2026-12-12 사용자 승인("띄워"): 낙폭과대 반등(oversoldRebound) 단타 관찰 메뉴 추가 - AW.oversoldReboundOf, 매도 기준 exit-or1(주문 연결 없음).
// 2026-12-02 사용자 승인: 역배열 끝 옆배열 장대 돌파(sideBreakout)·상승장 강한 종목(upMarketLeader) 독립 메뉴로 정식 승격(docs/ODORI_STUDY_2026-12-02.md).
// 2026-11-20(2): 주도주 조용한 눌림을 독립 메뉴 leaderPullback으로 분리(사용자 지시: 기존과 같은 검색기 메뉴).
// 2026-12-09: 주도주 조용한 눌림 손절을 종가 판정 exit-v3로(docs/RALLY_ANATOMY_STUDY_2026-11-19.md 8단계).
// 2026-11-20: 주도주 조용한 눌림 매도 기준 exit-v2(60일선 보호·최대 250거래일, docs/RALLY_ANATOMY_STUDY_2026-11-19.md 7단계).
// 2026-11-14: quiet-v1 표시·quietLeaderPullback 연구 태그(docs/EDGE_FACTOR_STUDY_2026-11-13.md). 이 주석 갱신 배포로 장외 모양 선정 재계산을 다시 실행한다(deploy_check.sh).
const fs=require('node:fs'),readline=require('node:readline');
const AW=require('../../js/auto-wave.js');
const LIMIT=60;
// High-basis research tags (2026-11-08). Kept in a separate research bucket; observation only.
const EDGE={
 surgeNextDay:{group:'trendBreakout',label:'급등 다음날 시가',horizon:'1~5거래일',
   note:'당일 +20% 이상 마감 · 다음 거래일 시가 기준 고점 확인'},
 gapVolumeClose:{group:'liveFlow',label:'갭·거래량 5배·강마감',horizon:'1~5거래일',
   note:'전일 고가 위 갭(+2%+) · 우상향 · 거래량 전일 5배 이상 · +10~29% 마감'},
 rsHighResidual:{group:'pullbackRebreak',label:'2~3주 내 갈 길',horizon:'10~15거래일',
   note:'두 지수 대비 비율선 60일 신고가 · 지수 영향 뺀 20일 잔차 모멘텀 상위 40%'},
 // 2026-11-14 docs/EDGE_FACTOR_STUDY_2026-11-13.md: 대형 주도 + 120봉 상승 뒤 눌림 + 조용함.
 timeLagAccumulation:{group:'longTermQuality',label:'시간차 매집',horizon:'최대 120거래일',
   note:'60일 거래량이 늘었는데 주가는 박스에 머묾 · 최근 10일 거래 마름 · 외국인+기관 60일 순매수 상위 30%'},
 quietLeaderPullback:{group:'leaderPullback',label:'주도주 조용한 눌림',horizon:'최대 250거래일',
   note:'거래대금 상위 15% · 120봉 상승 뒤 눌림/반등 · 조용함 상위 30%(낮은 고유 변동성·상승일 거래량 쏠림 없음)'},
 revSideBreakout:{group:'sideBreakout',label:'역배열 끝 옆배열 장대 돌파',horizon:'20거래일 고점',
   note:'20~120일 전 역배열 20일 이상 · 지금 20·60·112일선이 모인 옆배열 · 장대양봉으로 직전 5봉 고가 돌파'},
 upMarketLeader:{group:'upMarketLeader',label:'상승장 강한 종목',horizon:'20거래일 고점',
   note:'KOSPI +1.5% 이상인 날 KOSPI보다 2%p 이상 더 오름 · 당일 +12% 초과·직전 20일 +20% 급등 이력 제외(테마 근사)'},
 oversoldRebound:{group:'oversoldRebound',label:'낙폭과대 반등',horizon:'최대 3거래일',
   note:'RSI(14) 36 이하 · 5일 전 종가 대비 -13% 이하 · 40일 채널이 하루 -1.43% 이하로 가파르면 강화'},
 maRebreak:{group:'maRebreak',label:'눌림·재돌파',horizon:'최대 250거래일',
   note:'직전 5봉 20일선 아래 → 오늘 종가 20일선 위(재돌파 첫날) · 60일선이 10봉 전보다 높음'},
 sectorRebound:{group:'sectorRebound',label:'업종 급락 반등',horizon:'최대 3거래일',
   note:'같은 업종 평균이 5일 동안 -10% 이하 · 종목 RSI(14) 36 이하 · 위 매물대가 적은 순'},
 sectorTurn:{group:'sectorTurn',label:'급락 전환',horizon:'최대 10거래일',
   note:'업종 급락 반등 조건 + 현재가 위 20% 안의 매물대가 최근 250봉 거래량의 12% 이하'},
 fanLeader:{group:'fanLeader',label:'부챗살 주도주',horizon:'최대 60거래일',
   note:'224일선 기울기 2.5도 이상 · 5~224일선 간격 40% 이상 · 20봉 중 볼린저 상단 3번 이상 · 밴드 위쪽 마감'},
 bottomTurn:{group:'bottomTurn',label:'바닥 반전',horizon:'최대 10거래일',
   note:'CCI(20) -200 이하 · 60일선보다 30% 이상 아래 · 주가는 앞 저점보다 낮은데 MACD는 덜 내려감'},
 surgePullback:{group:'surgePullback',label:'급등 후 20일선 눌림',horizon:'최대 120거래일',
   note:'20일 안에 급등한 날이 있고 · 거래량이 절반 아래로 줄며 20일선까지 내려옴 · 1년 고점 10% 안 · 이평선 정배열'},
 convergeTurn:{group:'convergeTurn',label:'바닥 수렴 전환',horizon:'최대 120거래일',
   note:'바닥은 평평하고 고점은 내려오는 2~3달 수렴 · 윗선 바로 아래(3% 안) · 거래량 조용 · 10일 기울기가 처음 위로 돌아섬'},
 // 2026-12-31 정상 앞 숨고르기: 거래가 붙은 날(신호)과 기다리는 종목(대기)을 한 메뉴에 두고 추적 키만 나눈다.
 summitRest:{group:'summitRest',label:'정상 앞 숨고르기',horizon:'최대 120거래일',
   note:'1년 고점 10% 안 · 20일 동안 하루 7% 급등 없음 · 60일 동안 갭보다 장중에 더 오름 · 거래량 평소의 2배로 오른 날'},
 summitRestWait:{group:'summitRest',label:'숨고르기 대기',horizon:'거래가 붙기 전',
   note:'1년 고점 10% 안 · 20일 동안 하루 7% 급등 없음 · 60일 동안 갭보다 장중에 더 오름 · 아직 거래가 붙지 않음'},
 // 2027-01-01 하락 채널 돌파: 오늘 윗선을 넘은 종목(신호)과 내일 넘을 가격이 정해진 종목(대기). 대기 종목은 장중 화면이 현재가로 다시 본다.
 channelBreakout:{group:'channelBreakout',label:'하락 채널 돌파',horizon:'최대 20거래일',
   note:'역배열 · 35~100거래일 하락 채널 · 최근 10일 다짐 · 5% 이상 오른 양봉으로 채널 윗선 돌파 · 120일선과 구름 아래'},
 channelBreakoutWait:{group:'channelBreakout',label:'채널 돌파 대기',horizon:'윗선을 넘기 전',
   note:'역배열 · 35~100거래일 하락 채널 · 최근 10일 다짐 · 아직 채널 윗선 아래'}
};
// 2026-12-23 매도 기준(exit_plan.THREE_RULES와 같은 값). 고가·저가 체결 연구 기준이며 주문과 연결하지 않는다.
const SECTOR_REBOUND_EXIT={version:'exit-sr1',stopLossPct:-8,stopBasis:'low',stopRule:'저가가 매입가 -8%에 닿으면 매도',
  takeProfit:'고가가 매입가 +20%에 닿으면 전량 매도',maxHoldDays:3,entry:'신호 다음 날 시가',observationOnly:true};
const SECTOR_TURN_EXIT=Object.assign({},SECTOR_REBOUND_EXIT,{version:'exit-st1',maxHoldDays:10});
const FAN_LEADER_EXIT={version:'exit-fl1',stopLossPct:-8,stopBasis:'low',stopRule:'저가가 매입가 -8%에 닿으면 매도',trailPct:-20,
  takeProfit:'없음 · 매수 뒤 최고가에서 -20%에 닿으면 매도',maxHoldDays:60,entry:'신호 다음 날 시가',observationOnly:true};
// 2026-12-26 매도 기준(exit_plan.BOTTOM_RULES['exit-bt1']와 같은 값).
const BOTTOM_TURN_EXIT={version:'exit-bt1',stopLossPct:-20,stopBasis:'low',stopRule:'저가가 매입가 -20%에 닿으면 매도',
  takeProfit:'고가가 매입가 +20%에 닿으면 전량 매도',maxHoldDays:10,entry:'신호 다음 날 시가',observationOnly:true};
// 2026-12-29 급등 후 20일선 눌림: 손절도 익절도 지지선 하나로 정한다. 지지선(최근 20일 저점 -1%)은 오르기만 하고 내려가지 않는다. 주문·모의 계좌와 연결하지 않는다.
const SURGE_PULLBACK_EXIT={version:'exit-sp1',supportLowDays:20,supportBufferPct:-1,stopBasis:'close',stopRule:'종가가 지지선(최근 20일 저점 -1%) 아래면 다음 날 시가 매도',
  takeProfit:'없음 · 지지선이 깨질 때까지 보유(지지선은 오르기만 함)',maxHoldDays:120,entry:'신호 다음 날 시가',observationOnly:true};
// 2026-12-29 바닥 수렴 전환(exit-ct2, 사용자 승인): 손절은 비율이 아니라 지키던 바닥선(신호일 convergeTurn.bottomPrice) 종가 이탈. +15%를 넘은 뒤에는 고점에서 -12%도 함께 본다. 주문·모의 계좌와 연결하지 않는다.
const CONVERGE_TURN_EXIT={version:'exit-ct2',floorKey:'convergeTurn.bottomPrice',stopBasis:'close',stopRule:'종가가 지키던 바닥선 아래면 다음 날 시가 매도',
  takeProfit:'고가가 매입가 +15%를 넘은 뒤부터 고점 대비 -12%에 매도',trailArmPct:15,trailPct:-12,maxHoldDays:120,entry:'신호 다음 날 시가',observationOnly:true};
// 2026-12-31 정상 앞 숨고르기(exit-sm1, exit_plan.SUMMIT_RULES와 같은 값): 신호일까지의 20일 저점 종가 이탈. +20%를 넘은 뒤에는 고점에서 -20%도 함께 본다. 주문·모의 계좌와 연결하지 않는다.
const SUMMIT_REST_EXIT={version:'exit-sm1',floorKey:'summitRest.bottomPrice',stopBasis:'close',stopRule:'종가가 신호일 기준 20일 저점 아래면 다음 날 시가 매도',
  takeProfit:'고가가 매입가 +20%를 넘은 뒤부터 고점 대비 -20%에 매도',trailArmPct:20,trailPct:-20,maxHoldDays:120,entry:'신호 다음 날 시가',observationOnly:true};
// 2027-01-01 하락 채널 돌파(exit-cb1, exit_plan.CHANNEL_RULES와 같은 값): 다진 구간 저점 종가 이탈. +15%를 넘은 뒤에는 고점에서 -12%도 함께 본다. 주문·모의 계좌와 연결하지 않는다.
const CHANNEL_BREAKOUT_EXIT={version:'exit-cb1',floorKey:'channelBreakout.bottomPrice',stopBasis:'close',stopRule:'종가가 다진 구간 저점(신호일까지 11거래일) 아래면 다음 날 시가 매도',
  takeProfit:'고가가 매입가 +15%를 넘은 뒤부터 고점 대비 -12%에 매도',trailArmPct:15,trailPct:-12,maxHoldDays:20,entry:'신호 다음 날 시가',observationOnly:true};
// 2026-12-13 눌림·재돌파(단순형) 매도 기준(exit_plan.MAREBREAK_RULES['exit-mr1']와 같은 값). 주문과 연결하지 않는다.
const MAREBREAK_EXIT_PLAN={version:'exit-mr1',stopLossPct:-20,stopBasis:'close',stopRule:'종가 -20% 아래 마감 뒤 다음 날 시가가 회복 못하면 매도',
  takeProfit:'없음',maxHoldDays:250,entry:'신호 다음 날 시가',observationOnly:true};
// 2026-12-12 낙폭과대 반등 매도 기준(exit_plan.OVERSOLD_RULES['exit-or1']와 같은 값). 고가·저가 체결 연구 기준이며 주문과 연결하지 않는다.
const OVERSOLD_EXIT_PLAN={version:'exit-or1',stopLossPct:-10,stopBasis:'low',stopRule:'저가가 매입가 -10%에 닿으면 매도',
  takeProfit:'고가가 매입가 +20%에 닿으면 전량 매도',maxHoldDays:3,entry:'신호 다음 날 시가',observationOnly:true};
// 2026-12-02 승격 근거(20거래일 최고 고가 기준, 같은 날·같은 변동성 10분위 대비 초과 %p). 고점 관찰 기준이며 20일 보유 수익이 아니다.
// 2026-12-02 사용자 지시: 역배열 끝 옆배열 돌파에 익절·손절 적용(exit-sb1, exit_plan.BREAKOUT_RULES와 같은 값).
// 2026-12-09 사용자 승인(검색기 위임 + "20일로 바꿔" 검증 뒤 "ㅇㅇ"): exit-sb2 — 손절 -3% 종가 확인(다음 날 시가 미회복 시 매도) ·
// 익절 +15% · 최대 20거래일. 근거 docs/SCANNER_ALGO_STUDY_2026-12-09.md 부록(최대 보유 3·5·10·20·40일 비교: 10일 이상은 같은 결과).
const SIDE_EXIT_PLAN={version:'exit-sb2',stopLossPct:-3,stopBasis:'close',stopRule:'종가 -3% 아래 마감 뒤 다음 날 시가가 회복 못하면 매도',
  takeProfit:'매입가 +15% 닿으면 매도',maxHoldDays:20,observationOnly:true};
// 2026-12-09 단타 조건: 신호를 거르지 않으면 학습·검증 기간 거래당 -1.3·-1.4%였고, 이 조건을 통과한 신호만 +0.8·+0.8%(시험 +0.9%).
// atrp = 최근 20봉 평균 실제 변동폭 / 종가, ret5 = 5봉 전 종가 대비 상승률. 통과 못 한 신호는 연구 목록(restHidden)으로만 남긴다.
const SIDE_DAY_FILTER={atrpMin:0.06564,ret5Min:0.2251};
function sideDayFilter(daily){
  const n=(daily || []).length;
  if(n<26)return {pass:false,missing:true};
  let sum=0;
  for(let k=n-20;k<n;k++){const b=daily[k],pc=Number(daily[k-1].close);sum+=Math.max(Number(b.high),pc)-Math.min(Number(b.low),pc);}
  const close=Number(daily[n-1].close),base=Number(daily[n-6].close);
  if(!(close>0 && base>0))return {pass:false,missing:true};
  const atrp=sum/20/close,ret5=close/base-1;
  return {pass:atrp>=SIDE_DAY_FILTER.atrpMin && ret5>=SIDE_DAY_FILTER.ret5Min,atrpPct:+(atrp*100).toFixed(2),ret5Pct:+(ret5*100).toFixed(2)};
}
const BREAKOUT_NOTE={revSideBreakout:'매도 기준: 손절 -3%(종가 확인) · 익절 +15% · 최대 20거래일 · 단타 조건(변동성 6.6%↑·5일 +22.5%↑) 통과만 후보',
  upMarketLeader:'20일 안 고점 기준 우위(+1.6%p, KOSPI +2%↑ 날 +2.1%p) · 외국인·기관 순매수 동반 여부 함께 확인'};
// Exit plan shown with the research tag. exit-v2(2026-11-20 사용자 승인): 매도 규칙 54개 중 학습 기간(2021~2023) PF 최고 규칙,
// 검증 2024~2025.6 PF 3.49·평균 +10.3%, 시험 2025.7~ PF 3.27·평균 +9.6%(기존 exit-v1 2.34·2.41). 계산은 exit_plan.py와 같다.
// exit-v3(2026-12-09 사용자 승인): 손절만 종가 판정(종가 -10% 이하 → 다음 시가가 손절선 아래면 매도). exit_plan.py RULES['exit-v3']와 같다.
const EXIT_PLAN={version:'exit-v3',stopLossPct:-10,stopBasis:'close',stopRule:'종가 -10% 아래 마감 뒤 다음 날 시가가 회복 못하면 매도',takeProfit:'+10% 도달 뒤 종가가 60일선 아래면 다음 거래일 시가 매도',
  maxHoldDays:250,marketRest:'매수 당일 장중 KOSPI 하락폭이 최근 20거래일 평균 등락폭 이상이면 그날 신규 매수 쉬기(60일선은 참고)',observationOnly:true};
// 2026-12-31 사용자 지시: 며칠 연속 걸린 낙폭과대 종목의 첫 포착일과, 첫 신호대로 샀을 때(exit-or1) 이미 끝났는지를 함께 싣는다. 표시용이며 후보 수·추적 기록은 바꾸지 않는다.
// 같은 날 손절·익절이 모두 닿으면 손절로 본다(exit_plan.py와 같다). 신호 당일이면 day=1.
const RUN_MAX=30;
function oversoldRun(daily){
  const last=daily.length-1;let first=last;
  while(last-first<RUN_MAX && AW.oversoldReboundOf(daily.slice(0,first)).hit)first--;
  const run={firstDate:daily[first].date,day:last-first+1,state:'open'},entry=first<last?Number(daily[first+1].open):0;
  if(!(entry>0))return run;
  const stop=entry*(1+OVERSOLD_EXIT_PLAN.stopLossPct/100),take=entry*1.2,hold=OVERSOLD_EXIT_PLAN.maxHoldDays;
  for(let i=first+1;i<=Math.min(last,first+hold);i++){
    const state=Number(daily[i].low)<=stop?'stop':Number(daily[i].high)>=take?'take':i===first+hold?'expired':'';
    if(state)return Object.assign(run,{state,exitDate:daily[i].date});
  }
  return run;
}
const QUIET={top:.7,noisy:.3,leader:.85};
// 시간차 매집 E 조건(연구와 같은 날짜별 백분위): volUp 상위20%·box60 하위40%·drift60<10%·dry10 하위30%·sm60 상위30%.
const ACCUM={volUp:.8,box:.4,drift:.10,dry:.3,sm:.7};
const pctRank=values=>{const idx=values.map((v,i)=>[v,i]).filter(x=>Number.isFinite(x[0])).sort((a,b)=>a[0]-b[0]);
  const out=new Array(values.length).fill(null);idx.forEach((x,k)=>{out[x[1]]=(k+1)/idx.length;});return out;};
const RESMOM_TOP=.4;
(async()=>{
 const keys=['liveFlow','trendBreakout','bottomFormation','pullbackRebreak','longTermQuality','leaderPullback','sideBreakout','upMarketLeader','oversoldRebound','maRebreak','sectorRebound','sectorTurn','fanLeader','bottomTurn','surgePullback','convergeTurn','summitRest','channelBreakout'];
 const groups={},observed={},extended={},research={},filteredOut={};
 for(const key of keys){groups[key]=[];observed[key]=[];extended[key]=[];research[key]=[];filteredOut[key]=0;}
 // 2026-12-24 모의 기록용: 새 검색기 4개의 신호 전부. 화면 목록(groups)은 LIMIT건에서 잘려 급락일 기록이 빠졌다. 화면·캐시에는 싣지 않는다.
 const paper={oversoldRebound:[],sectorRebound:[],sectorTurn:[],fanLeader:[],bottomTurn:[]};
 let benchmarks=null;
 try{benchmarks=process.argv[3]?JSON.parse(fs.readFileSync(process.argv[3],'utf8')):null;}catch(_){benchmarks=null;}
 if(benchmarks && !Object.keys(benchmarks).length)benchmarks=null;
 let sectors=null;
 try{sectors=process.argv[4]?JSON.parse(fs.readFileSync(process.argv[4],'utf8')):null;}catch(_){sectors=null;}
 let rsMissing=0,rsChecked=0;
 const edgeCounts={surgeNextDay:0,gapVolumeClose:0,rsHighResidual:0,quietLeaderPullback:0,timeLagAccumulation:0,revSideBreakout:0,upMarketLeader:0,oversoldRebound:0,maRebreak:0,sectorRebound:0,sectorTurn:0,fanLeader:0,bottomTurn:0,surgePullback:0,convergeTurn:0,summitRest:0,summitRestWait:0,channelBreakout:0,channelBreakoutWait:0},resmoms=[],swing=[];
 // Pass 1: same-day universe mean return for the idiosyncratic-volatility input (last 61 sessions).
 const mSum={},mCnt={};
 const pass1=readline.createInterface({input:fs.createReadStream(process.argv[2]),crlfDelay:Infinity});
 for await(const line of pass1){
   if(!line.trim())continue;
   const d=JSON.parse(line).daily || [];
   for(let i=Math.max(1,d.length-61);i<d.length;i++){
     const r=d[i].close/d[i-1].close-1;
     if(Number.isFinite(r) && Math.abs(r)<.31){mSum[d[i].date]=(mSum[d[i].date]||0)+r;mCnt[d[i].date]=(mCnt[d[i].date]||0)+1;}
   }
 }
 const marketReturns={};for(const k of Object.keys(mSum))if(mCnt[k]>=20)marketReturns[k]=mSum[k]/mCnt[k];
 const quietPool=[],pullbackPool=[],accumPool=[];
 const kospi=(benchmarks && benchmarks.KOSPI) || [];
 const kospiMa60=kospi.length>=60?kospi.slice(-60).reduce((a,r)=>a+r.close,0)/60:null;
 const marketRest=kospiMa60?kospi[kospi.length-1].close<kospiMa60:null;
 // Bound each display bucket independently. Geometry ranks first; research never promotes it.
 const keep=(list,row)=>{list.push(row);list.sort((a,b)=>b.score-a.score || a.code.localeCompare(b.code));if(list.length>LIMIT)list.length=LIMIT;};
 const tag=key=>Object.assign({key},EDGE[key]);
 const edgeRow=(stock,daily,key,rs)=>{
   const last=daily[daily.length-1],previous=daily[daily.length-2],shape=AW.shapeOf(daily.slice(-40)),info=EDGE[key];
   const detail={status:'EDGE_OBSERVE',shapeLabel:info.label,shape,observationOnly:true,orderAuthorized:false,
     selectionVersion:'shape-selection-v1',strategyVersion:'chart-first-v2',listKind:'research',windowBars:40,edgeOnly:true,edgeSignals:[tag(key)],
     signal:{date:last.date,price:last.close},score:shape.score,reasons:[info.note],
     interpretation:info.label+' · 고점 기준 연구(주문 신호 아님)',relativeStrength:rs};
   return {code:stock.code,name:stock.name,price:last.close,changeRate:(last.close/previous.close-1)*100,date:last.date,
     score:shape.score,edgeRank:1,reasons:[info.note],interpretation:detail.interpretation,patternDetail:detail,
     miniChart:daily.slice(-20).map(b=>({date:b.date,close:b.close}))};
 };
 const promoteRow=(stock,daily,key,rs,extra,exitPlan,horizonNote,reasons,score)=>{
   const row=edgeRow(stock,daily,key,rs),detail=row.patternDetail;
   Object.assign(detail,{edgeOnly:false,promotedEdge:true,listKind:'primary',stage:'trigger',status:'SHAPE_PROMOTED',exitPlan,horizonNote,industry:stock.industry || null,
     interpretation:EDGE[key].label+' · 후보(주문 신호 아님)'},extra);
   detail.reasons=[EDGE[key].note].concat(reasons,[horizonNote]);
   row.reasons=detail.reasons;row.interpretation=detail.interpretation;row.edgeRank=0;row.score=score;detail.score=score;
   edgeCounts[key]++;if(paper[key])paper[key].push(row);keep(groups[EDGE[key].group],row);
 };
 // 2026-12-29 바닥 수렴 전환: 윗선에 가까운 종목이 위에 온다(정렬만, 성적 근거 없음). 모의 기록(paper)은 쌓지 않는다.
 const converge=(stock,daily,history,getRs)=>{
   const hit=AW.convergeTurnOf(history).hit;if(!hit)return;
   promoteRow(stock,daily,'convergeTurn',getRs(),{convergeTurn:hit},CONVERGE_TURN_EXIT,'다음 날 시가 매수 · 종가가 바닥선 아래면 다음 날 시가 매도 · +15% 넘으면 고점 -12%에 매도 · 최대 120거래일',
     [hit.startDate+'부터 '+hit.days+'거래일 수렴 · 폭 '+hit.widthStartPct.toFixed(0)+'% → '+hit.widthNowPct.toFixed(0)+'%','윗선까지 '+hit.toTopPct.toFixed(1)+'% · 거래량 평소의 '+(hit.volumeRatio*100).toFixed(0)+'%'],80+19*Math.min(1,Math.max(0,3-hit.toTopPct)/3));
 };
 // 2026-12-31 정상 앞 숨고르기: 거래가 붙은 종목이 위, 그 안에서는 1년 고점에 가까운 순(정렬만, 성적 근거 없음). 목록이 넘치면 대기부터 잘린다.
 const summit=(stock,daily,history,getRs)=>{
   const hit=AW.summitRestOf(history).hit;if(!hit)return;
   const on=hit.state==='signal',near=10*(1-Math.min(10,-hit.fromHighPct)/10);
   promoteRow(stock,daily,on?'summitRest':'summitRestWait',getRs(),{summitRest:hit},SUMMIT_REST_EXIT,on?'다음 날 시가 매수 · 종가가 20일 저점 아래면 다음 날 시가 매도 · +20% 넘으면 고점 -20%에 매도 · 최대 120거래일':'거래량이 평소의 2배로 붙으며 오르는 날을 기다림',
     [(on?'거래가 붙음 · 평소의 ':'대기 · 거래량 평소의 ')+(hit.volumeRatio*100).toFixed(0)+'%','1년 고점 대비 '+hit.fromHighPct.toFixed(1)+'% · 20일 저점까지 '+hit.toBottomPct.toFixed(1)+'% · 틈 지수 '+hit.gapIndex.toFixed(0)],(on?85:60)+near);
 };
 // 2027-01-01 하락 채널 돌파: 일품(몸통 절반 이상이 윗선 위) → 나머지 돌파(채널이 곧은 순) → 대기 순서다. 대기는 화면 후보가 아니라 장중 확인용이고 넘어야 할 가격이 가까운 순(정렬만, 성적 근거 없음). 목록이 넘치면 먼 대기부터 잘린다.
 const channel=(stock,daily,history,getRs)=>{
   const hit=AW.channelBreakoutOf(history).hit;if(!hit)return;
   const on=hit.state==='signal',won=v=>Math.round(v).toLocaleString('ko-KR')+'원';
   promoteRow(stock,daily,on?'channelBreakout':'channelBreakoutWait',getRs(),{channelBreakout:hit},CHANNEL_BREAKOUT_EXIT,on?'다음 날 시가 매수 · 종가가 다진 구간 저점 아래면 다음 날 시가 매도 · +15% 넘으면 고점 -12%에 매도 · 최대 20거래일':'다음 거래일에 '+won(hit.triggerPrice)+' 이상으로 오르는 양봉을 기다림',
     [(on?'채널 윗선 돌파 · 몸통 '+Math.round(hit.bodyAbove*100)+'%가 윗선 위 · 하루 +'+hit.changePct.toFixed(1)+'% · 거래량 평소의 '+(hit.volumeRatio*100).toFixed(0)+'%':'돌파 기준 '+won(hit.triggerPrice)+' · 전날 종가에서 +'+hit.toTriggerPct.toFixed(1)+'%'),
      hit.startDate+'부터 '+hit.days+'거래일 하락 채널('+hit.channelPct.toFixed(0)+'%) · 다진 저점까지 '+hit.toBottomPct.toFixed(1)+'%'],
     on?(hit.prime?90:80)+5*hit.fit:60+2*(10-hit.toTriggerPct)+hit.fit);
 };
 const input=readline.createInterface({input:fs.createReadStream(process.argv[2]),crlfDelay:Infinity});
 for await(const line of input){
   if(!line.trim())continue;
   const stock=JSON.parse(line), daily=stock.daily;
   const selected=AW.selectShapesOf(daily),last=daily[daily.length-1],previous=daily[daily.length-2];
   const edge=AW.edgeSignalsOf(daily,benchmarks || {});
   const brk=AW.breakoutEdgesOf(daily,benchmarks || {});
   const want={};
   if(edge.surgeNextDay)want.trendBreakout='surgeNextDay';
   if(edge.gapVolumeClose)want.liveFlow='gapVolumeClose';
   if(Number.isFinite(edge.resmom20))resmoms.push(edge.resmom20);
   let rs=null;
   const getRs=()=>{if(!rs){rs=benchmarks?AW.relativeStrengthOf(daily,benchmarks):{status:'missing',vs:{}};rsChecked++;if(rs.status!=='ok')rsMissing++;}return rs;};
   const quiet=AW.quietnessOf(daily,marketReturns);
   const flowMap=Array.isArray(stock.flow)?Object.fromEntries(stock.flow.filter(r=>Array.isArray(r) && Number.isFinite(r[1])).map(r=>[String(r[0]).replace(/-/g,''),r[1]])):null;
   const accum=AW.accumulationOf(daily,flowMap);
   if(accum.sm60!=null && accum.volUp!=null)accumPool.push({stock:{code:stock.code,name:stock.name},daily:daily.slice(-40),accum,
     financialScreen:stock.financialScreen,longTermLiquidity:stock.longTermLiquidity});
   quietPool.push(Object.assign({code:stock.code},quiet));
   const shape120=daily.length>=120?AW.shapeOf(daily.slice(-120)):null;
   if(shape120 && (shape120.type==='pullback' || shape120.type==='rebound'))
     pullbackPool.push({stock:{code:stock.code,name:stock.name},daily:daily.slice(-40),shape120:shape120.type,rs:getRs(),industry:stock.industry || null});
   for(const key of keys){
     for(const detail of selected[key] || []){
       if(key==='longTermQuality' && !(stock.financialScreen && stock.financialScreen.passed===true))continue;
       const myWay=AW.myWayOf(getRs(),key);
       const row={code:stock.code,name:stock.name,price:last.close,
         changeRate:(last.close/previous.close-1)*100,date:last.date,score:detail.score,edgeRank:0,
         reasons:detail.reasons.concat(['상대강도는 보조 확인'].concat(myWay.reasons || [])),interpretation:detail.interpretation,
         patternDetail:Object.assign({},detail,{relativeStrength:rs,relativeContext:AW.relativeContextOf(daily,benchmarks,detail),myWay:Object.assign({},myWay,{applied:false,advisory:true}),listKind:detail.stage==='extended'?'extended':'primary'}),
         financialScreen:key==='longTermQuality'?stock.financialScreen:undefined,
         longTermLiquidity:key==='longTermQuality'?stock.longTermLiquidity:undefined,
         miniChart:daily.slice(-20).map(b=>({date:b.date,close:b.close}))};
       if(detail.stage==='extended'){keep(extended[key],row);continue;}
       keep(observed[key],row);
       // Relative strength explains the setup; it cannot create or reject a shape.
       keep(groups[key],row);
     }
   }
   for(const key of Object.keys(want)){
     const row=edgeRow(stock,daily,want[key],getRs());
     edgeCounts[want[key]]++;keep(research[key],row);
   }
   // 2026-12-02 정식 매수후보: 시장 쉬기·조용함 관문 없이 연구와 같은 정의로 groups에 바로 올린다(관찰 전용, 주문 아님).
   for(const key of ['revSideBreakout','upMarketLeader']){
     const info=brk[key];if(!info)continue;
     const row=edgeRow(stock,daily,key,getRs()),detail=row.patternDetail;
     const strength=key==='revSideBreakout'?info.bodyATR:info.excessPct;
     Object.assign(detail,{edgeOnly:false,promotedEdge:true,listKind:'primary',stage:'trigger',status:'SHAPE_PROMOTED',breakout:info,
       horizonNote:BREAKOUT_NOTE[key],exitPlan:key==='revSideBreakout'?SIDE_EXIT_PLAN:undefined,interpretation:EDGE[key].label+' · 정식 매수후보(주문 신호 아님)'});
     if(key==='revSideBreakout')detail.reasons=[EDGE[key].note,'몸통 '+info.bodyPct.toFixed(1)+'% · 5봉 고가 대비 +'+info.breakoutPct.toFixed(1)+'% · 역배열 '+info.reverseDays+'일',BREAKOUT_NOTE[key]];
     else detail.reasons=[EDGE[key].note,'KOSPI '+info.kospiPct.toFixed(1)+'% · 종목 '+info.stockPct.toFixed(1)+'% (지수보다 +'+info.excessPct.toFixed(1)+'%p)',BREAKOUT_NOTE[key]];
     row.reasons=detail.reasons;row.interpretation=detail.interpretation;
     row.edgeRank=0;row.score=90+Math.min(9,Math.max(0,strength));detail.score=row.score;
     if(key==='revSideBreakout'){
       const f=sideDayFilter(daily);detail.sideFilter=Object.assign({version:'side-day-v1'},f);
       if(!f.pass){
         Object.assign(detail,{promotedEdge:false,listKind:'research',status:'SIDE_FILTER_OUT',restHidden:true});
         edgeCounts[key]++;keep(research[EDGE[key].group],row);continue;
       }
     }
     edgeCounts[key]++;keep(groups[EDGE[key].group],row);
   }
   // 2026-12-12 낙폭과대 반등: 정식 단타 관찰 후보. 강화(채널 급락)는 정렬·표시만 하고 거르지 않는다(최근 3개월은 강화가 기본보다 약했음).
   const ovr=AW.oversoldReboundOf(daily).hit;
   if(ovr){
     const key='oversoldRebound',row=edgeRow(stock,daily,key,getRs()),detail=row.patternDetail;
     Object.assign(detail,{edgeOnly:false,promotedEdge:true,listKind:'primary',stage:'trigger',status:'SHAPE_PROMOTED',oversold:ovr,strong:ovr.strong,signalRun:oversoldRun(daily),
       exitPlan:OVERSOLD_EXIT_PLAN,horizonNote:'다음 날 시가 매수 · 손절 -10% · 익절 +20% · 최대 3거래일',
       interpretation:'낙폭과대 반등'+(ovr.strong?' · 강화':'')+' · 단타 후보(주문 신호 아님)'});
     detail.reasons=[EDGE[key].note,'RSI '+ovr.rsi14.toFixed(1)+' · 5일 '+ovr.ret5Pct.toFixed(1)+'% · 40일 채널 하루 '+ovr.channelSlopePct.toFixed(2)+'%'+(ovr.strong?' (강화)':''),
       '다음 날 시가 매수 · 손절 -10% · 익절 +20% · 최대 3거래일'];
     row.reasons=detail.reasons;row.interpretation=detail.interpretation;row.edgeRank=0;
     row.score=90+Math.min(9,Math.max(0,-ovr.channelSlopePct*1.5));detail.score=row.score;
     edgeCounts[key]++;paper[key].push(row);keep(groups[key],row);
   }
   // 2026-12-13 눌림·재돌파(단순형): 정식 중장기 관찰 후보. 60일선 기울기가 큰 순으로 정렬한다.
   const mrb=AW.maRebreakOf(daily).hit;
   if(mrb){
     const key='maRebreak',row=edgeRow(stock,daily,key,getRs()),detail=row.patternDetail;
     Object.assign(detail,{edgeOnly:false,promotedEdge:true,listKind:'primary',stage:'trigger',status:'SHAPE_PROMOTED',maRebreak:mrb,
       exitPlan:MAREBREAK_EXIT_PLAN,horizonNote:'다음 날 시가 매수 · 손절 -20%(종가 확인) · 익절 없음 · 최대 250거래일',
       interpretation:'눌림·재돌파 · 20일선 재돌파 첫날 · 60일선 상승 · 중장기 후보(주문 신호 아님)'});
     detail.reasons=[EDGE[key].note,'20일선 위 '+mrb.aboveMa20Pct.toFixed(1)+'% · 60일선 10봉 '+(mrb.ma60Slope10Pct>=0?'+':'')+mrb.ma60Slope10Pct.toFixed(1)+'%',
       '다음 날 시가 매수 · 손절 -20%(종가 확인) · 익절 없음 · 최대 250거래일'];
     row.reasons=detail.reasons;row.interpretation=detail.interpretation;row.edgeRank=0;
     row.score=80+Math.min(19,Math.max(0,mrb.ma60Slope10Pct*2));detail.score=row.score;
     edgeCounts[key]++;keep(groups[key],row);
   }
   // 2026-12-23 3종 검색기: 정식 관찰 후보(promotedEdge). 위 매물대·224일선은 앞쪽 봉(older)을 붙인 최대 320봉으로 계산한다.
   const history=Array.isArray(stock.older)?stock.older.concat(daily):daily;
   const promote=(key,extra,exitPlan,horizonNote,reasons,score)=>promoteRow(stock,daily,key,getRs(),extra,exitPlan,horizonNote,reasons,score);
   const sec=sectors && stock.industry && stock.industry!=='미분류'?sectors[stock.industry]:null,srb=AW.sectorReboundOf(history,sec).hit;
   if(srb){
     const text=[stock.industry+' 업종 5일 '+srb.sectorRet5Pct.toFixed(1)+'% ('+srb.sectorCount+'종목 평균) · 종목 5일 '+srb.ret5Pct.toFixed(1)+'%','RSI '+srb.rsi14.toFixed(1)+' · 위 매물대 '+srb.overheadPct.toFixed(1)+'%'];
     promote('sectorRebound',{sectorRebound:srb},SECTOR_REBOUND_EXIT,'다음 날 시가 매수 · 손절 -8% · 익절 +20% · 최대 3거래일',text,90+9*(1-Math.min(100,srb.overheadPct)/100));
     if(srb.turn)promote('sectorTurn',{sectorRebound:srb},SECTOR_TURN_EXIT,'다음 날 시가 매수 · 손절 -8% · 익절 +20% · 최대 10거래일',text,90+9*Math.min(1,Math.max(0,-srb.ret5Pct/50)));
   }
   const fan=AW.fanLeaderOf(history).hit;
   if(fan)promote('fanLeader',{fanLeader:fan},FAN_LEADER_EXIT,'다음 날 시가 매수 · 손절 -8% · 최고가에서 -20%면 매도 · 최대 60거래일',
     ['224일선 기울기 '+fan.ma224AngleDeg.toFixed(1)+'도 · 이평 간격 '+fan.fanPct.toFixed(0)+'%','볼린저 상단 20봉 중 '+fan.bandTouch20+'번 · 60일 '+(fan.ret60Pct>=0?'+':'')+fan.ret60Pct.toFixed(0)+'%'],80+19*(1-Math.exp(-Math.max(0,fan.ret60Pct)/100)));
   // 2026-12-26 바닥 반전: 60일선에서 더 멀리 떨어진 종목이 위에 온다.
   const btm=AW.bottomTurnOf(history).hit;
   if(btm)promote('bottomTurn',{bottomTurn:btm},BOTTOM_TURN_EXIT,'다음 날 시가 매수 · 손절 -20% · 익절 +20% · 최대 10거래일',
     ['CCI '+btm.cci20.toFixed(0)+' · 60일선보다 '+btm.belowMa60Pct.toFixed(0)+'%','앞 저점 '+btm.prevLowDate+' 대비 '+((btm.low/btm.prevLow-1)*100).toFixed(1)+'% · MACD는 덜 내려감'],80+19*Math.min(1,Math.max(0,-btm.belowMa60Pct-30)/30));
   // 2026-12-29 급등 후 20일선 눌림: 1년 고점에 가까운 종목이 위에 온다(정렬만, 성적 근거 없음). 사용자 지시로 모의 기록(paper)은 쌓지 않는다.
   const spb=AW.surgePullbackOf(history).hit;
   if(spb)promote('surgePullback',{surgePullback:spb},SURGE_PULLBACK_EXIT,'다음 날 시가 매수 · 종가가 지지선 아래면 매도 · 최대 120거래일',
     ['급등한 날 '+spb.surgeDate+' (고가 +'+spb.surgeHighPct.toFixed(0)+'%) · 거래량 평소의 '+(spb.volumeRatio*100).toFixed(0)+'%','20일선 위 '+spb.aboveMa20Pct.toFixed(1)+'% · 1년 고점 대비 '+spb.fromHighPct.toFixed(1)+'% · 지지선까지 '+spb.supportPct.toFixed(1)+'%'],80+19*Math.min(1,Math.max(0,10+spb.fromHighPct)/10));
   converge(stock,daily,history,getRs);
   summit(stock,daily,history,getRs);
   channel(stock,daily,history,getRs);
   if(edge.rsHigh60===true && Number.isFinite(edge.resmom20))swing.push({stock,daily,value:edge.resmom20,rs:getRs()});
 }
 // 거래대금 10억~30억원 종목은 바닥 수렴 전환·정상 앞 숨고르기·하락 채널 돌파만 본다. 다른 검색기의 후보·순위·평균에는 섞지 않는다.
 if(process.argv[5]){
   const thin=readline.createInterface({input:fs.createReadStream(process.argv[5]),crlfDelay:Infinity});
   for await(const line of thin){
     if(!line.trim())continue;
     const stock=JSON.parse(line),daily=stock.daily;
     const all=(stock.older || []).concat(daily),thinRs=()=>benchmarks?AW.relativeStrengthOf(daily,benchmarks):{status:'missing',vs:{}};
     converge(stock,daily,all,thinRs);summit(stock,daily,all,thinRs);channel(stock,daily,all,thinRs);
   }
 }
 // Cross-sectional cut: residual momentum in the top 40% of every checked stock today.
 const sorted=resmoms.slice().sort((a,b)=>a-b);
 const cut=sorted.length>=50?sorted[Math.floor(sorted.length*(1-RESMOM_TOP))]:null;
 if(cut!=null)for(const s of swing){
   if(s.value<cut)continue;
   const key=EDGE.rsHighResidual.group;
   edgeCounts.rsHighResidual++;
   const row=edgeRow(s.stock,s.daily,'rsHighResidual',s.rs);
   row.patternDetail.residualMomentum20=s.value;
   keep(research[key],row);
 }
 // Cross-sectional quietness: score = (1 - ivol60 rank) + (1 - upvol20 rank), re-ranked. Display only.
 const pIvol=pctRank(quietPool.map(q=>q.ivol60)),pUp=pctRank(quietPool.map(q=>q.upvol20)),pAmt=pctRank(quietPool.map(q=>q.amt20));
 const raw=quietPool.map((q,i)=>pIvol[i]==null || pUp[i]==null?null:(1-pIvol[i])+(1-pUp[i]));
 const pScore=pctRank(raw),quietBy={};
 quietPool.forEach((q,i)=>{const sp=pScore[i];quietBy[q.code]={version:'quiet-v1',ivol60:q.ivol60,upvol20:q.upvol20,scorePct:sp,amtPct:pAmt[i],
   band:sp==null?'unknown':sp>QUIET.top?'quiet':sp<=QUIET.noisy?'noisy':'neutral',excludeAdvice:sp!=null && sp<=QUIET.noisy,observationOnly:true};});
 // 2026-11-14 사용자 승인: 주도주 조용한 눌림을 정식 매수후보(groups)로 승격. 같은 업종(WICS industry)은 가장 조용한 1종목,
 // (2026-12-10까지는 KOSPI 60일선 아래면 연구 목록에 숨겼다. 이제 매수 당일 지수로 판단 - 아래 참고.)
 const leaders=pullbackPool.map(p=>({p,q:quietBy[p.stock.code]})).filter(x=>x.q && x.q.amtPct>QUIET.leader && x.q.scorePct>QUIET.top)
   .sort((a,b)=>b.q.scorePct-a.q.scorePct || a.p.stock.code.localeCompare(b.p.stock.code));
 const seenIndustry=new Set();
 for(const {p} of leaders){
   const ind=p.industry && p.industry!=='미분류'?p.industry:null;
   const dup=ind && seenIndustry.has(ind);if(ind)seenIndustry.add(ind);
   const row=edgeRow(p.stock,p.daily,'quietLeaderPullback',p.rs);
   Object.assign(row.patternDetail,{shape120:p.shape120,industry:ind,exitPlan:Object.assign({},EXIT_PLAN,{marketRestActive:marketRest})});
   edgeCounts.quietLeaderPullback++;
   // 2026-12-10 사용자 지시: 하락장은 60일선이 아니라 매수 당일 지수 등락(market-day-v1)으로 본다. 전날(포착일) 지수는
   // 성과를 가르지 못해 사전 스캔 단계에서는 거르지 않고, 60일선은 marketRest 참고값으로만 남긴다.
   if(!dup){
     Object.assign(row.patternDetail,{edgeOnly:false,promotedEdge:true,listKind:'primary',stage:'prepare',status:'SHAPE_PROMOTED',
       interpretation:'주도주 조용한 눌림 · 정식 매수후보(주문 신호 아님)'});
     row.edgeRank=0;row.score=Math.max(row.score,90);keep(groups[EDGE.quietLeaderPullback.group],row);
   }else{
     Object.assign(row.patternDetail,{restHidden:false,industryDuplicate:!!dup});
     keep(research[EDGE.quietLeaderPullback.group],row);
   }
 }
 // 시간차 매집: 전 종목 백분위 후 E 조건. 중장기 메뉴의 공개 재무 관문을 그대로 거치도록 재무 증빙을 붙인다.
 const aVol=pctRank(accumPool.map(p=>p.accum.volUp)),aBox=pctRank(accumPool.map(p=>p.accum.box60)),
   aDry=pctRank(accumPool.map(p=>p.accum.dry10)),aSm=pctRank(accumPool.map(p=>p.accum.sm60));
 accumPool.forEach((p,i)=>{
   if(!(aVol[i]>=ACCUM.volUp && aBox[i]<=ACCUM.box && p.accum.drift60<ACCUM.drift && aDry[i]<=ACCUM.dry && aSm[i]>=ACCUM.sm))return;
   const row=edgeRow(p.stock,p.daily,'timeLagAccumulation',null);
   Object.assign(row,{financialScreen:p.financialScreen,longTermLiquidity:p.longTermLiquidity});
   Object.assign(row.patternDetail,{accumulation:Object.assign({},p.accum,{volUpPct:aVol[i],box60Pct:aBox[i],dry10Pct:aDry[i],sm60Pct:aSm[i]})});
   edgeCounts.timeLagAccumulation++;keep(research[EDGE.timeLagAccumulation.group],row);
 });
 for(const key of keys)for(const list of [groups[key],observed[key],extended[key],research[key]])
   for(const row of list)row.patternDetail.quiet=quietBy[row.code] || {version:'quiet-v1',band:'unknown',observationOnly:true};
 // 2026-11-14 사용자 지시: 하위 30%(noisy)는 기본·확장 후보에서 실제로 뺀다. observed(추적)·research는 그대로 둬 필터 효과를 나중에 비교한다.
 const quietExcluded={};
 for(const key of keys){
   const before=groups[key].length+extended[key].length;
   // 승격 연구 태그(promotedEdge)는 검증한 정의 그대로 둔다(주도주는 이미 조용함 상위, 신규 2개는 조용함 관문 없이 검증).
   groups[key]=groups[key].filter(r=>r.patternDetail.promotedEdge || r.patternDetail.quiet.band!=='noisy');
   extended[key]=extended[key].filter(r=>r.patternDetail.quiet.band!=='noisy');
   quietExcluded[key]=before-groups[key].length-extended[key].length;
 }
 for(const key of keys)for(const list of [groups[key],observed[key],extended[key],research[key]])list.sort((a,b)=>b.score-a.score || a.code.localeCompare(b.code));
 const status=!benchmarks?'missing':rsMissing&&rsMissing===rsChecked?'missing':rsMissing?'partial':'ok';
 process.stdout.write(JSON.stringify({strategyVersion:'chart-first-v2',groups,observed,extended,research,paper,relativeStrength:{version:'my-way-v1',role:'advisory',status,basis:'KOSPI+KOSDAQ',
   checked:rsChecked,missing:rsMissing,filteredOut},
   edgeSignals:{version:'edge-v1',counts:edgeCounts,resmomCut:cut,resmomChecked:resmoms.length,
     benchmarks:benchmarks?'ok':'missing',sectors:sectors?Object.keys(sectors).length:null,
     worstSectors:sectors?Object.entries(sectors).filter(x=>x[1] && x[1].count>=5).sort((a,b)=>a[1].ret5Pct-b[1].ret5Pct).slice(0,3).map(x=>({name:x[0],ret5Pct:x[1].ret5Pct,count:x[1].count})):null},
   quiet:{version:'quiet-v1',role:'filter',excluded:quietExcluded,checked:quietPool.length,ranked:raw.filter(v=>v!=null).length,
     noisyCut:QUIET.noisy,quietCut:QUIET.top,marketRest,kospiMa60,marketRestRole:'reference',
     marketGate:{version:'market-day-v1',basis:'매수 당일 장중 KOSPI',lookback:20,multiplier:1,observationOnly:true}}}));
})().catch(()=>{process.stderr.write('shape worker failed\n');process.exitCode=1;});
