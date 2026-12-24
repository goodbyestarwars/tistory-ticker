// 2026-12-25 사용자 승인: 낙폭과대 반등은 41종목 이상 걸린 날만 매수후보, 그보다 적은 날은 관찰만.
const assert=require('node:assert/strict'),fs=require('fs');
const src=fs.readFileSync('js/pattern-scan.js','utf8'),mt=fs.readFileSync('js/market-temp.js','utf8'),term=fs.readFileSync('js/scanner-terminal.js','utf8');
const grab=(s,n)=>{const i=s.indexOf('function '+n+'(');let d=0;for(let k=s.indexOf('{',i);k<s.length;k++){if(s[k]=='{')d++;else if(s[k]=='}'){d--;if(!d)return s.slice(i,k+1);}}};
const research=src.slice(src.indexOf('var RESEARCH_EXIT = '),src.indexOf('  // 매수후보로 볼 수 있는 날인지.'));
const api=new Function(research+grab(src,'buyGate')+grab(src,'buyGateHtml')+'return {gate:buyGate,html:buyGateHtml,research:RESEARCH_EXIT};')();
const sel=n=>({edgeSignals:{counts:{oversoldRebound:n,sectorRebound:1}}});
assert.deepEqual(api.gate('oversoldRebound',sel(1)),{min:41,count:1,open:false});
assert.equal(api.gate('oversoldRebound',sel(40)).open,false);
assert.equal(api.gate('oversoldRebound',sel(41)).open,true);
assert.equal(api.gate('sectorRebound',sel(1)),null,'다른 검색기는 그대로');
assert.equal(api.gate('oversoldRebound',null),null);
for(const s of [{},sel(null),sel(undefined)]){const g=api.gate('oversoldRebound',s);assert.equal(g.count,null);assert.equal(g.open,false,'집계가 없으면 매수후보로 올리지 않는다');assert.ok(api.html(g).includes('확인하지 못했습니다'));}
assert.ok(api.html(api.gate('oversoldRebound',sel(1))).includes('오늘은 사지 않는 날')&&api.html(api.gate('oversoldRebound',sel(87))).includes('매수후보로 보는 날'));
assert.equal(api.html(null),'');
assert.equal(Number(/SCAN_BUY_MIN_ = \{ oversoldRebound: (\d+) \}/.exec(mt)[1]),api.research.oversoldRebound.buyMin,'증시온도와 검색기 기준이 같다');
// 처음 여는 검색기: 매수후보가 있는 곳 먼저, 없으면 관찰만 있는 곳
const pick=new Function('watch','keys','counts','var T=function(){return {watchOnly:function(k){return !!watch[k];}};};'+grab(term,'watchOnly')+grab(term,'firstWithRows')+'return firstWithRows(keys,counts);');
assert.equal(pick({b:1},['a','b','c'],{a:0,b:1,c:2}),'c');
assert.equal(pick({b:1},['a','b','c'],{a:0,b:1,c:0}),'b');
assert.equal(pick({},['a'],{a:0}),undefined);
console.log('test_oversold_buy_day ok');
