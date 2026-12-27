/* 이야기 대분류(/page/story?view=<learn 파일 이름>)와 하단 안내 문서(/page/admin?view=terms 등, NineRoute의 file) 화면 - 2026-12-27 사용자 지시 "이야기 화면도 우리 사이트 주소와 메뉴 안으로".
 * 본문은 learn/*.html 원본을 그대로 상단 메뉴 아래에 띄운다. 이야기 전용 스타일(css/legal.css)이 h1·p·a 같은 태그에 직접 걸려 있어
 * 같은 문서에 섞으면 사이트 메뉴와 서로 깨지므로 iframe으로 나눈다. 창 안쪽 처리(주소 알림·링크·다크)는 js/learn-search.js 끝에 있다. */
(function (global) {
  'use strict';
  var doc = global.document, root = doc.documentElement;
  function docFile() { return (global.NineRoute && global.NineRoute.file && global.NineRoute.file()) || ''; }
  if ((!/^\/pages?\/story\/?$/.test(global.location.pathname) && !docFile()) || doc.getElementById('nineStoryFrame')) return;
  var ROOT = (global.NineAsset && global.NineAsset.base) || 'https://goodbyestarwars.github.io/tistory-ticker/', BASE = ROOT + 'learn/';
  var FIRST = 'stories', ready = false;
  // 시장 이야기(view=briefing)는 js/skin-main.js가 그린다. 캐시에 남은 옛 skin-main.js가 이 파일을 불렀을 때만 여기로 오므로 원래 목록 주소로 보낸다.
  if (!docFile() && new URLSearchParams(global.location.search).get('view') === 'briefing') { global.location.replace('/category/' + encodeURIComponent('마켓 브리핑')); return; }

  function currentView() {
    var view = new URLSearchParams(global.location.search).get('view') || FIRST;
    return /^[a-z0-9-]{1,40}$/.test(view) ? view : FIRST;
  }
  function theme() { return root.classList.contains('dark') ? 'dark' : 'light'; }

  var style = doc.createElement('style');
  style.textContent = 'html.nine-story-open,html.nine-story-open body{overflow:hidden!important}'
    + 'html.nine-story-open .page-wrap{visibility:hidden}html.nine-story-open .sidebar-left{visibility:visible}' // 상단 메뉴 줄은 .sidebar-left 안에 있다
    + '#nineStoryFrame{position:fixed;left:0;right:0;width:100%;border:0;z-index:5;background:#fff}'
    + 'html.dark #nineStoryFrame{background:#0f1420}';
  doc.head.appendChild(style);
  root.classList.add('nine-story-open');

  var frame = doc.createElement('iframe');
  frame.id = 'nineStoryFrame';
  frame.title = docFile() ? global.NineRoute.title() : '이야기';
  frame.name = 'nine-story:' + theme(); // 창 안에서 다른 이야기로 옮겨 가도 남는 표식
  frame.src = (docFile() ? ROOT + docFile() : BASE + currentView() + '.html') + (global.location.hash || '');

  // 상단 메뉴 높이는 화면 폭과 2차 메뉴 줄에 따라, 하단 탭바는 모바일에서만 달라진다.
  function place() {
    global.scrollTo(0, 0);
    var wrap = doc.querySelector('.page-wrap'), bar = doc.getElementById('mtabBar');
    // PC는 html에 zoom이 걸려 있어 화면 좌표와 CSS 길이가 다르다. 실제 배율로 나눠 맞춘다.
    var scale = frame.offsetHeight ? frame.getBoundingClientRect().height / frame.offsetHeight : 1;
    var top = wrap ? wrap.getBoundingClientRect().top / scale + (parseFloat(global.getComputedStyle(wrap).paddingTop) || 0) : 0;
    var barTop = bar && bar.offsetHeight ? bar.getBoundingClientRect().top : global.innerHeight;
    top = Math.max(0, Math.round(top));
    frame.style.top = top + 'px';
    frame.style.height = Math.max(200, Math.round(Math.min(barTop, global.innerHeight) / scale) - top) + 'px';
  }
  function sendTheme() { if (frame.contentWindow) frame.contentWindow.postMessage({ type: 'nine-story-theme', theme: theme(), colors: docFile() && global.NineColors ? global.NineColors.current() : null }, '*'); }

  global.addEventListener('message', function (event) {
    var data = event.data;
    if (event.source !== frame.contentWindow || !data || data.type !== 'nine-story') return;
    var docUrl = data.file && global.NineRoute && global.NineRoute.fileUrl ? global.NineRoute.fileUrl(String(data.file)) : '';
    if (!docUrl && !/^[a-z0-9-]{1,40}$/.test(String(data.view || ''))) return;
    ready = true;
    var hash = typeof data.hash === 'string' && data.hash.charAt(0) === '#' ? data.hash : '';
    var next = (docUrl || '/page/story?view=' + data.view) + hash;
    if (global.location.pathname + global.location.search + global.location.hash !== next) global.history.replaceState(global.history.state, '', next);
    if (data.title) doc.title = String(data.title).slice(0, 80);
    sendTheme();
    global.dispatchEvent(new Event('nineroute:change')); // 상단 메뉴의 현재 항목 표시(js/skin-menu.js)
  });
  frame.addEventListener('load', function () {
    place();
    if (ready) return;
    // 없는 이야기 주소면 첫 이야기로 보낸다.
    setTimeout(function () {
      if (ready || docFile() || !global.fetch) return;
      global.fetch(BASE + currentView() + '.html', { method: 'HEAD' }).then(function (res) {
        if (res.status === 404 && currentView() !== FIRST) frame.src = BASE + FIRST + '.html';
      }).catch(function () {});
    }, 1500);
  });
  global.addEventListener('resize', place);
  global.addEventListener('ninecolors:change', sendTheme); // 하단 안내 문서만 공통 색을 쓴다. 이야기는 책 느낌을 지키려고 원래 색으로 둔다(2026-12-28 사용자 지시)
  new MutationObserver(function () { place(); sendTheme(); }).observe(root, { attributes: true, attributeFilter: ['class'] });
  new MutationObserver(place).observe(doc.body, { childList: true });
  doc.body.appendChild(frame);
  place();
})(window);
