/**
 * 차트 오버레이 층 + 수동 드로잉 공통 모듈(2026-10-14) - 차트검색·실시간 시세(stock-search.js)와 종목분석(foreign-flow.js)이 같이 쓴다.
 *
 * 한 화면의 차트마다 캔버스 층 하나를 만들고, 그 위에 (1) 다른 모듈이 등록한 아래층(자동 파동 등, addLayer)과
 * (2) 사용자가 그린 도형(직선·동그라미·박스·가로선·형광펜·연필)을 같은 좌표 변환·같은 다시 그리기 일정으로 그린다.
 * 화면 차이는 옵션으로 둔다: 캔버스 범위(전체/가격 패널), 좌표 방식(logical 앵커/시간·가격), 저장 키·종류, 계정 저장 여부, 색.
 *
 *   var ctl = NineChartDrawing.attach({ core, container, chart, series, bars, key, timeframe, className, bounds, point, tools, buttons, store, style, sync });
 *   ctl.addLayer('wave', function (ctx, view) { ... view.coord({time, price}) ... });
 *   ctl.detach();   // 이벤트·옵저버·구독·캔버스·프리미티브를 모두 해제(저장된 도형 데이터는 지우지 않는다)
 */
(function (global) {
  'use strict';

  var DRAWING_API_URL = 'https://goodbyestar.cloud/chart-drawings';
  var DRAWING_AUTH_URL = 'https://goodbyestar.cloud/auth/google/me';
  var DRAWING_PUSH_DELAY_MS = 1500;
  var DRAWING_MAX_PATH_POINTS = 120;
  var MOVE_THRESHOLD_PX = 4;
  var ALL_KINDS = ['lines', 'paths', 'circles', 'hlines', 'boxes'];
  var MODES = ['line', 'pencil', 'pen', 'circle', 'box', 'hline', 'measure'];

  // ---- 계정 저장(2026-10-10 "로그인 기반으로 저장") ----
  // 로그인(Google)하면 종목·봉 주기별로 서버(GET/PUT /chart-drawings)에도 저장하고, 아니면 브라우저에만 둔다. 브라우저 저장은 항상 먼저 쓰는 캐시다.
  // 차트를 열 때 서버에 값이 있으면 서버 값을 쓰고, 없고 이 브라우저에만 있으면 한 번 올린다. 저장은 1.5초 묶음 1회, 연필 선은 점을 솎아 올린다.
  var drawingSync = { authPromise: null, revisions: {}, timers: {}, pending: {} };

  function drawingAuth() {
    if (!drawingSync.authPromise && typeof fetch !== 'function') drawingSync.authPromise = Promise.resolve(false);
    if (!drawingSync.authPromise) {
      drawingSync.authPromise = fetch(DRAWING_AUTH_URL, { credentials: 'include', cache: 'no-store' })
        .then(function (r) { return r.json(); })
        .then(function (body) { var a = body && body.data ? body.data : {}; return !!(a.configured && a.authenticated); })
        .catch(function () { return false; });
    }
    return drawingSync.authPromise;
  }

  function drawingSyncKey(d) { return String(d.key || '') + '|' + String(d.timeframe || 'day'); }
  function drawingSyncable(d) { return !!d && d.sync !== false && d.timeframe !== 'minute' && /^[A-Za-z0-9._-]{1,20}$/.test(String(d.key || '')); }

  function thinDrawingPath(path) {
    if (!Array.isArray(path) || path.length <= DRAWING_MAX_PATH_POINTS) return path;
    var out = [], step = (path.length - 1) / (DRAWING_MAX_PATH_POINTS - 1);
    for (var i = 0; i < DRAWING_MAX_PATH_POINTS; i++) out.push(path[Math.round(i * step)]);
    return out;
  }

  // 저장하는 모양 하나로 모은다(브라우저·계정·되돌리기가 같이 쓴다). 형광펜·연필은 점 배열이라 색과 도구를 같은 순서의 별도 목록에 둔다.
  function shapesRecord(d, kinds) {
    var out = {}, paths = d.paths || [];
    (kinds || ALL_KINDS).forEach(function (kind) {
      out[kind] = kind === 'hlines' ? (d.hlines || []).map(function (item) { return item.color ? { price: item.price, color: item.color } : { price: item.price }; }) : (d[kind] || []);
    });
    if (out.paths) {
      out.pathColors = paths.map(function (path) { return validColor(path && path.color); });
      if (paths.some(isPen)) out.pathTools = paths.map(function (path) { return isPen(path) ? 'pen' : ''; });
    }
    return out;
  }

  function drawingsPayload(d) {
    var out = shapesRecord(d);
    out.paths = out.paths.map(thinDrawingPath);
    return out;
  }

  function drawingsHaveShapes(payload) {
    return ALL_KINDS.some(function (kind) { return payload[kind] && payload[kind].length; });
  }

  function pushDrawings(d, keepalive, retried) {
    var key = drawingSyncKey(d);
    return fetch(DRAWING_API_URL, {
      method: 'PUT', credentials: 'include', keepalive: !!keepalive,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code: d.key, timeframe: d.timeframe, drawings: drawingsPayload(d), revision: drawingSync.revisions[key] || 0 })
    }).then(function (response) {
      if (response.status === 409 && !retried) {
        // 다른 기기가 먼저 바꿨다: 최신 revision만 받아 이 화면의 현재 상태로 한 번 더 덮어쓴다(마지막 저장 우선).
        return fetch(DRAWING_API_URL + '?code=' + encodeURIComponent(d.key) + '&timeframe=' + encodeURIComponent(d.timeframe), { credentials: 'include', cache: 'no-store' })
          .then(function (r) { return r.json(); })
          .then(function (body) { var x = body && body.data ? body.data : body; drawingSync.revisions[key] = x.revision || 0; return pushDrawings(d, keepalive, true); });
      }
      if (!response.ok) throw new Error('HTTP ' + response.status);
      return response.json().then(function (body) { var x = body && body.data ? body.data : body; drawingSync.revisions[key] = x.revision || 0; });
    }).catch(function () { /* 서버 저장 실패는 조용히 넘어간다 - 브라우저 저장본이 남아 있다 */ });
  }

  function scheduleDrawingPush(d) {
    if (!drawingSyncable(d) || typeof global.setTimeout !== 'function') return;
    var key = drawingSyncKey(d);
    drawingSync.pending[key] = d;
    if (drawingSync.timers[key]) global.clearTimeout(drawingSync.timers[key]);
    drawingSync.timers[key] = global.setTimeout(function () {
      delete drawingSync.timers[key];
      var target = drawingSync.pending[key];
      delete drawingSync.pending[key];
      if (target) drawingAuth().then(function (auth) { if (auth) pushDrawings(target, false); });
    }, DRAWING_PUSH_DELAY_MS);
  }

  function flushPendingDrawings() {
    Object.keys(drawingSync.pending).forEach(function (key) {
      var target = drawingSync.pending[key];
      delete drawingSync.pending[key];
      if (drawingSync.timers[key]) { global.clearTimeout(drawingSync.timers[key]); delete drawingSync.timers[key]; }
      if (target && drawingSync.authPromise) pushDrawings(target, true);
    });
  }
  if (typeof global.addEventListener === 'function') global.addEventListener('pagehide', flushPendingDrawings);

  // current: 이 도형 묶음이 아직 화면에 붙어 있는 컨트롤러인지 확인하는 함수(그 사이 종목·주기가 바뀌면 늦게 온 응답을 버린다)
  function pullDrawings(d, isCurrent, applied) {
    if (!drawingSyncable(d)) return;
    drawingAuth().then(function (auth) {
      if (!auth) return null;
      return fetch(DRAWING_API_URL + '?code=' + encodeURIComponent(d.key) + '&timeframe=' + encodeURIComponent(d.timeframe), { credentials: 'include', cache: 'no-store' })
        .then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
        .then(function (body) {
          var x = body && body.data ? body.data : body;
          drawingSync.revisions[drawingSyncKey(d)] = x.revision || 0;
          if (isCurrent && !isCurrent()) return;
          if (x.drawings) {
            d.lines = x.drawings.lines || [];
            d.paths = x.drawings.paths || [];
            attachPathMeta(d.paths, x.drawings);
            d.circles = x.drawings.circles || [];
            d.hlines = x.drawings.hlines || [];
            d.boxes = x.drawings.boxes || [];
            if (applied) applied();
          } else if (drawingsHaveShapes(drawingsPayload(d))) {
            pushDrawings(d, false);                          // 이 브라우저에만 있던 도형을 계정으로 한 번 옮긴다
          }
        });
    }).catch(function () { /* 서버를 못 불러와도 브라우저 저장본으로 계속 동작 */ });
  }

  // ---- 브라우저 저장 ----
  // store: { key(code, tf) -> 문자열, kinds: 저장할 종류, legacyArray: 예전 추세선 배열 형식도 읽는다 }
  function emptyShapes() { return { lines: [], paths: [], circles: [], hlines: [], boxes: [] }; }

  function loadShapes(store, key, timeframe) {
    var out = emptyShapes();
    try {
      var raw = global.localStorage.getItem(store.key(key, timeframe));
      var parsed = raw ? JSON.parse(raw) : [];
      if (Array.isArray(parsed)) { if (store.legacyArray) out.lines = parsed; return out; }   // 기존 추세선 배열 저장값도 그대로 복원한다
      ALL_KINDS.forEach(function (kind) { out[kind] = Array.isArray(parsed && parsed[kind]) ? parsed[kind] : []; });
      attachPathMeta(out.paths, parsed);
      return out;
    } catch (e) { return emptyShapes(); }
  }

  function writeShapesLocal(store, d) {
    try {
      global.localStorage.setItem(store.key(d.key, d.timeframe), JSON.stringify(shapesRecord(d, store.kinds)));
    } catch (e) { /* localStorage를 사용할 수 없는 환경에서도 차트는 계속 동작 */ }
  }

  // ---- 좌표 변환 ----
  // anchored(차트검색): 시간 + logical 위치 + 마지막 봉 기준 오프셋을 같이 저장해, 마지막 봉 오른쪽 빈 공간에도 도형을 둘 수 있고 확대·과거 이동을 따라간다.
  // timePrice(종목분석): 시간 + 가격만 저장한다(저장 형식이 예전과 같다).
  function anchoredFromXY(d, x, y) {
    var scale = d.chart.timeScale();
    var time = scale.coordinateToTime(x);
    var logical = scale.coordinateToLogical(x);
    var price = d.series.coordinateToPrice(y);
    if (price == null || !isFinite(Number(price)) || (time == null && logical == null)) return null;
    var point = { time: time, price: Number(price) };
    if (logical != null && isFinite(Number(logical))) {
      point.logical = Number(logical);
      var bars = d.bars || [];
      var anchorTime = bars.length ? bars[bars.length - 1].date : time;
      var anchorX = anchorTime == null ? null : scale.timeToCoordinate(anchorTime);
      var anchorLogical = anchorX == null ? null : scale.coordinateToLogical(anchorX);
      if (anchorLogical != null) {
        point.anchorTime = anchorTime;
        point.logicalOffset = point.logical - Number(anchorLogical);
      }
    }
    return point;
  }

  // 연필은 글씨·작은 동그라미도 그대로 남아야 한다. 차트의 logical은 봉 단위 정수라 봉 안쪽 위치를 소수로 더한다.
  function penFromXY(d, x, y) {
    var point = anchoredFromXY(d, x, y);
    if (!point || point.logical == null) return point;
    var scale = d.chart.timeScale(), x0 = scale.logicalToCoordinate(point.logical), x1 = scale.logicalToCoordinate(point.logical + 1);
    if (x0 == null || x1 == null || !(x1 - x0 > 0)) return point;
    var part = Math.round((x - x0) / (x1 - x0) * 1000) / 1000;
    point.logical = Math.round((point.logical + part) * 1000) / 1000;
    if (point.logicalOffset != null) point.logicalOffset = Math.round((point.logicalOffset + part) * 1000) / 1000;
    point.price = Number(point.price.toPrecision(8));   // 화면에서 차이가 없는 자릿수는 저장하지 않는다
    return point;
  }

  // 곧은 구간의 점을 화면 0.7px 안에서 솎는다(계정 저장은 한 차트에 64KB까지라 획을 가볍게 둔다).
  function simplifyPath(path, coord) {
    var xy = path.map(coord), keep = {}, stack = [[0, path.length - 1]];
    if (!xy.every(Boolean)) return path;
    keep[0] = keep[path.length - 1] = true;
    while (stack.length) {
      var range = stack.pop(), far = 0, at = -1;
      for (var i = range[0] + 1; i < range[1]; i++) {
        var gap = segmentDistance(xy[i].x, xy[i].y, xy[range[0]], xy[range[1]]);
        if (gap > far) { far = gap; at = i; }
      }
      if (far > 0.7) { keep[at] = true; stack.push([range[0], at], [at, range[1]]); }
    }
    return path.filter(function (point, index) { return keep[index]; });
  }

  // 차트 라이브러리는 정수 봉 위치만 좌표로 바꾼다(소수는 0을 돌려준다). 연필의 봉 안쪽 위치는 양옆 봉 사이를 나눠 구한다.
  function logicalToX(scale, logical) {
    var base = Math.floor(logical), part = logical - base, x0 = scale.logicalToCoordinate(base);
    if (!part || x0 == null) return x0;
    var x1 = scale.logicalToCoordinate(base + 1);
    return x1 == null ? x0 : Number(x0) + (Number(x1) - Number(x0)) * part;
  }

  function anchoredToXY(d, point) {
    if (!point) return null;
    var scale = d.chart.timeScale();
    var logical = point.logical;
    if (point.anchorTime != null && point.logicalOffset != null) {
      var anchorX = scale.timeToCoordinate(point.anchorTime);
      var anchorLogical = anchorX == null ? null : scale.coordinateToLogical(anchorX);
      if (anchorLogical != null) logical = Number(anchorLogical) + Number(point.logicalOffset);
    }
    var x = logical != null ? logicalToX(scale, logical) : scale.timeToCoordinate(point.time);
    var y = d.series.priceToCoordinate(point.price);
    return x == null || y == null ? null : { x: Number(x), y: Number(y) };
  }

  function timePriceFromXY(d, x, y) {
    var time = d.chart.timeScale().coordinateToTime(x), price = d.series.coordinateToPrice(y);
    return time == null || price == null || !isFinite(price) ? null : { time: time, price: Number(price) };
  }

  function timePriceToXY(d, point) {
    if (!point) return null;
    var x = d.chart.timeScale().timeToCoordinate(point.time), y = d.series.priceToCoordinate(point.price);
    return x == null || y == null || !isFinite(x) || !isFinite(y) ? null : { x: x, y: y };
  }

  function segmentDistance(x, y, a, b) {
    var dx=b.x-a.x,dy=b.y-a.y,len=dx*dx+dy*dy;
    var t=len?Math.max(0,Math.min(1,((x-a.x)*dx+(y-a.y)*dy)/len)):0;
    return Math.hypot(x-a.x-t*dx,y-a.y-t*dy);
  }
  // Hit only user-drawn strokes, in reverse painting order.
  function shapeAt(d, coord, x, y, width, tolerance) {
    var tol=tolerance||7,hit=null;
    function scan(kind, test) {
      var rows=d[kind]||[];
      for(var i=rows.length-1;i>=0;i--)if(test(rows[i]))return {kind:kind,index:i};
      return null;
    }
    function horizontal(shape) {
      var y0=d.series.priceToCoordinate(shape.price),lb=shape._label;
      return y0!=null && ((x>=0&&x<=width&&Math.abs(y-y0)<=tol) ||
        (lb&&x>=lb.x1&&x<=lb.x2&&y>=lb.y1&&y<=lb.y2));
    }
    // 측정은 여러 개를 동시에 둔다(2026-12-03). 라벨 상자도 적중 영역에 넣어 개별 삭제·이동이 쉽도록 한다.
    hit=scan('measures',function(m){
      var ma=coord(m.start),mb=coord(m.end),lb=m._label;
      if(lb&&x>=lb.x1&&x<=lb.x2&&y>=lb.y1&&y<=lb.y2)return true;
      if(!ma||!mb)return false;
      var cx=(ma.x+mb.x)/2,cy=(ma.y+mb.y)/2;
      return Math.min(segmentDistance(x,y,ma,{x:mb.x,y:ma.y}),segmentDistance(x,y,{x:mb.x,y:ma.y},mb),
        segmentDistance(x,y,mb,{x:ma.x,y:mb.y}),segmentDistance(x,y,{x:ma.x,y:mb.y},ma),
        segmentDistance(x,y,{x:cx,y:ma.y},{x:cx,y:mb.y}),segmentDistance(x,y,{x:ma.x,y:cy},{x:mb.x,y:cy}))<=tol;
    });if(hit)return hit;
    hit=scan('hlines',horizontal);if(hit)return hit;
    hit=scan('boxes',function(box){
      var a=coord(box.start),b=coord(box.end);if(!a||!b)return false;
      return Math.min(segmentDistance(x,y,a,{x:b.x,y:a.y}),segmentDistance(x,y,{x:b.x,y:a.y},b),
        segmentDistance(x,y,b,{x:a.x,y:b.y}),segmentDistance(x,y,{x:a.x,y:b.y},a))<=tol;
    });if(hit)return hit;
    hit=scan('circles',function(circle){
      var a=coord(circle.start),b=coord(circle.end);if(!a||!b)return false;
      var rx=Math.abs(a.x-b.x)/2,ry=Math.abs(a.y-b.y)/2;
      if(rx<.5||ry<.5)return false;
      var dx=x-(a.x+b.x)/2,dy=y-(a.y+b.y)/2;
      var angle=Math.atan2(dy/ry,dx/rx);
      return Math.hypot(dx-rx*Math.cos(angle),dy-ry*Math.sin(angle))<=tol;
    });if(hit)return hit;
    hit=scan('lines',function(line){
      var a=coord(line.start),b=coord(line.end);
      return a&&b&&segmentDistance(x,y,a,b)<=tol;
    });if(hit)return hit;
    return scan('paths',function(path){
      for(var i=1;i<path.length;i++){var a=coord(path[i-1]),b=coord(path[i]);if(a&&b&&segmentDistance(x,y,a,b)<=tol)return true;}
      return false;
    });
  }


  var DEFAULT_TITLES = {
    hline: '점선으로 위치를 미리 보고 클릭하면 가로선이 완성됩니다. 선을 끌면 이동하고 금액 표시를 누르면 직접 입력할 수 있습니다.',
    box: '끌어서 박스를 그립니다(구조·파동 구간 표시용).',
    line: '왼쪽 시작점에서 오른쪽 끝점까지 끌면 직선이 완성됩니다.',
    circle: '왼쪽 위에서 오른쪽 아래로 끌면 동그라미가 완성됩니다.',
    pencil: '누른 채로 움직여 형광펜처럼 굵고 비치게 칠합니다.',
    pen: '누른 채로 움직여 연필처럼 가는 선을 자유롭게 그립니다.',
    measure: '자: 두 지점을 끌면 가격 차이·변화율(%)·봉 수·기간·거래량을 재어 줍니다. 봉의 고가·저가 가까이에서 시작·끝내면 그 값에 붙습니다. 여러 구간을 이어서 잴 수 있고 번호로 구분됩니다. 마우스 모드에서 자를 오른쪽 클릭하면 그 자만, 지우기를 누르면 모두 사라집니다.'
  };

  // ---- 측정 도구(2026-10-19): 두 점 사이의 가격 변화율 ----
  // 변화율 = (끝 가격 / 시작 가격 - 1) x 100. 시작=고점, 끝=저점이면 음수(하락률)다. 저장하지 않는 임시 표시다.
  // 봉당 평균(2026-12-03) = 변화율 / 봉 수. 화면 확대에 따라 바뀌는 픽셀 각도 대신 파동의 기울기를 비교하는 값이다.
  function measureMetrics(start, end) {
    if (!start || !end || !(start.price > 0) || !(end.price > 0)) return null;
    var bars = start.logical != null && end.logical != null ? Math.round(Math.abs(end.logical - start.logical)) : null;
    return { pct: (end.price / start.price - 1) * 100, diff: end.price - start.price, bars: bars };
  }

  function measurePriceText(price) {
    var abs = Math.abs(price);
    return abs >= 1000 ? global.NineUI.number(price, {round:true}) : String(Math.round(price * 100) / 100);
  }

  // 자가 덮은 실제 봉의 거래량 합과 양 끝 날짜 차이. 봉이 없는 오른쪽 빈 곳은 추정하지 않고 뺀다.
  function dayNumber(date) {
    if (typeof date === 'number') return Math.floor((date > 1e11 ? date / 1000 : date) / 86400);
    var hit = /^(\d{4})-?(\d\d)-?(\d\d)/.exec(String(date == null ? '' : date));
    return hit ? Date.UTC(+hit[1], +hit[2] - 1, +hit[3]) / 86400000 : null;
  }
  function measureRange(bars, start, end) {
    if (!bars || !bars.length || !start || !end || start.logical == null || end.logical == null) return {};
    var a = Math.round(Math.min(start.logical, end.logical)), b = Math.round(Math.max(start.logical, end.logical)), out = {};
    var first = bars[a] && dayNumber(bars[a].date), last = bars[b] && dayNumber(bars[b].date);
    if (first != null && last != null && last > first) out.days = last - first;
    for (var i = Math.max(0, a); i <= Math.min(b, bars.length - 1); i++) {
      var volume = bars[i].volume;
      if (volume != null && isFinite(volume)) out.volume = (out.volume || 0) + Number(volume);
    }
    return out;
  }
  function measureVolumeText(v) {
    if (v >= 1e8) return (v / 1e8).toFixed(2) + '억';
    if (v >= 1e4) return global.NineUI.number(v / 1e4, {round:true}) + '만';
    return global.NineUI.number(v, {round:true});
  }

  // range: measureRange 결과. prices=true면 가격축에 표를 못 그리는 화면이라 시작·끝 가격을 글자로 넣는다.
  function measureLabelLines(m, start, end, range, prices) {
    var sign = m.pct >= 0 ? '+' : '-', info = [];
    var lines = [sign + measurePriceText(Math.abs(m.diff)) + ' (' + sign + Math.abs(m.pct).toFixed(2) + '%)'];
    if (prices) lines.push(measurePriceText(start.price) + ' → ' + measurePriceText(end.price));
    if (m.bars != null) info.push(m.bars + '봉');
    if (range && range.days) info.push(range.days + '일');
    if (m.bars > 0) info.push('봉당 ' + sign + Math.abs(m.pct / m.bars).toFixed(2) + '%');
    if (info.length) lines.push(info.join(' · '));
    if (range && range.volume > 0) lines.push('거래량 ' + measureVolumeText(range.volume));
    return lines;
  }

  // 포인터가 봉의 고가·저가 근처(px 이내)이면 그 가격으로 붙인다. 봉을 못 찾거나 멀면 그대로 둔다.
  function snapToBarExtreme(d, point, y, tolerancePx) {
    if (!point || !d.bars || !d.bars.length) return point;
    var bar = null;
    if (point.logical != null) bar = d.bars[Math.round(point.logical)];
    if (!bar && point.time != null) { for (var i = d.bars.length - 1; i >= 0; i--) { if (d.bars[i].date === point.time) { bar = d.bars[i]; break; } } }
    if (!bar) return point;
    var yh = d.series.priceToCoordinate(bar.high), yl = d.series.priceToCoordinate(bar.low);
    var tol = tolerancePx || 14, price = null;
    if (yh != null && Math.abs(yh - y) <= tol && (yl == null || Math.abs(yh - y) <= Math.abs(yl - y))) price = bar.high;
    else if (yl != null && Math.abs(yl - y) <= tol) price = bar.low;
    return price == null ? point : Object.assign({}, point, { price: Number(price) });
  }

  // ---- 그리기 색(2026-12-21) ----
  // 도구(직선·형광펜·연필·동그라미·박스·가로선)마다 색을 따로 기억한다(브라우저 저장 'nine-drawing-colors'). 그린 도형은 그 색을 도형에 담아 저장한다
  // (서버 저장: 도형·가로선의 color, 형광펜은 pathColors). 색이 없는 예전 도형은 기본색(박스는 남보라)으로 그린다.
  var COLOR_KEY = 'nine-drawing-colors', OLD_COLOR_KEY = 'nine-drawing-color';
  // 2026-12-27 사용자 요청: 연필 → 형광펜. 내부 이름 'pencil'과 저장 형식(paths)은 그대로 두어 예전 그림도 열린다.
  // 2026-12-28 사용자 요청: 가는 선 연필은 'pen'으로 따로 둔다. 같은 paths에 담고 pathTools로 구분한다(값이 없으면 형광펜).
  var MARKER = { color: '#facc15', alpha: 0.42, width: 12 };
  var PEN_WIDTH = 2;
  function isPen(path) { return !!path && path.tool === 'pen'; }
  function pathTool(path) { return isPen(path) ? 'pen' : 'pencil'; }
  var COLOR_TOOLS = ['line', 'pencil', 'pen', 'circle', 'box', 'hline'];
  // 색 칩 모양은 이 모듈이 직접 넣는다. 예전엔 dashboard-enhancements.css에 있어 그 파일을 안 읽는 화면(선물 등)에서 빈 네모로 보였다.
  var COLOR_CSS = [
    // 2026-12-27 사용자 지시: 색은 상시로 펴 두지 않고 도구를 선택했을 때만 도구 줄 바로 아래에 띄운다(버튼이 밀리지 않게 줄 밖에 둔다).
    ".nine-draw-color { position: fixed; z-index: 60; display: inline-flex; align-items: center; gap: 2px; width: max-content; padding: 6px 8px; border: 1px solid #d9dfe8; border-radius: 10px; background: #fff; box-shadow: 0 6px 18px rgba(15, 23, 42, .16); }",
    ".nine-draw-color[hidden] { display: none; }",
    "html.dark .nine-draw-color { border-color: var(--dk-line, #3a4049); background: var(--dk-card, #1f2329); }",
    "html body .nine-draw-color .nine-draw-swatch { flex: 0 0 20px !important; min-width: 20px !important; max-width: 20px !important; width: 20px !important; box-sizing: border-box; padding: 0 !important; background: transparent !important; border: 0 !important; box-shadow: none !important; display: inline-flex; align-items: center; justify-content: center; cursor: pointer; }",
    ".nine-draw-color .nine-draw-dot { display: block; flex: 0 0 14px; width: 14px; min-width: 14px; height: 14px; min-height: 14px; border-radius: 50%; border: 1px solid rgba(100, 116, 139, .6); box-sizing: border-box; }",
    ".nine-draw-color .nine-draw-swatch.is-on .nine-draw-dot { outline: 2px solid #2563eb; outline-offset: 1px; }",
    "html.dark .nine-draw-color .nine-draw-swatch.is-on .nine-draw-dot { outline-color: #f5f5f4; }",
    "html body .nine-draw-color .nine-draw-color-input { box-sizing: border-box; width: 22px; height: 20px; margin-left: 2px; padding: 0; border: 1px solid rgba(100, 116, 139, .55); border-radius: 4px; background: none; cursor: pointer; }",
    "html body .nine-tool-colored { position: relative; }",
    "html body .nine-tool-colored::after { content: ''; position: absolute; left: 6px; right: 6px; bottom: 1px; height: 3px; border-radius: 2px; background: var(--nine-tool-color, transparent); pointer-events: none; }"
  ].join('');
  function ensureColorStyle() {
    var doc = global.document;
    if (!doc || !doc.head || doc.getElementById('nine-draw-color-style')) return;
    var el = doc.createElement('style');
    el.id = 'nine-draw-color-style';
    el.textContent = COLOR_CSS;
    doc.head.appendChild(el);
  }

  var COLOR_PRESETS = ['#e11d48', '#f97316', '#eab308', '#16a34a', '#2563eb', '#7c3aed', '#111827', '#ffffff'];
  function validColor(v) { return typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v) ? v.toLowerCase() : ''; }
  function loadToolColors() {
    var out = {};
    try {
      var map = JSON.parse(global.localStorage.getItem(COLOR_KEY) || 'null');
      if (map && typeof map === 'object') COLOR_TOOLS.forEach(function (t) { var c = validColor(map[t]); if (c) out[t] = c; });
    } catch (e) { /* 저장값이 깨졌으면 기본색 */ }
    return out;
  }
  function saveToolColors(map) { try { global.localStorage.setItem(COLOR_KEY, JSON.stringify(map)); } catch (e) { /* 저장 불가 환경 */ } }
  function rgba(hex, a) {
    var n = parseInt(hex.slice(1), 16);
    return 'rgba(' + (n >> 16 & 255) + ',' + (n >> 8 & 255) + ',' + (n & 255) + ',' + a + ')';
  }
  function attachPathMeta(paths, record) {
    var colors = record && record.pathColors, kinds = record && record.pathTools;
    (paths || []).forEach(function (path, i) {
      if (!Array.isArray(path)) return;
      var c = validColor(colors && colors[i]);
      if (c) path.color = c;
      if (kinds && kinds[i] === 'pen') path.tool = 'pen';
    });
  }

  // ---- 되돌리기(2026-12-28 사용자 요청: Ctrl+Z로 하나씩) ----
  // 도형이 바뀔 때마다 바뀌기 전 상태를 쌓는다. 지표를 켜거나 봉 주기를 바꾸면 차트가 새로 만들어지므로 저장 키별로 이 페이지에 남겨 둔다.
  var UNDO_MAX = 100, undoStacks = {}, lastDrawnKey = null;   // lastDrawnKey: 마지막으로 누르거나 그린 차트(한 화면에 차트가 여러 개일 때 대상)
  // 서버를 거친 도형은 필드 순서·연필 점 수가 달라지므로 JSON 글자가 아니라 위치로 같은 그림인지 가른다.
  function shapesSignature(record) {
    function at(p) { return p ? [p.price, p.logical == null ? '' : p.logical, p.time == null ? '' : p.time].join(',') : ''; }
    return ALL_KINDS.concat(['measures']).map(function (kind) {
      return (record[kind] || []).map(function (item) { return kind === 'hlines' ? item.price : Array.isArray(item) ? at(item[0]) : at(item.start) + '~' + at(item.end); }).join(';');
    }).join('|');
  }

  function attach(opts) {
    var core = opts.core || global.NineChartCore;
    var container = opts.container, chart = opts.chart, series = opts.series;
    var anchored = opts.point !== 'timePrice';
    var fromXY = anchored ? anchoredFromXY : timePriceFromXY;
    var toXY = anchored ? anchoredToXY : timePriceToXY;
    var tools = opts.tools || MODES;
    var style = Object.assign({ stroke: '#e11d48', dots: true, previewDash: true }, opts.style || {});
    var store = opts.store;
    var scope = core.createScope('drawing');
    var saved = loadShapes(store, opts.key, opts.timeframe);

    var d = {
      key: opts.key, timeframe: opts.timeframe, chart: chart, series: series, bars: opts.bars || [],
      sync: opts.sync === true,
      lines: saved.lines, paths: saved.paths, circles: saved.circles, hlines: saved.hlines, boxes: saved.boxes,
      pending: null, preview: null, activePath: null, mode: null, enabled: false, dragHline: null, hlinePreview: null, hlineDraft: null, measures: []
    };
    var undoKey = store.key(opts.key, opts.timeframe);
    var undoStack = undoStacks[undoKey] || (undoStacks[undoKey] = []);
    undoStack.forEach(function (record) { record.measures = []; });   // 자는 저장하지 않아 새 차트에는 없다
    var lastRecord = undoRecord();
    var detached = false, frame = 0, lastSig = '', layers = [], bounds = { w: 0, h: 0 };
    var drawingDrag = null;
    var buttons = opts.buttons || {};
    var toolColors = loadToolColors();
    var syncToolColors = null;   // 색 창·도구 단추의 색 표시를 현재 도구에 맞춘다(아래 색 창 연결에서 채움)
    var colorOpen = false;       // 도구를 선택하면 열리고, 색을 고르거나 다른 곳을 누르면 닫힌다
    // 도형·도구의 색. 도형에 색이 없으면 예전 모양대로(박스는 남보라, 나머지는 기본 빨강).
    function defaultColor(tool) { return tool === 'box' ? '#6366f1' : tool === 'pencil' ? MARKER.color : style.stroke; }
    function toolColor(tool) { return toolColors[tool] || defaultColor(tool); }
    function shapeColor(item, tool) { return validColor(item && item.color) || defaultColor(tool); }
    // 매입가(2026-12-18): 버튼을 누르면 금액 입력창이 뜨고, 분할매수 최대 5개를 빨간 점선으로 왼쪽에 표시한다. 종목별 브라우저 저장(주기와 무관).
    var PURCHASE_MAX = 5, purchaseKey = 'ninePurchasePrices:v1:' + String(opts.key || '');
    var purchases = [];
    try { var rawP = JSON.parse(global.localStorage.getItem(purchaseKey) || '[]'); if (Array.isArray(rawP)) purchases = rawP.map(Number).filter(function (v) { return isFinite(v) && v > 0; }).slice(0, PURCHASE_MAX).map(function (v) { return { price: v }; }); } catch (e) { purchases = []; }
    function savePurchases() { try { global.localStorage.setItem(purchaseKey, JSON.stringify(purchases.map(function (p) { return p.price; }))); } catch (e) { /* 저장 불가 환경 */ } }
    function purchaseText(v) { return v >= 1000 ? Math.round(v).toLocaleString('ko-KR') : String(Math.round(v * 100) / 100); }
    // 2026-12-18 사용자: 매입가 창을 화면 가운데로. 브라우저 기본 prompt는 위치를 바꿀 수 없어 가운데 고정 입력창을 직접 띄운다.
    // done(값): 취소=null, 삭제=0, 금액=양수. 한 번에 하나만 연다.
    function purchaseDialog(current, message, done) {
      var old = document.querySelector('.nc-purchase-dialog');
      if (old) old.remove();
      var dark = document.documentElement.classList.contains('dark');
      var bg = dark ? '#1f2329' : '#fff', fg = dark ? '#e8eaed' : '#111827', line = dark ? '#3a4049' : '#d1d5db', mute = dark ? '#9aa0a6' : '#6b7280';
      var wrap = document.createElement('div');
      wrap.className = 'nc-purchase-dialog';
      wrap.setAttribute('role', 'dialog');
      wrap.setAttribute('aria-modal', 'true');
      wrap.setAttribute('aria-label', '매입가');
      wrap.style.cssText = 'position:fixed;inset:0;z-index:2147483000;display:flex;align-items:center;justify-content:center;background:rgba(15,23,42,.35);';
      var btn = 'min-height:36px;padding:0 14px;border-radius:8px;font-size:14px;font-weight:600;cursor:pointer;';
      var editing = current != null;
      wrap.innerHTML = '<form style="box-sizing:border-box;width:min(340px,calc(100vw - 32px));padding:18px 18px 16px;border-radius:14px;background:' + bg + ';color:' + fg + ';box-shadow:0 18px 48px rgba(15,23,42,.28);font-family:inherit;">'
        + '<div style="margin:0 0 4px;font-size:16px;font-weight:700;">' + (editing ? '매입가 수정' : '매입가 추가') + '</div>'
        + '<div data-msg style="margin:0 0 12px;color:' + mute + ';font-size:12px;line-height:1.5;"></div>'
        + (message ? '' : '<input data-price inputmode="decimal" autocomplete="off" style="box-sizing:border-box;width:100%;height:42px;padding:0 12px;border:1px solid ' + line + ';border-radius:10px;background:transparent;color:' + fg + ';font-size:16px;font-variant-numeric:tabular-nums;" />')
        + '<div style="display:flex;justify-content:flex-end;gap:8px;margin-top:14px;">'
        + (editing ? '<button type="button" data-del style="' + btn + 'margin-right:auto;border:1px solid ' + line + ';background:transparent;color:#d92d20;">삭제</button>' : '')
        + (message ? '' : '<button type="button" data-cancel style="' + btn + 'border:1px solid ' + line + ';background:transparent;color:' + fg + ';">취소</button>')
        + '<button type="submit" style="' + btn + 'border:0;background:#d92d20;color:#fff;">확인</button></div></form>';
      wrap.querySelector('[data-msg]').textContent = message || (editing ? '금액을 고치거나 삭제하세요.' : '분할매수는 최대 ' + PURCHASE_MAX + '개까지 추가할 수 있습니다.');
      var input = wrap.querySelector('[data-price]');
      if (input) input.value = editing ? purchaseText(current) : '';
      var prevFocus = document.activeElement, finished = false;
      function close(value) {
        if (finished) return;
        finished = true;
        document.removeEventListener('keydown', onKey, true);
        wrap.remove();
        try { if (prevFocus && prevFocus.focus) prevFocus.focus(); } catch (e) { /* 무시 */ }
        if (done) done(value);
      }
      function onKey(e) { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(null); } }
      document.addEventListener('keydown', onKey, true);
      wrap.addEventListener('mousedown', function (e) { if (e.target === wrap) close(null); });
      var cancel = wrap.querySelector('[data-cancel]'); if (cancel) cancel.addEventListener('click', function () { close(null); });
      var del = wrap.querySelector('[data-del]'); if (del) del.addEventListener('click', function () { close(0); });
      wrap.querySelector('form').addEventListener('submit', function (e) {
        e.preventDefault();
        if (!input) { close(null); return; }
        var cleaned = String(input.value).replace(/[,\s원$]/g, '');
        if (cleaned === '') { close(editing ? 0 : null); return; }
        var v = Number(cleaned);
        if (!(isFinite(v) && v > 0)) { input.style.borderColor = '#d92d20'; input.focus(); return; }
        close(v);
      });
      document.body.appendChild(wrap);
      (input || wrap.querySelector('[type="submit"]')).focus();
      if (input) input.select();
    }
    function addPurchase() {
      if (purchases.length >= PURCHASE_MAX) { purchaseDialog(null, '매입가는 최대 ' + PURCHASE_MAX + '개까지입니다. 차트의 매입가 금액을 눌러 수정·삭제하세요.'); return; }
      purchaseDialog(null, '', function (v) {
        if (!v || detached || purchases.length >= PURCHASE_MAX) return;
        purchases.push({ price: v }); savePurchases(); redraw();
      });
    }
    function purchaseAt(x, y) {
      for (var i = purchases.length - 1; i >= 0; i--) {
        var lb = purchases[i]._label;
        if (lb && x >= lb.x1 && x <= lb.x2 && y >= lb.y1 && y <= lb.y2) return i;
      }
      return -1;
    }
    function editPurchase(i) {
      var target = purchases[i];
      if (!target) return;
      purchaseDialog(target.price, '', function (v) {
        if (v === null || detached) return;
        var at = purchases.indexOf(target);
        if (at < 0) return;
        if (v === 0) purchases.splice(at, 1); else target.price = v;
        savePurchases(); redraw();
      });
    }

    var overlay = document.createElement('canvas');
    overlay.className = opts.className || 'nc-drawing-layer';
    overlay.setAttribute('aria-label', opts.ariaLabel || '차트 그리기 영역');
    if (opts.title) overlay.title = opts.title;
    container.appendChild(overlay);

    // 매입가 버튼: 금액 입력창(chart-core 가 이 이름으로 호출한다)
    overlay.ncTogglePurchaseLine = function () { addPurchase(); };
    // ---- 크기 ----
    function measure() {
      if (opts.bounds === 'pricePane') {
        var panes = chart.panes ? chart.panes() : [];
        var width = chart.timeScale().width();
        var height = panes[0] && panes[0].getHeight ? panes[0].getHeight() : 0;
        return { w: width, h: height };
      }
      return { w: overlay.clientWidth, h: overlay.clientHeight };
    }

    function fitCanvas() {
      var m = measure();
      if (!(m.w > 0 && m.h > 0)) return false;
      var ratio = global.devicePixelRatio || 1;
      if (opts.bounds === 'pricePane') { overlay.style.width = m.w + 'px'; overlay.style.height = m.h + 'px'; }
      var bw = Math.max(1, Math.round(m.w * ratio)), bh = Math.max(1, Math.round(m.h * ratio));
      if (overlay.width !== bw || overlay.height !== bh) { overlay.width = bw; overlay.height = bh; }
      var ctx = overlay.getContext('2d');
      if (ctx) ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      bounds = m;
      return true;
    }

    // ---- 좌표 ----
    function coord(point) { return toXY(d, point); }
    // 페이지(body)에 CSS zoom이 걸려 있으면 getBoundingClientRect·clientX는 화면 픽셀, 캔버스 좌표(clientWidth)는 zoom 전 픽셀이라
    // 마우스에서 떨어진 곳에 그려졌다(2026-12-21). 화면 픽셀을 캔버스 좌표로 환산한 사각형과 배율(sx, sy)을 돌려준다.
    function localRect() {
      var r = overlay.getBoundingClientRect();
      var sx = overlay.offsetWidth > 0 && r.width > 0 ? r.width / overlay.offsetWidth : 1;
      var sy = overlay.offsetHeight > 0 && r.height > 0 ? r.height / overlay.offsetHeight : 1;
      return { left: r.left / sx, top: r.top / sy, right: r.right / sx, bottom: r.bottom / sy, width: r.width / sx, height: r.height / sy, sx: sx, sy: sy };
    }
    function pointFromEvent(event, strict) {
      var rect = localRect();
      var x = (event.clientX / rect.sx - rect.left), y = (event.clientY / rect.sy - rect.top);
      if (strict && (x < 0 || y < 0 || x > rect.width || y > rect.height)) return null;
      return (d.mode === 'pen' && anchored ? penFromXY : fromXY)(d, x, y);
    }

    function save() {
      writeShapesLocal(store, d);
      if (d.sync) scheduleDrawingPush(d);
    }
    function persist() { recordUndo(); save(); }

    // ---- 되돌리기 ----
    function undoRecord() {
      var record = shapesRecord(d);
      record.measures = d.measures.map(function (m) { return { start: m.start, end: m.end }; });
      return JSON.parse(JSON.stringify(record));
    }
    function recordUndo() {
      var now = undoRecord();
      if (shapesSignature(now) === shapesSignature(lastRecord)) return;
      undoStack.push(lastRecord);
      if (undoStack.length > UNDO_MAX) undoStack.shift();
      lastRecord = now;
      lastDrawnKey = undoKey;
    }
    function undo() {
      if (detached || drawingDrag || d.dragHline || d.hlineDraft != null || d.pending || d.activePath) return false;
      var current = shapesSignature(undoRecord()), record = null;
      while (undoStack.length && !record) { record = undoStack.pop(); if (shapesSignature(record) === current) record = null; }
      if (!record) return false;
      ALL_KINDS.concat(['measures']).forEach(function (kind) { d[kind] = record[kind]; });
      attachPathMeta(d.paths, record);
      lastRecord = undoRecord();
      save();
      redraw();
      return true;
    }
    function onUndoKey(event) {
      // 한글 입력 상태에서는 key가 'ㅋ'이라 자판 위치(code)로도 본다.
      if (!(event.ctrlKey || event.metaKey) || event.shiftKey || event.altKey || event.defaultPrevented) return;
      if (event.code !== 'KeyZ' && String(event.key).toLowerCase() !== 'z') return;
      if (lastDrawnKey !== undoKey || clearDialog || (overlay.getClientRects && !overlay.getClientRects().length)) return;
      var target = event.target;
      if (target && target.closest && target.closest('textarea, select, [contenteditable]:not([contenteditable="false"]), input:not([type="checkbox"]):not([type="radio"]):not([type="range"]):not([type="button"])')) return;
      if (undo()) event.preventDefault();
    }

    // ---- 그리기 ----
    function viewSignature() {
      var scale = chart.timeScale();
      var range = scale.getVisibleLogicalRange ? scale.getVisibleLogicalRange() : null;
      var ref = d.bars.length ? Number(d.bars[d.bars.length - 1].close) || 0 : 0;
      var y0 = series.priceToCoordinate ? series.priceToCoordinate(ref) : null;
      var y1 = series.priceToCoordinate ? series.priceToCoordinate(ref * 1.1) : null;
      return [range ? range.from + ',' + range.to : '', y0, y1, bounds.w, bounds.h].join('|');
    }

    function redraw() {
      if (detached || !overlay) return;
      if (overlay.isConnected === false) return;
      if (!fitCanvas()) return;
      var ctx = overlay.getContext('2d');
      if (!ctx) return;
      var width = bounds.w, height = bounds.h;
      ctx.clearRect(0, 0, width, height);
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      var view = { width: width, height: height, plotWidth: chart.timeScale().width ? chart.timeScale().width() : width, bars: d.bars, coord: coord, overlay: overlay, series: series, chart: chart };
      layers.forEach(function (layer) {
        try { ctx.save(); layer.draw(ctx, view); } catch (e) { /* 한 층의 오류가 도형 그리기를 막지 않게 */ } finally { ctx.restore(); }
      });
      drawShapes(ctx, width);
      lastSig = viewSignature();
    }

    // 같은 시야면 다시 그리지 않는다(십자선 이동 같은 화면 갱신마다 오는 알림을 걸러 낸다)
    function schedule(force) {
      if (detached) return;
      if (!force && lastSig && viewSignature() === lastSig) return;
      if (frame) return;
      frame = global.requestAnimationFrame(function () { frame = 0; redraw(); });
    }

    function strokePen(ctx, points, color) {
      var dots = points.map(coord).filter(Boolean);
      if (dots.length < 2) return;
      ctx.beginPath(); ctx.moveTo(dots[0].x, dots[0].y);
      for (var i = 1; i < dots.length; i++) ctx.lineTo(dots[i].x, dots[i].y);
      ctx.strokeStyle = color; ctx.lineWidth = PEN_WIDTH; ctx.stroke();
    }

    function strokeMarker(ctx, points, color) {
      // 점은 봉 위치에 붙어 저장되므로 그대로 이으면 봉마다 계단이 진다. 같은 x의 점은 평균 하나로 모으고 중간점 곡선으로 잇는다.
      var dots = [], count = 1;
      points.forEach(function (point) {
        var c = coord(point), last = dots[dots.length - 1];
        if (!c) return;
        if (last && Math.abs(last.x - c.x) < 0.5 && Math.abs(last.y - c.y) < MARKER.width) { count++; last.y += (c.y - last.y) / count; }
        else { dots.push({ x: c.x, y: c.y }); count = 1; }
      });
      if (!dots.length) return false;
      ctx.beginPath(); ctx.moveTo(dots[0].x, dots[0].y);
      for (var i = 1; i < dots.length - 1; i++) ctx.quadraticCurveTo(dots[i].x, dots[i].y, (dots[i].x + dots[i + 1].x) / 2, (dots[i].y + dots[i + 1].y) / 2);
      ctx.lineTo(dots[dots.length - 1].x, dots[dots.length - 1].y);
      // 한 획을 한 번에 칠해 겹친 자리도 진해지지 않고 아래 봉이 비친다.
      ctx.save(); ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      ctx.strokeStyle = rgba(color, MARKER.alpha); ctx.lineWidth = MARKER.width; ctx.stroke(); ctx.restore();
      return true;
    }

    function drawShapes(ctx, width) {
      var stroke = toolColor(d.mode);
      d.paths.forEach(function (orig) {
        var path = drawingPreview(orig);
        if (Array.isArray(path) && path.length >= 2) (isPen(orig) ? strokePen : strokeMarker)(ctx, path, shapeColor(orig, pathTool(orig)));
      });
      d.lines.forEach(function (line) {
        line = drawingPreview(line);
        var stroke = shapeColor(line, 'line');
        var start = coord(line.start), end = coord(line.end);
        if (!start || !end) return;
        ctx.beginPath(); ctx.strokeStyle = stroke; ctx.lineWidth = 2; ctx.moveTo(start.x, start.y); ctx.lineTo(end.x, end.y); ctx.stroke();
        if (!style.dots) return;
        [start, end].forEach(function (p) {
          ctx.beginPath(); ctx.fillStyle = '#fff'; ctx.arc(p.x, p.y, 4, 0, Math.PI * 2); ctx.fill();
          ctx.beginPath(); ctx.strokeStyle = stroke; ctx.lineWidth = 2; ctx.arc(p.x, p.y, 4, 0, Math.PI * 2); ctx.stroke();
        });
      });
      // 동그라미는 두 점으로 정한 사각 영역에 내접하는 타원을 화면 좌표로 그린다 - 시간축·가격축 축척이 달라도 항상 매끈한 원/타원으로 보인다.
      d.circles.forEach(function (circle) {
        circle = drawingPreview(circle);
        var stroke = shapeColor(circle, 'circle');
        var start = coord(circle.start), end = coord(circle.end);
        if (!start || !end) return;
        var rx = Math.abs(end.x - start.x) / 2, ry = Math.abs(end.y - start.y) / 2;
        if (rx < 0.5 || ry < 0.5) return;
        ctx.beginPath(); ctx.strokeStyle = stroke; ctx.lineWidth = 2;
        ctx.ellipse((start.x + end.x) / 2, (start.y + end.y) / 2, rx, ry, 0, 0, Math.PI * 2);
        ctx.stroke();
      });
      d.boxes.forEach(function (box) {
        box = drawingPreview(box);
        var stroke = shapeColor(box, 'box');
        var a = coord(box.start), b = coord(box.end);
        if (!a || !b) return;
        var bx = Math.min(a.x, b.x), by = Math.min(a.y, b.y), bw = Math.abs(b.x - a.x), bh = Math.abs(b.y - a.y);
        ctx.fillStyle = rgba(stroke, 0.12); ctx.fillRect(bx, by, bw, bh);
        ctx.strokeStyle = rgba(stroke, 0.85); ctx.lineWidth = 1.5; ctx.strokeRect(bx, by, bw, bh);
        if (box.label) {
          ctx.font = '700 12px Pretendard Variable, Pretendard, sans-serif'; ctx.fillStyle = stroke; ctx.textBaseline = 'top';
          var text = String(box.label);
          while (text.length > 1 && ctx.measureText(text).width > bw - 8) text = text.slice(0, -1);
          ctx.fillText(text, bx + 5, by + 4);
        }
      });
      // 가로선: 클릭한 가격에 차트 전체 폭으로 긋고 오른쪽 끝에 금액 표시.
      d.hlines.forEach(function (hl) {
        var stroke = shapeColor(hl, 'hline');
        var price = drawingPreview(hl).price;
        var y = series.priceToCoordinate(price);
        if (y == null) return;
        ctx.beginPath(); ctx.strokeStyle = stroke; ctx.lineWidth = 1.5; ctx.moveTo(0, y); ctx.lineTo(width, y); ctx.stroke();
        var txt = price >= 1000 ? Math.round(price).toLocaleString('ko-KR') : String(Math.round(price * 100) / 100);
        ctx.font = '700 11px sans-serif';
        var tw = ctx.measureText(txt).width + 10;
        hl._y = y;
        hl._label = { x1: width - tw - 4, x2: width - 4, y1: y - 18, y2: y - 2 };
        ctx.fillStyle = stroke; ctx.fillRect(width - tw - 4, y - 18, tw, 16);
        ctx.fillStyle = '#fff'; ctx.textBaseline = 'middle'; ctx.fillText(txt, width - tw + 1, y - 10);
      });
      // 매입가: 빨간 점선 + 왼쪽 금액 표시
      purchases.forEach(function (pu) {
        var py = series.priceToCoordinate(pu.price);
        pu._label = null;
        if (py == null) return;
        ctx.save();
        ctx.setLineDash([2, 4]); ctx.lineCap = 'butt'; ctx.strokeStyle = '#dc2626'; ctx.lineWidth = 1.6;
        ctx.beginPath(); ctx.moveTo(0, py); ctx.lineTo(width, py); ctx.stroke();
        ctx.setLineDash([]);
        var ptxt = '매입가 ' + purchaseText(pu.price);
        ctx.font = '700 11px Pretendard Variable, Pretendard, sans-serif';
        var pw = ctx.measureText(ptxt).width + 10;
        pu._label = { x1: 4, x2: 4 + pw, y1: py - 18, y2: py - 2 };
        ctx.fillStyle = '#dc2626'; ctx.fillRect(4, py - 18, pw, 16);
        ctx.fillStyle = '#fff'; ctx.textBaseline = 'middle'; ctx.fillText(ptxt, 9, py - 10);
        ctx.restore();
      });
      if (d.mode === 'hline' && d.hlinePreview != null && !d.dragHline) {
        var previewY = series.priceToCoordinate(d.hlinePreview);
        if (previewY != null) {
          ctx.save(); ctx.setLineDash([5, 4]); ctx.globalAlpha = 0.65;
          ctx.beginPath(); ctx.strokeStyle = stroke; ctx.lineWidth = 1.5;
          ctx.moveTo(0, previewY); ctx.lineTo(width, previewY); ctx.stroke();
          ctx.setLineDash([]); ctx.font = '700 11px sans-serif'; ctx.fillStyle = stroke;
          ctx.textBaseline = 'bottom';
          ctx.fillText(d.hlinePreview >= 1000 ? Math.round(d.hlinePreview).toLocaleString('ko-KR') : String(Math.round(d.hlinePreview * 100) / 100), 8, previewY - 4);
          ctx.restore();
        }
      }
      // 자(2026-12-27 사용자 요청, 토스 모양): 잰 구간을 옅은 면으로 칠하고 가운데에 세로·가로 화살표, 진행 방향 끝에 색 바탕 설명을 둔다.
      // 가격축에는 시작·끝 가격 표와 띠를 그린다.
      function arrow(x1, y1, x2, y2) {
        var len = Math.hypot(x2 - x1, y2 - y1);
        if (len < 2) return;
        var ux = (x2 - x1) / len, uy = (y2 - y1) / len, h = Math.min(6, len / 2);
        ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2);
        ctx.moveTo(x2 - ux * h - uy * h, y2 - uy * h + ux * h); ctx.lineTo(x2, y2); ctx.lineTo(x2 - ux * h + uy * h, y2 - uy * h - ux * h);
        ctx.stroke();
      }
      var plotW = chart.timeScale().width ? chart.timeScale().width() : width, axisW = width - plotW;
      // 시간·가격 좌표(종목분석)는 logical 이 없어 봉 수가 빠졌다. 고가·저가 붙이기와 같은 방식(date === time)으로 봉 위치를 찾아 채운다.
      function withBarIndex(p) {
        if (!p || p.logical != null || p.time == null) return p;
        for (var bi = d.bars.length - 1; bi >= 0; bi--) if (d.bars[bi].date === p.time) return Object.assign({}, p, { logical: bi });
        return p;
      }
      // 여러 측정을 함께 그린다(2026-12-03). 2개 이상이면 라벨 첫 줄 앞에 번호(#1, #2…)를 붙여 구간을 비교한다.
      var measureList = d.measures.map(function (m) { return { src: m, shape: drawingPreview(m) }; });
      if (d.mode === 'measure' && d.pending && d.preview && d.previewPoint) measureList.push({ src: null, shape: { start: d.pending, end: d.previewPoint } });
      var numbered = measureList.length > 1;
      measureList.forEach(function (item, mi) {
        var measureShown = item.shape;
        if (item.src) item.src._label = null;
        var ma = coord(measureShown.start), mb = coord(measureShown.end);
        var mm = measureMetrics(withBarIndex(measureShown.start), withBarIndex(measureShown.end));
        if (ma && mb && mm) {
          var down = mm.pct < 0, mcolor = global.NineUI && global.NineUI.chartTone ? global.NineUI.chartTone(down ? 'down' : 'up', true) : (down ? '#1261C4' : '#C8372D');
          ctx.save();
          var left = Math.min(ma.x, mb.x), top = Math.min(ma.y, mb.y), boxW = Math.abs(mb.x - ma.x), boxH = Math.abs(mb.y - ma.y);
          var onAxis = axisW >= 30, font = ' Pretendard Variable, Pretendard, sans-serif';
          ctx.save(); ctx.beginPath(); ctx.rect(0, 0, plotW, bounds.h || 400); ctx.clip();
          ctx.fillStyle = rgba(mcolor, 0.16); ctx.fillRect(left, top, Math.max(1, boxW), Math.max(1, boxH));
          ctx.strokeStyle = mcolor; ctx.lineWidth = 1.25;
          arrow(left + boxW / 2, ma.y, left + boxW / 2, mb.y);
          arrow(ma.x, top + boxH / 2, mb.x, top + boxH / 2);
          ctx.restore();
          if (onAxis) {
            ctx.fillStyle = rgba(mcolor, 0.16); ctx.fillRect(plotW, top, axisW, boxH);
            ctx.font = '600 11px' + font; ctx.textBaseline = 'middle';
            [[ma, measureShown.start], [mb, measureShown.end]].forEach(function (row) {
              ctx.fillStyle = mcolor; ctx.fillRect(plotW, row[0].y - 9, axisW, 18);
              ctx.fillStyle = '#fff'; ctx.fillText(measurePriceText(row[1].price), plotW + 6, row[0].y + 0.5, axisW - 8);
            });
          }
          var fromBar = withBarIndex(measureShown.start), toBar = withBarIndex(measureShown.end);
          var lines = measureLabelLines(mm, fromBar, toBar, measureRange(d.bars, fromBar, toBar), !onAxis);
          if (numbered) lines[0] = '#' + (mi + 1) + '  ' + lines[0];
          var lineFont = function (i) { return (i === 0 ? '700 13px' : '600 12px') + font; }, lw = 0;
          lines.forEach(function (t, i) { ctx.font = lineFont(i); lw = Math.max(lw, ctx.measureText(t).width); });
          var bw2 = lw + 20, bh2 = 12 + lines.length * 18;
          var bx2 = Math.max(4, Math.min(plotW - bw2 - 4, left + boxW / 2 - bw2 / 2));
          var by2 = Math.max(4, Math.min((bounds.h || 400) - bh2 - 4, down ? top + boxH + 8 : top - bh2 - 8));
          if (item.src) item.src._label = { x1: bx2, x2: bx2 + bw2, y1: by2, y2: by2 + bh2 };
          ctx.fillStyle = rgba(mcolor, 0.92); ctx.beginPath();
          if (ctx.roundRect) ctx.roundRect(bx2, by2, bw2, bh2, 5); else ctx.rect(bx2, by2, bw2, bh2);
          ctx.fill();
          ctx.fillStyle = '#fff'; ctx.textBaseline = 'middle'; ctx.textAlign = 'center';
          lines.forEach(function (t, i) { ctx.font = lineFont(i); ctx.fillText(t, bx2 + bw2 / 2, by2 + 15 + i * 18); });
          ctx.restore();
        }
      });
      if (d.pending && style.dots && d.mode !== 'measure') {
        var pending = coord(d.pending);
        if (pending) { ctx.beginPath(); ctx.fillStyle = stroke; ctx.arc(pending.x, pending.y, 4, 0, Math.PI * 2); ctx.fill(); }
      }
      if (d.preview && d.pending) {
        var ps = coord(d.pending);
        if (ps) {
          ctx.beginPath();
          if (style.previewDash) { ctx.setLineDash([5, 4]); ctx.strokeStyle = rgba(stroke, 0.72); ctx.lineWidth = 1.5; }
          else { ctx.strokeStyle = stroke; ctx.lineWidth = 2; }
          if (d.mode === 'circle') {
            var prx = Math.abs(d.preview.x - ps.x) / 2, pry = Math.abs(d.preview.y - ps.y) / 2;
            if (prx >= 0.5 && pry >= 0.5) ctx.ellipse((ps.x + d.preview.x) / 2, (ps.y + d.preview.y) / 2, prx, pry, 0, 0, Math.PI * 2);
          } else if (d.mode === 'box') ctx.rect(ps.x, ps.y, d.preview.x - ps.x, d.preview.y - ps.y);
          else { ctx.moveTo(ps.x, ps.y); ctx.lineTo(d.preview.x, d.preview.y); }
          ctx.stroke();
          if (style.previewDash) ctx.setLineDash([]);
        }
      }
      if (d.activePath && d.activePath.length > 1) (d.mode === 'pen' ? strokePen : strokeMarker)(ctx, d.activePath, stroke);
    }

    // ---- 도구 상태·단추 ----
    function paintButtons(mode) {
      MODES.forEach(function (m) {
        var btn = buttons[m];
        if (!btn) return;
        if (btn.classList) btn.classList.toggle('is-active', mode === m);
        if (btn.setAttribute) btn.setAttribute('aria-pressed', mode === m ? 'true' : 'false');
      });
    }

    function setMode(mode) {
      finishDrawingDrag(true);
      mode = tools.indexOf(mode) > -1 ? mode : null;
      if (d.dragHline) d.dragHline.hl.price = d.dragHline.originalPrice;
      overlay.style.cursor = '';
      d.mode = mode; d.enabled = !!mode;
      d.pending = null; d.preview = null; d.previewPoint = null; d.activePath = null; d.dragHline = null; d.hlinePreview = null; d.hlineDraft = null;
      if (overlay.classList) { overlay.classList.toggle('is-active', !!mode); overlay.classList.toggle('is-pencil', mode === 'pencil' || mode === 'pen'); }
      if (mode) lastDrawnKey = undoKey;
      paintButtons(mode);
      colorOpen = !!mode;
      if (syncToolColors) syncToolColors();
      var titles = Object.assign({},DEFAULT_TITLES,opts.titles||{});
      overlay.title = mode ? (titles[mode] || '') + ' 그린 선은 왼쪽 버튼으로 끌어 옮깁니다. 오른쪽 버튼을 누르면 마우스 모드로 돌아갑니다.' : (opts.title || '');
      redraw();
      if (opts.onModeChange) opts.onModeChange(mode);
    }

    var clearDialog = null;
    function requestClearAll() {
      if(clearDialog || (!drawingsHaveShapes(d) && !d.measures.length))return;
      var previous=document.activeElement,dialog=document.createElement('dialog');
      clearDialog=dialog;dialog.className='nine-drawing-confirm';
      dialog.setAttribute('aria-label','전체 지우기 확인');
      dialog.innerHTML='<p>이 차트에 직접 그린 도형을 모두 지울까요?</p><div><button type="button" data-answer="yes">Y</button><button type="button" data-answer="no">N</button></div>';
      document.body.appendChild(dialog);
      dialog.querySelector('[data-answer="yes"]').onclick=function(){clearAll();setMode(null);dialog.close();};
      dialog.querySelector('[data-answer="no"]').onclick=function(){dialog.close();};
      dialog.addEventListener('keydown',function(e){
        if(e.key.toLowerCase()==='y'){e.preventDefault();dialog.querySelector('[data-answer="yes"]').click();}
        else if(e.key.toLowerCase()==='n'){e.preventDefault();dialog.close();}
      });
      dialog.addEventListener('close',function(){clearDialog=null;dialog.remove();if(previous&&previous.isConnected)previous.focus();},{once:true});
      dialog.showModal();dialog.querySelector('[data-answer="no"]').focus();
    }

    function clearAll() {
      finishDrawingDrag(true);
      d.lines = []; d.paths = []; d.circles = []; d.hlines = []; d.boxes = []; d.measures = [];
      d.pending = null; d.preview = null; d.activePath = null; d.hlinePreview = null; d.hlineDraft = null;
      persist();
      redraw();
    }

    // ---- 입력 ----
    // 가로선 모드에서 (px, py)에 걸리는 가로선. 금액 라벨이 먼저, 그다음 선 위아래 6px.
    function hlineAt(px, py) {
      var found = null;
      d.hlines.forEach(function (hl) {
        if (found || hl._y == null) return;
        var lb = hl._label;
        if (lb && px >= lb.x1 && px <= lb.x2 && py >= lb.y1 && py <= lb.y2) found = { hl: hl, onLabel: true };
        else if (Math.abs(py - hl._y) <= 6) found = { hl: hl, onLabel: false };
      });
      return found;
    }
    // 금액 라벨은 가격축 위에 그려진다. 공통 엔진의 가격축 드래그(chart-core, capture 단계)가
    // 이 점을 먼저 묻고 양보하도록 그리기 층이 자기 가로선 적중 여부를 알려 준다(2026-11-09).
    overlay.ncDrawingHit = function (clientX, clientY) {
      if (detached || !d.enabled || d.mode !== 'hline') return false;
      var rect = localRect();
      return !!hlineAt(clientX / rect.sx - rect.left, clientY / rect.sy - rect.top);
    };
    var minLen = opts.minLengthPx || 0;
    var strict = !!opts.clampToCanvas;

    // Capture a left press on a stroke before the overlay can begin a new drawing.
    function hitValue(hit) {
      return d[hit.kind][hit.index];
    }
    function drawingPreview(value) {
      return drawingDrag && value === drawingDrag.original && drawingDrag.preview ? drawingDrag.preview : value;
    }
    function consumeDrawingEvent(event) {
      event.preventDefault();
      event.stopPropagation();
    }
    function startDrawingDrag(event) {
      lastDrawnKey = undoKey;
      if (event.button !== 0 || event.pointerType === 'touch' || detached || drawingDrag) return;
      if (d.dragHline || d.hlineDraft != null || d.pending || d.activePath) return;
      // 측정 모드에서는 누른 곳이 기존 측정·도형 위여도 새 측정을 시작한다(앞 파동 끝점에서 다음 파동을 이어 잰다). 옮기기는 측정 모드를 끈 뒤 한다.
      if (d.enabled && d.mode === 'measure') return;
      var rect = localRect();
      var x = (event.clientX / rect.sx - rect.left), y = (event.clientY / rect.sy - rect.top);
      var pIdx = purchaseAt(x, y);
      if (pIdx >= 0) { consumeDrawingEvent(event); editPurchase(pIdx); return; }
      var scale = chart.timeScale();
      var plotWidth = scale.width ? Math.min(rect.width, scale.width()) : rect.width;
      if (x < 0 || y < 0 || x > plotWidth || y > rect.height) return;
      // In horizontal-line mode the existing handler also supports direct price entry.
      if (d.mode === 'hline' && hlineAt(x, y)) return;
      var hit = shapeAt(d, coord, x, y, plotWidth);
      if (!hit) return;
      var original = hitValue(hit);
      var points = hit.kind === 'hlines' ? null
        : (hit.kind === 'paths' ? original : [original.start, original.end]).map(coord);
      drawingDrag = { hit: hit, original: original, points: points, id: event.pointerId,
        x: x, y: y, moved: false, preview: null,
        lineY: hit.kind === 'hlines' ? series.priceToCoordinate(original.price) : null,
        cursor: container.style && container.style.cursor, overlayCursor: overlay.style.cursor };
      consumeDrawingEvent(event);
      if (container.setPointerCapture) container.setPointerCapture(event.pointerId);
    }
    function moveDrawingDrag(event, releasing) {
      var drag = drawingDrag;
      if (!drag || event.pointerId !== drag.id) return;
      if (!releasing) consumeDrawingEvent(event);
      var rect = localRect();
      var dx = (event.clientX / rect.sx - rect.left) - drag.x, dy = (event.clientY / rect.sy - rect.top) - drag.y;
      if (!drag.moved && Math.hypot(dx, dy) < MOVE_THRESHOLD_PX) return;
      drag.moved = true;
      var cursor = drag.points ? 'move' : 'ns-resize';
      if (container.style) container.style.cursor = cursor;
      overlay.style.cursor = cursor;
      if (drag.points) {
        var translated = drag.points.map(function (p) { return p && (isPen(drag.original) ? penFromXY : fromXY)(d, p.x + dx, p.y + dy); });
        if (!translated.every(Boolean)) return;
        if (drag.hit.kind === 'paths') { drag.preview = translated; if (drag.original.color) translated.color = drag.original.color; if (isPen(drag.original)) translated.tool = 'pen'; }
        else drag.preview = Object.assign({}, drag.original, { start: translated[0], end: translated[1] });
      } else {
        var price = drag.lineY == null ? null : series.coordinateToPrice(drag.lineY + dy);
        if (price == null || !isFinite(price) || !(price > 0)) return;
        drag.preview = drag.original.color ? { price: Number(price), color: drag.original.color } : { price: Number(price) };
      }
      redraw();
    }
    function finishDrawingDrag(cancelled) {
      var drag = drawingDrag;
      if (!drag) return;
      drawingDrag = null;
      if (container.style) container.style.cursor = drag.cursor;
      overlay.style.cursor = drag.overlayCursor;
      if (container.hasPointerCapture && container.hasPointerCapture(drag.id)) container.releasePointerCapture(drag.id);
      if (!cancelled && drag.preview && hitValue(drag.hit) === drag.original) {
        var kind = drag.hit.kind;
        d[kind][drag.hit.index] = drag.preview;
        if (kind !== 'measures') persist(); else recordUndo();                    // 측정은 저장하지 않는다
      }
      redraw();
    }
    function endDrawingDrag(event, cancelled) {
      if (!drawingDrag || event.pointerId !== drawingDrag.id || (!cancelled && event.button !== 0)) return;
      if (!cancelled) moveDrawingDrag(event, true);
      finishDrawingDrag(cancelled);
    }

    function onPointerDown(event) {
      if (!d.enabled) return;
      // 새 도형은 마우스 왼쪽 버튼으로만 만든다.
      if (event.button != null && event.button !== 0) return;
      var rect = localRect();
      var point = d.mode === 'hline' ? { price: Number(series.coordinateToPrice((event.clientY / rect.sy - rect.top))) } : pointFromEvent(event, strict);
      if (!point || !isFinite(point.price)) return;
      event.preventDefault();
      if (d.mode === 'pencil' || d.mode === 'pen') d.activePath = [point];
      else if (d.mode === 'hline') {
        // 가로선 금액 수정(2026-10-10): 금액 라벨을 누르면 숫자를 직접 입력, 선을 끌면 가격이 따라 움직인다.
        var py = (event.clientY / rect.sy - rect.top);
        var found = hlineAt((event.clientX / rect.sx - rect.left), py), hit = found && found.hl;
        if (hit) {
          d.hlinePreview = null;
          d.dragHline = { hl: hit, onLabel: found.onLabel, startY: py, moved: false, originalPrice: hit.price };
          overlay.style.cursor = 'ns-resize';
          if (overlay.setPointerCapture) overlay.setPointerCapture(event.pointerId);
          return;
        }
        if (!(point.price > 0)) return;   // 가격축 밖(0 이하)을 눌러 생긴 음수 가로선은 만들지 않는다
        d.hlineDraft = point.price;
        d.hlinePreview = point.price;
        if (overlay.setPointerCapture) overlay.setPointerCapture(event.pointerId);
        redraw();
        return;
      } else if (d.mode === 'measure') {
        d.pending = snapToBarExtreme(d, point, (event.clientY / rect.sy - rect.top));       // 시작점도 봉의 고가·저가에 붙는다
      } else if (d.mode === 'line' || d.mode === 'circle' || d.mode === 'box') d.pending = point;
      if (overlay.setPointerCapture) overlay.setPointerCapture(event.pointerId);
      redraw();
    }

    function onPointerMove(event) {
      var rect = localRect();
      if (d.dragHline) {
        var dy = (event.clientY / rect.sy - rect.top);
        if (Math.abs(dy - d.dragHline.startY) > 3) d.dragHline.moved = true;
        if (d.dragHline.moved) {
          var moved = series.coordinateToPrice(dy);
          if (moved != null && isFinite(Number(moved)) && Number(moved) > 0) d.dragHline.hl.price = Number(moved);
          redraw();
        }
        return;
      }
      if (d.mode === 'hline') {
        var hoverY = (event.clientY / rect.sy - rect.top);
        var hoverPrice = series.coordinateToPrice(hoverY);
        var inside = event.clientX / rect.sx >= rect.left && event.clientX / rect.sx <= rect.right && hoverY >= 0 && hoverY <= rect.height;
        var nearLine = d.hlines.some(function (hl) { var y = series.priceToCoordinate(hl.price); return y != null && Math.abs(y - hoverY) <= 6; });
        overlay.style.cursor = nearLine ? 'ns-resize' : 'crosshair';
        d.hlinePreview = inside && !nearLine && Number(hoverPrice) > 0 && isFinite(Number(hoverPrice)) ? Number(hoverPrice) : null;
        redraw();
        return;
      }
      if ((d.mode === 'line' || d.mode === 'circle' || d.mode === 'box' || d.mode === 'measure') && d.pending) {
        d.preview = { x: (event.clientX / rect.sx - rect.left), y: (event.clientY / rect.sy - rect.top) };
        if (d.mode === 'measure') d.previewPoint = snapToBarExtreme(d, pointFromEvent(event, strict), d.preview.y);
        redraw();
        return;
      }
      if (!d.activePath) return;
      var point = pointFromEvent(event, strict);
      if (!point) return;
      var last = d.activePath[d.activePath.length - 1];
      if (last && last.time === point.time && last.logical === point.logical && Math.abs(last.price - point.price) < 0.000001) return;
      d.activePath.push(point);
      redraw();
    }

    function release(event) {
      if (event && overlay.hasPointerCapture && overlay.hasPointerCapture(event.pointerId)) overlay.releasePointerCapture(event.pointerId);
    }

    function onPointerUp(event, cancelled) {
      if(!cancelled && event && event.button != null && event.button !== 0)return;
      release(event);
      if (d.dragHline) {
        var dragged = d.dragHline;
        d.dragHline = null;
        overlay.style.cursor = '';
        if (cancelled) { dragged.hl.price = dragged.originalPrice; redraw(); return; }
        if (!dragged.moved && dragged.onLabel && !cancelled) {
          var current = dragged.hl.price, typed = null;
          try { typed = global.prompt('가로선 금액을 입력하세요(비우면 선을 삭제합니다)', current >= 1000 ? String(Math.round(current)) : String(Math.round(current * 100) / 100)); } catch (e) { typed = null; }
          if (typed !== null) {
            var cleaned = String(typed).replace(/[,\s원$]/g, '');
            if (cleaned === '') d.hlines = d.hlines.filter(function (item) { return item !== dragged.hl; });
            else if (isFinite(Number(cleaned)) && Number(cleaned) > 0) dragged.hl.price = Number(cleaned);
          }
        }
        persist();
        redraw();
        return;
      }
      if (d.mode === 'hline' && d.hlineDraft != null) {
        var hRect = localRect();
        var inPlot = event.clientX / hRect.sx >= hRect.left && event.clientX / hRect.sx <= hRect.right && event.clientY / hRect.sy >= hRect.top && event.clientY / hRect.sy <= hRect.bottom;
        var hPrice = series.coordinateToPrice((event.clientY / hRect.sy - hRect.top));
        if (!cancelled && inPlot && Number(hPrice) > 0 && isFinite(Number(hPrice))) {
          d.hlines.push({ price: Number(hPrice), color: toolColor('hline') });
          persist();
        }
        d.hlineDraft = null; d.hlinePreview = null;
        redraw();
        return;
      }
      if (d.pending && d.mode === 'measure') {
        var mEnd = cancelled ? null : pointFromEvent(event, strict);
        var mRect = localRect();
        var mStart = d.pending;
        if (mEnd) {
          mEnd = snapToBarExtreme(d, mEnd, (event.clientY / mRect.sy - mRect.top));
          var ma0 = coord(mStart), mb0 = coord(mEnd);
          if (ma0 && mb0 && Math.hypot(mb0.x - ma0.x, mb0.y - ma0.y) >= 6) { d.measures.push({ start: mStart, end: mEnd }); recordUndo(); }   // 클릭만 한 경우는 만들지 않는다. 기존 측정은 남긴다
        }
        d.pending = null; d.preview = null; d.previewPoint = null;
        redraw();
        return;                                                                     // 측정은 저장하지 않는다
      }
      if (d.pending && (d.mode === 'line' || d.mode === 'circle' || d.mode === 'box')) {
        var endPoint = cancelled ? null : pointFromEvent(event, strict);
        var startPoint = d.pending;
        if (endPoint) {
          var shape = { start: startPoint, end: endPoint, color: toolColor(d.mode) };
          var a = coord(startPoint), b = coord(endPoint);
          var longEnough = !minLen || (a && b && Math.hypot(b.x - a.x, b.y - a.y) >= minLen);
          if (d.mode === 'circle') { if (longEnough) d.circles.push(shape); }
          else if (d.mode === 'box') {
            // 너무 작은 드래그(클릭)는 박스로 만들지 않는다.
            if (a && b && Math.abs(b.x - a.x) > 6 && Math.abs(b.y - a.y) > 6) {
              shape.label = '';   // 2026-12-22 사용자 지시: 박스 이름 입력창 제거(기존 저장 박스의 이름 표시는 유지)
              d.boxes.push(shape);
            }
          } else if (longEnough) d.lines.push(shape);
        }
        d.pending = null; d.preview = null;
        persist();
        redraw();
      }
      if (!d.activePath) return;
      if (!cancelled && d.activePath.length > 1) {
        var drawn = d.mode === 'pen' ? simplifyPath(d.activePath, coord) : d.activePath;
        drawn.color = toolColor(d.mode);
        if (d.mode === 'pen') drawn.tool = 'pen';
        d.paths.push(drawn);
      }
      d.activePath = null;
      persist();
      redraw();
    }

    scope.on(overlay, 'mousemove', function (event) {
      if (!d.enabled || (d.mode !== 'line' && d.mode !== 'circle' && d.mode !== 'box' && d.mode !== 'measure') || !d.pending) return;
      var rect = localRect();
      d.preview = { x: (event.clientX / rect.sx - rect.left), y: (event.clientY / rect.sy - rect.top) };
      if (d.mode === 'measure') d.previewPoint = snapToBarExtreme(d, pointFromEvent(event, strict), d.preview.y);
      redraw();
    });
    scope.on(container, 'contextmenu', function(event) {
      if (detached) return;
      // 2026-12-27 사용자 지시: 그리기 도구를 쓰는 중에는 차트 어디서든 오른쪽 버튼 한 번으로 마우스 모드로 돌아간다.
      // 방금 그린 선 위에서 눌러도 지우지 않는다(지우기는 마우스 모드에서). 터치의 길게 누르기는 그리는 중에도 생겨 제외한다.
      if (d.enabled && event.pointerType !== 'touch') { consumeDrawingEvent(event); setMode(null); return; }
      if (drawingDrag) { consumeDrawingEvent(event); return; }
      var rect = localRect(), x = (event.clientX / rect.sx - rect.left), y = (event.clientY / rect.sy - rect.top);
      if (x < 0 || y < 0 || x > rect.width || y > rect.height) return;
      var pCtx = purchaseAt(x, y);
      if (pCtx >= 0) { consumeDrawingEvent(event); purchases.splice(pCtx, 1); savePurchases(); redraw(); return; }
      var hit = shapeAt(d, coord, x, y, rect.width);
      if (!hit) {
        if (d.enabled) event.preventDefault();
        return;
      }
      consumeDrawingEvent(event);
      if (d.dragHline) d.dragHline.hl.price = d.dragHline.originalPrice;
      d.dragHline = null; d.pending = null; d.preview = null; d.activePath = null; d.hlineDraft = null; d.hlinePreview = null;
      d[hit.kind].splice(hit.index, 1);
      if (hit.kind !== 'measures') persist(); else recordUndo();
      redraw();
    },true);
    scope.on(container, 'pointerdown', startDrawingDrag, true);
    scope.on(container, 'pointermove', moveDrawingDrag, true);
    scope.on(container, 'pointerup', function (event) { endDrawingDrag(event, false); }, true);
    scope.on(container, 'pointercancel', function (event) { endDrawingDrag(event, true); }, true);
    scope.on(container, 'lostpointercapture', function (event) { endDrawingDrag(event, true); }, true);
    scope.on(overlay, 'mouseleave', function () {
      if (d.activePath) return;
      d.preview = null; d.hlinePreview = null;
      redraw();
    });
    scope.on(overlay, 'pointerdown', onPointerDown);
    scope.on(overlay, 'pointermove', onPointerMove);
    scope.on(overlay, 'pointerup', function (event) { onPointerUp(event, false); });
    scope.on(overlay, 'pointercancel', function (event) { onPointerUp(event, true); });

    if (global.document && global.document.addEventListener) scope.on(global.document, 'keydown', onUndoKey);

    // 확대·이동·가격축 조정·패널 크기 변경에도 날짜/가격 좌표를 다시 투영한다.
    var onRange = function () { schedule(false); };
    if (chart.timeScale().subscribeVisibleLogicalRangeChange) {
      chart.timeScale().subscribeVisibleLogicalRangeChange(onRange);
      scope.add(function () { if (chart.timeScale().unsubscribeVisibleLogicalRangeChange) chart.timeScale().unsubscribeVisibleLogicalRangeChange(onRange); });
    }
    if (typeof series.attachPrimitive === 'function') {
      var primitive = { updateAllViews: function () { schedule(false); }, paneViews: function () { return []; } };
      try {
        series.attachPrimitive(primitive);
        scope.add(function () { try { series.detachPrimitive(primitive); } catch (e) { /* 이미 제거된 시리즈 */ } });
      } catch (e) { /* 프리미티브를 못 붙여도 구독으로 계속 동작 */ }
    }
    scope.resize(container, function () { schedule(true); });

    // 단추 연결(다시 붙일 때 이전 핸들러를 덮어쓴다)
    MODES.forEach(function (m) {
      var btn = buttons[m];
      if (!btn || tools.indexOf(m) < 0) return;
      if ('disabled' in btn) btn.disabled = false;
      btn.onclick = function () { setMode(d.mode === m ? null : m); };
    });
    // 색 선택: 도구를 선택하면 뜨는 색 창(기본 팔레트 + 직접 고르기). 붙일 때 만들고 detach에서 지운다.
    var colorBox = null;
    if (buttons.clear && buttons.clear.parentNode && opts.colorPicker !== false) {
      ensureColorStyle();
      var host = buttons.clear.parentNode;
      colorBox = global.document.createElement('span');
      colorBox.className = 'nine-draw-color';
      colorBox.hidden = true;
      colorBox.setAttribute('role', 'group');
      colorBox.setAttribute('aria-label', '그리기 색');
      colorBox.innerHTML = COLOR_PRESETS.map(function (c) {
        return '<button type="button" class="nine-draw-swatch" data-color="' + c + '" title="' + c + '" aria-label="색 ' + c + '"><i class="nine-draw-dot" style="background:' + c + '"></i></button>';
      }).join('') + '<input type="color" class="nine-draw-color-input" aria-label="색 직접 고르기" title="직접 고르기">';
      var colorInput = colorBox.querySelector('.nine-draw-color-input');
      var activeTool = function () { return COLOR_TOOLS.indexOf(d.mode) > -1 ? d.mode : null; };
      // 도구 줄 아래, 누른 도구 단추 밑에 둔다. 줄바꿈된 단추를 가리지 않게 세로는 줄 전체의 아래로 잡는다.
      // 모바일 도구 줄은 가로로 밀리고 가장자리를 흐리게(mask) 처리해 그 안에 두면 잘린다. 차트 옆에 붙여 화면 기준(fixed)으로 띄운다
      // (전체화면은 차트를 옮기므로 열 때마다 현재 부모를 쓴다). 페이지 zoom 배율은 (0,0)에 놓고 잰 값으로 나눈다.
      var placeColorBox = function (btn) {
        if (colorBox.parentNode !== container.parentNode) container.parentNode.appendChild(colorBox);
        colorBox.style.left = '0px'; colorBox.style.top = '0px';
        var box = colorBox.getBoundingClientRect(), line = host.getBoundingClientRect(), scale = box.width / (colorBox.offsetWidth || 1) || 1;
        var left = Math.min((btn || host).getBoundingClientRect().left, global.innerWidth - box.width - 8);
        colorBox.style.left = Math.round((Math.max(8, left) - box.left) / scale) + 'px';
        colorBox.style.top = Math.round((line.bottom - box.top) / scale + 4) + 'px';
      };
      var closeColors = function () { if (colorOpen) { colorOpen = false; syncToolColors(); } };
      syncToolColors = function () {
        var tool = activeTool(), cur = tool ? toolColor(tool) : '';
        colorBox.hidden = !(tool && colorOpen);
        if (!colorBox.hidden) placeColorBox(buttons[tool]);
        if (colorInput && cur) colorInput.value = cur;
        colorBox.querySelectorAll('.nine-draw-swatch').forEach(function (b) {
          var on = !!cur && b.getAttribute('data-color') === cur;
          b.classList.toggle('is-on', on); b.setAttribute('aria-pressed', on ? 'true' : 'false');
        });
        // 도구 단추 아래 줄에 그 도구의 색을 보여 준다.
        COLOR_TOOLS.forEach(function (t) {
          var btn = buttons[t];
          if (btn && btn.style && btn.style.setProperty) btn.style.setProperty('--nine-tool-color', toolColor(t));
          if (btn && btn.classList) btn.classList.add('nine-tool-colored');
        });
      };
      var applyColor = function (v) {
        var tool = activeTool(); v = validColor(v);
        if (!tool || !v) return;
        toolColors[tool] = v; saveToolColors(toolColors); syncToolColors(); redraw();
      };
      colorBox.onclick = function (e) { var b = e.target.closest && e.target.closest('.nine-draw-swatch'); if (b) { applyColor(b.getAttribute('data-color')); closeColors(); } };
      if (colorInput) { colorInput.oninput = function () { applyColor(colorInput.value); }; colorInput.onchange = closeColors; }
      // 차트에 그리기 시작하거나 다른 곳을 누르면 닫는다. 도구 단추는 setMode가 다시 연다.
      scope.on(global.document, 'pointerdown', function (event) { if (!colorBox.contains(event.target)) closeColors(); }, true);
      scope.on(global, 'scroll', closeColors, true);   // 화면 기준 위치라 스크롤하면 도구 줄과 떨어진다
      syncToolColors();
    }
    if (buttons.clear) {
      if ('disabled' in buttons.clear) buttons.clear.disabled = false;
      buttons.clear.textContent='전체 지우기';
      buttons.clear.onclick = requestClearAll;
    }

    function detach() {
      if (detached) return;
      finishDrawingDrag(true);
      detached = true;
      if(clearDialog)clearDialog.close();
      if (frame) { global.cancelAnimationFrame(frame); frame = 0; }
      scope.dispose();
      MODES.concat(['clear']).forEach(function (m) {
        var btn = buttons[m];
        if (!btn) return;
        btn.onclick = null;
        if (opts.disableButtonsOnDetach && 'disabled' in btn) btn.disabled = true;
        if (btn.classList) btn.classList.remove('is-active');
        if (btn.hasAttribute ? btn.hasAttribute('aria-pressed') : MODES.indexOf(m) > -1) btn.setAttribute('aria-pressed', 'false');
      });
      if (colorBox) { colorBox.remove(); colorBox = null; syncToolColors = null; }
      overlay.ncTogglePurchaseLine = null;
      layers = [];
      if (overlay.remove) overlay.remove();
    }

    var ctl = {
      overlay: overlay, shapes: d, coord: coord, purchases: purchases,
      mode: function () { return d.mode; },
      setMode: setMode, clear: clearAll, undo: undo,
      redraw: redraw, schedule: schedule,
      resize: function () { redraw(); },
      addLayer: function (name, draw) {
        layers = layers.filter(function (l) { return l.name !== name; });
        layers.push({ name: name, draw: draw });
        schedule(true);
      },
      removeLayer: function (name) { layers = layers.filter(function (l) { return l.name !== name; }); schedule(true); },
      detach: detach,
      get detached() { return detached; }
    };

    redraw();
    if (d.sync) pullDrawings(d, function () { return !detached; }, function () {
      // 다른 기기에서 바뀐 그림을 받았으면 이 화면의 되돌리기 기록은 맞지 않으므로 버린다.
      var pulled = undoRecord();
      if (shapesSignature(pulled) !== shapesSignature(lastRecord)) undoStack.length = 0;
      lastRecord = pulled;
      writeShapesLocal(store, d); redraw();
    });
    return ctl;
  }

  global.NineChartDrawing = {
    shapeAt:shapeAt, attach: attach, loadShapes: loadShapes, writeShapesLocal: writeShapesLocal,
    anchoredFromXY: anchoredFromXY, anchoredToXY: anchoredToXY,
    measureMetrics: measureMetrics, measureLabelLines: measureLabelLines, measureRange: measureRange, snapToBarExtreme: snapToBarExtreme,   // 측정 도구(검증용으로도 내보낸다)
    // 계정 저장 부품(검증·점검용)
    _sync: { state: drawingSync, schedulePush: scheduleDrawingPush, pull: pullDrawings, push: pushDrawings, payload: drawingsPayload, thin: thinDrawingPath, flush: flushPendingDrawings }
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = global.NineChartDrawing;
})(typeof window !== 'undefined' ? window : globalThis);
