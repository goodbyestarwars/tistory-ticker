/* 홈 증권사형 실시간 종목판. 초기 목록은 REST, 변경된 숫자는 WebSocket으로 갱신한다. */
(function (global) {
  'use strict';

  var API_URL = 'https://goodbyestar.cloud/market-board';
  var WS_URL = 'wss://goodbyestar.cloud/ws/quotes';
  var WS_RECONNECT_MIN_MS = 1500;
  var WS_RECONNECT_MAX_MS = 30000;
  // ETF를 브라우저에서 제외한 뒤에도 비ETF 20개를 채우려면, 거래대금
  // 상위 20개만 받아서는 부족하다(현재 상위권에 ETF가 13개인 경우 7개만 남음).
  var LIMIT = 40;
  // 2026-10-05 사용자 요청("거래대금·거래량 12위까지만 나온다, 더 나오게"): 서버가 ETF·ETN을 뺀 순위를 따로 주므로
  // 제외 모드에서도 30위까지 채워진다(KIS 순위 한 번 응답이 30개라 그 이상은 없다).
  var HOME_ROW_LIMIT = 30;
  var REFRESH_MS = 30 * 1000;
  var REQUEST_TIMEOUT_MS = 12000;
  // 한국시간 기준으로 국내·미국 시장을 자동 전환한다.
  var FORCED_MARKET = null;
  // Quote ticks stay on WebSocket; this only re-syncs the ranking snapshot.
  var RANK_REFRESH_DEBOUNCE_MS = 5000;
  var SESSION_CHECK_MS = 60 * 1000;
  var ETF_FILTER_KEY = 'home_hrt_etf_v1';
  // 홈 뉴스와 실시간 종목판이 같은 시장 종목판을 동시에 요청한다. 최대 40건 응답을
  // 공유하면 서버 캐시 키(limit=20/40) 분리와 콜드 미스 중복을 모두 피할 수 있다.
  var sharedBoardRequests = global.__homeMarketBoardRequests || (global.__homeMarketBoardRequests = {});
  var TABS = [
    ['tradeAmount', '거래대금'],
    ['tradeVolume', '거래량'],
    ['volumeGrowth', '거래증가율'],
    ['turnover', '거래회전율'],
    ['amountTurnover', '거래대금회전율'],
    ['volumePower', '체결강도'],
    ['rising', '상승률'],
    ['falling', '하락률'],
    ['marketCap', '시가총액'],
    ['industry', '업종 TOP'],
    // 아래 둘은 순위표가 아니라 js/home-trade-feeds.js가 그린다.
    ['foreign', '외국계 매매'],
    ['vi', 'VI 발동']
  ];
  // KIS 해외주식 순위분석 API가 제공하는 미국 순위들만 노출한다.
  // 업종은 별도 업종별 시세 API가 필요한 분류 화면이므로 이 종목판에서는 제외한다.
  // 거래량급증·체결강도·신고가·신저가는 현재 운영 API가 빈 배열을 반환하므로,
  // 데이터 수집/폴백이 보강될 때까지 사용자 화면에서는 숨긴다.
  var US_TABS = [
    ['tradeAmount', '거래대금'],
    ['tradeVolume', '거래량'],
    ['rising', '상승률'],
    ['falling', '하락률'],
    ['marketCap', '시가총액'],
    ['industry', '업종 TOP']
  ];
  // 2026-10-05 사용자 요청("실시간 종목판에 한국처럼 업종 TOP 없나?"): 미국 업종 TOP.
  // 운영 응답의 미국 업종 필드는 Finnhub 보강이 비면 전부 '미분류'로 내려온다(2026-10-05 실측 20종목 모두).
  // 그래서 거래대금 상위에 자주 오르는 종목만 자체 분류로 묶는다. 여기 없는 종목은 Finnhub 업종이 있으면
  // 그것을 우리말로 옮기고, 그것도 없으면 집계에서 뺀다(지어낸 업종을 붙이지 않는다). 새 종목은 여기에 추가한다.
  var US_SECTOR_GROUPS = {
    '반도체': 'NVDA AMD INTC AVGO TSM QCOM ARM MRVL TXN ADI ON MCHP NXPI AMAT LRCX KLAC ASML CBRS',
    '메모리·스토리지': 'MU SNDK STX WDC SKHY',
    '인터넷·플랫폼': 'GOOGL GOOG META AMZN NFLX UBER SHOP BABA PDD',
    '소프트웨어': 'MSFT ORCL CRM PLTR ADBE NOW CRWD SNOW PANW APP INTU IBM',
    '하드웨어·네트워크': 'AAPL DELL SMCI CSCO LITE ANET HPE COHR CIEN',
    '자동차': 'TSLA RIVN LCID F GM',
    '우주항공·방산': 'SPCX RKLB ASTS BA LMT RTX GE LUNR',
    '양자컴퓨팅': 'IONQ RGTI QBTS QUBT',
    '헬스케어': 'LLY UNH NVO JNJ MRNA PFE ABBV MRK HIMS AZN',
    '금융': 'JPM BAC WFC GS MS C V MA HOOD SOFI',
    '크립토': 'COIN MSTR MARA RIOT CRCL',
    '소비재·유통': 'NKE WMT COST MCD KO PEP SBUX TGT HD LULU CCL',
    '에너지·전력': 'XOM CVX OXY VST CEG OKLO SMR NEE GEV',
    '산업재': 'CAT DE HWM NSC UNP',
    '통신': 'T VZ TMUS'
  };
  var US_SECTOR_BY_SYMBOL = {};
  Object.keys(US_SECTOR_GROUPS).forEach(function (sector) {
    US_SECTOR_GROUPS[sector].split(' ').forEach(function (symbol) { US_SECTOR_BY_SYMBOL[symbol] = sector; });
  });
  // Finnhub finnhubIndustry 영문값 -> 위 분류. 목록에 없는 영문값은 그대로 보인다.
  var US_FINNHUB_SECTOR = {
    'Semiconductors': '반도체', 'Technology': '소프트웨어', 'Media': '인터넷·플랫폼', 'Retail': '소비재·유통',
    'Automobiles': '자동차', 'Pharmaceuticals': '헬스케어', 'Biotechnology': '헬스케어', 'Health Care': '헬스케어',
    'Banking': '금융', 'Financial Services': '금융', 'Insurance': '금융', 'Energy': '에너지·전력', 'Utilities': '에너지·전력',
    'Aerospace & Defense': '우주항공·방산', 'Telecommunication': '통신', 'Communications': '통신',
    'Machinery': '산업재', 'Road & Rail': '산업재', 'Industrial Conglomerates': '산업재'
  };
  // 2026-12-26 사용자 지시: MY 관심종목 표(js/my-dashboard.js SORT_COLUMNS)와 같은 열·순서. 국내·미국이 같은 열을 쓴다.
  // 52주 값이 없는 미국 순위 행은 fillVisibleWeek52가 채우고, 못 채우면 '-'다.
  var TABLE_COLUMNS = [
    ['stock', '종목'],
    ['price', '현재가'],
    ['amount', '거래대금'],
    ['cap', '시가총액'],
    ['volume', '거래량'],
    ['rising', '상승률'],
    ['falling', '하락률'],
    ['amountTurnover', '거래대금회전율'],
    ['week52High', '52주 최고가'],
    ['week52Low', '52주 최저가'],
    ['industry', '업종']
  ];
  var INDUSTRY_COLUMNS = [
    ['industry', '업종'],
    ['avgChangeRate', '평균등락률'],
    ['tradeAmount', '거래대금'],
    ['stockCount', '종목 수'],
    ['riseRatio', '상승비율'],
    ['leader', '대표 종목']
  ];
  var state = {
    mount: null,
    market: '',
    active: 'tradeAmount',
    data: null,
    socket: null,
    timer: null,
    loading: false,
    rankRefreshTimer: null,
    reconnectTimer: null,
    reconnectDelay: WS_RECONNECT_MIN_MS,
    realtimeGeneration: 0,
    realtimeCodes: [],
    includeEtf: false,
    sort: null,   // 머리글 정렬 {field, dir}. 순위 탭·시장을 바꾸면 푼다
    // 모바일 탭 모드(body.m-tabs) 전용: 처음 10행, 더보기로 10행씩. 접힌 행은 DOM에 두지 않는다.
    shown: 10,
    dirty: false,
    rendered: false,
    // 종목별 마지막 실시간 체결값(code -> {price, rate, day}). 순위 재조회가 덮어쓰지 않게 다시 입힌다.
    liveQuotes: {}
  };
  var COMPACT_STEP = 10;
  var COMPACT_MAX = 50;
  var NAVER_ICON_BASE = 'https://ssl.pstatic.net/imgstock/fn/real/logo/stock/Stock';
  var STOCK_ICON_BASE = ((typeof NineAsset !== 'undefined' && NineAsset.base) || 'https://goodbyestarwars.github.io/tistory-ticker/') + 'img/stock-icons/';
  var ICONIFY_BASE = 'https://api.iconify.design/';
  var FAVICON_BASE = 'https://icons.duckduckgo.com/ip3/';
  var US_DISPLAY_NAMES = {
    AAPL: '애플', MSFT: '마이크로소프트', NVDA: '엔비디아', AMZN: '아마존', GOOGL: '알파벳 A', GOOG: '알파벳 C',
    TSLA: '테슬라', META: '메타', AMD: 'AMD', NFLX: '넷플릭스', QQQ: '인베스코 QQQ ETF', LLY: '일라이 릴리',
    SKHY: 'SK하이닉스(ADR)', SPCX: '스페이스X', MRVL: '마벨 테크놀로지', RGTI: '리게티 컴퓨팅', RKLB: '로켓 랩',
    AVGO: '브로드컴', ORCL: '오라클', MU: '마이크론 테크놀로지', INTC: '인텔', CBRS: '세레브라스 시스템즈',
    PLTR: '팔란티어', SNDK: '샌디스크', DELL: '델 테크놀로지스', IONQ: '아이온큐', ASTS: 'AST 스페이스모바일',
    MSTR: '스트래티지', CRWD: '크라우드스트라이크', STX: '씨게이트 테크놀로지', CRM: '세일스포스',
    // 2026-09-03: KIS 해외 거래대금 순위에는 ETF도 같이 올라온다. Finnhub profile2는 ETF
    // 정보를 주지 않아 이름이 티커 그대로 내려오므로(예: KORU), 자주 올라오는 것만 한글명을
    // 붙여 목록에서 정체를 알 수 있게 한다.
    KORU: 'Direxion 한국 3배 ETF', SPY: 'SPDR S&P500 ETF', GLD: 'SPDR 금 ETF',
    SOXL: 'Direxion 반도체 3배 ETF', SOXS: 'Direxion 반도체 -3배 ETF'
  };
  // 로컬 아이콘이 아직 없는 미국 종목은 Iconify의 공개 브랜드 아이콘을 먼저 시도한다.
  // 브랜드 아이콘이 없는 경우에도 회사 공식 도메인의 favicon을 한 번 더 시도해
  // 단순 이니셜 박스로 끝나는 종목을 줄인다.
  var BRAND_ICON_MAP = {
    SPCX: ['simple-icons', 'spacex'],
    SNDK: ['thesvg-color', 'sandisk'],
    INTC: ['simple-icons', 'intel'],
    CSCO: ['simple-icons', 'cisco'],
    WFC: ['simple-icons', 'wellsfargo'],
    GOOGL: ['simple-icons', 'google'],
    GOOG: ['simple-icons', 'google'],
    MCD: ['simple-icons', 'mcdonalds'],
    AZN: ['thesvg-color', 'astrazeneca']
  };
  var BRAND_DOMAIN_MAP = {
    RGTI: 'rigetti.com',
    RKLB: 'rocketlabusa.com',
    ORCL: 'oracle.com',
    LLY: 'lilly.com',
    DELL: 'dell.com',
    IONQ: 'ionq.com',
    SKHY: 'skhynix.com',
    ASTS: 'ast-science.com',
    SPCX: 'spacex.com',
    SNDK: 'sandisk.com',
    INTC: 'intel.com',
    CSCO: 'cisco.com',
    WFC: 'wellsfargo.com',
    MRVL: 'marvell.com',
    MCD: 'mcdonalds.com',
    AZN: 'astrazeneca.com',
    CCL: 'carnival.com',
    HWM: 'howmet.com',
    NSC: 'norfolksouthern.com'
  };

  function escapeHtml(value) { return global.NineUI.escapeHtml(value); }
  // 모바일 하단 탭 모드(js/home-mobile-tabs.js가 body에 .m-tabs를 붙임)에서만 목록을 접는다. PC는 기존 그대로.
  function compact() { return !!(document.body && document.body.classList.contains('m-tabs')); }
  function detailHref() { return state.market === 'us' ? '/page/stock?view=quote&market=us' : '/page/stock?view=top'; }

  // 2026-09-04: KIS 해외 순위 응답은 ETF에서 한글명 칸에 영문 정식명을 넣어 보낸다
  // (SOXX -> "ISHARES SEMICONDUCTOR", RDIV -> "INVESCO S&P ULTRA DIVIDEND REVENUE").
  // VM 쪽(scripts/cloud-vm/market_board.py _normalize_us_names)에서 걸러내지만,
  // GAS 폴백과 캐시에 남은 이전 응답도 같은 모양이라 화면에서도 한 번 더 본다.
  var HANGUL_RE = /[가-힣]/;

  function localizedUsName(item) {
    var code = String(item && (item.code || item.symbol) || '').replace(/^US:/i, '').toUpperCase();
    if (state.market === 'us' && US_DISPLAY_NAMES[code]) return US_DISPLAY_NAMES[code];
    var korean = item && item.name_ko;
    if (korean && (state.market !== 'us' || HANGUL_RE.test(korean))) return korean;
    var english = item && (item.display_name || item.name_en || item.name);
    var symbol = String((item && item.symbol) || '');
    // 영문명 칸이 티커뿐인 응답(ETF에서 자주 그렇다)에서는 한글명 칸에 들어온
    // 영문 정식명이 유일한 이름이다. 티커를 두 줄로 반복하지 않도록 그쪽을 쓴다.
    if (korean && (!english || english.toUpperCase() === symbol.toUpperCase())) return korean;
    return english || symbol || code;
  }

  function cssEscape(value) {
    return String(value).replace(/(["\\])/g, '\\$1');
  }

  function stockIconFallback(image) {
    if (!image) return;
    var code = image.getAttribute('data-icon-code') || '';
    var stage = image.getAttribute('data-icon-stage') || 'svg';
    var market = image.getAttribute('data-icon-market') || '';
    var brand = BRAND_ICON_MAP[code];
    var domain = BRAND_DOMAIN_MAP[code];
    if (stage === 'local') {
      image.setAttribute('data-icon-stage', 'naver');
      image.setAttribute('data-icon-naver-code', market === 'us' ? code + '.O' : code);
      image.src = NAVER_ICON_BASE + encodeURIComponent(image.getAttribute('data-icon-naver-code')) + '.svg';
      return;
    }
    if (stage === 'naver') {
      if (market === 'us' && image.getAttribute('data-icon-naver-code') === code + '.O') {
        image.setAttribute('data-icon-naver-code', code);
        image.setAttribute('data-icon-stage', 'naver-bare');
        image.src = NAVER_ICON_BASE + encodeURIComponent(code) + '.svg';
        return;
      }
      image.setAttribute('data-icon-stage', 'png');
      image.src = STOCK_ICON_BASE + encodeURIComponent(code) + '.png';
      return;
    }
    if (stage === 'naver-bare' || stage === 'svg') {
      image.setAttribute('data-icon-stage', 'png');
      image.src = STOCK_ICON_BASE + encodeURIComponent(code) + '.png';
      return;
    }
    if (stage === 'png' && brand) {
      image.setAttribute('data-icon-stage', 'iconify');
      image.src = ICONIFY_BASE + encodeURIComponent(brand[0]) + '/' + encodeURIComponent(brand[1]) + '.svg';
      return;
    }
    if ((stage === 'png' || stage === 'iconify') && domain) {
      image.setAttribute('data-icon-stage', 'favicon');
      image.src = FAVICON_BASE + encodeURIComponent(domain) + '.ico';
      return;
    }
    image.style.display = 'none';
    if (image.nextElementSibling) image.nextElementSibling.hidden = false;
  }

  function number(value) {
    var parsed = Number(value);
    return isFinite(parsed) ? parsed : null;
  }

  function currentMarket() {
    if (FORCED_MARKET) return FORCED_MARKET;
    if (global.HomeMarketSelection && typeof global.HomeMarketSelection.get === 'function') {
      return global.HomeMarketSelection.get();
    }
    // HomeMarketSelection이 아직 안 실린 페이지에서만 쓰이는 방어적 폴백.
    // 경계는 복제하지 않고 js/skin-shell.js의 MarketHours를 그대로 쓴다.
    var hours = global.MarketHours;
    return hours ? hours.homeMarket() : 'domestic';
  }

  function tabsForMarket() {
    return state.market === 'us' ? US_TABS : TABS;
  }

  function columnsForMarket() {
    return TABLE_COLUMNS;
  }

  function columnsForActive() {
    var metricColumns = {
      volumeGrowth: ['volumeGrowth', '거래증가율'],
      turnover: ['turnover', '거래회전율'],
      amountTurnover: ['amountTurnover', '거래대금회전율'],
      volumePower: ['volumePower', '체결강도']
    };
    if (state.market === 'domestic' && metricColumns[state.active]) {
      // 순위 기준 값은 현재가 바로 옆에 둔다(이미 있는 열이면 옮긴다).
      var columns = columnsForMarket().filter(function (column) { return column[0] !== state.active; });
      columns.splice(2, 0, metricColumns[state.active]);
      return columns;
    }
    return state.active === 'industry'
      ? INDUSTRY_COLUMNS
      : columnsForMarket();
  }

  function tableColspan() {
    return columnsForActive().length;
  }

  function isWeekendInKst() {
    var hours = global.MarketHours;
    return hours ? hours.isWeekendClosed() : false;
  }

  function usSessionLabel() {
    var hours = global.MarketHours;
    var reason = hours && typeof hours.usRestReason === 'function' ? hours.usRestReason() : '';
    if (reason) return '미국시장 · 휴장(' + reason + ')';
    // 서머타임이면 22:30~05:00, 표준시면 23:30~06:00. 판정은 MarketHours가 한다.
    return '미국시장 · 정규장 ' + (hours ? hours.us().kst.regular : '22:30~05:00');
  }

  function isUsRegularSessionOpen() {
    var hours = global.MarketHours;
    return hours ? hours.us().open : false;
  }

  function krSession() {
    var hours = global.MarketHours;
    return hours && typeof hours.krCash === 'function' ? hours.krCash() : null;
  }

  function isMarketLive(market) {
    if (market === 'us') return isUsRegularSessionOpen();
    var session = krSession();
    // NXT(08:00~20:00)나 KRX 정규장·애프터마켓 중 하나라도 열려 있으면 체결이 온다.
    return session ? !!(session.open || session.nxtOpen) : !isWeekendInKst();
  }

  // 순위 기준: 거래 중이면 받은 시각, 장이 끝났으면 어느 거래일 마감 값인지(받은 시각을 마감 시각처럼 적지 않는다, 2026-12-25).
  function updatedLabel(market) {
    var hours = global.MarketHours;
    var clock = new Date().toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit', hour12: true });
    if (isMarketLive(market)) return '실시간 · ' + clock;
    if (market === 'us' && hours && /^(pre|after)$/.test(hours.us().phase)) return hours.us().label + ' · ' + clock;
    var find = hours && hours[market === 'us' ? 'lastUsSessionDate' : 'lastKrSessionDate'];
    var day = /^\d{4}-(\d{2})-(\d{2})$/.exec(typeof find === 'function' ? find() : '');
    return day ? Number(day[1]) + '/' + Number(day[2]) + ' 마감 순위' : '최근 장마감 · ' + clock;
  }

  function marketLabel(market) {
    if (market === 'us') return usSessionLabel();
    // 2026-09-14 사용자 지적("지금도 구분이 안되어 있잖아?"): 고정 문구(08:00~20:00)라
    // 정규장·애프터마켓(16:00~20:00)·NXT 단독 시간이 구분되지 않았다. 세션 이름을 그대로 쓴다.
    // 행 데이터에 세션 근거가 없어 시계 기준 시간대만 안내한다('애프터마켓 시간대'). 공통 함수 재사용.
    var hours = global.MarketHours;
    var session = hours && hours.krQuoteSession ? hours.krQuoteSession({clockOnly: true}) : null;
    return '국내시장 · ' + (session ? session.label : '오전 08:00~오후 08:00');
  }

  // 2026-09-14: 서버가 KIS 실시간 등록 자리(40)에 못 넣은 종목을 `coverage`로 알려준다.
  // 그 종목은 REST 통합 시세(약 15초 간격)로 갱신되므로 행에 "지연"을 표시한다.
  function applyCoverage(delayed) {
    var map = {};
    (delayed || []).forEach(function (code) { map[code] = true; });
    state.delayedCodes = map;
    if (!state.mount) return;
    state.mount.querySelectorAll('tr[data-code]').forEach(function (row) {
      row.classList.toggle('hrt-delayed', !!map[row.getAttribute('data-code')]);
    });
    var count = Object.keys(map).length;
    setRealtimeStatus(count ? '실시간 연결됨 · 지연 ' + count + '종목' : '실시간 연결됨');
  }

  function stockIconHtml(item) {
    var code = String(item.code || item.symbol || '').replace(/^US:/i, '').toUpperCase();
    var market = String(item.market || state.market || currentMarket()).toLowerCase();
    var naverCode = market === 'us' ? code + '.O' : code;
    var initials = String(localizedUsName(item)).replace(/\s+/g, '').slice(0, 2);
    if (!code) return '<span class="hrt-stock-logo hrt-stock-logo--fallback">' + escapeHtml(initials || '종목') + '</span>';
    return '<span class="hrt-stock-logo"><img src="' + STOCK_ICON_BASE + encodeURIComponent(code) + '.svg" alt="" loading="lazy" '
      + 'data-icon-code="' + escapeHtml(code) + '" data-icon-market="' + escapeHtml(market) + '" data-icon-naver-code="' + escapeHtml(naverCode) + '" data-icon-stage="local" referrerpolicy="no-referrer" '
      + 'onerror="window.HomeRealtimeTableIconFallback(this);" />'
      + '<span class="hrt-stock-logo--fallback" hidden>' + escapeHtml(initials) + '</span></span>';
  }

  function industryFor(item) {
    var code = String(item.code || item.symbol || '').replace(/^US:/i, '').toUpperCase();
    var industry = item.industry || '';
    var name = String(item.name || item.symbol || '').trim();
    var mapped = global.KRICS_MAP && (global.KRICS_MAP[code] || global.KRICS_MAP[String(code).padStart(6, '0')]);
    if (mapped && item.market !== 'us') {
      // 2026-12-21 사용자 지시: 업종 표시는 대동여지도와 같은 토스식 분류(tossIndustry)로 통일 - 없을 때만 기존 업종.
      industry = (mapped.tossIndustry && mapped.tossIndustry.industry) || mapped.industry || mapped.sector || '';
    }
    if (!industry || industry === '미분류') {
      if (/ETN/i.test(name)) return 'ETN';
      if (isEtfName(name)) {
        return 'ETF';
      }
      return item.market === 'us' ? '미국주식' : '기타';
    }
    return industry;
  }

  // 2026-10-04 사용자 요청("ETF 제외 있는데 ETN도 추가"): 같은 토글이 ETN도 거른다. 국내 ETN은 종목명에 항상 "ETN"이 들어간다.
  function isEtfName(name) {
    return /ETF|ETN|레버리지|인버스|KODEX|TIGER|ACE|SOL|RISE|KOSEF|HANARO|KBSTAR|ARIRANG|PLUS|TIMEFOLIO|FOCUS|1Q/i.test(String(name || ''));
  }

  // 미국 ETF 판별용 티커 목록. KIS 해외 순위 응답에도, Finnhub profile2에도 "이게 ETF다"를
  // 알려주는 필드가 없어서 목록으로 가려낸다 - 그래서 여기 없는 ETF는 개별 종목처럼 섞여
  // 보인다(2026-09-03: KORU가 거래대금 8위로 올라왔는데 목록에 없어 걸러지지 않았다).
  // 새로 눈에 띄는 ETF가 있으면 여기에 추가한다.
  var US_ETF_TICKERS = /^(SPY|QQQ|IVV|VOO|VTI|IWM|DIA|XLK|XLF|TLT|GLD|SLV|ARKK|SOXL|SOXS|TQQQ|SQQQ|UPRO|TMF|KORU|YINN|LABU|TNA|TZA|FAS|SPXL|SPXS|NUGT|UVXY|VXX)$/i;

  function isEtf(item) {
    if (!item) return false;
    if (item.is_etf === true || item.isETF === true || item.asset_type === 'ETF'
        || item.assetType === 'ETF' || item.product_type === 'ETF') return true;
    var industryText = String(item.industry || '').trim().toUpperCase();
    if (industryText === 'ETF' || industryText === 'ETN') return true;
    var names = [item.display_name, item.name_ko, item.name, item.name_en, item.symbol, item.code];
    var etfNames = global.KRX_ETF_NAMES || [];
    return names.some(function (value) {
      var text = String(value || '').trim();
      if (!text) return false;
      if (etfNames.indexOf(text) >= 0) return true;
      return state.market !== 'us' ? isEtfName(text) : US_ETF_TICKERS.test(text.replace(/^US:/i, ''));
    });
  }

  function readEtfPreference() {
    try {
      return localStorage.getItem(ETF_FILTER_KEY) === 'include';
    } catch (error) {
      return false;
    }
  }

  function saveEtfPreference() {
    try {
      localStorage.setItem(ETF_FILTER_KEY, state.includeEtf ? 'include' : 'exclude');
    } catch (error) {}
  }

  function updateEtfToggle() {
    var button = state.mount && state.mount.querySelector('[data-hrt-etf-toggle]');
    if (!button) return;
    button.textContent = state.includeEtf ? 'ETF·ETN 포함' : 'ETF·ETN 제외';
    button.setAttribute('aria-pressed', String(state.includeEtf));
  }

  function visibleRows(rows) {
    return (rows || []).filter(function (item) {
      if (state.market === 'domestic' && isSpac(item)) return false;
      return state.includeEtf || !isEtf(item);
    });
  }

  function isSpac(item) {
    return !!item && (item.is_spac === true || [item.name, item.display_name, item.name_ko].some(function (name) {
      return /스팩|기업인수목적|\bSPAC(?:\b|\d)/i.test(String(name || '').replace(/\s+/g, ' '));
    }));
  }

  function fmtPrice(value, currency) {
    var parsed = value == null || value === '' ? null : number(value);   // 미수신을 0원으로 보이지 않게
    if (parsed == null) return '-';
    return currency === 'USD'
      ? '$' + parsed.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
      : global.NineUI.number(parsed, {round:true}) + '원';
  }

  function fmtCount(value) {
    var parsed = number(value);
    if (parsed == null) return '-';
    if (Math.abs(parsed) >= 100000000) return (parsed / 100000000).toFixed(1).replace(/\.0$/, '') + '억';
    if (Math.abs(parsed) >= 10000) return (parsed / 10000).toFixed(1).replace(/\.0$/, '') + '만';
    return global.NineUI.number(parsed, {round:true});
  }

  function fmtAmount(value, currency) {
    var parsed = number(value);
    if (parsed == null) return '-';
    if (currency === 'USD') {
      if (parsed >= 1000000000000) return '$' + (parsed / 1000000000000).toFixed(2) + 'T';
      if (parsed >= 1000000000) return '$' + (parsed / 1000000000).toFixed(1).replace(/\.0$/, '') + 'B';
      if (parsed >= 1000000) return '$' + (parsed / 1000000).toFixed(1).replace(/\.0$/, '') + 'M';
      return '$' + Math.round(parsed).toLocaleString('en-US');
    }
    // 한국 원화 단위에서 1조 = 1,000,000,000,000원(10^12)이다.
    // 10^11로 나누면 거래대금·시가총액이 모두 10배 크게 표시된다.
    if (parsed >= 1000000000000) return (parsed / 1000000000000).toFixed(1).replace(/\.0$/, '') + '조';
    if (parsed >= 100000000) return (parsed / 100000000).toFixed(1).replace(/\.0$/, '') + '억';
    return global.NineUI.number(parsed, {round:true}) + '원';
  }

  function fmtMarketCap(value, currency) {
    var parsed = number(value);
    if (parsed == null || parsed <= 0) return '-';
    return currency === 'USD'
      ? fmtAmount(parsed * 1000000, currency)
      : fmtAmount(parsed * 100000000, currency);
  }

  function rateCell(rate, positive) {
    var parsed = number(rate);
    if (parsed == null || (positive ? parsed <= 0 : parsed >= 0)) return '<span class="hrt-muted">-</span>';
    return '<span class="hrt-' + (positive ? 'up' : 'down') + '">' + (positive ? '▲' : '▼')
      + Math.abs(parsed).toFixed(2) + '%</span>';
  }

  /* 2026-09-04 요청("몇 % 오르고 내렸는지 표시해줘"): 모바일은 컬럼이 종목/현재가/
     활성 탭 값 3개뿐이라, 거래대금·거래량·시가총액 탭에서는 등락률이 아예 안 보였다
     (상승률·하락률 탭에서만 보였다). 등락률을 현재가 칸 안에 함께 넣어 어느 탭에서든
     보이게 한다 - 토스·네이버금융도 쓰는 배치다. PC는 등락률 칸이 이미
     보이므로 style.css에서 이 줄을 감춘다(중복 방지).
     렌더와 실시간 갱신(updateRow)이 반드시 같은 결과를 내야 해서 한 함수로 둔다 -
     updateRow가 현재가 셀을 통째로 다시 쓰기 때문이다. */
  function priceCellInner(price, currency, rate) {
    var parsed = number(rate);
    var html = fmtPrice(price, currency);
    if (parsed == null) return html;
    var tone = parsed > 0 ? 'hrt-up' : parsed < 0 ? 'hrt-down' : 'hrt-flat';
    return html + '<small class="hrt-price-rate ' + tone + '">'
      + (parsed > 0 ? '+' : '') + parsed.toFixed(2) + '%</small>';
  }

  function signedRate(rate) {
    var parsed = number(rate);
    if (parsed == null) return '<span class="hrt-muted">-</span>';
    var cls = parsed > 0 ? 'hrt-up' : parsed < 0 ? 'hrt-down' : 'hrt-flat';
    return '<span class="' + cls + '">' + (parsed > 0 ? '+' : '') + parsed.toFixed(2) + '%</span>';
  }

  function ratioPct(ratio) {
    var parsed = number(ratio);
    if (parsed == null) return '<span class="hrt-muted">-</span>';
    return (parsed * 100).toFixed(1) + '%';
  }

  function metricPct(value) {
    if (value == null || value === '') return '<span class="hrt-muted">-</span>';
    var parsed = number(value);
    return parsed == null ? '<span class="hrt-muted">-</span>' : parsed.toLocaleString('ko-KR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + '%';
  }

  // 거래대금회전율(%): 순위 응답 값이 없으면 거래대금 / 시가총액으로 계산한다(MY 표와 같은 산식). 시가총액 단위는 국내 억원, 미국 백만 달러.
  function amountTurnoverOf(item) {
    var given = item.amount_turnover_rate == null || item.amount_turnover_rate === '' ? null : number(item.amount_turnover_rate);
    if (given != null) return given;
    var amount = item.trade_amount == null ? null : number(item.trade_amount);
    var cap = marketCapOf(item);
    return amount == null || !(cap > 0) ? null : amount / (cap * (item.currency === 'USD' ? 1e6 : 1e8)) * 100;
  }

  function marketCapOf(item) {
    var value = item.market_cap != null ? item.market_cap : item.marketCap != null ? item.marketCap : item.market_cap_eok;
    return value == null ? null : number(value);
  }

  // 종목명·현재가 글자색을 정하는 행 클래스. 렌더와 실시간 갱신(updateRow)이 같이 쓴다.
  function rowTone(rate) {
    return rate > 0 ? 'hrt-row-up' : rate < 0 ? 'hrt-row-down' : '';
  }

  function industryLabel(item) {
    var code = item.code || item.symbol;
    if (state.market === 'us') return usSectorFor(item);
    var industry = industryFor(item);
    if ((!industry || industry === '미분류') && global.KRICS_MAP && global.KRICS_MAP[code]) {
      industry = (global.KRICS_MAP[code].tossIndustry && global.KRICS_MAP[code].tossIndustry.industry) || global.KRICS_MAP[code].industry || global.KRICS_MAP[code].sector || '';
    }
    return industry;
  }

  function rowHtml(item, rank) {
    var code = item.code || item.symbol;
    var displayName = localizedUsName(item);
    var rate = number(item.change_rate);
    var industry = industryLabel(item);
    var strength = item.execution_strength == null || item.execution_strength === '' ? null : number(item.execution_strength);
    if (strength != null && strength >= 999.99) strength = null;   // 999.99%는 상한 표시값(무의미)이라 감춘다
    var strengthTone = strength > 100 ? 'hrt-up' : strength != null && strength < 100 ? 'hrt-down' : 'hrt-flat';
    var cells = {
      volumeGrowth: '<td data-field="volumeGrowth">' + metricPct(item.volume_growth_rate) + '</td>',
      turnover: '<td data-field="turnover">' + metricPct(item.turnover_rate) + '</td>',
      amountTurnover: '<td data-field="amountTurnover">' + metricPct(amountTurnoverOf(item)) + '</td>',
      volumePower: '<td data-field="volumePower" class="' + strengthTone + '">'
        + (strength == null ? '-' : strength.toFixed(2) + '%') + '</td>',
      stock: '<td class="hrt-stock"><span class="hrt-rank">' + rank + '</span>' + stockIconHtml(item) + '<a href="/page/stock?view=quote&code=' + encodeURIComponent(code)
        + '&name=' + encodeURIComponent(displayName) + '"><strong>' + escapeHtml(displayName) + '</strong><small>'
        + escapeHtml(item.symbol || code) + '</small></a></td>',
      price: '<td class="hrt-price" data-field="price">' + priceCellInner(item.price, item.currency, rate) + '</td>',
      amount: '<td data-field="amount">' + fmtAmount(item.trade_amount, item.currency) + '</td>',
      volume: '<td data-field="volume">' + fmtCount(item.trade_volume) + '</td>',
      rising: '<td data-field="rising">' + rateCell(rate, true) + '</td>',
      falling: '<td data-field="falling">' + rateCell(rate, false) + '</td>',
      cap: '<td data-field="cap">' + fmtMarketCap(marketCapOf(item), item.currency) + '</td>',
      week52High: '<td data-field="week52High">' + fmtPrice(item.week52_high, item.currency) + '</td>',
      week52Low: '<td data-field="week52Low">' + fmtPrice(item.week52_low, item.currency) + '</td>',
      industry: '<td class="hrt-industry" title="' + escapeHtml(industry) + '">' + escapeHtml(industry || '-') + '</td>'
    };
    var rowClass = [rowTone(rate), state.delayedCodes && state.delayedCodes[code] ? 'hrt-delayed' : ''].filter(Boolean).join(' ');
    return '<tr data-code="' + escapeHtml(code) + '"' + (rowClass ? ' class="' + rowClass + '"' : '') + '>' + columnsForActive().map(function (column) {
      return cells[column[0]];
    }).join('') + '</tr>';
  }

  function industryRowHtml(item, rank) {
    var leader = item.leader_name || '-';
    var leaderRate = signedRate(item.leader_change_rate);
    var cells = {
      industry: '<td class="hrt-stock"><span class="hrt-rank">' + rank + '</span><strong>'
        + escapeHtml(item.industry || '업종 미분류') + '</strong><small>' + Number(item.stock_count || 0) + '종목 집계</small></td>',
      avgChangeRate: '<td class="hrt-price" data-field="avgChangeRate">' + signedRate(item.avg_change_rate) + '</td>',
      tradeAmount: '<td data-field="tradeAmount">' + fmtAmount(item.trade_amount, item.currency || 'KRW') + '</td>',
      stockCount: '<td data-field="stockCount">' + Number(item.stock_count || 0).toLocaleString('ko-KR') + '개</td>',
      riseRatio: '<td data-field="riseRatio">' + ratioPct(item.rise_ratio) + ' <small>(' + Number(item.rising_count || 0) + ' 상승)</small></td>',
      leader: '<td class="hrt-industry" data-field="leader">' + escapeHtml(leader) + '<small> ' + leaderRate + '</small></td>'
    };
    return '<tr class="hrt-industry-row">' + INDUSTRY_COLUMNS.map(function (column) {
      return cells[column[0]];
    }).join('') + '</tr>';
  }

  // ---- 머리글 정렬 ----
  // MY 관심종목 표와 같은 순서: 큰 값부터 → 작은 값부터 → 원래 순위(종목·업종은 가나다순부터). 값이 없는 종목은 늘 아래.
  // 화면에 나온 순위 안에서만 줄을 바꾸고, 순위 번호는 원래 순위를 그대로 보여 준다.
  var SORT_TEXT = { stock: true, industry: true };
  function sortValue(item, field) {
    var cached = week52Cache[item.symbol || String(item.code || '').replace(/^US:/, '')] || {};
    var rate = item.change_rate == null ? null : number(item.change_rate);
    var values = {
      stock: function () { return localizedUsName(item); },
      industry: function () { return industryLabel(item) || null; },
      price: function () { return item.price; },
      amount: function () { return item.trade_amount; },
      cap: function () { return marketCapOf(item) || null; },
      volume: function () { return item.trade_volume; },
      rising: function () { return rate; },
      falling: function () { return rate == null ? null : -rate; },   // 많이 내린 종목이 먼저
      amountTurnover: function () { return amountTurnoverOf(item); },
      week52High: function () { return item.week52_high != null ? item.week52_high : cached.week52_high; },
      week52Low: function () { return item.week52_low != null ? item.week52_low : cached.week52_low; },
      volumeGrowth: function () { return item.volume_growth_rate; },
      turnover: function () { return item.turnover_rate; },
      volumePower: function () { return Number(item.execution_strength) >= 999.99 ? null : item.execution_strength; }   // 상한 표시값은 화면에서도 '-'
    };
    var value = values[field] ? values[field]() : null;
    if (value == null || value === '') return null;
    return SORT_TEXT[field] ? String(value) : number(value);
  }

  function sortedRows(rows) {
    var sort = state.active === 'industry' ? null : state.sort;
    var entries = rows.map(function (item, index) {
      return { item: item, rank: index + 1, value: sort ? sortValue(item, sort.field) : null };
    });
    if (!sort) return entries;
    var sign = sort.dir === 'ascending' ? 1 : -1;
    return entries.sort(function (a, b) {
      if (a.value == null || b.value == null) return (a.value == null ? 1 : 0) - (b.value == null ? 1 : 0) || a.rank - b.rank;
      return (SORT_TEXT[sort.field] ? a.value.localeCompare(b.value, 'ko') : a.value - b.value) * sign || a.rank - b.rank;
    });
  }

  function toggleSort(field) {
    var first = SORT_TEXT[field] ? 'ascending' : 'descending';
    var second = SORT_TEXT[field] ? 'descending' : 'ascending';
    if (!state.sort || state.sort.field !== field) state.sort = { field: field, dir: first };
    else state.sort = state.sort.dir === first ? { field: field, dir: second } : null;
    renderRows();
  }

  function headHtml() {
    return columnsForActive().map(function (column) {
      if (state.active === 'industry') return '<th data-field="' + escapeHtml(column[0]) + '">' + column[1] + '</th>';
      var dir = state.sort && state.sort.field === column[0] ? state.sort.dir : 'none';
      return '<th data-field="' + escapeHtml(column[0]) + '" aria-sort="' + dir + '"><button type="button" class="hrt-sort" data-hrt-sort="' + column[0] + '">' + column[1] + '</button></th>';
    }).join('');
  }

  // 칸 너비 조절(공통 js/site-interactions.js). 외국계 매매·VI 표(js/home-trade-feeds.js)도 같은 이름으로 저장한다.
  var COLUMN_KEY = 'home-board-cols';
  function withColumns(run) {
    if (!(global.SiteInteractionsReady || global.SiteInteractions)) return;
    (global.SiteInteractionsReady || Promise.resolve(global.SiteInteractions)).then(function (module) {
      if (module && module.resizableColumns) run(module);
    }).catch(function () { /* 너비 조절만 빠진다 */ });
  }

  // 제목 줄을 새로 그릴 때마다 손잡이를 다시 붙인다.
  function sizeColumns() {
    var table = state.mount && state.mount.querySelector('.hrt-table-wrap table');
    if (!table) return;
    withColumns(function (module) {
      if (document.contains(table)) module.resizableColumns(table, COLUMN_KEY);
      updateColumnReset();
    });
  }

  // [너비 초기화]는 직접 바꾼 칸이 있을 때만 보인다.
  function updateColumnReset() {
    withColumns(function (module) {
      var button = state.mount && state.mount.querySelector('[data-hrt-cols-reset]');
      if (button) button.hidden = !(module.hasColumnSizes && module.hasColumnSizes(COLUMN_KEY));
    });
  }

  function renderTableHead() {
    var head = state.mount && state.mount.querySelector('.hrt-table-wrap thead tr');
    if (!head) return;
    // 같은 머리글이면 다시 쓰지 않는다(30초 갱신 때 정렬 버튼의 키보드 초점 유지).
    var html = headHtml();
    if (head._hrtHead === html) return;
    var focused = document.activeElement && head.contains(document.activeElement) ? document.activeElement.getAttribute('data-hrt-sort') : null;
    head.innerHTML = html;
    head._hrtHead = html;
    sizeColumns();
    var button = focused && head.querySelector('[data-hrt-sort="' + focused + '"]');
    if (button) button.focus({ preventScroll: true });
  }

  function emptyStateText() {
    if (state.active === 'volumePower') return '체결강도 순위 미수신 · 휴장 또는 API 응답 없음';
    if (state.active === 'industry') return '업종 분류 데이터가 없습니다.';
    if (state.market === 'domestic' && ['volumeGrowth', 'turnover', 'amountTurnover'].indexOf(state.active) >= 0) {
      return '국내시장 휴장 또는 해당 순위 데이터가 없습니다.';
    }
    return '현재 세션의 종목 데이터가 없습니다.';
  }

  function buildShell(mount) {
    var tabs = tabsForMarket();
    var columns = columnsForActive();
    var colspan = columns.length;
    // home-widgets.js decorates this mount with the common drag/menu controls
    // before the realtime table module initializes. Preserve those controls
    // when the table shell is rebuilt on market switch.
    var widgetActions = mount.querySelector('.home-widget-actions');
    if (widgetActions) widgetActions.remove();
    mount.setAttribute('data-hrt-active', state.active);
    state.rendered = false; // 새 껍데기는 첫 그림을 다시 그려야 한다
    mount.innerHTML = '<div class="hrt-head"><div><strong>실시간 종목판</strong><span data-hrt-session></span>'
      + '<button type="button" class="ui-btn-text hrt-cols-reset" data-hrt-cols-reset title="종목판 모든 탭의 칸 너비를 처음 크기로" hidden>너비 초기화</button></div>'
      + '<div class="hrt-head-actions"><button type="button" class="hrt-etf-toggle" data-hrt-etf-toggle aria-pressed="false">ETF·ETN 제외</button>'
      + '<small data-hrt-updated>시세 확인 중 · <span data-hrt-connection>실시간 연결 중</span></small></div></div>'
      + '<div class="hrt-tabs" role="tablist" aria-label="실시간 종목 정렬">'
      + tabs.map(function (tab) {
        return '<button type="button" role="tab" data-hrt-tab="' + tab[0] + '" aria-selected="' + (tab[0] === state.active) + '">' + tab[1] + '</button>';
      }).join('') + '</div>'
      + '<div class="hrt-table-wrap"><table><thead><tr>' + headHtml() + '</tr></thead>'
      + '<tbody data-hrt-body><tr><td colspan="' + colspan + '" class="hrt-state">' + global.NineUI.spinner() + '실시간 종목을 불러오는 중입니다.</td></tr></tbody></table></div>'
      + '<div class="hrt-more" data-hrt-more hidden></div>'
      + '<div class="hrt-foot"><span data-hrt-foot>체결 발생 행만 갱신</span></div>';
    if (widgetActions) mount.appendChild(widgetActions);
    updateEtfToggle();
  }

  function usSectorFor(item) {
    var symbol = String(item.symbol || item.code || '').replace(/^US:/i, '').toUpperCase();
    if (US_SECTOR_BY_SYMBOL[symbol]) return US_SECTOR_BY_SYMBOL[symbol];
    var industry = String(item.industry || '').trim();
    if (!industry || industry === '미분류') return '';
    return US_FINNHUB_SECTOR[industry] || industry;
  }

  // 미국 업종 TOP: 응답에 온 모든 순위의 종목을 티커로 한 번씩만 모아 업종별로 묶는다.
  // 정렬은 국내 서버 집계(market_board._industry_top)와 같이 거래대금 합계 → 평균등락률 → 상승비율.
  function usIndustryTop() {
    var sections = (state.data && state.data.sections) || {};
    var seen = {};
    var groups = {};
    var pool = [];
    Object.keys(sections).forEach(function (key) {
      if (key !== 'industry' && Array.isArray(sections[key])) pool = pool.concat(sections[key]);
    });
    pool = pool.concat((state.data && state.data.rows) || []);
    visibleRows(pool).forEach(function (row) {
      var symbol = String(row.symbol || row.code || '').replace(/^US:/i, '').toUpperCase();
      if (!symbol || seen[symbol]) return;
      seen[symbol] = true;
      var sector = usSectorFor(row);
      if (!sector) return;
      var group = groups[sector] || (groups[sector] = { rows: [], change: 0, rising: 0, amount: 0 });
      var rate = number(row.change_rate) || 0;
      group.rows.push(row);
      group.change += rate;
      group.rising += rate > 0 ? 1 : 0;
      group.amount += number(row.trade_amount) || 0;
    });
    return Object.keys(groups).map(function (sector) {
      var group = groups[sector];
      var count = group.rows.length;
      var leader = group.rows.reduce(function (best, row) {
        return (number(row.trade_amount) || 0) > (number(best.trade_amount) || 0) ? row : best;
      }, group.rows[0]);
      return {
        industry: sector,
        stock_count: count,
        rising_count: group.rising,
        avg_change_rate: group.change / count,
        rise_ratio: group.rising / count,
        trade_amount: group.amount,
        leader_name: localizedUsName(leader),
        leader_change_rate: leader.change_rate,
        currency: 'USD'
      };
    }).sort(function (a, b) {
      return (b.trade_amount - a.trade_amount) || (b.avg_change_rate - a.avg_change_rate) || (b.rise_ratio - a.rise_ratio);
    });
  }

  function rowsForActive() {
    var sections = state.data && state.data.sections;
    if (state.active === 'volumePower' && (!sections || !Array.isArray(sections.volumePower))) return [];
    if (state.active === 'industry' && state.market === 'us') return usIndustryTop();
    if (state.active === 'industry') return (sections && sections.industry) || [];
    // ETF·ETN 제외 모드면 서버가 KIS에서 처음부터 일반 종목만 받은 순위(…Stocks)를 쓴다. 없거나 비면 기존 순위를 거른다.
    // 등락률은 목록 길이로 선택하면 전용 순위의 급등락 종목이 빠진다. 후보를 합쳐 현재 등락률로 정렬한다.
    var stocksOnly = !state.includeEtf && state.market === 'domestic' && sections && sections[state.active + 'Stocks'];
    var regular = sections && Array.isArray(sections[state.active]) ? visibleRows(sections[state.active]) : null;
    if (state.active === 'rising' || state.active === 'falling') {
      var seen = Object.create(null);
      return (visibleRows(stocksOnly || []).concat(regular || [])).filter(function (row) {
        var code = row.code || row.symbol;
        if (seen[code]) return false;
        seen[code] = true;
        return state.active === 'rising' ? Number(row.change_rate) > 0 : Number(row.change_rate) < 0;
      }).sort(function (a, b) {
        return state.active === 'rising' ? Number(b.change_rate) - Number(a.change_rate) : Number(a.change_rate) - Number(b.change_rate);
      });
    }
    if (stocksOnly && stocksOnly.length) {
      var filteredStocks = visibleRows(stocksOnly);
      if (!regular || filteredStocks.length >= regular.length) return filteredStocks;
    }
    if (regular) return regular;
    return visibleRows((state.data && state.data.rows) || []);
  }

  var week52Cache = {};
  var week52Pending = {};
  function fillVisibleWeek52(rows) {
    if (state.market !== 'us' || state.active === 'industry' || document.hidden) return;
    function apply() {
      if (!state.mount || state.market !== 'us') return;
      state.mount.querySelectorAll('tr[data-code]').forEach(function (row) {
        var symbol = row.getAttribute('data-code').replace(/^US:/, '');
        var cached = week52Cache[symbol];
        if (!cached) return;
        [['week52High', 'week52_high'], ['week52Low', 'week52_low']].forEach(function (field) {
          var cell = row.querySelector('[data-field="' + field[0] + '"]');
          if (cell && cached[field[1]] != null) cell.textContent = fmtPrice(cached[field[1]], 'USD');
        });
      });
    }
    var symbols = [];
    rows.forEach(function (row) {
      var symbol = row.symbol || String(row.code || '').replace(/^US:/, '');
      if (!symbol || (row.week52_high != null && row.week52_low != null)) return;
      var cached = week52Cache[symbol];
      if ((!cached || Date.now() - cached.at > cached.ttl) && !week52Pending[symbol]) symbols.push(symbol);
    });
    apply();
    if (!symbols.length) return;
    symbols.forEach(function (symbol) { week52Pending[symbol] = true; });
    window.NineHttp.json('https://goodbyestar.cloud/us-quotes?symbols=' + encodeURIComponent(symbols.join(',')))
      .then(function (response) {
        var items = (response.data || response).items || [];
        items.forEach(function (item) {
          week52Cache[item.symbol] = { week52_high: item.week52_high, week52_low: item.week52_low,
            at: Date.now(), ttl: item.week52_high != null && item.week52_low != null ? 15 * 60 * 1000 : 120000 };
        });
        apply();
      }).catch(function () {})
      .finally(function () {
        symbols.forEach(function (symbol) {
          delete week52Pending[symbol];
          if (!week52Cache[symbol]) week52Cache[symbol] = { at: Date.now(), ttl: 120000 };
          else if (Date.now() - week52Cache[symbol].at > week52Cache[symbol].ttl) { week52Cache[symbol].at = Date.now(); week52Cache[symbol].ttl = 120000; }
        });
      });
  }

  function syncTabs() {
    state.mount.setAttribute('data-hrt-active', state.active);
    state.mount.querySelectorAll('[data-hrt-tab]').forEach(function (button) {
      var selected = button.getAttribute('data-hrt-tab') === state.active;
      button.classList.toggle('active', selected);
      button.setAttribute('aria-selected', String(selected));
    });
  }

  function renderRows() {
    if (!state.mount) return;
    var feeds = global.HomeTradeFeeds;
    if (feeds && feeds.handles(state.active)) { syncTabs(); feeds.open(state.active, state.mount); return; }
    if (feeds) feeds.close();
    var body = state.mount.querySelector('[data-hrt-body]');
    if (!body) return;
    // 비활성 섹션은 첫 그림 이후 다시 그리지 않는다(30초 순위 갱신도 활성이 될 때 한 번에 반영).
    if (state.rendered && compact() && state.mount.getAttribute('data-mtab-idle') === '1') { state.dirty = true; return; }
    state.rendered = true;
    var allRows = rowsForActive().slice(0, state.active === 'volumePower' ? 15 : HOME_ROW_LIMIT);
    var entries = sortedRows(allRows);
    if (compact()) entries = entries.slice(0, Math.min(state.shown, COMPACT_MAX));
    var rows = entries.map(function (entry) { return entry.item; });
    state.dirty = false;
    body.innerHTML = rows.length
      ? entries.map(function (entry) {
        return state.active === 'industry' ? industryRowHtml(entry.item, entry.rank) : rowHtml(entry.item, entry.rank);
      }).join('')
      : '<tr><td colspan="' + tableColspan() + '" class="hrt-state">' + emptyStateText() + '</td></tr>';
    renderTableHead();
    renderMore(allRows.length, rows.length);
    fillVisibleWeek52(rows);
    var foot = state.mount.querySelector('[data-hrt-foot]');
    if (foot) foot.textContent = state.active === 'industry'
      ? (state.market === 'us' ? '거래대금 합계 순 · 현재 수집 종목 기준 · 업종은 자체 분류' : '평균등락률 → 상승비율 → 거래대금 순 · 현재 수집 후보 기준')
      : state.active === 'volumePower'
        ? (rows.length ? '스팩 제외 · 최대15개 · 체결강도 약30초 스냅샷(KRX)' : '체결강도 순위 미수신')
        : '체결 발생 행만 갱신';
    syncTabs();
  }

  // 더보기: 10행씩, 상한 50. 더 펼칠 수 없으면(상한 또는 순위 끝) 상세 페이지 링크.
  function renderMore(total, shown) {
    var box = state.mount && state.mount.querySelector('[data-hrt-more]');
    if (!box) return;
    if (!compact() || total <= COMPACT_STEP) { box.hidden = true; box.innerHTML = ''; return; }
    var limit = Math.min(total, COMPACT_MAX);
    box.hidden = false;
    if (shown < limit) {
      box.innerHTML = '<button type="button" data-hrt-more-btn>더보기 <small>' + shown + '/' + limit + '</small></button>';
    } else {
      box.innerHTML = '<a href="' + detailHref() + '">전체 종목 보기 →</a>';
    }
  }

  /* 체결은 초당 수십 건이 온다. 한 건마다 표를 고치면 홈 전체가 막혀 시계 초침까지 멈추므로(2026-12-30)
     종목별 최신값만 모아 QUOTE_FLUSH_MS마다 한 번에 그린다. 값이 빠진 메시지는 앞 값을 지우지 않는다. */
  var QUOTE_FLUSH_MS = 250;
  var pendingQuotes = {};
  var quoteTimer = null;
  function queueQuote(quote) {
    var pending = pendingQuotes[quote.code] || (pendingQuotes[quote.code] = {});
    if (number(quote.price) != null) pending.price = quote.price;
    if (number(quote.changeRate) != null) pending.changeRate = quote.changeRate;
    if (!quoteTimer) quoteTimer = setTimeout(flushQuotes, QUOTE_FLUSH_MS);
  }
  function flushQuotes() {
    var quotes = pendingQuotes;
    quoteTimer = null;
    pendingQuotes = {};
    Object.keys(quotes).forEach(function (code) {
      try { updateRow(code, quotes[code]); } catch (error) {}
    });
    scheduleRankRefresh();
  }

  function stopRealtime() {
    state.realtimeGeneration += 1;
    if (quoteTimer) clearTimeout(quoteTimer);
    quoteTimer = null;
    pendingQuotes = {};
    if (state.reconnectTimer) {
      clearTimeout(state.reconnectTimer);
      state.reconnectTimer = null;
    }
    if (state.socket) {
      state.socket.onclose = null;
      state.socket.close();
      state.socket = null;
    }
  }

  function setRealtimeStatus(text) {
    var element = state.mount && state.mount.querySelector('[data-hrt-connection]');
    if (element) element.textContent = text;
  }

  function scheduleRankRefresh() {
    if (document.hidden || !state.data || state.rankRefreshTimer) return;
    state.rankRefreshTimer = setTimeout(function () {
      state.rankRefreshTimer = null;
      if (!document.hidden && state.data) fetchBoard(true);
    }, RANK_REFRESH_DEBOUNCE_MS);
  }

  function scheduleRealtimeReconnect(generation) {
    if (generation !== state.realtimeGeneration || document.hidden || !state.realtimeCodes.length) return;
    if (state.reconnectTimer) return;
    var delay = state.reconnectDelay;
    state.reconnectDelay = Math.min(WS_RECONNECT_MAX_MS, Math.round(state.reconnectDelay * 1.8));
    setRealtimeStatus('재연결 중');
    state.reconnectTimer = setTimeout(function () {
      state.reconnectTimer = null;
      connectRealtime(generation);
    }, delay);
  }

  function connectRealtime(generation) {
    if (generation !== state.realtimeGeneration || document.hidden || !state.realtimeCodes.length) return;
    var socket;
    try {
      socket = new WebSocket(WS_URL + '?codes=' + state.realtimeCodes.map(encodeURIComponent).join(','));
    } catch (error) {
      setRealtimeStatus('재연결 중');
      scheduleRealtimeReconnect(generation);
      return;
    }
    state.socket = socket;
    setRealtimeStatus('실시간 연결 중');
    socket.onopen = function () {
      if (generation !== state.realtimeGeneration || state.socket !== socket) return;
      state.reconnectDelay = WS_RECONNECT_MIN_MS;
      setRealtimeStatus('실시간 연결됨');
    };
    socket.onmessage = function (event) {
      try {
        var quote = JSON.parse(event.data);
        if (quote.type === 'quote' && quote.code) {
          queueQuote(quote);
        } else if (quote.type === 'coverage') {
          applyCoverage(quote.delayed);
        }
      } catch (error) {}
    };
    socket.onerror = function () {
      if (generation === state.realtimeGeneration && state.socket === socket) socket.close();
    };
    socket.onclose = function () {
      if (generation !== state.realtimeGeneration || state.socket !== socket) return;
      state.socket = null;
      scheduleRealtimeReconnect(generation);
    };
  }

  function startRealtime() {
    var data = state.data || {};
    var all = [];
    var seen = {};
    Object.keys(data.sections || {}).forEach(function (key) {
      (data.sections[key] || []).forEach(function (item) {
        if (item && item.code && (state.includeEtf || !isEtf(item)) && !seen[item.code]) {
          seen[item.code] = true;
          all.push(item.code);
        }
      });
    });
    var sameCodes = all.length === state.realtimeCodes.length && all.every(function (code, index) {
      return state.realtimeCodes[index] === code;
    });
    if (sameCodes && (state.socket || state.reconnectTimer)) return;
    if (!sameCodes) stopRealtime();
    state.realtimeCodes = all;
    state.reconnectDelay = WS_RECONNECT_MIN_MS;
    if (!all.length || !('WebSocket' in global) || document.hidden) {
      setRealtimeStatus(document.hidden ? '화면 복귀 시 연결' : '실시간 연결 불가');
      return;
    }
    connectRealtime(state.realtimeGeneration);
  }

  /* WebSocket 숫자는 체결마다 즉시 바뀌므로 플립/롤 애니메이션을 적용하지 않는다.
     값만 교체해 자릿수가 바뀌어도 화면이 튀지 않고 자연스럽게 따라오게 한다.
     splitFlapCell 이름과 호출부는 기존 DOM 계약을 유지하기 위해 남겨 둔다. */

  function flapHalf(position, age, text) {
    return '<span class="hrt-flap-half hrt-flap-' + position + ' hrt-flap-' + age + '"><span>'
      + escapeHtml(text) + '</span></span>';
  }

  function splitFlapText(oldText, newText) {
    var html = '';
    var width = Math.max(oldText.length, newText.length);
    for (var fromRight = width; fromRight >= 1; fromRight -= 1) {
      var newIndex = newText.length - fromRight;
      var oldIndex = oldText.length - fromRight;
      var next = newIndex >= 0 ? newText.charAt(newIndex) : '';
      var prev = oldIndex >= 0 ? oldText.charAt(oldIndex) : '';
      if (!next) continue;
      if (next === prev) { html += escapeHtml(next); continue; }
      // 쌓는 순서가 곧 앞뒤 순서다: 새 윗반쪽(뒤) → 이전 아랫반쪽 → 접히는 이전 윗반쪽 → 펼쳐지는 새 아랫반쪽(맨 앞).
      html += '<span class="hrt-flap"><span class="hrt-flap-base">' + escapeHtml(next) + '</span>'
        + flapHalf('top', 'new', next) + flapHalf('bottom', 'old', prev)
        + flapHalf('top', 'old', prev) + flapHalf('bottom', 'new', next) + '</span>';
    }
    return html;
  }

  function textNodesOf(root) {
    var nodes = [];
    var walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, null);
    while (walker.nextNode()) nodes.push(walker.currentNode);
    return nodes;
  }

  function splitFlapCell(cell, html) {
    var previousHtml = cell._hrtPlainHtml != null ? cell._hrtPlainHtml : cell.innerHTML;
    if (previousHtml === html) return;
    cell._hrtPlainHtml = html;
    cell.innerHTML = html;
  }

  function updateRow(code, quote) {
    // 홈 탭에서 이 섹션이 활성이 아니면(data-mtab-idle) 화면 갱신을 하지 않고 값만 쌓아 둔다. 활성이 될 때 한 번 다시 그린다.
    var idle = !!(state.mount && state.mount.getAttribute('data-mtab-idle') === '1');
    var row = !idle && state.mount && state.mount.querySelector('tr[data-code="' + cssEscape(code) + '"]');
    var price = number(quote.price);
    var rate = number(quote.changeRate);
    if (price != null || rate != null) {
      var prev = state.liveQuotes[code] || {};
      state.liveQuotes[code] = {
        price: price != null ? price : prev.price,
        rate: rate != null ? rate : prev.rate,
        day: tradingDay(state.market)
      };
    }
    // 같은 종목이 여러 순위(거래대금·상승·일반종목 순위 등)에 서로 다른 객체로 들어 있으므로 모두 갱신한다.
    // 접힌 행·비활성 섹션이 나중에 어느 순위로 그려져도 최신 체결값을 쓰게 하기 위함이다.
    var item = null;
    var prevRate = null;
    function touch(candidate) {
      if (!candidate || candidate.code !== code) return;
      if (!item) { item = candidate; prevRate = number(candidate.change_rate); }
      if (price != null) candidate.price = price;
      if (rate != null) candidate.change_rate = rate;
    }
    var sectionMap = (state.data && state.data.sections) || {};
    Object.keys(sectionMap).forEach(function (key) {
      if (Array.isArray(sectionMap[key])) sectionMap[key].forEach(touch);
    });
    ((state.data && state.data.rows) || []).forEach(touch);
    // 접힌 행(DOM 없음)과 비활성 섹션은 값만 반영한다. 더보기·활성 시 이 값으로 그린다.
    if (!row) { if (idle) state.dirty = true; return; }
    var priceCell = row.querySelector('[data-field="price"]');
    // textContent로 쓰면 안에 있는 등락률 줄이 첫 체결에 지워진다.
    if (priceCell && price != null) {
      splitFlapCell(priceCell, priceCellInner(price, item && item.currency,
        rate != null ? rate : (item && item.change_rate)));
    }
    var rising = row.querySelector('[data-field="rising"]');
    var falling = row.querySelector('[data-field="falling"]');
    if (rate != null) {
      if (rising) splitFlapCell(rising, rateCell(rate, true));
      if (falling) splitFlapCell(falling, rateCell(rate, false));
      row.classList.remove('hrt-row-up', 'hrt-row-down');
      if (rowTone(rate)) row.classList.add(rowTone(rate));
    }
    // 음영은 직전 틱과의 차이가 아니라 현재 전일 대비 등락률의 부호를 따른다.
    if (rate != null && rate !== prevRate) {
      var dir = rate > 0 ? 'up' : rate < 0 ? 'down' : '';
      [rising, falling, priceCell].forEach(function (cell) {
        var target = cell && cell.querySelector('.hrt-up, .hrt-down, .hrt-price-rate');
        if (!target) return;
        if (target._hrtPillTimer) global.clearTimeout(target._hrtPillTimer);
        target.classList.remove('hrt-pill-up', 'hrt-pill-down');
        if (!dir) return;
        target.classList.add('hrt-pill-' + dir);
        var timer = global.setTimeout(function () {
          if (target._hrtPillTimer !== timer) return;
          target.classList.remove('hrt-pill-up', 'hrt-pill-down');
          target._hrtPillTimer = null;
        }, 1600);
        target._hrtPillTimer = timer;
      });
    }
  }

  // 거래일 키. 미국은 프리(04:00 ET)~애프터(20:00 ET)가 KST 자정을 넘으므로 뉴욕 날짜로 묶는다.
  function tradingDay(market) {
    var zone = market === 'us' ? 'America/New_York' : 'Asia/Seoul';
    try { return new Date().toLocaleDateString('en-CA', { timeZone: zone }); } catch (error) { return ''; }
  }

  /* 2026-11-09 사용자 지적("08:00 NXT에 종목판이 안 움직인다, 관심종목은 움직인다"):
     KIS 순위 API는 KRX(J) 기준이라 08시대에는 장전 시간외 값(전일 종가·등락 0)을 준다.
     30초 재조회와 체결 후 5초 재조회가 그 값으로 방금 받은 통합(KRX+NXT) 체결가를 덮어써
     화면이 멈춰 보였다. 같은 날 받은 마지막 체결값을 새 순위 행에 다시 입힌다(순위·거래대금은 그대로).
     미국도 순위가 정규장 기준이라 프리·애프터 체결을 덮으므로 같은 규칙을 적용한다(사용자 요청 2026-11-09). */
  function applyLiveQuotes(data, market) {
    var today = tradingDay(market);
    function apply(item) {
      var live = item && item.code && state.liveQuotes[item.code];
      if (!live || live.day !== today) return;
      if (live.price != null) item.price = live.price;
      if (live.rate != null) item.change_rate = live.rate;
    }
    Object.keys((data && data.sections) || {}).forEach(function (key) {
      if (Array.isArray(data.sections[key])) data.sections[key].forEach(apply);
    });
    ((data && data.rows) || []).forEach(apply);
  }

  function fetchBoard(force) {
    if (state.loading) {
      if (force) state.pendingMarket = currentMarket();
      return Promise.resolve();
    }
    state.loading = true;
    var market = currentMarket();
    if (market !== state.market) {
      state.market = market;
      state.active = 'tradeAmount';
      state.sort = null;
      state.shown = COMPACT_STEP;
      state.liveQuotes = {};
      stopRealtime();
      buildShell(state.mount);
    }
    return fetchSharedMarketBoard(market, force).then(function (json) {
      if (currentMarket() !== market) return;
      state.data = json.data || json;
      applyLiveQuotes(state.data, market);
      var session = state.mount.querySelector('[data-hrt-session]');
      var updated = state.mount.querySelector('[data-hrt-updated]');
      // API가 이전 세션 문구를 캐시하고 있어도 화면은 브라우저의 현재 날짜와
      // 뉴욕 시간대 기준으로 계산한 운영시간을 우선 표시한다.
      if (session) session.textContent = marketLabel(market);
      // 개장 전에는 서버가 직전 거래일 순위를 기준일(basis_date)과 함께 준다. 오늘 순위로 읽히지 않게 날짜를 적는다.
      var basis = /^\d{4}-(\d{2})-(\d{2})$/.exec(state.data.basis_date || '');
      if (updated) updated.textContent = basis ? Number(basis[1]) + '/' + Number(basis[2]) + ' 마감 순위'
        : updatedLabel(market);
      renderRows();
      startRealtime();
    }).catch(function () {
      var body = state.mount.querySelector('[data-hrt-body]');
      if (body && !state.data) body.innerHTML = '<tr><td colspan="' + tableColspan() + '" class="hrt-state">종목 데이터를 잠시 불러오지 못했습니다.</td></tr>';
      var updated = state.mount.querySelector('[data-hrt-updated]');
      if (updated && state.data) updated.textContent = '최근 데이터 · 갱신 지연';
    }).then(function () {
      state.loading = false;
      if (state.pendingMarket && state.pendingMarket !== state.market) {
        state.pendingMarket = null;
        fetchBoard(true);
      } else {
        state.pendingMarket = null;
      }
    });
  }

  function fetchSharedMarketBoard(market, force) {
    var key = market === 'us' ? 'us' : 'domestic';
    var entry = sharedBoardRequests[key] || (sharedBoardRequests[key] = {});
    if (!force && entry.data && Date.now() - entry.updatedAt < REFRESH_MS) {
      return Promise.resolve(entry.data);
    }
    // 이미 시작된 일반 조회도 현재 화면에 충분히 새 데이터다. 강제 갱신이 겹쳐도
    // 별도 요청을 만들지 않고 같은 Promise를 기다린다.
    if (entry.promise) return entry.promise;
    var url = API_URL + '?market=' + key + '&limit=' + LIMIT + (force ? '&fresh=1' : '');
    entry.promise = global.NineHttp.json(url, {timeoutMs:REQUEST_TIMEOUT_MS}).then(function (json) {
      entry.data = json;
      entry.updatedAt = Date.now();
      return json;
    }).then(function (json) {
      return json;
    }, function (error) {
      throw error;
    });
    entry.promise.then(function () { entry.promise = null; }, function () { entry.promise = null; });
    return entry.promise;
  }

  // wics-map.js(약 220KB)는 업종 라벨 보강용 폴백이라 첫 페인트 뒤 유휴 시간에 받는다.
  // 도착하면 이미 그려진 행의 업종 라벨만 다시 채운다.
  function loadWicsMapWhenIdle() {
    function load() {
      if (global.KRICS_MAP) { if (state.data) renderRows(); return; }
      if (global.NineAPI && global.NineAPI.industryMap) {
        global.NineAPI.industryMap().then(function () { if (state.data) renderRows(); }).catch(function () {});
        return;
      }
      var script = document.createElement('script');
      script.src = 'https://goodbyestarwars.github.io/tistory-ticker/data/site-sector-map.js?v=20260810';
      script.onload = function () { if (state.data) renderRows(); };
      document.head.appendChild(script);
    }
    function schedule() {
      if (typeof global.requestIdleCallback === 'function') global.requestIdleCallback(load, { timeout: 2000 });
      else global.setTimeout(load, 200);
    }
    if (document.readyState === 'complete') schedule();
    else global.addEventListener('load', schedule, { once: true });
  }

  function init(options) {
    var mount = options && options.mount;
    if (!mount || mount.getAttribute('data-hrt-ready') === '1') return;
    state.mount = mount;
    state.market = currentMarket();
    state.includeEtf = readEtfPreference();
    mount.setAttribute('data-hrt-ready', '1');
    buildShell(mount);
    mount.addEventListener('click', function (event) {
      if (event.target.closest && event.target.closest('[data-hrt-cols-reset]')) {
        withColumns(function (module) { module.resetColumns(COLUMN_KEY); });
        return;
      }
      var etfToggle = event.target.closest ? event.target.closest('[data-hrt-etf-toggle]') : null;
      if (etfToggle) {
        state.includeEtf = !state.includeEtf;
        state.shown = COMPACT_STEP;
        saveEtfPreference();
        updateEtfToggle();
        stopRealtime();
        renderRows();
        startRealtime();
        return;
      }
      var more = event.target.closest ? event.target.closest('[data-hrt-more-btn]') : null;
      if (more) {
        state.shown = Math.min(COMPACT_MAX, state.shown + COMPACT_STEP);
        renderRows();
        return;
      }
      var sortButton = event.target.closest ? event.target.closest('[data-hrt-sort]') : null;
      if (sortButton) { toggleSort(sortButton.getAttribute('data-hrt-sort')); return; }
      var tab = event.target.closest ? event.target.closest('[data-hrt-tab]') : null;
      if (!tab) return;
      state.active = tab.getAttribute('data-hrt-tab') || 'tradeAmount';
      state.sort = null;
      state.shown = COMPACT_STEP;
      renderRows();
    });
    // 홈 탭에서 이 섹션이 다시 활성이 되면, 비활성 동안 쌓인 값으로 한 번 다시 그린다(새 구독·폴링 없음).
    global.addEventListener('column-sizes-change', updateColumnReset);
    global.addEventListener('home-mtab-activate', function (event) {
      var group = event && event.detail && event.detail.group;
      if (group === 'stocks' && state.data && state.dirty) renderRows();
    });
    global.addEventListener('home-market-change', function (event) {
      var market = event && event.detail && event.detail.market;
      if (market !== 'us' && market !== 'domestic') return;
      FORCED_MARKET = market;
      fetchBoard(true);
    });
    // wics-map.js(약 220KB)는 업종 라벨 보강용 폴백일 뿐 기본 렌더링에 필수는 아니라서,
    // 첫 로딩 때 이 파일을 다 받을 때까지 종목 데이터 요청을 미루지 않는다(2026-08-14 속도
    // 점검 - 직렬 대기가 최초 표시를 불필요하게 늦추고 있었음). 병렬로 요청하고, 늦게
    // 도착하면 이미 그려진 행을 업종 라벨만 다시 채우도록 재렌더링한다.
    // 2026-08-30 속도 점검: 병렬 요청까지는 맞았는데 시점이 너무 일렀다. 221KB 스크립트가
    // 첫 페인트 직전에 도착해 파싱이 메인 스레드를 잡았다(라이브: 1939~2145ms 수신,
    // FCP 2400ms). 행 렌더는 이 파일 없이도 되고 이미 늦게 와도 재렌더하도록 돼 있으니,
    // load 이후 유휴 시간으로 미뤄 첫 페인트와 경쟁하지 않게 한다.
    fetchBoard();
    if (!global.KRICS_MAP) {
      loadWicsMapWhenIdle();
    }
    document.addEventListener('visibilitychange', function () {
      if (document.hidden) {
        stopRealtime();
        setRealtimeStatus('화면 비활성');
      } else if (state.data) {
        startRealtime();
      }
    });
    state.timer = setInterval(function () {
      if (!document.hidden) fetchBoard();
    }, REFRESH_MS);
    setInterval(function () {
      if (document.hidden) return;
      if (currentMarket() !== state.market) { fetchBoard(); return; }
      // 정규장→애프터마켓(16:00)·마감(20:00)처럼 같은 시장 안의 세션 전환도 제목에 반영한다.
      var session = state.mount && state.mount.querySelector('[data-hrt-session]');
      if (session) session.textContent = marketLabel(state.market);
    }, SESSION_CHECK_MS);
  }

  global.HomeRealtimeTableIconFallback = stockIconFallback;
  global.HomeMarketBoard = { fetch: fetchSharedMarketBoard };
  global.HomeRealtimeTable = { init: init, usSectorFor: usSectorFor, stockIcon: stockIconHtml };  // usSectorFor: MY 관심종목 업종 칸도 같은 분류를 쓴다.
})(window);
