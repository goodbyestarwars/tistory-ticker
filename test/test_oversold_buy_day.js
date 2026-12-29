// 2026-12-25 사용자 승인: 낙폭과대 반등은 41종목 이상 걸린 날의 성적이 좋다. 2026-12-29 사용자 지시로 후보를 가르지 않고 참고 문구만 보인다.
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
for(const n of [1,87]){const h=api.html(api.gate('oversoldRebound',sel(n)));assert.ok(h.includes('오늘 '+n+'종목')&&h.includes('41종목 이상')&&!/관찰|사지 않는/.test(h));}
assert.equal(api.html(null),'');
// 처음 여는 검색기: 후보가 있는 첫 검색기. 화면 어디에도 '관찰' 구분이 없다.
const pick=new Function('keys','counts',grab(term,'firstWithRows')+'return firstWithRows(keys,counts);');
assert.equal(pick(['a','b','c'],{a:0,b:1,c:2}),'b');
assert.equal(pick(['a'],{a:0}),undefined);
const shown=t=>t.split('\n').filter(l=>!/^\s*(\/\/|\*|\/\*)/.test(l)).join('\n');
for(const [name,t] of [['검색기',src],['검색기 목록',term],['증시온도',mt]])assert.ok(!shown(t).includes('관찰'),name+' 화면 문구에 관찰이 남아 있다');
console.log('test_oversold_buy_day ok');
