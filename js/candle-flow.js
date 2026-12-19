/**
 * 오늘 흐름(캔들 모양) 표시 - 2026-12-18 사용자 요청으로 시작, 같은 날 검증 후 판정 제거.
 *
 * 왜 새 파일인가: 브라우저 쪽에는 봉 모양(꼬리·몸통) 판정 코드가 없다. 서버 scripts/cloud-vm/pattern_detect.py에
 * 망치형 꼬리 배수(BOX_ENTRY_HAMMER_WICK_MULT = 2.0)가 있지만 Python 검색기 내부라 화면에서 쓸 수 없어,
 * 같은 꼬리 2배 기준을 쓰는 순수 함수만 둔다(요청·DOM·전역 상태 없음, node vm으로 시험 가능).
 *
 * 2026-12-18 검증(일반 종목 2,613개·일봉 92만 건, 2024-07~2025-12로 찾고 2026년으로 확인):
 *   봉 모양·앞선 흐름·거래량·전일 종가로 만든 '위쪽/아래쪽 우위' 점수는 다음 날 방향과 반대로 움직였다
 *   (순위상관 −0.03, '위쪽' 판정 다음 날 상승 비율 44.5% < 전체 45%). 망치형도 다음 날 상승 42%로 평균보다 낮았다.
 *   그래서 방향 판정·점수를 없애고 사실(모양 이름, 마감 위치, 거래량 배수, 체결강도)만 돌려준다.
 *   체결강도는 일별 과거 자료가 없어 검증하지 못했으므로 값만 보여 준다.
 *
 * 계산:
 *   1) 앞선 흐름: 직전 5거래일 종가 변화 ÷ 평소 하루 변동폭(직전 20봉 고가-저가 평균) → 하락·횡보·상승.
 *   2) 봉 모양: 몸통·위꼬리·아래꼬리 비율(꼬리가 몸통 2배↑ 등)로 이름만 붙인다.
 *   3) 마감 위치: (종가 − 저가) ÷ (고가 − 저가).
 *   4) 거래량: 장중이면 경과 시간으로 환산한 오늘 거래량 ÷ 직전 20일 평균.
 *   5) 체결강도: 호가창이 받은 값(오늘 봉일 때만).
 */
(function (global) {
  'use strict';
  if (global.NineCandleFlow) return;

  var WICK_MULT = 2.0;           // 꼬리가 몸통의 2배 이상(서버 망치형 기준과 동일)
  var SESSION_MIN = 390;         // 09:00~15:30 정규장 분

  function num(v) { var n = Number(v); return v == null || v === '' || !isFinite(n) ? null : n; }
  function kstParts(now) {
    var d = new Date((now || Date.now()) + 9 * 3600 * 1000);
    return {
      date: d.getUTCFullYear() + '-' + String(d.getUTCMonth() + 1).padStart(2, '0') + '-' + String(d.getUTCDate()).padStart(2, '0'),
      minutes: d.getUTCHours() * 60 + d.getUTCMinutes()
    };
  }

  // 장중 경과 비율(0~1). 장 전·후는 1(하루치 그대로).
  function sessionElapsed(now) {
    var m = kstParts(now).minutes - 9 * 60;
    if (m <= 0 || m >= SESSION_MIN) return 1;
    return m / SESSION_MIN;
  }

  function shapeOf(bar) {
    var o = bar.open, h = bar.high, l = bar.low, c = bar.close;
    var range = h - l;
    if (!(range > 0)) return null;
    var body = Math.abs(c - o), upper = h - Math.max(o, c), lower = Math.min(o, c) - l;
    return { range: range, body: body, upper: upper, lower: lower, bull: c >= o, closePos: (c - l) / range };
  }

  /**
   * @param {Array} daily 오름차순 일봉 [{date, open, high, low, close, volume}]
   * @param {Object} live  { price, open, high, low, volume } - 실시간 값(없으면 일봉 그대로)
   * @param {Object} opts  { now } 시험용 시각
   */
  /* 현재 추세(2026-12-20 사용자 지시: 상승·하락 추세 계산 표시는 꼭 필요). 내일 방향을 맞히는 예측이 아니라 지금까지의 흐름 설명이다.
     종가·20일선·60일선의 위치와 20일선 기울기(5거래일 전 대비)로 다섯 모양을 나눈다. 고정 봉 수가 아니라 선의 순서와 방향을 본다. */
  function trendOf(daily, live) {
    var closes = (Array.isArray(daily) ? daily : []).map(function (b) { return b ? num(b.close) : null; }).filter(function (v) { return v > 0; });
    if (num(live) > 0 && closes.length) closes[closes.length - 1] = +live;
    function ma(n, end) { if (end < n) return null; var t = 0; for (var i = end - n; i < end; i++) t += closes[i]; return t / n; }
    var n = closes.length;
    if (n < 25) return { ok: false, reason: '추세 계산에는 일봉 25개 이상이 필요합니다.' };
    var c = closes[n - 1], m20 = ma(20, n), m20b = ma(20, n - 5), m60 = ma(60, n), m60b = n >= 65 ? ma(60, n - 5) : null;
    var slope20 = m20 / m20b - 1, slope60 = m60 != null && m60b != null ? m60 / m60b - 1 : null;
    var above20 = c >= m20, upSlope = slope20 > 0.002, downSlope = slope20 < -0.002;
    var above60 = m60 == null ? null : c >= m60, stack = m60 == null ? null : m20 >= m60;
    var kind, label;
    if (above20 && upSlope && stack !== false && above60 !== false) { kind = 'up'; label = '상승 추세'; }
    else if (!above20 && downSlope && stack !== true && above60 !== true) { kind = 'down'; label = '하락 추세'; }
    else if (!above20 && (stack === true || upSlope) && above60 !== false) { kind = 'pullback'; label = '상승 중 조정'; }
    else if (above20 && (stack === false || downSlope) && above60 !== true) { kind = 'rebound'; label = '하락 중 반등'; }
    else { kind = 'flat'; label = '추세 전환·횡보'; }
    var basis = ['종가 20일선 ' + (above20 ? '위' : '아래')];
    if (m60 != null) basis.push('60일선 ' + (above60 ? '위' : '아래'));
    basis.push('20일선 ' + (upSlope ? '상승' : downSlope ? '하락' : '횡보'));
    return { ok: true, kind: kind, label: label, basis: basis.join(' · '), ma20: m20, ma60: m60, slope20: slope20, slope60: slope60 };
  }

  function analyze(daily, live, opts) {
    opts = opts || {};
    var bars = (Array.isArray(daily) ? daily : []).filter(function (b) {
      return b && num(b.open) > 0 && num(b.high) > 0 && num(b.low) > 0 && num(b.close) > 0;
    }).map(function (b) {
      return { date: String(b.date || ''), open: +b.open, high: +b.high, low: +b.low, close: +b.close, volume: num(b.volume) };
    });
    if (bars.length < 7) return { ok: false, reason: '일봉이 부족합니다(최소 7거래일).' };

    var kst = kstParts(opts.now);
    var last = Object.assign({}, bars[bars.length - 1]);
    var isToday = last.date === kst.date;
    live = live || {};
    var price = num(live.price);
    if (isToday && price > 0) {           // 오늘 봉이면 실시간 체결가로 종가·고가·저가를 맞춘다
      last.close = price;
      if (num(live.high) > 0) last.high = Math.max(last.high, live.high);
      if (num(live.low) > 0) last.low = Math.min(last.low, live.low);
      last.high = Math.max(last.high, price);
      last.low = Math.min(last.low, price);
      if (num(live.volume) > 0 && (last.volume == null || live.volume > last.volume)) last.volume = live.volume;
    }
    var prior = bars.slice(0, -1);
    var prev = prior[prior.length - 1];
    var span = prior.slice(-20);
    var avgRange = span.reduce(function (s, b) { return s + (b.high - b.low); }, 0) / span.length;
    var vols = span.map(function (b) { return b.volume; }).filter(function (v) { return v > 0; });
    var avgVol = vols.length ? vols.reduce(function (s, v) { return s + v; }, 0) / vols.length : null;

    var minutes = kst.minutes;
    var forming = isToday && minutes >= 9 * 60 && minutes < 15 * 60 + 30;
    var shape = shapeOf(last);
    if (!shape || !(avgRange > 0)) return { ok: false, reason: '오늘 봉의 고가·저가 폭이 없어 모양을 볼 수 없습니다.' };

    // 1) 앞선 흐름(직전 5거래일)
    var base = prior[Math.max(0, prior.length - 6)];
    var move = (prev.close - base.close) / avgRange;
    var trend = move <= -1 ? 'down' : move >= 1 ? 'up' : 'flat';
    var trendText = { down: '직전 5일 하락 흐름', up: '직전 5일 상승 흐름', flat: '직전 5일 횡보' }[trend];

    // 2) 봉 모양
    var r = shape.range, b = shape.body;
    var longLower = shape.lower >= WICK_MULT * b && shape.lower >= 0.5 * r && shape.upper <= 0.25 * r;
    var longUpper = shape.upper >= WICK_MULT * b && shape.upper >= 0.5 * r && shape.lower <= 0.25 * r;
    var doji = b <= 0.1 * r && !longLower && !longUpper;
    var bigBody = b >= 0.6 * r && r >= 1.2 * avgRange;
    var name, desc, kind;
    if (longLower) {
      kind = 'lower'; desc = '아래꼬리가 몸통의 2배 이상';
      name = trend === 'down' ? '망치형' : trend === 'up' ? '교수형' : '아래꼬리 긴 봉';
    } else if (longUpper) {
      kind = 'upper'; desc = '위꼬리가 몸통의 2배 이상';
      name = trend === 'down' ? '역망치형' : trend === 'up' ? '유성형' : '위꼬리 긴 봉';
    } else if (doji) {
      kind = 'doji'; name = '십자형'; desc = '몸통이 하루 폭의 10% 이하';
    } else if (bigBody) {
      kind = shape.bull ? 'bigUp' : 'bigDown';
      name = shape.bull ? '장대양봉' : '장대음봉'; desc = '하루 폭이 평소의 ' + (r / avgRange).toFixed(1) + '배';
    } else {
      kind = shape.bull ? 'up' : 'down';
      name = shape.bull ? '양봉' : '음봉'; desc = '하루 폭이 평소의 ' + (r / avgRange).toFixed(1) + '배';
    }

    // 3) 마감 위치(하루 범위 안 종가 자리)
    var cp = shape.closePos;
    var cpText = (forming ? '현재가 ' : '종가 ') + (cp >= 0.5 ? '고가 쪽 ' + Math.round((1 - cp) * 100) + '% 아래' : '저가 쪽 ' + Math.round(cp * 100) + '% 위');

    // 4) 거래량(장중은 경과 시간으로 환산)
    var elapsed = forming ? Math.max(0.15, sessionElapsed(opts.now)) : 1;
    var volRatio = avgVol && last.volume > 0 ? (last.volume / elapsed) / avgVol : null;
    var volText = volRatio == null ? '비교 불가' : '20일 평균의 ' + volRatio.toFixed(1) + '배' + (forming ? '(시간 환산)' : '');

    // 5) 체결강도: 오늘 봉일 때만(다른 날 봉에 오늘 체결강도를 섞지 않는다)
    var strength = isToday ? num(opts.strength) : null;
    var strengthText = !isToday ? '—' : strength == null ? '수신 대기'
      : strength.toFixed(1) + '% · ' + (strength >= 100 ? '매수 체결 많음' : '매도 체결 많음');

    return {
      ok: true,
      pattern: name,
      kind: kind,
      trend: trend,
      closePos: cp,
      forming: forming,
      isToday: isToday,
      date: last.date,
      candle: { open: last.open, high: last.high, low: last.low, close: last.close },
      prevClose: prev.close,
      volumeRatio: volRatio,
      strength: strength,
      reasons: [
        { label: '봉 모양', text: name + ' · ' + desc },
        { label: '마감 위치', text: cpText },
        { label: '거래량', text: volText },
        { label: '체결강도', text: strengthText },
        { label: '앞선 흐름', text: trendText }
      ]
    };
  }

  global.NineCandleFlow = { analyze: analyze, trendOf: trendOf, shapeOf: shapeOf, WICK_MULT: WICK_MULT };
})(typeof window !== 'undefined' ? window : globalThis);
