const fs=require('fs'),vm=require('vm'),assert=require('node:assert/strict');
const shell=fs.readFileSync('js/skin-shell.js','utf8');
function setup(valid){
 const old={'005930':{industry:'반도체'}},fresh={'005930':{industry:'반도체 제조'}},calls=[];
 const window={KRICS_MAP:old,SITE_SECTOR_META:{version:'familiar-v1'}};
 const document={createElement:()=>({}),head:{appendChild(tag){calls.push(tag.src);if(valid){window.KRICS_MAP=fresh;window.SITE_SECTOR_META={version:'familiar-v3'};}tag.onload();}}};
 vm.runInNewContext('/* NineAPI:'+shell.split('/* NineAPI:')[1].split('/* End NineAPI */')[0],{window,document,console,Promise,Object,Array,Number,isFinite,Error,encodeURIComponent});
 return {window,calls,fresh};
}
(async()=>{
 const good=setup(true);assert.equal(await good.window.NineAPI.industryMap(),good.fresh);assert.equal(good.calls.length,1);assert(good.calls[0].endsWith('?v=familiar-v3'));
 assert.equal(await good.window.NineAPI.industryMap(),good.fresh);assert.equal(good.calls.length,1);
 const stale=setup(false);await assert.rejects(stale.window.NineAPI.industryMap(),/버전 불일치/);
 console.log('Shared industry map rejects old membership and loads/reuses familiar-v3 PASS');
})().catch(e=>{console.error(e);process.exit(1);});
