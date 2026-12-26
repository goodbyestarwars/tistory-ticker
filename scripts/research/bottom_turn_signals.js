'use strict';
// 운영 검출식(js/auto-wave.js bottomTurnOf)을 5년 일봉에 그대로 대입해 신호를 뽑는다. 하루씩 최근 320봉만 준다(운영과 같은 길이). 연구 전용.
// node bottom_turn_signals.js <auto-wave.js> <cache 폴더> <나눔 번호> <나눔 수>
const fs=require('node:fs'),path=require('node:path');const AW=require(path.resolve(process.argv[2]));
const dir=process.argv[3],k=+process.argv[4],of=+process.argv[5];
fs.readdirSync(dir).filter(f=>f.endsWith('.json')).sort().forEach((f,x)=>{
  if(x%of!==k)return;
  const b=JSON.parse(fs.readFileSync(path.join(dir,f))).px.map(r=>({date:String(r[0]),open:+r[1],high:+r[2],low:+r[3],close:+r[4],volume:+r[5]}));
  let s=0;
  for(let i=0;i<b.length;i++){
    s+=b[i].close-(i>=60?b[i-60].close:0);
    if(i<130 || b[i].close>s/60*.71 || !(b[i].volume>0))continue;       // 60일선 조건에서 확실히 떨어지는 날은 건너뛴다
    const h=AW.bottomTurnOf(b.slice(Math.max(0,i-319),i+1)).hit;
    if(h)console.log(JSON.stringify({code:f.slice(0,6),date:b[i].date,i,cci:h.cci20,ma:h.belowMa60Pct,div:h.macdNow-h.macdPrev,prev:h.macdPrev}));
  }
});
