'use strict';
// 메뉴 이름 연결: 화면 설정(서버)에서 고친 이름이 상단 메뉴·화면 제목에 같이 나오고, 기본 이름은 서버와 메뉴가 같다.
const fs=require('fs'),path=require('path'),vm=require('vm'),assert=require('node:assert/strict');
const read=f=>fs.readFileSync(path.join(__dirname,'..',f),'utf8').replace(/\r\n/g,'\n');
const shell=read('js/skin-shell.js'),menu=read('js/skin-menu.js'),policy=read('scripts/cloud-vm/access_policy.py');
function boot(saved){
  const store={nine_menu_labels:saved?JSON.stringify(saved):null},events=[];
  const window={location:{pathname:'/page/stock',search:'?view=top',hash:''},history:{state:null,replaceState(){}},
    localStorage:{getItem:k=>store[k]??null,setItem:(k,v)=>{store[k]=v;}},dispatchEvent:e=>events.push(e.type)};
  const cut=shell.slice(shell.indexOf('/* NineLabels('),shell.indexOf('/* NineHttp:'));
  vm.runInNewContext(cut,{window,URLSearchParams,decodeURIComponent,CustomEvent:function(type){this.type=type;}});
  return {window,store,events};
}
const b=boot();
assert.equal(b.window.NineRoute.title(),'종목현황');
b.window.NineLabels.set(undefined);assert.deepEqual(b.events,[]);          // 이름 기능이 없는 옛 서버 응답
b.window.NineLabels.set({stocks:'종목 지도',map:3});
assert.equal(b.window.NineRoute.title(),'종목 지도');
assert.equal(b.window.NineRoute.heading(),'별을 보려면, 별자리를 읽어라'); // 따로 정한 큰 글씨는 그대로
assert.deepEqual(b.events,['ninelabels:change']);
b.window.NineLabels.set({stocks:'종목 지도'});assert.equal(b.events.length,1); // 같은 이름이면 다시 알리지 않는다
assert.equal(boot(JSON.parse(b.store.nine_menu_labels)).window.NineRoute.title(),'종목 지도'); // 다음 방문 첫 화면
b.window.NineLabels.set({});assert.equal(b.window.NineRoute.title(),'종목현황');

// 서버 기본 이름 = 메뉴 기본 이름, 빠진 메뉴 없음
const defaults={};
for(const m of policy.slice(policy.indexOf('SCREENS = {'),policy.indexOf('NOT_IN_MENU')).matchAll(/'([a-z-]+)': \(?'([^']+)'/g))defaults[m[1]]=m[2];
const hidden=[...policy.match(/NOT_IN_MENU = frozenset\(\{([^}]*)\}/)[1].matchAll(/'([^']+)'/g)].map(m=>m[1]);
hidden.forEach(k=>{assert(defaults[k],k);delete defaults[k];});
const keys=vm.runInNewContext('('+menu.match(/MENU_LABEL_KEYS = (\{[\s\S]*?\n  \});/)[1]+')');
const items=vm.runInNewContext(menu.slice(menu.indexOf('var NAV_ALL ='),menu.indexOf('  // Tistory-native'))+menu.match(/NAV_ALL\.push\(\{[\s\S]*?\n  \}\);/)[0]+';NAV_ALL');
const seen={};
for(const item of items)for(const one of [item,...(item.children||[])]){
  const key=keys[one.href||one.label];
  assert(key,'키 없는 메뉴: '+one.label);assert.equal(defaults[key],one.label,key);seen[key]=1;
}
assert.deepEqual(Object.keys(seen).sort(),Object.keys(defaults).sort());
console.log('PASS menu labels linked');
