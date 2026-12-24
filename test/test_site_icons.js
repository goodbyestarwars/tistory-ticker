const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
// 화면이 부르는 공통 아이콘 이름이 모두 실제로 있는지, 출처 표기가 남아 있는지 확인한다.
const shell = fs.readFileSync('js/skin-shell.js', 'utf8').replace(/\r\n/g, '\n');
const block = shell.slice(shell.indexOf('  var ICON_PATHS = {'), shell.indexOf('  global.NineUI = {'));
const scope = {}; vm.runInNewContext(block + ';this.icon = icon; this.names = Object.keys(ICON_PATHS);', scope);
const known = new Set(scope.names);
assert.ok(known.size > 40);
assert.match(scope.icon('home', 'x', 14), /^<svg class="nine-icon x" viewBox="0 0 24 24" width="14" height="14".*<path fill="currentColor" stroke="none" d="M/);
const used = new Set();
for (const file of fs.readdirSync('js').filter(name => name.endsWith('.js'))) {
  const text = fs.readFileSync('js/' + file, 'utf8');
  for (const m of text.matchAll(/(?:NineUI\.icon|nineIcon)\('([a-zA-Z]+)'/g)) used.add(m[1]);
}
const menu = fs.readFileSync('js/skin-menu.js', 'utf8');
const names = vm.runInNewContext('(' + menu.match(/NAV_ICON_NAMES = (\{[^}]*\})/)[1] + ')');
const labels = vm.runInNewContext('(' + menu.match(/NAV_PRIMARY_ICON_BY_LABEL = (\{[^}]*\})/)[1] + ')');
['briefing', 'news', 'map', 'temp', 'indicators', 'stocks', 'analysis', 'pattern', 'strategy', 'independentChart', 'averaging', 'nasdaqFx',
  'autoTrader', 'tradingTool', 'settings', 'health', 'indexCompare', 'valuation'].forEach(key => used.add(names[key] || key));
Object.values(labels).forEach(name => used.add(name));
const art = vm.runInNewContext('(' + fs.readFileSync('js/market-temp.js', 'utf8').match(/ART_ICONS_ = (\{[^}]*\})/)[1] + ')');
Object.values(art).forEach(name => used.add(name));
['home', 'market', 'stocks', 'more', 'chat', 'calendar', 'briefing', 'rise', 'star', 'slow', 'fall'].forEach(name => used.add(name));
assert.deepEqual([...used].filter(name => !known.has(name)), []);
assert.match(fs.readFileSync('legal/opensource-license.html', 'utf8'), /Uicons by <a href=\"https:\/\/www\.flaticon\.com\/uicons\"/);
console.log('PASS site icons', used.size);
