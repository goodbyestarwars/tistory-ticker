// node test/test_site_colors_ui.js - 공통 색 적용(NineColors): 저장 전에는 원래 색 유지, 잘못된 값 무시, 미리보기는 이 브라우저만
const assert = require('assert'), fs = require('fs'), vm = require('vm');
const shell = fs.readFileSync('js/skin-shell.js', 'utf8');
const code = shell.slice(shell.indexOf('/* NineColors('), shell.indexOf("/* 2026-12-11 홈 '시장 이야기'"));
function boot(store, dark, frameElement, path, badge) {
  const nodes = {}, make = () => ({ setAttribute() {}, style: {}, querySelector: () => ({ addEventListener() {} }), remove() { delete nodes[this.id]; } });
  const add = (el) => { nodes[el.id] = el; };
  const document = { getElementById: (id) => nodes[id] || null, createElement: make, head: { appendChild: add }, body: { appendChild: add },
    documentElement: { classList: { contains: () => !!dark } }, addEventListener() {}, querySelector: () => (badge ? { textContent: badge } : null) };
  const win = { document, location: { pathname: path || '/' }, localStorage: { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = v; }, removeItem: (k) => { delete store[k]; } } };
  if (frameElement) win.frameElement = frameElement;
  win.window = win; vm.runInNewContext(code, win);
  return { C: win.NineColors, css: () => (nodes['nine-site-colors'] || {}).textContent || '', badge: () => !!nodes['nine-color-draft'] };
}
let store = {}, p = boot(store);
assert.strictEqual(p.css(), '', '저장된 색이 없으면 아무 색도 정하지 않는다');
assert.strictEqual(p.C.value('up'), '#C8372D', '저장 전 그래프는 CSS 기본값과 같은 기본 색을 쓴다');
assert.strictEqual(p.C.value('up', true), '#E8A39E');
assert.strictEqual(boot({}, true).C.value('down'), '#86AEE1');
const colors = JSON.parse(JSON.stringify(p.C.defaults()));
colors.light.up = '#123456';
p.C.saved({ colors, revision: 3 });
assert(p.css().startsWith('html:root:not(.dark){') && p.css().includes('html:root.dark{'));
assert(p.css().includes('--nc-up:#123456;--num-up:#123456;--text-up:rgb(14, 42, 69);'));
assert(p.css().includes('--dk-up-rgb:232, 163, 158;'));
assert.strictEqual(p.C.value('up'), '#123456');
assert(p.css().includes('--chart-fill-up:#FAE8E7;'), '옅은 그래프 면은 봉 색의 20%');
assert.strictEqual(boot(store).css(), p.css(), '다음 방문은 서버 응답 전에 같은 색으로 시작한다');
const draft = JSON.parse(JSON.stringify(colors)); draft.dark.page = '#000000';
assert.strictEqual(p.C.draft(draft), true);
assert(p.badge() && boot(store).css().includes('--dk-bg:#000000;'));
p.C.saved({ colors, revision: 3 });
assert(p.css().includes('--dk-bg:#000000;'), '미리보기 중에는 서버 값이 덮지 않는다');
p.C.draft(null);
assert(!p.badge() && p.css().includes('--dk-bg:#0F1011;'));
draft.light.page = 'red;}body{display:none';
assert.strictEqual(p.C.draft(draft), false);
assert.strictEqual(boot({ 'nine-site-colors': JSON.stringify({ colors: draft }) }).css(), '', '형식이 틀린 저장값은 쓰지 않는다');
// 색 이름이 18개이던 때 저장한 값은 새 색만 기본값으로 채워 그대로 쓴다
const before = JSON.parse(JSON.stringify(colors)); ['light', 'dark'].forEach((m) => { delete before[m].link; delete before[m].warnBg; });
p.C.saved({ colors: before, revision: 3 });
assert(p.css().includes('--nc-up:#123456;') && p.css().includes('--nc-link:#2563EB;') && p.css().includes('--nd-warnBg:#3A3018;'));
p.C.saved({ colors: null, revision: 4 });
assert.strictEqual(p.css(), ''); assert(!('nine-site-colors' in store));
// 관리자 화면의 스타일 샘플도 모두 올바른 색이어야 한다
const ui = fs.readFileSync('js/color-settings.js', 'utf8');
const packs = [...ui.matchAll(/'((?:[0-9A-F]{6} ?)+)',\s*'((?:[0-9A-F]{6} ?)+)'\)/g)].map((m) => [m[1].split(' ').length, m[2].split(' ').length]);
assert(packs.length >= 22 && packs.every((n) => n[0] === 30 && n[1] === 28), JSON.stringify(packs));
assert(ui.includes("['내 스타일', '지금까지 쓰던 청록과 흰 종이색', C.defaults(), '기본']"), '내 스타일의 처음 값은 지금 색이다');
// 샘플은 네 바탕(페이지·카드·안쪽 상자·패널) 위에서 글자와 등락 숫자가 읽혀야 한다
const lum = (h) => [0, 2, 4].reduce((s, i, n) => { const c = parseInt(h.substr(i, 2), 16) / 255; return s + [.2126, .7152, .0722][n] * (c <= .03928 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4); }, 0);
const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + .05) / (Math.min(x, y) + .05); };
[...ui.matchAll(/'((?:[0-9A-F]{6} ?){28,30})'/g)].forEach((m) => {
  const c = {}, v = m[1].split(' ');
  p.C.slots.filter((s) => v.length === 30 || s[3]).forEach((s, i) => { c[s[0]] = v[i]; });
  ['page', 'card', 'inner', 'panel'].forEach((bg) => {
    ['strong', 'ink', 'sub', 'up', 'down'].forEach((k) => assert(ratio(c[k], c[bg]) >= 4.5, [k, bg, ratio(c[k], c[bg]).toFixed(2), m[1]].join(' ')));
    assert(ratio(c.mute, c[bg]) >= 2.9, 'mute ' + bg + ' ' + m[1]);
  });
  assert(ratio(c.accent, 'FFFFFF') >= 4.5, '주요 버튼의 흰 글자 ' + m[1]);
});
// 사용자가 요청한 스타일. 같은 묶음은 흩어지지 않아야 제목이 한 번씩만 나온다
['단청', '버건디', '레드', '골드'].forEach((n) => assert(ui.includes("    ['" + n + "',"), '사용자가 요청한 ' + n));
const kinds = [...ui.matchAll(/(?:C\.defaults\(\)|'\)), '([^']+)'(?:, '#[0-9A-F]{6}')?\]/g)].map((m) => m[1]).filter((k, i, a) => k !== a[i - 1]);
assert.deepStrictEqual(kinds, ['기본', '유명한 톤', '전통 색', '궁궐', '백제', '조선 백자', '아이폰']);
// 스타일 미리보기 창: 건네받은 색으로 시작하고, 저장된 색이나 서버 값에 덮이지 않으며, 이 브라우저에 아무것도 남기지 않는다
const trial = JSON.parse(JSON.stringify(colors)), kept = {}; trial.light.page = '#F1F6F1';
const inner = boot(kept, false, { nineColors: trial });
assert(inner.css().includes('--nc-page:#F1F6F1;') && !inner.badge());
inner.C.saved({ colors, revision: 3 });
assert(inner.css().includes('--nc-page:#F1F6F1;'));
assert(!('nine-site-colors-draft' in kept));
assert.strictEqual(boot({}, false, { nineColors: { light: {} } }).css(), '', '건네받은 색이 틀리면 원래 색');
// 카드를 누르는 것만으로는 색이 바뀌지 않는다. 바꾸는 곳은 choose 하나다
assert(/hasAttribute\('data-preset'\)\) open\(/.test(ui) && ui.split('reset(next[2])').length === 2);
// 쓰이는 곳 모달: 모든 색에 설명이 있고, 주문 버튼이 있는 자동매매 화면은 띄우지 않는다
p.C.slots.forEach((s) => assert(new RegExp('[{ ]' + s[0] + ": '").test(ui.slice(ui.indexOf('var ABOUT'), ui.indexOf('var PAGES'))), s[0]));
assert(!/auto-trader|page\/admin/.test(ui.slice(ui.indexOf('var PAGES'), ui.indexOf('var FIRST'))));
// 시장 이야기, 경제 이야기, 대화방은 색상 설정과 상관없이 원래 색이다. 메뉴만 설정 색을 따른다(2026-12-28 사용자 지시)
const tinted = { 'nine-site-colors': JSON.stringify({ colors: trial }) };
[['/guestbook'], ['/page/story'], ['/pages/story/'], [encodeURI('/category/마켓 브리핑')], ['/123', ' 마켓 브리핑 ']].forEach(([path, badge]) => {
  const page = boot(tinted, false, null, path, badge), rules = page.css().split('\n');
  assert(rules.length === 2 && rules.every((r) => /^html:root(:not\(\.dark\)|\.dark) :is\(\.navbar,/.test(r)), path);
  assert.strictEqual(page.C.value('up'), '#C8372D', path + ' 그래프도 원래 색');
});
[['/'], ['/page/market'], ['/page/admin'], ['/123', '다른 분류']].forEach(([path, badge]) => {
  assert(boot(tinted, false, null, path, badge).css().startsWith('html:root:not(.dark){'), path);
});
// 상단 메뉴 줄은 페이지 배경(#F1F6F1)보다 밝은 같은 계열이다
assert(boot(tinted).css().includes('--nc-top:#FBFCFB;'));
assert.strictEqual((fs.readFileSync('style.css', 'utf8').match(/var\(--nc-top, #FFFFFF\)/g) || []).length, 4);
assert(/colors: docFile\(\) && global\.NineColors/.test(fs.readFileSync('js/story-page.js', 'utf8')), '이야기 창에는 색을 보내지 않는다');
// 미리보기 창에는 상단 메뉴도 보여야 한다
assert(/window !== window\.top && !colorPreview/.test(fs.readFileSync('js/skin-main.js', 'utf8')));
console.log('site color tests passed');
