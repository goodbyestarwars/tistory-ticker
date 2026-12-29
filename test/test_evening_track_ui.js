// 2026-12-29 저녁 검색기 두 개의 실제 결과 표시: 체결·미체결을 나누고, 확인 전 값은 만들지 않으며, 저녁 가격은 서버와 같은 호가 내림이다.
const assert=require('assert'),fs=require('fs');
const src=fs.readFileSync('js/pattern-scan.js','utf8'),shell=fs.readFileSync('js/skin-shell.js','utf8');
const grab=(s,n)=>{const i=s.indexOf('function '+n+'(');let d=0,j=s.indexOf('{',i);for(let k=j;k<s.length;k++){if(s[k]==='{')d++;else if(s[k]==='}'&&!--d)return s.slice(i,k+1);}};
const krxPrice=new Function(grab(shell,'krxPrice')+'return krxPrice;')();
assert.equal(krxPrice(470500*0.95,true),446500);assert.equal(krxPrice(470500*0.97,true),456000);assert.equal(krxPrice(9500,true),9500);assert.equal(krxPrice(30650*0.9),27600);
const track=/var EXIT_TRACK=\{.*\};/.exec(src)[0],research=/var RESEARCH_EXIT = \{[\s\S]*?\n  \};/.exec(src)[0];
const run=(tab,body,sel)=>new Function('activeTab','sel','scanData','var escapeHtml=s=>String(s).replace(/</g,"&lt;");function shapeSelection(){return sel;}function buyGate(){return null;}'+research+track+grab(src,'rotationSelection')+grab(src,'ruleSummary')+grab(src,'leaderInfoHtml')+grab(src,'eveningRecentHtml')+body)(tab,sel,sel);
const t={since:'2026-12-29',signals:5,filled:2,unfilled:2,waiting:1,unknown:0,rules:{'exit-cbd1':{closed:2,open:0,winPct:50,avgPct:1.2,openAvgPct:null}},
  recent:[{date:'2026-12-30',code:'000010',name:'<b>가',limit:9500,state:'waiting'},{date:'2026-12-29',code:'000020',name:'나',limit:9500,buy:9500,sell:9880,pct:3.65,state:'closed',reason:'다음 날 시가'},{date:'2026-12-29',code:'000030',name:'다',limit:100,state:'unfilled'}]};
const h=run('eveningDip','return leaderInfoHtml(sel);',{exitTracking:{eveningDip:t}});
for(const x of ['포착 <b>5</b>건','저녁 체결 <b>2</b>건','미체결 <b>2</b>건','확인 전 <b>1</b>건','끝난 <b>2</b>건','is-up">+3.65%','다음 날 시가','<td>확인 전</td>','<td>미체결</td>'])assert.ok(h.includes(x),x);
assert.ok(!h.includes('확인 불가')&&!h.includes('<b>가')&&!/NaN|undefined/.test(h));
assert.equal(run('eveningDip','return ruleSummary();',{exitTracking:{eveningDip:t}}).track.avg,1.2);
assert.ok(!run('eveningDip','return leaderInfoHtml(sel);',{exitTracking:{}}).includes('실제 추적'),'서버 기록이 아직 없으면 만들지 않는다');
const s=run('themeRotation','return rotationSelection();',{themeRotation:{version:'theme-rotation-v1',status:'ok',orderAuthorized:false,items:[],coverage:{}},eveningTrack:{themeRotation:t}});assert.equal(s.exitTracking.themeRotation.signals,5);
console.log('test_evening_track_ui ok');
