/* 홈 '시장 이야기'(마켓브리핑 캐러셀) 빌더 - 2026-12-11 카드형 개편(사용자 지시)으로 js/skin-main.js에서 옮겼다.
   스타일은 css/home-editorial.css가 소유한다. 회원 대시보드(skin-main buildHomeDashboard)와 비회원 홈(js/guest-home.js)이
   같은 마크업·같은 SiteInteractions.carousel을 쓴다. 카드는 티스토리 원본 .post-card를 옮겨 담는다(복제 금지).
   전역 계약: window.NineHomeBriefing.build(cards[, section]) / initCarousel(section). 로그인 전후 마크업은 같다. */
(function (global) {
  'use strict';
  var doc = global.document;
  if (!doc || (global.NineHomeBriefing && global.NineHomeBriefing.editorial)) return;

  var TITLE_ICON = '<svg class="briefing-title-icon" aria-hidden="true" focusable="false" xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M2 6h4"/><path d="M2 10h4"/><path d="M2 14h4"/><path d="M2 18h4"/><rect width="16" height="20" x="4" y="2" rx="2"/><path d="M9.5 8h5"/><path d="M9.5 12H16"/><path d="M9.5 16H14"/></svg>';
  // 최신 글 카드 오른쪽 아래 상승선 장식(정보 아님 - aria-hidden).
  var RISE_DECO = '<svg class="he-rise" aria-hidden="true" focusable="false" viewBox="0 0 160 80" fill="none" stroke="currentColor" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"><path d="M6 72 52 38l28 18L154 8"/><path d="M118 8h36v36"/></svg>';

  var HEAD = '<div class="home-section-heading briefing-intro he-head">'
    + '<div class="he-head-copy"><span class="he-eyebrow">MARKET STORIES</span><strong>' + TITLE_ICON + ' 시장 이야기</strong>'
    + '<p>주가를 움직인 사건과 흐름, 핵심 해석을 살펴보세요.</p></div>'
    + '<div class="he-head-actions">'
    + '<button type="button" class="he-round" data-briefing-prev aria-label="이전 시장 이야기">←</button>'
    + '<button type="button" class="he-round he-round--fill" data-briefing-next aria-label="다음 시장 이야기">→</button>'
    + '<a class="home-briefing-more he-pill" href="/category/마켓 브리핑"><span>브리핑 아카이브</span><i aria-hidden="true">→</i></a>'
    + '</div></div>';

  // 미리보기 문장 정리는 여기 한 곳에서만 한다: 맨 앞 HTML 주석(작업 메모) 제거, <br>→공백, 공백 접기, 제목 반복 제거.
  function cleanExcerpt(card) {
    var excerpt = card.querySelector('.post-excerpt');
    if (!excerpt) return;
    Array.prototype.forEach.call(excerpt.querySelectorAll('br'), function (br) { br.replaceWith(' '); });
    var text = excerpt.textContent;
    var commentEnd = text.indexOf('-->');
    if (commentEnd !== -1 && commentEnd < 1200) text = text.slice(commentEnd + 3);
    text = text.replace(/\s+/g, ' ').trim();
    var titleEl = card.querySelector('.post-title');
    var title = titleEl ? titleEl.textContent.replace(/\s+/g, ' ').trim() : '';
    if (title && text.indexOf(title) === 0) text = text.slice(title.length).replace(/^[\s\-–—:·|]+/, '');
    excerpt.textContent = text;
    if (!text) excerpt.hidden = true;
  }

  // 분류 칩: 글의 기존 태그(.post-tags 첫 태그)만 쓴다. 없으면 칩을 만들지 않는다(이름을 지어내지 않는다).
  var TONES = [[/국내|코스피|코스닥|한국/, 'kr'], [/미국|나스닥|S&P|뉴욕|연준/i, 'us'], [/이슈|정책|선거/, 'issue']];
  function addChip(card) {
    var tag = card.querySelector('.post-tags a, .post-tags span');
    var name = tag ? tag.textContent.replace(/^#/, '').trim() : '';
    if (!name) return;
    var tone = 'etc';
    TONES.some(function (pair) { if (pair[0].test(name)) { tone = pair[1]; return true; } return false; });
    var chip = doc.createElement('span');
    chip.className = 'he-chip he-chip--' + tone;
    chip.textContent = name;
    var header = card.querySelector('.post-header');
    if (header) header.insertBefore(chip, header.firstChild);
  }

  // 2026-12-24 사용자 요청: PC(1101px 이상)는 시장 이야기와 경제이야기(푸터 nav)를 한 칸의 좌우 두 단에 둔다.
  // 노드를 복제하지 않고 옮기며, 좁아지면 경제이야기를 원래 푸터 자리로 돌려놓는다.
  var wide = global.matchMedia ? global.matchMedia('(min-width: 1101px)') : null;
  var learnSlot = null;
  function pairReading() {
    var story = doc.querySelector('.home-briefing-section');
    var learn = doc.querySelector('nav.site-footer-learn');
    if (!wide || !story || !story.parentNode || !learn) return false;
    var box = story.parentNode.classList.contains('home-reading') ? story.parentNode : null;
    if (wide.matches && !box) {
      box = doc.createElement('section');
      box.className = 'home-reading';
      box.setAttribute('aria-label', '읽을거리');
      story.parentNode.insertBefore(box, story);
      learnSlot = learnSlot || doc.createComment('home-learn-original-slot');
      learn.parentNode.insertBefore(learnSlot, learn);
      box.appendChild(story);
      box.appendChild(learn);
    } else if (!wide.matches && box) {
      learnSlot.parentNode.insertBefore(learn, learnSlot.nextSibling);
      box.parentNode.insertBefore(story, box);
      box.remove();
    }
    return true;
  }
  function schedulePair(tries) {
    global.setTimeout(function () { if (!pairReading() && tries > 0) schedulePair(tries - 1); }, 300);
  }
  if (wide && wide.addEventListener) wide.addEventListener('change', pairReading);

  function build(cards, target) {
    schedulePair(20);
    var section = target || doc.createElement('section');
    section.classList.add('home-briefing-section', 'he-section'); // 위젯 그리드가 붙인 클래스는 보존
    section.innerHTML = HEAD + '<div class="home-briefing-grid briefing-carousel-track" tabindex="0" role="region" aria-label="시장 이야기 카드"></div>';
    var track = section.querySelector('.briefing-carousel-track');
    (cards || []).forEach(function (card, index) {
      cleanExcerpt(card);
      addChip(card);
      card.classList.add('home-briefing-card');
      // 2026-12-11 사용자 지시: 홈 카드의 읽기 버튼은 모달(readPost) 대신 글 페이지로 바로 이동한다.
      var readBtn = card.querySelector('button.btn-read');
      var postLink = card.querySelector('a[href]');
      if (readBtn && postLink) {
        var readLink = doc.createElement('a');
        readLink.className = readBtn.className;
        readLink.href = postLink.getAttribute('href');
        readLink.textContent = readBtn.textContent;
        readBtn.parentNode.replaceChild(readLink, readBtn);
      }
      card.classList.toggle('is-latest', index === 0);
      card.setAttribute('data-briefing-number', String(index + 1).padStart(2, '0'));
      if (index === 0) {
        var header = card.querySelector('.post-header');
        if (header && !header.querySelector('.he-new')) {
          var badge = doc.createElement('span');
          badge.className = 'he-new';
          badge.textContent = 'NEW';
          header.insertBefore(badge, header.firstChild);
        }
        card.insertAdjacentHTML('beforeend', RISE_DECO);
        var read = card.querySelector('.btn-read');
        if (read) read.textContent = '읽어보기 →';
      }
      track.appendChild(card);
    });
    return section;
  }

  function initCarousel(section) {
    (global.SiteInteractionsReady || Promise.resolve(global.SiteInteractions)).then(function (module) {
      if (!module) return;
      module.carousel(section, { track: '.briefing-carousel-track', previous: '[data-briefing-prev]', next: '[data-briefing-next]', card: '.home-briefing-card' });
    }).catch(function () {});
  }

  global.NineHomeBriefing = { build: build, initCarousel: initCarousel, editorial: true };
  try { doc.dispatchEvent(new global.CustomEvent('nine:home-editorial-ready')); } catch (e) {}
})(typeof window !== 'undefined' ? window : globalThis);
