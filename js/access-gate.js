/**
 * 9Pay 화면 접근 게이트 (2026-11-11).
 *
 * 인증 상태·화면 허용 여부의 단일 출처는 Oracle `/access-policy`(서버가 /auth/google/me 와 같은
 * 세션 쿠키로 판정)다. 이 파일은 그 결과를 한 번만 조회해 공유하고(NineAccess.ready), 메뉴·직접 URL·
 * 전역 도구(검색/관심종목/메모)가 같은 판정을 쓰게 한다. 브라우저 값(티스토리 ROLE 등)은 판정에 쓰지 않는다.
 *
 * - 조회 실패/장애: 비로그인(공개 3개 화면만)으로 취급한다 - 보호 화면을 임시로 열지 않는다.
 * - 데이터 보호는 서버(REST 401/403, WebSocket 거절)가 한다. 이 파일은 화면 껍데기 정책이다.
 * - 롤백: 이 파일 로드를 끊으면 기존 화면이 그대로 나온다. 단 서버 API 제한은 유지된다(공개로 되돌리지 않는다).
 */
(function (global) {
  'use strict';
  if (global.NineAccess) return;

  var API = 'https://goodbyestar.cloud';
  var POLICY_URL = API + '/access-policy';
  var FALLBACK = '/guestbook';
  var FROM_KEY = 'nine_access_from';
  var LOGIN_PROOF_KEY = 'nine_google_proof';
  var LOGIN_ERROR_KEY = 'nine_google_error';
  var doc = global.document;
  var PUBLIC = ['guestbook', 'calendar', 'briefing', 'news', 'stories', 'indicators-crypto'];
  var GUEST_KEY = 'nine_guest'; // 비회원 입장 표시(탭 단위 sessionStorage). 인증 상태가 아니다.
  var GUEST_HOME_URL = ((typeof NineAsset !== 'undefined' && NineAsset.base) || 'https://goodbyestarwars.github.io/tistory-ticker/') + 'js/guest-home.js?v=20270101-trial';

  /* ───── 경로 → 화면 키. 알 수 없는 경로(일반 글·기타 페이지)는 '' = 정책 대상 아님 ───── */
  function norm(path) {
    var p;
    try { p = decodeURIComponent(path || '/'); } catch (e) { p = path || '/'; }
    if (p.length > 1 && p.charAt(p.length - 1) === '/') p = p.slice(0, -1);
    return p || '/';
  }
  function screenOf(path, search) {
    var p = norm(path);
    var q = new URLSearchParams(search || '');
    // 메뉴 대분류 주소(/page/market?view=…)는 공통 대응표로 기존 화면 주소로 바꿔 판정한다. 대응표가 없으면(옛 skin-shell 캐시) 회원 화면으로 닫아 둔다.
    if (global.NineRoute) {
      if (global.NineRoute.query) q = global.NineRoute.query(p, search);
      p = global.NineRoute.resolve(p, search);
    }
    if (/^\/pages?\/(?:market|stock|tools)$/.test(p)) return 'market-temp';
    if (/^\/pages?\/admin$/.test(p)) return '@admin';
    if (p === '/') return 'home';
    if (/^\/guestbook(?:\/|$)/.test(p)) return 'guestbook';
    if (/^\/pages?\/stock-calendar$/.test(p)) return 'calendar';
    if (/^\/category\/마켓 ?브리핑(?:\/|$)/.test(p)) return 'briefing';
    if (/^\/pages?\/(?:kospi-futures|overnight-market)$/.test(p)) {
      return (q.get('tab') || '').toLowerCase() === 'crypto' ? 'indicators-crypto' : 'indicators';
    }
    if (/^\/pages?\/main-news$/.test(p)) return 'news';
    if (/^\/pages?\/market-temp$/.test(p)) return q.get('view') === 'stocks' ? 'stocks' : q.get('view') === 'map' ? 'market-map' : 'market-temp';
    if (/^\/pages?\/stock-search$/.test(p)) return q.get('tool') === 'independent-chart' ? 'chart' : 'stock-search';
    if (/^\/pages?\/pattern-scan(?:\/|$)/.test(p)) return 'scanner';
    if (/^\/pages?\/strategy-search(?:\/|$)/.test(p)) return 'strategy';
    if (/^\/pages?\/foreign-flow(?:\/|$)/.test(p)) return 'analysis';
    if (/^\/pages?\/watchlist$/.test(p)) return 'my';
    if (/^\/pages?\/story$/.test(p)) return 'stories'; // 이야기 대분류(js/story-page.js)
    if (/^\/pages?\/auto-trader$/.test(p)) return (q.get('view') === 'system-health' || q.get('view') === 'system-map' || q.get('view') === 'lab-data' || q.get('view') === 'site-colors') ? '@admin' : 'autotrader'; // 시스템 상태·시험 데이터: 서버 확인 관리자만
    return '';
  }
  function screenOfHref(href) {
    href = String(href || '');
    if (href === '#averaging-calculator' || href === '#nasdaq-fx-calculator' || href === '#access-settings') {
      return href === '#access-settings' ? '@admin' : 'tools';
    }
    if (href === '#story-series') return 'stories'; // 이야기 시리즈(푸터 카드 영역): 공개
    if (/^\/\?(?:.*&)?view=market(?:&|$)/.test(href)) return 'home'; // 시장 대시보드(기존 관리자 홈): 관리자 메뉴에만 보인다
    // 같은 사이트의 상대 경로는 직접 분해한다(origin이 'null'인 문서·파싱 실패에도 같은 판정).
    if (href.charAt(0) === '/') {
      var hashAt = href.indexOf('#');
      if (hashAt >= 0) href = href.slice(0, hashAt);
      var qAt = href.indexOf('?');
      return screenOf(qAt >= 0 ? href.slice(0, qAt) : href, qAt >= 0 ? href.slice(qAt) : '');
    }
    try {
      var u = new URL(href);
      if (!/(^|\.)ghlee\.tistory\.com$/.test(u.hostname)) return '';
      return screenOf(u.pathname, u.search);
    } catch (e) { return ''; }
  }

  /* ───── 상태 ───── */
  var current = null; // 서버 응답(data). 조회 전/실패는 null
  var failed = false;
  function allowsScreen(key) {
    if (!key) return true;
    if (key === '@admin') return !!(current && current.isAdmin);
    if (current && current.screens && current.screens[key]) return !!current.screens[key].allowed;
    return PUBLIC.indexOf(key) >= 0; // 조회 전·실패: 공개 4개만
  }
  function applyLabels(data) { if (global.NineLabels) global.NineLabels.set(data && data.labels); } // 관리자가 고친 메뉴 이름(js/skin-shell.js)
  function isAdmin() { return !!(current && current.isAdmin); }
  /* 비회원 5분 맛보기(2027-01-01): 서버가 준 상태 {screen,state:'available'|'active'|'used',remainingSec,minutes}만 따른다. */
  function trial() { return (current && !current.authenticated && current.trial) || null; }
  function trialReady(key) { var t = trial(); return !!(t && t.screen === key && t.state === 'available'); }

  /* 메뉴 첫 그림용 임시 판정: 직전 방문에서 서버가 확인한 허용 화면을 기억해 둔다(깜빡임·탭 늦게 붙는 현상 방지).
     화면 접근 판정(allowsScreen·run·리다이렉트)에는 쓰지 않는다 - 서버 응답이 오면 곧바로 확정값으로 다시 그린다. */
  var CACHE_KEY = 'nine_policy_cache';
  var cached = null;
  try { cached = JSON.parse(global.localStorage.getItem(CACHE_KEY) || 'null'); } catch (e) { cached = null; }
  function cacheWrite(data) {
    try {
      var map = {};
      Object.keys(data.screens).forEach(function (k) { map[k] = !!data.screens[k].allowed; });
      global.localStorage.setItem(CACHE_KEY, JSON.stringify({ a: map }));
    } catch (e) { /* 저장소 차단 */ }
  }
  function menuAllowsScreen(key) {
    if (!key) return true;
    if (key === 'home') return true; // 관리자는 전체 대시보드, 그 외는 비회원 전용 홈(guest-home.js)
    if (current) return allowsScreen(key) || trialReady(key); // 맛보기를 시작할 수 있는 화면은 메뉴에 보인다
    if (key === '@admin') return false;
    if (cached && cached.a && Object.prototype.hasOwnProperty.call(cached.a, key)) return !!cached.a[key];
    return PUBLIC.indexOf(key) >= 0;
  }

  var readyResolve;
  var ready = new Promise(function (resolve) { readyResolve = resolve; });

  var SCREEN_KEYS = ['guestbook', 'calendar', 'briefing', 'news', 'stories', 'analysis', 'stock-search', 'chart', 'watchlist', 'market-map', 'indicators', 'indicators-crypto', 'home', 'stocks', 'scanner', 'strategy', 'tools', 'my', 'market-temp', 'autotrader'];
  function legacyPolicy() {
    return global.fetch(API + '/auth/google/me', { credentials: 'include', cache: 'no-store' })
      .then(function (r) { if (!r.ok) throw new Error('me ' + r.status); return r.json(); })
      .then(function (b) {
        var me = (b && b.data) || {};
        var screens = {};
        SCREEN_KEYS.forEach(function (k) {
          var open = PUBLIC.indexOf(k) >= 0 || (k === 'indicators' && !!me.authenticated) || !!me.isAdmin;
          screens[k] = { label: k, public: PUBLIC.indexOf(k) >= 0, enabled: true, allowed: open };
        });
        return { data: { authenticated: !!me.authenticated, isAdmin: !!me.isAdmin, naverConfigured: !!me.naverConfigured, screens: screens, revision: 0, legacy: true } };
      });
  }

  function fetchPolicy() {
    var controller = typeof global.AbortController === 'function' ? new global.AbortController() : null;
    var timer = setTimeout(function () { if (controller) controller.abort(); }, 6000);
    return global.fetch(POLICY_URL, { credentials: 'include', cache: 'no-store', signal: controller ? controller.signal : undefined })
      .then(function (r) {
        // 서버에 /access-policy가 아직 배포되지 않은 동안(404)만 기존 로그인 상태(/auth/google/me)로 판정한다.
        // 이때는 서버 제한도 아직 없으므로 화면 껍데기만 로그인 상태를 따른다. 그 외 오류는 fail-closed.
        if (r.status === 404) return legacyPolicy();
        if (!r.ok) throw new Error('policy ' + r.status);
        return r.json();
      })
      .then(function (body) {
        var data = body && body.data;
        if (!data || !data.screens) throw new Error('policy shape');
        return data;
      })
      .finally(function () { clearTimeout(timer); });
  }

  function remember(target) {
    try { global.sessionStorage.setItem(FROM_KEY, target); } catch (e) { /* 저장소 차단 */ }
  }
  function clearRemembered() {
    try { global.sessionStorage.removeItem(FROM_KEY); } catch (e) { /* 저장소 차단 */ }
  }
  function rememberedDestination() {
    try {
      var target = global.sessionStorage.getItem(FROM_KEY);
      if (!target) return null;
      var url = new URL(target, global.location.origin);
      var screen = screenOf(url.pathname, url.search);
      if (url.origin !== global.location.origin || !screen || screen === 'guestbook' || screen === 'home') return null;
      return url;
    } catch (e) { return null; }
  }
  function loginEntryPage() {
    return startScreen === 'guestbook' || startScreen === 'home';
  }
  function googleLoginUrl() {
    var returnTo = (loginEntryPage() && rememberedDestination())
      || new URL(global.location.pathname + global.location.search + (global.location.hash || ''), global.location.origin);
    return API + '/auth/google/start?return_to=' + encodeURIComponent(returnTo.href);
  }
  function prepareGoogleLogin() {
    var url = googleLoginUrl();
    return Promise.resolve().then(function () {
      var bytes = global.crypto.getRandomValues(new Uint8Array(32));
      var verifier = global.btoa(String.fromCharCode.apply(null, bytes))
        .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
      global.sessionStorage.setItem(LOGIN_PROOF_KEY, verifier);
      return global.crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
    }).then(function (digest) {
      var challenge = Array.from(new Uint8Array(digest), function (b) { return b.toString(16).padStart(2, '0'); }).join('');
      return url + '&site_challenge=' + challenge;
    }).catch(function () { return url; });
  }

  var loginError = '';
  function restoreLoginSession() {
    if (startScreen === 'guestbook') {
      try {
        loginError = global.sessionStorage.getItem(LOGIN_ERROR_KEY) || '';
        global.sessionStorage.removeItem(LOGIN_ERROR_KEY);
      } catch (e) { /* 저장소 차단 */ }
    }
    var url = new URL(global.location.pathname + global.location.search + (global.location.hash || ''), global.location.origin);
    var fragment = url.hash.slice(1);
    var match = /(?:^|&)__nine_login=([A-Za-z0-9_-]{43})$/.exec(fragment);
    if (url.searchParams.has('google_auth_error')) {
      loginError = 'Google 로그인 세션을 확인하지 못했습니다. 같은 Safari 탭에서 다시 로그인해 주세요.';
      url.searchParams.delete('google_auth_error');
    } else if (!match) return Promise.resolve(false);
    if (match) url.hash = fragment.slice(0, match.index);
    try { global.history.replaceState(global.history.state, '', url.pathname + url.search + url.hash); } catch (e) { /* 로그인 확인은 계속 */ }
    var verifier;
    try {
      verifier = global.sessionStorage.getItem(LOGIN_PROOF_KEY);
      global.sessionStorage.removeItem(LOGIN_PROOF_KEY);
    } catch (e) { /* 원래 세션으로 로그인 확인 가능 */ }
    if (!match) return Promise.resolve(false);
    if (!verifier) return Promise.resolve(true);
    var controller = typeof global.AbortController === 'function' ? new global.AbortController() : null;
    var timer = setTimeout(function () { if (controller) controller.abort(); }, 6000);
    return global.fetch(API + '/auth/google/site-session', {
      method: 'POST', credentials: 'include', cache: 'no-store',
      headers: { 'Content-Type': 'application/json' },
      signal: controller ? controller.signal : undefined,
      body: JSON.stringify({ ticket: match[1], verifier: verifier })
    }).catch(function () { /* 기존 쿠키·권한 판정은 아래에서 독립적으로 검사한다. */ })
      .then(function () { clearTimeout(timer); return true; });
  }

  function googleLogout(returnTo) {
    function finish() {
      global.location.href = API + '/auth/google/logout?return_to=' + encodeURIComponent(returnTo);
    }
    // Logout must also clear the cookie partition belonging to the Tistory page.
    return global.fetch(API + '/auth/google/site-logout', { method: 'POST', credentials: 'include', cache: 'no-store' })
      .then(function (response) {
        if (!response.ok && response.status !== 404 && response.status !== 405) throw new Error('site logout failed');
      }).then(finish);
  }

  function redirectFallback() {
    var here = norm(global.location.pathname);
    if (/^\/guestbook(?:\/|$)/.test(here)) { global.location.replace('/'); return; } // 반복 이동 방지
    if (!current || !current.authenticated) {
      remember(global.location.pathname + global.location.search + (global.location.hash || ''));
      if (loginError) {
        try { global.sessionStorage.setItem(LOGIN_ERROR_KEY, loginError); } catch (e) { /* 저장소 차단 */ }
      }
    }
    global.location.replace(FALLBACK);
  }

  var TRIAL_CSS = '.nine-trial{position:fixed;z-index:2147000000;left:50%;bottom:calc(20px + env(safe-area-inset-bottom));transform:translateX(-50%);display:flex;align-items:center;gap:12px;box-sizing:border-box;max-width:calc(100vw - 24px);padding:8px 8px 8px 16px;border:1px solid #55585e;border-radius:999px;background:#1f2124;color:#fff;font:600 14px/1.4 var(--font-ui,"Pretendard Variable",system-ui,sans-serif);white-space:nowrap}'
    + '.nine-trial b{color:inherit;font-variant-numeric:tabular-nums}'
    + '.nine-trial button,.nine-trial-end button,.nine-trial-end a{box-sizing:border-box;min-height:44px;padding:0 18px;border:1px solid #fff;border-radius:999px;background:#fff;color:#1f2124;font:inherit;font-weight:700;cursor:pointer;text-decoration:none;display:inline-flex;align-items:center;justify-content:center}'
    + '@media (max-width:720px){.nine-trial{bottom:calc(76px + env(safe-area-inset-bottom))}}'
    + '.nine-trial-end{position:fixed;inset:0;z-index:2147000000;display:flex;align-items:center;justify-content:center;padding:20px;background:#1f2124;color:#fff;font:400 15px/1.7 var(--font-ui,"Pretendard Variable",system-ui,sans-serif);visibility:visible}'
    + '.nine-trial-end section{max-width:440px;word-break:keep-all}.nine-trial-end h2{margin:0 0 10px;font-size:22px;font-weight:700;color:#fff}.nine-trial-end p{margin:0 0 22px;color:#d9dadd}'
    + '.nine-trial-end div{display:flex;flex-wrap:wrap;gap:10px}.nine-trial-end a{background:transparent;color:#fff}';
  function trialStyle() {
    if (doc.getElementById('nine-trial-style')) return;
    var s = doc.createElement('style'); s.id = 'nine-trial-style'; s.textContent = TRIAL_CSS;
    (doc.head || doc.documentElement).appendChild(s);
  }
  function loginNow() { prepareGoogleLogin().then(function (url) { global.location.assign(url); }); }
  function clock(sec) { return Math.floor(sec / 60) + ':' + ('0' + sec % 60).slice(-2); }
  /* 남은 시간 표시. 0이 되면 새로 열어 서버 판정을 다시 받는다(자료 갱신 타이머도 함께 멈춘다). */
  function showTrialBar(t) {
    if (!doc.body) { doc.addEventListener('DOMContentLoaded', function () { showTrialBar(t); }, { once: true }); return; }
    trialStyle();
    var end = Date.now() + t.remainingSec * 1000;
    var el = doc.createElement('div');
    el.className = 'nine-trial';
    el.setAttribute('role', 'status');
    el.setAttribute('aria-live', 'off');
    el.innerHTML = '<span>맛보기 <b></b> 남음</span><button type="button">로그인</button>';
    el.querySelector('button').addEventListener('click', loginNow);
    var left = el.querySelector('b');
    var timer = 0;
    function tick() {
      var sec = Math.ceil((end - Date.now()) / 1000);
      if (sec <= 0) { clearInterval(timer); left.textContent = '0:00'; setTimeout(function () { global.location.reload(); }, 1000); return; }
      left.textContent = clock(sec);
    }
    doc.body.appendChild(el);
    timer = setInterval(tick, 1000);
    tick();
  }
  /* 오늘 몫을 다 쓴 뒤 같은 화면을 열면 본문은 숨긴 채(access-pending) 안내만 보인다. */
  function showTrialEnd(t) {
    trialStyle();
    doc.documentElement.classList.add('access-pending');
    var el = doc.createElement('div');
    el.className = 'nine-trial-end';
    el.innerHTML = '<section role="dialog" aria-modal="true" aria-labelledby="nineTrialTitle"><h2 id="nineTrialTitle">오늘 맛보기 ' + Number(t.minutes) + '분이 끝났습니다</h2>'
      + '<p>시장지표는 하루에 한 번 ' + Number(t.minutes) + '분 동안 볼 수 있습니다. 등록된 회원 계정으로 로그인하면 계속 볼 수 있습니다.</p>'
      + '<div><button type="button">로그인</button><a href="/">홈으로</a></div></section>';
    el.querySelector('button').addEventListener('click', loginNow);
    doc.documentElement.appendChild(el);
    el.querySelector('button').focus();
  }
  /* 비회원으로 들어온 사람이 시장지표를 열 때만 시작한다. 첫 화면(로그인 창)이 덮인 동안에는 시간을 쓰지 않는다. */
  function startTrial() {
    if (!trialReady(startScreen) || !isGuest() || global.self !== global.top) return Promise.resolve();
    return global.fetch(API + '/access-trial', { method: 'POST', credentials: 'include', cache: 'no-store' })
      .then(function (r) { if (!r.ok) throw new Error('trial ' + r.status); return r.json(); })
      .then(function (body) {
        if (body && body.data && body.data.state === 'used') { current.trial = Object.assign({}, current.trial, body.data); return; }
        return fetchPolicy().then(function (data) { current = data; });
      })
      .catch(function () { /* 시작하지 못하면 기존처럼 공개 화면으로 보낸다 */ });
  }

  function applyClasses() {
    var root = doc.documentElement;
    root.classList.remove('access-pending');
    root.classList.toggle('access-limited', !allowsScreen('my'));
    // 관심종목 서랍은 관리자 전용이다. 저장된 '열림' 상태가 본문 오른쪽 378px 여백만 남기지 않게 비관리자는 해제한다.
    if (!allowsScreen('my')) root.classList.remove('wl-open');
    root.classList.toggle('access-admin', isAdmin());
    ['stock-search','watchlist','stories','news','briefing'].forEach(function (key) { root.classList.toggle('access-hide-' + key, !allowsScreen(key)); });
  }

  var STYLE =
    // 판정 전 보호 화면 깜빡임 방지(본문 숨김). 6초 안에 판정이 끝나지 않으면 fail-closed 이동한다.
    'html.access-pending body{visibility:hidden}' +
    // 비로그인·일반 회원: 종목 검색·관심종목 서랍 진입점 숨김(기능 자체도 초기화하지 않는다).
    'html.access-hide-stock-search .nav-search-wrap,html.access-hide-stock-search #navSearchMount,html.access-hide-stock-search .nav-search-backdrop,html.access-hide-stock-search .mobile-search-overlay,' +
    'html.access-hide-watchlist .global-watchlist-drawer,html.access-hide-watchlist .wl-toggle,' +
    'html.access-hide-stories .site-footer-learn,html.access-hide-stories #homeStorySeries,html.access-hide-stories [data-wd-stories],html.access-hide-news .guest-news,html.access-hide-news .wd-news-section,html.access-hide-briefing .home-briefing-section,' +
    'html:not(.access-admin) .nav-write-btn{display:none!important}';
  function injectStyle() {
    if (doc.getElementById('nine-access-style')) return;
    var s = doc.createElement('style');
    s.id = 'nine-access-style';
    s.textContent = STYLE;
    (doc.head || doc.documentElement).appendChild(s);
  }

  /* goodbyestar.cloud 요청은 세션 쿠키를 함께 보낸다(제한 API가 관리자 세션을 확인). 명시한 credentials는 건드리지 않는다. */
  function patchFetch() {
    if (!global.fetch || global.fetch.__nineAccess) return;
    var original = global.fetch;
    var wrapped = function (input, init) {
      try {
        var url = typeof input === 'string' ? input : (input && input.url) || '';
        if (url.indexOf(API + '/') === 0 && !(init && init.credentials) && typeof input === 'string') {
          init = Object.assign({}, init || {}, { credentials: 'include' });
        }
      } catch (e) { /* 원 요청 그대로 */ }
      return original.call(this, input, init);
    };
    wrapped.__nineAccess = true;
    global.fetch = wrapped;
  }

  var startScreen = screenOf(global.location.pathname, global.location.search);
  var startRestricted = !!startScreen && PUBLIC.indexOf(startScreen) < 0;

  patchFetch();
  injectStyle();
  try { if (global.localStorage.getItem('nine_authed') !== '1') doc.documentElement.classList.remove('wl-open'); } catch (e) { /* 저장소 차단 */ }
  if (startRestricted) doc.documentElement.classList.add('access-pending');

  /* 비로그인 첫 화면(로그인 랜딩): 한 브라우저 세션에서 처음 보는 홈·공개 4개 화면·이동돼 온 보호 화면 위에 덮는다.
     로그인 이력 힌트(nine_authed)가 없을 때만 판정 전에 먼저 띄우고, 판정 후 로그인 상태면 바로 닫는다. */
  var HINT_KEY = 'nine_authed';
  function hint() { try { return global.localStorage.getItem(HINT_KEY) === '1'; } catch (e) { return false; } }
  function setHint(on) { try { if (on) global.localStorage.setItem(HINT_KEY, '1'); else global.localStorage.removeItem(HINT_KEY); } catch (e) { /* 차단 */ } }
  function isGuest() { try { return global.sessionStorage.getItem(GUEST_KEY) === '1'; } catch (e) { return false; } }
  function setGuest(on) { try { if (on) global.sessionStorage.setItem(GUEST_KEY, '1'); else global.sessionStorage.removeItem(GUEST_KEY); } catch (e) { /* 차단 */ } }
  var landingApplies = !!startScreen && global.self === global.top;
  var landingTag = null;
  function withLanding(fn) {
    if (global.NineLanding) { fn(global.NineLanding); return; }
    // 홈 첫 방문은 stock-icon.js가 이미 같은 파일을 요청해 두었다(받는 즉시 표시).
    if (!landingTag) landingTag = doc.getElementById('nine-access-landing-js');
    if (!landingTag) {
      landingTag = doc.createElement('script');
      landingTag.src = 'https://goodbyestarwars.github.io/tistory-ticker/js/access-landing.js?v=20270101-trial';
      (doc.head || doc.documentElement).appendChild(landingTag);
    }
    landingTag.addEventListener('load', function () { if (global.NineLanding) fn(global.NineLanding); });
  }
  var logoutStep = null;
  try { logoutStep = global.sessionStorage.getItem('nine_logout_step'); if (logoutStep) global.sessionStorage.removeItem('nine_logout_step'); } catch (err) { /* 차단 */ }
  if ((logoutStep === 'site' || logoutStep === 'tistory') && global.self === global.top) {
    clearEntry();
    // 구형 티스토리 중간 표식도 여기서 소비하고 사이트 로그인 화면으로 마무리한다.
  }

  if (landingApplies && !hint() && !isGuest()) {
    withLanding(function (L) { if (!L.seen() && !isGuest() && !(current && current.authenticated)) L.show(false); });
  }

  /* 비회원 전용 홈: 전체 대시보드 코드는 돌리지 않고(NineAccess.run이 막는다) 마켓브리핑·이야기 시리즈만 그린다. */
  var guestTag = null;
  /* 로그인 첫 화면이 덮고 있는 동안에는 뒤쪽 홈(뉴스·코인 시세·글꼴)을 받지 않는다.
     [비회원으로 둘러보기]로 안내 창을 열거나 첫 화면이 닫히면 한 번만 그린다. */
  function afterLanding(fn) {
    // 첫 화면 파일이 판정보다 늦게 올 수 있다. 준비 중(nine-landing-wait, stock-icon.js가 붙이고 실패·6초 초과 때 뗀다)도 덮인 것으로 본다.
    function covered() { return !!(global.NineLanding && global.NineLanding.isOpen()) || doc.documentElement.classList.contains('nine-landing-wait'); }
    if (!covered() || typeof global.MutationObserver !== 'function') { fn(); return; }
    var done = false;
    var watch = new global.MutationObserver(function () { if (!covered()) run(); });
    function run() {
      if (done) return;
      done = true;
      watch.disconnect();
      doc.removeEventListener('click', onClick);
      fn();
    }
    function onClick(e) {
      if (e.target && e.target.closest && e.target.closest('[data-nl-guest]')) setTimeout(run, 0); // 안내 창을 먼저 그린 뒤
    }
    watch.observe(doc.documentElement, { attributes: true, attributeFilter: ['class'] });
    doc.addEventListener('click', onClick);
  }
  function mountGuestHome() {
    function go() { if (global.NineGuestHome) afterLanding(global.NineGuestHome.mount); }
    if (global.NineGuestHome) { go(); return; }
    if (!guestTag) {
      guestTag = doc.createElement('script');
      guestTag.src = GUEST_HOME_URL;
      (doc.head || doc.documentElement).appendChild(guestTag);
    }
    guestTag.addEventListener('load', go);
  }

  /* 네이버 버튼 표시 여부: 정책 응답에 없으면(서버 배포 전) 기존 /auth/google/me 로 확인한다. */

  /* 로그인도 비회원 입장도 하지 않은 상태에서 홈·로고(송골매)·배너를 누르면 시작 화면(랜딩)을 다시 연다.
     비회원 입장 상태에서는 기본 동작(/ = 비회원 홈)을 그대로 둔다. */
  if (global.self === global.top) {
    doc.addEventListener('click', function (e) {
      if (isGuest() || hint() || (current && current.authenticated)) return;
      var t = e.target && e.target.closest ? e.target.closest('.nav-logo, [data-mtab="home"], a[href="/"], a[href="https://ghlee.tistory.com/"]') : null;
      if (!t || (t.closest && t.closest('#nineLanding'))) return;
      e.preventDefault();
      try { global.sessionStorage.removeItem('nine_landing_seen'); global.sessionStorage.removeItem('wl_preview_v1'); global.localStorage.removeItem(CACHE_KEY); } catch (err) { /* 차단 */ }
      withLanding(function (L) { if (!L.isOpen()) L.show(!!(current && current.naverConfigured)); });
    }, true);
  }

  /* 사이트 세션은 서버에서 종료하고 홈 로그인 화면으로 복귀한다.
     별도 인증 영역인 티스토리의 외부 로그아웃 페이지로 강제 이동하지 않는다. */
  var LOGOUT_KEY = 'nine_logout_step';
  function clearEntry() {
    clearRemembered();
    setGuest(false);
    setHint(false);
    try { global.sessionStorage.removeItem(LOGIN_PROOF_KEY); global.sessionStorage.removeItem(LOGIN_ERROR_KEY); global.sessionStorage.removeItem('nine_landing_seen'); global.sessionStorage.removeItem('wl_preview_v1'); global.localStorage.removeItem(CACHE_KEY); } catch (err) { /* 차단 */ }
  }
  if (global.self === global.top) {
    doc.addEventListener('click', function (e) {
      var btn = e.target && e.target.closest ? e.target.closest('.nav-logout-btn') : null;
      if (!btn) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      clearEntry();
      try { global.sessionStorage.setItem(LOGOUT_KEY, 'site'); } catch (err) { /* 서버 로그아웃은 저장소 없이도 실행 */ }
      googleLogout(global.location.origin + '/').catch(reportLogoutError);
    }, true);
  }

  function reportLogoutError() { global.alert('로그아웃을 완료하지 못했습니다. 다시 시도해 주세요.'); }

  restoreLoginSession().then(function (returnedFromLogin) {
    return fetchPolicy().then(function (data) {
      current = data; failed = false; applyLabels(data);
      if (data.authenticated) loginError = '';
      else if (returnedFromLogin) loginError = '이 Safari 탭에서 로그인 쿠키를 확인하지 못했습니다. Safari 26.2 이상에서 다시 로그인해 주세요.';
    }, function () {
      current = null; failed = true;
      if (returnedFromLogin) loginError = '로그인 상태를 확인하는 서버에 연결하지 못했습니다. 다시 로그인해 주세요.';
    });
  })
    .then(startTrial)
    .then(function () {
      applyClasses();
      if (current) cacheWrite(current); else { try { global.localStorage.removeItem(CACHE_KEY); } catch (e) { /* 차단 */ } }
      // 로그아웃(직전까지 로그인 이력이 있었는데 지금은 아님) → 비회원 입장이 아니라 로그인 창(랜딩)으로 돌아간다
      if (current && !current.authenticated && hint()) {
        setGuest(false);
        try { global.sessionStorage.removeItem('nine_landing_seen'); } catch (e) { /* 차단 */ }
      }
      setHint(!!(current && current.authenticated));
      if (current && current.authenticated) {
        var target = loginEntryPage() && rememberedDestination();
        clearRemembered();
        if (target && allowsScreen(screenOf(target.pathname, target.search))) {
          global.location.replace(target.pathname + target.search + target.hash);
          readyResolve(current);
          return;
        }
      }
      if (landingApplies) {
        if ((current && current.authenticated) || isGuest()) { if (global.NineLanding) global.NineLanding.close(); }
        else withLanding(function (L) {
          if (L.seen() && !loginError) return;
          if (L.isOpen()) L.settle(current || {});
          else L.show(!!(current && current.naverConfigured));
        });
      }
      if (startScreen === 'home' && !allowsScreen('home')) {
        // 관리자가 아니면 홈은 항상 비회원 전용 홈(공개 콘텐츠)이다. 입장 전 비로그인은 그 위에 로그인 창(랜딩)이 덮이고,
        // [비회원 로그인]을 누르면 대화방을 거치지 않고 그 자리에서 랜딩만 닫힌다.
        mountGuestHome();
      } else if (!allowsScreen(startScreen)) {
        var ended = trial();
        if (ended && ended.screen === startScreen && ended.state === 'used' && isGuest() && global.self === global.top) { showTrialEnd(ended); return; }
        redirectFallback(); return;
      } else if (trial() && trial().screen === startScreen && trial().state === 'active' && global.self === global.top) showTrialBar(trial());
      try { global.dispatchEvent(new CustomEvent('nineaccess:ready', { detail: { admin: isAdmin() } })); } catch (e) { /* 구형 */ }
    })
    .then(function () { readyResolve(current); });

  global.NineAccess = {
    ready: ready,
    screenOf: screenOf,
    screenOfHref: screenOfHref,
    allowsScreen: allowsScreen,
    allowsHref: function (href) { return allowsScreen(screenOfHref(href)); },
    menuAllowsHref: function (href) { return menuAllowsScreen(screenOfHref(href)); },
    googleLoginUrl: googleLoginUrl,
    prepareGoogleLogin: prepareGoogleLogin,
    googleLogout: function (returnTo) { return googleLogout(returnTo).catch(reportLogoutError); },
    loginError: function () { return loginError; },
    isAdmin: isAdmin,
    isGuest: isGuest,
    trial: trial,
    /* 비회원 입장: 인증 없이 공개 화면만. 인증된 사용자로 취급하지 않는다. */
    enterGuest: function () { clearRemembered(); setGuest(true); },
    isLimited: function () { return !allowsScreen('home'); },
    whenMember: function (fn, key) { ready.then(function () { if ((Array.isArray(key) ? key : [key || 'my']).some(allowsScreen)) fn(); }); },
    failed: function () { return failed; },
    policy: function () { return current; },
    refresh: function () {
      return fetchPolicy().then(function (d) {
        if (current && current.authenticated && !d.authenticated) clearEntry();
        current = d; failed = false; applyLabels(d); setHint(!!d.authenticated); cacheWrite(d); applyClasses();
        try { global.dispatchEvent(new CustomEvent('nineaccess:change')); } catch (e) { /* 구형 */ }
        return d;
      }, function (error) {
        current = null; failed = true; setHint(false); applyClasses();
        try { global.localStorage.removeItem(CACHE_KEY); global.dispatchEvent(new CustomEvent('nineaccess:change')); } catch (e) { /* 차단 */ }
        throw error;
      });
    },
    /* 현재 화면이 보호 대상이면 판정 뒤에 fn, 공개 화면·일반 글은 기다리지 않고 바로 fn. 거부되면 fn을 실행하지 않는다. */
    run: function (fn) {
      if (!startScreen) { fn(); return; }
      ready.then(function () { if (allowsScreen(startScreen)) fn(); });
    },
    /* 관리자 전용 전역 도구(검색·관심종목·메모). 판정 전에는 시작하지 않는다. */
    whenAdmin: function (fn) {
      ready.then(function () { if (isAdmin()) fn(); });
    }
  };
  // 뒤로가기 캐시에서 복원된 이전 로그인 UI는 서버 정책으로 다시 확인한다.
  if (global.addEventListener) global.addEventListener('pageshow', function (event) {
    if (event.persisted) global.NineAccess.refresh().then(function () {
      if (!allowsScreen(startScreen)) global.location.reload();
    }).catch(function () { if (startRestricted) global.location.reload(); });
  });
})(window);
