/**
 * 관심 지수 카드 - 공시 티커 바로 아래 고정 바 (모든 페이지 공통)
 *
 * 이전 버전은 <s_notice_rep>/<s_article_rep> 글 목록의 `.post-card`를 앵커로 삼아 그 위에
 * 끼워 넣었는데, 종목분석 같은 "페이지"(글 목록이 없는 커스텀 Tistory 페이지)에서는
 * `.post-card`가 아예 없어 body 맨 앞에 끼워지면서 레이아웃이 깨졌다(2026-07-16 실사 확인).
 * 그래서 페이지 종류와 무관하게 항상 같은 자리에 뜨도록 공시 티커 바로 아래 position:fixed
 * 바로 바꿨다 - style.css의 콘텐츠 시작 좌표(.page-wrap padding-top, .sidebar-left/
 * .sidebar-right top)는 이 바의 실제 높이(--qi-height CSS 변수)를 그대로 참조하게 해뒀다.
 *
 * 폭/위치: 처음엔 뷰포트 전체 폭을 썼는데 "화면을 너무 full로 쓴다"는 피드백을 받아
 * .main-layout과 동일한 max-width로 맞췄다(css의 .qi-wrap 참고).
 *
 * 접기/펼치기: qi_collapsed_v1(localStorage)에 저장하고, --qi-height를 40px/175px로
 * 바꿔서 그 값을 그대로 아래 콘텐츠 좌표 계산에 재사용한다(style.css :root 주석 참고).
 * 페이지 로드 시 깜빡임 없이 바로 반영되도록 DOMContentLoaded를 기다리지 않고
 * 스크립트가 평가되는 즉시(동기) documentElement에 세팅한다.
 *
 * "+" 버튼: 처음엔 가로 스크롤되는 카드 줄(.qi-grid) 안에 같이 있어서 스크롤 위치에 따라
 * 팝오버가 화면 오른쪽 끝 이상한 곳에 뜨는 문제가 있었다(2026-07-16 피드백) - 스크롤 영역
 * 밖의 별도 .qi-controls로 빼서 항상 버튼 바로 아래에 뜨게 고쳤다.
 *
 * 데이터 소스:
 * - 원달러/BTC 시세: GAS ?market=1 (과거 시세 이력 없음). BTC 차트/자정 기준점은 12차부터
 *   업비트 공개 API(CORS 전체 허용)를 브라우저에서 직접 호출해 보충(fetchUpbitBtc 참고)
 * - 코스피/코스닥/코스피200 야간선물/나스닥100/S&P500/필라델피아(SOX)/VIX/WTI:
 *   VM(https://goodbyestar.cloud/futures) (js/overnight-market.js와 같은 응답을 쓰는데, 그
 *   응답엔 최근 시세 배열(chart)이 이미 들어있어서 그걸 그대로 미니 스파크라인으로 그린다 -
 *   렌더링 방식도 overnight-market.js와 동일)
 *
 * 2026-07-16: 코스피/코스닥을 'market'(GAS, 이력 없음)에서 'futures'(VM, 이력 있음)로 전환해
 * 미니차트가 뜨게 했다 - VM의 chart/domestic/index/{KOSPI|KOSDAQ}/day 데이터를 "변동폭이
 * 튀어 신뢰 불가"로 오판해서 한동안 코스피 현물지수 수집 자체를 뺐었는데, 실시간 시세와
 * 대조해보니 실제로 정확한 데이터였음이 밝혀져 정정함(scripts/cloud-vm/domestic_futures.py
 * 상단 주석 참고). 원달러/BTC는 그대로 market 소스 유지(원달러는 VM에도 USDKRW로 있지만
 * 이 리본까지 굳이 바꿀 필요는 없어서 손대지 않음, BTC는 VM이 아예 안 다룸).
 *
 * 60초마다 갱신하되, 매번 카드를 통째로 비웠다가 다시 그리면 깜빡임이 생겨서(2026-07-16
 * 피드백) 최초 1회만 "불러오는 중" 틀을 그리고, 이후 갱신은 기존 DOM 노드의 텍스트/톤만 바꾼다.
 *
 * 2026-07-17: 가로 드래그 스크롤을 없애고 좌우 화살표 페이징으로 교체. 선택된 지수 전체
 * 데이터는 그대로 fetch해서 dataCache에 담아두고, 화면에는 현재 페이지 분량만 그린다 -
 * 페이지를 넘겨도 새로 fetch하지 않고 캐시에서 바로 채운다.
 *
 * 2026-07-17(6차): 토스증권 위젯 참고해 "큰 카드 1개 + 작은 카드 그리드" 배치로 재구성
 * (사용자 요청 - AI 한줄 코멘트/52주 최고·최저는 뒷받침할 데이터가 없어서 제외, 레이아웃만
 * 반영). 페이지 크기를 동적으로 정하던 방식(getPerPage)은 이 비대칭 레이아웃엔 안 맞아서
 * PER_PAGE 상수로 단순화했다.
 * 2026-07-17(8차): 그리드를 4x2(8개)에서 2x3(6개)로 변경(사용자가 직접 그린 스케치 반영) -
 * 한 페이지당 1(큰 카드) + 6(그리드) = 7개.
 *
 * 2026-07-17(9차): 원래 navbar 바로 아래 별도 고정 바였던 KRX 공시 티커(js/skin-main.js +
 * js/skin-shell.js)를 이 리본 오른쪽 "긴급속보" 패널로 흡수(사용자가 직접 그린 스케치 반영).
 * skin.html의 #shell-discTicker mount는 티스토리 치환 태그가 없는 순수 mount였어서
 * skin-shell.js가 더 이상 그 안을 채우지 않으면 그냥 빈 div로 남아 스킨 자체는 안 건드려도
 * 됐다(skin.html 원본 텍스트 배포 불필요). 공시 데이터 fetch/파싱 로직은 skin-main.js에서
 * 그대로 옮겨왔고(같은 GAS ?market=0), 가로 스크롤 대신 세로 스크롤 목록으로 렌더링 방식만
 * 바꿨다. 별도 바가 사라지면서 navbar(56px) 바로 아래로 이 리본 자체의 top이 올라왔다(이전:
 * navbar+disc-ticker=94px) - style.css의 콘텐츠 시작 좌표 오프셋도 같이 줄었다.
 *
 * 2026-07-17(10차): 그리드 열 폭을 168px로 고정해 카드를 왼쪽에 밀집시키자(사용자 피드백:
 * "넓게 벌려 놓으면 직관성이 떨어짐") 최대 선택(11종)이 전부 한 화면에 들어가게 돼서
 * 좌우 화살표 페이징을 제거하고 항상 전체를 그린다. 긴급속보는 장외 시간에 공시 RSS가
 * 통째로 비어 "속보 없음"만 떠 있던 걸 GAS ?rankNews=1(네이버 뉴스 헤드라인)로 폴백.
 *
 * 2026-07-17(13차): position:fixed -> absolute(스크롤하면 페이지와 함께 사라짐 - 사용자
 * 요청). 금 선물(GOLD) 추가(VM 수집기에도 같이 추가), 시세 소수점 표기, 갱신 20초, 카드
 * 폭 200px(풀네임).
 *
 * 2026-07-17(14차): BTC 미니차트가 라이브에서 간헐적으로 안 뜨는 문제(사용자 재확인) -
 * 13차의 "클라이언트가 직접 업비트 호출" 방식은 방문자 브라우저마다 업비트 레이트리밋/
 * CORS에 노출돼 근본적으로 불안정했다(레이트리밋 응답엔 CORS 헤더가 없어 "Failed to
 * fetch"로만 보임 - 원인 진단에 시간이 걸렸음). 다른 해외지수와 동일하게 VM 서버사이드
 * 수집(scripts/cloud-vm/btc_futures.py)으로 옮겨 BTC 전용 클라이언트 코드를 전부 제거 -
 * 이제 모든 지수가 완전히 같은 경로(futures 소스)를 탄다.
 */
(function (global) {
  'use strict';

  var GAS_TICKER_URL = 'https://goodbyestar.cloud/gas';
  var FUTURES_API = 'https://goodbyestar.cloud/futures';
  var CONTAINER_ID = 'quick-indices';
  // 13차: 60초 -> 20초(사용자 요청: "토스처럼 실시간으로"). 진짜 실시간(웹소켓)은 소스가
  // 없어서 폴링 주기 단축으로 근사 - VM은 30초 주기 수집이라 이보다 짧게 줄여도 무의미.
  var REFRESH_MS = 20 * 1000;
  var FETCH_TIMEOUT_MS = 8000;
  // The home market cards also consume spot-index chart history.
  // Bump the key so browsers do not reuse the old futures-only payload.
  var FUTURES_CACHE_KEY = 'quick_indices_futures_v3';
  var FUTURES_CACHE_MAX_AGE_MS = 60 * 1000;
  // 2026-07-17(10차): 카드가 왼쪽에 밀집되면서 선택 가능한 지수 전부(11종)가 한 화면에
  // 들어가게 됐다 - 좌우 화살표 페이징 제거, 항상 전체를 그린다(그리드는 CSS
  // grid-auto-flow:column으로 3줄씩 세로로 채우며 오른쪽으로 열이 늘어난다).

  // 2026-08-10: 상단 지수 리본은 홈 화면을 단순화하면서 제거한다. 데이터 조회 함수는
  // 메인 시장 카드가 재사용하므로 모듈은 남기되, 리본 높이는 항상 0으로 둔다.
  (function applyCollapsedHeightEarly() {
    document.documentElement.style.setProperty('--qi-height', '0px');
  })();

  var OPTIONS = [
    { key: 'kospi', label: 'KOSPI', source: 'futures', sourceKey: 'KOSPI' },
    { key: 'kosdaq', label: 'KOSDAQ', source: 'futures', sourceKey: 'KOSDAQ' },
    // 2026-07-17: GAS(market, 시세 이력 없음) -> VM(futures, 일봉 이력 있음)로 전환해
    // 미니차트가 뜨게 함 - VM이 USDKRW를 upsert_future_chart_rows로 따로 수집해두고 있었음
    // (scripts/cloud-vm/domestic_futures.py fetch_fx_daily_chart 참고).
    { key: 'usdkrw', label: '원/달러', source: 'futures', sourceKey: 'USDKRW' },
    // 2026-07-17(14차): 클라이언트가 직접 업비트를 호출하던 방식(source:'market' 시절엔
    // GAS로도 이력이 없었음)을 폐기 - VM(scripts/cloud-vm/btc_futures.py)이 서버사이드로
    // 수집하도록 옮겼다. 방문자 브라우저가 매번 업비트 레이트리밋/CORS에 노출되던 문제가
    // 원천적으로 사라짐(VM 자신은 30초에 1번만 호출).
    { key: 'btc', label: 'BTC', source: 'futures', sourceKey: 'BTC' },
    { key: 'kospi_night', label: 'KOSPI200 야간선물', source: 'futures', sourceKey: 'KOSPI200_NIGHT' },
    { key: 'nasdaq', label: '나스닥100 선물', source: 'futures', sourceKey: 'NASDAQ100' },
    { key: 'sp500', label: 'S&P500 선물', source: 'futures', sourceKey: 'SP500' },
    { key: 'dow', label: '다우 선물', source: 'futures', sourceKey: 'DOW' },
    { key: 'sox', label: '필라델피아 반도체', source: 'futures', sourceKey: 'SOX' },
    { key: 'wti', label: 'WTI 원유', source: 'futures', sourceKey: 'WTI' },
    // 2026-07-17(13차) 추가(사용자 요청) - VM 수집기(scripts/cloud-vm/foreign_futures.py)에
    // GOLD(GCcv1, COMEX 금 선물)를 같이 추가했다(push 후 5분 내 VM 자동배포).
    { key: 'gold', label: '금 선물', source: 'futures', sourceKey: 'GOLD' },
    { key: 'vix', label: 'VIX', source: 'futures', sourceKey: 'VIX' }
  ];
  var OPTION_BY_KEY = {};
  OPTIONS.forEach(function (o) { OPTION_BY_KEY[o.key] = o; });

  // 2026-07-31: 리본이 실제로 쓰는 심볼만 요청한다 - /futures는 21개 심볼을 한 번에 주는
  // 공용 엔드포인트라 리본이 안 쓰는 심볼(코스피200 주간선물·미국 현물지수·국채·ETH 등 9종)의
  // 일봉까지 홈 진입/폴링(20초)마다 받고 있었다. 위 OPTIONS에서 자동으로 뽑으므로 지표를
  // 추가해도 여기를 따로 고칠 필요가 없다. 선택 항목별로 쪼개지 않고 항상 같은 목록을
  // 보내는 이유는, 요청 URL이 고정돼야 VM의 짧은 TTL 캐시(main.py _futures_cache)를
  // 모든 방문자가 공유하고 지표 선택을 바꿔도 재조회가 안 생기기 때문이다.
  // symbols를 모르는 구버전 서버에서는 무시되고 기존 전체 응답이 온다(동작 동일).
  var FUTURES_SYMBOLS = OPTIONS
    .filter(function (o) { return o.source === 'futures'; })
    .map(function (o) { return o.sourceKey; })
    .concat(['NASDAQ_INDEX', 'SP500_INDEX', 'QQQ', 'SPY', 'SOXX']).concat(['US10Y', 'KOSPI200_DAY'])
    .join(',');
  var DEFAULT_SELECTED = ['kospi', 'kosdaq', 'usdkrw', 'nasdaq', 'sp500', 'vix', 'btc', 'wti'];

  // 네이버 스타일 참고 - 카드 상단에 국기/원자재 아이콘을 붙인다(2026-07-17).
  var FLAG_BY_KEY = {
    kospi: '🇰🇷', kosdaq: '🇰🇷', kospi_night: '🇰🇷',
    usdkrw: '💵', btc: '🪙',
    nasdaq: '🇺🇸', sp500: '🇺🇸', dow: '🇺🇸', sox: '🇺🇸', vix: '🇺🇸',
    wti: '🛢️', gold: '🥇'
  };

  var chartInstances = {}; // key -> { chart, series }
  var dataCache = {}; // key -> {price, change, changeRate, chart} - 마지막으로 받은 값(선택 변경 시 재사용)

  // ---- localStorage: 선택 목록 ----

  // ---- localStorage: 접힘 상태 ----

  function readFuturesCache() {
    try {
      var cached = JSON.parse(localStorage.getItem(FUTURES_CACHE_KEY) || 'null');
      if (!cached || !Array.isArray(cached.data) || Date.now() - Number(cached.savedAt) > FUTURES_CACHE_MAX_AGE_MS) return null;
      return cached.data;
    } catch (error) { return null; }
  }

  function writeFuturesCache(data) {
    try { localStorage.setItem(FUTURES_CACHE_KEY, JSON.stringify({ savedAt: Date.now(), data: data })); }
    catch (error) { /* 캐시가 없어도 현재 응답은 표시한다. */ }
  }

  // ---- 데이터 조회 ----

  function fetchJson(url) {
    return global.NineHttp.json(url, { timeoutMs: FETCH_TIMEOUT_MS });
  }

  function fetchMarket() { return fetchJson(GAS_TICKER_URL + '?market=1'); }
  // Background pollers own collection; page loads only read their stored quotes.
  function fetchFutures() {
    var cached = readFuturesCache();
    var request = fetchJson(FUTURES_API + '?symbols=' + encodeURIComponent(FUTURES_SYMBOLS) + '&stored_only=true').then(function (json) {
      var items = json.data || [];
      writeFuturesCache(items);
      return items;
    });
    // 이전 시세를 먼저 그려 차트/지표 카드가 네트워크 응답을 기다리지 않게 하고,
    // 다음 20초 갱신에서 백그라운드의 최신 응답으로 교체한다.
    if (cached) {
      // 캐시를 즉시 반환하되 백그라운드 갱신 실패가 콘솔의 unhandled rejection이
      // 되지 않도록 소비한다. 다음 폴링에서 저장된 최신 응답을 사용한다.
      request.catch(function () {});
      return Promise.resolve(cached);
    }
    return request;
  }

  // ---- 긴급속보(KRX 공시 티커, 옛 js/skin-main.js에서 이식) ----
  // 파싱 로직은 원본과 동일(같은 GAS ?market=0), 렌더링만 가로->세로 스크롤 목록으로 변경.

  // ---- 포맷/톤 ----

  // ---- 마운트: 2026-07-27부터 홈("/")에서만 노출(사용자 요청, 다른 페이지는 위젯 자체를 안 띄움) ----

  // ---- 최초 렌더(틀 생성) ----

  // ---- 카드 순서 드래그 (2026-07-16 추가: 바 위치 자체는 고정, 카드 순서만 바꿀 수 있게) ----

  // ---- 갱신(기존 카드 값만 업데이트 - 깜빡임 방지) ----

  // ---- 미니 스파크라인 (js/overnight-market.js와 동일한 Lightweight Charts 지연 로드 패턴) ----

  // ---- "+ 지수 추가" 팝오버 (스크롤 영역 밖 .qi-controls에 있어 버튼 바로 아래에 뜬다) ----

  function init() {
    document.documentElement.style.setProperty('--qi-height', '0px');
    var existing = document.getElementById(CONTAINER_ID);
    if (existing) existing.remove();
  }

  var QuickIndices = { init: init, fetchMarket: fetchMarket, fetchFutures: fetchFutures };
  global.QuickIndices = QuickIndices;

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})(window);
