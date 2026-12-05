/**
 * 전략검색 위젯
 *
 * 카테고리(전략)를 탭으로 여러 개 보여주는 틀 - 지금은 "저평가 종목" 1개뿐이지만 계속
 * 추가될 예정이라 탭 구조를 유지한다(2026-08 사용자 피드백: "전략검색은 냅두고 10개를
 * 1개로 줄이는 거였지, 페이지 자체를 저평가 종목으로 박아버리라는 게 아니었다").
 * scripts/cloud-vm/strategy_scan.py가 내려주는 categories(카테고리id -> {name,
 * methodology, sectors}) 그대로 탭 목록을 만든다 - 서버 쪽 카테고리가 늘거나 줄어도 이
 * 파일을 고칠 필요가 없다(js/pattern-scan.js와 동일한 설계 원칙).
 *
 * "저평가 종목" 카테고리의 판정 기준(품질 게이트: 펀더멘탈 점수, 가격 게이트: 120일 이평
 * 대비 이격도)은 strategy_scan.py 참고. 결과는 WICS 대분류 섹터별로 묶여 오므로, 카테고리
 * 안에서는 전체 결과를 하나의 순위표로 평탄화해 보여준다. ETF·배당주와 같은
 * 목록형 결과 컴포넌트를 재사용하고, 섹터는 행의 컬럼으로 표시한다.
 *
 * 리스트는 VM(strategy_scan.py)이 하루 1회 미리 스캔해둔 결과(?strategyScan=1)를 그대로
 * 보여준다(가벼움) - js/pattern-scan.js와 동일한 패턴.
 */
(function (global) {
  'use strict';

  var GAS_TICKER_URL = 'https://script.google.com/macros/s/AKfycbzhKxOqOzw6N1xjW0Jhj5tlbiN0PMRdrQQD6nORBTlP0NDAOvtKfidHU2xwMAbV33mOuQ/exec';
  var CONTAINER_SELECTOR = '#strategy-search';
  var FETCH_TIMEOUT_MS = 15000;
  var STOCK_ICON_BASE = ((typeof NineAsset !== 'undefined' && NineAsset.base) || 'https://goodbyestarwars.github.io/tistory-ticker/') + 'img/stock-icons/';
  // 종목분석 상세 페이지 - js/stock-search-panel.js·js/watchlist.js와 동일한 이동 방식
  // (?code=&name=). 펀더멘탈(PER·PBR·DART 재무)·차트·수급을 바로 확인할 수 있어 "왜 이
  // 종목이 뽑혔는지" 근거를 확인하기 가장 가까운 기존 페이지다.
  var STOCK_DETAIL_PAGE = '/page/foreign-flow';

  var scanData = null;
  var activeKey = null;
  var refreshTimer = null;
  var scanRequestPending = false;
  var pendingCategories = {};
  var PENDING_REFRESH_MS = 60000;
  var activeEtfSort = 'return1m';
  var activeEtfFilters = { major: '', middle: '', leverage: '' };
  var activeDividendSort = 'yield';
  var activeDividendMarket = '';
  var etfSearchQuery = '';
  // 2026-08-20: 국민연금 보유종목 - 어제는 표시 개수를 상위 100개로 서버에서 잘랐는데,
  // "1000개는 과하다, %로 자르자"는 사용자 요청으로 지분율 기준 필터로 바꿨다. 서버는
  // 다시 전종목(NPS_TOP_N=None)을 다 내려주고, 렌더링할 행 수는 여기 클라이언트에서
  // 지분율 구간(activeNpsRangeIndex, 2026-08-22부터 누적 임계값 대신 구간 방식)으로
  // 좁힌다 - 구간을 바꿔도 서버 재호출 없이 즉시 다시 그린다(ss-dividend-sort-select와
  // 동일한 클라이언트 재렌더 패턴).
  // NPS_RENDER_CAP은 임계값을 아무리 낮게 잡아도(예: 1% 이상) 어제 같은 대량 렌더 멈춤이
  // 다시 생기지 않도록 거는 안전판이다 - 실제로 이 상한에 걸릴 일은 거의 없을 것으로
  // 예상하지만(5% 이상만 해도 5%룰 신고 종목 규모인 100~150개 안팎으로 추정) 값 분포를
  // 정확히 검증하지 않았으므로 방어적으로 남겨둔다.
  // 2026-08-22: "5% 이상"류 누적 임계값 대신 구간(1~3%/3~5%/5~8%/8~10%/10% 이상)으로
  // 변경 - 누적식이면 하위 구간을 넓혀도 상위권 종목(순위 1~5위 등)이 그대로 맨 위에
  // 남아 "안 바뀐 것처럼" 보인다는 사용자 지적 반영. 반개구간([min, max))으로 겹치지
  // 않게 나누고, 마지막 구간만 상한 없이 10% 이상 전부를 포함한다.
  var NPS_RANGE_OPTIONS = [
    { min: 1, max: 3, label: '1% ~ 3%' },
    { min: 3, max: 5, label: '3% ~ 5%' },
    { min: 5, max: 8, label: '5% ~ 8%' },
    { min: 8, max: 10, label: '8% ~ 10%' },
    { min: 10, max: null, label: '10% 이상' },
  ];
  var activeNpsRangeIndex = 2; // 기본값: 5% ~ 8%(예전 기본값 "5% 이상"과 가장 근접한 구간)
  var npsSortByStreak = false;
  var NPS_RENDER_CAP = 300;
  // 2026-11-27 쌍끌이 매수 탭의 화면 필터(서버 응답은 그대로): 외국인·기관 연속 최소 일수와 종목명/코드 검색.
  var dualFlowFilters = { foreign: 1, institution: 1, priceUp: false, foreignRising: false, institutionRising: false };
  var dualFlowQuery = '';
  var dualFlowTotal = 0;
  var DUAL_FLOW_DAY_OPTIONS = [1, 2, 3, 5, 10];
  function stockIconHtml(code, cls) {
    if (!code) return '';
    var iconCode = String(code).replace(/^US:/i, '').toUpperCase();
    var iconClass = cls || 'ss-stock-icon';
    return '<img class="' + iconClass + '" data-icon-code="' + escapeAttr(iconCode)
      + '" data-icon-market="domestic" src="' + STOCK_ICON_BASE + encodeURIComponent(iconCode)
      + '.svg" alt="" loading="lazy" onerror="window.StockIconFallback ? window.StockIconFallback(this) : (window.__stockIconFallback ? window.__stockIconFallback(this) : this.style.display=\'none\')">';
  }
  var ETF_PROVIDER_PREFIXES = [
    ['KODEX', '삼성자산운용'], ['TIGER', '미래에셋자산운용'], ['ACE', '한국투자신탁운용'],
    ['HANARO', 'NH-Amundi자산운용'], ['RISE', 'KB자산운용'], ['KBSTAR', 'KB자산운용'],
    ['PLUS', '한화자산운용'], ['ARIRANG', '한화자산운용'], ['SOL', '신한자산운용'],
    // KIWOOM consolidated the former KOSEF/HEROES ETF brands on 2025-01-14.
    // Keep historical prefixes for older scanner snapshots and cached names.
    ['KIWOOM', '키움투자자산운용'], ['KOSEF', '키움투자자산운용'],
    ['히어로즈', '키움투자자산운용'], ['HEROES', '키움투자자산운용'],
    ['TIMEFOLIO', '타임폴리오자산운용'], ['1Q', '하나자산운용'],
    ['FOCUS', '브이아이자산운용']
  ];

  function init() {
    var container = document.querySelector(CONTAINER_SELECTOR);
    if (!container) return;
    pendingCategories = {};
    pendingCategories.earningsGrowth = {
      name: '실적 우상향 · 저부채',
      methodology: 'DART 실제 공시 기준으로 최근 3개년 매출·영업이익이 연속 증가하고, 최신 확정 분기도 성장했으며 부채비율이 100% 이하인 종목을 표시합니다. VM 전략 스캔 결과가 준비되면 목록이 자동으로 갱신됩니다.',
      sectors: {},
      pending: true,
    };
    container.innerHTML = global.NineUI.state('loading', '불러오는 중...', 'ss-hint');
    loadScan(container);
    if (refreshTimer) global.clearInterval(refreshTimer);
    refreshTimer = global.setInterval(function () {
      if (document.hidden || !container.isConnected) return;
      if (hasPendingCategories(scanData)) loadScan(container);
    }, PENDING_REFRESH_MS);
  }

  function loadScan(container, options) {
    if (scanRequestPending) return;
    scanRequestPending = true;
    options = options || {};
    global.NineAPI.strategyScan({request:StrategySearch.fetchJson})
      .then(function (data) {
        scanData = normalizeScanData(data);
        var keys = Object.keys((scanData && scanData.categories) || {});
        if (!keys.length) {
          scanData.categories.undervalued = {
            name: '재무건전 장기 눌림', methodology: '저평가 전략검색', sectors: {},
          };
          scanData.categories.dividend = { name: '배당주', methodology: '배당 전략검색', sectors: {} };
        }
        var serverHasEarningsGrowth = !!scanData.categories.earningsGrowth;
        Object.keys(pendingCategories).forEach(function (key) {
          if (!scanData.categories[key]) scanData.categories[key] = pendingCategories[key];
        });
        if (!Object.keys(scanData.categories).length) scanData.categories.undervalued = {
          name: '재무건전 장기 눌림', methodology: '저평가 전략검색', sectors: {},
        };
        var hasRows = Object.keys(((scanData.categories.earningsGrowth || {}).sectors) || {}).some(function (sector) {
          return ((scanData.categories.earningsGrowth.sectors[sector] || {}).matches || []).length > 0;
        });
        if (hasRows || serverHasEarningsGrowth) {
          delete pendingCategories.earningsGrowth;
          scanData.categories.earningsGrowth.pending = false;
        }
        keys = Object.keys(scanData.categories);
        if (!activeKey || keys.indexOf(activeKey) === -1) activeKey = keys[0];
        var hadShell = !!container.querySelector('#ssTabs');
        if (hadShell) {
          if (!options.silent) renderAll(container);
          else renderPendingCategory(container);
          return;
        }
        container.innerHTML = buildShell();
        wireContainer(container);
        renderAll(container);
      })
      .catch(function () {
        if (container.querySelector('#ssTabs')) {
          scanData = scanData || { categories: {} };
          Object.keys(pendingCategories).forEach(function (key) {
            if (!scanData.categories[key]) scanData.categories[key] = pendingCategories[key];
          });
          renderAll(container);
        } else {
          container.innerHTML = '<div class="ss-error">스캔 결과를 불러오지 못했어요. 잠시 후 다시 시도해주세요.</div>';
        }
      })
      .finally(function () { scanRequestPending = false; });
  }

  function hasPendingCategories(data) {
    var categories = data && data.categories || {};
    return Object.keys(categories).some(function (key) { return categories[key] && categories[key].pending; });
  }

  function renderPendingCategory(container) {
    var category = scanData && scanData.categories && scanData.categories.earningsGrowth;
    if (!category || !category.pending) return;
    var hasRows = Object.keys(category.sectors || {}).some(function (sector) {
      return ((category.sectors[sector] || {}).matches || []).length > 0;
    });
    if (hasRows) {
      category.pending = false;
      delete pendingCategories.earningsGrowth;
    }
    renderTabs(container);
    if (activeKey === 'earningsGrowth') renderCards(container);
  }

  // Older VM/GAS caches still contain four separate etf_1m/3m/6m/12m
  // categories. Merge them on the client so the UI remains correct until the
  // next strategy scan has written the new combined schema.
  function normalizeScanData(data) {
    data = data || {};
    data.categories = data.categories || {};
    // ETN은 현재 화면에서 제공하지 않는다. 백엔드 응답에 ETN 카테고리가
    // 남아 있어도 프론트 결과에는 노출하지 않는다.
    delete data.categories.etnReturn;
    var periods = ['1m', '3m', '6m', '12m'];
    if (data.categories.etfReturn) {
      periods.forEach(function (period) { delete data.categories['etf_' + period]; });
      Object.keys(data.categories.etfReturn.sectors || {}).forEach(function (sector) {
        var group = data.categories.etfReturn.sectors[sector] || {};
        group.matches = (group.matches || []).filter(function (row) { return !isEtnProduct(row); });
      });
      return data;
    }

    var merged = {};
    periods.forEach(function (period) {
      var category = data.categories['etf_' + period];
      if (!category || !category.sectors) return;
      Object.keys(category.sectors).forEach(function (sector) {
        var group = category.sectors[sector] || {};
        (group.matches || []).forEach(function (row) {
          if (isEtnProduct(row)) return;
          var key = row.code || row.name;
          if (!key) return;
          if (!merged[key]) {
            merged[key] = {};
            Object.keys(row).forEach(function (field) { merged[key][field] = row[field]; });
          }
          merged[key]['returnRate' + period + 'Pct'] = row.returnRatePct;
          merged[key]['return' + period.toUpperCase() + 'Label'] = period;
        });
      });
    });

    if (Object.keys(merged).length) {
      var rows = Object.keys(merged).map(function (key) { return merged[key]; });
      rows.sort(function (a, b) {
        var ar = a.returnRate1mPct == null ? -Infinity : Number(a.returnRate1mPct);
        var br = b.returnRate1mPct == null ? -Infinity : Number(b.returnRate1mPct);
        return br - ar;
      });
      data.categories.etfReturn = {
        name: 'ETF 수익률 상위',
        methodology: '1개월 누적수익률 기준 상위 ETF이며, 각 종목의 1개월·3개월·6개월·12개월 누적수익률을 함께 표시합니다.',
        sectors: { ETF: { name: 'ETF', matches: rows } }
      };
      periods.forEach(function (period) { delete data.categories['etf_' + period]; });
    }
    if (data.categories.etfReturn && data.categories.etfReturn.sectors) {
      Object.keys(data.categories.etfReturn.sectors).forEach(function (sector) {
        var group = data.categories.etfReturn.sectors[sector] || {};
        group.matches = (group.matches || []).filter(function (row) { return !isEtnProduct(row); });
      });
    }
    return data;
  }

  function isEtnProduct(item) {
    var text = String(item && (item.name || item.productName || item.itmsNm || item.productKind) || '');
    return /(^|[^A-Z])ETN([^A-Z]|$)/i.test(text);
  }

  function buildShell() {
    // 페이지 제목은 Tistory 글 제목으로 한 번만 표시한다. 위젯 안에서
    // 같은 제목을 다시 출력하면 "전략은 두뇌다." 제목이 중복된다.
    return ''
      + '<div class="ss-control-card ui-content-block">'
      + '<div class="ss-intro">'
      + '<p>전략 조건으로 후보군을 찾고, 차트와 종목분석에서 진입 여부를 별도로 확인합니다.</p>'
      + '</div>'
      + '<div class="ss-head">'
      + '<div class="ss-tabs" id="ssTabs"></div>'
      + '<div class="ss-meta" id="ssMeta"></div>'
      // 어떤 값이 스캔 시점이고 어떤 값이 지금인지 한 줄로 밝힌다(patchLivePrices가 채운다).
      + '<div class="ss-price-basis-note" id="ssPriceBasis"></div>'
      // 스캔 대비 갭 도구 - 실시간 값이 도착해야 의미가 생기므로 그때까지 숨겨둔다
      // (patchLivePrices -> applyGapView가 켠다).
      + '<div class="ss-gap-tools" id="ssGapTools" hidden>'
      + '<label>스캔 대비 <select data-gap-filter>'
      + '<option value="">전체</option>'
      + '<option value="down">아직 안 오른 것(스캔가 이하)</option>'
      + '<option value="lt3">+3% 미만</option>'
      + '</select></label>'
      + '<label>정렬 <select data-gap-sort>'
      + '<option value="">스캔 순위</option>'
      + '<option value="asc">스캔 대비 낮은 순</option>'
      + '<option value="desc">스캔 대비 높은 순</option>'
      + '</select></label>'
      + '<span class="ss-gap-count" data-gap-count></span>'
      + '</div>'
      + '</div>'
      + '</div>'
      + '<div class="ss-methodology" id="ssMethodology"></div>'
      + '<div id="ssCards"></div>';
  }

  function categoryKeys() {
    var keys = Object.keys(scanData.categories).filter(function (key) { return key !== 'etnReturn'; });
    return keys.indexOf('earningsGrowth') === -1 ? keys.concat(['earningsGrowth']) : keys;
  }

  function categoryLabel(key, category) {
    if (key === 'undervalued') return '재무건전 장기 눌림';
    if (key === 'etfReturn') return 'ETF';
    return (category && category.name) || key;
  }

  function renderAll(container) {
    renderTabs(container);
    renderMeta(container);
    renderMethodology(container);
    renderCards(container);
  }

  function renderTabs(container) {
    var tabsEl = container.querySelector('#ssTabs');
    if (!tabsEl) return;
    tabsEl.innerHTML = categoryKeys().map(function (key) {
      var c = scanData.categories[key];
      return '<button type="button" class="ss-tab' + (key === activeKey ? ' active' : '') + '" data-key="' + key + '"'
        + (c && c.pending ? ' aria-label="실적 우상향 · 저부채, 스캔 대기 중"' : '') + '>'
        + escapeHtml(categoryLabel(key, c)) + (c && c.pending ? ' <span class="ss-tab-pending">준비 중</span>' : '') + '</button>';
    }).join('');
  }

  // 탭 전환 클릭과 종목 행 클릭(종목분석 이동)을 컨테이너 하나에 위임한다 - renderCards()가
  // 매번 innerHTML을 새로 그려도 이 리스너는 컨테이너 자체에 붙어있어 재등록할 필요가 없다.
  function wireContainer(container) {
    // ETF 검색창은 renderCards()가 매 입력마다 innerHTML을 통째로 다시 그려서, 그냥
    // 두면 입력창 자체가 새 DOM으로 교체돼 포커스·커서 위치가 날아간다 - 입력 직후
    // 커서 위치를 기억해뒀다가 재렌더링 후 같은 자리에 되돌려준다.
    function applyEtfSearch(searchInput) {
      etfSearchQuery = searchInput.value;
      var cursor = searchInput.selectionStart;
      renderCards(container);
      var nextInput = container.querySelector('.ss-etf-search-input');
      if (nextInput) {
        nextInput.focus();
        try { nextInput.setSelectionRange(cursor, cursor); } catch (e) { /* 일부 입력 타입은 미지원 */ }
      }
    }
    // 한글 등 조합형 입력(IME)은 자모를 하나씩 합쳐 완성되는데, 조합이 끝나기 전
    // (compositionend 전)에 DOM을 다시 그리면 브라우저가 조합 중이던 글자를 잃어버려
    // "헬스케어"가 "헤ㄹㅋ케ㅇㅓ"처럼 자모가 낱개로 흩어져 버린다(2026-08-14 사용자
    // 스크린샷 제보). input 이벤트의 isComposing으로 조합 중 여부를 확인해 조합이 끝난
    // 뒤에만 반영한다 - compositionend는 별도로 처리하지 않는다. compositionend
    // 직후 브라우저가 isComposing=false인 input 이벤트를 자동으로 한 번 더 보내주는데,
    // 처음에는 이걸 몰라서 compositionend에서도 한 번 더 반영했다가 글자 하나가
    // 완성될 때마다 재렌더링이 두 번 겹쳐 일어났고, 그 사이에 다음 키 입력이 오면
    // 글자가 씹히는 문제가 있었다(2026-08-14 사용자 재제보 - "한글 조합은 되는데
    // 중간에 글자를 먹네").
    container.addEventListener('input', function (event) {
      var dualInput = event.target.closest ? event.target.closest('.ss-dual-flow-search-input') : null;
      if (dualInput) {
        if (event.isComposing) return;
        dualFlowQuery = dualInput.value;
        var dualCursor = dualInput.selectionStart;
        renderCards(container);
        var nextDual = container.querySelector('.ss-dual-flow-search-input');
        if (nextDual) {
          nextDual.focus();
          try { nextDual.setSelectionRange(dualCursor, dualCursor); } catch (e) { /* 일부 입력 타입은 미지원 */ }
        }
        return;
      }
      var searchInput = event.target.closest ? event.target.closest('.ss-etf-search-input') : null;
      if (!searchInput || event.isComposing) return;
      applyEtfSearch(searchInput);
    });
    container.addEventListener('click', function (event) {
      var tabBtn = event.target.closest ? event.target.closest('.ss-tab') : null;
      if (tabBtn) {
        var key = tabBtn.getAttribute('data-key');
        if (key === activeKey) return;
        activeKey = key;
        renderAll(container);
        return;
      }
      var productTab = event.target.closest ? event.target.closest('.ss-product-tab') : null;
      if (productTab) {
        var productKey = productTab.getAttribute('data-product-key');
        if (productKey && productKey !== activeKey) {
          activeKey = productKey;
          renderAll(container);
        }
        return;
      }
      var watchButton = event.target.closest ? event.target.closest('.ss-watch-toggle') : null;
      if (watchButton) {
        event.preventDefault();
        event.stopPropagation();
        toggleWatchlist(watchButton);
        return;
      }
      // 조건 근접(감시 목록) 행은 카테고리와 무관하게 항상 종목분석으로만 보낸다 -
      // ETF 구성종목·배당 모달은 조건을 통과한 후보에 붙는 기능이다.
      var nearRow = event.target.closest ? event.target.closest('.ss-nearmiss-row') : null;
      if (nearRow) {
        var nearCode = nearRow.getAttribute('data-nearmiss-code');
        if (!nearCode) return;
        global.location.href = STOCK_DETAIL_PAGE + '?code=' + encodeURIComponent(nearCode)
          + '&name=' + encodeURIComponent(nearRow.getAttribute('data-name') || nearCode);
        return;
      }
      var row = event.target.closest ? (event.target.closest('.ss-row') || event.target.closest('.ss-top-card')) : null;
      if (!row) return;
      var code = row.getAttribute('data-code');
      if (!code) return;
      var name = row.getAttribute('data-name') || code;
      // 2026-08-14 요청: ETF 수익률 상위에서 종목(=ETF)을 클릭하면 개별주식 종목분석
      // 대신 ETF가 실제로 어떤 종목을 얼마나 담고 있는지(구성종목·비중)를 보여준다.
      // 다른 카테고리(저평가 종목·배당주)는 기존처럼 종목분석으로 이동.
      if (activeKey === 'etfReturn') {
        openEtfComponentsModal(code, name, findItemByCode(activeKey, code));
        return;
      }
      if (activeKey === 'dividend') {
        openDividendInfoModal(code, name, findItemByCode(activeKey, code));
        return;
      }
      global.location.href = STOCK_DETAIL_PAGE + '?code=' + encodeURIComponent(code) + '&name=' + encodeURIComponent(name);
    });
      container.addEventListener('keydown', function (event) {
      var row = event.target.closest
        ? (event.target.closest('.ss-row') || event.target.closest('.ss-top-card') || event.target.closest('.ss-nearmiss-row'))
        : null;
      if (!row || (event.key !== 'Enter' && event.key !== ' ')) return;
      event.preventDefault();
      row.click();
    });
    container.addEventListener('change', function (event) {
      var etfControl = event.target.closest ? event.target.closest('.ss-etf-control') : null;
      if (etfControl) {
        var field = etfControl.getAttribute('data-etf-filter');
        if (field === 'sort') activeEtfSort = etfControl.value;
        else if (Object.prototype.hasOwnProperty.call(activeEtfFilters, field)) activeEtfFilters[field] = etfControl.value;
        renderCards(container);
        return;
      }
      var dividendSelect = event.target.closest ? event.target.closest('.ss-dividend-sort-select') : null;
      if (dividendSelect) {
        if (dividendSelect.getAttribute('data-dividend-filter') === 'market') activeDividendMarket = dividendSelect.value;
        else activeDividendSort = dividendSelect.value;
        renderCards(container);
        return;
      }
      var dualSelect = event.target.closest ? event.target.closest('.ss-dual-flow-select') : null;
      if (dualSelect) {
        var dualField = dualSelect.getAttribute('data-dual-filter');
        if (typeof dualFlowFilters[dualField] === 'boolean') dualFlowFilters[dualField] = dualSelect.value === 'on';
        else if (Object.prototype.hasOwnProperty.call(dualFlowFilters, dualField)) dualFlowFilters[dualField] = Number(dualSelect.value) || 1;
        renderCards(container);
        var again = container.querySelector('.ss-dual-flow-select[data-dual-filter="' + dualField + '"]');
        if (again) again.focus();
        return;
      }
      if (event.target.matches('.ss-nps-sort-select')) {
        npsSortByStreak = event.target.value === 'streak';
        renderCards(container);
        container.querySelector('.ss-nps-sort-select').focus();
        return;
      }
      var npsSelect = event.target.closest ? event.target.closest('.ss-nps-filter-select') : null;
      if (npsSelect) {
        var rangeIndex = Number(npsSelect.value);
        if (NPS_RANGE_OPTIONS[rangeIndex]) activeNpsRangeIndex = rangeIndex;
        renderCards(container);
      }
    });
  }

  function renderMeta(container) {
    var meta = container.querySelector('#ssMeta');
    if (!meta) return;
    if (!scanData || !scanData.scannedAt) {
      meta.textContent = '아직 스캔 결과가 없어요.';
      return;
    }
    var scanAt = activeKey === 'etfReturn' && scanData.etfScannedAt
      ? scanData.etfScannedAt
      : (activeKey === 'dualFlowBuy' && scanData.dualFlowScannedAt ? scanData.dualFlowScannedAt : scanData.scannedAt);
    var cadence = activeKey === 'etfReturn' ? 'ETF 매일 갱신'
      : activeKey === 'dualFlowBuy' ? '수급 매일 갱신(확정치)' : '전략 주 1회 갱신';
    var text = ((window.NineTime && window.NineTime.updated(scanAt)) || ('스캔 기준시각 ' + scanAt)) + ' · ' + cadence + ' · 전체 대상 ' + (scanData.universe || 0) + '종목';
    if (scanData.skippedIlliquid != null) text += ' · 유동성 부족 제외 ' + scanData.skippedIlliquid + '종목';
    if (scanData.degraded) text += ' · 대체 경로의 저장 결과';
    meta.textContent = text;
  }

  function methodologySummary(key) {
    if (key === 'undervalued') return '재무 조건을 통과한 종목 중 120일선 대비 가격이 눌린 종목을 섹터별로 표시합니다.';
    if (key === 'earningsGrowth') return '매출과 영업이익이 3개년 연속 증가하고 최근 분기에도 성장한 저부채 기업을 표시합니다.';
    if (key === 'dividend') return '과거 현금배당 공시를 기준으로 배당수익률과 주당 현금배당금을 비교합니다.';
    if (key === 'etfReturn') return '기간 수익률과 편입 구성을 비교하는 화면이며, 매수 의견이 아닙니다.';
    // 2026-08-20: "연 1회 공시 스냅샷" 안내는 요약 줄에서 빼고 아래 라벨 줄에만 남겼다.
    if (key === 'nationalPension') return '국민연금이 보유한 국내주식을 지분율 기준으로 골라 표시합니다.';
    if (key === 'dualFlowBuy') return '가장 최근 거래일에 외국인과 기관이 함께 순매수한 종목을 오래 이어서 사들인 순으로 표시합니다.';
    // 2026-09-04: 요약은 "이 화면이 무엇인지" 한 문장까지만 한다. 35%·70%·60%·30종목을
    // 요약과 본문이 둘 다 말하고 있어서 같은 숫자를 두 번 읽어야 했다 - 숫자는 아래
    // 라벨 줄이 전부 들고 있으므로 여기서는 뺀다.
    if (key === 'targetPriceGap') return '같은 업종의 PER·PBR 중앙값에 견줘 저평가된 종목의 6~12개월 참고 목표주가입니다.';
    return '전략 조건으로 후보군을 탐색하고, 세부 기준을 확인합니다.';
  }

  // 2026-08-22 요청: "조건 자세히" 접이식 토글 제거하고 차트검색(js/pattern-scan.js의
  // .ps-tab-desc)처럼 요약+전체 조건을 항상 펼쳐서 보여준다 - 조건을 숨기지 않는다는
  // 취지는 그대로, 클릭해서 펼치는 단계만 없앤 것.
  /* 서버(scripts/cloud-vm/strategy_scan.py의 methodology())가 "라벨\t내용" 줄들로 보낸다.
     탭은 산문에 절대 안 나오는 문자라 안전하게 쪼갤 수 있고, 탭이 없는 줄은 라벨 없는
     문단으로 그대로 그린다 - 예전 형식(한 덩어리 문자열)이나 GAS 캐시에 남은 옛 응답도
     깨지지 않는다. */
  function methodologyRowsHtml(text) {
    return String(text).split('\n').map(function (line) {
      var tab = line.indexOf('\t');
      if (tab === -1) return '<p class="ss-methodology-line">' + escapeHtml(line) + '</p>';
      return '<p class="ss-methodology-line">'
        + '<b class="ss-methodology-label">' + escapeHtml(line.slice(0, tab)) + '</b>'
        + escapeHtml(line.slice(tab + 1)) + '</p>';
    }).join('');
  }

  function renderMethodology(container) {
    var box = container.querySelector('#ssMethodology');
    if (!box) return;
    var cat = scanData.categories[activeKey];
    var full = (cat && cat.methodology) || '상세 조건 정보가 없습니다.';
    if (activeKey === 'undervalued') full = '';
    var guide = {"undervalued":"의미\t‘장기’는 120거래일 평균가(약 6개월)를 비교 기준으로 쓴다는 뜻입니다. 120일 연속 하락·눌림을 요구하지 않습니다.\n판정\t종가 ÷ 최근 120거래일 종가 평균 × 100 ≤ 90. 예: 평균가 10,000원이면 종가 9,000원 이하입니다. DART ROE·부채비율로 계산한 재무점수(ROE 60%·부채비율 40%) 60점 이상을 동시에 충족해야 합니다.\n제외\t일봉 120개 미만, 주가 1,000원 미만, 최근 20거래일 평균 거래대금 10억원 미만, 서비스 테마 분류는 제외합니다.\n선정\t전체 통과자가 20개 이하면 그대로 둡니다. 20개 초과 시 점수≥70 → 점수≥80·이격도≤85 → 점수≥90·이격도≤80 → 점수≥90·이격도≤75 → 점수100·이격도≤75 순으로 강화하며, 20개 이하가 되는 단계에서 멈춥니다. 마지막 단계에도 20개를 넘으면 모두 유지합니다. 섹터 안에서는 재무점수 높은 순, 동점이면 이격도 낮은 순입니다. 섹터당 5개 고정 제한은 현재 적용하지 않습니다. 조건 근접은 통과 후보와 별도입니다.\n해석\t이 전략은 PER·PBR을 선정 조건으로 쓰지 않습니다. 기업 가치보다 싼지를 판정하는 ‘저평가’가 아니라 평균가 대비 가격 하락을 찾습니다. 기준값은 수익성 검증이 끝난 공식이 아닙니다.\n재무점수\tROE가 15% 이상/10% 이상/5% 이상/0% 이상/0% 미만이면 100/80/60/40/20점, 부채비율이 50% 이하/100% 이하/150% 이하/200% 이하/200% 초과면 100/80/60/40/20점입니다. ROE점수×0.6+부채점수×0.4를 반올림합니다. 한 항목만 결측이면 그 항목은 50점, 둘 다 없으면 제외합니다.","dividend":"읽는 법\t배당수익률 = 공시된 주당 현금배당금 ÷ 가격 × 100. 예: 1,000원 배당·가격 20,000원이면 5%입니다. 과거 결산 배당이며 다음 배당의 확정 수익률이 아닙니다.\n선정 범위\t현금배당이 확인된 보통주의 비교 목록입니다. 높은 배당률·배당성향 하한·3년 이익 증가를 필수 조건으로 요구하지 않습니다. 결산연도와 가격 기준시점을 함께 보세요.","targetPriceGap":"읽는 법\t목표가 여력 = (참고 목표가 ÷ 가격 − 1) × 100. 예: 가격 10,000원·목표가 12,000원이면 20%입니다. PER은 이익 대비, PBR은 자본 대비 가격 배수입니다.\n비교 방식\t계산은 기존 WICS 섹터의 유효 표본 5개 이상(화면 업종은 KRICS)에서 PER·PBR 중앙값을 사용합니다. 현재 배수와 중앙값의 차이 중 35%만 반영한 부분 수렴 목표가이며 전부 수렴한다고 가정하지 않습니다.\n보정·선정\t자체 목표가가 KIS 애널리스트 목표가보다 높으면 그 목표가까지 거리의 70%로 낮춰 참고합니다. 최종 여력 20~60% 범위, 큰 순 최대 30개입니다. 실제 기업가치 확정값이나 도달 보장이 아닙니다.","dualFlowBuy":"읽는 법\t쌍끌이 연속은 가장 최근 거래일부터 같은 날 외국인과 기관이 모두 순매수한 날이 이어진 일수입니다. 외국인·기관 연속은 각 주체 혼자 순매수가 이어진 일수이며 쌍끌이보다 길 수 있습니다. 금액은 일별 순매수 주수 × 종가의 합으로 추정한 값입니다.\n해석\t같은 방향의 수급을 확인하는 목록이며 상승을 예측하거나 매수를 권하는 조건이 아닙니다. 확정 수급 기준이라 당일 장중 값과 다를 수 있습니다.","nationalPension":"읽는 법\t보유 지분율은 해당 회사 전체 주식 중 국민연금 몫입니다. 펀드 내 비중과 다른 수치입니다. 공개된 연말 보유자료를 쓰므로 현재 실시간 보유량이 아닙니다.\n수급 비교\t연속 순매수는 ‘연기금 등’ 집계의 연속 거래일 수입니다. 국민연금 단독 매매가 아니며 연말 보유율이 증가했다는 뜻도 아닙니다. 보유 기준일과 수급 기준일을 따로 확인하고 결측은 미확인으로 봅니다.","earningsGrowth":"읽는 법\t연간 매출과 영업이익 각각 3개 결산연도 값이 모두 양수이며 해마다 커져야 합니다(예: 100→120→150). 최신 단독 3개월도 전년 같은 분기보다 두 항목 모두 증가해야 합니다. 누적 실적과 섞지 않습니다.\n재무 조건\t최근 연간 부채총계 ÷ 자본총계 × 100이 0~100%여야 합니다. 금융업은 부채 구조가 달라 제외합니다. 최신 보고서 결측·반영 대기를 임의 추정해 통과시키지 않습니다.\n해석\t과거 실적 증가를 확인하는 조건입니다. 향후 성장이나 주가 상승을 예측하는 점수가 아닙니다."};
    if (guide[activeKey]) full += (full ? '\n' : '') + guide[activeKey];
    box.innerHTML = '<p class="ss-methodology-summary">' + escapeHtml(methodologySummary(activeKey)) + '</p>'
      + '<div class="ss-methodology-full">' + methodologyRowsHtml(full) + '</div>';
  }

  // 분기가 여러 개라 각 분기 끝에서 부르지 않고 한 겹 감싼다 - 새 카테고리를 추가해도
  // 실시간 갱신을 빠뜨리지 않는다.
  function renderCards(container) {
    renderCardsInner(container);
    insertTopCards(container);
    appendNearMisses(container);
    wireGapTools(container);
    patchLivePrices(container);
  }

  // ---- 대표 후보 TOP 3 (2026-10-04) ----
  // 표를 카드로 바꾸는 것이 아니라, 표 위에 "가장 먼저 볼 종목 3개"만 하이라이트로 얹는다. 표(전체 후보·정렬·필터·관심등록·
  // 클릭)는 그대로고, 카드는 표가 쓰는 같은 데이터·같은 순서의 앞 3개를 재사용한다(새 데이터 소스·순위 로직 없음).
  // 현재가·등락률은 표와 같은 실시간 갱신(patchLivePrices)을 받고, 순위·전략 KPI는 스캔 시점 값이다.
  function topCandidates(key) {
    if (key === 'undervalued' || key === 'targetPriceGap' || key === 'earningsGrowth' || key === 'dualFlowBuy') return allMatches(key);
    if (key === 'etfReturn') return sortEtfMatches(etfFilteredMatches(key));
    if (key === 'dividend') return sortedDividendMatches();
    if (key === 'nationalPension') {
      var range = NPS_RANGE_OPTIONS[activeNpsRangeIndex];
      return allMatches('nationalPension').sort(function (a, b) { return (b.holdingPct || 0) - (a.holdingPct || 0); })
        .filter(function (item) {
          var pct = item.holdingPct || 0;
          return pct >= range.min && (range.max == null || pct < range.max);
        });
    }
    return [];
  }

  // 전략별 핵심 KPI 2개 + 보조 1줄. 데이터에 없는 값(국민연금 지분 변화, ETF 총보수 등)은 만들지 않고 있는 값으로 대신한다.
  function topKpis(key, item) {
    function kpi(label, value, cls) { return { label: label, value: value, cls: cls || '' }; }
    function pctSigned(v) { return global.NineUI.signedPercent(v, { digits: 1, missing: '—' }); }
    var sub = [];
    if (key === 'undervalued') {
      var dis = item.disparity != null ? Number(item.disparity) - 100 : null;
      if (item.debtRatio != null) sub.push('부채비율 ' + fmtPct(item.debtRatio));
      if (item.fundamentalScore != null) sub.push('재무점수 ' + fmt(item.fundamentalScore));
      if (analystTargetPriceText(item)) sub.push(analystTargetPriceText(item));
      return { kpis: [kpi('120일선 대비', pctSigned(dis), dis == null ? '' : chgClass(dis)), kpi('ROE', fmtPct(item.roe))], sub: sub.join(' · ') };
    }
    if (key === 'earningsGrowth') {
      if (item.debtRatio != null) sub.push('부채비율 ' + fmtPct(item.debtRatio));
      if (item.annualYears && item.annualYears.length === 3) {
        sub.push(item.annualYears[0] + '~' + item.annualYears[2] + '년 매출·영업익 연속 증가');
      }
      return {
        kpis: [
          kpi('영업익 전년동기', pctSigned(item.latestQuarterOperatingIncomeYoYPct), chgClass(item.latestQuarterOperatingIncomeYoYPct)),
          kpi('매출 전년동기', pctSigned(item.latestQuarterRevenueYoYPct), chgClass(item.latestQuarterRevenueYoYPct)),
        ],
        sub: (item.latestQuarter || '최신 분기') + ' · ' + sub.join(' · '),
      };
    }
    if (key === 'targetPriceGap') {
      var analyst = item.analystTargetGapPct;
      if (item.targetPrice != null) sub.push('참고 목표가 ' + fmtWon(item.targetPrice));
      if (item.roe != null) sub.push('ROE ' + fmtPct(item.roe));
      if (item.debtRatio != null) sub.push('부채비율 ' + fmtPct(item.debtRatio));
      return { kpis: [kpi('목표가 여력', pctSigned(item.targetGapPct), item.targetGapPct == null ? '' : chgClass(item.targetGapPct)),
        analyst != null ? kpi('애널 목표가 여력', pctSigned(analyst), chgClass(analyst)) : kpi('재무점수', item.fundamentalScore == null ? '—' : fmt(item.fundamentalScore))], sub: sub.join(' · ') };
    }
    if (key === 'dividend') {
      if (item.roe != null) sub.push('ROE ' + fmtPct(item.roe));
      if (item.cashDividendPerShare != null) sub.push('주당 배당금 ' + fmtWon(item.cashDividendPerShare));
      if (item.reportYear) sub.push(item.reportYear + '년 결산');
      return { kpis: [kpi('배당수익률', fmtPctExact(item.dividendYieldPct)),
        item.dividendStreak != null ? kpi('연속 배당', item.dividendStreak + '년') : kpi('배당성향', fmtPct(item.payoutRatioPct))], sub: sub.join(' · ') };
    }
    if (key === 'etfReturn') {
      if (item.returnRate1mPct != null) sub.push('1개월 ' + pctSigned(item.returnRate1mPct));
      if (item.returnRate6mPct != null) sub.push('6개월 ' + pctSigned(item.returnRate6mPct));
      sub.push(etfType(item));
      return { kpis: [kpi('3개월 수익률', pctSigned(item.returnRate3mPct), item.returnRate3mPct == null ? '' : chgClass(item.returnRate3mPct)),
        kpi('1년 수익률', pctSigned(item.returnRate12mPct), item.returnRate12mPct == null ? '' : chgClass(item.returnRate12mPct))], sub: sub.join(' · ') };
    }
    if (key === 'dualFlowBuy') {
      if (item.flowAsOf) sub.push((window.NineTime && window.NineTime.asOf(item.flowAsOf)) || (item.flowAsOf + ' 기준'));
      sub.push('외국인 ' + fmt(item.foreignBuyStreak) + '일 연속 ' + signedEok(item.foreignStreakNetEok)
        + ' · 기관 ' + fmt(item.institutionBuyStreak) + '일 연속 ' + signedEok(item.institutionStreakNetEok));
      return { kpis: [kpi('쌍끌이 순매수', signedEok(item.totalNetEok), chgClass(item.totalNetEok)),
        kpi('쌍끌이 연속', fmt(item.dualBuyStreak) + '일')], sub: sub.join(' · ') };
    }
    if (key === 'nationalPension') {
      if (item.asOf) sub.push((window.NineTime && window.NineTime.asOf(item.asOf)) || (item.asOf + ' 기준'));
      if (item.weightPct != null) sub.push('펀드 내 비중 ' + fmtPctExact(item.weightPct));
      if (analystTargetPriceText(item)) sub.push(analystTargetPriceText(item));
      return { kpis: [kpi('보유 지분율', fmtPctExact(item.holdingPct)), kpi('평가액', item.evaluationAmountEok == null ? '—' : fmt(item.evaluationAmountEok) + '억원')], sub: sub.join(' · ') };
    }
    return { kpis: [], sub: '' };
  }

  function topCardHtml(key, item, index) {
    var rate = item.changeRate != null ? item.changeRate : item.changeRatePct;
    var model = topKpis(key, item);
    var scan = (item.price == null || isNaN(Number(item.price))) ? '' : String(Number(item.price));
    var tag = ['gold', 'silver', 'bronze'][index];
    return '<article class="ss-top-card" data-code="' + escapeAttr(item.code) + '" data-name="' + escapeAttr(item.name) + '" tabindex="0" role="button">'
      + '<header class="ss-top-head"><span class="ss-top-rank is-' + tag + '">' + (index + 1) + '위</span>' + watchButtonHtml(item) + '</header>'
      + '<div class="ss-top-name"><strong>' + stockIconHtml(item.code) + '<span>' + escapeHtml(item.name || '—') + '</span></strong>'
      + '<small>' + escapeHtml(item.code || '—') + ' · ' + escapeHtml(cleanIndustryLabel(item.sector || item.industry)) + '</small></div>'
      + '<div class="ss-top-quote is-scan"' + (scan ? ' data-scan-price="' + escapeAttr(scan) + '"' : '') + (item.date ? ' data-scan-date="' + escapeAttr(String(item.date)) + '"' : '') + '>'
      + '<b class="ss-top-price">' + fmtWon(item.price) + '</b>'
      + '<em class="ss-top-rate ' + chgClass(rate) + '">' + (rate == null || isNaN(Number(rate)) ? '—' : (Number(rate) > 0 ? '▲' : Number(rate) < 0 ? '▼' : '') + Math.abs(Number(rate)).toFixed(2) + '%') + '</em></div>'
      + '<div class="ss-top-gap is-flat">스캔 이후 —</div>'
      + '<dl class="ss-top-kpis">' + model.kpis.map(function (k) {
          return '<div><dt>' + escapeHtml(k.label) + '</dt><dd class="' + k.cls + '">' + escapeHtml(k.value) + '</dd></div>';
        }).join('') + '</dl>'
      + '<p class="ss-top-sub">' + escapeHtml(model.sub || '—') + '</p>'
      + '</article>';
  }

  function insertTopCards(container) {
    var wrap = container.querySelector('#ssCards');
    if (!wrap) return;
    var old = wrap.querySelector('.ss-top3');
    if (old) old.remove();
    var items = topCandidates(activeKey).slice(0, 3);
    if (!items.length) return;
    wrap.insertAdjacentHTML('afterbegin', '<section class="ss-top3" aria-label="대표 후보 TOP 3">'
      + '<div class="ss-top3-head"><strong>대표 후보 TOP 3</strong><span>이 전략에서 가장 먼저 볼 종목 · 전체 후보는 아래 표</span></div>'
      + '<div class="ss-top3-grid">' + items.map(function (item, i) { return topCardHtml(activeKey, item, i); }).join('') + '</div>'
      + '<p class="ss-top3-note">현재가·등락률은 실시간, 순위·전략 지표는 스캔 시점 기준입니다.</p></section>');
  }

  function updateTopCard(card, live) {
    var quote = card.querySelector('.ss-top-quote');
    if (!quote || live.price == null || isNaN(live.price)) return;
    var scan = Number(quote.getAttribute('data-scan-price'));
    var priceEl = quote.querySelector('.ss-top-price');
    if (priceEl) priceEl.textContent = fmtWon(live.price);
    var rateEl = quote.querySelector('.ss-top-rate');
    if (rateEl && live.changeRate != null && !isNaN(live.changeRate)) {
      var r = Number(live.changeRate);
      rateEl.textContent = (r > 0 ? '▲' : r < 0 ? '▼' : '') + Math.abs(r).toFixed(2) + '%';
      rateEl.className = 'ss-top-rate ' + chgClass(r);
    }
    quote.className = quote.className.replace('is-scan', 'is-live');
    var gapEl = card.querySelector('.ss-top-gap');
    var gap = gapPercent(Number(live.price), scan);
    if (gapEl && gap != null) {
      var rounded = Math.round(gap * 10) / 10;
      gapEl.className = 'ss-top-gap ' + (rounded > 0 ? 'is-up' : rounded < 0 ? 'is-down' : 'is-flat');
      gapEl.textContent = '스캔 이후 ' + (rounded > 0 ? '+' : rounded < 0 ? '-' : '') + Math.abs(rounded).toFixed(1) + '%';
    }
  }

  // 조건 근접 블록은 분기 안이 아니라 여기서 한 번만 덧붙인다 - 카테고리마다 렌더
  // 분기가 표/카드/ETF/배당으로 갈라져 있어 분기 안에 넣으면 빠뜨리기 쉽다
  // (renderCards 주석과 같은 이유). 조건 통과 종목이 하나도 없어 안내문만 뜬
  // 경우에도 감시 목록은 보여야 하므로 innerHTML을 덮지 않고 뒤에 붙인다.
  function appendNearMisses(container) {
    var wrap = container.querySelector('#ssCards');
    if (!wrap) return;
    var html = nearMissHtml(scanData.categories && scanData.categories[activeKey]);
    if (html) wrap.insertAdjacentHTML('beforeend', html);
  }

  function renderCardsInner(container) {
    var wrap = container.querySelector('#ssCards');
    if (!wrap) return;
    if (activeKey === 'etfReturn') {
      wrap.innerHTML = renderEtfProductView(activeKey);
      return;
    }
    if (activeKey === 'dividend') {
      wrap.innerHTML = renderDividendTable();
      return;
    }
    if (activeKey === 'dualFlowBuy') {
      var dualShown = allMatches('dualFlowBuy').length;
      wrap.innerHTML = dualFlowControlsHtml(dualShown)
        + (!dualShown && dualFlowTotal
          ? '<div class="ss-hint">조건에 맞는 종목이 없어요. 연속 일수 기준을 낮추거나 검색어를 지워보세요.</div>'
          : renderStrategyTable(activeKey));
      return;
    }
    if (activeKey === 'undervalued' || activeKey === 'targetPriceGap' || activeKey === 'earningsGrowth') {
      var activeCategory = scanData.categories[activeKey];
      var categoryHasMatches = Object.keys((activeCategory && activeCategory.sectors) || {}).some(function (sector) {
        return ((activeCategory.sectors[sector] || {}).matches || []).length > 0;
      });
      wrap.innerHTML = activeKey === 'earningsGrowth' && activeCategory && activeCategory.pending && !categoryHasMatches
        ? '<div class="ss-hint ss-scan-pending" role="status"><strong>실적 우상향 스캔 결과를 준비하고 있어요.</strong><span>VM 스캔이 완료되면 이 탭에 종목이 자동으로 표시됩니다.</span></div>'
        : renderStrategyTable(activeKey);
      return;
    }
    if (activeKey === 'nationalPension') {
      wrap.innerHTML = renderNpsTable();
      return;
    }
    var cat = scanData.categories[activeKey];
    var sectors = (cat && cat.sectors) || {};
    var sectorNames = Object.keys(sectors).filter(function (name) {
      return sectors[name] && sectors[name].matches && sectors[name].matches.length;
    });
    if (!sectorNames.length) {
      wrap.innerHTML = '<div class="ss-hint">지금은 이 카테고리 조건에 맞는 종목이 없어요.</div>';
      return;
    }
    var html = sectorNames.map(function (name) {
      var matches = sectors[name].matches || [];
      return '<div class="ss-card">'
        + '<div class="ss-card-heading"><div class="ss-card-title">' + escapeHtml(name) + '</div>'
        + '<p class="ss-card-note">' + escapeHtml(cardNote(activeKey)) + '</p></div>'
        + '<div class="ss-rows">' + matches.map(rowHtml).join('') + '</div>'
        + '</div>';
    }).join('');
    wrap.innerHTML = '<div class="ss-cards-grid">' + html + '</div>';
  }

  // 2026-09-02 신설 - 조건을 통과한 종목만 보이면 "이미 성립한 것"만 보게 된다는
  // 지적으로, 두 게이트 중 하나만 아깝게 못 넘긴 종목을 감시 목록으로 덧붙인다
  // (strategy_scan.py build_near_miss). 통과 후보와 같은 그리드에 섞지 않고 접힌
  // 별도 블록에 두며, 제목·문구에서 "후보가 아니다"를 지우지 않는다.
  function nearMissHtml(cat) {
    var items = (cat && cat.nearMisses) || [];
    if (!items.length) return '';
    var note = (cat && cat.nearMissNote) || '';
    // 클래스를 `ss-row`로 주지 않는다 - patchLivePrices()가 `.ss-row[data-code]`를
    // 모아 한 번에 60종목까지만 조회하는데, 감시 목록이 그 자리를 차지하면 정작 조건을
    // 통과한 후보의 실시간 가격이 밀려난다. 대신 클릭 이동만 별도 핸들러로 붙인다.
    var rows = items.map(function (item) {
      return '<div class="ss-nearmiss-row" data-nearmiss-code="' + escapeAttr(item.code) + '"'
        + ' data-name="' + escapeAttr(item.name || item.code) + '" tabindex="0" role="button"'
        + ' title="눌러서 종목분석 보기">'
        + '<span class="ss-nearmiss-name">' + escapeHtml(item.name || item.code)
        + '<span class="ss-nearmiss-code">(' + escapeHtml(item.code) + ')</span></span>'
        + '<span class="ss-nearmiss-sector">' + escapeHtml(item.sector || '') + '</span>'
        + '<span class="ss-nearmiss-price">' + fmt(item.price) + '</span>'
        + '<span class="ss-nearmiss-reason">' + escapeHtml(item.missReason || '') + '</span>'
        + '</div>';
    }).join('');
    return '<details class="ss-nearmiss">'
      + '<summary>조건 근접 ' + items.length + '종목 (통과 아님 · 감시용)</summary>'
      + (note ? '<p class="ss-nearmiss-note">' + escapeHtml(note) + '</p>' : '')
      + '<div class="ss-nearmiss-rows">' + rows + '</div>'
      + '</details>';
  }

  function strategySignal(item) {
    if (item.latestQuarterOperatingIncomeYoYPct != null) {
      return (item.latestQuarter || '최근 분기') + ' 영업이익 YoY +' + fmtPct(item.latestQuarterOperatingIncomeYoYPct);
    }
    if (item.disparity != null) return '120일선 대비 ' + fmtPctSigned(Number(item.disparity) - 100);
    if (item.envelope && item.envelope.closeDistancePct != null) return '주봉 엔벨로프 하단 ' + fmtPct(item.envelope.closeDistancePct);
    if (item.targetGapPct != null) return '목표가 ' + fmtWon(item.targetPrice) + ' (괴리 +' + fmtPct(item.targetGapPct) + ')';
    if (item.gapRatePct != null) return '시초갭 ' + fmtPct(item.gapRatePct);
    return '전략 조건 충족';
  }

  // 2026-08-23 신설 - "db에 저장할까? 일단 차트검색, 전략검색에만 넣어" 요청으로
  // strategy_scan.py가 하루 1회 배치로 KIS 평균 투자의견을 붙여준다
  // (invest_opinion.enrich_matches_with_target_price). 종목분석 페이지의 라이브 카드와
  // 달리 여기는 필드가 item에 이미 채워져 있어(analystTargetPrice/analystTargetGapPct)
  // 별도 fetch 없이 그대로 표시만 한다 - 없는 종목(리포트 0건 등)은 빈 문자열을 돌려준다.
  // targetPriceGap 카테고리의 자체 목표가(targetPrice/targetGapPct, 업종 평균 PER/PBR
  // 기반)와는 다른 값이라 "애널리스트"를 붙여 구분한다.
  function analystTargetPriceText(item) {
    var target = Number(item && item.analystTargetPrice);
    if (!isFinite(target) || target <= 0) return '';
    var gap = Number(item.analystTargetGapPct);
    var gapText = isFinite(gap) ? ' (' + (gap >= 0 ? '+' : '') + fmtPct(gap) + ')' : '';
    return '애널리스트 목표가 ' + fmtWon(target) + gapText;
  }

  function strategyFundamentals(item) {
    var parts = [];
    if (item.latestQuarterRevenueYoYPct != null) {
      parts.push('분기 매출 YoY +' + fmtPct(item.latestQuarterRevenueYoYPct));
      parts.push('연간 매출 YoY +' + fmtPct(item.annualRevenueYoYPct));
      parts.push('연간 영업익 YoY +' + fmtPct(item.annualOperatingIncomeYoYPct));
      if (item.debtRatio != null) parts.push('부채비율 ' + fmtPct(item.debtRatio));
      return parts.join(' · ');
    }
    if (item.roe != null) parts.push('ROE ' + fmtPct(item.roe));
    if (item.debtRatio != null) parts.push('부채비율 ' + fmtPct(item.debtRatio));
    return parts.join(' · ');
  }

  // 2026-08-23 요청: targetPriceGap(목표주가 괴리 저평가주)의 "전략 지표" 한 칸에
  // "목표가 X원 (괴리 +Y%)"와 "애널리스트 목표가 Z원 (+W%)"가 줄바꿈으로 겹쳐 있어
  // 알아보기 힘들다고(스크린샷) - 이 카테고리만 괴리율/목표가/애널 목표가 3칸으로
  // 분리한다. 다른 카테고리(재무건전 장기 눌림 등)는 종목마다 신호 형태가 다양해서
  // (120일선 대비/엔벨로프/시초갭) 이 3칸 구조가 안 맞으므로 기존 "전략 지표" 한 칸을
  // 그대로 유지한다.
  function analystTargetCellText(item) {
    var target = Number(item && item.analystTargetPrice);
    if (!isFinite(target) || target <= 0) return '—';
    var gap = Number(item.analystTargetGapPct);
    var gapText = isFinite(gap) ? ' (' + (gap >= 0 ? '+' : '') + fmtPct(gap) + ')' : '';
    return fmtWon(target) + gapText;
  }

  function targetPriceCellHtml(item) {
    return '<span class="ss-target-price-value">' + fmtWon(item.targetPrice) + '</span>'
      + '<small class="ss-target-price-note">6~12개월 참고</small>';
  }

  function strategyTableRow(item, index, showFundamentals, splitTargetColumns) {
    var rate = item.changeRate != null ? item.changeRate : item.changeRatePct;
    var fundamentals = strategyFundamentals(item);
    var middleHtml;
    if (splitTargetColumns) {
      var gapPct = item.targetGapPct;
      var gapText = gapPct != null ? '+' + fmtPct(gapPct) : '—';
      middleHtml = '<td class="ss-col-gap ' + (gapPct != null ? chgClass(gapPct) : '') + '" data-label="괴리율">' + escapeHtml(gapText) + '</td>'
        + '<td class="ss-col-target-price" data-label="참고 목표주가">' + targetPriceCellHtml(item) + '</td>'
        + '<td class="ss-col-analyst-target" data-label="애널 목표가">' + escapeHtml(analystTargetCellText(item)) + '</td>';
    } else if (item.strategy === 'dualFlowBuy') {
      middleHtml = '<td class="ss-col-signal" data-label="전략 지표">' + dualFlowSignalHtml(item) + '</td>';
    } else {
      middleHtml = '<td class="ss-col-signal" data-label="전략 지표">' + escapeHtml(strategySignal(item))
        + (analystTargetPriceText(item) ? '<br><small>' + escapeHtml(analystTargetPriceText(item)) + '</small>' : '') + '</td>';
    }
    return '<tr class="ss-table-row ss-row' + (splitTargetColumns ? ' ss-target-row' : '') + '" data-code="' + escapeAttr(item.code) + '" data-name="' + escapeAttr(item.name) + '" tabindex="0" role="button">'
      + '<td class="ss-col-watch" data-label="관심">' + watchButtonHtml(item) + '</td>'
      + '<td class="ss-col-rank" data-label="순위">' + (index + 1) + '</td>'
      + '<td class="ss-col-product" data-label="종목명"><strong>' + stockIconHtml(item.code) + '<span>' + escapeHtml(item.name || '—') + '</span></strong></td>'
      + '<td class="ss-col-code" data-label="종목코드">' + escapeHtml(item.code || '—') + '</td>'
      + '<td class="ss-col-sector" data-label="업종">' + escapeHtml(cleanIndustryLabel(item.sector || item.industry)) + '</td>'
      + priceCellHtml(item)
      + '<td class="ss-col-change ' + chgClass(rate) + '" data-label="등락률">' + fmtChange(rate) + '</td>'
      + middleHtml
      + (showFundamentals ? '<td class="ss-col-fundamentals" data-label="재무 지표">' + escapeHtml(fundamentals || '—') + '</td>' : '')
      + '</tr>';
  }

  function renderStrategyTable(key) {
    var matches = allMatches(key || 'undervalued');
    if (!matches.length && key === 'dualFlowBuy') return '<div class="ss-hint">지금은 외국인·기관이 함께 순매수한 종목이 없거나, 최근 거래일 확정 수급을 확인하지 못했어요.</div>';
    if (!matches.length) return '<div class="ss-hint">지금은 이 카테고리 조건에 맞는 종목이 없어요. 재무 보고서가 미수집·미확정인 종목은 포함되지 않습니다.</div>';
    var showFundamentals = matches.some(function (item) { return item.roe != null || item.debtRatio != null; });
    var splitTargetColumns = key === 'targetPriceGap';
    // 2026-08-23: <th>에도 <td>와 같은 열 클래스를 달아서, 정렬(text-align) CSS가
    // 열 순서(nth-child)가 아니라 의미(클래스)로 결정되게 한다 - 카테고리마다 열 개수가
    // 달라졌는데(이 카테고리만 3칸 추가) 위치 기반 CSS를 그대로 쓰면 다른 카테고리의
    // 정렬이 같이 틀어질 수 있다.
    var headers = [
      {label: '관심', cls: 'ss-col-watch'}, {label: '순위', cls: 'ss-col-rank'},
      {label: '종목명', cls: 'ss-col-product'}, {label: '종목코드', cls: 'ss-col-code'},
      {label: '업종', cls: 'ss-col-sector'}, {label: '현재가', cls: 'ss-col-price'},
      {label: '등락률', cls: 'ss-col-change'},
    ];
    if (splitTargetColumns) {
      headers.push({label: '괴리율', cls: 'ss-col-gap'}, {label: '참고 목표주가', cls: 'ss-col-target-price'},
        {label: '애널 목표가', cls: 'ss-col-analyst-target'});
    } else {
      headers.push({label: '전략 지표', cls: 'ss-col-signal'});
    }
    if (showFundamentals) headers.push({label: '재무 지표', cls: 'ss-col-fundamentals'});
    var tableWrapClass = key === 'targetPriceGap' ? ' ss-target-price-table-wrap' : '';
    return '<div class="ss-table-wrap' + tableWrapClass + '"><table class="ss-comparison-table ss-strategy-table"><thead><tr>'
      + headers.map(function (h) { return '<th class="' + h.cls + '">' + h.label + '</th>'; }).join('')
      + '</tr></thead><tbody>' + matches.map(function (item, index) { return strategyTableRow(item, index, showFundamentals, splitTargetColumns); }).join('')
      + '</tbody></table></div>';
  }

  // 2026-08-20: "국민연금이 가진 종목 조회" 요청 - scripts/cloud-vm/public_data.py에 이미
  // 있었지만 어디서도 안 쓰이던 fetch_nps_holding()(data.go.kr 국민연금공단 국내주식
  // 투자정보)을 strategy_scan.py의 새 카테고리(nationalPension)로 노출한 것을 여기서
  // 표로 그린다. 클릭 시 이동은 wireContainer()의 기본 분기(종목분석 이동)를 그대로 쓴다 -
  // dividend/etfReturn처럼 별도 상세 모달이 필요할 만큼 복잡한 데이터가 아니다.
  function npsTableRow(item, index) {
    var streak = item.pensionBuyDays == null ? '—'
      : fmt(item.pensionBuyDays) + '일 · ' + escapeHtml(item.pensionFlowAsOf || '기준일 미확인');
    var rate = item.changeRate != null ? item.changeRate : item.changeRatePct;
    return '<tr class="ss-table-row ss-row" data-code="' + escapeAttr(item.code) + '" data-name="' + escapeAttr(item.name) + '" tabindex="0" role="button">'
      + '<td class="ss-col-watch" data-label="관심">' + watchButtonHtml(item) + '</td>'
      + '<td class="ss-col-rank" data-label="순위">' + (index + 1) + '</td>'
      + '<td class="ss-col-product" data-label="종목명"><strong>' + stockIconHtml(item.code) + '<span>' + escapeHtml(item.name || '—') + '</span></strong></td>'
      + '<td class="ss-col-code" data-label="종목코드">' + escapeHtml(item.code || '—') + '</td>'
      + '<td class="ss-col-sector" data-label="업종">' + escapeHtml(cleanIndustryLabel(item.sector)) + '</td>'
      + priceCellHtml(item)
      + '<td class="ss-col-change ' + chgClass(rate) + '" data-label="등락률">' + fmtChange(rate) + '</td>'
      + '<td class="ss-col-signal" data-label="보유 지분율">' + fmtPctExact(item.holdingPct) + '</td>'
      + '<td class="ss-col-pension-streak" data-label="연기금 등 연속 순매수">' + streak + '</td>'
      + '<td class="ss-col-fundamentals" data-label="평가액">' + (item.evaluationAmountEok == null ? '—' : fmt(item.evaluationAmountEok) + '억원') + '</td>'
      + '</tr>';
  }

  // ---- 외국인·기관 쌍끌이 매수 (2026-11-27) ----
  // 서버(strategy_scan.scan_dual_flow)가 저장된 확정 수급으로 판정한 목록이다. 다른 전략 탭과 같은 표
  // (renderStrategyTable)·TOP3를 쓰고 '전략 지표' 칸에만 연속 일수·금액을 나열한다. 새 요청·폴링 없음.
  function signedEok(value) {
    if (value == null || isNaN(Number(value))) return '—';
    var n = Number(value);
    return (n > 0 ? '+' : '') + n.toLocaleString('ko-KR', { maximumFractionDigits: 1 }) + '억';
  }

  function dualFlowFilter(rows) {
    var query = dualFlowQuery.trim().toLowerCase();
    return rows.filter(function (item) {
      if ((item.foreignBuyStreak || 0) < dualFlowFilters.foreign) return false;
      if ((item.institutionBuyStreak || 0) < dualFlowFilters.institution) return false;
      // 토스식 필터: 값이 없는(구버전 응답·전일 수급 미확인) 종목은 켜진 필터를 통과시키지 않는다.
      var rate = item.changeRate != null ? item.changeRate : item.changeRatePct;
      if (dualFlowFilters.priceUp && !(Number(rate) >= 0)) return false;
      if (dualFlowFilters.foreignRising && item.foreignRising !== true) return false;
      if (dualFlowFilters.institutionRising && item.institutionRising !== true) return false;
      return !query || String(item.name || '').toLowerCase().indexOf(query) !== -1
        || String(item.code || '').toLowerCase().indexOf(query) !== -1;
    });
  }

  function dualFlowControlsHtml(shownCount) {
    function select(field, label) {
      return '<label>' + label + ' <select class="ss-dual-flow-select" data-dual-filter="' + field + '">'
        + DUAL_FLOW_DAY_OPTIONS.map(function (days) {
          return '<option value="' + days + '"' + (dualFlowFilters[field] === days ? ' selected' : '') + '>'
            + (days === 1 ? '전체' : days + '일 이상') + '</option>';
        }).join('') + '</select></label>';
    }
    function toggle(field, label, onText) {
      return '<label>' + label + ' <select class="ss-dual-flow-select" data-dual-filter="' + field + '">'
        + '<option value="off">전체</option><option value="on"' + (dualFlowFilters[field] ? ' selected' : '') + '>' + onText + '</option></select></label>';
    }
    return '<div class="ss-nps-filter ss-dual-flow-filter">'
      + select('foreign', '외국인 연속') + select('institution', '기관 연속')
      + toggle('priceUp', '주가등락률', '0% 이상')
      + toggle('foreignRising', '외국인 순매수', '전일보다 증가')
      + toggle('institutionRising', '기관 순매수', '전일보다 증가')
      + '<input type="search" class="ss-dual-flow-search-input" placeholder="종목명 또는 코드 검색" value="' + escapeAttr(dualFlowQuery)
      + '" aria-label="쌍끌이 종목 검색">'
      + '<span class="ss-nps-filter-meta">전체 ' + fmt(dualFlowTotal) + '종목 중 ' + fmt(shownCount) + '종목 표시</span></div>';
  }

  function dualFlowSignalHtml(item) {
    var asOf = item.flowAsOf ? ' <small>(' + escapeHtml(item.flowAsOf) + ' 기준)</small>' : '';
    return '<strong>쌍끌이 연속 ' + fmt(item.dualBuyStreak) + '일 · ' + signedEok(item.totalNetEok) + '</strong>' + asOf
      + '<br><small>외국인 ' + fmt(item.foreignBuyStreak) + '일 연속 ' + signedEok(item.foreignStreakNetEok)
      + ' · 기관 ' + fmt(item.institutionBuyStreak) + '일 연속 ' + signedEok(item.institutionStreakNetEok) + '</small>'
      + (item.turnoverSharePct == null ? '' : '<br><small>쌍끌이 구간 거래대금의 ' + fmtPctExact(item.turnoverSharePct) + '</small>');
  }

  function npsFilterSelectHtml(metaText) {
    var options = NPS_RANGE_OPTIONS.map(function (range, index) {
      return '<option value="' + index + '"' + (index === activeNpsRangeIndex ? ' selected' : '') + '>' + range.label + '</option>';
    }).join('');
    // 2026-08-20: 전체/필터 후 개수 안내(metaText)를 필터 셀렉트와 같은 줄에 붙였다 -
    // 원래는 .ss-hint(빈 상태 안내용, 위아래 28px 패딩) 재사용이라 셀렉트 밑에 큰 공백이
    // 뜨고 안내가 한참 아래로 처졌었다(사용자 리포트: "위로 더 올려").
    return '<div class="ss-nps-filter"><label>보유 지분율 <select class="ss-nps-filter-select" data-nps-filter="minPct">'
      + options + '</select></label>'
      + '<label>정렬 <select class="ss-nps-sort-select"><option value="holding">보유 지분율순</option>'
      + '<option value="streak"' + (npsSortByStreak ? ' selected' : '') + '>연기금 등 연속 순매수순</option></select></label>'
      + (metaText ? '<span class="ss-nps-filter-meta">' + escapeHtml(metaText) + '</span>' : '')
      + '</div>';
  }

  function renderNpsTable() {
    // allMatches()는 섹터별 그룹을 순서대로 이어붙이기만 해서(저평가 종목처럼 섹터
    // 단위 순위가 의미 있는 카테고리엔 맞지만) 여기서는 섹터 경계에서 전역 지분율
    // 순위가 깨진다 - 서버가 이미 지분율 내림차순으로 정렬해 보내지만, 여기서도
    // 한 번 더 정렬해 항상 전역 순위를 보장한다.
    var all = allMatches('nationalPension').sort(function (a, b) {
      if (npsSortByStreak) {
        var days = (b.pensionBuyDays ?? -1) - (a.pensionBuyDays ?? -1);
        if (days) return days;
      }
      return (b.holdingPct || 0) - (a.holdingPct || 0);
    });
    if (!all.length) return '<div class="ss-hint">지금은 국민연금 보유 정보를 확인할 수 있는 종목이 없어요.</div>';
    // 2026-08-22: 누적 임계값("N% 이상")이 아니라 구간([min, max))으로 필터한다 - 마지막
    // 구간(max=null)만 상한 없이 min% 이상 전부. 상위권 종목이 어느 구간에서나 그대로
    // 맨 위에 남아 "안 바뀐 것처럼" 보이던 문제를 없앤다(구간을 바꾸면 아예 다른 종목
    // 집합이 나옴).
    var range = NPS_RANGE_OPTIONS[activeNpsRangeIndex];
    var matches = all.filter(function (item) {
      var pct = item.holdingPct || 0;
      return pct >= range.min && (range.max == null || pct < range.max);
    });
    var truncated = matches.length > NPS_RENDER_CAP;
    var shown = truncated ? matches.slice(0, NPS_RENDER_CAP) : matches;
    // 2026-08-23: renderStrategyTable()과 동일하게 <th>에 열 클래스를 달아 정렬 CSS가
    // 위치(nth-child)가 아니라 의미(클래스)로 결정되게 한다(아래 npsTableRow의 td 클래스와
    // 동일 - 보유 지분율=ss-col-signal, 평가액=ss-col-fundamentals 재사용).
    var headers = [
      {label: '관심', cls: 'ss-col-watch'}, {label: '순위', cls: 'ss-col-rank'},
      {label: '종목명', cls: 'ss-col-product'}, {label: '종목코드', cls: 'ss-col-code'},
      {label: '업종', cls: 'ss-col-sector'}, {label: '현재가', cls: 'ss-col-price'},
      {label: '등락률', cls: 'ss-col-change'}, {label: '보유 지분율', cls: 'ss-col-signal'},
      {label: '연기금 등 연속 순매수', cls: 'ss-col-pension-streak'},
      {label: '평가액', cls: 'ss-col-fundamentals'},
    ];
    var metaText = '전체 ' + all.length + '종목 중 지분율 ' + range.label + ' '
      + matches.length + '종목' + (truncated ? ' · 상위 ' + NPS_RENDER_CAP + '개만 표시' : '');
    if (!shown.length) {
      return npsFilterSelectHtml(metaText) + '<div class="ss-hint">이 지분율 기준을 만족하는 종목이 없어요. 기준을 낮춰보세요.</div>';
    }
    return npsFilterSelectHtml(metaText)
      + '<div class="ss-table-wrap"><table class="ss-comparison-table ss-strategy-table"><thead><tr>'
      + headers.map(function (h) { return '<th class="' + h.cls + '">' + h.label + '</th>'; }).join('')
      + '</tr></thead><tbody>' + shown.map(npsTableRow).join('')
      + '</tbody></table></div>';
  }

  function allMatches(key) {
    var category = scanData.categories[key] || {};
    var sectors = category.sectors || {};
    var rows = Object.keys(sectors).reduce(function (all, sector) {
      return all.concat(((sectors[sector] && sectors[sector].matches) || []).map(function (item) {
        var copy = Object.assign({}, item);
        if (!copy.sector) copy.sector = sector;
        return copy;
      }));
    }, []);
    if (key === 'dualFlowBuy') {
      rows.sort(function (a, b) {
        return (b.dualBuyStreak || 0) - (a.dualBuyStreak || 0)
          || (b.totalNetEok || 0) - (a.totalNetEok || 0)
          || (b.turnoverSharePct || 0) - (a.turnoverSharePct || 0)
          || String(a.code).localeCompare(String(b.code));
      });
      dualFlowTotal = rows.length;
      return dualFlowFilter(rows);
    }
    if (key === 'earningsGrowth') {
      return rows.sort(function (a, b) {
        return Number(b.latestQuarterOperatingIncomeYoYPct) - Number(a.latestQuarterOperatingIncomeYoYPct)
          || Number(a.debtRatio) - Number(b.debtRatio)
          || String(a.code).localeCompare(String(b.code));
      });
    }
    return key === 'etfReturn'
      ? rows.map(function (item) { return normalizeEtfItem(item, key); })
      : key === 'dividend'
        ? rows.map(normalizeDividendItem)
        : rows;
  }

  function firstValue(item, fields) {
    for (var i = 0; i < fields.length; i += 1) {
      if (item && item[fields[i]] != null && item[fields[i]] !== '') return item[fields[i]];
    }
    return null;
  }

  function cleanIndustryLabel(value) {
    var text = String(value == null ? '' : value).trim();
    text = text.replace(/^[\s—-]+/, '').replace(/^·\s*/, '').trim();
    return text || '—';
  }

  function providerFromName(name) {
    var upper = String(name || '').trim().toUpperCase();
    for (var i = 0; i < ETF_PROVIDER_PREFIXES.length; i += 1) {
      if (upper.indexOf(ETF_PROVIDER_PREFIXES[i][0]) === 0) return ETF_PROVIDER_PREFIXES[i][1];
    }
    return '—';
  }

  function normalizeEtfItem(item, key) {
    item = item || {};
    var name = String(firstValue(item, ['name', 'productName', 'itmsNm']) || '—');
    var code = String(firstValue(item, ['code', 'symbol', 'srtnCd']) || '');
    var normalized = Object.assign({}, item);
    normalized.id = firstValue(item, ['id', 'code', 'symbol', 'srtnCd']) || code || name;
    normalized.name = name;
    normalized.code = code;
    // Some saved ETF scans carry a literal '-'/'—' placeholder. firstValue()
    // treats those as present; recover the manager from the ETF brand instead.
    // A confirmed, non-placeholder provider from the API always wins.
    var providerFields = ['provider', 'issuer', 'assetManager', 'managementCompany'];
    var provider = '';
    for (var i = 0; i < providerFields.length; i += 1) {
      var candidate = String(item[providerFields[i]] == null ? '' : item[providerFields[i]]).trim();
      if (candidate && !/^(?:-|—|–|N\/A|NA|UNKNOWN|미확인|정보없음)$/i.test(candidate)) {
        provider = candidate;
        break;
      }
    }
    normalized.provider = provider || providerFromName(name);
    normalized.sector = firstValue(item, ['sector', 'industry', 'middleCategory', 'categoryMiddle', 'category']) || '—';
    normalized.price = firstValue(item, ['price', 'currentPrice', 'close', 'stckPrpr']);
    normalized.changeRate = firstValue(item, ['changeRate', 'change_rate', 'changeRatePct', 'rate', 'prdyCrt']);
    normalized.volume = firstValue(item, ['volume', 'tradeVolume', 'tradingVolume', 'acmlVol']);
    normalized.tradingValue = firstValue(item, ['tradingValue', 'turnover', 'tradeAmount', 'trade_amount', 'acmlTrPbmn']);
    normalized.aum = firstValue(item, ['aum', 'assets', 'assetUnderManagement', 'netAssetValue']);
    normalized.leverageType = firstValue(item, ['leverageType', 'productType', 'leverage']) || etfType(item);
    normalized.returnRate1mPct = firstValue(item, ['returnRate1mPct', 'return1m', 'return1mPct']);
    normalized.returnRate3mPct = firstValue(item, ['returnRate3mPct', 'return3m', 'return3mPct']);
    normalized.returnRate6mPct = firstValue(item, ['returnRate6mPct', 'return6m', 'return6mPct']);
    normalized.returnRate12mPct = firstValue(item, ['returnRate12mPct', 'return12m', 'return12mPct']);
    normalized.volumeSurgePct = firstValue(item, ['volumeSurgePct', 'volumeGrowthPct', 'volumeSurge']);
    normalized.listedDate = firstValue(item, ['listedDate', 'listingDate', 'listDate']);
    normalized.productKind = 'ETF';
    return normalized;
  }

  function normalizeDividendItem(item) {
    item = item || {};
    var normalized = Object.assign({}, item);
    normalized.id = firstValue(item, ['id', 'code', 'symbol']) || '';
    normalized.name = String(firstValue(item, ['name', 'corpName']) || '—');
    normalized.code = String(firstValue(item, ['code', 'symbol']) || '');
    normalized.market = firstValue(item, ['market', 'marketName', 'exchange']) || '—';
    normalized.sector = cleanIndustryLabel(firstValue(item, ['sector', 'industry', 'wicsSector']));
    normalized.price = firstValue(item, ['price', 'currentPrice', 'close']);
    normalized.cashDividendPerShare = firstValue(item, ['cashDividendPerShare', 'dividend', 'dps']);
    normalized.dividendYieldPct = firstValue(item, ['dividendYieldPct', 'dividendYield', 'yieldPct']);
    normalized.payoutRatioPct = firstValue(item, ['payoutRatioPct', 'payoutRatio']);
    normalized.roe = firstValue(item, ['roe', 'roePct']);
    normalized.per = firstValue(item, ['per', 'perValue']);
    normalized.pbr = firstValue(item, ['pbr', 'pbrValue']);
    normalized.reportYear = firstValue(item, ['reportYear', 'dividendYear', 'fiscalYear']);
    normalized.dividendStatus = firstValue(item, ['dividendStatus', 'dividendType']) || (item.isEstimated ? '예상' : '실제');
    normalized.changeRate = firstValue(item, ['changeRate', 'change_rate', 'changeRatePct']);
    return normalized;
  }

  function findItemByCode(key, code) {
    return allMatches(key).filter(function (item) { return String(item.code) === String(code); })[0] || null;
  }

  function optionList(items, selected) {
    return ['전체'].concat(items).map(function (value, index) {
      var actual = index === 0 ? '' : value;
      return '<option value="' + escapeAttr(actual) + '"' + (actual === selected ? ' selected' : '') + '>'
        + escapeHtml(value) + '</option>';
    }).join('');
  }

  function etfSortOptions() {
    return [
      ['return1m', '1개월 수익률'], ['return3m', '3개월 수익률'], ['return6m', '6개월 수익률'],
      ['return12m', '12개월 수익률'], ['changeUp', '상승률'], ['changeDown', '하락률'],
      ['newListing', '신규상장']
    ].map(function (entry) {
      return '<option value="' + entry[0] + '"' + (entry[0] === activeEtfSort ? ' selected' : '') + '>' + entry[1] + '</option>';
    }).join('');
  }

  function optionalNumber(item) {
    var value = item && (item.aum != null ? item.aum : item.assets != null ? item.assets : item.assetUnderManagement);
    return value == null ? null : Number(value);
  }

  function etfType(item) {
    if (item && item.leverageType) return item.leverageType;
    var name = String(item && item.name || '');
    if (/인버스/i.test(name)) return '인버스';
    if (/레버리지/i.test(name)) return '레버리지';
    return '일반';
  }

  function etfMajor(item) {
    return item && (item.majorCategory || item.categoryMajor || item.assetClass) || '';
  }

  function etfMiddle(item) {
    return item && (item.middleCategory || item.categoryMiddle || item.subcategory) || '';
  }

  function etfFilteredMatches(key) {
    var query = etfSearchQuery.trim().toUpperCase();
    return allMatches(key).filter(function (item) {
      var name = String(item.name || '').toUpperCase();
      var code = String(item.code || '').toUpperCase();
      if (query && name.indexOf(query) === -1 && code.indexOf(query) === -1) return false;
      if (activeEtfFilters.major && etfMajor(item) !== activeEtfFilters.major) return false;
      if (activeEtfFilters.middle && etfMiddle(item) !== activeEtfFilters.middle) return false;
      if (activeEtfFilters.leverage && etfType(item) !== activeEtfFilters.leverage) return false;
      return true;
    });
  }

  function sortEtfMatches(matches) {
    var field = activeEtfSort.indexOf('return') === 0 ? 'returnRate' + activeEtfSort.slice(6) + 'Pct' : null;
    return matches.slice().sort(function (a, b) {
      var av;
      var bv;
      if (field) { av = a[field]; bv = b[field]; }
      else if (activeEtfSort === 'changeUp' || activeEtfSort === 'changeDown') { av = a.changeRate; bv = b.changeRate; }
      else if (activeEtfSort === 'newListing') { av = a.listedDate; bv = b.listedDate; return String(bv || '').localeCompare(String(av || '')); }
      var aMissing = av == null || isNaN(Number(av));
      var bMissing = bv == null || isNaN(Number(bv));
      if (aMissing !== bMissing) return aMissing ? 1 : -1;
      av = aMissing ? 0 : Number(av);
      bv = bMissing ? 0 : Number(bv);
      // 하락률순은 가장 낮은 등락률(-값)부터, 나머지는 큰 값부터 표시한다.
      var direction = activeEtfSort === 'changeDown' ? -1 : 1;
      if (bv !== av) return direction * (bv - av);
      return String(a.code || '').localeCompare(String(b.code || ''));
    });
  }

  function watchButtonHtml(item) {
    var watched = global.Watchlist && typeof global.Watchlist.has === 'function' && global.Watchlist.has(item.code);
    return '<button type="button" class="ss-watch-toggle' + (watched ? ' active' : '') + '" data-code="'
      + escapeAttr(item.code) + '" data-name="' + escapeAttr(item.name) + '" aria-label="'
      + (watched ? '관심종목에서 삭제' : '관심종목에 추가') + '" aria-pressed="' + watched + '">'
      + (watched ? '★' : '☆') + '</button>';
  }

  function etfTableRow(item, index) {
    var rateClass = chgClass(item.changeRate);
    return '<tr class="ss-table-row ss-row" data-code="' + escapeAttr(item.code) + '" data-name="' + escapeAttr(item.name) + '" tabindex="0" role="button">'
      + '<td class="ss-col-watch" data-label="관심등록">' + watchButtonHtml(item) + '</td>'
      + '<td class="ss-col-rank" data-label="순위">' + (index + 1) + '</td>'
      + '<td class="ss-col-product" data-label="상품명"><strong>' + stockIconHtml(item.code) + '<span>' + escapeHtml(item.name) + '</span></strong></td>'
      + '<td class="ss-col-code" data-label="종목코드">' + escapeHtml(item.code || '—') + '</td>'
      + '<td class="ss-col-provider" data-label="운용사">' + escapeHtml(item.provider || '—') + '</td>'
      + priceCellHtml(item)
      + '<td class="ss-col-change ' + rateClass + '" data-label="전일대비">' + fmtChange(item.changeRate) + '</td>'
      + '<td class="ss-col-type" data-label="유형">' + escapeHtml(etfType(item)) + '</td>'
      + '<td class="ss-col-return ' + chgClass(item.returnRate1mPct) + '" data-label="1개월">' + fmtPct(item.returnRate1mPct) + '</td>'
      + '<td class="ss-col-return ' + chgClass(item.returnRate3mPct) + '" data-label="3개월">' + fmtPct(item.returnRate3mPct) + '</td>'
      + '<td class="ss-col-return ' + chgClass(item.returnRate6mPct) + '" data-label="6개월">' + fmtPct(item.returnRate6mPct) + '</td>'
      + '<td class="ss-col-return ' + chgClass(item.returnRate12mPct) + '" data-label="12개월">' + fmtPct(item.returnRate12mPct) + '</td>'
      + '</tr>';
  }

  function renderEtfProductView(key) {
    var matches = sortEtfMatches(etfFilteredMatches(key));
    var all = allMatches(key);
    var majors = Array.from(new Set(all.map(etfMajor).filter(Boolean))).sort();
    var middles = Array.from(new Set(all.map(etfMiddle).filter(Boolean))).sort();
    var controls = '<div class="ss-product-toolbar">'
      + '<label>정렬 <select class="ss-etf-control" data-etf-filter="sort">' + etfSortOptions() + '</select></label>'
      + '<label>대분류 <select class="ss-etf-control" data-etf-filter="major">' + optionList(majors, activeEtfFilters.major) + '</select></label>'
      + '<label>중분류 <select class="ss-etf-control" data-etf-filter="middle">' + optionList(middles, activeEtfFilters.middle) + '</select></label>'
      + '<label>운용배수 <select class="ss-etf-control" data-etf-filter="leverage"><option value="">전체</option><option value="일반"' + (activeEtfFilters.leverage === '일반' ? ' selected' : '') + '>일반</option><option value="레버리지"' + (activeEtfFilters.leverage === '레버리지' ? ' selected' : '') + '>레버리지</option><option value="인버스"' + (activeEtfFilters.leverage === '인버스' ? ' selected' : '') + '>인버스</option></select></label>'
      + '<input type="search" class="ss-etf-search-input" placeholder="상품명 또는 코드 검색" value="' + escapeAttr(etfSearchQuery) + '" aria-label="ETF 검색">'
      + '</div>';
    var table = '<div class="ss-table-wrap"><table class="ss-comparison-table ss-etf-table"><thead><tr>'
      + ['관심', '순위', '상품명', '종목코드', '운용사', '현재가', '전일대비', '유형', '1개월 수익률', '3개월 수익률', '6개월 수익률', '12개월 수익률'].map(function (label) { return '<th>' + label + '</th>'; }).join('')
      + '</tr></thead><tbody>' + matches.map(etfTableRow).join('') + '</tbody></table></div>';
    return controls + (matches.length ? table : '<div class="ss-product-empty">조건에 맞는 ETF가 없습니다.</div>');
  }

  function dividendSortOptions(matches) {
    var entries = [['yield', '수익률순'], ['dps', '배당금순']];
    if (matches.some(function (item) { return item.payoutRatioPct != null; })) entries.push(['payout', '배당성향순']);
    return entries.map(function (entry) {
      return '<option value="' + entry[0] + '"' + (entry[0] === activeDividendSort ? ' selected' : '') + '>' + entry[1] + '</option>';
    }).join('');
  }

  function dividendHistoryValue(item, index) {
    var rows = item.dividendHistory || item.dividendYears || [];
    if (!rows.length) return null;
    var sorted = rows.slice().sort(function (a, b) { return Number(b.year || 0) - Number(a.year || 0); });
    var row = sorted[index];
    return row && (row.cashDividendPerShare != null ? row.cashDividendPerShare : row.dps);
  }

  function sortedDividendMatches() {
    var matches = allMatches('dividend').filter(function (item) {
      if (!activeDividendMarket) return true;
      var market = String(item.market || item.marketName || item.exchange || '').toUpperCase();
      return activeDividendMarket === 'KOSPI' ? /KOSPI|코스피/.test(market) : /KOSDAQ|코스닥/.test(market);
    });
    return matches.sort(function (a, b) {
      var av, bv;
      if (activeDividendSort === 'yield') { av = a.dividendYieldPct; bv = b.dividendYieldPct; }
      else if (activeDividendSort === 'dps') { av = a.cashDividendPerShare; bv = b.cashDividendPerShare; }
      else if (activeDividendSort === 'payout') { av = a.payoutRatioPct; bv = b.payoutRatioPct; }
      else { av = a.payoutRatioPct; bv = b.payoutRatioPct; }
      var aMissing = av == null || isNaN(Number(av));
      var bMissing = bv == null || isNaN(Number(bv));
      if (aMissing !== bMissing) return aMissing ? 1 : -1;
      av = aMissing ? 0 : Number(av); bv = bMissing ? 0 : Number(bv);
      if (av !== bv) return bv - av;
      return String(a.code || '').localeCompare(String(b.code || ''));
    });
  }

  function dividendTableColumns(matches) {
    var columns = [
      { label: '관심', html: function (item) { return '<td class="ss-col-watch" data-label="관심">' + watchButtonHtml(item) + '</td>'; } },
      { label: '순위', html: function (item, index) { return '<td class="ss-col-rank" data-label="순위">' + (index + 1) + '</td>'; } },
      { label: '종목명', html: function (item) { return '<td class="ss-col-product" data-label="종목명"><strong>' + stockIconHtml(item.code) + '<span>' + escapeHtml(item.name) + '</span></strong></td>'; } },
      { label: '종목코드', cls: 'ss-col-code', html: function (item) { return '<td class="ss-col-code" data-label="종목코드">' + escapeHtml(item.code || '—') + '</td>'; } },
      { label: '업종', cls: 'ss-col-sector', html: function (item) { return '<td class="ss-col-sector" data-label="업종">' + escapeHtml(cleanIndustryLabel(item.sector)) + '</td>'; } },
      { label: '현재가', cls: 'ss-col-price', html: function (item) { return priceCellHtml(item); } },
      { label: '배당금', html: function (item) { return '<td data-label="배당금">' + fmtWon(item.cashDividendPerShare) + ' <small class="ss-dividend-status">' + escapeHtml(item.dividendStatus || '실제') + '</small></td>'; } },
      { label: '배당수익률', html: function (item) { return '<td data-label="배당수익률">' + fmtPctExact(item.dividendYieldPct) + '</td>'; } }
    ];
    if (matches.some(function (item) { return item.payoutRatioPct != null; })) {
      columns.push({ label: '배당성향', html: function (item) { return '<td data-label="배당성향">' + fmtPct(item.payoutRatioPct) + '</td>'; } });
    }
    if (matches.some(function (item) { return dividendHistoryValue(item, 2) != null; })) {
      columns.push({ label: '2년 전 배당금', html: function (item) { return '<td data-label="2년 전 배당금">' + fmtWon(dividendHistoryValue(item, 2)) + '</td>'; } });
    }
    if (matches.some(function (item) { return dividendHistoryValue(item, 3) != null; })) {
      columns.push({ label: '3년 전 배당금', html: function (item) { return '<td data-label="3년 전 배당금">' + fmtWon(dividendHistoryValue(item, 3)) + '</td>'; } });
    }
    return columns;
  }

  function dividendTableRow(item, index, columns) {
    var payout = item.payoutRatioPct;
    var warning = payout != null && (Number(payout) < 0 || Number(payout) > 100) ? '배당성향 ' + (Number(payout) > 100 ? '100% 초과' : '음수') + ' · 지속 가능성 확인 필요' : '';
    var row = '<tr class="ss-table-row ss-row" data-code="' + escapeAttr(item.code) + '" data-name="' + escapeAttr(item.name) + '" tabindex="0" role="button">'
      + columns.map(function (column) { return column.html(item, index); }).join('')
      + '</tr>';
    return row + (warning ? '<tr class="ss-warning-row"><td class="ss-row-warning" colspan="' + columns.length + '">' + escapeHtml(warning) + '</td></tr>' : '');
  }

  function renderDividendTable() {
    var matches = sortedDividendMatches();
    var columns = dividendTableColumns(matches);
    var table = '<div class="ss-table-wrap"><table class="ss-comparison-table ss-dividend-table"><thead><tr>'
      + columns.map(function (column) { return '<th' + (column.cls ? ' class="' + column.cls + '"' : '') + '>' + column.label + '</th>'; }).join('')
      + '</tr></thead><tbody>' + matches.map(function (item, index) { return dividendTableRow(item, index, columns); }).join('') + '</tbody></table></div>';
    var reportYears = matches.map(function (item) { return Number(item.reportYear); }).filter(function (year) { return isFinite(year) && year > 0; });
    var reportYear = reportYears.length ? Math.max.apply(Math, reportYears) : null;
    var basis = reportYear ? '최근 결산 연도 기준 · 배당 데이터 ' + reportYear + '년 결산' : '최근 결산 연도 기준 · 배당 기준일 확인 대기';
    return '<div class="ss-dividend-toolbar"><label>시장 <select class="ss-dividend-sort-select" data-dividend-filter="market"><option value="">전체</option><option value="KOSPI"' + (activeDividendMarket === 'KOSPI' ? ' selected' : '') + '>KOSPI</option><option value="KOSDAQ"' + (activeDividendMarket === 'KOSDAQ' ? ' selected' : '') + '>KOSDAQ</option></select></label><label>정렬 <select class="ss-dividend-sort-select" data-dividend-filter="sort">' + dividendSortOptions(matches) + '</select></label></div>'
      + '<p class="ss-dividend-basis">' + escapeHtml(basis) + '</p>'
      + (matches.length ? table : '<div class="ss-product-empty">배당 데이터가 없습니다.</div>');
  }

  var dividendModalOverlay = null;

  function closeDividendInfoModal() {
    if (!dividendModalOverlay) return;
    dividendModalOverlay.remove();
    dividendModalOverlay = null;
    document.removeEventListener('keydown', onDividendModalKeydown);
  }

  function onDividendModalKeydown(event) {
    if (event.key === 'Escape') closeDividendInfoModal();
  }

  function dividendModalValue(value, suffix) {
    return value == null || value === '' ? '—' : escapeHtml(String(value)) + (suffix || '');
  }

  function dividendHistoryRows(item) {
    return (item && (item.dividendHistory || item.dividendYears) || []).slice().sort(function (a, b) {
      return Number(b.year || 0) - Number(a.year || 0);
    });
  }

  function openDividendInfoModal(code, name, item) {
    closeDividendInfoModal();
    item = item || { code: code, name: name };
    var history = dividendHistoryRows(item);
    var facts = [
      ['종목명', item.name || name], ['종목코드', item.code || code],
      ['시장', item.market], ['업종', cleanIndustryLabel(item.sector)],
      ['현재가', fmtWon(item.price)],
      ['주당 현금배당금', fmtWon(item.cashDividendPerShare)],
      ['배당수익률', fmtPctExact(item.dividendYieldPct)],
      ['배당성향', fmtPct(item.payoutRatioPct)],
      ['ROE', fmtPct(item.roe)], ['PER', fmtMultiple(item.per)], ['PBR', fmtMultiple(item.pbr)],
      ['배당 기준연도', item.reportYear ? String(item.reportYear) + '년 결산' : null]
    ];
    var overlay = document.createElement('div');
    overlay.className = 'ss-dividend-modal-overlay';
    overlay.innerHTML = '<div class="ss-dividend-modal" role="dialog" aria-modal="true" aria-label="'
      + escapeAttr(item.name || name) + ' 배당 정보">'
      + '<div class="ss-dividend-modal-head"><strong>' + escapeHtml(item.name || name) + ' 배당 정보</strong>'
      + '<button type="button" class="ss-dividend-modal-close" aria-label="닫기">✕</button></div>'
      + '<div class="ss-dividend-modal-body">'
      + '<dl class="ss-dividend-facts">' + facts.map(function (fact) {
        return '<div><dt>' + escapeHtml(fact[0]) + '</dt><dd>' + dividendModalValue(fact[1]) + '</dd></div>';
      }).join('') + '</dl>'
      + '<div class="ss-dividend-history"><strong>최근 배당 이력</strong>'
      + (history.length ? '<ul>' + history.slice(0, 4).map(function (row) {
        var year = row.year || row.reportYear || '기준연도';
        var value = row.cashDividendPerShare != null ? row.cashDividendPerShare : row.dps;
        return '<li><span>' + escapeHtml(String(year)) + '년</span><b>' + fmtWon(value) + '</b></li>';
      }).join('') + '</ul>' : '<p>배당 이력이 없습니다.</p>')
      + '</div></div></div>';
    document.body.appendChild(overlay);
    dividendModalOverlay = overlay;
    overlay.addEventListener('click', function (event) {
      if (event.target === overlay) closeDividendInfoModal();
    });
    overlay.querySelector('.ss-dividend-modal-close').addEventListener('click', closeDividendInfoModal);
    document.addEventListener('keydown', onDividendModalKeydown);
  }

  function fmtMultiple(value) {
    return value == null || isNaN(Number(value)) ? '—' : Number(value).toFixed(2) + '배';
  }

  function toggleWatchlist(button) {
    if (!global.Watchlist || typeof global.Watchlist.has !== 'function') return;
    var code = button.getAttribute('data-code');
    var name = button.getAttribute('data-name') || code;
    if (global.Watchlist.has(code)) global.Watchlist.remove(code);
    else {
      var result = global.Watchlist.add(code, name);
      if (!result || !result.ok) {
        button.title = result && result.reason === 'login' ? 'Google 로그인 후 관심종목을 등록할 수 있습니다.' : '관심종목 등록에 실패했습니다.';
        return;
      }
    }
    button.classList.toggle('active', global.Watchlist.has(code));
    button.textContent = global.Watchlist.has(code) ? '★' : '☆';
  }

  function cardNote(key) {
    if (key === 'undervalued') return '장기 가격 눌림 상위 후보';
    if (key === 'targetPriceGap') return '괴리율 높은 순 최대 30종목 · 기준 미달 제외';
    return '전략 조건을 충족한 후보군';
  }

  function rowHtml(it) {
    var cc = chgClass(it.changeRate);
    var primary = '';
    var secondary = '';
    var basis = it.date ? '기준일 ' + it.date : '';
    if (it.disparity != null) {
      primary = '120일선 대비 ' + fmtPctSigned(Number(it.disparity) - 100);
      secondary = 'ROE ' + fmtPct(it.roe) + ' · 부채비율 ' + fmtPct(it.debtRatio);
    } else if (it.envelope) {
      primary = '주봉 엔벨로프 하단 ' + fmtPct(it.envelope.closeDistancePct);
      secondary = 'ROE ' + fmtPct(it.roe) + ' · 부채비율 ' + fmtPct(it.debtRatio);
    } else if (it.targetGapPct != null) {
      primary = '목표가 ' + fmtWon(it.targetPrice) + ' (괴리 +' + fmtPct(it.targetGapPct) + ')';
      secondary = 'ROE ' + fmtPct(it.roe) + ' · 부채비율 ' + fmtPct(it.debtRatio);
    } else {
      primary = it.gapRatePct != null ? '시초갭 ' + fmtPct(it.gapRatePct) : '전략 조건 충족';
      secondary = it.intradayRatePct != null ? '시가→종가 ' + fmtPct(it.intradayRatePct) + ' · 거래대금 ' + fmtMillion(it.turnoverMillion) + '백만원' : '';
    }
    var analystText = analystTargetPriceText(it);
    if (analystText) secondary = secondary ? secondary + ' · ' + analystText : analystText;
    return '<div class="ss-row" data-code="' + escapeAttr(it.code) + '" data-name="' + escapeAttr(it.name) + '" tabindex="0" role="button" title="눌러서 종목분석 보기">'
      + '<div class="ss-row-top"><span class="ss-row-name">' + stockIconHtml(it.code) + '<span>' + escapeHtml(it.name) + '</span><span class="ss-row-code">(' + escapeHtml(it.code) + ')</span></span></div>'
      + '<div class="ss-row-primary">' + escapeHtml(primary) + '</div>'
      + (secondary ? '<div class="ss-row-secondary">' + (it.strategy === 'etfReturn' ? secondary : escapeHtml(secondary)) + '</div>' : '')
      + '<div class="ss-row-bottom"><span class="ss-row-quote is-scan"'
      + (it.price == null || isNaN(Number(it.price)) ? '' : ' data-scan-price="' + escapeAttr(String(Number(it.price))) + '"')
      + (it.date ? ' data-scan-date="' + escapeAttr(String(it.date)) + '"' : '')
      + '><span class="ss-row-price">' + fmt(it.price) + '</span><span class="ss-row-rate ' + cc + '">' + chgSign(it.changeRate) + '</span>'
      + '<span class="ss-row-basis-tag">스캔 시점</span></span>'
      + (basis ? '<span class="ss-row-basis">' + escapeHtml(basis) + '</span>' : '') + '</div>'
      + '</div>';
  }

  // ---- 유틸(js/pattern-scan.js와 동일, 등락 표시는 js/sector-dashboard-v4.js와 동일 형식) ----

  function fetchJson(url) {
    if (typeof global.__strategySearchFetch === 'function') return global.__strategySearchFetch(url);
    return global.NineHttp.json(url, { timeoutMs: FETCH_TIMEOUT_MS });
  }

  // ---- 가격 시점 구분: 스캔 시점 스냅샷 vs 지금 ----
  //
  // 2026-09-01 사용자 리포트: "실시간 가격을 반영해?? 신뢰할 수 있겠어? 스캔 시점 /
  // 오늘 시점 구분이 필요해". 맞는 지적이었다. 리스트는 strategy_scan.py가 하루 1회
  // 만들어둔 결과를 그대로 그리는데 열 이름만 `현재가`였다. 스캔은 장 시작 전에 돌아서
  // 개장(09:00) 이후에는 종일 그 값에 고정된다 - 등락률도 어제 것이 계속 남는다.
  // 실측(2026-09-01 08시, 개장 전인데도): 439260 스캔 47,500 vs 실시간 47,000(-1.05%),
  // 017960 24,150 vs 23,750(-1.66%), 071970 52,100 vs 51,300(-1.54%).
  //
  // js/foreign-flow.js가 2026-07-28에 같은 리포트를 받고 쓴 방식(patchSignalListPrices)을
  // 따른다 - 점수·순위·재무는 스캔 시점이 맞는 값이라 그대로 두고, 가격·등락률만
  // 실시간으로 덮어쓴다. 다만 거기서 한 걸음 더 간다: 실시간 값이 도착하기 전이나
  // 조회에 실패했을 때 스캔 값을 말없이 `현재가`로 보여주지 않고 `스캔 시점`이라고
  // 밝힌다. 값을 못 갱신하는 것보다 어느 시점 값인지 모르는 게 더 나쁘다.
  var LIVE_QUOTE_MAX_CODES = 60;   // GAS ?codes= 한 번에 보낼 상한(URL 길이·실행시간 여유)

  function priceCellHtml(item, label) {
    var scan = (item.price == null || isNaN(Number(item.price))) ? '' : String(Number(item.price));
    return '<td class="ss-col-price is-scan" data-label="' + (label || '현재가') + '"'
      + (scan ? ' data-scan-price="' + escapeAttr(scan) + '"' : '')
      + (item.date ? ' data-scan-date="' + escapeAttr(String(item.date)) + '"' : '') + '>'
      + '<span class="ss-price-val">' + fmtWon(item.price) + '</span>'
      + '<span class="ss-price-basis">스캔 시점</span>'
      + '</td>';
  }

  // 스캔 시점 가격 대비 지금 몇 % 인지. 계산할 수 없으면 null.
  // 2026-09-02: 이 값이 문구로만 쓰이고 있었는데 정렬·필터 기준으로도 쓰려고 분리했다
  // ("조건은 만족했는데 아직 안 뛴 것"을 골라내는 게 스캐너의 실제 쓸모다).
  function gapPercent(livePrice, scanPrice) {
    if (scanPrice == null || livePrice == null) return null;
    if (!isFinite(scanPrice) || !isFinite(livePrice) || !scanPrice) return null;
    return (livePrice - scanPrice) / scanPrice * 100;
  }

  // 2026-09-13 사용자 요청("어제 이 검색기들의 등락을 눈으로 아 이렇구나 알고 싶어"):
  // 스캔 시각은 그대로(장 마감 직후 1회) 두고 표시만 바꾼다. 스캔가 대비 지금 등락을
  // 회색 10px 글자로만 붙였고 값이 같으면 아예 숨겼는데, 스캔 이후 얼마나 움직였는지가
  // 이 목록을 보는 이유라 색 배지로 올리고 움직이지 않았어도(0.0%) 보여준다.
  // 스캔일·스캔가는 옆에 작게 둔다.
  function scanDateLabel(value) {
    var m = String(value || '').match(/^(\d{4})-?(\d{2})-?(\d{2})/);
    return m ? m[2] + '/' + m[3] : '';
  }
  function scanGapHtml(livePrice, scanPrice, scanDate) {
    var gap = gapPercent(livePrice, scanPrice);
    if (gap == null) return '';
    var rounded = Math.round(gap * 10) / 10;
    var tone = rounded > 0 ? 'is-up' : (rounded < 0 ? 'is-down' : 'is-flat');
    var sign = rounded > 0 ? '+' : (rounded < 0 ? '-' : '');
    var date = scanDateLabel(scanDate);
    return '<b class="ss-scan-gap ' + tone + '">스캔 대비 ' + sign + Math.abs(rounded).toFixed(1) + '%</b>'
      + '<span class="ss-scan-ref">' + (date ? escapeHtml(date) + ' ' : '') + '스캔가 ' + fmt(scanPrice) + '원</span>';
  }

  // 렌더될 때마다 GAS를 부르면 안 된다. renderCards는 탭 전환뿐 아니라 ETF 검색창
  // **입력 한 글자마다** 다시 그리고(applyEtfSearch), GAS는 1.9~6.4초에 사이트 전체가
  // 할당량을 공유한다. 그래서 (1) 30초 캐시로 같은 종목을 다시 묻지 않고,
  // (2) 새로 물어볼 종목이 있을 때만 디바운스해서 한 번에 모아 보내며,
  // (3) 늦게 온 응답이 최신 화면을 덮어쓰지 않도록 순번을 확인한다.
  var LIVE_QUOTE_TTL_MS = 30000;
  var LIVE_QUOTE_DEBOUNCE_MS = 250;
  var liveQuoteCache = {};     // code -> { data, at }
  var liveQuoteTimer = null;
  var liveQuoteSeq = 0;

  function cachedQuote(code) {
    var hit = liveQuoteCache[code];
    return (hit && Date.now() - hit.at < LIVE_QUOTE_TTL_MS) ? hit.data : null;
  }

  function patchLivePrices(container) {
    var rows = container.querySelectorAll('.ss-row[data-code], .ss-table-row[data-code], .ss-top-card[data-code]');
    var fresh = {};
    var missing = [];
    Array.prototype.forEach.call(rows, function (row) {
      var code = row.getAttribute('data-code');
      // 6자리 국내 종목코드만 - ETF 상품/해외 등 다른 식별자는 ?codes=가 못 받는다.
      if (!code || !/^\d{6}$/.test(code)) return;
      var hit = cachedQuote(code);
      if (hit) fresh[code] = hit;
      else if (missing.indexOf(code) === -1) missing.push(code);
    });

    // 캐시에 있는 건 즉시 반영한다 - 탭을 오갈 때 값이 '스캔 시점'으로 되돌아갔다가
    // 다시 채워지는 깜빡임이 없다.
    if (Object.keys(fresh).length) applyLiveQuotes(container, rows, fresh);
    if (!missing.length) {
      if (Object.keys(fresh).length) markPriceBasis(container, true);
      return;
    }

    clearTimeout(liveQuoteTimer);
    var seq = ++liveQuoteSeq;
    liveQuoteTimer = setTimeout(function () {
      global.NineAPI.domesticQuotes(missing.slice(0, LIVE_QUOTE_MAX_CODES), {request:StrategySearch.fetchJson})
        .then(function (list) {
          var byCode = {};
          (list || []).forEach(function (d) {
            if (!d || d.code == null) return;
            byCode[String(d.code)] = d;
            liveQuoteCache[String(d.code)] = { data: d, at: Date.now() };
          });
          if (seq !== liveQuoteSeq) return;   // 그사이 다시 그려졌다 - 늦은 응답은 버린다
          applyLiveQuotes(container, container.querySelectorAll('.ss-row[data-code], .ss-table-row[data-code], .ss-top-card[data-code]'), byCode);
          markPriceBasis(container, true);
        })
        .catch(function () {
          if (seq !== liveQuoteSeq) return;
          // 실패해도 스캔 값을 지우지 않는다. 다만 '스캔 시점' 표시를 그대로 남겨
          // 실시간인 척하지 않게 한다.
          markPriceBasis(container, false);
        });
    }, LIVE_QUOTE_DEBOUNCE_MS);
  }

  function applyLiveQuotes(container, rows, byCode) {
    Array.prototype.forEach.call(rows, function (row) {
      var live = byCode[row.getAttribute('data-code')];
      if (!live) return;   // 응답에 없는 종목은 '스캔 시점' 표시를 그대로 둔다
      if (row.classList.contains('ss-top-card')) { updateTopCard(row, live); return; }   // TOP 3 카드 - 갭 정렬·필터 대상이 아니다

      // 정렬·필터가 쓸 수 있게 행에 갭을 남긴다. 표 뷰든 카드 뷰든 한 곳에서만 기록한다.
      var rowScan = Number((row.querySelector('[data-scan-price]') || {getAttribute: function () { return null; }})
        .getAttribute('data-scan-price'));
      var rowGap = (live.price != null && !isNaN(live.price)) ? gapPercent(Number(live.price), rowScan) : null;
      if (rowGap == null) row.removeAttribute('data-gap-pct');
      else row.setAttribute('data-gap-pct', rowGap.toFixed(2));

      var priceCell = row.querySelector('.ss-col-price');
      if (priceCell && live.price != null && !isNaN(live.price)) {
        var scanPrice = Number(priceCell.getAttribute('data-scan-price'));
        var valEl = priceCell.querySelector('.ss-price-val');
        var basisEl = priceCell.querySelector('.ss-price-basis');
        if (valEl) valEl.textContent = fmtWon(live.price);
        if (basisEl) basisEl.innerHTML = scanGapHtml(Number(live.price), scanPrice, priceCell.getAttribute('data-scan-date'));
        priceCell.className = priceCell.className.replace('is-scan', 'is-live');
      }

      // 카드 뷰(기본 화면)는 표와 마크업이 달라 따로 갱신한다.
      var quote = row.querySelector('.ss-row-quote');
      if (quote && live.price != null && !isNaN(live.price)) {
        var cardScan = Number(quote.getAttribute('data-scan-price'));
        var cardPrice = quote.querySelector('.ss-row-price');
        var cardTag = quote.querySelector('.ss-row-basis-tag');
        if (cardPrice) cardPrice.textContent = fmt(live.price);
        if (cardTag) cardTag.innerHTML = scanGapHtml(Number(live.price), cardScan, quote.getAttribute('data-scan-date'));
        quote.className = quote.className.replace('is-scan', 'is-live');
      }
      var cardRate = row.querySelector('.ss-row-rate');
      if (cardRate && live.changeRate != null && !isNaN(live.changeRate)) {
        cardRate.textContent = chgSign(live.changeRate);
        cardRate.className = 'ss-row-rate ' + chgClass(live.changeRate);
      }

      // data-label(모바일에서 셀 앞에 붙는 항목명)은 카테고리마다 '등락률'/'전일대비'로
      // 달라서 그대로 둔다 - className만 바꾸면 속성은 유지된다.
      var changeCell = row.querySelector('.ss-col-change');
      if (changeCell && live.changeRate != null && !isNaN(live.changeRate)) {
        changeCell.textContent = fmtChange(live.changeRate);
        changeCell.className = 'ss-col-change ' + chgClass(live.changeRate);
      }
    });
    applyGapView(container);
  }

  // ---- 스캔 대비 갭 정렬·필터 ----
  //
  // 2026-09-02 사용자 지적: "다 오른 지표만 보고 매매할 수는 없잖아". 맞는 말이다.
  // 조건 판정은 어제 종가 기준인데 진입은 오늘 아침이라, 목록 상단이 이미 뛴 종목으로
  // 채워지기 쉽다. 갭 값은 이미 계산하고 있었으니(gapPercent) 그걸 기준으로
  // "아직 안 오른 것"을 골라볼 수 있게 한다.
  //
  // 순위 열은 그대로 스캔 순위다 - 정렬을 바꿔도 순위 숫자를 다시 매기지 않는다.
  // 그 숫자는 "조건을 얼마나 잘 만족했는가"이지 화면 순서가 아니다.
  var activeGapFilter = '';
  var activeGapSort = '';

  function rowGapValue(row) {
    var raw = row.getAttribute('data-gap-pct');
    if (raw == null || raw === '') return null;
    var v = Number(raw);
    return isFinite(v) ? v : null;
  }

  function gapFilterPass(gap) {
    if (!activeGapFilter) return true;
    if (gap == null) return false;              // 실시간 값이 없는 행은 판단 불가
    if (activeGapFilter === 'down') return gap <= 0;
    if (activeGapFilter === 'lt3') return gap < 3;
    return true;
  }

  function applyGapView(container) {
    var tools = container.querySelector('#ssGapTools');
    var rows = container.querySelectorAll('.ss-row[data-code], .ss-table-row[data-code]');
    if (!rows.length) { if (tools) tools.hidden = true; return; }

    var withGap = 0;
    Array.prototype.forEach.call(rows, function (row) { if (rowGapValue(row) != null) withGap += 1; });
    // 실시간 값이 하나도 없으면 도구가 의미 없다 - 켜두면 빈 목록만 만든다.
    if (tools) tools.hidden = withGap === 0;
    if (!withGap) {
      Array.prototype.forEach.call(rows, function (row) { row.hidden = false; });
      return;
    }

    var shown = 0;
    Array.prototype.forEach.call(rows, function (row) {
      var pass = gapFilterPass(rowGapValue(row));
      row.hidden = !pass;
      if (pass) shown += 1;
    });

    if (activeGapSort) {
      // 같은 부모 안에서만 재배치한다(표와 카드가 섞이지 않게).
      var groups = [];
      Array.prototype.forEach.call(rows, function (row) {
        if (groups.indexOf(row.parentNode) === -1) groups.push(row.parentNode);
      });
      groups.forEach(function (parent) {
        var kids = Array.prototype.filter.call(parent.children, function (el) {
          return el.hasAttribute && el.hasAttribute('data-code');
        });
        kids.sort(function (a, b) {
          var ga = rowGapValue(a), gb = rowGapValue(b);
          // 갭을 모르는 행은 항상 뒤로 - 정렬 기준이 없는 걸 위로 올리면 오해를 준다.
          if (ga == null && gb == null) return 0;
          if (ga == null) return 1;
          if (gb == null) return -1;
          return activeGapSort === 'asc' ? ga - gb : gb - ga;
        });
        kids.forEach(function (el) { parent.appendChild(el); });
      });
    }

    var count = container.querySelector('[data-gap-count]');
    if (count) {
      count.textContent = activeGapFilter
        ? (shown + '개 표시 · 실시간 확인 ' + withGap + '개')
        : ('실시간 확인 ' + withGap + '개');
    }
  }

  function wireGapTools(container) {
    var tools = container.querySelector('#ssGapTools');
    if (!tools || tools.dataset.wired === '1') return;
    tools.dataset.wired = '1';
    tools.addEventListener('change', function (e) {
      var t = e.target;
      if (!t) return;
      if (t.hasAttribute('data-gap-filter')) activeGapFilter = t.value;
      else if (t.hasAttribute('data-gap-sort')) activeGapSort = t.value;
      else return;
      applyGapView(container);
    });
  }

  // 표 위 안내문에 어떤 값이 어느 시점 기준인지 한 줄로 밝힌다.
  function markPriceBasis(container, live) {
    var meta = container.querySelector('#ssPriceBasis');
    if (!meta) return;
    meta.textContent = live
      ? '가격·등락률은 방금 조회한 실시간 값이고, 순위·전략 지표·재무는 스캔 시점 기준입니다. "스캔 대비"는 스캔가에서 지금까지 움직인 폭입니다.'
      : '실시간 시세를 불러오지 못해 가격·등락률도 스캔 시점 값을 그대로 보여줍니다.';
    meta.className = 'ss-price-basis-note' + (live ? '' : ' is-stale');
  }

  function chgClass(rt) {
    if (rt == null) return 'ss-flat';
    var r = parseFloat(rt);
    return r > 0 ? 'ss-up' : (r < 0 ? 'ss-down' : 'ss-flat');
  }
  function chgSign(rt) {
    if (rt == null) return '';
    var r = parseFloat(rt);
    var arrow = r > 0 ? '▲' : (r < 0 ? '▼' : '');
    return arrow + Math.abs(r).toFixed(2) + '%';
  }
  function fmtChange(rt) { return rt == null || isNaN(Number(rt)) ? '—' : chgSign(rt); }
  function fmt(n) { return global.NineUI.number(n, { round: true, missing: '—' }); }
  function fmtWon(n) { return n == null || isNaN(Number(n)) ? '—' : fmt(n) + '원'; }
  function fmtPct(n) { return n == null || isNaN(Number(n)) ? '—' : Number(n).toFixed(1) + '%'; }
  function fmtPctExact(n) { return n == null || isNaN(Number(n)) ? '—' : Number(n).toFixed(2) + '%'; }
  function fmtPctSigned(n) {
    if (n == null || !isFinite(Number(n))) return '—';
    var value = Number(n);
    return (value > 0 ? '+' : '') + value.toFixed(1) + '%';
  }
  function fmtMillion(n) { return n == null ? '-' : global.NineUI.number(n, {round:true}); }

  function escapeHtml(s) { return global.NineUI.escapeHtml(s); }
  function escapeAttr(s) { return escapeHtml(s); }

  // ---- ETF 구성종목 모달 ----
  // scripts/cloud-vm/main.py의 /etf-components/{code}(KIS ETF구성종목시세)를 직접 호출한다
  // (다른 온디맨드 종목 데이터 - /domestic-news, /investor-flow 등 - 와 동일하게 GAS를
  // 거치지 않고 브라우저가 goodbyestar.cloud를 직접 호출).
  var ETF_COMPONENTS_URL = 'https://goodbyestar.cloud/etf-components/';
  var etfModalOverlay = null;
  var etfModalRequestId = 0;

  function closeEtfComponentsModal() {
    if (!etfModalOverlay) return;
    etfModalOverlay.remove();
    etfModalOverlay = null;
    document.removeEventListener('keydown', onEtfModalKeydown);
  }

  function onEtfModalKeydown(event) {
    if (event.key === 'Escape') closeEtfComponentsModal();
  }

  function etfComponentRowHtml(item, index) {
    var cls = chgClass(item.changeRatePct);
    return '<tr class="ss-etf-comp-row" data-code="' + escapeAttr(item.code) + '" data-name="' + escapeAttr(item.name || item.code || '-') + '" tabindex="0">'
      + '<td class="ss-etf-comp-rank">' + (index + 1) + '</td>'
      + '<td class="ss-etf-comp-name">' + stockIconHtml(item.code, 'ss-etf-comp-icon') + '<span>' + escapeHtml(item.name || item.code || '-') + '</span></td>'
      + '<td class="ss-etf-comp-weight">' + fmtPct(item.weightPct) + '</td>'
      + '<td>' + fmt(item.price) + '원</td>'
      + '<td class="' + cls + '">' + chgSign(item.changeRatePct) + '</td>'
      + '</tr>';
  }

  function modalValue(value, suffix) {
    return value == null || value === '' ? '—' : escapeHtml(String(value)) + (suffix || '');
  }

  function renderEtfComponentsBody(body, data, product) {
    var components = (data && data.components) || [];
    if (!components.length) {
      body.innerHTML = '<p class="ss-etf-empty">이 ETF는 구성종목 정보를 제공하지 않습니다. '
        + '해외 지수를 추종하는 ETF는 구성종목 조회 대상이 아닙니다.</p>';
      return;
    }
    var summaryCls = chgClass(data.changeRatePct);
    var totalCount = data.componentCount != null ? Number(data.componentCount) : components.length;
    var top10Weight = components.slice(0, 10).reduce(function (sum, item) { return sum + (Number(item.weightPct) || 0); }, 0);
    var basisDate = data.asOf || data.baseDate || data.dataDate || data.updatedAt || '';
    product = product || {};
    var deviation = firstValue(data, ['deviationRate', 'deviationRatePct', 'trackingError', '괴리율']);
    var aum = firstValue(data, ['aum', 'assets', 'assetUnderManagement']) || product.aum;
    var fee = firstValue(data, ['totalExpenseRatio', 'expenseRatio', 'fee']);
    var listedDate = firstValue(data, ['listedDate', 'listingDate']) || product.listedDate;
    var underlyingIndex = firstValue(data, ['underlyingIndex', 'baseIndex', 'indexName']);
    var modalFacts = [
      ['상품명', product.name || data.name], ['종목코드', product.code || data.code],
      ['운용사', product.provider], ['현재가', firstValue(data, ['price', 'currentPrice']) || product.price, '원'],
      ['NAV', data.nav], ['괴리율', deviation, '%'], ['운용자산', aum], ['총보수', fee, '%'],
      ['상장일', listedDate], ['기초지수', underlyingIndex], ['구성종목 수', totalCount, '개'],
      ['데이터 기준일', basisDate || product.date]
    ];
    modalFacts = modalFacts.filter(function (fact) { return fact[1] != null && String(fact[1]).trim() !== ''; });
    body.innerHTML = '<div class="ss-etf-facts">' + modalFacts.map(function (fact) {
      return '<div><dt>' + escapeHtml(fact[0]) + '</dt><dd>' + modalValue(fact[1], fact[2]) + '</dd></div>';
    }).join('') + '</div>'
      + '<div class="ss-etf-summary">'
      + '<span>현재가 <b class="' + summaryCls + '">' + fmtWon(firstValue(data, ['price', 'currentPrice']) || product.price) + ' ' + fmtChange(data.changeRatePct != null ? data.changeRatePct : product.changeRate) + '</b></span>'
      + '<span>상위 10종목 비중 <b>' + top10Weight.toFixed(1) + '%</b></span>'
      + '<span>현재 표시 <b>' + components.length + '개</b></span>'
      + '</div>'
      + '<div class="ss-etf-table-wrap"><table class="ss-etf-table">'
      + '<thead><tr><th>순위</th><th>종목명</th><th>비중</th><th>현재가</th><th>등락률</th></tr></thead>'
      + '<tbody>' + components.map(etfComponentRowHtml).join('') + '</tbody>'
      + '</table></div>';
  }

  function openEtfComponentsModal(code, name, product) {
    closeEtfComponentsModal();
    var requestId = ++etfModalRequestId;
    var overlay = document.createElement('div');
    overlay.className = 'ss-etf-modal-overlay';
    overlay.innerHTML = '<div class="ss-etf-modal" role="dialog" aria-modal="true" aria-label="'
      + escapeAttr(name) + ' 구성종목">'
      + '<div class="ss-etf-modal-head"><strong>' + escapeHtml(name) + ' 구성종목</strong>'
      + '<button type="button" class="ss-etf-modal-close" aria-label="닫기">✕</button></div>'
      + '<div class="ss-etf-modal-body"><p class="ss-etf-loading">' + global.NineUI.spinner() + '불러오는 중...</p></div>'
      + '</div>';
    document.body.appendChild(overlay);
    etfModalOverlay = overlay;
    overlay.addEventListener('click', function (event) {
      if (event.target === overlay) closeEtfComponentsModal();
      var componentRow = event.target.closest ? event.target.closest('.ss-etf-comp-row') : null;
      if (componentRow) {
        var componentCode = componentRow.getAttribute('data-code');
        var componentName = componentRow.getAttribute('data-name') || componentCode;
        if (componentCode) global.location.href = STOCK_DETAIL_PAGE + '?code=' + encodeURIComponent(componentCode) + '&name=' + encodeURIComponent(componentName);
      }
    });
    overlay.querySelector('.ss-etf-modal-close').addEventListener('click', closeEtfComponentsModal);
    document.addEventListener('keydown', onEtfModalKeydown);

    var body = overlay.querySelector('.ss-etf-modal-body');
    fetchJson(ETF_COMPONENTS_URL + encodeURIComponent(code))
      .then(function (payload) {
        if (requestId !== etfModalRequestId) return; // 그 사이 닫혔거나 다른 ETF를 다시 열었으면 무시
        renderEtfComponentsBody(body, (payload && payload.data) || payload, product);
      })
      .catch(function () {
        if (requestId !== etfModalRequestId) return;
        body.innerHTML = '<p class="ss-etf-empty ss-etf-error">구성종목을 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.</p>';
      });
  }

  global.StrategySearch = { init: init, refresh: function () { var container = document.querySelector(CONTAINER_SELECTOR); if (container) loadScan(container); }, fetchJson: fetchJson };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})(window);
