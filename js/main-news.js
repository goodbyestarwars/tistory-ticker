/* 주요 뉴스(/page/main-news): 한국·미국 시장 뉴스를 시간순 한 줄기로 보여준다.
 *
 * 2026-09-05 요청("시장 밑에 주요 뉴스를 만들고 싶어 / 미국 + 한국"),
 * 이어서 "한줄에 나와도 되고 플래그로 한국 미국 구분만 지어줘".
 *
 * 처음엔 두 칼럼이었는데 한 목록으로 합쳤다. 칼럼을 나누면 "어느 쪽이 더 최근인가"를
 * 눈으로 맞춰봐야 하고 모바일에서는 한쪽을 다 지나야 다른 쪽이 나온다. 하나로 섞어
 * 시간순으로 세우면 그 두 문제가 같이 사라지고, 시장 구분은 줄머리 국기로 한다.
 *
 * 홈의 경제 종합뉴스(js/home-economic-news.js)는 **지금 시장 하나만** 보여준다
 * (장중이면 국내, 프리마켓부터는 미국). 이 페이지는 두 시장을 함께 놓는 자리다.
 *
 * 기사 목록은 기존 엔드포인트를 사용하고, 기간별 키워드는 저장 이력만 읽는다.
 *   GET /domestic-news?kind=news&limit=N   네이버 국내 뉴스(공시 제외)
 *   GET /foreign-news?limit=N              CNBC/Bloomberg RSS + Finnhub + Alpha Vantage
 * 미국 기사는 서버가 title_ko를 채워 주면 그것을 우선 쓴다(원문은 title에 남는다).
 */
(function (global) {
  'use strict';

  var CONTAINER_SELECTOR = '#main-news';
  // 주요 뉴스는 이번 주 월~일·시장별 최대 50건. 홈 공용 조회 기본값은 25건·24시간을 유지한다.
  //
  // 2026-09-08: 받는 수를 50 -> 25로 내렸다. 시장별 상한(MARKET_LIMIT)이 25인데 50을
  // 받고 있었다 - API가 최신순으로 주므로 뒤 25건은 어떤 경우에도 버려지는 몫이었고,
  // 시간 창도 "오래된 것"만 걷어내니 더 받아봐야 최신 기사가 늘지 않는다. 서버를
  // 두 배로 굴리기만 했다(2026-09-06 시장별 상한을 넣으면서 받는 수를 같이 안 내린 실수).
  var DOMESTIC_API_URL = 'https://goodbyestar.cloud/domestic-news?kind=news&limit=25';
  var US_API_URL = 'https://goodbyestar.cloud/foreign-news?limit=25';
  var REFRESH_MS = 5 * 60 * 1000;
  // 2026-09-08 실측: /foreign-news가 5건에 13.5초 걸리는 상태였다(캐시 미스 시 외부
  // 소스를 요청 경로에서 부르는 구조). 15초는 여유가 없어 서버가 조금만 느려도 양쪽이
  // 다 실패하고 "뉴스를 불러오지 못했습니다"만 남는다.
  var FETCH_TIMEOUT_MS = 25000;
  // 실패가 잠깐이면(서버 재시작·순간 혼잡·429) 5분을 기다리지 않고 한 번 더 시도한다.
  var RETRY_MS = 6000;
  // 탭에 돌아올 때마다 다시 부르면 앱을 몇 번 오가는 것만으로 요청이 쌓인다.
  // /domestic-news는 IP당 60초에 20회 제한이라 실제로 429가 날 수 있다 - 이만큼
  // 지났을 때만 다시 부른다.
  var STALE_MS = 60 * 1000;
  // 시장별로 받아 와 섞으므로 한쪽이 시간대를 독차지하지 않게 같은 수로 자른다.
  var FETCH_LIMIT = 25;
  // 시장별 상한. 합친 뒤에 한 번만 자르면 발행이 잦은 쪽이 목록을 통째로 먹는다 -
  // 2026-09-06 실측: 국내 50건이 12:00~14:16(2시간 16분)에 몰려 있었고, 미국 최신
  // 기사(11:30)는 시간순으로 51번째 뒤로 밀려 화면에서 통째로 사라졌다. 시장마다
  // 따로 자른 뒤 섞어야 양쪽이 함께 보인다.
  var MARKET_LIMIT = 50;
  // 섞은 뒤 화면에 그리는 최종 상한(= MARKET_LIMIT x 시장 수).
  var RENDER_LIMIT = 100;
  // 실제 경과 7일만 표시한다. 주말에도 오래된 기사로 채우지 않는다.
  var RECENT_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;
  // 2026-09-05: 국기 이모지에서 글자 배지로 바꿨다(국기는 지역 표시 문자라 윈도우
  // 크롬에서 두 글자로 그려져 플랫폼마다 모양이 달랐다).
  // 2026-09-06: 홈·휴장 지면의 경제 종합뉴스가 쓰는 표기(.app-news-market)에 맞춰
  // KOR/US -> 한국/미국으로 통일했다. 사이트 안에서 같은 뜻을 두 표기로 쓰지 않는다.
  var MARKETS = [
    { key: 'domestic', code: '한국', label: '한국' },
    { key: 'us', code: '미국', label: '미국' }
  ];

  // 2026-10-10 요청: 가상자산 뉴스 탭 추가. 가상자산은 24시간 거래라 시간대 구분이 필요 없고(KST 표기), 배지는 칸 폭을 지키려고 2글자 "코인"을 쓴다.
  // 기존 두 시장(전체 탭)에는 섞지 않는다 - 이 탭을 열 때만 기존 /crypto-news(가상자산 시장지표 화면이 쓰는 같은 엔드포인트·서버 캐시)를 부른다.
  var CRYPTO_MARKET = { key: 'crypto', code: '코인', label: '가상자산' };
  var CRYPTO_API_URL = 'https://goodbyestar.cloud/crypto-news?limit=50&hours=168';
  var VIEWS = [
    { key: 'all', label: '전체' },
    { key: 'domestic', label: '한국' },
    { key: 'us', label: '미국' },
    { key: 'official', label: '공식 발표' },
    { key: 'crypto', label: '가상자산' }
  ];

  var state = {
    container: null, timer: null, generation: 0, loadedAt: 0, retryTimer: null,
    loading: false, view: 'all', cards: null, limit: 0, shown: null, items: [], failed: [], sourceChecks: {}, officialItems: {}, cryptoItems: [], cryptoFailed: false, cryptoLoadedAt: 0
  };

  function escapeHtml(value) { return global.NineUI.escapeHtml(value); }
  function safeHref(url) { return global.NineUI && global.NineUI.safeUrl ? global.NineUI.safeUrl(url) : (/^https?:\/\//i.test(String(url || '').trim()) ? String(url).trim() : ''); }
  function sourceNoteText() { return global.NineUI && global.NineUI.sourceNote ? global.NineUI.sourceNote('naver') : ''; }
  // One display-only rule for main news and the public/member weekly home.
  // API items, source diagnostics and persisted headline history remain untouched.
  function relevantHeadline(item) {
    var matcher = global.NineNewsStocks;
    return !!(matcher && matcher.isMarketRelevant && matcher.isMarketRelevant(item));
  }

  /* 국내 공시는 YYYYMMDD로 오고 뉴스는 RFC 문자열로 온다(홈 뉴스 모듈과 같은 규약). */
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

  // 국내 KST, 미국 ET(서머타임 자동 적용). 시간순 정렬은 같은 UTC 시각으로 비교한다.
  function timeLabel(value, market) {
    var parsed = parseDate(value);
    if (isNaN(parsed.getTime())) return '';
    var zone = market === 'us' ? 'America/New_York' : 'Asia/Seoul';
    var fmt = function (opts) {
      return new Intl.DateTimeFormat('ko-KR', Object.assign({ timeZone: zone }, opts)).format(parsed);
    };
    var today = new Intl.DateTimeFormat('en-CA', { timeZone: zone }).format(new Date());
    var day = new Intl.DateTimeFormat('en-CA', { timeZone: zone }).format(parsed);
    var clock = fmt({ hour: '2-digit', minute: '2-digit', hour12: false });
    return (day === today ? clock : fmt({ month: '2-digit', day: '2-digit' }) + ' ' + clock)
      + (market === 'us' ? ' ET' : ' KST');
  }

  /* 출처 표기.
   *
   * 실측(2026-09-05, Actions 러너로 운영 API 확인):
   *   /foreign-news 의 source → "CNBC"(19) "Bloomberg"(14) "Reuters"(7)  = 언론사명
   *   /domestic-news 의 source → "mk.co.kr" "magazine.hankyung.com" ...  = 도메인
   * 미국 쪽은 그대로 쓰면 되고 국내 쪽만 도메인이라, 아는 곳은 이름으로 바꾸고
   * 모르는 곳은 등록 도메인만 남긴다(www./m./view./news. 같은 접두사 제거).
   *
   * category는 국내·미국 모두 "시장" 하나로만 와서 정보가 없다 - 폴백으로 쓰지 않는다.
   * 표에 없는 매체가 나와도 도메인이 보이므로 어디 기사인지는 알 수 있다. */
  var PRESS_BY_DOMAIN = {
    'yna.co.kr': '연합뉴스', 'mk.co.kr': '매일경제', 'hankyung.com': '한국경제',
    'sedaily.com': '서울경제', 'edaily.co.kr': '이데일리', 'asiae.co.kr': '아시아경제',
    'etoday.co.kr': '이투데이', 'fnnews.com': '파이낸셜뉴스', 'mt.co.kr': '머니투데이',
    'hankookilbo.com': '한국일보', 'chosun.com': '조선일보', 'joongang.co.kr': '중앙일보',
    'donga.com': '동아일보', 'khan.co.kr': '경향신문', 'hani.co.kr': '한겨레',
    'newsis.com': '뉴시스', 'news1.kr': '뉴스1', 'inews24.com': '아이뉴스24',
    'thebell.co.kr': '더벨', 'businesspost.co.kr': '비즈니스포스트'
  };

  function registrableDomain(host) {
    var name = String(host || '').trim().toLowerCase().replace(/^(?:www|m|view|news|magazine)\./, '');
    var parts = name.split('.');
    // co.kr·or.kr처럼 2단계 국가 도메인은 세 조각을 남겨야 이름이 된다
    // (mk.co.kr을 두 조각으로 자르면 "co.kr"이 되어 버린다).
    if (parts.length >= 3 && /^(co|or|go|ne|re|pe|ac)$/.test(parts[parts.length - 2])) {
      return parts.slice(-3).join('.');
    }
    if (parts.length > 2) return parts.slice(-2).join('.');
    return name;
  }

  function isOfficial(item) {
    return ['한국은행 통화정책','한국은행 경제통계','Federal Reserve'].indexOf(String(item && item.source || '')) !== -1;
  }

  function sourceLabel(item) {
    var raw = String((item && (item.press || item.source)) || '').trim();
    if (!raw) return '';
    if (isOfficial(item)) return '공식 발표 · ' + (raw === 'Federal Reserve' ? '미국 연준' : raw);
    if (raw.indexOf('.') === -1) return raw;          // 이미 언론사명(CNBC 등)
    var domain = registrableDomain(raw);
    return PRESS_BY_DOMAIN[domain] || domain;
  }

  function displayTitle(item) {
    var korean = String((item && item.title_ko) || '').trim();
    return korean || String((item && item.title) || '').trim();
  }

  function fetchJson(url, maxItems) {
    return global.NineHttp.json(url, { timeoutMs: FETCH_TIMEOUT_MS })
      .then(function (payload) {
        var data = (payload && payload.data) || payload || {};
        if (/\/(?:domestic|foreign)-news/.test(url) && Array.isArray(data.sourceStatus)) {
          state.sourceChecks[url.indexOf('/foreign-news') !== -1 ? 'us' : 'domestic'] = data.sourceStatus;
        }
        if (Array.isArray(data.officialItems)) {
          var officialMarket = url.indexOf('/foreign-news') !== -1 ? 'us' : 'domestic';
          state.officialItems[officialMarket] = data.officialItems.map(function (row) { return Object.assign({}, row, {_market:officialMarket}); });
        }
        var items = (data.items || []).filter(function (item) { return item && item.title; });
        // 서버가 시간순을 보장하지 않는 경로가 섞여 있어(RSS 합본) 여기서 한 번 더 정렬한다.
        items.sort(function (a, b) { return dateValue(b.pubDate) - dateValue(a.pubDate); });
        return items.slice(0, maxItems || FETCH_LIMIT);
      });
  }

  function marketOf(item) {
    if (item && item._market === 'crypto') return CRYPTO_MARKET;
    return item && item._market === 'us' ? MARKETS[1] : MARKETS[0];
  }

  function rowHtml(item) {
    var title = displayTitle(item);
    if (!title) return '';
    var market = marketOf(item);
    var href = safeHref(item && item.link);
    var time = timeLabel(item && item.pubDate, market.key);
    var source = sourceLabel(item);
    var open = href ? '<a data-news-image="' + escapeHtml(item.image || item.thumbnail || '') + '" class="mn-row" href="' + escapeHtml(href) + '" target="_blank" rel="noopener">' : '<div class="mn-row">';
    var close = href ? '</a>' : '</div>';
    return open
      + '<span class="mn-market mn-market--' + market.key + '" aria-label="' + market.label + '">' + market.code + '</span>'
      + '<span class="mn-row-body">'
      + '<span class="mn-row-meta">'
      + (time ? '<time>' + escapeHtml(time) + '</time>' : '')
      + (source ? '<span class="mn-row-source">' + escapeHtml(source) + '</span>' : '')
      + '</span>'
      + '<strong class="mn-row-title">' + escapeHtml(title) + '</strong>'
      + '</span>'
      + close;
  }

  /* 2026-12-27 사용자 지시: 목록을 홈과 같은 뉴스 카드(여러 줄)로 보여 준다. 카드는 HomeWeeklyReport의 것을 그대로 쓰고,
     카드 모듈을 받지 못했을 때만 위 rowHtml 목록으로 보여 준다. */
  function cardHtml(item) {
    if (!displayTitle(item)) return '';
    var market = marketOf(item);
    return state.cards.articleCardHtml(item, sourceLabel(item), {
      badge: { key: market.key, label: market.code }, stamp: timeLabel(item.pubDate, market.key), hideEmpty: true, tags: market.key !== 'crypto'
    });
  }
  // 휴대폰에서는 카드가 한 줄에 하나라 20건씩 끊어 보여 준다. PC는 전부 그린다.
  var PHONE_PAGE = 20;
  function pageLimit() {
    if (!global.matchMedia || !global.matchMedia('(max-width: 720px)').matches) return Infinity;
    return state.limit || PHONE_PAGE;
  }
  // 이미 그린 카드는 그대로 두고 새 기사만 끼운다. 5분 갱신·더보기 때 사진이 사라졌다 다시 뜨며 화면이 밀리지 않게 한다.
  function paintCards_(grid, markups) {
    var kept = new Map(), holder = document.createElement('div');
    Array.prototype.forEach.call(grid.children, function (node) { kept.set(node._mnMarkup, node); });
    grid.replaceChildren.apply(grid, markups.map(function (markup) {
      var node = kept.get(markup);
      if (node) { kept.delete(markup); return node; }
      holder.innerHTML = markup;
      node = holder.firstElementChild;
      node._mnMarkup = markup;
      return node;
    }));
  }
  function paintList_(container) {
    var list = container.querySelector('[data-mn-list]'), shown = state.shown;
    if (!list || !shown || state.cards === null) return;   // 카드 모듈을 기다리는 동안은 '불러오는 중' 문구를 둔다.
    // 한쪽만 실패하면 나머지는 그대로 보여주되, 무엇이 빠졌는지는 숨기지 않는다.
    var notice = shown.failed.length
      ? '<p class="mn-state mn-state--error">' + shown.failed.join('·') + ' 뉴스를 불러오지 못했습니다.</p>'
      : '';
    if (!state.cards) {
      var markup = notice + shown.items.map(rowHtml).join('');
      // The shared thumbnail module decorates rows after they arrive. Compare the
      // original markup, not innerHTML, so unchanged refreshes retain decoded images.
      if (list._mnSourceMarkup !== markup) { list.innerHTML = markup; list._mnSourceMarkup = markup; }
      return;
    }
    var grid = list.querySelector('.wd-news-grid');
    if (!grid) {
      list.classList.add('home-weekly-report', 'weekend-dashboard');
      list.innerHTML = '<div data-mn-notice></div><div class="wd-news-grid"></div><button type="button" class="mn-tab mn-more" data-mn-more hidden></button>';
      grid = list.querySelector('.wd-news-grid');
      list.querySelector('[data-mn-more]').onclick = function () { state.limit = pageLimit() + PHONE_PAGE; paintList_(container); };
    }
    var limit = pageLimit(), more = list.querySelector('[data-mn-more]'), box = list.querySelector('[data-mn-notice]');
    box.innerHTML = notice; box.hidden = !notice;
    paintCards_(grid, shown.items.slice(0, limit).map(cardHtml).filter(Boolean));
    more.hidden = shown.items.length <= limit;
    more.textContent = '더보기 (' + Math.min(limit, shown.items.length) + '/' + shown.items.length + ')';
  }

  function buildShell() {
    return '<div class="mn-head">'
      + '<div class="nine-heat-head"><h2>주요 뉴스</h2><a href="/page/market?view=news" target="_blank" rel="noopener" aria-label="주요 뉴스 새 창으로 열기">↗</a></div>'
      + '<p>이번 주 월~일 수집된 증권·경제 관련 뉴스를 최신순으로 봅니다. 원본은 보존하고 화면에서만 관련성을 선별합니다. 시장별 최대 50건이며 수집 범위에 따라 일부 날짜의 기사가 없을 수 있습니다. 국내는 한국시간(KST), 미국은 동부시간(ET·서머타임 반영)으로 표시합니다.' + ' 한국은행·미국 연준 발표는 공식 발표 탭에서 구분해 봅니다.' + '</p>'
      + '<div class="mn-tabbar"><div class="mn-tabs" role="tablist" aria-label="주요 뉴스 구분">'
      + VIEWS.map(function (view) {
        return '<button type="button" class="mn-tab' + (view.key === 'all' ? ' is-active' : '') + '" data-mn-view="' + view.key
          + '" role="tab" aria-selected="' + (view.key === 'all' ? 'true' : 'false') + '">' + view.label + '</button>';
      }).join('') + '</div>'
      + '<div class="mn-refresh-row">'
      + '<button type="button" class="mn-tab mn-refresh-btn" data-mn-refresh aria-label="주요 뉴스 새로고침">'
      + '' + window.NineUI.icon('refresh') + '<span data-mn-refresh-label>갱신</span></button>'
      + '<small class="nt-stamp" data-mn-updated>자동 갱신 대기 중</small></div></div>'
      + '</div>'
      + '<section class="mn-keywords" aria-label="뉴스 핵심 키워드"><h3>뉴스 키워드 흐름</h3>'
      + '<div class="mn-cloud-periods" role="group" aria-label="키워드 집계 단위">'
      + '<button type="button" data-mn-period="day" aria-pressed="true">일별 보기</button>'
      + '<button type="button" data-mn-history aria-pressed="false">주별·월별 흐름</button></div>'
      + '<div class="mn-cloud-periods" data-mn-history-periods role="group" aria-label="기간별 흐름 단위" hidden>'
      + '<button type="button" data-mn-period="week" aria-pressed="false">주별</button>'
      + '<button type="button" data-mn-period="month" aria-pressed="false">월별</button></div>'
      + '<div class="mn-cloud-dates"><button type="button" data-mn-step="-1" aria-label="이전 집계 기간">이전</button>'
      + '<label>기준일 <input type="date" data-mn-cloud-date aria-label="키워드 기준일"></label>'
      + '<button type="button" data-mn-step="1" aria-label="다음 집계 기간">다음</button>'
      + '<button type="button" data-mn-cloud-today>오늘</button></div>'
      + '<p data-mn-cloud-meta aria-live="polite">저장된 뉴스 키워드를 조회합니다.</p>'
      + '<div class="mn-cloud-groups" role="group" aria-label="반복 키워드 종류">'
      + '<button type="button" data-mn-cloud-group="all" aria-pressed="true">전체</button>'
      + '<button type="button" data-mn-cloud-group="entity" aria-pressed="false">기업·인물</button>'
      + '<button type="button" data-mn-cloud-group="topic" aria-pressed="false">시장·산업 이슈</button></div>'
      + '<div class="news-keyword-cloud" data-mn-cloud role="group" aria-label="반복 키워드"></div>'
      + '<section class="mn-keyword-flow" data-mn-cloud-flow aria-label="키워드 기간 비교"></section>'
      + '<details class="mn-keywords-all"><summary>핵심 키워드·기사 수</summary><div data-mn-cloud-all></div></details>'
      + '<section class="mn-keywords-evidence" data-mn-cloud-evidence hidden aria-live="polite"></section>'
      + '</section>'
      + '<div class="mn-list" data-mn-list><p class="mn-state">뉴스를 불러오는 중입니다.</p></div>';
  }

  // 한국시간 월요일 00:00부터 일요일 24:00까지. 미래 기사는 제외한다.
  function weekWindow(now) {
    now = now == null ? Date.now() : now;
    var day = new Date(now + 9 * 3600000), weekday = (day.getUTCDay() + 6) % 7;
    var start = Date.UTC(day.getUTCFullYear(), day.getUTCMonth(), day.getUTCDate() - weekday) - 9 * 3600000;
    return {start:start,end:start + 7 * 86400000,now:now};
  }
  var weeklyMemo = null;
  function loadWeek() {
    var window_ = weekWindow();
    if (weeklyMemo && weeklyMemo.start === window_.start && Date.now() - weeklyMemo.at < STALE_MS) return weeklyMemo.promise;
    var failed = [], lists = [];
    var promise = Promise.all([{key:'domestic',url:DOMESTIC_API_URL},{key:'us',url:US_API_URL}].map(function (m) {
      return fetchJson(m.url.replace('limit=25','limit=50') + '&hours=168',50).then(function (rows) {
        rows.forEach(function (row) { lists.push(Object.assign({},row,{_market:m.key})); });
      }).catch(function () { failed.push(m.key); });
    })).then(function () {
      var seen = {};
      lists.sort(function (a,b) { return dateValue(b.pubDate)-dateValue(a.pubDate); });
      var items = lists.filter(function (item) {
        var at=dateValue(item.pubDate), url=safeHref(item.link), title=displayTitle(item).replace(/\s+/g,'').toLowerCase();
        if (!at || at < window_.start || at >= window_.end || at > window_.now || !url || !title || seen[url] || seen[title] || !relevantHeadline(item)) return false;
        seen[url]=seen[title]=true; return true;
      });
      return {items:items,failed:failed,window:window_};
    });
    weeklyMemo={start:window_.start,at:Date.now(),promise:promise};return promise;
  }

  function limitMarketRows(items) {
    var now = Date.now();
    var cutoff = weekWindow(now).start;
    return items.filter(function (item) {
      var stamp = dateValue(item && item.pubDate);
      return stamp > 0 && stamp >= cutoff && stamp <= now;
    }).slice(0, MARKET_LIMIT);
  }

  function setRefreshState_(container, loading) {
    var button = container.querySelector('[data-mn-refresh]');
    if (!button) return;
    button.disabled = !!loading;
    button.classList.toggle('is-loading', !!loading);
    var label = button.querySelector('[data-mn-refresh-label]');
    if (label) label.textContent = loading ? '갱신 중' : '갱신';
  }

  var cloudRenderToken = 0, cloudObserver = null, cloudGroup = 'all';
  var cloudPeriod = 'day', historyPeriod = 'week', cloudDate = '', cloudMemo = new Map();
  function kstToday() { return new Date(Date.now() + 9 * 3600000).toISOString().slice(0,10); }
  function shiftKeywordDate(anchor, period, direction) {
    var day = new Date(anchor + 'T00:00:00Z');
    if (period === 'month') { day.setUTCDate(1); day.setUTCMonth(day.getUTCMonth() + direction); }
    else day.setUTCDate(day.getUTCDate() + direction * (period === 'week' ? 7 : 1));
    var result = day.toISOString().slice(0,10);
    return result > kstToday() ? kstToday() : result;
  }
  function loadKeywordHistory_(period, anchor) {
    period = period || cloudPeriod;
    var date = anchor || cloudDate || kstToday(), key = [period,date,state.view].join(':');
    var memo = cloudMemo.get(key);
    if (memo && Date.now() - memo.at < STALE_MS) return memo.promise;
    var promise = global.NineHttp.json('https://goodbyestar.cloud/news-keyword-history?period=' + period
      + '&date=' + date + '&market=' + state.view, {timeoutMs:FETCH_TIMEOUT_MS}).then(function (payload) {
      var data = payload && payload.data || payload;
      if (!data || data.version !== 'headline-facts-v1' || !Array.isArray(data.keywords)) throw new Error('Invalid keyword history');
      return data;
    }).catch(function (error) { cloudMemo.delete(key); throw error; });
    if (cloudMemo.size >= 24) cloudMemo.delete(cloudMemo.keys().next().value);
    cloudMemo.set(key,{at:Date.now(),promise:promise});
    return promise;
  }
  function wireKeywordPeriods_(container) {
    var date = container.querySelector('[data-mn-cloud-date]');
    function redraw() {
      date.value = cloudDate || kstToday(); date.max = kstToday();
      container.querySelector('[data-mn-history-periods]').hidden = cloudPeriod === 'day';
      container.querySelector('[data-mn-history]').setAttribute('aria-pressed', String(cloudPeriod !== 'day'));
      container.querySelectorAll('[data-mn-period]').forEach(function (b) {
        b.setAttribute('aria-pressed', String(b.dataset.mnPeriod === cloudPeriod));
      });
      renderKeywordCloud_(container, [], []);
    }
    container.querySelectorAll('[data-mn-period]').forEach(function (b) {
      b.onclick = function () {
        cloudPeriod = b.dataset.mnPeriod;
        if (cloudPeriod !== 'day') historyPeriod = cloudPeriod;
        redraw();
      };
    });
    container.querySelector('[data-mn-history]').onclick = function () { cloudPeriod = historyPeriod; redraw(); };
    container.querySelectorAll('[data-mn-step]').forEach(function (b) {
      b.onclick = function () { cloudDate = shiftKeywordDate(cloudDate || kstToday(), cloudPeriod, Number(b.dataset.mnStep)); redraw(); };
    });
    date.onchange = function () {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date.value) || date.value > kstToday()) return;
      cloudDate = date.value; redraw();
    };
    container.querySelector('[data-mn-cloud-today]').onclick = function () { cloudDate = ''; redraw(); };
    date.value = kstToday(); date.max = kstToday();
  }

  function renderKeywordCloud_(container, items, failed) {
    var token = ++cloudRenderToken;
    var area = container.querySelector('[data-mn-cloud]');
    if (!area) return;
    if (cloudObserver) cloudObserver.disconnect();
    area.replaceChildren(); area.textContent = '키워드 흐름을 조회하는 중입니다.';
    area.style.height = 'auto';
    container.querySelector('[data-mn-cloud-meta]').textContent = '선택한 기간의 저장 자료를 조회합니다.';
    ['[data-mn-cloud-all]','[data-mn-cloud-flow]','[data-mn-cloud-evidence]'].forEach(function (s) { container.querySelector(s).replaceChildren(); });
    Promise.all([global.NineUI.loadKeywordCloud(), loadKeywordHistory_(), global.NineUI.loadNewsStocks()]).then(function (results) {
      var shared = results[0], model = results[1];
      if (token !== cloudRenderToken || !container.isConnected) return;
      var daily = cloudPeriod === 'day';
      var core = daily ? model.keywords.slice(0,40) : shared.coreKeywords(model.keywords,global.NineNewsStocks,10);
      area.hidden = !daily;
      container.querySelector('.mn-cloud-groups').hidden = !daily;
      container.querySelector('.mn-keywords-all').hidden = !daily;
      // Company IDs and verified people come from the same shared matcher used
      // by the home news; headline metadata is never modified.
      var selected = '';
      var all = container.querySelector('[data-mn-cloud-all]');
      var evidence = container.querySelector('[data-mn-cloud-evidence]');
      var flow = container.querySelector('[data-mn-cloud-flow]');
      var tabs = Array.prototype.slice.call(container.querySelectorAll('[data-mn-cloud-group]'));
      var groupCounts = {
        all:core.length,
        entity:core.filter(function (w) { return w.group === 'entity'; }).length,
        topic:core.filter(function (w) { return w.group === 'topic'; }).length
      };
      var labels = {all:'전체',entity:'기업·인물',topic:'시장·산업 이슈'};
      evidence.replaceChildren(); evidence.hidden = true;
      container.querySelector('[data-mn-cloud-meta]').textContent =
        (VIEWS.filter(function (v) { return v.key === state.view; })[0] || VIEWS[0]).label
        + ' · ' + model.start + (model.start === model.end ? '' : ' ~ ' + model.end) + ' (KST) · 수집 기사 ' + model.articleCount + '건 · ' + (daily ? '반복 키워드 ' + core.length + '개' : '기간별 핵심 키워드')
        + ' · 글자 크기=기사 수'
        + (model.collectionStartedAt ? ' · 누적 시작 ' + model.collectionStartedAt.slice(0,10) : ' · 누적 집계 준비 중')
        + (model.availableStart ? ' · 저장 자료 ' + model.availableStart + ' ~ ' + model.availableEnd : '')
        + ' · 수집 표본·과거는 부분 집계. 자료 없는 기간은 미집계이며, 진행 중 기간은 이전 완료 기간과 길이가 다릅니다.';
      var next = container.querySelector('[data-mn-step="1"]');
      if (next) next.disabled = model.end >= kstToday();
      function seriesHtml(word, context) {
        var max = Math.max.apply(null, word.series.map(function (p) { return p.count || 0; }).concat([1]));
        return '<div class="mn-flow-series" role="list" aria-label="' + escapeHtml(word.text) + ' 기간별 기사 수">'
          + word.series.map(function (p) {
            var missing = p.count == null, share = missing ? '' : ' · ' + (100*p.count/p.articleCount).toFixed(1) + '%';
            var label = cloudPeriod === 'month' ? p.start.slice(0,4) + '년 ' + Number(p.start.slice(5,7)) + '월' : cloudPeriod === 'week' ? p.start.slice(5).replace('-','/') + ' ~ ' + p.end.slice(5).replace('-','/') : p.start;
            return '<div class="mn-flow-point" role="listitem"' + (p.start === context.start ? ' aria-current="true"' : '') + '><span title="' + p.start + ' ~ ' + p.end + '">' + label + '</span>'
              + '<span class="mn-flow-track">' + (missing ? '' : '<span style="width:' + (100*p.count/max).toFixed(2) + '%"></span>') + '</span>'
              + '<span>' + (missing ? '미집계' : p.count + '건' + share) + '</span></div>';
          }).join('') + '</div><p>키워드 기사 수 / 해당 기간 수집 기사 수. 미집계는 0건과 다릅니다. 긍부정·투자 점수가 아닙니다.</p>';
      }
      var EVENT_VERBS = {net_sell:'순매도', net_buy:'순매수', surge:'급등', rise:'상승', plunge:'급락', fall:'하락',
        rate_hike:'금리 인상', rate_cut:'금리 인하', earn_up:'실적 호조', earn_down:'실적 부진', hold:'동결'};
      function factsHtml(word) {
        var f = word.facts;
        if (!f) return '';
        var acts = (f.acts || []).map(function (a) {
          var label = EVENT_VERBS[a.verb] || a.verb;
          return '<li><span>' + escapeHtml((a.actor ? a.actor + ' ' : '') + label) + '</span><span>' + a.count + '건</span></li>';
        }).join('');
        var chips = [];
        (f.amounts || []).forEach(function (v) { chips.push('규모 ' + v); });
        (f.percents || []).forEach(function (v) { chips.push('등락 ' + v); });
        if (f.streak && f.streak.n) chips.push('연속 ' + f.streak.n + (f.streak.unit || ''));
        (f.topics || []).forEach(function (v) { chips.push('주제 ' + v); });
        if (!acts && !chips.length) return '';
        return '<h4>기사에서 읽은 사실</h4>' + (acts ? '<ul class="mn-facts">' + acts + '</ul>' : '')
          + (chips.length ? '<p class="mn-facts-chips">' + chips.map(escapeHtml).join(' · ') + '</p>' : '')
          + '<p>제목·본문에서 규칙으로 읽은 값이며 제목 문장은 저장하지 않습니다. 긍부정·투자 점수가 아닙니다.</p>';
      }
      function selectWord(word, context) {
        context = context || model;
        selected = (word.key || word.text) + '@' + context.start;
        container.querySelectorAll('[data-word]').forEach(function (entry) {
          entry.setAttribute('aria-pressed', String(entry.dataset.word === selected));
        });
        evidence.hidden = false;
        var articles = (word.articles || []).filter(function (a) { return safeHref(a.url); });
        evidence.innerHTML = '<h4>' + escapeHtml(word.text) + ' · 기간별 흐름</h4><p>선택한 기간: ' + context.start + ' ~ ' + context.end + ' · 기간 전체의 기사 합계입니다.</p>' + seriesHtml(word, context) + factsHtml(word)
          + '<h4>선택 기간 근거 기사</h4>' + (articles.length ? '<ul>' + articles.map(function (a) {
            return '<li><a href="' + escapeHtml(safeHref(a.url)) + '" target="_blank" rel="noopener noreferrer">'
              + escapeHtml(a.title) + '</a></li>';
          }).join('') + '</ul>' : '<p>이 기간의 제목·링크 보관 기간(21일)이 지났거나 근거 기사가 없습니다. 키워드 집계만 보존합니다.</p>');
      }
      function renderFlow(words) {
        flow.replaceChildren(); flow.hidden = daily;
        if (daily) return;
        flow.textContent = '기간별 핵심 키워드를 조회합니다.';
        var period = cloudPeriod;
        Promise.all(model.periods.map(function (p) {
          return loadKeywordHistory_(period,p.start).then(function (data) { return {period:p,data:data}; })
            .catch(function () { return {period:p,data:null}; });
        })).then(function (rows) {
          if (token !== cloudRenderToken || !flow.isConnected) return;
          flow.replaceChildren();
          var table = document.createElement('table'); table.className = 'mn-period-table';
          table.innerHTML = '<colgroup><col style="width:108px">' + (period === 'week' ? '<col style="width:62px">' : '') + '<col></colgroup><thead><tr><th scope="col">월</th>' + (period === 'week' ? '<th scope="col">주차</th>' : '') + '<th scope="col">핵심 키워드</th></tr></thead>';
          var body = document.createElement('tbody'); table.appendChild(body);
          var previousMonth = '', monthCell = null, today = kstToday();
          rows.forEach(function (entry) {
            var row = document.createElement('tr'); row.className = 'mn-period-row';
            var current = entry.period.start <= today && today <= entry.period.end;
            if (current) { row.classList.add('is-current'); row.setAttribute('aria-current','date'); }
            var start = new Date(entry.period.start + 'T00:00:00Z');
            if (period === 'week') start.setUTCDate(start.getUTCDate()+3);
            var month = start.getUTCFullYear() + '년 ' + (start.getUTCMonth()+1) + '월';
            if (month !== previousMonth) {
              monthCell = document.createElement('th'); monthCell.scope = 'rowgroup';
              monthCell.textContent = month; monthCell.rowSpan = 1; row.appendChild(monthCell);
              previousMonth = month;
            } else monthCell.rowSpan++;
            if (period === 'week') {
              var week = document.createElement('th'); week.scope = 'row';
              week.textContent = Math.ceil(start.getUTCDate()/7) + '주차';
              week.title = entry.period.start + ' ~ ' + entry.period.end; row.appendChild(week);
            }
            var label = row.querySelector('th:last-of-type');
            if (current && label) {
              var badge = document.createElement('span'); badge.className = 'mn-period-now';
              badge.textContent = '진행 중'; label.appendChild(badge);
            }
            var content = document.createElement('td'); row.appendChild(content);
            var keys = entry.data ? shared.coreKeywords(entry.data.keywords,global.NineNewsStocks,5) : [];
            if (!keys.length) {
              row.classList.add('is-empty');
              content.textContent = entry.data ? '집계된 핵심 키워드 없음' : '조회 실패';
            } else {
              var list = document.createElement('span'); list.className = 'mn-period-keys'; content.appendChild(list);
              keys.forEach(function (word,i) {
                var chip = button(word,entry.data); chip.className = 'mn-period-chip' + (i ? '' : ' is-top');
                list.appendChild(chip);
              });
            }
            body.appendChild(row);
          });
          flow.appendChild(table);
        });
      }
      function kindLabel(word) {
        return word.kind === 'company' ? '기업' : word.kind === 'person' ? '인물' : '이슈';
      }
      function button(word, context) {
        context = context || model;
        var b = document.createElement('button'); b.type = 'button';
        b.dataset.word = (word.key || word.text) + '@' + context.start;
        b.setAttribute('aria-pressed', String(selected === b.dataset.word));
        b.setAttribute('aria-label', kindLabel(word) + ' ' + word.text + ' ' + word.count + '건, 근거 기사 보기');
        b.title = word.text + ' · ' + word.count + '건' +
          (word.kind === 'person' && word.relation ? ' · ' + word.relation + ' 관련 인물' : '');
        b.textContent = word.text;
        b.onclick = function () { selectWord(word,context); };
        return b;
      }
      function activeWords() {
        return cloudGroup === 'all' ? core
          : core.filter(function (word) { return word.group === cloudGroup; });
      }
      function layout() {
        if (token !== cloudRenderToken || !area.isConnected) return;
        if (daily) shared.layout(area, activeWords(), button, {packed:true});
      }
      function renderGroup() {
        tabs.forEach(function (tab) {
          var group = tab.getAttribute('data-mn-cloud-group');
          tab.textContent = labels[group] + ' ' + (groupCounts[group] || 0);
          tab.setAttribute('aria-pressed', String(cloudGroup === group));
        });
        all.replaceChildren();
        activeWords().forEach(function (word) {
          var b = button(word);
          b.textContent = kindLabel(word) + ' · ' + word.text + ' · ' + word.count + '건';
          all.appendChild(b);
        });
        evidence.hidden = true; evidence.replaceChildren(); selected = '';
        layout();
        renderFlow(activeWords());
      }
      tabs.forEach(function (tab) {
        tab.onclick = function () {
          var next = tab.getAttribute('data-mn-cloud-group');
          if (next === cloudGroup) return;
          cloudGroup = next;
          renderGroup();
        };
      });
      renderGroup();
      if (cloudObserver) cloudObserver.disconnect();
      if (global.ResizeObserver) {
        var width = area.clientWidth;
        cloudObserver = new ResizeObserver(function () {
          if (width !== area.clientWidth) { width = area.clientWidth; layout(); }
        });
        cloudObserver.observe(area);
      }
      if (document.fonts && document.fonts.ready) document.fonts.ready.then(layout);
    }).catch(function () {
      if (token === cloudRenderToken) {
        area.textContent = '키워드 이력을 불러오지 못했습니다. 갱신 버튼으로 다시 조회할 수 있습니다.';
        container.querySelector('[data-mn-cloud-meta]').textContent = '조회 실패 · 뉴스 목록은 아래에서 확인할 수 있습니다.';
      }
    });
  }

  function renderNews_(container) {
    var list = container.querySelector('[data-mn-list]');
    var updated = container.querySelector('[data-mn-updated]');
    var currentItems = [];
    MARKETS.forEach(function (market) {
      currentItems = currentItems.concat(limitMarketRows(state.items.filter(function (item) { return item._market === market.key && relevantHeadline(item); })));
    });
    currentItems.sort(function (a, b) { return dateValue(b.pubDate) - dateValue(a.pubDate); });
    var cryptoView = state.view === 'crypto';
    var items = cryptoView
      ? limitMarketRows(state.cryptoItems)
      : state.view === 'official' ? Object.keys(state.officialItems).reduce(function (all, key) { return all.concat(limitMarketRows(state.officialItems[key])); }, []).sort(function (a,b) { return dateValue(b.pubDate)-dateValue(a.pubDate); })
      : state.view === 'all' ? currentItems : currentItems.filter(function (item) { return item._market === state.view; });
    var failed = cryptoView ? (state.cryptoFailed ? [CRYPTO_MARKET.label] : []) : state.failed;
    if (!list) return;
    var sourcePanel = container.querySelector('[data-mn-source-status]');
    if (!sourcePanel) {
      sourcePanel = document.createElement('details'); sourcePanel.className = 'mn-source-status';
      sourcePanel.setAttribute('data-mn-source-status', ''); list.insertAdjacentElement('afterend', sourcePanel);
    }
    var checks = Object.keys(state.sourceChecks).reduce(function (all, key) { return all.concat(state.sourceChecks[key]); }, []);
    var statusWords = {ok:'수신 확인', empty:'수신 0건', error:'수신 실패', 'not-checked':'미확인'};
    sourcePanel.innerHTML = '<summary>뉴스 출처 수신 상태</summary><ul>' + checks.map(function (entry) {
      return '<li>' + escapeHtml(entry.provider) + ' · ' + escapeHtml(statusWords[entry.status] || '미확인')
        + ' · ' + Number(entry.articleCount || 0) + '건'
        + (entry.duplicateCount ? ' · 중복 ' + Number(entry.duplicateCount) + '건 제외' : '')
        + (entry.checkedAt ? ' · 확인 ' + escapeHtml(timeLabel(entry.checkedAt, 'domestic')) : '')
        + (entry.status === 'error' && entry.lastSuccessAt ? ' · 마지막 성공 ' + escapeHtml(timeLabel(entry.lastSuccessAt, 'domestic')) : '') + '</li>';
    }).join('') + '</ul><p>공개 피드의 최근 확인 결과입니다. 수신 성공이 전체 기사 수집을 뜻하지 않으며, 발행시각에 따라 현재 목록에 없을 수 있습니다.</p>';
    renderKeywordCloud_(container, items, failed);
    state.loading = false;
    setRefreshState_(container, false);
    state.shown = items.length ? { items: items, failed: failed } : null;
    if (!items.length) {
      list._mnSourceMarkup = null;
      list.innerHTML = failed.length
        ? '<p class="mn-state mn-state--error">뉴스를 불러오지 못했습니다. 잠시 후 다시 시도합니다.</p>'
        : '<p class="mn-state">'+(state.view === 'official' ? '이번 주에 수집된 공식 발표가 없습니다.' : (!global.NineNewsStocks ? '증권·경제 뉴스 분류 자료를 확인하는 중입니다.' : '이번 주 월~일 증권·경제 관련 뉴스가 없습니다.'))+'</p>';
      if (updated) updated.textContent = failed.length ? '갱신 실패 · 자동 재시도 예정' : '표시할 뉴스 없음';
      return;
    }
    paintList_(container);
    if (updated) updated.textContent = (window.NineTime && window.NineTime.updated(new Date())) || (timeLabel(new Date().toISOString()) + ' 기준');
  }

  function renderCurrent_(container) {
    renderNews_(container);
  }

  // 가상자산 탭 전용 조회. 탭을 열 때와, 이 탭이 열린 채 갱신(5분 주기·갱신 버튼)될 때만 부른다.
  function loadCrypto(container, force) {
    if (state.loading) return;
    if (!force && state.cryptoItems.length && Date.now() - state.cryptoLoadedAt < STALE_MS) { renderNews_(container); return; }
    state.loading = true;
    setRefreshState_(container, true);
    var updated = container.querySelector('[data-mn-updated]');
    if (updated && !state.cryptoLoadedAt) updated.textContent = '뉴스를 불러오는 중';
    MainNews.fetchJson(CRYPTO_API_URL, MARKET_LIMIT)
      .then(function (items) {
        var rows = items.filter(function (item) { return item.market === 'crypto' && /^https:\/\//.test(item.link || ''); });
        rows.forEach(function (item) { item._market = 'crypto'; });
        state.cryptoItems = rows;
        state.cryptoFailed = !rows.length;
        if (rows.length) state.cryptoLoadedAt = Date.now();
      })
      .catch(function () { state.cryptoFailed = true; })
      .then(function () { if (state.container) { cloudMemo.clear(); renderNews_(container); } });
  }

  function refresh(container) {
    if (state.view === 'crypto') { loadCrypto(container, true); return; }
    if (state.loading) return;
    state.loading = true;
    var updated = container.querySelector('[data-mn-updated]');
    setRefreshState_(container, true);
    if (updated && !state.loadedAt) updated.textContent = '뉴스를 불러오는 중';
    var generation = ++state.generation;
    var collected = [];
    var failed = [];
    var pending = MARKETS.length;
    MARKETS.forEach(function (market) {
      var url = market.key === 'us' ? US_API_URL : DOMESTIC_API_URL;
      MainNews.fetchJson(url.replace('limit=25', 'limit=50') + '&hours=168', MARKET_LIMIT)
        .then(function (items) {
          items.forEach(function (item) { item._market = market.key; });
          // 합치기 전에 시장별로 자른다 - 합친 뒤 한 번만 자르면 발행이 잦은 쪽이 다 먹는다.
          collected = collected.concat(limitMarketRows(items));
        })
        .catch(function () { failed.push(market.label); })
        .then(function () {
          if (--pending || generation !== state.generation) return;
          // 두 시장을 하나로 세우려면 여기서 다시 정렬해야 한다(각 응답은 자기 안에서만 정렬돼 있다).
          collected.sort(function (a, b) { return dateValue(b.pubDate) - dateValue(a.pubDate); });
          state.items = collected.slice(0, RENDER_LIMIT);
          state.failed = failed;
          cloudMemo.clear(); // Existing fetches may have just captured new keyword facts.
          renderCurrent_(container);
          if (collected.length) state.loadedAt = Date.now();
          // 전부 실패했을 때만 한 번 더. 성공분이 있으면 5분 주기에 맡긴다.
          if (!collected.length && failed.length && !state.retryTimer) {
            state.retryTimer = setTimeout(function () {
              state.retryTimer = null;
              if (state.container) refresh(state.container);
            }, RETRY_MS);
          }
        });
    });
  }

  function init() {
    var container = document.querySelector(CONTAINER_SELECTOR);
    if (!container) return;
    state.container = container;
    container.innerHTML = buildShell();
    wireKeywordPeriods_(container);
    var refreshButton = container.querySelector('[data-mn-refresh]');
    if (refreshButton) {
      refreshButton.addEventListener('click', function () { cloudMemo.clear(); refresh(container); });
    }
    container.querySelectorAll('[data-mn-view]').forEach(function (tab) {
      tab.addEventListener('click', function () {
        var view = tab.getAttribute('data-mn-view');
        if (!view || view === state.view) return;
        state.view = view;
        state.limit = 0;
        container.querySelectorAll('[data-mn-view]').forEach(function (item) {
          var active = item.getAttribute('data-mn-view') === view;
          item.classList.toggle('is-active', active);
          item.setAttribute('aria-selected', active ? 'true' : 'false');
        });
        if (view === 'crypto') loadCrypto(container, false);
        else renderNews_(container);
      });
    });
    // Catalog/aliases load without blocking the news request. Reclassify the
    // already fetched items as soon as the common matcher becomes ready.
    if (global.NineUI && typeof global.NineUI.loadNewsStocks === 'function') {
      global.NineUI.loadNewsStocks().then(function (matcher) {
        if (state.container === container) renderCurrent_(container);
        // 업종 자료는 조금 늦게 온다. 도착하면 카드의 '관련 분야'만 채운다.
        if (matcher && matcher.loadSectorCatalog) return matcher.loadSectorCatalog().then(function () {
          if (state.container === container) paintList_(container);
        });
      }).catch(function () { /* preserve the raw news list on catalog failure */ });
    }
    var cardsJob = global.NineUI && global.NineUI.loadNewsCards ? global.NineUI.loadNewsCards() : Promise.reject(new Error('News cards unavailable'));
    cardsJob.catch(function () { return false; }).then(function (cards) { state.cards = cards; paintList_(container); });
    refresh(container);
    if (state.timer) clearInterval(state.timer);
    state.timer = setInterval(function () { refresh(container); }, REFRESH_MS);
    // 탭을 다시 열었을 때 오래된 목록을 보고 있지 않게 한다. 다만 앱을 오갈 때마다
    // 부르면 요청이 쌓여 오히려 429로 화면이 비므로, 충분히 지났을 때만 부른다.
    document.addEventListener('visibilitychange', function () {
      if (document.hidden || !state.container) return;
      if (Date.now() - state.loadedAt < STALE_MS) return;
      refresh(state.container);
    });
  }

  // 비회원 홈 타임라인(js/guest-home.js)이 같은 조회·정렬·언론사명·제목·시각 규칙을 재사용한다(복제 금지).
  var MainNews = {
    init: init, fetchJson: fetchJson, weekWindow:weekWindow, loadWeek:loadWeek,
    urls: { kr: DOMESTIC_API_URL, us: US_API_URL },
    dateValue: dateValue, timeLabel: timeLabel, sourceLabel: sourceLabel, displayTitle: displayTitle, safeHref: safeHref,
    shiftKeywordDate:shiftKeywordDate
  };
  global.MainNews = MainNews;

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})(window);
