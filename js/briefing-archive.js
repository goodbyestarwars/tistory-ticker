/* 마켓 브리핑 전체 기록 검색 (정적 색인만 조회; 원문/페이지네이션 보존) */
(function (global) {
  'use strict';
  var BASE = ((typeof NineAsset !== 'undefined' && NineAsset.base) || 'https://goodbyestarwars.github.io/tistory-ticker/');
  var ALIAS = {
    '현대상선':'HMM', '대우조선해양':'한화오션', '삼전':'삼성전자',
    '하닉':'SK하이닉스', '엔비디아':'NVIDIA', 'NVDA':'NVIDIA',
    '모더나':'Moderna', 'MRNA':'Moderna', '솔리다임':'Solidigm'
  };
  function norm(s) {
    return String(s == null ? '' : s).normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim();
  }
  function compact(s) { return norm(s).replace(/\s/g, ''); }
  function safe(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (x) {
      return {'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'}[x];
    });
  }
  function date(s) { return String(s || '').slice(0, 10); }
  // 2026-11-29 스토리보드형 목록: 요약 앞의 '기준일 … · … 발췌' 출처 메모는 옆 메모(기준일)로 보내고 카드에는 본문부터 보인다.
  // 기준일 문구가 앞쪽(80자 안)에 없으면 원문 요약을 그대로 둔다(추정해서 자르지 않음).
  function lead(summary) {
    var s = String(summary || '').replace(/\s+/g, ' ').trim();
    var m = s.search(/(기준일|분석 기준)\s+\d{4}\./);
    if (m < 0 || m > 80) return s;
    var rest = s.slice(m), last = rest.lastIndexOf(' · ', 320);
    if (last < 0) return s;
    var tail = rest.slice(last + 3).replace(/^.*?(발췌|주의|검증|있을 수 있음|기준)\s+/, '');
    return (s.slice(0, m) + tail).trim() || s;
  }
  function dayLabel(s) {
    var d = /^(\d{4})-(\d{2})-(\d{2})/.exec(date(s));
    return d ? Number(d[2]) + '월 ' + Number(d[3]) + '일' : '게시일 미확인';
  }
  function load(src) {
    return new Promise(function (resolve, reject) {
      if (global.NINE_BRIEFING_INDEX && /briefing-index\.js/.test(src)) { resolve(); return; }
      var pending = document.querySelector('script[data-briefing-index-preload]');
      if (pending && pending.src === src) {
        pending.addEventListener('load', function () { resolve(); });
        pending.addEventListener('error', function () { reject(new Error('검색 색인 다운로드 실패')); });
        return;
      }
      var node = document.createElement('script');
      node.src = src;
      node.async = true;
      node.onload = resolve;
      node.onerror = function () { node.remove(); reject(new Error('검색 색인 다운로드 실패')); };
      document.head.appendChild(node);
    });
  }
  function queryTokens(q) {
    return norm(q).split(/\s+/).filter(Boolean).slice(0, 8).map(function (part) {
      var real = ALIAS[part] || ALIAS[part.toUpperCase()] || part;
      return { raw: norm(part), canonical: norm(real) };
    });
  }
  function topicsOf(post) {
    // Legacy records may have no detected subject. A neutral document tag is
    // more truthful than inventing an event or claiming a related stock.
    return Array.isArray(post.topics) && post.topics.length ? post.topics : ['브리핑·해설'];
  }
  function tagHtml(post) {
    var tags = [];
    function tag(kind, value, attr, prefix) {
      if (!value) return;
      tags.push('<button type="button" class="ba-tag ba-tag-'+kind+'" '+attr+'="'+safe(value)+'"'
        +' aria-label="'+safe(prefix+' '+value+' 검색')+'"><span class="ba-tag-kind">'+safe(prefix)+'</span>'+safe(value)+'</button>');
    }
    topicsOf(post).slice(0, 2).forEach(function (t) { tag('topic', t, 'data-briefing-topic', '주제'); });
    (post.industries || []).slice(0, 2).forEach(function (t) { tag('industry', t, 'data-briefing-search', '산업'); });
    (post.themes || []).slice(0, 2).forEach(function (t) { tag('theme', t, 'data-briefing-search', '테마'); });
    (post.stocks || []).filter(function (s) { return s.role === 'primary' && s.name && s.code; }).slice(0, 3)
      .forEach(function (s) {
        tags.push('<button type="button" class="ba-stock" data-stock="'+safe(s.code)+'"'
          +' aria-label="'+safe(s.name+' 종목 검색')+'">'+safe(s.name)+' · '+safe(s.code)+'</button>');
      });
    return tags.join('');
  }
  function score(post, tokens) {
    if (!tokens.length) return 1;
    var title = norm(post.title);
    var excerpt = norm(post.summary);
    var topics = norm(topicsOf(post).concat(post.industries || [], post.themes || []).join(' '));
    var words = post.terms || [];
    var stocks = post.stocks || [];
    var total = 0;
    for (var i = 0; i < tokens.length; i++) {
      var q = tokens[i].raw, canonical = tokens[i].canonical;
      var pts = 0;
      if (title.indexOf(q) !== -1 || title.indexOf(canonical) !== -1) pts = 12;
      if (topics.indexOf(q) !== -1 || topics.indexOf(canonical) !== -1) pts = Math.max(pts, 7);
      if (excerpt.indexOf(q) !== -1 || excerpt.indexOf(canonical) !== -1) pts = Math.max(pts, 5);
      stocks.forEach(function (s) {
        if (norm(s.name) === canonical || norm(s.name) === q ||
            norm(s.code) === q || (s.aliases || []).some(function (v) { return norm(v) === q; })) {
          pts = Math.max(pts, s.role === 'primary' ? 14 : 8);
        }
      });
      if (!pts && q.length >= 2 && words.some(function (w) {
        return norm(w).indexOf(q) !== -1 || norm(w).indexOf(canonical) !== -1;
      })) pts = 2;
      // 제목의 띄어쓰기 차이만 보완; 무관한 본문 단어를 무작정 합치지 않는다.
      if (!pts && compact(title).indexOf(compact(q)) !== -1) pts = 9;
      if (!pts) return 0; // 모든 검색어가 각각 문서에 근거를 가져야 한다.
      total += pts;
    }
    return total;
  }
  // 첫 화면 가림(style.css의 html:not(.ba-settled))을 푼다.
  function settle() { document.documentElement.classList.add('ba-settled'); }
  function indexUrl() { return BASE + 'data/briefing-index.js?v=' + Math.floor(Date.now() / 600000); }
  function mount(opts) {
    var shelf = opts.shelf;
    var cards = opts.cards;
    var feed = opts.feed;
    if (!feed || !shelf || feed.querySelector('#briefing-search-app')) return;
    var panel = document.createElement('section');
    panel.id = 'briefing-search-app';
    panel.className = 'ba-app';
    panel.innerHTML = '<div class="ba-search-row">' +
      '<form class="ba-query" role="search" autocomplete="off">' +
      '<input type="search" class="ba-input" aria-label="전체 브리핑 검색" placeholder="예: 한화오션, 042660, 방산 해운, 2차전지" />' +
      '<button type="submit" class="ba-submit">검색</button></form>' +
      // 2026-12-08 사용자 지시(화면 표시): 주제·정렬은 검색 버튼 오른쪽, '전체 N건 · 색인 · 초기화'는 그 아래 오른쪽 끝.
      '<div class="ba-controls"><label class="ba-month-control" hidden>월별 <input type="month" class="ba-month" aria-label="게시일 또는 기준일의 연월" /></label>' +
      '<label>주제 <select class="ba-topic" aria-label="브리핑 주제"><option value="">전체 주제</option></select></label>' +
      '<label>정렬 <select class="ba-sort" aria-label="정렬 기준"><option value="recent">최신순</option><option value="relevance">관련도순</option><option value="oldest">오래된순</option></select></label></div>' +
      '</div>' +
      '<div class="ba-state-row"><div class="ba-index-state" role="status" aria-live="polite">전체 기록을 불러오는 중…</div>' +
      '<button type="button" class="ba-reset">초기화</button></div>' +
      '<div class="ba-result-header"><strong class="ba-count"></strong><small>한 글에 여러 종목·산업이 연결될 수 있습니다.</small></div>' +
      '<div class="ba-results" aria-live="polite"></div>' +
      '<button type="button" class="ba-more" hidden>더 보기</button>' +
      '<p class="ba-footnote">게시일과 본문에 명시된 기준일은 구분합니다. 사건일을 추정해 확정 날짜로 표시하지 않습니다. 종목은 실제 본문 언급 기준이며 산업 분류는 탐색용입니다.</p>';
    feed.insertBefore(panel, shelf);
    var state = panel.querySelector('.ba-index-state');
    var form = panel.querySelector('.ba-query');
    var input = panel.querySelector('.ba-input');
    var month = panel.querySelector('.ba-month');
    var topic = panel.querySelector('.ba-topic');
    var sort = panel.querySelector('.ba-sort');
    var count = panel.querySelector('.ba-count');
    var results = panel.querySelector('.ba-results');
    var more = panel.querySelector('.ba-more');
    var pagination = feed.querySelector(':scope > .pagination');
    var index = null, shown = 0, matches = [];
    // 한 장면 = 글 카드(날짜·제목·요약) + 옆 메모(기준일·주제/산업/테마·제목 확인 종목). 메모의 버튼은 기존 검색 연결을 그대로 쓴다.
    function resultCard(p) {
      var verified = /^https:\/\/ghlee\.tistory\.com\/\d+$/.test(p.url);
      var u = verified ? p.url : '';
      var html = '<article class="ba-item ba-scene"><a class="ba-card" href="' + safe(u || '#') + '">' +
        '<time datetime="' + safe(date(p.publishedAt)) + '">' + safe(dayLabel(p.publishedAt)) + '</time>' +
        '<span class="ba-title">' + safe(p.title) + '</span>' +
        '<span class="ba-excerpt">' + safe(lead(p.summary) || '원문에서 내용을 확인하세요.') + '</span></a>' +
        '<aside class="ba-note">';
      if (p.pending) html += '<span class="ba-note-line">새 글 · 검색 색인 반영 전</span>';
      if (p.referenceDate) html += '<span class="ba-note-line"><span class="ba-note-k">본문 기준일</span>' + safe(String(p.referenceDate).replace(/-/g, '.')) + '</span>';
      html += '<div class="ba-tags">' + tagHtml(p) + '</div></aside></article>';
      return html;
    }
    // 장면 묶음: 날짜순이면 게시 월, 관련도순이면 한 묶음. 더 보기로 이어 붙일 때 같은 달은 같은 묶음에 넣는다.
    function groupOf(p) {
      if (sort.value === 'relevance') return { key: 'rel', label: '관련도순', sub: '' };
      var d = /^(\d{4})-(\d{2})/.exec(date(p.publishedAt));
      return d ? { key: d[0], label: Number(d[2]) + '월', num: String(Number(d[2])), sub: d[1] } : { key: 'none', label: '날짜 미확인', sub: '' };
    }
    function update() {
      if (!index) return;
      var tokens = queryTokens(input.value);
      var m = month.value, t = topic.value;
      matches = index.posts.map(function (p) {
        var s = score(p, tokens);
        return { post:p, rank:s };
      }).filter(function (x) {
        var p = x.post;
        return x.rank > 0 && (!m || date(p.publishedAt).slice(0,7) === m || date(p.referenceDate).slice(0,7) === m) &&
          (!t || topicsOf(p).indexOf(t) !== -1);
      });
      matches.sort(function (a,b) {
        if (sort.value === 'relevance' && b.rank !== a.rank) return b.rank-a.rank;
        var x = date(a.post.publishedAt), y = date(b.post.publishedAt);
        return sort.value === 'oldest' ? x.localeCompare(y) : y.localeCompare(x);
      });
      shown = 0;
      results.innerHTML = '';
      append();
      count.textContent = '전체 ' + index.posts.length + '건 중 ' + matches.length + '건';
    }
    function append() {
      var part = matches.slice(shown, shown + 15);
      if (!part.length && shown === 0) results.innerHTML = '<p class="ba-empty">검색 결과가 없습니다. 다른 단어 또는 기간을 입력해 보세요.</p>';
      part.forEach(function (x) {
        var g = groupOf(x.post), last = results.lastElementChild;
        if (!last || last.getAttribute('data-group') !== g.key) {
          last = document.createElement('section');
          last.className = 'ba-group';
          last.setAttribute('data-group', g.key);
          // 한글 세로 라벨은 옆으로 눕히지 않고 위에서 아래로 세운다(숫자는 한 칸에 묶음).
          last.innerHTML = '<div class="ba-month-label" aria-hidden="true"><span class="ba-month-sticky"><b class="ba-month-name">' +
            (g.num ? '<i>' + safe(g.num) + '</i>월' : safe(g.label)) + '</b>' +
            (g.sub ? '<small>' + safe(g.sub) + '</small>' : '') + '</span></div><div class="ba-flow"></div>';
          last.setAttribute('aria-label', (g.sub ? g.sub + '년 ' : '') + g.label);
          results.appendChild(last);
        }
        last.querySelector('.ba-flow').insertAdjacentHTML('beforeend', resultCard(x.post));
      });
      shown += part.length;
      more.hidden = shown >= matches.length;
    }
    function fallback(error) {
      settle();
      panel.classList.add('ba-fallback');
      state.textContent = '전체 색인 미제공 · 현재 페이지에서만 검색';
      panel.querySelector('.ba-controls').hidden = true;
      panel.querySelector('.ba-result-header').hidden = true;
      panel.querySelector('.ba-footnote').hidden = true;
      results.hidden = true;
      more.hidden = true;
      shelf.hidden = false;
      if (pagination) pagination.hidden = false;
      function filter() {
        var q = norm(input.value), visible = 0;
        cards.forEach(function (card) {
          var matched = !q || norm(card.textContent).indexOf(q) >= 0;
          card.hidden = !matched;
          if (matched) visible++;
        });
        var empty = shelf.querySelector('.briefing-shelf-empty');
        if (empty) empty.hidden = !!visible;
        state.textContent = '현재 페이지 ' + visible + '건 (전체 색인 연결 필요)';
      }
      input.addEventListener('input', filter);
      form.addEventListener('submit', function (e) { e.preventDefault(); filter(); });
      if (error && global.console) console.warn('[BriefingArchive]', error.message || error);
    }
    // 색인 파일 주소가 고정이면 브라우저가 이전 색인을 다시 써서 새 글이 늦게 보인다. 10분 단위로 주소를 바꿔 새로 받는다.
    load(indexUrl()).then(function () {
      index = global.NINE_BRIEFING_INDEX;
      if (!index || index.schemaVersion !== 1 || !Array.isArray(index.posts) || !index.posts.length) {
        throw new Error('검색 색인 계약 오류');
      }
      // 색인은 하루 한 번 만든다. 그사이 올라온 새 글(현재 목록 카드에는 있으나 색인에 없는 글)이
      // 선반을 숨기면서 사라지지 않도록 제목·게시일·원문 링크만으로 목록 맨 앞에 더한다(2026-11-20 1315번 누락).
      var known = {};
      index.posts.forEach(function (p) { known[String(p.id)] = true; });
      var fresh = [];
      (cards || []).forEach(function (card) {
        var m = /^\/(\d+)$/.exec(card.getAttribute('data-url') || '');
        var titleEl = card.querySelector('.post-title');
        if (!m || known[m[1]] || !titleEl) return;
        var d = /(\d{4})\.\s*(\d{1,2})\.\s*(\d{1,2})/.exec((card.querySelector('.post-date') || {}).textContent || '');
        fresh.push({ id: m[1], url: 'https://ghlee.tistory.com/' + m[1], title: titleEl.textContent.trim(),
          publishedAt: d ? d[1] + '-' + ('0' + d[2]).slice(-2) + '-' + ('0' + d[3]).slice(-2) + 'T00:00:00+09:00' : '',
          summary: '', pending: true });
        known[m[1]] = true;
      });
      if (fresh.length) index = { schemaVersion: index.schemaVersion, generatedAt: index.generatedAt, posts: fresh.concat(index.posts) };
      shelf.hidden = true;
      if (pagination) pagination.hidden = true;
      var topics = {};
      index.posts.forEach(function (p) { topicsOf(p).forEach(function (t) { topics[t] = true; }); });
      Object.keys(topics).sort().forEach(function (t) {
        var opt = document.createElement('option'); opt.value = t; opt.textContent = t; topic.appendChild(opt);
      });
      state.textContent = '전체 ' + index.posts.length + '건 · 색인 ' + date(index.generatedAt);
      var args = new URLSearchParams(global.location.search);
      input.value = args.get('briefing') || '';
      if (input.value) sort.value = 'relevance';
      form.addEventListener('submit', function (e) { e.preventDefault(); update(); });
      input.addEventListener('input', update);
      month.addEventListener('change', update);
      topic.addEventListener('change', update);
      sort.addEventListener('change', update);
      panel.querySelector('.ba-reset').addEventListener('click', function () {
        input.value = ''; month.value = ''; topic.value = ''; sort.value = 'recent'; update(); input.focus();
      });
      results.addEventListener('click', function (e) {
        var topicTag = e.target.closest('[data-briefing-topic]');
        var searchTag = e.target.closest('[data-briefing-search]');
        var stockTag = e.target.closest('.ba-stock');
        if (topicTag) {
          input.value = ''; month.value = ''; topic.value = topicTag.getAttribute('data-briefing-topic');
          sort.value = 'recent'; update(); return;
        }
        if (!searchTag && !stockTag) return;
        input.value = searchTag ? searchTag.getAttribute('data-briefing-search') : stockTag.getAttribute('data-stock');
        month.value = ''; topic.value = ''; sort.value = 'relevance'; update();
        input.focus();
      });
      more.addEventListener('click', append);
      update();
      settle();
    }).catch(fallback);
  }
  global.NineBriefingArchive = { mount:mount, score:score, topicsOf:topicsOf, tagHtml:tagHtml };
})(window);
