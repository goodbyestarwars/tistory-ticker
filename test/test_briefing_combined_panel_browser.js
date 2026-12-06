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
      assert.equal(await page.locator('.mt-tm-verdict > .mt-tm-proof').count(), 1, '판단 안에 신뢰 근거 한 번');
      assert.equal(await page.locator('.mt-tomorrow-card > .mt-tm-proof').count(), 0, '별도 근거 상자 없음');
      assert.equal(await page.locator('.mt-tm-item').count(), 6, '기존 지표6개 유지');
      const proof = page.locator('.mt-tm-proof');
      assert.equal(await proof.locator(':scope > b').evaluate(n => getComputedStyle(n).fontSize), '12px', '근거 제목 크기 보존');
      assert.equal(await proof.locator('.mt-tm-proof-line b').first().evaluate(n => getComputedStyle(n).fontSize), '12.5px', '통계가 판단 제목 크기를 상속하지 않음');
      assert((await proof.innerText()).includes('41거래일') && (await proof.innerText()).includes('93%') && (await proof.innerText()).includes('78%'), '원래 통계 보존');
      const layout = await page.evaluate(() => {
        const panel = document.querySelector('.mt-tm-verdict'), proof = panel.querySelector('.mt-tm-proof'), brief = panel.querySelector('.mt-tm-brief'), p = panel.getBoundingClientRect(), r = proof.getBoundingClientRect(), indicators = document.querySelector('.mt-tm-why').getBoundingClientRect(), s = getComputedStyle(proof);
        return { contained: r.bottom <= p.bottom && r.top >= brief.getBoundingClientRect().bottom, fullWidth: r.width >= p.width - 40, after: indicators.top >= p.bottom, background: s.backgroundColor, border: s.borderTopWidth, radius: s.borderRadius, overflow: document.documentElement.scrollWidth > innerWidth };
      });
      assert(layout.contained && layout.fullWidth && layout.after, JSON.stringify({ width, dark, tone, layout }));
      assert.equal(layout.background, 'rgba(0, 0, 0, 0)'); assert.equal(layout.border, '1px'); assert.equal(layout.radius, '0px'); assert(!layout.overflow);
      if (tone === 'up' && process.env.BRIEFING_SCREENSHOT_DIR) await page.locator('.mt-tomorrow-card').screenshot({ path: path.join(process.env.BRIEFING_SCREENSHOT_DIR, 'combined-' + width + '-' + dark + '.png') });
      await page.close();
    }
    console.log('PASS briefing judgment/proof one panel, statistics and6 indicators unchanged, up/down/flat × desktop/mobile320/390 × light/dark (18 cases)');
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
