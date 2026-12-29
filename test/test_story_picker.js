// 이야기 고르기(learn/stories.html): 목록 일치, 주제 바꾸기, 읽던 곳, 돌아가기 계약. node test/test_story_picker.js
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm'), assert = require('assert'), { spawnSync } = require('child_process');
const root = path.join(__dirname, '..'), read = (f) => fs.readFileSync(path.join(root, f), 'utf8');
const { stories, groups, chapters } = require('../scripts/story_catalog.js');

const check = spawnSync(process.execPath, [path.join(root, 'scripts', 'build_story_picker.js'), '--check'], { encoding: 'utf8' });
assert.strictEqual(check.status, 0, check.stderr);
stories.map((s) => s.view).concat(chapters.map((c) => c[0])).forEach((v) => assert(fs.existsSync(path.join(root, 'learn', v + '.html')), v + ' 글이 없다'));
// 경제 기초 차례는 소개 글의 차례와 같은 순서여야 한다.
const intro = read('learn/economy-story.html'), toc = intro.slice(intro.indexOf('id="sec-1"'), intro.indexOf('id="sec-more"'));
assert.deepStrictEqual([...toc.matchAll(/learn\/(econ-[a-z-]+)\.html">([^<]+)</g)].map((m) => [m[1], m[2]]), chapters);

const menu = read('js/skin-menu.js');
assert.strictEqual((menu.match(/\/page\/story\?view=stories/g) || []).length, 3, '메뉴와 공개 주소가 함께 바뀌어야 한다');
assert(read('js/story-page.js').includes("FIRST = 'stories'"));
assert(!/!important/.test(read('css/story-picker.css')));

// 화면 동작
const html = read('learn/stories.html');
const topics = [...html.matchAll(/data-topic="([a-z]+)"/g)].map((m) => m[1]);
assert.deepStrictEqual(topics, ['all'].concat(groups.map((g) => g.id), ['basics']));
assert.strictEqual((html.match(/data-group="[a-z]+" hidden/g) || []).length, 0, '처음에는 전체가 보인다');
function open(hash, last) {
  const el = (d) => ({ dataset: d, hidden: false, attrs: {}, on: {}, setAttribute(k, v) { this.attrs[k] = v; }, addEventListener(k, f) { this.on[k] = f; } });
  const buttons = topics.map((t) => el({ topic: t })), sections = topics.filter((t) => t !== 'all').map((t) => el({ group: t }));
  const small = { textContent: '' }, card = { hidden: true, href: '', querySelector: () => small }, win = {}, saved = {};
  const location = { hash, replace(h) { this.hash = h; win.hashchange(); } };
  vm.runInNewContext(read('js/story-picker.js'), {
    location, document: { querySelector: () => ({ querySelectorAll: (s) => (s === '[data-topic]' ? buttons : sections) }), getElementById: () => card },
    window: { addEventListener: (k, f) => { win[k] = f; } }, sessionStorage: { setItem: (k, v) => { saved[k] = v; } }, localStorage: { getItem: () => last }
  });
  return { shown: () => sections.filter((s) => !s.hidden).map((s) => s.dataset.group), press: (t) => buttons[topics.indexOf(t)].on.click(), pressed: () => buttons.filter((b) => b.attrs['aria-pressed'] === 'true').map((b) => b.dataset.topic), location, card, small, saved };
}
let p = open('', null);
assert.strictEqual(p.shown().length, topics.length - 1); assert.deepStrictEqual(p.pressed(), ['all']); assert.strictEqual(p.card.hidden, true, '읽은 글이 없으면 이어 보기를 숨긴다');
p.press('market'); assert.deepStrictEqual(p.shown(), ['market']); assert.deepStrictEqual(p.pressed(), ['market']);
assert.strictEqual(p.location.hash, '#market'); assert.strictEqual(p.saved['nine-story-topic'], 'market');
p.press('all'); assert.strictEqual(p.shown().length, topics.length - 1);
assert.deepStrictEqual(open('#life', null).shown(), ['life']); assert.deepStrictEqual(open('#nope', null).pressed(), ['all']);
p = open('', JSON.stringify({ view: 'econ-money', title: '5장 돈이란 무엇인가 · 경제 이야기' }));
assert.strictEqual(p.card.hidden, false); assert.strictEqual(p.card.href, 'econ-money.html'); assert.strictEqual(p.small.textContent, '5장 돈이란 무엇인가 · 경제 이야기');
['{망가진 값', JSON.stringify({ view: 'javascript:alert(1)', title: 'x' }), JSON.stringify({ view: 'econ-money' })].forEach((bad) => assert.strictEqual(open('', bad).card.hidden, true));

// 글 화면: 사이트 안에서 열면 블로그 링크가 '이야기 고르기'가 되고 읽은 글이 남는다. 고르기 화면·깃허브 주소는 그대로다.
const child = read('js/learn-search.js'), part = child.slice(child.indexOf('/* 사이트 안의 이야기 화면'));
function story(view, name, topic) {
  const saved = {}, back = { href: 'https://ghlee.tistory.com', textContent: '← 블로그로 돌아가기' };
  const win = { name, addEventListener() {}, location: { pathname: '/tistory-ticker/learn/' + view + '.html', hash: '', origin: 'https://goodbyestarwars.github.io' },
    sessionStorage: { getItem: () => topic }, localStorage: { setItem: (k, v) => { saved[k] = JSON.parse(v); } } };
  win.parent = { postMessage() {} };
  vm.runInNewContext(part, { window: win, document: { title: '채권 이야기', styleSheets: [], createElement: () => ({}), head: { appendChild() {} }, addEventListener() {}, querySelector: (s) => (/legal-back/.test(s) ? back : { textContent: '채권' }) } });
  return { back, last: saved['nine-story-last'] };
}
let s = story('bond-market', 'nine-story:dark', 'market');
assert.strictEqual(s.back.href, 'stories.html#market'); assert.strictEqual(s.back.textContent, '← 이야기 고르기'); assert.deepStrictEqual(s.last, { view: 'bond-market', title: '채권 이야기' });
assert.strictEqual(story('bond-market', 'nine-story:light', null).back.href, 'stories.html');
s = story('stories', 'nine-story:light', 'market'); assert.strictEqual(s.last, undefined); assert.strictEqual(s.back.href, 'https://ghlee.tistory.com');
s = story('bond-market', '', 'market'); assert.strictEqual(s.last, undefined); assert.strictEqual(s.back.href, 'https://ghlee.tistory.com');
console.log('story picker OK', stories.length, chapters.length);
