'use strict';
require('./helpers/common_runtime');
const fs = require('fs'), path = require('path'), vm = require('vm'), assert = require('node:assert/strict');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const root = path.join(__dirname, '..');
const js = fs.readFileSync(path.join(root, 'js/skin-main.js'), 'utf8');
const start = js.indexOf('  (function styleBriefingPost() {');
const stylePost = js.slice(start, js.indexOf('  })();', start) + 7);
const optSource = fs.readFileSync(path.join(root, 'js/kospi-futures.js'), 'utf8').replace('global.KospiFutures = KospiFutures;', 'global.KospiFutures = KospiFutures; global.optTest={section:buildOptionSection,card:buildOptCardBody};');
const win = { addEventListener() {} };
vm.runInNewContext(optSource, { window: win, document: { readyState: 'loading', addEventListener() {} }, localStorage: { getItem() { return null; } }, console, Date });
const css = ['style.css', 'css/ui-system.css', 'css/briefing-post.css', 'css/market-indicators.css', 'css/kospi-futures.css'].map(p => fs.readFileSync(path.join(root, p), 'utf8').replace(/@import\s+[^;]+;/g, '')).join('\n');
const sourcePath = path.join(process.env.BRIEFING_HTML_DIR, '1313.html');
const body = /<div class="contents_style">([\s\S]*?)<\/div>\s*<!-- System - START -->/.exec(fs.readFileSync(sourcePath, 'utf8'))[1];
(async () => {
  const browser = await chromium.launch({ channel: process.env.PW_CHANNEL || 'msedge', headless: true });
  try {
    for (const width of [1280, 390, 320]) for (const dark of [false, true]) {
      const page = await browser.newPage({ viewport: { width, height: 1000 } });
      await page.route('**/*', r => r.abort());
      await page.setContent('<html class="' + (dark ? 'dark' : '') + '"><body style="margin:16px"><article class="post-single"><header class="post-single-header"><span class="post-cat-badge">마켓 브리핑</span></header><div class="post-single-body"><div class="contents_style">' + body + '</div></div></article><div class="mi-wrap" id="kospi-futures">' + win.optTest.section() + '</div></body></html>');
      await page.addStyleTag({ content: css });
      const table = page.locator('.contents_style table').filter({ hasText: '보도로 확인된 내용' });
      const textBefore = await table.innerText();
      const before = await table.evaluate(t => t.getBoundingClientRect().width);
      await page.evaluate(stylePost);
      assert.equal(await table.innerText(), textBefore, '표 내용 보존');
      const sizes = await table.evaluate(t => ({ table: t.getBoundingClientRect().width, body: t.closest('.contents_style').getBoundingClientRect().width, wrap: t.parentElement.getBoundingClientRect().width }));
      assert(Math.abs(sizes.table - sizes.body) < 2, width + ' 표가 본문 폭: ' + JSON.stringify(sizes));
      assert(Math.abs(sizes.wrap - sizes.body) < 2, '바깥 상자 고정폭 해제');
      if (width === 1280) assert(sizes.table > before, '기존620px보다 확대');
      for (const side of ['CALL', 'PUT']) {
        const html = win.optTest.card({ volume: side === 'CALL' ? 5239 : 45753, oi: 31545, oi_change: side === 'CALL' ? 198 : null, updated_at: '2026-12-06T07:01:00+09:00' }, side);
        await page.locator('.kf-opt-card[data-side="' + side + '"] .kf-opt-body').evaluate((el, value) => { el.classList.remove('kf-loading'); el.innerHTML = value; }, html);
      }
      const layout = await page.evaluate(() => {
        const intro = document.querySelector('.kf-option-intro'), parts = [...intro.children].map(n => n.getBoundingClientRect()), cards = [...document.querySelectorAll('.kf-opt-title')].map(n => n.getBoundingClientRect());
        return { gap1: parts[1].top - parts[0].bottom, gap2: parts[2].top - parts[1].bottom, titleDelta: cards[0].top - cards[1].top, beforeCards: intro.getBoundingClientRect().bottom <= cards[0].top, overflow: document.documentElement.scrollWidth > innerWidth };
      });
      assert.equal(layout.gap1, 6); assert.equal(layout.gap2, 6);
      assert(layout.beforeCards, '공통 설명은 두 카드 위');
      if (width === 1280) assert.equal(layout.titleDelta, 0, '콜·풋 제목 기준선 동일');
      assert(!layout.overflow, width + ' 화면 가로 넘침 없음');
      if (process.env.BRIEFING_SCREENSHOT_DIR) {
        await table.screenshot({ path: path.join(process.env.BRIEFING_SCREENSHOT_DIR, 'table-' + width + '-' + dark + '.png') });
        await page.locator('[data-section-key="option"]').screenshot({ path: path.join(process.env.BRIEFING_SCREENSHOT_DIR, 'option-' + width + '-' + dark + '.png') });
      }
      await page.close();
    }
    console.log('PASS actual 1313 table width/content, shared option intro 6px spacing, call/put alignment, desktop/mobile 320/390, light/dark (6 cases)');
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
