/**
 * 비회원 전용 홈 (2026-11-12, 2026-11-11 회원 화면과 같은 컴포넌트로 통일).
 *
 * 관리자가 아닌 입장(비회원 입장·로그인했지만 관리자 아닌 계정)의 `/`는 전체 대시보드 대신
 * 가상자산 카드, 이번 주 주요뉴스, 마켓브리핑과 이야기 시리즈를 보여 준다.
 * NineAccess.run은 전체 대시보드를 시작하지 않으며, 이 페이지는 공개 시세 카드만 요청한다.
 *
 * 재사용(복제 금지) - 모양·글꼴·넘김 화살표는 회원 대시보드와 같은 컴포넌트가 그린다:
 *  - 마켓브리핑: js/home-editorial.js 의 NineHomeBriefing(같은 마크업·SiteInteractions.carousel)과 대시보드 래퍼 클래스
 *    (.home-dashboard.home-editorial-page > .home-widget-grid)를 그대로 써서 style.css 규칙이 동일하게 적용된다.
 *    카드는 티스토리 피드의 .post-card(data-cat='마켓 브리핑'). 홈 피드에 부족하면 /category/마켓 브리핑 을 읽어온다.
 *  - 이야기 시리즈·법적 링크·회사 정보: skin-shell 이 그린 원본 푸터(.site-footer)를 손대지 않는다.
 *  - 이번 주 주요뉴스(공통 뉴스 카드): js/main-news.js 의 MainNews(조회·정렬·언론사명·제목·시각)를 재사용한다. 이미지·시세 요청 없음.
 *  - 이 파일과 css/guest-home.css 는 비회원 전용 차이(빈 사이드바 숨김·뉴스 카드 배치)만 가진다.
 */
(function (global) {
  'use strict';
  if (global.NineGuestHome) return;
  var doc = global.document;
  var CATEGORY = '마켓 브리핑';
  var CSS_URL = ((typeof NineAsset !== 'undefined' && NineAsset.base) || 'https://goodbyestarwars.github.io/tistory-ticker/') + 'css/guest-home.css?v=20270101-trial';
  var mounted = false;

  function injectCss() {
    if (doc.querySelector('link[data-guest-home-css]')) return;
    var link = doc.createElement('link');
    link.rel = 'stylesheet';
    link.href = CSS_URL;
    link.setAttribute('data-guest-home-css', '1');
    (doc.head || doc.documentElement).appendChild(link);
  }

  function cardsOf(root) {
    return Array.prototype.slice.call(root.querySelectorAll('.post-card:not(.notice-card)'));
  }
  function isBriefing(card) { return card.getAttribute('data-cat') === CATEGORY; }

  /* 홈 피드에 마켓브리핑 글이 부족하면 카테고리 목록 페이지에서 같은 카드를 읽어 온다. */
  function fetchCategoryCards() {
    var url = '/category/' + encodeURIComponent(CATEGORY);
    return global.fetch(url, { credentials: 'same-origin' })
      .then(function (r) { if (!r.ok) throw new Error('category ' + r.status); return r.text(); })
      .then(function (html) {
        var parsed = new global.DOMParser().parseFromString(html, 'text/html');
        return cardsOf(parsed).map(function (card) { return doc.importNode(card, true); });
      });
  }

  /* skin-main 이 아직 실행 전이면(드묾) 공용 빌더를 잠시 기다린다. 끝내 없으면 안내 문구. */
  function fillBriefing(grid, cards, tries) {
    var shared = global.NineHomeBriefing; // js/home-editorial.js(skin-shell이 로드)
    if (!shared && tries > 0 && global.NineHomeEditorialReady) {
      global.NineHomeEditorialReady.then(function () { fillBriefing(grid, cards, 0); });
      return;
    }
    if (!shared) {
      if (tries > 0) { global.setTimeout(function () { fillBriefing(grid, cards, tries - 1); }, 250); return; }
      cards = [];
    }
    if (!cards.length) {
      grid.innerHTML = '<div class="home-card-state">최신 시장 이야기를 불러오지 못했습니다. 잠시 뒤 다시 시도해 주세요.</div>';
      return;
    }
    var section = shared.build(cards.slice(0, 8));
    section.classList.add('home-widget', 'home-widget--full');
    grid.innerHTML = '';
    grid.appendChild(section);
    shared.initCarousel(section);
  }

  /* ───── 이번 주 주요뉴스(공통 뉴스 카드) ─────
     한국시간 월~일·시장별 최대50건을 공통 MainNews.loadWeek로 중복 제거·최신순 정렬한다.
     회원 휴장 뉴스와 같은 renderWeeklyNews·기사·건수·캐러셀을 사용한다. */
  function relatedStocks(item) { return global.NineNewsStocks ? global.NineNewsStocks.relatedStocks(item) : []; }
  function loadWeeklyReport() {
    if (global.HomeWeeklyReport) { global.HomeWeeklyReport.ensureStyle(); return Promise.resolve(); }
    return new Promise(function (resolve,reject) {
      var tag=doc.createElement('script');
      tag.src='https://goodbyestarwars.github.io/tistory-ticker/js/home-weekly-report.js?v=20261227-news-cards';
      tag.onload=function () { if (!global.HomeWeeklyReport) { reject(new Error('news-cards')); return; } global.HomeWeeklyReport.ensureStyle(); resolve(); };
      tag.onerror=reject; doc.head.appendChild(tag);
    });
  }

  function newsShellHtml() {
    return '<section class="guest-news home-weekly-report weekend-dashboard home-widget home-widget--full" aria-label="이번 주 주요뉴스">' +
      // 머리말은 공통 briefing-intro, 뉴스 CTA는 브리핑 아카이브 카드와 구분되는 텍스트 링크다.
      '<div class="home-section-heading briefing-intro"><div><span class="learn-eyebrow">시간 순으로 읽는 시장</span>' +
      '<strong>이번 주 주요뉴스</strong></div>' +
      '<a class="guest-news-more" href="/page/market?view=news">' + window.NineUI.icon('expand', 'guest-news-more-icon') + '<span>전체 뉴스 보기</span></a></div>' +
      '<div class="guest-news-body" data-guest-news><div class="home-card-state">뉴스를 불러오는 중입니다.</div></div></section>';
  }

  /* 홈 첫 그림을 막지 않도록 마운트 뒤에 따로 조회한다. 한쪽 시장이 실패해도 받은 쪽만으로 그린다. */
  function fillNews(body) {
    return global.HomeWeeklyReport.renderWeeklyNews(body).catch(function(){body.innerHTML='<p class="home-card-state">뉴스를 불러오지 못했습니다.</p>';});
  }

  function mount() {
    if (mounted) return true;
    var feed = doc.querySelector('.feed');
    if (!feed) return false;
    mounted = true;
    injectCss();
    var root = doc.documentElement;
    root.classList.add('guest-home-mode');
    root.classList.remove('home-render-pending', 'access-pending');
    // 모바일 하단 탭바: skin-main의 공통 로더가 이 신호(또는 위 클래스)로 시작한다. 대시보드 초기화는 계속 막힌다.
    try { doc.dispatchEvent(new global.CustomEvent('nine:guest-home')); } catch (e) { /* 구형 브라우저: 탭바 없이 유지 */ }

    var briefingCards = cardsOf(feed).filter(isBriefing);
    // 피드의 나머지(다른 카테고리 글·공지·페이지네이션)는 비회원 홈에 표시하지 않는다.
    Array.prototype.slice.call(feed.children).forEach(function (child) { child.remove(); });

    var page = doc.createElement('section');
    page.className = 'home-dashboard home-editorial-page guest-home';
    page.setAttribute('aria-label', '비회원 홈');
    // 뉴스는 그리드 밖(위)에 둔다: 모바일 브리핑/이야기 스와이프(.home-widget-grid 직속 섹션 전환)에 끼어들지 않는다.
    var showCrypto = global.NineAccess && global.NineAccess.allowsScreen('indicators-crypto');
    // 가상자산 묶음은 안쪽 패널(.wd-panel)이 각자 카드라 바깥에 .home-widget을 붙이지 않는다(두 겹 테두리 방지).
    var trial = global.NineAccess && global.NineAccess.trial && global.NineAccess.trial();
    page.innerHTML = (trial && trial.state !== 'used' ? '<p class="guest-trial"><a class="guest-news-more" href="/page/market?view=index"><span>시장지표 ' + Number(trial.minutes) + '분 맛보기</span></a></p>' : '')
      + (showCrypto ? '<section class="home-weekly-report weekend-dashboard" aria-label="가상자산"><div class="wd-live-panel" data-hwr-live><p class="home-card-state">가상자산 시세 확인 중</p></div></section>' : '')
      + newsShellHtml() + '<div class="home-widget-grid"><div class="home-card-state">시장 이야기를 불러오는 중입니다.</div></div>';
    feed.appendChild(page);
    var news = page.querySelector('[data-guest-news]');
    loadWeeklyReport().then(function () {
      if (showCrypto) global.HomeWeeklyReport.renderLiveMarkets(page);
      return fillNews(news);
    }).catch(function () {
      news.innerHTML = '<p class="home-card-state">뉴스를 불러오지 못했습니다.</p>';
      var live = page.querySelector('[data-hwr-live]');
      if (live) live.innerHTML = '<p class="home-card-state">가상자산 시세를 불러오지 못했습니다.</p>';
    });

    var grid = page.querySelector('.home-widget-grid');
    if (briefingCards.length >= 3) fillBriefing(grid, briefingCards, 40);
    else {
      fetchCategoryCards().then(function (cards) { fillBriefing(grid, cards.length ? cards : briefingCards, 40); })
        .catch(function () { fillBriefing(grid, briefingCards, 40); });
    }
    return true;
  }

  global.NineGuestHome = { mount: mount, relatedStocks: relatedStocks };
})(window);
