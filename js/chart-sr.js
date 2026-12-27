/**
 * 지지·저항 공용 모듈(2026-10-03). 실시간 검색(stock-search.js)에 내장된 것과 같은 알고리즘·그림이다 -
 * 종목분석(foreign-flow.js)에서 같은 종목이 다른 지지·저항으로 보이던 문제를 없애려고 같은 계산을 공유한다.
 * 사용: var r = NineChartSR.levels(bars); NineChartSR.install(container, chart, series, r, formatPrice) -> 정리 함수
 *       (bars: [{date, open, high, low, close}] 오름차순). 지지 = 붉은색, 저항 = 파란색.
 */
(function (global) {
  'use strict';
  // ---- 지지·저항 (2026-10-03 사용자 요청: "일목균형표 옆에 지지와 저항 옵션, 가로줄(지지 붉은색/저항 파란색)
  // 또는 음영, 목적은 타점") ----
  // 현재 차트의 봉(일/주/월/분)에서 스윙 고점·저점(좌우 4봉보다 높거나 낮은 봉)을 찾고, 가까운 가격끼리
  // 묶어(현재가의 1.2% 이내) 가격대로 만든다. 많이 닿을수록(터치 수)·최근일수록·거래량이 컸을수록 강하다.
  // 현재가 아래는 지지(붉은색), 위는 저항(파란색)이며 현재가에서 가까운 3개씩만 보여 준다.
  // 매수·매도 추천이 아니라 과거 가격이 반응했던 자리를 보여 주는 참고선이다.
  var SR_PIVOT_WINDOW = 4;
  var SR_CLUSTER_PCT = 0.015;
  var SR_MIN_GAP_PCT = 0.02;   // 같은 쪽에서 고른 선끼리 최소 간격(라벨·선이 붙어 읽기 어려운 것 방지)
  var SR_MAX_BARS = 260;
  var SR_MAX_PER_SIDE = 3;
  // 지지=빨강·저항=파랑. 관리자 '색상 설정'의 상승·하락 색을 따르고 흰 글자 이름표에 맞는 진하기를 쓴다.
  function srRgb(key) { return global.NineUI && global.NineUI.chartToneRgb ? global.NineUI.chartToneRgb(key, true) : (key === 'up' ? '200,55,45' : '18,97,196'); }
  var BUY_ZONE_COLOR = '220,38,74';   // 사용자가 그은 박스선과 같은 붉은 계열

  // 2026-10-18 사용자 요청("지지·저항이 너무 촘촘하다. 단타 관점엔 좋지만 추세 관점엔 너무 짧다"): 일봉·주봉·월봉은 추세 설정을 쓴다.
  // 스윙 판정 폭을 넓히고(일봉 좌우 10봉), 묶는 폭·선 사이 최소 간격을 키우고(일봉 3%·6%), 더 긴 기간(일봉 500봉)을 보며,
  // 현재가에서 가까운 순이 아니라 많이 닿고 최근·거래량이 컸던 강한 가격대부터 골라 서로 떨어진 선만 남긴다.
  // 분봉 등 timeframe 을 알려 주지 않은 호출은 예전(단타) 설정 그대로다.
  function srProfile(options) {
    var tf = options && options.timeframe;
    if (tf === 'day') return { window: 10, cluster: 0.03, gap: 0.06, maxBars: 500, near: 0.35, byStrength: true };
    if (tf === 'week' || tf === 'month') return { window: 5, cluster: 0.04, gap: 0.08, maxBars: 260, near: 0.35, byStrength: true };
    return { window: SR_PIVOT_WINDOW, cluster: SR_CLUSTER_PCT, gap: SR_MIN_GAP_PCT, maxBars: SR_MAX_BARS, near: 0.25, byStrength: false };
  }

  // ---- 매물대 기준 지지·저항(2026-12-03 사용자 요청: "기존 지지/저항선은 너무 촘촘해, 실제 매물대 기준으로 딱 넣고 싶어",
  // "매물대는 툴팁에 있으니 안 넣어도 되고 매물대를 기준으로 지지/저항을") ----
  // 일봉·주봉·월봉은 고점·저점 터치 대신 가격대별 거래량(봉 거래량을 고가~저가에 비례 배분한 근사치, 차트 매물대와 같은 방식)에서
  // 거래가 실제로 몰린 봉우리만 선으로 쓴다. 봉우리는 최대의 30% 이상, 같은 쪽 선끼리는 추세 설정의 최소 간격(일봉 6%·주/월 8%)
  // 이상 떨어져야 하며, 거래량이 큰 봉우리부터 현재가 위·아래 각각 최대 2개만 남긴다. 띠는 봉우리 주변에서 봉우리의 70% 이상인
  // 가격대다. 봉우리 기준은 현재가 근처의 최대 매물대에 대어 보고, 한쪽에 매물대가 없으면 그쪽만 2배 기간에서 찾는다.
  // 거래량이 없는 자료(일부 지수 등)는 기존 터치 방식으로 계산한다.
  var VP_SR_LOOKBACK = { day: 250, week: 156, month: 120 };
  var VP_SR_BINS = 80;
  var VP_SR_MIN_PEAK = 0.3;
  var VP_SR_BAND = 0.7;
  var VP_SR_MAX_PER_SIDE = 2;
  function volumeNodeLevels(bars, referencePrice, cfg, lookback) {
    var arr = bars.slice(-lookback).filter(function (b) {
      return [b.high, b.low, b.close].every(function (v) { return Number.isFinite(Number(v)) && Number(v) > 0; });
    });
    if (arr.length < 40) return null;
    var lastClose = Number(arr[arr.length - 1].close);
    var price = Number(referencePrice);
    if (!Number.isFinite(price) || price <= 0) price = lastClose;
    var lo = Infinity, hi = -Infinity, total = 0;
    arr.forEach(function (b) {
      lo = Math.min(lo, Number(b.low)); hi = Math.max(hi, Number(b.high));
      total += Math.max(0, Number(b.volume) || 0);
    });
    if (!(hi > lo) || !(total > 0)) return null;
    var step = (hi - lo) / VP_SR_BINS;
    var vol = new Array(VP_SR_BINS).fill(0);
    arr.forEach(function (b) {
      var v = Math.max(0, Number(b.volume) || 0), h = Number(b.high), l = Number(b.low);
      if (!v) return;
      if (!(h > l)) { vol[Math.min(VP_SR_BINS - 1, Math.floor((Number(b.close) - lo) / step))] += v; return; }
      var a = Math.max(0, Math.floor((l - lo) / step)), z = Math.min(VP_SR_BINS - 1, Math.floor((h - lo) / step));
      for (var k = a; k <= z; k++) {
        var overlap = Math.min(lo + (k + 1) * step, h) - Math.max(lo + k * step, l);
        if (overlap > 0) vol[k] += v * overlap / (h - l);
      }
    });
    // 칸 경계에 따라 봉우리가 쪼개지지 않도록 1-2-3-2-1로 부드럽게 한 값으로 봉우리를 찾는다.
    var kernel = [1, 2, 3, 2, 1];
    var smooth = vol.map(function (_, i) {
      var s = 0, w = 0;
      for (var d = -2; d <= 2; d++) { if (i + d >= 0 && i + d < VP_SR_BINS) { s += vol[i + d] * kernel[d + 2]; w += kernel[d + 2]; } }
      return s / w;
    });
    var center = function (i) { return lo + (i + 0.5) * step; };
    var inRange = function (i) { return Math.abs(center(i) - lastClose) / lastClose <= cfg.near; };
    // 봉우리 기준(30%)은 현재가 근처(추세 설정의 near 범위) 안의 최대 매물대에 대어 본다. 1년 전체 최대에 대면
    // 크게 하락·상승한 종목은 지금 가격대의 매물대가 모두 묻혀 선이 하나도 안 나온다.
    var maxS = 0;
    smooth.forEach(function (v, i) { if (inRange(i)) maxS = Math.max(maxS, v); });
    if (!(maxS > 0)) return null;
    var peaks = [];
    for (var i = 0; i < VP_SR_BINS; i++) {
      var left = i > 0 ? smooth[i - 1] : -1, right = i < VP_SR_BINS - 1 ? smooth[i + 1] : -1;
      if (inRange(i) && smooth[i] >= left && smooth[i] > right && smooth[i] >= maxS * VP_SR_MIN_PEAK) peaks.push(i);
    }
    var minGap = lastClose * cfg.gap;
    function band(i) {
      var a = i, z = i, limit = Math.max(1, Math.floor(minGap / 2 / step));
      while (a > 0 && i - a < limit && smooth[a - 1] >= smooth[i] * VP_SR_BAND) a--;
      while (z < VP_SR_BINS - 1 && z - i < limit && smooth[z + 1] >= smooth[i] * VP_SR_BAND) z++;
      var share = 0;
      for (var k = a; k <= z; k++) share += vol[k];
      // 선은 띠 안에서 실제 거래량이 가장 많은 칸의 가운데
      var poc = a;
      for (var q = a; q <= z; q++) if (vol[q] > vol[poc]) poc = q;
      var mid = center(poc), half = lastClose * 0.002;
      return { price: mid, low: Math.min(lo + a * step, mid - half), high: Math.max(lo + (z + 1) * step, mid + half),
        share: share / total * 100, score: smooth[i] / maxS * 100, touches: null, source: 'volume' };
    }
    // 위·아래를 함께 강한 순으로 고른다: 지지와 저항이 같은 매물대를 나눠 붙은 두 선으로 보이지 않게 한다.
    var isSupport = function (l) { return l.price <= price; };
    var picked = [];
    peaks.map(band).sort(function (a, b) { return b.score - a.score; }).forEach(function (level) {
      if (picked.filter(function (o) { return isSupport(o) === isSupport(level); }).length >= VP_SR_MAX_PER_SIDE) return;
      if (picked.some(function (o) { return Math.abs(o.price - level.price) < minGap; })) return;
      picked.push(level);
    });
    // 2026-12-04 사용자 지적(DB 차트 "지지도 이게 맞나"): 매물대가 넓게 평평하면 거래량 최대 칸이 띠 안 아무 데나 잡혀
    // 실제로 저점이 받친 자리와 어긋났다. 띠 안에 좌우 5봉 기준 스윙 저점(지지)·고점(저항)이 2개 이상 있으면
    // 선을 그 가격들의 중앙값으로 옮긴다. 띠(매물대 범위)와 거래량 비중은 그대로 두고 선 위치만 실제 반응 가격에 맞춘다.
    picked.forEach(function (level) { snapToSwings(level, arr, isSupport(level)); });
    var byDistance = function (a, b) { return Math.abs(a.price - price) - Math.abs(b.price - price); };
    var out = {
      price: price, calculationPrice: lastClose, basis: 'volume',
      support: picked.filter(isSupport).sort(byDistance),
      resistance: picked.filter(function (l) { return !isSupport(l); }).sort(byDistance)
    };
    out.support.concat(out.resistance).forEach(function (l) { enrichLevel(l, arr); });
    return out;
  }

  var SWING_SNAP_WINDOW = 5;
  function swingPoints(arr, useLow, k) {
    var out = [];
    for (var i = k; i < arr.length - k; i++) {
      var v = Number(useLow ? arr[i].low : arr[i].high), ok = true;
      for (var j = i - k; j <= i + k && ok; j++) {
        if (j === i) continue;
        var w = Number(useLow ? arr[j].low : arr[j].high);
        if (useLow ? w < v : w > v) ok = false;
      }
      if (ok) out.push({ i: i, price: v });
    }
    return out;
  }
  function snapToSwings(level, arr, support) {
    var inside = swingPoints(arr, support, SWING_SNAP_WINDOW).filter(function (p) { return p.price >= level.low && p.price <= level.high; })
      .map(function (p) { return p.price; }).sort(function (a, b) { return a - b; });
    if (inside.length < 2) return;
    var m = inside.length >> 1;
    level.volumePrice = level.price;
    level.price = inside.length % 2 ? inside[m] : (inside[m - 1] + inside[m]) / 2;
    level.swings = inside.length;
  }

  function supportResistanceLevels(bars, referencePrice, options) {
    var empty = { support: [], resistance: [], price: null };
    var cfg = srProfile(options);
    if (!bars || bars.length < cfg.window * 2 + 6) return empty;
    if (cfg.byStrength && !(options && options.touchOnly)) {
      var tf = options && options.timeframe;
      var byVolume = volumeNodeLevels(bars, referencePrice, cfg, VP_SR_LOOKBACK[tf] || 250);
      // 1년 안에 현재가 아래(위) 매물대가 없으면(신저가·신고가 부근) 그쪽만 2배 기간에서 찾는다.
      if (byVolume && (!byVolume.support.length || !byVolume.resistance.length) && bars.length > (VP_SR_LOOKBACK[tf] || 250)) {
        var longer = volumeNodeLevels(bars, referencePrice, cfg, (VP_SR_LOOKBACK[tf] || 250) * 2);
        if (longer) {
          var apart = function (other) {
            return function (l) { return other.every(function (o) { return Math.abs(o.price - l.price) >= byVolume.calculationPrice * cfg.gap; }); };
          };
          if (!byVolume.support.length) byVolume.support = longer.support.filter(apart(byVolume.resistance));
          if (!byVolume.resistance.length) byVolume.resistance = longer.resistance.filter(apart(byVolume.support));
        }
      }
      if (byVolume && (!byVolume.support.length || !byVolume.resistance.length)) fillFromSwings(byVolume, bars, referencePrice, options, cfg);
      if (byVolume) return byVolume;
    }
    var arr = bars.slice(-cfg.maxBars);
    var len = arr.length;
    var calculationPrice = Number(arr[len - 1].close);
    if (!Number.isFinite(calculationPrice) || calculationPrice <= 0) return empty;
    var price = Number(referencePrice);
    if (!Number.isFinite(price) || price <= 0) price = calculationPrice;
    var volSum = 0;
    arr.forEach(function (bar) { volSum += Number(bar.volume) || 0; });
    var volAvg = volSum / len;
    var k = cfg.window;
    var pivots = [];
    for (var i = k; i < len - k; i++) {
      var hi = Number(arr[i].high);
      var lo = Number(arr[i].low);
      var isHigh = Number.isFinite(hi);
      var isLow = Number.isFinite(lo);
      var strictHigh = false;
      var strictLow = false;
      for (var j = i - k; j <= i + k; j++) {
        if (j === i) continue;
        if (Number(arr[j].high) > hi) isHigh = false;
        else if (Number(arr[j].high) < hi) strictHigh = true;
        if (Number(arr[j].low) < lo) isLow = false;
        else if (Number(arr[j].low) > lo) strictLow = true;
      }
      var recency = 0.6 + 0.4 * (i / len);
      var volume = volAvg > 0 ? Math.min(3, (Number(arr[i].volume) || 0) / volAvg) : 1;
      var weight = recency * (1 + 0.35 * volume);
      if (isHigh && strictHigh) pivots.push({ price: hi, weight: weight });
      if (isLow && strictLow) pivots.push({ price: lo, weight: weight });
    }
    pivots.sort(function (a, b) { return a.price - b.price; });
    // 군집 계산 폭은 기존 마지막 종가 기준을 유지하고, 아래 분류만 화면 현재가를 쓴다.
    var tol = calculationPrice * cfg.cluster;
    var clusters = [];
    pivots.forEach(function (p) {
      var c = clusters[clusters.length - 1];
      if (c && p.price - c.mean <= tol) {
        c.sum += p.price * p.weight;
        c.weight += p.weight;
        c.mean = c.sum / c.weight;
        c.low = Math.min(c.low, p.price);
        c.high = Math.max(c.high, p.price);
        c.touches += 1;
      } else {
        clusters.push({ sum: p.price * p.weight, weight: p.weight, mean: p.price, low: p.price, high: p.price, touches: 1 });
      }
    });
    var minHalf = calculationPrice * 0.002;
    function toLevel(c) {
      return { price: c.mean, low: Math.min(c.low, c.mean - minHalf), high: Math.max(c.high, c.mean + minHalf), touches: c.touches, score: c.weight };
    }
    var near = clusters.filter(function (c) { return Math.abs(c.mean - calculationPrice) / calculationPrice <= cfg.near; });
    var levels = near.filter(function (c) { return c.touches >= 2; }).map(toLevel);
    // 2026-10-04: 52주 저점 부근처럼 한쪽에 2회 이상 닿은 가격대가 없으면 "지지/저항이 없다"로 보였다(사용자 지적).
    // 그런 쪽에는 한 번만 닿은 스윙 고·저점(1회)을 가까운 순서로 보충해 최소 2개까지 보여 준다.
    var weakLevels = near.filter(function (c) { return c.touches < 2; }).map(toLevel);
    function nearest(list) {
      var sorted = list.sort(cfg.byStrength
        ? function (a, b) { return b.score - a.score; }                                  // 추세: 강한 가격대 먼저
        : function (a, b) { return Math.abs(a.price - price) - Math.abs(b.price - price); });   // 단타: 현재가에서 가까운 순
      var picked = [];
      sorted.forEach(function (level) {
        if (picked.length >= SR_MAX_PER_SIDE) return;
        var tooClose = picked.some(function (other) { return Math.abs(other.price - level.price) / calculationPrice < cfg.gap; });
        if (!tooClose) picked.push(level);
      });
      return picked;
    }
    function fillWeak(picked, side) {
      if (picked.length >= 2) return picked;
      // 추세 설정은 약한 가격대(1회 터치)도 현재가에 붙은 것이 아니라 더 강한 것부터 보충한다.
      var pool = weakLevels.filter(side).sort(cfg.byStrength ? function (a, b) { return b.score - a.score; }
        : function (a, b) { return Math.abs(a.price - price) - Math.abs(b.price - price); });
      pool.forEach(function (level) {
        if (picked.length >= 2) return;
        var tooClose = picked.some(function (other) { return Math.abs(other.price - level.price) / calculationPrice < cfg.gap; });
        if (!tooClose) picked.push(level);
      });
      return picked;
    }
    // 현재가가 밴드 안에 있어도 중심값으로 한쪽에 분류한다. 돌파된 저항은 지지로,
    // 이탈한 지지는 저항으로 바뀌며 각 방향 번호는 현재가와 가까운 순서다.
    var isSupport = function (l) { return l.price <= price; };
    var isResistance = function (l) { return l.price > price; };
    function finish(list) {
      return list.sort(function (a, b) { return Math.abs(a.price - price) - Math.abs(b.price - price); }).slice(0, SR_MAX_PER_SIDE);
    }
    var out = {
      price: price,
      calculationPrice: calculationPrice,
      support: finish(fillWeak(nearest(levels.filter(isSupport)), isSupport)),
      resistance: finish(fillWeak(nearest(levels.filter(isResistance)), isResistance))
    };
    out.support.forEach(function (l) { enrichLevel(l, arr); });
    out.resistance.forEach(function (l) { enrichLevel(l, arr); });
    return out;
  }

  // 2026-12-04 사용자 지적(DB 차트: 지지만 있고 저항이 없음): 신고가 부근처럼 현재가 위(아래)에 2년 매물대가 하나도 없으면
  // 그쪽은 비어 있었다. 그런 쪽만 기존 고점·저점 터치 방식(추세 설정)의 가격대로 채우고, 그래도 없으면 1년 최고가(최저가)를
  // 한 줄 넣는다. 매물대 선과는 추세 설정의 최소 간격(일봉 6%) 이상 떨어진 것만 쓰고, 라벨에 '고점 기준'·'1년 최고가'로 구분한다.
  function fillFromSwings(out, bars, referencePrice, options, cfg) {
    var noVol = bars.map(function (b) { return Object.assign({}, b, { volume: 0 }); });
    var touch = supportResistanceLevels(noVol, referencePrice, Object.assign({}, options, { touchOnly: true }));
    var gap = out.calculationPrice * cfg.gap;
    var arr = bars.slice(-cfg.maxBars);
    function apart(list) { return function (l) { return list.every(function (o) { return Math.abs(o.price - l.price) >= gap; }); }; }
    ['support', 'resistance'].forEach(function (side) {
      if (out[side].length) return;
      var other = side === 'support' ? out.resistance : out.support;
      var list = (touch[side] || []).filter(apart(other)).map(function (l) { l.source = 'swing'; return l; });
      if (list.length < VP_SR_MAX_PER_SIDE) {
        var year = bars.slice(-250), ext = side === 'support'
          ? Math.min.apply(null, year.map(function (b) { return Number(b.low); }).filter(Number.isFinite))
          : Math.max.apply(null, year.map(function (b) { return Number(b.high); }).filter(Number.isFinite));
        var beyond = side === 'support' ? ext < out.price * 0.995 : ext > out.price * 1.005;
        if (Number.isFinite(ext) && beyond) {
          var half = out.calculationPrice * 0.002;
          var lvl = { price: ext, low: ext - half, high: ext + half, touches: 1, source: side === 'support' ? 'yearLow' : 'yearHigh' };
          enrichLevel(lvl, arr);
          if (apart(other.concat(list))(lvl)) list = list.concat([lvl]);
        }
      }
      out[side] = list.slice(0, VP_SR_MAX_PER_SIDE);
    });
  }

  // 2026-10-21 강도·전환 표시. 모두 이미 정해진 가격대(low~high)를 과거 봉에 대어 보기만 하며 위치는 바꾸지 않는다.
  //  - 반응: 봉이 가격대에 닿은 뒤 종가가 가격대 밖으로 되돌아간 경우(위로 = 지지 반응, 아래로 = 저항 반응).
  //    그중 거래량이 직전 20봉 평균의 1.5배 이상이면 거래량 동반.
  //  - 전환: 종가가 가격대 위(아래)에 머물다 반대편으로 넘어간 뒤 다시 가격대를 건드리고 새 쪽에 남아 있으면
  //    '저항→지지'(위로 돌파 후 되돌림 지지) 또는 '지지→저항'. 되돌림(재시험)이 없으면 전환으로 보지 않는다.
  var SR_REACT_VOL = 1.5;
  var SR_FLIP_MIN_PRIOR = 5;
  var SR_FLIP_PCT = 0.005;
  var SR_FLIP_MAX_AGE = 160;
  function enrichLevel(level, arr) {
    var lo = level.low, hi = level.high, pad = level.price * 0.004;
    var reactions = 0, volReactions = 0, lastIdx = -1;
    var state = [];
    for (var j = 0; j < arr.length; j++) {
      var bar = arr[j];
      var h = Number(bar.high), l = Number(bar.low), c = Number(bar.close);
      if (!Number.isFinite(h) || !Number.isFinite(l) || !Number.isFinite(c)) { state.push(0); continue; }
      state.push(c > hi * (1 + SR_FLIP_PCT) ? 1 : (c < lo * (1 - SR_FLIP_PCT) ? -1 : 0));
      if (l > hi + pad || h < lo - pad) continue;                      // 가격대에 닿지 않음
      var bounced = l <= hi + pad && c > hi;                           // 아래에서 닿고 위로 마감
      var rejected = h >= lo - pad && c < lo;                          // 위에서 닿고 아래로 마감
      if (!bounced && !rejected) continue;
      if (lastIdx >= 0 && j - lastIdx < 3) { lastIdx = j; continue; }   // 며칠 이어 닿은 것은 한 번의 반응으로 센다
      reactions++;
      lastIdx = j;
      var vsum = 0, vn = 0;
      for (var m = Math.max(0, j - 20); m < j; m++) { var v = Number(arr[m].volume); if (Number.isFinite(v)) { vsum += v; vn++; } }
      var vol = Number(bar.volume);
      if (vn && vsum > 0 && Number.isFinite(vol) && vol / (vsum / vn) >= SR_REACT_VOL) volReactions++;
    }
    level.reactions = reactions;
    level.volReactions = volReactions;
    level.lastReaction = lastIdx >= 0 ? arr[lastIdx].date : null;
    var score = reactions + (volReactions ? 1 : 0);
    level.strength = score >= 5 ? 2 : (score >= 3 ? 1 : 0);
    // 전환: 0 이 아닌 상태가 바뀐 마지막 지점
    var prev = 0, prevRun = 0, flipAt = -1, flipTo = 0;
    for (var k = 0; k < state.length; k++) {
      var st = state[k];
      if (st === 0) continue;
      if (prev !== 0 && st !== prev && prevRun >= SR_FLIP_MIN_PRIOR) { flipAt = k; flipTo = st; }
      if (st === prev) prevRun++; else { prev = st; prevRun = 1; }
    }
    level.flip = null;
    if (flipAt >= 0 && flipAt >= arr.length - SR_FLIP_MAX_AGE) {   // 너무 오래된 전환은 지금 자리의 근거로 보지 않는다
      var retests = 0;
      for (var q = flipAt + 1; q < arr.length; q++) {
        var qh = Number(arr[q].high), ql = Number(arr[q].low), qc = Number(arr[q].close);
        if (![qh, ql, qc].every(Number.isFinite)) continue;
        var touched = flipTo > 0 ? (ql <= hi + pad && qc >= lo) : (qh >= lo - pad && qc <= hi);
        if (touched) retests++;
      }
      if (retests > 0 && state[state.length - 1] !== -flipTo) {
        level.flip = flipTo > 0 ? 'r2s' : 's2r';
        level.flipDate = arr[flipAt].date;
        level.retests = retests;
      }
    }
  }

  // ---- 매수 관찰 박스(2026-11-13 사용자 요청: 직접 그은 두 가로선 "이 안으로 들어오면 매수할 수 있게 자동으로") ----
  // 사람이 바닥 박스를 긋는 순서를 그대로 따른다(고정 봉 수가 아니라 모양 우선, 폭은 ATR·가격에 맞춘다).
  //  1) 하단: 최근 1년 고점 이후 조정 최저가(앵커) 근처(ATR 0.8배·2.5% 중 큰 폭)에 닿은 구간을 10봉 이상 떨어진 '방문'으로
  //     묶는다(고점 이전 옛 바닥 재시험 포함). 2회 이상이면 이중 바닥, 1회면 후보. 선은 몸통 하단, 앵커 꼬리는 손절 기준선.
  //  2) 상단: 하단 위(ATR 2배·8% 이상 ~ 45% 이내)에서 종가가 가장 오래 머문 가격대(최근일수록 가중) = 급락 직전 받침이자
  //     되돌림 저항. 이 범위에 머문 자리가 없으면 박스를 만들지 않는다.
  //  3) 현재가가 상단 25% 위로 멀리 있으면 지금 자리와 무관하므로 그리지 않는다.
  // 과거 가격으로 그린 관찰 구간일 뿐이며 주문·자동매매와 연결하지 않는다.
  // diag 를 주면 박스를 못 만든 이유를 diag.reason 에 쉬운 말로 남긴다(2026-12-04 사용자 지적: "매수 관찰 박스가 안 나와" - 이유가 안 보였다).
  function buyZone(bars, referencePrice, diag) {
    function none(reason) { if (diag) diag.reason = reason; return null; }
    if (!bars || bars.length < 40) return none('봉 부족(40봉 미만)');
    var arr = bars.slice(-250).filter(function (b) {
      return [b.open, b.high, b.low, b.close].every(function (v) { return Number.isFinite(Number(v)) && Number(v) > 0; });
    });
    var len = arr.length;
    if (len < 40) return none('봉 부족(40봉 미만)');
    var last = Number(arr[len - 1].close);
    var price = Number(referencePrice);
    if (!Number.isFinite(price) || price <= 0) price = last;
    var trSum = 0, trN = 0;
    for (var t = Math.max(1, len - 20); t < len; t++) {
      var pc = Number(arr[t - 1].close);
      trSum += Math.max(Number(arr[t].high), pc) - Math.min(Number(arr[t].low), pc); trN++;
    }
    var atr = trN ? trSum / trN : last * 0.03;
    // 하단 기준(앵커): 최근 1년 최고가 이후 조정의 최저가. 1년 최저가로 잡으면 상승 뒤 눌림 종목(삼성전자 등)은
    // 현재가와 동떨어진 바닥만 남는다(2026-11-13 사용자 지적). 조정 폭이 ATR 4배·고점의 15%보다 작으면 박스로 보지 않는다.
    var peakIdx = 0;
    for (var h = 1; h < len; h++) if (Number(arr[h].high) >= Number(arr[peakIdx].high)) peakIdx = h;
    var anchor = Infinity;
    for (var a = peakIdx; a < len; a++) anchor = Math.min(anchor, Number(arr[a].low));
    var peakHigh = Number(arr[peakIdx].high);
    if (peakHigh - anchor < Math.max(atr * 4, peakHigh * 0.15)) {
      return none(peakIdx >= len - 5 ? '최근 1년 고점 부근(신고가 구간) · 조정 바닥 없음'
        : '1년 고점 ' + arr[peakIdx].date + ' 뒤 조정이 ' + ((1 - anchor / peakHigh) * 100).toFixed(0) + '%로 얕음(15%·ATR 4배 미만)');
    }
    // 방문: 앵커 위아래 허용폭 안에 저가가 닿은 구간(10봉 이상 떨어지면 별도 방문). 고점 이전의 옛 바닥 재시험도 센다.
    var tol = Math.max(atr * 0.8, anchor * 0.025);
    var visits = [], cur = null;
    for (var i = 0; i < len; i++) {
      if (Math.abs(Number(arr[i].low) - anchor) > tol) continue;
      if (!cur || i - cur.end >= 10) { cur = { start: i, end: i, minClose: Infinity, minLow: Infinity }; visits.push(cur); }
      cur.end = i;
      cur.minClose = Math.min(cur.minClose, Number(arr[i].close));
      cur.minLow = Math.min(cur.minLow, Number(arr[i].low));
    }
    if (!visits.length) return none('조정 바닥에 다시 닿은 구간 없음');
    // 하단선: 방문들의 가장 낮은 종가(몸통 하단)를 쓰되 앵커 아래로는 내리지 않고, 앵커 위 허용폭 절반을 넘지 않는다.
    var floor = Infinity;
    visits.forEach(function (v) { floor = Math.min(floor, v.minClose); });
    floor = Math.min(Math.max(floor, anchor), anchor + tol / 2);
    var lo = floor * (1 + Math.max(2 * atr / floor, 0.08)), hi = floor * 1.45;
    var bw = Math.max(atr * 0.6, floor * 0.015), step = floor * 0.005;
    var dens = [];
    for (var lv = lo; lv <= hi; lv += step) {
      var sum = 0;
      for (var j = 0; j < len; j++) {
        var z = (Number(arr[j].close) - lv) / bw;
        sum += Math.exp(-z * z / 2) * (0.5 + j / len);
      }
      dens.push({ price: lv, d: sum });
    }
    var peak = null, maxD = 0;
    dens.forEach(function (p) { maxD = Math.max(maxD, p.d); });
    for (var k = 0; k < dens.length; k++) {   // 아래에서부터 처음 만나는 뚜렷한 봉우리(가장 높은 봉우리의 60% 이상)
      var prev = k > 0 ? dens[k - 1].d : -1, next = k < dens.length - 1 ? dens[k + 1].d : -1;
      if (dens[k].d >= prev && dens[k].d >= next && dens[k].d >= maxD * 0.6) { peak = dens[k]; break; }
    }
    if (!peak || peak.d < 3) return none('바닥 위에서 머문 가격대 없음');   // 하단 위에서 머문 자리가 거의 없으면 박스로 보지 않는다
    // 체류 봉우리는 가격대의 중심이므로, 사람이 긋는 위쪽 경계(받침이 깨진 자리)에 맞춰 폭의 절반만큼 올린다.
    var ceiling = peak.price + bw * 0.5;
    if (price > ceiling * 1.25) return none('현재가가 박스 상단보다 ' + ((price / ceiling - 1) * 100).toFixed(0) + '% 위(25% 초과)');
    var stop = anchor;
    var pos = (price - floor) / (ceiling - floor);
    var status = price < stop * 0.99 ? 'below' : (price > ceiling ? 'above' : (pos <= 0.34 ? 'lower' : 'inside'));
    return {
      floor: floor, ceiling: ceiling, stop: stop, price: price, position: pos, status: status,
      visits: visits.length, confirmed: visits.length >= 2,
      lastVisit: arr[visits[visits.length - 1].end].date, firstVisit: arr[visits[0].start].date
    };
  }
  var BUY_ZONE_STATUS = { lower: '박스 하단 1/3 · 매수 관찰', inside: '박스 안', above: '박스 상단 위', below: '하단 이탈 · 관망' };
  function buyZoneText(zone) {
    if (!zone) return '';
    return (BUY_ZONE_STATUS[zone.status] || '') + ' · ' + (zone.confirmed ? '바닥 ' + zone.visits + '회 확인' : '바닥 후보 1회');
  }

  function installSupportResistanceCanvas(container, chart, candleSeries, result, formatPrice, options) {
    options = options || {};
    // 색·투명도는 모든 지지에 기존 지지 3, 모든 저항에 기존 저항 2 기준을 적용한다.
    var SR_BAND_ALPHA = [0.14, 0.085, 0.045];
    var SR_LINE_ALPHA = [0.72, 0.50, 0.32];
    var SR_LABEL_ALPHA = [1.0, 0.78, 0.58];
    function itemsFor(current) {
      if (!current) return [];
      function make(list, color, base, colorRank) {
        return list.slice(0, SR_MAX_PER_SIDE).map(function (l, i) {
          var flipped = !!l.flip;
          return { l: l, c: color, name: base + ' ' + (i + 1) + (flipped ? ' · 전환' : ''), colorRank: colorRank, detail: detailText(l) };
        });
      }
      return make(current.support, srRgb('up'), '지지', 2).concat(make(current.resistance, srRgb('down'), '저항', 1));
    }
    function shortDate(d) {
      var m = typeof d === 'string' ? d.match(/^\d{4}-(\d{2})-(\d{2})/) : null;
      return m ? m[1] + '/' + m[2] : '';
    }
    // 우측 라벨 왼쪽에 붙는 보조 문구: 반응 횟수·마지막 반응일·거래량 동반·전환 시점. 근거가 없으면 비운다.
    function detailText(l) {
      var parts = [];
      if (l.share != null) parts.push('매물 ' + l.share.toFixed(0) + '%');
      if (l.source === 'swing') parts.push('매물대 없음 · 고저점 기준');
      if (l.source === 'yearHigh') parts.push('1년 최고가');
      if (l.source === 'yearLow') parts.push('1년 최저가');
      if (l.reactions != null) {
        parts.push('반응 ' + l.reactions + '회');
        var d = shortDate(l.lastReaction);
        if (d) parts.push('최근 ' + d);
        if (l.volReactions) parts.push('거래량↑');
      }
      if (l.flip) parts.push((l.flip === 'r2s' ? '저항→지지' : '지지→저항') + (shortDate(l.flipDate) ? ' ' + shortDate(l.flipDate) : ''));
      return parts.join(' · ');
    }
    var all = itemsFor(result);
    // 빈 결과에도 갱신 가능한 캔버스를 유지한다. 이후 가격 갱신으로 박스가 생길 수 있다.
    var chartRoot = container.firstElementChild;
    if (chartRoot) chartRoot.classList.add('ss-lw-chart-root');
    var canvas = document.createElement('canvas');
    canvas.className = 'ss-sr-zones';
    canvas.setAttribute('aria-hidden', 'true');
    container.insertBefore(canvas, chartRoot || container.firstChild);

    var frameId = 0;
    var resizeObserver = null;
    function roundedBox(ctx, x, y, width, height, radius) {
      radius = Math.min(radius, width / 2, height / 2);
      ctx.beginPath();
      ctx.moveTo(x + radius, y);
      ctx.lineTo(x + width - radius, y);
      ctx.quadraticCurveTo(x + width, y, x + width, y + radius);
      ctx.lineTo(x + width, y + height - radius);
      ctx.quadraticCurveTo(x + width, y + height, x + width - radius, y + height);
      ctx.lineTo(x + radius, y + height);
      ctx.quadraticCurveTo(x, y + height, x, y + height - radius);
      ctx.lineTo(x, y + radius);
      ctx.quadraticCurveTo(x, y, x + radius, y);
      ctx.closePath();
    }
    function axisWidth() {
      try { var w = chart.priceScale('right').width(); if (Number.isFinite(w) && w > 0) return w; } catch (e) { /* 버전에 따라 없다 */ }
      return 58;
    }
    function draw() {
      frameId = 0;
      if (!document.body.contains(container)) return;
      var width = container.clientWidth;
      var height = container.clientHeight;
      if (!width || !height) return;
      var ratio = Math.max(1, global.devicePixelRatio || 1);
      canvas.width = Math.round(width * ratio);
      canvas.height = Math.round(height * ratio);
      var ctx = canvas.getContext('2d');
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      ctx.clearRect(0, 0, width, height);
      var right = Math.max(0, width - axisWidth());
      ctx.font = '600 11px Pretendard Variable, Pretendard, "Malgun Gothic", sans-serif';
      ctx.textBaseline = 'middle';
      // 라벨은 가격축 안쪽에 두고, 서로 겹치면 위치만 조정한다.
      var placed = all.map(function (item) { return { item: item, y: candleSeries.priceToCoordinate(item.l.price) }; })
        .filter(function (p) { return Number.isFinite(p.y) && p.y >= 0 && p.y <= height; })
        .sort(function (a, b) { return a.y - b.y; });
      var labelY = new Map();
      var lastY = -Infinity;
      placed.forEach(function (p) {
        var ly = Math.max(10, Math.min(height - 10, p.y), lastY + 20);
        labelY.set(p.item, ly);
        lastY = ly;
      });
      if (placed.length && lastY > height - 10) {
        var shift = lastY - (height - 10);
        placed.forEach(function (p) { labelY.set(p.item, labelY.get(p.item) - shift); });
      }
      drawBuyZone(ctx, right, height);
      all.forEach(function (item) {
        var y = candleSeries.priceToCoordinate(item.l.price);
        var yTop = candleSeries.priceToCoordinate(item.l.high);
        var yBottom = candleSeries.priceToCoordinate(item.l.low);
        if (![y, yTop, yBottom].every(Number.isFinite)) return;
        // 음영: 스윙 고·저점이 모인 가격 폭
        ctx.fillStyle = 'rgba(' + item.c + ',' + SR_BAND_ALPHA[item.colorRank] + ')';
        ctx.fillRect(0, Math.max(0, Math.min(yTop, yBottom)), right, Math.max(2, Math.abs(yBottom - yTop)));
        // 가로줄: 점선
        ctx.strokeStyle = 'rgba(' + item.c + ',' + SR_LINE_ALPHA[item.colorRank] + ')';
        ctx.lineWidth = [1, 1.6, 2.4][item.l.strength || 0];   // 반응이 많고 거래량이 실렸던 선일수록 굵게
        ctx.setLineDash(item.l.flip ? [6, 3] : [2, 2]);
        ctx.beginPath();
        ctx.moveTo(0, Math.round(y) + 0.5);
        ctx.lineTo(right, Math.round(y) + 0.5);
        ctx.stroke();
        ctx.setLineDash([]);
        var priceText = displayPrice(item.l.low) + '~' + displayPrice(item.l.high);
        var nameWidth = ctx.measureText(item.name).width + 14;
        var priceWidth = ctx.measureText(priceText).width + 14;
        var tw = nameWidth + priceWidth + 4;
        var ly = labelY.get(item);
        if (ly == null || right < 80) return;
        var left = Math.max(2, right - tw - 4);
        // 보조 문구는 화면이 넉넉할 때만 이름표 왼쪽에 둔다(좁은 모바일은 생략).
        if (item.detail && right > 420) {
          // 선 위에 글씨만 얹으면 점선·음영에 묻혀 읽기 어려워(2026-10-21 사용자 지적) 가격 배지와 같은 불투명 배지로 그린다.
          ctx.font = '600 11px Pretendard Variable, Pretendard, "Malgun Gothic", sans-serif';
          var dw = ctx.measureText(item.detail).width + 14;
          var dl = Math.max(2, left - dw - 4);
          roundedBox(ctx, dl, ly - 10, dw, 20, 10);
          ctx.fillStyle = global.document.documentElement.classList.contains('dark') ? 'rgba(32,39,49,.96)' : 'rgba(255,254,252,.96)';
          ctx.fill();
          ctx.strokeStyle = 'rgba(' + item.c + ',.55)';
          ctx.lineWidth = 1;
          ctx.stroke();
          ctx.fillStyle = 'rgba(' + item.c + ',1)';
          ctx.fillText(item.detail, dl + 7, ly + 0.5);
        }
        // 종류·순위와 가격 범위를 서로 다른 둥근 배지로 나눠 가격축 숫자와 혼동되지 않게 한다.
        roundedBox(ctx, left, ly - 10, nameWidth, 20, 10);
        ctx.fillStyle = 'rgba(' + item.c + ',' + SR_LABEL_ALPHA[item.colorRank] + ')';
        ctx.fill();
        ctx.fillStyle = '#fff';
        ctx.fillText(item.name, left + 7, ly + 0.5);
        var priceLeft = left + nameWidth + 4;
        roundedBox(ctx, priceLeft, ly - 10, Math.min(priceWidth, right - priceLeft - 2), 20, 10);
        ctx.fillStyle = global.document.documentElement.classList.contains('dark') ? 'rgba(32,39,49,.94)' : 'rgba(255,254,252,.94)';
        ctx.fill();
        ctx.strokeStyle = 'rgba(' + item.c + ',' + SR_LABEL_ALPHA[item.colorRank] + ')';
        ctx.lineWidth = 1;
        ctx.stroke();
        ctx.fillStyle = 'rgba(' + item.c + ',' + SR_LABEL_ALPHA[item.colorRank] + ')';
        ctx.fillText(priceText, priceLeft + 7, ly + 0.5, Math.max(0, right - priceLeft - 11));
      });
    }
    // 매수 관찰 박스: 상·하단 실선(사용자가 그은 붉은 가로선과 같은 모양) + 옅은 면, 꼬리 최저가는 점선(손절 기준).
    // 라벨은 지지·저항 라벨(오른쪽)과 겹치지 않게 왼쪽에 둔다. 현재가가 하단 1/3이면 면을 조금 진하게 칠한다.
    function drawBuyZone(ctx, right, height) {
      var zone = result && result.buyZone;
      function note(text) {
        ctx.fillStyle = global.document.documentElement.classList.contains('dark') ? '#e5e7eb' : '#4b5563';
        ctx.font = '600 11px Pretendard Variable, Pretendard, "Malgun Gothic", sans-serif';
        var line = '', y = 48, maxWidth = Math.max(40, right - 24);
        Array.from(text).forEach(function (ch) {
          if (line && ctx.measureText(line + ch).width > maxWidth) { ctx.fillText(line, 12, y); line = ''; y += 17; }
          line += ch;
        });
        if (line) ctx.fillText(line, 12, y);
      }
      if (!zone) {
        if (result && result.buyZoneReason) note('매수 관찰 박스 없음 · ' + result.buyZoneReason);
        return;
      }
      var yTop = candleSeries.priceToCoordinate(zone.ceiling), yBot = candleSeries.priceToCoordinate(zone.floor);
      var yStop = candleSeries.priceToCoordinate(zone.stop);
      if (!Number.isFinite(yTop) || !Number.isFinite(yBot)) return;
      var c = BUY_ZONE_COLOR, dark = global.document.documentElement.classList.contains('dark');
      var top = Math.max(0, Math.min(yTop, yBot)), bottom = Math.min(height, Math.max(yTop, yBot));
      if (bottom <= top) note('매수 관찰 박스 ' + displayPrice(zone.floor) + '~' + displayPrice(zone.ceiling) + ' · 현재 화면 밖');
      if (bottom > top) {
        ctx.fillStyle = 'rgba(' + c + ',' + (zone.status === 'lower' ? 0.13 : 0.06) + ')';
        ctx.fillRect(0, top, right, bottom - top);
      }
      ctx.strokeStyle = 'rgba(' + c + ',.9)';
      ctx.lineWidth = 1.6;
      [yTop, yBot].forEach(function (y) {
        if (y < 0 || y > height) return;
        ctx.beginPath(); ctx.moveTo(0, Math.round(y) + 0.5); ctx.lineTo(right, Math.round(y) + 0.5); ctx.stroke();
      });
      if (Number.isFinite(yStop) && yStop >= 0 && yStop <= height && Math.abs(yStop - yBot) > 3) {
        ctx.setLineDash([3, 3]); ctx.lineWidth = 1; ctx.strokeStyle = 'rgba(' + c + ',.55)';
        ctx.beginPath(); ctx.moveTo(0, Math.round(yStop) + 0.5); ctx.lineTo(right, Math.round(yStop) + 0.5); ctx.stroke();
        ctx.setLineDash([]);
      }
      if (right < 160) return;
      ctx.font = '600 11px Pretendard Variable, Pretendard, "Malgun Gothic", sans-serif';
      function badge(text, y, solid) {
        if (!Number.isFinite(y) || y < 10 || y > height - 10) return;
        var w = ctx.measureText(text).width + 14;
        roundedBox(ctx, 8, y - 10, Math.min(w, right - 16), 20, 10);
        ctx.fillStyle = solid ? 'rgba(' + c + ',.92)' : (dark ? 'rgba(32,39,49,.94)' : 'rgba(255,254,252,.94)');
        ctx.fill();
        ctx.strokeStyle = 'rgba(' + c + ',.8)'; ctx.lineWidth = 1; ctx.stroke();
        ctx.fillStyle = solid ? '#fff' : 'rgba(' + c + ',1)';
        ctx.fillText(text, 15, y + 0.5, right - 30);
      }
      badge('매수 박스 상단 ' + displayPrice(zone.ceiling), yTop - 13, false);
      badge('매수 박스 하단 ' + displayPrice(zone.floor) + ' · ' + buyZoneText(zone), yBot + 13, true);
      if (Number.isFinite(yStop) && Math.abs(yStop - yBot) > 30) badge('손절 기준 ' + displayPrice(zone.stop), yStop + 13, false);
    }
    function krxTickSize(value) {
      if (value < 2000) return 1;
      if (value < 5000) return 5;
      if (value < 20000) return 10;
      if (value < 50000) return 50;
      if (value < 200000) return 100;
      if (value < 500000) return 500;
      return 1000;
    }
    function displayPrice(value) {
      var number = Number(value);
      if (!Number.isFinite(number)) return formatPrice(value);
      if (options.exactPrice) return formatPrice(number);   // 가상자산: 국내 호가 단위로 맞추지 않는다
      var rounded = options.isUs ? Math.round(number * 100) / 100 : Math.round(number / krxTickSize(number)) * krxTickSize(number);
      return formatPrice(rounded);
    }
    function scheduleDraw() {
      if (frameId) global.cancelAnimationFrame(frameId);
      frameId = global.requestAnimationFrame(draw);
    }
    chart.timeScale().subscribeVisibleLogicalRangeChange(scheduleDraw);
    if ('ResizeObserver' in global) {
      resizeObserver = new ResizeObserver(scheduleDraw);
      resizeObserver.observe(container);
    } else {
      global.addEventListener('resize', scheduleDraw);
    }
    scheduleDraw();
    // 가격축 범위는 시간축 이동 없이도(확대·세로 드래그) 바뀌므로 짧게 한 번 더 그린다.
    var settle = global.setTimeout(scheduleDraw, 250);
    function cleanup() {
      if (frameId) global.cancelAnimationFrame(frameId);
      global.clearTimeout(settle);
      chart.timeScale().unsubscribeVisibleLogicalRangeChange(scheduleDraw);
      if (resizeObserver) resizeObserver.disconnect();
      else global.removeEventListener('resize', scheduleDraw);
      canvas.remove();
    }
    cleanup.update = function (nextResult) {
      result = nextResult;
      all = itemsFor(result);
      scheduleDraw();
    };
    return cleanup;
  }

  function ensureStyles() {
    if (document.getElementById('chartSrCss')) return;
    var link = document.createElement('link');
    link.id = 'chartSrCss';
    link.rel = 'stylesheet';
    link.href = 'https://goodbyestarwars.github.io/tistory-ticker/css/chart-sr.css';
    document.head.appendChild(link);
  }

  global.NineChartSR = {
    levels: supportResistanceLevels,
    buyZone: buyZone,
    buyZoneText: buyZoneText,
    install: function (container, chart, series, result, formatPrice, options) {
      ensureStyles();
      try { if (global.getComputedStyle(container).position === 'static') container.style.position = 'relative'; } catch (e) { /* 무시 */ }
      return installSupportResistanceCanvas(container, chart, series, result, formatPrice, options);
    }
  };
})(window);
