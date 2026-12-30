/**
 * 국내시장지표 페이지 - 코스피/코스닥 현물지표와 코스피200 주간선물/야간선물을 함께 보여준 뒤,
 * AI가 "선물 간 관계와 현물지수와의 연관성, 특히 야간선물이 다음 거래일 한국 증시에
 * 미치는 영향" 관점으로 해설한다.
 *
 * 2026-07-16 신설. js/overnight-market.js(구 간밤 시황)에서 코스피200 야간선물 카드를
 * 분리해 이 페이지로 옮기고, 코스피200 주간선물을 새로 추가했다.
 *
 * 2026-07-16(2차): 사용자 요청으로 코스피 현물지수 카드를 제거하고 선물(주간+야간)만
 * 남겼다 - 관심지수 리본(js/quick-indices.js)에 코스피 현물이 항상 떠 있어 이 페이지에서
 * 또 보여주는 게 중복이라는 판단. VM도 더는 코스피 현물지수를 수집하지 않는다
 * (scripts/cloud-vm/domestic_futures.py 상단 주석 참고).
 *
 * 데이터 소스:
 * - 코스피200 주간선물(KOSPI200_DAY): 네이버 API, VM이 현재가+최근 90일 일봉 수집
 *   (scripts/cloud-vm/domestic_futures.py).
 * - 코스피200 야간선물(KOSPI200_NIGHT): 한국투자증권(KIS) API, VM이 웹소켓으로 상시 수집
 *   (scripts/cloud-vm/night_futures_ws.py) - js/overnight-market.js와 동일 소스.
 * 둘 다 VM의 /futures 엔드포인트 하나로 묶여서 나온다(js/overnight-market.js와 동일 API,
 * 이 페이지가 쓰는 심볼만 다름).
 *
 * 2026-09-12 사용자 요청으로 참고의견(AI 해설) 섹션을 제거했다. GAS
 * getKospiFuturesAnalysis(?action=kospiFuturesAnalysis)는 다른 화면이 쓰지 않으므로
 * 이 파일에서만 호출이 사라진다(GAS 쪽 함수는 그대로 두었다).
 *
 * 큰 차트는 js/foreign-flow.js의 renderLwChart 패턴(캔들스틱, 크로스헤어 활성화, 축 표시)을
 * 그대로 재사용한다 - js/overnight-market.js의 축 없는 스파크라인과 다르게 여기는 인터랙션을
 * 전부 열어둔 큰 차트가 필요해서다.
 */
(function (global) {
  'use strict';

  var CONTAINER_SELECTOR = '#kospi-futures';
  var FUTURES_API = 'https://goodbyestar.cloud/futures';
  var FETCH_TIMEOUT_MS = 10000;
  // 분봉 응답은 심볼당 최대 1500봉(db_schema.load_future_chart_minute)이라 일봉보다 훨씬 커서
  // 10초로는 장중에 자주 타임아웃됐다(2026-07-31 "시간이 너무 오래걸려서 뜬다" 신고) -
  // 아래 payload 축소와 함께 분봉 요청만 타임아웃을 더 넉넉하게 준다.
  var MINUTE_FETCH_TIMEOUT_MS = 25000;
  // 서버(VM)의 분봉 수집 주기가 5분이라(domestic_futures.py의 _MINUTE_REFRESH_INTERVAL,
  // night_futures_ws.py도 동일) 30초마다 다시 받아도 대부분 같은 데이터다 - 자동 새로고침에서는
  // 최소 이 간격으로만 재요청한다(재시도 버튼처럼 사용자가 직접 요청하면 즉시 재요청).
  var MINUTE_MIN_REFETCH_MS = 60000;
  var REFRESH_INTERVAL_MS = 30000;
  var CHART_HEIGHT = 230;
  // Lightweight Charts는 UNIX 타임스탬프의 시:분을 표시할 때 항상 UTC 기준으로 읽는다(라이브러리
  // 문서화된 동작 - js/stock-search.js가 2026-08-05에 분봉 X축에서 먼저 확인·수정한 것과 동일
  // 원인). 서버(domestic_futures.py/night_futures_ws.py)의 분봉 ts는 정확히 변환된 진짜 UTC초라서
  // 그대로 넣으면 X축에 KST보다 9시간 이른 시각(예: 09:30 대신 00:30)이 찍힌다 - "KST 시:분
  // 숫자를 UTC인 척" 보여줘야 화면에 실제 거래소 시각이 그대로 나오므로, renderChartPanel에서
  // 분봉 point를 만들 때 진짜 UTC초에 이 오프셋을 더해 넣는다(stock-search.js의 문자열+'Z' 트릭과
  // 목적은 같고 시작 표현만 다름 - 여긴 이미 true UTC초라 9시간을 더해 되돌린다).
  var KST_OFFSET_SEC = 9 * 60 * 60;

  var PANEL_ORDER = ['KOSPI200_DAY', 'KOSPI200_NIGHT'];
  var PANEL_LABELS = {
    KOSPI200_DAY: 'KOSPI200 주간선물 (08:45~15:45)',
    KOSPI200_NIGHT: 'KOSPI200 야간선물 (18:00~06:00)'
  };
  // buildQuoteRow/updateMarketStatusBadges가 심볼 -> 세션 종류를 찾을 때 쓴다(아래 isMarketOpen).
  var PANEL_KEY_BY_SYMBOL = { KOSPI200_DAY: 'day', KOSPI200_NIGHT: 'night' };
  // 이 페이지가 실제로 쓰는 심볼만 서버에 요청한다 - /futures는 코스피/코스닥·미국지수·원자재·
  // 환율·채권·코인까지 21개 심볼을 한 번에 주는 공용 엔드포인트인데, 이 페이지는 선물 2개만
  // 쓰면서 나머지 19개 심볼의 일봉까지 매번 받아 응답이 필요 이상으로 컸다(2026-07-31).
  // symbols를 모르는 구버전 서버에 붙어도 파라미터가 무시되고 기존 전체 응답이 와서 동작은 같다.
  var PAGE_SYMBOLS = PANEL_ORDER.join(',') + ',KOSPI200'; // KOSPI200 현물은 시장 베이시스 계산용(시세 표 행에는 싣지 않는다)
  var DAY_RANGE = 250; // 기존 90일 -> 약 1년으로 확대(VM domestic_futures.py 기본 수집 범위와 일치)
  var INTERVAL_LABELS = { minute: '분봉', day: '일봉', week: '주봉' };
  // 2026-07-16: 야간선물도 분봉 지원 추가 - 처음엔 KIS에 소스가 없다고 판단했었으나 공식
  // 예제 저장소에서 TR(FHKIF03020200)을 찾아 실측 확인함(night_futures_ws.py 참고).
  var CHARTS = [
    { key: 'day', symbol: 'KOSPI200_DAY', elId: 'kfChartDay', label: '주간선물 (08:45~15:45)', intervals: ['minute', 'day', 'week'] },
    { key: 'night', symbol: 'KOSPI200_NIGHT', elId: 'kfChartNight', label: '야간선물 (18:00~06:00)', intervals: ['minute', 'day', 'week'] }
  ];
  var OPTION_FLOW_API = 'https://goodbyestar.cloud/option-flow';
  var KOSPI_FUTURES_CSS_URL = ((typeof NineAsset !== 'undefined' && NineAsset.base) || 'https://goodbyestarwars.github.io/tistory-ticker/') + 'css/kospi-futures.css?v=20261231-merge-filters';

  var CHART_EL_BY_KEY = {};
  CHARTS.forEach(function (c) { CHART_EL_BY_KEY[c.key] = c.elId; });

  // 섹션별 펼침/접힘 - localStorage에 저장해 다음 방문에도 유지(예: 야간에는 주간선물을
  // 접어두면 다음에 들어와도 접힌 채로 시작). 기본은 둘 다 펼침.
  function collapseKey(chartKey) { return 'kf_collapsed_' + chartKey + '_v1'; }
  function loadCollapsed(chartKey) {
    if (chartKey === 'day' || chartKey === 'night') return false;
    try { return localStorage.getItem(collapseKey(chartKey)) === '1'; } catch (err) { return false; }
  }
  function saveCollapsed(chartKey, collapsed) {
    try { localStorage.setItem(collapseKey(chartKey), collapsed ? '1' : '0'); } catch (err) { /* 무시 */ }
  }

  var chartInstances = {}; // key -> { chart, series }
  var drawingStates = {};
  var themeObserver = null;
  var refreshTimer = null;

  function resizeKfCharts() {
    global.requestAnimationFrame(function () {
      Object.keys(chartInstances).forEach(function (key) {
        var inst = chartInstances[key];
        if (!inst || !inst.chart || !inst.container || !inst.chart.resize) return;
        var width = inst.container.clientWidth;
        var height = inst.container.clientHeight;
        if (width > 0 && height > 0) {
          try { inst.chart.resize(width, height); } catch (e) { /* 레이아웃 정리 후 다음 요청에서 재시도 */ }
        }
      });
    });
  }
  global.addEventListener('tistory-chart-resize', resizeKfCharts);
  // key -> { interval, dayItem(마지막 일봉 fetch 결과), minuteRows(마지막 분봉 fetch 결과) }
  var panelState = {};
  CHARTS.forEach(function (c) { panelState[c.key] = { interval: c.intervals[0] === 'minute' ? 'day' : c.intervals[0], dayItem: null, minuteRows: null }; });

  // 차트 라이브러리는 공용 로더(skin-shell.js NineUI) 한 곳에서만 받는다(버전·무결성 해시 단일 출처).
  function loadLightweightCharts() { return global.NineUI.loadChartLibrary(); }

  // 티스토리 페이지 HTML에서 전용 CSS <link>가 빠져도 옵션 프로파일 100개 행이 일반
  // 블록으로 풀려 페이지가 수만 px까지 늘어나지 않도록 스크립트가 자기 스타일을 보장한다.
  // 예전 페이지에 버전 없는 링크가 남아 있으면 새 링크를 중복 추가하지 않고 최신 URL로
  // 교체한다.
  function installKospiFuturesStyle() {
    var link = document.getElementById('kf-style')
      || document.querySelector('link[href*="/css/kospi-futures.css"]');
    if (!link) {
      link = document.createElement('link');
      document.head.appendChild(link);
    }
    link.id = 'kf-style';
    link.rel = 'stylesheet';
    if (link.href !== KOSPI_FUTURES_CSS_URL) link.href = KOSPI_FUTURES_CSS_URL;
  }

  function isDark() {
    return document.documentElement.classList.contains('dark');
  }

  // opts: { symbols: 'A,B'(응답에 실을 심볼 제한), timeoutMs }
  function fetchFutures(interval, days, opts) {
    var options = opts || {};
    var url = FUTURES_API + '?interval=' + (interval || 'day') + '&days=' + (days || DAY_RANGE)
      + (options.symbols ? '&symbols=' + encodeURIComponent(options.symbols) : '');
    return global.NineHttp.json(url, {timeoutMs:options.timeoutMs || FETCH_TIMEOUT_MS}).then(function (json) { return json.data || []; });
  }

  function fmtPrice(v) {
    if (v == null || isNaN(v)) return '-';
    return v.toLocaleString('ko-KR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }

  function fmtSigned(v, digits) {
    if (v == null || isNaN(v)) return '-';
    return (v > 0 ? '+' : '') + v.toFixed(digits == null ? 2 : digits);
  }

  function fmtDirection(v, digits) {
    if (v == null || isNaN(v)) return '-';
    var number = Number(v);
    var precision = digits == null ? 2 : digits;
    if (number > 0) return '▲ ' + Math.abs(number).toFixed(precision);
    if (number < 0) return '▼ ' + Math.abs(number).toFixed(precision);
    return (0).toFixed(precision);
  }

  function fmtTime(iso) {
    if (!iso) return '-';
    var d = new Date(iso);
    if (isNaN(d.getTime())) return '-';
    return d.toLocaleTimeString('ko-KR', { hour12: false });
  }

  function escapeHtml(s) { return global.NineUI.escapeHtml(s); }

  // 2026-08-05 요청: "(장 마감)" 배지 - 주간선물 정규장은 09:00~15:45(옵션 수급 설명문의
  // "정규장(09:00~15:45)"과 동일 값, 사용자 확인).
  //
  // 야간선물 마감 시각 정정(2026-08-05, 같은 날 후속): 처음엔 js/quick-indices.js의
  // marketStatus() 주석에 있던 "익일 05:00"을 그대로 가져다 썼는데, 사용자가 실제로
  // 05:20에 야간선물이 아직 거래되는 걸 보고 "장 마감"으로 잘못 뜬다고 리포트 - 실거래
  // 확인 결과 마감은 06:00이었다(참고했던 주석 값 자체가 틀렸던 것, 공식 문서 대조는
  // 못 했지만 실시간 관찰이 오래된 주석보다 신뢰도가 높다고 판단해 이 값으로 정정).
  // quick-indices.js의 marketStatus()에도 같은 05:00이 남아있지만 이번 요청 범위(코스피
  // 선물 페이지) 밖이라 손대지 않았다 - 필요하면 후속으로.
  //
  // js/quick-indices.js에도 비슷한 marketStatus()가 있지만 그쪽은 야간선물 판정에서 요일을
  // 안 따져(mins만 봄) 토요일 저녁·일요일 새벽처럼 실제로는 세션이 없는 구간도 "실시간"으로
  // 잘못 표시한다 - 사용자가 명시적으로 "주말에는 휴장"을 요구해서 여기서는 정확히 따진다.
  // 야간선물은 "평일 저녁에 열려 다음날 새벽에 닫히는" 세션이라 시작(그날이 평일 저녁)과
  // 종료(전날이 평일이었던 새벽, 즉 오늘이 화~토)를 따로 확인해야 토요일 밤(금요일 세션의
  // 정상 연장)은 열림으로, 일요일 새벽(토요일엔 세션이 없었으므로)은 닫힘으로 구분된다.
  // 2026-09-05: 세션 경계와 휴장일 표를 js/skin-shell.js의 MarketHours로 옮겼다.
  // 지수선물 정규장은 현물(15:30)보다 15분 늦은 15:45에 끝나고, 야간은 18:00~익일 06:00.
  function isMarketOpen(panelKey) {
    var hours = window.MarketHours;
    if (!hours) return false;
    var futures = hours.krFutures();
    return panelKey === 'day' ? futures.phase === 'regular' : futures.phase === 'night';
  }

  // 한국거래소 파생상품 야간장은 세션 시작일이 휴일이면 열리지 않는다. 날짜 계산은
  function isSessionHoliday(panelKey) {
    var hours = window.MarketHours;
    if (!hours) return false;
    return panelKey === 'night' ? hours.isNightSessionHoliday() : hours.isKrHoliday();
  }

  // 가격 fetch 성공/실패와 무관하게(시각은 API 응답 없이도 계산 가능) 항상 최신 상태를
  // 반영하도록 배지 갱신을 렌더 결과가 아니라 별도 타이머(REFRESH_INTERVAL_MS)로 돌린다.
  function updateMarketStatusBadges(container) {
    PANEL_ORDER.forEach(function (symbol) {
      var badge = container.querySelector('.kf-stat-status[data-symbol="' + symbol + '"]');
      if (!badge) return;
      var panelKey = PANEL_KEY_BY_SYMBOL[symbol];
      if (!panelKey || isMarketOpen(panelKey)) {
        badge.textContent = '';
      } else {
        badge.textContent = isSessionHoliday(panelKey) ? '(휴장)' : '(장 마감)';
      }
    });
  }

  function buildShell() {
    var panelRows = PANEL_ORDER.map(function (symbol) {
      return '<tr data-symbol="' + symbol + '"><th scope="row">' + escapeHtml(PANEL_LABELS[symbol])
        + ' <span class="kf-stat-status" data-symbol="' + symbol + '"></span></th>'
        + '<td colspan="4" class="kf-loading">불러오는 중...</td></tr>';
    }).join('');
    var panelCards = '<table class="kf-quote-table" aria-label="선물 지수">'
      + '<caption class="kf-visually-hidden">선물 지수</caption>'
      + '<thead><tr><th scope="col">지수</th><th scope="col">현재가</th><th scope="col">전일 대비</th><th scope="col">등락률</th><th scope="col">미결제약정 (증감)</th></tr></thead>'
      + '<tbody>' + panelRows + '</tbody></table>';

    var sections = CHARTS.map(function (c) {
      var toggleHtml = '<div class="kf-interval-toggle" data-chart-key="' + c.key + '"'
        + '><div class="kf-interval-tabs">' + c.intervals.map(function (iv) {
          return '<button type="button" class="kf-interval-btn' + (iv === panelState[c.key].interval ? ' active' : '') + '" data-interval="' + iv + '">' + INTERVAL_LABELS[iv] + '</button>';
        }).join('') + '</div>'
        + '<div class="kf-draw-buttons"><button type="button" class="kf-draw-toggle kf-line-toggle" aria-pressed="false" title="왼쪽 시작점에서 오른쪽 끝점까지 끌면 직선이 완성됩니다.">직선</button>'
        + '<button type="button" class="kf-draw-toggle kf-circle-toggle" aria-pressed="false" title="왼쪽 위에서 오른쪽 아래로 끌면 동그라미가 완성됩니다.">동그라미</button>'
        + '<button type="button" class="kf-draw-toggle kf-box-toggle" aria-pressed="false" title="끌어서 박스를 그리면 이름을 입력할 수 있습니다.">박스</button>'
        + '<button type="button" class="kf-draw-toggle kf-hline-toggle" aria-pressed="false" title="차트를 누르면 가로선이 생기고, 선을 끌면 이동합니다.">가로선</button>'
        + '<button type="button" class="kf-draw-toggle kf-pencil-toggle" aria-pressed="false" title="누른 채로 움직여 형광펜처럼 굵고 비치게 칠합니다.">형광펜</button>'
        + '<button type="button" class="kf-draw-toggle kf-pen-toggle" aria-pressed="false" title="누른 채로 움직여 연필처럼 가는 선을 자유롭게 그립니다.">연필</button>'
        + '<button type="button" class="kf-draw-clear" title="그린 도형을 모두 지웁니다.">지우기</button></div>'
        + '</div>';
      // 2026-12-24 사용자 요청: 차트별 숨기기 버튼 제거(예전에 접어 둔 저장값도 쓰지 않는다).
      return '<div class="kf-section" data-section-key="' + c.key + '">'
        + '<div class="kf-section-head">'
        + '<div class="kf-section-title">' + escapeHtml(c.label) + '</div>'
        + '</div>'
        + '<div class="kf-section-body">'
        + toggleHtml
        + '<div class="kf-chart" id="' + c.elId + '" style="height:' + CHART_HEIGHT + 'px"></div>'
        + '</div>'
        + '</div>';
    }).join('');

    // 2026-10-12: 국내 탭의 큰 블록 규격(css/market-indicators.css .mi-block)을 따른다 - 04 선물지표, 05 옵션 수급(buildOptionSection).
    return ''
      + '<section class="mi-block kf-block kf-section' + (loadCollapsed('futures') ? ' kf-collapsed' : '') + '" data-section-key="futures" data-mi-block="futures">'
      + buildBlockHead('03', 'KOSPI200 선물지표', '', '<button type="button" class="kf-collapse-btn" data-chart-key="futures" aria-expanded="' + (!loadCollapsed('futures')) + '">' + (loadCollapsed('futures') ? '펼치기' : '숨기기') + '</button>')
      + '<div class="kf-futures-body"' + (loadCollapsed('futures') ? ' hidden' : '') + '>'
      + '<div class="mi-block-desc">KOSPI200 주간선물(08:45~15:45)과 야간선물(18:00~06:00, 2025-06-09 한국거래소 야간시장)의 시세·미결제약정과 차트입니다.</div>'
      + '<div class="mi-sub"><div class="mi-sub-title">주간·야간 선물 시세</div>'
      + '<div class="mi-sub-cap">현재가, 전일 대비, 등락률과 미결제약정(증감)입니다.</div>'
      + '<div class="kf-panel" id="kfPanel">' + panelCards + '<div class="kf-quote-asof" id="kfQuoteAsof"></div></div></div>'
      + '<div class="mi-sub"><div class="kf-chart-grid">' + sections + '</div></div>'
      + '<div class="mi-sub kf-flow" data-kf-flow><div class="mi-sub-title">투자자별 선물 순매수</div>'
      + '<div class="mi-sub-cap">KOSPI200 주간선물 당일 누적 순매수입니다. 선 위를 누르면 그 시각의 값과 직전 30분 구간 증감이 보입니다. 자료가 약 20분 늦어 마감 최종값은 16시 무렵 끝점에 반영됩니다.</div>'
      + '<div class="kf-duo kf-flow-body"><div class="kf-duo-side"><div class="kf-flow-readout" data-kf-flow-readout aria-live="polite"></div>'
      + '<div class="hff-selected-kpis" data-kf-flow-kpis></div></div>'
      + '<div class="kf-duo-main" data-kf-flow-chart><div class="kf-loading">불러오는 중...</div></div></div></div>'
      + '<div class="mi-sub"><div class="mi-sub-title">시장 베이시스</div>'
      + '<div class="mi-sub-cap">주간선물 − KOSPI200 현물입니다. +는 선물이 현물보다 높고 −는 낮다는 뜻이며, 만기가 가까울수록 0에 수렴합니다. 이론가 대비 괴리나 방향 예측이 아닙니다.</div>'
      + '<div class="kf-basis" id="kfBasis"><div class="kf-loading">불러오는 중...</div></div></div>'
      + '</div>'
      + '</section>'
      + buildOptionSection();
  }

  // 큰 블록 머리: 번호 + 제목(+ 상태 문구) + 오른쪽 버튼. 헤딩 태그 대신 role=heading 을 써서 스킨의 제목 서체 규칙을 받지 않게 한다.
  function buildBlockHead(no, name, extraHtml, buttonHtml) {
    return '<div class="mi-block-head"><div class="mi-block-title" role="heading" aria-level="3"><span class="mi-block-no">' + no
      + '</span><span class="mi-block-name">' + escapeHtml(name) + (extraHtml || '') + '</span></div>' + (buttonHtml || '') + '</div>';
  }

  // ---- 투자자별 선물 순매수(2026-12-23) ----
  // 그림과 상자는 홈과 같은 js/investor-flow.js(InvestorFlow)를 쓰고, 데이터도 같은 /futures/investor-flow 다.
  var FLOW_API = 'https://goodbyestar.cloud/futures/investor-flow';
  var FLOW_SCRIPT = ((typeof NineAsset !== 'undefined' && NineAsset.base) || 'https://goodbyestarwars.github.io/tistory-ticker/') + 'js/investor-flow.js?v=20261223-futures-final';
  var flowData = null, flowSlot = null, flowRequestedAt = 0, flowScriptJob = null;

  function ensureFlowModule() {
    if (global.InvestorFlow && global.InvestorFlow.futuresKpis) return Promise.resolve();
    if (!flowScriptJob) flowScriptJob = new Promise(function (resolve, reject) {
      var script = document.createElement('script');
      script.src = FLOW_SCRIPT;
      script.onload = function () { resolve(); };
      script.onerror = function () { flowScriptJob = null; reject(new Error('investor-flow')); };
      document.head.appendChild(script);
    });
    return flowScriptJob;
  }

  function refreshFuturesFlow(container) {
    if (Date.now() - flowRequestedAt < 300000) return;
    flowRequestedAt = Date.now();
    Promise.all([global.NineHttp.json(FLOW_API, { timeoutMs: 15000 }), ensureFlowModule()]).then(function (results) {
      var env = results[0];
      flowData = (env && env.data) || env || {};
      renderFuturesFlow(container);
    }).catch(function () {
      flowRequestedAt = 0;
      var box = container.querySelector('[data-kf-flow-chart]');
      if (box && !flowData) box.innerHTML = '<div class="kf-error">투자자 수급을 불러오지 못했어요.</div>';
    });
  }

  function renderFuturesFlow(container) {
    var box = container.querySelector('[data-kf-flow-chart]'), shared = global.InvestorFlow;
    if (!box || !flowData || !shared) return;
    box.innerHTML = shared.futuresChart(flowData.observations, { date: flowData.historyDate, unit: flowData.unit });
    selectFuturesSlot(container, flowSlot);
  }

  // slot 이 없으면(또는 더 이상 없는 시각이면) 마지막 관측을 고른다. 최신을 보던 상태는 새 자료에서도 최신을 따라간다.
  function selectFuturesSlot(container, slot) {
    var shared = global.InvestorFlow;
    if (!shared || !flowData) return;
    var rows = shared.futuresRows(flowData.observations, flowData.historyDate);
    var last = rows[rows.length - 1];
    var row = rows.filter(function (r) { return r.slot === slot; })[0] || last;
    flowSlot = row && row !== last ? row.slot : null;
    container.querySelectorAll('[data-kf-flow] [data-futures-slot]').forEach(function (node) {
      node.classList.toggle('is-selected', !!row && Number(node.getAttribute('data-futures-slot')) === row.slot);
    });
    var clock = function (ts) { return new Date(ts * 1000).toLocaleTimeString('en-GB', { timeZone: 'Asia/Seoul', hour: '2-digit', minute: '2-digit' }); };
    var readout = container.querySelector('[data-kf-flow-readout]');
    if (readout) readout.textContent = !row ? '관측 이력 대기'
      : flowData.historyDate + ' · ' + (row.previousTs ? clock(row.previousTs) + ' → ' : '') + clock(row.ts) + ' 관측' + (flowData.stale ? ' · 지연' : '');
    var kpis = container.querySelector('[data-kf-flow-kpis]');
    if (kpis) kpis.innerHTML = shared.futuresKpis(row, { unit: flowData.unit });
  }

  function wireFuturesFlow(container) {
    function pick(event) {
      var plot = event.target.closest && event.target.closest('[data-kf-flow] .hff-combined-plot');
      if (!plot || !flowData || !global.InvestorFlow) return;
      var box = plot.getBoundingClientRect();
      if (!box.width) return;
      var at = Math.max(0, Math.min(14, ((event.clientX - box.left) / box.width * 100 - 4) / 92 * 14));
      var rows = global.InvestorFlow.futuresRows(flowData.observations, flowData.historyDate);
      if (!rows.length) return;
      selectFuturesSlot(container, rows.reduce(function (best, r) { return Math.abs(r.slot - at) < Math.abs(best.slot - at) ? r : best; }, rows[0]).slot);
    }
    var section = container.querySelector('[data-kf-flow]');
    if (!section) return;
    section.addEventListener('click', pick);
    section.addEventListener('pointermove', function (e) { if (e.pointerType !== 'touch') pick(e); });
  }

  // ---- 옵션 수급(콜/풋 OI 원자료) ----
  // 외국인/기관/개인별 신규·청산 분리는 KIS/키움 어디에도 그런 API가 없어(2026-07-16 조사)
  // 콜 전체/풋 전체 단위로만 "미결제약정(OI) 증감" 기준 신규·청산 우세를 원자료 카드로 보여준다 -
  // 개별 투자자 매수/매도 방향까지는 알 수 없다는 걸 설명 문구로 명시한다.
  var OPTION_SIDES = [
    { key: 'CALL', label: '콜옵션' },
    { key: 'PUT', label: '풋옵션' }
  ];

  function buildOptionSection() {
    var cards = OPTION_SIDES.map(function (s) {
      return '<div class="kf-opt-card" data-side="' + s.key + '">'
        + '<div class="kf-opt-title">' + escapeHtml(s.label) + ' <small title="' + (s.key === 'CALL' ? '정해진 행사가로 살 수 있는 권리입니다. 콜 거래에는 매수자와 매도자가 모두 있습니다.' : '정해진 행사가로 팔 수 있는 권리입니다. 풋 거래에는 매수자와 매도자가 모두 있습니다.') + '">(' + (s.key === 'CALL' ? '살 권리' : '팔 권리') + ')</small></div>'
        + '<div class="kf-opt-body kf-loading">' + global.NineUI.spinner() + '불러오는 중...</div>'
        + '</div>';
    }).join('');
    var collapsed = loadCollapsed('option');
    return '<section class="kf-section mi-block' + (collapsed ? ' kf-collapsed' : '') + '" data-section-key="option" data-mi-block="option">'
      + buildBlockHead('04', '콜·풋 거래량 및 미결제약정(OI) 분석', ' <span class="kf-option-title-meta">만기 확인 중</span>',
        '<button type="button" class="kf-collapse-btn" data-chart-key="option" aria-label="' + (collapsed ? '펼치기' : '숨기기') + '">' + (collapsed ? '펼치기' : '숨기기') + '</button>')
      + '<div class="mi-block-desc">KOSPI200 옵션 콜·풋의 거래량·미결제약정(OI) 증감과 행사가별 분포입니다.</div>'
      + '<div class="kf-section-body">'
      + '<div class="mi-sub"><div class="kf-option-intro"><div class="mi-sub-title">콜·풋 거래량·남아 있는 계약 수</div>'
      + '<div class="mi-sub-cap">거래량은 거래된 계약 수, 미결제약정(OI)은 아직 청산되거나 만기가 끝나지 않은 계약 수입니다. 단위는 계약입니다.</div>'
      + '<div class="mi-sub-cap">OI 증감은 제공값(비교 기준 미확인)입니다. 직전 수집값을 빼서 계산한 수치가 아닙니다.</div>'
      + '</div><div class="kf-opt-grid" id="kfOptGrid">' + cards + '</div></div>'
      + '<div class="mi-sub kf-option-profile" id="kfOptionProfile">'
      + '<div class="kf-option-profile-head"><b title="행사가(미리 정한 지수 수준)마다 거래된 계약 수와 남아 있는 계약 수가 얼마나 모여 있는지 보여주는 분포도입니다.">행사가별 콜·풋 프로파일</b><span>OI · 거래량</span></div>'
      + '<div class="kf-option-profile-loading">' + global.NineUI.spinner() + '행사가별 데이터를 불러오는 중...</div>'
      + '</div>'
      + '<details class="mi-sub"><summary>용어 쉽게 보기 · 거래량 / OI / 행사가 / 콜·풋</summary>'
      + '<p class="mi-sub-cap">콜은 정해진 가격으로 살 권리, 풋은 팔 권리입니다. 행사가(예: 950)는 권리를 행사할 때 적용하는 KOSPI200 지수 수준으로, 옵션 자체의 거래 가격이 아닙니다.</p>'
      + '<p class="mi-sub-cap">거래량은 당일 누적 거래 계약 수입니다. 같은 계약이 여러 번 거래될 수 있어 남아 있는 계약 수(OI)와 다릅니다. OI 증가는 남아 있는 계약 수가 늘었다는 뜻이며 신규 매수량을 뜻하지 않습니다. OI 증감의 +는 증가, −는 감소입니다.</p>'
      + '<p class="mi-sub-cap">행사가별 프로파일은 가격대별 분포도입니다. 왼쪽은 콜, 오른쪽은 풋이며 진한 막대는 OI, 연한 막대는 거래량입니다. 각 막대는 조회 범위 내 같은 지표의 최댓값을 기준으로 하므로 OI 막대와 거래량 막대의 길이를 직접 비교하지 마세요.</p></details>'
      + '<div class="kf-opt-desc">이 화면의 API는 투자자 유형(외국인·기관·개인)별 매수·매도 구분을 제공하지 않아, '
      + '조회된 콜·풋 미결제약정(OI) 증감을 보여드립니다. OI 증가는 미결제 계약 증가, 감소는 계약 감소이며, '
      + '콜·풋 종류와 OI 증감만으로 투자자의 매수·매도 또는 시장 상승·하락 방향을 판단할 수 없습니다. '
      + '합계와 행사가별 프로파일은 상단에 표시한 행사가 조회 범위이며 전체 시장 합계가 아닙니다. 현물 부근 조회에 실패하면 전광판의 콜·풋 각 최대 100건으로 범위가 축소됩니다. '
      + '30분 주기 REST 스냅샷이고 업데이트 시각은 자료 수집 시각입니다. 야간 체결 반영을 보장하지 않습니다.</div></div>'
      + '</section>';
  }

  // 2026-07-20: 콜은 정상 거래되는데 풋만 거래량 0(+OI증감 0)이 종일 이어지는 현상을
  // 실측 확인(전광판 TR/개별종목조회 TR 둘 다 동일값 - KIS 쪽 데이터 문제로 추정, 원인
  // 불명). 이 상태를 "보합"(실제로 거래됐는데 방향성이 없다는 뜻)으로 보여주면 오해를
  // 유발하므로, 거래량 자체가 0이면 "데이터 미제공"으로 구분해서 보여준다.
  //
  // 2026-07-21: "옵션 수급 표현 방식 개선 작업지시서" 반영 - 예전엔 순값 부호만 보고
  // "신규 진입 우세"/"청산 우세"라고만 표시했는데, 콜/풋 어느 쪽인지를 안 섞어서 보면
  // "청산"이 실제로는 상승(콜)/하락(풋) 중 어느 방향 포지션이 청산되는 건지 알 수 없어
  // 오해 소지가 있었다. 지시서는 투자자 유형별 매수/매도-신규/청산 4분류 원 데이터를
  // 전제하지만 그런 세분화 API는 없다(위 buildOptionSection 설명문 참고) - 대신 이미
  // 갖고 있는 side(콜=상승 관련/풋=하락 관련)와 oi_change 부호(신규/청산)만으로 지시서의
  // "최종 상태 표시" 4개 라벨(상승 포지션 확대/청산, 하락 포지션 확대/청산)과 동일한
  // 결과를 만들 수 있어 그 방식으로 구현 - 매수/매도 거래량을 따로 추정하지 않는다.
  function optTendency(row, side) {
    if (!row) return { label: '-', cls: 'kf-zero' };
    var oiChange = row.oi_change;
    if (oiChange == null) return { label: 'OI 증감 미제공', cls: 'kf-zero' };
    if (oiChange > 0) return { label: '미결제약정 증가', cls: 'kf-pos' };
    if (oiChange < 0) return { label: '미결제약정 감소', cls: 'kf-neg' };
    return { label: '미결제약정 변화 없음', cls: 'kf-zero' };
  }

  function buildOptCardBody(row, side) {
    if (!row) return '<div class="kf-opt-body">데이터 없음</div>';
    var t = optTendency(row, side);
    var sign = row.oi_change > 0 ? '+' : '';
    return '<div class="kf-opt-body">'
      + '<span class="kf-opt-tendency ' + t.cls + '" title="제공 OI 증감의 부호입니다. 비교 기준 미확인 · 직전 수집 대비 아님. 증가해도 매수 우세나 상승을 뜻하지 않습니다.">' + t.label + '</span>'
      + '<div class="kf-opt-row"><span title="당일 누적 거래 계약 수입니다. 같은 계약의 반복 거래도 포함합니다.">거래량</span><b>' + Math.round(row.volume || 0).toLocaleString('ko-KR') + '</b></div>'
      + '<div class="kf-opt-row"><span title="아직 청산되거나 만기가 끝나지 않은 계약 수입니다. 매수량이나 매도량이 아닙니다.">미결제약정(OI)</span><b>' + Math.round(row.oi || 0).toLocaleString('ko-KR') + '</b></div>'
      + '<div class="kf-opt-row"><span title="제공 증감값의 합계입니다. 비교 기준 미확인 · 직전 수집 대비 아님.">OI 증감</span><b class="' + t.cls + '">' + (row.oi_change == null ? '미제공' : sign + Math.round(row.oi_change).toLocaleString('ko-KR')) + '</b></div>'
      + '<div class="kf-opt-updated nt-stamp">' + ((window.NineTime && window.NineTime.updated(row.updated_at)) || ('업데이트 ' + fmtTime(row.updated_at))) + '</div>'
      + '</div>';
  }

  // 콜·풋 카드 사이(2026-12-23 사용자 요청): 세로선 대신 항목마다 숫자가 더 큰 쪽을 향해 벌어진 부등호를 둔다.
  // 계약에는 늘 매수자와 매도자가 있어 '어느 쪽이 유리하다'는 뜻은 아니다.
  function markOptionCompare(container, call, put) {
    var card = container.querySelector('.kf-opt-card[data-side="PUT"]');
    if (!card || !call || !put) return;
    var rows = card.querySelectorAll('.kf-opt-row');
    [['volume', '거래량'], ['oi', '미결제약정'], ['oi_change', 'OI 증감']].forEach(function (item, i) {
      var a = call[item[0]], b = put[item[0]];
      if (!rows[i] || a == null || b == null) return;
      a = Math.round(a); b = Math.round(b);
      var el = document.createElement('i');
      el.className = 'kf-opt-cmp ' + (a > b ? 'is-call' : a < b ? 'is-put' : 'is-same');
      el.textContent = a > b ? '>' : a < b ? '<' : '=';
      el.title = item[1] + (a > b ? ': 콜이 더 큼' : a < b ? ': 풋이 더 큼' : ': 같음');
      el.setAttribute('role', 'img');
      el.setAttribute('aria-label', el.title);
      rows[i].appendChild(el);
    });
  }

  function fetchOptionFlow() {
    return global.NineHttp.json(OPTION_FLOW_API, {timeoutMs:FETCH_TIMEOUT_MS}).then(function (json) { return json.data || {}; });
  }

  function refreshOptionFlow(container) {
    KospiFutures.fetchOptionFlow().then(function (bySide) {
      var optionMeta = container.querySelector('.kf-option-title-meta');
      if (optionMeta) {
        var sourceLabel = bySide.websocket ? ' · WS 실시간 보강' : ' · REST 스냅샷';
        optionMeta.textContent = (bySide.maturity_label || '최근월물') + sourceLabel + optionScopeLabel(bySide.scope);
      }
      OPTION_SIDES.forEach(function (s) {
        var card = container.querySelector('.kf-opt-card[data-side="' + s.key + '"]');
        if (!card) return;
        card.querySelector('.kf-opt-body').outerHTML = buildOptCardBody(bySide[s.key], s.key);
      });
      markOptionCompare(container, bySide.CALL, bySide.PUT);
      renderOptionProfile(container.querySelector('#kfOptionProfile'), bySide.strikes || []);
    }).catch(function () {
      container.querySelectorAll('.kf-opt-card').forEach(function (card) {
        var body = card.querySelector('.kf-opt-body');
        if (body && body.classList.contains('kf-loading')) {
          body.outerHTML = '<div class="kf-opt-body kf-error">옵션 수급을 불러오지 못했어요.</div>';
        }
      });
      var profile = container.querySelector('#kfOptionProfile');
      if (profile) profile.innerHTML = '<div class="kf-option-profile-head"><b title="행사가(미리 정한 지수 수준)마다 거래된 계약 수와 남아 있는 계약 수가 얼마나 모여 있는지 보여주는 분포도입니다.">행사가별 콜·풋 프로파일</b></div>'
        + '<div class="kf-option-profile-empty">행사가별 옵션 데이터를 불러오지 못했어요.</div>';
    });
  }

  // 집계 범위를 밝힌다: ATM 창이면 행사가 범위, 전광판 상위 100행 폴백이면 참고 불가 경고(2026-10-16 - 이 폴백은 늘 콜 우세로 보인다).
  function optionScopeLabel(scope) {
    if (!scope) return '';
    if (scope.mode === 'ATM_WINDOW') {
      return ' · 행사가 ' + fmtOptionNumber(scope.strike_min) + '~' + fmtOptionNumber(scope.strike_max) + ' 합계(현물 ±' + fmtOptionNumber(scope.window_pct) + '%)';
    }
    return ' · 중앙 행사가 누락(전광판 100행 제한) - 콜/풋 비교 참고 불가';
  }

  function fmtOptionNumber(value) {
    var n = Number(value);
    if (!isFinite(n)) return '-';
    return n.toLocaleString('ko-KR', { maximumFractionDigits: 1 });
  }

  function optionBar(value, max, tone, label) {
    var ratio = max > 0 ? Math.max(0, Math.min(100, Number(value || 0) / max * 100)) : 0;
    return '<div class="kf-option-bar-wrap">'
      + '<span class="kf-option-bar ' + tone + '" style="width:' + ratio.toFixed(2) + '%"></span>'
      + '<small>' + label + ' ' + fmtOptionNumber(value) + '</small>'
      + '</div>';
  }

  // 콜·풋 각각 OI가 가장 많은 행사가 한 줄(2026-12-23 사용자 요청). 조회 범위 안에서만 비교하며 지지·저항을 단정하지 않는다.
  function optionPeakLine(rows) {
    var parts = [['CALL', '콜', 'call'], ['PUT', '풋', 'put']].map(function (side) {
      var best = null;
      rows.forEach(function (row) {
        if (row.side === side[0] && Number(row.oi) > 0 && (!best || Number(row.oi) > Number(best.oi))) best = row;
      });
      return best ? '<span class="' + side[2] + '">' + side[1] + ' 최다 <b>' + fmtOptionNumber(Number(best.strike)) + '</b> <small>OI ' + Math.round(best.oi).toLocaleString('ko-KR') + '</small></span>' : '';
    }).join('');
    return parts ? '<p class="kf-option-peak" title="조회한 행사가 범위에서 미결제약정(OI)이 가장 많은 행사가입니다. 매수·매도 방향이나 지지·저항을 뜻한다고 확정할 수 없습니다.">' + parts + '</p>' : '';
  }

  function renderOptionProfile(mount, rows) {
    if (!mount) return;
    var usable = (rows || []).filter(function (row) {
      return row && row.strike != null && (Number(row.oi) || Number(row.volume));
    });
    if (!usable.length) {
      mount.innerHTML = '<div class="kf-option-profile-head"><b title="행사가(미리 정한 지수 수준)마다 거래된 계약 수와 남아 있는 계약 수가 얼마나 모여 있는지 보여주는 분포도입니다.">행사가별 콜·풋 프로파일</b><span>OI · 거래량</span></div>'
        + '<div class="kf-option-profile-empty">행사가별 원자료가 아직 없습니다. 옵션 수급 수집이 한 번 실행되면 표시됩니다.</div>';
      return;
    }
    var byStrike = {};
    usable.forEach(function (row) {
      var key = String(Number(row.strike));
      if (!byStrike[key]) byStrike[key] = { strike: Number(row.strike), CALL: null, PUT: null };
      byStrike[key][row.side] = row;
    });
    var points = Object.keys(byStrike).map(function (key) { return byStrike[key]; })
      .sort(function (a, b) { return b.strike - a.strike; });
    var maxOi = Math.max.apply(null, usable.map(function (r) { return Number(r.oi) || 0; })) || 1;
    var maxVol = Math.max.apply(null, usable.map(function (r) { return Number(r.volume) || 0; })) || 1;
    var body = points.map(function (point) {
      var call = point.CALL || {};
      var put = point.PUT || {};
      return '<div class="kf-option-profile-row">'
        + '<div class="kf-option-profile-side call">'
        + optionBar(call.oi, maxOi, 'oi', 'OI') + optionBar(call.volume, maxVol, 'volume', '거래')
        + '</div>'
        + '<b class="kf-option-strike">' + fmtOptionNumber(point.strike) + '</b>'
        + '<div class="kf-option-profile-side put">'
        + optionBar(put.oi, maxOi, 'oi', 'OI') + optionBar(put.volume, maxVol, 'volume', '거래')
        + '</div>'
        + '</div>';
    }).join('');
    mount.innerHTML = '<div class="kf-option-profile-head"><b title="행사가(미리 정한 지수 수준)마다 거래된 계약 수와 남아 있는 계약 수가 얼마나 모여 있는지 보여주는 분포도입니다.">행사가별 콜·풋 프로파일</b>'
      + '<span><i class="call-dot"></i>콜&nbsp;&nbsp; <i class="put-dot"></i>풋 · 진한 막대 OI / 연한 막대 거래량</span></div>'
      + optionPeakLine(usable)
      + '<div class="kf-option-profile-labels"><span>콜옵션</span><b title="옵션의 권리를 행사할 때 적용하는 KOSPI200 지수 수준입니다. 옵션 자체의 거래 가격이 아닙니다.">행사가</b><span>풋옵션</span></div>'
      + '<div class="kf-option-profile-scroll">' + body + '</div>';
  }

  function buildQuoteRow(item, symbol) {
    var hasPrice = item && typeof item.price === 'number';
    var tone = !hasPrice ? 'kf-zero' : item.change_rate > 0 ? 'kf-pos' : item.change_rate < 0 ? 'kf-neg' : 'kf-zero';
    return ''
      + '<tr data-symbol="' + escapeHtml(symbol) + '">'
      + '<th scope="row">' + escapeHtml(PANEL_LABELS[symbol] || symbol)
      + ' <span class="kf-stat-status" data-symbol="' + escapeHtml(symbol) + '"></span></th>'
      + '<td class="kf-stat-price ' + tone + '">' + (hasPrice ? fmtPrice(item.price) : '데이터 없음') + '</td>'
      + (hasPrice
        ? '<td class="kf-stat-change ' + tone + '">' + fmtDirection(item.change, 2) + '</td>'
          + '<td class="kf-stat-change ' + tone + '">' + fmtDirection(item.change_rate, 2) + '%</td>'
          + '<td class="kf-stat-oi">' + (item.oi == null ? '-' : Math.round(item.oi).toLocaleString('ko-KR'))
            + (item.oi_change == null ? '' : ' <span class="' + (item.oi_change > 0 ? 'kf-pos' : item.oi_change < 0 ? 'kf-neg' : 'kf-zero') + '">(' + fmtSigned(Number(item.oi_change), 0) + ')</span>')
            + '</td>'
        : '<td colspan="3" class="kf-error">데이터 없음</td>')
      + '</tr>';
  }

  // js/foreign-flow.js의 lwcThemeOptions와 동일 패턴 - 9bolt 스킨 다크모드(html.dark 토글)를
  // MutationObserver로 감지해 차트에도 반영한다.
  function chartThemeOptions() {
    if (global.MarketChartStyle) return global.MarketChartStyle.theme(isDark());
    var line = global.NineUI.chartTone('line');
    return {
      // TODO: attributionLogo:false는 Apache 2.0 라이선스상 NOTICE 고지+tradingview.com
      // 링크를 사이트 어딘가에 별도로 넣어야 함(js/overnight-market.js, js/foreign-flow.js와
      // 동일한 미해결 TODO - 사용자가 나중에 문서 만들 예정).
      layout: { background: { color: 'transparent' }, textColor: global.NineUI.chartTone('sub'), attributionLogo: false },
      grid: {
        vertLines: { color: line },
        horzLines: { color: line }
      },
      rightPriceScale: { borderColor: line },
      timeScale: { borderColor: line }
    };
  }

  function chartPriceFormatter(v) {
    return v == null || isNaN(v) ? '' : v.toLocaleString('ko-KR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }

  function mergeOptions(a, b) {
    var out = {};
    for (var k in a) out[k] = a[k];
    for (var k2 in b) out[k2] = b[k2];
    return out;
  }

  function kfDrawingStorageKey(key, interval) {
    return 'tistory-ticker:kf-drawings:' + key + ':' + interval;
  }

  // 2026-10-16 사용자 요청: 그리기 도구를 공통 차트(js/chart-drawing.js)와 같게 - 끌어서 그리는 직선·동그라미·박스·가로선·연필.
  // 이 화면 전용 클릭-클릭 구현은 걷어 내고 공통 엔진(NineChartDrawing.attach)을 지연 로드해 붙인다. 저장 키·옛 저장값({lines, circles})은 그대로 읽는다.
  var CHART_CORE_URL = ((typeof NineAsset !== 'undefined' && NineAsset.base) || 'https://goodbyestarwars.github.io/tistory-ticker/') + 'js/chart-core.js?v=20261229-volume-ma-bold';

  function loadChartDrawing() {
    var loads = global.__nineChartLoads = global.__nineChartLoads || {};
    var corePromise;
    if (global.NineChartCore) corePromise = Promise.resolve(global.NineChartCore);
    else if (loads.core) corePromise = loads.core;
    else {
      loads.core = corePromise = new Promise(function (resolve, reject) {
        var existing = document.querySelector('script[data-nine-chart="core"]');
        var script = existing || document.createElement('script');
        script.addEventListener('load', function () { resolve(global.NineChartCore); });
        script.addEventListener('error', function () { loads.core = null; if (script.remove) script.remove(); reject(new Error('차트 엔진 로드 실패')); });
        if (!existing) {
          script.src = CHART_CORE_URL;
          script.async = true;
          script.setAttribute('data-nine-chart', 'core');
          document.head.appendChild(script);
        }
      });
    }
    return corePromise.then(function (core) { return core.loadModule('drawing'); });
  }

  function drawingBars(points) {
    return (points || []).map(function (p) { return { date: p.time, close: p.close }; });
  }

  var KF_DRAWING_STORE = {
    key: function (code, tf) { return kfDrawingStorageKey(code, tf); },
    kinds: ['lines', 'paths', 'circles', 'hlines', 'boxes'],
    legacyArray: true
  };

  function kfDrawingButtons(element) {
    var section = element.closest ? element.closest('.kf-section') : null;
    var find = function (cls) { return section ? section.querySelector(cls) : null; };
    return {
      line: find('.kf-line-toggle'), circle: find('.kf-circle-toggle'), box: find('.kf-box-toggle'),
      hline: find('.kf-hline-toggle'), pencil: find('.kf-pencil-toggle'), pen: find('.kf-pen-toggle'), clear: find('.kf-draw-clear')
    };
  }

  function setupKfDrawing(key, element, chart, series, interval, points) {
    destroyKfDrawing(key);
    var state = { key: key, interval: interval, ctl: null, points: points, detached: false };
    drawingStates[key] = state;
    loadChartDrawing().then(function (Drawing) {
      if (state.detached || drawingStates[key] !== state || !document.body.contains(element)) return;
      // 다른 렌더가 같은 칸의 DOM을 이미 갈아엎어 이 차트가 화면에서 떨어졌다면(예: 스크립트가 두 번 실행된 모바일) 붙이지 않는다.
      var chartEl = chart.chartElement ? chart.chartElement() : null;
      if (chartEl && !element.contains(chartEl)) return;
      var section = element.closest('.kf-section');
      if (section) state.candleStyleOff = global.NineChartCore.installCandleStyle(chart, series, section.querySelector('.kf-draw-buttons'));
      state.ctl = Drawing.attach({
        core: global.NineChartCore, container: element, chart: chart, series: series, bars: drawingBars(state.points),
        key: key, timeframe: interval,
        className: 'kf-drawing-layer', ariaLabel: '차트 그리기 영역',
        bounds: 'container', point: 'anchored', tools: ['line', 'pencil', 'pen', 'circle', 'box', 'hline'],
        buttons: kfDrawingButtons(element), store: KF_DRAWING_STORE,
        style: { stroke: '#e11d48', dots: true, previewDash: true },
        sync: false
      });
    }).catch(function () { /* 공통 엔진을 못 받아도 차트는 그대로 */ });
  }

  function refreshKfDrawing(key, points) {
    var state = drawingStates[key];
    if (!state) return;
    state.points = points;
    if (state.ctl && !state.ctl.detached) {
      state.ctl.shapes.bars = drawingBars(points);
      state.ctl.schedule(true);
    }
  }

  function destroyKfDrawing(key) {
    var state = drawingStates[key];
    if (!state) return;
    state.detached = true;
    if (state.candleStyleOff) state.candleStyleOff();
    if (state.ctl) state.ctl.detach();
    drawingStates[key] = null;
  }

  function destroyChart(key) {
    var inst = chartInstances[key];
    if (!inst) return;
    if (inst.rangeSaveTimer) clearTimeout(inst.rangeSaveTimer);
    destroyKfDrawing(key);
    try { inst.chart.remove(); } catch (e) { /* 이미 제거된 DOM이면 무시 */ }
    delete chartInstances[key];
  }

  // ---- 확대·이동(zoom/pan) 구간 유지 ----
  // 2026-07-31: 확대해 둔 차트가 30초 자동 새로고침이나 페이지 새로고침 때마다 전체 구간으로
  // 되돌아간다는 신고 대응. 섹션 접힘(collapseKey)과 동일하게 localStorage에 차트별·주기별로
  // 보이는 구간을 저장하고 다시 그릴 때 복원한다(주기마다 따로 저장해 분봉/일봉/주봉이 서로
  // 확대 상태를 덮어쓰지 않게 한다).
  function rangeKey(chartKey, interval) { return 'kf_range_' + chartKey + '_' + interval + (interval === 'minute' ? '_v1' : '_5y_v1'); }

  function pad2(n) { return (n < 10 ? '0' : '') + n; }

  // LWC 시간값은 분봉이면 epoch초(number), 일·주봉이면 'YYYY-MM-DD' 문자열인데
  // getVisibleRange()가 business day를 {year,month,day} 객체로 주는 경우도 있어 문자열로 통일한다.
  function normalizeTime(t) {
    if (typeof t === 'number' || typeof t === 'string') return t;
    if (t && t.year && t.month && t.day) return t.year + '-' + pad2(t.month) + '-' + pad2(t.day);
    return null;
  }

  // 같은 주기 안에서는 number끼리 또는 문자열끼리만 비교되므로(분봉=epoch초, 일·주봉=날짜문자열)
  // 문자열 비교로도 시간 순서가 그대로 유지된다.
  function timeLte(a, b) {
    if (typeof a === 'number' && typeof b === 'number') return a <= b;
    return String(a) <= String(b);
  }

  function loadSavedRange(chartKey, interval) {
    try {
      var raw = localStorage.getItem(rangeKey(chartKey, interval));
      if (!raw) return null;
      var parsed = JSON.parse(raw);
      if (!parsed || parsed.from == null || parsed.to == null) return null;
      return parsed;
    } catch (err) { return null; }
  }

  function saveRange(chartKey, interval, range) {
    if (!range) return;
    var from = normalizeTime(range.from);
    var to = normalizeTime(range.to);
    if (from == null || to == null) return;
    try {
      localStorage.setItem(rangeKey(chartKey, interval), JSON.stringify({ from: from, to: to }));
    } catch (err) { /* 무시 */ }
  }

  // 저장된 구간이 지금 데이터 범위와 아예 겹치지 않으면(오래 지난 값) 전체 보기로 시작한다.
  //
  // 2026-08-05: 분봉은 저장된 확대 구간이 없는 첫 방문 때 fitContent()로 최근 3~4거래일치
  // (최대 1500봉, db_schema.load_future_chart_minute 상한)를 한 화면에 다 보여줬는데,
  // 그러면 캔들이 지나치게 촘촘해져서 Lightweight Charts가 X축에 날짜 경계("30일", "31일",
  // "8월")만 듬성듬성 찍고 시:분 눈금은 사실상 하나도 안 그린다("X축 시간이 분단위로
  // 안나온다" 리포트 - 앞서 KST_OFFSET_SEC로 고친 시간대 버그와는 별개의 원인이었음, 실측은
  // scratchpad에서 실제 lightweight-charts 5.2.0 라이브러리로 확인). 분봉은 저장된 구간이
  // 없을 때 fitContent 대신 "가장 최근 캔들이 속한 하루"로만 기본 구간을 좁힌다 - 나머지
  // 이전 거래일 데이터는 그대로 남아있어 확대 축소/좌로 이동하면 보인다.
  function applySavedRange(chart, chartKey, interval, points) {
    var saved = loadSavedRange(chartKey, interval);
    if (saved && timeLte(saved.from, points[points.length - 1].time) && timeLte(points[0].time, saved.to)) {
      // 2026-12-25 사용자 요청: 저장한 것은 확대 정도(보이던 봉 수)만 쓰고 오른쪽 끝은 항상 최신 봉.
      // 날짜 구간을 그대로 되살리면 며칠·몇 달 전 구간에서 차트가 멈춰 보였다.
      var bars = points.filter(function (p) { return timeLte(saved.from, p.time) && timeLte(p.time, saved.to); }).length;
      if (bars > 1) {
        try {
          chart.timeScale().setVisibleLogicalRange({ from: points.length - bars - 0.5, to: points.length - 0.5 });
          return;
        } catch (err) { /* 아래 폴백으로 진행 */ }
      }
    }
    if (interval === 'minute') {
      // KST_OFFSET_SEC 보정으로 point.time은 "KST 벽시계 값을 UTC인 척" 넣어둔 것이라,
      // UTC 게터(getUTCFullYear 등)로 읽으면 그대로 KST 날짜가 나온다.
      var lastTime = points[points.length - 1].time;
      var lastDate = new Date(lastTime * 1000);
      var dayStart = Date.UTC(lastDate.getUTCFullYear(), lastDate.getUTCMonth(), lastDate.getUTCDate(), 0, 0, 0) / 1000;
      var dayEnd = dayStart + 24 * 60 * 60;
      var sameDay = points.filter(function (p) { return p.time >= dayStart && p.time < dayEnd; });
      if (sameDay.length > 1) {
        try {
          chart.timeScale().setVisibleRange({ from: sameDay[0].time, to: sameDay[sameDay.length - 1].time });
          return;
        } catch (err) { /* 아래 fitContent로 폴백 */ }
      }
    }
    chart.timeScale().fitContent();
  }

  // 백엔드(KIS stck_bsop_date, 네이버 localDate)가 전부 'YYYYMMDD' 포맷을 주는데
  // Lightweight Charts는 business day 문자열로 'YYYY-MM-DD'(대시 포함)를 요구한다.
  function toLwcTime(yyyymmdd) {
    return yyyymmdd.slice(0, 4) + '-' + yyyymmdd.slice(4, 6) + '-' + yyyymmdd.slice(6, 8);
  }

  // 일봉 배열을 ISO 주(월요일 시작) 단위로 묶어 주봉을 만든다 - 서버에 새 엔드포인트를
  // 만들지 않고 이미 받아온 일봉으로 클라이언트에서 처리(주봉 소스가 Naver에 없는 것도 실측
  // 확인됨 - domestic_futures.py 상단 주석 참고).
  function resampleWeekly(dailyRows) {
    var weeks = [];
    var byWeekKey = {};
    dailyRows.forEach(function (r) {
      var d = new Date(r.date.slice(0, 4) + '-' + r.date.slice(4, 6) + '-' + r.date.slice(6, 8) + 'T00:00:00');
      var dow = d.getDay() || 7; // 일요일(0) -> 7로 바꿔 월요일(1) 시작 주 계산
      var monday = new Date(d);
      monday.setDate(d.getDate() - dow + 1);
      var weekKey = monday.toISOString().slice(0, 10);
      var bucket = byWeekKey[weekKey];
      if (!bucket) {
        bucket = { time: weekKey, open: r.open, high: r.high, low: r.low, close: r.close };
        byWeekKey[weekKey] = bucket;
        weeks.push(bucket);
      } else {
        bucket.high = Math.max(bucket.high, r.high);
        bucket.low = Math.min(bucket.low, r.low);
        bucket.close = r.close;
      }
    });
    return weeks;
  }

  function renderBigChart(key, points, interval) {
    var container = document.getElementById(CHART_EL_BY_KEY[key]);
    if (!container) return;
    if (!points || points.length < 2) {
      destroyChart(key);
      container.innerHTML = '<div class="kf-chart-error">차트 데이터가 없습니다.</div>';
      return;
    }
    // 같은 주기 차트가 이미 살아 있으면 remove/재생성하지 않고 데이터만 갈아끼운다 -
    // 차트를 새로 만들면 사용자가 확대해 둔 구간이 매번 초기화되기 때문(setData는 현재
    // 보이는 구간을 유지한다). 캔버스 존재도 같이 확인한다 - 로딩·에러 문구로 innerHTML이
    // 덮인 뒤라면 인스턴스만 남고 DOM은 사라진 상태일 수 있다.
    var live = chartInstances[key];
    if (live && live.interval === interval && live.container === container && container.querySelector('canvas')) {
      try {
        live.series.setData(points);
        refreshKfDrawing(key, points);
        return;
      } catch (err) { /* 재사용 실패 시 아래에서 새로 만든다 */ }
    }
    loadLightweightCharts().then(function (LWC) {
      if (!document.body.contains(container)) return;
      destroyChart(key);
      container.innerHTML = '';

      var chart = LWC.createChart(container, mergeOptions(chartThemeOptions(), {
        autoSize: true,
        height: CHART_HEIGHT,
        crosshair: { mode: LWC.CrosshairMode.Normal },
        timeScale: { timeVisible: interval === 'minute', secondsVisible: false, borderVisible: false },
        localization: { priceFormatter: chartPriceFormatter }
      }));

      // 봉·축 글자 색은 관리자 '색상 설정'을 따르고 다크 전환·설정 변경 때 다시 입힌다(다른 차트와 같은 봉).
      var series = chart.addSeries(LWC.CandlestickSeries, global.NineUI.candleColors());
      global.NineUI.onChartColors(chart, function () {
        series.applyOptions(global.NineUI.candleColors());
        chart.applyOptions({ layout: { textColor: chartThemeOptions().layout.textColor } });
      });
      series.setData(points);

      var inst = { chart: chart, series: series, interval: interval, container: container, rangeSaveTimer: null };
      chartInstances[key] = inst;
      applySavedRange(chart, key, interval, points);

      // 사용자가 확대·이동할 때마다 현재 구간을 저장(디바운스) - 페이지를 새로고침해도 복원된다.
      setupKfDrawing(key, container, chart, series, interval, points);
      chart.timeScale().subscribeVisibleTimeRangeChange(function () {
        if (inst.rangeSaveTimer) clearTimeout(inst.rangeSaveTimer);
        inst.rangeSaveTimer = setTimeout(function () {
          if (chartInstances[key] !== inst) return;
          try { saveRange(key, interval, chart.timeScale().getVisibleRange()); } catch (err) { /* 무시 */ }
        }, 500);
      });
    }).catch(function () {
      container.innerHTML = '<div class="kf-chart-error">차트 라이브러리를 불러오지 못했어요.</div>';
    });
  }

  // panelState[cfg.key].interval에 맞춰 캐시된 데이터로 다시 그린다(재요청 없음 - 일봉/주봉은
  // 이미 받아온 dayItem을, 분봉은 이미 받아온 minuteRows를 그대로 씀).
  function renderChartPanel(cfg) {
    var st = panelState[cfg.key];
    if (global.MarketChartHistory) {
      var element=document.getElementById(cfg.elId), note=element && element.parentNode.querySelector('.market-history-caption');
      if (element && !note) { note=document.createElement('small'); note.className='market-history-caption'; element.insertAdjacentElement('afterend',note); }
      if (note) note.textContent=st.interval === 'minute' ? '최근 분봉' : global.MarketChartHistory.caption(st.dayItem && st.dayItem.chart);
    }
    if (st.interval === 'minute') {
      var rows = (st.minuteRows || []).filter(function (r) { return r.ts != null; });
      // KST_OFFSET_SEC: 위 상수 설명 참고 - X축에 실제 거래소(KST) 시:분이 나오도록 보정.
      var points = rows.map(function (r) { return { time: r.ts + KST_OFFSET_SEC, open: r.open, high: r.high, low: r.low, close: r.close }; });
      renderBigChart(cfg.key, points, 'minute');
      return;
    }
    var dayRows = (st.dayItem && st.dayItem.chart) || [];
    if (st.interval === 'week') {
      var weekPts = resampleWeekly(dayRows);
      renderBigChart(cfg.key, weekPts, 'week');
      return;
    }
    var dayPts = dayRows.map(function (r) { return { time: toLwcTime(r.date), open: r.open, high: r.high, low: r.low, close: r.close }; });
    renderBigChart(cfg.key, dayPts, 'day');
  }

  var minuteInflight = null;  // 주간·야간 두 패널이 같은 분봉 응답 하나를 공유(예전엔 각자 따로 요청)
  var minuteFetchedAt = 0;

  // 분봉 요청은 이 함수 하나로만 나간다. 원래는 패널마다 30초마다 같은 요청을 각각 던져
  // (요청 2배 + 응답에 안 쓰는 심볼 19개 일봉까지 포함) 자주 타임아웃됐다 - 요청을 공유하고
  // days=1 + symbols로 payload를 줄이고, 서버 수집 주기(5분)를 감안해 재요청 간격도 둔다.
  // 반환값 true면 응답으로 캐시를 갱신했고, false면 최근 값이 있어 요청을 건너뛴 것이다.
  function fetchMinuteShared(force) {
    if (minuteInflight) return minuteInflight;
    if (!force && minuteFetchedAt && Date.now() - minuteFetchedAt < MINUTE_MIN_REFETCH_MS) {
      return Promise.resolve(false);
    }
    minuteInflight = KospiFutures.fetchFutures('minute', 1, {
      symbols: PAGE_SYMBOLS,
      timeoutMs: MINUTE_FETCH_TIMEOUT_MS
    }).then(function (items) {
      minuteFetchedAt = Date.now();
      minuteInflight = null;
      // 응답 하나에 두 심볼이 다 들어 있으니 요청한 패널만이 아니라 전부 갱신한다.
      CHARTS.forEach(function (c) {
        var item = (items || []).filter(function (it) { return it.symbol === c.symbol; })[0];
        if (item) panelState[c.key].minuteRows = item.chart || [];
      });
      return true;
    }).catch(function (err) {
      minuteInflight = null;
      throw err;
    });
    return minuteInflight;
  }

  // 2026-07-31: 30초 주기 자동 새로고침(refresh -> renderAll)도 interval이 'minute'이면
  // 매번 이 함수를 다시 타는데, 기존엔 요청 시작과 동시에 이미 떠 있던 차트를 지우고
  // "불러오는 중..."으로 덮었다가 실패하면 그대로 에러로 덮어써서 - 처음 로딩은 잘 되다가
  // 이후 새로고침 때 차트가 통째로 에러로 바뀌는 원인이었다. 일봉/주봉이 캐시된 dayItem을
  // 재사용하는 것과 같은 방식으로, 이미 받아온 minuteRows가 있으면 백그라운드에서 갱신만
  // 시도하고 실패해도 기존 차트를 그대로 둔다.
  function loadMinuteAndRender(cfg, force) {
    var container = document.getElementById(CHART_EL_BY_KEY[cfg.key]);
    var st = panelState[cfg.key];
    var hasCached = !!(st.minuteRows && st.minuteRows.length);
    if (container && !hasCached) container.innerHTML = '<div class="kf-chart-error">분봉 불러오는 중...</div>';
    fetchMinuteShared(force).then(function () {
      if (st.interval === 'minute') renderChartPanel(cfg);
    }).catch(function () {
      if (!hasCached && container && st.interval === 'minute') showMinuteError(cfg, container);
    });
  }

  // 최초 로딩 실패 때만 에러를 띄우고, 페이지 전체를 새로고침하지 않고 이 자리에서 다시 받을 수
  // 있게 재시도 버튼을 준다(새로고침은 다른 차트까지 다시 그리게 되므로).
  function showMinuteError(cfg, container) {
    container.innerHTML = '<div class="kf-chart-error">분봉을 불러오지 못했어요. '
      + '<button type="button" class="kf-retry-btn">다시 시도</button></div>';
    var btn = container.querySelector('.kf-retry-btn');
    if (btn) btn.addEventListener('click', function () { loadMinuteAndRender(cfg, true); });
  }

  function wireIntervalToggles(container) {
    container.querySelectorAll('.kf-interval-toggle').forEach(function (toggle) {
      var key = toggle.getAttribute('data-chart-key');
      var cfg = CHARTS.filter(function (c) { return c.key === key; })[0];
      if (!cfg) return;
      toggle.querySelectorAll('.kf-interval-btn').forEach(function (btn) {
        btn.addEventListener('click', function () {
          var interval = btn.getAttribute('data-interval');
          if (panelState[key].interval === interval) return;
          panelState[key].interval = interval;
          toggle.querySelectorAll('.kf-interval-btn').forEach(function (b) { b.classList.toggle('active', b === btn); });
          if (interval === 'minute' && !(panelState[key].minuteRows && panelState[key].minuteRows.length)) {
            loadMinuteAndRender(cfg);
          } else {
            renderChartPanel(cfg);
          }
        });
      });
    });
  }

  // ---- 시장 베이시스(주간선물 - KOSPI200 현물) - 2026-11-21 사용자 승인 1단계 ----
  // 시장 베이시스는 만기가 가까울수록 0에 수렴하고, 네이버 FUT는 만기일(3·6·9·12월 둘째 목요일) 다음 거래일에
  // 새 월물로 바뀐다(2025-09~2026-09 일봉 실측: 만기 다음 날 베이시스가 +1~+8p 튐). 그래서 달력만으로 만기 주간·
  // 새 월물 첫날을 구분해 표시하고 막대를 이어 해석하지 않는다. 이론 베이시스(CD금리·배당 반영)와 선행성은 이 단계 밖이다.
  var BASIS_BAR_DAYS = 60; // 그래프에 보여 줄 최근 거래일 수
  var BASIS_MAX_SKEW_MS = 2 * 60 * 1000;   // 선물·현물 시세 시점이 이보다 벌어지면 실시간 베이시스를 만들지 않는다
  var BASIS_MAX_AGE_MS = 20 * 60 * 1000;   // 더 오래된 시세는 장중 현재값으로 쓰지 않는다
  function basisPad(n) { return (n < 10 ? '0' : '') + n; }
  function basisYmd(date) { return String(date.getUTCFullYear()) + basisPad(date.getUTCMonth() + 1) + basisPad(date.getUTCDate()); }
  function basisSecondThursday(year, month) {
    var first = new Date(Date.UTC(year, month - 1, 1)), offset = (4 - first.getUTCDay() + 7) % 7;
    return basisYmd(new Date(Date.UTC(year, month - 1, 1 + offset + 7)));
  }
  // dates: 오름차순 거래일(YYYYMMDD). 둘째 목요일이 휴장이면 그 이전 마지막 거래일을 만기로 본다. 자료 범위 밖 만기는 만들지 않는다.
  function basisExpiries(dates) {
    if (!dates || !dates.length) return [];
    var first = Number(dates[0].slice(0, 4)), last = Number(dates[dates.length - 1].slice(0, 4)), out = [];
    for (var y = first; y <= last; y++) {
      [3, 6, 9, 12].forEach(function (m) {
        var nominal = basisSecondThursday(y, m), actual = null;
        if (nominal < dates[0] || nominal > dates[dates.length - 1]) return;
        for (var i = 0; i < dates.length && dates[i] <= nominal; i++) actual = dates[i];
        if (actual && out.indexOf(actual) < 0) out.push(actual);
      });
    }
    return out;
  }
  function basisMonday(ymd) {
    var d = new Date(Date.UTC(Number(ymd.slice(0, 4)), Number(ymd.slice(4, 6)) - 1, Number(ymd.slice(6, 8))));
    d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
    return basisYmd(d);
  }
  // 선물·현물 일봉을 날짜로 맞춰 종가 베이시스를 만든다. phase: normal | week(만기 주간) | expiry(만기일) | roll(새 월물 첫날)
  function basisSeries(futRows, spotRows) {
    var spotBy = {};
    (spotRows || []).forEach(function (r) { if (r && r.date && isFinite(Number(r.close)) && Number(r.close) > 0) spotBy[r.date] = Number(r.close); });
    var rows = [];
    (futRows || []).forEach(function (r) {
      if (!r || !r.date || !isFinite(Number(r.close)) || Number(r.close) <= 0 || !(r.date in spotBy)) return;
      rows.push({ date: r.date, fut: Number(r.close), spot: spotBy[r.date] });
    });
    rows.sort(function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : 0; });
    var expiries = basisExpiries(rows.map(function (r) { return r.date; }));
    rows.forEach(function (r, i) {
      r.basis = r.fut - r.spot;
      r.pct = r.basis / r.spot * 100;
      r.phase = 'normal';
      expiries.forEach(function (e) {
        if (r.date === e) r.phase = 'expiry';
        else if (r.date < e && r.date >= basisMonday(e) && r.phase === 'normal') r.phase = 'week';
        else if (i > 0 && rows[i - 1].date === e) r.phase = 'roll';
      });
    });
    return rows;
  }
  // 장중 현재 베이시스: 선물·현물이 모두 최근이고 시점 차이가 작을 때만 만든다. 아니면 이유를 돌려준다(0이나 이전 값으로 채우지 않는다).
  function basisNow(fut, spot, nowMs) {
    function price(q) { var v = q && q.price != null ? Number(q.price) : NaN; return isFinite(v) && v > 0 ? v : null; }
    // 2026-11-30: 공급자 시세 기준 시각(source_at)이 있으면 그것으로 비교한다. 네이버 주간선물은 약 20분 늦은 시계라
    // 서버 수신 시각(updated_at)으로 비교하면 20분 전 선물과 지금 현물을 짝지어 틀린 현재 베이시스를 만들었다.
    function at(q) { var v = q && (q.source_at || q.updated_at), t = v ? new Date(v).getTime() : NaN; return isFinite(t) ? t : null; }
    var f = price(fut), s = price(spot), tf = at(fut), ts = at(spot);
    if (f == null || s == null) return { reason: 'missing' };
    if (tf == null || ts == null) return { reason: 'time' };
    if (nowMs - Math.min(tf, ts) > BASIS_MAX_AGE_MS) return { reason: 'stale' };
    if (Math.abs(tf - ts) > BASIS_MAX_SKEW_MS) return { reason: 'skew' };
    return { fut: f, spot: s, basis: f - s, pct: (f - s) / s * 100, at: Math.max(tf, ts) };
  }
  function basisKstToday(nowMs) {
    var d = new Date(nowMs + 9 * 3600 * 1000);
    return { ymd: basisYmd(d), minutes: d.getUTCHours() * 60 + d.getUTCMinutes() };
  }
  // 오늘 장중 일봉은 선물(15:45)·현물(15:30) 마감 시각이 달라 종가 베이시스로 쓰지 않는다.
  // 2026-11-30: 네이버 주간선물은 약 20분 늦게 오므로 벽시계 15:50만으로는 마감 전 값이 '종가'로 들어갔다. 선물 시세의
  // 공급자 장 상태(source_status)가 오늘 날짜의 CLOSE일 때만 오늘 행을 쓴다(실측: 마감 뒤 시각은 마지막 체결 15:34로 돌아간다).
  // 공급자 상태가 없는 이전 서버 응답은 기존 15:50 기준을 유지한다.
  function basisClosedRows(rows, nowMs, futItem) {
    var k = basisKstToday(nowMs), src = futItem && futItem.source_at ? new Date(futItem.source_at).getTime() : NaN;
    var finalToday = futItem && futItem.source_status !== undefined
      ? futItem.source_status === 'CLOSE' && isFinite(src) && basisKstToday(src).ymd === k.ymd
      : k.minutes >= 15 * 60 + 50;
    return rows.filter(function (r) { return !(r.date === k.ymd && !finalToday); });
  }
  var BASIS_PHASE_LABEL = { week: '만기 주간', expiry: '만기일', roll: '새 월물 첫날' };
  function basisDateLabel(ymd) { return ymd.slice(2, 4) + '.' + ymd.slice(4, 6) + '.' + ymd.slice(6, 8); }
  function basisTone(v) { return v > 0 ? 'is-up' : v < 0 ? 'is-down' : ''; }
  // 2026-11-21 사용자 지시: 그래프는 검은 선, 이어 볼 수 없는 구간(만기 주간·새 월물 첫날)은 선 없이 회색 점으로만 표시한다. 값은 그대로 그린다.
  function basisLineSvg(rows) {
    var shown = rows.slice(-BASIS_BAR_DAYS), W = 720, H = 140, pad = 8, n = shown.length;
    if (n < 2) return '';
    var max = 0.5;
    shown.forEach(function (r) { if (r.phase === 'normal') max = Math.max(max, Math.abs(r.basis)); });
    max *= 1.15;
    var mid = H / 2, step = W / n;
    function pt(i) { return ((i + 0.5) * step).toFixed(1) + ',' + (mid - Math.max(-1, Math.min(1, shown[i].basis / max)) * (mid - pad)).toFixed(1); }
    // 정상일끼리 이어지는 구간만 검은 선으로 잇고, 그 밖의 날은 점으로만 찍는다.
    var runs = [], run = [], dotPath = '';
    shown.forEach(function (r, i) {
      if (r.phase === 'normal') { run.push(pt(i)); return; }
      if (run.length) { runs.push(run); run = []; }
      dotPath += 'M' + pt(i) + 'h0';
    });
    if (run.length) runs.push(run);
    var hits = shown.map(function (r, i) {
      var label = basisDateLabel(r.date) + ' 베이시스 ' + fmtSigned(r.basis, 2) + 'p (' + fmtSigned(r.pct, 2) + '%)' + (BASIS_PHASE_LABEL[r.phase] ? ' · ' + BASIS_PHASE_LABEL[r.phase] : '');
      return '<rect class="kf-bs-hit" x="' + (i * step).toFixed(1) + '" y="0" width="' + step.toFixed(1) + '" height="' + H + '"><title>' + label + '</title></rect>';
    }).join('');
    var lines = runs.map(function (pts) {
      return pts.length > 1 ? '<polyline class="kf-bs-line" points="' + pts.join(' ') + '"/>'
        : '<circle class="kf-bs-dot" cx="' + pts[0].split(',')[0] + '" cy="' + pts[0].split(',')[1] + '" r="1.6"/>';
    }).join('');
    // 길이 0인 경로에 둥근 선 끝을 주면 가로세로 비율이 달라져도 찌그러지지 않는 점이 된다.
    var dots = dotPath ? '<path class="kf-bs-pt" d="' + dotPath + '"/>' : '';
    return '<svg class="kf-bs-svg" viewBox="0 0 ' + W + ' ' + H + '" preserveAspectRatio="none" role="img" aria-label="최근 ' + n + '거래일 종가 베이시스 선 그래프">'
      + '<line class="kf-bs-zero" x1="0" x2="' + W + '" y1="' + mid + '" y2="' + mid + '"/>' + lines + dots + hits + '</svg>';
  }
  function buildBasisHtml(futItem, spotItem, nowMs) {
    var now = basisNow(futItem, spotItem, nowMs), nowHtml;
    if (now.reason) {
      var why = now.reason === 'skew' ? '선물과 현물 시세의 시점이 달라' : now.reason === 'stale' ? '장이 열려 있지 않거나 시세가 오래돼' : now.reason === 'time' ? '시세 시각을 확인할 수 없어' : '현물(KOSPI200) 시세가 아직 없어';
      nowHtml = '<div class="kf-bs-now is-empty">' + why + ' 실시간 베이시스는 표시하지 않습니다. 아래는 일별 종가 기준입니다.</div>';
    } else {
      nowHtml = '<div class="kf-bs-now"><span class="kf-bs-now-label">현재 베이시스</span><strong class="' + basisTone(now.basis) + '">' + fmtSigned(now.basis, 2) + 'p</strong>'
        + '<span class="' + basisTone(now.pct) + '">' + fmtSigned(now.pct, 2) + '%</span>'
        + '<small>선물 ' + fmtPrice(now.fut) + ' · 현물 ' + fmtPrice(now.spot) + ' · ' + fmtTime(new Date(now.at).toISOString()) + ' 기준</small></div>';
    }
    var rows = basisClosedRows(basisSeries(futItem && futItem.chart, spotItem && spotItem.chart), nowMs, futItem);
    if (rows.length < 2) return nowHtml + '<div class="kf-chart-error">일별 선물·현물 자료가 아직 부족합니다.</div>';
    var recent = rows.slice(-8).reverse();
    var normal = rows.filter(function (r) { return r.phase === 'normal'; }).slice(-20);
    var avg = normal.length ? normal.reduce(function (a, r) { return a + r.basis; }, 0) / normal.length : null;
    var table = '<table class="kf-bs-table"><thead><tr><th scope="col">기준일</th><th scope="col">선물 종가</th><th scope="col">현물 종가</th><th scope="col">베이시스</th><th scope="col">%</th></tr></thead><tbody>'
      + recent.map(function (r) {
        return '<tr class="' + (r.phase !== 'normal' ? 'is-special' : '') + '"><th scope="row">' + basisDateLabel(r.date) + (BASIS_PHASE_LABEL[r.phase] ? '<small>' + BASIS_PHASE_LABEL[r.phase] + '</small>' : '') + '</th><td>' + fmtPrice(r.fut) + '</td><td>' + fmtPrice(r.spot) + '</td>'
          + '<td class="' + basisTone(r.basis) + '">' + fmtSigned(r.basis, 2) + 'p</td><td class="' + basisTone(r.pct) + '">' + fmtSigned(r.pct, 2) + '%</td></tr>';
      }).join('') + '</tbody></table>';
    return nowHtml
      + '<div class="kf-duo kf-bs-body"><div class="kf-duo-side">' + table + '</div><div class="kf-duo-main"><div class="kf-bs-avg">최근 ' + normal.length + '거래일(만기 주간·새 월물 첫날 제외) 평균 <b class="' + basisTone(avg) + '">' + (avg == null ? '-' : fmtSigned(avg, 2) + 'p') + '</b> · 기준일 ' + basisDateLabel(rows[rows.length - 1].date) + '</div>'
      + basisLineSvg(rows)
      + '<div class="kf-bs-legend"><span>이어진 선 = 종가 베이시스(가운데 선보다 위 +, 아래 −)</span><span class="kf-bs-legend-dash">회색 점 = 만기 주간·새 월물 첫날(월물이 달라 앞뒤와 이어 보지 않음)</span></div></div></div>';
  }
  function renderBasis(container, futItem, spotItem) {
    var mount = container.querySelector('#kfBasis');
    if (mount) mount.innerHTML = buildBasisHtml(futItem, spotItem, Date.now());
  }

  // 2026-11-30: 표의 값이 언제 기준인지 날짜·시각으로 밝힌다. 주간선물은 공급자 시각(source_at)과 서버 저장 시각을 나눠 쓴다.
  function kstStamp(iso) {
    var t = iso ? new Date(iso).getTime() : NaN;
    if (!isFinite(t)) return null;
    var d = new Date(t + 9 * 3600 * 1000);
    return basisPad(d.getUTCMonth() + 1) + '.' + basisPad(d.getUTCDate()) + ' ' + basisPad(d.getUTCHours()) + ':' + basisPad(d.getUTCMinutes()) + ' KST';
  }
  function quoteAsOfText(bySymbol) {
    var day = bySymbol.KOSPI200_DAY, night = bySymbol.KOSPI200_NIGHT, parts = [];
    if (day) {
      var src = kstStamp(day.source_at), saved = kstStamp(day.updated_at);
      var lag = src && saved ? Math.round((new Date(day.updated_at).getTime() - new Date(day.source_at).getTime()) / 60000) : null;
      var closed = day.source_status === 'CLOSE';
      parts.push('주간선물: ' + (src ? (closed ? '장 마감 시세 · 마지막 체결 ' + src
          : '시세 ' + src + ' 기준' + (lag != null && lag > 1 ? '(수신 때 약 ' + lag + '분 늦은 시세)' : '')) : '공급자 시각 미제공')
        + (saved ? ' · 서버 저장 ' + saved : ''));
    }
    if (night) {
      var nightAt = kstStamp(night.updated_at);
      parts.push('야간선물: ' + (nightAt ? 'KIS 마지막 수신 ' + nightAt : '수신 시각 없음'));
    }
    return parts.join(' / ');
  }

  function renderAll(container, items) {
    var bySymbol = {};
    items.forEach(function (item) { bySymbol[item.symbol] = item; });
    var asOf = container.querySelector('#kfQuoteAsof');
    if (asOf) asOf.textContent = quoteAsOfText(bySymbol);

    var tableBody = container.querySelector('.kf-quote-table tbody');
    if (tableBody) tableBody.innerHTML = PANEL_ORDER.map(function (symbol) {
      return buildQuoteRow(bySymbol[symbol], symbol);
    }).join('');
    // 2026-09-06: buildQuoteRow가 만드는 .kf-stat-status는 항상 빈 칸이라, 시세를 새로
    // 그릴 때마다 "(휴장)"/"(장 마감)" 배지가 지워지고 다음 타이머(30초)까지 안 보였다.
    // 첫 렌더 직후 fetch가 끝나면 곧바로 지워지므로 사실상 배지가 안 뜨는 것과 같았다.
    updateMarketStatusBadges(container);

    CHARTS.forEach(function (cfg) {
      var item = bySymbol[cfg.symbol];
      if (item && global.MarketChartHistory) item = Object.assign({}, item, {chart:global.MarketChartHistory.merge(cfg.symbol,item.chart)});
      panelState[cfg.key].dayItem = item;
      if (panelState[cfg.key].interval === 'minute') {
        loadMinuteAndRender(cfg);
      } else {
        renderChartPanel(cfg);
      }
    });
    renderBasis(container, panelState.day.dayItem, bySymbol.KOSPI200);
  }

  function refresh(container) {
    return KospiFutures.fetchFutures('day', DAY_RANGE, { symbols: PAGE_SYMBOLS })
      .then(function (items) { renderAll(container, items); })
      .catch(function () {
        var tableBody = container.querySelector('.kf-quote-table tbody');
        if (tableBody) tableBody.innerHTML = '<tr><td colspan="5" class="kf-error">시세를 불러오지 못했어요.</td></tr>';
      });
  }

  // 국내시장지표는 증시온도에 포함하지 않고, 코스피 선물 화면과 하나의 시장 지표 메뉴로
  // 제공한다. 운영 티스토리 페이지에는 기존 #kospi-futures mount만 있을 수 있으므로,
  // 여기서 국내시장지표 mount를 앞에 만들고 정적 스크립트를 지연 로드한다.
  function loadDomesticMarketIndicators(container) {
    if (!container || !container.parentNode) return;
    // 로컬 단위 테스트나 다른 화면에 같은 mount가 있어도 국내시장지표를 끼워 넣지 않는다.
    // 2026-09-06: 국내/글로벌을 한 지면에서 탭으로 오가게 되면서(js/skin-main.js
    // loadMarketIndicatorTabs) 글로벌 주소로 들어와 국내 탭을 눌러도 여기가 돌아야 한다.
    if (!/^\/(?:page|pages)\/(?:kospi-futures|overnight-market)$/i.test((global.NineRoute ? global.NineRoute.path() : location.pathname).replace(/\/$/, ''))) return;
    var mount = document.getElementById('domestic-market-indicators');
    if (!mount) {
      mount = document.createElement('div');
      mount.id = 'domestic-market-indicators';
      container.parentNode.insertBefore(mount, container);
    }
    if (global.DomesticMarketIndicators) {
      global.DomesticMarketIndicators.init();
      return;
    }
    if (document.querySelector('script[data-domestic-market-indicators]')) return;
    var script = document.createElement('script');
    // 2026-08-14: 이 버전 문자열을 안 올리면 예전에 이 URL을 캐시해둔 브라우저가
    // domestic-market-indicators.js를 다시 안 받아온다 - 그 파일을 고칠 때마다 같이 올려야
    // 한다(오늘 여러 번 고쳤는데 이 값을 안 올려서 캐시된 사용자가 최신 코드를 못 받는
    // 문제를 뒤늦게 발견함).
    script.src = 'https://goodbyestarwars.github.io/tistory-ticker/js/domestic-market-indicators.js?v=20261231-merge-filters';
    script.setAttribute('data-domestic-market-indicators', '1');
    script.onload = function () {
      if (global.DomesticMarketIndicators) global.DomesticMarketIndicators.init();
    };
    document.head.appendChild(script);
  }

  // 접힌 상태에서는 차트 컨테이너가 display:none이라 LWC의 autoSize(ResizeObserver)가
  // 정상적으로 크기를 못 잡을 수 있어, 펼칠 때마다 기존 인스턴스를 버리고 다시 만든다
  // (이미 받아온 데이터를 그대로 쓰므로 재요청 없음 - renderChartPanel 참고. 확대해 둔
  // 구간은 localStorage에서 복원되므로 다시 만들어도 그대로 유지된다 - applySavedRange).
  function wireCollapseToggles(container) {
    container.querySelectorAll('.kf-collapse-btn').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var key = btn.getAttribute('data-chart-key');
        if (key === 'futures') {
          var block = btn.closest('[data-mi-block="futures"]');
          var body = block && block.querySelector('.kf-futures-body');
          if (!body) return;
          var allCollapsed = !body.hidden;
          body.hidden = allCollapsed;
          block.classList.toggle('kf-collapsed', allCollapsed);
          btn.textContent = allCollapsed ? '펼치기' : '숨기기';
          btn.setAttribute('aria-expanded', String(!allCollapsed));
          saveCollapsed('futures', allCollapsed);
          if (!allCollapsed) CHARTS.forEach(function (chart) {
            if (!loadCollapsed(chart.key)) { destroyChart(chart.key); renderChartPanel(chart); }
          });
          return;
        }
        var section = container.querySelector('.kf-section[data-section-key="' + key + '"]');
        var cfg = CHARTS.filter(function (c) { return c.key === key; })[0];
        if (!section) return;
        var collapsed = !section.classList.contains('kf-collapsed');
        section.classList.toggle('kf-collapsed', collapsed);
        btn.textContent = collapsed ? '펼치기' : '숨기기';
        btn.setAttribute('aria-label', collapsed ? '펼치기' : '숨기기');
        saveCollapsed(key, collapsed);
        if (!collapsed && cfg) {
          destroyChart(key);
          renderChartPanel(cfg);
        }
      });
    });
  }

  function init() {
    var container = document.querySelector(CONTAINER_SELECTOR);
    if (!container) return;

    installKospiFuturesStyle();
    loadDomesticMarketIndicators(container);
    container.innerHTML = buildShell();
    wireIntervalToggles(container);
    wireCollapseToggles(container);
    wireFuturesFlow(container);
    flowRequestedAt = 0;
    refreshFuturesFlow(container);
    updateMarketStatusBadges(container); // 가격 fetch를 기다리지 않고 바로 표시

    // 차트 라이브러리(CDN)를 데이터 요청과 동시에 받기 시작한다 - 예전엔 /futures 응답이
    // 온 뒤에야 renderBigChart에서 처음 로드해서 첫 차트까지 CDN 왕복이 직렬로 한 번 더
    // 붙었다(2026-07-31 첫 로딩 지연 신고). 실패 처리는 renderBigChart가 그대로 담당한다.
    loadLightweightCharts().catch(function () { /* renderBigChart에서 문구 표시 */ });

    refreshOptionFlow(container);

    refresh(container);

    if (refreshTimer) clearInterval(refreshTimer);
    refreshTimer = setInterval(function () {
      // 2026-08-21 코드 감사: 백그라운드 탭에서도 30초마다 /futures, /option-flow 호출과
      // 상태배지 갱신이 계속 이어져 VM·GAS에 불필요한 부하를 줬다 - 다른 실시간 위젯과
      // 동일하게 탭이 보일 때만 갱신.
      if (document.hidden) return;
      refresh(container);
      refreshOptionFlow(container);
      refreshFuturesFlow(container);
      updateMarketStatusBadges(container);
    }, REFRESH_INTERVAL_MS);

    if (themeObserver) themeObserver.disconnect();
    themeObserver = new MutationObserver(function () {
      Object.keys(chartInstances).forEach(function (key) {
        chartInstances[key].chart.applyOptions(chartThemeOptions());
      });
    });
    themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
  }

  var KospiFutures = {
    init: init,
    fetchFutures: fetchFutures,
    fetchOptionFlow: fetchOptionFlow,
    basisSeries: basisSeries,
    basisNow: basisNow,
    basisExpiries: basisExpiries,
    quoteAsOfText: quoteAsOfText
  };
  global.KospiFutures = KospiFutures;

  // 이 URL에서는 스킨의 탭 선택을 기다린다. 페이지 본문에 고정된 스크립트도 포함한다.
  if (global.location && (new URLSearchParams(global.location.search).get('tab') || '').toLowerCase() === 'crypto'
      && !document.querySelector('.mi-panel[data-mi-panel="domestic"]:not([hidden])')) return;
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})(window);
