'use strict';
require('./helpers/common_runtime');
const fs = require('fs'), vm = require('vm'), path = require('path'), assert = require('node:assert/strict');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const raw = fs.readFileSync('js/market-temp.js', 'utf8').replace('global.MarketTemp = MarketTemp;', 'global.MarketTemp = MarketTemp; global.briefQA={renderBriefing_};');
const sb = { window: {}, document: { readyState: 'loading', addEventListener() {} }, console, setTimeout, clearTimeout };
vm.runInNewContext(raw, sb);
const css = ['style.css', 'css/ui-system.css', 'css/soft-ui.css', 'css/market-temp.css'].map(p => fs.readFileSync(p, 'utf8').replace(/@import\s+[^;]+;/g, '')).join('\n');
const inputs = Object.fromEntries(['spx', 'nas', 'dji', 'sox', 'vix', 'fx'].map((k, i) => [k, { pct: [0.06, 0.34, -0.2, -3.9, 0.16, -0.1][i], date: '20261203' }]));
(async () => {
  const browser = await chromium.launch({ channel: process.env.PW_CHANNEL || 'msedge', headless: true });
  try {
    for (const width of [1280, 390, 320]) for (const dark of [false, true]) for (const tone of ['up', 'down', 'flat']) {
      const bucket = { label: { up: '상승 우세', down: '하락 우세', flat: '방향 모름' }[tone], n: 41, span: '최근 232일', gap: '시초 상승 출발 93%', close: '상승 마감 78%' };
      const rendered = sb.window.briefQA.renderBriefing_({ today: '2026-12-04', briefing: { status: 'final', targetDate: '2026-12-04', snapshot: { inputs, night: { included: true, gapPct: 0.88, close: 840, dayClose: 832, change: 8, sessionDate: '20261203' }, signal: { tone, bucket } } } });
      const page = await browser.newPage({ viewport: { width, height: 1000 } });
      await page.route('**/*', r => r.abort());
      await page.setContent('<html class="' + (dark ? 'dark' : '') + '"><body style="margin:16px"><div id="market-temp"><section class="mt-section mt-card mt-tomorrow-card">' + rendered.body + '</section></div></body></html>');
      await page.addStyleTag({ content: css });
      // 2026-12-07: 판정·미국장·한국장 영향·근거를 한 줄(.mt-tm-oneline)로. 근거 상세 문장은 title로 보존.
      assert.equal(await page.locator('.mt-tm-oneline').count(), 1, '한 줄 판정');
      assert.equal(await page.locator('.mt-tm-proof, .mt-tm-brief').count(), 0, '여러 줄 근거 상자 없음');
      assert.equal(await page.locator('.mt-tm-item').count(), 6, '기존 지표6개 유지');
      const line = page.locator('.mt-tm-oneline');
      const text = await line.innerText();
      assert(text.includes('41일') && text.includes('93%'), '근거 통계 보존');
      assert((await line.locator('[title]').getAttribute('title')).includes('78%'), '마감 통계는 상세(title)에 보존');
      const layout = await page.evaluate(() => {
        const l = document.querySelector('.mt-tm-oneline').getBoundingClientRect();
        return { height: l.height, overflow: document.documentElement.scrollWidth > innerWidth };
      });
      if (width === 1280) assert(layout.height <= 44, 'PC 한 줄 높이 ' + layout.height);
      assert(!layout.overflow, JSON.stringify({ width, dark, tone, layout }));
      if (tone === 'up' && process.env.BRIEFING_SCREENSHOT_DIR) await page.locator('.mt-tomorrow-card').screenshot({ path: path.join(process.env.BRIEFING_SCREENSHOT_DIR, 'combined-' + width + '-' + dark + '.png') });
      await page.close();
    }
    console.log('PASS briefing one-line verdict with statistics, 6 indicators unchanged, up/down/flat × desktop/mobile320/390 × light/dark (18 cases)');
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
