/* 9Pay Market Atlas 관계도(옵시디언 그래프 뷰 형태) 렌더러.
   market-map.js가 만든 분야(group)·종목(stock) 노드와 소속 연결만 그린다.
   시세·분류·권한 판단은 하지 않으며, 값이 없는 종목은 임의 색·크기를 만들지 않는다.
   캔버스 한 장 + 자체 힘 시뮬레이션(외부 라이브러리 없음). 상태가 정지하면 프레임을 멈춘다.
   opts.solar=true면 같은 자료·입력 처리로 태양계 모양을 그린다(기본 보기). */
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
  function theme() {
    var dark = !!(global.document && document.documentElement.classList.contains('dark'));
    return dark
      ? { link: 'rgba(170,176,188,.26)', hot: 'rgba(143,211,208,.9)', dim: .14, group: '#8fd3d0',
          groupHalo: 'rgba(143,211,208,.16)', label: '#f1f1f2', stockLabel: '#c3c7ce', ring: '#ffffff', bridge: '#f1f1f2' }
      : { link: 'rgba(95,110,125,.28)', hot: 'rgba(7,87,89,.85)', dim: .16, group: '#075759',
          groupHalo: 'rgba(7,87,89,.12)', label: '#273332', stockLabel: '#4a5560', ring: '#075759', bridge: '#273332' };
  }

  function create(host, opts) {
    opts = opts || {};
    var solar = !!opts.solar;
    var cv = document.createElement('canvas'), ctx = cv.getContext('2d');
    cv.className = 'mtm-graph-canvas';
    cv.setAttribute('role', 'img');
    cv.setAttribute('aria-label', opts.label || (solar ? '분야와 종목의 태양계 지도.' : '분야와 종목의 소속 관계도.') + ' 같은 내용을 오른쪽 목록에서 확인할 수 있습니다.');
    var tip = document.createElement('div');
    tip.className = 'mtm-graph-tip';
    tip.hidden = true;
    host.appendChild(cv);
    host.appendChild(tip);

    var W = 0, H = 0, DPR = Math.max(1, global.devicePixelRatio || 1);
    var nodes = [], links = [], byId = Object.create(null), idsSig = '', dataSig = '';
    var view = { x: 0, y: 0, k: 1 }, fitK = 1, needFit = true, userMoved = false;
    var solarScope = '', sunHover = false;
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
      if (solar) { sig += JSON.stringify(data && data.center || {}); center = Object.assign({ r: center.r }, data && data.center); if (!center.up && sunHover) { sunHover = false; tip.hidden = true; cv.classList.remove('is-node'); } }
      if (sig === dataSig && nl.length === links.length) return;
      var sameShape = ids === idsSig, scope = solar ? (center.detail ? 'd:' : 'g:') + center.name : '';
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
        if (prev && solar && scope === solarScope) { o.orbit = prev.orbit; o.angle = prev.angle; }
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
      if (solar) {
        if (scope !== solarScope) { planets = []; solarScope = scope; fit(); }
        idsSig = ids; solarLayout();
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
      if (solar) { view.x = view.y = 0; view.k = fitK = 1; needFit = false; userMoved = false; cv.classList.remove('is-zoomed'); return true; }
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
      if (px === undefined) { px = W / 2; py = H / 2; }
      var ax = px - W / 2, ay = py - H / 2;
      view.x = ax - (ax - view.x) * (k / view.k);
      view.y = ay - (ay - view.y) * (k / view.k);
      view.k = k; userMoved = true;
      if (solar) cv.classList.toggle('is-zoomed', k > 1.01);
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
      if (solar) { solarFrame(now || 0); return; }
      var active = alpha > .0045 || down;
      if (active) { tick(); if (alpha > .05) tick(); if (!userMoved && !down) fitView(); }
      draw();
      dirty = false;
      if (active || dirty) raf = global.requestAnimationFrame(frame);
      else if (alpha <= .0045) alpha = 0;
    }

    /* ───────── 태양계 보기(2026-12-26) ─────────
       가운데 태양=지금 보는 범위, 행성=분야(전체) 또는 종목(분야 안). 가까운 궤도일수록 오늘 등락률이 높고 크기는 시가총액이다.
       확대·이동·선택·말풍선은 관계도와 같은 입력 처리를 쓴다. */
    var ORBITS = [3, 4, 5, 5, 6, 7], PHASE = [.5, 1.25, .2, 1.12, .45, .33], TAU = Math.PI * 2;
    var spin = 0, lastAt = 0, visible = true, center = {}, planets = [], belt = [], stars = [], moving = false;
    var still = !!(global.matchMedia && global.matchMedia('(prefers-reduced-motion: reduce)').matches);
    function rate2(v) { return v === null || !isFinite(v) ? '시세 없음' : Math.abs(v) < .005 ? '0.00%' : (v > 0 ? '+' : '') + v.toFixed(2) + '%'; }
    function solarRgb(rate, max) {
      if (rate === null || !isFinite(rate)) return [130, 138, 150];
      var t = Math.pow(Math.min(1, Math.abs(rate) / max), .6), to = toneRgb(rate > 0, false).map(function (c) { return Math.round(c + (255 - c) * .18); });   // 밤하늘 바탕이라 조금 밝게
      return [158, 166, 180].map(function (v, i) { return lerp(v, to[i], t); });
    }
    function rgba(c, a) { return 'rgba(' + c.join(',') + ',' + a + ')'; }
    function shade(c, k) { return c.map(function (v) { return Math.max(0, Math.min(255, Math.round(v * k))); }); }
    function solarLayout() {
      var groups = nodes.filter(function (n) { return n.kind === 'group'; }), stocks = nodes.filter(function (n) { return n.kind === 'stock'; });
      var pool = center.detail ? stocks : groups, limit = center.detail ? 24 : 30, first = !planets.length;
      nodes.forEach(function (n) {
        n.hide = true;
        n.weight = n.kind === 'group' ? n.adj.reduce(function (sum, s) { return sum + (s.cap || 0); }, 0) : n.cap || 0;
      });
      pool = pool.slice().sort(function (a, b) { return b.weight - a.weight; });
      belt = pool.slice(limit);
      planets = pool.slice(0, limit).sort(function (a, b) {
        var ra = a.rate === null ? -Infinity : a.rate, rb = b.rate === null ? -Infinity : b.rate;
        return rb > ra ? 1 : rb < ra ? -1 : 0;
      });
      var max = planets.reduce(function (m, n) { return Math.max(m, n.weight); }, 1), i = 0;
      ORBITS.forEach(function (count, orbit) {
        for (var k = 0; k < count && i < planets.length; k++, i++) {
          var n = planets[i];
          n.hide = false; n.size = (center.detail ? 9 : 10) + Math.pow(n.weight / max, .4) * (center.detail ? 30 : 34);
          n.toOrbit = orbit; n.toAngle = k / count * TAU + PHASE[orbit];
          if (first || n.orbit === undefined) { n.orbit = n.toOrbit; n.angle = n.toAngle; }
        }
      });
      belt.forEach(function (n) { n.hide = false; });
      // 분야 하나만 볼 때는 그 분야 점이 태양이다.
      center.node = center.detail && groups.length === 1 ? groups[0] : null;
      if (center.node) center.node.hide = false;
      placeSolar(0);
    }
    function orbitRadius(o) {
      var edge = W < 700 ? .17 : .135, k = Math.pow(o / 5, .95);
      return { x: W * (edge + k * (.455 - edge)), y: H * (.17 + k * .25) };
    }
    function placeSolar(ease) {
      var m = W < 700 ? .52 : Math.min(1.1, W / 1250);
      moving = false;
      planets.forEach(function (n) {
        var d = n.toOrbit - n.orbit, turn = (n.toAngle - n.angle) % TAU;
        if (turn > Math.PI) turn -= TAU; else if (turn < -Math.PI) turn += TAU;
        if (Math.abs(d) + Math.abs(turn) < .004 || !ease || still) { n.orbit = n.toOrbit; n.angle = n.toAngle; }
        else { n.orbit += d * ease; n.angle += turn * ease; moving = true; }
        var r = orbitRadius(n.orbit), a = n.angle + spin * .1;
        n.x = Math.cos(a) * r.x; n.y = Math.sin(a) * r.y; n.z = Math.sin(a);
        n.r = n.size * m * (1 + n.z * .14);
      });
      var edge = orbitRadius(5);
      belt.forEach(function (n, i) {
        var k = 1.045 + (i * 13 % 17) / 17 * .075, a = i * 2.39996 + spin * .1;
        n.x = Math.cos(a) * edge.x * k; n.y = Math.sin(a) * edge.y * k; n.r = 1.8;
      });
      center.r = Math.min(W * (W < 700 ? .075 : .052), H * .085);
      if (center.node) { center.node.x = center.node.y = 0; center.node.r = center.r; }
    }
    function makeStars() {
      var q = 7;
      function rnd() { q = q * 16807 % 2147483647; return q / 2147483647; }
      stars = [];
      for (var i = 0, n = Math.round(W * H / 2600); i < n; i++) stars.push([rnd() * W, rnd() * H, rnd() < .06 ? 3 : 1 + rnd(), .15 + rnd() * .6]);
    }
    function sphere(n, max) {
      var c = solarRgb(n.rate, max), d = Math.sqrt(n.x * n.x + n.y * n.y) || 1, r = n.r;
      var lx = n.x - n.x / d * r * .5, ly = n.y - n.y / d * r * .5 - r * .1;
      var g = ctx.createRadialGradient(n.x, n.y, r * .8, n.x, n.y, r * 1.7);
      g.addColorStop(0, n.focus ? 'rgba(255,196,92,.6)' : rgba(c, .28)); g.addColorStop(1, rgba(c, 0));
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(n.x, n.y, r * 1.7, 0, 7); ctx.fill();
      g = ctx.createRadialGradient(lx, ly, r * .05, lx, ly, r * 1.65);
      g.addColorStop(0, rgba(shade(c, 1.45), 1)); g.addColorStop(.4, rgba(c, 1)); g.addColorStop(1, rgba(shade(c, .22), 1));
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(n.x, n.y, r, 0, 7); ctx.fill();
    }
    // 행성 둘레의 작은 점 = 소속 종목. 뒤쪽 반은 행성보다 먼저, 앞쪽 반은 나중에 그린다.
    function dust(n, front) {
      var small = W < 700 ? .55 : 1, count = n.adj.length;
      for (var i = 0; i < count; i++) {
        var a = i * 2.39996 + spin * (.5 + .3 * (i % 3)), y = Math.sin(a);
        if (y > 0 !== front) continue;
        var far = n.r * 1.45 + (4 + (i * 7 % 11) / 10 * (5 + Math.sqrt(count) * 1.05)) * small, s = (i < 6 ? 3.4 : 1.9) * (small < 1 ? .7 : 1);
        ctx.fillStyle = rgba(solarRgb(n.adj[i].rate, 5), i < 6 ? .95 : .6);
        ctx.fillRect(n.x + Math.cos(a) * far - s / 2, n.y + y * far * .42 - s / 2, s, s);
      }
    }
    function planet(n) {
      var inv = 1 / view.k;
      if (n.kind === 'group') dust(n, false);
      sphere(n, center.detail ? 5 : 1.3);
      if (n.kind === 'group') dust(n, true);
      if (n === hoverNode || n.id === selId) {
        ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.6 * inv;
        ctx.beginPath(); ctx.arc(n.x, n.y, n.r + 4 * inv, 0, 7); ctx.stroke();
      }
    }
    function drawSolar() {
      var g, i, r, k = view.k, small = W < 700;
      ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
      g = ctx.createRadialGradient(W / 2, H / 2, 0, W / 2, H / 2, Math.max(W, H) * .62);
      g.addColorStop(0, '#1b1d33'); g.addColorStop(.45, '#0d1122'); g.addColorStop(1, '#070a14');
      ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
      stars.forEach(function (s) { ctx.fillStyle = 'rgba(215,225,255,' + s[3] + ')'; ctx.fillRect(s[0], s[1], s[2] * .8, s[2] * .8); });
      ctx.translate(W / 2 + view.x, H / 2 + view.y); ctx.scale(k, k);
      for (i = 0; i < 6; i++) {
        if (!planets.some(function (n) { return n.toOrbit === i; })) continue;
        r = orbitRadius(i);
        ctx.strokeStyle = hoverNode && hoverNode.toOrbit === i && !hoverNode.hide ? 'rgba(190,205,255,.55)' : 'rgba(150,170,225,.2)';
        ctx.lineWidth = 1 / k; ctx.beginPath(); ctx.ellipse(0, 0, r.x, r.y, 0, 0, 7); ctx.stroke();
      }
      belt.forEach(function (n) {
        ctx.fillStyle = rgba(solarRgb(n.rate, center.detail ? 5 : 1.3), n === hoverNode ? 1 : .75);
        ctx.beginPath(); ctx.arc(n.x, n.y, n === hoverNode ? 4 : n.r, 0, 7); ctx.fill();
      });
      var order = planets.slice().sort(function (a, b) { return a.z - b.z; }), sr = center.r;
      order.forEach(function (n) { if (n.z < 0) planet(n); });
      g = ctx.createRadialGradient(0, 0, sr * .6, 0, 0, sr * 2.6);
      g.addColorStop(0, 'rgba(255,190,90,.6)'); g.addColorStop(.4, 'rgba(255,150,60,.16)'); g.addColorStop(1, 'rgba(255,140,50,0)');
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, sr * 2.6, 0, 7); ctx.fill();
      g = ctx.createRadialGradient(-sr * .2, -sr * .2, 0, 0, 0, sr);
      g.addColorStop(0, '#fff6d8'); g.addColorStop(.55, '#ffd278'); g.addColorStop(1, '#f79a3c');
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, sr, 0, 7); ctx.fill();
      if (sunHover) { ctx.strokeStyle = 'rgba(255,240,205,.9)'; ctx.lineWidth = 2 / k; ctx.beginPath(); ctx.arc(0, 0, sr + 4 / k, 0, 7); ctx.stroke(); }
      order.forEach(function (n) { if (n.z >= 0) planet(n); });

      // 글자는 확대해도 같은 크기로 두고, 겹치면 큰 행성 이름을 남긴다(확대하면 숨은 이름이 나온다).
      ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
      var ox = W / 2 + view.x, oy = H / 2 + view.y, name = center.name || '', fs = small ? 12 : 16, wide = sr * k * 1.75;
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillStyle = '#4a2505';
      for (ctx.font = '700 ' + fs + 'px ' + FONT; fs > 9 && ctx.measureText(name).width > wide; ctx.font = '700 ' + fs + 'px ' + FONT) fs--;
      ctx.fillText(name, ox, oy - (sr * k > 34 ? 8 : 0));
      if (sr * k > 34) { ctx.font = '600 12px ' + FONT; ctx.fillText(center.note || '', ox, oy + 12); }
      var boxes = [[ox - sr * k, oy - sr * k, ox + sr * k, oy + sr * k]], size = small ? 11 : 13;
      planets.forEach(function (n) { r = n.r * k * .8; boxes.push([ox + n.x * k - r, oy + n.y * k - r, ox + n.x * k + r, oy + n.y * k + r]); });
      ctx.textBaseline = 'top'; ctx.lineJoin = 'round'; ctx.strokeStyle = 'rgba(8,11,22,.85)'; ctx.lineWidth = 3.5;
      planets.slice().sort(function (a, b) { return (b === hoverNode) - (a === hoverNode) || b.weight - a.weight; }).forEach(function (n) {
        var x = ox + n.x * k, y = oy + n.y * k, rate = rate2(n.rate), h = size * 2.35, half, tops, j, top;
        ctx.font = '600 ' + (size - 1) + 'px ' + FONT; half = ctx.measureText(rate).width;
        ctx.font = '700 ' + size + 'px ' + FONT; half = Math.max(half, ctx.measureText(n.name).width) / 2 + 3;
        tops = [y + n.r * k + 6, y - n.r * k - 6 - h];
        for (j = 0; j < 2; j++) {
          top = tops[j];
          if (n !== hoverNode && (x - half < 4 || x + half > W - 4 || top < 4 || top + h > H - 4 ||
            boxes.some(function (b) { return b[0] < x + half && b[2] > x - half && b[1] < top + h && b[3] > top; }))) continue;
          boxes.push([x - half, top, x + half, top + h]);
          ctx.strokeText(n.name, x, top); ctx.fillStyle = '#f3f5fb'; ctx.fillText(n.name, x, top);
          ctx.font = '600 ' + (size - 1) + 'px ' + FONT;
          ctx.strokeText(rate, x, top + size * 1.25);
          ctx.fillStyle = n.rate >= .005 ? 'rgb(' + toneRgb(true, true).join(',') + ')' : n.rate <= -.005 ? 'rgb(' + toneRgb(false, true).join(',') + ')' : '#c3c9d4';
          ctx.fillText(rate, x, top + size * 1.25);
          break;
        }
      });
    }
    // 초당 약 30번만 그리고, 화면 밖·숨김·동작 줄이기 설정에서는 멈춘다. 행성을 가리키는 동안은 자전·공전을 세운다.
    function solarFrame(now) {
      if (!cv.isConnected || !visible) { lastAt = 0; return; }
      var gap = lastAt ? now - lastAt : 33;
      if (gap >= 30 || dirty) {
        if (!still && !hoverNode && !down && !pinch) spin += Math.min(60, gap) / 1000 * .35;
        lastAt = now; dirty = false;
        placeSolar(.12); drawSolar();
      }
      if (!still || moving) raf = global.requestAnimationFrame(frame);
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
    // 가운데 태양. 위 단계가 있을 때만(center.up) 누를 수 있고, 앞을 지나는 행성이 먼저다.
    // 분야 하나만 볼 때 태양 자리에 놓인 분야 점(solarLayout의 center.node)도 태양으로 본다.
    function onSun(p, n) {
      if (!solar || !center.up || n && !(center.detail && n.kind === 'group')) return false;
      var w = toWorld(p.x, p.y);
      return w.x * w.x + w.y * w.y <= center.r * center.r;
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
      down = { x: p.x, y: p.y, vx: view.x, vy: view.y, n: n, sun: onSun(p, n), moved: false };
      if (n && !solar && e.pointerType !== 'touch') { dragNode = n; var w = toWorld(p.x, p.y); n.fx = w.x; n.fy = w.y; reheat(.35); }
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
        else { view.x = down.vx + dx; view.y = down.vy + dy; userMoved = true; wake(); }
        return;
      }
      var h = pick(p.x, p.y), sun = onSun(p, h);
      var about = sun && h && h.tip ? h.tip + ' · ' : '';
      if (sun) h = null;
      if (h !== hoverNode || sun !== sunHover) { hoverNode = h; sunHover = sun; cv.classList.toggle('is-node', !!h || sun); wake(); }
      showTip(sun ? { tip: about + '누르면 ' + center.up + ' 단계로 올라갑니다' } : h, p.x, p.y);
    });
    function release(e) {
      pointers.delete(e.pointerId);
      if (pinch && pointers.size < 2) pinch = null;
      if (dragNode) { dragNode.fx = dragNode.fy = null; }
      if (e.type === 'pointerup' && down && !down.moved && down.n && !down.sun && typeof opts.onSelect === 'function') opts.onSelect(down.n);
      else if (e.type === 'pointerup' && down && !down.moved && down.sun && typeof opts.onUp === 'function') opts.onUp();
      dragNode = null; down = null;
      cv.classList.remove('is-drag');
      wake();
    }
    cv.addEventListener('pointerup', release);
    cv.addEventListener('pointercancel', release);
    cv.addEventListener('pointerleave', function () {
      if (down) return;
      hoverNode = null; sunHover = false; tip.hidden = true; cv.classList.remove('is-node'); wake();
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
      if (solar) { makeStars(); placeSolar(0); }
      if (needFit || !userMoved) fit();
      wake();
    }
    var ro = null;
    if (global.ResizeObserver) { ro = new global.ResizeObserver(resize); ro.observe(host); }
    else global.addEventListener('resize', resize);
    var io = null;
    if (solar && global.IntersectionObserver) {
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
        if (tip.parentNode) tip.parentNode.removeChild(tip);
      }
    };
  }

  global.MarketMapGraph = { create: create, stockColor: stockColor };
})(window);
