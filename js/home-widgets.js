/**
 * 홈 대시보드 위젯 관리자.
 *
 * 기존 화면이 만든 시장판/일정/브리핑 DOM을 위젯 레지스트리로 승격하고,
 * 실시간 공시 위젯을 추가한다. 홈은 이 모듈에서 순서와 표시 상태만 관리하며
 * 데이터 계산/API 엔드포인트는 기존 구현을 그대로 재사용한다.
 */
(function (global) {
  'use strict';

  var STORAGE_KEY = 'home_dashboard_layout_v2';
  var WATCHLIST_KEY = 'wl_codes_v1';
  // 2026-08-25: 미국 주요일정은 DART와 같은 응답을 공유하므로
  // 출처/시장 필터를 엄격하게 적용한다. 기존 캐시에 남아 있던 국내 공시
  // 오분류를 재사용하지 않도록 버전을 올린다.
  var US_SCHEDULE_CACHE_KEY = 'home_us_schedule_v2';
  var WATCHLIST_DISCLOSURES_URL = 'https://goodbyestar.cloud/watchlist/disclosures';
  var EARNINGS_CALENDAR_URL = 'https://goodbyestar.cloud/earnings-calendar';
  var STOCK_ICON_BASE = ((typeof NineAsset !== 'undefined' && NineAsset.base) || 'https://goodbyestarwars.github.io/tistory-ticker/') + 'img/stock-icons/';
  var disclosureMarket = null;
  var disclosureMarketTimer = null;
  var disclosureModal = null;
  var disclosureTickerTimer = null;
  var disclosureTickerItems = [];
  var disclosureTickerIndex = 0;
  var DEFAULT_ORDER = [
    'market-summary',
    'economic-news',
    'realtime-board',
    'briefing'
  ];
  var LABELS = {
    'economic-news': '경제 종합뉴스',
    'realtime-board': '실시간 종목판',
    'market-summary': '오늘의 시장판',
    briefing: '시장 이야기'
  };

  var context = null;
  var grid = null;
  var settingsPanel = null;
  var registry = {};
  // 로그인 설정 저장소가 생기면 init({ layoutStorage: { get, set } })만 교체하면 된다.
  var layoutStorage = {
    get: function () { return safeStorageGet(STORAGE_KEY); },
    set: function (value) { safeStorageSet(STORAGE_KEY, value); }
  };

  function escapeHtml(value) { return global.NineUI.escapeHtml(value); }

  function safeStorageGet(key) {
    try { return localStorage.getItem(key); } catch (err) { return null; }
  }

  function safeStorageSet(key, value) {
    try { localStorage.setItem(key, value); } catch (err) { /* 프라이빗 모드는 현재 세션 DOM만 유지 */ }
  }

  function readTimedCache(key, maxAgeMs) {
    try {
      var cached = JSON.parse(safeStorageGet(key) || 'null');
      if (!cached || !cached.data || Date.now() - Number(cached.savedAt) > maxAgeMs) return null;
      return cached;
    } catch (error) {
      return null;
    }
  }

  function writeTimedCache(key, data, extra) {
    var value = { savedAt: Date.now(), data: data };
    Object.keys(extra || {}).forEach(function (name) { value[name] = extra[name]; });
    safeStorageSet(key, JSON.stringify(value));
  }

  function loadState() {
    var parsed = {};
    try { parsed = JSON.parse(layoutStorage.get() || '{}') || {}; } catch (err) { parsed = {}; }
    var known = {};
    DEFAULT_ORDER.forEach(function (id) { known[id] = true; });
    var order = Array.isArray(parsed.order) ? parsed.order.filter(function (id) { return known[id]; }) : [];
    DEFAULT_ORDER.forEach(function (id) {
      if (order.indexOf(id) === -1) order.push(id);
    });
    var hidden = Array.isArray(parsed.hidden) ? parsed.hidden.filter(function (id) { return known[id]; }) : [];
    return { order: order, hidden: hidden };
  }

  function decorate(node, id, size) {
    node.classList.add('home-widget', 'home-widget--' + size);
    node.setAttribute('data-widget-id', id);
    node.setAttribute('data-widget-label', LABELS[id]);
    registry[id] = node;
  }

  function buildRegistry(options) {
    var dashboard = options.dashboard;
    var overview = dashboard.querySelector('.home-overview-grid');
    var market = overview && overview.querySelector('.home-market-board');
    var economic = overview && overview.querySelector('.home-economic-news');
    var realtime = dashboard.querySelector('.home-realtime-board');
    var futuresPair = dashboard.querySelector('[data-home-futures-pair]');
    var marketToolbar = dashboard.querySelector('.home-market-toolbar');
    var marketSwitch = dashboard.querySelector('.home-market-switch');
    var closedPage = dashboard.querySelector('.home-closed-page');
    if (!market || !options.briefing) return false;

    grid = document.createElement('div');
    grid.className = 'home-widget-grid';
    [market, economic, futuresPair, realtime, options.briefing].forEach(function (node) {
      if (node) grid.appendChild(node);
    });

    dashboard.innerHTML = '';
    // Preserve the original toolbar, including its live countdown and bound nodes.
    if (marketToolbar) dashboard.appendChild(marketToolbar);
    else if (marketSwitch) dashboard.appendChild(marketSwitch);
    // 휴장 지면은 시장 위젯 그리드에 포함시키지 않는다. 그리드만 재구성하면
    // dashboard.innerHTML 초기화 때 이 섹션이 사라져 휴장 탭을 눌러도 화면이
    // 전환되지 않는 문제가 생긴다.
    if (closedPage) dashboard.appendChild(closedPage);
    dashboard.appendChild(grid);

    decorate(market, 'market-summary', 'summary');
    if (economic) decorate(economic, 'economic-news', 'summary');
    if (realtime) decorate(realtime, 'realtime-board', 'full');
    decorate(options.briefing, 'briefing', 'full');
    return true;
  }

  function syncEconomicHeight() {
    var market = registry['market-summary'];
    var economic = registry['economic-news'];
    if (!market || !economic) return;
    economic.style.height = '';
    // Match the domestic PC columns; US panels and stacked/mobile layouts keep natural height.
    var dashboard = market.closest('.home-dashboard');
    if (market.closest('.home-editorial-page') && (market.closest('body.m-tabs') || (dashboard && dashboard.classList.contains('is-us-market')))) return;
    // 2026-12-10: 편집형 홈 PC 2단(1101px 이상)은 style.css가 뉴스 칸을 시장 칸 높이로 늘린다(align-self:stretch).
    // 여기서 높이를 못 박으면 시장판이 다 그려지기 전 높이(예: 710px)로 굳어 두 칸 끝이 어긋났다.
    if (market.closest('.home-editorial-page') && (global.innerWidth || 0) >= 1101) return;
    var marketRect = market.getBoundingClientRect();
    var economicRect = economic.getBoundingClientRect();
    // Browser zoom changes the CSS viewport width. Only equalize cards while
    // they are actually sharing the same grid row; stacked layouts stay fluid.
    if (!marketRect.width || !economicRect.width || Math.abs(marketRect.top - economicRect.top) > 2) return;
    economic.style.setProperty('height', Math.ceil(marketRect.height) + 'px', 'important');
  }

  // 2026-12-24 사용자 요청: PC에서 손잡이를 끌어 크기를 정한다. 값은 이 브라우저에만 남는다.
  // 종목판·뉴스는 격자 전체에 대한 뉴스 칸 비율(%), 지수 창은 처음 크기에 대한 비율(%)이라 창 크기가 바뀌어도 비율이 유지된다.
  var SPLIT_KEY = 'home_news_width_pct_v1', SPLIT_MIN = 20, SPLIT_MAX = 70;
  var TICKER_KEY = 'home_ticker_size_pct_v1', TICKER_MIN = 80, TICKER_MAX = 220;

  // options: className, title, label, orientation, key, min, max, step, less·more(방향키),
  //   apply(비율 또는 null) - 화면에 적용, current() - 지금 비율, drag() - 끌기 시작 때 부르고 (dx, dy) → 비율 함수를 돌려준다.
  function mountSizeHandle(options) {
    var handle = document.createElement('div');
    handle.className = options.className;
    handle.tabIndex = 0;
    handle.title = options.title;
    handle.setAttribute('role', 'separator');
    handle.setAttribute('aria-orientation', options.orientation);
    handle.setAttribute('aria-label', options.label);
    handle.setAttribute('aria-valuemin', options.min);
    handle.setAttribute('aria-valuemax', options.max);
    grid.appendChild(handle);

    function set(pct) {
      if (pct == null || pct === '' || !isFinite(pct)) {
        options.apply(null);
        handle.removeAttribute('aria-valuenow');
        return null;
      }
      pct = Math.round(Math.max(options.min, Math.min(options.max, pct)) * 10) / 10;
      options.apply(pct);
      handle.setAttribute('aria-valuenow', pct);
      return pct;
    }
    function save(pct) {
      safeStorageSet(options.key, pct == null ? '' : String(pct));
      global.dispatchEvent(new Event('resize')); // 뉴스 목록 높이 등 크기에 맞춘 계산을 다시 한다.
    }
    set(safeStorageGet(options.key));

    var drag = null;
    handle.addEventListener('pointerdown', function (event) {
      if (event.button) return;
      event.preventDefault();
      drag = { x: event.clientX, y: event.clientY, at: options.drag(), pct: null };
      try { handle.setPointerCapture(event.pointerId); } catch (error) { /* 지원하지 않으면 그대로 진행 */ }
      handle.classList.add('is-dragging');
    });
    handle.addEventListener('pointermove', function (event) {
      if (drag) drag.pct = set(drag.at(event.clientX - drag.x, event.clientY - drag.y));
    });
    function finish() {
      if (!drag) return;
      var moved = drag.pct != null;
      drag = null;
      handle.classList.remove('is-dragging');
      if (moved) save(set(options.current())); // 최소 폭에 걸렸으면 실제 보이는 크기를 저장한다.
    }
    handle.addEventListener('pointerup', finish);
    handle.addEventListener('pointercancel', finish);
    handle.addEventListener('lostpointercapture', finish);
    handle.addEventListener('dblclick', function () { save(set(null)); });
    handle.addEventListener('keydown', function (event) {
      var step = event.key === options.more ? options.step : event.key === options.less ? -options.step : 0;
      if (!step) return;
      event.preventDefault();
      save(set(options.current() + step));
    });
  }

  function mountSplitHandle() {
    var news = registry['economic-news'], board = registry['realtime-board'];
    if (!news || !board) return;
    function current() { return news.getBoundingClientRect().width / grid.getBoundingClientRect().width * 100; }
    mountSizeHandle({
      className: 'home-split-handle', orientation: 'vertical', label: '종목판과 뉴스 폭 조절',
      title: '좌우로 끌어 폭 조절 · 두 번 누르면 처음 크기',
      key: SPLIT_KEY, min: SPLIT_MIN, max: SPLIT_MAX, step: 2, more: 'ArrowLeft', less: 'ArrowRight',
      apply: function (pct) {
        if (pct == null) grid.style.removeProperty('--home-news-width');
        else grid.style.setProperty('--home-news-width', pct + '%');
      },
      current: current,
      drag: function () {
        var from = current(), width = grid.getBoundingClientRect().width;
        return function (dx) { return from - dx / width * 100; };
      }
    });
  }

  // 지수 창은 높이를 끌면 그래프·글자·여백이 같은 비율로 커진다(js/skin-main.js가 나중에 그려도 격자의 변수라 그대로 적용된다).
  function mountTickerHandle() {
    var size = 100;
    mountSizeHandle({
      className: 'home-ticker-handle', orientation: 'horizontal', label: '지수 창 크기 조절',
      title: '위아래로 끌어 크기 조절 · 두 번 누르면 처음 크기',
      key: TICKER_KEY, min: TICKER_MIN, max: TICKER_MAX, step: 5, more: 'ArrowDown', less: 'ArrowUp',
      apply: function (pct) {
        size = pct == null ? 100 : pct;
        if (pct == null) grid.style.removeProperty('--home-ticker-size');
        else grid.style.setProperty('--home-ticker-size', String(pct / 100));
      },
      current: function () { return size; },
      drag: function () {
        var ticker = grid.querySelector('[data-home-ticker]');
        var from = size, height = ticker && ticker.getBoundingClientRect().height;
        return function (dx, dy) { return height ? from * (height + dy) / height : from; };
      }
    });
  }

  function applyState(state) {
    state.order.forEach(function (id) {
      if (registry[id]) grid.appendChild(registry[id]);
    });
    DEFAULT_ORDER.forEach(function (id) {
      if (registry[id]) registry[id].hidden = state.hidden.indexOf(id) !== -1;
    });
    var linked = grid.querySelector(':scope > [data-home-futures-pair]');
    if (linked && registry['realtime-board']) grid.insertBefore(linked, registry['realtime-board']);
    refreshSettings();
  }

  function refreshSettings() {
    if (!settingsPanel) return;
    var list = settingsPanel.querySelector('.home-hidden-widgets');
    var hidden = DEFAULT_ORDER.filter(function (id) { return registry[id] && registry[id].hidden; });
    list.innerHTML = hidden.length
      ? hidden.map(function (id) {
        return '<button type="button" data-restore-widget="' + id + '">' + LABELS[id] + ' 다시 표시</button>';
      }).join('')
      : '<span>숨긴 카드가 없습니다.</span>';
  }

  function readWatchlist() {
    if (global.Watchlist && typeof global.Watchlist.getList === 'function') {
      return global.Watchlist.getList();
    }
    return [];
    /* Legacy localStorage watchlists are no longer read. */
    //
    var list = [];
    try { list = JSON.parse(safeStorageGet(WATCHLIST_KEY) || '[]'); } catch (err) { list = []; }
    return Array.isArray(list) ? list.filter(function (item) {
      return item && item.code && item.name;
    }) : [];
    //
  }

  // ---- 실시간 체결가(WebSocket, js/watchlist.js와 동일 패턴) ----

  // 2026-12-23 홈 정리: 증권사가 거의 매일 내는 파생결합상품 발행 서류 등은 홈 공시에서 뺀다(원문은 종목 화면에 그대로 있다).
  var ROUTINE_DISCLOSURE = /일괄신고|투자설명서|증권발행실적보고서|효력발생안내|파생결합|주가연계|\b(ELS|DLS|ELB|DLB)\b/;
  function isRoutineDisclosure(item) {
    return ROUTINE_DISCLOSURE.test(String(item && item.title || ''));
  }

  function shortDisclosure(title) {
    var rules = [
      { terms: ['잠정실적', '영업(잠정)실적'], label: '잠정실적' },
      { terms: ['자기주식', '자사주'], label: '자사주' },
      { terms: ['단일판매', '공급계약'], label: '공급계약' },
      { terms: ['유상증자'], label: '유상증자' },
      { terms: ['무상증자'], label: '무상증자' },
      { terms: ['배당'], label: '배당' }
    ];
    for (var i = 0; i < rules.length; i++) {
      if (rules[i].terms.some(function (term) { return title.indexOf(term) !== -1; })) return rules[i].label;
    }
    return title.length > 28 ? title.slice(0, 28) + '…' : title;
  }

  function disclosureTime(value) {
    var raw = String(value || '').trim();
    if (/^\d{8}$/.test(raw)) return raw.slice(4, 6) + '.' + raw.slice(6, 8);
    if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) return raw.slice(5, 7) + '.' + raw.slice(8, 10);
    var date = new Date(raw);
    if (isNaN(date.getTime())) return '';
    var parts = new Intl.DateTimeFormat('ko-KR', {
      timeZone: 'Asia/Seoul', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', hour12: true
    }).formatToParts(date).reduce(function (map, part) {
      map[part.type] = part.value;
      return map;
    }, {});
    var dateText = parts.month + '.' + parts.day;
    return parts.hour === '00' && parts.minute === '00'
      ? dateText
      : dateText + ' ' + parts.dayPeriod + ' ' + parts.hour + ':' + parts.minute;
  }

  function disclosureHref(item) {
    return global.NineUI.safeUrl(item && item.link) || '#';
  }

  function closeDisclosureModal() {
    if (!disclosureModal) return;
    disclosureModal.hidden = true;
    var frame = disclosureModal.querySelector('[data-disclosure-frame]');
    if (frame) frame.src = 'about:blank';
    document.body.classList.remove('home-disclosure-modal-open');
  }

  function openDisclosureModal(item) {
    var href = disclosureHref(item);
    if (!/^https:\/\//i.test(href)) return;
    if (!disclosureModal) {
      document.body.insertAdjacentHTML('beforeend', '<div class="home-disclosure-modal" data-disclosure-modal-root hidden>'
        + '<div class="home-disclosure-modal-backdrop" data-disclosure-close></div>'
        + '<section class="home-disclosure-modal-panel" role="dialog" aria-modal="true" aria-labelledby="homeDisclosureModalTitle">'
        + '<header class="home-disclosure-modal-head"><div><strong id="homeDisclosureModalTitle" data-disclosure-modal-title>DART 원문</strong><small data-disclosure-modal-meta></small></div>'
        + '<button type="button" class="home-disclosure-modal-close" data-disclosure-close aria-label="공시 원문 닫기">×</button></header>'
        + '<iframe data-disclosure-frame title="DART 공시 원문" referrerpolicy="no-referrer"></iframe>'
        + '<footer class="home-disclosure-modal-foot"><a data-disclosure-modal-link target="_blank" rel="noopener">DART 원문 ↗</a><a data-disclosure-modal-kind-link target="_blank" rel="noopener" hidden>KIND 최초 포착 ↗</a></footer>'
        + '</section></div>');
      disclosureModal = document.querySelector('[data-disclosure-modal-root]');
      disclosureModal.querySelectorAll('[data-disclosure-close]').forEach(function (element) {
        element.addEventListener('click', closeDisclosureModal);
      });
    }
    var title = String(item && (item.stockName || item.corp || '') || '').trim();
    var meta = disclosureModal.querySelector('[data-disclosure-modal-meta]');
    var frame = disclosureModal.querySelector('[data-disclosure-frame]');
    var link = disclosureModal.querySelector('[data-disclosure-modal-link]');
    var kindLink = disclosureModal.querySelector('[data-disclosure-modal-kind-link]');
    var modalTitle = disclosureModal.querySelector('[data-disclosure-modal-title]');
    var alternate = String(item && item.alternateLink || '').trim();
    if (meta) meta.textContent = title ? title + ' · 최근 공시' : '최근 공시';
    if (modalTitle) modalTitle.textContent = alternate
      ? 'DART 원문 · KIND 최초 포착'
      : /^https:\/\/kind\.krx\.co\.kr/i.test(href) ? 'KIND 공시 원문' : 'DART 원문';
    if (link) {
      link.href = href;
      link.textContent = /^https:\/\/kind\.krx\.co\.kr/i.test(href) ? 'KIND 원문 ↗' : 'DART 원문 ↗';
    }
    if (kindLink) {
      kindLink.href = alternate || '#';
      kindLink.hidden = !/^https:\/\//i.test(alternate);
    }
    if (frame) frame.src = href;
    disclosureModal.hidden = false;
    document.body.classList.add('home-disclosure-modal-open');
    var closeButton = disclosureModal.querySelector('.home-disclosure-modal-close');
    if (closeButton) closeButton.focus();
  }

  function wireDisclosureModal() {
    if (document.documentElement.getAttribute('data-disclosure-modal-wired') === '1') return;
    document.documentElement.setAttribute('data-disclosure-modal-wired', '1');
    document.addEventListener('click', function (event) {
      var row = event.target.closest ? event.target.closest('[data-disclosure-modal]') : null;
      if (!row) return;
      var href = row.getAttribute('href') || '';
      if (!/^https:\/\//i.test(href)) return;
      event.preventDefault();
      openDisclosureModal({
        link: href,
        alternateLink: row.getAttribute('data-disclosure-alternate-link') || '',
        stockName: row.getAttribute('data-disclosure-stock') || '',
        corp: row.getAttribute('data-disclosure-stock') || ''
      });
    });
    document.addEventListener('keydown', function (event) {
      if (event.key === 'Escape') closeDisclosureModal();
    });

  }

  function setDisclosureVisible(visible) {
    var section = document.querySelector('[data-home-disclosure-section]');
    if (section) section.hidden = !visible;
  }

  function stopDisclosureTicker() {
    if (disclosureTickerTimer) clearInterval(disclosureTickerTimer);
    disclosureTickerTimer = null;
    disclosureTickerItems = [];
    disclosureTickerIndex = 0;
  }

  var disclosureTickerRender = null;

  function showDisclosureAt(index) {
    var n = disclosureTickerItems.length;
    if (!n || !disclosureTickerRender) return;
    disclosureTickerIndex = ((index % n) + n) % n;
    disclosureTickerRender(disclosureTickerItems[disclosureTickerIndex]);
    var count = document.querySelector('[data-disclosure-count]');
    if (count) count.textContent = (disclosureTickerIndex + 1) + '/' + n;
  }

  function restartDisclosureTimer() {
    if (disclosureTickerTimer) clearInterval(disclosureTickerTimer);
    disclosureTickerTimer = null;
    if (disclosureTickerItems.length < 2) return;
    disclosureTickerTimer = setInterval(function () {
      if (document.hidden) return;
      showDisclosureAt(disclosureTickerIndex + 1);
    }, 5000);
  }

  // 2026-10-20 수동 넘김: 머리말에 이전/다음 버튼을 한 번만 만들고, 누르면 자동 순환 타이머를 다시 시작한다.
  function ensureDisclosureNav() {
    var head = document.querySelector('[data-home-disclosure-section] .home-top-disclosures-head');
    if (!head) return null;
    var nav = head.querySelector('[data-disclosure-nav]');
    if (nav) return nav;
    head.insertAdjacentHTML('beforeend', '<span class="home-disclosure-nav" data-disclosure-nav>'
      + '<button type="button" data-disclosure-step="-1" aria-label="이전 공시">‹</button>'
      + '<small data-disclosure-count></small>'
      + '<button type="button" data-disclosure-step="1" aria-label="다음 공시">›</button></span>');
    nav = head.querySelector('[data-disclosure-nav]');
    nav.addEventListener('click', function (event) {
      var btn = event.target.closest ? event.target.closest('[data-disclosure-step]') : null;
      if (!btn) return;
      showDisclosureAt(disclosureTickerIndex + Number(btn.getAttribute('data-disclosure-step')));
      restartDisclosureTimer();
    });
    return nav;
  }

  function startDisclosureTicker(items, renderItem) {
    stopDisclosureTicker();
    disclosureTickerItems = (items || []).slice();
    if (!disclosureTickerItems.length) return;
    setDisclosureVisible(true);
    disclosureTickerRender = renderItem;
    var nav = ensureDisclosureNav();
    if (nav) nav.hidden = disclosureTickerItems.length < 2;
    showDisclosureAt(0);
    restartDisclosureTimer();
  }

  function renderDomesticDisclosureRow(item) {
    var time = disclosureTime(item.pubDate);
    var code = String(item && (item.stockCode || item.code) || '').trim();
    var internal = /^\d{6}$/.test(code);
    var status = item.sourceStatus === 'dart-confirmed'
      ? 'DART 확인 · KIND 속보'
      : item.provider === 'KIND' || item.sourceStatus === 'kind-only' ? 'KIND 속보' : 'DART 원문';
    return '<a class="home-disclosure-row" href="' + escapeHtml(disclosureHref(item)) + '"'
      + ' data-disclosure-modal="1" data-disclosure-stock="' + escapeHtml(item.stockName || item.corp || '') + '"'
      + ' data-disclosure-alternate-link="' + escapeHtml(item.alternateLink || '') + '"'
      + ' draggable="false">'
      + '<strong>' + escapeHtml(item.stockName || item.corp || '관심종목 공시') + '</strong>'
      + '<span>' + escapeHtml(shortDisclosure(item.title)) + ' <small class="home-disclosure-source">' + escapeHtml(status) + '</small></span>'
      + (time ? '<time>' + escapeHtml(time) + '</time>' : '') + '</a>';
  }

  function renderDisclosures(items, emptyMessage) {
    var mount = document.getElementById('homeDisclosureList');
    if (!mount) return;
    if (!items.length) {
      stopDisclosureTicker();
      setDisclosureVisible(false);
      mount.innerHTML = '<p class="home-card-state">' + escapeHtml(emptyMessage || '최근 한 주 관심종목 공시가 없습니다.') + '</p>';
      return;
    }
    setDisclosureVisible(true);
    mount.classList.add('home-scoreboard-list');
    startDisclosureTicker(items, function (item) {
      mount.innerHTML = renderDomesticDisclosureRow(item);
      mount.classList.remove('is-flipping');
      void mount.offsetWidth;
      mount.classList.add('is-flipping');
    });
  }

  function renderDisclosureLogin() {
    var mount = document.getElementById('homeDisclosureList');
    if (!mount) return;
    stopDisclosureTicker();
    setDisclosureVisible(false);
    mount.innerHTML = '';
  }

  function currentDisclosureMarket() {
    if (global.HomeMarketSelection && typeof global.HomeMarketSelection.get === 'function') {
      return global.HomeMarketSelection.get();
    }
    // HomeMarketSelection이 아직 안 실린 페이지에서만 쓰이는 방어적 폴백.
    // 2026-09-05: 여기만 20:30/07:00으로 혼자 달랐다. 경계는 복제하지 않고
    // js/skin-shell.js의 MarketHours를 그대로 쓴다.
    var hours = global.MarketHours;
    return hours ? hours.homeMarket() : 'domestic';
  }

  function setDisclosureHeader(market, meta) {
    var title = document.querySelector('[data-home-disclosure-field="title"]');
    var label = document.querySelector('[data-home-disclosure-field="meta"]');
    var section = document.querySelector('[data-home-disclosure-section]');
    if (title) title.textContent = market === 'us' ? '주요일정' : '관심종목 주간 공시';
    if (label) label.textContent = meta != null ? meta : (market === 'us' ? '관심종목 일정' : '최근 7일');
    if (section) section.setAttribute('aria-label', market === 'us' ? '관심종목 주요일정' : '관심종목 주간 공시');
  }

  function scheduleDate(value) {
    var raw = String(value || '').trim();
    if (!raw) return new Date(NaN);
    return new Date(raw.indexOf('T') === -1 ? raw.slice(0, 10) + 'T00:00:00+09:00' : raw);
  }

  function isUsScheduleEvent(event) {
    var market = String(event && event.market || '').trim().toLowerCase();
    var source = String(event && (event.source || event.provider || '') || '').trim().toLowerCase();
    // /earnings-calendar는 국내 DART와 미국 Finnhub를 함께 반환한다.
    // 제목('$회사명')이나 종목명 추정은 국내 법인명과 충돌할 수 있으므로
    // 명시적인 시장·출처 필드만 신뢰한다.
    return (market === 'us' || market === 'usa' || market === 'foreign')
      && source === 'finnhub';
  }

  function scheduleTitle(value) {
    var title = String(value || '').split('|')[0].trim();
    title = title.replace(/^\$([A-Za-z][A-Za-z0-9.-]*)\s*/, '$1 ');
    return title || '미국 실적 일정';
  }

  function isFinnhubLink(link) {
    return /(?:^|:\/\/)(?:www\.)?finnhub\.io(?:\/|$)/i.test(String(link || ''));
  }

  function scheduleSymbol(item) {
    var explicit = String(item && (item.symbol || item.ticker || item.code) || '')
      .replace(/^US:/i, '').trim().toUpperCase();
    var match = String(item && item.title || '').match(/^\$([A-Za-z][A-Za-z0-9.-]*)\b/);
    return explicit || (match && match[1] ? match[1].toUpperCase() : '');
  }

  function scheduleWatchlistItems() {
    var list = readWatchlist();
    if (list.length) return list;
    try {
      var local = JSON.parse(safeStorageGet(WATCHLIST_KEY) || '[]');
      return Array.isArray(local) ? local : [];
    } catch (error) {
      return [];
    }
  }

  function isWatchlistScheduleEvent(event) {
    var list = scheduleWatchlistItems();
    if (!list.length) return false;
    var symbol = scheduleSymbol(event);
    var title = String(event && event.title || '').toLowerCase();
    return list.some(function (stock) {
      var code = String(stock && (stock.code || stock.stockCode || stock.symbol) || '')
        .replace(/^US:/i, '').trim().toUpperCase();
      var name = String(stock && (stock.name || stock.stockName) || '').trim().toLowerCase();
      return (symbol && code && symbol === code) || (name && title.indexOf(name) !== -1);
    });
  }

  function scheduleIconFallback(image) {
    if (image.getAttribute('data-icon-fallback') !== '1') {
      image.setAttribute('data-icon-fallback', '1');
      image.src = image.src.replace(/\.svg(\?.*)?$/, '.png');
      return;
    }
    image.style.display = 'none';
    var fallback = image.parentNode && image.parentNode.querySelector('[data-icon-initials]');
    if (fallback) fallback.hidden = false;
  }

  function scheduleIconHtml(item) {
    var symbol = scheduleSymbol(item);
    if (!symbol) return '';
    return '<span class="home-us-schedule-icon"><img src="' + STOCK_ICON_BASE + encodeURIComponent(symbol) + '.svg" alt="" loading="lazy" onerror="window.HomeUsScheduleIconFallback(this)">' +
      '<span data-icon-initials hidden>' + escapeHtml(symbol.slice(0, 2)) + '</span></span>';
  }

  function selectUsSchedule(events) {
    var now = new Date();
    var today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    var tomorrow = new Date(today.getTime() + 24 * 60 * 60 * 1000);
    var upcoming = (events || []).filter(function (event) {
      var date = scheduleDate(event && event.start);
      return isUsScheduleEvent(event) && isWatchlistScheduleEvent(event)
        && !isNaN(date.getTime()) && date >= today;
    }).sort(function (a, b) {
      var dateOrder = scheduleDate(a.start) - scheduleDate(b.start);
      return dateOrder || String(a.title || '').localeCompare(String(b.title || ''));
    });
    var todayItems = upcoming.filter(function (event) { return scheduleDate(event.start) < tomorrow; });
    if (todayItems.length) return { items: todayItems, today: true };
    if (!upcoming.length) return { items: [], today: false };
    var firstDate = scheduleDate(upcoming[0].start).toDateString();
    return {
      items: upcoming.filter(function (event) { return scheduleDate(event.start).toDateString() === firstDate; }),
      today: false
    };
  }

  function scheduleTime(value) {
    var date = scheduleDate(value);
    if (isNaN(date.getTime())) return '';
    var allDay = String(value || '').indexOf('T') === -1;
    var parts = new Intl.DateTimeFormat('ko-KR', {
      timeZone: 'Asia/Seoul', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', hour12: true
    }).formatToParts(date).reduce(function (map, part) {
      map[part.type] = part.value;
      return map;
    }, {});
    if (allDay) return parts.month + '.' + parts.day;
    return parts.month + '.' + parts.day + ' ' + parts.dayPeriod + ' ' + parts.hour + ':' + parts.minute;
  }

  function renderUsSchedule(selection) {
    var mount = document.getElementById('homeDisclosureList');
    if (!mount) return;
    setDisclosureHeader('us', '');
    if (!selection.items.length) {
      stopDisclosureTicker();
      setDisclosureVisible(false);
      mount.innerHTML = '<p class="home-card-state">미국 예정 일정이 없습니다.</p>';
      return;
    }
    setDisclosureVisible(true);
    mount.classList.add('home-scoreboard-list');
    function renderItem(item) {
      var link = isFinnhubLink(item.link) ? '' : global.NineUI.safeUrl(item.link);
      var rowStart = link
        ? '<a class="home-disclosure-row home-us-schedule-row" href="' + escapeHtml(link) + '" target="_blank" rel="noopener" draggable="false">'
        : '<div class="home-disclosure-row home-us-schedule-row home-us-schedule-row-disabled" aria-disabled="true" data-external-link-blocked="finnhub">';
      var rowEnd = link ? '</a>' : '</div>';
      return rowStart
        + '<strong>미국</strong>'
        + '<span class="home-us-schedule-title">' + scheduleIconHtml(item) + '<span>' + escapeHtml(scheduleTitle(item.title)) + '</span></span>'
        + '<time>' + escapeHtml(scheduleTime(item.start)) + '</time>' + rowEnd;
    }
    startDisclosureTicker(selection.items, function (item) {
      mount.innerHTML = renderItem(item);
      mount.classList.remove('is-flipping');
      void mount.offsetWidth;
      mount.classList.add('is-flipping');
    });
  }

  function enableScheduleDrag(list) {
    if (!list || list.getAttribute('data-drag-ready') === '1') return;
    list.setAttribute('data-drag-ready', '1');
    var dragging = false;
    var moved = false;
    var startX = 0;
    var startScroll = 0;
    var suppressClick = false;

    list.addEventListener('pointerdown', function (event) {
      if (event.pointerType === 'mouse' && event.button !== 0) return;
      dragging = true;
      moved = false;
      startX = event.clientX;
      startScroll = list.scrollLeft;
      list.classList.add('is-dragging');
      if (list.setPointerCapture) list.setPointerCapture(event.pointerId);
    });
    // Prevent the browser's native link-drag gesture from taking over the
    // horizontal scroll gesture on schedule anchors.
    list.addEventListener('dragstart', function (event) {
      event.preventDefault();
    });
    list.addEventListener('pointermove', function (event) {
      if (!dragging) return;
      var delta = event.clientX - startX;
      if (Math.abs(delta) > 4) moved = true;
      if (!moved) return;
      event.preventDefault();
      list.scrollLeft = startScroll - delta;
    }, { passive: false });
    function finishDrag(event) {
      if (!dragging) return;
      dragging = false;
      list.classList.remove('is-dragging');
      if (moved) suppressClick = true;
      if (event && list.releasePointerCapture) {
        try { list.releasePointerCapture(event.pointerId); } catch (error) {}
      }
    }
    list.addEventListener('pointerup', finishDrag);
    list.addEventListener('pointercancel', finishDrag);
    // 일부 모바일 WebView에서는 Pointer Events가 스크롤 컨테이너에서
    // 안정적으로 전달되지 않으므로 Touch Events도 함께 지원한다.
    list.addEventListener('touchstart', function (event) {
      if (!event.touches || !event.touches.length) return;
      var touch = event.touches[0];
      dragging = true;
      moved = false;
      startX = touch.clientX;
      startScroll = list.scrollLeft;
      list.classList.add('is-dragging');
    }, { passive: true });
    list.addEventListener('touchmove', function (event) {
      if (!dragging || !event.touches || !event.touches.length) return;
      var delta = event.touches[0].clientX - startX;
      if (Math.abs(delta) > 4) moved = true;
      if (!moved) return;
      event.preventDefault();
      list.scrollLeft = startScroll - delta;
    }, { passive: false });
    function finishTouch(event) {
      if (!dragging) return;
      finishDrag({ pointerId: null });
      if (event && moved) suppressClick = true;
    }
    list.addEventListener('touchend', finishTouch, { passive: true });
    list.addEventListener('touchcancel', finishTouch, { passive: true });
    list.addEventListener('click', function (event) {
      if (!suppressClick) return;
      event.preventDefault();
      event.stopPropagation();
      suppressClick = false;
    }, true);
  }

  function loadUsSchedule() {
    var cached = readTimedCache(US_SCHEDULE_CACHE_KEY, 10 * 60 * 1000);
    if (cached) renderUsSchedule(selectUsSchedule(cached.data));
    var now = new Date();
    var nextMonth = new Date(now.getFullYear(), now.getMonth() + 1, 1);
    var months = [
      { year: now.getFullYear(), month: now.getMonth() + 1 },
      { year: nextMonth.getFullYear(), month: nextMonth.getMonth() + 1 }
    ];
    Promise.all(months.map(function (period) {
      if (window.EarningsCalendarFeed) return window.EarningsCalendarFeed.month(period.year, period.month);
      return global.NineHttp.json(EARNINGS_CALENDAR_URL + '?year=' + period.year + '&month=' + period.month, {timeoutMs:15000})
        .then(function (payload) { return Array.isArray(payload) ? payload : (payload && payload.data) || []; })
        .catch(function () { return []; });
    })).then(function (groups) {
      var merged = [];
      groups.forEach(function (group) { merged = merged.concat(group); });
      writeTimedCache(US_SCHEDULE_CACHE_KEY, merged);
      renderUsSchedule(selectUsSchedule(merged));
    }).catch(function () {
      if (!cached) renderUsSchedule({ items: [], today: false });
    });
  }

  function loadDomesticDisclosures() {
    setDisclosureHeader('domestic', '최근 7일');
    global.NineHttp.json(WATCHLIST_DISCLOSURES_URL, {
      timeoutMs:12000, private:true, fetchOptions:{credentials:'include', cache:'no-store'}
    })
      .then(function (payload) {
        var data = payload && payload.data ? payload.data : {};
        var items = (Array.isArray(data.items) ? data.items : []).filter(function (item) { return !isRoutineDisclosure(item); });
        var watchlistCount = Number(data.watchlistCount || 0);
        setDisclosureHeader('domestic', '최근 7일 · ' + items.length + '건');
        renderDisclosures(items, watchlistCount
          ? '최근 한 주 관심종목 공시가 없습니다.'
          : '국내 관심종목을 등록하면 최근 한 주 공시가 표시됩니다.');
      })
      .catch(function (error) {
        if (error && error.status === 401) {
          setDisclosureHeader('domestic', '로그인 필요');
          renderDisclosureLogin();
          return;
        }
        renderDisclosures([], '관심종목 공시를 불러오지 못했습니다. 잠시 후 다시 확인해 주세요.');
      });
  }

  function loadDisclosures() {
    var market = currentDisclosureMarket();
    if (disclosureMarket === market) return;
    disclosureMarket = market;
    if (market === 'us') loadUsSchedule();
    else loadDomesticDisclosures();
    if (!disclosureMarketTimer) {
      disclosureMarketTimer = setInterval(function () {
        if (!document.hidden && currentDisclosureMarket() !== disclosureMarket) loadDisclosures();
      }, 60 * 1000);
    }
  }

  function init(options) {
    if (!options || !options.dashboard || options.dashboard.getAttribute('data-widgets-ready') === '1') return;
    context = options;
    if (options.layoutStorage && typeof options.layoutStorage.get === 'function'
      && typeof options.layoutStorage.set === 'function') {
      layoutStorage = options.layoutStorage;
    }
    wireDisclosureModal();
    if (!buildRegistry(options)) return;
    mountSplitHandle();
    mountTickerHandle();
    options.dashboard.setAttribute('data-widgets-ready', '1');
    global.addEventListener('home-market-change', function () {
      loadDisclosures();
      syncEconomicHeight();
    });
    applyState(loadState());
    syncEconomicHeight();
    if (typeof ResizeObserver === 'function' && registry['market-summary']) {
      var observer = new ResizeObserver(syncEconomicHeight);
      observer.observe(registry['market-summary']);
    }
    window.addEventListener('resize', syncEconomicHeight);
    loadDisclosures();
  }

  global.HomeDashboardWidgets = { init: init, storageKey: STORAGE_KEY };
  global.HomeUsScheduleIconFallback = scheduleIconFallback;
})(window);
