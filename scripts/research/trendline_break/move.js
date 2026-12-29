const fs=require('fs'),os=require('os'),AW=require('./js/auto-wave.js'),{replay}=require('./tl.js');const dir=os.homedir()+'/lab5y/cache/';
const T={};let ex=[];
const iso=d=>String(d).replace(/(\d{4})(\d\d)(\d\d)/,'$1-$2-$3');
const [w,W]=[+process.argv[2],3];
fs.readdirSync(dir).filter((f,i)=>i%W===w).forEach(f=>{let b=JSON.parse(fs.readFileSync(dir+f)).px.map(r=>({date:iso(r[0]),open:+r[1],high:+r[2],low:+r[3],close:+r[4],volume:+r[5]})).filter(r=>r.open>0&&r.low>0&&r.high>=Math.max(r.open,r.close)&&r.low<=Math.min(r.open,r.close));
 for(const cut of [0,40,120,250]){const n=b.length-cut;if(n<200)continue;const x=b.slice(0,n),fl=AW.chartFlowOf(x.slice(-160),{}).key;const q=x.slice(-60);let h=0;q.forEach((r,i)=>{if(r.high>q[h].high)h=i});let lo=h;for(let i=h;i<60;i++)if(q[i].low<q[lo].low)lo=i;
  const c=q[59].close,dn=q[lo].low/q[h].high-1,up=c/q[lo].low-1;T.all=(T.all||0)+1;T['현재:'+fl]=(T['현재:'+fl]||0)+1;
  for(const th of [.2,.25,.3])if(dn<=-th&&up>=.1&&c<q[h].high){T['조건'+th]=(T['조건'+th]||0)+1;T['조건'+th+' 중 '+fl]=(T['조건'+th+' 중 '+fl]||0)+1;}}
});console.log(JSON.stringify(T));
