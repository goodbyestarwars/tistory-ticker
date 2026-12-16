/**
 * 9Pay 공통 내비게이션.
 * 1차 메뉴와 고정형 2차 메뉴를 분리하고, 현재 페이지의 두 단계 메뉴를 함께 활성화한다.
 */
(function () {
  'use strict';

  var NAV_ALL = [
    { href: '/', label: '홈' },
    {
      label: '시장',
      children: [
        // 2026-12-02 사용자 지시 순서: 증시온도 / 주요 뉴스 / 마켓브리핑 / 마켓 대동여지도 / 시장지표.
        { href: '/page/market-temp', label: '증시온도' },
        // 주요 뉴스 실제 페이지는 /pages/(복수형)로 만들어져 있다. 티스토리는 둘 다 쓰이고 있고
        // (마켓·종목 메뉴에 /page/와 /pages/가 섞여 있다), skin-main.js의 로더는 두 형태를
        // 모두 잡지만 메뉴 링크는 하나뿐이라 실제 주소를 써야 404가 안 난다.
        { href: '/pages/main-news', label: '주요 뉴스' },
        { href: '/category/마켓 브리핑', label: '시장 이야기' },  // 2026-12-10 사용자 지시: 표시명 '마켓브리핑' → '시장 이야기'(티스토리 카테고리·주소는 그대로)
        // 2026-11-21 사용자 지시: 마켓 대동여지도를 종목에서 시장 메뉴로 옮김(URL·접근 정책 불변).
        { href: '/page/market-temp?view=map', label: '대동여지도' },  // 2026-12-10 사용자 지시: '마켓 대동여지도' → '대동여지도'
        // 2026-09-06: '글로벌 시장지표'·'국내시장지표' 두 칸을 한 칸으로 합쳤다. 두 지면이
        // 코스피·코스닥을 각각 들고 있어 중복이었고, 이제 한 지면에서 버튼으로 오간다
        // (js/skin-main.js loadMarketIndicatorTabs). 옛 주소도 그대로 열린다.
        { href: '/pages/kospi-futures', publicHref: '/pages/kospi-futures?tab=crypto', label: '시장지표' }
      ]
    },
    // 2026-09-04: '종목검색'(차트검색·전략검색 2개)을 '종목'으로 합치고, 1차 메뉴를
    // 7개에서 6개로 줄였다. 이름만으로 '종목'과 '종목검색'이 구분되지 않았고
    // (차트검색이 왜 '종목'이 아닌지 설명하기 어렵다) 하위 2개짜리가 1차 한 칸을
    // 쓰고 있었다. 1차 메뉴는 모바일에서 가로 스크롤이라 칸 수가 곧 사용성이다.
    //
    // 종목 상세는 공통 검색에서 연다. 별도 작업 화면 메뉴를 추가하지 않는다.
    {
      label: '종목',
      children: [
        { href: '/page/market-temp?view=stocks', label: '국내 주요종목' },
        { href: '/page/foreign-flow', label: '종목분석' },
        { href: '/page/pattern-scan', label: '검색기' },
        { href: '/page/strategy-search', label: '전략검색' },
        // 2026-12-17 사용자 지시: 코스피·나스닥·S&P500 등락률 한 화면 비교
        { href: '/page/stock-search?tool=index-compare', label: '지수 비교' }
      ]
    },
    {
      label: '투자도구',
      children: [
        { href: '/page/stock-search?tool=independent-chart', label: '독립 차트' },
        { href: '#averaging-calculator', label: '물타기 계산기', tool: 'averaging' },
        { href: '#nasdaq-fx-calculator', label: '미국주식 환율 계산기', tool: 'nasdaqFx' }
      ]
    },
    { href: '/page/stock-calendar', label: '캘린더' },
    { href: '/guestbook', label: '대화방' },
    { href: '/page/watchlist', label: 'MY' },
  ];
  // Tistory-native 글쓰기/블로그 관리 표시 전용. 사이트 권한은 NineAccess의 Google 서버 판정을 쓴다.
  function isBlogAdmin() {
    try {
      var c = window.T && window.T.config;
      return !!(c && c.IS_LOGIN && c.ROLE && c.ROLE !== 'guest');
    } catch (e) { return false; }
  }
  window.__isBlogAdmin = isBlogAdmin;
  // end:true = PC(721px 이상)에서 메뉴바 오른쪽 끝에 붙인다(2026-10-11 요청: MY 옆이 아니라 오른쪽 끝). 모바일은 가로 스크롤 줄의 맨 끝 그대로.
  // 2026-11-28 사용자 지시: 관리자 도구를 '관리자' 한 묶음(메뉴바 오른쪽 끝)으로 모은다.
  // 각 항목의 표시는 그대로 NineAccess 서버 판정을 따른다(계좌관리=autotrader, 트레이딩 도구=kis,
  // 화면 설정·시스템 상태=@admin). KIS 실제 접근은 서버 게이트웨이의 Google 관리자 세션이 따로 확인한다.
  NAV_ALL.push({
    label: '관리자', end: true,
    children: [
      { href: '/page/auto-trader', label: '계좌관리' },
      { href: 'https://goodbyestar.cloud/kis-tool/', label: '트레이딩 도구' },
      { href: '#access-settings', label: '화면 설정' },
      // 데이터 원천 동기화·예약 작업·서버 가비지 점검(js/system-health.js). 같은 관리자 페이지의 view로 연다.
      { href: '/page/auto-trader?view=system-health', label: '시스템 상태' },
      // 2026-12-02 검증 중인 가설을 매일 다시 계산해 보는 관리자 연구 화면(js/lab-data.js). 주문과 무관.
      { href: '/page/auto-trader?view=lab-data', label: '시험 데이터' }
    ]
  });

  /* 2026-11-11 화면 접근 정책: 보이는 메뉴는 NineAccess(서버 정책)로 거른다. 판정 전·장애 시에는 공개 4개만.
     NineAccess가 아직 로드되지 않았을 때도 같은 4개 주소만 허용한다(fail-closed). */
  var PUBLIC_HREFS = ['/', '/guestbook', '/page/stock-calendar', '/category/마켓 브리핑', '/pages/main-news'];
  function menuAllows(href) {
    if (window.NineAccess) return (window.NineAccess.menuAllowsHref || window.NineAccess.allowsHref)(href); // 캐시된 옛 게이트와 섞여도 동작
    return PUBLIC_HREFS.indexOf(href) >= 0;
  }
  // 이야기 시리즈(주식·채권 이야기 등)는 모든 페이지 푸터의 .site-footer-learn 카드 영역이다. 그 자리로 이동한다.
  function scrollToStories() {
    var t = document.querySelector('.site-footer-learn');
    if (t && t.scrollIntoView) t.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
  if (location.hash === '#story-series') setTimeout(scrollToStories, 1200);
  var NAV_ITEMS = [];
  function refreshNav() {
    NAV_ITEMS = [];
    NAV_ALL.forEach(function (item) {
      if (!item.children) { if (menuAllows(item.href)) NAV_ITEMS.push(item); return; }
      var kids = item.children.map(function (child) {
        if (menuAllows(child.href)) return child;
        if (child.publicHref && menuAllows(child.publicHref)) return Object.assign({}, child, { href: child.publicHref });
        return null;
      }).filter(Boolean);
      if (kids.length) NAV_ITEMS.push(Object.assign({}, item, { children: kids }));
    });
  }
  refreshNav();


  // 기존 직접 링크는 유지한다. 상단 메뉴에서는 숨기지만 북마크·검색 결과가
  // 사용하는 페이지 주소를 바꾸지 않아 기존 진입 경로가 끊기지 않게 한다.
  var LEGACY_PAGE_URLS = ['/page/foreign-flow', '/page/stock-search'];

  // 2026-10-03 사용자 요청(참고 이미지: 호버하면 아래로 둥근 카드가 펼쳐지고 항목마다 둥근 아이콘 타일):
  // PC(721px 이상)에서는 2차 메뉴 줄 대신 1차 메뉴 아래에 하위 메뉴 카드(.nav-dropdown)를 띄운다.
  // 모바일은 예전처럼 2차 메뉴 줄을 쓴다(카드는 CSS로 숨긴다).
  // 2026-10-23 아이콘 정비: Lucide(ISC, legal/opensource-license.html) 24x24 격자로 통일하고 항목 뜻에 맞췄다.
  // 2026-12-02 사용자 지시("선명하고 확실한 것으로"): 선 1.75→2, 핵심 면을 옅게 채운 두 톤으로 바꿔
  // 작은 크기에서도 모양이 한눈에 구분되게 했다(같은 격자·같은 키·같은 매핑, 경로만 교체).
  var NAV_FILL = ' fill="currentColor" fill-opacity=".22" stroke="none"';
  var NAV_ICON_PATHS = {
    // 마켓브리핑: 철한 노트(책등 채움)
    briefing: '<path d="M4 4a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v16a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2Z"/><path d="M4 4a2 2 0 0 1 2-2h2v20H6a2 2 0 0 1-2-2Z"' + NAV_FILL + '/><path d="M8 2v20"/><path d="M12 7h4"/><path d="M12 11h4"/><path d="M12 15h2"/>',
    // 주요 뉴스: 신문(머리기사 칸 채움)
    news: '<path d="M4 22h16a2 2 0 0 0 2-2V4a2 2 0 0 0-2-2H8a2 2 0 0 0-2 2v16a2 2 0 0 1-4 0v-9a2 2 0 0 1 2-2h2"/><rect x="10" y="6" width="8" height="4" rx=".5"' + NAV_FILL + '/><path d="M10 6h8v4h-8z"/><path d="M18 14h-8"/><path d="M15 18h-5"/>',
    // 대동여지도: 접힌 지도(가운데 면 채움) + 위치 점
    map: '<path d="M9 3 3 6v15l6-3 6 3 6-3V3l-6 3Z"/><path d="M9 3v15l6 3V6Z"' + NAV_FILL + '/><path d="M9 3v15"/><path d="M15 6v15"/>',
    // 증시온도: 온도계(구슬·눈금 채움)
    temp: '<path d="M14 4v10.54a4 4 0 1 1-4 0V4a2 2 0 0 1 4 0Z"/><circle cx="12" cy="17.5" r="2.2" fill="currentColor" stroke="none"/><path d="M12 9v6.5"/><path d="M18 5h2"/><path d="M18 9h2"/><path d="M18 13h2"/>',
    // 시장지표: 둥근 계기판(바늘). 2026-12-02 사용자 지적("아이콘 반만 나온다"): 아래가 트인 반원 계기판이
    // 잘린 것처럼 보여 다른 아이콘과 같은 꽉 찬 원 안에 눈금·바늘을 넣었다.
    indicators: '<circle cx="12" cy="12" r="10"' + NAV_FILL + '/><circle cx="12" cy="12" r="10"/><path d="M6.5 12H5"/><path d="M19 12h-1.5"/><path d="M8.1 8.1 7.05 7.05"/><path d="M12 6.5V5"/><path d="m12 13 4.2-4.2"/><circle cx="12" cy="13" r="1.6" fill="currentColor" stroke="none"/><path d="M9 17.5h6"/>',
    // 국내 주요종목: 막대 순위표
    stocks: '<path d="M3 3v16a2 2 0 0 0 2 2h16"/><rect x="7" y="12" width="3" height="6" rx=".5"' + NAV_FILL + '/><rect x="12" y="8" width="3" height="10" rx=".5"' + NAV_FILL + '/><rect x="17" y="4" width="3" height="14" rx=".5"' + NAV_FILL + '/><path d="M7 12h3v6H7z"/><path d="M12 8h3v10h-3z"/><path d="M17 4h3v14h-3z"/>',
    // 종목분석: 돋보기 + 상승선
    analysis: '<circle cx="10.5" cy="10.5" r="7.5"' + NAV_FILL + '/><circle cx="10.5" cy="10.5" r="7.5"/><path d="m21 21-5.2-5.2"/><path d="m6.5 12.5 2.5-2.5 1.8 1.8 3.2-3.3"/>',
    // 검색기: 스캔 틀 + 표적(가운데 채움)
    pattern: '<path d="M3 7V5a2 2 0 0 1 2-2h2"/><path d="M17 3h2a2 2 0 0 1 2 2v2"/><path d="M21 17v2a2 2 0 0 1-2 2h-2"/><path d="M7 21H5a2 2 0 0 1-2-2v-2"/><circle cx="12" cy="12" r="4"' + NAV_FILL + '/><circle cx="12" cy="12" r="4"/><circle cx="12" cy="12" r="1.3" fill="currentColor" stroke="none"/>',
    // 전략검색: 과녁(중심 채움)
    strategy: '<circle cx="12" cy="12" r="10"/><circle cx="12" cy="12" r="6"' + NAV_FILL + '/><circle cx="12" cy="12" r="6"/><circle cx="12" cy="12" r="2.2" fill="currentColor" stroke="none"/>',
    valuation: '<circle cx="12" cy="12" r="10"' + NAV_FILL + '/><circle cx="12" cy="12" r="10"/><path d="M16 8h-6a2 2 0 1 0 0 4h4a2 2 0 1 1 0 4H8"/><path d="M12 18V6"/>',
    // 독립 차트: 선 아래 면 채움
    independentChart: '<path d="M3 3v16a2 2 0 0 0 2 2h16"/><path d="M7 17v-4l3-3 4 4 6-6v9Z"' + NAV_FILL + '/><path d="m7 13 3-3 4 4 6-6"/>',
    // 물타기 계산기: 계산기(화면 채움)
    averaging: '<rect width="16" height="20" x="4" y="2" rx="2"/><rect x="7.5" y="5.5" width="9" height="4" rx=".5"' + NAV_FILL + '/><path d="M7.5 5.5h9v4h-9z"/><path d="M8 14h.01"/><path d="M12 14h.01"/><path d="M16 14h.01"/><path d="M8 18h.01"/><path d="M12 18h.01"/><path d="M16 18h.01"/>',
    // 미국주식 환율 계산기: 달러 동전 + 교환 화살표
    nasdaqFx: '<circle cx="8" cy="8" r="6"' + NAV_FILL + '/><circle cx="8" cy="8" r="6"/><path d="M8 5v6"/><path d="M9.8 6.2H7.3a1.1 1.1 0 0 0 0 2.2h1.4a1.1 1.1 0 0 1 0 2.2H6.2"/><path d="M14 18h7"/><path d="m18 15 3 3-3 3"/><path d="M18 6a4 4 0 0 1 3 4"/>',
    // 계좌관리: 로봇(얼굴 채움)
    autoTrader: '<path d="M12 8V4H8"/><rect width="16" height="12" x="4" y="8" rx="2"' + NAV_FILL + '/><rect width="16" height="12" x="4" y="8" rx="2"/><path d="M2 14h2"/><path d="M20 14h2"/><circle cx="9" cy="14" r="1.2" fill="currentColor" stroke="none"/><circle cx="15" cy="14" r="1.2" fill="currentColor" stroke="none"/>',
    // 트레이딩 도구: 터미널 창
    tradingTool: '<rect x="2" y="4" width="20" height="16" rx="2"' + NAV_FILL + '/><rect x="2" y="4" width="20" height="16" rx="2"/><path d="m6 9 3 3-3 3"/><path d="M12 15h5"/>',
    // 화면 설정: 슬라이더(손잡이 채움)
    settings: '<path d="M4 6h16"/><path d="M4 12h16"/><path d="M4 18h16"/><circle cx="9" cy="6" r="2.2" fill="currentColor" stroke="none"/><circle cx="15" cy="12" r="2.2" fill="currentColor" stroke="none"/><circle cx="7" cy="18" r="2.2" fill="currentColor" stroke="none"/>',
    // 시스템 상태: 하트비트 모니터
    health: '<rect x="2" y="3" width="20" height="18" rx="2"' + NAV_FILL + '/><rect x="2" y="3" width="20" height="18" rx="2"/><path d="M6 12h2.5l2-4 3 8 2-4H18"/>',
    // 시험 데이터: 플라스크
    lab: '<path d="M9 3h6"/><path d="M10 3v6L4.6 18.2A2 2 0 0 0 6.3 21h11.4a2 2 0 0 0 1.7-2.8L14 9V3"' + NAV_FILL + '/><path d="M10 3v6L4.6 18.2A2 2 0 0 0 6.3 21h11.4a2 2 0 0 0 1.7-2.8L14 9V3"/><path d="M7 15h10"/>',
    // 지수 비교: 겹친 두 선
    indexCompare: '<path d="M3 3v16a2 2 0 0 0 2 2h16"/><path d="m7 15 4-5 3 3 6-7"/><path d="m7 18 4-2 3 1 6-4"' + ' stroke-dasharray="2 2"/>',
    dot: '<circle cx="12" cy="12" r="3.5" fill="currentColor" stroke="none"/>'
  };


  // 2026-12-08 사용자 요청("이 메뉴들 아이콘으로 변경, 선택하면 물결 모양으로 파동"): 1차 메뉴를 상단 툴바
  // (알림·글쓰기·설정·로그아웃)와 같은 원형 테두리 라인 아이콘으로 바꾼다. Lucide(ISC) 24x24 격자, 선만 쓴다.
  // 글자(.nav-item-label)는 DOM에 그대로 둔다 - 스크린리더·툴팁·모바일 활성 라벨과 home-mobile-tabs.js가 읽는다.
  var NAV_PRIMARY_ICONS = {
    home: '<path d="M15 21v-8a1 1 0 0 0-1-1h-4a1 1 0 0 0-1 1v8"/><path d="M3 10a2 2 0 0 1 .709-1.528l7-5.999a2 2 0 0 1 2.582 0l7 5.999A2 2 0 0 1 21 10v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
    market: '<path d="M3 3v16a2 2 0 0 0 2 2h16"/><path d="m19 9-5 5-4-4-3 3"/>',
    stocks: '<path d="M9 5v4"/><rect width="4" height="6" x="7" y="9" rx="1"/><path d="M9 15v2"/><path d="M17 3v2"/><rect width="4" height="8" x="15" y="5" rx="1"/><path d="M17 13v3"/><path d="M3 3v16a2 2 0 0 0 2 2h16"/>',
    tools: '<path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z"/>',
    calendar: '<path d="M8 2v4"/><path d="M16 2v4"/><rect width="18" height="18" x="3" y="4" rx="2"/><path d="M3 10h18"/>',
    chat: '<path d="M7.9 20A9 9 0 1 0 4 16.1L2 22Z"/>',
    my: '<path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/>',
    admin: '<path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z"/><path d="m9 12 2 2 4-4"/>'
  };
  // 1차 메뉴 이름 → 아이콘(NAV_ALL 항목 문구는 테스트·다른 화면이 그대로 찾으므로 손대지 않는다).
  var NAV_PRIMARY_ICON_BY_LABEL = { '홈': 'home', '시장': 'market', '종목': 'stocks', '투자도구': 'tools', '캘린더': 'calendar', '대화방': 'chat', 'MY': 'my', '관리자': 'admin' };
  function primaryIconHtml(item) {
    var paths = NAV_PRIMARY_ICONS[NAV_PRIMARY_ICON_BY_LABEL[item.label]];
    if (!paths) return '';
    return '<span class="nav-primary-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor"'
      + ' stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">' + paths + '</svg></span>';
  }
  // 원형 아이콘 메뉴 전용 스타일(PC·모바일·다크). skin.html 고정본을 건드리지 않고 여기서 한 번만 붙인다.
  (function loadNavIconCss() {
    if (document.getElementById('nine-nav-icon-css')) return;
    var link = document.createElement('link');
    link.id = 'nine-nav-icon-css';
    link.rel = 'stylesheet';
    link.href = 'https://goodbyestarwars.github.io/tistory-ticker/css/nav-icon-menu.css?v=20261208-nav-icons1';
    document.head.appendChild(link);
  })();

  // 물결: 누른 메뉴의 원에서 동심원 두 겹이 퍼져 나간다. 줄어든 모션 설정이면 그리지 않는다.
  function navWave(el) {
    if (!el || (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches)) return;
    var old = el.querySelector('.nav-wave');
    if (old) old.remove();
    var wave = document.createElement('span');
    wave.className = 'nav-wave';
    wave.setAttribute('aria-hidden', 'true');
    wave.innerHTML = '<i></i><i></i>';
    el.appendChild(wave);
    setTimeout(function () { if (wave.parentNode) wave.remove(); }, 1100);
  }


  function navIconKey(item) {
    var href = String(item.href || '');
    if (href.indexOf('view=system-health') !== -1) return 'health';
    if (href.indexOf('view=lab-data') !== -1) return 'lab';
    if (href.indexOf('auto-trader') !== -1) return 'autoTrader';
    if (href.indexOf('kis-tool') !== -1) return 'tradingTool';
    if (href === '#access-settings') return 'settings';
    if (href.indexOf('main-news') !== -1) return 'news';
    if (href.indexOf('view=stocks') !== -1) return 'stocks';
    if (href.indexOf('view=map') !== -1) return 'map';
    if (href.indexOf('market-temp') !== -1) return 'temp';
    if (href.indexOf('kospi-futures') !== -1) return 'indicators';
    if (href.indexOf('foreign-flow') !== -1) return 'analysis';
    if (href.indexOf('/dcf') !== -1) return 'valuation';
    if (item.tool === 'averaging') return 'averaging';
    if (item.tool === 'nasdaqFx') return 'nasdaqFx';
    if (item.label === '독립 차트') return 'independentChart';
    if (item.label === '지수 비교') return 'indexCompare';
    if (href.indexOf('pattern-scan') !== -1) return 'pattern';
    if (href.indexOf('strategy-search') !== -1) return 'strategy';
    if (item.label === '시장 이야기' || item.label === '마켓브리핑') return 'briefing';
    return 'dot';
  }

  function dropdownHtml(item) {
    var links = item.children.map(function (child) {
      var active = isActive(child);
      return '<a class="nav-dd-item' + (active ? ' active' : '') + '" href="' + child.href + '" role="menuitem"'
        + (child.tool ? ' data-invest-tool="' + child.tool + '"' : '')
        + (active ? ' aria-current="page"' : '') + '>'
        + '<span class="nav-dd-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">'
        + NAV_ICON_PATHS[navIconKey(child)] + '</svg></span><span class="nav-dd-label">' + child.label + '</span></a>';
    }).join('');
    return '<div class="nav-dropdown"><div class="nav-dd-card" role="menu" aria-label="' + item.label + ' 하위 메뉴">'
      + (NAV_PRIMARY_ICON_BY_LABEL[item.label] ? '<div class="nav-dd-title" aria-hidden="true">' + item.label + '</div>' : '') + links + '</div></div>';
  }

  var SEARCH_HTML = ''
    + '<div class="nav-search-wrap">'
    + '<div class="nav-search-input-wrap">'
    + '<button type="button" class="nav-search-icon" aria-label="검색"><svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><circle cx="11" cy="11" r="6.5"></circle><path d="m16 16 5 5"></path></svg></button>'
    + '<input type="text" id="navSearchInput" class="nav-search-input" placeholder="삼성전자 · NVDA 검색"'
    + ' aria-label="전체 종목 검색" autocomplete="off" />'
    + '</div>'
    // 2026-10-03 사용자 요청("검색창을 이렇게 혁신적으로 키워버리자"): 검색창을 누르면 화면 위쪽에 큰 검색 패널이
    // 펼쳐지고(입력 크게, 닫기 버튼, 바로가기 칩) 자동완성·즐겨찾기·최근 검색이 그 안에 나온다. 평소에는 칩·닫기가 숨는다.
    + '<button type="button" class="nav-search-close" aria-label="검색 닫기"><svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"></path></svg></button>'
    + '<div class="nav-search-chips" aria-label="주요 지수">'
    + '<a href="/page/stock-search?code=INDEX%3AKOSPI">코스피</a>'
    + '<a href="/page/stock-search?code=INDEX%3AKOSDAQ">코스닥</a>'
    + '<a href="/page/stock-search?code=INDEX%3ANASDAQ_INDEX">나스닥</a>'
    + '<a href="/page/stock-search?code=INDEX%3ASP500_INDEX">S&amp;P&amp;500</a>'
    + '<a href="/page/stock-search?code=INDEX%3ADOW_INDEX">다우존스</a>'
    + '<a href="/page/stock-search?code=INDEX%3ASOX">필라델피아 반도체</a>'
    // 2026-11-22 사용자 지시: 가상자산(업비트 KRW 차트) 바로가기 칩. 종목 화면의 CRYPTO:BTC/ETH/USDT 경로를 재사용한다.
    + '<a href="/page/stock-search?code=CRYPTO%3ABTC">비트코인</a>'
    + '<a href="/page/stock-search?code=CRYPTO%3AETH">이더리움</a>'
    + '<a href="/page/stock-search?code=CRYPTO%3AUSDT">테더</a></div>'
    + '<div id="navSearchSuggest" class="nav-search-suggest"></div></div>';

  function wireBigSearch() {
    var input = document.getElementById('navSearchInput');
    var wrap = document.querySelector('.nav-search-wrap');
    if (!input || !wrap || wrap.getAttribute('data-big-wired') === '1') return;
    wrap.setAttribute('data-big-wired', '1');
    var root = document.documentElement;
    var backdrop = null;
    function open() {
      if (root.classList.contains('search-open')) return;
      root.classList.add('search-open');
      if (!backdrop) {
        backdrop = document.createElement('div');
        backdrop.className = 'nav-search-backdrop';
        backdrop.addEventListener('click', close);
        document.body.appendChild(backdrop);
      }
    }
    function close() {
      root.classList.remove('search-open');
      if (backdrop) { backdrop.remove(); backdrop = null; }
      input.blur();
    }
    input.addEventListener('focus', open);
    input.addEventListener('click', open);
    var closeButton = wrap.querySelector('.nav-search-close');
    if (closeButton) closeButton.addEventListener('click', close);
    document.addEventListener('keydown', function (event) { if (event.key === 'Escape') close(); });
  }

  var selectedGroupIndex = -1;

  function currentPath() {
    var path;
    try { path = decodeURIComponent(location.pathname); } catch (err) { path = location.pathname; }
    if (path.length > 1 && path.charAt(path.length - 1) === '/') path = path.slice(0, -1);
    return path || '/';
  }

  function isActive(item) {
    if (!item.href) return false;
    var parts = item.href.split('?');
    if (currentPath() !== parts[0]) return false;
    var query = new URLSearchParams(location.search);
    if (parts[1] === 'tab=crypto') return (query.get('tab') || '').toLowerCase() === 'crypto';
    if (!parts[1]) return query.get('view') !== 'stocks' && query.get('view') !== 'map' && query.get('view') !== 'auto' && query.get('view') !== 'system-health' && query.get('view') !== 'lab-data';
    if (parts[1].indexOf('view=system-health') === 0) return query.get('view') === 'system-health';
    if (parts[1].indexOf('view=lab-data') === 0) return query.get('view') === 'lab-data';
    if (parts[1].indexOf('view=auto') === 0) return query.get('view') === 'auto';
    if (parts[1].indexOf('tool=independent-chart') === 0) return query.get('tool') === 'independent-chart';
    if (parts[1].indexOf('tool=index-compare') === 0) return query.get('tool') === 'index-compare';
    if (parts[1].indexOf('view=map') === 0) return query.get('view') === 'map';
    if (parts[1].indexOf('view=stocks') === 0) {
      return query.get('view') === 'stocks' && (parts[1].indexOf('panel=heatmap') === -1 || query.get('panel') === 'heatmap');
    }
    return query.get('market') === 'us';
  }

  function groupIsActive(item) {
    return Boolean(item.children && item.children.some(isActive));
  }

  function activeGroupIndex() {
    for (var i = 0; i < NAV_ITEMS.length; i++) {
      if (groupIsActive(NAV_ITEMS[i])) return i;
    }
    return -1;
  }

  function primaryHtml(item, index) {
    var current = item.children ? groupIsActive(item) : isActive(item);
    var selected = item.children && index === selectedGroupIndex;
    var expanded = selected && !(window.matchMedia && window.matchMedia('(min-width: 721px)').matches);
    var cls = 'nav-item nav-primary-item' + (current || selected ? ' nav-item-active' : '') + (item.end ? ' nav-item-end' : '');
    var icon = primaryIconHtml(item);
    if (icon) cls += ' nav-icon-item';
    var tip = icon ? ' aria-label="' + item.label + '" data-nav-tip="' + item.label + '"' : '';
    if (!item.children) {
      return '<a class="' + cls + '" href="' + item.href + '"' + tip
        + (current ? ' aria-current="page"' : '') + '>'
        + icon + '<span class="nav-item-label">' + item.label + '</span></a>';
    }
    return '<div class="nav-group"><button type="button" class="' + cls + ' nav-group-trigger" data-group-index="' + index + '"' + tip
      + ' aria-expanded="' + String(expanded) + '" aria-controls="nav-secondary-row" aria-haspopup="true">'
      + icon + '<span class="nav-item-label">' + item.label + '</span></button>' + dropdownHtml(item) + '</div>';
  }

  function secondaryHtml() {
    var group = NAV_ITEMS[selectedGroupIndex];
    if (!group || !group.children) return '';
    var items = group.children.map(function (child, index) {
      var active = isActive(child);
      return (index ? '<span class="nav-secondary-separator" aria-hidden="true">|</span>' : '')
        + '<a class="nav-secondary-item' + (active ? ' active' : '') + '" href="' + child.href + '"'
        + (child.tool ? ' data-invest-tool="' + child.tool + '"' : '')
        + (active ? ' aria-current="page"' : '') + '>' + child.label + '</a>';
    }).join('');
    return '<div class="nav-secondary-row" id="nav-secondary-row" aria-label="' + group.label + ' 2차 메뉴">'
      + '<div class="nav-secondary-inner">' + items + '</div></div>';
  }

  function syncSecondaryHeight(open) {
    document.documentElement.classList.toggle('nav-secondary-open', open);
  }

  function renderMenu(mount) {
    var primary = '', end = '';
    NAV_ITEMS.forEach(function (item, index) {
      if (item.end) end += primaryHtml(item, index);
      else primary += primaryHtml(item, index);
    });
    if (end) primary += '<div class="nav-end-group">' + end + '</div>';
    var secondary = secondaryHtml();
    mount.classList.add('nav-icon-menu');
    mount.innerHTML = '<div class="nav-primary-row">' + primary + '</div>' + secondary;
    syncSecondaryHeight(Boolean(secondary));
  }

  /* 2026-09-04: 모바일 하단 탭바(홈·시장·종목·MY·더보기)를 걷어냈다.
     2026-09-03에 상단 메뉴와 중복이라 상단을 감췄더니 "모바일인데 메뉴가 사라졌다"는
     판단을 받았다. 이 사이트는 1차 7개·2차까지 12개 목적지라 5칸 탭바에 안 들어가고,
     못 담은 항목이 더보기 시트로 밀려 오히려 길찾기가 어려워졌다. 가로 스크롤되는
     상단 2단 메뉴 하나로 되돌린다(style.css의 720px 구간에서 상단을 다시 켠다).
     탭바와 함께 있던 "현재 탭 다시 탭 = 맨 위로"도 사라졌다 - 되살리려면 본문을
     가리지 않는 형태로 따로 설계한다(style.css .scroll-top-btn 주석 참고). */

  function closeDropdowns(mount) {
    mount.querySelectorAll('.nav-group.is-open').forEach(function (group) {
      group.classList.remove('is-open');
      var button = group.querySelector('.nav-group-trigger');
      if (button) button.setAttribute('aria-expanded', 'false');
    });
  }

  function openDropdown(mount, group) {
    if (!group) return;
    closeDropdowns(mount);
    group.classList.add('is-open');
    var button = group.querySelector('.nav-group-trigger');
    if (button) button.setAttribute('aria-expanded', 'true');
  }

  function wireNavigation(mount) {
    // 누르는 순간 물결을 시작한다(링크 이동 전에 보이도록 click이 아니라 pointerdown). 키보드는 click(detail 0)에서.
    mount.addEventListener('pointerdown', function (event) {
      if (event.button) return;
      navWave(event.target.closest ? event.target.closest('.nav-icon-item') : null);
    });
    mount.addEventListener('click', function (event) {
      if (event.detail === 0) navWave(event.target.closest ? event.target.closest('.nav-icon-item') : null);
    });
    document.addEventListener('click', function (event) {
      if (!event.target.closest || !event.target.closest('.nav-group')) closeDropdowns(mount);
    });
    document.addEventListener('keydown', function (event) {
      if (event.key === 'Escape') {
        closeDropdowns(mount);
        var focused = mount.querySelector('.nav-group-trigger:focus');
        if (focused) focused.blur();
      }
    });
    mount.addEventListener('pointerover', function (event) {
      if (!window.matchMedia || !window.matchMedia('(min-width: 721px)').matches) return;
      var group = event.target.closest ? event.target.closest('.nav-group') : null;
      if (group && !group.contains(event.relatedTarget)) openDropdown(mount, group);
    });
    mount.addEventListener('pointerout', function (event) {
      if (!window.matchMedia || !window.matchMedia('(min-width: 721px)').matches) return;
      var group = event.target.closest ? event.target.closest('.nav-group') : null;
      if (group && !group.contains(event.relatedTarget) && !group.contains(document.activeElement)) closeDropdowns(mount);
    });
    mount.addEventListener('focusin', function (event) {
      if (!window.matchMedia || !window.matchMedia('(min-width: 721px)').matches) return;
      var group = event.target.closest ? event.target.closest('.nav-group') : null;
      if (group) openDropdown(mount, group);
    });
    mount.addEventListener('focusout', function (event) {
      if (!window.matchMedia || !window.matchMedia('(min-width: 721px)').matches) return;
      var group = event.target.closest ? event.target.closest('.nav-group') : null;
      if (group && !group.contains(event.relatedTarget)) closeDropdowns(mount);
    });
    mount.addEventListener('click', function (event) {
      var storyLink = event.target.closest ? event.target.closest('a[href="#story-series"]') : null;
      if (storyLink) { event.preventDefault(); scrollToStories(); closeDropdowns(mount); return; }
      var settingsLink = event.target.closest ? event.target.closest('a[href="#access-settings"]') : null;
      if (settingsLink) { event.preventDefault(); openAccessSettings(); return; }
      var toolLink = event.target.closest ? event.target.closest('[data-invest-tool]') : null;
      if (toolLink) {
        event.preventDefault();
        openInvestmentTool(toolLink.getAttribute('data-invest-tool'));
        closeDropdowns(mount);
        return;
      }
      var trigger = event.target.closest ? event.target.closest('.nav-group-trigger') : null;
      if (!trigger) return;
      // PC: 하위 메뉴 카드는 JS의 단일 is-open 상태로만 연다.
      if (window.matchMedia && window.matchMedia('(min-width: 721px)').matches) {
        var group = trigger.closest('.nav-group');
        openDropdown(mount, group);
        return;
      }
      var nextIndex = Number(trigger.getAttribute('data-group-index'));
      selectedGroupIndex = selectedGroupIndex === nextIndex && !groupIsActive(NAV_ITEMS[nextIndex])
        ? -1
        : nextIndex;
      renderMenu(mount);
      var currentTrigger = mount.querySelector('.nav-group-trigger[data-group-index="' + nextIndex + '"]');
      if (currentTrigger) { currentTrigger.focus(); navWave(currentTrigger); }
    });
  }

  function openAccessSettings() {
    var open = function () { if (window.NineAccessSettings) window.NineAccessSettings.open(); };
    if (window.NineAccessSettings) { open(); return; }
    var existing = document.querySelector('script[data-access-settings]');
    if (existing) { existing.addEventListener('load', open, { once: true }); return; }
    var script = document.createElement('script');
    script.src = 'https://goodbyestarwars.github.io/tistory-ticker/js/access-settings.js';
    script.setAttribute('data-access-settings', '1');
    script.onload = open;
    document.body.appendChild(script);
  }

  function openInvestmentTool(tool) {
    if (tool !== 'averaging' && tool !== 'nasdaqFx') return;
    var open = function () {
      if (!window.NineInvestTools) return;
      if (tool === 'averaging' && window.NineInvestTools.openAveraging) window.NineInvestTools.openAveraging();
      if (tool === 'nasdaqFx' && window.NineInvestTools.openNasdaqFx) window.NineInvestTools.openNasdaqFx();
    };
    if (window.NineInvestTools) {
      open();
      return;
    }
    var existing = document.querySelector('script[data-invest-tools]');
    if (existing) {
      existing.addEventListener('load', open, { once: true });
      return;
    }
    var script = document.createElement('script');
    script.src = 'https://goodbyestarwars.github.io/tistory-ticker/js/invest-tools.js?v=20261027-closebutton1';
    script.setAttribute('data-invest-tools', '1');
    script.onload = open;
    document.body.appendChild(script);
  }

  function render() {
    var searchMount = document.getElementById('navSearchMount');
    var mount = document.getElementById('nav-menu-mount');
    // 종목 검색창은 관리자 세션 확인 뒤에만 만든다(비로그인·일반 회원에게는 검색 UI와 제한 API 호출 없음).
    var adminSearch = !!(window.NineAccess && window.NineAccess.allowsScreen('stock-search'));
    if (searchMount) searchMount.innerHTML = adminSearch ? SEARCH_HTML : '';

    // 2026-09-11: 운영 스킨을 저장소의 skin.html로 갱신해서(사용자 반영), 여기 있던
    // 런타임 우회 세 가지를 걷어냈다 - 옛 폰트 전환 버튼 제거, 옛 MY 아이콘 제거,
    // 로고 텍스트 덮어쓰기. 라이브 HTML 실측으로 셋 다 불필요함을 확인했다:
    // nav-icons에 #fontModeBtn·.nav-my-btn이 없고 .nav-logo-name이 이미 새 문구다.
    // 로고 이미지는 js/skin-shell.js의 refreshBrandIcon()이 맡는다(여기서 덮어쓰면
    // skin.html의 아이콘과 겹쳐 깜빡였다 - 2026-09-05).

    // 2026-11-19 사용자 지시: 송골매 로고 이미지가 맨 앞 'ㄱ'을 대신하므로 로고 문구에서 'ㄱ'만 제거한다.
    // skin.html은 고정본이라 수정하지 않고 런타임에서 처리한다(CLAUDE.md 참고).
    var brandName = document.querySelector('.nav-logo-name');
    if (brandName && brandName.textContent.charAt(0) === '\u3131') brandName.textContent = brandName.textContent.slice(1);

    if (mount) {
      selectedGroupIndex = activeGroupIndex();
      renderMenu(mount);
      if (!navNavigationWired) { navNavigationWired = true; wireNavigation(mount); }
      // 페이지에 들어오면 현재 메뉴가 한 번 물결친다(선택됨을 알림). 정책 응답으로 다시 그려도 반복하지 않는다.
      if (!navArrivalWaved) {
        var activeIcon = mount.querySelector('.nav-icon-item.nav-item-active');
        if (activeIcon) { navArrivalWaved = true; setTimeout(function () { navWave(mount.querySelector('.nav-icon-item.nav-item-active')); }, 250); }
      }
    }
    if (adminSearch && window.StockSearchPanel) window.StockSearchPanel.wireSidebarSearch();
    if (adminSearch) wireBigSearch();
  }

  // 정책 판정이 끝나면 메뉴를 다시 그린다(로그인·로그아웃·ON/OFF 변경 반영).
  var navNavigationWired = false;
  var navArrivalWaved = false;
  function onAccessReady() { refreshNav(); render(); }
  render(); // 정책 응답을 기다리지 않고 즉시 그린다(직전 확인값 또는 공개 메뉴) - 응답이 오면 확정값으로 다시 그린다.
  if (window.NineAccess) window.NineAccess.ready.then(onAccessReady);
  else window.addEventListener('nineaccess:ready', onAccessReady, { once: true });
  window.addEventListener('nineaccess:change', onAccessReady); // 관리자 ON/OFF 저장 직후


  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', render);
  else render();
})();
