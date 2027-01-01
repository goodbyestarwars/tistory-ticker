/**
 * 종목별 외국인·기관 수급 조회 위젯
 * 종목명 검색(기존 KRX_MAP 자동완성 재사용) -> GAS 프록시 ?action=foreignFlow&code= 호출 ->
 * 롤링 합산 표 + 순매매량 라인차트 + 외국인 보유율 미니차트 렌더링.
 *
 * window.KRX_MAP(종목명->코드)이 이 스크립트보다 먼저 로드되어야 함.
 * 서버 캐시 없음(온디맨드 크롤링) - 대신 이 스크립트가 종목별 5분 메모리 캐시로
 * 같은 종목 반복 조회를 디바운스한다(네이버 부하/GAS 호출량 억제).
 *
 * 공매도/대차거래/연기금 섹션(ff-extra-*):
 * 2026-07-13: GAS ?action=investorFlow 경유 방식은 폐기됨 - GAS->VM 구간이 간헐적으로
 * 통째로 막히는 원인 불명 현상이 있어, 브라우저가 VM(키움 REST API 상시 서버, HTTPS
 * 도메인)을 직접 호출하도록 바꿈(CORS로 이 블로그 도메인만 허용). VM은 종목코드 제한이
 * 없어 전 종목 커버(예전 data/investor-flow-cache.js 정적 스냅샷은 섹터풀 238종목만
 * 커버했음 - 폐기). 실패 시(네트워크 오류 등) 안내 문구만 표시(에러 아님, 조용히 생략하지
 * 않고 이유를 보여준다).
 */
(function (global) {
  'use strict';

  var GAS_TICKER_URL = 'https://goodbyestar.cloud/gas';
  var KIWOOM_VM_URL = 'https://goodbyestar.cloud';
  var CONTAINER_SELECTOR = '#foreign-flow';
  var FETCH_TIMEOUT_MS = 20000; // 종목별 조회 기본 제한시간
  // VM 가격차트는 정상일 때 1~2초다. 여기서 오래 끌면 GAS 폴백으로 넘어갈 기회조차
  // 늦어지므로 기본 제한시간보다 짧게 끊는다.
  var FLOW_CHART_VM_TIMEOUT_MS = 8000;
  // 차트 흐름 집계도 VM에서는 캐시 파일 서빙이라 이 안에 안 들어오면 GAS 폴백이 낫다.
  var SIGNAL_VM_TIMEOUT_MS = 8000;
  // 첫 화면에 없어도 되는 곁가지 데이터를 기다려주는 한도. 이 안에 안 오면 일단 없이
  // 그리고, 늦게 도착한 값은 각자의 경로로 반영된다(시세는 startQuotePolling이 헤더를
  // 갱신하고, 나머지는 캐시에 남아 탭을 열 때 쓰인다).
  var SIDE_DATA_DEADLINE_MS = 2500;
  // 2026-09-12: 예전에는 60초였다. 실측(/foreign-flow/005930)은 10.5초라 60초는 정상
  // 응답을 기다리는 시간이 아니라 죽은 요청을 붙들고 있는 시간이다. 실패 시 재시도
  // 한 번 + GAS 폴백까지 더하면 최악 140초 동안 Promise.all이 화면을 막았다.
  var FLOW_VM_TIMEOUT_MS = 20000;
  // GAS ?action=flowChart는 VM /ohlc를 다시 부르는 중간 경유지라 운영 실측에서
  // 28~30초가 걸린 적이 있다(2026-09-03). renderResult는 차트가 없으면
  // buildFlowChartFallback으로 대체하므로 무한정 기다릴 이유가 없다.
  var FLOW_CHART_GAS_TIMEOUT_MS = 10000;
  // 수급 보조지표(공매도·신용·연기금). 실측 2.7초라 이 한도는 정상 응답을 자르지
  // 않고 꼬리만 자른다. entry는 코드 전역이 `entry && ...`로 다루는 값이라 null이
  // 이미 정상 입력이다.
  var INVESTOR_FLOW_DEADLINE_MS = 8000;
  // 전종목 차트 흐름 집계는 GAS가 약 2.4MB 스냅샷을 반환하고 콜드 스타트가 겹치면
  // 기본 조회보다 오래 걸릴 수 있다. 짧은 제한시간 때문에 정상 응답도 오류 화면으로
  // 바뀌던 문제를 막기 위해 초기 집계 요청만 별도 여유를 둔다.
  var SIGNAL_FETCH_TIMEOUT_MS = 60000;
  var SIGNAL_FETCH_RETRY_DELAY_MS = 800;
  var MAX_SUGGESTIONS = 8;
  var CLIENT_CACHE_MS = 5 * 60 * 1000;
  var STOCK_ICON_BASE = ((typeof NineAsset !== 'undefined' && NineAsset.base) || 'https://goodbyestarwars.github.io/tistory-ticker/') + 'img/stock-icons/';
  var KRX_MAP_JS = ((typeof NineAsset !== 'undefined' && NineAsset.base) || 'https://goodbyestarwars.github.io/tistory-ticker/') + 'data/krx_map.js';
  var WICS_MAP_JS = ((typeof NineAsset !== 'undefined' && NineAsset.base) || 'https://goodbyestarwars.github.io/tistory-ticker/') + 'data/site-sector-map.js';
  var krxMapPromise = null;
  var wicsMapPromise = null;
  // 신규상장·특수코드는 정적 data/krx_map.js 갱신보다 사용자가 먼저 검색한다.
  // 코드/이름 보정만 추가하고, 시세·차트 데이터는 기존 VM/GAS 경로를 그대로 탄다.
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

  function applyDomesticListingFallbacks() {
    global.KRX_MAP = global.KRX_MAP || {};
    DOMESTIC_LISTING_FALLBACKS.forEach(function (row) {
      if (!global.KRX_MAP[row.name]) global.KRX_MAP[row.name] = row.code;
    });
    return global.KRX_MAP;
  }

  // 종목코드.svg -> 실패 시 .png -> 그마저 없으면 숨김(3단 폴백, img/stock-icons/README.md 규칙)
  global.__stockIconFallback = global.__stockIconFallback || function (img) {
    if (img.getAttribute('data-fb') === '1') { img.style.display = 'none'; return; }
    img.setAttribute('data-fb', '1');
    img.src = img.src.replace(/\.svg(\?.*)?$/, '.png');
  };
  function stockIconHtml(code, cls) {
    if (!code) return '';
    return '<img class="' + cls + '" src="' + STOCK_ICON_BASE + encodeURIComponent(code) + '.svg" alt="" loading="lazy" onerror="window.__stockIconFallback(this)">';
  }

  var CHART_W = 820;
  var CHART_H = 280;
  var RATIO_H = 120;
  // 2026-08-23: 순매매량 추이(CHART_H)와 보유율 추이(RATIO_H)를 한 줄에 절반씩 배치하면서
  // 두 차트의 viewBox 세로 비율이 서로 달라(280 vs 120) 나란히 놓았을 때 높이가 눈에 띄게
  // 안 맞아 보였다(사용자 리포트: "상하 크기가 이상하지 않니?"). RATIO_H는 RSI(14) 차트도
  // 같이 쓰고 있어(전체폭 단독 배치라 이 문제가 없음) 그쪽은 그대로 두고, 보유율 추이
  // 전용으로 CHART_H와 같은 높이를 쓰는 별도 상수를 둔다 - 같은 폭일 때 두 차트 높이가
  // 정확히 같아진다.
  var FOREIGN_RATIO_H = CHART_H;
  var PAD = { l: 68, r: 16, t: 16, b: 30 };

  var FCHART_H = 360;
  var MA_COLORS = { ma3: '#f08c00', ma5: '#d24f45', ma20: '#1261c4', ma60: '#0ca678', ma112: '#7048e8', ma448: '#6b7280' };
  var MA_WIDTHS = { ma5: 1, ma20: 1, ma60: 1, ma224: 3 };
  var ICHIMOKU_CLOUD_FILL = 'rgba(90,170,215,0.4)'; // 2026-08-22 요청: "더 진한 색으로" - 옅은 하늘색 0.24 알파에서 더 짙고 채도 높은 파랑 0.4 알파로 조정
  var ICHIMOKU_BORDER_COLOR = 'rgba(0,0,0,0)';
  // 224일선은 다른 이평선과 구분되는 장기 추세선이라 검은색+굵게(사용자 요청, 2026-07-22) -
  // 다만 순검은색은 다크모드 차트 배경(#222)에서 안 보이므로 테마에 따라 흰색으로 바꿔준다.
  function ma224Color() {
    return document.documentElement.classList.contains('dark') ? '#f1f3f5' : '#000000';
  }
  // 일목균형표는 선행스팬 1·2 사이 구간만 파란색 구름으로 표시하고 경계선은 숨긴다.

  // TradingView Lightweight Charts(오픈소스, CDN 지연 로드) - 가격 캔들차트 렌더링 엔진.
  // 손으로 그리던 SVG 캔들차트를 대체 - 확대/축소·패닝·크로스헤어를 라이브러리가 제공.
  // 차트 공통 엔진(js/chart-core.js 외): 이 파일이 실제로 내려온 곳을 기준으로 받는다(운영=GitHub Pages, 로컬 점검=로컬 서버).
  var CHART_BASE = (function () {
    var src = document.currentScript && document.currentScript.src;
    var m = src && src.match(/^(.*\/)js\/foreign-flow\.js/);
    return m ? m[1] : 'https://goodbyestarwars.github.io/tistory-ticker/';
  }());
  var CHART_CORE_URL = CHART_BASE + 'js/chart-core.js?v=20261229-volume-ma-bold';
  var CHART_OPTIONAL = ['drawing', 'sr'];   // 못 받아도 차트는 그려진다(해당 기능만 빠진다)
  // 매물대 분석 공통 계산(js/volume-profile-analysis.js, 차트검색과 같은 파일). 못 받으면 분석 패널만 빠진다.
  var VP_ANALYSIS_URL = CHART_BASE + 'js/volume-profile-analysis.js?v=20261019-vp1';
  // 트레이더 보드의 현재 추세는 차트 화면 '오늘 흐름'과 같은 js/candle-flow.js trendOf 를 쓴다(같은 판정을 두 번 만들지 않음).
  var lwcChart = null;         // 현재 렌더된 차트 인스턴스(재검색 시 정리용)
  var lwcChartContainer = null;
  var lwcScope = null;         // 차트 한 개가 만든 구독·옵저버·오버레이를 한 번에 해제하는 범위(chart-core)
  var flowRenderId = 0;
  var lwcMarkers = null;       // v5 Series Markers 플러그인
  var drawingCtl = null;       // chart-drawing 컨트롤러(차트 하나당 하나)
  var waveHandle = null;       // chart-wave-overlay 핸들
  var flowChartFont = 'sans-serif';
  var waveState = { enabled: false, level: 'medium' };   // 자동 파동: 대파동 major · 중파동 medium(기본) · 소파동 minor

  function resizeForeignFlowChart() {
    if (!lwcChart || !lwcChartContainer || !lwcChart.resize) return;
    global.requestAnimationFrame(function () {
      if (!lwcChart || !lwcChartContainer) return;
      var width = lwcChartContainer.clientWidth;
      var height = lwcChartContainer.clientHeight;
      if (width > 0 && height > 0) {
        try {
          lwcChart.resize(width, height);
          var panes = lwcChart.panes ? lwcChart.panes() : [];
          if (panes.length > 1) {
            var subHeight = Math.max(42, Math.round(height * 0.14));
            if (panes[0].setHeight) panes[0].setHeight(Math.max(220, height - subHeight * (panes.length - 1)));
            panes.slice(1).forEach(function (pane) { if (pane.setHeight) pane.setHeight(subHeight); });
          }
        } catch (e) { /* 레이아웃 정리 후 다음 요청에서 재시도 */ }
      }
    });
  }
  global.addEventListener('tistory-chart-resize', resizeForeignFlowChart);

  var cacheByCode = {};   // code -> { t, data }
  var inflightByCode = {}; // code -> Promise
  var investorFlowCache = {};    // code -> { t, data }
  var investorFlowInflight = {}; // code -> Promise
  var quoteCache = {};    // code -> { t, data } - 헤더 현재가용
  var quoteInflight = {}; // code -> Promise
  var fundamentalsCache = {};    // code -> GAS ?action=fundamentals 응답(당일 내내 유효, 새로고침 시 초기화)
  var fundamentalsInflight = {}; // code -> Promise
  var investOpinionCache = {};    // code -> VM /invest-opinion/{code} 응답(2026-08-23 신설)
  var investOpinionInflight = {}; // code -> Promise
  var researchReportsCache = {};  // code -> VM /research-reports/{code}, 원문 펼칠 때만 조회
  var researchReportsInflight = {};
  var etfInfoCache = {};           // code -> VM /etf-components/{code}, ETF 종목에만 조회
  var etfInfoInflight = {};
  var newsMomentumCache = {};    // code -> VM news_momentum.db 조회 결과
  var newsMomentumInflight = {}; // code -> Promise
  var activeView = 'company';    // 'company'(기업정보, 펀더멘탈 포함) | 'flow' | 'apt' | 'chart' | 'momentum' | 'sim'

  // ---- 종합 점수 요약 박스용 (수급/공매도/연기금/기술적 점수 + AI 한줄요약) ----
  var PENSION_TONE_SCORE = {
    very_positive: 90, positive: 75, neutral_positive: 60, neutral: 50, caution: 25
  };
  // 연기금 해석 라벨 뱃지 색: 비중 확대 쪽(긍정)은 매수 색, 비중 축소 쪽(경계)은 매도 색
  var TONE_BADGE_CLASS = {
    very_positive: 'ff-badge-buy', positive: 'ff-badge-buy', neutral_positive: 'ff-badge-buy',
    neutral: 'ff-badge-neutral', caution: 'ff-badge-sell'
  };
  // 공매도 압박 등급(약함=안전)을 위 톤 팔레트에 얹어서 색만 재사용.
  // '위험'(2026-07-22): KRX 공매도 과열종목 지정 + 실제 주가 하락 + 공매도/대차잔고 증가가
  // 전부 겹칠 때만 뜨는 별도 승격 등급(investor_flow.py apply_danger_override) - 100점
  // 계산상의 '매우 강함'과 같은 톤(caution)을 쓰되 라벨 자체로 구분한다.
  var SHORT_GRADE_TONE = {
    '매우 약함': 'very_positive', '약함': 'positive', '보통': 'neutral',
    '강함': 'caution', '매우 강함': 'caution', '위험': 'caution'
  };

  // ---- 차트 흐름별 탐색 ----
  // 공통 auto-wave.chartFlowOf로 계산된 조회 전용 모양 분류.
  // 기존 스윙 후보·주문 판정과 분리된 서버 흐름·자료 상태 그룹을 표시한다.
  var FLOW_META = [
    { key: 'upturn', label: '상승 전환', tone: 'up', description: '하락 뒤 저점을 다시 지키고 반등 고점을 넘어 3일 이상 버틴 종목입니다. 돌파 10일째까지만 둡니다.' },
    { key: 'uptrend', label: '상승 추세 지속', tone: 'up', description: '고점과 저점이 함께 높아지는 상승 흐름입니다. 눌림 뒤 다시 오르는 종목은 (재개)로 표시합니다.' },
    { key: 'compression', label: '수렴·압축', tone: 'neutral', description: '고점은 낮아지고 저점은 높아지며 폭이 줄어드는 구조입니다. 선이 깨진 종목은 빠집니다.' },
    { key: 'downturn', label: '하락 전환', tone: 'down', description: '상승 뒤 고점을 넘지 못하고 조정 저점을 깬 채 3일 이상 지난 종목입니다. 이탈 10일째까지만 둡니다.' },
    { key: 'downtrend', label: '하락 추세 지속', tone: 'down', description: '고점과 저점이 함께 낮아지는 하락 흐름입니다.' }
  ];
  // Complete coverage: observation shapes and data conditions remain separate.
  FLOW_META.push({key:'rebound',label:'하락 중 반등',tone:'up',description:'하락 흐름 안의 단기 회복입니다. 상승 전환 확정과 구분합니다.'});
  FLOW_META.push({key:'pullback',label:'상승 중 조정',tone:'down',description:'앞선 상승 뒤 조정 중이며 이전 구간 저점은 유지합니다.'});
  FLOW_META.push({key:'bottoming',label:'하락 후 바닥 형성',tone:'neutral',description:'하락 뒤 저점 부근의 횡보입니다. 바닥 확정을 뜻하지 않습니다.'});
  FLOW_META.push({key:'topping',label:'상승 후 고점 횡보',tone:'neutral',description:'상승 뒤 고점 부근에서 방향이 약해진 흐름입니다.'});
  FLOW_META.push({key:'range',label:'일반 횡보',tone:'neutral',description:'뚜렷한 방향보다 범위 안 왕복 등락이 우세합니다.'});
  FLOW_META.push({key:'up_forming',label:'상승 흐름 형성 중',tone:'up',description:'오르고 있지만 상승 추세로 확인되지는 않은 종목입니다. 횡보 중 반등과 전환 10일이 지난 종목도 여기에 둡니다.'});
  FLOW_META.push({key:'down_forming',label:'하락 흐름 형성 중',tone:'down',description:'내리고 있지만 하락 추세로 확인되지는 않은 종목입니다. 전환 10일이 지난 종목도 여기에 둡니다.'});
  FLOW_META.push({key:'mixed',label:'방향 혼조',tone:'neutral',description:'기간별 방향이 엇갈리거나 고점·저점이 양방향으로 확장됩니다.'});
  FLOW_META.push({key:'inactive',label:'거래·가격 움직임 부족',tone:'neutral',description:'최근 거래·가격 움직임이 부족합니다. 거래정지를 단정하지 않습니다.'});
  FLOW_META.push({key:'short_history',label:'짧은 이력',tone:'neutral',description:'80봉 미만입니다. 확보한 일봉 수와 최근 모양을 표시합니다.'});
  FLOW_META.push({key:'data_stale',label:'데이터 지연',tone:'neutral',description:'스캔 기준일과 마지막 저장 일봉 날짜가 다릅니다.'});
  FLOW_META.push({key:'data_error',label:'데이터 확인 필요',tone:'neutral',description:'일봉 결측·날짜·가격 오류를 별도 표시합니다.'});
  // 2026-12-24 사용자 요청: 카드를 큰 방향별로 묶는다. 선 색(최근 움직임)이 아니라 흐름의 방향 기준이라
  // '하락 중 반등'은 하락, '상승 중 조정'은 상승이다. 분류 판정은 바꾸지 않는다.
  // 2026-12-31 사용자 확정: 15칸 → 13칸. 서버 분류 이름은 남기고 화면에서만 합친다.
  var FLOW_ALSO = { uptrend: ['uptrend_resume'], up_forming: ['range_rebound'] };
  var FLOW_GROUPS = [
    { key: 'up', label: '상승', flows: ['upturn', 'up_forming', 'uptrend', 'pullback'] },
    { key: 'flat', label: '보합', flows: ['range', 'compression', 'bottoming', 'topping', 'mixed'] },
    { key: 'down', label: '하락', flows: ['downturn', 'down_forming', 'downtrend', 'rebound'] },
    { key: 'etc', label: '기타 (거래 부족·짧은 이력·자료 상태)', flows: ['inactive', 'short_history', 'data_stale', 'data_error'] }
  ];
  // '잡주 제거'(2026-12-27 사용자 지시). 기준은 시장지도의 기존 최소 조건(시총 1,000억·거래대금 10억)과
  // 검색기 공통 제외(동전주·스팩·우선주·거래 없음)를 따른다. 표시만 거르고 분류·저장 자료는 그대로다.
  var JUNK_MIN_CAP_EOK = 1000, JUNK_MIN_VALUE = 1000000000, JUNK_MIN_PRICE = 1000;
  var JUNK_RULE = '시총 1,000억원 미만 · 20일 평균 거래대금 10억원 미만 · 1,000원 미만 · 우선주 · 스팩 · 거래 없는 종목';
  var hideJunk = false;
  function isJunk(row) {
    if (!(row.price >= JUNK_MIN_PRICE) || !(row.volume > 0)) return true;
    if (!(row.price * row.volumeAvg20 >= JUNK_MIN_VALUE)) return true;
    if (row.marketCapEok != null && row.marketCapEok < JUNK_MIN_CAP_EOK) return true;   // 시총을 모르면 거래대금으로만 판단
    return isSpac(row.name) || /\d?우[A-Z]?(?:\(전환\))?$/.test(row.name) && !/0$/.test(row.code);
  }
  // 스팩은 '잡주 제거'를 켜지 않아도 늘 뺀다(2026-12-31 사용자 지시). 이름으로 직접 조회하는 것은 막지 않는다.
  function isSpac(name) { return /스팩|SPAC|기업인수목적/i.test(name || ''); }
  function keepRows(rows) { return rows.filter(function (row) { return !isSpac(row.name) && !(hideJunk && isJunk(row)); }); }
  var FLOW_SORT_META = [
    { key: 'signal', label: '신호 최신순' },
    { key: 'tradingValue', label: '거래대금순' },
    { key: 'volume', label: '거래량순' },
    { key: 'industry', label: '업종별' }
  ];
  // 목록 필터. 새 필터는 여기에 한 줄 추가하면 선택칸·종목 수·0건 안내에 함께 걸린다(2026-12-29).
  // row 값은 서버 스캔(chart_flow_scan.py)이 넣는다. 값이 없는 종목(자료 부족)은 '전체'에만 남는다.
  var FLOW_FILTERS = [
    { key: 'ma', label: '이동평균선', field: 'maAlign', note: '이동평균선은 종가 평균 기준(60일까지 정배열 5일 > 20일 > 60일, 112일까지는 60일 > 112일, 224일까지는 112일 > 224일도 성립, 역배열은 반대). 짧은 단계에는 더 길게 이어진 종목도 들어갑니다',
      // values: 이 선택에 함께 들어가는 서버 값. 짧은 단계는 더 긴 단계를 포함한다.
      options: [{ key: 'all', label: '전체' },
        { key: 'up60', label: '정배열 60일까지', values: ['up60', 'up112', 'up224'] },
        { key: 'up112', label: '정배열 112일까지', values: ['up112', 'up224'] }, { key: 'up224', label: '정배열 224일까지' },
        { key: 'down60', label: '역배열 60일까지', values: ['down60', 'down112', 'down224'] },
        { key: 'down112', label: '역배열 112일까지', values: ['down112', 'down224'] }, { key: 'down224', label: '역배열 224일까지' }] },
    // 2026-12-30 사용자 요청: 224일선 터치, 일목 구름 위치
    { key: 'touch', label: '224일선 터치', field: 'ma224Touch', note: '224일선 터치는 전날 종가가 224일선 아래였다가 마지막 거래일 고가가 224일선에 닿은 종목입니다',
      options: [{ key: 'all', label: '전체' }, { key: 'any', label: '고가가 닿음', values: ['below', 'above'] },
        { key: 'below', label: '닿고 종가는 아래' }, { key: 'above', label: '닿고 종가도 위' }] },
    { key: 'cloud', label: '일목 구름', field: 'cloudPos', note: '일목 구름은 마지막 거래일 종가가 구름의 위·안·아래 중 어디인지 봅니다(9·26·52일)',
      options: [{ key: 'all', label: '전체' }, { key: 'in', label: '구름 안' }, { key: 'above', label: '구름 위' }, { key: 'below', label: '구름 아래' }] },
    // 2026-12-31 사용자 확정: 필터는 매수 조건이 아니라 보고 싶은 시각이다. 기준: docs/CHART_FLOW_V2_2026-12-17.md
    { key: 'chase', label: '추격 거리', field: 'chasePos', note: '추격 거리는 종가가 20일선에서 하루 평균 변동폭(14일)의 몇 배 떨어졌는지 봅니다. 위아래 1배 안이 근처, 1~2배 위가 벌어짐, 2배 넘게 위가 많이 뜸입니다',
      options: [{ key: 'all', label: '전체' }, { key: 'near', label: '20일선 근처' }, { key: 'far', label: '벌어짐' }, { key: 'over', label: '많이 뜸' }, { key: 'below', label: '20일선 아래' }] },
    { key: 'year', label: '1년 위치', field: 'yearPos', note: '1년 위치는 최근 250거래일 고가에서 10% 안이면 고점 근처, 저가에서 20% 안이면 저점 근처입니다. 둘 다 해당하면 고점 근처로 봅니다',
      options: [{ key: 'all', label: '전체' }, { key: 'high', label: '고점 근처' }, { key: 'mid', label: '중간' }, { key: 'low', label: '저점 근처' }] },
    { key: 'hold', label: '지수 하락일', field: 'indexHold', note: '지수 하락일은 최근 20거래일 중 소속 시장 지수가 내린 날만 모아 비교합니다. 지수 하락폭의 0.6배까지 빠지면 덜 빠짐, 1.3배를 넘으면 더 빠짐입니다',
      options: [{ key: 'all', label: '전체' }, { key: 'held', label: '덜 빠짐' }, { key: 'same', label: '비슷' }, { key: 'weak', label: '더 빠짐' }] },
    { key: 'volume', label: '거래량', field: 'volumePace', note: '거래량은 20일 평균의 0.6배 미만이면 마름, 1.5배 이상이면 급증입니다',
      options: [{ key: 'all', label: '전체' }, { key: 'dry', label: '마름' }, { key: 'normal', label: '보통' }, { key: 'surge', label: '급증' }] },
    { key: 'close', label: '종가 위치', field: 'closePos', note: '종가 위치는 그날 고가와 저가 사이에서 위 30%면 위쪽, 아래 30%면 밀림입니다. 저녁 거래까지 들어간 일봉이라 15:30 종가와 다를 수 있습니다',
      options: [{ key: 'all', label: '전체' }, { key: 'upper', label: '위쪽' }, { key: 'mid', label: '중간' }, { key: 'lower', label: '밀림' }] },
    { key: 'flow', label: '수급 5일', field: 'flow5', note: '수급은 최근 5거래일 외국인·기관 순매수를 각각 더해 누가 샀는지 봅니다',
      options: [{ key: 'all', label: '전체' }, { key: 'both', label: '외국인·기관 모두' }, { key: 'foreign', label: '외국인만' }, { key: 'inst', label: '기관만' }, { key: 'none', label: '둘 다 안 삼' }] }
  ];
  var flowFilters = {};
  FLOW_FILTERS.forEach(function (filter) { flowFilters[filter.key] = 'all'; });
  var flowReverse = false;   // 반대로 보기: 고른 조건에서 벗어난 종목
  function volumePace(volume, average) {
    if (volume == null || !(average > 0)) return null;
    return volume / average < 0.6 ? 'dry' : volume / average >= 1.5 ? 'surge' : 'normal';
  }
  // 흐름을 가리지 않고 전체 종목에서 필터로 찾는 목록(카드 분류에는 넣지 않는다).
  var ALL_FLOW = { key: 'all', label: '전체 종목', tone: 'neutral', description: '차트 흐름을 가리지 않고 아래 조건으로만 찾습니다.' };
  function flowFilterReady(filter) {
    return Object.keys(flowRowCache).some(function (key) { return flowRowCache[key].some(function (row) { return row[filter.field] != null; }); });
  }
  function matchesFlowFilters(row) {
    return FLOW_FILTERS.every(function (filter) {
      var value = flowFilters[filter.key];
      if (value === 'all') return true;
      var option = filter.options.find(function (item) { return item.key === value; });
      return (option && option.values || [value]).indexOf(row[filter.field]) >= 0;
    });
  }
  function activeFlowFilters() { return FLOW_FILTERS.filter(function (filter) { return flowFilters[filter.key] !== 'all'; }); }
  // 조건에서 벗어난 종목. 고른 조건의 값이 없는 종목(자료 부족)은 벗어났다고 하지 않고 어느 쪽에도 넣지 않는다.
  function missesFlowFilters(row) {
    var active = activeFlowFilters();
    return active.length > 0 && active.every(function (filter) { return row[filter.field] != null; }) && !matchesFlowFilters(row);
  }
  function flowSelectHtml(label, attrs, options, selected) {
    return '<label>' + label + '<select class="ff-explore-sort"' + attrs + '>' + options.map(function (item) {
      return '<option value="' + item.key + '"' + (selected === item.key ? ' selected' : '') + '>' + item.label + '</option>';
    }).join('') + '</select></label>';
  }
  var SIGNAL_PAGE_SIZE = 24;
  var signalData = null;
  var activeFlowKey = null;
  var flatFilter = 'all';   // 보합 목록: all | down(큰 흐름이 하락인 '하락 뒤 횡보') | other
  var FLAT_FILTERS = [{ key: 'all', label: '전체' }, { key: 'down', label: '하락 뒤 횡보' }, { key: 'other', label: '그 외 보합' }];
  function isFlatFlow(key) { return FLOW_GROUPS.some(function (g) { return g.key === 'flat' && g.flows.indexOf(key) >= 0; }); }
  function matchesFlat(row, filter) { return filter === 'all' || (row.bigWave === '하락 추세') === (filter === 'down'); }
  var activeIndustry = null;
  var activeShape = null;
  var flowView = 'flow';
  var flowSortKey = 'signal';
  var flowVisibleCount = SIGNAL_PAGE_SIZE;
  var flowNotesOpen = false;
  var signalRequestSeq = 0;
  var searchRequestSeq = 0; // 2026-08-21 코드 감사: search()에 늦게 도착한 이전 요청 응답이
                            // 최신 검색 결과를 덮어쓰지 않도록 loadSignalSummary와 동일한
                            // 요청 순서 가드용(레이스 방지).

  function init() {
    var container = document.querySelector(CONTAINER_SELECTOR);
    if (!container) return;
    try { hideJunk = localStorage.getItem('ff-hide-junk') === '1'; } catch (error) { /* 기본은 전체 표시 */ }
    container.innerHTML = buildShell();
    chartReady().catch(function () { /* 차트 탭을 열 때 다시 시도하고 오류를 보여 준다 */ });   // 라이브러리·모듈을 검색·수급 조회와 겹쳐 미리 받는다
    wireEvents(container);
    ensureKrxMap().catch(function () { /* 입력 시 다시 시도한다. */ });
    // WICS는 이 화면에서만 필요한 업종 보강 데이터다. 공통 스킨에서 모든 페이지에
    // 내려받지 않고, 종목분석 진입 시에만 병렬 로드한다.
    ensureWicsMap().catch(function () { /* 업종 태그는 기존 폴백으로 표시한다. */ });
    loadSignalData(container);
    autoSearchFromUrl(container);
    wireHistory(container);

    global.addEventListener('resize', function () { syncSignalPanelHeight(container); });
  }

  // 다른 페이지(오늘의 투자시그널 등)에서 ?code=005930&name=삼성전자로 넘어오면
  // 사용자가 직접 입력하지 않아도 바로 검색 결과를 보여준다(js/invest-signal.js 연동).
  function autoSearchFromUrl(container) {
    var params = new URLSearchParams(location.search);
    var code = (params.get('code') || '').trim();
    if (!code) return;
    var name = (params.get('name') || '').trim();
    var input = container.querySelector('#ffInput');
    if (input) input.value = name || code;
    search(container, code, true);
  }

  // ---- 뒤로 가기(2026-12-30 사용자 지적: 종목을 열면 '차트로' 말고는 돌아갈 길이 없었다) ----
  // 종목을 열 때마다 주소(?code=&name=)와 방문 기록을 남긴다. ffList는 목록까지 되돌아갈 기록 수(목록을 거치지 않았으면 0).
  // 목록은 숨겨 두기만 하므로 돌아오면 고른 흐름·필터·정렬·더 보기가 그대로다.
  var shownCode = '';
  var LIST_BUTTON = '<button type="button" class="ff-back-chart" data-ff-list>종목분석</button>';
  function urlStock() { return (new URLSearchParams(location.search).get('code') || '').trim(); }
  function stockUrl(code, name) {
    var url = new URL(location.href);
    ['code', 'name'].forEach(function (key) { url.searchParams.delete(key); });
    if (code) { url.searchParams.set('code', code); url.searchParams.set('name', name || code); }
    return url.pathname + url.search;
  }
  function listSteps() { return Number(global.history.state && global.history.state.ffList) || 0; }
  function recordStock(resolved) {
    if (urlStock() === resolved.code) return;
    var steps = !urlStock() ? 1 : listSteps() ? listSteps() + 1 : 0;
    try {
      global.history.replaceState(Object.assign({}, global.history.state, { ffScroll: global.scrollY || 0 }), '');
      global.history.pushState({ ffList: steps }, '', stockUrl(resolved.code, resolved.name));
    } catch (e) { /* 기록을 못 남겨도 조회는 계속 */ }
  }
  function showList(container, scroll) {
    searchRequestSeq++; // 받는 중이던 종목 응답이 목록 위에 그려지지 않게 한다
    shownCode = '';
    destroyLwChart();
    stopQuotePolling();
    container.querySelector('#ffResult').innerHTML = '';
    container.querySelector('#ffInput').value = '';
    container.querySelector('#ffSigWrap').hidden = false;
    global.requestAnimationFrame(function () { global.scrollTo({ top: scroll || 0, behavior: 'instant' }); });
  }
  // '종목분석' 버튼은 항상 종목 목록을 연다(2026-12-30 사용자 지시로 '← 뒤로'에서 변경). 직전 종목·화면은 브라우저 뒤로 가기.
  // 목록에서 들어왔으면 그 기록으로 돌아가 스크롤까지 되살리고, 아니면 목록을 새로 연다.
  function goList(container) {
    var steps = listSteps();
    if (steps > 0) { global.history.go(-steps); return; }
    try { global.history.pushState(null, '', stockUrl()); } catch (e) { /* 목록은 그대로 연다 */ }
    showList(container, 0);
  }
  function wireHistory(container) {
    global.addEventListener('popstate', function (event) {
      var code = urlStock();
      if (code && code === shownCode) return;
      if (!code) { showList(container, event.state && event.state.ffScroll); return; }
      container.querySelector('#ffInput').value = (new URLSearchParams(location.search).get('name') || '').trim() || code;
      search(container, code, true);
    });
  }

  function buildShell() {
    return ''
      + '<div class="ff-search ff-search-compact">'
      + '<div class="ff-input-wrap">'
      + '<input type="text" id="ffInput" class="ff-input" placeholder="종목명 또는 코드 입력" autocomplete="off" />'
      + '<div id="ffSuggest" class="ff-suggest"></div>'
      + '</div>'
      + '<button type="button" id="ffSearchBtn" class="ff-search-btn">조회</button>'
      + '</div>'
      + '<div id="ffSigWrap">'
      + '<div class="ff-explore-intro"><strong>차트 흐름으로 종목 찾기</strong><span>장기 흐름은 배경, 중기 흐름은 방향, 단기 흐름은 지금 위치를 보여 줍니다.</span></div>'
      + '<div class="ff-explore-tabs" role="tablist">'
      + '<button type="button" class="ff-explore-tab active" data-explore-view="flow" role="tab">차트 흐름별 탐색</button>'
      + '<button type="button" class="ff-explore-tab" data-explore-view="industry" role="tab">업종별 보기</button>'
      + '<button type="button" class="ff-explore-tab" data-explore-view="shape" role="tab">같은 모양 업종</button>'
      + '</div>'
      + '<div id="ffSigCount" class="ff-explore-meta"><div class="ff-hint"><svg class="ff-spinner" viewBox="0 0 120 40" xmlns="http://www.w3.org/2000/svg" aria-hidden="true"><polyline pathLength="100" points="0,20 24,20 30,6 36,34 42,20 50,20 55,2 60,38 65,20 120,20"/></svg>차트 흐름 집계를 불러오는 중...</div></div>'
      + '<div id="ffSigList" class="ff-explore-content"></div>'
      + '<div class="ff-divider"></div>'
      + '</div>'
      + '<div id="ffResult" class="ff-result"></div>';
  }

  function loadSignalData(container) {
    var signalUrl = GAS_TICKER_URL + '?investSignal=1';

    // 2026-09-03: /flow-chart와 같은 이유로 VM을 먼저 본다. API Probe 실측에서 GAS
    // 경유가 8.59초였고(같은 응답의 전송 바이트는 gzip 후 230KB라 회선이 아니라 GAS
    // 구간이 병목이다), VM은 하루 1회 배치가 만들어둔 캐시 파일을 그대로 서빙한다.
    // 응답 형태가 같아서(getInvestSignalResult와 동일한 재포장) 렌더 경로는 그대로고,
    // GAS는 VM이 죽었을 때만 쓰는 폴백으로 남긴다.
    function requestFromVm() {
      return ForeignFlow.fetchJson(KIWOOM_VM_URL + '/invest-signal', SIGNAL_VM_TIMEOUT_MS)
        .then(function (envelope) {
          var d = envelope && envelope.data ? envelope.data : envelope;
          if (!d || d.error || !d.swingScan) throw new Error('VM 차트 흐름 없음');
          return d;
        });
    }

    function requestFromGas(attempt) {
      return ForeignFlow.fetchJson(signalUrl, SIGNAL_FETCH_TIMEOUT_MS).catch(function (err) {
        if (attempt > 0) throw err;
        return new Promise(function (resolve) {
          setTimeout(resolve, SIGNAL_FETCH_RETRY_DELAY_MS);
        }).then(function () {
          return ForeignFlow.fetchJson(signalUrl, SIGNAL_FETCH_TIMEOUT_MS);
        });
      });
    }

    function requestSignal(attempt) {
      return requestFromVm().catch(function () { return requestFromGas(attempt); });
    }

    requestSignal(0)
      .then(function (data) {
        signalData = data;
        flowRowCache = {};
        renderExplore(container);
        syncSignalPanelHeight(container);
      })
      .catch(function () {
        var box = container.querySelector('#ffSigCount');
        if (box) box.innerHTML = '<div class="ff-error">차트 흐름 데이터를 불러오지 못했어요.</div>';
      });
  }

  function swingScanData() { return (signalData && signalData.swingScan) || {}; }

  function flowMeta(key) {
    return key === 'all' ? ALL_FLOW : FLOW_META.filter(function (item) { return item.key === key; })[0] || FLOW_META[0];
  }

  function flowKeyFromRecord(record) {
    var swing = record && record.swing || record || {};
    var flow = record && record.chartFlow || swing.chartFlow;
    return flow && /^chart-flow-v[12]$/.test(flow.version) ? flow.key : null;
  }

  function normalizeFlowRow(row, fallback) {
    var swing = row.swing || {};
    var chart = swing.chartRegime || {};
    var waves = swing.waves || {};
    var signal = row.signal || (waves.small && waves.small.event) || swing.recentEvent || chart.recentEvent || {};
    var shortSignal = row.shortSignal || swing.shortSignal || waves.shortSignal || {};
    if (shortSignal.key && shortSignal.key !== 'none') signal = shortSignal;
    var risk = row.risk || swing.risk || {};
    var code = row.code || fallback && fallback.code;
    var info = (global.KRICS_MAP && global.KRICS_MAP[code]) || {};
    return {
      code: code,
      name: row.name || fallback && fallback.name || info.name || code,
      price: finiteNumber(row.price),
      changeRate: finiteNumber(row.changeRate),
      tradingValue: finiteNumber(row.tradingValue),
      volume: finiteNumber(row.volume),
      volumeAvg20: finiteNumber(row.volumeAvg20),
      marketCapEok: finiteNumber(row.marketCapEok),
      maAlign: row.maAlign || null,
      ma224Touch: row.ma224Touch || null,
      cloudPos: row.cloudPos || null,
      chasePos: row.chasePos || null,
      yearPos: row.yearPos || null,
      indexHold: row.indexHold || null,
      closePos: row.closePos || null,
      flow5: row.flow5 || null,
      volumePace: volumePace(finiteNumber(row.volume), finiteNumber(row.volumeAvg20)),
      lineBreak: row.chartFlow && row.chartFlow.lineBreak || null,
      turn: row.chartFlow && row.chartFlow.turn || null,
      moving: row.chartFlow && row.chartFlow.moving || null,
      swings: row.chartFlow && row.chartFlow.swings ? parseSwings(row.chartFlow.swings) : null,
      bigWave: row.bigWave || waves.big && waves.big.label || '데이터 부족',
      midWave: row.midWave || waves.mid && waves.mid.label || '데이터 부족',
      smallWave: row.smallWave || waves.small && waves.small.label || '데이터 부족',
      shortSignal: shortSignal,
      transitions: row.transitions || swing.transitions || {},
      signal: signal.label || '이벤트 없음',
      currentLocation: row.currentLocation || chart.currentRegime && chart.currentRegime.label || '판단 보류',
      riskState: risk.state || '확인 안 됨',
      riskFlags: risk.flags || [],
      industry: (info.tossIndustry && info.tossIndustry.industry) || info.industry || info.sector || '업종 미분류',
      asOf: row.asOf || row.date || ''
    };
  }

  // 2026-09-03: flowGroups는 3,000종목대다. normalizeFlowRow는 종목마다 WICS_MAP을 뒤져
  // 18개 키짜리 객체를 새로 만드는데, 이걸 렌더할 때마다(흐름 클릭·정렬 변경·더 보기)
  // 전량 다시 돌리고 있었다. 응답이 바뀔 때만 무효화하는 흐름별 캐시를 둔다.
  var flowRowCache = {};

  function flowAnalysisMeta() {
    var scan = swingScanData();
    if (scan.flowAnalysis && /^chart-flow-v[12]$/.test(scan.flowAnalysis.version)) return scan.flowAnalysis;
    // Older GAS envelopes omit top-level metadata but preserve each full row.
    var groups = scan.flowGroups || {}, first = null;
    Object.keys(groups).some(function (key) {
      first = (groups[key] || []).filter(function (r) { return r.chartFlow && /^chart-flow-v[12]$/.test(r.chartFlow.version); })[0];
      return !!first;
    });
    if (!first) return null;
    var basis = first.chartFlow.scanAsOf || first.asOf;
    var rows = Object.keys(groups).reduce(function (all, key) {
      return all.concat((groups[key] || []).filter(function (r) { return flowKeyFromRecord(r) === key; }));
    }, []);
    return {version:first.chartFlow.version, dataDate:basis,
      coverage:{universe:rows.length,assigned:rows.length,current:rows.filter(function (r) { return r.asOf === basis; }).length,
        stale:rows.filter(function (r) { return r.chartFlow.key === 'data_stale'; }).length}};
  }

  // 한 칸에 들어가는 서버 그룹을 모은다. 그룹이 하나도 없으면(이전 캐시) null.
  function rawFlowRows(key) {
    var groups = flowAnalysisMeta() ? swingScanData().flowGroups || {} : {};
    var sources = [key].concat(FLOW_ALSO[key] || []).filter(function (source) { return Array.isArray(groups[source]); });
    return sources.length ? sources.reduce(function (all, source) {
      return all.concat(groups[source].filter(function (row) { return row && flowKeyFromRecord(row) === source; }));
    }, []) : null;
  }

  function flowRows(key) {
    if (flowRowCache[key]) return keepRows(flowRowCache[key]);
    var scan = swingScanData();
    var raw = rawFlowRows(key);
    if (raw) {
      flowRowCache[key] = raw.map(function (row) { return normalizeFlowRow(row); }).filter(function (row) { return row.code; });
      return keepRows(flowRowCache[key]);
    }
    // 이전 캐시를 읽는 동안에는 새 그룹이 없을 수 있다. 그때도 임의의 상태/건수를
    // 만들지 않고, 이미 저장된 swingCandidates만 해당 흐름에 한해 보여준다.
    return keepRows((scan.candidates || []).filter(function (row) { return flowKeyFromRecord(row) === key; })
      .map(function (row) { return normalizeFlowRow(row); }).filter(function (row) { return row.code; }));
  }

  function allFlowRows() {
    var out = [];
    FLOW_META.forEach(function (meta) { flowRows(meta.key).forEach(function (row) { row.flowKey = meta.key; out.push(row); }); });
    return out;
  }

  function flowCounts() {
    // 카드에 찍는 건 건수뿐이다. 원본 배열 길이로 충분한데 6개 흐름을 전부 정규화해
    // 3,000종목대 객체를 만들고 length만 읽고 있었다. 원본이 없을 때(이전 캐시를 읽는
    // 중)만 기존 candidates 폴백 경로를 타도록 flowRows로 넘긴다.
    var counts = {};
    FLOW_META.forEach(function (meta) {
      var raw = rawFlowRows(meta.key);
      // 코드 없는 행은 목록에서도 빠지므로 건수도 같은 기준으로 센다. 객체를 만들지
      // 않고 한 번만 훑는다.
      counts[meta.key] = raw && !hideJunk
        ? raw.filter(function (row) { return row.code && !isSpac(row.name || (global.KRICS_MAP && global.KRICS_MAP[row.code] || {}).name); }).length
        : flowRows(meta.key).length;
    });
    return counts;
  }

  function parseSwings(text) { return String(text).split(' ').map(function (p) { return p.split(',').map(Number); }); }

  // 고점은 고점끼리, 저점은 저점끼리 잇는다. points: [x, y(아래로 증가), 1 고점|0 저점|2 현재가]
  function highLowSvg(points, cls, label) {
    function d(list) { return list.map(function (p, i) { return (i ? 'L' : 'M') + p[0] + ' ' + p[1]; }).join(' '); }
    function side(kind, name) {
      var list = points.filter(function (p) { return p[2] === kind; });
      return (list.length > 1 ? '<path class="' + name + '" d="' + d(list) + '"/>' : '')
        + list.map(function (p) { return '<circle class="' + name + '" cx="' + p[0] + '" cy="' + p[1] + '" r="1.7"/>'; }).join('');
    }
    return '<svg class="' + cls + '" viewBox="0 0 86 44" role="img" aria-label="' + escapeAttr(label) + '"><path class="is-price" d="' + d(points) + '"/>' + side(1, 'is-high') + side(0, 'is-low') + '</svg>';
  }

  // 2026-12-27 사용자 지시: 카드 그림은 개념 예시가 아니라 그 흐름에 실제로 분류된 종목이다.
  // 거래대금 상위 100종목의 최근 80일 고점·저점 선을 서로 비교해 차이의 합이 가장 작은(가장 전형적인) 한 종목을 고른다.
  function typicalRow(rows) {
    rows = rows.filter(function (row) { return row.swings && row.swings.length > 2; })
      .sort(function (x, y) { return (y.tradingValue || 0) - (x.tradingValue || 0); }).slice(0, 100);
    var curves = rows.map(swingCurve);
    var sums = curves.map(function () { return 0; });
    for (var a = 0; a < curves.length; a++) for (var b = a + 1; b < curves.length; b++) {
      var gap = 0;
      for (var k = 0; k <= 26; k++) gap += Math.abs(curves[a][k] - curves[b][k]);
      sums[a] += gap; sums[b] += gap;
    }
    return rows[sums.indexOf(Math.min.apply(null, sums))] || null;
  }

  // 최근 80일 그래프를 같은 간격 27점(0 저점~100 고점)으로 편다.
  function swingCurve(row) {
    var p = row.swings, from = p[0][0], span = Math.max(1, p[p.length - 1][0] - from), j = 0, out = [];
    for (var i = 0; i <= 26; i++) {
      var x = from + span * i / 26;
      while (j < p.length - 2 && p[j + 1][0] < x) j++;
      out.push(p[j][1] + (p[j + 1][1] - p[j][1]) * (x - p[j][0]) / Math.max(1, p[j + 1][0] - p[j][0]));
    }
    return out;
  }

  // 2026-12-30 사용자 요청: 같은 업종에서 최근 80일 그래프가 닮은 종목을 묶는다(흐름 이름이 달라도 모양으로 본다).
  // 앞뒤 한 점(약 3일)씩 평균해 잔물결은 지우고, 가격 높이가 아니라 같은 때 같은 방향으로 움직였는지를 본다.
  // 대한전선·대원전선은 꺾인 날이 모두 같은데 반등 높이(31% 대 64%)만 달라 빠졌었다(2026-12-30 사용자 지적).
  // 80일 움직임의 상관 0.9 이상이고, 최근 20일은 높이를 맞춘 뒤 평균 차이가 10 이하여야 한다(마지막에 혼자 급등한 종목 제외).
  // 닮은 종목이 대표까지 3개 이상·업종의 30% 이상이고, 시장 전체에 흔한 모양이라 우연히 모일 확률이 2% 미만일 때만 보여 준다. 매매 신호가 아니다.
  var SHAPE_MATCH = .9, SHAPE_RECENT = 10, SHAPE_CHANCE = .02;
  function shapeCurve(row) {
    var c = swingCurve(row).map(function (v, i, all) { var near = all.slice(Math.max(0, i - 1), i + 2); return near.reduce(function (a, b) { return a + b; }, 0) / near.length; });
    var low = Math.min.apply(null, c), span = Math.max.apply(null, c) - low || 1;
    return c.map(function (v) { return (v - low) / span * 100; });
  }
  function shapeGroups(allRows) {
    var rows = allRows.filter(function (row) {
      return row.swings && row.swings.length > 2 && /0$/.test(row.code) && !/스팩/.test(row.name) && row.flowKey !== 'inactive' && row.flowKey !== 'data_stale';
    });
    var curves = rows.map(shapeCurve), by = {};
    rows.forEach(function (row, i) { (by[row.industry] = by[row.industry] || []).push(i); });
    function centered(list) { var mean = list.reduce(function (a, b) { return a + b; }, 0) / list.length; return list.map(function (v) { return v - mean; }); }
    var moves = curves.map(function (c) {
      var m = centered(c), size = Math.sqrt(m.reduce(function (a, v) { return a + v * v; }, 0)) || 1;
      return m.map(function (v) { return v / size; });
    });
    var recents = curves.map(function (c) { return centered(c.slice(20)); });
    function close(a, b) {
      var match = 0, gap = 0, k;
      for (k = 0; k <= 26; k++) match += moves[a][k] * moves[b][k];
      if (match < SHAPE_MATCH) return false;
      for (k = 0; k < 7; k++) gap += Math.abs(recents[a][k] - recents[b][k]);
      return gap <= SHAPE_RECENT * 7;
    }
    function chance(n, k, p) {
      var sum = 0, c = Math.pow(1 - p, n);
      for (var i = 0; i <= n; i++) { if (i >= k) sum += c; c = c * (n - i) / (i + 1) * p / (1 - p); }
      return sum;
    }
    return Object.keys(by).map(function (name) {
      var list = by[name], best = null;
      if (list.length < 3 || /지주|기타|미분류/.test(name)) return null;
      // 대표는 닮은 종목 수가 아니라 '우연으로 보기 가장 어려운' 종목이다(흔한 모양일수록 불리).
      list.forEach(function (i) {
        var near = list.filter(function (j) { return i === j || close(i, j); });
        if (near.length < 3 || near.length / list.length < .3) return;
        var market = 0;
        for (var m = 0; m < rows.length; m++) if (m !== i && close(i, m)) market++;
        var odds = chance(list.length - 1, near.length - 1, Math.min(.99, Math.max(.002, market / rows.length)));
        if (!best || odds < best.odds) best = { i: i, near: near, odds: odds };
      });
      if (!best || best.odds >= SHAPE_CHANCE) return null;
      return { name: name, total: list.length, odds: best.odds, curve: curves[best.i], curves: best.near.map(function (i) { return curves[i]; }),
        rows: best.near.map(function (i) { return rows[i]; }).sort(function (a, b) { return (b.tradingValue || 0) - (a.tradingValue || 0); }) };
    }).filter(Boolean).sort(function (a, b) { return a.odds - b.odds; });
  }

  // 원본이 바뀌면 flowRowCache가 새 객체가 되므로 그때만 다시 센다.
  var shapeCache = {};
  function shapeList() {
    if (shapeCache.from !== flowRowCache || shapeCache.junk !== hideJunk) {
      var groups = shapeGroups(allFlowRows()), count = {};
      groups.forEach(function (g) { g.rows.forEach(function (row) { count[row.code] = g.rows.length; }); });
      shapeCache = { from: flowRowCache, junk: hideJunk, groups: groups, count: count };
    }
    return shapeCache;
  }

  function shapeSvg(group) {
    function d(c) { return c.map(function (v, i) { return (i ? 'L' : 'M') + (4 + i * 12).toFixed(0) + ' ' + (106 - v).toFixed(1); }).join(' '); }
    return '<svg class="ff-shape-svg" viewBox="0 0 320 112" preserveAspectRatio="none" role="img" aria-label="' + escapeAttr(group.name + ' ' + group.rows.length + '종목의 최근 80일 그래프를 겹친 그림') + '">'
      + group.curves.map(function (c) { return '<path d="' + d(c) + '"/>'; }).join('') + '<path class="is-main" d="' + d(group.curve) + '"/></svg>';
  }

  function renderShapeView() {
    var groups = shapeList().groups;
    var cards = groups.map(function (g) {
      var flows = {};
      g.rows.forEach(function (row) { flows[row.flowKey] = (flows[row.flowKey] || 0) + 1; });
      var top = Object.keys(flows).sort(function (a, b) { return flows[b] - flows[a]; }).slice(0, 2).map(function (key) { return flowMeta(key).label + ' ' + flows[key]; }).join(' · ');
      return '<button type="button" class="ff-industry-card ff-shape-card' + (activeShape === g.name ? ' active' : '') + '" data-shape="' + escapeAttr(g.name) + '"><strong>' + escapeHtml(g.name) + '</strong><b>' + g.total + '종목 중 ' + g.rows.length + '종목</b>'
        + shapeSvg(g) + '<em>' + escapeHtml(g.rows.slice(0, 4).map(function (row) { return row.name; }).join(' · ') + (g.rows.length > 4 ? ' 외\u00a0' + (g.rows.length - 4) : '')) + '</em><small>' + escapeHtml(top) + '</small></button>';
    }).join('');
    var active = groups.filter(function (g) { return g.name === activeShape; })[0];
    var detail = active ? renderIndustryRows(active.rows, active.name + ' 닮은 종목') : groups.length ? '<div class="ff-flow-empty">묶음을 선택하면 종목별 그래프와 현재 위치를 볼 수 있습니다.</div>' : '';
    return '<section class="ff-industry-view"><div class="ff-section-head"><div><h2>같은 모양 업종 · ' + groups.length + '곳</h2><p>같은 업종에서 최근 80일 그래프가 같은 때 오르고 내린 종목이 3개 이상 모인 곳입니다. 반등 높이는 다를 수 있습니다. 여러 종목의 그래프를 겹쳐 그렸고, 진한 선이 대표 종목입니다. 매수 신호가 아닙니다.</p></div>' + junkToggle() + '</div>'
      + (groups.length ? '<div class="ff-industry-grid ff-shape-grid">' + cards + '</div>' : '<div class="ff-flow-empty">지금은 같은 모양으로 모인 업종이 없습니다.</div>') + '</section>' + detail;
  }

  function flowCardPicture(key) {
    var rows = flowRows(key), store = flowRowCache[key], slot = hideJunk ? 'typicalKept' : 'typicalAll';
    var row = store && slot in store ? store[slot] : typicalRow(rows);
    if (store) store[slot] = row;
    return row ? '<span class="ff-flow-real">' + rowSwingSvg(row, 'ff-flow-line ff-hl') + '<em>' + escapeHtml(row.name) + '</em></span>' : '';
  }

  function rowSwingSvg(row, cls) {
    var from = row.swings[0][0], span = Math.max(1, row.swings[row.swings.length - 1][0] - from);
    var pts = row.swings.map(function (p) { return [+(4 + (p[0] - from) / span * 78).toFixed(1), +(40 - p[1] * .36).toFixed(1), p[2]]; });
    return highLowSvg(pts, cls, row.name + ' 최근 80일 고점·저점 연결');
  }

  function rowSwingHtml(row) {
    return '<span class="ff-flow-swing">' + (row.swings ? rowSwingSvg(row, 'ff-hl') : '-') + '</span>';
  }

  function junkToggle(extra) {
    var hidden = 0;
    if (hideJunk) {
      Object.keys(flowRowCache).forEach(function (key) { hidden += flowRowCache[key].filter(isJunk).length; });
    }
    return '<div class="ff-junk"><div class="ff-junk-buttons">' + (extra || '') + '<button type="button" data-junk-toggle aria-pressed="' + hideJunk + '" title="' + escapeAttr(JUNK_RULE) + '">잡주 제거</button></div>'
      + (hideJunk ? '<small>' + hidden.toLocaleString('ko-KR') + '종목 숨김 · ' + escapeHtml(JUNK_RULE) + '</small>' : '') + '</div>';
  }

  function renderExplore(container) {
    var metaBox = container.querySelector('#ffSigCount');
    if (metaBox) {
      var scan = swingScanData();
      var scanned = scan.scanned || signalData.scanned || 0;
      var flowMeta_ = flowAnalysisMeta();
      if (flowMeta_ && flowMeta_.coverage) scanned = flowMeta_.coverage.assigned || flowMeta_.coverage.current;
      var when = flowMeta_ && flowMeta_.scannedAt || signalData.scannedAt || signalData.generatedAt;
      metaBox.innerHTML = '<div class="ff-explore-meta-copy"><strong>차트 흐름·추세 국면으로 후보를 좁혀보세요.</strong><span>'
        + (when ? escapeHtml((window.NineTime && window.NineTime.updated(when)) || ('스캔 기준 ' + when)) + ' · ' : '') + '분석 대상 ' + Number(scanned).toLocaleString('ko-KR') + '종목</span></div>'
        + '<small>그림은 모두 실제 종목의 최근 80일입니다. 카드에는 그 흐름에서 가장 전형적인 종목을 보여줍니다. <i class="ff-hl-key is-high"></i>고점끼리 <i class="ff-hl-key is-low"></i>저점끼리 이은 선</small>';
    }
    var content = container.querySelector('#ffSigList');
    if (!content) return;
    content.innerHTML = flowView === 'shape' ? renderShapeView() : flowView === 'industry' ? renderIndustryView() : renderFlowView();
  }

  function renderFlowView() {
    var counts = flowCounts();
    var meta = flowAnalysisMeta();
    var coverage_ = meta && meta.coverage;
    var basisNote = meta
      ? 'KRX 수정주가 일봉 · ' + meta.dataDate + ' 기준 · '
        + (coverage_ && coverage_.assigned != null ? '저장 ' + coverage_.universe + (hideJunk ? '종목 중 잡주·스팩 제외 · 최신 ' : '종목 중 스팩 제외 · 최신 ') + coverage_.current + ' · 지연 ' + coverage_.stale + '. ' : '')
        + '새 흐름이 이틀 이어지면 칸을 옮기고, 크게 움직인 날과 전환은 바로 옮깁니다. 상세 차트는 통합시장·조회 시점에 따라 다를 수 있습니다.'
      : '차트 모양 분류 업데이트 대기 중입니다.';
    function card(key) {
      var meta = flowMeta(key);
      var count = counts[meta.key];
      return '<button type="button" class="ff-flow-card tone-' + meta.tone + (activeFlowKey === meta.key ? ' active' : '') + '" data-flow="' + meta.key + '">'
        + '<span class="ff-flow-card-copy"><strong>' + escapeHtml(meta.label) + '</strong><b>' + count.toLocaleString('ko-KR') + '종목</b><small>' + escapeHtml(meta.description) + '</small></span>'
        + flowCardPicture(meta.key) + '</button>';
    }
    var groups = FLOW_GROUPS.map(function (group) {
      var total = group.flows.reduce(function (sum, key) { return sum + (counts[key] || 0); }, 0);
      var title = '<strong>' + group.label + '</strong><b>' + total.toLocaleString('ko-KR') + '종목</b>';
      if (group.key === 'flat') {
        var rows = group.flows.reduce(function (all, key) { return all.concat(flowRows(key)); }, []);
        var down = rows.filter(function (row) { return matchesFlat(row, 'down'); }).length;
        title += '<span>하락 뒤 횡보 ' + down.toLocaleString('ko-KR') + ' · 그 외 ' + (rows.length - down).toLocaleString('ko-KR') + '</span>';
      }
      var body = '<div class="ff-flow-grid">' + group.flows.map(card).join('') + '</div>';
      if (group.key !== 'etc') return '<div class="ff-flow-group is-' + group.key + '"><h3 class="ff-flow-group-head">' + title + '</h3>' + body + '</div>';
      // 기타는 접어 둔다. 그 안의 카드를 고른 상태면 다시 그려도 열려 있어야 한다.
      return '<details class="ff-flow-group is-etc"' + (group.flows.indexOf(activeFlowKey) >= 0 ? ' open' : '') + '><summary class="ff-flow-group-head">' + title + '</summary>' + body + '</details>';
    }).join('');
    var detail = activeFlowKey ? renderFlowList(activeFlowKey, null) : '<div class="ff-flow-empty">흐름을 선택하면 해당 상태의 종목과 장기·중기·단기 국면을 확인할 수 있습니다.</div>';
    return '<section class="ff-flow-overview"><div class="ff-section-head"><div><h2>차트 흐름별 탐색</h2><p>' + escapeHtml(basisNote) + '</p></div>' + junkToggle('<button type="button" data-flow-all aria-pressed="' + (activeFlowKey === 'all') + '">전체 종목에서 조건 찾기</button>') + '</div><div class="ff-flow-groups">' + groups + '</div></section>' + detail;
  }

  function renderIndustryView() {
    var rows = allFlowRows();
    var byIndustry = {};
    rows.forEach(function (row) {
      var key = row.industry || '업종 미분류';
      if (!byIndustry[key]) byIndustry[key] = { total: 0, counts: {} };
      byIndustry[key].total++;
      byIndustry[key].counts[row.flowKey] = (byIndustry[key].counts[row.flowKey] || 0) + 1;
    });
    var industries = Object.keys(byIndustry).sort(function (a, b) { return byIndustry[b].total - byIndustry[a].total || a.localeCompare(b, 'ko'); });
    if (!industries.length) return '<div class="ff-flow-empty">업종별 차트 흐름 데이터가 없습니다.</div>';
    var cards = industries.map(function (industry) {
      var item = byIndustry[industry];
      var summary = FLOW_META.filter(function (meta) { return item.counts[meta.key]; }).map(function (meta) { return meta.label + ' ' + item.counts[meta.key]; }).join(' · ');
      return '<button type="button" class="ff-industry-card' + (activeIndustry === industry ? ' active' : '') + '" data-industry="' + escapeAttr(industry) + '"><strong>' + escapeHtml(industry) + '</strong><b>' + item.total + '종목</b><small>' + escapeHtml(summary || '흐름 데이터 없음') + '</small></button>';
    }).join('');
    var detail = activeIndustry ? renderIndustryRows(rows.filter(function (row) { return row.industry === activeIndustry; })) : '<div class="ff-flow-empty">업종을 선택하면 같은 분석 결과를 업종별로 교차 확인할 수 있습니다.</div>';
    return '<section class="ff-industry-view"><div class="ff-section-head"><div><h2>업종별 보기</h2><p>같은 차트 흐름 분석을 업종 관점으로 확인합니다.</p></div>' + junkToggle() + '</div><div class="ff-industry-grid">' + cards + '</div></section>' + detail;
  }

  // 전환 칸(10일 안)은 막 돌파·이탈한 종목부터 보여 준다.
  function turnOrder(row) { return row.turn && row.turn.days <= 10 ? row.turn.days : 99; }
  function turnText(turn) {
    return turn ? (turn.side === 'up' ? '돌파 ' : '이탈 ') + turn.days + '일째 · 기준선 ' + fmtSignedPct(turn.gapPct) : '';
  }
  function turnHtml(turn) {
    return turn ? '<small class="ff-flow-edge ' + turn.side + (turn.days <= 10 ? ' on' : '') + '">' + escapeHtml(turnText(turn)) + '</small>' : '';
  }

  // 오늘 판정은 다른 칸이지만 하루뿐이라 아직 옮기지 않은 종목(auto-wave settledFlowOf).
  function movingHtml(moving) {
    return moving ? '<small class="ff-flow-edge">' + escapeHtml(moving.label + ' 쪽으로 이동 중 · ' + moving.days + '일째') + '</small>' : '';
  }

  function sortFlowRows(rows) {
    return rows.slice().sort(function (a, b) {
      if (flowSortKey === 'tradingValue') return (b.tradingValue || 0) - (a.tradingValue || 0) || (b.volume || 0) - (a.volume || 0);
      if (flowSortKey === 'volume') return (b.volume || 0) - (a.volume || 0) || (b.tradingValue || 0) - (a.tradingValue || 0);
      if (flowSortKey === 'industry') return (a.industry || '').localeCompare(b.industry || '', 'ko') || (a.name || '').localeCompare(b.name || '', 'ko');
      return String(b.asOf || '').localeCompare(String(a.asOf || '')) || turnOrder(a) - turnOrder(b) || (a.name || '').localeCompare(b.name || '', 'ko');
    });
  }

  function renderFlowList(key, filteredRows) {
    var meta = flowMeta(key);
    var base = filteredRows || (key === 'all' ? allFlowRows() : flowRows(key));
    var ready = FLOW_FILTERS.map(flowFilterReady);
    var picked = activeFlowFilters().length > 0, reverse = picked && flowReverse;
    var missed = picked ? base.filter(missesFlowFilters) : [];
    var all = reverse ? missed : base.filter(matchesFlowFilters);
    var split = !filteredRows && isFlatFlow(key);
    var rows = sortFlowRows(split ? all.filter(function (row) { return matchesFlat(row, flatFilter); }) : all);
    var chips = split ? '<div class="ff-flat-split">' + FLAT_FILTERS.map(function (f) {
      var n = all.filter(function (row) { return matchesFlat(row, f.key); }).length;
      return '<button type="button" data-flat-filter="' + f.key + '"' + (flatFilter === f.key ? ' class="active"' : '') + '>' + f.label + ' ' + n.toLocaleString('ko-KR') + '</button>';
    }).join('') + '</div>' : '';
    var shown = rows.slice(0, flowVisibleCount);
    var head = '<div class="ff-flow-list-head"><div><h3>' + escapeHtml(meta.label) + (reverse ? ' · 조건에서 벗어난 ' : ' · ') + rows.length.toLocaleString('ko-KR') + '종목</h3><p>' + escapeHtml(meta.description) + '</p>'
      + '<details class="ff-flow-notes"' + (flowNotesOpen ? ' open' : '') + '><summary>필터 기준</summary><p>' + FLOW_FILTERS.map(function (filter, i) { return escapeHtml(filter.note + (ready[i] ? '' : ' · 값은 다음 저녁 스캔부터 채워집니다')); }).join('<br>') + '</p></details></div><div class="ff-flow-controls">'
      + flowSelectHtml('정렬', '', FLOW_SORT_META, flowSortKey)
      + FLOW_FILTERS.map(function (filter, i) { return flowSelectHtml(filter.label, ' data-flow-filter="' + filter.key + '"' + (ready[i] ? '' : ' disabled'), filter.options, flowFilters[filter.key]); }).join('')
      + (picked ? '<div class="ff-flow-lens"><button type="button" data-flow-reverse aria-pressed="' + reverse + '">반대로 보기 ' + missed.length.toLocaleString('ko-KR') + '</button><button type="button" data-flow-reset>조건 지우기</button></div>' : '') + '</div></div>';
    head += chips;
    if (!rows.length) return '<section class="ff-flow-results">' + head + '<div class="ff-flow-empty">' + (base.length ? '고른 조건에 맞는 종목이 없습니다. 필터나 묶음을 전체로 바꿔 보세요.' : '현재 엔진에서 이 흐름으로 분류된 종목이 없습니다.') + '</div></section>';
    var tableHead = flowTableHead();
    var body = shown.map(flowRowHtml).join('');
    var more = rows.length > shown.length ? '<button type="button" class="ff-flow-more" data-flow-more="1">더 보기 <span>' + shown.length + ' / ' + rows.length + '</span></button>' : '';
    return '<section class="ff-flow-results">' + head + tableHead + '<div class="ff-flow-rows">' + body + '</div>' + more + '</section>';
  }

  function renderIndustryRows(rows, title) {
    var flowKey = rows[0] && rows[0].flowKey;
    var sorted = sortFlowRows(rows);
    var shown = sorted.slice(0, flowVisibleCount);
    var head = '<div class="ff-flow-list-head"><div><h3>' + escapeHtml(title || '선택 업종') + ' · ' + rows.length.toLocaleString('ko-KR') + '종목</h3><p>차트 흐름별 결과를 업종 안에서 교차 확인합니다.</p></div><label>정렬<select class="ff-explore-sort">' + FLOW_SORT_META.map(function (item) { return '<option value="' + item.key + '"' + (flowSortKey === item.key ? ' selected' : '') + '>' + item.label + '</option>'; }).join('') + '</select></label></div>';
    if (!rows.length) return head + '<div class="ff-flow-empty">선택한 업종에 표시할 데이터가 없습니다.</div>';
    return '<section class="ff-flow-results"><div class="ff-flow-industry-note">' + escapeHtml(!title && flowKey ? flowMeta(flowKey).label : '차트 흐름별 결과') + '</div>' + flowTableHead() + '<div class="ff-flow-rows">' + shown.map(flowRowHtml).join('') + '</div>' + (sorted.length > shown.length ? '<button type="button" class="ff-flow-more" data-flow-more="1">더 보기 <span>' + shown.length + ' / ' + sorted.length + '</span></button>' : '') + '</section>';
  }

  function flowTableHead() {
    return '<div class="ff-flow-table-head"><span>종목</span><span>고점·저점</span><span>추세 국면 · 감지 신호</span><span>현재 위치</span><span>거래대금 · 거래량</span><span>위험 확인</span></div>';
  }

  function formatCompact(value) {
    if (value == null || isNaN(value)) return '-';
    var n = Math.abs(Number(value));
    if (n >= 100000000) return (Number(value) / 100000000).toFixed(1) + '억';
    if (n >= 10000) return (Number(value) / 10000).toFixed(1) + '만';
    return Math.round(Number(value)).toLocaleString('ko-KR');
  }

  // 비스듬한 추세선 이탈(auto-wave lineBreakOf). 차트 상태 표시이며 매매 신호가 아니다.
  function lineBreakText(line, full) {
    if (!line) return '';
    var down = line.side === 'support', name = down ? '지지선 이탈' : '저항선 돌파', day = String(line.confirmedAt || line.since || '').replace(/-/g, '');
    return name + (line.state === 'confirmed' ? ' 확정' : ' 시도')
      + (day.length === 8 ? ' ' + Number(day.slice(4, 6)) + '/' + Number(day.slice(6)) : '')
      + (line.turning ? (down ? ' · 회복 시도' : ' · 되밀림') : '')
      + (full ? ' · 선 ' + Number(line.price).toLocaleString('ko-KR') + '원 대비 ' + fmtSignedPct(line.gapPct) : '');
  }
  function lineBreakHtml(line, full) {
    return line ? '<small class="ff-flow-edge ' + (line.side === 'support' ? 'down' : 'up') + (line.state === 'confirmed' ? ' on' : '') + '">' + escapeHtml(lineBreakText(line, full)) + '</small>' : '';
  }

  function flowRowHtml(row) {
    var volumeNote = row.volumeAvg20 && row.volume != null ? ' · 평균 대비 ' + (row.volume / row.volumeAvg20).toFixed(1) + '배' : '';
    var risk = row.riskFlags.length ? row.riskFlags.join(' · ') : row.riskState;
    var same = shapeList().count[row.code];
    var price = row.price == null ? '-' : Math.round(row.price).toLocaleString('ko-KR') + '원';
    return '<button type="button" class="ff-flow-row" data-flow-code="' + escapeAttr(row.code) + '" data-flow-name="' + escapeAttr(row.name) + '">'
      + '<span class="ff-flow-stock">' + stockIconHtml(row.code, 'ff-flow-icon') + '<strong>' + escapeHtml(row.name) + '</strong><small>' + escapeHtml(row.code) + '</small><em>' + escapeHtml(row.industry + (same ? ' · 같은 모양 ' + same + '종목' : '')) + '</em><i class="ff-flow-quote">' + escapeHtml(price) + ' · <span class="' + signClass(row.changeRate) + '">' + escapeHtml(fmtSignedPct(row.changeRate)) + '</span></i></span>'
      + rowSwingHtml(row)
      + '<span class="ff-flow-signal"><b>' + escapeHtml(row.bigWave) + ' · ' + escapeHtml(row.midWave) + '</b><small>' + escapeHtml(row.smallWave) + ' · ' + escapeHtml(row.signal) + '</small></span>'
      + '<span class="ff-flow-location">' + escapeHtml(row.currentLocation) + movingHtml(row.moving) + turnHtml(row.turn) + lineBreakHtml(row.lineBreak) + '</span>'
      + '<span class="ff-flow-volume"><b>' + formatCompact(row.tradingValue) + '</b><small>' + formatCompact(row.volume) + volumeNote + '</small></span>'
      + '<span class="ff-flow-risk ' + (row.riskFlags.length ? 'warn' : '') + '">' + escapeHtml(risk) + '</span>'
      + '</button>';
  }

  // PC에서는 오른쪽 상세 카드의 자연 높이를 기준으로 한 행의 높이를 정하고, 왼쪽 목록만
  // 내부 스크롤한다. 모바일은 CSS가 세로 스택으로 바꾸므로 높이 제한을 제거한다.
  function syncSignalPanelHeight(container) {
    var layout = container.querySelector('.ff-sig-twocol');
    var panel = container.querySelector('#ffSigSummary');
    if (!layout || !panel) return;
    layout.style.removeProperty('--ff-sig-panel-height');
    if (global.matchMedia && global.matchMedia('(max-width: 760px)').matches) return;
    global.requestAnimationFrame(function () {
      // grid의 align-items:stretch 때문에 panel.scrollHeight는 왼쪽 목록의 자연 높이까지
      // 따라 늘어난다. 마지막 실제 자식의 하단 좌표로 오른쪽 콘텐츠 고유 높이만 측정한다.
      var lastChild = panel.lastElementChild;
      var panelRect = panel.getBoundingClientRect();
      var paddingBottom = parseFloat(global.getComputedStyle(panel).paddingBottom) || 0;
      var naturalHeight = lastChild
        ? lastChild.getBoundingClientRect().bottom - panelRect.top + paddingBottom
        : 0;
      var targetHeight = Math.max(560, Math.ceil(naturalHeight));
      layout.style.setProperty('--ff-sig-panel-height', targetHeight + 'px');
    });
  }

  // 2026-12-30 사용자 요청: 목록에서 종목을 누르면 새 창으로 연다. 목록은 그대로 남는다. 새 창이 막히면 이 화면에서 연다.
  function openStockWindow(container, code, name) {
    var opened = global.open(stockUrl(code, name), '_blank');
    if (opened) opened.opener = null; else openFullDetail(container, code, name);
  }

  // 요약 패널의 "상세 보기"를 누르면 그제서야 기존 검색창 흐름(⑤ 상세 영역)을 실행한다.
  function openFullDetail(container, code, name) {
    var input = container.querySelector('#ffInput');
    if (input) input.value = name;
    search(container, code);
    var resultBox = container.querySelector('#ffResult');
    if (resultBox) resultBox.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  function fmtSharesUnit(v) { return v == null || isNaN(v) ? '-' : fmtShares(v) + '주'; }

  // 0~100점 -> 배너/요약패널용 한글 등급 텍스트(작업지시서: 문자 등급 대신 "양호/중립/부진" 등)
  function scoreToWord(score) {
    if (score == null) return '-';
    if (score >= 65) return '양호';
    if (score >= 40) return '중립';
    return '부진';
  }
  // scoreToWord와 같은 기준(65/40)으로 카드형 지표값 색상을 매수/보유/매도 톤에 맞춘다.
  function scoreColorCls(score) {
    if (score == null) return '';
    if (score >= 65) return 'ff-buy';
    if (score >= 40) return 'ff-flat';
    return 'ff-sell';
  }
  // 공매도 압박 등급 라벨(매우약함~매우강함)을 배너용 2단 텍스트로 압축
  function shortToWord(label) {
    if (!label) return '-';
    if (label.indexOf('약함') !== -1) return '낮음';
    if (label.indexOf('강함') !== -1) return '높음';
    return '중립';
  }
  // 연기금 톤(긍정/부정)을 화살표로 표시
  function pensionToWord(pension) {
    if (!pension) return '-';
    var tone = pensionInterpText(pension).tone;
    if (tone === 'very_positive' || tone === 'positive' || tone === 'neutral_positive') return '↑';
    if (tone === 'caution') return '↓';
    return '-';
  }

  // 리스트 클릭 시 필요한 5개 데이터를 병렬로 불러와 배너+요약 패널을 채운다. 기존 search()와
  // 같은 fetch 함수(fetchFlow/fetchFlowChart/fetchInvestorFlowLive/fetchLiveQuote/fetchFundamentals)를
  // 그대로 재사용 - 5분 메모리 캐시가 이미 걸려 있어 같은 종목을 리스트에서 눌렀다가 검색창으로
  // 다시 조회해도 중복 호출이 없다.
  function loadSignalSummary(container, code, name) {
    var requestId = ++signalRequestSeq;
    var bannerBox = container.querySelector('#ffSigBanner');
    var panelBox = container.querySelector('#ffSigSummary');
    if (bannerBox) {
      bannerBox.hidden = true;
      bannerBox.innerHTML = '';
    }
    if (panelBox) panelBox.innerHTML = '<div class="ff-loading"><svg class="ff-spinner" viewBox="0 0 120 40" xmlns="http://www.w3.org/2000/svg" aria-hidden="true"><polyline pathLength="100" points="0,20 24,20 30,6 36,34 42,20 50,20 55,2 60,38 65,20 120,20"/></svg><div>' + escapeHtml(name) + ' 불러오는 중...</div></div>';
    syncSignalPanelHeight(container);

    // 2026-08-20: search()와 동일하게 실패 원인을 flowErr_/chartErr_에 남겨 최종 에러
    // 문구에 같이 보여준다(개발자도구 없이도 원인 문구를 바로 확인할 수 있게).
    var flowErr_ = null, chartErr_ = null;
    // fetchFlow/fetchFlowChart는 VM·GAS 폴백까지 실패해도 예외 없이 {error:...} 모양
    // JSON을 정상 응답으로 돌려주는 경로가 있어(search()와 동일 이유) resolve된 값도 같이 본다.
    var chartPromise = fetchFlowChart(code)
      .then(function (d) { if (d && (d.error || d.detail) && !chartErr_) chartErr_ = d.message || d.error || d.detail; return d; })
      .catch(function (err) { chartErr_ = err && err.message; return null; });
    var investorFlowPromise = fetchInvestorFlowLive(code, name).catch(function () { return null; });
    var quotePromise = fetchLiveQuote(code).catch(function () { return null; });
    var fundamentalsPromise = fetchFundamentals(code, name).catch(function () { return null; });

    var flowPromise = ForeignFlow.fetchFlow(code, name)
      .then(function (d) { if (d && (d.error || d.detail) && !flowErr_) flowErr_ = d.message || d.error || d.detail; return d; })
      .catch(function (err) { flowErr_ = err && err.message; return null; });
    // search()와 같은 이유로 보조지표에만 한도를 둔다 - 리스트 클릭 경로도 같은
    // 다섯 요청을 전부 기다리고 있었다. entry는 renderSignalBanner/
    // renderSignalSummaryPanel 둘 다 `entry && ...`로 다루는 값이다.
    var investorFlowRaced = withDeadline(investorFlowPromise, INVESTOR_FLOW_DEADLINE_MS, null);
    Promise.all([flowPromise, chartPromise, investorFlowRaced, quotePromise, fundamentalsPromise])
      .then(function (results) {
        if (activeSignalCode !== code || signalRequestSeq !== requestId) return; // 이전 요청 응답은 무시(레이스 방지)
        var data = results[0], chartData = results[1], entry = results[2], quote = results[3], fundamentals = results[4];
        if (!data || data.error || !data.daily || !data.daily.length) {
          data = buildUnavailableFlowData(chartData, code, name);
          if (data) data.flowUnavailable = true;
          if (!data) {
            var detail_ = flowErr_ || chartErr_;
            if (panelBox) panelBox.innerHTML = '<div class="ff-error">수급 데이터를 불러오지 못했어요.'
              + (detail_ ? '<br><small style="opacity:.6">(' + escapeHtml(detail_) + ')</small>' : '')
              + '</div>';
            return;
          }
        }
        var techScore = computeTechnicalScore(chartData);
        renderSignalBanner(bannerBox, data, entry, techScore, fundamentals, chartData);
        renderSignalSummaryPanel(panelBox, data, entry, techScore, fundamentals, quote, chartData);
        syncSignalPanelHeight(container);
      })
      .catch(function (err) {
        if (activeSignalCode !== code || signalRequestSeq !== requestId) return;
        if (panelBox) panelBox.innerHTML = '<div class="ff-error">수급 데이터를 불러오지 못했어요. 잠시 후 다시 시도해주세요.'
          + (err && err.message ? '<br><small style="opacity:.6">(' + escapeHtml(err.message) + ')</small>' : '')
          + '</div>';
        syncSignalPanelHeight(container);
      });
  }

  // ① 시그널 배너 - 항상 연한 파랑 고정색(작업지시서 지정), 등급 칩은 문자 등급 대신 한글 텍스트.
  function renderSignalBanner(box, data, entry, techScore, fundamentals, chartData) {
    if (!box) return;
    var swing = buildSwingAssessment(data, entry, chartData, computeFundamentalScore(fundamentals));
    var chart = chartData && chartData.chartFlow || {key:null, label:'차트 흐름 확인 대기'};
    box.hidden = false;
    box.innerHTML = '<span class="ff-sig-badge ' + (chart.key === 'uptrend' || chart.key === 'upturn' ? 'ff-buy' : chart.key === 'downtrend' || chart.key === 'downturn' ? 'ff-sell' : 'ff-flat') + '">' + escapeHtml(chart.label) + '</span>'
      + stockIconHtml(data.code, 'ff-sig-banner-icon')
      + '<span class="ff-sig-banner-name">' + escapeHtml(data.name || data.code) + '</span>'
      + '<span class="ff-sig-banner-score">모멘텀 ' + escapeHtml(swing.momentum.state) + ' · 위험 ' + escapeHtml(swing.risk.state) + '</span>'
      + '<span class="ff-sig-banner-chip">신규 진입: ' + escapeHtml(swing.entryOpinion) + '</span>';
    return;
    var flowScore = computeFlowScore(data);
    var shortP = entry && entry.short && entry.short.pressure;
    var shortScore = shortP ? shortP.score : null;
    var pension = entry && entry.pension;
    var pensionScore = pension ? computePensionScore(pension) : null;
    var foreignInstScore = computeForeignInstScore(data);
    var creditScore = computeCreditScore(entry && entry.credit);
    var fundamentalScore = computeFundamentalScore(fundamentals);
    var verdict = computeVerdict(flowScore, foreignInstScore, techScore, shortScore, pensionScore, creditScore, fundamentalScore);

    var chips = [
      '수급 ' + scoreToWord(flowScore),
      '기술 ' + scoreToWord(techScore ? techScore.score : null),
      '공매도 ' + shortToWord(shortP ? shortP.grade.label : null),
      '연기금' + pensionToWord(pension)
    ];
    var chipsHtml = chips.map(function (c) { return '<span class="ff-sig-banner-chip">' + escapeHtml(c) + '</span>'; }).join('');

    box.hidden = false;
    box.innerHTML = '<span class="ff-sig-badge ' + verdict.cls + '">' + verdict.label + '</span>'
      + stockIconHtml(data.code, 'ff-sig-banner-icon')
      + '<span class="ff-sig-banner-name">' + escapeHtml(data.name || data.code) + '</span>'
      + '<span class="ff-sig-banner-score"><span class="ff-sig-banner-score-num">' + verdict.score.toFixed(1) + '</span>'
      + '<span class="ff-sig-banner-score-sub">점 · ' + verdict.stars.toFixed(1) + '/5</span></span>'
      + chipsHtml;
  }

  // ③ 우측 요약 패널 - 헤더 + 수급/차트/펀더멘탈/투자의견 4개 섹션(작업지시서 3.3~3.8,
  // 2026-07-20 4차: 텍스트 나열 -> 카드/그리드/구분선 테이블로 개편).
  function renderSignalSummaryPanel(box, data, entry, techScore, fundamentals, quote, chartData) {
    if (!box) return;
    box.innerHTML = buildCompanyProfilePlaceholder(data.code) + buildSwingSummaryBox(data, entry, techScore, fundamentals, chartData)
      + '<button type="button" class="ff-panel-detail-link" data-open-detail="' + escapeAttr(data.code) + '" data-open-detail-name="' + escapeAttr(data.name || data.code) + '">수급·차트·펀더멘탈·모멘텀 상세 보기 →</button>';
    loadCompanyProfile(box, data.code);
    return;
    var latest = data.daily && data.daily[0];
    var shortEntry = entry && entry.short;
    var valuation = fundamentals && fundamentals.valuation;
    var annual = fundamentals && fundamentals.fundamentals && fundamentals.fundamentals.annual;
    var kinfo = global.KRICS_MAP && global.KRICS_MAP[data.code];
    var industry = (kinfo && ((kinfo.tossIndustry && kinfo.tossIndustry.industry) || kinfo.industry)) || '-';
    var daily = chartData && chartData.daily;

    function row(label, val) { return '<div class="ff-panel-row"><span class="ff-panel-label">' + label + '</span><span class="ff-panel-val">' + val + '</span></div>'; }
    function metricCell(label, val, cls) {
      return '<div class="ff-metric"><div class="ff-metric-label">' + label + '</div><div class="ff-metric-val' + (cls ? ' ' + cls : '') + '">' + val + '</div></div>';
    }
    function chartCard(label, value, sub, cls, full) {
      return '<div class="ff-chart-card' + (full ? ' ff-chart-card-full' : '') + '">'
        + '<div class="ff-chart-card-label">' + label + '</div>'
        + '<div class="ff-chart-card-val' + (cls ? ' ' + cls : '') + '">' + escapeHtml(value) + '</div>'
        + (sub ? '<div class="ff-chart-card-sub">' + escapeHtml(sub) + '</div>' : '')
        + '</div>';
    }

    // 3.3 헤더: 종목명+코드 한 줄 / 현재가(24px) / 등락률·등락금액(13px), 전부 동일 색상
    var priceCls = quote ? signClass(quote.changeRate) : '';
    var priceNum = quote ? Number(quote.price).toLocaleString() + '원' : (latest ? Number(latest.close).toLocaleString() + '원' : '-');
    var changeText = quote
      ? (quote.changeRate >= 0 ? '+' : '') + quote.changeRate.toFixed(2) + '% (' + (quote.change >= 0 ? '+' : '') + Number(quote.change).toLocaleString() + '원)'
      : '';
    var headerHtml = '<div class="ff-panel-header">'
      + '<div class="ff-panel-header-top">' + stockIconHtml(data.code, 'ff-panel-header-icon')
      + '<span class="ff-panel-header-name">' + escapeHtml(data.name || data.code) + '</span>'
      + '<span class="ff-panel-header-code">(' + escapeHtml(data.code) + ')</span></div>'
      + '<div class="ff-panel-header-price ' + priceCls + '">' + priceNum + '</div>'
      + (changeText ? '<div class="ff-panel-header-change ' + priceCls + '">' + changeText + '</div>' : '')
      + '</div>';

    // 3.5 수급 카드: 3그리드(외국인/기관/개인) + 2그리드(공매도비중/Days to Cover), 16%+ 경고색
    var shortWarnCls = shortEntry && shortEntry.today_ratio_pct != null && shortEntry.today_ratio_pct >= 16 ? 'ff-warn' : '';
    var flowSection = '<div class="ff-panel-section"><div class="ff-panel-title">수급</div>'
      + '<div class="ff-card">'
      + '<div class="ff-card-grid3">'
      + metricCell('외국인', latest ? fmtSharesUnit(latest.foreign_net) : '-', latest ? signClass(latest.foreign_net) : '')
      + metricCell('기관', latest ? fmtSharesUnit(latest.inst_net) : '-', latest ? signClass(latest.inst_net) : '')
      + metricCell('개인', latest ? fmtSharesUnit(latest.ind_net) : '-', latest ? signClass(latest.ind_net) : '')
      + '</div>'
      + '<div class="ff-card-grid2">'
      + metricCell('공매도 비중', shortEntry ? fmtPct(shortEntry.today_ratio_pct) : '-', shortWarnCls)
      + metricCell('Days to Cover', shortEntry && shortEntry.days_to_cover != null ? shortEntry.days_to_cover.toFixed(1) + '일' : '-', '')
      + '</div>'
      + '</div></div>';

    // 3.6 차트 지표: 2x2 카드 + 풀폭 시그널. 계산은 기존 함수 재사용, 표시만 카드로 분리.
    var maLabel = techScore ? techScore.ma.label : '-';
    var maCls = maLabel === '정배열' ? 'ff-buy' : maLabel === '역배열' ? 'ff-sell' : 'ff-flat';
    var rsi = daily ? computeRSI(daily, 14) : null;
    var rsiLast = null;
    if (rsi) { for (var ri = rsi.length - 1; ri >= 0; ri--) { if (rsi[ri] != null) { rsiLast = rsi[ri]; break; } } }
    var rsiVal = rsiLast == null ? '-' : rsiLast.toFixed(1);
    var rsiSub = rsiLast == null ? '데이터 부족' : (rsiLast >= 70 ? '과매수' : rsiLast <= 30 ? '과매도' : '중립');
    var rsiCls = rsiLast == null ? 'ff-flat' : (rsiLast >= 70 ? 'ff-sell' : rsiLast <= 30 ? 'ff-buy' : 'ff-flat');
    var crossLabel = techScore ? techScore.ichimoku.cross.label : '-';
    var crossCls = crossLabel.indexOf('골든') !== -1 ? 'ff-buy' : crossLabel.indexOf('데드') !== -1 ? 'ff-sell' : 'ff-flat';
    var chartSection = '<div class="ff-panel-section"><div class="ff-panel-title">차트</div>'
      + '<div class="ff-chart-grid">'
      + chartCard('이동평균', maLabel, null, maCls)
      + chartCard('RSI(14)', rsiVal, rsiSub, rsiCls)
      + chartCard('볼린저밴드', daily ? bollingerInterpText(daily) : '데이터 부족')
      + chartCard('지지/저항', techScore ? techScore.support.label : '-', techScore ? techScore.resistance.label : '')
      + chartCard('시그널', crossLabel, null, crossCls, true)
      + '</div></div>';

    // 3.7 펀더멘탈: 행 구분선 테이블, 섹션 타이틀에 업종명 병기
    var fundSection = '<div class="ff-panel-section"><div class="ff-panel-title">펀더멘탈 · ' + escapeHtml(industry) + '</div>'
      + row('PER', valuation && valuation.per != null ? valuation.per.toFixed(1) + 'x' : '-')
      + row('PBR', valuation && valuation.pbr != null ? valuation.pbr.toFixed(1) + 'x' : '-')
      + row('EPS', valuation ? fmtWon(valuation.eps) : '-')
      + row('ROE', annual && annual.latest_roe_pct != null ? fmtPct(annual.latest_roe_pct) : '-')
      + '</div>';

    var detailLink = '<button type="button" class="ff-panel-detail-link" data-open-detail="' + escapeAttr(data.code) + '" data-open-detail-name="' + escapeAttr(data.name || data.code) + '">수급·차트·펀더멘탈·모멘텀 상세 보기 →</button>';

    box.innerHTML = headerHtml + flowSection + chartSection + fundSection + detailLink;

  }

  // ---- 검색/자동완성 (stock-news.js와 동일 패턴) ----

  function wireEvents(container) {
    var input = container.querySelector('#ffInput');
    var suggestBox = container.querySelector('#ffSuggest');
    var btn = container.querySelector('#ffSearchBtn');

    input.addEventListener('input', function () {
      var query = input.value.trim();
      if (!query) { hideSuggestions(suggestBox); return; }
      ensureKrxMap().then(function () {
        renderSuggestions(container, suggestBox, query);
      }).catch(function () {
        hideSuggestions(suggestBox);
      });
    });
    input.addEventListener('keydown', function (e) {
      var items = suggestBox.querySelectorAll('.ff-suggest-item');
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
        var picked = idx > -1 && items[idx] ? items[idx].getAttribute('data-name') : input.value.trim();
        if (idx > -1 && items[idx]) input.value = picked;
        hideSuggestions(suggestBox);
        search(container, picked);
      } else if (e.key === 'Escape') {
        hideSuggestions(suggestBox);
      }
    });
    btn.addEventListener('click', function () {
      hideSuggestions(suggestBox);
      search(container, input.value.trim());
    });
    document.addEventListener('click', function (e) {
      if (!container.contains(e.target)) hideSuggestions(suggestBox);
    });

    container.addEventListener('click', function (e) {
      if (e.target.closest && e.target.closest('[data-ff-list]')) { goList(container); return; }
      var viewTab = e.target.closest ? e.target.closest('.ff-explore-tab') : null;
      if (viewTab) {
        flowView = viewTab.getAttribute('data-explore-view') || 'flow';
        activeFlowKey = null;
        activeIndustry = null;
        activeShape = null;
        flowVisibleCount = SIGNAL_PAGE_SIZE;
        container.querySelectorAll('.ff-explore-tab').forEach(function (tab) { tab.classList.toggle('active', tab === viewTab); });
        renderExplore(container);
        return;
      }
      var flowCard = e.target.closest ? e.target.closest('.ff-flow-card') : null;
      if (flowCard) {
        activeFlowKey = activeFlowKey === flowCard.getAttribute('data-flow') ? null : flowCard.getAttribute('data-flow');
        activeIndustry = null;
        flatFilter = 'all';
        flowVisibleCount = SIGNAL_PAGE_SIZE;
        renderExplore(container);
        return;
      }
      if (e.target.closest && e.target.closest('[data-flow-all]')) {
        activeFlowKey = activeFlowKey === 'all' ? null : 'all';
        activeIndustry = null;
        flatFilter = 'all';
        flowVisibleCount = SIGNAL_PAGE_SIZE;
        renderExplore(container);
        var found = activeFlowKey && container.querySelector('.ff-flow-results');
        if (found) found.scrollIntoView({ behavior: 'smooth', block: 'start' });
        return;
      }
      if (e.target.closest && e.target.closest('[data-junk-toggle]')) {
        hideJunk = !hideJunk;
        flowVisibleCount = SIGNAL_PAGE_SIZE;
        try { localStorage.setItem('ff-hide-junk', hideJunk ? '1' : '0'); } catch (error) { /* 저장 못 해도 이번 화면에는 적용된다 */ }
        renderExplore(container);
        return;
      }
      var lens = e.target.closest ? e.target.closest('[data-flow-reverse], [data-flow-reset]') : null;
      if (lens) {
        var reset = lens.hasAttribute('data-flow-reset');
        flowReverse = !reset && !flowReverse;
        if (reset) FLOW_FILTERS.forEach(function (filter) { flowFilters[filter.key] = 'all'; });
        flowVisibleCount = SIGNAL_PAGE_SIZE;
        renderExplore(container);
        var lensNext = container.querySelector(reset ? '.ff-explore-sort' : '[data-flow-reverse]');
        if (lensNext) lensNext.focus({ preventScroll: true });
        return;
      }
      var flatButton = e.target.closest ? e.target.closest('[data-flat-filter]') : null;
      if (flatButton) {
        flatFilter = flatButton.getAttribute('data-flat-filter');
        flowVisibleCount = SIGNAL_PAGE_SIZE;
        renderExplore(container);
        return;
      }
      var shapeCard = e.target.closest ? e.target.closest('.ff-shape-card') : null;
      if (shapeCard) {
        activeShape = activeShape === shapeCard.getAttribute('data-shape') ? null : shapeCard.getAttribute('data-shape');
        flowVisibleCount = SIGNAL_PAGE_SIZE;
        renderExplore(container);
        var picked = activeShape && container.querySelector('.ff-flow-results');
        if (picked) picked.scrollIntoView({ behavior: 'smooth', block: 'start' });
        return;
      }
      var industryCard = e.target.closest ? e.target.closest('.ff-industry-card') : null;
      if (industryCard) {
        activeIndustry = activeIndustry === industryCard.getAttribute('data-industry') ? null : industryCard.getAttribute('data-industry');
        flowVisibleCount = SIGNAL_PAGE_SIZE;
        renderExplore(container);
        return;
      }
      var flowMore = e.target.closest ? e.target.closest('.ff-flow-more') : null;
      if (flowMore) {
        flowVisibleCount += SIGNAL_PAGE_SIZE;
        renderExplore(container);
        return;
      }
      var flowRow = e.target.closest ? e.target.closest('.ff-flow-row') : null;
      if (flowRow) {
        openStockWindow(container, flowRow.getAttribute('data-flow-code'), flowRow.getAttribute('data-flow-name'));
        return;
      }
      var badge = e.target.closest ? e.target.closest('.ff-badge-clickable') : null;
      if (badge) {
        showRelatedStocks(container, badge.getAttribute('data-related'), badge.getAttribute('data-related-type'));
        return;
      }
      var detailLink = e.target.closest ? e.target.closest('[data-open-detail]') : null;
      if (detailLink) {
        openStockWindow(container, detailLink.getAttribute('data-open-detail'), detailLink.getAttribute('data-open-detail-name'));
      }
    });

    // 목록을 다시 그려도 '필터 기준'은 펼친 상태를 지킨다(toggle은 위로 올라오지 않아 capture로 받는다).
    container.addEventListener('toggle', function (e) {
      if (e.target.classList && e.target.classList.contains('ff-flow-notes')) flowNotesOpen = e.target.open;
    }, true);

    /* 정렬 <select>는 click이 아니라 change로 받는다. 2026-09-06 리포트("차트 흐름
       정렬이 선택이 안 된다")의 원인이 여기였다 - 위 click 위임에서 처리하면 (1) 클릭
       시점의 select.value는 아직 고르기 전 값이고 (2) 그 자리에서 renderExplore()가
       목록을 다시 그리면서 select 자체가 교체돼 열려 있던 드롭다운이 닫혔다. */
    container.addEventListener('change', function (e) {
      var sortSelect = e.target && e.target.closest ? e.target.closest('.ff-explore-sort') : null;
      if (!sortSelect) return;
      var filterKey = sortSelect.getAttribute('data-flow-filter');
      if (filterKey) {
        flowFilters[filterKey] = sortSelect.value || 'all';
        if (!activeFlowFilters().length) flowReverse = false;
      }
      else flowSortKey = sortSelect.value || 'signal';
      flowVisibleCount = SIGNAL_PAGE_SIZE;
      renderExplore(container);
      // 목록을 다시 그리면 선택칸도 새로 만들어진다. 키보드 초점을 같은 칸에 돌려준다.
      var next = container.querySelector(filterKey ? '.ff-explore-sort[data-flow-filter="' + filterKey + '"]' : '.ff-explore-sort:not([data-flow-filter])');
      if (next) next.focus({ preventScroll: true });
    });
  }

  // ---- 업종/테마 배지 클릭 -> 관련 종목 목록 모달 ----

  function relatedStocksFor(name, type) {
    if (type === 'theme') {
      var list = (global.SECTOR_MAP && global.SECTOR_MAP[name]) || [];
      return list.map(function (s) { return { code: s.code, name: s.name }; })
        .filter(function (s) { return !isSpac(s.name); }).sort(function (a, b) { return a.name.localeCompare(b.name, 'ko'); });
    }
    var map = global.KRICS_MAP || {};
    var out = [];
    for (var code in map) {
      if (!map.hasOwnProperty(code) || isSpac(map[code].name) || ((map[code].tossIndustry && map[code].tossIndustry.industry) || map[code].industry) !== name) continue;
      out.push({ code: code, name: map[code].name });
    }
    return out.sort(function (a, b) { return a.name.localeCompare(b.name, 'ko'); });
  }

  var relatedModalEscHandler = null; // 2026-08-21 코드 감사: 모달을 열 때마다 새 keydown
                                      // 리스너를 등록하는데, Esc가 아니라 닫기 버튼/오버레이
                                      // 클릭으로 닫으면 해제가 안 돼 계속 쌓였다 - closeRelatedModal
                                      // 이 경로와 무관하게 항상 해제하도록 참조를 여기서 관리.

  function closeRelatedModal() {
    var existing = document.querySelector('.ff-related-overlay');
    if (existing) existing.remove();
    if (relatedModalEscHandler) {
      document.removeEventListener('keydown', relatedModalEscHandler);
      relatedModalEscHandler = null;
    }
  }

  function showRelatedStocks(container, name, type) {
    if (!name) return;
    var stocks = relatedStocksFor(name, type);
    closeRelatedModal();

    var overlay = document.createElement('div');
    overlay.className = 'ff-related-overlay';
    overlay.innerHTML = '<div class="ff-related-modal">'
      + '<div class="ff-related-modal-header">'
      + '<span>' + escapeHtml(name) + ' <span class="ff-related-count">(' + stocks.length + '개 종목)</span></span>'
      + '<button type="button" class="ff-related-close" aria-label="닫기">✕</button>'
      + '</div>'
      + '<div class="ff-related-list">'
      + (stocks.length
          ? stocks.map(function (s) {
              return '<div class="ff-related-item" data-code="' + escapeAttr(s.code) + '" data-name="' + escapeAttr(s.name) + '">'
                + '<span class="ff-related-left">' + stockIconHtml(s.code, 'ff-related-icon')
                + '<span class="ff-related-name">' + escapeHtml(s.name) + '</span></span>'
                + '<span class="ff-related-quote" data-quote-code="' + escapeAttr(s.code) + '">'
                + '<span class="ff-related-price">-</span><span class="ff-related-rate">-</span></span>'
                + '</div>';
            }).join('')
          : '<div class="ff-hint">종목이 없습니다.</div>')
      + '</div>'
      + '</div>';
    document.body.appendChild(overlay);
    relatedModalEscHandler = function (e) {
      if (e.key !== 'Escape') return;
      closeRelatedModal();
    };
    document.addEventListener('keydown', relatedModalEscHandler);

    overlay.addEventListener('click', function (e) {
      if (e.target === overlay || e.target.closest('.ff-related-close')) { closeRelatedModal(); return; }
      var item = e.target.closest('.ff-related-item');
      if (!item) return;
      closeRelatedModal();
      var input = container.querySelector('#ffInput');
      if (input) input.value = item.getAttribute('data-name');
      search(container, item.getAttribute('data-code'));
      container.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });

    // 2026-07-20 사용자 요청: 종목명만 나오던 목록에 현재가/등락률도 같이 보여준다 -
    // 기존 단일종목 시세 조회(GAS ?codes=)를 콤마 목록으로 한 번에 배치 호출.
    if (stocks.length) loadRelatedQuotes(overlay, stocks);
  }

  function loadRelatedQuotes(overlay, stocks) {
    var codes = stocks.map(function (s) { return s.code; });
    global.NineAPI.domesticQuotes(codes, {request:fetchJson})
      .then(function (list) {
        if (!document.body.contains(overlay)) return; // 응답 오는 사이 모달을 닫았으면 무시
        var byCode = {};
        (list || []).forEach(function (q) { byCode[q.code] = q; });
        overlay.querySelectorAll('.ff-related-quote').forEach(function (el) {
          var q = byCode[el.getAttribute('data-quote-code')];
          if (!q || q.price == null) return;
          el.querySelector('.ff-related-price').textContent = Math.round(q.price).toLocaleString('ko-KR');
          var rateEl = el.querySelector('.ff-related-rate');
          rateEl.textContent = fmtSignedPct(q.changeRate);
          rateEl.className = 'ff-related-rate ' + signClass(q.changeRate);
        });
      })
      .catch(function () { /* 실패해도 종목명은 이미 보이니 조용히 무시 */ });
  }

  function hideSuggestions(box) {
    box.innerHTML = '';
    box.classList.remove('active');
    box.__activeIndex = -1;
  }

  // Tistory 본문에 삽입된 페이지에서는 defer 공통 스크립트보다 foreign-flow가
  // 먼저 실행될 수 있다. 이때 첫 입력 순간 KRX_MAP이 아직 없으면 기존 코드는
  // 자동완성을 숨긴 뒤 다시 시도하지 않아 "미리보기 없음"처럼 보였다.
  function ensureKrxMap() {
    if (global.KRX_MAP) return Promise.resolve(applyDomesticListingFallbacks());
    if (krxMapPromise) return krxMapPromise;
    krxMapPromise = new Promise(function (resolve, reject) {
      var script = document.createElement('script');
      script.src = KRX_MAP_JS + '?v=20260810-preview';
      script.onload = function () {
        if (global.KRX_MAP) resolve(applyDomesticListingFallbacks());
        else reject(new Error('KRX_MAP 없음'));
      };
      script.onerror = function () {
        krxMapPromise = null;
        reject(new Error('KRX_MAP 로드 실패'));
      };
      document.head.appendChild(script);
    });
    return krxMapPromise;
  }

  function ensureWicsMap() {
    if (global.NineAPI && global.NineAPI.industryMap) return global.NineAPI.industryMap();
    if (global.KRICS_MAP) return Promise.resolve(global.KRICS_MAP);
    if (wicsMapPromise) return wicsMapPromise;
    wicsMapPromise = new Promise(function (resolve, reject) {
      var script = document.createElement('script');
      script.src = WICS_MAP_JS;
      script.onload = function () { resolve(global.KRICS_MAP || {}); };
      script.onerror = function () { wicsMapPromise = null; reject(new Error('wics-map.js 로드 실패')); };
      document.head.appendChild(script);
    });
    return wicsMapPromise;
  }

  // 키보드(위/아래 화살표)로 자동완성 항목 탐색 - box.__activeIndex에 현재 위치 저장
  function getActiveSuggestion(box) {
    return typeof box.__activeIndex === 'number' ? box.__activeIndex : -1;
  }
  function setActiveSuggestion(box, items, idx) {
    items.forEach(function (el) { el.classList.remove('active'); });
    box.__activeIndex = idx;
    var el = items[idx];
    if (el) {
      el.classList.add('active');
      el.scrollIntoView({ block: 'nearest' });
    }
  }

  // 2026-07-20: data/krx_map.js가 window.KRX_ETF_NAMES(ETF 이름 목록)도 같이 내려준다 -
  // Set으로 한 번만 변환해 자동완성 정렬에서 "이 이름이 ETF인지" O(1)로 판별한다.
  var etfNameSet = null;
  var etfNameSetSource = null;
  function isEtfName(name) {
    var source = global.KRX_ETF_NAMES || [];
    if (!etfNameSet || etfNameSetSource !== source) {
      etfNameSet = {};
      source.forEach(function (n) { etfNameSet[n] = true; });
      etfNameSetSource = source;
    }
    return !!etfNameSet[name];
  }

  function renderSuggestions(container, box, query) {
    var map = applyDomesticListingFallbacks();
    if (!query || !map) { hideSuggestions(box); return; }

    var q = query.toLowerCase();
    // 2026-07-20: ETF 병합(data/krx_map.js) 이후 "삼성전자"를 검색하면 진짜 삼성전자보다
    // "KODEX 삼성전자SK하이닉스채권혼합50" 같은, 이름에 검색어가 포함된 ETF가 먼저 뜨는
    // 문제가 실측 발견됨 - 시작일치/포함일치 2단계 정렬은 그대로 두고, 각 단계 안에서
    // 일반 종목을 ETF보다 항상 먼저 보여주도록 4단계로 세분화(isEtfName, KRX_ETF_NAMES 참고).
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
    var matches = startsStock.concat(startsEtf, containsStock, containsEtf).slice(0, MAX_SUGGESTIONS);
    if (!matches.length) { hideSuggestions(box); return; }

    box.innerHTML = matches.map(function (name) {
      return '<div class="ff-suggest-item" data-name="' + escapeAttr(name) + '">' + stockIconHtml(map[name], 'ff-suggest-icon')
        + '<span class="ff-suggest-copy"><strong>' + escapeHtml(name) + '</strong><small>' + escapeHtml(map[name]) + '</small></span></div>';
    }).join('');
    box.classList.add('active');
    box.__activeIndex = -1;

    box.querySelectorAll('.ff-suggest-item').forEach(function (el, i) {
      el.addEventListener('mouseenter', function () {
        setActiveSuggestion(box, box.querySelectorAll('.ff-suggest-item'), i);
      });
      el.addEventListener('click', function () {
        var name = el.getAttribute('data-name');
        container.querySelector('#ffInput').value = name;
        hideSuggestions(box);
        search(container, name);
      });
    });
  }

  // 종목명/코드 -> { code, name }. 정확일치 우선, 부분일치는 1개일 때만.
  function resolveStock(query) {
    if (!query) return null;
    var needle = String(query).trim().toLowerCase();
    var listing = DOMESTIC_LISTING_FALLBACKS.find(function (row) {
      return row.code.toLowerCase() === needle || row.name.toLowerCase() === needle
        || String(row.aliases || '').toLowerCase().split(/\s+/).indexOf(needle) !== -1;
    });
    if (listing) return { code: listing.code, name: listing.name };
    var map = applyDomesticListingFallbacks();

    // 2026-07-16 버그 수정: 6자리 코드로 검색하면 이름을 못 찾고 name에 코드를 그대로
    // 넣어서 "005930 (005930)"처럼 이름 자리에 코드가 중복 표시됐음(다른 종목 이동 링크가
    // ?code=&name=을 안 쓰고 code만 넘기는 경로에서 노출됨). KRX_MAP에서 코드로 역조회한다.
    if (/^[0-9A-Za-z]{6}$/.test(query)) {
      for (var nm2 in map) {
        if (map.hasOwnProperty(nm2) && String(map[nm2]).toUpperCase() === query.toUpperCase()) return { code: map[nm2], name: nm2 };
      }
      return { code: query, name: query }; // KRX_MAP에 없는 코드(신규상장 등) - 코드라도 보여줌
    }

    if (map[query]) return { code: map[query], name: query };

    var q = query.toLowerCase();
    var found = null;
    var count = 0;
    for (var name in map) {
      if (!map.hasOwnProperty(name)) continue;
      if (name.toLowerCase().indexOf(q) > -1) {
        found = name;
        count++;
        if (count > 1) break;
      }
    }
    return count === 1 ? { code: map[found], name: found } : null;
  }

  // ---- 조회 ----

  // 수급 VM이 일시적으로 응답하지 않아도 가격 차트와 분석 화면 전체를 막지 않는다.
  // 차트의 날짜·종가만으로 수급 행을 만들고, 수급 값은 추정하지 않고 —로 표시한다.
  function buildUnavailableFlowData(chartData, code, name) {
    var rows = chartData && Array.isArray(chartData.daily) ? chartData.daily.slice() : [];
    if (rows.length < 2) return null;
    rows = rows.reverse().map(function (row, i, all) {
      var previous = all[i + 1] && Number(all[i + 1].close);
      return { date: row.date, close: Number(row.close),
        change_pct: previous > 0 ? (Number(row.close) / previous - 1) * 100 : null,
        ind_net: null, foreign_net: null, inst_net: null };
    }).filter(function (row) { return isFinite(row.close); });
    if (rows.length < 2) return null;
    return { code: code, name: name, daily: rows, rolling: {}, signals: {}, flowUnavailable: true };
  }

  function search(container, query, fromHistory) {
    var resultBox = container.querySelector('#ffResult');
    destroyLwChart(); // 이전 검색의 차트 인스턴스/리스너 정리(리렌더 전에 먼저 끊는다)
    stopQuotePolling(); // 이전 종목의 헤더 시세 폴링도 같이 정리
    var requestId = ++searchRequestSeq; // 이 호출의 응답이 나중에 늦게 오면 무시(레이스 방지)
    var resolved = resolveStock(query);
    shownCode = resolved ? resolved.code : '';
    if (!resolved) {
      resultBox.innerHTML = '<div class="ff-error">'
        + (query ? '"' + escapeHtml(query) + '" 종목을 찾을 수 없어요. 정확한 종목명을 입력해보세요.' : '종목명을 입력해주세요.')
        + '</div>';
      return;
    }
    if (!fromHistory) recordStock(resolved);

    resultBox.innerHTML = '<div class="ff-loading"><svg class="ff-spinner" viewBox="0 0 120 40" xmlns="http://www.w3.org/2000/svg" aria-hidden="true"><polyline pathLength="100" points="0,20 24,20 30,6 36,34 42,20 50,20 55,2 60,38 65,20 120,20"/></svg><div>' + escapeHtml(resolved.name) + ' 분석 중입니다. (가격 차트는 최초 조회 시 다소 걸릴 수 있어요)</div></div>';

    // 2026-07-20 사용자 피드백: 종목을 조회하면 위 투자시그널 카운트/탭 영역은 화면만
    // 길어지게 하므로 숨긴다(랭킹 행 클릭이든 직접 입력 검색이든 동일하게 적용).
    var sigWrap = container.querySelector('#ffSigWrap');
    if (sigWrap) sigWrap.hidden = true;

    // 차트 크롤링/VM 온디맨드 호출 둘 다 실패 가능성이 있는데, 그것 때문에 나머지
    // 위젯까지 통째로 에러 처리되면 안 되므로 각자 잡아 실패 시 null/에러 객체로 대체한다.
    // 2026-08-20: 실패 원인(err.message)을 flowErr_/chartErr_에 남겨뒀다가, 최종적으로
    // 정말 아무 것도 못 그릴 때만("수급 데이터를 불러오지 못했어요") 화면에 같이 보여준다 -
    // 사용자 리포트("모든 종목이 다 안 된다")를 재현 못 하는 서버 직접 호출과 달리, 실제
    // fetch()가 브라우저에서 왜 막히는지(CORS/네트워크 등)를 개발자도구 없이도 바로 볼 수 있게.
    // fetchFlow/fetchFlowChart는 VM·GAS 최종 폴백까지 실패해도 "예외를 던지지 않고" 그냥
    // {error:...} 모양 JSON을 정상 응답(resolve)으로 돌려주는 경로가 있다(예: VM은 실패해
    // 던졌지만 그 다음 네이버 GAS 폴백은 200으로 응답하되 body가 {error:...}인 경우) - 이땐
    // .catch()가 안 걸려서 err.message만 보던 최초 버전은 이 경우를 놓쳤다. resolve된 값도
    // .error/.detail을 같이 확인한다.
    var flowErr_ = null, chartErr_ = null;
    var chartPromise = fetchFlowChart(resolved.code)
      .then(function (d) { if (d && (d.error || d.detail) && !chartErr_) chartErr_ = d.message || d.error || d.detail; return d; })
      .catch(function (err) { chartErr_ = err && err.message; return { error: 'FETCH_FAILED', message: '차트 데이터를 불러오지 못했어요.' }; });
    var investorFlowPromise = fetchInvestorFlowLive(resolved.code, resolved.name)
      .catch(function () { return null; });
    var quotePromise = fetchLiveQuote(resolved.code)
      .catch(function () { return null; });
    var selectedIsEtf = isEtfName(resolved.name);
    // 2026-07-19: 종합점수에 펀더멘탈(ROE/부채비율)을 반영하면서(computeFundamentalScore)
    // "펀더멘탈" 탭을 열 때만 불러오던 걸 처음부터 같이 불러오도록 변경 - fetchFundamentals가
    // fundamentalsCache에 저장해두므로 이후 탭 클릭 시 재요청 없음(loadFundamentals 재사용).
    var fundamentalsPromise = selectedIsEtf
      ? Promise.resolve(null)
      : fetchFundamentals(resolved.code, resolved.name).catch(function () { return null; });
    // 2026-08-23: 평균 투자의견은 요약 영역(탭 밖, 항상 노출)에 쓰이므로 펀더멘탈과
    // 마찬가지로 검색 시점에 미리 불러온다 - 실패해도 나머지 요약/탭은 정상 표시돼야
    // 하므로 항상 null로 흡수한다.
    // ETF에는 개별기업 애널리스트 투자의견이 적용되지 않는다. 평균 투자의견 호출을 생략하고
    // KIS ETF 구성종목을 병렬 조회해 상품 성격과 주요 편입종목을 보여준다.
    var opinionPromise = selectedIsEtf
      ? Promise.resolve(null)
      : fetchInvestOpinion(resolved.code).catch(function () { return null; });
    var etfInfoPromise = selectedIsEtf
      ? fetchEtfInfo(resolved.code).catch(function () { return null; })
      : Promise.resolve(null);
    var flowPromise = ForeignFlow.fetchFlow(resolved.code, resolved.name)
      .then(function (d) { if (d && (d.error || d.detail) && !flowErr_) flowErr_ = d.message || d.error || d.detail; return d; })
      .catch(function (err) { flowErr_ = err && err.message; return null; });
    // 2026-09-03: 예전에는 7개를 전부 기다렸다(Promise.all). 하나만 느려도 화면 전체가
    // 대기해서, GAS 경유 호출이 20초 제한시간을 채우면 종목분석도 20초가 걸렸다.
    // 시세/투자의견/ETF구성은 첫 화면에 없어도 renderResult가 정상 동작하는 값들이라
    // 짧은 한도만 기다리고 넘어간다. 시세는 그동안 일봉 종가로 표시되다가
    // startQuotePolling이 헤더를 실시간 값으로 갱신한다.
    //
    // 펀더멘탈은 여기 넣지 않는다 - computeFundamentalScore를 거쳐 화면의 "종합점수"에
    // 들어가는 값이라, 없는 채로 그리면 점수가 나중 값과 달라진다. 반쪽 데이터로 계산한
    // 점수를 보여주느니 기다리는 게 맞다.
    var investorFlowRaced = withDeadline(investorFlowPromise, INVESTOR_FLOW_DEADLINE_MS, null);
    var quoteRaced = withDeadline(quotePromise, SIDE_DATA_DEADLINE_MS, null);
    var opinionRaced = withDeadline(opinionPromise, SIDE_DATA_DEADLINE_MS, null);
    var etfInfoRaced = withDeadline(etfInfoPromise, SIDE_DATA_DEADLINE_MS, null);
    Promise.all([flowPromise, chartPromise, investorFlowRaced, quoteRaced, fundamentalsPromise, opinionRaced, etfInfoRaced])
      .then(function (results) {
        if (requestId !== searchRequestSeq) return; // 이전 검색 응답은 무시(레이스 방지)
        var data = results[0];
        var chartData = results[1];
        var flowEntry = results[2];
        var quote = results[3];
        var fundamentals = results[4];
        var opinion = results[5];
        var etfInfo = results[6];
        if (!data || data.error || !data.daily || !data.daily.length) {
          data = buildUnavailableFlowData(chartData, resolved.code, resolved.name);
          if (data) data.flowUnavailable = true;
        }
        if (!data || !data.daily || !data.daily.length) {
          var detail_ = flowErr_ || chartErr_;
          resultBox.innerHTML = '<div class="ff-error">'
            + escapeHtml((data && data.message) || '수급 데이터를 불러오지 못했어요. 잠시 후 다시 시도해주세요.')
            + (detail_ ? '<br><small style="opacity:.6">(' + escapeHtml(detail_) + ')</small>' : '')
            + '</div>' + LIST_BUTTON;
          return;
        }
        renderResult(resultBox, data, chartData, flowEntry, quote, fundamentals, opinion, etfInfo, selectedIsEtf);
      })
      .catch(function (err) {
        if (requestId !== searchRequestSeq) return; // 이전 검색 응답은 무시(레이스 방지)
        resultBox.innerHTML = '<div class="ff-error">수급 데이터를 불러오지 못했어요. 잠시 후 다시 시도해주세요.'
          + (err && err.message ? '<br><small style="opacity:.6">(' + escapeHtml(err.message) + ')</small>' : '')
          + '</div>' + LIST_BUTTON;
      });
  }

  // 종목분석 메인 수급 표 - 5분 메모리 캐시 + 진행 중 요청 재사용(연타 디바운스).
  // 2026-07-13: 키움 API(VM 직접 호출)를 1차로 쓰고, 실패할 때만 네이버(GAS 경유) 폴백으로
  // 넘어간다 - 네이버는 백업 전용, 평소엔 안 씀.
  // days: 수급 기간 선택(1개월=30/3개월=63/6개월=126/1년=252, 2026-07-19 도입) - 생략하면
  // 백엔드 기본치(63=3개월, kiwoom_market.FLOW_DEFAULT_DAYS와 동일)와 맞춰 캐시 키가
  // 겹치도록 여기서도 63으로 고정한다(같은 기간을 기본 로드 후 버튼으로 다시 눌러도
  // 재요청 없이 캐시로 즉시 응답).
  var FLOW_VM_RETRY_DELAY_MS = 800;

  function fetchFlow(code, name, days) {
    days = days || 63;
    var cacheKey = code + ':' + days;
    var hit = cacheByCode[cacheKey];
    if (hit && Date.now() - hit.t < CLIENT_CACHE_MS) return Promise.resolve(hit.data);
    if (inflightByCode[cacheKey]) return inflightByCode[cacheKey];

    var vmUrl = KIWOOM_VM_URL + '/foreign-flow/' + encodeURIComponent(code) + '?days=' + days;
    function fetchFromVm() {
      return fetchJson(vmUrl, FLOW_VM_TIMEOUT_MS).then(function (envelope) {
        var data = envelope && envelope.data;
        if (!data || data.error) throw new Error('VM 수급 데이터 없음');
        return data;
      });
    }

    // VM(키움+KIS)은 개인 순매매까지 포함하지만, 네이버 폴백(finance.naver.com/item/frgn.naver)은
    // 그 페이지 자체에 개인 열이 없어 구조적으로 항상 "-"만 나온다(2026-08-02 사용자 리포트 -
    // 비에이치아이 개인 열이 통째로 미표시). VM이 한 번 실패했다고 바로 폴백하면 일시적
    // 오류 하나로 이번 조회 내내 개인 수급이 안 보이게 되므로, 폴백 전에 짧게 한 번만 더
    // 재시도한다. 재시도까지 실패해야 네이버로 넘어간다 - 그때는 여전히 개인 데이터가 없고,
    // 값을 임의로 채우지 않고 "-"로 표시하는 게 맞다(원본에 없는 값을 추정하지 않는다).
    var p = fetchFromVm()
      .catch(function () {
        return new Promise(function (resolve) { setTimeout(resolve, FLOW_VM_RETRY_DELAY_MS); })
          .then(fetchFromVm);
      })
      .then(function (data) {
        if (name && !data.name) data.name = name;
        return data;
      })
      .catch(function () {
        // 재시도까지 실패했을 때만 네이버(GAS) 폴백 - 기간 선택 미지원(항상 기본 기간)
        return fetchJson(GAS_TICKER_URL + '?action=foreignFlow&code=' + encodeURIComponent(code));
      })
      .then(function (data) {
        delete inflightByCode[cacheKey];
        if (data && !data.error) cacheByCode[cacheKey] = { t: Date.now(), data: data };
        return data;
      })
      .catch(function (err) {
        delete inflightByCode[cacheKey];
        throw err;
      });
    inflightByCode[cacheKey] = p;
    return p;
  }

  // 가격 차트(지지/저항 + MA5/20/60/224). 공용 데이터 계층(chart-data)이 5분 메모리·탭 저장소 캐시와 진행 중 요청 공유를 맡는다
  // (같은 /flow-chart 를 부르는 차트검색·실시간 시세와 같은 캐시). 엔진이 아직 안 왔으면 기다리지 않고 바로 요청한다(캐시만 다음부터).
  // 다른 화면이 같은 종목 일봉을 이 탭 저장소(chart-data 가 쓰는 키)에 남겨 뒀을 수 있는지 동기로 확인한다.
  // 있으면 엔진을 기다려 캐시에서 읽고(요청 생략), 없으면 엔진을 기다리지 않고 바로 요청한다.
  function sharedFlowChartMayExist(code) {
    try { return !!global.sessionStorage.getItem('nine-chart:v2:flow-chart|' + String(code || '').toUpperCase() + '|server'); } catch (e) { return false; }
  }

  function fetchFlowChart(code) {
    return fetchFlowChartRaw(code).then(function (data) {
      if (!data || !Array.isArray(data.daily)) return data;
      return loadChartCore().then(function (core) { return core.loadModule('autowave'); }).then(function (aw) {
        function bigAt(rows) { return swingWaveStructure(rows, swingChartRegime(rows)).big.label; }
        // 새 화면 파일이 이전 auto-wave.js(브라우저 저장분)와 만나면 하루치 판정만 쓴다.
        data.chartFlow = aw.settledFlowOf ? aw.settledFlowOf(data.daily, bigAt) : aw.applyBigTrend(aw.chartFlowOf(data.daily), bigAt(data.daily));
        return data;
      }).catch(function () { return data; });
    });
  }

  function fetchFlowChartRaw(code) {
    var api = global.NineChartData;
    if (api) return api.fetchFlowChart(code, requestFlowChart);
    if (sharedFlowChartMayExist(code)) {
      return chartReady().then(function () { return global.NineChartData.fetchFlowChart(code, requestFlowChart); }, function () { return requestFlowChart(code); });
    }
    return requestFlowChart(code).then(function (data) {
      // 엔진이 올라오면 이 응답을 캐시에 넣어 둔다(같은 종목을 다시 열 때·다른 화면에서 열 때 다시 받지 않게). 화면 표시는 기다리지 않는다.
      chartReady().then(function () { global.NineChartData.primeFlowChart(code, data); }).catch(function () { /* 캐시만 건너뜀 */ });
      return data;
    });
  }

  function requestFlowChart(code) {
    return global.NineAPI.flowChart(code, {market:'UN', request: function (url) {
      return fetchJson(url, url.indexOf(KIWOOM_VM_URL) === 0 ? FLOW_CHART_VM_TIMEOUT_MS : FLOW_CHART_GAS_TIMEOUT_MS);
    }});
  }

  // 일부 폴백 소스(네이버 수급 표)는 개인 순매매를 제공하지 않는다. 값을 억지로
  // 0으로 채우면 실제 순매도/순매수로 오해할 수 있으므로, 숫자가 아닌 값은 null로
  // 유지해 화면에서 '-'로 표시한다.
  function finiteNumber(v) {
    if (v === null || v === undefined || v === '') return null;
    var n = Number(v);
    return isFinite(n) ? n : null;
  }

  function amountFromShares(shares, close) {
    var s = finiteNumber(shares), c = finiteNumber(close);
    return s == null || c == null ? null : s * c;
  }

  // 차트 VM/GAS가 일시적으로 실패해도 이미 받아온 수급의 종가·거래량으로 최소한의
  // 가격 차트를 제공한다. OHLC가 없는 구간은 종가를 그대로 사용하며, 추정 데이터임을
  // chartData.source로 표시한다. 실제 OHLC가 도착하면 이 데이터는 사용하지 않는다.
  function buildFlowChartFallback(flowData) {
    var source = flowData && flowData.daily || [];
    var asc = source.slice().reverse().map(function (d, i, all) {
      var close = finiteNumber(d.close);
      if (close == null) return null;
      var prev = i > 0 ? finiteNumber(all[i - 1].close) : null;
      var pct = finiteNumber(d.change_pct);
      var open = pct != null && pct > -99 ? close / (1 + pct / 100) : (prev == null ? close : prev);
      return {
        date: d.date,
        open: open,
        high: Math.max(open, close),
        low: Math.min(open, close),
        close: close,
        volume: finiteNumber(d.volume) || 0
      };
    }).filter(function (d) { return d; });
    if (asc.length < 2) return null;

    function movingAverage(period) {
      var values = new Array(asc.length).fill(null), sum = 0;
      asc.forEach(function (d, i) {
        sum += d.close;
        if (i >= period) sum -= asc[i - period].close;
        if (i >= period - 1) values[i] = sum / period;
      });
      return values;
    }
    return {
      code: flowData.code,
      daily: asc,
      ma: { ma5: movingAverage(5), ma20: movingAverage(20), ma60: movingAverage(60), ma224: movingAverage(224) },
      levels: { support: [], resistance: [] },
      source: 'flow-fallback'
    };
  }

  // 공매도/대차거래/연기금(VM 직접 온디맨드 호출, GAS 미경유) - 5분 메모리 캐시 +
  // 진행 중 요청 재사용. 실패해도 나머지 위젯은 정상 표시돼야 하므로 호출부에서 catch로 null 처리.
  function fetchInvestorFlowLive(code, name) {
    var hit = investorFlowCache[code];
    if (hit && Date.now() - hit.t < CLIENT_CACHE_MS) return Promise.resolve(hit.data);
    if (investorFlowInflight[code]) return investorFlowInflight[code];

    // 2026-07-22: name도 같이 보낸다 - VM의 "위험" 승격 게이트가 KRX 공시 RSS에서
    // 종목명으로 매칭해야 해서(investor_flow.py apply_danger_override), 예전처럼
    // "화면표시용 캐스메틱이라 안 보내도 됨"이 아니게 됨.
    var url = KIWOOM_VM_URL + '/investor-flow/' + encodeURIComponent(code)
      + '?name=' + encodeURIComponent(name || '');
    var p = fetchJson(url)
      .then(function (data) {
        delete investorFlowInflight[code];
        if (data && data.data && !data.data.name) data.data.name = name; // VM은 name을 안 돌려줌 - 프론트가 이미 아는 값으로 채움
        var result = data && data.data ? data.data : data;
        if (result && !result.error) investorFlowCache[code] = { t: Date.now(), data: result };
        return result;
      })
      .catch(function (err) {
        delete investorFlowInflight[code];
        throw err;
      });
    investorFlowInflight[code] = p;
    return p;
  }

  // 헤더 현재가 - data.daily[0].close는 외국인·기관 수급표(EOD, 당일 정규장 종가 고정)라
  // 정규장 마감 후엔 그대로 멈춰 보인다(2026-07-16 사용자 지적). ticker-proxy.gs의 ?codes=
  // 엔드포인트(js/kospi-futures.js 등이 쓰는 것과 동일 소스)는 NXT 시간외가 반영돼 있어
  // 그걸 따로 불러와 헤더에 우선 쓴다 - 실패해도 daily[0]로 자연스럽게 폴백된다.
  function quoteStatusLabel(quote) {
    var hours = global.MarketHours;
    var session = hours && hours.krQuoteSession && hours.krQuoteSession(quote);
    var label = (session && session.label) || '시장 상태 확인 중';
    var stamp = quote.quote_time;
    var date = stamp && new Date(stamp);
    return label + ' · ' + (date && !isNaN(date.getTime()) ? date.toLocaleString('ko-KR', {timeZone: 'Asia/Seoul'}) + ' 체결' : quote.time + ' 조회');
  }

  function fetchLiveQuote(code, force) {
    var hit = quoteCache[code];
    if (!force && hit && Date.now() - hit.t < CLIENT_CACHE_MS) return Promise.resolve(hit.data);
    if (quoteInflight[code]) return quoteInflight[code];

    var p = global.NineAPI.domesticQuotes([code], {request:fetchJson})
      .then(function (list) {
        delete quoteInflight[code];
        var q = (list && list[0]) || null;
        if (q) quoteCache[code] = { t: Date.now(), data: q };
        return q;
      })
      .catch(function (err) {
        delete quoteInflight[code];
        throw err;
      });
    quoteInflight[code] = p;
    return p;
  }

  // 2026-09-03: 첫 화면을 곁가지 데이터가 붙잡지 못하게 한다.
  // 원래 요청은 취소하지 않고 그대로 살려둔다 - 늦게 와도 각자의 캐시에 채워져서
  // (quoteCache/investOpinionCache 등) 탭을 열거나 폴링이 돌 때 그대로 쓰인다.
  // "느린 걸 숨기는 것"이 아니라 "없어도 되는 걸 안 기다리는 것"이라, 여기 넣는 값은
  // renderResult가 이미 null을 정상 입력으로 다루는 것만이어야 한다.
  function withDeadline(promise, ms, fallbackValue) {
    return new Promise(function (resolve) {
      var settled = false;
      var timer = setTimeout(function () {
        if (settled) return;
        settled = true;
        resolve(fallbackValue);
      }, ms);
      promise.then(function (v) {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve(v);
      }, function () {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve(fallbackValue);
      });
    });
  }

  function fetchJson(url, timeoutMs) {
    return global.NineHttp.json(url, { timeoutMs: timeoutMs || FETCH_TIMEOUT_MS });
  }

  var companyProfilesPromise = null;
  var COMPANY_PROFILES_JS = ((typeof NineAsset !== 'undefined' && NineAsset.base) || 'https://goodbyestarwars.github.io/tistory-ticker/') + 'data/company-profiles.js';

  function ensureCompanyProfiles() {
    if (global.COMPANY_PROFILES) return Promise.resolve(global.COMPANY_PROFILES);
    if (companyProfilesPromise) return companyProfilesPromise;
    companyProfilesPromise = new Promise(function (resolve, reject) {
      var script = document.createElement('script');
      script.src = COMPANY_PROFILES_JS;
      script.onload = function () {
        if (!global.COMPANY_PROFILES || !global.COMPANY_PROFILES.companies) {
          companyProfilesPromise = null;
          reject(new Error('회사 소개 자료 없음'));
          return;
        }
        resolve(global.COMPANY_PROFILES);
      };
      script.onerror = function () {
        companyProfilesPromise = null;
        reject(new Error('회사 소개 자료 로드 실패'));
      };
      document.head.appendChild(script);
    });
    return companyProfilesPromise;
  }

  // 공식 홈페이지 링크(DART 기업개황 hm_url) - 정적 자료. 없거나 로드 실패해도 회사 소개는 그대로 보인다.
  var companyHomepagesPromise = null;
  var COMPANY_HOMEPAGES_JS = ((typeof NineAsset !== 'undefined' && NineAsset.base) || 'https://goodbyestarwars.github.io/tistory-ticker/') + 'data/company-homepages.js';

  function ensureCompanyHomepages() {
    if (global.COMPANY_HOMEPAGES) return Promise.resolve(global.COMPANY_HOMEPAGES);
    if (companyHomepagesPromise) return companyHomepagesPromise;
    companyHomepagesPromise = new Promise(function (resolve) {
      var script = document.createElement('script');
      script.src = COMPANY_HOMEPAGES_JS;
      script.onload = function () { resolve(global.COMPANY_HOMEPAGES || null); };
      script.onerror = function () { companyHomepagesPromise = null; resolve(null); };
      document.head.appendChild(script);
    });
    return companyHomepagesPromise;
  }

  function fetchCompanyProfile(code) {
    return Promise.all([ensureCompanyProfiles(), ensureCompanyHomepages()]).then(function (res) {
      var dataset = res[0], homepages = res[1] && res[1].homepages || {};
      var item = dataset.companies[code];
      var sourceCode = item && item.sourceCode;
      return { code: code, available: !!(item && item.summary), summary: item && item.summary,
        sourceCode: sourceCode, industry: item && item.industry, asOf: dataset.asOf,
        homepage: safeExternalUrl(homepages[sourceCode] || homepages[code]) || null };
    });
  }

  // 종목 스토리(선별 종목 카드): data/stock-stories.js를 지연 로드하고 공통 캐러셀(SiteInteractions)로 넘겨 본다.
  // 심층 스토리가 없는 종목도 기존 스윙 판정·일봉 차트로 기본 분석 카드를 표시한다.
  var stockStoriesPromise = null;
  var STOCK_STORIES_JS = ((typeof NineAsset !== 'undefined' && NineAsset.base) || 'https://goodbyestarwars.github.io/tistory-ticker/') + 'data/stock-stories.js';

  function ensureStockStories() {
    if (global.STOCK_STORIES) return Promise.resolve(global.STOCK_STORIES);
    if (stockStoriesPromise) return stockStoriesPromise;
    stockStoriesPromise = new Promise(function (resolve, reject) {
      var script = document.createElement('script');
      script.src = STOCK_STORIES_JS;
      script.onload = function () {
        if (!global.STOCK_STORIES) { stockStoriesPromise = null; reject(new Error('스토리 자료 없음')); return; }
        resolve(global.STOCK_STORIES);
      };
      script.onerror = function () { stockStoriesPromise = null; reject(new Error('스토리 자료 로드 실패')); };
      document.head.appendChild(script);
    });
    return stockStoriesPromise;
  }

  function buildStockStoryPlaceholder(code) {
    if (!/^[0-9A-Z]{6}$/.test(String(code || ''))) return '';
    return '<section class="ff-story" data-ff-story hidden></section>';
  }

  function storyTone_(t) { return t === 'up' || t === 'dn' ? ' is-' + t : ''; }

  // 선별 종목의 이야기 카드도 판정·차트와 같은 가로 흰 카드로 만든다. 더 보기 없이 자세한 설명까지 한 번에 보여준다.
  function buildStockStoryCard(c, i, offset) {
    var hasBody = (c.pair && c.pair.length) || (c.rows && c.rows.length);
    var html = '<article class="ff-wide ff-wide--story"><div class="ff-wide-grid' + (hasBody ? '' : ' is-solo') + '">'
      + '<div class="ff-wide-lead"><small>' + (i + 1 + offset < 10 ? '0' : '') + (i + 1 + offset) + '</small>'
      + '<strong class="is-big">' + escapeHtml(c.title) + '</strong>'
      + '<p>' + escapeHtml(c.sub) + '</p>'
      + (c.detail && c.detail.length ? '<div class="ff-wide-detail">' + c.detail.map(function (t) { return '<p>' + escapeHtml(t) + '</p>'; }).join('') + '</div>' : '')
      + '</div>';
    if (hasBody) {
      html += '<div class="ff-wide-body">';
      if (c.pair) {
        html += '<div class="ff-wide-row is-two">' + c.pair.map(function (p) {
          return '<div><small>' + escapeHtml(p.k) + '</small><strong class="is-num ' + (p.t === 'up' ? 'is-up' : p.t === 'dn' ? 'is-dn' : '') + '">' + escapeHtml(p.v) + '</strong></div>';
        }).join('') + '</div>';
      }
      if (c.rows) {
        html += '<div class="ff-story-rows">' + c.rows.map(function (r) {
          var left = Number(r.l) || 0, width = Math.max(2, Math.min(100, Number(r.w) || 0));
          return '<div class="ff-story-row"><span>' + escapeHtml(r.label) + '</span><em>' + escapeHtml(r.val) + '</em>'
            + '<i class="ff-story-bar"><b class="' + storyTone_(r.t).trim() + '" style="left:' + left + '%;width:' + width + '%"></b>'
            + (r.m ? '<u style="left:' + Number(r.m) + '%"></u>' : '') + '</i></div>';
        }).join('') + '</div>';
      }
      html += '</div>';
    }
    return html + '</div><footer class="ff-wide-foot"><small>' + escapeHtml(c.src || '') + '</small></footer></article>';
  }

  // 가로로 긴 흰 카드 2장(판정 · 차트). 영역은 눈에 띄지 않는 가는 선으로만 나눈다.
  function wideTone_(text) {
    var t = swingTone_(text);
    return t === 'ff-tone-up' ? 'is-up' : t === 'ff-tone-down' ? 'is-dn' : '';
  }
  function wideValue_(text, big) {
    return '<strong class="' + wideTone_(text) + (big ? ' is-big' : '') + '">' + escapeHtml(text) + '</strong>';
  }

  // 판정 값을 6칸 한 표로 보여준다: 3칸·2칸·6칸 묶음이 같은 칸 눈금을 쓰므로 좌우 끝선이 맞는다(첫 줄만 옅은 남색)
  function wideTable_(groups) {
    var rows = groups.map(function (g, gi) {
      var span = 6 / g.heads.length;
      return (gi ? '<tr class="is-gap"><td colspan="6"></td></tr>' : '')
        + '<tr class="is-head">' + g.heads.map(function (h) { return '<th scope="col" colspan="' + span + '">' + escapeHtml(h) + '</th>'; }).join('') + '</tr>'
        + '<tr>' + g.cells.map(function (c) { return '<td colspan="' + span + '">' + c + '</td>'; }).join('') + '</tr>';
    }).join('');
    return '<table class="ff-wide-table"><colgroup><col><col><col><col><col><col></colgroup><tbody>' + rows + '</tbody></table>';
  }

  function buildVerdictCard(vm) {
    var a = vm.assessment, label = vm.currentRegime.label;
    return '<article class="ff-wide ff-wide--verdict" data-story-number="02">'
      + '<div class="ff-wide-grid">'
      + '<div class="ff-wide-lead"><small>2주 스윙 판정</small>' + wideValue_(label, true)
      + '</div>'
      + '<div class="ff-wide-body">'
      + wideTable_([
        { heads: ['장기 · 맥락', '중기 · 방향', '단기 · 진입 시점'], cells: [wideValue_(vm.bigWave.label), wideValue_(vm.midWave.label), wideValue_(vm.smallWave.label)] },
        { heads: ['보유자 행동', '신규 진입'], cells: [wideValue_(a.holderAction), wideValue_(a.entryOpinion)] },
        { heads: ['5일선 신호', '전환 단계', '보조 상태', '모멘텀', '펀더멘털', '위험'], cells: [vm.shortSignal.label || '없음', vm.transitionLabel, vm.auxiliary, a.momentum.state, a.fundamental.state, vm.risk.state].map(function (v) { return '<b>' + escapeHtml(v) + '</b>'; }) }
      ])
      + '</div></div>'
      + '</article>';
  }

  // Card presentation only. Shared MA/Ichimoku engine, existing fetched OHLC, no new feed.
  function buildTrendChartCard(chartData) {
    if (!chartData) return '';
    var daily = chartData.daily;
    if (!daily || !daily.length) return '<article class="ff-wide ff-wide--chart"><p role="status">일봉 자료가 부족합니다.</p></article>';
    var core = global.NineChartCore, n = daily.length;
    var closes = daily.map(function (d) { var v = Number(d.close); return Number.isFinite(v) && v > 0 ? v : null; });
    var span = Math.min(n, 250), from = n - span, future = 26;
    var lines = [224, 60, 20].map(function (period) {
      var vals = new Array(n).fill(null);
      if (core) core.movingAveragePoints(daily, 'close', period).forEach(function (p, i) {
        var end = i + period - 1;
        if (closes.slice(end - period + 1, end + 1).every(function (v) { return v != null; })) vals[end] = p.value;
      });
      return { key: 'ma' + period, label: period + '일선', vals: vals };
    });
    var cloud = [], valid = daily.map(function (d) {
      return ['open', 'high', 'low', 'close'].every(function (k) { return d[k] != null && d[k] !== '' && Number.isFinite(Number(d[k])) && Number(d[k]) > 0; })
        && Number(d.high) >= Math.max(Number(d.open), Number(d.close)) && Number(d.low) <= Math.min(Number(d.open), Number(d.close));
    });
    if (core && n >= 52 && /^\d{4}-\d{2}-\d{2}$/.test(daily[n - 1].date) && Number.isFinite(Date.parse(daily[n - 1].date))) core.ichimokuCloudPoints(daily, 'day').forEach(function (p, i) {
      var source = i + 51, target = source + future;
      if (target < from || !valid.slice(source - 51, source + 1).every(Boolean)) return;
      cloud.push({ index: target - from, a: p.spanA, b: p.spanB });
    });
    var W = 640, H = 250, padY = 14, all = closes.slice(from).filter(function (v) { return v != null; });
    lines.forEach(function (l) { l.vals.slice(from).forEach(function (v) { if (v != null) all.push(v); }); });
    cloud.forEach(function (p) { all.push(p.a, p.b); });
    if (!all.length) return '<article class="ff-wide ff-wide--chart"><p role="status">유효한 일봉 자료가 없습니다.</p></article>';
    var min = Math.min.apply(null, all), max = Math.max.apply(null, all), range = max - min || Math.max(1, max * .02);
    function px(i) { return i / Math.max(1, span - 1 + future) * W; }
    function py(v) { return padY + (1 - (v - min) / range) * (H - padY * 2); }
    function point(i, v) { return px(i).toFixed(2) + ' ' + py(v).toFixed(2); }
    function path(vals) {
      var d = '', connected = false;
      for (var i = 0; i < span; i++) {
        var v = vals[from + i];
        if (v == null || !Number.isFinite(v)) { connected = false; continue; }
        d += (connected ? 'L' : 'M') + point(i, v); connected = true;
      }
      return d;
    }
    var svg = '<svg class="ff-wide-svg" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="종가, 20·60·224일 이동평균선과 파란색 일목균형표 구름대, 오른쪽 26거래일 선행 영역" preserveAspectRatio="none">';
    // One polygon per contiguous valid run. Fill only, with no span lines or perimeter stroke.
    var runs = [];
    cloud.forEach(function (p) { var run = runs[runs.length - 1]; if (!run || p.index !== run[run.length - 1].index + 1) runs.push(run = []); run.push(p); });
    runs.forEach(function (run) {
      if (run.length < 2) return;
      var d = run.map(function (p, i) { return (i ? 'L' : 'M') + point(p.index, p.a); }).join('')
        + run.slice().reverse().map(function (p) { return 'L' + point(p.index, p.b); }).join('') + 'Z';
      svg += '<path class="ff-wide-cloud" fill="rgba(65,139,220,.22)" stroke="none" d="' + d + '"/>';
    });
    lines.forEach(function (l) { var d = path(l.vals); if (d) svg += '<path class="ff-wide-ma is-' + l.key + '" d="' + d + '"/>'; });
    svg += '<path class="ff-wide-close" d="' + path(closes) + '"/></svg>';
    var legend = '<span class="is-close">종가</span>' + lines.slice().reverse().map(function (l) { return '<span class="is-' + l.key + '">' + l.label + '</span>'; }).join('')
      + '<span class="is-cloud">일목균형표(구름대)</span>';
    var note = !core ? '차트 보조선 로드 실패' : n < 52 ? '구름 계산에 52개 유효 일봉 필요' : !cloud.length ? '구름 계산용 OHLC 자료 부족' : '일목균형표 9·26·52 / 26거래일 선행';
    var lastClose = closes[n - 1], lastMA = {};
    lines.forEach(function (l) { lastMA[l.key] = l.vals[n - 1]; });
    function maPosition(period) {
      var ma = lastMA['ma' + period];
      if (!(lastClose > 0) || !(ma > 0)) return null;
      return lastClose >= ma ? '위' : '아래';
    }
    function maDistance(period) {
      var ma = lastMA['ma' + period];
      if (!(lastClose > 0) || !(ma > 0)) return { label: period + '일선', value: '자료 부족', tone: '' };
      var rate = (lastClose / ma - 1) * 100;
      return { label: period + '일선 대비', value: (rate > 0 ? '+' : '') + rate.toFixed(1) + '%', tone: rate > 0 ? 'is-up' : rate < 0 ? 'is-down' : '' };
    }
    var positions = [20, 60].map(function (period) {
      var where = maPosition(period);
      return where ? period + '일선 ' + where : null;
    }).filter(Boolean);
    var headline = positions.length ? positions.join(' · ') : '이동평균선 확인 중';
    var distances = [20, 60, 224].map(maDistance).map(function (m) {
      return '<span class="ff-chart-metric"><small>' + m.label + '</small><b class="' + m.tone + '">' + m.value + '</b></span>';
    }).join('');
    var explanation = '<div class="ff-chart-reading"><small>차트로 보면</small>'
      + '<strong class="ff-chart-headline">' + escapeHtml(headline) + '</strong>'
      + '<p>20일선은 단기, 60일선은 중기, 224일선은 장기 흐름입니다. 종가가 각 선의 위·아래 어디에 있는지 확인하세요.</p>'
      + '<div class="ff-chart-metrics">' + distances + '</div>'
      + '<small class="ff-chart-cloud-note">파란 음영은 일목균형표의 선행스팬 A·B 사이 구름대입니다.</small></div>';
    return '<article class="ff-wide ff-wide--chart" data-story-number="01"><div class="ff-wide-grid is-chart">' + explanation + '<div class="ff-wide-body">'
      + '<div class="ff-wide-plot">' + svg + '</div><div class="ff-wide-axis"><span>' + escapeHtml(String(daily[from].date || '')) + '</span>'
      + '<span>' + escapeHtml(String(daily[n - 1].date || '')) + '</span></div>'
      + '<div class="ff-wide-legend" aria-label="차트 범례">' + legend + '</div></div></div>'
      + '<footer class="ff-wide-foot"><small>최근 ' + span + '거래일 · ' + note + '</small></footer></article>';
  }

  // 카드형 02 '하방 압력 점검': 신용(연료)·대차/공매도(무기)·외국인/개인(주체)·일봉 모양 4단계.
  // 입력은 이미 받은 /investor-flow(entry.series), /foreign-flow(data.daily), 일봉(chartData)뿐이다.
  // 결측은 0으로 바꾸지 않고 단계별 '정보 없음'으로 표시한다. 관찰용이며 주문·판정 점수와 무관하다.
  var DOWNSIDE_WINDOW = 20;
  function downsidePct_(now, past) { return now != null && past != null && past > 0 ? (now / past - 1) * 100 : null; }
  function downsideNum_(v) { var n = Number(v); return v == null || v === '' || !Number.isFinite(n) ? null : n; }
  // 최신일 우선 배열에서 [현재값, window거래일 전 값(없으면 가장 오래된 값)]과 실제 간격
  function downsideSpan_(rows, key, win) {
    var vals = (rows || []).map(function (r) { return downsideNum_(r && r[key]); });
    if (!vals.length || vals[0] == null) return null;
    var back = Math.min(win, vals.length - 1);
    while (back > 0 && vals[back] == null) back--;
    return back > 0 ? { now: vals[0], past: vals[back], days: back, date: rows[0].date, pastDate: rows[back].date } : null;
  }
  function downsideSum_(rows, key, n) {
    var list = (rows || []).slice(0, n).map(function (r) { return downsideNum_(r && r[key]); }).filter(function (v) { return v != null; });
    return list.length ? list.reduce(function (a, b) { return a + b; }, 0) : null;
  }
  // 일봉(오래된→최신)에서 좌우 2봉보다 높/낮은 꼭지점으로 고점·저점 흐름과 거래량, 투매봉을 본다.
  function downsideShape_(daily) {
    var rows = (daily || []).filter(function (d) { return d && ['open', 'high', 'low', 'close', 'volume'].every(function (k) { return downsideNum_(d[k]) != null; }) && Number(d.close) > 0; }).slice(-60);
    if (rows.length < 25) return null;
    var highs = [], lows = [], highIdx = [], lowIdx = [];
    for (var i = 2; i < rows.length - 2; i++) {
      var h = Number(rows[i].high), l = Number(rows[i].low), isH = true, isL = true;
      for (var k = i - 2; k <= i + 2; k++) { if (k === i) continue; if (Number(rows[k].high) > h) isH = false; if (Number(rows[k].low) < l) isL = false; }
      if (isH) { highs.push(h); highIdx.push(i); } if (isL) { lows.push(l); lowIdx.push(i); }
    }
    var last = rows[rows.length - 1], recent = rows.slice(-DOWNSIDE_WINDOW);
    var lowNow = Math.min.apply(null, rows.slice(-5).map(function (d) { return Number(d.low); }));
    // 꼭지점은 좌우 2봉이 지나야 확정되므로 최근 봉의 새 고점이 비교에서 빠질 수 있다.
    // 마지막 확정 고점 이후 실제로 더 높은 고점이 나왔다면 '고점이 낮아짐'으로 보지 않는다.
    var lastH = highs.length ? highs[highs.length - 1] : null;
    var afterHigh = highIdx.length ? Math.max.apply(null, rows.slice(highIdx[highIdx.length - 1] + 1).map(function (d) { return Number(d.high); }).concat([-Infinity])) : -Infinity;
    var lowerHigh = highs.length >= 2 ? (afterHigh > lastH ? false : lastH < highs[highs.length - 2]) : null;
    var lowerLow = lows.length >= 2 ? Math.min(lows[lows.length - 1], lowNow) < lows[lows.length - 2] : null;
    // 저점을 낮춘 뒤 그 저점 직전의 고점을 종가로 넘었다면 하락 구조가 아니라 전환 시도로 본다.
    var rebound = null;
    if (lowIdx.length >= 2 && lows[lows.length - 1] < lows[lows.length - 2]) {
      var li = lowIdx[lowIdx.length - 1], prevHigh = null;
      for (var q = highIdx.length - 1; q >= 0; q--) { if (highIdx[q] < li) { prevHigh = highs[q]; break; } }
      var maxClose = Math.max.apply(null, rows.slice(li + 1).map(function (d) { return Number(d.close); }).concat([-Infinity]));
      if (prevHigh != null && maxClose > prevHigh) rebound = { low: lows[lows.length - 1], lowDate: rows[li].date, high: prevHigh, holding: Number(last.close) > prevHigh };
    }
    var upVol = [], dnVol = [];
    recent.forEach(function (d, j) {
      var prev = j ? recent[j - 1] : rows[rows.length - DOWNSIDE_WINDOW - 1];
      if (!prev) return;
      (Number(d.close) >= Number(prev.close) ? upVol : dnVol).push(Number(d.volume));
    });
    function avg(a) { return a.length ? a.reduce(function (x, y) { return x + y; }, 0) / a.length : null; }
    var avgVol = avg(recent.map(function (d) { return Number(d.volume); })), climax = null;
    rows.slice(-10).forEach(function (d) {
      var range = Number(d.high) - Number(d.low), body = Math.min(Number(d.open), Number(d.close));
      if (avgVol && range > 0 && Number(d.volume) >= avgVol * 2 && (body - Number(d.low)) / range >= 0.5) climax = d.date;
    });
    return {
      lowerHigh: lowerHigh, lowerLow: lowerLow, rebound: rebound, highs: highs.slice(-3), lows: lows.slice(-3),
      upVol: avg(upVol), dnVol: avg(dnVol), climax: climax, close: Number(last.close), date: last.date
    };
  }

  // 숏스퀴즈: 공매도용으로 빌린 주식(대차잔고)이 많이 쌓인 상태에서 주가가 오르고 대차잔고가 줄기 시작하면
  // 손실을 줄이려는 되사기(숏커버링)가 몰려 급등하기 쉽다. 대차잔고는 공매도 잔고의 근사치다.
  var DOWNSIDE_SQ_LEVELS = [['high', '진행 가능성 높음'], ['strong', '조짐 보임'], ['weak', '조짐'], ['wait', '대기'], ['low', '낮음']];
  function downsideSqueeze_(series, loan, listed, shortAvg, closes, shape) {
    if (!loan) return { state: 'none', level: 'none', title: '숏스퀴즈 판단 불가', text: '대차잔고 정보가 없어 숏스퀴즈 가능성을 판단할 수 없습니다.' };
    var loanPct = listed ? loan.now / listed * 100 : null;
    var loan5 = downsideSpan_(series.loan, 'balance', 5), loan5Chg = loan5 ? downsidePct_(loan5.now, loan5.past) : null;
    var price5 = closes.length > 5 ? downsidePct_(closes[closes.length - 1], closes[closes.length - 6]) : null;
    var heavy = (loanPct != null && loanPct >= 5) || (shortAvg != null && shortAvg >= 10);
    var covering = loan5Chg != null && loan5Chg <= -3, rising = price5 != null && price5 >= 5;
    // 대차잔고는 시장 합계라 누가 갚았는지 모른다. 공매도는 대부분 외국인·기관이 하므로 같은 5일 동안
    // 이들이 순매수였는지로 '사서 갚았는지'를 확인한다(기존 short_squeeze_index와 같은 외국인+기관 기준).
    var f5 = downsideSum_(series.investor, 'foreign_mil', 5), o5 = downsideSum_(series.investor, 'inst_mil', 5);
    var fi5 = f5 == null && o5 == null ? null : (f5 || 0) + (o5 || 0);
    var buyers = fi5 != null && fi5 > 0, sellers = fi5 != null && fi5 <= 0;
    // 판정 근거 4가지를 '바닥 전환 신호'와 같은 배지로 보여 준다(✓ 충족 · ✕ 미충족 · ? 자료 없음).
    function sgnPct(v) { return (v > 0 ? '+' : '') + v.toFixed(1) + '%'; }
    var checks = [
      { label: '공매도 쌓임', on: heavy, known: loanPct != null || shortAvg != null,
        value: loanPct != null ? '상장주식의 ' + loanPct.toFixed(1) + '%' : shortAvg != null ? '공매도 비중 ' + shortAvg.toFixed(1) + '%' : '' },
      { label: '대차 감소', on: covering, known: loan5Chg != null, value: loan5Chg != null ? '5일 ' + sgnPct(loan5Chg) : '' },
      { label: '주가 상승', on: rising, known: price5 != null, value: price5 != null ? '5일 ' + sgnPct(price5) : '' },
      { label: '외국인·기관 매수', on: buyers, known: fi5 != null,
        value: fi5 != null ? '5일 ' + (fi5 > 0 ? '+' : fi5 < 0 ? '-' : '') + Math.round(Math.abs(fi5) / 100).toLocaleString('ko-KR') + '억' : '' }
    ];
    function withChecks(o) { o.checks = checks; return o; }
    // 단계: 공매도가 쌓인 종목에서 되사기 신호(사서 갚은 대차 감소·주가 상승·외국인·기관 매수)가 몇 개 겹쳤는지.
    var coverBought = covering && !sellers, n = (coverBought ? 1 : 0) + (rising ? 1 : 0) + (buyers ? 1 : 0);
    var noInv = fi5 == null ? ' 누가 샀는지는 투자자 정보가 없어 확인하지 못했습니다.' : '';
    if (!heavy) return withChecks({ state: 'ok', level: 'low', title: '숏스퀴즈 가능성 낮음', text: '쌓인 공매도 물량이 많지 않습니다.' });
    if (n >= 3) return withChecks({ state: 'risk', level: 'high', title: '숏스퀴즈 진행 가능성 높음', text: '쌓인 공매도 물량을 외국인·기관이 사서 갚는 움직임과 주가 상승이 함께 나타납니다. 급등과 급락이 모두 커질 수 있습니다.' });
    if (n === 2) return withChecks({ state: 'warn', level: 'strong', title: '숏스퀴즈 조짐 보임', text: '되사기 신호가 두 가지 겹쳤습니다. 상승이 이어지면 되사기가 몰릴 수 있습니다.' + noInv });
    if (n === 1) return withChecks({ state: 'warn', level: 'weak', title: '숏스퀴즈 조짐', text: '되사기 신호가 하나 나타났습니다. 아직 단정하기 이릅니다.' + noInv });
    if (covering && sellers) return withChecks({ state: 'mid', level: 'wait', title: '숏스퀴즈 대기', text: '대차잔고는 줄었지만 외국인·기관이 순매도라 사서 갚은 흔적이 약합니다. 헤지용 차입 상환이나 빌려준 쪽의 회수일 가능성이 있습니다.' });
    return withChecks({ state: 'mid', level: 'wait', title: '숏스퀴즈 대기', text: '공매도 물량이 많이 쌓여 있지만 아직 사서 갚는 신호는 없습니다.' });
  }

  // 장 시작 전 당일 행은 값이 전부 0(시계열)이거나 거래량 0(일봉)으로 온다. 0 잔고·0 매매로 읽지 않게 뺀다.
  function downsideLive_(rows) {
    return (rows || []).filter(function (r) { return r && Object.keys(r).some(function (k) { return k !== 'date' && downsideNum_(r[k]); }); });
  }

  function downsideCheck(entry, flowData, chartData) {
    var raw = entry && entry.series, series = raw ? { credit: downsideLive_(raw.credit), loan: downsideLive_(raw.loan), short: downsideLive_(raw.short), investor: downsideLive_(raw.investor) } : null;
    var daily = ((chartData && chartData.daily) || []).filter(function (d) { return d && downsideNum_(d.volume) > 0; }), shape = downsideShape_(daily), closes = daily.map(function (d) { return downsideNum_(d.close); }).filter(function (v) { return v > 0; });
    var priceChg = closes.length > DOWNSIDE_WINDOW ? downsidePct_(closes[closes.length - 1], closes[closes.length - 1 - DOWNSIDE_WINDOW]) : null;
    var steps = [];
    // 1 연료: 주가가 빠지는 동안 신용융자 잔고가 같이 정리됐는가
    var credit = series && downsideSpan_(series.credit, 'balance', DOWNSIDE_WINDOW);
    var creditRatio = series && series.credit && series.credit[0] ? downsideNum_(series.credit[0].ratio_pct) : null;
    var forced = entry && entry.credit && entry.credit.signal && entry.credit.signal.flag ? entry.credit.signal : null;
    if (!credit) steps.push({ key: 'credit', title: '빚투(신용융자) 잔고', state: 'none', text: '신용융자 정보가 없습니다. 신용거래가 막혀 있거나 잔고가 공개되지 않은 종목입니다.' });
    else {
      var cChg = downsidePct_(credit.now, credit.past), st, msg;
      if (forced) { st = 'ok'; msg = (forced.date || '최근') + ' 급락일에 신용잔고가 ' + Math.abs(forced.balance_change_pct).toFixed(1) + '% 급감했습니다. 반대매매 물량이 한 번 쏟아진 흔적입니다.'; }
      else if (priceChg != null && priceChg <= -5 && cChg > -3) { st = 'risk'; msg = '주가가 ' + priceChg.toFixed(1) + '% 빠지는 동안 신용잔고는 ' + (cChg > 0 ? '+' : '') + cChg.toFixed(1) + '%로 거의 그대로입니다. 더 빠지면 증권사가 강제로 팔아 버리는(반대매매) 물량이 남아 있습니다.'; }
      else if (cChg >= 5) { st = 'warn'; msg = '신용잔고가 ' + credit.days + '거래일 동안 +' + cChg.toFixed(1) + '% 늘었습니다. 빚을 낸 매수가 쌓이는 중입니다.'; }
      else if (cChg <= -10) { st = 'ok'; msg = '신용잔고가 ' + cChg.toFixed(1) + '% 줄어 빚을 낸 물량이 상당 부분 정리됐습니다.'; }
      else { st = 'mid'; msg = '신용잔고 변화(' + (cChg > 0 ? '+' : '') + cChg.toFixed(1) + '%)가 주가 흐름과 크게 어긋나지 않습니다.'; }
      steps.push({ key: 'credit', title: '빚투(신용융자) 잔고', state: st, text: msg, change: cChg,
        metric: (credit.now / 1e4).toFixed(1) + '만주' + (creditRatio != null ? ' · 잔고율 ' + creditRatio.toFixed(2) + '%' : ''),
        spark: series.credit.slice(0, 40).map(function (r) { return downsideNum_(r.balance); }).reverse() });
    }
    // 2 무기: 대차잔고(공매도용 차입)가 쌓이는가, 공매도 비중이 높은가
    var loan = series && downsideSpan_(series.loan, 'balance', DOWNSIDE_WINDOW);
    var shortRatios = series && series.short ? series.short.slice(0, DOWNSIDE_WINDOW).map(function (r) { return downsideNum_(r.ratio_pct); }).filter(function (v) { return v != null; }) : [];
    var shortAvg = shortRatios.length ? shortRatios.reduce(function (a, b) { return a + b; }, 0) / shortRatios.length : null;
    var latestFlow = flowData && flowData.daily && flowData.daily[0];
    var listed = latestFlow && downsideNum_(latestFlow.foreign_shares) > 0 && downsideNum_(latestFlow.foreign_ratio) > 0 ? latestFlow.foreign_shares / (latestFlow.foreign_ratio / 100) : null;
    if (!loan && shortAvg == null) steps.push({ key: 'loan', title: '공매도·대차잔고', state: 'none', text: '대차·공매도 정보가 없습니다. 공매도 대상이 아니거나 거래 내역이 없는 종목입니다.' });
    else {
      var lChg = loan ? downsidePct_(loan.now, loan.past) : null, st2, msg2;
      var shortText = shortAvg != null ? '최근 ' + shortRatios.length + '일 공매도 비중 평균 ' + shortAvg.toFixed(1) + '%' : '공매도 비중 정보 없음';
      if (lChg != null && lChg >= 5 && shortAvg != null && shortAvg >= 10) { st2 = 'risk'; msg2 = '대차잔고가 ' + loan.days + '거래일 동안 +' + lChg.toFixed(1) + '% 쌓였고 ' + shortText + '입니다. 주가 하락에 돈을 거는 물량이 늘고 있습니다.'; }
      else if (lChg != null && lChg <= -5) { st2 = 'ok'; msg2 = '대차잔고가 ' + lChg.toFixed(1) + '% 줄었습니다. 공매도한 사람이 주식을 되사서 갚는(숏커버링) 흐름입니다(' + shortText + ').'; }
      else if ((lChg != null && lChg >= 5) || (shortAvg != null && shortAvg >= 15)) { st2 = 'warn'; msg2 = (lChg != null ? '대차잔고 ' + (lChg > 0 ? '+' : '') + lChg.toFixed(1) + '%, ' : '') + shortText + '입니다. 하락에 거는 물량이 적지 않습니다.'; }
      else { st2 = 'mid'; msg2 = (lChg != null ? '대차잔고 ' + (lChg > 0 ? '+' : '') + lChg.toFixed(1) + '%, ' : '') + shortText + '로 하락에 거는 물량이 크게 늘지는 않았습니다.'; }
      steps.push({ key: 'loan', title: '공매도·대차잔고', state: st2, text: msg2, change: lChg,
        metric: loan ? (loan.now / 1e4).toFixed(0) + '만주' + (listed ? ' · 상장주식의 ' + (loan.now / listed * 100).toFixed(1) + '%' : '') : shortText,
        spark: loan ? series.loan.slice(0, 40).map(function (r) { return downsideNum_(r.balance); }).reverse() : null });
    }
    // 3 주체: 외국인이 팔고 개인이 받는가 (금액 백만원 → 억원)
    var inv = series && series.investor, fSum = downsideSum_(inv, 'foreign_mil', DOWNSIDE_WINDOW), iSum = downsideSum_(inv, 'ind_mil', DOWNSIDE_WINDOW), oSum = downsideSum_(inv, 'inst_mil', DOWNSIDE_WINDOW);
    var f5 = downsideSum_(inv, 'foreign_mil', 5), ratio = flowData && downsideSpan_(flowData.daily, 'foreign_ratio', DOWNSIDE_WINDOW);
    function eok(v) { return v == null ? '-' : (v > 0 ? '+' : v < 0 ? '-' : '') + Math.round(Math.abs(v) / 100).toLocaleString('ko-KR') + '억'; }
    if (fSum == null && !ratio) steps.push({ key: 'actor', title: '누가 팔고 누가 사나', state: 'none', text: '투자자별 매매 정보가 없습니다.' });
    else {
      var st3, msg3, money = '최근 ' + Math.min(DOWNSIDE_WINDOW, (inv || []).length) + '일 외국인 ' + eok(fSum) + ' · 개인 ' + eok(iSum) + ' · 기관 ' + eok(oSum);
      if (fSum != null && fSum < 0 && iSum != null && iSum > 0 && (priceChg == null || priceChg < 0)) { st3 = 'risk'; msg3 = '외국인이 판 물량을 개인이 받는 구도입니다. ' + money + '.'; }
      else if (f5 != null && f5 > 0 && fSum != null && fSum <= 0) { st3 = 'ok'; msg3 = '최근 5일 외국인이 순매수(' + eok(f5) + ')로 돌았습니다. ' + money + '.'; }
      else if (fSum != null && fSum < 0) { st3 = 'warn'; msg3 = '외국인 순매도가 이어지고 있습니다. ' + money + '.'; }
      else { st3 = fSum != null && fSum > 0 ? 'ok' : 'mid'; msg3 = money + '.'; }
      steps.push({ key: 'actor', title: '누가 팔고 누가 사나', state: st3, text: msg3, change: ratio ? ratio.now - ratio.past : null,
        metric: ratio ? '외국인 보유율 ' + ratio.now.toFixed(2) + '% (' + (ratio.now - ratio.past >= 0 ? '+' : '') + (ratio.now - ratio.past).toFixed(2) + '%p)' : '외국인 보유율 정보 없음',
        spark: ratio ? flowData.daily.slice(0, 40).map(function (r) { return downsideNum_(r.foreign_ratio); }).reverse() : null });
    }
    // 4 모양: 고점·저점이 함께 낮아지는가, 하락일 거래량이 큰가, 투매봉이 나왔는가
    if (!shape) steps.push({ key: 'shape', title: '차트 모양', state: 'none', text: '일봉이 25개 미만이라 모양을 판단할 수 없습니다.' });
    else {
      var heavyDown = shape.dnVol != null && shape.upVol != null && shape.dnVol > shape.upVol;
      var st4, msg4, parts = [];
      if (shape.lowerHigh) parts.push('고점이 낮아지고'); if (shape.lowerLow) parts.push('저점도 깨지고');
      if (heavyDown) parts.push('하락일 거래량이 상승일보다 많습니다');
      if (shape.climax) { st4 = 'ok'; msg4 = shape.climax + ' 대량거래와 긴 아래꼬리(투매를 받아낸 봉)가 나왔습니다. 바닥 확인 신호 후보입니다.'; }
      else if (shape.rebound) {
        var won = function (v) { return Math.round(v).toLocaleString('ko-KR'); };
        st4 = 'mid';
        msg4 = '저점(' + won(shape.rebound.low) + ')을 낮춘 뒤 직전 고점(' + won(shape.rebound.high) + ')을 넘는 반등이 나왔습니다. 하락 구조에서 벗어나려는 전환 시도입니다. '
          + (shape.rebound.holding ? '종가가 아직 그 고점 위에 있습니다. 다음 눌림에서 저점을 높이는지 확인하세요.' : '다만 종가가 다시 그 고점 아래로 내려왔습니다. 돌파가 유지되는지 확인이 필요합니다.');
      }
      else if (shape.lowerHigh && shape.lowerLow) { st4 = heavyDown ? 'risk' : 'warn'; msg4 = parts.join(', ') + '. 투매봉은 아직 없습니다.'; }
      else if (shape.lowerLow === false && shape.lowerHigh === false) { st4 = 'ok'; msg4 = '고점과 저점이 함께 높아지는 흐름입니다.'; }
      else { st4 = heavyDown ? 'warn' : 'mid'; msg4 = (parts.length ? parts.join(', ') + '. ' : '') + '하락 구조가 뚜렷하지 않습니다.'; }
      steps.push({ key: 'shape', title: '차트 모양', state: st4, text: msg4, change: priceChg,
        metric: '종가 ' + Math.round(shape.close).toLocaleString('ko-KR') + (priceChg != null ? ' (' + DOWNSIDE_WINDOW + '일 ' + (priceChg > 0 ? '+' : '') + priceChg.toFixed(1) + '%)' : ''),
        spark: closes.slice(-40) });
    }
    var byKey = {}; steps.forEach(function (s) { byKey[s.key] = s; });
    var flips = [
      { label: '신용잔고 급감', on: !!forced || (byKey.credit && byKey.credit.change != null && byKey.credit.change <= -10), known: byKey.credit.state !== 'none' },
      { label: '대차잔고 감소', on: byKey.loan.change != null && byKey.loan.change <= -5, known: byKey.loan.change != null },
      { label: '외국인 순매수 전환', on: f5 != null && f5 > 0, known: f5 != null },
      { label: '투매봉', on: !!(shape && shape.climax), known: !!shape }
    ];
    var known = steps.filter(function (s) { return s.state !== 'none'; }), risk = known.filter(function (s) { return s.state === 'risk'; }).length;
    var warn = known.filter(function (s) { return s.state === 'warn'; }).length, flipOn = flips.filter(function (f) { return f.on; }).length;
    var creditRisk = byKey.credit.state === 'risk', creditHot = creditRisk || byKey.credit.state === 'warn';
    var headline = !known.length ? '자료가 없어 판단할 수 없습니다'
      : known.length < 3 ? '자료가 부족해 일부만 판단했습니다'
      : risk >= 3 ? (creditRisk ? '반대매매 가능성이 매우 높습니다' : '추가 하락 가능성이 매우 높습니다')
      : risk + warn >= 2 && flipOn < 2 ? (creditHot ? '반대매매 가능성이 있습니다' : '추가 하락 가능성이 있습니다')
      : flipOn >= 2 ? '팔 물량이 정리되며 바닥을 다지고 있습니다'
      : '하락 위험이 크지 않습니다';
    var squeeze = downsideSqueeze_(series, loan, listed, shortAvg, closes, shape);
    var asOf = (series && series.credit && series.credit[0] && series.credit[0].date) || (series && series.loan && series.loan[0] && series.loan[0].date) || (shape && shape.date) || '';
    return { steps: steps, flips: flips, risk: risk, warn: warn, known: known.length, headline: headline, squeeze: squeeze, asOf: asOf, hasSeries: !!series };
  }

  function downsideSpark_(vals, state) {
    var pts = (vals || []).map(function (v, i) { return { i: i, v: v }; }).filter(function (p) { return p.v != null && Number.isFinite(p.v); });
    if (pts.length < 2) return '';
    var W = 120, H = 32, lo = Math.min.apply(null, pts.map(function (p) { return p.v; })), hi = Math.max.apply(null, pts.map(function (p) { return p.v; })), r = hi - lo || 1, n = vals.length - 1 || 1;
    var d = pts.map(function (p, k) { return (k ? 'L' : 'M') + (p.i / n * W).toFixed(1) + ' ' + (2 + (1 - (p.v - lo) / r) * (H - 4)).toFixed(1); }).join('');
    return '<svg class="ff-down-spark is-' + state + '" viewBox="0 0 ' + W + ' ' + H + '" preserveAspectRatio="none" aria-hidden="true"><path d="' + d + '"/></svg>';
  }

  function buildDownsideCard(entry, flowData, chartData) {
    var c = downsideCheck(entry, flowData, chartData);
    var label = { risk: '위험', warn: '주의', mid: '보통', ok: '완화', none: '정보 없음' };
    var lead = !c.known ? '신용·대차·공매도·투자자 자료를 받지 못했습니다. 잠시 후 다시 조회하거나 다른 종목에서 확인하세요.'
      : '4단계 중 ' + c.known + '개 판단 · 위험 ' + c.risk + ' · 주의 ' + c.warn + (c.known < 4 ? ' · 나머지는 자료 없음' : '');
    var cells = c.steps.map(function (s, i) {
      return '<div class="ff-down-step is-' + s.state + '"><div class="ff-down-step-head"><small>' + (i + 1) + ' ' + escapeHtml(s.title) + '</small><em class="ff-down-tag is-' + s.state + '">' + label[s.state] + '</em></div>'
        + (s.metric ? '<b class="ff-down-metric">' + escapeHtml(s.metric) + '</b>' : '')
        + (s.spark ? downsideSpark_(s.spark, s.state) : '')
        + '<p>' + escapeHtml(s.text) + '</p></div>';
    }).join('');
    var flips = c.flips.map(function (f) {
      return '<span class="ff-down-flip' + (f.on ? ' is-on' : '') + (f.known ? '' : ' is-unknown') + '">' + (f.known ? (f.on ? '✓ ' : '✕ ') : '? ') + escapeHtml(f.label) + '</span>';
    }).join('');
    return '<article class="ff-wide ff-wide--downside" data-story-number="02"><div class="ff-wide-grid is-downside">'
      + '<div class="ff-chart-reading"><small>반대매매·공매도 점검</small><strong class="ff-chart-headline">' + escapeHtml(c.headline) + '</strong>'
      + '<p>' + escapeHtml(lead) + '</p>'
      + '<div class="ff-down-flips" aria-label="바닥 전환 신호"><small>바닥 전환 신호</small>' + flips + '</div>'
      + '<div class="ff-down-squeeze is-' + c.squeeze.state + '"><small>숏스퀴즈' + (c.squeeze.level === 'none' ? ' · 판단 불가' : '') + '</small>'
      + '<div class="ff-sq-levels" role="list" aria-label="숏스퀴즈 단계">' + DOWNSIDE_SQ_LEVELS.map(function (lv) {
        var on = lv[0] === c.squeeze.level;
        return '<span role="listitem" class="ff-sq-level' + (on ? ' is-on is-' + c.squeeze.state : '') + '"' + (on ? ' aria-current="true"' : '') + '>' + lv[1] + '</span>';
      }).join('') + '</div>'
      + (c.squeeze.checks ? '<div class="ff-down-flips" aria-label="숏스퀴즈 판정 근거">' + c.squeeze.checks.map(function (f) {
        return '<span class="ff-down-flip' + (f.on ? ' is-on' : '') + (f.known ? '' : ' is-unknown') + '">' + (f.known ? (f.on ? '✓ ' : '✕ ') : '? ') + escapeHtml(f.label) + (f.value ? ' <em>' + escapeHtml(f.value) + '</em>' : '') + '</span>';
      }).join('') + '</div>' : '')
      + '<p>' + escapeHtml(c.squeeze.text) + '</p></div>'
      + '<small class="ff-chart-cloud-note">빚을 내 산 주식(신용)이 남은 채 주가가 더 빠지면 증권사가 강제로 팔아(반대매매) 하락이 커집니다. 공매도가 쌓이고 외국인이 판 물량을 개인이 받는 동안 고점·저점이 낮아지면 이런 일이 생기기 쉽습니다.</small></div>'
      + '<div class="ff-wide-body"><div class="ff-down-grid">' + cells + '</div></div></div>'
      + '<footer class="ff-wide-foot"><small>' + (c.asOf ? escapeHtml(c.asOf) + ' 기준 · ' : '') + '최근 ' + DOWNSIDE_WINDOW + '거래일 비교 · 키움 신용·대차·공매도·투자자 일별 · 관찰용이며 매수·매도 신호가 아닙니다. 반대매매 금액은 종목별로 공개되지 않습니다.</small></footer></article>';
  }

  function buildStockStoryHtml(st, wideHtml, wideCount, code, chartOnly) {
    var baseline = !!st.baselineOnly;
    var asOf = baseline ? '' : ((window.NineTime && window.NineTime.asOf(st.asOf)) || (st.asOf + ' 기준'));
    // UI policy only: do not delete generated story data or existing renderers.
    var visibleStories = chartOnly ? [] : (st.cards || []);
    var cards = visibleStories.map(function (c, i) { return buildStockStoryCard(c, i, wideCount); }).join('');
    var total = wideCount + visibleStories.length;
    // 여러 장이면 카드 왼쪽 아래에 점(현재 장)이 겹쳐 뜨므로 하단 글을 점 폭만큼 밀어 둔다.
    return '<div class="ff-wide-stage" data-wide-stage' + (total > 1 ? ' style="--ff-dots-w:' + (22 + 34 + (total - 1) * 14 + total * 6 + 14) + 'px"' : '') + '>'
      + '<div class="ff-wide-track" tabindex="0" role="region" aria-label="' + escapeAttr(st.name) + ' 스토리 카드">' + wideHtml + cards + '</div>'
      + (total > 1 ? '<button type="button" class="ff-story-nav is-prev" data-wide-prev aria-label="이전 카드">‹</button>'
        + '<button type="button" class="ff-story-nav is-next" data-wide-next aria-label="다음 카드">›</button>'
        + '<div class="ff-wide-dots" data-wide-dots><button type="button" class="ff-wide-pause" data-wide-pause aria-label="자동 넘김 일시정지"></button>' + Array.apply(null, Array(total)).map(function (_, i) { return '<button type="button" aria-label="' + (i + 1) + '번 카드"' + (i ? '' : ' class="is-on"') + '></button>'; }).join('') + '</div>' : '')
      + '</div>'
      + '<small class="ff-story-note">' + (chartOnly
        ? '조회된 일봉 기준 차트이며, 일목균형표 선행 구름대는 미래 주가 예측값이 아니다.'
        : baseline
          ? '판정·차트는 조회된 일봉 기준으로 계산한다. 심층 스토리 미제공은 매수·매도 신호가 아니다.'
          : '작성 시점 값이라 실시간으로 바뀌지 않는다(판정·차트 카드만 조회 데이터로 계산). 사라는 말도 팔라는 말도 아니다.') + '</small>';
  }

  // 자동 생성 종목은 종목별 파일(data/stories/<코드>.js)로 나눠 두고, 메인 파일의 색인(STOCK_STORY_INDEX)에 있을 때만 받는다.
  function ensureStoryPart(code) {
    var all = global.STOCK_STORIES || {};
    if (all[code] || !/^[0-9A-Z]{6}$/.test(code) || (global.STOCK_STORY_INDEX || []).indexOf(code) < 0) return Promise.resolve(all);
    return new Promise(function (resolve) {
      var script = document.createElement('script');
      script.src = STOCK_STORIES_JS.replace('stock-stories.js', 'stories/' + code + '.js');
      script.onload = script.onerror = function () { resolve(global.STOCK_STORIES || all); };
      document.head.appendChild(script);
    });
  }

  function loadStockStory(box, code, swingVm, chartData, stockName, downside) {
    var mount = box.querySelector('[data-ff-story]');
    if (!mount) return;
    Promise.all([loadChartCore().catch(function () { return null; }), ensureStockStories().then(function () { return ensureStoryPart(code); })]).then(function (parts) { return parts[1]; }).catch(function () { return {}; }).then(function (all) {
      var st = all && all[code];
      if (!box.contains(mount)) return; // 종목을 바꾼 뒤 도착한 응답은 버린다.
      // 판정 카드가 기존 2주 스윙 요약 박스를 대신하므로 같은 내용이 두 번 보이지 않게 박스는 숨긴다(DOM은 유지).
      var wide = '', count = 0;
      var chartCard = buildTrendChartCard(chartData);
      if (chartCard) { wide += chartCard; count++; }
      if (chartCard && downside) { wide += buildDownsideCard(downside.entry, downside.flow, chartData); count++; }
      // With chart available, display only the chart; preserve verdict in no-chart fallback.
      if (!chartCard && swingVm) { wide += buildVerdictCard(swingVm); count++; }
      if (!st && !count) return; // 일봉·스윙마저 없으면 빈 분석을 만들지 않는다.
      if (!st) st = { name: stockName || code, cards: [], baselineOnly: true };
      var swing = box.querySelector('.ff-swing-summary');
      if (swing && swingVm) swing.classList.add('is-in-story');
      mount.innerHTML = buildStockStoryHtml(st, wide, count, code, !!chartCard);
      mount.hidden = false;
      (global.SiteInteractionsReady || Promise.resolve(global.SiteInteractions)).then(function (module) {
        if (!module || !box.contains(mount)) return;
        var stage = mount.querySelector('[data-wide-stage]');
        if (!stage || !stage.querySelector('[data-wide-prev]')) return;
        // 모든 카드를 한 장씩 넘긴다. 이동·드래그는 공통 캐러셀, 아래 점은 현재 장 표시와 바로가기만 맡는다.
        module.carousel(stage, { track: '.ff-wide-track', card: '.ff-wide', previous: '[data-wide-prev]', next: '[data-wide-next]' });
        var wideTrack = stage.querySelector('.ff-wide-track'), dots = Array.prototype.slice.call(stage.querySelectorAll('[data-wide-dots] button:not([data-wide-pause])'));
        function wideStep() { var c = wideTrack.querySelector('.ff-wide'); return c ? c.getBoundingClientRect().width + (parseFloat(getComputedStyle(wideTrack).columnGap) || 0) : 1; }
        // 좁은 화면은 카드가 세로로 길어 높이가 크게 달라진다. 가장 긴 카드에 맞춰 늘어나지 않게
        // 띠 높이를 지금 보이는 카드 높이에 맞춘다(넓은 화면은 기존처럼 같은 높이로 맞춤).
        var narrow = global.matchMedia ? global.matchMedia('(max-width: 820px)') : null;
        function fitHeight(on) {
          if (!narrow || !narrow.matches) { wideTrack.style.height = ''; return; }
          var card = wideTrack.querySelectorAll('.ff-wide')[on];
          if (card) wideTrack.style.height = card.offsetHeight + 'px';
        }
        // 띠가 다시 보일 때 정렬·높이를 다시 재고 가장 가까운 카드에 맞춘다(외부에서 ff:shown 발행 시).
        stage.addEventListener('ff:shown', function () {
          alignBand();
          var on = Math.round(wideTrack.scrollLeft / wideStep());
          wideTrack.scrollLeft = wideStep() * on;
          fitHeight(on);
        });
        wideTrack.addEventListener('scroll', function () {
          var on = Math.round(wideTrack.scrollLeft / wideStep());
          dots.forEach(function (d, i) { d.classList.toggle('is-on', i === on); });
          fitHeight(on);
        }, { passive: true });
        fitHeight(0);
        global.addEventListener('resize', function () { if (document.body.contains(stage)) fitHeight(Math.round(wideTrack.scrollLeft / wideStep())); });
        dots.forEach(function (d, i) { d.addEventListener('click', function () { wideTrack.scrollTo({ left: wideStep() * i, behavior: 'smooth' }); }); });
        // 자동 넘김: 10초마다 다음 장(마지막 다음은 처음). 일시정지 버튼·마우스를 올림·키보드 포커스·움직임 줄이기 설정이면 멈춘다.
        // 띠 안의 글 좌우선을 페이지 본문(#foreign-flow)의 좌우선과 맞춘다. 띠 자체는 화면 끝까지, 글만 본문 폭.
        function alignBand() {
          var host = stage.parentElement, vw = document.documentElement.clientWidth;
          if (!host || !vw) return;
          var w = host.getBoundingClientRect().width;
          if (w > 0 && vw > w) stage.style.setProperty('--ff-band-side', Math.max(16, (vw - w) / 2) + 'px');
        }
        alignBand();
        global.addEventListener('resize', function () { if (document.body.contains(stage)) alignBand(); });
        var pauseBtn = stage.querySelector('[data-wide-pause]'), userPaused = !!(global.matchMedia && global.matchMedia('(prefers-reduced-motion: reduce)').matches), hold = false;
        function syncPause() { if (!pauseBtn) return; pauseBtn.classList.toggle('is-paused', userPaused); pauseBtn.setAttribute('aria-label', userPaused ? '자동 넘김 재생' : '자동 넘김 일시정지'); }
        if (pauseBtn) pauseBtn.addEventListener('click', function () { userPaused = !userPaused; syncPause(); });
        syncPause();
        ['mouseenter', 'focusin', 'pointerdown'].forEach(function (ev) { stage.addEventListener(ev, function () { hold = true; }); });
        ['mouseleave', 'focusout', 'pointerup'].forEach(function (ev) { stage.addEventListener(ev, function () { hold = false; }); });
        var autoTimer = setInterval(function () {
          if (!document.body.contains(stage)) { clearInterval(autoTimer); return; }
          // 띠가 숨겨져 있으면 넘기지 않는다 - 숨은 상태에선 카드 폭이 0이라 위치가 어긋난다.
          if (userPaused || hold || document.hidden || dots.length < 2 || !wideTrack.offsetWidth) return;
          var on = Math.round(wideTrack.scrollLeft / wideStep());
          wideTrack.scrollTo({ left: wideStep() * ((on + 1) % dots.length), behavior: 'smooth' });
        }, 10000);
      }).catch(function () {});
    }).catch(function () {});
  }

  function buildCompanyProfilePlaceholder(code) {
    if (!/^[0-9A-Z]{6}$/.test(String(code || ''))) return '';
    var url = 'https://navercomp.wisereport.co.kr/v2/company/c1010001.aspx?cmp_cd=' + code;
    return '<section class="ff-company-profile" aria-label="회사 소개">'
      + '<div class="ff-company-profile-head"><span>회사 소개</span><span class="ff-company-links"><a href="' + escapeAttr(url) + '" target="_blank" rel="noopener noreferrer" data-company-source>기업개요 보기 ↗</a></span></div>'
      + '<p data-company-summary>사업 소개를 불러오는 중이에요.</p>'
      + '<small data-company-meta>출처 · 네이버 증권 / WISEreport</small></section>';
  }

  function loadCompanyProfile(box, code) {
    var mount = box.querySelector('[data-company-summary]');
    if (!mount) return;
    function show(text) {
      if (!box.contains(mount)) return; // 종목을 바꾼 뒤 도착한 소개는 버린다.
      mount.textContent = text;
      var root = box.closest('#foreign-flow');
      if (root) syncSignalPanelHeight(root);
    }
    fetchCompanyProfile(code).then(function (data) {
      if (!box.contains(mount)) return;
      var meta = box.querySelector('[data-company-meta]');
      if (meta) meta.textContent = '출처 · 네이버 증권 / WISEreport' + (data.asOf ? ' · ' + ((window.NineTime && window.NineTime.asOf(data.asOf)) || (data.asOf + ' 기준')) : '');
      var link = box.querySelector('[data-company-source]');
      if (link && /^[0-9A-Z]{6}$/.test(String(data.sourceCode || ''))) {
        link.href = 'https://navercomp.wisereport.co.kr/v2/company/c1010001.aspx?cmp_cd=' + data.sourceCode;
      }
      // 공식 홈페이지(DART 기업개황). 자료가 없는 회사는 링크를 만들지 않는다.
      if (link && data.homepage && !box.querySelector('[data-company-homepage]')) {
        var home = document.createElement('a');
        home.href = data.homepage;
        home.target = '_blank';
        home.rel = 'noopener noreferrer';
        home.setAttribute('data-company-homepage', '');
        home.textContent = '홈페이지 ↗';
        link.parentNode.insertBefore(home, link);
      }
      show(data.available && data.summary ? data.summary
        : (data.industry ? '업종은 ' + data.industry + '입니다. ' : '') + '등록된 사업 소개가 없어요. 기업개요 보기에서 확인해주세요.');
    }).catch(function () {
      show('사업 소개를 불러오지 못했어요. 기업개요 보기에서 확인해주세요.');
    });
  }

  // ---- 렌더링 ----

  function renderResult(box, data, chartData, entry, quote, fundamentals, opinion, etfInfo, selectedIsEtf) {
    if (!chartData || chartData.error || !chartData.daily || chartData.daily.length < 2) {
      chartData = buildFlowChartFallback(data);
    }
    // 수급 API는 최신일 우선, 가격 차트는 과거일 우선이므로 차트 쪽에서 날짜로
    // 병합할 수 있도록 원자료를 별도 필드로 전달한다.
    chartData.flow = data.daily || [];
    var techScore = computeTechnicalScore(chartData);

    var latest = data.daily && data.daily[0]; // getForeignFlow는 최신일 우선(내림차순) 정렬
    var aptCurrentPrice = quote ? Number(quote.price) : (latest && latest.close);
    flowSrReferencePrice = Number.isFinite(Number(aptCurrentPrice)) ? Number(aptCurrentPrice) : null;
    var aptDaily = chartData && chartData.daily;
    var aptOpeningPrice = aptDaily && aptDaily.length ? Number(aptDaily[aptDaily.length - 1].open) : null;
    // quote(실시간, NXT 시간외 포함)가 있으면 그걸 헤더에 우선 쓰고, 실패 시에만 daily[0](정규장
    // 종가 고정)로 폴백한다. asOfLabel도 quote 성공 시 "시각"으로, 폴백 시 기존처럼 "날짜"로 보여준다.
    var priceHtml = '';
    var asOfLabel = data.as_of;
    if (quote) {
      priceHtml = ' <span class="ff-price ' + signClass(quote.changeRate) + '">' + Number(quote.price).toLocaleString()
        + '원 (' + (quote.changeRate >= 0 ? '+' : '') + quote.changeRate.toFixed(2) + '%)</span>';
      asOfLabel = quoteStatusLabel(quote);
    } else if (latest) {
      priceHtml = ' <span class="ff-price ' + signClass(latest.change_pct) + '">' + Number(latest.close).toLocaleString()
        + '원 (' + (latest.change_pct >= 0 ? '+' : '') + latest.change_pct.toFixed(2) + '%)</span>';
    }

    // 헤더(종목명/가격)를 맨 위에 두고 구분선으로 아래 요약 박스와 분리
    var html = '<div class="ff-header">' + stockIconHtml(data.code, 'ff-header-icon') + escapeHtml(data.name || data.code)
      + ' <span class="ff-code">(' + escapeHtml(data.code) + ')</span>'
      + priceHtml
      + ' <span class="ff-asof">' + escapeHtml(asOfLabel) + ' 기준</span>'
      // 2026-12-18 사용자: 종목분석 → 차트로 돌아가는 버튼(같은 종목의 /page/stock-search 작업 화면).
      + '<span class="ff-head-nav">' + LIST_BUTTON + '<a class="ff-back-chart" href="/page/stock?view=quote&code=' + encodeURIComponent(data.code) + '&name=' + encodeURIComponent(data.name || data.code) + '">차트로</a></span></div>'
      + '<div class="ff-divider"></div>';

    // 2026-12-20 사용자: 탭 줄을 '기업정보 / 수급 / 매물대 / 차트 …'로 쓰고, 탭 위에 늘어놓던
    // 스토리·기업개요·요약·투자의견과 펀더멘탈을 첫 탭 '기업정보' 하나로 묶는다(차트 화면 종목정보 서랍도 여기로 통합).
    activeView = 'company'; // 새 검색마다 기업정보 탭으로 리셋
    // 2026-12-20 사용자: 탭 줄을 요약 카드 띠(스토리·판정·반대매매 점검) 아래로 내린다 - 띠는 탭과 무관하게 항상 보인다.
    if (!selectedIsEtf) html += buildStockStoryPlaceholder(data.code);
    html += buildViewTabs(selectedIsEtf);
    html += '<div class="ff-view" id="ffViewCompany">';
    if (!selectedIsEtf) html += buildCompanyProfilePlaceholder(data.code);
    html += buildSummaryBox(data, entry, techScore, fundamentals, chartData);

    // 2026-08-23: "펀더멘탈 탭에 있으면 안되겠어, 요약에 넣어" 요청으로 여기(탭 밖,
    // 항상 노출되는 요약 영역)로 이동. 현재가는 헤더와 같은 기준(quote 우선, 없으면
    // 최신 종가)을 써서 괴리율이 헤더 가격과 어긋나 보이지 않게 한다.
    if (selectedIsEtf) {
      html += '<div class="ff-summary-card ff-etf-summary-card"><div class="ff-panel-title">ETF 상품 정보</div>'
        + buildEtfInfoBlock(data.name || data.code, data.code, etfInfo)
        + '</div>';
    } else {
      html += '<div class="ff-summary-card ff-opinion-summary-card"><div class="ff-panel-title">평균 투자의견 (최근 3개월)</div>'
        + buildInvestOpinionBlock(opinion, aptCurrentPrice, data.code)
        + '</div>';
    }

    html += '<div class="ff-company-fund" id="ffViewFundamentals"></div>';
    html += '</div>';

    html += '<div class="ff-view" id="ffViewFlow" hidden>';
    html += buildFlowCard(data);
    html += '<div class="ff-extra ff-members" data-ff-members hidden></div>';
    html += '<div class="ff-extra ff-broker-flow" data-ff-broker-flow hidden></div>';
    html += buildFlowExtraSections(entry, latest && latest.close);
    html += '</div>';
    html += '<div class="ff-view" id="ffViewApt" hidden>';
    html += buildAptCard();
    html += '</div>';
    html += '<div class="ff-view" id="ffViewChart" hidden>';
    html += buildChartSection(chartData, techScore);
    html += '</div>';
    html += '<div class="ff-view" id="ffViewMomentum" hidden></div>';
    html += '<div class="ff-view" id="ffViewDisclosure" hidden></div>';
    html += '<div class="ff-view" id="ffViewSim" hidden></div>';

    box.innerHTML = html;
    if (global.NineUI.chartOptions) global.NineUI.chartOptions(box);
    if (!selectedIsEtf) { loadCompanyProfile(box, data.code); loadStockStory(box, data.code, selectedIsEtf ? null : swingViewModel_(data, entry, techScore, fundamentals, chartData), chartData, data.name, { entry: entry, flow: data.flowUnavailable ? null : data }); }
    loadStockMembers_(box, data.code);
    var companyFund = box.querySelector('#ffViewFundamentals');
    if (companyFund) loadFundamentals(companyFund, data.code, data.name);

    // 캔들차트는 차트 탭이 처음 열릴 때 지연 렌더링한다(wireViewTabs) - hidden(display:none)
    // 컨테이너에 바로 그리면 TradingView Lightweight Charts가 크기를 0으로 잡아 빈 화면이 됨.

    wireChartHover(box.querySelector('.ff-chart-net'), data.daily, 'net');
    wireChartHover(box.querySelector('.ff-chart-ratio'), data.daily, 'ratio');
    wireFlowPeriod(box, data.code, data.name);
    wireViewTabs(box, data.code, data.name, chartData, aptCurrentPrice, data);
    wireMovingAverageToggle(box);
    wireIchimokuToggle(box, chartData);
    wireVolumeProfileToggle(box, chartData);
    wireWaveControls(box);
    wireSimplePriceGraph(box, chartData);
    wireAptTabs(box, chartData && chartData.daily, aptCurrentPrice, data.code, aptOpeningPrice);
    wireOpinionEvidence(box, data.code, data.name);
    startQuotePolling(box, data.code);
  }

  // 2026-07-28 사용자 리포트: 종목을 조회한 뒤 탭을 오래 열어두면 가격이 조회 시점에
  // 멈춘 채로 안 바뀜(예: 실제 -2%인데 화면엔 +5.99% 그대로) - 이 위젯이 검색 시 딱
  // 한 번만 fetch하고 자동 갱신을 전혀 안 했던 게 원인. 전체 리렌더 대신 헤더의
  // 가격/기준시각만 주기적으로 갱신한다(전체 리렌더는 스크롤 위치·차트 확대상태·열어둔
  // 탭 등을 리셋시켜 오히려 방해가 됨 - 수급/매물대/차트/펀더멘탈 값 자체는 검색 시점
  // 스냅샷 그대로 두는 게 사용자 경험상 낫다는 판단).
  var QUOTE_POLL_MS = 15000;
  var quotePollTimer = null;
  function stopQuotePolling() {
    if (quotePollTimer) { clearInterval(quotePollTimer); quotePollTimer = null; }
  }
  function startQuotePolling(box, code) {
    stopQuotePolling();
    quotePollTimer = setInterval(function () {
      // 2026-08-21 코드 감사: 백그라운드 탭에서도 15초마다 계속 폴링됐음 - 다른 실시간
      // 위젯(watchlist.js, home-widgets.js 등)과 동일하게 탭이 보일 때만 갱신.
      if (document.hidden) return;
      fetchLiveQuote(code, true).then(function (q) {
        if (!q) return;
        var header = box.querySelector('.ff-header');
        if (!header) { stopQuotePolling(); return; } // 다른 종목 재검색으로 이 헤더 자체가 사라짐
        var aptCard = box.querySelector('#ffAptCard');
        if (aptCard && typeof aptCard.__updateCurrentPrice === 'function') aptCard.__updateCurrentPrice(q.price);
        updateFlowSrReference(q.price);
        var priceEl = header.querySelector('.ff-price');
        var asofEl = header.querySelector('.ff-asof');
        if (!priceEl) return; // 최초 조회 때 시세를 아예 못 받아온 드문 경우 - 다음 tick 재시도
        priceEl.className = 'ff-price ' + signClass(q.changeRate);
        priceEl.textContent = Number(q.price).toLocaleString() + '원 (' + (q.changeRate >= 0 ? '+' : '') + q.changeRate.toFixed(2) + '%)';
        if (asofEl) asofEl.textContent = quoteStatusLabel(q);
      }).catch(function () {}); // 실패는 조용히 무시하고 다음 tick에 재시도
    }, QUOTE_POLL_MS);
  }

  // ---- 탭(수급 / 매물대 / 차트 / 펀더멘탈 / 모멘텀) ----
  // 2026-07-27: 매물대(아파트) 카드가 원래 "수급" 탭 안에 얹혀 있었는데, Ver.2 리디자인으로
  // 카드 자체가 옥상/사다리/로비/지하실까지 딸린 큰 위젯이 되면서 수급 탭이 너무 길어져
  // 별도 탭으로 분리(사용자 요청).

  // ---- 공시 탭 (2026-12-22): DART 종목별 최근 1년 공시, 탭을 처음 열 때만 /stock-disclosures 호출 ----
  var disclosureCache = {};
  var ownershipCache = {};
  var dilutionCache = {};
  var cashflowCache = {};
  var industryCompareCache = {};

  function fetchDartByStock(route, cache, code, timeoutMs) {
    if (cache[code]) return Promise.resolve(cache[code]);
    // 우선주는 보통주의 공시를 본다 - 회사 소개 자료의 기준 코드(sourceCode)를 우선 쓴다.
    return fetchCompanyProfile(code).then(function (p) { return p && p.sourceCode || code; }, function () { return code; })
      .then(function (baseCode) {
        return fetchJson(KIWOOM_VM_URL + '/' + route + '/' + encodeURIComponent(baseCode), timeoutMs || 20000);
      }).then(function (envelope) {
        var data = envelope && envelope.data ? envelope.data : envelope;
        cache[code] = data;
        return data;
      });
  }

  // 내부자·지분: 보유 보고이지 매매 내역이 아니라서 "매수/매도" 대신 "증가/감소"로 쓴다(stock_ownership.py).
  function formatShareChange(value) {
    if (value === null || value === undefined) return '-';
    return (value > 0 ? '+' : value < 0 ? '−' : '') + Math.abs(Math.round(value)).toLocaleString('ko-KR') + '주';
  }

  // 원문은 제목 바로 옆에 둔다(2026-12-30 사용자 지적: 줄 끝에 있어 제목과 멀었다).
  function discLink_(url) { return url ? ' <a href="' + escapeAttr(url) + '" target="_blank" rel="noopener noreferrer">원문 ↗</a>' : ''; }

  function ownershipRowHtml(item, title, sub, change) {
    var d = String(item.date).split('-');
    var url = safeExternalUrl(item.url);
    var tone = change > 0 ? ' is-up' : change < 0 ? ' is-down' : '';
    return '<div class="ff-disc-row">'
      + '<time datetime="' + escapeAttr(item.date) + '">' + escapeHtml(d[0].slice(2)) + '.' + escapeHtml(d[1]) + '.' + escapeHtml(d[2]) + '</time>'
      + '<div class="ff-disc-body"><strong>' + escapeHtml(title) + ' <b class="ff-own-change' + tone + '">' + escapeHtml(formatShareChange(change)) + '</b>' + discLink_(url) + '</strong>'
      + (sub ? '<span>' + escapeHtml(sub) + '</span>' : '') + '</div>'
      + '</div>';
  }

  function buildOwnershipHtml(data, shown) {
    var major = data && data.major || [];
    var execs = data && data.executives || [];
    var summary = data && data.summary || {};
    if (!major.length && !execs.length) {
      return '<div class="ff-hint">' + escapeHtml(data && data.reason || '최근 1년 지분 보고가 없습니다.') + '</div>';
    }
    var limit = shown || 20;
    var html = '<div class="ff-disc-year">5% 이상 보유자</div>';
    html += major.length ? major.map(function (item) {
      var ratio = item.ratio === null ? '' : '보유 ' + item.ratio.toFixed(2) + '%'
        + (item.ratioChange ? ' (' + (item.ratioChange > 0 ? '+' : '') + item.ratioChange.toFixed(2) + '%p)' : '');
      return ownershipRowHtml(item, item.holder, [ratio, item.reason].filter(Boolean).join(' · '), item.sharesChange);
    }).join('') : '<div class="ff-hint">최근 1년 대량보유 보고가 없습니다.</div>';
    html += '<div class="ff-disc-year">임원·주요주주</div>';
    if (execs.length) {
      html += '<div class="ff-own-summary">최근 1년 보유 증가 ' + Number(summary.increased || 0) + '명 · 감소 ' + Number(summary.decreased || 0)
        + '명</div>';
      html += execs.slice(0, limit).map(function (item) {
        var sub = [item.role, item.shares === null ? '' : '보유 ' + Math.round(item.shares).toLocaleString('ko-KR') + '주'].filter(Boolean).join(' · ');
        return ownershipRowHtml(item, item.holder, sub, item.sharesChange);
      }).join('');
      if (execs.length > limit) {
        html += '<button type="button" class="ui-btn ff-disc-more" data-more="' + (limit + 40) + '">더 보기 (' + (execs.length - limit) + '건)</button>';
      }
    } else {
      html += '<div class="ff-hint">최근 1년 증감 보고가 없습니다.</div>';
    }
    return '<div class="ff-disc-list">' + html + '</div>'
      + '<div class="ff-footnote">' + escapeHtml(data.basisNote || '') + '</div>';
  }

  function buildDisclosureHtml(data, shown) {
    var items = data && data.items || [];
    if (!items.length) {
      return '<div class="ff-hint">' + escapeHtml(data && data.reason || '최근 1년 공시가 없습니다.') + '</div>';
    }
    var limit = shown || 40, html = '', year = '';
    items.slice(0, limit).forEach(function (item) {
      var y = String(item.date).slice(0, 4);
      if (y !== year) { year = y; html += '<div class="ff-disc-year">' + escapeHtml(y) + '년</div>'; }
      var d = String(item.date).split('-');
      var url = safeExternalUrl(item.url);
      html += '<div class="ff-disc-row">'
        + '<time datetime="' + escapeAttr(item.date) + '">' + Number(d[1]) + '월 ' + Number(d[2]) + '일</time>'
        + '<div class="ff-disc-body"><strong>' + escapeHtml(item.title) + (item.corrected ? ' <em>정정</em>' : '') + discLink_(url) + '</strong>'
        + (item.detail ? '<span>' + escapeHtml(item.detail) + '</span>' : '') + '</div>'
        + '</div>';
    });
    if (items.length > limit) {
      html += '<button type="button" class="ui-btn ff-disc-more" data-more="' + (limit + 40) + '">더 보기 (' + (items.length - limit) + '건)</button>';
    }
    return '<div class="ff-disc-list">' + html + '</div>'
      + '<div class="ff-footnote">' + escapeHtml(data.basisNote || '') + (data.truncated ? ' 최근 300건까지만 표시합니다.' : '') + '</div>';
  }

  // 잠재 물량(2026-12-27): 아직 주식으로 바뀌지 않은 전환사채·신주인수권부사채(stock_dilution.py).
  function wideTableHtml_(heads, rows) {
    // 다섯 칸 미만은 휴대폰 폭에 그대로 들어가므로 가로로 밀지 않게 한다.
    return '<div class="ff-fund-table-wrap' + (heads.length < 5 ? ' is-compact' : '') + '"><table class="ff-fund-table"><thead><tr>'
      + heads.map(function (h) { return '<th>' + h + '</th>'; }).join('') + '</tr></thead><tbody>' + rows.join('') + '</tbody></table></div>';
  }

  function fundGridHtml_(cells) {
    return '<div class="ff-fund-grid">' + cells.map(function (c) {
      return '<div class="ff-fund-cell"><span class="ff-fund-label">' + escapeHtml(c[0]) + '</span><span class="ff-fund-val">' + escapeHtml(c[1]) + '</span></div>';
    }).join('') + '</div>';
  }

  function dottedDate_(value) { return value ? String(value).slice(2).replace(/-/g, '.') : '-'; }
  function sharesText_(value) { return value == null ? '-' : Math.round(value).toLocaleString('ko-KR') + '주'; }

  function buildDilutionHtml(data, currentPrice) {
    var reportUrl = safeExternalUrl(data && data.reportUrl);
    var reportLink = reportUrl ? ' <a class="ff-opinion-source-link" href="' + escapeAttr(reportUrl) + '" target="_blank" rel="noopener noreferrer">정기보고서 원문 ↗</a>' : '';
    if (!data || !data.available) {
      return '<div class="ff-hint">' + escapeHtml(data && data.reason || '잠재 물량을 확인하지 못했습니다.') + reportLink + '</div>';
    }
    var basis = String(data.basisDate || '').replace(/-/g, '.');
    var excluded = data.excludedSubsidiary ? ' 자회사가 자기 주식을 주는 사채 ' + data.excludedSubsidiary + '건은 이 종목 주식이 늘지 않아 뺐습니다.' : '';
    var items = data.items || [];
    var html;
    if (!items.length) {
      html = '<div class="ff-hint">' + escapeHtml(basis) + ' 기준으로 주식으로 바뀔 수 있는 전환사채·신주인수권부사채가 없습니다.</div>';
    } else {
      html = fundGridHtml_([
        ['늘어날 수 있는 주식', sharesText_(data.totalShares)],
        ['발행주식 대비', fmtPct(data.totalRatio)],
        ['지금 바꿀 수 있는 주식', sharesText_(data.convertibleShares)],
        ['남은 금액', data.totalAmount == null ? '-' : fmtWonAmount(data.totalAmount)]
      ]) + '<div class="ff-dilution-table">' + wideTableHtml_(['구분', '바꾸는 가격', '현재가와 비교', '늘어날 주식', '발행주식 대비', '남은 금액', '바꿀 수 있는 기간'], items.map(function (item) {
        var gap = currentPrice > 0 && item.price > 0 ? (currentPrice / item.price - 1) * 100 : null;
        var gapText = gap == null ? '-' : Math.abs(gap) < 0.05 ? '현재가와 같음' : '현재가가 ' + Math.abs(gap).toFixed(1) + '% ' + (gap > 0 ? '높음' : '낮음');
        var name = (item.type === 'BW' ? '신주인수권' : '전환사채') + (item.round ? ' ' + item.round + '회' : '');
        return '<tr><td>' + escapeHtml(name) + (item.status === 'decided' ? ' <em class="ff-dilution-new">발행 결정</em>' : '') + '</td>'
          + '<td>' + escapeHtml(fmtWon(item.price)) + '</td>'
          + '<td>' + escapeHtml(gapText) + '</td>'
          + '<td>' + escapeHtml(sharesText_(item.shares)) + '</td>'
          + '<td>' + escapeHtml(fmtPct(item.ratio)) + '</td>'
          + '<td>' + escapeHtml(item.amount == null ? '-' : fmtWonAmount(item.amount)) + '</td>'
          + '<td>' + escapeHtml(dottedDate_(item.startDate) + ' ~ ' + dottedDate_(item.endDate || item.maturityDate)) + '</td></tr>';
      })) + '</div>'
        + '<div class="ff-hint ff-note">현재가가 바꾸는 가격보다 높으면 주식으로 바꿔 팔 이유가 커집니다. 실제로 바꿀지, 언제 팔지는 사채를 가진 쪽이 정합니다.</div>';
    }
    var events = data.events || [];
    if (events.length) {
      html += '<div class="ff-disc-year">' + escapeHtml(basis) + ' 이후 전환·가격조정 공시</div>'
        + '<div class="ff-hint ff-note">아래 공시 때문에 위 수량이 달라졌을 수 있습니다.</div>'
        + events.slice(0, 10).map(function (item) {
          var url = safeExternalUrl(item.url);
          var d = String(item.date).split('-');
          return '<div class="ff-disc-row"><time datetime="' + escapeAttr(item.date) + '">' + Number(d[1]) + '월 ' + Number(d[2]) + '일</time>'
            + '<div class="ff-disc-body"><strong>' + escapeHtml(item.title) + discLink_(url) + '</strong></div></div>';
        }).join('');
    }
    return '<div class="ff-disc-list">' + html + '</div>'
      + '<div class="ff-footnote">' + escapeHtml(basis + ' 정기보고서의 미상환 사채 표 기준입니다.' + excluded + ' 전환우선주·주식매수선택권·교환사채는 포함하지 않습니다.'
        + (items.length && data.issuedPeriod && data.issuedPeriod !== data.reportPeriod ? ' 발행주식 수는 ' + data.issuedPeriod + ' 보고서 값입니다.' : '')) + reportLink + '</div>';
  }

  // 공시 탭 안의 목록(공시 / 내부자·지분 / 잠재 물량)을 같은 로더로 채운다. 뒤의 둘은 버튼을 처음 누를 때만 부른다.
  function loadDisclosureList(mount, fetcher, build, firstCount, loadingText, errorText) {
    mount.dataset.loaded = '1';
    mount.innerHTML = '<div class="ff-hint">' + loadingText + '</div>';
    fetcher().then(function (data) {
      if (!document.body.contains(mount)) return;
      function paint(shown) {
        mount.innerHTML = build(data, shown);
        var more = mount.querySelector('.ff-disc-more');
        if (more) more.addEventListener('click', function () { paint(Number(more.getAttribute('data-more'))); });
      }
      paint(firstCount);
    }).catch(function () {
      if (!document.body.contains(mount)) return;
      mount.innerHTML = '<div class="ff-hint">' + errorText + '</div>';
      delete mount.dataset.loaded;
    });
  }

  function loadDisclosures(mount, code, currentPrice) {
    // 우선주는 보통주의 사채를 보므로 우선주 가격과 비교하지 않는다.
    var price = String(code).slice(-1) === '0' ? Number(currentPrice) : null;
    var panes = {
      list: { label: '공시 목록', count: 40, route: 'stock-disclosures', cache: disclosureCache, build: buildDisclosureHtml, noun: '공시를' },
      own: { label: '내부자·지분', count: 20, route: 'stock-ownership', cache: ownershipCache, build: buildOwnershipHtml, noun: '지분 보고를' },
      dilution: { label: '잠재 물량', count: 0, route: 'stock-dilution', cache: dilutionCache, noun: '잠재 물량을', timeoutMs: 45000,
        build: function (data) { return buildDilutionHtml(data, price); } }
    };
    var keys = Object.keys(panes);
    mount.innerHTML = '<div class="ff-disc-switch">' + keys.map(function (key) {
      return '<button type="button" class="ui-btn ui-btn-tab' + (key === 'list' ? ' active' : '') + '" data-disc="' + key + '">' + panes[key].label + '</button>';
    }).join('') + '</div>' + keys.map(function (key) {
      return '<div data-disc-pane="' + key + '"' + (key === 'list' ? '' : ' hidden') + '></div>';
    }).join('');
    var buttons = mount.querySelectorAll('[data-disc]');
    function show(active) {
      keys.forEach(function (key) {
        var pane = mount.querySelector('[data-disc-pane="' + key + '"]');
        pane.hidden = key !== active;
        if (key !== active || pane.dataset.loaded) return;
        var spec = panes[key];
        loadDisclosureList(pane, function () { return fetchDartByStock(spec.route, spec.cache, code, spec.timeoutMs); },
          spec.build, spec.count, spec.noun + ' 불러오는 중...', spec.noun + ' 불러오지 못했습니다. 버튼을 다시 눌러 주세요.');
      });
    }
    buttons.forEach(function (btn) {
      btn.addEventListener('click', function () {
        buttons.forEach(function (b) { b.classList.toggle('active', b === btn); });
        show(btn.getAttribute('data-disc'));
      });
    });
    show('list');
  }

  function buildViewTabs(isEtf) {
    return '<div class="ff-view-tabs">'
      + '<button type="button" class="ui-btn ui-btn-tab ff-view-tab active" data-view="company">기업정보</button>'
      + '<button type="button" class="ui-btn ui-btn-tab ff-view-tab" data-view="flow">수급</button>'
      + '<button type="button" class="ui-btn ui-btn-tab ff-view-tab" data-view="apt">매물대</button>'
      + '<button type="button" class="ui-btn ui-btn-tab ff-view-tab" data-view="chart">차트</button>'
      + '<button type="button" class="ui-btn ui-btn-tab ff-view-tab" data-view="momentum">모멘텀</button>'
      + (isEtf ? '' : '<button type="button" class="ui-btn ui-btn-tab ff-view-tab" data-view="disclosure">공시</button>')
      + '<button type="button" class="ui-btn ui-btn-tab ff-view-tab" data-view="sim">과거 시뮬레이션</button>'
      + '</div>';
  }

  function wireViewTabs(box, code, name, chartData, currentPrice, flowData) {
    var tabs = box.querySelectorAll('.ff-view-tab');
    var flowBox = box.querySelector('#ffViewFlow');
    var aptBox = box.querySelector('#ffViewApt');
    var chartBox = box.querySelector('#ffViewChart');
    var companyBox = box.querySelector('#ffViewCompany');
    var momentumBox = box.querySelector('#ffViewMomentum');
    var discBox = box.querySelector('#ffViewDisclosure');
    var simBox = box.querySelector('#ffViewSim');
    tabs.forEach(function (btn) {
      btn.addEventListener('click', function () {
        var view = btn.getAttribute('data-view');
        if (view === activeView) return;
        activeView = view;
        tabs.forEach(function (b) { b.classList.toggle('active', b === btn); });
        if (companyBox) companyBox.hidden = view !== 'company';
        if (flowBox) flowBox.hidden = view !== 'flow';
        if (view === 'flow' && flowBox && !flowBox.dataset.brokerLoaded) {
          flowBox.dataset.brokerLoaded = '1';
          loadBrokerFlow_(flowBox, code);
          loadInvestorDaily_(flowBox, code, flowData);
        }
        if (aptBox) aptBox.hidden = view !== 'apt';
        if (chartBox) chartBox.hidden = view !== 'chart';
        if (momentumBox) momentumBox.hidden = view !== 'momentum';
        if (discBox) discBox.hidden = view !== 'disclosure';
        if (view === 'disclosure' && discBox && !discBox.dataset.loaded) {
          discBox.dataset.loaded = '1';
          loadDisclosures(discBox, code, currentPrice);
        }
        if (simBox) simBox.hidden = view !== 'sim';
        if (view === 'momentum' && momentumBox && !momentumBox.dataset.loaded) {
          momentumBox.dataset.loaded = '1';
          loadNewsMomentum(momentumBox, code, name);
        }
        // 매물대 탭은 hidden(display:none) 상태에서 진입 애니메이션(class 토글)이 이미
        // 끝나버려 처음 열 때 정지 상태로 보이므로, 탭을 열 때마다 다시 재생한다.
        if (view === 'apt' && aptBox) {
          var aptCard = aptBox.querySelector('#ffAptCard');
          if (aptCard) playAptEntrance(aptCard);
        }
        // 차트 탭은 처음 열릴 때만 렌더링(hidden 상태에서 그리면 크기 0으로 잡히는 문제 방지)
        if (view === 'chart' && chartBox && !chartBox.dataset.rendered) {
          chartBox.dataset.rendered = '1';
          var lwContainer = chartBox.querySelector('#ffLwChart');
          if (lwContainer) renderLwChart(lwContainer, chartData, code, flowSrReferencePrice || currentPrice);
        }
        // 과거 시뮬레이션 탭도 처음 열릴 때만 만든다(수급/펀더멘탈처럼 항상 켜둘 필요는 없음).
        if (view === 'sim' && simBox && !simBox.dataset.loaded) {
          simBox.dataset.loaded = '1';
          simBox.innerHTML = buildSimulationCard(chartData);
          wireSimulation(simBox, chartData);
        }
      });
    });
  }

  // 2026-07-19: 종합점수(computeFundamentalScore)가 이 데이터를 필요로 해서 "펀더멘탈" 탭을
  // 열 때만 부르던 걸 종목 조회 시점에 항상 먼저 불러오도록 분리(캐싱은 그대로 재사용).
  function fetchFundamentals(code, name) {
    if (fundamentalsCache[code]) return Promise.resolve(fundamentalsCache[code]);
    if (fundamentalsInflight[code]) return fundamentalsInflight[code];
    var p = fetchJson(GAS_TICKER_URL + '?action=fundamentals&code=' + encodeURIComponent(code))
      .then(function (res) {
        delete fundamentalsInflight[code];
        if (global.NineAPI && global.NineAPI.reportedValuation) res = global.NineAPI.reportedValuation(res);
        fundamentalsCache[code] = res;
        return res;
      })
      .catch(function (err) {
        delete fundamentalsInflight[code];
        throw err;
      });
    fundamentalsInflight[code] = p;
    return p;
  }

  // 2026-08-23 신설 - 토스증권의 "최근 3개월 애널리스트 평균 투자의견"을 참고한 국내
  // 전용 카드(해외 종목은 KIS에 대응 API가 없어 미지원, 사용자 확인). VM이 KIS 리포트를
  // 이미 매수/중립/매도로 집계해서 내려주므로(invest_opinion.py) 프론트는 그대로 표시만
  // 한다. 실패해도 펀더멘탈 탭의 나머지 섹션은 정상 표시돼야 하므로 항상 null로 대체.
  function fetchInvestOpinion(code) {
    if (investOpinionCache[code]) return Promise.resolve(investOpinionCache[code]);
    if (investOpinionInflight[code]) return investOpinionInflight[code];
    var p = fetchJson(KIWOOM_VM_URL + '/invest-opinion/' + encodeURIComponent(code))
      .then(function (envelope) {
        delete investOpinionInflight[code];
        var data = envelope && envelope.data ? envelope.data : envelope;
        investOpinionCache[code] = data;
        return data;
      })
      .catch(function (err) {
        delete investOpinionInflight[code];
        throw err;
      });
    investOpinionInflight[code] = p;
    return p;
  }

  function fetchBrokerTargets(code, name) {
    var key = code + ':' + name;
    if (researchReportsCache[key]) return Promise.resolve(researchReportsCache[key]);
    if (researchReportsInflight[key]) return researchReportsInflight[key];
    var p = fetchJson(KIWOOM_VM_URL + '/broker-targets/' + encodeURIComponent(code) + '?name=' + encodeURIComponent(name), 20000)
      .then(function (envelope) {
        delete researchReportsInflight[key];
        var data = envelope && envelope.data ? envelope.data : envelope;
        researchReportsCache[key] = data;
        return data;
      })
      .catch(function (err) {
        delete researchReportsInflight[key];
        throw err;
      });
    researchReportsInflight[key] = p;
    return p;
  }

  function fetchEtfInfo(code) {
    if (etfInfoCache[code]) return Promise.resolve(etfInfoCache[code]);
    if (etfInfoInflight[code]) return etfInfoInflight[code];
    var p = fetchJson(KIWOOM_VM_URL + '/etf-components/' + encodeURIComponent(code))
      .then(function (envelope) {
        delete etfInfoInflight[code];
        var data = envelope && envelope.data ? envelope.data : envelope;
        etfInfoCache[code] = data;
        return data;
      })
      .catch(function (err) {
        delete etfInfoInflight[code];
        throw err;
      });
    etfInfoInflight[code] = p;
    return p;
  }

  // 뉴스·검색 관심도 모멘텀은 배치가 별도 news_momentum.db에 미리 계산한 결과만 읽는다.
  // 사용자 탭 진입 시 네이버 뉴스/DataLab API를 직접 호출하지 않는다.
  function fetchNewsMomentum(code) {
    if (newsMomentumCache[code]) return Promise.resolve(newsMomentumCache[code]);
    if (newsMomentumInflight[code]) return newsMomentumInflight[code];
    var p = fetchJson(KIWOOM_VM_URL + '/news-momentum/' + encodeURIComponent(code))
      .then(function (res) {
        delete newsMomentumInflight[code];
        var data = res && res.data ? res.data : res;
        newsMomentumCache[code] = data || { stockCode: code, topics: [] };
        return newsMomentumCache[code];
      })
      .catch(function (err) {
        delete newsMomentumInflight[code];
        throw err;
      });
    newsMomentumInflight[code] = p;
    return p;
  }

  function safeExternalUrl(value) {
    return /^https?:\/\//i.test(value || '') ? value : '';
  }

  function momentumStatusLabel(status) {
    if (status === 'active') return '활성';
    if (status === 'cooling') return '관심 둔화';
    return '종료';
  }

  function momentumSentimentLabel(sentiment) {
    if (sentiment === 'positive') return '긍정';
    if (sentiment === 'negative') return '부정';
    return '중립';
  }

  function momentumChangeStatusLabel(status) {
    if (status === 'new') return '신규';
    if (status === 'expanding') return '확산';
    if (status === 'declining') return '감소';
    if (status === 'persistent') return '지속';
    return '데이터 없음';
  }

  function momentumChangeDescription(status) {
    if (status === 'new') return '최근 7일에 새로 등장했습니다.';
    if (status === 'expanding') return '최근 뉴스가 이전 기간보다 증가하고 있습니다.';
    if (status === 'declining') return '최근 뉴스가 이전 기간보다 감소하고 있습니다.';
    if (status === 'persistent') return '이전 기간과 비슷한 수준을 유지하고 있습니다.';
    return '기간 비교 데이터가 없습니다.';
  }

  function momentumAgeLabel(lastSeenAt) {
    if (!lastSeenAt) return '-';
    var seen = new Date(lastSeenAt + 'T00:00:00');
    var age = Math.max(0, Math.floor((Date.now() - seen.getTime()) / 86400000));
    return age === 0 ? '오늘' : 'D-' + age;
  }

  function momentumTrendBars(daily) {
    var points = (daily || []).filter(function (row) { return row.search_interest != null; }).slice(-14);
    if (!points.length) return '<div class="ff-momentum-no-trend">검색 관심도 데이터 부족</div>';
    var max = Math.max.apply(null, points.map(function (row) { return Number(row.search_interest) || 0; })) || 1;
    var xy = points.map(function (row, i) {
      return { x: points.length > 1 ? i / (points.length - 1) * 100 : 50, y: 44 - (Number(row.search_interest) || 0) / max * 40, row: row };
    });
    return '<div class="ff-momentum-trend" aria-label="최근 검색 관심도">'
      + '<svg viewBox="0 0 100 48" preserveAspectRatio="none" aria-hidden="true"><polyline points="'
      + xy.map(function (p) { return p.x.toFixed(2) + ',' + p.y.toFixed(2); }).join(' ') + '"/></svg>'
      + xy.map(function (p) {
        return '<i style="left:' + p.x.toFixed(2) + '%;top:' + p.y.toFixed(1) + 'px" title="' + escapeAttr(p.row.date + ' · ' + Number(p.row.search_interest).toFixed(1)) + '"></i>';
      }).join('')
      + '</div>';
  }

  function buildNewsMomentumPanel(data, stockName) {
    var topics = (data && data.topics) || [];
    var coverage = data && data.coverage;
    var coverageText = coverage
      ? '데이터 기준일 ' + escapeHtml(data.dataAsOf || coverage.actualEndDate || '-')
        + ' · 최근 ' + Number(coverage.backfillDays || 30) + '일 뉴스 백필 '
        + (coverage.backfillComplete ? '완료' : '부분')
        + ' (' + escapeHtml(coverage.actualStartDate || '-') + ' ~ '
        + escapeHtml(coverage.actualEndDate || '-') + ')'
      : '데이터 기준일 준비 중 · 최근 30일 뉴스 백필 여부 확인 중';
    var intro = '<div class="ff-momentum-intro"><b>이슈·재료 지속성 분석</b>'
      + '<span>가격 변동이 아니라 뉴스 반복성·최근성·통합검색 관심도를 배치 집계한 결과입니다.</span>'
      + '<span class="ff-momentum-coverage">' + coverageText + (global.NineUI && global.NineUI.sourceNote ? ' · ' + escapeHtml(global.NineUI.sourceNote('naver')) : '') + '</span></div>';
    if (!topics.length) {
      // 2026-08-02: 예전에는 "수집 대상이 아직 아님"과 "수집했지만 반복 이슈가 없음"이
      // 같은 문구로 나와서, 사용자 눈에는 모멘텀 탭이 그냥 안 나오는 것처럼 보였다.
      // 배치 진행 상태(coverage 유무)로 실제 이유를 구분해 표시한다.
      var emptyTitle, emptyDesc;
      if (data && data.enabled === false) {
        emptyTitle = '모멘텀 수집이 일시 중지됨';
        emptyDesc = '서버에서 뉴스·검색 관심도 수집을 잠시 꺼둔 상태입니다. 다시 켜지면 자동으로 표시됩니다.';
      } else if (!coverage) {
        emptyTitle = escapeHtml(stockName) + ' 뉴스 수집 대기 중';
        emptyDesc = '전 종목을 순서대로 수집하고 있어 아직 이 종목 차례가 오지 않았습니다. 수집이 끝나면 자동으로 표시됩니다.';
      } else {
        emptyTitle = escapeHtml(stockName) + ' 반복 이슈 없음';
        emptyDesc = '최근 30일 뉴스를 수집했지만 서로 다른 기사에서 2회 이상 반복된 이슈가 없습니다.';
      }
      return intro + '<div class="ff-momentum-empty"><b>' + emptyTitle + '</b>'
        + '<span>' + escapeHtml(emptyDesc) + '</span></div>';
    }
    var cards = topics.map(function (topic) {
      var sentiment = topic.sentiment || 'neutral';
      var sentimentCounts = topic.sentimentCounts;
      var sentimentCountsText = sentimentCounts
        ? '긍정 ' + Number(sentimentCounts.positive).toLocaleString() + '건 · 중립 '
          + Number(sentimentCounts.neutral).toLocaleString() + '건 · 부정 '
          + Number(sentimentCounts.negative).toLocaleString() + '건'
        : '감성 데이터 없음';
      var sentimentExtra = sentimentCounts
        ? '순감성 ' + (Number(topic.netSentiment) > 0 ? '+' : '') + Number(topic.netSentiment).toLocaleString()
          + ' · 부정 비중 ' + (Number(topic.negativeShare || 0) * 100).toFixed(1) + '%'
        : '분류 가능한 기사 집계 전';
      var recent7dCount = topic.recent7dCount == null ? topic.count7d : topic.recent7dCount;
      var previous7dCount = topic.previous7dCount;
      var changeStatus = topic.momentumStatus;
      var changeRateText = topic.changeRate == null
        ? (changeStatus === 'new' ? '이전 기간 0건' : '변화율 데이터 없음')
        : '변화율 ' + (Number(topic.changeRate) >= 0 ? '+' : '') + Number(topic.changeRate).toFixed(1) + '%';
      var recentComparisonText = previous7dCount == null
        ? '기간별 뉴스 데이터 없음'
        : '최근 7일 ' + Number(recent7dCount || 0).toLocaleString() + '건 · 이전 7일 '
          + Number(previous7dCount).toLocaleString() + '건';
      var latestInterest = topic.latestSearchInterest == null
        ? '데이터 부족' : Number(topic.latestSearchInterest).toFixed(1);
      var interestChange = topic.searchInterestChange;
      var interestChangeText = interestChange == null
        ? '비교 데이터 없음'
        : '7일 평균 대비 ' + (interestChange >= 0 ? '+' : '') + Number(interestChange).toFixed(1);
      var urls = (topic.representativeUrls || []).map(function (url, index) {
        var safe = safeExternalUrl(url);
        return safe ? '<a href="' + escapeAttr(safe) + '" target="_blank" rel="noopener">대표 기사 ' + (index + 1) + '</a>' : '';
      }).join('');
      return '<article class="ff-momentum-card">'
        + '<div class="ff-momentum-card-head"><h4>' + escapeHtml(topic.topicName) + '</h4>'
        + '<span class="ff-momentum-status status-' + escapeAttr(topic.status) + '">' + momentumStatusLabel(topic.status) + '</span>'
        + '<span class="ff-momentum-sentiment sentiment-' + escapeAttr(sentiment) + '">' + momentumSentimentLabel(sentiment) + '</span></div>'
        + '<div class="ff-momentum-metrics">'
        + '<div class="ff-momentum-metric ff-momentum-sentiment-metric"><span>뉴스 방향성</span>'
        + '<b class="sentiment-' + escapeAttr(sentiment) + '">' + momentumSentimentLabel(sentiment) + '</b>'
        + '<small>' + escapeHtml(sentimentCountsText) + '</small><small>' + escapeHtml(sentimentExtra) + '</small>'
        + '<small>※ 뉴스 제목 기준 자동 분류</small></div>'
        + '<div class="ff-momentum-metric ff-momentum-change-metric"><span>모멘텀 상태</span>'
        + '<b class="ff-momentum-change status-' + escapeAttr(changeStatus || 'unknown') + '">'
        + momentumChangeStatusLabel(changeStatus) + '</b><small>' + escapeHtml(recentComparisonText) + '</small>'
        + '<small>' + escapeHtml(changeRateText) + ' · ' + escapeHtml(momentumChangeDescription(changeStatus)) + '</small></div>'
        + '<div class="ff-momentum-metric"><span>검색 관심도</span><b>' + latestInterest + '</b>'
        + '<small>' + escapeHtml(interestChangeText) + '</small></div>'
        + '<div class="ff-momentum-metric"><span>뉴스 반복·최근성</span>'
        + '<b>30일 ' + Number(topic.count30d || 0).toLocaleString() + '건</b>'
        + '<small>' + escapeHtml(momentumAgeLabel(topic.lastSeenAt)) + ' · ' + escapeHtml(topic.lastSeenAt || '-') + '</small></div>'
        + '</div>'
        + momentumTrendBars(topic.daily)
        + '<div class="ff-momentum-keywords">' + (topic.keywords || []).slice(0, 4).map(function (keyword) {
          return '<span>' + escapeHtml(keyword) + '</span>';
        }).join('') + '</div>'
        + (urls ? '<div class="ff-momentum-links">' + urls + '</div>' : '')
        + '</article>';
    }).join('');
    return intro + '<div class="ff-momentum-list">' + cards + '</div>';
  }

  function momentumCloudHtml(data, name) {
    var cloud = data && data.keywordCloud;
    var intro = '<div class="ff-momentum-intro"><b>' + escapeHtml(name || data.stockName || '') + ' 뉴스 핵심어</b>'
      + '<span>글자 크기 = 해당 핵심어를 다룬 중복 제거 기사 수 · 호재·악재 점수가 아닙니다.</span></div>';
    if (!cloud || cloud.version !== 2 || cloud.expired) {
      return intro + '<div class="ff-momentum-empty"><b>' + (data && data.enabled === false ? '모멘텀 수집이 일시 중지됨' : '관련 기사 재집계 대기 중')
        + '</b><span>기업 관련성을 다시 확인한 뉴스부터 표시합니다. 이전 방식의 집계를 핵심어로 대신 표시하지 않습니다.</span></div>';
    }
    var coverage = data.coverage || {};
    return intro + '<div class="ff-cloud-controls" role="group" aria-label="뉴스 핵심어 기간">'
      + '<button type="button" data-cloud-days="7" aria-pressed="true">최근 7일</button><button type="button" data-cloud-days="30" aria-pressed="false">최근 30일</button></div>'
      + '<p class="ff-cloud-meta">자료: NAVER 뉴스 검색 · 기준일 ' + escapeHtml(cloud.dataAsOf) + (cloud.stale ? ' · 갱신 지연' : '')
      + ' · 수집 범위 ' + escapeHtml(coverage.actualStartDate || '—') + ' ~ ' + escapeHtml(coverage.actualEndDate || '—')
      + (coverage.backfillComplete ? ' · 기간 수집 완료' : ' · 부분 수집') + '</p>'
      + '<p class="ff-cloud-count" aria-live="polite"></p><div class="ff-wordcloud news-keyword-cloud" aria-label="뉴스 핵심어 워드클라우드"></div>'
      + '<details class="ff-cloud-all"><summary>전체 핵심어·기사 수</summary><div></div></details>'
      + '<section class="ff-cloud-evidence" aria-label="핵심어 근거 기사"><h4>핵심어를 선택하면 근거 기사를 표시합니다</h4><div></div></section>'
      + '<details class="ff-cloud-interest"><summary>이슈별 검색 관심도 (보조)</summary><div></div></details>'
      + '<p class="ff-cloud-note">이메일·URL·기자 서명을 제외하고 제목에 기업명·별칭이 직접 언급된 기사만 집계했습니다. 핵심어는 기사 제목에서 추출하며 같은 기사는 핵심어마다 한 번만 셉니다. 동일 제목·URL은 중복 제거합니다. 최소 2건 반복된 상위 40개 핵심어와 최근 20일 이내의 대표 기사 최대 5건을 제공합니다. 전체 기사나 전체 시장의 언급량을 뜻하지 않습니다.</p>';
  }

  function wireMomentumCloud(box, data) {
    var cloud = data && data.keywordCloud;
    if (!cloud || cloud.version !== 2 || cloud.expired || !box.querySelector('.ff-wordcloud')) return;
    if (!global.NineKeywordCloud) {
      global.NineUI.loadKeywordCloud().then(function () { if (box.isConnected) wireMomentumCloud(box, data); }).catch(function () { box.querySelector('.ff-cloud-count').textContent = '핵심어 화면을 불러오지 못했습니다. 탭을 다시 열어 주세요.'; });
      return;
    }
    global.NineUI.loadKeywordCloud().catch(function () {});
    var days = '7', selected = '', sizeObserver;
    var area = box.querySelector('.ff-wordcloud');
    function evidence(word) {
      selected = word.text;
      box.querySelector('.ff-cloud-evidence h4').textContent = word.text + ' · ' + word.count + '건';
      var refs = (word.articles || []).filter(function (a) { return safeExternalUrl(a.url); });
      box.querySelector('.ff-cloud-evidence div').innerHTML = refs.length ? '<ul>' + refs.map(function (a) {
        return '<li><a href="' + escapeAttr(safeExternalUrl(a.url)) + '" target="_blank" rel="noopener noreferrer">' + escapeHtml(a.title) + '</a><small>' + escapeHtml(a.date) + '</small></li>';
      }).join('') + '</ul>' : '<p>보관 기간 안의 대표 기사 링크가 없습니다. 집계 건수와 제공 링크 수는 다를 수 있습니다.</p>';
      area.querySelectorAll('button').forEach(function (b) { b.setAttribute('aria-pressed', String(b.dataset.word === selected)); });
    }
    function wordButton(word) {
      var b = document.createElement('button'); b.type = 'button'; b.textContent = word.text;
      b.dataset.word = word.text; b.setAttribute('aria-label', word.text + ' ' + word.count + '건, 근거 기사 보기');
      b.setAttribute('aria-pressed', String(selected === word.text)); b.title = word.text + ' · ' + word.count + '건';
      b.onclick = function () { evidence(word); }; return b;
    }
    function layout() {
      if (!box.isConnected || !area.isConnected) { if (sizeObserver) sizeObserver.disconnect(); return; }
      var windowData = (cloud.windows || {})[days] || {keywords:[],articleCount:0};
      var words = windowData.keywords || [], width = area.clientWidth;
      if (!width) return;
      area.replaceChildren();
      box.querySelector('.ff-cloud-count').textContent = '최근 ' + days + '일 · 관련 기사 ' + windowData.articleCount + '건 · 반복 핵심어 ' + words.length + '개';
      var all = box.querySelector('.ff-cloud-all div'); all.replaceChildren();
      if (!words.length) { area.textContent = '관련 기사에서 2건 이상 반복된 핵심어가 없습니다.'; return; }
      words.forEach(function (word) {
        var entry = wordButton(word); entry.textContent += ' · ' + word.count; all.appendChild(entry);
      });
      global.NineKeywordCloud.layout(area, words, wordButton);
    }
    box.querySelectorAll('[data-cloud-days]').forEach(function (button) { button.onclick = function () {
      days = button.dataset.cloudDays; selected = '';
      box.querySelectorAll('[data-cloud-days]').forEach(function (b) { b.setAttribute('aria-pressed', String(b === button)); });
      layout(); box.querySelector('.ff-cloud-evidence h4').textContent = '핵심어를 선택하면 근거 기사를 표시합니다'; box.querySelector('.ff-cloud-evidence div').replaceChildren();
    }; });
    var verified = cloud.verifiedTopicNames || [];
    var interests = (data.topics || []).filter(function (t) { return verified.indexOf(t.topicName) !== -1 && t.latestSearchInterest != null; });
    box.querySelector('.ff-cloud-interest div').innerHTML = interests.length ? '<ul>' + interests.map(function (t) {
      return '<li>' + escapeHtml(t.topicName) + ': ' + Number(t.latestSearchInterest).toFixed(1) + '</li>';
    }).join('') + '</ul><p>기존 DataLab 조회 묶음의 최고 검색량=100인 상대지수입니다. 이슈 간 절대 검색량 비교나 뉴스 방향성 판단에 쓰지 않습니다.</p>' : '<p>관련 이슈의 검색 관심도 자료가 없습니다.</p>';
    layout();
    if (global.ResizeObserver) { var lastWidth = area.clientWidth; sizeObserver = new ResizeObserver(function () { if (lastWidth !== area.clientWidth) { lastWidth = area.clientWidth; layout(); } }); sizeObserver.observe(area); }
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(layout);
  }

  function loadNewsMomentum(box, code, name) {
    box.innerHTML = '<div class="ff-loading"><svg class="ff-spinner" viewBox="0 0 120 40" xmlns="http://www.w3.org/2000/svg" aria-hidden="true"><polyline pathLength="100" points="0,20 24,20 30,6 36,34 42,20 50,20 55,2 60,38 65,20 120,20"/></svg><div>뉴스·검색 관심도 모멘텀을 불러오는 중...</div></div>';
    // 테스트 페이지에서 외부 VM 호출 없이 고정 데이터를 주입할 수 있도록 공개 API를 경유한다.
    var api = global.ForeignFlow && global.ForeignFlow.fetchNewsMomentum
      ? global.ForeignFlow.fetchNewsMomentum : fetchNewsMomentum;
    api(code).then(function (data) {
      // 조회는 됐는데 그리다가 실패한 경우와 조회 자체가 실패한 경우를 구분해 안내한다.
      try {
        box.innerHTML = momentumCloudHtml(data, name);
        wireMomentumCloud(box, data);
      } catch (err) {
        box.innerHTML = '<div class="ff-error">모멘텀 데이터를 표시하지 못했어요. 응답 형식이 예상과 달라 화면을 그릴 수 없습니다.</div>';
      }
    }).catch(function () {
      box.innerHTML = '<div class="ff-error">모멘텀 데이터를 불러오지 못했어요. 잠시 후 다시 시도해주세요.</div>';
      delete box.dataset.loaded;
    });
  }

  // 2026-07-28: js/stock-news.js의 "종목분석 요약" 패널이 쓰는 경량 API - #foreign-flow
  // 위젯 전체(검색창/투자시그널 리스트/차트)를 초기화하지 않고, 종합점수 8개 컴포넌트만
  // 계산해 데이터로 돌려준다. 점수 공식은 buildSummaryBox(이 파일)와 완전히 동일한 함수를
  // 그대로 호출하므로 두 화면의 등급이 어긋나지 않는다 - 종목뉴스 쪽에서 점수를 별도로
  // 다시 계산하지 말 것. 가격추세는 이 패널에서만 쓰는 8번째 항목이라 종합점수(computeVerdict)
  // 계산에는 포함하지 않는다(그 공식은 VM의 invest_signal.py와 공유되는 계약이라 항목 수를
  // 바꾸면 daily_scan 배치와 어긋남 - CLAUDE.md 기타 규칙 참고).
  function fetchAnalysisSummary(code, name) {
    var chartPromise = fetchFlowChart(code).catch(function () { return null; });
    var investorFlowPromise = fetchInvestorFlowLive(code, name).catch(function () { return null; });
    var fundamentalsPromise = fetchFundamentals(code, name).catch(function () { return null; });

    return Promise.all([fetchFlow(code, name), chartPromise, investorFlowPromise, fundamentalsPromise])
      .then(function (results) {
        var data = results[0];
        if (!data || data.error || !data.daily || !data.daily.length) return null;
        var chartData = results[1];
        var entry = results[2];
        var fundamentals = results[3];

        var techScore = computeTechnicalScore(chartData);
        var momentum = computeMomentumScore(chartData);
        var flowScore = computeFlowScore(data);
        var foreignInstScore = computeForeignInstScore(data);
        var shortP = entry && entry.short && entry.short.pressure;
        var shortScore = shortP ? shortP.score : null;
        var pension = entry && entry.pension;
        var pensionScore = pension ? computePensionScore(pension) : null;
        var creditP = entry && entry.credit;
        var creditScore = computeCreditScore(creditP);
        var fundamentalScore = computeFundamentalScore(fundamentals);

        return {
          code: data.code,
          name: data.name || name,
          items: [
            { key: 'flow', label: '단기 수급강도', score: flowScore, desc: flowScoreInterpText(data) },
            { key: 'foreignInst', label: '외국인·기관', score: foreignInstScore, desc: foreignInstDescText(data) },
            { key: 'tech', label: '기술적 점수', score: techScore ? techScore.score : null, desc: techInterpText(techScore) },
            { key: 'short', label: '공매도 압박', score: shortScore, desc: shortInterpText(entry && entry.short, entry && entry.loan) },
            { key: 'pension', label: '연기금', score: pensionScore, desc: pensionInterpText(pension).text },
            { key: 'credit', label: '반대매매', score: creditScore, desc: (creditP && creditP.signal) ? creditP.signal.text : '신용융자 데이터가 없는 종목입니다.' },
            { key: 'fundamental', label: '펀더멘탈', score: fundamentalScore, desc: fundamentalInterpText(fundamentals) },
            { key: 'momentum', label: '가격추세', score: momentum ? momentum.score : null, desc: momentumInterpText(momentum) }
          ]
        };
      });
  }

  // investorFlowCache와 동일한 패턴: 종목코드별로 캐싱해 탭 재전환 시 재호출하지 않는다.
  // renderResult 시점에 fetchFundamentals가 이미 불러둬서(위 함수) 보통은 캐시 히트로
  // 즉시 렌더링되고, 실패했을 때만 여기서 다시 시도한다.
  // 2026-08-02: 캐시 히트 경로는 동기 실행이라 buildFundamentalsPanel이 예외를 던지면
  // box.innerHTML이 아예 설정되지 않아 탭이 빈 화면으로 남았다(응답 구조가 조금만 달라도
  // 사용자 눈에는 "펀더멘탈이 안 나온다"로 보임). 두 경로 모두 렌더 실패를 잡아 안내한다.
  function renderFundamentalsPanel(box, res, name) {
    try {
      box.innerHTML = buildFundamentalsPanel(res, name);
      loadValuationChart_(box, res);
      loadIndustryCompare_(box, res);
      loadCashflow_(box, res);
    } catch (err) {
      box.innerHTML = '<div class="ff-error">펀더멘탈 데이터를 표시하지 못했어요. 응답 형식이 예상과 달라 화면을 그릴 수 없습니다.</div>';
    }
  }

  function loadFundamentals(box, code, name) {
    if (fundamentalsCache[code]) {
      renderFundamentalsPanel(box, fundamentalsCache[code], name);
      return;
    }
    box.innerHTML = '<div class="ff-loading"><svg class="ff-spinner" viewBox="0 0 120 40" xmlns="http://www.w3.org/2000/svg" aria-hidden="true"><polyline pathLength="100" points="0,20 24,20 30,6 36,34 42,20 50,20 55,2 60,38 65,20 120,20"/></svg><div>펀더멘탈 데이터를 불러오는 중...</div></div>';
    fetchFundamentals(code, name).then(function (res) {
      renderFundamentalsPanel(box, res, name);
    }).catch(function () {
      box.innerHTML = '<div class="ff-error">펀더멘탈 데이터를 불러오지 못했어요. 잠시 후 다시 시도해주세요.</div>';
    });
  }

  function fmtEokWon(eok) {
    if (eok == null || isNaN(eok)) return '-';
    if (Math.abs(eok) >= 10000) return (eok / 10000).toLocaleString('ko-KR', { maximumFractionDigits: 1 }) + '조원';
    return global.NineUI.number(eok, {round:true}) + '억원';
  }
  function fmtThousandShares(v) {
    if (v == null || isNaN(v)) return '-';
    return Math.round(v * 1000).toLocaleString('ko-KR') + '주';
  }
  // fundamentals.py는 원 단위(정수)로 내려온다.
  function fmtWonAmount(v) {
    if (v == null || isNaN(v)) return '-';
    return fmtEokWon(v / 1e8);
  }

  function buildFundamentalsPanel(res, name) {
    var valuation = res && res.valuation;
    var fundamentals = res && res.fundamentals;
    var annual = fundamentals && fundamentals.annual;
    var quarter = fundamentals && fundamentals.latest_quarter;
    var ytd = quarter && quarter.ytd && quarter.ytd.through_quarter >= 1
      && quarter.ytd.through_quarter <= 3 ? quarter.ytd : null;

    var valuationHint = valuation
      ? ''
      : '<div class="ff-hint">실시간 밸류에이션(PER·PBR·EPS)은 현재 시세 응답이 없어 표시하지 않습니다. 아래 연간 실적은 별도로 표시됩니다.</div>';

    // 2026-07-20: 제목이 "기업 개요 · 업종"이었는데 실제로 보여주는 건 시가총액/발행주식수
    // 등 밸류에이션 숫자뿐이라 사용자가 "이게 왜 업종이야, 시가총액이잖아"라고 지적함(사업을
    // 설명하는 텍스트 데이터소스 자체가 없어 "기업개요"는 애초에 구현된 적이 없음, 아래
    // buildSectorTags 참고) - 실제 내용과 맞게 제목을 바꿈.
    // 2026-07-20(2차): "코스피 3대장"이 업종으로 뜨는 게 어색하다는 지적을 계기로, 업종/테마를
    // 아예 분리해서 보여주도록 확장(buildSectorTags 참고) - 제목도 그에 맞게 갱신.
    var html = '<div class="ff-fund-section">'
      + '<div class="ff-fund-title">업종 · 테마 · 시가총액</div>'
      + (valuation ? buildOverviewGrid(valuation) : valuationHint)
      + buildSectorTags(res && res.code)
      // 2026-12-29 사용자 요청: 따로 있던 '같은 업종 비교' 카드를 이 카드 안으로 합친다.
      + (annual && annual.years && annual.years.length ? '<div class="ff-industry-compare" data-ff-industry-compare hidden></div>' : '')
      + '</div>';

    // annual은 있는데 years 배열이 비었거나 없는 응답도 "데이터 없음"으로 다룬다
    // (예전에는 여기서 예외가 나면서 탭 전체가 빈 화면이 됐다).
    var hasAnnualYears = !!(annual && annual.years && annual.years.length);
    html += '<div class="ff-fund-section">'
      + '<div class="ff-fund-title">재무 (최근 5년 + 올해 누적)</div>'
      + ((hasAnnualYears || ytd) ? buildAnnualTable(annual || { years: [] }, ytd)
          + (hasAnnualYears ? buildAnnualCharts(annual) : '')
          : '<div class="ff-hint">' + escapeHtml(name || '') + '은(는) 재무 데이터가 없는 종목입니다(공시 미제출 또는 아직 배치 스캔 전).</div>')
      + '</div>';

    html += '<div class="ff-fund-section">'
      + '<div class="ff-fund-title">성장성 (5년 CAGR)</div>'
      + (hasAnnualYears ? buildGrowthGrid(annual) : '<div class="ff-hint">재무 데이터가 없어 성장성을 계산할 수 없습니다.</div>')
      + '</div>';

    html += '<div class="ff-fund-section">'
      + '<div class="ff-fund-title">최근 실적</div>'
      + (quarter ? buildQuarterBlock(quarter, fundamentals) : '<div class="ff-hint">최근 분기 실적 데이터가 없습니다.</div>')
      + '</div>';

    html += '<div class="ff-fund-section">'
      + '<div class="ff-fund-title">투자지표</div>'
      + '<div data-ff-valuation-chart></div>'
      + (valuation ? '<div data-ff-valuation-grid>' + buildValuationGrid(valuation, quarter) + '</div>' : '<div class="ff-hint">실시간 PER·PBR·EPS 데이터가 없습니다. 재무 실적 기준 지표는 위 연간 실적을 확인해주세요.</div>')
      + '</div>';

    if (hasAnnualYears) {
      html += '<div class="ff-fund-section"><div class="ff-fund-title">배당 (최근 3년)</div>' + buildDividendBlock_(fundamentals.dividend, valuation) + '</div>'
        + '<div class="ff-fund-section" data-ff-cashflow hidden></div>';
    }

    html += '<div class="ff-footnote">재무 데이터와 밸류에이션은 참고용이며, 투자판단 및 그에 따른 책임은 본인에게 있습니다.</div>';

    return html;
  }

  // ---- 같은 업종 비교 · 배당 · 현금흐름 (2026-12-27) ----
  function buildDividendBlock_(dividend, valuation) {
    var years = (dividend && dividend.years || []).filter(function (y) { return y.cashDividendPerShare != null || y.payoutRatioPct != null; });
    if (!years.length) return '<div class="ff-hint">최근 3년 사업보고서에 현금배당 내역이 없습니다.</div>';
    var latest = years[0];
    var shares = valuation && Number(valuation.listed_shares_thousand) * 1000;
    var price = shares > 0 && valuation.market_cap_eok > 0 ? valuation.market_cap_eok * 1e8 / shares : null;
    var now = price && latest.cashDividendPerShare > 0 ? latest.cashDividendPerShare / price * 100 : null;
    return (now == null ? '' : fundGridHtml_([['지금 주가로 계산한 배당률', fmtPct(now)], [latest.year + '년 주당 배당금', fmtWon(latest.cashDividendPerShare)]]))
      + '<div class="ff-dilution-table">' + wideTableHtml_(['연도', '주당 배당금', '배당률(공시)', '순이익 중 배당 비율'], years.map(function (y) {
        return '<tr><td>' + y.year + '</td><td>' + escapeHtml(y.cashDividendPerShare == null ? '-' : fmtWon(y.cashDividendPerShare)) + '</td><td>'
          + fmtPct(y.dividendYieldPct) + '</td><td>' + fmtPct(y.payoutRatioPct) + '</td></tr>';
      })) + '</div><div class="ff-hint ff-note">보통주 현금배당이며 사업보고서 기준입니다. 지금 주가로 계산한 배당률은 ' + latest.year + '년 배당금이 그대로 유지된다고 본 값입니다.</div>';
  }

  function periodLabel_(year, quarter) {
    return year + '년' + (quarter >= 4 ? '' : quarter === 1 ? ' 1분기' : ' 1~' + quarter + '분기');
  }

  // 연간 실적과 같은 선 그래프를 쓴다. 네 칸의 눈금을 같게 두어 순이익과 실제 현금의 크기를 바로 견준다.
  function buildCashflowCharts_(rows, hasYtd) {
    var series = [['순이익', function (r) { return r.net; }], ['영업으로 번 현금', function (r) { return r.v.operating; }],
      ['설비투자', function (r) { return r.v.capex; }], ['남는 현금', function (r) { return r.v.free; }]].map(function (s) {
      return { title: s[0], items: rows.map(function (r) { var v = s[1](r); return { label: r.label.slice(2) + "'", value: v == null ? null : v }; }) };
    }).filter(function (s) { return s.items.filter(function (it) { return it.value != null; }).length >= 2; });
    if (!series.length) return '';
    var all = [0];
    series.forEach(function (s) { s.items.forEach(function (it) { if (it.value != null) all.push(it.value); }); });
    var range = { max: Math.max.apply(null, all), min: Math.min.apply(null, all) };
    return '<div class="ff-fund-charts ff-cash-charts">' + series.map(function (s) {
      return '<div class="ff-chart-block"><div class="ff-chart-title">' + s.title + '</div>' + svgTrendChart(s.items, 'var(--num-up, #C8372D)', 'var(--num-down, #1261C4)', false, 260, range) + '</div>';
    }).join('') + '</div><div class="ff-hint ff-note">그래프는 모두 같은 눈금입니다. 0보다 크면 빨강, 작으면 파랑입니다.' + (hasYtd ? ' 올해는 1년이 다 차지 않아 표에만 넣었습니다.' : '') + '</div>';
  }

  function buildCashflowHtml_(data, annual, incomeYtd) {
    var net = {};
    (annual && annual.years || []).forEach(function (y) { net[y.year] = y.net_income; });
    var years = data.years || [];
    var rows = years.map(function (y) { return { label: String(y.year), net: net[y.year], v: y }; });
    var ytd = data.ytd;
    var charts = buildCashflowCharts_(rows, !!ytd);
    if (ytd) rows.push({ label: periodLabel_(ytd.year, ytd.through_quarter) + ' 누적', v: ytd,
      net: incomeYtd && incomeYtd.year === ytd.year && incomeYtd.through_quarter === ytd.through_quarter ? incomeYtd.net_income : null });
    function money(v) { return '<td' + (v < 0 ? ' class="ff-sell"' : '') + '>' + fmtWonAmount(v) + '</td>'; }
    var plus = years.filter(function (y) { return y.operating > 0; }).length;
    var last = years[years.length - 1];
    var read = years.length ? '최근 ' + years.length + '년 중 ' + plus + '년은 영업으로 현금을 벌었습니다.' : '';
    if (last && net[last.year] > 0 && last.operating < 0) read += ' ' + last.year + '년은 순이익이 흑자인데 영업으로는 현금이 빠져나갔습니다.';
    else if (last && net[last.year] < 0 && last.operating > 0) read += ' ' + last.year + '년은 순이익이 적자지만 영업으로는 현금이 들어왔습니다.';
    return '<div class="ff-fund-title">현금흐름</div>'
      + (read ? '<p class="ff-cash-read">' + escapeHtml(read) + '</p>' : '')
      + charts
      + wideTableHtml_(['연도', '순이익', '영업으로 번 현금', '설비투자', '남는 현금'], rows.map(function (r) {
        return '<tr><td>' + escapeHtml(r.label) + '</td>' + money(r.net) + money(r.v.operating) + money(r.v.capex) + money(r.v.free) + '</tr>';
      }))
      + '<div class="ff-hint ff-note">DART 현금흐름표 기준입니다. 남는 현금은 영업으로 번 현금에서 설비투자(유형자산 취득)를 뺀 값입니다. 금융회사는 업종 특성상 뜻이 다릅니다.</div>';
  }

  function loadCashflow_(box, res) {
    var mount = box.querySelector('[data-ff-cashflow]');
    if (!mount || !res || !res.code) return;
    fetchDartByStock('stock-cashflow', cashflowCache, res.code, 45000).then(function (data) {
      if (!data || !data.available || !document.body.contains(mount)) return;
      var f = res.fundamentals || {};
      mount.innerHTML = buildCashflowHtml_(data, f.annual, f.latest_quarter && f.latest_quarter.ytd);
      mount.hidden = false;
    }).catch(function () {
      if (!document.body.contains(mount)) return;
      mount.innerHTML = '<div class="ff-fund-title">현금흐름</div><div class="ff-hint">현금흐름을 불러오지 못했습니다. 잠시 후 다시 조회해 주세요.</div>';
      mount.hidden = false;
    });
  }

  function industryMetricText_(row, key) {
    if (key === 'per' || key === 'pbr') return row[key] == null ? (key === 'per' && row.loss ? '적자' : '-') : row[key].toFixed(key === 'per' ? 1 : 2) + '배';
    if (key === 'profitGrowth' && row[key] == null) return row.turnaround ? '흑자 전환' : row.profitLoss ? '적자' : '-';
    return key === 'margin' ? fmtPct(row[key]) : fmtSignedPct(row[key]);
  }

  // PER 가로 막대: 낮은 순서, 적자는 막대 없이 맨 아래. 지나치게 높은 값이 나머지를 눌러 버리면 막대만 끊고 숫자는 그대로 쓴다.
  function buildPeerPerChart_(data) {
    var peers = data.peers || [];
    var bars = peers.filter(function (p) { return p.per > 0; }).sort(function (a, b) { return a.per - b.per; });
    if (bars.length < 2) return '';
    var metric = (data.metrics || []).filter(function (m) { return m.key === 'per'; })[0] || {};
    var median = metric.median > 0 ? metric.median : null;
    var top = bars[bars.length - 1].per;
    var limit = (median || bars[Math.floor((bars.length - 1) / 2)].per) * 4;
    var cut = top > limit;
    var scale = cut ? limit : top;
    function pct(v) { return (Math.min(v, scale) / scale * 100).toFixed(1) + '%'; }
    var rows = bars.concat(peers.filter(function (p) { return !(p.per > 0) && p.loss; })).map(function (p) {
      var mine = p.code === data.code;
      return '<div class="ff-per-row' + (mine ? ' is-own' : '') + '" title="' + escapeAttr(p.name + ' · PER ' + industryMetricText_(p, 'per') + ' · 시가총액 ' + fmtWonAmount(p.marketCap)) + '">'
        + '<span class="ff-per-name">' + escapeHtml(p.name) + '</span><span class="ff-per-track">'
        + (p.per > 0 ? '<i class="ff-per-bar' + (p.per > scale ? ' is-cut' : '') + '" style="width:' + pct(p.per) + '"></i>' : '')
        + (median ? '<i class="ff-per-mid" style="left:' + pct(median) + '"></i>' : '')
        + '</span><span class="ff-per-value">' + escapeHtml(industryMetricText_(p, 'per')) + '</span></div>';
    });
    return '<div class="ff-per-chart"><div class="ff-chart-title">PER 비교 · 낮은 순서' + (median ? ' <span class="ff-per-key">업종 중간값 ' + escapeHtml(industryMetricText_({ per: median }, 'per')) + '</span>' : '') + '</div>'
      + rows.join('') + (cut ? '<div class="ff-hint ff-note">빗금 막대는 값이 너무 커서 길이를 줄였습니다. 숫자가 실제 값입니다.</div>' : '') + '</div>';
  }

  function buildIndustryCompareHtml_(data) {
    var peers = data.peers || [];
    var own = peers.filter(function (p) { return p.code === data.code; })[0] || {};
    var summary = (data.metrics || []).map(function (m) {
      var middle = {}; middle[m.key] = m.median;
      var rank = m.rank == null ? '-' : m.count + '개 중 ' + (m.rank === 1 ? '가장 ' : m.rank + '번째로 ') + (m.lowFirst ? '낮음' : '높음');
      return '<tr><td>' + escapeHtml(m.label) + '</td><td><strong>' + escapeHtml(industryMetricText_(own, m.key)) + '</strong></td><td>'
        + escapeHtml(industryMetricText_(middle, m.key)) + '</td><td>' + escapeHtml(rank) + '</td></tr>';
    });
    var rows = peers.map(function (p) {
      var mine = p.code === data.code;
      var name = mine ? '<strong>' + escapeHtml(p.name) + '</strong>'
        : '<a class="ff-peer-link" href="/page/stock?view=analysis&code=' + encodeURIComponent(p.code) + '&name=' + encodeURIComponent(p.name) + '">' + escapeHtml(p.name) + '</a>';
      return '<tr' + (mine ? ' class="is-own"' : '') + '><td>' + name + '</td><td>' + fmtWonAmount(p.marketCap) + '</td>'
        + ['per', 'pbr', 'margin', 'revenueGrowth', 'profitGrowth'].map(function (key) { return '<td>' + escapeHtml(industryMetricText_(p, key)) + '</td>'; }).join('') + '</tr>';
    });
    var period = data.period ? periodLabel_(data.period.year, data.period.throughQuarter) + (data.period.throughQuarter < 4 ? ' 누적' : '') : '';
    return '<div class="ff-fund-title">같은 업종 비교 · ' + escapeHtml(data.industry) + ' ' + data.count + '종목</div>'
      + buildPeerPerChart_(data)
      + '<div class="ff-dilution-table">' + wideTableHtml_(['항목', '이 종목', '업종 중간값', '업종 안 순위'], summary) + '</div>'
      + '<div class="ff-quarter-label">시가총액이 큰 순서' + (data.count > peers.length ? ' · ' + peers.length + '종목 표시' : '') + '</div>'
      + wideTableHtml_(['종목', '시가총액', 'PER', 'PBR', '영업이익률', '매출 증가율', '영업이익 증가율'], rows)
      + '<div class="ff-hint ff-note">PER은 ' + escapeHtml(String(data.perYear || '최근')) + '년 지배주주 순이익, PBR은 최근 분기 지배주주 자본, 이익률·증가율은 ' + escapeHtml(period) + ' 실적 기준입니다. 주가는 '
      + escapeHtml(String(data.priceDate || '').replace(/-/g, '.')) + ' 종가라 장중에는 투자지표와 조금 다를 수 있습니다. 업종마다 적정 수준이 달라 낮다고 꼭 싼 것은 아닙니다.</div>';
  }

  function loadIndustryCompare_(box, res) {
    var mount = box.querySelector('[data-ff-industry-compare]');
    if (!mount || !res || !res.code) return;
    var code = res.code;
    (industryCompareCache[code] ? Promise.resolve(industryCompareCache[code])
      : fetchJson(KIWOOM_VM_URL + '/industry-compare/' + encodeURIComponent(code)).then(function (envelope) {
        industryCompareCache[code] = envelope && envelope.data ? envelope.data : envelope;
        return industryCompareCache[code];
      })).then(function (data) {
        if (!data || !document.body.contains(mount)) return;
        mount.innerHTML = data.available ? buildIndustryCompareHtml_(data)
          : '<div class="ff-fund-title">같은 업종 비교</div><div class="ff-hint">' + escapeHtml(data.reason || '비교할 자료가 없습니다.') + '</div>';
        mount.hidden = false;
      }).catch(function () {
        if (!document.body.contains(mount)) return;
        mount.innerHTML = '<div class="ff-fund-title">같은 업종 비교</div><div class="ff-hint">업종 비교를 불러오지 못했습니다. 잠시 후 다시 조회해 주세요.</div>';
        mount.hidden = false;
      });
  }

  // 2026-08-23 신설, 같은 날 "펀더멘탈 탭에 있으면 안되겠어. 요약에 넣고" 요청으로
  // renderResult()의 항상-노출 요약 영역(buildSummaryBox 아래)으로 이동 - 토스증권의
  // "최근 3개월 애널리스트 평균 투자의견"(FnGuide/Refinitiv 출처) 카드 참고. 우리는 그
  // 유료 데이터 계약이 없어 KIS 국내주식 종목투자의견으로 대체(scripts/cloud-vm/
  // invest_opinion.py) - 해외 종목은 KIS에 대응 API가 없어 지원하지 않는다(사용자 확인,
  // 국내 종목만).
  function formatOpinionDate(value) {
    return String(value || '').replace(/^(\d{4})-?(\d{2})-?(\d{2})$/, '$1.$2.$3');
  }

  function buildKisEvidenceRows(opinion) {
    var reports = opinion && opinion.reports || [];
    if (!reports.length) return '<div class="ff-hint">관측치가 없습니다.</div>';
    return '<div class="ff-opinion-evidence-list">' + reports.map(function (report) {
      var target = report.targetPrice ? Math.round(report.targetPrice).toLocaleString('ko-KR') + '원' : '목표가 없음';
      return '<div class="ff-opinion-evidence-row">'
        + '<time>' + escapeHtml(formatOpinionDate(report.date)) + '</time>'
        + '<strong>' + escapeHtml(report.opinion || '-') + '</strong>'
        + '<span>' + escapeHtml(target) + '</span>'
        + '</div>';
    }).join('') + '</div>';
  }

  function buildOpinionEvidence(opinion, code) {
    var docsUrl = safeExternalUrl(opinion && opinion.sourceDocumentationUrl);
    return '<details class="ff-opinion-evidence" data-code="' + escapeAttr(code) + '">'
      + '<summary>산출 근거 보기</summary>'
      + '<div class="ff-opinion-evidence-body">'
      + '<h4>산출 근거</h4>'
      + '<p>원응답에는 날짜·투자의견·목표가만 있고 증권사명·보고서 제목·원문 URL은 없습니다. 아래는 평균 계산에 실제 사용한 날짜별 관측치입니다.</p>'
      + buildKisEvidenceRows(opinion)
      + (docsUrl ? '<a class="ff-opinion-source-link" href="' + escapeAttr(docsUrl) + '" target="_blank" rel="noopener noreferrer">공식 예제 코드 ↗</a>' : '')
      + '<h4>증권사별 목표가 · 뉴스 보도 기준</h4>'
      + '<p class="ff-opinion-source-note">증권사 원문 리포트가 아니라 언론 기사에 인용된 목표가입니다. 증권사별 최신 1건이며 기사가 없는 증권사는 빠질 수 있습니다.</p>'
      + '<div class="ff-research-reports" data-state="idle"><div class="ff-hint">펼치면 기사에서 찾은 목표가를 불러옵니다.</div></div>'
      + '</div></details>';
  }

  function buildBrokerTargetsHtml(data) {
    var items = data && data.items || [];
    if (!items.length) {
      return '<div class="ff-hint">최근 3개월 기사에서 증권사 목표가를 찾지 못했습니다.</div>';
    }
    var rows = items.map(function (item) {
      var target = item.targetPrice ? Math.round(item.targetPrice).toLocaleString('ko-KR') + '원' : '-';
      var prev = item.previousTarget ? ' (이전 ' + Math.round(item.previousTarget).toLocaleString('ko-KR') + '원)' : '';
      var url = safeExternalUrl(item.url);
      var meta = [item.opinion ? '의견 ' + item.opinion : '의견 기사 미표기', formatOpinionDate(item.date) + ' 기사', item.source].filter(Boolean).join(' · ');
      return '<div class="ff-research-row">'
        + '<div><strong>' + escapeHtml(item.broker) + ' · ' + escapeHtml(target) + escapeHtml(prev) + '</strong><span>'
        + escapeHtml(meta) + '</span></div>'
        + (url ? '<a href="' + escapeAttr(url) + '" target="_blank" rel="noopener noreferrer" title="' + escapeAttr(item.title || '') + '">기사 ↗</a>' : '<em>기사 없음</em>')
        + '</div>';
    }).join('');
    return '<div class="ff-research-list">' + rows + '</div>';
  }

  function wireOpinionEvidence(box, code, name) {
    var details = box.querySelector('.ff-opinion-evidence[data-code="' + code + '"]');
    if (!details) return;
    details.addEventListener('toggle', function () {
      if (!details.open || details.dataset.loaded) return;
      details.dataset.loaded = '1';
      var target = details.querySelector('.ff-research-reports');
      if (!target) return;
      target.dataset.state = 'loading';
      target.innerHTML = '<div class="ff-hint">기사에서 증권사 목표가를 찾는 중...</div>';
      fetchBrokerTargets(code, name || code).then(function (data) {
        target.dataset.state = 'done';
        target.innerHTML = buildBrokerTargetsHtml(data);
      }).catch(function () {
        target.dataset.state = 'error';
        target.innerHTML = '<div class="ff-hint">증권사별 목표가를 불러오지 못했습니다. 산출 근거는 위에서 확인할 수 있습니다.</div>';
      });
    });
  }

  function etfTraits(name) {
    var value = String(name || '');
    var traits = [];
    if (/인버스/.test(value)) traits.push('인버스');
    if (/레버리지|2X/i.test(value)) traits.push('레버리지');
    if (/커버드콜/.test(value)) traits.push('커버드콜');
    if (/액티브/.test(value)) traits.push('액티브');
    if (/채권|국고채|회사채|통안채|머니마켓|KOFR|CD금리|SOFR/i.test(value)) traits.push('채권·금리형');
    else if (/금|은|원유|구리|팔라듐|탄소배출권|농산물/.test(value)) traits.push('원자재형');
    else if (/리츠|인프라/.test(value)) traits.push('리츠·인프라형');
    else traits.push(/미국|글로벌|차이나|중국|일본|인도|유로|나스닥|S&P|MSCI|항셍/i.test(value) ? '해외주식형' : '국내주식형');
    return traits;
  }

  function buildEtfInfoBlock(name, code, etfInfo) {
    var traits = etfTraits(name);
    var components = etfInfo && etfInfo.components || [];
    var componentCount = etfInfo && etfInfo.componentCount || components.length || null;
    var nav = etfInfo && etfInfo.nav ? Math.round(etfInfo.nav).toLocaleString('ko-KR') + '원' : '확인 불가';
    var top = components.slice(0, 8);
    return '<div class="ff-etf-kicker">국내 상장 ETF · ' + escapeHtml(code) + '</div>'
      + '<div class="ff-etf-name">' + escapeHtml(name) + '</div>'
      + '<div class="ff-etf-traits">' + traits.map(function (trait) { return '<span>' + escapeHtml(trait) + '</span>'; }).join('') + '</div>'
      + '<div class="ff-etf-stats"><span>NAV <b>' + escapeHtml(nav) + '</b></span><span>구성종목 <b>' + (componentCount || '확인 불가') + '</b></span></div>'
      + (top.length ? '<div class="ff-etf-components"><h4>주요 편입종목</h4>' + top.map(function (item) {
        var weight = item.weightPct == null ? '-' : Number(item.weightPct).toFixed(2) + '%';
        return '<div><span>' + escapeHtml(item.name || item.code || '-') + '</span><b>' + escapeHtml(weight) + '</b></div>';
      }).join('') + '</div>' : '<div class="ff-hint">해외지수·파생형 ETF는 KIS에서 구성종목을 제공하지 않을 수 있습니다.</div>')
      + '<p class="ff-etf-note">ETF 여부는 KRX 상장 ETF 목록, 구성종목·NAV는 ETF 구성종목시세 기준입니다. 유형은 상품명 기준 분류입니다.</p>';
  }

  function buildInvestOpinionBlock(opinion, currentPrice, code) {
    if (!opinion || !opinion.available) {
      return '<div class="ff-hint">최근 3개월 투자의견 관측치가 없어 평균 투자의견을 표시할 수 없습니다.</div>'
        + buildOpinionEvidence(opinion || {}, code);
    }
    var total = opinion.reportCount || 0;
    // 2026-08-23: 매수+중립+매도 합이 reportCount보다 적을 수 있다(invest_opinion.py가
    // 못 알아본 문구는 otherCount로 남긴다 - 정확한 KIS 표기를 몰라 넓게 매칭했기 때문,
    // scripts/cloud-vm/invest_opinion.py의 _classify_opinion 주석 참고). 이 "기타"를
    // 막대·범례에서 빼먹으면 퍼센트 합이 100%가 안 되고 막대도 절반쯤 빈 채로 보여서
    // "정렬이 이상하다"는 리포트가 들어왔다 - 기타도 네 번째 구간으로 명시해 합이 항상
    // 100%가 되게 한다.
    var otherCount = opinion.otherCount != null ? opinion.otherCount
      : Math.max(0, total - (opinion.buyCount || 0) - (opinion.holdCount || 0) - (opinion.sellCount || 0));
    function pct(count) { return total > 0 ? Math.round(count / total * 100) : 0; }
    var buyPct = pct(opinion.buyCount);
    var holdPct = pct(opinion.holdCount);
    var sellPct = pct(opinion.sellCount);
    var otherPct = pct(otherCount);
    var bars = '<div class="ff-opinion-bar-wrap">'
      + '<span class="ff-opinion-bar buy" style="width:' + buyPct + '%"></span>'
      + '<span class="ff-opinion-bar hold" style="width:' + holdPct + '%"></span>'
      + '<span class="ff-opinion-bar sell" style="width:' + sellPct + '%"></span>'
      + (otherPct ? '<span class="ff-opinion-bar other" style="width:' + otherPct + '%"></span>' : '')
      + '</div>';
    var legend = '<div class="ff-opinion-legend">'
      + '<span><i class="ff-dot ff-dot-buy"></i>매수 ' + opinion.buyCount + '건(' + buyPct + '%)</span>'
      + '<span><i class="ff-dot ff-dot-hold"></i>중립 ' + opinion.holdCount + '건(' + holdPct + '%)</span>'
      + '<span><i class="ff-dot ff-dot-sell"></i>매도 ' + opinion.sellCount + '건(' + sellPct + '%)</span>'
      + (otherCount ? '<span><i class="ff-dot ff-dot-other"></i>기타 ' + otherCount + '건(' + otherPct + '%)</span>' : '')
      + '</div>';
    var gapPct = null;
    if (opinion.avgTargetPrice && currentPrice) {
      gapPct = (opinion.avgTargetPrice - currentPrice) / currentPrice * 100;
    }
    var latestOpinion = String(opinion.latestOpinion || '-');
    // 매도 계열을 먼저 거른다('Underperform'이 'perform'/'Outperform'과 겹침). VM 분류(invest_opinion.py)와 같은 표기를 쓴다.
    var latestClass = /SELL|매도|강력매도|비중축소|REDUCE|UNDERWEIGHT|UNDERPERFORM|NEGATIVE|축소|하회/i.test(latestOpinion) ? 'ff-sell'
      : /BUY|매수|강력매수|비중확대|OUTPERFORM|OVERWEIGHT|ACCUMULATE|POSITIVE|상회/i.test(latestOpinion) ? 'ff-buy' : 'ff-flat';
    var latestDate = opinion.latestDate ? String(opinion.latestDate).replace(/^(\d{4})(\d{2})(\d{2})$/, '$1.$2.$3') : '';
    var targetValue = opinion.avgTargetPrice
      ? Math.round(opinion.avgTargetPrice).toLocaleString('ko-KR') + '원'
      : '목표가 없음';
    var targetMeta = opinion.avgTargetPrice
      ? (gapPct != null ? '현재가 대비 ' + (gapPct >= 0 ? '+' : '') + gapPct.toFixed(1) + '%' : '')
        + ' · ' + (opinion.targetPriceSamples || 0) + '건'
      : '목표가가 있는 관측치가 없습니다.';
    var method = '<details class="ff-opinion-method">'
      + '<summary>계산 방법 · 데이터 범위</summary>'
      + '<p>최근 3개월 날짜별 관측치의 투자의견 문구를 매수·중립·매도 3그룹으로 분류해 건수 비율(' + buyPct + '% · ' + holdPct + '% · ' + sellPct + '%)을 냈습니다. 목표가가 제시된 ' + (opinion.targetPriceSamples || 0) + '건만 골라 0원·공란을 제외하고 중앙값을 사용합니다.</p>'
      + '<p class="ff-opinion-disclaimer">응답에는 증권사명·보고서 제목·원문 URL이 없어 개별 증권사 리포트 평균으로 단정할 수 없습니다. 국내 일반주식만 지원하며 투자 제안이나 매매 권유가 아닙니다.</p>'
      + '</details>';
    return '<div class="ff-opinion-kicker">투자의견 관측치 종합 · 최근 3개월</div>'
      + '<div class="ff-opinion-lede">'
      + '<div class="ff-opinion-meta">'
      + '<span>관측치 <b>' + total + '건</b></span>'
      + '<span>최신 의견 <strong class="ff-opinion-latest ' + latestClass + '">' + escapeHtml(latestOpinion) + '</strong></span>'
      + (latestDate ? '<time datetime="' + escapeHtml(String(opinion.latestDate)) + '">' + escapeHtml(latestDate) + '</time>' : '')
      + '</div>'
      + '<div class="ff-opinion-target"><span>목표가 중앙값</span><strong>' + escapeHtml(targetValue) + '</strong><em>' + escapeHtml(targetMeta) + '</em></div>'
      + '</div>'
      + '<div class="ff-opinion-chart"><div class="ff-opinion-chart-head"><b>의견 분포</b><span>' + total + '건 기준</span></div>'
      + bars + legend + '</div>'
      + method
      + buildOpinionEvidence(opinion, code);
  }

  function buildOverviewGrid(v) {
    var rows = [
      ['시가총액', fmtEokWon(v.market_cap_eok)],
      ['발행주식수', fmtThousandShares(v.listed_shares_thousand)],
      ['유통주식수', fmtThousandShares(v.float_shares_thousand) + (v.float_ratio_pct != null ? ' (' + fmtPct(v.float_ratio_pct) + ')' : '')],
      ['외국인 보유율', fmtPct(v.foreign_hold_ratio_pct)]
    ];
    return '<div class="ff-fund-grid">' + rows.map(function (r) {
      return '<div class="ff-fund-cell"><span class="ff-fund-label">' + r[0] + '</span><span class="ff-fund-val">' + r[1] + '</span></div>';
    }).join('') + '</div>';
  }

  // 2026-12-31 사용자 지시로 기준을 하나로 맞췄다: EPS·BPS = 지배주주 순이익·자본 ÷ (보통주+우선주 - 자기주식),
  // PER·PBR = 주가 ÷ EPS·BPS. 주식 수와 '현재' 값은 서버 per_share(업종 비교와 같은 계산)를 쓴다. 근거가 없는 해는 뺀다.
  // 2026-12-23 사용자 지시: EPS 막대 + PER·PBR 선. 연도 값은 그해 연말 종가와 현재 주식 수로 계산한다.
  function valuationSeries_(res, daily) {
    var valuation = res && res.valuation;
    var years = res && res.fundamentals && res.fundamentals.annual && res.fundamentals.annual.years || [];
    var shares = valuation && valuation.basis && Number(valuation.basis.shares);
    var closes = {};
    (daily || []).forEach(function (bar) {
      var date = String(bar.date).replace(/-/g, '');
      // 12월까지 거래 자료가 있는 해만 연말 종가로 쓴다.
      if (date.slice(4, 6) === '12' && Number(bar.close) > 0) closes[date.slice(0, 4)] = Number(bar.close);
    });
    var thisYear = new Date().getFullYear();
    var points = [];
    years.forEach(function (y) {
      if (!(shares > 0) || y.year >= thisYear || y.parent_net_income == null) return;
      var eps = y.parent_net_income / shares;
      var bps = y.parent_equity > 0 ? y.parent_equity / shares : null;
      var close = closes[String(y.year)];
      points.push({ label: String(y.year), eps: eps, per: close && eps > 0 ? close / eps : null, pbr: close && bps ? close / bps : null });
    });
    if (valuation && valuation.eps != null) {
      points.push({ label: '현재', eps: Number(valuation.eps), per: valuation.per == null ? null : Number(valuation.per), pbr: valuation.pbr == null ? null : Number(valuation.pbr) });
    }
    return points;
  }

  // viewBox를 실제 표시 폭에 맞춘다. 고정 폭을 width:100%로 늘리면 넓은 화면에서 글자·점이 커지고,
  // 상한을 두면 다른 그래프와 달리 칸의 일부만 쓴다.
  function buildValuationChart_(points, width, note) {
    // 넓은 칸은 그래프와 표를 반씩 나란히 둔다.
    var two = width >= 720;
    var W = Math.max(280, Math.round(two ? (width - 20) / 2 : width) || 640), H = 190, left = 52, right = 34, top = 10, bottom = 22;
    var plotW = W - left - right, plotH = H - top - bottom;
    var epsMax = Math.max.apply(null, points.map(function (p) { return p.eps; }).concat([1]));
    var epsMin = Math.min.apply(null, points.map(function (p) { return p.eps; }).concat([0]));
    var ratios = [];
    points.forEach(function (p) { if (p.per > 0) ratios.push(p.per); if (p.pbr > 0) ratios.push(p.pbr); });
    var ratioMax = Math.max.apply(null, ratios.concat([1])) * 1.1;
    var ratioMin = 0;
    function yEps(v) { return top + plotH * (epsMax * 1.1 - v) / (epsMax * 1.1 - epsMin); }
    // 배수 축의 0은 EPS 0선에 맞춘다(적자 막대가 있어도 눈금이 어긋나지 않게).
    var zero = yEps(0);
    function yRatio(v) { return zero - (zero - top) * (v - ratioMin) / (ratioMax - ratioMin); }
    var step = plotW / points.length;
    function x(i) { return left + step * (i + 0.5); }
    var out = '';
    for (var g = 0; g <= 4; g++) {
      var gy = zero - (zero - top) * g / 4;
      out += '<line class="ff-val-grid" x1="' + left + '" x2="' + (W - right) + '" y1="' + gy.toFixed(1) + '" y2="' + gy.toFixed(1) + '"/>'
        + '<text class="ff-val-axis" x="' + (left - 6) + '" y="' + (gy + 4).toFixed(1) + '" text-anchor="end">' + Math.round(epsMax * 1.1 * g / 4).toLocaleString('ko-KR') + '원</text>'
        + '<text class="ff-val-axis" x="' + (W - right + 6) + '" y="' + (gy + 4).toFixed(1) + '">' + (ratioMax * g / 4).toFixed(ratioMax < 8 ? 1 : 0) + '배</text>';
    }
    var epsPath = '', epsDots = '';
    points.forEach(function (p, i) {
      epsPath += (i ? 'L' : 'M') + x(i).toFixed(1) + ' ' + yEps(p.eps).toFixed(1);
      epsDots += chartDot_(x(i), yEps(p.eps), 'class="ff-val-dot is-eps ' + (p.eps >= 0 ? 'is-up' : 'is-down') + '"') + '<title>' + p.label + ' EPS ' + Math.round(p.eps).toLocaleString('ko-KR') + '원</title></path>';
      out += '<text class="ff-val-axis" x="' + x(i).toFixed(1) + '" y="' + (H - 6) + '" text-anchor="middle">' + p.label + '</text>';
    });
    out += splitLine_('ff-eps-clip-' + (++trendChartSeq_), epsPath, zero, W, H, 'ff-val-line is-eps') + epsDots;
    ['per', 'pbr'].forEach(function (key) {
      var path = '', open = false, dots = '';
      points.forEach(function (p, i) {
        if (!(p[key] > 0)) { open = false; return; }
        path += (open ? 'L' : 'M') + x(i).toFixed(1) + ' ' + yRatio(p[key]).toFixed(1);
        open = true;
        dots += chartDot_(x(i), yRatio(p[key]), 'class="ff-val-dot is-' + key + '"') + '<title>' + p.label + ' ' + key.toUpperCase() + ' ' + p[key].toFixed(2) + '배</title></path>';
      });
      out += '<path class="ff-val-line is-' + key + '" d="' + path + '"/>' + dots;
    });
    function cell(v, suffix, digits) { return v == null || !isFinite(v) ? '-' : v.toLocaleString('ko-KR', { minimumFractionDigits: digits, maximumFractionDigits: digits }) + suffix; }
    return '<div class="ff-val-box' + (two ? ' is-two' : '') + '"><div><div class="ff-val-legend"><span class="is-eps">EPS</span><span class="is-per">PER</span><span class="is-pbr">PBR</span></div>'
      + '<svg class="ff-val-chart" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="연도별 EPS, PER, PBR">' + out + '</svg></div>'
      + '<div><table class="ff-val-table"><tr><th></th>' + points.map(function (p) { return '<th>' + p.label + '</th>'; }).join('') + '</tr>'
      + '<tr><th>EPS</th>' + points.map(function (p) { return '<td>' + cell(Math.round(p.eps), '', 0) + '</td>'; }).join('') + '</tr>'
      + '<tr><th>PER</th>' + points.map(function (p) { return '<td>' + cell(p.per, '', 1) + '</td>'; }).join('') + '</tr>'
      + '<tr><th>PBR</th>' + points.map(function (p) { return '<td>' + cell(p.pbr, '', 2) + '</td>'; }).join('') + '</tr></table>'
      + '<div class="ff-hint ff-note">연도 값은 그해 연말 종가와 지배주주 순이익·자본을 현재 주식 수로 나눈 값입니다. ‘현재’는 최근 결산 순이익과 최근 분기 자본에 지금 주가를 적용했습니다.</div>' + (note || '') + '</div></div>';
  }

  function loadValuationChart_(box, res) {
    var mount = box.querySelector('[data-ff-valuation-chart]');
    var code = res && res.code;
    if (!mount || !/^[0-9A-Z]{6}$/i.test(code || '')) return;
    var annual = res.fundamentals && res.fundamentals.annual;
    if (!res.valuation) return;
    var preferred = false;
    var source = Promise.resolve(res);
    if (!annual || !annual.years || !annual.years.length) {
      // 우선주는 따로 공시 재무가 없어 보통주(끝자리 0) 실적을 쓰고 가격만 우선주 것을 쓴다.
      if (code.slice(5) === '0') return;
      preferred = true;
      source = fetchFundamentals(code.slice(0, 5) + '0');
    }
    mount.innerHTML = '<div class="ff-hint">연도별 지표를 계산하는 중입니다.</div>';
    Promise.all([source, global.NineAPI.data('https://goodbyestar.cloud/flow-chart/' + encodeURIComponent(code) + '?history=5y&market=UN', { timeoutMs: 50000 })])
      .then(function (results) {
        var daily = results[1] && results[1].daily;
        var base = results[0];
        if (preferred && base && base.valuation) {
          var last = daily && daily.length ? Number(daily[daily.length - 1].close) : 0;
          base = { fundamentals: base.fundamentals, valuation: global.NineAPI.reportedValuation(res, base, last).valuation };
          var grid = box.querySelector('[data-ff-valuation-grid]');
          if (grid) grid.innerHTML = buildValuationGrid(base.valuation, base.fundamentals && base.fundamentals.latest_quarter);
        }
        var points = valuationSeries_(base, daily);
        var note = preferred ? '<div class="ff-hint ff-note">우선주는 보통주 실적(EPS·BPS)에 우선주 주가를 적용한 값입니다.</div>' : '';
        var drawn = 0;
        function draw() {
          var width = mount.clientWidth;
          if (drawn && (!width || Math.abs(width - drawn) < 2)) return;
          drawn = width || window.innerWidth - 64;
          mount.innerHTML = buildValuationChart_(points, drawn, note);
        }
        if (points.length < 2) { mount.innerHTML = ''; return; }
        draw();
        // 접힌 탭에서 그려졌거나 창 폭이 바뀌면 칸 폭에 맞춰 다시 그린다.
        if (global.ResizeObserver) new global.ResizeObserver(draw).observe(mount);
      })
      .catch(function () { mount.innerHTML = '<div class="ff-hint">가격 이력을 받지 못해 연도별 지표 차트를 표시하지 못했습니다.</div>'; });
  }

  function buildValuationGrid(v, quarter) {
    var basis = v.basis; // 공시 기준으로 계산한 값인지(NineAPI.reportedValuation)
    var rows = [
      ['PER', v.per == null ? (basis && basis.eps <= 0 ? '적자' : '-') : v.per.toFixed(2) + '배'],
      ['PBR', v.pbr == null ? '-' : v.pbr.toFixed(2) + '배'],
      ['EPS(' + (basis ? basis.eps_year + '년' : '시세 응답') + ')', v.eps == null ? '-' : fmtWon(Math.round(v.eps))],
      ['BPS(' + (basis ? (quarter ? quarterBasisLabel(quarter) : '-') : '시세 응답·기준일 미확인') + ')', v.bps == null ? '-' : fmtWon(Math.round(v.bps))]
    ];
    return '<div class="ff-fund-grid">' + rows.map(function (r) {
      return '<div class="ff-fund-cell"><span class="ff-fund-label">' + r[0] + '</span><span class="ff-fund-val">' + r[1] + '</span></div>';
    }).join('') + '</div>'
      + '<div class="ff-hint ff-note">' + (basis
        ? 'EPS는 지배주주 순이익, BPS는 지배주주 자본을 보통주와 우선주를 합친 주식 수(자기주식 제외)로 나눈 값입니다. 업종 비교와 같은 기준입니다.'
        : '공시에서 지배주주 순이익이나 주식 수를 확인하지 못해 시세 응답 값을 표시합니다. 결산 기준일은 알 수 없습니다.') + '</div>';
  }

  // 2026-07-20(3차): "업종"은 원래 data/sectors-v3.js(수작업 큐레이션, ~266종목)의 업종성
  // 카테고리로 대신했었는데, 커버리지가 좁아 삼성전자조차 빠지는 문제가 있었다(직접 발견).
  // 키움 공식 업종분류(ka10100 upName)도 실측해봤지만 KOSPI 기준 31개 대분류뿐이라("전기/
  // 전자" 하나에 반도체·2차전지·가전이 다 섞임) 부적합 판정. 최종적으로 FnGuide WICS(GICS를
  // 국내 실정에 맞게 재구성, 네이버/다음 증권이 쓰는 것과 같은 체계 - 인증 없는 공개
  // 엔드포인트)로 교체(사용자 제안, 기존 WICS 이력. 현재는 scripts/import_krics_map.py가 data/site-sector-map.js 생성) -
  // ~2,500종목을 GICS 수준 세밀도(예: "반도체와반도체장비")로 커버한다.
  // "테마"(2차전지/로봇/우주항공/방위산업/K뷰티 등)는 WICS에 대응 개념이 없는 내러티브
  // 중심 그룹이라(실측 확인: LG에너지솔루션의 WICS 업종은 "전자와 전기제품"일 뿐 "2차전지"가
  // 아님, 한화에어로스페이스는 "자본재"일 뿐 "방위산업"이 아님) data/sectors-v3.js의 수작업
  // 큐레이션을 그대로 유지한다 - 아래 SECTOR_TYPE_MAP은 이제 "테마로 볼 카테고리"만 표시하는
  // 용도(그 외 sectors-v3.js 카테고리는 대시보드 전용으로만 쓰이고 여기선 안 읽음).
  var SECTOR_TYPE_MAP = {
    'IT/스테이블코인': 'theme',
    '2차전지': 'theme',
    '신재생/원자력': 'theme',
    '로봇': 'theme',
    '우주항공': 'theme',
    '방위산업': 'theme',
    'K뷰티': 'theme'
  };

  function buildSectorTags(code) {
    if (!code) return '<div class="ff-hint">업종 데이터를 불러오지 못했어요.</div>';

    var wics = global.KRICS_MAP && global.KRICS_MAP[code];
    var industryLabel = wics && ((wics.tossIndustry && wics.tossIndustry.industry) || wics.industry);
    var industries = industryLabel ? [industryLabel] : [];

    var sectorMap = global.SECTOR_MAP;
    var themes = [];
    if (sectorMap) {
      for (var name in sectorMap) {
        if (!sectorMap.hasOwnProperty(name) || SECTOR_TYPE_MAP[name] !== 'theme') continue;
        var list = sectorMap[name] || [];
        for (var i = 0; i < list.length; i++) {
          if (list[i].code === code) { themes.push(name); break; }
        }
      }
    }
    if (!industries.length && !themes.length) return '<div class="ff-hint">업종 분류 정보가 없는 종목입니다.</div>';

    function tagRow(label, names, cls) {
      if (!names.length) return '';
      return '<div class="ff-sector-row">'
        + '<span class="ff-sector-row-label">' + label + '</span>'
        + '<div class="ff-sector-tags">' + names.map(function (s) {
            // 2026-07-20: 배지를 클릭하면 같은 업종/테마의 다른 종목 목록을 보여준다
            // (사용자 요청) - data-related-type으로 WICS_MAP 역조회(업종)와 SECTOR_MAP
            // 직접 조회(테마)를 구분한다(showRelatedStocks 참고).
            return '<span class="ff-badge ff-badge-clickable ' + cls + '" data-related="' + escapeAttr(s) + '" data-related-type="' + (cls === 'ff-badge-theme' ? 'theme' : 'industry') + '">' + escapeHtml(s) + '</span>';
          }).join('') + '</div>'
        + '</div>';
    }
    return tagRow('세부 섹터', industries, 'ff-badge-neutral') + tagRow('참고 테마', themes, 'ff-badge-theme')
      + '<small class="ff-hint">기업개요 기반 공통 사업분야 · 공식 KRICS와 별도</small>';
  }

  // fundamentals.py의 fetch_annual_series가 이미 계산해 캐시에 넣어둔 CAGR/최근 ROE·ROA·
  // 부채비율을 화면에 노출만 한다(서버 변경 불필요, 기존에 계산만 되고 표시가 안 되고 있었음).
  function buildGrowthGrid(annual) {
    var rows = [
      ['매출액 CAGR', fmtSignedPct(annual.revenue_cagr_pct)],
      ['영업이익 CAGR', fmtSignedPct(annual.operating_income_cagr_pct)],
      ['순이익 CAGR', fmtSignedPct(annual.net_income_cagr_pct)],
      ['최근 ROE', fmtPct(annual.latest_roe_pct)],
      ['최근 ROA', fmtPct(annual.latest_roa_pct)],
      ['최근 부채비율', fmtPct(annual.latest_debt_ratio_pct)]
    ];
    return '<div class="ff-fund-grid">' + rows.map(function (r) {
      return '<div class="ff-fund-cell"><span class="ff-fund-label">' + r[0] + '</span><span class="ff-fund-val">' + r[1] + '</span></div>';
    }).join('') + '</div>';
  }

  function buildAnnualTable(annual, ytd) {
    var rows = annual.years.map(function (y) {
      return '<tr><td>' + y.year + '</td>'
        + '<td>' + fmtWonAmount(y.revenue) + '</td>'
        + '<td>' + fmtWonAmount(y.operating_income) + '</td>'
        + '<td>' + fmtWonAmount(y.net_income) + '</td>'
        + '<td>' + fmtPct(y.revenue != null && y.operating_income != null && y.revenue !== 0 ? y.operating_income / y.revenue * 100 : null) + '</td>'
        + '<td>' + fmtPct(y.revenue != null && y.net_income != null && y.revenue !== 0 ? y.net_income / y.revenue * 100 : null) + '</td>'
        + '<td>' + fmtPct(y.roe_pct) + '</td>'
        + '<td>' + fmtPct(y.roa_pct) + '</td>'
        + '<td>' + fmtPct(y.debt_ratio_pct) + '</td>'
        + '</tr>';
    }).join('');
    // 공시된 1~3분기 누적 금액을 올해 행에 추가한다. 연간 확정값처럼
    // ROE·ROA·부채비율을 계산하거나 연간 추이 차트에 섞지 않는다.
    var ytdNote = '올해 누적 실적은 정기 분기보고서에서 확인된 기간까지만 포함합니다. 확정 연간 실적이나 연간 추정치가 아닙니다.';
    if (ytd) {
      var label = ytd.year + '년 ' + (ytd.through_quarter === 1 ? '1분기' : '1~' + ytd.through_quarter + '분기') + ' 누적';
      rows += '<tr><td><strong>' + escapeHtml(label) + '</strong></td>'
        + '<td>' + fmtWonAmount(ytd.revenue) + '</td>'
        + '<td>' + fmtWonAmount(ytd.operating_income) + '</td>'
        + '<td>' + fmtWonAmount(ytd.net_income) + '</td>'
        + '<td>' + fmtPct(ytd.revenue != null && ytd.operating_income != null && ytd.revenue !== 0 ? ytd.operating_income / ytd.revenue * 100 : null) + '</td>'
        + '<td>' + fmtPct(ytd.revenue != null && ytd.net_income != null && ytd.revenue !== 0 ? ytd.net_income / ytd.revenue * 100 : null) + '</td>'
        + '<td>-</td><td>-</td><td>-</td></tr>';
      ytdNote += ' 전년 같은 기간 대비: 매출액 ' + fmtSignedPct(ytd.revenue_yoy_pct)
        + ' · 영업이익 ' + fmtSignedPct(ytd.operating_income_yoy_pct)
        + ' · 순이익 ' + fmtSignedPct(ytd.net_income_yoy_pct) + '.';
    } else {
      ytdNote = '올해 누적 실적은 분기 공시와 배치 수집이 완료된 뒤 표시됩니다. 기존 확정 연간 실적은 그대로 유지합니다.';
    }
    // 2026-09-01 사용자 리포트("숫자가 잘려"): 9열 표가 width:100%로 모바일 폭에 눌려
    // "2,3 / 49 / 억원"처럼 숫자가 세로로 쪼개졌다(연도까지 2/0/2/1로 갈라짐).
    // 저장소의 다른 넓은 표(.hrt-table-wrap)와 같이 가로 스크롤 컨테이너로 감싼다.
    return '<div class="ff-fund-table-wrap"><table class="ff-fund-table"><thead><tr>'
      + '<th>연도</th><th>매출액</th><th>영업이익</th><th>순이익</th><th>영업이익률</th><th>순이익률</th><th>ROE</th><th>ROA</th><th>부채비율</th>'
      + '</tr></thead><tbody>' + rows + '</tbody></table></div>'
      + '<div class="ff-hint ff-note">' + escapeHtml(ytdNote) + '</div>';
  }

  var TREND_NEUTRAL_COLOR = '#9ca3af';

  // 외부 차트 라이브러리 없이 인라인 SVG 막대그래프(marketcap-bubble.js/섹터 히트맵과 동일한 방식).
  // items[i].trend가 있으면 그 값('up'/'down')으로 색을 정하고(추세 기준: 증가=빨강/감소=파랑),
  // 없으면 예전처럼 값의 부호로 정한다(부호 기준 색이 맞는 경우, 예: YoY %처럼 이미 증감을
  // 나타내는 값).
  // 2026-12-24 사용자 요청: 막대 그래프를 선 그래프로. 점 색은 직전 값 대비(빨강 증가·파랑 감소), 0선은 점선.
  // 2026-12-24 사용자 지시: 선은 0선 위가 빨강, 아래가 파랑. 같은 선을 두 번 그리고 0선에서 잘라 칠한다.
  var trendChartSeq_ = 0;
  function splitLine_(clip, d, zeroY, width, height, cls) {
    return '<clipPath id="' + clip + '-up"><rect x="0" y="-10" width="' + width + '" height="' + (zeroY + 10).toFixed(1) + '"/></clipPath>'
      + '<clipPath id="' + clip + '-down"><rect x="0" y="' + zeroY.toFixed(1) + '" width="' + width + '" height="' + (height - zeroY + 10).toFixed(1) + '"/></clipPath>'
      + '<path class="' + cls + ' is-up" clip-path="url(#' + clip + '-up)" d="' + d + '"/>'
      + '<path class="' + cls + ' is-down" clip-path="url(#' + clip + '-down)" d="' + d + '"/>';
  }

  // 2026-12-29 사용자 요청: 그래프가 늘어나도 점은 항상 지름 6px. 원(circle)은 함께 커지므로 길이 0인 둥근 선으로 찍는다.
  function chartDot_(x, y, attrs) {
    return '<path ' + attrs + ' d="M' + x.toFixed(1) + ' ' + y.toFixed(1) + 'h0" fill="none" stroke-width="6" stroke-linecap="round" vector-effect="non-scaling-stroke">';
  }

  // range({max,min}): 여러 그래프를 같은 눈금으로 그릴 때 넘긴다.
  function svgTrendChart(items, colorPos, colorNeg, reserveNeg, width, range) {
    var w = width || 320;
    var vals = items.map(function (it) { return it.value; }).filter(function (v) { return v != null; });
    var posMax = Math.max.apply(null, vals.concat([0])), negMax = Math.max.apply(null, vals.map(function (v) { return -v; }).concat([0]));
    if (range) { posMax = Math.max(range.max, 0); negMax = Math.max(-range.min, 0); }
    var hasNeg = negMax > 0 || !!reserveNeg; // reserveNeg: 나란한 차트끼리 높이를 맞춘다
    var h = hasNeg ? 130 : 90;
    var plotTop = 16, plotBottom = h - 22 - (hasNeg ? 16 : 0);
    var scale = (plotBottom - plotTop) / ((posMax + negMax) || 1);
    var zeroY = plotTop + posMax * scale;
    var step = (w - 20) / items.length;
    var path = '', open = false, marks = '', clip = 'ff-trend-clip-' + (++trendChartSeq_);
    items.forEach(function (it, i) {
      var x = 10 + step * (i + 0.5), v = it.value;
      var y = v == null ? zeroY : zeroY - v * scale;
      var color = v >= 0 ? colorPos : colorNeg;
      var label = v == null ? '-' : (Math.abs(v) >= 1e12 ? (v / 1e12).toFixed(1) + '조' : (v / 1e8).toFixed(0) + '억');
      if (v == null) open = false;
      else {
        path += (open ? 'L' : 'M') + x.toFixed(1) + ' ' + y.toFixed(1); open = true;
        marks += chartDot_(x, y, 'stroke="' + color + '"') + '</path>';
      }
      marks += '<text x="' + x.toFixed(1) + '" y="' + (v != null && v < 0 ? y + 13 : y - 7).toFixed(1) + '" text-anchor="middle" class="ff-bar-val">' + label + '</text>'
        + '<text x="' + x.toFixed(1) + '" y="' + (h - 6) + '" text-anchor="middle" class="ff-bar-label">' + escapeHtml(it.label) + '</text>';
    });
    return '<svg viewBox="0 0 ' + w + ' ' + h + '" class="ff-bar-chart"><line x1="0" y1="' + zeroY + '" x2="' + w + '" y2="' + zeroY + '" class="ff-bar-axis" stroke-dasharray="4 3"></line>'
      + splitLine_(clip, path, zeroY, w, h, 'ff-trend-line') + marks + '</svg>';
  }

  function buildAnnualCharts(annual) {
    var years = annual.years;
    // 전년 대비 증가=빨강/감소=파랑 (값 자체의 부호가 아니라 추세로 색을 정한다).
    // 첫 해는 비교할 전년이 없어 중립색.
    function series(field) {
      return years.map(function (y, i) {
        var v = y[field];
        var prev = i > 0 ? years[i - 1][field] : null;
        var trend = i === 0 || v == null || prev == null ? null : (v >= prev ? 'up' : 'down');
        return { label: String(y.year).slice(2) + "'", value: v, trend: trend };
      });
    }
    var anyNeg = ['revenue', 'operating_income', 'net_income'].some(function (f) { return years.some(function (y) { return y[f] < 0; }); });
    return '<div class="ff-fund-charts">'
      + '<div class="ff-chart-block"><div class="ff-chart-title">매출액 추이</div>' + svgTrendChart(series('revenue'), 'var(--num-up, #C8372D)', 'var(--num-down, #1261C4)', anyNeg) + '</div>'
      + '<div class="ff-chart-block"><div class="ff-chart-title">영업이익 추이</div>' + svgTrendChart(series('operating_income'), 'var(--num-up, #C8372D)', 'var(--num-down, #1261C4)', anyNeg) + '</div>'
      + '<div class="ff-chart-block"><div class="ff-chart-title">순이익 추이</div>' + svgTrendChart(series('net_income'), 'var(--num-up, #C8372D)', 'var(--num-down, #1261C4)', anyNeg) + '</div>'
      + '</div>';
  }

  // 매출액/영업이익/순이익을 한 차트에 같이 그리면 규모 차이(매출액 >> 순이익) 때문에
  // 작은 지표 막대가 안 보일 정도로 찌그러진다 - 지표별로 독립된 스케일의 2-바(전년동기 vs
  // 이번분기) 미니 차트로 나눠서 각자 잘 보이게 하고, 증가/감소를 색으로도 바로 알 수 있게 한다.
  function quarterMetricChart(title, current, yoyPct) {
    var prev = null;
    if (current != null && yoyPct != null) {
      var ratio = 1 + yoyPct / 100;
      if (ratio !== 0) prev = current / ratio;
    }
    var trend = current == null || prev == null ? null : (current >= prev ? 'up' : 'down');
    var items = [
      { label: '전년동기', value: prev, trend: null },
      { label: '이번분기', value: current, trend: trend }
    ];
    return '<div class="ff-chart-block"><div class="ff-chart-title">' + escapeHtml(title) + '</div>' + svgTrendChart(items, 'var(--num-up, #C8372D)', 'var(--num-down, #1261C4)', false, 200) + '</div>';
  }

  // 2026-10-20: 재무 기준 분기·공시일·수집 시각·연결/별도 표시. 공시 목록과 어긋나면(pending) 안내한다.
  function fmtYmd(v) {
    var t = String(v || '');
    if (/^\d{8}/.test(t)) return t.slice(0, 4) + '-' + t.slice(4, 6) + '-' + t.slice(6, 8);
    return '';
  }
  function fmtCollectedAt(iso) {
    var d = iso ? new Date(iso) : null;
    if (!d || isNaN(d.getTime())) return '';
    var k = new Date(d.getTime() + 9 * 3600 * 1000).toISOString();
    return k.slice(0, 10) + ' ' + k.slice(11, 16);
  }
  function quarterBasisLabel(q) {
    var name = {'11013': '1분기', '11012': '반기', '11014': '3분기', '11011': '사업보고서(연간)'}[q.reprt_code] || q.label || '';
    return q.year ? q.year + '년 ' + name : (name || '');
  }
  function buildFundamentalsBasis(q, f) {
    var parts = [];
    var label = quarterBasisLabel(q);
    if (label) parts.push('재무 기준 ' + label);
    parts.push(q.fs_div === 'CFS' ? '연결' : (q.fs_div === 'OFS' ? '별도' : '연결/별도 미확인'));
    var filed = fmtYmd(q.rcept_dt || q.rcept_no);
    if (filed) parts.push('공시일 ' + filed);
    var collected = fmtCollectedAt(f && (f.collected_at));
    if (collected) parts.push('수집 ' + collected);
    var disc = f && f.disclosure;
    var warn = '';
    if (disc && disc.status === 'pending') warn = ' <b>더 최신 정기공시가 확인되어 갱신 대기 중입니다.</b>';
    else if (disc && disc.status === 'unverified') warn = ' 최신 공시 여부는 확인하지 못했습니다.';
    return '<div class="ff-hint ff-note ff-fund-basis">' + escapeHtml(parts.join(' · ')) + warn + '</div>';
  }

  function buildQuarterBlock(q, fundamentalsMeta) {
    var rows = [
      ['매출액', fmtWonAmount(q.revenue), fmtSignedPct(q.revenue_yoy_pct)],
      ['영업이익', fmtWonAmount(q.operating_income), fmtSignedPct(q.operating_income_yoy_pct)],
      ['당기순이익', fmtWonAmount(q.net_income), fmtSignedPct(q.net_income_yoy_pct)]
    ];
    var basisHtml = buildFundamentalsBasis(q, fundamentalsMeta);
    var tableHtml = '<div><div class="ff-quarter-label">' + escapeHtml(q.period_label || q.label || '') + ' (전년 동기 대비 YoY)</div>'
      + '<table class="ff-fund-table"><thead><tr><th>구분</th><th>금액</th><th>YoY</th></tr></thead><tbody>'
      + rows.map(function (r) {
        var cls = r[2] === '-' ? 'ff-flat' : (r[2].indexOf('-') === 0 ? 'ff-sell' : 'ff-buy');
        return '<tr><td>' + r[0] + '</td><td>' + r[1] + '</td><td class="' + cls + '">' + r[2] + '</td></tr>';
      }).join('') + '</tbody></table></div>';

    var chartsHtml = '<div class="ff-fund-charts">'
      + quarterMetricChart('매출액', q.revenue, q.revenue_yoy_pct)
      + quarterMetricChart('영업이익', q.operating_income, q.operating_income_yoy_pct)
      + quarterMetricChart('순이익', q.net_income, q.net_income_yoy_pct)
      + '</div>';
    return basisHtml + '<div class="ff-quarter-cols">' + tableHtml + chartsHtml + '</div>';
  }

  // ---- 종합 점수 요약 박스 (수급/공매도/연기금/기술적 점수 + AI 한줄요약) ----

  var ICHIMOKU_TENKAN_PERIOD = 9, ICHIMOKU_KIJUN_PERIOD = 26, ICHIMOKU_SENKOU_B_PERIOD = 52, ICHIMOKU_DISPLACEMENT = 26;

  function ichimokuPeriodMid(daily, i, period) {
    var start = i - period + 1;
    if (start < 0) return null;
    var hi = -Infinity, lo = Infinity;
    for (var k = start; k <= i; k++) {
      if (daily[k].high > hi) hi = daily[k].high;
      if (daily[k].low < lo) lo = daily[k].low;
    }
    return (hi + lo) / 2;
  }

  // 마지막 거래일 이후 26영업일치 날짜를 만들어 선행스팬(미래로 26일 선행)을 그릴 자리를 마련한다.
  // 공휴일은 고려하지 않는 근사치(주말만 건너뜀) - 캔들이 없는 구간에 참고용 구름 선을 얹는
  // 용도라 실제 거래일과 1~2일 어긋나도 해석에 지장 없음.
  function nextBusinessDates(lastDate, count) {
    var d = new Date(lastDate + 'T00:00:00');
    var out = [];
    while (out.length < count) {
      d.setDate(d.getDate() + 1);
      var dow = d.getDay();
      if (dow === 0 || dow === 6) continue;
      out.push(d.toISOString().slice(0, 10));
    }
    return out;
  }

  // 일목균형표 5선. 전환선(9)/기준선(26)은 daily와 같은 시점에, 선행스팬1·2는 26영업일 뒤,
  // 후행스팬(종가)은 26영업일 전 자리에 그린다.
  // TODO(2026-07-16, 사용자 요청 보류): 구름(선행스팬1·2 사이) 채우기는 Lightweight Charts
  // v4가 "두 선 사이 채우기"를 지원 안 해서 지금은 선 5개만 그린다. 하려면 v5로 올려 커스텀
  // 시리즈 플러그인을 만들어야 하는데, 이 CDN 버전을 종목분석/코스피선물/보조지수/관심지수
  // 등 사이트 전체가 공유해서 쓰고 있어 버전업 시 전체 차트 회귀테스트가 필요함 - 사용자가
  // "to do list로 남기자"고 결정, 지금 당장은 손대지 않음.
  function computeIchimoku(daily) {
    var n = daily.length;
    var tenkan = new Array(n).fill(null);
    var kijun = new Array(n).fill(null);
    for (var i = 0; i < n; i++) {
      tenkan[i] = ichimokuPeriodMid(daily, i, ICHIMOKU_TENKAN_PERIOD);
      kijun[i] = ichimokuPeriodMid(daily, i, ICHIMOKU_KIJUN_PERIOD);
    }
    var futureDates = nextBusinessDates(daily[n - 1].date, ICHIMOKU_DISPLACEMENT);
    function timeAt(idx) { return idx < n ? daily[idx].date : futureDates[idx - n]; }

    var tenkanPts = [], kijunPts = [], senkouAPts = [], senkouBPts = [], chikouPts = [];
    for (var j = 0; j < n; j++) {
      if (tenkan[j] != null) tenkanPts.push({ time: daily[j].date, value: tenkan[j] });
      if (kijun[j] != null) kijunPts.push({ time: daily[j].date, value: kijun[j] });
      if (tenkan[j] != null && kijun[j] != null) {
        senkouAPts.push({ time: timeAt(j + ICHIMOKU_DISPLACEMENT), value: (tenkan[j] + kijun[j]) / 2 });
      }
      var spanB = ichimokuPeriodMid(daily, j, ICHIMOKU_SENKOU_B_PERIOD);
      if (spanB != null) senkouBPts.push({ time: timeAt(j + ICHIMOKU_DISPLACEMENT), value: spanB });
      var laggingIdx = j - ICHIMOKU_DISPLACEMENT;
      if (laggingIdx >= 0) chikouPts.push({ time: daily[laggingIdx].date, value: daily[j].close });
    }

    // "오늘" 자리 위의 구름 상/하단은 26영업일 전 시점에 계산된 선행스팬 값과 같다(선행스팬은
    // 26일 앞서 그려지므로, 오늘 자리에 얹힌 구름은 26일 전 데이터로 만들어진 것) - 점수 계산용.
    var cloudIdx = n - 1 - ICHIMOKU_DISPLACEMENT;
    var todaySenkouA = cloudIdx >= 0 && tenkan[cloudIdx] != null && kijun[cloudIdx] != null
      ? (tenkan[cloudIdx] + kijun[cloudIdx]) / 2 : null;
    var todaySenkouB = cloudIdx >= 0 ? ichimokuPeriodMid(daily, cloudIdx, ICHIMOKU_SENKOU_B_PERIOD) : null;

    return {
      tenkan: tenkanPts, kijun: kijunPts, senkouA: senkouAPts, senkouB: senkouBPts, chikou: chikouPts,
      lastTenkan: tenkan[n - 1], lastKijun: kijun[n - 1],
      todaySenkouA: todaySenkouA, todaySenkouB: todaySenkouB
    };
  }

  // 구름 위/아래(10) + 전환선-기준선 골든/데드(10) + 구름 색 양운/음운(10) = 0~30점.
  // scripts/cloud-vm/pattern_detect.py의 compute_tech_score와 동일 공식으로 유지해야
  // 종목분석/투자시그널 등급이 어긋나지 않는다.
  function computeIchimokuScore(daily) {
    var ichi = computeIchimoku(daily);
    var close = daily[daily.length - 1].close;

    var cloudScore = 0, cloudLabel = '데이터 부족';
    if (ichi.todaySenkouA != null && ichi.todaySenkouB != null) {
      var top = Math.max(ichi.todaySenkouA, ichi.todaySenkouB);
      var bottom = Math.min(ichi.todaySenkouA, ichi.todaySenkouB);
      if (close > top) { cloudScore = 10; cloudLabel = '구름 위'; }
      else if (close < bottom) { cloudScore = 0; cloudLabel = '구름 아래'; }
      else { cloudScore = 5; cloudLabel = '구름 안(혼조)'; }
    }

    var crossScore = 0, crossLabel = '데이터 부족';
    if (ichi.lastTenkan != null && ichi.lastKijun != null) {
      if (ichi.lastTenkan > ichi.lastKijun) { crossScore = 10; crossLabel = '전환선 > 기준선(골든)'; }
      else if (ichi.lastTenkan < ichi.lastKijun) { crossScore = 0; crossLabel = '전환선 < 기준선(데드)'; }
      else { crossScore = 5; crossLabel = '전환선 = 기준선'; }
    }

    var colorScore = 0, colorLabel = '데이터 부족';
    if (ichi.todaySenkouA != null && ichi.todaySenkouB != null) {
      if (ichi.todaySenkouA > ichi.todaySenkouB) { colorScore = 10; colorLabel = '양운(선행스팬1 > 2)'; }
      else if (ichi.todaySenkouA < ichi.todaySenkouB) { colorScore = 0; colorLabel = '음운(선행스팬1 < 2)'; }
      else { colorScore = 5; colorLabel = '중립'; }
    }

    return {
      score: cloudScore + crossScore + colorScore,
      cloud: { score: cloudScore, label: cloudLabel },
      cross: { score: crossScore, label: crossLabel },
      color: { score: colorScore, label: colorLabel },
      lines: ichi
    };
  }

  // 이동평균(25) + 지지선 근접도(15) + 저항선 근접도(15) + 일목균형표(30) + 거래량(15) = 0~100점.
  // (2026-07-22: 거래량을 5번째 항목으로 추가하며 기존 30/20/20/30에서 5점씩 걷어 15점을
  // 새로 배정 - 일목균형표는 이미 3개 신호(구름/교차/색)를 종합한 지표라 30점 그대로 유지).
  // scripts/cloud-vm/pattern_detect.py의 compute_tech_score와 배점을 반드시 일치시킬 것.
  // 차트 데이터(?action=flowChart)가 없으면 null.
  function computeTechnicalScore(chartData) {
    if (!chartData || chartData.error || !chartData.daily || !chartData.daily.length) return null;
    var daily = chartData.daily;
    var close = daily[daily.length - 1].close;
    var ma = chartData.ma || {};
    function lastVal(arr) { return arr && arr.length ? arr[arr.length - 1] : null; }
    var ma5 = lastVal(ma.ma5), ma20 = lastVal(ma.ma20), ma60 = lastVal(ma.ma60);

    var maScore = 0, maLabel = '데이터 부족';
    if (ma5 != null && ma20 != null && ma60 != null) {
      if (ma5 > ma20 && ma20 > ma60) { maScore = 25; maLabel = '정배열'; }
      else if (ma20 > ma60) { maScore = 17; maLabel = '20일선 > 60일선'; }
      else if (ma5 > ma20) { maScore = 8; maLabel = '5일선만 상향'; }
      else { maScore = 0; maLabel = '역배열'; }
    }

    var support = (chartData.levels && chartData.levels.support) || [];
    var supScore = 0, supLabel = '지지선 없음';
    if (support.length) {
      var nearestSup = support.reduce(function (a, b) { return Math.abs(b - close) < Math.abs(a - close) ? b : a; });
      var supGap = (close - nearestSup) / nearestSup * 100;
      if (supGap < 0) { supScore = 0; supLabel = '지지선 이탈'; }
      else if (supGap <= 2) { supScore = 15; supLabel = '지지선 ±2% 이내'; }
      else if (supGap <= 5) { supScore = 9; supLabel = '지지선 ±5% 이내'; }
      else if (supGap <= 8) { supScore = 4; supLabel = '지지선 ±8% 이내'; }
      else { supScore = 0; supLabel = '지지선과 거리 있음'; }
    }

    var resistance = (chartData.levels && chartData.levels.resistance) || [];
    var resScore = 0, resLabel = '저항선 없음';
    if (resistance.length) {
      var nearestRes = resistance.reduce(function (a, b) { return Math.abs(b - close) < Math.abs(a - close) ? b : a; });
      var resGap = (nearestRes - close) / close * 100;
      // "저항 접근 중" 상한(8%)은 지시서 표에 정확한 경계값이 없어 3%(15점) 다음 구간으로 잡은 값
      if (resGap < 0) { resScore = 15; resLabel = '저항 돌파'; }
      else if (resGap <= 3) { resScore = 9; resLabel = '저항 3% 이내'; }
      else if (resGap <= 8) { resScore = 4; resLabel = '저항 접근 중'; }
      else { resScore = 0; resLabel = '저항 아래 멀리'; }
    }

    var ichi = computeIchimokuScore(daily);
    var vol = computeVolumeScore(daily);

    return {
      score: maScore + supScore + resScore + ichi.score + vol.score,
      ma: { score: maScore, label: maLabel },
      support: { score: supScore, label: supLabel },
      resistance: { score: resScore, label: resLabel },
      ichimoku: ichi,
      volume: vol
    };
  }

  function techInterpText(t) {
    if (!t) return '차트 데이터가 부족해 기술적 점수를 계산하지 못했습니다.';
    return '기술적 점수 ' + t.score + '/100 · 이평 ' + t.ma.score + '/25 (' + t.ma.label + ') · 지지 ' + t.support.score + '/15 (' + t.support.label + ') · 저항 ' + t.resistance.score + '/15 (' + t.resistance.label + ') · 일목 ' + t.ichimoku.score + '/30 · 거래량 ' + t.volume.score + '/15';
  }

  // 가격추세 - 2026-07-28 종목뉴스 페이지("종목분석" 요약 패널) 참고 항목. 최근 가격 추세의
  // 강도를 0~100점으로 환산 - 5·20거래일 수익률(chartData.daily, ?action=flowChart 응답을
  // 그대로 재사용)과 5일선 기울기(정배열/역배열과는 별개로 "방향이 막 바뀌었는지"를 봄)를
  // 합산한다. 새 백엔드 없이 이미 있는 차트 데이터만으로 클라이언트에서 계산.
  function computeMomentumScore(chartData) {
    if (!chartData || chartData.error || !chartData.daily || chartData.daily.length < 21) return null;
    var daily = chartData.daily;
    var close = daily[daily.length - 1].close;
    var close5 = daily[daily.length - 6].close;
    var close20 = daily[daily.length - 21].close;
    var ret5 = (close - close5) / close5 * 100;
    var ret20 = (close - close20) / close20 * 100;

    function bandScore(v, bands) {
      for (var i = 0; i < bands.length; i++) {
        if (v >= bands[i][0]) return bands[i][1];
      }
      return 0;
    }
    var ret5Score = bandScore(ret5, [[10, 40], [5, 32], [2, 24], [0, 16], [-2, 8]]);
    var ret20Score = bandScore(ret20, [[20, 35], [10, 28], [5, 21], [0, 14], [-5, 7]]);

    var ma5arr = (chartData.ma && chartData.ma.ma5) || [];
    var slopeScore = 10, slopeLabel = '5일선 데이터 부족';
    if (ma5arr.length >= 6 && ma5arr[ma5arr.length - 1] != null && ma5arr[ma5arr.length - 6] != null) {
      var slope = (ma5arr[ma5arr.length - 1] - ma5arr[ma5arr.length - 6]) / ma5arr[ma5arr.length - 6] * 100;
      if (slope > 1) { slopeScore = 25; slopeLabel = '5일선 상승 전환'; }
      else if (slope > 0) { slopeScore = 15; slopeLabel = '5일선 완만한 상승'; }
      else if (slope > -1) { slopeScore = 8; slopeLabel = '5일선 완만한 하락'; }
      else { slopeScore = 0; slopeLabel = '5일선 하락 전환'; }
    }

    return {
      score: Math.max(0, Math.min(100, Math.round(ret5Score + ret20Score + slopeScore))),
      ret5: ret5,
      ret20: ret20,
      slopeLabel: slopeLabel
    };
  }

  function momentumInterpText(m) {
    if (!m) return '차트 데이터가 부족해 가격추세를 계산하지 못했습니다.';
    var s5 = (m.ret5 >= 0 ? '+' : '') + m.ret5.toFixed(1) + '%';
    var s20 = (m.ret20 >= 0 ? '+' : '') + m.ret20.toFixed(1) + '%';
    return '최근 5일 ' + s5 + ' · 20일 ' + s20 + ' · ' + m.slopeLabel;
  }

  // 외국인/기관 5일·20일 순매매 방향(4개) 각 ±12.5점, 기준 50점 -> 0~100점.
  function computeFlowScore(data) {
    var r = data.rolling || {};
    var f5 = r['5d'] ? r['5d'].foreign : 0;
    var f20 = r['20d'] ? r['20d'].foreign : 0;
    var i5 = r['5d'] ? r['5d'].inst : 0;
    var i20 = r['20d'] ? r['20d'].inst : 0;
    function sgn(v) { return v > 0 ? 1 : v < 0 ? -1 : 0; }
    var score = 50 + 12.5 * (sgn(f5) + sgn(f20) + sgn(i5) + sgn(i20));
    return Math.max(0, Math.min(100, Math.round(score)));
  }

  // 연기금 톤(very_positive~caution) 기준점수 + 연속매매일수 가중치 -> 0~100점.
  function computePensionScore(p) {
    if (!p) return null;
    var base = PENSION_TONE_SCORE[pensionInterpText(p).tone];
    if (base == null) return null;
    var streak = p.streak || { days: 0, direction: 'flat' };
    var days = Math.min(streak.days || 0, 15);
    var adj = streak.direction === 'buy' ? days * 0.7 : streak.direction === 'sell' ? -days * 0.7 : 0;
    return Math.max(0, Math.min(100, Math.round(base + adj)));
  }

  // 2026-07-19: scripts/cloud-vm/invest_signal.py의 compute_credit_score와 완전히 동일한
  // 공식(둘 중 하나만 고치면 두 페이지 등급이 어긋남) - 반대매매 압박 신호를 "높을수록
  // 안전"인 0~100으로 환산(플래그 없음=100, 가능성=40, 강함=10).
  function computeCreditScore(credit) {
    if (!credit || !credit.signal) return null;
    var sig = credit.signal;
    if (!sig.flag) return 100;
    return (sig.label || '').indexOf('강함') !== -1 ? 10 : 40;
  }

  // 2026-07-19: scripts/cloud-vm/invest_signal.py의 compute_fundamental_score와 동일 공식.
  // DART 연간 재무(ROE 60%+부채비율 40%)만 사용 - PER/PBR은 배치가 라이브 시세를 안 불러와서
  // 제외(두 페이지가 항상 같은 입력으로 계산 가능해야 함). fundamentals.annual이 없으면(DART
  // 미제출 등) null -> computeVerdict가 중립(50점)으로 채운다.
  function computeFundamentalScore(fundamentals) {
    var annual = fundamentals && fundamentals.fundamentals && fundamentals.fundamentals.annual;
    if (!annual) return null;
    var roe = annual.latest_roe_pct, debt = annual.latest_debt_ratio_pct;
    if (roe == null && debt == null) return null;
    var roeScore = roe != null ? (roe >= 15 ? 100 : roe >= 10 ? 80 : roe >= 5 ? 60 : roe >= 0 ? 40 : 20) : 50;
    var debtScore = debt != null ? (debt <= 50 ? 100 : debt <= 100 ? 80 : debt <= 150 ? 60 : debt <= 200 ? 40 : 20) : 50;
    return Math.round(roeScore * 0.6 + debtScore * 0.4);
  }

  // computeFlowScore와 완전히 같은 신호(5·20일 롤링 합산 부호 4개)로 설명 문구를 만들어서
  // "오늘의 수급" 행의 점수와 설명이 절대 어긋나지 않게 한다(예: 100점인데 "방향이 뚜렷하지
  // 않다"고 나오는 모순 방지) - flowInterpText(아래, streak 기준)는 상단 배지 전용이고
  // 이 둘을 같은 자리에 섞어 쓰면 안 된다.
  function flowScoreInterpText(data) {
    var r = data.rolling || {};
    var f5 = r['5d'] ? r['5d'].foreign : 0;
    var f20 = r['20d'] ? r['20d'].foreign : 0;
    var i5 = r['5d'] ? r['5d'].inst : 0;
    var i20 = r['20d'] ? r['20d'].inst : 0;
    function sgn(v) { return v > 0 ? 1 : v < 0 ? -1 : 0; }
    var total = sgn(f5) + sgn(f20) + sgn(i5) + sgn(i20); // computeFlowScore의 score = 50 + 12.5*total과 동일 신호
    if (total >= 3) return '최근 5·20일 외국인·기관 수급이 뚜렷한 순매수 우위입니다.';
    if (total >= 1) return '최근 5·20일 외국인·기관 수급이 순매수 쪽으로 다소 기울어 있습니다.';
    if (total <= -3) return '최근 5·20일 외국인·기관 수급이 뚜렷한 순매도 우위입니다.';
    if (total <= -1) return '최근 5·20일 외국인·기관 수급이 순매도 쪽으로 다소 기울어 있습니다.';
    return '최근 5·20일 외국인·기관 수급이 혼조세입니다.';
  }

  // 상단 배지(색·톤)와 해석 문구가 같은 방향 판정을 쓰도록 하는 공용 헬퍼.
  // 예전엔 streak.direction(최신일부터 역순 연속 방향)을 그대로 썼는데, 그러면 4일 연속
  // 순매수하다 오늘 하루만 반대매매가 나와도 streak이 "1일 순매도"로 리셋되면서 곧바로
  // 중립으로 떨어지는 문제가 있었다(2026-07-23 사용자 리포트: 신일전기 - 외국인이 5일 누적
  // +51,876주 순매수인데 당일 -4,952주 하나 때문에 "방향이 뚜렷하지 않다"로 표시됨).
  // streak이 짧으면(3일 미만) 노이즈로 보고 5일 합산 부호로 스무딩하고, streak이 3일
  // 이상 이어졌다면(=frgnSignal의 "5일 중 3일 이상" 연속성 기준과 동일선상) 이미 노이즈가
  // 아니라 실제 흐름이므로 raw streak을 그대로 신뢰한다.
  function flowDirection(kind, data) {
    var st = (data.streak && data.streak[kind]) || { direction: 'flat', days: 0 };
    if (st.direction !== 'flat' && st.days >= 3) return st.direction;
    var v5 = data.rolling && data.rolling['5d'] ? data.rolling['5d'][kind] : 0;
    if (v5 > 0) return 'buy';
    if (v5 < 0) return 'sell';
    return st.direction;
  }

  // "오늘의 수급" 행(flowScoreInterpText, rolling 5·20일 기준)과는 별개로 상단 배지 전용
  // 문구 - flowDirection과 같은 방향 판정을 써서 배지·문구가 항상 같은 결론을 가리키게 한다.
  function flowInterpText(data) {
    var f = flowDirection('foreign', data);
    var i = flowDirection('inst', data);
    if (f === 'buy' && i === 'buy') return '외국인과 기관이 동반 순매수하며 수급이 양호합니다.';
    if (f === 'buy' && i === 'sell') return '외국인은 순매수, 기관은 순매도로 엇갈리고 있습니다.';
    if (f === 'sell' && i === 'buy') return '기관은 순매수, 외국인은 순매도로 엇갈리고 있습니다.';
    if (f === 'sell' && i === 'sell') return '외국인과 기관이 동반 순매도하며 수급이 약화되고 있습니다.';
    return '외국인·기관 수급 방향이 뚜렷하지 않습니다.';
  }

  // flowInterpText와 같은 flowDirection 기준으로 색·배지 톤을 정해서 문구와 절대 어긋나지 않게 한다.
  function flowTone(data) {
    var f = flowDirection('foreign', data);
    var i = flowDirection('inst', data);
    if (f === 'buy' && i === 'buy') return { tone: 'positive', label: '긍정' };
    if (f === 'sell' && i === 'sell') return { tone: 'caution', label: '주의' };
    return { tone: 'neutral', label: '중립' };
  }

  function shortInterpText(s, l) {
    if (!s || !s.pressure) return '공매도 데이터가 없는 종목입니다.';
    var label = s.pressure.grade.label;
    var parts = ['거래비중 ' + fmtPct(s.today_ratio_pct)];
    if (s.days_to_cover != null) parts.push('Days to Cover ' + s.days_to_cover.toFixed(1) + '일');
    if (l && l.balance_change_pct != null) parts.push('대차잔고 ' + fmtSignedPct(l.balance_change_pct));
    var base = parts.join(' · ') + '로 압박 ' + label + ' 수준입니다.';
    var gate = s.pressure.danger_gate;
    if (gate && gate.triggered) {
      base += ' KRX 공매도 과열종목 지정 + 최근 5거래일 ' + fmtSignedPct(gate.price_decline_pct)
        + ' 하락 + 공매도·대차 물량 증가가 겹쳐 실제 하락 압력으로 확인돼 등급을 위험으로 올렸습니다.';
    }
    return base;
  }

  // 연기금 해석(긍정/중립/부정 판정 + 근거 문구) - 예전엔 백엔드가 "N일 연속"만 반복하는
  // 문구를 내려줬는데, 실제 순매수 금액이 없어 "왜 이 판정인지" 근거가 빈약하다는 피드백
  // (2026-07-19)으로 shortInterpText와 같은 패턴(원자료만 서버가 주고 문구는 여기서 조립,
  // fmtSignedWon으로 실제 금액을 근거에 넣음)으로 프론트로 이관.
  function pensionInterpText(p) {
    if (!p) return { tone: 'neutral', label: '-', text: '연기금 데이터가 없는 종목입니다.' };
    var streak = p.streak || { days: 0, direction: 'flat' };
    var amt5 = fmtSignedWon(p.net_5d) + '원';
    if (streak.direction === 'buy' && streak.days >= 5) {
      return {
        tone: 'very_positive', label: '매우 긍정',
        text: '연기금이 ' + streak.days + '일 연속 순매수 중이며 최근 5일간 ' + amt5 + '을 사들였습니다. '
          + '연기금은 장기·안정 지향 자금이라 방향성이 오래 유지될수록 신뢰도가 높은 신호로 봅니다.'
      };
    }
    if (streak.direction === 'buy') {
      return {
        tone: 'neutral_positive', label: '중립~긍정',
        text: '연기금이 ' + streak.days + '일째 순매수 중입니다(최근 5일 ' + amt5 + '). 연속성이 아직 짧아 방향 전환 여부는 더 지켜봐야 합니다.'
      };
    }
    if (streak.direction === 'sell' && streak.days >= 5) {
      return {
        tone: 'caution', label: '비중 축소 가능성',
        text: '연기금이 ' + streak.days + '일 연속 순매도 중이며 최근 5일간 ' + amt5 + '을 팔았습니다. 장기 자금이 지속적으로 비중을 줄이고 있다는 신호로 해석될 수 있습니다.'
      };
    }
    if (streak.direction === 'sell') {
      return {
        tone: 'neutral', label: '중립',
        text: '연기금이 ' + streak.days + '일째 순매도 중이나(최근 5일 ' + amt5 + ') 연속성은 아직 짧습니다.'
      };
    }
    return {
      tone: 'neutral', label: '중립',
      text: '최근 연기금 매매 방향성이 뚜렷하지 않습니다(최근 20일 순매매 ' + fmtSignedWon(p.net_20d) + '원).'
    };
  }

  // 종합점수 = 수급x0.37 + 외국인/기관x0.23 + 기술적x0.17 + 공매도x0.08 + 연기금x0.04
  // + 반대매매x0.03 + 펀더멘탈x0.08 (2026-07-19: 반대매매·펀더멘탈 신규 추가, 기존 5개는
  // 비례 축소 - scripts/cloud-vm/invest_signal.py와 동일 가중치, "오늘의 투자시그널"
  // 페이지 점수와 항상 일치해야 해서 두 곳을 항상 같이 고칠 것).
  // 데이터 없는 항목은 평균 대신 중립(50)으로 채워서 - 있는 항목만으로 재계산해
  // 가중치 배분이 흔들리는 것보다 "이 종목은 정보가 부족해 중립"이 더 예측 가능하다.
  var SCORE_WEIGHTS = {
    flow: 0.37, foreignInst: 0.23, tech: 0.17, short: 0.08, pension: 0.04,
    credit: 0.03, fundamental: 0.08
  };

  function scoreToStars(score) {
    if (score == null) return null;
    return Math.max(0, Math.min(5, Math.round(score / 20 * 2) / 2));
  }

  // 지시서 추천 기준표: 4.5~5.0 적극매수 / 3.8~4.4 매수우위 / 2.8~3.7 보유 / 1.8~2.7 비중축소 / 0~1.7 매도
  function starRecommendation(stars) {
    if (stars == null) return { label: '판단 보류', cls: 'ff-flat' };
    if (stars >= 4.5) return { label: '적극 매수', cls: 'ff-buy' };
    if (stars >= 3.8) return { label: '매수 우위', cls: 'ff-buy' };
    if (stars >= 2.8) return { label: '보유', cls: 'ff-flat' };
    if (stars >= 1.8) return { label: '비중축소', cls: 'ff-sell' };
    return { label: '매도', cls: 'ff-sell' };
  }

  // ★ 5개를 겹쳐서 (점수/5*100)%만큼만 금색으로 잘라 보여주는 방식 - 0.5단위 부분 채움 표현.
  function starsHtml(stars, extraCls) {
    if (stars == null) return '<span class="ff-stars' + (extraCls ? ' ' + extraCls : '') + '">-</span>';
    var pct = (stars / 5 * 100).toFixed(1);
    return '<span class="ff-stars' + (extraCls ? ' ' + extraCls : '') + '" style="--ff-star-pct:' + pct + '%">★★★★★</span>';
  }

  // 외국인·기관 수급 카드의 연속매매(streak) 방향·일수를 0~100 점수로 환산한다.
  // "오늘의 수급"(flowScore)은 5·20일 롤링 합산 부호 기반의 단기 신호이고, 이건
  // "최근 며칠째 같은 방향이 이어지는가"라는 지속성 신호라 서로 다른 항목으로 취급한다.
  function computeForeignInstScore(data) {
    var streak = data.streak || {};
    function dirScore(st) {
      if (!st || st.direction === 'flat') return 0;
      var days = Math.min(st.days || 0, 10);
      return (st.direction === 'buy' ? 1 : -1) * (10 + days * 3);
    }
    var score = 50 + (dirScore(streak.foreign) + dirScore(streak.inst)) / 2;
    return Math.max(0, Math.min(100, Math.round(score)));
  }

  function foreignInstDescText(data) {
    var streak = data.streak || {};
    function seg(label, st) {
      st = st || { days: 0, direction: 'flat' };
      if (st.direction === 'flat') return label + ' 방향 뚜렷하지 않음';
      return label + ' ' + st.days + '일 연속 ' + (st.direction === 'buy' ? '순매수' : '순매도');
    }
    return seg('외국인', streak.foreign) + ' · ' + seg('기관', streak.inst);
  }

  // 가중치 기반 종합점수 -> 별점(0~5, 0.5단위) -> 추천 라벨. 100점 평균 대신 가중합을
  // 쓰는 이유: 단순 평균은 항목 5개가 다 비슷한 무게로 섞여 변별력이 떨어진다(지시서 피드백).
  // 지시서 예시(수급75·외국인기관85·기술적30·공매도49·연기금22 -> 63.25점) 그대로 검증됨:
  // 화면에 표시되는 점수를 방향 보정 없이 그대로 가중합한다(공매도 점수도 raw 값을 그대로 사용).
  function computeVerdict(flowScore, foreignInstScore, techScoreObj, shortScore, pensionScore, creditScore, fundamentalScore) {
    var techVal = techScoreObj && techScoreObj.score != null ? techScoreObj.score : null;
    var vals = {
      flow: flowScore != null ? flowScore : 50,
      foreignInst: foreignInstScore != null ? foreignInstScore : 50,
      tech: techVal != null ? techVal : 50,
      short: shortScore != null ? shortScore : 50,
      pension: pensionScore != null ? pensionScore : 50,
      credit: creditScore != null ? creditScore : 50,
      fundamental: fundamentalScore != null ? fundamentalScore : 50
    };
    var composite = vals.flow * SCORE_WEIGHTS.flow
      + vals.foreignInst * SCORE_WEIGHTS.foreignInst
      + vals.tech * SCORE_WEIGHTS.tech
      + vals.short * SCORE_WEIGHTS.short
      + vals.pension * SCORE_WEIGHTS.pension
      + vals.credit * SCORE_WEIGHTS.credit
      + vals.fundamental * SCORE_WEIGHTS.fundamental;
    var stars = scoreToStars(composite);
    var rec = starRecommendation(stars);
    return { score: composite, stars: stars, label: rec.label, cls: rec.cls };
  }

  function fundamentalInterpText(fundamentals) {
    var annual = fundamentals && fundamentals.fundamentals && fundamentals.fundamentals.annual;
    if (!annual) return '재무 데이터가 없는 종목입니다(공시 미제출 또는 아직 배치 스캔 전).';
    var parts = [];
    if (annual.latest_roe_pct != null) parts.push('ROE ' + fmtPct(annual.latest_roe_pct));
    if (annual.latest_debt_ratio_pct != null) parts.push('부채비율 ' + fmtPct(annual.latest_debt_ratio_pct));
    return parts.length ? parts.join(' · ') + ' 기준입니다.' : '재무 데이터가 불완전합니다.';
  }

  // 2주 스윙 판정은 별점·합산점수와 분리한다. 배치의 swing_model.py와 같은
  // 국면 순서(상승/변곡/보류/하방)를 브라우저에서도 재현해 온디맨드 분석과
  // 전종목 배치가 같은 행동 문장을 보여주도록 한다. 224일선은 표시·장기
  // 참고값으로만 남기고 4주 행동을 직접 뒤집지 않는다.
  function swingChartRegime(daily) {
    daily = (daily || []).filter(function (row) { return finiteNumber(row.close) != null; });
    var closes = daily.map(function (row) { return Number(row.close); });
    function ma(period, end) {
      if (end + 1 < period) return null;
      var sum = 0;
      for (var i = end - period + 1; i <= end; i++) sum += Number(daily[i].close);
      return sum / period;
    }
    function slope(period, lookback) {
      var now = ma(period, daily.length - 1), before = ma(period, daily.length - 1 - lookback);
      return now == null || before == null || !before ? 0 : (now - before) / Math.abs(before);
    }
    var ma5 = ma(5, daily.length - 1), ma20 = ma(20, daily.length - 1), ma60 = ma(60, daily.length - 1);
    var ma224 = ma(224, daily.length - 1), current = Number(daily[daily.length - 1].close);
    if (daily.length < 60 || ma20 == null || ma60 == null) {
      return { key: 'neutral', label: '횡보·판단 보류', confidence: 'low', turningPoint: 'unknown',
        reasons: ['5·20·60일선 계산에 필요한 일봉이 부족합니다.'], invalidation: '일봉 데이터 60개 이상 확보 후 재판정',
        ma: { ma5: ma5, ma20: ma20, ma60: ma60, ma224: ma224 },
        currentRegime: { key: 'neutral', label: '횡보·수렴' },
        recentEvent: { key: 'none', label: '이벤트 없음', stage: 'none' }, auxiliaryStates: [] };
    }
    var s20 = slope(20, 5), s60 = slope(60, 10), s5 = slope(5, 3);
    var prev = daily.slice(Math.max(0, daily.length - 15), Math.max(0, daily.length - 5)).map(function (r) { return Number(r.close); });
    var recent = daily.slice(Math.max(0, daily.length - 5)).map(function (r) { return Number(r.close); });
    var prevLow = Math.min.apply(Math, prev), prevHigh = Math.max.apply(Math, prev);
    var recentLow = Math.min.apply(Math, recent), recentHigh = Math.max.apply(Math, recent);
    var oldLow = Math.min.apply(Math, daily.slice(-12, -5).map(function (r) { return Number(r.close); }));
    var oldHigh = Math.max.apply(Math, daily.slice(-12, -5).map(function (r) { return Number(r.close); }));
    var higherLow = recentLow > oldLow * 1.005, lowerHigh = recentHigh < oldHigh * 0.995;
    var rebound = current / prevLow - 1, retreat = current / prevHigh - 1;
    var upSignals = [rebound >= 0.03, s5 > 0.002, higherLow, current >= ma20];
    var downSignals = [retreat <= -0.03, s5 < -0.002, lowerHigh, current <= ma20];
    var upCount = upSignals.filter(Boolean).length, downCount = downSignals.filter(Boolean).length;
    var upTrend = ma5 != null && ma5 >= ma20 && ma20 >= ma60 && current >= ma20 && s20 >= 0.002 && s60 >= -0.001;
    var downTrend = ma5 != null && ma5 <= ma20 && ma20 <= ma60 && current <= ma20 && s20 <= -0.002 && s60 <= 0.001;
    var key, turningPoint, confidence;
    if (upTrend) { key = 'uptrend'; turningPoint = 'confirmed'; confidence = 'high'; }
    else if (downTrend) { key = 'downtrend'; turningPoint = 'confirmed'; confidence = 'high'; }
    else if (upCount >= 2 && downCount < 2) { key = 'upturn'; turningPoint = upCount >= 3 && current >= ma20 ? 'confirmed' : 'detected'; confidence = turningPoint === 'confirmed' ? 'medium' : 'low'; }
    else if (downCount >= 2 && upCount < 2) { key = 'downturn'; turningPoint = downCount >= 3 && current <= ma20 ? 'confirmed' : 'detected'; confidence = turningPoint === 'confirmed' ? 'medium' : 'low'; }
    else { key = 'neutral'; turningPoint = 'none'; confidence = 'low'; }
    var currentKey = key === 'uptrend' ? 'uptrend' : key === 'downtrend' ? 'downtrend' : 'neutral';
    var currentRegime = { key: currentKey, label: currentKey === 'uptrend' ? '상승 추세' : currentKey === 'downtrend' ? '하락 추세' : '횡보·수렴' };
    var eventLabels = { none: '이벤트 없음', upturn_detected: '상방 변곡 감지', upturn_confirmed: '상방 변곡 확정', uptrend_resume: '상승 추세 재개', downturn_detected: '하방 변곡 감지', downturn_confirmed: '하방 변곡 확정', downtrend_resume: '하락 추세 재개', breakout: '상단 돌파', breakdown: '하단 이탈', compression: '수렴·압축', overheated: '과열·소진', fake_breakout: '페이크 돌파', fake_breakdown: '페이크 이탈', exhaustion: '하락 소진 감지' };
    function event(key, stage) { return { key: key, label: eventLabels[key], stage: stage || 'none' }; }
    var recentEvent = event('none');
    if (closes.length >= 24) {
      var reference = closes.slice(-23, -3), refHigh = Math.max.apply(Math, reference), refLow = Math.min.apply(Math, reference);
      if (closes[closes.length - 3] > refHigh * 1.01 && current <= refHigh * 1.01) recentEvent = event('fake_breakout', 'confirmed');
      else if (closes[closes.length - 3] < refLow * .99 && current >= refLow * .99) recentEvent = event('fake_breakdown', 'confirmed');
    }
    if (recentEvent.key === 'none' && closes.length >= 22) {
      var prior = closes.slice(-21, -1), rangeHigh = Math.max.apply(Math, prior), rangeLow = Math.min.apply(Math, prior), previous = closes[closes.length - 2];
      if (current > rangeHigh * 1.01 && previous <= rangeHigh * 1.01) recentEvent = event('breakout', 'confirmed');
      else if (current < rangeLow * .99 && previous >= rangeLow * .99) recentEvent = event('breakdown', 'confirmed');
    }
    if (recentEvent.key === 'none' && key === 'upturn') recentEvent = event(turningPoint === 'confirmed' ? 'upturn_confirmed' : 'upturn_detected', turningPoint);
    else if (recentEvent.key === 'none' && key === 'downturn') recentEvent = event(turningPoint === 'confirmed' ? 'downturn_confirmed' : 'downturn_detected', turningPoint);
    else if (recentEvent.key === 'none' && currentKey === 'uptrend' && closes.slice(-10, -1).some(function (value) { return value < ma20; }) && current >= ma20 && s5 > 0) recentEvent = event('uptrend_resume', 'confirmed');
    else if (recentEvent.key === 'none' && currentKey === 'downtrend') recentEvent = event('downtrend_resume', 'confirmed');
    var auxiliaryStates = [];
    if (currentKey === 'uptrend' && ((current / ma20 - 1 >= .08) || (closes.length >= 21 && closes[closes.length - 1] / closes[closes.length - 21] - 1 >= .15))) auxiliaryStates.push(event('overheated', 'confirmed'));
    var exhaustionStart = closes.length >= 21 ? closes[closes.length - 21] : closes[closes.length - 11];
    var exhaustionEnd = closes.length >= 21 ? closes[closes.length - 11] : closes[closes.length - 1];
    if (currentKey === 'downtrend' && closes.length >= 11 && exhaustionEnd / exhaustionStart - 1 <= -.08 && closes[closes.length - 1] / closes[closes.length - 6] - 1 >= -.03) auxiliaryStates.push(event('exhaustion', 'detected'));
    if (recentEvent.key.indexOf('fake_') === 0) auxiliaryStates = [];
    auxiliaryStates = auxiliaryStates.slice(0, 2);
    var labels = { uptrend: '상승 지속', upturn: '상방 변곡', neutral: '횡보·판단 보류', downturn: '하방 변곡', downtrend: '하락 지속' };
    var invalidation = { uptrend: '20일선 이탈 후 회복 실패', upturn: '반등 저점 이탈 또는 20일선 회복 실패', neutral: '20일선 위 안착 또는 하향 이탈로 국면 재판정', downturn: '최근 반등 고점 돌파 및 20일선 회복', downtrend: '20일선 회복 후 안착' };
    return { key: key, label: labels[key], confidence: confidence, turningPoint: turningPoint,
      reasons: ['5·20·60일선 ' + Math.round(ma5) + ' / ' + Math.round(ma20) + ' / ' + Math.round(ma60), '20일선 5거래일 변화 ' + (s20 * 100).toFixed(2) + '%'].concat(higherLow ? ['최근 저점이 이전 저점보다 높음'] : []).concat(ma224 != null ? ['224일선은 장기 추세 참고값으로만 사용'] : []),
      invalidation: invalidation[key], ma: { ma5: ma5, ma20: ma20, ma60: ma60, ma224: ma224 }, signals: { up: upCount, down: downCount },
      currentRegime: currentRegime, recentEvent: recentEvent, mainEvent: recentEvent, auxiliaryStates: auxiliaryStates };
  }

  function swingWaveStructure(daily, chart) {
    daily = (daily || []).filter(function (row) { return finiteNumber(row.close) != null; });
    var closes = daily.map(function (row) { return Number(row.close); });
    function ma(period, end) {
      if (end + 1 < period) return null;
      var total = 0;
      for (var i = end - period + 1; i <= end; i++) total += closes[i];
      return total / period;
    }
    function slope(period, lookback) {
      var now = ma(period, closes.length - 1), before = ma(period, closes.length - 1 - lookback);
      return now == null || before == null || !before ? 0 : (now - before) / Math.abs(before);
    }
    // 2026-08-20: swingChartRegime()의 같은 이름 헬퍼들은 그 함수 스코프에만 있어 여기선 안
    // 보이는데(별개 함수), 아래 shortSignal/ma20Slope 판정이 이 함수 이름들을 그대로
    // 참조하고 있었다 - "crossedAbove is not defined"에 이어 "slopeAt is not defined"까지
    // 같은 패턴의 ReferenceError로 종목분석 수급 조회가 계속 실패했다(사용자 리포트 2건).
    // swingChartRegime과 같은 로직을 이 함수 자신의 ma/closes로 재정의한다. 이 두 함수가
    // swingChartRegime의 지역 헬퍼를 참조하는 나머지 자리(event/ma/slope 등)는 이미 각자
    // 지역 정의가 있어 문제없음을 확인했다(2708~2709줄 부근 전체 재검토).
    function crossedAbove(period) {
      var previousMa = ma(period, closes.length - 2), currentMa = ma(period, closes.length - 1);
      return previousMa != null && currentMa != null
        && closes[closes.length - 2] < previousMa && closes[closes.length - 1] >= currentMa;
    }
    function slopeAt(period, lookback, end) {
      var now = ma(period, end), before = ma(period, end - lookback);
      return now == null || before == null || !before ? 0 : (now - before) / Math.abs(before);
    }
    function key(fastPeriod, slowPeriod, longPeriod) {
      if (closes.length < Math.max(slowPeriod, longPeriod || 0)) return 'insufficient';
      var fast = ma(fastPeriod, closes.length - 1), slow = ma(slowPeriod, closes.length - 1), long = longPeriod ? ma(longPeriod, closes.length - 1) : null;
      var fastSlope = slope(fastPeriod, fastPeriod <= 20 ? 5 : 10), slowSlope = slope(slowPeriod, slowPeriod <= 60 ? 10 : 20), current = closes[closes.length - 1];
      if (longPeriod) {
        if (current >= slow && fast >= slow && slow >= long && slowSlope >= -.002) return 'uptrend';
        if (current <= slow && fast <= slow && slow <= long && slowSlope <= .002) return 'downtrend';
        return 'neutral';
      }
      if (fastPeriod === 20 && slowPeriod === 60) {
        if (fast >= slow && slowSlope >= -.005) return 'uptrend';
        if (fast <= slow && slowSlope <= .005) return 'downtrend';
        return 'neutral';
      }
      if (fast >= slow && fastSlope >= .001 && slowSlope >= -.003) return 'uptrend';
      if (fast <= slow && fastSlope <= -.001 && slowSlope <= .003) return 'downtrend';
      return 'neutral';
    }
    var labels = { uptrend: '상승 추세', downtrend: '하락 추세', neutral: '횡보·수렴', insufficient: '데이터 부족' };
    function wave(layer, waveKey, minimum, basis) {
      return { layer: layer, key: waveKey, label: waveKey === 'insufficient' && layer === 'big' ? '장기 데이터 부족' : labels[waveKey], available: waveKey !== 'insufficient', sampleDays: closes.length, minRequired: minimum, basis: basis };
    }
    var bigKey = key(60, 120, 224), midKey = key(20, 60), smallKey = key(5, 20);
    var big = wave('big', bigKey, 224, '60·120·224일선과 장기 고점·저점');
    var mid = wave('mid', midKey, 60, '20·60일선과 4~12주 흐름');
    var small = wave('small', smallKey, 20, '5·20일선과 최근 1~4주 흐름');
    var eventLabels = { none: '이벤트 없음', upturn_detected: '상방 변곡 감지', upturn_confirmed: '상방 변곡 확정', uptrend_resume: '상승 추세 재개', downturn_detected: '하방 변곡 감지', downturn_confirmed: '하방 변곡 확정', downtrend_resume: '하락 추세 재개', breakout: '상단 돌파', breakdown: '하단 이탈', fake_breakout: '페이크 돌파', fake_breakdown: '페이크 이탈', ma5_recovery: '5일선 회복', ma20_breakout: '20일선 돌파' };
    function layerEvent(layer, item) {
      item = item || { key: 'none', label: '이벤트 없음', stage: 'none' };
      return { layer: layer, key: item.key || 'none', label: '[' + (layer === 'big' ? '장기' : layer === 'mid' ? '중기' : '단기') + '] ' + (item.label || eventLabels[item.key] || '이벤트 없음'), stage: item.stage || 'none' };
    }
    function priorKey(values, fastPeriod, slowPeriod, longPeriod) {
      if (values.length < Math.max(slowPeriod, longPeriod || 0)) return 'insufficient';
      var saved = closes; closes = values; var result = key(fastPeriod, slowPeriod, longPeriod); closes = saved; return result;
    }
    var midEvent = { key: 'none', label: '이벤트 없음', stage: 'none' };
    if (midKey !== 'insufficient' && closes.length >= 65 && priorKey(closes.slice(0, -5), 20, 60) !== midKey) midEvent = { key: midKey === 'uptrend' ? 'uptrend_resume' : 'downturn_confirmed', label: eventLabels[midKey === 'uptrend' ? 'uptrend_resume' : 'downturn_confirmed'], stage: 'confirmed' };
    var shortSignal = { key: 'none', label: '이벤트 없음', stage: 'none' };
    if (closes.length >= 6) {
      var previousMa5 = ma(5, closes.length - 2), currentMa5 = ma(5, closes.length - 1);
      if (previousMa5 != null && currentMa5 != null && closes[closes.length - 2] < previousMa5 && closes[closes.length - 1] >= currentMa5) shortSignal = { key: 'ma5_recovery', label: eventLabels.ma5_recovery, stage: 'confirmed' };
    }
    if (shortSignal.key === 'none' && crossedAbove(20)) shortSignal = { key: 'ma20_breakout', label: eventLabels.ma20_breakout, stage: 'confirmed' };
    var shortTransition = (shortSignal.key === 'ma5_recovery' || shortSignal.key === 'ma20_breakout') && slope(5, 3) > 0;
    var ma20Slope = slope(20, 5), priorMa20Slope = slopeAt(20, 5, closes.length - 6);
    var ma60Slope = slope(60, 10), priorMa60Slope = slopeAt(60, 10, closes.length - 11);
    var currentMa20 = ma(20, closes.length - 1), currentMa224 = ma(224, closes.length - 1);
    var midTransition = currentMa20 != null && closes[closes.length - 1] >= currentMa20
      && (ma20Slope >= 0 || ma20Slope > priorMa20Slope)
      && (ma60Slope >= 0 || ma60Slope > priorMa60Slope);
    var longTransition = currentMa224 != null && closes[closes.length - 1] >= currentMa224 && bigKey === 'uptrend';
    var transitions = {
      short: { active: shortTransition, label: shortTransition ? '단기 전환 후보' : '단기 전환 없음', basis: '5일선 회복 또는 20일선 돌파 AND 5일선 상승' },
      mid: { active: midTransition, label: midTransition ? '중기 전환 후보' : '중기 전환 없음', basis: '종가 20일선 위 AND 20일선 방향 개선 AND 60일선 하락 둔화 또는 상승' },
      long: { active: longTransition, label: longTransition ? '장기 추세 확정' : '장기 정배열 미확인', basis: '60일선·120일선·224일선 정배열 AND 종가 224일선 위' }
    };
    var smallEvent = chart.recentEvent || { key: 'none', label: '이벤트 없음', stage: 'none' };
    if (smallEvent.key === 'none' && smallKey !== 'insufficient' && closes.length >= 25 && priorKey(closes.slice(0, -3), 5, 20) !== smallKey) smallEvent = { key: smallKey === 'uptrend' ? 'uptrend_resume' : 'downturn_confirmed', label: eventLabels[smallKey === 'uptrend' ? 'uptrend_resume' : 'downturn_confirmed'], stage: 'confirmed' };
    var events = [];
    if (midEvent.key !== 'none') events.push(layerEvent('mid', midEvent));
    if (smallEvent.key !== 'none') events.push(layerEvent('small', smallEvent));
    var diagnosis, actionKey;
    var smallUpturn = smallEvent.key === 'upturn_detected' || smallEvent.key === 'upturn_confirmed';
    if (bigKey === 'insufficient') { diagnosis = '장기 데이터 부족'; actionKey = 'insufficient'; }
    else if (bigKey === 'uptrend' && midKey === 'uptrend' && smallKey === 'uptrend' && smallUpturn) { diagnosis = '상승 추세 내 단기 상방 변곡 · 확인 대기'; actionKey = 'observe'; }
    else if (bigKey === 'uptrend' && midKey === 'uptrend' && smallKey === 'uptrend') { diagnosis = '장기·중기·단기 추세 정렬'; actionKey = 'pullback_candidate'; }
    else if (bigKey === 'uptrend' && midKey === 'uptrend' && smallKey === 'downtrend') { diagnosis = '상승 추세 내 정상 조정'; actionKey = 'observe'; }
    else if (bigKey === 'uptrend' && midKey === 'downtrend' && smallKey === 'uptrend') { diagnosis = '중기 조정 중 반등 · 중기 확인 대기'; actionKey = 'wait_mid_confirmation'; }
    else if (shortTransition) { diagnosis = '단기 전환 후보 · 중기 확인 대기'; actionKey = 'short_transition_candidate'; }
    else if (midTransition) { diagnosis = '중기 전환 후보 · 장기 확인 대기'; actionKey = 'mid_transition_candidate'; }
    else if (bigKey === 'downtrend' && midKey === 'downtrend' && smallKey === 'uptrend') { diagnosis = '하락 추세 안의 기술적 반등'; actionKey = 'prohibited_rebound'; }
    else if (bigKey === 'downtrend' && midKey === 'uptrend' && smallKey === 'uptrend') { diagnosis = '역추세 반등 · 고위험 관찰'; actionKey = 'high_risk_observe'; }
    else if (bigKey === 'neutral' && midKey === 'neutral' && smallKey === 'uptrend') { diagnosis = '돌파 확인 대기'; actionKey = 'wait_breakout'; }
    else if (bigKey === 'neutral' && midKey === 'neutral' && smallKey === 'downtrend') { diagnosis = '하단 이탈 · 신규 진입 금지'; actionKey = 'prohibited_breakdown'; }
    else if (midKey === 'downtrend') { diagnosis = '중기 하락 · 신규 진입 금지'; actionKey = 'prohibited'; }
    else if (midKey === 'neutral') { diagnosis = '중기 방향 확인 대기'; actionKey = 'observe'; }
    else { diagnosis = '추세 방향 확인 대기'; actionKey = 'observe'; }
    small.event = layerEvent('small', smallEvent); mid.event = layerEvent('mid', midEvent);
    return { big: big, mid: mid, small: small, shortSignal: shortSignal, transitions: transitions, diagnosis: diagnosis, actionKey: actionKey, recentEvents: events.slice(-6) };
  }

  function buildSwingAssessment(data, entry, chartData, fundamentalScore) {
    var daily = chartData && chartData.daily ? chartData.daily : [];
    var chart = swingChartRegime(daily);
    var waves = swingWaveStructure(daily, chart);
    var flowScore = computeFlowScore(data), foreignInstScore = computeForeignInstScore(data);
    var momentumScore = (flowScore + foreignInstScore) / 2;
    var momentum = momentumScore >= 65 ? '강화' : momentumScore < 40 ? '약화' : '중립';
    var fundamental = fundamentalScore == null ? '데이터 부족' : fundamentalScore >= 65 ? '지지' : fundamentalScore < 40 ? '부담' : '중립';
    var shortP = entry && entry.short && entry.short.pressure;
    var credit = entry && entry.credit && entry.credit.signal;
    var flags = [];
    if (shortP && shortP.danger_gate && shortP.danger_gate.triggered) flags.push('공매도 과열·가격하락·대차증가 동시 확인');
    else if (shortP && shortP.score != null && shortP.score < 35) flags.push('공매도 압박 높음');
    if (credit && credit.flag) flags.push(credit.label || '신용·반대매매 주의');
    var risk = flags.length > 1 || (shortP && shortP.danger_gate && shortP.danger_gate.triggered) ? '경고' : flags.length ? '주의' : '없음';
    var blocks = risk !== '없음';
    var holder, entryOpinion, base, eventKey = chart.recentEvent && chart.recentEvent.key, auxKeys = (chart.auxiliaryStates || []).map(function (item) { return item.key; });
    if (eventKey === 'fake_breakout' || eventKey === 'fake_breakdown') { holder = '보유 / 신호 취소 후 관찰'; entryOpinion = '관찰'; base = 35; }
    else if (waves.actionKey === 'insufficient') { holder = '보유 / 장기 데이터 부족 관찰'; entryOpinion = '장기 데이터 부족 · 관찰'; base = 25; }
    else if (waves.actionKey === 'pullback_candidate') { holder = '보유 / 추가매수 검토'; entryOpinion = blocks ? '신규 진입 금지' : '눌림목 매수 후보'; base = 100; }
    else if (waves.actionKey === 'short_transition_candidate') { holder = '보유 / 단기 전환 확인'; entryOpinion = '단기 전환 후보'; base = 72; }
    else if (waves.actionKey === 'mid_transition_candidate') { holder = '보유 / 중기 전환 확인'; entryOpinion = '중기 전환 후보'; base = 82; }
    else if (waves.actionKey === 'wait_mid_confirmation') { holder = '보유 / 중기 조정 확인'; entryOpinion = '중기 확인 대기'; base = 58; }
    else if (waves.actionKey === 'prohibited_rebound') { holder = '보유 / 반등 구간 위험 관리'; entryOpinion = '신규 진입 금지'; base = 20; }
    else if (waves.actionKey === 'high_risk_observe') { holder = '보유 / 역추세 반등 위험 관리'; entryOpinion = '고위험 관찰'; base = 30; }
    else if (waves.actionKey === 'wait_breakout') { holder = '보유 / 돌파 확인'; entryOpinion = '돌파 확인 대기'; base = 45; }
    else if (waves.actionKey === 'prohibited_breakdown' || waves.actionKey === 'prohibited') { holder = '보유 주의 / 하락 위험 관리'; entryOpinion = '신규 진입 금지'; base = 10; }
    else if (waves.actionKey === 'observe') { holder = '보유 / 정상 조정 관찰'; entryOpinion = '관찰'; base = 65; }
    else if (chart.key === 'downturn') { holder = '보유 주의 / 비중축소 검토'; entryOpinion = '신규 진입 금지'; base = 18; }
    else if (auxKeys.indexOf('exhaustion') !== -1) { holder = '보유 주의 / 바닥 확인'; entryOpinion = '바닥 확인 관찰'; base = 12; }
    else { holder = '비중축소 / 매도 검토'; entryOpinion = '후보 제외'; base = 5; }
    if (blocks && ['pullback_candidate', 'short_transition_candidate', 'mid_transition_candidate'].indexOf(waves.actionKey) !== -1 && eventKey !== 'fake_breakout' && eventKey !== 'fake_breakdown') entryOpinion = '신규 진입 금지';
    return { modelVersion: 'swing-4w-v5', chartRegime: chart, currentRegime: chart.currentRegime, recentEvent: chart.recentEvent, shortSignal: waves.shortSignal, transitions: waves.transitions || {}, auxiliaryStates: chart.auxiliaryStates || [], waves: waves, diagnosis: waves.diagnosis, momentum: { state: momentum, score: momentumScore }, fundamental: { state: fundamental, score: fundamentalScore }, risk: { state: risk, flags: flags, blocksEntry: blocks }, holderAction: holder, entryOpinion: entryOpinion, internalPriorityScore: Math.max(0, Math.min(100, base + (momentumScore - 50) * .25)), legacy: {} };
  }

  // 2026-10-04 사용자 요청("하락 추세는 파란색 글씨, 상승은 붉은색 글씨"): 판정 문구에 방향 색을 붙인다.
  // 하락·약세·금지 쪽 단어가 있으면 파랑, 상승·강세·우위 쪽이면 빨강, 둘 다 아니면 색을 입히지 않는다.
  function swingTone_(text) {
    var t = String(text == null ? '' : text);
    if (/하락|약세|이탈|금지|경계|위험 관리|조정|하방/.test(t)) return 'ff-tone-down';
    if (/상승|강세|돌파|회복|우위|우세|매수|반등|양호|지지/.test(t)) return 'ff-tone-up';
    return 'ff-tone-flat';
  }
  function toneStrong_(text) {
    return '<strong class="' + swingTone_(text) + '">' + escapeHtml(text) + '</strong>';
  }

  // 2주 스윙 판정에 보이는 값(요약 박스와 종목 스토리 카드가 같은 값을 쓴다).
  function swingViewModel_(data, entry, techScore, fundamentals, chartData) {
    var assessment = buildSwingAssessment(data, entry, chartData, computeFundamentalScore(fundamentals));
    var chart = assessment.chartRegime, risk = assessment.risk;
    var waves = assessment.waves || {};
    var transition = waves.transitions || assessment.transitions || {};
    return {
      assessment: assessment, chart: chart, risk: risk, waves: waves,
      reasons: (chart.reasons || []).join(' · '),
      currentRegime: assessment.currentRegime || chart.currentRegime || { label: chart.label },
      recentEvent: assessment.recentEvent || chart.recentEvent || { label: '이벤트 없음' },
      auxiliary: (assessment.auxiliaryStates || chart.auxiliaryStates || []).map(function (item) { return item.label; }).join(' · ') || '없음',
      bigWave: waves.big || { label: '장기 데이터 부족' },
      midWave: waves.mid || { label: '데이터 부족' },
      smallWave: waves.small || { label: '데이터 부족' },
      shortSignal: assessment.shortSignal || waves.shortSignal || { label: '없음' },
      transitionLabel: transition.long && transition.long.active ? transition.long.label
        : transition.mid && transition.mid.active ? transition.mid.label
        : transition.short && transition.short.active ? transition.short.label : '전환 신호 없음'
    };
  }

  function chartFlowSummaryHtml(chartData) {
    var flow = chartData && chartData.chartFlow;
    var stage = flow && ({structure_confirmed:'구조 확인',forming:'형성 중',observed:'현재 관찰',data:'자료 상태'}[flow.stage]);
    return '<div class="ff-swing-regime"><span class="ff-panel-title">표시 차트 흐름</span>'
      + toneStrong_(flow ? flow.label : '분석 자료 확인 중')
      + '<small>' + escapeHtml((stage ? stage + ' · ' : '') + (chartData && chartData.marketScope === 'UN' ? 'KRX·NXT 통합' : 'KRX')
        + ' · ' + (flow && flow.asOf || '-') + ' 기준 · ' + (flow && flow.reasons || []).join(' · ')) + '</small>' + movingHtml(flow && flow.moving) + turnHtml(flow && flow.turn) + lineBreakHtml(flow && flow.lineBreak, true) + '</div>';
  }

  function buildSwingSummaryBox(data, entry, techScore, fundamentals, chartData) {
    var vm = swingViewModel_(data, entry, techScore, fundamentals, chartData);
    var assessment = vm.assessment, chart = vm.chart, risk = vm.risk, reasons = vm.reasons;
    var currentRegime = vm.currentRegime, recentEvent = vm.recentEvent, auxiliary = vm.auxiliary;
    var waves = vm.waves, bigWave = vm.bigWave, midWave = vm.midWave, smallWave = vm.smallWave;
    var shortSignal = vm.shortSignal, transitionLabel = vm.transitionLabel;
    return '<div class="ff-summary ff-swing-summary">' + chartFlowSummaryHtml(chartData)
      + '<div class="ff-swing-regime"><span class="ff-panel-title">이평 기반 2주 스윙 참고</span>' + toneStrong_(currentRegime.label) + '<small>최근 이벤트 · ' + escapeHtml(recentEvent.label) + '</small></div>'
      + '<div class="ff-swing-flow" aria-label="장기·중기·단기 추세 국면">'
      + '<div class="ff-swing-flow-track">'
      + '<div class="ff-swing-step"><span class="ff-swing-step-label"><span class="ff-swing-step-name">장기 국면</span><span class="ff-swing-step-context">맥락</span></span>' + toneStrong_(bigWave.label) + '</div>'
      + '<div class="ff-swing-step"><span class="ff-swing-step-label"><span class="ff-swing-step-name">중기 국면</span><span class="ff-swing-step-context">방향</span></span>' + toneStrong_(midWave.label) + '</div>'
      + '<div class="ff-swing-step"><span class="ff-swing-step-label"><span class="ff-swing-step-name">단기 국면</span><span class="ff-swing-step-context">진입 시점</span></span>' + toneStrong_(smallWave.label) + '</div>'
      + '</div>'
      + '</div>'
      + '<div class="ff-swing-diagnosis"><span>진단</span>' + toneStrong_(assessment.diagnosis || waves.diagnosis || '-') + '</div>'
      + '<div class="ff-swing-actions">'
      + '<div class="ff-swing-action"><span>보유자 행동</span>' + toneStrong_(assessment.holderAction) + '</div>'
      + '<div class="ff-swing-action"><span>신규 진입</span>' + toneStrong_(assessment.entryOpinion) + '</div>'
      + '</div>'
      + '<div class="ff-swing-facts">'
      + '<span class="ff-swing-fact"><small>5일선 신호</small><b>' + escapeHtml(shortSignal.label || '없음') + '</b></span>'
      + '<span class="ff-swing-fact"><small>전환 단계</small><b>' + escapeHtml(transitionLabel) + '</b></span>'
      + '<span class="ff-swing-fact"><small>보조 상태</small><b>' + escapeHtml(auxiliary) + '</b></span>'
      + '<span class="ff-swing-fact"><small>모멘텀</small><b>' + escapeHtml(assessment.momentum.state) + '</b></span>'
      + '<span class="ff-swing-fact"><small>펀더멘털</small><b>' + escapeHtml(assessment.fundamental.state) + '</b></span>'
      + '<span class="ff-swing-fact"><small>위험</small><b>' + escapeHtml(risk.state) + '</b></span>'
      + '</div>'
      + '<div class="ff-swing-reasons"><b>판정 근거</b> ' + escapeHtml(reasons || '차트 데이터 확인 중') + '</div>'
      + '<div class="ff-swing-invalidation"><b>무효화 조건</b> ' + escapeHtml(chart.invalidation || '-') + '</div>'
      + (risk.flags && risk.flags.length ? '<div class="ff-swing-risk-detail"><b>위험 근거</b> ' + escapeHtml(risk.flags.join(' · ')) + '</div>' : '')
      + '</div>';
  }

  function buildSummaryBox(data, entry, techScore, fundamentals, chartData) {
    return buildSwingSummaryBox(data, entry, techScore, fundamentals, chartData);
    var flowScore = computeFlowScore(data);
    var foreignInstScore = computeForeignInstScore(data);

    var shortP = entry && entry.short && entry.short.pressure;
    var shortScore = shortP ? shortP.score : null;

    var pension = entry && entry.pension;
    var pensionScore = pension ? computePensionScore(pension) : null;

    var creditP = entry && entry.credit;
    var creditScore = computeCreditScore(creditP);

    var fundamentalScore = computeFundamentalScore(fundamentals);

    // 2026-07-20(3차) 작업지시서 "종목 카드 점수 복원": 항목별 배지(등급 문자) 대신 7개
    // 컴포넌트 점수를 N점+별점 리스트로 다시 노출한다. 등급 텍스트 배지는 이제 페이지 상단
    // ①시그널 배너(renderSignalBanner)가 맡아서 여기서 중복 표시하지 않는다.
    var shortLabel = shortP ? shortP.grade.label : '-';
    // 2026-07-21: 점수·별점만으로는 "왜 이 점수인지" 알 수 없다는 피드백 - 각 항목마다
    // 이미 있던 해석 문구(flowScoreInterpText 등, AI요약에도 같이 쓰는 근거 텍스트)를
    // 그대로 재사용해 점수 밑에 노출한다(새 문구 만들지 않아 AI요약 근거와 항상 일치).
    var creditText = (creditP && creditP.signal) ? creditP.signal.text : '신용융자 데이터가 없는 종목입니다.';
    var scoreItems = [
      ['단기 수급강도', flowScore, flowScoreInterpText(data)],
      ['외국인·기관', foreignInstScore, foreignInstDescText(data)],
      ['기술적 점수', techScore ? techScore.score : null, techInterpText(techScore)],
      ['공매도 압박', shortScore, shortInterpText(entry && entry.short, entry && entry.loan)],
      ['연기금', pensionScore, pensionInterpText(pension).text],
      ['반대매매', creditScore, creditText],
      ['펀더멘탈', fundamentalScore, fundamentalInterpText(fundamentals)]
    ];
    // 2026-07-20(5차): 점선 리스트 -> 요약 패널(ffSigSummary)과 동일한 카드/그리드 지표셀로 통일.
    // 2026-07-27: "9Pay 증권" 개편 작업지시서 #9 - 값이 없는 항목(공매도·연기금 데이터가
    // 없는 종목 등)을 "-"로 채운 빈 카드로 보여주는 대신 아예 숨긴다("파란색 원형(점수
    // 배지) 값이 NULL이면 해당 UI 요소 숨김 처리").
    function scoreCell(it) {
      var label = it[0], score = it[1], desc = it[2];
      if (score == null) return '';
      return '<div class="ff-metric ff-metric-scored">'
        + '<div class="ff-metric-label">' + label + '</div>'
        + '<div class="ff-metric-val ' + scoreColorCls(score) + '">' + Math.round(score) + '점</div>'
        + '<div class="ff-metric-sub">' + starsHtml(scoreToStars(score)) + '</div>'
        + '<div class="ff-metric-desc">' + escapeHtml(desc || '') + '</div>'
        + '</div>';
    }
    var visibleScoreCells = scoreItems.map(scoreCell).filter(function (html) { return html !== ''; });
    var scoreListHtml = visibleScoreCells.length ? '<div class="ff-panel-section"><div class="ff-panel-title">항목별 점수</div>'
      + '<div class="ff-card"><div class="ff-card-grid4">' + visibleScoreCells.join('') + '</div></div>'
      + '<div class="ff-score-legend">※ 65점 이상 긍정(빨강) · 40~64점 중립(회색) · 40점 미만 주의(파랑) 기준으로 색이 매겨지며, 각 점수 밑 설명이 그 점수가 나온 근거입니다.</div>'
      + '</div>' : '';

    var latest = data.daily && data.daily[0];
    var valuation = fundamentals && fundamentals.valuation;
    function metricCell(label, val, cls) {
      return '<div class="ff-metric"><div class="ff-metric-label">' + label + '</div><div class="ff-metric-val' + (cls ? ' ' + cls : '') + '">' + val + '</div></div>';
    }
    var flowCard = '<div class="ff-card"><div class="ff-card-grid3">'
      + metricCell('외국인', latest ? fmtSharesUnit(latest.foreign_net) : '-', latest ? signClass(latest.foreign_net) : '')
      + metricCell('기관', latest ? fmtSharesUnit(latest.inst_net) : '-', latest ? signClass(latest.inst_net) : '')
      + metricCell('공매도', shortLabel, '')
      + '</div></div>';
    var fundCard = '<div class="ff-card"><div class="ff-card-grid3">'
      + metricCell('PER', valuation && valuation.per != null ? valuation.per.toFixed(1) + 'x' : '-', '')
      + metricCell('PBR', valuation && valuation.pbr != null ? valuation.pbr.toFixed(1) + 'x' : '-', '')
      + metricCell('EPS', valuation ? fmtWon(valuation.eps) : '-', '')
      + '</div></div>';
    // 2026-07-21: 수급/펀더멘탈 각각 풀폭 섹션으로 세로로 쌓으면 항목 6개(3+3)치고 너무
    // 길다는 피드백 - 한 섹션 안에 2칸으로 나란히 배치해 세로 길이를 절반으로 줄인다.
    var gridHtml = '<div class="ff-panel-section ff-panel-section-row">'
      + '<div class="ff-panel-col"><div class="ff-panel-title">수급</div>' + flowCard + '</div>'
      + '<div class="ff-panel-col"><div class="ff-panel-title">펀더멘탈</div>' + fundCard + '</div>'
      + '</div>';

    var verdict = computeVerdict(flowScore, foreignInstScore, techScore, shortScore, pensionScore, creditScore, fundamentalScore);

    // 판정(별점+등급)과 AI 근거 문장이 한 줄에 뭉치면 안 읽혀서(사용자 피드백),
    // 판정 박스는 등급 색으로 칠해 분리하고 AI 요약은 그 아래 별도 줄로 내린다.
    var verdictTone = verdict.cls === 'ff-buy' ? 'buy' : verdict.cls === 'ff-sell' ? 'sell' : 'flat';

    return '<div class="ff-summary">'
      + '<div class="ff-verdict-box ff-verdict-box-' + verdictTone + '">'
      + '<span class="ff-verdict ' + verdict.cls + '">' + verdict.label + '</span>'
      + starsHtml(verdict.stars, 'ff-stars-lg')
      + '<span class="ff-verdict-score">' + (verdict.score == null ? '-' : verdict.score.toFixed(1) + '점 · ' + verdict.stars.toFixed(1) + '/5') + '</span>'
      + '</div>'
      + scoreListHtml
      + gridHtml
      + '</div>';
  }

  function buildBadges(data) {
    var streak = data.streak || {};
    var signal = data.signal || {};

    var parts = [
      streakBadge('개인', streak.ind),
      streakBadge('외국인', streak.foreign),
      streakBadge('기관', streak.inst),
      signalBadge('개인', signal.ind),
      signalBadge('외국인', signal.foreign),
      signalBadge('기관', signal.inst)
    ];
    var hasAny = parts.some(function (p) { return !!p; });

    var out = '<div class="ff-badges">' + parts.join('') + '</div>';
    if (hasAny) {
      out += '<div class="ff-badge-legend">'
        + '<div>※ 연속매매: 최신 거래일부터 역순으로 순매매 부호가 이어지는 일수.</div>'
        + '<div>추세전환: 최근 5일이 이전 15일과 반대 방향이고 평소 2배 이상 크기일 때</div>'
        + '<div>(5일 중 3일 이상 같은 방향일 때만 표시되는 참고 지표)</div>'
        + '<div><b>투자판단 및 그에 따른 책임은 본인에게 있습니다.</b></div>'
        + '</div>';
    }
    return out;
  }

  function streakBadge(label, st) {
    if (!st || !(st.days > 0) || st.direction === 'flat') return '';
    var isBuy = st.direction === 'buy';
    return '<span class="ff-badge ' + (isBuy ? 'ff-badge-buy' : 'ff-badge-sell') + '">'
      + label + ' ' + st.days + '일 연속 ' + (isBuy ? '순매수' : '순매도') + '</span>';
  }

  function signalBadge(label, sig) {
    if (!sig || !sig.trend_shift) return '';
    var html = '<span class="ff-badge ff-badge-shift">' + label + ' 추세 전환</span>';
    if (sig.note) html += '<span class="ff-signal-note">' + escapeHtml(sig.note) + '</span>';
    return html;
  }

  var ROLLING_TABLE_WINDOWS = [
    ['5d', '5일 합산'], ['10d', '10일 합산'], ['20d', '20일 합산'],
    ['2m', '2개월 합산'], ['3m', '3개월 합산']
  ];

  function buildRollingTable(data) {
    var amt = data.amount_estimate || {};
    var daily = data.daily || [];

    // 2026-07-19(3차): 당일~4일전은 일자별로, 그 이후는 5일/10일/20일/2개월/3개월 합산만
    // 보여주도록 재구성(사용자 피드백 - 최근 며칠은 일자별 상세가, 긴 구간은 합산만
    // 필요하다는 요청). 개인/외국인/기관 열 순서는 기존 그대로(2026-07-18 재배치 유지).
    var rows = [];
    for (var i = 0; i < Math.min(5, daily.length); i++) {
      var d = daily[i];
      rows.push([
        i === 0 ? '당일' : d.date.slice(5).replace('-', '/'),
        { ind: d.ind_net, foreign: d.foreign_net, inst: d.inst_net },
        amountFromShares(d.ind_net, d.close), amountFromShares(d.foreign_net, d.close), amountFromShares(d.inst_net, d.close)
      ]);
    }
    ROLLING_TABLE_WINDOWS.forEach(function (w) {
      var key = w[0], label = w[1];
      var r = data.rolling && data.rolling[key];
      if (!r) return; // 조회 기간이 짧아 데이터가 부족하면(예: 5일치만 불러온 경우) 해당 구간 생략
      rows.push([label, r, amt['ind_' + key + '_krw'], amt[key + '_krw'], amt['inst_' + key + '_krw']]);
    });

    var hasMissingIndividual = rows.some(function (r) { return finiteNumber(r[1].ind) == null; });
    var html = '<table class="ff-table"><thead><tr>'
      + '<th>구분</th><th>개인 순매매(주)</th><th>개인 추정대금</th>'
      + '<th>외국인 순매매(주)</th><th>외국인 추정대금</th>'
      + '<th>기관 순매매(주)</th><th>기관 추정대금</th>'
      + '</tr></thead><tbody>';

    rows.forEach(function (r) {
      html += '<tr><td class="ff-td-label">' + r[0] + '</td>'
        + '<td class="' + signClass(r[1].ind) + '">' + fmtShares(r[1].ind) + '</td>'
        // 개인/기관 추정대금은 GAS 재배포 후부터 내려옴 - 이전 응답(값 없음)은 '-'로 표시
        + '<td class="' + (r[2] == null ? 'ff-flat' : signClass(r[2])) + '">' + (r[2] == null ? '-' : fmtKrw(r[2])) + '</td>'
        + '<td class="' + signClass(r[1].foreign) + '">' + fmtShares(r[1].foreign) + '</td>'
        + '<td class="' + signClass(r[3]) + '">' + fmtKrw(r[3]) + '</td>'
        + '<td class="' + signClass(r[1].inst) + '">' + fmtShares(r[1].inst) + '</td>'
        + '<td class="' + (r[4] == null ? 'ff-flat' : signClass(r[4])) + '">' + (r[4] == null ? '-' : fmtKrw(r[4])) + '</td></tr>';
    });

    html += '</tbody></table>';
    // 개인 열 추가로 7열이 되면서 좁은 화면에서 넘칠 수 있어 가로 스크롤 컨테이너로 감쌈
    // (2026-07-18, 표 자체 레이아웃은 그대로 두고 안전장치만 추가).
    return (hasMissingIndividual
      ? '<div class="ff-hint">개인 순매매 데이터가 원본에 없는 날짜는 `-`로 표시합니다. 외국인·기관 합계만 제공되는 폴백 응답을 개인 수급으로 추정하지 않습니다.</div>'
      : '') + '<div class="ff-table-scroll">' + html + '</div>';
  }

  // 수급 표/차트 기간 선택 - rolling(5/10/20일 합산)·streak·signal·배지는 daily[0..N]만
  // 보고 항상 "가장 최근" 기준으로 계산되므로(foreign_flow_compute.py) 이 선택은 순매매량
  // 차트·보유율 차트에 보여줄 과거 일수만 바꾸고 위 표/배지 값은 그대로다 - 그래서
  // 기간을 바꿔도 buildRollingTable/buildBadges는 다시 그릴 필요가 없다(#ffFlowChartsWrap만
  // 교체, wireFlowPeriod 참고).
  // 2026-07-19(3차): 1개월/3개월/6개월/1년 -> 5일/10일/20일/2개월/3개월로 축소(사용자
  // 피드백 - 1년까지는 필요 없고, 표의 합산 구간(5/10/20일/2개월/3개월)과 맞춰 같은
  // 기간 어휘를 쓰는 게 일관적). 기본 진입 시 활성 버튼은 63일(3개월, FLOW_DEFAULT_DAYS와 동일).
  var FLOW_PERIOD_OPTIONS = [
    { days: 5, label: '5일' }, { days: 10, label: '10일' }, { days: 20, label: '20일' },
    { days: 42, label: '2개월' }, { days: 63, label: '3개월' }
  ];

  function buildFlowPeriodButtons(activeDays) {
    return '<div class="ff-flow-period" id="ffFlowPeriod">' + FLOW_PERIOD_OPTIONS.map(function (o) {
      return '<button type="button" class="ui-btn ui-btn-tab ff-flow-period-btn' + (o.days === activeDays ? ' active' : '')
        + '" data-days="' + o.days + '" aria-pressed="' + (o.days === activeDays) + '">' + o.label + '</button>';
    }).join('') + '</div>';
  }

  // 2026-08-23 요청: 두 차트(순매매량 추이/보유율 추이)를 세로로 쌓지 않고 한 줄에 절반씩
  // 나란히 배치 - .ff-svg가 이미 width:100%+viewBox 비율 유지(height:auto)라 컬럼을
  // 절반 폭으로 만들면 두 차트 모두 자동으로 절반 크기로 줄어든다(별도 스케일 계산 불필요).
  function buildFlowChartsInner(daily) {
    return '<div class="ff-chart-row">'
      + '<div class="ff-chart-col"><div class="ff-chart-title">개인·외국인·기관 순매매량 추이 (최근 ' + daily.length + '영업일)</div>'
      + buildNetChart(daily) + '</div>'
      + '<div class="ff-chart-col"><div class="ff-chart-title">외국인 보유율 추이</div>'
      + buildRatioChart(daily) + '</div>'
      + '</div>';
  }

  function buildFlowChartsWrap(daily) {
    return '<div id="ffFlowChartsWrap">' + buildFlowChartsInner(daily) + '</div>';
  }

  // ---- 수급(연속매매 배지 + 롤링 표 + 순매매량/보유율 추이) - 하나의 구역 카드로 묶음 ----
  function buildFlowCard(data) {
    var tone = flowTone(data);
    var toneBadgeCls = TONE_BADGE_CLASS[tone.tone] || 'ff-badge-neutral';
    return '<div class="ff-extra-card">'
      + '<div class="ff-extra-card-title">🧭 개인·외국인·기관 수급</div>'
      + (data.flowUnavailable ? '<div class="ff-data-notice">수급 원자료가 지연되어 가격 차트만 표시합니다. 실제 수급값은 —로 표시됩니다.</div>' : '')
      + buildBadges(data)
      + '<div class="ff-extra-interp ff-extra-tone-' + tone.tone + '">'
      + '<span class="ff-badge ' + toneBadgeCls + '">' + tone.label + '</span>'
      + '<span class="ff-extra-interp-text">' + escapeHtml(flowInterpText(data)) + '</span>'
      + '</div>'
      + '<div class="ffi" data-ff-investor-daily><p class="ffi-note">투자자별 일별 매매를 불러오는 중입니다.</p></div>'
      + buildFlowPeriodButtons(data.daily.length)
      + buildFlowChartsWrap(data.daily)
      + '</div>';
  }

  // ---- 투자자별 일별 매매 1년치(키움 [0796] 구성, 2027-01-01) ----
  // 표는 js/investor-daily.js가 그린다. 자료나 파일을 못 받으면 예전 합산 표(종가로 계산한 추정대금)를 대신 보여 준다.
  var INVESTOR_DAILY_URL = CHART_BASE + 'js/investor-daily.js?v=20270101-year';
  function loadInvestorDaily_(box, code, data) {
    var mount = box.querySelector('[data-ff-investor-daily]');
    if (!mount) return;
    function ready() {
      if (global.NineInvestorDaily) return Promise.resolve();
      return new Promise(function (resolve, reject) {
        var tag = document.createElement('script');
        tag.src = INVESTOR_DAILY_URL;
        tag.onload = resolve; tag.onerror = reject;
        document.head.appendChild(tag);
      });
    }
    ready().then(function () { return global.NineInvestorDaily.mount(mount, code); }).catch(function () {
      mount.innerHTML = buildRollingTable(data)
        + '<div class="ff-footnote">투자자별 일별 자료를 받지 못해 합산 표를 보여 줍니다. 추정대금은 순매매량 × 당일 종가로 계산한 <b>추정치</b>입니다.</div>';
    });
  }

  // 기간 버튼 클릭 시 /foreign-flow?days=를 다시 불러 순매매량/보유율 차트만 교체한다
  // (표·배지·판정문구는 어느 기간이든 항상 동일해서 다시 그릴 필요 없음, 위 주석 참고).
  // fetchFlow 캐시가 code+days 조합별로 따로 캐싱하므로 같은 기간 재클릭은 즉시 응답된다.
  // 2026-07-19: 첫 클릭만 반응하고 이후 버튼이 먹통이 되는 버그 발견 - chartsWrap.outerHTML로
  // 통째로 교체하면 그 시점에 잡고 있던 chartsWrap DOM 노드가 문서에서 떨어져나가면서 클로저가
  // 든 chartsWrap 변수는 계속 "죽은" 노드를 가리키게 됨(재조회 안 함). innerHTML만 갈아끼워
  // 컨테이너 노드 자체는 항상 같은 걸 쓰도록 고침 - 이제 몇 번을 눌러도 같은 노드가 살아있다.
  function wireFlowPeriod(box, code, name) {
    var wrap = box.querySelector('#ffFlowPeriod');
    var chartsWrap = box.querySelector('#ffFlowChartsWrap');
    if (!wrap || !chartsWrap) return;
    wrap.addEventListener('click', function (ev) {
      var btn = ev.target.closest('.ff-flow-period-btn');
      if (!btn || btn.classList.contains('active')) return;
      var days = Number(btn.getAttribute('data-days'));
      wrap.querySelectorAll('.ff-flow-period-btn').forEach(function (b) { b.classList.toggle('active', b === btn); b.setAttribute('aria-pressed', String(b === btn)); });
      chartsWrap.innerHTML = '<div class="ff-loading"><svg class="ff-spinner" viewBox="0 0 120 40" xmlns="http://www.w3.org/2000/svg" aria-hidden="true"><polyline pathLength="100" points="0,20 24,20 30,6 36,34 42,20 50,20 55,2 60,38 65,20 120,20"/></svg><div>불러오는 중...</div></div>';
      ForeignFlow.fetchFlow(code, name, days)
        .then(function (data) {
          if (!data || data.error || !data.daily || !data.daily.length) throw new Error('기간 데이터 없음');
          chartsWrap.innerHTML = buildFlowChartsInner(data.daily);
          wireChartHover(chartsWrap.querySelector('.ff-chart-net'), data.daily, 'net');
          wireChartHover(chartsWrap.querySelector('.ff-chart-ratio'), data.daily, 'ratio');
        })
        .catch(function () {
          chartsWrap.innerHTML = '<div class="ff-error">해당 기간 데이터를 불러오지 못했어요. 잠시 후 다시 시도해주세요.</div>';
        });
    });
  }

  // ---- 공매도/대차거래/연기금 (GAS ?action=investorFlow 경유 VM 온디맨드) - 수급 탭 ----

  // ---- 거래원 매매 상위(2026-10-04 사용자 요청: 토스 "거래원 매매 상위"처럼) ----
  // VM /stock-members/{code} = KIS 주식현재가 회원사(FHKST01010600) 매수·매도 상위 5 거래원.
  // 막대 길이는 각 쪽 1위 대비 비율, 매수 빨강·매도 파랑. 조회 실패면 구역을 숨긴다(수급 탭의 보조 정보).
  var STOCK_MEMBERS_URL = KIWOOM_VM_URL + '/stock-members/';
  function membersSideHtml_(title, rows, tone) {
    if (!rows || !rows.length) return '<div class="ff-members-col"><div class="ff-members-sub">' + title + '</div><p class="ff-members-empty">데이터 없음</p></div>';
    var max = rows.reduce(function (m, r) { return Math.max(m, Number(r.qty) || 0); }, 0) || 1;
    return '<div class="ff-members-col"><div class="ff-members-sub">' + title + '</div><ol class="ff-members-list">'
      + rows.map(function (r, i) {
        var qty = Number(r.qty);
        var width = isFinite(qty) && qty > 0 ? Math.max(18, qty / max * 100) : 18;
        return '<li><i>' + (i + 1) + '</i><span class="ff-members-name">' + escapeHtml(r.name)
          + (r.foreign ? '<small>외국계</small>' : '') + '</span>'
          + '<span class="ff-members-bar ff-members-' + tone + '"><b style="width:' + width.toFixed(1) + '%">'
          + (isFinite(qty) ? qty.toLocaleString('ko-KR') + '주' : '-') + '</b></span></li>';
      }).join('') + '</ol></div>';
  }
  function loadStockMembers_(box, code) {
    var mount = box.querySelector('[data-ff-members]');
    if (!mount || !/^[0-9A-Z]{6}$/i.test(String(code || ''))) return;
    window.NineHttp.json(STOCK_MEMBERS_URL + encodeURIComponent(code))
      .then(function (payload) {
        var d = payload && payload.data;
        if (!d || (!(d.buy || []).length && !(d.sell || []).length)) return;
        if (!box.contains(mount)) return; // 그 사이 다른 종목으로 바뀐 경우
        var f = d.foreign || {};
        var net = Number(f.netQty);
        var foreignLine = isFinite(net) && (f.buyQty != null || f.sellQty != null)
          ? '<div class="ff-members-foreign">외국계 합계 순매수 <b class="' + signClass(net) + '">' + (net > 0 ? '+' : '') + net.toLocaleString('ko-KR') + '주</b></div>' : '';
        mount.innerHTML = '<div class="ff-extra-card ff-members-card">'
          + '<div class="ff-members-head"><div class="ff-extra-card-title">거래원 매매 상위</div><span class="ff-members-asof">' + escapeHtml((window.NineTime && window.NineTime.asOf(d.asOf)) || (String(d.asOf || '').slice(5).replace('-', '.') + ' 기준')) + '</span></div>'
          + '<p class="ff-members-desc">거래소 회원사(증권사)별 누적 매수·매도 수량 상위 5곳입니다.</p>'
          + '<div class="ff-members-grid">' + membersSideHtml_('매수 상위 5', d.buy, 'buy') + membersSideHtml_('매도 상위 5', d.sell, 'sell') + '</div>'
          + foreignLine + '</div>';
        mount.hidden = false;
      })
      .catch(function () { /* 보조 정보 - 실패하면 숨긴 채 둔다 */ });
  }

  // ---- 외국계 창구 순매수 추이(2026-12-30 사용자 요청) ----
  // VM /stock-members/{code}/foreign-flow = KIS 종목별 외국계 순매수추이(FHKST644400C0). 수급 탭을 처음 열 때 한 번 부른다.
  // 그래프는 공통 js/indicator-board.js의 createChart. 외국계 '증권사 창구' 합계라 위쪽의 외국인 순매수와 다르다는 점을 화면에 적는다.
  function ensureBoardChart_() {
    if (global.IndicatorBoard && global.IndicatorBoard.createChart) return Promise.resolve(true);
    var base = ((typeof NineAsset !== 'undefined' && NineAsset.base) || 'https://goodbyestarwars.github.io/tistory-ticker/');
    global.NineUI.loadStyle(base + 'css/indicator-board.css?v=20261016-no-gross');
    return new Promise(function (resolve) {
      var tag = document.createElement('script');
      tag.src = base + 'js/indicator-board.js?v=20261016-no-gross';
      tag.onload = tag.onerror = function () { resolve(!!(global.IndicatorBoard && global.IndicatorBoard.createChart)); };
      document.head.appendChild(tag);
    });
  }
  function loadBrokerFlow_(box, code) {
    var mount = box.querySelector('[data-ff-broker-flow]');
    if (!mount || !/^[0-9A-Z]{6}$/i.test(String(code || ''))) return;
    Promise.all([window.NineHttp.json(STOCK_MEMBERS_URL + encodeURIComponent(code) + '/foreign-flow'), ensureBoardChart_()])
      .then(function (res) {
        var d = res[0] && res[0].data, rows = d && d.rows || [];
        if (rows.length < 2 || !res[1] || !box.contains(mount)) return;
        var last = rows[rows.length - 1], net = Number(last.netQty);
        function qty(v, signed) { return v == null ? '-' : (signed && v > 0 ? '+' : '') + Math.round(v).toLocaleString('ko-KR') + '주'; }
        function axis(v) { return Math.abs(v) >= 10000 ? (v / 10000).toLocaleString('ko-KR', { maximumFractionDigits: 1 }) + '만' : Math.round(v).toLocaleString('ko-KR'); }
        mount.innerHTML = '<div class="ff-extra-card"><div class="ff-members-head"><div class="ff-extra-card-title">외국계 창구 순매수 추이</div>'
          + '<span class="ff-members-asof">' + escapeHtml(String(d.date || '').slice(5).replace('-', '.') + ' ' + last.time + ' 기준') + '</span></div>'
          + '<p class="ff-members-desc">모간·골드만 같은 외국계 증권사를 거친 주문만 하루 동안 더한 값입니다. 외국인 순매수와는 다릅니다.'
          + (rows[0].time > '09:10' ? ' 그래프는 제공되는 최근 구간인 ' + escapeHtml(rows[0].time) + '부터 보여 줍니다.' : '') + '</p>'
          + '<div class="ff-broker-now">지금까지 <b class="' + signClass(net) + '">' + qty(net, true) + '</b><span>매수 ' + qty(last.buyQty) + '</span><span>매도 ' + qty(last.sellQty) + '</span></div>'
          + '<div data-ff-broker-chart></div></div>';
        mount.hidden = false;
        var hasPrice = rows.some(function (r) { return r.price != null; });
        global.IndicatorBoard.createChart(mount.querySelector('[data-ff-broker-chart]'), { height: 220 }).update({
          type: 'lines', dates: rows.map(function (r) { return r.time; }),
          series: [{ key: 'net', label: '외국계 창구 누적 순매수', color: global.NineUI.chartTone(net >= 0 ? 'up' : 'down'), values: rows.map(function (r) { return r.netQty; }) }],
          fmt: function (v) { return qty(v, true); }, axisFmt: axis, zero: true,
          secondary: hasPrice ? { label: '주가', values: rows.map(function (r) { return r.price; }), fmt: function (v) { return Math.round(v).toLocaleString('ko-KR') + '원'; }, axisFmt: function (v) { return Math.round(v).toLocaleString('ko-KR'); } } : null,
          ariaLabel: '외국계 창구 누적 순매수와 주가의 하루 흐름'
        });
      })
      .catch(function () { /* 보조 정보 - 실패하면 숨긴 채 둔다 */ });
  }

  // ---- 전체 매물대 그림 크게 보기(2026-12-30 사용자 요청, 홈 뱃지 '크게 보기'와 같은 방식) ----
  // 작은 그림을 복제해 키운다. 종목분석과 MY가 같은 그림을 쓰므로 document에서 한 번만 듣는다.
  var miniZoomEl = null;
  function openMiniZoom_(trigger) {
    var svg = trigger.querySelector('.ff-apt-mini-svg');
    if (!svg) return;
    if (!miniZoomEl) {
      miniZoomEl = document.createElement('dialog');
      miniZoomEl.className = 'ff-vp-host ff-mini-zoom';
      miniZoomEl.setAttribute('aria-label', '전체 매물대 크게 보기');
      miniZoomEl.innerHTML = '<div class="ff-mini-zoom-head"><strong>전체 매물대</strong><button type="button" aria-label="닫기">×</button></div>'
        + '<div class="ff-mini-zoom-stage"></div><p class="ff-apt-mini-note"></p>';
      miniZoomEl.addEventListener('click', function (e) { if (e.target === miniZoomEl || e.target.closest('button')) miniZoomEl.close(); });
      document.body.appendChild(miniZoomEl);
    }
    var copy = svg.cloneNode(true), ids = {};
    // 자르기 영역 id가 원본과 겹치지 않게 바꾼다.
    Array.prototype.forEach.call(copy.querySelectorAll('clipPath'), function (el) { ids[el.id] = el.id + '-zoom'; el.id = ids[el.id]; });
    Array.prototype.forEach.call(copy.querySelectorAll('[clip-path]'), function (el) {
      el.setAttribute('clip-path', el.getAttribute('clip-path').replace(/#([^)]+)/, function (all, id) { return '#' + (ids[id] || id); }));
    });
    miniZoomEl.querySelector('.ff-mini-zoom-stage').replaceChildren(copy);
    var note = trigger.parentNode.querySelector('.ff-apt-mini-note');
    miniZoomEl.querySelector('.ff-apt-mini-note').textContent = note ? note.textContent : '';
    if (!miniZoomEl.open) miniZoomEl.showModal();
  }
  document.addEventListener('click', function (e) {
    var trigger = e.target.closest && e.target.closest('[data-ff-mini-zoom]');
    if (trigger) openMiniZoom_(trigger);
  });
  document.addEventListener('keydown', function (e) {
    var trigger = (e.key === 'Enter' || e.key === ' ') && e.target.closest && e.target.closest('[data-ff-mini-zoom]');
    if (trigger) { e.preventDefault(); openMiniZoom_(trigger); }
  });

  function buildFlowExtraSections(entry, currentClose) {
    if (!entry) {
      return '<div class="ff-extra-missing">공매도·대차거래·연기금 데이터를 일시적으로 가져오지 못했어요. 잠시 후 다시 시도해주세요.</div>';
    }

    var html = '<div class="ff-extra">';
    html += buildShortLoanCard(entry.short, entry.loan, currentClose);
    html += buildCreditCard(entry.credit);
    html += buildPensionCard(entry.pension, entry.name);
    html += '<div class="ff-extra-note">공매도 압박 점수는 항상 <b>가능성·추정치</b>이며, 공매도가 주가를 누른다고 단정하지 않습니다. '
      + escapeHtml(entry.as_of) + ' 기준</div>';
    html += '</div>';
    return html;
  }

  // ---- 가격 차트(캔들+MA+지지저항+RSI+볼린저밴드) - 차트 탭 ----

  function buildChartSection(chartData, techScore) {
    return '<div class="ff-extra">' + buildFlowChartCard(chartData, techScore) + '</div>';
  }

  // ---- 과거 시뮬레이션(백테스트 재생) ----
  // "차트" 탭이 이미 불러온 chartData.daily(?action=flowChart, 최대 500거래일·약 2년치
  // 종가)를 그대로 재사용한다 - 별도 API 호출 없음. 투자금을 넣고 "재생"을 누르면 과거일부터
  // 오늘까지 종가 비율(daily[i].close / daily[0].close)로 환산한 평가금액을 애니메이션으로
  // 순서대로 그려준다. 실제 매매수수료·세금·배당(분배락)은 반영하지 않은 단순 종가 계산이다.
  var SIM_H = 220;

  function simGeometry(daily, benchRatios) {
    var n = daily.length;
    var base = daily[0].close;
    var ratios = daily.map(function (d) { return d.close / base; });
    var max = Math.max.apply(null, ratios);
    var min = Math.min.apply(null, ratios);
    var peakIdx = ratios.indexOf(max);
    var troughIdx = ratios.indexOf(min);
    // 2026-10-04: 비교 지수 선도 같은 축에 그리므로 축 범위는 둘을 함께 덮는다(최고/최저 표시는 종목 기준 그대로).
    var domSrc = benchRatios && benchRatios.length ? ratios.concat(benchRatios) : ratios;
    var dmax = Math.max.apply(null, domSrc);
    var dmin = Math.min.apply(null, domSrc);
    var span = (dmax - dmin) || 0.1;
    var domMax = dmax + span * 0.12;
    // 평가금액은 원금을 다 잃어도 0원 아래로는 안 내려가므로 축 바닥을 0 밑으로 두지 않는다
    // (패딩만 적용하면 음수가 나올 수 있었음 - 축 라벨에 음수 표기가 남던 문제 수정).
    var domMin = Math.max(0, dmin - span * 0.12);
    var iw = CHART_W - PAD.l - PAD.r;
    var ih = SIM_H - PAD.t - PAD.b;
    function x(i) { return PAD.l + (n <= 1 ? 0 : (i / (n - 1)) * iw); }
    function y(ratio) { return PAD.t + (1 - (ratio - domMin) / (domMax - domMin)) * ih; }
    return { n: n, ratios: ratios, x: x, y: y, domMax: domMax, domMin: domMin, peakIdx: peakIdx, troughIdx: troughIdx };
  }

  // 최고/최저점 마커: 원 안쪽에 "최고"/"최저" 라벨만 짧게 붙인다(2026-08-13 축 라벨
  // 오버플로 사고 직후라, 날짜·금액까지 SVG 안에 욱여넣지 않고 라벨 x좌표를 차트 안쪽으로
  // clamp해서 끝단(최근일 근처)에서도 절대 밖으로 안 나가게 한다). 정확한 날짜·금액은
  // 차트 아래 ff-sim-extremes 텍스트 줄에서 보여준다.
  function simExtremeMark(geo, kind, idx) {
    var cx = geo.x(idx);
    var cy = geo.y(geo.ratios[idx]);
    var labelX = Math.min(CHART_W - PAD.r - 14, Math.max(PAD.l + 14, cx));
    var labelY = kind === 'peak' ? cy - 9 : cy + 15;
    var cls = kind === 'peak' ? 'ff-sim-mark-peak' : 'ff-sim-mark-trough';
    var label = kind === 'peak' ? '최고' : '최저';
    return '<circle class="ff-sim-mark ' + cls + '" cx="' + cx.toFixed(1) + '" cy="' + cy.toFixed(1) + '" r="3.5"/>'
      + '<text class="ff-axis ff-sim-mark-label ' + cls + '" x="' + labelX.toFixed(1) + '" y="' + labelY.toFixed(1) + '" text-anchor="middle">' + label + '</text>';
  }

  function buildSimChartSvg(daily, bench) {
    var geo = simGeometry(daily, bench && bench.ratios);
    var baseline = geo.y(1);
    var baselineLabelY = baseline + 4;
    var maxLabelY = geo.y(geo.domMax) + 4;
    var minLabelY = geo.y(geo.domMin) + 4;
    // 수익률 폭이 아주 크면(예: +1000%대) 축 상/하단이 원금(비율 1) 쪽으로 눌리면서 "원금"
    // 라벨과 축 최고/최저 금액 라벨의 y좌표가 거의 같아져 두 줄이 겹쳐 보인다(2026-08-13
    // 사용자 스크린샷 제보 - "왜 줄을 바꾸지?"). domMax>=1>=domMin이 항상 성립해
    // maxLabelY<=baselineLabelY<=minLabelY 순서는 유지되므로, 최소 간격만 강제로 벌린다.
    var MIN_LABEL_GAP = 13;
    if (baselineLabelY - maxLabelY < MIN_LABEL_GAP) maxLabelY = baselineLabelY - MIN_LABEL_GAP;
    if (minLabelY - baselineLabelY < MIN_LABEL_GAP) minLabelY = baselineLabelY + MIN_LABEL_GAP;
    var svg = '<svg class="ff-svg" id="ffSimSvg" viewBox="0 0 ' + CHART_W + ' ' + SIM_H + '" role="img" aria-label="과거 시뮬레이션 평가금액 추이">';
    svg += '<line class="ff-grid" x1="' + PAD.l + '" y1="' + geo.y(geo.domMax).toFixed(1) + '" x2="' + (CHART_W - PAD.r) + '" y2="' + geo.y(geo.domMax).toFixed(1) + '"/>';
    svg += '<line class="ff-grid" x1="' + PAD.l + '" y1="' + geo.y(geo.domMin).toFixed(1) + '" x2="' + (CHART_W - PAD.r) + '" y2="' + geo.y(geo.domMin).toFixed(1) + '"/>';
    svg += '<line class="ff-zero" x1="' + PAD.l + '" y1="' + baseline.toFixed(1) + '" x2="' + (CHART_W - PAD.r) + '" y2="' + baseline.toFixed(1) + '"/>';
    svg += '<text class="ff-axis ff-sim-axis-label" id="ffSimAxisMax" x="' + (PAD.l - 6) + '" y="' + maxLabelY.toFixed(1) + '" text-anchor="end"></text>';
    svg += '<text class="ff-axis ff-sim-axis-label" x="' + (PAD.l - 6) + '" y="' + baselineLabelY.toFixed(1) + '" text-anchor="end">원금</text>';
    svg += '<text class="ff-axis ff-sim-axis-label" id="ffSimAxisMin" x="' + (PAD.l - 6) + '" y="' + minLabelY.toFixed(1) + '" text-anchor="end"></text>';
    svg += rsiAxisLabels(daily, geo.x, SIM_H - 8);
    if (bench) svg += '<polyline class="ff-sim-bench" id="ffSimBench" points=""/>';
    svg += '<polyline class="ff-sim-line" id="ffSimLine" points=""/>';
    svg += simExtremeMark(geo, 'peak', geo.peakIdx);
    svg += simExtremeMark(geo, 'trough', geo.troughIdx);
    svg += '<circle class="ff-sim-dot" id="ffSimDot" r="4" visibility="hidden"/>';
    svg += '</svg>';
    return svg;
  }

  // 차트 안 마커는 "최고"/"최저" 두 글자뿐이라, 정확한 날짜·금액은 이 텍스트 줄로 보여준다.
  function simExtremesText(daily, geo, amount) {
    var peakIdx = geo.peakIdx, troughIdx = geo.troughIdx;
    var peakValue = Math.round(amount * geo.ratios[peakIdx]);
    var troughValue = Math.round(amount * geo.ratios[troughIdx]);
    var peakRate = (geo.ratios[peakIdx] - 1) * 100;
    var troughRate = (geo.ratios[troughIdx] - 1) * 100;
    return '<span class="ff-sim-extreme"><b class="ff-buy">▲ 최고점</b> ' + escapeHtml(daily[peakIdx].date) + ' ' + fmtWon(peakValue) + ' (' + fmtSignedPct(peakRate) + ')</span>'
      + '<span class="ff-sim-extreme"><b class="ff-sell">▼ 최저점</b> ' + escapeHtml(daily[troughIdx].date) + ' ' + fmtWon(troughValue) + ' (' + fmtSignedPct(troughRate) + ')</span>';
  }

  function daysBetweenIso(a, b) {
    return Math.round((new Date(b + 'T00:00:00Z') - new Date(a + 'T00:00:00Z')) / 86400000);
  }

  function fmtDuration(days) {
    if (days <= 0) return '0일';
    if (days < 30) return days + '일';
    var months = Math.round(days / 30.44);
    if (months < 12) return months + '개월';
    var years = Math.floor(months / 12);
    var remMonths = months - years * 12;
    return years + '년' + (remMonths ? ' ' + remMonths + '개월' : '');
  }

  // "기다림의 시간"(가장 최근 원금 이탈~회복 기간)과 "수익구간"(그 회복 이후 지금까지 유지
  // 기간). 비율·날짜만으로 계산되는 값이라 투자금과 무관 - amount가 바뀌어도 다시 계산할
  // 필요 없다(wireSimulation에서 갱신 안 함). 한 번도 원금 밑으로 안 내려갔으면 기다림 없이
  // 축하 메시지만, 지금도 원금 밑이면(회복 전) 진행 중이라고 표시한다.
  function simPatienceHtml(daily, ratios) {
    var n = ratios.length;
    var lastDipStartIdx = null;
    var lastRecoverIdx = null;
    var below = false;
    for (var i = 1; i < n; i++) {
      if (ratios[i] < 1 && !below) {
        below = true;
        lastDipStartIdx = i;
        lastRecoverIdx = null;
      } else if (ratios[i] >= 1 && below) {
        below = false;
        lastRecoverIdx = i;
      }
    }

    if (lastDipStartIdx == null) {
      return '<div class="ff-sim-patience-item ff-sim-patience-good">🎉 축하축하! 산 이후로 한 번도 원금 밑으로 내려간 적이 없어요 — 기다림 없이 쭉 수익구간이었습니다.</div>';
    }

    if (below) {
      var openDays = daysBetweenIso(daily[lastDipStartIdx].date, daily[n - 1].date);
      return '<div class="ff-sim-patience-item ff-sim-patience-wait">⏳ <b>' + escapeHtml(daily[lastDipStartIdx].date) + '</b>부터 아직 원금 회복 전이에요 <span class="ff-sim-patience-sub">(' + fmtDuration(openDays) + '째 대기 중)</span></div>';
    }

    var waitDays = daysBetweenIso(daily[lastDipStartIdx].date, daily[lastRecoverIdx].date);
    var profitDays = daysBetweenIso(daily[lastRecoverIdx].date, daily[n - 1].date);
    return '<div class="ff-sim-patience-item ff-sim-patience-wait">⏳ 기다림의 시간(원금 회복 기간) <b class="ff-sell">' + fmtDuration(waitDays) + '</b>'
      + ' <span class="ff-sim-patience-sub">(' + escapeHtml(daily[lastDipStartIdx].date) + ' 원금 이탈 → ' + escapeHtml(daily[lastRecoverIdx].date) + ' 회복)</span></div>'
      + '<div class="ff-sim-patience-item ff-sim-patience-profit">📈 수익구간 <b class="ff-buy">' + fmtDuration(profitDays) + '</b>'
      + ' <span class="ff-sim-patience-sub">(' + escapeHtml(daily[lastRecoverIdx].date) + ' ~ ' + escapeHtml(daily[n - 1].date) + ')</span></div>';
  }

  function simResultText(daily, amount) {
    var start = daily[0], end = daily[daily.length - 1];
    var ratio = end.close / start.close;
    var finalValue = Math.round(amount * ratio);
    var rate = (ratio - 1) * 100;
    var cls = signClass(rate);
    return escapeHtml(start.date) + '에 <b>' + fmtWon(amount) + '</b> 투자했다면, ' + escapeHtml(end.date) + ' 기준 <b class="' + cls + '">'
      + fmtWon(finalValue) + '</b>(<span class="' + cls + '">' + fmtSignedPct(rate) + '</span>)이 됩니다.';
  }

  // 과거 재생의 기준일과 사용자의 실제 매수 시점은 다를 수 있으므로, 내 평단 상태는
  // 시뮬레이션 금액/그래프와 섞지 않고 최신 종가 기준으로 별도 계산한다.
  function simPersonalStatusHtml(daily, averagePrice) {
    var latest = daily[daily.length - 1];
    var avg = Number(averagePrice);
    if (!latest || !(isFinite(avg) && avg > 0)) {
      return '<span class="ff-sim-personal-empty">내 평단을 입력하면 최신 종가 기준 손익 상태를 보여줍니다.</span>';
    }
    var rate = (latest.close / avg - 1) * 100;
    var diff = latest.close - avg;
    var cls = signClass(rate);
    return '<span class="ff-sim-personal-label">현재가 기준</span>'
      + '<b class="' + cls + '">' + fmtSignedPct(rate) + '</b>'
      + '<small>현재가 ' + fmtWon(latest.close) + ' · 내 평단 ' + fmtWon(avg)
      + ' · 주당 ' + (diff >= 0 ? '+' : '') + fmtWon(diff) + '</small>';
  }

  function buildSimulationCard(chartData) {
    var daily = chartData && chartData.daily;
    if (!daily || daily.length < 2) {
      return '<div class="ff-extra-card"><div class="ff-extra-card-title">🎬 과거 시뮬레이션</div>'
        + '<div class="ff-error">시뮬레이션할 차트 데이터가 부족해요.</div></div>';
    }
    var years = (daily.length / 245).toFixed(1); // KRX 연간 거래일수(약 245일) 기준 환산
    var defaultAmount = 1000000;
    var geo = simGeometry(daily);
    return '<div class="ff-extra-card ff-sim-card">'
      + '<div class="ff-extra-card-title">🎬 과거 시뮬레이션</div>'
      + '<p class="ff-sim-desc">최근 ' + daily.length.toLocaleString('ko-KR') + '거래일(약 ' + years + '년, '
      + escapeHtml(daily[0].date) + ' ~ ' + escapeHtml(daily[daily.length - 1].date)
      + ') 종가를 그대로 재생합니다. 투자금을 넣고 재생을 눌러보세요.</p>'
      + '<div class="ff-sim-controls">'
      + '<label class="ff-sim-amount-label">투자금 <input type="number" id="ffSimAmount" min="10000" step="10000" value="' + defaultAmount + '">원</label>'
      + '<button type="button" id="ffSimPlay" class="ff-sim-btn ff-sim-btn-play">▶ 재생</button>'
      + '<button type="button" id="ffSimReset" class="ff-sim-btn ff-sim-btn-reset" disabled>↺ 처음부터</button>'
      + '</div>'
      + '<div class="ff-sim-personal">'
      + '<label class="ff-sim-amount-label">내 평단 <input type="number" id="ffSimAveragePrice" min="1" step="1" placeholder="예: 50000">원</label>'
      + '<div class="ff-sim-personal-status" id="ffSimPersonalStatus">' + simPersonalStatusHtml(daily, null) + '</div>'
      + '</div>'
      + '<div class="ff-sim-stats">'
      + '<div class="ff-sim-stat"><span>기준일</span><b id="ffSimDate">' + escapeHtml(daily[0].date) + '</b></div>'
      + '<div class="ff-sim-stat"><span>현재가</span><b id="ffSimPrice">' + fmtWon(daily[0].close) + '</b></div>'
      + '<div class="ff-sim-stat"><span>평가금액</span><b id="ffSimValue">' + fmtWon(defaultAmount) + '</b></div>'
      + '<div class="ff-sim-stat"><span>수익률</span><b id="ffSimRate" class="ff-flat">0.0%</b></div>'
      + '</div>'
      + '<div class="ff-chart ff-chart-sim">' + buildSimChartSvg(daily) + '</div>'
      + '<div class="ff-sim-legend" id="ffSimLegend" hidden></div>'
      + '<div class="ff-sim-extremes" id="ffSimExtremes">' + simExtremesText(daily, geo, defaultAmount) + '</div>'
      + '<div class="ff-sim-patience">' + simPatienceHtml(daily, geo.ratios) + '</div>'
      + '<div class="ff-sim-result" id="ffSimResult">' + simResultText(daily, defaultAmount) + '</div>'
      + '<div class="ff-hint">매매수수료·세금·배당은 반영하지 않은 종가 기준 단순 계산이며, 투자 조언이 아닙니다.</div>'
      + '</div>';
  }

  // 2026-10-04 사용자 요청("코스피 종목은 코스피와, 코스닥 종목은 코스닥과 추이를 비교해줘"): 종목의 시장(GAS 시세의 market)을
  // 보고 KODEX 200(코스피) 또는 KODEX 코스닥150(코스닥) 일봉을 같은 날짜에 맞춰 시작일 = 1로 환산한다.
  function loadSimBenchmark(code, daily) {
    var c = String(code || '');
    if (!/^[0-9A-Za-z]{6}$/.test(c) || /^US:/i.test(c)) return Promise.resolve(null);
    return global.NineAPI.domesticQuotes([c], {request:fetchJson})
      .then(function (rows) {
        var market = rows && rows[0] && rows[0].market;
        var etf = market === 'KOSDAQ' ? { code: '229200', label: '코스닥(KODEX 코스닥150)' } : { code: '069500', label: '코스피(KODEX 200)' };
        if (market !== 'KOSDAQ' && market !== 'KOSPI') return null;      // 시장을 모르면 엉뚱한 지수와 비교하지 않는다
        return global.NineAPI.flowChart(etf.code, {request:fetchJson, market:'UN'}).then(function (env) {
          var data = env && env.data ? env.data : env;
          var etfDaily = (data && Array.isArray(data.daily) ? data.daily : []).filter(function (row) { return row && row.close; });
          if (etfDaily.length < 20) return null;
          var j = 0, ratios = [], base = null, covered = 0;
          for (var i = 0; i < daily.length; i++) {
            var d = String(daily[i].date);
            if (String(etfDaily[0].date) > d) { ratios.push(null); continue; }
            while (j + 1 < etfDaily.length && String(etfDaily[j + 1].date) <= d) j++;
            var close = Number(etfDaily[j].close);
            if (base == null) base = close;
            ratios.push(close / base);
            covered++;
          }
          // 앞부분이 비어 있으면(ETF 상장 전) 첫 값으로 채우지 않고 비교하지 않는다
          if (ratios[0] == null || covered < daily.length * 0.9) return null;
          return { label: etf.label, ratios: ratios };
        });
      })
      .catch(function () { return null; });
  }

  function wireSimulation(box, chartData) {
    var daily = chartData && chartData.daily;
    if (!daily || daily.length < 2) return;
    var geo = simGeometry(daily);
    var simBench = null;
    var amountInput = box.querySelector('#ffSimAmount');
    var averagePriceInput = box.querySelector('#ffSimAveragePrice');
    var playBtn = box.querySelector('#ffSimPlay');
    var resetBtn = box.querySelector('#ffSimReset');
    var dateEl = box.querySelector('#ffSimDate');
    var priceEl = box.querySelector('#ffSimPrice');
    var valueEl = box.querySelector('#ffSimValue');
    var rateEl = box.querySelector('#ffSimRate');
    var resultEl = box.querySelector('#ffSimResult');
    var extremesEl = box.querySelector('#ffSimExtremes');
    var lineEl, dotEl, axisMaxEl, axisMinEl, benchEl;
    function bindSvg() {
      lineEl = box.querySelector('#ffSimLine');
      dotEl = box.querySelector('#ffSimDot');
      axisMaxEl = box.querySelector('#ffSimAxisMax');
      axisMinEl = box.querySelector('#ffSimAxisMin');
      benchEl = box.querySelector('#ffSimBench');
    }
    bindSvg();
    var personalStatusEl = box.querySelector('#ffSimPersonalStatus');
    if (!amountInput || !playBtn || !resetBtn || !lineEl) return;

    var timer = null;
    var idx = 0;

    function currentAmount() {
      var n = Number(amountInput.value);
      return (isFinite(n) && n > 0) ? n : 1000000;
    }

    function updatePersonalStatus() {
      if (personalStatusEl) personalStatusEl.innerHTML = simPersonalStatusHtml(daily, averagePriceInput && averagePriceInput.value);
    }

    function updateAxis() {
      var amount = currentAmount();
      if (axisMaxEl) axisMaxEl.textContent = fmtCompactWon(amount * geo.domMax);
      if (axisMinEl) axisMinEl.textContent = fmtCompactWon(amount * geo.domMin);
      if (extremesEl) extremesEl.innerHTML = simExtremesText(daily, geo, amount);
    }

    function pointsUpTo(i) {
      var pts = [];
      for (var k = 0; k <= i; k++) pts.push(geo.x(k).toFixed(1) + ',' + geo.y(geo.ratios[k]).toFixed(1));
      return pts.join(' ');
    }

    function benchPointsUpTo(i) {
      var pts = [];
      for (var k = 0; k <= i; k++) {
        var r = simBench.ratios[k];
        if (r != null) pts.push(geo.x(k).toFixed(1) + ',' + geo.y(r).toFixed(1));
      }
      return pts.join(' ');
    }

    function renderFrame(i) {
      var amount = currentAmount();
      var d = daily[i];
      var value = amount * geo.ratios[i];
      var rate = (geo.ratios[i] - 1) * 100;
      lineEl.setAttribute('points', pointsUpTo(i));
      if (benchEl && simBench) benchEl.setAttribute('points', benchPointsUpTo(i));
      lineEl.setAttribute('class', 'ff-sim-line ' + (geo.ratios[i] >= 1 ? 'ff-buy' : 'ff-sell'));
      if (dotEl) {
        dotEl.setAttribute('cx', geo.x(i).toFixed(1));
        dotEl.setAttribute('cy', geo.y(geo.ratios[i]).toFixed(1));
        dotEl.setAttribute('visibility', 'visible');
      }
      if (dateEl) dateEl.textContent = d.date;
      if (priceEl) priceEl.textContent = fmtWon(d.close);
      if (valueEl) valueEl.textContent = fmtWon(Math.round(value));
      if (rateEl) {
        rateEl.textContent = fmtSignedPct(rate);
        rateEl.className = signClass(rate);
      }
    }

    function reset() {
      if (timer) { clearInterval(timer); timer = null; }
      idx = 0;
      updateAxis();
      lineEl.setAttribute('points', '');
      if (benchEl) benchEl.setAttribute('points', '');
      lineEl.setAttribute('class', 'ff-sim-line');
      if (dotEl) dotEl.setAttribute('visibility', 'hidden');
      var amount = currentAmount();
      if (dateEl) dateEl.textContent = daily[0].date;
      if (priceEl) priceEl.textContent = fmtWon(daily[0].close);
      if (valueEl) valueEl.textContent = fmtWon(amount);
      if (rateEl) { rateEl.textContent = '0.0%'; rateEl.className = 'ff-flat'; }
      if (resultEl) resultEl.innerHTML = simResultText(daily, amount);
      updatePersonalStatus();
      playBtn.disabled = false;
      playBtn.textContent = '▶ 재생';
      resetBtn.disabled = true;
    }

    function pause() {
      if (!timer) return;
      clearInterval(timer);
      timer = null;
      playBtn.disabled = false;
      playBtn.textContent = '▶ 재생';
    }

    function play() {
      if (timer) return;
      updateAxis();
      playBtn.disabled = false;
      playBtn.textContent = '⏸ 일시정지';
      resetBtn.disabled = false;
      var n = daily.length;
      var perTick = Math.max(1, Math.ceil(n / 220)); // 약 5초 안팎으로 재생되도록 프레임 보정
      timer = setInterval(function () {
        idx = Math.min(idx + perTick, n - 1);
        renderFrame(idx);
        if (idx >= n - 1) {
          clearInterval(timer);
          timer = null;
          playBtn.textContent = '▶ 다시 재생';
          playBtn.disabled = false;
        }
      }, 24);
    }

    playBtn.addEventListener('click', function () {
      if (timer) {
        pause();
        return;
      }
      if (idx >= daily.length - 1) reset();
      play();
    });
    resetBtn.addEventListener('click', reset);
    amountInput.addEventListener('change', reset);
    amountInput.addEventListener('input', function () {
      if (timer) return; // 재생 중에는 입력해도 즉시 반영하지 않음(change에서 재생 재시작)
      updateAxis();
      var amount = currentAmount();
      if (idx === 0 && valueEl) valueEl.textContent = fmtWon(amount);
      if (resultEl) resultEl.innerHTML = simResultText(daily, amount);
    });
    if (averagePriceInput) averagePriceInput.addEventListener('input', updatePersonalStatus);

    reset();

    // 비교 지수는 늦게 도착해도 되므로 화면을 먼저 쓰게 두고, 도착하면 차트를 다시 그려 끼워 넣는다.
    loadSimBenchmark(chartData.code, daily).then(function (bench) {
      var chartBox = box.querySelector('.ff-chart-sim');
      if (!bench || !chartBox || !document.body.contains(box)) return;
      if (timer) { clearInterval(timer); timer = null; }
      simBench = bench;
      geo = simGeometry(daily, bench.ratios);
      chartBox.innerHTML = buildSimChartSvg(daily, bench);
      bindSvg();
      var legend = box.querySelector('#ffSimLegend');
      if (legend) {
        legend.hidden = false;
        legend.innerHTML = '<span><i class="ff-sim-legend-stock"></i>이 종목 (원금 위 빨강 · 아래 파랑)</span>'
          + '<span><i class="ff-sim-legend-bench"></i>' + escapeHtml(bench.label) + ' 같은 날 같은 금액으로 샀다면</span>';
      }
      reset();
    });
  }

  function extraMetric(label, valueHtml) {
    return '<div class="ff-extra-metric"><div class="ff-extra-metric-label">' + escapeHtml(label) + '</div>'
      + '<div class="ff-extra-metric-value">' + valueHtml + '</div></div>';
  }

  // 숏 압박 지수는 0을 기준으로 위(+)는 외국인·기관 순매수가 공매도 거래량보다 강함(숏스퀴즈
  // 가능권 - 매수 우호적), 아래(-)는 외국인·기관도 동반 매도 중임을 뜻한다. 임계값은 공식
  // 스펙이 없어 이 구현에서 정한 값(추후 실제 분포 보고 조정 가능).
  function squeezeGrade(v) {
    if (v == null) return null;
    if (v >= 200) return { label: '매우 높음', cls: 'ff-buy' };
    if (v >= 50) return { label: '높음', cls: 'ff-buy' };
    if (v > -50) return { label: '보통', cls: 'ff-flat' };
    if (v > -200) return { label: '낮음', cls: 'ff-sell' };
    return { label: '매우 낮음', cls: 'ff-sell' };
  }

  // 공매도 + 대차거래 병합 카드 (원래 두 카드였으나 서로 연관된 지표라 하나로 합침)
  function buildShortLoanCard(s, l, currentClose) {
    if (!s && !l) return '';
    var p = (s && s.pressure) || { score: 0, grade: { emoji: '', label: '-' }, breakdown: {} };
    var b = p.breakdown || {};
    var causes = [];
    if (s) {
      if (b.short_ratio > 0) causes.push('공매도 거래비중 ' + fmtPct(s.today_ratio_pct));
      if (b.loan_increase > 0) causes.push('대차잔고 증가 ' + fmtSignedPct(l && l.balance_change_pct));
      if (b.balance_increase > 0) causes.push('공매도 잔고 증가 ' + fmtSignedPct(s.balance_change_pct));
      if (b.foreign_sell > 0) causes.push('외국인 순매도 동반');
      if (b.inst_sell > 0) causes.push('기관 순매도 동반');
      if (p.danger_gate && p.danger_gate.triggered) causes.push('KRX 공매도 과열종목 지정');
    }

    var grid = '';
    // 대차잔고는 종목별 실제 체결가가 없어 현재가로 근사(추정)한다 - s 유무와 무관하게
    // 항상 같은 값이어야 해서 s 블록 밖에 둔다.
    var loanAmount = (l && l.balance_qty != null && currentClose) ? l.balance_qty * currentClose : null;
    if (s) {
      // "악성" 신호는 붉게 강조: 공매도 평균가격이 현재가와 20% 이상 괴리, 당일 거래비중 10%↑
      // (거래비중 임계값은 scripts/fetch_investor_flow.py의 압박점수 밴드(>=10=강한 구간)와 통일)
      var gapPct = (currentClose && s.avg_price) ? (s.avg_price - currentClose) / currentClose * 100 : null;
      var gapWarn = gapPct != null && Math.abs(gapPct) >= 20;
      var ratioWarn = s.today_ratio_pct != null && s.today_ratio_pct >= 10;
      var sg = squeezeGrade(s.short_squeeze_index);

      // 2026-07-19: 절대수치는 그 자체로는 해석이 안 돼서(방향성은 "증감률"이 더 잘
      // 보여줌) 한 번 뺐었는데, 2026-08-14 "공매도가 얼마치라는건지, 몇 주라는건지" 재요청을
      // 받아 공매도 잔고(수량+추정 금액)를 다시 넣는다 - 증감률이 방향을, 이 절대수치가
      // 규모를 보여주는 역할 분담으로 둘 다 필요하다는 피드백.
      var shortAmount = (s.balance_qty != null && s.avg_price != null) ? s.balance_qty * s.avg_price : null;
      grid += extraMetric('공매도 평균가격(추정)', '<span class="' + (gapWarn ? 'ff-warn' : '') + '">' + fmtWon(s.avg_price) + '</span>'
          + (gapPct != null ? '<div class="ff-extra-metric-sub">현재가 대비 ' + fmtSignedPct(gapPct) + '</div>' : ''))
        + extraMetric('공매도 잔고', fmtAbsShares(s.balance_qty)
          + (shortAmount != null ? '<div class="ff-extra-metric-sub">약 ' + fmtCompactWon(shortAmount) + '</div>' : ''))
        + extraMetric('당일 거래비중', '<span class="' + (ratioWarn ? 'ff-warn' : '') + '">' + fmtPct(s.today_ratio_pct) + '</span>')
        + extraMetric('Days to Cover', s.days_to_cover == null ? '-' : s.days_to_cover.toFixed(2) + '일')
        + extraMetric('숏 압박 지수', (s.short_squeeze_index == null ? '-' : s.short_squeeze_index.toFixed(1))
          + (sg ? ' <span class="ff-squeeze-grade ' + sg.cls + '">' + sg.label + '</span>' : ''));
    }
    if (l) {
      // 공매도 지표(위 5개)와 대차잔고 지표(아래 2개)는 grid가 flow 레이아웃이라 경계가
      // 안 보인다는 피드백(2026-08-14) - 두 그룹이 다 있을 때만 얇은 구분선을 넣는다.
      if (s) grid += '<div class="ff-extra-divider"></div>';
      grid += extraMetric('대차잔고 증감률', '<span class="' + signClass(l.balance_change_pct) + '">' + fmtSignedPct(l.balance_change_pct) + '</span>')
        + extraMetric('대차잔고', fmtAbsShares(l.balance_qty)
          + (loanAmount != null ? '<div class="ff-extra-metric-sub">약 ' + fmtCompactWon(loanAmount) + '(현재가 기준 추정)</div>' : ''));
    }

    var tone = SHORT_GRADE_TONE[p.grade.label] || 'neutral';
    var toneBadgeCls = TONE_BADGE_CLASS[tone] || 'ff-badge-neutral';

    return '<div class="ff-extra-card">'
      + '<div class="ff-extra-card-title">🔻 공매도·대차거래 <span class="ff-extra-grade">' + escapeHtml(p.grade.label) + '</span></div>'
      + (causes.length ? '<div class="ff-extra-badges">' + causes.map(function (c) { return '<span class="ff-extra-badge">' + escapeHtml(c) + '</span>'; }).join('') + '</div>' : '')
      + (s ? '<div class="ff-extra-interp ff-extra-tone-' + tone + '">'
          + '<span class="ff-badge ' + toneBadgeCls + '">' + escapeHtml(p.grade.label) + '</span>'
          + '<span class="ff-extra-interp-text">' + escapeHtml(shortInterpText(s, l)) + '</span>'
          + '</div>' : '')
      + '<div class="ff-extra-grid">' + grid + '</div>'
      + '<div class="ff-extra-help">'
      + '<b>Day to Cover</b>: 공매도 잔고를 20일 평균 거래량으로 다 갚는 데 걸리는 거래일 수(클수록 상환 물량 소화가 오래 걸림).<br>'
      + '<b>숏 압박 지수</b>: (외국인+기관 순매수)÷공매도 거래량×100. 0 이상이면 숏스퀴즈 압력 구간, 미만이면 동반 매도 구간.<br>'
      + '<b>대차잔고 증감률</b>: 대차거래(기관·외국인이 주식을 빌리고 빌려주는 거래)로 시중에 풀린 주식 잔고의 증감. '
      + '공매도는 대부분 이렇게 빌린 주식을 팔아서 이뤄지므로, 잔고가 늘면 앞으로 공매도에 쓰일 수 있는 물량이 쌓이는 중(선행 경고 신호), 줄면 빌린 주식이 상환되며 공매도 압박이 누그러지는 중이라는 뜻.<br>'
      + '<b>위험 등급</b>: ①KRX가 오늘 공매도 과열종목으로 지정/연장했고 ②최근 5거래일 주가가 실제로 하락했고 ③공매도·대차 물량이 늘어난 경우, 이 3가지가 전부 겹칠 때만 별도로 승격됩니다(하나라도 안 맞으면 위 100점 계산 등급 그대로).'
      + '</div>'
      + '</div>';
  }

  // 반대매매(담보부족·미수 강제청산) 압박 - 개별 계좌 단위 정보라 특정 매도가 반대매매인지
  // 직접 확인은 불가능하고, "주가 급락+신용융자잔고 급감(대량 상환)"이 동시에 나타나는
  // 최근 10영업일 내 가장 심한 날을 근사 신호로 보여준다(백엔드 credit_pressure_signal,
  // scripts/cloud-vm/investor_flow.py). 신용거래 자체가 없는 종목은 credit이 통째로 없을
  // 수 있어(entry.credit이 아예 undefined) 최상단에서 걸러진다.
  function buildCreditCard(credit) {
    if (!credit) return '';
    var sig = credit.signal || { flag: false, label: '데이터 없음', text: '신용융자 데이터가 없는 종목입니다.' };
    var tone = sig.flag ? 'caution' : 'neutral';
    var toneBadgeCls = TONE_BADGE_CLASS[tone] || 'ff-badge-neutral';

    var grid = extraMetric('신용융자잔고', credit.balance_qty == null ? '-' : fmtAbsShares(credit.balance_qty))
      // 2026-12-20: 긴 이름 '증감률(직전 집계 대비)'이 칸 폭에서 '집계/대비)'로 잘려 기준 설명은 값 아래 작은 글씨로 옮긴다.
      + extraMetric('신용융자잔고 증감률', credit.balance_change_pct == null ? '-' :
        '<span class="' + signClass(credit.balance_change_pct) + '">' + fmtSignedPct(credit.balance_change_pct) + '</span>'
        + '<div class="ff-extra-metric-sub">직전 집계 대비</div>');
    if (credit.as_of) grid += extraMetric('잔고 기준일', escapeHtml(credit.as_of));
    if (credit.unavailable_date) grid += extraMetric('최신 신용융자 집계', escapeHtml(credit.unavailable_date) + ' 미집계');
    if (sig.flag) {
      grid += extraMetric('감지일', escapeHtml(sig.date || '-'))
        + extraMetric('그 날 주가 등락률', '<span class="' + signClass(sig.price_change_pct) + '">' + fmtSignedPct(sig.price_change_pct) + '</span>')
        + extraMetric('그 날 잔고 증감률', '<span class="' + signClass(sig.balance_change_pct) + '">' + fmtSignedPct(sig.balance_change_pct) + '</span>');
    }

    return '<div class="ff-extra-card">'
      + '<div class="ff-extra-card-title">⚠️ 반대매매 압박</div>'
      + '<div class="ff-extra-interp ff-extra-tone-' + tone + '">'
      + '<span class="ff-badge ' + toneBadgeCls + '">' + escapeHtml(sig.label) + '</span>'
      + '<span class="ff-extra-interp-text">' + escapeHtml(sig.text) + '</span>'
      + '</div>'
      + '<div class="ff-extra-grid">' + grid + '</div>'
      + '<div class="ff-extra-help">'
      + '반대매매는 미수·신용 담보비율 미달 시 증권사가 강제로 청산하는 매도로, 개별 계좌 단위라 직접 확인할 방법이 없습니다. '
      + '"주가가 크게 떨어진 날 신용융자잔고도 크게(대량 상환) 줄었는지"를 최근 10영업일에서 찾아 <b>가능성·추정치</b>로만 보여드립니다 - 실제 반대매매 발생을 확정하지 않습니다.'
      + '</div>'
      + '</div>';
  }

  function buildPensionCard(p, name) {
    if (!p) return '';
    var streak = p.streak || { days: 0, direction: 'flat' };
    var streakLabel = streak.direction === 'buy' ? '연속 순매수' : streak.direction === 'sell' ? '연속 순매도' : '뚜렷한 방향 없음';
    var streakBadgeCls = streak.direction === 'buy' ? 'ff-badge-buy' : streak.direction === 'sell' ? 'ff-badge-sell' : 'ff-badge-neutral';
    var interp = pensionInterpText(p);
    var badgeCls = TONE_BADGE_CLASS[interp.tone] || 'ff-badge-neutral';

    return '<div class="ff-extra-card">'
      + '<div class="ff-extra-card-title">🏦 연기금 매매 동향</div>'
      + '<div class="ff-extra-streak"><span class="ff-badge ' + streakBadgeCls + '">' + streakLabel + ' ' + streak.days + '일</span></div>'
      + '<div class="ff-extra-interp ff-extra-tone-' + escapeAttr(interp.tone) + '">'
      + '<span class="ff-badge ' + badgeCls + '">' + escapeHtml(interp.label) + '</span>'
      + '<span class="ff-extra-interp-text">' + escapeHtml(interp.text) + '</span>'
      + '</div>'
      + '<div class="ff-extra-grid">'
      + extraMetric('최근 5일 순매수', fmtSignedWon(p.net_5d))
      + extraMetric('최근 20일 순매수', fmtSignedWon(p.net_20d))
      + extraMetric('최근 60일 순매수', p.net_60d == null ? '-' : fmtSignedWon(p.net_60d))
      + extraMetric('누적(' + (p.cumulative_window_days || 0) + '영업일)', fmtSignedWon(p.net_cumulative))
      + (p.official_holding ? extraMetric('국민연금 연말 보유', fmtEokWon(p.official_holding.evaluation_amount_eok)
        + ' · 지분율 ' + fmtPct(p.official_holding.holding_pct)) : '')
      + (p.large_holding_report ? extraMetric('국민연금 5% 신고(' + escapeHtml(p.large_holding_report.as_of || '-') + ' 기준)',
        '지분율 ' + fmtPct(p.large_holding_report.holding_pct)) : '')
      + '</div>'
      + '</div>';
  }

  // ---- 가격 차트: 지지/저항 + 이동평균 5/20/60일선 (?action=flowChart) ----

  var SIMPLE_PRICE_PERIODS = [['21', '1개월'], ['63', '3개월'], ['126', '6개월'], ['252', '1년'], ['all', '전체']];
  var SIMPLE_PRICE_DEFAULT = '252';
  // 종가 흐름 단순 그래프(2026-12-20): 축·도구 없이 모양만. 기간 버튼은 다른 탭과 같은 ui-btn-tab.
  function buildSimplePriceGraph(daily, period) {
    var rows = (daily || []).filter(function (d) { return d && isFinite(Number(d.close)) && Number(d.close) > 0; });
    var n = period === 'all' ? rows.length : Math.min(rows.length, Number(period) || rows.length);
    var list = rows.slice(rows.length - n);
    var buttons = '<div class="ff-simple-price-periods" role="group" aria-label="그래프 기간">' + SIMPLE_PRICE_PERIODS.map(function (p) {
      return '<button type="button" class="ui-btn ui-btn-tab' + (p[0] === period ? ' active' : '') + '" data-simple-price="' + p[0] + '" aria-pressed="' + (p[0] === period) + '">' + p[1] + '</button>';
    }).join('') + '</div>';
    if (list.length < 2) return '<div class="ff-simple-price" data-simple-price-root>' + buttons + '<div class="ff-error">그래프로 그릴 일봉이 부족합니다.</div></div>';
    var W = 800, H = 220, padT = 14, padB = 14;
    var closes = list.map(function (d) { return Number(d.close); });
    var lo = Math.min.apply(null, closes), hi = Math.max.apply(null, closes);
    if (!(hi > lo)) { hi = lo + 1; }
    function X(i) { return i / (list.length - 1) * W; }
    function Y(v) { return padT + (1 - (v - lo) / (hi - lo)) * (H - padT - padB); }
    var pts = closes.map(function (v, i) { return X(i).toFixed(1) + ',' + Y(v).toFixed(1); }).join(' ');
    var first = closes[0], last = closes[closes.length - 1];
    var change = (last / first - 1) * 100;
    var tone = change > 0 ? 'up' : change < 0 ? 'down' : 'flat';
    var hiIdx = closes.indexOf(hi), loIdx = closes.indexOf(lo);
    function price(v) { return Math.round(v).toLocaleString('ko-KR'); }
    function day(d) { var t = String(d.date || ''); var m = t.match(/(\d{4})-?(\d{2})-?(\d{2})/); return m ? m[1].slice(2) + '/' + m[2] + '/' + m[3] : t; }
    var svg = '<svg class="ff-simple-price-svg is-' + tone + '" viewBox="0 0 ' + W + ' ' + H + '" preserveAspectRatio="none" role="img" aria-label="종가 흐름 그래프 ' + escapeAttr(day(list[0]) + '~' + day(list[list.length - 1])) + '">'
      + '<polygon class="ff-simple-price-area" points="0,' + H + ' ' + pts + ' ' + W + ',' + H + '"/>'
      + '<polyline class="ff-simple-price-line" points="' + pts + '"/>'
      + '<line class="ff-simple-price-base" x1="0" x2="' + W + '" y1="' + Y(first).toFixed(1) + '" y2="' + Y(first).toFixed(1) + '"/>'
      + '</svg>';
    return '<div class="ff-simple-price" data-simple-price-root>'
      + '<div class="ff-simple-price-head">' + buttons
      + '<div class="ff-simple-price-sum"><span>기간 등락</span><b class="' + tone + '">' + (change > 0 ? '+' : '') + change.toFixed(1) + '%</b>'
      + '<span>고가 ' + price(hi) + ' · 저가 ' + price(lo) + '</span></div></div>'
      + '<div class="ff-simple-price-plot">' + svg
      + '<i class="ff-simple-price-dot hi" style="left:' + (hiIdx / (list.length - 1) * 100).toFixed(2) + '%;top:' + (Y(hi) / H * 100).toFixed(2) + '%" title="최고 종가 ' + price(hi) + '"></i>'
      + '<i class="ff-simple-price-dot lo" style="left:' + (loIdx / (list.length - 1) * 100).toFixed(2) + '%;top:' + (Y(lo) / H * 100).toFixed(2) + '%" title="최저 종가 ' + price(lo) + '"></i></div>'
      + '<div class="ff-simple-price-dates"><span>' + escapeHtml(day(list[0])) + '</span><span>' + escapeHtml(day(list[list.length - 1])) + ' 종가 ' + price(last) + '</span></div>'
      + '<p class="ff-simple-price-note">종가를 이은 흐름 모양입니다. 점선은 기간 첫날 종가, 캔들·이평선·그리기 도구는 차트 화면에서 볼 수 있습니다.</p>'
      + '</div>';
  }
  function wireSimplePriceGraph(box, chartData) {
    var view = box.querySelector('#ffViewChart');
    if (!view) return;
    view.addEventListener('click', function (e) {
      var btn = e.target.closest ? e.target.closest('[data-simple-price]') : null;
      var root = btn && btn.closest('[data-simple-price-root]');
      if (!root || !chartData || !chartData.daily) return;
      var period = btn.getAttribute('data-simple-price');
      root.outerHTML = buildSimplePriceGraph(chartData.daily, period);
      var again = view.querySelector('[data-simple-price="' + period + '"]'); if (again) again.focus();
    });
  }

  function buildFlowChartCard(chartData, techScore) {
    var body;
    if (!chartData || chartData.error || !chartData.daily || chartData.daily.length < 2) {
      body = '<div class="ff-error">' + escapeHtml((chartData && chartData.message) || '차트 데이터를 불러오지 못했어요.') + '</div>';
    } else {
      // 2026-12-20 사용자 요청: 종목분석의 큰 캔들 차트(이평선·그리기 도구·보조지표)는 차트 화면과 중복이라 빼고,
      // 종가 흐름의 모양만 보이는 단순 선 그래프로 바꾼다. 큰 차트 기능은 차트 화면(/page/stock-search)에 남는다.
      body = buildSimplePriceGraph(chartData.daily, SIMPLE_PRICE_DEFAULT)
        + (chartData.source === 'flow-fallback'
          ? '<div class="ff-hint">일봉 원천 응답이 지연되어 수급 응답의 종가로 임시 표시 중입니다.</div>'
          : '')
        + (chartData.degraded ? '<div class="ff-hint">대체 경로의 일봉을 표시합니다. 데이터 기준일은 그래프 날짜를 확인하세요.</div>' : '')
        + buildTechBreakdown(techScore)
        + buildRsiSection(chartData.daily);
    }
    return '<div class="ff-extra-card ff-flow-chart-card">'
      + '<div class="ff-extra-card-title">📉 가격 차트</div>' + chartFlowSummaryHtml(chartData)
      + body
      + '</div>';
  }

  function buildLwLegend() {
    return '<div class="ff-legend">'
      + '<span class="ff-legend-item ff-legend-click" data-line-key="ma3" title="눌러서 이 선을 굵게"><i class="ff-dot" style="background:' + MA_COLORS.ma3 + '"></i>3일선</span>'
      + '<span class="ff-legend-item ff-legend-click" data-line-key="ma5" title="눌러서 이 선을 굵게"><i class="ff-dot" style="background:' + MA_COLORS.ma5 + '"></i>5일선</span>'
      + '<span class="ff-legend-item ff-legend-click" data-line-key="ma20" title="눌러서 이 선을 굵게"><i class="ff-dot" style="background:' + MA_COLORS.ma20 + '"></i>20일선</span>'
      + '<span class="ff-legend-item ff-legend-click" data-line-key="ma60" title="눌러서 이 선을 굵게"><i class="ff-dot" style="background:' + MA_COLORS.ma60 + '"></i>60일선</span>'
      + '<span class="ff-legend-item ff-legend-click" data-line-key="ma112" title="눌러서 이 선을 굵게"><i class="ff-dot" style="background:' + MA_COLORS.ma112 + '"></i>112일선</span>'
      + '<span class="ff-legend-item ff-legend-click" data-line-key="ma224" title="눌러서 이 선을 굵게"><i class="ff-dot" style="background:' + ma224Color() + '"></i>224일선</span>'
      + '<span class="ff-legend-item ff-legend-click" data-line-key="ma448" title="눌러서 이 선을 굵게"><i class="ff-dot" style="background:' + MA_COLORS.ma448 + '"></i>448일선</span>'
      + '<span class="ff-legend-item"><i class="ff-dot" style="background:var(--num-down)"></i>지지선</span>'
      + '<span class="ff-legend-item"><i class="ff-dot" style="background:var(--num-up)"></i>저항선</span>'
      // 2026-09-01: 범례는 실제 그려지는 것만 둔다(그려지지도 않는 공시·실적을 광고하던
      // 흔적을 지웠다). 2026-09-12에 '수급' 마커 자체를 없애 그 범례 항목도 함께 뺐다.
      + '</div>';
  }

  var movingAverageShortEnabled = true;   // 단기 3·5·20·60일선
  var movingAverageLongEnabled = true;    // 장기 112·224·448일선
  var movingAverageOverlaySeries = [];    // [{ key, group, series, base }]
  var flowLineHighlight = {};             // 범례를 눌러 굵게 표시한 이동평균선 키(2026-10-22)
  var bollingerEnabled = false;
  var bollingerOverlaySeries = [];
  var waveBandEnabled = false;      // 파동 밴드(2026-12-03, chart-core 공통)
  var waveBandOverlaySeries = [];
  // 예전 추세 배지의 잔여 DOM만 정리한다. 보조 설명은 대파동에 통합한다.
  function renderTrendBadge(container) {
    if(container)container.querySelectorAll('.ff-trend-badge').forEach(function(el){el.remove();});
  }
  function renderSupplyBadge(container) {
    if(container)container.querySelectorAll('.ff-supply-badge').forEach(function(el){el.remove();});
  }

  var supplyDisplayMode = 'detail';
  var accumulationEnabled = true;   // 수급 흔적 표시(기존 토글 ID 유지) - 이벤트 마커와 한 플러그인에 합쳐 건다
  var flowMarkerHolder = null, flowMarkerCtx = null;

  function removeBollingerOverlay() {
    bollingerOverlaySeries.forEach(function (series) { try { lwcChart.removeSeries(series); } catch (e) { /* 이미 제거된 차트 */ } });
    bollingerOverlaySeries = [];
  }

  function addBollingerOverlay(daily) {
    if (!lwcChart || bollingerOverlaySeries.length || !daily || !global.NineChartCore) return;
    bollingerOverlaySeries = global.NineChartCore.addBollingerBands(lwcChart, global.LightweightCharts, daily);
  }

  function removeWaveBandOverlay() {
    waveBandOverlaySeries.forEach(function (series) { try { lwcChart.removeSeries(series); } catch (e) { /* 이미 제거된 차트 */ } });
    waveBandOverlaySeries = [];
  }

  function addWaveBandOverlay(daily) {
    if (!lwcChart || waveBandOverlaySeries.length || !daily || !global.NineChartCore || typeof global.NineChartCore.addWaveBand !== 'function') return;
    waveBandOverlaySeries = global.NineChartCore.addWaveBand(lwcChart, global.LightweightCharts, daily);
  }

  // 범례의 이동평균 항목을 누르면 해당 선을 굵게, 다시 누르면 원래 굵기로(2026-10-22 사용자 요청).
  function applyFlowLineHighlight() {
    movingAverageOverlaySeries.forEach(function (item) {
      try { item.series.applyOptions({ lineWidth: flowLineHighlight[item.key] ? item.base + 2.5 : item.base }); } catch (e) { /* 제거된 차트면 무시 */ }
    });
    document.querySelectorAll('#foreign-flow .ff-legend [data-line-key]').forEach(function (el) {
      el.classList.toggle('is-on', !!flowLineHighlight[el.getAttribute('data-line-key')]);
    });
  }
  function wireMovingAverageToggle(box) {
    var legend = box.querySelector('.ff-legend');
    if (legend) legend.addEventListener('click', function (event) {
      var hit = event.target.closest ? event.target.closest('[data-line-key]') : null;
      if (!hit) return;
      var key = hit.getAttribute('data-line-key');
      flowLineHighlight[key] = !flowLineHighlight[key];
      applyFlowLineHighlight();
    });
    function apply() {
      movingAverageOverlaySeries.forEach(function (item) {
        var on = item.group === 'short' ? movingAverageShortEnabled : movingAverageLongEnabled;
        try { item.series.applyOptions({ visible: on }); } catch (e) { /* 제거된 차트면 무시 */ }
      });
    }
    var shortToggle = box.querySelector('#ffMaShortToggle'), longToggle = box.querySelector('#ffMaLongToggle');
    if (shortToggle) shortToggle.addEventListener('change', function () { movingAverageShortEnabled = shortToggle.checked; apply(); });
    if (longToggle) longToggle.addEventListener('change', function () { movingAverageLongEnabled = longToggle.checked; apply(); });
  }

  // 자동 파동 체크·규모 선택: 분석은 캐시를 재사용하고 규모만 바꿔 다시 그린다(chart-wave-overlay 가 연결).
  // 파동 모듈·분석 엔진은 체크를 켜는 순간에야 받는다(안 쓰면 요청도 없다).
  function wireWaveControls(box) {
    var toggle = box.querySelector('[data-chart-wave-toggle]');
    if (!toggle) return;
    toggle.onchange = function () {
      waveState.enabled = toggle.checked;   // 모듈이 오기 전에 누른 값을 먼저 반영한다
      loadChartCore().then(function (core) { return core.loadModule('wave'); }).then(function (Wave) {
        if (!toggle.isConnected) return;
        // 전체화면은 가격 차트 패널을 원래 #foreign-flow 밖으로 옮긴다.
        // 현재 체크박스가 속한 패널에 연결하고, 이전 지연 로더를 다시 호출하지 않는다.
        Wave.wireControls(toggle.closest('.ff-price-chart-panel') || box, waveState, function () { applyFlowWave(); }, 'ff');
        applyFlowWave();
      }).catch(function () { toggle.checked = false; waveState.enabled = false; /* 파동 모듈을 못 받아도 차트는 그대로 */ });
    };
    if (waveState.enabled) { toggle.checked = true; toggle.onchange(); }   // 이전 종목에서 켜 둔 상태를 이어 간다
  }

  // 켜져 있으면 모듈을 받아 현재 차트에 붙이고 계산, 꺼져 있으면 층을 걷어 낸다.
  function applyFlowWave() {
    if (!drawingCtl) return;
    var ctlNow = drawingCtl;
    if (!waveState.enabled && !waveHandle) return;
    loadChartCore().then(function (core) { return core.loadModule('wave'); }).then(function (Wave) {
      if (drawingCtl !== ctlNow || ctlNow.detached) return;
      if (!waveHandle) waveHandle = Wave.attach({ core: global.NineChartCore, ctl: ctlNow, key: ctlNow.shapes.key, timeframe: 'day', bars: ctlNow.shapes.bars, state: waveState, font: flowChartFont, summaryFont: flowChartFont, summaryTop: 4 });
      waveHandle.apply();
    }).catch(function () { /* 파동 모듈을 못 받아도 차트는 그대로 */ });
  }

  // 일목균형표는 캔들과 겹치는 별도 보조지표라 체크박스로 켜고 끈다(기본 꺼짐).
  var ichimokuEnabled = false;
  var supportResistanceEnabled = false;
  var volumeMultipleEnabled = false;   // 거래량 체감 배수(진한 막대·3배↑ 라벨)
  var flowVolumePane = null;
  var flowSrCtx = null;
  var ichimokuOverlaySeries = [];
  var ichimokuCloudPrimitive = null; // { series, primitive }

  // 선행스팬1(A)·2(B)를 같은 시각끼리 짝지어 { time, a, b } 배열로 만든다(js/pattern-scan.js와
  // 동일 로직 - 두 계열은 필요 기간이 달라 시작 시점이 어긋나므로 B가 있는 시각만 교집합으로 뽑음).
  function pairIchimokuBand(aPts, bPts) {
    var bMap = {};
    for (var i = 0; i < bPts.length; i++) bMap[bPts[i].time] = bPts[i].value;
    var out = [];
    for (var j = 0; j < aPts.length; j++) {
      var t = aPts[j].time;
      if (Object.prototype.hasOwnProperty.call(bMap, t)) out.push({ time: t, a: aPts[j].value, b: bMap[t] });
    }
    return out;
  }

  // 구름 채우기 시리즈 플러그인은 차트 공통 엔진(js/chart-core.js createCloudPrimitive)을 쓴다.
  function createIchimokuCloudPrimitive(bandPts, cloudColor) { return global.NineChartCore.createCloudPrimitive(bandPts, cloudColor); }

  // computeIchimoku(daily)는 computeIchimokuScore가 이미 쓰는 기존 함수를 그대로 재사용한다
  // (전환선/기준선도 내부적으로 계산해야 선행스팬이 나오지만, 화면엔 구름 경계선 2개만 그림).
  function addIchimokuOverlay(daily) {
    if (!lwcChart || ichimokuOverlaySeries.length || !daily || daily.length < ICHIMOKU_SENKOU_B_PERIOD) return;
    var ichi = computeIchimoku(daily);
    var seriesByKey = {};
    [['senkouA', ichi.senkouA], ['senkouB', ichi.senkouB]].forEach(function (pair) {
      var key = pair[0], pts = pair[1];
      if (!pts.length) return;
      // 선행스팬 데이터는 미래 시간축 계산에 사용하되 경계선은 투명하게 숨기고,
      // 두 선 사이의 하늘색 구름만 표시한다.
      var series = lwcChart.addSeries(global.LightweightCharts.LineSeries, { color: ICHIMOKU_BORDER_COLOR, lineWidth: 1, priceLineVisible: false, lastValueVisible: false });
      series.setData(pts);
      ichimokuOverlaySeries.push(series);
      seriesByKey[key] = series;
    });

    if (seriesByKey.senkouA && typeof seriesByKey.senkouA.attachPrimitive === 'function') {
      try {
        var bandPts = pairIchimokuBand(ichi.senkouA, ichi.senkouB);
        if (bandPts.length > 1) {
          var cloudPal = global.NineChartCore.studyPalette ? global.NineChartCore.studyPalette('ichimoku') : null;
          var cloudPrimitive = createIchimokuCloudPrimitive(bandPts, cloudPal ? cloudPal.fill : ICHIMOKU_CLOUD_FILL);
          seriesByKey.senkouA.attachPrimitive(cloudPrimitive);
          ichimokuCloudPrimitive = { series: seriesByKey.senkouA, primitive: cloudPrimitive };
        }
      } catch (e) { /* primitive 렌더링을 지원하지 않는 차트에서는 구름을 생략한다 */ }
    }
  }

  function removeIchimokuOverlay() {
    if (lwcChart) {
      if (ichimokuCloudPrimitive) {
        try { ichimokuCloudPrimitive.series.detachPrimitive(ichimokuCloudPrimitive.primitive); } catch (e) { /* 무시 */ }
      }
      ichimokuOverlaySeries.forEach(function (s) { try { lwcChart.removeSeries(s); } catch (e) { /* 이미 제거됐으면 무시 */ } });
    }
    ichimokuOverlaySeries = [];
    ichimokuCloudPrimitive = null;
  }

  function wireIchimokuToggle(box, chartData) {
    // 보조지표 팝오버 상세: 일목·볼린저 색, 추세 리본 하위 표시(각도·기간대칭). 바꾸면 켜져 있는 것만 다시 그린다.
    function daily() { return chartData && chartData.daily; }
    function detail(make) {
      return function (host) {
        var core = global.NineChartCore;
        if (!core || !core.studyPaletteDetail) { host.innerHTML = '<p class="nine-studies-note">차트를 불러온 뒤 설정할 수 있습니다.</p>'; return; }
        make(core)(host);
      };
    }
    if (global.NineUI.chartOptions) global.NineUI.chartOptions(box, { details: {
      ichimoku: detail(function (core) { return core.studyPaletteDetail('ichimoku', function () { if (ichimokuEnabled) { removeIchimokuOverlay(); addIchimokuOverlay(daily()); } }); }),
      bollinger: detail(function (core) { return core.studyPaletteDetail('bollinger', function () { if (bollingerEnabled) { removeBollingerOverlay(); addBollingerOverlay(daily()); } }); }),
      waveband: detail(function (core) { return core.waveBandDetail(function () { if (waveBandEnabled) { removeWaveBandOverlay(); addWaveBandOverlay(daily()); } }); })
    } });
    var bollingerToggle = box.querySelector('#ffBollingerToggle');
    if (bollingerToggle) bollingerToggle.addEventListener('change', function () {
      bollingerEnabled = bollingerToggle.checked;
      if (bollingerEnabled) addBollingerOverlay(chartData && chartData.daily); else removeBollingerOverlay();
    });
    var waveBandToggle = box.querySelector('#ffWaveBandToggle');
    if (waveBandToggle) waveBandToggle.addEventListener('change', function () {
      waveBandEnabled = waveBandToggle.checked;
      if (waveBandEnabled) addWaveBandOverlay(chartData && chartData.daily); else removeWaveBandOverlay();
    });
    var accToggle = box.querySelector('#ffAccumulationToggle');
    if (accToggle) accToggle.addEventListener('change', function () {
      accumulationEnabled = accToggle.checked;
      var ctx = flowMarkerCtx;
      if (ctx && flowMarkerHolder && lwcChart === ctx.chart && global.NineChartCore) {
        flowMarkerHolder.supplyMode=supplyDisplayMode;
        global.NineChartCore.setSupplyTraceMarkers(ctx.LWC, ctx.series, ctx.bars, accumulationEnabled, flowMarkerHolder);
        renderSupplyBadge(flowMarkerHolder.container, ctx.bars);
        lwcMarkers = flowMarkerHolder.plugin;
      }
    });
    var srToggle = box.querySelector('#ffSupportResistanceToggle');
    if (srToggle) {
      srToggle.addEventListener('change', function () {
        supportResistanceEnabled = srToggle.checked;
        if (!supportResistanceEnabled) {
          if (flowSrCleanup) { flowSrCleanup(); flowSrCleanup = null; }
        } else if (flowSrCtx && lwcChart === flowSrCtx.chart) {
          setupFlowSupportResistance(flowSrCtx.container, flowSrCtx.chart, flowSrCtx.series, flowSrCtx.daily, flowSrCtx.levels, flowSrCtx.LWC);
        }
      });
    }
    var volMultToggle = box.querySelector('#ffVolMultToggle');
    if (volMultToggle) {
      volMultToggle.addEventListener('change', function () {
        volumeMultipleEnabled = volMultToggle.checked;
        if (flowVolumePane && typeof flowVolumePane.setMultiples === 'function') flowVolumePane.setMultiples(volumeMultipleEnabled);
      });
    }
    var toggle = box.querySelector('#ffIchimokuToggle');
    if (!toggle) return;
    toggle.addEventListener('change', function () {
      ichimokuEnabled = toggle.checked;
      if (ichimokuEnabled) addIchimokuOverlay(chartData && chartData.daily); else removeIchimokuOverlay();
    });
  }

  // ---- 매물대 아파트(2026-08-02: 매수/매도벽 구분 폐기, 순수 거래량 매물대로 전환) ----
  // 개인/외국인/기관 순매수·순매도 벽으로 나눠 보여주던 이전 버전은 "매도벽은 필요 없다,
  // 토스처럼 그냥 매물대(거래량)만 보여달라"는 사용자 요청으로 걷어냈다. 이제 차트 탭의
  // 매물대 오버레이(VP, 아래 computeVolumeProfile)와 완전히 같은 계산을 아파트 형태로만
  // 다르게 그린다 - 데이터도 chartData.daily(가격+거래량, 최대 500거래일)를 그대로
  // 재사용해서 수급 API(63거래일 상한)에 더는 의존하지 않는다. 층수(bin 개수)는 카드 안의
  // 확대(+)/축소(-) 버튼으로 즉시 바꿀 수 있다 - 서버 재조회 없이 이미 받아온
  // chartData.daily만으로 다시 계산하므로 즉시 반영된다(토스 차트에서 확대/축소하면
  // 매물대가 다시 그려지는 것과 같은 원리를 층수 조절로 구현).
  var APT_LOOKBACK_DAYS = 120;
  var APT_BIN_STEPS = [12, 18, 24, 36, 48];
  var APT_BIN_DEFAULT_INDEX = 2; // 24층 기본

  // bins[i].low/high를 직접 훑어 찾는다(구간 폭이 일정하지 않은 bins가 들어와도 맞도록
  // minLow+i*binSize 공식에 기대지 않는다).
  function aptBinIndex(profile, price) {
    if (!profile || price == null || !(profile.maxHigh > profile.minLow)) return -1;
    var bins = profile.bins;
    for (var i = 0; i < bins.length; i++) {
      if (price <= bins[i].high) return i;
    }
    return bins.length - 1;
  }

  // 원본 매물대는 최대 48개 가격 구간까지 내려오지만, 화면에서는 인접 구간을 12행 안팎으로
  // 합쳐 가격의 연속성은 유지하면서 한눈에 비교할 수 있게 한다.
  // 2026-09-15: 구간 경계를 호가단위에 맞춘 뒤로 구간 수가 요청값 근처로 달라진다. 비율로 나누면
  // 행마다 묶는 구간 수가 들쭉날쭉해 행 폭이 달라지므로, 아래(낮은 가격)부터 같은 개수씩 묶는다.
  function compactAptProfileBins(profile, rowCount) {
    if (!profile || !profile.bins || !profile.bins.length) return [];
    var bins = profile.bins;
    var groupSize = Math.max(1, Math.round(bins.length / Math.max(1, Number(rowCount) || 12)));
    var compacted = [];
    for (var start = 0; start < bins.length; start += groupSize) {
      var end = Math.min(bins.length, start + groupSize);
      var chunk = bins.slice(start, end);
      var volume = chunk.reduce(function (sum, bin) {
        return sum + Math.max(0, Number(bin.volume) || 0);
      }, 0);
      compacted.push({
        low: Number(chunk[0].low),
        high: Number(chunk[chunk.length - 1].high),
        volume: volume,
        start: start,
        end: end - 1,
        synthetic: false
      });
    }
    return compacted;
  }

  // 호가창처럼 현재가를 기준으로 위·아래를 나눠 보여주되, 실제 매물대에 없는 가격을
  // 거래량 데이터로 오인하지 않도록 빈 구간은 synthetic=true로 표시한다. 위·아래가
  // 한쪽으로 치우친 경우에도 현재가 주변에 최소 3개 구간씩 남겨 방향을 읽기 쉽게 한다.
  function buildAptOrderBookRows(rows, currentPrice) {
    if (!rows || !rows.length) return { rows: [], currentIndex: -1, aboveVolume: 0, belowVolume: 0 };

    var actualRows = rows.map(function (row) {
      return Object.assign({}, row, { synthetic: false });
    });
    var widths = actualRows.map(function (row) {
      return Math.abs(Number(row.high) - Number(row.low));
    }).filter(function (width) { return isFinite(width) && width > 0; }).sort(function (a, b) { return a - b; });
    var step = widths.length ? widths[Math.floor(widths.length / 2)] : 1;
    if (!(step > 0) || !isFinite(step)) step = 1;

    function emptyRow(low, high) {
      return { low: low, high: high, volume: 0, start: -1, end: -1, synthetic: true };
    }

    var current = Number(currentPrice);
    var currentIndex = isFinite(current) ? actualRows.findIndex(function (row) {
      return current >= Number(row.low) && current <= Number(row.high);
    }) : -1;
    if (currentIndex < 0 && isFinite(current)) {
      var insertIndex = actualRows.findIndex(function (row) { return Number(row.low) > current; });
      // 2026-09-15: 빈 현재가 행도 호가단위에 맞춘 구간 격자 위에 둔다(현재가±반 칸이면 어중간한 가격이 됨).
      var gridOrigin = Number(actualRows[0].low);
      var gridLow = gridOrigin + Math.floor((current - gridOrigin) / step) * step;
      var currentRow = emptyRow(gridLow, gridLow + step);
      currentRow.isCurrent = true;
      if (insertIndex < 0) {
        actualRows.push(currentRow);
        currentIndex = actualRows.length - 1;
      } else {
        actualRows.splice(insertIndex, 0, currentRow);
        currentIndex = insertIndex;
      }
    }
    if (currentIndex < 0) {
      return { rows: actualRows, currentIndex: -1, aboveVolume: 0, belowVolume: 0 };
    }

    var currentRowAtIndex = actualRows[currentIndex];
    var belowRows = actualRows.slice(0, currentIndex);
    var aboveRows = actualRows.slice(currentIndex + 1);
    while (aboveRows.length < 3) {
      var aboveBase = aboveRows.length ? Number(aboveRows[aboveRows.length - 1].high) : Number(currentRowAtIndex.high);
      aboveRows.push(emptyRow(aboveBase, aboveBase + step));
    }
    while (belowRows.length < 3) {
      var belowBase = belowRows.length ? Number(belowRows[0].low) : Number(currentRowAtIndex.low);
      belowRows.unshift(emptyRow(belowBase - step, belowBase));
    }

    function volumeOf(list) {
      return list.reduce(function (sum, row) { return sum + Math.max(0, Number(row.volume) || 0); }, 0);
    }
    return {
      rows: belowRows.concat([currentRowAtIndex], aboveRows),
      currentIndex: belowRows.length,
      aboveVolume: volumeOf(aboveRows),
      belowVolume: volumeOf(belowRows)
    };
  }

  // 2026-10-04 미니 매물대 → 2026-12-23 사용자 선택: 현재가를 수면으로 두고 타이타닉·빙산·잠수부로 그린다.
  // 거래량 비율을 100명으로 바꾼 추정치다(실제 보유자 수가 아니다). 빙산 폭 = 그 가격대 거래량.
  function peopleOf_(bins) {
    var total = bins.reduce(function (sum, b) { return sum + b.volume; }, 0);
    if (!(total > 0)) return bins.map(function () { return 0; });
    var raw = bins.map(function (b) { return b.volume / total * 100; });
    var out = raw.map(Math.floor);
    var left = 100 - out.reduce(function (sum, n) { return sum + n; }, 0);
    raw.map(function (v, i) { return [v - out[i], i]; }).sort(function (a, b) { return b[0] - a[0] || a[1] - b[1]; })
      .slice(0, left).forEach(function (pair) { out[pair[1]] += 1; });
    return out;
  }

  function buildMiniProfileSvg_(profile, currentPrice, avgPrice) {
    var bins = compactAptProfileBins(profile, 12);
    if (!bins.length) return '';
    var lo = Number(bins[0].low), hi = Number(bins[bins.length - 1].high);
    var cur = Number(currentPrice), hasCur = currentPrice != null && isFinite(cur) && cur > 0;
    if (hasCur) { lo = Math.min(lo, cur); hi = Math.max(hi, cur); }
    if (!(hi > lo)) return '';
    var W = 222, H = 430, padT = 48, padB = 34, cx = 166, half = 48;
    var maxVol = bins.reduce(function (m, b) { return Math.max(m, b.volume); }, 0) || 1;
    function Y(price) { return padT + (hi - price) / (hi - lo) * (H - padT - padB); }
    function f(n) { return Math.round(n * 10) / 10; }
    var sea = hasCur ? Y(cur) : H - padB;
    var people = peopleOf_(bins);
    // 위(고가)부터: 가격 구간 가운데 높이, 빙산 반폭, 상태(above=물림, on=본전 근처, below=수익)
    var rows = bins.map(function (b, i) {
      var low = Number(b.low), high = Number(b.high);
      var state = !hasCur ? 'below' : cur >= low && cur < high ? 'on' : (low + high) / 2 > cur ? 'above' : 'below';
      return { low: low, high: high, n: people[i], state: state, y: Y((low + high) / 2), w: 3 + b.volume / maxVol * (half - 3) };
    }).reverse();
    function sum(state) { return rows.reduce(function (acc, r) { return acc + (r.state === state ? r.n : 0); }, 0); }
    var jag = [3, -2, 2, -4, 3, -2, 4, -3, 2, -3, 3, 0];
    var tip = f(Math.max(padT - 6, Y(hi))), keel = f(Y(lo) + 6);
    var ice = cx + ',' + tip + ' ' + rows.map(function (r, i) { return f(cx - r.w - jag[i % 12]) + ',' + f(r.y); }).join(' ')
      + ' ' + cx + ',' + keel + ' ' + rows.map(function (r, i) { return f(cx + r.w + jag[(i + 5) % 12]) + ',' + f(r.y); }).reverse().join(' ');
    var id = 'ffSea' + Math.round(sea * 10) + '-' + Math.round(maxVol);
    function person(x, y) {
      return '<g class="ff-sea-person" transform="translate(' + f(x) + ',' + f(y) + ')"><circle cy="-9" r="2.6"/><path d="M-3 0V-3.5Q-3-6 0-6T3-3.5V0Z"/></g>';
    }
    function diver(x, y, k) {
      return '<g transform="translate(' + f(x) + ',' + f(y) + ') rotate(' + [-8, 6, -3, 9][k % 4] + ') scale(.6)">'
        + '<rect class="ff-sea-tank" x="-6" y="-7" width="9" height="3.5" rx="1.7"/><path class="ff-sea-suit" d="M-8 0Q-2-5 6-1Q-1 4-8 0Z"/>'
        + '<circle class="ff-sea-suit" cx="9" cy="-2" r="3.6"/><rect class="ff-sea-mask" x="9.5" y="-4" width="3.6" height="3" rx="1"/>'
        + '<path class="ff-sea-fin" d="M-8 0L-16-4V3Z"/><g class="ff-sea-bubble"><circle cx="14" cy="-8" r="1.8"/><circle cx="17" cy="-13" r="1.2"/></g></g>';
    }
    var avg = Number(avgPrice);
    var avgLine = isFinite(avg) && avg >= lo && avg <= hi
      ? '<line class="ff-mini-avg" x1="0" x2="' + W + '" y1="' + f(Y(avg)) + '" y2="' + f(Y(avg)) + '"><title>시장 평균단가</title></line>' : '';
    var out = '<defs><clipPath id="' + id + 'a"><rect width="' + W + '" height="' + f(sea) + '"/></clipPath>'
      + '<clipPath id="' + id + 'w"><rect y="' + f(sea) + '" width="' + W + '" height="' + f(H - sea) + '"/></clipPath></defs>'
      + '<rect class="ff-sea-water" y="' + f(sea) + '" width="' + W + '" height="' + f(H - sea) + '"/>'
      + '<rect class="ff-sea-deep" y="' + f(sea + (H - sea) * .55) + '" width="' + W + '" height="' + f((H - sea) * .45) + '"/>'
      + avgLine
      + '<polygon class="ff-sea-ice" points="' + ice + '" clip-path="url(#' + id + 'a)"/>'
      + '<polygon class="ff-sea-ice is-under" points="' + ice + '" clip-path="url(#' + id + 'w)"/>';
    var k = 0;
    rows.forEach(function (r) {
      var title = '<title>' + Math.round(r.low).toLocaleString('ko-KR') + '~' + Math.round(r.high).toLocaleString('ko-KR') + ' · 100명 중 ' + r.n + '명</title>';
      out += '<g>' + title + '<text class="ff-sea-price" x="3" y="' + f(r.y + 3.5) + '">' + Math.round(r.low).toLocaleString('ko-KR') + '</text>';
      if (r.n) {
        if (r.state === 'above') out += person(cx - r.w - 9, r.y + 5);
        if (r.state === 'below') {
          var count = Math.max(1, Math.round(r.n / 5));
          var start = 56, end = Math.max(start, cx - r.w - 14);
          var gap = count > 1 ? Math.min(19, (end - start) / (count - 1)) : 0;
          for (var d = 0; d < count; d++) out += diver(start + d * gap, r.y + 2, k++);
        }
        if (r.state !== 'on') out += '<text class="ff-sea-count" x="' + cx + '" y="' + f(r.y + 3.5) + '" text-anchor="middle">' + r.n + '명</text>';
      }
      out += '</g>';
    });
    var wave = '';
    for (var w = 0; w < 6; w++) wave += ' q10 -4 20 0 t20 0';
    out += '<path class="ff-sea-line" d="M0 ' + f(sea) + wave + '"/>';
    if (hasCur) {
      var ship = '<path class="ff-sea-hull" d="M0-7H66L60 6H8Z"/><path class="ff-sea-keel" d="M8 6H60L62.5 1.5H4.5Z"/><rect class="ff-sea-deck" x="12" y="-12" width="44" height="5"/>';
      for (var i = 0; i < 4; i++) ship += '<rect class="ff-sea-funnel" x="' + (17 + i * 10) + '" y="-22" width="5" height="10"/><rect class="ff-sea-hull" x="' + (17 + i * 10) + '" y="-24" width="5" height="2.5"/>';
      for (var j = 0; j < 8; j++) ship += '<circle class="ff-sea-light" cx="' + (11 + j * 6.6) + '" cy="-2" r="1"/>';
      var on = sum('on');
      out += '<g transform="translate(40,' + f(sea) + ')"><g class="ff-sea-ship">' + ship + '</g></g>'
        + '<text class="ff-mini-cur-label" x="40" y="' + f(Math.max(11, sea - 30)) + '">' + (on ? '' : '현재 ') + Math.round(cur).toLocaleString('ko-KR') + (on ? ' · 승선 ' + on + '명' : '') + '</text>';
    }
    out += '<text class="ff-sea-sum is-above" x="' + (W - 3) + '" y="11" text-anchor="end">위에 물린 ' + sum('above') + '명</text>'
      + '<text class="ff-sea-sum" x="' + (W - 3) + '" y="' + (H - 7) + '" text-anchor="end">잠수부: 수익 ' + sum('below') + '명</text>';
    var label = '100명 중 위에 물린 ' + sum('above') + '명, 본전 근처 ' + sum('on') + '명, 수익 ' + sum('below') + '명';
    return '<svg class="ff-apt-mini-svg" viewBox="0 0 ' + W + ' ' + H + '" data-avg="' + (isFinite(avg) ? avg : '') + '" role="img" aria-label="전체 매물대 그림: ' + label + '">' + out + '</svg>';
  }

  function buildSimpleVolumeProfileHtml(profile, currentPrice, avgPrice, periodLabel, holdingAveragePrice, code) {
    if (!profile || !profile.bins || !profile.bins.length) {
      return '<div class="ff-apt-empty">이 구간엔 매물대를 계산할 데이터가 부족해요.</div>';
    }
    var compactRows = compactAptProfileBins(profile, 12);
    var orderBook = buildAptOrderBookRows(compactRows, currentPrice);
    var rows = orderBook.rows;
    // 2026-09-15: 평균단가는 가중평균이라 호가단위에 맞지 않는 값이 나온다 - 화면에는 가장 가까운 호가로 보인다.
    var avgNumber = Number(avgPrice);
    var displayAvg = avgPrice != null && isFinite(avgNumber) && profile.integerPrices
      ? Math.round(avgNumber / krxTickSize(avgNumber)) * krxTickSize(avgNumber) : avgPrice;
    // 마지막 행만 구간 수가 적을 수 있다(compactAptProfileBins) - 막대 길이·최대 판정은 같은 가격폭으로 환산해 비교한다.
    var groupBins = rows.reduce(function (max, row) { return row.synthetic ? max : Math.max(max, row.end - row.start + 1); }, 1);
    function widthVolume(row) {
      var count = row.end - row.start + 1;
      return row.synthetic || !(count > 0) ? 0 : row.volume * groupBins / count;
    }
    var totalVolume = profile.bins.reduce(function (sum, bin) { return sum + Math.max(0, Number(bin.volume) || 0); }, 0);
    var maxVolume = rows.reduce(function (max, row) { return Math.max(max, widthVolume(row)); }, 0);
    // 눈에 보이는 막대는 세부 구간을 합친 행이다. 강조 가격대도 그 행 중 거래량
    // 최댓값으로 골라 가장 긴 막대와 '최대 매물대'가 어긋나지 않게 한다.
    var pocRow = rows.findIndex(function (row) { return row.volume > 0 && widthVolume(row) === maxVolume; });
    var pocBin = pocRow >= 0 ? rows[pocRow] : null;
    var showHolding = holdingAveragePrice !== undefined;
    var myAverage = Number(holdingAveragePrice);
    var hasMyAverage = showHolding && isFinite(myAverage) && myAverage > 0;
    var isUs = /^US:/i.test(String(code || ''));

    function won(value) {
      if (value == null || !isFinite(Number(value))) return '-';
      return isUs ? '$' + Number(value).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
        : Math.round(Number(value)).toLocaleString('ko-KR') + '원';
    }
    var referenceOpen = Number(profile.openPrice);
    var lowerLimit = Number(profile.lowerLimit);
    var upperLimit = Number(profile.upperLimit);
    var limitHtml = '';
    if (isFinite(referenceOpen) && referenceOpen > 0 && isFinite(lowerLimit) && isFinite(upperLimit)) {
      limitHtml = '<div class="ff-apt-simple-limits" aria-label="시가 기준 참고 가격 범위">'
        + '<span class="basis">시가 기준 ±30%</span>'
        + '<span class="open">시가 ' + won(referenceOpen) + '</span>'
        + '<span class="lower">하한가 ' + won(lowerLimit) + '</span>'
        + '<span class="upper">상한가 ' + won(upperLimit) + '</span>'
        + '</div>';
    }
    function rowHasPrice(row, price) {
      return price != null && isFinite(Number(price)) && Number(price) >= row.low && Number(price) <= row.high;
    }
    var myRow = hasMyAverage ? rows.findIndex(function (row) { return rowHasPrice(row, myAverage); }) : -1;
    function rangeText(row) {
      if (isUs) return won(row.low) + '~' + won(row.high);
      if (Math.round(row.low) === Math.round(row.high)) return won(row.low);
      return Math.round(row.low).toLocaleString('ko-KR') + '~' + Math.round(row.high).toLocaleString('ko-KR');
    }

    function sideVolumeText(volume) {
      return volume > 0 ? compactChartVolume(volume) + '주' : '확인된 거래 없음';
    }

    function rowSide(row) {
      var price = Number(currentPrice);
      if (!isFinite(price)) return 'current';
      if (Number(row.low) > price) return 'above';
      if (Number(row.high) < price) return 'below';
      return 'current';
    }

    var seenSides = {};
    var rowHtml = rows.slice().reverse().map(function (row, reverseIndex) {
      var originalIndex = rows.length - 1 - reverseIndex;
      var side = rowSide(row);
      var isCurrent = row.isCurrent || rowHasPrice(row, currentPrice);
      var isAverage = rowHasPrice(row, avgPrice);
      var isPoc = originalIndex === pocRow;
      var isMine = originalIndex === myRow;
      var width = row.volume > 0 && maxVolume > 0 ? Math.max(0.8, Math.round(widthVolume(row) / maxVolume * 1000) / 10) : 0;
      var rowShare = totalVolume > 0 ? row.volume / totalVolume * 100 : 0;
      var rowStrength = maxVolume > 0 ? widthVolume(row) / maxVolume * 100 : 0;
      var rowTitle = row.volume > 0
        ? rangeText(row) + (isUs ? '' : '원') + ' · 추정 거래량 ' + compactChartVolume(row.volume) + '주 · 전체의 ' + rowShare.toFixed(1) + '% · 최대 구간 대비 ' + Math.round(rowStrength) + '%'
        : rangeText(row) + (isUs ? '' : '원') + ' · 확인된 거래 없음';
      var classes = 'ff-apt-simple-row side-' + side + (row.synthetic ? ' is-empty' : '') + (isCurrent ? ' is-current' : '') + (isAverage ? ' is-average' : '') + (isPoc ? ' is-poc' : '') + (isMine ? ' is-mine' : '');
      var markers = (isMine ? '<span class="mine">내 평단</span>' : '') + (isCurrent ? '<span class="current">현재</span>' : '')
        + (isAverage ? '<span class="average">평균</span>' : '')
        + (isPoc ? '<span class="poc">최대</span>' : '');
      var sideHeading = '';
      if (!seenSides[side]) {
        seenSides[side] = true;
        if (side === 'above') {
          sideHeading = '<div class="ff-apt-simple-side-heading above"><strong>현재가 위 · 저항 후보</strong><span>확인된 거래량 ' + sideVolumeText(orderBook.aboveVolume) + '</span></div>';
        } else if (side === 'below') {
          sideHeading = '<div class="ff-apt-simple-side-heading below"><strong>현재가 아래 · 지지 후보</strong><span>확인된 거래량 ' + sideVolumeText(orderBook.belowVolume) + '</span></div>';
        } else {
          sideHeading = '<div class="ff-apt-simple-side-heading current"><strong>현재가 기준</strong><span>' + won(currentPrice) + '</span></div>';
        }
      }
      return sideHeading + '<div class="' + classes + '" title="' + escapeAttr(rowTitle) + '">'
        + '<span class="ff-apt-simple-price">' + rangeText(row) + '</span>'
        + '<span class="ff-apt-simple-track"><i style="width:' + width + '%"></i></span>'
        + '<span class="ff-apt-simple-volume">' + (row.volume > 0 ? compactChartVolume(row.volume) + '주 · ' + rowShare.toFixed(1) + '%' : '거래 없음') + '</span>'
        + '<span class="ff-apt-simple-markers">' + markers + '</span>'
        + '</div>';
    }).join('');

    var relation = '매물대 안에서 공방';
    var relationTone = 'neutral';
    var relationNote = '현재가가 거래가 가장 많이 쌓인 구간 안에 있어 지지·저항을 확인하는 구간입니다.';
    var pocLow = pocBin ? Number(pocBin.low) : null;
    var pocHigh = pocBin ? Number(pocBin.high) : null;
    var abovePoc = currentPrice != null && isFinite(Number(currentPrice)) && pocHigh != null && Number(currentPrice) > pocHigh;
    var belowPoc = currentPrice != null && isFinite(Number(currentPrice)) && pocLow != null && Number(currentPrice) < pocLow;
    if (abovePoc && profile.trendUp) {
      relation = '▲ 매물대 돌파 중';
      relationTone = 'up';
      relationNote = '현재가가 최대 매물대 상단을 넘었고 최근 종가도 올라 돌파 흐름으로 표시합니다.';
    } else if (abovePoc && !profile.trendUp) {
      relation = '▼ 돌파 후 밀림';
      relationTone = 'down';
      relationNote = '현재가는 매물대 위지만 최근 종가 방향이 내려 돌파 후 힘이 약해지는 흐름입니다.';
    } else if (belowPoc && !profile.trendUp) {
      relation = '▼ 매물대에 밀리는 중';
      relationTone = 'down';
      relationNote = '현재가가 최대 매물대 하단에 있고 최근 종가도 내려 저항에 밀리는 흐름으로 표시합니다.';
    } else if (belowPoc && profile.trendUp) {
      relation = '▲ 매물대 회복 시도';
      relationTone = 'up';
      relationNote = '현재가는 매물대 아래지만 최근 종가 방향이 올라 회복을 시도하는 흐름입니다.';
    }

    var myChange = hasMyAverage && isFinite(Number(currentPrice)) && Number(currentPrice) > 0
      ? (Number(currentPrice) / myAverage - 1) * 100 : null;
    var myChangeText = myChange == null ? '현재가 비교 대기' : '현재가가 평단보다 ' + (myChange > 0 ? '+' : '') + myChange.toFixed(1) + '%';
    var myChangeTone = myChange > 0 ? 'up' : myChange < 0 ? 'down' : 'flat';
    var myPosition = hasMyAverage && myRow < 0
      ? '<div class="ff-apt-personal-position">내 평단 ' + won(myAverage) + '은 표시된 가격대보다 ' + (myAverage > rows[rows.length - 1].high ? '위' : '아래') + '에 있습니다.</div>'
      : '';
    return '<div class="ff-apt-simple-summary' + (showHolding ? ' has-personal' : '') + '">'
      + '<div class="ff-apt-current-summary"><span>현재가</span><strong data-apt-simple-current>' + won(currentPrice) + '</strong></div>'
      + (showHolding ? '<div class="ff-apt-personal-summary"><span>내 평단</span><strong>' + (hasMyAverage ? won(myAverage) : '입력 필요') + '</strong><small class="' + myChangeTone + '">' + (hasMyAverage ? myChangeText : '위 보유정보에 평단 입력') + '</small></div>' : '')
      + '<div class="ff-apt-poc-summary"><span>최대 매물대</span><strong>' + (pocBin ? rangeText(pocBin) + (isUs ? '' : '원') : '-') + '</strong></div>'
      + '<div class="ff-apt-market-summary"><span>시장 평균단가</span><strong>' + won(displayAvg) + '</strong></div>'
      + '</div>'
      + '<div class="ff-apt-chart-wrap ff-apt-simple" role="img" aria-label="가격대별 거래량 매물대 막대 차트">'
      + '<div class="ff-apt-simple-head"><div><strong>가격대별 거래량</strong><span>한 칸은 한 가격 구간 · 숫자는 추정 거래량과 전체 대비 비중 · 가장 긴 막대가 최대 구간</span></div><div class="ff-apt-simple-head-right"><b class="ff-apt-simple-signal ' + relationTone + '">' + relation + '</b><em>' + periodLabel + '</em></div></div>'
      + limitHtml
      + myPosition
      + '<div class="ff-apt-split"><div class="ff-apt-simple-chart">' + rowHtml + '</div>'
      + '<aside class="ff-apt-mini" aria-label="미니 매물대"><div class="ff-apt-mini-title">전체 매물대</div><div class="ff-apt-mini-open" data-ff-mini-zoom role="button" tabindex="0" aria-haspopup="dialog" aria-label="전체 매물대 크게 보기" title="누르면 크게 봅니다">' + buildMiniProfileSvg_(profile, currentPrice, avgPrice) + '</div>'
      + '<div class="ff-apt-mini-note">최근 거래량을 100명으로 바꾼 추정 · 빙산이 넓을수록 거래가 많음 · 잠수부 1명 ≈ 5명</div></aside></div>'
      + '<div class="ff-apt-simple-legend"><span class="current">현재가</span>' + (showHolding ? '<span class="mine">내 평단</span>' : '') + '<span class="average">시장 평균</span><span class="poc">최대 매물대</span></div>'
      + '</div>'
      + '<div class="ff-apt-simple-note" role="note">' + relationNote + ' 위·아래 수치는 호가창 대기 물량이 아닌 해당 기간의 과거 체결 거래량입니다. 단독 매매 신호가 아닌 참고 지표입니다.</div>';
  }

  // ---- 매물대 분석(2026-10-19): 가격대별 비중·현재가 기준 지지/저항 후보·얇은 구간·20/60/120거래일 비교 ----
  // 계산은 js/volume-profile-analysis.js(차트검색과 공통), 이 파일은 일봉을 구간으로 만들고 화면에 그린다.
  // 기간 버튼은 서버 호출 없이 이미 받은 일봉(최대 500거래일)으로 다시 계산한다.
  var VP_PERIODS = [20, 60, 120];
  var vpRegistry = {};
  var vpAnalysisPromise = null;

  function ensureVpAnalysis() {
    if (global.NineVolumeProfile) return Promise.resolve(global.NineVolumeProfile);
    if (vpAnalysisPromise) return vpAnalysisPromise;
    vpAnalysisPromise = new Promise(function (resolve, reject) {
      var existing = document.querySelector('script[data-nine-vp-analysis]');
      var tag = existing || document.createElement('script');
      tag.addEventListener('load', function () { resolve(global.NineVolumeProfile); });
      tag.addEventListener('error', function () { vpAnalysisPromise = null; reject(new Error('매물대 분석 모듈 로드 실패')); });
      if (!existing) {
        tag.src = VP_ANALYSIS_URL;
        tag.async = true;
        tag.setAttribute('data-nine-vp-analysis', '1');
        document.head.appendChild(tag);
      }
    });
    return vpAnalysisPromise;
  }

  function vpPrice(value, isUs) {
    if (value == null || !isFinite(Number(value))) return '-';
    return isUs ? '$' + Number(value).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
      : Math.round(Number(value)).toLocaleString('ko-KR') + '원';
  }

  function vpEntry(id, daily, price, holding, code, openPrice) {
    var prev = vpRegistry[id];
    var same = prev && prev.code === code;
    vpRegistry[id] = {
      id: id, daily: daily, price: price, holding: holding, code: code, openPrice: openPrice,
      lookback: same ? prev.lookback : APT_LOOKBACK_DAYS,
      binIndex: same ? prev.binIndex : APT_BIN_DEFAULT_INDEX,
      onRender: same ? prev.onRender : null
    };
    return vpRegistry[id];
  }

  function vpAnalysisHtml(entry, estimate) {
    var VP = global.NineVolumeProfile;
    if (!VP) { ensureVpAnalysis().then(vpRefreshAll, function () {}); return ''; }
    var isUs = /^US:/i.test(String(entry.code || ''));
    var opts = { format: function (v) { return vpPrice(v, isUs); } };
    var closes = normalizeDailyForVolumeProfile(entry.daily).map(function (row) { return row.close; });
    var price = Number(entry.price);
    var main = VP.analyze(estimate.profile.bins, price, closes, opts);
    if (!main) return '';
    var fmt = opts.format;
    function vol(v) { return compactChartVolume(v) + '주'; }

    // The official support/resistance candidates require strong price-volume
    // concentration. If none qualifies, show a *reference bin* from the
    // underlying distribution rather than a fabricated "confirmed" level.
    // Restrict nearby reference candidates to the stated 5% proximity window.
    function nearbyReference(side) {
      var candidates = main.bins.filter(function (b) {
        return b.density > 0 && (side === 'above' ? b.low > price : b.high < price);
      }).map(function (b) {
        var diff = side === 'above' ? b.low - price : price - b.high;
        return { bin: b, diff: diff, pct: price > 0 ? diff / price * 100 : Infinity };
      }).filter(function (c) { return c.pct <= main.settings.nearPct; });
      candidates.sort(function (a, b) {
        return b.bin.density - a.bin.density || a.diff - b.diff;
      });
      return candidates[0] || null;
    }

    function card(cls, title, zone, gapInfo, sign) {
      if (!zone) {
        var reference = nearbyReference(sign === '+' ? 'above' : 'below');
        return '<div class="ff-vp-an-card ' + cls + ' is-empty"><span>' + title + '</span>'
          + (reference
            ? '<strong>' + fmt(reference.bin.low) + '~' + fmt(reference.bin.high) + '</strong>'
              + '<small>참고 매물대 · 현재가에서 ' + reference.pct.toFixed(1) + '% ' + (sign === '+' ? '위' : '아래') + '</small>'
              + '<small>독립된 지지·저항 후보 아님 · 참고 가격대</small>'
            : '<strong>조건 충족 후보 없음</strong><small>현재가 ' + main.settings.nearPct + '% 이내에 참고할 가격대도 없습니다</small>')
          + '</div>';
      }
      var distance = gapInfo ? sign + gapInfo.pct.toFixed(1) + '% (' + fmt(gapInfo.diff) + ' ' + (sign === '+' ? '위' : '아래') + ')' : '현재가가 구간 안';
      return '<div class="ff-vp-an-card ' + cls + '"><span>' + title + '</span><strong>' + fmt(zone.low) + '~' + fmt(zone.high) + '</strong>'
        + '<small>현재가 대비 ' + distance + '</small><small>추정 ' + vol(zone.volume) + ' · 전체의 ' + zone.share.toFixed(1) + '%</small></div>';
    }
    var poc = main.poc;
    var pocGap = main.pocGap && main.pocGap.where !== 'inside' ? main.pocGap : null;
    var pocCard = '<div class="ff-vp-an-card poc"><span>최대 매물대(POC)</span><strong>' + fmt(poc.low) + '~' + fmt(poc.high) + '</strong>'
      + '<small>현재가 대비 ' + (pocGap ? (pocGap.where === 'above' ? '+' : '-') + pocGap.pct.toFixed(1) + '% (' + fmt(pocGap.diff) + ' ' + (pocGap.where === 'above' ? '위' : '아래') + ')' : '현재가가 구간 안') + '</small>'
      + '<small>추정 ' + vol(poc.volume) + ' · 전체의 ' + poc.share.toFixed(1) + '%</small></div>';
    var current = '<div class="ff-vp-an-card current"><span>현재가</span><strong>' + fmt(price) + '</strong>'
      + '<small>위 ' + main.aboveShare.toFixed(1) + '% · 아래 ' + main.belowShare.toFixed(1) + '%</small><small>' + (main.inZone ? '주요 집중 구간 안' : '주요 집중 구간 밖') + '</small></div>';

    var periodButtons = VP_PERIODS.map(function (days) {
      return '<button type="button" class="ui-btn ui-btn-tab ff-vp-period' + (days === entry.lookback ? ' on' : '') + '" data-vp-period="' + days + '" aria-pressed="' + (days === entry.lookback ? 'true' : 'false') + '">' + days + '거래일</button>';
    }).join('');
    var included = estimate.daysIncluded;
    var shortNote = included < entry.lookback ? ' 요청 ' + entry.lookback + '거래일 중 자료가 있는 <b>' + included + '거래일</b>만 포함했습니다.' : '';

    // Provide an explicitly labelled relative-low-volume reference if the
    // strict thin-zone rule (35% of mean plus near a major zone) finds none.
    // This is not a breakout signal, and no extra bin enters the analysis.
    var meanDensity = main.bins.length ? main.bins.reduce(function (sum, b) { return sum + b.density; }, 0) / main.bins.length : 0;
    var thinRef = !main.thin.length && meanDensity > 0 ? main.bins.map(function (b) {
      var diff = price < b.low ? b.low - price : price > b.high ? price - b.high : 0;
      return { bin: b, pct: price > 0 ? diff / price * 100 : Infinity };
    }).filter(function (entry) {
      return entry.bin.density > 0 && entry.bin.density < meanDensity && entry.pct <= main.settings.nearPct;
    }).sort(function (a, b) {
      return a.bin.density - b.bin.density || a.pct - b.pct;
    })[0] : null;
    var thinHtml = main.thin.length
      ? '<ul class="ff-vp-an-thin">' + main.thin.map(function (t) {
        return '<li>' + escapeHtml(VP.thinText(t, opts)) + ' 현재가에서 ' + (t.contains ? '구간 안' : t.distancePct.toFixed(1) + '% ' + (t.where === 'above' ? '위' : '아래')) + '입니다.</li>';
      }).join('') + '</ul><p class="ff-vp-an-caution">거래량이 적다는 것은 그 가격대에서 거래가 적었다는 뜻일 뿐, 빠른 상승이나 하락을 뜻하지 않습니다.</p>'
      : thinRef
        ? '<p class="ff-vp-an-empty"><b>참고 가격대 ' + fmt(thinRef.bin.low) + '~' + fmt(thinRef.bin.high) + '</b> · 평균 밀도 대비 ' + (thinRef.bin.density / meanDensity * 100).toFixed(0) + '% · 현재가에서 ' + thinRef.pct.toFixed(1) + '% 떨어진 구간. <b>엄격한 얇은 구간 기준은 미충족</b>이며 주가 방향 신호가 아닙니다.</p>'
        : '<p class="ff-vp-an-empty">엄격한 얇은 구간 기준에 맞는 가격대가 없습니다. 현재가 ' + main.settings.nearPct + '% 안에서 평균보다 거래량 밀도가 낮은 참고 가격대도 확인되지 않았습니다.</p>';

    // 기간 비교(20/60/120): 같은 구간 수로 각각 다시 계산한다.
    var cmp = VP_PERIODS.map(function (days) {
      var est = buildApproxVolumeProfile(entry.daily, APT_BIN_STEPS[entry.binIndex], days);
      var an = est && VP.analyze(est.profile.bins, price, closes, opts);
      return { days: days, included: est ? est.daysIncluded : 0, an: an };
    });
    function zoneCell(z) { return z ? fmt(z.low) + '~' + fmt(z.high) : '-'; }
    var cmpRows = cmp.map(function (row) {
      var an = row.an;
      return '<tr' + (row.days === entry.lookback ? ' class="on"' : '') + '><th scope="row">' + row.days + '거래일' + (row.included < row.days ? '<small>(' + row.included + '일)</small>' : '') + '</th>'
        + (an ? '<td data-label="최대 매물대">' + zoneCell(an.poc) + '<small>' + an.poc.share.toFixed(1) + '%</small></td>'
          + '<td data-label="위·아래 비중">' + an.aboveShare.toFixed(0) + '% / ' + an.belowShare.toFixed(0) + '%</td>'
          + '<td data-label="가까운 저항">' + zoneCell(an.resistance) + '</td><td data-label="가까운 지지">' + zoneCell(an.support) + '</td>'
          : '<td colspan="4">자료 부족</td>') + '</tr>';
    }).join('');
    var pocs = cmp.filter(function (row) { return row.an; }).map(function (row) { return row.days + '일 ' + fmt((row.an.poc.low + row.an.poc.high) / 2); });
    var shiftText = pocs.length > 1 ? '최대 매물대 중심: ' + pocs.join(' → ') : '';

    var personal = '';
    var hold = Number(entry.holding);
    if (entry.holding !== undefined && isFinite(hold) && hold > 0) {
      var mine = VP.analyze(estimate.profile.bins, hold, closes, opts);
      if (mine) {
        var parts = [];
        if (mine.pocGap.where === 'inside') parts.push('평단은 최대 매물대 안에 있습니다');
        else parts.push('평단은 최대 매물대 ' + (mine.pocGap.where === 'above' ? '하단보다 ' + mine.pocGap.pct.toFixed(1) + '% 아래' : '상단보다 ' + mine.pocGap.pct.toFixed(1) + '% 위') + '입니다');
        if (mine.resistance) parts.push('평단 위 가까운 집중 구간은 ' + zoneCell(mine.resistance) + '(평단에서 ' + mine.resistanceGap.pct.toFixed(1) + '% 위)');
        if (mine.support) parts.push('아래는 ' + zoneCell(mine.support) + '(' + mine.supportGap.pct.toFixed(1) + '% 아래)');
        personal = '<p class="ff-vp-an-personal">내 평단 ' + fmt(hold) + ': ' + parts.join(', ') + '.</p>';
      }
    }

    var tone = { 'breakout-held': 'up', 'breakout-try': 'up', 'support-near': 'neutral', 'inside': 'neutral', 'below-resistance': 'neutral', 'reenter': 'down', 'support-lost': 'down' }[main.state.key] || 'flat';
    return '<section class="ff-vp-an" aria-label="매물대 분석">'
      + '<div class="ff-vp-an-head"><strong>매물대 분석</strong><div class="ff-vp-periods" role="group" aria-label="분석 기간">' + periodButtons + '</div></div>'
      + '<p class="ff-vp-an-basis">일봉 고가·저가·거래량을 가격 구간에 비례 배분한 <b>추정치</b>이며 실제 체결가별 거래량이 아닙니다. 최근 <b>' + included + '거래일</b> 기준.' + shortNote + '</p>'
      + '<div class="ff-vp-an-cards">' + current
      + card('resist', '가까운 저항 후보', main.resistance, main.resistanceGap, '+')
      + card('support', '가까운 지지 후보', main.support, main.supportGap, '-')
      + pocCard + '</div>'
      + '<p class="ff-vp-an-state ' + tone + '"><b>' + escapeHtml(main.state.label) + '</b> ' + escapeHtml(main.state.text) + '</p>'
      + personal
      + '<div class="ff-vp-an-sub"><strong>거래량이 적은 가격대</strong>' + thinHtml + '</div>'
      + '<div class="ff-vp-an-sub"><strong>기간별 비교</strong><table class="ff-vp-an-table"><thead><tr><th scope="col">기간</th><th scope="col">최대 매물대·비중</th><th scope="col">현재가 위/아래</th><th scope="col">가까운 저항</th><th scope="col">가까운 지지</th></tr></thead><tbody>' + cmpRows + '</tbody></table>'
      + (shiftText ? '<p class="ff-vp-an-shift">' + escapeHtml(shiftText) + '</p>' : '') + '</div>'
      + '<p class="ff-vp-an-caution">집중 구간은 지난 거래의 추정치이며 현재 매도·매수 대기 물량이 아닙니다. 주요 구간 기준: 최대 밀도의 ' + Math.round(main.settings.significantRatio * 100) + '% 이상, 가까움: ' + main.settings.nearPct + '% 이내.</p>'
      + '</section>';
  }

  function vpRender(entry) {
    var estimate = buildApproxVolumeProfile(entry.daily, APT_BIN_STEPS[entry.binIndex], entry.lookback);
    if (!estimate) return null;
    var profile = attachAptPriceLimits(estimate.profile, entry.openPrice);
    profile.source = estimate.source;
    var analysis = vpAnalysisHtml(entry, estimate);
    var html = buildAptDynamicHtml(profile, entry.price, entry.binIndex, estimate.daysIncluded, estimate.avgPrice, entry.holding, entry.code, analysis)
      .replace('class="ff-apt-chart-wrap ff-apt-simple"', 'class="ff-apt-chart-wrap ff-apt-simple ff-apt-in"');
    if (entry.onRender) entry.onRender(profile);
    return { html: html, profile: profile };
  }

  function vpRefreshAll() {
    Array.prototype.forEach.call(document.querySelectorAll('.ff-vp-root[data-vp-id]'), function (root) {
      var entry = vpRegistry[root.getAttribute('data-vp-id')];
      var out = entry && vpRender(entry);
      if (out) root.innerHTML = out.html;
    });
  }

  if (typeof document !== 'undefined' && document.addEventListener) {
    document.addEventListener('click', function (event) {
      var button = event.target && event.target.closest ? event.target.closest('[data-vp-period]') : null;
      var root = button && button.closest('.ff-vp-root[data-vp-id]');
      var entry = root && vpRegistry[root.getAttribute('data-vp-id')];
      if (!entry) return;
      var days = Number(button.getAttribute('data-vp-period'));
      if (VP_PERIODS.indexOf(days) < 0 || days === entry.lookback) return;
      entry.lookback = days;
      var out = vpRender(entry);
      if (out) root.innerHTML = out.html;
    });
  }

  // 2026-09-15 사용자 결정: MY 매물대와 같은 일봉 추정치 하나로 통일했다(기본 최근 120거래일, 2026-10-19부터 20/60/120 선택).
  // 2026-08-05에 실제 체결가(/pbar-tratio) 뷰로 바꿨었지만 조회된 날만 누적돼 종목마다 기간이 달랐고 MY 매물대와 값이 어긋났다.
  function buildAptDynamicHtml(profile, currentPrice, stepIndex, daysIncluded, avgPrice, holdingAveragePrice, code, analysisHtml) {
    var days = daysIncluded || 1;
    var footnote = '<div class="ff-footnote ff-apt-simple-source">일봉 고가·저가·거래량을 가격 구간에 비례 배분한 추정치 · 최근 <b>'
      + days + '거래일</b> 반영</div>';
    return (analysisHtml || '')
      + buildSimpleVolumeProfileHtml(profile, currentPrice, avgPrice, '최근 ' + days + '거래일 일봉', holdingAveragePrice, code)
      + footnote;
  }

  function buildAptCard() {
    return '<div class="ff-extra-card ff-apt-card" id="ffAptCard">'
      + '<div class="ff-extra-card-title">매물대</div>'
      + '<div id="ffAptDynamic"><div class="ff-apt-empty"><svg class="ff-spinner" viewBox="0 0 120 40" xmlns="http://www.w3.org/2000/svg" aria-hidden="true"><polyline pathLength="100" points="0,20 24,20 30,6 36,34 42,20 50,20 55,2 60,38 65,20 120,20"/></svg>매물대를 불러오는 중...</div></div>'
      + '</div>';
  }

  // 탭을 바꿀 때마다 막대를 처음부터 다시 자라나게 해서(더블 rAF로 0폭 상태를 한 프레임
  // 확실히 그린 뒤 목표폭으로 전환) 데이터가 바뀌었다는 걸 시각적으로도 알려준다.
  function playAptEntrance(card) {
    var wrap = card.querySelector('.ff-apt-chart-wrap');
    if (!wrap) return;
    wrap.classList.remove('ff-apt-in');
    requestAnimationFrame(function () {
      requestAnimationFrame(function () { wrap.classList.add('ff-apt-in'); });
    });
  }

  // MY(js/my-dashboard.js buildDailyVolumeProfile)와 같은 규칙으로 값을 읽는다 - number()와 동일.
  function volumeProfileNumber(value, fallback) {
    if (value == null || value === '') return fallback == null ? null : fallback;
    var normalized = typeof value === 'string'
      ? value.replace(/,/g, '').replace(/%/g, '').replace(/[−–—]/g, '-').trim()
      : value;
    var n = Number(normalized);
    return isFinite(n) ? n : (fallback == null ? 0 : fallback);
  }

  // MY와 같은 일봉 정리: 저가·고가·종가가 비었거나 고가<저가·종가<=0인 날은 빼고,
  // 거래량이 비면 0, 날짜 오름차순. 이렇게 정리한 일봉을 computeVolumeProfile에 넘기면
  // MY와 구간 경계·거래량·최대 매물대가 똑같이 나온다(test/test_volume_profile_parity.py).
  function normalizeDailyForVolumeProfile(daily) {
    if (!Array.isArray(daily)) return [];
    return daily.map(function (row) {
      var low = volumeProfileNumber(row.low, null), high = volumeProfileNumber(row.high, null);
      var close = volumeProfileNumber(row.close, null), volume = Math.max(0, volumeProfileNumber(row.volume, 0));
      if (low == null || high == null || close == null || high < low || close <= 0) return null;
      return { date: String(row.date || ''), low: low, high: high, close: close, volume: volume };
    }).filter(Boolean).sort(function (a, b) { return a.date.localeCompare(b.date); });
  }

  // 2026-09-15 사용자 결정("120거래일 일봉"): 종목분석 매물대를 MY와 같은 기준으로 통일했다 -
  // 최근 120거래일 일봉의 고가~저가 구간에 거래량을 비례 배분한 동일 가격폭 구간(기본 24개,
  // 화면 12행). 예전엔 조회된 날만 누적되는 실제 체결가(/pbar-tratio)라 종목마다 기간이
  // 7~17거래일처럼 들쭉날쭉해 MY 매물대와 값이 달랐다.
  function buildApproxVolumeProfile(daily, binCount, lookbackDays) {
    var profile = computeVolumeProfile(normalizeDailyForVolumeProfile(daily), lookbackDays || APT_LOOKBACK_DAYS, binCount);
    if (!profile) return null;
    var total = profile.bins.reduce(function (sum, bin) { return sum + Math.max(0, Number(bin.volume) || 0); }, 0);
    var avg = total > 0 ? profile.bins.reduce(function (sum, bin) {
      return sum + ((Number(bin.low) + Number(bin.high)) / 2) * (Math.max(0, Number(bin.volume) || 0));
    }, 0) / total : null;
    return {
      profile: profile,
      daysIncluded: profile.days,
      avgPrice: avg,
      source: 'ohlc-estimate'
    };
  }

  function floorToKrxTick(value) {
    var tick = krxTickSize(value);
    return Math.floor(value / tick) * tick;
  }

  function ceilToKrxTick(value) {
    var tick = krxTickSize(value);
    return Math.ceil(value / tick) * tick;
  }

  // 2026-09-15 사용자 결정("그래프 모양 등 다 통일해 종목분석 쪽으로 맞춰"): MY(js/my-dashboard.js)가
  // 종목분석과 같은 매물대 계산·같은 그래프를 쓰도록 공개한다(기본 24구간 = 종목분석 기본 줌).
  function buildVolumeProfileSummary(daily) {
    var estimate = buildApproxVolumeProfile(daily, APT_BIN_STEPS[APT_BIN_DEFAULT_INDEX]);
    if (!estimate) return null;
    var profile = estimate.profile;
    var poc = profile.bins[profile.pocIndex];
    return {
      daysIncluded: estimate.daysIncluded,
      avgPrice: estimate.avgPrice,
      approximate: true,
      source: 'daily-ohlcv',
      poc: (poc.low + poc.high) / 2,
      pocLow: poc.low,
      pocHigh: poc.high,
      bins: profile.bins.map(function (bin) {
        return { price: (bin.low + bin.high) / 2, low: bin.low, high: bin.high, volume: bin.volume };
      })
    };
  }

  function renderVolumeProfileHtml(daily, currentPrice, holdingAveragePrice, code) {
    var last = Array.isArray(daily) && daily.length ? daily[daily.length - 1] : null;
    // 종목분석은 탭을 열 때 playAptEntrance로 ff-apt-in을 붙이지만 MY는 바로 보여야 해서 vpRender가 처음부터 붙인다.
    var entry = vpEntry('my:' + (code || ''), daily, currentPrice, holdingAveragePrice, code, last && Number(last.open));
    var out = vpRender(entry);
    return out ? '<div class="ff-vp-root" data-vp-id="' + escapeAttr(entry.id) + '">' + out.html + '</div>' : '';
  }

  // 체결 데이터가 없는 가격대를 profile 원자료에 임의로 덧붙이면 실제 매물대처럼
  // 보이는 문제가 생긴다. 실제 profile은 그대로 두고, 화면 표시 단계에서만 현재가
  // 위·아래 방향을 읽기 위한 빈 구간을 synthetic으로 추가한다(매물대 계산에는 불포함).
  // 시가 기준 참고 상·하한도 profile과 분리된 메타데이터로 붙인다.
  function attachAptPriceLimits(profile, openPrice) {
    if (!profile || !profile.bins || !profile.bins.length) return profile;
    var base = Number(openPrice);
    if (!(base > 0) || !isFinite(base)) return profile;
    // 2026-09-15: KRX처럼 상한가는 호가단위 미만을 버리고 하한가는 올려 실제 호가로 보인다(원화만).
    var krw = profile.integerPrices !== false;
    return {
      bins: profile.bins,
      maxVolume: profile.maxVolume,
      pocIndex: profile.pocIndex,
      minLow: profile.minLow,
      maxHigh: profile.maxHigh,
      binSize: profile.binSize,
      integerPrices: profile.integerPrices,
      days: profile.days,
      trendUp: profile.trendUp,
      openPrice: base,
      lowerLimit: krw ? ceilToKrxTick(base * 0.7) : Math.round(base * 0.7),
      upperLimit: krw ? floorToKrxTick(base * 1.3) : Math.round(base * 1.3)
    };
  }

  // 확대(+)/축소(-) 버튼: 이미 받은 일봉으로 구간 수(bin count)만 바꿔 즉시 재계산한다
  // (서버 재조회 없음) - 토스 차트에서 확대/축소하면 매물대가 다시 그려지는 것과 같은 반응성.
  // 기본 24구간은 MY 매물대와 같다.
  function wireAptTabs(box, chartDaily, currentPrice, code, openPrice) {
    var card = box.querySelector('#ffAptCard');
    if (!card) return;
    var stepIndex = APT_BIN_DEFAULT_INDEX;
    var activeProfile = null;
    var entry = vpEntry('card', chartDaily, currentPrice, undefined, code, openPrice);
    entry.onRender = function (profile) { activeProfile = profile; };   // 기간 버튼으로 다시 그려도 현재가 표시가 같은 프로필을 본다

    function markerY(map, price) {
      var low = Number(map.getAttribute('data-apt-price-low'));
      var high = Number(map.getAttribute('data-apt-price-high'));
      if (!(high > low)) return 382;
      var ratio = Math.max(0, Math.min(1, (high - Number(price)) / (high - low)));
      return 116 + ratio * 266;
    }

    function updateCurrentMarker(map, price) {
      var y = markerY(map, price);
      var line = map.querySelector('line[data-apt-marker="current"]');
      var dot = map.querySelector('circle[data-apt-marker="current"]');
      var label = map.querySelector('text[data-apt-marker="current"]');
      if (line) { line.setAttribute('y1', y); line.setAttribute('y2', y); }
      if (dot) dot.setAttribute('cy', y);
      if (label) { label.setAttribute('y', y + 20); label.textContent = '현재가 ' + global.NineUI.number(price, {round:true}) + '원'; }
      var summary = card.querySelector('.ff-apt-summary-current b');
      if (summary) summary.textContent = global.NineUI.number(price, {round:true}) + '원';
    }

    function bandIndexForPrice(profile, price, bandCount) {
      var index = aptBinIndex(profile, price);
      if (index < 0) return -1;
      return Math.max(0, Math.min(bandCount - 1, Math.floor(index * bandCount / profile.bins.length)));
    }

    function animateRoofTraveler(map, nextBand, price) {
      var traveler = map.querySelector('[data-apt-roof-traveler]');
      if (!traveler) return;
      var bandCount = Number(map.getAttribute('data-apt-band-count')) || 1;
      var heights = String(map.getAttribute('data-apt-band-heights') || '').split(',').map(Number);
      var startX = Number(map.getAttribute('data-apt-current-x')) || 0;
      var startY = Number(map.getAttribute('data-apt-current-y')) || 0;
      var targetX = 38 + nextBand * 96 + 44;
      var targetY = 379 - (heights[nextBand] || 158) - 18;
      if (traveler.__raf) cancelAnimationFrame(traveler.__raf);
      var started = performance.now();
      var duration = Math.min(1400, Math.max(560, 520 + Math.abs(targetX - startX) * 1.2));
      traveler.classList.add('is-jumping');

      function frame(now) {
        var progress = Math.max(0, Math.min(1, (now - started) / duration));
        var eased = progress < .5 ? 2 * progress * progress : 1 - Math.pow(-2 * progress + 2, 2) / 2;
        var arc = Math.sin(Math.PI * progress) * Math.min(42, 18 + Math.abs(targetX - startX) * .14);
        var x = startX + (targetX - startX) * eased;
        var y = startY + (targetY - startY) * eased - arc;
        traveler.setAttribute('transform', 'translate(' + x.toFixed(2) + ' ' + y.toFixed(2) + ')');
        traveler.__currentX = x;
        traveler.__currentY = y;
        if (progress < 1) {
          traveler.__raf = requestAnimationFrame(frame);
          return;
        }
        traveler.__raf = null;
        map.setAttribute('data-apt-current-x', targetX);
        map.setAttribute('data-apt-current-y', targetY);
        traveler.classList.remove('is-jumping');
      }
      traveler.__currentX = startX;
      traveler.__currentY = startY;
      traveler.__raf = requestAnimationFrame(frame);
      map.setAttribute('data-apt-current-band', nextBand);
      map.querySelectorAll('.ff-apt-illustration-building').forEach(function (building, index) {
        building.classList.toggle('current-band', index === nextBand);
      });
      updateCurrentMarker(map, price);
    }

    function updateCurrentPrice(nextPrice) {
      var parsed = Number(nextPrice);
      if (!isFinite(parsed) || !activeProfile) return;
      currentPrice = parsed;
      entry.price = parsed;
      var simpleCurrent = card.querySelector('[data-apt-simple-current]');
      if (simpleCurrent) simpleCurrent.textContent = global.NineUI.number(parsed, {round:true}) + '원';
      var mini = card.querySelector('.ff-apt-mini-svg');
      if (mini) {
        var avgAttr = mini.getAttribute('data-avg');
        var next = buildMiniProfileSvg_(activeProfile, parsed, avgAttr ? Number(avgAttr) : null);
        if (next) mini.outerHTML = next;   // 시세가 바뀌면 배와 수면이 함께 움직인다
      }
      var map = card.querySelector('[data-price-map-surface]');
      if (!map) return;
      updateCurrentMarker(map, parsed);
      var bandCount = Number(map.getAttribute('data-apt-band-count')) || 1;
      var nextBand = bandIndexForPrice(activeProfile, parsed, bandCount);
      var previousBand = Number(map.getAttribute('data-apt-current-band'));
      if (nextBand >= 0 && nextBand !== previousBand) animateRoofTraveler(map, nextBand, parsed);
    }
    card.__updateCurrentPrice = updateCurrentPrice;

    function render() {
      var dynamic = card.querySelector('#ffAptDynamic');
      if (!dynamic) return;
      // 2026-09-15: MY 매물대와 같은 최근 120거래일 일봉 추정치(buildApproxVolumeProfile)만 쓴다.
      entry.binIndex = stepIndex;
      entry.price = currentPrice;
      var out = vpRender(entry);
      if (!out) {
        dynamic.innerHTML = '<div class="ff-apt-empty">매물대를 계산할 거래량 데이터가 없습니다.</div>';
        return;
      }
      dynamic.innerHTML = '<div class="ff-vp-root" data-vp-id="card">' + out.html + '</div>';
      wireZoom();
      wireBinRail();
      playAptEntrance(card);
    }

    function wireZoom() {
      var zoomWrap = card.querySelector('#ffAptZoom');
      if (!zoomWrap) return;
      zoomWrap.querySelectorAll('.ff-apt-zoom-btn').forEach(function (btn) {
        btn.addEventListener('click', function () {
          var dir = btn.getAttribute('data-zoom');
          var nextIndex = stepIndex + (dir === 'in' ? 1 : -1);
          if (nextIndex < 0 || nextIndex >= APT_BIN_STEPS.length) return;
          stepIndex = nextIndex;
          render();
        });
      });
    }

    function wireBinRail() {
      var rail = card.querySelector('[data-price-bin-rail]');
      if (!rail || rail.getAttribute('data-drag-ready') === '1') return;
      rail.setAttribute('data-drag-ready', '1');
      var dragging = false, startX = 0, startScroll = 0;
      rail.addEventListener('pointerdown', function (event) {
        dragging = true;
        startX = event.clientX;
        startScroll = rail.scrollLeft;
        rail.classList.add('is-dragging');
        try { rail.setPointerCapture(event.pointerId); } catch (ignore) {}
      });
      rail.addEventListener('pointermove', function (event) {
        if (!dragging) return;
        rail.scrollLeft = startScroll - (event.clientX - startX);
      });
      function stopDragging() {
        dragging = false;
        rail.classList.remove('is-dragging');
      }
      rail.addEventListener('pointerup', stopDragging);
      rail.addEventListener('pointercancel', stopDragging);
      rail.addEventListener('lostpointercapture', stopDragging);
      rail.addEventListener('wheel', function (event) {
        if (Math.abs(event.deltaY) > Math.abs(event.deltaX)) {
          rail.scrollLeft += event.deltaY;
          event.preventDefault();
        }
      }, { passive: false });

      var map = card.querySelector('[data-price-map-surface]');
      if (map && map.getAttribute('data-drag-ready') !== '1') {
        var buildingTrack = map.querySelector('[data-price-map-buildings]');
        var mapDragging = false, mapStartX = 0, mapStartScroll = 0, mapStartOffset = 0;
        map.setAttribute('data-drag-ready', '1');
        map.addEventListener('pointerdown', function (event) {
          if (event.pointerType === 'mouse' && event.button !== 0) return;
          mapDragging = true;
          mapStartX = event.clientX;
          mapStartScroll = rail.scrollLeft;
          mapStartOffset = buildingTrack ? Number(buildingTrack.getAttribute('data-building-offset')) || 0 : 0;
          map.classList.add('is-dragging');
          try { map.setPointerCapture(event.pointerId); } catch (ignore) {}
          event.preventDefault();
        });
        map.addEventListener('pointermove', function (event) {
          if (!mapDragging) return;
          var deltaX = event.clientX - mapStartX;
          if (buildingTrack) {
            var minOffset = Number(buildingTrack.getAttribute('data-building-min-offset')) || 0;
            var maxOffset = Number(buildingTrack.getAttribute('data-building-max-offset')) || 0;
            var nextOffset = Math.max(minOffset, Math.min(maxOffset, mapStartOffset + deltaX));
            buildingTrack.setAttribute('data-building-offset', nextOffset);
            buildingTrack.setAttribute('transform', 'translate(' + nextOffset + ' 0)');
          }
          rail.scrollLeft = mapStartScroll - deltaX;
          event.preventDefault();
        });
        function stopMapDragging() {
          mapDragging = false;
          map.classList.remove('is-dragging');
        }
        map.addEventListener('pointerup', stopMapDragging);
        map.addEventListener('pointercancel', stopMapDragging);
        map.addEventListener('lostpointercapture', stopMapDragging);
      }
      card.querySelectorAll('[data-bin-scroll]').forEach(function (button) {
        button.addEventListener('click', function () {
          rail.scrollBy({ left: Number(button.getAttribute('data-bin-scroll')) * Math.max(180, rail.clientWidth * 0.72), behavior: 'smooth' });
        });
      });
    }

    render();
  }

  // ---- 매물대(근사) ----
  // 진짜 매물대는 틱/체결가 기준인데 우리는 일봉(고가/저가/거래량)만 갖고 있어서, 하루
  // 거래량을 그날의 고가~저가 구간에 균등 분산시켜 가격대별로 합산하는 근사치다.
  // computeSupportResistance_(gas/ticker-proxy.gs)와 같은 120거래일 창을 써서 지지/저항과
  // 보는 기간을 맞춘다(전체 500일을 다 쓰면 산일전기처럼 급등 전 낮은 가격대까지 섞여
  // 지금 가격대와 무관한 구간이 커짐). 화면엔 근사치라는 걸 범례에 명시한다.
  var VP_LOOKBACK_DAYS = 120;
  var VP_BIN_COUNT = 24;
  // 매물대 막대 최대 폭 = 패널 폭의 16%(오른쪽 끝에 바짝 붙여서 캔들을 덜 가리게, 2026-07-24
  // 사용자 피드백으로 26%->16% 축소 - 막대가 왼쪽으로 너무 많이 뻗어 보인다는 지적)
  var VP_MAX_WIDTH_RATIO = 0.16;
  var vpEnabled = false;
  // 지표 구성을 기억해 다시 열어도 그대로 보이게 한다(2026-11-01). 위에서 선언된 값이 모두 초기화된 뒤에 불러온다.
  if (global.NineUI && global.NineUI.persistPrefs) {
    global.NineUI.persistPrefs('nine.chart.studies.flow.v1', {
      movingAverageShortEnabled: { get: function () { return movingAverageShortEnabled; }, set: function (v) { movingAverageShortEnabled = v; } },
      movingAverageLongEnabled: { get: function () { return movingAverageLongEnabled; }, set: function (v) { movingAverageLongEnabled = v; } },
      ichimokuEnabled: { get: function () { return ichimokuEnabled; }, set: function (v) { ichimokuEnabled = v; } },
      bollingerEnabled: { get: function () { return bollingerEnabled; }, set: function (v) { bollingerEnabled = v; } },
      waveBandEnabled: { get: function () { return waveBandEnabled; }, set: function (v) { waveBandEnabled = v; } },
      accumulationEnabled: { get: function () { return accumulationEnabled; }, set: function (v) { accumulationEnabled = v; } },
      supplyDisplayMode: { get: function () { return supplyDisplayMode; }, set: function (v) { supplyDisplayMode = v; } },
      supportResistanceEnabled: { get: function () { return supportResistanceEnabled; }, set: function (v) { supportResistanceEnabled = v; } },
      volumeMultipleEnabled: { get: function () { return volumeMultipleEnabled; }, set: function (v) { volumeMultipleEnabled = v; } },
      vpEnabled: { get: function () { return vpEnabled; }, set: function (v) { vpEnabled = v; } },
      waveState: { get: function () { return waveState; }, set: function (v) { Object.assign(waveState, v); } },
      flowLineHighlight: { get: function () { return flowLineHighlight; }, set: function (v) { Object.assign(flowLineHighlight, v); } }
    });
  }
  var vpPrimitive = null; // { series, primitive }
  var lwcCandleSeries = null;

  // lookbackDays/binCount 생략 시 차트 탭 오버레이 기본값(VP_LOOKBACK_DAYS/VP_BIN_COUNT)을
  // 쓴다. 매물대 아파트 카드(위 aptBinIndex 등)도 이 함수를 그대로 재사용해 층수(줌)만
  // 다르게 넘긴다 - 계산 로직이 완전히 같아 중복 구현을 피한다.
  // 2026-09-15 사용자 지적("정확하다곤 하는데, 뒷자리가 원단위로 끝나서 신뢰가 좀 이상해"): 구간 경계를
  // (최고가-최저가)/N으로 나누면 262,104원처럼 실제로 체결될 수 없는 가격이 나온다. 구간 폭을 호가단위의
  // 정수배로 올려 잡고 경계를 그 배수에 맞춘다. 원화(가격이 전부 정수)는 KRX 호가단위(2023-01-25
  // 개편, 코스피·코스닥 공통)를 최고가 기준으로 쓰되 ETF(5원 단위)에서도 실제 호가가 되도록 최소 5원,
  // 소수 가격(미국 주식)은 0.01달러 단위. 경계가 최고가 구간의 호가단위 배수라 더 낮은 가격대에서도
  // 항상 유효한 호가다. 구간 수는 요청값 근처(보통 +0~+2)가 된다.
  function krxTickSize(price) {
    if (price < 2000) return 1;
    if (price < 5000) return 5;
    if (price < 20000) return 10;
    if (price < 50000) return 50;
    if (price < 200000) return 100;
    if (price < 500000) return 500;
    return 1000;
  }

  function roundPriceUnit(value) {
    return Math.round(value * 1e6) / 1e6;
  }

  function volumeProfileGrid(minLow, maxHigh, binCount, integerPrices) {
    var unit = integerPrices ? Math.max(5, krxTickSize(maxHigh)) : 0.01;
    var raw = (maxHigh - minLow) / binCount;
    // 호가단위의 정수배 중 요청 폭 이상인 가장 작은 값. 1·2·5배만 쓰면 폭이 최대 2.5배로 뛰어
    // 24구간을 요청해도 15구간까지 줄었다(테스트로 확인) - 정수배면 구간 수가 요청값 근처로 남는다.
    var step = roundPriceUnit(Math.max(1, Math.ceil(raw / unit - 1e-9)) * unit);
    var bottom = roundPriceUnit(Math.floor(minLow / step + 1e-9) * step);
    var top = roundPriceUnit(Math.ceil(maxHigh / step - 1e-9) * step);
    if (!(top > bottom)) top = roundPriceUnit(bottom + step);
    return { step: step, bottom: bottom, count: Math.max(1, Math.round((top - bottom) / step)) };
  }

  function computeVolumeProfile(daily, lookbackDays, binCount) {
    lookbackDays = lookbackDays || VP_LOOKBACK_DAYS;
    binCount = binCount || VP_BIN_COUNT;
    if (!daily || daily.length < 2) return null;
    var win = daily.slice(Math.max(0, daily.length - lookbackDays));
    var minLow = Math.min.apply(null, win.map(function (d) { return d.low; }));
    var maxHigh = Math.max.apply(null, win.map(function (d) { return d.high; }));
    if (!(maxHigh > minLow)) return null;

    var integerPrices = win.every(function (d) {
      return Math.floor(d.low) === d.low && Math.floor(d.high) === d.high;
    });
    var grid = volumeProfileGrid(minLow, maxHigh, binCount, integerPrices);
    var binSize = grid.step;
    var count = grid.count;
    var bins = [];
    for (var i = 0; i < count; i++) {
      bins.push({
        low: roundPriceUnit(grid.bottom + i * binSize),
        high: roundPriceUnit(grid.bottom + (i + 1) * binSize),
        volume: 0
      });
    }

    win.forEach(function (d) {
      if (!(d.volume > 0)) return;
      var range = d.high - d.low;
      if (!(range > 0)) {
        // 하루 종일 가격 변동이 없으면(상하한가 등) 종가가 속한 구간에 거래량 전량 배정
        var idx = Math.min(count - 1, Math.max(0, Math.floor((d.close - grid.bottom) / binSize)));
        bins[idx].volume += d.volume;
        return;
      }
      var startIdx = Math.max(0, Math.floor((d.low - grid.bottom) / binSize));
      var endIdx = Math.min(count - 1, Math.floor((d.high - grid.bottom) / binSize));
      for (var b = startIdx; b <= endIdx; b++) {
        var overlap = Math.min(bins[b].high, d.high) - Math.max(bins[b].low, d.low);
        if (overlap > 0) bins[b].volume += d.volume * (overlap / range);
      }
    });

    var maxVolume = 0, pocIndex = 0;
    bins.forEach(function (b, i) {
      if (b.volume > maxVolume) { maxVolume = b.volume; pocIndex = i; }
    });
    if (maxVolume <= 0) return null;
    var last = win[win.length - 1], prev = win[win.length - 2];
    return {
      bins: bins, maxVolume: maxVolume, pocIndex: pocIndex,
      minLow: grid.bottom, maxHigh: roundPriceUnit(grid.bottom + count * binSize),
      binSize: binSize, days: win.length, integerPrices: integerPrices,
      trendUp: last && prev ? last.close >= prev.close : true
    };
  }

  function buildVpLegend() {
    return '<div class="ff-vp-legend"' + (vpEnabled ? '' : ' hidden') + '>'
      + '<span>※ 매물대(근사): 화면에 보이는 기간의 일봉 고가~저가 구간에 거래량을 분산해 합산한 근사치입니다(체결가 기준 아님). 확대·축소하면 따라 바뀝니다.</span>'
      + '<span class="ff-legend-item"><i class="ff-dot" style="background:#e8590c"></i>거래량 최다 구간</span>'
      + '</div>';
  }

  // 일목균형표 구름과 동일한 Series Primitive 패턴(v5 지원) - drawBackground()로 캔들보다
  // 먼저 그려 막대가 캔들 뒤에 깔리게 한다. 패널 오른쪽 끝에서 왼쪽으로 뻗는 가로 막대이고
  // 길이는 그 가격구간 거래량/최댓값 비율. 시간축과 무관해(항상 오른쪽 고정) time-based
  // 좌표변환은 필요 없고 series.priceToCoordinate()만 쓴다.
  // 2026-10-05 사용자 요청(토스처럼 확대·축소를 따라가는 부드러운 매물대): 화면에 보이는 기간(시간축)의
  // 일봉만 골라 다시 계산하고, 구간 높이는 가격축 확대에 맞춰 화면에서 약 VP_BAR_PX가 되게 정한다.
  // 계산은 보이는 범위/구간 수가 바뀔 때만 다시 하고(캐시), 막대 길이는 프레임마다 목표값으로
  // 조금씩 다가가게(easing) 해 갑자기 튀지 않게 한다. 계산식 자체는 computeVolumeProfile 그대로.
  var VP_BAR_PX = 10;
  function createVolumeProfilePrimitive(daily) {
    return {
      _series: null, _chart: null, _requestUpdate: null,
      _key: null, _profile: null, _shown: {}, _step: null,
      attached: function (params) {
        this._series = params.series;
        this._chart = params.chart;
        this._requestUpdate = params.requestUpdate;
      },
      detached: function () { this._series = null; this._chart = null; this._requestUpdate = null; },
      updateAllViews: function () {},
      _profileFor: function (heightPx) {
        var series = this._series, chart = this._chart;
        var from = 0, to = daily.length - 1;
        var range = chart && chart.timeScale().getVisibleLogicalRange();
        if (range) {
          from = Math.max(0, Math.floor(range.from));
          to = Math.min(daily.length - 1, Math.ceil(range.to));
        }
        if (to - from < 1) return null;
        var pTop = series.coordinateToPrice(0), pBottom = series.coordinateToPrice(heightPx);
        if (pTop == null || pBottom == null) return null;
        var win = daily.slice(from, to + 1);
        var lo = Math.min.apply(null, win.map(function (d) { return d.low; }));
        var hi = Math.max.apply(null, win.map(function (d) { return d.high; }));
        var rawStep = Math.abs(pTop - pBottom) / Math.max(1, heightPx / VP_BAR_PX);
        var binCount = rawStep > 0 ? Math.min(160, Math.max(6, Math.round((hi - lo) / rawStep))) : VP_BIN_COUNT;
        var key = from + '|' + to + '|' + binCount;
        if (key !== this._key) {
          this._key = key;
          this._profile = computeVolumeProfile(win, win.length, binCount);
        }
        return this._profile;
      },
      paneViews: function () {
        var self = this;
        return [{
          renderer: function () {
            return {
              draw: function () {},
              drawBackground: function (target) {
                var series = self._series;
                if (!series) return;
                target.useBitmapCoordinateSpace(function (scope) {
                  var profile = self._profileFor(scope.mediaSize.height);
                  if (!profile) return;
                  var ctx = scope.context;
                  var hRatio = scope.horizontalPixelRatio, vRatio = scope.verticalPixelRatio;
                  var paneWidth = scope.bitmapSize.width;
                  var maxBarPx = paneWidth * VP_MAX_WIDTH_RATIO;
                  if (self._step !== profile.binSize) { self._shown = {}; self._step = profile.binSize; }
                  var next = {}, moving = false;
                  ctx.save();
                  profile.bins.forEach(function (b, i) {
                    var k = b.low;
                    var target = b.volume / profile.maxVolume;
                    var cur = self._shown[k] == null ? target : self._shown[k];
                    cur += (target - cur) * 0.3;
                    if (Math.abs(target - cur) > 0.004) moving = true; else cur = target;
                    next[k] = cur;
                    if (cur <= 0.002) return;
                    var yTop = series.priceToCoordinate(b.high);
                    var yBottom = series.priceToCoordinate(b.low);
                    if (yTop == null || yBottom == null) return;
                    var barPx = Math.max(2 * hRatio, cur * maxBarPx);
                    var top = yTop * vRatio, h = Math.max(1, (yBottom - yTop) * vRatio);
                    var gap = h > 4 * vRatio ? vRatio : 0;
                    ctx.fillStyle = i === profile.pocIndex ? 'rgba(232,89,12,0.34)' : 'rgba(130,130,130,0.17)';
                    ctx.beginPath();
                    if (ctx.roundRect) ctx.roundRect(paneWidth - barPx, top + gap, barPx, Math.max(1, h - gap * 2), [3 * hRatio, 0, 0, 3 * hRatio]);
                    else ctx.rect(paneWidth - barPx, top + gap, barPx, Math.max(1, h - gap * 2));
                    ctx.fill();
                  });
                  ctx.restore();
                  self._shown = next;
                  if (moving && self._requestUpdate) self._requestUpdate();
                });
              }
            };
          }
        }];
      }
    };
  }

  function addVolumeProfileOverlay(daily) {
    if (!lwcCandleSeries || vpPrimitive || !daily) return;
    if (typeof lwcCandleSeries.attachPrimitive !== 'function') return;
    if (daily.length < 2) return;
    try {
      var primitive = createVolumeProfilePrimitive(daily);
      lwcCandleSeries.attachPrimitive(primitive);
      vpPrimitive = { series: lwcCandleSeries, primitive: primitive };
    } catch (e) { /* primitive 렌더링 실패해도 캔들/이평선은 이미 그려져 있음 */ }
  }

  function removeVolumeProfileOverlay() {
    if (vpPrimitive) {
      try { vpPrimitive.series.detachPrimitive(vpPrimitive.primitive); } catch (e) { /* 무시 */ }
    }
    vpPrimitive = null;
  }

  function wireVolumeProfileToggle(box, chartData) {
    var toggle = box.querySelector('#ffVolumeProfileToggle');
    var legend = box.querySelector('.ff-vp-legend');
    if (!toggle) return;
    toggle.addEventListener('change', function () {
      vpEnabled = toggle.checked;
      if (legend) legend.hidden = !vpEnabled;
      if (vpEnabled) addVolumeProfileOverlay(chartData && chartData.daily); else removeVolumeProfileOverlay();
    });
  }

  // ---- 보조지표: RSI(14) / 볼린저밴드(20,2) / 거래대금 배수 - 전부 이미 받아온 chartData.daily
  // (종가·거래량)로 프론트에서 계산한다. 서버(GAS/VM) 변경이나 새 데이터소스가 필요 없다.

  // Wilder's smoothing(표준 RSI 공식) - 최초 period개는 단순평균, 이후는 지수 가중 이동평균.
  function computeRSI(daily, period) {
    period = period || 14;
    var closes = daily.map(function (d) { return d.close; });
    var rsi = new Array(closes.length).fill(null);
    if (closes.length <= period) return rsi;

    var gains = 0, losses = 0;
    for (var i = 1; i <= period; i++) {
      var diff = closes[i] - closes[i - 1];
      if (diff >= 0) gains += diff; else losses -= diff;
    }
    var avgGain = gains / period, avgLoss = losses / period;
    rsi[period] = avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss);

    for (var j = period + 1; j < closes.length; j++) {
      var d = closes[j] - closes[j - 1];
      var gain = d > 0 ? d : 0, loss = d < 0 ? -d : 0;
      avgGain = (avgGain * (period - 1) + gain) / period;
      avgLoss = (avgLoss * (period - 1) + loss) / period;
      rsi[j] = avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss);
    }
    return rsi;
  }

  // 중심선(SMA20)은 이미 화면의 20일 이동평균선과 같은 값이라 중복 표시하지 않고 상/하단
  // 밴드만 계산한다(캔들차트에 선이 너무 많아지는 것도 방지).
  function computeBollinger(daily, period, mult) {
    period = period || 20; mult = mult || 2;
    var closes = daily.map(function (d) { return d.close; });
    var upper = new Array(closes.length).fill(null);
    var lower = new Array(closes.length).fill(null);
    for (var i = period - 1; i < closes.length; i++) {
      var slice = closes.slice(i - period + 1, i + 1);
      var mean = slice.reduce(function (a, b) { return a + b; }, 0) / period;
      var variance = slice.reduce(function (a, b) { return a + (b - mean) * (b - mean); }, 0) / period;
      var sd = Math.sqrt(variance);
      upper[i] = mean + mult * sd;
      lower[i] = mean - mult * sd;
    }
    return { upper: upper, lower: lower };
  }

  // 오늘 거래대금(종가×거래량 추정) ÷ 최근 20일(오늘 제외) 평균 거래대금
  function computeVolumeMultiple(daily) {
    if (!daily || daily.length < 21) return null;
    var today = daily[daily.length - 1];
    if (!today.volume) return null;
    var todayAmt = today.close * today.volume;
    var win = daily.slice(daily.length - 21, daily.length - 1);
    var avgAmt = win.reduce(function (s, d) { return s + d.close * d.volume; }, 0) / win.length;
    if (!avgAmt) return null;
    return { today: todayAmt, avg20: avgAmt, multiple: todayAmt / avgAmt };
  }

  // 거래량(거래대금 배수) 점수 - 2026-07-22 신설, 15점 만점.
  // 단순히 "거래량이 많을수록 고득점"으로 채점하지 않는다 - 거래 급증은 방향과 같이 봐야
  // 의미가 있고(급증+상승=강한 확인, 급증+하락=분산·투매 경고), 방향 정보 없는 거래량 단독
  // 수치는 매수 신호로 오독되기 쉽다. scripts/cloud-vm/pattern_detect.py의
  // compute_volume_score와 동일 공식으로 유지할 것(기술적 점수 전체가 daily_scan 배치와
  // 어긋나면 안 됨).
  function computeVolumeScore(daily) {
    var vm = computeVolumeMultiple(daily);
    if (!vm) return { score: 0, label: '데이터 부족' };
    var n = daily.length;
    var last = daily[n - 1], prev = daily[n - 2];
    var changePct = (prev && prev.close) ? (last.close - prev.close) / prev.close * 100 : 0;
    var mult = vm.multiple;
    var score, label;
    if (mult >= 2) {
      if (changePct > 0.3) { score = 15; label = '거래 급증 + 상승(강한 확인)'; }
      else if (changePct < -0.3) { score = 0; label = '거래 급증 + 하락(분산 경고)'; }
      else { score = 8; label = '거래 급증(방향 불분명)'; }
    } else if (mult >= 1.3) {
      if (changePct > 0.3) { score = 11; label = '거래 증가 + 상승'; }
      else if (changePct < -0.3) { score = 4; label = '거래 증가 + 하락'; }
      else { score = 7; label = '거래 다소 증가'; }
    } else if (mult >= 0.7) {
      score = 7; label = '평이한 거래량';
    } else {
      score = 5; label = '거래 부진';
    }
    return { score: score, label: label + ' (' + mult.toFixed(1) + '배)' };
  }

  // 요약 패널 "볼린저밴드" 행 - 종가가 상단/하단 밴드에 얼마나 붙어있는지를 한 단어로 표현.
  function bollingerInterpText(daily) {
    if (!daily || daily.length < 20) return '데이터 부족';
    var boll = computeBollinger(daily, 20, 2);
    var i = daily.length - 1;
    var close = daily[i].close;
    var upper = boll.upper[i], lower = boll.lower[i];
    if (upper == null || lower == null) return '데이터 부족';
    if (close >= upper) return '상단 돌파';
    if (close <= lower) return '하단 이탈';
    var pos = (close - lower) / (upper - lower);
    if (pos >= 0.8) return '상단 근접';
    if (pos <= 0.2) return '하단 근접';
    return '중앙권';
  }

  // RSI(14) 미니차트 - buildRatioChart와 동일한 SVG 패턴(외부 라이브러리 없음), 0~100 고정 축 +
  // 30/70 기준선. 2026-07-22: 기술적 점수표 참고행으로 통합했다가 사용자 요청으로 원복.
  // RSI가 기준선을 넘는(mode='above', 70 과매수) 또는 못 미치는(mode='below', 30 과매도)
  // 구간만 기준선과 RSI 곡선 사이를 채운 폴리곤으로 만든다(구간 경계는 선형보간으로 기준선
  // 교차 지점을 정확히 잡아 삐뚤빼뚤한 계단 없이 매끄럽게 이어짐).
  function buildRsiThresholdFill(pts, x, y, threshold, mode) {
    var yT = y(threshold);
    var isAbove = mode === 'above';
    var out = '';
    for (var i = 0; i < pts.length - 1; i++) {
      var v0 = pts[i].v, v1 = pts[i + 1].v;
      var bothInside = isAbove ? (v0 <= threshold && v1 <= threshold) : (v0 >= threshold && v1 >= threshold);
      if (bothInside) continue;
      var x0 = x(i), x1 = x(i + 1);
      var startX = x0, startY = y(v0);
      var endX = x1, endY = y(v1);
      var clip0 = isAbove ? v0 < threshold : v0 > threshold;
      var clip1 = isAbove ? v1 < threshold : v1 > threshold;
      if (clip0) {
        var t0 = (threshold - v0) / (v1 - v0);
        startX = x0 + t0 * (x1 - x0);
        startY = yT;
      }
      if (clip1) {
        var t1 = (threshold - v0) / (v1 - v0);
        endX = x0 + t1 * (x1 - x0);
        endY = yT;
      }
      out += '<polygon class="ff-rsi-fill ff-rsi-fill-' + mode + '" points="'
        + startX.toFixed(1) + ',' + yT.toFixed(1) + ' '
        + startX.toFixed(1) + ',' + startY.toFixed(1) + ' '
        + endX.toFixed(1) + ',' + endY.toFixed(1) + ' '
        + endX.toFixed(1) + ',' + yT.toFixed(1) + '"/>';
    }
    return out;
  }

  function buildRsiSection(daily) {
    var rsi = computeRSI(daily, 14);
    var pts = [];
    for (var i = 0; i < daily.length; i++) {
      if (rsi[i] != null) pts.push({ date: daily[i].date, v: rsi[i] });
    }
    if (pts.length < 2) return '';

    var n = pts.length;
    var iw = CHART_W - PAD.l - PAD.r;
    var ih = RATIO_H - PAD.t - PAD.b;
    function x(i) { return PAD.l + (i / (n - 1)) * iw; }
    function y(v) { return PAD.t + (1 - v / 100) * ih; }

    var linePts = pts.map(function (p, i) { return x(i).toFixed(1) + ',' + y(p.v).toFixed(1); }).join(' ');

    var svg = '<svg class="ff-svg" viewBox="0 0 ' + CHART_W + ' ' + RATIO_H + '" role="img" aria-label="RSI(14) 추이">';
    svg += '<line class="ff-grid ff-rsi-band" x1="' + PAD.l + '" y1="' + y(70).toFixed(1) + '" x2="' + (CHART_W - PAD.r) + '" y2="' + y(70).toFixed(1) + '"/>';
    svg += '<line class="ff-grid ff-rsi-band" x1="' + PAD.l + '" y1="' + y(30).toFixed(1) + '" x2="' + (CHART_W - PAD.r) + '" y2="' + y(30).toFixed(1) + '"/>';
    svg += '<line class="ff-grid ff-rsi-band ff-rsi-mid" x1="' + PAD.l + '" y1="' + y(50).toFixed(1) + '" x2="' + (CHART_W - PAD.r) + '" y2="' + y(50).toFixed(1) + '"/>';
    svg += buildRsiThresholdFill(pts, x, y, 70, 'above');
    svg += buildRsiThresholdFill(pts, x, y, 30, 'below');
    svg += '<polyline class="ff-line-rsi" points="' + linePts + '"/>';
    svg += '</svg>';
    // 2026-12-24 사용자 지적: SVG 안 글자는 전체 폭에서 두 배로 커졌다. 눈금·날짜는 HTML로 올려 사이트 글자 크기를 유지한다.
    var labels = [70, 50, 30].map(function (v) {
      return '<span class="ff-rsi-y' + (v === 50 ? ' is-mid' : '') + '" style="right:' + (100 - (PAD.l - 6) / CHART_W * 100).toFixed(2) + '%;top:' + (y(v) / RATIO_H * 100).toFixed(2) + '%">' + v + '</span>';
    }).join('') + rsiDateLabelsHtml(pts, x);

    var last = pts[n - 1].v;
    var label = last >= 70 ? '과매수' : last <= 30 ? '과매도' : '중립';
    var cls = last >= 70 ? 'ff-sell' : last <= 30 ? 'ff-buy' : 'ff-flat';

    return '<div class="ff-chart-title">RSI(14)</div>'
      + '<div class="ff-chart ff-chart-rsi"><div class="ff-rsi-plot">' + svg + labels + '</div>'
      + '<div class="ff-legend"><span class="ff-legend-item"><i class="ff-dot" style="background:#666"></i>RSI(14) <span class="' + cls + '">' + last.toFixed(1) + ' · ' + label + '</span></span>'
      + '<span class="ff-legend-item"><i class="ff-dot" style="background:var(--num-up)"></i>70 이상(과매수)</span>'
      + '<span class="ff-legend-item"><i class="ff-dot" style="background:var(--num-down)"></i>30 이하(과매도)</span></div>'
      + '</div>';
  }

  // 차트 밑에 붙는 설명 + 기술적 점수 채점표(①이평선 25 ②지지선 15 ③저항선 15 ④일목균형표 30
  // ⑤거래량 15 = 100). RSI는 점수에 안 넣고 별도 미니차트(buildRsiSection)로 원복.
  function buildTechBreakdown(t) {
    if (!t) return '';
    var ichi = t.ichimoku;
    var ichiRow = ichi
      ? '<tr><td>④ 일목균형표</td><td>' + escapeHtml(ichi.cloud.label) + ' · ' + escapeHtml(ichi.cross.label) + ' · ' + escapeHtml(ichi.color.label) + '</td><td>' + ichi.score + '/30</td></tr>'
      : '';
    var vol = t.volume;
    var volRow = vol
      ? '<tr><td>⑤ 거래량</td><td>' + escapeHtml(vol.label) + '</td><td>' + vol.score + '/15</td></tr>'
      : '';

    return '<div class="ff-tech">'
      + '<div class="ff-tech-desc">파란 점선=지지선, 빨간 점선=저항선(최근 120영업일 스윙 고점·저점 기준). '
      + '5·20·60일 이동평균선이 위에서부터 순서대로 놓이면(정배열) 상승 추세, 반대 순서(역배열)면 하락 추세로 봅니다. '
      + '일목균형표는 구름 위/아래, 전환선-기준선 교차, 구름 색(양운/음운)을 종합한 점수입니다. '
      + '거래량은 20일 평균 거래대금 대비 배수를 가격 방향과 같이 봅니다(거래 급증만으로는 고득점 안 됨 - 급증+상승이라야 고득점, 급증+하락은 분산 경고로 0점).</div>'
      + '<table class="ff-tech-table"><thead><tr><th>구분</th><th>상태</th><th>점수</th></tr></thead><tbody>'
      + '<tr><td>① 이동평균 상태</td><td>' + escapeHtml(t.ma.label) + '</td><td>' + t.ma.score + '/25</td></tr>'
      + '<tr><td>② 지지선</td><td>' + escapeHtml(t.support.label) + '</td><td>' + t.support.score + '/15</td></tr>'
      + '<tr><td>③ 저항선</td><td>' + escapeHtml(t.resistance.label) + '</td><td>' + t.resistance.score + '/15</td></tr>'
      + ichiRow
      + volRow
      + '<tr class="ff-tech-total-row"><td colspan="2">기술적 점수</td><td>' + t.score + '/100</td></tr>'
      + '</tbody></table>'
      + '</div>';
  }

  // 차트 엔진(js/chart-core.js)과 이 화면이 쓰는 모듈을 페이지당 한 번만 받는다. 차트 인스턴스는 그릴 때 만든다.
  function loadChartCore() {
    if (global.NineChartCore) return Promise.resolve(global.NineChartCore);
    var loads = global.__nineChartLoads = global.__nineChartLoads || {};
    if (loads.core) return loads.core;
    loads.core = new Promise(function (resolve, reject) {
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
    return loads.core;
  }

  // 라이브러리(LightweightCharts) + 데이터 모듈은 필수, 그리기·지지저항은 선택(못 받아도 차트는 그려진다).
  function chartReady() {
    return loadChartCore().then(function (core) {
      var optional = CHART_OPTIONAL.map(function (name) { return core.loadModule(name).catch(function () { return null; }); });
      return core.ready(['data']).then(function (parts) { return Promise.all(optional).then(function () { return parts[0]; }); });
    });
  }

  // 지지·저항(공용 모듈 js/chart-sr.js): 실시간 검색 차트와 같은 계산·그림으로 맞춘다(2026-10-03 사용자 지적:
  // 같은 삼성전자 차트인데 지지/저항이 서로 달랐다 - 여기는 서버 levels + 파랑=지지였고 저기는 붉은색=지지).
  var flowSrCleanup = null;
  var flowSrReferencePrice = null;
  function setupFlowSupportResistance(container, chart, series, daily, fallbackLevels, LWC, referencePrice) {
    flowSrReferencePrice = Number.isFinite(Number(referencePrice)) && Number(referencePrice) > 0 ? Number(referencePrice) : flowSrReferencePrice;
    flowSrCtx = { container: container, chart: chart, series: series, daily: daily, levels: fallbackLevels, LWC: LWC, referencePrice: flowSrReferencePrice };
    if (!supportResistanceEnabled || flowSrCleanup) return;
    var api = global.NineChartSR;
    if (!api) { addLevelLines(series, LWC, fallbackLevels || {}, daily); return; }   // 모듈을 못 받았으면 서버 levels 로 그린다
    var result = api.levels(daily, flowSrReferencePrice, { timeframe: 'day' });
    if (!result.support.length && !result.resistance.length) { addLevelLines(series, LWC, fallbackLevels || {}, daily); return; }
    flowSrCleanup = api.install(container, chart, series, result, function (p) { return chartPriceFormatter(p); }, { isUs: false });
  }

  function updateFlowSrReference(referencePrice) {
    var price = Number(referencePrice);
    if (!Number.isFinite(price) || price <= 0) return;
    flowSrReferencePrice = price;
    if (!flowSrCtx) return;
    flowSrCtx.referencePrice = price;
    if (!supportResistanceEnabled || !flowSrCleanup || typeof flowSrCleanup.update !== 'function' || !global.NineChartSR) return;
    flowSrCleanup.update(global.NineChartSR.levels(flowSrCtx.daily, price, { timeframe: 'day' }));
  }

  // 재검색/언마운트 시 이전 차트 인스턴스·오버레이·구독을 정리(리스너 누수 방지)
  function destroyLwChart() {
    if (flowMarkerHolder && flowMarkerHolder.tipCleanup) flowMarkerHolder.tipCleanup();
    if (flowMarkerHolder && flowMarkerHolder.densityCleanup) flowMarkerHolder.densityCleanup();
    flowMarkerHolder = null; flowMarkerCtx = null;
    flowRenderId++;
    if (flowSrCleanup) { flowSrCleanup(); flowSrCleanup = null; }
    destroyFlowOverlays();
    if (lwcScope) { lwcScope.dispose(); lwcScope = null; }
    if (lwcChart) {
      try { lwcChart.remove(); } catch (e) { /* 이미 제거된 DOM이면 무시 */ }
      lwcChart = null;
      lwcChartContainer = null;
    }
    lwcMarkers = null;
    movingAverageOverlaySeries = [];
    ichimokuOverlaySeries = []; // chart.remove()가 시리즈까지 다 정리하므로 참조만 비움
    bollingerOverlaySeries = [];
    waveBandOverlaySeries = [];
    ichimokuCloudPrimitive = null;
    lwcCandleSeries = null;
    vpPrimitive = null;
  }

  function chartDate(value) {
    var raw = String(value || '');
    if (/^\d{8}$/.test(raw)) return raw.slice(0, 4) + '-' + raw.slice(4, 6) + '-' + raw.slice(6, 8);
    var match = raw.match(/^(\d{4}-\d{2}-\d{2})/);
    return match ? match[1] : '';
  }

  function buildChartMarkers(daily, chartData) {
    var dates = daily.map(function (d) { return chartDate(d.date); });
    var markerByKey = {};
    // 2026-09-12 사용자 요청("수급 표시 없애줘, 너무 많이 표기되는 경우가 있어"):
    // 최근 60봉 중 외국인+기관 순매수 절댓값 합이 20만 주 이상인 날마다 '수급' 네모를
    // 찍었는데, 대형주는 거의 매일 넘어 캔들 밑이 마커로 뒤덮였다. 수급은 아래
    // 외국인·기관 순매수 패널이 이미 선으로 보여주므로 마커는 그리지 않는다.
    // add()/정렬 골격은 다른 마커를 다시 넣을 때를 위해 남긴다.
    return Object.keys(markerByKey).map(function (key) { return markerByKey[key]; })
      .sort(function (a, b) { return String(a.time).localeCompare(String(b.time)); });
  }

  // TradingView Lightweight Charts v5 멀티 패널 차트.
  // 0=가격, 1=거래량, 2=외국인·기관 순매수. RSI는 아래 별도 섹션에서 표시한다.
  function renderLwChart(container, chartData, code, currentPrice) {
    if (global.NineChartData) global.NineChartData.installRangeButtons(container, code,
      function () { return chartData; }, function (data) { renderLwChart(container, data, code, currentPrice); });
    destroyLwChart();
    var renderId = flowRenderId;
    container.querySelectorAll('.ff-volume-study-label, .ff-lwc-pane-labels, .ff-trend-badge, .ff-supply-badge, .nine-trace-legend').forEach(function (el) { el.remove(); });
    chartReady().then(function (LWC) {
      if (renderId !== flowRenderId || !document.body.contains(container)) return; // 로딩 중 다른 종목 재검색되면 중단
      var core = global.NineChartCore;
      var scope = lwcScope = core.createScope('flow-chart');
      // 글꼴은 종목명(.ff-header)에 실제로 렌더링되는 글꼴을 따른다(2026-10-13 종목분석 글꼴 통일 - css/foreign-flow.css 끝 참고).
      var fontFamily = global.getComputedStyle ? global.getComputedStyle(container).fontFamily : '';

      var daily = chartData.daily;
      var flowOptions = core.chartOptions(LWC, 'analysis', { autoSize: true, height: FCHART_H, fontFamily: fontFamily });
      // 라이브러리 기본 휠 대신 차트검색과 같은 부드러운 휠(커서 기준 확대·가속·관성)을 쓴다(2026-10-22).
      flowOptions.handleScale.mouseWheel = false;
      // The analysis profile uses library defaults and may omit handleScroll.
      flowOptions.handleScroll = Object.assign({}, flowOptions.handleScroll, { mouseWheel: false });
      var chart = LWC.createChart(container, flowOptions);
      lwcChart = chart;
      lwcChartContainer = container;
      scope.add(core.installSmoothWheelZoom(chart, container, { bars: daily.length, priceSeries: function () { return lwcCandleSeries; } }));
      scope.add(core.registerChart(container, chart, { bars: daily.length, timeframe: 'day' }));
      scope.add(core.installVerticalPan(chart, container, {
        priceSeries: function () { return lwcCandleSeries; },
        isDrawing: function () { return !!(drawingCtl && drawingCtl.mode()); }
      }));
      chart.priceScale('right').applyOptions({
        scaleMargins: { top: 0.06, bottom: 0.36 },
        alignLabels: false
      });

      var candleSeries = core.addCandles(chart, LWC, daily, { type: 'custom', minMove: 1, formatter: chartPriceFormatter }, { top: 0.06, bottom: 0.36 });
      lwcCandleSeries = candleSeries;
      scope.add(core.installCandleStyle(chart, candleSeries, container.parentElement.querySelector('.ff-draw-tools')));

      var levels = chartData.levels || {};
      setupFlowSupportResistance(container, chart, candleSeries, daily, levels, LWC, currentPrice);

      // 이동평균선: 서버가 계산한 값(데이터 앞쪽의 부분 창 구간 포함)을 그대로 그린다. 시리즈 생성은 공용 부품.
      core.maStudies(undefined, ['short', 'long']).forEach(function (study) {
        var values = (chartData.ma && chartData.ma[study.key]) || [];
        var pts = [];
        if (values.length) {
          daily.forEach(function (d, i) {
            if (values[i] == null) return;
            pts.push({ time: d.date, value: values[i] });
          });
        } else {
          pts = core.movingAveragePoints(daily, 'close', study.period);   // 서버가 주지 않는 3·112·448일선은 종가 단순이동평균으로 계산
        }
        if (!pts.length) return;
        var on = study.group === 'short' ? movingAverageShortEnabled : movingAverageLongEnabled;
        var maLine = core.addMovingAverageLine(chart, LWC, study, pts, { visible: on });
        movingAverageOverlaySeries.push({ key: study.key, group: study.group, series: maLine, base: study.width || 1 });
      });
      applyFlowLineHighlight();   // 범례에서 굵게 켜 둔 선은 새 차트에도 이어서 적용

      if (ichimokuEnabled) addIchimokuOverlay(daily);
      if (bollingerEnabled) addBollingerOverlay(daily);
      if (waveBandEnabled) addWaveBandOverlay(daily);
      if (vpEnabled) addVolumeProfileOverlay(daily);

      // 실시간 시세와 같은 하단 30% 거래량 영역. 전체 localization formatter를 쓰지
      // 않고 시리즈별 포맷을 적용해야 우측 값이 가격처럼 보이지 않고 K/M/B로 축약된다.
      var volumePane = core.addVolumePane(chart, LWC, daily, { pane: 1, multiples: volumeMultipleEnabled });
      flowVolumePane = volumePane;
      var volumeMaPoints = volumePane.ma20.points;

      var flowMap = {};
      (chartData.flow || []).forEach(function (row) { flowMap[chartDate(row.date)] = row; });
      // 2026-09-12 사용자 요청("기관, 외국인 표시를 범주로 변경해줘, 겹쳐서 안보여"):
      // 시리즈 title을 가격축 값 배지에 붙이면 두 값이 비슷할 때 '외국인'·'기관' 글자가
      // 서로 덮였다. 이름은 패널 라벨의 범례(색 네모)로 옮기고 축에는 숫자만 남긴다.
      var FOREIGN_COLOR = '#8b5cf6';
      var INSTITUTION_COLOR = '#0ca678';
      // 순매매량은 정수 주식 수다. 기본 가격 포맷(소수 두 자리)이 모바일의
      // 오른쪽 축을 과하게 넓히므로 두 선 모두 같은 간결한 주 단위 포맷을 쓴다.
      var flowPriceFormat = { type: 'custom', minMove: 1, formatter: formatNetSharesAxis };
      var foreignSeries = chart.addSeries(LWC.LineSeries, { color: FOREIGN_COLOR, lineWidth: 2, priceFormat: flowPriceFormat, lastValueVisible: true, priceLineVisible: false }, 2);
      var institutionSeries = chart.addSeries(LWC.LineSeries, { color: INSTITUTION_COLOR, lineWidth: 2, priceFormat: flowPriceFormat, lastValueVisible: true, priceLineVisible: false }, 2);
      foreignSeries.setData(daily.map(function (d) { var r = flowMap[chartDate(d.date)]; return r && r.foreign_net != null ? { time: d.date, value: Number(r.foreign_net) } : null; }).filter(Boolean));
      institutionSeries.setData(daily.map(function (d) { var r = flowMap[chartDate(d.date)]; return r && r.inst_net != null ? { time: d.date, value: Number(r.inst_net) } : null; }).filter(Boolean));

      flowMarkerHolder = { plugin: null, base: buildChartMarkers(daily, chartData), chart: chart, container: container, supplyEnabled:false, supplyMode:supplyDisplayMode,timeframe:'day' };
      flowMarkerCtx = { LWC: LWC, series: candleSeries, bars: daily, chart: chart };
      core.setSupplyTraceMarkers(LWC, candleSeries, daily, accumulationEnabled, flowMarkerHolder);
      renderSupplyBadge(container, daily);
      lwcMarkers = flowMarkerHolder.plugin;
      renderTrendBadge(container, daily);

      var paneLabels = document.createElement('div');
      paneLabels.className = 'ff-lwc-pane-labels';
      paneLabels.innerHTML = '<span>거래량(주)</span>'
        + '<span>순매매(주) <i class="ff-pane-legend" style="background:' + FOREIGN_COLOR + '"></i>외국인'
        + '<i class="ff-pane-legend" style="background:' + INSTITUTION_COLOR + '"></i>기관</span>';
      container.appendChild(paneLabels);

      // 각 패널을 초기 비율로 나누되 layout.panes.enableResize=true로 사용자가 구분선을 드래그할 수 있다.
      var panes = chart.panes();
      var totalHeight = container.clientHeight || FCHART_H;
      var subHeight = Math.max(48, Math.round(totalHeight * 0.105));
      var priceHeight = Math.max(220, totalHeight - subHeight * (panes.length - 1));
      if (panes[0] && panes[0].setHeight) panes[0].setHeight(priceHeight);
      panes.slice(1).forEach(function (pane) { if (pane.setHeight) pane.setHeight(subHeight); });
      paneLabels.querySelectorAll('span').forEach(function (label, index) {
        label.style.top = (priceHeight + subHeight * index) + 'px';
      });

      var latest = daily[daily.length - 1] || {};
      var latestVolumeMa = volumeMaPoints.length ? volumeMaPoints[volumeMaPoints.length - 1].value : null;
      var volumeLegend = document.createElement('div');
      volumeLegend.className = 'ff-volume-study-label';
      volumeLegend.innerHTML = '<span>거래량 (20)</span>'
        + '<b>' + compactChartVolume(latest.volume) + '</b>'
        + (latestVolumeMa == null ? '' : '<b class="ff-volume-ma-value">' + compactChartVolume(latestVolumeMa) + '</b>');
      container.appendChild(volumeLegend);

      // 2026-07-22: 볼린저밴드·일목균형표 선은 캔들과 겹쳐 차트가 복잡해진다는 피드백으로
      // 차트 시각화에서 제거(계산 자체는 buildTechBreakdown의 기술적 점수·참고지표에서
      // 계속 쓰임 - computeBollinger/computeIchimoku 함수는 그대로 둠).

      // 2026-07-19: fitContent()가 전체 히스토리(최대 ~600~700봉)를 억지로 다 우겨넣어서
      // 캔들 하나가 1~2px로 뭉개져 실선처럼 보이는 문제가 스크린샷으로 제보됨(이동평균
      // 보조선만 두껍게 보이고 캔들 몸통은 안 보임) - 기본은 최근 90봉만
      // 보여주고(그래야 캔들이 눈에 띄게 넓어짐), 데이터가 그보다 적을 때만 fitContent로
      // 폴백한다. 사용자는 마우스 휠/드래그로 왼쪽(과거)까지 자유롭게 스크롤할 수 있다.
      var visibleDates = global.NineChartData && global.NineChartData.rangeDates(daily, code);
      if (visibleDates) chart.timeScale().setVisibleRange(visibleDates);
      else chart.timeScale().fitContent();
      if (global.NineChartData) global.NineChartData.loadOnLeftScroll(chart, container, code,
        function () { return chartData; });

      setupFlowOverlays(container, chart, candleSeries, daily, code, fontFamily);
      core.wireChartCaptureButtons(container.parentElement, function () {
        var heading = document.querySelector('#foreign-flow .ff-header');
        return { chart: lwcChart, container: lwcChartContainer, code: code,
          name: (chartData && chartData.name) || (heading && heading.textContent.trim()) || code,
          timeframe: 'day' };
      });

      // html.dark 토글에는 클래스만 바뀌므로 캔버스 차트 색도 같이 갱신한다(공용 감시자 - 차트 수와 무관하게 관찰자는 하나).
      scope.theme(function () {
        chart.applyOptions(core.themeUpdateOptions(LWC, 'analysis', { fontFamily: fontFamily }));
        movingAverageOverlaySeries.forEach(function (item) {
          if (item.key === 'ma224') item.series.applyOptions({ color: core.ma224Color() });
        });
        var dot = document.querySelector('#foreign-flow [data-line-key="ma224"] .ff-dot');
        if (dot) dot.style.background = core.ma224Color();
      });
    }).catch(function (error) {
      if (global.console) global.console.warn('[foreign-flow] chart rendering failed', error);
      container.innerHTML = '<div class="ff-error">차트를 표시하지 못했습니다. 잠시 후 다시 조회해 주세요.</div>';
    });
  }

  // ---- 수동 그리기·자동 파동은 공용 모듈(js/chart-drawing.js, js/chart-wave-overlay.js) ----
  // 실시간 시세 차트와 같은 날짜·가격 좌표 저장 방식이다. 가격 패널만 덮고 수급/거래량 패널은 덮지 않는다.
  // 저장 키·형식은 예전과 같다(`tistory-ticker:flow-drawings:<종목>:day`, 직선·동그라미·연필).
  var FLOW_DRAWING_STORE = {
    key: function (code) { return 'tistory-ticker:flow-drawings:' + String(code || '') + ':day'; },
    kinds: ['lines', 'circles', 'paths'],
    legacyArray: false
  };
  var FLOW_DRAWING_TITLE = '도구 선택 후 왼쪽에서 오른쪽으로 드래그하세요.';

  function flowDrawingButtons(container) {
    var map = {};
    Array.prototype.forEach.call(container.parentElement.querySelectorAll('[data-ff-draw]'), function (button) {
      map[button.getAttribute('data-ff-draw')] = button;
    });
    return map;
  }

  function destroyFlowOverlays() {
    if (waveHandle) { waveHandle.detach(); waveHandle = null; }
    if (drawingCtl) { drawingCtl.detach(); drawingCtl = null; }
  }

  function setupFlowOverlays(container, chart, series, daily, code, fontFamily) {
    destroyFlowOverlays();
    var core = global.NineChartCore, Drawing = global.NineChartDrawing;
    if (!Drawing) return;
    drawingCtl = Drawing.attach({
      core: core, container: container, chart: chart, series: series, bars: daily, key: code, timeframe: 'day',
      className: 'ff-drawing-layer', ariaLabel: '가격 차트 그리기 영역', title: FLOW_DRAWING_TITLE,
      titles: { line: FLOW_DRAWING_TITLE, circle: FLOW_DRAWING_TITLE, pencil: FLOW_DRAWING_TITLE },
      bounds: 'pricePane', point: 'timePrice', clampToCanvas: true, minLengthPx: 3,
      tools: ['line', 'circle', 'pencil', 'measure'], buttons: flowDrawingButtons(container), store: FLOW_DRAWING_STORE,
      style: { stroke: global.NineUI.chartTone('up'), dots: false, previewDash: false },
      sync: false, disableButtonsOnDetach: true
    });
    flowChartFont = fontFamily || 'sans-serif';
    if (waveState.enabled) applyFlowWave();   // 켜 둔 상태에서 종목이 바뀌면 새 차트에도 바로 붙인다
  }

  function fmtAbsShares(v) { return v == null || isNaN(v) ? '-' : Math.round(v).toLocaleString() + '주'; }
  function fmtWon(v) { return v == null || isNaN(v) ? '-' : Math.round(v).toLocaleString() + '원'; }
  // 시뮬레이션 차트 Y축처럼 좁은 여백(PAD.l)에 넣는 금액용 - fmtWon은 전체 자릿수라
  // 억대 투자금에서 글자가 축 여백을 넘어 차트 밖으로 삐져나온다(2026-08-13 스크린샷 제보).
  function fmtCompactWon(v) {
    if (v == null || isNaN(v)) return '-';
    var n = Math.round(v);
    var abs = Math.abs(n);
    if (abs >= 1e8) return (n / 1e8).toFixed(1) + '억원';
    if (abs >= 1e4) return Math.round(n / 1e4).toLocaleString('ko-KR') + '만원';
    return n.toLocaleString('ko-KR') + '원';
  }
  // 캔들차트 축·지지/저항선·크로스헤어에 표시되는 가격에 천단위 콤마(원화는 소수점 없음)
  function chartPriceFormatter(v) { return v == null || isNaN(v) ? '' : Math.round(v).toLocaleString(); }
  function formatNetSharesAxis(value) {
    var number = Number(value);
    if (!isFinite(number)) return '';
    var absolute = Math.abs(number);
    if (absolute < 10000) return global.NineUI.number(number, {round:true});
    var divisor = absolute >= 1e8 ? 1e8 : 1e4;
    var unit = absolute >= 1e8 ? '억' : '만';
    var rounded = Math.round(absolute / divisor * 10) / 10;
    return (number < 0 ? '-' : '') + rounded.toLocaleString('ko-KR', { maximumFractionDigits: 1 }) + unit;
  }

  // 지지/저항선 그리기. 서버(computeSupportResistance_)가 현재가 기준 위아래로 각각 최대
  // 2개씩(slice(0, 2)) 주므로 선은 최대 4개다 - 이 개수 자체는 의도된 설계다.
  //
  // 2026-09-01 사용자 리포트: "지지 58,500"이 "지지 56,900"에 완전히 가려져 값을 읽을 수
  // 없었다. 두 값은 2.8% 차이라 서버의 1% 중복 제거(dedupeLevels_)에는 걸리지 않지만,
  // 화면에서는 가격축 라벨 한 줄 높이보다 가까워 뒤에 그려진 것이 앞의 것을 덮는다.
  // 라이브러리는 라벨 충돌을 스스로 피해주지 않는다.
  //
  // 선은 4개 그대로 두고(정보를 지우지 않는다), 겹치는 라벨만 감춘 뒤 그 값은 선 위
  // 제목에 넣어 계속 읽을 수 있게 한다. 현재가에 가까운 레벨이 축 라벨을 갖는다.
  // 가격축 라벨 상자 높이(글자 12px + 상하 여백) + 약간의 여유. 리포트된 화면에서 지지
  // 58,500과 56,900은 세로로 19px 남짓 떨어져 있었는데도 겹쳤으므로, 라벨 높이는 그보다
  // 크다. 20px대 초반으로 보고 24px를 쓴다 - 조금 넉넉하게 잡아 겹치는 쪽을 확실히 없앤다.
  var LEVEL_LABEL_MIN_GAP_PX = 24;

  function addLevelLines(series, LWC, levels, daily) {
    var lastClose = daily && daily.length ? daily[daily.length - 1].close : null;
    var labeledY = [];

    function draw(values, color, name) {
      (values || []).slice().sort(function (a, b) {
        if (lastClose == null) return 0;
        return Math.abs(a - lastClose) - Math.abs(b - lastClose);   // 현재가에 가까운 순
      }).forEach(function (v) {
        var y = null;
        try { y = series.priceToCoordinate(v); } catch (e) { y = null; }

        // 좌표를 못 구하면(레이아웃 전 등) 예전처럼 전부 라벨을 단다 - 정보를 잃지 않는다.
        var showLabel = true;
        if (y != null) {
          showLabel = labeledY.every(function (prev) {
            return Math.abs(prev - y) >= LEVEL_LABEL_MIN_GAP_PX;
          });
          if (showLabel) labeledY.push(y);
        }

        var drawn = series.createPriceLine({
          price: v,
          color: color,
          lineWidth: 1,
          lineStyle: LWC.LineStyle.Dashed,
          axisLabelVisible: showLabel,
          // 축 라벨을 못 단 선은 제목에 가격을 실어 값이 사라지지 않게 한다.
          title: showLabel ? name : name + ' ' + chartPriceFormatter(v)
        });
        global.NineUI.followTone(lwcChart, color, function (next) { drawn.applyOptions({ color: next }); });
      });
    }

    draw(levels.support, global.NineUI.chartTone('down'), '지지');
    draw(levels.resistance, global.NineUI.chartTone('up'), '저항');
  }
  function compactChartVolume(value) { return global.NineChartCore.compactVolume(value); }
  function fmtPct(v) { return v == null || isNaN(v) ? '-' : v.toFixed(2) + '%'; }
  function fmtSignedPct(v) {
    if (v == null || isNaN(v)) return '-';
    return (v >= 0 ? '+' : '') + v.toFixed(2) + '%';
  }
  function fmtSignedWon(n) {
    if (n == null || isNaN(n)) return '-';
    var eok = n / 100; // penfnd_etc는 백만원 단위로 내려오므로 억원 = /100
    return (eok >= 0 ? '+' : '') + eok.toLocaleString('ko-KR', { maximumFractionDigits: 1 }) + '억';
  }

  // ---- 차트 (vanilla SVG - 버블차트와 스택 통일, 외부 라이브러리 없음) ----

  // y축 범위 계산 - 차트 생성과 호버 좌표 역산이 같은 스케일을 써야 해서 분리
  function netDomain(asc) {
    var vals = [];
    // 개인 순매매가 없는 폴백 응답도 다른 선의 스케일 계산을 깨뜨리지 않는다.
    asc.forEach(function (d) {
      [d.foreign_net, d.inst_net, d.ind_net].forEach(function (v) {
        var n = finiteNumber(v);
        if (n != null) vals.push(n);
      });
    });
    var max = Math.max.apply(null, vals.concat([0]));
    var min = Math.min.apply(null, vals.concat([0]));
    var span = (max - min) || 1;
    return { min: min - span * 0.08, max: max + span * 0.08 };
  }

  function ratioDomain(asc) {
    var vals = asc.map(function (d) { return finiteNumber(d.foreign_ratio); }).filter(function (v) { return v != null; });
    var max = Math.max.apply(null, vals);
    var min = Math.min.apply(null, vals);
    var span = (max - min) || 0.5;
    return { min: min - span * 0.15, max: max + span * 0.15 };
  }

  // 순매매량 라인차트: 외국인/기관 2개 시리즈, 0선 기준
  function buildNetChart(daily) {
    var asc = daily.slice().reverse(); // 왼쪽=과거, 오른쪽=최신
    var n = asc.length;
    if (n < 2) return '';

    var dom = netDomain(asc);
    var min = dom.min;
    var max = dom.max;

    var iw = CHART_W - PAD.l - PAD.r;
    var ih = CHART_H - PAD.t - PAD.b;
    function x(i) { return PAD.l + (i / (n - 1)) * iw; }
    function y(v) { return PAD.t + (1 - (v - min) / (max - min)) * ih; }

    function points(field) {
      return asc.map(function (d, i) {
        var value = finiteNumber(d[field]);
        return x(i).toFixed(1) + ',' + y(value == null ? 0 : value).toFixed(1);
      }).join(' ');
    }
    var hasIndividual = asc.some(function (d) { return finiteNumber(d.ind_net) != null; });

    var svg = '<svg class="ff-svg" viewBox="0 0 ' + CHART_W + ' ' + CHART_H + '" role="img" aria-label="외국인 기관 순매매량 추이">';
    svg += '<line class="ff-grid" x1="' + PAD.l + '" y1="' + y(max).toFixed(1) + '" x2="' + (CHART_W - PAD.r) + '" y2="' + y(max).toFixed(1) + '"/>';
    svg += '<line class="ff-grid" x1="' + PAD.l + '" y1="' + y(min).toFixed(1) + '" x2="' + (CHART_W - PAD.r) + '" y2="' + y(min).toFixed(1) + '"/>';
    svg += '<line class="ff-zero" x1="' + PAD.l + '" y1="' + y(0).toFixed(1) + '" x2="' + (CHART_W - PAD.r) + '" y2="' + y(0).toFixed(1) + '"/>';
    svg += '<text class="ff-axis" x="' + (PAD.l - 6) + '" y="' + (y(max) + 4).toFixed(1) + '" text-anchor="end">' + fmtCompact(max) + '</text>';
    svg += '<text class="ff-axis" x="' + (PAD.l - 6) + '" y="' + (y(0) + 4).toFixed(1) + '" text-anchor="end">0</text>';
    svg += '<text class="ff-axis" x="' + (PAD.l - 6) + '" y="' + (y(min) + 4).toFixed(1) + '" text-anchor="end">' + fmtCompact(min) + '</text>';
    svg += xAxisLabels(asc, x, CHART_H - 8);
    if (hasIndividual) svg += '<polyline class="ff-line-ind" points="' + points('ind_net') + '"/>';
    svg += '<polyline class="ff-line-foreign" points="' + points('foreign_net') + '"/>';
    svg += '<polyline class="ff-line-inst" points="' + points('inst_net') + '"/>';
    svg += hoverMarkup(CHART_H, ['ind', 'foreign', 'inst']);
    svg += '</svg>';

    return '<div class="ff-chart ff-chart-net">' + svg
      + '<div class="ff-tt" hidden></div>'
      + '<div class="ff-legend">'
      + '<span class="ff-legend-item"><i class="ff-dot ff-dot-ind"></i>개인</span>'
      + '<span class="ff-legend-item"><i class="ff-dot ff-dot-foreign"></i>외국인</span>'
      + '<span class="ff-legend-item"><i class="ff-dot ff-dot-inst"></i>기관</span>'
      + '</div></div>';
  }

  // 외국인 보유율 미니차트
  // 2026-07-20: foreign_ratio가 전부 null인 경우(ka10008 소스 일시 장애 등)
  // last.toFixed()에서 TypeError가 나서 위젯 전체(수급 표까지)가 "불러오지 못했어요"로
  // 죽는 버그 발견(fetch 자체는 200으로 성공했는데 렌더링 중 예외가 나서 Promise.all
  // catch로 흡수됨) - 데이터가 아예 없을 땐 차트를 그리지 않고 안내문구만 보여준다.
  function buildRatioChart(daily) {
    var asc = daily.slice().reverse();
    var n = asc.length;
    if (n < 2) return '';
    if (!asc.some(function (d) { return d.foreign_ratio != null; })) {
      return '<div class="ff-chart-empty">외국인 보유율 데이터를 일시적으로 가져오지 못했어요.</div>';
    }

    var dom = ratioDomain(asc);
    var min = dom.min;
    var max = dom.max;

    var iw = CHART_W - PAD.l - PAD.r;
    var ih = FOREIGN_RATIO_H - PAD.t - PAD.b;
    function x(i) { return PAD.l + (i / (n - 1)) * iw; }
    function y(v) { return PAD.t + (1 - (v - min) / (max - min)) * ih; }

    // 값이 없는 날은 0%로 잇지 않고 선을 끊는다(앞뒤 실측 구간만 각각 그린다).
    var segments = [], open = null, missing = false;
    asc.forEach(function (d, i) {
      var v = finiteNumber(d.foreign_ratio);
      if (v == null) { open = null; missing = true; return; }
      if (!open) { open = []; segments.push(open); }
      open.push(x(i).toFixed(1) + ',' + y(v).toFixed(1));
    });

    var svg = '<svg class="ff-svg" viewBox="0 0 ' + CHART_W + ' ' + FOREIGN_RATIO_H + '" role="img" aria-label="외국인 보유율 추이">';
    svg += '<line class="ff-grid" x1="' + PAD.l + '" y1="' + y(max).toFixed(1) + '" x2="' + (CHART_W - PAD.r) + '" y2="' + y(max).toFixed(1) + '"/>';
    svg += '<line class="ff-grid" x1="' + PAD.l + '" y1="' + y(min).toFixed(1) + '" x2="' + (CHART_W - PAD.r) + '" y2="' + y(min).toFixed(1) + '"/>';
    svg += '<text class="ff-axis" x="' + (PAD.l - 6) + '" y="' + (y(max) + 4).toFixed(1) + '" text-anchor="end">' + max.toFixed(1) + '%</text>';
    svg += '<text class="ff-axis" x="' + (PAD.l - 6) + '" y="' + (y(min) + 4).toFixed(1) + '" text-anchor="end">' + min.toFixed(1) + '%</text>';
    svg += xAxisLabels(asc, x, FOREIGN_RATIO_H - 8);
    segments.forEach(function (seg) {
      svg += '<polyline class="ff-line-ratio" points="' + (seg.length > 1 ? seg : seg.concat(seg)).join(' ') + '"/>';
    });
    svg += hoverMarkup(FOREIGN_RATIO_H, ['ratio']);
    svg += '</svg>';

    // 전체가 null은 아니어도(위 가드 통과) 가장 최근 날짜 하나만 null인 예외적인 경우를
    // 대비해 last도 개별적으로 null 방어(뒤에서부터 가장 최근 실측치를 찾는다).
    var last = null;
    for (var li = n - 1; li >= 0; li--) {
      if (asc[li].foreign_ratio != null) { last = asc[li].foreign_ratio; break; }
    }
    return '<div class="ff-chart ff-chart-ratio">' + svg
      + '<div class="ff-tt" hidden></div>'
      + '<div class="ff-legend"><span class="ff-legend-item"><i class="ff-dot ff-dot-ratio"></i>보유율 (현재 ' + (last == null ? '-' : last.toFixed(2) + '%') + ')</span>'
      + (missing ? '<span class="ff-legend-item">빈 구간은 자료 없음</span>' : '') + '</div>'
      + '</div>';
  }

  // ---- 호버 툴팁 (세로 가이드선 + 시리즈별 점 + 날짜/수치) ----

  function hoverMarkup(h, seriesKeys) {
    var out = '<line class="ff-hover-line" x1="0" x2="0" y1="' + PAD.t + '" y2="' + (h - PAD.b) + '" visibility="hidden"/>';
    seriesKeys.forEach(function (key) {
      out += '<circle class="ff-hover-dot ff-hover-dot-' + key + '" r="4" visibility="hidden"/>';
    });
    return out;
  }

  function wireChartHover(chartEl, daily, type) {
    if (!chartEl) return;
    var svg = chartEl.querySelector('svg.ff-svg');
    var tt = chartEl.querySelector('.ff-tt');
    var line = chartEl.querySelector('.ff-hover-line');
    if (!svg || !tt || !line) return;

    var asc = daily.slice().reverse();
    var n = asc.length;
    if (n < 2) return;

    // 'net'/'ratio' 둘만 이 함수를 쓴다(RSI는 별도 로직) - ratio 차트 높이를
    // FOREIGN_RATIO_H로 올렸으니 호버 좌표 계산도 같이 맞춘다(안 맞추면 툴팁 위치가 어긋남).
    var H = type === 'net' ? CHART_H : FOREIGN_RATIO_H;
    var iw = CHART_W - PAD.l - PAD.r;
    var ih = H - PAD.t - PAD.b;
    var dom = type === 'net' ? netDomain(asc) : ratioDomain(asc);

    function xAt(i) { return PAD.l + (i / (n - 1)) * iw; }
    function yAt(v) { return PAD.t + (1 - (v - dom.min) / (dom.max - dom.min)) * ih; }

    var dots = {};
    ['foreign', 'inst', 'ind', 'ratio'].forEach(function (key) {
      var el = chartEl.querySelector('.ff-hover-dot-' + key);
      if (el) dots[key] = el;
    });

    // 2026-08-21 코드 감사: mousemove마다 getBoundingClientRect()를 2번씩 강제로 읽어
    // 매번 동기 리플로우를 유발했다 - 차트 폭은 CHART_W 고정값 기반 변환이라, 호버 시작
    // (mouseenter/최초 클릭) 시점에 한 번만 읽어 캐시하고 재사용한다.
    var hoverRect = null, hoverChartRect = null;
    function refreshHoverRects() {
      hoverRect = svg.getBoundingClientRect();
      hoverChartRect = chartEl.getBoundingClientRect();
    }

    function show(evt) {
      var rect = hoverRect || svg.getBoundingClientRect();
      if (!rect.width) return;
      var vx = (evt.clientX - rect.left) / rect.width * CHART_W;
      var i = Math.round((vx - PAD.l) / iw * (n - 1));
      if (i < 0) i = 0;
      if (i > n - 1) i = n - 1;
      var d = asc[i];
      var X = xAt(i);

      line.setAttribute('x1', X);
      line.setAttribute('x2', X);
      line.setAttribute('visibility', 'visible');

      if (type === 'net') {
        if (dots.foreign) {
          dots.foreign.setAttribute('cx', X);
          dots.foreign.setAttribute('cy', yAt(d.foreign_net));
          dots.foreign.setAttribute('visibility', 'visible');
        }
        if (dots.inst) {
          dots.inst.setAttribute('cx', X);
          dots.inst.setAttribute('cy', yAt(d.inst_net));
          dots.inst.setAttribute('visibility', 'visible');
        }
        if (dots.ind) {
          var individual = finiteNumber(d.ind_net);
          if (individual == null) {
            dots.ind.setAttribute('visibility', 'hidden');
          } else {
            dots.ind.setAttribute('cx', X);
            dots.ind.setAttribute('cy', yAt(individual));
            dots.ind.setAttribute('visibility', 'visible');
          }
        }
        tt.innerHTML = '<div class="ff-tt-date">' + escapeHtml(d.date) + '</div>'
          + '<div class="ff-tt-row"><i class="ff-dot ff-dot-ind"></i>개인 <b class="' + signClass(d.ind_net) + '">' + fmtShares(d.ind_net) + '</b></div>'
          + '<div class="ff-tt-row"><i class="ff-dot ff-dot-foreign"></i>외국인 <b class="' + signClass(d.foreign_net) + '">' + fmtShares(d.foreign_net) + '</b></div>'
          + '<div class="ff-tt-row"><i class="ff-dot ff-dot-inst"></i>기관 <b class="' + signClass(d.inst_net) + '">' + fmtShares(d.inst_net) + '</b></div>'
          + '<div class="ff-tt-row ff-tt-sub">종가 ' + Number(d.close).toLocaleString() + ' (' + (d.change_pct >= 0 ? '+' : '') + d.change_pct.toFixed(2) + '%)</div>';
      } else {
        var ratio = finiteNumber(d.foreign_ratio), held = finiteNumber(d.foreign_shares);
        if (dots.ratio) {
          if (ratio == null) {
            dots.ratio.setAttribute('visibility', 'hidden');
          } else {
            dots.ratio.setAttribute('cx', X);
            dots.ratio.setAttribute('cy', yAt(ratio));
            dots.ratio.setAttribute('visibility', 'visible');
          }
        }
        tt.innerHTML = '<div class="ff-tt-date">' + escapeHtml(d.date) + '</div>'
          + '<div class="ff-tt-row"><i class="ff-dot ff-dot-ratio"></i>보유율 <b>' + (ratio == null ? '자료 없음' : ratio.toFixed(2) + '%') + '</b></div>'
          + (held == null ? '' : '<div class="ff-tt-row ff-tt-sub">보유주수 ' + held.toLocaleString() + '주</div>');
      }
      tt.hidden = false;

      // 툴팁 픽셀 위치: 가이드선 오른쪽에 붙이되, 오른쪽 끝에선 왼쪽으로 뒤집는다
      var chartRect = hoverChartRect || chartEl.getBoundingClientRect();
      var lineLeft = (rect.left - chartRect.left) + (X / CHART_W) * rect.width;
      var ttW = tt.offsetWidth || 150;
      var left = lineLeft + 10;
      if (left + ttW > chartRect.width - 4) left = lineLeft - ttW - 10;
      tt.style.left = Math.max(left, 4) + 'px';
      tt.style.top = ((rect.top - chartRect.top) + 8) + 'px';
    }

    function hide() {
      tt.hidden = true;
      line.setAttribute('visibility', 'hidden');
      Object.keys(dots).forEach(function (k) { dots[k].setAttribute('visibility', 'hidden'); });
    }

    // 2026-08-21 코드 감사: rAF/쓰로틀 없이 mousemove에 직접 바인딩돼 있어, 마우스가
    // 빠르게 움직이면(초당 수십 회) 매번 동기 리플로우가 발생했다 - requestAnimationFrame으로
    // 좌표 갱신을 프레임당 최대 1회로 코얼레싱한다.
    var hoverRafPending = false, hoverLastEvt = null;
    function onHoverMove(evt) {
      hoverLastEvt = evt;
      if (hoverRafPending) return;
      hoverRafPending = true;
      requestAnimationFrame(function () {
        hoverRafPending = false;
        show(hoverLastEvt);
      });
    }

    svg.addEventListener('mouseenter', refreshHoverRects);
    svg.addEventListener('mousemove', onHoverMove);
    svg.addEventListener('mouseleave', hide);
    svg.addEventListener('click', function (evt) { refreshHoverRects(); show(evt); }); // 모바일 탭 대응
  }

  // x축 날짜 레이블: 처음/중간/끝 3개
  function xAxisLabels(asc, x, textY) {
    var idxs = [0, Math.floor((asc.length - 1) / 2), asc.length - 1];
    var out = '';
    idxs.forEach(function (i, k) {
      var anchor = k === 0 ? 'start' : (k === 2 ? 'end' : 'middle');
      out += '<text class="ff-axis" x="' + x(i).toFixed(1) + '" y="' + textY + '" text-anchor="' + anchor + '">'
        + shortDate(asc[i].date) + '</text>';
    });
    return out;
  }

  function shortDate(iso) {
    // "2026-07-10" -> "07/10"
    return iso.slice(5, 7) + '/' + iso.slice(8, 10);
  }

  // RSI 차트는 chartData.daily(최대 500영업일, 약 2년치)를 그대로 쓰기 때문에 순매매/보유율
  // 차트(40일 안팎)용 shortDate(MM/DD, 연도 생략)를 그대로 쓰면 다른 해의 같은 날짜가 뒤섞여
  // 보인다 - 연도 2자리를 포함한 별도 포맷을 쓴다.
  function shortDateWithYear(iso) {
    // "2026-07-10" -> "26/07/10"
    return iso.slice(2, 4) + '/' + iso.slice(5, 7) + '/' + iso.slice(8, 10);
  }

  function rsiAxisLabels(pts, x, textY) {
    var idxs = [0, Math.floor((pts.length - 1) / 2), pts.length - 1];
    var out = '';
    idxs.forEach(function (i, k) {
      var anchor = k === 0 ? 'start' : (k === 2 ? 'end' : 'middle');
      out += '<text class="ff-axis" x="' + x(i).toFixed(1) + '" y="' + textY + '" text-anchor="' + anchor + '">'
        + shortDateWithYear(pts[i].date) + '</text>';
    });
    return out;
  }

  function rsiDateLabelsHtml(pts, x) {
    return [0, Math.floor((pts.length - 1) / 2), pts.length - 1].map(function (i, k) {
      var anchor = k === 0 ? 'is-start' : (k === 2 ? 'is-end' : 'is-middle');
      return '<span class="ff-rsi-x ' + anchor + '" style="left:' + (x(i) / CHART_W * 100).toFixed(2) + '%">' + shortDateWithYear(pts[i].date) + '</span>';
    }).join('');
  }

  // ---- 포맷터 ----

  function signClass(v) {
    var n = finiteNumber(v);
    if (n == null) return 'ff-flat';
    if (n > 0) return 'ff-buy';
    if (n < 0) return 'ff-sell';
    return 'ff-flat';
  }

  function fmtShares(v) {
    var n = finiteNumber(v);
    if (n == null) return '-';
    var sign = n > 0 ? '+' : '';
    return sign + Math.round(n).toLocaleString();
  }

  // 축 레이블용 축약: 12,880,455 -> "+1,288만"
  function fmtCompact(v) {
    var abs = Math.abs(v);
    var sign = v > 0 ? '+' : v < 0 ? '-' : '';
    if (abs >= 1e8) return sign + (abs / 1e8).toFixed(1) + '억';
    if (abs >= 1e4) return sign + Math.round(abs / 1e4).toLocaleString() + '만';
    return sign + Math.round(abs).toLocaleString();
  }

  function fmtKrw(v) {
    var n = finiteNumber(v);
    if (n == null) return '-';
    var abs = Math.abs(n);
    var sign = n > 0 ? '+' : n < 0 ? '-' : '';
    if (abs >= 1e12) return sign + (abs / 1e12).toFixed(2) + '조원';
    if (abs >= 1e8) return sign + Math.round(abs / 1e8).toLocaleString() + '억원';
    if (abs >= 1e4) return sign + Math.round(abs / 1e4).toLocaleString() + '만원';
    return sign + Math.round(abs).toLocaleString() + '원';
  }

  function escapeHtml(s) { return global.NineUI.escapeHtml(s); }
  function escapeAttr(s) { return escapeHtml(s); }

  var ForeignFlow = {
    init: init,
    fetchFlow: fetchFlow,
    search: search,
    // fetchJson을 네임스페이스 경유로 호출(loadSignalData)해서 테스트 페이지가 fetchFlow처럼
    // ForeignFlow.fetchJson을 몽키패치해 mock 데이터로 검증할 수 있게 한다(js/invest-signal.js와
    // 동일한 관례).
    fetchJson: fetchJson,
    // 2026-09-15: MY 매물대가 종목분석과 같은 일봉(VM /flow-chart 우선, GAS 폴백, 5분 캐시)을 쓰도록 공개.
    fetchFlowChart: fetchFlowChart,
    buildVolumeProfileSummary: buildVolumeProfileSummary,
    renderVolumeProfileHtml: renderVolumeProfileHtml,
    ensureVolumeProfileAnalysis: ensureVpAnalysis,
    fetchNewsMomentum: fetchNewsMomentum,
    renderNewsMomentum: function (box, data, name) { box.innerHTML = momentumCloudHtml(data, name); wireMomentumCloud(box, data); },
    // js/stock-news.js "종목분석 요약" 패널 전용 경량 API(위 정의부 주석 참고) - #foreign-flow
    // 마운트 없이도(즉 이 스크립트를 로드만 해도) 호출 가능.
    fetchAnalysisSummary: fetchAnalysisSummary,
    // 지지/저항선 라벨 충돌 회피(2026-09-01) - 캔버스에 그려지는 축 라벨은 DOM으로
    // 검증할 수 없어, 가짜 series를 넘겨 어떤 선이 라벨을 갖는지 계약만 확인한다.
    addLevelLines: addLevelLines
  };
  global.ForeignFlow = ForeignFlow;

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})(window);


