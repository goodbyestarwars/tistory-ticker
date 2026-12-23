/**
 * 9bolt 스킨 - 태그 없는 정적 UI 조각 (git 관리)
 * skin.html에는 빈 mount div(id="shell-*")만 남기고, 실제 마크업은 여기서 주입한다.
 * 목적: 이 조각들은 티스토리 서버 치환 태그([##_..._##], s_xxx)가 전혀 없어서
 * git push만으로 반영 가능 — skin.html 재배포(스킨 편집기 붙여넣기) 불필요.
 *
 * 반드시 skin-menu.js/skin-main.js보다 먼저 로드돼야 함 — 그 스크립트들이
 * mobileMenuBtn, scrollTopBtn 등을 getElementById로 찾기 때문.
 *
 * 태그가 하나라도 섞인 블록(네비바 로고/검색창, 카테고리 데이터, 글 목록,
 * 방문자 통계, 공지/방명록/페이지네이션 등)은 여기로 옮길 수 없음 — skin.html에
 * 그대로 남아있어야 티스토리 서버가 치환해준다.
 *
 * 2026-07-17(9차): KRX 공시 티커 껍데기(discTicker)를 여기서 제거함 - js/quick-indices.js의
 * "긴급속보" 패널로 흡수됐다. skin.html의 #shell-discTicker mount는 이제 그냥 빈 div로
 * 남아있지만(치환 태그가 없어 존재해도 무해), 굳이 지우려면 skin.html 재배포가 필요해
 * 손대지 않았다.
 */
/* NineAsset: 에셋(JS/CSS/data/img) 기준 주소의 단일 출처. 이 파일이 내려온 주소에서 유도하고(운영=GitHub Pages,
 * 로컬 점검=로컬 서버), 알 수 없으면 운영 Pages 주소를 쓴다. 각 화면 모듈은 주소 문자열을 따로 박지 않고 이 값을 재사용한다. */
(function (global) {
  'use strict';
  if (global.NineAsset) return;
  var FALLBACK = 'https://goodbyestarwars.github.io/tistory-ticker/', base = FALLBACK;
  try {
    var src = global.document && global.document.currentScript && global.document.currentScript.src;
    var m = src && /^(https?:\/\/.+\/)js\/skin-shell\.js(?:[?#].*)?$/.exec(src);
    if (m) base = m[1];
  } catch (e) { /* 운영 기본값 유지 */ }
  global.NineAsset = { base: base, url: function (path) { return base + String(path || '').replace(/^\/+/, ''); } };
})(typeof window !== 'undefined' ? window : this);
/* NineHttp: shared transport in the existing synchronous common entry point.
 * Consumers keep response envelopes, units and domain fallback decisions.
 * No new script tag or race with Tistory page modules is introduced.
 */
(function (global) {
  'use strict';
  if (global.NineHttp) return;
  var inflight = new Map(), cache = new Map(), MAX_CACHE = 64;

  function error(kind, status) {
    var e = new Error(kind === 'timeout' ? '데이터 요청 시간이 초과됐습니다.'
      : kind === 'http' ? '데이터 응답 오류: HTTP ' + status
      : kind === 'abort' ? '데이터 요청이 취소됐습니다.' : '데이터를 불러오지 못했습니다.');
    e.name = kind === 'abort' ? 'AbortError' : kind === 'timeout' ? 'TimeoutError' : 'Error';
    e.kind = kind; e.status = status || 0;
    return e;
  }

  function request(url, options) {
    options = options || {};
    var init = Object.assign({}, options.fetchOptions || {});
    var signal = options.signal || init.signal;
    var method = String(init.method || 'GET').toUpperCase();
    var timeout = Math.max(1, Number(options.timeoutMs) || 15000);
    var retries = Math.min(2, Math.max(0, Number(options.retries) || 0));
    // Pollers already retry on their next tick. Retries and TTL are opt-in.
    // Authenticated, caller-cancellable and mutation requests never share state.
    var headers = typeof global.Headers === 'function' ? new global.Headers(init.headers || {}) : null;
    var headerKey = headers ? JSON.stringify(Array.from(headers.entries()).sort()) : JSON.stringify(init.headers || {});
    var publicGet = method === 'GET' && !signal && !init.body && init.credentials !== 'include'
      && !init.headers && !options.private;
    var ttl = publicGet ? Math.max(0, Number(options.ttlMs) || 0) : 0;
    var share = publicGet && options.dedupe !== false;
    var key = JSON.stringify([url, method, init.cache, init.credentials, init.mode, init.redirect,
      init.referrer, init.integrity, headerKey, timeout, retries, options.backoffMs, ttl]);
    var now = Date.now(), hit = cache.get(key);
    if (hit && now >= hit.expires) { cache.delete(key); hit = null; }
    if (ttl && hit) return observe(Promise.resolve(hit.value));
    if (share && inflight.has(key)) return observe(inflight.get(key));

    var job = new Promise(function (resolve, reject) {
      var controller = typeof global.AbortController === 'function' ? new global.AbortController() : null;
      var settled = false, attempt = 0, retryTimer, deadlineTimer;
      function finish(e, value) {
        if (settled) return;
        settled = true;
        clearTimeout(deadlineTimer); clearTimeout(retryTimer);
        if (signal) signal.removeEventListener('abort', abort);
        e ? reject(e) : resolve(value);
      }
      function abort() {
        finish(error('abort'));
        if (controller) controller.abort();
      }
      if (signal && signal.aborted) { abort(); return; }
      if (signal) signal.addEventListener('abort', abort, { once: true });
      deadlineTimer = setTimeout(function () {
        finish(error('timeout'));
        if (controller) controller.abort();
      }, timeout);
      if (controller) init.signal = controller.signal;
      else if (signal) init.signal = signal;

      function run() {
        Promise.resolve().then(function () { return global.fetch(url, init); }).then(function (response) {
          if (!response.ok) {
            var e = error('http', response.status);
            var retryAfter = response.headers && response.headers.get('Retry-After');
            if (retryAfter) {
              var seconds = Number(retryAfter);
              e.retryAfterMs = isFinite(seconds) ? Math.max(0, seconds * 1000) : Math.max(0, Date.parse(retryAfter) - Date.now());
            }
            // Release the failed response body before another attempt.
            if (response.body && response.body.cancel) response.body.cancel().catch(function () {});
            throw e;
          }
          return response.json().catch(function () { throw error('json'); });
        }).then(function (value) { finish(null, value); }, function (e) {
          if (settled) return;
          var transient = e.kind === 'http' ? [429, 502, 503, 504].indexOf(e.status) >= 0 : e instanceof TypeError;
          if (method === 'GET' && transient && attempt < retries) {
            var delay = Math.max(e.retryAfterMs || 0, (Number(options.backoffMs) || 300) * Math.pow(2, attempt++));
            retryTimer = setTimeout(run, delay);
          } else finish(e);
        });
      }
      run();
    }).then(function (value) {
      // Error envelopes must remain visible and may be retried by the caller.
      if (ttl && value && value.success !== false && !value.error) {
        cache.set(key, { expires: Date.now() + ttl, value: value });
        while (cache.size > MAX_CACHE) cache.delete(cache.keys().next().value);
      }
      return value;
    });
    if (share) inflight.set(key, job);
    job.then(cleanup, cleanup);
    function cleanup() { if (inflight.get(key) === job) inflight.delete(key); }
    return observe(job);

    function observe(promise) {
      if (!options.onError) return promise;
      return promise.catch(function (e) { options.onError(e); throw e; });
    }
  }

  global.NineHttp = { json: request, clearCache: function () { cache.clear(); } };
})(typeof window !== 'undefined' ? window : globalThis);
/* End NineHttp */

/* goodbyestar.cloud 요청은 세션 쿠키를 함께 보낸다(제한 API가 관리자 세션을 확인). access-gate.js는 아래에서 비동기로
   불러오므로, 그 전에 시작하는 화면(증시온도 본문 스크립트 등)의 첫 요청이 쿠키 없이 나가 401이 되지 않도록 공통 전송
   계층이 준비되는 이 시점에 먼저 적용한다. access-gate.js의 patchFetch는 같은 표식(__nineAccess)을 보고 건너뛴다. */
(function (global) {
  if (!global.fetch || global.fetch.__nineAccess) return;
  var API = 'https://goodbyestar.cloud', original = global.fetch;
  var wrapped = function (input, init) {
    try {
      if (typeof input === 'string' && input.indexOf(API + '/') === 0 && !(init && init.credentials)) {
        init = Object.assign({}, init || {}, { credentials: 'include' });
      }
    } catch (e) { /* 원 요청 그대로 */ }
    return original.call(this, input, init);
  };
  wrapped.__nineAccess = true;
  global.fetch = wrapped;
})(typeof window !== 'undefined' ? window : globalThis);

/* 2026-11-11 화면 접근 게이트: skin.html에 <script src=access-gate.js>가 아직 없어도 여기서 한 번 불러온다.
   (skin.html 반영 전/후 모두 동작 - 중복 로드는 NineAccess 존재 검사로 막는다. docs/SKIN_HTML_PENDING.md) */
(function (global) {
  if (global.NineAccess || global.document.getElementById('nine-access-gate-js')) return;
  var tag = global.document.createElement('script');
  tag.id = 'nine-access-gate-js';
  tag.src = 'https://goodbyestarwars.github.io/tistory-ticker/js/access-gate.js?v=20261202-lab-data';
  global.document.head.appendChild(tag);
})(typeof window !== 'undefined' ? window : globalThis);

/* 2026-11-19 Soft UI(뉴모피즘) 디자인 시스템: skin.html은 고정본이라 수정하지 않고 여기서 style.css 뒤에 로드한다.
   라이트 모드 전용 토큰·컴포넌트 재정의(css/soft-ui.css). 문서: docs/UI_GUIDE.md '2026-11-19 Soft UI'. */
(function (global) {
  var d = global.document;
  if (!d || d.getElementById('nine-soft-ui-css')) return;
  var link = d.createElement('link');
  link.id = 'nine-soft-ui-css';
  link.rel = 'stylesheet';
  link.href = 'https://goodbyestarwars.github.io/tistory-ticker/css/soft-ui.css?v=20261220-light-knob';
  d.head.appendChild(link);
})(typeof window !== 'undefined' ? window : globalThis);

/* 2026-12-11 홈 '시장 이야기'·'경제이야기' 카드형(사용자 지시): 스타일은 css/home-editorial.css(soft-ui 다음),
   NineHomeBriefing 빌더는 js/home-editorial.js가 소유한다. skin-main·guest-home은 NineHomeEditorialReady를 기다린다. */
(function (global) {
  var d = global.document;
  if (!d || d.getElementById('nine-home-editorial-css')) return;
  var version = '20261224-story-cards';
  var base = 'https://goodbyestarwars.github.io/tistory-ticker/';
  var link = d.createElement('link');
  link.id = 'nine-home-editorial-css';
  link.rel = 'stylesheet';
  link.href = base + 'css/home-editorial.css?v=' + version;
  var soft = d.getElementById('nine-soft-ui-css');
  // 2026-12-11 첫 화면 무늬 수정: 이 CSS는 비동기로 붙는다. 붙기 전 경제이야기(카드 22장)가 스타일 없이
  // 큰 아이콘 세로줄로 잠깐 그려졌으므로, 카드를 그리는 쪽은 이 약속(로드·실패·4초 중 먼저)을 기다린다.
  global.NineHomeEditorialCssReady = new Promise(function (resolve) {
    var done = false;
    function finish() { if (!done) { done = true; resolve(); } }
    link.onload = finish;
    link.onerror = finish;
    setTimeout(finish, 4000);
  });
  if (soft && soft.nextSibling) d.head.insertBefore(link, soft.nextSibling); else d.head.appendChild(link);
  var scriptReady = new Promise(function (resolve) {
    if (global.NineHomeBriefing && global.NineHomeBriefing.editorial) { resolve(global.NineHomeBriefing); return; }
    var tag = d.createElement('script');
    tag.id = 'nine-home-editorial-js';
    tag.src = base + 'js/home-editorial.js?v=' + version;
    tag.onload = function () { resolve(global.NineHomeBriefing || null); };
    tag.onerror = function () { resolve(null); };
    d.head.appendChild(tag);
  });
  // 시장 이야기 카드도 CSS가 붙은 뒤에 만든다(스크립트가 먼저 와도 무늬 없이).
  global.NineHomeEditorialReady = Promise.all([scriptReady, global.NineHomeEditorialCssReady]).then(function (r) { return r[0]; });
})(typeof window !== 'undefined' ? window : globalThis);

/* NineUI: shared display primitives. Domain units remain explicit at call sites. */
(function (global) {
  'use strict';
  if (global.NineUI && global.NineUI.loadStyle) return;
  function escape(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function number(value, options) {
    options = options || {};
    if (value == null || value === '' || !isFinite(Number(value))) return options.missing == null ? '-' : options.missing;
    var n = Number(value);
    if (options.round) n = Math.round(n);
    var digits = options.digits;
    return numberFormat(options.locale || 'ko-KR', digits).format(n);
  }
  // toLocaleString(locale)는 호출마다 포맷터를 새로 만들어 느리다. 차트 축·범례·툴팁이 마우스 이동·확대마다
  // 수십 번 부르므로(2026-11-12 실측: 확대 중 CPU 1위) 같은 결과를 내는 Intl.NumberFormat을 한 번 만들어 재사용한다.
  var numberFormats = {};
  function numberFormat(locale, digits) {
    var key = locale + '|' + (digits == null ? '' : digits);
    return numberFormats[key] || (numberFormats[key] = new Intl.NumberFormat(locale, digits == null ? undefined : {
      minimumFractionDigits: digits, maximumFractionDigits: digits
    }));
  }
  function percent(value, options) {
    options = options || {};
    if (value == null || value === '' || !isFinite(Number(value))) return options.missing == null ? '-' : options.missing;
    var n = Number(value), digits = options.digits == null ? 2 : options.digits;
    return (n > 0 || (n === 0 && options.plusZero) ? '+' : '') + n.toFixed(digits) + '%';
  }
  // KRX 호가단위(2023-01-25 개편, 코스피·코스닥 공통)에 맞춘 가장 가까운 가격.
  function krxPrice(value) {
    var p = Number(value);
    if (!(p > 0)) return null;
    var tick = p < 2000 ? 1 : p < 5000 ? 5 : p < 20000 ? 10 : p < 50000 ? 50 : p < 200000 ? 100 : p < 500000 ? 500 : 1000;
    return Math.round(p / tick) * tick;
  }
  // Only chart fills use this palette; semantic number/line colors remain unchanged.
  function chartFill(up, ohlc) {
    var down = up === false || up === 'down';
    var name = (ohlc ? '--chart-ohlc-fill-' : '--chart-fill-') + (down ? 'down' : 'up');
    var fallback = ohlc ? (down ? '#79A7DE' : '#E88D86') : (down ? '#E4EDF8' : '#FAE8E7');
    var doc = global.document;
    if (!doc || !doc.documentElement || typeof global.getComputedStyle !== 'function') return fallback;
    var value = global.getComputedStyle(doc.documentElement).getPropertyValue(name).trim();
    return /^#[0-9a-f]{6}$/i.test(value) ? value : fallback;
  }
  function chartOhlcFill(up) {
    return chartFill(up, true);
  }
  function spinner() {
    return '<svg class="hb-spinner" viewBox="0 0 120 40" xmlns="http://www.w3.org/2000/svg" aria-hidden="true"><polyline pathLength="100" points="0,20 24,20 30,6 36,34 42,20 50,20 55,2 60,38 65,20 120,20"/></svg>';
  }
  function state(kind, message, className, options) {
    var pending = kind === 'loading';
    return '<div class="' + escape(className || 'ui-state') + '" role="' + (kind === 'error' ? 'alert' : 'status')
      + '"' + (pending ? ' aria-busy="true"' : '') + '>' + (pending && !(options && options.spinner === false) ? spinner() : '') + escape(message) + '</div>';
  }
  // 외부 제공처 표기 문구. 네이버 검색 API 약관의 출처 표기를 한 곳에서 맞추려고 문구를 공유한다.
  // 모양은 각 화면의 보조 문구 스타일을 그대로 쓰도록 요소 없이 텍스트만 돌려준다(HTML에 넣을 땐 escape).
  var SOURCE_NOTES = { naver: '네이버 검색결과' };
  function sourceNote(kind) { return SOURCE_NOTES[kind] || ''; }
  // Await stylesheet readiness before mounting components containing SVG/canvas.
  var styleLoads = {};
  function loadStyle(url) {
    if (styleLoads[url]) return styleLoads[url];
    var doc = global.document || (typeof document !== 'undefined' ? document : null);
    if (!doc) return Promise.reject(new Error('Stylesheet document unavailable'));
    var existing = Array.prototype.find.call(doc.querySelectorAll('link[rel="stylesheet"]'), function (link) { return link.href === url; });
    if (existing && existing.sheet) return Promise.resolve(existing);
    var job = new Promise(function (resolve, reject) {
      var link = existing || doc.createElement('link'), timer;
      function done(error) {
        clearTimeout(timer);
        link.removeEventListener('load', onload); link.removeEventListener('error', onerror);
        if (error) { if (!existing) link.remove(); reject(error); } else resolve(link);
      }
      function onload() { done(); }
      function onerror() { done(new Error('Stylesheet load failed')); }
      link.addEventListener('load', onload); link.addEventListener('error', onerror);
      timer = setTimeout(onerror, 12000);
      if (!existing) { link.rel = 'stylesheet'; link.href = url; doc.head.appendChild(link); }
    });
    styleLoads[url] = job;
    job.catch(function () { if (styleLoads[url] === job) delete styleLoads[url]; });
    return job;
  }
  // One shared renderer and stylesheet for company momentum and public market headlines.
  var keywordCloudLoad = null;
  function loadKeywordCloud() {
    if (keywordCloudLoad) return keywordCloudLoad;
    var base = 'https://goodbyestarwars.github.io/tistory-ticker/';
    var scriptJob = global.NineKeywordCloud ? Promise.resolve() : new Promise(function (resolve, reject) {
      var script = document.createElement('script');
      script.src = base + 'js/news-keyword-cloud.js?v=20261206-period-label-v1';
      script.onload = function () { if (global.NineKeywordCloud) resolve(); else reject(new Error('Keyword cloud unavailable')); };
      script.onerror = function () { script.remove(); reject(new Error('Keyword cloud load failed')); };
      document.head.appendChild(script);
    });
    keywordCloudLoad = Promise.all([loadStyle(base + 'css/news-keyword-cloud.css?v=20261118-entities80-v1'), scriptJob])
      .then(function () { return global.NineKeywordCloud; });
    keywordCloudLoad.catch(function () { keywordCloudLoad = null; });
    return keywordCloudLoad;
  }

  // One shared on-demand company matcher for the public home and economic-news timeline.
  var newsStockLoad = null;
  function loadNewsStocks() {
    if (newsStockLoad) return newsStockLoad;
    var scriptJob = global.NineNewsStocks ? Promise.resolve(global.NineNewsStocks) : new Promise(function (resolve, reject) {
      var script = document.createElement('script');
      script.src = 'https://goodbyestarwars.github.io/tistory-ticker/js/news-stock-matcher.js?v=20261118-entities80-v1';
      script.onload = function () { global.NineNewsStocks ? resolve(global.NineNewsStocks) : reject(new Error('News stock matcher unavailable')); };
      script.onerror = function () { script.remove(); reject(new Error('News stock matcher load failed')); };
      document.head.appendChild(script);
    });
    newsStockLoad = scriptJob.then(function (matcher) {
      return matcher.loadStockCatalog().then(function () { return matcher; });
    });
    newsStockLoad.catch(function () { newsStockLoad = null; });
    return newsStockLoad;
  }

  /* 화면 설정(차트 지표 켬/끔 등)을 브라우저에 기억한다. accessors: { 이름: { get: fn, set: fn } }.
     불러올 때는 저장된 값의 종류(불리언·문자열·객체·배열)가 현재 기본값과 같을 때만 쓴다. 체크 상자·버튼을 누른 뒤
     값이 바뀌었으면 한 틱 뒤에 저장한다(핸들러가 먼저 값을 바꾼 다음 저장되도록). 저장소를 못 쓰면 기억만 하지 않는다. */
  function persistPrefs(storageKey, accessors) {
    var names = Object.keys(accessors), last = null;
    function kind(v) { return Array.isArray(v) ? 'array' : typeof v; }
    function snapshot() { var o = {}; names.forEach(function (n) { o[n] = accessors[n].get(); }); return JSON.stringify(o); }
    try {
      var saved = JSON.parse(global.localStorage.getItem(storageKey) || 'null');
      if (saved && typeof saved === 'object') names.forEach(function (n) {
        if (n in saved && kind(saved[n]) === kind(accessors[n].get())) accessors[n].set(saved[n]);
      });
    } catch (e) { /* 저장값이 깨졌으면 기본값 */ }
    last = snapshot();
    function save() {
      try {
        var now = snapshot();
        if (now === last) return;
        last = now;
        global.localStorage.setItem(storageKey, now);
      } catch (e) { /* 저장소를 못 쓰는 환경 */ }
    }
    function later() { global.setTimeout(save, 0); }
    global.document.addEventListener('change', later, true);
    global.document.addEventListener('click', later, true);
    return save;
  }
  function marketSessionLabel(value) {
    return {pre: '프리마켓', regular: '정규장', post: '애프터마켓', after: '애프터마켓', night: '야간 거래', handoff: '세션 전환 중', maintenance: '거래소 정기 점검', closed: '장 마감'}[value] || '시장 상태 확인 중';
  }
  /* 차트 보조지표 설정(2026-11-07): 각 차트의 체크박스 줄을 '+ 보조지표' 팝오버로 옮긴다.
     왼쪽은 기존 label/체크박스 노드를 그대로 옮긴 목록(화면별 id·data-* 와 change 처리 유지), 오른쪽은 선택한 지표의
     설명과 상세 설정이다. 상세 설정은 화면이 opts.details = { 이름: function (host) {} } 로 넘기고,
     label[data-study-detail="이름"] 과 짝을 이룬다. 여러 번 불러도 한 번만 감싸며 details 는 덧붙인다. */
  var openStudyPopover = null;
  function closeStudyPopover(focusTrigger) {
    var wrap = openStudyPopover;
    if (!wrap) return;
    openStudyPopover = null;
    wrap.classList.remove('is-open');
    wrap.__pop.hidden = true;
    wrap.__trigger.setAttribute('aria-expanded', 'false');
    if (focusTrigger) wrap.__trigger.focus();
  }
  function buildStudyPopover(row) {
    var doc = global.document;
    var wrap = doc.createElement('div');
    wrap.className = 'nine-chart-options';
    wrap.innerHTML = '<button type="button" class="nine-chart-options-trigger" aria-haspopup="dialog" aria-expanded="false"><span class="nine-chart-options-icon" aria-hidden="true"><svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M3 17l5-6 4 3 6-8"/><path d="M19 15v6M16 18h6"/></svg></span>보조지표</button>'
      + '<div class="nine-studies-backdrop" aria-hidden="true"></div>'
      + '<div class="nine-studies-pop" role="dialog" aria-label="보조지표 설정" hidden>'
      + '<div class="nine-studies-list"><div class="nine-studies-head" title="끌어서 이동 · 두 번 눌러 원래 자리"><strong>보조지표</strong><button type="button" class="nine-studies-close" aria-label="닫기">×</button></div></div>'
      + '<div class="nine-studies-resize" role="separator" tabindex="0" aria-orientation="vertical" aria-label="보조지표 목록 너비" aria-valuemin="200" aria-valuemax="380" aria-valuenow="246" title="드래그하여 목록 너비 조절"></div>'
      + '<div class="nine-studies-detail" aria-live="polite"></div></div>';
    row.parentNode.insertBefore(wrap, row);
    var trigger = wrap.querySelector('.nine-chart-options-trigger'), pop = wrap.querySelector('.nine-studies-pop');
    var detail = wrap.querySelector('.nine-studies-detail');
    var resize = wrap.querySelector('.nine-studies-resize');
    var listWidth = 246, dragStartX, dragStartWidth;
    function setListWidth(width) {
      listWidth = Math.max(200, Math.min(380, Math.round(width)));
      pop.style.setProperty('--nine-studies-list-width', listWidth + 'px');
      resize.setAttribute('aria-valuenow', listWidth);
    }
    resize.addEventListener('pointerdown', function (event) {
      if (event.button !== 0 || !event.isPrimary) return;
      dragStartX = event.clientX;
      dragStartWidth = listWidth;
      resize.setPointerCapture(event.pointerId);
      resize.focus();
      event.preventDefault();
    });
    resize.addEventListener('pointermove', function (event) {
      if (resize.hasPointerCapture(event.pointerId)) setListWidth(dragStartWidth + event.clientX - dragStartX);
    });
    resize.addEventListener('keydown', function (event) {
      if (event.key === 'ArrowLeft') setListWidth(listWidth - 16);
      else if (event.key === 'ArrowRight') setListWidth(listWidth + 16);
      else if (event.key === 'Home') setListWidth(200);
      else if (event.key === 'End') setListWidth(380);
      else return;
      event.preventDefault();
    });
    wrap.__trigger = trigger; wrap.__pop = pop; wrap.__details = {};
    row.classList.add('nine-studies-items');
    wrap.querySelector('.nine-studies-list').appendChild(row);
    var labels = Array.prototype.slice.call(row.querySelectorAll('label'));
    labels.forEach(function (label) {
      label.classList.add('nine-study-item');
      // 설명은 오른쪽 상세에 보여 주므로 팝오버 위에 겹치는 기본 툴팁은 쓰지 않는다.
      if (label.title) { label.setAttribute('data-study-desc', label.title); label.removeAttribute('title'); }
    });
    var selected = labels[0] || null;
    function nameOf(label) {
      return Array.prototype.map.call(label.childNodes, function (n) { return n.nodeType === 3 ? n.textContent : ''; }).join('').trim() || label.textContent.trim();
    }
    function render() {
      labels.forEach(function (label) { label.classList.toggle('is-selected', label === selected); });
      if (!selected) { detail.innerHTML = ''; return; }
      var key = selected.getAttribute('data-study-detail'), renderer = key && wrap.__details[key];
      var desc = selected.getAttribute('data-study-desc') || '';
      detail.innerHTML = '<div class="nine-studies-detail-head"><strong></strong><p></p></div><div class="nine-studies-detail-body"></div>';
      detail.querySelector('strong').textContent = nameOf(selected);
      detail.querySelector('p').textContent = desc;
      if (!desc) detail.querySelector('p').remove();
      var body = detail.querySelector('.nine-studies-detail-body');
      if (renderer) renderer(body);
      else body.innerHTML = '<p class="nine-studies-note">왼쪽 동그라미를 눌러 차트에 표시하거나 끕니다.</p>';
    }
    wrap.__refresh = render;
    // 차트 패널의 overflow 에 잘리지 않도록 PC 에서는 버튼 위치 기준 fixed 로 띄운다(720px 이하는 CSS 하단 시트).
    // 2026-11-13 사용자 지시: 차트를 눌러도 닫히지 않고(× · 보조지표 버튼 · Esc 로만 닫음) PC 에서는 머리줄을 끌어 옮긴다.
    // 한 번 옮긴 위치는 스크롤·창 크기 변경에도 화면 안에서 유지한다(같은 페이지에서 다시 열어도 그 자리).
    var moved = null;
    function clampPos(left, top) {
      var vw = doc.documentElement.clientWidth, vh = doc.documentElement.clientHeight;
      var w = pop.offsetWidth || 320, h = pop.offsetHeight || 200;
      return { left: Math.round(Math.max(8, Math.min(left, vw - w - 8))), top: Math.round(Math.max(8, Math.min(top, vh - Math.min(h, 48) - 8))) };
    }
    wrap.__place = function () {
      var narrow = global.matchMedia && global.matchMedia('(max-width: 720px)').matches;
      if (narrow) { pop.style.top = pop.style.left = pop.style.maxHeight = ''; return; }
      // 화면 아래로 넘치지 않게 남은 높이까지만 쓰고, 나머지는 목록 안에서 스크롤한다.
      global.requestAnimationFrame(function () {
        var room = doc.documentElement.clientHeight - pop.getBoundingClientRect().top - 12;
        pop.style.maxHeight = Math.max(220, Math.min(480, room)) + 'px';
      });
      if (moved) { var m = clampPos(moved.left, moved.top); pop.style.left = m.left + 'px'; pop.style.top = m.top + 'px'; return; }
      var r = trigger.getBoundingClientRect(), vw = doc.documentElement.clientWidth;
      var width = Math.min(660, vw - 32);
      pop.style.top = Math.round(r.bottom + 4) + 'px';
      pop.style.left = Math.round(Math.max(16, Math.min(r.right - width, vw - 16 - width))) + 'px';
    };
    // 항목 이름을 누르면 상세를 보여 주고, 체크(동그라미)·선택 상자는 원래대로 동작한다.
    row.addEventListener('click', function (event) {
      var label = event.target.closest && event.target.closest('label');
      if (!label || !row.contains(label)) return;
      if (!/^(INPUT|SELECT|OPTION|BUTTON)$/.test(event.target.tagName)) event.preventDefault();
      if (selected !== label) { selected = label; render(); }
    });
    trigger.addEventListener('click', function () {
      if (openStudyPopover === wrap) { closeStudyPopover(false); return; }
      closeStudyPopover(false);
      openStudyPopover = wrap;
      wrap.classList.add('is-open');
      pop.hidden = false;
      trigger.setAttribute('aria-expanded', 'true');
      render();
      wrap.__place();
    });
    wrap.querySelector('.nine-studies-close').addEventListener('click', function () { closeStudyPopover(true); });
    var head = wrap.querySelector('.nine-studies-head'), dragFrom = null;
    head.addEventListener('pointerdown', function (event) {
      if (event.button !== 0 || !event.isPrimary || event.target.closest('button')) return;
      if (global.matchMedia && global.matchMedia('(max-width: 720px)').matches) return;   // 모바일은 하단 시트 고정
      var r = pop.getBoundingClientRect();
      dragFrom = { x: event.clientX, y: event.clientY, left: r.left, top: r.top };
      head.setPointerCapture(event.pointerId);
      wrap.classList.add('is-dragging');
      event.preventDefault();
    });
    head.addEventListener('pointermove', function (event) {
      if (!dragFrom || !head.hasPointerCapture(event.pointerId)) return;
      moved = { left: dragFrom.left + event.clientX - dragFrom.x, top: dragFrom.top + event.clientY - dragFrom.y };
      wrap.__place();
    });
    function endDrag() { dragFrom = null; wrap.classList.remove('is-dragging'); }
    head.addEventListener('pointerup', endDrag);
    head.addEventListener('pointercancel', endDrag);
    head.addEventListener('dblclick', function () { moved = null; wrap.__place(); });   // 두 번 누르면 원래 자리
    return wrap;
  }
  if (global.document && global.document.addEventListener) {
    global.document.addEventListener('keydown', function (event) {
      if (event.key === 'Escape' && openStudyPopover) closeStudyPopover(true);
    });
    var placeOpen = function () { if (openStudyPopover) openStudyPopover.__place(); };
    global.addEventListener('resize', placeOpen);
    global.addEventListener('scroll', placeOpen, true);
  }
  function chartOptions(root, opts) {
    if (!root || !root.querySelectorAll) return;
    var details = opts && opts.details;
    root.querySelectorAll('.ff-chart-toggles, .ss-chart-studies').forEach(function (row) {
      var wrap = row.closest('.nine-chart-options') || buildStudyPopover(row);
      if (details) {
        Object.keys(details).forEach(function (k) { wrap.__details[k] = details[k]; });
        if (wrap.classList.contains('is-open')) wrap.__refresh();
      }
    });
  }
  /* 차트 라이브러리(Lightweight Charts) 공용 로더. chart-core.js 와 같은 약속(__nineChartLoads.lwc)을 써서
     화면 모듈 여러 개가 동시에 불러도 스크립트를 한 번만 받는다. 버전은 chart-core.js 의 LWC_URL 과 같아야 한다.
     LWC_SRI: 외부 CDN 파일이 바뀌거나 변조되면 브라우저가 실행을 거부한다(2026-12-23). 버전을 올리면 해시도 새로 계산한다. */
  var LWC_URL = 'https://unpkg.com/lightweight-charts@5.2.0/dist/lightweight-charts.standalone.production.js';
  var LWC_SRI = 'sha384-q1KYLSKHgBnW5tWYGGR8+6YV4/iPy31dILoF2I1OD7XiVUvHEp/TaxIQVmB0j3R2';
  function loadChartLibrary() {
    if (global.LightweightCharts) return Promise.resolve(global.LightweightCharts);
    var loads = global.__nineChartLoads = global.__nineChartLoads || {};
    if (loads.lwc) return loads.lwc;
    var existing = global.document.querySelector('script[src*="lightweight-charts"]');
    loads.lwc = new Promise(function (resolve, reject) {
      function inject() {
        var tag = global.document.createElement('script');
        tag.integrity = LWC_SRI; tag.crossOrigin = 'anonymous'; tag.src = LWC_URL; tag.async = true; tag.setAttribute('data-nine-chart', 'lwc');
        tag.onload = function () { resolve(global.LightweightCharts); };
        tag.onerror = function () { tag.remove(); loads.lwc = null; reject(new Error('차트 라이브러리 로드 실패')); };
        global.document.head.appendChild(tag);
      }
      function done() { global.LightweightCharts ? resolve(global.LightweightCharts) : inject(); }
      if (existing) {
        existing.addEventListener('load', done);
        existing.addEventListener('error', inject);
        if (global.LightweightCharts) done();
      } else inject();
    });
    return loads.lwc;
  }
  // 외부 피드의 링크가 javascript: 등 비-http(s) 스킴이면 빈 문자열(2026-11-07 모의진단).
  function safeUrl(url) { var v = String(url == null ? '' : url).trim(); return /^https?:\/\//i.test(v) ? v : ''; }
  function categoryBreadth(rates) {
    var counts = { up: 0, down: 0, flat: 0, missing: 0 };
    (rates || []).forEach(function (value) {
      if (value == null || String(value).trim() === '' || !isFinite(Number(value))) counts.missing++;
      else counts[Number(value) > 0 ? 'up' : Number(value) < 0 ? 'down' : 'flat']++;
    });
    var total = counts.up + counts.down + counts.flat;
    var label = '상승 ' + counts.up + ' · 하락 ' + counts.down + ' · 보합 ' + counts.flat + (counts.missing ? ' · 미확인 ' + counts.missing : '');
    return '<span class="nine-category-breadth"><span>' + label + '</span><span class="nine-breadth-bar" role="img" aria-label="' + label + '">'
      + ['up', 'flat', 'down'].map(function (key) { return '<i class="is-' + key + '" style="width:' + (total ? counts[key] / total * 100 : 0) + '%"></i>'; }).join('')
      + '</span></span>';
  }
  global.NineUI = { krxPrice: krxPrice, categoryBreadth: categoryBreadth, safeUrl: safeUrl, chartOptions: chartOptions, marketSessionLabel: marketSessionLabel, escapeHtml: escape, number: number, signedPercent: percent, spinner: spinner, state: state, sourceNote: sourceNote, chartFill: chartFill, chartOhlcFill: chartOhlcFill, loadStyle: loadStyle, loadKeywordCloud: loadKeywordCloud, loadNewsStocks: loadNewsStocks, persistPrefs: persistPrefs, loadChartLibrary: loadChartLibrary };
})(typeof window !== 'undefined' ? window : globalThis);
/* End NineUI */

/* NineAPI: domain routes and explicit fallbacks, separate from HTTP transport. */
(function (global) {
  'use strict';
  if (global.NineAPI) return;
  var VM = 'https://goodbyestar.cloud';
  var GAS = 'https://goodbyestar.cloud/gas';
  function unwrap(body) {
    if (!body || body.success === false || body.error) throw new Error('데이터 응답을 확인할 수 없습니다.');
    return body.data !== undefined ? body.data : body;
  }
  function data(url, options) { return global.NineHttp.json(url, options).then(unwrap); }
  function domain(path, legacy, validate, options) {
    options = options || {};
    var request = options.request || function (url) { return global.NineHttp.json(url, {timeoutMs: options.timeoutMs || 20000}); };
    function read(url) {
      return Promise.resolve().then(function () { return request(url); }).then(unwrap).then(function (body) {
        if (!validate(body)) throw new Error('데이터 형식이 일치하지 않습니다.');
        return body;
      });
    }
    return read(VM + path).catch(function (error) {
      if (!legacy || options.fallback === false) throw error;
      return read(GAS + legacy).then(function (body) {
        var fallback = Object.assign({}, body, {degraded: true, source: 'gas-vm-derived'});
        return fallback;
      });
    });
  }
  function chart(code, options) {
    code = encodeURIComponent(code);
    options = options || {};
    var integrated = options.market === 'UN';
    function validChart(body) {
      return Array.isArray(body.daily) && body.daily.length > 0 && body.daily.every(function (bar) {
        return bar.date && ['open', 'high', 'low', 'close'].every(function (key) {
          return bar[key] != null && isFinite(Number(bar[key]));
        }) && Number(bar.high) >= Number(bar.low);
      });
    }
    var path = '/flow-chart/' + code;
    return domain(path + (integrated ? '?market=UN' : ''), integrated ? null : '?action=flowChart&code=' + code, function (body) {
      return (!integrated || body.marketScope === 'UN') && validChart(body);
    }, options).catch(function (error) {
      if (!integrated || !options.allowKrxFallback || error.status === 401 || error.status === 403 || error.name === 'AbortError') throw error;
      return domain(path + '?market=KRX', null, function (body) {
        return (!body.marketScope || body.marketScope === 'KRX') && validChart(body);
      }, options).then(function (body) {
        return Object.assign({}, body, {marketScope:'KRX', integratedUnavailable:true, source:'krx-fallback'});
      });
    });
  }
  function strategy(options) {
    return domain('/strategy-scan', '?strategyScan=1', function (body) {
      return body.categories && typeof body.categories === 'object' && !Array.isArray(body.categories)
        && Object.prototype.hasOwnProperty.call(body, 'scannedAt');
    }, options).then(function (body) {
      if (body.classification && body.classification.version === 'familiar-v3') return body;
      // GAS fallback may still contain WICS grouping. Only regroup the display;
      // retain every candidate, numeric field and the calculation sector.
      return industryMap().catch(function () { return {}; }).then(function (mapping) {
        Object.keys(body.categories).forEach(function (key) {
          if (key === 'etfReturn' || /^etf_/.test(key)) return;
          var category = body.categories[key], grouped = {};
          Object.keys(category.sectors || {}).forEach(function (name) {
            ((category.sectors[name] || {}).matches || []).forEach(function (row) {
              var info = mapping[row.code] || {}, label = (info.tossIndustry && info.tossIndustry.industry) || info.industry || '업종 미확인';
              var copy = Object.assign({}, row, {calculationSector:row.calculationSector || row.sector || name, sector:label, industry:label});
              if (!grouped[label]) grouped[label] = {name:label, matches:[]};
              grouped[label].matches.push(copy);
            });
          });
          category.sectors = grouped;
          (category.nearMisses || []).forEach(function (row) {
            row.calculationSector = row.calculationSector || row.sector;
            var near = mapping[row.code] || {};
            row.sector = (near.tossIndustry && near.tossIndustry.industry) || near.industry || '업종 미확인';
          });
        });
        body.classification = {basis:'9Pay 사업분야', version:'familiar-v3', asOf:'2026-12-06'};
        return body;
      });
    });
  }
  var industryPromise = null;
  function industryMap() {
    if (global.KRICS_MAP && global.SITE_SECTOR_META && global.SITE_SECTOR_META.version === 'familiar-v3') return Promise.resolve(global.KRICS_MAP);
    if (industryPromise) return industryPromise;
    industryPromise = new Promise(function (resolve, reject) {
      var tag = document.createElement('script');
      tag.src = ((global.NineAsset && global.NineAsset.base) || 'https://goodbyestarwars.github.io/tistory-ticker/') + 'data/site-sector-map.js?v=familiar-v3';
      tag.async = true;
      tag.onload = function () { global.KRICS_MAP && global.SITE_SECTOR_META && global.SITE_SECTOR_META.version === 'familiar-v3' ? resolve(global.KRICS_MAP) : reject(new Error('공통 업종 분류 버전 불일치')); };
      tag.onerror = function () { reject(new Error('KRICS 분류 로드 실패')); };
      document.head.appendChild(tag);
    }).catch(function (error) { industryPromise = null; throw error; });
    return industryPromise;
  }
  function quotes(codes, options) {
    options = options || {};
    var ordered = [];
    (codes || []).forEach(function (code) {
      code = String(code).toUpperCase();
      if (!/^[0-9A-Z]{6}$/.test(code)) throw new Error('국내 종목 코드 형식이 올바르지 않습니다.');
      if (ordered.indexOf(code) < 0) ordered.push(code);
    });
    var sorted = ordered.slice().sort(), byCode = Object.create(null), request = options.request || global.NineHttp.json;
    var pending = Promise.resolve();
    for (var i = 0; i < sorted.length; i += 300) (function (batch) {
      pending = pending.then(function () {
        var path = '/domestic-quotes?codes=';
        if (batch.length > 30) {
          path = options.scope === 'market-atlas'
            ? '/domestic-quotes?scope=market-atlas&codes=' : '/sector-quotes?codes=';
        }
        function read(url) { return Promise.resolve().then(function () { return request(url); }).then(unwrap).then(function (body) {
          if (!Array.isArray(body)) throw new Error('국내 시세 형식이 올바르지 않습니다.');
          return body;
        }); }
        return read(VM + path + batch.join(',')).then(function (body) {
          return {body:body, fallback:false};
        }).catch(function (error) {
          if (options.fallback === false) throw error;
          return read(GAS + '?codes=' + batch.join(',')).then(function (body) { return {body:body, fallback:true}; });
        }).then(function (result) {
          result.body.forEach(function (row) {
            if (!row || batch.indexOf(row.code) < 0 || !isFinite(Number(row.price)) || Number(row.price) <= 0) return;
            if (!byCode[row.code]) byCode[row.code] = Object.assign({}, row, {degraded:result.fallback, transportSource:result.fallback ? 'gas-proxy' : 'vm',
              dataDate:row.dataDate || null, timeBasis:'retrieval'});
          });
        });
      });
    })(sorted.slice(i, i + 300));
    return pending.then(function () { return ordered.map(function (code) { return byCode[code]; }).filter(Boolean); });
  }
  function usMarketBreadth() { return data(VM + '/us-market-breadth', {timeoutMs: 25000}); }
  function marketParticipation(market) { return data(VM + '/market-participation?market=' + (market === 'us' ? 'us' : 'domestic'), {timeoutMs: 25000}); }
  function kisToolAccess() { return data(VM + '/kis-tool/access', {private:true, timeoutMs:8000, fetchOptions:{credentials:'include', cache:'no-store'}}); }
  function worldIndices() { return domain('/world-indices', null, function (body) { return body.source === 'KIS' && Array.isArray(body.items); }, {timeoutMs:12000, fallback:false}); }
  global.NineAPI = { worldIndices:worldIndices, industryMap:industryMap, kisToolAccess:kisToolAccess, marketParticipation: marketParticipation, usMarketBreadth: usMarketBreadth, vmUrl: VM, gasUrl: GAS, data: data, unwrap: unwrap, flowChart: chart, strategyScan: strategy, domesticQuotes:quotes,
    contracts:{domesticQuotes:{price:'KRW',volume:'shares',changeRate:'percent',time:'retrieval',maxBatch:300}} };
})(typeof window !== 'undefined' ? window : globalThis);
/* End NineAPI */

/* ──────────────────────────────────────────────────────────────────────────
   시장 시간 단일 기준 (2026-09-05)

   왜 여기 있나: skin.html은 티스토리 관리자에서만 고칠 수 있어 새 <script> 태그를
   추가할 수 없다. 이 파일은 skin.html이 skin-menu.js·skin-main.js보다 **먼저**
   defer로 부르는 유일한 공통 스크립트라, 여기 두면 모든 소비자가 자기 코드가 돌기
   전에 window.MarketHours를 확실히 볼 수 있다(주입 방식은 경쟁 조건이 생긴다).

   왜 만들었나: 같은 판정이 파일마다 다른 경계로 복제돼 있었다.
     미국 전환   skin-main 17:00 / home-widgets 20:30 / home-economic-news 17:00
     휴장 창     skin-main 토09:00~월09:00 / home-weekly-report 토07:00~월06:00
     현물 마감   quick-indices 15:30 / domestic-market-indicators 15:45
   토 07:00~09:00처럼 창이 어긋나는 구간에서 실제로 화면이 깨졌다(2026-09-04 휴장
   안내가 주간 리포트 아래로 밀린 건). 경계를 한 곳에만 둔다.

   기준 시간표(한국거래소 / KST):
     정규장(현물)      09:00 ~ 15:30
     장 시작 동시호가  08:30 ~ 09:00
     장 마감 동시호가  15:20 ~ 15:30   (정규장 안)
     시간외 종가 장전  08:30 ~ 08:40   (전일 종가로 거래)
     시간외 종가 장후  15:40 ~ 16:00   (당일 종가로 거래)
     애프터마켓        16:00 ~ 20:00   (접속매매. 2026-09-14 신설)
     대체거래소(NXT)   08:00 ~ 20:00   (08:00~08:30 구간은 화면에 '프리마켓'으로 쓴다)

   2026-09-14 거래소 제도 개편(토스증권 최선집행기준 개정 공지 2026-09-07):
     - KRX 애프터마켓 16:00~20:00 신설(접속매매)
     - 기존 시간외 단일가(16:00~18:00) 폐지
     - 시장경보·관리종목 등 일부 종목은 애프터마켓에서 제외된다. 여기는 시장
       전체의 세션만 다루고 종목을 구분하지 않으므로 그 예외는 반영하지 않는다.
     - NXT는 거래시간 변경이 없다(VI·거래정지 규칙만 바뀜) - 08:00~20:00 유지.
     화면 표기는 거래소 이름 대신 시간대 이름(프리마켓·정규장·시간외 종가·애프터마켓)을
     쓴다. 단 위 표의 어느 시간대에도 안 들어가는 15:30~15:40은 대체거래소만 열려 있어
     그때만 거래소 이름으로 적는다. **구간 경계는 이 표가 기준이다** - 2026-09-21 검토에서
     코드가 표와 어긋난 채(시간외 종가를 15:30~15:40, 애프터마켓을 15:40~) 배포돼 있었다.
     지수선물 정규장   09:00 ~ 15:45   (현물보다 15분 늦게 끝난다)
     지수선물 야간     18:00 ~ 익일 05:00

   미국(현지 ET → KST). 서머타임이면 한 시간씩 당겨진다:
     프리마켓 04:00~09:30 ET → EDT 17:00~22:30 / EST 18:00~23:30
     정규장   09:30~16:00 ET → EDT 22:30~05:00 / EST 23:30~06:00
     애프터   16:00~20:00 ET → EDT 05:00~09:00 / EST 06:00~10:00
   서머타임 여부는 규칙을 직접 갖지 않고 Intl로 실제 뉴욕 시각을 물어 판정한다.
   ────────────────────────────────────────────────────────────────────────── */
(function (global) {
  'use strict';
  if (global.MarketHours) return;

  var KST_OFFSET_MS = 9 * 60 * 60 * 1000;
  var M = function (h, m) { return h * 60 + (m || 0); };

  // 한국거래소 휴장일. js/domestic-market-indicators.js와 js/kospi-futures.js에
  // 따로 있던 표를 여기로 모았다. 해가 바뀌면 이 표만 갱신하면 된다.
  var KRX_HOLIDAYS = {
    '2026': {
      '20260101': 1, '20260216': 1, '20260217': 1, '20260218': 1,
      '20260301': 1, '20260302': 1, '20260501': 1, '20260505': 1,
      '20260525': 1, '20260603': 1, '20260606': 1, '20260717': 1,
      '20260815': 1, '20260817': 1, '20260924': 1, '20260925': 1,
      '20260926': 1, '20261003': 1, '20261005': 1, '20261009': 1,
      '20261225': 1, '20261231': 1
    },
    // 2026-12-02 사용자 지시: 2027년 공휴일·대체공휴일(행정안전부 기준, 노동절·제헌절 대체 첫 적용)과 연말 휴장.
    // 한국거래소의 2027년 휴장일 공식 공고가 나오면 대조한다.
    '2027': {
      '20270101': 1, '20270206': 1, '20270207': 1, '20270208': 1,
      '20270209': 1, '20270301': 1, '20270501': 1, '20270503': 1,
      '20270505': 1, '20270513': 1, '20270606': 1, '20270717': 1,
      '20270719': 1, '20270815': 1, '20270816': 1, '20270914': 1,
      '20270915': 1, '20270916': 1, '20271003': 1, '20271004': 1,
      '20271009': 1, '20271011': 1, '20271225': 1, '20271227': 1,
      '20271231': 1
    }
  };

  // 달력에 쓰는 한국 휴일 이름. public=true는 관공서 공휴일(빨간 날), false는 거래소만 쉬는 날.
  var KR_HOLIDAY_NAMES = {
    '2026-01-01': ['신정', true],
    '2026-02-16': ['설날 연휴', true],
    '2026-02-17': ['설날', true],
    '2026-02-18': ['설날 연휴', true],
    '2026-03-01': ['삼일절', true],
    '2026-03-02': ['대체공휴일(삼일절)', true],
    '2026-05-01': ['노동절', true],
    '2026-05-05': ['어린이날', true],
    '2026-05-24': ['부처님오신날', true],
    '2026-05-25': ['대체공휴일(부처님오신날)', true],
    '2026-06-03': ['전국동시지방선거', true],
    '2026-06-06': ['현충일', true],
    '2026-07-17': ['제헌절', true],
    '2026-08-15': ['광복절', true],
    '2026-08-17': ['대체공휴일(광복절)', true],
    '2026-09-24': ['추석 연휴', true],
    '2026-09-25': ['추석', true],
    '2026-09-26': ['추석 연휴', true],
    '2026-10-03': ['개천절', true],
    '2026-10-05': ['대체공휴일(개천절)', true],
    '2026-10-09': ['한글날', true],
    '2026-12-25': ['성탄절', true],
    '2027-01-01': ['신정', true],
    '2027-02-06': ['설날 연휴', true],
    '2027-02-07': ['설날', true],
    '2027-02-08': ['설날 연휴', true],
    '2027-02-09': ['대체공휴일(설날)', true],
    '2027-03-01': ['삼일절', true],
    '2027-05-01': ['노동절', true],
    '2027-05-03': ['대체공휴일(노동절)', true],
    '2027-05-05': ['어린이날', true],
    '2027-05-13': ['부처님오신날', true],
    '2027-06-06': ['현충일', true],
    '2027-07-17': ['제헌절', true],
    '2027-07-19': ['대체공휴일(제헌절)', true],
    '2027-08-15': ['광복절', true],
    '2027-08-16': ['대체공휴일(광복절)', true],
    '2027-09-14': ['추석 연휴', true],
    '2027-09-15': ['추석', true],
    '2027-09-16': ['추석 연휴', true],
    '2027-10-03': ['개천절', true],
    '2027-10-04': ['대체공휴일(개천절)', true],
    '2027-10-09': ['한글날', true],
    '2027-10-11': ['대체공휴일(한글날)', true],
    '2027-12-25': ['성탄절', true],
    '2027-12-27': ['대체공휴일(성탄절)', true],
    '2026-12-31': ['연말 휴장', false],
    '2027-12-31': ['연말 휴장', false]
  };

  // Date.now()는 방문자 위치와 무관하게 항상 UTC epoch ms라서, 9시간을 더하면
  // 방문자 시간대와 상관없이 정확한 KST가 나온다(기존 파일들과 같은 기법).
  function kst(date) {
    var t = date ? (date.getTime ? date.getTime() : Number(date)) : Date.now();
    var d = new Date(t + KST_OFFSET_MS);
    var y = d.getUTCFullYear();
    var mo = String(d.getUTCMonth() + 1);
    var da = String(d.getUTCDate());
    return {
      year: y,
      day: d.getUTCDay(),                                   // 0=일 ... 6=토
      minutes: d.getUTCHours() * 60 + d.getUTCMinutes(),
      dateKey: String(y) + (mo.length < 2 ? '0' : '') + mo + (da.length < 2 ? '0' : '') + da
    };
  }

  function isKrHoliday(date) {
    var k = kst(date);
    if (k.day === 0 || k.day === 6) return true;
    var year = KRX_HOLIDAYS[String(k.year)];
    return !!(year && year[k.dateKey]);
  }

  function isKrTradingDay(date) { return !isKrHoliday(date); }

  // The countdown must never assume weekdays are trading days outside the maintained calendar.
  function nextKrRegularOpen(date) {
    var now = date ? date.getTime() : Date.now();
    var k = kst(new Date(now));
    var day = Date.UTC(k.year, Number(k.dateKey.slice(4, 6)) - 1, Number(k.dateKey.slice(6)));
    for (var i = 0; i < 370; i++) {
      var open = day + i * 86400000; // 09:00 KST is 00:00 UTC.
      if (open <= now) continue;
      var candidate = new Date(open);
      if (!KRX_HOLIDAYS[String(kst(candidate).year)]) return null;
      if (isKrTradingDay(candidate)) return candidate;
    }
    return null;
  }

  /* 현물 세션. 화면에는 프리마켓·정규장·애프터마켓처럼 시간대 이름을 쓴다.
     거래소별 동시호가·시간외 종가 같은 겹치는 제도는 별도 플래그로 함께 돌려준다. */
  function krCash(date) {
    var k = kst(date);
    var m = k.minutes;
    var nxtOpen = !isKrHoliday(date) && m >= M(8) && m < M(20);
    var out = {
      phase: 'closed', open: false, label: '휴장',
      closeAuction: false, preClosePrice: false, nxtOpen: nxtOpen
    };
    if (isKrHoliday(date)) return out;
    out.closeAuction = m >= M(15, 20) && m < M(15, 30);
    out.preClosePrice = m >= M(8, 30) && m < M(8, 40);
    if (m >= M(9) && m < M(15, 30)) {
      out.phase = 'regular'; out.open = true;
      out.label = out.closeAuction ? '마감 동시호가' : '정규장';
    } else if (m >= M(8, 30) && m < M(9)) {
      out.phase = 'preAuction'; out.label = '장 시작 동시호가';
    } else if (m >= M(15, 40) && m < M(16)) {
      out.phase = 'afterClose'; out.label = '시간외 종가';
    } else if (m >= M(16) && m < M(20)) {
      // 2026-09-14 개편: 시간외 단일가(16:00~18:00, phase 'singlePrice')가 폐지되고
      // 애프터마켓 접속매매 16:00~20:00이 들어섰다.
      out.phase = 'after'; out.label = '애프터마켓';
    } else if (m >= M(8) && m < M(8, 30)) {
      out.phase = 'pre'; out.label = '프리마켓';
    } else if (nxtOpen) {
      // 15:30~15:40은 정규장이 끝나고 시간외 종가(15:40~)가 아직 안 열린 틈이라
      // 대체거래소만 거래된다. 시간대 이름이 없는 구간이라 여기만 거래소 이름을 쓴다.
      out.phase = 'nxt'; out.label = '대체거래소 거래';
    } else {
      out.label = '장 마감';
    }
    return out;
  }

  /* 지수선물. 정규장은 08:45~15:45, 야간 세션은 18:00에 열려 다음 날 06:00에 닫힌다.
     00:00~06:00은 전날 저녁에 시작한 세션이므로 휴장 판정도 전날 기준으로 한다.

     2026-12-01 정정: 한국거래소가 직접 운영하는 야간 파생상품시장(2025-06-09 개설)은
     18:00~익일 06:00이다(유렉스 연계 시절은 05:00). 2026-09-05에 05:00으로 바꾼 것은
     예전 연계 시간이었고, 05:00~06:00 실제 거래를 '장 마감'으로 보였다. 정규장 시작도
     실제 첫 분봉(08:45)과 서버 세션(home_session_chart·선물 수급 관측 08:45)에 맞췄다.
     장기 연휴 전날 야간 휴장은 거래소가 그때그때 공지하므로 여기 규칙에 없다. */
  function krFutures(date) {
    var k = kst(date);
    var m = k.minutes;
    if (m < M(6)) {
      var prev = new Date((date ? date.getTime() : Date.now()) - 24 * 60 * 60 * 1000);
      return isKrHoliday(prev)
        ? { phase: 'closed', open: false, label: '휴장' }
        : { phase: 'night', open: true, label: '야간선물' };
    }
    if (isKrHoliday(date)) return { phase: 'closed', open: false, label: '휴장' };
    if (m >= M(8, 45) && m < M(15, 45)) return { phase: 'regular', open: true, label: '정규장' };
    if (m >= M(18)) return { phase: 'night', open: true, label: '야간선물' };
    return { phase: 'closed', open: false, label: '장 마감' };
  }

  /* 야간선물 세션의 휴장 여부. 00:00~06:00은 전날 저녁에 시작한 세션이라 전날로
     판정한다. 소비자(skin-main.js·kospi-futures.js)가 각자 경계를 재지 않게 여기 둔다. */
  function isNightSessionHoliday(date) {
    var t = date ? (date.getTime ? date.getTime() : Number(date)) : Date.now();
    return kst(t).minutes < M(6)
      ? isKrHoliday(new Date(t - 24 * 60 * 60 * 1000))
      : isKrHoliday(new Date(t));
  }

  /* 뉴욕 증시 휴장일(NYSE). 2026-09-07 리포트: 노동절인데 휴장으로 안 나왔다 -
     여기 표가 아예 없어서 주말만 걸러지고 있었다.

     **뉴욕 현지 날짜** 기준이다(KST가 아니다). 한국 시각으로는 이미 다음 날이어도
     뉴욕이 아직 그날이면 휴장이다.

     이 표는 매년 갱신해야 한다 - 부활절에 따라 움직이는 성금요일, 주말에 걸리면
     앞뒤로 옮겨지는 독립기념일·성탄절 때문에 규칙만으로는 못 만든다.
     (2026: 7/4가 토요일이라 7/3 금요일로 앞당겨 휴장) */
  // 2026-12-02: 2027년(NYSE 공고: 성금요일 3/26, 준틴스 6/18, 독립기념일 7/5, 성탄절 12/24 대체)을 더했다.
  // 이름은 옛 변수명을 유지한다(여러 해가 함께 들어 있다).
  var US_HOLIDAYS_2026 = {
    '2026-01-01': '신정',
    '2026-01-19': '마틴 루터 킹 데이',
    '2026-02-16': '대통령의 날',
    '2026-04-03': '성금요일',
    '2026-05-25': '메모리얼 데이',
    '2026-06-19': '준틴스',
    '2026-07-03': '독립기념일(7/4 대체)',
    '2026-09-07': '노동절',
    '2026-11-26': '추수감사절',
    '2026-12-25': '성탄절',
    '2027-01-01': '신정',
    '2027-01-18': '마틴 루터 킹 데이',
    '2027-02-15': '대통령의 날',
    '2027-03-26': '성금요일',
    '2027-05-31': '메모리얼 데이',
    '2027-06-18': '준틴스(6/19 대체)',
    '2027-07-05': '독립기념일(7/4 대체)',
    '2027-09-06': '노동절',
    '2027-11-25': '추수감사절',
    '2027-12-24': '성탄절(12/25 대체)'
  };
  var US_HOLIDAY_YEARS = { '2026': 1, '2027': 1 };

  /* 조기 마감일(정규장이 13:00 ET에 끝난다). 휴장은 아니라 별도 표다. */
  var US_EARLY_CLOSE_2026 = {
    '2026-11-27': 1,  // 추수감사절 다음 날
    '2026-12-24': 1,  // 크리스마스 이브
    '2027-11-26': 1   // 추수감사절 다음 날(2027 크리스마스 이브 12/24는 휴장)
  };

  /* 뉴욕 현지 시각. 서머타임 규칙을 직접 갖지 않고 Intl에 묻는다. */
  function nyClock(date) {
    var parts = new Intl.DateTimeFormat('en-US', {
      timeZone: 'America/New_York', weekday: 'short',
      year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', hour12: false, timeZoneName: 'short'
    }).formatToParts(date || new Date()).reduce(function (acc, part) {
      acc[part.type] = part.value; return acc;
    }, {});
    var hour = Number(parts.hour);
    if (hour === 24) hour = 0;                              // 자정을 24로 주는 엔진 대응
    return {
      weekday: parts.weekday,
      // 뉴욕 현지 날짜. 휴장일 판정은 반드시 이 값으로 한다(KST 날짜가 아니다).
      dateKey: parts.year + '-' + parts.month + '-' + parts.day,
      minutes: hour * 60 + Number(parts.minute),
      dst: /EDT|GMT-4|GMT-04|UTC-4|UTC-04/.test(String(parts.timeZoneName || ''))
    };
  }

  /* 뉴욕 현지 날짜가 휴장일인지. 표에 없는 해는 주말만 걸러진다(보수적으로 false). */
  function isUsHoliday(date) {
    var clock;
    try { clock = nyClock(date); } catch (error) { return false; }
    return !!US_HOLIDAYS_2026[clock.dateKey];
  }

  // Intl의 timeZone을 못 쓰는 구형 WebView 폴백. 미국 서머타임은 3월 둘째 일요일 02:00 EST(07:00Z)
  // 부터 11월 첫째 일요일 02:00 EDT(06:00Z)까지다. 예전에는 월·일자만 보고 "3월 8일부터, 11월 7일까지"로
  // 어림해서 3월 8~13일·11월 2~7일에 틀렸다(2026: 11/1 종료인데 11/2~7에 서머타임으로 판정).
  function usDstFallback(date) {
    var d = date ? new Date(date.getTime()) : new Date();
    var year = d.getUTCFullYear();
    function nthSunday(month, n) {
      var firstDow = new Date(Date.UTC(year, month, 1)).getUTCDay();
      return 1 + (7 - firstDow) % 7 + (n - 1) * 7;
    }
    var start = Date.UTC(year, 2, nthSunday(2, 2), 7);
    var end = Date.UTC(year, 10, nthSunday(10, 1), 6);
    return d.getTime() >= start && d.getTime() < end;
  }

  function us(date) {
    var clock;
    try {
      clock = nyClock(date);
    } catch (error) {
      clock = null;
    }
    var dst = clock ? clock.dst : usDstFallback(date);
    var windows = dst
      ? { night: '10:00~16:55', maintenance: '09:00~10:00', pre: '17:00~22:30', regular: '22:30~05:00', after: '05:00~09:00' }
      : { night: '11:00~17:55', maintenance: '10:00~11:00', pre: '18:00~23:30', regular: '23:30~06:00', after: '06:00~10:00' };
    // open keeps its existing regular-session contract (breadth/index calculations).
    var out = { phase: 'closed', open: false, trading: false, label: '휴장', dst: dst, kst: windows };
    if (!clock) { out.label = '상태 확인 중'; out.phase = 'unknown'; return out; }
    var expanded = clock.dateKey > '2026-12-06' || (clock.dateKey === '2026-12-06' && clock.minutes >= M(21));
    var nextDay = new Date(clock.dateKey + 'T12:00:00Z');
    nextDay.setUTCDate(nextDay.getUTCDate() + 1);
    var nextKey = nextDay.toISOString().slice(0, 10);
    var nextTrades = nextDay.getUTCDay() !== 0 && nextDay.getUTCDay() !== 6 && !US_HOLIDAYS_2026[nextKey];
    function transition(minute, tomorrow) {
      out.nextTransitionAt = new Date(Date.parse(clock.dateKey + 'T00:00:00Z')
        + ((tomorrow ? 1440 : 0) + minute + (dst ? 240 : 300)) * 60000).toISOString();
    }
    if (expanded && clock.minutes >= M(21)) {
      if (nextTrades) { out.phase = 'night'; out.trading = true; out.label = '야간 거래'; out.tradeDate = nextKey; transition(M(3,55), true); }
      return out;
    }
    if (clock.weekday === 'Sat' || clock.weekday === 'Sun') return out;
    if (US_HOLIDAYS_2026[clock.dateKey]) { out.holiday = true; return out; }
    out.tradeDate = clock.dateKey;
    // Nasdaq issuer FAQ: five-minute handoff at 03:55--04:00 ET.
    if (expanded && clock.minutes >= M(3, 55) && clock.minutes < M(4)) {
      out.phase = 'handoff'; transition(M(4)); out.label = '세션 전환 중 · ' + (dst ? '17:00' : '18:00') + ' 프리마켓 재개'; return out;
    }
    if (expanded && clock.minutes < M(4)) {
      out.phase = 'night'; out.trading = true; out.label = '야간 거래'; transition(M(3,55)); return out;
    }
    if (expanded && clock.minutes >= M(20) && nextTrades) {
      out.phase = 'maintenance'; transition(M(21)); out.label = '거래소 정기 점검 · ' + (dst ? '10:00' : '11:00') + ' 재개'; return out;
    }
    // 조기 마감일은 정규장이 13:00 ET에 끝나고 애프터마켓도 17:00에 닫힌다.
    var earlyClose = !!US_EARLY_CLOSE_2026[clock.dateKey];
    var closeMinute = earlyClose ? M(13) : M(16);
    var afterEnd = earlyClose ? M(17) : M(20);
    out.earlyClose = earlyClose;
    var m = clock.minutes;
    if (m >= M(9, 30) && m < closeMinute) {
      out.phase = 'regular'; out.open = true;
      out.label = earlyClose ? '정규장(조기 마감)' : '정규장';
    } else if (m >= M(4) && m < M(9, 30)) { out.phase = 'pre'; out.label = '프리마켓'; }
    else if (m >= closeMinute && m < afterEnd) { out.phase = 'after'; out.label = '애프터마켓'; }
    else { out.label = '장 마감'; }
    out.trading = /^(pre|regular|after)$/.test(out.phase);
    if (expanded && out.trading) transition(out.phase === 'pre' ? M(9,30) : out.phase === 'regular' ? closeMinute : afterEnd);
    return out;
  }

  /* 미국 프리마켓이 열리는 KST 시각. 홈이 미국 화면으로 넘어가는 기준이다.
     서머타임이면 17:00, 표준시면 18:00 - 예전엔 17:00으로 박혀 있어 겨울에는
     한 시간 일찍 미국 화면으로 넘어갔다. */
  function usPreOpenKstMinutes(date) { return us(date).dst ? M(17) : M(18); }
  /* 금요일 애프터마켓이 끝나 주말 휴장이 시작되는 토요일 KST 시각(09:00 / 10:00). */
  function weekendStartKstMinutes(date) { return us(date).dst ? M(9) : M(10); }

  /* 주말 휴장 창: 토요일 미국 애프터마켓 종료 ~ 월요일 홈 국내 화면 시작(06:00). */
  function isWeekendClosed(date) {
    var k = kst(date);
    if (k.day === 6) return k.minutes >= weekendStartKstMinutes(date);
    if (k.day === 0) return true;
    if (k.day === 1) return k.minutes < HOME_MONDAY_START_KST_MINUTES;
    return false;
  }

  // Rest banners include both markets' extended sessions, not just the KRX close.
  // Keep homeMarket's existing automatic tab selection independent of this display contract.
  function restOverview(date) {
    var now = date || new Date(), k = kst(now), american = us(now);
    var active = krCash(now).phase !== 'closed' || krFutures(now).open
      || american.trading;
    var closed = !active && american.phase !== 'unknown' && !!KRX_HOLIDAYS[String(k.year)]
      && (isWeekendClosed(now) || isKrHoliday(now) || isUsHoliday(now));
    if (!closed) return {closed: false, next: null, market: ''};
    var candidates = [], day = Date.UTC(k.year, Number(k.dateKey.slice(4,6)) - 1, Number(k.dateKey.slice(6)));
    for (var i = 0; i < 14; i++) {
      var kr = new Date(day + i * 86400000 - 3600000); // NXT/국내 프리마켓 08:00 KST
      if (kr > now && KRX_HOLIDAYS[String(kst(kr).year)] && isKrTradingDay(kr)) {
        candidates.push({next: kr, market: '국내 프리마켓'}); break;
      }
    }
    for (var j = 0; j < 14; j++) {
      var utcDay = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + j);
      var clock = nyClock(new Date(utcDay + 12 * 3600000));
      if (!US_HOLIDAY_YEARS[clock.dateKey.slice(0,4)]) break; // Unknown holiday year: do not invent an opening.
      var open = new Date(utcDay + (clock.dst ? 8 : 9) * 3600000); // 04:00 New York before 23/5 launch
      var expanded = clock.dateKey >= '2026-12-07';
      if (expanded) open = new Date(open.getTime() - 7 * 3600000); // 21:00 previous NY day
      if (open > now && clock.weekday !== 'Sat' && clock.weekday !== 'Sun' && !US_HOLIDAYS_2026[clock.dateKey]) {
        candidates.push({next: open, market: expanded ? '미국 야간 거래' : '미국 프리마켓'}); break;
      }
    }
    candidates.sort(function (a,b) { return a.next - b.next; });
    return {closed: true, next: candidates.length ? candidates[0].next : null, market: candidates.length ? candidates[0].market : ''};
  }

  /* 클렌징 타임(2026-12-10 사용자 지정). 전날 값을 '오늘 값'처럼 보이지 않게 화면에서 비우는 시간대다.
     데이터·캐시는 지우지 않고 표시만 바꾼다(소비자: skin-main 홈 대시보드, market-temp 새벽 브리핑).
       kr  국내 거래일 06:00(야간선물 세션 종료) ~ 09:00 정규장. 주간선물은 08:45 개장부터 다시 보인다.
       us  거래소 정기 점검 1시간(20:00~21:00 ET = KST 10:00~11:00, 서머타임 09:00~10:00).
           23/5 거래에서 거래일이 바뀌는 유일한 빈 시간이라 이 시각을 쓴다. 판정은 us().phase가 한다.
     주말·공휴일·휴장 표가 없는 해는 초기화하지 않는다(기존 휴장 화면이 담당). */
  var KR_CLEANSE_START_KST_MINUTES = M(6);
  function cleansing(date) {
    var now = date || new Date(), k = kst(now), out = { kr: null, us: null };
    if (KRX_HOLIDAYS[String(k.year)] && isKrTradingDay(now)
        && k.minutes >= KR_CLEANSE_START_KST_MINUTES && k.minutes < M(9)) {
      out.kr = { since: '06:00', until: '09:00', futuresOpen: k.minutes >= M(8, 45),
        label: '06:00 초기화 · 09:00 개장 대기' };
    }
    var american = us(now);
    if (american.phase === 'maintenance') {
      var since = american.dst ? '09:00' : '10:00', until = american.dst ? '10:00' : '11:00';
      out.us = { since: since, until: until, label: since + ' 초기화 · ' + until + ' 재개' };
    }
    return out;
  }

  /* 홈 자동 전환 시각(KST). 2026-11-23 사용자 지정:
     월요일 휴장→국내 화면은 06:00, 화~금 US→국내 화면은 07:00(2026-12-02 사용자 지정, 이전 08:00),
     국내→미국 화면은 21:00. 화면 선택 시각은 거래소 개장 시각과 다르다. */
  var HOME_US_SWITCH_KST_MINUTES = M(21);
  var HOME_DOMESTIC_START_KST_MINUTES = M(7);
  var HOME_MONDAY_START_KST_MINUTES = M(6);

  /* 홈이 어느 시장 화면을 보여줄지. 이 함수가 유일한 기준이다(VM main.py
     _economic_news_market()이 같은 시각을 쓴다). */
  function homeMarket(date) {
    if (isWeekendClosed(date)) return 'closed';
    var k = kst(date);
    // 토요일은 국내 화면으로 자동 전환하지 않는다. 미국 금요일 애프터마켓 종료 뒤에는 휴장.
    var domesticStart = k.day === 1 ? HOME_MONDAY_START_KST_MINUTES : HOME_DOMESTIC_START_KST_MINUTES;
    var domesticWindow = k.day !== 6
      && k.minutes >= domesticStart && k.minutes < HOME_US_SWITCH_KST_MINUTES;
    // 한국 공휴일에는 국내 화면 대신 휴장 지면을 보여준다. 미국 세션은 별도로 유지한다.
    if (domesticWindow && isKrHoliday(date)) return (date || new Date()).getTime() >= Date.parse('2026-12-07T02:00:00Z') && us(date).trading ? 'us' : 'closed';
    return domesticWindow ? 'domestic' : 'us';
  }

  /* 국내 시세가 어느 시간대·거래소의 값인지 화면 문구로 돌려준다(2026-11-04).
     시계만으로 "애프터마켓 시세"라고 말하지 않는다. 공급자가 세션을 알려 준 경우
     (VM /domestic-quotes의 market_state·price_session, 네이버 nxtOverMarketPriceInfo 근거)만
     프리마켓·애프터마켓을 쓰고, 근거가 없으면 시계로 판정 가능한 정규장·마감·휴장만 말한다.
     거래소는 quote.exchange가 UN/KRX+NXT(통합)·NX/NXT·J/KRX로 확인될 때만 붙이고, 네이버 NXT
     시간외 값(price_session)은 NXT 단독으로 적는다. 확인되지 않으면 거래소를 쓰지 않는다.
     등락률 값은 건드리지 않는다. 표시 문구만 만든다. */
  function krQuoteSession(quote, date) {
    quote = quote || {};
    var cash = krCash(date);
    var state = quote.market_state || quote.marketState || '';
    var ex = String(quote.exchange || '').toUpperCase();
    var exchange = quote.price_session ? 'NXT'
      : (ex === 'UN' || ex === 'KRX+NXT') ? '통합시세'
      : (ex === 'NX' || ex === 'NXT') ? 'NXT'
      : (ex === 'J' || ex === 'KRX') ? 'KRX' : '';
    var label;
    if (cash.phase === 'closed' && cash.label === '휴장') label = '휴장';
    else if (state === 'regular') label = cash.phase === 'regular' ? cash.label : '정규장';
    else if (state === 'pre') label = '프리마켓' + (exchange ? ' · ' + exchange : '');
    else if (state === 'post') label = '애프터마켓' + (exchange ? ' · ' + exchange : '');
    else if (state === 'closed') {
      // 공급자가 닫힘이라고 했다. 20:00 전이면 시세만 못 받은 것이라 마감과 구분한다.
      var m = kst(date).minutes;
      label = m >= M(8) && m < M(20) && cash.phase !== 'regular' ? '시간외 시세 미수신 · 마지막 시세' : '장 마감';
    } else if (cash.phase === 'regular') label = cash.label;
    else if (cash.phase === 'closed') label = '장 마감';
    // 시세 근거 없이 시간대만 안내하는 화면(홈 종목판 제목): 거래 중이라고 단정하지 않는다.
    else if (quote.clockOnly) label = cash.label + ' 시간대';
    else label = '시세 세션 확인 중';
    return { label: label, exchange: exchange, phase: cash.phase };
  }

  // 달력용(2026-12-02): 'YYYY-MM-DD' 날짜의 휴일 이름. 표에 없는 날·해는 null(추정하지 않는다).
  function krHolidayInfo(key) {
    var row = KR_HOLIDAY_NAMES[String(key || '')];
    if (!row) return null;
    var compact = String(key).replace(/-/g, '');
    var year = KRX_HOLIDAYS[compact.slice(0, 4)];
    return { name: row[0], publicHoliday: row[1], marketClosed: !!(year && year[compact]) };
  }
  function usHolidayName(key) {
    var name = US_HOLIDAYS_2026[String(key || '')];
    return typeof name === 'string' ? name : null;
  }

  global.MarketHours = {
    KST_OFFSET_MS: KST_OFFSET_MS,
    krHolidayInfo: krHolidayInfo,
    usHolidayName: usHolidayName,
    kst: kst,
    isKrHoliday: isKrHoliday,
    isKrTradingDay: isKrTradingDay,
    nextKrRegularOpen: nextKrRegularOpen,
    isNightSessionHoliday: isNightSessionHoliday,
    isUsHoliday: isUsHoliday,
    krCash: krCash,
    krFutures: krFutures,
    krQuoteSession: krQuoteSession,
    us: us,
    usPreOpenKstMinutes: usPreOpenKstMinutes,
    weekendStartKstMinutes: weekendStartKstMinutes,
    isWeekendClosed: isWeekendClosed,
    restOverview: restOverview,
    cleansing: cleansing,
    homeMarket: homeMarket
  };
})(window);

/* ───────────────────────────────────────────────────────────
   갱신·기준 시각 표기 단일 규칙 (2026-10-23)
   왜 여기 있나: 화면마다 "시황 2026-10-23 오전 07:54:56 기준", "업데이트 오전 08:24",
   "갱신 10:32:11", "ISO 문자열 그대로"처럼 제각각이었다. 표기는 이 한 곳에서만 만든다.
   규칙(KST):
     수집·갱신 시각  → "업데이트 10.23 오전 08:25"  (날짜 항상 표기, 초 없음)
     기준일(날짜만)   → "10.22 기준"
     마감 기준일      → "10.22 마감 기준"
   값(타임스탬프·기준일)은 바꾸지 않고 **보이는 문구만** 만든다. 수집 시각 / 기준일 / 마감
   시점은 의미가 달라 서로 대신 쓰지 않는다. 시각 숫자를 못 읽으면 빈 문자열을 돌려주니
   호출부가 원래 문구를 그대로 둔다(없는 시각을 만들지 않는다).
   스타일은 css/ui-system.css 의 .nt-stamp(12px, 보조 글자색)를 쓴다.
   ─────────────────────────────────────────────────────────── */
(function (global) {
  'use strict';
  if (global.NineTime) return;

  function parse(value) {
    if (value == null || value === '') return null;
    if (value instanceof Date) return isNaN(value.getTime()) ? null : value;
    if (typeof value === 'number') {
      var ms = value < 1e11 ? value * 1000 : value;
      var byNumber = new Date(ms);
      return isNaN(byNumber.getTime()) ? null : byNumber;
    }
    var text = String(value).trim();
    if (!text) return null;
    // 시간대 표기가 없는 'YYYY-MM-DD HH:MM(:SS)'·'YYYY-MM-DDTHH:MM'은 KST로 읽는다.
    var m = text.match(/^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2})(?::(\d{2}))?)?$/);
    if (m) {
      var iso = m[1] + '-' + m[2] + '-' + m[3] + 'T' + (m[4] || '00') + ':' + (m[5] || '00') + ':' + (m[6] || '00') + '+09:00';
      var kstDate = new Date(iso);
      return isNaN(kstDate.getTime()) ? null : kstDate;
    }
    var parsed = new Date(text);
    return isNaN(parsed.getTime()) ? null : parsed;
  }

  function kstParts(date) {
    var map = {};
    new Intl.DateTimeFormat('ko-KR', {
      timeZone: 'Asia/Seoul', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: true
    }).formatToParts(date).forEach(function (part) { map[part.type] = part.value; });
    return map;
  }

  /* "10.23 오전 08:25" - 접두어 없는 날짜+시각 본문 */
  function dateTime(value) {
    var date = parse(value);
    if (!date) return '';
    var p = kstParts(date);
    return p.month + '.' + p.day + ' ' + p.dayPeriod + ' ' + p.hour + ':' + p.minute;
  }

  /* "업데이트 10.23 오전 08:25" */
  function updated(value) {
    var body = dateTime(value);
    return body ? '업데이트 ' + body : '';
  }

  /* 기준일(날짜만): 'YYYY-MM-DD'·'YYYYMMDD'·'YYYY.MM.DD'·'MM-DD' → "10.22" */
  function md(value) {
    if (value == null) return '';
    var text = String(value).trim();
    var full = text.match(/^\d{4}[-./]?(\d{2})[-./]?(\d{2})$/) || text.match(/^(\d{2})[-./](\d{2})$/);
    if (full) return full[1] + '.' + full[2];
    if (text.indexOf(':') < 0) return '';   // 날짜만 있는 다른 형식(연월 등)은 날짜로 추측하지 않는다
    var date = parse(value);
    if (!date) return '';
    var p = kstParts(date);
    return p.month + '.' + p.day;
  }

  /* "10.22 기준" / "10.22 마감 기준" */
  function asOf(value) { var d = md(value); return d ? d + ' 기준' : ''; }
  function closeAsOf(value) { var d = md(value); return d ? d + ' 마감 기준' : ''; }

  global.NineTime = {
    parse: parse,
    dateTime: dateTime,
    updated: updated,
    formatUpdated: updated,
    md: md,
    asOf: asOf,
    closeAsOf: closeAsOf
  };
})(window);

(function () {
  'use strict';

  var SHELL = {
    /* 모바일 드로어 오버레이 + 검색 오버레이 + 스크롤탑 버튼 (position:fixed라 DOM 위치 무관) */
    mobileOverlays:
      '<div class="mobile-overlay" id="mobileOverlay"></div>' +
      '<div class="mobile-search-overlay" id="mobileSearchOverlay">' +
        '<div class="mso-inner">' +
          '<input type="text" class="mso-input" id="msoInput" ' +
            'placeholder="검색어를 입력하세요..." ' +
            'onkeypress="if(event.keyCode==13){ var q=this.value.trim(); if(q){ location.href=\'/search/\'+encodeURIComponent(q); } }" />' +
          '<button class="mso-close-btn" id="msoCloseBtn" aria-label="검색 닫기">✕</button>' +
        '</div>' +
        '<p class="mso-hint">Enter 키를 눌러 검색하세요</p>' +
      '</div>' +
      '<button class="scroll-top-btn" id="scrollTopBtn" aria-label="맨 위로">' +
        '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.25" stroke-linecap="round" stroke-linejoin="round"><path d="m5 12 7-7 7 7"/><path d="M12 19V5"/></svg>' +
      '</button>',

    /* 모바일 드로어 헤더 (데스크탑에선 숨김) */
    drawerHeader:
      '<div class="drawer-header" style="display:none;">' +
        '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#94a3b8" stroke-width="2.25" stroke-linecap="round"><path d="M4 6h16"/><path d="M4 12h16"/><path d="M4 18h16"/></svg>' +
        '<span class="drawer-header-title">Navigation</span>' +
      '</div>',

    /* 세부 카테고리 서브 필터 바 - skin-main.js가 채움 */
    subFilterBar:
      '<div class="sub-filter-bar" id="subFilterBar" style="display:none;"></div>',

    /* 사이트 하단 푸터의 안내 링크 6종(이용약관/개인정보처리방침/오픈소스 라이선스/문의하기/릴리스 노트/사이트 이용방법).
       이용약관·개인정보처리방침·오픈소스 라이선스는 티스토리 페이지가 아니라 이 저장소의
       legal/*.html 정적 페이지로 연결(2026-07-22 신설) - git push만으로 내용 수정 가능,
       티스토리 페이지 수동 생성 불필요. 문의하기는 mailto.
       바깥 <footer class="site-footer"> 래퍼는 skin.html에 직접 있음(카피라이트에 티스토리
       태그가 섞여있어 그 부분만은 git으로 못 옮기고, 같은 줄에 두려면 래퍼를 공유해야 함) -
       이 mount는 그 안의 링크 nav 자리(id="shell-footerLinks")만 채운다. */
    footerLinks:
      '<nav class="site-footer-links" aria-label="서비스 정책 및 사이트 안내">' +
        '<a href="https://goodbyestarwars.github.io/tistory-ticker/legal/terms.html">서비스 이용약관</a>' +
        '<a href="https://goodbyestarwars.github.io/tistory-ticker/legal/privacy.html">개인정보처리방침</a>' +
        '<a href="https://goodbyestarwars.github.io/tistory-ticker/legal/opensource-license.html">오픈소스 라이선스</a>' +
        '<a href="mailto:goodbyestarwars@gmail.com">문의하기</a>' +
        '<a href="https://goodbyestarwars.github.io/tistory-ticker/release-notes.html">릴리스 노트</a>' +
        '<a class="site-footer-guide" href="https://goodbyestarwars.github.io/tistory-ticker/legal/guide.html">사이트 이용방법</a>' +
        // 2026-09-06 요청: 문의하기 옆 PC 화면 모드 전환(아래 wireViewMode 참고).
        '<button type="button" class="site-footer-viewmode" data-view-mode-toggle' +
        ' aria-pressed="false">PC 화면</button>' +
      '</nav>' +
      /* 2026-09-17 요청: 주식 이야기는 법적 고지·문의와 성격이 다른 읽을거리라 둘째 줄로
         내린다. 첫 줄은 약관·개인정보·오픈소스·문의하기·릴리스 노트·PC 화면과
         카피라이트(사이트 이용 방법)가 함께 선다. 줄 나눔은 style.css가 만든다 -
         카피라이트는 티스토리 태그 때문에 skin.html에 있어 DOM 순서를 못 바꾼다.
         2026-09-21 지시("릴리스 노트도 위로 올려, 주식 이야기 줄에는 매매에 도움되는 글을
         올릴꺼야"): 릴리스 노트는 사이트 안내라 첫 줄로 올리고, 둘째 줄은 매매에 도움되는
         읽을거리 전용으로 비워 둔다. 글이 늘면 여기에 추가한다(flex-wrap으로 줄바꿈된다).
         2026-09-22 지시("주식이야기에 더 하면 컨텐츠가 너무 커져서 보고 싶지 않아. 주식
         이야기 옆에 새롭게 만들어서"): 미국 주식 이야기·차트 이야기는 learn/index.html
         차례에 끼워 넣지 않고 별도 독립 페이지로 만들어, 이 줄에 "주식 이야기"와 나란히
         이어 붙인다(끼워 넣기가 아니라 옆에 추가).
         2026-09-22(2차) 요청("채권 이야기를 하나 추가하자"): 같은 방식으로 독립 페이지를
         하나 더 추가한다.
         2026-09-22(3차) 요청("코인이야기... 정리해서 하나 더 만들자"): 같은 방식으로
         한 번 더 추가한다.
         2026-09-22(4차) 요청(한국은행 「알기 쉬운 경제이야기」를 이 사이트 톤으로 재구성):
         같은 방식으로 한 번 더 추가한다.
         2026-10-04 요청("하단에 이야기 시리즈로 절세 이야기 넣자"): 같은 방식으로 맨 끝에 추가한다. */
      '<nav class="site-footer-links site-footer-learn" aria-label="경제이야기">' +
        '<div class="he-head learn-head"><div class="learn-intro he-head-copy"><span class="learn-eyebrow he-eyebrow">LEARN</span><h2><svg class="learn-library-icon" aria-hidden="true" focusable="false" xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" > <rect width="8" height="18" x="3" y="3" rx="1" /> <path d="M7 3v18" /> <path d="M20.4 18.9c.2.5-.1 1.1-.6 1.3l-1.9.7c-.5.2-1.1-.1-1.3-.6L11.1 5.1c-.2-.5.1-1.1.6-1.3l1.9-.7c.5-.2 1.1.1 1.3.6Z" /> </svg> 경제이야기 한눈에 보기</h2><p>주식·채권·환율부터 생활 속 경제까지, 궁금한 이야기를 골라 읽어보세요.</p></div>' +
        '<div class="learn-mobile-controls he-head-actions"><span class="learn-page-count he-page" aria-live="polite"></span><button type="button" class="he-round" data-learn-prev aria-label="이전 이야기">←</button><button type="button" class="he-round he-round--fill" data-learn-next aria-label="다음 이야기">→</button></div></div>' +
        '<div class="learn-card-area"><div class="learn-card-grid" tabindex="0" role="region" aria-label="이야기 카드">' +
        '<a class="learn-card" style="--lc-a:#fde8cf;--lc-b:#f8c9a0" href="https://goodbyestarwars.github.io/tistory-ticker/learn/index.html"><span class="learn-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 5v4"/><rect width="4" height="6" x="7" y="9" rx="1"/><path d="M9 15v2"/><path d="M17 3v2"/><rect width="4" height="8" x="15" y="5" rx="1"/><path d="M17 13v3"/><path d="M3 3v16a2 2 0 0 0 2 2h16"/></svg></span><i class="learn-arrow" aria-hidden="true">↗</i><b>주식 이야기</b><span class="learn-description">주문과 수급부터 시작해, 주식 투자의 기본을 차근차근 익혀요.</span><small>기초 7장</small></a>' +
        '<a class="learn-card" style="--lc-a:#e3ebff;--lc-b:#b9c9f7" href="https://goodbyestarwars.github.io/tistory-ticker/learn/us-market.html"><span class="learn-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="8"/><path d="M12 8l1.2 2.6 2.8.3-2.1 1.9.6 2.8-2.5-1.4-2.5 1.4.6-2.8L8 10.9l2.8-.3z"/></svg></span><i class="learn-arrow" aria-hidden="true">↗</i><b>미국 주식 이야기</b><span class="learn-description">거래시간과 미국 시장의 특징, 옵션이 주가에 미치는 영향을 살펴봐요.</span><small>프리마켓·0DTE</small></a>' +
        '<a class="learn-card" style="--lc-a:#fff3c2;--lc-b:#f5d97a" href="https://goodbyestarwars.github.io/tistory-ticker/learn/chart-patterns.html"><span class="learn-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 17l4.5-5 3.5 3 4-7 4 4"/><path d="M4 20h16"/></svg></span><i class="learn-arrow" aria-hidden="true">↗</i><b>차트 이야기</b><span class="learn-description">캔들·이동평균과 지지·저항으로 가격의 흐름을 읽어요.</span><small>정배열·패턴</small></a>' +
        '<a class="learn-card" style="--lc-a:#dcf3e6;--lc-b:#a8dcc0" href="https://goodbyestarwars.github.io/tistory-ticker/learn/bond-market.html"><span class="learn-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="6" y="4" width="12" height="16" rx="2"/><path d="M9 9h6M9 12.5h6M9 16h3.5"/></svg></span><i class="learn-arrow" aria-hidden="true">↗</i><b>채권 이야기</b><span class="learn-description">금리와 채권 가격의 관계, 장단기 금리 역전을 이해해요.</span><small>금리와 듀레이션</small></a>' +
        '<a class="learn-card" style="--lc-a:#ece3fb;--lc-b:#b49be8" href="https://goodbyestarwars.github.io/tistory-ticker/learn/crypto-market.html"><span class="learn-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="8"/><path d="M10 8v8M10 8h3a2 2 0 010 4h-3m0 0h3.4a2 2 0 010 4H10"/></svg></span><i class="learn-arrow" aria-hidden="true">↗</i><b>코인 이야기</b><span class="learn-description">거래소와 반감기, 가상자산 시장을 움직이는 구조를 알아봐요.</span><small>거래소·반감기</small></a>' +
        '<a class="learn-card" style="--lc-a:#d9f0fb;--lc-b:#a5d6ee" href="https://goodbyestarwars.github.io/tistory-ticker/learn/fx-market.html"><span class="learn-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m16 3 4 4-4 4"/><path d="M20 7H4"/><path d="m8 21-4-4 4-4"/><path d="M4 17h16"/></svg></span><i class="learn-arrow" aria-hidden="true">↗</i><b>환율 이야기</b><span class="learn-description">환율이 주식에 미치는 영향과 환전할 때 드는 비용을 살펴봐요.</span><small>환전 스프레드</small></a>' +
        '<a class="learn-card" style="--lc-a:#ece3fb;--lc-b:#cdb9f2" href="https://goodbyestarwars.github.io/tistory-ticker/learn/etf-market.html"><span class="learn-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m7.5 4.27 9 5.15"/><path d="M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z"/><path d="m3.3 7 8.7 5 8.7-5"/><path d="M12 22V12"/></svg></span><i class="learn-arrow" aria-hidden="true">↗</i><b>ETF 이야기</b><span class="learn-description">ETF의 구조와 비용, 실제 가치와 거래가격의 차이를 알아봐요.</span><small>NAV·괴리율</small></a>' +
        '<a class="learn-card" style="--lc-a:#fde3e6;--lc-b:#f3b5bd" href="https://goodbyestarwars.github.io/tistory-ticker/learn/hedge-fund.html"><span class="learn-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3l8 3v6c0 4.5-3.2 8-8 9-4.8-1-8-4.5-8-9V6z"/><path d="M9 12h6"/></svg></span><i class="learn-arrow" aria-hidden="true">↗</i><b>헤지펀드 이야기</b><span class="learn-description">헤지펀드의 롱숏·레버리지·수수료와 역사 속 사건을 알아봐요.</span><small>롱숏·2와 20</small></a>' +
        '<a class="learn-card" style="--lc-a:#e7e9ee;--lc-b:#c3c9d6" href="https://goodbyestarwars.github.io/tistory-ticker/learn/company-analysis.html"><span class="learn-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 22V4a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v18Z"/><path d="M6 12H4a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2h2"/><path d="M18 9h2a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-2"/><path d="M10 6h4"/><path d="M10 10h4"/><path d="M10 14h4"/><path d="M10 18h4"/></svg></span><i class="learn-arrow" aria-hidden="true">↗</i><b>기업분석 이야기</b><span class="learn-description">재무제표를 읽고 회사가 돈을 버는 방식과 위험을 확인해요.</span><small>재무제표 읽기</small></a>' +
        '<a class="learn-card" style="--lc-a:#e0f1d2;--lc-b:#b7dd96" href="https://goodbyestarwars.github.io/tistory-ticker/learn/economy-story.html"><span class="learn-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 3v16a2 2 0 0 0 2 2h16"/><path d="M18 17V9"/><path d="M13 17V5"/><path d="M8 17v-3"/></svg></span><i class="learn-arrow" aria-hidden="true">↗</i><b>경제 이야기</b><span class="learn-description">물가·금리·경기가 연결되는 원리를 쉬운 예로 이해해요.</span><small>기초 17장</small></a>' +
        '<a class="learn-card" style="--lc-a:#e6f3d6;--lc-b:#bfe09a" href="https://goodbyestarwars.github.io/tistory-ticker/learn/money-life.html"><span class="learn-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 11l8-7 8 7v9H4z"/><path d="M9 20v-6h6v6"/><path d="M12 8.2h.01"/></svg></span><i class="learn-arrow" aria-hidden="true">↗</i><b>살림 이야기</b><span class="learn-description">월급·대출·보험·전세·연금까지, 투자보다 앞에 있는 돈의 자리를 하나씩 잡아요.</span><small>월급부터 노후까지 5장</small></a>' +
        '<a class="learn-card" style="--lc-a:#d8f1ee;--lc-b:#a6d8d2" href="https://goodbyestarwars.github.io/tistory-ticker/learn/tax-story.html"><span class="learn-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 4h12v16l-2-1.4-2 1.4-2-1.4-2 1.4-2-1.4L6 20V4z"/><path d="M9.5 14.5l5-5M9.7 9.7h.01M14.3 14.3h.01"/></svg></span><i class="learn-arrow" aria-hidden="true">↗</i><b>절세 이야기</b><span class="learn-description">직장인·사업자의 연말정산부터 ISA·연금·상속까지 세금을 아끼는 길을 따라가요.</span><small>직장인·사업자</small></a>' +
        '<a class="learn-card" style="--lc-a:#e8e1fb;--lc-b:#c9bbf2" href="https://goodbyestarwars.github.io/tistory-ticker/learn/derivatives.html"><span class="learn-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 17V3m0 0L3 7m4-4 4 4"/><path d="M17 7v14m0 0 4-4m-4 4-4-4"/></svg></span><i class="learn-arrow" aria-hidden="true">↗</i><b>선물·옵션 이야기</b><span class="learn-description">선물 계약, 증거금, 만기와 롤오버, 옵션의 콜·풋과 그릭스, 헤지를 알아봐요.</span><small>증거금·그릭스</small></a>' +
        '<a class="learn-card" style="--lc-a:#dfeaf5;--lc-b:#b3cde8" href="https://goodbyestarwars.github.io/tistory-ticker/learn/industry-cycle.html"><span class="learn-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M19 5l-2 2M7 17l-2 2"/></svg></span><i class="learn-arrow" aria-hidden="true">↗</i><b>산업 사이클 이야기</b><span class="learn-description">반도체·조선·자동차·바이오·2차전지가 오르내리는 박자와 볼 숫자를 익혀요.</span><small>업종 박자</small></a>' +
        '<a class="learn-card" style="--lc-a:#fbefd0;--lc-b:#f1d58e" href="https://goodbyestarwars.github.io/tistory-ticker/learn/disclosure.html"><span class="learn-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 3h9l4 4v14H6z"/><path d="M14 3v5h5M9 12h6M9 16h6"/></svg></span><i class="learn-arrow" aria-hidden="true">↗</i><b>기업공시 이야기</b><span class="learn-description">IPO, CB·BW, 감자, 합병, 분할, 자사주, 상장폐지 공시를 읽어요.</span><small>공시 읽기</small></a>' +
        '<a class="learn-card" style="--lc-a:#fde6dc;--lc-b:#f5bba3" href="https://goodbyestarwars.github.io/tistory-ticker/learn/investor-psychology.html"><span class="learn-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 21s-7-4.5-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 11c0 5.5-7 10-7 10z"/></svg></span><i class="learn-arrow" aria-hidden="true">↗</i><b>투자심리 이야기</b><span class="learn-description">손실회피, 처분효과, 추격매수 같은 판단의 함정을 알아봐요.</span><small>손실회피</small></a>' +
        '<a class="learn-card" style="--lc-a:#d9f1f0;--lc-b:#a8dbd8" href="https://goodbyestarwars.github.io/tistory-ticker/learn/market-flow.html"><span class="learn-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 8h13l-3-3"/><path d="M21 16H8l3 3"/></svg></span><i class="learn-arrow" aria-hidden="true">↗</i><b>시장수급 이야기</b><span class="learn-description">외국인·기관의 매매, 프로그램 매매, 지수 리밸런싱의 자금 흐름을 따라가요.</span><small>프로그램매매</small></a>' +
        '<a class="learn-card" style="--lc-a:#eee3f6;--lc-b:#d2b9e6" href="https://goodbyestarwars.github.io/tistory-ticker/learn/asset-allocation.html"><span class="learn-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3a9 9 0 1 0 9 9h-9z"/><path d="M15 3.5A9 9 0 0 1 20.5 9H15z"/></svg></span><i class="learn-arrow" aria-hidden="true">↗</i><b>자산배분 이야기</b><span class="learn-description">주식·채권·현금·금을 섞는 이유와 리밸런싱을 가상 숫자로 이해해요.</span><small>분산·리밸런싱</small></a>' +
        '<a class="learn-card" style="--lc-a:#f3e6d2;--lc-b:#dfc197" href="https://goodbyestarwars.github.io/tistory-ticker/learn/commodity.html"><span class="learn-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3l8 4.5v9L12 21l-8-4.5v-9z"/><path d="M12 12l8-4.5M12 12v9M12 12L4 7.5"/></svg></span><i class="learn-arrow" aria-hidden="true">↗</i><b>원자재 이야기</b><span class="learn-description">금·원유·구리·곡물 가격과 콘탱고, 선물 ETF 롤오버 비용을 살펴봐요.</span><small>콘탱고·롤오버</small></a>' +
        '<a class="learn-card" style="--lc-a:#e4e8f0;--lc-b:#bcc5d8" href="https://goodbyestarwars.github.io/tistory-ticker/learn/backtest.html"><span class="learn-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 3h6M10 3v6l-5 9a2 2 0 0 0 2 3h10a2 2 0 0 0 2-3l-5-9V3"/></svg></span><i class="learn-arrow" aria-hidden="true">↗</i><b>투자검증 이야기</b><span class="learn-description">백테스트, MDD, 거래비용, 과최적화로 투자 규칙을 검증하는 법을 익혀요.</span><small>백테스트·MDD</small></a>' +
        '<a class="learn-card" style="--lc-a:#fdeccf;--lc-b:#f3cb8b" href="https://goodbyestarwars.github.io/tistory-ticker/learn/ipo.html"><span class="learn-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 20V9l8-5 8 5v11z"/><path d="M8.5 13.5l3.5-3.5 3.5 3.5M12 10v7"/></svg></span><i class="learn-arrow" aria-hidden="true">↗</i><b>공모주 이야기</b><span class="learn-description">청약과 배정 계산부터 첫날의 폭죽 뒤에 남는 숫자까지 차근차근 살펴봐요.</span><small>청약·배정·의무보유</small></a>' +
        '<a class="learn-card" style="--lc-a:#fbe0e0;--lc-b:#f0aeae" href="https://goodbyestarwars.github.io/tistory-ticker/learn/fraud.html"><span class="learn-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3l8 3v6c0 4.5-3.2 8-8 9-4.8-1-8-4.5-8-9V6z"/><path d="M12 8v5M12 16h.01"/></svg></span><i class="learn-arrow" aria-hidden="true">↗</i><b>금융사기 이야기</b><span class="learn-description">주가조작, 리딩방, 폰지사기, 사칭 광고의 수법과 대응법을 알아봐요.</span><small>시세조종·리딩방</small></a>' +
        '<a class="learn-card" style="--lc-a:#f5e6ef;--lc-b:#e3b9d0" href="https://goodbyestarwars.github.io/tistory-ticker/learn/orderbook.html"><span class="learn-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 19.5v-15A2.5 2.5 0 0 1 6.5 2H19a1 1 0 0 1 1 1v18a1 1 0 0 1-1 1H6.5a1 1 0 0 1 0-5H20"/><path d="M8 11h8"/><path d="M8 7h6"/></svg></span><i class="learn-arrow" aria-hidden="true">↗</i><b>호가창 이야기</b><span class="learn-description">시장 깊이와 체결 흐름 · 가상 주문 훈련</span></a>'  +
        '<a class="learn-card" style="--lc-a:#f5e6ef;--lc-b:#e3b9d0" href="https://goodbyestarwars.github.io/tistory-ticker/learn/glossary.html"><span class="learn-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 19.5v-15A2.5 2.5 0 0 1 6.5 2H19a1 1 0 0 1 1 1v18a1 1 0 0 1-1 1H6.5a1 1 0 0 1 0-5H20"/><path d="M8 11h8"/><path d="M8 7h6"/></svg></span><i class="learn-arrow" aria-hidden="true">↗</i><b>금융용어사전</b><span class="learn-description">뉴스와 투자 공부에서 만나는 낯선 금융용어를 찾아봐요.</span><small>용어 찾아보기</small></a>' +
      '</div></div></nav>' +
      '<section class="site-footer-company" aria-label="회사 정보">' +
        '<img class="footer-falcon-logo" src="https://goodbyestarwars.github.io/tistory-ticker/img/falcon-logo-source.webp" alt="송골매 로고" width="80" height="80" loading="lazy">' +
        '<div class="footer-company-copy"><strong>(주)팔콘 컴퍼니</strong><small><b>© 2026 팔콘 Co., Ltd.</b></small>' +
        '<p class="site-footer-notice" role="note">본 사이트의 시세·수급·검색기 후보는 참고용 정보이며 투자 권유나 투자 자문이 아닙니다. '
        + '투자 판단과 그 결과의 책임은 이용자 본인에게 있습니다. <a href="' + (typeof NineAsset !== 'undefined' ? NineAsset.base : 'https://goodbyestarwars.github.io/tistory-ticker/') + 'legal/terms.html">이용약관</a></p>' + '</div>' +
      '</section>'
  };

  Object.keys(SHELL).forEach(function (key) {
    var mount = document.getElementById('shell-' + key);
    if (mount) mount.outerHTML = SHELL[key];
  });

  // 2026-12-11: 경제이야기 목록은 css/home-editorial.css가 붙을 때까지 숨긴다(스타일 없는 큰 아이콘 줄이 첫 화면에 비치지 않게).
  // 인라인 important라 style.css 레이어 규칙에도 이긴다. 보이면 아래 ResizeObserver가 쪽수를 다시 센다.
  (function holdLearnUntilStyled() {
    var nav = document.querySelector('nav.site-footer-learn');
    var ready = window.NineHomeEditorialCssReady;
    if (!nav || !ready || typeof ready.then !== 'function') return;
    nav.style.setProperty('display', 'none', 'important');
    ready.then(function () { nav.style.removeProperty('display'); });
  })();

  // 2026-12-11 사용자 확정: 경제이야기 카드에 오른쪽 아래 선 그림을 붙인다(css/home-editorial.css .learn-art).
  // 카드 마크업·링크는 그대로 두고, 링크 파일 이름으로 그림을 찾는다. 그림이 없는 카드는 색 면만 보인다.
  (function decorateLearnCards() {
    var ART = {
      'index': '<path d="M20 110h120"/><path d="M35 40v60M60 30v70M85 50v50M110 20v80"/><rect x="29" y="52" width="12" height="30" fill="currentColor"/><rect x="54" y="42" width="12" height="38" fill="#fff"/><rect x="79" y="62" width="12" height="22" fill="currentColor"/><rect x="104" y="30" width="12" height="44" fill="#fff"/><path d="M128 10l3 6M138 18l-6 2"/>',
      'us-market': '<circle cx="58" cy="62" r="38" fill="#fff"/><path d="M58 34v28l18 12"/><circle cx="58" cy="62" r="3" fill="currentColor"/><path d="M58 28v-4M58 100v-4M24 62h4M88 62h4"/><path d="M108 30l4 9 9 1-7 6 2 9-8-5-8 5 2-9-7-6 9-1z"/><path d="M118 80h22M118 90h22M118 100h22"/>',
      'chart-patterns': '<rect x="12" y="20" width="118" height="84" rx="4" fill="#fff"/><path d="M12 34h118"/><circle cx="20" cy="27" r="2" fill="currentColor"/><circle cx="28" cy="27" r="2" fill="currentColor"/><path d="M24 90l20-18 16 10 22-28 16 12 22-26"/><path d="M110 40h10v10"/><path d="M24 96c30-4 60-16 96-40" stroke-dasharray="3 5"/>',
      'bond-market': '<path d="M30 14h58l16 16v80H30z" fill="#fff"/><path d="M88 14v16h16"/><path d="M42 44h46M42 56h46M42 68h30"/><circle cx="84" cy="92" r="12" fill="currentColor"/><path d="M80 92l3 3 6-6" stroke="#fff"/><ellipse cx="124" cy="104" rx="16" ry="5" fill="#fff"/><path d="M108 104v-8M140 104v-8"/><ellipse cx="124" cy="96" rx="16" ry="5" fill="#fff"/><path d="M108 96v-8M140 96v-8"/><ellipse cx="124" cy="88" rx="16" ry="5" fill="currentColor"/>',
      'crypto-market': '<circle cx="64" cy="54" r="30" fill="currentColor"/><circle cx="64" cy="54" r="22" stroke="#fff"/><path d="M58 42v24M58 42h9a6 6 0 010 12h-9M58 54h10a6 6 0 010 12H58" stroke="#fff"/><path d="M64 84v26"/><path d="M64 100c-14 0-22-8-24-18 12 0 22 6 24 18zM64 96c10 0 18-8 20-18-12 0-20 6-20 18z" fill="#fff"/><path d="M112 22l3 8 8 3-8 3-3 8-3-8-8-3 8-3z"/><path d="M20 110h110"/>',
      'fx-market': '<circle cx="44" cy="70" r="26" fill="#fff"/><path d="M32 60l6 22 6-16 6 16 6-22M30 70h28"/><circle cx="108" cy="50" r="26" fill="currentColor"/><path d="M114 40c-4-4-16-4-16 3s16 5 16 12-12 7-16 3M106 34v32" stroke="#fff"/><path d="M60 30c12-12 30-12 40-6"/><path d="M94 18l6 6-8 3"/><path d="M92 96c-12 10-30 10-40 4"/><path d="M58 108l-6-8 9-2"/>',
      'etf-market': '<path d="M22 60h106l-12 48H34z" fill="#fff"/><path d="M40 60l18-34M110 60L92 26"/><path d="M46 74v22M62 74v22M78 74v22M94 74v22M108 74v22"/><rect x="50" y="36" width="16" height="16" fill="currentColor"/><rect x="68" y="30" width="16" height="22" fill="#fff"/><circle cx="96" cy="44" r="8" fill="currentColor"/><path d="M128 20l4 4M138 22l-6 4M134 12v8"/>',
      'hedge-fund': '<path d="M75 12l40 14v30c0 26-18 44-40 52-22-8-40-26-40-52V26z" fill="#fff"/><path d="M75 12v96"/><path d="M55 74V42m0 0l-9 9m9-9l9 9"/><path d="M95 42v32m0 0l-9-9m9 9l9-9"/><path d="M128 18l3 6M138 26l-6 2"/>',
      'company-analysis': '<rect x="22" y="44" width="40" height="64" fill="#fff"/><rect x="62" y="22" width="40" height="86" fill="#fff"/><path d="M32 58h20M32 72h20M32 86h20M72 36h20M72 50h20M72 64h20"/><circle cx="112" cy="74" r="18" fill="#fff"/><path d="M125 87l14 14" stroke-width="5"/><path d="M103 80l6-8 6 4 6-10"/><path d="M12 108h130"/>',
      'economy-story': '<path d="M75 18v86M48 110h54"/><circle cx="75" cy="16" r="4" fill="currentColor"/><path d="M28 34h94"/><path d="M28 34l-14 34h28zM122 34l-14 30h28z"/><path d="M12 68a16 8 0 0032 0z" fill="#fff"/><path d="M106 64a16 8 0 0032 0z" fill="currentColor"/>',
      'tax-story': '<path d="M38 12h60v96l-10-7-10 7-10-7-10 7-10-7-10 7z" fill="#fff"/><path d="M52 64l32-32"/><circle cx="54" cy="36" r="6"/><circle cx="82" cy="62" r="6" fill="currentColor"/><path d="M50 84h36"/><circle cx="122" cy="90" r="16" fill="currentColor"/><path d="M116 90h12M122 84v12" stroke="#fff"/>',
      'derivatives': '<rect x="14" y="30" width="62" height="62" rx="4" fill="#fff"/><path d="M14 46h62M30 22v14M60 22v14"/><path d="M26 60h8M42 60h8M58 60h8M26 74h8M42 74h8"/><rect x="57" y="70" width="10" height="10" fill="currentColor"/><path d="M100 96V24m0 0l-10 10m10-10l10 10"/><path d="M130 24v72m0 0l-10-10m10 10l10-10"/>',
      'industry-cycle': '<circle cx="56" cy="56" r="26" fill="#fff"/><circle cx="56" cy="56" r="9" fill="currentColor"/><path d="M56 22v-8M56 98v-8M22 56h-8M98 56h-8M32 32l-6-6M86 86l-6-6M80 32l6-6M32 80l-6 6"/><path d="M92 104c8-20 14-20 22 0s14 0 24-24"/><path d="M12 110h130"/>',
      'disclosure': '<path d="M24 12h52l14 14v82H24z" fill="#fff"/><path d="M76 12v14h14"/><path d="M36 44h40M36 58h40M36 72h26"/><path d="M98 66l30-16v48l-30-16z" fill="currentColor"/><rect x="88" y="66" width="12" height="16" fill="#fff"/><path d="M134 62l8-4M134 74h10M134 86l8 4"/>',
      'investor-psychology': '<path d="M50 108V92c-14-6-22-20-22-36 0-24 18-42 44-42 22 0 40 16 40 38l10 18-10 4v10c0 8-6 12-14 12H86v12z" fill="#fff"/><path d="M60 52c0-8 12-8 12 0s-14 10-14 0c0-14 24-14 24 0"/><path d="M126 18l3 6M138 28l-6 2M132 10l-2 6"/>',
      'market-flow': '<rect x="14" y="56" width="34" height="52" fill="#fff"/><rect x="102" y="40" width="34" height="68" fill="currentColor"/><path d="M24 70h14M24 84h14"/><path d="M48 48c18-24 38-24 54-12"/><path d="M94 28l8 8-10 4"/><path d="M102 98c-16 14-36 14-54 2"/><path d="M56 108l-8-8 10-3"/><path d="M8 110h136"/>',
      'asset-allocation': '<circle cx="62" cy="62" r="42" fill="#fff"/><path d="M62 62V20a42 42 0 0136 64z" fill="currentColor"/><path d="M62 62L26 86"/><path d="M116 30l14-14M122 16h8v8"/><circle cx="128" cy="96" r="8"/>',
      'commodity': '<rect x="20" y="26" width="46" height="80" rx="6" fill="#fff"/><path d="M20 46h46M20 86h46"/><path d="M43 58c-6 8-6 16 0 16s6-8 0-16z" fill="currentColor"/><path d="M80 106l8-20h44l8 20z" fill="currentColor"/><path d="M90 86l6-16h28l6 16z" fill="#fff"/><path d="M118 28l3 7 7 3-7 3-3 7-3-7-7-3 7-3z"/>',
      'backtest': '<path d="M48 14h32M54 14v30L28 94a8 8 0 007 12h58a8 8 0 007-12L74 44V14z" fill="#fff"/><path d="M38 80h52"/><circle cx="58" cy="94" r="4" fill="currentColor"/><circle cx="74" cy="88" r="3"/><path d="M106 96l10-20 10 8 14-32"/><path d="M106 106h36"/>',
      'money-life': '<path d="M14 56l40-36 40 36v48H14z" fill="#fff"/><path d="M44 104V74h20v30"/><path d="M28 60h12v12H28zM68 60h12v12H68z" fill="currentColor"/><circle cx="120" cy="88" r="16" fill="#fff"/><path d="M114 82l6 12 6-12M113 90h14"/><path d="M104 30h30v22h-30z" fill="#fff"/><path d="M104 38h30"/>',
      'ipo': '<path d="M20 104V48l36-22 36 22v56z" fill="#fff"/><path d="M46 104V82h20v22"/><path d="M34 58h12M66 58h12"/><path d="M118 96V34M102 50l16-18 16 18"/><path d="M104 104h28"/><circle cx="56" cy="44" r="5" fill="currentColor"/>',
      'fraud': '<path d="M58 14l46 82H12z" fill="#fff"/><path d="M58 44v26"/><circle cx="58" cy="82" r="4" fill="currentColor"/><path d="M128 12v52a12 12 0 01-24 0v-6l8 6"/><path d="M122 12h12"/>',
      'orderbook': '<rect x="18" y="14" width="114" height="94" rx="4" fill="#fff"/><path d="M75 14v94M18 61h114"/><path d="M70 26H44M70 38H30M70 50H54M80 72h30M80 84h44M80 96h22" stroke-width="6"/>',
      'glossary': '<path d="M14 30c20-8 40-8 61 4 21-12 41-12 61-4v72c-20-8-40-8-61 4-21-12-41-12-61-4z" fill="#fff"/><path d="M75 34v72"/><path d="M28 72l10-26 10 26M32 63h12"/><path d="M88 52h32M88 64h32M88 76h20"/>'
    };
    var cards = document.querySelectorAll('nav.site-footer-learn a.learn-card');
    Array.prototype.forEach.call(cards, function (card) {
      if (card.querySelector('.learn-art')) return;
      var match = /\/learn\/([\w-]+)\.html/.exec(card.getAttribute('href') || '');
      var body = match && ART[match[1]];
      if (!body) return;
      var span = document.createElement('span');
      span.className = 'learn-art';
      span.setAttribute('aria-hidden', 'true');
      span.innerHTML = '<svg viewBox="0 0 150 120" focusable="false">' + body + '</svg>';
      card.appendChild(span);
    });
  })();

  // 두 줄을 유지하며 다음 카드 묶음을 좌우로 넘긴다(PC 194px 카드 2줄, 좁은 화면 2열×2줄).
  (function initMobileStoryCarousel() {
    var track = document.querySelector('.site-footer-learn .learn-card-grid');
    if (!track) return;
    var area = track.closest('.site-footer-learn') || track.parentElement; // 2026-12-11: 쪽수·화살표는 머리줄(he-head)에 있다
    var previous = area.querySelector('[data-learn-prev]');
    var next = area.querySelector('[data-learn-next]');
    var pageCount = area.querySelector('.learn-page-count');
    function sync() {
      var max = Math.max(0, track.scrollWidth - track.clientWidth);
      previous.disabled = track.scrollLeft <= 1;
      next.disabled = max <= 1 || track.scrollLeft >= max - 1;
      // 쪽수(2026-12-11 '01 / 05' 형식): 한 번에 넘기는 폭(보이는 열 묶음)을 한 쪽으로 센다.
      var gap = parseFloat(getComputedStyle(track).columnGap) || 0;
      var step = track.clientWidth + gap;
      if (!(step > 0)) return;
      // 카드 수 ÷ 한 쪽 카드 수(폭 소수점 오차에 흔들리지 않게 반올림)로 전체 쪽수를 센다.
      var cards = track.querySelectorAll('a.learn-card');
      var cardWidth = cards.length ? cards[0].offsetWidth : 0; // clientWidth와 같은 단위(화면 zoom이 걸려도 쪽수가 맞게)
      // 2026-12-11 모바일 정사각 타일은 한 쪽이 3열×2줄이다: 첫 열에 쌓인 카드 수(줄 수)를 곱한다.
      var rows = 0, firstLeft = cards.length ? cards[0].offsetLeft : 0;
      Array.prototype.forEach.call(cards, function (card) { if (Math.abs(card.offsetLeft - firstLeft) < 2) rows += 1; });
      var perPage = cardWidth > 0 ? Math.max(1, Math.round(step / (cardWidth + gap))) * Math.max(1, rows) : 1;
      var total = cardWidth > 0 ? Math.max(1, Math.ceil(cards.length / perPage)) : Math.max(1, Math.ceil(max / step - 0.01) + 1);
      var page = next.disabled && max > 1 ? total : Math.min(total, Math.round(track.scrollLeft / step) + 1);
      if (pageCount) pageCount.textContent = String(page).padStart(2, '0') + ' / ' + String(total).padStart(2, '0');
    }
    function move(direction) {
      var gap = parseFloat(getComputedStyle(track).columnGap) || 0;
      track.scrollBy({ left: direction * (track.clientWidth + gap), behavior: window.matchMedia('(prefers-reduced-motion:reduce)').matches ? 'auto' : 'smooth' });
    }
    previous.addEventListener('click', function () { move(-1); });
    next.addEventListener('click', function () { move(1); });
    track.addEventListener('scroll', sync, { passive:true });
    track.addEventListener('keydown', function (event) {
      if (event.target !== track || (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight')) return;
      event.preventDefault();
      move(event.key === 'ArrowLeft' ? -1 : 1);
    });
    if (window.ResizeObserver) new ResizeObserver(sync).observe(track);
    window.addEventListener('resize', sync, { passive:true });
    requestAnimationFrame(sync);
  })();

  /* PC 화면 모드 (2026-09-06 요청, 푸터 '문의하기' 옆).

     모바일에서 데스크톱 폭으로 보고 싶을 때 쓴다. viewport 메타의 width를 고정 폭으로
     바꾸는 방식이다 - CSS의 720px 구간이 안 걸리므로 PC 레이아웃이 그대로 나온다.
     선택은 localStorage에 남겨 다음 방문에도 유지한다(다크모드와 같은 방식).
     2026-11-29 사용자 지적("모바일에서 PC버전으로 열려"): 한 번 누른 값이 영구 저장돼
     이후 방문도 계속 PC로 열렸고, 푸터가 숨는 화면(마켓 브리핑 등)에서는 되돌리기
     버튼도 보이지 않았다. 이제 선택은 현재 탭(sessionStorage)에서만 유지하고, 예전
     localStorage 값은 지운다. 실제 기기 화면이 좁은데 PC 모드이면 화면 구석에
     '모바일 화면' 버튼을 항상 띄워 어느 화면에서든 되돌릴 수 있게 한다.

     버튼은 PC 폭에서는 숨기되(style.css), PC 모드로 켜 둔 동안에는 남겨 둔다 -
     폰에서 켜면 뷰포트가 1280이 되어 "넓은 화면" 조건에 걸리는데, 거기서 버튼까지
     사라지면 되돌릴 방법이 없어진다. */
  var VIEW_MODE_KEY = 'bolt-view-mode';
  var VIEWPORT_BY_MODE = {
    pc: 'width=1280',
    mobile: 'width=device-width, initial-scale=1.0'  // skin.html의 원래 값
  };

  try { localStorage.removeItem(VIEW_MODE_KEY); } catch (error) {}

  function readViewMode() {
    try {
      return sessionStorage.getItem(VIEW_MODE_KEY) === 'pc' ? 'pc' : 'mobile';
    } catch (error) {
      return 'mobile';
    }
  }

  // 기기 자체 화면 폭(뷰포트를 1280으로 바꿔도 변하지 않음)이 좁을 때만 떠 있는 버튼을 둔다.
  function isNarrowDevice() {
    var w = window.screen && (Math.min(screen.width || 0, screen.height || 0) || screen.width);
    return !!w && w < 900;
  }

  function syncFloatingViewMode(mode) {
    var id = 'nine-viewmode-float';
    var existing = document.getElementById(id);
    if (mode !== 'pc' || !isNarrowDevice()) {
      if (existing) existing.remove();
      return;
    }
    if (existing || !document.body) return;
    var button = document.createElement('button');
    button.type = 'button';
    button.id = id;
    button.className = 'site-viewmode-float';
    button.setAttribute('data-view-mode-toggle', '');
    button.setAttribute('aria-pressed', 'true');
    button.textContent = '모바일 화면';
    document.body.appendChild(button);
  }

  function applyViewMode(mode) {
    var meta = document.querySelector('meta[name="viewport"]');
    if (!meta) {
      meta = document.createElement('meta');
      meta.setAttribute('name', 'viewport');
      document.head.appendChild(meta);
    }
    meta.setAttribute('content', VIEWPORT_BY_MODE[mode] || VIEWPORT_BY_MODE.mobile);
    document.documentElement.classList.toggle('view-pc', mode === 'pc');
    var label = mode === 'pc' ? '모바일 화면' : 'PC 화면';
    document.querySelectorAll('[data-view-mode-toggle]').forEach(function (button) {
      button.textContent = label;
      button.setAttribute('aria-pressed', mode === 'pc' ? 'true' : 'false');
    });
    syncFloatingViewMode(mode);
  }

  applyViewMode(readViewMode());
  if (!document.body) {
    document.addEventListener('DOMContentLoaded', function () { syncFloatingViewMode(readViewMode()); });
  }
  // 푸터가 나중에 다시 그려져도 동작하도록 문서 위임으로 받는다.
  document.addEventListener('click', function (event) {
    var button = event.target && event.target.closest
      ? event.target.closest('[data-view-mode-toggle]')
      : null;
    if (!button) return;
    var next = readViewMode() === 'pc' ? 'mobile' : 'pc';
    try { sessionStorage.setItem(VIEW_MODE_KEY, next); } catch (error) {}
    applyViewMode(next);
  });

  /*
   * 브랜드 아이콘 강제 적용 (2026-09-04).
   *
   * 브랜드 아이콘은 2026-08-17에 9bolt 번개(img/icon-9bolt-transparent.svg)에서
   * 심장박동기(img/heart-monitor.svg)로 바뀌었다. skin.html의 마크업은 이미 새 로고를
   * 가리키고 있는데도 탭 아이콘은 옛것이 계속 나왔다.
   *
   * 실측(2026-09-04, Actions 러너로 라이브 HTML 확인)한 원인: 티스토리가 <head>에
   * **자기 파비콘 link를 스킨보다 먼저** 세 개 넣는다.
   *   <link rel="icon" sizes="any" href=".../tistory_favicon_32x32.ico">
   *   <link rel="icon" type="image/svg+xml" href=".../bi-tistory-favicon.svg">
   *   <link rel="apple-touch-icon" href=".../tistory-apple-touch-favicon.png">
   * 스킨의 heart-monitor link는 그 뒤에 온다. 브라우저는 여러 후보 중 하나를 고르는데
   * 먼저 선언된 .ico(sizes="any")가 이기는 경우가 많고, 파비콘은 응답의 max-age(600초)와
   * 무관하게 별도 저장소에 오래 붙잡혀 재검증도 잘 안 한다.
   *
   * 앞선 수정(2026-09-04 1차)은 여기서 무력화됐다. querySelector('link[rel="icon"]')가
   * 문서 순서상 **티스토리의 .ico**를 집어오고, 그 href에는 heart-monitor.svg가 없으니
   * 버전 함수가 null을 돌려주고 그대로 return - 파비콘을 건드리지도 못했다.
   *
   * 그래서 href를 고치는 대신 **경쟁하는 icon link를 전부 걷어내고 우리 것 하나만
   * 마지막에 새로 넣는다.** URL도 DOM에 있던 값을 손보는 게 아니라 상수에서 만든다 -
   * 라이브 skin.html의 link가 낡았거나 없어도 결과가 같아야 한다.
   * skin.html은 티스토리 관리자에서만 고칠 수 있으므로 런타임에서 해결한다.
   *
   * apple-touch-icon(홈 화면 추가용)도 2026-09-05부터 함께 바꾼다. iOS는 SVG를 안 받아서
   * 한동안 티스토리 기본 "T"가 그대로 나갔는데(지우기만 하면 페이지 스크린샷으로 떨어져
   * 더 나빠진다), 같은 흑백 마크를 180x180 PNG(img/apple-touch-icon.png)로 굽고 그걸
   * 가리키게 했다. 홈 화면 아이콘은 iOS가 모서리를 깎으므로 여백을 넉넉히 두고 구웠다.
   *
   * LOGO_VERSION 값은 로고가 바뀐 날짜다. 로고를 또 교체할 때만 올린다.
   */
  var LOGO_VERSION = '20261005-falcon';
  var LOGO_BASE = 'https://goodbyestarwars.github.io/tistory-ticker/img/';
  // 탭 아이콘은 전용 64x64(5.7KB)를 쓴다. 네비 배경용 128x128(18.9KB)을 그대로 쓰면
  // 그게 다 내려오기 전까지 브라우저가 옛 아이콘을 계속 띄운다 - 사용자가 본 "구버전
  // 로고가 0.5초 먼저 뜬다"가 이 다운로드 시간이다. 작을수록 교체가 빨라진다.
  var LOGO_URL = LOGO_BASE + 'favicon.png?v=' + LOGO_VERSION;
  var TOUCH_ICON_URL = LOGO_BASE + 'apple-touch-icon.png?v=' + LOGO_VERSION;

  function refreshBrandIcon() {
    // 2026-09-05: 네비 로고는 여기서 손대지 않는다. <img src>를 갈아끼우면 skin.html이
    // 박아둔 이미지가 먼저 그려졌다가 바뀌며 깜빡이는데, 그 skin.html은 티스토리
    // 관리자에만 있어 우리가 고칠 수 없다. 그래서 로고는 style.css의 .nav-logo-emblem
    // 배경으로 옮겼다 - CSS는 <head>에서 오므로 첫 페인트부터 확정이고 교체가 없다.
    // 파비콘과 홈 화면 아이콘은 CSS로 못 하므로 아래에서 계속 여기서 처리한다.

    // rel~="icon"은 rel="icon"과 rel="shortcut icon"만 잡는다(공백으로 나뉜 단어 단위
    // 비교라 "apple-touch-icon"은 "icon"과 다른 단어다). 홈 화면 아이콘은 아래에서 따로.
    var links = document.querySelectorAll('link[rel~="icon"]');
    for (var i = 0; i < links.length; i++) {
      if (links[i].parentNode) links[i].parentNode.removeChild(links[i]);
    }
    var icon = document.createElement('link');
    icon.setAttribute('rel', 'icon');
    icon.setAttribute('type', 'image/png');
    icon.setAttribute('href', LOGO_URL);
    document.head.appendChild(icon);

    // 홈 화면 추가 아이콘도 같은 방식으로 갈아끼운다. 티스토리가 자기 것을 먼저 넣어둬서
    // href만 고치는 걸로는 안 되고, 있는 것을 걷어낸 뒤 우리 것 하나만 남겨야 한다.
    var touchLinks = document.querySelectorAll('link[rel~="apple-touch-icon"], link[rel~="apple-touch-icon-precomposed"]');
    for (var t = 0; t < touchLinks.length; t++) {
      if (touchLinks[t].parentNode) touchLinks[t].parentNode.removeChild(touchLinks[t]);
    }
    var touch = document.createElement('link');
    touch.setAttribute('rel', 'apple-touch-icon');
    touch.setAttribute('sizes', '180x180');
    touch.setAttribute('href', TOUCH_ICON_URL);
    document.head.appendChild(touch);
  }

  refreshBrandIcon();

  /*
   * Tistory's manager link and this site's Google account are different
   * authentication realms. Keep the original manager URL, but let the gear
   * button choose between Tistory/Kakao administration and Google services.
   */
  function initAccountLoginChooser() {
    var manageLink = document.querySelector('.nav-manage-btn');
    if (!manageLink || manageLink.getAttribute('data-account-login-ready') === '1') return;
    manageLink.setAttribute('data-account-login-ready', '1');

    var managerUrl = manageLink.href;
    var googleStartUrl = 'https://goodbyestar.cloud/auth/google/start';
    var googleMeUrl = 'https://goodbyestar.cloud/auth/google/me';
    var modal = document.createElement('div');
    modal.className = 'account-login-modal';
    modal.hidden = true;
    modal.innerHTML =
      '<div class="account-login-backdrop" data-account-action="close">' +
        '<section class="account-login-dialog" role="dialog" aria-modal="true" aria-labelledby="accountLoginTitle" aria-describedby="accountLoginDescription">' +
          '<button type="button" class="account-login-close" data-account-action="close" aria-label="로그인 선택 닫기">×</button>' +
          '<div class="account-login-heading">' +
            '<span class="account-login-eyebrow">ACCOUNT</span>' +
            '<h2 id="accountLoginTitle">어디에 로그인할까요?</h2>' +
            '<p id="accountLoginDescription">블로그 관리와 서비스 이용은 서로 다른 계정으로 안전하게 운영됩니다.</p>' +
          '</div>' +
          '<div class="account-login-options">' +
            '<a class="account-login-option account-login-tistory" data-account-action="tistory" href="#">' +
              '<span class="account-login-option-icon account-login-kakao-icon" aria-hidden="true">●</span>' +
              '<span class="account-login-option-copy"><strong>블로그 관리</strong><small>카카오 · Tistory 관리자</small></span>' +
              '<span class="account-login-option-arrow" aria-hidden="true">→</span>' +
            '</a>' +
            '<button type="button" class="account-login-option account-login-google" data-account-action="google">' +
              '<span class="account-login-option-icon account-login-google-icon" aria-hidden="true">G</span>' +
              '<span class="account-login-option-copy"><strong>서비스 이용</strong><small>Google · 관심종목과 분석</small></span>' +
              '<span class="account-login-option-arrow" aria-hidden="true">→</span>' +
            '</button>' +
          '</div>' +
          '<div class="account-login-google-status" aria-live="polite">Google 계정 상태를 확인하고 있습니다.</div>' +
          '<div class="account-login-footer"><span>두 로그인은 동시에 유지되며 서로의 권한에 영향을 주지 않습니다.</span></div>' +
        '</section>' +
      '</div>';
    document.body.appendChild(modal);

    var googleStatus = modal.querySelector('.account-login-google-status');
    var googleOption = modal.querySelector('.account-login-google');
    var tistoryOption = modal.querySelector('.account-login-tistory');

    tistoryOption.href = managerUrl;

    function updateGoogleStatus() {
      return fetch(googleMeUrl, { credentials: 'include', cache: 'no-store' })
        .then(function (response) {
          if (!response.ok) throw new Error('Google auth status ' + response.status);
          return response.json();
        })
        .then(function (body) {
          var data = body && body.data ? body.data : {};
          if (data.authenticated && (!data.provider || data.provider === 'google')) {
            googleStatus.textContent = '현재 Google 로그인: ' + (data.email || data.name || '로그인된 계정');
            googleOption.querySelector('strong').textContent = 'Google 계정으로 계속하기';
          } else {
            googleStatus.textContent = 'Google로 로그인하면 관심종목과 서비스 설정이 계정별로 저장됩니다.';
            googleOption.querySelector('strong').textContent = 'Google로 로그인';
          }
          return data;
        })
        .catch(function () {
          googleStatus.textContent = 'Google 로그인 서버에 연결할 수 없습니다. 잠시 후 다시 시도하세요.';
          googleOption.querySelector('strong').textContent = 'Google로 로그인';
          return null;
        });
    }

    function openModal() {
      modal.hidden = false;
      document.body.classList.add('account-login-open');
      updateGoogleStatus();
      window.setTimeout(function () {
        var closeButton = modal.querySelector('.account-login-close');
        if (closeButton) closeButton.focus();
      }, 0);
    }

    function closeModal() {
      modal.hidden = true;
      document.body.classList.remove('account-login-open');
      manageLink.focus();
    }

    manageLink.addEventListener('click', function (event) {
      event.preventDefault();
      openModal();
    });

    modal.addEventListener('click', function (event) {
      var actionEl = event.target.closest('[data-account-action]');
      if (!actionEl) return;
      var action = actionEl.getAttribute('data-account-action');
      if (action === 'close') {
        event.preventDefault();
        closeModal();
      } else if (action === 'google') {
        event.preventDefault();
        if (window.NineAccess && window.NineAccess.prepareGoogleLogin) {
          window.NineAccess.prepareGoogleLogin().then(function (url) { window.location.href = url; });
        } else window.location.href = googleStartUrl + '?return_to=' + encodeURIComponent(window.location.href);

      }
    });

    // 관심종목·메모 등 위젯의 "로그인" 버튼이 구글로 바로 보내지 않고 이 선택창을 열게 한다.
    window.NinePayAccountLogin = { open: openModal };

    document.addEventListener('keydown', function (event) {
      if (event.key === 'Escape' && !modal.hidden) closeModal();
    });
  }

  /*
   * 글쓰기 화면은 Tistory/Kakao 인증 리다이렉트를 거쳐야 하므로
   * openArticleModal()의 iframe 안에서 열면 안 된다. 기존에 배포된 skin.html에
   * 남아 있는 onclick도 제거하고, 항상 최상위 창에서 관리자 글쓰기 주소로
   * 이동시켜 로그인 화면이 정상적으로 이어지게 한다.
   */
  function initWriteButton() {
    var writeLink = document.querySelector('.nav-write-btn');
    if (!writeLink || writeLink.getAttribute('data-write-auth-ready') === '1') return;

    var writeUrl = writeLink.getAttribute('href') || '';
    if (!writeUrl || /^javascript:/i.test(writeUrl)) {
      var manageLink = document.querySelector('.nav-manage-btn');
      var managerUrl = manageLink && manageLink.href ? manageLink.href : '';
      writeUrl = managerUrl.replace(/\/manage\/?(?:#.*)?$/, '/manage/newpost/');
    }
    if (!writeUrl || /^javascript:/i.test(writeUrl)) return;

    writeLink.setAttribute('href', writeUrl);
    writeLink.removeAttribute('onclick');
    writeLink.setAttribute('data-write-auth-ready', '1');
    writeLink.addEventListener('click', function (event) {
      event.preventDefault();
      event.stopImmediatePropagation();
      (window.top || window).location.href = writeUrl;
    }, true);
  }

  function initShellAuthLinks() {
    initWriteButton();
    initAccountLoginChooser();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initShellAuthLinks);
  } else {
    initShellAuthLinks();
  }
})();

/* Scanner status is shared across the two scanner pages and survives result rerenders. */
(function () {
  if (!/\/(?:page|pages)\/(?:pattern-scan|strategy-search)\/?$/.test(location.pathname)) return;
  var source = document.currentScript && document.currentScript.src;
  if (!source || document.querySelector('[data-scanner-progress]')) return;
  window.NineUI.loadStyle(new URL('../css/scanner-progress.css', source).href).then(function () {
    if (document.querySelector('[data-scanner-progress]')) return;
    var script = document.createElement('script');
    script.src = new URL('scanner-progress.js', source).href;
    script.setAttribute('data-scanner-progress', '');
    document.head.appendChild(script);
  }).catch(function () {
    var target = document.querySelector('#pattern-scan, #strategy-search');
    if (!target || document.getElementById('scanner-progress-status')) return;
    var note = document.createElement('p');
    note.id = 'scanner-progress-status'; note.setAttribute('role', 'status');
    note.textContent = '스캔 상태 화면을 불러오지 못했습니다. 검색 결과는 아래에서 확인하세요.';
    target.parentNode.insertBefore(note, target);
  });
})();

/* Shared interaction dependency, loaded once by the existing global entry point. */
(function () {
  if (window.SiteInteractionsReady) return;
  if (!document.currentScript || !document.currentScript.src) return;
  var source = document.currentScript.src;
  window.SiteInteractionsReady = new Promise(function (resolve, reject) {
    if (window.SiteInteractions) { resolve(window.SiteInteractions); return; }
    var script = document.createElement('script');
    script.src = new URL('site-interactions.js', source).href;
    script.setAttribute('data-site-interactions', '');
    script.onload = function () { resolve(window.SiteInteractions); };
    script.onerror = function () { reject(new Error('Interaction module unavailable')); };
    document.head.appendChild(script);
  });
  window.SiteInteractionsReady.catch(function () {});
})();

// Shared previews for home, main news, weekly news and stock news (no skin edit).
(function () {
  if (document.querySelector('script[data-nine-news-thumbnails]')) return;
  var tag = document.createElement('script');
  tag.src = ((window.NineAsset && window.NineAsset.base) || 'https://goodbyestarwars.github.io/tistory-ticker/') + 'js/news-thumbnails.js?v=20261220-preview-batch';
  tag.setAttribute('data-nine-news-thumbnails', '1');
  document.head.appendChild(tag);
})();
