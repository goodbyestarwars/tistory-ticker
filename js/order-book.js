/**
 * 실시간 호가창(증권사 HTS 스타일) - 독립 Tistory Page(/page/order-book 예정,
 * <div id="order-book"> 임베드) 위젯. 2026-07-27 신설.
 *
 * 매도/매수 각 10단계 잔량 사다리는 VM(goodbyestar.cloud/order-book/{code}, KIS REST
 * FHKST01010200 1차 / 키움 REST ka10004 2차)을 브라우저가 직접 호출(인증 없음,
 * CORS로 블로그 도메인만 허용) -
 * js/kospi-futures.js의 /futures와 동일 패턴. 현재가/등락률은 이미 검증된 기존 GAS 시세
 * 프록시(?codes=)를 그대로 재사용한다(호가 사다리와 별도 소스지만 같은 2초 주기로 갱신).
 *
 * 2026-07-31: 현재가/등락률 헤더 표시는 watchlist.js와 동일한 VM 실시간 체결가
 * WebSocket(wss://goodbyestar.cloud/ws/quotes, 키움 0B 중계)도 함께 구독해 GAS 2초
 * 폴링보다 먼저 화면을 갱신한다. 호가 사다리·HUD·매물벽 계산은 기존 2초 폴링(tick) 그대로 -
 * WebSocket은 헤더/현재가 행 표시만 갱신하고 그 계산 로직은 건드리지 않는다.
 *
 * 종목 검색은 watchlist.js/foreign-flow.js와 동일한 KRX_MAP 자동완성 패턴.
 * window.KRX_MAP(종목명->코드)이 이 스크립트보다 먼저 로드되어야 함.
 */
(function (global) {
  'use strict';

  var VM_ORDER_BOOK_URL = 'https://goodbyestar.cloud/order-book/';
  var chartRequests = {};
  var chartResponses = {};
  var quoteRequests = {};
  var regularReferences = new Map(), regularReferenceJobs = new Map();
  var REALTIME_QUOTES_URL = 'wss://goodbyestar.cloud/ws/quotes';
  var REALTIME_RECONNECT_MS = 5000;
  var STOCK_ICON_BASE = ((typeof NineAsset !== 'undefined' && NineAsset.base) || 'https://goodbyestarwars.github.io/tistory-ticker/') + 'img/stock-icons/';
  var CONTAINER_SELECTOR = '#order-book';
  var POLL_MS = 2000;
  var MAX_SUGGESTIONS = 8;
  var FETCH_TIMEOUT_MS = 8000;
  // 2026-07-27: "9Pay 증권" 개편 작업지시서 #7 - 3D 산점도 뷰를 완전히 삭제(5차례 개편에도
  // 원하는 그림이 안 나와 폐기하기로 확정됨). 저항/지지 HUD·체결강도·매도벽 돌파 기록은
  // "유지" 대상이라 3D 패널 밖으로 꺼내 호가창(ladder) 화면에 그대로 옮겨 붙였다.
  // 체결강도 계산에는 최근 몇 틱 비교가 필요해 짧은 히스토리 버퍼는 계속 유지한다.
  var HISTORY_MAX = 6;

  // "매도벽 하나를 완전히 소진해야 돌파"(2026-07-27 사용자 확인) 판정 기준 - 다른 9개
  // 매도호가 평균보다 이 배수 이상 많이 쌓인 호가만 "벽"으로 인정(사소한 잔량 튐 배제).
  var WALL_RATIO = 1.8;
  var TREND_WINDOW_MS = 300000, TREND_KEEP_MS = 1200000, TREND_HOLD_MS = 20000; // 정규장 최근 흐름 5분, 기록 20분, 방향 전환 유지 20초
  var WALL_BREAK_RATIO = 0.15; // 최초로 확인한 벽 잔량의 이 비율 이하로 줄면 "소진"으로 판정
  // 2026-09-21 사용자 요청: "급등 종목은 호가창이 비정상적이지? 비정상적인 매물대 표시해줘".
  // 기존 trackedWall(매도벽 하나만 추적하는 돌파 판정 상태머신)과는 별개로, 매 틱마다
  // 스냅샷만 보고 판정하는 가벼운 배지 두 종류를 추가한다 - 상태를 들고 있지 않아 종목을
  // 바꿔도 별도 리셋이 필요 없다.
  var IMBALANCE_RATIO = 2; // 매수/매도 총잔량 비율이 이 배수 이상이면 호가 역상(우위)으로 표시(2026-11-27 사용자 기준 3→2)
  var BIG_LEVEL_QTY = 100000; // 한 호가에 이 수량 이상이면 대량 물량 셋팅(사용자 기준 10만~20만주)
  // 2026-09-21(2차) 사용자 질문: "말도 안되는 가격에 잔량이 엄청 많은 경우는?" - 벽이 현재가에서
  // 이 비율(%) 이상 떨어져 있으면 상한가·하한가(±30%) 근처에 쌓인 허수호가로 의심해 문구를
  // 강하게 바꾼다. 실제 상한가/하한가는 호가단위 반올림 규칙까지 알아야 정확히 맞힐 수 있어
  // (미검증 필드를 확정값처럼 쓰지 않는다는 규칙) 정확한 한도가를 계산하지 않고, 대신 "많이
  // 떨어진 거리" 자체를 신호로 쓴다 - 상한가/하한가 근처 물량은 자연히 이 거리를 넘는다.
  var DISTANT_WALL_PCT = 20;
  // 2026-11-27 사용자 기준(영상 '호가창이 탄탄한 종목 찾는 법'): 5천만원으로 시장가 주문을 냈을 때
  // 1호가 이상 움직이면 호가가 얇다. 호가에 걸린 금액 = 가격 × 잔량이며 최우선호가 한 줄이 5천만원보다 작으면 얇다.
  // 매도는 5천만원 매수, 매수는 5천만원 매도로 같은 기준을 적용한다(원화 종목만 - 미국은 통화가 달라 제외).
  var THIN_ORDER_KRW = 50000000;
  var MILESTONE_MAX = 8;
  var TOAST_MS = 3500;
  var TRADE_LIST_MAX = 20; // 최근 체결 리스트 표시 개수(KIS FHKST01010300 또는 키움 폴백 스냅샷 누적)
  // 체결강도(근사치) - 실제 체결(0B 웹소켓) 데이터 없이 "추적 중인 매도벽이 틱 사이에 얼마나
  // 빨리 줄어드는가"만으로 추정한다(2026-07-27 사용자 확인: "지금 데이터로 근사치 계산"
  // 추천안으로 진행 - 진짜 체결강도는 별도 데이터소스 연동이 필요해 범위 밖으로 미룸).
  // peakQty 대비 이 비율(%)만큼 한 틱 사이 줄면 강도 100으로 포화되도록 잡은 경험적 배율.
  var STRENGTH_SCALE = 7;
  // 2026-10-06 틱 매매용: 성벽(추적 중인 매도벽) 잔량 변화를 이 시간(ms) 창으로 본다.
  var WALL_WINDOW_MS = 10000;
  var WALL_MIN_SPAN_MS = 2000;      // 이 시간보다 짧은 창은 추세·속도를 말하지 않는다
  var WS_BOOK_FRESH_MS = 3000;
  var WALL_EVIDENCE_MS = 10000; // 실시간 체결/호가 신선도 한계      // WS 호가가 이 안에 왔으면 REST 폴링 호가 대신 WS 호가로 분석한다
  var WS_ANALYSIS_MIN_MS = 250;     // WS 호가가 빨라도 분석·문구 갱신은 이 간격 이상으로만

  var state = {
    code: null,
    name: null,
    timer: null,
    // history[i] = { t: ms, base: 그 시점 현재가(없으면 직전 값 유지), asks:[{price,qty}], bids:[{price,qty}] }
    history: [],
    trades: [],          // REST 2초 표본. 실시간 개별 체결과 합치지 않는다.
    liveTrades: [],      // KIS WebSocket에서 실제 수신한 개별 체결(최대 20건)
    lastLiveTradeDate: null,
    liveTradeProvider: null,
    lastLiveTradeAt: 0,
    tradeFeedStatus: 'REST 표본만 수신 중',
    tradeRenderTimer: null,
    sessionPrices: null, // Price observations only; never merged into signed trade volume.
    regularReference: null,
    startTime: null,
    lastBase: null,      // 직전 tick의 현재가(quote 조회가 실패한 틱에서 이어받을 기준가)
    trackedWall: null,   // { price, peakQty } - 지금 지켜보고 있는 매도벽
    milestones: [],      // [{ price, t }] - 소진(돌파) 기록, 최신이 앞
    toastTimer: null,
    realtimeSocket: null,
    realtimeReconnectTimer: null,
    realtimeKeepaliveTimer: null,
    realtimeGeneration: 0,
    lastRealtimeQuote: null,
    lastRealtimeAt: 0,
    lastWsBook: null,    // 최근 WS 호가 {asks(높은 값부터), bids} - REST 폴링 호가보다 우선해 분석에 쓴다
    lastWsBookAt: 0,
    previousDepth: null, // 같은 가격의 직전 실수신 잔량만 증감 비교
    lastWsAnalysisAt: 0,
    lastStrength: null,
    lastRealStrength: null,
    lastQuoteVolume: null, // 직전 WS 시세의 누적 거래량(차이는 여러 체결의 합일 수 있음)
    volFlow: [],         // 매도벽 소진 보조 근사치 전용. buy:false를 매도주도로 해석하지 않는다.
    volSince: 0,
    wallTrack: null,     // 매도벽 동일 가격 관측
    bidWallTrack: null,  // 매수벽 독립 추적
    lastBookMeta: null,  // 호가 원천/수신 또는 조회 시각
    lastExpected: null,  // 장전·장마감 예상체결 스냅샷
    summary: null,
    summaryGeneration: 0,
    quoteOnly: false,
    merged: false,      // 합친 보기(검색기 2026-12-24): 시세·거래량·벽·체결강도를 한 요약으로 묶고 나머지는 접는다.
    mergedBook: null,
    onSummary: null,    // 상위 종목 요약에 OHLC를 전달하면 위젯의 중복 머리글/요약을 생략한다.
    onBookStatus: null, // 호가 없음/오류 안내도 상위 요약 한 곳에서 표시한다.
    onQuote: null // 2026-08-05: 이 위젯을 임베드하는 상위 페이지(js/stock-search.js)가 자기
                  // 화면의 가격 표시도 같은 틱으로 갱신하고 싶을 때 쓰는 훅. 상위 페이지가
                  // 별도로 wss://.../ws/quotes 소켓을 또 열면(같은 코드에 소켓 2개) 두 소켓의
                  // 수신 타이밍이 어긋나 서로 다른 가격이 잠깐씩 보이는 문제가 있어서(실측
                  // 리포트), 소켓은 이 위젯 하나만 열고 값만 콜백으로 전달한다.
  };

  // 종목코드.svg -> 실패 시 .png -> 그마저 없으면 숨김(3단 폴백, img/stock-icons/README.md 규칙)
  global.__stockIconFallback = global.__stockIconFallback || function (img) {
    if (img.getAttribute('data-fb') === '1') { img.style.display = 'none'; return; }
    img.setAttribute('data-fb', '1');
    img.src = img.src.replace(/\.svg(\?.*)?$/, '.png');
  };
  function stockIconHtml(code) {
    if (!code) return '';
    return '<img class="ob-icon" src="' + STOCK_ICON_BASE + encodeURIComponent(code) + '.svg" alt="" loading="lazy" onerror="window.__stockIconFallback(this)">';
  }

  // selector/opts 인자는 2026-07-27 "증시검색" 페이지(js/stock-search.js)가 이 모듈을
  // 그대로 재사용하려고 추가함 - 기본값(#order-book, 검색창 표시)은 기존 단독 페이지
  // (/page/order-book)와 100% 하위호환. 두 페이지가 동시에 로드될 일은 없어서(티스토리
  // 페이지 1개당 위젯 1개) 모듈 전역 state를 그대로 공유해도 안전하다.
  // opts.hideSearch: true면 자체 검색창(.ob-search)을 안 그림 - 증시검색은 상위 페이지의
  // 검색 결과 클릭으로 종목이 정해지므로 이 위젯 안에 검색창이 하나 더 있으면 중복이다.
  // opts.onQuote: 실시간 체결가 WebSocket 틱마다 호출되는 콜백(quote 그대로 전달) - 상위
  // 페이지가 이 위젯의 소켓 하나를 그대로 재사용할 수 있게 한다(위 state.onQuote 주석 참고).
  function init(selector, opts) {
    var container = document.querySelector(selector || CONTAINER_SELECTOR);
    if (!container) return;
    state.merged = !!(opts && opts.merged);
    container.classList.toggle('ob-merged-view', state.merged);
    container.innerHTML = buildShell(opts);
    state.onQuote = (opts && opts.onQuote) || null;
    state.quoteOnly = !!(opts && opts.quoteOnly);
    state.onSummary = opts && opts.onSummary;
    state.onBookStatus = opts && opts.onBookStatus;
    if (!opts || !opts.hideSearch) wireSearch(container);
    document.addEventListener('visibilitychange', function () {
      if (document.hidden) stopRealtimeQuote();
      else if (state.code) startRealtimeQuote(container, state.code);
    });
  }

  function buildShell(opts) {
    var searchHtml = (opts && opts.hideSearch) ? '' : ''
      + '<div class="ob-search">'
      + '<div class="ob-input-wrap">'
      + '<input type="text" id="obInput" class="ob-input" placeholder="종목명을 입력하세요 (예: 삼성전자)" autocomplete="off" />'
      + '<div id="obSuggest" class="ob-suggest"></div>'
      + '</div>'
      + '<button type="button" id="obGoBtn" class="ob-go-btn">조회</button>'
      + '</div>';
    var oneLine = '<div id="obOneLine" class="ob-one-line" aria-live="polite"></div>', // 호가 한 줄 요약(2026-12-02 사용자 요청)
      provenance = '<div id="obBookProvenance" class="ob-book-provenance" role="status">호가 출처·수신 시각 확인 중</div>',
      breakout = '<div id="obBreakoutNote" class="ob-breakout-note"></div>', toast = '<div id="obToast" class="ob-toast"></div>',
      board = '<div id="obBoard" class="ob-board"><div class="ob-hint">종목을 검색해서 호가창을 확인해보세요.</div></div><div id="obMilestones" class="ob-milestones"></div>';
    // 2026-12-24 사용자 지시("중첩되는게 너무 많은데, 합쳐줘"): 같은 값을 한 번만 보인다. 잔량 합계는 호가표 아래, 현재가는 호가표 가운데에만 둔다.
    if (opts && opts.merged) return searchHtml
      + '<div class="ob-merged">' + oneLine + '<div id="obMerged"></div>' + breakout + '</div>' + toast + board + provenance
      + '<details class="ob-more"><summary>누적 잔량 그래프 · 거래량 이력</summary><div id="obDepth" class="ob-depth-box"></div></details>';
    return searchHtml
      + '<div id="obHud" class="ob-hud">'
      + oneLine
      + '<div class="ob-hud-row"><span class="ob-hud-label ob-ask-text">저항(매도벽)</span><div class="ob-hud-bar"><span id="obResistBar" class="ob-hud-fill ob-hud-fill-ask"></span></div><span id="obResistVal" class="ob-hud-val">-</span></div>'
      + '<div class="ob-hud-row"><span class="ob-hud-label ob-bid-text">지지(매수벽)</span><div class="ob-hud-bar"><span id="obSupportBar" class="ob-hud-fill ob-hud-fill-bid"></span></div><span id="obSupportVal" class="ob-hud-val">-</span></div>'
      + '<div class="ob-hud-row"><span class="ob-hud-label">체결강도</span><div class="ob-hud-bar"><span id="obStrengthBar" class="ob-hud-fill ob-hud-fill-strength"></span></div><span id="obStrengthVal" class="ob-hud-val">-</span></div>'
      + '<div id="obDepth" class="ob-depth-box"></div>' // 호가 사다리의 행별 .ob-depth(잔량 칸)와 이름이 겹치지 않게 분리(2026-11-28)
      + '<div id="obHudNote" class="ob-hud-note">종목을 선택하면 실시간으로 계산됩니다.</div>'
      + provenance + breakout
      + '</div>'
      + toast + board;
  }

  // ---- 검색/자동완성 (watchlist.js와 동일 패턴) ----

  function wireSearch(container) {
    var input = container.querySelector('#obInput');
    var suggestBox = container.querySelector('#obSuggest');
    var goBtn = container.querySelector('#obGoBtn');

    input.addEventListener('input', function () {
      renderSuggestions(container, suggestBox, input.value.trim());
    });
    input.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') {
        e.preventDefault();
        hideSuggestions(suggestBox);
        selectByQuery(container, input.value.trim());
      } else if (e.key === 'Escape') {
        hideSuggestions(suggestBox);
      }
    });
    goBtn.addEventListener('click', function () {
      hideSuggestions(suggestBox);
      selectByQuery(container, input.value.trim());
    });
    document.addEventListener('click', function (e) {
      if (!container.contains(e.target)) hideSuggestions(suggestBox);
    });
  }

  function hideSuggestions(box) {
    box.innerHTML = '';
    box.classList.remove('active');
  }

  function renderSuggestions(container, box, query) {
    var map = global.KRX_MAP;
    if (!query || !map) { hideSuggestions(box); return; }

    var q = query.toLowerCase();
    var starts = [], contains = [];
    for (var name in map) {
      if (!map.hasOwnProperty(name)) continue;
      var lower = name.toLowerCase();
      if (lower.indexOf(q) === 0) { if (starts.length < MAX_SUGGESTIONS) starts.push(name); }
      else if (lower.indexOf(q) > -1) { if (contains.length < MAX_SUGGESTIONS) contains.push(name); }
    }
    var matches = starts.concat(contains).slice(0, MAX_SUGGESTIONS);
    if (!matches.length) { hideSuggestions(box); return; }

    box.innerHTML = matches.map(function (name) {
      return '<div class="ob-suggest-item" data-name="' + escapeAttr(name) + '">' + stockIconHtml(map[name]) + escapeHtml(name) + '</div>';
    }).join('');
    box.classList.add('active');

    box.querySelectorAll('.ob-suggest-item').forEach(function (el) {
      el.addEventListener('click', function () {
        var name = el.getAttribute('data-name');
        container.querySelector('#obInput').value = name;
        hideSuggestions(box);
        selectByQuery(container, name);
      });
    });
  }

  // 종목명/코드 -> { code, name }. 정확일치 우선, 부분일치는 1개일 때만(watchlist.js와 동일 로직).
  function resolveStock(query) {
    if (!query) return null;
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

    var q = query.toLowerCase();
    var matches = [];
    for (var name in map) {
      if (map.hasOwnProperty(name) && name.toLowerCase().indexOf(q) > -1) matches.push(name);
    }
    if (matches.length === 1) return { code: map[matches[0]], name: matches[0] };
    return null;
  }

  function selectByQuery(container, query) {
    var stock = resolveStock(query);
    var board = container.querySelector('#obBoard');
    if (!stock) {
      board.innerHTML = '<div class="ob-hint ob-error">종목을 찾을 수 없습니다: "' + escapeHtml(query) + '"</div>';
      return;
    }
    selectStock(container, stock.code, stock.name);
  }

  // ---- 폴링 ----

  function selectStock(container, code, name) {
    state.code = code;
    state.name = name;
    state.history = [];
    state.trades = [];
    state.liveTrades = [];
    state.lastLiveTradeDate = null;
    state.liveTradeProvider = null;
    state.tradeFeedStatus = '실시간 연결 확인 중';
    clearTimeout(state.tradeRenderTimer);
    state.tradeRenderTimer = null;
    state.startTime = Date.now();
    state.lastBase = null;
    state.sessionPrices = null;
    state.regularReference = null;

    state.lastRealtimeQuote = null;
    state.lastRealtimeAt = 0;
    state.lastWsBook = null;
    state.lastWsBookAt = 0;
    state.lastBookNote = null;
    state.previousDepth = null;
    state.lastWsAnalysisAt = 0;
    state.lastStrength = null;
    state.lastRealStrength = null;
    state.lastQuoteVolume = null;
    state.wallTrack = null;
    state.bidWallTrack = null;
    state.lastBookMeta = null;
    state.lastExpected = null;
    state.volFlow = [];
    state.volSince = 0;
    state.summary = null;
    state.marketCap = null;
    state.overtime = null;
    state.summaryGeneration += 1;
    state.trackedWall = null;
    state.milestones = [];
    clearTimeout(state.toastTimer);
    if (state.timer) clearInterval(state.timer);

    var board = container.querySelector('#obBoard');
    board.hidden = false;
    if(state.onBookStatus)state.onBookStatus('호가 불러오는 중…', code);
    board.innerHTML = '<div class="ob-hint"><svg class="ob-spinner" viewBox="0 0 120 40" xmlns="http://www.w3.org/2000/svg" aria-hidden="true"><polyline pathLength="100" points="0,20 24,20 30,6 36,34 42,20 50,20 55,2 60,38 65,20 120,20"/></svg>' + escapeHtml(name) + ' 호가 불러오는 중...</div>';
    if(state.onSummary)setBookHint(board,'호가 불러오는 중…');
    var toast = container.querySelector('#obToast');
    if (toast) { toast.className = 'ob-toast'; toast.textContent = ''; }
    var milestoneBox = container.querySelector('#obMilestones');
    if (milestoneBox) milestoneBox.innerHTML = '';
    resetHud(container);

    if (!state.quoteOnly) {
      tick(container);
      state.timer = setInterval(function () { tick(container); }, POLL_MS);
    }
    startRealtimeQuote(container, code);

    if (state.quoteOnly) return;
    refreshSummary(container, code);
  }

  function refreshSummary(container, code, chartData) {
    if (state.code !== code || state.quoteOnly) return;
    var summaryGeneration = state.summaryGeneration;
    fetchSummary(code, chartData).then(function (summary) {
      if (state.code !== code || state.summaryGeneration !== summaryGeneration) return;
      state.summary = summary;
      updateSummary(container.querySelector('#obBoard'));
      renderMerged(container, state.mergedBook, state.lastRealtimeQuote);
    }).catch(function () {
      // 요약 실패 시 로딩 문구를 남기지 않고 결측값으로 표시한다. 종목 전환 후 응답은 무시한다.
      if(state.code===code && state.summaryGeneration===summaryGeneration)updateSummary(container.querySelector('#obBoard'));
    });
  }

  // ---- 실시간 체결가·통합호가(WebSocket) ----
  // KIS 통합 호가가 오면 사다리도 즉시 갱신한다. REST 2초 폴링은 종목 전환·장외
  // 폴백용으로만 남겨 둔다.

  function stopRealtimeQuote() {
    resetFlow();
    state.liveTradeProvider=null;
    state.lastLiveTradeAt=0;
    state.realtimeGeneration += 1;
    clearTimeout(state.realtimeReconnectTimer);
    clearInterval(state.realtimeKeepaliveTimer);
    state.realtimeReconnectTimer = null;
    state.realtimeKeepaliveTimer = null;
    if (state.realtimeSocket) {
      state.realtimeSocket.onclose = null;
      state.realtimeSocket.close();
      state.realtimeSocket = null;
    }
    state.tradeFeedStatus = '실시간 연결 중단';
  }

  function startRealtimeQuote(container, code) {
    stopRealtimeQuote();
    if (!code || document.hidden || !('WebSocket' in global)) return;

    var generation = state.realtimeGeneration;

    function connect() {
      if (generation !== state.realtimeGeneration || document.hidden) return;

      var socket = new WebSocket(REALTIME_QUOTES_URL + '?codes=' + encodeURIComponent(code));
      state.realtimeSocket = socket;

      socket.onmessage = function (event) {
        if (generation !== state.realtimeGeneration) return;
        try {
          var quote = JSON.parse(event.data);
          if (quote.type === 'quote' && quote.code === code) applyRealtimeQuote(container, quote);
          if (quote.type === 'orderbook' && quote.code === code) applyRealtimeOrderbook(container, quote);
          if (quote.type === 'status' && quote.upstream === 'retrying') {
            resetFlow();
            state.liveTradeProvider = null;
            state.tradeFeedStatus = '실시간 재연결 중 · 누락 가능';
            scheduleTradeRender(container);
          }
          if (quote.type === 'coverage' && Array.isArray(quote.delayed) && quote.delayed.indexOf(code) !== -1) {
            resetFlow();
            state.liveTradeProvider = null;
            state.tradeFeedStatus = 'REST 시세 폴백 · 개별 체결 없음';
            scheduleTradeRender(container);
          }
        } catch (err) {}
      };

      socket.onopen = function () {
        state.tradeFeedStatus = '실시간 체결 대기 중';
        scheduleTradeRender(container);
        clearInterval(state.realtimeKeepaliveTimer);
        state.realtimeKeepaliveTimer = setInterval(function () {
          if (socket.readyState === WebSocket.OPEN) socket.send('ping');
        }, 20000);
      };

      socket.onerror = function () {
        socket.close();
      };

      socket.onclose = function () {
        clearInterval(state.realtimeKeepaliveTimer);
        state.realtimeKeepaliveTimer = null;
        if (generation !== state.realtimeGeneration || document.hidden) return;
        resetFlow();
        state.liveTradeProvider = null;
        state.tradeFeedStatus = '실시간 재연결 중 · 누락 가능';
        scheduleTradeRender(container);
        state.realtimeReconnectTimer = setTimeout(connect, REALTIME_RECONNECT_MS);
      };
    }

    connect();
  }

  // 헤더 가격/등락률과 현재가 행 텍스트만 갱신한다(renderBoard가 tick()마다 다시 그리므로
  // 다음 폴링 때 최종적으로 book 기준 값과 합쳐서 재작성됨) - 그사이 기준가가 갑자기
  // 사라지는 걸 막기 위해 lastBase도 같이 갱신한다(recordSnapshot의 폴백 기준가).
  function applyRealtimeQuote(container, quote) {
    if (typeof quote.price !== 'number') return;
    state.lastBase = quote.price;
    if (quote.delayed) { resetFlow(); state.liveTradeProvider=null; }
    if (quote.delayed) state.tradeFeedStatus = 'REST 시세 폴백 · 개별 체결 없음';
    else if (quote.source === 'Kiwoom WebSocket' && state.liveTradeProvider !== 'Kiwoom') state.tradeFeedStatus = '실시간 수신';
    if (quote.trade && !quote.delayed && (quote.source === 'KIS WebSocket' || quote.source === 'Kiwoom WebSocket')) {
      var provider = quote.source === 'Kiwoom WebSocket' ? 'Kiwoom' : 'KIS';
      // 2026-12-10: 서버는 상세 호가 모드에서도 키움 0B(공급자 방향)를 계속 보낸다(KIS 통합 체결은
      // NXT 미거래 종목에 오지 않고 방향도 추정뿐). 키움을 우선하고, 키움이 60초 넘게 끊길 때만
      // KIS로 전환한다. 같은 체결이 두 공급자로 오므로 짧은 공백에 전환하면 목록이 번갈아 지워진다.
      if (provider === 'Kiwoom' || state.liveTradeProvider !== 'Kiwoom' || Date.now() - state.lastLiveTradeAt > 60000) {
        if (state.liveTradeProvider !== provider) {
          resetFlow();
          state.liveTrades = [];
          state.lastLiveTradeDate = null;
        }
        state.liveTradeProvider = provider;
        recordLiveTrade(quote.trade);
        state.lastLiveTradeAt = Date.now();
        state.tradeFeedStatus = provider === 'Kiwoom' ? '실시간 체결 수신' : '실시간 수신 · 보조 체결 대기';
        scheduleTradeRender(container);
      }
    }
    if (state.liveTradeProvider === 'Kiwoom') state.tradeFeedStatus = '실시간 체결 수신';
    if (quote.delayed || quote.source === 'Kiwoom WebSocket') scheduleTradeRender(container);
    state.lastRealtimeQuote = quote;
    state.lastRealtimeAt = Date.now();
    recordWallExec(quote);
    renderBookProvenance(container, state.lastBookMeta, quote);

    var board = container.querySelector('#obBoard');
    if (!board) return;
    var cls = signClass(quote.changeRate);
    var priceText = Number(quote.price).toLocaleString('ko-KR') + '원';
    var changeText = (quote.changeRate >= 0 ? '+' : '') + quote.changeRate.toFixed(2)
      + '% (' + (quote.change >= 0 ? '+' : '') + Number(quote.change).toLocaleString('ko-KR') + '원)';

    var headerPrice = board.querySelector('[data-field="header-price"]');
    if (headerPrice) { headerPrice.textContent = priceText; headerPrice.className = 'ob-header-price ' + cls; }
    var headerChange = board.querySelector('[data-field="header-change"]');
    if (headerChange) { headerChange.textContent = changeText; headerChange.className = 'ob-header-change ' + cls; }

    var currentRow = board.querySelector('[data-field="current-row"]');
    if (currentRow) currentRow.className = 'ob-current-row ' + cls;
    var currentPrice = board.querySelector('[data-field="current-price"]');
    if (currentPrice) currentPrice.textContent = priceText;
    var currentChange = board.querySelector('[data-field="current-change"]');
    if (currentChange) currentChange.textContent = changeText;

    if (state.summary) {
      var livePrice = Number(quote.price);
      if (Number.isFinite(livePrice)) {
        if (state.summary.high == null || livePrice > Number(state.summary.high)) state.summary.high = livePrice;
        if (state.summary.low == null || livePrice < Number(state.summary.low)) state.summary.low = livePrice;
      }
      if (Number(quote.volume) > 0) state.summary.liveVolume = Number(quote.volume);
    }
    updateSummary(board, quote);

    if (state.onQuote) state.onQuote(quote);
  }

  function applyRealtimeOrderbook(container, orderbook) {
    var board = container.querySelector('#obBoard');
    if (!board) return;
    var asks = Array.isArray(orderbook.asks) ? orderbook.asks.slice() : [];
    var bids = Array.isArray(orderbook.bids) ? orderbook.bids.slice() : [];
    // 2026-10-06: KIS WebSocket은 매도 1호가(가장 싼 값)부터 주지만 REST·renderBoard의 asks는
    // 높은 값부터라 data-level이 반대다. 순서를 맞추지 않으면 실시간 호가가 오는 순간 매도 쪽이
    // 거꾸로 뒤집혀 최우선 매도호가가 맨 위(매수 1호가와 100원 떨어진 줄)로 간다(셀바스AI).
    asks.sort(function (a, b) { return (numericOrNull(b.price) || 0) - (numericOrNull(a.price) || 0); });
    bids.sort(function (a, b) { return (numericOrNull(b.price) || 0) - (numericOrNull(a.price) || 0); });
    // Keep the ten closest sell prices (the provider may send more than ten).
    // Both the DOM and footer must use the same full, visible ten-level depth.
    asks = validDepth(asks).slice(-10);
    bids = validDepth(bids).slice(0, 10);
    if(!asks.length && !bids.length){setBookHint(board,state.lastBookNote || '호가 미수신 · 마지막 수신 호가가 있으면 그대로 표시합니다.');return;}
    // 공급자가 이전 REST보다 많은/적은 단계를 보내면 행 구조만 다시 만든다.
    if (board.getAttribute('data-unavailable')==='true' || board.hasAttribute('data-stale') || board.querySelectorAll('.ob-row-ask').length !== Math.min(asks.length, 10)
        || board.querySelectorAll('.ob-row-bid').length !== Math.min(bids.length, 10)) {
      renderBoard(container, { asks: asks, bids: bids }, state.lastRealtimeQuote);
      state.previousDepth = null; // 새 행에는 직전 동일 가격 비교가 아직 없다.
    }
    var maxQty = 1;
    asks.concat(bids).forEach(function (row) {
      var qty = numericOrNull(row.qty);
      if (qty != null && qty > maxQty) maxQty = qty;
    });

    function updateSide(rows, side) {
      board.querySelectorAll('.ob-row-' + side).forEach(function (line) {
        var level = Number(line.getAttribute('data-level'));
        line.hidden = level > rows.length;
      });
      rows.forEach(function (row, index) {
        var line = board.querySelector('.ob-row-' + side + '[data-level="' + (index + 1) + '"]');
        if (!line) return;
        var price = numericOrNull(row.price);
        var qty = numericOrNull(row.qty);
        var qtyEl = line.querySelector('.ob-qty');
        var priceEl = line.querySelector('.ob-price');
        var bar = line.querySelector('.ob-bar-wrap > span');
        if (qtyEl) qtyEl.textContent = qty == null ? '-' : fmtQty(qty);
        if (priceEl) priceEl.textContent = price == null ? '-' : global.NineUI.number(price, {round:true});
        if (bar) bar.style.width = Math.max(2, Math.round((qty || 0) / maxQty * 100)) + '%';
        var deltaEl = line.querySelector('.ob-delta');
        if (deltaEl) setDelta(deltaEl, depthDelta(side, price, qty));
      });
    }
    updateSide(asks, 'ask');
    updateSide(bids, 'bid');
    var totalAsk = asks.reduce(function (sum, row) { return sum + Number(row.qty); }, 0);
    var totalBid = bids.reduce(function (sum, row) { return sum + Number(row.qty); }, 0);
    var total = totalAsk + totalBid || 1;
    var askTotalEl = board.querySelector('[data-field="ask-total"]');
    var bidTotalEl = board.querySelector('[data-field="bid-total"]');
    var askBar = board.querySelector('.ob-footer-bar-ask');
    var bidBar = board.querySelector('.ob-footer-bar-bid');
    if (askTotalEl) askTotalEl.textContent = fmtQty(totalAsk);
    if (bidTotalEl) bidTotalEl.textContent = fmtQty(totalBid);
    if (askBar) askBar.style.width = (totalAsk / total * 100).toFixed(1) + '%';
    if (bidBar) bidBar.style.width = (totalBid / total * 100).toFixed(1) + '%';
    rememberDepth(asks, bids);
    var wsAsks = asks.map(function (r) { return { price: numericOrNull(r.price), qty: numericOrNull(r.qty) }; });
    var wsBids = bids.map(function (r) { return { price: numericOrNull(r.price), qty: numericOrNull(r.qty) }; });
    drawSilhouette(board, wsAsks, wsBids);

    // 2026-10-06: 성벽 추적·돌파 문구·알약·HUD는 2초 REST 폴링으로만 계산돼 틱 매매에는 느렸다.
    // WS 호가가 올 때도(과열 방지로 250ms 간격) 같은 분석을 돌린다.
    state.lastWsBook = {
      asks: wsAsks.filter(function (r) { return r.price != null; }),
      bids: wsBids.filter(function (r) { return r.price != null; })
    };
    state.lastWsBookAt = Date.now();
    observeTop(state.lastWsBook,state.lastWsBookAt);
    state.lastBookMeta = { source: orderbook.source || 'KIS WebSocket', ws: true, at: state.lastWsBookAt, market: 'KRX+NXT 통합' };
    renderBookProvenance(container, state.lastBookMeta, state.lastRealtimeQuote);
    var nowMs = state.lastWsBookAt;
    if (nowMs - state.lastWsAnalysisAt < WS_ANALYSIS_MIN_MS) return;
    state.lastWsAnalysisAt = nowMs;
    if (!state.lastWsBook.asks.length && !state.lastWsBook.bids.length) return;
    var quote = state.lastRealtimeQuote && state.lastRealtimeQuote.code === state.code ? state.lastRealtimeQuote : null;
    if (wallEvidenceReady(quote)) checkWallBreakthrough(container, state.lastWsBook, quote);
    else { state.trackedWall = null; state.wallTrack = null; state.bidWallTrack = null; }
    updateHud(container, state.lastWsBook, wallEvidenceReady(quote) ? state.lastStrength : null, quote, state.lastRealStrength);
    updateBreakoutNote(container, state.lastWsBook, quote);
    renderAbnormalBadges(container, state.lastWsBook, quote);
  }

  // ---- 잔량 실루엣(2026-10-05 사용자 요청) ----
  // 기존 막대는 그대로 두고, 각 막대 끝점을 직선으로 이은 빛나는 선(매수 빨강·매도 파랑)을 얹는다.
  // 매물대(벽)로 잡힌 호가(findWallCandidate 기준)는 막대·가격을 주황으로 바꾸고 선 위에 점을 찍는다.
  // 막대 DOM 위치를 그대로 읽어 그리므로 실시간 갱신 뒤에도 같은 함수를 부르면 된다.
  // 벽 호가 판정: 단일 벽(findWallCandidate) + 큰 잔량이 여러 칸 몰린 구간(최대치의 80% 이상이고
  // 평균의 1.25배 이상). 두껍게 몰린 매물대는 평균이 같이 올라가 단일 벽 판정에 안 걸리기 때문.
  // 증시검색 차트가 계산한 핵심 매물대(window.__ssVolumeProfile의 core 구간, stock-search.js)가 있으면
  // 그 가격대에 놓인 호가만 주황으로 표시한다(호가창·차트·매물대 연동). 핵심 매물대가 없는 화면에서는
  // 아래 잔량 벽 판정을 그대로 쓴다.
  function hasVolumeProfile() {
    var vp = global.__ssVolumeProfile;
    return !!(vp && vp.bins && vp.code === state.code);
  }

  function inHotVolumeZone(price) {
    var vp = global.__ssVolumeProfile;
    if (!hasVolumeProfile() || price == null) return false;
    for (var i = 0; i < vp.bins.length; i++) {
      var bin = vp.bins[i];
      if (price >= bin.low && price < bin.high) return !!bin.core;
    }
    return false;
  }

  function findWallLevels(rows) {
    var set = {};
    if (!rows || rows.length < 1) return set;
    if (hasVolumeProfile()) {
      rows.forEach(function (r, i) { if (inHotVolumeZone(r.price)) set[i + 1] = true; });
      // 핵심 매물대가 현재 호가 범위 밖이면 주황이 하나도 안 남으므로(2026-10-06 "주황색이 안 나와"),
      // 같은 편에서 가장 두꺼운 잔량 벽(평균 1.8배 이상) 하나는 항상 함께 표시한다.
      var wall = rows.length >= 3 ? findWallCandidate(rows) : null;
      if (wall) set[rows.indexOf(wall) + 1] = true;
      return set;
    }
    if (rows.length < 3) return set;
    var cand = findWallCandidate(rows);
    if (cand) set[rows.indexOf(cand) + 1] = true;
    var max = 0, sum = 0;
    rows.forEach(function (r) { sum += r.qty; if (r.qty > max) max = r.qty; });
    var avg = sum / rows.length;
    rows.forEach(function (r, i) {
      if (max > 0 && r.qty >= max * 0.8 && r.qty >= avg * 1.25) set[i + 1] = true;
    });
    return set;
  }

  function silLayer(table, cls) {
    var svg = table.querySelector('.' + cls);
    if (!svg) {
      svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      svg.setAttribute('class', 'ob-sil ' + cls);
      svg.setAttribute('aria-hidden', 'true');
      table.appendChild(svg);
    }
    return svg;
  }

  // wallsOverride({ask:{level:true},bid:{...}})가 있으면 그 벽 판정을 쓴다(미국 호가창이 같은 그림을 재사용). 이때는 국내 재그리기 상태를 건드리지 않는다.
  function drawSilhouette(board, asks, bids, wallsOverride) {
    if (state.merged && board && board.id === 'obBoard') return;   // 막대와 같은 값을 숫자 위에 겹쳐 그리므로 합친 보기에서는 뺀다.
    var table = board && board.querySelector('.ob-table-pairs');
    if (!table) return;
    var lineSvg = silLayer(table, 'ob-sil-under');
    var dotSvg = silLayer(table, 'ob-sil-over');
    if (!wallsOverride) state.lastSil = { board: board, asks: asks, bids: bids };
    var tr = table.getBoundingClientRect();
    [lineSvg, dotSvg].forEach(function (el) {
      el.setAttribute('width', tr.width);
      el.setAttribute('height', tr.height);
    });
    var walls = wallsOverride || { ask: findWallLevels(asks), bid: findWallLevels(bids) };
    var lines = '', dots = '';
    ['bid', 'ask'].forEach(function (side) {
      var items = [];
      table.querySelectorAll('.ob-row-' + side + ':not([hidden])').forEach(function (row) {
        var level = Number(row.getAttribute('data-level'));
        var odd = !!walls[side][level];
        row.classList.toggle('ob-row-odd', odd);
        var bar = row.querySelector('.ob-bar-wrap > span');
        if (!bar) return;
        items.push({ br: bar.getBoundingClientRect(), rr: row.getBoundingClientRect(), odd: odd });
      });
      // 막대가 어느 쪽에 붙어 자라는지는 화면 배치(CSS)에 따라 다르다. 같은 쪽 막대들의 왼쪽·오른쪽 끝을 비교해
      // 모두 같은 쪽 끝이면 그쪽이 고정된 뿌리이고 반대쪽 끝이 잔량 끝점이다(2026-10-22: 뿌리를 이어 선이 세로로 곧게 나오던 문제).
      var anchorRight = side === 'ask';   // 판단할 수 없을 때(막대가 하나뿐 등)의 기본값
      if (items.length > 1) {
        var lefts = items.map(function (it) { return it.br.left; }), rights = items.map(function (it) { return it.br.right; });
        var spread = function (arr) { return Math.max.apply(null, arr) - Math.min.apply(null, arr); };
        var sl = spread(lefts), sr = spread(rights);
        if (sr < 1.5 && sl >= 1.5) anchorRight = true;
        else if (sl < 1.5 && sr >= 1.5) anchorRight = false;
      }
      var pts = [];
      items.forEach(function (it) {
        // 선이 막대 바로 바깥에 놓이도록 2px 밀어 막대·글자 뒤로 숨지 않게 한다
        var x = (anchorRight ? it.br.left - 2 : it.br.right + 2) - tr.left;
        var y = it.rr.top + it.rr.height / 2 - tr.top;
        pts.push([x, y]);
        // 막대 끝점마다 빛나는 작은 점(매수 빨강·매도 파랑), 매물대 호가는 주황 큰 점
        // 2026-12-20 사용자: 번개 모양(빛나는 선+끝점마다 점) 대신 옅은 화살표 선. 매물대 호가 주황 점만 남긴다.
        if (it.odd) dots += '<circle cx="' + x.toFixed(1) + '" cy="' + y.toFixed(1) + '" r="4" class="ob-sil-dot"/>';
      });
      // 화살표는 현재가에서 멀어지는 쪽 끝에 둔다(매도는 화면 위쪽이 먼 호가라 순서를 뒤집는다).
      if (side === 'ask') pts.reverse();
      if (pts.length > 1) {
        lines += '<polyline class="ob-sil-line ob-sil-' + side + '" marker-end="url(#obSilArrow-' + side + ')" points="'
          + pts.map(function (p) { return p[0].toFixed(1) + ',' + p[1].toFixed(1); }).join(' ') + '"/>';
      }
    });
    lineSvg.innerHTML = '<defs>' + ['bid', 'ask'].map(function (side) {
      return '<marker id="obSilArrow-' + side + '" class="ob-sil-arrow ob-sil-arrow-' + side + '" viewBox="0 0 10 10" refX="6" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M1 1 L8 5 L1 9"/></marker>';
    }).join('') + '</defs>' + lines;
    dotSvg.innerHTML = dots;
  }

  global.addEventListener('ss-volume-profile', function () {
    var last = state.lastSil;
    if (last && last.board && document.body.contains(last.board)) drawSilhouette(last.board, last.asks, last.bids);
  });

  function tick(container) {
    var code = state.code;
    if (!code) return;
    // 호가(order-book)와 시세(quote)는 서로 다른 소스라 하나만 실패할 수 있다 - 특히 시세만
    // 실패해도 호가 사다리/3D 누적은 계속돼야 하므로(recordSnapshot의 기준가 이어받기가
    // 뜻이 있으려면) 각각 독립적으로 실패를 흡수하고, 정작 중요한 호가만 없을 때만 에러로 취급.
    Promise.all([
      OrderBook.fetchOrderBook(code),
      OrderBook.fetchQuote(code).catch(function () { return null; })
    ])
      .then(function (results) {
        if (state.code !== code) return; // 응답 오는 사이 다른 종목을 골랐으면 무시(레이스 방지)
        var book = results[0];
        state.overtime=book ? {
          ask:book.overtimeAskQty,bid:book.overtimeBidQty,
          checkedAt:book.checkedAt || null,at:Date.now(),source:book.source || '미확인'
        } : null;
        var quote = results[1];
        observeQuotePrice(quote);
        refreshRegularReference(code);
        if (quote && quote.marketCap > 0) state.marketCap = quote.marketCap;
        // REST 시세가 WebSocket 체결가보다 늦게 도착하면 호가창이 다시 예전 가격으로
        // 돌아가 차트와 벌어진다. 최근 체결가가 있으면 이번 폴링 렌더에도 같은 값을 쓴다.
        if (state.lastRealtimeQuote && state.lastRealtimeQuote.code === code
            && Date.now() - state.lastRealtimeAt < 10000) {
          quote = state.lastRealtimeQuote;
        }
        if (book) recordTrade(book);
        // WS 호가가 방금 왔으면 2초 전 스냅샷인 REST 호가 대신 그걸로 분석·렌더한다(깜빡임·지연 방지).
        if (book && state.lastWsBook && Date.now() - state.lastWsBookAt < WS_BOOK_FRESH_MS
            && state.lastWsBook.asks.length && state.lastWsBook.bids.length) {
          book = Object.assign({}, book, { asks: state.lastWsBook.asks, bids: state.lastWsBook.bids, source: 'KIS WebSocket' });
        }
        if (book && (book.asks.length || book.bids.length)) {
          if (book.expected) {
            var expected = normalizeExpected(book.expected);
            state.lastExpected = expected ? { value: expected, at: Date.now() } : null;
          }
          state.lastBookMeta = book.source === 'KIS WebSocket'
            ? { source: 'KIS WebSocket', ws: true, at: state.lastWsBookAt, market: 'KRX+NXT 통합' }
            : { source: book.source || '미확인', ws: false, at: Date.now(), checkedAt: book.checkedAt || null, market: '시장 구분 미확인', stexTp: book.stexTp || null };
          recordSnapshot(book, quote);
          // 시간외 잔량(HTS 호가창 맨 아래 줄)은 REST 호가에만 있다. WS 호가가 이어서 분석해도 쓰도록 마지막 값을 둔다.
          // 강도 계산은 checkWallBreakthrough가 trackedWall을 초기화(돌파 시 null)하기 전에
          // 먼저 계산해야 "돌파 직전 100에 가까운 강도"가 자연스럽게 찍힌다.
          var strength = computeExecutionStrength();
          state.lastStrength = strength;
          state.lastRealStrength = book.strength || null;
          if (wallEvidenceReady(quote)) checkWallBreakthrough(container, book, quote);
          else { state.trackedWall = null; state.wallTrack = null; state.bidWallTrack = null; }
          // 2026-08-05: 키움 ka10046(체결강도추이시간별)이 진짜 체결강도(book.strength, 틱
          // 기준)를 주면 그걸 우선 쓰고, 장 시간 외라 비어있으면(정상) 기존 매도벽 소진
          // 근사치(strength)로 폴백한다 - updateHud 참고.
          updateHud(container, book, wallEvidenceReady(quote) ? strength : null, quote, book.strength);
          updateBreakoutNote(container, book, quote);
          renderAbnormalBadges(container, book, quote);
        }
        renderBoard(container, book, quote);
        renderBookProvenance(container, state.lastBookMeta, quote);
        // 새 이벤트가 없어도 상대시간(예: 10초 전)이 폴링 주기마다 계속 갱신되도록 한다.
        renderMilestoneLog(container);
      })
      .catch(function () {
        if (state.code !== code) return;
        var board = container.querySelector('#obBoard');
        if (board && (state.onSummary || !board.querySelector('.ob-table'))) {
          setBookHint(board,'호가를 불러오지 못했습니다. 다음 갱신에 자동으로 재시도합니다.');
        }
      });
  }

  function recordSnapshot(book, quote) {
    // quote 조회가 이번 틱에 실패했으면(호가는 왔는데 시세만 실패) 직전 기준가를 그대로
    // 이어받는다 - 기준가가 갑자기 사라져서 X축(현재가 대비 가격차)이 튀는 걸 방지.
    var base = (quote && quote.price != null) ? Number(quote.price) : state.lastBase;
    if (base != null) state.lastBase = base;
    state.history.push({ t: Date.now(), base: base, asks: book.asks, bids: book.bids });
    if (state.history.length > HISTORY_MAX) state.history.shift();
  }

  // ---- 최근 체결(KIS FHKST01010300 / 키움 ka10003 폴백) ----
  // 이 TR은 호출 시점의 마지막 체결 1건만 돌려주는 스냅샷이라(order_book.py 주석 참고),
  // 2초 폴링마다 값을 누적해서 리스트를 만든다 - 직전 스냅샷과 시간/가격/수량이 모두
  // 같으면 그 사이 새 체결이 없었다는 뜻이라 중복으로 넣지 않는다.
  function recordTrade(book) {
    var t = book && book.trade;
    if (!t || t.price == null || !t.qty) return;
    observePricePrint(Object.assign({},t,{date:t.date || kstDay(Date.now()),observedAt:Date.now()}), 'REST', Date.now());
    var last = state.trades[0];
    if (last && String(t.time || '') < String(last.time || '')) state.trades = [];
    last = state.trades[0];
    if (last && last.time === t.time && last.price === t.price && last.qty === t.qty) return;
    state.trades.unshift({ time: t.time, price: t.price, qty: t.qty, up: t.up, down: t.down, date: t.date || kstDay(Date.now()), observedAt: Date.now() });
    if (state.trades.length > TRADE_LIST_MAX) state.trades.length = TRADE_LIST_MAX;
  }

  function liveScope_() {
    var latest = state.liveTrades && state.liveTrades[0];
    return latest && latest.scope ? latest.scope : 'AL';
  }

  function recordLiveTrade(trade) {
    var price = Number(trade.price), qty = Number(trade.qty);
    if (!(price > 0 && qty > 0) || !/^\d{6}$/.test(String(trade.time || ''))) return;
    var source = trade.directionSource === 'provider' || trade.directionSource === 'estimate' ? trade.directionSource : 'unknown';
    var date = /^\d{8}$/.test(String(trade.date || '')) ? String(trade.date) : null;
    if (date && state.lastLiveTradeDate && date < state.lastLiveTradeDate) return;
    if (date && state.lastLiveTradeDate && date !== state.lastLiveTradeDate) { state.liveTrades = []; resetFlow(); }
    if (date) state.lastLiveTradeDate = date;
    // KIS에는 개별 이벤트 ID가 없다. 동일 시각·가격·수량의 별개 체결을
    // 지우지 않도록 실시간 틱에는 값 기반 중복 제거를 적용하지 않는다.
    state.liveTrades.unshift({
      time: String(trade.time), price: price, qty: qty,
      date: date,
      direction: source !== 'unknown' && (trade.direction === 'buy' || trade.direction === 'sell') ? trade.direction : 'unknown',
      directionSource: source,
      market: trade.market || '',
      // 키움 등록 범위(AL 통합·KRX 단독·NX). 범위 표기 없는 이전 서버 응답은 기존처럼 통합으로 본다.
      scope: /^(AL|KRX|NX)$/.test(String(trade.scope || '')) ? String(trade.scope) : 'AL'
    });
    state.liveTrades[0].observedAt = Date.now();
    observePricePrint(state.liveTrades[0], '실시간', Date.now());
    observeFlow(state.liveTrades[0]);
    if (state.liveTrades.length > TRADE_LIST_MAX) state.liveTrades.length = TRADE_LIST_MAX;
  }

  function scheduleTradeRender(container) {
    if (state.tradeRenderTimer) return;
    var generation = state.realtimeGeneration;
    state.tradeRenderTimer = setTimeout(function () {
      state.tradeRenderTimer = null;
      if (generation !== state.realtimeGeneration) return;
      var board = container.querySelector('#obBoard');
      var section = board && board.querySelector('.ob-trades');
      if (section) section.outerHTML = buildTradesHtml();
    }, 100);
  }

  // ---- 매도벽 돌파 감지("게임처럼 뚫는 느낌", 2026-07-27 사용자 요청) ----
  // 다른 매도호가 평균보다 눈에 띄게 잔량이 많은 한 단계를 "벽"으로 찍어두고, 그 잔량이
  // 거의 다 소진되거나(체결로 흡수) 아예 사라지면(현재가가 그 가격대를 완전히 지나감)
  // "돌파"로 판정한다 - 한 번에 벽 하나만 추적(요청 확인).
  function findWallCandidate(asks) {
    if (asks.length < 3) return null;
    var best = null;
    asks.forEach(function (r) {
      var others = asks.filter(function (o) { return o !== r; });
      var avgOthers = others.reduce(function (s, o) { return s + o.qty; }, 0) / others.length;
      if (avgOthers > 0 && r.qty >= avgOthers * WALL_RATIO && (!best || r.qty > best.qty)) {
        best = r;
      }
    });
    return best;
  }

  // ---- 비정상 매물대 배지(2026-09-21 사용자 요청: "급등 종목은 호가창이 비정상적이지?
  // 비정상적인 매물대 표시해줘") ----
  // findWallCandidate와 같은 "나머지 평균 대비 배수" 판정을 매도/매수 양쪽에 재사용하고,
  // 총잔량 쏠림까지 더해 매 틱 스냅샷만으로 배지 문구를 만든다. 상태를 갖지 않는 순수 계산이라
  // trackedWall(단일 매도벽 돌파 상태머신)과 달리 종목을 바꿔도 별도 리셋이 필요 없다.
  // 보이는 호가 단계(최대 10)에서 THIN_ORDER_KRW를 시장가로 소화할 때 몇 호가를 넘어가는지 센다.
  // moved = 최우선호가를 전부 소진한 뒤 넘어가는 호가 수(0이면 1호가 안에서 끝남). full=false면 보이는 호가를 다 써도 남음.
  function sweepOrderAmount(rows, asc, budget) {
    if (budget == null) budget = THIN_ORDER_KRW;
    var levels = rows.filter(r => r.price > 0 && Number.isInteger(r.qty) && r.qty > 0)
      .sort((a,b) => asc ? a.price-b.price : b.price-a.price).slice(0,10);
    if (!levels.length || !Number.isSafeInteger(budget) || budget < 1) return null;
    var left = budget, qty = 0, moved = 0, last = null;
    for (var row of levels) {
      var take = Math.min(row.qty, Math.floor(left / row.price));
      if (!take) break;
      qty += take;
      left -= take * row.price;
      last = row.price;
      if (take < row.qty) break;
      moved++;
    }
    return { qty, moved, last, left, average: qty ? (budget-left)/qty : null,
      full: moved < levels.length || left === 0, levels: levels.length,
      best: levels[0].price, first: levels[0].price * levels[0].qty };
  }

  function thinBookBadges(book, krw) {
    var out = [];
    if (!krw) return out;
    [{ side: 'ask', label: '매도', rows: book.asks || [], asc: true }, { side: 'bid', label: '매수', rows: book.bids || [], asc: false }].forEach(function (g) {
      var r = sweepOrderAmount(g.rows, g.asc);
      if (!r || r.moved < 1) return;
      var man = function (v) { return v < 10000 ? '1만원 미만' : Math.round(v / 10000).toLocaleString('ko-KR') + '만원'; };
      out.push({ cls: g.side + ' thin', text: g.label + ' · 5천만원 가상 주문 ' + r.moved + (r.full ? '' : '+') + '단계 소진\n1호가 ' + man(r.first) });
    });
    return out;
  }

  function computeAbnormalSignals(book, quote, opts) {
    var asks = book.asks || [], bids = book.bids || [];
    var badges = [];
    var currentPrice = (quote && typeof quote.price === 'number') ? quote.price : null;
    var totalAsk = asks.reduce(function (s, r) { return s + r.qty; }, 0);
    var totalBid = bids.reduce(function (s, r) { return s + r.qty; }, 0);
    var signalSide = null;   // 호가 역상 또는 대량 물량이 잡힌 쪽 - 일봉 신뢰도 줄을 붙일지 정한다
    if (totalBid > 0 && totalAsk > 0) {
      // 2026-11-27 사용자 요청(호가 역상): 매도잔량이 많으면 오르고 매수잔량이 많으면 내린다 - 호가를 움직이는 건
      // 대량 주문을 넣을 수 있는 쪽이라는 관점. 합산 2배 이상 차이면 표시한다(검증 전 참고 신호이며 주문과 연결하지 않는다).
      if (totalBid >= totalAsk * IMBALANCE_RATIO) {
        badges.push({ cls: 'bid', text: '매수잔량 우위 · 매도의 ' + (totalBid / totalAsk).toFixed(1) + '배\n호가 역상 가설 · 방향 미검증' });
        signalSide = 'bid';
      } else if (totalAsk >= totalBid * IMBALANCE_RATIO) {
        badges.push({ cls: 'ask', text: '매도잔량 우위 · 매수의 ' + (totalAsk / totalBid).toFixed(1) + '배\n호가 역상 가설 · 방향 미검증' });
        signalSide = 'ask';
      }
    } else if (totalBid > 0 && totalAsk === 0) {
      badges.push({ cls: 'bid', text: '⚠️ 매도호가 관측량 없음 · 매수잔량만 존재' });
    } else if (totalAsk > 0 && totalBid === 0) {
      badges.push({ cls: 'ask', text: '⚠️ 매수호가 관측량 없음 · 매도잔량만 존재' });
    }
    [{ side: 'ask', rows: asks, label: '매도' }, { side: 'bid', rows: bids, label: '매수' }].forEach(function (group) {
      var candidate = findWallCandidate(group.rows);
      if (!candidate) return;
      var others = group.rows.filter(function (o) { return o !== candidate; });
      var avgOthers = others.reduce(function (s, o) { return s + o.qty; }, 0) / others.length;
      var priceLabel = Math.round(candidate.price).toLocaleString('ko-KR');
      var ratioText = (candidate.qty / avgOthers).toFixed(1) + '배';
      var distPct = currentPrice ? Math.abs(candidate.price - currentPrice) / currentPrice * 100 : null;
      // 2026-10-23 사용자 요청: 이모지 없이 두 줄로 간결하게. 1줄 '매도벽 44,300원', 2줄 '평균 2.8배 · 현가 +0.3%'(부호는 현재가 대비 위/아래).
      var signed = distPct === null ? '' : (candidate.price >= currentPrice ? '+' : '-');
      if (distPct !== null && distPct >= DISTANT_WALL_PCT) {
        badges.push({
          cls: group.side + ' suspect',
          text: group.label + '벽 ' + priceLabel + '원 · 원거리 잔량\n평균 ' + ratioText + ' · 현가 ' + signed + distPct.toFixed(0) + '%',
        });
      } else {
        badges.push({
          cls: group.side,
          text: group.label + '벽 ' + priceLabel + '원\n평균 ' + ratioText
            + (distPct !== null ? ' · 현가 ' + signed + distPct.toFixed(1) + '%' : ''),
        });
      }
    });
    var qtyText = function (q) { return q >= 10000 ? (q / 10000).toFixed(q % 10000 ? 1 : 0).replace(/\.0$/, '') + '만주' : q.toLocaleString('ko-KR') + '주'; };
    [{ side: 'ask', rows: asks, label: '매도' }, { side: 'bid', rows: bids, label: '매수' }].forEach(function (g) {
      var big = g.rows.reduce(function (best, r) { return r.qty >= BIG_LEVEL_QTY && (!best || r.qty > best.qty) ? r : best; }, null);
      if (!big) return;
      var dist = currentPrice ? (big.price - currentPrice) / currentPrice * 100 : null;
      badges.push({ cls: g.side + ' big', text: '대량 물량 · ' + g.label + ' ' + Math.round(big.price).toLocaleString('ko-KR') + '원 ' + qtyText(big.qty)
        + (dist === null ? '' : '\n현가 ' + (dist >= 0 ? '+' : '') + dist.toFixed(1) + '%') });
      if (!signalSide) signalSide = g.side;
    });
    // 시간외 잔량 판별(2026-11-27 사용자 기준, 키움 HTS): 시간외 물량이 왼쪽(매도)에 있으면 허매수, 오른쪽(매수)에 있으면 진매수.
    var ot = state.overtime;
    if (ot && (ot.ask || 0) + (ot.bid || 0) > 0) {
      var oa = ot.ask || 0, ob = ot.bid || 0, fmtQ = function (q) { return Math.round(q).toLocaleString('ko-KR'); };
      if (ob >= oa * IMBALANCE_RATIO) badges.push({ cls: 'bid ot', text: '시간외 잔량 · 오른쪽(매수) 우위\n매수 ' + fmtQ(ob) + ' · 매도 ' + fmtQ(oa) });
      else if (oa >= ob * IMBALANCE_RATIO) badges.push({ cls: 'ask ot', text: '시간외 잔량 · 왼쪽(매도) 우위\n매도 ' + fmtQ(oa) + ' · 매수 ' + fmtQ(ob) });
    }
    var ctx = signalSide ? dailyContext(currentPrice) : null;
    if (ctx && (ctx.highBreak || ctx.accumulation)) {

      badges.push({ cls: 'ctx', text: '일봉 관측' + '\n' + [ctx.highBreak ? '전고 돌파' : '', ctx.accumulation ? '저가권 대량 거래(기존 기준)' : ''].filter(Boolean).join(' · ') });
    }
    return badges.concat(thinBookBadges(book, !(opts && opts.krw === false)));
  }

  // 일봉 맥락(2026-11-27 사용자 요청): 호가 신호가 잡혔을 때 전고를 이미 뚫었는지, 최근에 매집봉이 있었는지를 덧붙인다.
  // 전고 = 오늘 봉을 뺀 최근 120거래일 고가. 매집봉은 차트와 같은 NineChartCore.accumulationBars(최근 20봉 안)를 재사용한다.
  // 일봉은 호가 요약이 이미 받은 시계열이라 추가 요청이 없고, 정적인 값(전고·매집봉)은 요약 객체에 한 번만 계산해 둔다.
  function dailyContext(price) {
    var sm = state.summary, bars = sm && sm.daily;
    if (!bars || bars.length < 30) return null;
    if (!sm.ctxCache) {
      var past = bars.slice(0, -1), win = past.slice(-120), high = -Infinity;
      win.forEach(function (b) { var h = Number(b.high); if (h > high) high = h; });
      var accumulation = false;
      try {
        var core = global.NineChartCore, first = bars.length - 20;
        accumulation = !!(core && core.accumulationBars && core.accumulationBars(bars).some(function (hit) { return hit.index >= first; }));
      } catch (e) { accumulation = false; }
      sm.ctxCache = { priorHigh: isFinite(high) ? high : null, accumulation: accumulation };
    }
    var p = Number(price);
    return { highBreak: sm.ctxCache.priorHigh != null && p > sm.ctxCache.priorHigh, accumulation: sm.ctxCache.accumulation, priorHigh: sm.ctxCache.priorHigh };
  }

  // ---- 호가 두께(2026-11-27 사용자 제안: 「주가를 1% 움직이는 데 얼마가 필요한가」) ----
  // 상단 1% 매도잔량 금액 / 최근 1분 매수주도 체결대금 = 매도호가 깊이비율(하단 매수는 반대로 매도주도 체결대금).
  // 연구용 가설이며 실데이터 검증 전이다. 매수 신호·주문과 연결하지 않고, 같은 시간대 과거 호가 깊이와의 비교도 아직 없다.
  // One bucket per exchange second, independent of the twenty display prints.
  var flow = new Map(), flowKey = '', flowStart = 0;
  var previousTop=null, topChange=null, flowBooks=new Map();
  function resetFlow() { flowBooks.clear(); previousTop=null; topChange=null; flow.clear(); flowKey = ''; flowStart = 0; }
  function kstDay(now) { return new Date(now + 32400000).toISOString().slice(0,10).replace(/-/g,''); }
  function tradeTimestamp(day,tm) {
    return /^\d{6}$/.test(tm) ? Date.parse(day.slice(0,4)+'-'+day.slice(4,6)+'-'+day.slice(6)+'T'+tm.slice(0,2)+':'+tm.slice(2,4)+':'+tm.slice(4)+'+09:00') : NaN;
  }
  function observeFlow(t) {
    var now = Date.now(), day = kstDay(now), tm = t.time;
    if (t.date && t.date !== day) return;
    var at = tradeTimestamp(day,tm);
    if (!Number.isFinite(at) || at > now || now-at >= 300000) return;
    // 키움 0B는 종목코드+_AL(KRX+NXT 통합)로 등록되고 틱마다 거래소 값이 바뀔 수 있어 등록 범위 하나로 묶는다.
    // _AL 등록이 거절돼 접미사 없이 재등록되면 범위가 KRX라 통합 흐름과 섞지 않는다(2026-12-08).
    var key = [state.code,day,state.liveTradeProvider,state.liveTradeProvider==='Kiwoom' ? (t.scope || 'AL') : t.market].join('/');
    if (flowKey !== key) { flow.clear(); flowBooks.clear(); flowKey = key; flowStart = now; }
    for (var sec of flow.keys()) if (now-sec >= 300000) flow.delete(sec);
    var bucket = flow.get(at) || {count:0,qty:0,value:0,buy:0,sell:0,unknown:0,buyQty:0,sellQty:0,unknownQty:0,estimated:0};
    bucket.count++; bucket.qty += t.qty; bucket.value += t.qty*t.price;
    bucket[t.direction] += t.qty*t.price; bucket[t.direction+'Qty'] += t.qty;
    if (t.directionSource === 'estimate') bucket.estimated++;
    flow.set(at,bucket);
  }
  // Best-price event imbalance, between consecutive received consolidated snapshots.
  function observeTop(book,at) {
    var ask=observed(book.asks,true)[0], bid=observed(book.bids,false)[0];
    var last=previousTop;
    previousTop=ask && bid ? {ask,bid,at,day:kstDay(at),code:state.code} : null;
    topChange=null;
    if (previousTop) {
      if (last && (last.day!==previousTop.day || last.code!==state.code || at-last.at>WS_BOOK_FRESH_MS)) flowBooks.clear();
      flowBooks.set(Math.floor(at/1000)*1000,{at:at,ask:Object.assign({},ask),bid:Object.assign({},bid)});
      for(var stamp of flowBooks.keys()) if(at-stamp>65000) flowBooks.delete(stamp);
    } else flowBooks.clear();
    if (!last || !previousTop || last.day!==previousTop.day || last.code!==state.code || at-last.at>WS_BOOK_FRESH_MS) return;
    var demand=(bid.price>=last.bid.price ? bid.qty : 0)-(bid.price<=last.bid.price ? last.bid.qty : 0);
    var supply=(ask.price<=last.ask.price ? ask.qty : 0)-(ask.price>=last.ask.price ? last.ask.qty : 0);
    topChange={at, imbalance:demand-supply, midMove:(bid.price+ask.price-last.bid.price-last.ask.price)/2};
  }
  function flowWindow(seconds, now) {
    if (flowKey && flowKey.split('/')[1] !== kstDay(now)) return null;
    var result = null;
    flow.forEach(function(bucket, at) {
      if (at > now || now-at >= seconds*1000) return;
      if (!result) result = {};
      Object.keys(bucket).forEach(k => { result[k] = (result[k] || 0)+bucket[k]; });
    });
    return result;
  }
  function fmt(n) { return n == null ? '미확인' : n.toLocaleString('ko-KR',{maximumFractionDigits:2}); }
  function observed(rows, asc) {
    return (rows || []).filter(r => r.price > 0 && Number.isInteger(r.qty) && r.qty >= 0)
      .sort((a,b) => asc ? a.price-b.price : b.price-a.price).slice(0,10);
  }
  function depth(rows) {
    return rows.reduce((sum,r) => ({qty:sum.qty+r.qty,value:sum.value+r.price*r.qty}),{qty:0,value:0});
  }
  function pricePrintAt(t,now) {
    if (!t) return NaN;
    if (t.observedAt && (now<t.observedAt || kstDay(t.observedAt)!==kstDay(now))) return NaN;
    var day = /^\d{8}$/.test(String(t.date || '')) ? String(t.date) : kstDay(now);
    var tm = String(t.time || '').replace(/:/g,'');
    var at = tradeTimestamp(day,tm);
    // Missing broker dates are inferred only for recent prints; never change the original date field.
    var dated = /^\d{8}$/.test(String(t.date || ''));
    return Number.isFinite(at) && at <= now && (dated || now-at < 300000) ? at : NaN;
  }
  function priceSessionKey(now) {
    var session = global.MarketHours && global.MarketHours.krCash(new Date(now));
    return session ? [state.code,kstDay(now),session.phase].join('/') : '';
  }
  function observePricePrint(t,source,now) {
    var at=pricePrintAt(t,now), price=t && Number(t.price), key=priceSessionKey(now);
    var hours=global.MarketHours;
    if (!key || !Number.isFinite(at) || !(price>0) || !Number.isFinite(price)) return;
    var current=hours.krCash(new Date(now)), actual=hours.krCash(new Date(at));
    if ((current.phase==='closed' && !current.nxtOpen) || current.phase!==actual.phase) return;
    var prices=state.sessionPrices;
    if (!prices || prices.key!==key) prices=state.sessionPrices={key:key,first:null,last:null,count:0,points:[]};
    if (prices.last && (at<prices.last.at || (at===prices.last.at && price===prices.last.price))) return;
    var point={at:at,price:price,source:source};
    if (!prices.first) prices.first=point;
    prices.last=point; prices.count++;
    // 최근 흐름용 초 단위 가격 기록(같은 초는 마지막 값으로 덮어씀, 20분 보관).
    var points=prices.points, tail=points[points.length-1];
    if (tail && Math.floor(tail.at/1000)===Math.floor(at/1000)) points[points.length-1]=point;
    else points.push(point);
    while (points.length && at-points[0].at>TREND_KEEP_MS) points.shift();
  }

  // ---- 정규장 전체 흐름(2026-12-08 사용자 요청: 1초마다 보합/하락이 바뀌지 않게) ----
  // 화면을 연 뒤 첫 가격 대비 등락은 한두 호가 움직임에도 부호가 바뀐다. 대신
  // (1) 당일 시가 대비·당일 고저 범위 안의 위치, (2) 최근 5분의 방향과 고점·저점 구조를 보여 준다.
  // 보합 범위는 고정 %가 아니라 그 종목의 호가 단위와 최근 1분 등락폭으로 정하고,
  // 바뀐 방향은 일정 시간 유지돼야 표시를 바꾼다.
  function bookTickSize(book) {
    var tick=Infinity;
    [observed(book && book.asks,true), observed(book && book.bids,false)].forEach(function (rows) {
      for (var i=1;i<rows.length;i++) {
        var gap=Math.abs(rows[i].price-rows[i-1].price);
        if (gap>0 && gap<tick) tick=gap;
      }
    });
    return Number.isFinite(tick) ? tick : null;
  }
  function recentTrend(prices, now, tick) {
    var pts=(prices.points || []).filter(function (p) {return p.at<=now && now-p.at<=TREND_WINDOW_MS;});
    if (pts.length<2 || pts[pts.length-1].at-pts[0].at<60000) return {pending:true};
    var start=pts[0].at, bars=[];
    pts.forEach(function (p) {
      var i=Math.floor((p.at-start)/60000), bar=bars[i];
      if (!bar) bars[i]={high:p.price,low:p.price};
      else {bar.high=Math.max(bar.high,p.price);bar.low=Math.min(bar.low,p.price);}
    });
    bars=bars.filter(Boolean);
    var ranges=bars.map(function (b) {return b.high-b.low;}).sort(function (a,b) {return a-b;});
    var typical=ranges[Math.floor(ranges.length/2)];
    var first=pts[0].price, last=pts[pts.length-1].price, diff=last-first;
    var band=Math.max((tick || 0)*2, typical/2);
    var dir=diff>band ? 'up' : diff<-band ? 'down' : 'flat';
    var structure='';
    if (bars.length>=3) {
      var part=Math.max(1,Math.floor(bars.length/3)), early=bars.slice(0,part), late=bars.slice(-part);
      var hi=function (rows) {return Math.max.apply(null,rows.map(function (b) {return b.high;}));};
      var lo=function (rows) {return Math.min.apply(null,rows.map(function (b) {return b.low;}));};
      if (hi(late)>hi(early) && lo(late)>lo(early)) structure='고점·저점 높임';
      else if (hi(late)<hi(early) && lo(late)<lo(early)) structure='고점·저점 낮춤';
      else structure='같은 범위 등락';
    }
    return {dir:dir, rate:(last/first-1)*100, minutes:Math.max(1,Math.round((pts[pts.length-1].at-start)/60000)), structure:structure};
  }
  // 새 방향이 TREND_HOLD_MS 동안 이어져야 표시를 바꾼다(한두 호가 흔들림에 깜빡이지 않게).
  function stableTrendDir(prices, dir, now) {
    if (!prices.shownDir) {prices.shownDir=dir;prices.pendingDir=null;return dir;}
    if (dir===prices.shownDir) {prices.pendingDir=null;return dir;}
    if (prices.pendingDir!==dir) {prices.pendingDir=dir;prices.pendingSince=now;}
    else if (now-prices.pendingSince>=TREND_HOLD_MS) {prices.shownDir=dir;prices.pendingDir=null;}
    return prices.shownDir;
  }
  // 2026-12-10 사용자 지적: 갭상승 뒤 밀린 종목(전일 대비 +5.48%, 시가 대비 -4.55%)에 '당일 범위 하단'과
  // 파란 강한 하락 화살표만 보여 머리말 등락률과 반대로 읽혔다. 머리말과 같은 실시간 전일 대비 등락률을
  // 앞에 적고, 갭 이후 되돌림을 이름 붙이며, 당일 기준 강한 흐름은 전일 대비와 같은 방향일 때만 표시한다.
  function prevCloseRate() {
    var q=state.lastRealtimeQuote, rate=q && !q.delayed && (!q.code || q.code===state.code) ? Number(q.changeRate) : NaN;
    return Number.isFinite(rate) ? rate : null;
  }
  function todayStats(now, price) {
    var sm=state.summary, today=kstDay(now);
    if (!sm || String(sm.date || '').replace(/-/g,'')!==today) return null;
    var open=Number(sm.open), high=Number(sm.high), low=Number(sm.low), prev=prevCloseRate();
    var prevClose=prev!=null && prev>-100 ? price/(1+prev/100) : null, gap='';
    if (open>0 && prevClose>0) {
      if (open>prevClose && price<open) gap=price>prevClose ? '갭상승 후 밀림' : '갭상승분 반납';
      else if (open<prevClose && price>open) gap=price<prevClose ? '갭하락 후 반등' : '갭하락분 회복';
    }
    return {rate:open>0 ? (price/open-1)*100 : null, prev:prev, gap:gap,
      pos:high>low && price>=low && price<=high ? (price-low)/(high-low) : null};
  }
  function againstPrev(stats, up) {
    return !!stats && stats.prev!=null && (up ? stats.prev<0 : stats.prev>0);
  }
  function todayContext(now, price) {
    var stats=todayStats(now, price), parts=[];
    if (!stats) return '';
    if (stats.prev!=null) parts.push('전일 대비 '+(stats.prev>0?'+':'')+stats.prev.toFixed(2)+'%');
    if (stats.rate!=null) parts.push('시가 대비 '+(stats.rate>0?'+':'')+stats.rate.toFixed(2)+'%'+(stats.gap ? '('+stats.gap+')' : ''));
    if (stats.pos!=null)
      parts.push('당일 범위 '+(stats.pos>=2/3?'상단':stats.pos<=1/3?'하단':'중간')+'('+Math.round(stats.pos*100)+'%)');
    return parts.join(' · ');
  }
  // 강한 흐름(2026-12-08 사용자 요청: 배경 번개 화살표). 최근 흐름 방향이 확정(전환 확인 중 아님)되고
  // 고점·저점이 같은 방향으로 이동했거나, 시가 대비 같은 방향이면서 당일 범위 끝 1/3에 있을 때만 표시한다.
  function strongFlow(prices, dir, trend, stats) {
    if (prices.pendingDir || (dir!=='up' && dir!=='down')) return '';
    var up=dir==='up';
    if (trend.structure===(up ? '고점·저점 높임' : '고점·저점 낮춤')) return dir;
    if (stats && stats.rate!=null && stats.pos!=null && !againstPrev(stats, up)
        && (up ? stats.rate>0 && stats.pos>=2/3 : stats.rate<0 && stats.pos<=1/3)) return dir;
    return '';
  }
  function dayStrongDir(stats) {
    if (!stats || stats.rate==null || stats.pos==null) return '';
    var dir=stats.rate>0 && stats.pos>=2/3 ? 'up' : stats.rate<0 && stats.pos<=1/3 ? 'down' : '';
    return dir && !againstPrev(stats, dir==='up') ? dir : '';
  }
  // 2026-12-09 사용자 결정(1번): 표시된 최대 10단계 누적 잔량 차이도 흐름 판단에 넣되, 잔량은 허수 주문일 수 있어
  // 보조 근거로만 쓴다. 1.5배 이상 한쪽으로 쏠렸고 체결 쪽 방향(최근 흐름·전환 확인 중 방향, 관측 전이면 당일 흐름)과
  // 같을 때만 판단(문구·화살표)에 반영하고, 다르면 '참고'로만 적는다. 실제 체결강도가 반대로 강하면(매수 쪽 70% 미만,
  // 매도 쪽 130% 이상) 일치로 보지 않는다.
  var DEPTH_TILT = 1.5;
  function depthTilt(book) {
    var bid=depth(observed(book && book.bids,false)).qty, ask=depth(observed(book && book.asks,true)).qty;
    if (!(bid>0 && ask>0)) return null;
    if (bid/ask>=DEPTH_TILT) return {dir:'up', side:'매수', ratio:bid/ask};
    if (ask/bid>=DEPTH_TILT) return {dir:'down', side:'매도', ratio:ask/bid};
    return null;
  }
  function depthFlowNote(book, tradeDir) {
    var tilt=depthTilt(book);
    if (!tilt) return null;
    var real=state.lastRealStrength && Number(state.lastRealStrength.value);
    var against=Number.isFinite(real) && (tilt.dir==='up' ? real<70 : real>=130);
    var agree=tradeDir===tilt.dir && !against;
    return {dir:tilt.dir, agree:agree,
      text:'호가 잔량 '+tilt.side+' '+tilt.ratio.toFixed(1)+'배'+(agree ? '(체결 방향과 일치)' : '(체결 방향과 불일치 · 참고)')};
  }
  function regularOverallFlow(prices, now, book) {
    var point=prices.last, trend=recentTrend(prices, now, bookTickSize(book));
    var parts=['오늘 흐름'], day=todayContext(now, point.price);
    if (day) parts.push(day);
    // 2026-12-09 사용자 지적: 화면을 연 뒤 1분·20초 확인을 기다리느라 화살표가 늦었다.
    // 당일 흐름(시가 대비 같은 방향 + 당일 범위 끝 1/3)은 이미 확정된 정보이므로 즉시 표시하고,
    // 최근 흐름이 반대 방향으로 확인될 때만 끈다.
    var stats=todayStats(now, point.price), dayDir=dayStrongDir(stats);
    var tradeDir=dayDir;
    if (trend.pending) {parts.push('최근 흐름 관측 중(1분 미만)');state.oneLineStrength=dayDir;}
    else {
      var dir=stableTrendDir(prices, trend.dir, now);
      var opposite=dayDir && (dir==='up'||dir==='down') && dir!==dayDir && !prices.pendingDir;
      state.oneLineStrength=strongFlow(prices, dir, trend, stats) || (opposite ? '' : dayDir);
      tradeDir=prices.pendingDir || (dir==='flat' ? '' : dir);
      var word=dir==='up' ? '상승 흐름' : dir==='down' ? '하락 흐름' : '횡보';
      parts.push('최근 '+trend.minutes+'분 '+word+' '+(trend.rate>0?'+':'')+trend.rate.toFixed(2)+'%'
        +(trend.structure ? '('+trend.structure+')' : '')
        +(prices.pendingDir ? ' · '+(prices.pendingDir==='up'?'상승':prices.pendingDir==='down'?'하락':'횡보')+' 전환 확인 중' : ''));
    }
    var depthNote=depthFlowNote(book, tradeDir);
    if (depthNote) {
      parts.push(depthNote.text);
      if (depthNote.agree && !state.oneLineStrength) state.oneLineStrength=depthNote.dir;
    }
    parts.push(fmtPrice(point.price));
    if (now-point.at>=60000) {parts.push('마지막 관측값');state.oneLineStrength='';}
    return parts.join(' · ');
  }
  function observeQuotePrice(quote) {
    if (!quote || !quote.quote_time) return;
    var date=new Date(quote.quote_time), at=date.getTime(), now=Date.now();
    if (!Number.isFinite(at) || at>now || now-at>=300000) return;
    var kst=new Date(at+32400000);
    observePricePrint({date:kstDay(at),time:kst.toISOString().slice(11,19).replace(/:/g,''),price:quote.price},'시세',now);
  }
  function regularReferenceFromChart(body,code,now) {
    if (!body || body.code!==code || body.marketScope!=='KRX' || body.degraded || body.integratedUnavailable) return null;
    var today=kstDay(now), minute=new Date(now+32400000);
    if (minute.getUTCHours()*60+minute.getUTCMinutes()<932) return null;
    var row=(body.daily || []).find(function (r) {return String(r.date).replace(/-/g,'')===today;});
    var price=row && Number(row.close);
    return price>0 && Number.isFinite(price) ? {code:code,date:today,price:price,source:'KRX 범위 일봉 종가'} : null;
  }
  function refreshRegularReference(code) {
    var now=Date.now(), context=tradeSessionState(now);
    if (!context || context.closed || !context.outside || !context.afterRegular || !global.NineAPI || !global.NineAPI.flowChart) return;
    var key=code+'/'+kstDay(now), hit=regularReferences.get(key);
    if (hit && now-hit.at<300000) {state.regularReference=hit.value;return;}
    if (regularReferenceJobs.has(key)) return;
    var job=Promise.resolve().then(function () {return global.NineAPI.flowChart(code,{market:'KRX',timeoutMs:12000});})
      .then(function (body) {return regularReferenceFromChart(body,code,Date.now());},function () {return null;})
      .then(function (reference) {
        regularReferences.set(key,{at:Date.now(),value:reference});
        if (regularReferences.size>20) regularReferences.delete(regularReferences.keys().next().value);
        if (state.code===code && key===code+'/'+kstDay(Date.now())) state.regularReference=reference;
        regularReferenceJobs.delete(key);
      });
    regularReferenceJobs.set(key,job);
  }
  function sessionPriceFlow(now, book) {
    var prices=state.sessionPrices, context=tradeSessionState(now);
    if (!prices || !context || prices.key!==priceSessionKey(now)) return '';
    if (context.session.phase==='regular' && !context.closed) return regularOverallFlow(prices, now, book);
    var point=prices.last, change=(point.price/prices.first.price-1)*100;
    var label=context.session.phase==='regular' ? '정규장' : context.afterRegular ? '시간외' : '장전';
    var trend=prices.count<2 ? '첫 가격 관측' : change>0 ? '수신 구간 상승' : change<0 ? '수신 구간 하락' : '수신 구간 보합';
    var text=label+' '+trend+(prices.count>1?' '+(change>0?'+':'')+change.toFixed(2)+'%':'')
      +' · '+fmtPrice(point.price)+' · '+point.source+' 가격 관측';
    if (context.afterRegular && context.outside) {
      var ref=state.regularReference;
      if (ref && ref.code===state.code && ref.date===kstDay(now) && ref.price>0) {
        var rate=(point.price/ref.price-1)*100;
        text+=' · KRX 일봉 종가 '+fmtPrice(ref.price)+' 대비 '+(rate>0?'상승 +':rate<0?'하락 ':'보합 ')+rate.toFixed(2)+'%';
      } else text+=' · 비교 기준 미확인';
    }
    var firstTime=new Date(prices.first.at+32400000).toISOString().slice(11,19);
    var lastTime=new Date(point.at+32400000).toISOString().slice(11,19);
    text+=' · 관측 '+firstTime+'~'+lastTime;
    if (now-point.at>=60000) text+=' · 마지막 관측값';
    if (point.source==='REST') text+=' · 매수·매도 방향 미제공';
    if (context.closed) text=context.session.label+' · '+text;
    return text;
  }

  // The market clock is not proof that this stock trades on NXT. Outside the
  // regular session require an actual recent print from the current phase.
  function tradeSessionState(now) {
    var session = global.MarketHours && global.MarketHours.krCash(new Date(now));
    if (!session) return null;
    var closed = session.phase === 'closed' && !session.nxtOpen;
    var kst = new Date(now + 32400000), minute = kst.getUTCHours()*60 + kst.getUTCMinutes();
    var starts = {pre:480, preAuction:510, nxt:930, afterClose:940, after:960};
    var startAt = kst.setUTCHours(0,0,0,0) - 32400000 + (starts[session.phase] || 540)*60000;
    var at = state.liveTrades.reduce(function (latest,t) {
      var stamp = pricePrintAt(t,now);
      return Number.isFinite(stamp) ? Math.max(latest,stamp) : latest;
    }, -Infinity);
    var liveFresh = Number.isFinite(at) && at >= startAt && at <= now && now-at < 60000;
    var prices = state.sessionPrices;
    var fresh = liveFresh || !!(prices && prices.key === priceSessionKey(now)
      && prices.last.at >= startAt && now-prices.last.at < 60000);
    return {session:session, closed:closed, outside:session.phase !== 'regular',
      afterRegular:minute >= 930, startAt:startAt, fresh:fresh, liveFresh:liveFresh,
      idle:closed ? session.label + ' · 체결 흐름 관측 종료'
        : minute >= 930 ? '정규장 종료 · 시간외 개별 체결 미수신'
        : session.label + ' 시간대 · 개별 체결 미수신'};
  }

  function combinedFlow(now) {
    var context = tradeSessionState(now), session = context && context.session;
    if (context && context.closed) return {text:context.idle};
    if (context && (session.closeAuction || session.phase === 'preAuction' || session.phase === 'afterClose'))
      return {text:session.label + ' 시간대 · 거래소별 체결 방식 구분 필요'};
    if (context && context.outside && !context.fresh) return {text:context.idle};
    var prefix=[String(state.code),kstDay(now)].join('/')+'/';
    var sameScope=flowKey===prefix+'KIS/H0UNCNT0' || flowKey===prefix+'Kiwoom/AL';
    if(flowKey===prefix+'Kiwoom/KRX' || flowKey===prefix+'Kiwoom/NX')
      return {text:'체결 흐름 판단 보류 · 키움 통합(KRX+NXT) 등록 거절로 '+(flowKey.slice(-2)==='NX'?'NXT':'KRX')+' 단독 체결만 수신'};
    if(!sameScope) return {text:'체결 흐름 관측 대기 · ' + (state.tradeFeedStatus || '동일 시장 개별 체결 미수신')};
    if(!state.lastBookMeta || !state.lastBookMeta.ws)
      return {text:'체결 수신 중 · 실시간 통합 호가 미수신(REST 호가로 흐름 판단 불가)'};
    if(now - state.lastBookMeta.at > WS_BOOK_FRESH_MS)
      return {text:'체결 흐름 판단 보류 · 실시간 호가 수신 공백'};
    if(now-Math.max(flowStart,context && context.outside ? context.startAt : 0)<60000)
      return {text:'체결 흐름 관측 중 · 같은 세션 연속 60초 수신 대기'};
    var samples=Array.from(flowBooks.values()).filter(b=>b.at<=now).sort((a,b)=>a.at-b.at);
    var latest=samples[samples.length-1], boundary=now-30000;
    var before=samples.filter(b=>b.at<=boundary), start=before[before.length-1];
    if(!latest || !start || now-latest.at>WS_BOOK_FRESH_MS || boundary-start.at>WS_BOOK_FRESH_MS)
      return {text:'체결 흐름 미확인 · 호가·체결 동기화 대기'};
    var recent={}, prior={};
    function add(target,bucket){Object.keys(bucket).forEach(k=>{target[k]=(target[k]||0)+bucket[k];});}
    flow.forEach((bucket,at)=>{
      if(at>now || at<=now-60000)return;
      add(at>boundary?recent:prior,bucket);
    });
    if(!recent.count || !prior.count) return {text:'체결 흐름 관측 부족 · 비교 구간 체결 미수신'};
    if(recent.estimated || prior.estimated) return {text:'체결 흐름 판단 보류 · 방향 추정 체결 포함'};
    var known=recent.buyQty+recent.sellQty, previousKnown=prior.buyQty+prior.sellQty;
    if(!(known>0 && previousKnown>0))return {text:'체결 흐름 판단 보류 · 주도 방향 미확인'};
    var share=recent.buyQty/known, previousShare=prior.buyQty/previousKnown;
    var strength=recent.sellQty>0 ? recent.buyQty/recent.sellQty*100 : null;
    var buy=share>0.5 && recent.buy>recent.sell;
    var sell=share<0.5 && recent.sell>recent.buy;
    var speedUp=recent.count>prior.count, moneyUp=recent.value>prior.value;
    var midMove=(latest.ask.price+latest.bid.price-start.ask.price-start.bid.price)/2;
    var askDown=latest.ask.price>start.ask.price || (latest.ask.price===start.ask.price && latest.ask.qty<start.ask.qty);
    var bidDown=latest.bid.price<start.bid.price || (latest.bid.price===start.bid.price && latest.bid.qty<start.bid.qty);
    var askRefill=latest.ask.price===start.ask.price && latest.ask.qty>=start.ask.qty;
    var bidRefill=latest.bid.price===start.bid.price && latest.bid.qty>=start.bid.qty;
    var label='방향 혼재', reason='체결 우위와 잔량·가격 반응 불일치';
    if(buy && midMove>0 && askDown) {
      label=share>previousShare && speedUp && moneyUp ? '매수세 강화 · 상승 흐름' : '매수 우위 · 상승 흐름';
      reason=latest.ask.price>start.ask.price?'매도호가 상승 동반':'동일가 매도잔량 감소 동반';
    } else if(sell && midMove<0 && bidDown) {
      label=share<previousShare && speedUp && moneyUp ? '매도세 강화 · 하락 흐름' : '매도 우위 · 하락 흐름';
      reason=latest.bid.price<start.bid.price?'매수호가 하락 동반':'동일가 매수잔량 감소 동반';
    } else if(buy && midMove===0 && askRefill) {
      label='매수 우위 · 상단 흡수 관찰';reason='매도잔량 유지·보충에도 가격 정체';
    } else if(sell && midMove===0 && bidRefill) {
      label='매도 우위 · 하단 지지 관찰';reason='매수잔량 유지·보충하며 가격 방어';
    } else if(share===0.5 && midMove===0) {
      label='체결 균형 · 방향 탐색';reason='양쪽 주도 수량과 중간호가 균형';
    }
    var unknown=recent.unknownQty>0 || prior.unknownQty>0;
    var text=label+' · '+reason+(unknown?' · 방향 미확인분 제외':'');
    return {text:text,strength:strength,share:share,previousShare:previousShare,
      speedUp:speedUp,moneyUp:moneyUp,midMove:midMove,
      recent:recent,prior:prior,askDown:askDown,bidDown:bidDown};
  }

  function bookOneLine(book,quote) {
    state.oneLineStrength='';
    var now=Date.now(), prices=sessionPriceFlow(now, book);
    var result=combinedFlow(now);
    if (prices) return prices + (result.recent ? ' · '+result.text : '');
    var asks=observed(book && book.asks,true), bids=observed(book && book.bids,false);
    if (!asks.length || !bids.length) return '흐름 미확인 · 양쪽 호가 수신을 기다립니다.';
    return result.text;
  }

  function pairedDepthGraph(title, values, labels, scale) {
    var max=scale || Math.max.apply(null,values.filter(v=>v!=null));
    if (!(max>0) && values.every(v=>v==null)) return '';
    return '<section class="ob-compare-group"><h5>'+escapeHtml(title)+'</h5>'+values.map((value,i)=>
      '<div class="ob-compare-row"><span>'+(i===0?'매도':'매수')+'</span><div class="ob-compare-track"><i class="'+(i===0?'ask':'bid')+'" style="width:'+(max>0 && value!=null?Math.min(100,100*value/max):0)+'%"></i></div><b>'+escapeHtml(labels[i])+'</b></div>'
    ).join('')+'</section>';
  }

  // 일봉 거래량 관측(거래량 카드와 합친 보기가 함께 쓴다). 일봉이 없으면 null, 유효 봉이 없으면 {empty:true}.
  function candleObservations(summary, today, quote) {
    var core=global.NineChartCore, bars=summary && summary.daily;
    if (!core || !core.supplyTraceBars || !bars || !bars.length) return null;
    bars=bars.filter(b=>String(b.date).replace(/-/g,'')<=today);
    if (summary.marketScope==='UN' && quote && quote.source==='KIS WebSocket'
        && quote.trade && quote.trade.market==='H0UNCNT0' && quote.trade.date===today && quote.price>0) {
      bars=bars.map(row=>{
        if(String(row.date).replace(/-/g,'')!==today)return row;
        return Object.assign({},row,{close:quote.price,high:Math.max(row.high,quote.price),low:Math.min(row.low,quote.price),
          volume:quote.volume>=0 && quote.volume!=null ? quote.volume : row.volume});
      });
    }
    if (!bars.length) return {empty:true};
    var hits=core.supplyTraceBars(bars), byIndex={};
    hits.forEach(h=>{byIndex[h.index]=h;});
    var multiples=core.volumeMultiples(bars,20);
    function candle(row) {
      var o=numericOrNull(row.open),h=numericOrNull(row.high),l=numericOrNull(row.low),c=numericOrNull(row.close);
      if (!(o>0 && c>0 && l>0 && h>=Math.max(o,c) && l<=Math.min(o,c))) return '';
      var range=h-l, y=value=>range>0?8+(h-value)/range*60:38;
      return '<svg class="ob-mini-candle" viewBox="0 0 44 76" aria-label="'+(c>o?'양봉':c<o?'음봉':'보합봉')+'"><line x1="22" x2="22" y1="8" y2="68"/><rect class="'+(c>=o?'up':'down')+'" x="11" width="22" y="'+Math.min(y(o),y(c))+'" height="'+Math.max(2,Math.abs(y(o)-y(c)))+'"/></svg>';
    }
    function observation(i) {
      var row=bars[i], hit=byIndex[i], prev=bars[i-1], mult=multiples[String(row.date)];
      var ratio=mult && mult.multiple, range=row.high-row.low;
      var position=range>0?(row.close-row.low)/range*100:null;
      var labels=[];
      if (hit && hit.volumeSurge) labels.push('거래량 급증');
      if (hit && hit.recoveries.length) labels.push('대량 거래봉 고가 재돌파');
      if (hit) hit.longMA.filter(m=>m.action!=='접근').forEach(m=>labels.push(m.period+'일선 '+m.action));
      if (prev && prev.close>prev.open && row.close<prev.close && row.volume!=null && prev.volume>0 && row.volume<prev.volume) labels.push('거래량 감소 조정');
      var criteria=hit && hit.volumeSurge ? '거래량 '+fmt(ratio)+'배 ≥ 기존 관측 기준 '+core.SUPPLY_TRACES.volumeMultiple+'배' : '거래량 급증 기준 '+core.SUPPLY_TRACES.volumeMultiple+'배 · 현재 '+(ratio==null?'미산출':fmt(ratio)+'배');
      if (hit && hit.recoveries.length) criteria+=' · '+hit.recoveries.map(r=>r.date+' 고가 '+fmt(r.high)+'원 재돌파').join(' / ');
      if (hit && hit.longMA.length) criteria+=' · '+hit.longMA.map(m=>m.period+'일선 '+fmt(m.ma)+'원 대비 '+fmt(m.distance)+'%').join(' / ');
      var closePosition=position==null?'고저 동일':fmt(position)+'%';
      return {row,ratio,labels,criteria,closePosition};
    }
    var index=bars.length-1, current=observation(index);
    var isToday=String(current.row.date).replace(/-/g,'')===today;
    var history=bars.slice(Math.max(0,index-20),index).map((r,j)=>observation(Math.max(0,index-20)+j)).filter(h=>h.labels.length).reverse();
    return {current,isToday,history,candle};
  }

  function candleObservationHtml(summary, today, quote) {
    var seen=candleObservations(summary,today,quote);
    if (!seen) return '<div class="ob-today-card"><b>오늘 거래량 수신 대기</b><p>일봉이 수신되면 거래량과 가격 반응을 표시합니다.</p></div>';
    if (seen.empty) return '';
    var current=seen.current,isToday=seen.isToday,history=seen.history,candle=seen.candle;
    if (state.merged) return !history.length && !current.labels.length ? '' : '<section class="ob-more-block"><b>거래량 관측 이력</b>'
      +(current.labels.length?'<p>'+escapeHtml(current.criteria)+' · 고저 범위 내 종가 위치 '+current.closePosition+' · 매집 의도 미확인</p>':'')
      +'<ol class="ob-candle-history">'+history.map(h=>'<li><time>'+escapeHtml(String(h.row.date))+'</time><b>'+escapeHtml(h.labels.join(' · '))+'</b><span>거래량 '+(h.ratio==null?'미산출':fmt(h.ratio)+'배')+' · 종가 위치 '+h.closePosition+'</span></li>').join('')+'</ol></section>';
    if (!current.labels.length) {
      if (!history.length) return '';
      return '<details class="ob-candle-badge"><summary>거래량 관측 이력</summary><ol class="ob-candle-history">'
        +history.map(h=>'<li><time>'+escapeHtml(String(h.row.date))+'</time><b>'+escapeHtml(h.labels.join(' · '))+'</b><span>거래량 '+(h.ratio==null?'미산출':fmt(h.ratio)+'배')+' · 종가 위치 '+h.closePosition+'</span></li>').join('')+'</ol></details>';
    }
    var html='<div class="ob-today-card"><div class="ob-today-heading"><b>'+(isToday?'오늘 거래량':'최근 거래일 거래량')+'</b><span>'+escapeHtml(String(current.row.date))+' · '+(isToday?'당일 집계·잠정':'공급자 일봉')+'</span></div>'
      +'<div class="ob-today-main">'+candle(current.row)+'<div><strong>'+escapeHtml(current.labels.join(' · '))+'</strong><div class="ob-today-metric">거래량 <b>'+(current.ratio==null?'미산출':fmt(current.ratio)+'배')+'</b><small>직전 20일 평균 대비</small></div></div></div>'
      +'<p>고저 범위 내 종가 위치 '+current.closePosition+'</p>'
      +(!isToday?'<p>오늘 거래량은 아직 미수신입니다.</p>':'<p>당일 누적량과 하루 평균의 잠정 비교입니다.</p>')
      +'<details class="ob-candle-badge"><summary>거래량 관측 이력</summary><p>'+escapeHtml(current.criteria)+' · 매집 의도 미확인</p><ol class="ob-candle-history">'
      +history.map(h=>'<li><time>'+escapeHtml(String(h.row.date))+'</time><b>'+escapeHtml(h.labels.join(' · '))+'</b><span>거래량 '+(h.ratio==null?'미산출':fmt(h.ratio)+'배')+' · 종가 위치 '+h.closePosition+'</span></li>').join('')+'</ol></details></div>';
    return html;
  }

  function overtimeObservationHtml(now) {
    var ot=state.overtime;
    if(!ot || now-ot.at>FETCH_TIMEOUT_MS+POLL_MS || now<ot.at) return '';
    var clock=new Date(now+32400000), hm=clock.getUTCHours()*100+clock.getUTCMinutes();
    // Overtime-specific fields may remain in regular-session provider responses.
    if(hm>=900 && hm<1530)return '';
    if(!Number.isFinite(ot.ask) || !Number.isFinite(ot.bid) || ot.ask<0 || ot.bid<0 || ot.ask+ot.bid===0)return '';
    var buy=ot.bid>ot.ask && ot.bid>=ot.ask*IMBALANCE_RATIO;
    var sell=ot.ask>ot.bid && ot.ask>=ot.bid*IMBALANCE_RATIO;
    if(!buy && !sell)return '';
    var checked=Date.parse(ot.checkedAt);
    if(!Number.isFinite(checked) || checked>now || now-checked>FETCH_TIMEOUT_MS+POLL_MS)return '';
    var label=buy?'시간외 매수 우위 · 진매수 관점':'시간외 매도 우위 · 허매수 관점';
    var small=Math.min(ot.ask,ot.bid);
    var ratio=small>0 ? ' · '+fmt(Math.max(ot.ask,ot.bid)/small)+'배' : ' · 반대쪽 관측 잔량 0주';
    return '<details class="ob-candle-badge ob-overtime-badge"><summary>'+label+'</summary>'
      +'<p>왼쪽 매도 '+fmt(ot.ask)+'주 / 오른쪽 매수 '+fmt(ot.bid)+'주'+ratio+'</p>'
      +'<p>'+escapeHtml(ot.source)+' · 조회 '+escapeHtml(ot.checkedAt)+' · 원천 시각 미제공</p>'
      +'<p>시간외 잔량의 기존 '+IMBALANCE_RATIO+'배 관측 기준입니다. 진매수·허매수는 해석 관점이며 실제 주문 의도와 다음 거래일 방향은 미확인입니다.</p></details>';
  }

  function marketDepthHtml(asks,bids) {
    var all=asks.concat(bids);
    if (!all.length) return '<p>호가 수신 대기</p>';
    var lo=Math.min.apply(null,all.map(r=>r.price)),hi=Math.max.apply(null,all.map(r=>r.price));
    var span=hi-lo || 1, x=p=>12+(p-lo)/span*296;
    var maximum=Math.max(depth(asks).qty,depth(bids).qty,1);
    var y=q=>116-q/maximum*96;
    function path(rows,side) {
      if (!rows.length) return '';
      var sum=0, d='M'+x(rows[0].price)+',116';
      rows.forEach(r=>{d+=' H'+x(r.price);sum+=r.qty;d+=' V'+y(sum);});
      var area=d+' V116 Z';
      return '<path class="ob-depth-area '+side+'" d="'+area+'"/><path class="ob-depth-line '+side+'" d="'+d+'"/>';
    }
    return '<div class="ob-depth-title"><b>가격별 누적 잔량</b><small>표시된 최대 10단계 · 주</small></div><svg class="ob-market-depth" viewBox="0 0 320 150" role="img" aria-label="가로축 가격, 세로축 누적 주식 수. 매수와 매도는 같은 눈금">'
      +'<line class="ob-depth-axis" x1="12" y1="116" x2="308" y2="116"/>'
      +path(bids,'bid')+path(asks,'ask')
      +'<text x="12" y="138">'+fmt(lo)+'</text><text x="308" y="138" text-anchor="end">'+fmt(hi)+'원</text>'
      +'<text x="12" y="12">최대 '+fmt(maximum)+'주</text></svg>'
      +'<div class="ob-depth-caption"><span>매수 '+fmt(depth(bids).qty)+'주</span><span>매도 '+fmt(depth(asks).qty)+'주</span></div>';
  }

  function renderDepthBox(container,book,quote) {
    var box=container.querySelector('#obDepth');
    if (!box) return;
    if (container.id==='usStocksOrderbook' || !book) {box.innerHTML='';return;}
    var today=kstDay(Date.now()), sm=state.summary || {};
    var asks=observed(book.asks,true), bids=observed(book.bids,false);
    var rows=[asks,bids], totals=rows.map(r=>r.length?depth(r):null);
    var quantities=totals.map(t=>t?t.qty:null), values=totals.map(t=>t?t.value:null);
    var overview=marketDepthHtml(asks,bids);
    var partial=asks.length<10 || bids.length<10;
    var recent=flowWindow(60,Date.now());
    if (!state.merged || partial || recent) overview+='<p class="ob-flow-status">'+(partial?'부분 관측 · 매도 '+asks.length+' / 매수 '+bids.length+'단계 · ':'')
      +(recent?'최근 60초 수신 '+fmt(recent.qty)+'주':'체결 미수신 · 방향 확인 대기')+'</p>';
    overview+=candleObservationHtml(sm,today,quote);
    overview+=overtimeObservationHtml(Date.now());
    var preview=box.querySelector('.ob-analysis-preview');
    if (!preview) {
      box.innerHTML='<div class="ob-analysis-preview"></div>';
      preview=box.querySelector('.ob-analysis-preview');
    }
    if(preview && preview._obMarkup!==overview){
      var opened=Array.from(preview.querySelectorAll('.ob-candle-badge[open]')).map(el=>el.querySelector('summary').textContent);
      preview.innerHTML=overview;
      preview.querySelectorAll('.ob-candle-badge').forEach(el=>{el.open=state.merged || opened.indexOf(el.querySelector('summary').textContent)>=0;});
      preview._obMarkup=overview;
    }
  }

  // 합친 보기: 시세 · 거래량 · 가장 큰 잔량 · 체결강도를 네 줄로. 값은 기존 계산(buildSummaryView·candleObservations·ka10046)만 쓰고 없는 줄은 만들지 않는다.
  function renderMerged(container, book, quote) {
    var el = container.querySelector('#obMerged');
    if (!state.merged || !el) return;
    state.mergedBook = book || null;
    var view = buildSummaryView(quote), seen = candleObservations(state.summary, kstDay(Date.now()), quote);
    var current = seen && seen.current, dm = /(\d{2})-?(\d{2})$/.exec(String(view.date || ''));
    var day = seen && seen.isToday ? '오늘' : dm ? Number(dm[1]) + '/' + Number(dm[2]) : '최근';
    var price = function (label, value, cls) { return '<span>' + label + ' <b class="' + (cls || '') + '">' + (value == null ? '-' : fmtQty(value)) + '</b></span>'; };
    var row = function (label, body, note) { return '<div class="ob-m-row"><span class="ob-m-label">' + label + '</span><div class="ob-m-body">' + body + (note ? '<small>' + note + '</small>' : '') + '</div></div>'; };
    var html = row(day + ' 시세', price('시', view.open) + price('고', view.high, 'ob-summary-high') + price('저', view.low, 'ob-summary-low'));
    var ratio = current && current.ratio != null ? '20일 평균의 ' + fmt(current.ratio) + '배' : '', change = view.volumeChangePct == null ? '' : '전일보다 ' + formatVolumeChange(view.volumeChangePct);
    html += row('거래량', '<b>' + (view.volume == null ? '-' : fmtQty(view.volume) + '주') + '</b>' + (current && current.labels.length ? '<em>' + escapeHtml(current.labels.join(' · ')) + '</em>' : ''),
      [ratio, change, seen && seen.isToday ? '당일 잠정' : ''].filter(Boolean).join(' · '));
    var top = function (rows) { return validDepth(rows).reduce(function (best, r) { return !best || Number(r.qty) > Number(best.qty) ? r : best; }, null); };
    var ask = top(book && book.asks), bid = top(book && book.bids), wall = function (r, side, cls) { return r && Number(r.qty) > 0 ? '<span class="' + cls + '">' + side + ' ' + fmtQty(r.price) + '원 <b>' + fmtQty(r.qty) + '주</b></span>' : ''; };
    if (ask || bid) html += row('큰 잔량', wall(ask, '매도', 'ob-ask-text') + wall(bid, '매수', 'ob-bid-text'));
    var power = state.lastRealStrength && Number(state.lastRealStrength.value);
    if (Number.isFinite(power)) html += row('체결강도', '<div class="ob-hud-bar" role="img" aria-label="체결강도 ' + power.toFixed(1) + '%, 100%가 균형"><span class="ob-hud-fill ob-hud-fill-strength" style="width:' + Math.max(0, Math.min(100, power / 2)) + '%"></span></div><b>' + power.toFixed(1) + '%</b><span>'
      + (power >= 130 ? '매수 강세' : power >= 100 ? '매수 우위' : power >= 70 ? '매도 우위' : '매도 강세') + '</span>');
    if (el.__html !== html) { el.__html = html; el.innerHTML = html; }
  }

  function renderOneLine(container, book, quote) {
    var el = container.querySelector('#obOneLine');
    if (!el) return;
    el.textContent = container.id === 'usStocksOrderbook' ? '' : bookOneLine(book, quote);
    // 강한 상승/하락이면 배경 번개 화살표(css/order-book.css .ob-one-line[data-strength]).
    var strength = container.id === 'usStocksOrderbook' ? '' : state.oneLineStrength;
    if (strength) el.setAttribute('data-strength', strength); else el.removeAttribute('data-strength');
  }

  function renderAbnormalBadges(container, book, quote) {
    renderDepthBox(container, book, quote);
    renderOneLine(container, book, quote);
    renderMerged(container, book, quote);
    var box = container.querySelector('#obAbnormalBadges');
    if (!box) return;
    var badges = computeAbnormalSignals(book, quote, { krw: container.id !== 'usStocksOrderbook' });
    if (!badges.length) { box.innerHTML = ''; return; }
    box.innerHTML = badges.map(function (b) {
      var extraCls = b.cls.split(' ').map(function (c) { return 'ob-abnormal-badge-' + c; }).join(' ');
      // 문자열 안의 줄바꿈은 두 줄로 나눠 보여준다(2026-10-23 사용자 요청: 매도벽·매수벽 모두 두 줄).
      return '<span class="ob-abnormal-badge ' + extraCls + '">' + String(b.text).split('\n').map(function (line, i) { return '<span class="ob-ab-l' + (i + 1) + '">' + escapeHtml(line) + '</span>'; }).join('') + '</span>';
    }).join('');
  }

  // 호가 10단계 밖으로 이동한 가격은 '돌파'가 아니므로 기록하지 않는다.
  // 실제 체결 관측 없이는 취소·정정·매매 체결을 구별할 수 없다.
  function checkWallBreakthrough(container, book, quote) {
    var asks = book.asks || [];
    if (!state.trackedWall) {
      var candidate = findWallCandidate(asks);
      if (candidate) {
        state.trackedWall = { price: candidate.price, peakQty: candidate.qty };
        wallTrack(state.trackedWall, 'ask');
      }
      return;
    }
    var wall = state.trackedWall;
    var found = asks.filter(function (r) { return r.price === wall.price; })[0];
    if (!found) { state.trackedWall = null; state.wallTrack = null; return; }
    if (found.qty > wall.peakQty) wall.peakQty = found.qty;
    if (found.qty > Math.max(1, wall.peakQty * WALL_BREAK_RATIO)) return;
    var tr = state.wallTrack;
    var now = Date.now();
    var observed = tr && tr.price === wall.price ? tr.execs
      .filter(function (e) { return now - e.t <= WALL_EVIDENCE_MS; })
      .reduce(function (sum, e) { return sum + e.qty; }, 0) : 0;
    var fall = Math.max(0, wall.peakQty - found.qty);
    // 가격이 매도벽 이상에 형성되고 감소량 대부분이 동일가 체결로 관측된 경우만.
    if (fall > 0 && observed >= fall * 0.8 && quote && quote.price >= wall.price
        && wallEvidenceReady(quote)) recordMilestone(container, wall.price, true);
    state.trackedWall = null;
    state.wallTrack = null;
  }

  function recordMilestone(container, price, up) {
    state.milestones.unshift({ price: price, t: Date.now(), up: up });
    if (state.milestones.length > MILESTONE_MAX) state.milestones.length = MILESTONE_MAX;
    renderMilestoneLog(container);
    showMilestoneToast(container, price, up);
  }

  // 이벤트가 발생한 시각을 기준으로 현재까지의 경과시간을 사람이 읽기 쉬운 상대시간으로 표시.
  function fmtElapsed(t) {
    var sec = Math.max(0, Math.floor((Date.now() - t) / 1000));
    if (sec < 60) return sec + '초 전';

    var min = Math.floor(sec / 60);
    if (min < 60) return min + '분 ' + (sec % 60) + '초 전';

    var hour = Math.floor(min / 60);
    return hour + '시간 ' + (min % 60) + '분 전';
  }

  function renderMilestoneLog(container) {
    var box = container.querySelector('#obMilestones');
    if (!box) return;
    if (!state.milestones.length) { box.innerHTML = ''; return; }
    box.innerHTML = '<div class="ob-milestones-title">🧱 매물벽 이벤트 기록</div>'
      + '<ul class="ob-milestones-list">' + state.milestones.map(function (m) {
        var label = m.up
          ? Math.round(m.price).toLocaleString('ko-KR') + '원 돌파'
          : Math.round(m.price).toLocaleString('ko-KR') + '원대 지지라인 재구축';
        return '<li>' + label + ' <span class="ob-milestone-time">' + fmtElapsed(m.t) + '</span></li>';
      }).join('') + '</ul>';
  }

  function showMilestoneToast(container, price, up) {
    var toast = container.querySelector('#obToast');
    if (!toast) return;
    toast.textContent = up
      ? '🎉 ' + global.NineUI.number(price, {round:true}) + '원 돌파!'
      : '🔄 ' + global.NineUI.number(price, {round:true}) + '원대 지지라인 재구축';
    toast.className = 'ob-toast show';
    clearTimeout(state.toastTimer);
    state.toastTimer = setTimeout(function () {
      toast.className = 'ob-toast';
    }, TOAST_MS);
  }

  // ---- 과거 호환용 매도벽 잔량 변화 추정치 (실제 체결강도는 book.strength) ----
  function computeExecutionStrength() {
    if (!state.trackedWall || state.history.length < 2 || !state.lastWsBook || Date.now() - state.lastWsBookAt > WS_BOOK_FRESH_MS) return null;
    var wall = state.trackedWall;
    var latest = state.history[state.history.length - 1];
    var prev = state.history[state.history.length - 2];
    var prevLevel = (prev.asks || []).filter(function (r) { return r.price === wall.price; })[0];
    if (!prevLevel) return null; // 직전 틱에도 벽이 있어야 변화량을 잴 수 있음
    var latestLevel = (latest.asks || []).filter(function (r) { return r.price === wall.price; })[0];
    var currQty = latestLevel ? latestLevel.qty : 0; // 사다리에서 사라졌으면 완전 소진으로 간주
    var depleted = prevLevel.qty - currQty; // 양수=소진(체결 추정), 음수=오히려 더 쌓임
    var pctOfPeak = wall.peakQty > 0 ? (depleted / wall.peakQty) * 100 : 0;
    var score = Math.max(0, Math.min(100, Math.round(pctOfPeak * STRENGTH_SCALE)));
    return { score: score, growing: depleted < 0 };
  }

  function resetHud(container) {
    ['#obResistBar', '#obSupportBar', '#obStrengthBar'].forEach(function (sel) {
      var el = container.querySelector(sel);
      if (el) el.style.width = '0%';
    });
    ['#obResistVal', '#obSupportVal', '#obStrengthVal'].forEach(function (sel) {
      var el = container.querySelector(sel);
      if (el) el.textContent = '-';
    });
    state.flatNote = null;
    var note = container.querySelector('#obHudNote');
    if (note) note.textContent = '종목을 선택하면 실시간으로 계산됩니다.';
    var breakoutNote = container.querySelector('#obBreakoutNote');
    if (breakoutNote) breakoutNote.textContent = '';
    var depthBox = container.querySelector('#obDepth');
    if (depthBox) depthBox.innerHTML = '';
    var abnormalBox = container.querySelector('#obAbnormalBadges');
    if (abnormalBox) abnormalBox.innerHTML = '';
    var oneLine = container.querySelector('#obOneLine');
    if (oneLine) oneLine.textContent = '';
    var merged = container.querySelector('#obMerged');
    if (merged) { merged.innerHTML = ''; merged.__html = ''; }
    state.mergedBook = null;
    var meta = container.querySelector('#obBookProvenance');
    if (meta) meta.textContent = '호가 출처·수신 시각 확인 중';
  }

  // 2026-07-28: "체결량이 얼마 정도면 뚫을 수 있는지"(사용자 요청) - 추적 중인 매도벽이
  // checkWallBreakthrough의 판정 기준(WALL_BREAK_RATIO, 최초 확인한 잔량의 15% 이하)
  // 밑으로 줄면 "돌파"로 잡으므로, 그 임계치까지 남은 잔량을 그대로 역산해서 보여준다.
  // 실제 체결량과의 대응은 근사치(체결강도와 동일한 한계 - 2초 폴링 스냅샷 비교라
  // 그 사이 체결은 누락될 수 있음).
  // 2026-10-06 사용자 요청: 애프터마켓이 끝난 뒤~프리마켓 동안은 체결이 없어 성벽 문구가 몇 초 뒤에도 그대로라 보여주지 않는다.
  // 평일 08:00~20:00(KST, NXT 프리마켓+정규장+애프터)만 표시한다.
  function isWallSession() {
    var kst = new Date(Date.now() + 9 * 3600000);
    var day = kst.getUTCDay();
    var minutes = kst.getUTCHours() * 60 + kst.getUTCMinutes();
    return day >= 1 && day <= 5 && minutes >= 8 * 60 && minutes < 20 * 60;
  }

  function updateBreakoutNote(container, book, quote) {
    var el = container.querySelector('#obBreakoutNote');
    if (!el) return;
    el.textContent = '';
    state.flatNote = null;
    if (!isWallSession()) return;
    if (isAuctionWindow()) {
      el.textContent = '⏳ 단일가/시장 전환 구간 · 체결·취소 원인 판정 보류';
      return;
    }
    if (!wallEvidenceReady(quote)) {
      el.textContent = '⚠️ 실시간 통합 호가·체결 미동기 · 잔량 변화 원인 판정 보류';
      return;
    }
    var wall = state.trackedWall, askTrend = null;
    if (wall) {
      var level = (book.asks || []).filter(function (r) { return r.price === wall.price; })[0];
      if (level) {
        var remain = Math.max(0, level.qty - Math.ceil(wall.peakQty * WALL_BREAK_RATIO));
        el.textContent = '🏰 ' + Math.round(wall.price).toLocaleString('ko-KR')
          + '원 매도벽 ' + fmtQty(level.qty) + '주 · 임계까지 ' + fmtQty(remain) + '주';
        askTrend = { text: wallTrend(wall, level.qty, 0, 'ask'), tr: wallTrack(wall, 'ask') };
      }
    }
    var bid = findWallCandidate(book.bids || []), bidTrend = null;
    if (bid) bidTrend = { text: wallTrend(bid, bid.qty, 0, 'bid'), tr: wallTrack(bid, 'bid') };
    else state.bidWallTrack = null;
    // 매도벽·매수벽이 둘 다 '잔량 변화 없음'이면 같은 문구가 두 번 보이므로 통합 호가 상태 줄(#obBookProvenance)에 한 번만 보인다.
    // 한쪽만 그렇거나 서로 다르면 합치지 않고 각 벽 줄에 자기 상태를 그대로 쓴다(잘못된 통합 메시지 방지).
    var bothFlat = !!(askTrend && askTrend.text && askTrend.tr.trendFlat && bidTrend && bidTrend.text && bidTrend.tr.trendFlat);
    if (bothFlat) state.flatNote = { sec: Math.min(askTrend.tr.trendSec, bidTrend.tr.trendSec), at: Date.now() };
    if (askTrend && askTrend.text && !bothFlat) appendWallSub(el, askTrend.text);
    if (bid) {
      appendWallSub(el, '🛡️ ' + Math.round(bid.price).toLocaleString('ko-KR')
        + '원 매수벽 ' + fmtQty(bid.qty) + '주'
        + (bidTrend && bidTrend.text ? (bothFlat ? '' : ' · ' + bidTrend.text) : ' · 관측 시작'));
    }
  }

  function appendWallSub(el, text) {
    var sub = document.createElement('div');
    sub.className = 'ob-breakout-sub';
    sub.textContent = text;
    el.appendChild(sub);
  }

  // 동일 가격대의 양쪽 벽을 따로 관측한다. 실시간 개별 체결을 확인한 수량과
  // 취소·정정·호가 이동 등을 구별할 수 없는 잔량 감소분을 확실히 분리한다.
  function wallTrack(wall, side) {
    var key = side === 'bid' ? 'bidWallTrack' : 'wallTrack';
    if (!state[key] || state[key].price !== wall.price) {
      state[key] = { price: wall.price, samples: [], execs: [] };
    }
    return state[key];
  }

  function isAuctionWindow() {
    var kst = new Date(Date.now() + 9 * 3600000);
    var day = kst.getUTCDay(), minutes = kst.getUTCHours() * 60 + kst.getUTCMinutes();
    return day >= 1 && day <= 5 && ((minutes >= 510 && minutes < 540)
      || (minutes >= 920 && minutes < 940)); // 08:30~09:00, 15:20~15:40
  }

  function wallEvidenceReady(quote) {
    return !isAuctionWindow() && state.lastWsBook
      && Date.now() - state.lastWsBookAt <= WS_BOOK_FRESH_MS
      && quote && !quote.delayed && quote.source === 'KIS WebSocket'
      && quote.trade && quote.trade.market === 'H0UNCNT0' && quote.trade.date === kstDay(Date.now())
      && Math.abs(Date.now()-tradeTimestamp(quote.trade.date,quote.trade.time)) <= WALL_EVIDENCE_MS
      && state.lastRealtimeQuote && Date.now() - state.lastRealtimeAt <= WALL_EVIDENCE_MS;
  }

  // 누적 거래량 차이는 중간 가격의 여러 체결 합이다. 그것을 벽 소진에 대입하지 않는다.
  // 동일가 '개별 체결'을 관측했어도 벽 체결의 인과관계까지 증명하지 못한다.
  function recordWallExec(quote) {
    var vol = Number(quote.volume), prev = state.lastQuoteVolume;
    if (Number.isFinite(vol) && vol > 0) state.lastQuoteVolume = vol;
    if (prev != null && Number.isFinite(vol) && vol > prev) {
      var now = Date.now(), price = Number(quote.price), bestAsk = null;
      if (state.lastWsBook) state.lastWsBook.asks.forEach(function (r) {
        if (bestAsk == null || r.price < bestAsk) bestAsk = r.price;
      });
      if (!state.volSince) state.volSince = now;
      state.volFlow.push({ t: now, qty: vol - prev, buy: bestAsk != null && price >= bestAsk });
      while (state.volFlow.length && now - state.volFlow[0].t > WALL_WINDOW_MS) state.volFlow.shift();
    }
    if (!wallEvidenceReady(quote) || !quote.trade) return;
    var tradePrice = Number(quote.trade.price), tradeQty = Number(quote.trade.qty);
    if (!(tradePrice > 0 && tradeQty > 0)) return;
    ['ask','bid'].forEach(function (side) {
      var track = side === 'ask' ? state.wallTrack : state.bidWallTrack;
      if (!track || track.price !== tradePrice) return;
      // 공급자가 방향을 제공하거나 호가로 추정한 방향이 반대라면 집계하지 않는다.
      if (quote.trade.direction === (side === 'ask' ? 'sell' : 'buy')) return;
      track.execs.push({ t: Date.now(), qty: tradeQty });
      while (track.execs.length && Date.now() - track.execs[0].t > WALL_WINDOW_MS) track.execs.shift();
    });
  }

  function wallTrend(wall, currQty, breakThreshold, side) {
    var tr = wallTrack(wall, side), now = Date.now();
    tr.peakQty = Math.max(tr.peakQty || 0, currQty);
    tr.samples.push({ t: now, qty: currQty });
    while (tr.samples.length > 1 && now - tr.samples[0].t > WALL_WINDOW_MS) tr.samples.shift();
    while (tr.execs.length && now - tr.execs[0].t > WALL_WINDOW_MS) tr.execs.shift();
    var first = tr.samples[0], spanMs = now - first.t;
    tr.trendFlat = false; tr.trendSec = 0;
    if (spanMs < WALL_MIN_SPAN_MS) return '';
    var sec = Math.round(spanMs / 1000), delta = first.qty - currQty;
    tr.trendSec = sec;
    if (Math.abs(delta) < Math.max(1, tr.peakQty * 0.02)) { tr.trendFlat = true; return '⏸ ' + sec + '초간 변화 없음'; }
    if (delta < 0) return '▲ ' + sec + '초간 +' + fmtQty(-delta) + '주 (주문 증가)';
    var observed = tr.execs.filter(function (e) { return e.t >= first.t; })
      .reduce(function (sum, e) { return sum + e.qty; }, 0);
    var matched = Math.min(delta, observed), other = Math.max(0, delta - matched);
    return '▼ ' + sec + '초간 -' + fmtQty(delta)
      + '주 · 동일가 체결 관측 ' + fmtQty(matched) + '주 · 미확인 감소 '
      + fmtQty(other) + '주 (취소·정정·호가 이동 등 포함)';
  }

  function normalizeExpected(raw) {
    if (!raw || typeof raw !== 'object') return null;
    var price = Number(raw.antc_cnpr), volume = Number(raw.antc_vol);
    if (!(price > 0 && Number.isFinite(price))) return null;
    return { price: price, volume: Number.isFinite(volume) && volume >= 0 ? volume : null };
  }

  function renderBookProvenance(container, meta, quote) {
    var el = container.querySelector('#obBookProvenance');
    if (!el) return;
    if (!meta) { el.textContent = '호가 출처·기준시각 미수신'; return; }
    var stamp = meta.ws ? new Date(meta.at).toLocaleTimeString('ko-KR', { timeZone:'Asia/Seoul', hour12:false })
      : (meta.checkedAt ? String(meta.checkedAt).slice(11,19) : '미확인');
    var age = Date.now() - meta.at;
    var source = meta.ws ? '통합 WebSocket' : (meta.source || 'REST');
    var status = age > WALL_EVIDENCE_MS ? ' · ⚠️ 오래된 호가'
      : meta.ws ? ' · 실시간 수신' : ' · 조회시각만 확인(원천시각 미제공)';
    if (state.flatNote && Date.now() - state.flatNote.at <= 8000) status += ' · 벽 잔량 변동 없음 (' + state.flatNote.sec + '초)';
    var market = meta.market || '시장 구분 미확인';
    if (meta.stexTp) market += ' · 코드 ' + String(meta.stexTp);
    var text = '📡 ' + source + ' · ' + market + '\n' + stamp + ' KST' + status;
    if (isAuctionWindow()) {
      var ex = state.lastExpected;
      if (ex && Date.now() - ex.at < WALL_EVIDENCE_MS) {
        text += ' | 예상체결가 ' + fmtPrice(ex.value.price);
        if (ex.value.volume != null) text += ' · 예상체결량 ' + fmtQty(ex.value.volume) + '주';
        text += ' (REST 통합 참고 · 시장별 미검증)';
      } else text += ' | 예상체결가 미수신';
    }
    if (quote && quote.price > 0 && meta.ws && state.lastRealtimeAt
        && Date.now() - state.lastRealtimeAt > WALL_EVIDENCE_MS) text += ' · ⚠️ 현재가 지연';
    el.textContent = text;   // 줄바꿈(\n)은 CSS white-space: pre-line으로 두 줄 표시
    el.title = text.replace(/\n/g, ' · ');   // 한 줄로 줄여 보여 주는 화면(종목 작업 화면)에서 전체 문구를 마우스로 확인
  }

  // 저항(매도벽)/지지(매수벽) 강도는 "위쪽 매도벽과 아래쪽 매수벽의 높이 차이"(사용자 요청)를
  // 그대로 숫자화 - 각 방향에서 가장 큰 단일 호가 잔량을 서로 비교해 막대 길이로 보여준다.
  // realStrength: ka10046 체결강도(있으면 우선 사용, {value,...}) - 100=매수/매도 균형
  // 기준인 실제 값이라 매도벽 소진 근사치(strength, 0~100 스코어)와 척도가 다르다.
  function updateHud(container, book, strength, quote, realStrength) {
    var maxAsk = 0, maxBid = 0;
    (book.asks || []).forEach(function (r) { if (r.qty > maxAsk) maxAsk = r.qty; });
    (book.bids || []).forEach(function (r) { if (r.qty > maxBid) maxBid = r.qty; });
    var barMax = Math.max(maxAsk, maxBid) || 1;

    var resistBar = container.querySelector('#obResistBar');
    var supportBar = container.querySelector('#obSupportBar');
    var resistVal = container.querySelector('#obResistVal');
    var supportVal = container.querySelector('#obSupportVal');
    if (resistBar) resistBar.style.width = (maxAsk / barMax * 100) + '%';
    if (supportBar) supportBar.style.width = (maxBid / barMax * 100) + '%';
    if (resistVal) resistVal.textContent = fmtQty(maxAsk);
    if (supportVal) supportVal.textContent = fmtQty(maxBid);

    var strengthBar = container.querySelector('#obStrengthBar');
    var strengthVal = container.querySelector('#obStrengthVal');
    // 실제 체결강도(0=매도만, 100=균형, 200%+=매수 압도적 우위)는 0~100 스코어 막대와
    // 척도가 달라 200%를 만땅으로 잡아 절반(50%)이 "균형"에 오도록 매핑한다.
    var realPct = realStrength ? Math.max(0, Math.min(100, realStrength.value / 2)) : null;
    var score = strength ? strength.score : 0;
    if (strengthBar) strengthBar.style.width = (realStrength ? realPct : score) + '%';
    if (strengthVal) strengthVal.textContent = realStrength ? realStrength.value.toFixed(1) + '%' : (strength ? score : '-');

    var note = container.querySelector('#obHudNote');
    if (note) {
      if (maxAsk === 0 && maxBid === 0) {
        note.textContent = '종목을 선택하면 실시간으로 계산됩니다.';
      } else if (maxAsk > maxBid * 1.3) {
        note.textContent = '최대 단일 잔량은 매도 쪽이 큽니다';
      } else if (maxBid > maxAsk * 1.3) {
        note.textContent = '최대 단일 잔량은 매수 쪽이 큽니다';
      } else {
        note.textContent = '양쪽 최대 단일 잔량이 비슷합니다';
      }
      // 2026-08-05: 실제 체결강도(키움 ka10046)가 있으면 이걸 우선 설명한다 - 100 기준
      // 매수/매도 우위를 그대로 알려주는 값이라 매도벽 소진 근사치보다 정확함.
      // 2026-07-28: "매도벽을 미는 중"이라는 문구가 급락 중에도 뜨는 게 이상하다는 지적으로
      // 캔들 방향에 따라 어휘를 분기(위 checkWallBreakthrough 주석 참고 - 감지 로직은 동일,
      // 표현만 다르게) - 이건 실제 체결강도가 없을 때(장 시간 외 등)의 근사치 폴백에만 적용.
      if (realStrength) {
        var v = realStrength.value;
        if (v >= 130) note.textContent += ' · 체결강도 🔥매수 강세 ' + v.toFixed(0) + '%';
        else if (v >= 100) note.textContent += ' · 체결강도 매수 우위 ' + v.toFixed(0) + '%';
        else if (v >= 70) note.textContent += ' · 체결강도 매도 우위 ' + v.toFixed(0) + '%';
        else note.textContent += ' · 체결강도 🔥매도 강세 ' + v.toFixed(0) + '%';
      } else if (strength) {
        if (strength.growing) note.textContent += ' · 매도벽 두꺼워지는 중';
        else if (score >= 70) note.textContent += ' · 추적 잔량 큰 폭 감소';
        else if (score >= 30) note.textContent += ' · 추적 잔량 감소';
      }
    }
  }

  function fetchOrderBook(code) {
    return global.NineHttp.json(VM_ORDER_BOOK_URL + encodeURIComponent(code), {timeoutMs:FETCH_TIMEOUT_MS})
      .then(function (json) { return json.data || null; });
  }

  function fetchQuote(code) {
    if (quoteRequests[code]) return quoteRequests[code];
    var request = global.NineAPI.domesticQuotes([code], {timeoutMs:FETCH_TIMEOUT_MS})
      .then(function (data) { delete quoteRequests[code]; return (data && data[0]) || null; },
            function (err) { delete quoteRequests[code]; throw err; });
    quoteRequests[code] = request;
    return request;
  }

  function fetchChart(code) {
    var cached = chartResponses[code];
    if (cached && Date.now() - cached.t < (cached.data.integratedUnavailable ? 60000 : 5 * 60 * 1000)) return Promise.resolve(cached.data);
    if (chartRequests[code]) return chartRequests[code];
    var request = global.NineAPI.flowChart(code, {request:requestChart, market:'UN', allowKrxFallback:true})
      .then(function (data) {
        delete chartRequests[code];
        if (data && !data.error && Array.isArray(data.daily) && data.daily.length) {
          // 브라우저 캐시도 상한을 둔다. 차트와 호가 요약의 동시 요청은 한 번만 보낸다.
          var keys = Object.keys(chartResponses);
          if (keys.length >= 20) delete chartResponses[keys[0]];
          chartResponses[code] = { t: Date.now(), data: data };
        }
        return data;
      }, function (err) { delete chartRequests[code]; throw err; });
    chartRequests[code] = request;
    return request;
  }

  function requestChart(url) {
    return global.NineHttp.json(url, {timeoutMs:FETCH_TIMEOUT_MS});
  }

  function fetchSummary(code, chartData) {
    // 차트를 같이 그리는 화면(js/stock-search.js)은 같은 일봉을 공용 캐시(chart-data)로 받으려고 공급 함수를 바꿔 끼운다.
    return (chartData ? Promise.resolve(chartData) : (OrderBook.flowChartProvider || fetchChart)(code)).then(function (data) {
        var daily = data && Array.isArray(data.daily) ? data.daily : [];
        var latest = daily.length ? daily[daily.length - 1] : null;
        var previous = daily.length > 1 ? daily[daily.length - 2] : null;
        if (!latest) throw new Error('summary data unavailable');
        return {
          date: latest.date,
          daily: daily,       // 호가 신호의 일봉 맥락(전고·매집봉)용. 이미 받은 시계열이라 추가 요청 없음
          marketScope: data.marketScope || null,
          integratedUnavailable: !!data.integratedUnavailable,
          close: numericOrNull(latest.close),
          open: numericOrNull(latest.open),
          high: numericOrNull(latest.high),
          low: numericOrNull(latest.low),
          volume: numericOrNull(latest.volume),
          previousVolume: previous ? numericOrNull(previous.volume) : null,
          liveVolume: null
        };
      });
  }

  // ---- 렌더링 ----

  function renderBoard(container, book, quote) {
    var board = container.querySelector('#obBoard');
    updateSummary(board,quote);
    if(book && Object.prototype.hasOwnProperty.call(book,'note'))state.lastBookNote=book.note || null;
    if (!book || (!(book.asks || []).length && !(book.bids || []).length)) {
      setBookHint(board,book && book.note || '호가 정보가 없습니다. 공급자 재조회 중입니다.');
      return;
    }

    var asks = validDepth(book.asks).sort(function (a, b) { return b.price - a.price; }).slice(-10);
    var bids = validDepth(book.bids).sort(function (a, b) { return b.price - a.price; }).slice(0, 10);
    if (!asks.length && !bids.length) {
      setBookHint(board,book.note || '현재 수신된 유효 호가가 없습니다. 공급자 재조회 중입니다.');
      return;
    }
    var maxQty = 0;
    asks.forEach(function (r) { if (r.qty > maxQty) maxQty = r.qty; });
    bids.forEach(function (r) { if (r.qty > maxQty) maxQty = r.qty; });
    if (!maxQty) maxQty = 1;

    var priceCls = quote ? signClass(quote.changeRate) : '';
    var priceNum = quote ? Number(quote.price).toLocaleString('ko-KR') + '원' : '-';
    var changeText = quote
      ? (quote.changeRate >= 0 ? '+' : '') + quote.changeRate.toFixed(2) + '% (' + (quote.change >= 0 ? '+' : '') + Number(quote.change).toLocaleString('ko-KR') + '원)'
      : '';

    var headerHtml = '<div class="ob-header">'
      + stockIconHtml(state.code)
      + '<span class="ob-header-name">' + escapeHtml(state.name) + '</span>'
      + '<span class="ob-header-code">(' + escapeHtml(state.code) + ')</span>'
      + '<span class="ob-header-price ' + priceCls + '" data-field="header-price">' + priceNum + '</span>'
      + '<span class="ob-header-change ' + priceCls + '" data-field="header-change">' + (changeText || '') + '</span>'
      + '</div>';

    var summaryHtml = buildSummaryHtml(buildSummaryView(quote));

    var currentRowHtml = '<div class="ob-current-row ' + priceCls + '" data-field="current-row">'
      + '<span data-field="current-price">' + priceNum + '</span>'
      + ' <span class="ob-current-change" data-field="current-change">' + (changeText || '') + '</span>'
      + '</div>';

    var ladderRows = asks.map(function (row, index) { return rowHtml(row, maxQty, 'ask', index + 1); }).join('');
    ladderRows += currentRowHtml;
    ladderRows += bids.map(function (row, index) { return rowHtml(row, maxQty, 'bid', index + 1); }).join('');

    var totalAsk = asks.reduce(function (sum, row) { return sum + row.qty; }, 0);
    var totalBid = bids.reduce(function (sum, row) { return sum + row.qty; }, 0);
    var totalSum = totalAsk + totalBid || 1;
    var askPct = (totalAsk / totalSum * 100).toFixed(1);
    var bidPct = (totalBid / totalSum * 100).toFixed(1);

    var footerHtml = '<div class="ob-footer">'
      // 2026-12-18 사용자 요청(토스형): 호가 아래 구매대기·판매대기 한 줄. 호가 열(매수 왼쪽·매도 오른쪽)과 같은 방향으로 둔다.
      + '<div class="ob-footer-label" title="표시된 매수·매도 호가 잔량 합계"><span class="ob-bid-text ob-footer-side">구매대기 <b data-field="bid-total">' + fmtQty(totalBid) + '</b></span><span class="ob-footer-mid">잔량 합계</span><span class="ob-ask-text ob-footer-side"><b data-field="ask-total">' + fmtQty(totalAsk) + '</b> 판매대기</span></div>'
      + '<div class="ob-footer-bar"><span class="ob-footer-bar-bid" style="width:' + bidPct + '%"></span><span class="ob-footer-bar-ask" style="width:' + askPct + '%"></span></div>'
      + '</div>';

    board.hidden=false;board.setAttribute('data-unavailable','false');board.removeAttribute('data-stale');
    if(state.onBookStatus)state.onBookStatus('',state.code);
    board.innerHTML = (state.onSummary || state.merged ? '' : headerHtml + summaryHtml)
      + '<div class="ob-table ob-table-pairs" aria-label="매도 최대 10호가와 매수 최대 10호가">'
      + '<div class="ob-pair-head"><span class="ob-bid-text">매수 잔량 · 증감</span><span>가격</span><span class="ob-ask-text">매도 잔량 · 증감</span></div>'
      + ladderRows + '</div>'
      + footerHtml
      + buildTradesHtml();
    var currentRow = board.querySelector('[data-field="current-row"]');
    if (currentRow) currentRow.setAttribute('data-dominance', totalBid > totalAsk ? 'bid' : totalAsk > totalBid ? 'ask' : 'balanced');
    drawSilhouette(board, asks, bids);
    rememberDepth(asks, bids);
  }

  // 장외/장애에도 매도·매수 각 10단계 자리를 보존한다. 미수신 가격은 만들지 않는다.
  // 현재가 행은 별도의 참고 행이므로 10개 호가 행을 숨기거나 대체하지 않는다.

  function setBookHint(board,message) {
    board.hidden=false;
    if(state.onBookStatus)state.onBookStatus(message,state.code);
    if(!state.onSummary){board.innerHTML='<div class="ob-hint">'+escapeHtml(message)+'</div>';return;}
    var prior=board.querySelector('.ob-table-pairs');
    if(prior && board.getAttribute('data-unavailable')==='false'){
      board.setAttribute('data-stale','true');
      var existing=board.querySelector('.ob-book-status');
      if(!existing){existing=document.createElement('div');existing.className='ob-book-status';board.prepend(existing);}
      existing.textContent='마지막 수신 호가 · '+message;
      return;
    }
    board.setAttribute('data-unavailable','true');
    var rows=function(side){var html='';for(var i=0;i<10;i++)html+='<div class="ob-row ob-row-'+side+' ob-row-unavailable"><span class="ob-depth">—</span><span class="ob-price">—</span><span class="ob-depth">—</span></div>';return html;};
    var summary=buildSummaryView(),price=summary.current>0?Math.round(summary.current).toLocaleString('ko-KR')+'원':'—';
    board.innerHTML='<div class="ob-book-status" role="status">'+escapeHtml(message)+'</div>'
      +'<div class="ob-table ob-table-pairs" aria-label="매도 10호가와 매수 10호가 · 호가 미수신">'
      +'<div class="ob-pair-head"><span class="ob-bid-text">매수 잔량</span><span>가격</span><span class="ob-ask-text">매도 잔량</span></div>'
      +rows('ask')+'<div class="ob-current-row" data-field="current-row"><span data-field="current-price">'+price+'</span> <span class="ob-current-change" data-field="current-change"></span></div>'
      +rows('bid')+'</div>'+buildTradesHtml();
  }

  function buildSummaryView(quote) {
    var summary = state.summary || {};
    // 거래량과 직전 일봉 대비는 차트와 공유한 일봉 시계열만 사용한다.
    // 시장·거래일이 다를 수 있는 REST/WS 누적량은 별도로 보존한다.
    var liveVolume = quote && Number(quote.volume) > 0
      ? Number(quote.volume)
      : (Number(summary.liveVolume) > 0 ? Number(summary.liveVolume) : null);
    var dailyVolume = numericOrNull(summary.volume);
    if (!(dailyVolume > 0)) dailyVolume = null;
    var previousVolume = numericOrNull(summary.previousVolume);
    var volumeChangePct = previousVolume > 0 && dailyVolume != null
      ? (dailyVolume - previousVolume) / previousVolume * 100
      : null;
    return {
      date: summary.date || null,
      marketScope: summary.marketScope || null,
      integratedUnavailable: !!summary.integratedUnavailable,
      changeRate: numericOrNull(quote && quote.changeRate) != null ? numericOrNull(quote.changeRate) : numericOrNull(state.lastRealtimeQuote && state.lastRealtimeQuote.changeRate),
      current: numericOrNull(quote && quote.price) || numericOrNull(state.lastRealtimeQuote && state.lastRealtimeQuote.price) || numericOrNull(summary.close),
      open: numericOrNull(summary.open),
      high: numericOrNull(summary.high),
      low: numericOrNull(summary.low),
      volume: dailyVolume,
      liveVolume: liveVolume,
      volumeChangePct: volumeChangePct
    };
  }

  function buildSummaryHtml(summary) {
    return '<div class="ob-summary" aria-label="당일 시세 요약">'
      + summaryItemHtml('시가', summary.open, 'price')
      + summaryItemHtml('고가', summary.high, 'price', 'ob-summary-high')
      + summaryItemHtml('저가', summary.low, 'price', 'ob-summary-low')
      + summaryItemHtml('거래량', summary.volume, 'quantity', '', '일봉 거래량')
      + '<div class="ob-summary-item ob-summary-volume-change">'
      + '<span>직전 일봉 거래량 대비</span>'
      + '<b data-summary="volume-change" class="' + volumeChangeClass(summary.volumeChangePct) + '">' + formatVolumeChange(summary.volumeChangePct) + '</b>'
      + '</div>'
      + '</div>';
  }

  function summaryItemHtml(label, value, type, valueClass, displayLabel) {
    return '<div class="ob-summary-item">'
      + '<span>' + (displayLabel || label) + '</span>'
      + '<b data-summary="' + label + '" class="' + (valueClass || '') + '">' + (value == null ? '-' : (type === 'quantity' ? fmtQty(value) : fmtPrice(value))) + '</b>'
      + '</div>';
  }

  function updateSummary(board, quote) {
    var summary = buildSummaryView(quote);
    if(state.onSummary)state.onSummary(summary,state.code);
    if (!board) return;
    if(board.getAttribute('data-unavailable')==='true'){var price=board.querySelector('[data-field="current-price"]');if(price)price.textContent=summary.current>0?Math.round(summary.current).toLocaleString('ko-KR')+'원':'—';}
    var fields = {
      '시가': summary.open == null ? '-' : fmtPrice(summary.open),
      '고가': summary.high == null ? '-' : fmtPrice(summary.high),
      '저가': summary.low == null ? '-' : fmtPrice(summary.low),
      '거래량': summary.volume == null ? '-' : fmtQty(summary.volume),
      'volume-change': formatVolumeChange(summary.volumeChangePct)
    };
    Object.keys(fields).forEach(function (key) {
      var field = board.querySelector('[data-summary="' + key + '"]');
      if (field) {
        field.textContent = fields[key];
        if (key === 'volume-change') field.className = volumeChangeClass(summary.volumeChangePct);
        if (key === '고가') field.className = 'ob-summary-high';
        if (key === '저가') field.className = 'ob-summary-low';
      }
    });
  }

  function numericOrNull(value) {
    if (value == null || value === '') return null;
    var n = Number(value);
    return Number.isFinite(n) ? n : null;
  }

  function fmtPrice(value) {
    return Math.round(Number(value)).toLocaleString('ko-KR') + '원';
  }

  function formatVolumeChange(value) {
    if (value == null || !Number.isFinite(Number(value))) return '-';
    var n = Number(value);
    return (n >= 0 ? '+' : '') + n.toFixed(1) + '%';
  }

  function volumeChangeClass(value) {
    if (value > 0) return 'ob-up';
    if (value < 0) return 'ob-down';
    return 'ob-flat';
  }

  function fmtTime(tm) {
    var s = String(tm == null ? '' : tm).replace(/[^0-9]/g, '');
    if (s.length < 6) return '-';
    return s.slice(0, 2) + ':' + s.slice(2, 4) + ':' + s.slice(4, 6);
  }

  // 실시간 체결과 2초 REST 표본을 한 목록에 섞지 않는다. 표본에는 방향색을 쓰지 않는다.
  function buildTradesHtml() {
    var now = Date.now(), liveAt = pricePrintAt(state.liveTrades[0],now), restAt = pricePrintAt(state.trades[0],now);
    var live = state.liveTrades.length > 0 && !(Number.isFinite(restAt) && now-restAt < 60000
      && (!Number.isFinite(liveAt) || (restAt > liveAt && now-liveAt > 10000)));
    var trades = live ? state.liveTrades : state.trades;
    var rows = trades.map(function (t) {
      var cls = live && t.direction === 'buy' ? 'ob-up' : live && t.direction === 'sell' ? 'ob-down' : 'ob-flat';
      var direction = cls === 'ob-up'
        ? (t.directionSource === 'provider' ? '▲ 매수주도' : '▲ 매수추정')
        : cls === 'ob-down'
          ? (t.directionSource === 'provider' ? '▼ 매도주도' : '▼ 매도추정')
          : live ? '— 방향 미확인' : '— 방향 미제공';
      return '<div class="ob-trade-row">'
        + '<span class="ob-trade-time">' + fmtTime(t.time) + '</span>'
        + '<span class="ob-trade-price ' + cls + '">' + Math.round(t.price).toLocaleString('ko-KR') + '</span>'
        + '<span class="ob-trade-qty ' + cls + '">' + fmtQty(t.qty) + '</span>'
        + '<span class="ob-trade-direction ' + cls + '">' + direction + '</span>'
        + '</div>';
    }).join('');
    // 긴 원본/수신 상세는 툴팁에, 본문에는 최대 두 줄로 읽히는 핵심만 표시한다.
    var detail = live
      ? (state.liveTradeProvider === 'Kiwoom'
          ? '키움 0B 개별 수신 체결 · FID 15 부호 기준 방향 · '
            + (liveScope_() === 'AL' ? '거래소 원본값 수신 · ' : (liveScope_() === 'NX' ? 'NXT' : 'KRX') + ' 단독 등록(통합 등록 거절) · ')
          : '개별 수신 체결 · 통합 시장 방향은 동시 호가 기준 추정 · 거래소별 구분 미제공 · ')
        + state.tradeFeedStatus + ' · 원본 이벤트 ID 없음(중복·누락 가능)'
      : state.trades.length ? 'REST 2초 간격 조회 표본(전체 체결 아님) · 매수·매도 방향 정보 미제공 · ' + state.tradeFeedStatus
      : state.tradeFeedStatus + ' · 수신한 체결부터 표시';
    var note = live
      ? (state.liveTradeProvider === 'Kiwoom'
          ? '키움 0B 실시간' + (liveScope_() === 'AL' ? '' : (liveScope_() === 'NX' ? ' · NXT 단독' : ' · KRX 단독')) + ' · FID 15 방향 · 중복·누락 가능' // 공급자 기준 방향임을 이름으로 밝힌다(2026-10-13 키움 0B 우선 사용)
          : '실시간 · 호가 기준 방향 추정 · 중복·누락 가능')
      : state.trades.length ? 'REST 2초 표본 · 방향 미제공 · 전체 체결 아님'
      : '체결 수신 대기 중';
    if (state.tradeFeedStatus.indexOf('재연결 중') !== -1) {
      note = '실시간 재연결 중 · 기존 체결 일부 누락 가능';
    } else if (state.tradeFeedStatus.indexOf('REST 시세 폴백') !== -1) {
      note = 'REST 시세 대체 수신 · 새 개별 체결 없음';
    } else if (state.tradeFeedStatus.indexOf('연결 중단') !== -1) {
      note = '실시간 연결 중단 · 기존 체결만 표시';
    } else if (!live && !state.trades.length && state.tradeFeedStatus) {
      note = state.tradeFeedStatus;
    }
    var context = tradeSessionState(now);
    if (!live && context && context.fresh && state.trades.length) {
      note = 'REST 체결 수신 · 매수·매도 방향 미제공';
    }
    var empty = '체결 수신 대기 중';
    if (context && context.closed) {
      note = context.session.label + ' · 마지막 수신 기록';
      empty = context.session.label + ' · 표시할 체결 없음';
    } else if (context && context.outside && !context.fresh && !(state.sessionPrices && state.sessionPrices.key === priceSessionKey(now))) {
      note = context.afterRegular ? '정규장 종료 · 마지막 수신 기록' : context.session.label + ' · 마지막 수신 기록';
      empty = context.idle;
    }
    if (context) detail = context.session.label + ' · ' + detail;
    if (state.merged && context && context.closed) note = '';   // 합친 보기는 맨 위 한 줄이 이미 '장 마감'을 알린다.
    return '<div class="ob-trades">'
      + '<div class="ob-trades-title"><span class="ob-trades-label">최근 체결</span>'
      + '<span class="ob-trades-note" title="' + escapeAttr(detail) + '">' + escapeHtml(note) + '</span></div>'
      + '<div class="ob-trades-header"><span>시간</span><span>체결가</span><span>체결량</span><span>체결 방향</span></div>'
      + '<div class="ob-trades-list">' + (rows || '<div class="ob-trade-empty">' + escapeHtml(empty) + '</div>') + '</div>'
      + '</div>';
  }

  function rowHtml(row, maxQty, side, level) {
    var pct = Math.max(2, Math.round(row.qty / maxQty * 100));
    var barCls = side === 'ask' ? 'ob-bar-ask' : 'ob-bar-bid';
    var textCls = side === 'ask' ? 'ob-ask-text' : 'ob-bid-text';
    var delta = depthDelta(side, row.price, row.qty);
    var deltaCls = delta == null ? '' : delta > 0 ? ' ob-delta-up' : delta < 0 ? ' ob-delta-down' : '';
    var deltaText = depthDeltaText(delta);
    var depth = '<span class="ob-depth"><span class="ob-qty ' + textCls + '">' + fmtQty(row.qty) + '</span>'
      + '<span class="ob-delta' + deltaCls + '">' + deltaText + '</span>'
      + '<span class="ob-bar-wrap"><span class="' + barCls + '" style="width:' + pct + '%"></span></span></span>';
    return '<div class="ob-row ob-row-' + side + '" data-level="' + level + '">'
      + (side === 'ask' ? '<span class="ob-depth-empty"></span>' : depth)
      + '<span class="ob-price ' + textCls + '">' + Math.round(row.price).toLocaleString('ko-KR') + '</span>'
      + (side === 'ask' ? depth : '<span class="ob-depth-empty"></span>')
      + '</div>';
  }

  function validDepth(rows) {
    return (Array.isArray(rows) ? rows : []).filter(function (row) {
      return row && row.qty != null && row.qty !== ''
        && Number.isFinite(Number(row.price)) && Number(row.price) > 0
        && Number.isFinite(Number(row.qty)) && Number(row.qty) >= 0;
    });
  }

  function depthDelta(side, price, qty) {
    var previous = state.previousDepth && state.previousDepth[side][String(price)];
    return previous == null ? null : Number(qty) - previous;
  }

  function rememberDepth(asks, bids) {
    var next = { ask: Object.create(null), bid: Object.create(null) };
    asks.forEach(function (row) { next.ask[String(row.price)] = Number(row.qty); });
    bids.forEach(function (row) { next.bid[String(row.price)] = Number(row.qty); });
    state.previousDepth = next;
  }

  // 합친 보기는 변화가 없으면 비운다('259 0'이 한 숫자처럼 읽힌다).
  function depthDeltaText(delta) {
    if (state.merged && !delta) return '';
    return delta == null ? '—' : delta > 0 ? '+' + fmtQty(delta) : fmtQty(delta);
  }

  function setDelta(element, delta) {
    element.textContent = depthDeltaText(delta);
    element.className = 'ob-delta' + (delta > 0 ? ' ob-delta-up' : delta < 0 ? ' ob-delta-down' : '');
  }

  function fmtQty(v) {
    if (v == null || isNaN(v)) return '-';
    return global.NineUI.number(v, {round:true});
  }

  function signClass(rate) {
    if (rate > 0) return 'ob-up';
    if (rate < 0) return 'ob-down';
    return 'ob-flat';
  }

  function escapeHtml(s) { return global.NineUI.escapeHtml(s); }
  function escapeAttr(s) { return escapeHtml(s); }

  // 2026-12-18: 종목 작업 화면의 '오늘 흐름'이 호가창과 같은 체결강도(키움 ka10046)를 함께 보여 주도록 읽기 전용으로 연다.
  function getStrength() {
    var v = state.lastRealStrength && Number(state.lastRealStrength.value);
    return Number.isFinite(v) ? { code: state.code, value: v } : null;
  }

  var OrderBook = { getStrength: getStrength, sweepOrderAmount: sweepOrderAmount, init: init, fetchOrderBook: fetchOrderBook, fetchQuote: fetchQuote, fetchChart: fetchChart, select: selectStock, refreshSummary: refreshSummary, drawSilhouette: drawSilhouette };
  global.OrderBook = OrderBook;

  // init(selector)에 selector 인자가 추가된 뒤로 addEventListener가 콜백에 넘기는
  // Event 객체를 selector로 오인하는 버그가 생겨(실측 발견) 인자 없는 래퍼로 감쌌다.
  function autoInit() { init(); }
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', autoInit);
  } else {
    autoInit();
  }
})(window);
