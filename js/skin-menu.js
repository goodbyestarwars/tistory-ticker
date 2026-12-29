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
        // 2026-12-02 사용자 지시 순서: 증시온도 / 주요 뉴스 / 마켓 대동여지도 / 시장지표(시장 이야기는 2026-12-27 '이야기'로 옮김).
        { href: '/page/market?view=temp', label: '증시온도' },
        // 2026-12-27 사용자 지시("대분류로 정리"): 시장 화면은 모두 /page/market?view=… 한 주소로 연다.
        // 옛 주소와의 대응표는 js/skin-shell.js NineRoute 한 곳에 있다.
        { href: '/page/market?view=news', label: '주요 뉴스' },
        // 2026-11-21 사용자 지시: 마켓 대동여지도를 종목에서 시장 메뉴로 옮김(URL·접근 정책 불변).
        { href: '/page/market?view=map', label: '대동여지도' },  // 2026-12-10 사용자 지시: '마켓 대동여지도' → '대동여지도'
        // 2026-09-06: '글로벌 시장지표'·'국내시장지표' 두 칸을 한 칸으로 합쳤다. 두 지면이
        // 코스피·코스닥을 각각 들고 있어 중복이었고, 이제 한 지면에서 버튼으로 오간다
        // (js/skin-main.js loadMarketIndicatorTabs). 옛 주소도 그대로 열린다.
        { href: '/page/market?view=index', publicHref: '/page/market?view=index&tab=crypto', label: '시장지표' }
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
        { href: '/page/stock?view=top', label: '종목현황' },
        { href: '/page/stock?view=analysis', label: '종목분석' },
        { href: '/page/stock?view=scanner', label: '검색기' },
        { href: '/page/stock?view=strategy', label: '전략검색' },
        // 2026-12-17 사용자 지시: 코스피·나스닥·S&P500 등락률 한 화면 비교
        { href: '/page/stock?view=compare', label: '지수 비교' }
      ]
    },
    // 2026-12-27 사용자 지시: 이야기는 시장 이야기·경제 이야기 두 개만 둔다. 주식·차트·생활 금융·세금·용어 사전 등은
    // 경제 이야기의 속편이라 경제 이야기를 누르면 나오는 '이야기 고르기'(learn/stories.html)에서 고른다. 글마다의 주소는 그대로다.
    {
      label: '이야기',
      children: [
        { href: '/page/story?view=briefing', label: '시장 이야기' },  // 티스토리 카테고리 '마켓 브리핑'의 글 목록. 2026-12-27 사용자 지시로 주소도 이야기 아래(js/skin-shell.js NineRoute)
        { href: '/page/story?view=stories', label: '경제 이야기' }
      ]
    },
    // 2026-12-28 사용자 지시: 이야기를 투자도구 앞으로 옮겼다.
    {
      label: '투자도구',
      children: [
        { href: '/page/tools?view=chart', label: '독립 차트' },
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
  // 각 항목의 표시는 그대로 NineAccess 서버 판정을 따른다(계좌관리=autotrader,
  // 화면 설정·시스템 상태=@admin).
  NAV_ALL.push({
    label: '관리자', end: true,
    children: [
      { href: '/page/admin?view=account', label: '계좌관리' },
      { href: '#access-settings', label: '화면 설정' },
      { href: '/page/admin?view=colors', label: '색상 설정' },
      // 구성도·상세 표·저장소 정리를 탭으로 묶은 한 화면(js/system-health.js, js/system-map.js). 메뉴로 들어오면 구성도부터 연다.
      { href: '/page/admin?view=system', label: '시스템 구성 및 상태' }
    ]
  });

  /* 2026-11-11 화면 접근 정책: 보이는 메뉴는 NineAccess(서버 정책)로 거른다. 판정 전·장애 시에는 공개 4개만.
     NineAccess가 아직 로드되지 않았을 때도 같은 4개 주소만 허용한다(fail-closed). */
  var PUBLIC_HREFS = ['/', '/guestbook', '/page/stock-calendar', '/page/story?view=briefing', '/page/market?view=news',
    '/page/story?view=stories'];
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
  // 2026-12-29 사용자 지시: 화면 설정에서 고친 메뉴 이름(NineLabels)을 붙인다. NAV_ALL의 이름은 기본값이다.
  // 키는 서버 access_policy.py DEFAULT_LABELS와 같아야 한다(test/test_menu_labels.js가 대조). base는 아이콘을 고르는 원래 이름이다.
  var MENU_LABEL_KEYS = {
    '/': 'home', '시장': 'group-market', '종목': 'group-stock', '이야기': 'group-story', '투자도구': 'tools', '관리자': 'group-admin',
    '/page/market?view=temp': 'market-temp', '/page/market?view=news': 'news', '/page/market?view=map': 'market-map', '/page/market?view=index': 'indicators',
    '/page/stock?view=top': 'stocks', '/page/stock?view=analysis': 'analysis', '/page/stock?view=scanner': 'scanner', '/page/stock?view=strategy': 'strategy', '/page/stock?view=compare': 'compare',
    '/page/story?view=briefing': 'briefing', '/page/story?view=stories': 'stories',
    '/page/tools?view=chart': 'chart', '#averaging-calculator': 'averaging', '#nasdaq-fx-calculator': 'nasdaq-fx',
    '/page/stock-calendar': 'calendar', '/guestbook': 'guestbook', '/page/watchlist': 'my',
    '/page/admin?view=account': 'autotrader', '#access-settings': 'settings', '/page/admin?view=colors': 'colors', '/page/admin?view=system': 'system'
  };
  function escapeLabel(text) {
    return String(text).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; });
  }
  function named(item, changes) {
    var key = MENU_LABEL_KEYS[item.href || item.label];
    var label = window.NineLabels && key ? window.NineLabels.get(key, item.label) : item.label;
    return Object.assign({}, item, { base: item.label, label: escapeLabel(label) }, changes);
  }
  var NAV_ITEMS = [];
  function refreshNav() {
    NAV_ITEMS = [];
    NAV_ALL.forEach(function (item) {
      if (!item.children) { if (menuAllows(item.href)) NAV_ITEMS.push(named(item)); return; }
      var kids = item.children.map(function (child) {
        if (menuAllows(child.href)) return named(child);
        if (child.publicHref && menuAllows(child.publicHref)) return named(child, { href: child.publicHref });
        return null;
      }).filter(Boolean);
      if (kids.length) NAV_ITEMS.push(named(item, { children: kids }));
    });
  }
  refreshNav();


  // 기존 직접 링크는 유지한다. 상단 메뉴에서는 숨기지만 북마크·검색 결과가
  // 사용하는 페이지 주소를 바꾸지 않아 기존 진입 경로가 끊기지 않게 한다.
  var LEGACY_PAGE_URLS = ['/page/foreign-flow', '/page/stock-search'];

  // 2026-10-03 사용자 요청(참고 이미지: 호버하면 아래로 둥근 카드가 펼쳐지고 항목마다 둥근 아이콘 타일):
  // PC(721px 이상)에서는 2차 메뉴 줄 대신 1차 메뉴 아래에 하위 메뉴 카드(.nav-dropdown)를 띄운다.
  // 모바일은 예전처럼 2차 메뉴 줄을 쓴다(카드는 CSS로 숨긴다).
  // 메뉴 아이콘은 js/skin-shell.js NineUI.icon(UIcons) 한 곳에서 그린다. 메뉴 키와 아이콘 이름이 다른 것만 적는다.
  var NAV_ICON_NAMES = { stocks: 'ranking', independentChart: 'stocks', nasdaqFx: 'exchange', autoTrader: 'wallet' };
  function nineIcon(name) { return window.NineUI && window.NineUI.icon ? window.NineUI.icon(name) : ''; }
  function navIconHtml(key) { return nineIcon(NAV_ICON_NAMES[key] || key); }


  // 2026-12-08 사용자 요청("이 메뉴들 아이콘으로 변경, 선택하면 물결 모양으로 파동"): 1차 메뉴를 상단 툴바
  // (알림·글쓰기·설정·로그아웃)와 같은 원형 아이콘으로 바꾼다(그림은 2026-12-24부터 공통 NineUI.icon).
  // 글자(.nav-item-label)는 DOM에 그대로 둔다 - 스크린리더·툴팁·모바일 활성 라벨과 home-mobile-tabs.js가 읽는다.
  // 1차 메뉴 이름 → 아이콘(NAV_ALL 항목 문구는 테스트·다른 화면이 그대로 찾으므로 손대지 않는다).
  var NAV_PRIMARY_ICON_BY_LABEL = { '홈': 'home', '시장': 'market', '종목': 'stocks', '투자도구': 'tools', '이야기': 'books', '캘린더': 'calendar', '대화방': 'chat', 'MY': 'my', '관리자': 'admin' };
  function primaryIconHtml(item) {
    var svg = nineIcon(NAV_PRIMARY_ICON_BY_LABEL[item.base]);
    return svg ? '<span class="nav-primary-icon" aria-hidden="true">' + svg + '</span>' : '';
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
    if (href === '/page/story?view=briefing') return 'briefing';
    if (href.indexOf('/page/story') === 0) return 'world';
    if (href === '/page/admin?view=system') return 'health';
    if (href === '/page/admin?view=account') return 'autoTrader';
    if (href === '#access-settings') return 'settings';
    if (href === '/page/admin?view=colors') return 'palette';
    if (href.indexOf('view=news') !== -1) return 'news';
    if (href.indexOf('view=top') !== -1) return 'stocks';
    if (href.indexOf('view=map') !== -1) return 'map';
    if (href.indexOf('view=temp') !== -1) return 'temp';
    if (href.indexOf('view=index') !== -1) return 'indicators';
    if (href.indexOf('view=analysis') !== -1) return 'analysis';
    if (item.tool === 'averaging') return 'averaging';
    if (item.tool === 'nasdaqFx') return 'nasdaqFx';
    if (item.base === '독립 차트') return 'independentChart';
    if (item.base === '지수 비교') return 'indexCompare';
    if (href.indexOf('view=scanner') !== -1) return 'pattern';
    if (href.indexOf('view=strategy') !== -1) return 'strategy';
    return 'dot';
  }

  function dropdownHtml(item) {
    var links = item.children.map(function (child) {
      var active = isActive(child);
      return '<a class="nav-dd-item' + (active ? ' active' : '') + '" href="' + child.href + '" role="menuitem"'
        + (child.tool ? ' data-invest-tool="' + child.tool + '"' : '')
        + (active ? ' aria-current="page"' : '') + '>'
        + '<span class="nav-dd-icon" aria-hidden="true">' + navIconHtml(navIconKey(child)) + '</span><span class="nav-dd-label">' + child.label + '</span></a>';
    }).join('');
    return '<div class="nav-dropdown"><div class="nav-dd-card" role="menu" aria-label="' + item.label + ' 하위 메뉴">'
      + (NAV_PRIMARY_ICON_BY_LABEL[item.base] ? '<div class="nav-dd-title" aria-hidden="true">' + item.label + '</div>' : '') + links + '</div></div>';
  }

  var SEARCH_HTML = ''
    + '<div class="nav-search-wrap">'
    + '<div class="nav-search-input-wrap">'
    + '<button type="button" class="nav-search-icon" aria-label="검색">' + nineIcon('search') + '</button>'
    + '<input type="text" id="navSearchInput" class="nav-search-input" placeholder="삼성전자 · NVDA 검색"'
    + ' aria-label="전체 종목 검색" autocomplete="off" />'
    + '</div>'
    // 2026-10-03 사용자 요청("검색창을 이렇게 혁신적으로 키워버리자"): 검색창을 누르면 화면 위쪽에 큰 검색 패널이
    // 펼쳐지고(입력 크게, 닫기 버튼, 바로가기 칩) 자동완성·즐겨찾기·최근 검색이 그 안에 나온다. 평소에는 칩·닫기가 숨는다.
    + '<button type="button" class="nav-search-close" aria-label="검색 닫기">' + nineIcon('close') + '</button>'
    + '<div class="nav-search-chips" aria-label="주요 지수">'
    + '<a href="/page/stock?view=quote&code=INDEX%3AKOSPI">코스피</a>'
    + '<a href="/page/stock?view=quote&code=INDEX%3AKOSDAQ">코스닥</a>'
    + '<a href="/page/stock?view=quote&code=INDEX%3ANASDAQ_INDEX">나스닥</a>'
    + '<a href="/page/stock?view=quote&code=INDEX%3ASP500_INDEX">S&amp;P&amp;500</a>'
    + '<a href="/page/stock?view=quote&code=INDEX%3ADOW_INDEX">다우존스</a>'
    + '<a href="/page/stock?view=quote&code=INDEX%3ASOX">필라델피아 반도체</a>'
    // 2026-11-22 사용자 지시: 가상자산(업비트 KRW 차트) 바로가기 칩. 종목 화면의 CRYPTO:BTC/ETH/USDT 경로를 재사용한다.
    + '<a href="/page/stock?view=quote&code=CRYPTO%3ABTC">비트코인</a>'
    + '<a href="/page/stock?view=quote&code=CRYPTO%3AETH">이더리움</a>'
    + '<a href="/page/stock?view=quote&code=CRYPTO%3AUSDT">테더</a></div>'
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
    var briefing = (window.NineRoute ? window.NineRoute.path() : currentPath()) === '/category/마켓 브리핑'; // 옛 주소·새 주소 모두
    if (item.href === '/page/story?view=briefing') return briefing;
    if (currentPath() !== parts[0]) return false;
    var query = new URLSearchParams(location.search);
    if (parts[0] === '/page/story') return !briefing; // 시장 이야기 말고는 모두 '경제 이야기'에 속한다
    var firstView = { '/page/market': 'temp', '/page/stock': 'top', '/page/tools': 'chart', '/page/admin': 'account' }[parts[0]]; // 대분류 주소의 첫 화면(js/skin-shell.js NineRoute와 같게)
    if (firstView) return (query.get('view') || firstView) === new URLSearchParams(parts[1]).get('view');
    if (parts[1] === 'tab=crypto') return (query.get('tab') || '').toLowerCase() === 'crypto';
    return !parts[1];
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
  // 이야기 화면은 새로고침 없이 다른 이야기로 옮겨 간다(js/story-page.js). 검색창은 두고 메뉴만 다시 그린다.
  window.addEventListener('nineroute:change', function () {
    var mount = document.getElementById('nav-menu-mount');
    if (!mount) return;
    selectedGroupIndex = activeGroupIndex();
    renderMenu(mount);
  });


  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', render);
  else render();
})();
