/* 홈 "국내 시장" 카드 하단 업종 로테이션 정보 스트립 (2026-10-04)
   서버(/sector-rotation)가 일봉 확정값으로 계산해 둔 결과만 읽는다. 브라우저는 계산하지 않고,
   장 마감 후에만 값이 바뀌므로 한 번 읽고 10분마다 다시 확인한다. */
(function (global) {
  'use strict';
  function createInstance() {

  var API = 'https://goodbyestar.cloud/sector-rotation';
  // 2026-10-04 사용자 요청("미국장에도 넣어줘"): 홈이 미국 시장일 때(host data-us="1")는 SPDR 섹터 ETF 11개를
  // SPY 대비로 분류한 /us-sector-rotation을 읽는다. 응답 모양은 국내판과 같다.
  var US_API = 'https://goodbyestar.cloud/us-sector-rotation';
  var US_HELP = 'S&P500 섹터 ETF 11개(XLK·XLF 등)를 SPY 대비 상대강도, 최근 5일 순위 변화, 거래대금 강도, ETF가 자기 20일 평균 위에 있는지로 유입 · 주도 · 둔화 · 이탈 단계로 구분합니다. 미국 일봉 종가 기준입니다.';
  var CSS = ((typeof NineAsset !== 'undefined' && NineAsset.base) || 'https://goodbyestarwars.github.io/tistory-ticker/') + 'css/home-sector-rotation.css?v=20261226-six-four';
  var COLUMNS = [
    { key: 'emerging', label: '유입', desc: '새롭게 강해지는 업종', cls: 'is-emerging' },
    { key: 'leading', label: '주도', desc: '시장을 이끄는 업종', cls: 'is-leading' },
    { key: 'weakening', label: '둔화', desc: '강도가 약해지는 업종', cls: 'is-weakening' },
    { key: 'lagging', label: '이탈', desc: '관심에서 멀어지는 업종', cls: 'is-lagging' }
  ];
  var PER_COLUMN = 3, PER_COLUMN_WIDE = 5;   // 2026-12-26: 지도 옆 목록은 넓은 화면에서 5개(지도 높이만큼 채운다), 좁은 화면은 3개.
  function wideChart() { return !!host && host.getAttribute('data-hsr-chart') === '1' && !(global.matchMedia && global.matchMedia('(max-width: 760px)').matches); }
  var HELP = '사이트 공통 세부 섹터의 구성종목 기준입니다. 공개 표준 업종을 쉬운 이름으로 바꾸고 확인된 주력 사업을 반영한 표시 분류입니다. 공식 업종·당시 구성종목 복원과 다릅니다. 시장 대비 상대강도, 최근 5일 순위 변화, 업종 내부 확산도와 거래대금을 종합해 유입 · 주도 · 둔화 · 이탈 단계로 구분합니다. 일봉 종가 확정 기준이며 장중에는 바뀌지 않습니다.';
  var PHASE_LABEL = { EMERGING: '유입', LEADING: '주도', WEAKENING: '둔화', LAGGING: '이탈', NEUTRAL: '중립' };
  var hotListening = false;
  var data = null, period = 5, timer = null, resizeObserver = null, mutationObserver = null, alignmentObserver = null;
  var host = null;
  var cache = {};
  var camera = { k: 1, x: .5, y: .5 }, cameraMarket = null, suppressPointUntil = 0;
  function isUs() { return !!host && host.getAttribute('data-us') === '1'; }

  function esc(s) { return global.NineUI.escapeHtml(s); }

  // 순위는 숫자가 작을수록 좋다. 서버가 (과거 순위 - 현재 순위)로 줘서 양수 = 순위 상승(↑)이다.
  function changeText(n) {
    if (n == null) return '·';
    if (n > 0) return '↑' + n;
    if (n < 0) return '↓' + Math.abs(n);
    return '–';
  }
  function changeCls(n) { return n > 0 ? 'is-up' : (n < 0 ? 'is-down' : 'is-flat'); }
  function pct(v, d) { return global.NineUI.signedPercent(v, { digits: d == null ? 1 : d }); }
  function ratio(v) { return v == null ? '-' : Math.round(v * 100) + '%'; }

  function ensureCss() {
    if (document.querySelector('link[data-rotation-css]')) return;
    var link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = CSS;
    link.setAttribute('data-rotation-css', '1');
    document.head.appendChild(link);
  }

  // 오늘 HOT은 오늘 장중 값이므로 과거 날짜·미국 화면에서는 강조하지 않는다.
  function hotSectorName() {
    var name = typeof window.__nineHotSector === 'string' && data && !isUs() && !data.historical && !(host && host.hasAttribute('data-hsr-date')) ? window.__nineHotSector : '';
    if (!name || !window.__nineHotRelated) return name;
    var exact = ['emerging','leading','weakening','lagging','neutral'].some(function (key) {
      return (data[key] || []).some(function (item) { return item.sector === name; });
    });
    return exact && !window.__nineHotStock ? name : window.__nineHotRelated;
  }

  function dateLabel(d) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(d || '');
    return m ? (m[2] + '.' + m[3]) : '';
  }

  function groupHtml(col) {
    var all = data[col.key] || [], items = all.slice(0, host.getAttribute('data-hsr-chart') === '1' ? PER_COLUMN_WIDE : PER_COLUMN), hotName = hotSectorName();
    // 2026-12-09: 지도에서 강조한 HOT 섹터가 이 단계의 상위 N개 밖이면 목록 끝에 덧붙여 지도와 목록을 맞춘다.
    var hotIt = hotName ? all.filter(function (it) { return it.sector === hotName; })[0] : null;
    if (hotIt && items.indexOf(hotIt) < 0) items = items.concat([hotIt]);
    var rows = items.length ? items.map(function (it, i) {
      return '<button type="button" class="hsr-item' + (i === 0 ? ' is-first' : '') + (it === hotIt ? ' is-hot' : i >= PER_COLUMN ? ' is-extra' : '') + '" data-sector="' + esc(it.sector) + '">'
        + '<span class="hsr-name">' + (it === hotIt ? '🔥 ' : '') + esc(it.sector.replace(/\//g, '·')) + (it.ticker ? ' <small class="hsr-ticker">' + esc(it.ticker) + '</small>' : '') + '</span>'
        + '<span class="hsr-chg ' + changeCls(it.rankChange5d) + '">' + changeText(it.rankChange5d) + '</span></button>';
    }).join('') : '<div class="hsr-empty"><b>—</b><span>해당 업종 없음</span></div>';
    var icons = { emerging: 'rise', leading: 'star', weakening: 'slow', lagging: 'fall' };
    return '<div class="hsr-col ' + col.cls + '" data-hsr-phase="' + col.key + '"><div class="hsr-col-head"><div class="hsr-phase"><span class="hsr-phase-icon" aria-hidden="true">' + window.NineUI.icon(icons[col.key]) + '</span>' + col.label + '</div>'
      + '<p>' + col.desc + '</p></div><div class="hsr-list">' + rows + '</div></div>';
  }

  // 2026-12-05 사용자 요청("업종 로테이션을 시각적으로"): 증시온도에서만(host data-hsr-chart="1") 4분면 지도를 단계 목록 위에 그린다.
  // 가로 = 20일 시장 대비 상대수익(중기 강도), 세로 = 5일 시장 대비 상대수익(최근 흐름). 점 색은 좌표의 사분면을 나타내며, 단계 분류는 오른쪽 목록에 표시한다.
  // 위치는 서버 값(rs20·rs5)만 쓴다. 값이 없는 업종은 그리지 않는다(0으로 두지 않는다). 홈 화면은 기존 목록만 유지한다.
  var PHASE_CLS = { EMERGING: 'is-emerging', LEADING: 'is-leading', WEAKENING: 'is-weakening', LAGGING: 'is-lagging', NEUTRAL: 'is-neutral' };
  function chartHtml(width) {
    var pts = [];
    ['emerging', 'leading', 'weakening', 'lagging', 'neutral'].forEach(function (k) {
      (data[k] || []).forEach(function (it) {
        var x = Number(it.rs20), y = Number(it.rs5);
        if (it.rs20 != null && it.rs5 != null && isFinite(x) && isFinite(y)) pts.push({ it: it, x: x, y: y });
      });
    });
    if (pts.length < 3) return '';
    // 화면 폭 그대로의 좌표계를 써서 모바일에서도 글자가 줄어들지 않게 한다.
    var W = Math.max(240, Math.min(1300, width || (host && host.clientWidth) || 760)), H = W < 420 ? 300 : Math.round(Math.max(380, Math.min(720, W * .68))), P = 18, PY = 26;
    var mx = Math.max.apply(null, pts.map(function (p) { return Math.abs(p.x); })) || 1;
    var my = Math.max.apply(null, pts.map(function (p) { return Math.abs(p.y); })) || 1;
    function sx(v) { return P + (v / mx + 1) / 2 * (W - 2 * P); }
    function sy(v) { return PY + (1 - (v / my + 1) / 2) * (H - 2 * PY); }
    // 오늘 HOT은 오늘 장중 값이므로 과거 날짜·미국 화면에서는 강조하지 않는다.
    var hotName = hotSectorName();
    var hot = hotName ? pts.filter(function (p) { return p.it.sector === hotName; })[0] : null;
    if (hot) pts = [hot].concat(pts.filter(function (p) { return p !== hot; }));  // 이름표 자리를 HOT 섹터가 먼저 잡는다.
    var labelled = pts.slice().sort(function (a, b) { return (Math.abs(b.x) / mx + Math.abs(b.y) / my) - (Math.abs(a.x) / mx + Math.abs(a.y) / my); }).slice(0, 12);
    var placed = [];   // 이름표 후보 위치(옆·반대편·위·아래) 중 다른 이름표·점과 겹치지 않는 첫 자리에 둔다. 모두 막히면 점만 둔다(눌러서 확인).
    function free(x0, y0, w, self) {
      if (x0 < 2 || x0 + w > W - 2 || y0 < 2 || y0 + 14 > H - 2) return false;
      // HOT 이름표는 밀집 구간에서도 보여야 하므로 다른 점 위에는 겹쳐 둔다(글자 테두리로 읽힘).
      return !placed.some(function (b) { return x0 < b[0] + b[2] && b[0] < x0 + w && Math.abs(b[1] - y0) < 15; })
        && (self === hot || !pts.some(function (q) { var qx = sx(q.x), qy = sy(q.y); return q !== self && qx > x0 - 5 && qx < x0 + w + 5 && qy > y0 - 5 && qy < y0 + 19; }));
    }
    var dots = pts.map(function (p) {
      var name = p.it.sector.replace(/\//g, '·'), cx = sx(p.x), cy = sy(p.y), label = '', isHot = p === hot;
      if (isHot) name = '🔥 ' + name + (window.__nineHotStock ? ' · 업종 내 HOT 종목 · ' : ' HOT · ') + (PHASE_LABEL[p.it.phase] || '중립');
      if (isHot || labelled.indexOf(p) >= 0) {
        var w = name.length * 12 + 4, right = p.x <= mx * 0.55;
        var cands = [[right ? cx + 8 : cx - 8 - w, cy - 8, right ? 'start' : 'end'], [right ? cx - 8 - w : cx + 8, cy - 8, right ? 'end' : 'start'],
          [cx - w / 2, cy - 22, 'middle'], [cx - w / 2, cy + 7, 'middle']];
        if (isHot) cands = cands.concat([[cx - w / 2, cy - 36, 'middle'], [cx - w / 2, cy + 21, 'middle']]);
        for (var c = 0; c < cands.length; c++) {
          var k = cands[c];
          if (!free(k[0], k[1], w, p)) continue;
          placed.push([k[0], k[1], w]);
          var tx = k[2] === 'start' ? k[0] : k[2] === 'end' ? k[0] + w : cx;
          label = '<text x="' + tx.toFixed(1) + '" y="' + (k[1] + 12).toFixed(1) + '" text-anchor="' + k[2] + '">' + esc(name) + '</text>';
          break;
        }
      }
      var quadrant = p.x > 0 && p.y > 0 ? 'is-quadrant-up' : p.x < 0 && p.y < 0 ? 'is-quadrant-down' : 'is-quadrant-neutral';
      return '<g class="hsr-pt ' + quadrant + ' ' + (PHASE_CLS[p.it.phase] || 'is-neutral') + (isHot ? ' is-hot' : '') + '" role="button" tabindex="0" aria-label="' + esc(name + ' 상세 보기') + '" data-sector="' + esc(p.it.sector) + '"><title>' + esc(name + ' · 5일 ' + pct(p.y) + ' · 20일 ' + pct(p.x)) + '</title>'
        + '<circle cx="' + cx.toFixed(1) + '" cy="' + cy.toFixed(1) + '" r="' + (isHot ? 7 : 5) + '"></circle>' + label + '</g>';
    });
    if (hot) dots.push(dots.shift());  // 강조 점은 맨 위에 그린다.
    dots = dots.join('');
    var cx0 = sx(0), cy0 = sy(0);
    return '<div class="hsr-map"><svg viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="업종 로테이션 4분면 지도">'
      + '<rect class="hsr-q is-lead" x="' + cx0 + '" y="0" width="' + (W - cx0) + '" height="' + cy0 + '"></rect>'
      + '<rect class="hsr-q is-emerge" x="0" y="0" width="' + cx0 + '" height="' + cy0 + '"></rect>'
      + '<rect class="hsr-q is-weak" x="' + cx0 + '" y="' + cy0 + '" width="' + (W - cx0) + '" height="' + (H - cy0) + '"></rect>'
      + '<rect class="hsr-q is-lag" x="0" y="' + cy0 + '" width="' + cx0 + '" height="' + (H - cy0) + '"></rect>'
      + '<line class="hsr-axis" x1="0" x2="' + W + '" y1="' + cy0 + '" y2="' + cy0 + '"></line><line class="hsr-axis" x1="' + cx0 + '" x2="' + cx0 + '" y1="0" y2="' + H + '"></line>'
      + '<text class="hsr-qlabel" x="' + (W - 6) + '" y="14" text-anchor="end">강하고 더 강해짐</text>'
      + '<text class="hsr-qlabel" x="6" y="14">약했지만 살아나는 중</text>'
      + '<text class="hsr-qlabel" x="' + (W - 6) + '" y="' + (H - 6) + '" text-anchor="end">강했지만 식는 중</text>'
      + '<text class="hsr-qlabel" x="6" y="' + (H - 6) + '">약하고 더 약해짐</text>'
      + dots + '</svg>'
      + '<p class="hsr-map-note">' + (hot ? '🔥 오늘 HOT ' + esc(window.__nineHotStock || window.__nineHotSector) + (hotName !== window.__nineHotSector ? ' · 관련 업종 ' + esc(hotName) : '') + ' · 지도 위치는 ' + esc(String(data.date || '').slice(5).replace('-', '.')) + ' 종가까지의 5·20일 흐름이라 서로 다를 수 있습니다.<br>' : hotName ? '🔥 오늘 HOT ' + esc(window.__nineHotStock || window.__nineHotSector) + ' · 이 업종의 로테이션 좌표가 없습니다.<br>' : '') + '가로 20일 · 세로 5일 시장 대비 상대수익<br>'
      + '점 색은 오른쪽 목록 단계와 같습니다: <span class="hsr-key is-emerging">유입</span> <span class="hsr-key is-leading">주도</span> <span class="hsr-key is-weakening">둔화</span> <span class="hsr-key is-lagging">이탈</span> <span class="hsr-key is-neutral">중립</span>. 목록은 단계별 상위 ' + (wideChart() ? PER_COLUMN_WIDE : PER_COLUMN) + '개, 중립은 목록 없음.<br>실제 자금 유입·유출액이 아닙니다. 점을 누르면 상세가 열립니다.</p></div>';
  }

  function renderChart() {
    if (alignmentObserver) { alignmentObserver.disconnect(); alignmentObserver = null; }
    var visual = host && host.querySelector('.hsr-visual');
    if (!visual) return;
    var chart = chartHtml(visual.clientWidth);
    visual.innerHTML = chart ? '<div class="hsr-chart-frame"><div class="hsr-map-controls" aria-label="지도 확대 축소"><span>휠로 확대·축소 · 확대한 뒤 드래그로 이동</span><div class="hsr-map-actions"><button type="button" data-hsr-zoom="out" aria-label="지도 축소">−</button><output data-hsr-zoom-level aria-live="polite"></output><button type="button" data-hsr-zoom="in" aria-label="지도 확대">＋</button><button type="button" data-hsr-zoom="reset">초기화</button></div></div>' + chart + '</div>' : '<p class="hsr-map-empty">지도를 표시할 상대수익 자료가 부족합니다.</p>';
    var svg = visual.querySelector('.hsr-map svg');
    if (!svg) return;
    function alignPlotTop() {
      var layout = host && host.querySelector('.hsr-layout');
      if (!layout || !svg.isConnected) return;
      // PC 화면은 html zoom이 걸려 측정값이 배율만큼 줄어 있으므로 CSS px로 되돌린다.
      var plot = svg.getBoundingClientRect(), box = layout.getBoundingClientRect(), scale = box.width / layout.offsetWidth || 1;
      var offset = (plot.top - box.top) / scale;
      layout.style.setProperty('--hsr-plot-height', plot.height / scale + 'px');
      layout.style.setProperty('--hsr-plot-offset', Math.max(0, offset) + 'px');
    }
    alignPlotTop();
    if (typeof ResizeObserver === 'function') { alignmentObserver = new ResizeObserver(alignPlotTop); alignmentObserver.observe(visual.querySelector('.hsr-chart-frame')); }
    // The existing force-map viewport is Canvas-specific; this component keeps
    // its SVG viewBox camera local and leaves source RS coordinates untouched.
    var W = svg.viewBox.baseVal.width, H = svg.viewBox.baseVal.height, drag = null;
    function apply() {
      var edge = .5 / camera.k;
      // 2026-12-20: 100% 아래(최소 50%)로 줄이면 전체를 가운데에 둔다.
      if (camera.k <= 1) { camera.x = .5; camera.y = .5; }
      else {
        camera.x = Math.max(edge, Math.min(1 - edge, camera.x));
        camera.y = Math.max(edge, Math.min(1 - edge, camera.y));
      }
      svg.setAttribute('viewBox', [(camera.x - edge) * W, (camera.y - edge) * H, W / camera.k, H / camera.k].join(' '));
      svg.setAttribute('data-zoom', camera.k.toFixed(3));
      visual.querySelector('[data-hsr-zoom-level]').textContent = Math.round(camera.k * 100) + '%';
      svg.classList.toggle('is-zoomed', camera.k > 1);
      // 세로 스크롤은 그대로 두고, 두 손가락은 페이지 확대 대신 지도 확대·축소로 받는다.
      svg.style.touchAction = camera.k > 1 ? 'none' : 'pan-y';
    }
    svg.__hsrZoom = function (factor, u, v) {
      u = u == null ? .5 : u; v = v == null ? .5 : v;
      var k = Math.max(.5, Math.min(8, camera.k * factor));
      camera.x += (u - .5) * (1 / camera.k - 1 / k);
      camera.y += (v - .5) * (1 / camera.k - 1 / k);
      camera.k = k; apply();
    };
    svg.addEventListener('wheel', function (event) {
      if (event.ctrlKey || event.metaKey || !event.deltaY) return;
      event.preventDefault();
      var rect = svg.getBoundingClientRect(), delta = event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? rect.height : 1);
      svg.__hsrZoom(Math.exp(-Math.max(-120, Math.min(120, delta)) * .002), (event.clientX - rect.left) / rect.width, (event.clientY - rect.top) / rect.height);
    }, { passive: false });
    // 두 손가락 확대·축소(2026-12-20): 손가락 사이 거리 비율만큼 두 손가락 가운데를 기준으로 배율을 바꾼다.
    var touches = {}, pinch = null;
    function pinchState() {
      var ids = Object.keys(touches);
      if (ids.length !== 2) return null;
      var a = touches[ids[0]], b = touches[ids[1]], rect = svg.getBoundingClientRect();
      return { d: Math.hypot(a.x - b.x, a.y - b.y), u: ((a.x + b.x) / 2 - rect.left) / rect.width, v: ((a.y + b.y) / 2 - rect.top) / rect.height };
    }
    svg.addEventListener('pointerdown', function (event) {
      if (event.pointerType === 'touch') {
        touches[event.pointerId] = { x: event.clientX, y: event.clientY };
        pinch = pinchState();
        if (pinch) { drag = null; return; }
      }
    });
    svg.addEventListener('pointermove', function (event) {
      if (!touches[event.pointerId]) return;
      touches[event.pointerId] = { x: event.clientX, y: event.clientY };
      var now = pinchState();
      if (!now || !pinch || !pinch.d) return;
      if (event.cancelable) event.preventDefault();
      svg.__hsrZoom(now.d / pinch.d, now.u, now.v);
      suppressPointUntil = Date.now() + 250;
      pinch = now;
    });
    function dropTouch(event) { delete touches[event.pointerId]; pinch = pinchState(); }
    svg.addEventListener('pointerup', dropTouch); svg.addEventListener('pointercancel', dropTouch);
    svg.addEventListener('pointerdown', function (event) {
      if (event.button !== 0 || camera.k <= 1 || pinch) return;
      drag = { id: event.pointerId, x: event.clientX, y: event.clientY, cx: camera.x, cy: camera.y, moved: false };
    });
    svg.addEventListener('pointermove', function (event) {
      if (!drag || event.pointerId !== drag.id || pinch) return;
      var dx = event.clientX - drag.x, dy = event.clientY - drag.y;
      if (!drag.moved && Math.hypot(dx, dy) < 4) return;
      drag.moved = true;
      if (!svg.hasPointerCapture(event.pointerId)) svg.setPointerCapture(event.pointerId);
      var rect = svg.getBoundingClientRect();
      camera.x = drag.cx - dx / rect.width / camera.k; camera.y = drag.cy - dy / rect.height / camera.k;
      svg.classList.add('is-panning'); apply();
    });
    function release(event) {
      if (!drag || event.pointerId !== drag.id) return;
      if (drag.moved) suppressPointUntil = Date.now() + 250;
      if (svg.hasPointerCapture(event.pointerId)) svg.releasePointerCapture(event.pointerId);
      svg.classList.remove('is-panning'); drag = null;
    }
    svg.addEventListener('pointerup', release); svg.addEventListener('pointercancel', release);
    svg.addEventListener('pointerleave', function () { if (drag && !drag.moved) drag = null; });
    apply();
  }

  function render() {
    if (!host || !data) return;
    if (!data.available) {
      if (host.hasAttribute('data-hsr-date')) { host.hidden=false; host.removeAttribute('aria-busy'); host.innerHTML='<h3 class="hsr-title-row">업종 로테이션</h3>'+periodControls()+'<p class="hsr-note">'+esc(data.reason || '선택일 기록이 없습니다.')+'</p>'; }
      else host.hidden=true;
      return;
    }
    var us = data.market === 'us';
    if (cameraMarket !== us) { cameraMarket = us; camera = { k: 1, x: .5, y: .5 }; }
    var help = us ? US_HELP : HELP + ' 선택 기간 ' + period + '일, 비교 상대수익 ' + (data.referencePeriod || 20) + '일, 순위 변화는 직전 5거래일 기준입니다.';
    host.removeAttribute('aria-busy');
    host.hidden = false;   // 4분면 지도가 실제 폭(clientWidth)을 읽을 수 있도록 먼저 보이게 한다.
    host.innerHTML = '<div class="hsr-head"><div><div class="hsr-title-row"><strong>' + (us ? '미국 업종 로테이션' : '업종 로테이션') + '</strong>'
      + (document.body && document.body.id === 'tt-body-index' ? '' : '<button type="button" class="hsr-help" aria-label="업종 로테이션 설명" title="' + esc(help) + '" data-hsr-help>ⓘ</button>') + '</div>'
      + '<p class="hsr-desc">' + (us ? 'S&P500 섹터 ETF를 SPY 대비 상대강도와 최근 순위 변화로 분류합니다.' : '선택 기간의 시장 대비 수익률과 직전 5거래일 순위 변화로 업종 흐름을 분류합니다.') + '</p></div>'
      + '<span class="hsr-meta">' + (us ? 5 : period) + '일 기준 · ' + esc(dateLabel(data.date)) + (us ? ' 미국' : '') + ' 종가' + (data.final ? '' : ' (잠정)') + '</span></div>'
      + periodControls()
      + '<div class="hsr-help-pop" data-hsr-pop hidden>' + esc(help) + '</div>'
      + (host.getAttribute('data-hsr-chart') === '1' ? '<div class="hsr-layout"><div class="hsr-visual" aria-label="업종 흐름 지도"></div>' : '')
      + '<div class="hsr-grid" aria-label="유입 주도 둔화 이탈 업종">' + COLUMNS.map(groupHtml).join('') + '</div>'
      + (host.getAttribute('data-hsr-chart') === '1' ? '</div>' : '')
      + (host.hasAttribute('data-hsr-date') ? '<p class="hsr-note">선택일까지 저장된 일봉을 현재 공통 업종 구성으로 재계산했습니다. 당시 구성종목 복원과 실제 자금 유입액이 아닙니다.</p>' : '')
      + '<div class="hsr-detail" data-hsr-detail hidden></div>';
    renderChart();
    host.hidden = false;
  }

  function find(sector) {
    var found = null;
    ['emerging', 'leading', 'weakening', 'lagging', 'neutral'].forEach(function (k) {
      (data[k] || []).forEach(function (it) { if (it.sector === sector) found = it; });
    });
    return found;
  }

  function showDetail(sector) {
    var box = host.querySelector('[data-hsr-detail]');
    var it = find(sector);
    if (!box || !it) return;
    if (!box.hidden && box.getAttribute('data-sector') === sector) { box.hidden = true; return; }
    function row(label, value) { return '<div><small>' + label + '</small><b>' + value + '</b></div>'; }
    box.setAttribute('data-sector', sector);
    if (data.market === 'us') {
      box.innerHTML = '<div class="hsr-detail-head"><strong>' + esc(sector) + (it.ticker ? ' · ' + esc(it.ticker) : '') + '</strong><span>' + PHASE_LABEL[it.phase] + '</span>'
        + '<button type="button" class="hsr-close" aria-label="닫기">✕</button></div>'
        + '<div class="hsr-detail-grid">'
        + row('현재 순위', it.rank + '위')
        + row('5일 전', it.rank5DaysAgo == null ? '-' : it.rank5DaysAgo + '위')
        + row('순위 변화', '<em class="' + changeCls(it.rankChange5d) + '">' + changeText(it.rankChange5d) + '</em>')
        + row('5일 수익률', pct(it.return5d))
        + row('5일 SPY 대비', pct(it.rs5))
        + row('20일 SPY 대비', pct(it.rs20))
        + row('20일 평균 위', it.aboveMa20 == null ? '-' : (it.aboveMa20 ? '예' : '아니오'))
        + row('거래대금 강도', it.tradingValueRatio == null ? '-' : it.tradingValueRatio.toFixed(2) + '배')
        + '</div><div class="hsr-note">섹터 ETF 종가 기준 SPY 대비 상대수익. 투자 권유가 아닙니다.</div>';
      box.hidden = false;
      return;
    }
    box.innerHTML = '<div class="hsr-detail-head"><strong>' + esc(sector) + '</strong><span>' + PHASE_LABEL[it.phase] + '</span>'
      + '<button type="button" class="hsr-close" aria-label="닫기">✕</button></div>'
      + '<div class="hsr-detail-grid">'
      + row('현재 순위', it.rank + '위')
      + row('5일 전', it.rank5DaysAgo == null ? '-' : it.rank5DaysAgo + '위')
      + row('순위 변화', '<em class="' + changeCls(it.rankChange5d) + '">' + changeText(it.rankChange5d) + '</em>')
      + row(period + '일 상대수익', pct(it.periodRelative == null ? it.rs5 : it.periodRelative))
      + row((data.referencePeriod || 20) + '일 상대수익', pct(it.referenceRelative == null ? it.rs20 : it.referenceRelative))
      + row('상승 종목 비율', ratio(it.breadthUpRatio))
      + row('20MA 위 종목', ratio(it.breadthAboveMA20))
      + row('거래대금 강도', it.tradingValueRatio == null ? '-' : it.tradingValueRatio.toFixed(2) + '배')
      + row('구성 종목', it.memberCount == null ? '-' : it.memberCount + '종목' + (it.memberCount < 3 ? ' (표본 적음)' : ''))
      + '</div><div class="hsr-leaders" data-hsr-leaders></div>'
      + '<div class="hsr-note">시장 대비 상대수익 기준(업종 구성종목 수익률의 중앙값). 투자 권유가 아닙니다.</div>';
    box.hidden = false;
    if (period !== 5 || host.hasAttribute('data-hsr-date')) return; // Period details use this response; legacy leaders are explicitly 5-day only.
    window.NineHttp.json(API + '/' + encodeURIComponent(sector)).then(function (env) {
      var d = env && env.data ? env.data : env;
      var el = box.querySelector('[data-hsr-leaders]');
      if (!el || box.getAttribute('data-sector') !== sector || !d || !d.leaders || !d.leaders.length) return;
      el.innerHTML = '<small>대표 강세 종목 (5일 상대수익)</small>' + d.leaders.slice(0, 5).map(function (s) {
        return '<span>' + esc(s.name) + ' <em class="' + (s.excess5d > 0 ? 'is-up' : 'is-down') + '">' + pct(s.excess5d) + '</em></span>';
      }).join('');
    }).catch(function () { /* 상세는 보조 정보라 실패해도 화면을 막지 않는다 */ });
  }

  function apiUrl() {
    if (isUs()) return US_API;
    var basis = host && host.getAttribute('data-hsr-date');
    return API + (basis ? '?period=' + period + '&date=' + encodeURIComponent(basis) : period === 5 ? '' : '?period=' + period);
  }
  function periodControls() {
    return !isUs() && host.hasAttribute('data-hsr-periods') ? '<div class="hsr-periods" aria-label="로테이션 기준 기간">' + [5,20,40].map(function(n){return '<button type="button" data-hsr-period="'+n+'" aria-pressed="'+(period===n)+'">'+n+'일</button>';}).join('') + '</div>' : '';
  }
  function load() {
    var url = apiUrl();
    if (cache[url] && Date.now() - cache[url].t < 600000) { data = cache[url].data; render(); return; }
    window.NineHttp.json(url).then(function (env) {
      var next = env && env.data ? env.data : env;
      if (url.indexOf(US_API) !== 0 && next && Number(next.period || 5) !== Number(new URL(url).searchParams.get('period') || 5)) throw new Error('기간 응답 불일치');
      var basis = host && host.getAttribute('data-hsr-date');
      if (basis && (!next || next.requestedDate !== basis)) throw new Error('기준일 응답 불일치');
      cache[url] = { t: Date.now(), data: next };
      if (apiUrl() !== url) return; // 그 사이 시장 탭이 바뀐 경우
      data = next;
      render();
    }).catch(function () { if (host) { host.removeAttribute('aria-busy'); period = data && data.period || 5; host.hidden = false; var note=host.querySelector('.hsr-meta'); if(note) note.textContent='선택 기간 자료를 가져오지 못했습니다. 다시 선택해 주세요.'; } });
  }

  function mount(el) {
    host = el;
    ensureCss();
    host.addEventListener('click', function (event) {
      var choice = event.target.closest && event.target.closest('[data-hsr-period]');
      if (choice) { period = Number(choice.getAttribute('data-hsr-period')); host.setAttribute('aria-busy','true'); load(); return; }
      var zoom = event.target.closest && event.target.closest('[data-hsr-zoom]');
      if (zoom) {
        var mode = zoom.getAttribute('data-hsr-zoom'), svg = host.querySelector('.hsr-map svg');
        suppressPointUntil = 0;
        if (mode === 'reset') { camera = { k: 1, x: .5, y: .5 }; renderChart(); }
        else if (svg && svg.__hsrZoom) svg.__hsrZoom(mode === 'in' ? 1.4 : 1 / 1.4);
        return;
      }
      var helpBtn = event.target.closest && event.target.closest('[data-hsr-help]');
      if (helpBtn) { var pop = host.querySelector('[data-hsr-pop]'); if (pop) pop.hidden = !pop.hidden; return; }
      var item = event.target.closest && (event.target.closest('.hsr-item') || event.target.closest('.hsr-pt'));
      if (item) { if (item.classList.contains('hsr-pt') && Date.now() < suppressPointUntil) return; showDetail(item.getAttribute('data-sector')); return; }
      if (event.target.closest && event.target.closest('.hsr-close')) host.querySelector('[data-hsr-detail]').hidden = true;
    });
    host.addEventListener('keydown', function (event) {
      var point = event.target.closest && event.target.closest('.hsr-pt');
      if (point && (event.key === 'Enter' || event.key === ' ')) { event.preventDefault(); showDetail(point.getAttribute('data-sector')); }
    });
    if (typeof ResizeObserver === 'function') {
      var lastWidth = 0;
      resizeObserver = new ResizeObserver(function () {
        var width = host.clientWidth;
        if (width !== lastWidth) { lastWidth = width; renderChart(); }
      }); resizeObserver.observe(host);
    }
    load();
    if (!hotListening) { hotListening = true; document.addEventListener('nine:hot-sector', function () { if (data) render(); }); }
    // 홈의 한국/미국 탭이 바뀌면 skin-main.js가 data-us를 바꾼다 - 그때 맞는 시장 데이터로 다시 그린다.
    if (typeof MutationObserver === 'function') {
      mutationObserver = new MutationObserver(function () { load(); }); mutationObserver.observe(host, { attributes: true, attributeFilter: ['data-us'] });
    }
    if (!host.hasAttribute('data-hsr-date')) timer = setInterval(function () { if (!document.hidden) { cache = {}; load(); } }, 600000);
  }

  function destroy() { if(timer) clearInterval(timer); if(resizeObserver) resizeObserver.disconnect(); if(mutationObserver) mutationObserver.disconnect(); if(alignmentObserver) alignmentObserver.disconnect(); host=null; cache={}; }
  return {mount:mount,destroy:destroy};
  }
  var live = createInstance();
  global.HomeSectorRotation = { mount: live.mount, create: createInstance };
})(window);
