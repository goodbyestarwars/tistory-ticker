const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
// 서버가 다른 시장 뉴스를 보내면 화면을 덮지 않되, 보여줄 뉴스가 없으면 선택 시장을 직접 받는다.
const source = fs.readFileSync('js/home-economic-news.js', 'utf8');
const block = source.slice(source.indexOf('  function applyNewsPayload('), source.indexOf('  function loadMarketBoard('));
let fetched = 0;
const scope = { state: { items: [] }, currentMarket: () => 'domestic', fetchNews() { fetched++; }, render() {}, ensureClientTranslations() {} };
vm.runInNewContext(block, scope);
assert.equal(scope.applyNewsPayload({ market: 'us', items: [{}] }), false);
assert.equal(fetched, 1); assert.equal(scope.state.items.length, 0);
assert.equal(scope.applyNewsPayload({ market: 'domestic', items: [{}, {}] }), true);
scope.applyNewsPayload({ market: 'us', items: [{}] });
assert.equal(fetched, 1, '이미 보이는 뉴스가 있으면 다시 받지 않는다'); assert.equal(scope.state.items.length, 2);
console.log('PASS home news market mismatch');
