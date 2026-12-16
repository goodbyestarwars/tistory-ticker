'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const source=fs.readFileSync(require.resolve('../js/foreign-flow.js'),'utf8');
const scope={scan:{},FLOW_META:['upturn','uptrend_resume','uptrend','compression','downturn','downtrend'].map(key=>({key})),flowRowCache:{}};
scope.swingScanData=()=>scope.scan;
scope.normalizeFlowRow=r=>r;
vm.createContext(scope);
vm.runInContext(source.slice(source.indexOf('  var FLOW_META = ['),source.indexOf('  var FLOW_SORT_META = [')),scope);
for(const [name,next] of [['flowKeyFromRecord','normalizeFlowRow'],['flowAnalysisMeta','flowRows'],['flowRows','allFlowRows'],['flowCounts','flowSvg']]){
  vm.runInContext(source.slice(source.indexOf('  function '+name+'('),source.indexOf('  function '+next+'(')),scope);
}
scope.scan={flowGroups:{upturn:[{code:'legacy',swing:{chartRegime:{key:'upturn'}}}]}};
assert.equal(scope.flowRows('upturn').length,0,'old MA-only results cannot reappear');
assert.equal(scope.flowCounts().upturn,0);
const good={code:'new',asOf:'2026-12-16',chartFlow:{version:'chart-flow-v1',key:'compression'}};
scope.scan={flowGroups:{compression:[good],upturn:[{...good,code:'misbucket'}]}};
scope.flowRowCache={};
assert.equal(scope.flowAnalysisMeta().dataDate,'2026-12-16','GAS row metadata fallback');
assert.equal(scope.flowRows('compression').length,1);
assert.equal(scope.flowRows('upturn').length,0,'wrong bucket rejected');
assert.equal(scope.flowCounts().compression,1);
assert.equal(scope.flowCounts().upturn,0);
scope.scan={flowAnalysis:{version:'chart-flow-v1',dataDate:'2026-12-16',coverage:{current:3980}},flowGroups:{}};
scope.flowRowCache={};
assert.equal(scope.flowAnalysisMeta().coverage.current,3980);
assert.equal(scope.flowCounts().upturn,0,'valid empty snapshot is not legacy fallback');
scope.scan={flowGroups:{bottoming:[{code:'kg',asOf:'2026-12-16',chartFlow:{version:'chart-flow-v2',key:'bottoming',scanAsOf:'2026-12-16'}}],
  data_stale:[{code:'old',asOf:'2026-12-15',chartFlow:{version:'chart-flow-v2',key:'data_stale',scanAsOf:'2026-12-16'}}]}};
scope.flowRowCache={};
assert.equal(scope.FLOW_META.length,18);
assert.equal(scope.flowCounts().bottoming,1);assert.equal(scope.flowCounts().data_stale,1);
assert.equal(scope.flowAnalysisMeta().coverage.assigned,2);assert.equal(scope.flowAnalysisMeta().coverage.current,1);
assert.equal(scope.flowAnalysisMeta().dataDate,'2026-12-16');
console.log('chart-flow UI provenance, GAS fallback, counts and empty-state checks passed');
vm.runInContext(source.slice(source.indexOf('  function buildUnavailableFlowData('),source.indexOf('  function search(')),scope);
const fallback=scope.buildUnavailableFlowData({daily:[{date:'2026-12-15',close:100},{date:'2026-12-16',close:110}]},'000001','test');
assert.ok(Math.abs(fallback.daily[0].change_pct-10)<1e-9,'chart-only fallback includes computed last-day change');
assert.equal(fallback.daily[1].change_pct,null,'unknown previous-day change is not zero');
assert.equal(fallback.daily[0].foreign_net,null,'missing flow is never fabricated');
