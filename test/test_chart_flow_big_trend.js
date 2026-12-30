// 2026-12-23: 큰 흐름이 상승이 아니면 '상승 추세 지속'을 반등으로 옮긴다.
const assert=require('node:assert/strict');
const AW=require('../js/auto-wave.js');
const up={version:'chart-flow-v2',key:'uptrend',label:'상승 추세 지속',stage:'structure_confirmed',reasons:['x']};
assert.equal(AW.applyBigTrend(up,'하락 추세').key,'rebound');
assert.equal(AW.applyBigTrend(up,'횡보·수렴').key,'range_rebound');
assert.equal(AW.applyBigTrend(up,'상승 추세'),up);
const resume={key:'uptrend_resume',stage:'structure_confirmed'};
assert.equal(AW.applyBigTrend(resume,'하락 추세').key,'rebound');
assert.equal(AW.applyBigTrend(resume,'횡보·수렴').key,'range_rebound');
assert.equal(AW.applyBigTrend(resume,'상승 추세'),resume);
assert.equal(AW.applyBigTrend(up,'장기 데이터 부족'),up);
assert.equal(AW.applyBigTrend({key:'downtrend'},'하락 추세').key,'downtrend');
const late={...up,turn:{side:'up',days:14}};
for(const big of ['하락 추세','횡보·수렴'])assert.equal(AW.applyBigTrend(late,big).key,'up_forming','a held breakout is not sent back to rebound');
assert.equal(AW.applyBigTrend(late,'상승 추세'),late);
assert.equal(up.key,'uptrend','input is not mutated');
console.log('PASS big trend gate');
