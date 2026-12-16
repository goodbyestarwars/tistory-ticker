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
  var state = { months: 12, rows: {}, mode: 'level' };  // level: 실제 지수값(0부터 같은 축, 사용자 지시 2026-12-17) / pct: 시작일 대비 등락률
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

  function render(root) {
    var chart = root.querySelector('.ic-chart'), legend = root.querySelector('.ic-legend');
    var data = buildData();
    if (!data.lines.length) { chart.innerHTML = '<p class="ic-empty">표시할 지수를 하나 이상 선택하세요.</p>'; legend.innerHTML = ''; return; }
    var W = 900, H = 420, L = 8, R = 56, T = 14, B = 28;
    var min = 0, max = 0;
    data.lines.forEach(function (l) { l.pts.forEach(function (p) { if (p[1] < min) min = p[1]; if (p[1] > max) max = p[1]; }); });
    var pad = (max - min) * 0.06 || 1; min -= pad; max += pad;
    var n = data.axis.length - 1 || 1;
    function X(x) { return L + (W - L - R) * x / n; }
    function Y(v) { return T + (H - T - B) * (max - v) / (max - min); }
    var step = Math.pow(10, Math.floor(Math.log10((max - min) / 5))), ticks = '';
    [1, 2, 5, 10].some(function (m) { if ((max - min) / (step * m) <= 7) { step *= m; return true; } return false; });
    for (var v = Math.ceil(min / step) * step; v <= max; v += step) {
      var y = Y(v).toFixed(1);
      ticks += '<line x1="' + L + '" x2="' + (W - R) + '" y1="' + y + '" y2="' + y + '" class="' + (Math.abs(v) < 1e-9 ? 'ic-zero' : 'ic-grid') + '"/>'
        + '<text x="' + (W - R + 6) + '" y="' + y + '" dy="4" class="ic-tick">' + (state.mode === 'level' ? Math.round(v).toLocaleString('ko-KR') : (v > 0 ? '+' : '') + (+v.toFixed(2)) + '%') + '</text>';
    }
    var xt = '';
    for (var k = 0; k < 5; k++) {
      var xi = Math.round(n * k / 4), d = data.axis[xi];
      if (d) xt += '<text x="' + X(xi).toFixed(1) + '" y="' + (H - 8) + '" text-anchor="' + (k === 0 ? 'start' : k === 4 ? 'end' : 'middle') + '" class="ic-tick">' + fmtDate(d) + '</text>';
    }
    var paths = data.lines.map(function (l) {
      return '<path d="' + l.pts.map(function (p, j) { return (j ? 'L' : 'M') + X(p[0]).toFixed(1) + ' ' + Y(p[1]).toFixed(1); }).join('')
        + '" stroke="' + l.s.color + '" class="ic-line"/>';
    }).join('');
    chart.innerHTML = '<svg viewBox="0 0 ' + W + ' ' + H + '" preserveAspectRatio="none" role="img" aria-label="지수 비교">'
      + ticks + xt + paths + '<line class="ic-cross" y1="' + T + '" y2="' + (H - B) + '" x1="-9" x2="-9"/></svg><div class="ic-tip" hidden></div>';
    legend.innerHTML = data.lines.map(function (l) {
      var p = l.pts[l.pts.length - 1], v = p[4];
      return '<span><i style="background:' + l.s.color + '"></i>' + esc(l.s.label) + ' <em>' + p[3].toLocaleString('ko-KR', { maximumFractionDigits: 2 }) + '</em> <b class="' + (v >= 0 ? 'up' : 'down') + '">' + (v >= 0 ? '+' : '') + v.toFixed(2) + '%</b></span>';
    }).join('') + '<small>기준 ' + fmtDate(data.axis[0]) + ' ~ ' + fmtDate(data.axis[n]) + ' · 일봉 종가</small>';

    var svg = chart.querySelector('svg'), cross = svg.querySelector('.ic-cross'), tip = chart.querySelector('.ic-tip');
    function move(ev) {
      var rect = svg.getBoundingClientRect(), cx = (ev.touches ? ev.touches[0].clientX : ev.clientX) - rect.left;
      var x = Math.max(0, Math.min(n, Math.round(((cx / rect.width) * W - L) / (W - L - R) * n)));
      cross.setAttribute('x1', X(x)); cross.setAttribute('x2', X(x));
      var html = '<strong>' + fmtDate(data.axis[x]) + '</strong>';
      data.lines.forEach(function (l) {
        var p = null; l.pts.some(function (q) { if (q[0] <= x) { p = q; return false; } return true; });
        if (p) html += '<div><i style="background:' + l.s.color + '"></i>' + esc(l.s.label) + ' <b>' + (p[4] >= 0 ? '+' : '') + p[4].toFixed(2) + '%</b> <small>' + p[3].toLocaleString('ko-KR', { maximumFractionDigits: 2 }) + '</small></div>';
      });
      tip.innerHTML = html; tip.hidden = false;
      tip.style.left = Math.min(cx + 12, rect.width - tip.offsetWidth - 4) + 'px';
    }
    svg.addEventListener('mousemove', move);
    svg.addEventListener('touchmove', move, { passive: true });
    svg.addEventListener('mouseleave', function () { tip.hidden = true; cross.setAttribute('x1', -9); cross.setAttribute('x2', -9); });
  }

  var CSS = '.index-compare{padding:4px 0 20px}.index-compare header h2{margin:0 0 4px;font-size:20px}.index-compare header p,.ic-note{margin:0;color:var(--np-muted,#6b7280);font-size:13px}'
    + '.ic-controls{display:flex;flex-wrap:wrap;gap:10px;justify-content:space-between;margin:14px 0 8px}.ic-pick,.ic-period{display:flex;flex-wrap:wrap;gap:6px}'
    + '.ic-pick label{display:inline-flex;align-items:center;gap:6px;padding:6px 12px;border:1px solid var(--np-border,#e5e7eb);border-radius:999px;cursor:pointer;font-size:14px}'
    + '.ic-pick label:has(input:checked){border-color:var(--c);box-shadow:inset 0 0 0 1px var(--c)}.ic-pick input{accent-color:var(--c);margin:0}'
    + '.ic-period button{padding:6px 11px;border:1px solid var(--np-border,#e5e7eb);border-radius:8px;background:transparent;color:inherit;cursor:pointer;font-size:13px}.ic-period button.on{background:#0f5c55;border-color:#0f5c55;color:#fff}'
    + '.ic-legend{display:flex;flex-wrap:wrap;gap:14px;align-items:center;margin:6px 0;font-size:14px}.ic-legend i,.ic-tip i{display:inline-block;width:10px;height:3px;border-radius:2px;margin-right:5px;vertical-align:middle}.ic-legend em{font-style:normal;color:var(--np-muted,#6b7280)}.ic-legend small{color:var(--np-muted,#6b7280);margin-left:auto}'
    + '.ic-legend .up{color:#e5484d}.ic-legend .down{color:#3b82f6}.ic-chart{position:relative;height:420px;border:1px solid var(--np-border,#e5e7eb);border-radius:12px;background:var(--np-surface,#fff);overflow:hidden}'
    + '.ic-chart svg{width:100%;height:100%;display:block}.ic-line{fill:none;stroke-width:2;vector-effect:non-scaling-stroke}.ic-grid{stroke:rgba(128,128,128,.15)}.ic-zero{stroke:rgba(128,128,128,.55);stroke-dasharray:4 3}.ic-cross{stroke:rgba(128,128,128,.5)}'
    + '.ic-tick{font-size:11px;fill:var(--np-muted,#6b7280)}.ic-empty{padding:40px;text-align:center;color:var(--np-muted,#6b7280)}'
    + '.ic-tip{position:absolute;top:10px;padding:8px 10px;border-radius:8px;background:rgba(17,24,39,.92);color:#fff;font-size:12px;pointer-events:none;white-space:nowrap}.ic-tip div{margin-top:3px}.ic-tip small{opacity:.7}.ic-note{margin-top:8px}'
    + '@media(max-width:640px){.ic-chart{height:300px}.ic-legend small{margin-left:0;width:100%}}';

  function mount(container) {
    if (!document.getElementById('index-compare-css')) { var st = document.createElement('style'); st.id = 'index-compare-css'; st.textContent = CSS; document.head.appendChild(st); }
    document.title = document.title.replace(/증시검색|실시간 시세/g, '지수 비교');
    document.querySelectorAll('.post-single-title').forEach(function (t) { t.textContent = '지수 비교'; });
    container.innerHTML = '<section class="index-compare"><header><p>실제 지수값을 같은 축에 그려 크기를 한눈에 비교합니다. [등락률]을 누르면 시작일 대비 수익률로 봅니다.</p></header>'
      + '<div class="ic-controls"><div class="ic-pick">' + SERIES.map(function (s) {
        return '<label style="--c:' + s.color + '"><input type="checkbox" value="' + s.key + '"' + (s.on ? ' checked' : '') + '> ' + esc(s.label) + '</label>';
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
      render(root);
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
  }

  global.IndexCompare = { mount: mount };
})(window);
