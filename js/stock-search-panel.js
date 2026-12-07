/**
 * 종목검색 - 왼쪽 사이드바(커뮤니티 메뉴 바로 아래) 검색창
 *
 * v1(플로팅 🔍 버튼 + 전체화면 오버레이)과 v2(플로팅 버튼 + 소형 드롭다운)는 라이브 확인 결과
 * 클릭이 먹통이 되거나 어색하게 뜨는 문제가 있었고, 사용자 피드백은 "왼쪽 사이드바 커뮤니티
 * 밑에 음각 스타일 검색창(플레이스홀더: 종목검색)으로 달라"였다. 그래서 이 v3는 플로팅
 * 엘리먼트를 만들지 않고, js/skin-menu.js가 사이드바에 미리 심어둔 #navSearchInput/
 * #navSearchSuggest에 자동완성 + 이동 로직만 붙인다(마크업은 skin-menu.js 담당, 동작은
 * 여기 담당 - 검색 로직을 한 곳에 모아두기 위한 분리).
 *
 * 종목을 고르면 이미 있는 종목분석 페이지(/page/foreign-flow?code=&name=, js/invest-signal.js가
 * 쓰는 것과 동일한 이동 방식)로 이동한다 - 새 Tistory 페이지를 만들 필요 없음.
 *
 * 즐겨찾기(★)·최근검색(최대 10개)·마지막 조회 종목은 이 브라우저의 localStorage에 저장된다:
 *   stock:lastSelected, stock:favorites, stock:recent
 * 입력창이 비어있을 때 즐겨찾기+최근검색을 드롭다운으로 보여주고, 각 행 오른쪽 별표를 눌러
 * 그 자리에서 즐겨찾기 추가/해제할 수 있다(이동 없이 토글만 됨 - stopPropagation).
 */
(function (global) {
  'use strict';

  var KRX_MAP_JS = ((typeof NineAsset !== 'undefined' && NineAsset.base) || 'https://goodbyestarwars.github.io/tistory-ticker/') + 'data/krx_map.js';
  var WATCHLIST_JS = ((typeof NineAsset !== 'undefined' && NineAsset.base) || 'https://goodbyestarwars.github.io/tistory-ticker/') + 'js/watchlist.js?v=20261207-sector-oneline';
  var WATCHLIST_CSS = ((typeof NineAsset !== 'undefined' && NineAsset.base) || 'https://goodbyestarwars.github.io/tistory-ticker/') + 'css/watchlist.css?v=20261207-sector-oneline';
  var WATCHLIST_OPEN_KEY = 'wl_drawer_open_v1';
  // 상단/사이드바 종목검색은 먼저 실시간 호가와 차트를 확인하는 흐름으로 연결한다.
  // 종목분석은 실시간 시세 상세의 명시적 버튼에서 이어간다.
  var TARGET_PAGE = '/page/stock-search';
  var GAS_TICKER_URL = 'https://script.google.com/macros/s/AKfycbzhKxOqOzw6N1xjW0Jhj5tlbiN0PMRdrQQD6nORBTlP0NDAOvtKfidHU2xwMAbV33mOuQ/exec';
  var US_API_BASE = 'https://goodbyestar.cloud';
  var LOCAL_US_SYMBOLS = [
    { symbol: 'AAPL', name: '애플', aliases: '애플 apple apple inc' },
    { symbol: 'MSFT', name: '마이크로소프트', aliases: '마이크로소프트 microsoft microsoft corporation' },
    { symbol: 'NVDA', name: '엔비디아', aliases: '엔비디아 nvidia nvidia corporation' },
    { symbol: 'AMZN', name: '아마존', aliases: '아마존 amazon amazon.com' },
    { symbol: 'GOOGL', name: '구글', aliases: '구글 알파벳 google alphabet alphabet inc' },
    { symbol: 'TSLA', name: '테슬라', aliases: '테슬라 tesla' },
    { symbol: 'META', name: '메타', aliases: '메타 meta 페이스북 facebook' },
    { symbol: 'INTC', name: '인텔', aliases: '인텔 intel intel corporation' },
    { symbol: 'SPCX', name: '스페이스X', aliases: '스페이스X spacex' },
    { symbol: 'SKHY', name: 'SK하이닉스(ADR)', aliases: 'SK하이닉스 하이닉스 sk hynix' },
    { symbol: 'MRVL', name: '마벨 테크놀로지', aliases: '마벨 마벨테크놀로지 marvell marvell technology' },
    { symbol: 'RGTI', name: '리게티 컴퓨팅', aliases: '리게티 rigetti rigetti computing' },
    { symbol: 'RKLB', name: '로켓 랩', aliases: '로켓랩 로켓 랩 rocket lab' },
    { symbol: 'ORCL', name: '오라클', aliases: '오라클 oracle oracle corporation' },
    { symbol: 'MU', name: '마이크론 테크놀로지', aliases: '마이크론 마이크론테크놀로지 micron micron technology' },
    { symbol: 'CBRS', name: '세레브라스 시스템즈', aliases: '세레브라스 cerebras cerebras systems' },
    { symbol: 'PLTR', name: '팔란티어', aliases: '팔란티어 palantir palantir technologies' },
    // 2026-11-19 나스닥 상장(티커 ANT). 뉴스 '기사에 언급된 종목'도 이 목록을 재사용한다.
    { symbol: 'ANT', name: '앤트로픽', aliases: '앤트로픽 엔트로픽 anthropic' },
    { symbol: 'SNDK', name: '샌디스크', aliases: '샌디스크 sandisk' },
    { symbol: 'DELL', name: '델 테크놀로지스', aliases: '델 델테크놀로지스 dell dell technologies' },
    { symbol: 'IONQ', name: '아이온큐', aliases: '아이온큐 ionq' },
    { symbol: 'LLY', name: '일라이 릴리', aliases: '일라이릴리 일라이 릴리 eli lilly lilly' },
    { symbol: 'ASTS', name: 'AST 스페이스모바일', aliases: 'ast asts 스페이스모바일 spacemobile ast spacemobile' },
    { symbol: 'AVGO', name: '브로드컴', aliases: '브로드컴 broadcom broadcom inc' },
    { symbol: 'AMD', name: 'AMD', aliases: 'amd advanced micro devices' },
    { symbol: 'NFLX', name: '넷플릭스', aliases: '넷플릭스 netflix' },
    { symbol: 'SPY', name: 'S&P 500 ETF', aliases: 'spy s&p500 spdr' },
    { symbol: 'QQQ', name: '인베스코 QQQ ETF', aliases: 'qqq 나스닥 invesco' }
  ];
  // data/krx_map.js 갱신 전 신규상장·특수코드도 상단/사이드바 검색에서 바로 진입되게 한다.
  var DOMESTIC_LISTING_FALLBACKS = [
    { code: '486510', name: '글로벌테크놀로지', aliases: '글로벌 테크놀로지 global technology' },
    { code: '0035S0', name: '빅웨이브로보틱스', aliases: '빅웨이브 로보틱스 bigwave robotics big wave robotics' },
    { code: '266690', name: '덕산넵코어스', aliases: '덕산 넵코어스 덕산넵코어스 duksan navcours navcours' },
    { code: '468670', name: '브릴스', aliases: '브릴스 brils' },
    { code: '0013Y0', name: '엠에스바이오', aliases: '엠에스 바이오 msbio ms bio' },
    { code: '0147B0', name: '래블업', aliases: '레블업 lablup' },
    { code: '359410', name: '영광', aliases: '영광공작소' },
    { code: '420610', name: '인텔리빅스', aliases: 'intellivix' },
    { code: '439270', name: '크리에이츠', aliases: 'creates' },
    { code: '0127E0', name: '한화플러스제6호스팩', aliases: '한화플러스제6호기업인수목적 한화플러스6호스팩' },
    { code: '0053F0', name: '티앤이코리아', aliases: 'TNE코리아 tnekorea' },
    { code: '0205H0', name: '에스케이증권제14호기업인수목적', aliases: 'SK증권제14호스팩 SK증권스팩14호 에스케이증권제14호스팩' },
    { code: '0015M0', name: '디티에스', aliases: 'dts' },
    { code: '0158S0', name: '엘리스', aliases: '엘리스그룹 elice' },
    { code: '0162D0', name: '동원파츠', aliases: '' }
  ];
  var RATE_FETCH_TIMEOUT_MS = 8000;

  function localizedUsName(symbol, fallback) {
    var code = String(symbol || '').replace(/^US:/i, '').toUpperCase();
    var local = LOCAL_US_SYMBOLS.find(function (row) { return row.symbol === code; });
    var safeFallback = String(fallback || '').trim();
    return local ? local.name : (/[가-힣]/.test(safeFallback) ? safeFallback : '미국 종목');
  }

  var STORAGE_LAST = 'stock:lastSelected';
  var STORAGE_FAVORITES = 'stock:favorites';
  var STORAGE_RECENT = 'stock:recent';
  var MAX_RECENT = 10;
  // 즐겨찾기를 한 번도 안 건드린 방문자에게 빈 목록 대신 보여줄 기본값(2026-07-16 피드백:
  // "아무것도 추가 안해도 일단 즐겨찾기가 있으면 좋겠다"). js/stock-news.js의
  // WATCHLIST_NAMES("7월 관심종목" 공지 기준)와 동일한 목록을 재사용해 사이트 전체에서
  // "관심종목"의 기준이 일치하게 한다. 사용자가 ★를 한 번이라도 누르면 그 순간부터는
  // localStorage에 실제 값이 저장되어 이 기본값 대신 그 값을 쓴다(toggleFavorite 참고).
  var DEFAULT_FAVORITE_NAMES = [
    '비에이치아이', '에코프로비엠', 'NAVER', '현대차', '한화오션',
    'LG전자', 'HD현대일렉트릭', '삼성전자', 'KB금융', '키움증권', '에이비엘바이오'
  ];
  var MAX_SUGGEST = 8;
  var WIRE_RETRY_MS = 300;
  var WIRE_RETRY_MAX = 20; // 최대 6초까지 재시도(스크립트 로드 순서가 뒤바뀐 경우 대비)

  var STOCK_ICON_BASE = ((typeof NineAsset !== 'undefined' && NineAsset.base) || 'https://goodbyestarwars.github.io/tistory-ticker/') + 'img/stock-icons/';

  var krxMapPromise = null;
  var activeIndex = -1;
  var currentMatchRows = [];
  var currentMatchQuery = '';
  var wired = false;
  var watchlistBooted = false;

  // 종목코드.svg -> 실패 시 .png -> 그마저 없으면 숨김(3단 폴백, img/stock-icons/README.md
  // 규칙, 다른 위젯들과 동일 패턴). 2026-07-28 사용자 요청 - 자동완성 목록에 종목 아이콘 추가.
  global.__stockIconFallback = global.__stockIconFallback || function (img) {
    if (img.getAttribute('data-fb') === '1') { img.style.display = 'none'; return; }
    img.setAttribute('data-fb', '1');
    img.src = img.src.replace(/\.svg(\?.*)?$/, '.png');
  };
  function stockIconHtml(code) {
    if (!code) return '';
    var rawCode = String(code).replace(/^US:/i, '').toUpperCase();
    // 국내 대표 종목은 거래소 접두어나 검색 결과 코드가 달라도 전용 로고 자산 사용.
    var iconCode = /^(005930|A005930)$/.test(rawCode) ? '005930'
      : (/^(000660|A000660)$/.test(rawCode) ? '000660' : rawCode);
    return '<img class="nav-search-suggest-icon" src="' + STOCK_ICON_BASE + encodeURIComponent(iconCode) + '.svg" alt="" loading="lazy" onerror="window.__stockIconFallback(this)">';
  }

  // ---- KRX_MAP 지연 로드 ----

  function ensureKrxMap() {
    if (global.KRX_MAP) { applyDomesticListingFallbacks(); return Promise.resolve(); }
    if (krxMapPromise) return krxMapPromise;
    krxMapPromise = new Promise(function (resolve, reject) {
      var s = document.createElement('script');
      s.src = KRX_MAP_JS;
      s.onload = function () { applyDomesticListingFallbacks(); resolve(); };
      s.onerror = function () { krxMapPromise = null; reject(new Error('krx_map.js 로드 실패')); };
      document.head.appendChild(s);
    });
    return krxMapPromise;
  }

  function applyDomesticListingFallbacks() {
    global.KRX_MAP = global.KRX_MAP || {};
    DOMESTIC_LISTING_FALLBACKS.forEach(function (row) {
      if (!global.KRX_MAP[row.name]) global.KRX_MAP[row.name] = row.code;
    });
    return global.KRX_MAP;
  }

  // 신규상장 종목의 정식명·코드·별칭을 동일한 종목으로 연결한다.
  function domesticListingFallback(query) {
    var q = String(query || '').trim().toLowerCase();
    if (!q) return null;
    return DOMESTIC_LISTING_FALLBACKS.find(function (row) {
      return row.code.toLowerCase() === q || row.name.toLowerCase() === q
        || String(row.aliases || '').toLowerCase().split(/\s+/).indexOf(q) !== -1;
    }) || null;
  }

  // ---- localStorage ----

  function readJson(key, fallback) {
    try {
      var raw = localStorage.getItem(key);
      var v = raw ? JSON.parse(raw) : fallback;
      return v == null ? fallback : v;
    } catch (err) {
      return fallback;
    }
  }
  function writeJson(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); } catch (err) { /* 프라이빗 모드 등 무시 */ }
  }
  function setLast(code) {
    try { localStorage.setItem(STORAGE_LAST, code); } catch (err) { /* 무시 */ }
  }

  function getFavorites() {
    if (global.Watchlist && typeof global.Watchlist.getList === 'function') {
      return global.Watchlist.getList();
    }
    return [];
    /* Legacy browser favorites are intentionally no longer used. */
    //
    var raw = null;
    try { raw = localStorage.getItem(STORAGE_FAVORITES); } catch (err) { /* 무시 */ }
    if (raw == null) return getDefaultFavorites(); // 한 번도 저장 안 됨(첫 방문) - 기본 관심종목
    try {
      var list = JSON.parse(raw);
      return Array.isArray(list) ? list : [];
    } catch (err) {
      return getDefaultFavorites();
    }
    //
  }
  function getDefaultFavorites() {
    var map = global.KRX_MAP || {};
    return DEFAULT_FAVORITE_NAMES
      .filter(function (name) { return map.hasOwnProperty(name); })
      .map(function (name) { return { code: map[name], name: name }; });
  }
  // 2026-07-28: 이 검색창의 즐겨찾기(stock:favorites)는 원래 "MY" 페이지(js/watchlist.js,
  // wl_codes_v1)와 별개 저장소였음 - 여기서 별표를 눌러도 MY에 안 나타난다는 리포트로 동기화한다.
  // 전역 드로어가 로드되기 전에도 검색 별표가 즉시 동작하도록 window.Watchlist가 있으면 공개
  // API를 쓰고, 아직 없으면 같은 저장 형식으로 wl_codes_v1을 직접 읽고 쓴다.
  var WATCHLIST_STORAGE_KEY = 'wl_codes_v1';
  var WATCHLIST_MAX_ITEMS = 50;
  function loadWatchlistRaw() {
    try {
      var raw = localStorage.getItem(WATCHLIST_STORAGE_KEY);
      var list = raw ? JSON.parse(raw) : [];
      return Array.isArray(list) ? list : [];
    } catch (err) { return []; }
  }
  function isInWatchlist(code) {
    if (global.Watchlist && typeof global.Watchlist.has === 'function') return global.Watchlist.has(code);
    return false;
  }
  function addToWatchlist(code, name) {
    if (global.Watchlist && typeof global.Watchlist.add === 'function') return global.Watchlist.add(code, name);
    return { ok: false, reason: 'login' };
  }
  function removeFromWatchlist(code) {
    if (global.Watchlist && typeof global.Watchlist.remove === 'function') return global.Watchlist.remove(code);
    return { ok: false, reason: 'login' };
  }

  function isFavorite(code) {
    return isInWatchlist(code) || getFavorites().some(function (it) { return it.code === code; });
  }
  function toggleFavorite(code, name) {
    var wasFavorite = isFavorite(code);
    if (wasFavorite) {
      removeFromWatchlist(code);
      return false;
    }
    var result = addToWatchlist(code, name);
    return !!(result && result.ok);
  }

  function getRecent() { return readJson(STORAGE_RECENT, []); }
  function addRecent(code, name) {
    var list = getRecent().filter(function (it) { return it.code !== code; });
    list.unshift({ code: code, name: name });
    if (list.length > MAX_RECENT) list.length = MAX_RECENT;
    writeJson(STORAGE_RECENT, list);
  }

  var INDEX_SEARCH_ROWS = [
    { code: 'INDEX:KOSPI', name: '코스피', aliases: 'kospi 코스피 종합주가지수' },
    { code: 'INDEX:KOSDAQ', name: '코스닥', aliases: 'kosdaq 코스닥' },
    { code: 'INDEX:NASDAQ_INDEX', name: '나스닥', aliases: 'nasdaq 나스닥 나스닥종합' },
    { code: 'INDEX:SP500_INDEX', name: 'S&P&500', aliases: 's&p s&p500 sp500 s&p 500 에스앤피' },
    { code: 'INDEX:DOW_INDEX', name: '다우존스', aliases: 'dow 다우 다우존스' },
    { code: 'INDEX:SOX', name: '필라델피아 반도체지수', aliases: 'sox phlx 필라델피아 필라델피아반도체 반도체지수' }
  ];
  // 2026-11-20: 가상자산도 상단 검색에서 찾는다. 종목 화면(stock-search.js)의 CRYPTO:BTC/ETH/USDT 업비트 차트로
  // 이동만 하며 시세 조회·관심종목 저장은 하지 않는다(지수와 같은 고정 목록 방식).
  var CRYPTO_SEARCH_ROWS = [
    { code: 'CRYPTO:BTC', name: '비트코인', aliases: 'btc bitcoin krw-btc 비트코인 비트', market: 'crypto' },
    { code: 'CRYPTO:ETH', name: '이더리움', aliases: 'eth ethereum krw-eth 이더리움 이더', market: 'crypto' },
    { code: 'CRYPTO:USDT', name: '테더', aliases: 'usdt tether krw-usdt 테더', market: 'crypto' }
  ];
  function isCryptoCode(code) { return /^CRYPTO:/i.test(String(code || '')); }
  function indexSearchRows(query) {
    var q = String(query || '').trim().toLowerCase();
    if (!q) return [];
    return CRYPTO_SEARCH_ROWS.concat(INDEX_SEARCH_ROWS).filter(function (row) { return (row.code + ' ' + row.name + ' ' + row.aliases).toLowerCase().indexOf(q) >= 0; });
  }
  function searchRowMarket(row) { return row.market || 'index'; }
  // ---- 종목명/코드 검색 (KRX_MAP, 기존 위젯들과 동일 패턴) ----

  function resolveStock(query) {
    if (!query) return null;
    var index = indexSearchRows(query).filter(function (row) { return row.code.toLowerCase() === String(query).toLowerCase() || row.name.toLowerCase() === String(query).toLowerCase() || row.aliases.split(' ').indexOf(String(query).toLowerCase()) >= 0; })[0];
    if (index) return { code: index.code, name: index.name };
    var listing = domesticListingFallback(query);
    if (listing) return { code: listing.code, name: listing.name };
    var map = applyDomesticListingFallbacks();
    if (/^[0-9A-Z]{6}$/i.test(query)) {
      for (var nm in map) {
        if (map.hasOwnProperty(nm) && map[nm].toUpperCase() === query.toUpperCase()) return { code: map[nm], name: nm };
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
    var q = query.toLowerCase();
    var matches = [];
    for (var name in map) {
      if (map.hasOwnProperty(name) && name.toLowerCase().indexOf(q) > -1) matches.push(name);
    }
    if (matches.length === 1) return { code: map[matches[0]], name: matches[0] };
    return null;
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

  function suggestNames(query) {
    var map = applyDomesticListingFallbacks();
    var listing = domesticListingFallback(query);
    var q = (listing ? listing.name : query).toLowerCase();
    // ETF 병합 이후 "삼성전자"를 검색하면 진짜 삼성전자보다 이름에 검색어가 포함된 ETF
    // (예: "KODEX 삼성전자SK하이닉스채권혼합50")가 먼저 뜨는 문제가 있었음 - 시작/포함
    // 일치 2단계는 유지하고, 각 단계 안에서 일반 종목을 ETF보다 먼저 보여주도록 4단계로
    // 세분화.
    var startsStock = [], startsEtf = [], containsStock = [], containsEtf = [];
    for (var name in map) {
      if (!map.hasOwnProperty(name)) continue;
      var lower = name.toLowerCase();
      var etf = isEtfName(name);
      if (lower.indexOf(q) === 0) {
        if (etf) { if (startsEtf.length < MAX_SUGGEST) startsEtf.push(name); }
        else if (startsStock.length < MAX_SUGGEST) startsStock.push(name);
      } else if (lower.indexOf(q) > -1) {
        if (etf) { if (containsEtf.length < MAX_SUGGEST) containsEtf.push(name); }
        else if (containsStock.length < MAX_SUGGEST) containsStock.push(name);
      }
    }
    return startsStock.concat(startsEtf, containsStock, containsEtf).slice(0, MAX_SUGGEST);
  }

  // ---- 렌더링 ----

  function hideSuggest(box) {
    box.innerHTML = '';
    box.classList.remove('active');
    activeIndex = -1;
  }

  function buildRow(code, name, i, market) {
    var isUs = market === 'us' || String(code || '').indexOf('US:') === 0;
    var isCrypto = market === 'crypto' || isCryptoCode(code);
    var fav = !isUs && !isCrypto && isFavorite(code);
    return '<div class="nav-search-suggest-item' + (i === activeIndex ? ' active' : '') + '" data-code="' + escapeAttr(code) + '" data-name="' + escapeAttr(name) + '">'
      + stockIconHtml(code)
      + '<span class="nav-search-suggest-name">' + escapeHtml(name) + '</span>'
      + (isUs || isCrypto ? '<span class="nav-search-suggest-code">' + escapeHtml(String(code).replace(/^(US|CRYPTO):/i, '')) + '</span>' : '')
      + '<span class="nav-search-rate-badge" data-rate-code="' + escapeAttr(code) + '"></span>'
      + '<span class="nav-search-current-price" data-price-code="' + escapeAttr(code) + '"></span>'
      + (!isUs && !isCrypto ? '<button type="button" class="nav-search-fav-btn' + (fav ? ' active' : '') + '" data-code="' + escapeAttr(code) + '" data-name="' + escapeAttr(name) + '" aria-label="즐겨찾기 토글">' + (fav ? '★' : '☆') + '</button>' : '')
      + '</div>';
  }

  // ---- 등락률·현재가 뱃지 (즐겨찾기/최근검색 행에만 표시, 입력 중 검색결과는 API 호출 절약 위해 생략) ----

  function fetchRates(codes) {
    if (!codes.length) return Promise.resolve({});
    var domesticCodes = codes.filter(function (code) { return String(code).indexOf('US:') !== 0 && !isCryptoCode(code); });
    if (!domesticCodes.length) return Promise.resolve({});
    return global.NineAPI.domesticQuotes(domesticCodes, {timeoutMs:RATE_FETCH_TIMEOUT_MS})
      .then(function (data) {
        var byCode = {};
        (data || []).forEach(function (q) { byCode[q.code] = q; });
        return byCode;
      });
  }

  function arrowSymbol(change) {
    if (change > 0) return '+';
    if (change < 0) return '-';
    return '';
  }

  function updateRateBadges(box, quoteByCode) {
    box.querySelectorAll('.nav-search-rate-badge').forEach(function (badge) {
      var code = badge.getAttribute('data-rate-code');
      var quote = quoteByCode[code];
      if (!quote) return; // 조회 실패 - 뱃지 미표시(빈 상태 유지)
      badge.textContent = arrowSymbol(quote.change) + Math.abs(quote.changeRate).toFixed(2) + '%';
      var price = box.querySelector('[data-price-code="' + code + '"]');
      if (price) price.textContent = Number(quote.price).toLocaleString('ko-KR') + '원';
      badge.classList.remove('rate-up', 'rate-down');
      if (quote.change > 0) badge.classList.add('rate-up');
      else if (quote.change < 0) badge.classList.add('rate-down');
    });
  }

  // 입력창이 비어있을 때: 즐겨찾기 + 최근검색(즐겨찾기와 중복은 최근검색에서 제외)
  function renderIdle(box) {
    var favorites = getFavorites();
    var favCodes = favorites.map(function (it) { return it.code; });
    var recent = getRecent().filter(function (it) { return favCodes.indexOf(it.code) === -1; });

    if (!favorites.length && !recent.length) { hideSuggest(box); return; }

    var i = 0;
    var html = '';
    if (favorites.length) {
      html += '<div class="nav-search-suggest-title">★ 즐겨찾기</div>';
      html += favorites.map(function (it) { return buildRow(it.code, it.name, i++); }).join('');
    }
    if (recent.length) {
      html += '<div class="nav-search-suggest-title">최근 검색</div>';
      html += recent.map(function (it) { return buildRow(it.code, it.name, i++); }).join('');
    }
    box.innerHTML = html;
    box.classList.add('active');
    wireRowClicks(box);

    var codes = favorites.concat(recent).map(function (it) { return it.code; });
    fetchRates(codes)
      .then(function (quoteByCode) { updateRateBadges(box, quoteByCode); })
      .catch(function () {
        // 시세 조회 실패 - 뱃지 없이 이름/별표만 표시된 상태 유지
      });
  }

  function renderMatches(box, query) {
    currentMatchQuery = query;
    var indexRows = indexSearchRows(query).map(function (row) { return { code: row.code, name: row.name, market: searchRowMarket(row) }; });
    var domesticRows = suggestNames(query).map(function (name) {
      return { code: (global.KRX_MAP || {})[name], name: name, market: 'kr' };
    });
    fetchUsSearch(query).then(function (usRows) {
      if (currentMatchQuery !== query) return;
      currentMatchRows = indexRows.concat(usRows, domesticRows).slice(0, MAX_SUGGEST);
      if (!currentMatchRows.length) { hideSuggest(box); return; }
      box.innerHTML = currentMatchRows.map(function (row, i) {
        return buildRow(row.code, row.name, i, row.market);
      }).join('');
      box.classList.add('active');
      wireRowClicks(box);
    }).catch(function () {
      if (currentMatchQuery !== query) return;
      currentMatchRows = indexRows.concat(domesticRows).slice(0, MAX_SUGGEST);
      if (!currentMatchRows.length) { hideSuggest(box); return; }
      box.innerHTML = currentMatchRows.map(function (row, i) {
        return buildRow(row.code, row.name, i, row.market);
      }).join('');
      box.classList.add('active');
      wireRowClicks(box);
    });
  }

  function fetchUsSearch(query) {
    var localRows = LOCAL_US_SYMBOLS.filter(function (row) {
      return (row.symbol + ' ' + row.name + ' ' + row.aliases).toLowerCase().indexOf(String(query || '').toLowerCase()) !== -1;
    }).slice(0, MAX_SUGGEST).map(function (row) {
      return { code: 'US:' + row.symbol, name: row.name, market: 'us' };
    });
    if (localRows.length) return Promise.resolve(localRows);
    var request = typeof global.fetch === 'function'
      ? global.fetch(US_API_BASE + '/us-search?q=' + encodeURIComponent(query) + '&limit=' + MAX_SUGGEST)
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
        var seen = {};
        return localRows.concat(rows).filter(function (row) {
          var key = String(row.code || '').toUpperCase();
          if (seen[key]) return false;
          seen[key] = true;
          return true;
        }).slice(0, MAX_SUGGEST);
      })
      .catch(function () {
        var rows = localRows;
        if (!rows.length && /^[a-z][a-z0-9.\-^=]{0,11}$/i.test(query)) {
          rows.push({ code: 'US:' + String(query).toUpperCase(), name: String(query).toUpperCase(), market: 'us' });
        }
        return rows;
      });
  }

  function wireRowClicks(box) {
    box.querySelectorAll('.nav-search-suggest-item').forEach(function (el) {
      el.addEventListener('click', function () {
        goToStock(el.getAttribute('data-code'), el.getAttribute('data-name'));
      });
    });
    box.querySelectorAll('.nav-search-fav-btn').forEach(function (btn) {
      btn.addEventListener('click', function (e) {
        e.stopPropagation();
        var added = toggleFavorite(btn.getAttribute('data-code'), btn.getAttribute('data-name'));
        if (!added && global.Watchlist && typeof global.Watchlist.isReady === 'function' && !global.Watchlist.isReady()) {
          alert('Google 로그인 후 관심종목을 저장할 수 있습니다.');
        }
        btn.textContent = added ? '★' : '☆';
        btn.classList.toggle('active', added);
        // 즐겨찾기 목록 자체가 바뀌었으니(순서/섹션 이동) 비어있는 상태의 드롭다운은 다시 그린다
        var input = document.getElementById('navSearchInput');
        if (input && !input.value.trim()) renderIdle(box);
      });
    });
  }

  function currentRowList(query) {
    if (query) {
      if (currentMatchQuery === query && currentMatchRows.length) return currentMatchRows;
      return indexSearchRows(query).map(function (row) { return { code: row.code, name: row.name, market: searchRowMarket(row) }; }).concat(suggestNames(query).map(function (name) { return { code: (global.KRX_MAP || {})[name], name: name, market: 'kr' }; }));
    }
    var favorites = getFavorites();
    var favCodes = favorites.map(function (it) { return it.code; });
    var recent = getRecent().filter(function (it) { return favCodes.indexOf(it.code) === -1; });
    return favorites.concat(recent);
  }

  function moveActive(box, delta, query) {
    var rows = currentRowList(query);
    if (!rows.length) return;
    activeIndex = (activeIndex + delta + rows.length) % rows.length;
    // 2026-08-21 코드 감사: 화살표 키로 활성 인덱스만 바꾸면 되는데, query가 있을 때
    // 매번 renderMatches를 다시 불러 fetchUsSearch가 로컬 별칭에 안 걸리는 검색어에
    // 대해 매번 원격 API를 재호출했다 - 이미 그려진 목록의 활성 표시만 갱신한다.
    // renderIdle(즐겨찾기/최근검색)은 네트워크 요청이 없어 그대로 다시 그려도 무방.
    if (query) highlightActiveRow(box); else renderIdle(box);
  }

  function highlightActiveRow(box) {
    box.querySelectorAll('.nav-search-suggest-item').forEach(function (el, i) {
      el.classList.toggle('active', i === activeIndex);
    });
  }

  // ---- 종목 선택 -> 종목분석 페이지로 이동 ----

  function goToStock(code, name) {
    if (!code) return;
    setLast(code);
    addRecent(code, name || code);
    var market = String(code).indexOf('US:') === 0 ? '&market=us' : '';
    global.location.href = TARGET_PAGE + '?code=' + encodeURIComponent(code) + '&name=' + encodeURIComponent(name || code) + market;
  }

  // 2026-10-04 사용자 요청("검색창 최근 조회한 5개 밑에 띄워줘"): 검색 패널 입력창 바로 아래에 최근 조회 5개를 칩으로.
  // 예전엔 검색창에서 고른 종목만 최근 목록에 쌓였다 - 캘린더·테마·종목판 링크로 종목 화면에 들어온 것도
  // "조회"이므로 종목 화면(/page/stock-search, /page/foreign-flow)에 code가 있으면 그때 기록한다.
  var RECENT_VIEW_LIMIT = 5;
  function recordPageView() {
    var path = String(global.location.pathname || '').replace(/\/$/, '');
    if (path !== TARGET_PAGE && path !== '/page/foreign-flow') return;
    var params;
    try { params = new URLSearchParams(global.location.search); } catch (e) { return; }
    var code = String(params.get('code') || '').trim();
    if (!code) return;
    if (params.get('market') === 'us' && code.indexOf('US:') !== 0) code = 'US:' + code.toUpperCase();
    if (!/^(?:[0-9A-Z]{6}|US:[A-Z][A-Z0-9.\-]{0,9})$/i.test(code)) return;
    var name = String(params.get('name') || '').trim() || code.replace(/^US:/, '');
    addRecent(code, name);
  }
  function renderRecentViewed() {
    var wrap = document.querySelector('.nav-search-wrap');
    var inputWrap = wrap && wrap.querySelector('.nav-search-input-wrap');
    if (!inputWrap) return;
    var row = wrap.querySelector('.nav-search-recent');
    if (!row) {
      row = document.createElement('div');
      row.className = 'nav-search-recent';
      row.setAttribute('aria-label', '최근 조회 종목');
      inputWrap.insertAdjacentElement('afterend', row);
    }
    var items = getRecent().slice(0, RECENT_VIEW_LIMIT);
    row.hidden = !items.length;
    row.innerHTML = items.length ? '<span class="nav-search-recent-title">최근 조회</span>' + items.map(function (it) {
      var us = String(it.code).indexOf('US:') === 0;
      var href = TARGET_PAGE + '?code=' + encodeURIComponent(it.code) + '&name=' + encodeURIComponent(it.name || it.code) + (us ? '&market=us' : '');
      return '<a href="' + escapeAttr(href) + '" data-recent-code="' + escapeAttr(it.code) + '">' + stockIconHtml(it.code) + escapeHtml(it.name || it.code) + '</a>';
    }).join('') : '';
  }

  // ---- 사이드바 검색창에 이벤트 바인딩 ----

  function submitSearch(input, q) {
    var rows = currentRowList(q);
    var row = activeIndex > -1 && rows[activeIndex] ? rows[activeIndex] : (q ? resolveStock(q) : null);
    if (!row && /^[A-Za-z][A-Za-z0-9.\-^=]{0,11}$/.test(q)) row = { code: 'US:' + q.toUpperCase(), name: q.toUpperCase(), market: 'us' };
    if (row) goToStock(row.code, row.name);
  }

  function wireSidebarSearch() {
    var input = document.getElementById('navSearchInput');
    var box = document.getElementById('navSearchSuggest');
    var icon = document.querySelector('.nav-search-icon');
    if (!input || !box) return; // 아직 skin-menu.js가 안 그렸으면 init()의 재시도가 다시 호출함
    if (wired) return;
    wired = true;

    renderRecentViewed();
    input.addEventListener('focus', function () {
      renderRecentViewed();
      if (input.value.trim()) ensureKrxMap().then(function () { renderMatches(box, input.value.trim()); });
      else renderIdle(box);
    });
    input.addEventListener('input', function () {
      var q = input.value.trim();
      activeIndex = -1;
      if (!q) { renderIdle(box); return; }
      ensureKrxMap().then(function () { renderMatches(box, q); });
    });
    input.addEventListener('keydown', function (e) {
      var q = input.value.trim();
      if (e.key === 'ArrowDown') { e.preventDefault(); moveActive(box, 1, q); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); moveActive(box, -1, q); }
      else if (e.key === 'Enter') {
        e.preventDefault();
        submitSearch(input, q);
      } else if (e.key === 'Escape') {
        hideSuggest(box);
        input.blur();
      }
    });
    if (icon) icon.addEventListener('click', function () {
      var q = input.value.trim();
      if (q) submitSearch(input, q);
      else input.focus();
    });
    document.addEventListener('click', function (e) {
      var wrap = document.querySelector('.nav-search-wrap');
      if (wrap && !wrap.contains(e.target)) hideSuggest(box);
    });
  }

  // ---- 모든 페이지 공통 관심종목 우측 드로어 ----

  function ensureStylesheet(href) {
    if (document.querySelector('link[href*="/css/watchlist.css"]')) return;
    var link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = href;
    document.head.appendChild(link);
  }

  function isWatchlistDrawerOpen() {
    try { return localStorage.getItem(WATCHLIST_OPEN_KEY) === '1'; } catch (err) { return false; }
  }

  function setWatchlistDrawerOpen(drawer, open) {
    if (open && global.StockWorkspace && global.StockWorkspace.closeInfo) global.StockWorkspace.closeInfo();
    drawer.classList.toggle('is-open', open);
    // html.wl-open: skin.html 머리말 스크립트가 첫 페인트 전에 붙이는 같은 표시. style.css 의 본문 여백 규칙이 이 클래스도 받는다.
    document.documentElement.classList.toggle('wl-open', open);
    var toggle = drawer.querySelector('.global-watchlist-toggle');
    var icon = drawer.querySelector('.global-watchlist-toggle-icon');
    toggle.setAttribute('aria-expanded', String(open));
    toggle.setAttribute('aria-label', open ? '관심종목 닫기' : '관심종목 열기');
    if (icon) icon.textContent = open ? '<<' : '>>';
    try { localStorage.setItem(WATCHLIST_OPEN_KEY, open ? '1' : '0'); } catch (err) {}
  }

  // 관심종목에서 종목을 누르면 드로어를 접는다(다음 화면이 열린 채로 시작하지 않도록 저장값도 함께 바꾼다).
  function closeGlobalWatchlist() {
    var drawer = document.querySelector('.global-watchlist-drawer');
    if (drawer) setWatchlistDrawerOpen(drawer, false);
  }

  function loadWatchlistScript() {
    if (global.Watchlist) { global.Watchlist.init(); return; }
    if (document.querySelector('script[src*="/js/watchlist.js"]')) return;
    var script = document.createElement('script');
    script.src = WATCHLIST_JS;
    document.body.appendChild(script);
  }

  function loadWatchlistOnDemand() {
    // 관심종목 드로어는 모든 페이지에 노출되지만, 닫힌 상태에서는 시세·로그인 상태를
    // 조회할 이유가 없다. 특히 미국 종목은 종목별 VM REST 호출이라 홈 진입마다
    // 수십 건을 동시에 보내면 상세 화면과 같은 rate limit을 소모한다.
    // 검색 사전은 목록 표시의 선행 조건이 아니다. 두 정적 자산을 동시에 받는다.
    ensureKrxMap().catch(function () { /* 검색 시 기존 로더로 재시도 */ });
    loadWatchlistScript();
  }

  function bootGlobalWatchlist() {
    if (watchlistBooted || document.querySelector('.global-watchlist-drawer')) return;
    watchlistBooted = true;
    // 드로어 자체의 위치·토글 스타일은 즉시 필요하지만, 시세 모듈은 열 때까지 미룬다.
    ensureStylesheet(WATCHLIST_CSS);

    // /page/watchlist is the dedicated MY screen. Keep its existing in-page
    // mount instead of moving it into the global drawer; other pages retain
    // the global drawer behavior unchanged.
    if (/^\/(?:page|pages)\/watchlist\/?$/.test(location.pathname)) {
      document.documentElement.classList.remove('wl-open');   // 이 화면에는 전역 드로어가 없다(여백 예약 해제)
      loadWatchlistOnDemand();
      return;
    }

    var legacyMount = document.getElementById('watchlist');
    var drawer = document.createElement('aside');
    drawer.className = 'global-watchlist-drawer';
    drawer.setAttribute('aria-label', '관심종목');
    drawer.innerHTML = '<button type="button" class="global-watchlist-toggle" aria-controls="watchlist" aria-expanded="false">'
      + '<span class="global-watchlist-toggle-icon" aria-hidden="true">&gt;&gt;</span></button>'
      + '<div class="global-watchlist-panel"></div>';
    var panel = drawer.querySelector('.global-watchlist-panel');
    if (legacyMount) panel.appendChild(legacyMount);
    else {
      legacyMount = document.createElement('div');
      legacyMount.id = 'watchlist';
      panel.appendChild(legacyMount);
    }
    document.body.appendChild(drawer);
    var initiallyOpen = isWatchlistDrawerOpen();
    setWatchlistDrawerOpen(drawer, initiallyOpen);
    drawer.querySelector('.global-watchlist-toggle').addEventListener('click', function () {
      var open = !drawer.classList.contains('is-open');
      setWatchlistDrawerOpen(drawer, open);
      if (open) {
        loadWatchlistOnDemand();
      }
    });
    document.addEventListener('click', function (event) {
      if (!event.target.closest('[data-open-global-watchlist]')) return;
      event.preventDefault();
      setWatchlistDrawerOpen(drawer, true);
      loadWatchlistOnDemand();
    });
    // 관심종목을 여러 개 연속으로 추가할 수 있도록 바깥 영역 클릭으로
    // 자동 닫지 않는다. 닫기는 토글 버튼을 눌렀을 때만 수행한다.

    if (initiallyOpen) {
      loadWatchlistOnDemand();
    } else {
      prefetchWatchlistScript();
    }
  }

  // 2026-11-13: 닫힌 서랍은 시세·인증 조회를 하지 않는 계약 그대로, 화면이 한가할 때 watchlist.js 파일만 브라우저
  // 캐시에 미리 받아 둔다(실행하지 않으므로 서버 요청 없음). 처음 열 때 73KB 다운로드를 기다리지 않게 한다.
  function prefetchWatchlistScript() {
    if (global.Watchlist || document.querySelector('link[data-wl-prefetch]')) return;
    var run = function () {
      var link = document.createElement('link');
      link.rel = 'prefetch';
      link.as = 'script';
      link.href = WATCHLIST_JS;
      link.setAttribute('data-wl-prefetch', '1');
      document.head.appendChild(link);
    };
    if (typeof global.requestIdleCallback === 'function') global.requestIdleCallback(run, { timeout: 4000 });
    else setTimeout(run, 2000);
  }

  // ---- 포맷 유틸 ----

  function escapeHtml(s) { return global.NineUI.escapeHtml(s); }
  function escapeAttr(s) { return escapeHtml(s); }

  // ---- 초기화: skin-menu.js가 먼저 로드됐으면 바로, 아니면 짧게 재시도 ----

  // 2026-11-11: 종목 검색·관심종목 서랍은 서버가 확인한 관리자 세션에서만 시작한다.
  function init() {
    if (global.NineAccess) { (global.NineAccess.whenMember || global.NineAccess.whenAdmin)(initNow, ['stock-search','watchlist']); return; }
    global.addEventListener('nineaccess:ready', function (e) { if (e.detail && e.detail.admin) initNow(); }, { once: true });
  }

  function initNow() {
    try { recordPageView(); } catch (e) { /* 기록 실패는 검색 동작과 무관 */ }
    bootGlobalWatchlist();
    var tries = 0;
    (function attempt() {
      wireSidebarSearch();
      if (wired) return;
      tries++;
      if (tries < WIRE_RETRY_MAX) setTimeout(attempt, WIRE_RETRY_MS);
    })();
  }

  // 종목 작업 화면(js/stock-workspace.js)이 같은 저장소(stock:lastSelected·stock:recent)와 관심종목 목록을 재사용한다.
  var StockSearchPanel = { init: init, wireSidebarSearch: wireSidebarSearch, goToStock: goToStock, bootGlobalWatchlist: bootGlobalWatchlist, closeGlobalWatchlist: closeGlobalWatchlist,
    getRecent: getRecent, getFavorites: getFavorites, ensureKrxMap: ensureKrxMap,
    // 뉴스에서도 이미 있는 미국 종목 사전을 이름 확인용으로만 재사용(시세·인증 호출 없음).
    knownUsStocks: function () { return LOCAL_US_SYMBOLS.map(function (row) {
      return { symbol: row.symbol, name: row.name, aliases: row.aliases };
    }); },
    getLast: function () { try { return localStorage.getItem(STORAGE_LAST) || ''; } catch (err) { return ''; } },
    remember: function (code, name) { if (!code) return; setLast(code); addRecent(code, name || code); } };
  global.StockSearchPanel = StockSearchPanel;

  // defer scripts can run before skin-shell; DOMContentLoaded follows all defer scripts.
  // Dynamically loaded modules can initialize immediately once the common runtime exists.
  if (document.readyState === 'loading' || !global.NineAPI) {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})(window);


