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
// 시장 전체가 같은 모양이면 업종 특징이 아니다
const same=[];for(let k=0;k<20;k++)for(let i=0;i<5;i++)same.push(row('같음'+k+i,'같은업종'+k,wire()));
assert.equal(s.shapeGroups(same).length,0);
console.log('same shape checks passed');
