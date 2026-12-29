const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const path = require('node:path');

async function verify() {
  const browser = await chromium.launch({ channel: 'msedge' });
  try {
    const page = await browser.newPage();
    const pageErrors = [];
    page.on('pageerror', error => pageErrors.push(error.message));
    const requests = [];
    await page.route('**/*', route => {
      const url = new URL(route.request().url());
      if (url.hostname === 'goodbyestarwars.github.io' && url.pathname.endsWith('/data/krx_map.js')) {
        return route.fulfill({ contentType: 'text/javascript; charset=utf-8', path: path.join(__dirname, '../data/krx_map.js') });
      }
      if (url.hostname !== 'fixture.invalid') return route.abort();
      requests.push(url.pathname);
      return route.fulfill({ contentType: 'text/html; charset=utf-8', body: `
        <main data-market-discussion class="market-discussion">
          <div class="discussion-stockbar"><input id="discussionStockInput">
          <button data-discussion-stock="all">전체</button>
          <button data-discussion-stock="005930">삼성전자</button></div>
          <div class="discussion-current"><strong data-discussion-current></strong><button data-discussion-clear>해제</button></div>
          <div class="discussion-native-guestbook"><div class="discussion-write">
            <div class="discussion-guest-fields"><input name="name" aria-label="이름"><input type="password" aria-label="비밀번호"></div><span class="discussion-write-note">등록하면 티스토리 방명록에 저장됩니다.</span><textarea aria-label="의견"></textarea><input type="submit" value="등록">
          </div></div>
          <div class="discussion-list-heading"><span data-discussion-count></span></div>
          <div class="discussion-list"><ol>
            <li data-discussion-entry class="guest_general"><div class="discussion-item-head">
              <span class="name">닉네임</span><span class="date">2026.11.09 10:20</span>
              <button>답글</button></div>
              <p class="discussion-item-body">[005930] 첫줄<br>&lt;img src=x onerror=alert(1)&gt;</p>
              <ul><li class="discussion-reply">답글 본문</li></ul>
            </li>
            <li data-discussion-entry class="guest_general"><div class="discussion-item-head">
              <span class="name">일반 사용자</span><span class="date">2026.11.09 11:20</span></div>
              <p class="discussion-item-body">일반방 글 [005930] 언급</p>
            </li>
            <li data-discussion-entry class="guest_general"><div class="discussion-item-head">
              <span class="name">이전 사용자</span><span class="date">2026.11.08 09:00</span></div>
              <p class="discussion-item-body">이전 글<br>종목 | 매수가 | 수익률<br>삼성전자 | 183,800 | +1.66%<br>&lt;b&gt;하이닉스 | 1,174,000 | -0.25%<br>한 줄만 | 쓴 글</p>
            </li>
            <li data-discussion-entry class="guest_admin"><div class="discussion-item-head">
              <span class="name">gOOdbyestar</span><span class="date">2026.11.21 03:12</span></div>
              <p class="discussion-item-body">블로그 주인 공개 글</p>
            </li>
            <li data-discussion-entry class="guest_admin_secret"><p>주인 비밀 본문</p></li>
            <li data-discussion-entry class="guest_secret"><p>비밀 본문</p></li>
            <li data-discussion-entry class="guest_general"><div class="discussion-item-head">
              <span class="name">상장 종목 사용자</span><span class="date">2026.11.22 10:00</span></div>
              <p class="discussion-item-body">[0147B0] 영문 포함 상장 코드</p>
            </li>
            <li data-discussion-entry class="guest_general"><div class="discussion-item-head">
              <span class="name">이전 유령방 사용자</span><span class="date">2026.11.22 11:00</span></div>
              <p class="discussion-item-body">[US:ZZZFAKE] 예전 미등록 방 글</p>
            </li>
          </ol></div>
        </main>` });
    });
    async function open(query = '') {
      await page.goto('https://fixture.invalid/guestbook' + query);
      await page.addStyleTag({ path: path.join(__dirname, '../css/stock-discussion.css') });
      await page.evaluate(() => {
        window.NineUI = { escapeHtml: value => String(value).replaceAll('<', '&lt;') };
        window.NineHttp = { json: url => Promise.resolve({ data: /discussion-identity/.test(url) ? { name: '이전 사용자', password: 'x'.repeat(8) } : { content: null } }) };
        window.NineAccess = { ready: Promise.resolve(), isAdmin: () => false, policy: () => ({ authenticated: !window.loggedOut }) };
      });
      await page.addScriptTag({ path: path.join(__dirname, '../js/stock-search-panel.js') });
      await page.addScriptTag({ path: path.join(__dirname, '../js/discussion-crypto.js') });
      await page.addScriptTag({ path: path.join(__dirname, '../js/stock-discussion.js') });
      await page.locator('.discussion-key-dialog').getByRole('button', { name: '닫기' }).click(); // 암호화 흐름은 test_discussion_e2ee.cjs
    }
    await page.setViewportSize({ width: 360, height: 740 });
    await open();
    const terminal = page.locator('.discussion-terminal');
    const log = terminal.locator('ol');
    assert.deepEqual(pageErrors, []);
    assert.equal(await terminal.locator('.discussion-terminal-status').count(), 0);
    assert.equal(await log.locator('li').count(), 6); // 일반방은 전체 글
    assert.match(await log.innerText(), /\[삼성전자\]/);
    assert.match(await log.innerText(), /블로그 주인 공개 글/);
    assert.doesNotMatch(await log.innerText(), /주인 비밀 본문/);
    assert.match(await log.innerText(), /일반방 글/);
    assert.match(await terminal.locator('.discussion-terminal-banner strong').innerText(), /▸\s+일반방$/);
    assert.deepEqual(await terminal.locator('.discussion-top-actions button').allInnerTexts(), ['[ 새로고침 ]', '[ 새 창 ]']);
    assert.match(await log.innerText(), /첫줄/);
    assert.equal(await page.locator('[data-discussion-clear]').count(), 0);
    // 이름·비밀번호 칸은 숨기고 로그인 계정 값으로 채운다. 삭제 버튼은 본인 글에만 있다.
    await page.locator('.discussion-composer').waitFor();
    assert.equal(await page.locator('.discussion-guest-fields').isVisible(), false);
    assert.equal(await page.locator('.discussion-guest-fields input[name=name]').inputValue(), '이전 사용자');
    assert.equal(await log.getByRole('button', { name: '삭제' }).count(), 1);
    assert.match(await log.locator('li', { has: page.getByRole('button', { name: '삭제' }) }).innerText(), /이전 글/);
    // 칸 수가 같은 '|' 줄이 이어질 때만 표로 그리고, 앞뒤 글과 한 줄짜리는 글자로 둔다.
    const table = log.locator('table');
    assert.equal(await table.count(), 1);
    assert.deepEqual(await table.locator('tr').evaluateAll(rows => rows.map(row => [...row.cells].map(cell => cell.textContent))),
      [['종목', '매수가', '수익률'], ['삼성전자', '183,800', '+1.66%'], ['<b>하이닉스', '1,174,000', '-0.25%']]);
    assert.deepEqual(await table.locator('tr').nth(1).locator('td').evaluateAll(cells => cells.map(cell => getComputedStyle(cell).textAlign)), ['left', 'right', 'right']);
    assert.match(await log.locator('li', { has: page.locator('table') }).innerText(), /이전 글[\s\S]*한 줄만 \| 쓴 글/);
    const paste = text => page.locator('#discussionMessage').evaluate((el, value) => {
      const data = new DataTransfer(); data.setData('text/plain', value); el.focus();
      return el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
    }, text);
    const box = page.locator('#discussionMessage');
    await box.fill('메모');
    assert.equal(await paste('종목\t가격\r\n"두\n줄"\t1,000\r\n'), false);
    assert.equal(await box.inputValue(), '메모\n종목 | 가격\n두 줄 | 1,000\n');
    await box.fill('');
    await paste('\t가격\n삼성|전자\t');
    assert.equal(await box.inputValue(), '|  | 가격 |\n| 삼성｜전자 |  |\n');
    await box.fill('');
    assert.equal(await paste('그냥 글\n두 줄'), true);
    page.once('dialog', dialog => { assert.match(dialog.message(), /1,000자를 넘습니다/); dialog.accept(); });
    await paste(('가'.repeat(300) + '\t1\n').repeat(4));
    assert.equal(await box.inputValue(), '');
    await page.evaluate(() => { window.loggedOut = true; window.dispatchEvent(new CustomEvent('nineaccess:change')); });
    assert.equal(await page.locator('.discussion-composer').isVisible(), false);
    assert.match(await page.locator('.discussion-login-notice').innerText(), /로그인하면 글을 쓸 수 있습니다/);
    assert.equal(await page.locator('.discussion-guest-fields input[type=password]').inputValue(), '');
    assert.equal(await log.getByRole('button', { name: '삭제' }).count(), 0);
    await page.evaluate(() => { window.loggedOut = false; window.dispatchEvent(new CustomEvent('nineaccess:change')); });
    await page.locator('.discussion-composer').waitFor();
    await page.getByRole('textbox', { name: '메시지' }).fill('일반방 테스트');
    await page.getByRole('button', { name: '보내기' }).click();
    assert.match(await page.locator('.discussion-key-status').innerText(), /암호를 먼저 입력하세요/);
    await page.locator('.discussion-key-dialog').getByRole('button', { name: '닫기' }).click();
    assert.equal(await page.getByRole('textbox', { name: '메시지' }).inputValue(), '일반방 테스트');
    assert.equal(requests.length, 1);
    await page.getByRole('button', { name: '삼성전자' }).click();
    assert.doesNotMatch(await log.innerText(), /일반방 글/);
    assert.match(await terminal.locator('.discussion-terminal-banner strong').innerText(), /▸\s+종목 채팅$/);
    assert.match(await log.innerText(), /2026\.11\.09 10:20.*닉네임/s);
    assert.equal(await log.locator('.discussion-terminal-body').textContent(), '첫줄\n<img src=x onerror=alert(1)>');
    assert.equal(await log.locator('img').count(), 0);
    assert.doesNotMatch(await log.innerText(), /답글 본문|비밀 본문/);
    assert.equal(await terminal.locator('.discussion-terminal-bar strong').evaluate(el => getComputedStyle(el).color), 'rgb(255, 255, 255)');
    for (const selector of ['.discussion-stockbar', '.discussion-native-guestbook']) {
      assert.equal(await terminal.locator(selector).count(), 1);
    }
    assert.equal(await terminal.locator('.discussion-terminal-poem h2').count(), 0);
    assert.doesNotMatch(await terminal.locator('.discussion-terminal-welcome').innerText(), /회원ID|천리안 가입/);
    assert.equal(await terminal.locator('.discussion-terminal-etiquette').textContent(), '대화실 이용 시 건전한 언어를 사용합시다.');
    assert.equal(await terminal.locator('.discussion-terminal-welcome').evaluate(el => getComputedStyle(el).backgroundColor), 'rgb(0, 0, 128)');
    assert.equal(await terminal.locator('.discussion-terminal-rose').getAttribute('aria-hidden'), 'true');
    assert.equal(await terminal.locator('.discussion-terminal-modem').textContent(), '56K로 가느라 좀 느립니다.');
    assert.equal(await terminal.locator('.discussion-write-note').count(), 0);
    assert.equal(await terminal.locator('.discussion-composer-prompt').textContent(), '> 메시지 입력');
    const message = terminal.locator('.discussion-composer').getByRole('textbox', { name: '메시지' });
    await terminal.locator('.discussion-composer-prompt').click();
    assert.equal(await message.evaluate(el => document.activeElement === el && getComputedStyle(el).outlineStyle === 'none'), true);
    assert.equal(await page.getByRole('button', { name: '보내기' }).inputValue(), '↵');
    assert.ok((await log.boundingBox()).height >= 192);
    assert.equal(await terminal.evaluate(el => getComputedStyle(el).backgroundColor), 'rgb(0, 0, 128)');
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    assert.match(page.url(), /stock=005930/);
    assert.equal(await page.getByRole('button', { name: '삼성전자' }).getAttribute('aria-pressed'), 'true');
    assert.equal(await page.getByRole('button', { name: '기본 방명록' }).count(), 0);
    assert.equal(await page.getByRole('button', { name: '답글' }).isVisible(), false);
    await message.fill('테스트');
    await message.press('Enter');
    assert.equal(await message.inputValue(), '테스트\n');
    await message.dispatchEvent('keydown', { key: 'Enter', ctrlKey: true, isComposing: true });
    assert.equal(await message.inputValue(), '테스트\n');
    await message.press('Control+Enter');
    await page.locator('.discussion-key-dialog').getByRole('button', { name: '닫기' }).click();
    assert.equal(await message.inputValue(), '테스트\n');
    assert.equal(requests.length, 1);
    page.once('dialog', dialog => dialog.dismiss());
    await page.getByRole('button', { name: '새로고침' }).click();
    assert.equal(requests.length, 1);
    await page.getByRole('textbox', { name: '메시지' }).fill('');
    await Promise.all([page.waitForEvent('load'), page.getByRole('button', { name: '새로고침' }).click()]);
    assert.equal(requests.length, 2);
    await page.setViewportSize({ width: 1440, height: 900 });
    await open('?stock=000660');
    assert.match(await terminal.innerText(), /표시할 공개 의견이 없습니다/);
    const stockInput = page.locator('#discussionStockInput');
    const room = page.locator('[data-discussion-current]');
    await stockInput.fill('ㅅㅌㄹㅇ');
    await page.getByRole('option').filter({ hasText: /셀트리온068270/ }).waitFor();
    await stockInput.fill('셀트리온');
    assert.match(await page.getByRole('option').first().textContent(), /셀트리온068270/);
    await page.getByRole('option').first().click();
    assert.match(await room.innerText(), /셀트리온 · 068270/);
    assert.match(page.url(), /stock=068270/);
    for (const invalid of ['999999', 'ZZZFAKE', '대화방테스트', 'INDEX:KOSPI', 'CRYPTO:BTC']) {
      await stockInput.fill(invalid);
      await stockInput.press('Enter');
      await page.waitForFunction(() => document.querySelector('#discussionStockInput').validity.customError);
      assert.equal(await page.getByRole('option').count(), 0);
      assert.match(page.url(), /stock=068270/);
    }
    await stockInput.fill('aapl');
    await stockInput.press('Enter');
    await page.waitForURL(/stock=US%3AAAPL/);
    assert.match(await room.innerText(), /애플 · US:AAPL/);
    await open('?stock=068270');
    await room.filter({ hasText: /셀트리온 · 068270/ }).waitFor();
    await open('?stock=0147b0');
    await room.filter({ hasText: /래블업 · 0147B0/ }).waitFor();
    assert.match(await log.innerText(), /영문 포함 상장 코드/);
    for (const invalid of ['999999', 'US%3AZZZFAKE']) {
      await open('?stock=' + invalid);
      await page.waitForURL(url => !url.searchParams.has('stock'));
      assert.equal(await room.innerText(), '일반방');
    }
    await open('?view=native');
    assert.equal(await terminal.count(), 1);
    await page.goto('https://fixture.invalid/guestbook');
    assert.equal(await terminal.count(), 0);
    assert.equal(await page.getByRole('button', { name: '답글' }).isVisible(), true);
  } finally {
    await browser.close();
  }
}
verify().then(() => console.log('Classic discussion checks passed')).catch(error => {
  console.error(error);
  process.exitCode = 1;
});

