#!/usr/bin/env node
/* scripts/story_catalog.js 목록으로 홈 이야기 카드(js/skin-shell.js)와 이야기 고르기 화면(learn/stories.html)을 만든다.
   사용: node scripts/build_story_picker.js          (파일 갱신)
         node scripts/build_story_picker.js --check   (목록과 같은지만 확인, 다르면 종료코드 1) */
'use strict';
const fs = require('fs'), path = require('path');
const { stories, groups, chapters } = require('./story_catalog.js');
const ROOT = path.resolve(__dirname, '..');
const SHELL = path.join(ROOT, 'js', 'skin-shell.js'), PAGE = path.join(ROOT, 'learn', 'stories.html');
const SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">';
const byView = new Map(stories.map((s) => [s.view, s]));

const homeCards = stories.map((s) =>
  `        '<a class="learn-card" style="--lc-a:${s.colors[0]};--lc-b:${s.colors[1]}" href="/page/story?view=${s.view}"><span class="learn-icon">${SVG}${s.icon}</svg></span>` +
  `<i class="learn-arrow" aria-hidden="true">↗</i><b>${s.title}</b><span class="learn-description">${s.home}</span>${s.tag ? `<small>${s.tag}</small>` : ''}</a>' +`);

function card(view, title, desc, icon) {
  return `      <a class="sp-card" href="${view}.html">${icon}<span class="sp-text"><b>${title}</b><small>${desc}</small></span></a>`;
}
function picture(s) { return `<span class="sp-icon" style="background:${s.colors[1]}">${SVG}${s.icon}</svg></span>`; }
function section(id, name, count, cards, first) {
  return `    <section class="sp-group" data-group="${id}"${first ? '' : ' hidden'}>\n      <h2>${name} <span class="sp-count">${count}</span></h2>\n      <div class="sp-grid">\n${cards.join('\n').replace(/^/gm, '  ')}\n      </div>\n    </section>`;
}
const intro = byView.get('economy-story');
const topics = groups.map((g) => [g.id, g.name]).concat([['basics', `경제 기초 ${chapters.length}장`], ['all', '전체']]);
const sections = groups.map((g, i) => section(g.id, g.name, g.views.length + '편', g.views.map((v) => {
  const s = byView.get(v);
  return card(v, s.title, s.short, picture(s));
}), i === 0)).concat(section('basics', '경제 기초', chapters.length + '장',
  [card('economy-story', '소개와 차례', intro.short, picture(intro))].concat(chapters.map(([view, title], i) =>
    card(view, title, (i + 1) + '장', `<span class="sp-icon sp-icon--plain">${i + 1}</span>`)))));
const picker = `    <div class="sp-topics" role="group" aria-label="주제 고르기">\n${topics.map(([id, name], i) =>
  `      <button type="button" data-topic="${id}" aria-pressed="${i === 0}">${name}</button>`).join('\n')}\n    </div>\n${sections.join('\n')}`;

function replaceCards(src) {
  const eol = src.includes('\r\n') ? '\r\n' : '\n', lines = src.split(eol);
  const at = lines.findIndex((l) => l.includes('\'<a class="learn-card"'));
  let end = at;
  while (lines[end] && lines[end].includes('\'<a class="learn-card"')) end += 1;
  if (at < 0) throw new Error('skin-shell.js에서 이야기 카드를 찾지 못했다');
  lines.splice(at, end - at, ...homeCards);
  return lines.join(eol);
}
function replacePicker(src) {
  const eol = src.includes('\r\n') ? '\r\n' : '\n';
  const open = '<!-- 목록 시작: scripts/build_story_picker.js가 만든다 -->', close = '<!-- 목록 끝 -->';
  const a = src.indexOf(open), b = src.indexOf(close);
  if (a < 0 || b < a) throw new Error('stories.html에서 목록 자리를 찾지 못했다');
  return src.slice(0, a + open.length) + eol + picker.replace(/\n/g, eol) + eol + '    ' + src.slice(b);
}

const grouped = groups.flatMap((g) => g.views);
const missing = stories.map((s) => s.view).filter((v) => v !== 'economy-story' && grouped.filter((x) => x === v).length !== 1)
  .concat(grouped.filter((v) => !byView.has(v)));
if (missing.length) { console.error('주제에 한 번씩 들어가지 않은 이야기: ' + missing.join(', ')); process.exit(1); }

let stale = false;
[[SHELL, replaceCards], [PAGE, replacePicker]].forEach(([file, make]) => {
  const now = fs.readFileSync(file, 'utf8'), next = make(now);
  if (now === next) return;
  stale = true;
  if (!process.argv.includes('--check')) { fs.writeFileSync(file, next); console.log('갱신 ' + path.relative(ROOT, file)); }
});
if (process.argv.includes('--check') && stale) { console.error('이야기 목록과 화면이 다르다. node scripts/build_story_picker.js 를 실행한다.'); process.exit(1); }
if (!stale) console.log('이야기 목록과 화면이 같다');
