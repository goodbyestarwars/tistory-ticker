/* 가상자산 전용 시장지표. 토큰 이력은 브라우저 조회/1시간 캐시, VM 수집 추가 없음.
 * 2026-10-12: 카드 격자 대신 js/indicator-board.js 의 '표 + 추이 차트'로 보여 준다(환율 탭과 같은 모양).
 *   표 한 장에서 코인·토큰을 고르면 아래 추이 차트(1개월~5년)와 기간 통계(평균 포함)가 그 지표로 바뀐다.
 *   시세·이력·뉴스를 가져오는 경로는 그대로이고, 52주·6개월 평균은 차트 기간별 '평균'이 직접 계산한다. */
(function (global) {
  'use strict';
  var base = ((typeof NineAsset !== 'undefined' && NineAsset.base) || 'https://goodbyestarwars.github.io/tistory-ticker/');
  var api = 'https://goodbyestar.cloud';
  var root, tools, timer, busy, board, boardJob, newsAt = 0, history = {};
  var cryptoLiveJob = null, liveUnsubscribe = null, cryptoLiveState = 'waiting';
  var COINS = [['BTC', '비트코인'], ['ETH', '이더리움'], ['USDT', '테더']];
  // The indicator page and closed home share the same source, units and request.
  var coinQuoteMemo, publicCoinQuoteMemo;
  function adminQuotes() { return !!(global.NineAccess && global.NineAccess.isAdmin()); }
  function fetchPublicCoinQuotes() {
    var live = global.NineCryptoLive;
    var ticks = live && COINS.map(function (pair) { return live.latest(pair[0]); });
    if (ticks && ticks.every(live.isFresh)) return Promise.resolve(ticks.map(function (tick) {
      return Object.assign({}, tick, {updated_at:new Date(tick.at).toISOString()});
    }));
    if (publicCoinQuoteMemo && (publicCoinQuoteMemo.pending || Date.now() - publicCoinQuoteMemo.at < 30000)) return publicCoinQuoteMemo.promise;
    var memo = { at: Date.now(), pending: true };
    var markets = COINS.map(function (pair) { return 'KRW-' + pair[0]; });
    memo.promise = global.NineHttp.json('https://api.upbit.com/v1/ticker?markets=' + markets.join(','), {timeoutMs:8000})
      .then(function (rows) {
        if (!Array.isArray(rows)) throw new Error('Upbit ticker payload');
        return rows.filter(function (row) {
          return row && markets.indexOf(row.market) !== -1 && Number(row.trade_price) > 0;
        }).map(function (row) {
          return {
            symbol: row.market.slice(4), price: Number(row.trade_price),
            change_rate: Number(row.signed_change_rate) * 100, change: Number(row.signed_change_price),
            high: Number(row.high_price), low: Number(row.low_price),
            updated_at: row.timestamp > 0 ? new Date(row.timestamp).toISOString() : null
          };
        });
      }).catch(function (error) { if (publicCoinQuoteMemo === memo) publicCoinQuoteMemo = null; throw error; })
      .finally(function () { memo.pending = false; });
    publicCoinQuoteMemo = memo;
    return memo.promise;
  }
  function fetchCoinQuotes() {
    if (!adminQuotes()) return fetchPublicCoinQuotes();
    if (coinQuoteMemo && (coinQuoteMemo.pending || Date.now() - coinQuoteMemo.at < 30000)) return coinQuoteMemo.promise;
    var memo = { at: Date.now(), pending: true };
    memo.promise = global.NineHttp.json(api + '/futures?days=365&symbols=BTC,ETH,USDT', {timeoutMs:8000})
      .then(function (out) { if (!Array.isArray(out.data)) throw new Error('coin quote payload'); return out.data; })
      .catch(function (error) { if (coinQuoteMemo === memo) coinQuoteMemo = null; throw error; })
      .finally(function () { memo.pending = false; });
    coinQuoteMemo = memo;
    return memo.promise;
  }
  // 업비트 원화 마켓 전체 시세(2026-12-25, 홈 가상자산 탭). 브라우저에서 업비트 시세 REST는 약 10초에 한 번만 허용되므로
  // 전체를 한 번에 받는다. 같은 순간 업비트 종목명 주소까지 부르면 429가 나서, 한글명만 빗썸 공개 목록에서 받아 하루 보관한다(시세·등락·거래대금은 모두 업비트).
  // 빗썸에 없는 코인은 심볼을 그대로 쓴다. 이름이 실패해도 시세는 보인다.
  var NAMES_KEY = 'tistoryTicker:coinNames:v1', NAMES_TTL = 86400000;
  var krwMarketMemo, coinNamesMemo;
  // 새로고침·여러 탭이 10초 안에 다시 부르면 업비트가 429로 막는다. 마지막 시세를 브라우저에 두고 25초 안이면 그대로 쓴다.
  // 조회가 실패하면 10분 안의 보관값을 error.saved로 넘기고, 화면이 그 시각과 '갱신 지연'을 표시한다.
  var MARKET_KEY = 'tistoryTicker:krwMarket:v1', MARKET_FRESH = 25000, MARKET_KEEP = 600000;
  function savedKrwMarket(maxAge) {
    try {
      var saved = JSON.parse(localStorage.getItem(MARKET_KEY) || 'null'), age = saved ? Date.now() - saved.at : -1;
      return saved && Array.isArray(saved.rows) && saved.rows.length && age >= 0 && age < maxAge ? saved : null;
    } catch (error) { return null; }
  }
  function coinNames() {
    if (coinNamesMemo) return coinNamesMemo;
    var saved = null;
    try { saved = JSON.parse(localStorage.getItem(NAMES_KEY) || 'null'); } catch (error) { saved = null; }
    if (saved && saved.names && Date.now() - saved.at < NAMES_TTL) return (coinNamesMemo = Promise.resolve(saved.names));
    coinNamesMemo = global.NineHttp.json('https://api.bithumb.com/v1/market/all', {timeoutMs:5000}).then(function (rows) {
      if (!Array.isArray(rows)) throw new Error('coin names payload');
      var names = {};
      rows.forEach(function (row) { if (row && row.market && row.korean_name) names[String(row.market).split('-')[1]] = row.korean_name; });
      try { localStorage.setItem(NAMES_KEY, JSON.stringify({at:Date.now(), names:names})); } catch (error) { /* 저장이 막혀도 시세는 보인다. */ }
      return names;
    }).catch(function () { coinNamesMemo = null; return saved && saved.names || {}; });
    return coinNamesMemo;
  }
  function fetchKrwMarket() {
    if (krwMarketMemo && (krwMarketMemo.pending || Date.now() - krwMarketMemo.at < MARKET_FRESH)) return krwMarketMemo.promise;
    var recent = savedKrwMarket(MARKET_FRESH);
    if (recent) return Promise.resolve(recent);
    var memo = { at: Date.now(), pending: true };
    memo.promise = Promise.all([global.NineHttp.json('https://api.upbit.com/v1/ticker/all?quote_currencies=KRW', {timeoutMs:8000}), coinNames()])
      .then(function (out) {
        if (!Array.isArray(out[0])) throw new Error('Upbit market payload');
        var finite = function (value) { return value == null || !isFinite(Number(value)) ? null : Number(value); };
        var rows = out[0].filter(function (row) { return row && /^KRW-/.test(row.market) && Number(row.trade_price) > 0; }).map(function (row) {
          var symbol = row.market.slice(4), rate = finite(row.signed_change_rate);
          return {symbol:symbol, name:out[1][symbol] || symbol, price:Number(row.trade_price), changeRate:rate == null ? null : rate * 100, tradeValue:finite(row.acc_trade_price_24h)};
        });
        if (!rows.length) throw new Error('Upbit market empty');
        var market = {rows:rows, at:Date.now()};
        try { localStorage.setItem(MARKET_KEY, JSON.stringify(market)); } catch (error) { /* 저장이 막혀도 시세는 보인다. */ }
        return market;
      }).catch(function (error) {
        if (krwMarketMemo === memo) krwMarketMemo = null;
        var failure = error instanceof Error ? error : new Error('Upbit market');
        failure.saved = savedKrwMarket(MARKET_KEEP);
        throw failure;
      })
      .finally(function () { memo.pending = false; });
    krwMarketMemo = memo;
    return memo.promise;
  }
  var COIN_DIGITS = { BTC: 0, ETH: 0, USDT: 2 };
  function overlayLiveCoins() {
    var live = global.NineCryptoLive;
    if (!live) return;
    COINS.forEach(function (pair) {
      var symbol = pair[0], tick = live.latest(symbol);
      if (!tick || !live.isFresh(tick)) return;
      coinItems[symbol] = Object.assign({}, coinItems[symbol] || {symbol:symbol,chart:[]}, tick);
    });
  }
  function attachCryptoLive() {
    if (liveUnsubscribe || !global.NineCryptoLive) return;
    liveUnsubscribe = global.NineCryptoLive.subscribe(function (quotes, state) {
      cryptoLiveState = state;
      if (!active()) return;
      overlayLiveCoins();
      renderBoard();
      var note = root.querySelector('.cm-status');
      if (note) note.textContent = state === 'live'
        ? '업비트 WebSocket 실시간 · 전일 등락률 UTC 0시 기준 · 과거 차트 REST 백필'
        : '업비트 실시간 시세 ' + (state === 'connecting' ? '연결 중' : '연결 지연 · 최근 REST 값 확인') + ' · 토큰은 30초 조회';
    });
  }
  function ensureCryptoLive() {
    if (global.NineCryptoLive) { attachCryptoLive(); return Promise.resolve(); }
    if (cryptoLiveJob) return cryptoLiveJob;
    cryptoLiveJob = new Promise(function (resolve, reject) {
      var script = document.createElement('script');
      script.src = base + 'js/crypto-live.js?v=20261115-live-v1';
      script.onload = function () { global.NineCryptoLive ? resolve() : reject(new Error('crypto live missing')); };
      script.onerror = function () { reject(new Error('crypto live load failed')); };
      document.head.appendChild(script);
    }).then(function () { attachCryptoLive(); }, function () { cryptoLiveJob = null; });
    return cryptoLiveJob;
  }
  var coinItems = {}, tokenItems = {}, tokenPairs = [], tokenQuoteAt = '', tokenSource = 'direct', tokenFetchFailed = false;
  var COLUMNS = [
    { label: '현재값', short: '현재' }, { label: '전일 대비', short: '전일' }, { label: '등락률', short: '등락' },
    { label: '고가', short: '고가' }, { label: '저가', short: '저가' }
  ];
  var RANGES = [
    { key: '1m', label: '1개월', days: 31 }, { key: '3m', label: '3개월', days: 92 },
    { key: '1y', label: '1년', days: 366 }, { key: '5y', label: '5년', days: 1830 }
  ];
  function esc(s) { return global.NineUI.escapeHtml(s); }
  function active() { return root && !document.hidden && !root.closest('[hidden]'); }
  var helperJob;
  function helpers(requireListedQuotes) {
    if (global.OvernightMarket && global.OvernightMarket.cryptoTools && (!requireListedQuotes || global.OvernightMarket.cryptoTools.quoteContractVersion >= 1)) return Promise.resolve(global.OvernightMarket);
    if (helperJob) return helperJob;
    helperJob = new Promise(function (resolve, reject) {
      var script = document.createElement('script');
      var timeout = setTimeout(function () { reject(new Error('crypto helper timeout')); },10000);
      script.src = base + 'js/overnight-market.js?v=20261123-public-crypto';
      script.onload = function () { clearTimeout(timeout); global.OvernightMarket && global.OvernightMarket.cryptoTools && global.OvernightMarket.cryptoTools.quoteContractVersion >= 1 ? resolve(global.OvernightMarket) : reject(new Error('crypto helper missing')); };
      script.onerror = function () { clearTimeout(timeout); reject(new Error('crypto helper load')); }; document.head.appendChild(script);
    }).catch(function (error) { helperJob = null; throw error; });
    return helperJob;
  }
  function ensureBoard() {
    if (global.IndicatorBoard) return Promise.resolve();
    if (boardJob) return boardJob;
    if (!document.querySelector('link[href*="/css/indicator-board.css"]')) {
      var link = document.createElement('link');
      link.rel = 'stylesheet';
      link.href = base + 'css/indicator-board.css?v=20261016-no-gross';
      document.head.appendChild(link);
    }
    boardJob = new Promise(function (resolve) {
      var script = document.createElement('script');
      script.src = base + 'js/indicator-board.js?v=20261016-no-gross';
      script.onload = script.onerror = function () { resolve(); };
      document.head.appendChild(script);
    });
    return boardJob;
  }
  // Only completed daily closes count. A short listing never becomes a fabricated 52-week mean.
  function dailyStats(rows, now) {
    var unique = {};
    (rows || []).forEach(function (r) {
      var close = Number(r[4]), end = Number(r[6]), start = Number(r[0]);
      if (!isFinite(start) || !isFinite(end) || end >= now || !isFinite(close) || close <= 0) return;
      unique[new Date(start).toISOString().slice(0, 10)] = close;
    });
    var dates = Object.keys(unique).sort();
    var chart = dates.map(function (date) { return {date:date.replace(/-/g,''), close:unique[date]}; });
    function mean(days) {
      var last = chart.slice(-days);
      // Require an uninterrupted calendar-day series as crypto trades every day.
      var span = last.length ? (Date.parse(dates[dates.length-1]) - Date.parse(dates[dates.length-last.length])) / 86400000 + 1 : 0;
      return last.length === days && span === days ? {avg:last.reduce(function (s,r) {return s+r.close;},0)/days, count:days} : null;
    }
    return {chart:chart, count:chart.length, year:mean(365), half:mean(180)};
  }
  function tokenHistory(symbol) {
    var cached = history[symbol];
    if (cached && Date.now()-cached.at < 3600000) return Promise.resolve(cached.stats);
    var all=[], cutoff=new Date(); cutoff.setUTCHours(0,0,0,0); cutoff.setUTCFullYear(cutoff.getUTCFullYear()-5);
    function page(end, count) {
      var url='https://fapi.binance.com/fapi/v1/klines?symbol='+encodeURIComponent(symbol)+'&interval=1d&limit=1000'+(end?'&endTime='+end:'');
      return tools.get(url).then(function(rows) {
        all=all.concat(rows);
        if (rows.length===1000 && count<2 && Number(rows[0][0])>cutoff.getTime()) return page(Number(rows[0][0])-1,count+1);
        return all.filter(function(r){return Number(r[0])>=cutoff.getTime();});
      });
    }
    return page(null,0)
      .then(function (rows) { var stats=dailyStats(rows,Date.now()); history[symbol]={at:Date.now(),stats:stats}; return stats; })
      .catch(function () { history[symbol]={at:Date.now(),stats:cached ? cached.stats : null}; return history[symbol].stats; });
  }

  /* ---- 표 ---- */
  function fmtNum(v, digits) { return global.NineUI.number(v, { digits: digits }); }
  function signedNum(v, digits) { return v == null || !isFinite(Number(v)) ? '-' : (Number(v) > 0 ? '+' : '') + fmtNum(v, digits); }
  function toneOf(v) { return v > 0 ? 'up' : v < 0 ? 'down' : 'flat'; }
  function tokenQuoteTime(stamp) {
    var time = Date.parse(stamp);
    if (!isFinite(time)) return '';
    var kst = new Date(time + 9 * 3600000).toISOString();
    return kst.slice(0, 10).replace(/-/g, '.') + ' ' + kst.slice(11, 19) + ' KST';
  }
  // /fapi/v2/ticker/price.time is a transaction timestamp. The 24h ticker's closeTime is NOT.
  function tokenTradeSummary(item) {
    var stamp = item && Number(item.tradeTime);
    if (!isFinite(stamp) || stamp <= 0 || stamp > Date.now() + 60000) return '체결시각 미확인';
    var age = Math.max(0, Date.now() - stamp);
    var kst = new Date(stamp + 9 * 3600000).toISOString().slice(11, 19);
    var elapsed = age < 60000 ? Math.floor(age / 1000) + '초 전'
      : age < 3600000 ? Math.floor(age / 60000) + '분 전'
      : Math.floor(age / 3600000) + '시간 전';
    return '체결 ' + kst + ' · ' + elapsed + (age >= 300000 ? ' (거래 공백)' : '');
  }

  // 일봉 이력 + 오늘 값. 코인(원화)은 한국 날짜, 토큰은 UTC 날짜 기준(기존 차트와 같다).
  function withToday(points, price, utc) {
    if (!points.length || typeof price !== 'number' || !isFinite(price)) return points;
    var today = new Date(Date.now() + (utc ? 0 : 9 * 60 * 60000)).toISOString().slice(0, 10);
    var last = points[points.length - 1];
    if (last[0] >= today) last[1] = price; else if (last[1] !== price) points.push([today, price]);
    return points;
  }

  function coinRow(pair) {
    var symbol = pair[0], item = coinItems[symbol];
    var digits = COIN_DIGITS[symbol] == null ? 2 : COIN_DIGITS[symbol];
    var row = { id: symbol, group: 'coin', name: pair[1], code: symbol, loading: false,
      fmt: function (v) { return fmtNum(v, digits) + '원'; },
      axisFmt: function (v) { return v >= 100000000 ? fmtNum(v / 100000000, 1) + '억' : v >= 10000 ? fmtNum(v / 10000, 0) + '만' : fmtNum(v, digits); },
      title: pair[1] + ' 추이 (원)', note: '' };
    if (!item) { row.loading = !coinItems.__failed; row.cells = [{ t: '확인 불가' }, { t: '-' }, { t: '-' }, { t: '-' }, { t: '-' }]; row.series = []; return row; }
    var rate = Number(item.change_rate), change = Number(item.change), t = toneOf(rate), arrow = rate > 0 ? '▲ ' : rate < 0 ? '▼ ' : '';
    var rows = global.MarketChartHistory ? global.MarketChartHistory.merge(symbol, item.chart) : (item.chart || []);
    row.series = withToday(global.IndicatorBoard.util.series(rows, 'date', 'close'), item.price, false);
    row.cells = [
      { t: fmtNum(item.price, digits) + '원' },
      { t: arrow + (isFinite(change) ? fmtNum(Math.abs(change), digits) : '-'), tone: t },
      { t: isFinite(rate) ? signedNum(rate, 2) + '%' : '-', tone: t },
      { t: item.high > 0 ? fmtNum(item.high, digits) : '-' }, { t: item.low > 0 ? fmtNum(item.low, digits) : '-' }
    ];
    return row;
  }

  function tokenRow(pair) {
    var symbol = pair[0], item = tokenItems[symbol], stats = history[symbol] && history[symbol].stats;
    var row = { id: symbol, group: 'token', name: pair[1], code: symbol.replace(/USDT$/, ''), loading: false, series: [], seriesPending: !history[symbol],
      fmt: function (v) { return fmtNum(v, 2) + ' USDT'; }, axisFmt: function (v) { return fmtNum(v, 2); },
      title: pair[1] + ' 토큰 추이 (USDT)',
      note: '<div class="ibd-ln">국내 주식 이름을 붙인 바이낸스 무기한선물 토큰의 참고 가격입니다. 실제 주식 시세·수급과 다르며 원화로 환산하지 않았습니다.</div>' };
    row.sub = (tokenSource === 'server' ? '서버 저장 · ' : '') + tokenTradeSummary(item);
    if (!item) { row.loading = !tokenItems.__failed; row.cells = [{ t: '확인 불가' }, { t: '-' }, { t: '-' }, { t: '-' }, { t: '-' }]; return row; }
    row.note += '<div class="ibd-ln"><small>' + esc(row.sub) + ' · 수신 ' + esc(tokenQuoteAt || '시각 미확인') + '</small></div>';
    var price = Number(item.price), rate = Number(item.changeRate), t = toneOf(rate), arrow = rate > 0 ? '▲ ' : rate < 0 ? '▼ ' : '';
    // 24시간 등락률에서 거슬러 계산한 금액(원자료에는 등락 금액이 없다).
    var change = isFinite(price) && isFinite(rate) && rate > -100 ? price - price / (1 + rate / 100) : NaN;
    if (stats && stats.chart) row.series = withToday(global.IndicatorBoard.util.series(stats.chart, 'date', 'close'), price, true);
    row.cells = [
      { t: fmtNum(price, 2) + ' USDT' },
      { t: arrow + (isFinite(change) ? fmtNum(Math.abs(change), 2) : '-'), tone: t },
      { t: isFinite(rate) ? signedNum(rate, 2) + '%' : '-', tone: t },
      { t: item.high > 0 ? fmtNum(item.high, 2) : '-' }, { t: item.low > 0 ? fmtNum(item.low, 2) : '-' }
    ];
    return row;
  }

  function renderBoard() {
    if (!board || !global.IndicatorBoard) return;
    overlayLiveCoins();
    var rows = COINS.map(coinRow);
    tokenPairs.forEach(function (pair) { rows.push(tokenRow(pair)); });
    var tokenHint = 'USDT 기준 · 등락률은 24시간 · '
      + (tokenFetchFailed ? '조회 지연 · 마지막 수신 ' : tokenSource === 'server' ? '서버 저장값 · 저장 기준 ' : '바이낸스 응답 수신 ')
      + (tokenQuoteAt || '없음');
    board.setRows(rows, [
      { key: 'coin', label: '가상자산', hint: '원화 기준 · 전일 대비는 UTC 0시 종가 기준 · 업비트 WebSocket' },
      { key: 'token', label: '바이낸스 국내주식 토큰', hint: tokenHint }
    ]);
    // IndicatorBoard는 같은 행 구조에서 표의 숫자만 갱신하므로 제목 옆 시각은 별도로 반영한다.
    var groupHints = board.root.querySelectorAll('.ibd-section small');
    if (groupHints[1]) groupHints[1].textContent = tokenHint;
  }

  function shell() {
    return '<div class="cm-status" role="status">업비트 WebSocket 연결 중 · 토큰은 30초 조회 · 추이는 완료 일봉 기준</div>'
      +'<p class="cm-note mi-tab-explainer">코인은 원화, 토큰은 USDT 기준입니다. 국내주식 토큰은 무기한선물 참고 가격으로 실제 주식 시세와 다릅니다. 차트의 평균은 선택한 기간의 종가 평균입니다.</p>'
      +'<div class="cm-board" data-cm-board></div>'
      +'<section class="cm-news"><div class="cm-news-head"><h3>가상자산 뉴스</h3><button type="button" data-news-refresh>새로고침</button></div><div data-news-status role="status">뉴스 확인 중...</div><div class="app-news-timeline" data-news-list></div></section>';
  }
  function coins() {
    return fetchCoinQuotes().then(function (items) {
      coinItems = { __failed: false };
      items.forEach(function(item){coinItems[item.symbol]=item;});
      overlayLiveCoins();
      renderBoard();
    }).catch(function(error){console.warn('[CryptoMarket] coin quote',error.message);if(!Object.keys(coinItems).length)coinItems.__failed=true;renderBoard();});
  }
  function fetchTokenQuotes() {
    return helpers(true).then(function (module) { return module.cryptoTools.fetchTokens({quotesOnly:true}); });
  }
  function tokens() {
    var admin = adminQuotes();
    return tools.fetchTokens(admin ? undefined : {quotesOnly:true}).then(function(data){
      if(data && Array.isArray(data.items) && data.items.length) return { data: data, fromServer: false };
      if(!admin) return { data: data || {}, fromServer: false };
      return tools.get(api+'/binance-kr-equity').then(function(json){ return { data: json.data || {}, fromServer: true }; });
    }).then(function(result){
      var data = result.data, items = Array.isArray(data.items) ? data.items : [], index = 0;
      tokenSource = result.fromServer ? 'server' : 'direct';
      tokenFetchFailed = !items.length;
      tokenPairs = Array.isArray(data.symbols) ? data.symbols : tools.symbols;
      tokenItems = { __failed: !items.length };
      items.forEach(function(item){tokenItems[item.symbol]=item;});
      tokenQuoteAt = items.length ? tokenQuoteTime(data.updatedAt) : '';
      renderBoard();
      // Three concurrent histories instead of an eight-request burst.
      function worker(){var item=items[index++];if(!item)return Promise.resolve();return tokenHistory(item.symbol).then(function(){renderBoard();}).then(worker);}
      return Promise.all([worker(),worker(),worker()]);
    }).catch(function(){
      tokenFetchFailed = true;
      tokenPairs = tools.symbols;
      if (!Object.keys(tokenItems).length) tokenItems.__failed=true;
      renderBoard();
    });
  }
  function news(force) {
    if(!force&&Date.now()-newsAt<300000)return Promise.resolve();
    return tools.get(api+'/crypto-news?limit=20',20000).then(function(json){
      var data=json.data||{},items=(data.items||[]).filter(function(item){return item.market==='crypto'&&/^https:\/\//.test(item.link);});
      if(!items.length)throw new Error('empty');
      root.querySelector('[data-news-list]').innerHTML=items.map(function(item,index){
        var date=new Date(item.pubDate),parts={};
        if(!isNaN(date))new Intl.DateTimeFormat('en-US',{timeZone:'Asia/Seoul',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(date).forEach(function(part){parts[part.type]=part.value;});
        var day=parts.month?parts.month+'/'+parts.day:'—',time=parts.hour?parts.hour+':'+parts.minute:'—';
        return '<a class="app-news-event cm-news-item" href="'+esc(global.NineUI.safeUrl(item.link)||'#')+'" target="_blank" rel="noopener noreferrer">'
          +'<time class="app-news-date" datetime="'+esc(item.pubDate)+'"><strong>'+esc(day)+'</strong><small>'+esc(time)+'</small></time>'
          +'<span class="app-news-rail"><i'+(index===0?' class="is-latest"':'')+'></i></span>'
          +'<span class="app-news-body"><span class="app-news-meta"><b class="app-news-market cm-news-market">가상자산</b><b class="app-news-type app-news-type--뉴스">뉴스</b><small>'+esc(item.source)+'</small></span>'
          +'<strong>'+esc(item.title_ko||item.title)+'</strong></span></a>';
      }).join('');
      root.querySelector('[data-news-status]').textContent=data.stale?'최근 저장 뉴스 · 공급자 응답 지연':'가상자산 전문 매체 · 최근 기사';newsAt=Date.now();
    }).catch(function(){root.querySelector('[data-news-status]').textContent='뉴스 조회 지연 · 새로고침으로 다시 확인';});
  }
  function refresh(){if(!active()||busy)return;busy=true;Promise.allSettled([coins(),tokens(),news(false)]).then(function(){busy=false;root.querySelector('.cm-status').textContent=(cryptoLiveState==='live'?'업비트 WebSocket 실시간':'업비트 WebSocket 연결 지연')+' · 전일 등락률 UTC 0시 기준 · 토큰 30초 조회 · REST 백필 '+new Date().toLocaleTimeString('ko-KR');});}
  function init() {
    root=document.getElementById('crypto-market');if(!active())return;
    if(tools&&board){board.redraw();refresh();return;}
    if(busy)return;busy=true;
    Promise.all([helpers(),ensureBoard()]).then(function(out){
      tools=out[0].cryptoTools;tokenPairs=tools.symbols;
      root.innerHTML=shell();
      board=global.IndicatorBoard?global.IndicatorBoard.create(root.querySelector('[data-cm-board]'),{
        columns:COLUMNS,ranges:RANGES,defaultRange:'3m',prevLabel:'전일',countLabel:'일봉',
        caption:'가상자산 시세 표',emptyText:'시세를 불러오는 중입니다.',height:210}):null;
      root.querySelector('[data-news-refresh]').onclick=function(){news(true);};
      busy=false;renderBoard();refresh();
      // Upbit REST와 WebSocket 초기 연결이 브라우저 Origin 호출 한도를 공유한다.
      if (adminQuotes()) ensureCryptoLive();
      else setTimeout(ensureCryptoLive, 11000);
      if(!timer)timer=setInterval(refresh,30000);
    }).catch(function(){busy=false;root.textContent='가상자산 화면을 불러오지 못했습니다.';});
  }
  global.CryptoMarket={quoteContractVersion:1,init:init,dailyStats:dailyStats,fetchCoinQuotes:fetchCoinQuotes,fetchKrwMarket:fetchKrwMarket,fetchTokenQuotes:fetchTokenQuotes,coins:COINS};
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init);else init();
})(window);
