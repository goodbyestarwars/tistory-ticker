// 이야기 대분류(/page/story): 권한 키, 창 안 주소 알림, 메뉴 연결 계약.
const fs = require('fs'), path = require('path'), vm = require('vm'), assert = require('assert');
const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const gate = read('js/access-gate.js'), story = read('js/story-page.js'), child = read('js/learn-search.js');
assert(gate.includes("if (/^\\/pages?\\/story$/.test(p)) return 'stories';"), '이야기 화면은 이야기 시리즈 권한을 쓴다');
assert(/loadStoryPage/.test(read('js/skin-main.js')));
const pages = fs.readdirSync(path.join(__dirname, '..', 'learn')).filter((f) => f.endsWith('.html')).map((f) => f.slice(0, -5));
pages.forEach((v) => {
  assert(/^[a-z0-9-]{1,40}$/.test(v), v + ' 이름은 주소로 쓸 수 없다');
  assert(read('learn/' + v + '.html').includes('js/learn-search.js'), v + '에 창 안 처리 스크립트가 없다');
});
// 창 안 스크립트: 바깥 창에 지금 이야기를 알리고, 깃허브 주소로 바로 열면 아무것도 하지 않는다.
const part = child.slice(child.indexOf('/* 사이트 안의 이야기 화면'));
function run(name, embedded, pathname) {
  const sent = [], node = { textContent: ' 3장 · 차트  읽기 ' };
  const media = { mediaText: '(prefers-color-scheme: dark) and (max-width: 560px)' };
  const win = { name, location: { pathname: pathname || '/tistory-ticker/learn/chart.html', hash: '#sec-3', origin: 'https://goodbyestarwars.github.io' }, addEventListener() {} };
  win.parent = embedded ? { postMessage: (m) => sent.push(m) } : win;
  const document = { createElement: () => ({}), head: { appendChild() {} }, addEventListener() {}, querySelector: () => node, styleSheets: [{ cssRules: [{ media, cssRules: [] }] }] };
  vm.runInNewContext(part, { window: win, document });
  return { sent, media: media.mediaText };
}
let r = run('nine-story:dark', true);
assert.deepStrictEqual(JSON.parse(JSON.stringify(r.sent)), [{ type: 'nine-story', view: 'chart', title: '3장 · 차트 읽기', hash: '#sec-3' }]);
assert.strictEqual(r.media, '(min-width: 0px) and (max-width: 560px)');
assert.strictEqual(run('nine-story:light', true).media, '(max-width: 0px) and (max-width: 560px)');
r = run('', false); assert.strictEqual(r.sent.length, 0); assert(/prefers-color-scheme/.test(r.media));
r = run('', true); assert.strictEqual(r.sent.length, 0);
// 하단 안내 문서(/page/admin?view=terms 등): 원본 파일 이름을 알리고 창 안 처리 스크립트를 함께 쓴다.
['legal/terms.html', 'legal/privacy.html', 'legal/opensource-license.html', 'release-notes.html', 'legal/guide.html'].forEach((file) => {
  assert(read(file).includes('js/learn-search.js'), file);
  assert(!/href="https:\/\/goodbyestarwars\.github\.io\/tistory-ticker\/(legal|release-notes)/.test(read(file)), file + ' 안의 문서 링크는 사이트 주소여야 한다');
  assert.strictEqual(run('nine-story:light', true, '/tistory-ticker/' + file).sent[0].file, file);
});
assert(story.includes('event.source !== frame.contentWindow'), '다른 창의 메시지는 받지 않는다');
// 메뉴에는 시장·경제 이야기만 있으므로, 홈 이야기 카드는 모두 이야기 고르기 화면에서도 열려야 한다(2026-12-27).
const picker = read('learn/stories.html');
const cards = [...read('js/skin-shell.js').matchAll(/class="learn-card"[^>]*view=([a-z0-9-]+)/g)].map((m) => m[1]);
assert(cards.length > 20);
cards.forEach((v) => assert(picker.includes('class="sp-card" href="' + v + '.html"'), '이야기 고르기 화면에 ' + v + '가 없다'));
assert(read('learn/economy-story.html').includes('href="stories.html"'), '경제 이야기 소개 글에서 고르기 화면으로 갈 수 있어야 한다');
console.log('story page OK', pages.length);
