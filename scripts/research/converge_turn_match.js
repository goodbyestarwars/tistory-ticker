// 연구식(pe.pkl)과 검색기 함수의 종목·날짜 대조. 하루에 320봉 창으로 자른 운영과 같은 입력. 사용: node converge_turn_match.js auto-wave.js 몫 조각
const fs=require('fs'),os=require('os'),AW=require(require('path').resolve(process.argv[2])),dir=os.homedir()+'/lab5y/cache/',[k,m]=[+process.argv[3],+process.argv[4]];
fs.readdirSync(dir).filter(f=>f.endsWith('.json')).forEach((f,ix)=>{if(ix%m!==k)return;const b=JSON.parse(fs.readFileSync(dir+f)).px.filter(r=>r[1]>0&&r[3]>0&&r[5]>0).map(r=>({date:String(r[0]),open:+r[1],high:+r[2],low:+r[3],close:+r[4],volume:+r[5]}));
 if(b.length<150)return;for(let i=65;i<b.length-1;i++){const h=AW.convergeTurnOf(b.slice(Math.max(0,i-319),i+1)).hit;if(h)console.log(f.slice(0,-5)+','+b[i].date+','+h.days);}});
