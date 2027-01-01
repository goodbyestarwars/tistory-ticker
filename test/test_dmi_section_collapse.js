'use strict';
// 번호 박스 [숨기기]: 그 박스만 접히고, 상태가 저장되고, 다른 곳을 누르면 아무 일도 없다.
const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const source = fs.readFileSync(path.join(__dirname, '../js/domestic-market-indicators.js'), 'utf8').replace(/\r\n/g, '\n');
const cut = (from, to) => source.slice(source.indexOf(from), source.indexOf(to, source.indexOf(from)));
const store = {};
const context = vm.createContext({ global: { localStorage: { getItem: k => store[k] ?? null, setItem: (k, v) => { store[k] = v; } } } });
vm.runInContext(cut('  function collapseStorageKey', '\n  }\n\n', 0) + '\n  }\n' + cut('  function loadCollapsed', '  // 번호 박스') + cut('  function sectionCollapseButton', '  function saveCollapsed')
  + source.slice(source.indexOf('  function saveCollapsed')).split('\n  }\n')[0] + '\n  }\n', context);

const classes = new Set(['mi-block']), attrs = { 'data-dmi-collapse': 'investor-rank' };
const section = { classList: { contains: c => classes.has(c), toggle: (c, on) => on ? classes.add(c) : classes.delete(c) } };
const button = { textContent: '숨기기', getAttribute: k => attrs[k], setAttribute: (k, v) => { attrs[k] = v; }, closest: s => s === '.mi-block' ? section : button };
const click = { target: button };
assert.equal(context.toggleSection({ target: { closest: () => null } }), false);
assert.equal(context.toggleSection(click), true);
assert.ok(classes.has('dmi-collapsed'));
assert.equal(button.textContent, '펼치기');
assert.equal(attrs['aria-expanded'], 'false');
assert.equal(context.loadCollapsed('investor-rank'), true);
assert.equal(context.loadCollapsed('investor-trend'), false);
context.toggleSection(click);
assert.ok(!classes.has('dmi-collapsed'));
assert.equal(button.textContent, '숨기기');
assert.equal(context.loadCollapsed('investor-rank'), false);
assert.match(context.sectionCollapseButton('investor-trend', true), /aria-expanded="false">펼치기/);
const investor = cut('  function initInvestor()', '\n  function init()');
for (const key of ['investor-trend', 'investor-turnover', 'investor-rank']) assert.ok(investor.includes("sectionCollapseButton('" + key + "'"));
assert.deepEqual([...investor.matchAll(/mi-block-no">(\d+)<\/span><span class="mi-block-name">([^<]+)/g)].map(m => m[1] + ' ' + m[2]),
  ['01 투자자별 매매동향', '02 시장 거래대금', '03 종목별 순매수·순매도 상위']);
// 탭 단추는 공통 탭 모양이 display를 정하므로 본문 묶음 안에 있어야 함께 접힌다.
assert.match(investor, /dmi-rank-body"><div class="dmi-interval-tabs dmi-rank-tabs/);
console.log('PASS 번호 박스 숨기기');
