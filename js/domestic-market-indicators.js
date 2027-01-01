(function (global) {
  'use strict';

  var API_URL = 'https://goodbyestar.cloud/domestic-market-indicators';
  // 2026-08-23: 분봉(1,500봉x2종목)을 기본 응답에서 빼고 이 엔드포인트로 온디맨드
  // 조회한다(사용자 리포트: "코스피·코스닥 주간현물 차트가 유독 느려" - 응답 256KB의
  // 절반 가까이가 기본 탭(일봉)에서 안 쓰이는 분봉이었음). js/domestic-market-indicators.js
  // 안 이 파일에서만 쓰인다.
  var CHART_API_URL = 'https://goodbyestar.cloud/domestic-market-indicators/chart';
  var WS_URL = 'wss://goodbyestar.cloud/ws/market-indicators?symbols=KOSPI,KOSDAQ';
  var KST_OFFSET_SEC = 9 * 60 * 60;
  var CHART_HEIGHT = 230;
  var FUNDS_REFRESH_MS = 10 * 60 * 1000;
  var chartInstances = {};
  var drawingStates = {};
  var socket = null;
  var reconnectTimer = null;
  var reconnectDelay = 1500;
  var socketGeneration = 0;
  var staleTimer = null;
  var dmiRoot = null;
  var nextDayRefresh = 0;

  function resizeDmiCharts() {
    global.requestAnimationFrame(function () {
      Object.keys(chartInstances).forEach(function (key) {
        var inst = chartInstances[key];
        if (!inst || !inst.chart || !inst.element || !inst.chart.resize) return;
        var width = inst.element.clientWidth;
        var height = inst.element.clientHeight;
        if (width > 0 && height > 0) {
          try { inst.chart.resize(width, height); } catch (e) { /* 레이아웃 정리 후 다음 요청에서 재시도 */ }
        }
      });
    });
  }
  global.addEventListener('tistory-chart-resize', resizeDmiCharts);

  function escapeHtml(value) { return global.NineUI.escapeHtml(value); }

  function fetchJson() {
    return global.NineHttp.json(API_URL, {fetchOptions:{cache:'no-store'}}).then(function (payload) {
      if (!payload || payload.success === false) throw new Error('invalid response');
      return payload.data || payload;
    });
  }

  // 2026-08-23: 분봉 온디맨드 조회 - /domestic-market-indicators/chart?market=&interval=
  function fetchChartInterval(market, interval) {
    var url = CHART_API_URL + '?market=' + encodeURIComponent(market) + '&interval=' + encodeURIComponent(interval);
    return global.NineHttp.json(url, {fetchOptions:{cache:'no-store'}}).then(function (payload) {
      if (!payload || payload.success === false) throw new Error('invalid response');
      return payload.data || payload;
    });
  }

  // 2026-08-22 요청: "코스피·코스닥 주간현물" 헤더가 주말에도 "(09:00~15:45)"만 보여서
  // 장중인 것처럼 보인다는 지적 - js/kospi-futures.js의 isMarketOpen/isKrxHoliday와 같은
  // 방식(KST 기준 요일+시각, 주말·공휴일은 별도 목록)으로 "(휴장)"/"(장 마감)" 배지를
  // 추가한다. 이 위젯은 코스피·코스닥 현물(09:00~15:45, 야간 세션 없음)만 다루므로
  // kospi-futures.js보다 단순한 단일 세션 판정이면 충분하다.
  function domesticCashMarketStatusLabel() {
    // 2026-09-05: 판정을 js/skin-shell.js의 MarketHours로 옮겼다. 이 위젯은 현물을
    // 다루는데 마감을 15:45(지수선물 마감)로 잡고 있어서 15:30~15:45에 정규장인 것처럼
    // 보였다. 휴장일 표도 MarketHours가 단독으로 들고 있다.
    var hours = window.MarketHours;
    if (!hours) return '';
    if (hours.isKrHoliday()) return '(휴장)';
    return hours.krCash().open ? '' : '(장 마감)';
  }

  var LIVE_STATUS_STATE = { '실시간': 'live', '지연': 'stale', '연결 재시도': 'retry' };

  function setLiveStatus(text) {
    var node = dmiRoot && dmiRoot.querySelector('[data-dmi-connection]');
    if (!node) return;
    node.textContent = text;
    node.setAttribute('data-state', LIVE_STATUS_STATE[text] || 'init');
  }

  function scheduleReconnect() {
    if (document.hidden || reconnectTimer) return;
    var delay = reconnectDelay;
    reconnectDelay = Math.min(30000, Math.round(reconnectDelay * 1.8));
    reconnectTimer = setTimeout(function () { reconnectTimer = null; connectSocket(); }, delay);
  }

  function closeSocket(reconnect) {
    socketGeneration += 1;
    if (reconnectTimer) clearTimeout(reconnectTimer);
    if (staleTimer) clearTimeout(staleTimer);
    reconnectTimer = null;
    staleTimer = null;
    var current = socket;
    socket = null;
    if (current) { try { current.close(); } catch (error) {} }
    if (reconnect) scheduleReconnect();
  }

  function refreshDayBars() {
    var now = Date.now();
    if (now < nextDayRefresh) return;
    nextDayRefresh = now + 30000;
    var root = dmiRoot;
    fetchJson().then(function (data) {
      if (root !== dmiRoot) return;
      var indices = root._dmiData.indices;
      Object.keys(data.indices || {}).forEach(function (market) {
        var day = data.indices[market].intervals && data.indices[market].intervals.day;
        if (indices[market] && indices[market].intervals && day && day.rows && day.rows.length) {
          indices[market].intervals.day = day;
        }
      });
      renderCharts(root, indices);
    }).catch(function () {});
  }

  function applyLiveSnapshot(packet) {
    if (!dmiRoot || !dmiRoot._dmiData || !Array.isArray(packet.data)) return;
    var data = dmiRoot._dmiData;
    packet.data.forEach(function (quote) {
      if (!quote || !quote.symbol || typeof quote.price !== 'number') return;
      var index = data.indices && data.indices[quote.symbol];
      if (!index || !index.intervals) return;
      index.quote = index.quote || {};
      index.quote.price = quote.price;
      index.quote.change = quote.change;
      index.quote.change_rate = quote.change_rate;
      index.quote.updated_at = quote.updated_at;
      var daily = index.intervals.day && index.intervals.day.rows || [];
      var last = daily[daily.length - 1];
      var quoteTime = Date.parse(quote.updated_at);
      if (!last || !isFinite(quoteTime)) return;
      var quoteDay = new Date(quoteTime + KST_OFFSET_SEC * 1000).toISOString().slice(0, 10);
      if (last.date !== quoteDay) {
        if (last.date < quoteDay) refreshDayBars();
        return;
      }
      last.close = quote.price;
      last.high = Math.max(Number(last.high) || quote.price, quote.price);
      last.low = Math.min(Number(last.low) || quote.price, quote.price);
    });
    renderCharts(dmiRoot, data.indices || {});
    renderSpotQuotes(dmiRoot, data.indices || {});
  }

  function connectSocket() {
    if (document.hidden || socket || !global.WebSocket || !dmiRoot) return;
    var generation = socketGeneration;
    setLiveStatus('연결 재시도');
    try { socket = new WebSocket(WS_URL); } catch (error) { socket = null; scheduleReconnect(); return; }
    socket.onopen = function () {
      if (generation !== socketGeneration) return;
      reconnectDelay = 1500;
      setLiveStatus('실시간');
    };
    socket.onmessage = function (event) {
      if (generation !== socketGeneration) return;
      var packet;
      try { packet = JSON.parse(event.data); } catch (error) { return; }
      if (!packet || packet.type !== 'market-indicators') return;
      applyLiveSnapshot(packet);
      setLiveStatus('실시간');
      if (staleTimer) clearTimeout(staleTimer);
      staleTimer = setTimeout(function () { setLiveStatus('지연'); }, 20000);
    };
    socket.onerror = function () { setLiveStatus('연결 재시도'); };
    socket.onclose = function () {
      if (generation !== socketGeneration) return;
      socket = null;
      setLiveStatus('연결 재시도');
      scheduleReconnect();
    };
  }

  // 차트 라이브러리는 공용 로더(skin-shell.js NineUI) 한 곳에서만 받는다(버전·무결성 해시 단일 출처).
  function loadCharts() { return global.NineUI.loadChartLibrary(); }

  function isDark() {
    return document.documentElement.classList.contains('dark');
  }

  function chartThemeOptions() {
    if (global.MarketChartStyle) return global.MarketChartStyle.theme(isDark());
    var line = global.NineUI.chartTone('line');
    return {
      // Keep the attribution/logo behavior identical to the KOSPI200 futures chart.
      layout: { background: { color: 'transparent' }, textColor: global.NineUI.chartTone('sub'), attributionLogo: false },
      // 코스피·코스닥도 선물 차트와 같은 일반적인 캔들 차트로 표시한다.
      grid: {
        vertLines: { color: line },
        horzLines: { color: line }
      },
      // 차트 DOM의 CSS border가 아니라 Lightweight Charts가 canvas 안에 직접 그리는
      // 오른쪽·아래 축 테두리다. 차트를 둘러싼 네모처럼 보이지 않게 둘 다 끈다.
      rightPriceScale: { borderVisible: false },
      timeScale: { borderVisible: false }
    };
  }

  function chartPriceFormatter(value) {
    return value == null || isNaN(value) ? '' : value.toLocaleString('ko-KR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }

  function spotPrice(value) {
    if (value == null || isNaN(Number(value))) return '-';
    return Number(value).toLocaleString('ko-KR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }

  function spotChange(value, digits) {
    if (value == null || isNaN(Number(value))) return '-';
    var number = Number(value);
    var precision = digits == null ? 2 : digits;
    if (number > 0) return '▲ ' + Math.abs(number).toFixed(precision);
    if (number < 0) return '▼ ' + Math.abs(number).toFixed(precision);
    return (0).toFixed(precision);
  }

  function renderSpotQuotes(root, indices) {
    var mount = root && root.querySelector('.dmi-spot-quotes');
    if (!mount) return;
    var rows = ['KOSPI', 'KOSDAQ'].map(function (market) {
      var item = indices && indices[market] || {};
      var quote = item.quote || {};
      var rows = item.intervals && item.intervals.day && item.intervals.day.rows || [];
      var last = rows.length ? rows[rows.length - 1] : {};
      var price = quote.price != null ? quote.price : last.close;
      var change = quote.change;
      var rate = quote.change_rate;
      var direction = change != null ? change : rate;
      var cls = Number(direction) > 0 ? 'dmi-positive' : Number(direction) < 0 ? 'dmi-negative' : '';
      return '<tr>'
        + '<th scope="row">' + escapeHtml(item.name || market) + '</th>'
        + '<td class="dmi-spot-price ' + cls + '">' + spotPrice(price) + '</td>'
        + '<td class="' + cls + '">' + spotChange(change) + '</td>'
        + '<td class="' + cls + '">' + spotChange(rate) + '%</td>'
        + '</tr>';
    }).join('');
    mount.innerHTML = '<table class="dmi-spot-table">'
      + '<caption class="dmi-visually-hidden">국내 현물 지수</caption>'
      + '<thead><tr><th scope="col">지수</th><th scope="col">현재가</th><th scope="col">전일 대비</th><th scope="col">등락률</th></tr></thead>'
      + '<tbody>' + rows + '</tbody></table>';
  }

  function mergeOptions(base, extra) {
    var merged = {};
    Object.keys(base).forEach(function (key) { merged[key] = base[key]; });
    Object.keys(extra).forEach(function (key) { merged[key] = extra[key]; });
    return merged;
  }

  function drawingStorageKey(key, interval) {
    return 'tistory-ticker:dmi-drawings:' + key + ':' + interval;
  }

  function collapseStorageKey(market) {
    return 'tistory-ticker:dmi-collapsed:' + market;
  }

  function loadCollapsed(market) {
    try { return global.localStorage.getItem(collapseStorageKey(market)) === '1'; } catch (e) { return false; }
  }

  // 번호 박스 머리줄의 [숨기기]/[펼치기] 버튼. 접은 상태는 key별로 이 브라우저에 저장한다.
  function sectionCollapseButton(key, collapsed, className) {
    return '<button type="button" class="dmi-section-collapse' + (className ? ' ' + className : '') + '" data-dmi-collapse="' + key + '" aria-expanded="' + !collapsed + '">' + (collapsed ? '펼치기' : '숨기기') + '</button>';
  }

  function toggleSection(event) {
    var button = event.target.closest ? event.target.closest('[data-dmi-collapse]') : null;
    var section = button && button.closest('.mi-block');
    if (!section) return false;
    var collapsed = !section.classList.contains('dmi-collapsed');
    section.classList.toggle('dmi-collapsed', collapsed);
    button.textContent = collapsed ? '펼치기' : '숨기기';
    button.setAttribute('aria-expanded', String(!collapsed));
    saveCollapsed(button.getAttribute('data-dmi-collapse'), collapsed);
    return true;
  }

  function saveCollapsed(market, collapsed) {
    try { global.localStorage.setItem(collapseStorageKey(market), collapsed ? '1' : '0'); } catch (e) { /* 무시 */ }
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

  var DMI_DRAWING_STORE = {
    key: function (code, tf) { return drawingStorageKey(code, tf); },
    kinds: ['lines', 'paths', 'circles', 'hlines', 'boxes'],
    legacyArray: true
  };

  function drawingButtons(element) {
    var panel = element.closest ? element.closest('.dmi-panel') : null;
    var find = function (cls) { return panel ? panel.querySelector(cls) : null; };
    return {
      line: find('.dmi-line-toggle'), circle: find('.dmi-circle-toggle'), box: find('.dmi-box-toggle'),
      hline: find('.dmi-hline-toggle'), pencil: find('.dmi-pencil-toggle'), pen: find('.dmi-pen-toggle'), clear: find('.dmi-draw-clear')
    };
  }

  function setupDrawing(key, element, chart, series, interval, points) {
    destroyDrawing(key);
    var state = { key: key, interval: interval, ctl: null, points: points, detached: false };
    drawingStates[key] = state;
    loadChartDrawing().then(function (Drawing) {
      if (state.detached || drawingStates[key] !== state || !document.body.contains(element)) return;
      // 다른 렌더가 같은 칸의 DOM을 이미 갈아엎어 이 차트가 화면에서 떨어졌다면(예: 스크립트가 두 번 실행된 모바일) 붙이지 않는다.
      var chartEl = chart.chartElement ? chart.chartElement() : null;
      if (chartEl && !element.contains(chartEl)) return;
      var panel = element.closest('.dmi-panel');
      var current = chartInstances[key];
      if (current && current.chart === chart && current.volSeries && global.NineChartCore.bindVolumeStyle) {
        current.styledVolume = global.NineChartCore.bindVolumeStyle(chart, current.volSeries);
        current.styledVolume.setData(volumeData(state.points));
      }
      if (panel) state.candleStyleOff = global.NineChartCore.installCandleStyle(chart, series, panel.querySelector('.dmi-draw-buttons'));
      state.ctl = Drawing.attach({
        core: global.NineChartCore, container: element, chart: chart, series: series, bars: drawingBars(state.points),
        key: key, timeframe: interval,
        className: 'dmi-drawing-layer', ariaLabel: '차트 그리기 영역',
        bounds: 'container', point: 'anchored', tools: ['line', 'pencil', 'pen', 'circle', 'box', 'hline'],
        buttons: drawingButtons(element), store: DMI_DRAWING_STORE,
        style: { stroke: '#e11d48', dots: true, previewDash: true },
        sync: false
      });
    }).catch(function () { /* 공통 엔진을 못 받아도 차트는 그대로 */ });
  }

  function refreshDrawing(key, points) {
    var state = drawingStates[key];
    if (!state) return;
    state.points = points;
    if (state.ctl && !state.ctl.detached) {
      state.ctl.shapes.bars = drawingBars(points);
      state.ctl.schedule(true);
    }
  }

  function destroyDrawing(key) {
    var state = drawingStates[key];
    if (!state) return;
    state.detached = true;
    if (state.candleStyleOff) state.candleStyleOff();
    if (state.ctl) state.ctl.detach();
    drawingStates[key] = null;
  }

  function installStyle() {
    if (document.getElementById('dmi-style') || document.querySelector('link[href*="/css/domestic-market-indicators.css"]')) return;
    var link = document.createElement('link');
    link.id = 'dmi-style';
    link.rel = 'stylesheet';
    link.href = 'https://goodbyestarwars.github.io/tistory-ticker/css/domestic-market-indicators.css?v=20261231-merge-filters';
    document.head.appendChild(link);
  }

  function formatNumber(value) {
    if (value == null || isNaN(Number(value))) return '-';
    return Number(value).toLocaleString('ko-KR', { maximumFractionDigits: 1 });
  }

  function formatFunds(value, unit) {
    if (value == null || isNaN(Number(value))) return '-';
    var amount = Number(value);
    if (unit === 'million_krw') amount *= 1000000;
    if (unit === 'hundred_million_krw') amount *= 100000000;
    if (amount >= 1000000000000) return (amount / 1000000000000).toFixed(1) + '조원';
    if (amount >= 100000000) return (amount / 100000000).toFixed(1) + '억원';
    return formatNumber(amount) + '원';
  }

  // formatFunds()는 항상 양수라고 가정하고 만/억/조 단위 분기를 ">=" 비교로 판단해서,
  // 순매수/순매도처럼 음수가 나올 수 있는 값을 그대로 넘기면 억/조 단위로 못 줄이고
  // "-239,707,000,000원"처럼 원 단위 그대로 나온다 - 기존 신용잔고/고객예탁금은 항상
  // 양수라 이 문제가 안 드러났을 뿐이라 formatFunds() 자체는 그대로 두고, 부호를 떼어
  // 절대값으로 단위를 맞춘 뒤 부호를 다시 붙인다.
  function formatSignedFunds(value, unit) {
    if (value == null || isNaN(Number(value))) return '-';
    var amount = Number(value);
    var sign = amount > 0 ? '+' : amount < 0 ? '-' : '';
    return sign + formatFunds(Math.abs(amount), unit);
  }

  // 2026-08-14 요청: "최근 평균"(대략 한 달 영업일) 옆에 "1년 평균"(연간 영업일 근사치)도
  // 같이 보여주고, 평균선을 그은 미니 그래프에서 지금 값이 평균보다 위/아래인지 색으로
  // 구분한다. RECENT/YEAR 상수는 scripts/cloud-vm/domestic_market_indicators.py의
  // _PROGRAM_TRADING_RECENT_DAYS/_PROGRAM_TRADING_YEAR_DAYS와 맞춘다.
  var RECENT_AVERAGE_DAYS = 20;
  var YEAR_AVERAGE_DAYS = 252;

  function fundSeriesValues(funds, field) {
    return (funds.series || []).map(function (row) {
      var source = field === 'credit' ? row.credit : row.market_funds;
      if (field === 'credit' && source != null && typeof source !== 'object') return Number(source);
      return source && Number(source[field === 'credit' ? 'loan_total' : 'investor_deposits']);
    }).filter(function (value) { return isFinite(value); });
  }

  // 신용대주잔고/예탁증권담보융자(KOFIA) - fundSeriesValues와 같은 역할이지만 series
  // 모양이 { date, lending, collateral }로 더 단순해서 별도 헬퍼로 뺐다.
  function leverageSeriesValues(detail, field) {
    return (detail.series || []).map(function (row) { return row[field]; })
      .filter(function (value) { return typeof value === 'number' && isFinite(value); });
  }

  function averageOf(values, limit) {
    var slice = limit ? values.slice(-limit) : values;
    if (!slice.length) return null;
    return slice.reduce(function (sum, value) { return sum + value; }, 0) / slice.length;
  }

  function averageText(values, unit, limit) {
    var avg = averageOf(values, limit);
    if (avg == null) return '-';
    var count = limit ? Math.min(limit, values.length) : values.length;
    return formatFunds(avg, unit) + ' (' + count + '개 평균)';
  }

  // 값 배열 + 1년 평균선을 그리는 미니 그래프. 전체 흐름이 상승이면 빨강, 하락이면
  // 파랑 한 색으로 그린다. 평균선은 참고선으로만 남겨 선 자체가 구간마다 쪼개져
  // 보이지 않게 한다.
  function miniAverageChart(values, average) {
    if (!values || values.length < 2 || average == null) return '';
    var w = 260, h = 46, pad = 3;
    var withAvg = values.concat([average]);
    var min = Math.min.apply(null, withAvg);
    var max = Math.max.apply(null, withAvg);
    var range = (max - min) || 1;
    function x(i) { return pad + (i / (values.length - 1)) * (w - pad * 2); }
    function y(v) { return h - pad - ((v - min) / range) * (h - pad * 2); }
    var segments = [];
    var first = values[0];
    var last = values[values.length - 1];
    var cls = last > first ? 'dmi-positive' : (last < first ? 'dmi-negative' : 'dmi-flat');
    function addSegment(x1, y1, x2, y2) {
      segments.push('<line x1="' + x1.toFixed(1) + '" y1="' + y1.toFixed(1)
        + '" x2="' + x2.toFixed(1) + '" y2="' + y2.toFixed(1)
        + '" class="dmi-mini-chart-line"></line>');
    }
    values.slice(0, -1).forEach(function (value, i) {
      var next = values[i + 1];
      var x1 = x(i), x2 = x(i + 1), y1 = y(value), y2 = y(next);
      var a = value - average, b = next - average;
      if ((a < 0 && b > 0) || (a > 0 && b < 0)) {
        var ratio = (average - value) / (next - value);
        var crossX = x1 + (x2 - x1) * ratio;
        var crossY = y(average);
        addSegment(x1, y1, crossX, crossY);
        addSegment(crossX, crossY, x2, y2);
      } else {
        addSegment(x1, y1, x2, y2);
      }
    });
    var avgY = y(average).toFixed(1);
    var areaPoints = values.map(function (value, index) {
      return x(index).toFixed(1) + ',' + y(value).toFixed(1);
    }).join(' ') + ' ' + (w - pad).toFixed(1) + ',' + (h - pad).toFixed(1) + ' ' + pad + ',' + (h - pad).toFixed(1);
    return '<svg class="dmi-mini-chart ' + cls + '" viewBox="0 0 ' + w + ' ' + h + '" preserveAspectRatio="none" aria-hidden="true">'
      + '<line x1="0" y1="' + (h * .25).toFixed(1) + '" x2="' + w + '" y2="' + (h * .25).toFixed(1) + '" class="dmi-mini-chart-guide"></line>'
      + '<line x1="0" y1="' + (h * .75).toFixed(1) + '" x2="' + w + '" y2="' + (h * .75).toFixed(1) + '" class="dmi-mini-chart-guide"></line>'
      + '<polygon points="' + areaPoints + '" class="dmi-mini-chart-area"></polygon>'
      + '<line x1="0" y1="' + avgY + '" x2="' + w + '" y2="' + avgY + '" class="dmi-mini-chart-avg"></line>'
      + segments.join('')
      + '</svg>';
  }

  function chartValuesWithFallback(values, current, average) {
    if (values && values.length >= 2) return values;
    // 프로그램매매 이력은 백필 전까지 하루치만 내려올 수 있다. 현재값과 평균값이
    // 같으면 두 점이 겹쳐 선이 안 보이므로, 그때는 순매수·순매도의 중립 기준인 0과
    // 현재값을 연결해 차트를 표시한다. 이력 데이터가 두 점 이상이면 원자료를 그대로 쓴다.
    if (current != null && average != null && isFinite(Number(current)) && isFinite(Number(average))) {
      var anchor = Number(average) === Number(current) ? 0 : Number(average);
      return [anchor, Number(current)];
    }
    return values || [];
  }

  function signed(value) {
    if (value == null || isNaN(Number(value))) return '-';
    var number = Number(value);
    return (number > 0 ? '+' : '') + formatNumber(number);
  }

  function pointFor(row, interval) {
    if (!row || row.open == null || row.high == null || row.low == null || row.close == null) return null;
    return {
      time: interval === 'minute' ? Number(row.ts) + KST_OFFSET_SEC : row.date,
      open: Number(row.open), high: Number(row.high), low: Number(row.low), close: Number(row.close),
      volume: Number(row.volume) > 0 ? Number(row.volume) : 0
    };
  }

  // 거래량 숫자: 단위는 공급자 응답 그대로(미검증이라 단위 문구를 붙이지 않는다). 만/억으로만 줄여 읽기 쉽게 한다.
  function formatVolume(v) {
    v = Number(v);
    if (!isFinite(v) || v <= 0) return '-';
    if (v >= 1e8) return (v / 1e8).toFixed(2).replace(/\.?0+$/, '') + '억';
    if (v >= 1e4) return (v / 1e4).toFixed(1).replace(/\.0$/, '') + '만';
    return global.NineUI.number(v, {round:true});
  }

  function ohlcFill(up) {
    return global.NineUI && typeof global.NineUI.chartOhlcFill === 'function'
      ? global.NineUI.chartOhlcFill(up) : (up ? '#E88D86' : '#79A7DE');
  }

  // Preserve the existing LWC line and axis-badge colors independently of bar fills.
  function axisColor(point) {
    var up = point.close >= point.open;
    return global.NineUI && global.NineUI.chartFill
      ? global.NineUI.chartFill(up) : (up ? '#FAE8E7' : '#E4EDF8');
  }

  function volumeAxisColor(points) {
    for (var i = points.length - 1; i >= 0; i--) {
      if (points[i].volume > 0) return axisColor(points[i]);
    }
    return '';
  }

  function volumeData(points) {
    var up = ohlcFill(true), down = ohlcFill(false);
    return points.filter(function (p) { return p.volume > 0; }).map(function (p) {
      return { time: p.time, value: p.volume, color: p.close >= p.open ? up : down, up: p.close >= p.open };
    });
  }

  function makeChart(key, element, rows, interval) {
    if (interval !== 'minute' && global.MarketChartHistory) {
      var source = dmiRoot && dmiRoot._dmiData && dmiRoot._dmiData.indices[key];
      var daily = source && source.intervals && source.intervals.day && source.intervals.day.rows || [];
      var merged = global.MarketChartHistory.merge(key, daily);
      rows = interval === 'week' ? global.MarketChartHistory.weekly(merged) : global.MarketChartHistory.isoRows(merged);
    }
    if (global.MarketChartHistory) {
      var note = element.parentNode.querySelector('.market-history-caption');
      if (!note) { note=document.createElement('small'); note.className='market-history-caption'; element.insertAdjacentElement('afterend',note); }
      var lastRow = rows && rows[rows.length - 1];
      var lastMinute = lastRow && Number(lastRow.ts);
      note.textContent = interval === 'minute'
        ? (lastMinute > 0 ? '마지막 분봉 · ' + new Date((lastMinute + KST_OFFSET_SEC) * 1000).toISOString().slice(0, 16).replace('T', ' ') + ' KST' : '분봉 시각 미확인')
        : global.MarketChartHistory.caption(rows);
    }
    var points = (rows || []).map(function (row) {
      var point = pointFor(row, interval);
      return point ? point : null;
    }).filter(Boolean);
    if (points.length < 2) {
      if (chartInstances[key]) {
        destroyDrawing(key);
        chartInstances[key].chart.remove();
        chartInstances[key] = null;
      }
      element.innerHTML = '<div class="dmi-chart-message">추이 데이터 없음</div>';
      return;
    }
    loadCharts().then(function (LWC) {
      if (!document.body.contains(element)) return;
      var current = chartInstances[key];
      if (current && current.interval === interval) {
        current.series.applyOptions({ priceLineColor: axisColor(points[points.length - 1]) });
        current.series.setData(points);
        if (current.volSeries) {
          var nextVolRows = volumeData(points);
          if (nextVolRows.length) current.volSeries.applyOptions({ priceLineColor: volumeAxisColor(points) });
          if (current.styledVolume) current.styledVolume.setData(nextVolRows);
          else current.volSeries.setData(nextVolRows);
          current.points = points;
        }
        refreshDrawing(key, points);
        return;
      }
      if (current) {
        destroyDrawing(key);
        current.chart.remove();
      }
      element.innerHTML = '';
      var chart = LWC.createChart(element, mergeOptions(chartThemeOptions(), {
        autoSize: true,
        height: CHART_HEIGHT,
        crosshair: { mode: LWC.CrosshairMode.Normal },
        // 얕은 병합에서 테마의 timeScale 객체를 교체하므로 축선 제거값도 함께 유지한다.
        timeScale: { timeVisible: interval === 'minute', secondsVisible: false, borderVisible: false },
        localization: { priceFormatter: chartPriceFormatter },
        // Mobile charts live inside a native horizontal scroll-snap deck.
        // Do not steal its swipe; desktop charts retain candle panning.
        handleScroll: { mouseWheel: true, pressedMouseMove: true,
          horzTouchDrag: !(global.matchMedia && global.matchMedia('(max-width: 767px)').matches),
          vertTouchDrag: false }
      }));
      var series = chart.addSeries(LWC.CandlestickSeries, {
        upColor: ohlcFill(true),
        downColor: ohlcFill(false),
        priceLineColor: axisColor(points[points.length - 1]),
        priceLineVisible: true,
        lastValueVisible: true
      });
      // 봉·축 글자 색은 관리자 '색상 설정'을 따르고 다크 전환·설정 변경 때 다시 입힌다.
      global.NineUI.onChartColors(chart, function () {
        series.applyOptions(global.NineUI.candleColors());
        chart.applyOptions({ layout: { textColor: chartThemeOptions().layout.textColor } });
      });
      series.setData(points);
      var volSeries = null;
      var volRows = volumeData(points);
      if (volRows.length) {
        series.priceScale().applyOptions({ scaleMargins: { top: 0.08, bottom: 0.25 } });
        volSeries = chart.addSeries(LWC.HistogramSeries, {
          priceFormat: { type: 'custom', formatter: formatVolume },
          priceScaleId: 'dmi-vol', lastValueVisible: true, priceLineVisible: false,
          priceLineColor: volumeAxisColor(points)
        });
        volSeries.priceScale().applyOptions({ scaleMargins: { top: 0.8, bottom: 0 } });
        volSeries.setData(volRows);
        if (getComputedStyle(element).position === 'static') element.style.position = 'relative';
        var tip = document.createElement('div');
        tip.className = 'dmi-vol-label';
        // 2026-12-24: 아래쪽은 월·시각 축과 겹친다. 캔들(위 75%)과 거래량(아래 20%) 사이에 둔다(28px = 시간축).
        tip.style.cssText = 'position:absolute;left:8px;top:calc((100% - 28px) * 0.75);line-height:1.2;z-index:3;font-size:11px;opacity:.8;pointer-events:none';
        element.appendChild(tip);
        var lastVol = volRows[volRows.length - 1];
        tip.textContent = '거래량 ' + formatVolume(lastVol.value);
        chart.subscribeCrosshairMove(function (param) {
          var d = param && param.seriesData && param.seriesData.get(volSeries);
          tip.textContent = '거래량 ' + formatVolume(d ? d.value : lastVol.value);
        });
      }
      chart.timeScale().fitContent();
      chartInstances[key] = { chart: chart, series: series, volSeries: volSeries, interval: interval, element: element };
      setupDrawing(key, element, chart, series, interval, points);
    }).catch(function () {
      element.innerHTML = '<div class="dmi-chart-message">차트 라이브러리를 불러오지 못했습니다.</div>';
    });
  }

  function renderCharts(root, indices) {
    var intervals = ['minute', 'day', 'week'];
    var spotSection = root.querySelector('.dmi-spot-section');
    if (spotSection && spotSection.classList.contains('dmi-collapsed')) return;
    Object.keys(indices || {}).forEach(function (market) {
      var item = indices[market] || {};
      var panel = root.querySelector('[data-dmi-panel="' + market + '"]');
      if (!panel) return;
      var active = panel.getAttribute('data-dmi-interval') || 'day';
      panel.querySelectorAll('.dmi-tab').forEach(function (button) {
        button.classList.toggle('is-active', button.getAttribute('data-interval') === active);
      });
      // 2026-08-14: 접힌 패널은 .dmi-chart가 display:none(0×0)이라 이 상태에서 차트를
      // 만들면 autoSize가 0으로 굳어버려서 나중에 펼쳐도 완전히 안 보이는 버그였다
      // (리포트: "숨기기 버튼 안된다" -> 실제로는 접기는 되는데 다시 펼치면 빈 화면).
      // 접혀 있는 동안은 만들지 않고, 펼칠 때(아래 collapse-btn 클릭 핸들러)가 그
      // 시점에 새로 만든다.
      if (panel.classList.contains('dmi-collapsed')) return;
      var chart = panel.querySelector('.dmi-chart');
      var source = item.intervals && item.intervals[active];
      makeChart(market, chart, source && source.rows, active);
    });
  }

  function chartPanel(market, item) {
    var collapsed = loadCollapsed(market);
    return '<section class="dmi-panel' + (collapsed ? ' dmi-collapsed' : '') + '" data-dmi-panel="' + market + '" data-dmi-interval="day">'
      + '<div class="dmi-panel-title"><span>' + escapeHtml(item.name || market) + '</span><div class="dmi-chart-tools">'
      + '<button type="button" class="dmi-collapse-btn" data-dmi-panel="' + market + '" aria-expanded="' + (collapsed ? 'false' : 'true') + '" aria-label="펼치기/접기">' + (collapsed ? '▸' : '▾') + '</button></div></div>'
      + '<div class="dmi-tabs" role="tablist">'
      + '<div class="dmi-interval-tabs">' + ['minute', 'day', 'week'].map(function (interval) {
        var label = { minute: '분봉', day: '일봉', week: '주봉' }[interval];
        return '<button type="button" class="dmi-tab' + (interval === 'day' ? ' is-active' : '') + '" data-interval="' + interval + '">' + label + '</button>';
      }).join('') + '</div>'
      + '<div class="dmi-draw-buttons">'
      + '<button type="button" class="dmi-draw-toggle dmi-line-toggle" aria-pressed="false" title="왼쪽 시작점에서 오른쪽 끝점까지 끌면 직선이 완성됩니다.">직선</button>'
      + '<button type="button" class="dmi-draw-toggle dmi-circle-toggle" aria-pressed="false" title="왼쪽 위에서 오른쪽 아래로 끌면 동그라미가 완성됩니다.">동그라미</button>'
      + '<button type="button" class="dmi-draw-toggle dmi-box-toggle" aria-pressed="false" title="끌어서 박스를 그리면 이름을 입력할 수 있습니다.">박스</button>'
      + '<button type="button" class="dmi-draw-toggle dmi-hline-toggle" aria-pressed="false" title="차트를 누르면 가로선이 생기고, 선을 끌면 이동합니다.">가로선</button>'
      + '<button type="button" class="dmi-draw-toggle dmi-pencil-toggle" aria-pressed="false" title="누른 채로 움직여 형광펜처럼 굵고 비치게 칠합니다.">형광펜</button>'
      + '<button type="button" class="dmi-draw-toggle dmi-pen-toggle" aria-pressed="false" title="누른 채로 움직여 연필처럼 가는 선을 자유롭게 그립니다.">연필</button>'
      + '<button type="button" class="dmi-draw-clear" title="그린 도형을 모두 지웁니다.">지우기</button>'
      + '</div>'
      + '</div><div class="dmi-chart" aria-label="' + escapeHtml(item.name || market) + ' 표준 차트"></div></section>';
  }

  function renderInvestor(root, investor) {
    var html = Object.keys(investor || {}).map(function (market) {
      var item = investor[market] || {};
      var rows = (item.rows || []).slice(-10);
      return '<section class="dmi-flow-card"><div class="dmi-flow-title">' + market + '</div>'
        + '<table class="dmi-flow-table"><thead><tr><th>일자</th><th>개인</th><th>외국인</th><th>기관</th></tr></thead><tbody>'
        + (rows.length ? rows.map(function (row) {
          function cell(value) {
            var cls = Number(value) > 0 ? 'dmi-positive' : Number(value) < 0 ? 'dmi-negative' : '';
            return '<td class="' + cls + '">' + signed(value) + '</td>';
          }
          return '<tr><td>' + escapeHtml(row.label || '-') + '</td>' + cell(row.individual) + cell(row.foreign) + cell(row.institution) + '</tr>';
        }).join('') : '<tr><td colspan="4">데이터 준비 중</td></tr>')
        + '</tbody></table></section>';
    }).join('');
    var grid = root.querySelector('.dmi-flow-grid');
    if (grid) grid.innerHTML = html;
  }

  // 프로그램매매 순매수는 KIS 일별 프로그램매매 API의 코스피 시장 전체 기준값이다.
  // 백엔드가 최근 260영업일 이력과 20일/252일 평균을 함께 내려주므로, 차트는 별도
  // 로컬 누적 파일이나 현재값 보정선에 의존하지 않는다.
  // 2026-08-14 요청: 값 자체 글자색도 미니 그래프 선 색과 같은 기준(1년 평균 대비 높으면
  // 빨강/낮으면 파랑)으로 맞춘다. 차익/비차익거래처럼 부호가 있는 값도 "순매수/순매도"
  // 자체 부호가 아니라 "평소보다 많이 샀는지/팔았는지"(평균 대비)로 통일 - 신용잔고 같은
  // 잔고형 값은 항상 양수라 부호 기준으로는 색이 전혀 안 갈렸던 문제도 같이 해결된다.
  function avgCompareClass(value, avg) {
    if (value == null || avg == null) return '';
    return value > avg ? 'dmi-positive' : value < avg ? 'dmi-negative' : '';
  }

  function normalizeProgramTrading(programTrading) {
    var currentArbitrage = Number(programTrading.arbitrage);
    var currentNonArbitrage = Number(programTrading.nonArbitrage);
    if (currentArbitrage !== 0 || currentNonArbitrage !== 0) return programTrading;

    var history = (programTrading.history || []).filter(function (row) {
      return Number(row.arbitrage) !== 0 || Number(row.nonArbitrage) !== 0;
    });
    if (!history.length) return programTrading;

    // 장 시작 전 VM이 아직 구버전이어도 당일 0/0 행 대신 직전 영업일 실데이터를 쓴다.
    var latest = history[history.length - 1];
    return Object.assign({}, programTrading, {
      date: latest.date || programTrading.date,
      arbitrage: Number(latest.arbitrage),
      nonArbitrage: Number(latest.nonArbitrage),
      total: Number(latest.arbitrage) + Number(latest.nonArbitrage),
      history: history
    });
  }

  function programTradingCard(label, desc, field, programTrading) {
    var value = programTrading[field];
    var unit = programTrading.unit;
    var history = (programTrading.history || []).map(function (row) { return row[field]; })
      .filter(function (v) { return typeof v === 'number' && isFinite(v); });
    var yearAvg = programTrading.yearAverage && programTrading.yearAverage[field];
    var recentAvg = programTrading.recentAverage && programTrading.recentAverage[field];
    var hasMeaningfulValue = [value].concat(history, [yearAvg, recentAvg]).some(function (v) {
      return v != null && isFinite(Number(v)) && Math.abs(Number(v)) > 0;
    });
    if (!hasMeaningfulValue) {
      return '<article class="dmi-fund-card dmi-fund-empty"><span class="dmi-fund-label">' + escapeHtml(label) + '</span>'
        + '<span class="dmi-fund-desc">' + escapeHtml(desc) + '</span>'
        + '<strong class="dmi-fund-value">데이터 없음</strong>'
        + '<span class="dmi-fund-average">프로그램매매 원자료가 제공되지 않은 상태입니다.</span>'
        + '<span class="dmi-fund-date">' + escapeHtml(programTrading.date || '-') + '</span></article>';
    }
    var recentCount = Math.min(RECENT_AVERAGE_DAYS, history.length);
    var yearCount = Math.min(YEAR_AVERAGE_DAYS, history.length);
    return '<article class="dmi-fund-card"><span class="dmi-fund-label">' + escapeHtml(label) + '</span>'
      + '<span class="dmi-fund-desc">' + escapeHtml(desc) + '</span>'
      + '<strong class="dmi-fund-value ' + avgCompareClass(value, yearAvg) + '">' + formatSignedFunds(value, unit) + '</strong>'
      + (recentAvg != null ? '<span class="dmi-fund-average">최근 평균 ' + formatSignedFunds(recentAvg, unit) + ' (' + recentCount + '일 평균)</span>' : '')
      + (yearAvg != null ? '<span class="dmi-fund-average">1년 평균 ' + formatSignedFunds(yearAvg, unit) + ' (' + yearCount + '일 평균)</span>' : '')
      + miniAverageChart(chartValuesWithFallback(history, value, yearAvg), yearAvg)
      + '<span class="dmi-fund-average">KOSPI 전체, 순매수(+)/순매도(-)</span>'
      + '<span class="dmi-fund-date">' + escapeHtml(programTrading.date || '-') + '</span></article>';
  }

  function fundCard(label, desc, value, unit, dateText, seriesValues) {
    var recentAvg = averageOf(seriesValues, RECENT_AVERAGE_DAYS);
    var yearAvg = averageOf(seriesValues, YEAR_AVERAGE_DAYS);
    return '<article class="dmi-fund-card"><span class="dmi-fund-label">' + escapeHtml(label) + '</span>'
      + '<span class="dmi-fund-desc">' + escapeHtml(desc) + '</span>'
      + '<strong class="dmi-fund-value ' + avgCompareClass(value, yearAvg) + '">' + formatFunds(value, unit) + '</strong>'
      + (recentAvg != null ? '<span class="dmi-fund-average">최근 평균 ' + averageText(seriesValues, unit, RECENT_AVERAGE_DAYS) + '</span>' : '')
      + (yearAvg != null ? '<span class="dmi-fund-average">1년 평균 ' + averageText(seriesValues, unit, YEAR_AVERAGE_DAYS) + '</span>' : '')
      + miniAverageChart(seriesValues.slice(-YEAR_AVERAGE_DAYS), yearAvg)
      + '<span class="dmi-fund-date">' + escapeHtml(dateText || '-') + '</span></article>';
  }

  // (2026-10-12 이전) 카드 여섯 장. 표 형식으로 바꾸면서 기본 경로는 아니지만, 보드 스크립트를 못 불러올 때의 대체 화면으로 남긴다.
  function renderFundCards(root, funds, programTrading, leverageDetail) {
    funds = funds || {};
    programTrading = normalizeProgramTrading(programTrading || {});
    leverageDetail = leverageDetail || {};
    var credit = funds.credit || {};
    var deposits = funds.market_funds || {};
    var cards = [
      fundCard('신용잔고 (빚투)', '투자자가 증권사에서 돈을 빌려 주식을 산 금액이에요. 늘어날수록 빚내서 투자하는 사람이 많다는 뜻입니다.',
        credit.loan_total, funds.credit_unit, credit.date || funds.latest_date, fundSeriesValues(funds, 'credit')),
      fundCard('고객예탁금', '투자자가 주식을 사려고 증권사 계좌에 미리 넣어둔 대기 자금이에요. 늘어나면 살 준비가 된 돈이 많다는 뜻입니다.',
        deposits.investor_deposits, funds.market_funds_unit, deposits.date || funds.latest_date, fundSeriesValues(funds, 'market_funds'))
    ];
    if (programTrading.available) {
      cards.push(programTradingCard('차익거래', '선물 가격과 현재 주가의 차이를 이용해 컴퓨터가 자동으로 사고파는 금액이에요.', 'arbitrage', programTrading));
      cards.push(programTradingCard('비차익거래', '여러 종목을 한 번에 묶어서 컴퓨터가 자동으로 사고파는 금액이에요. 인덱스펀드·ETF의 비중 조정 때 주로 생겨요.', 'nonArbitrage', programTrading));
    }
    if (leverageDetail.available) {
      var lending = leverageDetail.lending || {};
      var collateral = leverageDetail.collateral || {};
      cards.push(fundCard('신용대주잔고', '투자자가 공매도를 하려고 증권사에서 주식 자체를 빌린 잔액이에요. 위 "신용잔고(빚투)"는 돈을 빌린 것이고, 이건 반대로 주식을 빌린 거예요.',
        lending.balance, leverageDetail.unit, lending.date || leverageDetail.latest_date, leverageSeriesValues(leverageDetail, 'lending')));
      cards.push(fundCard('예탁증권담보융자', '갖고 있는 주식을 담보로 맡기고 증권사에서 받은 대출금이에요.',
        collateral.balance, leverageDetail.unit, collateral.date || leverageDetail.latest_date, leverageSeriesValues(leverageDetail, 'collateral')));
    }
    root.querySelector('.dmi-fund-grid').innerHTML = cards.join('');
  }

  /* ---- 증시자금 표 + 추이 차트(2026-10-12) ----
     카드 여섯 장 대신 환율 탭과 같은 표(js/indicator-board.js)로 보여 준다. 표에서 지표를 고르면 아래 추이 차트(1개월~1년)와
     기간 통계(시작·종료·변동·최고·최저·평균)가 그 지표로 바뀐다. 값·평균·이력 계산은 기존 카드와 같은 원자료를 쓴다.
     보드 스크립트를 못 불러오면 예전 카드(renderFundCards)로 되돌아간다. */
  var FUND_BOARD_BASE = ((typeof NineAsset !== 'undefined' && NineAsset.base) || 'https://goodbyestarwars.github.io/tistory-ticker/');
  var fundBoard = null;
  var fundBoardJob = null;
  var FUND_COLUMNS = [
    { label: '최근 값', short: '최근' }, { label: '전일 대비', short: '전일' }, { label: '등락률', short: '등락' },
    { label: '20일 평균', short: '20일', title: '최근 20거래일 평균(자료가 짧으면 있는 만큼)' },
    { label: '1년 평균', short: '1년', title: '최근 252거래일 평균(자료가 짧으면 있는 만큼)' }
  ];
  var FUND_RANGES = [
    { key: '1m', label: '1개월', days: 31 }, { key: '3m', label: '3개월', days: 92 }, { key: '1y', label: '1년', days: 366 }
  ];

  function ensureFundBoard() {
    if (global.IndicatorBoard) return Promise.resolve();
    if (fundBoardJob) return fundBoardJob;
    if (!document.querySelector('link[href*="/css/indicator-board.css"]')) {
      var link = document.createElement('link');
      link.rel = 'stylesheet';
      link.href = FUND_BOARD_BASE + 'css/indicator-board.css?v=20261016-no-gross';
      document.head.appendChild(link);
    }
    fundBoardJob = new Promise(function (resolve) {
      var script = document.createElement('script');
      script.src = FUND_BOARD_BASE + 'js/indicator-board.js?v=20261016-no-gross';
      script.onload = script.onerror = function () { resolve(); };
      document.head.appendChild(script);
    });
    return fundBoardJob;
  }

  // 차트 눈금용 짧은 금액 표기(조·억). formatFunds 는 소수 한 자리 + '원'이 붙어 눈금에는 길다.
  function fundsAxis(value, unit) {
    var amount = Number(value);
    if (!isFinite(amount)) return '-';
    if (unit === 'million_krw') amount *= 1000000;
    if (unit === 'hundred_million_krw') amount *= 100000000;
    var abs = Math.abs(amount);
    if (abs >= 1000000000000) return (amount / 1000000000000).toFixed(abs >= 100000000000000 ? 0 : 1) + '조';
    if (abs >= 100000000) return Math.round(amount / 100000000).toLocaleString('ko-KR') + '억';
    return formatNumber(amount);
  }

  function fundSeriesPoints(funds, field) {
    return global.IndicatorBoard.util.series((funds.series || []).map(function (row) {
      var source = field === 'credit' ? row.credit : row.market_funds;
      var value = (field === 'credit' && source != null && typeof source !== 'object') ? Number(source)
        : (source && Number(source[field === 'credit' ? 'loan_total' : 'investor_deposits']));
      return { date: row.date, close: value };
    }), 'date', 'close');
  }

  function fieldPoints(rows, field) {
    return global.IndicatorBoard.util.series((rows || []).map(function (row) { return { date: row.date, close: row[field] }; }), 'date', 'close');
  }

  function pointAverage(points, limit) {
    var values = points.map(function (p) { return p[1]; });
    var avg = averageOf(values, limit);
    return avg == null ? null : { value: avg, count: Math.min(limit, values.length) };
  }

  function fundRow(spec) {
    var IB = global.IndicatorBoard.util;
    // formatFunds 는 양수만 단위(조·억)를 줄이므로, 음수(기간 변동 등)는 부호를 떼고 줄인 뒤 다시 붙인다.
    var fmt = spec.signed ? function (v) { return formatSignedFunds(v, spec.unit); } : function (v) { return (v < 0 ? '-' : '') + formatFunds(Math.abs(v), spec.unit); };
    var row = {
      id: spec.id, group: spec.group, name: spec.label, sub: spec.dateText ? ((window.NineTime && window.NineTime.asOf(spec.dateText)) || (spec.dateText + ' 기준')) : '',
      series: spec.points, fmt: fmt, noRate: !!spec.signed, axisFmt: function (v) { return fundsAxis(v, spec.unit); },
      title: spec.label + ' 추이',
      note: '<div class="ibd-ln">' + escapeHtml(spec.desc) + '</div>' + (spec.extra ? '<div class="ibd-ln"><small>' + escapeHtml(spec.extra) + '</small></div>' : '')
    };
    var value = spec.value == null ? NaN : Number(spec.value);
    if (!isFinite(value)) {
      row.cells = [{ t: '데이터 없음' }, { t: '-' }, { t: '-' }, { t: '-' }, { t: '-' }];
      return row;
    }
    var pts = spec.points || [];
    var prev = null;
    if (pts.length) {
      var lastIsToday = spec.dateText && pts[pts.length - 1][0] === IB.isoDate(spec.dateText);
      var ref = lastIsToday ? pts[pts.length - 2] : pts[pts.length - 1];
      prev = ref ? ref[1] : null;
    }
    var change = prev == null ? NaN : value - prev;
    var t = isFinite(change) ? (change > 0 ? 'up' : change < 0 ? 'down' : 'flat') : '';
    var rate = (!spec.signed && prev) ? change / Math.abs(prev) * 100 : NaN;
    var recentAvg = spec.recentAvg || pointAverage(pts, RECENT_AVERAGE_DAYS);
    var yearAvg = spec.yearAvg || pointAverage(pts, YEAR_AVERAGE_DAYS);
    // 평균 칸은 값만 보여 주고(좁은 화면에서 잘리지 않게), 자료가 한도보다 짧으면 몇 개로 계산했는지 설명에 적는다.
    var short = [];
    if (recentAvg && recentAvg.count < RECENT_AVERAGE_DAYS) short.push('20일 평균은 확보된 ' + recentAvg.count + '거래일');
    if (yearAvg && yearAvg.count < YEAR_AVERAGE_DAYS) short.push('1년 평균은 확보된 ' + yearAvg.count + '거래일');
    if (short.length) row.note += '<div class="ibd-ln"><small>' + escapeHtml(short.join(', ') + ' 자료로 계산했습니다.') + '</small></div>';
    row.cells = [
      { t: fmt(value) },
      { t: isFinite(change) ? formatSignedFunds(change, spec.unit) : '-', tone: t },
      { t: isFinite(rate) ? (rate > 0 ? '+' : '') + rate.toFixed(2) + '%' : '-', tone: isFinite(rate) ? t : '' },
      { t: recentAvg ? fmt(recentAvg.value) : '-' },
      { t: yearAvg ? fmt(yearAvg.value) : '-' }
    ];
    return row;
  }

  function fundRows(funds, programTrading, leverageDetail) {
    funds = funds || {};
    programTrading = normalizeProgramTrading(programTrading || {});
    leverageDetail = leverageDetail || {};
    var credit = funds.credit || {};
    var deposits = funds.market_funds || {};
    var rows = [
      fundRow({ id: 'credit', group: 'balance', label: '신용잔고 (빚투)', unit: funds.credit_unit, value: credit.loan_total, dateText: credit.date || funds.latest_date,
        points: fundSeriesPoints(funds, 'credit'),
        desc: '투자자가 증권사에서 돈을 빌려 주식을 산 금액이에요. 늘어날수록 빚내서 투자하는 사람이 많다는 뜻입니다.' }),
      fundRow({ id: 'deposits', group: 'balance', label: '고객예탁금', unit: funds.market_funds_unit, value: deposits.investor_deposits, dateText: deposits.date || funds.latest_date,
        points: fundSeriesPoints(funds, 'market_funds'),
        desc: '투자자가 주식을 사려고 증권사 계좌에 미리 넣어둔 대기 자금이에요. 늘어나면 살 준비가 된 돈이 많다는 뜻입니다.' })
    ];
    if (leverageDetail.available) {
      var lending = leverageDetail.lending || {};
      var collateral = leverageDetail.collateral || {};
      rows.push(fundRow({ id: 'lending', group: 'balance', label: '신용대주잔고', unit: leverageDetail.unit, value: lending.balance, dateText: lending.date || leverageDetail.latest_date,
        points: fieldPoints(leverageDetail.series, 'lending'),
        desc: '투자자가 공매도를 하려고 증권사에서 주식 자체를 빌린 잔액이에요. 위 "신용잔고(빚투)"는 돈을 빌린 것이고, 이건 반대로 주식을 빌린 거예요.' }));
      rows.push(fundRow({ id: 'collateral', group: 'balance', label: '예탁증권담보융자', unit: leverageDetail.unit, value: collateral.balance, dateText: collateral.date || leverageDetail.latest_date,
        points: fieldPoints(leverageDetail.series, 'collateral'),
        desc: '갖고 있는 주식을 담보로 맡기고 증권사에서 받은 대출금이에요.' }));
    }
    if (programTrading.available) {
      [['arbitrage', '차익거래', '선물 가격과 현재 주가의 차이를 이용해 컴퓨터가 자동으로 사고파는 금액이에요.'],
       ['nonArbitrage', '비차익거래', '여러 종목을 한 번에 묶어서 컴퓨터가 자동으로 사고파는 금액이에요. 인덱스펀드·ETF의 비중 조정 때 주로 생겨요.']].forEach(function (def) {
        var field = def[0];
        var points = fieldPoints(programTrading.history, field);
        var recent = programTrading.recentAverage && programTrading.recentAverage[field];
        var year = programTrading.yearAverage && programTrading.yearAverage[field];
        var meaningful = [programTrading[field]].concat(points.map(function (p) { return p[1]; }), [recent, year]).some(function (v) {
          return v != null && isFinite(Number(v)) && Math.abs(Number(v)) > 0;
        });
        var recentCount = Math.min(RECENT_AVERAGE_DAYS, points.length);
        var yearCount = Math.min(YEAR_AVERAGE_DAYS, points.length);
        rows.push(fundRow({ id: field, group: 'program', label: def[1], unit: programTrading.unit, signed: true,
          value: meaningful ? programTrading[field] : null, dateText: programTrading.date, points: points,
          recentAvg: recent != null && isFinite(Number(recent)) ? { value: Number(recent), count: recentCount } : null,
          yearAvg: year != null && isFinite(Number(year)) ? { value: Number(year), count: yearCount } : null,
          desc: def[2], extra: 'KOSPI 전체, 순매수(+)/순매도(−)' + (meaningful ? '' : ' · 프로그램매매 원자료가 제공되지 않은 상태입니다.') }));
      });
    }
    return rows;
  }

  function renderFunds(root, funds, programTrading, leverageDetail) {
    return ensureFundBoard().then(function () {
      if (!global.IndicatorBoard) { renderFundCards(root, funds, programTrading, leverageDetail); return; }
      var host = root.querySelector('.dmi-fund-grid') || root.querySelector('.dmi-fund-board');
      if (!host) return;
      if (!fundBoard || !fundBoard.root || !host.contains(fundBoard.root)) {
        if (fundBoard) fundBoard.destroy();
        host.className = 'dmi-fund-board';
        fundBoard = global.IndicatorBoard.create(host, {
          columns: FUND_COLUMNS, ranges: FUND_RANGES, defaultRange: '3m', prevLabel: '전일', countLabel: '거래일',
          caption: '증시자금 표', emptyText: '증시자금 데이터를 불러오는 중입니다.', height: 210
        });
      }
      fundBoard.setRows(fundRows(funds, programTrading, leverageDetail), [
        { key: 'balance', label: '자금·잔고' }, { key: 'program', label: '프로그램 매매 (KOSPI 전체)' }
      ]);
    });
  }

  /* ---- 02 투자자별 순매수 추이 · 03 고객예탁금·신용잔고 흐름(2026-10-12) ----
     화면과 계산은 js/investor-flow.js, 데이터는 VM /investor-trend/history(순매수만 제공)와 이 모듈이 이미 받은 funds.series.
     (처음엔 '04 국내 증시 자금 흐름'이라는 독립 구역이었으나 02와 같은 순매수 데이터라 02로 합쳤다. 잔고 흐름은 03으로 옮겼다.) */
  var flowJob = null;
  var flowInstance = null;
  var balanceInstance = null;

  function ensureInvestorFlow() {
    // 스타일은 스크립트 유무와 따로 확인한다. 다른 화면 코드가 investor-flow.js만 먼저 불러오면
    // 아래에서 바로 돌아가 이 화면이 스타일 없이 그려졌다(2026-12-24).
    if (!document.querySelector('link[href*="/css/investor-flow.css"]')) {
      var link = document.createElement('link');
      link.rel = 'stylesheet';
      link.href = FUND_BOARD_BASE + 'css/investor-flow.css?v=20261224-merge';
      document.head.appendChild(link);
    }
    if (global.InvestorFlow) return Promise.resolve();
    if (flowJob) return flowJob;
    flowJob = new Promise(function (resolve) {
      var script = document.createElement('script');
      script.src = FUND_BOARD_BASE + 'js/investor-flow.js?v=20270101-turnover';
      script.onload = script.onerror = function () { resolve(); };
      document.head.appendChild(script);
    });
    return flowJob;
  }

  // 다른 탭이 옛 판(createChart 없음)을 먼저 캐시해 둔 경우를 위해, 없으면 새 판을 한 번 더 받는다.
  function ensureChartBoard() {
    return ensureFundBoard().then(function () {
      if (!global.IndicatorBoard || global.IndicatorBoard.createChart) return null;
      return new Promise(function (resolve) {
        var script = document.createElement('script');
        script.src = FUND_BOARD_BASE + 'js/indicator-board.js?v=20261016-no-gross&r=1';
        script.onload = script.onerror = function () { resolve(); };
        document.head.appendChild(script);
      });
    });
  }

  function renderInvestorFlow(root, funds) {
    var trendHost = root.querySelector('.dmi-invflow-host');
    var balanceHost = root.querySelector('.dmi-balance-host');
    if (!trendHost && !balanceHost) return;
    Promise.all([ensureChartBoard(), ensureInvestorFlow()]).then(function () {
      if (!global.IndicatorBoard || !global.IndicatorBoard.createChart || !global.InvestorFlow) {
        if (trendHost) trendHost.innerHTML = '<div class="dmi-invflow-fail">투자자별 순매수 추이 화면을 불러오지 못했습니다. 잠시 후 새로고침해 주세요.</div>';
        var turnoverHost = root.querySelector('.dmi-turnover-host');
        if (turnoverHost) turnoverHost.innerHTML = '<div class="dmi-invflow-fail">시장 거래대금 화면을 불러오지 못했습니다. 잠시 후 새로고침해 주세요.</div>';
        if (balanceHost) balanceHost.innerHTML = '<div class="dmi-invflow-fail">고객예탁금·신용잔고 흐름 화면을 불러오지 못했습니다. 잠시 후 새로고침해 주세요.</div>';
        return;
      }
      if (trendHost && !(flowInstance && trendHost.querySelector('.ifl'))) {
        trendHost.innerHTML = '';
        flowInstance = global.InvestorFlow.mount(trendHost, { funds: funds, turnoverHost: root.querySelector('.dmi-turnover-host') });
      }
      if (balanceHost) {
        if (balanceInstance && balanceHost.querySelector('.ifl')) balanceInstance.update(funds);
        else { balanceHost.innerHTML = ''; balanceInstance = global.InvestorFlow.mountBalance(balanceHost, { funds: funds }); }
      }
    });
  }

  // 순위 표 한 장: 외국인·기관(02)과 외국계 창구(03)가 같은 모양을 쓴다. 모바일(mobile-market.css)은 4칸 순서에 기댄다.
  function rankCard(label, side, rows, valueName, valueText) {
    var word = side === 'buy' ? '매수' : '매도';
    if (!Array.isArray(rows) || !rows.length) return '<section class="dmi-rank-card"><h4>' + label + ' 순' + word + '</h4><p>검증된 순위 없음</p></section>';
    return '<section class="dmi-rank-card"><h4>' + label + ' 순' + word + '</h4><div class="ss-table-wrap"><table class="ui-data-table dmi-rank-table"><thead><tr><th scope="col">순위</th><th scope="col">종목</th><th scope="col">코드</th><th scope="col">순' + word + ' ' + valueName + '</th></tr></thead><tbody>'
      + rows.map(function (row, index) { return '<tr><td>' + (index + 1) + '</td><td><span class="dmi-rank-name"><img class="ss-stock-icon" data-icon-code="' + escapeHtml(row.code) + '" data-icon-market="domestic" src="https://goodbyestarwars.github.io/tistory-ticker/img/stock-icons/' + encodeURIComponent(row.code) + '.svg" alt="" loading="lazy" onerror="window.StockIconFallback ? window.StockIconFallback(this) : (window.__stockIconFallback ? window.__stockIconFallback(this) : this.style.display=\'none\')"><span>' + escapeHtml(row.name) + '</span></span></td><td>' + escapeHtml(row.code) + '</td><td>' + valueText(row) + '</td></tr>'; }).join('')
      + '</tbody></table></div></section>';
  }

  // 순위 기준 세 가지(2026-12-30: 02 외국인·기관과 03 외국계 창구를 한 묶음으로 합침).
  var RANK_VIEWS = [
    { key: 'foreign', label: '외국인', note: '외국인 투자자의 순매수 수량(주)입니다. 어느 증권사로 주문했든 모두 들어갑니다.' },
    { key: 'institution', label: '기관', note: '국내 기관 투자자의 순매수 수량(주)입니다.' },
    { key: 'broker', label: '외국계 창구', note: '외국계 증권사를 거친 주문만 더했습니다. 외국인이 국내 증권사로 낸 주문은 빠지고, 내국인이 외국계 증권사로 낸 주문은 들어갑니다.' }
  ];

  function initInvestor() {
    var root = document.getElementById('domestic-investor-flow');
    if (!root || root.getAttribute('data-dmi-ready') === '1') return;
    root.setAttribute('data-dmi-ready', '1');
    installStyle();
    var trendCollapsed = loadCollapsed('investor-trend');
    var turnCollapsed = loadCollapsed('investor-turnover');
    var rankCollapsed = loadCollapsed('investor-rank');
    root.addEventListener('click', toggleSection);
    root.innerHTML = '<div class="dmi-shell">'
      + '<section class="mi-block mi-block--first dmi-block dmi-investor-section' + (trendCollapsed ? ' dmi-collapsed' : '') + '">'
      + '<div class="mi-block-head dmi-subheading"><h3 class="mi-block-title"><span class="mi-block-no">01</span><span class="mi-block-name">투자자별 매매동향</span></h3>' + sectionCollapseButton('investor-trend', trendCollapsed) + '</div>'
      + '<div class="mi-block-desc mi-tab-explainer">개인·외국인·기관의 순매수(억원)를 표와 그래프로 봅니다. 양수는 순매수, 음수는 순매도이며 거래일만 표시합니다.</div>'
      + '<div class="mi-sub"><div class="mi-sub-title">최근 10거래일 순매수</div>'
      + '<div class="mi-sub-cap">KOSPI·KOSDAQ 각각 개인·외국인·기관의 일별 순매수(억원)입니다. 오늘 장중 흐름은 <a href="/page/market?view=temp">증시온도</a>에서 봅니다.</div>'
      + '<div class="dmi-flow-grid"><div class="dmi-flow-card">데이터 준비 중</div><div class="dmi-flow-card">데이터 준비 중</div></div></div>'
      + '<div class="mi-sub dmi-invflow-host"><div class="dmi-invflow-loading">불러오는 중...</div></div></section>'
      + '<section class="mi-block dmi-block dmi-investor-turnover' + (turnCollapsed ? ' dmi-collapsed' : '') + '"><div class="mi-block-head dmi-subheading"><h3 class="mi-block-title"><span class="mi-block-no">02</span><span class="mi-block-name">시장 거래대금</span></h3>' + sectionCollapseButton('investor-turnover', turnCollapsed) + '</div>'
      + '<div class="mi-block-desc">코스피·코스닥에서 하루 동안 사고판 금액을 평소와 비교합니다.</div>'
      + '<div class="dmi-turnover-host"><div class="dmi-invflow-loading">불러오는 중...</div></div></section>'
      + '<section class="mi-block dmi-block dmi-investor-rank' + (rankCollapsed ? ' dmi-collapsed' : '') + '"><div class="mi-block-head dmi-subheading"><h3 class="mi-block-title"><span class="mi-block-no">03</span><span class="mi-block-name">종목별 순매수·순매도 상위</span></h3>' + sectionCollapseButton('investor-rank', rankCollapsed) + '</div>'
      + '<div class="mi-block-desc">외국인·기관은 누가 샀는지(투자자), 외국계 창구는 어느 증권사로 주문했는지(모간·골드만 등) 기준이라 순위가 다릅니다. 모두 장중 가집계라 값이 바뀔 수 있습니다.</div>'
      + '<div class="dmi-rank-body"><div class="dmi-interval-tabs dmi-rank-tabs" role="group" aria-label="순위 기준">' + RANK_VIEWS.map(function (view, i) {
        return '<button type="button" class="dmi-tab' + (i ? '' : ' is-active') + '" data-dmi-rank-tab="' + view.key + '" aria-pressed="' + !i + '">' + view.label + '</button>';
      }).join('') + '</div>'
      + RANK_VIEWS.map(function (view, i) {
        return '<div data-dmi-rank-view="' + view.key + '"' + (i ? ' hidden' : '') + '><div class="mi-sub-cap">' + view.note + '</div><div class="dmi-rank-grid">순위 확인 중...</div></div>';
      }).join('') + '<div class="mi-sub-cap" data-dmi-broker-note hidden></div></div></section></div>';
    function rankGrid(key) { return root.querySelector('[data-dmi-rank-view="' + key + '"] .dmi-rank-grid'); }
    root.querySelector('.dmi-rank-tabs').addEventListener('click', function (event) {
      var picked = event.target.closest('[data-dmi-rank-tab]');
      if (!picked) return;
      var key = picked.getAttribute('data-dmi-rank-tab');
      root.querySelectorAll('[data-dmi-rank-tab]').forEach(function (tab) { tab.classList.toggle('is-active', tab === picked); tab.setAttribute('aria-pressed', String(tab === picked)); });
      root.querySelectorAll('[data-dmi-rank-view]').forEach(function (view) { view.hidden = view.getAttribute('data-dmi-rank-view') !== key; });
      root.querySelector('[data-dmi-broker-note]').hidden = key !== 'broker';
    });
    fetchJson().then(function (data) {
      renderInvestor(root, data.investor || {});
      renderInvestorFlow(root, data.funds || {});
    }).catch(function () {
      root.querySelector('.dmi-flow-grid').textContent = '투자자 수급 데이터를 불러오지 못했습니다.';
      renderInvestorFlow(root, {});
    });
    window.NineHttp.json('https://goodbyestar.cloud/investor-trend/stock-ranks').then(function (payload) {
      var data = payload && payload.success && payload.data;
      if (!data || data.source !== 'KIS FHPTJ04400000' || data.metric !== 'shares') throw new Error('invalid rank data');
      var labels = { foreign: '외국인', institution: '기관' };
      ['foreign', 'institution'].forEach(function (investor) {
        rankGrid(investor).innerHTML = ['buy', 'sell'].map(function (side) {
          var rows = data.ranks && data.ranks[investor] && data.ranks[investor][side];
          return rankCard(labels[investor], side, rows, '수량', function (row) { return Math.abs(Number(row.quantity)).toLocaleString('ko-KR') + '주'; });
        }).join('');
      });
    }).catch(function () {
      ['foreign', 'institution'].forEach(function (investor) { rankGrid(investor).textContent = '순위를 불러오지 못했습니다.'; });
    });
    window.NineHttp.json('https://goodbyestar.cloud/investor-trend/foreign-broker-ranks').then(function (payload) {
      var data = payload && payload.success && payload.data;
      if (!data || !data.ranks) throw new Error('invalid broker rank data');
      rankGrid('broker').innerHTML = ['buy', 'sell'].map(function (side) {
        // 제공처 순서는 추정 금액과 조금 어긋나므로 화면에 보이는 금액순으로 맞춘다. 금액이 없는 행은 뒤로 보낸다.
        var rows = (data.ranks[side] || []).slice().sort(function (a, b) { return Math.abs(Number(b.amountEst) || 0) - Math.abs(Number(a.amountEst) || 0); });
        return rankCard('외국계 창구', side, rows, '금액(추정)', function (row) {
          var qty = Math.abs(Number(row.quantity)).toLocaleString('ko-KR') + '주';
          return row.amountEst == null ? qty : '<b>' + Math.round(Math.abs(Number(row.amountEst)) / 1e8).toLocaleString('ko-KR') + '억원</b><small class="dmi-rank-qty">' + qty + '</small>';
        });
      }).join('');
      root.querySelector('[data-dmi-broker-note]').textContent = '금액은 순매수 수량에 현재가를 곱한 추정값입니다. ' + (data.asOf ? data.asOf.slice(5).replace('-', '.') + ' 조회' : '');
    }).catch(function () {
      rankGrid('broker').textContent = '외국계 창구 순위를 불러오지 못했습니다.';
    });
  }

  function init() {
    var root = document.getElementById('domestic-market-indicators');
    if (!root || root.getAttribute('data-dmi-ready') === '1') return;
    root.setAttribute('data-dmi-ready', '1');
    dmiRoot = root;
    installStyle();
    var spotCollapsed = loadCollapsed('spot');
    var openFunds = new URLSearchParams(global.location.search).get('section') === 'funds';
    var fundsCollapsed = !openFunds && loadCollapsed('funds');
    function blockHead(no, name, extra, buttonHtml) {
      return '<div class="mi-block-head dmi-subheading"><h3 class="mi-block-title"><span class="mi-block-no">' + no + '</span><span class="mi-block-name">' + name + (extra || '') + '</span></h3>' + (buttonHtml || '') + '</div>';
    }
    root.innerHTML = '<div class="dmi-shell">'
      + '<div class="om-live-status" data-dmi-connection role="status">REST 확인 중</div>'
      + '<section class="mi-block mi-block--first dmi-block dmi-chart-section dmi-spot-section' + (spotCollapsed ? ' dmi-collapsed' : '') + '">'
      + blockHead('01', '국내 주요 지수', ' <span class="dmi-market-status" data-dmi-market-status></span>',
        '<button type="button" class="dmi-spot-collapse" aria-expanded="' + (spotCollapsed ? 'false' : 'true') + '">' + (spotCollapsed ? '펼치기' : '숨기기') + '</button>')
      + '<div class="mi-block-desc mi-tab-explainer">KOSPI · KOSDAQ 현물 (09:00~15:45) 지수와 분·일·주 차트입니다.</div>'
      + '<div class="dmi-spot-body"><div class="dmi-spot-quotes"><div class="dmi-spot-loading">불러오는 중...</div></div>'
      + '<div class="dmi-chart-grid">' + chartPanel('KOSPI', { name: 'KOSPI' }) + chartPanel('KOSDAQ', { name: 'KOSDAQ' }) + '</div></div></section>'
      + '<section class="mi-block dmi-block dmi-funds-section' + (fundsCollapsed ? ' dmi-collapsed' : '') + '">'
      + blockHead('02', '증시자금', '',
        sectionCollapseButton('funds', fundsCollapsed, 'dmi-funds-collapse'))
      + '<div class="mi-block-desc">고객예탁금·신용잔고·신용대주잔고·예탁증권담보융자와 프로그램 매매(차익·비차익)입니다.</div>'
      + '<div class="dmi-funds-body">'
      + '<div class="mi-sub"><div class="mi-sub-title">지표별 현황과 추이</div>'
      + '<div class="mi-sub-cap">표에서 지표를 고르면 아래 추이 그래프와 기간 통계가 그 지표로 바뀝니다.</div>'
      + '<div class="dmi-fund-grid"><div class="dmi-fund-card">데이터 준비 중</div><div class="dmi-fund-card">데이터 준비 중</div></div></div>'
      + '<div class="mi-sub dmi-balance-sub"><div class="dmi-balance-host"><div class="dmi-invflow-loading">불러오는 중...</div></div>'
      + '</div>'
      + '</div></section>'
      + '</div>';
    var marketStatusNode = root.querySelector('[data-dmi-market-status]');
    if (marketStatusNode) marketStatusNode.textContent = domesticCashMarketStatusLabel();
    var dashboardRequest = null;
    var displayedFunds = null;
    function refreshDashboard(updateSpot) {
      if (dashboardRequest) return dashboardRequest;
      dashboardRequest = fetchJson().then(function (data) {
        if (updateSpot || !root._dmiData) {
          root._dmiData = data;
          renderCharts(root, data.indices || {});
          renderSpotQuotes(root, data.indices || {});
          connectSocket();
        }

        var error = root.querySelector('.dmi-error');
        if (error) error.remove();
        var availableFunds = data.funds && data.funds.available && data.funds.series && data.funds.series.length;
        if (availableFunds) displayedFunds = data.funds;
        var funds = displayedFunds || data.funds || {};
        if (availableFunds || !displayedFunds) renderInvestorFlow(root, funds);
        return renderFunds(root, funds, data.programTrading || {}, data.leverageDetail || {});
      }).finally(function () { dashboardRequest = null; });
      return dashboardRequest;
    }

    refreshDashboard(true).catch(function () {
      root.querySelector('.dmi-shell').insertAdjacentHTML('beforeend', '<div class="dmi-error">국내시장지표 데이터를 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.</div>');
    }).then(function () {
      if (openFunds) {
        global.requestAnimationFrame(function () {
          root.querySelector('.dmi-funds-section').scrollIntoView();
        });
      }
    });
    document.addEventListener('visibilitychange', function () {
      if (document.hidden) closeSocket(false);
      else {
        if (marketStatusNode) marketStatusNode.textContent = domesticCashMarketStatusLabel();
        connectSocket();
        if (!root.closest('[hidden]')) refreshDashboard(true).catch(function () {});
      }
    });
    var fundsTimer = global.setInterval(function () {
      if (!document.hidden && !root.closest('[hidden]')) refreshDashboard(false).catch(function () {});
    }, FUNDS_REFRESH_MS);
    global.addEventListener('beforeunload', function () {
      global.clearInterval(fundsTimer);
      closeSocket(false);
    });
    root.addEventListener('click', function (event) {
      var spotCollapseButton = event.target.closest ? event.target.closest('.dmi-spot-collapse') : null;
      if (spotCollapseButton) {
        var spotSection = spotCollapseButton.closest('.dmi-spot-section');
        if (!spotSection) return;
        var isSpotCollapsed = !spotSection.classList.contains('dmi-collapsed');
        spotSection.classList.toggle('dmi-collapsed', isSpotCollapsed);
        spotCollapseButton.textContent = isSpotCollapsed ? '펼치기' : '숨기기';
        spotCollapseButton.setAttribute('aria-expanded', isSpotCollapsed ? 'false' : 'true');
        saveCollapsed('spot', isSpotCollapsed);
        if (!isSpotCollapsed) {
          var spotData = root._dmiData;
          setTimeout(function () {
            if (spotData) renderCharts(root, spotData.indices || {});
            resizeDmiCharts();
          }, 0);
        }
        return;
      }
      if (toggleSection(event)) return;
      var collapseButton = event.target.closest ? event.target.closest('.dmi-collapse-btn') : null;
      if (collapseButton) {
        // 2026-08-14 발견: 버튼 자신도 data-dmi-panel 속성을 갖고 있어서
        // closest('[data-dmi-panel]')가 (자기 자신부터 검사하는 특성상) 바깥 패널이
        // 아니라 버튼 자기 자신에게 걸려버렸다 - 그래서 dmi-collapsed 클래스가 CSS가
        // 보는 <section class="dmi-panel">이 아니라 버튼에 붙어 아무 효과가 없었다
        // (리포트: "접기 버튼 동작 안 함"). 버튼엔 없고 패널에만 있는 .dmi-panel 클래스로
        // 찾도록 고친다.
        var collapsePanel = collapseButton.closest('.dmi-panel');
        if (!collapsePanel) return;
        var isCollapsed = !collapsePanel.classList.contains('dmi-collapsed');
        var collapseMarket = collapsePanel.getAttribute('data-dmi-panel');
        collapsePanel.classList.toggle('dmi-collapsed', isCollapsed);
        collapseButton.textContent = isCollapsed ? '▸' : '▾';
        collapseButton.setAttribute('aria-expanded', isCollapsed ? 'false' : 'true');
        saveCollapsed(collapseMarket, isCollapsed);
        if (!isCollapsed) {
          // 접혀 있던 동안(또는 접힌 채로 처음 로드됐던 동안) 만들어진 차트가 있으면
          // 0×0 상태로 굳어있을 수 있어 resize만으론 안 살아난다 - 버리고 다시 만든다
          // (kospi-futures.js의 wireCollapseToggles와 동일한 대응).
          var collapseChart = collapsePanel.querySelector('.dmi-chart');
          var dmiData = root._dmiData;
          setTimeout(function () {
            if (!collapseChart) return;
            var existing = chartInstances[collapseMarket];
            if (existing) {
              destroyDrawing(collapseMarket);
              existing.chart.remove();
              chartInstances[collapseMarket] = null;
            }
            if (!dmiData) return;
            var activeInterval = collapsePanel.getAttribute('data-dmi-interval') || 'day';
            var source = dmiData.indices && dmiData.indices[collapseMarket]
              && dmiData.indices[collapseMarket].intervals && dmiData.indices[collapseMarket].intervals[activeInterval];
            makeChart(collapseMarket, collapseChart, source && source.rows, activeInterval);
          }, 0);
        }
        return;
      }
      var button = event.target.closest ? event.target.closest('.dmi-tab') : null;
      if (!button) return;
      var panel = button.closest('[data-dmi-panel]');
      if (!panel) return;
      var interval = button.getAttribute('data-interval');
      var market = panel.getAttribute('data-dmi-panel');
      panel.setAttribute('data-dmi-interval', interval);
      // 일봉만 초기 응답에 담고 주봉·분봉은 탭을 눌렀을 때 가져온다. 두 시장의
      // 주봉까지 첫 화면에서 조회하던 것이 현물 차트 로딩을 늦추고 있었다.
      var data = root._dmiData;
      if (!data) return;
      var existing = data.indices && data.indices[market] && data.indices[market].intervals
        && data.indices[market].intervals[interval];
      if (existing || (interval === 'week' && global.MarketChartHistory)) {
        renderCharts(root, data.indices || {});
        return;
      }
      if (interval !== 'minute' && interval !== 'week') {
        renderCharts(root, data.indices || {});
        return;
      }
      var chartEl = panel.querySelector('.dmi-chart');
      if (chartEl) chartEl.innerHTML = '<div class="dmi-chart-message">' + (interval === 'week' ? '주봉' : '분봉') + ' 불러오는 중...</div>';
      fetchChartInterval(market, interval).then(function (source) {
        if (panel.getAttribute('data-dmi-interval') !== interval) return; // 그 사이 다른 탭으로 이동
        data.indices[market].intervals[interval] = source;
        renderCharts(root, data.indices || {});
      }).catch(function () {
        if (chartEl) chartEl.innerHTML = '<div class="dmi-chart-message">분봉 데이터를 불러오지 못했습니다.</div>';
      });
    });
  }

  global.DomesticMarketIndicators = { init: init, initInvestor: initInvestor };
})(window);
