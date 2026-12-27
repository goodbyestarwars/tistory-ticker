'use strict';
// 공통 뉴스 카드(HomeWeeklyReport): 홈은 빈칸 안내를 유지하고, 주요 뉴스·가상자산 화면은 빈칸을 그리지 않는다.
const fs = require('fs'), path = require('path'), vm = require('vm'), test = require('node:test'), assert = require('node:assert/strict');
const read = (file) => fs.readFileSync(path.join(__dirname, '..', file), 'utf8').replace(/\r\n/g, '\n');
const esc = (value) => String(value == null ? '' : value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function cards(matcher) {
  const win = { NineUI: { escapeHtml: esc, safeUrl: (u) => (/^https?:/.test(u || '') ? u : ''), icon: () => '' }, NineNewsStocks: matcher };
  vm.runInNewContext(read('js/home-weekly-report.js'), { window: win, document: {}, localStorage: {}, Intl, Date, Promise, setTimeout, clearTimeout });
  return win.HomeWeeklyReport;
}
const matcher = { relatedSectors: (item) => (/반도체/.test(item.title) ? ['반도체'] : []), articleStocks: (item) => (/삼성전자/.test(item.title) ? [{ code: '005930', name: '삼성전자' }] : []) };
const kr = { title: '삼성전자 반도체 증설', description: '요약 문장', link: 'https://a.test/1', pubDate: '2026-12-27T12:31:00Z', _market: 'domestic' };
const us = { title: 'Rates hold', title_ko: '금리 동결', description: 'English body', link: 'https://a.test/2', pubDate: '2026-12-27T12:31:00Z', _market: 'us' };

test('홈 카드는 분야·종목이 없어도 안내 문구를 보여 준다', () => {
  const html = cards(matcher).articleCardHtml(us, 'CNBC');
  assert.match(html, /확인된 분야 없음/);
  assert.match(html, /확인된 종목 없음/);
  assert.match(html, /CNBC · 12\/27</);
});
test('hideEmpty는 없는 칸만 빼고 있는 칸은 그대로 둔다', () => {
  const api = cards(matcher), empty = api.articleCardHtml(us, 'CNBC', { hideEmpty: true }), full = api.articleCardHtml(kr, '뉴스1', { hideEmpty: true });
  assert.doesNotMatch(empty, /wd-news-topics|wd-news-stocks/);
  assert.match(empty, /금리 동결/);
  assert.match(empty, /원문 · Rates hold/);
  assert.doesNotMatch(empty, /English body/);
  assert.match(full, /wd-news-topics[\s\S]*반도체[\s\S]*wd-news-stocks[\s\S]*삼성전자/);
  assert.match(full, /요약 문장/);
  for (const html of [empty, full]) assert.equal((html.match(/<div/g) || []).length, (html.match(/<\/div>/g) || []).length);
});
test('배지와 시각 문구를 받고, 가상자산 기사에서는 국내 종목을 찾지 않는다', () => {
  const html = cards(matcher).articleCardHtml(Object.assign({}, kr, { _market: 'crypto' }), 'CoinDesk', { badge: { key: 'crypto', label: '코인' }, stamp: '21:31 KST', hideEmpty: true, tags: false });
  assert.match(html, /<b class="mn-market mn-market--crypto">코인<\/b>CoinDesk · 21:31 KST/);
  assert.doesNotMatch(html, /wd-news-topics|wd-news-stocks/);
});
test('시장지표는 한 탭의 스타일 파일을 모두 붙인다', () => {
  const main = read('js/skin-main.js'), start = main.indexOf('    function ensureStyle(href, key) {'), body = main.slice(start, main.indexOf('\n    }\n', start) + 6);
  const links = [];
  const document = {
    querySelector: (q) => links.find((l) => { const m = /^link\[href\*="(.+)"\]$/.exec(q); return m ? l.href.includes(m[1]) : q === 'link[data-mi-css="' + l.key + '"]'; }) || null,
    createElement: () => ({ setAttribute(name, value) { this.key = value; } }), head: { appendChild: (link) => links.push(link) }
  };
  const ensureStyle = new Function('document', body + '\nreturn ensureStyle;')(document);
  ['https://x/css/overnight-market.css?v=1', 'https://x/css/crypto-market.css?v=1', 'https://x/css/crypto-market.css?v=2'].forEach((href) => ensureStyle(href, 'crypto'));
  assert.equal(links.length, 2);
});
