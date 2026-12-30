/**
 * 홈 한국증시 종목판의 두 탭: 외국계 매매(거래원 틱) · VI 발동(오늘 이력). 새 VI는 화면 알림으로 띄운다. (2026-12-30)
 *
 * - 종목판(js/home-realtime-table.js)은 순위표라 열·정렬·실시간 체결이 전혀 다르다. 종목 로고와 등락 색만 같이 쓰고
 *   이 파일은 자기 상자(.hft)만 그린다. 탭을 떠나면 close()로 조회를 멈춘다.
 * - 외국계 매매: VM /foreign-trades(관리자 전용). 탭이 보일 때만 조회한다. 순매수금액은 원자료에 없어 추정값이다.
 * - VI: js/skin-main.js가 20초마다 받는 /api/circuit-breaker 결과를 'home-vi-data' 이벤트로 함께 쓴다(따로 조회하지 않는다).
 */
(function (global) {
  'use strict';
  if (global.HomeTradeFeeds) return;

  var doc = global.document;
  var API = 'https://goodbyestar.cloud/foreign-trades';
  var ACTIVE_MS = 10 * 1000;
  var IDLE_MS = 60 * 1000;
  var ALERT_KEY = 'home_vi_alert_v1';
  var ALERT_MS = 15 * 1000;
  var ALERT_MAX = 3;
  var KINDS = { foreign: 1, vi: 1 };
  var MARKETS = [['all', '전체'], ['kospi', '코스피'], ['kosdaq', '코스닥']];
  var FOREIGN_COLUMNS = ['시간', '종목', '거래원', '매도수량', '매수수량', '누적순매수', '순매수금액(추정)', '체결가'];
  var VI_COLUMNS = ['발동', '종목', '상태', '해제', '발동가', '기준가', '괴리율', '오늘'];
  var view = { kind: '', mount: null, market: 'all', stock: null, data: null, error: '', timer: null, request: 0 };
  var seenVi = null;

  function esc(value) { return global.NineUI.escapeHtml(value); }
  function has(value) { return typeof value === 'number' && isFinite(value); }
  function count(value) { return has(value) ? value.toLocaleString('ko-KR') : '-'; }
  function signed(value) { return has(value) ? (value > 0 ? '+' : '') + value.toLocaleString('ko-KR') : '-'; }
  function tone(value) { return !has(value) || value === 0 ? 'hrt-muted' : value > 0 ? 'hrt-up' : 'hrt-down'; }
  function percent(value) { return has(value) ? (value > 0 ? '+' : '') + value.toFixed(2) + '%' : '-'; }
  function money(value) {
    if (!has(value)) return '-';
    var size = Math.abs(value), sign = value > 0 ? '+' : value < 0 ? '-' : '';
    if (size >= 1e8) return sign + (size / 1e8).toLocaleString('ko-KR', { maximumFractionDigits: 1 }) + '억';
    if (size >= 1e4) return sign + Math.round(size / 1e4).toLocaleString('ko-KR') + '만';
    return sign + size.toLocaleString('ko-KR');
  }
  function clock(iso) {
    var date = iso ? new Date(iso) : null;
    if (!date || isNaN(date.getTime())) return '-';
    return date.toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false, timeZone: 'Asia/Seoul' });
  }
  function stockUrl(code, name) {
    return '/page/stock?view=quote&code=' + encodeURIComponent(code) + '&name=' + encodeURIComponent(name || code);
  }
  function stockCell(code, name) {
    var table = global.HomeRealtimeTable;
    var icon = table && table.stockIcon ? table.stockIcon({ code: code || '', name: name, market: 'domestic' }) : '';
    var label = '<strong>' + esc(name || code) + '</strong><small>' + esc(code || '') + '</small>';
    return '<td class="hrt-stock">' + icon + (code ? '<a href="' + esc(stockUrl(code, name)) + '">' + label + '</a>' : '<a>' + label + '</a>') + '</td>';
  }

  /* ───────── 표 ───────── */
  function foreignRow(row) {
    var sell = row.qty < 0 ? count(-row.qty) : '', buy = row.qty > 0 ? count(row.qty) : '';
    return '<tr class="' + (row.rate > 0 ? 'hrt-row-up' : row.rate < 0 ? 'hrt-row-down' : '') + '"><td>' + esc(row.time) + '</td>'
      + stockCell(row.code, row.name)
      + '<td class="hft-text">' + esc(row.member || '-') + '</td>'
      + '<td class="hrt-down">' + sell + '</td><td class="hrt-up">' + buy + '</td>'
      + '<td class="' + tone(row.memberNet) + '">' + signed(row.memberNet) + '</td>'
      + '<td class="' + tone(row.amountEst) + '">' + money(row.amountEst) + '</td>'
      + '<td class="hft-price">' + count(row.price) + ' <small class="' + tone(row.rate) + '">' + percent(row.rate) + '</small></td></tr>';
  }
  function viRow(row) {
    var state = row.status === 'active' ? '발동 중' : row.status === 'released' ? '해제' : '확인 불가';
    // 종류를 모르면 정적 기준가를 쓰고, 그것도 없으면 '-'로 둔다.
    var dynamic = row.kind === 'DYNAMIC';
    var base = (dynamic ? row.dyn_price : row.static_price) || null, gap = (dynamic ? row.dyn_dprt : row.static_dprt) || null;
    return '<tr class="' + (gap > 0 ? 'hrt-row-up' : gap < 0 ? 'hrt-row-down' : '') + '"><td>' + esc(clock(row.triggered_at)) + '</td>'
      + stockCell(row.code, row.name)
      + '<td class="hft-text' + (row.status === 'active' ? ' hft-live' : '') + '">' + state + '</td>'
      + '<td>' + esc(clock(row.released_at)) + '</td>'
      + '<td class="hft-price">' + count(row.price || null) + '</td><td>' + count(base) + '</td>'
      + '<td class="' + tone(gap) + '">' + percent(gap) + '</td><td>' + (has(row.count) ? row.count + '회' : '-') + '</td></tr>';
  }
  function columns() { return view.kind === 'vi' ? VI_COLUMNS : FOREIGN_COLUMNS; }
  function stateRow(text) { return '<tr><td colspan="' + columns().length + '" class="hrt-state">' + text + '</td></tr>'; }
  function box() { return view.mount && view.mount.querySelector('.hft'); }
  function put(selector, html) {
    var node = box() && box().querySelector(selector);
    if (node && node._hft !== html) { node.innerHTML = html; node._hft = html; }
  }

  function toolbarHtml() {
    if (view.kind === 'vi') {
      return '<button type="button" class="hft-chip" data-hft-alert aria-pressed="' + alertsOn() + '">화면 알림 ' + (alertsOn() ? '켜짐' : '꺼짐') + '</button>';
    }
    return '<div class="hft-markets" role="group" aria-label="시장">' + MARKETS.map(function (market) {
      return '<button type="button" class="hft-chip" data-hft-market="' + market[0] + '" aria-pressed="' + (!view.stock && view.market === market[0]) + '">' + market[1] + '</button>';
    }).join('') + '</div>'
      + '<form class="hft-search" role="search"><input type="search" list="hftStocks" placeholder="종목명·코드" aria-label="외국계 매매 종목 검색" autocomplete="off" value="' + esc(view.stock ? view.stock.name : '') + '">'
      + '<datalist id="hftStocks"></datalist><button type="submit" class="hft-chip">조회</button></form>';
  }
  function build() {
    var old = box();
    if (old) old.remove();
    var node = doc.createElement('div');
    node.className = 'hft';
    node.innerHTML = '<div class="hft-bar">' + toolbarHtml() + '</div><p class="hft-note" aria-live="polite"></p>'
      + '<div class="hft-wrap" data-no-swipe tabindex="0" role="region" aria-label="' + (view.kind === 'vi' ? '오늘 VI 발동' : '외국계 매매') + '"><table><thead><tr>'
      + columns().map(function (name) { return '<th>' + name + '</th>'; }).join('') + '</tr></thead><tbody></tbody></table></div><p class="hft-foot"></p>';
    // 실시간 종목판과 같은 칸 너비 조절(공통 js/site-interactions.js)
    if (global.SiteInteractionsReady) global.SiteInteractionsReady.then(function (module) {
      var table = node.querySelector('.hft-wrap table');
      if (table && module && module.resizableColumns) module.resizableColumns(table, 'home-board-cols');
    }).catch(function () { /* 너비 조절만 빠진다 */ });
    view.mount.appendChild(node);
  }

  function renderForeign() {
    var data = view.data;
    var total = data && data.total;
    var day = data && /^\d{4}-(\d{2})-(\d{2})$/.exec(data.date || '');
    var note = day ? '<b>' + Number(day[1]) + '/' + Number(day[2]) + '</b> 기준' : '';
    if (total) note = '<b>' + esc(view.stock ? view.stock.name : '') + '</b> 외국계 매도 <b class="hrt-down">' + count(total.sellQty) + '</b> · 매수 <b class="hrt-up">' + count(total.buyQty)
      + '</b> · 순매수 <b class="' + tone(total.netQty) + '">' + signed(total.netQty) + '</b>주' + (note ? ' · ' + note : '');
    if (view.error && data) note += (note ? ' · ' : '') + '갱신 지연(직전 자료)';
    put('.hft-note', note);
    var rows = (data && data.rows) || [];
    put('tbody', rows.length ? rows.map(foreignRow).join('')
      : stateRow(!data ? (view.error ? esc(view.error) : global.NineUI.spinner() + '외국계 매매를 불러오는 중입니다.')
        : view.stock ? '이 종목의 외국계 거래원 매매가 아직 없습니다.' : '아직 들어온 외국계 매매가 없습니다. 장이 열리면 쌓입니다.'));
    put('.hft-foot', '최근 ' + (rows.length >= 100 ? '100건까지' : rows.length + '건') + ' · 누적순매수는 그 거래원의 당일 합계 · 순매수금액은 누적순매수 × 체결가로 계산한 추정값'
      + (data && data.source ? ' · ' + esc(data.source) : ''));
  }
  function renderVi() {
    var data = global.HomeViData;
    var known = data && data.vi_available !== false;
    var rows = known ? data.vi_today || [] : [];
    var live = rows.filter(function (row) { return row.status === 'active'; }).length;
    put('.hft-note', known ? '오늘 <b>' + rows.length + '건</b> · 발동 중 <b>' + live + '건</b>' : '');
    put('tbody', rows.length ? rows.map(viRow).join('')
      : stateRow(!data ? global.NineUI.spinner() + 'VI 현황을 불러오는 중입니다.'
        : known ? '오늘 발동한 VI가 없습니다. 장중에 발동하면 여기에 쌓이고 화면 알림이 뜹니다.' : 'VI 현황을 받지 못하고 있습니다. 발동이 없다는 뜻은 아닙니다.'));
    put('.hft-foot', '20초마다 갱신 · 기준가와 괴리율은 정적 VI 기준(동적 VI로 확인되면 동적 기준) · 알림은 홈 한국증시를 열어 둔 동안 뜹니다');
  }
  function render() { if (box()) { if (view.kind === 'vi') renderVi(); else renderForeign(); } }

  /* ───────── 외국계 매매 조회 ───────── */
  function inSession() {
    var parts = new Date().toLocaleString('en-GB', { timeZone: 'Asia/Seoul', weekday: 'short', hour: '2-digit', minute: '2-digit', hour12: false }).match(/^(\w+).*?(\d{2}):(\d{2})/);
    var minutes = parts ? Number(parts[2]) * 60 + Number(parts[3]) : 0;
    return !!parts && !/Sat|Sun/.test(parts[1]) && minutes >= 530 && minutes <= 1210;
  }
  function visible() {
    return !doc.hidden && !!box() && view.mount.getAttribute('data-mtab-idle') !== '1';
  }
  function schedule() {
    clearTimeout(view.timer);
    view.timer = view.kind === 'foreign' ? setTimeout(function () { if (visible()) load(); else schedule(); }, inSession() ? ACTIVE_MS : IDLE_MS) : null;
  }
  function load() {
    if (view.kind !== 'foreign') return;
    var id = ++view.request;
    global.NineHttp.json(API + (view.stock ? '?code=' + encodeURIComponent(view.stock.code) : '?market=' + view.market), { timeoutMs: 20000 }).then(function (body) {
      if (id !== view.request) return;
      view.data = body.data || body;
      view.error = '';
    }).catch(function (error) {
      if (id !== view.request) return;
      view.error = error && (error.status === 401 || error.status === 403) ? '관리자로 로그인하면 볼 수 있습니다.' : '외국계 매매를 잠시 불러오지 못했습니다. 곧 다시 시도합니다.';
    }).then(function () {
      if (id !== view.request) return;
      render();
      schedule();
    });
  }
  function select(stock, market) {
    view.stock = stock;
    if (market) view.market = market;
    view.data = null;
    view.error = '';
    put('.hft-bar', toolbarHtml());
    render();
    load();
  }

  function stockMap() {
    var panel = global.StockSearchPanel;
    return panel && panel.ensureKrxMap ? panel.ensureKrxMap().then(function () { return global.KRX_MAP || {}; }) : Promise.resolve(global.KRX_MAP || {});
  }
  function matches(map, query) {
    var key = query.replace(/\s+/g, '').toLowerCase();
    if (!key) return [];
    var found = [];
    Object.keys(map).forEach(function (name) {
      var plain = name.replace(/\s+/g, '').toLowerCase(), code = map[name];
      var rank = plain === key || String(code).toLowerCase() === key ? 0 : plain.indexOf(key) === 0 ? 1 : plain.indexOf(key) > 0 ? 2 : -1;
      if (rank >= 0) found.push({ name: name, code: code, rank: rank });
    });
    return found.sort(function (a, b) { return a.rank - b.rank || a.name.length - b.name.length; }).slice(0, 10);
  }
  function search(input, submit) {
    var query = input.value.trim();
    if (!query) { if (submit && view.stock) select(null); return; }
    stockMap().then(function (map) {
      if (input.value.trim() !== query) return;
      var found = matches(map, query);
      if (submit) {
        if (found[0]) select({ code: found[0].code, name: found[0].name });
        else put('.hft-note', '‘' + esc(query) + '’ 종목을 찾지 못했습니다.');
        return;
      }
      var list = box() && box().querySelector('datalist');
      if (list) list.innerHTML = found.map(function (row) { return '<option value="' + esc(row.name) + '">' + esc(row.code) + '</option>'; }).join('');
    }).catch(function () { put('.hft-note', '종목 목록을 불러오지 못했습니다. 다시 시도해 주세요.'); });
  }

  /* ───────── VI 화면 알림 ───────── */
  function alertsOn() { try { return global.localStorage.getItem(ALERT_KEY) !== 'off'; } catch (error) { return true; } }
  function viKey(row) { return row.code + '|' + row.triggered_at; }
  // 처음 받은 목록은 알리지 않고 기억만 한다. 그 뒤 새로 발동했고 아직 발동 중인 것만 돌려준다.
  function freshVi(data) {
    if (!data || data.vi_available === false) return [];
    var rows = data.vi_today || [], first = seenVi === null;
    if (first) seenVi = {};
    return rows.filter(function (row) {
      var key = viKey(row), known = seenVi[key];
      seenVi[key] = true;
      return !first && !known && row.status === 'active';
    });
  }
  function showAlerts(rows) {
    if (!rows.length || !alertsOn() || (doc.body && doc.body.classList.contains('home-panel-window'))) return;
    var stack = doc.querySelector('.hft-alerts');
    if (!stack) {
      stack = doc.createElement('div');
      stack.className = 'hft-alerts';
      stack.setAttribute('role', 'status');
      stack.addEventListener('click', function (event) {
        var close = event.target.closest && event.target.closest('[data-hft-close]');
        if (close) close.parentNode.remove();
      });
      doc.body.appendChild(stack);
    }
    var fresh = doc.createDocumentFragment(); // 서버 목록은 최신순. 새 알림이 맨 위로 온다.
    rows.slice(0, ALERT_MAX).forEach(function (row, index) {
      var rest = index === ALERT_MAX - 1 ? rows.length - ALERT_MAX : 0;
      var gap = row.kind === 'DYNAMIC' ? row.dyn_dprt : row.static_dprt;
      var card = doc.createElement('div');
      card.className = 'hft-alert';
      card.innerHTML = '<a href="' + esc(stockUrl(row.code, row.name)) + '"><small>VI 발동 ' + esc(clock(row.triggered_at)) + '</small><strong>' + esc(row.name || row.code) + '</strong>'
        + '<span>' + (row.price ? count(row.price) + '원' : '') + (gap ? ' <b class="' + tone(gap) + '">' + percent(gap) + '</b>' : '') + (rest > 0 ? ' · 외 ' + rest + '건' : '') + '</span></a>'
        + '<button type="button" data-hft-close aria-label="VI 알림 닫기">×</button>';
      fresh.appendChild(card);
      setTimeout(function () { card.remove(); }, ALERT_MS);
    });
    stack.insertBefore(fresh, stack.firstChild);
    while (stack.children.length > ALERT_MAX) stack.lastElementChild.remove();
  }
  function onVi(data) {
    showAlerts(freshVi(data));
    if (view.kind === 'vi') render();
  }

  /* ───────── 종목판 연결 ───────── */
  function wire(mount) {
    if (mount._hftWired) return;
    mount._hftWired = true;
    mount.addEventListener('click', function (event) {
      var target = event.target.closest && event.target.closest('[data-hft-market], [data-hft-alert]');
      if (!target) return;
      if (target.hasAttribute('data-hft-market')) { select(null, target.getAttribute('data-hft-market')); return; }
      try { global.localStorage.setItem(ALERT_KEY, alertsOn() ? 'off' : 'on'); } catch (error) { /* 저장소를 못 쓰면 기본값(켜짐) */ }
      put('.hft-bar', toolbarHtml());
    });
    mount.addEventListener('submit', function (event) {
      if (!event.target.closest('.hft-search')) return;
      event.preventDefault();
      search(event.target.querySelector('input'), true);
    });
    mount.addEventListener('input', function (event) {
      if (event.target.closest('.hft-search')) search(event.target, false);
    });
  }
  // 종목판이 다시 그릴 때마다 불러도 된다: 이미 같은 탭이 열려 있으면 내용만 맞춘다.
  function open(kind, mount) {
    if (!KINDS[kind] || !mount) return;
    if (view.kind === kind && view.mount === mount && box()) { render(); return; }
    close();
    view.kind = kind;
    view.mount = mount;
    wire(mount);
    build();
    render();
    if (kind === 'foreign') load();
  }
  function close() {
    var node = box();
    if (node) node.remove();
    clearTimeout(view.timer);
    view.request += 1;
    view.kind = '';
  }

  var base = (global.NineAsset && global.NineAsset.base) || 'https://goodbyestarwars.github.io/tistory-ticker/';
  global.NineUI.loadStyle(base + 'css/home-trade-feeds.css?v=20261230b').catch(function () { /* 모양만 빠진다 */ });
  global.addEventListener('home-vi-data', function (event) { onVi(event.detail); });
  doc.addEventListener('visibilitychange', function () { if (view.kind === 'foreign' && visible()) load(); });
  if (global.HomeViData) onVi(global.HomeViData);
  global.HomeTradeFeeds = { handles: function (kind) { return !!KINDS[kind]; }, open: open, close: close };
})(window);
