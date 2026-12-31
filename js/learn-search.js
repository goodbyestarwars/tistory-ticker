/* 이야기 시리즈(learn/*.html) 전체 검색. 모든 이야기 페이지가 이 파일 하나를 공유한다.
   색인은 data/learn-search.js(scripts/build_learn_search.js가 만든다)를 처음 입력할 때 한 번만 불러온다.
   서버·DB 없이 브라우저에서만 검색하며 외부 요청이 없다. */
(function (global) {
  'use strict';
  var host = document.getElementById('learn-search');
  if (!host || host.getAttribute('data-ready')) return;
  host.setAttribute('data-ready', '1');

  var script = document.currentScript;
  var src = script && script.src ? script.src : '';
  var base = src ? src.replace(/js\/learn-search\.js.*$/, '') : '../';
  var LIMIT = 20;
  var index = null;
  var loading = false;
  var pending = null;

  host.innerHTML =
    '<form class="ls-form" role="search" autocomplete="off">' +
      '<input class="ls-input" type="search" aria-label="이야기 전체 검색" placeholder="이야기 전체 검색 (예: 헤지펀드, 공매도, PER)" />' +
    '</form>' +
    '<div class="ls-results" aria-live="polite" hidden></div>';
  var form = host.querySelector('.ls-form');
  var input = host.querySelector('.ls-input');
  var box = host.querySelector('.ls-results');

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c];
    });
  }
  function squash(s) { return s.replace(/\s+/g, ''); }

  function load(done) {
    if (index) { done(); return; }
    pending = done;
    if (loading) return;
    loading = true;
    var tag = document.createElement('script');
    tag.async = true;
    tag.src = base + 'data/learn-search.js';
    tag.onload = function () {
      index = global.NINE_LEARN_SEARCH || { s: [], g: [] };
      index.s.forEach(function (e) {
        e.k = (e.t + ' ' + e.h + ' ' + e.x).toLowerCase();
        e.ks = squash(e.k);
      });
      index.g.forEach(function (e) {
        e.k = (e.n + ' ' + e.e + ' ' + e.x).toLowerCase();
        e.ks = squash(e.k);
      });
      loading = false;
      if (pending) pending();
    };
    tag.onerror = function () {
      loading = false;
      box.hidden = false;
      box.innerHTML = '<p class="ls-empty">검색 색인을 불러오지 못했다. 잠시 뒤 다시 시도한다.</p>';
    };
    document.head.appendChild(tag);
  }

  function occurrences(hay, needle) {
    var n = 0, at = hay.indexOf(needle);
    while (at >= 0 && n < 5) { n += 1; at = hay.indexOf(needle, at + needle.length); }
    return n;
  }
  function matchAll(entry, tokens, joined) {
    for (var i = 0; i < tokens.length; i += 1) {
      if (entry.k.indexOf(tokens[i]) < 0 && entry.ks.indexOf(tokens[i]) < 0) {
        // 띄어쓰기 차이("헤지 펀드" 대 "헤지펀드")는 공백을 뺀 형태로 한 번 더 본다.
        return entry.ks.indexOf(joined) >= 0;
      }
    }
    return true;
  }
  function snippet(text, tokens) {
    var low = text.toLowerCase(), at = -1, hit = '';
    for (var i = 0; i < tokens.length; i += 1) {
      var p = low.indexOf(tokens[i]);
      if (p >= 0 && (at < 0 || p < at)) { at = p; hit = tokens[i]; }
    }
    var from = Math.max(0, at < 0 ? 0 : at - 36);
    var part = text.slice(from, from + 120);
    var out = esc(part);
    tokens.forEach(function (t) {
      if (!t) return;
      var re = new RegExp('(' + esc(t).replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + ')', 'gi');
      out = out.replace(re, '<mark>$1</mark>');
    });
    return (from > 0 ? '… ' : '') + out + (from + 120 < text.length ? ' …' : '');
  }

  function search(q) {
    var tokens = q.toLowerCase().split(/\s+/).filter(Boolean);
    var joined = squash(q.toLowerCase());
    var rows = [];
    index.g.forEach(function (e) {
      if (!matchAll(e, tokens, joined)) return;
      var name = (e.n + ' ' + e.e).toLowerCase();
      var score = 50 + (name.indexOf(joined) >= 0 || squash(name).indexOf(joined) >= 0 ? 30 : 0);
      rows.push({ score: score, kind: 'g', e: e });
    });
    index.s.forEach(function (e) {
      if (!matchAll(e, tokens, joined)) return;
      var score = 0;
      tokens.forEach(function (t) {
        if (e.h.toLowerCase().indexOf(t) >= 0) score += 12;
        if (e.t.toLowerCase().indexOf(t) >= 0) score += 6;
        score += occurrences(e.k, t);
      });
      rows.push({ score: score, kind: 's', e: e });
    });
    rows.sort(function (a, b) { return b.score - a.score; });
    return { rows: rows, tokens: tokens };
  }

  function render(q) {
    q = q.trim();
    if (!q) { box.hidden = true; box.innerHTML = ''; return; }
    var res = search(q);
    box.hidden = false;
    if (!res.rows.length) {
      box.innerHTML = '<p class="ls-empty">"' + esc(q) + '"가 들어간 이야기를 찾지 못했다. 다른 낱말로 다시 찾아본다.</p>';
      return;
    }
    var shown = res.rows.slice(0, LIMIT);
    box.innerHTML = '<p class="ls-count">' + res.rows.length + '건' + (res.rows.length > LIMIT ? ' 중 위 ' + LIMIT + '건' : '') + '</p><ul class="ls-list">' +
      shown.map(function (r) {
        var e = r.e, href, head, text;
        if (r.kind === 'g') {
          href = base + 'learn/glossary.html#gl-' + encodeURIComponent(e.n);
          head = '금융용어사전 · ' + e.n + (e.e ? ' (' + e.e + ')' : '');
          text = e.x;
        } else {
          href = base + 'learn/' + e.u + (e.i ? '#' + e.i : '');
          head = e.t + (e.h ? ' › ' + e.h : '');
          text = e.x;
        }
        return '<li><a class="ls-item" href="' + esc(href) + '"><span class="ls-head">' + esc(head) + '</span><span class="ls-snippet">' +
          snippet(text, res.tokens) + '</span></a></li>';
      }).join('') + '</ul>';
  }

  function run() { load(function () { render(input.value); }); }
  input.addEventListener('input', run);
  input.addEventListener('focus', function () { load(function () {}); });
  input.addEventListener('keydown', function (ev) {
    if (ev.key === 'Escape') { input.value = ''; render(''); }
  });
  form.addEventListener('submit', function (ev) {
    ev.preventDefault();
    var first = box.querySelector('.ls-item');
    if (first) global.location.href = first.href;
  });
})(window);

/* 이야기 공통 '맨 위로' 버튼(2026-12-31 사용자 지시). 조금 내려가면 나타나고, 누르면 검색창이 있는 맨 위로 간다. */
(function (global) {
  'use strict';
  var doc = global.document;
  if (!doc.getElementById('learn-search') || doc.querySelector('.learn-top-btn')) return;
  var btn = doc.createElement('button');
  btn.type = 'button';
  btn.className = 'learn-top-btn';
  btn.title = '맨 위로';
  btn.setAttribute('aria-label', '맨 위로');
  btn.innerHTML = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 19V5M5 12l7-7 7 7"/></svg>';
  function mark() { btn.classList.toggle('visible', global.pageYOffset > 300); }
  btn.addEventListener('click', function () {
    var still = global.matchMedia && global.matchMedia('(prefers-reduced-motion: reduce)').matches;
    global.scrollTo({ top: 0, behavior: still ? 'auto' : 'smooth' });
  });
  global.addEventListener('scroll', mark, { passive: true });
  doc.body.appendChild(btn);
  mark();
})(window);

/* 사이트 안의 이야기 화면과 안내 문서 화면(js/story-page.js, /page/story·/page/admin)에서 열렸을 때만 동작한다. 깃허브 주소로 바로 연 화면은 그대로다.
   - 지금 보는 이야기와 위치를 바깥 주소에 알린다.
   - 블로그 링크는 바깥 창에서, 다른 사이트 링크는 새 탭에서 연다.
   - 이야기 스타일은 기기 설정(prefers-color-scheme)만 보므로 사이트의 다크 설정에 맞춰 조건을 바꾼다. */
(function (global) {
  'use strict';
  var mark = /^nine-story:(dark|light)$/.exec(global.name || '');
  if (global.parent === global || !mark) return;
  var doc = document, SITE = 'https://ghlee.tistory.com';
  var here = /\/(?:learn\/([a-z0-9-]+)|(legal\/[a-z-]+|release-notes))\.html$/.exec(global.location.pathname); // 1=이야기, 2=안내 문서
  if (!here) return;

  var style = doc.createElement('style');
  style.textContent = 'html body.learn-page{padding-top:28px}html body .legal-back[href="' + SITE + '"]{display:none}';
  doc.head.appendChild(style);

  function eachMedia(rules, visit) {
    Array.prototype.forEach.call(rules || [], function (rule) {
      if (rule.media) visit(rule.media);
      if (rule.styleSheet) eachMedia(sheetRules(rule.styleSheet), visit);
      else if (rule.cssRules) eachMedia(rule.cssRules, visit);
    });
  }
  function sheetRules(sheet) { try { return sheet.cssRules; } catch (e) { return []; } }
  var medias = [];
  function setTheme(name) {
    // 이미 바꾼 조건에는 prefers-color-scheme이 없으므로 새로 붙은 스타일만 더해진다.
    Array.prototype.forEach.call(doc.styleSheets, function (sheet) {
      eachMedia(sheetRules(sheet), function (media) {
        if (/prefers-color-scheme/.test(media.mediaText)) medias.push({ media: media, text: media.mediaText });
      });
    });
    medias.forEach(function (row) {
      // 폭을 0 이상/미만으로 바꿔 다른 조건(max-width 등)과 이어져도 문법이 유지되게 한다.
      row.media.mediaText = row.text.replace(/\(\s*prefers-color-scheme\s*:\s*(dark|light)\s*\)/g, function (all, want) {
        return want === name ? '(min-width: 0px)' : '(max-width: 0px)';
      });
    });
    global.name = 'nine-story:' + name;
  }
  function tell() {
    var h1 = doc.querySelector('.lsk-title, h1');
    var message = { type: 'nine-story', view: here[1], title: (h1 ? h1.textContent : doc.title).replace(/\s+/g, ' ').trim(), hash: global.location.hash };
    if (here[2]) { message.view = ''; message.file = here[2] + '.html'; }
    global.parent.postMessage(message, '*');
  }

  doc.addEventListener('click', function (event) {
    var link = event.target.closest ? event.target.closest('a[href]') : null;
    if (!link || event.defaultPrevented || !/^https?:$/.test(link.protocol)) return;
    if (link.origin === SITE) { link.target = '_top'; return; }
    if (link.origin !== global.location.origin) { if (!link.target) { link.target = '_blank'; link.rel = 'noopener noreferrer'; } return; }
    var story = /\/learn\/([a-z0-9-]+)\.html$/.exec(link.pathname);
    // 새 탭으로 열 때도 사이트 안의 주소로 연다.
    if (story && (event.ctrlKey || event.metaKey || event.shiftKey)) {
      event.preventDefault();
      global.open(SITE + '/page/story?view=' + story[1] + link.hash, '_blank', 'noopener');
    }
  });
  global.addEventListener('hashchange', tell);
  // 관리자 색상 설정의 공통 색(라이트 --nc-*, 다크 --nd-*). 저장한 색이 없으면 css/legal.css의 원래 색을 쓴다.
  function setColors(colors) {
    var root = doc.documentElement;
    Array.prototype.slice.call(root.style).forEach(function (name) { if (/^--n[cd]-/.test(name)) root.style.removeProperty(name); });
    [['light', '--nc-'], ['dark', '--nd-']].forEach(function (row) {
      var set = (colors && colors[row[0]]) || {};
      Object.keys(set).forEach(function (key) { if (/^\w+$/.test(key) && /^#[0-9a-f]{6}$/i.test(set[key])) root.style.setProperty(row[1] + key, set[key]); });
    });
  }
  global.addEventListener('message', function (event) {
    if (event.source !== global.parent || !event.data || event.data.type !== 'nine-story-theme') return;
    if (/^(dark|light)$/.test(event.data.theme) && global.name !== 'nine-story:' + event.data.theme) setTheme(event.data.theme);
    setColors(event.data.colors);
  });
  setTheme(mark[1]);
  // 뒤에 붙는 스타일까지 반영되도록 한 번 더 맞춘다.
  global.addEventListener('load', function () { setTheme(/dark$/.test(global.name) ? 'dark' : 'light'); });
  tell();

  /* 이야기 글(고르기 화면 learn/stories.html 제외): 블로그로 가는 링크를 '이야기 고르기'로 바꾸고, 마지막에 읽은 글을 이 기기에 남긴다.
     고르던 주제가 있으면 그 주제로 돌아간다(js/story-picker.js). */
  if (!here[1] || here[1] === 'stories') return;
  var back = doc.querySelector('.legal-back[href="' + SITE + '"]'), topic = '';
  try { topic = global.sessionStorage.getItem('nine-story-topic') || ''; } catch (e) { /* 저장을 막은 브라우저 */ }
  if (back) {
    back.href = 'stories.html' + (/^[a-z]+$/.test(topic) ? '#' + topic : '');
    back.textContent = '← 이야기 고르기';
  }
  try { global.localStorage.setItem('nine-story-last', JSON.stringify({ view: here[1], title: doc.title })); } catch (e) { /* 기록 없이도 읽는 데는 문제없다 */ }
})(window);
