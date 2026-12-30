/**
 * 홈 '가상자산' 탭(내부 값은 기존 'closed' 그대로). 주말·휴장일에는 MarketHours가 이 탭을 먼저 연다.
 * 2026-12-25 사용자 지시: 빗썸 원화 시세판 · 이번 주 주요뉴스 · 시장 이야기 · 경제이야기만 보인다(뉴스를 이야기보다 먼저: 2026-12-26).
 * 2026-12-26 사용자 지시: 맨 위 큰 코인 차트를 주요 코인 10개의 작은 차트 줄로 바꾸고(큰 차트는 코인을 누르면 열림) 바이낸스 한국 종목을 다시 넣었다.
 */
(function (global) {
  'use strict';

  var API_URL = 'https://goodbyestar.cloud/weekly-report';
  var CSS_URL = ((typeof NineAsset !== 'undefined' && NineAsset.base) || 'https://goodbyestarwars.github.io/tistory-ticker/') + 'css/home-weekly-report.css?v=20261227-news-cards';
  var LOCAL_CACHE_KEY = 'tistoryTicker:weeklyReport:v5';
  var ANALYSIS_URL = 'https://goodbyestar.cloud/weekly-analysis';
  var ANALYSIS_CACHE_KEY = 'tistoryTicker:weeklyAnalysis:v1';
  var GOLD_FALLBACK_URL = 'https://goodbyestar.cloud/futures?interval=day&days=365&symbols=GOLD';
  var FETCH_TIMEOUT_MS = 8000;
  var STYLE_TIMEOUT_MS = 2000;
  // 2026-08-22 요청: "다음 주 핵심 스케쥴"에 M7·금리 같은 시장 공통 일정뿐 아니라
  // "내 종목"(js/watchlist.js 관심종목) 공시·실적 일정도 조건부로 보여달라는 요청.
  // weekly_report.py의 next_week_schedule은 순수 함수(사용자 구분 불가, 하루 1회 공용
  // 캐시)라 여기서 서버가 개인화할 수 없다 - 대신 이미 있는 /earnings-calendar(월별,
  // DART+Finnhub 병합)를 브라우저가 직접 불러와 Watchlist.getList()의 종목코드와
  // 교집합만 남기는 방식으로 클라이언트에서 개인화한다(js/home-widgets.js의 MY 카드가
  // 같은 /earnings-calendar 월별 조회 패턴을 이미 쓰고 있음).
  var EARNINGS_CALENDAR_URL = 'https://goodbyestar.cloud/earnings-calendar';

  function readLocalReport() {
    try {
      var saved = JSON.parse(localStorage.getItem(LOCAL_CACHE_KEY) || 'null');
      return saved && saved.payload ? saved.payload : null;
    } catch (error) {
      return null;
    }
  }
  function writeLocalReport(payload) {
    try {
      localStorage.setItem(LOCAL_CACHE_KEY, JSON.stringify({ savedAt: Date.now(), payload: payload }));
    } catch (error) {
      // Safari private mode and full localStorage must not block the report.
    }
  }
  function fetchReport() {
    return global.NineHttp.json(API_URL, {timeoutMs:FETCH_TIMEOUT_MS, fetchOptions:{cache:'no-store'}}).then(function (payload) {
      var data = payload && payload.data;
      if (data && data.gold && (data.gold.price != null || (data.gold.chart && data.gold.chart.length))) return payload;
      return global.NineHttp.json(GOLD_FALLBACK_URL, {timeoutMs:FETCH_TIMEOUT_MS, fetchOptions:{cache:'no-store'}}).then(function (goldPayload) {
        var rows = goldPayload && goldPayload.data;
        var gold = Array.isArray(rows) ? rows.filter(function (row) { return row && row.symbol === 'GOLD'; })[0] : null;
        if (gold && data) { gold.analysis = rangeAnalysis(gold, '1년 금 시세 데이터가 부족합니다.'); data.gold = gold; }
        return payload;
      }).catch(function () { return payload; });
    }, function (error) {
      throw error;
    });
  }

  function escapeHtml(value) { return global.NineUI.escapeHtml(value); }
  function num(value) {
    if (value == null || value === '') return null;
    var parsed = Number(value);
    return isFinite(parsed) ? parsed : null;
  }
  function signed(value, digits) {
    var parsed = num(value);
    if (parsed == null) return '-';
    return (parsed > 0 ? '+' : '') + parsed.toFixed(digits == null ? 2 : digits) + '%';
  }
  function formatPrice(value, symbol) {
    var parsed = num(value);
    if (parsed == null) return '-';
    return symbol && /^US/i.test(symbol) ? '$' + parsed.toLocaleString('en-US', { maximumFractionDigits: 2 }) : parsed.toLocaleString('ko-KR', { maximumFractionDigits: 2 });
  }
  function formatStockPrice(item) {
    var code = String((item && (item.code || item.symbol)) || '');
    return formatPrice(item && item.price, code) + (item && /^US:/i.test(code) ? '' : '원');
  }
  function formatMarketValue(item) {
    var value = num(item && item.end);
    if (value == null) return '-';
    if (item.valueType === 'yield') return value.toLocaleString('ko-KR', { maximumFractionDigits: 2 }) + '%';
    if (item.valueType === 'usd') return '$' + value.toLocaleString('en-US', { maximumFractionDigits: 2 });
    if (item.valueType === 'krw') return value.toLocaleString('ko-KR', { maximumFractionDigits: 0 }) + '원';
    return formatPrice(value, item.symbol);
  }
  function signClass(value) { return num(value) > 0 ? 'is-up' : num(value) < 0 ? 'is-down' : 'is-flat'; }
  // 2026-08-30: 스파크라인의 fill/stroke가 css/home-weekly-report.css에만 있어서, 그 CSS가
  // 도착하기 전 한 프레임이 SVG 기본값(fill:black, stroke:none)으로 칠해졌다 - <polyline>이
  // 검은 덩어리로 채워져 "검은색 대각선"이 번쩍이는 현상(사용자 리포트). 최종 색을 프레젠테이션
  // 속성으로 같이 박아 첫 페인트부터 같은 그림이 나오게 한다(CSS 속성이 프레젠테이션 속성을
  // 이기므로 CSS가 도착하면 그대로 덮인다).
  function strokeAttr(className, flatColor) {
    var name = String(className || '');
    if (name.indexOf('is-up') !== -1) return 'var(--num-up, #C8372D)';
    if (name.indexOf('is-down') !== -1) return 'var(--num-down, #1261C4)';
    return flatColor;
  }
  // 2026-10-03 빛 규칙 시범(사용자: "그래프 주위로 색감이 퍼지는 효과"): 선 아래 방향색 면(위에서 아래로 옅어짐)
  // + 선 뒤 후광 + 마지막 점. 빛은 정보다 - 마지막 값 하나만 점으로 빛나고, 색은 상승 빨강·하락 파랑을 따른다.
  // 후광은 두꺼운 반투명 선이라 filter(blur)를 쓰지 않는다(카드가 많아도 가볍다).
  var glowSeq = 0;
  function glowParts(poly, viewH, className) {
    var pts = String(poly).split(' ').map(function (pair) { var xy = pair.split(','); return [Number(xy[0]), Number(xy[1])]; });
    if (pts.length < 2 || pts.some(function (xy) { return !isFinite(xy[0]) || !isFinite(xy[1]); })) return { svg: '', dot: '' };
    var id = 'hwrGlow' + (++glowSeq);
    var last = pts[pts.length - 1];
    var area = poly + ' ' + last[0].toFixed(1) + ',' + viewH + ' ' + pts[0][0].toFixed(1) + ',' + viewH;
    return {
      svg: '<defs><linearGradient id="' + id + '" x1="0" y1="0" x2="0" y2="1"><stop offset="0" class="hwr-glow-top"/><stop offset="1" class="hwr-glow-bottom"/></linearGradient></defs>'
        + '<polygon class="hwr-glow-area" points="' + area + '" fill="url(#' + id + ')" stroke="none"></polygon>'
        + '<polyline class="hwr-glow-halo" points="' + poly + '" fill="none" stroke-width="10" stroke-linecap="round" stroke-linejoin="round" vector-effect="non-scaling-stroke"></polyline>',
      dot: '<span class="hwr-glow-dot ' + escapeHtml(className || '') + '" style="left:' + last[0].toFixed(1) + '%;top:' + (last[1] / viewH * 100).toFixed(1) + '%" aria-hidden="true"></span>'
    };
  }
  // 2026-10-18 사용자 요청: 휴장 리포트의 지수 미니 차트에도 장중 대시보드처럼 마우스를 올리면 날짜·종가·전일 대비를 보여 준다.
  // 좌표는 viewBox 100x32 기준이며, js/home-chart-hover.js(skin-main이 로드)가 data-hover-points 를 읽는다.
  function indexHoverAttr(item) {
    var rows = (item && item.series || []).map(function (point) { return { date: point.date, close: num(point.close) }; })
      .filter(function (row) { return row.close != null; });
    if (rows.length < 2) return '';
    var values = rows.map(function (row) { return row.close; });
    var min = Math.min.apply(null, values), max = Math.max.apply(null, values), range = max - min || 1;
    var base = num(item.base);
    var points = rows.map(function (row, index) {
      var prev = index ? rows[index - 1].close : base;
      var change = prev ? (row.close / prev - 1) * 100 : null;
      var text = dateLabel(row.date) + ' 종가 ' + row.close.toLocaleString('ko-KR', { maximumFractionDigits: 2 })
        + (change != null ? ' (' + (index ? '전일 ' : '직전 주 마감 ') + (change > 0 ? '+' : '') + change.toFixed(2) + '%)' : '');
      return [2 + index * 96 / (rows.length - 1), (30 - (row.close - min) / range * 26) / 32 * 100, text];
    });
    return ' data-hover-points="' + JSON.stringify(points.map(function (point) { return [Math.round(point[0] * 100) / 100, Math.round(point[1] * 100) / 100, point[2]]; }))
      .replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;') + '"';
  }
  function dateLabel(value) {
    var text = String(value || '');
    var match = text.match(/(\d{4})-(\d{2})-(\d{2})/);
    if (match) return match[2] + '/' + match[3];
    var parsed = new Date(text);
    if (isNaN(parsed.getTime())) return '';
    return String(parsed.getUTCMonth() + 1).padStart(2, '0') + '/' + String(parsed.getUTCDate()).padStart(2, '0');
  }
  // 2026-10-11 사용자 요청: 휴장 화면의 '시장 뉴스' 구역을 삭제했다(렌더·이벤트·뉴스 전용 함수). 서버 /weekly-report 의 뉴스 수집·응답은 그대로다.
  // 2026-10-04 주말 리포트 재디자인: 종목 하나 = 카드 하나를 걷고 한 줄 행(순위·종목·등락률/가격)으로 바꾼다.
  function moverRows(items, market, emptyText) {
    if (!items || !items.length) return '<p class="hwr-empty">' + escapeHtml(emptyText || '해당 조건의 종목을 찾지 못했습니다.') + '</p>';
    return '<ol class="hwr2-rows">' + items.slice(0, 4).map(function (item, index) {
      var tags = (item.tags || []).slice(0, 2).join(' · ');
      var meta = market === 'us' ? item.code : item.code + (tags ? ' · ' + tags : '');
      var reason = item.reason || '순위·등락 데이터 기준';
      return '<li><i class="hwr2-rank">' + (index < 9 ? '0' : '') + (index + 1) + '</i>'
        + '<span class="hwr2-name"><strong>' + escapeHtml(item.name) + '</strong><small>' + escapeHtml(meta) + '</small><em>' + escapeHtml(reason) + '</em></span>'
        + '<span class="hwr2-val"><b class="' + signClass(item.changeRate) + '">' + signed(item.changeRate) + '</b><small>' + escapeHtml(formatStockPrice(item)) + '</small></span></li>';
    }).join('') + '</ol>';
  }
  function candidateRows(items) {
    if (!items || !items.length) return '<p class="hwr-empty">현재 조건 충족 후보 없음</p>';
    return '<ol class="hwr2-rows hwr2-rows--candidates">' + items.slice(0, 5).map(function (item, index) {
      var waves = item.waves || {};
      var reasons = [];
      if (waves.mid === '상승 추세') reasons.push('중기 상승');
      if (waves.small === '상승 추세') reasons.push('단기 상승');
      if (item.momentum === '강화') reasons.push('수급 강화');
      if (item.fundamental === '지지') reasons.push('펀더멘털 지지');
      if (item.risk === '없음') reasons.push('위험 없음');
      return '<li><i class="hwr2-rank">' + (index < 9 ? '0' : '') + (index + 1) + '</i>'
        + '<span class="hwr2-name"><strong><a href="/page/stock?view=quote&code=' + encodeURIComponent(item.code) + '&name=' + encodeURIComponent(item.name) + '">' + escapeHtml(item.name) + '</a></strong><small>' + escapeHtml(item.code) + '</small>'
        + (reasons.length ? '<em>선정 근거 · ' + escapeHtml(reasons.join(' · ')) + '</em>' : '') + '</span>'
        + '<span class="hwr2-val"><b class="' + signClass(item.changeRate) + '">' + signed(item.changeRate) + '</b><small>' + escapeHtml(formatStockPrice(item)) + '</small></span></li>';
    }).join('') + '</ol>';
  }
  // 2026-10-18 사용자 지적("이 섹터는 금요일 기준이 아니라 한 주간 뜨거운 종목인데"): 서버가 순위에 오른 종목을 주간 등락률로 다시 골라
  // hotStocks.period[시장] = 'week' 로 알려 준다. 주간 자료를 못 받은 시장만 'lastDay'(마지막 거래일 순위)이며 그때는 문구로 밝힌다.
  // 미국 마지막 거래일 순위는 KIS 상승률 순위가 비면 거래대금 상위 약 20종목 안에서만 고르므로 하락장에는 빈 칸이 되어 이유를 적는다.
  function moverPeriod(data, market) {
    var period = (data.hotStocks && data.hotStocks.period) || {};
    return period[market === 'us' ? 'us' : 'domestic'] === 'week' ? 'week' : 'lastDay';
  }
  // 2026-08-22 신설: "기록 공유" - 지난 2주 스윙 후보가 그 후 T+5/T+10 동안 실제로 어떻게
  // 움직였는지 보여준다(이번 주 신규 후보와 별개 섹션). 데이터가 없으면(아직 확정된 결과가
  // 없거나 백엔드가 옛 버전이면) 섹션 자체를 숨긴다(빈 박스를 억지로 보여주지 않음).
  // 2026-08-22(2차) 신설: "성과지표" - 목록(최근 8건)만으로는 승률·평균수익률을 말하기엔
  // 표본이 작다는 지적으로, 백엔드가 더 넉넉한 표본(최대 200건)으로 미리 계산해 내려주는
  // stats(t5/t10 각각 count/winRatePct/avgReturnPct)를 목록 위에 요약카드로 얹는다.
  // 표본이 하나도 없으면(t5/t10 둘 다 null) 카드 자체를 숨긴다.
  // 2026-10-04 재디자인: 위쪽에 T+5/T+10 승률을 큰 숫자로, 아래에 종목별 한 줄(T+5·T+10)로 정리한다.
  function pastOutcomeStatsCard(stats) {
    if (!stats) return '';
    var cells = ['t5', 't10'].map(function (key) {
      var st = stats[key];
      if (!st) return '';
      return '<div class="hwr2-stat"><span>' + (key === 't5' ? 'T+5 승률' : 'T+10 승률') + '</span>'
        + '<strong>' + st.winRatePct + '%</strong>'
        + '<small class="' + signClass(st.avgReturnPct) + '">평균 ' + signed(st.avgReturnPct) + ' · ' + st.count + '건</small></div>';
    }).join('');
    return cells ? '<div class="hwr2-stats">' + cells + '</div>' : '';
  }
  function pastOutcomeRows(items) {
    return '<ol class="hwr2-rows hwr2-rows--outcome">' + items.map(function (item) {
      var t5 = item.t5ReturnPct != null ? '<b class="' + signClass(item.t5ReturnPct) + '"><small>T+5</small>' + signed(item.t5ReturnPct) + '</b>' : '<b class="hwr-outcome-pending"><small>T+5</small>집계 중</b>';
      var t10 = item.t10ReturnPct != null ? '<b class="' + signClass(item.t10ReturnPct) + '"><small>T+10</small>' + signed(item.t10ReturnPct) + '</b>' : '<b class="hwr-outcome-pending"><small>T+10</small>집계 중</b>';
      var opinion = item.entryOpinion ? ' · ' + escapeHtml(item.entryOpinion) : '';
      return '<li><span class="hwr2-name"><strong>' + escapeHtml(item.name || item.code || '') + '</strong><small>' + escapeHtml(dateLabel(item.asOfDate)) + ' 신호' + opinion + '</small></span>'
        + '<span class="hwr2-val hwr2-val--pair">' + t5 + t10 + '</span></li>';
    }).join('') + '</ol>';
  }
  function checkSection(data) {
    var outcomes = data.pastCandidateOutcomes || {};
    var past = outcomes.domestic;
    var hasPast = past && past.length;
    var left = '<div class="hwr2-col"><h5 class="hwr2-col-sub is-up">매매 신호 <small>2주 스윙 상승 후보</small></h5>'
      + candidateRows(data.hotCandidates && data.hotCandidates.domestic) + '</div>';
    var right = hasPast
      ? '<div class="hwr2-col"><h5 class="hwr2-col-sub">지난 신호 성과 <small>신호일 대비 확정 수익률</small></h5>' + pastOutcomeStatsCard(outcomes.stats) + pastOutcomeRows(past) + '</div>'
      : '';
    return '<section class="hwr2-section"><div class="hwr2-h"><h3>다음 주 체크할 종목</h3><p>국내 중·단기 상승 추세와 위험 필터를 통과한 종목 중, 수급 모멘텀과 펀더멘털 점수를 반영해 최대 5종목을 표시합니다.</p></div>'
      + '<div class="hwr2-cols' + (hasPast ? '' : ' is-single') + '">' + left + right + '</div></section>';
  }
  // 2026-10-04: 위 지수 4개(KOSPI·KOSDAQ·나스닥·S&P500)는 바로 아래 지수 블록에 이미 있어서 여기서는 빼고,
  // 거기 없는 자산(원유·금·미국 10년 국채·비트코인)만 크게 보여준다.
  function indexSummary(indices) {
    // 비트코인은 아래 "주말에도 움직이는 시장"에 실시간으로 있어 여기서 뺀다(2026-10-04 사용자 요청).
    var displayOrder = { WTI: 4, GOLD: 5, US10Y: 6 };
    var rows = (indices || []).filter(function (item) {
      return item && Object.prototype.hasOwnProperty.call(displayOrder, item.symbol) && num(item.changeRate) != null;
    }).sort(function (a, b) {
      return displayOrder[a.symbol] - displayOrder[b.symbol];
    });
    if (!rows.length) return '';
    // 2026-10-04 사용자 지적("주간 자산 요약 손봐야" → "크게 말고 미니멀하게"): 이름 · 값 · 주간 등락을 한 줄 띠로.
    // 금리는 수준(%) 자체가 단위라 등락을 %p 차이로 보여준다(예: 5.17% → 5.24% = +0.07%p). 기준은 직전 주 마지막 종가.
    return '<div class="hwr2-asset-strip" aria-label="주간 자산 요약"><span class="hwr2-strip-label">주간 자산<small>직전 주 종가 대비</small></span>'
      + rows.map(function (item) {
        var isYield = item.valueType === 'yield' && num(item.changeAbs) != null;
        var tone = signClass(isYield ? item.changeAbs : item.changeRate);
        var change = isYield ? (num(item.changeAbs) > 0 ? '+' : '') + num(item.changeAbs).toFixed(2) + '%p' : signed(item.changeRate);
        return '<span class="hwr2-strip-item"><small>' + escapeHtml(item.name) + '</small><b>' + assetValue(item) + '</b><em class="' + tone + '">' + change + '</em></span>';
      }).join('') + '</div>';
  }
  function assetValue(item) {
    var value = num(item && item.end);
    if (value != null && item.valueType === 'krw' && Math.abs(value) >= 100000000) return (value / 100000000).toFixed(2) + '억원';
    return formatMarketValue(item);
  }

  // News and stored index requests use the existing public endpoints.
  function fetchJsonTimeout(url, ms) {
    return global.NineHttp.json(url, { timeoutMs: ms || 6000 });
  }
  var coinModuleJob;
  var LIVE_REFRESH_MS = 30000, liveTimer, liveCtx;
  function coinModule() {
    if (global.CryptoMarket && global.CryptoMarket.fetchKrwMarket) return Promise.resolve(global.CryptoMarket);
    if (!coinModuleJob) coinModuleJob = new Promise(function (resolve, reject) {
      var script = document.createElement('script');
      script.src = 'https://goodbyestarwars.github.io/tistory-ticker/js/crypto-market.js?v=20261227-news-cards';
      script.onload = function () {
        if (global.CryptoMarket && global.CryptoMarket.fetchKrwMarket) resolve(global.CryptoMarket);
        else { coinModuleJob = null; reject(new Error('crypto module contract')); }
      };
      script.onerror = function () { coinModuleJob = null; reject(new Error('crypto module')); };
      document.head.appendChild(script);
    });
    return coinModuleJob;
  }
  function stopWeekendLive() {
    if (liveTimer) clearInterval(liveTimer);
    liveTimer = null; liveCtx = null;
    document.removeEventListener('visibilitychange', onLiveVisibility);
  }
  function onLiveVisibility() {
    if (!document.hidden && liveCtx && !liveCtx.root.hidden) loadWeekendLive(liveCtx.root);
  }
  // 가상자산 시세판(2026-12-25): 빗썸 원화 마켓 전체를 한 번에 받아 거래대금·상승·하락 순으로 보여 준다.
  // 받지 못하면 마지막으로 받은 시세를 남기고 '갱신 지연'을 표시한다. 0이나 보합으로 바꾸지 않는다.
  var COIN_ROWS = 20, COIN_MIN_TRADE = 1000000000;
  var COIN_SORTS = [['value','거래대금'],['up','상승'],['down','하락']];
  var coinBoard = {rows:[], at:null, failed:false, sort:'value', grid:null};   // sort: 어떤 20개를 보일지, grid: 보이는 행의 머리글 정렬
  function coinPrice(value) {
    return global.NineUI.number(value, {digits: value >= 1000 ? 0 : value >= 100 ? 1 : value >= 1 ? 2 : 4});
  }
  function coinTradeValue(value) {
    if (num(value) == null) return '미제공';
    return value >= 1e12 ? global.NineUI.number(value / 1e12, {digits:1}) + '조' : value >= 1e8 ? global.NineUI.number(value / 1e8, {digits:0}) + '억' : '1억 미만';
  }
  function coinBoardRows(rows, sort, limit) {
    var list = rows.slice();
    if (sort !== 'value') list = list.filter(function (row) {
      return row.tradeValue >= COIN_MIN_TRADE && num(row.changeRate) != null && (sort === 'up' ? row.changeRate > 0 : row.changeRate < 0);
    });
    return list.sort(function (a, b) {
      return sort === 'up' ? b.changeRate - a.changeRate : sort === 'down' ? a.changeRate - b.changeRate : (b.tradeValue || 0) - (a.tradeValue || 0);
    }).slice(0, limit || COIN_ROWS);
  }
  // 코인을 누르면 종목처럼 주식 차트 화면에서 연다. 그 화면을 볼 수 없는 방문자에게는 링크를 만들지 않는다.
  function coinHref(symbol, name) {
    if (global.NineAccess && !global.NineAccess.menuAllowsHref('/page/stock?view=quote')) return '';
    return escapeHtml('/page/stock?view=quote&code=' + encodeURIComponent('CRYPTO:' + symbol) + '&name=' + encodeURIComponent(name));
  }
  // 두 시세판의 표(2026-12-26 사용자 지시 "표는 이게 딱이네"): MY 관심종목 표와 같은 형식. 모양은 css/home-weekly-report.css .wd-quote-table.
  // 열 = [키, 이름, 칸 내용(row), 정렬 값(row), 글자 열인지]. 머리글을 누르면 보이는 행 안에서 큰 값 → 작은 값 → 원래 순서로 바뀐다.
  function quantity(value) {
    var n = num(value);
    if (n == null) return '-';
    var unit = n >= 1e12 ? [1e12,'조'] : n >= 1e8 ? [1e8,'억'] : n >= 1e4 ? [1e4,'만'] : [1,''];
    return global.NineUI.number(n / unit[0], {digits: n / unit[0] < 100 ? 1 : 0}) + unit[1];
  }
  function rateCell(rate, positive) {
    var n = num(rate);
    if (n == null) return '미제공';
    return (positive ? n > 0 : n < 0) ? '<span class="' + signClass(n) + '">' + (positive ? '▲' : '▼') + Math.abs(n).toFixed(2) + '%</span>' : '-';
  }
  function rateColumns(rateOf) {
    return [['rising','상승률',function (row) { return rateCell(rateOf(row), true); },rateOf],
      ['falling','하락률',function (row) { return rateCell(rateOf(row), false); },function (row) { var rate = num(rateOf(row)); return rate == null ? null : -rate; }]];
  }
  function gridRows(rows, columns, sort) {
    var column = sort && columns.filter(function (item) { return item[0] === sort.key; })[0];
    if (!column) return rows;
    var sign = sort.dir === 'ascending' ? 1 : -1;
    return rows.map(function (row, index) {
      var value = column[3](row);
      return {row:row, index:index, value:column[4] ? value : num(value)};
    }).sort(function (a, b) {
      if (a.value == null || b.value == null) return (a.value == null ? 1 : 0) - (b.value == null ? 1 : 0) || a.index - b.index;
      return (column[4] ? String(a.value).localeCompare(String(b.value), 'ko') : a.value - b.value) * sign || a.index - b.index;
    }).map(function (entry) { return entry.row; });
  }
  function nextGridSort(sort, key) {
    var first = key === 'name' ? 'ascending' : 'descending', second = key === 'name' ? 'descending' : 'ascending';
    if (!sort || sort.key !== key) return {key:key, dir:first};
    return sort.dir === first ? {key:key, dir:second} : null;
  }
  function gridMarkup(label, columns, rows, sort, rowAttr) {
    return '<div class="wd-cb-list wd-quote-table" data-grid-scroll><table aria-label="' + label + '"><thead><tr>' + columns.map(function (column) {
      return '<th data-field="' + column[0] + '" aria-sort="' + (sort && sort.key === column[0] ? sort.dir : 'none') + '"><button type="button" class="wd-grid-sort" data-grid-sort="' + column[0] + '">' + column[1] + '</button></th>';
    }).join('') + '</tr></thead><tbody>' + gridRows(rows, columns, sort).map(function (row) {
      return '<tr ' + rowAttr(row) + '>' + columns.map(function (column) {
        return '<td data-field="' + column[0] + '">' + column[2](row) + '</td>';
      }).join('') + '</tr>';
    }).join('') + '</tbody></table></div>';
  }
  // 현재가 칸. 좁은 화면은 상승률·하락률 칸이 없어 등락률을 가격 아래에 붙인다(넓은 화면에서는 감춘다).
  function priceCell(text, rate) {
    return '<b class="wd-cb-price ' + signClass(rate) + '">' + text + '</b><small class="wd-cb-rate ' + signClass(rate) + '">' + (num(rate) == null ? '-' : signed(rate)) + '</small>';
  }
  // 시세판을 다시 그려도 스크롤 위치와 키보드 초점을 지킨다.
  function repaintGrid(host, html, keepTop) {
    var old = host.querySelector('[data-grid-scroll]'), left = old ? old.scrollLeft : 0, top = old && keepTop ? old.scrollTop : 0;
    var active = document.activeElement, inside = active && host.contains(active);
    var sort = inside && active.getAttribute('data-grid-sort');
    var row = inside && active.closest('[data-token]'), token = row && row.getAttribute('data-token');
    host.innerHTML = html;
    var next = host.querySelector('[data-grid-scroll]');
    if (next && left) next.scrollLeft = left;
    if (next && top) next.scrollTop = top;
    var button = sort && host.querySelector('[data-grid-sort="' + sort + '"]'), link = token && host.querySelector('[data-token="' + token + '"] a');
    if (button) button.focus({preventScroll:true});
    if (link) link.focus({preventScroll:true});
  }
  var COIN_COLUMNS = [
    ['name','코인',function (row) {
      var href = coinHref(row.symbol, row.name), tag = href ? 'a' : 'span';
      return '<' + tag + ' class="wd-cb-name"' + (href ? ' href="' + href + '" aria-label="' + escapeHtml(row.name) + ' 차트 보기"' : '') + '><strong class="' + signClass(row.changeRate) + '">' + escapeHtml(row.name) + '</strong>' + (row.name === row.symbol ? '' : '<small>' + escapeHtml(row.symbol) + '</small>') + '</' + tag + '>';
    },function (row) { return row.name; },true],
    ['price','현재가',function (row) { return priceCell(coinPrice(row.price) + '원', row.changeRate); },function (row) { return row.price; }],
    ['value','거래대금',function (row) { return coinTradeValue(row.tradeValue); },function (row) { return row.tradeValue; }],
    ['volume','거래량',function (row) { return quantity(row.volume); },function (row) { return row.volume; }]
  ].concat(rateColumns(function (row) { return row.changeRate; }), [
    ['week52High','52주 최고가',function (row) { return num(row.week52High) > 0 ? coinPrice(row.week52High) + '원' : '-'; },function (row) { return row.week52High; }],
    ['week52Low','52주 최저가',function (row) { return num(row.week52Low) > 0 ? coinPrice(row.week52Low) + '원' : '-'; },function (row) { return row.week52Low; }]
  ]);
  function coinBoardMarkup(board) {
    var rows = coinBoardRows(board.rows, board.sort);
    return '<section class="wd-coin-board"><header class="wd-cb-top"><h3 class="ui-section-title">가상자산</h3>'
      + '<small role="status">빗썸' + (board.at ? ' · ' + escapeHtml(kstTime(board.at)) + (board.failed ? ' · 갱신 지연' : '') : '') + '</small>'
      + '<div class="wd-cb-sort" role="group" aria-label="순위 기준">' + COIN_SORTS.map(function (item) {
        return '<button type="button" data-coin-sort="' + item[0] + '" aria-pressed="' + (item[0] === board.sort) + '">' + item[1] + '</button>';
      }).join('') + '</div></header>'
      + (rows.length ? gridMarkup('가상자산 시세', COIN_COLUMNS, rows, board.grid, function (row) { return 'data-coin="' + escapeHtml(row.symbol) + '"'; })
        : '<p class="wd-empty">' + (board.rows.length ? '해당하는 코인이 없습니다.' : board.failed ? '시세를 불러오지 못했습니다. 30초 뒤 다시 시도합니다.' : '시세를 불러오는 중입니다.') + '</p>')
      + '<footer class="wd-cb-foot"><small>' + (board.sort === 'value' ? '24시간 거래대금이 많은 순 ' + COIN_ROWS + '개' : (board.sort === 'up' ? '상승률' : '하락률') + '이 큰 순 · 24시간 거래대금 10억원 이상') + ' · 등락률은 오전 0시 대비' + '</small></footer></section>';
  }
  // 바이낸스 한국 종목(2026-12-26 복원). 종목·시세는 CryptoMarket.fetchTokenQuotes의 상장 확인 목록을 쓰고, 원화로 환산하지 않는다.
  // 받지 못한 종목은 마지막 값을 남기고 '지연'으로 표시한다.
  var tokenBoard = {pairs:[], quotes:{}, live:{}, at:null, failed:false, pending:true, grid:null};
  function dollars(value) {
    var n = num(value);
    if (n == null) return '-';
    return n >= 1e9 ? '$' + (n / 1e9).toFixed(1) + 'B' : n >= 1e6 ? '$' + (n / 1e6).toFixed(1) + 'M' : '$' + global.NineUI.number(n, {digits:0});
  }
  // 행 = {pair:[심볼, 이름, 설명], quote:시세 또는 null, live:이번에 받은 값인지}
  function tokenField(key) { return function (row) { return row.quote && row.quote[key]; }; }
  var TOKEN_COLUMNS = [
    ['name','종목',function (row) {
      var href = coinHref(row.pair[0], row.pair[1]), tag = href ? 'a' : 'span';   // 코인과 같은 주식 차트 화면(바이낸스 봉)
      return '<' + tag + ' class="wd-cb-name"' + (href ? ' href="' + href + '" aria-label="' + escapeHtml(row.pair[1]) + ' 선물 차트 보기"' : '') + '><strong class="' + signClass(tokenField('changeRate')(row)) + '">' + escapeHtml(row.pair[1]) + '</strong>' + (row.pair[2] ? '<small>' + escapeHtml(row.pair[2]) + '</small>' : '') + '</' + tag + '>';
    },function (row) { return row.pair[1]; },true],
    ['price','현재가(USDT)',function (row) { return row.quote ? priceCell(global.NineUI.number(row.quote.price, {digits:2}), row.quote.changeRate) : '미수신'; },tokenField('price')],
    ['value','거래대금',function (row) { return dollars(tokenField('tradeValue')(row)); },tokenField('tradeValue')],
    ['volume','거래량',function (row) { return quantity(tokenField('volume')(row)); },tokenField('volume')]
  ].concat(rateColumns(tokenField('changeRate')).map(function (column) {
    var cell = column[2];
    column[2] = function (row) { return row.quote && num(row.quote.changeRate) != null ? cell(row) : '-'; };
    return column;
  }), [
    ['traded','체결',function (row) {
      var traded = row.quote && Number(row.quote.tradeTime);
      return !row.quote ? '-' : !row.live ? '지연' : traded > 0 ? new Date(traded + 9 * 3600000).toISOString().slice(11, 16) : '-';
    },tokenField('tradeTime')]
  ]);
  function tokenBoardMarkup(board) {
    var rows = board.pairs.map(function (pair) { return {pair:pair, quote:board.quotes[pair[0]] || null, live:!!board.live[pair[0]]}; });
    return '<section class="wd-coin-board wd-token-board"><header class="wd-cb-top"><h3 class="ui-section-title">한국 종목 선물</h3><small role="status">바이낸스'
      + (board.at ? ' · ' + escapeHtml(kstTime(board.at)) + (board.failed ? ' · 갱신 지연' : '') : '') + '</small></header>'
      + (rows.length ? gridMarkup('한국 종목 선물 시세', TOKEN_COLUMNS, rows, board.grid, function (row) { return 'data-token="' + escapeHtml(row.pair[0]) + '"'; })
        : '<p class="wd-empty">' + (board.pending ? '시세를 불러오는 중입니다.' : board.failed ? '바이낸스 시세를 불러오지 못했습니다. 30초 뒤 다시 시도합니다.' : '지금 거래되는 한국 종목이 없습니다.') + '</p>')
      + '<footer class="wd-cb-foot"><small>실제 주가가 아닌 무기한 선물 가격 · 거래대금·거래량·등락률은 24시간</small></footer></section>';
  }
  function loadTokenBoard(mount) {
    var host = mount.querySelector('[data-token-list]');
    if (!host) return Promise.resolve();
    if (!host.innerHTML) host.innerHTML = tokenBoardMarkup(tokenBoard);
    return coinModule().then(function (module) { return module.fetchTokenQuotes(); }).then(function (payload) {
      var live = {};
      tokenBoard.pairs = payload.symbols || [];
      (payload.items || []).forEach(function (row) {
        if (row && row.quoteAsset === 'USDT' && num(row.price) > 0) { tokenBoard.quotes[row.symbol] = row; live[row.symbol] = true; }
      });
      tokenBoard.live = live;
      tokenBoard.failed = tokenBoard.pairs.length > 0 && !Object.keys(live).length;
      if (!tokenBoard.failed) tokenBoard.at = Date.parse(payload.updatedAt) || Date.now();
    }).catch(function () { tokenBoard.failed = true; tokenBoard.live = {}; }).then(function () {
      tokenBoard.pending = false;
      if (document.body.contains(host)) repaintGrid(host, tokenBoardMarkup(tokenBoard), true);
    });
  }
  // 주요 코인 줄(2026-12-26): 미국 탭 지수 줄과 같은 모양에 코인을 넣는다. 시세는 시세판과 같은 응답, 선은 빗썸 최근 20일 종가(한 시간에 한 번)다.
  // 비회원 홈에서도 써야 해서 대시보드 안에만 있는 skin-main.js homeTickerSpark를 부르지 못하고 같은 모양으로 그린다.
  // 구성(사용자 승인 2026-12-26): 고정 5개 + 빗썸 최근 30일 거래대금 중앙값이 큰 5개. 하루(KST) 한 번 다시 뽑는다.
  // 후보는 24시간 거래대금 상위 30개. 상장 30일이 안 된 코인과 달러 연동 코인은 뺀다. 한 건이라도 못 받으면 이전 구성을 유지한다.
  var FIXED_COINS = [['BTC','비트코인'],['ETH','이더리움'],['USDT','테더'],['DOGE','도지코인'],['TRUMP','오피셜트럼프']];
  var COIN_PICK_KEY = 'home_coin_picks_v1', COIN_PICKS = 5, COIN_CANDIDATES = 30;
  var coinPicks = {day:'', list:[['XRP','엑스알피'],['WLD','월드코인'],['SOL','솔라나'],['ENA','에테나'],['O','오원익스체인지']]};
  try {
    var savedPicks = JSON.parse(localStorage.getItem(COIN_PICK_KEY) || 'null');
    if (savedPicks && Array.isArray(savedPicks.list) && savedPicks.list.length === COIN_PICKS) coinPicks = savedPicks;
  } catch (error) { /* 저장소 차단: 기본 구성 */ }
  var coinHistory = {}, coinHistoryAt = {}, coinPickTriedAt = 0;
  function kstDay() { return new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10); }
  function stripCoins() { return FIXED_COINS.concat(coinPicks.list); }
  function median(values) { var list = values.slice().sort(function (a, b) { return a - b; }), mid = list.length >> 1; return list.length % 2 ? list[mid] : (list[mid - 1] + list[mid]) / 2; }
  function mean(values) { return values.reduce(function (sum, value) { return sum + value; }, 0) / values.length; }
  function fetchCoinHistory(symbol) {
    if (coinHistory[symbol] && Date.now() - coinHistoryAt[symbol] < 3600000) return Promise.resolve(coinHistory[symbol]);
    return fetchJsonTimeout('https://api.bithumb.com/v1/candles/days?market=KRW-' + encodeURIComponent(symbol) + '&count=31', 8000).then(function (rows) {
      if (!Array.isArray(rows)) throw new Error('coin candles');
      var today = kstDay();
      rows = rows.filter(function (row) { return row && Number(row.trade_price) > 0; });
      var done = rows.filter(function (row) { return String(row.candle_date_time_kst).slice(0, 10) < today; });   // 오늘 봉은 아직 하루치가 아니다
      coinHistoryAt[symbol] = Date.now();
      return coinHistory[symbol] = {
        closes: rows.slice(0, 20).map(function (row) { return Number(row.trade_price); }).reverse(),
        value30: done.length >= 30 ? median(done.slice(0, 30).map(function (row) { return Number(row.candle_acc_trade_price) || 0; })) : null,
        volume9: done.length >= 9 ? mean(done.slice(0, 9).map(function (row) { return Number(row.candle_acc_trade_volume) || 0; })) : null
      };
    });
  }
  function refreshCoinPicks(rows) {
    if (coinPicks.day === kstDay() || !rows.length || Date.now() - coinPickTriedAt < 300000) return Promise.resolve();
    coinPickTriedAt = Date.now();
    var fixed = FIXED_COINS.map(function (coin) { return coin[0]; });
    var pool = coinBoardRows(rows, 'value', COIN_CANDIDATES).filter(function (row) { return fixed.indexOf(row.symbol) < 0 && !/USD/.test(row.symbol); });
    return Promise.all(pool.map(function (row) { return fetchCoinHistory(row.symbol); })).then(function (histories) {
      var list = pool.map(function (row, i) { return {coin:[row.symbol, row.name.replace(/\[.*?\]/g, '')], value:histories[i].value30}; })
        .filter(function (item) { return item.value > 0; }).sort(function (a, b) { return b.value - a.value; }).slice(0, COIN_PICKS).map(function (item) { return item.coin; });
      if (list.length < COIN_PICKS) return;
      coinPicks = {day: kstDay(), list: list};
      try { localStorage.setItem(COIN_PICK_KEY, JSON.stringify(coinPicks)); } catch (error) { /* 저장이 막혀도 이번 화면에는 쓴다 */ }
    }).catch(function () { /* 이전 구성 유지, 5분 뒤 다시 */ });
  }
  function coinVolumeBadge(row, history) {
    if (!row || !(num(row.volume) > 0) || !history || !(history.volume9 > 0)) return '';
    return '<small class="wd-cs-volume" title="최근 24시간 거래량을 앞선 9일 하루 평균 100%로 비교">거래량 평소의 ' + Math.round(row.volume / history.volume9 * 100) + '%</small>';
  }
  function coinSpark(closes, price, rate) {
    var values = (closes || []).slice();
    if (values.length < 2) return '';
    if (price != null) values[values.length - 1] = price;
    var base = price != null && rate != null && rate > -100 ? price / (1 + rate / 100) : null;
    var all = base == null ? values : values.concat(base), min = Math.min.apply(null, all), span = Math.max.apply(null, all) - min || 1;
    var y = function (value) { return (27 - (value - min) * 24 / span).toFixed(1); };
    return '<svg class="' + signClass(rate) + '" viewBox="0 0 100 30" preserveAspectRatio="none" aria-hidden="true">'
      + (base == null ? '' : '<line x1="0" x2="100" y1="' + y(base) + '" y2="' + y(base) + '"/>')
      + '<polyline points="' + values.map(function (value, i) { return (i * 100 / (values.length - 1)).toFixed(1) + ',' + y(value); }).join(' ') + '"/></svg>';
  }
  function coinStripMarkup(rows) {
    return stripCoins().map(function (coin, index) {
      var history = coinHistory[coin[0]];
      var row = rows.filter(function (item) { return item.symbol === coin[0]; })[0], price = row ? row.price : null, rate = row ? num(row.changeRate) : null;
      var change = row ? num(row.change) : null;
      if (change == null && rate != null && rate > -100) change = price - price / (1 + rate / 100);
      var digits = price >= 1000 ? 0 : price >= 100 ? 1 : price >= 1 ? 2 : 4;
      // 맨 앞 큰 칸(비트코인)은 이미 차트가 커서 누르는 동작을 두지 않는다(사용자 지시 2026-12-26). 비트코인 차트는 아래 표의 비트코인 행에서 연다.
      var href = index ? coinHref(coin[0], coin[1]) : '';
      return (href ? '<a class="wd-cs-item" href="' + href + '" data-coin="' + escapeHtml(coin[0]) + '" aria-label="' + escapeHtml(coin[1]) + ' 차트 보기"' : '<div class="wd-cs-item' + (index ? '" data-coin="' + escapeHtml(coin[0]) + '"' : ' is-main"')) + ' title="최근 20일 종가 · 점선은 오전 0시 가격">'
        + '<span class="wd-cs-chart">' + coinSpark(history && history.closes, price, rate) + '</span><span class="wd-cs-text"><b>' + escapeHtml(coin[1]) + coinVolumeBadge(row, history) + '</b><strong>' + (price == null ? '-' : coinPrice(price)) + '</strong>'
        + '<em class="' + signClass(rate) + '">' + (change == null ? '-' : (change > 0 ? '+' : change < 0 ? '−' : '') + (change ? global.NineUI.number(Math.abs(change), {digits:digits}) : '0') + (rate == null ? '' : ' (' + Math.abs(rate).toFixed(2) + '%)')) + '</em></span>' + (href ? '</a>' : '</div>');
    }).join('');
  }
  function paintCoinStrip(mount) {
    var host = mount.querySelector('[data-coin-strip]');
    if (!host) return;
    // 한국·미국 탭 지수 창에서 손잡이로 정한 크기(js/home-widgets.js)를 같이 따른다.
    try { var pct = Number(localStorage.getItem('home_ticker_size_pct_v1')); if (pct >= 80 && pct <= 220 && host.style) host.style.setProperty('--tz', pct / 100); } catch (error) { /* 기본 크기 */ }
    var active = document.activeElement, coin = active && host.contains(active) && active.getAttribute('data-coin');
    host.innerHTML = coinStripMarkup(coinBoard.rows);
    var next = coin && host.querySelector('[data-coin="' + coin + '"]');
    if (next) next.focus({preventScroll:true});
  }
  function loadCoinStrip(mount) {
    return refreshCoinPicks(coinBoard.rows).then(function () {
      return Promise.all(stripCoins().map(function (coin) { return fetchCoinHistory(coin[0]).catch(function () { return null; }); }));
    }).then(function () { if (document.body.contains(mount)) paintCoinStrip(mount); });
  }
  function paintCoinBoard(mount) {
    paintCoinStrip(mount);
    if (!document.body.contains(mount)) return;
    var list = mount.querySelector('[data-coin-list]') || mount;
    // 30초 갱신이 정렬 버튼·코인 링크의 키보드 초점을 빼앗지 않게 한다.
    var active = document.activeElement, sort = active && list.contains(active) && active.getAttribute('data-coin-sort');
    var row = active && list.contains(active) && active.closest('[data-coin]'), coin = row && row.getAttribute('data-coin');
    repaintGrid(list, coinBoardMarkup(coinBoard), list.__coinSort === coinBoard.sort);
    list.__coinSort = coinBoard.sort;
    mount.hidden = false;
    var next = sort ? list.querySelector('[data-coin-sort="' + sort + '"]') : coin ? list.querySelector('[data-coin="' + coin + '"] a') : null;
    if (next) next.focus({preventScroll:true});
  }
  function loadWeekendLive(root) {
    var mount = root.querySelector('[data-hwr-live]');
    if (!mount) return Promise.resolve();
    if (!liveTimer) {
      liveTimer = setInterval(function () {
        if (!liveCtx || !document.body.contains(liveCtx.root)) { stopWeekendLive(); return; }
        if (!document.hidden && !liveCtx.root.hidden) loadWeekendLive(liveCtx.root);
      }, LIVE_REFRESH_MS);
      document.addEventListener('visibilitychange', onLiveVisibility);
    }
    liveCtx = {root: root};
    if (!mount.__coinSort) {
      mount.__coinSort = true;
      mount.addEventListener('click', function (event) {
        var button = event.target.closest && event.target.closest('[data-coin-sort]');
        if (button) { coinBoard.sort = button.getAttribute('data-coin-sort'); coinBoard.grid = null; paintCoinBoard(mount); return; }
        var head = event.target.closest && event.target.closest('[data-grid-sort]');
        if (!head) return;
        var tokens = head.closest('[data-token-list]'), key = head.getAttribute('data-grid-sort');
        if (tokens) { tokenBoard.grid = nextGridSort(tokenBoard.grid, key); repaintGrid(tokens, tokenBoardMarkup(tokenBoard), true); }
        else { coinBoard.grid = nextGridSort(coinBoard.grid, key); paintCoinBoard(mount); }
      });
      mount.innerHTML = '<section class="wd-panel wd-coin-strip" data-coin-strip aria-label="주요 코인 · 최근 20일 흐름"></section>'
        + '<section class="wd-panel wd-market-pair"><div data-token-list></div><div data-coin-list></div></section>';
      paintCoinBoard(mount);
    }
    loadTokenBoard(mount);
    return coinModule().then(function (module) { return module.fetchKrwMarket(); }).then(function (market) {
      coinBoard.rows = market.rows; coinBoard.at = market.at; coinBoard.failed = false;
    }).catch(function () { coinBoard.failed = true; }).then(function () { paintCoinBoard(mount); loadCoinStrip(mount); });
  }

  var newsCarousel = null;
  /* 뉴스 카드 한 장. 홈·비회원 홈·주요 뉴스·시장지표 가상자산이 함께 쓴다.
     options.badge {key,label}: 시장 배지, options.stamp: 날짜 대신 쓸 시각 문구,
     options.hideEmpty: 분야·종목이 없으면 그 칸을 그리지 않는다(요약 없는 미국·코인 기사의 빈칸 방지). */
  function newsCardHtml(theme, options) {

        options = options || {};
        var headline = theme.headlines[0];
        var sectors = (theme.krSectors || []).filter(function (sector, i, rows) { return typeof sector === 'string' && rows.indexOf(sector) === i; });
        var stocks = (theme.krStocks || []).filter(function (stock) { return stock.code && stock.name; });
        // 2026-11-09 요청: 제목은 한글 번역 전체를 그대로 표시(말줄임 없음). 번역이 없으면 원문 제목.
        var koTitle = String(headline.title_ko || '').trim();
        var href = global.NineUI.safeUrl(headline.link);
        var title = escapeHtml(koTitle || headline.title);
        var lang = koTitle ? ' lang="ko"' : '';
        var titleMarkup = href
          ? '<a data-news-image="' + escapeHtml(headline.image || headline.thumbnail || '') + '" class="wd-news-title" href="' + escapeHtml(href) + '" target="_blank" rel="noopener"' + lang + '>' + title + '</a>'
          : '<strong class="wd-news-title"' + lang + '>' + title + '</strong>';
        // 2026-12-10 사용자 지적("휴장 쪽인데 왜 제목만 나와"): 서버는 summary_ko/description_ko를 주지 않는다.
        // 국내 기사는 수집 API의 한국어 description(네이버 발췌)을 쓰고, 미국 영문 발췌는 넣지 않는다.
        var koreanLine = String(headline.summary_ko || headline.description_ko || (options.domestic ? headline.description : '') || '').replace(/\s+/g, ' ').trim();
        if (koreanLine === String(headline.title || '').trim()) koreanLine = '';
        return '<article class="wd-news-card"><div class="wd-news-main"><small class="wd-news-source">'
          + (options.badge ? '<b class="mn-market mn-market--' + escapeHtml(options.badge.key) + '">' + escapeHtml(options.badge.label) + '</b>' : '')
          + escapeHtml(headline.source || '출처 미상') + ' · ' + escapeHtml(options.stamp || dateLabel(headline.pubDate)) + '</small>'
          + titleMarkup
          + (options.domestic ? '' : koTitle ? '<small class="wd-news-original" lang="en">원문 · ' + escapeHtml(headline.title) + '</small>' : '<small class="wd-news-original">한국어 번역 준비 중 · 원문 제목</small>')
          + (koreanLine ? '<p class="wd-news-korean">' + escapeHtml(koreanLine) + '</p>' : '') + '</div>'
          + ((theme.name || sectors.length || theme.risk || (options.mentionedOnly && !options.hideEmpty)) ? '<div class="wd-news-topics"><span class="wd-news-label" title="기사 제목과 본문 발췌에 적힌 기업의 분류, 산업, 시장 주제입니다. 수혜주 추천이 아닙니다.">관련 분야</span><div class="wd-tags">' + (theme.name ? '<span class="wd-theme-badge">' + escapeHtml(theme.name) + '</span>' : '') + '' + sectors.map(function (sector) { return '<span class="wd-theme-badge">' + escapeHtml(sector) + '</span>'; }).join('') + (!theme.name && !sectors.length && !theme.risk ? '<span class="wd-topic-empty">확인된 분야 없음</span>' : '') + (theme.risk ? '<span class="wd-theme-badge">리스크 점검</span>' : '') + '</div></div>' : '')
          + (options.hideEmpty && !stocks.length ? '' : '<div class="wd-news-stocks"><span class="wd-news-label">' + (options.mentionedOnly ? '기사에 언급된 종목' : '관심종목') + '</span><div class="wd-related">' + (stocks.length ? stocks.map(function (stock) { if (options.mentionedOnly) return '<span class="wd-stock-chip">' + escapeHtml(stock.name) + '</span>'; return '<a href="/page/stock?view=quote&code=' + encodeURIComponent(stock.code) + '&name=' + encodeURIComponent(stock.name) + '">' + escapeHtml(stock.name) + '</a>'; }).join('') : '<span>확인된 종목 없음</span>') + '</div></div>') + '</article>';

  }
  // 기사 한 건을 카드로. options.tags === false면 국내 업종·종목을 찾지 않는다(가상자산 기사).
  function articleCardHtml(item, source, options) {
    var matcher = options && options.tags === false ? null : global.NineNewsStocks;
    return newsCardHtml({
      name: '',
      krSectors: matcher && matcher.relatedSectors ? matcher.relatedSectors(item) : (Array.isArray(item.krSectors) ? item.krSectors : []),
      krStocks: matcher ? matcher.articleStocks(item) : [],
      headlines: [Object.assign({}, item, {source: source})]
    }, Object.assign({mentionedOnly: true, domestic: item._market === 'domestic'}, options));
  }
  // 옆으로 넘기는 카드 줄. 다시 그릴 때는 앞서 붙인 캐러셀을 먼저 정리한다.
  function showNewsShelf(mount, cards, label) {
    if (mount.__newsShelf) { mount.__newsShelf.destroy(); mount.__newsShelf = null; }
    mount.innerHTML = '<div class="wd-news-shelf"><div class="wd-news-track" tabindex="0" role="region" aria-label="' + escapeHtml(label) + '">' + cards
      + '</div><div class="wd-news-controls"><button type="button" data-wd-news-prev aria-label="이전 뉴스">‹</button><button type="button" data-wd-news-next aria-label="다음 뉴스">›</button></div></div>';
    return (global.SiteInteractionsReady || Promise.resolve(global.SiteInteractions)).then(function (module) {
      if (module) mount.__newsShelf = module.carousel(mount, {track:'.wd-news-track', card:'.wd-news-card', previous:'[data-wd-news-prev]', next:'[data-wd-news-next]'});
    });
  }

  var mainNewsReady = null;
  function mainNewsModule() {
    if(global.MainNews)return Promise.resolve(global.MainNews);
    if(mainNewsReady)return mainNewsReady;
    mainNewsReady=new Promise(function(resolve,reject){var tag=document.createElement('script');tag.src='https://goodbyestarwars.github.io/tistory-ticker/js/main-news.js?v=20261227-news-subtitle';tag.onload=function(){global.MainNews?resolve(global.MainNews):reject(new Error('news'));};tag.onerror=reject;document.head.appendChild(tag);});
    return mainNewsReady;
  }
  function renderWeeklyNews(mount) {
    ensureStyle();
    mount.innerHTML='<p class="wd-empty">이번 주 뉴스를 확인하는 중입니다.</p>';
    return Promise.all([mainNewsModule(),global.NineUI.loadNewsStocks().then(function(module){
      if(module.loadSectorCatalog)module.loadSectorCatalog().then(function(){
        var items=mount.__weekNewsItems;if(!items)return;
        mount.querySelectorAll('.wd-news-topics .wd-tags').forEach(function(tags,index){
          var sectors=module.relatedSectors(items[index]);
          tags.innerHTML=sectors.length?sectors.map(function(sector){return '<span class="wd-theme-badge">'+escapeHtml(sector)+'</span>';}).join(''):'<span class="wd-topic-empty">확인된 분야 없음</span>';
        });
      });
      return module;
    }).catch(function(){})]).then(function(modules){
      var M=modules[0];return M.loadWeek().then(function(data){
        var dates=function(ms){return new Intl.DateTimeFormat('ko-KR',{timeZone:'Asia/Seoul',month:'numeric',day:'numeric'}).format(new Date(ms));};
        mount.__weekNewsItems=data.items;
        var cards=data.items.map(function(item){return articleCardHtml(item,M.sourceLabel(item));}).join('');
        mount.innerHTML='<p class="wd-note" data-week-news-count="'+data.items.length+'">'+dates(data.window.start)+' 월 ~ '+dates(data.window.end-1)+' 일 · '+data.items.length+'건'+(data.failed.length?' · 일부 시장 조회 실패':'')+'</p>'+(cards?'<div data-wd-news-shelf></div>':'<p class="wd-empty">이번 주 수집된 뉴스가 없습니다.</p>');
        return Promise.resolve(cards&&showNewsShelf(mount.querySelector('[data-wd-news-shelf]'),cards,'이번 주 주요뉴스 카드')).then(function(){return data;});
      });
    }).catch(function(){mount.innerHTML='<p class="wd-empty">뉴스를 불러오지 못했습니다. 잠시 뒤 다시 확인해 주세요.</p>';});
  }
  function loadWeekendThemes(root) {
    var mount=root.querySelector('[data-hwr-themes]');if(!mount)return;
    mount.innerHTML=newsPanelHeading('')+'<div data-weekly-news-shared></div>';
    renderWeeklyNews(mount.querySelector('[data-weekly-news-shared]'));
  }
  function isBullishWeek(indices) {
    var values = (indices || []).filter(function (item) { return !item.group || item.group === 'index'; }).map(function (item) { return num(item && item.changeRate); }).filter(function (value) { return value != null; });
    return values.length ? values.reduce(function (sum, value) { return sum + value; }, 0) >= 0 : true;
  }
  // 2026-10-04 사용자 요청("캔들 말고 다른 걸로"): 장식 대신 정보를 그린다 - "주간 맥박".
  // 2026-10-05 사용자 지적("미국장이랑 구분을 할 수가 없잖아"): 4개 지수를 한 줄로 평균하면 국내·미국이 섞인다
  // (예: 9/28 주 KOSPI -1.09%·KOSDAQ +5.78% / 나스닥 +0.45%·S&P500 -0.27%). 국내(KOSPI·KOSDAQ)·미국(나스닥·S&P500) 두 줄로 나눈다.
  // 2026-10-05 사용자 요청: 잠시 선(직전 금요일 종가 기준 누적 등락)으로 그렸다가, 빨강·파랑 반반 캡슐 그림을 보고 "알약으로 표시"로 바꿨다.
  // 캡슐 왼쪽 절반 = 국내(KOSPI·KOSDAQ 주간 평균), 오른쪽 절반 = 미국(나스닥·S&P500 주간 평균). 절반마다 그 시장이 직전 주 금요일
  // 종가보다 위에서 끝났으면 빨강, 아래면 파랑, 데이터가 없으면 회색. 유리 광택·반짝이 입자는 장식이고 정보는 색과 아래 숫자뿐이다.
  // 반쪽마다 <title>로 월~금 누적 등락을 보여준다. 첫 페인트용 색은 인라인 fill로 박는다.
  var WEEK_DAYS_KO = ['일', '월', '화', '수', '목', '금', '토'];
  var PULSE_MARKETS = [
    { key: 'kr', label: '국내', symbols: ['KOSPI', 'KOSDAQ'] },
    { key: 'us', label: '미국', symbols: ['NASDAQ_INDEX', 'SP500_INDEX'] }
  ];
  var PILL_TONES = {
    up: ['color-mix(in srgb, var(--num-up, #C8372D) 60%, #fff)', 'var(--num-up, #C8372D)', 'color-mix(in srgb, var(--num-up, #C8372D) 70%, #000)'],
    down: ['color-mix(in srgb, var(--num-down, #1261C4) 60%, #fff)', 'var(--num-down, #1261C4)', 'color-mix(in srgb, var(--num-down, #1261C4) 70%, #000)'],
    flat: ['#d0d5dd', '#98a2b3', '#667085']
  };
  // 반짝이 입자 위치(반쪽 기준 0~1 좌표, 고정값이라 매번 같은 그림)
  var PILL_SPARKS = [[.18, .35, 1.1], [.32, .62, .7], [.46, .3, .8], [.58, .72, 1], [.7, .45, .6], [.84, .6, .9], [.26, .8, .6], [.64, .22, .7], [.9, .32, .6], [.4, .5, .5], [.12, .58, .5], [.76, .82, .6]];
  var pulseSeq = 0;
  // 지수별 base(직전 주 금요일 종가) 대비 날짜별 누적 등락률 목록
  function weeklyPulse(indices) {
    var byDate = {};
    (indices || []).filter(function (item) { return item && (!item.group || item.group === 'index'); }).forEach(function (item) {
      var base = num(item.base);
      if (base == null || base === 0) return;
      (item.series || []).forEach(function (point) {
        var close = num(point && point.close);
        var day = String(point && point.date || '').slice(0, 10);
        if (close == null || !day) return;
        (byDate[day] = byDate[day] || []).push((close - base) / base * 100);
      });
    });
    return byDate;
  }
  function average(list) {
    return list.length ? list.reduce(function (a, b) { return a + b; }, 0) / list.length : null;
  }
  function sentimentArt(indices) {
    var up = isBullishWeek(indices);
    var weekly = (indices || []).filter(function (item) { return item && (!item.group || item.group === 'index'); })
      .map(function (item) { return num(item.changeRate); }).filter(function (v) { return v != null; });
    var avg = average(weekly);
    var markets = PULSE_MARKETS.map(function (market) {
      var items = (indices || []).filter(function (item) { return item && market.symbols.indexOf(item.symbol) !== -1; });
      return { market: market, byDate: weeklyPulse(items), weekly: average(items.map(function (item) { return num(item.changeRate); }).filter(function (v) { return v != null; })) };
    }).filter(function (row) { return Object.keys(row.byDate).length; });
    var dayKeys = {};
    markets.forEach(function (row) { Object.keys(row.byDate).forEach(function (day) { dayKeys[day] = true; }); });
    var days = Object.keys(dayKeys).sort().slice(-5).map(function (day) {
      var parsed = new Date(day + 'T00:00:00+09:00');
      return { day: day, label: isNaN(parsed.getTime()) ? day.slice(8) : WEEK_DAYS_KO[parsed.getDay()] };
    });
    markets.forEach(function (row) {
      row.changes = days.map(function (d) { return row.byDate[d.day] ? average(row.byDate[d.day]) : null; });
    });
    var UP = 'var(--num-up, #C8372D)', DOWN = 'var(--num-down, #1261C4)';
    var id = 'hwrPill' + (++pulseSeq);
    var W = 168, H = 64, X = 6, Y = 8, PW = 156, PH = 46, R = 23, half = PW / 2;
    var byKey = {};
    markets.forEach(function (row) { byKey[row.market.key] = row; });
    var halves = PULSE_MARKETS.map(function (market, i) {
      var row = byKey[market.key];
      var weekly = row ? row.weekly : null;
      var tone = weekly == null ? 'flat' : weekly >= 0 ? 'up' : 'down';
      var c = PILL_TONES[tone];
      var x0 = X + i * half;
      var tip = market.label + (weekly == null ? ' 데이터 없음' : ' 주간 ' + signed(weekly) + ' (직전 금요일 종가 대비 '
        + row.changes.map(function (v, k) { return days[k].label + ' ' + (v == null ? '휴장' : (v > 0 ? '+' : '') + v.toFixed(2) + '%'); }).join(' · ') + ')');
      var sparks = PILL_SPARKS.map(function (p) {
        return '<circle cx="' + (x0 + p[0] * half).toFixed(1) + '" cy="' + (Y + p[1] * PH).toFixed(1) + '" r="' + p[2] + '" fill="#fff" fill-opacity=".55"/>';
      }).join('');
      return { market: market, row: row, weekly: weekly, tone: tone,
        defs: '<linearGradient id="' + id + market.key + '" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="' + c[0] + '"/><stop offset=".55" stop-color="' + c[1] + '"/><stop offset="1" stop-color="' + c[2] + '"/></linearGradient>',
        body: '<g class="hwr-pill-half is-' + tone + '"><title>' + escapeHtml(tip) + '</title><rect x="' + x0 + '" y="' + Y + '" width="' + half + '" height="' + PH + '" fill="url(#' + id + market.key + ')"/>' + sparks + '</g>' };
    });
    var pill = '<svg class="hwr-pill" viewBox="0 0 ' + W + ' ' + H + '" width="' + W + '" height="' + H + '">'
      + '<defs><clipPath id="' + id + 'c"><rect x="' + X + '" y="' + Y + '" width="' + PW + '" height="' + PH + '" rx="' + R + '"/></clipPath>'
      + halves.map(function (h) { return h.defs; }).join('')
      + '<radialGradient id="' + id + 'sh" cx=".5" cy=".5" r=".5"><stop offset="0" stop-color="#000" stop-opacity=".22"/><stop offset="1" stop-color="#000" stop-opacity="0"/></radialGradient></defs>'
      + '<ellipse class="hwr-pill-shadow" cx="' + (W / 2) + '" cy="' + (Y + PH + 5) + '" rx="' + (PW / 2 - 6) + '" ry="4" fill="url(#' + id + 'sh)"/>'
      + '<g clip-path="url(#' + id + 'c)">' + halves.map(function (h) { return h.body; }).join('')
      + '<rect x="' + (X + 14) + '" y="' + (Y + 5) + '" width="' + (PW - 28) + '" height="9" rx="4.5" fill="#fff" fill-opacity=".38"/>'
      + '<rect x="' + (X + half - 1) + '" y="' + Y + '" width="2" height="' + PH + '" fill="#fff" fill-opacity=".55"/></g>'
      + '<rect x="' + X + '" y="' + Y + '" width="' + PW + '" height="' + PH + '" rx="' + R + '" fill="none" stroke="#fff" stroke-opacity=".45" stroke-width="1"/>'
      + '</svg>';
    var labels = '<span class="hwr-pill-labels">' + halves.map(function (h) {
      var color = h.weekly == null ? '' : ' style="color:' + (h.weekly >= 0 ? UP : DOWN) + '"';
      return '<span><small>' + h.market.label + '</small><b class="' + signClass(h.weekly) + '"' + color + '>' + (h.weekly == null ? '-' : signed(h.weekly)) + '</b></span>';
    }).join('') + '</span>';
    var color = up ? UP : DOWN;
    var label = up ? '상승 마감 주간' : '하락 마감 주간';
    var aria = label + markets.map(function (row) { return ', ' + row.market.label + ' 주간 평균 ' + (row.weekly == null ? '확인 불가' : signed(row.weekly)); }).join('');
    return '<div class="hwr-sentiment hwr-pulse hwr-sentiment--' + (up ? 'up' : 'down') + '" style="color:' + color + '" aria-label="' + escapeHtml(aria) + '">'
      + (markets.length ? '<span class="hwr-pill-wrap">' + pill + labels + '</span>' : '')
      + '<span class="hwr-pulse-text"><strong>' + label + '</strong>' + (avg != null ? '<em>4개 지수 평균<b>' + signed(avg) + '</b></em>' : '') + '</span></div>';
  }
  function fxStatus(fx, fallbackLabel, fallbackMessage) {
    var analysis = fx && fx.analysis || {};
    var status = analysis.status || 'unknown';
    var label = analysis.label || fallbackLabel || '데이터 확인 중';
    var message = analysis.message || fallbackMessage || '1년 관측 데이터가 부족합니다.';
    return '<div class="hwr-fx-advice"><span class="hwr-fx-status hwr-fx-status--' + escapeHtml(status) + '">' + escapeHtml(label) + '</span><small>' + escapeHtml(message) + '</small></div>';
  }
  function rangeAnalysis(asset, fallbackMessage) {
    asset = asset || {};
    var points = (asset.chart || []).map(function (point) { return num(point && point.close); }).filter(function (value) { return value != null; }).slice(-365);
    var current = points.length ? points[points.length - 1] : num(asset.price);
    if (!points.length || current == null) return { status: 'unknown', label: '데이터 확인 중', message: fallbackMessage || '1년 관측 데이터가 부족합니다.' };
    var ordered = points.slice().sort(function (a, b) { return a - b; });
    var average = points.reduce(function (sum, value) { return sum + value; }, 0) / points.length;
    var low = ordered[0], high = ordered[ordered.length - 1];
    var p25 = ordered[Math.floor((ordered.length - 1) * .25)];
    var p75 = ordered[Math.floor((ordered.length - 1) * .75)];
    var common = { current: current, average: average, low: low, high: high, p25: p25, p75: p75 };
    if (current >= p75) return Object.assign({ status: 'caution', label: '고점 주의', message: '1년 관측 범위 상단이라 추격 매수는 주의' }, common);
    if (current <= p25) return Object.assign({ status: 'interest', label: '매수 관심 구간', message: '1년 관측 범위 하단이라 분할 접근을 검토' }, common);
    return Object.assign({ status: 'neutral', label: '중립·관망', message: '1년 평균 범위 안에서 방향을 확인' }, common);
  }
  function fxSparkline(fx, title, unit) {
    var analysis = fx && fx.analysis || {};
    var rows = (fx && fx.chart || []).map(function (point) { return { date: point && point.date, close: num(point && point.close) }; })
      .filter(function (row) { return row.close != null; });
    var points = rows.map(function (row) { return row.close; });
    if (points.length < 2) return '<div class="hwr-fx-chart hwr-fx-chart--empty">1년 추이 데이터 없음</div>';
    var reference = [analysis.low, analysis.high, analysis.average, analysis.p25, analysis.p75].map(num).filter(function (value) { return value != null; });
    var values = points.concat(reference);
    var min = Math.min.apply(null, values), max = Math.max.apply(null, values);
    var range = max - min || 1;
    var pad = range * .08;
    min -= pad; max += pad; range = max - min || 1;
    var y = function (value) { return 39 - ((value - min) / range * 34); };
    var poly = points.map(function (value, index) {
      var x = 2 + index * 96 / Math.max(1, points.length - 1);
      return x.toFixed(1) + ',' + y(value).toFixed(1);
    }).join(' ');
    var low = num(analysis.low), p25 = num(analysis.p25), average = num(analysis.average);
    var bandTop = p25 == null ? 39 : y(p25);
    var bandBottom = low == null ? 39 : y(low);
    var bandHeight = Math.max(0, bandBottom - bandTop);
    // 위 sparkline()과 같은 이유로 CSS 도착 전 첫 페인트용 프레젠테이션 속성을 같이 박는다.
    // 특히 <rect class="hwr-fx-interest-band">는 fill 기본값이 검정이라 CSS가 늦으면 차트
    // 자리에 검은 사각형이 그대로 보였다.
    var guideAttrs = ' stroke="#e2e8f0" stroke-width="1" stroke-dasharray="2 3" vector-effect="non-scaling-stroke"';
    var averageLine = average == null ? '' : '<line class="hwr-fx-average-line" x1="0" y1="' + y(average).toFixed(1) + '" x2="100" y2="' + y(average).toFixed(1) + '" stroke="#475569" stroke-width="1" stroke-dasharray="4 3" vector-effect="non-scaling-stroke"></line>';
    // 2026-08-31 회귀 수정: 여기 `fill="#2563eb" fill-opacity=".10"`을 쓰면 CSS의
    // `.hwr-fx-interest-band { fill: rgba(37,99,235,.10) }`가 fill만 덮고 fill-opacity는
    // CSS에 없어서 프레젠테이션 속성이 그대로 살아남는다 -> 0.10 x 0.10 = 불투명도 1%로
    // 매수 관심 구간이 사실상 안 보였다(2026-08-30 FOUC 수정에서 들어간 값).
    // CSS와 같은 최종 색을 fill 하나로 넣어 곱해지지 않게 한다.
    var interestBand = p25 == null || low == null ? '' : '<rect class="hwr-fx-interest-band" x="0" y="' + bandTop.toFixed(1) + '" width="100" height="' + bandHeight.toFixed(1) + '" rx="1" fill="rgba(255, 205, 90, 0.24)"></rect>';
    var spark = signClass(fx.change_rate);
    var fxGlow = glowParts(poly, 44, spark);
    // 2026-10-18 사용자 요청: 환율·금 선물 1년 차트도 마우스를 올리면 날짜와 값을 보여 준다(js/home-chart-hover.js가 읽는다).
    var fxIsUsd = unit === 'usd';
    var fxHover = JSON.stringify(rows.map(function (row, index) {
      var prev = index ? rows[index - 1].close : null;
      var change = prev ? (row.close / prev - 1) * 100 : null;
      var value = fxIsUsd ? '$' + row.close.toLocaleString('en-US', { maximumFractionDigits: 1 }) : row.close.toLocaleString('ko-KR', { maximumFractionDigits: 1 }) + '원';
      return [Math.round((2 + index * 96 / Math.max(1, rows.length - 1)) * 100) / 100, Math.round(y(row.close) / 44 * 10000) / 100,
        String(row.date || '').slice(0, 10) + ' 종가 ' + value + (change != null ? ' (전일 ' + (change > 0 ? '+' : '') + change.toFixed(2) + '%)' : '')];
    })).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    return '<div class="hwr-fx-chart" data-hover-points="' + fxHover + '"><svg class="hwr-fx-spark ' + spark + '" viewBox="0 0 100 44" width="100%" height="72" preserveAspectRatio="none" role="img" aria-label="최근 1년 ' + escapeHtml(title || '자산') + ' 추이">'
      + '<line class="hwr-fx-guide-line" x1="0" y1="5" x2="100" y2="5"' + guideAttrs + '></line>'
      + '<line class="hwr-fx-guide-line" x1="0" y1="39" x2="100" y2="39"' + guideAttrs + '></line>'
      + fxGlow.svg + interestBand + averageLine
      + '<polyline points="' + poly + '" fill="none" stroke="' + strokeAttr(spark, '#64748b') + '" stroke-width="1.7" vector-effect="non-scaling-stroke"></polyline></svg>' + fxGlow.dot + '</div>';
  }
  function rangeCard(fx, options) {
    fx = fx || {};
    options = options || {};
    var analysis = fx.analysis || rangeAnalysis(fx, options.fallbackMessage);
    var current = analysis.current != null ? analysis.current : fx.price;
    var average = analysis.average;
    var low = analysis.low, high = analysis.high, p25 = analysis.p25;
    var isUsd = options.unit === 'usd';
    var symbol = isUsd ? 'US' : 'KRW';
    // 2026-08-31: formatPrice()는 US 심볼이면 이미 '$'를 앞에 붙인다. 여기서 단위를 또
    // 붙여서 "$4,504.3$"처럼 달러 기호가 두 번 나오고 있었다(금 선물 카드 전부).
    // 원화만 뒤에 '원'을 붙인다.
    var display = function (value) {
      return value == null ? '-' : formatPrice(value, symbol) + (isUsd ? '' : '원');
    };
    // 숫자는 라벨과 분리해 nowrap으로 감싼다 - 좁은 폭에서 "1,411원"이 "1," / "411원"으로
    // 쪼개지던 문제(2026-08-31 사용자 리포트).
    var num_ = function (value) { return '<span class="hwr-fx-num">' + display(value) + '</span>'; };
    var status = (analysis.status || 'unknown').replace(/[^a-z-]/g, '');
    return '<article class="hwr-fx-card hwr-fx-card--' + escapeHtml(status) + '"><div class="hwr-card-title"><strong>' + escapeHtml(options.title || '원/달러 환율') + '</strong><span>최근 1년 기준</span></div><div class="hwr-fx-main"><strong>' + num_(current) + '</strong><b class="' + signClass(fx.change_rate) + '">' + signed(fx.change_rate) + '</b></div>' + fxSparkline(fx, options.title, options.unit) + '<div class="hwr-fx-legend"><span><i class="hwr-fx-legend-line hwr-fx-legend-line--average"></i>1년 평균 <b>' + num_(average) + '</b></span><span><i class="hwr-fx-legend-swatch"></i>매수 관심 ≤ ' + num_(p25) + '</span></div><div class="hwr-fx-range"><span>1년 저점 ' + num_(low) + '</span><span>1년 고점 ' + num_(high) + '</span></div><div class="hwr-fx-meta">' + fxStatus(fx, options.fallbackLabel, options.fallbackMessage) + '</div></article>';
  }
  // 관심종목 코드 -> 표시용 이름 맵. window.Watchlist.getList()는 #watchlist 컨테이너가
  // 실제로 DOM에 있는 페이지(예: /page/watchlist)에서만 채워지고 홈 화면(휴장 탭이 붙는
  // 곳)엔 그 컨테이너가 없어 항상 빈 배열이 된다 - 그래서 js/watchlist.js가 쓰는
  // localStorage 키(wl_codes_v1)를 여기서도 직접 읽는다(로그인 여부와 무관하게 항상
  // 최신 로컬 미러를 유지하는 키). 국내는 6자리 코드 그대로, 미국은 watchlist.js가
  // "US:AAPL" 형태로 저장하므로 접두어를 떼고 대문자로 맞춰 earnings-calendar의
  // symbol(6자리 코드 또는 대문자 티커)과 직접 비교 가능하게 만든다.
  function watchlistSymbolMap() {
    var list;
    try {
      list = JSON.parse(localStorage.getItem('wl_codes_v1') || '[]');
    } catch (error) {
      list = [];
    }
    var map = {};
    (Array.isArray(list) ? list : []).forEach(function (item) {
      var code = String((item && item.code) || '').trim();
      if (!code) return;
      var symbol = code.indexOf('US:') === 0 ? code.slice(3).toUpperCase() : code;
      map[symbol] = (item && item.name) || symbol;
    });
    return map;
  }
  function fmtIsoDate(date) {
    return date.getFullYear() + '-' + String(date.getMonth() + 1).padStart(2, '0') + '-' + String(date.getDate()).padStart(2, '0');
  }
  function myScheduleList(items, nameMap) {
    return '<ul class="hwr-schedule-list hwr-my-schedule-list">' + items.map(function (item) {
      var label = nameMap[String(item.symbol || '').toUpperCase()] || item.symbol;
      return '<li><time>' + escapeHtml(String(item.start || item.date || '').slice(5, 10)) + '</time><b class="hwr-schedule-market hwr-schedule-market--mine">보유</b><span><strong>' + escapeHtml(label) + '</strong> ' + escapeHtml(item.title || '') + '</span></li>';
    }).join('') + '</ul>';
  }
  // 표본이 하나도 없으면(관심종목 미등록, 또는 다음 주에 해당하는 일정이 없음) 마운트
  // 자체를 숨긴다 - "그냥 데이터만 붙여넣은 대시보드"가 되지 않도록 빈 섹션을 만들지 않음.
  function loadMyWatchlistSchedule(root, weekEndIso) {
    var mount = root.querySelector('[data-hwr-my-schedule]');
    if (!mount) return;
    var nameMap = watchlistSymbolMap();
    var symbols = Object.keys(nameMap);
    if (!symbols.length) { mount.hidden = true; return; }
    var end = weekEndIso ? new Date(weekEndIso + 'T00:00:00+09:00') : new Date();
    if (isNaN(end.getTime())) { mount.hidden = true; return; }
    var nextStart = new Date(end.getTime() + 3 * 86400000);
    var nextEnd = new Date(nextStart.getTime() + 6 * 86400000);
    var startIso = fmtIsoDate(nextStart);
    var endIso = fmtIsoDate(nextEnd);
    var months = [];
    var seenMonths = {};
    [nextStart, nextEnd].forEach(function (date) {
      var key = date.getFullYear() + '-' + (date.getMonth() + 1);
      if (!seenMonths[key]) { seenMonths[key] = true; months.push({ year: date.getFullYear(), month: date.getMonth() + 1 }); }
    });
    Promise.all(months.map(function (period) {
      if (window.EarningsCalendarFeed) return window.EarningsCalendarFeed.month(period.year, period.month);
      return window.NineHttp.json(EARNINGS_CALENDAR_URL + '?year=' + period.year + '&month=' + period.month)
        .then(function (payload) { return Array.isArray(payload) ? payload : (payload && payload.data) || []; })
        .catch(function () { return []; });
    })).then(function (groups) {
      var merged = [];
      groups.forEach(function (group) { merged = merged.concat(group); });
      var filtered = merged.filter(function (item) {
        var day = String(item && (item.start || item.date) || '').slice(0, 10);
        var symbol = String(item && item.symbol || '').toUpperCase();
        return day >= startIso && day <= endIso && nameMap.hasOwnProperty(symbol);
      }).sort(function (a, b) {
        return String(a.start || a.date || '').localeCompare(String(b.start || b.date || ''));
      });
      if (!filtered.length) { mount.hidden = true; return; }
      mount.hidden = false;
      mount.innerHTML = '<div class="hwr-card-title"><strong>내 종목 다음 주 일정</strong><span>관심종목 실적·공시 일정만 표시</span></div>' + myScheduleList(filtered, nameMap);
    }).catch(function () { mount.hidden = true; });
  }
  // 2026-10-04 요청: "다음 주 핵심 스케줄은 캘린더랑 연동돼서 다 볼 수 있게". 서버 schedule(주요 일정 일부)만 쓰지 않고
  // /page/stock-calendar가 쓰는 같은 모듈(StockCalendar.fetchEvents: 구글 캘린더+DART+미국 실적)에서 다음 주 월~일 일정을 모두 가져와 보여준다.
  // 모듈이 없거나 일정이 하나도 없으면 서버 일정 목록을 그대로 둔다.
  var CALENDAR_SCRIPT_URL = ((typeof NineAsset !== 'undefined' && NineAsset.base) || 'https://goodbyestarwars.github.io/tistory-ticker/') + 'js/stock-calendar.js?v=20261230-2027';
  var WEEKDAY_KO = ['일', '월', '화', '수', '목', '금', '토'];
  function loadCalendarModule() {
    if (window.StockCalendar && window.StockCalendar.fetchEvents) return Promise.resolve(window.StockCalendar);
    return new Promise(function (resolve) {
      var existing = document.querySelector('script[data-hwr-calendar]');
      var script = existing || document.createElement('script');
      function done() { resolve(window.StockCalendar && window.StockCalendar.fetchEvents ? window.StockCalendar : null); }
      script.addEventListener('load', done);
      script.addEventListener('error', function () { resolve(null); });
      if (!existing) {
        script.src = CALENDAR_SCRIPT_URL;
        script.async = true;
        script.setAttribute('data-hwr-calendar', '1');
        document.head.appendChild(script);
      }
      setTimeout(done, 8000);
    });
  }
  function calendarMarket(event) {
    var source = String(event && (event.source || event.provider) || '').toLowerCase();
    var title = String(event && event.title || '');
    if (/finnhub/.test(source) || /^\$[A-Z]/.test(title)) return '미국';
    if (/dart/.test(source)) return '한국';
    return '일정';
  }
  // 2026-10-04: "$PEP 실적발표 (장전)"에서 티커만 지워 "실적발표 (장전)"처럼 누구 일정인지 안 보이던 것을
  // 캘린더 모듈의 describe()(한글 회사명·지표 구분)로 바꾼다. 경제지표 시각은 KST로 붙인다.
  function calendarDay(event) {
    var start = String(event && (event.start || event.date) || '');
    if (!/T/.test(start)) return start.slice(0,10);
    var date = new Date(start);
    if (!isFinite(date.getTime())) return '';
    return new Date(date.getTime() + 9 * 3600000).toISOString().slice(0,10);
  }
  function scheduleWindow(date) {
    var day = new Date(date.getTime() + 9 * 3600000);
    var weekday = day.getUTCDay();
    // 이번 주 국내 거래가 끝났으면(주말, 연휴로 먼저 끝난 평일) 지난 일정 대신 다음 주를 보인다.
    var hours = window.MarketHours;
    var ahead = weekday === 0 || weekday === 6 || !!(hours && hours.krWeekDone && hours.krWeekDone(date));
    var offset = weekday === 0 ? 1 : (ahead ? 8 : 1) - weekday;
    var start = new Date(Date.UTC(day.getUTCFullYear(), day.getUTCMonth(), day.getUTCDate() + offset));
    var end = new Date(start.getTime() + 5 * 86400000);
    return {start:start, end:end, startIso:start.toISOString().slice(0,10), endIso:end.toISOString().slice(0,10), title:ahead ? '다음 주 주요 일정' : '이번 주 주요 일정'};
  }
  function calendarRow(event) {
    var day = calendarDay(event);
    var parsed = new Date(day + 'T00:00:00+09:00');
    var label = day.slice(5).replace('-', '/') + (isNaN(parsed.getTime()) ? '' : ' ' + WEEKDAY_KO[new Date(day + 'T00:00:00Z').getUTCDay()]);
    var info = window.StockCalendar && window.StockCalendar.describe
      ? window.StockCalendar.describe(event)
      : { kind: calendarMarket(event), text: String(event.title || '').replace(/^\$[A-Z]{1,6}\s+/, ''), important: false };
    var clock = /T/.test(String(event.start || '')) ? new Date(event.start).toLocaleTimeString('en-GB', {timeZone:'Asia/Seoul',hour:'2-digit',minute:'2-digit',hour12:false}) : '';
    var mine = watchlistSymbolMap()[String(event.symbol || '').toUpperCase()];
    var text = (mine ? '관심 · ' : '') + info.text + (clock && !event.us_date ? ' · ' + clock : '') + (event.us_date ? ' · 미국 ' + String(event.us_date).slice(5).replace('-', '/') + (event.us_session ? ' ' + event.us_session : '') : '');
    var finnhub = /finnhub\.io/i.test(String(event.link || ''));
    var link = finnhub ? '' : global.NineUI.safeUrl(event.link);
    var inner = link ? '<a href="' + escapeHtml(link) + '" target="_blank" rel="noopener">' + escapeHtml(text) + '</a>' : escapeHtml(text);
    return '<li class="' + (info.important ? 'is-key' : '') + '"><time>' + escapeHtml(label) + '</time><b class="hwr-schedule-market' + (info.kind === '지표' ? ' is-macro' : '') + '">' + escapeHtml(info.kind) + '</b><span>' + inner + '</span></li>';
  }
  function loadNextWeekCalendar(root) {
    var box = root.querySelector('[data-hwr-schedule]');
    if (!box) return;
    var range = scheduleWindow(new Date()), calendar;
    loadCalendarModule().then(function (module) {
      calendar = module;
      if (!calendar) throw new Error('calendar unavailable');
      var months = [];
      [range.start, range.end].forEach(function (date) {
        var year = date.getUTCFullYear(), month = date.getUTCMonth(), key = year + '-' + month;
        if (!months.some(function (m) { return m.key === key; })) months.push({key:key, year:year, month:month});
      });
      return Promise.all(months.map(function (m) { return calendar.fetchEvents(m.year,m.month); }));
    }).then(function (groups) {
      if (!document.body.contains(box)) return;
      var seen = {}, events = [].concat.apply([],groups).filter(function (event) {
        var day = calendarDay(event), key = String(event.start || '') + '|' + String(event.title || '');
        if (day < range.startIso || day > range.endIso || seen[key]) return false;
        seen[key] = true; return true;
      }).sort(function (a,b) { return calendarDay(a).localeCompare(calendarDay(b)) || String(a.start).localeCompare(String(b.start)); });
      var title = box.querySelector('.hwr-card-title > span');
      if (title) title.textContent = range.startIso.slice(5).replace('-','/') + ' 월 ~ ' + range.endIso.slice(5).replace('-','/') + ' 토 · 확인된 ' + events.length + '건';
      var list = box.querySelector('.hwr-schedule-list') || box.querySelector('.hwr-empty');
      var html = events.length ? '<ul class="hwr-schedule-list" tabindex="0" aria-label="월요일부터 토요일까지 확인된 국내·미국 일정 전체">' + events.map(calendarRow).join('') + '</ul>' : '<p class="hwr-empty">이 기간에 확인된 일정이 없습니다. 전체 캘린더에서 확인하세요.</p>';
      if (list) list.outerHTML = html;
    }).catch(function () {
      if (!document.body.contains(box)) return;
      var title = box.querySelector('.hwr-card-title > span');
      if (title) title.textContent = '기본 일정 일부 · 캘린더 연결 확인 필요';
    });
  }
  function scheduleList(items) {
    var range = scheduleWindow(new Date());
    var events = (items || []).filter(function (item) { var day = calendarDay(item); return day >= range.startIso && day <= range.endIso; })
      .map(function (item) { return Object.assign({},item,{start:item.start || item.date,source:item.market === 'us' ? 'finnhub' : 'dart'}); });
    return events.length ? '<ul class="hwr-schedule-list">' + events.map(calendarRow).join('') + '</ul>' : '<p class="hwr-empty">이번 기간의 국내·미국 일정을 확인하고 있습니다.</p>';
  }
  function isWeekendWindow(date) {
    // 2026-09-05: js/skin-shell.js의 MarketHours 하나만 본다. 여기 있던 창(토 07:00~
    // 월 06:00)이 홈의 휴장 창(토 09:00~월 09:00)과 달라서, 겹치지 않는 토 07:00~09:00에
    // 들어오면 리포트가 대시보드 앞에 붙고 휴장 안내가 화면 맨 밑으로 밀렸다.
    var hours = window.MarketHours;
    return hours ? hours.isWeekendClosed(date) : false;
  }
  function kstTime(ms) {
    return new Date(ms).toLocaleTimeString('en-GB', { timeZone: 'Asia/Seoul', hour12: false }) + ' KST';
  }
  function panelHeading(title, sub, tail) { return '<header class="wd-panel-head"><h3' + (['이번 주 주요 일정','다음 주 주요 일정'].indexOf(title) !== -1 ? ' class="ui-section-title"' : '') + '>' + title + '</h3><small>' + escapeHtml(sub || '') + '</small>' + (tail || '') + '</header>'; }
  function newsPanelHeading(sub, tail) {
    var icon = global.NineUI.icon('news', 'wd-news-title-icon');
    return panelHeading(icon + ' 이번 주 주요뉴스', sub, tail);
  }
  function bannerDate(value) {
    if (!value) return '미확인';
    var date = typeof value === 'string' ? new Date(value + 'T12:00:00+09:00') : value;
    if (!date || !isFinite(date.getTime())) return '미확인';
    return date.toLocaleDateString('ko-KR', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit', weekday: 'short' });
  }
  // 평일 휴장이면 쉬는 이유를 먼저 적는다("성탄절 · 한국·미국 휴장"). 주말은 기존 문구 그대로.
  function restReasonText(date) {
    var hours = global.MarketHours;
    if (!hours || !hours.krHolidayInfo || !hours.usRestReason || /^[06]$/.test(new Date(date.getTime() + 9 * 3600000).getUTCDay())) return '';
    var key = new Date(date.getTime() + 9 * 3600000).toISOString().slice(0, 10);
    var info = hours.krHolidayInfo(key), kr = info && info.marketClosed ? info.name : '', us = hours.usRestReason(date);
    if (us === '주말') us = '';
    if (kr && us) return (kr === us ? kr : kr + '·' + us) + ' · 한국·미국 휴장';
    return kr ? kr + ' · 한국 휴장' : us ? us + ' · 미국 휴장' : '';
  }
  function nextTradingDay() {
    var state = global.MarketHours && global.MarketHours.restOverview && global.MarketHours.restOverview(new Date());
    return state && state.next ? bannerDate(state.next) : '캘린더에서 확인';
  }
  // 2026-11-21 사용자 제공 일러스트(외부 캐릭터 포함, 권리 판단은 사용자). 장식용이라 대체 텍스트는 비운다. 실패하면 숨긴다.
  var SLEEP_ART = ((typeof NineAsset !== 'undefined' && NineAsset.base) || 'https://goodbyestarwars.github.io/tistory-ticker/') + 'img/weekend-sleep.webp';
  function sleepArtMarkup() {
    return '<img class="wd-sleep-art" src="' + SLEEP_ART + '" alt="" width="720" height="620" decoding="async" onerror="this.hidden=true">';
  }
  // Own the two original sections while closed. Comments retain their weekday
  // slots; moving nodes preserves every card, image, link and event listener.
  var contentSources = [
    {key:'briefing', selector:'.home-briefing-section'},
    {key:'stories', selector:'.site-footer-learn'}
  ];
  function restoreItem(item) {
    if (!item.node || !item.slot || !item.slot.parentNode) return;
    if (item.key === 'stories') item.slot.parentNode.removeAttribute('data-weekend-learn-slot');
    item.slot.parentNode.insertBefore(item.node, item.slot);
    item.slot.remove(); item.slot = null;
    item.node.hidden = item.wasHidden;
    item.node.removeAttribute('data-weekend-content');
  }
  function restoreContent() { contentSources.forEach(restoreItem); }
  // 2026-12-24 사용자 지적("휴장은 반영이 안 되어 있어"): PC는 휴장에서도 장중 홈처럼 시장 이야기 | 경제이야기를 한 칸 두 단으로 둔다.
  // 짝 맞추기는 js/home-editorial.js가 소유한다. 짝이 되면 경제이야기는 시장 이야기 칸을 따라오므로 따로 옮기지 않는다.
  function pairedStories() {
    var briefing = window.NineHomeBriefing;
    if (!briefing || !briefing.pair) return false;
    var wide = window.matchMedia('(min-width: 1101px)').matches;
    if (wide) restoreItem(contentSources[1]);
    briefing.pair();
    return wide && !!document.querySelector('.home-briefing-section > .site-footer-learn');
  }
  function syncContent(root, closed) {
    root = root || document.getElementById('homeWeeklyReport');
    if (typeof closed !== 'boolean') {
      var dashboard = document.querySelector('.home-dashboard');
      closed = !!(dashboard && dashboard.classList.contains('is-market-closed'));
    }
    if (!root || !closed) { restoreContent(); return; }
    var paired = pairedStories();
    contentSources.forEach(function (item) {
      var mount = root.querySelector('[data-wd-' + item.key + ']');
      if (!mount) return;
      if (item.key === 'stories' && paired) { mount.hidden = true; return; }
      var node = item.node && item.node.isConnected ? item.node : document.querySelector(item.selector);
      if (!node) { mount.hidden = true; return; }
      item.node = node;
      if (node.parentNode !== mount) {
        // The widget manager may have moved the original since our first render.
        // Capture that real weekday slot rather than restoring to an obsolete one.
        if (item.slot) item.slot.remove();
        item.slot = document.createComment('weekend-' + item.key + '-slot');
        node.parentNode.insertBefore(item.slot, node);
        if (item.key === 'stories') node.parentNode.setAttribute('data-weekend-learn-slot', '');
        item.wasHidden = node.hidden;
        mount.appendChild(node);
      }
      node.hidden = false;
      node.setAttribute('data-weekend-content', item.key);
      mount.hidden = false;
    });
  }

  if (window.matchMedia) {
    var readingWide = window.matchMedia('(min-width: 1101px)');
    if (readingWide.addEventListener) readingWide.addEventListener('change', function () { syncContent(); });
  }

  /* ───────── 주간 분석(2026-12-25): 숫자를 늘어놓지 않고 "그래서 무슨 뜻인가"에 답한다. 문장과 판단은 /weekly-analysis가 소유하고 여기서는 그리기만 한다. ───────── */
  function toneClass(tone) { return tone === 'up' ? 'is-up' : tone === 'down' ? 'is-down' : 'is-flat'; }
  function analysisFacts(facts) {
    if (!facts || !facts.length) return '';
    return '<dl class="wa-facts" data-count="' + facts.length + '">' + facts.map(function (f) {
      return '<div><dt>' + escapeHtml(f.label) + '</dt><dd class="' + toneClass(f.tone) + '">' + escapeHtml(f.value) + '</dd></div>';
    }).join('') + '</dl>';
  }
  function analysisBars(bars) {
    if (!bars || !bars.length) return '';
    var max = Math.max.apply(null, bars.map(function (b) { return Math.abs(b.value); })) || 1;
    return '<ul class="wa-bars" aria-label="업종별 주간 등락률">' + bars.map(function (b) {
      return '<li><span>' + escapeHtml(b.name) + '</span><i aria-hidden="true"><em class="' + (b.value < 0 ? 'is-down' : 'is-up') + '" style="width:' + Math.max(2, Math.abs(b.value) / max * 100).toFixed(1) + '%"></em></i><b class="' + signClass(b.value) + '">' + signed(b.value, 1) + '</b></li>';
    }).join('') + '</ul>';
  }
  function analysisRecord(record) {
    if (!record) return '';
    var row = function (label, rate, own) { return '<div><span>' + label + '</span><i aria-hidden="true"><em' + (own ? ' class="is-own"' : '') + ' style="width:' + rate + '%"></em></i><b>' + rate + '%</b></div>'; };
    return '<div class="wa-record"><strong>다음 주에 코스피가 오른 비율</strong>' + row('비슷한 주', num(record.rate) || 0, true) + row('평소', num(record.base) || 0) + '<p>' + escapeHtml(record.text) + '</p></div>';
  }
  function analysisCard(card, wide) {
    var bars = analysisBars(card.bars);
    return '<article class="wd-panel wa-card' + (wide || bars ? ' is-wide' : '') + '" data-wa-card="' + escapeHtml(card.key) + '"><span class="wa-label">' + escapeHtml(card.label) + '</span><h4>' + escapeHtml(card.question) + '</h4><p class="wa-answer">' + escapeHtml(card.answer) + '</p>'
      + '<div class="wa-body">' + (card.facts && card.facts.length || card.note ? '<div>' + analysisFacts(card.facts) + (card.note ? '<p class="wa-note">' + escapeHtml(card.note) + '</p>' : '') + '</div>' : '') + bars + '</div>'
      + (card.meaning ? '<p class="wa-meaning"><b>그래서</b>' + escapeHtml(card.meaning) + '</p>' : '') + analysisRecord(card.record) + '</article>';
  }
  function analysisMarkup(data) {
    var week = data.week || {}, narrow = 0;
    var cards = (data.cards || []).map(function (card, i, all) {
      // 두 칸씩 채운다. 짝이 없는 카드는 한 줄을 다 쓴다.
      var alone = !(card.bars && card.bars.length) && narrow % 2 === 0 && (!all[i + 1] || !!(all[i + 1].bars && all[i + 1].bars.length));
      narrow = card.bars && card.bars.length || alone ? 0 : narrow + 1;
      return analysisCard(card, alone);
    }).join('');
    return '<header class="wd-panel wa-lead"><span class="wa-label">' + escapeHtml(dateLabel(week.start) + '–' + dateLabel(week.lastTradingDay)) + ' 주간 분석</span><h3 class="ui-section-title">' + escapeHtml(data.title) + '</h3><ul>' + (data.lead || []).map(function (line) { return '<li>' + escapeHtml(line) + '</li>'; }).join('') + '</ul></header>'
      + '<div class="wa-grid">' + cards + '</div>'
      + (data.quiet && data.quiet.length ? '<section class="wd-panel wa-quiet"><h4 class="ui-section-title">이번 주에는 덜 중요했던 것</h4><ul>' + data.quiet.map(function (q) {
        return '<li><b>' + escapeHtml(q.name) + '</b> ' + escapeHtml(q.value) + ' <span>' + escapeHtml(q.reason) + '. 평소 한 주 폭은 ' + escapeHtml(q.usual) + '입니다' + (q.date && q.date < week.lastTradingDay ? '(' + escapeHtml(dateLabel(q.date)) + '까지)' : '') + '.</span></li>';
      }).join('') + '</ul></section>' : '')
      + (data.watch && data.watch.length ? '<section class="wd-panel wa-watch"><h4 class="ui-section-title">' + escapeHtml(dateLabel(week.next)) + '에 시작하는 주, 이것만 보세요</h4><ol>' + data.watch.map(function (w) {
        return '<li><b>' + escapeHtml(w.title) + '</b><p>' + escapeHtml(w.text) + '</p></li>';
      }).join('') + '</ol></section>' : '')
      + '<p class="wa-basis">국내 ' + escapeHtml(dateLabel(data.asOf && data.asOf.domestic)) + ' · 미국 ' + escapeHtml(dateLabel(data.asOf && data.asOf.us)) + ' 종가 기준. ' + escapeHtml(data.basis) + '</p>';
  }
  function analysisNotice(text) { return '<div class="wd-panel wa-lead"><span class="wa-label">주간 분석</span><p class="wd-empty">' + text + '</p></div>'; }
  var analysisMemo = null;
  function loadAnalysis(root, week) {
    var mount = root.querySelector('[data-hwr-analysis]');
    if (!mount) return;
    var saved = null;
    try { saved = JSON.parse(localStorage.getItem(ANALYSIS_CACHE_KEY) || 'null'); } catch (error) { saved = null; }
    // 지난주 분석을 이번 주 것처럼 보이지 않게, 같은 주에 저장한 것만 먼저 그린다.
    var usable = saved && saved.week && week && saved.week.end === week.end;
    if (usable) mount.innerHTML = analysisMarkup(saved);
    if (!analysisMemo || Date.now() - analysisMemo.t > 300000) {
      analysisMemo = {t:Date.now(), promise:global.NineHttp.json(ANALYSIS_URL, {timeoutMs:25000, fetchOptions:{cache:'no-store'}})};
    }
    var request = analysisMemo.promise;
    request.then(function (payload) {
      var data = payload && payload.data;
      if (!data || data.status !== 'ok') {
        analysisMemo = null;
        if (!usable && mount.isConnected !== false) mount.innerHTML = analysisNotice(data && data.status === 'pending' ? '마지막 거래일 자료를 모으는 중입니다. 다 모이면 분석을 보여드립니다.' : '주간 분석을 만들지 못했습니다. 아래 숫자는 그대로 볼 수 있습니다.');
        return;
      }
      try { localStorage.setItem(ANALYSIS_CACHE_KEY, JSON.stringify(data)); } catch (error) { /* 저장이 막혀도 화면은 그린다. */ }
      mount.innerHTML = analysisMarkup(data);
    }).catch(function (error) {
      analysisMemo = null;
      // 화면(Pages)이 서버보다 먼저 반영된 동안에는 주소가 없다(404). 오류 안내 대신 칸을 숨기고 기존 숫자 화면으로 둔다.
      if (!usable && error && Number(error.status) === 404) { mount.hidden = true; return; }
      if (!usable) mount.innerHTML = analysisNotice('주간 분석을 불러오지 못했습니다. 잠시 뒤 새로고침해 주세요.');
    });
  }

  function render(root) {
    if (newsCarousel) { newsCarousel.destroy(); newsCarousel = null; }
    restoreContent();
    root.classList.add('weekend-dashboard');
    root.innerHTML = '<div class="wd-live-panel" data-hwr-live></div>'
      + '<section class="wd-news-section" data-hwr-themes>' + newsPanelHeading('') + '<p class="wd-empty">뉴스 확인 중</p></section>'
      + '<div class="wd-reading" aria-label="시장 이야기와 이야기 시리즈"><section class="wd-panel" data-wd-briefing hidden></section><section class="wd-panel" data-wd-stories hidden></section></div>';
    loadWeekendLive(root);
    loadWeekendThemes(root);
    syncContent(root);
    setTimeout(function () { if (document.body.contains(root)) syncContent(root); }, 1500);
  }

  // 2026-08-30: css/home-weekly-report.css는 휴장 탭을 열 때에야 <link>로 붙는데,
  // localStorage 캐시가 있으면 바로 다음 줄에서 마크업까지 그려져 스타일이 도착하기 전
  // 몇 프레임이 그대로 페인트됐다(사용자 리포트: 휴장 전환 시 검은 대각선 덩어리가 뜸).
  // 스타일이 준비된 뒤에 본문을 그리고, 로드 실패나 지연이면 타임아웃으로 그냥 그린다
  // (그 경우에도 위 SVG 프레젠테이션 속성 덕분에 검은 덩어리로는 안 보인다).
  var styleReady = false;
  var stylePending = [];
  function markStyleReady() {
    if (styleReady) return;
    styleReady = true;
    var queued = stylePending.splice(0, stylePending.length);
    queued.forEach(function (fn) { fn(); });
  }
  function ensureStyle() {
    var link = document.querySelector('link[data-home-weekly-report-css]');
    if (!link) {
      link = document.createElement('link');
      link.rel = 'stylesheet';
      link.href = CSS_URL;
      link.setAttribute('data-home-weekly-report-css', '1');
      document.head.appendChild(link);
    }
    // 교차 출처(GitHub Pages) 스타일시트도 로드가 끝나면 link.sheet 객체는 생긴다.
    if (link.sheet) { markStyleReady(); return; }
    link.addEventListener('load', markStyleReady);
    link.addEventListener('error', markStyleReady);
    setTimeout(markStyleReady, STYLE_TIMEOUT_MS);
  }
  function whenStyleReady(fn) {
    if (styleReady) { fn(); return; }
    stylePending.push(fn);
  }
  function init() {
    var closedSelected = window.HomeMarketSelection && typeof window.HomeMarketSelection.get === 'function'
      && window.HomeMarketSelection.get() === 'closed';
    var existing = document.getElementById('homeWeeklyReport');
    if (!isWeekendWindow(new Date()) && !closedSelected) {
      restoreContent();
      if (existing) existing.remove();
      return null;
    }
    var feed = document.querySelector('.feed');
    if (!feed) return null;
    var dashboard = feed.querySelector('.home-dashboard');

    // 2026-09-04: 리포트는 **항상** 대시보드 바로 뒤에 둔다.
    //
    // 예전에는 붙이는 위치를 그때의 선택 시장(closedSelected)으로 갈랐는데, 주말 판정
    // 창이 두 곳에서 서로 달라서 어긋났다.
    //   - 이 파일 isWeekendWindow(): 토 07:00 ~ 월 06:00 → 리포트를 붙인다
    //   - skin-main.js isClosedWindowKst(): 토 09:00 ~ 월 09:00 → 시장이 'closed'가 된다
    // 겹치지 않는 토 07:00~09:00에 홈에 들어오면 리포트는 붙는데 시장은 아직 'us'라
    // else 가지를 타 **대시보드 앞**에 들어갔다. 그 상태에서 사용자가 휴장 탭을 누르면
    // 휴장 안내(WEEKEND MARKET NOTE)가 긴 주간 리포트 아래로 밀려 화면 맨 밑에 나왔다
    // (사용자 리포트: "이게 맨 밑에 있어"). init()이 다시 불려도 existing이 있으면
    // 그대로 return 해서 위치를 되돌릴 기회도 없었다.
    //
    // 리포트가 보이는 건 어차피 휴장일 때뿐이고(skin-main.js applyHomeMarketSession이
    // isClosed로 hidden을 동기화한다), 휴장 지면의 머리글은 대시보드 안의 휴장 안내다.
    // 그러니 리포트가 그 앞에 설 이유가 없다. 판정 창이 또 어긋나도 순서가 흔들리지
    // 않도록 위치를 시장 선택과 분리한다.
    if (existing) {
      if (dashboard && existing.previousElementSibling !== dashboard) {
        dashboard.insertAdjacentElement('afterend', existing);
      }
      return null;
    }
    ensureStyle();
    var root = document.createElement('section');
    root.id = 'homeWeeklyReport'; root.className = 'home-weekly-report';
    if (dashboard) dashboard.insertAdjacentElement('afterend', root);
    else feed.insertBefore(root, feed.firstChild);
    whenStyleReady(function () { render(root); });
    return root;
  }
  global.HomeWeeklyReport = { init: init, syncContent: syncContent, newsCardHtml: newsCardHtml, articleCardHtml: articleCardHtml, showNewsShelf: showNewsShelf, ensureStyle: ensureStyle, whenStyleReady: whenStyleReady, renderWeeklyNews:renderWeeklyNews, renderLiveMarkets:loadWeekendLive };
})(window);
