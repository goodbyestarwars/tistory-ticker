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
/* NineLabels(2026-12-29 사용자 지시): 관리자가 화면 설정에서 고친 메뉴 이름의 단일 출처. 서버(/access-policy)의 labels를
 * access-gate.js가 넣어 주고, 상단 메뉴·화면 제목·모바일 하단 탭이 get(키, 기본 이름)으로 읽는다. 고치지 않은 메뉴는 받은 기본 이름 그대로다.
 * 마지막으로 받은 이름을 기억해 다음 방문에서 옛 이름이 잠깐 보이지 않게 한다. */
(function (global) {
  'use strict';
  if (global.NineLabels) return;
  var KEY = 'nine_menu_labels', labels = {};
  function clean(map) {
    var out = {};
    Object.keys(map && typeof map === 'object' ? map : {}).forEach(function (key) {
      if (typeof map[key] === 'string' && map[key].trim()) out[key] = map[key].trim();
    });
    return out;
  }
  try { labels = clean(JSON.parse(global.localStorage.getItem(KEY) || '{}')); } catch (e) { labels = {}; }
  global.NineLabels = {
    get: function (key, fallback) { return Object.prototype.hasOwnProperty.call(labels, key) ? labels[key] : fallback; },
    // 이름 기능이 없는 옛 서버 응답(undefined)이면 그대로 둔다.
    set: function (map) {
      if (!map || typeof map !== 'object') return;
      var next = clean(map), before = JSON.stringify(labels);
      if (JSON.stringify(next) === before) return;
      labels = next;
      try { global.localStorage.setItem(KEY, JSON.stringify(labels)); } catch (e) { /* 저장소 차단 */ }
      try { global.dispatchEvent(new CustomEvent('ninelabels:change')); } catch (e) { /* 구형 */ }
    }
  };
})(typeof window !== 'undefined' ? window : this);
/* NineRoute(2026-12-27 사용자 지시 "대분류로 정리"): 메뉴 대분류 주소(/page/market?view=…)와 기존 화면 주소의 단일 대응표.
 * 화면 모듈은 location.pathname 대신 NineRoute.path()로 자기 화면인지 판단한다. 대분류 주소가 아니면 받은 주소를 그대로 돌려준다.
 * 접근 권한(access-gate.js)·메뉴 활성 표시(skin-menu.js)·모바일 탭도 이 표를 함께 쓴다. */
(function (global) {
  'use strict';
  if (global.NineRoute) return;
  // path=기존 화면 주소, query=그 화면이 읽는 기존 매개변수
  var GROUPS = {
    market: { base: 'temp', views: {
      temp: { path: '/page/market-temp', title: '증시온도', eyebrow: '9PAY MARKET THERMOMETER', heading: '오늘은 열탕이냐? 온탕이냐? 냉탕이냐? 천지연 목욕탕으로 모여' },
      map: { path: '/page/market-temp', query: { view: 'map' }, title: '대동여지도' },
      news: { path: '/pages/main-news', title: '주요 뉴스', eyebrow: '9PAY MARKET NEWS' },
      index: { path: '/pages/kospi-futures', title: '시장지표', eyebrow: '9PAY MARKET INDICATORS', heading: '파도를 보지 말고, 조류를 보아라' } } },
    stock: { base: 'top', views: {
      top: { path: '/page/market-temp', query: { view: 'stocks' }, title: '종목현황', eyebrow: '9PAY STOCK SECTORS', heading: '별을 보려면, 별자리를 읽어라' },
      analysis: { path: '/page/foreign-flow', title: '종목분석', eyebrow: '9PAY STOCK ANALYSIS', heading: '발자국을 읽으면, 갈 길이 보인다' },
      scanner: { path: '/page/pattern-scan', title: '검색기', eyebrow: '9PAY STOCK SCANNER', heading: '그물코가 촘촘해야, 월척이 남는다' },
      strategy: { path: '/page/strategy-search', title: '전략검색', eyebrow: '9PAY STOCK STRATEGY', heading: '물때를 알아야, 그물을 던진다' },
      compare: { path: '/page/stock-search', query: { tool: 'index-compare' }, title: '지수 비교', eyebrow: '9PAY INDEX COMPARE', heading: '블랙핑크는 지수지' },
      quote: { path: '/page/stock-search', title: '실시간 시세' } } },
    tools: { base: 'chart', views: {
      chart: { path: '/page/stock-search', query: { tool: 'independent-chart' }, title: '독립 차트', eyebrow: '9PAY CHART' } } },
    admin: { base: 'account', views: {
      account: { path: '/page/auto-trader', title: '계좌관리', eyebrow: '9PAY ACCOUNT' },
      system: { path: '/page/auto-trader', query: { view: 'system-map' }, title: '시스템 구성 및 상태', eyebrow: '9PAY SYSTEM' },
      colors: { path: '/page/auto-trader', query: { view: 'site-colors' }, title: '패션의 완성은 색깔이지', eyebrow: '9PAY COLORS' },
      // 하단 안내 문서(2026-12-27 사용자 지시 "github.io 주소를 admin 밑으로"). 주소만 admin이고 비회원도 읽는 공개 문서다.
      // file=저장소의 원본 문서. js/story-page.js가 상단 메뉴 아래에 띄운다.
      terms: { path: '/page/site-docs', file: 'legal/terms.html', title: '서비스 이용약관' },
      privacy: { path: '/page/site-docs', file: 'legal/privacy.html', title: '개인정보처리방침' },
      license: { path: '/page/site-docs', file: 'legal/opensource-license.html', title: '오픈소스 라이선스' },
      release: { path: '/page/site-docs', file: 'release-notes.html', title: '릴리스 노트' },
      guide: { path: '/page/site-docs', file: 'legal/guide.html', title: '사이트 이용방법' } } },
    // 이야기: 시장 이야기(마켓 브리핑)는 티스토리 글 목록이라 여기서 잇는다. 나머지 view는 learn/ 문서 이름이고 js/story-page.js가 연다(base 없음).
    story: { base: '', views: {
      briefing: { path: '/category/마켓 브리핑', title: '시장 이야기' } } }
  };
  // 메뉴와 옛 주소를 새 주소로 바꾼 대분류. 새 주소 연결이 먼저 배포된 뒤에 켠다(캐시에 남은 옛 파일과 섞이면 빈 화면이 된다).
  var SWITCHED = { market: true, stock: true, tools: true, admin: true };
  // 메뉴에서 이름을 고치면 화면 제목도 따라가는 화면(키는 서버 access_policy.py DEFAULT_LABELS).
  var LABEL_KEYS = {
    market: { temp: 'market-temp', map: 'market-map', news: 'news', index: 'indicators' },
    stock: { top: 'stocks', analysis: 'analysis', scanner: 'scanner', strategy: 'strategy', compare: 'compare' },
    tools: { chart: 'chart' }, admin: { account: 'autotrader', system: 'system' }, story: { briefing: 'briefing' }
  };
  function titleOf(hit) {
    var key = (LABEL_KEYS[hit.group] || {})[hit.view];
    return key && global.NineLabels ? global.NineLabels.get(key, hit.screen.title) : hit.screen.title;
  }
  function clean(path) {
    var p;
    try { p = decodeURIComponent(path || '/'); } catch (e) { p = path || '/'; }
    return p.length > 1 && p.charAt(p.length - 1) === '/' ? p.slice(0, -1) : p || '/';
  }
  function has(o, k) { return Object.prototype.hasOwnProperty.call(o, k); }
  // 대분류 주소면 그 화면 정보, 아니면 null. 모르는 view는 그 대분류의 첫 화면으로 본다.
  function find(path, search) {
    var m = /^\/pages?\/([a-z]+)$/.exec(clean(path));
    if (!m || !has(GROUPS, m[1])) return null;
    var group = GROUPS[m[1]], view = new URLSearchParams(search || '').get('view') || '';
    view = has(group.views, view) ? view : group.base;
    if (!view) return null;
    return { group: m[1], view: view, screen: group.views[view] };
  }
  function resolve(path, search) {
    var hit = find(path, search);
    return hit ? hit.screen.path : clean(path);
  }
  // 화면이 읽는 기존 매개변수(view=stocks, tool=independent-chart 등). 대분류 주소가 아니면 받은 그대로다.
  function query(path, search) {
    var hit = find(path, search), q = new URLSearchParams(search || '');
    if (!hit) return q;
    q.delete('view'); q.delete('tool');
    Object.keys(hit.screen.query || {}).forEach(function (k) { q.set(k, hit.screen.query[k]); });
    if (hit.view === 'scanner' && q.get('menu') === 'auto') { q.delete('menu'); q.set('view', 'auto'); }
    if (hit.view === 'system' && (q.get('tab') === 'detail' || q.get('tab') === 'clean')) {
      q.set('view', 'system-health');
      if (q.get('tab') === 'detail') q.delete('tab');
    }
    return q;
  }
  // 옛 화면 주소 → 대분류 주소. 대응 화면이 없으면 ''. 나머지 매개변수(code·tab·section 등)는 그대로 둔다.
  function toGroup(path, search) {
    var p = clean(path).replace(/^\/pages\//, '/page/'), q = new URLSearchParams(search || ''), old = q.get('view') || '', group = 'market', view = '';
    if (p === '/page/market-temp') { if (old === 'stocks') { group = 'stock'; view = 'top'; } else view = old === 'map' ? 'map' : 'temp'; }
    else if (p === '/page/main-news') view = 'news';
    else if (p === '/page/kospi-futures' || p === '/page/overnight-market') {
      view = 'index';
      if (p === '/page/overnight-market' && !q.get('tab')) q.set('tab', 'global');
    } else if (p === '/page/foreign-flow') { group = 'stock'; view = 'analysis'; }
    else if (p === '/page/pattern-scan') { group = 'stock'; view = 'scanner'; if (old === 'auto') q.set('menu', 'auto'); }
    else if (p === '/page/strategy-search') { group = 'stock'; view = 'strategy'; }
    else if (p === '/page/stock-search') {
      if (q.get('tool') === 'independent-chart') { group = 'tools'; view = 'chart'; }
      else { group = 'stock'; view = q.get('tool') === 'index-compare' ? 'compare' : 'quote'; }
      q.delete('tool');
    } else if (p === '/page/auto-trader') {
      group = 'admin';
      if (!old) view = 'account';
      else if (old === 'site-colors') view = 'colors';
      else if (old === 'system-map') { view = 'system'; q.delete('tab'); }
      else if (old === 'system-health') { view = 'system'; if (q.get('tab') !== 'clean') q.set('tab', 'detail'); }
    }
    if (!view) return null;
    q.delete('view');
    var rest = q.toString();
    return { group: group, url: '/page/' + group + '?view=' + view + (rest ? '&' + rest : '') };
  }
  function modern(path, search) {
    var hit = toGroup(path, search);
    return hit && SWITCHED[hit.group] ? hit.url : '';
  }
  // 화면 안에서 보기(탭)를 바꿀 때 주소에 남긴다. 화면은 기존 매개변수로 넘기고, 대분류 주소에서는 새 형식으로 바꿔 쓴다.
  function writeQuery(q) {
    var loc = global.location, search = '?' + q.toString(), hit = find(loc.pathname, loc.search) ? toGroup(resolve(loc.pathname, loc.search), search) : null;
    global.history.replaceState(global.history.state, '', (hit ? hit.url : loc.pathname + (search === '?' ? '' : search)) + (loc.hash || ''));
  }
  // 즐겨찾기·이미 보낸 링크로 옛 주소에 들어오면 다시 불러오지 않고 주소 표시만 새 주소로 바꾼다(로그인 복귀용 #값 보존).
  try {
    var next = modern(global.location.pathname, global.location.search);
    if (next) global.history.replaceState(global.history.state, '', next + (global.location.hash || ''));
  } catch (e) { /* 옛 주소 그대로도 화면은 열린다 */ }
  global.NineRoute = {
    resolve: resolve,
    query: function (path, search) { return arguments.length ? query(path, search) : query(global.location.pathname, global.location.search); },
    modern: modern,
    writeQuery: writeQuery,
    path: function () { return resolve(global.location.pathname, global.location.search); },
    title: function () { var hit = find(global.location.pathname, global.location.search); return hit ? titleOf(hit) : ''; },
    // 화면 맨 위 큰 글씨. 메뉴·브라우저 탭 이름(title)과 다르게 쓸 때만 heading을 둔다.
    heading: function () { var hit = find(global.location.pathname, global.location.search); return hit ? hit.screen.heading || titleOf(hit) : ''; },
    // 화면 제목 위의 작은 영문 표시(대동여지도의 9PAY MARKET ATLAS와 같은 모양). 대분류에 없는 캘린더만 주소로 정한다.
    eyebrow: function () {
      var hit = find(global.location.pathname, global.location.search);
      return hit ? hit.screen.eyebrow || '' : /^\/pages?\/stock-calendar$/.test(clean(global.location.pathname)) ? '9PAY MARKET CALENDAR' : '';
    },
    // 지금 주소가 안내 문서면 원본 파일 경로, 아니면 ''. fileUrl은 그 반대(파일 → 사이트 주소)다.
    file: function () { var hit = find(global.location.pathname, global.location.search); return (hit && hit.screen.file) || ''; },
    fileUrl: function (file) {
      var views = GROUPS.admin.views, view = Object.keys(views).filter(function (k) { return views[k].file && views[k].file === file; })[0];
      return view ? '/page/admin?view=' + view : '';
    }
  };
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
  tag.src = 'https://goodbyestarwars.github.io/tistory-ticker/js/access-gate.js?v=20261227-group-url2';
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

/* NineColors(2026-12-27 사용자 요청 "색감 통일 + 관리자 화면에서 변경"): 사이트 공통 색의 단일 출처.
 * 관리자가 저장한 색(VM /site-colors)을 공통 토큰과 --nc-*(라이트)·--nd-*(다크) 연결 색에 한 번에 적용한다.
 * 저장된 색이 없으면 아무것도 정의하지 않아 CSS에 적힌 원래 색이 그대로 나온다. CSS 연결은 scripts/link_site_colors.py.
 * 화면 깜박임을 막으려고 지난번에 받은 색을 먼저 적용하고 서버 값으로 맞춘다. 설정 화면은 js/color-settings.js. */
(function (global) {
  'use strict';
  var d = global.document;
  if (!d || global.NineColors) return;
  var URL_ = 'https://goodbyestar.cloud/site-colors', SAVED = 'nine-site-colors', DRAFT = 'nine-site-colors-draft';
  // [이름, 화면 표시, 라이트 기본, 다크 기본] - 다크 기본이 null이면 라이트에서만 정한다.
  var SLOTS = [
    ['page', '페이지 배경', '#FEFDFA', '#0F1011'], ['card', '카드 박스', '#FFFFFF', '#1A1B1D'], ['inner', '카드 안쪽 상자', '#FFFFFF', '#242527'],
    ['panel', '패널, 표 머리', '#FAF8F3', '#202123'], ['line', '테두리, 구분선', '#ECE8E1', '#2F3134'],
    ['strong', '제목', '#1C2827', '#F5F5F4'], ['ink', '본문', '#273332', '#F5F5F4'], ['sub', '보조 글자', '#656A75', '#C4C5C7'], ['mute', '흐린 글자', '#8A8F98', '#9C9EA2'],
    ['accent', '강조, 주요 버튼', '#075759', '#26364A'], ['select', '선택된 칸', '#ECE8E1', '#3A3B3F'], ['hover', '마우스 올린 칸', '#F6F3EC', '#2B2C2F'],
    ['up', '상승 숫자', '#C8372D', '#E8A39E'], ['down', '하락 숫자', '#1261C4', '#86AEE1'], ['barUp', '상승 막대', '#E8A39E', null], ['barDown', '하락 막대', '#86AEE1', null],
    ['candleUp', '상승 봉', '#E88D86', '#E88D86'], ['candleDown', '하락 봉', '#79A7DE', '#79A7DE'],
    ['link', '링크, 파란 강조', '#2563EB', '#93C5FD'], ['ok', '정상, 완료', '#1A7F4B', '#5FCF8F'], ['warn', '주의', '#B45309', '#F0B35C'], ['bad', '이상, 오류', '#C0392B', '#F07A70'],
    ['violet', '분류 보라', '#6D4FC4', '#B9A5F0'], ['teal', '분류 청록', '#0F766E', '#5CC4BC'], ['pink', '분류 분홍', '#B83280', '#E59ABF'],
    ['infoBg', '파란 바탕', '#EAF2FE', '#1C2B44'], ['okBg', '초록 바탕', '#E6F4EA', '#20352A'], ['warnBg', '노란 바탕', '#FFF4D6', '#3A3018'], ['badBg', '붉은 바탕', '#FDE8E6', '#40231F'], ['violetBg', '보라 바탕', '#EEEBFB', '#2C2644']
  ];
  // 공통 토큰 ← 색 이름. 값 앞의 rgb:는 "r, g, b" 형식, deep:은 막대 위 글자용 진한 색, soft:는 그래프 면용 옅은 색(20%).
  var TOKENS = {
    light: { page: '--soft-bg --page-bg', card: '--soft-card --surface --ui-glass-surface --ui-card-surface --pb-cap --pb-well', inner: '--ui-inner-surface', panel: '--ui-glass-panel --ui-panel-surface --ui-accent-soft',
      line: '--soft-line --rule --ui-border --ui-rule', strong: '--text-strong --pb-ink rgb:--np-ink rgb:--nc-strong-rgb', ink: '--soft-ink --text-main --ui-ink', sub: '--text-sub --ui-muted --pb-mute',
      accent: '--soft-accent --accent-dark --ui-focus', link: '--pb-key', select: '--pb-on', hover: '--pb-cap-hi --table-hover', up: '--num-up deep:--text-up', down: '--num-down deep:--text-down',
      barUp: '--bar-up', barDown: '--bar-down', candleUp: '--chart-ohlc-fill-up soft:--chart-fill-up', candleDown: '--chart-ohlc-fill-down soft:--chart-fill-down' },
    dark: { page: '--dk-bg', link: '--pb-key', card: '--dk-card --pb-on', inner: '--dk-inner --pb-well', panel: '--dk-panel --table-even', line: '--dk-line', strong: '--text-strong --pb-ink', ink: '--dk-text rgb:--dk-ink-rgb', sub: '--dk-sub --pb-mute', mute: '--dk-mute',
      accent: '--accent-dark', select: '--dk-active --pb-cap', hover: '--dk-hover --table-hover', up: '--dk-up rgb:--dk-up-rgb --nd-barUp', down: '--dk-down rgb:--dk-down-rgb --nd-barDown',
      candleUp: '--chart-ohlc-fill-up soft:--chart-fill-up', candleDown: '--chart-ohlc-fill-down soft:--chart-fill-down' }
  };
  // 색상 설정과 상관없이 원래 색으로 두는 화면(2026-12-28 사용자 지시): 시장 이야기 목록과 글, 경제 이야기, 대화방.
  // 이 화면에서는 상단 메뉴·하단 탭·관심종목 서랍만 설정 색을 따른다. 경제 이야기 본문은 js/story-page.js의 창 안이라 거기서도 색을 보내지 않는다.
  var CHROME = ' :is(.navbar,.sidebar-left,.mtab-bar,.mtab-drawer,.global-watchlist-drawer)';
  function fixed() {
    var path = (global.location && global.location.pathname) || '';
    try { path = decodeURIComponent(path); } catch (e) { /* 받은 주소 그대로 */ }
    if (/^\/(guestbook|pages?\/story|category\/마켓 브리핑)(\/|$)/.test(path)) return true;
    var badge = d.querySelector && d.querySelector('.post-single-header .post-cat-badge');   // 시장 이야기 글은 주소가 번호뿐이라 분류로 안다
    return !!badge && badge.textContent.replace(/\s+/g, ' ').trim() === '마켓 브리핑';
  }
  var active = null, drafting = false;

  function defaults() {
    var out = { light: {}, dark: {} };
    SLOTS.forEach(function (s) { out.light[s[0]] = s[2]; if (s[3]) out.dark[s[0]] = s[3]; });
    return out;
  }
  // 색 이름이 늘어나기 전에 저장한 값에는 새 색의 기본값을 채운다.
  function complete(colors) {
    if (!colors || !colors.light || !colors.dark) return colors;
    var out = defaults();
    ['light', 'dark'].forEach(function (mode) { Object.keys(out[mode]).forEach(function (key) { if (colors[mode][key]) out[mode][key] = colors[mode][key]; }); });
    return out;
  }
  // 저장소·서버 값은 모든 항목이 #RRGGBB일 때만 쓴다. 하나라도 어긋나면 원래 색으로 둔다.
  function valid(colors) {
    return !!colors && SLOTS.every(function (s) {
      return ['light', 'dark'].every(function (mode, i) { return !s[2 + i] || (colors[mode] && /^#[0-9a-f]{6}$/i.test(colors[mode][s[0]])); });
    });
  }
  function rgb(hex) { return [1, 3, 5].map(function (i) { return parseInt(hex.substr(i, 2), 16); }); }
  function mix(a, b, t) {   // a에서 b 쪽으로 t만큼 섞은 색
    var x = rgb(a), y = rgb(b);
    return '#' + x.map(function (c, i) { return ('0' + Math.round(c + (y[i] - c) * t).toString(16)).slice(-2); }).join('').toUpperCase();
  }
  function css(colors) {
    if (!valid(colors)) return '';
    var only = fixed() ? CHROME : '';
    return ['light', 'dark'].map(function (mode) {
      var body = '';
      SLOTS.forEach(function (s, n) {
        var key = s[0], value = s[mode === 'light' ? 2 : 3] && colors[mode][key];
        if (!value) return;
        body += (mode === 'light' ? '--nc-' : '--nd-') + key + ':' + value + ';';
        (TOKENS[mode][key] || '').split(' ').filter(Boolean).forEach(function (token) {
          var part = token.split(':'), name = part.pop();
          body += name + ':' + (part[0] === 'rgb' ? rgb(value).join(', ')
            : part[0] === 'deep' ? 'rgb(' + rgb(value).map(function (c) { return Math.round(c * .8); }).join(', ') + ')'
            : part[0] === 'soft' ? mix(value, '#FFFFFF', .8) : value) + ';';
        });
      });
      if (mode === 'light') body += '--nc-top:' + mix(colors.light.page, '#FFFFFF', .7) + ';';   // 상단 메뉴 줄: 페이지 배경 계열의 가장 밝은 톤(2026-12-28 사용자 지시)
      return (mode === 'light' ? 'html:root:not(.dark)' : 'html:root.dark') + only + '{' + body + '}';
    }).join('\n');
  }
  function apply(colors) {
    var text = css(colors), el = d.getElementById('nine-site-colors');
    active = text ? colors : null;
    if (global.dispatchEvent && global.Event) global.dispatchEvent(new global.Event('ninecolors:change'));   // 이야기 창(js/story-page.js)이 받는다
    if (!text) { if (el) el.remove(); return; }
    if (!el) { el = d.createElement('style'); el.id = 'nine-site-colors'; (d.head || d.documentElement).appendChild(el); }
    if (el.textContent !== text) el.textContent = text;
  }
  function read(key) { try { return JSON.parse(global.localStorage.getItem(key) || 'null'); } catch (e) { return null; } }
  function write(key, value) {
    try { value ? global.localStorage.setItem(key, JSON.stringify(value)) : global.localStorage.removeItem(key); return true; } catch (e) { return false; }
  }
  // 지금 화면 모드의 색(그래프용, 화면은 NineUI.chartTone을 부른다). 저장된 색이 없으면 기본 색이고 CSS 기본값과 같다. dark를 주면 그 모드의 색.
  var BASE = defaults();
  function value(key, dark) {
    var mode = (dark == null ? d.documentElement.classList.contains('dark') : dark) ? 'dark' : 'light';
    return (active && !fixed() && active[mode][key]) || BASE[mode][key];
  }
  function saved(data) {
    var colors = complete(data && data.colors), keep = valid(colors) ? { colors: colors, revision: data.revision } : null;
    write(SAVED, keep);
    if (!drafting) apply(keep && keep.colors);
  }
  // 저장 전 미리보기: 이 브라우저에서만 다른 화면까지 색을 입혀 본다.
  function draft(colors) {
    if (colors && (!valid(colors) || !write(DRAFT, colors))) return false;
    if (!colors) write(DRAFT, null);
    drafting = !!colors;
    var keep = read(SAVED);
    apply(colors || (keep && keep.colors));
    badge();
    return true;
  }
  function badge() {
    var el = d.getElementById('nine-color-draft');
    if (!drafting || d.getElementById('color-settings')) { if (el) el.remove(); return; }   // 설정 화면에는 자체 저장 막대가 있다
    if (el || !d.body) return;
    el = d.createElement('div');
    el.id = 'nine-color-draft'; el.setAttribute('role', 'status');
    el.style.cssText = 'position:fixed;left:50%;bottom:calc(76px + env(safe-area-inset-bottom, 0px));transform:translateX(-50%);z-index:1900;display:flex;gap:14px;align-items:center;white-space:nowrap;padding:10px 16px;border-radius:12px;background:#1c2827;color:#fff;font:600 13px/1.4 var(--font-ui,sans-serif)';
    el.innerHTML = '<span>저장 전 색 미리보기</span><a href="/page/admin?view=colors" style="color:#fff;text-decoration:underline">색상 설정</a>'
      + '<button type="button" style="border:0;padding:0;background:none;color:#fff;font:inherit;text-decoration:underline;cursor:pointer">끄기</button>';
    el.querySelector('button').addEventListener('click', function () { draft(null); });
    d.body.appendChild(el);
  }

  var kept = complete(read(DRAFT));
  // 색상 설정의 스타일 미리보기 창(js/color-settings.js)은 저장된 색 대신 그 창에 건네받은 색을 쓴다.
  var given = null;
  try { given = global.frameElement && global.frameElement.nineColors; } catch (e) { /* 다른 주소에 끼워진 화면 */ }
  if (valid(given)) kept = given; else given = null;
  drafting = valid(kept);
  if (!drafting) kept = complete((read(SAVED) || {}).colors);
  apply(kept);
  if (d.readyState === 'loading') d.addEventListener('DOMContentLoaded', function () { apply(active); });   // 글 분류를 읽은 뒤 다시 정한다
  if (drafting && !given) { if (d.body) badge(); else d.addEventListener('DOMContentLoaded', badge); }
  global.NineColors = { url: URL_, slots: SLOTS, defaults: defaults, complete: complete, valid: valid, css: css, apply: apply, value: value, mix: mix, saved: saved, draft: draft,
    current: function () { return active; }, isDraft: function () { return drafting; } };
  if (global.NineHttp && typeof global.fetch === 'function') {
    global.NineHttp.json(URL_, { timeoutMs: 8000 }).then(function (b) { if (b && b.data) saved(b.data); }).catch(function () { /* 지난번 색 유지 */ });
  }
})(typeof window !== 'undefined' ? window : globalThis);

/* 2026-12-11 홈 '시장 이야기'·'경제이야기' 카드형(사용자 지시): 스타일은 css/home-editorial.css(soft-ui 다음),
   NineHomeBriefing 빌더는 js/home-editorial.js가 소유한다. skin-main·guest-home은 NineHomeEditorialReady를 기다린다. */
(function (global) {
  var d = global.document;
  if (!d || d.getElementById('nine-home-editorial-css')) return;
  var version = '20261224-story-title';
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
  function krxPrice(value, down) {
    var p = Number(value);
    if (!(p > 0)) return null;
    var tick = p < 2000 ? 1 : p < 5000 ? 5 : p < 20000 ? 10 : p < 50000 ? 50 : p < 200000 ? 100 : p < 500000 ? 500 : 1000;
    return (down ? Math.floor(p / tick + 1e-6) : Math.round(p / tick)) * tick;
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
  // 그래프 색(2026-12-27 "그래프도 연결"): 스크립트가 그리는 선·봉·격자가 관리자 '색상 설정'(NineColors)을 따른다.
  // 차트에 색 코드를 직접 적지 말고 이 함수들을 쓴다. SVG 문자열에는 var(--num-up)·var(--num-down)을 쓰면 된다.
  // 이동평균선처럼 선을 구분하려고 정한 색은 대상이 아니다.
  var TONES = { up: '#C8372D', down: '#1261C4', candleUp: '#E88D86', candleDown: '#79A7DE', ink: '#273332', sub: '#656A75', line: '#ECE8E1' };
  // solid: 흰 글자를 얹는 이름표용. 다크 모드의 옅은 색은 흰 글자가 안 보여 라이트 색과 반씩 섞는다.
  function chartTone(key, solid) {
    var colors = global.NineColors, tone = colors ? colors.value(key) : TONES[key];
    return colors && solid ? colors.mix(tone, colors.value(key, false), .5) : tone;
  }
  function chartToneRgb(key, solid) {
    var hex = chartTone(key, solid);
    return [1, 3, 5].map(function (i) { return parseInt(hex.substr(i, 2), 16); }).join(',');
  }
  // 봉 한 벌: 몸통은 봉 색, 테두리·꼬리는 상승·하락 색.
  function candleColors() {
    var up = chartTone('up'), down = chartTone('down');
    return { upColor: chartOhlcFill(true), downColor: chartOhlcFill(false), borderUpColor: up, borderDownColor: down, wickUpColor: up, wickDownColor: down };
  }
  // 이미 상승·하락 색으로 그린 선 하나를 다크 전환·설정 변경 때 새 색으로 바꾼다. 다른 색이면 아무것도 하지 않는다.
  function followTone(chart, color, apply) {
    var key = color === chartTone('up') ? 'up' : color === chartTone('down') ? 'down' : '';
    if (key) onChartColors(chart, function () { apply(chartTone(key)); });
  }
  // paint를 바로 한 번 부르고, 다크 전환·색상 설정 변경 때 다시 부른다. 차트가 화면에서 사라지면 저절로 빠진다.
  var painted = null;
  function onChartColors(chart, paint) {
    paint();
    var root = chart && typeof chart.chartElement === 'function' && chart.chartElement();
    if (!root || !global.document) return;
    function alive(row) { return row.root.isConnected; }
    if (!painted) {
      painted = [];
      var repaint = function () {
        painted = painted.filter(alive);
        painted.forEach(function (row) { try { row.paint(); } catch (e) { /* 한 차트의 오류가 다른 차트를 막지 않게 */ } });
      };
      var html = global.document.documentElement, dark = html.classList.contains('dark');
      if (global.MutationObserver) new global.MutationObserver(function () {
        if (dark === html.classList.contains('dark')) return;
        dark = !dark; repaint();
      }).observe(html, { attributes: true, attributeFilter: ['class'] });
      global.addEventListener('ninecolors:change', repaint);
    }
    painted = painted.filter(alive);
    painted.push({ root: root, paint: paint });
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

  // 홈의 뉴스 카드(HomeWeeklyReport)를 다른 화면에서 쓸 때 부른다. 스타일이 준비된 뒤에 넘겨준다.
  var newsCardLoad = null;
  function loadNewsCards() {
    if (newsCardLoad) return newsCardLoad;
    var scriptJob = global.HomeWeeklyReport ? Promise.resolve() : new Promise(function (resolve, reject) {
      var script = document.createElement('script');
      script.src = 'https://goodbyestarwars.github.io/tistory-ticker/js/home-weekly-report.js?v=20261227-news-cards';
      script.onload = function () { global.HomeWeeklyReport ? resolve() : reject(new Error('News cards unavailable')); };
      script.onerror = function () { script.remove(); reject(new Error('News cards load failed')); };
      document.head.appendChild(script);
    });
    newsCardLoad = scriptJob.then(function () {
      var cards = global.HomeWeeklyReport;
      cards.ensureStyle();
      return new Promise(function (resolve) { cards.whenStyleReady(function () { resolve(cards); }); });
    });
    newsCardLoad.catch(function () { newsCardLoad = null; });
    return newsCardLoad;
  }

  // One shared on-demand company matcher for the public home and economic-news timeline.
  var newsStockLoad = null;
  function loadNewsStocks() {
    if (newsStockLoad) return newsStockLoad;
    var scriptJob = global.NineNewsStocks ? Promise.resolve(global.NineNewsStocks) : new Promise(function (resolve, reject) {
      var script = document.createElement('script');
      script.src = 'https://goodbyestarwars.github.io/tistory-ticker/js/news-stock-matcher.js?v=20261226-news-tags';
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
  // 사이트 공통 아이콘(2026-12-24 사용자 지시). UIcons Solid Rounded by Flaticon - 출처는 푸터와 legal/opensource-license.html에 표기한다.
  // 새 아이콘도 같은 묶음에서 골라 여기에만 추가한다. 색은 놓인 자리의 글자색(currentColor)을 따른다.
  var ICON_PATHS = {
    home: 'M12 14.72Q10.83 14.72 10.06 15.52Q9.29 16.33 9.29 17.5V23H14.79V17.5Q14.79 16.33 13.98 15.52Q13.17 14.72 12 14.72ZM16.62 17.5V23H20.28Q21.38 23 22.19 22.19Q23 21.39 23 20.21V11.86Q23 11.12 22.48 10.61L14.71 2.18Q13.69 1.08 12.15 1Q10.61 0.93 9.51 1.96L1.52 10.61Q1 11.12 1 11.93V20.21Q1 21.39 1.81 22.19Q2.62 23 3.79 23H7.38V17.5Q7.45 16.25 8.04 15.23Q8.63 14.2 9.65 13.58Q10.68 12.96 11.89 12.92Q13.1 12.88 14.2 13.47Q15.3 14.06 15.92 15.16Q16.55 16.25 16.62 17.5ZM12 14.72Q10.83 14.72 10.06 15.52Q9.29 16.33 9.29 17.5V23H14.79V17.5Q14.79 16.33 13.98 15.52Q13.17 14.72 12 14.72Z',
    market: 'M23 22.03Q23 22.47 22.74 22.73Q22.49 22.98 22.12 22.98H3.79Q2.61 22.98 1.81 22.18Q1 21.37 1 20.2V1.86Q1 1.35 1.44 1.13Q1.88 0.91 2.36 1.13Q2.83 1.35 2.83 1.94V20.2Q2.83 20.64 3.09 20.89Q3.35 21.15 3.71 21.15H22.12Q22.49 21.15 22.74 21.41Q23 21.66 23 22.1ZM20.29 5.53H16.62Q16.03 5.6 15.81 6.04Q15.59 6.48 15.81 6.92Q16.03 7.36 16.62 7.44H19.85L15.37 11.69Q15.15 11.98 14.75 11.98Q14.35 11.98 14.13 11.69L12.95 10.88Q12.22 10.15 11.05 10.19Q9.87 10.22 9.14 10.96L4.96 14.99Q4.67 15.28 4.67 15.65Q4.67 16.02 4.92 16.27Q5.18 16.53 5.55 16.57Q5.91 16.6 6.21 16.31L10.46 12.28Q10.68 11.98 11.08 11.98Q11.49 11.98 11.71 12.28L12.88 13.08Q13.61 13.82 14.79 13.78Q15.96 13.74 16.69 13.01L21.17 8.68V11.98Q21.17 12.57 21.61 12.79Q22.05 13.01 22.52 12.79Q23 12.57 23 11.98V8.32Q23 7.14 22.19 6.34Q21.39 5.53 20.21 5.53Z',
    stocks: 'M23 22.05Q23 22.49 22.74 22.74Q22.49 23 22.12 23H5.62Q4.37 23 3.31 22.38Q2.25 21.75 1.62 20.69Q1 19.63 1 18.38V1.88Q1 1.51 1.26 1.26Q1.51 1 1.92 1Q2.32 1 2.58 1.26Q2.83 1.51 2.83 1.88V18.38Q2.83 19.55 3.64 20.36Q4.45 21.17 5.62 21.17H22.12Q22.49 21.17 22.74 21.42Q23 21.68 23 22.05ZM14.79 11.05V5.55Q14.79 4.81 15.3 4.26Q15.81 3.71 16.62 3.71V1.88Q16.62 1.51 16.88 1.26Q17.13 1 17.5 1Q17.87 1 18.16 1.26Q18.45 1.51 18.45 1.88V3.71Q19.19 3.71 19.74 4.26Q20.29 4.81 20.29 5.55V11.05Q20.29 11.85 19.74 12.37Q19.19 12.88 18.45 12.88V14.71Q18.45 15.15 18.16 15.41Q17.87 15.67 17.5 15.67Q17.13 15.67 16.88 15.41Q16.62 15.15 16.62 14.71V12.88Q15.81 12.88 15.3 12.37Q14.79 11.85 14.79 11.05ZM6.5 13.83V5.55Q6.5 4.81 7.05 4.26Q7.6 3.71 8.33 3.71V1.88Q8.33 1.51 8.59 1.26Q8.85 1 9.25 1Q9.65 1 9.91 1.26Q10.17 1.51 10.17 1.88V3.71Q10.9 3.71 11.45 4.26Q12 4.81 12 5.55V13.83Q12 14.57 11.45 15.12Q10.9 15.67 10.17 15.67V17.5Q10.17 17.87 9.91 18.12Q9.65 18.38 9.25 18.38Q8.85 18.38 8.59 18.12Q8.33 17.87 8.33 17.5V15.67Q7.6 15.67 7.05 15.12Q6.5 14.57 6.5 13.83Z',
    tools: 'M1.53 2.7 2.7 1.46Q3.07 1.09 3.61 1.02Q4.16 0.95 4.68 1.24L8.19 3.29Q8.7 3.58 9 4.06Q9.29 4.53 9.29 5.12V7.98L13.61 12.3Q14.34 11.93 15.22 12.08Q16.1 12.22 16.69 12.81L22.11 18.23Q22.84 18.96 22.95 20.06Q23.06 21.16 22.4 21.96Q21.59 22.92 20.39 22.99Q19.18 23.06 18.3 22.18L12.81 16.69Q12.22 16.11 12.07 15.23Q11.93 14.35 12.29 13.54L7.97 9.22H5.12Q4.53 9.22 4.05 8.97Q3.58 8.71 3.28 8.2L1.23 4.68Q0.94 4.17 1.01 3.62Q1.09 3.07 1.53 2.7ZM11.12 5.12V7.17L14.12 10.25Q15.15 10.1 16.17 10.43Q17.2 10.76 18.01 11.49L19.98 13.54Q21.3 12.59 22.11 11.2Q22.91 9.81 22.99 8.12Q23.06 7.1 22.77 6Q22.69 5.78 22.4 5.56Q22.11 5.34 21.7 5.34Q21.3 5.34 20.93 5.71L17.93 8.71Q17.35 9.29 16.58 9.29Q15.81 9.29 15.3 8.75Q14.78 8.2 14.75 7.43Q14.71 6.66 15.3 6.07L18.3 3.07Q18.66 2.7 18.66 2.34Q18.66 1.97 18.44 1.64Q18.23 1.31 18.01 1.31Q16.98 1.02 15.88 1.02Q14.34 1.09 13.03 1.75Q11.71 2.41 10.75 3.58Q11.12 4.31 11.12 5.12ZM10.24 14.13 8.12 12 1.82 18.3Q1.01 19.11 1.01 20.24Q1.01 21.38 1.82 22.18Q2.63 22.99 3.76 22.99Q4.9 22.99 5.7 22.18L10.83 17.06Q10.02 15.67 10.24 14.13Z',
    calendar: 'M1 18.38Q1 19.63 1.62 20.69Q2.25 21.75 3.31 22.38Q4.37 23 5.55 23H18.45Q19.63 23 20.69 22.38Q21.75 21.75 22.38 20.69Q23 19.63 23 18.45V10.17H1ZM16.62 14.27Q17.13 14.27 17.54 14.68Q17.94 15.08 17.94 15.67Q17.94 16.25 17.54 16.66Q17.13 17.06 16.58 17.06Q16.03 17.06 15.63 16.66Q15.23 16.25 15.23 15.67Q15.23 15.08 15.63 14.68Q16.03 14.27 16.62 14.27ZM12 14.27Q12.59 14.27 12.99 14.68Q13.39 15.08 13.39 15.67Q13.39 16.25 12.99 16.66Q12.59 17.06 12 17.06Q11.41 17.06 11.01 16.66Q10.61 16.25 10.61 15.67Q10.61 15.08 11.01 14.68Q11.41 14.27 12 14.27ZM7.45 14.27Q7.97 14.27 8.37 14.68Q8.77 15.08 8.77 15.67Q8.77 16.25 8.37 16.66Q7.97 17.06 7.42 17.06Q6.87 17.06 6.46 16.66Q6.06 16.25 6.06 15.67Q6.06 15.08 6.46 14.68Q6.87 14.27 7.45 14.27ZM18.45 2.83H17.5V1.88Q17.5 1.51 17.24 1.26Q16.99 1 16.58 1Q16.18 1 15.92 1.26Q15.67 1.51 15.67 1.88V2.83H8.33V1.88Q8.33 1.51 8.08 1.26Q7.82 1 7.42 1Q7.01 1 6.76 1.26Q6.5 1.51 6.5 1.88V2.83H5.62Q4.37 2.83 3.31 3.46Q2.25 4.08 1.62 5.14Q1 6.21 1 7.38V8.33H23V7.38Q23 6.21 22.38 5.14Q21.75 4.08 20.69 3.46Q19.63 2.83 18.45 2.83Z',
    chat: 'M19.33 1H4.67Q3.13 1 2.06 2.06Q1 3.13 1 4.67V15.67Q1 17.21 2.06 18.27Q3.13 19.33 4.67 19.33H7.31L11.41 22.78Q11.63 23 12 23Q12.37 23 12.59 22.78L16.69 19.33H19.33Q20.87 19.33 21.94 18.27Q23 17.21 23 15.67V4.67Q23 3.13 21.94 2.06Q20.87 1 19.33 1ZM7.45 5.55H12Q12.37 5.62 12.66 5.88Q12.95 6.13 12.95 6.5Q12.95 6.87 12.66 7.16Q12.37 7.45 12 7.45H7.45Q7.01 7.38 6.76 7.12Q6.5 6.87 6.5 6.5Q6.5 6.13 6.76 5.84Q7.01 5.55 7.45 5.55ZM16.62 14.71H7.45Q7.01 14.79 6.76 14.49Q6.5 14.2 6.5 13.83Q6.5 13.47 6.76 13.17Q7.01 12.88 7.45 12.88H16.62Q16.99 12.88 17.24 13.17Q17.5 13.47 17.5 13.83Q17.5 14.2 17.24 14.46Q16.99 14.71 16.62 14.71ZM16.62 11.05H7.45Q7.01 11.05 6.76 10.79Q6.5 10.53 6.5 10.17Q6.5 9.8 6.76 9.51Q7.01 9.21 7.45 9.21H16.62Q16.99 9.21 17.24 9.51Q17.5 9.8 17.5 10.17Q17.5 10.53 17.24 10.83Q16.99 11.12 16.62 11.12Z',
    my: 'M6.54 6.5Q6.54 7.97 7.27 9.25Q8 10.53 9.29 11.27Q10.57 12 12.04 12Q13.5 12 14.79 11.27Q16.07 10.53 16.8 9.25Q17.54 7.97 17.54 6.5Q17.54 5.03 16.8 3.75Q16.07 2.47 14.79 1.73Q13.5 1 12.04 1Q10.57 1 9.29 1.73Q8 2.47 7.27 3.75Q6.54 5.03 6.54 6.5ZM12.04 13.83Q9.76 13.83 7.89 14.93Q6.02 16.03 4.92 17.94Q3.82 19.85 3.75 22.12Q3.82 22.49 4.08 22.74Q4.34 23 4.7 23H19.37Q19.74 23 19.99 22.74Q20.25 22.49 20.25 22.12Q20.25 19.85 19.15 17.94Q18.05 16.03 16.18 14.93Q14.31 13.83 12.04 13.83Z',
    admin: 'M18.01 2.98 12.29 1.07Q12 0.93 11.71 1.07L5.99 2.98Q4.59 3.42 3.71 4.63Q2.83 5.84 2.83 7.31V12Q2.83 15.08 5.03 17.87Q6.65 19.92 9.21 21.53Q10.53 22.41 11.63 22.93Q12 23.07 12.37 22.93Q13.47 22.41 14.79 21.53Q17.35 19.92 18.97 17.87Q21.17 15.08 21.17 12V7.31Q21.17 5.84 20.29 4.63Q19.41 3.42 18.01 2.98ZM16.33 9.87 12.44 13.83Q11.93 14.35 11.19 14.35H11.12Q10.39 14.35 9.95 13.76L7.82 11.56Q7.38 11.19 7.53 10.68Q7.67 10.17 8.22 10.02Q8.77 9.87 9.14 10.31L11.19 12.44L15.01 8.63Q15.3 8.33 15.67 8.33Q16.03 8.33 16.29 8.63Q16.55 8.92 16.55 9.29Q16.55 9.65 16.33 9.87Z',
    bell: 'M7.97 20.21Q8.48 21.53 9.62 22.27Q10.76 23 12.15 23Q13.54 23 14.68 22.27Q15.81 21.53 16.33 20.21ZM21.68 12.52 20.07 7.24Q19.55 5.4 18.31 3.98Q17.06 2.55 15.3 1.74Q13.54 0.93 11.63 1.01Q9.73 1.08 8.01 1.92Q6.28 2.77 5.11 4.27Q3.94 5.77 3.5 7.68L2.25 12.74Q2.03 13.76 2.25 14.79Q2.47 15.82 3.13 16.66Q3.79 17.5 4.74 17.94Q5.7 18.38 6.72 18.38H17.28Q18.38 18.45 19.33 17.94Q20.29 17.43 20.95 16.55Q21.61 15.67 21.79 14.61Q21.97 13.54 21.68 12.52Z',
    search: 'M10.18 19.34Q11.79 19.34 13.25 18.82Q14.72 18.31 15.97 17.28L21.46 22.71Q21.75 23 22.12 23Q22.49 23 22.74 22.74Q23 22.49 23 22.08Q23 21.68 22.71 21.46L17.28 15.97Q18.82 14.06 19.23 11.64Q19.63 9.22 18.75 6.95Q17.87 4.68 15.97 3.11Q14.06 1.53 11.64 1.13Q9.22 0.72 6.95 1.6Q4.68 2.48 3.11 4.39Q1.53 6.29 1.13 8.71Q0.72 11.13 1.6 13.4Q2.48 15.67 4.39 17.28Q5.63 18.31 7.1 18.82Q8.56 19.34 10.18 19.34Z',
    write: 'M2.1 18.51Q1 19.62 1 21.09V23H2.91Q4.38 23 5.49 21.9L17.78 9.68L14.32 6.22ZM22.26 1.74Q21.6 1 20.61 1Q19.62 1 18.88 1.74L15.64 4.97L19.03 8.36L22.26 5.12Q23 4.38 23 3.39Q23 2.4 22.26 1.74Z',
    palette: 'M12 2.2C12 2.2 4.6 10 4.6 15a7.4 7.4 0 0 0 14.8 0C19.4 10 12 2.2 12 2.2ZM12 5C14 7.3 17.6 12 17.6 15a5.6 5.6 0 0 1-11.2 0C6.4 12 10 7.3 12 5Z',
    settings: 'M2.47 17.5Q3.05 18.45 4.15 18.78Q5.25 19.11 6.21 18.53L6.65 18.31Q7.82 19.26 9.29 19.77V20.21Q9.21 21.39 10.02 22.19Q10.83 23 12 23Q13.17 23 13.98 22.19Q14.79 21.39 14.71 20.21V19.77Q16.18 19.26 17.35 18.31L17.79 18.53Q18.75 19.11 19.85 18.78Q20.95 18.45 21.53 17.5Q22.12 16.55 21.83 15.45Q21.53 14.35 20.51 13.76L20.14 13.54Q20.36 12 20.14 10.46L20.51 10.24Q21.53 9.65 21.83 8.55Q22.12 7.45 21.53 6.5Q20.95 5.55 19.85 5.22Q18.75 4.89 17.79 5.47L17.35 5.69Q16.18 4.74 14.71 4.23V3.71Q14.71 2.61 13.94 1.81Q13.17 1 12 1Q10.83 1 10.06 1.81Q9.29 2.61 9.29 3.79V4.23Q7.82 4.74 6.65 5.69L6.21 5.47Q5.25 4.89 4.15 5.22Q3.05 5.55 2.47 6.5Q1.88 7.45 2.17 8.55Q2.47 9.65 3.49 10.24L3.86 10.46Q3.64 12 3.86 13.54L3.49 13.76Q2.47 14.35 2.17 15.45Q1.88 16.55 2.47 17.5ZM12 8.33Q13.54 8.33 14.6 9.4Q15.67 10.46 15.67 12Q15.67 13.54 14.6 14.6Q13.54 15.67 12 15.67Q10.46 15.67 9.4 14.6Q8.33 13.54 8.33 12Q8.33 10.46 9.4 9.4Q10.46 8.33 12 8.33Z',
    logout: 'M21.9 9.43 18.38 5.84Q18.09 5.62 17.72 5.62Q17.35 5.62 17.1 5.88Q16.84 6.13 16.84 6.5Q16.84 6.87 17.06 7.16L20.65 10.68Q20.8 10.9 20.87 11.05L6.5 11.12Q6.13 11.12 5.84 11.38Q5.55 11.63 5.55 12Q5.55 12.37 5.84 12.62Q6.13 12.88 6.5 12.88H20.95Q20.8 13.1 20.65 13.32L17.06 16.84Q16.77 17.13 16.77 17.5Q16.77 17.87 17.02 18.16Q17.28 18.45 17.68 18.45Q18.09 18.45 18.38 18.16L21.9 14.57Q23 13.54 23 12Q23 10.46 21.9 9.43ZM7.45 21.17H5.62Q4.45 21.17 3.64 20.36Q2.83 19.55 2.83 18.38V5.62Q2.83 4.45 3.64 3.64Q4.45 2.83 5.62 2.83H7.45Q7.82 2.83 8.08 2.58Q8.33 2.32 8.33 1.92Q8.33 1.51 8.08 1.26Q7.82 1 7.45 1H5.62Q4.37 1 3.31 1.62Q2.25 2.25 1.62 3.31Q1 4.37 1 5.62V18.45Q1 19.63 1.62 20.69Q2.25 21.75 3.31 22.38Q4.37 23 5.62 23H7.45Q7.82 23 8.08 22.74Q8.33 22.49 8.33 22.08Q8.33 21.68 8.08 21.42Q7.82 21.17 7.45 21.17Z',
    close: 'M22.44 1.56Q21.89 1 21.19 1Q20.49 1 19.94 1.56L12 9.49L4.06 1.56Q3.51 1 2.81 1Q2.11 1 1.56 1.56Q1 2.11 1 2.81Q1 3.51 1.56 4.06L9.49 12L1.56 19.94Q1 20.49 1 21.19Q1 21.89 1.56 22.44Q2.11 23 2.81 23Q3.51 23 4.06 22.44L12 14.51L19.94 22.44Q20.49 23 21.19 23Q21.89 23 22.44 22.44Q23 21.89 23 21.19Q23 20.49 22.44 19.94L14.51 12L22.44 4.06Q23 3.51 23 2.81Q23 2.11 22.44 1.56Z',
    up: 'M20.62 7.46 15.52 2.36Q14.04 1 12 1Q9.96 1 8.48 2.36L3.38 7.46Q2.81 8.14 2.81 8.99Q2.81 9.85 3.44 10.47Q4.06 11.09 4.91 11.09Q5.76 11.09 6.44 10.53L9.85 7.01V20.85Q9.85 21.75 10.47 22.38Q11.09 23 12 23Q12.91 23 13.53 22.38Q14.15 21.75 14.15 20.96V7.01L17.56 10.53Q18.24 11.09 19.09 11.09Q19.94 11.09 20.56 10.47Q21.19 9.85 21.19 8.99Q21.19 8.14 20.62 7.46Z',
    more: 'M1 12Q1 12.73 1.55 13.28Q2.1 13.83 2.83 13.83Q3.57 13.83 4.12 13.28Q4.67 12.73 4.67 12Q4.67 11.27 4.12 10.72Q3.57 10.17 2.83 10.17Q2.1 10.17 1.55 10.72Q1 11.27 1 12ZM10.17 12Q10.17 12.73 10.72 13.28Q11.27 13.83 12 13.83Q12.73 13.83 13.28 13.28Q13.83 12.73 13.83 12Q13.83 11.27 13.28 10.72Q12.73 10.17 12 10.17Q11.27 10.17 10.72 10.72Q10.17 11.27 10.17 12ZM19.33 12Q19.33 12.73 19.88 13.28Q20.43 13.83 21.17 13.83Q21.9 13.83 22.45 13.28Q23 12.73 23 12Q23 11.27 22.45 10.72Q21.9 10.17 21.17 10.17Q20.43 10.17 19.88 10.72Q19.33 11.27 19.33 12Z',
    world: 'M12 1Q8.99 1 6.46 2.47Q3.93 3.93 2.47 6.46Q1 8.99 1 12Q1 15.01 2.47 17.54Q3.93 20.07 6.46 21.53Q8.99 23 12 23Q15.01 23 17.54 21.53Q20.07 20.07 21.53 17.54Q23 15.01 23 12Q23 8.99 21.53 6.46Q20.07 3.93 17.54 2.47Q15.01 1 12 1ZM14.93 7.38H9.07Q10.24 5.11 12 3.2Q13.76 5.11 14.93 7.38ZM15.67 9.21Q16.11 10.61 16.11 12Q16.11 13.39 15.67 14.79H8.33Q7.89 13.39 7.89 12Q7.89 10.61 8.33 9.29ZM9.65 3.13Q8.04 5.11 7.01 7.45H4.08Q4.96 5.84 6.43 4.74Q7.89 3.64 9.58 3.13ZM2.83 12Q2.83 10.61 3.27 9.21H6.43Q6.06 10.61 6.06 12Q6.06 13.39 6.43 14.79H3.27Q2.83 13.39 2.83 12ZM4.08 16.55H7.01Q8.04 18.89 9.58 20.87Q7.89 20.36 6.43 19.26Q4.96 18.16 4.08 16.62ZM9.07 16.55H14.93Q13.76 18.89 12 20.8Q10.24 18.89 9.07 16.55ZM14.42 20.87Q15.96 18.89 16.99 16.55H19.92Q19.04 18.16 17.57 19.26Q16.11 20.36 14.42 20.87ZM21.17 12Q21.17 13.39 20.73 14.79H17.57Q17.94 13.39 17.94 12Q17.94 10.61 17.57 9.21H20.73Q21.17 10.61 21.17 12ZM16.99 7.38Q15.96 5.11 14.42 3.13Q16.11 3.64 17.57 4.74Q19.04 5.84 19.92 7.38Z',
    briefing: 'M21.39 2.09Q20.58 1.43 19.59 1.17Q18.6 0.92 17.57 1.06L15.96 1.5Q14.64 1.72 13.8 2.75Q12.95 3.78 12.95 5.1V21.08Q12 21.23 11.12 21.08V5.1Q11.12 3.78 10.28 2.75Q9.43 1.72 8.11 1.5L6.43 1.06Q5.4 0.92 4.41 1.17Q3.42 1.43 2.65 2.05Q1.88 2.68 1.44 3.63Q1 4.58 1 5.54V17.27Q1 18.96 2.06 20.24Q3.13 21.52 4.74 21.82L10.53 22.84Q11.27 22.99 12 22.99Q12.73 22.99 13.47 22.84L19.26 21.82Q20.87 21.52 21.94 20.24Q23 18.96 23 17.27V5.54Q23 4.58 22.56 3.63Q22.12 2.68 21.39 2.09ZM7.38 17.42Q7.31 17.71 7.05 17.93Q6.79 18.15 6.5 18.15L3.57 17.49Q3.2 17.42 2.98 17.09Q2.76 16.76 2.83 16.39Q2.91 16.02 3.24 15.8Q3.57 15.58 3.93 15.66L6.72 16.32Q7.09 16.39 7.27 16.72Q7.45 17.05 7.38 17.42ZM9.21 14.04Q9.14 14.34 8.88 14.52Q8.63 14.7 8.33 14.7L3.57 13.75Q3.2 13.68 2.98 13.35Q2.76 13.02 2.83 12.65Q2.91 12.28 3.24 12.1Q3.57 11.92 3.93 11.99L8.55 12.94Q8.92 13.02 9.1 13.31Q9.29 13.6 9.21 14.04ZM9.21 10.38Q9.14 10.67 8.88 10.85Q8.63 11.04 8.33 11.04L3.57 10.08Q3.2 10.01 2.98 9.68Q2.76 9.35 2.83 8.98Q2.91 8.62 3.24 8.43Q3.57 8.25 3.93 8.32L8.55 9.28Q8.92 9.35 9.1 9.64Q9.29 9.94 9.21 10.38ZM9.21 6.71Q9.14 7 8.88 7.22Q8.63 7.44 8.33 7.44L3.57 6.49Q3.2 6.42 2.98 6.09Q2.76 5.76 2.83 5.39Q2.91 5.02 3.24 4.8Q3.57 4.58 3.93 4.66L8.55 5.61Q8.92 5.68 9.1 6.01Q9.29 6.34 9.21 6.71ZM18.6 17.78Q17.13 18.08 15.67 18.37Q15.37 18.37 15.12 18.19Q14.86 18 14.79 17.67Q14.71 17.34 14.9 17.01Q15.08 16.68 15.45 16.61L18.23 15.95Q18.6 15.88 18.93 16.1Q19.26 16.32 19.33 16.68Q19.41 17.05 19.19 17.34Q18.97 17.64 18.6 17.78ZM20.43 13.75Q18.09 14.26 15.67 14.7Q15.37 14.7 15.12 14.52Q14.86 14.34 14.79 13.97Q14.71 13.6 14.9 13.31Q15.08 13.02 15.45 12.94L20.07 11.99Q20.43 11.92 20.76 12.1Q21.09 12.28 21.17 12.65Q21.24 13.02 21.02 13.35Q20.8 13.68 20.43 13.75ZM20.43 10.08Q18.09 10.6 15.67 11.04Q15.37 11.04 15.12 10.85Q14.86 10.67 14.79 10.3Q14.71 9.94 14.9 9.64Q15.08 9.35 15.45 9.28L20.07 8.32Q20.43 8.25 20.76 8.43Q21.09 8.62 21.17 8.98Q21.24 9.35 21.02 9.68Q20.8 10.01 20.43 10.08ZM20.43 6.49Q18.09 6.93 15.67 7.44Q15.37 7.44 15.12 7.22Q14.86 7 14.79 6.67Q14.71 6.34 14.9 6.01Q15.08 5.68 15.45 5.61L20.07 4.66Q20.43 4.58 20.76 4.8Q21.09 5.02 21.17 5.39Q21.24 5.76 21.02 6.09Q20.8 6.42 20.43 6.49Z',
    news: 'M1 21.17V10.17Q1 8.63 2.06 7.56Q3.13 6.5 4.67 6.5V21.17Q4.67 21.9 4.12 22.45Q3.57 23 2.83 23Q2.1 23 1.55 22.45Q1 21.9 1 21.17ZM23 5.55V18.38Q23 19.63 22.38 20.69Q21.75 21.75 20.69 22.38Q19.63 23 18.45 23H5.99Q6.5 22.12 6.5 21.17V5.55Q6.5 4.37 7.12 3.31Q7.75 2.25 8.81 1.62Q9.87 1 11.12 1H18.45Q19.63 1 20.69 1.62Q21.75 2.25 22.38 3.31Q23 4.37 23 5.55ZM10.17 8.33H12Q12.37 8.33 12.62 8.08Q12.88 7.82 12.88 7.38V5.55Q12.95 5.18 12.66 4.92Q12.37 4.67 12 4.67H10.17Q9.8 4.67 9.54 4.92Q9.29 5.18 9.29 5.62V7.38Q9.29 7.82 9.54 8.08Q9.8 8.33 10.17 8.33ZM19.33 17.5H10.17Q9.8 17.5 9.54 17.76Q9.29 18.01 9.29 18.38Q9.29 18.82 9.54 19.08Q9.8 19.33 10.17 19.33H19.33Q19.7 19.33 19.99 19.08Q20.29 18.82 20.29 18.45Q20.29 18.01 19.99 17.76Q19.7 17.5 19.33 17.5ZM19.33 13.83H10.17Q9.8 13.83 9.54 14.09Q9.29 14.35 9.29 14.71Q9.29 15.15 9.54 15.41Q9.8 15.67 10.17 15.67H19.33Q19.7 15.67 19.99 15.41Q20.29 15.15 20.29 14.79Q20.29 14.35 19.99 14.09Q19.7 13.83 19.33 13.83ZM19.33 10.17H10.17Q9.8 10.17 9.54 10.42Q9.29 10.68 9.29 11.12Q9.29 11.49 9.54 11.74Q9.8 12 10.17 12H19.33Q19.7 12 19.99 11.74Q20.29 11.49 20.29 11.05Q20.29 10.68 19.99 10.42Q19.7 10.17 19.33 10.17ZM19.33 6.5H15.67Q15.3 6.5 15.04 6.76Q14.79 7.01 14.79 7.45Q14.79 7.82 15.04 8.08Q15.3 8.33 15.67 8.33H19.33Q19.7 8.33 19.99 8.08Q20.29 7.82 20.29 7.38Q20.29 7.01 19.99 6.76Q19.7 6.5 19.33 6.5Z',
    map: 'M7.45 22.93Q7.16 22.85 6.94 22.78L4.3 21.97Q2.83 21.53 1.92 20.32Q1 19.11 1 17.57V6.5Q1 5.33 1.55 4.34Q2.1 3.35 3.05 2.69Q4.01 2.03 5.14 1.92Q6.28 1.81 7.38 2.25L7.45 2.32ZM19.99 2.1 19.92 2.03 17.43 1.22Q17.06 1.07 16.55 1.07V21.46L18.45 21.97Q19.26 22.19 20.1 22.01Q20.95 21.83 21.61 21.31Q22.27 20.8 22.63 20.03Q23 19.26 23 18.45V6.35Q23 4.96 22.16 3.75Q21.31 2.54 19.99 2.1ZM14.79 1.15Q12 1.95 9.21 2.76V22.85L14.79 21.39Z',
    temp: 'M15.67 16.54Q15.67 18.3 14.79 19.77Q13.91 21.24 12.44 22.12Q10.98 23 9.22 23Q7.24 23.07 5.7 21.93Q4.16 20.8 3.39 19.04Q2.62 17.28 2.91 15.41Q3.21 13.54 4.67 12.07V5.55Q4.75 3.42 6.14 2.17Q7.46 1.07 9.25 1.07Q11.05 1.07 12.37 2.17Q13.76 3.42 13.84 5.62V12.07Q14.72 13.02 15.19 14.16Q15.67 15.3 15.67 16.62ZM12 16.54Q12 15.74 11.49 15Q10.98 14.27 10.17 13.98V5.55Q10.17 5.18 9.91 4.92Q9.66 4.67 9.25 4.67Q8.85 4.67 8.59 4.92Q8.34 5.18 8.34 5.55V13.98Q7.38 14.34 6.87 15.26Q6.36 16.18 6.58 17.2Q6.8 18.23 7.68 18.82Q8.56 19.4 9.58 19.29Q10.61 19.18 11.31 18.41Q12 17.64 12 16.54ZM21.17 3.71Q21.17 2.61 20.36 1.81Q19.56 1 18.42 1Q17.28 1 16.48 1.81Q15.67 2.61 15.67 3.75Q15.67 4.89 16.48 5.69Q17.28 6.5 18.42 6.5Q19.56 6.5 20.36 5.69Q21.17 4.89 21.17 3.71ZM19.34 3.71Q19.34 4.15 19.08 4.41Q18.82 4.67 18.42 4.67Q18.02 4.67 17.76 4.41Q17.5 4.15 17.5 3.75Q17.5 3.35 17.76 3.09Q18.02 2.83 18.42 2.83Q18.82 2.83 19.08 3.09Q19.34 3.35 19.34 3.71Z',
    indicators: 'M22.12 21.17H5.62Q4.45 21.17 3.64 20.36Q2.83 19.55 2.83 18.45V1.88Q2.83 1.51 2.58 1.26Q2.32 1 1.92 1Q1.51 1 1.26 1.26Q1 1.51 1 1.88V18.38Q1 19.63 1.62 20.69Q2.25 21.75 3.31 22.38Q4.37 23 5.55 23H22.12Q22.49 23 22.74 22.74Q23 22.49 23 22.08Q23 21.68 22.74 21.42Q22.49 21.17 22.12 21.17ZM6.5 19.33Q6.87 19.33 7.12 19.08Q7.38 18.82 7.38 18.45V12Q7.45 11.63 7.16 11.34Q6.87 11.05 6.5 11.05Q6.13 11.05 5.88 11.34Q5.62 11.63 5.62 12V18.38Q5.62 18.82 5.88 19.08Q6.13 19.33 6.5 19.33ZM10.17 10.17V18.38Q10.17 18.82 10.42 19.08Q10.68 19.33 11.08 19.33Q11.49 19.33 11.74 19.08Q12 18.82 12 18.38V10.17Q12 9.8 11.74 9.51Q11.49 9.21 11.08 9.21Q10.68 9.21 10.42 9.51Q10.17 9.8 10.17 10.17ZM14.79 12.88V18.38Q14.71 18.82 15.01 19.08Q15.3 19.33 15.67 19.33Q16.03 19.33 16.33 19.08Q16.62 18.82 16.62 18.38V12.88Q16.62 12.51 16.33 12.26Q16.03 12 15.67 12Q15.3 12 15.01 12.26Q14.71 12.51 14.71 12.88ZM19.33 9.21V18.38Q19.33 18.82 19.59 19.08Q19.85 19.33 20.25 19.33Q20.65 19.33 20.91 19.08Q21.17 18.82 21.17 18.38V9.21Q21.17 8.85 20.91 8.59Q20.65 8.33 20.25 8.33Q19.85 8.33 19.59 8.59Q19.33 8.85 19.33 9.21ZM6.5 9.21Q6.87 9.21 7.16 8.99L10.46 5.69Q10.68 5.4 11.08 5.4Q11.49 5.4 11.71 5.69L13.69 7.67Q14.49 8.48 15.67 8.48Q16.84 8.48 17.65 7.67L22.71 2.54Q23 2.32 23 1.92Q23 1.51 22.74 1.26Q22.49 1 22.08 1Q21.68 1 21.46 1.29L16.33 6.35Q16.03 6.65 15.67 6.65Q15.3 6.65 15.01 6.35L13.03 4.37Q12.22 3.57 11.08 3.57Q9.95 3.57 9.14 4.37L5.84 7.67Q5.62 7.89 5.58 8.15Q5.55 8.41 5.66 8.66Q5.77 8.92 5.99 9.07Q6.21 9.21 6.5 9.21Z',
    ranking: 'M21.16 11.57Q21.16 11.35 21.01 11.24Q20.86 11.13 20.72 11.06H20.28Q19.84 11.06 19.58 10.8Q19.33 10.55 19.33 10.18Q19.33 9.81 19.58 9.52Q19.84 9.23 20.28 9.23Q20.42 9.3 20.57 9.16Q20.72 9.01 20.72 8.83Q20.72 8.64 20.57 8.5Q20.42 8.35 20.28 8.35H18.45Q18.01 8.35 17.75 8.09Q17.49 7.84 17.49 7.43Q17.49 7.03 17.75 6.77Q18.01 6.52 18.45 6.52H20.28Q21.16 6.52 21.85 7.18Q22.55 7.84 22.55 8.79Q22.55 9.38 22.26 9.89Q22.99 10.55 22.99 11.54Q22.99 12.52 22.33 13.18Q21.67 13.84 20.72 13.84H18.45Q18.01 13.84 17.75 13.59Q17.49 13.33 17.49 12.93Q17.49 12.52 17.75 12.27Q18.01 12.01 18.45 12.01H20.72Q20.86 12.01 21.01 11.87Q21.16 11.72 21.16 11.57ZM2.62 8.06Q2.62 8.06 2.62 8.06L1.82 8.5Q1.38 8.79 1.16 9.23Q0.94 9.67 1.05 10.11Q1.16 10.55 1.56 10.8Q1.96 11.06 2.48 11.06H5.63Q5.99 11.06 6.25 10.8Q6.51 10.55 6.51 10.18Q6.51 9.81 6.25 9.52Q5.99 9.23 5.63 9.23H4.16Q5.26 8.64 5.77 8.13Q6.51 7.4 6.51 6.52Q6.51 5.35 5.7 4.54Q4.89 3.73 3.76 3.73Q2.62 3.73 1.82 4.54Q1.01 5.35 1.01 6.52Q1.01 6.88 1.27 7.14Q1.52 7.4 1.93 7.4Q2.33 7.4 2.59 7.14Q2.84 6.88 2.84 6.52Q2.84 6.15 3.1 5.86Q3.36 5.57 3.76 5.57Q4.16 5.57 4.42 5.86Q4.67 6.15 4.67 6.55Q4.67 6.96 2.62 8.06ZM10.83 3.81 11.12 3.59V7.4Q11.12 7.84 11.38 8.09Q11.63 8.35 12 8.35Q12.37 8.35 12.62 8.09Q12.88 7.84 12.88 7.47V2.34Q12.95 1.98 12.7 1.61Q12.44 1.24 12.07 1.1Q11.71 0.95 11.34 1.02Q10.97 1.1 10.68 1.39L9.51 2.56Q9.22 2.78 9.22 3.19Q9.22 3.59 9.51 3.84Q9.8 4.1 10.17 4.1Q10.53 4.1 10.83 3.81ZM12.95 10.18H11.12Q10.17 10.18 9.47 10.84Q8.78 11.5 8.78 12.45V20.73Q8.78 21.68 9.47 22.34Q10.17 23 11.12 23H12.95Q13.83 23 14.53 22.34Q15.22 21.68 15.22 20.73V12.45Q15.22 11.5 14.53 10.84Q13.83 10.18 12.88 10.18ZM20.72 15.67H19.33Q18.37 15.67 17.71 16.33Q17.05 16.99 17.05 17.95V20.73Q17.05 21.68 17.71 22.34Q18.37 23 19.33 23H20.72Q21.67 23 22.33 22.34Q22.99 21.68 22.99 20.73V17.95Q22.99 16.99 22.33 16.33Q21.67 15.67 20.72 15.67ZM4.67 12.89H3.28Q2.33 12.89 1.67 13.59Q1.01 14.28 1.01 15.24V20.73Q1.01 21.68 1.67 22.34Q2.33 23 3.28 23H4.67Q5.63 23 6.29 22.34Q6.95 21.68 6.95 20.73V15.24Q6.95 14.28 6.29 13.59Q5.63 12.89 4.67 12.96Z',
    analysis: 'M22.71 21.46 17.28 15.96Q18.23 14.79 18.78 13.28Q19.33 11.78 19.33 10.17Q19.33 7.67 18.09 5.58Q16.84 3.49 14.75 2.25Q12.66 1 10.17 1Q7.67 1 5.58 2.25Q3.49 3.49 2.25 5.58Q1 7.67 1 10.17Q1 12.66 2.25 14.75Q3.49 16.84 5.58 18.09Q7.67 19.33 10.17 19.33Q11.78 19.33 13.28 18.78Q14.79 18.23 15.96 17.28L21.46 22.71Q21.68 23 22.08 23Q22.49 23 22.74 22.74Q23 22.49 23 22.08Q23 21.68 22.71 21.46ZM11.12 14.71V15.67Q11.12 16.03 10.83 16.29Q10.53 16.55 10.17 16.55Q9.8 16.55 9.54 16.29Q9.29 16.03 9.29 15.67V14.71H8.99Q8.26 14.71 7.64 14.35Q7.01 13.98 6.65 13.39Q6.43 13.03 6.54 12.66Q6.65 12.29 6.98 12.11Q7.31 11.93 7.67 12.04Q8.04 12.15 8.26 12.51Q8.48 12.88 8.99 12.88H11.12Q11.49 12.88 11.74 12.62Q12 12.37 12 12.04Q12 11.71 11.82 11.52Q11.63 11.34 11.41 11.27L8.63 10.83Q7.67 10.68 7.09 9.98Q6.5 9.29 6.5 8.33Q6.5 7.16 7.31 6.35Q8.11 5.55 9.21 5.55V4.67Q9.29 4.3 9.54 4.01Q9.8 3.71 10.17 3.71Q10.53 3.71 10.83 4.01Q11.12 4.3 11.05 4.67V5.55H11.34Q12.07 5.55 12.7 5.95Q13.32 6.35 13.69 6.94Q13.91 7.31 13.8 7.67Q13.69 8.04 13.36 8.22Q13.03 8.41 12.66 8.3Q12.29 8.19 12.07 7.78Q11.85 7.38 11.34 7.45H9.29Q8.85 7.38 8.59 7.67Q8.33 7.97 8.33 8.3Q8.33 8.63 8.52 8.81Q8.7 8.99 8.92 9.07L11.71 9.51Q12.66 9.65 13.25 10.35Q13.83 11.05 13.83 12Q13.83 13.17 13.03 13.94Q12.22 14.71 11.12 14.71Z',
    pattern: 'M13.83 23Q13.54 23 13.32 22.85L9.65 20.07Q9.29 19.77 9.21 19.33V14.2L2.83 6.94Q2.1 6.13 1.95 5.11Q1.81 4.08 2.25 3.13Q2.69 2.17 3.57 1.59Q4.45 1 5.47 1H18.53Q19.55 1 20.43 1.59Q21.31 2.17 21.75 3.13Q22.19 4.08 22.05 5.11Q21.9 6.13 21.17 6.94L14.79 14.2V22.05Q14.79 22.49 14.49 22.74Q14.2 23 13.83 23Z',
    strategy: 'M22.97 12Q22.97 15 21.51 17.53Q20.04 20.06 17.51 21.52Q14.99 22.99 11.99 22.99Q8.98 22.99 6.46 21.52Q3.93 20.06 2.46 17.53Q1 15 1 12Q1 9 2.46 6.47Q3.93 3.94 6.46 2.48Q8.98 1.01 11.99 1.01Q13.01 1.01 13.96 1.16Q14.33 1.23 14.55 1.56Q14.77 1.89 14.7 2.26Q14.62 2.63 14.33 2.85Q14.04 3.07 13.67 2.99Q12.86 2.85 11.99 2.85Q9.5 2.85 7.41 4.09Q5.32 5.34 4.08 7.42Q2.83 9.51 2.83 12Q2.83 14.49 4.08 16.58Q5.32 18.66 7.41 19.91Q9.5 21.15 11.99 21.15Q14.48 21.15 16.56 19.91Q18.65 18.66 19.89 16.58Q21.14 14.49 21.14 12Q21.14 11.19 20.99 10.32Q20.92 9.95 21.14 9.66Q21.36 9.36 21.73 9.29Q22.09 9.22 22.42 9.44Q22.75 9.66 22.82 10.02Q22.97 10.97 22.97 12ZM12.79 6.58Q13.16 6.58 13.45 6.36Q13.74 6.14 13.82 5.77Q13.89 5.41 13.63 5.12Q13.38 4.82 13.01 4.75Q12.5 4.68 11.99 4.68Q10.01 4.68 8.32 5.67Q6.64 6.65 5.65 8.34Q4.66 10.02 4.66 12Q4.66 13.98 5.65 15.66Q6.64 17.35 8.32 18.33Q10.01 19.32 11.99 19.32Q13.96 19.32 15.65 18.33Q17.33 17.35 18.32 15.66Q19.31 13.98 19.31 12Q19.31 11.49 19.24 10.97Q19.16 10.61 18.87 10.35Q18.58 10.1 18.21 10.17Q17.84 10.24 17.62 10.54Q17.4 10.83 17.44 11.19Q17.48 11.56 17.48 12Q17.48 13.46 16.75 14.75Q16.01 16.03 14.73 16.76Q13.45 17.49 11.99 17.49Q10.52 17.49 9.24 16.76Q7.96 16.03 7.23 14.75Q6.49 13.46 6.49 12Q6.49 10.54 7.23 9.25Q7.96 7.97 9.24 7.24Q10.52 6.51 11.99 6.51Q12.42 6.51 12.79 6.58ZM10.81 9.36Q10.59 9.07 10.23 9.03Q9.86 9 9.57 9.29Q8.98 9.8 8.65 10.5Q8.32 11.19 8.32 12Q8.32 13.54 9.39 14.6Q10.45 15.66 11.99 15.66Q12.79 15.66 13.49 15.33Q14.18 15 14.7 14.42Q14.99 14.2 14.95 13.79Q14.91 13.39 14.66 13.14Q14.4 12.88 14 12.92Q13.6 12.95 13.38 13.25Q12.79 13.83 12.02 13.83Q11.25 13.83 10.7 13.28Q10.15 12.73 10.15 11.96Q10.15 11.19 10.81 10.61Q11.03 10.39 11.07 10.02Q11.11 9.66 10.89 9.36ZM12.28 10.46Q11.99 10.68 11.99 11.08Q11.99 11.49 12.24 11.74Q12.5 12 12.9 12Q13.3 12 13.6 11.71L17.84 7.39H20.26Q20.63 7.39 20.92 7.17L22.75 5.34Q22.9 5.12 22.97 4.86Q23.04 4.6 22.93 4.35Q22.82 4.09 22.6 3.91Q22.38 3.72 22.09 3.72H20.26V1.89Q20.26 1.67 20.11 1.42Q19.97 1.16 19.71 1.09Q19.46 1.01 19.16 1.05Q18.87 1.09 18.72 1.31L16.89 3.14Q16.6 3.36 16.6 3.8V6.14Z',
    averaging: 'M16.62 7.38Q16.62 7.82 16.33 8.08Q16.03 8.33 15.67 8.33H8.33Q7.97 8.33 7.71 8.08Q7.45 7.82 7.45 7.42Q7.45 7.01 7.71 6.76Q7.97 6.5 8.33 6.5H15.67Q16.03 6.5 16.33 6.76Q16.62 7.01 16.62 7.38ZM22.12 5.55V18.38Q22.05 19.63 21.46 20.69Q20.87 21.75 19.81 22.38Q18.75 23 17.5 23H6.5Q5.25 23 4.19 22.38Q3.13 21.75 2.54 20.69Q1.95 19.63 1.88 18.38V5.55Q1.95 4.37 2.54 3.31Q3.13 2.25 4.19 1.62Q5.25 1 6.5 1H17.5Q18.75 1 19.81 1.62Q20.87 2.25 21.46 3.31Q22.05 4.37 22.05 5.62ZM7.45 17.5Q7.45 17.13 7.16 16.88Q6.87 16.62 6.5 16.58Q6.13 16.55 5.88 16.84Q5.62 17.13 5.62 17.5Q5.62 17.87 5.88 18.12Q6.13 18.38 6.5 18.38Q6.87 18.38 7.12 18.12Q7.38 17.87 7.38 17.5ZM7.45 13.83Q7.45 13.47 7.16 13.17Q6.87 12.88 6.5 12.88Q6.13 12.88 5.88 13.17Q5.62 13.47 5.62 13.83Q5.62 14.2 5.88 14.46Q6.13 14.71 6.5 14.75Q6.87 14.79 7.12 14.49Q7.38 14.2 7.38 13.83ZM11.12 17.5Q11.12 17.13 10.83 16.88Q10.53 16.62 10.17 16.58Q9.8 16.55 9.54 16.84Q9.29 17.13 9.25 17.5Q9.21 17.87 9.51 18.12Q9.8 18.38 10.17 18.38Q10.53 18.38 10.83 18.12Q11.12 17.87 11.12 17.5ZM11.12 13.83Q11.12 13.47 10.83 13.17Q10.53 12.88 10.17 12.88Q9.8 12.88 9.54 13.17Q9.29 13.47 9.25 13.83Q9.21 14.2 9.51 14.46Q9.8 14.71 10.17 14.71Q10.53 14.71 10.83 14.46Q11.12 14.2 11.12 13.83ZM18.45 17.5Q18.38 17.13 18.12 16.88Q17.87 16.62 17.5 16.62H13.83Q13.47 16.55 13.17 16.84Q12.88 17.13 12.92 17.5Q12.95 17.87 13.21 18.12Q13.47 18.38 13.83 18.38H17.5Q17.87 18.38 18.16 18.12Q18.45 17.87 18.45 17.5ZM13.83 14.71Q14.2 14.71 14.49 14.46Q14.79 14.2 14.79 13.83Q14.79 13.47 14.49 13.17Q14.2 12.88 13.83 12.88Q13.47 12.88 13.17 13.17Q12.88 13.47 12.92 13.83Q12.95 14.2 13.21 14.46Q13.47 14.71 13.83 14.71ZM18.45 13.83Q18.38 13.47 18.12 13.17Q17.87 12.88 17.5 12.88Q17.13 12.88 16.84 13.17Q16.55 13.47 16.58 13.83Q16.62 14.2 16.88 14.46Q17.13 14.71 17.5 14.71Q17.87 14.71 18.16 14.46Q18.45 14.2 18.45 13.83ZM18.45 7.38Q18.38 6.28 17.61 5.47Q16.84 4.67 15.67 4.67H8.33Q7.16 4.67 6.35 5.47Q5.55 6.28 5.58 7.42Q5.62 8.55 6.39 9.36Q7.16 10.17 8.33 10.17H15.67Q16.84 10.17 17.65 9.36Q18.45 8.55 18.45 7.38Z',
    exchange: 'M22.12 15.7H3.49L5.55 13.58Q5.91 13.21 5.77 12.7Q5.62 12.18 5.11 12.04Q4.59 11.89 4.23 12.33L1.59 15.04Q1 15.7 1 16.58Q1 17.46 1.59 18.2L4.23 20.84Q4.52 21.13 4.89 21.13Q5.25 21.13 5.51 20.87Q5.77 20.62 5.77 20.25Q5.77 19.88 5.55 19.59L3.49 17.54H22.12Q22.49 17.54 22.74 17.28Q23 17.02 23 16.62Q23 16.22 22.74 15.96Q22.49 15.7 22.12 15.7ZM1.95 8.37H20.51L18.45 10.42Q18.09 10.79 18.23 11.3Q18.38 11.82 18.89 11.96Q19.41 12.11 19.77 11.67L22.41 8.96Q23 8.3 23 7.42Q23 6.54 22.41 5.88L19.77 3.16Q19.48 2.87 19.11 2.87Q18.75 2.87 18.49 3.13Q18.23 3.38 18.23 3.79Q18.23 4.19 18.45 4.41L20.58 6.54H1.95Q1.51 6.54 1.26 6.79Q1 7.05 1 7.45Q1 7.86 1.26 8.11Q1.51 8.37 1.88 8.37Z',
    wallet: 'M20.29 6.5H5.62Q4.37 6.5 3.57 5.62Q4.37 4.67 5.55 4.67H22.12Q22.63 4.67 22.85 4.19Q23.07 3.71 22.85 3.27Q22.63 2.83 22.05 2.83H5.62Q4.37 2.83 3.31 3.46Q2.25 4.08 1.62 5.14Q1 6.21 1 7.38V16.55Q1 17.79 1.62 18.86Q2.25 19.92 3.31 20.54Q4.37 21.17 5.62 21.17H20.29Q21.39 21.17 22.19 20.36Q23 19.55 23 18.38V9.21Q23 8.11 22.19 7.31Q21.39 6.5 20.21 6.5ZM19.33 14.71Q18.75 14.71 18.53 14.27Q18.31 13.83 18.53 13.39Q18.75 12.95 19.33 12.95Q19.92 12.95 20.14 13.39Q20.36 13.83 20.14 14.27Q19.92 14.71 19.33 14.79Z',
    health: 'M16.18 20.23Q15.74 20.23 15.41 19.98Q15.08 19.72 14.93 19.35L11.93 7.18L8.99 17.52Q8.92 17.96 8.59 18.18Q8.26 18.4 7.86 18.44Q7.45 18.47 7.12 18.25Q6.79 18.03 6.65 17.67L5.18 13.56Q5.03 13.27 4.81 13.08Q4.59 12.9 4.3 12.9H1.95Q1.51 12.9 1.26 12.64Q1 12.39 1 12.02Q1 11.65 1.26 11.36Q1.51 11.07 1.95 11.07H4.3Q5.18 11.07 5.88 11.58Q6.57 12.09 6.87 12.9L7.75 15.32L10.75 4.69Q10.9 4.25 11.23 3.99Q11.56 3.73 12 3.77Q12.44 3.81 12.77 4.06Q13.1 4.32 13.17 4.69L16.18 16.79L17.13 13.12Q17.43 12.24 18.16 11.65Q18.89 11.07 19.85 11.07H22.05Q22.49 11.07 22.74 11.36Q23 11.65 23 12.02Q23 12.39 22.74 12.64Q22.49 12.9 22.05 12.9H19.85Q19.48 12.9 19.26 13.12Q19.04 13.34 18.97 13.63L17.43 19.35Q17.28 19.79 16.95 20.01Q16.62 20.23 16.18 20.23Z',
    indexCompare: 'M5.62 9.21Q4.3 9.21 3.35 8.33L1.29 6.21Q1 5.99 1 5.58Q1 5.18 1.26 4.92Q1.51 4.67 1.92 4.67Q2.32 4.67 2.54 4.96L4.67 7.01Q5.03 7.38 5.58 7.38Q6.13 7.38 6.5 7.01L9.8 3.79Q10.68 2.83 12 2.83Q13.32 2.83 14.2 3.79L15.67 5.18Q16.03 5.55 16.58 5.55Q17.13 5.55 17.5 5.18L21.46 1.29Q21.68 1 22.08 1Q22.49 1 22.74 1.26Q23 1.51 23 1.92Q23 2.32 22.71 2.54L18.82 6.5Q17.94 7.38 16.58 7.38Q15.23 7.38 14.35 6.5L12.95 5.03Q12.51 4.67 12 4.67Q11.49 4.67 11.05 5.03L7.82 8.33Q6.87 9.21 5.62 9.21ZM8.33 22.05V13.83Q8.33 13.47 8.08 13.17Q7.82 12.88 7.42 12.88Q7.01 12.88 6.76 13.17Q6.5 13.47 6.5 13.83V22.05Q6.5 22.49 6.76 22.74Q7.01 23 7.42 23Q7.82 23 8.08 22.74Q8.33 22.49 8.33 22.05ZM3.79 22.05V12Q3.79 11.63 3.49 11.34Q3.2 11.05 2.83 11.05Q2.47 11.05 2.21 11.34Q1.95 11.63 1.95 12V22.05Q1.95 22.49 2.21 22.74Q2.47 23 2.83 23Q3.2 23 3.49 22.74Q3.79 22.49 3.79 22.05ZM12.95 22.05V9.21Q12.95 8.85 12.66 8.59Q12.37 8.33 12 8.33Q11.63 8.33 11.38 8.59Q11.12 8.85 11.12 9.21V22.05Q11.12 22.49 11.38 22.74Q11.63 23 12 23Q12.37 23 12.66 22.74Q12.95 22.49 12.95 22.05ZM17.5 22.05V12Q17.5 11.63 17.24 11.34Q16.99 11.05 16.58 11.05Q16.18 11.05 15.92 11.34Q15.67 11.63 15.67 12V22.05Q15.67 22.49 15.92 22.74Q16.18 23 16.58 23Q16.99 23 17.24 22.74Q17.5 22.49 17.5 22.05ZM22.12 22.05V8.33Q22.12 7.97 21.83 7.67Q21.53 7.38 21.17 7.38Q20.8 7.38 20.54 7.67Q20.29 7.97 20.29 8.33V22.05Q20.29 22.49 20.54 22.74Q20.8 23 21.17 23Q21.53 23 21.83 22.74Q22.12 22.49 22.12 22.05Z',
    valuation: 'M12.95 5.62Q15 3.71 15.59 2.25Q15.81 1.81 15.52 1.4Q15.22 1 14.71 1H9.28Q8.77 1 8.48 1.4Q8.18 1.81 8.4 2.25Q8.99 3.71 11.04 5.62Q8.62 5.99 6.5 7.97Q4.44 9.8 3.2 12.4Q1.95 15.01 1.95 17.5Q1.95 18.97 2.68 20.25Q3.42 21.53 4.66 22.27Q5.91 23 7.45 23H16.62Q18.08 23 19.33 22.27Q20.58 21.53 21.31 20.25Q22.04 18.97 22.04 17.5Q22.12 15.01 20.83 12.4Q19.55 9.8 17.5 7.97Q15.37 5.99 12.95 5.62ZM10.75 13.61 13.54 14.05Q14.49 14.2 15.08 14.93Q15.66 15.67 15.66 16.62Q15.66 17.72 14.86 18.53Q14.05 19.33 12.95 19.33V20.29Q12.95 20.65 12.66 20.91Q12.36 21.17 12 21.17Q11.63 21.17 11.37 20.91Q11.12 20.65 11.12 20.29V19.33H10.82Q10.09 19.33 9.47 18.97Q8.84 18.6 8.48 17.94Q8.26 17.65 8.37 17.28Q8.48 16.91 8.81 16.73Q9.14 16.55 9.5 16.62Q9.87 16.69 10.09 17.1Q10.31 17.5 10.82 17.5H12.95Q13.32 17.5 13.57 17.24Q13.83 16.99 13.83 16.66Q13.83 16.33 13.65 16.14Q13.46 15.96 13.24 15.89L10.46 15.45Q9.5 15.3 8.92 14.57Q8.33 13.83 8.33 12.95Q8.33 11.78 9.14 10.97Q9.94 10.17 11.04 10.17V9.29Q11.12 8.85 11.37 8.59Q11.63 8.33 12 8.33Q12.36 8.33 12.62 8.59Q12.88 8.85 12.88 9.29V10.17H13.17Q13.9 10.17 14.53 10.53Q15.15 10.9 15.52 11.56Q15.74 11.85 15.63 12.22Q15.52 12.59 15.19 12.77Q14.86 12.95 14.49 12.88Q14.12 12.81 13.9 12.4Q13.68 12 13.17 12H11.04Q10.68 12 10.42 12.26Q10.16 12.51 10.16 12.84Q10.16 13.17 10.35 13.36Q10.53 13.54 10.75 13.61Z',
    bitcoin: 'M16.51 11.41Q17.17 10.68 17.57 9.8Q17.98 8.92 17.98 7.89Q17.98 5.91 16.62 4.48Q15.26 3.05 13.36 2.83V1.88Q13.36 1.51 13.1 1.26Q12.84 1 12.44 1Q12.04 1 11.78 1.26Q11.52 1.51 11.52 1.88V2.83H9.69V1.88Q9.69 1.51 9.43 1.26Q9.18 1 8.77 1Q8.37 1 8.11 1.26Q7.86 1.51 7.86 1.88V2.83Q6.32 2.83 5.25 3.9Q4.19 4.96 4.19 6.5V17.5Q4.19 19.04 5.25 20.1Q6.32 21.17 7.86 21.17V22.05Q7.86 22.49 8.11 22.74Q8.37 23 8.77 23Q9.18 23 9.43 22.74Q9.69 22.49 9.69 22.05V21.17H11.52V22.05Q11.52 22.49 11.78 22.74Q12.04 23 12.44 23Q12.84 23 13.1 22.74Q13.36 22.49 13.36 22.05V21.17H14.75Q16.07 21.17 17.24 20.47Q18.42 19.77 19.11 18.64Q19.81 17.5 19.81 16.11Q19.81 14.49 18.89 13.21Q17.98 11.93 16.51 11.41ZM6.02 6.5Q6.02 5.77 6.57 5.22Q7.12 4.67 7.86 4.67H12.92Q14.24 4.67 15.19 5.62Q16.14 6.57 16.14 7.89Q16.14 9.21 15.19 10.13Q14.24 11.05 12.92 11.05H6.02ZM14.75 19.33H7.86Q7.12 19.33 6.57 18.78Q6.02 18.23 6.02 17.5V12.88H14.75Q16.07 12.88 17.02 13.83Q17.98 14.79 17.98 16.11Q17.98 17.43 17.02 18.38Q16.07 19.33 14.75 19.33Z',
    coins: 'M9.29 4.67Q9.21 3.64 10.17 2.8Q11.12 1.95 12.7 1.48Q14.27 1 16.14 1Q18.01 1 19.59 1.48Q21.17 1.95 22.08 2.8Q23 3.64 23 4.67Q23 5.69 22.08 6.54Q21.17 7.38 19.59 7.86Q18.01 8.33 16.14 8.33Q14.27 8.33 12.7 7.86Q11.12 7.38 10.2 6.54Q9.29 5.69 9.29 4.67ZM16.11 10.17Q14.79 10.17 13.47 9.87Q12.51 9.14 11.05 8.74Q9.58 8.33 7.89 8.33Q5.99 8.33 4.41 8.81Q2.83 9.29 1.92 10.13Q1 10.97 1 12Q1 13.03 1.92 13.87Q2.83 14.71 4.41 15.19Q5.99 15.67 7.86 15.67Q9.73 15.67 11.3 15.19Q12.88 14.71 13.8 13.87Q14.71 13.03 14.71 12V11.93L14.79 13.83Q14.79 14.86 13.83 15.7Q12.88 16.55 11.3 17.02Q9.73 17.5 7.86 17.5Q5.99 17.5 4.41 17.02Q2.83 16.55 1.92 15.7Q1 14.86 1 13.83V15.67Q1 16.69 1.92 17.54Q2.83 18.38 4.41 18.86Q5.99 19.33 7.86 19.33Q9.73 19.33 11.3 18.86Q12.88 18.38 13.8 17.54Q14.71 16.69 14.71 15.67V17.5Q14.79 18.53 13.83 19.37Q12.88 20.21 11.3 20.69Q9.73 21.17 7.86 21.17Q5.99 21.17 4.41 20.69Q2.83 20.21 1.92 19.37Q1 18.53 1 17.5V19.33Q1 20.36 1.92 21.2Q2.83 22.05 4.41 22.52Q5.99 23 7.86 23Q9.73 23 11.3 22.52Q12.88 22.05 13.8 21.2Q14.71 20.36 14.71 19.33V19.26Q15.45 19.33 16.11 19.33Q18.01 19.33 19.59 18.86Q21.17 18.38 22.08 17.54Q23 16.69 23 15.67V13.83Q23 14.79 22.16 15.59Q21.31 16.4 19.85 16.91Q18.38 17.43 16.62 17.5V15.67Q18.38 15.59 19.85 15.08Q21.31 14.57 22.16 13.76Q23 12.95 23 12V10.17Q23 11.12 22.16 11.93Q21.31 12.73 19.85 13.25Q18.38 13.76 16.62 13.83V12Q18.38 11.93 19.85 11.41Q21.31 10.9 22.16 10.09Q23 9.29 23 8.33V6.5Q23 7.53 22.08 8.37Q21.17 9.21 19.59 9.69Q18.01 10.17 16.11 10.17Z',
    fuel: 'M6.5 9.21H10.17Q10.17 8.48 9.62 7.97Q9.07 7.45 8.33 7.42Q7.6 7.38 7.05 7.93Q6.5 8.48 6.5 9.29ZM8.33 5.55Q8.99 5.62 9.58 5.84L11.34 4.01Q11.71 3.64 12.22 3.79Q12.73 3.93 12.88 4.45Q13.03 4.96 12.66 5.33L11.12 6.87Q12 7.89 12 9.21H15.67V5.55Q15.67 4.37 15.04 3.31Q14.42 2.25 13.36 1.62Q12.29 1 11.12 1H5.62Q4.37 1 3.31 1.62Q2.25 2.25 1.62 3.31Q1 4.37 1 5.55V9.21H4.67Q4.67 7.75 5.73 6.65Q6.79 5.55 8.33 5.55ZM22.71 4.01Q22.41 3.71 22.05 3.71Q21.68 3.71 21.39 4.01L18.67 6.72Q18.45 7.01 18.45 7.38V17.5Q18.45 17.87 18.16 18.16Q17.87 18.45 17.5 18.38H15.67V11.05H1V18.38Q1 19.63 1.62 20.69Q2.25 21.75 3.31 22.38Q4.37 23 5.55 23H11.12Q12.44 23 13.58 22.27Q14.71 21.53 15.3 20.29H17.5Q18.67 20.21 19.48 19.44Q20.29 18.67 20.29 17.5V7.75L22.71 5.33Q23 5.03 23 4.63Q23 4.23 22.71 4.01Z',
    books: 'M1.01 18.37H5.62V22.99H3.79Q2.62 22.99 1.81 22.18Q1.01 21.37 1.01 20.2ZM5.62 5.56V1.01H3.79Q2.62 1.01 1.81 1.82Q1.01 2.63 1.01 3.8V5.56ZM11.99 5.56V3.72Q11.99 2.63 11.19 1.82Q10.38 1.01 9.21 1.01H7.45V5.56ZM1.01 7.39V16.54H5.62V7.39ZM7.45 7.39V16.54H11.99V7.39ZM7.45 22.99H9.28Q10.38 22.99 11.19 22.18Q11.99 21.37 11.99 20.2V18.37H7.45ZM13.31 7.83 16.61 17.86 21.59 16.25 18.22 6.21ZM17.19 19.62 17.92 21.74Q18.14 22.47 18.84 22.8Q19.54 23.13 20.27 22.91L21.73 22.4Q22.47 22.18 22.79 21.48Q23.12 20.79 22.9 20.06L22.17 18.01ZM12.73 6.14 17.71 4.46 16.97 2.26Q16.68 1.53 16.02 1.2Q15.36 0.87 14.63 1.09L13.16 1.6Q12.43 1.82 12.1 2.52Q11.77 3.21 11.99 3.94Z',
    bars: 'M12 23Q10.9 23 10.09 22.19Q9.29 21.39 9.29 20.21V3.71Q9.29 2.61 10.09 1.81Q10.9 1 12 1Q13.1 1 13.94 1.81Q14.79 2.61 14.79 3.71V20.21Q14.79 21.39 13.94 22.19Q13.1 23 12 23ZM20.29 23Q19.11 23 18.31 22.19Q17.5 21.39 17.5 20.21V9.21Q17.5 8.11 18.31 7.31Q19.11 6.5 20.25 6.5Q21.39 6.5 22.19 7.31Q23 8.11 23 9.21V20.21Q23 21.39 22.19 22.19Q21.39 23 20.29 23ZM3.79 23Q2.61 23 1.81 22.19Q1 21.39 1 20.21V14.71Q1 13.61 1.81 12.81Q2.61 12 3.75 12Q4.89 12 5.69 12.81Q6.5 13.61 6.5 14.71V20.21Q6.5 21.39 5.69 22.19Q4.89 23 3.79 23Z',
    pulse: 'M16.62 21.17H16.55Q16.03 21.17 15.81 20.73L7.38 5.55L2.69 13.39Q2.54 13.69 2.17 13.8Q1.81 13.91 1.48 13.72Q1.15 13.54 1.04 13.17Q0.93 12.81 1.15 12.44L6.65 3.27Q6.94 2.83 7.45 2.83Q7.97 2.83 8.19 3.27L16.62 18.45L21.31 10.61Q21.46 10.31 21.83 10.2Q22.19 10.09 22.52 10.28Q22.85 10.46 22.96 10.83Q23.07 11.19 22.85 11.56L17.35 20.73Q17.13 21.17 16.62 21.17Z',
    dollar: 'M10.21 19.33Q9.04 19.33 8.23 18.53Q7.43 17.72 7.35 16.55Q7.43 16.11 7.13 15.85Q6.84 15.59 6.47 15.59Q6.11 15.59 5.85 15.85Q5.59 16.11 5.59 16.55V16.62Q5.59 17.87 6.22 18.89Q6.84 19.92 7.9 20.54Q8.97 21.17 10.21 21.17H11.09V22.05Q11.09 22.49 11.35 22.74Q11.61 23 11.97 23Q12.34 23 12.63 22.74Q12.93 22.49 12.93 22.12V21.17H13.73Q15.42 21.17 16.74 20.07Q18.06 18.97 18.32 17.28Q18.57 15.59 17.69 14.13Q16.81 12.66 15.2 12.15L12.93 11.34V4.67H13.73Q14.91 4.67 15.71 5.47Q16.52 6.28 16.59 7.45Q16.59 7.89 16.85 8.15Q17.11 8.41 17.47 8.41Q17.84 8.41 18.1 8.15Q18.35 7.89 18.43 7.45V7.38Q18.35 6.13 17.73 5.11Q17.11 4.08 16.04 3.46Q14.98 2.83 13.73 2.83H12.93V1.88Q12.93 1.51 12.63 1.26Q12.34 1 11.97 1Q11.61 1 11.31 1.26Q11.02 1.51 11.02 1.88V2.83H10.21Q8.53 2.83 7.21 3.93Q5.89 5.03 5.63 6.72Q5.37 8.41 6.25 9.87Q7.13 11.34 8.75 11.85L11.09 12.66V19.33ZM12.93 13.25 14.61 13.83Q15.64 14.2 16.15 15.08Q16.67 15.96 16.52 16.99Q16.37 18.01 15.57 18.67Q14.76 19.33 13.73 19.33H12.93ZM9.33 10.17Q8.31 9.8 7.79 8.92Q7.28 8.04 7.43 7.01Q7.57 5.99 8.38 5.33Q9.19 4.67 10.21 4.67H11.09V10.75Z',
    percent: 'M1.95 23Q1.51 23 1.26 22.74Q1 22.49 1 22.08Q1 21.68 1.29 21.46L21.46 1.29Q21.68 1 22.08 1Q22.49 1 22.74 1.26Q23 1.51 23 1.92Q23 2.32 22.71 2.54L2.54 22.71Q2.32 23 1.88 23ZM9.29 5.55Q9.29 4.08 8.19 2.98Q7.09 1.88 5.58 1.88Q4.08 1.88 3.02 2.98Q1.95 4.08 1.95 5.58Q1.95 7.09 3.02 8.19Q4.08 9.29 5.58 9.25Q7.09 9.21 8.15 8.15Q9.21 7.09 9.21 5.55ZM7.45 5.55Q7.45 6.35 6.9 6.9Q6.35 7.45 5.58 7.45Q4.81 7.45 4.3 6.9Q3.79 6.35 3.79 5.58Q3.79 4.81 4.3 4.26Q4.81 3.71 5.58 3.71Q6.35 3.71 6.9 4.26Q7.45 4.81 7.45 5.55ZM22.12 18.38Q22.12 16.91 21.02 15.81Q19.92 14.71 18.42 14.71Q16.91 14.71 15.81 15.81Q14.71 16.91 14.75 18.42Q14.79 19.92 15.85 20.98Q16.91 22.05 18.42 22.05Q19.92 22.05 21.02 20.98Q22.12 19.92 22.12 18.38ZM20.29 18.38Q20.29 19.19 19.74 19.7Q19.19 20.21 18.42 20.21Q17.65 20.21 17.1 19.7Q16.55 19.19 16.58 18.42Q16.62 17.65 17.13 17.1Q17.65 16.55 18.42 16.55Q19.19 16.55 19.74 17.1Q20.29 17.65 20.29 18.38Z',
    refresh: 'M12 2.85Q13.83 2.85 15.52 3.58Q17.2 4.31 18.52 5.63H15.66Q15.3 5.63 15 5.88Q14.71 6.14 14.71 6.51Q14.71 6.87 15 7.17Q15.3 7.46 15.66 7.46H19.47Q20.13 7.39 20.64 6.91Q21.15 6.43 21.15 5.7V1.97Q21.15 1.53 20.9 1.27Q20.64 1.01 20.24 1.01Q19.84 1.01 19.58 1.27Q19.32 1.53 19.32 1.97V3.8Q17.13 1.82 14.27 1.23Q11.41 0.65 8.63 1.53Q5.85 2.41 3.8 4.68Q2.63 5.99 1.93 7.61Q1.23 9.22 1.09 10.97Q1.01 11.34 1.27 11.63Q1.53 11.93 1.89 12H1.97Q2.33 12 2.59 11.78Q2.85 11.56 2.85 11.19Q3.07 8.85 4.35 6.95Q5.63 5.04 7.64 3.94Q9.66 2.85 12 2.85ZM22.03 12Q21.67 12 21.41 12.22Q21.15 12.44 21.15 12.81Q20.93 15.3 19.51 17.27Q18.08 19.25 15.88 20.28Q13.68 21.3 11.19 21.15Q9.58 21.01 8.12 20.28Q6.65 19.54 5.48 18.37H8.34Q8.7 18.37 9 18.12Q9.29 17.86 9.29 17.49Q9.29 17.13 9 16.83Q8.7 16.54 8.34 16.54H4.53Q3.87 16.54 3.36 17.05Q2.85 17.57 2.85 18.3V22.03Q2.85 22.47 3.1 22.73Q3.36 22.99 3.76 22.99Q4.16 22.99 4.42 22.73Q4.68 22.47 4.68 22.03V20.2Q6.87 22.18 9.73 22.77Q12.59 23.35 15.37 22.47Q18.15 21.59 20.2 19.32Q21.37 18.01 22.07 16.39Q22.77 14.78 22.91 13.03Q22.99 12.66 22.73 12.37Q22.47 12.07 22.11 12Z',
    expand: 'M22.12 15.67Q21.68 15.67 21.42 15.92Q21.17 16.18 21.17 16.62V18.38Q21.17 19.55 20.36 20.36Q19.55 21.17 18.38 21.17H16.62Q16.18 21.17 15.92 21.42Q15.67 21.68 15.67 22.08Q15.67 22.49 15.92 22.74Q16.18 23 16.55 23H18.45Q19.63 23 20.69 22.38Q21.75 21.75 22.38 20.69Q23 19.63 23 18.45V16.55Q23 16.18 22.74 15.92Q22.49 15.67 22.12 15.67ZM7.45 1H5.62Q4.37 1 3.31 1.62Q2.25 2.25 1.62 3.31Q1 4.37 1 5.55V7.38Q1 7.82 1.26 8.08Q1.51 8.33 1.92 8.33Q2.32 8.33 2.58 8.08Q2.83 7.82 2.83 7.45V5.55Q2.83 4.45 3.64 3.64Q4.45 2.83 5.55 2.83H7.45Q7.82 2.83 8.08 2.58Q8.33 2.32 8.33 1.92Q8.33 1.51 8.08 1.26Q7.82 1 7.38 1ZM7.45 21.17H5.62Q4.45 21.17 3.64 20.36Q2.83 19.55 2.83 18.45V16.55Q2.83 16.18 2.58 15.92Q2.32 15.67 1.92 15.67Q1.51 15.67 1.26 15.92Q1 16.18 1 16.62V18.38Q1 19.63 1.62 20.69Q2.25 21.75 3.31 22.38Q4.37 23 5.55 23H7.45Q7.82 23 8.08 22.74Q8.33 22.49 8.33 22.08Q8.33 21.68 8.08 21.42Q7.82 21.17 7.38 21.17ZM18.45 1H16.62Q16.18 1 15.92 1.26Q15.67 1.51 15.67 1.92Q15.67 2.32 15.92 2.58Q16.18 2.83 16.55 2.83H18.45Q19.55 2.83 20.36 3.64Q21.17 4.45 21.17 5.62V7.38Q21.17 7.82 21.42 8.08Q21.68 8.33 22.08 8.33Q22.49 8.33 22.74 8.08Q23 7.82 23 7.45V5.55Q23 4.37 22.38 3.31Q21.75 2.25 20.69 1.62Q19.63 1 18.45 1Z',
    diamond: 'M23 9.21Q22.85 10.24 22.19 11.12L14.2 21.9Q13.76 22.41 13.21 22.71Q12.66 23 12.04 23Q11.41 23 10.83 22.74Q10.24 22.49 9.87 21.97L1.73 10.9Q1.22 10.17 1.07 9.21H6.79L11.12 20.58Q11.27 20.87 11.49 21.02Q11.71 21.17 12 21.17Q12.29 21.17 12.51 21.02Q12.73 20.87 12.88 20.58L17.21 9.21ZM17.21 7.38H22.93Q22.78 6.5 22.19 5.69L19.85 2.54Q19.33 1.81 18.53 1.4Q17.72 1 16.84 1H14.86ZM11.19 1 8.77 7.38H15.3L12.88 1ZM6.79 7.38 9.21 1H7.09Q6.21 1 5.44 1.4Q4.67 1.81 4.15 2.54L1.88 5.47Q1.22 6.35 1 7.38ZM15.23 9.21H8.77L12 17.72Z',
    rise: 'M20.29 6.5H14.79Q14.35 6.5 14.09 6.76Q13.83 7.01 13.83 7.42Q13.83 7.82 14.09 8.08Q14.35 8.33 14.71 8.33H19.85L13.83 14.35Q13.47 14.71 12.92 14.71Q12.37 14.71 12 14.35L9.65 12Q8.7 11.12 7.42 11.12Q6.13 11.12 5.18 12L1.29 15.96Q1 16.18 1 16.58Q1 16.99 1.26 17.24Q1.51 17.5 1.92 17.5Q2.32 17.5 2.54 17.21L6.5 13.32Q6.87 12.95 7.42 12.95Q7.97 12.95 8.33 13.32L10.68 15.67Q11.63 16.55 12.92 16.55Q14.2 16.55 15.15 15.67L21.17 9.65V14.71Q21.17 15.15 21.42 15.41Q21.68 15.67 22.08 15.67Q22.49 15.67 22.74 15.41Q23 15.15 23 14.71V9.21Q23 8.11 22.19 7.31Q21.39 6.5 20.29 6.5Z',
    fall: 'M22.12 8.33Q21.68 8.33 21.42 8.59Q21.17 8.85 21.17 9.21V14.35L15.15 8.33Q14.2 7.45 12.92 7.45Q11.63 7.45 10.68 8.33L8.33 10.75Q7.97 11.12 7.42 11.12Q6.87 11.12 6.5 10.75L2.54 6.79Q2.32 6.5 1.92 6.5Q1.51 6.5 1.26 6.76Q1 7.01 1 7.42Q1 7.82 1.29 8.04L5.25 12Q6.13 12.95 7.42 12.95Q8.7 12.95 9.65 12L12 9.65Q12.37 9.29 12.92 9.29Q13.47 9.29 13.83 9.65L19.85 15.67H14.79Q14.35 15.67 14.09 15.92Q13.83 16.18 13.83 16.58Q13.83 16.99 14.09 17.24Q14.35 17.5 14.71 17.5H20.29Q21.39 17.5 22.19 16.69Q23 15.89 23 14.71V9.21Q23 8.85 22.74 8.59Q22.49 8.33 22.12 8.33Z',
    star: 'M2.25 12.55 5.47 14.9 4.23 18.78Q3.93 19.66 4.23 20.58Q4.52 21.5 5.33 22.08Q6.13 22.67 7.09 22.67Q8.04 22.67 8.77 22.08L12 19.74L15.23 22.08Q15.96 22.67 16.91 22.67Q17.87 22.67 18.67 22.08Q19.48 21.5 19.77 20.58Q20.07 19.66 19.77 18.78L18.53 14.9L21.75 12.55Q22.56 11.96 22.85 11.05Q23.15 10.13 22.85 9.25Q22.56 8.37 21.79 7.78Q21.02 7.2 20.07 7.2H16.03L14.79 3.38Q14.49 2.5 13.72 1.92Q12.95 1.33 12 1.33Q11.05 1.33 10.28 1.92Q9.51 2.5 9.21 3.38L7.97 7.2H3.93Q2.98 7.2 2.21 7.78Q1.44 8.37 1.15 9.25Q0.85 10.13 1.15 11.05Q1.44 11.96 2.25 12.55Z',
    slow: 'M12 1Q9.95 1 8.08 1.73Q6.21 2.47 4.67 3.79V1.88Q4.67 1.51 4.41 1.26Q4.15 1 3.75 1Q3.35 1 3.09 1.26Q2.83 1.51 2.83 1.88V4.67Q2.83 5.84 3.64 6.61Q4.45 7.38 5.55 7.38H8.33Q8.7 7.38 8.96 7.12Q9.21 6.87 9.25 6.5Q9.29 6.13 8.99 5.84Q8.7 5.55 8.33 5.55H5.47Q7.01 4.01 9.03 3.35Q11.05 2.69 13.14 2.94Q15.23 3.2 17.02 4.41Q18.82 5.62 19.88 7.45Q20.95 9.29 21.09 11.41Q21.24 13.54 20.43 15.52Q19.63 17.5 18.01 18.89Q16.4 20.29 14.35 20.84Q12.29 21.39 10.2 20.98Q8.11 20.58 6.43 19.26Q4.74 17.94 3.79 16.03Q2.83 14.13 2.83 12Q2.83 11.63 2.58 11.38Q2.32 11.12 1.92 11.12Q1.51 11.12 1.26 11.38Q1 11.63 1 12Q1 15.01 2.47 17.54Q3.93 20.07 6.46 21.53Q8.99 23 12 23Q15.01 23 17.54 21.53Q20.07 20.07 21.53 17.54Q23 15.01 23 12Q23 8.99 21.53 6.46Q20.07 3.93 17.54 2.47Q15.01 1 12 1ZM12 6.5Q11.63 6.5 11.34 6.76Q11.05 7.01 11.05 7.38V12Q11.12 12.37 11.34 12.66L14.13 15.37Q14.35 15.67 14.75 15.67Q15.15 15.67 15.41 15.41Q15.67 15.15 15.67 14.75Q15.67 14.35 15.37 14.13L12.95 11.63V7.38Q12.95 7.01 12.66 6.76Q12.37 6.5 12 6.5Z',
    scale: 'M7.45 5.55Q7.45 4.37 8.04 3.31Q8.63 2.25 9.69 1.62Q10.75 1 12 1Q13.25 1 14.31 1.62Q15.37 2.25 16 3.31Q16.62 4.37 16.55 5.55Q16.62 6.35 16.07 6.87Q15.52 7.38 14.71 7.38H12.22L13.69 5.18Q13.91 4.89 13.83 4.48Q13.76 4.08 13.43 3.9Q13.1 3.71 12.73 3.79Q12.37 3.86 12.15 4.15L9.95 7.38H9.21Q8.48 7.38 7.93 6.87Q7.38 6.35 7.38 5.55ZM18.45 2.83H17.79Q18.45 4.15 18.45 5.62Q18.45 7.09 17.35 8.15Q16.25 9.21 14.71 9.21H8.77Q7.45 9.14 6.54 8.15Q5.62 7.16 5.62 5.77Q5.62 4.23 6.28 2.83H5.62Q4.37 2.83 3.31 3.46Q2.25 4.08 1.62 5.14Q1 6.21 1 7.45V18.38Q1 19.63 1.62 20.69Q2.25 21.75 3.31 22.38Q4.37 23 5.55 23H18.45Q19.63 23 20.69 22.38Q21.75 21.75 22.38 20.69Q23 19.63 23 18.38V7.38Q23 6.21 22.38 5.14Q21.75 4.08 20.69 3.46Q19.63 2.83 18.45 2.83Z'
  };
  function iconPath(name) { return ICON_PATHS[name] ? '<path fill="currentColor" stroke="none" d="' + ICON_PATHS[name] + '"/>' : ''; }
  function icon(name, className, size) {
    return '<svg class="nine-icon' + (className ? ' ' + className : '') + '" viewBox="0 0 24 24" width="' + (size || 18) + '" height="' + (size || 18) + '" aria-hidden="true" focusable="false">' + iconPath(name) + '</svg>';
  }
  global.NineUI = { icon: icon, iconPath: iconPath, krxPrice: krxPrice, categoryBreadth: categoryBreadth, safeUrl: safeUrl, chartOptions: chartOptions, marketSessionLabel: marketSessionLabel, escapeHtml: escape, number: number, signedPercent: percent, spinner: spinner, state: state, sourceNote: sourceNote, chartFill: chartFill, chartOhlcFill: chartOhlcFill, chartTone: chartTone, chartToneRgb: chartToneRgb, candleColors: candleColors, onChartColors: onChartColors, followTone: followTone, loadStyle: loadStyle, loadKeywordCloud: loadKeywordCloud, loadNewsStocks: loadNewsStocks, loadNewsCards: loadNewsCards, persistPrefs: persistPrefs, loadChartLibrary: loadChartLibrary };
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
  // 종목 재무 응답의 EPS·BPS·PER·PBR을 공시(지배주주 순이익·자본 ÷ 같은 주식 수) 한 가지 기준으로 맞춘다(2026-12-31).
  // 서버가 계산한 per_share(scripts/cloud-vm/fundamentals.py)가 없는 종목은 시세 응답 값을 그대로 둔다. 원본은 바꾸지 않는다.
  // owner: 우선주처럼 자기 재무가 없는 종목에 쓸 보통주 응답. price를 주면 그 값, 없으면 시가총액÷상장주식 수를 주가로 쓴다.
  function reportedValuation(res, owner, price) {
    var v = res && res.valuation, base = ((owner || res || {}).fundamentals || {}).per_share;
    if (!v || !base || base.eps == null) return res;
    var shares = Number(v.listed_shares_thousand) * 1000;
    var now = price > 0 ? price : shares > 0 && v.market_cap_eok > 0 ? v.market_cap_eok * 1e8 / shares : null;
    var next = {};
    Object.keys(v).forEach(function (key) { next[key] = v[key]; });
    next.eps = base.eps;
    next.per = now && base.eps > 0 ? now / base.eps : null;
    next.bps = base.bps;
    next.pbr = now && base.bps > 0 ? now / base.bps : null;
    next.basis = base;
    var out = {};
    Object.keys(res).forEach(function (key) { out[key] = res[key]; });
    out.valuation = next;
    return out;
  }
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
  function weatherNow() { return data(VM + '/weather/now', {timeoutMs: 8000}); }
  function worldIndices() { return domain('/world-indices', null, function (body) { return body.source === 'KIS' && Array.isArray(body.items); }, {timeoutMs:12000, fallback:false}); }
  global.NineAPI = { weatherNow:weatherNow, worldIndices:worldIndices, industryMap:industryMap, marketParticipation: marketParticipation, usMarketBreadth: usMarketBreadth, vmUrl: VM, gasUrl: GAS, data: data, unwrap: unwrap, reportedValuation: reportedValuation, flowChart: chart, strategyScan: strategy, domesticQuotes:quotes,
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

  function dashKey(date) { return new Date(date.getTime() + KST_OFFSET_MS).toISOString().slice(0, 10); }

  // 이번 주(월~금)에 남은 국내 거래일이 없는가. 주말과, 연휴로 한 주가 먼저 끝난 평일을 함께 본다(2026-12-25).
  // VM weekly_report.completed_week()의 market_clock.kr_week_done과 같은 규칙이다.
  function krWeekDone(date) {
    var now = date || new Date(), k = kst(now);
    for (var day = k.day; day >= 1 && day <= 5; day++) {
      if (isKrTradingDay(new Date(now.getTime() + (day - k.day) * 86400000))) return false;
    }
    return true;
  }

  // 정규장이 끝난 가장 최근 거래일('YYYY-MM-DD'). 국내는 KST, 미국은 뉴욕 날짜. "언제 마감 값인가"를 적을 때 쓴다.
  function lastKrSessionDate(date) {
    var now = date || new Date(), at = new Date(now.getTime());
    if (kst(now).minutes < M(15, 30)) at = new Date(at.getTime() - 86400000);
    for (var i = 0; i < 14; i++) {
      if (isKrTradingDay(at)) return dashKey(at);
      at = new Date(at.getTime() - 86400000);
    }
    return '';
  }
  function lastUsSessionDate(date) {
    var clock;
    try { clock = nyClock(date); } catch (error) { return ''; }
    var at = new Date(clock.dateKey + 'T12:00:00Z');
    if (clock.minutes < (US_EARLY_CLOSE_2026[clock.dateKey] ? M(13) : M(16))) at.setUTCDate(at.getUTCDate() - 1);
    for (var i = 0; i < 14; i++) {
      var key = at.toISOString().slice(0, 10), day = at.getUTCDay();
      if (day !== 0 && day !== 6 && !US_HOLIDAYS_2026[key]) return key;
      at.setUTCDate(at.getUTCDate() - 1);
    }
    return '';
  }

  // 지금 미국장이 쉬는 이유('성탄절', '주말'). 거래 중이거나 평일 장외면 빈 문자열.
  function usRestReason(date) {
    var now = date || new Date();
    if (us(now).trading) return '';
    var clock;
    try { clock = nyClock(now); } catch (error) { return ''; }
    return usHolidayName(clock.dateKey) || usHolidayName(dashKey(now)) || (isWeekendClosed(now) ? '주말' : '');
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
    if (domesticWindow) return 'domestic';
    // 한국과 미국이 모두 쉬는 날의 밤(21:00~다음 날 아침)에는 가상자산 탭을 유지한다(2026-12-26 사용자 지정, 예: 성탄절·1월 1일).
    // 자정이 지나면 밤이 시작된 전날을 기준으로 본다. 미국만 쉬는 날은 기존대로 미국 화면이다.
    var now = date || new Date();
    var nightStart = k.minutes >= HOME_US_SWITCH_KST_MINUTES ? now : new Date(now.getTime() - 86400000);
    return us(now).holiday && !isKrTradingDay(nightStart) ? 'closed' : 'us';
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
    krWeekDone: krWeekDone,
    lastKrSessionDate: lastKrSessionDate,
    lastUsSessionDate: lastUsSessionDate,
    usRestReason: usRestReason,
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
        '' + window.NineUI.icon('up') + '' +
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
       문서 원본은 이 저장소의 legal/*.html·release-notes.html이라 git push만으로 내용을 고친다.
       2026-12-27부터 주소는 /page/admin?view=…이고 위 NineRoute 표가 원본과 잇는다. 문의하기는 mailto.
       바깥 <footer class="site-footer"> 래퍼는 skin.html에 직접 있음(카피라이트에 티스토리
       태그가 섞여있어 그 부분만은 git으로 못 옮기고, 같은 줄에 두려면 래퍼를 공유해야 함) -
       이 mount는 그 안의 링크 nav 자리(id="shell-footerLinks")만 채운다. */
    footerLinks:
      '<nav class="site-footer-links" aria-label="서비스 정책 및 사이트 안내">' +
        '<a href="/page/admin?view=terms">서비스 이용약관</a>' +
        '<a href="/page/admin?view=privacy">개인정보처리방침</a>' +
        '<a href="/page/admin?view=license">오픈소스 라이선스</a>' +
        '<a href="mailto:goodbyestarwars@gmail.com">문의하기</a>' +
        '<a href="/page/admin?view=release">릴리스 노트</a>' +
        '<a class="site-footer-guide" href="/page/admin?view=guide">사이트 이용방법</a>' +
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
        '<div class="he-head learn-head"><div class="learn-intro he-head-copy"><span class="learn-eyebrow he-eyebrow">LEARN</span><h2>' + window.NineUI.icon('books', 'learn-library-icon') + ' 경제이야기 한눈에 보기</h2><p>주식·채권·환율부터 생활 속 경제까지, 궁금한 이야기를 골라 읽어보세요.</p></div>' +
        '<div class="learn-mobile-controls he-head-actions"><span class="learn-page-count he-page" aria-live="polite"></span><button type="button" class="he-round" data-learn-prev aria-label="이전 이야기">←</button><button type="button" class="he-round he-round--fill" data-learn-next aria-label="다음 이야기">→</button></div></div>' +
        '<div class="learn-card-area"><div class="learn-card-grid" tabindex="0" role="region" aria-label="이야기 카드">' +
        '<a class="learn-card" style="--lc-a:#fde8cf;--lc-b:#f8c9a0" href="/page/story?view=index"><span class="learn-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 5v4"/><rect width="4" height="6" x="7" y="9" rx="1"/><path d="M9 15v2"/><path d="M17 3v2"/><rect width="4" height="8" x="15" y="5" rx="1"/><path d="M17 13v3"/><path d="M3 3v16a2 2 0 0 0 2 2h16"/></svg></span><i class="learn-arrow" aria-hidden="true">↗</i><b>주식 이야기</b><span class="learn-description">주문과 수급부터 시작해, 주식 투자의 기본을 차근차근 익혀요.</span><small>기초 7장</small></a>' +
        '<a class="learn-card" style="--lc-a:#e3ebff;--lc-b:#b9c9f7" href="/page/story?view=us-market"><span class="learn-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="8"/><path d="M12 8l1.2 2.6 2.8.3-2.1 1.9.6 2.8-2.5-1.4-2.5 1.4.6-2.8L8 10.9l2.8-.3z"/></svg></span><i class="learn-arrow" aria-hidden="true">↗</i><b>미국 주식 이야기</b><span class="learn-description">거래시간과 미국 시장의 특징, 옵션이 주가에 미치는 영향을 살펴봐요.</span><small>프리마켓·0DTE</small></a>' +
        '<a class="learn-card" style="--lc-a:#fff3c2;--lc-b:#f5d97a" href="/page/story?view=chart-patterns"><span class="learn-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 17l4.5-5 3.5 3 4-7 4 4"/><path d="M4 20h16"/></svg></span><i class="learn-arrow" aria-hidden="true">↗</i><b>차트 이야기</b><span class="learn-description">캔들·이동평균과 지지·저항으로 가격의 흐름을 읽어요.</span><small>정배열·패턴</small></a>' +
        '<a class="learn-card" style="--lc-a:#dcf3e6;--lc-b:#a8dcc0" href="/page/story?view=bond-market"><span class="learn-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="6" y="4" width="12" height="16" rx="2"/><path d="M9 9h6M9 12.5h6M9 16h3.5"/></svg></span><i class="learn-arrow" aria-hidden="true">↗</i><b>채권 이야기</b><span class="learn-description">금리와 채권 가격의 관계, 장단기 금리 역전을 이해해요.</span><small>금리와 듀레이션</small></a>' +
        '<a class="learn-card" style="--lc-a:#ece3fb;--lc-b:#b49be8" href="/page/story?view=crypto-market"><span class="learn-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="8"/><path d="M10 8v8M10 8h3a2 2 0 010 4h-3m0 0h3.4a2 2 0 010 4H10"/></svg></span><i class="learn-arrow" aria-hidden="true">↗</i><b>코인 이야기</b><span class="learn-description">거래소와 반감기, 가상자산 시장을 움직이는 구조를 알아봐요.</span><small>거래소·반감기</small></a>' +
        '<a class="learn-card" style="--lc-a:#d9f0fb;--lc-b:#a5d6ee" href="/page/story?view=fx-market"><span class="learn-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m16 3 4 4-4 4"/><path d="M20 7H4"/><path d="m8 21-4-4 4-4"/><path d="M4 17h16"/></svg></span><i class="learn-arrow" aria-hidden="true">↗</i><b>환율 이야기</b><span class="learn-description">환율이 주식에 미치는 영향과 환전할 때 드는 비용을 살펴봐요.</span><small>환전 스프레드</small></a>' +
        '<a class="learn-card" style="--lc-a:#ece3fb;--lc-b:#cdb9f2" href="/page/story?view=etf-market"><span class="learn-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m7.5 4.27 9 5.15"/><path d="M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z"/><path d="m3.3 7 8.7 5 8.7-5"/><path d="M12 22V12"/></svg></span><i class="learn-arrow" aria-hidden="true">↗</i><b>ETF 이야기</b><span class="learn-description">ETF의 구조와 비용, 실제 가치와 거래가격의 차이를 알아봐요.</span><small>NAV·괴리율</small></a>' +
        '<a class="learn-card" style="--lc-a:#fde3e6;--lc-b:#f3b5bd" href="/page/story?view=hedge-fund"><span class="learn-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3l8 3v6c0 4.5-3.2 8-8 9-4.8-1-8-4.5-8-9V6z"/><path d="M9 12h6"/></svg></span><i class="learn-arrow" aria-hidden="true">↗</i><b>헤지펀드 이야기</b><span class="learn-description">헤지펀드의 롱숏·레버리지·수수료와 역사 속 사건을 알아봐요.</span><small>롱숏·2와 20</small></a>' +
        '<a class="learn-card" style="--lc-a:#e7e9ee;--lc-b:#c3c9d6" href="/page/story?view=company-analysis"><span class="learn-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 22V4a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v18Z"/><path d="M6 12H4a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2h2"/><path d="M18 9h2a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-2"/><path d="M10 6h4"/><path d="M10 10h4"/><path d="M10 14h4"/><path d="M10 18h4"/></svg></span><i class="learn-arrow" aria-hidden="true">↗</i><b>기업분석 이야기</b><span class="learn-description">재무제표를 읽고 회사가 돈을 버는 방식과 위험을 확인해요.</span><small>재무제표 읽기</small></a>' +
        '<a class="learn-card" style="--lc-a:#e0f1d2;--lc-b:#b7dd96" href="/page/story?view=economy-story"><span class="learn-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 3v16a2 2 0 0 0 2 2h16"/><path d="M18 17V9"/><path d="M13 17V5"/><path d="M8 17v-3"/></svg></span><i class="learn-arrow" aria-hidden="true">↗</i><b>경제 이야기</b><span class="learn-description">물가·금리·경기가 연결되는 원리를 쉬운 예로 이해해요.</span><small>기초 17장</small></a>' +
        '<a class="learn-card" style="--lc-a:#e6f3d6;--lc-b:#bfe09a" href="/page/story?view=money-life"><span class="learn-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 11l8-7 8 7v9H4z"/><path d="M9 20v-6h6v6"/><path d="M12 8.2h.01"/></svg></span><i class="learn-arrow" aria-hidden="true">↗</i><b>살림 이야기</b><span class="learn-description">월급·대출·보험·전세·연금까지, 투자보다 앞에 있는 돈의 자리를 하나씩 잡아요.</span><small>월급부터 노후까지 5장</small></a>' +
        '<a class="learn-card" style="--lc-a:#d8f1ee;--lc-b:#a6d8d2" href="/page/story?view=tax-story"><span class="learn-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 4h12v16l-2-1.4-2 1.4-2-1.4-2 1.4-2-1.4L6 20V4z"/><path d="M9.5 14.5l5-5M9.7 9.7h.01M14.3 14.3h.01"/></svg></span><i class="learn-arrow" aria-hidden="true">↗</i><b>절세 이야기</b><span class="learn-description">연봉 5,000만 원 서연의 한 해를 따라가며 연말정산부터 ISA·연금·상속까지 세금을 만나요.</span><small>직장인·사업자</small></a>' +
        '<a class="learn-card" style="--lc-a:#e8e1fb;--lc-b:#c9bbf2" href="/page/story?view=derivatives"><span class="learn-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 17V3m0 0L3 7m4-4 4 4"/><path d="M17 7v14m0 0 4-4m-4 4-4-4"/></svg></span><i class="learn-arrow" aria-hidden="true">↗</i><b>선물·옵션 이야기</b><span class="learn-description">선물 계약, 증거금, 만기와 롤오버, 옵션의 콜·풋과 그릭스, 헤지를 알아봐요.</span><small>증거금·그릭스</small></a>' +
        '<a class="learn-card" style="--lc-a:#dfeaf5;--lc-b:#b3cde8" href="/page/story?view=industry-cycle"><span class="learn-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M19 5l-2 2M7 17l-2 2"/></svg></span><i class="learn-arrow" aria-hidden="true">↗</i><b>산업 사이클 이야기</b><span class="learn-description">반도체·조선·자동차·바이오·2차전지가 오르내리는 박자와 볼 숫자를 익혀요.</span><small>업종 박자</small></a>' +
        '<a class="learn-card" style="--lc-a:#fbefd0;--lc-b:#f1d58e" href="/page/story?view=disclosure"><span class="learn-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 3h9l4 4v14H6z"/><path d="M14 3v5h5M9 12h6M9 16h6"/></svg></span><i class="learn-arrow" aria-hidden="true">↗</i><b>기업공시 이야기</b><span class="learn-description">IPO, CB·BW, 감자, 합병, 분할, 자사주, 상장폐지 공시를 읽어요.</span><small>공시 읽기</small></a>' +
        '<a class="learn-card" style="--lc-a:#fde6dc;--lc-b:#f5bba3" href="/page/story?view=investor-psychology"><span class="learn-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 21s-7-4.5-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 11c0 5.5-7 10-7 10z"/></svg></span><i class="learn-arrow" aria-hidden="true">↗</i><b>투자심리 이야기</b><span class="learn-description">손실회피, 처분효과, 추격매수 같은 판단의 함정을 알아봐요.</span><small>손실회피</small></a>' +
        '<a class="learn-card" style="--lc-a:#d9f1f0;--lc-b:#a8dbd8" href="/page/story?view=market-flow"><span class="learn-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 8h13l-3-3"/><path d="M21 16H8l3 3"/></svg></span><i class="learn-arrow" aria-hidden="true">↗</i><b>시장수급 이야기</b><span class="learn-description">외국인·기관의 매매, 프로그램 매매, 지수 리밸런싱의 자금 흐름을 따라가요.</span><small>프로그램매매</small></a>' +
        '<a class="learn-card" style="--lc-a:#eee3f6;--lc-b:#d2b9e6" href="/page/story?view=asset-allocation"><span class="learn-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3a9 9 0 1 0 9 9h-9z"/><path d="M15 3.5A9 9 0 0 1 20.5 9H15z"/></svg></span><i class="learn-arrow" aria-hidden="true">↗</i><b>자산배분 이야기</b><span class="learn-description">주식·채권·현금·금을 섞는 이유와 리밸런싱을 가상 숫자로 이해해요.</span><small>분산·리밸런싱</small></a>' +
        '<a class="learn-card" style="--lc-a:#f3e6d2;--lc-b:#dfc197" href="/page/story?view=commodity"><span class="learn-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3l8 4.5v9L12 21l-8-4.5v-9z"/><path d="M12 12l8-4.5M12 12v9M12 12L4 7.5"/></svg></span><i class="learn-arrow" aria-hidden="true">↗</i><b>원자재 이야기</b><span class="learn-description">금·원유·구리·곡물 가격과 콘탱고, 선물 ETF 롤오버 비용을 살펴봐요.</span><small>콘탱고·롤오버</small></a>' +
        '<a class="learn-card" style="--lc-a:#e4e8f0;--lc-b:#bcc5d8" href="/page/story?view=backtest"><span class="learn-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 3h6M10 3v6l-5 9a2 2 0 0 0 2 3h10a2 2 0 0 0 2-3l-5-9V3"/></svg></span><i class="learn-arrow" aria-hidden="true">↗</i><b>투자검증 이야기</b><span class="learn-description">백테스트, MDD, 거래비용, 과최적화로 투자 규칙을 검증하는 법을 익혀요.</span><small>백테스트·MDD</small></a>' +
        '<a class="learn-card" style="--lc-a:#fdeccf;--lc-b:#f3cb8b" href="/page/story?view=ipo"><span class="learn-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 20V9l8-5 8 5v11z"/><path d="M8.5 13.5l3.5-3.5 3.5 3.5M12 10v7"/></svg></span><i class="learn-arrow" aria-hidden="true">↗</i><b>공모주 이야기</b><span class="learn-description">청약과 배정 계산부터 첫날의 폭죽 뒤에 남는 숫자까지 차근차근 살펴봐요.</span><small>청약·배정·의무보유</small></a>' +
        '<a class="learn-card" style="--lc-a:#fbe0e0;--lc-b:#f0aeae" href="/page/story?view=fraud"><span class="learn-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3l8 3v6c0 4.5-3.2 8-8 9-4.8-1-8-4.5-8-9V6z"/><path d="M12 8v5M12 16h.01"/></svg></span><i class="learn-arrow" aria-hidden="true">↗</i><b>금융사기 이야기</b><span class="learn-description">주가조작, 리딩방, 폰지사기, 사칭 광고의 수법과 대응법을 알아봐요.</span><small>시세조종·리딩방</small></a>' +
        '<a class="learn-card" style="--lc-a:#f5e6ef;--lc-b:#e3b9d0" href="/page/story?view=orderbook"><span class="learn-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 19.5v-15A2.5 2.5 0 0 1 6.5 2H19a1 1 0 0 1 1 1v18a1 1 0 0 1-1 1H6.5a1 1 0 0 1 0-5H20"/><path d="M8 11h8"/><path d="M8 7h6"/></svg></span><i class="learn-arrow" aria-hidden="true">↗</i><b>호가창 이야기</b><span class="learn-description">시장 깊이와 체결 흐름 · 가상 주문 훈련</span></a>' +
        '<a class="learn-card" style="--lc-a:#f5e6ef;--lc-b:#e3b9d0" href="/page/story?view=glossary"><span class="learn-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 19.5v-15A2.5 2.5 0 0 1 6.5 2H19a1 1 0 0 1 1 1v18a1 1 0 0 1-1 1H6.5a1 1 0 0 1 0-5H20"/><path d="M8 11h8"/><path d="M8 7h6"/></svg></span><i class="learn-arrow" aria-hidden="true">↗</i><b>금융용어사전</b><span class="learn-description">뉴스와 투자 공부에서 만나는 낯선 금융용어를 찾아봐요.</span><small>용어 찾아보기</small></a>' +
      '</div></div></nav>' +
      '<section class="site-footer-company" aria-label="회사 정보">' +
        '<img class="footer-falcon-logo" src="https://goodbyestarwars.github.io/tistory-ticker/img/falcon-logo-source.webp" alt="송골매 로고" width="80" height="80" loading="lazy">' +
        '<div class="footer-company-copy"><strong>(주)팔콘 컴퍼니</strong><small><b>© 2026 팔콘 Co., Ltd.</b></small>' +
        '<p class="site-footer-notice" role="note">본 사이트의 시세·수급·검색기 후보는 참고용 정보이며 투자 권유나 투자 자문이 아닙니다. '
        + '투자 판단과 그 결과의 책임은 이용자 본인에게 있습니다.</p></div>' +
      '</section>'
  };

  Object.keys(SHELL).forEach(function (key) {
    var mount = document.getElementById('shell-' + key);
    if (mount) mount.outerHTML = SHELL[key];
  });
  // 안내 문서 화면. 위 푸터 링크·주소표와 같은 파일에서 불러와야 캐시에 남은 옛 skin-main.js와 섞여도 빈 화면이 되지 않는다.
  if (window.NineRoute && window.NineRoute.file() && !document.querySelector('script[data-story-page]')) {
    var docScript = document.createElement('script');
    docScript.src = window.NineAsset.url('js/story-page.js?v=20261227-docs');
    docScript.setAttribute('data-story-page', '1');
    document.body.appendChild(docScript);
  }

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
      var match = /\/page\/story\?view=([\w-]+)/.exec(card.getAttribute('href') || '');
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

  // 상단 버튼 그림은 skin.html 고정본에 선 그림으로 박혀 있어 공통 아이콘으로 바꿔 끼운다.
  function applyHeaderIcons() {
    [['.nav-search-btn', 'search'], ['.nav-write-btn', 'write'],
      ['.nav-manage-btn', 'settings'], ['.nav-logout-btn', 'logout']].forEach(function (pair) {
      document.querySelectorAll('.nav-icons ' + pair[0] + ' > svg').forEach(function (old) {
        old.outerHTML = window.NineUI.icon(pair[1], '', 17);
      });
    });
  }

  function initShellAuthLinks() {
    applyHeaderIcons();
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
  if (!/\/(?:page|pages)\/(?:pattern-scan|strategy-search)\/?$/.test(window.NineRoute ? window.NineRoute.path() : location.pathname)) return;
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
  tag.src = ((window.NineAsset && window.NineAsset.base) || 'https://goodbyestarwars.github.io/tistory-ticker/') + 'js/news-thumbnails.js?v=20261227-news-cards';
  tag.setAttribute('data-nine-news-thumbnails', '1');
  document.head.appendChild(tag);
})();
