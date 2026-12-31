// 2026-11-20 검색기 메뉴별 과거 성적 한 줄 회귀: 6개 메뉴 모두 값이 있고, 연구 원문 수치와 같으며, 보장 문구를 붙인다.
const assert=require('node:assert/strict'),fs=require('fs');
const src=fs.readFileSync('js/pattern-scan.js','utf8');
const grab=n=>{const i=src.indexOf('function '+n+'(');let d=0,j=src.indexOf('{',i);for(let k=j;k<src.length;k++){if(src[k]=='{')d++;else if(src[k]=='}'){d--;if(!d)return src.slice(i,k+1);}}};
const card=src.slice(src.indexOf('var MENU_SCORECARD='),src.indexOf('function scorecardHtml(')),track=/var EXIT_TRACK=\{.*\};/.exec(src)[0];
const make=tab=>new Function('var escapeHtml=s=>String(s);var activeTab='+JSON.stringify(tab)+';'+card+grab('scorecardHtml')+'return scorecardHtml();')();
for(const t of ['liveFlow','trendBreakout','bottomFormation','pullbackRebreak','longTermQuality','leaderPullback'])
  assert.ok(/과거 5년 성적/.test(make(t)) && /미래 수익 보장 아님/.test(make(t)),t);
{const h=make('trendBreakout');assert.ok(h.includes('+0.1%p')&&h.includes('-0.2%p')&&h.includes('+0.8%p'));}
assert.ok(make('pullbackRebreak').includes('우위 없음'));
assert.ok(make('leaderPullback').includes('+11.3%')&&make('leaderPullback').includes('2024~2025.6') && make('leaderPullback').includes('이전 매도 기준')&&!make('leaderPullback').includes('검증 통과'));
assert.ok(make('longTermQuality').includes('재무 조건 제외 근사'));
assert.equal(make('unknown'),'');
assert.ok(/<div class="ps-scan-info">'\+market\+researchExitHtml\(activeTab\)\+scorecardHtml\(leaderInfoHtml\(selection\)\)\+'<\/div>/.test(src),'설명 묶음(터미널이 자세히 안으로 옮긴다)');
{ // 주도주 눌림: 매도 기준·실제 추적이 같은 카드 안 행(칩)으로 들어간다
  const mk=sel=>new Function('var escapeHtml=s=>String(s);var activeTab="leaderPullback";function detailFor(){return {};}'+src.slice(src.indexOf('var RESEARCH_EXIT = '),src.indexOf('function buyGate('))+card+track+grab('leaderInfoHtml')+grab('scorecardHtml')+'return scorecardHtml(leaderInfoHtml('+JSON.stringify(sel)+'));')();
  const h=mk({exitTracking:{quietLeaderPullback:{since:'2026-11-13',signals:2,rules:{'exit-v3':{closed:0,open:2,openAvgPct:1.52}}}}});
  assert.ok(h.includes('ps-sc-rows')&&h.includes('매도 기준')&&h.includes('손절 -3%')&&h.includes('익절 +30%')&&h.includes('최대 10거래일')&&!h.includes('<span class="ps-sc-chip">최대 250거래일')&&h.includes('이전 매도 기준으로 집계'),'매도 기준 칩은 자동매매 규칙(exit-sw1)');
  assert.ok(h.includes('실제 추적')&&h.includes('2026-11-13부터')&&h.includes('끝난 매매 없음')&&h.includes('+1.52%'),'실제 추적 행');
  assert.equal((h.match(/<section class="ps-scorecard"/g)||[]).length,1,'카드는 하나');
}
// 2026-12-24 목록 먼저 화면: 호가단위 계산, 규칙 요약은 매도 기준 문구와 같은 수치, 하락장 60일선 매수 금지 문구는 없다.
{
  const shell=fs.readFileSync('js/skin-shell.js','utf8'),at=shell.indexOf('function krxPrice(');
  assert.ok(at>0);
  let d=0,end=at;for(let k=shell.indexOf('{',at);k<shell.length;k++){if(shell[k]=='{')d++;else if(shell[k]=='}'){d--;if(!d){end=k+1;break;}}}
  const krxPrice=new Function(shell.slice(at,end)+'return krxPrice;')();
  assert.equal(krxPrice(30650*0.9),27600);assert.equal(krxPrice(30650*1.2),36800);
  const research=src.slice(src.indexOf('var RESEARCH_EXIT = '),src.indexOf('function researchExitHtml('));
  const run=(tab,sel,body)=>new Function('global','activeTab','sel','var escapeHtml=s=>String(s),fmt=n=>Number(n).toLocaleString("ko-KR");function shapeSelection(){return sel;}'+research+track+grab('ruleSummary')+body)({NineUI:{krxPrice}},tab,sel);
  // 메뉴에 보이는 검색기는 하나도 빠짐없이 규칙 줄에 손절과 익절(또는 최고가 대비) 비율이 있어야 한다.
  {
    const groups=new Function(/var SCANNER_GROUPS = \{[\s\S]*?\n  \};/.exec(src)[0]+'return SCANNER_GROUPS;')();
    const w={};new Function('window',fs.readFileSync('data/scanner-validation.js','utf8'))(w);
    const shown=Object.values(groups).flat().concat(w.SCANNER_VALIDATION.strategies.filter(s=>s.adopted).map(s=>s.key));
    assert.ok(shown.length>=5);
    for(const t of shown){const x=run(t,null,'return ruleSummary().plan;');assert.ok(x&&x.stop>0&&(x.take||x.trail)||x&&x.support===20&&x.days===120||t==='convergeTurn'&&x&&x.floor===true&&x.trail===12&&x.trailArm===15&&x.days===120||t==='summitRest'&&x&&x.floor===true&&x.trail===20&&x.trailArm===20&&x.days===120||t==='channelBreakout'&&x&&x.floor===true&&x.trail===12&&x.trailArm===15&&x.days===20||t==='eveningDip'&&x&&x.dip===5&&x.nextOpen===true&&x.days===1,t+' 손절·익절 기준');}
  }
  // 2026-12-26 사용자 지시: 직접 사고파는 일반검색기는 예상 손절·익절 가격을 보이고, 자동매매 검색기는 비율만 보인다.
  {
    const g=/var SCANNER_GROUPS = \{[\s\S]*?\n  \};/.exec(src)[0],lv=(t,p)=>run(t,null,g+grab('isGeneralScanner')+grab('expectedLevels')+'return expectedLevels('+p+',activeTab);');
    assert.deepEqual([lv('oversoldRebound',30650).stop,lv('oversoldRebound',30650).take],[27600,36800]);
    for(const t of ['sectorRebound'])assert.deepEqual([lv(t,100000).stop,lv(t,100000).take],[92000,120000],t);
    for(const t of ['fanLeader','leaderPullback','bottomTurn','sectorTurn'])assert.equal(lv(t,100000),null,t+' 가격 표시 없음');
    // 급등 후 20일선 눌림은 서버가 준 지지선 가격을 쓰지만, 2026-12-29 메뉴에서 숨겨 일반검색기가 아니므로 가격을 내지 않는다.
    const sp=d=>run('surgePullback',null,g+grab('isGeneralScanner')+grab('expectedLevels')+'return expectedLevels(100000,activeTab,'+JSON.stringify(d)+');');
    assert.equal(sp({surgePullback:{supportPrice:85000}}),null,'숨긴 검색기는 가격 표시 없음');
    assert.equal(sp({}),null,'지지선이 없으면 지어내지 않는다');
    assert.equal(lv('oversoldRebound','null'),null,'가격이 없으면 지어내지 않는다');
  }
  for(const t of ['sectorRebound','sectorTurn','fanLeader','oversoldRebound','bottomTurn']){
    const r=run(t,null,'return {s:ruleSummary(),x:RESEARCH_EXIT[activeTab]};'),p=r.s.plan;
    assert.ok(r.x.exit.includes('손절 -'+p.stop+'%')&&r.x.exit.includes('최대 '+p.days+'거래일')&&r.x.exit.includes(p.take?'익절 +'+p.take+'%':'최고가에서 -'+p.trail+'%'),t+' 규칙');
    assert.ok(r.x.result.includes('거래당 +'+p.avg.toFixed(1)+'%')&&r.x.result.includes('승률 '+p.win+'%'),t+' 성적');
    assert.equal(r.s.track,null,'추적 기록이 없으면 표시하지 않는다');
  }
  assert.equal(run('oversoldRebound',{exitTracking:{oversoldRebound:{rules:{'exit-or1':{closed:12,avgPct:4.5}}}}},'return ruleSummary();').track.avg,4.5);
  assert.ok(!/단타·스윙 매수 금지/.test(src),'하락장 판단은 당일 지수 등락 기준');
}
console.log('test_scanner_scorecard ok');
