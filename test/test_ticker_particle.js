'use strict';
// 글 속 $종목명: 조사가 붙어도 종목으로 알아보고, 시세 요청 없이 모든 방문자에게 같은 모양으로 표시한다.
const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const read = p => fs.readFileSync(path.join(__dirname, '..', p), 'utf8').replace(/\r\n/g, '\n');
const src = read('js/ticker-tooltip-v5.js');
const window = {}; vm.runInNewContext(read('data/krx_map.js'), { window });
const map = window.KRX_MAP;
const ctx = { state: { krxMap: map }, NodeFilter: { SHOW_TEXT: 4 }, isExcludedNode: () => false,
  document: { createTreeWalker(root) { let i = 0; return { nextNode: () => root[i++] || null }; } } };
vm.runInNewContext(src.match(/  var TICKER_REGEX = .*\n/)[0]
  + src.slice(src.indexOf('  function resolveCode('), src.indexOf('  function applyReplacements(')), ctx);
const find = text => Array.from(ctx.collectMatches([{ nodeValue: text }]).flatMap(m => m.items.map(i => text.slice(i.start, i.end))));

// 1327번 글에서 그대로 남던 문장들
assert.deepEqual(find('두 달 동안 $삼성전자와 $SK하이닉스가 지수를'), ['$삼성전자', '$SK하이닉스']);
assert.deepEqual(find('84.2%가 $삼성전자와 $SK하이닉스의 몫'), ['$삼성전자', '$SK하이닉스']);
for (const p of ['은', '는', '이', '가', '을', '를', '과', '와', '의', '도', '만', '로', '에서', '에는', '보다', '까지도', '부터', '에서는'])
  assert.deepEqual(find('앞 $삼성전자' + p + ' 뒤'), ['$삼성전자'], p);
// 띄어쓴 이름, 긴 이름 우선, 코드, 모르는 이름, 금액
assert.deepEqual(find('$LS ELECTRIC이 오름'), ['$LS ELECTRIC']);
assert.deepEqual(find('$LS가 오름'), ['$LS']);
assert.deepEqual(find('$삼성전자우는 오름'), ['$삼성전자우']);
assert.deepEqual(find('$005930 오름'), ['$005930']);
assert.deepEqual(find('$없는회사이름이 $100만 $삼성전자어쩌고'), []);
// 사전의 모든 이름은 조사로 오해해 잘리지 않는다
for (const name of Object.keys(map)) if (/^[가-힣A-Za-z0-9]{1,20}$/.test(name)) assert.equal(ctx.resolveName(name).name, name);

assert.ok(!/domesticQuotes|whenAdmin|goodbyestar\.cloud/.test(src), '시세 요청·관리자 제한 없음');
console.log('PASS 글 속 종목 표시');
