'use strict';
// 2026-12-25(금) 한국·미국 동시 휴장 점검에서 찾은 문제의 회귀 시험. 주말이 아닌 휴장일을 기준으로 본다.
require('./helpers/common_runtime');
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const read=f=>fs.readFileSync(f,'utf8').replace(/\r\n/g,'\n');
const shell=read('js/skin-shell.js'),anchor=shell.indexOf('  var KST_OFFSET_MS');
const scope={window:{}};vm.runInNewContext(shell.slice(shell.lastIndexOf('(function (global)',anchor),shell.indexOf('})(window);',anchor)+11),scope);
const hours=scope.window.MarketHours,at=s=>new Date(s);
function fn(file,name){const s=read(file),m=new RegExp('^ *function '+name+'\\(','m').exec(s);const pad=/^ */.exec(m[0])[0];return s.slice(m.index,s.indexOf('\n'+pad+'}',m.index)+pad.length+2);}
function fixed(now){return class extends Date{constructor(...a){super(...(a.length?a:[now]));}static now(){return new Date(now).getTime();}};}

test('이번 주 국내 거래가 끝났는지·마지막 거래일·미국 휴장 이유',()=>{
  for(const [now,done] of [['2026-12-24T09:00:00+09:00',false],['2026-12-25T09:00:00+09:00',true],['2026-12-26T09:00:00+09:00',true],
    ['2026-12-28T09:00:00+09:00',false],['2026-12-30T09:00:00+09:00',false],['2026-12-31T09:00:00+09:00',true],['2027-01-01T09:00:00+09:00',true]])assert.equal(hours.krWeekDone(at(now)),done,now);
  for(const [now,kr,us] of [['2026-12-25T09:00:00+09:00','2026-12-24','2026-12-24'],['2026-12-28T08:00:00+09:00','2026-12-24','2026-12-24'],
    ['2026-12-28T16:00:00+09:00','2026-12-28','2026-12-24'],['2026-12-25T02:00:00+09:00','2026-12-24','2026-12-23'],['2026-12-31T10:00:00+09:00','2026-12-30','2026-12-30']]){
    assert.equal(hours.lastKrSessionDate(at(now)),kr,now);assert.equal(hours.lastUsSessionDate(at(now)),us,now);
  }
  assert.equal(hours.usRestReason(at('2026-12-25T09:00:00+09:00')),'성탄절');
  assert.equal(hours.usRestReason(at('2026-12-25T02:00:00+09:00')),'');      // 24일 정규장 중
  assert.equal(hours.usRestReason(at('2026-12-27T09:00:00+09:00')),'주말');
  assert.equal(hours.usRestReason(at('2026-12-29T12:00:00+09:00')),'');
});
test('종목판은 받은 시각을 마감 시각처럼 적지 않는다',()=>{
  const label=(now,market)=>vm.runInNewContext(['isUsRegularSessionOpen','krSession','isMarketLive','usSessionLabel','updatedLabel'].map(n=>fn('js/home-realtime-table.js',n)).join('\n')
    +';[updatedLabel(market),usSessionLabel()]',{Date:fixed(now),market,isWeekendInKst:()=>false,global:{MarketHours:Object.fromEntries(Object.entries(hours).map(([k,v])=>[k,typeof v==='function'?d=>v(d||new Date(now)):v]))}});
  assert.deepEqual([...label('2026-12-25T08:56:00+09:00','domestic')],['12/24 마감 순위','미국시장 · 휴장(성탄절)']);
  assert.equal(label('2026-12-25T08:56:00+09:00','us')[0],'12/24 마감 순위');
  assert.match(label('2026-12-28T10:00:00+09:00','domestic')[0],/^실시간 · /);
  assert.match(label('2026-12-28T20:00:00+09:00','us')[0],/^프리마켓 · /);
});
test('휴장 지면: 쉬는 이유와 다음 주 일정',()=>{
  const run=(now,code)=>vm.runInNewContext(['scheduleWindow','restReasonText'].map(n=>fn('js/home-weekly-report.js',n)).join('\n')+';'+code,{Date,now:at(now),window:{MarketHours:hours},global:{MarketHours:hours}});
  assert.equal(run('2026-12-25T09:00:00+09:00','restReasonText(now)'),'성탄절 · 한국·미국 휴장');
  assert.equal(run('2026-12-26T09:00:00+09:00','restReasonText(now)'),'');
  assert.equal(run('2026-12-29T09:00:00+09:00','restReasonText(now)'),'');
  const week=now=>run(now,'(r=>[r.startIso,r.endIso,r.title])(scheduleWindow(now))');
  assert.deepEqual([...week('2026-12-25T09:00:00+09:00')],['2026-12-28','2027-01-02','다음 주 주요 일정']);
  assert.deepEqual([...week('2026-12-31T09:00:00+09:00')],['2027-01-04','2027-01-09','다음 주 주요 일정']);
  assert.deepEqual([...week('2026-12-24T09:00:00+09:00')],['2026-12-21','2026-12-26','이번 주 주요 일정']);
});
test('휴장·조기 마감은 지표가 아니다',()=>{
  const window={NineHttp:{}};vm.runInNewContext(read('js/stock-calendar.js'),{window,document:{addEventListener(){}}});
  const kind=title=>window.StockCalendar.describe({source:'econ',title}).kind;
  assert.equal(kind('🇰🇷 한국거래소(KRX) 휴장|주요'),'휴장');assert.equal(kind('🇺🇸 뉴욕증권거래소 정규장 조기 마감|주요'),'단축');assert.equal(kind('🇺🇸 소비자물가지수(CPI)|주요'),'지표');
});
test('마감 뒤 거래량은 하루 전체 값과 거래일로 표시한다',()=>{
  const volume={status:'ok',basis:'session-total',lookbackDays:9,tradeDate:'2026-12-24',shortSession:true,eligible:100,total:100,current:32,baseline:100,index100:32};
  const entry={status:'ok',total:100,retrievedAt:new Date().toISOString(),volumeIndex:volume};
  const model=e=>vm.runInNewContext(fn('js/skin-main.js','homeParticipationModel')+';homeParticipationModel("us",{byIndex:{SP500:e}})[0]',{e,Date,isFinite});
  const m=model(entry);assert.equal(m.volume,null);assert.equal(m.last.day,'2026-12-24');assert.equal(m.last.short,true);
  assert.equal(model({...entry,volumeIndex:{...volume,tradeDate:''}}).last,null);
});
test('증시온도: 휴장일에는 자료의 거래일을 쓰고, 브리핑 미리보기는 확정으로 적지 않는다',()=>{
  const s=read('js/market-temp.js');
  assert.match(s,/b\.status === 'preview'\) \{\n\s+return '미국 '/);
  const word=now=>vm.runInNewContext(fn('js/market-temp.js','ymdLabel_')+fn('js/market-temp.js','dayWord_')+';dayWord_()',{Date:fixed(now),global:{MarketHours:{isKrTradingDay:hours.isKrTradingDay,lastKrSessionDate:()=>hours.lastKrSessionDate(at(now))}}});
  assert.equal(word('2026-12-25T09:00:00+09:00'),'12/24');assert.equal(word('2026-12-28T09:00:00+09:00'),'오늘');
});
test('한국·미국이 모두 쉬는 밤에는 가상자산(closed)을 유지하고 나머지 전환은 그대로다',()=>{
  for(const [now,market] of [
    ['2026-12-25T06:30:00+09:00','us'],['2026-12-25T09:00:00+09:00','closed'],['2026-12-25T20:59:00+09:00','closed'],['2026-12-25T21:00:00+09:00','closed'],
    ['2026-12-26T00:30:00+09:00','closed'],['2026-12-26T09:59:00+09:00','closed'],['2026-12-26T12:00:00+09:00','closed'],
    ['2027-01-01T22:00:00+09:00','closed'],['2026-12-31T22:00:00+09:00','us'],           // 12/31은 한국만 휴장
    ['2027-01-18T22:00:00+09:00','us'],['2027-01-19T06:00:00+09:00','us'],               // 마틴 루서 킹의 날: 미국만 휴장
    ['2026-12-28T10:00:00+09:00','domestic'],['2026-12-28T21:00:00+09:00','us']])assert.equal(hours.homeMarket(at(now)),market,now);
});
