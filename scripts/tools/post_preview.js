#!/usr/bin/env node
/* 티스토리 포스트 본문 HTML → 사이트와 같은 모습의 로컬 미리보기 HTML.
   사이트 운영 코드(origin/master의 style.css·css/briefing-post.css·js/skin-main.js)를 파일 안에 그대로 넣어, 마켓 브리핑 글의 SKT형 배치
   (buildSectionLayout·css/briefing-post.css)를 복사 없이 재사용한다. 붙여넣을 본문 파일은 바꾸지 않는다.
   사용: node scripts/tools/post_preview.js <본문.html> "<글 제목>" [출력.html]
   기본 출력: <본문>.preview.html (posts/는 미리보기 전용) */
'use strict';
const fs = require('fs');
const path = require('path');

const [src, title, outArg] = process.argv.slice(2);
if (!src || !title) {
  console.error('사용: node scripts/tools/post_preview.js <본문.html> "<글 제목>" [출력.html]');
  process.exit(1);
}
const { execFileSync } = require('child_process');
/* 미리보기 창은 외부 네트워크가 없을 수 있어 운영 파일을 안에 넣는다. 운영과 같게 origin/master 판을 우선 쓴다. */
const ROOT = path.resolve(__dirname, '..', '..');
function asset(rel) {
  try { return execFileSync('git', ['show', 'origin/master:' + rel], { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 << 20 }); }
  catch (e) { return fs.readFileSync(path.join(ROOT, rel), 'utf8'); }
}
const inl = (s) => s.replace(/<\/(script|style)/gi, '<\\/$1');
const body = fs.readFileSync(src, 'utf8');
const esc = (s) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const out = outArg || src.replace(/\.html?$/i, '') + '.preview.html';

const html = `<!DOCTYPE html>
<html lang="ko">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)} (미리보기)</title>
<style>${inl(asset('style.css'))}</style>
<style data-briefing-post-css>${inl(asset('css/briefing-post.css'))}</style>
</head>
<body>
<!-- 티스토리 글 화면의 최소 구조: skin-main.js styleBriefingPost가 이 배지·본문을 찾는다 -->
<article class="post-single">
  <header class="post-single-header">
    <span class="post-cat-badge">마켓 브리핑</span>
    <h1 class="post-single-title">${esc(title)}</h1>
  </header>
  <div class="post-single-body"><div class="contents_style">
${body}
  </div></div>
</article>
<link data-briefing-post-css>
<script>${inl(asset('js/skin-main.js'))}</script>
</body>
</html>
`;
fs.writeFileSync(out, html, 'utf8');
console.log(path.resolve(out));
