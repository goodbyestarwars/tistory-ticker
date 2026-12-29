'use strict';
// 같은 업종에서 최근 80일 그래프가 닮은 종목 묶음(shapeGroups)
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const source=fs.readFileSync(require.resolve('../js/foreign-flow.js'),'utf8');
const s={};vm.createContext(s);
vm.runInContext(source.slice(source.indexOf('  function swingCurve('),source.indexOf('  // 원본이 바뀌면 flowRowCache')),s);
let seed=7;const rnd=()=>(seed=seed*16807%2147483647)/2147483647;
let id=0;const code=()=>String(++id).padStart(5,'0')+'0';
const wild=()=>[0,10,20,30,40,50,60,70,79].map(x=>[x,rnd()*100,0]);
const wire=()=>[[0,60,0],[15,100,1],[44,2,0],[62,55,1],[70,30,0],[79,45,2]].map(p=>[p[0],p[1]+rnd()*6-3,p[2]]);
const row=(name,industry,swings,more)=>Object.assign({code:code(),name,industry,swings,flowKey:'range',tradingValue:id},more);
const rows=[];
for(let k=0;k<60;k++)for(let i=0;i<6;i++)rows.push(row('무작위'+k+i,'업종'+k,wild()));
for(const n of ['대한','대원','가온','티씨'])rows.push(row(n,'전선·케이블',wire()));
rows.push(row('서남','전선·케이블',[[0,0,0],[40,50,1],[79,100,1]]),row('다른전선','전선·케이블',[[0,0,0],[40,100,1],[79,0,0]]));
// 우선주·스팩·거래 부족·자료 지연은 넣지 않는다
rows.push(row('대원우','전선·케이블',wire(),{code:'006345'}),row('전선스팩','전선·케이블',wire()),row('멈춘전선','전선·케이블',wire(),{flowKey:'inactive'}));
// 한 업종에 두 종목뿐이거나 업종 이름이 뜻이 없으면 묶지 않는다
rows.push(row('둘1','둘업종',wire()),row('둘2','둘업종',wire()));
for(let i=0;i<4;i++)rows.push(row('지주'+i,'지주회사',wire()));
const before=JSON.stringify(rows),groups=s.shapeGroups(rows);
const g=groups.find(x=>x.name==='전선·케이블');
assert.equal(g.total,6);assert.deepEqual([...g.rows].map(r=>r.name),['티씨','가온','대원','대한']);
assert.equal(groups[0],g,'가장 뚜렷한 묶음이 맨 앞');
assert(!groups.some(x=>x.name==='둘업종'||x.name==='지주회사'));
assert(groups.length<=3,'무작위 업종 60곳에서는 거의 생기지 않는다: '+groups.length);
assert.equal(JSON.stringify(rows),before,'입력을 바꾸지 않는다');
// 끝에서만 급등한 종목은 전체 평균이 가까워도 넣지 않는다
const jump=[[0,60,0],[15,100,1],[44,2,0],[62,30,1],[74,12,0],[79,95,2]],calm=()=>[[0,60,0],[15,100,1],[44,2,0],[62,30,1],[74,12,0],[79,15+rnd()*4,2]];
const tail=rows.filter(r=>/^업종/.test(r.industry));
for(const n of ['가','나','다','라'])tail.push(row(n,'끝모양',calm()));
tail.push(row('급등','끝모양',jump));
assert.deepEqual([...s.shapeGroups(tail).find(x=>x.name==='끝모양').rows].map(r=>r.name),['라','다','나','가']);
// 꺾인 때가 같으면 반등 높이가 달라도(30 대 60) 같은 모양이다. 마지막에 혼자 급등한 종목은 뺀다
const real={대한:'1,59,0 5,88,1 9,66,0 12,93,1 13,76,0 14,100,1 19,73,0 21,97,1 44,0,0 48,19,1 54,0,0 55,12,1 56,0,0 62,49,1 70,21,0 79,30,2',
  대원:'1,69,0 14,100,1 19,75,0 22,89,1 43,3,0 48,25,1 54,3,0 55,16,1 56,0,0 62,71,1 63,46,0 67,65,1 70,42,0 79,60,2',
  가온:'5,55,1 8,34,0 14,95,1 17,67,0 22,100,1 25,46,0 26,66,1 33,26,0 36,46,1 44,0,0 48,33,1 54,15,0 55,33,1 58,13,0 61,61,1 79,33,2',
  LS에코:'1,25,0 10,67,1 11,46,0 15,81,1 17,62,0 23,100,1 25,65,0 27,90,1 30,37,0 32,66,1 43,9,0 48,29,1 56,0,0 62,30,1 68,14,0 76,44,1 77,27,0 79,57,2'};
const wires=rows.filter(r=>/^업종/.test(r.industry)).concat(Object.keys(real).map(n=>row(n,'전선',real[n].split(' ').map(p=>p.split(',').map(Number)))));
assert.deepEqual([...s.shapeGroups(wires).find(x=>x.name==='전선').rows].map(r=>r.name),['가온','대원','대한']);
// 목록에서 종목을 누르면 새 창, 막히면 이 화면
const w={opened:[],inline:[],stockUrl:(c,n)=>'/page/stock?code='+c+'&name='+n,openFullDetail:(b,c)=>w.inline.push(c)};
w.global={open:(u,t)=>(w.opened.push([u,t]),w.win)};vm.createContext(w);
vm.runInContext(source.slice(source.indexOf('  function openStockWindow('),source.indexOf('  // 요약 패널의')),w);
w.win={opener:1};w.openStockWindow(null,'001440','대한전선');
assert.deepEqual([w.opened[0][1],w.win.opener,w.inline.length],['_blank',null,0]);
w.win=null;w.openStockWindow(null,'001440','대한전선');assert.deepEqual([...w.inline],['001440']);
// 시장 전체가 같은 모양이면 업종 특징이 아니다
const same=[];for(let k=0;k<20;k++)for(let i=0;i<5;i++)same.push(row('같음'+k+i,'같은업종'+k,wire()));
assert.equal(s.shapeGroups(same).length,0);
console.log('same shape checks passed');
