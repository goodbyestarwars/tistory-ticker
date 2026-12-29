const J=JSON.parse(require('fs').readFileSync('ev2.json'));const G={};J.ev.forEach(e=>{if(e.kind==='conf'&&e.bk10!=null)(G[e.k]=G[e.k]||[]).push(e)});
const av=a=>a.reduce((x,y)=>x+y,0)/a.length,md=a=>a.slice().sort((x,y)=>x-y)[a.length>>1],p=(a,k)=>(100*av(a.map(e=>e[k]))).toFixed(1);
console.log('규칙|확정수|선위복귀10일|20일|크게되돌림10일|선아래 첫날부터 평균/중간|그사이 추가이동|앞/뒤 복귀10일');
for(const k in G){const c=G[k];console.log([k,c.length,p(c,'bk10'),p(c,'bk20'),p(c,'rev'),av(c.map(e=>e.dl0)).toFixed(1)+'/'+md(c.map(e=>e.dl0)),av(c.map(e=>e.slip0)).toFixed(1),p(c.filter(e=>e.d<20240101),'bk10')+'/'+p(c.filter(e=>e.d>=20240101),'bk10')].join(' | '))}
