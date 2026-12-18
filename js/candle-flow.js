/**
 * 오늘 흐름(캔들 모양) 판정 - 2026-12-18 사용자 요청 "오늘 위로 갈지 아래로 갈지, 망치·역망치 같은 캔들 모양으로".
 *
 * 왜 새 파일인가: 브라우저 쪽에는 봉 모양(꼬리·몸통) 판정 코드가 없다. 서버 scripts/cloud-vm/pattern_detect.py에
 * 망치형 꼬리 배수(BOX_ENTRY_HAMMER_WICK_MULT = 2.0)가 있지만 Python 검색기 내부라 화면에서 쓸 수 없어,
 * 같은 꼬리 2배 기준을 쓰는 순수 함수만 둔다(요청·DOM·전역 상태 없음, node vm으로 시험 가능).
 *
 * 판정 순서(지표 해석 원칙: 모양·앞뒤 맥락이 먼저, 수치는 확인용):
 *   1) 앞선 흐름: 직전 5거래일 종가 변화를 평소 하루 변동폭(직전 20봉 고가-저가 평균)으로 나눠 하락·횡보·상승으로 본다.
 *      고정 %가 아니라 그 종목의 평소 움직임 크기로 잰다.
 *   2) 오늘 봉 모양: 몸통·위꼬리·아래꼬리 비율로 망치/교수형, 역망치/유성형, 십자형, 장대양봉/음봉, 보통 양봉/음봉.
 *      같은 모양도 앞선 흐름에 따라 뜻이 다르다(아래꼬리 긴 봉: 하락 뒤 망치형=반등 시도, 상승 뒤 교수형=고점 경계).
 *   3) 거래량: 장중이면 경과 시간으로 환산한 오늘 거래량 ÷ 직전 20일 평균. 많으면 모양 점수를 키우고 적으면 줄인다.
 *   4) 전일 종가 위/아래.
 *   5) 체결강도(오늘 값일 때만): S = 매수 체결량 ÷ 매도 체결량 × 100 이므로 매수 비중 p = S / (S + 100),
 *      순매수 비중 2p − 1 = (S − 100) / (S + 100) ∈ (−1, 1). S=100이면 0, S와 10000/S는 크기가 같고 부호만 반대(대칭).
 *      여기에 단일 항목 최대치(장대양봉 ±2)와 같은 가중 2를 곱해 체결강도 혼자서 봉 모양 한 개를 넘지 못하게 한다.
 *      예: 140% → +0.33, 200% → +0.67, 300% → +1.00, 50% → −0.67.
 *   합계 ≥ +1.5 위쪽 우위, ≤ −1.5 아래쪽 우위, 그 사이는 방향 미정. 장중 봉은 '형성 중'이며 마감 뒤에야 모양이 확정된다.
 * 매매 신호·성과 검증 결과가 아니다.
 */
(function (global) {
  'use strict';
  if (global.NineCandleFlow) return;

  var WICK_MULT = 2.0;           // 꼬리가 몸통의 2배 이상(서버 망치형 기준과 동일)
  var SESSION_MIN = 390;         // 09:00~15:30 정규장 분
  var STRENGTH_WEIGHT = 2;       // 체결강도 항 최대 크기 = 봉 모양 단일 항목 최대치(장대양봉 ±2)

  // 체결강도 S(%) → 순매수 비중 (S−100)/(S+100) × 가중. 결측·0 이하는 null.
  function strengthScore(s) {
    var v = num(s);
    if (v == null || v <= 0) return null;
    return STRENGTH_WEIGHT * (v - 100) / (v + 100);
  }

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
    var name, score, meaning, kind;
    if (longLower) {
      kind = 'lower';
      if (trend === 'down') { name = '망치형'; score = 2; meaning = '하락 뒤 아래꼬리: 저가 매수가 받쳐 반등 시도'; }
      else if (trend === 'up') { name = '교수형'; score = -1; meaning = '상승 뒤 아래꼬리: 장중 한때 크게 밀림, 고점 경계'; }
      else { name = '아래꼬리 긴 봉'; score = 1; meaning = '저가에서 매수 유입'; }
    } else if (longUpper) {
      kind = 'upper';
      if (trend === 'down') { name = '역망치형'; score = 1; meaning = '하락 뒤 위꼬리: 매수 시도가 나왔으나 밀림, 다음 봉 확인 필요'; }
      else if (trend === 'up') { name = '유성형'; score = -2; meaning = '상승 뒤 위꼬리: 고가에서 매도 물량'; }
      else { name = '위꼬리 긴 봉'; score = -1; meaning = '고가에서 매도 물량'; }
    } else if (doji) {
      kind = 'doji'; name = '십자형'; score = 0; meaning = '매수·매도 팽팽, 방향 미정';
      if (trend === 'up') { score = -0.5; meaning = '상승 뒤 십자형: 힘이 줄어듦'; }
      else if (trend === 'down') { score = 0.5; meaning = '하락 뒤 십자형: 매도 힘이 줄어듦'; }
    } else if (bigBody) {
      kind = shape.bull ? 'bigUp' : 'bigDown';
      name = shape.bull ? '장대양봉' : '장대음봉';
      score = shape.bull ? 2 : -2;
      meaning = shape.bull ? '평소보다 큰 폭으로 매수 우위' : '평소보다 큰 폭으로 매도 우위';
    } else {
      kind = shape.bull ? 'up' : 'down';
      name = shape.bull ? '양봉' : '음봉';
      score = shape.bull ? 1 : -1;
      meaning = shape.closePos >= 0.7 ? '고가 근처에서 거래' : shape.closePos <= 0.3 ? '저가 근처에서 거래' : '범위 가운데에서 거래';
      if (shape.closePos >= 0.7) score += 0.5; else if (shape.closePos <= 0.3) score -= 0.5;
    }

    // 3) 거래량(장중은 경과 시간으로 환산)
    var elapsed = forming ? Math.max(0.15, sessionElapsed(opts.now)) : 1;
    var volRatio = avgVol && last.volume > 0 ? (last.volume / elapsed) / avgVol : null;
    var volText = '비교 불가';
    var shapeScore = score;
    if (volRatio != null) {
      volText = '20일 평균의 ' + volRatio.toFixed(1) + '배' + (forming ? '(시간 환산)' : '');
      if (volRatio >= 1.5) shapeScore = score * 1.5;
      else if (volRatio <= 0.6) shapeScore = score * 0.5;
    }

    // 4) 전일 종가 대비
    var vsPrev = last.close > prev.close ? 0.5 : last.close < prev.close ? -0.5 : 0;
    // 5) 체결강도: 오늘 봉일 때만(다른 날 봉에 오늘 체결강도를 섞지 않는다)
    var strength = num(opts.strength);
    var sScore = isToday ? strengthScore(strength) : null;
    var strengthText = strength == null ? (isToday ? '수신 대기' : '—')
      : strength.toFixed(1) + '% · ' + (strength >= 100 ? '매수 우위' : '매도 우위')
        + (sScore == null ? ' · 오늘 봉 아님(점수 제외)' : ' · ' + (sScore >= 0 ? '+' : '') + sScore.toFixed(2) + '점');
    var total = Math.round((shapeScore + vsPrev + (sScore || 0)) * 10) / 10;
    var verdict = total >= 1.5 ? 'up' : total <= -1.5 ? 'down' : 'flat';

    return {
      ok: true,
      verdict: verdict,
      label: { up: '위쪽 우위', down: '아래쪽 우위', flat: '방향 미정' }[verdict],
      score: total,
      pattern: name,
      kind: kind,
      meaning: meaning,
      trend: trend,
      forming: forming,
      isToday: isToday,
      date: last.date,
      candle: { open: last.open, high: last.high, low: last.low, close: last.close },
      prevClose: prev.close,
      volumeRatio: volRatio,
      reasons: [
        { label: '봉 모양', text: name + ' · ' + meaning, score: score },
        { label: '앞선 흐름', text: trendText },
        { label: '거래량', text: volText + (volRatio == null ? '' : volRatio >= 1.5 ? ' · 모양 신뢰↑' : volRatio <= 0.6 ? ' · 모양 신뢰↓' : '') },
        { label: '체결강도', text: strengthText, score: sScore || 0 },
        { label: '전일 종가', text: vsPrev > 0 ? '전일 종가 위' : vsPrev < 0 ? '전일 종가 아래' : '전일 종가와 같음', score: vsPrev }
      ]
    };
  }

  global.NineCandleFlow = { analyze: analyze, shapeOf: shapeOf, strengthScore: strengthScore, WICK_MULT: WICK_MULT, STRENGTH_WEIGHT: STRENGTH_WEIGHT };
})(typeof window !== 'undefined' ? window : globalThis);
