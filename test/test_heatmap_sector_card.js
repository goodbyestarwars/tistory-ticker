'use strict';
// 히트맵 업종 정보 창의 집계: 모르는 등락률은 보합·0으로 세지 않고, 상위 섹터는 확실할 때만 보인다.
const fs=require('fs'),path=require('path'),vm=require('vm'),assert=require('node:assert/strict');
const window={addEventListener(){}};
vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../js/us-market-heatmap.js'),'utf8'),{window,document:{addEventListener(){}},console});
const H=window.NineUsHeatmap;
const plain=value=>JSON.parse(JSON.stringify(value));
const rows=[
  {code:'A',sector:'메모리',cap:110,change_rate:10},
  {code:'B',sector:'메모리',cap:100,change_rate:0},
  {code:'C',sector:'메모리',cap:900,change_rate:NaN},
  {code:'D',sector:'장비',cap:90,change_rate:-10},
  {code:'E',sector:'금융',cap:50,change_rate:null}
];
const parents={'메모리':'반도체','장비':'반도체','금융':'금융그룹'};
const memory=H.sectorSummary(rows,'메모리',parents);
assert.deepEqual(plain(memory.members.map(r=>r.code)),['C','A','B']);
assert.deepEqual(plain(memory.counts),{up:1,flat:1,down:0,missing:1});
assert.equal(memory.rate,5);            // 전일 시총 100·100의 +10%·0%, 미확인 C는 제외
assert.equal(memory.parent,'반도체');
assert.equal(memory.parentRate,0);      // +10, 0, -10
const bank=H.sectorSummary(rows,'금융',parents);
assert(Number.isNaN(bank.rate));        // 전부 미확인이면 0이 아니라 미확인
assert.equal(bank.counts.missing,1);
assert.equal(bank.parent,'');           // 상위 섹터에 이 업종뿐이면 생략
assert.equal(H.sectorSummary(rows,'메모리',{}).parent,'');   // S&P 500처럼 상위 분류가 없는 지도
const info=(industry,sector)=>({industry,tossIndustry:sector?{sector}:undefined});
assert.deepEqual(plain(H.parentSectors({1:info('장비','반도체'),2:info('장비','반도체'),3:info('전자','전자부품'),4:info('전자','로봇'),5:info('통신','통신'),6:info('기타')})),{'장비':'반도체'});
console.log('PASS heatmap sector card summary');
