'use strict';
// One streaming worker, shared with the browser chart; no data providers.
const fs=require('node:fs'),readline=require('node:readline');
const AW=require('../../js/auto-wave.js');
(async function(){
  const rows=[];
  for await(const line of readline.createInterface({input:fs.createReadStream(process.argv[2]),crlfDelay:Infinity})){
    if(!line.trim())continue;
    const item=JSON.parse(line),flow=AW.settledFlowOf(item.daily,(rows,back)=>item.big[back],{asOf:item.asOf,swings:true});
    rows.push({code:item.code,flow});
  }
  process.stdout.write(JSON.stringify(rows));
})().catch(e=>{process.stderr.write(String(e));process.exitCode=1;});
