/* 홈 상단 경제 종합뉴스: 선택한 시장의 시장·거시경제 뉴스만 compact timeline으로 표시한다. */
(function (global) {
  'use strict';

  var DOMESTIC_API_URL = 'https://goodbyestar.cloud/domestic-news?kind=news&limit=50';
  var US_API_URL = 'https://goodbyestar.cloud/foreign-news?limit=70';
  var DOMESTIC_MARKET_API_URL = 'https://goodbyestar.cloud/market-board?market=domestic&limit=40';
  var US_MARKET_API_URL = 'https://goodbyestar.cloud/market-board?market=us&limit=40';
  var ECONOMIC_NEWS_WS_URL = 'wss://goodbyestar.cloud/ws/economic-news';
  var REFRESH_MS = 5 * 60 * 1000;
  var SESSION_CHECK_MS = 60 * 1000;
  var WS_RECONNECT_MS = 10 * 1000;
  var WS_FALLBACK_MS = 6 * 1000;
  var WS_KEEPALIVE_MS = 25 * 1000;
  var REQUEST_TIMEOUT_MS = 12000;
  var CLIENT_TRANSLATION_URL = 'https://api.mymemory.translated.net/get';
  var CLIENT_TRANSLATION_CACHE_KEY = 'hen_translation_cache_v1';
  var CLIENT_TRANSLATION_CACHE_LIMIT = 200;
  var state = {
    mount: null, timer: null, sessionTimer: null, socket: null, socketGeneration: 0,
    socketOpened: false, socketReconnectTimer: null, socketFallbackTimer: null, socketKeepaliveTimer: null,
    market: '', quoteMap: {}, items: [], flash: [], loading: false, loadGeneration: 0, lastPushAt: 0,
    flashTimer: null, flashRows: [], flashKey: '', flashIndex: 0,
    translationPromise: null,
    shown: 10
  };
  var COMPACT_STEP = 10;
  var COMPACT_MAX = 50;
  // 모바일 하단 탭 모드(body.m-tabs)에서만 처음 10건 + 더보기(10건씩, 상한 50). PC는 기존 10건 그대로.
  function compact() { return !!(document.body && document.body.classList.contains('m-tabs')); }
  // PC 2단(1101px 이상)은 왼쪽 시장판 높이에 맞춰 뉴스 줄 수를 정한다(2026-12-10 사용자 "좌/우 밸런스가 너무 안맞아").
  // 최대 PC_FILL_MAX건을 그린 뒤 칸 밖으로 넘치는 줄은 숨긴다. 미국 모드는 글로벌 지수·야간선물이 뉴스 아래로 오므로(skin-main
  // placeHomeMarketCards) 줄 수가 10건보다 줄 수 있고, 최소 PC_FILL_MIN건은 항상 보인다.
  var PC_BASE = 10;
  var PC_FILL_MAX = 40;
  var FILL_MIN_WIDTH = 1101;
  function desktopFill() { return !compact() && (global.innerWidth || 0) >= FILL_MIN_WIDTH; }

  function escapeHtml(value) { return global.NineUI.escapeHtml(value); }
  function safeHref(url) { return global.NineUI && global.NineUI.safeUrl ? global.NineUI.safeUrl(url) : (/^https?:\/\//i.test(String(url || '').trim()) ? String(url).trim() : ''); }

  function parseDate(value) {
    var text = String(value || '').trim();
    if (/^\d{8}$/.test(text)) {
      text = text.slice(0, 4) + '-' + text.slice(4, 6) + '-' + text.slice(6) + 'T00:00:00+09:00';
    }
    return new Date(text);
  }

  function dateValue(value) {
    var parsed = parseDate(value);
    return isNaN(parsed.getTime()) ? 0 : parsed.getTime();
  }

  function currentMarket() {
    if (global.HomeMarketSelection && typeof global.HomeMarketSelection.get === 'function') {
      return global.HomeMarketSelection.get();
    }
    // HomeMarketSelection이 아직 안 실린 페이지에서만 쓰이는 방어적 폴백.
    // 경계는 복제하지 않고 js/skin-shell.js의 MarketHours를 그대로 쓴다.
    var hours = global.MarketHours;
    return hours ? hours.homeMarket() : 'domestic';
  }

  function timeLabel(value, market) {
    var parsed = parseDate(value);
    if (isNaN(parsed.getTime())) return '--:--';
    return parsed.toLocaleTimeString('ko-KR', { timeZone: market === 'us' ? 'America/New_York' : 'Asia/Seoul', hour: '2-digit', minute: '2-digit', hour12: true });
  }

  function dateLabel(value, market) {
    var parsed = parseDate(value);
    if (isNaN(parsed.getTime())) return '';
    var parts = new Intl.DateTimeFormat('en-US', { timeZone: market === 'us' ? 'America/New_York' : 'Asia/Seoul', month: '2-digit', day: '2-digit' }).formatToParts(parsed);
    var month = (parts.find(function (part) { return part.type === 'month'; }) || {}).value || '';
    var day = (parts.find(function (part) { return part.type === 'day'; }) || {}).value || '';
    return month + '/' + day;
  }

  function periodKey(value, market) {
    var parsed = parseDate(value);
    if (isNaN(parsed.getTime())) return 'pm';
    var hour = Number(new Intl.DateTimeFormat('en-US', {
      timeZone: market === 'us' ? 'America/New_York' : 'Asia/Seoul', hour: '2-digit', hour12: false
    }).format(parsed));
    if (hour === 24) hour = 0;
    return hour < 12 ? 'am' : 'pm';
  }

  // Reuse the same listed-company/industry relevance rule as MainNews;
  // leave the source payload and disclosures unmodified.
  // 2026-12-23 홈 정리: 회사 이름만 걸린 홍보·사회·연예 기사는 뺀다. 제목에 시세 말이 있으면 남긴다.
  var OFF_TOPIC = /낚시성|선정적|신체 ?부위|성상품화|\[(인사|부고|동정|포토)\]|사회공헌|봉사활동|기부|성금|후원|캠페인|경품|이벤트 (진행|실시|개최)|신설…|연예|아이돌|프로야구|날씨/;
  var MARKET_WORD = /주가|코스피|코스닥|증시|급등|급락|상한가|하한가|특징주|공시/;
  function relevantHeadline(item) {
    var title = String(item && item.title || '');
    if (OFF_TOPIC.test(title) && !MARKET_WORD.test(title)) return false;
    var matcher = global.NineNewsStocks;
    return !!(matcher && matcher.isMarketRelevant && matcher.isMarketRelevant(item));
  }

  function kindLabel(item) {
    return item && item.category && item.category !== '일반' ? item.category : '뉴스';
  }

  function quoteMapFrom(payload) {
    var data = payload && (payload.data || payload);
    var map = {};
    Object.keys((data && data.sections) || {}).forEach(function (key) {
      (data.sections[key] || []).forEach(function (row) {
        if (!row) return;
        var rawRate = row.change_rate;
        var validRate = rawRate !== null && rawRate !== undefined && String(rawRate).trim() !== '' && isFinite(Number(rawRate));
        var entry = { rate: validRate ? Number(rawRate) : null, name: String(row.name || '').trim() };
        if (row.code) map[String(row.code).toUpperCase()] = entry;
        // 미국 시장판 code는 'US:NVDA', 뉴스 종목 사전 code는 'NVDA'라 티커로도 찾게 한다
        // (2026-12-02 사용자 지적: 엔비디아·아마존·메타 칩에 등락률이 안 붙음).
        var symbol = String(row.symbol || '').trim().toUpperCase()
          || String(row.code || '').replace(/^US:/i, '').trim().toUpperCase();
        if (symbol && !map[symbol]) map[symbol] = entry;
        if (entry.name) map['name:' + entry.name.toLowerCase()] = entry;      });
    });
    return map;
  }

  function quoteFor(item) {
    var code = String(item.stockCode || '').trim().toUpperCase();
    if (code && state.quoteMap[code]) return state.quoteMap[code];
    var stockName = String(item.stockName || '').trim().toLowerCase();
    if (stockName && state.quoteMap['name:' + stockName]) return state.quoteMap['name:' + stockName];
    // 종목판 이름은 제목에 독립된 단어로 적힌 경우만 인정한다('State' 속 'te'가 TE 종목으로 잡히던 문제).
    var mentionAt = global.NineNewsStocks && global.NineNewsStocks.mentionAt;
    if (!mentionAt) return null;
    var title = String(item.title || '');
    var found = null;
    Object.keys(state.quoteMap).some(function (key) {
      if (key.indexOf('name:') !== 0) return false;
      var name = state.quoteMap[key].name;
      // 영문 이름은 대소문자까지 같아야 한다(Open·Target 같은 일반 단어 구분).
      if (name.length > 1 && title.indexOf(name) !== -1 && mentionAt(title, name) >= 0) { found = state.quoteMap[key]; return true; }
      return false;
    });
    return found;
  }

  // The full existing listing dictionary determines article subjects. The limited market board
  // supplies optional rates only; a missing quote never becomes an invented 0.00%.
  function articleStocks(item) {
    var matched = global.NineNewsStocks ? global.NineNewsStocks.relatedStocks(item) : [];
    if (!matched.length) {
      var fallback = quoteFor(item);
      return fallback && fallback.name ? [{ name: fallback.name, quote: fallback }] : [];
    }
    return matched.map(function (stock) {
      return { name: stock.name, quote: state.quoteMap[String(stock.code).toUpperCase()]
        || state.quoteMap['name:' + String(stock.name).toLowerCase()] || null };
    });
  }

  function stockFooter(stocks) {
    if (!stocks.length) return '';
    return '<div class="app-news-footer">' + stocks.map(function (stock) {
      var rate = stock.quote && stock.quote.rate;
      var valid = rate !== null && rate !== undefined && isFinite(Number(rate));
      var tone = valid && rate > 0 ? ' is-up' : valid && rate < 0 ? ' is-down' : '';
      return '<span class="app-news-quote' + tone + '">' + escapeHtml(stock.name)
        + (valid ? ' <b>' + (rate > 0 ? '+' : '') + Number(rate).toFixed(2) + '%</b>' : '')
        + '</span>';
    }).join('') + '</div>';
  }

  function watchlistItems() {
    try {
      return global.Watchlist && typeof global.Watchlist.getList === 'function'
        ? (global.Watchlist.getList() || []) : [];
    } catch (err) {
      return [];
    }
  }

  function isWatchlistDisclosure(item) {
    var code = String(item && (item.stockCode || item.code) || '').trim().toUpperCase();
    var name = String(item && (item.stockName || item.name) || '').trim().toLowerCase();
    if (code === '005930' || code === '000660' || /삼성전자|하이닉스/.test(name)) return true;
    return watchlistItems().some(function (stock) {
      var stockCode = String(stock && (stock.code || stock.stockCode) || '').trim().toUpperCase();
      var stockName = String(stock && (stock.name || stock.stockName) || '').trim().toLowerCase();
      return (code && stockCode && code === stockCode) || (name && stockName && name === stockName);
    });
  }

  function flashTimeLabel(value) {
    var text = String(value || '').trim();
    if (/^\d{8}$/.test(text)) return text.slice(4, 6) + '/' + text.slice(6, 8);
    var parsed = parseDate(value);
    if (isNaN(parsed.getTime())) return '--:--';
    return parsed.toLocaleTimeString('ko-KR', { timeZone: currentMarket() === 'us' ? 'America/New_York' : 'Asia/Seoul', hour: '2-digit', minute: '2-digit', hour12: false });
  }

  function stopFlashTicker() {
    if (state.flashTimer) clearInterval(state.flashTimer);
    state.flashTimer = null;
  }

  // Compare source markup, not live innerHTML: thumbnail decoration changes the DOM.
  // Repeated WS/REST packets must keep loaded images, focus and list scroll intact.
  function updateNewsList(list, html) {
    if (list._henMarkup === html) return;
    var next = document.createElement('div');
    next.innerHTML = html;
    var previous = new Map();
    list.querySelectorAll('a.app-news-event').forEach(function (row) {
      if (row._henSource) previous.set(row._henSource, row);
    });
    next.querySelectorAll('a.app-news-event').forEach(function (row) {
      var source = row.outerHTML;
      var retained = previous.get(source);
      if (retained) {
        row.replaceWith(retained);
        previous.delete(source);
      } else row._henSource = source;
    });
    var scrollTop = list.scrollTop;
    list.replaceChildren.apply(list, Array.from(next.childNodes));
    list.scrollTop = scrollTop;
    list._henMarkup = html;
  }

  function renderFlashRow(item) {
    var list = state.mount && state.mount.querySelector('[data-hen-breaking-list]');
    if (!list || !item) return;
    var label = item.flashType || (item.kind === 'disclosure' ? '공시' : '속보');
    var href = safeHref(item.link) || '#';
    updateNewsList(list, '<div class="app-news-timeline hen-breaking-timeline" aria-live="polite">'
      + '<a data-news-image="' + escapeHtml(item.image || item.thumbnail || '') + '" class="app-news-event hen-breaking-row hen-breaking-row--active" href="' + escapeHtml(href) + '" target="_blank" rel="noopener">'
      + '<div class="app-news-date"><strong>' + escapeHtml(dateLabel(item.pubDate, currentMarket())) + '</strong><small>' + escapeHtml(flashTimeLabel(item.pubDate)) + '</small></div>'
      + '<div class="app-news-rail"><i class="is-latest"></i></div>'
      + '<div class="app-news-body"><div class="app-news-meta"><b class="app-news-type app-news-type--' + (label === '공시' ? '공시' : '뉴스') + '">' + escapeHtml(label) + '</b></div><strong>' + escapeHtml(item.title_ko || item.title) + '</strong></div>'
      + '</a></div>');
  }

  function startFlashTicker() {
    stopFlashTicker();
    if (state.flashRows.length < 2) return;
    state.flashTimer = setInterval(function () {
      if (document.hidden || !state.flashRows.length) return;
      state.flashIndex = (state.flashIndex + 1) % state.flashRows.length;
      renderFlashRow(state.flashRows[state.flashIndex]);
    }, 5000);
  }

  function renderFlash(items) {
    var list = state.mount && state.mount.querySelector('[data-hen-breaking-list]');
    var breaking = state.mount && state.mount.querySelector('[data-hen-breaking]');
    if (!list) return;
    var rows = (items || []).filter(function (item) {
      if (!item || !item.title) return false;
      if (item.kind !== 'disclosure') {
        if (!relevantHeadline(item)) return false;
        var stamp = dateValue(item.pubDate);
        return stamp > 0 && stamp >= Date.now() - 24 * 60 * 60 * 1000 && stamp <= Date.now();
      }
      return state.market === 'us' ? item.provider === 'SEC EDGAR' : isWatchlistDisclosure(item);
    }).slice().sort(function (a, b) {
      var importance = Number(b.importance || 0) - Number(a.importance || 0);
      return importance || dateValue(b.pubDate) - dateValue(a.pubDate);
    }).slice(0, 8);
    if (!rows.length) {
      stopFlashTicker();
      state.flashRows = [];
      state.flashKey = '';
      state.flashIndex = 0;
      updateNewsList(list, '');
      if (breaking) breaking.hidden = true;
      return;
    }
    if (breaking) breaking.hidden = false;
    var nextKey = rows.map(function (item) {
      return String(item.id || item.link || item.title || '') + '|' + String(item.pubDate || '');
    }).join('\u0001');
    var changed = nextKey !== state.flashKey;
    if (changed) {
      state.flashRows = rows;
      state.flashKey = nextKey;
      state.flashIndex = 0;
    } else if (state.flashIndex >= rows.length) {
      state.flashIndex = 0;
    }
    state.flashRows = rows;
    renderFlashRow(state.flashRows[state.flashIndex]);
    if (changed || !state.flashTimer) startFlashTicker();
  }

  function render(items, market, flash) {
    var list = state.mount.querySelector('[data-hen-list]');
    var updated = state.mount.querySelector('[data-hen-updated]');
    var session = state.mount.querySelector('[data-hen-session]');
    if (session) {
      var sourceNote = market !== 'us' && global.NineUI && global.NineUI.sourceNote ? global.NineUI.sourceNote('naver') : '';
      session.textContent = market === 'us' ? '미국 · 최근 24시간 · 동부시간(ET)'
        : '국내 · 최근 24시간 · 한국시간(KST)' + (sourceNote ? ' · ' + sourceNote : '');
    }
    renderFlash(flash || state.flash);
    var cutoff = Date.now() - 24 * 60 * 60 * 1000;
    var rows = (items || []).filter(function (item) {
      if (!item || item.kind === 'disclosure' || !relevantHeadline(item)) return false;
      var timestamp = dateValue(item.pubDate);
      return timestamp > 0 && timestamp >= cutoff && timestamp <= Date.now();
    }).slice().sort(function (a, b) {
      return dateValue(b.pubDate) - dateValue(a.pubDate);
    });
    var pcLimit = desktopFill() ? PC_FILL_MAX : PC_BASE;
    var available = Math.min(rows.length, compact() ? COMPACT_MAX : pcLimit);
    if (session) {
      state.sessionBase = session.textContent;
      session.textContent += ' · 최신순 ' + Math.min(rows.length, compact() ? Math.min(state.shown, available) : PC_BASE) + '건 표시' + (compact() ? ' (더보기 10건씩·최대 50건)' : ' (최대 10건)') + ' · 공시는 속보에서 분리';
    }
    // 접힌 건은 DOM에 두지 않는다. 갱신 때마다 보이는 건수만 다시 그린다.
    rows = rows.slice(0, compact() ? Math.min(state.shown, available) : pcLimit);
    if (!rows.length) {
      updateNewsList(list, '<p class="home-card-state">' + (!global.NineNewsStocks && (items || []).length ? '경제 뉴스 분류 자료를 확인하는 중입니다.' : '현재 표시할 경제 뉴스가 없습니다.') + '</p>');
      return;
    }
    var groups = { am: [], pm: [] };
    rows.forEach(function (item) { groups[periodKey(item.pubDate, market)].push(item); });
    var groupLabels = { am: '오전', pm: '오후' };
    // 가장 최근 기사가 든 묶음부터(rows는 최신순). 오전을 늘 먼저 두면 오후의 최신 기사가 스크롤 아래에 묻힌다.
    var periods = ['am', 'pm'].filter(function (period) { return groups[period].length; });
    if (periods[0] !== periodKey(rows[0].pubDate, market)) periods.reverse();
    updateNewsList(list, '<div class="app-news-timeline hen-timeline">' + periods.map(function (period) {
      return '<div class="hen-period"><h4>' + groupLabels[period] + '</h4>' + groups[period].map(function (item) {
        var stocks = articleStocks(item);
        var quote = stocks.length === 1 ? stocks[0].quote : null;
        var tone = quote && quote.rate > 0 ? 'is-up' : quote && quote.rate < 0 ? 'is-down' : '';
        var type = kindLabel(item);
        return '<a data-news-image="' + escapeHtml(item.image || item.thumbnail || '') + '" class="app-news-event hen-row hen-regular ' + tone + '" href="' + escapeHtml(safeHref(item.link) || '#') + '" target="_blank" rel="noopener">'
          + '<div class="app-news-date"><strong>' + escapeHtml(dateLabel(item.pubDate, market)) + '</strong><small>' + escapeHtml(timeLabel(item.pubDate, market)) + '</small></div>'
          + '<div class="app-news-rail"><i></i></div>'
          + '<div class="app-news-body"><div class="app-news-meta"><b class="app-news-market app-news-market--' + (market === 'us' ? '미국' : '한국') + '">' + (market === 'us' ? '미국' : '한국') + '</b><b class="app-news-type app-news-type--' + escapeHtml(type) + '">' + escapeHtml(type) + '</b><small>' + escapeHtml(item.source || item.publisher || '') + '</small></div>'
          + '<strong>' + escapeHtml(item.title_ko || item.title || '') + '</strong>'
          + stockFooter(stocks)
          + '</div></a>';
      }).join('') + '</div>';
    }).join('') + '</div>'
      + (compact() && available > COMPACT_STEP
        ? '<div class="hen-more">' + (rows.length < available
          ? '<button type="button" data-hen-more-btn>더보기 <small>' + rows.length + '/' + available + '</small></button>'
          : '<a href="/pages/main-news">전체 뉴스 보기 →</a>') + '</div>'
        : ''));
    if (updated) updated.textContent = (window.NineTime && window.NineTime.updated(new Date())) || '';
    fitDesktopRows();
  }

  // 왼쪽 시장판이 정한 칸 높이 안에 들어오는 줄만 남긴다. 목록(.hen-list)은 CSS에서 높이 기여 0(flex-basis 0)이라
  // 숨김·표시가 칸 높이를 바꾸지 않는다. 기본 10건 높이는 min-height로 보장해 시장판이 짧아도 기존보다 줄지 않는다.
  function fitDesktopRows() {
    if (!state.mount || compact()) return;
    var list = state.mount.querySelector('.hen-list');
    if (!list) return;
    var rowEls = Array.prototype.slice.call(list.querySelectorAll('.hen-row'));
    var periods = Array.prototype.slice.call(list.querySelectorAll('.hen-period'));
    rowEls.forEach(function (row) { row.style.display = ''; });
    periods.forEach(function (period) { period.style.display = ''; });
    var fill = desktopFill();
    if (!fill) list.style.removeProperty('min-height');
    if (!rowEls.length) return;
    var shown = rowEls.length;
    if (fill) {
      var top = list.getBoundingClientRect().top;
      // 2026-12-11 사용자 지시 "뉴스는 기본은 다 표시": 칸 높이로 줄을 숨기지 않고 받은 기사 전부를 목록 스크롤로 보인다.
      // 목록 높이는 최소 PC_BASE(10)건을 보장하고, 남는 칸 높이가 더 크면 그만큼 늘어난다.
      var base = rowEls[Math.min(PC_BASE, rowEls.length) - 1].getBoundingClientRect().bottom;
      // 2026-12-11: css/home-market-board.css의 min-height:0 !important가 인라인 값을 무시해 개장 전(왼쪽 칸이 짧을 때) 2건만 보였다.
      list.style.setProperty('min-height', Math.ceil(base - top + 2) + 'px', 'important');
      shown = rowEls.length;
    } else {
      rowEls.forEach(function (row, index) { if (index >= PC_BASE) { row.style.display = 'none'; } });
      shown = Math.min(PC_BASE, rowEls.length);
    }
    periods.forEach(function (period) {
      var visible = Array.prototype.some.call(period.querySelectorAll('.hen-row'), function (row) { return row.style.display !== 'none'; });
      if (!visible) period.style.display = 'none';
    });
    var session = state.mount.querySelector('[data-hen-session]');
    if (session && state.sessionBase != null) {
      session.textContent = state.sessionBase + ' · 최신순 ' + shown + '건 표시' + (fill ? ' (스크롤)' : ' (최대 10건)') + ' · 공시는 속보에서 분리';
    }
  }

  var fitFrame = 0;
  function scheduleFit() {
    if (fitFrame) return;
    fitFrame = (global.requestAnimationFrame || global.setTimeout)(function () { fitFrame = 0; fitDesktopRows(); });
  }

  function fetchJson(url) {
    return global.NineHttp.json(url, { timeoutMs: REQUEST_TIMEOUT_MS });
  }

  function validKoreanTranslation(original, translated) {
    translated = String(translated || '').trim();
    return !!(translated && translated !== String(original || '').trim() && /[가-힣]/.test(translated));
  }

  function readTranslationCache() {
    try {
      var cached = JSON.parse(localStorage.getItem(CLIENT_TRANSLATION_CACHE_KEY) || '{}');
      return cached && typeof cached === 'object' && !Array.isArray(cached) ? cached : {};
    } catch (error) {
      return {};
    }
  }

  function writeTranslationCache(cache) {
    try {
      var compact = {};
      Object.keys(cache || {}).slice(-CLIENT_TRANSLATION_CACHE_LIMIT).forEach(function (title) {
        if (validKoreanTranslation(title, cache[title])) compact[title] = cache[title];
      });
      localStorage.setItem(CLIENT_TRANSLATION_CACHE_KEY, JSON.stringify(compact));
    } catch (error) { /* private mode/quota: keep the current render only */ }
  }

  function decodeTranslationText(value) {
    var textarea = document.createElement('textarea');
    textarea.innerHTML = String(value || '');
    return textarea.value;
  }

  function applyCachedTranslations(items, cache) {
    var changed = false;
    (items || []).forEach(function (item) {
      var title = String(item && item.title || '').trim();
      if (!title || validKoreanTranslation(title, item.title_ko)) return;
      if (validKoreanTranslation(title, cache[title])) {
        item.title_ko = cache[title];
        changed = true;
      } else if (item && item.title_ko) {
        delete item.title_ko;
      }
    });
    return changed;
  }

  function clientTranslationGroups(titles) {
    var groups = [];
    var current = [];
    var chars = 0;
    titles.forEach(function (title, index) {
      var segment = 'ZZZ' + index + 'ZZZ ' + title.slice(0, 400);
      if (current.length && chars + segment.length + 1 > 450) {
        groups.push(current);
        current = [];
        chars = 0;
      }
      current.push({ index: index, segment: segment });
      chars += segment.length + (chars ? 1 : 0);
    });
    if (current.length) groups.push(current);
    return groups;
  }

  function translateMissingTitles(items) {
    if (state.translationPromise) return state.translationPromise;
    var cache = readTranslationCache();
    applyCachedTranslations(items, cache);
    var titles = [];
    (items || []).forEach(function (item) {
      var title = String(item && item.title || '').trim();
      if (titles.length >= 12 || !/[A-Za-z]/.test(title) || validKoreanTranslation(title, item.title_ko)
          || titles.indexOf(title) >= 0) return;
      titles.push(title);
    });
    if (!titles.length) return Promise.resolve(false);

    var translations = {};
    var groups = clientTranslationGroups(titles);
    state.translationPromise = groups.reduce(function (promise, group) {
      return promise.then(function () {
        var joined = group.map(function (row) { return row.segment; }).join('\n');
        var url = CLIENT_TRANSLATION_URL + '?q=' + encodeURIComponent(joined) + '&langpair=en%7Cko';
        return fetch(url).then(function (response) {
          if (!response.ok) throw new Error('client-translation ' + response.status);
          return response.json();
        }).then(function (payload) {
          if (Number(payload && payload.responseStatus) !== 200) return;
          var combined = decodeTranslationText(payload && payload.responseData && payload.responseData.translatedText);
          var marker = /ZZZ(\d+)ZZZ\s*([\s\S]*?)(?=\n?ZZZ\d+ZZZ|$)/g;
          var match;
          while ((match = marker.exec(combined))) {
            var index = Number(match[1]);
            var translated = String(match[2] || '').trim();
            if (index < titles.length && validKoreanTranslation(titles[index], translated)) {
              translations[titles[index]] = translated;
            }
          }
        });
      });
    }, Promise.resolve()).then(function () {
      var changed = false;
      (items || []).forEach(function (item) {
        var title = String(item && item.title || '').trim();
        if (validKoreanTranslation(title, translations[title])) {
          item.title_ko = translations[title];
          cache[title] = translations[title];
          changed = true;
        }
      });
      if (changed) writeTranslationCache(cache);
      return changed;
    }).catch(function () {
      return false;
    }).then(function (changed) {
      state.translationPromise = null;
      return changed;
    });
    return state.translationPromise;
  }

  function ensureClientTranslations(market) {
    if (market !== 'us') return;
    var rows = state.items.concat(state.flash || []);
    var cache = readTranslationCache();
    if (applyCachedTranslations(rows, cache)) render(state.items, market, state.flash);
    translateMissingTitles(rows).then(function (changed) {
      if (changed && state.market === 'us' && currentMarket() === 'us') {
        render(state.items, 'us', state.flash);
      }
    });
  }

  // 2026-12-18 소켓이 '열려 있다'는 사실만으로 5분 REST 갱신을 끄면, 서버가 시간대로 고른 시장과 사용자가 직접 고른 시장이
  // 다를 때(패킷이 계속 무시됨)나 연결이 조용히 멈췄을 때 뉴스가 영영 갱신되지 않았다.
  // 지금 선택한 시장의 패킷이 최근(1.6주기 이내)에 실제로 반영됐을 때만 소켓을 '살아 있음'으로 본다.
  function socketFresh() {
    return !!(state.socketOpened && state.lastPushAt && Date.now() - state.lastPushAt < REFRESH_MS * 1.6);
  }

  function applyNewsPayload(payload) {
    var data = payload && (payload.data || payload);
    if (!data || !Array.isArray(data.items)) return false;
    // WebSocket은 서버 시간대 기준 패킷일 수 있다. 현재 사용자가 선택한 시장과
    // 다르면 그 패킷으로 화면을 덮어쓰지 않고, 선택 시장 REST 결과를 유지한다.
    var market = data.market === 'us' ? 'us' : 'domestic';
    if (market !== currentMarket()) {
      // 처음 열 때부터 서버 시간대와 다른 시장을 골라 둔 경우: 유지할 결과가 없으므로 선택 시장을 직접 받는다.
      if (!state.items.length) fetchNews();
      return false;
    }
    state.market = market;
    state.items = data.items;
    state.flash = Array.isArray(data.flash) ? data.flash : [];
    state.lastPushAt = Date.now();
    render(state.items, market, state.flash);
    ensureClientTranslations(market);
    state.loading = false;
    return true;
  }

  function loadMarketBoard(market) {
    var marketUrl = market === 'us' ? US_MARKET_API_URL : DOMESTIC_MARKET_API_URL;
    state.market = market;
    // HomeRealtimeTable이 먼저 초기화되므로 같은 40건 시장판 Promise를 재사용한다.
    // 단독 테스트나 모듈 로드 실패 때는 기존 REST 경로로 자연스럽게 폴백한다.
    var request = global.HomeMarketBoard && typeof global.HomeMarketBoard.fetch === 'function'
      ? global.HomeMarketBoard.fetch(market)
      : fetchJson(marketUrl);
    return request.then(function (json) {
      if (state.market !== market || currentMarket() !== market) return;
      state.quoteMap = quoteMapFrom(json);
      render(state.items, market, state.flash);
    }).catch(function () { return null; });
  }

  function clearNewsSocketTimers() {
    if (state.socketReconnectTimer) clearTimeout(state.socketReconnectTimer);
    if (state.socketFallbackTimer) clearTimeout(state.socketFallbackTimer);
    if (state.socketKeepaliveTimer) clearInterval(state.socketKeepaliveTimer);
    state.socketReconnectTimer = null;
    state.socketFallbackTimer = null;
    state.socketKeepaliveTimer = null;
  }

  function closeNewsSocket(reconnect) {
    clearNewsSocketTimers();
    state.socketGeneration += 1;
    var socket = state.socket;
    state.socket = null;
    state.socketOpened = false;
    if (socket) {
      try { socket.close(); } catch (err) { /* already closed */ }
    }
    if (reconnect) scheduleNewsSocketReconnect();
  }

  function scheduleNewsSocketReconnect() {
    if (state.socketReconnectTimer || document.hidden || !('WebSocket' in global)) return;
    state.socketReconnectTimer = setTimeout(function () {
      state.socketReconnectTimer = null;
      connectNewsSocket();
    }, WS_RECONNECT_MS);
  }

  function connectNewsSocket() {
    if (document.hidden || !('WebSocket' in global) || state.socket) return;
    clearNewsSocketTimers();
    var generation = ++state.socketGeneration;
    var socket;
    try {
      socket = new WebSocket(ECONOMIC_NEWS_WS_URL);
    } catch (err) {
      fetchNews();
      scheduleNewsSocketReconnect();
      return;
    }
    state.socket = socket;
    state.socketOpened = false;
    state.socketFallbackTimer = setTimeout(function () {
      if (state.socket === socket && !state.socketOpened) fetchNews();
    }, WS_FALLBACK_MS);
    socket.onopen = function () {
      if (state.socket !== socket || generation !== state.socketGeneration) return;
      state.socketOpened = true;
      if (state.socketFallbackTimer) clearTimeout(state.socketFallbackTimer);
      state.socketFallbackTimer = null;
      state.socketKeepaliveTimer = setInterval(function () {
        if (state.socket === socket && socket.readyState === WebSocket.OPEN) socket.send('ping');
      }, WS_KEEPALIVE_MS);
      loadMarketBoard(currentMarket());
    };
    socket.onmessage = function (event) {
      if (state.socket !== socket || generation !== state.socketGeneration) return;
      var packet;
      try { packet = JSON.parse(event.data); } catch (err) { return; }
      if (packet && packet.type === 'economic-news') applyNewsPayload(packet.data || packet);
    };
    socket.onerror = function () {
      // onclose performs the reconnect and REST fallback so that one failure
      // cannot trigger duplicate requests.
    };
    socket.onclose = function () {
      if (state.socket !== socket || generation !== state.socketGeneration) return;
      state.socket = null;
      state.socketOpened = false;
      if (!state.mount.querySelector('.hen-row')) fetchNews();
      scheduleNewsSocketReconnect();
    };
  }

  function fetchNews() {
    if (state.loading) return Promise.resolve();
    state.loading = true;
    var market = currentMarket();
    var generation = ++state.loadGeneration;
    state.market = market;
    var newsUrl = market === 'us' ? US_API_URL : DOMESTIC_API_URL;
    var marketUrl = market === 'us' ? US_MARKET_API_URL : DOMESTIC_MARKET_API_URL;
    var newsRequest = fetchJson(newsUrl).then(function (json) {
      if (generation !== state.loadGeneration || state.market !== market || currentMarket() !== market) return;
      var payload = json.data || json;
      state.items = payload.items || [];
      state.flash = Array.isArray(payload.flash) ? payload.flash : state.flash;
      render(state.items, market, state.flash);
      ensureClientTranslations(market);
    }).catch(function () {
      if (generation !== state.loadGeneration || state.market !== market || currentMarket() !== market) return;
      var list = state.mount && state.mount.querySelector('[data-hen-list]');
      if (list && !list.querySelector('.hen-row')) updateNewsList(list, '<p class="home-card-state">경제 뉴스를 잠시 불러오지 못했습니다.</p>');
    });
    // 시장판 40건은 종목판이 이미 받은 공용 Promise(캐시)를 재사용한다. 모듈이 없을 때만 직접 요청한다.
    var marketRequest = (global.HomeMarketBoard && typeof global.HomeMarketBoard.fetch === 'function'
      ? global.HomeMarketBoard.fetch(market)
      : fetchJson(marketUrl)).then(function (json) {
      if (generation !== state.loadGeneration || state.market !== market || currentMarket() !== market) return;
      state.quoteMap = quoteMapFrom(json);
      render(state.items, market, state.flash);
    }).catch(function () { return null; });
    return Promise.all([newsRequest, marketRequest]).then(function () {
      if (generation === state.loadGeneration) state.loading = false;
    });
  }

  function init(options) {
    var mount = options && options.mount;
    if (!mount || mount.getAttribute('data-hen-ready') === '1') return;
    state.mount = mount;
    state.market = currentMarket();
    mount.setAttribute('data-hen-ready', '1');
    global.addEventListener('resize', function () {
      // 1101px 경계를 넘으면 그릴 건수(10 ↔ 40)가 바뀌므로 다시 그린다.
      var fill = desktopFill();
      if (fill !== state.lastFill) { state.lastFill = fill; render(state.items, state.market, state.flash); }
      else scheduleFit();
    });
    state.lastFill = desktopFill();
    if (global.ResizeObserver) {
      // 왼쪽 시장판(ETF·지수·선물 블록)이 늦게 채워지면 칸 높이가 바뀐다.
      var board = document.getElementById('homeMarketBoard');
      var observer = new global.ResizeObserver(scheduleFit);
      observer.observe(mount);
      if (board) observer.observe(board);
      // 뉴스 칸이 늘어나면(시장판 높이 변화) 목록 높이만 바뀌므로 목록 자체도 본다.
      var listEl = mount.querySelector('[data-hen-list]') || mount.querySelector('.hen-list');
      if (listEl) observer.observe(listEl);
    }
    mount.addEventListener('click', function (event) {
      var more = event.target.closest ? event.target.closest('[data-hen-more-btn]') : null;
      if (!more) return;
      state.shown = Math.min(COMPACT_MAX, state.shown + COMPACT_STEP);
      render(state.items, state.market, state.flash);
    });
    global.addEventListener('watchlist:changed', function () {
      render(state.items, state.market, state.flash);
    });
    global.addEventListener('home-market-change', function () {
      closeNewsSocket(false);
      state.market = currentMarket();
      state.shown = COMPACT_STEP;
      state.loadGeneration += 1;
      state.loading = false;
      state.lastPushAt = 0;
      state.items = [];
      state.flash = [];
      state.quoteMap = {};
      render([], state.market, []);
      loadMarketBoard(state.market);
      connectNewsSocket();
      fetchNews();
    });
    // Catalog is a one-time static script, independent of news and quote polling.
    if (global.NineUI && typeof global.NineUI.loadNewsStocks === 'function') {
      global.NineUI.loadNewsStocks().then(function () {
        if (state.mount && state.items.length) render(state.items, state.market, state.flash);
      }).catch(function () { /* Keep existing small-board matches as fallback. */ });
    }
    loadMarketBoard(state.market);
    connectNewsSocket();
    state.timer = setInterval(function () {
      if (!document.hidden && !socketFresh()) fetchNews();
    }, REFRESH_MS);
    state.sessionTimer = setInterval(function () {
      if (!document.hidden && currentMarket() !== state.market) {
        closeNewsSocket(true);
        loadMarketBoard(currentMarket());
        if (!state.socket) connectNewsSocket();
        if (!state.socketOpened) fetchNews();
      }
    }, SESSION_CHECK_MS);
    document.addEventListener('visibilitychange', function () {
      if (document.hidden) {
        stopFlashTicker();
        closeNewsSocket(false);
      }
      else {
        startFlashTicker();
        loadMarketBoard(currentMarket());
        connectNewsSocket();
      }
    });
  }

  global.HomeEconomicNews = { init: init };
})(window);
