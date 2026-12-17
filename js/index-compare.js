/* 지수 비교(2026-12-17 사용자 지시): /page/stock-search?tool=index-compare
 * 코스피·코스닥·나스닥·S&P500을 골라 시작일 대비 등락률(%)을 한 차트에 겹쳐 본다.
 * 데이터는 Pages 5년 일봉 이력(js/market-history.js → data/chart-history/*.js)을 재사용한다.
 * chart-core는 단일 종목 캔들 엔진이라 다중 시리즈 정규화 비교선에 맞지 않아 작은 SVG 선 차트만 둔다.
 * 서로 다른 거래일(한국/미국 휴장)은 각 시리즈의 해당일 이전 마지막 종가로 맞추고, 값이 없으면 0으로 채우지 않는다. */
(function (global) {
  'use strict';
  var SERIES = [
    { key: 'NASDAQ_INDEX', group: 'global', label: '나스닥', color: '#3b82f6', on: true },
    { key: 'SP500_INDEX', group: 'global', label: 'S&P500', color: '#10b981', on: true },
    { key: 'KOSPI', group: 'domestic', label: '코스피', color: '#e5484d', on: true },
    { key: 'KOSDAQ', group: 'domestic', label: '코스닥', color: '#f59e0b', on: false }
  ];
  var PERIODS = [['1M', 1], ['3M', 3], ['6M', 6], ['1Y', 12], ['3Y', 36], ['5Y', 60]];
  var state = { months: 12, rows: {}, mode: 'level' };  // level: 실제 지수값(지수별 칸·구간 자동 축, 2026-12-17) / pct: 시작일 대비 등락률
  var BASE = (global.NineAsset && global.NineAsset.base) || 'https://goodbyestarwars.github.io/tistory-ticker/';

  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function fmtDate(d) { return d.slice(0, 4) + '.' + d.slice(4, 6) + '.' + d.slice(6, 8); }
  function fromDate(months) {
    var d = new Date(Date.now() + 9 * 3600000);
    d.setUTCMonth(d.getUTCMonth() - months);
    return d.toISOString().slice(0, 10).replace(/-/g, '');
  }

  function loadHistory() {
    var job = global.MarketChartHistory ? Promise.resolve(global.MarketChartHistory) : new Promise(function (resolve) {
      var s = document.createElement('script');
      s.src = BASE + 'js/market-history.js?v=20261018-index-3y';
      s.onload = function () { resolve(global.MarketChartHistory || null); };
      s.onerror = function () { resolve(null); };
      document.head.appendChild(s);
    });
    return job.then(function (h) {
      if (!h) return false;
      return Promise.all([h.load('domestic'), h.load('global')]).then(function () {
        SERIES.forEach(function (s) {
          state.rows[s.key] = h.merge(s.key, []).filter(function (r) { return isFinite(Number(r.close)) && Number(r.close) > 0; });
        });
        return true;
      });
    });
  }

  function buildData() {
    var from = fromDate(state.months), active = SERIES.filter(function (s) { return s.on; });
    var dates = {};
    active.forEach(function (s) { (state.rows[s.key] || []).forEach(function (r) { if (r.date >= from) dates[r.date] = 1; }); });
    var axis = Object.keys(dates).sort();
    var lines = active.map(function (s) {
      var rows = state.rows[s.key] || [], i = 0, last = null, base = null, pts = [];
      // 시작 기준: 기간 시작 이전 마지막 종가(없으면 기간 안 첫 종가)
      while (i < rows.length && rows[i].date < from) { last = Number(rows[i].close); i++; }
      axis.forEach(function (d, x) {
        while (i < rows.length && rows[i].date <= d) { last = Number(rows[i].close); i++; }
        if (last == null) return;
        if (base == null) base = last;
        var pct = (last / base - 1) * 100;
        pts.push([x, state.mode === 'level' ? last : pct, d, last, pct]);
      });
      return { s: s, pts: pts };
    }).filter(function (l) { return l.pts.length > 1; });
    return { axis: axis, lines: lines };
  }

  // 2026-12-17 사용자 지시: 휠 확대·축소, 드래그 이동, 정렬된 툴팁, 선명한 숫자(고정 viewBox 늘이기 제거), 최근형 그래프.
  var view = { s: 0, e: 0, n: 0 };  // 보이는 x 범위(축 인덱스)
  function fmtNum(v) { return v.toLocaleString('ko-KR', { maximumFractionDigits: 2, minimumFractionDigits: 2 }); }
  function fmtPct(v) { return (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v).toFixed(2) + '%'; }
  function niceStep(span) {
    var step = Math.pow(10, Math.floor(Math.log10(span / 5)));
    [1, 2, 2.5, 5, 10].some(function (m) { if (span / (step * m) <= 6) { step *= m; return true; } return false; });
    return step;
  }

  function render(root, keepView) {
    var chart = root.querySelector('.ic-chart'), legend = root.querySelector('.ic-legend');
    var data = buildData();
    root._data = data;
    if (!data.lines.length) { chart.innerHTML = '<p class="ic-empty">표시할 지수를 하나 이상 선택하세요.</p>'; legend.innerHTML = ''; return; }
    var n = data.axis.length - 1;
    if (!keepView || view.n !== n) { view.s = 0; view.e = n; view.n = n; }
    legend.innerHTML = data.lines.map(function (l) {
      var p = l.pts[l.pts.length - 1], v = p[4];
      return '<div class="ic-card" style="--c:' + l.s.color + '"><span class="ic-name"><i></i>' + esc(l.s.label) + '</span>'
        + '<strong>' + fmtNum(p[3]) + '</strong><b class="' + (v >= 0 ? 'up' : 'down') + '" data-k="' + l.s.key + '">' + fmtPct(v) + '</b><small class="ic-mdd" data-k="' + l.s.key + '"></small></div>';
    }).join('');
    chart.innerHTML = '<svg class="ic-svg" role="img" aria-label="지수 비교 차트"></svg><div class="ic-tip"></div>'
      + '<div class="ic-zoom"><button type="button" data-z="in" aria-label="확대">+</button><button type="button" data-z="out" aria-label="축소">−</button><button type="button" data-z="reset" aria-label="전체 보기">↺</button></div>'
      + '<div class="ic-range-label"></div>';
    draw(root);
    bind(root);
  }

  function geom(root) {
    var chart = root.querySelector('.ic-chart');
    return { W: Math.max(280, chart.clientWidth), H: chart.clientHeight || 420, L: 14, R: 76, T: 52, B: 30 };
  }

  function draw(root) {
    var data = root._data, svg = root.querySelector('.ic-svg');
    if (!data || !svg) return;
    var g = geom(root), s = view.s, e = view.e, span = Math.max(1, e - s);
    svg.setAttribute('viewBox', '0 0 ' + g.W + ' ' + g.H);
    svg.setAttribute('width', g.W); svg.setAttribute('height', g.H);
    var level = state.mode === 'level';
    function X(x) { return g.L + (g.W - g.L - g.R) * (x - s) / span; }
    // 각 선의 화면 구간 값만으로 세로축을 맞춘다. 지수값은 지수별 칸(나스닥 맨 위)으로 나눠 흐름이 보이게 한다(2026-12-17 사용자 지적: 0부터 그리면 너무 완만).
    var lines = data.lines.filter(function (l) { return l.pts.some(function (p) { return p[0] >= s && p[0] <= e; }); });
    // 등락률은 화면 첫날을 0%로 다시 맞춘다. 확대한 구간에서 같은 출발점 기준으로 누가 더 빠지고 올랐는지 진폭을 비교한다(2026-12-17 사용자 지적).
    var base = {};
    data.lines.forEach(function (l) {
      var b = null; l.pts.forEach(function (p) { if (p[0] <= s || b == null) b = p; }); base[l.s.key] = b ? b[3] : null;
    });
    function V(l, p) { return level ? p[3] : (p[3] / base[l.s.key] - 1) * 100; }
    function rel(l, p) { return (p[3] / base[l.s.key] - 1) * 100; }
    root._rel = rel; root._V = V;
    var plotT = g.T, plotB = g.H - g.B, gap = level && lines.length > 1 ? 22 : 0;
    var laneH = level ? (plotB - plotT - gap * Math.max(0, lines.length - 1)) / Math.max(1, lines.length) : plotB - plotT;
    function scale(list, top, h, withZero) {
      var min = Infinity, max = -Infinity;
      list.forEach(function (l) { l.pts.forEach(function (p) { if (p[0] < s || p[0] > e) return; var v = V(l, p); if (v < min) min = v; if (v > max) max = v; }); });
      if (withZero) { min = Math.min(min, 0); max = Math.max(max, 0); }
      var pad = (max - min) * 0.1 || Math.abs(max) * 0.01 || 1; min -= pad; max += pad;
      return { min: min, max: max, top: top, h: h, Y: function (v) { return top + h * (max - v) / (max - min); } };
    }
    var scales = {};
    if (level) lines.forEach(function (l, i) { scales[l.s.key] = scale([l], plotT + i * (laneH + gap), laneH, false); });
    else { var sh = scale(lines, plotT, laneH, true); lines.forEach(function (l) { scales[l.s.key] = sh; }); }
    root._X = X; root._g = g; root._scales = scales;
    var out = '<defs>';
    data.lines.forEach(function (l, i) {
      out += '<linearGradient id="icg' + i + '" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="' + l.s.color + '" stop-opacity=".22"/><stop offset="1" stop-color="' + l.s.color + '" stop-opacity="0"/></linearGradient>';
    });
    out += '<clipPath id="icclip"><rect x="' + g.L + '" y="0" width="' + (g.W - g.L - g.R) + '" height="' + g.H + '"/></clipPath></defs>';
    var tickTxt = [];
    function ticksFor(sc, count) {
      var step = niceStep((sc.max - sc.min) * 5 / count), r = '';
      for (var v = Math.ceil(sc.min / step) * step; v <= sc.max + 1e-9; v += step) {
        var y = sc.Y(v).toFixed(1), zero = Math.abs(v) < step / 1e6;
        r += '<line x1="' + g.L + '" x2="' + (g.W - g.R) + '" y1="' + y + '" y2="' + y + '" class="' + (zero && !level ? 'ic-zero' : 'ic-grid') + '"/>';
        tickTxt.push({ y: +y, t: '<text x="' + (g.W - g.R + 10) + '" y="' + y + '" dy="4" class="ic-tick">' + (level ? fmtNum(+v.toFixed(2)).replace(/\.00$/, '') : fmtPct(+v.toFixed(4))) + '</text>' });
      }
      return r;
    }
    if (level) {
      lines.forEach(function (l, i) {
        var sc = scales[l.s.key];
        if (i) out += '<line x1="' + g.L + '" x2="' + (g.W - g.R) + '" y1="' + (sc.top - gap / 2).toFixed(1) + '" y2="' + (sc.top - gap / 2).toFixed(1) + '" class="ic-sep"/>';
        out += ticksFor(sc, Math.max(2, Math.min(4, Math.floor(laneH / 34))));
        out += '<text x="' + (g.L + 6) + '" y="' + (sc.top + 13).toFixed(1) + '" class="ic-lane" fill="' + l.s.color + '">' + esc(l.s.label) + '</text>';
      });
    } else if (lines.length) out += ticksFor(scales[lines[0].s.key], 12);
    var ticks = Math.max(2, Math.min(6, Math.floor((g.W - g.L - g.R) / 110)));
    for (var k = 0; k <= ticks; k++) {
      var xi = Math.round(s + span * k / ticks), d = data.axis[xi];
      if (d) out += '<text x="' + X(xi).toFixed(1) + '" y="' + (g.H - 9) + '" text-anchor="' + (k === 0 ? 'start' : k === ticks ? 'end' : 'middle') + '" class="ic-tick">' + fmtDate(d) + '</text>';
    }
    out += '<g clip-path="url(#icclip)">';
    var pills = [];
    data.lines.forEach(function (l, i) {
      var sc = scales[l.s.key]; if (!sc) return;
      var vis = l.pts.filter(function (p) { return p[0] >= s - 1 && p[0] <= e + 1; });
      if (vis.length < 2) return;
      var d = vis.map(function (p, j) { return (j ? 'L' : 'M') + X(p[0]).toFixed(1) + ' ' + sc.Y(V(l, p)).toFixed(1); }).join('');
      var first = vis[0], last = vis[vis.length - 1], bottom = sc.top + sc.h;
      if (level) out += '<path d="' + d + 'L' + X(last[0]).toFixed(1) + ' ' + bottom.toFixed(1) + 'L' + X(first[0]).toFixed(1) + ' ' + bottom.toFixed(1) + 'Z" fill="url(#icg' + i + ')"/>';
      out += '<path d="' + d + '" stroke="' + l.s.color + '" class="ic-line"/>';
      var endP = null; vis.forEach(function (p) { if (p[0] <= e) endP = p; });
      if (endP) pills.push({ y: sc.Y(V(l, endP)), c: l.s.color, t: level ? Math.round(endP[3]).toLocaleString('ko-KR') : fmtPct(V(l, endP)) });
    });
    out += '</g>';
    // 오른쪽 끝값 표시: 겹치면 아래로 밀어 정렬
    pills.sort(function (a, b) { return a.y - b.y; });
    for (var q = 1; q < pills.length; q++) if (pills[q].y - pills[q - 1].y < 22) pills[q].y = pills[q - 1].y + 22;
    // 끝값 표시와 겹치는 눈금 숫자는 숨긴다
    tickTxt.forEach(function (k) { if (!pills.some(function (p) { return Math.abs(p.y - k.y) < 16; })) out += k.t; });
    pills.forEach(function (p) {
      out += '<g class="ic-pill"><rect x="' + (g.W - g.R + 4) + '" y="' + (p.y - 10).toFixed(1) + '" width="' + (g.R - 10) + '" height="20" rx="6" fill="' + p.c + '"/>'
        + '<text x="' + (g.W - g.R + 4 + (g.R - 10) / 2) + '" y="' + p.y.toFixed(1) + '" dy="4" text-anchor="middle">' + p.t + '</text></g>';
    });
    out += '<line class="ic-cross" y1="' + g.T + '" y2="' + (g.H - g.B) + '" x1="-99" x2="-99"/><g class="ic-dots"></g>';
    svg.innerHTML = out;
    data.lines.forEach(function (l) {
      var vis = l.pts.filter(function (p) { return p[0] >= s && p[0] <= e; }); if (!vis.length) return;
      var peak = base[l.s.key], mdd = 0;
      vis.forEach(function (p) { if (p[3] > peak) peak = p[3]; mdd = Math.min(mdd, (p[3] / peak - 1) * 100); });
      var ch = rel(l, vis[vis.length - 1]), b = root.querySelector('.ic-card b[data-k="' + l.s.key + '"]'), m = root.querySelector('.ic-mdd[data-k="' + l.s.key + '"]');
      if (b) { b.textContent = fmtPct(ch); b.className = ch >= 0 ? 'up' : 'down'; }
      if (m) m.textContent = '구간 최대 낙폭 ' + (mdd < 0 ? mdd.toFixed(2) + '%' : '없음');
    });
    var lab = root.querySelector('.ic-range-label');
    if (lab) lab.textContent = fmtDate(data.axis[s]) + ' – ' + fmtDate(data.axis[e]) + (span < view.n ? ' · 확대 중' : '') + ' · 첫날 기준 등락';
  }

  function zoom(root, factor, anchor) {
    var n = view.n, span = view.e - view.s, ns = Math.max(Math.min(10, n), Math.min(n, Math.round(span * factor)));
    if (anchor == null) anchor = (view.s + view.e) / 2;
    var ratio = span ? (anchor - view.s) / span : 0.5, s = Math.round(anchor - ns * ratio);
    s = Math.max(0, Math.min(n - ns, s));
    view.s = s; view.e = s + ns; draw(root);
  }

  function bind(root) {
    var chart = root.querySelector('.ic-chart'), svg = root.querySelector('.ic-svg'), tip = root.querySelector('.ic-tip');
    var drag = null;
    function idxAt(cx) {
      var g = root._g, span = view.e - view.s;
      return Math.max(view.s, Math.min(view.e, Math.round(view.s + (cx - g.L) / (g.W - g.L - g.R) * span)));
    }
    function hide() {
      tip.classList.remove('on');
      var c = svg.querySelector('.ic-cross'); if (c) { c.setAttribute('x1', -99); c.setAttribute('x2', -99); }
      var d = svg.querySelector('.ic-dots'); if (d) d.innerHTML = '';
    }
    function show(cx, cy) {
      var data = root._data, x = idxAt(cx), X = root._X, g = root._g, scales = root._scales, rel = root._rel, V = root._V;
      var cross = svg.querySelector('.ic-cross'), dots = svg.querySelector('.ic-dots');
      cross.setAttribute('x1', X(x)); cross.setAttribute('x2', X(x));
      var rows = '', dotHtml = '';
      data.lines.forEach(function (l) {
        var p = null; for (var j = l.pts.length - 1; j >= 0; j--) if (l.pts[j][0] <= x) { p = l.pts[j]; break; }
        if (!p || !scales[l.s.key]) return;
        rows += '<span class="d" style="background:' + l.s.color + '"></span><span class="n">' + esc(l.s.label) + '</span>'
          + '<span class="v">' + fmtNum(p[3]) + '</span><span class="p ' + (rel(l, p) >= 0 ? 'up' : 'down') + '">' + fmtPct(rel(l, p)) + '</span>';
        dotHtml += '<circle cx="' + X(x).toFixed(1) + '" cy="' + scales[l.s.key].Y(V(l, p)).toFixed(1) + '" r="4.5" fill="' + l.s.color + '" class="ic-dot"/>';
      });
      dots.innerHTML = dotHtml;
      tip.innerHTML = '<div class="t">' + fmtDate(data.axis[x]) + '<em>' + fmtDate(data.axis[view.s]) + ' 대비</em></div><div class="g">' + rows + '</div>';
      tip.classList.add('on');
      var w = tip.offsetWidth, h = tip.offsetHeight, left = X(x) + 16;
      if (left + w > g.W - g.R) left = X(x) - w - 16;
      tip.style.left = Math.max(4, left) + 'px';
      tip.style.top = Math.max(g.T, Math.min(g.H - g.B - h, cy - h / 2)) + 'px';
    }
    function pos(ev) { var r = svg.getBoundingClientRect(), t = ev.touches ? ev.touches[0] : ev; return [t.clientX - r.left, t.clientY - r.top]; }
    svg.addEventListener('mousemove', function (ev) {
      var p = pos(ev);
      if (drag) {
        var g = root._g, span = view.e - view.s, shift = Math.round((drag.x - p[0]) / (g.W - g.L - g.R) * span);
        var s = Math.max(0, Math.min(view.n - span, drag.s + shift));
        if (s !== view.s) { view.s = s; view.e = s + span; draw(root); }
        return;
      }
      show(p[0], p[1]);
    });
    svg.addEventListener('mousedown', function (ev) {
      if (view.e - view.s >= view.n) return;
      drag = { x: pos(ev)[0], s: view.s }; chart.classList.add('drag'); hide(); ev.preventDefault();
    });
    global.addEventListener('mouseup', function () { if (drag) { drag = null; chart.classList.remove('drag'); } });
    svg.addEventListener('mouseleave', function () { if (!drag) hide(); });
    svg.addEventListener('touchmove', function (ev) { var p = pos(ev); show(p[0], p[1]); }, { passive: true });
    svg.addEventListener('touchend', hide);
    svg.addEventListener('wheel', function (ev) {
      ev.preventDefault(); hide();
      zoom(root, ev.deltaY < 0 ? 0.8 : 1.25, idxAt(pos(ev)[0]));
    }, { passive: false });
    svg.addEventListener('dblclick', function () { view.s = 0; view.e = view.n; draw(root); });
    root.querySelector('.ic-zoom').addEventListener('click', function (ev) {
      var b = ev.target.closest('button'); if (!b) return; hide();
      if (b.dataset.z === 'reset') { view.s = 0; view.e = view.n; draw(root); } else zoom(root, b.dataset.z === 'in' ? 0.7 : 1.45);
    });
  }

  var CSS = '.index-compare{padding:4px 0 20px;font-variant-numeric:tabular-nums;--ic-muted:var(--np-muted,#8b93a1);--ic-line:var(--np-border,#eceef2)}'
    + '.index-compare header p,.ic-note{margin:0;color:var(--ic-muted);font-size:13px;line-height:1.6}'
    + '.ic-controls{display:flex;flex-wrap:wrap;gap:10px;align-items:center;margin:16px 0 14px}.ic-pick{display:flex;flex-wrap:wrap;gap:8px;margin-right:auto}'
    // 지도 앱 칩 형태 버튼(2026-12-17 사용자 지정): 흰 둥근 칩·옅은 그림자·색 아이콘, 선택은 테두리 강조
    + '.ic-pick label{position:relative;display:inline-flex;align-items:center;gap:7px;height:40px;padding:0 16px 0 9px;border:1.5px solid transparent;border-radius:999px;background:var(--np-surface,#fff);box-shadow:0 1px 2px rgba(15,23,42,.06),0 3px 10px rgba(15,23,42,.10);cursor:pointer;font-size:15px;font-weight:700;color:var(--ic-muted);transition:border-color .15s,color .15s,transform .1s}.ic-pick label:active{transform:scale(.97)}'
    + '.ic-pick label:has(input:checked){color:inherit;border-color:var(--c)}.ic-pick input{position:absolute;opacity:0;pointer-events:none}'
    + '.ic-ico{display:grid;place-items:center;width:24px;height:24px;border-radius:8px;background:var(--c);opacity:.35;transition:opacity .15s}.ic-pick label:has(input:checked) .ic-ico{opacity:1}.ic-ico svg{width:15px;height:15px;fill:none;stroke:#fff;stroke-width:2.2;stroke-linecap:round;stroke-linejoin:round}'
    + '.ic-period{display:inline-flex;gap:6px}'
    + '@media(max-width:640px){.ic-pick{flex:1 1 100%;flex-wrap:nowrap;overflow-x:auto;margin:-6px -4px 0;padding:6px 4px 8px;scrollbar-width:none}.ic-pick::-webkit-scrollbar{display:none}.ic-pick label{flex:none}}'
    + '.ic-period button{height:36px;min-width:44px;padding:0 14px;border:1.5px solid transparent;border-radius:999px;background:var(--np-surface,#fff);box-shadow:0 1px 2px rgba(15,23,42,.06),0 3px 10px rgba(15,23,42,.10);color:var(--ic-muted);cursor:pointer;font-size:14px;font-weight:700;transition:border-color .15s,color .15s}'
    + '.ic-period button.on{color:inherit;border-color:currentColor}'
    + '.ic-legend{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px;margin-bottom:12px}'
    + '.ic-card{display:grid;grid-template-columns:1fr auto;align-items:baseline;gap:4px 8px;padding:12px 14px;border:1px solid var(--ic-line);border-radius:14px;background:var(--np-surface,#fff)}'
    + '.ic-card .ic-name{grid-column:1/-1;display:flex;align-items:center;gap:6px;font-size:13px;font-weight:600;color:var(--ic-muted)}.ic-card i{width:8px;height:8px;border-radius:50%;background:var(--c)}'
    + '.ic-card strong{font-size:19px;font-weight:700;letter-spacing:-.01em}.ic-card b{font-size:13px;font-weight:700;text-align:right}'
    + '.index-compare .up{color:#e5484d}.index-compare .down{color:#2f6fed}'
    + '.ic-chart{position:relative;height:440px;border:1px solid var(--ic-line);border-radius:18px;background:var(--np-surface,#fff);overflow:hidden;cursor:crosshair;user-select:none;touch-action:pan-y}.ic-chart.drag{cursor:grabbing}'
    + '.ic-svg{display:block;max-width:none}.ic-line{fill:none;stroke-width:2.5;stroke-linejoin:round;stroke-linecap:round}.ic-grid{stroke:var(--ic-line);stroke-dasharray:3 4}.ic-zero{stroke:var(--ic-muted);stroke-dasharray:4 3;opacity:.7}'
    + '.ic-cross{stroke:var(--ic-muted);stroke-dasharray:3 3}.ic-dot{stroke:var(--np-surface,#fff);stroke-width:2}'
    + '.ic-tick{font-size:11.5px;fill:var(--ic-muted)}.ic-mdd{grid-column:1/-1;font-size:12px;color:var(--ic-muted)}.ic-tip .t em{margin-left:8px;font-style:normal;font-weight:500;opacity:.6;font-size:11px}.ic-sep{stroke:var(--ic-line);stroke-width:1}.ic-lane{font-size:12px;font-weight:700;paint-order:stroke;stroke:var(--np-surface,#fff);stroke-width:4px}.ic-pill text{font-size:11.5px;font-weight:700;fill:#fff}'
    + '.ic-empty{padding:48px;text-align:center;color:var(--ic-muted)}'
    + '.ic-tip{position:absolute;left:0;top:0;z-index:5;display:none;padding:10px 12px;border-radius:12px;background:rgba(17,20,27,.9);backdrop-filter:blur(8px);color:#fff;font-size:12.5px;line-height:1.4;box-shadow:0 8px 24px rgba(0,0,0,.18);pointer-events:none;white-space:nowrap}.ic-tip.on{display:block}'
    + '.ic-tip .t{margin-bottom:7px;font-weight:700;opacity:.75}.ic-tip .g{display:grid;grid-template-columns:8px auto auto auto;align-items:center;gap:6px 10px}'
    + '.ic-tip .d{width:8px;height:8px;border-radius:50%}.ic-tip .v,.ic-tip .p{text-align:right}.ic-tip .v{font-weight:700}.ic-tip .p{min-width:56px}.ic-tip .up{color:#ff7b7f}.ic-tip .down{color:#7aa7ff}'
    + '.ic-zoom{position:absolute;left:14px;top:12px;display:flex;gap:4px}.ic-zoom button{width:32px;height:32px;padding:0;border:0;border-radius:999px;background:var(--np-surface,#fff);box-shadow:0 1px 2px rgba(15,23,42,.06),0 3px 10px rgba(15,23,42,.10);color:inherit;font-size:15px;line-height:1;cursor:pointer}.ic-zoom button:hover{border-color:var(--ic-muted)}'
    + '.ic-range-label{position:absolute;left:116px;top:18px;font-size:12px;color:var(--ic-muted);pointer-events:none}.ic-note{margin-top:10px}'
    + '@media(max-width:640px){.ic-chart{height:340px}.ic-legend{grid-template-columns:repeat(2,1fr)}.ic-card strong{font-size:16px}.ic-range-label{display:none}}';

  function mount(container) {
    if (!document.getElementById('index-compare-css')) { var st = document.createElement('style'); st.id = 'index-compare-css'; st.textContent = CSS; document.head.appendChild(st); }
    document.title = document.title.replace(/증시검색|실시간 시세/g, '지수 비교');
    document.querySelectorAll('.post-single-title').forEach(function (t) { t.textContent = '지수 비교'; });
    container.innerHTML = '<section class="index-compare"><header><p>지수값은 지수별 칸에 나눠 각자의 흐름을, 등락률은 같은 축에서 성과를 비교합니다. 마우스 휠로 확대·축소, 끌어서 이동, 두 번 클릭하면 전체 보기입니다.</p></header>'
      + '<div class="ic-controls"><div class="ic-pick">' + SERIES.map(function (s) {
        return '<label style="--c:' + s.color + '"><input type="checkbox" value="' + s.key + '"' + (s.on ? ' checked' : '') + '><i class="ic-ico"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M2.5 11.5l3.5-4 3 2.5 4.5-6"/></svg></i>' + esc(s.label) + '</label>';
      }).join('') + '</div><div class="ic-mode ic-period"><button type="button" data-mode="level" class="on">지수값</button><button type="button" data-mode="pct">등락률</button></div><div class="ic-period ic-range">' + PERIODS.map(function (p) {
        return '<button type="button" data-m="' + p[1] + '"' + (p[1] === state.months ? ' class="on"' : '') + '>' + p[0] + '</button>';
      }).join('') + '</div></div><div class="ic-legend"></div><div class="ic-chart"><p class="ic-empty">불러오는 중…</p></div>'
      + '<p class="ic-note">한국·미국 휴장일은 직전 거래일 종가로 이어 그립니다. 최근 하루 이틀은 이력 갱신 시점에 따라 늦을 수 있습니다.</p></section>';
    var root = container.querySelector('.index-compare');
    root.querySelector('.ic-pick').addEventListener('change', function (e) {
      SERIES.forEach(function (s) { if (s.key === e.target.value) s.on = e.target.checked; });
      render(root);
    });
    root.querySelector('.ic-mode').addEventListener('click', function (e) {
      var b = e.target.closest('button'); if (!b) return;
      state.mode = b.dataset.mode;
      root.querySelectorAll('.ic-mode button').forEach(function (x) { x.classList.toggle('on', x === b); });
      render(root, true);
    });
    root.querySelector('.ic-range').addEventListener('click', function (e) {
      var b = e.target.closest('button'); if (!b) return;
      state.months = +b.dataset.m;
      root.querySelectorAll('.ic-range button').forEach(function (x) { x.classList.toggle('on', x === b); });
      render(root);
    });
    loadHistory().then(function (ok) {
      if (!ok) { root.querySelector('.ic-chart').innerHTML = '<p class="ic-empty">지수 이력을 불러오지 못했습니다.</p>'; return; }
      render(root);
    });
    var rt = null;
    global.addEventListener('resize', function () { clearTimeout(rt); rt = setTimeout(function () { draw(root); }, 120); });
  }

  global.IndexCompare = { mount: mount };
})(window);
