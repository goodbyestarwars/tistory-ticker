/**
 * 9bolt 스킨 공통 스크립트 (git 관리)
 * 원래 skin.html 하단 인라인 <script> 블록에 있던 코드를 그대로 이전한 것.
 * 수정 후 push하면 GitHub Pages 캐시(최대 10분) 지나 블로그에 반영된다.
 *
 * skin.html에는 다음만 남아 있어야 함:
 *  - head의 다크모드/폰트 조기 적용 스크립트 (FOUC 방지 - 외부화 금지)
 *  - head의 full-width-page 경로 감지 스크립트
 *  - 피드의 pinnedNotice 스크립트 (피드 마크업과 한 몸)
 *  - 이 파일과 skin-menu.js를 불러오는 <script src> 두 줄
 *
 * 포함 기능: iframe 모드 / 다크모드 / 카테고리 파싱·필터 탭 /
 * 아티클 모달 / 공유·더보기 / 표 스크롤 래핑 / 요약 줄바꿈 / 모바일 드로어·검색
 *
 * 2026-07-17(9차): KRX 공시 티커 fetch/파싱/렌더 로직을 js/quick-indices.js로 옮겼다
 * (관심지수 바의 "긴급속보" 패널로 흡수) - 이 파일에서는 제거됨.
 *
 * 2026-07-22: 증시캘린더(구글 캘린더 위젯)를 이 파일의 중앙 모달(openCalendarModal)
 * 방식에서 독립 페이지(js/stock-calendar.js, #stock-calendar 마운트)로 옮겼다 - 여기
 * 있던 openCalendarModal/initCalendarWidget은 삭제됨.
 */
/* 2026-08-30: skin-ready는 더 이상 화면을 가리지 않는다(근거는 skin.html의
   #initial-paint-guard 주석). style.css가 배경 토큰을 확정하는 데 이 클래스를 쓰고,
   skin.html이 아직 옛 버전인 티스토리 스킨에서도 클래스가 붙도록 여기서도 붙인다.
   가릴 게 없으니 기다리지 않고 즉시 붙인다. */
document.documentElement.classList.add('skin-ready');

/* ── 다크모드 토글 (조기 적용 스크립트는 head에 있음) ──
   헤더 공통 기능이라 화면 접근 판정과 무관하게 바로 연결한다. 아래 start() 안에 있을 때는
   대시보드 초기화가 막히는 비회원 홈에서 버튼이 동작하지 않았다(2026-11-12). */
(function () {
  var btn = document.getElementById('darkModeBtn');
  if (!btn) return;
  // 2026-12-24 유리 토글의 해·달 아이콘(skin.html은 고정본이라 여기서 넣는다, 모양은 css/ui-system.css)
  btn.insertAdjacentHTML('beforeend',
    '<span class="ndt-ic ndt-sun" aria-hidden="true"><svg viewBox="0 0 24 24"><circle class="ndt-core" cx="12" cy="12" r="4.4"/><path d="M12 2.5v2.4M12 19.1v2.4M2.5 12h2.4M19.1 12h2.4M5.3 5.3l1.7 1.7M17 17l1.7 1.7M5.3 18.7 7 17M17 7l1.7-1.7"/></svg></span>'
    + '<span class="ndt-ic ndt-moon" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M20 14.6A8.6 8.6 0 0 1 9.4 4a8.6 8.6 0 1 0 10.6 10.6z"/></svg></span>');
  btn.addEventListener('click', function () {
    var on = document.documentElement.classList.toggle('dark');
    try { localStorage.setItem('bolt-dark', on ? '1' : '0'); } catch (e) {}
  });
})();

/* ── 이야기 글 그래프 색(2027-01-01 사용자 지시, 이야기 시리즈 공통) ──
   청록 글자는 검정, 막대는 회색이고 강조한 막대만 검정, 한 가지 색뿐인 단독 그래프는 검정으로 보인다.
   단독 막대그래프가 시간 순서면 막대 대신 선으로 그린다. +·-가 붙은 상승/하락 막대의 빨강·파랑은 뜻이 있어 그대로 둔다.
   글마다 색이 인라인으로 박혀 있어 CSS로는 못 바꾼다. 모양은 css/briefing-post.css .nbp-bar·.nbp-line, 원본 글은 바뀌지 않는다. */
window.NineStoryCharts = (function () {
  function rgb(color) {
    var m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec((color || '').trim()), h = m && m[1];
    if (h) { if (h.length === 3) h = h.replace(/./g, '$&$&'); return [0, 2, 4].map(function (i) { return parseInt(h.substr(i, 2), 16); }); }
    m = /^rgb\((\d+), ?(\d+), ?(\d+)\)$/.exec(color || '');
    return m ? [+m[1], +m[2], +m[3]] : null;
  }
  // 'gray'(무채색·아주 어두운 색), 'teal'(청록), 'color'(그 밖의 색), null(색 아님)
  function kind(color) {
    var c = rgb(color);
    if (!c) return null;
    var max = Math.max.apply(null, c), d = max - Math.min.apply(null, c);
    if (d / (max || 1) <= .2 || max <= 0x40) return 'gray';
    var hue = 60 * (max === c[0] ? ((c[1] - c[2]) / d + 6) % 6 : max === c[1] ? (c[2] - c[0]) / d + 2 : (c[0] - c[1]) / d + 4);
    return hue >= 160 && hue <= 200 ? 'teal' : 'color';
  }
  // 시간 순서 이름표: 첫 칸이 날짜이고 셋 중 둘 이상이 날짜. '2020 → 2022' 같은 구간 비교는 아니다.
  function isTimeline(labels) {
    function dated(s) { return /^\s*(작년|올해|연초|연말|(19|20)\d{2}|\d{2}\.\d{1,2}|\d{1,2}(월|\/\d))/.test(s) && !/[→➔]/.test(s); }
    return labels.length >= 3 && dated(labels[0]) && labels.filter(dated).length * 3 >= labels.length * 2;
  }
  function text(el) { return (el.textContent || '').replace(/\s+/g, ' ').trim(); }
  function line(rows) {
    var sizes = rows.map(function (r) { return r.size; }), n = rows.length;
    var min = Math.min.apply(null, sizes), max = Math.max.apply(null, sizes);
    var box = document.createElement('div'), plot = document.createElement('div'), axis = document.createElement('div');
    function spot(r, i) { return [(i + .5) / n * 100, max > min ? 76 - (r.size - min) / (max - min) * 54 : 50]; }
    box.className = 'nbp-line'; plot.className = 'nbp-line-plot'; axis.className = 'nbp-line-axis';
    axis.style.gridTemplateColumns = 'repeat(' + n + ', minmax(0, 1fr))';
    plot.innerHTML = '<svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><polyline points="' + rows.map(function (r, i) {
      return spot(r, i).map(function (v) { return v.toFixed(2); }).join(',');
    }).join(' ') + '"/></svg>';
    rows.forEach(function (r, i) {
      var at = spot(r, i);
      var dot = document.createElement('span'), name = document.createElement('span');
      dot.className = 'nbp-line-dot'; dot.style.left = at[0] + '%'; dot.style.top = at[1] + '%';
      dot.title = r.label + ' ' + r.value;
      // 이웃이 더 높으면 숫자를 점 아래에 둬서 선과 겹치지 않게 한다.
      if ([rows[i - 1], rows[i + 1]].reduce(function (sum, near) { return near ? sum + near.size - r.size : sum; }, 0) > 0) dot.classList.add('is-low');
      name.textContent = r.label;
      // 점이 많으면 처음·끝·최고·최저만 적는다.
      if (n <= 8 || !i || i === n - 1 || r.size === max || r.size === min) {
        var value = document.createElement('b'); value.textContent = r.value; dot.appendChild(value);
      } else name.className = 'is-quiet';
      plot.appendChild(dot); axis.appendChild(name);
    });
    box.appendChild(plot); box.appendChild(axis);
    return box;
  }
  function apply(body) {
    var each = function (selector, fn) { Array.prototype.forEach.call(body.querySelectorAll(selector), fn); };
    // 글자: 청록만 지워 본문·표의 검정을 따르게 한다(상승 빨강·하락 파랑은 그대로).
    each('[style]', function (el) { if (!el.closest('svg') && kind(el.style.color) === 'teal') el.style.removeProperty('color'); });
    // 그림(SVG) 선 그래프: 색이 한 가지뿐이면 검정. 여러 계열을 색으로 나눈 그림은 그대로.
    each('svg', function (svg) {
      var marks = [], colors = {};
      Array.prototype.forEach.call(svg.querySelectorAll('[fill], [stroke]'), function (el) {
        ['fill', 'stroke'].forEach(function (a) {
          var value = el.getAttribute(a), k = kind(value);
          if (k === 'teal' || k === 'color') { marks.push([el, a]); colors[value.toLowerCase()] = 1; }
        });
      });
      if (!svg.querySelector('polyline, path') || Object.keys(colors).length !== 1) return;
      marks.forEach(function (m) { m[0].setAttribute(m[1], 'var(--nbp-ink)'); });
    });
    // 막대: 색이 칠해진 빈 칸(폭 %)을 같은 상자끼리 묶어 판단한다. 표 안의 막대는 제외.
    var panels = [];
    each('div[style], span[style], i[style]', function (bar) {
      var size = parseFloat(/%/.test(bar.style.width) ? bar.style.width : /%/.test(bar.style.flexBasis) ? bar.style.flexBasis : '');
      if (!(size >= 0) || !kind(bar.style.backgroundColor) || text(bar) || bar.closest('table, svg')) return;
      var row = bar.parentElement;
      while (row !== body && !text(row)) row = row.parentElement;
      if (row === body || row.children.length < 2) return;
      var group = panels.filter(function (p) { return p.el === row.parentElement; })[0];
      if (!group) panels.push(group = { el: row.parentElement, rows: [] });
      group.rows.push({ row: row, bar: bar, size: size, color: bar.style.backgroundColor, label: text(row.firstElementChild), value: text(row.lastElementChild),
        said: Array.prototype.map.call(row.children, text).join(' ') });
    });
    panels.forEach(function (p) {
      var rows = p.rows, count = {};
      rows.forEach(function (r) { count[r.color] = (count[r.color] || 0) + 1; });
      var base = Object.keys(count).sort(function (a, b) { return count[b] - count[a]; })[0], single = Object.keys(count).length === 1;
      // 상승/하락 막대(값에 + 또는 -)는 색이 뜻이라 그대로 둔다.
      if (kind(base) !== 'teal' && rows.some(function (r) { return /(^|\s)[+\-−–]\s?\d/.test(r.said); })) return;
      var oneEach = rows.every(function (r, i) { return !i || r.row !== rows[i - 1].row; });
      if (single && oneEach && isTimeline(rows.map(function (r) { return r.label; }))) {
        p.el.insertBefore(line(rows), rows[0].row);
        rows.forEach(function (r) { r.row.remove(); });
        return;
      }
      rows.forEach(function (r) {
        r.bar.style.removeProperty('background'); r.bar.style.removeProperty('background-color');
        r.bar.classList.add('nbp-bar');
        if (single || (r.color !== base && kind(r.color) !== 'gray')) r.bar.classList.add('nbp-bar-on');
      });
    });
  }
  return { kind: kind, isTimeline: isTimeline, apply: apply };
})();

/* ── 마켓 브리핑 글 본문 공통 디자인(2026-11-20) ──
   글마다 제목·표에 박힌 장식용 인라인 스타일(검은 굵은 윗줄·회색 배경·고정 글자색)은 CSS 파일보다 우선해서,
   !important를 쌓는 대신 장식 속성만 지우고 css/briefing-post.css를 입힌다.
   정렬·너비·줄바꿈 같은 배치 속성, 상승/하락 색 글자, 그림(SVG)은 그대로 둔다. 원본 글은 바뀌지 않는다. */
window.NineStyleBriefingPost = function styleBriefingPost() {
  var badge = document.querySelector('.post-single-header .post-cat-badge');
  var body = document.querySelector('.post-single-body .contents_style');
  if (!badge || !body || badge.textContent.replace(/\s+/g, ' ').trim() !== '마켓 브리핑') return;
  if (body.classList.contains('nine-briefing-post')) return;
  // 2026-12-12 "다른 css 뜨고 SKT가 뜬다": 전용 CSS를 배치 작업보다 먼저 요청하고, 다 받을 때까지 html.nbp-wait로 본문을 가린다
  // (style.css가 가림, 3초 뒤에는 CSS와 상관없이 보임).
  if (!document.querySelector('link[data-briefing-post-css]')) {
    var postCss = document.createElement('link');
    postCss.rel = 'stylesheet';
    postCss.href = 'https://goodbyestarwars.github.io/tistory-ticker/css/briefing-post.css?v=20270101-mono-chart';
    postCss.setAttribute('data-briefing-post-css', '1');
    var html = document.documentElement, done = function () { html.classList.remove('nbp-wait'); };
    html.classList.add('nbp-wait');
    postCss.addEventListener('load', done, { once: true });
    postCss.addEventListener('error', done, { once: true });
    setTimeout(done, 3000);
    document.head.appendChild(postCss);
  }
  var DECOR = ['background', 'background-color', 'border', 'border-top', 'border-bottom', 'border-left', 'border-right',
    'font-family', 'font-size', 'font-weight', 'margin', 'padding', 'color'];
  function strip(el, props) { props.forEach(function (p) { el.style.removeProperty(p); }); if (!el.getAttribute('style')) el.removeAttribute('style'); }
  // 검정·짙은 회색 글자(#000~#777 무채색)는 다크 모드에서 안 보이므로 지운다. 파랑·빨강 등 색 있는 글자(상승/하락·강조)는 둔다.
  function neutralInk(el) {
    var m = /^rgb\((\d+), ?(\d+), ?(\d+)\)$/.exec(el.style.color);
    if (!m) return false;
    var r = +m[1], g = +m[2], b = +m[3];
    return Math.max(r, g, b) - Math.min(r, g, b) <= 12 && Math.max(r, g, b) <= 0x77;
  }
  function isBold(el) { var w = el.style.fontWeight; return w === 'bold' || +w >= 600; }
  function text(el) { return (el.textContent || '').replace(/\s+/g, ' ').trim(); }
  var all = Array.prototype.filter.call(body.querySelectorAll('*'), function (el) { return !el.closest('svg'); });

  // 1) 글자 모양: 글마다 박힌 글꼴·자간·장평을 지워 사이트 본문 글꼴 한 가지로 읽히게 한다(2026-11-29 "장평 자간").
  //    13px 이하 작은 글자(기준일·주석)는 공통 주석 모양으로, 그 밖의 고정 글자 크기는 본문 크기로 돌린다.
  all.forEach(function (el) {
    if (!el.style) return;
    var size = parseFloat(el.style.fontSize);
    if (size && size <= 13 && /^(P|DIV|SPAN|SMALL|LI|UL|OL)$/.test(el.tagName)) el.classList.add('nbp-note');
    if (el.classList.contains('nbp-note') && /^rgb\((\d+), ?\1, ?\1\)$/.test(el.style.color)) strip(el, ['color']); // 회색 주석색은 공통 회색으로
    strip(el, ['font-family', 'letter-spacing', 'font-stretch', 'word-spacing', 'transform']);
    if (size && !/^(H2|H3|H4)$/.test(el.tagName)) strip(el, ['font-size']);
    if (neutralInk(el)) strip(el, ['color']);
    // 2026-12-16 사용자("장평·문단 간격 다시 보고"): 문단마다 박힌 여백·줄간격(4~17px로 제각각)은 지우고 공통 문단 간격(1em)을 쓴다.
    // 표·그림·차트 상자 안의 배치용 여백은 그대로 둔다.
    if (/^(P|LI|UL|OL)$/.test(el.tagName) && !el.closest('table, .ma-panel')) strip(el, ['margin', 'margin-top', 'margin-bottom', 'line-height', 'list-style', 'list-style-type', 'padding-left']);
    // 티스토리 기본 CSS가 #tt-body-page p[data-ke-size]·h2[data-ke-size]로 크기·굵기를 ID 우선순위로 고정한다(!important 없이 못 이김).
    // 편집기 표시용 속성이라 화면에서만 떼어 공통 크기를 쓴다(원본 글은 그대로).
    if (/^(P|H2|H3|H4)$/.test(el.tagName)) el.removeAttribute('data-ke-size');
    if (el.tagName === 'UL') el.removeAttribute('data-ke-list-type'); // 같은 이유로 글머리 동그라미(#tt-body-page ul[data-ke-list-type])도 뗀다. 번호 목록(ol)은 그대로.
    // 차트 상자(.ma-panel)의 인라인 바깥 여백·선은 공통 그래프 상자 모양으로 바꾼다(안쪽 차트 배치는 그대로).
    if (el.classList.contains('ma-panel')) strip(el, ['width', 'max-width', 'margin', 'padding', 'border', 'border-top', 'border-bottom']);
  });

  // 2) 제목: h2·h3과, 글에서 제목처럼 쓴 '칸 하나짜리 표'(Q1. …)를 같은 제목 띠로 맞춘다.
  body.querySelectorAll('h2, h3, h4').forEach(function (h) { if (!h.closest('svg')) strip(h, DECOR); });
  body.querySelectorAll('table').forEach(function (t) {
    var cells = t.querySelectorAll('td, th');
    if (cells.length !== 1 || t.querySelectorAll('tr').length !== 1) return;
    var c = cells[0], s = text(c);
    if (!s || s.length > 120 || c.querySelector('img, table, svg')) return;
    // 안에 이미 h2/h3가 있으면 표 상자만 걷어 내고 그 제목을 그대로 쓴다(상자 안 제목 띠 이중 방지).
    if (c.querySelector('h2, h3, h4')) {
      t.classList.add('nbp-heading-wrap');
      t.setAttribute('role', 'presentation');
      strip(t, ['background', 'background-color', 'padding', 'border', 'border-collapse', 'margin']);
      strip(c, DECOR);
      return;
    }
    if (!isBold(c) && !c.style.backgroundColor && !c.querySelector('b, strong')) return;
    t.classList.add('nbp-heading');
    strip(t, ['border-collapse', 'margin', 'border']);
    t.setAttribute('role', 'presentation');
    strip(c, DECOR);
  });

  // 제목 앞 번호(1. ② 등)는 숨김 칸(.nbp-hnum)으로 감싼다(2026-12-10 "제목에 번호 붙이지 않는다", 2026-12-16 "② 제목 부분 삭제").
  // 글자는 지우지 않는다. Q1 같은 질문 번호와 1-1. 같은 하위 번호는 그대로.
  var HNUM = /^\s*(?:[①-⑳]|\d{1,2}[.)](?![\d)]))\s*/;
  function hideHeadNum(h) {
    if (h.querySelector('.nbp-hnum')) return;
    var walker = document.createTreeWalker(h, NodeFilter.SHOW_TEXT), tn;
    while ((tn = walker.nextNode()) && !tn.textContent.trim()) {}
    var m = tn && HNUM.exec(tn.textContent);
    if (!m || text(h).length <= m[0].trim().length + 1) return;
    tn.splitText(m[0].length);
    var num = document.createElement('span'); num.className = 'nbp-hnum'; num.textContent = tn.textContent;
    tn.parentNode.replaceChild(num, tn);
  }
  // 옛 글의 '굵은 글자 한 줄' 소제목(4. 왜 이랬나 / Q3. …)은 h3와 같은 소제목 모양으로 맞춘다.
  body.querySelectorAll('p').forEach(function (p) {
    var only = p.children.length === 1 && /^(B|STRONG)$/.test(p.firstElementChild.tagName) ? p.firstElementChild : null;
    var s = text(p);
    if (!only || text(only) !== s || s.length > 60 || !/^(\d{1,2}[.)]|Q\d{1,2}[.)]?|[①-⑳])\s*\S/.test(s)) return;
    p.classList.add('nbp-subhead');
    strip(p, DECOR);
    hideHeadNum(p);
  });

  // 질문 목록(2026-12-02 "Q 형식도 너무 달라"): 글 앞의 Q1~Qn 목록은 글마다 글머리표 목록·<strong>Q1.</strong> 목록·줄바꿈 상자로 달랐다.
  // 'Q숫자'로 시작하는 줄이 2개 이상인 목록/상자를 같은 질문 목록 모양(.nbp-qlist)으로 보이고, 줄 맨 앞 번호만 .nbp-qnum으로 감싼다(글자는 그대로).
  var QNUM = /^(\s*)(Q\d{1,2}[.)]?)(?=\s|$)/;
  function lineStart(node) {
    var p = node.previousSibling;
    while (p && p.nodeType === 3 && !p.textContent.trim()) p = p.previousSibling;
    return !p || p.nodeName === 'BR';
  }
  function markQ(container) {
    var count = 0;
    var walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT);
    var nodes = [];
    while (walker.nextNode()) nodes.push(walker.currentNode);
    nodes.forEach(function (n) {
      var m = QNUM.exec(n.textContent);
      if (!m) return;
      var host = n.parentNode;
      if (/^(B|STRONG)$/.test(host.nodeName) && host.textContent.trim() === m[2]) {
        // <strong>Q1.</strong> 형태: 굵은 글자 자체가 번호다.
        if (!lineStart(host)) return;
        host.classList.add('nbp-qnum'); count++; return;
      }
      if (!lineStart(n)) return;
      var rest = n.splitText(m[1].length + m[2].length);
      var num = document.createElement('span');
      num.className = 'nbp-qnum';
      num.textContent = m[2];
      n.textContent = m[1];
      host.insertBefore(num, rest);
      count++;
    });
    return count;
  }
  function qLines(el) {
    return (el.innerText || el.textContent || '').split('\n').filter(function (s) { return /^\s*Q\d{1,2}[.)]?\s/.test(s); }).length;
  }
  body.querySelectorAll('ul, ol, div, p').forEach(function (el) {
    if (el.closest('svg, table, .nbp-qlist') || /^(H\d)$/.test(el.tagName)) return;
    if (/^(UL|OL)$/.test(el.tagName)) {
      var items = el.querySelectorAll(':scope > li');
      var qs = Array.prototype.filter.call(items, function (li) { return /^\s*Q\d{1,2}[.)]?\s/.test(li.textContent); });
      if (qs.length < 2 || qs.length !== items.length) return;
    } else {
      // 줄바꿈 상자: 안에 다른 상자·목록이 없고 Q로 시작하는 줄이 2개 이상
      if (el.querySelector('div, ul, ol, table, p') || qLines(el) < 2) return;
    }
    if (markQ(el) >= 2) el.classList.add('nbp-qlist');
  });

  // 3) 표: 장식만 지우되 머리줄·행 이름 칸의 굵기는 클래스로 남기고, 날짜처럼 짧은 칸은 한 글자씩 꺾이지 않게 한다.
  body.querySelectorAll('table:not(.nbp-heading):not(.nbp-heading-wrap)').forEach(function (t) {
    // 2026-12-06: 620px 표와 680px 바깥 상자의 고정 폭을 풀어 본문 오른쪽 끝까지 채운다.
    strip(t, ['width', 'max-width']);
    t.removeAttribute('width');
    var wrap = t.parentElement;
    if (wrap.tagName !== 'DIV' || wrap.children.length !== 1) {
      wrap = document.createElement('div');
      t.parentNode.insertBefore(wrap, t);
      wrap.appendChild(t);
    }
    while (wrap !== body && wrap.tagName === 'DIV' && wrap.children.length === 1 && wrap.contains(t)) {
      strip(wrap, ['width', 'max-width', 'min-width', 'margin', 'padding', 'border', 'background', 'background-color']);
      wrap.classList.add('nbp-table-wrap');
      wrap = wrap.parentElement;
    }
    var rows = t.querySelectorAll('tr');
    rows.forEach(function (tr, i) {
      var cells = tr.querySelectorAll('td, th');
      var headRow = cells.length > 1 && (i === 0 && (tr.style.backgroundColor ||
        Array.prototype.every.call(cells, function (c) { return c.tagName === 'TH' || isBold(c) || c.style.backgroundColor; })));
      if (headRow) tr.classList.add('nbp-head');
      strip(tr, ['background', 'background-color']);
      cells.forEach(function (c) {
        if (!headRow && (c.tagName === 'TH' || isBold(c))) c.classList.add('nbp-strong');
        var s = text(c);
        if (s && s.length <= 12 && !/\s.*\s/.test(s)) c.classList.add('nbp-nowrap');
        else strip(c, ['white-space']);
        strip(c, ['text-align', 'vertical-align', 'padding', 'font-size', 'line-height']);
        if (c.tagName === 'TH') strip(c, DECOR);
        else { strip(c, DECOR.filter(function (p) { return p !== 'color'; })); if (neutralInk(c)) strip(c, ['color']); }
      });
    });
  });
  body.querySelectorAll('b, strong').forEach(function (b) { if (neutralInk(b)) strip(b, ['color']); });

  window.NineStoryCharts.apply(body);

  // 4) 상자·가로줄: 검은 테두리 상자는 공통 옅은 패널, 굵은 가로줄은 공통 얇은 선.
  body.querySelectorAll('div[style]').forEach(function (d) {
    if (d.closest('svg')) return;
    // 시간순 흐름 상자의 왼쪽 시각 칸: 고정 너비(flex)는 두고 배경만 공통 패널로 바꾼다.
    if (d.style.flex && d.style.backgroundColor) { strip(d, ['background', 'background-color']); d.classList.add('nbp-label'); return; }
    var framed = /solid/.test(d.style.border || d.style.borderTop || d.style.borderLeft || '') ;
    // 노란 포스트잇(배경색+그림자, 2026-12-02 "포스트잇 효과 없애줘")처럼 테두리 없이 배경·그림자로 만든 강조 상자도 같은 패널로 바꾼다.
    var tinted = d.style.backgroundColor && !/^(transparent|rgba\(0, 0, 0, 0\)|rgb\(255, 255, 255\))$/.test(d.style.backgroundColor);
    var lifted = !!d.style.boxShadow && d.style.boxShadow !== 'none';
    if ((framed && (d.style.backgroundColor || d.style.padding)) || ((tinted || lifted) && d.style.padding)) {
      strip(d, ['background', 'background-color', 'border', 'border-top', 'border-bottom', 'border-left', 'border-right', 'padding', 'margin', 'border-radius', 'box-shadow', 'transform', 'rotate']);
      d.classList.add('nbp-box');
    }
  });
  body.querySelectorAll('hr').forEach(function (hr) { hr.removeAttribute('style'); hr.classList.add('nbp-hr'); });
  // 2026-12-16 사용자("그래프·그림은 본문 폭 100%로", 1319 실측 max-width:620px): 그림(SVG·이미지)을 감싼 상자의 고정 폭만 푼다.
  body.querySelectorAll('svg, figure img').forEach(function (g) {
    if (g.parentElement && g.parentElement.closest('svg')) return;
    for (var a = g.parentElement; a && a !== body; a = a.parentElement) {
      if (/^(DIV|FIGURE|SPAN|P)$/.test(a.tagName) && a.style) strip(a, ['width', 'max-width', 'min-width']);
    }
    if (g.tagName === 'svg') strip(g, ['width', 'max-width', 'min-width']);
  });

  // 5) 출처: 글마다 다르게 쓴 출처·참고 자료를 맨 끝의 한 블록(.nbp-sources)으로 묶는다. 글 내용·링크 순서는 그대로 둔다.
  //    본문 중간의 그림 주석('출처: NVIDIA 공시')이나 기사 목록 안의 줄별 '출처:'는 건드리지 않는다.
  var SRC = /^[\[【■▶※·]?\s*(?:\d{1,2}[.)]\s*)?(참고\s?자료|참고\s?문헌|참고\s?기사|참고\s?출처|자료[\s·・]*출처|자료\s*및\s*근거|데이터\s?출처|참고|출처|sources?|references?)(?![가-힣])/i;
  var DISCLAIMER = /투자\s?(권유|판단|책임)|정보 제공 목적|개인 기록/;
  // 본문 뿌리: 글 전체를 감싼 div/article 안으로 내려간다(글 안 <style>·스크립트·빈 칸은 세지 않는다).
  function contentKids(el) {
    return Array.prototype.filter.call(el.children, function (k) { return !/^(SCRIPT|STYLE|LINK|NOSCRIPT|META|TITLE|BASE)$/.test(k.tagName) && (text(k) || k.querySelector('img, svg, table, iframe')); });
  }
  var root = body, kids = contentKids(root);
  while (kids.length === 1 && /^(DIV|ARTICLE|SECTION)$/.test(kids[0].tagName)) { root = kids[0]; kids = contentKids(root); }
  var layoutRoot = root; // 출처 블록을 찾느라 root가 안쪽 section으로 바뀌어도 목차는 본문 뿌리에서 만든다.
  var blocks = kids;
  var start = -1;
  for (var i = blocks.length - 1; i >= 0; i--) {
    var el = blocks[i], s = text(el);
    if (!SRC.test(s) || /^(TABLE|FIGURE|SVG)$/.test(el.tagName)) continue;
    // 이름표만 있는 줄(출처, 참고자료 (뉴스 원문))이거나, 같은 블록 안에 링크가 이어지는 경우만 출처 블록으로 본다.
    var label = s.length <= 24 || el.querySelector('a') || /^(H2|H3|H4)$/.test(el.tagName);
    if (!label) continue;
    var rest = blocks.slice(i).filter(function (b) { return !DISCLAIMER.test(text(b)); });
    if (rest.some(function (b) { return b.querySelector && b.querySelector('a, li'); }) || /^(UL|OL)$/.test((blocks[i + 1] || {}).tagName || '')) { start = i; }
    break;
  }
  // 1315처럼 출처 제목·목록이 별도 section 안에 들어간 글도 같은 출처 블록으로 처리한다.
  if (start < 0) {
    var nestedHeads = root.querySelectorAll('h2, h3, h4, p');
    for (var ni = nestedHeads.length - 1; ni >= 0; ni--) {
      var nh = nestedHeads[ni];
      if (!SRC.test(text(nh)) || nh.closest('table, figure, svg')) continue;
      if (nh.tagName === 'P' && (text(nh).length > 80 || nh.querySelector('a'))) continue;
      var siblings = contentKids(nh.parentElement), pos = siblings.indexOf(nh);
      if (!siblings.slice(pos + 1).some(function (sibling) { return sibling.querySelector('a[href], li'); })) continue;
      root = nh.parentElement; blocks = siblings; start = pos; break;
    }
  }
  if (start >= 0) {
    // 2026-12-16 사용자("출처는 접어줘, 양식 동일하게"): 같은 출처 블록을 <details>로 만들어 처음엔 제목 줄만 보인다.
    var box = document.createElement('details');
    box.className = 'nbp-sources';
    box.setAttribute('aria-label', '출처');
    var head = blocks[start];
    var prev = head.previousElementSibling;
    if (!prev && root !== body) prev = root.previousElementSibling;
    if (prev && prev.tagName === 'HR') prev.classList.add('nbp-hr-hidden');
    root.insertBefore(box, head);
    // 이어지는 줄은 링크가 있거나 목록이거나, 바로 다음 링크 묶음의 짧은 소제목일 때만 넣는다.
    // 링크 없는 본문(한 줄 요약·면책 문구)을 만나면 멈춰서 원래 자리에 둔다.
    box.appendChild(head);
    for (var j = start + 1; j < blocks.length; j++) {
      var bj = blocks[j], next = blocks[j + 1];
      var linked = bj.querySelector('a') || /^(UL|OL)$/.test(bj.tagName);
      var subLabel = !linked && text(bj).length <= 40 && next && (next.querySelector('a') || /^(UL|OL)$/.test(next.tagName));
      if (bj.tagName === 'HR' || !(linked || subLabel) || DISCLAIMER.test(text(bj))) break;
      box.appendChild(bj);
    }
    // 이름표 줄은 공통 '출처' 제목 모양을 쓰고 원래 글자(참고자료·자료 출처 등)는 그대로 보인다.
    var t0 = text(head);
    if (/^(H2|H3|H4)$/.test(head.tagName) || t0.length <= 24) head.classList.add('nbp-sources-title');
    else head.classList.add('nbp-sources-lead');
    Array.prototype.forEach.call(box.querySelectorAll('*'), function (el) {
      el.classList.remove('nbp-note', 'nbp-subhead');
      strip(el, ['color', 'font-size', 'line-height', 'margin', 'padding', 'background', 'background-color', 'border', 'border-top', 'border-bottom']);
    });
    // 1319 기준: 자료 제목 자체가 링크다. 기존 제목 + '원문'/URL 링크만 합치고 주소·출처 순서는 보존한다.
    // 제목이 없거나 링크가 여럿인 행은 추정하지 않는다. 중첩 목록도 한 행씩만 처리한다.
    box.querySelectorAll('p, li').forEach(function (row) {
      var links = row.querySelectorAll('a[href]');
      if (links.length !== 1 || row.querySelector('p, ul, ol, table, img, svg, iframe')) return;
      var link = links[0], href = link.getAttribute('href');
      if (!/^https?:\/\//i.test(href)) return;
      var label = text(link);
      if (!/^(?:https?:\/\/\S+|www\.\S+|원문(?:\s*(?:보기|링크))?|기사\s*(?:보기|원문)|링크|바로가기|link|source)$/i.test(label)) return;
      var copy = row.cloneNode(true);
      copy.querySelector('a').remove();
      var title = text(copy).replace(/\(\s*\)|\[\s*\]|（\s*）/g, '').replace(/^[\s:：|·—–-]+|[\s:：|·—–-]+$/g, '');
      if (!title) return;
      link.textContent = title;
      row.replaceChildren(link);
    });
    // 접는 제목 줄: 이름표 줄(또는 묶음 맨 앞 제목)을 summary로 옮긴다. 이름표가 본문 문장과 붙은 글은 '출처' 제목을 새로 단다.
    var summary = document.createElement('summary');
    summary.className = 'nbp-sources-summary';
    var label = head.classList.contains('nbp-sources-title') && !head.querySelector('a, li') ? head
      : head.querySelector(':scope > :is(h2, h3, h4)');
    if (label) { label.classList.add('nbp-sources-title'); summary.appendChild(label); }
    else { var gen = document.createElement('span'); gen.className = 'nbp-sources-title'; gen.textContent = '출처'; summary.appendChild(gen); }
    box.insertBefore(summary, box.firstChild);
  }

  // 6) 글 맨 위 기준일·출처 머리말(작은 글자 첫 줄)은 공통 '기준' 줄로 보인다.
  var first = kids[0];
  if (first && first.classList.contains('nbp-note') && /기준/.test(text(first))) first.classList.add('nbp-basis');
  // 2026-12-10 사용자("제목이 반복된다"): 차트 상자 제목(.ma-title)이 바로 앞 제목과 같은 글자면 상자 제목만 숨긴다(원문 보존).
  body.querySelectorAll('.ma-panel > .ma-title').forEach(function (t) {
    var prev = t.parentElement.previousElementSibling;
    while (prev && (prev.tagName === 'HR' || !text(prev))) prev = prev.previousElementSibling;
    if (prev && text(prev).replace(/\s+/g, '') === text(t).replace(/\s+/g, '')) t.classList.add('nbp-dup-title');
  });
  // 2026-12-10 사용자 확정: 글 끝 '작성기준' 한 줄은 작은 회색 글로 마무리한다(출처 블록과 분리).
  var ends = Array.prototype.filter.call(body.querySelectorAll('p, div'), function (el) {
    return !el.closest('.nbp-sources, svg, table') && el.children.length <= 3 && /^작성\s?기준/.test(text(el)) && text(el).length <= 200;
  });
  if (ends.length) { var endLine = ends[ends.length - 1]; strip(endLine, ['border', 'border-top', 'border-bottom', 'margin', 'padding', 'color', 'font-size']); endLine.classList.add('nbp-note', 'nbp-basis-end'); }

  // 7) 2026-12-10 사용자("SKT처럼 왼쪽에" → "왼쪽에 큰 제목, 작은 제목은 밑으로, 내릴 때 해당 제목이 검은색"):
  //    security.sktelecom.com 거버넌스 구역처럼 왼쪽 칸(고정)에 글 제목과 소제목 목록, 오른쪽 칸에 본문.
  //    본문 최상위 h2(또는 h2를 감싼 제목 표)마다 다음 제목 전까지를 .nbp-sec로 묶어, 화면에 걸린 단락의 목록 줄을 .is-on(검정)으로 바꾼다.
  //    목록 줄을 누르면 그 단락으로 이동. 제목 2개 미만 글은 그대로. 원문 순서·내용은 그대로(css/briefing-post.css .nbp-layout).
  (function buildSectionLayout() {
    // 2026-12-16 사용자("목차가 없어", "이야기 시리즈 css 안 먹은 게 보여"): 글마다 단락 제목 형태가 달라 h2만 찾으면 목차가 안 생겼다
    // (1315·1316은 <section> 안 h2, 1312는 구분선+표 안 h2를 감싼 div, 1311·1309는 칸 하나 표, 1278은 h3, 1270~1275는 굵은 번호 줄).
    // 아래 순서로 2개 이상 있는 첫 형태를 단락 제목으로 쓴다. 원문 순서·내용은 그대로 두고 단락 묶음만 만든다.
    function sectionHead(el) {
      if (!/^(SECTION|DIV|ARTICLE)$/.test(el.tagName) || el.matches('.nbp-sources, .nbp-box, .nbp-table-wrap, .nbp-qlist')) return null;
      var h = el.querySelector('h2');
      if (!h || h.closest('.nbp-sources')) return null;
      return text(el).indexOf(text(h)) === 0 ? h : null;
    }
    var LEVELS = [
      function (el) { if (el.tagName === 'H2') return el; if (el.tagName === 'TABLE' && el.classList.contains('nbp-heading-wrap')) return el.querySelector('h2'); return sectionHead(el); },
      function (el) { return el.tagName === 'TABLE' && el.classList.contains('nbp-heading') ? el : null; },
      function (el) { return el.tagName === 'H3' ? el : null; },
      function (el) { return el.tagName === 'P' && el.classList.contains('nbp-subhead') ? el : null; }
    ];
    var top = Array.prototype.slice.call(layoutRoot.children).filter(function (el) { return !/^(SCRIPT|STYLE|LINK|META|TITLE)$/.test(el.tagName); });
    var headOf = null;
    for (var li0 = 0; li0 < LEVELS.length && !headOf; li0++) {
      if (top.filter(function (el) { return LEVELS[li0](el); }).length >= 2) headOf = LEVELS[li0];
    }
    if (!headOf) return;
    var layout = document.createElement('div'); layout.className = 'nbp-layout';
    var aside = document.createElement('aside'); aside.className = 'nbp-aside';
    var main = document.createElement('div'); main.className = 'nbp-main';
    var titleEl = document.querySelector('.post-single-header .post-single-title');
    if (titleEl) { var big = document.createElement('p'); big.className = 'nbp-aside-title'; big.textContent = text(titleEl); aside.appendChild(big); }
    var list = document.createElement('ol'); list.className = 'nbp-toc';
    aside.appendChild(list);
    layoutRoot.insertBefore(layout, top[0]);
    layout.appendChild(aside); layout.appendChild(main);
    var sec = null, items = [];
    top.forEach(function (el) {
      var h = headOf(el);
      if (h) {
        hideHeadNum(h);
        h.classList.add('nbp-sec-head');
        Array.prototype.forEach.call(el.querySelectorAll('hr'), function (hr) { hr.classList.add('nbp-hr-hidden'); });
        sec = document.createElement('section'); sec.className = 'nbp-sec';
        sec.id = 'nbp-sec-' + (items.length + 1);
        main.appendChild(sec);
        var li = document.createElement('li');
        var label = h.cloneNode(true);
        Array.prototype.forEach.call(label.querySelectorAll('.nbp-hnum, .ticker-badge-icon'), function (n) { n.remove(); });
        var a = document.createElement('a'); a.href = '#' + sec.id; a.textContent = text(label);
        a.addEventListener('click', function (ev) { ev.preventDefault(); this.sec.scrollIntoView({ behavior: 'smooth', block: 'start' }); }.bind({ sec: sec }));
        li.appendChild(a); list.appendChild(li); items.push({ sec: sec, li: li });
      } else if (!sec) {
        sec = document.createElement('div'); sec.className = 'nbp-sec nbp-sec--lead'; main.appendChild(sec);
      }
      sec.appendChild(el);
    });
    // 화면 위쪽 40% 선을 지난 마지막 단락을 현재 단락으로 본다(머리말 구간에서는 첫 항목).
    var ticking = false;
    function mark() {
      ticking = false;
      var line = window.innerHeight * 0.4, cur = items[0];
      items.forEach(function (it) { if (it.sec.getBoundingClientRect().top <= line) cur = it; });
      items.forEach(function (it) { it.li.classList.toggle('is-on', it === cur); });
    }
    window.addEventListener('scroll', function () { if (!ticking) { ticking = true; requestAnimationFrame(mark); } }, { passive: true });
    window.addEventListener('resize', mark);
    mark();
    document.documentElement.classList.add('nbp-has-layout');
  })();

  body.classList.add('nine-briefing-post');
};
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', window.NineStyleBriefingPost);
else window.NineStyleBriefingPost();

/* 홈 마켓브리핑(시장 이야기) 빌더 NineHomeBriefing은 2026-12-11부터 js/home-editorial.js가 소유한다(skin-shell이 로드,
   NineHomeEditorialReady). 회원 대시보드와 비회원 홈(js/guest-home.js)이 같은 마크업을 쓴다. */

/* 모바일(≤720px) 하단 탭바 + 얇은 헤더 + 홈 섹션 스와이프(2026-11-08). 720px 이하에서만 파일을 받는다 - PC는 받지 않는다.
   끄려면 이 함수와 아래 두 호출을 지운다(라이브 점검은 주소 ?mtabs=off). js/home-mobile-tabs.js, css/home-mobile-tabs.css, docs/UI_GUIDE.md '모바일 하단 탭바' */
function loadMobileTabs() {
  if (new URLSearchParams(location.search).has('home-panel')) return;
  if (!window.matchMedia || !window.matchMedia('(max-width: 720px)').matches) return;
  if (document.querySelector('script[data-mobile-tabs]')) return;
  var ASSET_BASE = ((typeof NineAsset !== 'undefined' && NineAsset.base) || 'https://goodbyestarwars.github.io/tistory-ticker/');
  var version = '20261227-group-url2';
  var link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = ASSET_BASE + 'css/home-mobile-tabs.css?v=' + version;
  link.setAttribute('data-mobile-tabs-css', '1');
  document.head.appendChild(link);
  var script = document.createElement('script');
  script.src = ASSET_BASE + 'js/home-mobile-tabs.js?v=' + version;
  script.defer = true;
  script.setAttribute('data-mobile-tabs', '1');
  document.body.appendChild(script);
}
/* 비회원 홈(/)은 NineAccess.run이 아래 start()를 막아 대시보드를 시작하지 않는다. 탭바는 시세·위젯과 무관한
   공개 내비게이션이므로 guest-home.js가 마운트를 알리면(html.guest-home-mode + nine:guest-home) 같은 로더만 실행한다. */
if (document.documentElement.classList.contains('guest-home-mode')) loadMobileTabs();
else document.addEventListener('nine:guest-home', loadMobileTabs, { once: true });

/* 공개 글 열기·공유는 회원 대시보드 권한과 독립된 공통 동작이다. */
(function () {
  /* ── 아티클 모달 ── */
  function openArticleModal(url, title, wide, zoom) {
    var old = document.getElementById('bolt-modal');
    if (old) old.remove();
    var m = document.createElement('div');
    m.id = 'bolt-modal';
    var iframeHTML = wide
      ? '<div class="nm-scale-wrap"><div class="nm-scale-inner"><iframe class="nm-iframe nm-iframe-fixed"></iframe></div></div>'
      : '<iframe class="nm-iframe"></iframe>';
    m.innerHTML =
      '<div class="nm-overlay"></div>' +
      '<div class="nm-card' + (wide ? ' nm-wide' : '') + '">' +
        '<div class="nm-header">' +
          '<span class="nm-title"></span>' +
          '<div class="nm-actions">' +
            '<a target="_blank" class="nm-ext">새창 열기 ↗</a>' +
            '<button class="nm-close" id="nmClose">✕</button>' +
          '</div>' +
        '</div>' +
        iframeHTML +
      '</div>';
    // 제목·주소는 HTML로 해석하지 않고 값으로만 넣는다.
    m.querySelector('.nm-title').textContent = title || '';
    m.querySelector('.nm-ext').href = url;
    m.querySelector('.nm-iframe').src = url;
    document.body.appendChild(m);
    document.body.style.overflow = 'hidden';
    document.getElementById('nmClose').onclick = closeArticleModal;
    m.querySelector('.nm-overlay').onclick = closeArticleModal;

    if (wide) {
      var wrap = m.querySelector('.nm-scale-wrap');
      var inner = m.querySelector('.nm-scale-inner');
      var ifr = m.querySelector('.nm-iframe-fixed');
      if (wrap && inner && ifr) {
        var rescale = function() {
          var w = wrap.clientWidth;
          if (!w) return;
          var virtualWidth = zoom ? (w / zoom) : 1200;
          var scale = w / virtualWidth;
          ifr.style.width = virtualWidth + 'px';
          ifr.style.transform = 'scale(' + scale + ')';
          inner.style.width = w + 'px';
          inner.style.height = (1300 * scale) + 'px';
        };
        rescale();
        window.addEventListener('resize', rescale);
        m._rescale = rescale;
      }
    }
  }
  function closeArticleModal() {
    var m = document.getElementById('bolt-modal');
    if (m) {
      if (m._rescale) window.removeEventListener('resize', m._rescale);
      m.classList.add('nm-closing'); setTimeout(function(){ m.remove(); }, 200);
    }
    document.body.style.overflow = '';
  }
  document.addEventListener('keydown', function(e) {
    if (e.key === 'Escape') closeArticleModal();
  });

  /* ── 전역 노출 ── */
  window.readPost = function(btn) {
    var card = btn.closest('.post-card');
    if (!card) return;
    var postUrl = card.dataset.url;
    var titleEl = card.querySelector('.post-title');
    var title = titleEl ? titleEl.textContent.trim() : '';
    openArticleModal(postUrl, title, true, 1.0);
  };

  window.sharePost = function(btn) {
    var card = btn.closest('.post-card');
    if (!card) return;
    var url = card.dataset.url || location.href;
    var titleEl = card.querySelector('.post-title');
    var title = titleEl ? titleEl.textContent.trim() : '';
    if (navigator.share) {
      navigator.share({ title: title, url: url }).catch(function(){});
    } else if (navigator.clipboard) {
      navigator.clipboard.writeText(url).then(function() {
        var orig = btn.textContent;
        btn.textContent = '✓ 복사됨';
        btn.style.background = '#dcfce7'; btn.style.borderColor = '#86efac'; btn.style.color = '#15803d';
        setTimeout(function() {
          btn.textContent = orig; btn.style.background = ''; btn.style.borderColor = ''; btn.style.color = '';
        }, 2000);
      });
    } else { window.open(url, '_blank'); }
  };

})();

/* 2026-11-11 화면 접근 정책: 보호 화면(홈·종목·MY 등)은 서버 판정(NineAccess) 뒤에만 아래 초기화를 시작한다.
   공개 4개 화면·일반 글은 기다리지 않고 바로 시작한다. 게이트 로드 실패 시에도 데이터는 서버 API가 막는다. */
(function nineAccessBoot() {
  function start() {
  // 전 세계 증시를 누르기 전에 스크립트·CSS·지도(·지수)를 미리 받아 첫 표시를 앞당긴다. 창은 열지 않는다.
  function warmWorldMarkets(withData) {
    function go() { if (window.WorldMarkets && window.WorldMarkets.warm) window.WorldMarkets.warm(withData); }
    if (window.WorldMarkets) { go(); return; }
    if (document.querySelector('script[data-wm-warm]')) { return; }
    var s = document.createElement('script');
    s.src = ((window.NineAsset && window.NineAsset.base) || 'https://goodbyestarwars.github.io/tistory-ticker/') + 'js/world-markets.js';
    s.setAttribute('data-wm-warm', '1');
    s.onload = go;
    s.onerror = function () { s.remove(); };
    document.head.appendChild(s);
  }
  function openWorldMarkets(button) {
    if (window.WorldMarkets) { window.WorldMarkets.open(button); return; }
    if (button.disabled) return;
    button.disabled = true;
    var script = document.createElement('script');
    script.src = ((window.NineAsset && window.NineAsset.base) || 'https://goodbyestarwars.github.io/tistory-ticker/') + 'js/world-markets.js';
    script.onload = function () {
      button.disabled = false;
      if (window.WorldMarkets) window.WorldMarkets.open(button);
      else button.title = '불러오지 못했습니다. 다시 눌러주세요.';
    };
    script.onerror = function () {
      button.disabled = false;
      button.title = '불러오지 못했습니다. 다시 눌러주세요.';
      if (button.hasAttribute('data-wm-popup-retry')) button.textContent = '전 세계 증시 다시 불러오기';
      script.remove();
    };
    document.head.appendChild(script);
  }
  // 같은 홈 접근 판정 이후에만 새 창을 초기화하고, 홈 대시보드의 별도 조회는 시작하지 않는다.
  if ((location.pathname === '/' || location.pathname === '') && new URLSearchParams(location.search).get('world-markets') === '1') {
    document.title = '전 세계 증시';
    var worldRetry = document.createElement('button');
    worldRetry.type = 'button';
    worldRetry.setAttribute('data-wm-popup-retry', '');
    worldRetry.textContent = '전 세계 증시 불러오기';
    worldRetry.addEventListener('click', function () { openWorldMarkets(worldRetry); });
    document.body.prepend(worldRetry);
    openWorldMarkets(worldRetry);
    return;
  }
/* 자동매매(소유자 전용) 화면: Tistory에 /page/auto-trader 페이지를 만들면 이 로더가 화면을 붙인다.
   관리자 인증 후 기존 서버의 비식별 자동매매 상태만 조회한다. 실주문 명령은 제공하지 않는다. */
(function loadAutoTraderPage() {
  var route = window.NineRoute; // 대분류 주소(/page/admin?view=…)도 같은 화면으로 읽는다
  if (!/^\/(?:page|pages)\/auto-trader\/?$/.test(route ? route.path() : location.pathname)) return;
  if (document.querySelector('script[data-auto-trader-page]')) return;
  var base = ((typeof NineAsset !== 'undefined' && NineAsset.base) || 'https://goodbyestarwars.github.io/tistory-ticker/');
  // 2026-11-28 관리자 '시스템 상태'는 같은 관리자 페이지에 ?view=로 붙인다(새 티스토리 페이지 불필요).
  // 2026-12-26 구성도와 통합: system-map은 구성도 탭, system-health는 상세 표 탭으로 열린다. 구성도 파일이 실패해도 나머지 탭은 열린다.
  if (/^system-(health|map)$/.test((route && route.query ? route.query() : new URLSearchParams(location.search)).get('view') || '')) {
    var healthHost = document.querySelector('.contents_style') || document.querySelector('.post-single-body') || document.querySelector('.entry-content');
    if (!healthHost) return;
    // 2026-11-29 사용자 요청: 이 보기의 페이지 제목은 '자동매매'가 아니라 '시스템 상태'로 표시한다(티스토리 페이지 이름은 그대로). 2026-12-27 이름을 '시스템 구성 및 상태'로 변경.
    document.querySelectorAll('.post-single-title').forEach(function (title) { title.textContent = '시스템 구성 및 상태'; });
    document.title = document.title.replace(/자동매매/, '시스템 구성 및 상태');
    var healthMount = document.createElement('div'); healthMount.id = 'system-health'; healthHost.appendChild(healthMount);
    ['css/system-health.css', 'css/system-map.css'].forEach(function (path) {
      var css = document.createElement('link'); css.rel = 'stylesheet'; css.href = base + path + '?v=20261229-map'; document.head.appendChild(css);
    });
    var healthJs = document.createElement('script'); healthJs.src = base + 'js/system-health.js?v=20261229-map'; healthJs.setAttribute('data-auto-trader-page', '1');
    healthJs.onerror = function () { healthMount.textContent = '시스템 구성 및 상태 화면을 불러오지 못했습니다. 새로고침하세요.'; };
    healthJs.onload = function () {
      var mapJs = document.createElement('script'); mapJs.src = base + 'js/system-map.js?v=20261229-map';
      mapJs.onerror = function () { var box = document.getElementById('system-map'); if (box) box.textContent = '구성도를 불러오지 못했습니다. 상세 표는 볼 수 있습니다.'; };
      document.body.appendChild(mapJs);
    };
    document.body.appendChild(healthJs);
    return;
  }
  // 2026-12-27 관리자 '색상 설정'(js/color-settings.js): 붓 색상표에서 라이트·다크 공통 색을 바꾼다.
  if ((route && route.query ? route.query() : new URLSearchParams(location.search)).get('view') === 'site-colors') {
    var colorHost = document.querySelector('.contents_style') || document.querySelector('.post-single-body') || document.querySelector('.entry-content');
    if (!colorHost) return;
    document.querySelectorAll('.post-single-title').forEach(function (title) { title.textContent = '패션의 완성은 색깔이지'; });   // 메뉴 이름은 '색상 설정' 그대로(2026-12-27 사용자 지시)
    document.title = document.title.replace(/자동매매/, '패션의 완성은 색깔이지');
    var colorMount = document.createElement('div'); colorMount.id = 'color-settings'; colorHost.appendChild(colorMount);
    var colorCss = document.createElement('link'); colorCss.rel = 'stylesheet'; colorCss.href = base + 'css/color-settings.css?v=20261229-bar'; document.head.appendChild(colorCss);
    var colorJs = document.createElement('script'); colorJs.src = base + 'js/color-settings.js?v=20261230-palace'; colorJs.setAttribute('data-auto-trader-page', '1');
    colorJs.onerror = function () { colorMount.textContent = '색상 설정 화면을 불러오지 못했습니다. 새로고침하세요.'; };
    document.body.appendChild(colorJs);
    return;
  }
  // 2026-11-29 사용자 요청: 이 화면은 통합 계좌 관리이므로 페이지 제목을 '계좌관리'로 표시한다(티스토리 페이지 이름·주소는 그대로).
  document.querySelectorAll('.post-single-title').forEach(function (title) { title.textContent = '계좌관리'; });
  document.title = document.title.replace(/자동매매/, '계좌관리');
  var mount = document.getElementById('auto-trader');
  if (!mount) {
    mount = document.createElement('div'); mount.id = 'auto-trader';
    var host = document.querySelector('.contents_style') || document.querySelector('.post-single-body') || document.querySelector('.entry-content');
    if (!host) return;
    host.appendChild(mount);
  }
  var css = document.createElement('link'); css.rel = 'stylesheet'; css.href = base + 'css/auto-trader.css?v=20261226-permit-all'; document.head.appendChild(css);
  var script = document.createElement('script'); script.src = base + 'js/auto-trader.js?v=20261227-order-form'; script.setAttribute('data-auto-trader-page', '1');
  script.onerror = function () { mount.textContent = '자동매매 화면을 불러오지 못했습니다. 새로고침하세요.'; };
  document.body.appendChild(script);
}());

  /* ── 월별 /earnings-calendar 공유 로더 ──
     홈의 일정 카드(stock-calendar.js)·미국 실적(home-widgets.js)·주간 리포트
     (home-weekly-report.js)가 같은 year-month 조회를 제각각 fetch 하던 것을 한 번으로
     합친다. 응답이 크고(월 단위 전체, 수백 KB) VM이 1코어라, 첫 화면에서 이 호출이
     4번씩 겹치던 게 메인 지연의 큰 원인이었다. 60초 TTL 단일 요청을 공유하며, 실패는
     빈 배열로 흡수한다(세 소비자 모두 .catch(()=>[]) 규약). */
  (function () {
    if (window.EarningsCalendarFeed) return;
    var BASE = 'https://goodbyestar.cloud/earnings-calendar';
    var TTL_MS = 60 * 1000;
    var cache = {};
    var calendarStatus = {};
    function month(year, monthNum) {
      var key = year + '-' + monthNum;
      var hit = cache[key];
      if (hit && (hit.inflight || Date.now() - hit.at < TTL_MS)) return hit.promise;
      var promise = window.NineHttp.json(BASE + '?year=' + year + '&month=' + monthNum, {timeoutMs:15000})
        .then(function (data) {
          calendarStatus[key] = {state:'ok', health:data && data.calendarHealth};
          var rows = Array.isArray(data) ? data : (data && data.data) || [];
          cache[key] = { promise: Promise.resolve(rows), at: Date.now(), inflight: false };
          return rows;
        })
        .catch(function () {
          calendarStatus[key] = {state:'error'};
          delete cache[key];
          return [];
        });
      cache[key] = { promise: promise, at: Date.now(), inflight: true };
      return promise;
    }
    window.EarningsCalendarFeed = { month: month, status: function (year, monthNum) { return calendarStatus[year + '-' + monthNum] || {state:'pending'}; } };
  }());

  /* ── /market-board 공유 로더 ──
     홈 시장 요약(아래 loadHomeUsSummary)과 실시간 종목판(home-realtime-table.js)이 같은
     market=us|domestic 데이터를 limit=20 / limit=40으로 따로 부르던 것을 합친다. 두 모듈이
     같은 요청 풀(__homeMarketBoardRequests)·같은 limit·같은 30초 창을 공유하게 해 서버
     캐시 키 분리와 콜드 미스 중복을 없앤다. home-realtime-table.js가 나중에 같은 이름으로
     자기 구현을 올려도 풀·limit이 동일해 호환된다. */
  (function () {
    if (window.HomeMarketBoard) return;
    var BASE = 'https://goodbyestar.cloud/market-board';
    var LIMIT = 40;
    var REFRESH_MS = 30 * 1000;
    var REQUEST_TIMEOUT_MS = 12000;
    var pool = window.__homeMarketBoardRequests || (window.__homeMarketBoardRequests = {});
    function fetchBoard(market, force) {
      var key = market === 'us' ? 'us' : 'domestic';
      var entry = pool[key] || (pool[key] = {});
      if (!force && entry.data && Date.now() - entry.updatedAt < REFRESH_MS) return Promise.resolve(entry.data);
      if (entry.promise) return entry.promise;
      entry.promise = window.NineHttp.json(BASE + '?market=' + key + '&limit=' + LIMIT + (force ? '&fresh=1' : ''), {timeoutMs:REQUEST_TIMEOUT_MS})
        .then(function (json) { entry.data = json; entry.updatedAt = Date.now(); return json; });
      entry.promise.then(function () { entry.promise = null; }, function () { entry.promise = null; });
      return entry.promise;
    }
    window.HomeMarketBoard = { fetch: fetchBoard };
  }());

  /* ── iframe 모드 감지 (모달 안에서 열릴 때 껍데기 숨김) ── */
  // 색상 설정 미리보기(js/color-settings.js)는 상단 메뉴 색까지 보여 줘야 하므로 껍데기를 그대로 둔다(2026-12-28).
  var colorPreview = false;
  try { colorPreview = !!(window.frameElement && window.frameElement.closest('#color-settings')); } catch (e) { /* 다른 주소에 끼워진 화면 */ }
  if (window !== window.top && !colorPreview) {
    document.body.classList.add('iframe-mode');
  }

  // 메뉴 대분류 주소(/page/market?view=…)를 기존 화면 주소로 바꿔 읽는다(js/skin-shell.js NineRoute).
  function routePath() { return window.NineRoute ? window.NineRoute.path() : location.pathname; }
  // 대분류 페이지의 티스토리 제목('시장') 대신 지금 보는 화면 이름을 제목으로 쓴다.
  if (window.NineRoute && window.NineRoute.title && window.NineRoute.title()) {
    var shownTitle = '', shownHeading = '';
    var applyRouteTitle = function () {
      var name = window.NineRoute.title(), heading = window.NineRoute.heading ? window.NineRoute.heading() : name;
      if (!shownTitle || document.title === shownTitle) document.title = name;
      document.querySelectorAll('.post-single-title').forEach(function (title) { if (!shownHeading || title.textContent === shownHeading) title.textContent = heading; });
      shownTitle = name; shownHeading = heading;
    };
    applyRouteTitle();
    window.addEventListener('ninelabels:change', applyRouteTitle); // 화면 설정에서 메뉴 이름을 고친 직후
  }
  // 제목 위 작은 영문 표시(2026-12-29 사용자 요청). 문구는 js/skin-shell.js NineRoute의 eyebrow가 원본이다.
  var pageEyebrow = window.NineRoute && window.NineRoute.eyebrow ? window.NineRoute.eyebrow() : '';
  var eyebrowTitle = pageEyebrow && document.querySelector('.post-single-header .post-single-title');
  if (eyebrowTitle && !document.querySelector('.post-single-eyebrow')) {
    var eyebrowEl = document.createElement('span');
    eyebrowEl.className = 'post-single-eyebrow';
    eyebrowEl.textContent = pageEyebrow;
    eyebrowTitle.parentNode.insertBefore(eyebrowEl, eyebrowTitle);
  }
  document.documentElement.classList.add('nine-title-ready');   // style.css가 제목을 보여 주는 신호

  /* 대분류 페이지(/page/stock·/page/tools)는 티스토리 본문이 비어 있다. 옛 페이지 본문이 직접 불러오던 자리와 파일을 같은 순서로 붙인다.
     옛 페이지에는 이미 자리(#id)가 있으므로 아무것도 하지 않는다. 증시온도·주요종목·뉴스·시장지표는 아래 전용 로더가 맡는다. */
  (function mountGroupScreen() {
    var SCREENS = {
      'foreign-flow': { css: ['css/foreign-flow.css'], js: ['data/krx_map.js', 'data/sectors-v3.js', 'data/wics-map.js', 'js/foreign-flow.js'] },
      'stock-search': { css: ['css/order-book.css', 'css/stock-search.css'], js: ['data/krx_map.js', 'data/sectors-v3.js', 'js/order-book.js', 'js/stock-search.js'] },
      'pattern-scan': { css: ['css/pattern-scan.css'], js: ['js/pattern-scan.js'] },
      'strategy-search': { css: ['css/strategy-search.css'], js: ['js/strategy-search.js'] }
    };
    var found = /^\/pages?\/(foreign-flow|stock-search|pattern-scan|strategy-search)$/.exec(routePath());
    if (!found || !window.NineRoute || !window.NineRoute.title || !window.NineRoute.title() || document.getElementById(found[1])) return;
    var base = ((typeof NineAsset !== 'undefined' && NineAsset.base) || 'https://goodbyestarwars.github.io/tistory-ticker/');
    var host = document.querySelector('.contents_style') || document.querySelector('.post-single-body') || document.querySelector('.entry-content') || document.body;
    var mount = document.createElement('div');
    mount.id = found[1];
    host.appendChild(mount);
    SCREENS[found[1]].css.forEach(function (file) {
      var link = document.createElement('link');
      link.rel = 'stylesheet';
      link.href = base + file;
      document.head.appendChild(link);
    });
    SCREENS[found[1]].js.forEach(function (file) {
      var script = document.createElement('script');
      script.src = base + file;
      script.async = false;
      document.body.appendChild(script);
    });
  })();

  /* 시세·증시온도 페이지의 공통 시각 개선은 페이지별 위젯이 비동기로 DOM을
     만든 뒤에도 연결되어야 하므로 별도 모듈로 지연 로드한다. */
  (function loadDashboardEnhancements() {
    // 홈·글 목록·법적 페이지에는 차트 확장 기능이 없어 이 추가 JS/CSS를
    // 내려받지 않는다. 차트/분석 화면에서만 로드해 첫 화면 요청 수를 줄인다.
    if (!/\/(?:page|pages)\/(?:market-temp|stock-search|foreign-flow|overnight-market|strategy-search|pattern-scan)(?:\/|$)/i.test(routePath())) return;
    if (document.querySelector('script[data-dashboard-enhancements]')) return;
    var script = document.createElement('script');
    script.src = 'https://goodbyestarwars.github.io/tistory-ticker/js/dashboard-enhancements.js?v=20261105-chart-expand-segment';
    script.defer = true;
    script.setAttribute('data-dashboard-enhancements', '1');
    document.body.appendChild(script);
  })();

  /* Dedicated MY screen: reuse the existing /page/watchlist Tistory page and
     append portfolio/holding analysis without changing other pages. */
  (function loadMyDashboard() {
    if (!/^\/(?:page|pages)\/watchlist\/?$/.test(location.pathname)) return;
    var cssHref = ((typeof NineAsset !== 'undefined' && NineAsset.base) || 'https://goodbyestarwars.github.io/tistory-ticker/') + 'css/my-dashboard.css?v=20261226-name500';
    if (!document.querySelector('link[data-my-dashboard-css]')) {
      var link = document.createElement('link');
      link.rel = 'stylesheet';
      link.href = cssHref;
      link.setAttribute('data-my-dashboard-css', '1');
      document.head.appendChild(link);
    }
    // 2026-09-15: MY 매물대가 종목분석과 같은 그래프(foreign-flow.css의 .ff-apt-simple, 범위
    // :is(#foreign-flow, .ff-vp-host))를 쓴다. 이 스타일시트는 종목분석 페이지 본문에서만 불러왔었다.
    if (!document.querySelector('link[data-foreign-flow-css]')) {
      var ffLink = document.createElement('link');
      ffLink.rel = 'stylesheet';
      ffLink.href = 'https://goodbyestarwars.github.io/tistory-ticker/css/foreign-flow.css?v=20261231-merge-filters';
      ffLink.setAttribute('data-foreign-flow-css', '1');
      document.head.appendChild(ffLink);
    }
    if (document.querySelector('script[data-my-dashboard]')) return;
    // 미국 종목 업종 칸이 홈 종목판의 분류(usSectorFor)를 쓴다. init을 부르지 않으면 화면에는 아무것도 그리지 않는다.
    if (!window.HomeRealtimeTable) {
      var sectorScript = document.createElement('script');
      sectorScript.src = 'https://goodbyestarwars.github.io/tistory-ticker/js/home-realtime-table.js?v=20261230-feeds';
      sectorScript.async = false;
      document.body.appendChild(sectorScript);
    }
    var script = document.createElement('script');
    script.src = 'https://goodbyestarwars.github.io/tistory-ticker/js/my-dashboard.js?v=20261226-tone';
    script.async = false;
    script.setAttribute('data-my-dashboard', '1');
    document.body.appendChild(script);
  })();

  /* 검색기 터미널(2026-11-27): /page/pattern-scan 은 기존 pattern-scan.js 위에 3열 터미널과
     자동매매 검색기 보기를 얹는다. 페이지 본문이 pattern-scan.js 를 불러오는 구조는 그대로 두고,
     검증 자료(data/scanner-validation.js)·CSS·터미널 JS 만 여기서 지연 로드한다. */
  (function loadScannerTerminal() {
    if (!/^\/(?:page|pages)\/pattern-scan\/?$/.test(routePath())) return;
    if (document.querySelector('script[data-scanner-terminal]')) return;
    var base = ((typeof NineAsset !== 'undefined' && NineAsset.base) || 'https://goodbyestarwars.github.io/tistory-ticker/');
    var v = '?v=20261226-general-exit';
    if (!document.querySelector('link[data-scanner-terminal-css]')) {
      var link = document.createElement('link');
      link.rel = 'stylesheet';
      link.href = base + 'css/scanner-terminal.css' + v;
      link.setAttribute('data-scanner-terminal-css', '1');
      document.head.appendChild(link);
    }
    var data = document.createElement('script');
    data.src = base + 'data/scanner-validation.js' + v;
    data.async = false;
    document.body.appendChild(data);
    var script = document.createElement('script');
    script.src = base + 'js/scanner-terminal.js' + v;
    script.async = false;
    script.setAttribute('data-scanner-terminal', '1');
    document.body.appendChild(script);
  })();

  /* 이야기 대분류(/page/story?view=…): learn/ 원본을 상단 메뉴 아래에 띄운다. */
  (function loadStoryPage() {
    if (!/^\/pages?\/story\/?$/.test(location.pathname) || new URLSearchParams(location.search).get('view') === 'briefing' || document.querySelector('script[data-story-page]')) return;
    var script = document.createElement('script');
    script.src = ((typeof NineAsset !== 'undefined' && NineAsset.base) || 'https://goodbyestarwars.github.io/tistory-ticker/') + 'js/story-page.js';
    script.setAttribute('data-story-page', '1');
    document.body.appendChild(script);
  })();

  /* 주요 뉴스(/pages/main-news): 한국·미국 뉴스를 한 줄기로 보여주는 전용 지면.
     티스토리 페이지 본문에 아무것도 없어도 되도록 mount까지 여기서 만든다 - 사용자는
     주소만 맞춰 빈 페이지를 하나 만들면 되고, 본문 HTML을 관리할 필요가 없다
     (loadMyDashboard와 같은 패턴).

     2026-09-05: 붙이는 자리를 고쳤다. 예전엔 `.feed`를 잡아 append 해서 **글 전체 뒤**,
     그러니까 광고와 공감·구독 버튼 아래 화면 맨 밑에 붙었다(사용자: "위치도 이상해").
     라이브 HTML 구조는 이렇다.
       section.feed > article.post-single > div.post-single-body
         > 광고(adsbygoogle) > div.contents_style(본문) > div.container_postbtn(공감·구독)
     본문은 `.contents_style`이므로 거기에 넣어야 광고 뒤·버튼 앞이라는 제자리에 온다.
     사용자가 페이지 본문에 <div id="main-news"></div>를 직접 넣으면 그것도 이 안에
     들어가므로 결과가 같다. */
  (function loadMainNews() {
    if (!/^\/(?:page|pages)\/main-news\/?$/.test(routePath())) return;
    if (!document.querySelector('link[data-main-news-css]')) {
      var link = document.createElement('link');
      link.rel = 'stylesheet';
      link.href = 'https://goodbyestarwars.github.io/tistory-ticker/css/main-news.css?v=20261227-news-subtitle';
      link.setAttribute('data-main-news-css', '1');
      document.head.appendChild(link);
    }
    if (!document.querySelector('#main-news')) {
      var mount = document.createElement('div');
      mount.id = 'main-news';
      // querySelector에 셀렉터를 쉼표로 나열하면 "목록 순서"가 아니라 "문서 순서"로
      // 첫 요소를 돌려준다 - .post-single-body가 .contents_style의 부모라 그게 먼저
      // 잡혀서 다시 글 맨 뒤에 붙었다. 우선순위를 지키려면 하나씩 찾아야 한다.
      var hostSelectors = ['.contents_style', '.post-single-body', '.entry-content', '.article-view', '.feed'];
      var host = null;
      for (var i = 0; i < hostSelectors.length && !host; i++) {
        host = document.querySelector(hostSelectors[i]);
      }
      (host || document.body).appendChild(mount);
    }
    if (document.querySelector('script[data-main-news]')) return;
    var script = document.createElement('script');
    script.src = 'https://goodbyestarwars.github.io/tistory-ticker/js/main-news.js?v=20261227-news-subtitle';
    script.defer = true;
    script.setAttribute('data-main-news', '1');
    document.body.appendChild(script);
  })();

  /* 시장 페이지(시장지표 탭들·증시온도)의 모바일 전용 카드 UI(2026-10-16). 767px 이하에서만 불러온다 - PC·태블릿은
     파일 자체를 받지 않으므로 화면이 달라지지 않는다. 기존 요소·데이터는 그대로 두고 카드·스와이프를 얹는다.
     js/mobile-market.js, css/mobile-market.css, docs/UI_GUIDE.md '시장 모바일 카드 UI' */
  (function loadMobileMarket() {
    if (!/^\/(?:page|pages)\/(?:market-temp|kospi-futures|overnight-market)\/?$/i.test(routePath())) return;
    if (!window.matchMedia || !window.matchMedia('(max-width: 767px)').matches) return;
    if (document.querySelector('script[data-mobile-market]')) return;
    var ASSET_BASE = ((typeof NineAsset !== 'undefined' && NineAsset.base) || 'https://goodbyestarwars.github.io/tistory-ticker/');
    var version = '20261016-mobile-cards';
    var link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = ASSET_BASE + 'css/mobile-market.css?v=' + version;
    link.setAttribute('data-mobile-market-css', '1');
    document.head.appendChild(link);
    var script = document.createElement('script');
    script.src = ASSET_BASE + 'js/mobile-market.js?v=' + version;
    script.defer = true;
    script.setAttribute('data-mobile-market', '1');
    document.body.appendChild(script);
  })();

  loadMobileTabs(); // 정의는 파일 위쪽 - 비회원 홈과 공유

  /* 증시온도(/page/market-temp): 티스토리 본문에 오래된 <script>/<link>가 남아 있어도
     최신 팔레트·순위 시각화·단기흐름 그래프가 적용되도록 스킨에서 한 번 더 보장한다. */
  (function loadMarketTempPage() {
    if (!/^\/(?:page|pages)\/market-temp\/?$/.test(routePath())) return;
    var ASSET_BASE = ((typeof NineAsset !== 'undefined' && NineAsset.base) || 'https://goodbyestarwars.github.io/tistory-ticker/');
    var version = '20261220-sector-chip';
    if (!document.querySelector('link[data-market-temp-css]')) {
      var link = document.createElement('link');
      link.rel = 'stylesheet';
      link.href = ASSET_BASE + 'css/market-temp.css?v=20261226-hts-tone' + version;
      link.setAttribute('data-market-temp-css', '1');
      document.head.appendChild(link);
    }
    if (!document.querySelector('#market-temp')) {
      var mount = document.createElement('div');
      mount.id = 'market-temp';
      var hostSelectors = ['.contents_style', '.post-single-body', '.entry-content', '.article-view', '.feed'];
      var host = null;
      for (var i = 0; i < hostSelectors.length && !host; i++) {
        host = document.querySelector(hostSelectors[i]);
      }
      (host || document.body).appendChild(mount);
    }
    if (document.querySelector('script[data-market-temp-dynamic]')) return;
    // 옛 페이지는 본문이 부속 파일을 직접 불러온다. 본문이 빈 대분류 페이지에서는 같은 순서로 여기서 불러온다.
    var bodyHasParts = !!document.querySelector('script[src*="/js/marketcap-bubble.js"]');
    if (!bodyHasParts) {
      var bubbleCss = document.createElement('link');
      bubbleCss.rel = 'stylesheet';
      bubbleCss.href = ASSET_BASE + 'css/marketcap-bubble.css';
      document.head.appendChild(bubbleCss);
      ['data/sectors-v3.js', 'data/krx_map.js', 'js/sector-dashboard-v4.js', 'data/marketcap-codes.js', 'js/marketcap-bubble.js'].forEach(function (file) {
        var part = document.createElement('script');
        part.src = ASSET_BASE + file;
        part.async = false;
        document.body.appendChild(part);
      });
    }
    var script = document.createElement('script');
    if (!bodyHasParts) script.async = false; // 부속 파일 뒤에 실행
    script.src = ASSET_BASE + 'js/market-temp.js?v=20270101-globe' + version;
    script.defer = true;
    script.setAttribute('data-market-temp-dynamic', '1');
    script.addEventListener('load', function () {
      if (window.MarketTemp && typeof window.MarketTemp.init === 'function') window.MarketTemp.init();
    });
    document.body.appendChild(script);
  })();

  /* 시장지표 통합 지면(/pages/kospi-futures = 국내, /pages/overnight-market = 글로벌).

     2026-09-06 요청: 두 페이지가 코스피·코스닥을 각각 들고 있어 중복이라는 지적. 한 지면에서
     버튼으로 오가게 하고, 글로벌 쪽 코스피·코스닥 카드는 뺐다(js/overnight-market.js CATEGORIES).

     주소는 둘 다 살려 둔다 - 기존 링크·북마크·티스토리 페이지가 그대로 동작하고, 들어온
     주소가 첫 탭을 정한다. 티스토리 페이지 본문에 이미 들어 있는 mount는 그대로 재사용해
     옮겨 담고, 없는 쪽은 여기서 만든다.

     탭을 열 때마다 그 모듈의 init()을 다시 부른다. 접힌·숨겨진 컨테이너에서 만든
     lightweight-charts는 0x0으로 굳는 문제가 이 저장소에서 여러 번 재발했는데(작업이력
     2026-08-14), 보이는 상태에서 다시 그리면 그 경로를 아예 피할 수 있다. 두 모듈 모두
     init()이 자기 타이머를 clearInterval하고 WebSocket도 중복 연결을 막으므로 재호출이
     안전하다. */
  (function loadMarketIndicatorTabs() {
    // 세 시장 탭의 차트 공통 표시 규칙. 봉/분봉·그리기 기능은 각 모듈이 유지한다.
    window.MarketChartStyle = {
      height: 230,
      theme: function (dark) {
        return {
          layout: { background: { color: 'transparent' }, textColor: window.NineUI.chartTone('sub'),
            fontFamily: 'Pretendard Variable, Pretendard, Malgun Gothic, sans-serif', fontSize: 12, attributionLogo: false },
          grid: { vertLines: { visible: false }, horzLines: { visible: false } },
          rightPriceScale: { visible: true, borderVisible: false, scaleMargins: { top: .15, bottom: .15 } },
          timeScale: { visible: true, borderVisible: false }
        };
      }
    };
    var ASSET_BASE = ((typeof NineAsset !== 'undefined' && NineAsset.base) || 'https://goodbyestarwars.github.io/tistory-ticker/');
    var CSS_URL = ASSET_BASE + 'css/market-indicators.css?v=20261110-panel-spacing';
    var TABS = [
      {
        key: 'domestic', label: '국내 시장지표', slug: 'kospi-futures',
        mountIds: ['domestic-market-indicators', 'kospi-futures'],
        globalName: 'KospiFutures',
        script: ASSET_BASE + 'js/kospi-futures.js?v=20261231-merge-filters',
        // 표가 그려진 뒤 CSS가 붙으면 글자 크기가 튀므로 두 화면의 CSS도 여기서 미리 넣는다(각 스크립트는 이미 있으면 다시 넣지 않는다).
        styles: [ASSET_BASE + 'css/indicator-board.css?v=20261016-no-gross', ASSET_BASE + 'css/kospi-futures.css?v=20261231-merge-filters', ASSET_BASE + 'css/domestic-market-indicators.css?v=20261231-merge-filters']
      },
      {
        key: 'investor', badge: '수급 집계', label: '국내 투자자 수급', slug: 'domestic-market-indicators',
        mountIds: ['domestic-investor-flow'], globalName: 'DomesticMarketIndicators', method: 'initInvestor',
        script: ASSET_BASE + 'js/domestic-market-indicators.js?v=20261231-merge-filters',
        styles: [ASSET_BASE + 'css/indicator-board.css?v=20261016-no-gross']
      },
      {
        key: 'global', label: '글로벌 시장지표', slug: 'overnight-market',
        mountIds: ['overnight-market'],
        globalName: 'OvernightMarket',
        script: ASSET_BASE + 'js/overnight-market.js?v=20261226-coin-grid',
        // 2026-09-06 리포트("글로벌 시장지표 CSS 형태가 예전과 달라"): overnight-market.js는
        // 자기 CSS를 안 넣는다 - 원래 티스토리 페이지 본문의 <link>에 기대고 있었다.
        // 그래서 국내 주소에서 글로벌 탭을 열면 스타일 없이 그려졌다. 여기서 넣어준다.
        styles: [ASSET_BASE + 'css/overnight-market.css?v=20261224-etf-tab', ASSET_BASE + 'css/indicator-board.css?v=20261016-no-gross']
      },
      {
        key: 'etf', badge: '미국 상장 ETF', label: '미국 ETF', slug: 'us-etf-returns',
        mountIds: ['us-etf-returns'], globalName: 'UsEtfReturns',
        script: ASSET_BASE + 'js/us-etf-returns.js?v=20261231-merge-filters',
        styles: [ASSET_BASE + 'css/us-etf-returns.css?v=20261231-merge-filters']
      },
      {
        key: 'us-macro', badge: '발표 자료', label: '주요 미국 발표', slug: 'us-macro-indicators',
        mountIds: ['us-macro-indicators'],
        globalName: 'UsMacroIndicators',
        script: ASSET_BASE + 'js/us-macro-indicators.js?v=20261109-calendar-results',
        styles: [ASSET_BASE + 'css/us-macro-indicators.css?v=20261025-tab-explainers', ASSET_BASE + 'css/indicator-board.css?v=20261016-no-gross']
      },
      {
        key: 'crypto', badge: '가상자산 시세', label: '가상자산', slug: 'crypto-market',
        mountIds: ['crypto-market'], globalName: 'CryptoMarket',
        script: ASSET_BASE + 'js/crypto-market.js?v=20261227-news-cards',
        styles: [ASSET_BASE + 'css/overnight-market.css?v=20261224-etf-tab',
          ASSET_BASE + 'css/crypto-market.css?v=20261227-news-cards', ASSET_BASE + 'css/indicator-board.css?v=20261016-no-gross']
      },
      {
        // 2026-10-11: 한국수출입은행 일별 공식 고시환율. 마운트(#fx-rates)는 아래 build()가 만든다 - skin.html 변경 없음.
        // ?tab=fx 로 이 탭을 바로 열 수 있다. 실시간 원/달러는 글로벌 시장지표 탭이 그대로 담당한다.
        key: 'fx', badge: '일별 고시', label: '환율', slug: 'fx-rates',
        mountIds: ['fx-rates'], globalName: 'FxRates',
        script: ASSET_BASE + 'js/fx-rates.js?v=20261218-world-map',
        styles: [ASSET_BASE + 'css/fx-rates.css?v=20261218-world-map']
      }
    ];
    var matched = /^\/(?:page|pages)\/(kospi-futures|overnight-market)\/?$/i.exec(routePath());
    if (!matched) return;
    var slug = matched[1].toLowerCase();
    var defaultKey = TABS.find(function (tab) { return tab.slug === slug; }).key;
    var wantedTab = (new URLSearchParams(location.search).get('tab') || '').toLowerCase();
    var access = window.NineAccess;
    var allTabs = TABS;
    TABS = allTabs.filter(function (tab) {
      if (!access) return wantedTab !== 'crypto' || tab.key === 'crypto';
      return access.allowsScreen(tab.key === 'crypto' ? 'indicators-crypto' : 'indicators');
    });
    if (!TABS.length) return;
    var initialKey = tabByKey(wantedTab) ? wantedTab : tabByKey(defaultKey) ? defaultKey : TABS[0].key;

    /* 이미 같은 파일을 가리키는 <link>가 있으면(티스토리 페이지 본문에 박혀 있는 경우)
       중복으로 넣지 않는다. 파일명만 보고 판단한다 - ?v= 값은 서로 다를 수 있다.
       탭 이름으로는 거르지 않는다: 한 탭에 파일이 여러 개라, 비회원(가상자산 탭만 보임)은 두 번째 파일부터 빠졌다(2026-12-27). */
    function ensureStyle(href, key) {
      var file = href.split('?')[0].split('/').pop();
      if (document.querySelector('link[href*="/css/' + file + '"]')) return;
      var link = document.createElement('link');
      link.rel = 'stylesheet';
      link.href = href;
      link.setAttribute('data-mi-css', key);
      document.head.appendChild(link);
    }

    function tabByKey(key) {
      return TABS.filter(function (tab) { return tab.key === key; })[0] || null;
    }

    /* 이미 페이지 본문에 있는 <script>도 세어야 한다. 티스토리 페이지 HTML이 자기 모듈을
       불러오는 중일 수 있는데, 여기서 같은 파일을 또 넣으면 모듈 IIFE가 두 번 돈다. */
    function ensureScript(tab) {
      if (tab.key === 'investor' && window.DomesticMarketIndicators) return false;
      if (tab.key === 'investor') {
        var pending = document.querySelector('script[data-mi-script="investor"], script[src*="/js/domestic-market-indicators.js"]');
        if (pending) {
          pending.addEventListener('load', function () { activate('investor', true); }, { once: true });
          return true;
        }
      }
      if (document.querySelector('script[data-mi-script="' + tab.key + '"]')) return;
      var expectedSrc = tab.script;
      var existing = Array.prototype.slice.call(document.querySelectorAll('script[src*="/js/' + tab.slug + '.js"]'));
      var sameVersion = existing.some(function (node) { return node.src === expectedSrc; });
      if (sameVersion) return;
      var script = document.createElement('script');
      script.src = tab.script;
      script.defer = true;
      script.setAttribute('data-mi-script', tab.key);
      if (tab.key === 'investor') script.onload = function () { activate('investor', true); };
      document.body.appendChild(script);
      return true;
    }

    var historyModuleJob = null;
    function historyReady(key) {
      if (!historyModuleJob) historyModuleJob = new Promise(function (resolve) {
        if (window.MarketChartHistory) { resolve(); return; }
        var script = document.createElement('script');
        script.src = ASSET_BASE + 'js/market-history.js?v=20261018-index-3y';
        script.onload = script.onerror = resolve;
        document.head.appendChild(script);
      });
      return historyModuleJob.then(function () {
        var archive = window.MarketChartHistory ? window.MarketChartHistory.load(key === 'us-macro' ? 'macro' : key) : Promise.resolve(false);
        if (key !== 'us-macro' || (window.OvernightMarket && window.OvernightMarket.cryptoTools)) return archive;
        return Promise.all([archive, new Promise(function (resolve) {
          var script = document.createElement('script');
          script.src = ASSET_BASE + 'js/overnight-market.js?v=20261226-coin-grid';
          script.onload = script.onerror = resolve; document.head.appendChild(script);
        })]);
      });
    }
    function activate(key, ready) {
      if (!ready) { historyReady(key).then(function () {
        var panel = document.querySelector('.mi-panel[data-mi-panel="' + key + '"]');
        if (panel && !panel.hidden) activate(key, true);
      }); return; }
      var tab = tabByKey(key);
      if (!tab) return;
      if (ensureScript(tab)) return; // 최신 스크립트가 붙으면 모듈이 스스로 init한다.
      var module = window[tab.globalName];
      var method = tab.method || 'init';
      if (module && typeof module[method] === 'function') {
        module[method]();
      }
    }

    function select(key) {
      if (!tabByKey(key)) return;
      TABS.forEach(function (tab) {
        var on = tab.key === key;
        var panel = document.querySelector('.mi-panel[data-mi-panel="' + tab.key + '"]');
        if (panel) panel.hidden = !on;
        var button = document.querySelector('.mi-tab[data-mi-tab="' + tab.key + '"]');
        if (button) {
          button.classList.toggle('active', on);
          button.setAttribute('aria-selected', on ? 'true' : 'false');
        }
      });
      activate(key);
    }

    function build() {
      if (document.querySelector('[data-mi-tabs]')) return;
      // 본문에 들어 있는 mount를 기준점으로 삼는다. 둘 다 없으면 이 지면이 아니다.
      var anchor = null;
      for (var i = 0; i < allTabs.length && !anchor; i++) {
        for (var j = 0; j < allTabs[i].mountIds.length && !anchor; j++) {
          anchor = document.getElementById(allTabs[i].mountIds[j]);
        }
      }
      // 본문이 빈 대분류 페이지(/page/market?view=index)에서는 기준점을 직접 만든다.
      if (!anchor && routePath() !== location.pathname.replace(/\/$/, '')) {
        var body = document.querySelector('.contents_style') || document.querySelector('.post-single-body') || document.querySelector('.entry-content');
        if (body) {
          anchor = document.createElement('div');
          anchor.id = 'kospi-futures';
          body.appendChild(anchor);
        }
      }
      if (!anchor || !anchor.parentNode) return;
      allTabs.filter(function (tab) { return !tabByKey(tab.key); }).forEach(function (tab) {
        tab.mountIds.forEach(function (id) {
          var mount = document.getElementById(id);
          if (mount) mount.hidden = true;
        });
      });

      ensureStyle(CSS_URL, 'tabs');
      // 두 탭의 CSS를 처음부터 같이 넣는다. 탭을 여는 순간 받으면 스타일 없는 화면이
      // 한 번 스쳐 지나간다(FOUC).
      TABS.forEach(function (tab) {
        (tab.styles || []).forEach(function (href) { ensureStyle(href, tab.key); });
      });

      var wrap = document.createElement('div');
      wrap.className = 'mi-wrap';
      anchor.parentNode.insertBefore(wrap, anchor);

      var bar = document.createElement('div');
      bar.className = 'mi-tabs';
      bar.setAttribute('data-mi-tabs', '1');
      bar.setAttribute('role', 'tablist');
      wrap.appendChild(bar);

      TABS.forEach(function (tab) {
        var button = document.createElement('button');
        button.type = 'button';
        button.className = 'mi-tab';
        button.textContent = tab.label;
        button.setAttribute('data-mi-tab', tab.key);
        button.setAttribute('role', 'tab');
        bar.appendChild(button);

        var panel = document.createElement('div');
        panel.className = 'mi-panel';
        panel.setAttribute('data-mi-panel', tab.key);
        wrap.appendChild(panel);
        if (tab.badge) {
          var badge = document.createElement('div');
          badge.className = 'om-live-status';
          badge.textContent = tab.badge;
          panel.appendChild(badge);
        }
        tab.mountIds.forEach(function (id) {
          var mount = document.getElementById(id);
          if (!mount) {
            mount = document.createElement('div');
            mount.id = id;
          }
          panel.appendChild(mount);
        });
      });

      bar.addEventListener('click', function (event) {
        var button = event.target && event.target.closest ? event.target.closest('[data-mi-tab]') : null;
        if (button) select(button.getAttribute('data-mi-tab'));
      });

      select(initialKey);
    }

    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', build);
    } else {
      build();
    }
  })();

  /* 홈은 기존 위젯/API를 시장 상황판 구조로 재배치한다. 백엔드 계산과 URL은 그대로 두고,
     여기서는 카드 배치·요약 집계·수급 부호 기반 규칙문만 담당한다. */
  (function buildHomeDashboard() {
    if (location.pathname !== '/' && location.pathname !== '') return;

    var feed = document.querySelector('.feed');
    var investorMount = document.getElementById('investor-trend-widget');
    var rankMount = document.getElementById('sidebar-rank');
    if (!feed) return;

    window.HomeMarketSelection = window.HomeMarketSelection || (function () {
      var selected = null;
      // 2026-09-05: 시장 경계는 js/skin-shell.js의 MarketHours 하나만 쓴다. 예전엔 이
      // 안에 직접 박아뒀는데 같은 판정이 파일마다 다른 경계로 복제돼 있었고(미국 전환
      // 17:00/20:30, 휴장 창 토09:00/토07:00), 어긋나는 구간에서 실제로 화면이 깨졌다.
      // skin.html이 skin-shell.js를 이 파일보다 먼저 defer로 부르므로 항상 존재한다.
      function autoMarket() {
        var hours = window.MarketHours;
        return hours ? hours.homeMarket() : 'domestic';
      }
      return {
        get: function () { return selected || autoMarket(); },
        set: function (market) {
          market = market === 'us' || market === 'closed' ? market : 'domestic';
          if (selected === market) return;
          selected = market;
          window.dispatchEvent(new CustomEvent('home-market-change', { detail: { market: market } }));
        }
      };
    })();

    // A panel window reuses the signed-in home and its live renderers; never bypass NineAccess.
    var panelParams = new URLSearchParams(location.search);
    var panelId = panelParams.get('home-panel');
    // 2026-12-24 ETF 수익률 표는 글로벌 시장지표로 옮겼다. 예전 새 창 주소는 그쪽으로 보낸다.
    if (panelId === 'etfs') location.replace('/page/market?view=index&tab=etf');
    var panelDefs = [
      ['market','.home-market-overview','.home-card-heading'],
      ['index1','[data-home-index-slot="primary"]','.home-index-top'],
      ['index2','[data-home-index-slot="secondary"]','.home-index-top'],
      ['index3','[data-home-index-slot="tertiary"]','.home-index-top'],
      ['summary','.home-market-summary','.hmb-summary-head'],
      ['disclosures','[data-home-disclosure-section]','.home-block-head'],
      ['news','.home-economic-content','.hen-head'],
      ['night','[data-home-night-futures]','.hmb-summary-head'],
      ['flow','[data-home-futures-flow]','.hmb-summary-head'],
      ['day','[data-home-day-futures]','.hmb-summary-head'],
      ['liquidity','[data-home-liquidity]','.hmb-summary-head'],
      ['stocks','#homeRealtimeBoard','.hrt-head']
    ];
    var selectedPanel = panelDefs.find(function (d) { return d[0] === panelId; });
    if (selectedPanel) window.HomeMarketSelection.set(panelParams.get('market') === 'us' ? 'us' : 'domestic');
    function panelUrl(id) {
      return '/?home-panel=' + encodeURIComponent(id) + '&market=' + encodeURIComponent(window.HomeMarketSelection.get());
    }
    // 2026-12-18 새 창은 선택한 블록만 조회한다. 나머지 12개 블록은 CSS로 가려지기만 했는데도
    // 지수·요약·업종·수급·공시·뉴스 API와 갱신 타이머가 전부 돌아 느렸다. 일반 홈(selectedPanel 없음)은 항상 true.
    // 2026-12-23 사용자 지시 "한국장 미국장 대시보드 필요없는 블럭 치우자": 홈에서 숨기고 조회도 하지 않는다(새 창 주소는 그대로).
    // 주간선물 시간별 매매·가격, 증시 수급 추이, 야간선물. 미국 화면의 글로벌 지수는 placeHomeMarketCards에서 숨긴다.
    var HOME_HIDDEN_PANELS = ['flow', 'day', 'liquidity', 'night'];
    function panelWants() {
      if (!selectedPanel) return Array.prototype.some.call(arguments, function (id) { return HOME_HIDDEN_PANELS.indexOf(id) < 0; });
      for (var i = 0; i < arguments.length; i++) if (arguments[i] === selectedPanel[0]) return true;
      return false;
    }
    function decoratePanelLinks() {
      panelDefs.forEach(function (d) {
        var block = dashboardSection.querySelector(d[1]), head = block && block.querySelector(d[2]);
        if (!head) return;
        if (selectedPanel) {
          if (d === selectedPanel) {
            block.classList.add('home-popup-target');
            var heading = head.querySelector('strong, h2, h3');
            if (heading) document.title = heading.textContent.trim() + ' · 9Pay';
          }
          return;
        }
        var link = head.querySelector('.home-panel-popout');
        if (!link) {
          link = document.createElement('a');
          link.className = 'home-panel-popout';
          link.target = '_blank'; link.rel = 'noopener';
          link.textContent = '↗'; link.title = '새 창으로 열기';
          link.setAttribute('aria-label', '이 대시보드 블록 새 창으로 열기');
          link.addEventListener('click', function (event) {
            link.href = panelUrl(d[0]);
            if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
            var w = window.open(link.href, '_blank', 'popup=yes,width=1100,height=760,resizable=yes,scrollbars=yes');
            if (w) { w.opener = null; event.preventDefault(); }
          });
          head.appendChild(link);
        }
        link.href = panelUrl(d[0]);
      });
    }

    var GAS_TICKER_URL = 'https://goodbyestar.cloud/gas';
    var CALENDAR_SCRIPT_URL = ((typeof NineAsset !== 'undefined' && NineAsset.base) || 'https://goodbyestarwars.github.io/tistory-ticker/') + 'js/stock-calendar.js?v=20261230-2027';
    var HOME_WIDGETS_SCRIPT_URL = document.currentScript && document.currentScript.src
      ? document.currentScript.src.replace(/skin-main(?:\.min)?\.js(?:\?.*)?$/, 'home-widgets.js?v=20261210-pc-stretch')
      : 'https://goodbyestarwars.github.io/tistory-ticker/js/home-widgets.js?v=20261224-ticker-size';
    var HOME_CHART_HOVER_SCRIPT_URL = ((typeof NineAsset !== 'undefined' && NineAsset.base) || 'https://goodbyestarwars.github.io/tistory-ticker/') + 'js/home-chart-hover.js?v=20261018-hover';
    var HOME_INVESTOR_FLOW_SCRIPT_URL = ((typeof NineAsset !== 'undefined' && NineAsset.base) || 'https://goodbyestarwars.github.io/tistory-ticker/') + 'js/investor-flow.js?v=20261223-futures-final';
    var HOME_REALTIME_TABLE_SCRIPT_URL = ((typeof NineAsset !== 'undefined' && NineAsset.base) || 'https://goodbyestarwars.github.io/tistory-ticker/') + 'js/home-realtime-table.js?v=20261230-feeds';
    var HOME_TRADE_FEEDS_SCRIPT_URL = ((typeof NineAsset !== 'undefined' && NineAsset.base) || 'https://goodbyestarwars.github.io/tistory-ticker/') + 'js/home-trade-feeds.js?v=20261230b';
    var HOME_ECONOMIC_NEWS_SCRIPT_URL = ((typeof NineAsset !== 'undefined' && NineAsset.base) || 'https://goodbyestarwars.github.io/tistory-ticker/') + 'js/home-economic-news.js?v=20261223-declutter';
  var HOME_WEEKLY_REPORT_SCRIPT_URL = ((typeof NineAsset !== 'undefined' && NineAsset.base) || 'https://goodbyestarwars.github.io/tistory-ticker/') + 'js/home-weekly-report.js?v=20261227-news-cards';

    function isWeekendReportWindow() {
      // 주말 리포트도 홈 자동 시장 선택과 같은 MarketHours 휴장 창을 따른다.
      var hours = window.MarketHours;
      return !!(hours && hours.isWeekendClosed(new Date()));
    }

    function escapeHomeHtml(value) {
      return String(value == null ? '' : value)
        .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
    }

    function fetchHomeJson(url, timeoutMs) {
      return window.NineHttp.json(url, { timeoutMs: timeoutMs || 15000 });
    }

    function readHomeDataCache(key, maxAgeMs) {
      try {
        var cached = JSON.parse(localStorage.getItem(key) || 'null');
        if (!cached || !cached.data || !cached.savedAt) return null;
        if (Date.now() - Number(cached.savedAt) > maxAgeMs) return null;
        return cached.data;
      } catch (error) {
        return null;
      }
    }

    function writeHomeDataCache(key, data) {
      try {
        localStorage.setItem(key, JSON.stringify({ savedAt: Date.now(), data: data }));
      } catch (error) {
        /* 저장 공간이 없으면 이번 응답만 표시한다. */
      }
    }

    function loadHomeScript(src, globalName) {
      if (window[globalName]) return Promise.resolve(window[globalName]);
      return new Promise(function (resolve, reject) {
        var existing = document.querySelector('script[data-home-source="' + src + '"]');
        var settled = false;
        var timeout = setTimeout(function () {
          finish(new Error(globalName + ' 스크립트 로드 시간 초과'));
        }, 10000);

        function finish(error) {
          if (settled) return;
          settled = true;
          clearTimeout(timeout);
          if (error) reject(error);
          else resolve(window[globalName]);
        }

        function bind(script) {
          script.addEventListener('load', function () {
            script.setAttribute('data-home-state', 'loaded');
            finish(window[globalName] ? null : new Error(globalName + ' 모듈 없음'));
          }, { once: true });
          script.addEventListener('error', function () {
            script.setAttribute('data-home-state', 'error');
            finish(new Error(globalName + ' 스크립트 로드 실패'));
          }, { once: true });
        }

        if (existing) {
          if (existing.getAttribute('data-home-state') === 'loaded') {
            finish(window[globalName] ? null : new Error(globalName + ' 모듈 없음'));
            return;
          }
          if (existing.getAttribute('data-home-state') === 'error') existing.remove();
          else {
            bind(existing);
            return;
          }
        }
        if (window[globalName]) {
          finish();
          return;
        }
        var script = document.createElement('script');
        script.src = src;
        script.defer = true;
        script.setAttribute('data-home-source', src);
        script.setAttribute('data-home-state', 'loading');
        bind(script);
        document.head.appendChild(script);
      });
    }

    // 시장 전환 탭의 국기: 이모지는 기기마다 색·모양이 달라(윈도우는 글자) 옆 아이콘과 같은 글자색 선 그림으로 고정한다(2026-12-27 사용자 지시).
    var FLAG_KR = '<svg class="home-flag" viewBox="-34 -24 68 48" fill="none" stroke="currentColor" aria-hidden="true" focusable="false"><rect x="-31.5" y="-21.5" width="63" height="43" rx="6" stroke-width="5"/><g stroke-width="2.4" transform="scale(.84)"><path transform="rotate(-56.31)" d="M-6 -26H6M-6 -22H6M-6 -18H6M-6 18h4.6M1.4 18H6M-6 22h4.6M1.4 22H6M-6 26h4.6M1.4 26H6"/><path transform="rotate(-123.69)" d="M-6 -26H6M-6 -22h4.6M1.4 -22H6M-6 -18H6M-6 18h4.6M1.4 18H6M-6 22H6M-6 26h4.6M1.4 26H6"/></g><g transform="rotate(-56.31)"><circle r="10" stroke-width="3"/><path fill="currentColor" stroke="none" d="M0-10A5 5 0 0 0 0 0A5 5 0 0 1 0 10A10 10 0 0 0 0-10Z"/></g></svg>';
    var FLAG_US = '<svg class="home-flag" viewBox="0 0 68 48" fill="none" stroke="currentColor" aria-hidden="true" focusable="false"><rect x="2.5" y="2.5" width="63" height="43" rx="6" stroke-width="5"/><path fill="currentColor" fill-rule="evenodd" stroke="none" d="M4 4h25v23H4zM8.4 10.5a2.1 2.1 0 1 0 4.2 0a2.1 2.1 0 1 0 -4.2 0zM19.4 10.5a2.1 2.1 0 1 0 4.2 0a2.1 2.1 0 1 0 -4.2 0zM13.9 16a2.1 2.1 0 1 0 4.2 0a2.1 2.1 0 1 0 -4.2 0zM8.4 21.5a2.1 2.1 0 1 0 4.2 0a2.1 2.1 0 1 0 -4.2 0zM19.4 21.5a2.1 2.1 0 1 0 4.2 0a2.1 2.1 0 1 0 -4.2 0z"/><path stroke-width="4" d="M33 14.5h31M33 24.5h31M4 34.5h60"/></svg>';

    function dashboardHtml() {
        return '<section class="home-dashboard home-editorial-page" aria-label="오늘의 시장 상황판">'
        + '<div class="home-market-toolbar">'
        + '<div class="home-market-switch" role="tablist" aria-label="메인 시장 전환">'
        + '<button type="button" data-world-markets-open aria-label="전 세계 증시" aria-haspopup="dialog"><span class="home-market-switch-icon" aria-hidden="true">' + window.NineUI.icon('world') + '</span><span>전 세계 증시</span></button>'
        + '<button type="button" data-home-market-switch="domestic" role="tab"><span class="home-market-switch-icon" aria-hidden="true">' + FLAG_KR + '</span><span>한국증시</span></button><button type="button" data-home-market-switch="us" role="tab"><span class="home-market-switch-icon" aria-hidden="true">' + FLAG_US + '</span><span>미국증시</span></button><button type="button" data-home-market-switch="closed" role="tab"><span class="home-market-switch-icon" aria-hidden="true">' + window.NineUI.icon('bitcoin') + '</span><span>가상자산</span></button>'
        + '</div><div class="home-switch-countdown" hidden role="timer" aria-live="off"></div></div>'
        // 2026-12-25: 옛 'Markets Closed' 안내 문구를 뺐다. js/home-widgets.js가 위치 기준으로 쓰는 빈 자리만 남긴다.
        + '<section class="home-closed-page" data-home-closed-page hidden>'
        + '</section>'
        + '<div class="home-overview-grid home-editorial-lead">'
        + '<section class="home-market-board editorial-section hmb2 home-block-column" id="homeMarketBoard">'
        + '<section class="home-market-overview ui-content-block"><div class="home-card-heading home-block-head"><div><strong class="ui-section-title" data-home-market-field="title">국내 시장</strong><span id="hmbUpdated">오늘의 시장판 · 시세 확인 중</span></div>'
        + '<div class="home-cb-wrap"><button type="button" class="vol-history-link" data-vol-open="all" data-vol-history hidden aria-expanded="false" aria-controls="volPanel">오늘 변동성 이력</button><span class="home-market-live" data-home-market-field="live">실시간</span></div></div>'
        + '<div class="hmb2-status" data-hmb-status>'
        + '<dl class="hmb-list hmb2-verdict">'
        + '<div class="hmb2-temp"><dt>증시온도</dt><dd data-market-field="temperature">데이터 확인 중</dd></div>'
        + '<div class="hmb2-direction"><dt>시장 방향</dt><dd data-market-field="direction">데이터 확인 중</dd></div>'
        + '<div class="hmb2-participation" data-home-participation aria-label="평균 100 대비 거래량"></div>'
        + '<div class="hmb2-market-ratios" data-domestic-ratios>'
        + '<div class="hmb2-temp" data-domestic-ratio="KOSPI"><dt>코스피</dt><dd>데이터 확인 중</dd></div>'
        + '<div class="hmb2-temp" data-domestic-ratio="KOSDAQ"><dt>코스닥</dt><dd>데이터 확인 중</dd></div></div>'
        + '<div class="hmp-basis hmp-note" data-participation-basis></div>'
        + '</dl>'
        + '<div class="hus-rotation hkr-rotation" data-home-kr-rotation hidden aria-label="국내 주도·주의 업종" title="국내 업종 분류 종목 표본 · 등락률 단순평균 · 지연 가능">'
        + '<div class="hus-rot-col" data-kr-rot="leaders"><strong>주도 업종 <small>종목별 평균 등락률</small></strong><ul class="hus-rot-list"><li class="ui-kpi-empty">확인 중</li></ul></div>'
        + '<div class="hus-rot-col" data-kr-rot="cautions"><strong>주의 업종 <small>종목별 평균 등락률</small></strong><ul class="hus-rot-list"><li class="ui-kpi-empty">확인 중</li></ul></div>'
        + '</div>'
        // 2026-10-15 시장 변동성 모니터: CB·사이드카·VI를 한 곳에 압축 표시하고 눌러서 상세를 연다(homeCircuitBreakerBadges가 채운다).
        + '<div class="vol-monitor" data-vol-monitor hidden></div>'
        + '</div>'
        + '</section><div class="home-index-strip" aria-label="대표 시장 지수">'
        + '<article class="home-index-card" data-home-index-slot="primary">'
        + '<div class="home-index-top home-block-head"><strong class="ui-section-title" data-index-field="label">KOSPI</strong><span data-index-field="status">· 확인 중</span></div>'
        + '<div class="home-index-price-row"><strong data-index-field="price">-</strong><em data-index-field="change">-</em></div>'
        + '<div class="home-index-chart" data-index-field="chart" aria-hidden="true"></div>'
        + '</article>'
        + '<article class="home-index-card" data-home-index-slot="secondary">'
        + '<div class="home-index-top home-block-head"><strong class="ui-section-title" data-index-field="label">KOSDAQ</strong><span data-index-field="status">· 확인 중</span></div>'
        + '<div class="home-index-price-row"><strong data-index-field="price">-</strong><em data-index-field="change">-</em></div>'
        + '<div class="home-index-chart" data-index-field="chart" aria-hidden="true"></div>'
        + '</article>'
        // 미국 세 번째 카드는 본장 전/마감 후 다우30 선물, 본장 거래 중 SOX로 자동 전환한다.
        + '<article class="home-index-card" data-home-index-slot="tertiary" hidden>'
        + '<div class="home-index-top home-block-head"><strong class="ui-section-title" data-index-field="label">필라델피아 반도체</strong><span data-index-field="status">· 확인 중</span></div>'
        + '<div class="home-index-price-row"><strong data-index-field="price">-</strong><em data-index-field="change">-</em></div>'
        + '<div class="home-index-chart" data-index-field="chart" aria-hidden="true"></div>'
        + '</article>'
        + '</div>'
        // 2026-11-07 사용자 요청: 국내 모드의 '시장 핵심 지표'를 나눠 투자자 동향은 이 자리에 두고,
        // KOSPI200 주간선물은 경제 종합뉴스 아래 '시장 보조 지표'(#homeMarketAux)로 옮긴다.
        + '<section class="home-market-summary ui-content-block"><div class="hmb-summary-head home-block-head"><strong class="ui-section-title" data-home-summary-field="title">투자자 동향</strong><span data-home-summary-field="meta">최신 데이터</span></div>'
        + '<dl class="hmb-list hmb2-core">'
        + '<div class="hmb-investor-trend" data-home-investor-trend aria-label="KOSPI KOSDAQ 당일 누적 순매수 비교">'
        + '<div class="hmb-investor-trend-head"><dt>투자자 동향</dt>'
        + '<div class="hmb-investor-mini-legend" data-home-investor-mini-legend><span class="hmb-mini-period">당일 누적 순매수</span>'
        + '<span class="is-foreign"><i aria-hidden="true"></i>외국인</span><span class="is-inst"><i aria-hidden="true"></i>기관</span>'
        + '<span class="is-indiv"><i aria-hidden="true"></i>개인</span></div>'
        + '<small class="hmb-investor-mini-fallback" data-home-investor-mini-fallback>막대 길이: 절대금액 · 두 시장 동일 눈금</small></div>'
        + '<div class="hmb-investor-trend-body"><span class="hmb-investor-loading">데이터 확인 중</span></div>'
        + '</div>'
        + '</dl>'
        // 2026-11-04 글로벌 지수(미국 모드): 지표 4종 + 현물 지수 3종. 값은 renderHomeGlobalBlock이 /futures 응답으로 채운다.
        + '<div class="hgl" data-home-global hidden><div class="ui-kpi-grid hgl-metrics">'
        + ['WTI|WTI 원유', 'USDKRW|원/달러', 'US10Y|미국 10년물', 'VIX|VIX 변동성'].map(function (def) {
          var p = def.split('|');
          return '<article class="ui-kpi-tile" data-global-tile="' + p[0] + '"><div class="ui-kpi-top"><strong>' + p[1] + '</strong></div>'
            + '<div class="ui-kpi-value-row"><strong data-global-field="price">-</strong><em data-global-field="change">-</em></div>'
            + '<small class="ui-kpi-source" data-global-field="time">확인 중</small></article>';
        }).join('')
        + '</div></div></section>'
        + '<section class="home-top-disclosures ui-content-block" aria-label="관심종목 주간 공시" data-home-disclosure-section hidden>'
        + '<div class="home-top-disclosures-head home-block-head"><strong class="ui-section-title" data-home-disclosure-field="title">관심종목 주간 공시</strong><span data-home-disclosure-field="meta">최근 7일</span></div>'
        + '<div class="home-disclosure-list" id="homeDisclosureList"><p class="home-card-state">공시를 확인하는 중...</p></div>'
        + '</section>'
        + '</section>'
        + '<section class="home-economic-news editorial-section home-block-column" id="homeEconomicNews" aria-label="실시간 경제 종합뉴스">'
        + '<div class="home-economic-disclosures-slot" data-home-disclosure-slot></div>'
        + '<section class="home-economic-content ui-content-block"><div class="hen-head home-block-head"><div><strong class="ui-section-title">경제 종합뉴스</strong><span data-hen-session>국내 · 실시간 타임라인</span></div><small class="nt-stamp" data-hen-updated>최신 뉴스 확인 중</small></div>'
        + '<div class="hen-breaking" data-hen-breaking aria-label="중요 경제 속보" hidden>'
        + '<div class="hen-breaking-head"><strong>속보</strong><span>실적 · 거시경제 · 금리</span></div>'
        + '<div class="hen-breaking-list" data-hen-breaking-list></div>'
        + '</div>'
        + '<div class="hen-list" data-hen-list><p class="home-card-state"><svg class="hb-spinner" viewBox="0 0 120 40" xmlns="http://www.w3.org/2000/svg" aria-hidden="true"><polyline pathLength="100" points="0,20 24,20 30,6 36,34 42,20 50,20 55,2 60,38 65,20 120,20"/></svg>경제 뉴스를 불러오는 중입니다.</p></div>'
        + '</section>'
        // 2026-11-04 코스피200 야간선물 독립 카드: 미국 모드에서 PC는 경제 종합뉴스 아래, 모바일은 시장 탭에 표시한다.
        + '<section class="home-night-content ui-content-block" data-home-night-futures hidden aria-label="KOSPI200 야간선물"><div class="hmb-summary-head home-block-head"><strong class="ui-section-title">KOSPI200 야간선물</strong><span data-night-field="status">확인 중</span></div>'
        + '<div class="ui-kpi-value-row"><strong data-market-field="nightFutures">데이터 확인 중</strong></div>'
        + '<div class="ui-kpi-value-row hnc-change"><em data-night-field="change">-</em></div>'
        + '<dl class="hnc-range"><div><dt>고가</dt><dd data-night-field="high">-</dd></div><div><dt>저가</dt><dd data-night-field="low">-</dd></div></dl>'
        + '<div class="home-index-chart home-night-futures-chart" data-night-futures-chart aria-hidden="true"></div>'
        + '<small class="ui-kpi-source" data-night-field="time">수신 시각 확인 중</small></section></section></div>'
        + '<section class="home-futures-pair" data-home-futures-pair aria-label="주간선물 가격과 시간별 투자자 수급">'
        + '<section class="home-futures-flow ui-content-block" data-home-futures-flow><div class="hmb-summary-head home-block-head"><strong class="ui-section-title">KOSPI200 주간선물 · 시간별 매매</strong><span data-futures-flow-total>순매수 · 계약</span></div>'
        + '<div class="hff-controls" data-no-swipe><div class="hmb-mode-segment" role="group" aria-label="선물 투자자 선택">'
        + [['all','3주체 비교'],['foreign','외국인'],['institution','기관'],['individual','개인']].map(function (p) { return '<button type="button" data-futures-actor="'+p[0]+'" aria-pressed="'+(p[0]==='all')+'">'+p[1]+'</button>'; }).join('')
        + '</div><span class="hff-combined-caption">당일 누적 흐름</span></div>'
        + '<div data-futures-flow-bars><div class="hmb-investor-spark-empty">자료 확인 중</div></div>'
        + '<div class="hff-selection-bar" data-no-swipe><div class="hff-linked-readout" data-futures-flow-readout aria-live="polite">관측 이력 대기</div>'
        + '<div class="hff-time-nav" role="group" aria-label="관측 시각 탐색"><button type="button" data-futures-step="-1" aria-label="이전 관측">‹</button><button type="button" data-futures-step="1" aria-label="다음 관측">›</button><button type="button" data-futures-latest>최근</button></div></div>'
        + '<div class="hff-selected-kpis" data-futures-selected-kpis></div>'
        + '<details class="hff-details"><summary>시간별 매매 상세</summary><div data-futures-activity-table></div></details>'
        + '<small class="ui-kpi-source" data-futures-flow-meta>선물 전체 · 자료 확인 중</small></section>'
        // 주간/야간 선물은 같은 카드 레이아웃과 30분 세션 차트를 재사용한다.
        + '<section class="home-market-aux home-night-content ui-content-block" id="homeMarketAux" data-home-market-aux data-home-day-futures aria-label="KOSPI200 주간선물"><div class="hmb-summary-head home-block-head"><strong class="ui-section-title">KOSPI200 주간선물</strong><span data-home-day-field="status">확인 중</span></div>'
        + '<div class="ui-kpi-value-row"><strong data-home-day-field="price">확인 중</strong></div>'
        + '<div class="ui-kpi-value-row hnc-change"><em data-home-day-field="change">-</em></div>'
        + '<dl class="hnc-range"><div><dt>고가</dt><dd data-home-day-field="high">-</dd></div><div><dt>저가</dt><dd data-home-day-field="low">-</dd></div><div><dt>기준가</dt><dd data-home-day-field="previous">-</dd></div></dl>'
        + '<div class="home-index-chart home-night-futures-chart" data-home-day-chart></div>'
        + '<div class="hff-linked-readout" data-futures-price-readout aria-live="polite">같은 날짜의 수급 관측 시 연동</div>'
        + '<small class="ui-kpi-source" data-home-day-field="time">기준시각 확인 중</small></section>'
        // 2026-11-20 증시 수급 추이: 주간선물 카드 아래(PC 오른쪽 열). 시장지표 국내 수급과 같은 응답·공통 InvestorFlow.homeLiquidity.
        + '<section class="home-liquidity ui-content-block" data-home-liquidity aria-label="증시 수급 추이"><div class="hmb-summary-head home-block-head"><strong class="ui-section-title">증시 수급 추이</strong><span>대기자금 · 빚투</span></div>'
        + '<div data-home-liquidity-body><div class="hmb-investor-spark-empty">자료 확인 중</div></div></section>'
        + '</section>'
        + '<section class="home-realtime-board editorial-section" id="homeRealtimeBoard" aria-label="실시간 종목판"></section>'
        + '</section>';
    }

    // 2026-10-10 국내 시장 위젯 개편 스타일. 마크업을 만들기 전에 붙여 첫 그림부터 새 모양으로 나온다.
    // 이미 적용된 link의 주소를 바꾸면 새 파일을 받는 동안 스타일이 비어 글자 크기가 튄다. 새 link를 바로 뒤에 붙이고 다 받은 뒤 옛것을 뗀다(2026-12-29).
    var oldHmbCss = document.querySelector('link[data-home-market-board-css], link[href*="/css/home-market-board.css"]');
    var hmbCss = document.createElement('link');
    hmbCss.rel = 'stylesheet';
    if (oldHmbCss) {
      hmbCss.addEventListener('load', function () { oldHmbCss.remove(); }, { once: true });
      oldHmbCss.parentNode.insertBefore(hmbCss, oldHmbCss.nextSibling);
    } else document.head.appendChild(hmbCss);
    hmbCss.href = 'https://goodbyestarwars.github.io/tistory-ticker/css/home-market-board.css?v=20261230-night';
    hmbCss.setAttribute('data-home-market-board-css', '1');
    var dashboard = document.createElement('div');
    dashboard.innerHTML = dashboardHtml();
    var dashboardSection = dashboard.firstElementChild;
    if (selectedPanel) {
      document.body.classList.add('home-panel-window');
      var popupTarget = dashboardSection.querySelector(selectedPanel[1]);
      if (popupTarget) popupTarget.classList.add('home-popup-target');
    }
    decoratePanelLinks();
    // The stock board builds its header asynchronously and rebuilds it on market changes.
    var realtimeMount = dashboardSection.querySelector('#homeRealtimeBoard');
    if (realtimeMount && window.MutationObserver) new MutationObserver(decoratePanelLinks).observe(realtimeMount, {childList:true, subtree:false});
    // Own the dependency at the asynchronous dashboard mount as well as in the skin.
    // The shared module guards duplicate loads and rebinds its existing timer.
    loadHomeScript('https://goodbyestarwars.github.io/tistory-ticker/js/home-switch-countdown.js?v=20261231-kma', 'HomeSwitchCountdown')
      .then(function (countdown) { countdown.refresh(); })
      .catch(function (error) { console.warn('홈 원형 시계 초기화 실패', error); });

    function field(name) {
      return dashboardSection.querySelector('[data-market-field="' + name + '"]');
    }

    function setField(name, text, tone) {
      var element = field(name);
      if (!element) return;
      var fullText = text == null ? '' : String(text);
      // 요약 API가 일시적으로 '?'를 반환해도 사용자가 의미 없는 물음표를
      // 지표 값으로 오해하지 않도록 상태 문구로 바꿔 표시한다.
      var placeholderOnly = /^\?+$/.test(fullText.trim());
      if (placeholderOnly) fullText = '';
      element.textContent = fullText;
      element.hidden = placeholderOnly;
      // 2026-10-23 사용자 요청: hover 설명(native tooltip, '?' 커서)은 없애고 접근성 레이블만 유지한다.
      element.setAttribute('aria-label', fullText);
      element.classList.remove('home-positive', 'home-negative', 'home-neutral');
      if (tone) element.classList.add(tone);
    }

    var homeShowsUs = false;
    var homeSummarySlot = null;
    var homeMobileMarket = window.matchMedia && window.matchMedia('(max-width: 720px)');
    var homeWideMarket = window.matchMedia && window.matchMedia('(min-width: 1101px)');
    function placeHomeMarketCards(isUs, summary, nightFutures) {
      if (!selectedPanel) {
        var hidden = [dashboardSection.querySelector('[data-home-futures-pair]'), nightFutures];
        hidden.forEach(function (node) { if (node) node.style.display = 'none'; });
        // 2026-12-24 사용자 요청: 국내 모드의 '국내 시장·투자자 동향' 카드는 홈에서 뺀다(투자자 수급은 시장지표 > 국내 투자자 수급).
        // 마크업·데이터 갱신은 그대로 둔다(?home-panel= 직접 화면과 상단 지수 띠 거래량이 같이 쓴다). 모바일 지수 카드는 남긴다.
        if (summary) summary.style.display = 'none';
        var boardCard = dashboardSection.querySelector('#homeMarketBoard');
        var overviewCard = boardCard && boardCard.querySelector('.home-market-overview');
        if (overviewCard) overviewCard.style.display = isUs ? '' : 'none';
        if (boardCard) boardCard.classList.toggle('is-card-off', !isUs);
      }
      if (!summary || !nightFutures) return;
      var news = dashboardSection.querySelector('#homeEconomicNews');
      var market = dashboardSection.querySelector('#homeMarketBoard');
      if (!news || !market) return;
      if (!homeSummarySlot) {
        homeSummarySlot = document.createComment('home-summary-original-slot');
        summary.parentNode.insertBefore(homeSummarySlot, summary);
      }
      // 2026-12-09 사용자 요청("야간선물 box를 왼쪽으로 옮겨서 가로를 맞춰줘"): 미국 모드는 PC에서도 야간선물을 왼쪽 시장 칸 맨 아래에 둔다
      // (오른쪽 뉴스 칸 아래에 붙어 왼쪽 칸 밑이 비던 문제). 국내 모드는 기존대로 뉴스 칸.
      // 2026-12-10 사용자 요청("뉴스가 아니라 블럭(야간선물, 글로벌 지수)을 옮기는 게 낫지 않아?"): PC 2단(1101px 이상) 미국 모드는
      // 왼쪽(시장 상황·지수 3장·ETF)이 오른쪽 뉴스보다 훨씬 길어 좌우 균형이 깨졌다. 글로벌 지수·야간선물을 오른쪽 뉴스 칸 아래로 옮긴다.
      // 뉴스 목록은 남는 높이만큼만 보인다(home-economic-news.js). 1100px 이하·모바일은 아래 기존 배치.
      var wideUs = isUs && !!(homeWideMarket && homeWideMarket.matches);
      if (wideUs) {
        summary.setAttribute('data-home-global-panel', '');
        if (summary.parentNode !== news || nightFutures.previousSibling !== summary || news.lastChild !== nightFutures) {
          news.appendChild(summary);
          news.appendChild(nightFutures);
        }
        return;
      }
      var nightParent = isUs ? market : news;
      if (nightFutures.parentNode !== nightParent) nightParent.appendChild(nightFutures);
      if (isUs) {
        summary.setAttribute('data-home-global-panel', '');
        if (summary.nextSibling !== nightFutures) nightParent.insertBefore(summary, nightFutures);
      } else {
        summary.removeAttribute('data-home-global-panel');
        if (homeSummarySlot.nextSibling !== summary) homeSummarySlot.parentNode.insertBefore(summary, homeSummarySlot.nextSibling);
      }
    }
    if (homeMobileMarket) {
      var onHomeMarketWidthChange = function () {
        placeHomeMarketCards(homeShowsUs, dashboardSection.querySelector('.home-market-summary'),
          dashboardSection.querySelector('[data-home-night-futures]'));
      };
      if (homeMobileMarket.addEventListener) homeMobileMarket.addEventListener('change', onHomeMarketWidthChange);
      else if (homeMobileMarket.addListener) homeMobileMarket.addListener(onHomeMarketWidthChange);
      if (homeWideMarket && homeWideMarket.addEventListener) homeWideMarket.addEventListener('change', onHomeMarketWidthChange);
      else if (homeWideMarket && homeWideMarket.addListener) homeWideMarket.addListener(onHomeMarketWidthChange);
    }
    function applyHomeSummarySession(session) {
      var isUs = !!session && session.market === 'us';
      var usSession = isUs ? usRegularSessionState() : null;
      var title = dashboardSection.querySelector('[data-home-summary-field="title"]');
      var meta = dashboardSection.querySelector('[data-home-summary-field="meta"]');
      var labels = dashboardSection.querySelectorAll('.hmb-list dt');
      var investorTrend = dashboardSection.querySelector('[data-home-investor-trend]');
      var nightFutures = dashboardSection.querySelector('[data-home-night-futures]');
      var summary = title && title.closest('.home-market-summary');
      placeHomeMarketCards(isUs, summary, nightFutures);
      if (title) title.textContent = isUs ? '글로벌 지수' : '투자자 동향';
      var marketAux = dashboardSection.querySelector('[data-home-market-aux]');
      if (marketAux) marketAux.hidden = isUs;
      if (meta) {
        meta.textContent = '지표별 수집 시각';
        meta.hidden = !isUs;
      }
      var metricControls = dashboardSection.querySelector('[data-home-metric-controls]');
      if (metricControls) metricControls.hidden = isUs;
      if (labels[0]) labels[0].textContent = isUs && usSession && !usSession.open ? '시장 상태' : '상승 종목 비율';
      // Outside the US cash session, the large "시장 방향" headline already
      // shows the same "본장 개장 전 / 본장 마감 / 미국장 휴장" label.
      // Hide only the duplicate small row, not the headline or live futures.
      // Restore it for the US regular session (breadth) and domestic market (temperature).
      var secondaryMarketStatus = dashboardSection.querySelector('.hmb2-verdict > .hmb2-temp');
      // 국내·미국이 같은 상승 비율 행과 막대를 공유한다.
      if (secondaryMarketStatus) secondaryMarketStatus.hidden = true;
      var domesticRatios = dashboardSection.querySelector('[data-domestic-ratios]');
      if (domesticRatios) domesticRatios.hidden = isUs;
      if (investorTrend) investorTrend.hidden = isUs;
      if (nightFutures) nightFutures.hidden = !isUs;
      // 미국 모드: 선물·업종 패널과 글로벌 지표 패널이 기존 '시장 요약'(핵심 지표) 칸을 대신한다. 국내 모드는 그대로.
      dashboardSection.classList.toggle('is-us-market', isUs);
      var soxCard = homeIndexCard('tertiary');
      if (soxCard) soxCard.hidden = !isUs;
      var domesticRotation = dashboardSection.querySelector('[data-home-kr-rotation]');
      if (domesticRotation) domesticRotation.hidden = isUs;
      var globalBlock = dashboardSection.querySelector('[data-home-global]');
      if (globalBlock) globalBlock.hidden = !isUs;
      var futuresFlow = dashboardSection.querySelector('[data-home-futures-flow]');
      if (futuresFlow) futuresFlow.hidden = isUs;
      var pair = dashboardSection.querySelector('[data-home-futures-pair]');
      if (pair) pair.hidden = isUs || !!session.closed;
      // 핵심 지표 칸은 미국 모드에서 '글로벌 지수'가 된다(투자자 동향 목록은 국내 모드 전용).
      var coreList = summary && summary.querySelector('.hmb2-core');
      if (coreList) coreList.hidden = isUs;
      if (!isUs) renderHomeDayFutures(homeDayFutureQuote, false);
      if (isUs) renderHomeUsPanels();
      var verdict = dashboardSection.querySelector('.hmb2-verdict');
      if (verdict) verdict.classList.toggle('has-market-breadth', !isUs || !!(usSession && usSession.open));
      homeShowsUs = isUs;
      renderMarketParticipation();
    }

    function sectorSummary(data) {
      var groups = {};
      var payload = data && data.data && typeof data.data === 'object' ? data.data : (data || {});
      var all = [];
      ['KOSPI', 'KOSDAQ'].forEach(function (market) {
        if (Array.isArray(payload[market])) all = all.concat(payload[market]);
      });
      // GAS bubble 응답은 KOSPI/KOSDAQ 배열을 사용하고, market-board 응답은
      // rows/sections를 사용한다. 홈에서는 어느 응답이 캐시되었는지와 관계없이
      // 같은 업종 요약으로 정규화한다.
      if (!all.length && Array.isArray(payload.rows)) all = payload.rows.slice();
      if (!all.length && payload.sections && typeof payload.sections === 'object') {
        var seen = {};
        Object.keys(payload.sections).forEach(function (key) {
          (Array.isArray(payload.sections[key]) ? payload.sections[key] : []).forEach(function (item) {
            var code = String(item && (item.code || item.symbol || item.name) || '');
            if (code && seen[code]) return;
            if (code) seen[code] = true;
            all.push(item);
          });
        });
      }
      all.forEach(function (item) {
        var changeRate = Number(item && (item.changeRate != null ? item.changeRate : item.change_rate));
        if (!isFinite(changeRate)) return;
        // 2026-12-09 사용자 지시("다 통일시켜"): 홈 주도·주의 업종도 사이트 공통 업종(familiar-v3)으로 묶는다.
        // 서버가 시총 버블 종목마다 붙인 industry만 쓰고, 내 카테고리용 sectors(예전 테마 이름)는 업종으로 쓰지 않는다.
        var sectors = item && item.industry ? [item.industry] : [];
        sectors.forEach(function (sector) {
          sector = String(sector || '').trim();
          if (!sector || /^(미분류|unknown|n\/a|na|-|기타)$/i.test(sector)) return;
          if (!groups[sector]) groups[sector] = { total: 0, count: 0 };
          groups[sector].total += changeRate;
          groups[sector].count += 1;
        });
      });
      var rows = Object.keys(groups).map(function (sector) {
        return { sector: sector, average: groups[sector].total / groups[sector].count, count: groups[sector].count };
      }).sort(function (a, b) { return b.average - a.average; });
      return {
        leaders: rows.filter(function (item) { return item.average > 0; }).slice(0, 3),
        cautions: rows.filter(function (item) { return item.average < 0; }).slice(-3).reverse()
      };
    }

    function sectorSummaryText(items, emptyText) {
      var names = (items || []).map(function (item) { return String(item && (item.sector || item.industry) || '').trim(); })
        .filter(function (name) { return name && !/^(미분류|unknown|n\/a|na|-|기타)$/i.test(name); });
      return names.length ? names.join(' · ') : (emptyText || '업종 데이터 없음');
    }

    function resolveMarketDirection(marketTemp, indexRates) {
      var components = marketTemp && marketTemp.components;
      var rise = components && components.riseRatio;
      var avgChange = components && components.avgChange;
      var riseRatio = rise && typeof rise.ratio === 'number' ? rise.ratio : null;
      var averageRate = avgChange && typeof avgChange.avgChangeRate === 'number'
        ? avgChange.avgChangeRate
        : null;

      // 미국 요약은 거래대금 상위 종목의 상승 비율만 보면, 지수 하락일에도
      // 일부 종목의 상승으로 "강한 강세"가 나올 수 있다. 나스닥·S&P500이
      // 모두 같은 방향이면 대표 지수 방향을 우선하고, 서로 엇갈리면 혼조로 둔다.
      var validIndexRates = Array.isArray(indexRates) ? indexRates.filter(function (rate) { return typeof rate === 'number' && isFinite(rate); }) : [];
      if (validIndexRates.length >= 2) {
        var indexUp = validIndexRates.every(function (rate) { return rate > 0; });
        var indexDown = validIndexRates.every(function (rate) { return rate < 0; });
        var indexAverage = validIndexRates.reduce(function (sum, rate) { return sum + rate; }, 0) / validIndexRates.length;
        if (indexDown) {
          if ((riseRatio != null && riseRatio <= 0.3) || (averageRate != null && averageRate <= -1) || indexAverage <= -1) {
            return { label: '강한 약세', tone: 'home-negative' };
          }
          return { label: '약세 우위', tone: 'home-negative' };
        }
        if (!indexUp) return { label: '혼조', tone: 'home-neutral' };
        if (riseRatio != null && averageRate != null && riseRatio >= 0.85 && averageRate >= 1 && indexAverage >= 1) {
          return { label: '급등', tone: 'home-positive' };
        }
        if ((riseRatio != null && riseRatio >= 0.7) && (averageRate == null || averageRate >= 0) && indexAverage >= 0) {
          return { label: '강한 강세', tone: 'home-positive' };
        }
        if (riseRatio != null && riseRatio >= 0.55) return { label: '상승 우위', tone: 'home-positive' };
        return { label: '혼조', tone: 'home-neutral' };
      }

      // 증시온도 계산에 이미 포함된 전체 시장 상승 비율과 평균등락률을 함께 본다.
      // 숫자가 없는 경우에는 임의 상태를 만들지 않는다.
      if (riseRatio != null && averageRate != null && riseRatio <= 0.15 && averageRate <= -1) {
        return { label: '급락', tone: 'home-negative' };
      }
      if ((riseRatio != null && riseRatio <= 0.3) || (averageRate != null && averageRate <= -1)) {
        return { label: '강한 약세', tone: 'home-negative' };
      }
      if (riseRatio != null && averageRate != null && riseRatio >= 0.85 && averageRate >= 1) {
        return { label: '급등', tone: 'home-positive' };
      }
      if ((riseRatio != null && riseRatio >= 0.7) || (averageRate != null && averageRate >= 1)) {
        return { label: '강한 강세', tone: 'home-positive' };
      }
      if (riseRatio != null && riseRatio <= 0.45) return { label: '약세 우위', tone: 'home-negative' };
      if (riseRatio != null && riseRatio >= 0.55) return { label: '상승 우위', tone: 'home-positive' };
      if (riseRatio != null || averageRate != null) {
        return { label: '혼조', tone: 'home-neutral' };
      }
      return { label: '데이터 확인 중', tone: 'home-neutral' };
    }

    function renderMarketExchange(market) {
      var exchange = market && market.components && market.components.exchange;
      if (!exchange || typeof exchange.price !== 'number') return;
      var exchangeRate = Number(exchange.changeRate);
      var arrow = exchangeRate > 0 ? ' ▲' : exchangeRate < 0 ? ' ▼' : '';
      setField('exchange', exchange.price.toLocaleString('ko-KR', { maximumFractionDigits: 1 }) + '원' + arrow,
        exchangeRate > 0 ? 'home-positive' : exchangeRate < 0 ? 'home-negative' : 'home-neutral');
    }

    // 2026-10-02 사용자 지적("대시보드는 21.2도 중립인데 증시온도 페이지에는 온도가 없어"): 페이지는
    // 2026-09-07 개편부터 3축 종합점수(score100)를 보여 주는데 대시보드만 GAS 레거시 온도(℃)를 읽고 있었다.
    // VM /market-temp의 종합점수·3단계 등급만 쓴다. 실패 시 같은 계약의 최근 캐시/지연을 표시한다.
    var homeVmScoreText = '';

    function setHomeVmScore(data) {
      if (!data || data.score100 == null || data.score100 === '') return;
      var score = Number(data.score100);
      if (!isFinite(score) || score < 0 || score > 100) return;
      var label = data.grade3 && data.grade3.label ? ' ' + data.grade3.label : '';
      homeVmScoreText = Math.round(score) + '점' + label;
      renderDomesticBreadth(data);
    }

    // Domestic headline uses the same two indices and full-market counts shown
    // below it. The temperature's screened sample is not a market-wide breadth.
    var homeDomesticMarketTemp = null;
    function resolveDomesticMarketDirection(market, items) {
      var rates = ['KOSPI', 'KOSDAQ'].map(function (symbol) {
        var item = (items || []).find(function (row) { return row && row.symbol === symbol; });
        if (!item || item.stale || item.change_rate == null || item.change_rate === '') return null;
        var at = Date.parse(item.updated_at || '');
        if (!isFinite(at) || Date.now() - at < -60000 || (!item.market_closed && Date.now() - at > 300000)) return null;
        var rate = Number(item.change_rate);
        return isFinite(rate) ? rate : null;
      });
      if (rates.some(function (rate) { return rate === null; })) return { label: '데이터 확인 중', tone: 'home-neutral' };
      var total = market && market.marketBreadth && market.marketBreadth.total;
      var ratio = total && typeof total.up === 'number' && typeof total.down === 'number'
        && typeof total.total === 'number' && total.total > 0 && total.up >= 0 && total.down >= 0
        && total.up + total.down <= total.total ? total.up / total.total : null;
      var down = rates.every(function (rate) { return rate < 0; });
      var up = rates.every(function (rate) { return rate > 0; });
      if (!down && !up) return { label: '혼조', tone: 'home-neutral' };
      if (down) {
        if (ratio != null && ratio <= 0.15 && rates.every(function (rate) { return rate <= -1; })) return { label: '급락', tone: 'home-negative' };
        return { label: (ratio != null && ratio <= 0.3) || rates.every(function (rate) { return rate <= -1; }) ? '강한 약세' : '약세 우위', tone: 'home-negative' };
      }
      if (ratio != null && ratio >= 0.85 && rates.every(function (rate) { return rate >= 1; })) return { label: '급등', tone: 'home-positive' };
      if (ratio != null && ratio <= 0.45) return { label: '지수 상승·종목 약세', tone: 'home-neutral' };
      return { label: ratio != null && ratio >= 0.7 ? '강한 강세' : '상승 우위', tone: 'home-positive' };
    }

    function renderDomesticDirection(market) {
      if (homeMarketSession().market !== 'domestic') return;
      var direction = resolveDomesticMarketDirection(market, latestHomeIndices);
      setField('direction', direction.label, direction.tone);
    }

    function renderMarketTemperature(market) {
      if (market && typeof market.score100 === 'number' && isFinite(market.score100)) {
        setHomeVmScore(market);
        homeDomesticMarketTemp = market;
        renderDomesticDirection(market);
        var exchange = market.components && market.components.exchange;
        if (exchange && typeof exchange.price === 'number') {
          var exchangeRate = Number(exchange.changeRate);
          var arrow = exchangeRate > 0 ? ' ▲' : exchangeRate < 0 ? ' ▼' : '';
          setField('exchange', exchange.price.toLocaleString('ko-KR', { maximumFractionDigits: 1 }) + '원' + arrow,
            exchangeRate > 0 ? 'home-positive' : exchangeRate < 0 ? 'home-negative' : 'home-neutral');
        }
        var updated = document.getElementById('hmbUpdated');
        if (updated && market.updatedAt) updated.textContent = window.NineTime.updated(market.updatedAt) || ('시황 ' + formatHomeTimestamp(market.updatedAt) + ' 기준');
      }
    }

    var MARKET_TEMP_VM_URL = 'https://goodbyestar.cloud/market-temp';

    // 공통 요약 막대. 보합·미분류는 배경으로 남겨 하락으로 합치지 않는다.
    function renderHomeRiseRatio(upRatio, downRatio, targetRow) {
      var valid = typeof upRatio === 'number' && isFinite(upRatio) && upRatio >= 0 && upRatio <= 1;
      var row = targetRow || dashboardSection.querySelector('.hmb2-verdict > .hmb2-temp');
      var value = row && row.querySelector('dd');
      if (value) {
        value.textContent = valid ? (targetRow ? '상승 ' : '') + (upRatio * 100).toFixed(1) + '%' : '데이터 확인 중';
        value.className = valid ? upRatio >= 0.55 ? 'home-positive' : upRatio <= 0.45 ? 'home-negative' : 'home-neutral' : 'home-neutral';
      }
      var bar = row && row.querySelector('[data-hmb-upbar]');
      if (!valid) { if (bar) bar.hidden = true; return; }
      if (!row) return;
      if (!bar) {
        bar = document.createElement('span');
        bar.className = 'hmb2-upbar';
        bar.setAttribute('data-hmb-upbar', '');
        bar.innerHTML = '<i class="is-up"></i><i class="is-flat"></i><i class="is-down"></i>';
        row.appendChild(bar);
      }
      var down = typeof downRatio === 'number' && isFinite(downRatio) ? Math.max(0, Math.min(1 - upRatio, downRatio)) : 0;
      bar.querySelector('.is-up').style.width = (upRatio * 100).toFixed(2) + '%';
      bar.querySelector('.is-down').style.width = (down * 100).toFixed(2) + '%';
      var flatBar = bar.querySelector('.is-flat');
      if (flatBar) flatBar.style.width = ((1 - upRatio - down) * 100).toFixed(2) + '%';
      bar.setAttribute('role', 'img');
      bar.setAttribute('aria-label', '상승 ' + (upRatio * 100).toFixed(1) + '% · 하락 ' + (down * 100).toFixed(1) + '% · 나머지 보합·미분류');
      bar.title = bar.getAttribute('aria-label');
      bar.hidden = false;
    }

    // 국내 전종목 집계와 미국 조회 표본은 같은 표시기를 쓰되 집계 범위를 구분한다.
    function renderHomeBreadthEntry(row, label, entry, isSample) {
      if (!row) return;
      if (entry && typeof entry.up === 'number' && typeof entry.down === 'number') {
        var count = typeof entry.total === 'number' ? entry.total : entry.up + entry.down + (entry.flat || 0);
        if (count > 0 && entry.up >= 0 && entry.down >= 0 && entry.up + entry.down <= count) {
          var flat = typeof entry.flat === 'number' ? entry.flat : null;
          row.classList.remove('hmb2-temp');
          row.innerHTML = '<dt>' + label + '</dt>'
            + '<span class="hmb2-breadth-total">' + (isSample ? '집계 ' : '전체 ') + count.toLocaleString('ko-KR') + '종목</span><dd></dd>'
            + '<span class="hmb2-upbar" data-hmb-upbar><i class="is-up"></i><i class="is-flat"></i><i class="is-down"></i></span>'
            + '<span class="hmb2-breadth-counts"><span>상승 <b class="home-positive">' + entry.up.toLocaleString('ko-KR') + '</b></span>'
            + '<span>' + (flat === null ? '미분류' : '보합') + ' <b>' + (flat === null ? count - entry.up - entry.down : flat).toLocaleString('ko-KR') + '</b></span>'
            + '<span>하락 <b class="home-negative">' + entry.down.toLocaleString('ko-KR') + '</b></span></span>';
          renderHomeRiseRatio(entry.up / count, entry.down / count, row);
          return;
        }
      }
      row.classList.add('hmb2-temp');
      row.innerHTML = '<dt>' + label + '</dt><dd></dd>';
      renderHomeRiseRatio(null, null, row);
    }

    function renderDomesticBreadth(data) {
      if (homeMarketSession().market !== 'domestic') return;
      var byMarket = data && data.marketBreadth && data.marketBreadth.byMarket;
      ['KOSPI', 'KOSDAQ'].forEach(function (key) {
        var row = dashboardSection.querySelector('[data-domestic-ratio="' + key + '"]');
        renderHomeBreadthEntry(row, key === 'KOSPI' ? '코스피' : '코스닥', byMarket && byMarket[key], false);
      });
    }

    function loadHomeIndexBreadth() {
      if (!panelWants('market', 'index1', 'index2', 'index3', 'summary')) return;
      if (homeMarketSession().market !== 'domestic') return;
      loadDomesticParticipation();
      fetchHomeJson(MARKET_TEMP_VM_URL, 12000).then(function (body) {
        if (homeMarketSession().market !== 'domestic') return;
        var data = body && body.data ? body.data : body;
        renderMarketTemperature(data);
        renderDomesticBreadth(data);
      }).catch(function () { /* 기존 정상 표시를 유지한다. */ });
    }

    function nyClockParts(now) {
      var parts = new Intl.DateTimeFormat('en-US', {
        timeZone: 'America/New_York',
        weekday: 'short',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
        hourCycle: 'h23'
      }).formatToParts(now || new Date()).reduce(function (result, part) {
        result[part.type] = part.value;
        return result;
      }, {});
      var hour = Number(parts.hour);
      if (hour === 24) hour = 0;
      return { weekday: parts.weekday, minutes: hour * 60 + Number(parts.minute) };
    }

    function usRegularSessionState(now) {
      var hours = window.MarketHours;
      var state = hours && hours.us ? hours.us(now) : null;
      if (!state) return { open: false, label: '미국장 상태 확인 중', subtitle: '미국 현물 · 상태 확인 중' };
      return { open: state.open && state.phase === 'regular', phase: state.phase,
        label: state.label, subtitle: '미국 현물 · ' + state.label };
    }

    // CME 주가지수 선물 거래시간(ET) 근사. 일요일 18:00에 열려 금요일 17:00에 닫히고,
    // 매일 17:00~18:00 한 시간을 쉰다. 공휴일 단축거래는 반영하지 않는다.
    function usFuturesSessionOpen(now) {
      var clock;
      try {
        clock = nyClockParts(now);
      } catch (error) {
        return false;
      }
      if (clock.weekday === 'Sat') return false;
      if (clock.weekday === 'Sun') return clock.minutes >= 18 * 60;
      if (clock.weekday === 'Fri') return clock.minutes < 17 * 60;
      return clock.minutes < 17 * 60 || clock.minutes >= 18 * 60;
    }

    // 2026-09-04: 미국 화면의 상단 지수 스트립이 항상 나스닥·S&P500 "현물"을 그리고 있었다.
    // 현물은 한국시간 22:30~05:00(서머타임 기준)에만 움직여서, 낮에 미국증시 탭을 열면
    // 전날 종가가 그대로 굳어 있는 카드를 계속 보게 된다(사용자 지적: "미국 실시간 티커에
    // 표현만 되는게 있어"). 본장이 닫혀 있고 지수선물이 열려 있는 시간대에는 이미 수집 중인
    // 나스닥100·S&P500 선물로 바꿔 실제로 움직이는 값을 보여준다.
    // 2026-12-07 사용자 지시: 23시간 현물(나이트세션) 도입 후 미국 대시보드 기준을 현물/선물 중 고를 수 있게 한다.
    // 현물: 정규장=공식 지수, 그 밖=현물 ETF(QQQ·SPY·SOXX). 선물: 시간과 무관하게 CME 지수선물. 선택은 이 브라우저에만 저장.
    function homeUsSourcePref() {
      try { return localStorage.getItem('home-us-source') === 'futures' ? 'futures' : 'cash'; } catch (e) { return 'cash'; }
    }
    function usFuturesState(spot) {
      return {
        source: 'futures',
        keys: ['NASDAQ100', 'SP500'],
        labels: ['나스닥100 선물(CME)', 'S&P500 선물(CME)'],
        live: '나스닥100 · S&P500 선물(CME)',
        statusLabel: usFuturesSessionOpen() ? '선물 거래중' : '선물 마감',
        subtitle: '미국 지수선물(CME) · 현물 지수와 값이 다름(현물 ' + spot.label + ')'
      };
    }
    function usIndexSessionState(now) {
      var spot = usRegularSessionState(now);
      if (homeUsSourcePref() === 'futures') return usFuturesState(spot);
      if (spot.open) {
        return {
          source: 'spot',
          keys: ['NASDAQ_INDEX', 'SP500_INDEX'],
          labels: ['나스닥 종합 현물', 'S&P500 현물'],
          live: '나스닥 종합 · S&P500 현물',
          statusLabel: spot.label,
          subtitle: spot.subtitle
        };
      }
      // 2026-12-09 사용자 결정: 상단 ETF 카드(QQQ·SPY)는 아래 주요 ETF 표와 겹쳐 제거하고, 표의 '지금' 열로 옮겼다.
      // 2026-12-11 사용자 지적("선물 --> 현물 안바뀌네"): 카드가 23시간 다시 보이면서 정규장 밖 [현물]도 선물을 그려
      // 토글이 무의미했다. [현물] 선택 시 정규장 밖은 23시간 거래되는 현물 ETF(QQQ·SPY)로 그린다.
      return { source: 'etf', keys: ['QQQ', 'SPY'],
        labels: ['나스닥100 ETF · QQQ', 'S&P500 ETF · SPY'],
        live: '미국 현물 ETF(QQQ·SPY)', statusLabel: spot.label,
        subtitle: '미국 현물 ETF · ' + spot.label + ' · 공식 지수와 별도' };
    }

    // 2026-09-05: 코스피 야간선물 휴장 판정을 js/skin-shell.js의 MarketHours로 옮겼다.
    // 휴장일 표가 이 파일·kospi-futures.js·domestic-market-indicators.js 세 곳에
    // 복제돼 있어서, 해가 바뀌면 세 군데를 다 고쳐야 했다. 이제 한 곳만 고친다.
    function isNightFuturesHoliday() {
      var hours = window.MarketHours;
      return hours ? hours.isNightSessionHoliday() : false;
    }

    function summarizeUsMarket(data, indexItems) {
      var payload = data && data.data ? data.data : data;
      var rows = payload && payload.rows ? payload.rows : [];
      var valid = rows.map(function (row) {
        return { rate: row && row.change_rate != null && row.change_rate !== '' ? Number(row.change_rate) : NaN, industry: String(row && row.industry || '').trim() };
      }).filter(function (row) { return isFinite(row.rate); });
      if (!valid.length) return null;
      var rising = valid.filter(function (row) { return row.rate > 0; }).length;
      var riseRatio = rising / valid.length;
      var averageRate = valid.reduce(function (sum, row) { return sum + row.rate; }, 0) / valid.length;
      var groups = {};
      valid.forEach(function (row) {
        if (!row.industry) return;
        if (!groups[row.industry]) groups[row.industry] = { total: 0, count: 0 };
        groups[row.industry].total += row.rate;
        groups[row.industry].count += 1;
      });
      var industries = Object.keys(groups).map(function (industry) {
        return { industry: industry, average: groups[industry].total / groups[industry].count };
      }).sort(function (a, b) { return b.average - a.average; });
      var eligibleIndustries = industries.filter(function (item) {
        return item.industry && !/^(미분류|unknown|n\/a|na|-|기타)$/i.test(item.industry);
      });
      // 지수 하락일에는 모든 업종의 평균이 음수가 될 수 있다. 양수 업종만
      // 주도 업종으로 고르면 이 경우 빈 칸이 되므로, 상승 업종이 없을 때는
      // 상대적으로 덜 하락한 상위 업종을 주도 업종으로 표시한다.
      var leaders = eligibleIndustries.filter(function (item) { return item.average > 0; }).slice(0, 3);
      if (!leaders.length) leaders = eligibleIndustries.slice(0, 3);
      var cautions = eligibleIndustries.filter(function (item) { return item.average < 0; }).slice(-3).reverse();
      if (!cautions.length) cautions = eligibleIndustries.slice(-3).reverse();
      var indexRates = (indexItems || [])
        .filter(function (item) { return item && (item.symbol === 'NASDAQ_INDEX' || item.symbol === 'SP500_INDEX'); })
        .map(function (item) { return Number(item.change_rate); })
        .filter(function (rate) { return isFinite(rate); });
      var usSession = usRegularSessionState();
      return {
        riseRatio: riseRatio,
        breadth: { up: rising, down: valid.filter(function (row) { return row.rate < 0; }).length, flat: valid.filter(function (row) { return row.rate === 0; }).length, total: valid.length },
        averageRate: averageRate,
        direction: usSession.open ? resolveMarketDirection({ components: {
          riseRatio: { ratio: riseRatio },
          avgChange: { avgChangeRate: averageRate }
        } }, indexRates) : { label: usSession.label, tone: 'home-neutral' },
        sessionState: usSession,
        leaders: leaders,
        cautions: cautions,
        updatedAt: payload && payload.updatedAt
      };
    }

    function renderUsMarketSummary(data) {
      latestUsBoardData = data;
      var summary = summarizeUsMarket(data, latestHomeIndices);
      if (!summary) {
        setField('temperature', '데이터 확인 중', 'home-neutral');
        setField('leaders', '데이터 확인 중', 'home-neutral');
        setField('cautions', '데이터 확인 중', 'home-neutral');
        return;
      }
      var sessionOpen = !summary.sessionState || summary.sessionState.open;
      if (!sessionOpen) setField('direction', summary.direction.label, summary.direction.tone);
      setField('leaders', sectorSummaryText(summary.leaders, '업종 데이터 없음'), 'home-positive');
      setField('cautions', sectorSummaryText(summary.cautions, '업종 데이터 없음'), 'home-negative');
      var updated = document.getElementById('hmbUpdated');
      if (updated && summary.updatedAt) updated.textContent = window.NineTime.updated(summary.updatedAt) || (formatHomeTimestamp(summary.updatedAt) + ' 기준');
    }

    function renderUsIndexBreadth(body) {
      latestHomeParticipation.us = body;
      renderTickerVolumes();
      if (homeMarketSession().market !== 'us') return;
      renderMarketParticipation();
      // 2026-12-24 사용자 지시: 상승·하락 비율 막대는 뺐다. 집계는 '시장 방향' 판정에만 쓴다(S&P 500·나스닥 종합).
      var ratios = [];
      ['SP500', 'NASDAQ'].forEach(function (key) {
        var entry = body && body.byIndex && body.byIndex[key];
        if (entry && entry.status === 'ok' && typeof entry.total === 'number' && entry.total > 0) ratios.push(entry.up / entry.total);
      });
      if (usRegularSessionState().open) {
        // Two index breadth ratios are averaged; overlapping constituents are not presented as a combined stock count.
        if (ratios.length === 2) {
          var indexRates = (latestHomeIndices || []).filter(function (item) { return item.symbol === 'NASDAQ_INDEX' || item.symbol === 'SP500_INDEX'; }).map(function (item) { return Number(item.change_rate); }).filter(isFinite);
          var direction = resolveMarketDirection({components: {riseRatio: {ratio: (ratios[0] + ratios[1]) / 2}, avgChange: {avgChangeRate: indexRates.length ? indexRates.reduce(function (a, b) { return a + b; }, 0) / indexRates.length : 0}}}, indexRates);
          setField('direction', direction.label, direction.tone);
        } else setField('direction', '데이터 확인 중', 'home-neutral');
      }
      renderHomeUsPanels();
    }

    function loadHomeUsIndexBreadth() {
      var request = window.NineAPI.usMarketBreadth ? window.NineAPI.usMarketBreadth() : window.NineAPI.data(window.NineAPI.vmUrl + '/us-market-breadth', {timeoutMs: 25000});
      request.then(renderUsIndexBreadth).catch(function () { renderUsIndexBreadth(null); });
    }

    var latestHomeParticipation = {domestic: null, us: null};

    function homeParticipationModel(market, body) {
      var definitions = market === 'us' ? [['SP500','S&P 500'],['NASDAQ','나스닥 종합'],['SOX','필라델피아 반도체']]
        : [['KOSPI','코스피'],['KOSDAQ','코스닥']];
      var number = function (v) { return typeof v === 'number' && isFinite(v) && v >= 0; };
      return definitions.map(function (definition) {
        var entry = body && body.byIndex && body.byIndex[definition[0]], volume = entry && entry.volumeIndex;
        var stamp = entry ? Date.parse(entry.retrievedAt) : NaN, age = (Date.now()-stamp)/1000;
        var clock = new Date(Date.now()+9*3600000), minutes = clock.getUTCHours()*60+clock.getUTCMinutes();
        var active = clock.getUTCDay()>0 && clock.getUTCDay()<6 && minutes>=540 && minutes<940;
        var ttl = market === 'us' ? 900 : active ? 300 : 3600;
        var fresh = isFinite(stamp) && age>=-60 && age<=ttl;
        var ready = false, participation = null;
        if (market === 'domestic') {
          var participation = entry && entry.volumeParticipation;

          var pNumber = function (value) { return typeof value === 'number' && isFinite(value); };

          var integer = function (value) { return pNumber(value) && Math.floor(value) === value; };

          var sample = participation && integer(participation.total) && participation.total > 0

            && participation.total === entry.total && integer(participation.eligible)

            && participation.eligible > 0 && participation.eligible <= participation.total

            && participation.eligible / participation.total >= .95;

          var collected = entry ? Date.parse(entry.retrievedAt) : NaN;

          var age = (Date.now() - collected) / 1000;

          // Match the server's longest cache TTL; never relabel retrieval as a quote timestamp.

          var clock = new Date(Date.now() + 9 * 3600000);

          var minutes = clock.getUTCHours() * 60 + clock.getUTCMinutes();

          var active = clock.getUTCDay() > 0 && clock.getUTCDay() < 6 && minutes >= 540 && minutes < 940;

          var fresh = isFinite(collected) && age >= -60 && age <= (active ? 300 : 3600);

          var ready = entry && entry.status === 'ok' && fresh && sample

            && participation.status === 'ok' && participation.basis === 'same-time-5m' && participation.lookbackDays === 10

            && pNumber(participation.ratio) && participation.ratio >= 0 && participation.ratio <= 1

            && pNumber(participation.median) && participation.median >= 0

            && integer(participation.increased) && participation.increased >= 0 && participation.increased <= participation.eligible

            && Math.abs(participation.ratio - participation.increased / participation.eligible) < .000001;


        }
        // last: 수집이 오래됐어도 형식이 맞는 마지막 값(지수 줄이 기준 시각과 함께 쓴다). volume은 신선할 때만.
        // 장이 끝난 뒤에는 서버가 5분봉 대신 그날 하루 거래량(앞선 9거래일 평균 대비)을 거래일과 함께 준다(2026-12-25).
        var wholeDay = !!volume && volume.basis === 'session-total' && volume.lookbackDays === 9 && /^\d{4}-\d{2}-\d{2}$/.test(volume.tradeDate || '');
        var last = entry && volume && volume.status === 'ok'
          && (wholeDay || (volume.basis === 'same-time-5m-volume-sum' && volume.lookbackDays === 10))
          && Number.isInteger(volume.eligible) && Number.isInteger(volume.total)
          && volume.total>0 && volume.total === entry.total && volume.eligible>0 && volume.eligible<=volume.total
          && volume.eligible/volume.total>=.95 && number(volume.current) && volume.current>=0 && number(volume.baseline) && volume.baseline>0
          && number(volume.index100) && volume.index100>=0 && Math.abs(volume.index100-volume.current/volume.baseline*100)<.000001;
        var valid = last && !wholeDay && entry.status === 'ok' && fresh;
        return {label:definition[1],volume:valid ? volume : null,last:last && isFinite(stamp) ? {index100:volume.index100,at:stamp,day:wholeDay ? volume.tradeDate : '',short:wholeDay && volume.shortSession === true} : null,entry:entry, participation:ready ? participation : null,
          status:entry && (entry.status === 'stale' || !fresh) ? 'stale' : 'unavailable'};
      });
    }

    function homeVolumeScale(models) {
      // Equal deviations above/below 100 always have equal heights across both indexes.
      var deviation = models.reduce(function (maximum, model) {
        return model.volume ? Math.max(maximum, Math.abs(Math.round(model.volume.index100 * 10) / 10 - 100)) : maximum;
      }, 0);
      return Math.max(20, Math.ceil(deviation / 10) * 10);
    }

    // 2026-12-24 사용자 요청("거래량은 꼭 표시"): 지수 줄에 최근 10거래일 같은 시각 평균 대비 거래량을 항상 붙인다.
    // 장이 끝나거나 수집이 늦어도 지우지 않고 마지막 값에 기준 시각을 적는다. 받은 값은 브라우저에 남겨 다음 방문의 빈칸을 막는다.
    var TICKER_VOLUME_KEY = 'nine_home_ticker_volume_v1';
    var TICKER_VOLUME_SYMBOLS = { us: ['SP500_INDEX', 'NASDAQ_INDEX', 'SOX'], domestic: ['KOSPI', 'KOSDAQ'] };
    var tickerVolumes = (function () {
      try { return JSON.parse(localStorage.getItem(TICKER_VOLUME_KEY)) || {}; } catch (error) { return {}; }
    })();
    function renderTickerVolumes() {
      Object.keys(TICKER_VOLUME_SYMBOLS).forEach(function (market) {
        var models = homeParticipationModel(market, latestHomeParticipation[market]);
        TICKER_VOLUME_SYMBOLS[market].forEach(function (symbol, index) {
          var model = models[index];
          if (model.last) tickerVolumes[symbol] = { index100: model.last.index100, at: model.last.at, day: model.last.day, short: model.last.short };
          var saved = tickerVolumes[symbol];
          var text = dashboardSection.querySelector('[data-ticker-symbol="' + symbol + '"] .home-ticker-text b');
          var line = text && text.querySelector('[data-ticker-volume]');
          if (line) line.remove();
          if (!text || !saved || typeof saved.index100 !== 'number' || !isFinite(saved.index100) || !isFinite(saved.at)) return;
          var time = new Date(saved.at + 9 * 3600000).toISOString(), today = new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10);
          var label = (time.slice(0, 10) === today ? '' : Number(time.slice(5, 7)) + '/' + Number(time.slice(8, 10)) + ' ') + time.slice(11, 16);
          if (saved.day) label = Number(saved.day.slice(5, 7)) + '/' + Number(saved.day.slice(8, 10)) + (saved.short ? ' 단축' : '');
          line = document.createElement('small');
          line.setAttribute('data-ticker-volume', '');
          line.title = saved.day ? label + (saved.short ? ' 거래' : '') + ' 하루 거래량을 앞선 9거래일 평균 100%로 비교'
            : '최근 10거래일 같은 시각 5분봉 거래량 평균을 100%로 비교 · ' + label + ' 수집';
          line.textContent = '거래량 평소의 ' + Math.round(saved.index100) + '%';
          if (!model.volume) {
            var stampNode = document.createElement('i');
            stampNode.textContent = ' · ' + label;
            line.appendChild(stampNode);
          }
          text.appendChild(line);
        });
      });
      try { localStorage.setItem(TICKER_VOLUME_KEY, JSON.stringify(tickerVolumes)); } catch (error) { /* 저장이 막혀도 표시는 그대로 */ }
    }
    // 지수 줄에는 두 시장 지수가 같이 있으므로 지금 보는 시장이 아닌 쪽 거래량도 받는다(지수 줄은 PC에만 보인다).
    function loadOtherTickerVolume() {
      if (!window.matchMedia('(min-width: 1101px)').matches) return;
      if (homeMarketSession().market === 'us') loadDomesticParticipation(); else loadHomeUsIndexBreadth();
    }
    function renderMarketParticipation() {
      renderTickerVolumes();

      var target = dashboardSection.querySelector('[data-home-participation]');

      if (!target) return;

      var market = homeMarketSession().market === 'us' ? 'us' : 'domestic';

      target.hidden = market === 'us' && !usRegularSessionState().open;

      var models = homeParticipationModel(market, (latestHomeParticipation || {})[market]);

      var scale = homeVolumeScale(models);

      target.innerHTML = '<div class="hmp-caption">거래량</div>' + models.map(function (model) {

        var volume = model.volume;

        var normalized = volume ? Math.round(volume.index100 * 10) / 10 : null;

        var value = volume ? normalized.toFixed(1).replace(/\.0$/, '')

          : market === 'us' ? (model.status === 'stale' ? '갱신 지연' : '확인 중')

          : model.status === 'stale' ? '갱신 지연' : '확인 중';

        var delta = volume ? normalized - 100 : null;

        var tone = delta === null || Math.abs(delta) < .000001 ? 'home-neutral' : delta > 0 ? 'home-positive' : 'home-negative';

        var label = model.label + ' 동시간대 5분봉 거래량 ' + value + (volume ? ' / 평균 100' : '');

        var tooltip = volume ? '최근 10거래일 동시간대 5분봉 거래량 평균 100 · 수집 ' + model.entry.retrievedAt

          : label;

        return '<div class="hmp-item"><div class="hmp-heading">' + escapeHomeHtml(model.label) + '</div>'

          + '<div class="hmp-column-chart" role="img" aria-label="' + escapeHomeHtml(label) + '" title="' + escapeHomeHtml(tooltip) + '">'

          + '<div class="hmp-column-track"><span class="hmp-baseline"></span>'

          + (delta !== null && Math.abs(delta) >= .000001 ? '<i class="hmp-column ' + (delta > 0 ? 'is-up' : 'is-down') + '" style="height:' + (Math.abs(delta) / scale * 50).toFixed(2) + '%"></i>' : '')

          + '</div></div><div class="hmp-volume-value"><b class="' + tone + '">' + value + '</b>' + '</div>' + '</div>';

      }).join('');

      // 게이지가 3개면(미국: 필라델피아 반도체 추가) 칸 폭을 넓히는 표시 클래스.

      if (target.parentElement) target.parentElement.classList.toggle('has-three-gauges', models.length > 2);

      var basis = dashboardSection.querySelector('[data-participation-basis]');

      if (basis) {

        basis.hidden = target.hidden;

        if (market === 'domestic') basis.innerHTML = renderDomesticParticipation(models);

        else basis.innerHTML = renderUsParticipation(models);

      }

    }



    // 2026-12-23 홈 정리: 긴 출처·관측 안내는 짧은 시각만 보이고, 마우스를 올리거나 누르면 전문이 보인다.
    function homeNote(shortText, fullText) {
      return '<span class="home-note" tabindex="0" title="' + escapeHomeHtml(fullText) + '">' + escapeHomeHtml(shortText) + ' <i aria-hidden="true">ⓘ</i></span>';
    }

    function renderParticipationBasis(models) {
      return '<details class="hmp-details"><summary>10일 동시간대 5분봉 거래량 평균 100 · 자세히</summary>'
        + models.map(function (model) {
          var e = model.entry, v = model.volume;
          var time = e && isFinite(Date.parse(e.retrievedAt)) ? new Date(e.retrievedAt).toLocaleString('ko-KR',{timeZone:'Asia/Seoul',hour12:false})+' KST' : '시각 미확인';
          var lag = e && typeof e.delaySeconds === 'number' && isFinite(e.delaySeconds) && e.delaySeconds>=0
            ? ' · 공급자 '+Math.round(e.delaySeconds/60)+'분 지연' : ' · 지연 확인 필요';
          return '<div>'+escapeHomeHtml(model.label)+' · '+(v ? '유효 '+v.eligible+'/'+v.total+'종목' : model.status === 'stale' ? '갱신 지연' : '자료 확인 중')
            +' · 수집 '+escapeHomeHtml(time+lag)
            +(model.participation ? '<br>거래량 증가 종목 '+(model.participation.ratio*100).toFixed(1)+'% · 상대 거래량 중앙값 '+model.participation.median.toFixed(2)+'배' : '')+'</div>';
        }).join('')
        + '<div>한국·미국 동일 기준: TradingView 지수 구성종목의 거래량 합산 / 최근 10거래일 동시간대 5분봉 평균 ×100. 유효 표본 95% 이상만 표시. '
        + '하루 누적·거래대금·매수 우위가 아님. 수집 시각은 체결 시각이 아니며 원본 관측 날짜·시각 미제공. 장외에는 공급자의 마지막 5분봉 자료.</div></details>';
    }
    function renderUsParticipation(models) {
      return renderParticipationBasis(models);
    }
    function renderDomesticParticipation(models) {
      return renderParticipationBasis(models);
    }

    function loadDomesticParticipation() {
      var request = window.NineAPI.marketParticipation ? window.NineAPI.marketParticipation('domestic')
        : window.NineAPI.data(window.NineAPI.vmUrl + '/market-participation?market=domestic', {timeoutMs: 25000});
      request.then(function (body) { latestHomeParticipation.domestic = body; renderMarketParticipation(); })
        .catch(function () { latestHomeParticipation.domestic = null; renderMarketParticipation(); });
    }

    function renderMarketSectors(bubble) {
      var summary = sectorSummary(bubble);
      // 기존 시총 버블 업종 집계를 미국시장과 같은 두 칸 목록/0선 막대로 표시한다.
      // 미국 섹터 ETF 로테이션과 공급자·표본이 다르므로 별도 설명을 유지한다.
      var rotation = dashboardSection.querySelector('[data-home-kr-rotation]');
      if (!rotation) return;
      var scale = Math.max(0.5, summary.leaders.concat(summary.cautions).reduce(function (max, row) {
        return Math.max(max, Math.abs(row.average));
      }, 0));
      [['leaders', summary.leaders], ['cautions', summary.cautions]].forEach(function (group) {
        var list = rotation.querySelector('[data-kr-rot="' + group[0] + '"] .hus-rot-list');
        if (!list) return;
        list.innerHTML = group[1].length ? group[1].map(function (row) {
          var rate = row.average, width = Math.min(50, Math.abs(rate) / scale * 50);
          return '<li><span class="hus-name">' + escapeHomeHtml(row.sector) + '</span>'
            + '<span class="hus-bar" role="img" aria-label="' + escapeHomeHtml(row.sector + ' 평균 ' + rate.toFixed(2) + '%') + '"><i class="' + (rate >= 0 ? 'is-up' : 'is-down') + '" style="width:' + width.toFixed(1) + '%"></i></span>'
            + '<b class="' + homeTone(rate) + '">' + (rate > 0 ? '+' : '') + rate.toFixed(2) + '%</b>'
            + '<small>' + row.count + '종목</small></li>';
        }).join('') : '<li class="ui-kpi-empty">해당 업종 데이터 없음</li>';
      });
    }

    function homeIndexCard(slot) {
      return dashboardSection.querySelector('[data-home-index-slot="' + slot + '"]');
    }

    // 2026-08-29: 운영 데이터로 전환. /futures 응답의 일봉과 별도 야간 분봉을 쓴다. 레이아웃 작업 때
    // 다시 고정 샘플이 필요하면 이 값을 true로만 바꾸면 된다(아래 기구는 유지).
    var HOME_USE_SAMPLE_CHARTS = false;
    var homeSessionCharts = {}, homePriceMode = 'area', homePriceModes = {}, homeSessionLoading = false;
    // 면적/막대는 차트(카드)마다 따로 기억한다. homePriceMode 는 아직 고르지 않은 차트의 기본값이다.
    function homeModeOf(key) { return homePriceModes[key] || homePriceMode; }
    // 마우스 오버용 점 목록(js/home-chart-hover.js가 읽는다). [x%, y%, 문구] - 문구는 textContent 로만 쓰이지만 속성 이스케이프는 여기서 한다.
    function homeHoverAttr(points) {
      return JSON.stringify(points.map(function (p) { return [Math.round(p[0] * 100) / 100, Math.round(p[1] * 100) / 100, p[2]]; }))
        .replace(/&/g, '&amp;').replace(/'/g, '&#39;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    }
    function homePercentText(value, base) {
      if (!isFinite(value) || !isFinite(base) || !base) return '';
      var pct = (value / base - 1) * 100;
      return (pct > 0 ? '+' : '') + pct.toFixed(2) + '%';
    }
    // 홈 KR/US의 모든 면적·막대 전환에 사용되는 동일한 두 버튼 컴포넌트.
    // 이벤트 연결은 차트별 기존 위임 핸들러가 소유하고, 선택값은 aria-pressed로 표현한다.
    function homeModeSegment(attribute, selected, ariaLabel) {
      return '<div class="hmb-mode-segment" role="group" aria-label="' + ariaLabel + '">'
        + '<button type="button" ' + attribute + '="area" aria-pressed="' + (selected === 'area') + '">선</button>'
        + '<button type="button" ' + attribute + '="bar" aria-pressed="' + (selected === 'bar') + '">막대</button></div>';
    }

    function homePriceSwitchControls(key, periodLabel) {
      return '<div class="hmb-price-controls"><span>' + periodLabel + '</span>'
        + homeModeSegment('data-price-mode', homeModeOf(key), '가격 추이 그래프 표시 방식') + '</div>';
    }
    function renderHomeSessionChart(element, key, reference) {
      var result = homeSessionCharts[key] || {}, meta = result.session;
      var rows = (result.rows || []).filter(function (r) {
        return r.close != null && isFinite(Number(r.close)) && Number.isInteger(r.slot);
      });
      element.classList.add('has-session-chart');
      element.setAttribute('data-session-symbol', key);
      var mode = homeModeOf(key);
      var controls = homePriceSwitchControls(key,
        '30분 · ' + (['KOSPI', 'KOSDAQ', 'KOSPI200_DAY', 'KOSPI200_NIGHT'].indexOf(key) >= 0 ? 'KST' : '뉴욕시간'));
      if (!meta || !rows.length) {
        element.innerHTML = controls + '<div class="hmb-investor-spark-empty">장중 기록 수집 전</div>';
        return;
      }
      function amount(v) { return Number(v).toLocaleString('ko-KR', { maximumFractionDigits: 2 }); }
      function time(ts) { return new Intl.DateTimeFormat('en-GB', { timeZone: meta.timeZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(ts * 1000)); }
      // A quote may belong to a newer session than the saved chart: only a
      // reference carried by that same series can label the baseline "previous".
      reference = result.reference;
      var hasReference = reference != null && isFinite(Number(reference)) && Number(reference) > 0;
      var base = hasReference ? Number(reference) : Number(rows[0].open);
      var high = rows.reduce(function (a, r) { return r.high > a.high ? r : a; }, rows[0]);
      var low = rows.reduce(function (a, r) { return r.low < a.low ? r : a; }, rows[0]);
      var min = Math.min(base, low.low), max = Math.max(base, high.high), range = max - min || 1;
      function x(slot) { return 4 + slot * 92 / (meta.slotCount - 1); }
      function y(v) { return 78 - (v - min) / range * 66; }
      var zero = y(base), marks = '', id = 'home-price-' + key;
      var groups = [];
      rows.forEach(function (r) {
        var group = groups[groups.length - 1];
        if (!group || r.slot !== group[group.length - 1].slot + 1) { group = []; groups.push(group); }
        group.push(r);
      });
      // 2026-12-23 사용자 요청: "오늘 장중 흐름"과 같은 선 그래프(눈금선·오른쪽 값·기준 점선·끝점).
      var lastRow = rows[rows.length - 1];
      var trend = lastRow.close > base ? 'is-pos' : lastRow.close < base ? 'is-neg' : 'is-flat';
      var span = max - min || 1, step = Math.pow(10, Math.floor(Math.log10(span / 3))), err = span / 3 / step, ticks = [];
      step *= err >= 5 ? 5 : err >= 2 ? 2 : 1;
      for (var t = Math.ceil(min / step) * step; t <= max + step * 1e-9; t += step) ticks.push(Math.round(t / step) * step);
      var hours = [], startTs = Date.parse(meta.start) / 1000;
      for (var s = 0; s < meta.slotCount; s++) if (time(startTs + s * 1800).slice(3) === '00') hours.push(s);
      // 좁은 카드에서는 시각 글자가 겹치지 않게 그림 폭(값 칸 44px 제외)에 맞춰 줄인다.
      var room = Math.max(2, Math.min(6, Math.floor(((element.clientWidth || 300) - 44) / 32)));
      var every = Math.ceil(hours.length / room) || 1;
      hours = hours.filter(function (slot, index) { return index % every === 0; });
      var labels = '', labelYs = [];
      hours.forEach(function (slot) { marks += '<line class="hmb-line-vgrid" x1="' + x(slot) + '" x2="' + x(slot) + '" y1="0" y2="90" vector-effect="non-scaling-stroke"/>'; });
      ticks.forEach(function (tick) {
        marks += '<line class="hmb-line-grid" x1="0" x2="100" y1="' + y(tick) + '" y2="' + y(tick) + '" vector-effect="non-scaling-stroke"/>';
        // 좁은 카드에서 값이 겹치지 않게 기준값·직전 눈금과 떨어진 것만 적는다.
        if (Math.abs(y(tick) - zero) < 18 || labelYs.some(function (at) { return Math.abs(at - y(tick)) < 18; })) return;
        labelYs.push(y(tick));
        labels += '<span class="hmb-line-yl" style="top:' + y(tick) / 90 * 100 + '%">' + amount(tick) + '</span>';
      });
      labels += '<span class="hmb-line-yl is-ref" style="top:' + zero / 90 * 100 + '%">' + amount(base) + '</span>';
      if (mode === 'area') {
        groups.forEach(function (group) {
          if (group.length < 2) return;
          marks += '<polyline class="hmb-line ' + trend + '" vector-effect="non-scaling-stroke" points="'
            + group.map(function (r) { return x(r.slot) + ',' + y(r.close); }).join(' ') + '"/>';
        });
      }
      rows.forEach(function (r) {
        var tone = r.close > base ? 'buy' : r.close < base ? 'sell' : 'flat';
        var title = '<title>' + time(Date.parse(meta.start) / 1000 + r.slot * 1800) + ' 구간 · ' + amount(r.close) + ' · 관측 ' + time(r.ts) + '</title>';
        marks += mode === 'bar'
          ? '<rect data-price-slot="' + r.slot + '" class="hmb-investor-' + tone + '" x="' + (x(r.slot) - 28 / meta.slotCount) + '" y="' + Math.min(zero, y(r.close)) + '" width="' + 56 / meta.slotCount + '" height="' + Math.max(.6, Math.abs(zero - y(r.close))) + '">' + title + '</rect>'
          : '<circle class="hmb-line-hit hmb-investor-' + tone + '" cx="' + x(r.slot) + '" cy="' + y(r.close) + '" r="1.5">' + title + '</circle>';
      });
      var endDot = '<i class="hmb-line-end ' + trend + '" style="left:' + x(lastRow.slot) + '%;top:' + y(lastRow.close) / 90 * 100 + '%"></i>';
      var zoneName = ['KOSPI', 'KOSDAQ', 'KOSPI200_DAY', 'KOSPI200_NIGHT'].indexOf(key) >= 0 ? 'KST' : '뉴욕시간';
      var hoverPoints = rows.map(function (r) {
        var change = hasReference ? homePercentText(Number(r.close), base) : '';
        return [x(r.slot), y(Number(r.close)) / 90 * 100,
          time(Date.parse(meta.start) / 1000 + r.slot * 1800) + ' ' + zoneName + ' 구간 · 지수 ' + amount(r.close)
            + (change ? ' (기준 대비 ' + change + ')' : '') + '\n관측 ' + time(r.ts)];
      });
      element.innerHTML = controls + '<div class="hmb-investor-spark-wrap hmb-line-plot" data-hover-points="' + homeHoverAttr(hoverPoints) + '"><svg class="hmb-investor-spark" viewBox="0 0 100 90" preserveAspectRatio="none" role="img" aria-label="30분 가격 추이, 관측 고점 ' + amount(high.high) + ', 저점 ' + amount(low.low) + '">'
        + '<line class="hmb-investor-zero" x1="1" x2="99" y1="' + zero + '" y2="' + zero + '" vector-effect="non-scaling-stroke"/>' + marks + '</svg>' + endDot + labels + '</div>'
        + '<div class="hmb-line-x">' + hours.map(function (slot) { return '<span style="left:' + x(slot) + '%">' + Number(time(startTs + slot * 1800).slice(0, 2)) + '시</span>'; }).join('') + '</div>'
        + '<div class="hmb-investor-extrema"><span>관측 고점 <b>' + amount(high.high) + '</b></span><span>저점 <b>' + amount(low.low) + '</b></span></div>'
        + '<div class="hmb-investor-asof">' + homeNote('관측 ' + time(rows[rows.length - 1].ts), meta.date + ' · ' + rows.length + '/' + meta.slotCount + '개 · ' + result.basis + (hasReference ? ' · ' + (result.referenceBasis === 'previous-stored-close' ? '직전 거래일 저장 종가 ' : '전일 기준값 ') + amount(base) : ' · 첫 관측 시가 기준 ' + amount(base) + ' (전일 기준값 미확인)')) + '</div>';
    }
    dashboardSection.addEventListener('click', function (event) {
      var note = event.target.closest('.home-note');
      if (note) { note.classList.toggle('is-open'); return; }
      var metricModeButton = event.target.closest('[data-home-metric-mode]');
      if (metricModeButton) {
        var metricMode = metricModeButton.getAttribute('data-home-metric-mode');
        if (metricMode !== 'area' && metricMode !== 'bar') return;
        ['KOSPI200_DAY'].forEach(function (symbol) { homePriceModes[symbol] = metricMode; });
        dashboardSection.querySelectorAll('[data-home-metric-mode]').forEach(function (button) {
          button.setAttribute('aria-pressed', String(button.getAttribute('data-home-metric-mode') === metricMode));
        });
        renderHomeMetricCharts(homeMetricQuotes);
        return;
      }
      var priceButton = event.target.closest('[data-price-mode]');
      if (!priceButton) return;
      var selectedMode = priceButton.getAttribute('data-price-mode');
      if (selectedMode !== 'area' && selectedMode !== 'bar') return;
      var chart = event.target.closest('.home-index-chart');
      var key = chart && chart.getAttribute && chart.getAttribute('data-session-symbol');
      if (key) {
        homePriceModes[key] = selectedMode;
        renderHomeSessionChart(chart, key, null);
        return;
      }
      homePriceMode = selectedMode;
      if (latestHomeIndices) renderHomeIndices(latestHomeIndices);
          renderHomeDayFutures(homeDayFutureQuote, false);
    });
    var homeChartMotion = new WeakMap();
    var homeChartReducedMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    function stopHomeChartMotion(element) {
      var state = homeChartMotion.get(element);
      if (state && state.frame) cancelAnimationFrame(state.frame);
    }
    if (document.addEventListener) document.addEventListener('visibilitychange', function () {
      if (document.hidden) dashboardSection.querySelectorAll('.home-index-chart').forEach(function (element) {
        var state = homeChartMotion.get(element);
        if (state && state.finish) state.finish();
      });
    });
    var HOME_SAMPLE_CHARTS = {
      KOSPI: [2642.31, 2648.2, 2655.4, 2651.8, 2663.7, 2670.1, 2665.3, 2678.6, 2684.2, 2691.5, 2687.4, 2698.2, 2705.6, 2712.1, 2708.9, 2720.4],
      KOSDAQ: [756.88, 758.4, 761.2, 759.6, 763.8, 766.1, 764.2, 768.7, 771.5, 770.2, 774.9, 777.1, 775.4, 779.8, 782.6, 785.3],
      NASDAQ_INDEX: [18342.2, 18358.4, 18351.1, 18376.8, 18392.5, 18384.7, 18410.2, 18428.6, 18419.3, 18445.7, 18462.1, 18451.8, 18479.4, 18496.2, 18488.5, 18512.7],
      SP500_INDEX: [5440.1, 5447.8, 5444.2, 5453.9, 5461.7, 5458.4, 5468.2, 5475.6, 5471.9, 5482.3, 5490.1, 5487.6, 5498.4, 5505.2, 5501.8, 5512.6],
      NASDAQ100: [19842.5, 19860.2, 19851.4, 19878.6, 19895.1, 19886.3, 19912.8, 19931.4, 19922.0, 19949.6, 19966.2, 19955.8, 19983.7, 20001.5, 19993.2, 20018.4],
      SP500: [5452.3, 5460.1, 5456.4, 5466.2, 5474.1, 5470.8, 5480.7, 5488.2, 5484.4, 5495.0, 5502.9, 5500.3, 5511.2, 5518.1, 5514.6, 5525.5],
      kospiNight: [360.4, 361.1, 360.8, 361.7, 362.2, 361.9, 362.8, 363.4, 363.1, 364.0, 364.6, 364.2, 365.0, 365.5, 365.2, 366.1]
    };

    function homeChartRows(rows, key) {
      if (HOME_USE_SAMPLE_CHARTS && HOME_SAMPLE_CHARTS[key]) {
        return HOME_SAMPLE_CHARTS[key].map(function (close, index) {
          return { close: close, timestamp: index };
        });
      }
      if (key === 'kospiNight') return rows;
      if (window.MarketChartHistory) return window.MarketChartHistory.merge(key, rows);
      return rows;
    }

    function nightSessionKey(ts) {
      var kst = new Date(Number(ts) * 1000 + 9 * 3600000);
      if (!isFinite(kst.getTime())) return '';
      var hour = kst.getUTCHours();
      if (hour >= 6 && hour < 18) return '';
      if (hour < 6) kst.setUTCDate(kst.getUTCDate() - 1);
      return kst.toISOString().slice(0, 10);
    }

    function nightSessionRows(rows) {
      var valid = (rows || []).filter(function (row) {
        return row && Number(row.ts) > 0 && row.close != null && isFinite(Number(row.close)) && nightSessionKey(row.ts);
      }).sort(function (a, b) { return Number(a.ts) - Number(b.ts); });
      if (!valid.length) return [];
      var latestKey = nightSessionKey(valid[valid.length - 1].ts);
      return valid.filter(function (row) { return nightSessionKey(row.ts) === latestKey; });
    }

    function nightMinuteLabel(ts) {
      var date = new Date(Number(ts) * 1000 + 9 * 3600000);
      return date.toISOString().slice(0, 16).replace('T', ' ');
    }

    function renderHomeIndexChart(element, rows, key, reference) {
      if (!element) return;
      var metricMini = key === 'USDKRW' || key === 'KOSPI200_DAY';
      if (metricMini) element.setAttribute('data-metric-symbol', key);
      // 다우 선물의 30분 관측값이 없는 경우 일봉 차트를 정확한 기간 표기와 함께 사용한다.
      if (['KOSPI', 'KOSDAQ', 'NASDAQ_INDEX', 'SP500_INDEX', 'SOX', 'NASDAQ100', 'SP500', 'QQQ', 'SPY', 'SOXX', 'kospiNight'].indexOf(key) >= 0
          || (key === 'DOW' && homeSessionCharts.DOW && homeSessionCharts.DOW.rows && homeSessionCharts.DOW.rows.length)) {
        stopHomeChartMotion(element);
        var oldCaption = element.nextElementSibling;
        if (oldCaption && oldCaption.classList.contains('home-index-history-caption')) oldCaption.remove();
        element.removeAttribute('data-history-count');
        element.removeAttribute('data-history-range');
        renderHomeSessionChart(element, key === 'kospiNight' ? 'KOSPI200_NIGHT' : key, reference);
        return;
      }
      element.classList.remove('has-session-chart');
      element.removeAttribute('data-session-symbol');
      var chartRows = homeChartRows(rows, key) || [];
      var monthlyMini = key !== 'kospiNight';
      if (monthlyMini) chartRows = chartRows.filter(function (row) {
        return row && /^\d{8}$/.test(String(row.date || '').replace(/-/g, '')) && isFinite(Number(row.close));
      }).slice(-20);
      else chartRows = nightSessionRows(chartRows);
      var values = chartRows.map(function (row) { return Number(row && row.close); })
        .filter(function (value) { return isFinite(value); });
      var caption = key === 'kospiNight' ? '야간 세션 분봉 없음' : '최근 20거래일 자료 없음';
      if (monthlyMini && chartRows.length) {
        var first = String(chartRows[0].date || '').replace(/-/g, '');
        var last = String(chartRows[chartRows.length - 1].date || '').replace(/-/g, '');
        if (/^\d{8}$/.test(first) && /^\d{8}$/.test(last)) {
          caption = (chartRows.length >= 20 ? '최근 20거래일' : '확보된 ' + chartRows.length + '거래일') + ' · '
            + first.slice(0, 4) + '.' + first.slice(4, 6) + '.' + first.slice(6, 8)
            + ' ~ ' + last.slice(0, 4) + '.' + last.slice(4, 6) + '.' + last.slice(6, 8);
        }
      } else if (chartRows.length) {
        caption = '야간 1회 · ' + nightMinuteLabel(chartRows[0].ts) + ' ~ '
          + nightMinuteLabel(chartRows[chartRows.length - 1].ts) + ' KST · ' + chartRows.length + '개 시세';
      }
      element.setAttribute('data-history-count', String(values.length));
      element.setAttribute('data-history-range', caption);
      var note = element.nextElementSibling;
      if (metricMini) {
        // 사용자 화면에 중복 날짜 설명을 쌓지 않는다. 원래 이력 정보는 tooltip/속성에 유지.
        if (note && note.classList.contains('home-index-history-caption')) note.remove();
        element.setAttribute('title', caption);
      } else {
        if (!note || !note.classList.contains('home-index-history-caption')) {
          note = document.createElement('small'); note.className = 'home-index-history-caption'; element.insertAdjacentElement('afterend', note);
        }
        note.textContent = caption;
      }
      if (values.length < 2) {
        stopHomeChartMotion(element);
        homeChartMotion.delete(element);
        element.innerHTML = '<span class="home-index-chart-empty">추이 데이터 없음</span>';
        return;
      }
      var width = element.clientWidth || 240;
      var height = metricMini ? 56 : element.clientHeight || 48;
      var pad = monthlyMini ? 38 : 2;
      var topPad = monthlyMini ? 5 : 2;
      var bottom = monthlyMini ? height - 16 : height - 2;
      var plotHeight = bottom - topPad;
      var lineEnd = width - 26; // 펜촉 끝이 실제 데이터 끝 좌표에 닿도록 우측 공간을 둔다.
      var min = Math.min.apply(Math, values);
      var max = Math.max.apply(Math, values);
      var range = max - min || 1;
      var coords = values.map(function (value, index) {
        var x = pad + index * (lineEnd - pad) / (values.length - 1);
        var y = bottom - ((value - min) / range) * plotHeight;
        return [x, y];
      });
      var points = coords.map(function (point) { return point[0].toFixed(2) + ',' + point[1].toFixed(2); }).join(' ');
      var hasReference = isFinite(Number(reference)) && reference != null;
      var baseline = hasReference ? Number(reference) : key === 'kospiNight'
        ? Number(chartRows[0].open) : values[values.length - 2];
      if (!isFinite(baseline)) baseline = values[0];
      var last = values[values.length - 1];
      var dotColor = key === 'kospiNight' && !hasReference ? 'var(--hmb-chart-line, #b0bbc8)'
        : last > baseline ? 'var(--hmb-chart-up, #e7aaa5)' : last < baseline ? 'var(--hmb-chart-down, #9dbbe0)' : 'var(--hmb-chart-line, #b0bbc8)';
      var lastY = bottom - ((values[values.length - 1] - min) / range) * plotHeight;
      var guideY = bottom - ((baseline - min) / range) * plotHeight;
      guideY = Math.max(topPad, Math.min(bottom, guideY));
      var signature = chartRows.map(function (row) { return (row.ts || row.date || '') + ':' + row.close; }).join('|');
      var old = homeChartMotion.get(element);
      var sameSize = old && old.width === width && old.height === height;
      if (old && sameSize && old.signature === signature && element.querySelector('.home-chart-trace')) {
        var oldDot = element.querySelector('.home-glow-dot');
        if (oldDot) { oldDot.style.borderColor = dotColor; oldDot.style.backgroundColor = dotColor; }
        return;
      }
      var axis = '';
      if (monthlyMini) {
        [max, min].forEach(function (value, index) {
          axis += '<text class="home-chart-axis" x="1" y="' + (index ? bottom : topPad + 6) + '">' + value.toLocaleString('ko-KR', { maximumFractionDigits: 0 }) + '</text>';
        });
        [0, chartRows.length - 1].forEach(function (index) {
          var date = String(chartRows[index].date).replace(/-/g, '');
          axis += '<text class="home-chart-axis" x="' + (index ? lineEnd : pad) + '" y="' + (height - 2) + '" text-anchor="' + (index ? 'end' : 'start') + '">' + date.slice(4, 6) + '/' + date.slice(6, 8) + '</text>';
        });
      }
      // Two daily metric charts share the index axes and session-chart buy/sell fills and mode controls.
      if (metricMini) {
        stopHomeChartMotion(element);
        homeChartMotion.delete(element);
        var miniMode = homeModeOf(key), refY = guideY, metricParts = '';
        var neutral = !hasReference;
        if (miniMode === 'area') {
          var region = pad + ',' + refY.toFixed(2) + ' ' + points + ' ' + lineEnd + ',' + refY.toFixed(2);
          if (neutral) {
            metricParts = '<g class="hmb-investor-flat"><polygon class="hmb-investor-area" points="' + region
              + '"/><polyline class="hmb-investor-line" points="' + points + '" vector-effect="non-scaling-stroke"/></g>';
          } else {
            var clipId = 'hmb-metric-' + key;
            metricParts = '<defs><clipPath id="' + clipId + '-up"><rect width="' + width + '" height="' + refY
              + '"/></clipPath><clipPath id="' + clipId + '-down"><rect y="' + refY + '" width="' + width
              + '" height="' + (height - refY) + '"/></clipPath></defs>';
            [['up','buy'],['down','sell']].forEach(function (entry) {
              metricParts += '<g class="hmb-investor-' + entry[1] + '" clip-path="url(#' + clipId + '-' + entry[0]
                + ')"><polygon class="hmb-investor-area" points="' + region
                + '"/><polyline class="hmb-investor-line" points="' + points
                + '" vector-effect="non-scaling-stroke"/></g>';
            });
          }
        } else {
          var cell = (lineEnd - pad) / Math.max(1, coords.length - 1);
          var barWidth = Math.max(2, Math.min(8, cell * .55));
          coords.forEach(function (p, index) {
            var val = values[index];
            var side = neutral ? 'flat' : val > baseline ? 'buy' : val < baseline ? 'sell' : 'flat';
            metricParts += '<rect class="hmb-investor-' + side + '" x="' + (p[0] - barWidth / 2).toFixed(2)
              + '" y="' + Math.min(p[1], refY).toFixed(2) + '" width="' + barWidth.toFixed(2)
              + '" height="' + Math.max(.6, Math.abs(p[1] - refY)).toFixed(2) + '" rx="1"><title>'
              + String(chartRows[index].date || '') + ' · ' + val.toLocaleString('ko-KR', {maximumFractionDigits: 2})
              + '</title></rect>';
          });
        }
        var svg = '<svg viewBox="0 0 ' + width + ' ' + height + '" preserveAspectRatio="none" role="img" aria-label="'
          + (key === 'USDKRW' ? '원/달러' : 'KOSPI200 주간선물') + ' 최근 20거래일 '
          + (miniMode === 'bar' ? '막대' : '면적') + ' 차트">'
          + '<line x1="' + pad + '" x2="' + lineEnd + '" y1="' + refY.toFixed(2)
          + '" y2="' + refY.toFixed(2) + '" class="hmb-investor-zero" vector-effect="non-scaling-stroke"/>'
          + metricParts + '</svg>';
        element.innerHTML = '<div class="hmb2-metric-plot">' + svg + '</div>';
        return;
      }
      stopHomeChartMotion(element);
      var append = old && sameSize && chartRows.length > old.count && signature.indexOf(old.signature + '|') === 0;
      var reviseLast = old && sameSize && chartRows.length === old.count && old.signature.split('|').slice(0, -1).join('|') === signature.split('|').slice(0, -1).join('|');
      var animate = !homeChartReducedMotion && !document.hidden && typeof requestAnimationFrame === 'function'
        && (!old || append || reviseLast);
      var startIndex = append ? old.count - 1 : reviseLast ? Math.max(0, coords.length - 2) : 0;
      var duration = append || reviseLast ? 420 : 1800;
      var initial = animate ? startIndex : coords.length - 1;
      element.innerHTML = '<svg viewBox="0 0 ' + width + ' ' + height + '" preserveAspectRatio="none" aria-hidden="true">'
        + axis
        + '<line x1="' + pad + '" x2="' + lineEnd + '" y1="' + guideY.toFixed(2) + '" y2="' + guideY.toFixed(2) + '" stroke="#cbd0d6" stroke-width="1" stroke-dasharray="3 3" vector-effect="non-scaling-stroke"></line>'
        + '<polyline class="home-chart-trace" points="' + (animate ? coords[initial][0].toFixed(2) + ',' + coords[initial][1].toFixed(2) : points) + '" fill="none" stroke="var(--hmb-chart-line, #b0bbc8)" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" vector-effect="non-scaling-stroke"></polyline>'
        + '<g class="home-chart-pen" transform="translate(' + coords[initial][0].toFixed(2) + ' ' + coords[initial][1].toFixed(2) + ')">'
        + '<path d="M0 0 L4 -1.2 L8 -1.2 L8 1.2 L4 1.2 Z" fill="#374151" stroke="#1f2937" stroke-width=".5" vector-effect="non-scaling-stroke"></path>'
        + '<path d="M8 -1.4 L19 -1.4 M8 1.4 L19 1.4 M19 -2.4 L19 2.4" fill="none" stroke="#374151" stroke-width=".9" vector-effect="non-scaling-stroke"></path>'
        + '<path d="M9 0 L17 0" stroke="#9ca3af" stroke-width=".55" vector-effect="non-scaling-stroke"></path></g></svg>'
        + '<span class="home-glow-dot" style="left:' + (lineEnd / width * 100).toFixed(2) + '%;top:' + (lastY / height * 100).toFixed(2) + '%;border-color:' + dotColor + ';background-color:' + dotColor + '" aria-hidden="true"></span>';
      var trace = element.querySelector('.home-chart-trace');
      var pen = element.querySelector('.home-chart-pen');
      var dot = element.querySelector('.home-glow-dot');
      var state = { signature: signature, count: chartRows.length, width: width, height: height, frame: 0, finish: null };
      homeChartMotion.set(element, state);
      function paint(progress) {
        var position = startIndex + progress * (coords.length - 1 - startIndex);
        var index = Math.min(coords.length - 2, Math.floor(position));
        var fraction = Math.min(1, position - index);
        var x = coords[index][0] + (coords[index + 1][0] - coords[index][0]) * fraction;
        var y = coords[index][1] + (coords[index + 1][1] - coords[index][1]) * fraction;
        var visible = coords.slice(0, index + 1).map(function (point) { return point[0].toFixed(2) + ',' + point[1].toFixed(2); });
        visible.push(x.toFixed(2) + ',' + y.toFixed(2));
        trace.setAttribute('points', visible.join(' '));
        pen.setAttribute('transform', 'translate(' + x.toFixed(2) + ' ' + y.toFixed(2) + ')');
        dot.style.left = (x / width * 100).toFixed(2) + '%';
        dot.style.top = (y / height * 100).toFixed(2) + '%';
      }
      state.finish = function () { if (state.frame) cancelAnimationFrame(state.frame); state.frame = 0; paint(1); };
      if (animate) {
        var began = null;
        function tick(now) {
          if (homeChartMotion.get(element) !== state) return;
          if (began === null) began = now;
          var progress = Math.min(1, (now - began) / duration);
          paint(progress);
          if (progress < 1) state.frame = requestAnimationFrame(tick);
          else state.frame = 0;
        }
        state.frame = requestAnimationFrame(tick);
      } else state.finish();
    }

    function formatHomeTimestamp(value) {
      var date = new Date(value);
      if (isNaN(date.getTime())) return String(value || '');
      var parts = new Intl.DateTimeFormat('ko-KR', {
        timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit',
        hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: true
      }).formatToParts(date).reduce(function (map, part) {
        map[part.type] = part.value;
        return map;
      }, {});
      return parts.year + '-' + parts.month + '-' + parts.day + ' '
        + parts.dayPeriod + ' ' + parts.hour + ':' + parts.minute + ':' + parts.second;
    }

    function homeMarketSession() {
      var selected = window.HomeMarketSelection && window.HomeMarketSelection.get
        ? window.HomeMarketSelection.get() : null;
      if (selected === 'closed') return {
        closed: true,
        market: 'closed',
        title: '가상자산',
        live: '24시간 거래',
        subtitle: '빗썸 원화 시세',
        keys: [],
        labels: []
      };
      // get()은 항상 값을 돌려주므로(선택값 없으면 MarketHours.homeMarket()) 여기서
      // 시각을 다시 계산하지 않는다 - 경계를 두 곳에서 재는 일이 없어야 한다.
      var isUsSession = selected === 'us';
      var usSession = usIndexSessionState();
      return isUsSession ? {
        market: 'us',
        title: '미국 시장',
        live: usSession.live,
        subtitle: usSession.subtitle,
        statusLabel: usSession.statusLabel,
        keys: usSession.keys,
        labels: usSession.labels
      } : (function () {
        var hours = window.MarketHours;
        var kr = hours && typeof hours.krCash === 'function' ? hours.krCash() : null;
        var label = kr && kr.label ? kr.label : '장 마감';
        var live = label;
        var subtitle = kr && (kr.open || kr.nxtOpen)
          ? '국내 현물 · ' + label
          : '국내 현물 · ' + label;
        return {
          market: 'domestic',
          title: '국내 시장',
          live: live,
          subtitle: subtitle,
          statusLabel: label,
          keys: ['KOSPI', 'KOSDAQ'],
          labels: ['KOSPI', 'KOSDAQ']
        };
      }());
    }

    function applyHomeMarketSession(session) {
      var closedPage = dashboardSection.querySelector('[data-home-closed-page]');
      var isClosed = !!(session && session.closed);
      var overviewGrid = dashboardSection.querySelector('.home-overview-grid');
      var widgetGrid = dashboardSection.querySelector('.home-widget-grid');
      var realtimeBoard = dashboardSection.querySelector('.home-realtime-board');
      dashboardSection.classList.toggle('is-market-closed', isClosed);
      if (closedPage) closedPage.hidden = true;
      // CSS 선택자가 스킨의 body id에 의존하지 않도록 DOM 자체에서도 숨긴다.
      // Tistory 스킨·WebView별 body id 차이로 휴장 지면 아래에 이전 시장 화면이
      // 남는 것을 방지한다.
      if (overviewGrid) overviewGrid.hidden = isClosed;
      if (widgetGrid) widgetGrid.hidden = isClosed;
      if (realtimeBoard) realtimeBoard.hidden = isClosed;
      // 2026-08-22: "한 주 마감 리포트"(js/home-weekly-report.js가 만드는 #homeWeeklyReport)는
      // 이 함수가 관리하는 컨테이너들과 별개로 .feed에 직접 붙는 요소라, 주말엔 탭을
      // 한국증시/미국증시로 바꿔도 계속 화면 중간에 끼어 보이는 문제가 있었다(사용자가
      // "휴장 탭만 건들면 매번 하는 실수"라고 재차 지적). 휴장 탭일 때만 보이도록 여기서도
      // 같은 isClosed 기준으로 동기화한다.
      var weeklyReport = document.getElementById('homeWeeklyReport');
      if (weeklyReport) weeklyReport.hidden = !isClosed;
      if (isClosed) { applyHomeCleansing(); return; }
      var title = dashboardSection.querySelector('[data-home-market-field="title"]');
      var live = dashboardSection.querySelector('[data-home-market-field="live"]');
      var updated = document.getElementById('hmbUpdated');
      if (title) title.textContent = session.title;
      if (live) live.textContent = session.live;
      // 2026-12-24 사용자 지시로 '미국 시장' 카드와 현물/선물 선택을 뺐다. 예전에 '선물'을 골라 둔 브라우저가 갇히지 않게 지운다.
      try { localStorage.removeItem('home-us-source'); } catch (e) { /* 저장소를 못 쓰면 기본값(현물) */ }
      // 2026-12-09 사용자 지적("아직도 나오는데"): 미국 모드에서 정규장 밖(현물 기준 선택)에는 상단 카드 3개를 통째로 숨긴다.
      // 그 시간대 ETF 움직임은 아래 주요 ETF 표의 '지금' 열, 지수선물은 [선물] 선택 또는 글로벌 시장지표에서 본다.
      var indexStrip = dashboardSection.querySelector('.home-index-strip');
      // 2026-12-11 사용자 지시 "미국은 23시간 거래, 쭉 가는거야": 정규장 밖에도 숨기지 않는다(#1520 숨김 해제).
      // 정규장 밖은 CME 선물 카드(라벨에 선물 명시), 점검 1시간은 클렌징 CSS가 회색 처리한다.
      if (indexStrip) indexStrip.hidden = false;
      var sessionSignature = session.keys.join('|') + '·' + (session.subtitle || '');
      if (updated && (!updated.dataset || updated.dataset.homeSession !== sessionSignature)) {
        updated.textContent = session.subtitle;
        if (updated.dataset) updated.dataset.homeSession = sessionSignature;
      }
      ['primary', 'secondary'].forEach(function (slot, index) {
        var card = homeIndexCard(slot);
        if (!card) return;
        var key = session.keys[index];
        var previousKey = card.getAttribute('data-home-index');
        card.setAttribute('data-home-index', key);
        var label = card.querySelector('[data-index-field="label"]');
        var price = card.querySelector('[data-index-field="price"]');
        var change = card.querySelector('[data-index-field="change"]');
        var status = card.querySelector('[data-index-field="status"]');
        var chart = card.querySelector('[data-index-field="chart"]');
        if (label) label.textContent = session.labels[index];
        if (previousKey && previousKey !== key) {
          if (price) price.textContent = '-';
          if (change) change.textContent = '-';
          if (status) status.textContent = '· 확인 중';
          if (chart) chart.innerHTML = '<span class="home-index-chart-empty">시세 전환 중</span>';
        }
      });
      applyHomeCleansing();
    }

    /* 클렌징 타임(2026-12-10 사용자 지정). 판정은 MarketHours.cleansing() 한 곳이 하고 여기서는 표시만 바꾼다.
       렌더러가 쓰는 값·캐시는 그대로 두고 data-home-cleanse 속성 + CSS로 전날 등락·누적 수급·장중 차트를 가린다.
       지수·선물 가격은 '전일 종가' 기준값으로 흐리게 남긴다. 시간이 지나면 속성만 빠져 원래 화면이 돌아온다. */
    var HOME_CLEANSE_NOTES = [
      ['.home-index-card .home-index-price-row', 'index', '전일 종가 · 등락 집계 전'],
      ['[data-hmb-status] > .hmb2-verdict', 'status', '상승·하락 비율과 거래량은 개장 후 다시 집계합니다'],
      ['[data-home-investor-trend] .hmb-investor-trend-head', 'investor', '오늘 수급은 09:00 개장 후 집계합니다'],
      ['[data-home-futures-flow] > .hmb-summary-head', 'futures-flow', '오늘 선물 수급은 08:45 개장 후 집계합니다'],
      ['[data-home-day-futures] .hnc-change', 'day-futures', '전일 종가 · 08:45 개장 대기']
    ];
    // 2026-12-23 사용자 지시 "한국장 회색 음영처리한거 잠깐 풀어봐": false 동안 국내 화면의 회색 처리(장 마감·클렌징·전일 값)를 끈다.
    // 되돌릴 때는 true 로 바꾼다. 미국 화면과 야간선물 카드의 회색 처리는 그대로다.
    var HOME_KR_GRAY = false;
    function applyHomeCleansing() {
      var hours = window.MarketHours;
      var now = new Date();
      var state = hours && typeof hours.cleansing === 'function' ? hours.cleansing(now) : null;
      var market = homeMarketSession().market;
      var current = state && (market === 'domestic' ? state.kr : market === 'us' ? state.us : null);
      var krCash = hours && typeof hours.krCash === 'function' ? hours.krCash(now) : null;
      var usState = hours && typeof hours.us === 'function' ? hours.us(now) : null;
      // Presentation only: use the existing exchange calendar and session boundaries.
      var krActive = !!krCash && (krCash.open || krCash.phase === 'pre' || krCash.phase === 'preAuction');
      var usActive = !!usState && (usState.open || (usState.phase === 'pre' && hours.us(new Date(now.getTime() + 3600000)).open));
      if ((market === 'domestic' && krActive) || (market === 'us' && usActive)) current = null;
      if (market === 'domestic' && !HOME_KR_GRAY) current = null;
      if (current) dashboardSection.setAttribute('data-home-cleanse', market);
      else dashboardSection.removeAttribute('data-home-cleanse');
      dashboardSection.toggleAttribute('data-home-cleanse-futures-open', !!(current && current.futuresOpen));
      // 2026-12-12 사용자 지적("한국 증시 끝났는데 회색 처리 안해?"): 정규장 밖(장 마감·주말·휴장)에는 마지막 값을 회색으로 남긴다.
      // 홈 화면만 개장 1시간 전부터 활성화하고 실제 장 상태 및 데이터 수집 계약은 그대로 둔다.
      var krFut = hours && typeof hours.krFutures === 'function' ? hours.krFutures() : null;
      var krClosed = HOME_KR_GRAY && market === 'domestic' && !current && !!krCash && !krActive;
      dashboardSection.toggleAttribute('data-home-kr-closed', krClosed);
      // 미국은 정규장 1시간 전부터 정규장 종료까지 활성화 (ET/DST/조기마감은 MarketHours 기준).
      dashboardSection.toggleAttribute('data-home-us-closed', market === 'us' && !current && !!usState && !usActive);
      dashboardSection.toggleAttribute('data-home-kr-futures-closed', HOME_KR_GRAY && market === 'domestic' && !current && !!krFut && krFut.phase !== 'regular' && !krActive);
      // 배지는 제목 줄(왼쪽)에 둔다. 오른쪽 묶음은 미국 현물/선물 선택이 있어 밀려나면 잘린다.
      var wrap = dashboardSection.querySelector('.home-market-overview .home-card-heading > div:not(.home-cb-wrap)');
      var badge = wrap && wrap.querySelector('[data-home-cleanse-badge]');
      if (wrap && !badge) {
        badge = document.createElement('b');
        badge.className = 'home-cleanse-badge';
        badge.setAttribute('data-home-cleanse-badge', '');
        wrap.appendChild(badge);
      }
      if (badge) {
        badge.hidden = !current;
        badge.textContent = current ? current.label : '';
        badge.title = current ? '클렌징 타임: 전날 장중 값을 비우고 다음 세션을 기다리는 시간입니다' : '';
      }
      if (!current) return;
      (HOME_CLEANSE_NOTES || []).forEach(function (def) {
        Array.prototype.forEach.call(dashboardSection.querySelectorAll(def[0]), function (anchor) {
          var next = anchor.nextElementSibling;
          if (next && next.getAttribute('data-home-cleanse-note') === def[1]) return;
          var note = document.createElement('p');
          note.className = 'home-cleanse-note';
          note.setAttribute('data-home-cleanse-note', def[1]);
          note.textContent = def[2];
          anchor.parentNode.insertBefore(note, anchor.nextSibling);
        });
      });
    }
    setInterval(applyHomeCleansing, 30000);

    function loadHomeSessionCharts() {
      if (!panelWants('market', 'index1', 'index2', 'index3')) return;
      // Home KOSPI/KOSDAQ cards (domestic) and the US panel share this feed; skip it only when the home is closed or the tab is hidden.
      if (homeMarketSession().closed || document.hidden) return;
      if (homeSessionLoading) return;
      homeSessionLoading = true;
      fetchHomeJson('https://goodbyestar.cloud/home-session-chart', 12000)
        .then(function (data) {
          (data && data.data || []).forEach(function (item) { homeSessionCharts[item.symbol] = item; });
          if (latestHomeIndices) renderHomeIndices(latestHomeIndices);
          renderHomeDayFutures(homeDayFutureQuote, false);
        }).catch(function () { /* Keep the last confirmed series on failure. */ })
        .finally(function () { homeSessionLoading = false; });
    }

    var latestFuturesBySymbol = {};

    function homeNum(value) { return value == null || value === '' || !isFinite(Number(value)) ? null : Number(value); }
    function homeTone(change) { return change == null || change === 0 ? 'home-neutral' : change > 0 ? 'home-positive' : 'home-negative'; }
    function homeKstTime(value) {
      var date = new Date(value);
      if (isNaN(date.getTime())) return null;
      var p = new Intl.DateTimeFormat('ko-KR', {timeZone: 'Asia/Seoul', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false}).formatToParts(date)
        .reduce(function (m, part) { m[part.type] = part.value; return m; }, {});
      return p.month + '.' + p.day + ' ' + p.hour + ':' + p.minute + ' KST';
    }
    function homeFresh(item, maxMinutes) {
      var stamp = item && Date.parse(item.updated_at);
      return isFinite(stamp) && (Date.now() - stamp) / 60000 <= maxMinutes;
    }
    function homeFill(root, attr, name, text, tone) {
      var el = root && root.querySelector('[' + attr + '="' + name + '"]');
      if (!el) return;
      el.textContent = text;
      el.classList.remove('home-positive', 'home-negative', 'home-neutral');
      if (tone) el.classList.add(tone);
    }
    function homeFmt(value, digits) {
      return value == null ? '-' : value.toLocaleString('ko-KR', {minimumFractionDigits: digits || 0, maximumFractionDigits: digits == null ? 2 : digits});
    }

    // 코스피200 야간선물 독립 카드. 값은 /futures(KOSPI200_NIGHT)에 있는 것만 쓰고 없으면 '미수신'으로 둔다.
    // 기존 저장된 KOSPI200_DAY 선물 시세만 한국 홈에서 조회(새 VM 수집기 없음).
    var homeDayFutureQuote = null;
    var homeMetricQuotes = {};
    var homeDayFutureRequestedAt = 0;
    var homeDayFutureLoading = false;
    function renderHomeDayFutures(item, failed) {
      var card = dashboardSection.querySelector('[data-home-day-futures]');
      if (!card || card.closest('[data-mtab-idle]')) return;
      var price = item ? homeNum(item.price) : null;
      if (price != null && price <= 0) price = null;
      var change = price != null ? homeNum(item.change) : null;
      var rate = price != null ? homeNum(item.change_rate) : null;
      var stamp = item && homeKstTime(item.updated_at);
      // 2026-11-30: 네이버 주간선물은 약 20분 늦은 시계로 오고 서버는 30분마다 저장한다. 공급자 시각(source_at)이 있으면
      // 그 시각을 시세 기준으로 보여 주고 신선도도 그 시각으로 판정한다(서버 수신 시각만 보고 '거래중'으로 보이지 않게).
      var sourceStamp = item && item.source_at ? homeKstTime(item.source_at) : null;
      var hours = window.MarketHours;
      var state = hours && typeof hours.krFutures === 'function' ? hours.krFutures() : null;
      var holiday = !!(hours && typeof hours.isKrHoliday === 'function' && hours.isKrHoliday());
      var open = !holiday && !!(state && state.phase === 'regular');
      var kstMin = (function () { var p = new Intl.DateTimeFormat('en-GB', {timeZone: 'Asia/Seoul', hour: '2-digit', minute: '2-digit', hourCycle: 'h23'}).formatToParts(new Date()); var g = function (t) { return +p.filter(function (x) { return x.type === t; })[0].value; }; return g('hour') * 60 + g('minute'); })();
      var preOpen = !holiday && !!(state && state.phase === 'closed') && kstMin >= 360 && kstMin < 525;
      // 2026-12-24: 선물 시세는 KIS(실시간)로 옮겼다. 저장 시각보다 5분 넘게 늦은 값(예비 공급자)만 '지연'이라 쓴다.
      var delayed = !!(item && item.source_at && item.updated_at && item.source_status !== 'CLOSE'
        && Date.parse(item.updated_at) - Date.parse(item.source_at) > 5 * 60000);
      var fresh = !!(item && !item.stale && homeFresh(sourceStamp ? {updated_at: item.source_at} : item, 5));
      // 2026-12-01: 장이 열렸는데 원본 시각이 오늘이 아니면 아직 오늘 첫 시세가 오지 않은 것이다(네이버 약 20분 지연).
      // 어제 종가를 오늘 시세처럼(0.00) 보이지 않게 '전일 종가 · 오늘 시세 대기'로 표시한다.
      var kstDay = function (value) { return new Intl.DateTimeFormat('en-CA', {timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit'}).format(new Date(value)); };
      var waitingToday = !!(open && price != null && item.source_at && !isNaN(Date.parse(item.source_at)) && kstDay(item.source_at) !== kstDay(Date.now()));
      // 2026-12-11 사용자 지시 "주간 선물도 오픈하기 전까지는 회색으로 표시": 개장 전·오늘 첫 시세 전에는 전일 등락·고저가를
      // 비우지 않고 카드 전체를 회색(data-home-day-prev)으로 보여 오늘 값과 구분한다.
      card.toggleAttribute('data-home-day-prev', HOME_KR_GRAY && !!(waitingToday || (preOpen && price != null)));
      var status = holiday ? '휴장' : price == null ? (failed ? '수신 지연' : '미수신')
        : waitingToday ? '오늘 시세 대기' : open ? (fresh && !item.market_closed ? '거래중' : '시세 지연')
        // 2026-12-11: 거래일 06:00~08:45(야간 종료 뒤 주간 개장 전)는 마감이 아니라 개장 대기다.
        : preOpen ? '개장 대기' : '장 마감';
      homeFill(card, 'data-home-day-field', 'price', price == null ? '-' : homeFmt(price, 2),
        price == null ? 'home-neutral' : homeTone(change));
      homeFill(card, 'data-home-day-field', 'change',
        change == null ? '-' : (change > 0 ? '▲' : change < 0 ? '▼' : '') + homeFmt(Math.abs(change), 2)
          + (rate == null ? '' : ' (' + (rate > 0 ? '+' : rate < 0 ? '-' : '') + Math.abs(rate).toFixed(2) + '%)'),
        homeTone(change));
      homeFill(card, 'data-home-day-field', 'status', status, 'home-neutral');
      homeFill(card, 'data-home-day-field', 'high', item && homeNum(item.high) != null ? homeFmt(homeNum(item.high), 2) : '-', 'home-positive');
      homeFill(card, 'data-home-day-field', 'low', item && homeNum(item.low) != null ? homeFmt(homeNum(item.low), 2) : '-', 'home-negative');
      homeFill(card, 'data-home-day-field', 'previous', waitingToday ? homeFmt(price, 2) : price!=null&&change!=null ? homeFmt(price-change,2) : '미확인', 'home-neutral');
      var dayNote = (waitingToday ? '전일 종가 · 마지막 체결 ' + sourceStamp + ' · 오늘 첫 시세 대기' + (stamp ? ' · 서버 확인 ' + stamp : '')
          : sourceStamp ? (item.source_status === 'CLOSE' ? '장 마감 시세 · 마지막 체결 ' : '시세 기준 ') + sourceStamp + (delayed ? ' (지연 시세)' : '') + (stamp ? ' · 서버 저장 ' + stamp : '')
          : (stamp ? '시세 갱신 ' + stamp : '시세 갱신 시각 없음')) + (waitingToday ? '' : ' · 위 고저가는 당일 전체');
      homeFill(card, 'data-home-day-field', 'time',
        (waitingToday ? '전일 종가 · 오늘 첫 시세 대기' : sourceStamp ? (item.source_status === 'CLOSE' ? '장 마감 ' : '시세 ') + sourceStamp + (delayed ? ' (지연)' : '')
          : stamp ? '시세 갱신 ' + stamp : '시세 갱신 시각 없음') + ' ⓘ', 'home-neutral');
      var dayTime = card.querySelector('[data-home-day-field="time"]');
      if (dayTime) { dayTime.title = dayNote; dayTime.classList.add('home-note'); }
      renderHomeSessionChart(card.querySelector('[data-home-day-chart]'), 'KOSPI200_DAY', price != null && change != null ? price - change : null);
      renderHomeFuturesHistory();
    }
    function renderHomeMetricCharts(bySymbol) {
      ['KOSPI200_DAY'].forEach(function (symbol) {
        var chart = dashboardSection.querySelector('[data-home-metric-chart="' + symbol + '"]');
        if (!chart) return;
        var item = bySymbol && bySymbol[symbol];
        var p = item && homeNum(item.price), c = item && homeNum(item.change);
        if (symbol === 'USDKRW') {
          homeFill(dashboardSection, 'data-home-metric-asof', symbol,
            (item && homeKstTime(item.updated_at)) || '기준시각 없음', 'home-neutral');
        }
        // 대표지수 공통 일봉 축·가격대비 의미색을 쓰고, 면적/막대는 핵심지표 제목에서 한 번만 전환.
        renderHomeIndexChart(chart, item && item.chart, symbol, p != null && c != null ? p - c : null);
      });
    }
    var futuresFlowRequestedAt = 0, homeFuturesPayload = null, homeFuturesActor = 'all', homeFuturesSelectedSlot = null, homeFuturesLinkedDate = null;
    var homeFuturesSampleEnabled = true;
    function homeFuturesDisplayData(now) {
      var data = homeFuturesPayload || {};
      var today = new Intl.DateTimeFormat('en-CA', {timeZone:'Asia/Seoul',year:'numeric',month:'2-digit',day:'2-digit'}).format(now || new Date());
      if (!homeFuturesSampleEnabled || today !== '2026-11-13' || (data.observations || []).length) return data;
      // Explicit one-day visual fixture: never sent to the API or persisted.
      var foreign = [120,340,260,610,950,820,1240,1100,1580,1960,1720,2210,2050,2470,2730];
      var institution = [-90,-280,-210,-540,-790,-720,-1090,-990,-1360,-1740,-1500,-1960,-1830,-2210,-2480];
      return Object.assign({},data,{sample:true,historyDate:'2026-11-13',observations:foreign.map(function(v,i){
        return {ts:Date.parse('2026-11-13T08:45:00+09:00')/1000+i*1800,foreign:v,institution:institution[i],individual:-v-institution[i]};
      })});
    }
    function futuresObservationTime(ts) {
      return new Date(ts*1000).toLocaleTimeString('en-GB',{timeZone:'Asia/Seoul',hour:'2-digit',minute:'2-digit'});
    }
    function renderHomeFuturesHistory() {
      var card=dashboardSection.querySelector('[data-home-futures-flow]'), shared=window.InvestorFlow, data=homeFuturesDisplayData();
      if(!card||card.closest('[data-mtab-idle]')||!shared||!shared.futuresChart)return;
      if(homeFuturesLinkedDate!==data.historyDate){homeFuturesSelectedSlot=null;homeFuturesLinkedDate=data.historyDate;}
      var sampleButton=card.querySelector('[data-futures-sample]');
      if(!sampleButton){sampleButton=document.createElement('button');sampleButton.type='button';sampleButton.setAttribute('data-futures-sample','');var sampleGroup=document.createElement('div');sampleGroup.className='hmb-mode-segment';sampleGroup.appendChild(sampleButton);card.querySelector('.hff-controls').appendChild(sampleGroup);}
      var today=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Seoul',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
      sampleButton.hidden=today!=='2026-11-13'||!!(homeFuturesPayload&&homeFuturesPayload.observations&&homeFuturesPayload.observations.length);
      sampleButton.textContent=data.sample?'샘플 끄기':'샘플 보기';sampleButton.setAttribute('aria-pressed',String(!!data.sample));
      var rows=shared.futuresRows(data.observations,data.historyDate);
      if(homeFuturesSelectedSlot==null&&rows.length)homeFuturesSelectedSlot=rows[rows.length-1].slot;
      // 2026-11-30 사용자 지시: 소스가 네이버 공개 투자자 동향(억원·당일 누적 순매수)으로 바뀌었다. 매수·매도 분해가 없으므로
      // 계약 상세 표는 숨기고, 머리줄에는 공급자 기준일의 현재 누적 3주체 값을 그대로 보인다.
      var eok=data.unit==='eok';
      card.querySelector('[data-futures-flow-bars]').innerHTML=shared.futuresChart(data.observations,{date:data.historyDate,actor:homeFuturesActor,unit:data.unit});
      var flowPlot=card.querySelector('[data-futures-flow-bars] .hff-timeline');if(flowPlot)flowPlot.setAttribute('data-no-swipe','');
      card.querySelectorAll('[data-futures-actor]').forEach(function(b){b.setAttribute('aria-pressed',String(b.getAttribute('data-futures-actor')===homeFuturesActor));});
      var n=data.available&&data.participants&&data.participants[homeFuturesActor]?homeNum(data.participants[homeFuturesActor].net):null;
      card.querySelector('[data-futures-flow-total]').textContent=(data.sample?'샘플 표시 중 · 실제 현재 누적 ':'당일 누적 순매수 ')+(n==null?'미집계':(n>0?'+':n<0?'−':'')+homeFmt(Math.abs(n),0)+(eok?'억원':'계약'));
      var table=card.querySelector('[data-futures-activity-table]'),details=table&&table.closest('details');
      if(details)details.hidden=eok;
      if(table&&!eok&&shared.futuresActivityTable)table.innerHTML=shared.futuresActivityTable(data.observations,{date:data.historyDate,mode:'interval',selectedSlot:homeFuturesSelectedSlot,snapshot:data.sample?null:data});
      syncHomeFuturesSelection();
    }
    function syncHomeFuturesSelection() {
      var shared=window.InvestorFlow,data=homeFuturesDisplayData(),slot=homeFuturesSelectedSlot;
      if(!shared||!shared.futuresRows)return;
      var rows=shared.futuresRows(data.observations,data.historyDate),row=rows.filter(function(r){return r.slot===slot;})[0];
      var price=homeSessionCharts.KOSPI200_DAY||{},same=!!data.historyDate&&price.session&&data.historyDate===price.session.date;
      var point=same&&(price.rows||[]).filter(function(r){return r.slot===slot;})[0];
      var flowText=dashboardSection.querySelector('[data-futures-flow-readout]'),priceText=dashboardSection.querySelector('[data-futures-price-readout]');
      var card=dashboardSection.querySelector('[data-home-futures-flow]');
      var fmtContract=function(v){return v==null?'미집계':(v>0?'+':v<0?'−':'')+homeFmt(Math.abs(v),0);};
      var totalFmt=function(v){return v==null?'미집계':homeFmt(v,0)+'계약';};
      var heading=card&&card.querySelector('[data-futures-flow-total]'),eok=data.unit==='eok';
      if(heading&&eok){
        // 네이버 현재 누적(장 마감 뒤에는 그날 최종). 관측 이력과 달리 공급자 기준일만 있고 시각은 없다.
        var src=String(data.sourceDate||'');
        // 2026-12-23 홈 정리: 3주체 누적액은 아래 상자에 있으므로 머리글에는 기준일만 둔다.
        heading.textContent=!data.available?'네이버 투자자 동향 미수신':(src?src.slice(5).replace('-','.')+' 누적 · 억원':'당일 누적 · 억원')+(data.sample?' · 샘플':'')+(data.stale?' · 지연':'');
      } else if(heading)heading.textContent=row?'선택 누적 거래량 '+totalFmt(row.activity.totalContracts)+' · 구간 '+totalFmt(row.activityDelta.totalContracts):'전체 거래량 · 관측 대기';
      if(card) {
        card.querySelectorAll('[data-futures-row]').forEach(function(tr){tr.classList.toggle('is-selected',Number(tr.getAttribute('data-futures-row'))===slot);});
        card.querySelectorAll('[data-futures-slot]').forEach(function(node){node.classList.toggle('is-selected',Number(node.getAttribute('data-futures-slot'))===slot);});
      }
      if(flowText)flowText.textContent=!rows.length?'관측 이력 대기 · 첫 관측 이전 구간은 비워 둠':!row?data.historyDate+' · 이 구간 수급 관측 없음':data.historyDate+' · '+(row.previousTs?futuresObservationTime(row.previousTs)+' → ':'')+futuresObservationTime(row.ts)+' 서버 관측 · 선택 구간 증감은 직전 관측 대비'+(row.previousTs?'':' · 첫 관측 또는 관측 공백');
      var kpis=card&&card.querySelector('[data-futures-selected-kpis]');
      if(kpis&&shared.futuresKpis)kpis.innerHTML=shared.futuresKpis(row,{unit:data.unit,tone:homeTone});
      if(card){var index=rows.findIndex(function(r){return r.slot===slot;});card.querySelectorAll('[data-futures-step]').forEach(function(b){b.disabled=!rows.length||(Number(b.dataset.futuresStep)<0?index<=0:index>=rows.length-1);});var latest=card.querySelector('[data-futures-latest]');if(latest)latest.disabled=!rows.length||index>=rows.length-1;}
      if(data.sample&&flowText)flowText.textContent='[샘플 데이터 · 실제 매매 아님] '+flowText.textContent.replace(' 관측',' 예시');
      if(priceText)priceText.textContent=!rows.length?'수급 관측 이력 대기 · 가격과 다른 날짜를 연결하지 않음':!same?'가격·수급 날짜 불일치 · 연동 보류':point?data.historyDate+' · '+futuresObservationTime(point.ts)+' 가격 관측 · '+homeFmt(point.close,2):'같은 구간의 가격 관측 없음';
      if(data.sample&&priceText)priceText.textContent='실제 가격 / 수급은 샘플 · '+priceText.textContent;
      dashboardSection.querySelectorAll('[data-home-futures-pair] [data-linked-cursor]').forEach(function(n){n.remove();});
      if(slot==null||!row)return;
      dashboardSection.querySelectorAll('[data-home-futures-pair] .hmb-investor-spark').forEach(function(svg){
        if(!same&&svg.closest('[data-home-day-chart]'))return;
        var line=document.createElementNS('http://www.w3.org/2000/svg','line'),x=4+slot/14*92;
        line.setAttribute('x1',x);line.setAttribute('x2',x);line.setAttribute('y1','4');line.setAttribute('y2',svg.classList.contains('hff-combined-plot')?'96':'85');line.setAttribute('data-linked-cursor','');line.setAttribute('class','hff-cursor');line.setAttribute('vector-effect','non-scaling-stroke');svg.appendChild(line);
      });
    }
    dashboardSection.addEventListener('click',function(e){
      var actor=e.target.closest('[data-futures-actor]');
      if(e.target.closest('[data-futures-sample]')){homeFuturesSampleEnabled=!homeFuturesSampleEnabled;homeFuturesSelectedSlot=null;renderHomeFuturesHistory();}
      if(actor){homeFuturesActor=actor.getAttribute('data-futures-actor');renderHomeFuturesHistory();}
    });
    function selectHomeFuturesIndex(index) {
      var data=homeFuturesDisplayData(),rows=window.InvestorFlow&&window.InvestorFlow.futuresRows(data.observations,data.historyDate)||[];
      var row=rows[Math.max(0,Math.min(rows.length-1,index))];if(!row||row.slot===homeFuturesSelectedSlot)return;
      homeFuturesSelectedSlot=row.slot;syncHomeFuturesSelection();
    }
    function stepHomeFutures(direction) {
      var data=homeFuturesDisplayData(),rows=window.InvestorFlow&&window.InvestorFlow.futuresRows(data.observations,data.historyDate)||[];
      selectHomeFuturesIndex(rows.findIndex(function(r){return r.slot===homeFuturesSelectedSlot;})+direction);
    }
    dashboardSection.addEventListener('click',function(e){var step=e.target.closest('[data-futures-step]'),latest=e.target.closest('[data-futures-latest]'),row=e.target.closest('[data-futures-row]');if(step)stepHomeFutures(Number(step.dataset.futuresStep));if(latest)selectHomeFuturesIndex(Infinity);if(row){homeFuturesSelectedSlot=Number(row.dataset.futuresRow);syncHomeFuturesSelection();}});
    function selectHomeFuturesAtPointer(e) {
      var plot=e.target.closest('[data-home-futures-pair] .hmb-investor-spark');if(!plot)return;
      var box=plot.getBoundingClientRect();if(!box.width)return;
      var slot=Math.max(0,Math.min(14,((e.clientX-box.left)/box.width*100-4)/92*14));
      var data=homeFuturesDisplayData(),rows=window.InvestorFlow&&window.InvestorFlow.futuresRows(data.observations,data.historyDate)||[];
      if(rows.length)selectHomeFuturesIndex(rows.reduce(function(best,r,i){return Math.abs(r.slot-slot)<Math.abs(rows[best].slot-slot)?i:best;},0));
    }
    // Direct chart selection without blocking normal page wheel scrolling.
    dashboardSection.addEventListener('pointermove',function(e){
      if(e.pointerType==='mouse'||e.pointerType==='pen')selectHomeFuturesAtPointer(e);
    });
    dashboardSection.addEventListener('click',function(e){
      if(e.target.closest('[data-home-futures-pair] .hmb-investor-spark'))selectHomeFuturesAtPointer(e);
    });
    function loadHomeFuturesFlow() {
      if (!panelWants('flow')) return;
      if (Date.now() - futuresFlowRequestedAt < 300000) return;
      var card = dashboardSection.querySelector('[data-home-futures-flow]');
      if (!card || card.closest('[data-mtab-idle]')) return;
      futuresFlowRequestedAt = Date.now();
      Promise.all([fetchHomeJson('https://goodbyestar.cloud/futures/investor-flow', 15000),
        loadHomeScript(HOME_INVESTOR_FLOW_SCRIPT_URL, 'InvestorFlow')]).then(function (results) {
        var env = results[0];
        var data = env && env.data || env || {}, rows = data.participants || {};
        homeFuturesPayload = data;
        renderHomeFuturesHistory();
        var flowNote = (data.unit === 'eok'
            ? 'KOSPI200 선물 · 네이버 공개 투자자 동향(당일 누적 순매수 금액, 억원) · 30분별 마지막 서버 관측'
              + (data.sourceDate ? ' · 공급자 기준일 ' + data.sourceDate : '') + ' · 공급자 시각 미제공'
            : 'KOSPI200 선물 전체시장 · 30분별 마지막 서버 관측 · 잠정·잔고 아님 · 원본 기준일/시각 미제공')
          + (data.retrievedAt ? ' · 조회 ' + homeKstTime(data.retrievedAt) : '')
          + (data.stale ? ' · 지연/조회 실패' : '');
        card.querySelector('[data-futures-flow-meta]').innerHTML = homeNote(
          (data.retrievedAt ? '조회 ' + homeKstTime(data.retrievedAt) : '조회 시각 미확인') + (data.stale ? ' · 지연/조회 실패' : ''), flowNote);
      }).catch(function () {
        futuresFlowRequestedAt = Date.now() - 240000;
        card.querySelector('[data-futures-flow-meta]').textContent = '조회 실패 · 이전 표시 유지 · 다음 갱신 시 재시도';
      });
    }
    window.addEventListener('home-mtab-activate',function(e){if(e.detail&&e.detail.group==='market'){renderHomeDayFutures(homeDayFutureQuote,false);loadHomeDayFutures();}});
    function loadHomeDayFutures() {
      if (homeMarketSession().market !== 'domestic' || document.hidden) return;
      loadHomeFuturesFlow();
      if (homeDayFutureLoading || Date.now() - homeDayFutureRequestedAt < 50000) return;
      homeDayFutureLoading = true;
      homeDayFutureRequestedAt = Date.now();
      // 기존 응답의 일봉 차트 2종을 함께 가져와 추가 주기/수집 프로세스를 만들지 않는다.
      fetchHomeJson('https://goodbyestar.cloud/futures?symbols=KOSPI200_DAY&days=30&stored_only=true', 12000)
        .then(function (response) {
          var rows = response && Array.isArray(response.data) ? response.data : [];
          var by = {};
          rows.forEach(function (row) {
            if (row && row.symbol === 'KOSPI200_DAY') by[row.symbol] = row;
          });
          homeMetricQuotes = Object.assign({}, homeMetricQuotes, by);
          homeDayFutureQuote = by.KOSPI200_DAY || null;
          renderHomeDayFutures(homeDayFutureQuote, false);
          renderHomeMetricCharts(homeMetricQuotes);
        }).catch(function () {
          renderHomeDayFutures(homeDayFutureQuote, true);
          renderHomeMetricCharts(homeMetricQuotes);
        }).then(function () { homeDayFutureLoading = false; });
    }

    function renderHomeNightCard(item) {
      var card = dashboardSection.querySelector('[data-home-night-futures]');
      if (!card) return;
      var kst = new Date(Date.now() + 9 * 3600000).getUTCHours();
      var inSession = kst >= 18 || kst < 6;
      var holiday = isNightFuturesHoliday();
      var fresh = homeFresh(item, 30);
      var status = holiday ? '휴장' : !item ? '미수신' : !inSession ? '장마감' : fresh && !item.stale ? '거래중' : '지연 · 미수신';
      // 2026-12-11 사용자 지시 "야간 선물도 시간 종료되면 회색처리": 세션(18:00~06:00) 밖·휴장에는 마지막 값을 지우지 않고
      // 카드 값 부분을 회색(data-home-night-closed)으로 바꿔 지금 거래 중인 값과 구분한다. 상태·수신 시각 문구는 그대로다.
      card.toggleAttribute('data-home-night-closed', !!item && (holiday || !inSession));
      var change = item ? homeNum(item.change) : null, rate = item ? homeNum(item.change_rate) : null;
      var tone = homeTone(change);
      homeFill(card, 'data-night-field', 'status', status, status === '거래중' ? 'home-positive' : 'home-neutral');
      homeFill(card, 'data-night-field', 'change', change == null ? '-' : (change > 0 ? '▲' : change < 0 ? '▼' : '') + homeFmt(Math.abs(change), 2) + (rate == null ? '' : ' (' + (rate > 0 ? '+' : rate < 0 ? '-' : '') + Math.abs(rate).toFixed(2) + '%)'), tone);
      homeFill(card, 'data-night-field', 'high', item && homeNum(item.high) != null ? homeFmt(homeNum(item.high), 2) : '-', 'home-positive');
      homeFill(card, 'data-night-field', 'low', item && homeNum(item.low) != null ? homeFmt(homeNum(item.low), 2) : '-', 'home-negative');
      var stamp = item && homeKstTime(item.updated_at);
      homeFill(card, 'data-night-field', 'time', stamp ? '마지막 수신 ' + stamp + ' · 18:00~06:00 야간 세션' : '마지막 수신 시각 없음');
    }

    var US_GLOBAL_TILES = {
      WTI: {digits: 2, prefix: '$', note: 'WTI 선물 · '}, USDKRW: {digits: 1, suffix: '원'},
      US10Y: {digits: 2, suffix: '%', pp: true}, VIX: {digits: 2}
    };

    function renderHomeUsPanels() {
      var by = latestFuturesBySymbol || {};
      var globalBlock = dashboardSection.querySelector('[data-home-global]');
      if (!globalBlock || !homeShowsUs) return;
      // 글로벌 지표 4종(WTI·원/달러·미 10년물·VIX).
      globalBlock.querySelectorAll('[data-global-tile]').forEach(function (tile) {
        var key = tile.getAttribute('data-global-tile'), cfg = US_GLOBAL_TILES[key] || {}, item = by[key];
        var price = item ? homeNum(item.price) : null, change = item ? homeNum(item.change) : null, rate = item ? homeNum(item.change_rate) : null;
        homeFill(tile, 'data-global-field', 'price', price == null ? '-' : (cfg.prefix || '') + homeFmt(price, cfg.digits) + (cfg.suffix || ''), homeTone(change));
        var delta = cfg.pp ? (change == null ? null : (change > 0 ? '▲' : change < 0 ? '▼' : '') + Math.abs(change).toFixed(2) + '%p')
          : (rate == null ? null : (change > 0 ? '▲' : change < 0 ? '▼' : '') + Math.abs(rate).toFixed(2) + '%');
        homeFill(tile, 'data-global-field', 'change', delta || '-', homeTone(change));
        var stamp = item && homeKstTime(item.updated_at);
        homeFill(tile, 'data-global-field', 'time', !item ? '미수신' : (cfg.note || '') + (item.stale ? '지연 · ' : '') + (stamp ? '수집 ' + stamp : '기준시각 없음'));
      });
    }

    // 미국 업종 로테이션: 일봉 확정값이라 10분에 한 번만 읽는다. 실패하면 마지막 값을 유지한다.
    // 미국 정규장 여부는 공통 MarketHours(뉴욕 현지 시간·DST·휴장·조기 마감)를 단일 출처로 사용한다.
    function usThirdIndexState(now) {
      var hours = window.MarketHours;
      var spot = hours && typeof hours.us === 'function' ? hours.us(now) : null;
      var regular = !!(spot && spot.open && spot.phase === 'regular');
      if (homeUsSourcePref() === 'futures') return { key: 'DOW', label: '다우존스30 선물(CME)', regular: false };
      // 2026-12-09: SOXX 카드도 주요 ETF 표의 '지금' 열로 옮김(정규장 밖에는 다우 선물).
      // 2026-12-11: [현물] 선택의 정규장 밖은 현물 ETF로 맞춘다(위 usIndexSessionState와 같은 기준).
      return regular
        ? { key: 'SOX', label: '필라델피아 반도체', regular: true }
        : { key: 'SOXX', label: '반도체 ETF · SOXX', regular: false, etf: true };
    }

    function homeEquityStatus(item) {
      var clock = window.MarketHours && window.MarketHours.us();
      var stamp = item && Date.parse(item.source_at), age = (Date.now() - stamp) / 1000;
      if (clock && (clock.phase === 'maintenance' || clock.phase === 'handoff' || clock.phase === 'closed')) {
        return clock.label + (isFinite(stamp) && item ? ' · 마지막 체결 ' + homeKstTime(item.source_at) : '');
      }
      var monitor = item && item.equity_monitor;
      if (!item || item.price == null || !isFinite(stamp)) return '현물 시세 미수신';
      var label = !clock || !monitor || !monitor.currentSession || item.source_status !== clock.phase
        ? '이전 세션 마지막 체결' : age < 0 || age > 120 ? '체결 지연 · 마지막 시세' : clock.label;
      return label + ' · 체결 ' + (homeKstTime(item.source_at) || '시각 미확인');
    }
    // 2026-12-08 사용자 요청("칸 넘쳤어. 2줄 쓰지말고, 안될꺼 같으면 삭제해"): 지수 카드 제목 줄에는
    // 상태 단어만 한 줄로 두고, 체결 시각 등 상세는 title(마우스 오버)로 옮긴다. 시각은 카드 아래 관측 줄에도 있다.
    function setHomeEquityStatus(el, item) {
      var full = homeEquityStatus(item);
      var head = full.split(' · ')[0].replace(/ 마지막 체결$/, '');
      el.textContent = '· ' + head;
      el.title = full;
    }

    // 2026-12-23 사용자 요청(토스증권 홈 화면 예시): PC 첫 줄에 지수·환율·원자재를 한 번에 보인다. 값은 지수 카드와 같은 /futures 응답.
    var HOME_TICKER = {
      // 국내는 세로 열 순서(CSS grid-auto-flow: column): 코스피 | 코스닥·선물 | 미국 지수 | 환율·원자재·코인. 미국은 나스닥 | 미국 지수·선물 | 코스피·야간선물·VIX | 환율·금리·원자재.
      domestic: ['KOSPI', 'KOSDAQ', 'KOSPI200_DAY', 'KOSPI200_NIGHT', 'NASDAQ_INDEX', 'SP500_INDEX', 'SOX', 'USDKRW', 'WTI', 'GOLD', 'BTC'],
      us: ['NASDAQ_INDEX', 'SP500_INDEX', 'SOX', 'NASDAQ100', 'KOSPI', 'KOSPI200_NIGHT', 'VIX', 'USDKRW', 'US10Y', 'WTI', 'GOLD']
    };
    var HOME_TICKER_NAMES = { KOSPI: '코스피', KOSDAQ: '코스닥', KOSPI200_DAY: '코스피200 주간선물', KOSPI200_NIGHT: '코스피200 야간선물', NASDAQ_INDEX: '나스닥',
      SP500_INDEX: 'S&P 500', SOX: '필라델피아 반도체', NASDAQ100: '나스닥 100 선물', USDKRW: '달러 환율', VIX: 'VIX',
      WTI: 'WTI 원유', GOLD: '금', BTC: '비트코인', US10Y: '미국 10년물' };
    // 2026-12-24 사용자 지시 "선으로만, 중심선으로(종가)": 최근 20거래일 종가를 선으로만 그리고 전일 종가를 점선으로 깐다.
    // 색은 옆 숫자와 같은 전일 대비 방향이다. 일봉의 마지막 값이 시세보다 늦으면 현재가로 맞춘다.
    function homeTickerSpark(rows, price, change) {
      var values = (rows || []).slice(-20).map(function (row) { return Number(row && row.close); }).filter(function (v) { return isFinite(v) && v > 0; });
      if (values.length < 2) return '';
      var base = price != null && change != null ? price - change : null;
      if (price != null) {
        // 오늘 봉이 아직 없으면(마지막 봉 = 전일 종가) 뒤에 붙이고, 있으면 그 봉을 현재가로 바꾼다.
        if (base != null && change && Math.abs(values[values.length - 1] - base) <= Math.abs(base) * 1e-5) values = values.concat(price).slice(-20);
        else values[values.length - 1] = price;
      }
      var all = base == null ? values : values.concat(base);
      var min = Math.min.apply(null, all), span = Math.max.apply(null, all) - min || 1;
      var y = function (v) { return (27 - (v - min) * 24 / span).toFixed(1); };
      var points = values.map(function (v, i) { return (i * 100 / (values.length - 1)).toFixed(1) + ',' + y(v); }).join(' ');
      return '<svg class="' + homeTone(change) + '" viewBox="0 0 100 30" preserveAspectRatio="none" aria-hidden="true">'
        + (base == null ? '' : '<line x1="0" x2="100" y1="' + y(base) + '" y2="' + y(base) + '"/>') + '<polyline points="' + points + '"/></svg>';
    }
    // 지수는 자기 차트로, 차트가 없는 항목은 그 값이 있는 시장지표 탭으로 연다(전부 국내 시장지표로 가던 문제 수정).
    var HOME_TICKER_CHARTS = { KOSPI: 'INDEX:KOSPI', KOSDAQ: 'INDEX:KOSDAQ', NASDAQ_INDEX: 'INDEX:NASDAQ_INDEX', SP500_INDEX: 'INDEX:SP500_INDEX', SOX: 'INDEX:SOX', BTC: 'CRYPTO:BTC' };
    function homeTickerHref(symbol) {
      if (HOME_TICKER_CHARTS[symbol]) return '/page/stock?view=quote&code=' + encodeURIComponent(HOME_TICKER_CHARTS[symbol]);
      return '/page/market?view=index&tab=' + (symbol.indexOf('KOSPI200_') === 0 ? 'domestic' : 'global');
    }
    function renderHomeTicker(bySymbol, market) {
      var grid = dashboardSection.querySelector('.home-widget-grid');
      if (!grid || selectedPanel) return;
      var box = grid.querySelector('[data-home-ticker]');
      if (!box) {
        box = document.createElement('section');
        box.className = 'home-ticker ui-content-block';
        box.setAttribute('data-home-ticker', '');
        box.setAttribute('aria-label', '주요 지수 · 최근 20거래일 흐름');
        grid.insertBefore(box, grid.firstChild);
      }
      box.setAttribute('data-market', market === 'us' ? 'us' : 'domestic');
      box.innerHTML = HOME_TICKER[market === 'us' ? 'us' : 'domestic'].map(function (symbol, index) {
        var item = bySymbol[symbol] || {};
        var price = homeNum(item.price), change = homeNum(item.change), rate = homeNum(item.change_rate);
        var sign = change > 0 ? '+' : change < 0 ? '−' : '';
        return '<a class="home-ticker-item' + (index ? '' : ' is-main') + '" href="' + homeTickerHref(symbol) + '" data-ticker-symbol="' + symbol + '" title="최근 20거래일 종가 · 점선은 전일 종가">'
          + '<span class="home-ticker-chart">' + homeTickerSpark(item.chart, price, change) + '</span>'
          + '<span class="home-ticker-text"><b>' + HOME_TICKER_NAMES[symbol] + '</b>'
          + '<strong>' + (price == null ? '-' : price.toLocaleString('ko-KR', { maximumFractionDigits: 2 })) + '</strong>'
          + '<em class="' + homeTone(change) + '">' + (change == null || rate == null ? '-'
            : sign + Math.abs(change).toLocaleString('ko-KR', { maximumFractionDigits: 2 }) + ' (' + Math.abs(rate).toFixed(2) + '%)') + '</em></span></a>';
      }).join('');
      renderTickerVolumes();
    }

    function renderHomeIndices(items) {
      var session = homeMarketSession();
      applyHomeMarketSession(session);
      var bySymbol = {};
      (items || []).forEach(function (item) {
        if (!item || !item.symbol) return;
        bySymbol[item.symbol] = item;
        if (item.equity_monitor && item.equity_monitor.session_chart) homeSessionCharts[item.symbol] = item.equity_monitor.session_chart;
      });
      latestHomeIndices = items || [];
      renderHomeTicker(bySymbol, session.market);
      renderMarketParticipation();
      if (session.market === 'domestic') renderDomesticDirection(homeDomesticMarketTemp);
      if (session.market === 'us' && latestUsBoardData) renderUsMarketSummary(latestUsBoardData);
      // 미국 시장 요약 카드의 "코스피 야간선물" 칸 - hidden 상태여도 값은 항상 채워둬서
      // 세션이 전환되는 순간(applyHomeSummarySession) 바로 최신값이 보이게 한다.
      var nightItem = bySymbol.KOSPI200_NIGHT;
      var nightChartEl = dashboardSection.querySelector('[data-night-futures-chart]');
      renderHomeNightCard(nightItem);
      latestFuturesBySymbol = bySymbol;
      renderHomeUsPanels();
      if (isNightFuturesHoliday()) {
        setField('nightFutures', '휴장', 'home-neutral');
        // 휴장 문구는 값 칸에만 표시한다. 차트 빈 상태까지 "휴장"을
        // 반복하면 한 칸이 두 줄처럼 보인다.
        if (nightChartEl) { nightChartEl.hidden = true; nightChartEl.innerHTML = ''; }
      } else if (nightItem) {
        var nPrice = Number(nightItem.price);
        var nChange = Number(nightItem.change);
        var nRate = Number(nightItem.change_rate);
        var nTone = !isFinite(nChange) || nChange === 0 ? 'home-neutral' : nChange > 0 ? 'home-positive' : 'home-negative';
        // 등락폭·등락률은 독립 카드의 별도 줄(renderHomeNightCard)이 보여주므로 값 칸에는 현재가만 둔다.
        var nText = isFinite(nPrice) ? nPrice.toLocaleString('ko-KR', { maximumFractionDigits: 2 }) : '-';
        setField('nightFutures', nText, nTone);
        // 야간 차트에는 별도로 받은 실제 분봉만 사용한다. 마지막 세션은 장 종료 후에도
        // 남기고, 다음 18:00 세션의 첫 분봉이 도착하면 그때 새 세션으로 교체한다.
        if (nightChartEl) {
          nightChartEl.hidden = false;
          renderHomeIndexChart(nightChartEl, [], 'kospiNight', isFinite(nPrice) && isFinite(nChange) ? nPrice - nChange : null);
        }
      } else {
        setField('nightFutures', '데이터 확인 중', 'home-neutral');
        if (nightChartEl) { nightChartEl.hidden = true; nightChartEl.innerHTML = ''; }
      }
      var thirdCard = homeIndexCard('tertiary');
      if (thirdCard && session.market === 'us') {
        var third = usThirdIndexState(), thirdItem = bySymbol[third.key];
        var thirdPrice = thirdItem ? homeNum(thirdItem.price) : null;
        var thirdChange = thirdItem ? homeNum(thirdItem.change) : null;
        var thirdRate = thirdItem ? homeNum(thirdItem.change_rate) : null;
        var thirdTone = homeTone(thirdChange);
        // 같은 슬롯에서 다른 지수로 교체할 때 종전 시세·차트를 남겨 혼동시키지 않는다.
        if (thirdCard.getAttribute('data-home-index') !== third.key) {
          thirdCard.setAttribute('data-home-index', third.key);
          var oldChart = thirdCard.querySelector('[data-index-field="chart"]');
          if (oldChart) oldChart.innerHTML = '';
        }
        var thirdLabelEl = thirdCard.querySelector('[data-index-field="label"]');
        var thirdPriceEl = thirdCard.querySelector('[data-index-field="price"]');
        var thirdChangeEl = thirdCard.querySelector('[data-index-field="change"]');
        var thirdStatusEl = thirdCard.querySelector('[data-index-field="status"]');
        if (thirdLabelEl) thirdLabelEl.textContent = third.label;
        if (thirdPriceEl) { thirdPriceEl.textContent = thirdPrice == null ? '-' : thirdPrice.toLocaleString('ko-KR', {maximumFractionDigits: 2}); thirdPriceEl.className = thirdTone; }
        if (thirdChangeEl) { thirdChangeEl.textContent = thirdRate == null ? '-' : (thirdChange > 0 ? '▲' : thirdChange < 0 ? '▼' : '') + Math.abs(thirdRate).toFixed(2) + '%'; thirdChangeEl.className = thirdTone; }
        if (thirdStatusEl) {
          var thirdDelayed = !!(thirdItem && (thirdItem.stale || !homeFresh(thirdItem, 30)));
          if (third.etf) setHomeEquityStatus(thirdStatusEl, thirdItem);
          else {
            thirdStatusEl.removeAttribute('title');
            thirdStatusEl.textContent = !thirdItem ? '· 미수신'
              : thirdDelayed ? '· 시세 지연'
              : third.regular ? '· 현물 거래중'
              : usFuturesSessionOpen() ? '· 선물 거래시간' : '· 선물 마지막 값';
          }
        }
        renderHomeIndexChart(thirdCard.querySelector('[data-index-field="chart"]'),
          thirdItem && thirdItem.chart, third.key,
          thirdPrice != null && thirdChange != null ? thirdPrice - thirdChange : null);
      }
      session.keys.forEach(function (key, index) {
        var card = homeIndexCard(index === 0 ? 'primary' : 'secondary');
        var item = bySymbol[key];
        if (!card) return;
        var price = item ? homeNum(item.price) : null;
        var change = item ? homeNum(item.change) : null;
        var rate = item ? homeNum(item.change_rate) : null;
        var tone = homeTone(change);
        var priceEl = card.querySelector('[data-index-field="price"]');
        var changeEl = card.querySelector('[data-index-field="change"]');
        var statusEl = card.querySelector('[data-index-field="status"]');
        var chartEl = card.querySelector('[data-index-field="chart"]');
        if (priceEl) { priceEl.textContent = Number.isFinite(price) ? price.toLocaleString('ko-KR', { maximumFractionDigits: 2 }) : '-'; priceEl.className = tone; }
        if (changeEl) { changeEl.textContent = Number.isFinite(rate) ? (change > 0 ? '▲' : change < 0 ? '▼' : '') + Math.abs(rate).toFixed(2) + '%' : '-'; changeEl.className = tone; }
        if (statusEl && ['QQQ', 'SPY'].indexOf(key) >= 0) setHomeEquityStatus(statusEl, item);
        else if (statusEl) {
          statusEl.removeAttribute('title');
          statusEl.textContent = item ? '· ' + (item.status || session.statusLabel || '장중') : '· 데이터 지연';
        }
        renderHomeIndexChart(chartEl, item && item.chart, key, item && item.price != null && item.change != null ? Number(item.price) - Number(item.change) : null);
      });
    }

    var homeChartResizeTimer;
    window.addEventListener('resize', function () {
      clearTimeout(homeChartResizeTimer);
      homeChartResizeTimer = setTimeout(function () {
        if (latestHomeIndices && latestHomeIndices.length) renderHomeIndices(latestHomeIndices);
      }, 120);
    });

    var homeHistoryJobs = {};
    function loadHomeHistory(session) {
      var group = session.market === 'us' ? 'global' : 'domestic';
      if (homeHistoryJobs[group]) return;
      homeHistoryJobs[group] = loadHomeScript('https://goodbyestarwars.github.io/tistory-ticker/js/market-history.js?v=20261018-index-3y', 'MarketChartHistory')
        .then(function (history) { return history.load(group); })
        .then(function () { if (latestHomeIndices) renderHomeIndices(latestHomeIndices);
          renderHomeDayFutures(homeDayFutureQuote, false); })
        .catch(function () { /* 이력 로딩 실패 시 기존 최근 자료로 시세 화면을 유지한다. */ });
    }
    function loadHomeIndices() {
      var session = homeMarketSession();
      var wantsIndices = panelWants('market', 'index1', 'index2', 'index3');
      if (wantsIndices) loadHomeHistory(session);
      applyHomeMarketSession(session);
      if (session.market === 'domestic' && panelWants('day')) loadHomeDayFutures();
      if (session.closed || !wantsIndices) return;
      var request = window.QuickIndices && typeof window.QuickIndices.fetchFutures === 'function'
        ? window.QuickIndices.fetchFutures()
        : fetchHomeJson('https://goodbyestar.cloud/futures?symbols=KOSPI%2CKOSDAQ%2CNASDAQ_INDEX%2CSP500_INDEX%2CNASDAQ100%2CSP500%2CDOW%2CKOSPI200_DAY%2CKOSPI200_NIGHT%2CVIX%2CWTI%2CGOLD%2CUSDKRW%2CUS10Y%2CBTC%2CSOX%2CQQQ%2CSPY%2CSOXX%2CDIA%2CIWM%2CSCHD%2CTLT%2CGLD&stored_only=true', 12000)
          .then(function (data) { return data && data.data ? data.data : []; });
      request.then(renderHomeIndices).catch(function () {
        ['primary', 'secondary'].forEach(function (slot) {
          var card = homeIndexCard(slot);
          if (!card) return;
          var status = card.querySelector('[data-index-field="status"]');
          if (status) status.textContent = '· 시세 지연';
        });
      });
    }

    loadHomeIndices();
    loadHomeSessionCharts();
    loadHomeIndexBreadth();
    loadOtherTickerVolume();
    setInterval(function () {
      if (document.hidden) return;
      loadHomeIndices();
      loadHomeSessionCharts();
      loadHomeIndexBreadth();
      loadOtherTickerVolume();
    }, 60 * 1000);


    // 관심종목 공시 레일은 경제 뉴스 패널의 맨 위에 표시한다.
    var homeMarketBoard = dashboardSection.querySelector('#homeMarketBoard');
    var homeDisclosureSection = homeMarketBoard && homeMarketBoard.querySelector('[data-home-disclosure-section]');
    var homeDisclosureSlot = dashboardSection.querySelector('[data-home-disclosure-slot]');
    if (homeDisclosureSection && homeDisclosureSlot) homeDisclosureSlot.appendChild(homeDisclosureSection);
    var latestHomeIndices = [];
    var latestUsBoardData = null;
    var weeklyReportModule = null;
    var weekendReportWindow = isWeekendReportWindow();
    function syncMarketSwitch() {
      var selected = window.HomeMarketSelection.get();
      decoratePanelLinks();
      dashboardSection.querySelectorAll('[data-home-market-switch]').forEach(function (button) {
        var active = button.getAttribute('data-home-market-switch') === selected;
        button.classList.toggle('is-active', active);
        button.setAttribute('aria-selected', active ? 'true' : 'false');
      });
    }
    var worldButton = dashboardSection.querySelector('[data-world-markets-open]');
    if (worldButton) {
      worldButton.addEventListener('click', function () { openWorldMarkets(worldButton); });
      ['pointerenter', 'touchstart', 'focus'].forEach(function (name) {
        worldButton.addEventListener(name, function () { warmWorldMarkets(true); }, {passive: true, once: true});
      });
      (window.requestIdleCallback || function (fn) { return setTimeout(fn, 2500); })(function () { warmWorldMarkets(false); }, {timeout: 4000});
    }
    dashboardSection.querySelectorAll('[data-home-market-switch]').forEach(function (button) {
      button.addEventListener('click', function () {
        var market = button.getAttribute('data-home-market-switch');
        try {
          window.HomeMarketSelection.set(market);
        } catch (error) {
          // 일부 구형 WebView에서 CustomEvent가 실패해도 set()은 선택값을
          // 먼저 저장하므로, 아래에서 화면을 직접 동기화할 수 있다.
        }
        syncMarketSwitch();
        applyHomeMarketSession(homeMarketSession());
      });
    });
    syncMarketSwitch();
    window.addEventListener('home-market-change', function () {
      syncMarketSwitch();
      // 휴장 탭은 시세 API 응답을 기다리지 않고 준비된 휴장 지면을 즉시 연다.
      // 이후 아래의 공통 시장 변경 핸들러가 데이터 로더를 갱신한다.
      applyHomeMarketSession(homeMarketSession());
      if (weeklyReportModule && weeklyReportModule.init) weeklyReportModule.init();
    });
    // 대시보드는 피드 최상단(첫 공지/글 카드 바로 앞)에 넣는다. 예전엔 이제 제거된
    // #investor-trend-widget mount를 기준점으로 썼는데, 그 mount가 없어도 위치가
    // 유지되도록 첫 카드를 기준점으로 폴백한다.
    var dashboardAnchor = investorMount || feed.querySelector('.notice-card, .post-card');
    if (dashboardAnchor) feed.insertBefore(dashboardSection, dashboardAnchor);
    else feed.appendChild(dashboardSection);
    if (investorMount) investorMount.remove();
    if (rankMount) rankMount.remove();
    var oldSidebar = document.querySelector('.sidebar-right');
    if (oldSidebar) oldSidebar.hidden = true;

    // 환율을 포함한 시장 온도는 현재값이 핵심이다. 예전 캐시를 먼저 그리면
    // 제공처가 바뀌거나 서버가 복구된 뒤에도 오래된 환율이 화면에 남을 수 있다.
    // 키를 올려 기존 값을 폐기하고, 최신 응답을 받은 뒤에만 정상값을 그린다.
    var marketTempCacheKey = 'home_market_temp_vm_v3';
    var marketSectorCacheKey = 'home_market_sectors_v2_familiar';
    var cachedMarketTemp = readHomeDataCache(marketTempCacheKey, 2 * 60 * 1000);
    var cachedMarketSectors = readHomeDataCache(marketSectorCacheKey, 5 * 60 * 1000);
    var summarySessionKey = '';
    var loadHomeUsSummary;
    var loadHomeDomesticSummary;
    var loadHomeInvestorTrend;

    function loadSummaryForSession(session) {
      if (session && session.closed) {
        applyHomeMarketSession(session);
        summarySessionKey = '';
        return;
      }
      var isUs = !!session && session.market === 'us';
      var nextKey = (session.keys || []).join('|');
      summarySessionKey = nextKey;
      applyHomeSummarySession(session);
      if (isUs) {
        loadHomeUsSummary();
      } else {
        loadHomeDomesticSummary();
      }
    }

    // Use the same VM score100/components as the market page. The GAS temperature
    // model has different inputs and must not silently replace this score.
    if (panelWants('market', 'summary')) fetchHomeJson(MARKET_TEMP_VM_URL, 12000)
      .then(function (body) { return body && body.data ? body.data : body; })
      .then(function (market) {
        if (!market || typeof market.score100 !== 'number' || !isFinite(market.score100)) throw new Error('market score unavailable');
        writeHomeDataCache(marketTempCacheKey, market);
        if (homeMarketSession().market === 'us') renderMarketExchange(market);
        else renderMarketTemperature(market);
      })
      .catch(function () {
        // 네트워크가 실패한 경우에만 2분 이내의 캐시를 비상 표시로 사용한다.
        // 정상 경로에서는 반드시 이번 요청의 최신 응답을 먼저 그린다.
        if (cachedMarketTemp) {
          if (homeMarketSession().market === 'us') renderMarketExchange(cachedMarketTemp);
          else renderMarketTemperature(cachedMarketTemp);
        } else if (homeMarketSession().market !== 'us') {
          if (!homeVmScoreText) setField('temperature', '일시 지연', 'home-neutral');
          setField('direction', '데이터 확인 중', 'home-neutral');
          setField('exchange', '일시 지연', 'home-neutral');
        }
      });

    // 시총 버블은 전 종목·업종을 여러 배치로 묶어 만드는 느린 응답이다.
    // 첫 페인트와 수급/패턴/랭킹 렌더를 막지 않고, 브라우저가 유휴 상태가 된 뒤
    // 업종 요약만 채운다. 이전 정상 응답은 위에서 즉시 재사용한다.
    var loadHomeSectors = function () {
      if (!panelWants('market', 'summary')) return;
      // 2026-08-05: 12000 -> 20000(위 marketTemp 호출과 동일한 이유 - 유휴시간에 실행돼
      // 첫 페인트를 막지는 않지만, 너무 짧으면 "주도 업종"/"주의 업종"도 같이 일시 지연으로 뜬다).
      fetchHomeJson(GAS_TICKER_URL + '?bubble=1', 20000)
        .then(function (bubble) {
          writeHomeDataCache(marketSectorCacheKey, bubble);
          renderMarketSectors(bubble);
        })
        .catch(function () {
          if (!cachedMarketSectors) {
            var lists = dashboardSection.querySelectorAll('[data-home-kr-rotation] .hus-rot-list');
            lists.forEach(function (list) { list.innerHTML = '<li class="ui-kpi-empty">업종 수신 지연</li>'; });
          }
      });
    };

    loadHomeUsSummary = function () {
      loadHomeUsIndexBreadth();
      (window.HomeMarketBoard
        ? window.HomeMarketBoard.fetch('us')
        : fetchHomeJson('https://goodbyestar.cloud/market-board?market=us&limit=40', 12000))
        .then(renderUsMarketSummary)
        .catch(function () {
          setField('temperature', '데이터 확인 중', 'home-neutral');
          setField('leaders', '데이터 확인 중', 'home-neutral');
          setField('cautions', '데이터 확인 중', 'home-neutral');
        });
    };

    loadHomeDomesticSummary = function () {
      if (cachedMarketSectors) renderMarketSectors(cachedMarketSectors);
      // 지연 콜백에만 의존하면 모바일 WebView가 계속 미루면서 주도/주의 업종이
      // 비어 보일 수 있다. fetch 자체는 비동기이므로 즉시 시작해 첫 화면을 막지 않는다.
      // 업종 응답은 느릴 수 있지만, 지연 콜백에 넣으면 모바일 WebView에서
      // 조회가 뒤로 밀려 "주도/주의 업종"이 계속 비어 보인다. 캐시를 먼저
      // 그린 뒤 최신 응답 요청을 즉시 병행한다.
      loadHomeSectors();
      loadHomeInvestorTrend();
      loadHomeLiquidity();
    };

    // 증시 수급 추이: 일별 자료라 10분 안에는 다시 묻지 않는다. 실패 시 이전 화면을 지우지 않는다.
    var homeLiquidityLastAttempt = 0, homeLiquidityLoading = false;
    function loadHomeLiquidity() {
      if (!panelWants('liquidity')) return;
      var host = dashboardSection.querySelector('[data-home-liquidity-body]');
      if (!host || homeLiquidityLoading || homeMarketSession().market !== 'domestic') return;
      if (Date.now() - homeLiquidityLastAttempt < 10 * 60 * 1000) return;
      homeLiquidityLastAttempt = Date.now();
      homeLiquidityLoading = true;
      Promise.all([loadHomeScript(HOME_INVESTOR_FLOW_SCRIPT_URL, 'InvestorFlow'),
        fetchHomeJson('https://goodbyestar.cloud/domestic-market-indicators', 20000)]).then(function (results) {
        var env = results[1];
        if (!env || !env.data || typeof window.InvestorFlow.homeLiquidity !== 'function') throw new Error('수급 추이 자료 없음');
        var detailOptions = window.NineAccess && !window.NineAccess.allowsScreen('indicators')
          ? { detailUrl: 'https://freesis.kofia.or.kr/stat/FreeSIS.do?parentDivId=MSIS10000000000000&serviceId=STATSCU0100000060' }
          : undefined;
        host.innerHTML = window.InvestorFlow.homeLiquidity(env.data, detailOptions);
      }).catch(function (error) {
        console.warn('증시 수급 추이 불러오기 실패', error);
        if (host.querySelector('.hlq-balances')) return;
        host.innerHTML = '<div class="hmb-investor-spark-empty">수급 추이를 불러오지 못했습니다. 잠시 후 다시 시도합니다.</div>';
        homeLiquidityLastAttempt = Date.now() - 9 * 60 * 1000;
      }).then(function () { homeLiquidityLoading = false; });
    }

    function investorAmountText(value) {
      if (value == null || value === '') return '-';
      var n = Number(value);
      if (!isFinite(n)) return '-';
      if (n === 0) return '0억';
      var sign = n < 0 ? '-' : '+';
      var abs = Math.abs(n);
      if (abs >= 10000) return sign + (abs / 10000).toFixed(1).replace(/\.0$/, '') + '조';
      return sign + Math.round(abs).toLocaleString('ko-KR') + '억';
    }

    // 홈은 당일 누적 관측값만 사용한다. 원본 일별 누적 차트/장중 렌더러는 별도 계약으로 보존.
    var homeInvestorMiniHistory = null;
    var homeInvestorMiniLastAttempt = 0;
    var homeInvestorMiniInterval = 5 * 60 * 1000;
    var homeInvestorMode = 'area';  // 2026-10-16 사용자 요청: 면적/막대 전환 지표의 기본값은 면적
    var homeInvestorActor = 'compare'; // 외국인·기관·비교, 기본 비교
    var homeInvestorResults = null;
    var homeInvestorLoading = false;

    function investorTimeText(value) {
      var date = new Date(value);
      return value && isFinite(date.getTime()) ? date.toLocaleTimeString('ko-KR', {
        timeZone: 'Asia/Seoul', hour: '2-digit', minute: '2-digit', hour12: false
      }) : '-';
    }

    function investorSparkline(result, mode, marketKey, actor) {
      actor = actor || 'compare';
      var rows = (result.rows || []).filter(function (r) {
        return Number.isInteger(r.slot) && r.slot >= 0 && r.slot < 14
          && (r.frgn != null && isFinite(Number(r.frgn)) || r.orgn != null && isFinite(Number(r.orgn)));
      }).slice().sort(function (a, b) { return a.slot - b.slot; });
      if (!rows.length) return '<div class="hmb-investor-spark-empty">장중 기록 수집 전</div>';
      var foreigners = actor === 'institution' ? [] : rows.filter(function (r) { return r.frgn != null && isFinite(Number(r.frgn)); });
      var institutions = actor === 'foreign' ? [] : rows.filter(function (r) { return r.orgn != null && isFinite(Number(r.orgn)); });
      if (!foreigners.length && !institutions.length) return '<div class="hmb-investor-spark-empty">선택한 투자자 관측값 없음</div>';
      var extremaField = actor === 'institution' ? 'orgn' : 'frgn';
      var extremaRows = actor === 'institution' ? institutions : foreigners;
      var extremaLabel = actor === 'institution' ? '기관' : '외국인';
      var nums = [0].concat(foreigners.map(function (r) { return Number(r.frgn); }))
        .concat(institutions.map(function (r) { return Number(r.orgn); }));
      var min = Math.min.apply(Math, nums), max = Math.max.apply(Math, nums);
      if (min === max) { min -= 1; max += 1; }
      function y(value) { return 78 - (value - min) / (max - min) * 66; }
      function x(slot) { return 4 + slot * 92 / 13; }
      var zero = y(0), marks = '', id = 'home-investor-' + marketKey;
      var foreignMax = extremaRows.length ? extremaRows.reduce(function(a,b){ return Number(b[extremaField]) > Number(a[extremaField]) ? b : a; }) : null;
      var foreignMin = extremaRows.length ? extremaRows.reduce(function(a,b){ return Number(b[extremaField]) < Number(a[extremaField]) ? b : a; }) : null;
      if (mode === 'area') {
        marks = '<defs><clipPath id="' + id + '-positive"><rect x="0" y="0" width="100" height="' + zero + '"/></clipPath>'
          + '<clipPath id="' + id + '-negative"><rect x="0" y="' + zero + '" width="100" height="' + (90 - zero) + '"/></clipPath></defs>';
      }
      [['frgn',foreigners,false],['orgn',institutions,true]].forEach(function (series) {
        var field = series[0], valid = series[1], institution = series[2];
        if (mode === 'bar') {
          valid.forEach(function (r) {
            var v = Number(r[field]), side = v > 0 ? 'buy' : v < 0 ? 'sell' : 'flat';
            var minute = 540 + r.slot * 30, label = Math.floor(minute / 60) + ':' + String(minute % 60).padStart(2, '0');
            marks += '<rect x="' + (x(r.slot) + (institution ? 0.3 : -2.4)).toFixed(2) + '" y="' + (v === 0 ? zero - .3 : Math.min(zero, y(v))) + '" width="2.3" height="' + Math.max(.6, Math.abs(y(v) - zero)) + '" rx=".3" class="hmb-investor-' + side + (institution ? ' hmb-investor-institution' : '') + '"><title>'
              + (institution ? '기관' : '외국인') + ' ' + label + ' · ' + investorAmountText(v) + '</title></rect>';
          });
          return;
        }
        var groups = [];
        valid.forEach(function (r) {
          var last = groups[groups.length-1];
          if (!last || r.slot !== last[last.length-1].slot + 1) { last=[];groups.push(last); }
          last.push(r);
        });
        groups.forEach(function (group) {
          if (group.length < 2) return;
          var pts=group.map(function(r){return x(r.slot).toFixed(2)+','+y(Number(r[field])).toFixed(2);}).join(' ');
          if (!institution || actor === 'institution') {
            var area=x(group[0].slot)+','+zero+' '+pts+' '+x(group[group.length-1].slot)+','+zero;
            ['positive','negative'].forEach(function(side,index){
              marks+='<g clip-path="url(#'+id+'-'+side+')" class="hmb-investor-'+(index?'sell':'buy')+'">'
                +'<polygon points="'+area+'" class="hmb-investor-area"/>'
                +'<polyline points="'+pts+'" class="hmb-investor-line" vector-effect="non-scaling-stroke"/></g>';
            });
          } else {
            ['positive','negative'].forEach(function(side,index){
              marks+='<g clip-path="url(#'+id+'-'+side+')" class="hmb-investor-'+(index?'sell':'buy')+'">'
                +'<polyline points="'+pts+'" class="hmb-investor-line hmb-investor-institution" vector-effect="non-scaling-stroke"/></g>';
            });
          }
        });
      });
      var hover = [];
      rows.forEach(function(r){
        var minute=540+r.slot*30,label=Math.floor(minute/60)+':'+String(minute%60).padStart(2,'0');
        (actor === 'foreign' ? ['frgn'] : actor === 'institution' ? ['orgn'] : ['frgn','orgn']).forEach(function(field){
          if(r[field]==null||!isFinite(Number(r[field])))return;
          hover.push([x(r.slot),y(Number(r[field]))/90*100,
            label+' KST 구간 · '+(field==='frgn'?'외국인':'기관')+' 누적 '+investorAmountText(r[field])+'\n수집 '+investorTimeText(r.asOf)]);
        });
      });
      var extrema = foreignMax && foreignMin ?
        '<div class="hmb-investor-extrema"><span>'+extremaLabel+' 고점 <b>'+investorAmountText(foreignMax[extremaField])+'</b></span>'
          +'<span>저점 <b>'+investorAmountText(foreignMin[extremaField])+'</b></span></div>' : '';
      // 기존 외국인 고점·저점 위치 마커는 같은 70px 차트 내부에 그대로 둔다.
      function extremePoint(row, name) {
        return row ? '<span class="hmb-investor-point is-'+name+'" style="left:'+x(row.slot).toFixed(2)+'%;top:'+(y(Number(row[extremaField]))/90*100).toFixed(2)+'%" aria-hidden="true"></span>' : '';
      }
      var points = extremePoint(foreignMax,'high') + (foreignMin && foreignMax && Number(foreignMin[extremaField]) !== Number(foreignMax[extremaField]) ? extremePoint(foreignMin,'low') : '');
      return '<div class="hmb-investor-spark-wrap" data-hover-points="'+homeHoverAttr(hover)+'"><svg class="hmb-investor-spark" viewBox="0 0 100 90" preserveAspectRatio="none" role="img" aria-label="30분 누적 순매수 · '+(actor === 'foreign' ? '외국인' : actor === 'institution' ? '기관' : '외국인 실선·기관 점선')+' · 확보 '+rows.length+'개">'
        +'<line x1="1" y1="'+zero+'" x2="99" y2="'+zero+'" class="hmb-investor-zero" vector-effect="non-scaling-stroke"/>'
        +marks+'</svg>'+points+'</div>'
        +'<div class="hmb-investor-axis"><span>09:00</span><span>12:00</span><span>15:30</span></div>'+extrema;
    }

    function renderHomeInvestorMiniHistory(history, isCached) {
      var host = dashboardSection.querySelector('[data-home-investor-trend]');
      var body = host && host.querySelector('.hmb-investor-trend-body');
      var shared = window.InvestorFlow;
      if (!body || !shared || typeof shared.miniBars !== 'function') return;
      var now = new Date(), kst = new Date(now.getTime() + 9*60*60*1000);
      var today = kst.toISOString().slice(0,10), minute = kst.getUTCHours()*60 + kst.getUTCMinutes();
      var session = homeMarketSession();
      var active = session.market === 'domestic' && !session.closed && minute >= 540 && minute <= 930;
      var maxAbs = 1;
      history.forEach(function (response) {
        var d = response && (response.data || response) || {}, rs = shared.intradayRows(d.rows,d.date);
        var last = rs[rs.length-1];
        if (last) ['frgn','orgn','ind'].forEach(function (key) {
          if (last[key] != null && last[key] !== '' && isFinite(Number(last[key]))) maxAbs = Math.max(maxAbs,Math.abs(Number(last[key])));
        });
      });
      body.innerHTML = ['kospi', 'kosdaq'].map(function (market, index) {
        var response = history[index] || {}, result = response.data || response;
        var rows = shared.intradayRows(result.rows, result.date), label = market.toUpperCase();
        var last = rows.length ? rows[rows.length-1] : null;
        var caption = rows.length ? result.date + ' · 관측 ' + investorTimeText(last.asOf) + ' KST' : '장중 저장 관측값 없음';
        if (rows.length) {
          var delayed = active && (result.date !== today || now.getTime() - Date.parse(last.asOf) > 10*60*1000);
          caption += ' · ' + (isCached || response._homeCached ? '조회 지연 · 저장값' : delayed ? '관측 지연 · 저장값' : active && result.date === today ? '장중 잠정' : '마지막 저장 관측값');
          caption += ' · ' + rows.length + '/14슬롯';
        }
        return '<div class="hmb-investor-row hmb-investor-mini-row"><div class="hmb-investor-row-top"><strong>' + label + '</strong></div>'
          + shared.miniBars(rows, {date:result.date, market:label, maxAbs:maxAbs})
          + '<div class="hmb-investor-asof">' + homeNote(rows.length ? '관측 ' + investorTimeText(last.asOf) + (/지연/.test(caption) ? ' · 지연' : '') : caption,
            caption + ' · 당일 누적 · 마지막 관측 · 억원') + '</div></div>';
      }).join('');
    }

    function renderHomeInvestorTrend(results) {
      homeInvestorResults = results;
      var host = dashboardSection.querySelector('[data-home-investor-trend]');
      if (!host) return;
      var body = host.querySelector('.hmb-investor-trend-body');
      if (!body) return;
      var markets = [
        { key: 'kospi', label: 'KOSPI' },
        { key: 'kosdaq', label: 'KOSDAQ' }
      ];
      var html = markets.map(function (market, index) {
        var result = results[index] && results[index].data ? results[index].data : (results[index] || {});
        var rows = Array.isArray(result.rows) ? result.rows : [];
        var lastRow = rows.length ? rows[rows.length - 1] : null;
        var foreign = lastRow && lastRow.frgn != null ? Number(lastRow.frgn) : result.latest;
        var institution = lastRow && lastRow.orgn != null ? Number(lastRow.orgn) : null;
        return '<div class="hmb-investor-row">'
          + '<div class="hmb-investor-row-top"><strong>' + market.label + '</strong>'
          + '<span class="hmb-investor-amounts">'
          + '<span class="' + (homeInvestorActor === 'institution' ? 'is-unselected' : '') + '" title="외국인 누적 순매수"><small class="hmb-investor-actor-name is-foreign">외국인</small><b class="' + homeTone(foreign) + '">' + investorAmountText(foreign) + '</b></span>'
          + '<span class="' + (homeInvestorActor === 'foreign' ? 'is-unselected' : '') + '" title="기관 누적 순매수"><small class="hmb-investor-actor-name is-institution">기관</small><b class="' + homeTone(institution) + '">' + investorAmountText(institution) + '</b></span></span></div>'
          + investorSparkline(result, homeInvestorMode, market.key, homeInvestorActor)
          + '<div class="hmb-investor-asof">' + String(result.date || '').replace(/[^0-9-]/g, '') + ' · '
          + (rows.length ? '관측 ' + investorTimeText(result.asOf) + ' · ' + rows.length + '/14개' : '일별 최근값 · 장중 기록 없음') + '</div>'
          + '</div>';
      }).join('');
      body.innerHTML = html || '<span class="hmb-investor-loading">데이터 확인 중</span>';
    }

    var investorHost = dashboardSection.querySelector('[data-home-investor-trend]');
    if (investorHost) investorHost.addEventListener('click', function (event) {
      var actorButton = event.target.closest('[data-investor-actor]');
      if (actorButton) {
        var nextActor = actorButton.getAttribute('data-investor-actor');
        if (['foreign', 'institution', 'compare'].indexOf(nextActor) < 0) return;
        homeInvestorActor = nextActor;
        investorHost.querySelectorAll('[data-investor-actor]').forEach(function (button) {
          button.setAttribute('aria-pressed', String(button.getAttribute('data-investor-actor') === nextActor));
        });
        if (homeInvestorResults) renderHomeInvestorTrend(homeInvestorResults);
        return;
      }
      var modeButton = event.target.closest('[data-investor-mode-select]');
      if (!modeButton) return;
      var selectedMode = modeButton.getAttribute('data-investor-mode-select');
      if (selectedMode !== 'area' && selectedMode !== 'bar') return;
      homeInvestorMode = selectedMode;
      investorHost.querySelectorAll('[data-investor-mode-select]').forEach(function (button) {
        button.setAttribute('aria-pressed', String(button.getAttribute('data-investor-mode-select') === selectedMode));
      });
      if (homeInvestorResults) renderHomeInvestorTrend(homeInvestorResults);
    });

    loadHomeInvestorTrend = function () {
      var host = dashboardSection.querySelector('[data-home-investor-trend]');
      if (!host || host.hidden || homeInvestorLoading || homeMarketSession().market !== 'domestic') return;
      if (Date.now() - homeInvestorMiniLastAttempt < homeInvestorMiniInterval) return;
      homeInvestorMiniLastAttempt = Date.now();
      homeInvestorLoading = true;
      var body = host.querySelector('.hmb-investor-trend-body');
      loadHomeScript(HOME_INVESTOR_FLOW_SCRIPT_URL, 'InvestorFlow').then(function () {
        if (typeof window.InvestorFlow.miniBars !== 'function') throw new Error('장중 공통 모듈 대기');
        if (!homeInvestorMiniHistory) {
          var cached = readHomeDataCache('home-investor-mini-intraday-v2', 7 * 24 * 60 * 60 * 1000);
          if (Array.isArray(cached) && cached.length === 2) homeInvestorMiniHistory = cached;
        }
        if (homeInvestorMiniHistory) renderHomeInvestorMiniHistory(homeInvestorMiniHistory, true);
        // Market failures are independent: retain only that market's last valid dated observations.
        return Promise.all(['kospi','kosdaq'].map(function (market,index) {
          return fetchHomeJson('https://goodbyestar.cloud/investor-trend?period=intraday&market=' + market, 12000)
            .then(function (response) {
              var d = response && response.data;
              if (!response || response.success !== true || !d || d.period !== 'intraday' || d.market !== market || !Array.isArray(d.rows)) throw new Error('장중 응답 오류');
              var rows = window.InvestorFlow.intradayRows(d.rows,d.date);
              if (!rows.length) throw new Error('저장 관측값 없음');
              return response;
            }).catch(function () {
              var old = homeInvestorMiniHistory && homeInvestorMiniHistory[index];
              return old ? Object.assign({},old,{_homeCached:true}) : {data:{period:'intraday',market:market,rows:[]}};
            });
        }));
      }).then(function (results) {
        homeInvestorMiniHistory = results;
        writeHomeDataCache('home-investor-mini-intraday-v2', results);
        renderHomeInvestorMiniHistory(results, false);
      }).catch(function () {
        if (body) body.innerHTML = '<span class="hmb-investor-loading">장중 수급 표시 모듈 확인 필요</span>';
      }).then(function () { homeInvestorLoading = false; });
    };

    loadSummaryForSession(homeMarketSession());
    window.addEventListener('home-market-change', function () {
      // 탭 상태만 바꾸면 직전 시장의 지수 카드가 화면에 남는다. 시장을
      // 전환하는 순간 카드의 라벨·값·차트를 함께 초기화하고 다시 조회한다.
      loadHomeIndices();
      loadHomeSessionCharts();
      loadHomeIndexBreadth();
      loadSummaryForSession(homeMarketSession());
    });
    setInterval(function () {
      if (document.hidden) return;
      var session = homeMarketSession();
      var wasClosed = dashboardSection.classList.contains('is-market-closed');
      // 금요일에 홈을 열어 둔 채 토요일로 넘어가도 주말 휴장 지면으로 전환한다.
      // 반대로 월요일이 되면 자동 시장 선택을 다시 적용한다.
      if (session.closed || wasClosed) {
        if (session.closed !== wasClosed) {
          syncMarketSwitch();
          loadHomeIndices();
          loadHomeIndexBreadth();
          loadSummaryForSession(session);
        }
        return;
      }
      var nextKey = (session.keys || []).join('|');
      if (nextKey !== summarySessionKey) loadSummaryForSession(session);
      else if (session.market !== 'us') { loadHomeInvestorTrend(); loadHomeLiquidity(); }
    }, 60 * 1000);

    function calendarMeta(rawTitle) {
      var segments = String(rawTitle || '').split('|').map(function (item) { return item.trim(); });
      var head = segments[0] || '(제목 없음)';
      var category = segments[1] || '';
      var stock = head.match(/^\$(\S+)\s*(.*)$/);
      var flag = !stock && head.match(/^(\p{Regional_Indicator}{2})\s*(.*)$/u);
      return {
        title: stock ? ((stock[1] ? stock[1] + ' ' : '') + stock[2]).trim() : flag ? flag[2].trim() : head,
        category: category || (stock ? '종목' : flag ? flag[1] : '증시')
      };
    }

    function eventDate(event) {
      var value = event.start.indexOf('T') === -1 ? event.start + 'T00:00:00+09:00' : event.start;
      return new Date(value);
    }

    function homeKstParts(value) {
      return new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit',
        hour: '2-digit', minute: '2-digit', hour12: false, hourCycle: 'h23'
      }).formatToParts(value || new Date()).reduce(function (result, part) {
        result[part.type] = part.value;
        return result;
      }, {});
    }

    function homeKstDayStart(value) {
      var parts = homeKstParts(value);
      return new Date(Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day)) - 9 * 60 * 60 * 1000);
    }

    function scheduleTime(event, includeDate) {
      var allDay = event.start.indexOf('T') === -1;
      var date = eventDate(event);
      var parts = homeKstParts(date);
      var dateLabel = Number(parts.month) + '.' + Number(parts.day) + '.';
      var usDate = String(event.us_date || '').slice(0, 10);
      var timeLabel = usDate
        ? '미국 ' + Number(usDate.slice(5, 7)) + '/' + Number(usDate.slice(8, 10))
          + (event.us_session ? ' · ' + event.us_session : '')
        : allDay ? '종일' : parts.hour + ':' + parts.minute;
      return includeDate ? dateLabel + ' ' + timeLabel : timeLabel;
    }

    function calendarMarketPriority(event) {
      var market = String(event && event.market || '').toLowerCase();
      if (market === 'domestic' || market === 'kr' || market === 'korea') return 0;
      if (market === 'us' || market === 'usa' || market === 'foreign') return 1;
      var source = String(event && (event.source || event.provider || '') || '');
      var title = String(event && event.title || '').trim();
      if (/dart|국내|한국|kospi|kosdaq/i.test(source + ' ' + title)) return 0;
      if (/finnhub|미국|nasdaq|nyse|s&p/i.test(source + ' ' + title)) return 1;
      if (/^\$/.test(title) || /^\p{Regional_Indicator}{2}/u.test(title)) return 1;
      return 0;
    }

    function compareCalendarEvents(a, b) {
      var dayOrder = String(a && a.start || '').slice(0, 10).localeCompare(String(b && b.start || '').slice(0, 10));
      if (dayOrder) return dayOrder;
      var marketOrder = calendarMarketPriority(a) - calendarMarketPriority(b);
      if (marketOrder) return marketOrder;
      return eventDate(a) - eventDate(b);
    }

    function nearestEvents(events) {
      var todayStart = homeKstDayStart(new Date());
      var tomorrow = new Date(todayStart.getTime() + 24 * 60 * 60 * 1000);
      var upcoming = (events || []).filter(function (event) { return eventDate(event) >= todayStart; })
        .sort(compareCalendarEvents);
      var todayItems = upcoming.filter(function (event) { return eventDate(event) < tomorrow; });
      if (todayItems.length) return { items: todayItems.slice(0, 4), includeDate: false, label: '오늘 일정' };
      if (!upcoming.length) return { items: [], includeDate: true, label: '오늘 또는 가장 가까운 일정' };
      var nearest = eventDate(upcoming[0]).toLocaleDateString('en-CA', { timeZone: 'Asia/Seoul' });
      return {
        items: upcoming.filter(function (event) {
          return eventDate(event).toLocaleDateString('en-CA', { timeZone: 'Asia/Seoul' }) === nearest;
        }).slice(0, 4),
        includeDate: true,
        label: '가장 가까운 일정'
      };
    }

    function renderSchedule(result) {
      var list = document.getElementById('homeScheduleList');
      var label = document.getElementById('homeScheduleLabel');
      if (!list) return;
      if (label) label.textContent = result.label;
      if (!result.items.length) {
        list.innerHTML = '<p class="home-card-state">오늘 예정된 주요 일정이 없습니다.</p>';
        return;
      }
      list.innerHTML = result.items.map(function (event) {
        var meta = calendarMeta(event.title);
        return '<a class="home-schedule-row" href="' + escapeHomeHtml(window.NineUI.safeUrl(event.link) || '/page/stock-calendar') + '" target="_blank" rel="noopener">'
          + '<time>' + scheduleTime(event, result.includeDate) + '</time>'
          + '<span class="home-schedule-content">'
          + '<span class="home-schedule-category">' + escapeHomeHtml(meta.category) + '</span>'
          + '<span class="home-schedule-title">' + escapeHomeHtml(meta.title) + '</span></span></a>';
      }).join('');
    }

    // 일정은 즉시 의사결정에 필요한 시세보다 우선순위가 낮다. 홈의 API·WebSocket
    // 연결이 자리 잡은 뒤 불러와 첫 화면에서 15초짜리 캘린더 요청이 경쟁하지 않게 한다.
    if (!selectedPanel) window.setTimeout(function () {
      loadHomeScript(CALENDAR_SCRIPT_URL, 'StockCalendar')
        .then(function (calendar) {
          if (!calendar || !calendar.fetchEvents) throw new Error('캘린더 모듈 없음');
          var today = homeKstParts(new Date());
          return calendar.fetchEvents(Number(today.year), Number(today.month) - 1)
            .then(function (events) {
              var current = nearestEvents(events);
              if (current.items.length) return current;
              return calendar.fetchEvents(Number(today.year), Number(today.month)).then(nearestEvents);
            });
        })
        .then(renderSchedule)
        .catch(function () {
          var list = document.getElementById('homeScheduleList');
          if (list) list.innerHTML = '<p class="home-card-state">일정을 불러오지 못했습니다.</p>';
        });
    }, 2000);

    /* 최신 브리핑 8건: 제목 위, 큰 흰색 카드를 좌우로 넘기는 캐러셀. */
    var allCards = Array.prototype.slice.call(feed.querySelectorAll(':scope > .post-card:not(.notice-card)'));
    var marketCards = allCards.filter(function (card) { return card.getAttribute('data-cat') === '마켓 브리핑'; });
    var selectedCards = (marketCards.length ? marketCards : allCards).slice(0, 8);
    allCards.forEach(function (card) {
      if (selectedCards.indexOf(card) === -1) card.remove();
    });
    feed.querySelectorAll(':scope > .notice-card').forEach(function (card) { card.remove(); });

    var briefing = null;
    if (selectedCards.length) {
      // 빌더는 js/home-editorial.js(비동기 로드). 자리를 먼저 잡고, 카드는 숨긴 보관함에 옮겨 둔 뒤 준비되면 채운다.
      briefing = document.createElement('section');
      briefing.className = 'home-briefing-section';
      var briefingHold = document.createElement('div');
      briefingHold.hidden = true;
      selectedCards.forEach(function (card) { briefingHold.appendChild(card); });
      briefing.appendChild(briefingHold);
      feed.appendChild(briefing);
      (window.NineHomeEditorialReady || Promise.resolve(window.NineHomeBriefing)).then(function (shared) {
        if (!shared) { briefingHold.hidden = false; return; }
        shared.build(selectedCards, briefing);
        shared.initCarousel(briefing);
      });
    } else {
      briefing = document.createElement('section');
      briefing.className = 'home-briefing-section';
      briefing.innerHTML = '<div class="home-section-heading"><div><strong>' + window.NineUI.icon('news', 'briefing-title-icon') + ' 시장 이야기</strong>'
        + '<span>투자 판단에 필요한 핵심 해석</span></div></div>'
        + '<div class="home-card-state">최신 시장 이야기를 확인하는 중입니다.</div>'
        + '<a class="home-briefing-more" href="/page/story?view=briefing"><span>브리핑 아카이브</span><strong>시장 이야기</strong><i aria-hidden="true">→</i></a>';
      feed.appendChild(briefing);
    }

    var pagination = feed.querySelector(':scope > .pagination');
    if (pagination) pagination.remove();

    // 2026-10-18 사용자 요청("휴장에는 마켓브리핑이 없는데 추가"): 마켓 브리핑 섹션은 위젯 모듈이 .home-widget-grid 안으로 옮기는데,
    // 휴장 화면은 그 그리드를 통째로 숨겨서 브리핑도 같이 사라졌다. 휴장(dashboardSection.is-market-closed)이면 주간 리포트 바로 아래로
    // 꺼내 보이고, 장이 열리면 원래 자리(표시해 둔 주석 노드 앞)로 되돌린다. 탭 전환으로 클래스가 바뀔 때마다 다시 맞춘다.
    function syncBriefingPlacement() {
      var section = feed.querySelector('.home-briefing-section') || document.querySelector('.home-briefing-section');
      if (!section) return;
      var closed = dashboardSection.classList.contains('is-market-closed');
      var report = document.getElementById('homeWeeklyReport');
      var weekly = window.HomeWeeklyReport;
      if (report && weekly && weekly.syncContent) { weekly.syncContent(report, closed); return; }
      if (closed) {
        if (!report || !report.parentNode) return;
        if (!section.__homeSlot) {
          section.__homeSlot = document.createComment('home-briefing-slot');
          section.parentNode.insertBefore(section.__homeSlot, section);
        }
        if (report.nextSibling !== section) report.parentNode.insertBefore(section, report.nextSibling);
        section.hidden = false;
      } else if (section.__homeSlot && section.__homeSlot.parentNode) {
        section.__homeSlot.parentNode.insertBefore(section, section.__homeSlot);
        section.__homeSlot.remove();
        section.__homeSlot = null;
      }
    }
    if (window.MutationObserver) new MutationObserver(syncBriefingPlacement).observe(dashboardSection, { attributes: true, attributeFilter: ['class'] });

    // 네 모듈은 서로의 코드에 의존하지 않는다. 기존 직렬 로딩을 병렬로
    // 바꿔 첫 화면에서 네트워크 왕복 한 번 이상을 줄인다.
    Promise.all([
      panelWants('market', 'disclosures', 'summary') ? loadHomeScript(HOME_WEEKLY_REPORT_SCRIPT_URL, 'HomeWeeklyReport').catch(function () { return null; }) : Promise.resolve(null),
      panelWants('market', 'disclosures', 'summary', 'night', 'flow', 'day', 'liquidity', 'index1', 'index2', 'index3') ? loadHomeScript(HOME_WIDGETS_SCRIPT_URL, 'HomeDashboardWidgets').catch(function () { return null; }) : Promise.resolve(null),
      panelWants('stocks') ? loadHomeScript(HOME_REALTIME_TABLE_SCRIPT_URL, 'HomeRealtimeTable').catch(function () { return null; }) : Promise.resolve(null),
      panelWants('news') ? loadHomeScript(HOME_ECONOMIC_NEWS_SCRIPT_URL, 'HomeEconomicNews').catch(function () { return null; }) : Promise.resolve(null),
      panelWants('market', 'index1', 'index2', 'index3', 'summary') ? loadHomeScript(HOME_CHART_HOVER_SCRIPT_URL, 'HomeChartHover').catch(function () { return null; }) : Promise.resolve(null),
      panelWants('stocks') ? loadHomeScript(HOME_TRADE_FEEDS_SCRIPT_URL, 'HomeTradeFeeds').catch(function () { return null; }) : Promise.resolve(null)
    ]).then(function (modules) {
        var weekly = modules[0];
        var widgets = modules[1];
        var table = modules[2];
        var news = modules[3];
        weeklyReportModule = weekly;
        if (weekly && weekly.init) weekly.init();
        if (widgets && widgets.init) widgets.init({
          dashboard: dashboardSection,
          briefing: briefing,
          gasUrl: GAS_TICKER_URL,
          fetchJson: fetchHomeJson
        });
        if (table && table.init) table.init({ mount: dashboardSection.querySelector('#homeRealtimeBoard') });
        if (news && news.init) news.init({ mount: dashboardSection.querySelector('#homeEconomicNews') });
        syncBriefingPlacement();
        setTimeout(syncBriefingPlacement, 1500);
      })
      .catch(function () {
        /* 위젯 관리 모듈이 막혀도 기존 고정형 대시보드는 그대로 사용할 수 있게 둔다. */
      });
    // Publish the complete synchronous layout; do not wait for API or optional widgets.
    document.documentElement.classList.remove('home-render-pending');
  })();

  /* ── 카테고리 글목록: 신문 지면형 고정 편집(2026-08-26) ──
     일반 카테고리는 대표 1개 + 헤드라인 최대 4개 뒤에 작은 카드·2열을 반복한다. 다만
     마켓브리핑은 같은 크기의 가로 카드 선반으로 표시한다.
     글은 언제나 최신순 그대로 소비하며 재정렬하지 않는다. */
  function buildCategoryFeedBlocks(isMarketBriefing) {
    var feed = document.querySelector('.feed');
    if (!feed) return;
    if (!feed.querySelector('.category-masthead')) {
      var masthead = document.createElement('header');
      masthead.className = 'category-masthead';
      masthead.innerHTML = '<div><p>MARKET STORY</p><h1>시장 이야기</h1><span>지난 시장과 종목의 흐름을 돌아보며, 다음 거래를 생각해봅니다.</span></div>'
        + '<small>최신순 · 전체 글</small>';
      feed.insertBefore(masthead, feed.firstChild);
    }
    var cards = Array.prototype.slice.call(feed.querySelectorAll(':scope > .post-card:not(.notice-card)'));
    if (!cards.length || (cards.length < 2 && !isMarketBriefing)) {
      if (isMarketBriefing) document.documentElement.classList.add('ba-settled');   // 가릴 목록이 없으면 바로 푼다
      return;
    }

    var BLOCK_SEQUENCE = [
      { key: 'hero', min: 2, max: 5 },   // 최신 대표 1 + 헤드라인 최대 4
      { key: 'cards', min: 3, max: 3 },  // 작은 카드형 3개 그리드
      { key: 'duo', min: 2, max: 2 }     // 가로로 나란한 2개
    ];
    var tailAnchor = cards[cards.length - 1].nextSibling; /* 마지막 카드 뒤 요소(페이지네이션 등) 앞에 삽입 */

    function renderBlock(type, slice, beforeNode) {
      if (type === 'single') {
        slice[0].classList.add('feed-featured'); // 이미 제자리에 있으므로 이동 없이 클래스만
        return;
      }
      if (type === 'hero' || type === 'briefingHero') {
        var hero = document.createElement('div');
        hero.className = 'feed-block feed-block-hero' + (type === 'briefingHero' ? ' feed-block-briefing-hero' : '');
        feed.insertBefore(hero, beforeNode);
        var featuredSlot = document.createElement('div');
        featuredSlot.className = 'feed-hero-featured-slot';
        hero.appendChild(featuredSlot);
        slice[0].classList.add('feed-featured');
        featuredSlot.appendChild(slice[0]);
        if (slice.length > 1) {
          var headlineList = document.createElement('div');
          headlineList.className = 'feed-block-headline';
          hero.appendChild(headlineList);
          slice.slice(1).forEach(function (card) {
            card.classList.add('feed-headline-item');
            headlineList.appendChild(card);
          });
        }
        return;
      }
      var wrap = document.createElement('div');
      var cardType = type === 'briefingCards' ? 'cards' : type;
      wrap.className = 'feed-block feed-block-' + cardType + (type === 'briefingCards' ? ' feed-block-briefing-cards' : '');
      feed.insertBefore(wrap, beforeNode);
      slice.forEach(function (card) {
        card.classList.add('feed-' + cardType + '-item');
        if (type === 'briefingCards') card.classList.add('feed-briefing-cards-item');
        wrap.appendChild(card);
      });
    }

    // 마켓브리핑은 일반 카테고리의 hero/cards/duo 편집과 분리한다.
    if (isMarketBriefing) {
      // Equal-size editorial cards on an Apple-style horizontal shelf. Keep the
      // original articles, links, dates and order; reuse the shared carousel.
      var shelf = document.createElement('section');
      shelf.className = 'briefing-shelf';
      shelf.innerHTML = '<div class="briefing-shelf-track" tabindex="0" role="region" aria-label="시장 이야기 카드"></div>'
        + '<button type="button" class="briefing-shelf-arrow briefing-shelf-prev" data-briefing-shelf-prev aria-label="이전 시장 이야기">‹</button>'
        + '<button type="button" class="briefing-shelf-arrow briefing-shelf-next" data-briefing-shelf-next aria-label="다음 시장 이야기">›</button>'
        + '<p class="briefing-shelf-empty" hidden>검색 결과가 없습니다.</p>';
      feed.insertBefore(shelf, cards[0]);
      var shelfTrack = shelf.querySelector('.briefing-shelf-track');
      cards.forEach(function (card) {
        card.classList.add('feed-briefing-cards-item');
        shelfTrack.appendChild(card);
      });
      (window.SiteInteractionsReady || Promise.resolve(window.SiteInteractions)).then(function (module) {
        if (module) module.carousel(shelf, {
          track: '.briefing-shelf-track', previous: '[data-briefing-shelf-prev]',
          next: '[data-briefing-shelf-next]', card: '.feed-briefing-cards-item'
        });
      }).catch(function () {});
      // 전체 브리핑 기록실은 기존 선반·원문·페이지네이션을 보존한 채 별도 공통 검색 모듈로 초기화한다.
      // 색인 미수신 시 모듈이 현재 페이지 검색으로 복구한다. 스킨 HTML 편집 불필요.
      var archiveBase = ((typeof NineAsset !== 'undefined' && NineAsset.base) || 'https://goodbyestarwars.github.io/tistory-ticker/');
      if (!document.querySelector('link[data-briefing-archive-css]')) {
        var archiveCss = document.createElement('link');
        archiveCss.rel = 'stylesheet';
        archiveCss.href = archiveBase + 'css/briefing-archive.css?v=20261225-note-light';
        archiveCss.setAttribute('data-briefing-archive-css', '1');
        document.head.appendChild(archiveCss);
      }
      function initArchive() {
        if (window.NineBriefingArchive) window.NineBriefingArchive.mount({ feed: feed, shelf: shelf, cards: cards });
      }
      if (window.NineBriefingArchive) initArchive();
      else {
        // 2026-12-02: 검색 색인을 기록실 JS를 받은 뒤가 아니라 같이 받기 시작한다(같은 주소라 기록실이 이 요청을 기다린다).
        if (!window.NINE_BRIEFING_INDEX && !document.querySelector('script[data-briefing-index-preload]')) {
          var indexScript = document.createElement('script');
          indexScript.src = archiveBase + 'data/briefing-index.js?v=' + Math.floor(Date.now() / 600000);
          indexScript.async = true;
          indexScript.setAttribute('data-briefing-index-preload', '1');
          document.head.appendChild(indexScript);
        }
        var archiveScript = document.createElement('script');
        archiveScript.src = archiveBase + 'js/briefing-archive.js?v=20261207-sector-oneline';
        archiveScript.async = true;
        archiveScript.onload = initArchive;
        archiveScript.onerror = function () {
          // 불러오지 못해도 기존 티스토리 카드·날짜·URL·페이지 번호를 그대로 이용할 수 있다.
          console.warn('[BriefingArchive] 검색 모듈 미수신, 기존 목록을 유지합니다.');
          document.documentElement.classList.add('ba-settled');
        };
        document.head.appendChild(archiveScript);
      }
      return;
    }

    var idx = 0;
    var sequenceIndex = 0;
    while (idx < cards.length) {
      var remaining = cards.length - idx;
      var block = BLOCK_SEQUENCE[sequenceIndex % BLOCK_SEQUENCE.length];
      // 마지막에 1개만 남으면 단독 카드로 마무리한다.
      if (remaining < block.min) block = { key: 'single', min: 1, max: 1 };
      var take = Math.min(block.max, remaining);
      var slice = cards.slice(idx, idx + take);
      var beforeNode = idx + take < cards.length ? cards[idx + take] : tailAnchor;
      renderBlock(block.key, slice, beforeNode);
      idx += take;
      sequenceIndex += 1;
    }
  }
  /* 시장 이야기 주소는 /page/story?view=briefing 이다(2026-12-27 사용자 지시 "story에 종속"). 글 목록은 티스토리만 만들어 주므로
     새 주소로 열면 카테고리 목록을 받아 와 같은 화면을 그리고, 옛 카테고리 주소로 열면 그대로 그린 뒤 주소 표시만 바꾼다. */
  (function openCategoryFeed() {
    var CATEGORY = '/category/마켓 브리핑', here = location.pathname, search = new URLSearchParams(location.search);
    try { here = decodeURIComponent(here); } catch (e) { /* 받은 주소 그대로 */ }
    here = here.replace(/\/$/, '');
    var isStory = /^\/pages?\/story$/.test(here) && search.get('view') === 'briefing';
    if (!isStory && here !== CATEGORY) { if (here.indexOf('/category/') === 0) buildCategoryFeedBlocks(false); return; }
    var page = /^[1-9]\d{0,3}$/.test(search.get('page') || '') ? search.get('page') : '';
    function storyUrl(n) { return '/page/story?view=briefing' + (n && n !== '1' ? '&page=' + n : ''); }
    function draw() {
      document.querySelectorAll('.feed > .pagination a[href*="page="]').forEach(function (a) {
        a.setAttribute('href', storyUrl(new URL(a.href, location.href).searchParams.get('page')));
      });
      document.title = '시장 이야기';
      buildCategoryFeedBlocks(true);
    }
    if (!isStory) {
      draw();
      history.replaceState(history.state, '', storyUrl(page) + location.hash);
      window.dispatchEvent(new Event('nineroute:change')); // 메뉴 현재 항목
      return;
    }
    var feed = document.querySelector('.feed'), source = encodeURI(CATEGORY) + (page ? '?page=' + page : '');
    if (!feed || !window.fetch) { location.replace(source); return; }
    document.documentElement.classList.add('nine-briefing'); // 기록실이 그려질 때까지 원본 카드를 가린다(style.css)
    document.body.id = 'tt-body-category'; // 카테고리 화면과 같은 글꼴·간격 규칙을 쓴다
    Array.prototype.forEach.call(feed.children, function (el) { el.style.display = 'none'; }); // 빈 티스토리 페이지의 제목·본문
    fetch(source, { credentials: 'same-origin' }).then(function (res) {
      if (!res.ok) throw new Error('category ' + res.status);
      return res.text();
    }).then(function (html) {
      var list = new DOMParser().parseFromString(html, 'text/html').querySelectorAll('.feed > .post-card, .feed > .pagination');
      if (!list.length) throw new Error('category empty');
      Array.prototype.forEach.call(list, function (el) { feed.appendChild(document.importNode(el, true)); });
      draw();
    }).catch(function (e) {
      console.warn('[시장 이야기] 목록을 받지 못해 카테고리 화면으로 옮깁니다.', e);
      location.replace(source);
    });
  })();
  /* ── 데스크톱 사이드바 토글 (완전 숨김 ↔ 복원, 2026-07-21 사이드바 리디자인 #3)
     조기 적용 스크립트(head)가 이미 html.sidebar-collapsed를 붙여놨을 수 있으므로
     버튼 아이콘(햄버거 ⇄ X) 상태만 여기서 동기화. 모바일 드로어(#mobileMenuBtn)와는
     완전히 별개 기능 - CSS가 min-width:721px 안에서만 .sidebar-collapsed를 해석하므로
     모바일에서는 이 클래스가 있어도 레이아웃에 영향 없음. ── */
  (function() {
    var btn = document.getElementById('sidebarToggleBtn');
    if (!btn) return;
    if (document.documentElement.classList.contains('sidebar-collapsed')) btn.classList.add('open');
    btn.addEventListener('click', function() {
      var collapsed = document.documentElement.classList.toggle('sidebar-collapsed');
      btn.classList.toggle('open', collapsed);
      try { localStorage.setItem('bolt-sidebar-collapsed', collapsed ? '1' : '0'); } catch (e) {}
    });
  })();

  /* ── 카테고리 동적 파싱 ([##_category_list_##] 기반) ── */
  var catColors = ['#2563eb','#16a34a','#d97706','#7c3aed','#e11d48','#0891b2','#b45309','#0f766e'];
  /* 2026-07-12: 마켓 브리핑은 왼쪽 페이지 메뉴(skin-menu.js)로 승격돼서
     사이드바 "카테고리" 목록에는 중복 노출 안 함 */
  var sidebarCatExclude = ['마켓 브리핑'];
  /* 카테고리명 → 아이콘 수동 매핑. 카테고리 이름을 바꾸면 이 키도 같이 고쳐야 함(안 그러면 기본 아이콘으로 대체됨) */
  var catIconPaths = {
    '종목 분석': '<line x1="18" y1="20" x2="18" y2="10"/><line x1="12" y1="20" x2="12" y2="4"/><line x1="6" y1="20" x2="6" y2="14"/>',
    '일상다반사': '<path d="M18 8h1a4 4 0 0 1 0 8h-1"/><path d="M2 8h16v9a4 4 0 0 1-4 4H6a4 4 0 0 1-4-4V8z"/><line x1="6" y1="1" x2="6" y2="4"/><line x1="10" y1="1" x2="10" y2="4"/><line x1="14" y1="1" x2="14" y2="4"/>',
    '일기장': '<rect x="3" y="11" width="18" height="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>',
    'Insight Archive': '<polyline points="21 8 21 21 3 21 3 8"/><rect x="1" y="3" width="22" height="5"/><line x1="10" y1="12" x2="14" y2="12"/>'
  };
  var catIconDefault = '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>';
  var subCatMap = {};
  var catDataEl = document.getElementById('categoryData');
  var catCustomList = document.getElementById('catCustomList');

  if (catDataEl) {
    var allLinks = Array.from(catDataEl.querySelectorAll('a'));

    /* depth-1 = /category/NAME (슬래시 딱 1개) */
    var depth1Links = allLinks.filter(function(a) {
      return /\/category\/[^/]+$/.test(a.getAttribute('href') || '');
    });

    /* depth-2 = /category/NAME/SUBNAME */
    var depth2Links = allLinks.filter(function(a) {
      return /\/category\/[^/]+\/[^/]+$/.test(a.getAttribute('href') || '');
    });

    /* ── 좌측 사이드바: depth-1 만 표시 ── */
    if (catCustomList) {
      depth1Links.forEach(function(a, idx) {
        var href = a.getAttribute('href');
        var countEl = a.querySelector('span');
        var name = '', count = '';
        if (countEl) {
          count = countEl.textContent.replace(/[()]/g, '').trim();
          name  = a.childNodes[0] ? a.childNodes[0].textContent.trim() : '';
        } else {
          var m = a.textContent.trim().match(/^(.*?)\s*\((\d+)\)\s*$/);
          name  = m ? m[1].trim() : a.textContent.trim();
          count = m ? m[2] : '';
        }
        if (!name) return;
        var bareName = name.replace(/\s*\(비공개\)\s*$/, '').trim();
        if (sidebarCatExclude.indexOf(bareName) > -1) return;
        var color = catColors[idx % catColors.length];
        var iconPath = catIconPaths[bareName] || catIconDefault;
        var li = document.createElement('li');
        li.innerHTML = '<a href="' + href + '" data-parent="' + name + '">'
          + '<svg class="cat-icon" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="' + color + '" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' + iconPath + '</svg>'
          + name
          + (count ? '<span class="cat-cnt">' + count + '</span>' : '')
          + '</a>';
        catCustomList.appendChild(li);
      });
    }

    /* ── 상단 필터 탭: 2026-07-11 UI에서 제거(디자인상 불필요 판단) ──
       skin.html의 #filterBar 자체는 스킨 편집 없이 유지하고, 여기서 DOM에서 떼어낸다. */
    var filterBar = document.getElementById('filterBar');
    if (filterBar) { filterBar.remove(); filterBar = null; }
    var topBarExclude = ['일기장', 'Insight Archive'];

    /* ── subCatMap: depth-2를 부모 기준으로 그루핑 ── */
    depth2Links.forEach(function(a) {
      var href = a.getAttribute('href') || '';
      var parentSlug = (href.match(/\/category\/([^/]+)\//) || [])[1] || '';
      var parentA = depth1Links.filter(function(p) {
        return (p.getAttribute('href') || '').indexOf('/category/' + parentSlug) > -1;
      })[0];
      var parentName = '';
      if (parentA) {
        var pCountEl = parentA.querySelector('span');
        parentName = pCountEl
          ? (parentA.childNodes[0] ? parentA.childNodes[0].textContent.trim() : '')
          : parentA.textContent.trim().replace(/\s*\(\d+\)\s*$/, '').trim();
      } else {
        parentName = decodeURIComponent(parentSlug.replace(/\+/g, ' '));
      }
      var cntEl = a.querySelector('span');
      var subName = cntEl
        ? (a.childNodes[0] ? a.childNodes[0].textContent.trim() : '')
        : a.textContent.trim().replace(/\s*\(\d+\)\s*$/, '').trim();
      if (!parentName || !subName) return;
      if (!subCatMap[parentName]) subCatMap[parentName] = [];
      subCatMap[parentName].push({ name: subName, url: href });
    });
  }

  /* ── 카테고리 필터 탭 active ── */
  var path = decodeURIComponent(location.pathname).toLowerCase();
  var activeCat = '';
  document.querySelectorAll('.filter-tab').forEach(function(tab) {
    var tabCat = (tab.dataset.cat || '').toLowerCase();
    if (tabCat === 'all') {
      if (path === '/' || path === '') { tab.classList.add('active'); activeCat = 'all'; }
    } else {
      var slug = tabCat.replace(/ /g, '+');
      if (path.indexOf(slug) > -1 || path.indexOf(tabCat.replace(/ /g, '%20')) > -1 || path.indexOf(tabCat) > -1) {
        tab.classList.add('active');
        activeCat = tab.dataset.cat;
      }
    }
  });
  /* 상단 탭에 없는 카테고리(일기장/Insight Archive 등 topBarExclude 대상)도
     카테고리 페이지에 들어가면 서브 카테고리 바는 뜨도록 URL에서 직접 감지 */
  if (!activeCat) {
    Object.keys(subCatMap).forEach(function(parentName) {
      var p = parentName.toLowerCase();
      if (path.indexOf('/category/' + p.replace(/ /g, '+')) === 0 ||
          path.indexOf('/category/' + p.replace(/ /g, '%20')) === 0 ||
          path.indexOf('/category/' + p) === 0) {
        activeCat = parentName;
      }
    });
  }

  if (!activeCat) {
    var allTab = document.querySelector('.filter-tab[data-cat="all"]');
    if (allTab) { allTab.classList.add('active'); activeCat = 'all'; }
  }

  /* ── 세부 카테고리 서브 필터 렌더링 ──
     상단 탭에서 제외된 카테고리(일기장/Insight Archive)는 서브 바 대신
     상단 필터 바 자체를 하위 카테고리 탭으로 교체한다(전체글/마켓 브리핑 자리에 표시). */
  var subBar = document.getElementById('subFilterBar');
  if (subCatMap[activeCat]) {
    var subs = subCatMap[activeCat];
    var isExcludedCat = topBarExclude.indexOf(activeCat.replace(/\s*\(비공개\)\s*$/, '').trim()) > -1;
    var tabClass = isExcludedCat ? 'filter-tab' : 'sub-filter-tab';
    var html = '';
    subs.forEach(function(s) {
      var isActive = path.indexOf(decodeURIComponent(s.url).toLowerCase().split('/').pop()) > -1;
      html += '<a href="' + s.url + '" class="' + tabClass + (isActive ? ' active' : '') + '">' + s.name + '</a>';
    });
    if (isExcludedCat && filterBar) {
      filterBar.innerHTML = html;
    } else if (subBar) {
      subBar.innerHTML = html;
      subBar.style.display = 'flex';
    }
  }

  /* ── 좌측 카테고리 active 표시 ── */
  document.querySelectorAll('.cat-custom-list a').forEach(function(a) {
    var p = (a.dataset.parent || '').toLowerCase();
    if (p && path.indexOf(p.replace(/ /g, '+')) > -1) {
      a.classList.add('active');
    }
  });


  /* ── 카테고리 없는 글/페이지(예: /page/market-temp 등 개별 Page)의
     "카테고리 없음" 뱃지 숨김 ── */
  document.querySelectorAll('.post-cat-badge').forEach(function(el) {
    if (el.textContent.trim() === '카테고리 없음') el.style.display = 'none';
  });

  /* ── 표 가로 스크롤 래핑: table에 overflow-x:auto만 주면 auto 테이블 레이아웃이
     칸 너비를 억지로 욱여넣어 찌그러지길래, div로 감싸서 그 div가 스크롤되게 함 ── */
  document.querySelectorAll('.post-single-body table, .post-expand-body table').forEach(function(table) {
    if (table.parentElement && table.parentElement.classList.contains('table-scroll-wrap')) return;
    var wrap = document.createElement('div');
    wrap.className = 'table-scroll-wrap';
    table.parentNode.insertBefore(wrap, table);
    wrap.appendChild(table);
  });

  /* 마켓 브리핑 글 디자인은 접근 판정을 기다리지 않도록 파일 앞쪽 NineStyleBriefingPost로 옮겼다(2026-12-12). 이미 적용됐으면 아무것도 하지 않는다. */
  if (window.NineStyleBriefingPost) window.NineStyleBriefingPost();

  /* ── 인덱스 요약 텍스트 줄바꿈 개선 ── */
  document.querySelectorAll('.post-excerpt').forEach(function(el) {
    /* 홈 시장 이야기(신문 단)는 NineHomeBriefing.build가 한 덩어리 문단으로 정리한다 - 줄바꿈을 다시 넣지 않는다(2026-12-10). */
    if (el.closest('.home-briefing-card')) return;
    /* innerHTML 기반 처리: 티스토리가 삽입한 <br> 보존 */
    var raw = el.innerHTML;
    /* ① <br> → \n */
    raw = raw.replace(/<br\s*\/?>/gi, '\n');
    /* ② 나머지 태그 제거 */
    raw = raw.replace(/<[^>]+>/g, '');
    /* ③ HTML 엔티티 디코딩 */
    var tmp = document.createElement('div');
    tmp.innerHTML = raw;
    raw = tmp.textContent.replace(/\r\n|\r/g, '\n').trim();
    /* ③-1 티스토리 요약은 글 맨 앞 HTML 주석(작업 메모)까지 글자로 담는다(2026-11-20 1315번 "HTML 모드에 붙여 넣으세요…").
       요약 앞부분에 주석 끝 표시(-->)가 있으면 그 앞을 버리고 실제 본문부터 보인다. */
    var commentEnd = raw.indexOf('-->');
    if (commentEnd !== -1 && commentEnd < 1200) raw = raw.slice(commentEnd + 3).trim();
    /* ④ 중복 텍스트 제거 */
    if (raw.length > 20) {
      var check = raw.slice(0, 30);
      var dupIdx = raw.indexOf(check, 5);
      if (dupIdx > 0 && dupIdx <= 60) { raw = raw.slice(dupIdx); }
    }
    /* ⑤ "숫자.\n내용" → "숫자. 내용" (번호 혼자 떠있는 현상 방지) */
    raw = raw.replace(/(\d+)\.\n+/g, '$1. ');
    /* ⑥ 숫자 목록 앞 줄바꿈 (공백 유무 무관) */
    /* "?1. " "할인).2. " 처럼 구두점/괄호 뒤 숫자가 바로 붙는 경우 포함 */
    raw = raw.replace(/([.!?)\]][\s]*(\d+)\.\s+)/g, function(m) {
      var parts = m.match(/^([.!?)\]])\s*(\d+)\.\s+$/);
      if (!parts) return m;
      return parts[1] + '\n' + parts[2] + '. ';
    });
    raw = raw.replace(/([^\n])\s+(\d+)\.\s+/g, function(m, before, num) {
      return before + '\n' + num + '. ';
    });
    /* ⑦ 대시·불릿 앞 줄바꿈 */
    raw = raw.replace(/([^\n])\s*[-•·✦▸]\s+/g, '$1\n- ');
    /* ⑧ 마침표/느낌표/물음표 뒤 새 한글 문장 단락 구분 */
    /* 앞 글자가 숫자면 제외: "1. 일단..." 같은 번호목록 점을 건드리지 않음 */
    raw = raw.replace(/([^\d\n][.!?])\s+([가-힣A-Z])/g, '$1\n$2');
    /* ⑨ 연속 줄바꿈 정리 */
    raw = raw.replace(/\n{3,}/g, '\n\n');
    /* ⑩ 최종 출력 (3줄 클램프는 style.css .post-excerpt 규칙이 담당) */
    el.innerHTML = raw.replace(/\n/g, '<br>');
  });

  /* ── 모바일 드로어 & 검색 오버레이 ── */
  (function() {
    var menuBtn    = document.getElementById('mobileMenuBtn');
    var overlay    = document.getElementById('mobileOverlay');
    var sidebar    = document.querySelector('.sidebar-left');
    var searchBtn  = document.getElementById('mobileSearchBtn');
    var searchOv   = document.getElementById('mobileSearchOverlay');
    var msoClose   = document.getElementById('msoCloseBtn');
    var msoInput   = document.getElementById('msoInput');
    var scrollBtn  = document.getElementById('scrollTopBtn');
    var drawerHdr  = document.querySelector('.drawer-header');

    /* 드로어 열기/닫기 */
    function openDrawer() {
      if (!sidebar || !menuBtn || !overlay) return;
      menuBtn.classList.add('open');
      menuBtn.setAttribute('aria-label', '메뉴 닫기');
      sidebar.classList.add('drawer-open');
      overlay.classList.add('open');
      document.body.style.overflow = 'hidden';
      if (drawerHdr) drawerHdr.style.display = 'flex';
    }
    function closeDrawer() {
      if (!sidebar || !menuBtn || !overlay) return;
      menuBtn.classList.remove('open');
      menuBtn.setAttribute('aria-label', '메뉴 열기');
      sidebar.classList.remove('drawer-open');
      overlay.classList.remove('open');
      document.body.style.overflow = '';
    }

    if (menuBtn) menuBtn.addEventListener('click', function() {
      sidebar && sidebar.classList.contains('drawer-open') ? closeDrawer() : openDrawer();
    });
    if (overlay) overlay.addEventListener('click', closeDrawer);

    /* 드로어 내부 링크 클릭 시 자동 닫힘 */
    if (sidebar) sidebar.addEventListener('click', function(e) {
      if (e.target.tagName === 'A' && window.innerWidth <= 720) {
        setTimeout(closeDrawer, 120);
      }
    });

    /* 검색 오버레이 */
    if (searchBtn) searchBtn.addEventListener('click', function() {
      if (!searchOv) return;
      searchOv.classList.add('open');
      setTimeout(function() { msoInput && msoInput.focus(); }, 150);
    });
    if (msoClose) msoClose.addEventListener('click', function() {
      searchOv && searchOv.classList.remove('open');
    });
    if (searchOv) searchOv.addEventListener('click', function(e) {
      if (e.target === searchOv) searchOv.classList.remove('open');
    });

    /* ESC 키 닫힘 */
    document.addEventListener('keydown', function(e) {
      if (e.key === 'Escape') {
        closeDrawer();
        searchOv && searchOv.classList.remove('open');
      }
    });

    /* 스크롤 탑 버튼 */
    if (scrollBtn) {
      window.addEventListener('scroll', function() {
        if (window.scrollY > 300) scrollBtn.classList.add('visible');
        else scrollBtn.classList.remove('visible');
      }, { passive: true });
      scrollBtn.addEventListener('click', function() {
        window.scrollTo({ top: 0, behavior: 'smooth' });
      });
    }

    /* 리사이즈 시 드로어 정리 */
    window.addEventListener('resize', function() {
      if (window.innerWidth > 720) {
        closeDrawer();
        /* 데스크탑 전환 시 sidebar top 복원 */
        var sl2 = document.querySelector('.sidebar-left');
        if (sl2) sl2.style.top = '';
      }
    });
  })();

  /* 2026-09-15 작업지시서: 메인페이지 "국내 시장" 카드 헤더의 VI·사이드카 배지.
     서버 한 곳이 20초마다 조회해 둔 캐시(/api/circuit-breaker)만 읽는다 - 브라우저가 증권사 API를
     직접 부르지 않는다. 사이드카(지수 전체)와 VI(개별종목)는 위계가 달라 배지 두 개로 나누고,
     발동이 없으면 둘 다 숨긴다. 사이드카는 확인된 데이터 출처가 생기기 전까지 서버가 available=false로
     보내 배지가 뜨지 않는다. */
  (function homeCircuitBreakerBadges() {
    var CB_API = 'https://goodbyestar.cloud/api/circuit-breaker';
    var CB_POLL_MS = 20000;
    var lastData = null;
    var panel = null;                 // null | 'halt' | 'vi'
    var viView = { mode: 'active', market: 'ALL', kind: 'ALL' };

    function q(selector) {
      var board = document.getElementById('homeMarketBoard');
      return board ? board.querySelector(selector) : null;
    }
    function hhmm(iso) {
      var d = new Date(iso);
      if (isNaN(d.getTime())) return '';
      return d.toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Asia/Seoul' });
    }
    function hhmmss(iso) {
      var d = new Date(iso);
      if (isNaN(d.getTime())) return '-';
      return d.toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false, timeZone: 'Asia/Seoul' });
    }
    function esc(s) { return window.NineUI.escapeHtml(s); }
    function isDomesticCard() {
      var selection = window.HomeMarketSelection;
      return !!selection && typeof selection.get === 'function' && selection.get() === 'domestic';
    }

    // 시장 전체 사이드카(주황)·서킷브레이커(빨강). 발동 중이 가장 위, 그 아래 당일 해제·거래재개 이력. 같은 id는 한 번만 그린다.
    var MARKET_LABEL = { KOSPI: '코스피', KOSDAQ: '코스닥' };
    var haltOpen = null;
    function haltTitle(e) {
      var side = e.direction === 'SELL' ? '매도 사이드카' : e.direction === 'BUY' ? '매수 사이드카' : '사이드카';
      return (MARKET_LABEL[e.market] || e.market) + ' ' + (e.kind === 'CIRCUIT_BREAKER' ? '서킷브레이커' + (e.stage ? ' ' + e.stage + '단계' : '') : side);
    }
    function haltRow(e) {
      var cls = e.kind === 'CIRCUIT_BREAKER' ? 'is-cb' : 'is-sidecar';
      var state = e.status === 'active' ? '발동 중' : (e.status === 'resumed' ? '거래 재개 ' + hhmm(e.resumed_at || e.released_at)
        : '해제 ' + hhmm(e.released_at || e.resumed_at) + (e.basis === 'DURATION_ELAPSED' ? ' (지속시간 경과)' : ''));
      var pct = typeof e.change_pct === 'number' ? ' · ' + (e.kind === 'CIRCUIT_BREAKER' ? '지수 ' : '선물 ') + (e.change_pct > 0 ? '+' : '') + e.change_pct.toFixed(2) + '%' : '';
      return '<li class="' + cls + (e.status === 'active' ? ' is-active' : ' is-ended') + '"><b>' + esc(haltTitle(e)) + '</b>'
        + '<span>발동 ' + esc(hhmm(e.triggered_at)) + esc(pct) + '</span><em>' + esc(state) + '</em></li>';
    }
    // 출처와 '실시간이 아님'을 항상 밝힌다. 링크는 한국거래소 KIND 주소만 허용한다.
    function haltSource(halt) {
      var url = /^https:\/\/kind\.krx\.co\.kr\//.test(String(halt.source_url || '')) ? halt.source_url : '';
      var label = esc(halt.source || '한국거래소 공시');
      return '<small class="home-halt-src">출처 ' + (url ? '<a href="' + esc(url) + '" target="_blank" rel="noopener noreferrer">' + label + '</a>' : label)
        + ' · ' + esc(halt.delay_note || '공시 기준 · 실시간 데이터가 아닙니다')
        + (halt.received_at ? ' · 확인 ' + esc(hhmm(halt.received_at)) : '') + '</small>';
    }
    function renderHalt(el, halt) {
      if (!el) return;
      if (!halt) { el.hidden = true; return; }
      if (!halt.available) {
        // 수신 경로가 없거나 끊김: 정상으로 보이게 두지 않고 '확인 불가'를 낮은 강조로 표시한다(경고색 배너가 아님).
        el.className = 'home-halt is-unknown';
        el.innerHTML = '<span>사이드카·서킷브레이커 자동 확인 불가</span><small>'
          + esc(halt.reason === 'FETCH_FAILED' ? '수신 실패(한국거래소 접속 오류) · 정상이라는 뜻이 아님 · 한국거래소 공지 확인'
            : halt.reason === 'STALE' ? '수신 지연 중 · 정상이라는 뜻이 아님 · 한국거래소 공지 확인' : '수신 경로 미연결 · 정상 여부를 알 수 없음 · 한국거래소 공지 확인') + '</small>';
        el.hidden = false;
        return;
      }
      var seen = {};
      var events = (halt.events || []).filter(function (e) { if (!e || seen[e.id]) return false; seen[e.id] = true; return true; });
      if (!events.length) { el.hidden = true; return; }                       // 이벤트가 없으면 배너를 두지 않는다
      var byNewest = function (a, b) { return String(b.triggered_at).localeCompare(String(a.triggered_at)); };
      var active = events.filter(function (e) { return e.status === 'active'; }).sort(byNewest);
      var ended = events.filter(function (e) { return e.status !== 'active'; }).sort(byNewest);
      var anyCb = active.some(function (e) { return e.kind === 'CIRCUIT_BREAKER'; });
      el.className = 'home-halt ' + (active.length ? (anyCb ? 'is-cb-active' : 'is-sidecar-active') : 'is-history');
      // 압축 한 줄(눌러서 펼침). 발동 중이면 기본 펼침, 해제 이력만 있으면 기본 접힘 - 사용자가 누른 뒤에는 그 선택을 유지한다.
      var open = haltOpen === null ? active.length > 0 : haltOpen;
      var summary = active.length
        ? (anyCb ? '서킷브레이커' : '사이드카') + ' 발동 중 ' + active.length + '건 · 누르면 상세'
        : '오늘 시장 조치 ' + events.length + '건 · 모두 해제';
      el.innerHTML = '<button type="button" class="home-halt-sum" aria-expanded="' + (open ? 'true' : 'false') + '">' + esc(summary) + '<i aria-hidden="true">' + (open ? '▴' : '▾') + '</i></button>'
        + '<div class="home-halt-body"' + (open ? '' : ' hidden') + '>'
        + (active.length ? '<strong>' + (anyCb ? '서킷브레이커' : '사이드카') + ' 발동 중</strong>' : '<strong>오늘 시장 조치 이력</strong>')
        + '<ul>' + active.map(haltRow).join('') + '</ul>'
        + (ended.length ? (active.length ? '<h4>오늘 해제·거래재개 이력</h4>' : '') + '<ul class="is-history-list">' + ended.map(haltRow).join('') + '</ul>' : '')
        + haltSource(halt) + '</div>';
      el.hidden = false;
    }

    // ---- 시장 변동성 모니터(CB · 사이드카 · VI) ----
    var KIND_TEXT = { STATIC: '정적', DYNAMIC: '동적', BOTH: '정적·동적' };
    function fmtNum(v) { return typeof v === 'number' && isFinite(v) && v !== 0 ? v.toLocaleString('ko-KR') : '-'; }
    function fmtPct(v) { return typeof v === 'number' && isFinite(v) && v !== 0 ? (v > 0 ? '+' : '') + v.toFixed(2) + '%' : '-'; }

    // 지금 발동 중인 CB·사이드카만 경고 카드로 올린다(해제되면 상단에서 빠지고 이력은 눌러서 여는 상세에만 남는다).
    function activeHalts(halt) {
      if (!halt || !halt.available) return [];
      return (halt.events || []).filter(function (e) { return e.status === 'active' && (e.kind === 'CIRCUIT_BREAKER' || e.kind === 'SIDECAR'); })
        .sort(function (x, y) { return (x.kind === y.kind ? 0 : x.kind === 'CIRCUIT_BREAKER' ? -1 : 1) || String(y.triggered_at).localeCompare(String(x.triggered_at)); });
    }
    function haltCardHtml(e, open) {
      var isCb = e.kind === 'CIRCUIT_BREAKER';
      var detail = [MARKET_LABEL[e.market] || e.market, isCb ? (e.stage ? e.stage + '단계' : '') : (e.direction === 'SELL' ? '매도' : e.direction === 'BUY' ? '매수' : '')]
        .filter(function (t) { return t; }).join(' · ');
      return '<button type="button" class="vol-alert ' + (isCb ? 'is-cb' : 'is-side') + '" data-vol-open="halt" aria-expanded="' + (open ? 'true' : 'false') + '" aria-controls="volPanel">'
        + '<strong>' + (isCb ? '서킷브레이커' : '사이드카') + '</strong>'
        + '<b class="vol-state">' + esc((detail ? detail + ' ' : '') + '발동') + '</b>'
        + '<span>' + esc(hhmm(e.triggered_at)) + ' 발동</span></button>';
    }
    // VI 카드용 요약: 발동 중이 1건 이상일 때만 값이 있고, 전체 현황을 못 받는 중이면 null(카드를 그리지 않는다).
    function viLine(data) {
      if (data.vi_available === false || data.vi_active_count == null) return null;
      var act = (data.vi_today || []).filter(function (r) { return r.status === 'active'; });
      if (!act.length) return null;
      var last = act[0];
      return { count: act.length, time: hhmm(last.triggered_at), market: MARKET_LABEL[last.market] || '', name: last.name };
    }
    function viCardHtml(v, open) {
      return '<button type="button" class="vol-alert is-vi" data-vol-open="vi" aria-expanded="' + (open ? 'true' : 'false') + '" aria-controls="volPanel">'
        + '<strong>변동성완화장치 VI ' + v.count + '건 발동중</strong></button>';
    }
    function haltHistoryCount(halt) {
      return halt && halt.available ? (halt.events || []).length : 0;
    }

    function viRows(data) {
      var rows = (data.vi_today || []).filter(function (r) {
        if (viView.mode === 'active' && r.status !== 'active') return false;
        if (viView.market !== 'ALL' && r.market !== viView.market) return false;
        if (viView.kind !== 'ALL' && r.kind !== viView.kind) return false;
        return true;
      });
      return rows;   // 서버가 이미 발동 중 우선, 최근 발동 순으로 정렬해 보낸다
    }
    function seg(group, items) {
      return '<span class="vol-seg" role="group">' + items.map(function (it) {
        var on = viView[group] === it[0];
        return '<button type="button" class="vol-seg-btn' + (on ? ' is-on' : '') + '" data-vol-set="' + group + ':' + it[0] + '" aria-pressed="' + on + '">' + esc(it[1]) + '</button>';
      }).join('') + '</span>';
    }
    function viPanelHtml(data) {
      if (data.vi_available === false) {
        return '<p class="vol-note">VI 전체 현황을 받지 못하고 있습니다. 정상이라는 뜻이 아니며 지금 발동 중인 종목 수를 알 수 없습니다.</p>';
      }
      var rows = viRows(data);
      var html = '<div class="vol-ctl">' + seg('mode', [['active', '발동 중'], ['today', '오늘 이력']])
        + seg('market', [['ALL', '전체'], ['KOSPI', '코스피'], ['KOSDAQ', '코스닥']])
        + seg('kind', [['ALL', '전체'], ['STATIC', '정적'], ['DYNAMIC', '동적']]) + '</div>';
      if (!rows.length) return html + '<p class="vol-note">' + (viView.mode === 'active' ? '지금 발동 중인 VI가 없습니다.' : '조건에 맞는 오늘 VI 이력이 없습니다.') + '</p>';
      html += '<ul class="vol-list">' + rows.map(function (r) {
        var state = r.status === 'active' ? '발동 중' : r.status === 'released' ? '해제' : '확인 불가';
        var refPrice = r.kind === 'DYNAMIC' ? r.dyn_price : r.static_price;
        var refDprt = r.kind === 'DYNAMIC' ? r.dyn_dprt : r.static_dprt;
        return '<li class="' + (r.status === 'active' ? 'is-active' : '') + '">'
          + '<a class="vol-name" href="/page/stock?view=quote&code=' + encodeURIComponent(r.code) + '&amp;name=' + encodeURIComponent(r.name) + '">' + esc(r.name) + ' <small>' + esc(r.code) + '</small></a>'
          + '<span class="vol-kind">' + esc(KIND_TEXT[r.kind] ? KIND_TEXT[r.kind] + ' VI' : 'VI 종류 확인 불가') + '</span>'
          + '<b class="vol-state">' + state + '</b>'
          + '<span class="vol-time">발동 ' + esc(hhmmss(r.triggered_at)) + ' · 해제 ' + esc(r.released_at ? hhmmss(r.released_at) : '-') + '</span>'
          + '<span class="vol-price">발동가 ' + fmtNum(r.price) + ' · 기준가 ' + fmtNum(refPrice) + ' (' + fmtPct(refDprt) + ')</span>'
          + '<span class="vol-count">오늘 ' + (r.count == null ? '-' : r.count) + '회</span></li>';
      }).join('') + '</ul>';
      var basis = data.vi_basis || {};
      return html + '<small class="vol-src">변동성완화장치 현황(20초 갱신)' + (basis.ws_events ? ' · 실시간 H0STVIC0 보완 ' + basis.ws_events + '건' : '') + ' · 서버 가동 이후 수신분부터 쌓입니다</small>';
    }

    // 평소(이벤트가 없을 때)에는 카드 영역을 그리지 않는다. 발동 중인 것만 카드로: 서킷브레이커(빨강) · 사이드카(주황) · VI(회색).
    // 해제된 이벤트는 카드에서 빠지고 당일 이력은 상세(카드를 눌러 열거나 헤더의 '오늘 변동성 이력' 링크)에서만 본다.
    function renderAlerts(box, data) {
      if (!box) return;
      if (!isDomesticCard()) { hideAll(); return; }
      var link = q('[data-vol-history]');
      if (!data) { box.hidden = true; if (link) link.hidden = true; return; }
      lastData = data;
      var halts = activeHalts(data.market_halt), vi = viLine(data);
      var haltHistory = haltHistoryCount(data.market_halt);
      var viHistory = data.vi_available === false ? 0 : (data.vi_today || []).length;
      var cards = halts.map(function (e) { return haltCardHtml(e, panel === 'halt'); }).join('') + (vi ? viCardHtml(vi, panel === 'vi') : '');
      if (link) {
        link.hidden = !!cards || !(haltHistory || viHistory);
        link.setAttribute('aria-expanded', panel === 'all' ? 'true' : 'false');
      }
      var html = cards;                  // 수신이 안 되면 카드가 없을 뿐 별도 문구는 두지 않는다(안 뜰 때는 비어 있는 게 정상)
      if (!html && !panel) { box.hidden = true; box.innerHTML = ''; return; }
      box.innerHTML = html + '<div class="vol-panel" id="volPanel" role="region" aria-label="시장 변동성 상세"' + (panel ? '' : ' hidden') + '></div>';
      box.hidden = false;
      var p = box.querySelector('.vol-panel');
      function haltHolder() {
        haltOpen = true;
        var holder = document.createElement('div');
        holder.className = 'home-halt';
        renderHalt(holder, data.market_halt);
        if (holder.hidden) holder.innerHTML = '<small class="vol-note">오늘 사이드카·서킷브레이커 발동 이력이 없습니다.</small>';
        holder.hidden = false;
        return holder;
      }
      if (panel === 'vi') p.innerHTML = viPanelHtml(data);
      else if (panel === 'halt') p.appendChild(haltHolder());
      else if (panel === 'all') {
        if (haltHistory) p.appendChild(haltHolder());
        var viBox = document.createElement('div');
        viBox.innerHTML = viPanelHtml(data);
        p.appendChild(viBox);
      }
    }
    function openPanel(next, focusBack) {
      panel = panel === next ? null : next;
      if (panel === 'all') viView.mode = 'today';          // 이력 링크로 열면 오늘 이력부터 보여 준다
      renderAlerts(q('[data-vol-monitor]'), lastData);
      if (!panel && focusBack) { var b = q('[data-vol-open="' + focusBack + '"]'); if (b) b.focus(); }
    }

    function hideAll() {
      var box = q('[data-vol-monitor]');
      if (box) { box.hidden = true; box.innerHTML = ''; }
      var hl = q('[data-vol-history]');
      if (hl) hl.hidden = true;
      panel = null;
      lastData = null;
    }

    function tick() {
      if (document.hidden || !document.getElementById('homeMarketBoard')) return;
      if (!q('[data-vol-monitor]')) return;
      if (!isDomesticCard()) { hideAll(); return; }
      fetch(CB_API)
        .then(function (res) { return res.ok ? res.json() : null; })
        .then(function (body) {
          var data = body && body.data ? body.data : body;
          if (!isDomesticCard()) { hideAll(); return; }
          if (!data) return;
          renderAlerts(q('[data-vol-monitor]'), data);
          // 종목판 'VI 발동' 탭과 새 VI 화면 알림(js/home-trade-feeds.js)이 같은 응답을 쓴다.
          window.HomeViData = data;
          window.dispatchEvent(new CustomEvent('home-vi-data', { detail: data }));
        })
        .catch(function () { /* 보조 표시라 실패하면 직전 상태를 그대로 둔다 */ });
    }

    document.addEventListener('click', function (event) {
      if (!isDomesticCard()) { hideAll(); return; }
      var t = event.target;
      var open = t.closest && t.closest('[data-vol-open]');
      if (open) { openPanel(open.getAttribute('data-vol-open'), open.getAttribute('data-vol-open')); return; }
      var set = t.closest && t.closest('[data-vol-set]');
      if (set) {
        var kv = set.getAttribute('data-vol-set').split(':');
        viView[kv[0]] = kv[1];
        renderAlerts(q('[data-vol-monitor]'), lastData);
        return;
      }
      var box = q('[data-vol-monitor]');
      if (panel && box && !box.contains(t)) { panel = null; renderAlerts(box, lastData); }
    });
    document.addEventListener('keydown', function (event) {
      if (event.key === 'Escape' && panel) { var was = panel; openPanel(was, was); }
    });
    window.addEventListener('home-market-change', function () {
      if (!isDomesticCard()) hideAll();
      else tick();
    });
    document.addEventListener('visibilitychange', function () { if (!document.hidden) tick(); });
    setTimeout(tick, 2000);   // 홈 카드가 그려진 뒤 첫 조회
    setInterval(tick, CB_POLL_MS);
  })();

/* 2026-10-05: 업종 로테이션은 홈에서 시장 > 증시온도 페이지(js/market-temp.js)로 옮겼다. */

  }
  function go() { window.NineAccess.run(start); }
  if (window.NineAccess) { go(); return; }
  var tag = document.getElementById('nine-access-gate-js');
  if (!tag) { start(); return; }
  tag.addEventListener('load', go, { once: true });
  tag.addEventListener('error', start, { once: true });
})();

