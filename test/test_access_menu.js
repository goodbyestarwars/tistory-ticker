'use strict';
// node test/test_access_menu.js  (Playwright + Edge 필요: test_kis_menu.js 와 같은 환경)
// 비로그인·장애·일반 회원·관리자 메뉴, 모바일 하단 탭, 화면 설정 반영을 실제 브라우저로 확인한다.
const fs = require('node:fs');
const assert = require('node:assert/strict');
const {chromium} = require(process.env.PLAYWRIGHT_MODULE || 'playwright');

const KEYS = ['guestbook','calendar','briefing','news','indicators','indicators-crypto','home','stories','analysis','stock-search','chart','watchlist','market-map','stocks','scanner','strategy','tools','my','market-temp','autotrader','kis'];
const PUB = ['guestbook','calendar','briefing','news','indicators-crypto'];
function policy(admin, authenticated = admin, off = []) {
  return {data: {isAdmin: admin, authenticated, screens: Object.fromEntries(KEYS.map(k => {
    const level = PUB.includes(k) ? 'public' : k === 'indicators' ? 'member' : 'admin';
    const en = !off.includes(k);
    const roles = {guest: en && level === 'public', member: en && level !== 'admin', admin: en};
    return [k, {label: k, public: level === 'public', level, enabled: en,
      allowed: admin ? roles.admin : authenticated ? roles.member : roles.guest,
      locked: k === 'guestbook', roles}];
  }))}};
}

(async () => {
  const browser = await chromium.launch(process.env.PW_CHANNEL ? {channel: process.env.PW_CHANNEL, headless: true} : {headless: true});
  const scenarios = [['비로그인', false, false, null], ['일반회원', false, true, null], ['인증장애', false, false, 'fail'], ['관리자', true, true, null]];
  for (const width of [1280, 390, 320]) {
    for (const [name, admin, authenticated, mode] of scenarios) {
      const page = await browser.newPage({viewport: {width, height: 800}});
      await page.setContent('<html><head></head><body><nav class="navbar"><div id="navSearchMount"></div></nav><div id="nav-menu-mount"></div></body></html>');
      await page.addStyleTag({content: fs.readFileSync('style.css', 'utf8')});
      await page.evaluate(([p, mode]) => {
        window.T = {config: {IS_LOGIN: true, ROLE: 'owner'}};
        window.__policy = p;
        const real = window.fetch;
        window.fetch = (u, i) => /access-policy/.test(u)
          ? (mode === 'fail' ? Promise.reject(new TypeError('down')) : Promise.resolve({ok: true, json: () => Promise.resolve(window.__policy)}))
          : real(u, i);
      }, [policy(admin, authenticated), mode]);
      await page.addScriptTag({content: fs.readFileSync('js/access-gate.js', 'utf8')});
      await page.addScriptTag({content: fs.readFileSync('js/skin-menu.js', 'utf8')});
      await page.waitForTimeout(150);
      const links = await page.locator('#nav-menu-mount a, #nav-menu-mount .nav-group-trigger').allTextContents();
      const text = links.map(t => t.trim()).join('|');
      if (!admin) {
        for (const forbidden of ['증시온도', '종목분석', '검색기', '전략검색', '독립 차트', 'MY', '자동매매', 'KIS', '트레이딩', '화면 설정', '물타기', '관리자', '시스템 구성 및 상태']) {
          assert.ok(!text.includes(forbidden), `${name}/${width} must hide ${forbidden}: ${text}`);
        }
        const indicatorHref = authenticated && mode !== 'fail' ? '/page/market?view=index' : '/page/market?view=index&tab=crypto';
        assert.ok(await page.locator('#nav-menu-mount a[href="' + indicatorHref + '"]').count(), `${name}/${width} 시장지표 target`);
        assert.ok(!text.includes('이야기 시리즈'), `${name}/${width} story series is dashboard content, not a menu: ${text}`);
        for (const must of ['홈', '시장', '주요 뉴스', '시장 이야기', '캘린더', '대화방']) assert.ok(text.includes(must), `${name}/${width} must show ${must}: ${text}`);
        assert.equal(await page.locator('#navSearchInput').count(), 0, 'no stock search UI');
      } else {
        for (const must of ['홈', '종목분석', '검색기', 'MY', '관리자', '계좌관리', '트레이딩 도구', '화면 설정', '시스템 구성 및 상태', '시장지표']) assert.ok(text.includes(must), `admin/${width} must show ${must}: ${text}`);
        assert.equal(await page.locator('#navSearchInput').count(), 1, 'admin keeps search');
      }
      console.log('PASS', name, width);
      if (name === '관리자' && width === 1280) {
        // 설정 저장 직후 반영: 캘린더 OFF
        await page.evaluate(() => { window.__policy = JSON.parse(JSON.stringify(window.__policy)); window.__policy.data.screens.calendar.allowed = false; });
        await page.evaluate(() => window.NineAccess.refresh().then(() => window.dispatchEvent(new Event('nineaccess:change'))));
        await page.waitForTimeout(100);
        assert.ok(!(await page.locator('#nav-menu-mount').innerText()).includes('캘린더'), 'OFF hides the menu entry');
      }
      await page.close();
    }
  }
  // 모바일 하단 탭바: 비로그인은 공개 4개 + 더보기
  for (const [name, admin] of [['비로그인', false], ['관리자', true]]) {
    const page = await browser.newPage({viewport: {width: 390, height: 800}});
    await page.setContent('<html><head></head><body><div id="nav-menu-mount"></div></body></html>');
    await page.evaluate(([p]) => {
      window.__policy = p;
      window.fetch = (u) => Promise.resolve({ok: true, json: () => Promise.resolve(window.__policy)});
    }, [policy(admin)]);
    await page.addScriptTag({content: fs.readFileSync('js/access-gate.js', 'utf8')});
    await page.addScriptTag({content: fs.readFileSync('js/skin-menu.js', 'utf8')});
    await page.addScriptTag({content: fs.readFileSync('js/home-mobile-tabs.js', 'utf8')});
    await page.waitForTimeout(200);
    const labels = (await page.locator('#mtabBar .mtab-bar-item').allTextContents()).map(t => t.trim());
    if (admin) assert.deepEqual(labels, ['홈', '시장', '종목', '더보기']);
    else {
      assert.deepEqual(labels, ['홈', '시장', '캘린더', '대화방', '더보기']);
      assert.equal(await page.locator('#mtabBar [data-mtab="market"]').getAttribute('href'), '/page/market?view=index&tab=crypto');
    }
    console.log('PASS mobile tabbar', name, labels.join('/'));
    await page.close();
  }
  await browser.close();
})().catch(e => { console.error(e); process.exit(1); });
