// 2026-12-29 순환매 저녁 눌림: 따로 계산한 자료를 읽고, 걸 가격·손절가를 매수가 기준으로 보이며, 그날 20시가 지나면 매수후보로 보지 않는다.
const assert=require('node:assert/strict'),fs=require('fs');
const src=fs.readFileSync('js/pattern-scan.js','utf8'),py=fs.readFileSync('scripts/cloud-vm/theme_rotation_scan.py','utf8');
const grab=n=>{const i=src.indexOf('function '+n+'(');assert.ok(i>=0,n);let d=0;for(let k=src.indexOf('{',i);k<src.length;k++){if(src[k]=='{')d++;else if(src[k]=='}'){d--;if(!d)return src.slice(i,k+1);}}};
const groups=/var SCANNER_GROUPS = \{[\s\S]*?\n  \};/.exec(src)[0],research=src.slice(src.indexOf('var RESEARCH_EXIT = '),src.indexOf('  // 매수후보로 볼 수 있는 날인지.'));
const krxPrice=v=>{const u=v<2000?1:v<5000?5:v<20000?10:v<50000?50:v<200000?100:v<500000?500:1000;return Math.floor(v/u+1e-9)*u;};
const make=(scanData,now)=>new Function('global','scanData','activeTab','Date','escapeHtml','fmt',groups+research+['buyGate','buyGateHtml','isGeneralScanner','expectedLevels','expectedLevelsHtml','rotationSelection','shapeSelection','rotationEmptyHtml'].map(grab).join('\n')
  +'return {plan:RESEARCH_EXIT.themeRotation.plan,gate:buyGate,gateHtml:buyGateHtml,levels:expectedLevels,html:expectedLevelsHtml,sel:shapeSelection,empty:rotationEmptyHtml};')
  ({NineUI:{krxPrice}},scanData,'themeRotation',class extends Date{static now(){return now;}},String,n=>Number(n).toLocaleString('ko-KR'));
const at=(h,m,d=29)=>Date.UTC(2026,11,d,h-9,m);
const snap=(o={})=>({themeRotation:Object.assign({version:'theme-rotation-v1',status:'ok',orderAuthorized:false,scannedAt:'2026-12-29T06:35:00+00:00',dataDate:'2026-12-29',items:[{code:'000010'}],themes:[{sector:'은행',excessPct:2.5}],marketPct:0.3,marketBlocked:false,coverage:{universe:850,quoted:846}},o)});
let a=make(snap(),at(15,40)),s=a.sel();
assert.equal(s.dataDate,'2026-12-29');assert.equal(s.groups.themeRotation.length,1);
assert.equal(make({shapeSelection:{}},at(15,40)).sel(),null,'일봉 스캔 자료로 대신하지 않는다');
for(const bad of [{version:'x'},{status:'error'},{orderAuthorized:true},{items:null}])assert.equal(make(snap(bad),at(15,40)).sel(),null);
assert.equal(a.gate('themeRotation',s).open,true);
assert.equal(make(snap(),at(19,59)).gate('themeRotation',s).open,true);
assert.equal(make(snap(),at(20,0)).gate('themeRotation',s).open,false);
assert.equal(make(snap(),at(10,0,30)).gate('themeRotation',s).open,false,'다음 날에는 지난 후보');
assert.ok(a.gateHtml(a.gate('themeRotation',s)).includes('20:00까지'));
const x=a.levels(100000,'themeRotation');assert.equal(x.buy,97000);assert.equal(x.stop,90200,'손절은 매수가 기준');assert.equal(x.take,null);
assert.ok(a.html(100000).includes('97,000')&&a.html(100000).includes('저녁에 걸 가격'));
assert.equal(a.levels(null,'themeRotation'),null);
assert.equal(a.levels(100000,'sectorRebound').stop,92000,'다른 검색기 계산은 그대로');
// 화면 규칙과 서버 규칙이 같은 값인지
const num=n=>Number(new RegExp('^'+n+' = ([\\d.]+)','m').exec(py)[1]);
assert.equal(a.plan.dip/100,num('DIP'));assert.ok(py.includes("'stopLossPct': -"+a.plan.stop)&&py.includes("'maxHoldDays': "+a.plan.days)&&py.includes('+'+a.plan.trailArm+'%를 넘으면'));
assert.ok(a.empty(make(snap({items:[],themes:[]}),at(16,0)).sel(),0).includes('없었습니다'));
assert.ok(a.empty(make(snap({items:[],marketBlocked:true,marketPct:-2}),at(16,0)).sel(),0).includes('-2%'));
assert.ok(a.empty(make(snap({items:[]}),at(16,0)).sel(),0).includes('은행 +2.5%p'));
console.log('test_theme_rotation_ui ok');
