'use strict';
const fs=require('fs'), vm=require('vm'), assert=require('node:assert/strict');
const source=fs.readFileSync('js/market-temp.js','utf8').replace('global.MarketTemp = MarketTemp;',
  'global.MarketTemp = MarketTemp; global.kricsTest={renderHotTheme_,industryDisplayName_,renderUsSectors_};');
const strip={hidden:true,innerHTML:'',setAttribute(){}};
const sb={window:{},document:{readyState:'loading',addEventListener(){},querySelector:()=>strip},setTimeout,clearTimeout,console};
require('./helpers/load_http_client')(sb);
vm.runInNewContext(source,sb);
const t=sb.window.kricsTest;
t.renderHotTheme_({industry:'전자결제',avg_change_rate:-0.36,trade_amount:426e9,stocks:[
  {name:'하락주',change_rate:-1},{name:'보합주',change_rate:0}]});
assert(!strip.innerHTML.includes('>HOT<'));
assert(strip.innerHTML.includes('최근 장 거래 집중 테마'));
assert(strip.innerHTML.includes('상위 20개 테마 안 거래대금 1위'));
assert(strip.innerHTML.includes('평균 하락 중'));
assert(strip.innerHTML.includes('보합주 0.0% 선두'));
t.renderHotTheme_({industry:'전자결재',avg_change_rate:1.2,stocks:[]});
assert(strip.innerHTML.includes('전자결제'));
assert(strip.innerHTML.includes('>HOT<'));
t.renderHotTheme_({industry:'미확인',avg_change_rate:null,stocks:[]});
assert(!strip.innerHTML.includes('>HOT<'));
assert(!strip.innerHTML.includes('평균 0.00%'));
assert.equal(t.industryDisplayName_('복합기업'),'복합기업');
const data={window:{}};
vm.runInNewContext(fs.readFileSync('data/krics-map.js','utf8'),data);
assert.equal(Object.keys(data.window.KRICS_MAP).length,2562);
assert.equal(data.window.KRICS_META.asOf,'2026-10-30');
assert.equal(data.window.KRICS_MAP['005930'].industry,'반도체 및 디스플레이');
console.log('KRICS browser asset, unchanged official labels, negative/missing HOT and zero-rate leader PASS');
