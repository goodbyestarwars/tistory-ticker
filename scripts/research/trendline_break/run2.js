'use strict';
const fs=require('fs'),path=require('path'),os=require('os'),{Worker,isMainThread,parentPort,workerData}=require('worker_threads'),{replay}=require('./tl.js');
const dir=os.homedir()+'/lab5y/cache/';
const base={N:3};
const CFG={};for(const dir of [1,-1])for(const N of [1,2,3,4,5])for(const k of [.35,.5]){CFG[(dir>0?'':'저항 ')+'거리 '+N+'봉 여유'+k]={N,tolK:k,dir};if(N>1&&N<5)CFG[(dir>0?'':'저항 ')+'pass '+N+'봉 여유'+k]={N,tolK:k,dir,pass:true};}
for(const m of [4,5,7])CFG['pass 3봉 여유0.35 머묾'+m]={N:3,pass:true,maxStay:m};
function load(f){return JSON.parse(fs.readFileSync(dir+f)).px.map(r=>({date:+r[0],open:+r[1],high:+r[2],low:+r[3],close:+r[4],volume:+r[5]})).filter(r=>r.open>0&&r.low>0&&r.volume>0&&r.high>=r.low);}
if(isMainThread){
 const files=fs.readdirSync(dir).filter(f=>/^\d{6}\.json$/.test(f)),W=3,res=[];let done=0;
 for(let w=0;w<W;w++)new Worker(__filename,{workerData:files.filter((_,i)=>i%W===w)}).on('message',m=>{res.push(m);if(++done===W)fin(res)}).on('error',e=>{console.error(e);process.exit(1)});
 function fin(res){
  const mk={};res.forEach(r=>{for(const d in r.mk){const a=mk[d]=mk[d]||{};for(const h in r.mk[d]){a[h]=a[h]||[0,0];a[h][0]+=r.mk[d][h][0];a[h][1]+=r.mk[d][h][1];}}});
  fs.writeFileSync('ev2.json',JSON.stringify({mk,ev:[].concat(...res.map(r=>r.ev)),day:res.map(r=>r.day),n:res.reduce((a,r)=>a+r.n,0)}));
 }
}else{
 const mk={},ev=[],day={};let n=0;
 for(const f of workerData){let b;try{b=load(f)}catch(e){continue}if(b.length<200)continue;n++;
  const val=b.map(x=>x.close*x.volume),ok=t=>{let s=0;for(let i=t-19;i<=t;i++)s+=val[i];return s/20>=1e9&&b[t].close>=1000;};
  for(let t=62;t<b.length-1;t++){if(!ok(t))continue;const m=mk[b[t].date]=mk[b[t].date]||{};for(const h of [10,20])if(t+h<b.length){const x=m[h]=m[h]||[0,0];x[0]+=b[t+h].close/b[t].close-1;x[1]++;}}
  for(const k in CFG){const o=CFG[k],r=replay(b,o),s=o.dir||1,D=day[k]=day[k]||{};
   for(const d of r.days)if(ok(d.t)){const kk=d.st;D[kk]=(D[kk]||0)+1;if(d.unclear)D.unclear=(D.unclear||0)+1;D.all=(D.all||0)+1;}
   for(const e of r.ev){if(!ok(e.end))continue;const row={k,c:f.slice(0,6),d0:b[e.t].date,d:b[e.end].date,kind:e.kind,cnt:e.cnt};
    if(e.kind==='conf'){const L=e.line;row.delay=e.end-e.t;row.slip=(b[e.end].close/b[e.t].close-1)*100;row.gap=(b[e.end].close/e.v-1)*100;
     {const at=i=>L.p+L.m*(i-L.a);let q0=e.t;while(q0-1>L.b&&s*b[q0-1].close<at(q0-1))q0--;row.dl0=e.end-q0;row.slip0=s*(b[e.end].close/b[q0].close-1)*100;
      if(e.end+20<b.length){row.bk10=0;row.bk20=0;for(let i=1;i<=20;i++)if(s*b[e.end+i].close>at(e.end+i)){if(i<=10)row.bk10=1;row.bk20=1;break;}
       // 사지 않고 본 뒤: 확정가보다 10일 안에 2변동폭 이상 되돌아 오른 비율(선이 움직이는 효과 제거)
       let a=0;for(let i=e.end-14;i<e.end;i++)a+=Math.max(b[i].high-b[i].low,Math.abs(b[i].high-b[i-1].close),Math.abs(b[i].low-b[i-1].close))/14;row.rev=0;for(let i=1;i<=10;i++)if(s*(b[e.end+i].close-b[e.end].close)>2*a){row.rev=1;break;}}}
     if(e.end+10<b.length){row.back=0;for(let i=1;i<=10;i++)if(s*b[e.end+i].close>L.p+L.m*(e.end+i-L.a)+e.tol){row.back=i;break;}row.r10=b[e.end+10].close/b[e.end].close-1;}
     if(e.end+20<b.length)row.r20=b[e.end+20].close/b[e.end].close-1;
     // 확정 전날까지 알 수 있던 마지막 점의 꼬리(수평 저점)
     const lv=s>0?b[L.b].low:b[L.b].high;row.hbrk=0;let q=0;for(let i=0;i<=20&&e.end+i<b.length;i++){q=s*(lv-b[e.end+i].close)>e.tol?q+1:0;if(q>=3){row.hbrk=1;break;}}}
    ev.push(row);}
  }}
 parentPort.postMessage({mk,ev,day,n});
}
