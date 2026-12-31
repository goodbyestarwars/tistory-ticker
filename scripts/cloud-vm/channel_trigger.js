// 하락 채널 돌파 장중 판정: owner_alerts.py가 표준입력으로 [{setup, day:{close,open,high,low}}]를 넣으면 판정 배열을 낸다(일품 돌파는 hit 대신 prime).
// 판정식은 화면·밤 스캔과 같은 js/auto-wave.js channelTrigger·channelGrade다. 여기에 조건을 따로 적지 않는다.
const AW=require('../../js/auto-wave.js');
process.stdout.write(JSON.stringify(JSON.parse(require('node:fs').readFileSync(0,'utf8')).map(x=>{const s=AW.channelTrigger(x.setup,x.day);return s==='hit'&&AW.channelGrade(x.setup.topPrice,x.day).prime?'prime':s;})));
