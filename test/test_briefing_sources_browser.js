// 실제 게시글 저장 HTML 또는 테스트 입력으로 기존 공통 처리의 DOM/표시를 확인한다.
'use strict';
const fs = require('fs'), path = require('path'), assert = require('node:assert/strict');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const root = path.join(__dirname, '..');
const js = fs.readFileSync(path.join(root, 'js/skin-main.js'), 'utf8');
const start = js.indexOf('  (function styleBriefingPost() {');
const fn = js.slice(start, js.indexOf('  })();', start) + 7);
const css = ['style.css', 'css/ui-system.css', 'css/briefing-post.css'].map(p => fs.readFileSync(path.join(root, p), 'utf8').replace(/@import\s+[^;]+;/g, '')).join('\n');
const fixture = '<h2>본문 제목</h2><p>보존할 본문</p><h2>자료 출처</h2>' +
  '<p id="title-link">기사 제목 — <a href="https://example.com/a">원문</a></p>' +
  '<ul><li id="url-link">다른 제목 (<a href="https://example.com/b">https://example.com/b</a>)</li>' +
  '<li id="named-link"><a href="https://example.com/c">매체｜기존 제목</a></li>' +
  '<li id="url-only"><a href="https://example.com/d">https://example.com/d</a></li>' +
  '<li id="multi">비교 제목 <a href="https://example.com/e">원문</a> <a href="https://example.com/f">추가</a></li>' +
  '<li id="unsafe">이동 금지 <a href="javascript:void(0)">원문</a></li></ul><p id="after">작성 기준: 원래 자리 보존</p>';
(async () => {
  const browser = await chromium.launch({ channel: process.env.PW_CHANNEL || 'msedge', headless: true });
  try {
    const inputs = [['fixture', fixture]];
    if (process.env.BRIEFING_HTML_DIR) for (const id of ['1311', '1315', '1319']) {
      const html = fs.readFileSync(path.join(process.env.BRIEFING_HTML_DIR, id + '.html'), 'utf8');
      const body = /<div class="contents_style">([\s\S]*?)<\/div>\s*<!-- System - START -->/.exec(html);
      assert(body, id + ' 본문 추출'); inputs.push([id, body[1]]);
    }
    for (const [name, content] of inputs) for (const width of [1280, 390]) for (const dark of [false, true]) {
      const page = await browser.newPage({ viewport: { width, height: 1000 } });
      await page.route('**/*', route => route.abort());
      await page.setContent('<html class="' + (dark ? 'dark' : '') + '"><head></head><body><article class="post-single"><header class="post-single-header"><span class="post-cat-badge">마켓 브리핑</span></header><div class="post-single-body"><div class="contents_style">' + content + '</div></div></article></body></html>');
      await page.addStyleTag({ content: css });
      const linksBefore = await page.locator('.contents_style a[href]').evaluateAll(nodes => nodes.map(n => n.getAttribute('href')));
      await page.evaluate(fn);
      assert.deepEqual(await page.locator('.contents_style a[href]').evaluateAll(nodes => nodes.map(n => n.getAttribute('href'))), linksBefore, name + ' 주소·순서 보존');
      const source = page.locator('.nbp-sources');
      assert.equal(await source.count(), 1, name + ' 출처 한 블록');
      assert.equal(await source.evaluate(n => getComputedStyle(n).borderTopWidth), '1px');
      const sizes = await source.locator('p, li, a, .nbp-sources-title').evaluateAll(nodes => nodes.map(n => getComputedStyle(n).fontSize));
      assert(sizes.every(s => s === '13px'), name + ' 출처 크기: ' + sizes.join(','));
      if (await source.locator('.nbp-sources-title').count()) assert.equal(await source.locator('.nbp-sources-title').evaluate(n => getComputedStyle(n).backgroundColor), 'rgba(0, 0, 0, 0)');
      assert(await source.evaluate(n => n.scrollWidth <= n.clientWidth + 1), name + ' 출처 가로 넘침');
      if (name === 'fixture') {
        assert.equal(await page.locator('#title-link a').innerText(), '기사 제목');
        assert.equal(await page.locator('#url-link a').innerText(), '다른 제목');
        assert.equal(await page.locator('#named-link a').innerText(), '매체｜기존 제목');
        assert.equal(await page.locator('#url-only a').innerText(), 'https://example.com/d');
        assert.equal(await page.locator('#multi a').count(), 2);
        assert.equal(await page.locator('#unsafe').innerText(), '이동 금지 원문');
        assert.equal(await page.locator('.nbp-sources #after').count(), 0);
      }
      await page.evaluate(fn);
      assert.equal(await page.locator('.nbp-sources').count(), 1, '재실행 중복 없음');
      if (name === '1319' && process.env.BRIEFING_SCREENSHOT_DIR) {
        await source.screenshot({ path: path.join(process.env.BRIEFING_SCREENSHOT_DIR, 'sources-' + width + '-' + (dark ? 'dark' : 'light') + '.png') });
      }
      await page.close();
    }
    console.log('PASS briefing source DOM, title links, URL preservation, 13px, divider, desktop/mobile, light/dark (' + inputs.length * 4 + ' cases)');
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
