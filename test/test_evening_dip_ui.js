// 2026-12-29 저녁 눌림 종가배팅 화면: 순환매 계산의 dip 결과를 쓰고, 20:00까지만 매수후보, 저녁 가격은 종가 -5%, 손절 없이 다음 날 시가 매도.
const assert=require('assert'),fs=require('fs');
const src=fs.readFileSync('js/pattern-scan.js','utf8');
const grab=n=>{const i=src.indexOf('function '+n+'(');let d=0,j=src.indexOf('{',i);for(let k=j;k<src.length;k++){if(src[k]==='{')d++;else if(src[k]==='}'&&!--d)return src.slice(i,k+1);}};
const block=re=>re.exec(src)[0];
const make=(scanData,now)=>new Function('global','scanData','activeTab','Date',
  block(/var SCANNER_GROUPS = \{[\s\S]*?\n  \};/)+block(/var RESEARCH_EXIT = \{[\s\S]*?\n  \};/)+grab('isGeneralScanner')+grab('rotationSelection')+grab('dipSelection')+grab('shapeSelection')+grab('buyGate')+grab('expectedLevels')
  +'return {sel:shapeSelection,gate:buyGate,levels:expectedLevels};')({NineUI:{krxPrice:x=>Math.round(x/10)*10}},scanData,'eveningDip',class extends Date{static now(){return now;}});
const at=(h,m)=>Date.parse('2026-12-29T'+String(h).padStart(2,'0')+':'+String(m).padStart(2,'0')+':00+09:00');
const rot={version:'theme-rotation-v1',status:'ok',orderAuthorized:false,scannedAt:'2026-12-29T06:35:00+00:00',dataDate:'2026-12-29',items:[],themes:[],coverage:{universe:850,quoted:850}};
let a=make({themeRotation:Object.assign({},rot,{dip:{version:'evening-dip-v1',status:'ok',orderAuthorized:false,items:[{code:'000010'},{code:'000020'}],marketBlocked:false}})},at(16,0));
const s=a.sel('eveningDip');assert.equal(s.groups.eveningDip.length,2);assert.equal(s.edgeSignals.counts.eveningDip,2);assert.equal(s.dataDate,'2026-12-29');
assert.equal(a.gate('eveningDip',s).open,true);
assert.equal(make({themeRotation:Object.assign({},rot,{dip:s&&{version:'evening-dip-v1',status:'ok',orderAuthorized:false,items:[]}})},at(20,0)).gate('eveningDip',s).open,false,'20:00부터는 지난 후보');
const x=a.levels(100000,'eveningDip');assert.equal(x.buy,95000);assert.equal(x.nextOpen,true);assert.equal(x.stop,null,'손절 가격을 지어내지 않는다');
assert.equal(make({themeRotation:rot},at(16,0)).sel('eveningDip'),null,'dip이 없는 예전 결과는 계산 전');
assert.equal(make({themeRotation:Object.assign({},rot,{dip:{version:'evening-dip-v1',status:'ok',orderAuthorized:true,items:[]}})},at(16,0)).sel('eveningDip'),null,'주문 허가 표시는 받지 않는다');
console.log('test_evening_dip_ui ok');
