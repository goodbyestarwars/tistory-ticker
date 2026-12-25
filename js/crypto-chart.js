/* 가상자산을 주식 차트 화면에 여는 어댑터(2026-12-26).
 * 그리기는 전부 공통 주식 차트(StockSearchChart.mount)가 맡고, 여기서는 빗썸 공개 캔들을 받아 봉으로 바꾸고
 * 머리말(이름·현재가)과 5초 현재가만 담당한다. 업비트는 브라우저 조회가 약 10초에 한 번으로 묶여 쓰지 않는다.
 */
(function (global) {
  'use strict';
  if (global.NineCryptoChart) return;
  var API = 'https://api.bithumb.com/v1/';
  var NAMES = { BTC:'비트코인', ETH:'이더리움', USDT:'테더' };
  var DAY_PAGES = 10, MINUTE_PAGES = 4, PAGE = 200, KST_MS = 9 * 3600000;   // 일봉 2,000개(5년 버튼까지), 분봉 800개
  var gen = 0, poll = null;

  function get(path) { return global.NineHttp.json(API + path, {timeoutMs:8000}); }
  // 차트 축은 시각을 UTC로 그리므로 분봉은 KST 벽시계 값을 UTC처럼 담고, 일봉은 KST 날짜 문자열을 쓴다.
  function toBars(rows, daily) {
    if (!Array.isArray(rows)) throw new Error('캔들 형식 오류');
    var seen = {};
    rows.forEach(function (row) {
      var kst = String(row.candle_date_time_kst || '');
      if (!/^\d{4}-\d{2}-\d{2}T\d\d:\d\d:\d\d$/.test(kst)) return;
      var open = Number(row.opening_price), high = Number(row.high_price), low = Number(row.low_price), close = Number(row.trade_price);
      if (!(open > 0 && high > 0 && low > 0 && close > 0)) return;
      seen[kst] = {date: daily ? kst.slice(0, 10) : Date.parse(kst + 'Z') / 1000, open:open, high:high, low:low, close:close,
        volume:Math.max(0, Number(row.candle_acc_trade_volume) || 0)};
    });
    return Object.keys(seen).sort().map(function (key) { return seen[key]; });
  }
  // 쪽마다 시작 시각을 정해 함께 받는다. 과거 쪽이 실패하면 거기서 끊어 중간에 구멍이 난 차트를 만들지 않는다.
  function candles(symbol, scope) {
    var daily = !scope, path = daily ? 'days' : 'minutes/' + scope, stepMs = (daily ? 1440 : Number(scope)) * 60000 * PAGE, now = Date.now();
    var jobs = [];
    for (var i = 0; i < (daily ? DAY_PAGES : MINUTE_PAGES); i++) {
      jobs.push(get('candles/' + path + '?market=KRW-' + encodeURIComponent(symbol) + '&count=' + PAGE
        + (i ? '&to=' + new Date(now + KST_MS - i * stepMs).toISOString().slice(0, 19) : '')).catch(function (error) { return {error:error}; }));
    }
    return Promise.all(jobs).then(function (pages) {
      if (pages[0].error) throw pages[0].error;
      var rows = [];
      for (var p = 0; p < pages.length && Array.isArray(pages[p]); p++) rows = rows.concat(pages[p]);
      return toBars(rows, daily);
    });
  }
  function priceText(value) {
    return Number(value).toLocaleString('ko-KR', {maximumFractionDigits:digitsOf(Number(value))});
  }
  function digitsOf(price) {
    price = Math.abs(price);
    return price >= 1000 ? 0 : price >= 100 ? 1 : price >= 1 ? 2 : price > 0 ? Math.min(8, 3 - Math.floor(Math.log10(price))) : 0;
  }
  function escapeText(value) { return String(value).replace(/[&<>"']/g, function (c) { return '&#' + c.charCodeAt(0) + ';'; }); }
  function kstDay() { return new Date(Date.now() + KST_MS).toISOString().slice(0, 10); }

  function startQuotes(host, symbol, name, id) {
    var busy = false, code = 'CRYPTO:' + symbol, day = kstDay();
    function tick() {
      if (id !== gen) return;
      if (!document.body.contains(host)) { hide(host); return; }
      if (busy || document.hidden) return;
      if (kstDay() !== day) { mount(host, symbol, {name:name}); return; }   // 자정이 지나면 새 일봉부터 다시 받는다
      busy = true;
      get('ticker?markets=KRW-' + encodeURIComponent(symbol)).then(function (rows) {
        if (id !== gen) return;
        var row = rows && rows[0], price = row && Number(row.trade_price);
        if (!(price > 0)) throw new Error('시세 형식 오류');
        var rate = row.signed_change_rate == null ? NaN : Number(row.signed_change_rate) * 100;
        var priceNode = host.querySelector('[data-crypto-price]'), rateNode = host.querySelector('[data-crypto-change]');
        if (priceNode) priceNode.textContent = priceText(price) + '원';
        if (rateNode) {
          rateNode.textContent = isFinite(rate) ? (rate > 0 ? '+' : '') + rate.toFixed(2) + '%' : '';
          rateNode.className = 'nine-crypto-change' + (rate > 0 ? ' is-up' : rate < 0 ? ' is-down' : '');
        }
        status(host, '');
        global.StockSearchChart.updateQuote(code, {price:price, changeRate:isFinite(rate) ? rate : null});
      }).catch(function () { if (id === gen) status(host, '시세 갱신 지연 · 마지막으로 받은 가격'); }).then(function () { busy = false; });
    }
    poll = setInterval(tick, 5000);
    tick();
  }
  function status(host, text) { var node = host.querySelector('[data-crypto-status]'); if (node) node.textContent = text; }
  function stop() { gen++; if (poll) { clearInterval(poll); poll = null; } }
  function koreanName(symbol, name) {
    if (name || NAMES[symbol]) return Promise.resolve(name || NAMES[symbol]);
    return get('market/all').then(function (rows) {
      var row = (rows || []).filter(function (item) { return item.market === 'KRW-' + symbol; })[0];
      return row && row.korean_name || symbol;
    }).catch(function () { return symbol; });
  }
  function mount(host, symbol, opts) {
    if (!host || !/^[A-Z0-9]{1,15}$/.test(String(symbol || ''))) return Promise.resolve();
    stop();
    var id = gen;
    host.hidden = false;
    host.innerHTML = '<div class="nine-crypto-header"><h3><span data-crypto-name>' + escapeText(opts && opts.name || NAMES[symbol] || symbol) + '</span> <small>' + escapeText(symbol) + ' · 빗썸 원화</small></h3>'
      + '<div class="nine-crypto-quote"><strong data-crypto-price>-</strong><span class="nine-crypto-change" data-crypto-change></span></div></div>'
      + '<p class="nine-crypto-status" data-crypto-status role="status"></p><div data-crypto-chart></div>';
    return koreanName(symbol, opts && opts.name).then(function (name) {
      if (id !== gen) return;
      host.querySelector('[data-crypto-name]').textContent = name;
      startQuotes(host, symbol, name, id);
      return global.StockSearchChart.mount({container:host.querySelector('[data-crypto-chart]'), key:'CRYPTO:' + symbol, name:name,
        legend:'빗썸 원화 시세입니다. 하루는 오전 0시(한국 시각)에 바뀌고 주말에도 거래됩니다.',
        load:function (kind, scope) { return candles(symbol, kind === 'minute' ? scope : null); }})
        .catch(function () { /* 실패 안내는 공통 차트가 그 자리에 표시한다 */ });
    });
  }
  function hide(host) { stop(); if (host) { host.hidden = true; host.innerHTML = ''; } }
  global.NineCryptoChart = {mount:mount, hide:hide, names:NAMES, digitsOf:digitsOf, toBars:toBars, candles:candles};
})(window);
