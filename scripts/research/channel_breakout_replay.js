// 하락 채널 돌파(channel-breakout-v1)를 종목별 과거 일봉에 하루씩 돌려 본다. 연구 전용.
// 실행: node channel_breakout_replay.js <일봉 폴더> <순번> <나눌 수> > sig_<순번>.jsonl  (순번별로 동시에 실행)
// 일봉 파일은 종목별 JSON [[날짜,시가,고가,저가,종가,거래량],...]. 판정은 화면·서버와 같은 js/auto-wave.js를 쓴다.
const fs=require('fs'),path=require('path'),AW=require(process.env.AUTO_WAVE||'../../js/auto-wave.js'),dir=process.argv[2],k=+process.argv[3],of=+process.argv[4];
fs.readdirSync(dir).sort().forEach((f,x)=>{if(x%of!==k)return;
 const b=JSON.parse(fs.readFileSync(path.join(dir,f))).map(r=>({date:r[0],open:r[1],high:r[2],low:r[3],close:r[4],volume:r[5]}));let v=0;
 for(let i=0;i<b.length;i++){v+=b[i].close*b[i].volume-(i>=20?b[i-20].close*b[i-20].volume:0);if(i<230||v/20<9e8||b[i].close<1000)continue;
  const h=AW.channelBreakoutOf(b.slice(Math.max(0,i-319),i+1)).hit;if(h)console.log(JSON.stringify(Object.assign(h,{code:f.slice(0,6),i,d:b[i].date,amt:v/20/1e8})));}});
