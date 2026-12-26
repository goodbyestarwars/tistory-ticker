// 화면과 같은 chartFlowOf(최근 160봉)를 과거 매일에 적용한다. 그날까지의 봉만 넘긴다. 연구 전용.
const fs=require('fs'),os=require('os'),cp=require('child_process'),AW=require('./auto-wave.js');
const DIR=os.homedir()+'/lab5y/cache/',W=+process.argv[2],N=+process.argv[3],LIM=+process.argv[4]||1e9;
const files=fs.readdirSync(DIR).filter(f=>f.endsWith('.json')).sort().filter((f,i)=>i%N===W).slice(0,LIM);
const out=fs.createWriteStream('flow_'+W+'.txt');let calls=0,t=Date.now();
for(const f of files){let px;try{px=JSON.parse(fs.readFileSync(DIR+f,'utf8')).px}catch(e){continue}
  const b=px.map(r=>({date:String(r[0]),open:+r[1],high:+r[2],low:+r[3],close:+r[4],volume:+r[5]})),keys=[];let amt=0;
  for(let i=0;i<b.length;i++){amt+=b[i].close*b[i].volume;if(i>=20)amt-=b[i-20].close*b[i-20].volume;
    if(i<159||!(amt/20>=1e9)||!(b[i].close>=1000)||!(b[i].volume>0))continue;
    const r=AW.chartFlowOf(b.slice(i-159,i+1));calls++;keys.push(b[i].date+':'+r.key);}
  if(keys.length)out.write(f.slice(0,6)+' '+keys.join(' ')+'\n');}
out.end(()=>console.log(W,files.length,'calls',calls,'sec',(Date.now()-t)/1000));
