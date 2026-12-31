/* 9Pay Market Atlas 관계도(옵시디언 그래프 뷰 형태) 렌더러.
   market-map.js가 만든 분야(group)·종목(stock) 노드와 소속 연결만 그린다.
   시세·분류·권한 판단은 하지 않으며, 값이 없는 종목은 임의 색·크기를 만들지 않는다.
   캔버스 한 장 + 자체 힘 시뮬레이션(외부 라이브러리 없음). 상태가 정지하면 프레임을 멈춘다.
   opts.globe=true면 같은 자료·입력 처리로 돌려 보는 지구본을 그린다(기본 보기). */
(function (global) {
  'use strict';

  var FONT = '"Pretendard Variable",Pretendard,sans-serif';
  var MIN_K = .25, MAX_K = 5;

  function lerp(a, b, t) { return Math.round(a + (b - a) * t); }
  function mix(from, to, t) {
    return 'rgb(' + lerp(from[0], to[0], t) + ',' + lerp(from[1], to[1], t) + ',' + lerp(from[2], to[2], t) + ')';
  }
  // 상승 빨강·하락 파랑(관리자 '색상 설정'을 따른다), 등락률 크기에 따라 옅은→진한 단계. 진하기로 크기를 읽으므로 다크 모드도 라이트 색을 쓴다.
  function toneRgb(up, dark) {
    var hex = global.NineColors ? global.NineColors.value(up ? 'up' : 'down', dark) : (up ? '#C8372D' : '#1261C4');
    return [1, 3, 5].map(function (i) { return parseInt(hex.substr(i, 2), 16); });
  }
  function shade(up, pale, t) {   // pale: 가장 옅을 때 흰색을 섞는 비율
    var to = toneRgb(up, false);
    return mix(to.map(function (c) { return Math.round(c + (255 - c) * pale); }), to, t);
  }
  // 2026-12-19 사용자 지시: 섹터 점도 소속 종목 평균 등락률로 색을 낸다(종목과 같은 빨강/파랑, 평균이라 3%에서 최대 진하기). 시세 미확인은 기존 녹색.
  function groupColor(rate) {
    if (rate === null || rate === undefined || !isFinite(rate)) return null;
    var t = Math.min(1, Math.abs(rate) / 3);
    if (rate) return shade(rate > 0, .45, t);
    return 'rgb(154,163,173)';
  }
  function stockColor(rate) {
    if (rate === null || rate === undefined || !isFinite(rate)) return 'rgb(154,163,173)';
    var t = Math.min(1, Math.abs(rate) / 6);
    if (rate) return shade(rate > 0, .62, t);
    return 'rgb(154,163,173)';
  }
  function css(c) { return 'rgb(' + c.join(',') + ')'; }
  function theme() {
    var dark = !!(global.document && document.documentElement.classList.contains('dark'));
    return dark
      ? { link: 'rgba(170,176,188,.26)', hot: 'rgba(143,211,208,.9)', dim: .14, group: '#8fd3d0',
          groupHalo: 'rgba(143,211,208,.16)', label: '#f1f1f2', stockLabel: '#c3c7ce', ring: '#ffffff', bridge: '#f1f1f2',
          globe: { air: 'rgba(143,211,208,.22)', airEnd: 'rgba(143,211,208,0)', sea: ['#34444a', '#212b30', '#141a1d'], grid: 'rgba(190,220,222,.16)', gridBack: 'rgba(190,220,222,.06)',
            back: 'rgba(190,215,220,.13)', link: 'rgba(190,215,220,.17)', linkDim: 'rgba(190,215,220,.06)', edge: 'rgba(20,26,29,.7)', halo: 'rgba(255,255,255,.16)', hot: 'rgba(255,196,92,.6)',
            shine: 'rgba(255,255,255,.1)', rim: 'rgba(190,225,226,.4)', paper: 'rgba(20,26,29,.85)', up: css(toneRgb(true, true)), down: css(toneRgb(false, true)) } }
      : { link: 'rgba(95,110,125,.28)', hot: 'rgba(7,87,89,.85)', dim: .16, group: '#075759',
          groupHalo: 'rgba(7,87,89,.12)', label: '#273332', stockLabel: '#4a5560', ring: '#075759', bridge: '#273332',
          globe: { air: 'rgba(96,150,170,.26)', airEnd: 'rgba(96,150,170,0)', sea: ['#ffffff', '#eaf2f4', '#c9dbe0'], grid: 'rgba(7,87,89,.15)', gridBack: 'rgba(7,87,89,.06)',
            back: 'rgba(60,90,100,.13)', link: 'rgba(60,90,100,.2)', linkDim: 'rgba(60,90,100,.07)', edge: 'rgba(255,255,255,.85)', halo: 'rgba(255,255,255,.75)', hot: 'rgba(245,166,35,.6)',
            shine: 'rgba(255,255,255,.4)', rim: 'rgba(7,87,89,.28)', paper: 'rgba(255,255,255,.88)', up: css(toneRgb(true, false)), down: css(toneRgb(false, false)) } };
  }

  function create(host, opts) {
    opts = opts || {};
    var globe = !!opts.globe;
    var cv = document.createElement('canvas'), ctx = cv.getContext('2d');
    cv.className = 'mtm-graph-canvas';
    cv.setAttribute('role', 'img');
    cv.setAttribute('aria-label', opts.label || (globe ? '분야와 종목의 지구본 지도.' : '분야와 종목의 소속 관계도.') + ' 같은 내용을 오른쪽 목록에서 확인할 수 있습니다.');
    var tip = document.createElement('div');
    tip.className = 'mtm-graph-tip';
    tip.hidden = true;
    host.appendChild(cv);
    host.appendChild(tip);
    var cap = null;   // 지구본 왼쪽 위: 지금 보는 범위와 한 단계 위로 가는 버튼
    if (globe) {
      cap = document.createElement('div');
      cap.className = 'mtm-globe-cap';
      cap.innerHTML = '<button type="button" class="ui-btn ui-btn-b" hidden></button><strong></strong><span></span>';
      cap.firstChild.addEventListener('click', function () { if (typeof opts.onUp === 'function') opts.onUp(); });
      host.appendChild(cap);
    }

    var W = 0, H = 0, DPR = Math.max(1, global.devicePixelRatio || 1);
    var nodes = [], links = [], byId = Object.create(null), idsSig = '', dataSig = '';
    var view = { x: 0, y: 0, k: 1 }, fitK = 1, needFit = true, userMoved = false;
    var globeScope = '';
    var alpha = 0, hoverNode = null, selId = '', dirty = true, raf = 0, destroyed = false;
    var down = null, dragNode = null, pointers = new Map(), pinch = null;
    var P = { center: .02, repel: 120, link: .18, dist: 52 };

    function wake() {
      dirty = true;
      if (!raf && !destroyed) raf = global.requestAnimationFrame(frame);
    }
    function reheat(a) { alpha = Math.max(alpha, a || .5); wake(); }
    function reportZoom() {
      if (typeof opts.onZoom === 'function') opts.onZoom(Math.round(view.k / (fitK || 1) * 100));
    }

    /* ───────── 데이터 ───────── */
    function setData(data) {
      var next = data && data.nodes || [], nl = data && data.links || [];
      var ids = next.map(function (n) { return n.id; }).sort().join('|');
      var sig = next.map(function (n) { return n.id + ':' + n.rate + ':' + n.cap + ':' + n.count + ':' + (n.focus ? 1 : 0); }).join('|');
      if (globe) { center = data && data.center || {}; sig += JSON.stringify(center); }
      if (sig === dataSig && nl.length === links.length) return;
      var sameShape = ids === idsSig, scope = globe ? (center.detail ? 'd:' : 'g:') + center.name : '';
      dataSig = sig;
      var old = byId;
      byId = Object.create(null);
      var maxCap = 1;
      next.forEach(function (n) { if (n.kind === 'stock' && n.cap > maxCap) maxCap = n.cap; });
      nodes = next.map(function (n, i) {
        var prev = old[n.id], o = { id: n.id, kind: n.kind, name: n.name, rate: n.rate, cap: n.cap,
          count: n.count || 0, tip: n.tip || '', focus: !!n.focus, code: n.code, key: n.key,
          x: 0, y: 0, vx: 0, vy: 0, fx: null, fy: null, adj: [] };
        if (prev && sameShape) { o.x = prev.x; o.y = prev.y; }
        else if (prev) { o.x = prev.x; o.y = prev.y; o.seeded = true; }
        else o.seeded = false;
        if (prev && globe && scope === globeScope) o.at = prev.at;
        if (o.kind === 'group') o.r = 7 + Math.sqrt(Math.max(1, o.count)) * 2.4 + (o.focus ? 3 : 0);
        else o.r = o.cap > 0 ? 3 + Math.sqrt(o.cap / maxCap) * 8 : 3;
        byId[o.id] = o;
        return o;
      });
      links = [];
      nl.forEach(function (pair) {
        var a = byId[pair[0]], b = byId[pair[1]];
        if (!a || !b) return;
        links.push({ a: a, b: b });
        a.adj.push(b); b.adj.push(a);
      });
      // 노드 객체가 새로 만들어지므로 hover/drag 참조를 새 객체로 옮기고, 사라진 노드면 해제한다.
      hoverNode = hoverNode && byId[hoverNode.id] || null;
      dragNode = dragNode && byId[dragNode.id] || null;
      if (!hoverNode) tip.hidden = true;
      // 같은 소속 수(다중 소속 종목)는 점 테두리로 구분한다.
      nodes.forEach(function (n) { n.bridge = n.kind === 'stock' && n.adj.length > 1; });
      if (globe) {
        idsSig = ids; globeLayout();
        if (scope !== globeScope) { globeScope = scope; turn = bestTurn(); tilt = TILT; inertia = 0; fit(); }
      } else if (!sameShape) {
        seed();
        idsSig = ids;
        var warm = nodes.length > 400 ? 120 : 230;
        for (var i = 0; i < warm; i++) tick();
        alpha = .12;
        needFit = true;
        fit();
      } else alpha = Math.max(alpha, .05);
      wake();
    }
    function seed() {
      var groups = nodes.filter(function (n) { return n.kind === 'group'; });
      var R = Math.max(150, groups.length * 11);
      groups.forEach(function (g, i) {
        if (g.seeded) return;
        var a = i / Math.max(1, groups.length) * Math.PI * 2;
        g.x = Math.cos(a) * R; g.y = Math.sin(a) * R;
      });
      nodes.forEach(function (n, i) {
        if (n.kind === 'group' || n.seeded) return;
        var cx = 0, cy = 0;
        n.adj.forEach(function (g) { cx += g.x; cy += g.y; });
        if (n.adj.length) { cx /= n.adj.length; cy /= n.adj.length; }
        var a = (i * 2.399) % (Math.PI * 2), r = 18 + (i % 7) * 6;
        n.x = cx + Math.cos(a) * r; n.y = cy + Math.sin(a) * r;
      });
    }

    /* ───────── 물리 ───────── */
    // 반발력은 300px 이내 쌍에만 작용하므로 격자 칸(300px)으로 이웃만 비교한다(전체 종목 수천 개도 한 프레임에 계산).
    function repelPair(a, b, rep) {
      var dx = b.x - a.x, dy = b.y - a.y, d2 = dx * dx + dy * dy, d, f;
      if (d2 > 90000) return;
      if (d2 < 1) { dx = Math.random() - .5; dy = Math.random() - .5; d2 = dx * dx + dy * dy + .01; }
      d = Math.sqrt(d2);
      var w = (a.kind === 'group' ? 2.2 : 1) * (b.kind === 'group' ? 2.2 : 1) * .55 + .45;
      f = rep * w / d2;
      dx /= d; dy /= d;
      a.vx -= dx * f * d; a.vy -= dy * f * d;
      b.vx += dx * f * d; b.vy += dy * f * d;
    }
    var NEIGHBORS = [[1, 0], [-1, 1], [0, 1], [1, 1]];
    function tick() {
      var n = nodes.length, i, a, rep = P.repel * alpha, grid = new Map(), key, list, k;
      for (i = 0; i < n; i++) {
        a = nodes[i];
        a.cx = Math.floor(a.x / 300); a.cy = Math.floor(a.y / 300);
        key = a.cx * 65536 + a.cy;
        (grid.get(key) || (grid.set(key, []), grid.get(key))).push(a);
      }
      grid.forEach(function (cellNodes) {
        var first = cellNodes[0], x, y;
        for (x = 0; x < cellNodes.length; x++) {
          for (y = x + 1; y < cellNodes.length; y++) repelPair(cellNodes[x], cellNodes[y], rep);
        }
        for (k = 0; k < NEIGHBORS.length; k++) {
          list = grid.get((first.cx + NEIGHBORS[k][0]) * 65536 + first.cy + NEIGHBORS[k][1]);
          if (!list) continue;
          for (x = 0; x < cellNodes.length; x++) for (y = 0; y < list.length; y++) repelPair(cellNodes[x], list[y], rep);
        }
      });
      links.forEach(function (l) {
        var A = l.a, B = l.b, ddx = B.x - A.x, ddy = B.y - A.y, dd = Math.sqrt(ddx * ddx + ddy * ddy) || .01;
        var k = (dd - (P.dist + A.r * .7)) / dd * P.link * alpha, share = B.adj.length > 1 ? .5 : 1;
        B.vx -= ddx * k * share; B.vy -= ddy * k * share;
        A.vx += ddx * k * .12; A.vy += ddy * k * .12;
      });
      for (i = 0; i < n; i++) {
        a = nodes[i];
        if (a.fx !== null) { a.x = a.fx; a.y = a.fy; a.vx = a.vy = 0; continue; }
        var g = P.center * alpha * (a.kind === 'group' ? 1.5 : .5);
        a.vx -= a.x * g; a.vy -= a.y * g;
        a.vx *= .78; a.vy *= .78;
        a.x += a.vx; a.y += a.vy;
      }
      alpha *= .992;
      if (alpha < .004) alpha = .004;
    }

    /* ───────── 뷰 ───────── */
    function fit() {
      if (!fitView()) return;
      reportZoom();
      wake();
    }
    // 화면 맞춤 계산만 한다. 사용자가 직접 움직이지 않았으면 배치가 움직이는 동안 매 프레임 따라가
    // (하위 섹터 선택 뒤 점 묶음이 원점으로 흘러가며 화면 밖으로 빠지는 문제 방지) 확대율 표시는 100%로 유지된다.
    function fitView() {
      if (!W || !H || !nodes.length) return false;
      if (globe) { view.x = view.y = 0; view.k = fitK = 1; needFit = false; userMoved = false; cv.classList.remove('is-zoomed'); return true; }
      var minx = 1e9, maxx = -1e9, miny = 1e9, maxy = -1e9;
      nodes.forEach(function (n) {
        minx = Math.min(minx, n.x - n.r); maxx = Math.max(maxx, n.x + n.r);
        miny = Math.min(miny, n.y - n.r); maxy = Math.max(maxy, n.y + n.r);
      });
      var k = Math.min((W - 110) / (maxx - minx + 70), (H - 90) / (maxy - miny + 60));
      view.k = Math.max(MIN_K, Math.min(1.6, k));
      fitK = view.k;
      view.x = -((minx + maxx) / 2) * view.k;
      view.y = -((miny + maxy) / 2) * view.k;
      needFit = false; userMoved = false;
      return true;
    }
    function toWorld(px, py) { return { x: (px - W / 2 - view.x) / view.k, y: (py - H / 2 - view.y) / view.k }; }
    function pick(px, py) {
      var p = toWorld(px, py), best = null, bd = 1e9;
      for (var i = nodes.length - 1; i >= 0; i--) {
        if (nodes[i].hide) continue;
        var n = nodes[i], dx = n.x - p.x, dy = n.y - p.y, d = Math.sqrt(dx * dx + dy * dy), rr = n.r + 4 / view.k;
        if (d < rr && d < bd) { best = n; bd = d; }
      }
      return best;
    }
    function zoomAt(factor, px, py) {
      // 2026-12-20: 모바일은 처음 맞춘 배율(fitK)이 MIN_K 근처라 사실상 100% 아래로 못 줄였다 → 맞춘 배율의 절반까지 허용.
      var k = Math.max(Math.min(MIN_K, fitK * .5), Math.min(MAX_K, view.k * factor));
      if (globe || px === undefined) { px = W / 2; py = H / 2; }
      var ax = px - W / 2, ay = py - H / 2;
      if (!globe) view.x = ax - (ax - view.x) * (k / view.k);
      if (!globe) view.y = ay - (ay - view.y) * (k / view.k);
      view.k = k; userMoved = true;
      if (globe) cv.classList.toggle('is-zoomed', k > 1.01);
      reportZoom(); wake();
    }

    /* ───────── 그리기 ───────── */
    function draw() {
      var T = theme();
      ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
      ctx.clearRect(0, 0, W, H);
      ctx.translate(W / 2 + view.x, H / 2 + view.y);
      ctx.scale(view.k, view.k);
      var focus = hoverNode || byId[selId] || null;
      var ns = null;
      if (focus) { ns = new Set(focus.adj); ns.add(focus); }
      var inv = 1 / view.k;

      links.forEach(function (l) {
        var hot = !!focus && (l.a === focus || l.b === focus);
        ctx.strokeStyle = !focus ? T.link : hot ? T.hot : 'rgba(120,130,140,.07)';
        ctx.lineWidth = (hot ? 1.6 : 1) * inv;
        ctx.beginPath(); ctx.moveTo(l.a.x, l.a.y); ctx.lineTo(l.b.x, l.b.y); ctx.stroke();
      });

      nodes.forEach(function (n) {
        var on = !ns || ns.has(n);
        if (n.kind === 'group') {
          ctx.globalAlpha = on ? 1 : .22;
          var gc = groupColor(n.rate);
          ctx.beginPath(); ctx.arc(n.x, n.y, n.r + 3, 0, 7); ctx.fillStyle = gc ? gc.replace('rgb(', 'rgba(').replace(')', ',.18)') : T.groupHalo; ctx.fill();
          ctx.beginPath(); ctx.arc(n.x, n.y, n.r, 0, 7); ctx.fillStyle = gc || T.group; ctx.fill();
        } else {
          ctx.globalAlpha = on ? 1 : T.dim;
          ctx.beginPath(); ctx.arc(n.x, n.y, n.r, 0, 7); ctx.fillStyle = stockColor(n.rate); ctx.fill();
          if (n.bridge) { ctx.lineWidth = 1.4 * inv; ctx.strokeStyle = T.bridge; ctx.stroke(); }
        }
        if (n === focus || n.id === selId) {
          ctx.globalAlpha = 1;
          ctx.beginPath(); ctx.arc(n.x, n.y, n.r + 3.5, 0, 7);
          ctx.strokeStyle = T.ring; ctx.lineWidth = 1.6 * inv; ctx.stroke();
        }
      });

      var fs = 12 / Math.max(view.k, .6), few = nodes.length <= 70;
      ctx.textAlign = 'center'; ctx.textBaseline = 'top';
      nodes.forEach(function (n) {
        var show = n.kind === 'group' || few || view.k > 1.6 * fitK || (ns && ns.has(n));
        if (!show) return;
        var on = !ns || ns.has(n);
        ctx.globalAlpha = on ? 1 : .16;
        if (n.kind === 'group') { ctx.fillStyle = T.label; ctx.font = '700 ' + (fs * 1.08) + 'px ' + FONT; }
        else { ctx.fillStyle = T.stockLabel; ctx.font = '500 ' + (fs * .92) + 'px ' + FONT; }
        ctx.fillText(n.name, n.x, n.y + n.r + 3);
      });
      ctx.globalAlpha = 1;
    }
    function frame(now) {
      raf = 0;
      if (destroyed) return;
      if (globe) { globeFrame(now || 0); return; }
      var active = alpha > .0045 || down;
      if (active) { tick(); if (alpha > .05) tick(); if (!userMoved && !down) fitView(); }
      draw();
      dirty = false;
      if (active || dirty) raf = global.requestAnimationFrame(frame);
      else if (alpha <= .0045) alpha = 0;
    }

    /* ───────── 지구본 보기(2027-01-01, 태양계 대체) ─────────
       관계도의 분야(큰 원)·종목(작은 점)·연결선을 구 위에 놓는다. 북쪽(위)일수록 오늘 등락률이 높고 크기는 시가총액이다.
       분야가 여럿이면 종목이 분야 둘레에 모이고, 분야 하나만 볼 때는 종목이 구 전체에 퍼진다. 경도와 자전에는 뜻이 없다. */
    var TILT = .3, GOLD = 2.399963, center = {}, turn = .4, tilt = TILT, inertia = 0, R = 1;
    var lastAt = 0, visible = true, moving = false, hubs = [], dots = [], ranked = [];
    var still = !!(global.matchMedia && global.matchMedia('(prefers-reduced-motion: reduce)').matches);
    function rate2(v) { return v === null || !isFinite(v) ? '시세 없음' : Math.abs(v) < .005 ? '0.00%' : (v > 0 ? '+' : '') + v.toFixed(2) + '%'; }
    function byRate(a, b) {
      var ra = a.rate === null ? -Infinity : a.rate, rb = b.rate === null ? -Infinity : b.rate;
      return rb > ra ? 1 : rb < ra ? -1 : a.id < b.id ? -1 : 1;
    }
    function onSphere(i, n) {   // 북극부터 남극까지 고르게 놓은 i번째 자리
      var y = 1 - (i + .5) / n * 2, q = Math.sqrt(1 - y * y), a = i * GOLD;
      return [Math.cos(a) * q, y, Math.sin(a) * q];
    }
    function nearFront(i, n, span) {
      var y = (1 - (i + .5) / n * 2) * .62, q = Math.sqrt(1 - y * y), a = ((i * .618 + .3) % 1 - .5) * span;
      return [Math.sin(a) * q, y, Math.cos(a) * q];
    }
    function around(h, d, a) {   // 자리 h에서 각거리 d, 방향 a만큼 떨어진 자리
      var q = Math.sqrt(h[0] * h[0] + h[2] * h[2]) || 1, u = [-h[2] / q, 0, h[0] / q];
      var v = [h[1] * u[2], h[2] * u[0] - h[0] * u[2], -h[1] * u[0]], c = Math.cos(d), s = Math.sin(d), x = Math.cos(a) * s, y = Math.sin(a) * s;
      return [h[0] * c + u[0] * x + v[0] * y, h[1] * c + v[1] * y, h[2] * c + u[2] * x + v[2] * y];
    }
    function globeLayout() {
      var groups = nodes.filter(function (n) { return n.kind === 'group'; }), max = 1, big = 1;
      dots = nodes.filter(function (n) { return n.kind === 'stock'; });
      hubs = groups.length > 1 ? groups.sort(byRate) : [];
      nodes.forEach(function (n) {
        n.hide = true;
        n.weight = n.kind === 'group' ? n.adj.reduce(function (sum, s) { return sum + (s.cap || 0); }, 0) : n.cap || 0;
        if (n.kind === 'group') { max = Math.max(max, n.weight); big = Math.max(big, n.adj.length); } else n.color = stockColor(n.rate);
      });
      if (hubs.length) {
        // 분야가 몇 개 없으면 극지방·뒷면으로 흩지 않고 앞쪽 적도 가까이에 모은다.
        var few = hubs.length < 10, span = Math.min(4, 1.2 + .4 * hubs.length), room = few ? .5 * Math.sqrt(span * 1.1 / hubs.length) : Math.min(.5, 1.75 / Math.sqrt(hubs.length));
        hubs.forEach(function (g, i) {
          g.to = few ? nearFront(i, hubs.length, span) : onSphere(i, hubs.length); g.size = 6 + Math.pow(g.weight / max, .5) * 17;
          var own = g.adj.filter(function (s) { return s.adj[0] === g; }).sort(function (a, b) { return b.weight - a.weight; });
          var wide = room * (.42 + .58 * Math.sqrt(own.length / big));
          own.forEach(function (s, k) { s.to = around(g.to, .06 + (wide - .06) * Math.sqrt((k + .5) / own.length), k * GOLD); });
        });
      } else dots.sort(byRate).forEach(function (s, i) { s.to = onSphere(i, dots.length); });
      var top = dots.reduce(function (m, s) { return Math.max(m, s.weight); }, 1);
      dots.forEach(function (s) { s.size = hubs.length ? 2.3 + Math.sqrt(s.weight / top) * 7 : 3 + Math.pow(s.weight / top, .45) * Math.min(24, 210 / Math.sqrt(dots.length)); });
      nodes.forEach(function (n) { if (n.to && !n.at) n.at = n.to; });
      ranked = hubs.concat(dots.slice().sort(function (a, b) { return b.weight - a.weight; }).slice(0, 260));
      cap.firstChild.hidden = !center.up; cap.firstChild.textContent = '‹ ' + (center.up || '');
      cap.childNodes[1].textContent = center.name || ''; cap.childNodes[2].textContent = center.note || '';
      placeGlobe(0);
    }
    // 처음 보일 방향: 시가총액이 큰 분야가 앞에 가장 많이 오는 쪽.
    function bestTurn() {
      var best = .4, most = -1;
      for (var i = 0; i < 36; i++) {
        var a = i * Math.PI / 18, sum = 0;
        (hubs.length ? hubs : dots).forEach(function (n) { sum += Math.max(0, n.to[2] * Math.cos(a) - n.to[0] * Math.sin(a)) * (.2 + n.size / 24); });
        if (sum > most) { most = sum; best = a; }
      }
      return best;
    }
    function placeGlobe(ease) {
      var ct = Math.cos(turn), st = Math.sin(turn), cx = Math.cos(tilt), sx = Math.sin(tilt);
      var m = Math.max(.55, Math.min(1.15, R / 340)) * Math.pow(view.k, -.4);
      moving = false;
      nodes.forEach(function (n) {
        if (!n.to) return;
        var p = n.at, q = n.to;
        if (p !== q) {
          var dx = q[0] - p[0], dy = q[1] - p[1], dz = q[2] - p[2];
          if (!ease || still || dx * dx + dy * dy + dz * dz < .00002) n.at = p = q;
          else {
            p = [p[0] + dx * ease, p[1] + dy * ease, p[2] + dz * ease];
            var len = Math.sqrt(p[0] * p[0] + p[1] * p[1] + p[2] * p[2]) || 1;
            n.at = p = [p[0] / len, p[1] / len, p[2] / len]; moving = true;
          }
        }
        var x = p[0] * ct + p[2] * st, z = p[2] * ct - p[0] * st, y = p[1] * cx - z * sx;
        n.z = p[1] * sx + z * cx; n.x = x * R; n.y = -y * R;
        n.r = n.size * m * (.72 + .28 * Math.max(0, n.z)); n.hide = n.z < .04;
      });
    }
    function graticule(front, color) {
      var ct = Math.cos(turn), st = Math.sin(turn), cx = Math.cos(tilt), sx = Math.sin(tilt), i, j;
      function line(at) {
        var on = false;
        for (j = 0; j <= 60; j++) {
          var p = at(j / 60), x = p[0] * ct + p[2] * st, z = p[2] * ct - p[0] * st, depth = p[1] * sx + z * cx;
          if (depth > 0 !== front) { on = false; continue; }
          ctx[on ? 'lineTo' : 'moveTo'](x * R, -(p[1] * cx - z * sx) * R); on = true;
        }
      }
      ctx.beginPath();
      for (i = 0; i < 12; i++) line(function (t) { var a = i * Math.PI / 6, b = (t - .5) * Math.PI; return [Math.cos(a) * Math.cos(b), Math.sin(b), Math.sin(a) * Math.cos(b)]; });
      for (i = -2; i <= 2; i++) line(function (t) { var a = t * Math.PI * 2, b = i * Math.PI / 6; return [Math.cos(a) * Math.cos(b), Math.sin(b), Math.sin(a) * Math.cos(b)]; });
      ctx.strokeStyle = color; ctx.lineWidth = 1 / view.k; ctx.stroke();
    }
    function curve(a, b) {   // 구면을 따라 살짝 떠오르는 연결선
      var x = (a.x + b.x) / 2, y = (a.y + b.y) / 2, dx = a.x - b.x, dy = a.y - b.y, lift = 1 + Math.min(.32, Math.sqrt(dx * dx + dy * dy) / R * .3);
      ctx.moveTo(a.x, a.y); ctx.quadraticCurveTo(x * lift, y * lift, b.x, b.y);
    }
    function drawGlobe() {
      var T = theme(), S = T.globe, k = view.k, g, focus = hoverNode || byId[selId] || null, ns = null;
      if (focus) { ns = new Set(focus.adj); ns.add(focus); }
      ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
      ctx.clearRect(0, 0, W, H);
      ctx.translate(W / 2, H / 2); ctx.scale(k, k);
      // 대기 → 바다 → 뒷면(비침) → 앞면 순서
      g = ctx.createRadialGradient(0, 0, R * .96, 0, 0, R * 1.13);
      g.addColorStop(0, S.air); g.addColorStop(1, S.airEnd);
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, R * 1.13, 0, 7); ctx.fill();
      g = ctx.createRadialGradient(-R * .36, -R * .42, R * .05, 0, 0, R);
      g.addColorStop(0, S.sea[0]); g.addColorStop(.6, S.sea[1]); g.addColorStop(1, S.sea[2]);
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, R, 0, 7); ctx.fill();
      graticule(false, S.gridBack);
      ctx.fillStyle = S.back; ctx.beginPath();
      nodes.forEach(function (n) { if (n.to && n.z < -.04) { ctx.moveTo(n.x + n.r * .7, n.y); ctx.arc(n.x, n.y, n.r * .7, 0, 7); } });
      ctx.fill();
      graticule(true, S.grid);

      if (hubs.length) {
        ctx.lineWidth = .8 / k; ctx.strokeStyle = focus ? S.linkDim : S.link; ctx.beginPath();
        links.forEach(function (l) { if (!l.a.hide && !l.b.hide && !(focus && (l.a === focus || l.b === focus))) curve(l.a, l.b); });
        ctx.stroke();
        if (focus) {
          ctx.lineWidth = 1.2 / k; ctx.strokeStyle = T.hot; ctx.globalAlpha = Math.max(.28, Math.min(1, 5 / Math.sqrt(focus.adj.length || 1))); ctx.beginPath();
          links.forEach(function (l) { if (!l.a.hide && !l.b.hide && (l.a === focus || l.b === focus)) curve(l.a, l.b); });
          ctx.stroke(); ctx.globalAlpha = 1;
        }
      }
      dots.forEach(function (n) {
        if (n.hide) return;
        ctx.globalAlpha = (.35 + .65 * Math.min(1, n.z * 1.8)) * (!ns || ns.has(n) || !hubs.length ? 1 : .22);
        ctx.beginPath(); ctx.arc(n.x, n.y, n.r, 0, 7); ctx.fillStyle = n.color; ctx.fill();
        if (n.r * k > 6) { ctx.lineWidth = 1.2 / k; ctx.strokeStyle = S.edge; ctx.stroke(); }
      });
      hubs.slice().sort(function (a, b) { return a.z - b.z; }).forEach(function (n) {
        if (n.hide) return;
        var gc = groupColor(n.rate) || T.group;
        ctx.globalAlpha = (.4 + .6 * Math.min(1, n.z * 1.8)) * (!ns || ns.has(n) ? 1 : .35);
        ctx.beginPath(); ctx.arc(n.x, n.y, n.r + 4 / k, 0, 7); ctx.fillStyle = n.focus ? S.hot : S.halo; ctx.fill();
        ctx.beginPath(); ctx.arc(n.x, n.y, n.r, 0, 7); ctx.fillStyle = gc; ctx.fill();
        g = ctx.createRadialGradient(n.x - n.r * .35, n.y - n.r * .4, 0, n.x, n.y, n.r);
        g.addColorStop(0, 'rgba(255,255,255,.5)'); g.addColorStop(.6, 'rgba(255,255,255,0)'); g.addColorStop(1, 'rgba(0,0,0,.14)');
        ctx.fillStyle = g; ctx.fill();
      });
      ctx.globalAlpha = 1;
      if (focus && focus.to && !focus.hide) {
        ctx.beginPath(); ctx.arc(focus.x, focus.y, focus.r + 5 / k, 0, 7); ctx.strokeStyle = T.ring; ctx.lineWidth = 1.8 / k; ctx.stroke();
      }
      // 유리 구의 빛: 왼쪽 위 반사와 가장자리 선
      g = ctx.createRadialGradient(-R * .42, -R * .5, 0, -R * .42, -R * .5, R * .75);
      g.addColorStop(0, S.shine); g.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.save(); ctx.beginPath(); ctx.arc(0, 0, R, 0, 7); ctx.fillStyle = g; ctx.fill(); ctx.restore();
      ctx.strokeStyle = S.rim; ctx.lineWidth = 1.2 / k; ctx.stroke();
      globeLabels(T, S, ns, focus);
    }
    // 이름은 확대해도 같은 크기로 두고, 겹치면 큰 것을 남긴다. 구 가장자리에 가까운 이름은 옅게 한다.
    function globeLabels(T, S, ns, focus) {
      ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
      var small = W < 700, size = small ? 11 : 13, k = view.k, boxes = [], stocks = !hubs.length || k > 1.6;
      var list = ranked.filter(function (n) { return !n.hide && n.z > .16 && (n.kind === 'group' || stocks) && (!ns || ns.has(n) || n.kind === 'group'); });
      if (focus && focus.kind === 'group') list = list.concat(focus.adj.filter(function (n) { return !n.hide && list.indexOf(n) < 0; }).sort(function (a, b) { return b.weight - a.weight; }).slice(0, 14));
      if (focus && !focus.hide && focus.to) list = [focus].concat(list.filter(function (n) { return n !== focus; }));
      hubs.forEach(function (n) { if (!n.hide) { var q = n.r * k * .85, x = W / 2 + n.x * k, y = H / 2 + n.y * k; boxes.push([x - q, y - q, x + q, y + q]); } });
      ctx.textAlign = 'center'; ctx.textBaseline = 'top'; ctx.lineJoin = 'round'; ctx.strokeStyle = S.paper; ctx.lineWidth = 3.5;
      list.forEach(function (n) {
        var x = W / 2 + n.x * k, y = H / 2 + n.y * k, main = n.kind === 'group' || !hubs.length, fs = main ? size : size - 1, rate = rate2(n.rate);
        ctx.font = '700 ' + fs + 'px ' + FONT;
        if (n.wideAt !== fs) { n.wide = Math.max(ctx.measureText(n.name).width, ctx.measureText(rate).width) / 2 + 3; n.wideAt = fs; }
        var half = n.wide, h = main ? fs * 2.35 : fs * 1.2, tops = [y + n.r * k + 5, y - n.r * k - 5 - h], j, top;
        for (j = 0; j < 2; j++) {
          top = tops[j];
          if (n !== focus && (x - half < 2 || x + half > W - 2 || top < 2 || top + h > H - 2 ||
            boxes.some(function (b) { return b[0] < x + half && b[2] > x - half && b[1] < top + h && b[3] > top; }))) continue;
          boxes.push([x - half, top, x + half, top + h]);
          ctx.globalAlpha = (ns && !ns.has(n) ? .3 : 1) * Math.min(1, .3 + n.z * 1.6);
          ctx.strokeText(n.name, x, top); ctx.fillStyle = T.label; ctx.fillText(n.name, x, top);
          if (main) {
            ctx.font = '600 ' + (fs - 1) + 'px ' + FONT;
            ctx.strokeText(rate, x, top + fs * 1.25);
            ctx.fillStyle = n.rate >= .005 ? S.up : n.rate <= -.005 ? S.down : T.stockLabel;
            ctx.fillText(rate, x, top + fs * 1.25);
          }
          break;
        }
      });
      ctx.globalAlpha = 1;
    }
    // 초당 약 30번만 그리고, 화면 밖·숨김·동작 줄이기 설정에서는 멈춘다. 가리키는 동안은 자전을 세운다.
    function globeFrame(now) {
      if (!cv.isConnected || !visible || !W) { lastAt = 0; return; }
      var gap = lastAt ? now - lastAt : 33;
      if (gap >= 30 || dirty) {
        if (!down && !pinch) {
          turn += inertia; inertia = Math.abs(inertia) > .0004 ? inertia * .93 : 0;
          if (!still && !hoverNode && !inertia) turn += Math.min(60, gap) / 1000 * .07 / view.k;
        }
        lastAt = now; dirty = false;
        placeGlobe(.12); drawGlobe();
      }
      if (!still || moving || inertia) raf = global.requestAnimationFrame(frame);
    }

    /* ───────── 입력 ───────── */
    function showTip(n, px, py) {
      if (!n || !n.tip) { tip.hidden = true; return; }
      tip.textContent = n.tip;
      tip.hidden = false;
      var tw = tip.offsetWidth, th = tip.offsetHeight;
      var x = Math.min(Math.max(8, px + 14), Math.max(8, W - tw - 8));
      var y = Math.min(Math.max(8, py + 14), Math.max(8, H - th - 8));
      tip.style.transform = 'translate(' + x + 'px,' + y + 'px)';
    }
    function localXY(e) {
      var r = cv.getBoundingClientRect();
      return { x: (e.clientX - r.left) * (W / r.width || 1), y: (e.clientY - r.top) * (H / r.height || 1) };
    }
    cv.addEventListener('pointerdown', function (e) {
      var p = localXY(e);
      pointers.set(e.pointerId, p);
      try { cv.setPointerCapture(e.pointerId); } catch (err) { /* 일부 환경 미지원 */ }
      if (pointers.size === 2) {
        var v = Array.from(pointers.values());
        pinch = { x: (v[0].x + v[1].x) / 2, y: (v[0].y + v[1].y) / 2, d: Math.hypot(v[0].x - v[1].x, v[0].y - v[1].y) || 1 };
        down = null;
        if (dragNode) { dragNode.fx = dragNode.fy = null; dragNode = null; }
        return;
      }
      var n = pick(p.x, p.y);
      down = { x: p.x, y: p.y, vx: view.x, vy: view.y, n: n, moved: false, turn: turn, tilt: tilt, px: p.x };
      inertia = 0;
      if (n && !globe && e.pointerType !== 'touch') { dragNode = n; var w = toWorld(p.x, p.y); n.fx = w.x; n.fy = w.y; reheat(.35); }
      else cv.classList.add('is-drag');
      tip.hidden = true;
    });
    cv.addEventListener('pointermove', function (e) {
      var p = localXY(e);
      if (pointers.has(e.pointerId)) pointers.set(e.pointerId, p);
      if (pinch && pointers.size === 2) {
        var v = Array.from(pointers.values()), d = Math.hypot(v[0].x - v[1].x, v[0].y - v[1].y) || 1;
        var mx = (v[0].x + v[1].x) / 2, my = (v[0].y + v[1].y) / 2;
        view.x += mx - pinch.x; view.y += my - pinch.y;
        pinch.x = mx; pinch.y = my;
        zoomAt(d / pinch.d, mx, my);
        pinch.d = d;
        return;
      }
      if (down) {
        var dx = p.x - down.x, dy = p.y - down.y;
        if (Math.abs(dx) + Math.abs(dy) > 3) down.moved = true;
        if (dragNode) { var w = toWorld(p.x, p.y); dragNode.fx = w.x; dragNode.fy = w.y; reheat(.35); }
        else if (globe) {   // 끌면 지구본이 돈다. 놓으면 마지막 속도로 조금 더 돈다.
          var per = 1 / (R * view.k);
          turn = down.turn + dx * per; tilt = Math.max(-1.35, Math.min(1.35, down.tilt + dy * per));
          inertia = still || !down.moved ? 0 : Math.max(-.08, Math.min(.08, (p.x - down.px) * per)); down.px = p.x;
          wake();
        }
        else { view.x = down.vx + dx; view.y = down.vy + dy; userMoved = true; wake(); }
        return;
      }
      var h = pick(p.x, p.y);
      if (h !== hoverNode) { hoverNode = h; cv.classList.toggle('is-node', !!h); wake(); }
      showTip(h, p.x, p.y);
    });
    function release(e) {
      pointers.delete(e.pointerId);
      if (pinch && pointers.size < 2) pinch = null;
      if (dragNode) { dragNode.fx = dragNode.fy = null; }
      if (e.type === 'pointerup' && down && !down.moved && down.n && typeof opts.onSelect === 'function') opts.onSelect(down.n);
      dragNode = null; down = null;
      cv.classList.remove('is-drag');
      wake();
    }
    cv.addEventListener('pointerup', release);
    cv.addEventListener('pointercancel', release);
    cv.addEventListener('pointerleave', function () {
      if (down) return;
      hoverNode = null; tip.hidden = true; cv.classList.remove('is-node'); wake();
    });
    cv.addEventListener('wheel', function (e) {
      if (e.ctrlKey || e.metaKey || !e.deltaY) return;   // 브라우저 확대/기본 동작 유지
      e.preventDefault();
      var delta = e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? H : 1), p = localXY(e);
      zoomAt(Math.exp(-Math.max(-120, Math.min(120, delta)) * .0015), p.x, p.y);
    }, { passive: false });

    /* ───────── 크기 ───────── */
    function resize() {
      var r = host.getBoundingClientRect();
      // 페이지 축소(zoom)와 무관한 안쪽 크기를 쓴다. 화면 좌표로 재면 캔버스가 창보다 작아진다.
      var w = host.clientWidth || Math.round(r.width), h = host.clientHeight || Math.round(r.height);
      if (!w || !h || (w === W && h === H)) return;
      W = w; H = h;
      cv.width = Math.round(W * DPR); cv.height = Math.round(H * DPR);
      cv.style.width = W + 'px'; cv.style.height = H + 'px';
      if (globe) { R = Math.min(W * .455, H * .44); placeGlobe(0); }
      if (needFit || !userMoved) fit();
      wake();
    }
    var ro = null;
    if (global.ResizeObserver) { ro = new global.ResizeObserver(resize); ro.observe(host); }
    else global.addEventListener('resize', resize);
    var io = null;
    if (globe && global.IntersectionObserver) {
      io = new global.IntersectionObserver(function (list) { visible = list[list.length - 1].isIntersecting; if (visible) wake(); });
      io.observe(host);
    }
    resize();

    return {
      setData: setData,
      setSelected: function (id) { if (id !== selId) { selId = id || ''; wake(); } },
      zoomBy: function (f) { zoomAt(f); },
      reset: function () { fit(); },
      resize: resize,
      // 테스트·진단용: 현재 그려진 노드 요약(좌표 제외)
      snapshot: function () {
        return { nodes: nodes.map(function (n) { return { id: n.id, kind: n.kind, name: n.name, rate: n.rate, cap: n.cap, links: n.adj.length }; }),
          links: links.length, zoom: Math.round(view.k / (fitK || 1) * 100) };
      },
      pickAt: function (px, py) { return pick(px, py); },
      worldToScreen: function (id) {
        var n = byId[id];
        return n ? { x: W / 2 + view.x + n.x * view.k, y: H / 2 + view.y + n.y * view.k } : null;
      },
      destroy: function () {
        destroyed = true;
        if (raf) global.cancelAnimationFrame(raf);
        if (io) io.disconnect();
        if (ro) ro.disconnect(); else global.removeEventListener('resize', resize);
        if (cv.parentNode) cv.parentNode.removeChild(cv);
        if (cap) cap.remove();
        if (tip.parentNode) tip.parentNode.removeChild(tip);
      }
    };
  }

  global.MarketMapGraph = { create: create, stockColor: stockColor };
})(window);
