/**
 * 관심종목 카드 위젯 - "9Pay 증권" 개편 작업지시서 #11(MY 메뉴).
 * 로그인 없이 localStorage에 저장(코드+이름, 최대 50개, 순서 보존 배열).
 * 종목명 검색(KRX_MAP 자동완성, foreign-flow.js와 동일 패턴)으로 추가하고,
 * 기존 GAS 시세 프록시(?codes=)를 그대로 재사용해 카드에 현재가/등락률을 채운다.
 * 종목 행 클릭 시 우리 사이트 실시간 시세 페이지로 이동(js/stock-search.js).
 * 관심종목은 사용자가 만든 그룹으로 분류하고 블록 드래그앤드롭으로 순서와 그룹을 바꿀 수 있다.
 *
 * 종목 사전은 목록과 병렬 로드하며 검색·추가 시 StockSearchPanel의 공통 로더를 기다린다.
 * data-code 속성을 순서대로 유지해두어 향후 Drag & Drop으로 순서 변경을 붙이기 쉽게 해둔다.
 *
 * 2026-07-27: add/has/remove를 공개 API로 노출 - js/stock-search.js의 검색 결과 ⭐
 * 버튼이 이 모듈의 localStorage를 직접 건드리지 않고 이 함수들을 통해서만 접근한다
 * (저장 형식이 바뀌어도 호출부는 안 바뀌게).
 */
(function (global) {
  'use strict';

  var GAS_TICKER_URL = 'https://goodbyestar.cloud/gas';
  var API_BASE_URL = 'https://goodbyestar.cloud';
  var WATCHLIST_API_URL = API_BASE_URL + '/watchlist';
  var GOOGLE_AUTH_ME_URL = API_BASE_URL + '/auth/google/me';
  var GOOGLE_AUTH_START_URL = API_BASE_URL + '/auth/google/start';
  var GOOGLE_AUTH_LOGOUT_URL = API_BASE_URL + '/auth/google/logout';
  var CONTAINER_SELECTOR = '#watchlist';
  var STORAGE_KEY = 'wl_codes_v1';
  var GROUP_STORAGE_KEY = 'wl_groups_v1';
  var QUOTES_CACHE_KEY = 'watchlist_quotes_v2';
  var QUOTES_CACHE_MAX_AGE_MS = 3 * 60 * 1000;
  var DEFAULT_GROUP_ID = 'default';
  var MAX_ITEMS = 50;
  var MAX_SUGGESTIONS = 8;
  var FETCH_TIMEOUT_MS = 8000;
  var STOCK_ICON_BASE = ((typeof NineAsset !== 'undefined' && NineAsset.base) || 'https://goodbyestarwars.github.io/tistory-ticker/') + 'img/stock-icons/';
  var US_SEARCH_URL = API_BASE_URL + '/us-search';
  var US_WATCHLIST_GROUP_NAME = '미국주식';
  var US_WATCHLIST_ETF_SYMBOLS = ['SOXL', 'SOXS', 'KORU'];
  var US_DISPLAY_NAMES = {
    AAPL: '애플', MSFT: '마이크로소프트', NVDA: '엔비디아', AMZN: '아마존',
    GOOGL: '알파벳 A', GOOG: '알파벳 C', TSLA: '테슬라', META: '메타', INTC: '인텔',
    MRVL: '마벨 테크놀로지', AVGO: '브로드컴', AMD: 'AMD', PLTR: '팔란티어',
    SKHY: 'SK하이닉스(ADR)', SPCX: '스페이스X', MSTR: '스트래티지', CRWD: '크라우드스트라이크', STX: '씨게이트 테크놀로지',
    RGTI: '리게티 컴퓨팅', RKLB: '로켓 랩', ORCL: '오라클', MU: '마이크론 테크놀로지',
    CBRS: '세레브라스 시스템즈', SNDK: '샌디스크', DELL: '델 테크놀로지스', IONQ: '아이온큐',
    LLY: '일라이 릴리', ASTS: 'AST 스페이스모바일', NFLX: '넷플릭스', SPY: 'S&P 500 ETF', QQQ: '인베스코 QQQ ETF'
  };
  function localizedUsName(code, fallback) {
    var symbol = String(code || '').replace(/^US:/i, '').toUpperCase();
    return /^US:/i.test(String(code || '')) && US_DISPLAY_NAMES[symbol]
      ? US_DISPLAY_NAMES[symbol]
      : String(fallback || symbol || '종목');
  }
  var US_WATCHLIST_STOCKS = [
    { symbol: 'SKHY', name: 'SK하이닉스(ADR)', aliases: 'sk하이닉스 하이닉스 sk hynix' },
    { symbol: 'SPCX', name: '스페이스X', aliases: '스페이스x spacex' },
    { symbol: 'MRVL', name: '마벨 테크놀로지', aliases: '마벨 마벨테크놀로지 marvell' },
    { symbol: 'RGTI', name: '리게티 컴퓨팅', aliases: '리게티 rigetti' },
    { symbol: 'NVDA', name: '엔비디아', aliases: '엔비디아 nvidia' },
    { symbol: 'MSFT', name: '마이크로소프트', aliases: '마이크로소프트 microsoft' },
    { symbol: 'GOOGL', name: '알파벳 A', aliases: '구글 알파벳 alphabet google' },
    { symbol: 'AMZN', name: '아마존', aliases: '아마존 amazon' },
    { symbol: 'RKLB', name: '로켓 랩', aliases: '로켓랩 로켓 랩 rocket lab' },
    { symbol: 'TSLA', name: '테슬라', aliases: '테슬라 tesla' },
    { symbol: 'AVGO', name: '브로드컴', aliases: '브로드컴 broadcom' },
    { symbol: 'ORCL', name: '오라클', aliases: '오라클 oracle' },
    { symbol: 'MU', name: '마이크론 테크놀로지', aliases: '마이크론 마이크론테크놀로지 micron' },
    { symbol: 'AAPL', name: '애플', aliases: '애플 apple' },
    { symbol: 'INTC', name: '인텔', aliases: '인텔 intel' },
    { symbol: 'CBRS', name: '세레브라스 시스템즈', aliases: '세레브라스 cerebras' },
    { symbol: 'PLTR', name: '팔란티어', aliases: '팔란티어 palantir' },
    { symbol: 'SNDK', name: '샌디스크', aliases: '샌디스크 sandisk' },
    { symbol: 'DELL', name: '델 테크놀로지스', aliases: '델 델테크놀로지스 dell' },
    { symbol: 'IONQ', name: '아이온큐', aliases: '아이온큐 ionq' },
    { symbol: 'META', name: '메타', aliases: '메타 페이스북 meta facebook' },
    { symbol: 'LLY', name: '일라이 릴리', aliases: '일라이릴리 일라이 릴리 eli lilly lilly' },
    { symbol: 'AMD', name: 'AMD', aliases: 'amd' },
    { symbol: 'ASTS', name: 'AST 스페이스모바일', aliases: 'ast asts 스페이스모바일 spacemobile' }
  ];
  var LOCAL_US_SYMBOLS = [
    { symbol: 'AAPL', name: '애플', aliases: '애플 apple apple inc' },
    { symbol: 'MSFT', name: '마이크로소프트', aliases: '마이크로소프트 microsoft microsoft corporation' },
    { symbol: 'NVDA', name: '엔비디아', aliases: '엔비디아 nvidia nvidia corporation' },
    { symbol: 'AMZN', name: '아마존', aliases: '아마존 amazon amazon.com inc amazon.com, inc.' },
    { symbol: 'GOOGL', name: '알파벳 A', aliases: '구글 알파벳 google alphabet alphabet inc' },
    { symbol: 'TSLA', name: '테슬라', aliases: '테슬라 tesla tesla inc' },
    { symbol: 'META', name: '메타', aliases: '메타 meta 페이스북 meta platforms inc meta platforms, inc.' },
    { symbol: 'INTC', name: '인텔', aliases: '인텔 intel intel corp intel corporation' },
    { symbol: 'GOOG', name: '알파벳 C', aliases: '알파벳 google alphabet' },
    { symbol: 'MSTR', name: '스트래티지', aliases: '스트래티지 strategy microstrategy strategy inc' },
    { symbol: 'CRWD', name: '크라우드스트라이크', aliases: '크라우드스트라이크 crowdstrike crowdstrike holdings inc' },
    { symbol: 'STX', name: '씨게이트 테크놀로지', aliases: '씨게이트 seagate seagate technology holdings plc' }
  ].concat(US_WATCHLIST_STOCKS).filter(function (row, index, rows) {
    return rows.findIndex(function (candidate) { return candidate.symbol === row.symbol; }) === index;
  });
  // TODO: /page/stock-search는 실제 페이지 생성 전 placeholder(js/skin-menu.js와 동일 사유) -
  // 실제 URL이 정해지면 이 상수만 바꾸면 됨(watchlist.js 전체에서 이 한 곳만 참조).
  var STOCK_SEARCH_PAGE_URL = '/page/stock-search';
  var REALTIME_QUOTES_URL = 'wss://goodbyestar.cloud/ws/quotes';
  // NXT 장 전환(08:00/15:30)에는 upstream websocket이 잠시 조용할 수 있으므로
  // 체결 이벤트가 없어도 현재가 폴백은 계속 실행한다.
  // 미국 API의 분당 호출 제한을 넘지 않도록 REST 폴백은 느리게 돌리고,
  // 정상적인 장중 갱신은 아래 WebSocket(Finnhub)으로 처리한다.
  var REALTIME_FALLBACK_MS = 60000;
  var REALTIME_DOMESTIC_FALLBACK_MS = 10000;
  var REALTIME_RECONNECT_MS = 5000;
  var realtimeSocket = null;
  var realtimeReconnectTimer = null;
  var realtimeFallbackTimer = null;
  var realtimeDomesticFallbackTimer = null;
  var realtimeKeepaliveTimer = null;
  var realtimeKickoffTimer = null;
  var realtimeGeneration = 0;
  var draggedCode = null;
  var didDrag = false;
  var remoteState = { items: [], groups: [], revision: 0 };
  var remoteReady = false;
  var authState = { configured: false, authenticated: false, isAdmin: false, email: null };
  var loadState = { phase: 'loading', message: '' };
  var loadInFlight = null;
  var saveQueue = Promise.resolve();
  var changeListeners = [];

  // 종목코드.svg -> 실패 시 .png -> 그마저 없으면 숨김(3단 폴백, img/stock-icons/README.md 규칙)
  global.__stockIconFallback = global.__stockIconFallback || function (img) {
    if (img.getAttribute('data-fb') === '1') { img.style.display = 'none'; return; }
    img.setAttribute('data-fb', '1');
    img.src = img.src.replace(/\.svg(\?.*)?$/, '.png');
  };
  function stockIconHtml(code) {
    if (!code) return '';
    var iconCode = String(code).replace(/^US:/i, '').toUpperCase();
    return '<img class="wl-icon" src="' + STOCK_ICON_BASE + encodeURIComponent(iconCode) + '.svg" alt="" loading="lazy" onerror="window.__stockIconFallback(this)">';
  }

  function init() {
    var container = document.querySelector(CONTAINER_SELECTOR);
    if (!container) return;
    if (container.getAttribute('data-watchlist-ready') === '1') return;
    container.setAttribute('data-watchlist-ready', '1');
    container.innerHTML = buildShell();
    wireEvents(container);
    loadRemoteState(container);
    document.addEventListener('visibilitychange', function () {
      if (document.hidden) stopRealtimeQuotes();
      // 2026-08-14 사용자 리포트: 다른 탭 보고 돌아오면 시세가 "초기화된 것처럼" 보임 -
      // 원인은 render(container)가 카드 그리드 전체를 innerHTML로 갈아엎어 "-"부터 다시
      // 그린 뒤 시세를 채우는 구조였음(자리 비운 지 3분(QUOTES_CACHE_MAX_AGE_MS) 넘으면
      // 캐시도 비어 fetch 끝날 때까지 빈 값이 보임). 목록 구성은 그대로고 시세만 새로
      // 받으면 되니, DOM을 갈아엎지 않고 기존 카드 값만 갱신하는 resumeQuotesInPlace로
      // 바꿔 끊김없이 이어지게 한다(render()는 목록 자체가 바뀌는 경로에서만 계속 씀).
      else if (remoteReady && authState.authenticated) resumeQuotesInPlace(container);
      else loadRemoteState(container);
    });
    global.addEventListener('focus', function () {
      if (!document.hidden && !remoteReady) loadRemoteState(container);
    });
    global.addEventListener('pageshow', function (event) {
      if (event.persisted) loadRemoteState(container);
    });
  }

  function buildShell() {
    return ''
      + '<div class="wl-header">'
      + '<div class="wl-title">관심종목 <span id="wlCount" class="wl-count"></span></div>'
      + '<button type="button" id="wlGroupAddBtn" class="wl-group-add">+ 그룹 만들기</button>'
      + '<div class="wl-add">'
      + '<div class="wl-input-wrap">'
      + '<input type="text" id="wlInput" class="wl-input" placeholder="종목명을 입력하세요 (예: 삼성전자)"'
      + ' autocomplete="off" role="combobox" aria-autocomplete="list" aria-controls="wlSuggest"'
      + ' aria-expanded="false" aria-activedescendant="" />'
      + '<div id="wlSuggest" class="wl-suggest" role="listbox"></div>'
      + '</div>'
      + '<button type="button" id="wlAddBtn" class="wl-add-btn">추가</button>'
      + '</div>'
      + '</div>'
      + '<div id="wlMsg" class="wl-msg" hidden></div>'
      + '<div id="wlGrid" class="wl-grid"><div class="wl-msg" role="status">관심종목을 불러오는 중입니다.</div></div>'
      + '<div id="wlEmpty" class="wl-empty" hidden>관심종목이 없습니다. 종목을 검색해서 추가해보세요.</div>';
  }

  // ---- localStorage ----

  function loadLocalList() {
    try {
      var raw = localStorage.getItem(STORAGE_KEY);
      var list = raw ? JSON.parse(raw) : [];
      return Array.isArray(list) ? list : [];
    } catch (err) {
      return [];
    }
  }

  function saveLocalList(list) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(list));
    } catch (err) {
      // localStorage 불가 환경(프라이빗 모드 등) - 조용히 무시, 이번 세션 내 메모리에는 반영됨
    }
  }

  function loadLocalGroups() {
    try {
      var raw = localStorage.getItem(GROUP_STORAGE_KEY);
      var groups = raw ? JSON.parse(raw) : [];
      if (!Array.isArray(groups)) groups = [];
      if (!groups.some(function (group) { return group.id === DEFAULT_GROUP_ID; })) {
        groups.unshift({ id: DEFAULT_GROUP_ID, name: '기본', collapsed: false });
      }
      return groups;
    } catch (err) {
      return [{ id: DEFAULT_GROUP_ID, name: '기본', collapsed: false }];
    }
  }

  function saveLocalGroups(groups) {
    try { localStorage.setItem(GROUP_STORAGE_KEY, JSON.stringify(groups)); } catch (err) {}
  }

  function readQuoteCache(codes) {
    try {
      var cached = JSON.parse(localStorage.getItem(QUOTES_CACHE_KEY) || 'null');
      if (!cached || !cached.savedAt || Date.now() - Number(cached.savedAt) > QUOTES_CACHE_MAX_AGE_MS) return {};
      var data = cached.data && typeof cached.data === 'object' ? cached.data : {};
      var byCode = {};
      codes.forEach(function (code) { if (data[code]) byCode[code] = data[code]; });
      return byCode;
    } catch (err) { return {}; }
  }

  function publishQuote(code, quote) {
    if (!code || !quote) return;
    try {
      global.dispatchEvent(new CustomEvent('watchlist:quote', {
        detail: { code: code, quote: quote }
      }));
    } catch (err) {}
  }

  function writeQuoteCache(data) {
    if (!data || typeof data !== 'object' || !Object.keys(data).length) return;
    try { localStorage.setItem(QUOTES_CACHE_KEY, JSON.stringify({ savedAt: Date.now(), data: data })); }
    catch (err) {}
  }

  function cloneState() {
    return JSON.parse(JSON.stringify({ items: remoteState.items, groups: remoteState.groups }));
  }

  function loadList() {
    return remoteState.items.slice();
  }

  function saveList(list, container) {
    remoteState.items = list.slice();
    persistRemoteState(container);
  }

  // MY 분석 화면에서만 사용하는 보유정보. 시세/차트 원자료는 저장하지 않고
  // 사용자별 수량·평단·보유 기준을 기존 관심종목 JSON에 함께 저장한다.
  function updateHolding(code, holding) {
    var list = loadList();
    var item = list.filter(function (candidate) { return candidate.code === code; })[0];
    if (!item) return { ok: false, reason: 'not-found' };
    var quantity = Number(holding && holding.quantity);
    var averagePrice = Number(holding && holding.averagePrice);
    var horizon = holding && holding.horizon === 'long' ? 'long' : 'short';
    if (!isFinite(quantity) || quantity < 0 || !isFinite(averagePrice) || averagePrice < 0) {
      return { ok: false, reason: 'invalid' };
    }
    item.holding = { quantity: quantity, averagePrice: averagePrice, horizon: horizon };
    saveList(list, document.querySelector(CONTAINER_SELECTOR));
    return { ok: true };
  }

  function loadGroups() {
    return remoteState.groups.slice();
  }

  function saveGroups(groups, container) {
    remoteState.groups = groups.slice();
    persistRemoteState(container);
  }

  function setGroupCollapsed(groupId, collapsed) {
    var found = false;
    var groups = loadGroups();
    groups.forEach(function (group) {
      if (group.id !== groupId) return;
      group.collapsed = !!collapsed;
      found = true;
    });
    if (!found) return { ok: false, reason: 'not-found' };
    saveGroups(groups, document.querySelector(CONTAINER_SELECTOR));
    return { ok: true, collapsed: !!collapsed };
  }

  // 2026-12-21 MY 화면용 그룹 공개 API. 서랍(.wl-group)과 같은 remoteState·서버 저장을 쓰므로
  // 어느 쪽에서 바꿔도 같은 계정 목록이 유지된다. 서랍이 이 페이지에 있으면 즉시 다시 그린다.
  var MAX_GROUPS = 20;
  function commitGroupChange(container) {
    persistRemoteState(container);
    if (container) render(container);
    notifyChanged();
  }
  function addGroup(name) {
    if (!remoteReady || !authState.authenticated) return { ok: false, reason: 'login' };
    var clean = String(name || '').trim().slice(0, 20);
    if (!clean) return { ok: false, reason: 'invalid' };
    var groups = loadGroups();
    if (groups.length >= MAX_GROUPS) return { ok: false, reason: 'full' };
    if (groups.some(function (group) { return group.name === clean; })) return { ok: false, reason: 'exists' };
    var id = 'group-' + Date.now();
    groups.push({ id: id, name: clean, collapsed: false });
    remoteState.groups = groups;
    commitGroupChange(document.querySelector(CONTAINER_SELECTOR));
    return { ok: true, id: id };
  }
  function removeGroup(groupId) {
    if (!remoteReady || !authState.authenticated) return { ok: false, reason: 'login' };
    if (!groupId || groupId === DEFAULT_GROUP_ID) return { ok: false, reason: 'default' };
    var groups = loadGroups();
    if (!groups.some(function (group) { return group.id === groupId; })) return { ok: false, reason: 'not-found' };
    remoteState.groups = groups.filter(function (group) { return group.id !== groupId; });
    remoteState.items = loadList().map(function (item) {
      if ((item.groupId || DEFAULT_GROUP_ID) === groupId) item.groupId = DEFAULT_GROUP_ID;
      return item;
    });
    commitGroupChange(document.querySelector(CONTAINER_SELECTOR));
    return { ok: true };
  }
  // 종목을 다른 그룹으로 옮기거나 같은 그룹 안에서 순서를 바꾼다. beforeCode가 없으면 그룹 맨 끝.
  function moveStock(code, groupId, beforeCode) {
    if (!remoteReady || !authState.authenticated) return { ok: false, reason: 'login' };
    if (!loadGroups().some(function (group) { return group.id === groupId; })) return { ok: false, reason: 'group' };
    var list = loadList();
    var item = list.filter(function (it) { return it.code === code; })[0];
    if (!item) return { ok: false, reason: 'not-found' };
    list = list.filter(function (it) { return it.code !== code; });
    item.groupId = groupId;
    var index = -1;
    if (beforeCode && beforeCode !== code) {
      index = list.map(function (it) { return it.code; }).indexOf(beforeCode);
    }
    if (index < 0) {
      var last = -1;
      list.forEach(function (it, i) { if ((it.groupId || DEFAULT_GROUP_ID) === groupId) last = i; });
      index = last + 1;
    }
    list.splice(index, 0, item);
    remoteState.items = list;
    commitGroupChange(document.querySelector(CONTAINER_SELECTOR));
    return { ok: true };
  }

  // Only private, read-only account GETs may retry one timed-out attempt.
  // Writes and authentication failures never retry through this helper.
  function fetchAccountRead(url) {
    function request() {
      return global.NineHttp.json(url, {
        fetchOptions: { credentials: 'include', cache: 'no-store' }, timeoutMs: FETCH_TIMEOUT_MS
      });
    }
    return request().catch(function (error) {
      if (error.kind !== 'timeout') throw error;
      return new Promise(function (resolve) { setTimeout(resolve, 750); }).then(request);
    });
  }

  function fetchAuthState() {
    return fetchAccountRead(GOOGLE_AUTH_ME_URL).then(function (body) {
      if (!body || !body.data || typeof body.data.authenticated !== 'boolean') throw new Error('invalid auth response');
      return body.data;
    });
  }

  function setLoadState(phase, message) {
    loadState = { phase: phase, message: message || '' };
    try { global.dispatchEvent(new CustomEvent('watchlist:state', { detail: Object.assign({}, loadState) })); } catch (err) {}
  }

  function renderLoadError(container, message) {
    var msg = container.querySelector('#wlMsg');
    if (msg) { msg.textContent = message; msg.hidden = !remoteReady; }
    if (remoteReady) return; // Preserve a previously loaded list on transient failures.
    var grid = container.querySelector('#wlGrid');
    if (grid) {
      grid.innerHTML = '<div class="wl-login-gate" role="alert"><strong>관심종목을 불러오지 못했습니다.</strong><p>'
        + escapeHtml(message) + '</p><button type="button" class="wl-retry-btn ui-btn ui-btn-secondary">다시 불러오기</button></div>';
      var retry = grid.querySelector('.wl-retry-btn');
      if (retry) retry.addEventListener('click', function () { loadRemoteState(container); });
    }
  }

  function renderLoginRequired(container, message) {
    var input = container.querySelector('#wlInput');
    var add = container.querySelector('#wlAddBtn');
    var groupAdd = container.querySelector('#wlGroupAddBtn');
    if (input) input.disabled = true;
    if (add) add.disabled = true;
    if (groupAdd) groupAdd.disabled = true;
    var grid = container.querySelector('#wlGrid');
    if (grid) {
      grid.innerHTML = '<div class="wl-login-gate"><strong>로그인이 필요합니다.</strong><p>' +
        escapeHtml(message || '관심종목은 계정별로 안전하게 저장됩니다.') +
        '</p><button type="button" class="wl-login-btn">로그인</button></div>';
      var button = grid.querySelector('.wl-login-btn');
      if (button) button.addEventListener('click', function () {
        // 2026-10-04: Google 로그인창(js/skin-shell.js)이 있으면 그것을 연다.
        if (global.NinePayAccountLogin) return global.NinePayAccountLogin.open();
        var returnTo = encodeURIComponent(global.location.href);
        global.location.href = GOOGLE_AUTH_START_URL + '?return_to=' + returnTo;
      });
    }
    var empty = container.querySelector('#wlEmpty');
    if (empty) empty.hidden = true;
  }

  function renderAuthStatus(container) {
    var input = container.querySelector('#wlInput');
    var add = container.querySelector('#wlAddBtn');
    var groupAdd = container.querySelector('#wlGroupAddBtn');
    var authenticated = !!authState.authenticated;
    if (input) input.disabled = !authenticated || !remoteReady;
    if (add) add.disabled = !authenticated || !remoteReady;
    if (groupAdd) groupAdd.disabled = !authenticated || !remoteReady;
    var header = container.querySelector('.wl-header');
    if (!header) return;
    var status = header.querySelector('.wl-auth');
    if (!status) {
      status = document.createElement('div');
      status.className = 'wl-auth';
      header.insertBefore(status, header.firstChild);
    }
    status.innerHTML = authenticated
      ? '<span>' + 'Google' + ': ' + escapeHtml(authState.email || authState.name || '로그인된 계정') + '</span><button type="button" class="wl-logout-btn">로그아웃</button>'
      : '<span>로그인 필요</span>';
    var logout = status.querySelector('.wl-logout-btn');
    if (logout) logout.addEventListener('click', function () {
      if (global.NineAccess && global.NineAccess.googleLogout) return global.NineAccess.googleLogout(global.location.href);
      global.location.href = GOOGLE_AUTH_LOGOUT_URL + '?return_to=' + encodeURIComponent(global.location.href);
    });
  }

  // 2026-08-10: 미국주식 기본 목록을 개별주 중심으로 정리한다.
  // 기존 계정의 "미국주식" 그룹에도 한 번만 적용되도록 현재 저장값과 비교한 뒤 변경 시에만 저장한다.
  function migrateUsWatchlist(container) {
    var usGroup = remoteState.groups.filter(function (group) {
      return group && group.name === US_WATCHLIST_GROUP_NAME;
    })[0];
    if (!usGroup) return false;

    var bannedByCode = {};
    US_WATCHLIST_ETF_SYMBOLS.forEach(function (symbol) { bannedByCode['US:' + symbol] = true; });

    var before = JSON.stringify(remoteState.items);
    var usedCodes = {};
    var nextUsItems = [];
    US_WATCHLIST_STOCKS.forEach(function (stock) {
      var code = 'US:' + stock.symbol;
      // 기존 종목이 있으면 이름만 최신 한국어 표시명으로 맞추고, 없으면 새로 넣는다.
      var existing = remoteState.items.filter(function (item) { return item && String(item.code).toUpperCase() === code; })[0];
      nextUsItems.push({ code: code, name: stock.name, groupId: usGroup.id, holding: existing && existing.holding || { quantity: 0, averagePrice: 0 } });
      usedCodes[code] = true;
    });

    var otherItems = [];
    var extraUsItems = [];
    remoteState.items.forEach(function (item) {
      if (!item || !item.code) return;
      var code = String(item.code).toUpperCase();
      var groupId = item.groupId || DEFAULT_GROUP_ID;
      if (usedCodes[code]) return;
      if (groupId === usGroup.id) {
        if (!bannedByCode[code]) extraUsItems.push(item);
        return;
      }
      otherItems.push(item);
    });

    // 미국주식 그룹 안의 기존 사용자 추가 종목은 유지하되, ETF 3종은 제거한다.
    var capacity = Math.max(0, MAX_ITEMS - otherItems.length - extraUsItems.length);
    if (nextUsItems.length > capacity) nextUsItems = nextUsItems.slice(0, capacity);
    remoteState.items = otherItems.concat(nextUsItems, extraUsItems);
    if (JSON.stringify(remoteState.items) !== before) {
      persistRemoteState(container);
      return true;
    }
    return false;
  }

  function notifyChanged() {
    writePreview();
    changeListeners.slice().forEach(function (listener) { try { listener(remoteState.items.slice()); } catch (err) {} });
    try { global.dispatchEvent(new Event('watchlist:changed')); } catch (err) {}
  }

  function persistRemoteState(container) {
    if (!remoteReady || !authState.authenticated) return;
    saveQueue = saveQueue.catch(function () {}).then(function () {
      var payload = cloneState();
      payload.revision = remoteState.revision;
      return fetch(WATCHLIST_API_URL, {
        method: 'PUT',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      }).then(function (response) {
        return response.json().then(function (body) {
          if (!response.ok) throw new Error(body.detail || '관심종목 저장에 실패했습니다.');
          return body;
        });
      }).then(function (body) {
        var saved = body.data || {};
        remoteState.revision = Number(saved.revision || remoteState.revision);
        notifyChanged();
      }).catch(function (error) {
        var msg = container && container.querySelector('#wlMsg');
        if (msg) { msg.textContent = error.message; msg.hidden = false; }
      });
    });
  }

  function fetchRemoteWatchlistState() {
    return fetchAccountRead(WATCHLIST_API_URL).then(function (body) {
        if (!body || !body.data || !Array.isArray(body.data.items) || !Array.isArray(body.data.groups)) throw new Error('invalid watchlist response');
        return body.data;
      });
  }

  // 2026-11-13 첫 표시 단축: 탭 안에 마지막 목록 구성(코드·이름·그룹만, 보유수량 제외)을 두었다가 서버 응답 전에
  // 조작 불가(inert) 미리보기로 먼저 그린다. 시세 조회·실시간 연결·저장은 서버 목록을 받은 뒤에만 시작한다.
  var PREVIEW_KEY = 'wl_preview_v1';
  function writePreview() {
    try {
      if (!remoteReady || !authState.authenticated) { sessionStorage.removeItem(PREVIEW_KEY); return; }
      sessionStorage.setItem(PREVIEW_KEY, JSON.stringify({
        items: remoteState.items.map(function (it) { return { code: it.code, name: it.name, groupId: it.groupId }; }),
        groups: remoteState.groups.map(function (g) { return { id: g.id, name: g.name, collapsed: !!g.collapsed }; })
      }));
    } catch (err) { /* 저장소 차단·용량 초과는 미리보기만 생략 */ }
  }
  function readPreview() {
    try {
      var v = JSON.parse(sessionStorage.getItem(PREVIEW_KEY) || 'null');
      return v && Array.isArray(v.items) && Array.isArray(v.groups) && v.items.length ? v : null;
    } catch (err) { return null; }
  }
  function clearPreview() { try { sessionStorage.removeItem(PREVIEW_KEY); } catch (err) { /* 차단 */ } }
  function setPreviewMode(container, on) {
    var grid = container.querySelector('#wlGrid');
    if (!grid) return;
    grid.classList.toggle('is-preview', on);
    if (on) { grid.setAttribute('inert', ''); grid.setAttribute('aria-busy', 'true'); }
    else { grid.removeAttribute('inert'); grid.removeAttribute('aria-busy'); }
  }

  function loadRemoteState(container) {
    if (loadInFlight) return loadInFlight;
    setLoadState('loading');
    if (!remoteReady) {
      var preview = readPreview();
      if (preview) { render(container, preview); setPreviewMode(container, true); }
    }
    // 목록 조회가 성공하면 그 자체가 로그인 세션 확인이다(401이면 미로그인). 계정 표시용 /auth/google/me는
    // 기다리지 않고 도착하면 머리말만 갱신한다. 목록이 실패했을 때만 로그인/설정 안내 판단에 쓴다.
    var authPromise = fetchAuthState().then(function (next) { return next; }, function () { return null; });
    loadInFlight = fetchRemoteWatchlistState().then(function (data) {
      authState = Object.assign({}, authState, { configured: true, authenticated: true });
      authPromise.then(function (next) {
        if (!next || !next.authenticated) return; // 목록 성공 뒤의 /me 실패·불일치로 화면을 되돌리지 않는다
        authState = next;
        renderAuthStatus(container);
      });
      var localItems = loadLocalList();
      var localGroups = loadLocalGroups();
      remoteState.items = Array.isArray(data.items) ? data.items : [];
      remoteState.groups = Array.isArray(data.groups) && data.groups.length ? data.groups : localGroups;
      remoteState.revision = Number(data.revision || 0);
      remoteReady = true;
      var migratedLegacy = false;
      if (!remoteState.items.length && localItems.length) {
        remoteState.items = localItems;
        remoteState.groups = localGroups;
        migratedLegacy = true;
        try { localStorage.removeItem(STORAGE_KEY); localStorage.removeItem(GROUP_STORAGE_KEY); } catch (err) {}
      }
      if (!migrateUsWatchlist(container) && migratedLegacy) persistRemoteState(container);
      renderAuthStatus(container);
      setPreviewMode(container, false);
      render(container);
      var msg = container.querySelector('#wlMsg');
      if (msg) msg.hidden = true;
      setLoadState('ready');
      notifyChanged();
    }).catch(function (error) {
      setPreviewMode(container, false);
      return authPromise.then(function (nextAuth) {
        if (nextAuth) authState = nextAuth;
        if (error.status === 401 || (nextAuth && (!nextAuth.configured || !nextAuth.authenticated))) {
          clearPreview();
          var configured = !nextAuth || nextAuth.configured;
          authState.authenticated = false;
          remoteReady = false;
          remoteState = { items: [], groups: [], revision: 0 };
          stopRealtimeQuotes();
          renderAuthStatus(container);
          var text = error.status === 401 && nextAuth && nextAuth.authenticated ? '로그인 세션을 다시 확인해 주세요.'
            : configured ? '관심종목을 저장하려면 로그인하세요.' : '로그인 서버 설정을 확인 중입니다.';
          renderLoginRequired(container, text);
          setLoadState(configured ? 'signed-out' : 'error', configured ? '관심종목을 보려면 로그인하세요.' : text);
        } else {
          var message = error.kind === 'timeout' ? '서버 응답이 지연되고 있습니다. 잠시 후 다시 불러와 주세요.' : '목록 조회에 실패했습니다. 다시 불러오기를 눌러 주세요.';
          renderLoadError(container, message);
          setLoadState('error', message);
        }
      });
    }).then(function () { loadInFlight = null; });
    return loadInFlight;
  }

  // ---- 검색/자동완성 (foreign-flow.js와 동일 패턴) ----

  function wireEvents(container) {
    var input = container.querySelector('#wlInput');
    var suggestBox = container.querySelector('#wlSuggest');
    var addBtn = container.querySelector('#wlAddBtn');
    var groupAddBtn = container.querySelector('#wlGroupAddBtn');
    suggestBox.__input = input;

    input.addEventListener('input', function () {
      renderSuggestions(container, suggestBox, input.value.trim());
    });
    input.addEventListener('keydown', function (e) {
      var items = suggestBox.querySelectorAll('.wl-suggest-item');
      if (e.key === 'ArrowDown') {
        if (!items.length) return;
        e.preventDefault();
        setActiveSuggestion(suggestBox, items, (getActiveSuggestion(suggestBox) + 1) % items.length);
      } else if (e.key === 'ArrowUp') {
        if (!items.length) return;
        e.preventDefault();
        setActiveSuggestion(suggestBox, items, (getActiveSuggestion(suggestBox) - 1 + items.length) % items.length);
      } else if (e.key === 'Enter') {
        e.preventDefault();
        var idx = getActiveSuggestion(suggestBox);
        var pickedItem = idx > -1 && items[idx] ? items[idx] : null;
        var fallbackRow = !pickedItem && suggestBox.__suggestRows ? suggestBox.__suggestRows.filter(function (row) { return row.market === 'us'; })[0] : null;
        var picked = pickedItem ? (pickedItem.getAttribute('data-code') || pickedItem.getAttribute('data-name')) : (fallbackRow ? fallbackRow.code : input.value.trim());
        var pickedName = pickedItem ? pickedItem.getAttribute('data-name') : (fallbackRow ? fallbackRow.name : '');
        if (pickedItem) input.value = pickedName;
        hideSuggestions(suggestBox);
        addByQuery(container, picked, pickedName);
      } else if (e.key === 'Escape') {
        e.preventDefault();
        hideSuggestions(suggestBox);
      }
    });
    addBtn.addEventListener('click', function () {
      hideSuggestions(suggestBox);
      addByQuery(container, input.value.trim());
    });
    groupAddBtn.addEventListener('click', function () {
      var name = global.prompt('새 그룹 이름을 입력하세요.');
      if (!name || !name.trim()) return;
      var groups = loadGroups();
      groups.push({ id: 'group-' + Date.now(), name: name.trim().slice(0, 20), collapsed: false });
      saveGroups(groups, container);
      render(container);
    });
    document.addEventListener('click', function (e) {
      if (!container.contains(e.target)) hideSuggestions(suggestBox);
    });
  }

  function hideSuggestions(box) {
    box.innerHTML = '';
    box.classList.remove('active');
    box.__activeIndex = -1;
    box.__suggestRows = [];
    if (box.__input) {
      box.__input.setAttribute('aria-expanded', 'false');
      box.__input.setAttribute('aria-activedescendant', '');
    }
  }

  function getActiveSuggestion(box) {
    return typeof box.__activeIndex === 'number' ? box.__activeIndex : -1;
  }

  function setActiveSuggestion(box, items, idx) {
    items.forEach(function (el) {
      el.classList.remove('active');
      el.setAttribute('aria-selected', 'false');
    });
    box.__activeIndex = idx;
    var active = items[idx];
    if (!active) return;
    active.classList.add('active');
    active.setAttribute('aria-selected', 'true');
    if (box.__input) box.__input.setAttribute('aria-activedescendant', active.id);
    active.scrollIntoView({ block: 'nearest' });
  }

  // 2026-07-20: data/krx_map.js가 window.KRX_ETF_NAMES(ETF 이름 목록)도 같이 내려준다 -
  // Set으로 한 번만 변환해 자동완성 정렬에서 "이 이름이 ETF인지" O(1)로 판별한다.
  var etfNameSet = null;
  function isEtfName(name) {
    if (!etfNameSet) {
      etfNameSet = {};
      (global.KRX_ETF_NAMES || []).forEach(function (n) { etfNameSet[n] = true; });
    }
    return !!etfNameSet[name];
  }

  function waitForCatalog() {
    if (global.KRX_MAP || !global.StockSearchPanel || !global.StockSearchPanel.ensureKrxMap) return null;
    return global.StockSearchPanel.ensureKrxMap();
  }

  function renderSuggestions(container, box, query) {
    var catalog = waitForCatalog();
    if (catalog && query) {
      catalog.then(function () {
        if (container.querySelector('#wlInput').value.trim() === query) renderSuggestions(container, box, query);
      }).catch(function () { showMsg(container, '종목 목록을 불러오지 못했습니다. 다시 검색해 주세요.'); });
      return;
    }
    var map = global.KRX_MAP || {};
    if (!query) { hideSuggestions(box); return; }

    var requestId = (box.__suggestRequestId || 0) + 1;
    box.__suggestRequestId = requestId;

    var q = query.toLowerCase();
    // ETF 병합 이후 검색어가 포함된 ETF가 진짜 종목보다 먼저 뜨는 문제가 있었음 - 시작/포함
    // 일치 2단계는 유지하고, 각 단계 안에서 일반 종목을 ETF보다 먼저 보여주도록 4단계로 세분화.
    var startsStock = [], startsEtf = [], containsStock = [], containsEtf = [];
    for (var name in map) {
      if (!map.hasOwnProperty(name)) continue;
      var lower = name.toLowerCase();
      var etf = isEtfName(name);
      if (lower.indexOf(q) === 0) {
        if (etf) { if (startsEtf.length < MAX_SUGGESTIONS) startsEtf.push(name); }
        else if (startsStock.length < MAX_SUGGESTIONS) startsStock.push(name);
      } else if (lower.indexOf(q) > -1) {
        if (etf) { if (containsEtf.length < MAX_SUGGESTIONS) containsEtf.push(name); }
        else if (containsStock.length < MAX_SUGGESTIONS) containsStock.push(name);
      }
    }
    var domesticRows = startsStock.concat(startsEtf, containsStock, containsEtf).map(function (name) {
      return { code: map[name], name: name, market: 'kr' };
    });

    renderSuggestionRows(container, box, domesticRows, [], requestId);
    fetchUsSuggestions(query).then(function (usRows) {
      if (box.__suggestRequestId !== requestId) return;
      renderSuggestionRows(container, box, domesticRows, usRows, requestId);
    });
  }

  function fetchUsSuggestions(query) {
    var localRows = LOCAL_US_SYMBOLS.filter(function (row) {
      return (row.symbol + ' ' + row.name + ' ' + row.aliases).toLowerCase().indexOf(String(query || '').toLowerCase()) !== -1;
    }).slice(0, 8).map(function (row) {
      return { code: 'US:' + row.symbol, name: row.name, market: 'us' };
    });
    if (localRows.length) return Promise.resolve(localRows);
    var request = typeof global.fetch === 'function'
      ? global.fetch(US_SEARCH_URL + '?q=' + encodeURIComponent(query) + '&limit=8')
      : Promise.reject(new Error('fetch unavailable'));
    return request
      .then(function (response) {
        if (!response.ok) throw new Error('미국주식 검색 오류: ' + response.status);
        return response.json();
      })
      .then(function (body) {
        var rows = (body && body.data ? body.data : []).map(function (row) {
          var code = row.code || ('US:' + row.symbol);
          return { code: code, name: localizedUsName(code, row.name || row.symbol), market: 'us' };
        });
        if (!rows.length) throw new Error('미국주식 검색 결과 없음');
        return rows;
      })
      .catch(function () {
        return localRows;
      });
  }

  function renderSuggestionRows(container, box, domesticRows, usRows, requestId) {
    if (box.__suggestRequestId !== requestId) return;
    var domesticLimit = usRows.length ? Math.max(0, MAX_SUGGESTIONS - Math.min(usRows.length, 2)) : MAX_SUGGESTIONS;
    var rows = domesticRows.slice(0, domesticLimit).concat(usRows).slice(0, MAX_SUGGESTIONS);
    box.__suggestRows = rows;
    if (!rows.length) { hideSuggestions(box); return; }

    box.innerHTML = rows.map(function (row, index) {
      var label = row.market === 'us' ? '<span class="wl-suggest-market">US</span> ' + escapeHtml(row.name) + ' <small>(' + escapeHtml(String(row.code).replace(/^US:/i, '')) + ')</small>' : escapeHtml(row.name);
      return '<div class="wl-suggest-item" id="wlSuggestOption' + index + '" role="option" aria-selected="false"'
        + ' data-code="' + escapeAttr(row.code) + '" data-name="' + escapeAttr(row.name) + '">' + label + '</div>';
    }).join('');
    box.classList.add('active');
    box.__activeIndex = -1;
    if (box.__input) {
      box.__input.setAttribute('aria-expanded', 'true');
      box.__input.setAttribute('aria-activedescendant', '');
    }

    box.querySelectorAll('.wl-suggest-item').forEach(function (el, index) {
      el.addEventListener('mouseenter', function () {
        setActiveSuggestion(box, box.querySelectorAll('.wl-suggest-item'), index);
      });
      el.addEventListener('click', function () {
        var code = el.getAttribute('data-code') || el.getAttribute('data-name');
        var name = el.getAttribute('data-name');
        container.querySelector('#wlInput').value = name;
        hideSuggestions(box);
        addByQuery(container, code, name);
      });
    });
  }

  // 종목명/코드 -> { code, name }. 정확일치 우선, 부분일치는 1개일 때만.
  function resolveStock(query) {
    if (!query) return null;
    if (/^US:/i.test(query)) {
      var usSymbol = query.slice(3).trim().toUpperCase();
      return /^[A-Z][A-Z0-9.\-]{0,9}$/.test(usSymbol) ? { code: 'US:' + usSymbol, name: localizedUsName('US:' + usSymbol, usSymbol) } : null;
    }
    var map = global.KRX_MAP || {};
    if (/^[0-9A-Z]{6}$/i.test(query)) {
      for (var nm in map) {
        if (map.hasOwnProperty(nm) && map[nm].toUpperCase() === query.toUpperCase()) {
          return { code: map[nm], name: nm };
        }
      }
      return null;
    }
    if (map.hasOwnProperty(query)) return { code: map[query], name: query };

    var localQuery = query.toLowerCase();
    var localMatches = LOCAL_US_SYMBOLS.filter(function (row) {
      return (row.symbol + ' ' + row.name + ' ' + row.aliases).toLowerCase().indexOf(localQuery) !== -1;
    });
    if (localMatches.length === 1) {
      return { code: 'US:' + localMatches[0].symbol, name: localMatches[0].name };
    }

    if (/^[A-Z][A-Z0-9.\-]{0,9}$/i.test(query)) {
      var directSymbol = query.toUpperCase();
      var localUs = LOCAL_US_SYMBOLS.filter(function (row) { return row.symbol === directSymbol; })[0];
      return { code: 'US:' + directSymbol, name: localizedUsName('US:' + directSymbol, localUs ? localUs.name : directSymbol) };
    }

    var q = query.toLowerCase();
    var matches = [];
    for (var name in map) {
      if (map.hasOwnProperty(name) && name.toLowerCase().indexOf(q) > -1) matches.push(name);
    }
    if (matches.length === 1) return { code: map[matches[0]], name: matches[0] };
    return null;
  }

  // 코드/이름을 이미 아는 호출자(증시검색 ⭐ 버튼 등)를 위한 공개 API - 결과 코드로
  // 호출부가 버튼 상태(담김/실패 사유)를 갱신할 수 있게 한다. 위젯이 이 페이지에 없어도
  // (컨테이너 없이 localStorage만 조작) 동작해야 하므로 render(container) 호출은 컨테이너가
  // 있을 때만 한다.
  function addStock(code, name) {
    if (!code) return { ok: false, reason: 'invalid' };
    if (!remoteReady || !authState.authenticated) return { ok: false, reason: 'login' };
    var list = loadList();
    if (list.some(function (it) { return it.code === code; })) return { ok: false, reason: 'exists' };
    if (list.length >= MAX_ITEMS) return { ok: false, reason: 'full' };

    list.push({ code: code, name: localizedUsName(code, name || code), groupId: DEFAULT_GROUP_ID });
    var container = document.querySelector(CONTAINER_SELECTOR);
    saveList(list, container);
    if (container) render(container);
    return { ok: true };
  }

  function removeStock(code) {
    var list = loadList().filter(function (it) { return it.code !== code; });
    var container = document.querySelector(CONTAINER_SELECTOR);
    saveList(list, container);
    if (container) render(container);
  }

  function hasStock(code) {
    return loadList().some(function (it) { return it.code === code; });
  }

  function addByQuery(container, query, explicitName) {
    var catalog = waitForCatalog();
    if (catalog) {
      var pendingInput = container.querySelector('#wlInput').value;
      catalog.then(function () {
        if (container.querySelector('#wlInput').value === pendingInput) addByQuery(container, query, explicitName);
      }).catch(function () { showMsg(container, '종목 목록을 불러오지 못했습니다. 다시 추가해 주세요.'); });
      return;
    }
    var stock = resolveStock(query);
    if (stock && /^US:/i.test(stock.code)) stock.name = localizedUsName(stock.code, explicitName || stock.name);
    var input = container.querySelector('#wlInput');
    if (!stock) {
      showMsg(container, '종목을 찾을 수 없습니다: "' + query + '"');
      return;
    }

    var result = addStock(stock.code, stock.name);
    if (!result.ok) {
      if (result.reason === 'login') showMsg(container, '로그인 후 관심종목을 저장할 수 있습니다.');
      if (result.reason === 'exists') showMsg(container, stock.name + '은(는) 이미 관심종목에 있습니다.');
      else if (result.reason === 'full') showMsg(container, '관심종목은 최대 ' + MAX_ITEMS + '개까지 담을 수 있습니다.');
      input.value = '';
      return;
    }

    input.value = '';
    hideMsg(container);
  }

  function removeCode(container, code) {
    removeStock(code); // container가 있으니 removeStock 내부에서 다시 렌더링됨
  }

  function showMsg(container, text) {
    var el = container.querySelector('#wlMsg');
    el.textContent = text;
    el.hidden = false;
  }
  function hideMsg(container) {
    var el = container.querySelector('#wlMsg');
    el.hidden = true;
  }

  // ---- 렌더링 ----

  function render(container, preview) {
    var list = preview ? preview.items : loadList();
    var groups = preview ? preview.groups : loadGroups();
    var grid = container.querySelector('#wlGrid');
    var empty = container.querySelector('#wlEmpty');
    var count = container.querySelector('#wlCount');

    count.textContent = '(' + list.length + '/' + MAX_ITEMS + ')';

    if (!list.length) {
      empty.hidden = false;
    } else {
      empty.hidden = true;
    }

    grid.innerHTML = groups.map(function (group) {
      var items = list.filter(function (it) { return (it.groupId || DEFAULT_GROUP_ID) === group.id; });
      return buildGroup(group, items);
    }).join('');

    wireCardEvents(container);
    var codes = list.map(function (it) { return it.code; });
    var cachedQuotes = readQuoteCache(codes);
    codes.forEach(function (code) {
      if (cachedQuotes[code]) updateCard(container, code, cachedQuotes[code]);
    });
    if (preview) return; // 미리보기: 저장 시세만. 조회·실시간 연결은 서버 목록 확정 뒤 한 번만 시작한다.
    // 국내 종목만이면 WebSocket을 스냅샷과 동시에 연다. GAS 스냅샷(실측 2~8초)이나
    // 느린 VM 응답을 기다리느라 실시간 연결이 늦어지지 않게 한다.
    var hasUs = codes.some(function (code) { return /^US:/i.test(code); });
    if (!hasUs) startRealtimeQuotes(container, codes);
    // 2026-11-13: 국내·미국 스냅샷을 각각 도착하는 대로 표시한다(국내 카드가 느린 미국 조회를 기다리지 않음).
    fetchQuotesProgressive(codes, function (quoteByCode) {
      list.forEach(function (it) {
        if (quoteByCode[it.code] && !isLiveCard(container, it.code)) updateCard(container, it.code, quoteByCode[it.code]);
      });
    }).then(function () {
      // 미국 REST가 확인한 실제 거래소를 서버가 실시간 등록키에 재사용한다.
      // 초기 스냅샷 뒤 연결해야 미국 종목을 NAS/NYS/AMS에 중복 등록하지 않는다.
      if (hasUs) startRealtimeQuotes(container, codes);
    });
  }

  // WebSocket 체결이 이미 들어온 카드는 늦게 도착한 REST 스냅샷이 덮어쓰지 않는다.
  function isLiveCard(container, code) {
    var card = container.querySelector('.wl-card[data-code="' + cssEscape(code) + '"]');
    return !!card && card.getAttribute('data-live') === '1';
  }

  // 목록 구성(종목 추가/삭제/그룹)은 그대로고 실시간 연결만 재개하면 되는 경로(탭 재방문)
  // 전용 - render()와 달리 grid.innerHTML을 건드리지 않아 카드가 "-"로 초기화되는
  // 깜빡임 없이 값만 갈아끼운다. 목록 자체가 바뀌었을 수 있는 경로(종목 추가/삭제,
  // 그룹 변경, 최초 로딩)는 계속 render()를 쓴다.
  function resumeQuotesInPlace(container) {
    var list = loadList();
    var codes = list.map(function (it) { return it.code; });
    if (!codes.length) return;
    var cachedQuotes = readQuoteCache(codes);
    codes.forEach(function (code) {
      if (cachedQuotes[code]) updateCard(container, code, cachedQuotes[code]);
    });
    // 실패해도 아래 웹소켓/폴백이 이어서 갱신하고, 화면엔 직전 값이 그대로 남는다
    // (render()처럼 "-"로 되돌리지 않음 - 이게 이 함수를 만든 이유).
    fetchQuotesProgressive(codes, function (quoteByCode) {
      list.forEach(function (it) {
        if (quoteByCode[it.code]) updateCard(container, it.code, quoteByCode[it.code]);
      });
    }).then(function () { startRealtimeQuotes(container, codes); });
  }

  function buildGroup(group, items) {
    return '<section class="wl-group' + (group.collapsed ? ' is-collapsed' : '') + '" data-group-id="' + escapeAttr(group.id) + '">'
      + '<div class="wl-group-head">'
      + '<button type="button" class="wl-group-toggle" aria-expanded="' + (!group.collapsed) + '">'
      + '<span>' + escapeHtml(group.name) + '</span><span class="wl-group-count">' + items.length + '</span><span class="wl-chevron">⌃</span>'
      + '</button>'
      + (group.id === DEFAULT_GROUP_ID ? '' : '<button type="button" class="wl-group-delete" aria-label="그룹 삭제">삭제</button>')
      + '</div><div class="wl-group-items" data-group-id="' + escapeAttr(group.id) + '">'
      + (items.length ? items.map(function (it) { return buildCard(it.code, localizedUsName(it.code, it.name)); }).join('') : '<p class="wl-group-empty">이 그룹에 종목이 없습니다.</p>')
      + '</div></section>';
  }

  function buildCard(code, name) {
    return ''
      + '<div class="wl-card" data-code="' + escapeAttr(code) + '" data-name="' + escapeAttr(name) + '" tabindex="0" role="link" draggable="true">'
      + '<span class="wl-drag-handle" aria-hidden="true">⋮⋮</span>'
      + '<button type="button" class="wl-remove" data-code="' + escapeAttr(code) + '" aria-label="관심종목 삭제">★</button>'
      + '<div class="wl-name">' + stockIconHtml(code) + '<span class="wl-name-text">' + escapeHtml(name) + '</span></div>'
      + '<div class="wl-quote"><div class="wl-session" data-field="session" hidden></div><div class="wl-change" data-field="change">-</div><div class="wl-price" data-field="price">-</div></div>'
      + '</div>';
  }

  // 2026-09-14: 서버가 KIS 실시간 등록 자리(40)에 못 넣은 종목을 `coverage`로 알려준다. 그
  // 종목은 서버가 REST 통합 시세로 약 15초마다 채워 보내므로 카드에 "지연"을 표시한다.
  function markDelayedCards_(container, delayed) {
    var map = {};
    (delayed || []).forEach(function (code) { map[code] = true; });
    var cards = container.querySelectorAll('.wl-card[data-code]');
    for (var i = 0; i < cards.length; i++) {
      cards[i].classList.toggle('is-delayed', !!map[cards[i].getAttribute('data-code')]);
    }
  }

  function updateCard(container, code, quote) {
    publishQuote(code, quote);
    var card = container.querySelector('.wl-card[data-code="' + cssEscape(code) + '"]');
    if (!card) return;
    var priceEl = card.querySelector('[data-field="price"]');
    var changeEl = card.querySelector('[data-field="change"]');
    var sessionEl = card.querySelector('[data-field="session"]');

    if (!quote) {
      priceEl.textContent = '조회 실패';
      changeEl.textContent = '';
      if (sessionEl) sessionEl.hidden = true;
      return;
    }

    var signature = [quote.price, quote.change, quote.changeRate].join('|');
    var sameSignature = card.getAttribute('data-quote-signature') === signature;
    card.setAttribute('data-quote-signature', signature);

    var isUs = /^US:/i.test(code);
    // 실시간 WebSocket 시세(quote.type==='quote')는 marketState를 안 실어 보낸다 - REST가
    // 채워둔 배지를 여기서 지우지 않고 그대로 둔다(marketState가 있을 때만 갱신).
    if (sessionEl && (quote.marketState != null || quote.market_state != null)) {
      // 국내는 공통 krQuoteSession(공급자 market_state·price_session·exchange 근거), 미국은 기존 문구.
      var hours = global.MarketHours;
      var sessionLabel = !isUs && hours && hours.krQuoteSession
        ? hours.krQuoteSession(quote).label
        : usSessionLabel(quote.marketState || quote.market_state);
      // 2026-12-07 사용자 지시: 미국 종목은 프리마켓·정규장 등 세션을 이름표(배지)로 보여준다.
      // 시세 출처(us-quote)는 야간 체결을 주지 않으므로, 공통 시계가 나이트세션이면 '나이트세션 · 마지막 시세'로 구분한다.
      var usState = isUs ? String(quote.marketState || quote.market_state || '') : '';
      if (isUs && usState === 'closed' && hours && hours.us) {
        var usClock = hours.us();
        if (usClock && usClock.phase === 'night') sessionLabel = '나이트세션 · 마지막 시세';
      }
      // 2026-12-21 사용자 요청: 세션 이름표는 한 글자 배지(프·정·후·야·마·휴)로, 전체 문구는 마우스 올림·접근성 이름에 남긴다(국내·미국 공통).
      var sessionKindNow = sessionKind(sessionLabel);
      sessionEl.textContent = sessionBadgeChar(sessionLabel, sessionKindNow);
      sessionEl.title = sessionLabel || '';
      if (sessionLabel) sessionEl.setAttribute('aria-label', sessionLabel); else sessionEl.removeAttribute('aria-label');
      sessionEl.hidden = !sessionLabel;
      // 2026-12-08 사용자 지시: 국내(정규장·프리/애프터·NXT·장 마감)도 미국과 같은 이름표·색으로 통일한다.
      sessionEl.classList.add('wl-session-tag');
      sessionEl.setAttribute('data-session', sessionKind(sessionLabel));
      if (isUs) sessionEl.setAttribute('data-us-session', usState === 'closed' && /나이트/.test(sessionLabel) ? 'night' : usState || 'unknown');
    }
    if (sameSignature) return;
    var price = Number(quote.price);
    priceEl.textContent = isUs && !isNaN(price)
      ? '$' + price.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
      : formatNumber(quote.price) + '원';
    var changeRate = Number(quote.changeRate);
    // 일부 브로커 응답은 change 금액을 절댓값으로 보낸다. 화면 방향은
    // 항상 부호가 있는 changeRate를 우선 사용한다.
    var direction = !isNaN(changeRate) && changeRate !== 0 ? changeRate : Number(quote.change);
    changeEl.textContent = isNaN(changeRate)
      ? ''
      : arrowSymbol(direction) + Math.abs(changeRate).toFixed(2) + '%';
    changeEl.classList.remove('wl-up', 'wl-down', 'wl-flat');
    changeEl.classList.add(direction > 0 ? 'wl-up' : direction < 0 ? 'wl-down' : 'wl-flat');
  }

  // ---- 실시간 시세(WebSocket) ----

  function stopRealtimeQuotes() {
    realtimeGeneration += 1;
    clearTimeout(realtimeReconnectTimer);
    clearTimeout(realtimeKickoffTimer);
    clearInterval(realtimeFallbackTimer);
    clearInterval(realtimeDomesticFallbackTimer);
    clearInterval(realtimeKeepaliveTimer);
    realtimeReconnectTimer = null;
    realtimeKickoffTimer = null;
    realtimeFallbackTimer = null;
    realtimeDomesticFallbackTimer = null;
    realtimeKeepaliveTimer = null;
    if (realtimeSocket) {
      realtimeSocket.onclose = null;
      realtimeSocket.close();
      realtimeSocket = null;
    }
  }

  function refreshQuotesOnce(container, codes) {
    Watchlist.fetchQuotes(codes)
      .then(function (quoteByCode) {
        writeQuoteCache(quoteByCode);
        codes.forEach(function (code) {
          // 일시적인 429/브로커 오류가 와도 기존 숫자를 지우지 않는다.
          if (quoteByCode[code]) updateCard(container, code, quoteByCode[code]);
        });
      })
      .catch(function () {});
  }

  function nextRealtimeKickoff(now) {
    var sessions = [
      [8, 0], [9, 0], [15, 30], [17, 0], [22, 30]
    ];
    var next = null;
    for (var day = 0; day <= 1; day++) {
      sessions.forEach(function (session) {
        var candidate = new Date(now.getFullYear(), now.getMonth(), now.getDate() + day, session[0], session[1], 0, 0);
        if (candidate.getTime() <= now.getTime() + 1000) return;
        if (!next || candidate < next) next = candidate;
      });
    }
    return next;
  }

  function isDomesticSessionTime(now) {
    var day = now.getDay();
    if (day === 0 || day === 6) return false;
    var minutes = now.getHours() * 60 + now.getMinutes();
    return minutes >= 8 * 60 && minutes < 20 * 60;
  }

  function scheduleRealtimeKickoff(container, codes, generation) {
    clearTimeout(realtimeKickoffTimer);
    var now = new Date();
    var next = nextRealtimeKickoff(now);
    if (!next) return;
    realtimeKickoffTimer = setTimeout(function () {
      realtimeKickoffTimer = null;
      if (generation === realtimeGeneration && !document.hidden) {
        // WebSocket가 장 전환 직후 아직 첫 체결을 받지 못해도 즉시 최신값을 반영한다.
        refreshQuotesOnce(container, codes);
      }
      if (generation === realtimeGeneration) scheduleRealtimeKickoff(container, codes, generation);
    }, Math.max(1000, next.getTime() - now.getTime()));
  }

  function startRealtimeQuotes(container, codes) {
    stopRealtimeQuotes();
    if (!codes.length || document.hidden) return;

    // 국내 코드는 키움, 미국 코드는 Finnhub 스트림으로 서버가 분리 중계한다.
    // 서버가 codes에서 시장별로 나눠 처리하므로 두 시장을 모두 구독해야 한다.
    var domesticCodes = codes.filter(function (code) { return !/^US:/i.test(code); });
    var usCodes = codes.filter(function (code) { return /^US:/i.test(code); });
    var canUseSocket = codes.length && ('WebSocket' in global);

    var generation = realtimeGeneration;
    var encodedCodes = codes.map(encodeURIComponent).join(',');

    function connect() {
      if (generation !== realtimeGeneration || document.hidden) return;

      var socket = new WebSocket(REALTIME_QUOTES_URL + '?codes=' + encodedCodes);
      realtimeSocket = socket;

      socket.onmessage = function (event) {
        if (generation !== realtimeGeneration) return;
        try {
          var quote = JSON.parse(event.data);
          if (quote.type === 'quote' && quote.code) {
            updateCard(container, quote.code, quote);
            var liveCard = container.querySelector('.wl-card[data-code="' + cssEscape(quote.code) + '"]');
            if (liveCard) liveCard.setAttribute('data-live', '1');
          }
          else if (quote.type === 'coverage') markDelayedCards_(container, quote.delayed);
        } catch (err) {}
      };

      socket.onopen = function () {
        clearInterval(realtimeKeepaliveTimer);
        realtimeKeepaliveTimer = setInterval(function () {
          if (socket.readyState === WebSocket.OPEN) socket.send('ping');
        }, 20000);
      };

      socket.onerror = function () {
        socket.close();
      };

      socket.onclose = function () {
        clearInterval(realtimeKeepaliveTimer);
        realtimeKeepaliveTimer = null;
        if (generation !== realtimeGeneration || document.hidden) return;
        realtimeReconnectTimer = setTimeout(connect, REALTIME_RECONNECT_MS);
      };
    }

    // WebSocket이 일시적으로 끊기거나 상류가 재접속 중인 경우를 위한 안전망이다.
    // 이 조회는 전체 목록을 다시 그리지 않고 실제로 바뀐 행만 DOM을 수정한다.
    // 국내 장 전환 직후에는 키움 WebSocket이 연결돼도 첫 체결 이벤트가 늦을 수 있다.
    // 국내 GAS 스냅샷만 짧게 폴백해 0.00% 고정 표시를 막고, 미국 API 호출은 기존 주기를 유지한다.
    realtimeDomesticFallbackTimer = setInterval(function () {
      if (domesticCodes.length && isDomesticSessionTime(new Date())) {
        refreshQuotesOnce(container, domesticCodes);
      }
    }, REALTIME_DOMESTIC_FALLBACK_MS);
    realtimeFallbackTimer = setInterval(function () {
      if (usCodes.length) refreshQuotesOnce(container, usCodes);
    }, REALTIME_FALLBACK_MS);

    if (canUseSocket) connect();
    scheduleRealtimeKickoff(container, codes, generation);
  }

  function wireCardEvents(container) {
    container.querySelectorAll('.wl-remove').forEach(function (btn) {
      btn.addEventListener('click', function (e) {
        e.stopPropagation();
        removeCode(container, btn.getAttribute('data-code'));
      });
    });
    container.querySelectorAll('.wl-card').forEach(function (card) {
      function goToRealtime() {
        if (global.StockSearchPanel && global.StockSearchPanel.closeGlobalWatchlist) global.StockSearchPanel.closeGlobalWatchlist();
        location.href = STOCK_SEARCH_PAGE_URL + '?code=' + encodeURIComponent(card.getAttribute('data-code'))
          + '&name=' + encodeURIComponent(card.getAttribute('data-name'))
          + '&from=my';
      }
      card.addEventListener('click', function (e) {
        if (didDrag) { didDrag = false; return; }
        if (!e.target.closest('button, select')) goToRealtime();
      });
      card.addEventListener('keydown', function (e) { if (e.key === 'Enter') goToRealtime(); });
      card.addEventListener('dragstart', function (e) {
        draggedCode = card.getAttribute('data-code');
        didDrag = true;
        card.classList.add('is-dragging');
        e.dataTransfer.effectAllowed = 'move';
        e.dataTransfer.setData('text/plain', draggedCode);
      });
      card.addEventListener('dragend', function () {
        card.classList.remove('is-dragging');
        container.querySelectorAll('.wl-group-items').forEach(function (items) { items.classList.remove('is-drag-over'); });
        persistDraggedOrder(container);
        draggedCode = null;
        setTimeout(function () { didDrag = false; }, 0);
      });
      // 2026-08-31: 순서 변경·그룹 이동이 HTML5 드래그앤드롭으로만 돼 있어서 터치 기기에서는
      // 아예 동작하지 않았다(모바일 브라우저는 터치 제스처로 drag 이벤트를 만들지 않는다).
      // 사용자 리포트: "모바일에서 관심종목간 이동이 불편해".
      // js/home-widgets.js가 홈 위젯에 쓰는 포인터 이벤트 방식을 그대로 가져오되, 여기서는
      // 전용 손잡이(.wl-drag-handle)를 모바일에 노출하고 그 위에서만 끌 수 있게 한다.
      // 손잡이에 touch-action:none을 주므로 목록 스크롤과 충돌하지 않고, 잡는 순간 바로
      // 끌리기 시작해 길게 누르기를 기다릴 필요가 없다(홈 위젯은 카드 전체가 대상이라
      // 450ms 길게 누르기가 필요했던 것 - 손잡이가 있으면 의도가 이미 분명하다).
      var handle = card.querySelector('.wl-drag-handle');
      if (handle && global.PointerEvent) wireTouchDrag(container, card, handle);
    });
    container.querySelectorAll('.wl-group-items').forEach(function (items) {
      items.addEventListener('dragover', function (e) {
        if (!draggedCode) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = 'move';
        items.classList.add('is-drag-over');
        var dragging = container.querySelector('.wl-card[data-code="' + cssEscape(draggedCode) + '"]');
        var before = getDragBeforeElement(items, e.clientY);
        if (dragging) items.insertBefore(dragging, before);
      });
      items.addEventListener('dragleave', function (e) {
        if (!items.contains(e.relatedTarget)) items.classList.remove('is-drag-over');
      });
      items.addEventListener('drop', function (e) { e.preventDefault(); items.classList.remove('is-drag-over'); });
    });
    container.querySelectorAll('.wl-group-toggle').forEach(function (button) {
      button.addEventListener('click', function () {
        var id = button.closest('.wl-group').getAttribute('data-group-id');
        var groups = loadGroups();
        groups.forEach(function (group) { if (group.id === id) group.collapsed = !group.collapsed; });
        saveGroups(groups, container);
        render(container);
      });
    });
    container.querySelectorAll('.wl-group-delete').forEach(function (button) {
      button.addEventListener('click', function () {
        var id = button.closest('.wl-group').getAttribute('data-group-id');
        var groups = loadGroups();
        var target = groups.find(function (group) { return group.id === id; });
        if (!target || id === DEFAULT_GROUP_ID) return;
        if (!global.confirm('“' + target.name + '” 그룹을 삭제할까요?\n그룹 안의 관심종목은 삭제되지 않고 기본 그룹으로 이동합니다.')) return;
        groups = groups.filter(function (group) { return group.id !== id; });
        var list = loadList();
        list.forEach(function (item) { if ((item.groupId || DEFAULT_GROUP_ID) === id) item.groupId = DEFAULT_GROUP_ID; });
        saveGroups(groups, container);
        saveList(list, container);
        render(container);
      });
    });
  }

  // 드로어 밖(예: /page/watchlist 본문)에서도 자동 스크롤이 되도록 실제 스크롤 조상을 찾는다.
  function scrollableAncestor(node) {
    for (var el = node.parentElement; el; el = el.parentElement) {
      var overflowY = getComputedStyle(el).overflowY;
      if ((overflowY === 'auto' || overflowY === 'scroll') && el.scrollHeight > el.clientHeight) return el;
    }
    return null;
  }

  // 포인터 좌표가 어느 그룹 목록 위인지 찾는다.
  // elementFromPoint를 먼저 쓰되(가장 정확), 그것만 믿지 않고 사각형 판정으로 보완한다 -
  // 좌표가 시각 뷰포트 밖이면 elementFromPoint가 null을 돌려주기 때문이다(드래그 중
  // 목록 끝까지 끌었을 때 실제로 발생). 세로 위치가 어느 그룹에도 딱 안 걸리면 가장
  // 가까운 그룹으로 붙여서, 그룹 사이 여백에서 끌어도 반응이 끊기지 않게 한다.
  function groupItemsAtPoint(container, x, y) {
    var under = document.elementFromPoint(x, y);
    var hit = under && under.closest ? under.closest('.wl-group-items') : null;
    if (hit && container.contains(hit)) return hit;
    var lists = Array.prototype.slice.call(container.querySelectorAll('.wl-group-items'));
    if (!lists.length) return null;
    var nearest = null;
    var nearestGap = Number.POSITIVE_INFINITY;
    for (var i = 0; i < lists.length; i++) {
      var rect = lists[i].getBoundingClientRect();
      if (!rect.height && !rect.width) continue;   // 접힌 그룹은 건너뛴다
      if (y >= rect.top && y <= rect.bottom) return lists[i];
      var gap = y < rect.top ? rect.top - y : y - rect.bottom;
      if (gap < nearestGap) { nearestGap = gap; nearest = lists[i]; }
    }
    return nearest;
  }

  // 포인터(터치·펜) 기반 드래그. 마우스는 기존 HTML5 드래그앤드롭이 그대로 처리하므로
  // 여기서는 건드리지 않는다 - 한 입력에 두 경로가 겹치지 않게 pointerType으로 가른다.
  function wireTouchDrag(container, card, handle) {
    var state = null;

    // 카드를 지금 포인터 위치에 맞는 자리로 옮긴다. pointermove와 자동 스크롤 루프가
    // 같은 함수를 쓴다 - 손가락이 멈춰 있어도 화면이 흐르면 꽂히는 자리가 달라지므로
    // 스크롤할 때마다 다시 계산해야 한다.
    function placeAtPointer() {
      if (!state) return;
      var items = groupItemsAtPoint(container, state.x, state.y);
      if (!items) return;
      container.querySelectorAll('.wl-group-items').forEach(function (list) {
        list.classList.toggle('is-drag-over', list === items);
      });
      var before = getDragBeforeElement(items, state.y);
      if (before) items.insertBefore(card, before);
      else items.appendChild(card);
    }

    // 2026-08-31 사용자 리포트: "미국 탭으로 이동시킬 공간이 없어".
    // 옮길 그룹이 화면 밖(목록 아래쪽)에 있으면 손가락을 아래로 끌어도 패널이 따라
    // 스크롤되지 않아 도달할 방법이 없었다. 포인터가 스크롤 영역 위/아래 가장자리에
    // 머무는 동안 rAF로 계속 스크롤한다(손가락이 멈춰 있어도 계속 흘러야 하므로
    // pointermove가 아니라 별도 루프여야 한다).
    function autoScrollStep() {
      if (!state || !state.scroller) { state && (state.raf = 0); return; }
      var rect = state.scroller.getBoundingClientRect();
      var edge = Math.min(64, rect.height / 4);
      var delta = 0;
      if (state.y < rect.top + edge) delta = -Math.ceil((rect.top + edge - state.y) / 4);
      else if (state.y > rect.bottom - edge) delta = Math.ceil((state.y - (rect.bottom - edge)) / 4);
      if (delta) {
        var before = state.scroller.scrollTop;
        state.scroller.scrollTop += delta;
        if (state.scroller.scrollTop !== before) placeAtPointer();
      }
      state.raf = global.requestAnimationFrame(autoScrollStep);
    }

    function cleanup(save) {
      if (!state) return;
      if (state.raf) global.cancelAnimationFrame(state.raf);
      if (handle.releasePointerCapture && state.pointerId != null) {
        try { handle.releasePointerCapture(state.pointerId); } catch (err) { /* 이미 해제됨 */ }
      }
      card.classList.remove('is-dragging', 'is-touch-dragging');
      container.classList.remove('is-reordering');
      container.querySelectorAll('.wl-group-items').forEach(function (items) {
        items.classList.remove('is-drag-over');
      });
      if (save) persistDraggedOrder(container);
      draggedCode = null;
      state = null;
      // 손을 뗀 직후의 click이 종목 상세로 넘어가지 않게 한 틱 뒤에 푼다.
      setTimeout(function () { didDrag = false; }, 0);
    }

    handle.addEventListener('pointerdown', function (event) {
      if (event.pointerType === 'mouse') return;
      event.preventDefault();
      state = {
        pointerId: event.pointerId,
        x: event.clientX,
        y: event.clientY,
        scroller: card.closest('.global-watchlist-panel') || scrollableAncestor(card),
        raf: 0
      };
      draggedCode = card.getAttribute('data-code');
      didDrag = true;
      card.classList.add('is-dragging', 'is-touch-dragging');
      // 끄는 동안에만 빈 그룹의 드롭 자리를 크게 열어준다(평소엔 목록이 길어지지 않게).
      container.classList.add('is-reordering');
      if (handle.setPointerCapture) {
        try { handle.setPointerCapture(event.pointerId); } catch (err) { /* 캡처 없이 진행 */ }
      }
      if (navigator.vibrate) navigator.vibrate(20);
      if (global.requestAnimationFrame) state.raf = global.requestAnimationFrame(autoScrollStep);
    });

    handle.addEventListener('pointermove', function (event) {
      if (!state || state.pointerId !== event.pointerId) return;
      event.preventDefault();
      state.x = event.clientX;
      state.y = event.clientY;
      // 포인터 아래의 그룹 목록을 찾는다. 다른 그룹 위로 가면 그대로 그 그룹에 꽂히므로
      // 순서 변경과 그룹 간 이동이 같은 동작으로 처리된다(persistDraggedOrder가 카드가
      // 실제로 들어가 있는 .wl-group-items의 data-group-id를 읽어 저장한다).
      placeAtPointer();
    }, { passive: false });

    handle.addEventListener('pointerup', function (event) {
      if (!state || state.pointerId !== event.pointerId) return;
      cleanup(true);
    });
    handle.addEventListener('pointercancel', function (event) {
      if (!state || state.pointerId !== event.pointerId) return;
      cleanup(false);
    });
  }

  function getDragBeforeElement(items, pointerY) {
    var cards = Array.prototype.slice.call(items.querySelectorAll('.wl-card:not(.is-dragging)'));
    var closest = { offset: Number.NEGATIVE_INFINITY, element: null };
    cards.forEach(function (card) {
      var rect = card.getBoundingClientRect();
      var offset = pointerY - rect.top - rect.height / 2;
      if (offset < 0 && offset > closest.offset) closest = { offset: offset, element: card };
    });
    return closest.element;
  }

  function persistDraggedOrder(container) {
    if (!draggedCode) return;
    var current = loadList();
    var byCode = {};
    current.forEach(function (item) { byCode[item.code] = item; });
    var next = [];
    container.querySelectorAll('.wl-group-items').forEach(function (items) {
      var groupId = items.getAttribute('data-group-id') || DEFAULT_GROUP_ID;
      items.querySelectorAll('.wl-card').forEach(function (card) {
        var item = byCode[card.getAttribute('data-code')];
        if (!item) return;
        item.groupId = groupId;
        next.push(item);
      });
    });
    if (next.length === current.length) {
      saveList(next, container);
      render(container);
    }
  }

  // ---- 시세 조회 (기존 티커 프록시 재사용, 신규 GAS 엔드포인트 불필요) ----

  function fetchQuotes(codes) {
    if (!codes.length) return Promise.resolve({});
    var domesticCodes = codes.filter(function (code) { return !/^US:/i.test(code); });
    var usCodes = codes.filter(function (code) { return /^US:/i.test(code); });
    // 실시간 종목 상세 페이지에서는 관심종목 서랍이 닫혀 있어도 목록이
    // 초기화되며 미국 종목 REST 요청을 한꺼번에 보낸다. 이 요청 폭주가
    // 같은 VM rate limit을 쓰는 상세 종목의 첫 /us-quote를 429로 만들 수
    // 있으므로, 서랍을 열기 전에는 WebSocket·캐시만 사용한다.
    if (isClosedOnStockSearchPage()) usCodes = [];

    return Promise.all([
      fetchDomesticQuotes(domesticCodes).catch(function () { return {}; }),
      withTimeout(fetchUsQuotes(usCodes), FETCH_TIMEOUT_MS).catch(function () { return {}; })
    ]).then(function (parts) {
      return Object.assign({}, parts[0], parts[1]);
    });
  }

  // 관심종목 서랍 전용: 국내·미국 결과를 각각 도착하는 즉시 onPart로 넘기고 캐시에 쓴다. 둘 다 끝나면(실패 포함) 완료.
  // 공개 Watchlist.fetchQuotes(전체를 한 번에 돌려주는 계약)는 다른 화면이 쓰므로 그대로 둔다.
  function fetchQuotesProgressive(codes, onPart) {
    if (!codes.length) return Promise.resolve();
    var domesticCodes = codes.filter(function (code) { return !/^US:/i.test(code); });
    var usCodes = codes.filter(function (code) { return /^US:/i.test(code); });
    var merged = {}; // 캐시는 통째로 덮어쓰므로 이번 조회분을 모아 쓴다(먼저 온 국내분이 뒤의 미국분에 지워지지 않게)
    function part(load) {
      return Promise.resolve().then(load).then(function (byCode) {
        if (!byCode || !Object.keys(byCode).length) return;
        writeQuoteCache(Object.assign(merged, byCode));
        onPart(byCode);
      }).catch(function () { /* 최초 시세 실패 시에도 WebSocket과 저빈도 폴백이 이어서 갱신한다 */ });
    }
    return Promise.all([
      part(function () { return fetchDomesticQuotes(domesticCodes); }),
      // 종목 상세에서 닫힌 서랍은 미국 REST를 보내지 않는다(fetchQuotes와 같은 규칙).
      part(function () { return withTimeout(fetchUsQuotes(isClosedOnStockSearchPage() ? [] : usCodes), FETCH_TIMEOUT_MS); })
    ]);
  }

  // 미국 시세 요청에는 타임아웃이 없어 VM이 느리면 국내 시세 표시까지 함께 붙잡았다.
  function withTimeout(promise, ms) {
    return new Promise(function (resolve, reject) {
      var timer = setTimeout(function () { reject(new Error('timeout')); }, ms);
      promise.then(function (v) { clearTimeout(timer); resolve(v); }, function (e) { clearTimeout(timer); reject(e); });
    });
  }

  function isClosedOnStockSearchPage() {
    if (!/^\/(?:page|pages)\/stock-search\/?$/.test(location.pathname)) return false;
    var drawer = document.querySelector('.global-watchlist-drawer');
    return !!drawer && !drawer.classList.contains('is-open');
  }

  function fetchDomesticQuotes(codes) {
    if (!codes.length) return Promise.resolve({});
    return global.NineAPI.domesticQuotes(codes, {timeoutMs:FETCH_TIMEOUT_MS})
      .then(function (data) {
        var byCode = {};
        (data || []).forEach(function (q) { byCode[q.code] = q; });
        return byCode;
      });
  }

  function fetchUsQuotes(codes) {
    if (!codes.length) return Promise.resolve({});
    var symbols = codes.map(function (code) {
      return String(code).replace(/^US:/i, '').toUpperCase();
    });
    return global.NineHttp.json(API_BASE_URL + '/us-quotes?symbols=' + encodeURIComponent(symbols.join(',')))
      .then(function (body) {
        var payload = body && body.data ? body.data : body;
        var rows = payload && Array.isArray(payload.items) ? payload.items : [];
        var byCode = {};
        rows.forEach(function (data) {
          var symbol = String(data && data.symbol || '').toUpperCase();
          if (!symbol || data.price == null) return;
          byCode['US:' + symbol] = normalizeUsQuote(symbol, data);
        });
        return byCode;
      })
      .catch(function () { return fetchUsQuotesIndividually(codes); });
  }

  function normalizeUsQuote(symbol, data) {
    return {
      code: 'US:' + symbol,
      price: data && data.price,
      change: data && data.change,
      changeRate: data && (data.change_rate != null ? data.change_rate : data.changeRate),
      high: data && (data.high != null ? data.high : data.day_high),
      low: data && (data.low != null ? data.low : data.day_low),
      volume: data && (data.volume != null ? data.volume : data.acc_trde_qty),
      marketCap: data && (data.market_cap != null ? data.market_cap : data.marketCap),
      week52High: data && (data.week52_high != null ? data.week52_high : data.week52High),
      week52Low: data && (data.week52_low != null ? data.week52_low : data.week52Low),
      open: data && (data.open != null ? data.open : data.open_price),
      // 2026-09-23 사용자 지적("미국은 본장만 보여?? 프리마켓이나 애프터장은 안보여") -
      // 시세 자체는 세션과 무관하게 항상 최신이었지만(us_stocks.py market_state 참고)
      // 카드에는 장전/장후 구분을 표시할 자리가 없어 본장처럼 보였다.
      marketState: data && data.market_state
    };
  }

  function fetchUsQuotesIndividually(codes) {
    return Promise.all(codes.map(function (code) {
      var symbol = String(code).replace(/^US:/i, '').toUpperCase();
      return global.NineHttp.json(API_BASE_URL + '/us-quote/' + encodeURIComponent(symbol))
        .then(function (body) {
          var data = body && body.data ? body.data : body;
          return normalizeUsQuote(symbol, data);
        })
        .catch(function () { return null; });
    })).then(function (rows) {
      var byCode = {};
      rows.forEach(function (row) { if (row && row.price != null) byCode[row.code] = row; });
      return byCode;
    });
  }

  // ---- 유틸 ----

  function arrowSymbol(change) {
    if (change > 0) return '▲';
    if (change < 0) return '▼';
    return '';
  }

  // js/us-stocks.js의 marketStateLabel()과 같은 문구(장전/정규장/장후/장 마감).
  // 세션 이름표 색 분류: 국내·미국 공통 문구 기준(정규/프리·장전/애프터·장후·시간외/나이트/마감·휴장)
  function sessionKind(label) {
    var t = String(label || '');
    if (/나이트/.test(t)) return 'night';
    if (/휴장|마감|미수신/.test(t)) return 'closed';
    if (/프리|장전|장 시작 전|동시호가/.test(t)) return 'pre';
    if (/애프터|장후|시간외/.test(t)) return 'post';
    if (/정규|장중/.test(t)) return 'regular';
    return 'unknown';
  }

  function sessionBadgeChar(label, kind) {
    var t = String(label || '');
    if (!t) return '';
    if (kind === 'pre') return '프';
    if (kind === 'regular') return '정';
    if (kind === 'post') return '후';
    if (kind === 'night') return '야';
    if (kind === 'closed') return /휴장/.test(t) ? '휴' : '마';
    return t.charAt(0);
  }

  function usSessionLabel(state) {
    return global.NineUI.marketSessionLabel(state);
  }

  function formatNumber(n) {
    var num = Number(n);
    if (isNaN(num)) return String(n);
    return num.toLocaleString('ko-KR');
  }

  function escapeHtml(s) { return global.NineUI.escapeHtml(s); }
  function escapeAttr(s) { return escapeHtml(s); }
  function cssEscape(s) {
    return String(s).replace(/["\\]/g, '\\$&');
  }

  var Watchlist = {
    init: init,
    fetchQuotes: fetchQuotes,
    add: addStock,
    remove: removeStock,
    has: hasStock,
    updateHolding: updateHolding,
    addGroup: addGroup,
    removeGroup: removeGroup,
    moveStock: moveStock,
    setGroupCollapsed: setGroupCollapsed,
    getList: function () { return loadList(); },
    getGroups: function () { return loadGroups(); },
    getCachedQuotes: function (codes) { return readQuoteCache(codes || []); },
    onChange: function (listener) { if (typeof listener === 'function') changeListeners.push(listener); },
    isReady: function () { return remoteReady && authState.authenticated; },
    getStatus: function () { return Object.assign({}, loadState); },
    refresh: function () { var container = document.querySelector(CONTAINER_SELECTOR); return container ? loadRemoteState(container) : Promise.resolve(); },
    MAX_ITEMS: MAX_ITEMS
  };
  global.Watchlist = Watchlist;

  // defer scripts can run before skin-shell; DOMContentLoaded follows all defer scripts.
  // Dynamically loaded modules can initialize immediately once the common runtime exists.
  if (document.readyState === 'loading' || !global.NineAPI) {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})(window);
