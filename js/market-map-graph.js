/* 9Pay Market Atlas 관계도(옵시디언 그래프 뷰 형태) 렌더러.
   market-map.js가 만든 분야(group)·종목(stock) 노드와 소속 연결만 그린다.
   시세·분류·권한 판단은 하지 않으며, 값이 없는 종목은 임의 색·크기를 만들지 않는다.
   캔버스 한 장 + 자체 힘 시뮬레이션(외부 라이브러리 없음). 상태가 정지하면 프레임을 멈춘다. */
(function (global) {
  'use strict';

  var FONT = '"Pretendard Variable",Pretendard,"Noto Sans KR",system-ui,sans-serif';
  var MIN_K = .25, MAX_K = 5;

  function lerp(a, b, t) { return Math.round(a + (b - a) * t); }
  function mix(from, to, t) {
    return 'rgb(' + lerp(from[0], to[0], t) + ',' + lerp(from[1], to[1], t) + ',' + lerp(from[2], to[2], t) + ')';
  }
  // 상승 빨강·하락 파랑(사이트 공통 의미색), 등락률 크기에 따라 옅은→진한 단계.
  // 2026-12-19 사용자 지시: 섹터 점도 소속 종목 평균 등락률로 색을 낸다(종목과 같은 빨강/파랑, 평균이라 3%에서 최대 진하기). 시세 미확인은 기존 녹색.
  function groupColor(rate) {
    if (rate === null || rate === undefined || !isFinite(rate)) return null;
    var t = Math.min(1, Math.abs(rate) / 3);
    if (rate > 0) return mix([232, 150, 142], [196, 52, 44], t);
    if (rate < 0) return mix([140, 176, 226], [20, 84, 186], t);
    return 'rgb(154,163,173)';
  }
  function stockColor(rate) {
    if (rate === null || rate === undefined || !isFinite(rate)) return 'rgb(154,163,173)';
    var t = Math.min(1, Math.abs(rate) / 6);
    if (rate > 0) return mix([238, 190, 185], [205, 70, 60], t);
    if (rate < 0) return mix([172, 198, 234], [28, 98, 196], t);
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
    var cv = document.createElement('canvas'), ctx = cv.getContext('2d');
    cv.className = 'mtm-graph-canvas';
    cv.setAttribute('role', 'img');
    cv.setAttribute('aria-label', opts.label || '분야와 종목의 소속 관계도. 같은 내용을 오른쪽 목록에서 확인할 수 있습니다.');
    var tip = document.createElement('div');
    tip.className = 'mtm-graph-tip';
    tip.hidden = true;
    host.appendChild(cv);
    host.appendChild(tip);

    var W = 0, H = 0, DPR = Math.max(1, global.devicePixelRatio || 1);
    var nodes = [], links = [], byId = Object.create(null), idsSig = '', dataSig = '';
    var view = { x: 0, y: 0, k: 1 }, fitK = 1, needFit = true, userMoved = false;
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
      if (sig === dataSig && nl.length === links.length) return;
      var sameShape = ids === idsSig;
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
      if (!sameShape) {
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
    function frame() {
      raf = 0;
      if (destroyed) return;
      var active = alpha > .0045 || down;
      if (active) { tick(); if (alpha > .05) tick(); if (!userMoved && !down) fitView(); }
      draw();
      dirty = false;
      if (active || dirty) raf = global.requestAnimationFrame(frame);
      else if (alpha <= .0045) alpha = 0;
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
      return { x: e.clientX - r.left, y: e.clientY - r.top };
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
      down = { x: p.x, y: p.y, vx: view.x, vy: view.y, n: n, moved: false };
      if (n && e.pointerType !== 'touch') { dragNode = n; var w = toWorld(p.x, p.y); n.fx = w.x; n.fy = w.y; reheat(.35); }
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
      var w = Math.round(r.width), h = Math.round(r.height);
      if (!w || !h || (w === W && h === H)) return;
      W = w; H = h;
      cv.width = Math.round(W * DPR); cv.height = Math.round(H * DPR);
      cv.style.width = W + 'px'; cv.style.height = H + 'px';
      if (needFit || !userMoved) fit();
      wake();
    }
    var ro = null;
    if (global.ResizeObserver) { ro = new global.ResizeObserver(resize); ro.observe(host); }
    else global.addEventListener('resize', resize);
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
        if (ro) ro.disconnect(); else global.removeEventListener('resize', resize);
        if (cv.parentNode) cv.parentNode.removeChild(cv);
        if (tip.parentNode) tip.parentNode.removeChild(tip);
      }
    };
  }

  global.MarketMapGraph = { create: create, stockColor: stockColor };
})(window);
