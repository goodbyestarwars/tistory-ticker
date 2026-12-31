/*
 * 검색기 터미널 (2026-11-27 사용자 지시: 검색기 메뉴·UI 전면 개편).
 * 기존 js/pattern-scan.js(검색 알고리즘·API·이력)를 그대로 쓰고, 그 위에 다음만 얹는다.
 *   - 일반검색기: 사전 스캔 / 장중 스캔 탭 + 좌 30%(목록) · 중 25%(호가·최근 체결) · 우 45%(차트·포착 근거) 3열.
 *     호가·최근 체결은 js/order-book.js(OrderBook.init/select), 차트·근거는 pattern-scan의 openDetail 결과(chart-core 경로)를 옮겨 둔 것이다.
 *   - 자동매매 검색기: 일반검색기와 같은 화면에서 채택 전략(data/scanner-validation.js adopted)의 기간 탭·검색기만 남긴다(2026-12-09).
 *   - 2026-12-24 사용자 승인 시안: 기간별 검색기를 후보 수와 함께 한 줄로(.st-menu), 규칙·성적은 접는 한 줄 요약(.st-rule)으로,
 *     종목이 첫 화면에 오게 한다. 기존 기간 탭·검색기 버튼(.ps-control-card)은 숨기기만 하고 메뉴가 그 버튼을 눌러 같은 경로를 탄다.
 * 이 파일은 읽기 전용 화면이다. 주문·승격·설정 변경 기능은 없고, 데이터 권한은 서버(/pattern-scan·/order-book·/autotrader 관리자 경계)가 판정한다.
 * pattern-scan.js 훅: #pattern-scan[data-terminal] 일 때만 상세를 오른쪽 칸에 두고 nine-scanner-select/list/quotes 이벤트를 낸다.
 */
(function (global) {
  'use strict';
  var BASE = (typeof global.NineAsset !== 'undefined' && global.NineAsset.base) || 'https://goodbyestarwars.github.io/tistory-ticker/';
  var HOST_SELECTOR = '#pattern-scan';
  var REFRESH_MS = 30000;
  var QUOTE_FRESH_MS = 120000;
  var LIVE_TABS = { liveFlow: true };       // 장중(실시간) 판정을 지원하는 검색기: 9Pay A/B + 장중 거래량 급증 감시를 가진 '거래량·가격 회복'뿐이다.
  // 밤 스캔 후보를 장중에 현재가로 다시 보는 검색기(30초마다 시세만 새로 받는다. 서버 재스캔 없음).
  var PRICE_LIVE_TABS = { channelBreakout: true };
  var state = { host: null, view: 'general', mode: 'pre', autoTab: 'adopted', pane: 'list', selected: null, timer: null, bookReady: null, status: null, statusError: '', statusBusy: false, switching: false, autoOpened: false, wantPane: '', candles: {}, picking: false };
  var HORIZONS = [['short', '단타'], ['swing', '스윙'], ['long', '중장기']], MINI_BARS = 50, MINI_MAX = 8;

  function esc(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, function (ch) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]; });
  }
  function num(value) { var n = Number(value); return value != null && value !== '' && isFinite(n) ? n : null; }
  function fmtInt(value) { var n = num(value); return n == null ? '미집계' : n.toLocaleString('ko-KR'); }
  function fmtPct(value, digits, plus) {
    var n = num(value);
    if (n == null) return '미집계';
    return (plus && n > 0 ? '+' : '') + n.toFixed(digits == null ? 2 : digits) + '%';
  }
  function tone(value) { var n = num(value); return n == null ? '' : n > 0 ? 'is-up' : n < 0 ? 'is-down' : ''; }
  function cell(label, value, cls) { return '<div class="st-metric"><dt>' + esc(label) + '</dt><dd class="' + (cls || '') + '">' + value + '</dd></div>'; }
  function kst(value) {
    if (value == null || value === '') return '';
    var ms = typeof value === 'number' ? (value < 1e12 ? value * 1000 : value) : Date.parse(value);
    if (!isFinite(ms)) return /^\d{4}-?\d{2}-?\d{2}$/.test(String(value)) ? String(value) : '';
    return new Date(ms + 9 * 3600000).toISOString().slice(0, 16).replace('T', ' ') + ' KST';
  }
  function T() { return global.PatternScan && global.PatternScan.terminal; }
  function selection() { var t = T(); if (t && t.selection) return t.selection(); var s = t && t.state().scanData; return s && s.shapeSelection || null; }

  /* ───────── 시작: pattern-scan 이 셸을 만들 때까지 기다린 뒤 한 번만 구성한다 ───────── */
  function start() {
    var host = document.querySelector(HOST_SELECTOR);
    if (!host || host.getAttribute('data-terminal')) return;
    var tries = 0, timer = setInterval(function () {
      tries += 1;
      if (T() && host.querySelector('#psList') && host.querySelector('.ps-control-card')) { clearInterval(timer); build(host); }
      else if (tries > 100) clearInterval(timer);           // 20초 안에 못 만들면 기존 화면을 그대로 둔다.
    }, 200);
  }

  function build(host) {
    state.host = host;
    host.setAttribute('data-terminal', '1');
    host.classList.add('st-terminal');
    var control = host.querySelector('.ps-control-card'), list = host.querySelector('#psList'), detail = host.querySelector('#psDetail');
    list.classList.remove('ui-content-block');              // 바깥 칸(.st-left)이 이미 카드라 공통 카드를 한 겹만 남긴다.
    var head = document.createElement('div');
    head.className = 'st-head';
    head.innerHTML = '<div class="st-kind" role="tablist" aria-label="검색기 종류">'
      + '<button type="button" role="tab" data-st-view="general">일반검색기</button><button type="button" role="tab" data-st-view="auto">자동매매 검색기</button></div>'
      + '<span class="st-mode-badge" id="stModeBadge"></span>'
      + '<p class="st-mode-note" id="stModeNote" role="status"></p>';
    host.insertBefore(head, host.firstChild);
    var menu = document.createElement('nav');
    menu.className = 'st-menu';
    menu.setAttribute('aria-label', '검색기 선택');
    var rule = document.createElement('details');
    rule.className = 'st-rule';
    rule.innerHTML = '<summary><span class="st-rule-line" id="stRuleLine"></span><span class="st-rule-more" aria-hidden="true">자세히</span></summary>'
      + '<div class="st-rule-body"><div id="stRuleInfo"></div><details class="st-legend" id="stLegend"><summary>상태 표시의 뜻</summary><dl id="stLegendBody"></dl></details></div>';
    control.insertAdjacentElement('afterend', menu);
    menu.insertAdjacentElement('afterend', rule);

    var grid = document.createElement('div');
    grid.className = 'st-grid';
    grid.setAttribute('data-st-pane', 'list');
    grid.innerHTML = '<nav class="st-pane-tabs" aria-label="화면 전환"><button type="button" data-st-pane-btn="list" class="active" aria-pressed="true">목록</button><button type="button" data-st-pane-btn="book" aria-pressed="false">호가</button><button type="button" data-st-pane-btn="chart" aria-pressed="false">차트</button></nav>'
      + '<section class="st-col st-left" aria-label="검색 결과"><div class="st-intraday-notice" id="stNotice" hidden></div><div class="st-summary" id="stSummary"></div></section>'
      + '<section class="st-col st-mid" aria-label="실시간 호가와 최근 체결"><div class="st-col-title">호가 · 최근 체결</div><div class="st-book-empty" id="stBookEmpty">목록에서 종목을 선택하면 호가창과 최근 체결이 표시됩니다.</div><div id="order-book" class="st-book" hidden></div></section>'
      + '<section class="st-col st-right" aria-label="차트와 포착 근거"><div class="st-col-title">차트 · 포착 근거</div><div class="st-stock-head" id="stStockHead"></div><div class="st-evening" id="stEvening" hidden></div><div class="st-evidence" id="stEvidence"></div><div class="st-detail-empty" id="stDetailEmpty">종목을 선택하면 일봉 차트와 검색기 포착 근거가 표시됩니다.</div></section>';
    rule.insertAdjacentElement('afterend', grid);
    grid.querySelector('.st-left').appendChild(list);
    grid.querySelector('.st-right').insertBefore(detail, grid.querySelector('#stEvidence'));   // 차트가 먼저, 근거는 그 아래
    list.classList.add('st-list');

    wire(host);
    var route = global.NineRoute && global.NineRoute.query ? global.NineRoute.query() : new URLSearchParams(location.search);
    var view = route.get('view') === 'auto' || hashAdopted() ? 'auto' : 'general';
    setView(view, true);
    new MutationObserver(syncDetailEmpty).observe(detail, { attributes: true, attributeFilter: ['hidden'] });
    syncDetailEmpty();
    annotate();
    // pattern-scan.init()이 다시 불리면 셸이 통째로 새로 그려진다. 그때는 터미널 구성을 처음부터 다시 얹는다.
    new MutationObserver(function (_, observer) {
      if (host.querySelector('.st-grid')) return;
      observer.disconnect();
      host.removeAttribute('data-terminal');
      host.classList.remove('st-terminal');
      clearInterval(state.timer);
      start();
    }).observe(host, { childList: true });
  }

  function wire(host) {
    if (host.__stWired) return;                             // 셸을 다시 그려도 같은 노드에는 리스너를 한 번만 단다.
    host.__stWired = true;
    host.addEventListener('click', function (event) {
      var viewBtn = event.target.closest('[data-st-view]'), paneBtn = event.target.closest('[data-st-pane-btn]');
      var scanBtn = event.target.closest('[data-st-scan]'), cardBtn = event.target.closest('[data-st-card]');
      if (viewBtn) setView(viewBtn.getAttribute('data-st-view'));
      else if (scanBtn) { state.autoOpened = true; openScanner(scanBtn.getAttribute('data-st-scan')); setPane('list'); }
      else if (cardBtn) choose(cardBtn.closest('.ps-pick'), cardBtn.getAttribute('data-st-card'));
      else if (paneBtn) setPane(paneBtn.getAttribute('data-st-pane-btn'));
      else rowClick(event);
    });
    host.addEventListener('keydown', function (event) {
      var row = event.target.closest && event.target.closest('.st-list .ps-pick, .st-list .ps-item');
      if (!row) return;
      if (event.key === 'Enter' || event.key === ' ') { if (event.target === row) { event.preventDefault(); choose(row); } }
      else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        var rows = Array.prototype.slice.call(host.querySelectorAll('.st-list .ps-pick[data-code]:not([hidden]), .st-list .ps-item[data-code]'));
        var next = rows[rows.indexOf(row) + (event.key === 'ArrowDown' ? 1 : -1)];
        if (next) { event.preventDefault(); next.focus(); choose(next); }
      }
    });
    if (state.docWired) return;
    state.docWired = true;
    document.addEventListener('nine-scanner-select', function (event) { onSelect(event.detail || {}); });
    document.addEventListener('nine-scanner-list', function () { if (state.switching) return; annotate(); if (state.view === 'auto') focusAdopted(); });
    document.addEventListener('nine-scanner-quotes', function () { annotate(); });
    document.addEventListener('visibilitychange', function () { if (!document.hidden) syncTimer(); });
  }

  function rowClick(event) {
    var row = event.target.closest('.st-list .ps-pick, .st-list .ps-item');
    if (!row || event.target.closest('a, .ps-state-detail')) return;       // 버튼은 기존 핸들러가 열고, 행의 다른 곳은 같은 동작으로 잇는다.
    choose(row);
  }
  function choose(row, pane) {
    var button = row.querySelector('.ps-state-detail'), to = pane || 'chart';
    var detail = document.getElementById('psDetail');
    if (detail && !detail.hidden && state.selected === row.getAttribute('data-code')) { if (isNarrow()) setPane(to); return; }   // 이미 연 종목을 다시 누르면 차트가 닫히므로 칸만 옮긴다.
    state.wantPane = to;
    if (button) button.click(); else row.click();
  }
  function isNarrow() { return !!(global.matchMedia && global.matchMedia('(max-width: 860px)').matches); }

  /* ───────── 검색기 메뉴 한 줄 ───────── */
  function menuGroups() {
    if (state.view === 'auto') return HORIZONS.map(function (h) { return [h[0], h[1], adoptedKeys().filter(function (k) { return k.horizon === h[0]; }).map(function (k) { return k.key; })]; });
    var groups = (global.PatternScan && global.PatternScan.scannerGroups) || {};
    return HORIZONS.map(function (h) { return [h[0], h[1], groups[h[0]] || []]; });
  }
  function scannerLabel(key) { return ((global.PatternScan.menuTabs || []).filter(function (t) { return t.key === key; })[0] || {}).label || key; }
  function renderMenu(tab, counts) {
    var menu = state.host.querySelector('.st-menu');
    if (!menu) return;
    var html = menuGroups().filter(function (g) { return g[2].length; }).map(function (g) {
      return '<div class="st-menu-group" role="group" aria-label="' + esc(g[1]) + '"><span class="st-menu-term">' + esc(g[1]) + '</span>' + g[2].map(function (key) {
        var n = counts && counts[key] != null ? counts[key] : null;
        return '<button type="button" class="st-scan' + (key === tab ? ' active' : '') + '" data-st-scan="' + esc(key) + '" aria-pressed="' + (key === tab) + '"><span>' + esc(scannerLabel(key)) + '</span>'
          + '<em' + (n == null ? ' title="후보 수 확인 중">–' : ' title="후보 ' + n + '종목">' + n) + '</em></button>';
      }).join('') + '</div>';
    }).join('');
    if (menu.__html === html) return;                       // 같은 내용이면 다시 그리지 않아 키보드 초점을 지킨다.
    var focused = document.activeElement && menu.contains(document.activeElement) ? document.activeElement.getAttribute('data-st-scan') : null;
    menu.__html = html;
    menu.innerHTML = html;
    if (focused) { var again = menu.querySelector('[data-st-scan="' + focused + '"]'); if (again) again.focus({ preventScroll: true }); }
  }
  // 기간 탭 → 검색기 버튼의 기존 클릭 경로를 그대로 쓴다. 중간 단계의 목록 이벤트는 무시하고 마지막에 한 번만 다시 그린다.
  function openScanner(key) {
    var host = state.host, group = menuGroups().filter(function (g) { return g[2].indexOf(key) >= 0; })[0];
    if (!group) return;
    state.switching = true;
    try {
      var hz = host.querySelector('.ps-horizon [data-horizon="' + group[0] + '"]');
      if (hz && !hz.classList.contains('active')) hz.click();
      var tab = host.querySelector('.ps-subnav [data-tab="' + key + '"]');
      if (tab) { tab.hidden = false; if (!tab.classList.contains('active')) tab.click(); }
    } finally { state.switching = false; }
    annotate();
  }
  function firstWithRows(keys, counts) {
    return keys.filter(function (k) { return counts[k] > 0; })[0];
  }
  // 처음 들어왔을 때 첫 검색기에 후보가 없으면 후보가 있는 검색기를 연다. 주소로 검색기를 지정했거나 직접 고른 뒤에는 바꾸지 않는다.
  function openFirstWithRows(tab, counts) {
    if (state.autoOpened || !counts || state.view !== 'general') return false;
    state.autoOpened = true;
    if (/scanner=/.test(String(global.location && global.location.hash || '')) || counts[tab] > 0) return false;
    var keys = menuGroups().reduce(function (out, g) { return out.concat(g[2]); }, []), next = firstWithRows(keys, counts);
    if (!next || next === tab) return false;
    openScanner(next);
    return true;
  }
  function renderRule() {
    var line = state.host.querySelector('#stRuleLine'), info = state.host.querySelector('#stRuleInfo'), from = state.host.querySelector('#psList .ps-scan-info');
    if (!line) return;
    var r = T().rule(), p = r.plan, parts = [];
    if (p) {
      if (p.support) parts.push('<span class="st-rule-main"><i>다음 날 시가 매수 · </i><b class="is-down">종가가 지지선(' + p.support + '일 저점) 아래면 매도</b> · <b>안 깨지면 보유</b> · <b>최대 ' + p.days + '일</b></span>');
      else if (p.nextOpen) parts.push('<span class="st-rule-main"><i>저녁 종가 -' + p.dip + '%에 걸기 · </i><b>다음 날 09:00 시가 매도</b> · 손절 없음</span>');
      else parts.push('<span class="st-rule-main"><i>' + (p.dip ? '저녁 종가 -' + p.dip + '%에 걸기' : '다음 날 시가 매수') + ' · </i><b class="is-down">' + (p.floor ? '종가가 바닥선 아래면 매도' : '손절 -' + p.stop + '%' + (p.closeStop ? '(종가)' : '')) + '</b> · ' + (p.take ? '<b class="is-up">익절 +' + p.take + '%</b>' : '<b>' + (p.trailArm ? '+' + p.trailArm + '% 넘으면 고점 -' : '최고가 -') + p.trail + (p.trailArm ? '%에 매도' : '%면 매도') + '</b>') + (p.after ? ' · ' + esc(p.after) : '') + ' · <b>최대 ' + p.days + '일</b></span>');
      parts.push('<span class="st-rule-sub">' + esc(p.basis || '5년 평균') + ' <b class="' + tone(p.avg) + '">' + fmtPct(p.avg, 1, true) + '</b> · 승률 ' + p.win + '%</span>');
    } else parts.push('<span class="st-rule-main"><b>' + esc(r.horizon || '매도 기준') + '</b> · 매도 기준과 과거 성적</span>');
    if (r.track) parts.push('<span class="st-rule-sub">실제 추적' + (r.gate ? '(모든 날) ' : r.track.old ? '(이전 매도 기준) ' : ' ') + r.track.closed + '건 <b class="' + tone(r.track.avg) + '">' + fmtPct(r.track.avg, 1, true) + '</b></span>');
    line.innerHTML = parts.join('');
    if (from) { info.innerHTML = ''; while (from.firstChild) info.appendChild(from.firstChild); from.remove(); }
  }

  /* ───────── 모바일 카드: 작은 일봉 차트와 호가·차트 버튼 ───────── */
  function decorateCard(card, row, index) {
    if (!card.querySelector('.st-card-actions')) card.insertAdjacentHTML('beforeend', '<div class="st-card-actions"><button type="button" data-st-card="book">호가</button><button type="button" data-st-card="chart">차트 크게</button></div>');
    if (!row || !row.hasPlan || index >= MINI_MAX || !isNarrow() || card.querySelector('.st-mini') || !global.IntersectionObserver) return;
    var box = document.createElement('div');
    box.className = 'st-mini';
    card.querySelector('.ps-pick-head').insertAdjacentElement('afterend', box);
    var seen = new IntersectionObserver(function (entries) {          // 보이는 카드만 일봉을 받는다(종목당 한 번).
      if (!entries.some(function (e) { return e.isIntersecting; })) return;
      seen.disconnect();
      candles(row.code).then(function (daily) {
        box.innerHTML = miniCandles(daily, row.levels, [row.date]);
        global.PatternScan.detectionDates(row).then(function (dates) { box.innerHTML = miniCandles(daily, row.levels, dates); }).catch(function () { /* 이전 기록이 없어도 이번 검출일은 남는다. */ });
      }).catch(function () { box.remove(); });
    });
    seen.observe(box);
  }
  function candles(code) {
    if (!state.candles[code]) {
      state.candles[code] = global.PatternScan.fetchJson('https://goodbyestar.cloud/flow-chart/' + encodeURIComponent(code)).then(function (env) {
        var d = env && env.data ? env.data : env;
        if (!d || !Array.isArray(d.daily) || d.daily.length < 5) throw new Error('일봉 없음');
        return d.daily;
      });
      state.candles[code].catch(function () { delete state.candles[code]; });
    }
    return state.candles[code];
  }
  function miniCandles(daily, levels, dates) {
    levels = levels || {};     // 자동매매 검색기는 가격 선 없이 일봉만 그린다.
    var rows = daily.slice(-MINI_BARS).filter(function (d) { return num(d.high) > 0 && num(d.low) > 0; }), W = 320, H = 112;
    var highs = rows.map(function (d) { return d.high; }).concat(levels.take || []), lows = rows.map(function (d) { return d.low; }).concat(levels.stop || []);
    var hi = Math.max.apply(null, highs), lo = Math.min.apply(null, lows), step = W / (rows.length + 2), y = function (p) { return (4 + (hi - p) / (hi - lo || 1) * (H - 8)).toFixed(1); };
    var line = function (p, cls) { return p ? '<line class="' + cls + '" x1="0" x2="' + W + '" y1="' + y(p) + '" y2="' + y(p) + '"></line>' : ''; };
    var found = global.PatternScan.detectionMarks(rows, dates).map(function (m) { return { date: m.date, index: m.index, x: m.index * step + step / 2 }; });     // 검출일 표시: 상세 차트와 같은 함수를 쓴다.
    var labels = global.PatternScan.detectionLabels(found, W, function (text) { return text.length * 6.4; }), names = labels.map(function (g) { return esc(g.label); }).join(', ');
    var mark = found.map(function (m) { return '<path class="st-mini-found" d="M' + m.x.toFixed(1) + ' ' + (H + 2) + 'l-4 6h8z"></path>'; }).join('')
      + labels.map(function (g) { return '<text class="st-mini-found" x="' + g.at.toFixed(1) + '" y="' + (H + 19) + '" text-anchor="middle">' + esc(g.label) + '</text>'; }).join('');
    return '<svg viewBox="0 0 ' + W + ' ' + (names ? H + 22 : H) + '" role="img" aria-label="최근 ' + rows.length + '거래일 일봉' + (levels.stop ? '과 예상 손절·익절 가격' : '') + (names ? ', ' + names : '') + '">' + rows.map(function (d, i) {
      var x = i * step + step / 2, top = Math.max(d.open, d.close), bottom = Math.min(d.open, d.close);
      return '<g class="' + (d.close >= d.open ? 'is-up' : 'is-down') + '"><line x1="' + x.toFixed(1) + '" x2="' + x.toFixed(1) + '" y1="' + y(d.high) + '" y2="' + y(d.low) + '"></line>'
        + '<rect x="' + (x - step * .34).toFixed(1) + '" y="' + y(top) + '" width="' + (step * .68).toFixed(1) + '" height="' + Math.max(1, y(bottom) - y(top)).toFixed(1) + '"></rect></g>';
    }).join('') + line(levels.take, 'st-mini-take') + line(levels.stop, 'st-mini-stop') + mark + '</svg>';
  }
  // PC는 고른 종목이 없으면 첫 종목의 호가·차트를 바로 보여 준다. 탭 전환이 상세를 닫은 뒤에 열도록 한 박자 늦춘다.
  function openFirstRow() {
    if (state.pickTimer || isNarrow()) return;
    state.pickTimer = setTimeout(function () {
      state.pickTimer = null;
      var detail = document.getElementById('psDetail'), list = state.host && state.host.querySelector('#psList');
      if (!detail || !detail.hidden || !list || !document.body.contains(list) || isNarrow()) return;
      var row = (state.selected && list.querySelector('.ps-pick[data-code="' + state.selected + '"]')) || list.querySelector('.ps-pick[data-code]:not([hidden])');
      if (!row) return;
      state.picking = true;
      try { choose(row); } finally { state.picking = false; }
    }, 0);
  }

  /* ───────── 보기 전환 ───────── */
  // 2026-12-09 사용자 지시("다른 검색기랑 같게"): 자동매매 검색기도 일반검색기와 같은 화면(기간 탭 → 검색기 → 목록·호가·차트)을
  // 쓰고, 채택 전략(data/scanner-validation.js adopted)의 기간 탭·검색기 버튼만 남긴다. 별도 설명·성과 카드는 두지 않는다.
  function adoptedKeys() { return strategies().filter(function (s) { return s.adopted; }).map(function (s) { return { key: s.key, horizon: s.horizon }; }); }
  // 주소(#scanner=)가 자동매매 탭에만 있는 검색기를 가리키면 그 탭에서 연다(일반 메뉴에서 옮긴 뒤에도 기존 바로가기 유지).
  function hashAdopted() {
    var m = /(?:^#|&)scanner=([A-Za-z]+)/.exec(String(global.location && global.location.hash || ''));
    var groups = (global.PatternScan && global.PatternScan.scannerGroups) || {};
    if (!m || Object.keys(groups).some(function (g) { return groups[g].indexOf(m[1]) >= 0; })) return null;
    return adoptedKeys().some(function (k) { return k.key === m[1]; }) ? m[1] : null;
  }
  function focusAdopted() {
    var host = state.host, keys = adoptedKeys();
    if (!keys.length) return;
    var active = host.querySelector('.ps-subnav [data-tab].active'), want = keys.filter(function (k) { return active && active.getAttribute('data-tab') === k.key; })[0];
    if (want) return;
    openScanner(hashAdopted() || keys[0].key);                               // 일반 메뉴에서 숨긴 검색기라도 자동매매가 쓰는 것은 이 탭에서 보인다(2026-12-24).
  }
  // 자동매매 검색기에서 돌아왔을 때 일반 메뉴에 없는 검색기가 열려 있으면 그 기간의 첫 검색기로 옮긴다.
  function leaveHiddenTab() {
    var groups = global.PatternScan && global.PatternScan.scannerGroups, active = state.host.querySelector('.ps-subnav [data-tab].active');
    if (!groups || !active || Object.keys(groups).some(function (g) { return groups[g].indexOf(active.getAttribute('data-tab')) >= 0; })) return;
    var hz = state.host.querySelector('.ps-horizon [data-horizon].active'), first = hz && groups[hz.getAttribute('data-horizon')];
    first = first || [];                                    // 일반 메뉴가 빈 기간(중장기)에서 돌아오면 전체에서 고른다.
    var counts = T().counts() || {};   // 돌아올 때도 후보가 있는 검색기를 먼저 연다(같은 기간 우선).
    var all = menuGroups().reduce(function (out, g) { return out.concat(g[2]); }, []);
    openScanner(firstWithRows(first, counts) || firstWithRows(all, counts) || first[0] || all[0]);
  }
  function setView(view, silent) {
    state.view = view === 'auto' ? 'auto' : 'general';
    var host = state.host;
    host.classList.toggle('st-view-auto', state.view === 'auto');
    host.querySelectorAll('[data-st-view]').forEach(function (b) { var on = b.getAttribute('data-st-view') === state.view; b.classList.toggle('active', on); b.setAttribute('aria-selected', String(on)); });
    if (!silent && global.NineRoute && global.NineRoute.writeQuery) {
      var q = global.NineRoute.query();
      if (state.view === 'auto') q.set('view', 'auto'); else q.delete('view');
      global.NineRoute.writeQuery(q);
    } else if (!silent && global.history && global.history.replaceState) {
      var url = new URL(location.href);
      if (state.view === 'auto') url.searchParams.set('view', 'auto'); else url.searchParams.delete('view');
      global.history.replaceState(null, '', url.pathname + url.search + url.hash);
    }
    if (state.view === 'auto') focusAdopted();
    else leaveHiddenTab();
    setMode(state.mode, true);
  }
  function setMode(mode, silent) {
    state.mode = mode === 'intraday' ? 'intraday' : 'pre';
    var badge = state.host.querySelector('#stModeBadge');
    badge.hidden = state.mode !== 'intraday';
    badge.textContent = state.mode === 'intraday' ? '장중 스캔' : '사전 스캔';
    badge.className = 'st-mode-badge st-mode-badge--' + state.mode;
    syncTimer();
    annotate();
  }
  function setPane(pane) {
    state.pane = pane;
    var grid = state.host.querySelector('.st-grid');
    grid.setAttribute('data-st-pane', pane);
    grid.querySelectorAll('[data-st-pane-btn]').forEach(function (b) { var on = b.getAttribute('data-st-pane-btn') === pane; b.classList.toggle('active', on); b.setAttribute('aria-pressed', String(on)); });
  }
  function syncTimer() {
    clearInterval(state.timer);
    state.timer = null;
    if (state.mode !== 'intraday' && !PRICE_LIVE_TABS[T() && T().state().tab]) return;
    state.timer = setInterval(function () { if (!document.hidden && T()) T().refreshQuotes(); }, REFRESH_MS);
    if (T()) T().refreshQuotes();
  }
  function syncDetailEmpty() {
    var detail = document.getElementById('psDetail'), empty = document.getElementById('stDetailEmpty');
    if (empty && detail) empty.hidden = !detail.hidden;
  }

  /* ───────── 장중 상태 구분 ─────────
   * 사전 스캔: 일봉 확정 후보(기준일 종가 판정). 장중 스캔: 실시간 판정을 가진 검색기(거래량·가격 회복)만 실시간으로 표시한다.
   * 그 밖의 검색기는 장중 재판정 엔진이 없어 실시간 검색으로 표시하지 않으며, 사전 스캔 후보의 현재가가 무효화 가격 아래인지만 가격 점검으로 알려 준다.
   */
  /* 하락 채널 돌파(2027-01-01): 채널·이동평균선·다진 구간은 어제까지의 일봉으로 정해져 있어 장중에는 현재가만 다시 본다.
   * 판정식은 밤 스캔과 같은 AutoWave.channelTrigger 하나다. 시세가 늦거나 모자라거나, 스캔이 직전 거래일 것이 아니면 돌파로 적지 않는다. */
  function krToday() { return new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10); }
  function channelScanFresh() {
    var hours = global.MarketHours, sel = selection();
    return !!(hours && hours.lastKrSessionDate && hours.isKrTradingDay && hours.isKrTradingDay(new Date()) && sel && sel.dataDate !== krToday() && sel.dataDate === hours.lastKrSessionDate(new Date(Date.parse(krToday() + 'T00:00:00+09:00'))));
  }
  function classifyChannel(row, quote) {
    var c = row.channel, d = quote && quote.data, won = function (v) { return Math.round(v).toLocaleString('ko-KR') + '원'; };
    if (c.state !== 'wait') return null;
    var goal = '돌파 기준 ' + won(c.triggerPrice);
    if (!channelScanFresh() || (d && d.market_state !== 'regular')) return { key: 'wait', label: '돌파 대기', detail: goal + ' · 정규장(09:00~15:30)에 현재가로 다시 봅니다' };
    if (!d || !(Date.now() - quote.at < QUOTE_FRESH_MS) || !global.AutoWave || !global.AutoWave.channelTrigger) return { key: 'wait', label: '시세 미수신', detail: goal + ' · 현재가를 받지 못해 돌파 여부를 모릅니다' };
    var state = global.AutoWave.channelTrigger(c, { close: d.price, open: d.dayOpen, high: d.dayHigh, low: d.dayLow }), now = '현재가 ' + won(d.price) + ' · ' + goal;
    if (state === 'hit') return { key: 'new', label: (global.AutoWave.channelGrade && global.AutoWave.channelGrade(c.topPrice, { close: d.price, open: d.dayOpen }).prime ? '일품 · ' : '') + '장중 돌파 중', detail: now + ' · 마감 전이라 확정 아님(되밀릴 수 있음)' };
    if (state === 'weak') return { key: 'met', label: '넘었지만 밀림', detail: now + ' · 음봉이거나 고가에서 많이 밀려 돌파로 보지 않습니다' };
    if (state === 'over') return { key: 'hold', label: '너무 오름', detail: now + ' · 120일선이나 구름 윗선까지 올라 이 검색기의 자리를 지났습니다' };
    if (state === 'missing') return { key: 'wait', label: '시세 미수신', detail: goal + ' · 오늘 시가·고가·저가를 받지 못했습니다' };
    if (d.price < c.bottomPrice) return { key: 'broken', label: '저점 이탈', detail: now + ' · 다진 구간 저점 ' + won(c.bottomPrice) + ' 아래' };
    return { key: 'wait', label: '돌파 대기', detail: now };
  }

  function classify(row, tab) {
    if (tab === 'channelBreakout' && row.channel) { var ch = classifyChannel(row, T().quote(row.code)); if (ch) return ch; }
    var quote = T().quote(row.code), price = null, fresh = false;
    if (quote && quote.data && num(quote.data.price) > 0) { price = num(quote.data.price); fresh = Date.now() - quote.at < QUOTE_FRESH_MS && quote.at > 0; }
    var level = row.invalidation > 0 ? row.invalidation : row.support > 0 ? row.support : null;
    var liveMember = row.members.some(function (m) { return (m.key === 'ninepayLive' || m.key === 'volumeBreakout') && !m.stale; });
    var preMember = row.members.some(function (m) { return m.key !== 'ninepayLive' && m.key !== 'volumeBreakout'; });
    var broken = fresh && level != null && price < level;
    if (LIVE_TABS[tab]) {
      if (broken) return { key: 'broken', label: '조건 이탈', detail: '현재가 ' + price.toLocaleString('ko-KR') + ' < 무효화 가격 ' + level.toLocaleString('ko-KR') };
      if (liveMember && preMember) return { key: 'met', label: '장중 조건 충족', detail: '사전 후보 + 장중 신호 동시 확인' };
      if (liveMember) return { key: 'new', label: '장중 신규 포착', detail: '사전 후보에는 없던 장중 신호' };
      return { key: 'wait', label: '장중 신호 대기', detail: '사전 후보 · 아직 장중 신호 없음' };
    }
    if (broken) return { key: 'broken', label: '가격 이탈', detail: '현재가 ' + price.toLocaleString('ko-KR') + ' < 무효화 가격 ' + level.toLocaleString('ko-KR') + ' (가격 점검, 엔진 재판정 아님)' };
    if (level != null && fresh) return { key: 'hold', label: '가격 유지', detail: '현재가가 무효화 가격 위 (가격 점검, 엔진 재판정 아님)' };
    return { key: 'wait', noLevel: level == null, label: level != null ? '시세 미수신' : '기준 가격 미확인', detail: '장중 판정을 지원하지 않는 검색기 · 일봉 확정 후보' };
  }

  function annotate() {
    if (!state.host || state.switching || !T()) return;
    var menuCounts = T().counts();
    if (openFirstWithRows(T().state().tab, menuCounts)) return;
    renderMenu(T().state().tab, menuCounts);
    renderRule();
    var st = T().state(), tab = st.tab, rows = T().rows(), live = T().live(), sel = selection();
    var wantMode = LIVE_TABS[tab] ? 'intraday' : 'pre';                    // 사전/장중은 검색기가 정한다: 장중 재판정이 있는 검색기만 장중 스캔, 나머지는 사전(일봉 확정) 스캔.
    if (wantMode !== state.mode) { setMode(wantMode, true); return; }
    var priceLive = !!PRICE_LIVE_TABS[tab];
    if (priceLive !== !!state.priceLive) { state.priceLive = priceLive; syncTimer(); }
    var supported = !!LIVE_TABS[tab], intradayUnsupported = state.mode === 'intraday' && !supported;
    var list = state.host.querySelector('#psList'), notice = state.host.querySelector('#stNotice'), summary = state.host.querySelector('#stSummary');
    list.classList.toggle('st-hidden-list', intradayUnsupported);
    var note = state.host.querySelector('#stModeNote');
    if (state.mode === 'pre') note.textContent = (sel ? shortDate(sel.dataDate) + ' 일봉 기준' : st.scanSettled ? '일봉 기준일 미확인' : '일봉 기준일 확인 중') + (st.tab === 'themeRotation' || st.tab === 'eveningDip' ? ' · 거래일 15:35쯤 갱신' : ' · 평일 20:10 이후 갱신') + (priceLive ? ' · 장중에는 윗선을 막 넘은 종목을 30초마다 찾아 넣습니다' : '');
    else if (supported) note.textContent = '실시간 검색: 9Pay A/B 신호와 장중 거래량 급증 감시(30초 갱신). 신호가 없는 사전 후보는 대기로 표시합니다.' + providerNote(live);
    else note.textContent = '이 검색기는 일봉 확정 판정만 지원해 장중 실시간 검색으로 표시하지 않습니다.';
    notice.hidden = !intradayUnsupported;
    if (intradayUnsupported) notice.innerHTML = '<strong>장중 스캔 미지원 검색기</strong><p>기존 엔진에는 이 검색기의 장중 재판정이 없습니다. 후보는 <button type="button" class="st-link" data-st-mode="pre">사전 스캔</button>에서 확인하세요. 일부 종목의 가격 점검만 사전 스캔 목록에 표시됩니다.</p>';
    var order = priceLive ? { new: 0, wait: 1, met: 2, hold: 3, broken: 4 } : { new: 0, met: 1, broken: 2, hold: 3, wait: 4 }, counts = { new: 0, met: 0, broken: 0, hold: 0, wait: 0 }, parent = null, noLevel = 0, prime = 0;
    var byCode = {};
    rows.forEach(function (r) { byCode[r.code] = r; });
    if (state.selected && !byCode[state.selected]) {       // 검색기·구간을 바꿔 선택 종목이 목록에서 빠지면 오른쪽·가운데 칸도 비운다(남은 종목 정보가 새 목록의 것으로 보이지 않게).
      state.selected = null;
      state.host.querySelector('#stEvidence').innerHTML = state.host.querySelector('#stStockHead').innerHTML = '';
      clearEvening();
      state.host.querySelector('#order-book').hidden = true;
      state.host.querySelector('.st-mid > .st-col-title').textContent = '호가 · 최근 체결';
      var be = state.host.querySelector('#stBookEmpty');
      be.hidden = false;
      be.textContent = '목록에서 종목을 선택하면 호가창과 최근 체결이 표시됩니다.';
    }
    var cards = Array.prototype.slice.call(list.querySelectorAll('.ps-pick[data-code]'));
    cards.forEach(function (card, index) {
      var r = byCode[card.getAttribute('data-code')];
      var old = card.querySelector('.st-state');
      if (old) old.remove();
      if (!r) return;
      var cls = classify(r, tab);
      if (r.channel) {                                        // 2027-01-01 사용자 지시: 윗선을 넘은 종목만 보인다. 넘기 전 종목은 장중에 넘었을 때만 꺼낸다.
        card.hidden = r.channel.state === 'wait' && cls.key !== 'new';
        if (!card.hidden && (r.channel.prime || cls.label.indexOf('일품') === 0)) { prime += 1; card.setAttribute('data-st-prime', ''); } else card.removeAttribute('data-st-prime');
      }
      counts[cls.key] += 1;
      card.setAttribute('data-st-state', cls.key);
      decorateCard(card, r, index);
      var when = kst(r.scannedAt || r.date);
      var baseDay = (sel && sel.dataDate) || String(r.date || '').slice(0, 10) || '미확인';
      var box = document.createElement('div');
      box.className = 'st-state';
      // 2026-11-27 가독성: 목록 카드는 한 줄 요약(월/일 시:분)으로 줄이고 전체 시각은 title에 둔다.
      // 2026-12-24: 점검할 기준 가격이 없는 검색기는 '미확인' 칩 대신 아무것도 적지 않는다(포착 시각·기준일은 근거 칸에 있다).
      var fullStamp = '포착 ' + (when || '시각 미확인') + ' · 기준일 ' + baseDay;
      box.innerHTML = cls.noLevel ? '' : '<span class="st-chip st-chip--' + cls.key + '" title="' + esc(cls.detail) + '">' + esc(cls.label) + '</span>'
        + '<span class="st-stamp" title="' + esc(fullStamp) + '">포착 ' + esc(shortDate(when || '시각 미확인')) + ' · 기준 ' + esc(shortDate(baseDay)) + '</span>';
      var head = card.querySelector('.ps-pick-head');
      var oldBadge = head && head.querySelector('.ps-state-badge');                       // '수동 점검 필요' 등은 상태 줄로 복제해 이름 줄을 짧게 둔다(원본은 CSS로만 숨김).
      if (oldBadge) { var copy = oldBadge.cloneNode(true); copy.classList.add('st-badge-copy'); box.insertBefore(copy, box.children[1] || null); }
      if (cls.noLevel) noLevel += 1;
      if (head && box.firstChild) head.insertAdjacentElement('afterend', box);
      parent = card.parentNode;
    });
    var shown = cards.filter(function (c) { return !c.hidden; });
    if (priceLive) {                                          // 장중에 새로 넘은 종목까지 목록 제목과 메뉴 숫자에 넣는다.
      var title = list.querySelector('h3'), none = list.querySelector('.ps-state-empty');
      if (title) title.textContent = '매수후보 ' + shown.length;
      if (none) none.hidden = shown.length > 0;
      if (menuCounts && counts.new) { menuCounts[tab] = shown.length; renderMenu(tab, menuCounts); }
    }
    if ((state.mode === 'intraday' && supported || priceLive) && parent) {                            // 장중 신규·충족·이탈 순으로 앞에 둔다(안정 정렬).
      cards.map(function (c, i) { return { c: c, i: i, k: order[c.getAttribute('data-st-state')] == null ? 9 : order[c.getAttribute('data-st-state')] }; })
        .sort(function (a, b) { return a.k - b.k || (b.c.hasAttribute('data-st-prime') ? 1 : 0) - (a.c.hasAttribute('data-st-prime') ? 1 : 0) || a.i - b.i; })
        .forEach(function (x) { parent.appendChild(x.c); });
    }
    summary.innerHTML = cards.length ? (priceLive ? '일품 <b>' + prime + '</b> · 직전 거래일 돌파 <b>' + (shown.length - counts.new) + '</b> · 장중 돌파 중 <b>' + counts.new + '</b>'
      : supported
      ? '장중 신규 <b>' + counts.new + '</b> · 장중 충족 <b>' + counts.met + '</b> · 조건 이탈 <b>' + counts.broken + '</b> · 신호 대기 <b>' + counts.wait + '</b>'
      : '후보 <b>' + cards.length + '</b> · 가격 이탈 <b>' + counts.broken + '</b> · 가격 유지 <b>' + counts.hold + '</b>' + (counts.wait ? ' · 시세·기준 미확인 <b>' + counts.wait + '</b>' : '')) : '';
    summary.hidden = intradayUnsupported || !shown.length || !priceLive && noLevel === cards.length;
    var legend = state.host.querySelector('#stLegendBody');
    if (legend) legend.innerHTML = legendHtml(supported, tab);
    if (state.selected) { var sc = list.querySelector('.ps-pick[data-code="' + state.selected + '"]'); list.querySelectorAll('.is-selected').forEach(function (c) { c.classList.remove('is-selected'); c.removeAttribute('aria-current'); }); if (sc) { sc.classList.add('is-selected'); sc.setAttribute('aria-current', 'true'); } }
    list.querySelectorAll('.ps-pick[data-code]').forEach(function (c) { c.tabIndex = 0; });
    state.host.querySelector('.st-right').classList.toggle('has-stock', !!state.selected);
    if (shown.length) openFirstRow();
  }
  function shortDate(s) { return String(s).replace(/\b20\d{2}-(\d{2})-(\d{2})/g, function (m, a, b) { return Number(a) + '/' + Number(b); }).replace(/\s*KST/, ''); }
  // 2026-12-04 사용자 질문("장중 신호 대기·가격 유지·기준 가격 미확인은 뭘 의미?"): 목록 칩의 뜻을 classify()와 같은 기준으로 풀어 쓴다.
  function legendHtml(live, tab) {
    var rows = PRICE_LIVE_TABS[tab] ? [
      ['일품 돌파', '윗선(파란 추세선)을 넘은 종목 가운데 봉 몸통의 절반 이상이 윗선 위에 있는 종목'],
      ['윗선 돌파', '종가는 윗선을 넘었지만 윗선 위로 나온 몸통이 절반이 안 되는 종목'],
      ['장중 돌파 중', '오늘 장중에 윗선을 넘은 종목. 마감 전이라 되밀리면 밤 스캔에서 빠집니다.']
    ] : live ? [
      ['장중 신규 포착', '어제 일봉 후보에는 없었는데 오늘 장중 신호(9Pay A/B · 거래량 급증)가 새로 뜬 종목'],
      ['장중 조건 충족', '어제 일봉 후보이면서 오늘 장중 신호도 함께 뜬 종목'],
      ['조건 이탈', '현재가가 \'틀렸다고 볼 가격\'(무효화 가격) 아래로 내려간 종목'],
      ['장중 신호 대기', '어제 일봉 후보지만 오늘 장중 신호가 아직 안 뜬 종목']
    ] : [
      ['가격 유지', '현재가가 \'틀렸다고 볼 가격\'(무효화 가격) 위에 있는 후보. 가격만 본 점검이고 검색기가 다시 판정한 것은 아닙니다.'],
      ['가격 이탈', '현재가가 무효화 가격 아래로 내려간 후보. 일봉 조건이 깨졌을 수 있어 차트 확인이 먼저입니다.'],
      ['시세 미수신', '무효화 가격은 있는데 현재가가 2분 넘게 들어오지 않아 점검을 못 한 후보'],
      ['기준 가격 미확인', '이 후보에 무효화 가격이 저장돼 있지 않아 가격 점검을 할 수 없는 후보(장중 판정을 지원하지 않는 검색기)']
    ];
    return rows.map(function (r) { return '<div><dt>' + esc(r[0]) + '</dt><dd>' + esc(r[1]) + '</dd></div>'; }).join('')
      + '<div><dt>포착 · 기준</dt><dd>포착은 검색기가 종목을 잡은 시각, 기준은 판정에 쓴 일봉 날짜입니다.</dd></div>';
  }
  function providerNote(live) {
    var out = [];
    if (live.ninepay.error) out.push('9Pay 상태 오류');
    else if (!live.ninepay.running) out.push('9Pay 감시 중단');
    else if (!live.ninepay.active) out.push('9Pay 장외 대기');
    if (live.surge.error) out.push('거래량 급증 조회 실패');
    else if (!live.surge.active) out.push('거래량 급증 장외');
    return out.length ? ' · ' + out.join(' · ') : '';
  }

  /* ───────── 종목 선택: 호가·차트·근거를 한 번에 바꾼다(페이지 이동 없음) ───────── */
  function onSelect(detail) {
    if (!state.host || !detail.code) return;
    state.selected = String(detail.code);
    var row = T().rows().filter(function (r) { return r.code === state.selected; })[0] || { code: state.selected, name: detail.name || '', members: [], lines: [], reasons: [] };
    renderEvidence(row, detail);
    renderEvening(row, detail.tab || T().state().tab);
    showBook(row);
    annotate();
    if (isNarrow() && !state.picking) setPane(state.wantPane || 'chart');
    state.wantPane = '';
  }
  function renderEvidence(row, detail) {
    var cls = classify(row, detail.tab || T().state().tab), sel = selection();
    var level = row.invalidation > 0 ? row.invalidation : row.support;
    var src = (row.keys || []).map(sourceName).filter(function (v, i, a) { return v && a.indexOf(v) === i; }).join(' · ');
    var lines = (row.lines || []).concat(row.reasons || []).filter(function (v, i, a) { return v && a.indexOf(v) === i; }).slice(0, 5);
    var won = function (v) { return esc(v.toLocaleString('ko-KR')) + '원'; }, x = row.levels, gate = T().rule().gate;
    state.host.querySelector('#stStockHead').innerHTML = '<div class="st-ev-head"><b>' + esc(row.name || row.code) + '</b><small>' + esc(row.code) + '</small>'
      + '<small>일봉</small>' + (cls.noLevel ? '' : '<span class="st-chip st-chip--' + cls.key + '">' + esc(cls.label) + '</span>')
      + '<a class="st-link" href="/page/stock?view=analysis&code=' + encodeURIComponent(row.code) + '&name=' + encodeURIComponent(row.name || '') + '">종목분석 →</a></div>';
    state.host.querySelector('#stEvidence').innerHTML = '<h4 class="st-ev-title">포착 근거</h4><dl class="st-ev-grid">'
      + cell('포착 시각', esc(kst(row.scannedAt || row.date) || '시각 미확인'))
      + cell('데이터 기준일', esc((sel && sel.dataDate) || String(row.date || '').slice(0, 10) || '미확인'))
      + cell('검색기', esc(src || '미확인'))
      + (gate && gate.until ? cell('매수 시간', gate.open ? '오늘 저녁 ' + gate.until + '까지' : '지남') : gate ? cell('시장 참고', (gate.market ? (gate.known ? 'KOSPI 60일선 ' + ((gate.down ? !gate.open : gate.open) ? '위' : '아래') : 'KOSPI 60일선 미확인') : (gate.count == null ? '종목 수 미확인' : gate.count + '종목') + ' / 기준 ' + gate.min + '종목')) : '')
      + (x && x.buy ? cell('저녁에 걸 가격', won(x.buy) + ' · 종가 ' + x.buyPct + '%') : '')
      + (x && x.support ? cell('지지선', won(x.stop) + ' · 종가가 아래면 매도') : x && x.floor ? cell('바닥선', won(x.stop) + ' · 종가가 아래면 매도<br>+' + x.trailArm + '% 넘으면 고점 -' + x.trailPct + '%에 매도') : x && x.nextOpen ? cell('손절 · 매도', '손절 없음 · 다음 날 09:00 시가 매도') : x ? cell('예상 손절 · 익절', won(x.stop) + ' · ' + (x.take ? won(x.take) : '최고가 -' + x.trailPct + '%') + (x.after ? '<br>' + esc(x.after) : '')) : row.hasPlan ? '' : cell('틀렸다고 볼 가격', level > 0 ? won(level) : '미확인'))
      + '</dl><ul class="st-ev-lines">' + (lines.length ? lines.map(function (t) { return '<li>' + esc(t) + '</li>'; }).join('') : '<li>저장된 선정 이유가 없습니다.</li>') + '</ul>'
      + '<p class="st-ev-note">' + (x && x.support ? '지지선은 최근 20일 저점보다 1% 아래 가격입니다. 저점이 높아지면 함께 올라가고 내려가지는 않습니다' : x && x.floor && (detail.tab || T().state().tab) === 'summitRest' ? '바닥선은 신호일까지 20거래일의 가장 낮은 가격입니다. 대기 종목은 거래가 붙은 날의 값으로 다시 정해집니다' : x && x.floor && row.channel ? '바닥선은 다진 구간(신호일까지 11거래일)의 가장 낮은 가격입니다. 장중에 막 넘은 종목은 마감 뒤 그날 값으로 다시 정해집니다' : x && x.floor ? '바닥선은 좁아지는 동안의 저점들을 이은 선의 신호일 가격이며 그대로 둡니다' : x ? '예상 가격은 기준일 종가' + (x.buy ? '에서 ' + (-x.buyPct) + '% 낮은 매수가' : '') + (x.nextOpen ? '로 계산했습니다' : '로 계산했습니다. 실제로는 산 가격에 비율을 적용하세요') : row.hasPlan ? '손절·익절 비율은 실제 산 가격에 적용합니다' : esc(cls.detail)) + '. 검색 결과는 후보이며 주문 신호가 아닙니다.</p>';
  }
  /* ───────── 저녁 검색기: 그날 분봉과 지정가 ─────────
   * 2026-12-31 사용자 지적("어디가 눌림인지 모르겠어, 일봉차트라서 그런가"): 저녁 눌림은 하루 안의 움직임이라 일봉에는 보이지 않는다.
   * 분봉은 기존 /ohlc-minute(KRX), 체결 여부는 서버 기록(eveningTrack, KRX+NXT 합산)만 쓴다. 화면이 체결을 따로 판정하지 않는다. */
  function clearEvening() {
    var box = state.host && state.host.querySelector('#stEvening');
    state.eveningSeq = (state.eveningSeq || 0) + 1;
    if (state.eveningChart) { try { state.eveningChart.remove(); } catch (e) { /* 이미 지워진 화면 */ } state.eveningChart = null; }
    if (box) { box.hidden = true; box.innerHTML = ''; }
    return box;
  }
  function eveningTrack(tab, code, date) {
    var s = T().state().scanData, t = s && s.eveningTrack && s.eveningTrack[tab];
    return (t && t.recent || []).filter(function (r) { return String(r.code) === String(code) && r.date === date; })[0] || null;
  }
  function eveningBars(rows, date) {
    return (rows || []).filter(function (r) { return r && r.date === date && r.time >= '09:00' && r.time < '20:00' && num(r.low) > 0; })
      .map(function (r) { return { date: Date.parse(r.date + 'T' + r.time + ':00Z') / 1000, time: r.time, open: r.open, high: r.high, low: r.low, close: r.close }; });
  }
  function eveningStatus(track, limit) {
    var won = function (v) { return Number(v).toLocaleString('ko-KR') + '원'; }, at = track && track.buyTime ? String(track.buyTime).replace(/^(\d{2})(\d{2})$/, '$1:$2') : '';
    if (track && track.buy) return '저녁 ' + at + '에 ' + won(track.buy) + ' 체결' + (track.state === 'closed' && num(track.pct) != null ? ' · 결과 ' + fmtPct(track.pct, 2, true) : '');
    if (track && track.state === 'unfilled') return won(limit) + '까지 내려오지 않아 미체결 · 사지 않은 종목입니다';
    if (track && track.state === 'unknown') return '체결 확인 불가' + (track.reason ? ' · ' + track.reason : '');
    return won(limit) + '에 걸고 기다리는 종목 · 체결 여부는 20:05 이후 확인됩니다';
  }
  function renderEvening(row, tab) {
    var box = clearEvening(), seq = state.eveningSeq, date = String(row.date || '').slice(0, 10), x = row.levels;
    if (!box || (tab !== 'themeRotation' && tab !== 'eveningDip') || !x || !x.buy || !date) return;
    var track = eveningTrack(tab, row.code, date), limit = track && num(track.limit) || x.buy, day = shortDate(date);
    box.hidden = false;
    box.innerHTML = '<h4 class="st-ev-title">' + esc(day) + ' 5분봉 · 저녁 지정가</h4><p class="st-evening-state">' + esc(eveningStatus(track, limit)) + '</p>'
      + '<div class="st-evening-chart" role="img" aria-label="' + esc(day + ' 5분봉과 지정가 ' + limit.toLocaleString('ko-KR') + '원') + '"></div>'
      + '<p class="st-ev-note">눌림은 15:40~20:00에 점선까지 내려오는 움직임입니다. 분봉은 KRX, 체결 여부는 KRX와 NXT를 합쳐 확인합니다.</p>';
    var chartBox = box.querySelector('.st-evening-chart');
    Promise.all([global.PatternScan.fetchJson('https://goodbyestar.cloud/ohlc-minute/' + encodeURIComponent(row.code) + '?tic_scope=5'), global.NineUI.loadChartLibrary(), global.PatternScan.loadChartCore()]).then(function (got) {
      if (seq !== state.eveningSeq || !chartBox.isConnected) return;
      var bars = eveningBars(got[0] && got[0].data ? got[0].data : got[0], date);
      if (!bars.length) throw new Error('분봉 없음');
      drawEvening(chartBox, bars, got[1], { limit: limit, close: track && num(track.close) || row.price, track: track });
    }).catch(function () {
      if (seq === state.eveningSeq && chartBox.isConnected) { chartBox.classList.add('is-empty'); chartBox.textContent = '그날 분봉을 받지 못했습니다. 지정가와 체결 여부만 확인하세요.'; }
    });
  }
  function drawEvening(host, bars, LWC, info) {
    var ui = global.NineUI, chart = LWC.createChart(host, { autoSize: true, height: 240, localization: { priceFormatter: function (v) { return Math.round(v).toLocaleString('ko-KR'); } }, timeScale: { timeVisible: true, secondsVisible: false } });
    state.eveningChart = chart;
    ui.onChartColors(chart, function () {
      var line = ui.chartTone('line');
      chart.applyOptions({ layout: { background: { color: 'transparent' }, textColor: ui.chartTone('sub'), attributionLogo: false }, grid: { vertLines: { color: line }, horzLines: { color: line } }, rightPriceScale: { borderColor: line }, timeScale: { borderColor: line } });
    });
    var series = global.NineChartCore.addCandles(chart, LWC, bars);
    // 지정가가 그날 가격 범위 밖이어도 점선이 화면에 들어오게 한다.
    series.applyOptions({ lastValueVisible: false, priceLineVisible: false, autoscaleInfoProvider: function (base) { var r = base(); if (r && r.priceRange) r.priceRange.minValue = Math.min(r.priceRange.minValue, info.limit * .995); return r; } });
    var level = function (price, key, title, style) {
      if (!(price > 0)) return;
      var line = series.createPriceLine({ price: price, color: ui.chartTone(key), lineWidth: 1, lineStyle: style, axisLabelVisible: true, title: title });
      ui.onChartColors(chart, function () { line.applyOptions({ color: ui.chartTone(key) }); });
    };
    level(info.close, 'sub', '종가', LWC.LineStyle.Dotted);
    level(info.limit, 'up', '지정가', LWC.LineStyle.Dashed);
    var marks = [], evening = bars.filter(function (b) { return b.time >= '15:40'; })[0], at = info.track && info.track.buy && info.track.buyTime;
    if (evening) marks.push({ time: evening.date, position: 'aboveBar', shape: 'circle', tone: 'sub', text: '저녁 시작' });
    if (at) {
      var hhmm = String(at).replace(/^(\d{2})(\d{2})$/, '$1:$2'), hit = bars.filter(function (b) { return b.time <= hhmm; }).pop();
      if (hit) marks.push({ time: hit.date, position: 'belowBar', shape: 'arrowUp', tone: 'up', text: '체결' });
    }
    if (marks.length && LWC.createSeriesMarkers) {
      var drawn = LWC.createSeriesMarkers(series, []);
      ui.onChartColors(chart, function () { drawn.setMarkers(marks.map(function (m) { return { time: m.time, position: m.position, shape: m.shape, color: ui.chartTone(m.tone), text: m.text }; })); });
    }
    chart.timeScale().setVisibleLogicalRange({ from: -2, to: bars.length + Math.round(bars.length * .22) });   // 오른쪽을 비워 늦은 저녁 체결이 가격 이름표에 가리지 않게 한다.
  }
  function sourceName(key) {
    if (key === 'ninepayLive') return '9Pay 장중 A/B';
    if (key === 'volumeBreakout') return '장중 거래량 급증';
    if (String(key).indexOf('shape:') === 0) return '일봉 모양 선정';
    if (String(key).indexOf('edge:') === 0) return '연구 태그 ' + String(key).slice(5);
    return String(key);
  }
  function ensureOrderBook() {
    if (state.bookReady) return state.bookReady;
    state.bookReady = new Promise(function (resolve, reject) {
      if (!document.querySelector('link[data-st-order-book]')) {
        var link = document.createElement('link');
        link.rel = 'stylesheet'; link.href = BASE + 'css/order-book.css?v=20261224-merged'; link.setAttribute('data-st-order-book', '1');
        document.head.appendChild(link);
      }
      function mount() { try { global.OrderBook.init('#order-book', { hideSearch: true, merged: true }); resolve(global.OrderBook); } catch (e) { reject(e); } }
      if (global.OrderBook) return mount();
      var script = document.createElement('script');
      script.src = BASE + 'js/order-book.js?v=20261224-merged'; script.async = true;
      script.onload = function () { global.OrderBook ? mount() : reject(new Error('order-book')); };
      script.onerror = function () { reject(new Error('order-book load')); };
      document.head.appendChild(script);
    });
    state.bookReady.catch(function () { state.bookReady = null; });
    return state.bookReady;
  }
  // 2026-12-26 사용자 기준: 자동매매 검색기는 정해진 규칙이 사고팔고, 일반검색기는 사용자가 매수가·손절가·익절가를 직접 넣는다.
  // 기존 주문 입력 화면(차트 화면 [매수]와 같은 주소)을 여는 링크일 뿐이며 이 화면은 주문을 보내지 않는다.
  function addOrderLink(row) {
    if (state.view !== 'general' || !/^\d{6}$/.test(String(row.code))) return;
    var link = document.createElement('a');
    link.className = 'ss-order-link is-buy st-order-link'; link.target = '_blank'; link.rel = 'noopener'; link.textContent = '매수 입력';
    link.title = '매수가·손절가·익절가를 직접 입력하는 주문 화면을 엽니다';
    link.href = '/page/admin?view=account&order=buy&code=' + encodeURIComponent(row.code) + '&name=' + encodeURIComponent(row.name || row.code);
    link.addEventListener('click', function (e) {   // 차트 화면 [매수]와 같은 작은 창. 막히면 새 탭으로 연다.
      var w = window.open(link.href, 'ninepay-order', 'popup,width=560,height=820');
      if (w) { e.preventDefault(); try { w.focus(); } catch (x) { /* */ } }
    });
    state.host.querySelector('.st-mid > .st-col-title').appendChild(link);
  }
  function showBook(row) {
    var box = state.host.querySelector('#order-book'), empty = state.host.querySelector('#stBookEmpty');
    ensureOrderBook().then(function (book) {
      box.hidden = false; empty.hidden = true;
      state.host.querySelector('.st-mid > .st-col-title').textContent = (row.name || row.code) + ' 호가 · 체결';   // 호가창 안의 종목 머리글을 대신한다(모바일은 이 칸만 보인다).
      addOrderLink(row);
      book.select(box, row.code, row.name || row.code);
    }).catch(function () { empty.hidden = false; empty.textContent = '호가창을 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.'; });
  }

  /* ───────── 자동매매 검색기 ───────── */
  function strategies() { return (global.SCANNER_VALIDATION && global.SCANNER_VALIDATION.strategies) || []; }
  function monitorOf(strategy) {
    var m = selection() && selection().monitor, entry = m && m.scanners && m.scanners[strategy.monitorKey];
    var all = entry && entry.all, rule = all && all.rules && all.rules['exit-v2'];
    if (!entry || entry.status === 'error' || !all || !rule) return null;
    var up = entry.kospiAbove60 && entry.kospiAbove60.rules && entry.kospiAbove60.rules['exit-v2'];
    return { signals: all.signals, since: all.since, all: rule, kospi: up || null, kospiSignals: entry.kospiAbove60 && entry.kospiAbove60.signals };
  }
  function meets(rule, req) { return !!rule && num(rule.closed) >= req.minClosed && num(rule.pf) >= req.minPf && num(rule.avgPct) >= req.minAvgPct; }
  function promotion(strategy) {
    var req = global.SCANNER_VALIDATION.promotionRule, mon = monitorOf(strategy);
    if (strategy.adopted) return { key: 'adopted', text: strategy.adoptedText || '채택됨 · 5년 검증(검증·시험 PF 3.49 / 3.27)과 60일선 매도 규칙을 통과해 사용자 승인으로 채택', basis: '실계좌 주문은 자동매매 화면의 주문 스위치가 따로 결정합니다.' };
    if (!mon) return { key: 'hold', text: '판단 보류 · 일봉 모의 추적 기록을 수신하지 못함(미집계)', basis: '승격 요건: 끝난 매매 ' + req.minClosed + '건 이상 · PF ' + req.minPf + ' 이상 · 1건 평균 +' + req.minAvgPct + '% 이상(' + req.rule + ', 전체 또는 KOSPI 60일선 위).' };
    var ok = meets(mon.all, req) || meets(mon.kospi, req);
    var best = mon.all;
    return ok ? { key: 'review', text: '승격 검토 요건 충족 · 사용자 승인 전에는 켜지 않음', basis: '끝난 ' + fmtInt(best.closed) + '건 · PF ' + (best.pf == null ? '미집계' : best.pf) + ' · 평균 ' + fmtPct(best.avgPct, 2, true) + '. 요건을 넘어도 자동 승격하지 않습니다.' }
      : { key: 'pending', text: '요건 미충족 · 승격 대기', basis: '끝난 매매 ' + fmtInt(best.closed) + '/' + req.minClosed + '건 · PF ' + (best.pf == null ? '미집계' : best.pf) + '/' + req.minPf + ' · 1건 평균 ' + fmtPct(best.avgPct, 2, true) + '/+' + req.minAvgPct + '%'
        + (strategy.backtest && strategy.backtest.note ? ' · 5년 백테스트: ' + strategy.backtest.note : '') };
  }
  global.ScannerTerminal = { start: start, classify: classify, promotion: promotion, eveningBars: eveningBars, eveningStatus: eveningStatus, _state: state };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})(window);
