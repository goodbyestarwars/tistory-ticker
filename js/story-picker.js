/* 이야기 고르기(learn/stories.html): 주제 단추와 '읽던 곳 이어 보기'.
   고른 주제는 주소 끝(#market)에 남겨 뒤로 가기·주소 공유 때 같은 주제로 열린다.
   마지막에 읽은 글과 고른 주제는 이 기기에만 저장한다(기록은 js/learn-search.js). */
(function () {
  'use strict';
  var page = document.querySelector('.story-picker');
  if (!page) return;
  var buttons = Array.prototype.slice.call(page.querySelectorAll('[data-topic]'));
  var groups = Array.prototype.slice.call(page.querySelectorAll('[data-group]'));
  function fromUrl() {
    var id = location.hash.slice(1);
    return buttons.some(function (b) { return b.dataset.topic === id; }) ? id : buttons[0].dataset.topic;
  }
  function show() {
    var id = fromUrl();
    buttons.forEach(function (b) { b.setAttribute('aria-pressed', String(b.dataset.topic === id)); });
    groups.forEach(function (g) { g.hidden = id !== 'all' && g.dataset.group !== id; });
    try { sessionStorage.setItem('nine-story-topic', id); } catch (e) { /* 저장을 막은 브라우저 */ }
  }
  buttons.forEach(function (b) {
    b.addEventListener('click', function () { location.replace('#' + b.dataset.topic); });
  });
  window.addEventListener('hashchange', show);
  show();

  function resume() {
    var last = null, card = document.getElementById('spLast');
    try { last = JSON.parse(localStorage.getItem('nine-story-last') || 'null'); } catch (e) { /* 기록 없음 */ }
    if (!last || !/^[a-z0-9-]{1,40}$/.test(String(last.view)) || !last.title) return;
    card.href = last.view + '.html';
    card.querySelector('small').textContent = String(last.title).slice(0, 60);
    card.hidden = false;
  }
  resume();
  window.addEventListener('pageshow', function (event) { if (event.persisted) resume(); });
})();
