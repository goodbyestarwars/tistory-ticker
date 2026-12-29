// 대화방 종단간 암호화: 작성 → 암호문 저장 → 새로고침 → 복호화 표시. 가짜 방명록 서버가 받은 요청에 평문이 없는지 본다.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const path = require('node:path');
const file = name => path.join(__dirname, '..', name);
const escape = text => text.replace(/&/g, '&amp;').replace(/</g, '&lt;');

async function verify() {
  const browser = await chromium.launch({ channel: 'msedge' });
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    const errors = [], posts = [], sentUrls = [];
    page.on('pageerror', error => errors.push(error.message));
    let failNext = false;
    const stored = [{ id: 1, text: '예전 평문 글' }];
    const html = () => `<!doctype html><html><body id="tt-body-guestbook"><main data-market-discussion class="market-discussion">
      <div class="discussion-stockbar"><input id="discussionStockInput"><button data-discussion-stock="all">전체</button><button data-discussion-stock="005930">삼성전자</button></div>
      <div class="discussion-current"><strong data-discussion-current></strong></div>
      <div class="discussion-native-guestbook"><form method="post" action="/guestbook" onsubmit="return false"><div class="discussion-write">
        <div class="discussion-guest-fields"><input name="name"><input type="password" name="password"><input name="homepage" value="http://"></div>
        <textarea name="comment"></textarea><div class="discussion-write-actions"><input type="submit" value="등록" onclick="window.nativeCalled = true; return false;"></div></div></form></div>
      <div class="discussion-list-heading"><span data-discussion-count></span></div>
      <div class="discussion-list"><ol>${[...stored].reverse().map(row => `<li id="comment${row.id}" data-discussion-entry class="guest_general"><div class="discussion-item-head"><span class="name">나</span><span class="date">2026.12.30 10:0${row.id}</span></div><p class="discussion-item-body">${escape(row.text)}</p></li>`).join('')}</ol></div>
      </main></body></html>`;
    await page.route('**/*', route => {
      const request = route.request(), url = new URL(request.url());
      sentUrls.push(request.url());
      if (url.pathname.endsWith('/js/discussion-crypto.js')) return route.fulfill({ contentType: 'text/javascript; charset=utf-8', path: file('js/discussion-crypto.js') });
      if (url.hostname !== 'fixture.invalid') return route.abort();
      if (request.method() === 'POST') {
        posts.push(request.postData());
        if (failNext) { failNext = false; return route.fulfill({ status: 400, contentType: 'application/json', body: '{"message":"차단된 요청"}' }); }
        stored.push({ id: stored.length + 1, text: new URLSearchParams(request.postData()).get('comment') });
        return route.fulfill({ contentType: 'application/json', body: '{}' });
      }
      return route.fulfill({ contentType: 'text/html; charset=utf-8', body: html() });
    });
    const dialog = page.locator('.discussion-key-dialog'), log = page.locator('.discussion-terminal-log'), box = page.locator('#discussionMessage');
    const bar = page.locator('.discussion-key');
    async function open() {
      await page.goto('https://fixture.invalid/guestbook');
      await page.addStyleTag({ path: file('css/fonts.css') });
      await page.addStyleTag({ path: file('css/stock-discussion.css') });
      await page.evaluate(() => {
        window.KRX_MAP = { 삼성전자: '005930' };
        window.md5 = value => 'md5:' + value;
        window.jsSHA = function () { let text = ''; this.update = value => { text = value; }; this.getHash = () => 'sha:' + text.length; };
        window.NineUI = { escapeHtml: value => String(value) };
        window.NineHttp = { json: url => Promise.resolve({ data: /identity/.test(url) ? { name: '나', password: 'pass1234' } : { content: null } }) };
        window.NineAccess = { ready: Promise.resolve(), isAdmin: () => false, policy: () => ({ authenticated: true }) };
      });
      await page.addScriptTag({ path: file('js/stock-discussion.js') }); // 암호화 모듈은 스스로 불러온다
      await dialog.waitFor();
    }
    async function enter(passphrase) {
      await dialog.locator('input').fill(passphrase);
      await dialog.getByRole('button', { name: '확인' }).click();
    }
    async function send(text) {
      const before = stored.length;
      await box.fill(text);
      await box.press('Control+Enter');
      await page.waitForFunction(() => document.querySelector('#discussionMessage').value === '');
      assert.equal(stored.length, before + 1);
      return stored[before].text;
    }

    await open();
    if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT + '-dialog.png' });
    await dialog.getByRole('button', { name: '닫기' }).click();
    assert.match(await log.innerText(), /예전 평문 글/); // 하위호환
    await box.fill('비밀 메모');
    await box.press('Control+Enter');
    assert.match(await dialog.innerText(), /암호를 먼저 입력하세요/);
    assert.equal(posts.length, 0); // 키 없이는 아무것도 보내지 않는다
    await enter('긴 암호 문장 하나');
    await dialog.waitFor({ state: 'detached' });
    assert.equal(await box.inputValue(), '비밀 메모');

    const first = await send('비밀 메모 <b>&\n둘째 줄');
    assert.match(first, /^enc:v1:[A-Za-z0-9_-]+$/);
    assert.match(await log.innerText(), /비밀 메모 <b>&\n둘째 줄/); // 새로고침 없이 바로 풀려 보인다
    const second = await send('비밀 메모 <b>&\n둘째 줄');
    assert.notEqual(first, second); // 글마다 다른 IV
    await page.getByRole('button', { name: '삼성전자' }).click();
    assert.match(await send('비밀 종목 글'), /^\[005930\] enc:v1:[A-Za-z0-9_-]+$/);
    assert.match(await log.innerText(), /비밀 종목 글/);
    assert.doesNotMatch(await log.innerText(), /예전 평문 글/);
    assert.equal(await page.evaluate(() => window.nativeCalled), undefined);

    // 실패하면 글을 지우지 않는다.
    failNext = true;
    await box.fill('비밀 실패 글');
    let message = page.waitForEvent('dialog').then(async d => { const text = d.message(); await d.accept(); return text; });
    await box.press('Control+Enter');
    assert.equal(await message, '차단된 요청');
    assert.equal(await box.inputValue(), '비밀 실패 글');
    // 암호화하면 1,000자를 넘는 글은 보내지 않는다.
    const count = posts.length;
    await box.fill('가'.repeat(300));
    message = page.waitForEvent('dialog').then(async d => { const text = d.message(); await d.accept(); return text; });
    await box.press('Control+Enter');
    assert.match(await message, /한도 1,000자/);
    assert.equal(posts.length, count);
    // 안내한 230자는 가장 긴 방 태그를 붙여도 한도 안이다.
    assert.ok(await page.evaluate(() => '[US:ABCDEFGHIJKL] '.length + window.NineDiscussionCrypto.encryptedLength('가'.repeat(230))) <= 1000);
    assert.equal(await page.evaluate(async () => {
      const lib = window.NineDiscussionCrypto, key = await lib.deriveKey('x');
      return (await Promise.all([1, 2, 3, 50].map(async n => (await lib.encrypt(key, 'a'.repeat(n))).length === lib.encryptedLength('a'.repeat(n))))).every(Boolean);
    }), true);
    if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT + '-open.png' });

    // 다시 방문: 키는 남지 않고, 틀린 암호는 다시 묻고, 맞는 암호로 풀린다.
    await open();
    assert.equal(await page.evaluate(() => JSON.stringify([{ ...localStorage }, { ...sessionStorage }]).includes('암호')), false);
    assert.doesNotMatch(await log.innerText(), /비밀|enc:v1/);
    assert.match(await log.innerText(), /🔒/);
    await enter('틀린 암호');
    await dialog.getByText('암호가 맞지 않습니다').waitFor();
    await dialog.getByRole('button', { name: '닫기' }).click();
    assert.equal((await log.innerText()).match(/🔒 \(복호화 실패\)/g).length, 3);
    assert.match(await bar.innerText(), /풀리지 않는 글 3개/);
    await bar.getByRole('button', { name: '암호 다시 입력' }).click();
    await enter('긴 암호 문장 하나'.normalize('NFD')); // 기기마다 다른 한글 조합도 같은 암호
    await dialog.waitFor({ state: 'detached' });
    assert.match(await log.innerText(), /비밀 종목 글/);
    assert.doesNotMatch(await log.innerText(), /🔒/);
    assert.equal(await log.locator('b').count(), 0);

    // 받은 요청 어디에도 평문이나 암호가 없다.
    const sent = decodeURIComponent(posts.concat(sentUrls).join('\n').replace(/\+/g, ' '));
    assert.doesNotMatch(sent, /비밀|둘째|암호 문장/);
    // 밑줄 없음, 모바일 가로 넘침 없음.
    await bar.getByRole('button').click();
    assert.equal(await page.evaluate(() => [...document.querySelectorAll('.discussion-key *, .discussion-key-dialog *')].some(el => getComputedStyle(el).textDecorationLine.includes('underline'))), false);
    await page.setViewportSize({ width: 375, height: 740 });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    if (process.env.SHOT) { await page.evaluate(() => document.documentElement.classList.add('dark')); await page.screenshot({ path: process.env.SHOT + '-mobile-dark.png' }); }
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
}
verify().then(() => console.log('Discussion E2EE checks passed')).catch(error => { console.error(error); process.exitCode = 1; });
