'use strict';
// 운영 판정식(js/auto-wave.js) 4개를 과거 일봉에 하루씩 대입한다. 운영과 같이 최근 320봉만 준다. 연구 전용. node five_signals.js <나눔 번호> <나눔 수>
const fs=require('fs'),AW=require('./auto-wave.js'),k=+process.argv[2],of=+process.argv[3];
const FN={fan:AW.fanLeaderOf,turn:AW.bottomTurnOf,surge:AW.surgePullbackOf,conv:AW.convergeTurnOf};
fs.readdirSync('bars').sort().forEach((f,x)=>{ if(x%of!==k)return;
  const b=JSON.parse(fs.readFileSync('bars/'+f)).map(r=>({date:r[0],open:r[1],high:r[2],low:r[3],close:r[4],volume:r[5]}));
  let v=0;
  for(let i=0;i<b.length;i++){ v+=b[i].close*b[i].volume-(i>=20?b[i-20].close*b[i-20].volume:0);
    if(i<66||v/20<9e8||b[i].close<1000)continue;
    const w=b.slice(Math.max(0,i-319),i+1);
    for(const n in FN){const h=FN[n](w).hit; if(h)console.log(JSON.stringify({s:n,code:f.slice(0,6),d:b[i].date,i,amt:v/20/1e8,
      line:n==='surge'?h.supportPrice:n==='conv'?h.bottomPrice:0,rank:n==='fan'?h.ret60Pct:n==='turn'?-h.belowMa60Pct:n==='surge'?h.fromHighPct:-h.toTopPct}));}
  }});
