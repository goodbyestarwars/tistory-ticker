'use strict';
const assert=require('node:assert/strict'),AW=require('../js/auto-wave.js');
function bars(points,step=10){
  const values=[];
  for(let i=1;i<points.length;i++)for(let j=0;j<step;j++)values.push(points[i-1]+(points[i]-points[i-1])*j/step);
  values.push(points.at(-1));
  return values.map((c,i)=>({date:new Date(Date.UTC(2025,0,i+1)).toISOString().slice(0,10),open:c,high:c+.5,low:c-.5,close:c,volume:1000}));
}
const downBounce=bars([150,147,142,138,133,128,123,118,113,108,103,100,103,102,104,103]);
const turn=bars([150,147,142,138,133,128,123,118,113,108,100,115,103,119,116,122]);
const resume=bars([60,70,65,80,75,90,85,100,95,110,105,120,115,130,125,140]);
const wedge=bars([100,120,90,115,95,110,97,108,98,107,99,106,100,105,101,104]);
let checked=0;
function test(name,fn){fn();checked++;console.log('PASS',name);}
test('decline and small sideways bounce is described as bottoming, not a turn',()=>assert.equal(AW.chartFlowOf(downBounce).key,'bottoming'));
test('low retest, resistance break and follow-through become upturn',()=>assert.equal(AW.chartFlowOf(turn).key,'upturn'));
test('previous rising lows distinguish resumption',()=>assert.equal(AW.chartFlowOf(resume).key,'uptrend_resume'));
test('smooth rise without a recent reversal remains uptrend',()=>assert.equal(AW.chartFlowOf(bars(Array.from({length:17},(_,i)=>100+i*4))).key,'uptrend'));
test('smooth decline is downtrend rather than compression',()=>assert.equal(AW.chartFlowOf(bars(Array.from({length:17},(_,i)=>200-i*4))).key,'downtrend'));
test('reflected top structure is a downturn',()=>{
  const top=turn.map(r=>({...r,open:300-r.open,close:300-r.close,high:300-r.low,low:300-r.high}));
  assert.equal(AW.chartFlowOf(top).key,'downturn');
});
test('both boundaries narrowing inside a repeated wedge',()=>assert.equal(AW.chartFlowOf(wedge).key,'compression'));
test('a first V bounce with no retest is withheld',()=>{
  const v=bars([150,147,142,138,133,128,123,118,113,108,103,100,105,110,115,120]);
  assert.notEqual(AW.chartFlowOf(v).key,'upturn');
});
test('broken support cancels a reversal',()=>{
  const broken=turn.slice();for(let i=broken.length-8;i<broken.length;i++)broken[i]={...broken[i],open:98,close:98,low:97.5,high:98.5};
  assert.notEqual(AW.chartFlowOf(broken).key,'upturn');
});
test('one day above resistance does not confirm',()=>{
  const first=turn.slice(0,130);first[first.length-1]={...first.at(-1),open:160,close:160,low:159,high:161};
  assert.notEqual(AW.chartFlowOf(first).key,'upturn');
});
test('short history, missing prices and duplicate dates are visible data categories',()=>{
  assert.equal(AW.chartFlowOf(turn.slice(-50)).key,'short_history');
  const missing=turn.map(r=>({...r}));missing.at(-1).high=NaN;assert.equal(AW.chartFlowOf(missing).key,'data_error');
  missing.at(-1).high=123;missing.at(-1).date=missing.at(-2).date;assert.equal(AW.chartFlowOf(missing).key,'data_error');
});
test('flat and suspended prices are not compression',()=>{
  const flat=bars(Array(17).fill(100)).map(r=>({...r,high:100,low:100,volume:0}));
  assert.equal(AW.chartFlowOf(flat).key,'inactive');
});
test('stale data remains visible with its actual date',()=>{
  const flow=AW.chartFlowOf(turn,{asOf:'2026-12-16'});
  assert.equal(flow.key,'data_stale');assert.equal(flow.asOf,turn.at(-1).date);
});
test('daily gap movement is valid even when a bar has zero intraday range',()=>{
  const gap=bars(Array.from({length:17},(_,i)=>100+i*4)).map(r=>({...r,high:r.close,low:r.close}));
  assert.notEqual(AW.chartFlowOf(gap).key,'inactive');
});
test('every valid price prefix has a descriptive or data category',()=>{
  const allowed=new Set(['upturn','uptrend_resume','uptrend','compression','downturn','downtrend','rebound','pullback','bottoming','topping','range','mixed','up_forming','down_forming','inactive','short_history']);
  for(const input of [turn,resume,wedge,downBounce])for(let n=1;n<=input.length;n++){
    const flow=AW.chartFlowOf(input.slice(0,n));assert.ok(allowed.has(flow.key));assert.equal(flow.version,'chart-flow-v2');
  }
});
test('price scaling preserves classification',()=>{
  for(const input of [turn,resume,wedge,downBounce])for(const scale of [.1,10,1000]){
    const scaled=input.map(r=>({...r,open:r.open*scale,high:r.high*scale,low:r.low*scale,close:r.close*scale}));
    assert.equal(AW.chartFlowOf(scaled).key,AW.chartFlowOf(input).key);
  }
});
test('classification does not mutate input or the legacy engine output',()=>{
  const before=JSON.stringify(turn),legacy=JSON.stringify(AW.analyze(turn));
  AW.chartFlowOf(turn);assert.equal(JSON.stringify(turn),before);assert.equal(JSON.stringify(AW.analyze(turn)),legacy);
});
test('browser and worker use the same exported function',()=>{
  const fs=require('node:fs'),vm=require('node:vm'),sandbox={};vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(require.resolve('../js/auto-wave.js'),'utf8'),sandbox);
  assert.equal(JSON.stringify(sandbox.AutoWave.chartFlowOf(turn)),JSON.stringify(AW.chartFlowOf(turn)));
});
test('a turn leaves its category after ten sessions but keeps its breakout',()=>{
  const mirror=rows=>rows.map(r=>({...r,open:300-r.open,close:300-r.close,high:300-r.low,low:300-r.high}));
  const seen={up:new Set(),down:new Set()};
  for(let extra=0;extra<=14;extra++){
    const input=turn.slice();
    for(let k=1;k<=extra;k++){const c=122+k*.3;input.push({date:new Date(Date.UTC(2025,0,turn.length+k)).toISOString().slice(0,10),open:c,high:c+.5,low:c-.5,close:c,volume:1000});}
    for(const [side,rows,key,later] of [['up',input,'upturn',['uptrend','up_forming']],['down',mirror(input),'downturn',['downtrend','down_forming']]]){
      const flow=AW.chartFlowOf(rows);if(!flow.turn)continue;
      assert.equal(flow.turn.side,side);assert.ok(flow.turn.days>=3);
      if(flow.turn.days<=10)assert.equal(flow.key,key);else assert.ok(later.includes(flow.key),flow.key);
      seen[side].add(flow.turn.days<=10?'early':'late');
    }
  }
  assert.equal(seen.up.size,2);assert.equal(seen.down.size,2);
});
test('a new category needs two days, big moves and turns do not',()=>{
  const near=turn.slice();
  let settledChanges=0,rawChanges=0,moving=0;
  for(const input of [turn,resume,wedge,downBounce,...[3,5,7].map(p=>bars(Array.from({length:22},(_,i)=>100+6*Math.sin(i*p/4)+i*.3)))]){
    let before=null,rawBefore=null;
    for(let n=100;n<=input.length;n++){
      const rows=input.slice(0,n),copy=JSON.stringify(rows),raw=AW.chartFlowOf(rows),flow=AW.settledFlowOf(rows,()=>'상승 추세');
      assert.equal(JSON.stringify(rows),copy);
      if(raw.key==='upturn'||raw.key==='downturn')assert.equal(flow.key,raw.key,'turns move at once');
      if(flow.turn&&flow.turn.days>10)assert.ok(flow.key!=='upturn'&&flow.key!=='downturn');
      if(flow.moving){moving++;assert.equal(flow.moving.days,1);assert.equal(flow.moving.key,raw.key);assert.notEqual(flow.key,raw.key);}
      else assert.equal(flow.key,raw.key);
      if(before!==null){settledChanges+=flow.key!==before;rawChanges+=raw.key!==rawBefore;}
      before=flow.key;rawBefore=raw.key;
    }
  }
  assert.ok(moving>0);assert.ok(settledChanges<=rawChanges);
  assert.equal(AW.settledFlowOf([],null).key,'data_error');
  assert.equal(AW.settledFlowOf(turn,null,{asOf:'2026-12-16'}).key,'data_stale','data state is shown at once');
  assert.deepEqual(AW.settledFlowOf(near,(rows,back)=>{assert.equal(rows.length,near.length-back);return '상승 추세';}).asOf,near.at(-1).date);
});
console.log(checked+' chart-flow cases passed');
