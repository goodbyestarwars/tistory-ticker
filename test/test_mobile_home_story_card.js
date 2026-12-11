/* 모바일 경제이야기 이중 테두리·상단 패딩 회귀 검증.
 * node test/test_mobile_home_story_card.js */
'use strict';
const fs = require('node:fs');
const assert = require('node:assert/strict');
const js = fs.readFileSync('js/home-mobile-tabs.js', 'utf8');
const css = fs.readFileSync('css/home-mobile-tabs.css', 'utf8');
const style = fs.readFileSync('style.css', 'utf8');
const shell = fs.readFileSync('js/skin-shell.js', 'utf8');
assert.match(js, /mount\.className\s*=\s*'home-story-section'/);
assert.doesNotMatch(js, /mount\.className\s*=\s*'[^']*\bhome-widget\b/);
assert.match(style, /:where\(\.home-widget, \.home-realtime-board, \.home-economic-news\)(?::has\(> \.home-widget-actions\))?\s*\{\s*padding:\s*56px/);
assert.match(shell, /<nav class="site-footer-links site-footer-learn"/);
assert.match(css, /body\.m-tabs #homeStorySeries > nav\.site-footer-learn\s*\{[^}]*display:\s*grid;[^}]*grid-template-columns:\s*minmax\(0,\s*1fr\);[^}]*padding:\s*var\(--ui-card-padding\);/);
assert.match(js, /mount\.appendChild\(node\)/);
assert.match(js, /footer\.insertBefore\(node, storySlot\)/);
assert.match(js, /storySlot\.remove\(\)/);
assert.match(js, /if \(modeKey === 'open'\) adoptStory\(\)/);
assert.match(js, /\['\.learn-card-grid', ''\]/);
assert.match(css, /@media \(max-width: 720px\)/);
assert.doesNotMatch(css, /!important/);
// 카드형(2026-12-11): 머리줄(LEARN·제목·설명 | 쪽수·이전·다음) + 같은 크기 카드(44px 색 아이콘 칸·↗). 책 모양 잔여 금지.
const editorial = fs.readFileSync('css/home-editorial.css', 'utf8');
assert.match(shell, /<span class="learn-eyebrow he-eyebrow">LEARN<\/span>/);
assert.match(shell, /<span class="learn-page-count he-page"[^>]*><\/span><button type="button" class="he-round" data-learn-prev/);
assert.doesNotMatch(shell, /learn-volume|learn-toc-head|learn-folio/);
assert.equal((shell.match(/<a class="learn-card"/g) || []).length, (shell.match(/<span class="learn-icon">/g) || []).length);
assert.match(shell, /padStart\(2, '0'\) \+ ' \/ ' \+ String\(total\)\.padStart\(2, '0'\)/);
assert.doesNotMatch(style, /counter\(story\)|learn-book-edges|learn-ribbon/);
assert.doesNotMatch(editorial, /!important|box-shadow:(?!\s*none)/);
// 2026-12-11 사용자 확정: 파스텔 선그림 카드 194×235, 2줄, 굵은 소제목·제목, 링크 파일 이름별 그림.
assert.match(editorial, /grid-auto-columns: 194px;/);
assert.match(editorial, /aspect-ratio: 194 \/ 235;/);
assert.match(editorial, /grid-template-rows: repeat\(2, auto\);/);
assert.match(editorial, /a\.learn-card small \{ order: -1;[^}]*font: 700 11px/);
assert.match(shell, /function decorateLearnCards\(\)/);
for (const slug of (shell.match(/learn\/([\w-]+)\.html"><span class="learn-icon">/g) || []).map((m) => m.split('/')[1].split('.')[0])) {
  assert.match(shell, new RegExp("'" + slug + "': '<"), slug + ' 카드 그림 없음');
}
console.log('모바일 경제이야기 단일 카드·공통 패딩·이동/복원 검증 통과');
