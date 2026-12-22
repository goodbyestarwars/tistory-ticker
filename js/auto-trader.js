/* 자동매매(소유자 전용) 운영센터 - 사이트 서버(VM)의 제어 API(/autotrader/*)만 읽는다. 로컬 PC·접속 토큰은 쓰지 않는다.
 *
 * 인증은 서버가 /auth/google/me 와 같은 세션으로 판정한다(관리자 Google 계정만). 이 화면의 로그인 확인은 표시용일 뿐이다.
 * 현재 조작은 [시작]=수동 중지 해제·타이머 재등록·14시 전 Runner 실행, [중지]=영구 주문 차단(MANUAL_STOP)·Runner 정지·타이머 비활성 시도. 보유 종목 [매도]·PENDING [기록 삭제] 버튼은 에이전트가 capability(manual-sell-v1·position-drop-v1)를 올리기 전에는 비활성이며, 클릭 시 확인 모달을 거친다.
 * 값은 VM 에이전트가 올린 것만 쓴다. 오래됐거나 읽지 못한 값은 '미수신'으로 두며 0·정상으로 바꾸지 않는다.
 *
 * 아래쪽 보유·주문·분석 표시 함수(holdingsHtml, ordersHtml 등)는 로컬 봇 연결을 걷어낸 뒤 데이터 원본이 없어 호출되지 않는다.
 * 테스트가 직접 쓰는 순수 표시 함수라 남겨 두었고, VM이 해당 데이터를 제공하면 다시 연결한다.
 */
(function (global) {
  'use strict';
  function skipReasonKo(reason) {
    var labels = {
      SLOTS_FULL: '동시 보유 가능 종목 수가 가득 차 신규 매수하지 않음',
      '9PAY_BUDGET_OR_SLOTS_FULL': '9Pay 매수 예산 또는 보유 가능 종목 수 한도에 도달',
      BUDGET_EXCEEDED: '매수 예산 한도 초과', MARKET_BUY_BLOCK: '시장 위험·지표 미확인으로 신규 매수 차단', HOLD_BUY: '오늘 신규 매수 보류', MANUAL_STOP: '사용자 중지 상태'
    };
    return labels[reason] || '상세 사유 해석 미등록 (기록 코드: ' + String(reason || '미제공') + ')';
  }


  var ROOT_ID = 'auto-trader';
  var VM = 'https://goodbyestar.cloud';
  var REFRESH_MS = 15000;
  var ANALYSIS_TTL_MS = 120000;
  var timer = null;
  var root = null;
  var typeFilter = '';
  var anaCache = {};
  var activityOpen = { orders: false, candidates: false };   // 접힘 상태는 갱신(다시 그리기)에도 유지한다

  function esc(value) { return global.NineUI.escapeHtml(value); }
  function fmtPrice(v) { return v == null || v === 0 ? '-' : Number(v).toLocaleString('ko-KR', { maximumFractionDigits: 0 }); }
  function fmtWon(v) { return global.NineUI.number(v, { round: true }); }
  function signed(v) { return v == null ? '-' : (v > 0 ? '+' : v < 0 ? '-' : '') + Math.abs(Math.round(v)).toLocaleString('ko-KR'); }
  function pct(v) { return global.NineUI.signedPercent(v); }
  function tone(v) { return v > 0 ? 'at-up' : v < 0 ? 'at-down' : ''; }
  function hhmm(ts) { return ts ? String(ts).slice(11, 19) : '-'; }

  function scheduleTime(value) {
    if (!value) return '-';
    var date = new Date(value);
    return isNaN(date.getTime()) ? String(value) : date.toLocaleString('sv-SE', { timeZone: 'Asia/Seoul' }).slice(0, 16);
  }


  var TYPE_LABEL = { SIGNAL: '신호', SELL_SENT: '매도 전송', POSITION_CLOSED: '보유 종료', SKIP: '건너뜀',
    ERROR: '오류', CRITICAL: '긴급', START: '시작', STOP: '정지', RESUME: '재개', WATCH_ADD: '감시 추가', WATCH_REMOVE: '감시 해제',
    WATCH_CONFIRM: '규칙 확인', ANALYSIS_ADD: '분석 전용 등록', ANALYSIS_REMOVE: '분석 전용 해제' };
  var REASON_LABEL = { STOP: '손절', TP_CAP: '익절(상한)', TP_FLOOR: '익절(하한 이탈)', BUY: '매수', SELL: '매도' };
  // 체결 여부는 이 화면이 확인할 수 없다 - 접수·전송까지만 말하고 완료 표현은 쓰지 않는다.
  var ORDER_STATUS = { FILLED: '체결 확인(키움 일지)', DRY: '기록만(주문 안 보냄)', SENT: '전송됨 · 체결 확인 전', ACK: '접수됨 · 체결 확인 전',
    UNKNOWN: '전송 시도 · 응답 확인 필요', ERROR: '실패·거부' };
  var KIND_LABEL = { manual: '기존 수동 보유', engine: '엔진 보유', mixed: '엔진 + 기존 보유' };
  var ENGINE_STATES = { DISABLED_OR_UNCERTAIN: '승인·주문 확인 필요', INSUFFICIENT_STARTING_CASH: '입금 확인 필요',
    BUY_FILL_UNCONFIRMED: '매수 체결 확인 필요', SELL_FILL_UNCONFIRMED: '매도 체결 확인 필요',
    FOREIGN_HOLDINGS: '기존 보유 종목 때문에 멈춤', PENDING_ORDERS: '미체결 주문 대기',
    NO_ENTRY: '진입 조건 없음', NO_CANDIDATE: '적합한 후보 없음', BUY_SENT: '매수 주문 전송',
    STOP_3: '손절 주문 전송', STOP_EMERGENCY: '비상 손절 주문 전송', TRAIL_2_5: '추적 청산(익절) 주문 전송',
    LEADER_STOP_10: '주도주 칸 손절 주문 전송', LEADER_MA60: '주도주 칸 매도 주문 전송', LEADER_MAX_HOLD: '주도주 칸 기간 만료 매도 전송',
    LEADER_SW_STOP_3: '주도주 칸 손절 주문 전송', LEADER_SW_TRAIL: '주도주 칸 추적 매도 주문 전송', LEADER_SW_TAKE_30: '주도주 칸 익절 주문 전송', LEADER_SW_MAX_HOLD: '주도주 칸 기간 만료 매도 전송',
    LEADER_NO_ENTRY: '주도주 칸 진입 없음',
    SIDE_STOP_10: '옆배열 돌파 손절 주문 전송', SIDE_TAKE_15: '옆배열 돌파 익절 주문 전송', SIDE_MAX_HOLD: '옆배열 돌파 기간 만료 매도 전송',
    SIDE_NO_ENTRY: '옆배열 돌파 칸 진입 없음',
    SWING_STOP_10: '스윙 손절 주문 전송', SWING_MA60: '스윙 매도 주문 전송', SWING_MAX_HOLD: '스윙 기간 만료 매도 전송',
    PRICE_UNAVAILABLE: '현재가 확인 불가', CLOSED_OR_STOPPED: '장 시간 밖 또는 정지',
    EXCLUSION_UNCONFIRMED: '제외 목록 확인 실패 - 주문 중지' };

  /* ───────────── 분석 전용 종목 판단(순수 함수 - 테스트 대상) ─────────────
   * 고정 손절·익절 대신 현재가·이동평균·지지/저항·거래량·외국인/기관 수급을 점수화한다. 자동 주문과는 연결되지 않는다.
   * 입력이 없거나 오래되면 점수를 매기지 않고 "판단 불가"로 둔다.
   */
  function daysBetween(a, b) {
    var pa = String(a).slice(0, 10).split('-'), pb = String(b).slice(0, 10).split('-');
    if (pa.length < 3 || pb.length < 3) return null;
    return Math.round((Date.UTC(+pb[0], +pb[1] - 1, +pb[2]) - Date.UTC(+pa[0], +pa[1] - 1, +pa[2])) / 86400000);
  }
  function lastOf(arr) { return arr && arr.length ? arr[arr.length - 1] : null; }
  function mean(list) { return list.length ? list.reduce(function (s, v) { return s + v; }, 0) / list.length : null; }

  function analyze(inp) {
    var daily = inp.daily || [];
    var lastBar = lastOf(daily);
    var asOf = { price: inp.priceAt || '-', priceBasis: inp.marketOpen ? '장중 현재가' : '장 시작 전·마감 후(직전 종가 기준)',
      daily: lastBar ? lastBar.date : '-', flow: (inp.flow && inp.flow.as_of) || '-' };
    function unknown(why) {
      return { state: 'UNKNOWN', label: '판단 불가', tone: 'is-unknown', points: null, reasons: [{ k: 'warn', t: why }], levels: {}, asOf: asOf };
    }
    var p = Number(inp.price);
    if (!(p > 0)) return unknown('현재가를 확인하지 못했습니다.');
    if (!inp.priceFresh) return unknown('현재가가 오래됐거나 잔고 조회가 정상이 아닙니다(' + (inp.priceNote || '조회 상태 확인 필요') + ').');
    if (daily.length < 60 || !lastBar) return unknown('일봉 데이터가 부족합니다.');
    var gap = daysBetween(lastBar.date, inp.today);
    if (gap == null || gap > 5) return unknown('일봉 데이터가 오래됐습니다(마지막 ' + lastBar.date + ').');
    var ma = inp.ma || {};
    var ma20 = lastOf(ma.ma20), ma60 = lastOf(ma.ma60);
    if (!(ma20 > 0) || !(ma60 > 0)) return unknown('이동평균 데이터를 계산하지 못했습니다.');

    var points = 0, reasons = [];
    function add(pt, kind, text) { points += pt; reasons.push({ k: kind, t: text }); }

    // 1) 추세: 20일선·60일선 대비 위치
    var belowMa20 = p < ma20, belowMa60 = p < ma60;
    if (belowMa20) add(1, 'warn', '현재가 ' + fmtPrice(p) + '원이 20일선(' + fmtPrice(ma20) + '원) 아래입니다.');
    else reasons.push({ k: 'ok', t: '현재가가 20일선(' + fmtPrice(ma20) + '원) 위에 있습니다.' });
    if (belowMa60) add(1, 'warn', '60일선(' + fmtPrice(ma60) + '원)도 아래입니다.');

    // 2) 지지·저항
    var support = (inp.levels && inp.levels.support) || [], resistance = (inp.levels && inp.levels.resistance) || [];
    var below = support.filter(function (v) { return v <= p; });
    var nearestSupport = below.length ? Math.max.apply(null, below) : null;
    var supportBroken = false;
    if (support.length && nearestSupport == null) {
      var lowest = Math.min.apply(null, support);
      if (p < lowest * 0.995) { supportBroken = true; add(2, 'warn', '주요 지지선 ' + fmtPrice(lowest) + '원 아래로 내려왔습니다.'); }
    } else if (nearestSupport != null) {
      var room = (p - nearestSupport) / nearestSupport * 100;
      if (room <= 1.5) add(1, 'warn', '지지선 ' + fmtPrice(nearestSupport) + '원 바로 위입니다(여유 ' + room.toFixed(1) + '%).');
      else reasons.push({ k: 'ok', t: '지지선 ' + fmtPrice(nearestSupport) + '원 위(여유 ' + room.toFixed(1) + '%).' });
    }
    var above = resistance.filter(function (v) { return v > p; });
    var nearestRes = above.length ? Math.min.apply(null, above) : null;
    if (nearestRes != null) reasons.push({ k: 'info', t: '가까운 저항선 ' + fmtPrice(nearestRes) + '원(' + ((nearestRes - p) / p * 100).toFixed(1) + '% 위).' });

    // 3) 거래량: 마감된 마지막 봉이 하락일이면서 20일 평균의 1.5배 이상이면 경계
    var idx = daily.length - 1;
    if (daily[idx].date === String(inp.today).slice(0, 10) && inp.marketOpen) idx -= 1;
    if (idx >= 21) {
      var avgVol = mean(daily.slice(idx - 20, idx).map(function (b) { return Number(b.volume) || 0; }));
      var bar = daily[idx], prev = daily[idx - 1];
      if (avgVol > 0 && bar.volume > 0) {
        var ratio = bar.volume / avgVol;
        if (ratio >= 1.5 && bar.close < prev.close) add(1, 'warn', bar.date + ' 하락일 거래량이 20일 평균의 ' + ratio.toFixed(1) + '배입니다.');
        else reasons.push({ k: 'info', t: bar.date + ' 거래량 20일 평균의 ' + ratio.toFixed(1) + '배.' });
      }
    }

    // 4) 수급(외국인·기관): 확정 일별 데이터라 기준일이 오래되면 쓰지 않는다
    var flow = inp.flow, flowGap = flow && flow.as_of ? daysBetween(flow.as_of, inp.today) : null;
    var r5 = flow && flow.rolling && flow.rolling['5d'], r20 = flow && flow.rolling && flow.rolling['20d'];
    if (!r5 || flowGap == null || flowGap > 5) {
      reasons.push({ k: 'info', t: '외국인·기관 수급 데이터를 확인하지 못해 수급은 판단에서 뺐습니다.' });
    } else {
      if (r5.foreign < 0 && r5.inst < 0) add(1, 'warn', '최근 5거래일 외국인·기관이 모두 순매도입니다.');
      else reasons.push({ k: 'info', t: '최근 5거래일 외국인 ' + signed(r5.foreign) + '주 · 기관 ' + signed(r5.inst) + '주 순매수.' });
      if (r20 && r20.foreign < 0 && r20.inst < 0) add(1, 'warn', '최근 20거래일에도 외국인·기관이 모두 순매도입니다.');
    }

    var state = (points >= 4 || (supportBroken && belowMa20)) ? 'REVIEW' : points >= 2 ? 'CAUTION' : 'KEEP';
    var label = { KEEP: '보유 유지', CAUTION: '매도 주의', REVIEW: '매도 검토' }[state];
    var avg = Number(inp.avg);
    if (avg > 0) reasons.push({ k: 'info', t: '매입가 ' + fmtPrice(avg) + '원 대비 ' + pct((p / avg - 1) * 100) + '(비용 제외). 고정 손절·익절 기준은 적용하지 않습니다.' });
    return {
      state: state, label: label, tone: { KEEP: 'is-keep', CAUTION: 'is-caution', REVIEW: 'is-review' }[state], points: points, reasons: reasons,
      levels: { support: nearestSupport, resistance: nearestRes, ma20: ma20, ma60: ma60 }, asOf: asOf
    };
  }

  /* ───────────── 화면 ───────────── */
  function balanceChip(b) {
    var map = { OK: ['정상', ''], STALE: ['오래됨', ' is-wait'], FAILED: ['조회 실패', ' is-off'], NOT_YET: ['조회 전', ' is-wait'] };
    var m = map[b && b.state] || map.NOT_YET;
    return '<span class="at-st"><i class="at-dot' + m[1] + '"></i>계좌 조회 <b>' + m[0] + '</b>'
      + (b && b.last_ok ? ' <small>마지막 정상 ' + esc(hhmm(b.last_ok)) + '</small>' : '') + '</span>';
  }

  function liveState(s) {
    var engineRunning = !!s.live_active;
    var armed = !!s.live_scheduled;
    var orders = engineRunning ? '활성' : armed ? '예약됨(08:55 시작 설정)' : '불가(승인·설정 전)';
    return { engine: engineRunning ? '실행 중' : '중지·신호 없음', orders: orders, orderTone: engineRunning ? ' is-live' : armed ? '' : ' is-paper' };
  }

  function topbarHtml(s, balance) {
    var running = !s.stopped;
    var live = liveState(s);
    return '<div class="at-top"><span class="at-brand">자동매매 운영센터</span>'
      + '<span class="at-st"><i class="at-dot"></i>로컬 연결 <b>정상</b></span>'
      + balanceChip(balance)
      + '<span class="at-st"><i class="at-dot' + (s.live_active ? '' : ' is-wait') + '"></i>엔진 <b>' + live.engine + '</b></span>'
      + '<span class="at-chip2' + live.orderTone + '">실주문 ' + live.orders + '</span>'
      + '<span class="at-st"><i class="at-dot' + (running ? '' : ' is-off') + '"></i>감시 봇 <b>' + (running ? '실행 중' : '정지됨') + '</b> <small>매도 기록 전용</small></span>'
      + '<span class="at-st at-hide-m">최종 동기화 <b>' + esc(hhmm(s.last_poll)) + '</b> · ' + (s.market_open ? '장 시간' : '장 시간 아님') + '</span>'
      + '<span class="at-sp"></span>'
      + '<button type="button" class="at-btn ' + (running ? 'is-stop' : 'is-go') + '" data-toggle>' + (running ? '감시 정지' : '감시 재개') + '</button></div>'
      + (s.last_error ? '<p class="at-error">최근 오류: ' + esc(s.last_error) + '</p>' : '');
  }

  function isToday(o, today) { return String(o.ts || '').slice(0, 10) === today; }

  function kpiHtml(s, holdings, orders, balance) {
    var ok = balance && (balance.state === 'OK' || balance.state === 'STALE');
    var known = balance && balance.state !== 'NOT_YET' && balance.last_ok;
    var value = 0, cost = 0, kinds = { manual: 0, engine: 0, mixed: 0 };
    holdings.forEach(function (h) { value += (h.price || 0) * (h.qty || 0); cost += (h.avg || 0) * (h.qty || 0); kinds[h.kind] = (kinds[h.kind] || 0) + 1; });
    var pnl = value - cost, rate = cost > 0 ? pnl / cost * 100 : null;
    var today = String(s.now || '').slice(0, 10);
    var real = orders.filter(function (o) { return o.status !== 'DRY' && isToday(o, today); });
    function side(o) { return o.reason === 'BUY' ? 'BUY' : 'SELL'; }
    var buys = real.filter(function (o) { return side(o) === 'BUY'; }).length;
    var sells = real.filter(function (o) { return side(o) === 'SELL'; }).length;
    var unconfirmed = real.filter(function (o) { return o.status === 'SENT' || o.status === 'ACK' || o.status === 'UNKNOWN'; }).length;
    function cell(label, val, sub, cls) { return '<div><small>' + label + '</small><b' + (cls ? ' class="' + cls + '"' : '') + '>' + val + '</b><i>' + (sub || '') + '</i></div>'; }
    var unavailable = !known ? (balance && balance.state === 'FAILED' ? '확인 불가' : '조회 전') : null;
    return '<section class="at-kpi">'
      + cell('총 평가금액', unavailable || fmtWon(value), unavailable ? '잔고 ' + (balance && balance.state === 'FAILED' ? '조회 실패' : '조회 전') : 'KRW · ' + (s.market_open ? '장중' : '직전 종가 기준') + (balance.state === 'STALE' ? ' · 오래됨' : ''))
      + cell('평가손익(비용 제외)', unavailable || signed(pnl), unavailable ? '' : pct(rate), unavailable ? '' : tone(pnl))
      + cell('보유 종목', unavailable || holdings.length + '개', unavailable ? '' : '기존 ' + kinds.manual + ' · 엔진 ' + kinds.engine + ' · 혼합 ' + kinds.mixed)
      + cell('오늘 매수 주문', buys + '건', '전송·접수 기준')
      + cell('오늘 매도 주문', sells + ' / ' + s.max_sells_per_day, '일 한도(로컬 봇)')
      + cell('체결 확인 전', unconfirmed + '건', '체결 여부는 키움에서 확인')
      + '</section>';
  }

  function badge(text, cls) { return '<span class="at-badge2 ' + (cls || '') + '">' + esc(text) + '</span>'; }

  function sellWatchCell(h, cfg) {
    var code = esc(h.code), name = esc(h.name || '');
    var out = [];
    if (h.kind !== 'manual') out.push(badge(h.engine_excluded === true ? '엔진 장부 ' + h.engine_qty + '주 · 엔진 제외' : '엔진 관리 ' + h.engine_qty + '주', 'is-engine'));
    if (h.sell_watch === 'analysis') {
      out.push(badge(h.kind === 'manual' ? '분석 전용 · 자동 매도 없음' : '분석 전용(이 화면·로컬 봇 기준)', 'is-analysis'));
      if (h.engine_excluded === true) out.push(badge('엔진 제외 확인됨', 'is-ok'), '<small class="at-mute">엔진 장부의 매수 기록은 보존되고, PC 엔진은 이 종목을 자동매수·자동매도하지 않습니다.</small>');
      else if (h.engine_excluded === null) out.push('<small class="at-warn-text">엔진 제외 목록을 읽지 못했습니다(확인 불가). 엔진 제외 여부를 직접 확인하세요.</small>');
      else if (h.kind !== 'manual') out.push('<small class="at-warn-text">PC 엔진 장부에 엔진 보유로 등록돼 있고 엔진 제외 목록에는 없습니다. 엔진이 가동되면 엔진의 고정 규칙(손절·익절)으로 매도 주문이 나갈 수 있습니다.</small>');
      out.push('<button type="button" class="at-mini" data-act="analysis-remove" data-code="' + code + '">분석 해제</button>');
    } else if (h.sell_watch === 'rule_confirmed') {
      out.push(badge('규칙 확인됨', 'is-ok'));
      out.push('<small class="at-mute">손절 -' + cfg.stop_loss_pct + '% · 익절 +' + cfg.take_profit_cap_pct + '% · 로컬 봇 실주문 비활성(기록만)</small>');
      out.push('<button type="button" class="at-mini" data-act="unwatch" data-code="' + code + '">감시 해제</button>');
    } else if (h.sell_watch === 'rule_unconfirmed') {
      out.push(badge('규칙 미확인 · 주문 미적용', 'is-wait'));
      if (h.rule_beyond) out.push('<small class="at-warn-text">등록 시점에 이미 기준을 넘은 상태입니다. 확인 전에는 판단·주문에 쓰이지 않습니다.</small>');
      out.push('<button type="button" class="at-mini" data-act="confirm" data-code="' + code + '" data-name="' + name + '" data-beyond="' + (h.rule_beyond ? '1' : '') + '">규칙 확인</button>');
      out.push('<button type="button" class="at-mini" data-act="unwatch" data-code="' + code + '">감시 해제</button>');
    } else {
      out.push('<span class="at-mute">매도 관리 없음</span>');
      out.push('<button type="button" class="at-mini" data-act="analysis-add" data-code="' + code + '" data-name="' + name + '">분석 전용 등록</button>');
      out.push('<button type="button" class="at-mini" data-act="watch-add" data-code="' + code + '" data-name="' + name + '">손절·익절 감시 등록</button>');
    }
    return '<div class="at-stack">' + out.join('') + '</div>';
  }

  function holdingsHtml(list, balance, cfg) {
    var state = balance && balance.state;
    if (state === 'NOT_YET') return '<p class="at-empty">잔고 <b>조회 전</b>입니다. 보유 종목이 없다는 뜻이 아닙니다. 로컬 봇이 첫 조회를 마치면 표시됩니다.</p>';
    if (state === 'FAILED' && !balance.last_ok) return '<p class="at-empty is-bad">잔고 <b>확인 불가</b>: ' + esc(balance.error || '조회 실패') + '. 보유 종목 수를 알 수 없습니다(0개가 아닙니다).</p>';
    var banner = '';
    if (state === 'FAILED') banner = '<p class="at-banner is-bad">최근 조회 실패(' + esc(balance.error || '') + '). 아래는 <b>마지막 정상 조회 ' + esc(balance.last_ok) + '</b> 기준입니다.</p>';
    else if (state === 'STALE') banner = '<p class="at-banner is-wait">잔고가 오래됐습니다(마지막 정상 ' + esc(balance.last_ok) + '). 최신 상태가 아닐 수 있습니다.</p>';
    if (!list.length) return banner + '<p class="at-empty">보유 종목 <b>0개</b>입니다(잔고 조회 정상, ' + esc(hhmm(balance.last_ok)) + ').</p>';
    return banner + '<div class="at-table-wrap"><table class="at-table at-hold"><thead><tr><th>종목</th><th>구분</th><th class="n">잔고</th><th class="n">주문 가능</th>'
      + '<th class="n">묶임</th><th class="n">매입가</th><th class="n">현재가</th><th class="n">평가 손익률</th><th>매도 관리</th></tr></thead><tbody>'
      + list.map(function (h) {
        var flags = [];
        if (h.pending_order) flags.push(badge('주문 진행 중 · 체결 확인 전', 'is-wait'));
        if (h.qty_mismatch) flags.push(badge('엔진 수량 불일치', 'is-bad'));
        return '<tr><td><b>' + esc(h.name || '') + '</b> <code>' + esc(h.code) + '</code></td>'
          + '<td>' + badge(KIND_LABEL[h.kind] || h.kind, 'is-' + h.kind) + (h.kind === 'mixed' ? '<small class="at-mute">엔진 ' + h.engine_qty + ' · 기존 ' + h.manual_qty + '주</small>' : '') + flags.join('') + '</td>'
          + '<td class="n">' + esc(h.qty) + '</td><td class="n">' + esc(h.sellable) + '</td>'
          + '<td class="n">' + (h.locked_qty ? '<span class="at-warn-text">' + h.locked_qty + '</span>' : '0') + '</td>'
          + '<td class="n">' + fmtPrice(h.avg) + '</td><td class="n">' + fmtPrice(h.price) + '</td>'
          + '<td class="n ' + tone(h.gain) + '">' + pct(h.gain) + '</td><td>' + sellWatchCell(h, cfg) + '</td></tr>';
      }).join('') + '</tbody></table></div>'
      + '<p class="at-note">잔고 = 보유 수량, 주문 가능 = 지금 매도 주문을 낼 수 있는 수량, 묶임 = 미체결 등으로 묶인 수량입니다. 장전·마감 후 현재가는 직전 종가입니다.</p>';
  }

  function analysisHtml(state) {
    var codes = state.analysis;
    if (!codes.length) return '';
    var cards = codes.map(function (a) {
      var h = state.holdings.filter(function (x) { return x.code === a.code; })[0];
      var res = state.analysisResult[a.code];
      var head = '<div class="at-ana-head"><b>' + esc(a.name || (h && h.name) || a.code) + '</b> <code>' + esc(a.code) + '</code>'
        + (h ? ' <span class="at-mute">' + esc(h.qty) + '주 · 매입가 ' + fmtPrice(h.avg) + '원</span>' : '') + '</div>';
      if (!h) return '<div class="at-ana">' + head + '<p class="at-empty">현재 잔고에 없는 종목입니다(분석 전용 등록만 유지).</p></div>';
      if (!res) return '<div class="at-ana">' + head + '<p class="at-empty">분석 데이터를 불러오는 중입니다…</p></div>';
      var lv = res.levels || {};
      var levels = [['지지', lv.support], ['저항', lv.resistance], ['20일선', lv.ma20], ['60일선', lv.ma60]].filter(function (x) { return x[1]; })
        .map(function (x) { return '<span><small>' + x[0] + '</small><b>' + fmtPrice(x[1]) + '</b></span>'; }).join('');
      return '<div class="at-ana">' + head
        + '<div class="at-ana-state"><span class="at-verdict2 ' + res.tone + '">' + esc(res.label) + '</span>'
        + '<span class="at-mute">가격 ' + esc(res.asOf.price) + ' (' + esc(res.asOf.priceBasis) + ') · 일봉 ' + esc(res.asOf.daily) + ' · 수급 ' + esc(res.asOf.flow) + '</span></div>'
        + (levels ? '<div class="at-levels">' + levels + '</div>' : '')
        + '<ul class="at-why">' + res.reasons.map(function (r) { return '<li class="is-' + r.k + '">' + esc(r.t) + '</li>'; }).join('') + '</ul></div>';
    }).join('');
    return '<section class="at-box"><div class="at-hd"><h3>분석 전용 보유 종목</h3><span>보유 유지 · 매도 주의 · 매도 검토 · 자동 주문 없음</span></div>'
      + '<p class="at-note at-note-top">고정 손절·익절 규칙을 적용하지 않고 현재가·이동평균·지지/저항·거래량·외국인/기관 수급으로 상태만 보여 줍니다. 매도는 자동으로 실행되지 않으며 직접 확인한 뒤 증권사에서 진행합니다. 데이터가 없거나 오래되면 판단 불가로 표시합니다.</p>'
      + cards + '</section>';
  }

  // 분석 전용으로 둔 종목이 PC 엔진 장부(live_orders.db)에도 엔진 보유로 있으면, 엔진의 고정 규칙이 별도로 적용될 수 있다(엔진은 이 화면과 무관).
  function engineConflictHtml(d) {
    var hit = d.holdings.filter(function (h) { return h.sell_watch === 'analysis' && h.kind !== 'manual' && h.engine_excluded !== true; });
    if (!hit.length) return '';
    var armed = d.status.live_active || d.status.live_scheduled;
    return '<p class="at-banner is-bad"><b>확인 필요:</b> ' + hit.map(function (h) { return esc(h.name || h.code); }).join(', ')
      + '은(는) 분석 전용이지만 PC 실계좌 엔진 장부에 엔진 보유 ' + hit.map(function (h) { return h.engine_qty + '주'; }).join(', ') + '로 등록돼 있습니다. '
      + (armed ? '오늘 실주문이 시작 설정되어 있어 엔진이 가동되면 엔진 규칙(손절·익절)으로 매도 주문을 낼 수 있습니다. ' : '엔진이 가동되면 엔진 규칙으로 매도 주문을 낼 수 있습니다. ')
      + '이 화면은 엔진 설정을 바꾸지 않습니다. 엔진 장부 처리는 직접 결정해야 합니다.</p>';
  }

  function policyHtml(s, holdings) {
    var pol = s.live_policy, live = s.live_engine, rows = [];
    function row(k, v) { rows.push('<div class="at-row"><span>' + k + '</span><b>' + v + '</b></div>'); }
    if (pol) {
      row('운용 예산', fmtWon(pol.budget) + '원 · 최대 ' + pol.max_stocks + '종목 · 종목당 최대 ' + fmtWon(pol.per_stock) + '원');
      row('현금 예비금', fmtWon(pol.reserve) + '원 유지');
      row('매매 비용 가정', pol.cost_pct + '% (순손익 계산용)');
      row('청산 규칙', pol.exit ? '매입가 대비 -' + pol.exit.stop_pct + '% 손절(연속 ' + pol.exit.confirm_checks + '회 확인) · -' + pol.exit.emergency_stop_pct + '% 비상 즉시 손절 · 고점이 +' + pol.exit.trail_arm_pct + '% 이상이면 고점 대비 -' + pol.exit.trail_pct + '% 이탈 시 추적 매도(고정 익절 없음, 비용 제외)' : '확인 불가(엔진 규칙 대조 실패 - 표시 안 함)');
    }
    var manual = holdings.filter(function (h) { return h.kind !== 'engine'; }).length;
    var note = pol ? '<p class="at-note">값 출처: PC 엔진 <code>live_engine.py</code>(읽기 전용). 이 화면의 문구를 고정값으로 쓰지 않습니다.</p>'
      : '<p class="at-note is-bad">PC 엔진 정책 값을 읽지 못했습니다(엔진 파일 없음 또는 확인 불가). 예산·종목 수·손절/익절 값은 <b>현재 설정으로 표시하지 않습니다</b>.</p>';
    var engineLine = live ? (ENGINE_STATES[live.state] || '점검 중') + ' · 확인 ' + esc(hhmm(live.checked_at && String(live.checked_at).replace('T', ' ')))
      + (live.candidate_count != null ? ' · 후보 ' + live.candidate_count + '개' : '')
      : '엔진 상태 신호 없음(90초 안 갱신 없음 - 중지됐거나 장 시간 밖)';
    var warn = manual ? '<p class="at-note is-wait">기존 수동 보유 ' + manual + '종목이 있습니다. PC 엔진 코드상 이런 보유가 있으면 신규 매수 전에 <code>FOREIGN_HOLDINGS</code>로 멈추고, 엔진은 직접 산 종목만 매도합니다(기존 보유는 건드리지 않음).</p>' : '';
    return '<section class="at-box"><div class="at-hd"><h3>오늘의 매매 규칙</h3><span>신규 후보 상태 포함</span></div>' + rows.join('') + note
      + '<div class="at-row"><span>엔진 상태</span><b>' + engineLine + '</b></div>'
      + '<div class="at-row"><span>엔진 제외 종목</span><b>' + (s.engine_excluded == null ? '확인 불가' : s.engine_excluded.length ? esc(s.engine_excluded.join(', ')) + ' (자동매수·매도 없음)' : '없음') + '</b></div>'
      + '<div class="at-row"><span>실주문</span><b>' + esc(liveState(s).orders) + '</b></div>'
      + '<div class="at-row"><span>로컬 감시 봇 매도</span><b>기록 전용(주문 없음)</b></div>' + warn + '</section>';
  }

  function watchHtml(watch) {
    var rows = watch.length ? '<div class="at-chips">' + watch.map(function (w) {
      return '<span class="at-chip">' + esc(w.name || '') + ' <code>' + esc(w.code) + '</code> ' + (w.confirmed ? '<small>확인됨</small>' : '<small class="at-warn-text">미확인</small>')
        + '<button type="button" data-unwatch="' + esc(w.code) + '" aria-label="' + esc(w.code) + ' 감시 해제">×</button></span>';
    }).join('') + '</div>' : '<p class="at-empty">손절·익절 감시 종목이 없습니다.</p>';
    return '<section class="at-box"><div class="at-hd"><h3>손절·익절 감시 등록</h3><span>등록만으로는 주문에 쓰이지 않음 · 규칙 확인 필요</span></div>' + rows
      + '<form class="at-token at-add" data-watch-form><input type="text" inputmode="numeric" maxlength="6" placeholder="종목코드 6자리" aria-label="종목코드" data-watch-code>'
      + '<input type="text" maxlength="20" placeholder="종목명(선택)" aria-label="종목명" data-watch-name><button type="submit">추가</button></form>'
      + '<p class="at-note">등록한 종목은 "규칙 미확인" 상태로 시작합니다. 보유 목록에서 규칙을 확인해도 로컬 봇의 실주문은 비활성이라 주문은 나가지 않습니다.</p></section>';
  }

  // 종목명: 서버가 준 name → 보유·감시 목록 → 사이트 종목 사전(data/krx_map.js, 없으면 한 번만 불러와 다시 그린다) 순서로 찾는다.
  var krxByCode = null, krxLoading = false, krxRetryAt = 0;
  function loadKrxMap() {
    if (global.KRX_MAP || krxLoading || Date.now() < krxRetryAt) return;
    krxLoading = true;
    var sc = document.createElement('script');
    sc.src = 'https://goodbyestarwars.github.io/tistory-ticker/data/krx_map.js';
    sc.onload = function () {
      krxLoading = false;
      krxByCode = null;
      // The control page reuses the same static dictionary as the legacy order table.
      // Re-render the already received activity; do not request the VM or touch orders.
      if (global.KRX_MAP && lastControl && root && !busy) {
        var active = document.activeElement;
        var targetForm = active && active.closest('[data-target-form]');
        if (targetForm) updateTargetSymbols(targetForm);
        else renderControl(lastControl);
      }
    };
    sc.onerror = function () { krxLoading = false; krxRetryAt = Date.now() + 60000; };
    document.head.appendChild(sc);
  }
  function krxName(code) {
    if (!global.KRX_MAP) return '';
    if (!krxByCode) { krxByCode = {}; Object.keys(global.KRX_MAP).forEach(function (n) { krxByCode[global.KRX_MAP[n]] = n; }); }
    return krxByCode[code] || '';
  }
  function orderNames(d) {
    var m = {};
    (d.holdings || []).concat(d.watch || []).forEach(function (h) { if (h && h.code && h.name) m[h.code] = h.name; });
    return m;
  }
  // 매수 가격 = 주문 접수가(지정가), 매도 가격 = 시장가라 체결가가 없어 전송 시점 판정가(새 엔진) 또는 1분봉 종가 추정(예전 주문). 둘 다 실제 체결가가 아니다.
  var PRICE_KIND = { order: '주문가', decision: '판정가', estimate: '추정', actual: '체결가' };
  function priceCell(price, kind, empty) {
    if (!price) return '<td class="n at-mute" title="' + esc(empty || '') + '">-</td>';
    return '<td class="n">' + fmtPrice(price) + (kind && PRICE_KIND[kind] ? '<small class="at-sub">' + PRICE_KIND[kind] + '</small>' : '') + '</td>';
  }

  // ---- 주문 지표(등락률·평가금액·평가손익) ----
  // 등락률 = 매도 가격 / 이 매도가 닫는 매수 주문가 - 1. 평가금액 = 수량 x 가격(매수=매수금액, 매도=매도금액), 평가손익 = 매도 행의 수량 x (매도가 - 매수가).
  // 모두 비용(수수료·세금) 제외이며 매도 가격은 판정가·추정이라 실제 체결 손익과 다를 수 있다.
  function orderMetric(o) {
    var isBuy = o.reason === 'BUY', qty = Number(o.qty) || 0, price = Number(o.price) || 0, buy = Number(o.buy_price) || 0;
    var m = { isBuy: isBuy, qty: qty, price: price, amount: price && qty ? price * qty : null, pnl: null, ret: null, cost: null };
    if (!isBuy && price && buy && qty) { m.pnl = (price - buy) * qty; m.ret = (price / buy - 1) * 100; m.cost = buy * qty; }
    return m;
  }
  function realOrders(orders) { return (orders || []).filter(function (o) { return o.status !== 'DRY' && (o.reason === 'BUY' || o.reason === 'SELL'); }); }
  var selMonth = null, selDay = null, monthScroll = null;
  var WEEK = ['일', '월', '화', '수', '목', '금', '토'];
  function daysInMonth(ym) { var p = ym.split('-'); return new Date(Number(p[0]), Number(p[1]), 0).getDate(); }
  function shiftMonth(ym, delta) { var p = ym.split('-'), d = new Date(Number(p[0]), Number(p[1]) - 1 + delta, 1); return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2); }
  function pad2(n) { return ('0' + n).slice(-2); }
  function monthAggregate(orders, ym) {
    var n = daysInMonth(ym), days = [], i;
    for (i = 1; i <= n; i++) days.push({ date: ym + '-' + pad2(i), buy: 0, sell: 0, pnl: 0, cost: 0, count: 0, unpriced: 0 });
    realOrders(orders).forEach(function (o) {
      var day = String(o.ts || '').slice(0, 10);
      if (day.slice(0, 7) !== ym) return;
      var row = days[Number(day.slice(8, 10)) - 1]; if (!row) return;
      var m = orderMetric(o); row.count++;
      if (m.isBuy) { if (m.amount != null) row.buy += m.amount; else row.unpriced++; }
      else if (m.amount != null) { row.sell += m.amount; if (m.pnl != null) { row.pnl += m.pnl; row.cost += m.cost; } else row.unpriced++; }
      else row.unpriced++;
    });
    return days;
  }
  function monthSummaryHtml(orders, today) {
    var ym = selMonth || String(today).slice(0, 7);
    if (!/^\d{4}-\d{2}$/.test(ym)) return '';
    var days = monthAggregate(orders, ym);
    var tot = days.reduce(function (a, r) { a.buy += r.buy; a.sell += r.sell; a.pnl += r.pnl; a.cost += r.cost; a.count += r.count; a.unpriced += r.unpriced; return a; }, { buy: 0, sell: 0, pnl: 0, cost: 0, count: 0, unpriced: 0 });
    var rate = tot.cost > 0 ? tot.pnl / tot.cost * 100 : null;
    var rows = days.map(function (r) {
      var dt = new Date(r.date + 'T00:00:00'), has = r.count > 0, sel = selDay === r.date;
      var rr = r.cost > 0 ? r.pnl / r.cost * 100 : null;
      return '<tr class="at-day' + (has ? ' has' : '') + (sel ? ' is-sel' : '') + '"' + (has ? ' data-day="' + r.date + '" tabindex="0"' : '') + '>'
        + '<td>' + Number(r.date.slice(8, 10)) + '일 <small class="at-sub-inline">' + WEEK[dt.getDay()] + '</small></td>'
        + '<td class="n">' + (r.buy ? fmtWon(r.buy) : '-') + '</td><td class="n">' + (r.sell ? fmtWon(r.sell) : '-') + '</td>'
        + '<td class="n ' + (r.cost ? tone(r.pnl) : '') + '">' + (r.cost ? signed(r.pnl) : '-') + '</td>'
        + '<td class="n ' + (rr != null ? tone(rr) : '') + '">' + (rr != null ? pct(rr) : '-') + '</td>'
        + '<td class="n">' + (has ? r.count + (r.unpriced ? ' <small class="at-sub-inline" title="가격이 없어 금액·손익에서 빠진 주문">(가격 없음 ' + r.unpriced + ')</small>' : '') : '-') + '</td></tr>';
    }).join('');
    return '<section class="at-box at-month"><div class="at-hd"><h3>월간 일자별 합계</h3><span>매수·매도 금액과 평가손익 · 비용 제외 · 매도가는 판정가·추정</span></div>'
      + '<div class="at-month-ctl"><button type="button" class="at-mini" data-mon="-1" aria-label="이전 달">◀</button>'
      + '<input type="month" data-month value="' + esc(ym) + '" aria-label="월 선택"><button type="button" class="at-mini" data-mon="1" aria-label="다음 달">▶</button>'
      + '<button type="button" class="at-mini" data-mon="today">이번 달</button>'
      + (selDay ? '<span class="at-day-pick">' + esc(selDay) + ' 주문만 보는 중 <button type="button" class="at-mini" data-day-clear>전체 보기</button></span>' : '<span class="at-mute">날짜 줄을 누르면 그날 주문만 아래 주문 기록에 보입니다.</span>') + '</div>'
      + '<div class="at-month-sum"><div><small>월 매수금액</small><b>' + fmtWon(tot.buy) + '</b></div><div><small>월 매도금액(평가금액)</small><b>' + fmtWon(tot.sell) + '</b></div>'
      + '<div><small>월 평가손익</small><b class="' + tone(tot.pnl) + '">' + (tot.cost ? signed(tot.pnl) : '-') + '</b></div>'
      + '<div><small>월 수익률</small><b class="' + (rate != null ? tone(rate) : '') + '">' + (rate != null ? pct(rate) : '-') + '</b></div>'
      + '<div><small>주문 건수</small><b>' + tot.count + '</b><i>' + (tot.unpriced ? '가격 없음 ' + tot.unpriced : '모두 가격 있음') + '</i></div></div>'
      + '<div class="at-table-wrap at-month-wrap"><table class="at-table at-month-table"><thead><tr><th>일</th><th class="n">매수금액</th><th class="n">매도금액(평가금액)</th><th class="n">평가손익</th><th class="n">수익률</th><th class="n">주문</th></tr></thead><tbody>'
      + rows + '</tbody><tfoot><tr><th>합계</th><th class="n">' + fmtWon(tot.buy) + '</th><th class="n">' + fmtWon(tot.sell) + '</th><th class="n ' + (tot.cost ? tone(tot.pnl) : '') + '">' + (tot.cost ? signed(tot.pnl) : '-') + '</th><th class="n">' + (rate != null ? pct(rate) : '-') + '</th><th class="n">' + tot.count + '</th></tr></tfoot></table></div></section>';
  }

  // ---- CSV 내려받기(브라우저에서만 만든다, 서버로 보내지 않음) ----
  function csvCell(v) { var s = v == null ? '' : String(v); return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; }
  function ordersCsv(orders, d) {
    var names = orderNames(d || {});
    var head = ['시각', '종목명', '종목코드', '구분', '수량', '매수 가격', '매도 가격', '가격 구분', '등락률(%)', '평가금액', '평가손익', '상태', '매도 사유', '내용'];
    var rows = realOrders(orders).slice().sort(function (a, b) { return String(a.ts).localeCompare(String(b.ts)); }).map(function (o) {
      var m = orderMetric(o), name = o.name || names[o.code] || krxName(o.code);
      return [o.ts, name, o.code, m.isBuy ? '매수' : '매도', o.qty, m.isBuy ? o.price : o.buy_price, m.isBuy ? '' : o.price, PRICE_KIND[o.price_kind] || '',
        m.ret != null ? m.ret.toFixed(2) : '', m.amount != null ? Math.round(m.amount) : '', m.pnl != null ? Math.round(m.pnl) : '',
        ORDER_STATUS[o.status] || o.status, o.exit_reason || '', o.detail || ''].map(csvCell).join(',');
    });
    return '\ufeff' + head.join(',') + '\r\n' + rows.join('\r\n') + '\r\n';
  }
  function downloadCsv(orders, d, ym) {
    var list = ym ? realOrders(orders).filter(function (o) { return String(o.ts || '').slice(0, 7) === ym; }) : orders;
    var stamp = String((d.status && d.status.now) || '').slice(0, 10).replace(/-/g, '');
    var name = ym ? '주문기록_' + ym + '.csv' : '주문기록_전체_' + stamp + '.csv';
    var blob = new Blob([ordersCsv(list, d)], { type: 'text/csv;charset=utf-8' });
    var url = URL.createObjectURL(blob), a = document.createElement('a');
    a.href = url; a.download = name; document.body.appendChild(a); a.click();
    setTimeout(function () { document.body.removeChild(a); URL.revokeObjectURL(url); }, 0);
  }

  function ordersHtml(rows, today, d) {
    rows = rows.filter(function (o) { return o.status !== 'DRY'; });
    if (!rows.length) return '<p class="at-empty">선택한 날짜의 주문 기록이 없거나 아직 수신되지 않았습니다.</p>';
    var names = orderNames(d || {});
    var list = selDay ? rows.filter(function (o) { return String(o.ts || '').slice(0, 10) === selDay; }) : rows;
    var shown = selDay ? list : list.slice(0, 30);
    var missing = false;
    var body = shown.map(function (o) {
      var isBuy = o.reason === 'BUY', m = orderMetric(o);
      var name = o.name || names[o.code] || krxName(o.code);
      if (!name) missing = true;
      // 익절(매수가 대비 +)은 연한 붉은 음영, 손절(-)은 연한 파란 음영. 가격이 없어 등락률을 못 구하면 음영 없음.
      var shade = m.ret == null ? '' : m.ret > 0 ? ' class="at-row-win"' : m.ret < 0 ? ' class="at-row-loss"' : '';
      return '<tr' + shade + '><td>' + esc(o.ts) + '</td><td>' + (name ? '<b>' + esc(name) + '</b><small class="at-sub">' + esc(o.code) + '</small>' : esc(o.code)) + '</td>'
        + '<td>' + (isBuy ? '매수' : '매도') + (REASON_LABEL[o.reason] && !isBuy && o.reason !== 'SELL' ? ' · ' + esc(REASON_LABEL[o.reason]) : '') + '</td>'
        + '<td class="n">' + esc(o.qty) + '</td>'
        + (isBuy ? priceCell(o.price, 'order', '매수 주문가 기록 없음') : priceCell(o.buy_price, 'order', '이 매도의 매수 기록을 찾지 못함'))
        + (isBuy ? '<td class="n at-mute">-</td>' : priceCell(o.price, o.price_kind, '매도 가격이 기록되지 않았고 추정할 분봉도 없음(전송 후 약 2거래일까지만 추정)'))
        + '<td class="n ' + (m.ret != null ? tone(m.ret) : 'at-mute') + '">' + (m.ret != null ? pct(m.ret) : '-') + '</td>'
        + '<td class="n">' + (m.amount != null ? fmtWon(m.amount) : '-') + '</td>'
        + '<td class="n ' + (m.pnl != null ? tone(m.pnl) : 'at-mute') + '">' + (m.pnl != null ? signed(m.pnl) : '-') + '</td>'
        + '<td class="at-st-' + esc(o.status) + '">' + esc(ORDER_STATUS[o.status] || o.status) + '</td><td>' + esc(o.detail || '') + '</td></tr>';
    }).join('');
    if (missing) loadKrxMap();
    var tools = '<div class="at-order-tools"><button type="button" class="at-mini" data-dl="all">CSV 내려받기(전체)</button>'
      + '<button type="button" class="at-mini" data-dl="month">CSV 내려받기(선택한 달)</button>'
      + '<span class="at-legend"><i class="at-sw at-sw-win"></i>익절(매수가 대비 +) <i class="at-sw at-sw-loss"></i>손절(-)</span></div>';
    return tools + (shown.length ? '<div class="at-table-wrap"><table class="at-table"><thead><tr><th>시각</th><th>종목</th><th>구분</th><th class="n">수량</th><th class="n">매수 가격</th><th class="n">매도 가격</th><th class="n">등락률</th><th class="n">평가금액</th><th class="n">평가손익</th><th>상태</th><th>내용</th></tr></thead><tbody>'
      + body + '</tbody></table></div>' : '<p class="at-empty">' + esc(selDay) + '에는 주문이 없습니다.</p>')
      + '<p class="at-note">"체결 확인 전"은 전송·접수까지만 확인된 상태입니다. 매수 가격은 주문 접수가이고, 매도는 시장가 주문이라 전송 시점의 판정가(2026-10-16 이후 주문) 또는 1분봉 종가 추정(그 이전 주문)을 보여 줍니다. 등락률은 매도 가격이 매수 주문가보다 얼마나 높고 낮은지, 평가금액·평가손익은 수량을 곱한 값(수수료·세금 제외)입니다. “체결가” 표시는 키움 당일매매일지로 확인한 실제 체결 평균가이고, 그 외 가격은 실제 체결가가 아니니 키움 체결내역에서 확인하세요.</p>';
  }

  function eventRows(rows) {
    return '<div class="at-table-wrap"><table class="at-table"><thead><tr><th>시각</th><th>종류</th><th>종목</th><th class="n">가격</th><th>내용</th></tr></thead><tbody>'
      + rows.map(function (e) {
        return '<tr class="at-ev at-ev--' + esc(e.type) + '"><td>' + esc(e.ts) + '</td><td>' + esc(TYPE_LABEL[e.type] || e.type) + '</td><td>' + esc(e.code || '') + '</td>'
          + '<td class="n">' + (e.price == null ? '' : fmtPrice(e.price)) + '</td><td>' + esc(e.detail) + '</td></tr>';
      }).join('') + '</tbody></table></div>';
  }

  function eventsHtml(rows) {
    rows = rows.filter(function (e) { return e.type !== 'DRY_SELL'; });
    var options = ['', 'SELL_SENT', 'POSITION_CLOSED', 'ERROR', 'CRITICAL', 'SKIP', 'WATCH_ADD', 'WATCH_CONFIRM', 'ANALYSIS_ADD'];
    var select = '<select data-type-filter aria-label="이벤트 종류">' + options.map(function (t) {
      return '<option value="' + t + '"' + (t === typeFilter ? ' selected' : '') + '>' + (t ? (TYPE_LABEL[t] || t) : '전체') + '</option>';
    }).join('') + '</select>';
    if (!rows.length) return '<section class="at-box"><div class="at-hd"><h3>이벤트 로그</h3>' + select + '</div><p class="at-empty">기록이 없습니다.</p></section>';
    var latest = rows.slice(0, 8);
    return '<section class="at-box"><div class="at-hd"><h3>이벤트 로그</h3>' + select + '</div>' + eventRows(latest)
      + (rows.length > latest.length ? '<details class="at-more"><summary>전체 로그 보기 (' + rows.length + '건)</summary>' + eventRows(rows.slice(latest.length)) + '</details>' : '')
      + '</section>';
  }

  /* ───────────── 분석 데이터 ───────────── */
  function getJson(url) {
    return global.NineHttp.json(url, { timeoutMs: 9000 }).then(function (b) { return b && b.data ? b.data : b; });
  }

  function loadAnalysisData(code) {
    var hit = anaCache[code];
    if (hit && Date.now() - hit.at < ANALYSIS_TTL_MS) return Promise.resolve(hit.data);
    return Promise.all([
      getJson(VM + '/flow-chart/' + code),
      getJson(VM + '/foreign-flow/' + code + '?days=20').catch(function () { return null; })
    ]).then(function (out) {
      anaCache[code] = { at: Date.now(), data: { chart: out[0], flow: out[1] } };
      return anaCache[code].data;
    });
  }

  function analysisInput(h, data, state, balance) {
    var fresh = balance && (balance.state === 'OK') && balance.age_sec != null && balance.age_sec <= balance.stale_after_sec;
    return { price: h.price, avg: h.avg, priceAt: balance && balance.last_ok, priceFresh: !!fresh,
      priceNote: balance ? ('잔고 ' + balance.state + (balance.age_sec != null ? ', ' + balance.age_sec + '초 전' : '')) : '',
      marketOpen: !!state.market_open, today: String(state.now || '').slice(0, 10),
      daily: data.chart && data.chart.daily, ma: data.chart && data.chart.ma, levels: data.chart && data.chart.levels, flow: data.flow };
  }

  function runAnalysis(d) {
    var balance = d.holdingsMeta.balance || d.status.balance;
    if (!balance) return Promise.resolve();
    var jobs = d.analysis.map(function (a) {
      var h = d.holdings.filter(function (x) { return x.code === a.code; })[0];
      if (!h) return Promise.resolve();
      return loadAnalysisData(a.code).then(function (data) {
        d.analysisResult[a.code] = analyze(analysisInput(h, data, d.status, balance));
      }).catch(function () {
        d.analysisResult[a.code] = analyze({ price: h.price, priceFresh: true, daily: [], today: String(d.status.now || '').slice(0, 10) });
        d.analysisResult[a.code].reasons = [{ k: 'warn', t: '분석 데이터(일봉·수급)를 불러오지 못했습니다.' }];
      });
    });
    return Promise.all(jobs);
  }

  // 티스토리 본문 컨테이너가 좁아 표가 눌리므로, 이 화면을 감싼 조상의 max-width 제한만 풀어 준다(이 페이지에서만 실행).
  function widen() {
    var p = root.parentElement;
    for (var i = 0; i < 8 && p && p !== document.body; i++, p = p.parentElement) {
      try {
        var cs = global.getComputedStyle(p);
        if (cs.maxWidth && cs.maxWidth !== 'none') p.style.maxWidth = 'none';
      } catch (e) { /* */ }
    }
    root.classList.add('at-wide');
  }

  /* ───────────── 제어 카드 (VM 에이전트 경유) ───────────── */
  var busy = false;
  var lastControl = null;
  var lastError = '';

  function controlUrl(path) { return global.NineAPI.vmUrl + path; }
  function controlRequest(path, body) {
    var fetchOptions = { credentials: 'include', cache: 'no-store' };
    if (body) { fetchOptions.method = 'POST'; fetchOptions.headers = { 'Content-Type': 'application/json' }; fetchOptions.body = JSON.stringify(body); }
    return global.NineAPI.data(controlUrl(path), { private: true, timeoutMs: body ? 15000 : 8000, fetchOptions: fetchOptions }).catch(function (e) {
      // 잠금 해제가 만료되면(423) 어떤 요청이든 비밀번호 화면으로 돌아간다.
      if (e && e.status === 423 && path !== '/autotrader/lock' && root) checkLock();
      throw e;
    });
  }

  function orMissing(value, map) {
    if (value == null || value === '') return '미수신';
    return map && map[value] ? map[value] : String(value);
  }
  function yesNo(value, yes, no) { return value == null ? '미수신' : value ? yes : no; }
  function cell(label, value, cls) { return '<div><small>' + esc(label) + '</small><b' + (cls ? ' class="' + cls + '"' : '') + '>' + esc(value) + '</b></div>'; }

  // 오늘 신규 매수 보류(당일 한정). 원본은 에이전트가 올린 값이며 날짜가 오늘이 아니면 보류가 아니다.
  function holdLabel(h) {
    if (!h) return '미수신';
    if (h.invalid) return '보류 중(보류 파일 확인 필요)';
    if (h.active) return '보류 중 (' + String(h.day || '').slice(5).replace('-', '/') + ' 하루만)';
    return h.supported ? '정상(보류 없음)' : '미지원(에이전트 업데이트 필요)';
  }
  function holdBtns(c) {
    var h = c.hold || {}, ok = c.configured && h.supported && !busy;
    var targetPending = c.pending && /^target-/.test(c.pending.action);
    return '<button type="button" class="at-ctl-btn is-stop" data-ctl="hold"' + (ok && !h.active && (!c.pending || targetPending) ? '' : ' disabled') + '>오늘 신규 매수 보류</button>'
      + '<button type="button" class="at-ctl-btn is-go" data-ctl="resume"' + (ok && h.active && !c.pending ? '' : ' disabled') + '>보류 해제</button>';
  }


  // 서버 에이전트의 실제 BUY 게이트 상태만 표시한다. 로컬 계산은 실주문 상태를 확정할 수 없다.
  function marketGateHtml(c) {
    var flags = (c.vm || {}).flags || {}, gate = c.received && flags.marketBuyGate;
    var enabled = !!(gate && gate.enabled === true);
    var blocked = enabled && gate.state === 'BLOCK';
    var allowed = enabled && gate.state === 'ALLOW';
    var titles = { MARKET_DECLINE: '하락장 기준 도달 · 오늘 신규 매수 중단',
      DATA_UNAVAILABLE: '시장지표 미수신 · 신규 매수 차단',
      DATA_STALE: '시장지표 지연 · 신규 매수 차단',
      STATE_WRITE_FAILED: '안전 상태 저장 실패 · 신규 매수 차단',
      WITHIN_LIMITS: '하락장 차단 기준 미도달' };
    var title = !c.received ? 'VM 상태 확인 필요' : !enabled
      ? '자동 차단 미적용 · 실계좌 승인 대기' : titles[gate.reason]
      || (blocked ? '신규 매수 차단 중' : allowed ? '차단 기준 미도달' : '시장 위험 상태 확인 필요');
    var rows = enabled && Array.isArray(gate.indices) ? gate.indices : [];
    var indices = ['KOSPI', 'KOSDAQ'].map(function (name) {
      var row = rows.find(function (v) { return v && v.symbol === name; });
      var n = row && row.changeRate;
      return '<div><small>' + name + ' 당일 등락률</small><b class="' + (typeof n === 'number' && n < 0 ? 'at-down' : '') + '">'
        + (typeof n === 'number' && isFinite(n) ? esc((n > 0 ? '+' : '') + n.toFixed(2) + '%') : '미수신') + '</b></div>';
    }).join('');
    return '<div class="at-gate' + (blocked ? ' is-blocked' : '') + '" aria-live="polite">'
      + '<div class="at-gate-top"><div><strong>시장 위험 제어 · 신규 매수</strong><p class="at-gate-state">'
      + esc(title) + '</p></div><span class="at-gate-tag">' + (blocked ? '매수 차단' : allowed ? '조건 미해당' : '미적용·확인 필요') + '</span></div>'
      + '<div class="at-gate-values">' + indices + '<div><small>판정 시각(KST)</small><b>'
      + esc(enabled && gate.checkedAt ? String(gate.checkedAt).slice(0, 19).replace('T', ' ') : '미수신') + '</b></div></div>'
      + '<p class="at-note">기준: 한 지수 -2.5% 이하 또는 양 지수 각각 -1.5% 이하. 한 번 발동하면 당일 신규 매수 차단 유지. 지표 결측·지연도 매수 차단.'
      + ' 손절·청산과 수동 보류는 별도입니다. '
      + (enabled ? '위 상태는 VM 에이전트가 전송한 자동 게이트 상태입니다. 다른 주문 제한도 계속 적용됩니다.'
        : '실거래 자동 차단은 아직 활성화되지 않았습니다. 필요하면 기존 ‘오늘 신규 매수 보류’ 버튼을 사용할 수 있습니다.')
      + '</p></div>';
  }

  function controlHtml(c) {
    var vm = c.vm || {}, flags = vm.flags || {}, ledger = vm.ledger || {}, feed = vm.feed || {}, last = vm.lastResult || {};
    var timer = orMissing(vm.timerState, { enabled: '켜짐(다음 08:55 실행)', disabled: '꺼짐' });
    var service = orMissing(vm.serviceState, { active: '실행 중', inactive: '대기', failed: '실패', activating: '시작 중' });
    var link = c.received ? '수신 · ' + c.ageSec + '초 전' : '미수신' + (c.ageSec != null ? ' · 마지막 ' + c.ageSec + '초 전' : '');
    var approval = flags.approval ? (flags.approval.present ? '있음' + (flags.approval.date ? ' (' + flags.approval.date + '~)' : '') : '없음') : '미수신';
    var lastCmd = c.lastCommand ? ({ start: '시작', stop: '중지', hold: '오늘 신규 매수 보류', resume: '보류 해제' }[c.lastCommand.action] || LOG_ACTION[c.lastCommand.action] || c.lastCommand.action) + (c.lastCommand.code ? ' ' + c.lastCommand.code : '') + ' ' + ({ DONE: '완료', ACCEPTED: '접수(봇 처리 대기)', FAILED: '실패', EXPIRED: '미처리(만료)' }[c.lastCommand.result] || c.lastCommand.result)
      + ' · ' + String(c.lastCommand.at || '').slice(5, 16).replace('T', ' ') + (c.lastCommand.reason ? ' · ' + c.lastCommand.reason : '') : '없음';
    var blockers = c.startBlockers || [];
    var st = statusLine(c);
    var timerOn = vm.timerState === 'enabled';
    var startHint = '14:00 KST에 자동매매 주문 시간이 종료됩니다. [중지]는 엔진·봇 주문을 함께 차단하며, [시작] 명령이 성공하기 전에는 날짜가 바뀌어도 유지됩니다. 이미 접수된 주문은 취소하지 않습니다.';
    return '<section class="at-card at-ctl" aria-label="실행 상태와 제어"><div class="at-ctl-head">'
      + '<span class="at-ctl-link' + (c.received ? '' : ' is-bad') + '">VM 연결 ' + esc(link) + '</span></div>'
      + (c.configured ? '' : '<p class="at-banner is-bad">서버에 제어 비밀값이 설정되지 않아 제어할 수 없습니다.</p>')
      + '<p class="at-ctl-status' + (st.bad ? ' is-bad' : st.ok ? ' is-ok' : '') + '">' + esc(st.text) + '</p>'
      + '<div class="at-ctl-actions"><button type="button" class="at-ctl-btn is-go" data-ctl="start"' + (c.canStart && !busy ? '' : ' disabled') + '>시작</button>'
      + '<button type="button" class="at-ctl-btn is-stop" data-ctl="stop"' + (c.configured && !busy ? '' : ' disabled') + '>중지</button>'
      + '<span class="at-ctl-last">최근 명령: ' + esc(lastCmd) + (c.pending ? ' · 처리 대기 중' : '') + '</span></div>'
      + marketGateHtml(c)
      + (startHint ? '<p class="at-note">' + esc(startHint) + '</p>' : '')
      + (lastError ? '<p class="at-error">' + esc(lastError) + '</p>' : '')
      + '<details class="at-more" data-act-more="ctlDetail"' + (activityOpen.ctlDetail ? ' open' : '') + '><summary>상세 상태·오늘 신규 매수 보류</summary>'
      + '<div class="at-ctl-grid">'
      + cell('실행 타이머', timer, vm.timerState === 'enabled' ? 'is-on' : '') + cell('실행 서비스', service)
      + cell('마지막 실행', last.result ? last.result + (last.exitStatus ? ' (종료 ' + last.exitStatus + ')' : '') : '미수신')
      + cell('오늘 거래일', c.tradingDay == null ? '확인 불가' : c.tradingDay ? '거래일' : '휴장일')
      + cell('장부 보유 종목', ledger.openPositions == null ? '미수신' : ledger.openPositions + '개')
      + cell('UNKNOWN 주문', ledger.unknownOrders == null ? '미수신' : ledger.unknownOrders + '건', ledger.unknownOrders > 0 ? 'is-bad' : '')
      + cell('오늘 주문 기록', ledger.todayOrders == null ? '미수신' : ledger.todayOrders + '건')
      + cell('9Pay 신호 피드', feed.state ? feed.state + (feed.reason ? ' · ' + feed.reason : '') : '미수신', feed.state && feed.state !== 'OK' ? 'is-bad' : '')
      + cell('오늘 신규 매수', holdLabel(c.hold), c.hold && c.hold.active ? 'is-bad' : '')
      + cell('웹 수동 중지', yesNo(flags.manualStop, '중지 유지(수동 시작 필요)', '해제됨'), flags.manualStop ? 'is-bad' : '')
      + cell('실주문 스위치', yesNo(flags.liveTrading, '켜짐', '꺼짐')) + cell('9Pay 주문 스위치', yesNo(flags.ninepayLive, '켜짐', '꺼짐'))
      + cell('봇 매도(LIVE_SELL)', yesNo(flags.liveSell, '켜짐', '꺼짐')) + cell('승인 파일', approval)
      + '</div>'
      + '<p class="at-note">스위치·승인 파일은 서버 설정값을 읽은 것이며 주문 허용 판정이 아닙니다. 실제 주문 여부는 서비스 자체 게이트가 정합니다.</p>'
      + (blockers.length ? '<ul class="at-ctl-block">' + blockers.map(function (b) { return '<li>' + esc(b) + '</li>'; }).join('') + '</ul>' : '')
      + '<div class="at-ctl-actions">' + holdBtns(c) + '</div></details></section>';
  }

  // 한 줄 상태. 새 데이터 없이 기존 필드만 조합한다. 값이 없으면 정상으로 보이지 않게 '확인 필요'로 둔다.
  function statusLine(c) {
    var vm = c.vm || {}, last = vm.lastResult || {}, cmd = c.lastCommand || {};
    var timerOn = vm.timerState === 'enabled';
    var next = timerOn ? ' · 다음 거래일 08:55 자동 시작' : ' · 자동 시작 꺼짐(시작을 눌러야 다시 켜집니다)';
    if (!c.received) return { text: 'VM에서 상태를 받지 못했습니다 — 연결 확인 필요', bad: true };
    if ((vm.flags || {}).manualStop === true) return { text: '직접 중지됨 · 웹 [시작] 전까지 엔진·봇 주문 차단', bad: false };
    if (vm.serviceState === 'active' || vm.serviceState === 'activating') {
      var g = (vm.flags || {}).marketBuyGate || {};
      var marketBlocked = g.enabled === true && g.state === 'BLOCK';
      return { text: '실행 중' + (marketBlocked ? ' · 시장 위험으로 신규 매수 차단' : '')
        + (c.hold && c.hold.active ? ' · 오늘 신규 매수 보류' : ''), ok: !marketBlocked };
    }
    if ((vm.liveStatus || {}).state === 'AUTO_STOP_1400') return { text: '14:00 자동 종료' + next };
    if (vm.serviceState === 'failed') return { text: '비정상 종료 — 확인 필요' + (last.result ? ' (' + last.result + (last.exitStatus ? ' ' + last.exitStatus : '') + ')' : ''), bad: true };
    return { text: '대기 중' + next };
  }

  var LOG_ACTION = { start: '시작', stop: '중지', hold: '신규 매수 보류', resume: '보류 해제', 'target-add': '목표가 조건 등록', 'target-cancel': '목표가 조건 취소', sell: '보유 종목 매도', 'position-drop': 'PENDING 기록 정리', 'leader-config': '주도주 칸 설정' };
  var LOG_RESULT = { QUEUED: '접수', ACCEPTED: '봇 처리 대기', DONE: '완료', FAILED: '실패', EXPIRED: '미처리(만료)', REFUSED: '거부' };
  function logHtml(rows) {
    if (!rows || !rows.length) return '<h3 class="at-subhead">명령 기록</h3><p class="at-empty">아직 기록이 없습니다.</p>';
    return '<h3 class="at-subhead">명령 기록 <small>최근 ' + rows.length + '건</small></h3><ul class="at-ctl-log">' + rows.map(function (r) {
      return '<li><span class="at-mute">' + esc(String(r.at || '').slice(5, 16).replace('T', ' ')) + '</span> '
        + '<b>' + esc(LOG_ACTION[r.action] || r.action) + '</b> · ' + esc(LOG_RESULT[r.result] || r.result)
        + (r.account && r.account !== '-' ? ' · ' + esc(r.account) : '') + (r.reason ? ' · <span class="at-mute">' + esc(r.reason) + '</span>' : '') + '</li>';
    }).join('') + '</ul>';
  }

  // 에이전트가 올린 주문·보유·연구 후보(서버가 허용 필드만 남김). 주문번호·계좌·잔고는 받지 않는다.
  var ACT_REASON = { ENTRY: '연구 후보 신규 진입', NINEPAY_ENTRY: '9Pay 장중 단타 진입', TARGET_ENTRY: '목표가 진입', STOP_3: '손절(-3%)', TRAIL_2_5: '추적 청산(고점 -2.5%)', STOP_EMERGENCY: '긴급 손절',
    LEADER_ENTRY: '주도주 조용한 눌림 진입', LEADER_STOP_10: '주도주 칸 손절(-10%)', LEADER_MA60: '주도주 칸 매도(60일선 이탈)', LEADER_MAX_HOLD: '주도주 칸 매도(최대 250거래일)',
    LEADER_SW_STOP_3: '주도주 칸 손절(-3%)', LEADER_SW_TRAIL: '주도주 칸 매도(+8% 뒤 고점 -8%)', LEADER_SW_TAKE_30: '주도주 칸 익절(+30%)', LEADER_SW_MAX_HOLD: '주도주 칸 매도(최대 10거래일)',
    SWING_STOP_10: '스윙 손절(-10%)', SWING_MA60: '스윙 매도(60일선 이탈)', SWING_MAX_HOLD: '스윙 매도(최대 250거래일)',
    SIDE_ENTRY: '역배열 끝 옆배열 돌파 진입', SIDE_STOP_10: '옆배열 돌파 손절(-10%)', SIDE_TAKE_15: '옆배열 돌파 익절(+15%)', SIDE_MAX_HOLD: '옆배열 돌파 매도(최대 40거래일)' };
  var ACT_STATE = { ACK: '접수됨 · 체결 확인 전', FILLED: '체결', UNKNOWN: '확인 필요', SENT: '전송됨' };
  var SCANNER_LABEL = { pullback: '눌림목', maCloudBreakout: '구름대 돌파', doubleBottom: '쌍바닥', invHeadShoulders: '역헤드앤숄더', quietLeaderPullback: '주도주 조용한 눌림', revSideBreakout: '역배열 끝 옆배열 돌파' };
  var ORDERS_FIRST = 30;
  var reviewDay = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Seoul' });
  var orderDay = reviewDay;
  var lastActivity = null;

  function actName(row) {
    var name = row.name || krxName(row.code);
    return name ? '<b>' + esc(name) + '</b><small class="at-sub">' + esc(row.code) + '</small>' : '<b>' + esc(row.code) + '</b>';
  }
  function orderRows(rows) {
    return rows.map(function (o) {
      var buy = o.side === 'BUY';
      return '<tr><td class="n at-mute">' + (o.no == null ? '' : esc(o.no)) + '</td><td>' + esc(String(o.ts || '').slice(0, 16).replace('T', ' ')) + '</td><td>' + actName(o) + '</td>'
        + '<td class="' + (buy ? 'at-up' : 'at-down') + '">' + (buy ? '매수' : '매도') + '</td>'
        + '<td class="n">' + (o.qty == null ? '-' : esc(o.qty)) + '</td><td class="n">' + fmtPrice(o.price) + '</td>'
        + '<td>' + esc(ACT_REASON[o.reason] || o.reason || '') + '</td><td>' + esc(ACT_STATE[o.state] || o.state || '') + '</td></tr>';
    }).join('');
  }
  function orderTable(rows) {
    return '<div class="at-table-wrap"><table class="at-table"><thead><tr><th class="n">번호</th><th>시각</th><th>종목</th><th>구분</th><th class="n">수량</th><th class="n">주문가</th><th>사유</th><th>상태</th></tr></thead><tbody>'
      + orderRows(rows) + '</tbody></table></div>';
  }
  // 보유 종목 잔고 표(증권사 실시간 잔고 형식). 장부는 수량·평단(추정)만 주므로 현재가·등락률은 공통 NineAPI.domesticQuotes로 붙인다.
  // 시세를 못 받은 종목은 '-'로 두고 합계에서 빼며, 0원·전일값으로 대체하지 않는다. 계좌 잔고·실현손익·예수금은 VM이 받지 않으므로 표시하지 않는다.
  var POS_QUOTE_TTL_MS = 30000;
  var posQuotes = { key: '', at: 0, map: {}, loading: false };
  function loadPositionQuotes(positions) {
    var codes = positions.map(function (p) { return p.code; }).filter(function (c, i, all) { return all.indexOf(c) === i; }).sort();
    var key = codes.join(',');
    if (posQuotes.loading || !codes.length || !global.NineAPI || !global.NineAPI.domesticQuotes) return;
    if (posQuotes.key === key && Date.now() - posQuotes.at < POS_QUOTE_TTL_MS) return;
    posQuotes.loading = true;
    global.NineAPI.domesticQuotes(codes).then(function (rows) {
      var map = {};
      (rows || []).forEach(function (r) { map[r.code] = r; });
      posQuotes = { key: key, at: Date.now(), map: map, loading: false };
    }, function () {
      // 실패는 직전 시세를 오래된 값으로 유지하고 30초 뒤 재시도한다(새로 받지 못한 종목은 '-').
      posQuotes.loading = false; posQuotes.at = Date.now(); posQuotes.key = key; posQuotes.failed = true;
    }).then(function () {
      if (lastControl && root && !busy && !(document.activeElement && document.activeElement.closest('[data-target-form], [data-alloc-form], [data-order-form]'))) renderControl(lastControl);
    });
  }
  // 보유 종목 수동 매도·PENDING 기록 정리. 에이전트가 capability(manual-sell-v1 / position-drop-v1)를 올리기 전에는 비활성이다.
  // 실제 주문 여부·수량·시간 검증은 서버(autotrader_control.queue_command)와 에이전트가 최종 판정한다.
  function posActionHtml(p, price) {
    var caps = (lastControl && lastControl.vm && lastControl.vm.capabilities) || [];
    var locked = busy || (lastControl && lastControl.pending);
    var attrs = ' data-code="' + esc(p.code) + '" data-name="' + esc(p.name || '') + '" data-qty="' + (p.qty > 0 ? p.qty : 0) + '" data-price="' + (price > 0 ? price : 0) + '"';
    var pend = lastControl && lastControl.pending, lc = lastControl && lastControl.lastCommand;
    if (p.state === 'OPEN') {
      // ACCEPTED = 에이전트 접수 후 봇의 처리 결과 대기. 실패·미처리는 봇이 남긴 사유를 행에 표시한다.
      if ((pend && pend.action === 'sell' && pend.code === p.code) || (lc && lc.action === 'sell' && lc.code === p.code && lc.result === 'ACCEPTED')) return '<span class="at-mute">매도 처리 중…</span>';
      var sellNote = lc && lc.action === 'sell' && lc.code === p.code && (lc.result === 'FAILED' || lc.result === 'EXPIRED')
        ? '<br><small class="at-warn-text">' + esc((lc.result === 'FAILED' ? '매도 실패' : '미처리') + (lc.reason ? ' · ' + lc.reason : '')) + '</small>' : '';
      var ok = caps.indexOf('manual-sell-v1') >= 0 && !locked && p.qty > 0;
      return '<button type="button" class="at-mini is-sell" data-pos-sell' + attrs + (ok ? '' : ' disabled') + (caps.indexOf('manual-sell-v1') >= 0 ? '' : ' title="에이전트가 아직 매도 기능을 지원하지 않습니다"') + '>매도</button>' + sellNote;
    }
    if (p.state === 'PENDING') {
      // 이 종목의 기록 정리 명령 상태: 처리 중(접수·봇 결과 대기 포함) / 실패·미처리 사유 / 완료 응답 뒤에도 VM이 다시 보고함.
      if ((pend && pend.action === 'position-drop' && pend.code === p.code) || (lc && lc.action === 'position-drop' && lc.code === p.code && lc.result === 'ACCEPTED')) return '<span class="at-mute">삭제 처리 중…</span>';
      var note = '';
      if (lc && lc.action === 'position-drop' && lc.code === p.code) {
        if (lc.result === 'DONE') return '<span class="at-warn-text" title="삭제 완료 응답 뒤에도 VM 장부가 이 기록을 다시 보냈습니다. VM 장부 확인이 필요합니다.">삭제 완료 응답 · VM 장부에 남아 있음</span>';
        note = '<br><small class="at-warn-text">' + esc((lc.result === 'FAILED' ? '삭제 실패' : '미처리') + (lc.reason ? ' · ' + lc.reason : '')) + '</small>';
      }
      var ok2 = caps.indexOf('position-drop-v1') >= 0 && !locked;
      return '<button type="button" class="at-mini" data-pos-drop' + attrs + (ok2 ? '' : ' disabled') + (caps.indexOf('position-drop-v1') >= 0 ? '' : ' title="에이전트가 아직 기록 정리를 지원하지 않습니다"') + '>기록 삭제</button>' + note;
    }
    return '';
  }
  function openPositionModal(kind, ds) {
    var qty = Number(ds.qty) || 0, price = Number(ds.price) || 0, sell = kind === 'sell';
    var back = document.createElement('div');
    back.className = 'at-modal-back';
    back.innerHTML = '<div class="at-modal" role="dialog" aria-modal="true" aria-label="' + (sell ? '보유 종목 매도 확인' : '기록 삭제 확인') + '">'
      + '<h3>' + (sell ? '실계좌 매도 확인' : 'PENDING 기록 삭제 확인') + '</h3>'
      + '<p><b>' + esc(ds.name) + '</b> <code>' + esc(ds.code) + '</code></p>'
      + (sell
        ? '<p>매도 수량 <b>' + qty + '주 (전량)</b> <input type="hidden" value="' + qty + '" data-modal-qty></p>'
          + '<p class="at-mute" data-modal-est></p><p class="at-warn-text">시장가로 즉시 주문하며 취소할 수 없습니다. 수수료·세금이 발생하며, 주문 가능 시간은 평일 09:00~14:00입니다.</p>'
        : '<p>증권사 계좌에는 없는데 장부에만 남은 미확인(PENDING) 기록 <b>' + qty + '주</b>를 장부에서 지웁니다. 주문은 나가지 않습니다.</p>')
      + '<div class="at-modal-act"><button type="button" class="at-mini" data-modal-cancel>취소</button>'
      + '<button type="button" class="at-ctl-btn is-stop" data-modal-ok>' + (sell ? '시장가 매도 실행' : '기록 삭제') + '</button></div></div>';
    document.body.appendChild(back);
    var input = back.querySelector('[data-modal-qty]'), est = back.querySelector('[data-modal-est]'), ok = back.querySelector('[data-modal-ok]');
    function close() { document.removeEventListener('keydown', onKey); if (back.parentNode) back.parentNode.removeChild(back); }
    function onKey(e) { if (e.key === 'Escape') close(); }
    function valid() { var n = input ? Number(input.value) : 0; return !input || (Number.isInteger(n) && n >= 1 && n <= qty); }
    function upd() {
      ok.disabled = !valid();
      if (est) est.textContent = valid() && price > 0 ? '예상 주문금액 약 ' + fmtWon(price * Number(input.value)) + '원 (현재가 ' + fmtPrice(price) + ' 기준)' : '';
    }
    if (input) input.addEventListener('input', upd);
    upd();
    document.addEventListener('keydown', onKey);
    back.addEventListener('click', function (e) { if (e.target === back) close(); });
    back.querySelector('[data-modal-cancel]').addEventListener('click', close);
    ok.addEventListener('click', function () {
      if (!valid() || busy) return;
      var body = sell ? { action: 'sell', code: ds.code, qty: Number(input.value) } : { action: 'position-drop', code: ds.code };
      close();
      busy = true; lastError = ''; renderControl(lastControl);
      controlRequest('/autotrader/command', body).catch(function (e) {
        lastError = e && e.status === 409 ? '서버가 명령을 거부했습니다(시간·상태·지원 여부 확인).' : '요청을 보내지 못했습니다.';
        global.alert(lastError);
      }).then(function () { busy = false; refresh(); });
    });
  }

  function positionsHtml(positions, quotes) {
    var buyTotal = 0, valueTotal = 0, priced = 0, unpriced = 0, asOf = '';
    var body = positions.map(function (p) {
      var q = quotes && quotes[p.code], price = q ? Number(q.price) : null, qty = p.qty, avg = p.avg;
      var ok = price > 0 && qty > 0 && avg > 0;
      var value = price > 0 && qty > 0 ? price * qty : null, cost = avg > 0 && qty > 0 ? avg * qty : null;
      var pnl = ok ? value - cost : null, rate = ok ? (price / avg - 1) * 100 : null;
      if (ok) { buyTotal += cost; valueTotal += value; priced++; } else unpriced++;
      if (q && q.quote_time && String(q.quote_time) > asOf) asOf = String(q.quote_time);
      var chg = q && isFinite(Number(q.changeRate)) ? Number(q.changeRate) : null;
      return '<tr><td>' + actName(p) + '</td><td class="n">' + (qty == null ? '-' : fmtWon(qty)) + '</td><td class="n">' + fmtPrice(avg) + '</td>'
        + '<td class="n ' + (chg == null ? '' : tone(chg)) + '">' + (price > 0 ? fmtPrice(price) : '-') + '</td>'
        + '<td class="n ' + (chg == null ? '' : tone(chg)) + '">' + (chg == null ? '-' : pct(chg)) + '</td>'
        + '<td class="n">' + (value == null ? '-' : fmtWon(value)) + '</td>'
        + '<td class="n ' + tone(pnl) + '">' + signed(pnl) + '</td><td class="n ' + tone(rate) + '">' + pct(rate) + '</td>'
        + '<td>' + esc(p.state) + '</td><td>' + esc(p.buyDay) + '</td><td>' + posActionHtml(p, price) + '</td></tr>';
    }).join('');
    var pnlTotal = priced ? valueTotal - buyTotal : null, rateTotal = buyTotal > 0 ? pnlTotal / buyTotal * 100 : null;
    function cell(label, val, cls) { return '<div><small>' + label + '</small><b' + (cls ? ' class="' + cls + '"' : '') + '>' + val + '</b></div>'; }
    var note = '매입가는 보유수량을 채우는 최근 매수 주문가의 평균 추정이며 증권사 실제 평단과 다를 수 있습니다. 손익은 수수료·세금 제외입니다.'
      + (asOf ? ' 시세 기준 ' + esc(asOf.slice(5, 16).replace('T', ' ')) + ' KST.' : '')
      + (unpriced ? ' 시세·평단을 확인하지 못한 ' + unpriced + '종목은 합계에서 뺐습니다.' : '');
    return '<section class="at-kpi at-pos-kpi">'
      + cell('총매입(추정)', priced ? fmtWon(buyTotal) : '-')
      + cell('총평가', priced ? fmtWon(valueTotal) : '-')
      + cell('총손익', signed(pnlTotal), tone(pnlTotal))
      + cell('총수익률', pct(rateTotal), tone(rateTotal))
      + '</section><div class="at-table-wrap"><table class="at-table at-pos"><thead><tr><th>종목명</th><th class="n">보유수량</th><th class="n">매입가(추정)</th><th class="n">현재가</th><th class="n">등락률</th>'
      + '<th class="n">평가금액</th><th class="n">평가손익</th><th class="n">수익률</th><th>상태</th><th>매수일</th><th>관리</th></tr></thead><tbody>' + body + '</tbody></table></div>'
      + '<p class="at-note">' + note + '</p>';
  }

  // 매수·매도 근거는 주문 당시 장부 note의 비식별 허용 필드만 사용한다.
  // 검색기 후보 설명은 동일 스캔일/종목/검색기일 때만 함께 보여 주며 사후 판단을 섞지 않는다.
  function reviewCandidate(a, o) {
    var d = o.decision || {}, block = a.candidates || {};
    if (!d.scan_date || !d.scanner) return null;
    var days = [{ scanDate: block.scanDate, rows: block.rows || [] }].concat(block.history || []);
    for (var i = 0; i < days.length; i++) {
      if (days[i].scanDate !== d.scan_date) continue;
      var found = (days[i].rows || []).find(function (c) {
        return c.code === o.code && c.scanner === d.scanner;
      });
      if (found) return found;
    }
    return null;
  }
  function reviewDecisionHtml(o, a) {
    var d = o.decision || {}, out = [], buy = o.side === 'BUY';
    function add(text) { if (text) out.push('<li>' + esc(text) + '</li>'); }
    if (buy) {
      var scanner = SCANNER_LABEL[d.scanner] || d.scanner;
      if (scanner) add('선정 검색기: ' + scanner + (d.scan_date ? ' · 기준일 ' + d.scan_date : ''));
      else if (o.reason === 'NINEPAY_ENTRY') add('전략: 9Pay 장중 단타');
      else if (o.reason === 'TARGET_ENTRY') add('전략: 등록된 목표가 조건');
      else add('검색기 상세 근거는 아직 수신되지 않았습니다.');
      if (d.rank != null && d.ranked_total != null) add('적격 후보 순위 ' + d.rank + '/' + d.ranked_total + ' · 당시 스캔 후보 ' + (d.candidates == null ? '미기록' : d.candidates) + '개');
      if (d.base != null && d.entry_vs_base_pct != null) add('전일 기준가 ' + fmtPrice(d.base) + '원 대비 주문 시점 ' + pct(d.entry_vs_base_pct));
      if (d.signal_price != null) add('9Pay 신호가 ' + fmtPrice(d.signal_price) + '원 · 주문 기준가 ' + fmtPrice(o.price) + '원');
      if (d.score) {
        var score = d.score;
        if (score.traded_value_eok != null && score.avg_value_eok != null) {
          add('직전 거래대금 ' + score.traded_value_eok + '억 · 최근 20일 평균 ' + score.avg_value_eok + '억 (단순 감소만으로 부정적 판단하지 않음)');
        }
        if (score.trend_vs_20d != null) add('20일선 대비 ' + pct(score.trend_vs_20d * 100) + ' · 순위 계산 기준');
      }
      var cand = reviewCandidate(a, o);
      if (cand && Array.isArray(cand.reasons) && cand.reasons.length) {
        cand.reasons.forEach(function (reason) { add('검색 당시 패턴 근거: ' + reason); });
      } else if (d.scanner) {
        add('검색기의 어깨·넥라인 등 세부 원본 근거는 해당 스캔 이력에서 확인 필요');
      }
    } else {
      if (o.reason === 'STOP_3') add('매입가 대비 -3% 이하 연속 확인에 따른 손절 판단');
      else if (o.reason === 'STOP_EMERGENCY') add('매입가 대비 -5% 이하 비상 손절 판단');
      else if (o.reason === 'TRAIL_2_5') add('수익률 +3% 도달 후 관측 고점 대비 -2.5% 연속 이탈에 따른 추적 청산');
      else if (o.reason === 'LEADER_STOP_10') add('주도주 조용한 눌림 칸: 매입가 대비 -10% 이하 손절');
      else if (o.reason === 'LEADER_MA60') add('주도주 조용한 눌림 칸: +10% 도달 뒤 확정 종가가 60일선 아래로 내려가 매도');
      else if (o.reason === 'LEADER_MAX_HOLD') add('주도주 조용한 눌림 칸: 최대 보유 250거래일 도달');
      else if (o.reason === 'LEADER_SW_STOP_3') add('주도주 조용한 눌림 칸(2026-12-10~ 매수분): 확정 종가가 매입가 -3% 아래이고 다음 날 시가도 회복하지 못해 손절');
      else if (o.reason === 'LEADER_SW_TRAIL') add('주도주 조용한 눌림 칸(2026-12-10~ 매수분): +8% 도달 뒤 최고 종가 대비 -8% 아래로 마감하고 다음 날 시가도 회복하지 못해 매도');
      else if (o.reason === 'LEADER_SW_TAKE_30') add('주도주 조용한 눌림 칸(2026-12-10~ 매수분): 매입가 대비 +30% 이상 익절');
      else if (o.reason === 'LEADER_SW_MAX_HOLD') add('주도주 조용한 눌림 칸(2026-12-10~ 매수분): 최대 보유 10거래일 도달');
      else if (o.reason === 'SIDE_STOP_10') add('역배열 끝 옆배열 돌파 칸: 매입가 대비 -10% 이하 손절');
      else if (o.reason === 'SIDE_TAKE_15') add('역배열 끝 옆배열 돌파 칸: 매입가 대비 +15% 이상 익절');
      else if (o.reason === 'SIDE_MAX_HOLD') add('역배열 끝 옆배열 돌파 칸: 최대 보유 40거래일 도달');
      else if (o.reason === 'SWING_STOP_10') add('스윙: 매입가 대비 -10% 이하 손절');
      else if (o.reason === 'SWING_MA60') add('스윙: +10% 도달 뒤 확정 종가가 60일선 아래로 내려가 매도');
      else if (o.reason === 'SWING_MAX_HOLD') add('스윙: 최대 보유 250거래일 도달');
      else add('매도 사유: ' + (ACT_REASON[o.reason] || o.reason || '미기록'));
      if (d.avg != null) add('판단 당시 매입 평단 ' + fmtPrice(d.avg) + '원 · 판단 기준가 ' + fmtPrice(o.price) + '원');
      if (d.gain_pct != null) add('판단 당시 평단 대비 ' + pct(d.gain_pct) + ' (실현손익 아님)');
      if (d.peak_gain_pct != null) add('관측 최고 수익률 ' + pct(d.peak_gain_pct));
      if (d.confirm_hits != null) add('연속 조건 확인 ' + d.confirm_hits + '회');
      if (d.gain_pct == null) add('매도 당시 수익률·연속 확인 횟수는 미수신');
    }
    return '<ul class="at-review-why">' + out.join('') + '</ul>';
  }
  function decisionLogHtml(a) {
    var all = a.orders || [], bot = a.botOrders || [], skips = a.skips || [];
    var selected = all.filter(function (o) { return String(o.ts || '').slice(0, 10) === reviewDay; });
    var botSelected = bot.filter(function (o) { return String(o.ts || '').slice(0, 10) === reviewDay; });
    var skipped = skips.filter(function (o) { return o.day === reviewDay; }).slice(0, 20);
    var html = '<div class="at-hd"><h3>매매 판단 로그</h3><button type="button" class="at-mini" data-decision-toggle aria-expanded="' + (activityOpen.decisions !== false) + '">' + (activityOpen.decisions === false ? '펼치기' : '접기') + '</button><span class="at-sub">Google VM 장부 · 읽기 전용 · KST</span></div>';
    html += '<div class="at-review-tools"><label>거래일 <input type="date" required aria-label="판단 로그 거래일" data-trade-day value="' + esc(reviewDay) + '"></label>'
      + '<button class="at-mini" type="button" data-act-dl="decisions">판단 로그 CSV</button><span class="at-mute">선택한 하루의 기록 · 서버에서 수신한 범위만 조회할 수 있습니다.</span></div>';
    html += '<div data-decision-body' + (activityOpen.decisions === false ? ' hidden' : '') + '>';
    if (!selected.length && !botSelected.length) html += '<p class="at-empty">해당 기간의 주문 기록이 없거나 에이전트에서 아직 전송하지 않았습니다.</p>';
    else {
      html += '<div class="at-review-list">';
      selected.forEach(function (o) {
        var buy = o.side === 'BUY';
        html += '<article class="at-review-item ' + (buy ? 'is-buy' : 'is-sell') + '"><div class="at-review-top"><span class="at-review-side">' + (buy ? '매수 주문' : '매도 주문') + '</span>'
          + '<time>' + esc(String(o.ts || '').slice(0, 19).replace('T', ' ')) + '</time><span class="at-review-state">' + esc(ACT_STATE[o.state] || o.state || '미확인') + '</span></div>'
          + '<div class="at-review-name">' + actName(o) + ' · ' + (o.qty == null ? '-' : esc(o.qty)) + '주 · 주문 기준가 ' + fmtPrice(o.price) + '원</div>'
          + '<div class="at-review-key">' + esc(ACT_REASON[o.reason] || o.reason || '판단 사유 없음') + '</div>'
          + reviewDecisionHtml(o, a) + '</article>';
      });
      botSelected.forEach(function (o) {
        html += '<article class="at-review-item is-sell"><div class="at-review-top"><span class="at-review-side">별도 매도봇</span><time>' + esc(String(o.ts || '').slice(0, 19).replace('T', ' ')) + '</time>'
          + '<span class="at-review-state">' + esc(o.status || '미확인') + '</span></div>'
          + '<div class="at-review-name">' + actName(o) + ' · ' + (o.qty == null ? '-' : esc(o.qty)) + '주</div>'
          + '<div class="at-review-key">' + esc(o.reason || '매도 사유 미기록') + '</div>'
          + '<p class="at-note">엔진이 아닌 감시 봇의 별도 기록이며 실제 체결가·손익은 미확인입니다.</p></article>';
      });
      html += '</div>';
    }
    if (skipped.length) {
      html += '<details class="at-more" data-act-more="skips"' + (activityOpen.skips ? ' open' : '') + '><summary>매수하지 않은 이유 (' + skipped.length + '개 사유 · 표시 최대 20건)</summary>'
        + '<div class="at-table-wrap"><table class="at-table"><thead><tr><th>종목</th><th>차단·탈락 사유</th><th class="n">기록 횟수</th></tr></thead><tbody>'
        + skipped.map(function (row) { return '<tr><td>' + esc(row.code === '*' ? '전체 종목 공통' : row.code) + '</td><td>' + esc(skipReasonKo(row.reason)) + '</td><td class="n">' + esc(row.count == null ? '-' : row.count) + '</td></tr>'; }).join('')
        + '</tbody></table></div><p class="at-note">횟수는 같은 종목·사유의 반복 기록이며 서로 다른 종목 수가 아닙니다.</p></details>';
    }
    html += '<p class="at-note">이 로그는 주문 판단·접수 기록입니다. ACK·SENT는 체결 확정이 아니며 주문 기준가도 실제 체결가와 다를 수 있습니다. 과거 장부에 근거가 없으면 복원한 것처럼 표시하지 않습니다.</p>';
    return html + '</div>';
  }

  function activityHtml(a) {
    if (!a) return '<section class="at-card at-act"><h3>주문 내역</h3><p class="at-empty">에이전트가 아직 내역을 올리지 않았습니다. 설치 직후에는 최대 1분 걸립니다.</p></section>';
    var orders = a.orders || [], positions = a.positions || [], cand = a.candidates || {}, rows = cand.rows || [];
    // The private VM name cache is not exhaustive; resolve missing names from the
    // shared site dictionary for orders, open positions and research candidates.
    if (!global.KRX_MAP && orders.concat(positions, rows).some(function (r) { return r && r.code && !r.name; })) loadKrxMap();
    var html = '<section class="at-card at-act">' + decisionLogHtml(a) + '<div class="at-hd at-subhead"><h3>보유 종목</h3><span class="at-sub">장부의 열린 포지션 · 현재가는 사이트 시세</span></div>';
    if (positions.length) loadPositionQuotes(positions);
    html += positions.length ? positionsHtml(positions, posQuotes.map) : '<p class="at-empty">열린 보유 종목이 없습니다.</p>';
    orders = orders.filter(function (o) { return String(o.ts || '').slice(0, 10) === orderDay; });
    html += '<div class="at-hd at-subhead"><h3>주문 내역</h3><span class="at-sub">선택일 ' + orders.length + '건 · 장부 기준</span></div>';
    html += '<div class="at-review-tools"><label>거래일 <input type="date" required aria-label="주문 내역 거래일" data-order-day value="' + esc(orderDay) + '"></label>'
      + '<button type="button" class="at-mini" data-act-dl="orders">주문 내역 CSV</button>'
      + '<span class="at-mute">선택한 하루의 기록 · 서버에서 수신한 범위만 조회할 수 있습니다.</span></div>';
    html += orders.length ? orderTable(orders.slice(0, ORDERS_FIRST)) : '<p class="at-empty">선택한 날짜의 주문 기록이 없거나 아직 수신되지 않았습니다.</p>';
    if (orders.length > ORDERS_FIRST) {
      html += '<details class="at-more" data-act-more="orders"' + (activityOpen.orders ? ' open' : '') + '><summary>더 보기 (' + (orders.length - ORDERS_FIRST) + '건)</summary>'
        + orderTable(orders.slice(ORDERS_FIRST)) + '</details>';
    }
    html += '<p class="at-note">번호는 장부의 주문 순번이고, 종목 아래 숫자가 종목코드입니다. "접수됨 · 체결 확인 전"은 주문이 접수된 것까지만 확인된 상태입니다. 체결가·손익·주문번호·계좌·잔고는 장부에 없거나 올라오지 않습니다.</p>';
    var groups = {}, order = [];
    rows.forEach(function (r) { if (!groups[r.scanner]) { groups[r.scanner] = []; order.push(r.scanner); } groups[r.scanner].push(r); });
    html += '<details class="at-more at-ribbon" data-act-more="candidates"' + (activityOpen.candidates ? ' open' : '') + '><summary>텔레그램 추천 종목 (' + rows.length + '종목'
      + (cand.scanDate ? ' · ' + esc(cand.scanDate) + ' 스캔' : '') + ')</summary>'
      + '<div class="at-review-tools"><button type="button" class="at-mini" data-act-dl="cands">추천 종목 CSV</button></div>'
      + (rows.length ? order.map(function (key) {
        return '<h4 class="at-grp">검색기: ' + esc(SCANNER_LABEL[key] || key) + ' <small>' + groups[key].length + '종목</small></h4><div class="at-table-wrap"><table class="at-table"><thead><tr><th>종목</th><th class="n">점수</th><th class="n">추천 단가</th><th>왜 추천했나</th></tr></thead><tbody>'
          + groups[key].map(function (r) {
            var why = (r.reasons || []).map(function (t) { return '<li>' + esc(t) + '</li>'; }).join('');
            return '<tr><td>' + actName(r) + '</td><td class="n">' + (r.score == null ? '-' : esc(Math.round(r.score))) + '</td><td class="n">' + fmtPrice(r.basePrice) + '</td><td>' + (why ? '<ul class="at-why">' + why + '</ul>' : '<span class="at-mute">이유 기록 없음</span>') + '</td></tr>';
          }).join('')
          + '</tbody></table></div>';
      }).join('') : '<p class="at-empty">후보가 없습니다.</p>')
      + '<p class="at-note">장 마감 스캔(평일 20:15)으로 선정되어 텔레그램으로도 오는 연구 후보입니다. 추천 단가는 스캔 기준가입니다. 자동매매는 후보 중 순위·예산·보유 한도·진입 조건 등을 확인하므로 후보 선정만으로 주문이 보장되지 않습니다. 위 매매 판단 로그는 실제 주문 당시의 근거이며, 이 목록은 표시된 스캔일의 후보 전체입니다.</p></details></section>';
    return html;
  }

  function csvCell(v) { var t = String(v == null ? '' : v); return /[",\n]/.test(t) ? '"' + t.replace(/"/g, '""') + '"' : t; }
  function saveCsv(name, header, lines) {
    var blob = new Blob(['\ufeff' + [header].concat(lines).join('\r\n')], { type: 'text/csv;charset=utf-8' });
    var url = URL.createObjectURL(blob), a = document.createElement('a');
    a.href = url; a.download = name; document.body.appendChild(a); a.click();
    setTimeout(function () { document.body.removeChild(a); URL.revokeObjectURL(url); }, 0);
  }
  function downloadActivity(kind) {
    var a = lastActivity;
    if (!a) return;
    var span = kind === 'decisions' ? reviewDay : orderDay;
    if (kind === 'orders' || kind === 'decisions') {
      var list = (a.orders || []).filter(function (o) { return String(o.ts || '').slice(0, 10) === span; }).reverse();
      var lines = list.map(function (o) {
        var d = o.decision || {};
        return [o.no, o.ts, o.code, o.name || krxName(o.code), o.side === 'BUY' ? '매수' : '매도', o.qty, o.price,
          ACT_REASON[o.reason] || o.reason, ACT_STATE[o.state] || o.state, SCANNER_LABEL[d.scanner] || d.scanner, d.scan_date,
          d.rank, d.ranked_total, d.base, d.entry_vs_base_pct, d.gain_pct, d.peak_gain_pct, d.confirm_hits, '엔진 주문', ''].map(csvCell).join(',');
      });
      if (kind === 'decisions') {
        (a.botOrders || []).filter(function (o) { return String(o.ts || '').slice(0, 10) === span; }).forEach(function (o) {
          lines.push(['', o.ts, o.code, o.name || krxName(o.code), '매도', o.qty, '', o.reason, o.status, '', '', '', '', '', '', '', '', '', '별도 매도봇', ''].map(csvCell).join(','));
        });
        (a.skips || []).filter(function (o) { return o.day === span; }).forEach(function (o) {
          lines.push(['', o.day, o.code, '', '미진입', '', '', o.reason, '', '', '', '', '', '', '', '', '', '', '미진입 사유', o.count].map(csvCell).join(','));
        });
      }
      saveCsv('autotrader-' + (kind === 'decisions' ? 'decisions' : 'orders') + '_' + span + '.csv', '번호,시각,종목코드,종목명,구분,수량,주문가,사유,상태,검색기,스캔일,후보순위,전체적격,기준가,진입대비%,손절당시%,최고수익%,연속확인,기록종류,횟수', lines);
      return;
    }
    var cand = a.candidates || {}, days = [{ scanDate: cand.scanDate, rows: cand.rows || [] }].concat(cand.history || []), lines = [];
    days.forEach(function (d) {
      if (!d.scanDate || d.scanDate !== cand.scanDate) return;
      (d.rows || []).forEach(function (r) {
        lines.push([d.scanDate, SCANNER_LABEL[r.scanner] || r.scanner, r.code, r.name || krxName(r.code), r.score == null ? '' : Math.round(r.score), r.basePrice, (r.reasons || []).join(' | ')].map(csvCell).join(','));
      });
    });
    saveCsv('autotrader-candidates_' + (cand.scanDate || 'unreceived') + '.csv', '스캔일,검색기,종목코드,종목명,점수,추천단가,선정이유', lines);
  }

  var CONFIRM = {
    start: '실계좌 자동매매 수동 중지를 해제합니다.\n\n09:00~14:00 이전에는 Runner를 다시 실행하고, 이후에는 다음 거래일 08:55 예약을 켭니다. 주문은 시간·계좌·위험 게이트 통과 시에만 가능합니다.\n계속할까요?',
    hold: '오늘(KST) 하루 동안 신규 매수를 보류합니다.\n\n보유 종목의 청산 점검은 막지 않으며, 이미 접수된 주문은 취소되지 않습니다. 자정이 지나면 자동으로 풀립니다.\n계속할까요?',
    resume: '오늘의 신규 매수 보류를 해제합니다.\n\n해제하면 서비스가 실행 중일 때 자체 게이트를 통과한 신규 매수가 나갈 수 있습니다.\n계속할까요?',
    stop: '자동 주문을 중지합니다.\n\n엔진 Runner를 정지하고 봇 매도도 차단합니다. 수동 시작 전까지 다음 거래일에도 차단을 유지하며, 예약 타이머를 끄도록 요청합니다. 이미 접수된 주문은 취소되지 않습니다.\n계속할까요?'
  };

  function normalizeTargetSymbol(value) {
    return value.trim().replace(/\s+/g, '').toLowerCase();
  }

  function targetSymbolMatches(query) {
    var key = normalizeTargetSymbol(query);
    if (!key || !global.KRX_MAP) return [];
    return Object.keys(global.KRX_MAP).map(function (name) {
      return { name: name, code: String(global.KRX_MAP[name]) };
    }).filter(function (row) {
      return /^[0-9]{6}$/.test(row.code) && (normalizeTargetSymbol(row.name).includes(key) || row.code.includes(key));
    }).sort(function (a, b) {
      return Number(b.code === key || normalizeTargetSymbol(b.name) === key)
        - Number(a.code === key || normalizeTargetSymbol(a.name) === key);
    }).slice(0, 12);
  }

  function resolveTargetSymbol(query) {
    var value = query.trim();
    var selected = value.match(/^(.*) · ([0-9]{6})$/);
    var key = normalizeTargetSymbol(selected ? selected[1] : value);
    return targetSymbolMatches(key).find(function (row) {
      return selected ? row.code === selected[2] && normalizeTargetSymbol(row.name) === key
        : row.code === key || normalizeTargetSymbol(row.name) === key;
    });
  }

  function updateTargetSymbols(form) {
    var input = form.elements.symbol;
    if (global.KRX_MAP) input.setCustomValidity('');
    form.querySelector('datalist').innerHTML = targetSymbolMatches(input.value).map(function (row) {
      return '<option value="' + esc(row.name + ' · ' + row.code) + '"></option>';
    }).join('');
  }

  function bindTargetSymbolSearch(form) {
    var input = form.elements.symbol;
    input.addEventListener('focus', function () { input.setCustomValidity(''); loadKrxMap(); updateTargetSymbols(form); });
    input.addEventListener('input', function () { input.setCustomValidity(''); updateTargetSymbols(form); });
    updateTargetSymbols(form);
  }

  // 금액 기준 주문: 투자금액 / 목표가를 내림한 주 수만 보낸다(주문 계약은 기존 qty 그대로).
  function targetQtyFromAmount(price, amount) {
    price = Number(price); amount = Number(amount);
    if (!(price > 0) || !(amount > 0)) return null;
    var qty = Math.floor(amount / price);
    return { qty: qty, cost: qty * price, rest: amount - qty * price };
  }

  var targetDraft = { symbol: '', price: '', qty: '', mode: 'amount', amount: '' };
  function targetCalcHtml(d) {
    var price = Number(d.price);
    if (d.mode === 'amount') {
      var r = targetQtyFromAmount(price, d.amount);
      if (!r) return '목표가와 투자금액을 넣으면 주문 수량을 계산합니다.';
      if (r.qty < 1) return '<span class="at-warn-text">투자금액이 목표가 1주보다 적습니다.</span>';
      return '주문 <b>' + fmtWon(r.qty) + '주</b> · 예상 주문금액 ' + fmtWon(r.cost) + '원 · 남는 금액 ' + fmtWon(r.rest) + '원';
    }
    var qty = Number(d.qty);
    return price > 0 && qty > 0 ? '예상 주문금액 <b>' + fmtWon(price * qty) + '원</b>' : '목표가와 수량을 넣으면 주문금액을 계산합니다.';
  }
  // 2026-11-20 주도주 조용한 눌림 전용 칸. 에이전트가 올린 실제 설정(flags.leaderPullback)만 표시하고,
  // 켜기·끄기·금액 변경은 leader-config 명령(에이전트가 설정 파일만 저장)으로 보낸다.
  var leaderDraft = null;
  function leaderHtml(c) {
    var vm = c.vm || {}, lp = c.received && (vm.flags || {}).leaderPullback;
    var head = '<div class="at-hd"><h3>주도주 조용한 눌림 칸</h3><span class="at-sub">검색기 매수후보 자동 매수 · 기존 단타·스윙 칸과 별도</span></div>';
    if (!(vm.capabilities || []).includes('leader-pullback-v1') || !lp) {
      return '<section class="at-card at-act">' + head + '<p class="at-empty">' + (c.received ? '에이전트가 아직 이 기능을 지원하지 않습니다(업데이트 대기).' : '상태 미수신') + '</p></section>';
    }
    if (!leaderDraft) leaderDraft = { perStock: lp.perStock, maxStocks: lp.maxStocks };
    var locked = busy || c.pending ? ' disabled' : '';
    var won = function (v) { return (v / 10000).toLocaleString('ko-KR') + '만 원'; };
    var perOpts = [100000, 200000, 300000, 500000, 700000, 1000000, 1500000, 2000000];
    if (perOpts.indexOf(leaderDraft.perStock) < 0) perOpts.push(leaderDraft.perStock);
    var state = lp.on ? '<b class="at-up">켜짐</b> · 조건에 맞으면 실계좌 매수' : '<b>꺼짐</b> · 매수하지 않음';
    if (lp.source === 'invalid') state += ' <span class="at-mute">(설정 파일 확인 필요 · 안전하게 꺼짐 처리)</span>';
    if (lp.envOn) state += ' <span class="at-mute">(서버 환경변수로 켜짐)</span>';
    var held = (lp.positions || []).length ? lp.positions.map(function (code) { return esc(code) + ' ' + esc(krxName(code) || ''); }).join(', ') : '없음';
    return '<section class="at-card at-act">' + head
      + '<div class="at-row"><span>상태</span><b>' + state + '</b></div>'
      + '<div class="at-row"><span>종목당 상한</span><b><select data-leader="perStock"' + locked + '>'
      + perOpts.sort(function (a, b) { return a - b; }).map(function (v) { return '<option value="' + v + '"' + (v === leaderDraft.perStock ? ' selected' : '') + '>' + won(v) + '</option>'; }).join('')
      + '</select></b></div>'
      + '<div class="at-row"><span>최대 종목 수</span><b><select data-leader="maxStocks"' + locked + '>'
      + [1, 2, 3].map(function (v) { return '<option value="' + v + '"' + (v === leaderDraft.maxStocks ? ' selected' : '') + '>' + v + '종목</option>'; }).join('')
      + '</select></b></div>'
      + '<div class="at-row"><span>매수</span><b>전 거래일 확정 후보 · 다음 거래일 지정가 · 기준가 +2% 이상이면 추격 안 함</b></div>'
      + '<div class="at-row"><span>매도</span><b>손절 -10% · +10% 도달 뒤 종가 60일선 이탈 시 다음 거래일 매도 · 최대 250거래일</b></div>'
      + '<div class="at-row"><span>이 칸 보유</span><b>' + held + '</b></div>'
      + '<div class="at-ctl-actions">'
      + '<button type="button" class="at-ctl-btn is-go" data-leader-set="on"' + locked + '>' + (lp.on ? '설정 저장' : '켜기') + '</button>'
      + '<button type="button" class="at-ctl-btn is-stop" data-leader-set="off"' + (lp.on && !busy && !c.pending ? '' : ' disabled') + '>끄기</button>'
      + (lp.on ? '' : '<button type="button" class="at-ctl-btn" data-leader-set="save"' + locked + '>꺼진 채 설정 저장</button>')
      + '</div>'
      + '<p class="at-note">켜면 다음 매수 점검부터 실계좌 주문이 나갈 수 있습니다. 수동 중지·당일 매수 보류·14:00 종료·계좌 승인 게이트는 그대로 적용됩니다. KOSPI가 60일선 아래인 날은 검색기가 매수후보를 내지 않습니다.</p>'
      + '</section>';
  }
  function targetBuyHtml(c) {
    var vm = c.vm || {};
    if (!(vm.capabilities || []).includes('target-buy-v1')) {
      return '<section class="at-card"><div class="at-hd"><h3>목표가 매수</h3></div><p class="at-empty">실계좌 목표가 매수 비활성</p></section>';
    }
    var locked = busy || c.pending ? ' disabled' : '';
    var amountMode = targetDraft.mode !== 'qty';
    var states = { WAIT: '감시 대기', CANCELLED: '취소', ATTEMPTED: '주문 확인 필요', ACK: '접수 · 체결 확인 전', UNKNOWN: '주문 확인 필요' };
    var rows = (vm.targetBuys || []).map(function (row) {
      return '<tr><td>' + actName(row) + '</td><td class="n">' + fmtPrice(row.price) + '</td><td class="n">' + esc(row.qty)
        + '</td><td>' + esc(states[row.state] || '확인 필요') + '</td><td>' + (row.state === 'WAIT'
          ? '<button type="button" class="at-mini" data-target-cancel="' + esc(row.code) + '"' + locked + '>조건 취소</button>' : '') + '</td></tr>';
    }).join('');
    return '<section class="at-card at-act"><div class="at-hd"><h3>목표가 매수</h3><span class="at-sub">당일 14:00 KST 만료</span></div>'
      + '<form class="at-dl" data-target-form><label>종목명·코드 <input name="symbol" list="at-target-symbols" autocomplete="off" placeholder="예: 삼성전자 또는 005930" required value="' + esc(targetDraft.symbol) + '"></label><datalist id="at-target-symbols"></datalist>'
      + '<label>목표가(원) <input name="price" type="number" min="1" max="10000000" step="1" required value="' + esc(targetDraft.price) + '"></label>'
      + '<label>주문 기준 <select name="mode"><option value="amount"' + (amountMode ? ' selected' : '') + '>금액</option><option value="qty"' + (amountMode ? '' : ' selected') + '>수량</option></select></label>'
      + '<label data-target-amount' + (amountMode ? '' : ' hidden') + '>투자금액(원) <input name="amount" type="number" min="1" max="1000000000" step="1" inputmode="numeric" required' + (amountMode ? '' : ' disabled') + ' value="' + esc(targetDraft.amount) + '"></label>'
      + '<label data-target-qty' + (amountMode ? ' hidden' : '') + '>수량(주) <input name="qty" type="number" min="1" max="100000" step="1" required' + (amountMode ? ' disabled' : '') + ' value="' + esc(targetDraft.qty) + '"></label>'
      + '<button class="at-mini" type="submit"' + locked + '>조건 등록</button>'
      + '<output class="at-target-calc" data-target-calc aria-live="polite">' + targetCalcHtml(targetDraft) + '</output></form>'
      + '<p class="at-note">목표가 이하에서 등록 가격으로 지정가 주문을 한 번 시도합니다. 금액 기준은 투자금액 ÷ 목표가를 내림한 주 수로 등록하며 수수료·세금은 빠져 있습니다. 조건 취소는 제출 전 감시만 취소합니다.</p>'
      + (rows ? '<div class="at-table-wrap"><table class="at-table"><thead><tr><th>종목</th><th>목표가</th><th>수량</th><th>상태</th><th>관리</th></tr></thead><tbody>' + rows + '</tbody></table></div>' : '')
      + '</section>';
  }

  // 2026-11-07 슬롯형+위험한도 배분 미리보기. PC 엔진 quant-autotrade/local_bot/live_sizing.py의 계산을 그대로 옮긴 읽기 전용 계산기다.
  // 서버로 아무것도 보내지 않고 엔진 설정도 바꾸지 않는다(설정 변경 경로는 별도 승인 뒤 구현).
  // 기본 입력은 현재 규칙(예산 100만·유보 10만·100만 원당 1종목·위험한도 끔)이다. 계산이 바뀌면 test/test_autotrader_allocation.cjs도 함께 고친다.
  var ALLOC_FLOOR_PCT = 5, ALLOC_UNKNOWN_PCT = 8, ALLOC_SAMPLE_PRICES = [10000, 100000, 500000, 1000000], ALLOC_SAMPLE_RANGES = [3, 8];
  var allocDraft = { budget: '1000000', reserve: '100000', slots: '', risk: '', carry: false };
  function allocPlan(d) {
    var budget = Math.floor(Number(d.budget)), reserve = Math.floor(Number(d.reserve) || 0);
    if (!(budget > 0) || reserve < 0 || reserve >= budget) return { error: '총예산은 유보현금보다 커야 합니다.' };
    var auto = d.slots === '' || d.slots == null, slots = auto ? Math.ceil(budget / 1000000) : Math.floor(Number(d.slots));
    if (!(slots >= 1 && slots <= 10)) return { error: '종목 수는 1~10 사이여야 합니다.' };
    var risk = d.risk === '' || d.risk == null ? null : Number(d.risk);
    if (risk !== null && !(risk > 0 && risk <= 10)) return { error: '위험한도는 0 초과 10% 이하로 넣습니다.' };
    return { budget: budget, reserve: reserve, slots: slots, auto: auto, perStock: Math.floor((budget - reserve) / slots),
      risk: risk, riskWon: risk ? Math.floor(budget * risk / 100) : null, carry: !!d.carry };
  }
  function allocSize(p, price, cash, committed, slotsUsed, rangePct) {
    var remaining = p.budget - p.reserve - committed, left = p.slots - slotsUsed;
    var out = { qty: 0, limit: null, move: null, worstLoss: null, reason: null };
    if (left <= 0) { out.reason = 'SLOTS_FULL'; return out; }
    var caps = { slot: p.carry ? Math.floor(remaining / left) : p.perStock, cash: cash - p.reserve, budget: remaining };
    if (p.risk) {
      out.move = Math.max(ALLOC_FLOOR_PCT, rangePct > 0 ? rangePct : ALLOC_UNKNOWN_PCT);
      caps.risk = Math.floor(p.riskWon * 100 / out.move);
    }
    out.limit = ['slot', 'cash', 'budget', 'risk'].filter(function (k) { return k in caps; })
      .reduce(function (a, k) { return caps[k] < caps[a] ? k : a; });
    out.qty = Math.floor(Math.max(caps[out.limit], 0) / price);
    if (out.qty < 1) { out.qty = 0; out.reason = 'ONE_SHARE_OVER_LIMIT'; return out; }
    out.worstLoss = Math.floor(out.qty * price * (out.move || ALLOC_FLOOR_PCT) / 100);
    return out;
  }
  var ALLOC_LIMITS = { slot: '종목 한도', cash: '주문가능현금', budget: '남은 예산', risk: '위험한도' };
  function allocTableHtml(d) {
    var p = allocPlan(d);
    if (p.error) return '<p class="at-note is-bad">' + esc(p.error) + '</p>';
    var head = '<p class="at-note at-note-top">최대 <b>' + p.slots + '종목</b>' + (p.auto ? '(100만 원당 1종목 자동)' : '') + ' · 종목당 최대 <b>' + fmtWon(p.perStock) + '원</b>'
      + (p.risk ? ' · 1종목 손절 시 예상 손실 최대 <b>' + fmtWon(p.riskWon) + '원</b>(예산의 ' + p.risk + '%)' : ' · 위험한도 끔') + '</p>';
    var ranges = p.risk ? ALLOC_SAMPLE_RANGES : [null];
    var rows = [];
    ALLOC_SAMPLE_PRICES.forEach(function (price) {
      ranges.forEach(function (range) {
        var r = allocSize(p, price, p.budget, 0, 0, range);
        rows.push('<tr><td class="n">' + fmtWon(price) + '원</td>' + (p.risk ? '<td class="n">' + range + '%</td>' : '')
          + (r.qty ? '<td class="n">' + fmtWon(r.qty) + '주</td><td class="n">' + fmtWon(r.qty * price) + '원</td><td class="n">' + fmtWon(r.worstLoss) + '원</td><td>' + ALLOC_LIMITS[r.limit] + '</td>'
            : '<td class="n">0주</td><td class="n">-</td><td class="n">-</td><td class="at-warn-text">건너뜀 · ' + ALLOC_LIMITS[r.limit] + '</td>') + '</tr>');
      });
    });
    return head + '<div class="at-table-wrap"><table class="at-table"><thead><tr><th>1주 가격</th>' + (p.risk ? '<th>평균 고저폭</th>' : '')
      + '<th>주수</th><th>투입</th><th>손절 시 예상 손실</th><th>묶인 한도</th></tr></thead><tbody>' + rows.join('') + '</tbody></table></div>';
  }
  function allocPreviewHtml() {
    var d = allocDraft;
    return '<section class="at-card at-act"><div class="at-hd"><h3>종목 배분 미리보기</h3><span class="at-sub">계산만 · 엔진 설정 변경 없음</span></div>'
      + '<form class="at-dl" data-alloc-form>'
      + '<label>총예산(원) <input name="budget" type="number" min="100000" max="1000000000" step="100000" inputmode="numeric" value="' + esc(d.budget) + '"></label>'
      + '<label>유보현금(원) <input name="reserve" type="number" min="0" max="100000000" step="10000" inputmode="numeric" value="' + esc(d.reserve) + '"></label>'
      + '<label>종목 수 <input name="slots" type="number" min="1" max="10" step="1" inputmode="numeric" placeholder="자동" value="' + esc(d.slots) + '"></label>'
      + '<label>위험한도(예산 %) <input name="risk" type="number" min="0.5" max="10" step="0.5" inputmode="decimal" placeholder="끔" value="' + esc(d.risk) + '"></label>'
      + '<label><input name="carry" type="checkbox"' + (d.carry ? ' checked' : '') + '> 남은 금액 다음 종목으로 이월</label>'
      + '</form><output data-alloc-out aria-live="polite">' + allocTableHtml(d) + '</output>'
      + '<p class="at-note">종목 한도 안에서 주수를 내림하고, 1주가 한도보다 비싸면 그 종목은 건너뜁니다. 위험한도를 켜면 손절선까지 밀렸을 때의 손실을 예산의 정한 비율로 묶습니다. 예상 불리 변동폭은 비상 손절 ' + ALLOC_FLOOR_PCT + '%와 최근 20봉 평균 고저폭 중 큰 값이며, 고저폭을 모르면(9Pay 단타 신호) ' + ALLOC_UNKNOWN_PCT + '%로 봅니다. 시세 공백(갭)에서는 손실이 더 커질 수 있고 수수료·세금은 빠져 있습니다. 표는 빈 계좌에서 첫 종목을 살 때 기준입니다.</p></section>';
  }

  function sendTargetCommand(body) {
    if (busy || !lastControl || lastControl.pending) return;
    busy = true;
    lastError = '';
    renderControl(lastControl);
    controlRequest('/autotrader/command', body).then(function () {
      if (body.action === 'target-add') targetDraft = { symbol: '', price: '', qty: '', mode: targetDraft.mode, amount: '' };
    }).catch(function () {
      lastError = '목표가 조건 요청을 보내지 못했습니다.';
      global.alert(lastError);
    }).then(function () {
      busy = false;
      refresh();
    });
  }

  // 계좌 현황 탭(2026-11-27). 잔고는 기존 장부 보유 종목+사이트 시세를 재사용하고, 서버가 아직 받지 않는 자료(예수금·미체결·체결내역)는 0이 아니라 '준비 중'으로 표시한다. 주문 기능은 없다.
  var ACCT_TABS = [['hts', '현황'], ['balance', '잔고'], ['deposit', '예수금'], ['pending', '미체결'], ['fills', '체결내역'], ['auto', '자동매매']];
  var acctTab = 'hts';
  // 2026-12-20 차트 화면 [매수]/[매도] 주문 창: ?order=buy|sell&code=…로 열리면(작은 새 창) 계좌 고르기와 그 종목의 매수/매도만 보이는 간결 화면을 그린다.
  // 새 주문 경로가 아니다. 기존 지정가 매수 폼·매도 확인창(종목코드 입력)·주문 허용(추가 계좌)·서버·에이전트 검증을 그대로 쓴다.
  var orderMode = (function () {
    try {
      var q = new URLSearchParams(global.location.search), side = q.get('order'), code = q.get('code') || '';
      if ((side === 'buy' || side === 'sell') && /^[0-9]{6}$/.test(code)) return { side: side, code: code, name: String(q.get('name') || '').slice(0, 40) };
    } catch (e) { /* 구형 브라우저 */ }
    return null;
  })();
  var orderDraft = { price: '', qty: '' }, orderFocused = false;
  if (orderMode) { try { document.documentElement.classList.add('at-order-popup'); document.title = (orderMode.name || orderMode.code) + ' 주문'; } catch (e) { /* */ } }
  function orderPopupHtml(c) {
    var extra = selectedExtra(c), ac = extra || c.account, d = orderMode, buy = d.side === 'buy';
    var html = '<section class="at-card at-act at-order-pop"><div class="at-hd at-subhead"><h3>' + esc(d.name || d.code) + ' <code>' + esc(d.code) + '</code></h3><span class="at-sub">' + acctAsOf(ac) + '</span></div>'
      + '<div class="at-pop-side" role="tablist" aria-label="주문 구분">'
      + '<button type="button" role="tab" class="at-pop-tab is-buy' + (buy ? ' is-on' : '') + '" aria-selected="' + buy + '" data-pop-side="buy">매수</button>'
      + '<button type="button" role="tab" class="at-pop-tab is-sell' + (buy ? '' : ' is-on') + '" aria-selected="' + !buy + '" data-pop-side="sell">매도</button></div>';
    if (!ac) return html + '<p class="at-empty">이 계좌의 증권사 조회를 아직 받지 못했습니다(장 시작 전·중지 중일 수 있음).</p></section>';
    html += permBarHtml(extra);
    var h = (ac.holdings || []).filter(function (x) { return x.code === d.code; })[0];
    if (!buy) {
      // 2026-12-21 사용자 지적("매도 버튼 정보가 나와야 매도를 하지, 몇 주 가지고 있는지도 안 보여"): 보유 수량·매도가능·매입가·손익은
      // 주문 허용 여부와 상관없이 매도 탭에 먼저 보여준다(예전엔 읽기 전용 계좌면 이 정보를 그리기 전에 끝났다). 주문 버튼만 허용 뒤에 연다.
      if (!h) return html + '<p class="at-empty">이 계좌에 보유하지 않은 종목입니다.</p>' + orderStatusHtml(c) + '</section>';
      var pnl = h.avg > 0 && h.price > 0 ? (h.price / h.avg - 1) * 100 : null;
      html += '<section class="at-kpi at-kpi-3"><div><small>보유</small><b>' + (h.qty == null ? '—' : fmtWon(h.qty) + '주') + '</b></div>'
        + '<div><small>매도가능</small><b>' + (h.sellable == null ? '—' : fmtWon(h.sellable) + '주') + '</b></div>'
        + '<div><small>현재가</small><b>' + (h.price > 0 ? fmtPrice(h.price) + '원' : '—') + '</b></div>'
        + '<div><small>매입가(평단)</small><b>' + (h.avg > 0 ? fmtPrice(h.avg) + '원' : '—') + '</b></div>'
        + '<div><small>평가 손익률</small><b class="' + (pnl == null ? '' : pnl > 0 ? 'at-up' : pnl < 0 ? 'at-down' : '') + '">' + (pnl == null ? '—' : (pnl > 0 ? '+' : '') + pnl.toFixed(2) + '%') + '</b></div>'
        + (h.locked_qty ? '<div><small>묶임(미체결)</small><b>' + fmtWon(h.locked_qty) + '주</b></div>' : '') + '</section>';
      if (!canOrderOn(extra)) return html + '<p class="at-note">읽기 전용 계좌입니다. 매도하려면 [주문 허용(오늘만)]을 누르세요.</p>' + orderStatusHtml(c) + '</section>';
    } else if (!canOrderOn(extra)) {
      return html + '<p class="at-note">읽기 전용 계좌입니다. 주문하려면 [주문 허용(오늘만)]을 누르세요.</p></section>';
    }
    if (buy) return html + orderFormHtml(ac, extra) + orderStatusHtml(c) + '</section>';
    if (capOn('manual-sell-v1') && h.sellable > 0) {
      html += '<button type="button" class="at-ctl-btn is-stop at-pop-sell" data-order-sell data-code="' + esc(h.code) + '" data-name="' + esc(h.name || d.name || '') + '" data-qty="' + h.sellable + '" data-price="' + (h.price > 0 ? h.price : 0) + '"' + (orderLocked() ? ' disabled' : '') + '>시장가 매도 (매도가능 ' + fmtWon(h.sellable) + '주)</button>';
    } else {
      html += '<p class="at-note">' + (capOn('manual-sell-v1') ? '매도가능 수량이 없습니다.' : '에이전트가 아직 웹 매도를 지원하지 않습니다.') + '</p>';
    }
    return html + orderStatusHtml(c) + '<p class="at-note">웹 매도는 시장가 전량, 웹 매수는 지정가만 지원합니다. 수동 주문은 평일 09:00~15:00에 접수됩니다.</p></section>';
  }
  function bindOrderPopup() {
    root.querySelectorAll('[data-pop-side]').forEach(function (b) {
      b.addEventListener('click', function () { orderMode.side = b.getAttribute('data-pop-side'); renderControl(lastControl); });
    });
    var form = root.querySelector('[data-order-form]');
    if (!form) return;
    form.elements.symbol.value = orderMode.code;
    form.elements.symbol.readOnly = true;
    ['price', 'qty'].forEach(function (k) {
      var el = form.elements[k];
      el.value = orderDraft[k];
      el.addEventListener('input', function () { orderDraft[k] = el.value; });
      if (el.value) el.dispatchEvent(new Event('input'));
    });
    if (!orderFocused) { orderFocused = true; form.elements.price.focus(); }
  }
  // 추가 계좌(2026-11-29): 에이전트가 올린 조회 전용 계좌. 선택하면 잔고·예수금·미체결만 보이고 주문·취소 버튼, 체결내역·자동매매 탭은 자동매매 계좌에서만 쓴다.
  var acctSel = '';
  function extraAccounts(c) { return (c && c.accounts) || []; }
  // 추가 계좌는 기본 읽기 전용이다. 에이전트가 올린 '오늘 주문 허용(granted)'이 켜진 계좌에서만 주문 버튼을 보인다(서버·에이전트도 다시 검사).
  function canOrderOn(extra) { return !extra || (capOn('extra-account-orders-v1') && extra.granted === true); }
  // 매수 폼은 주문 허용 전에도 보여 주고, [지정가 매수] 확인 시 허용을 자동으로 켠다(2026-12-21 사용자 지시). 매도·취소는 기존대로 허용 후에만.
  function buyFormOn(extra) { return canOrderOn(extra) || (!!extra && capOn('extra-account-orders-v1')); }
  function permBarHtml(extra) {
    if (!extra) return '';
    var on = canOrderOn(extra), unsupported = !capOn('extra-account-orders-v1');
    return '<div class="at-perm' + (on ? ' is-on' : '') + '"><span class="at-perm-state">' + esc(extra.label) + ' · ' + (on ? '오늘 주문 허용 중 (자정에 자동 해제)' : '읽기 전용') + '</span>'
      + (unsupported ? '<span class="at-mute">에이전트가 아직 추가 계좌 주문을 지원하지 않습니다.</span>'
        : on ? '<button type="button" class="at-mini" data-acct-revoke="' + esc(extra.label) + '"' + (orderLocked() ? ' disabled' : '') + '>주문 차단</button>'
          : '<button type="button" class="at-mini is-buy" data-acct-grant="' + esc(extra.label) + '"' + (orderLocked() ? ' disabled' : '') + '>주문 허용(오늘만)</button>') + '</div>';
  }
  // 현재가는 등락률과 같은 사이트 시세를 쓴다. 증권사 잔고 스냅샷 가격은 장 마감 뒤 오래돼 HTS와 어긋난다(2026-12-22 실계좌 확인). 시세 미수신이면 잔고 값.
  function livePrice(h) {
    var q = posQuotes.map[h.code];
    return q && Number(q.price) > 0 ? Number(q.price) : h.price;
  }
  function holdingTotals(ac) {
    var buy = 0, val = 0, n = 0;
    (ac.holdings || []).forEach(function (h) {
      n += 1;
      var price = livePrice(h);
      if (h.qty > 0 && h.avg > 0 && price > 0) { buy += h.avg * h.qty; val += h.qty * price; }
    });
    return { n: n, buy: buy, val: val };
  }
  // 잔고 요약(2026-12-22 사용자 지시: HTS 실시간 잔고 항목·배치). 실현손익·추정자산은 에이전트가 보내지 않아 '—'(0 아님)로 둔다.
  function htsKpiHtml(ac) {
    var t = holdingTotals(ac), pnl = t.buy > 0 ? t.val - t.buy : null, rate = t.buy > 0 ? (t.val / t.buy - 1) * 100 : null;
    var cell = function (label, value, cls) { return '<div><small>' + label + '</small><b' + (cls ? ' class="' + cls + '"' : '') + '>' + value + '</b></div>'; };
    return '<section class="at-kpi at-kpi-bal">' + cell('총매입', t.buy > 0 ? fmtWon(t.buy) : '—') + cell('총손익', pnl == null ? '—' : signed(pnl), tone(pnl)) + cell('실현손익', '—', 'is-none')
      + cell('총평가', t.val > 0 ? fmtWon(t.val) : '—') + cell('총수익률', rate == null ? '—' : pct(rate), tone(rate)) + cell('추정자산', '—') + '</section>';
  }
  function htsPanelHtml(c, extra, ac) {
    if (!ac) return pendingPanelHtml('계좌 현황', '증권사 계좌');
    return '<section class="at-card at-act"><div class="at-hd at-subhead"><h3>' + esc(extra ? extra.label : '자동매매') + '</h3><span class="at-sub">' + acctAsOf(ac) + ' · 주문가능 ' + (ac.orderable == null ? '—' : fmtWon(ac.orderable) + '원') + '</span></div>'
      + htsKpiHtml(ac) + '<div class="at-hts"><div class="at-hts-main">'
      + '<h4 class="at-hts-h">보유 잔고</h4>' + brokerBalanceHtml(ac, extra)
      + '<h4 class="at-hts-h">미체결</h4>' + pendingTableHtml(ac, extra) + '</div>'
      + '<aside class="at-hts-side">' + permBarHtml(extra) + '<h4 class="at-hts-h">주문</h4>'
      + (buyFormOn(extra) ? orderFormHtml(ac, extra) + orderStatusHtml(lastControl) : '<p class="at-note">읽기 전용 계좌입니다. 주문하려면 위의 [주문 허용(오늘만)]을 누르세요.</p>')
      + '</aside></div></section>';
  }
  function selectedExtra(c) {
    var list = extraAccounts(c);
    for (var i = 0; i < list.length; i++) if (list[i].label === acctSel) return list[i];
    return null;
  }
  function pendingPanelHtml(title, what) {
    return '<section class="at-card at-act"><div class="at-hd at-subhead"><h3>' + esc(title) + '</h3><span class="at-sub">준비 중</span></div>'
      + '<p class="at-empty">' + esc(what) + ' 자료를 아직 서버가 받지 못해 표시하지 않습니다(— 는 0이 아니라 미수신). 에이전트 연동이 추가되면 이 탭에 나타납니다.</p></section>';
  }
  function acctAsOf(ac) {
    return ac ? '증권사 조회 ' + esc(String(ac.asOf || '').slice(11, 19) || '-') + (ac.stale ? ' · 오래됨(장 시작 전·중지 중일 수 있음)' : '') : '';
  }
  function brokerBalanceHtml(ac, extra) {
    var rows = ac.holdings || [];
    if (rows.length) loadPositionQuotes(rows); // 등락률(당일)은 잔고 응답에 없어 사이트 시세를 쓴다
    var body = rows.map(function (h) {
      var price = livePrice(h);
      var ok = h.qty > 0 && h.avg > 0 && price > 0, v = h.qty > 0 && price > 0 ? h.qty * price : null;
      var cost = h.qty > 0 && h.avg > 0 ? h.qty * h.avg : null;
      var pnl = ok ? (price - h.avg) * h.qty : null, rate = ok ? (price / h.avg - 1) * 100 : null;
      var q = posQuotes.map[h.code], chg = q && q.changeRate != null && isFinite(Number(q.changeRate)) ? Number(q.changeRate) : null;
      var sell = canOrderOn(extra) && capOn('manual-sell-v1') && h.sellable > 0 ? '<button type="button" class="at-mini is-sell" data-order-sell data-code="' + esc(h.code) + '" data-name="' + esc(h.name || '') + '" data-qty="' + h.sellable + '" data-price="' + (price > 0 ? price : 0) + '"' + (orderLocked() ? ' disabled' : '') + '>매도</button>' : '';
      return '<tr><td' + (q && q.market === 'KOSDAQ' ? ' class="is-kosdaq"' : '') + '>' + actName(h) + '</td><td class="n">' + fmtPrice(h.avg) + '</td>'
        + '<td class="n ' + (chg == null ? '' : tone(chg)) + '">' + fmtPrice(price) + '</td>'
        + '<td class="n ' + (chg == null ? '' : tone(chg)) + '">' + (chg == null ? '-' : pct(chg)) + '</td>'
        + '<td class="n">' + (v == null ? '-' : fmtWon(v)) + '</td>'
        + '<td class="n ' + tone(pnl) + '">' + signed(pnl) + '</td><td class="n ' + tone(rate) + '">' + pct(rate) + '</td>'
        + '<td class="n">' + (h.qty == null ? '-' : fmtWon(h.qty)) + '</td>'
        + '<td class="n">' + (cost == null ? '-' : fmtWon(cost)) + '</td><td>' + sell + '</td></tr>';
    }).join('');
    return '<div class="at-table-wrap"><table class="at-table at-pos at-bal"><thead><tr><th>종목명</th><th class="n">매입가</th><th class="n is-hl">현재가</th><th class="n is-hl">등락률</th><th class="n is-hl">평가금액</th><th class="n">평가손익</th><th class="n">수익률</th><th class="n">보유수량</th><th class="n is-hl">매입금액</th><th>주문</th></tr></thead><tbody>'
      + (body || '<tr><td colspan="10" class="at-empty">보유 종목이 없습니다.</td></tr>') + '</tbody></table></div>'
      + (body ? '<p class="at-note">평가손익·수익률은 수수료·세금 제외라 HTS와 조금 다를 수 있습니다. 실현손익·추정자산(—)은 아직 수신하지 않습니다.</p>' : '');
  }
  function pendingTableHtml(ac, extra) {
    var rows = ac.pending || [];
    if (!rows.length) return '<p class="at-empty">미체결 주문이 없습니다.</p>';
    return '<div class="at-table-wrap"><table class="at-table at-pos"><thead><tr><th>종목</th><th>구분</th><th class="n">주문가</th><th class="n">주문수량</th><th class="n">미체결</th><th>상태</th><th>시각</th><th>주문</th></tr></thead><tbody>'
      + rows.map(function (o) {
        return '<tr><td>' + actName(o) + '</td><td>' + esc(o.side || '-') + '</td><td class="n">' + fmtPrice(o.price) + '</td><td class="n">' + (o.qty == null ? '-' : fmtWon(o.qty)) + '</td><td class="n">' + (o.remain == null ? '-' : fmtWon(o.remain)) + '</td><td>' + esc(o.status || '-') + '</td><td>' + esc(o.time || '-') + '</td><td>' + (canOrderOn(extra) && capOn('manual-cancel-v1') ? '<button type="button" class="at-mini" data-order-cancel data-code="' + esc(o.code) + '" data-name="' + esc(o.name || '') + '"' + (orderLocked() ? ' disabled' : '') + '>취소</button>' : '') + '</td></tr>';
      }).join('') + '</tbody></table></div>';
  }
  function fillsPanelHtml(c) {
    var a = c.activity || {}, rows = (a.orders || []).filter(function (o) { return o.status === 'FILLED'; });
    return '<section class="at-card at-act"><div class="at-hd at-subhead"><h3>체결내역</h3><span class="at-sub">엔진 장부에서 체결 확인된 주문 · 사용자가 증권사에서 직접 낸 주문은 포함되지 않습니다</span></div>'
      + (rows.length ? orderTable(rows.slice(0, 50)) : '<p class="at-empty">체결 확인된 주문 기록이 없거나 아직 수신되지 않았습니다.</p>') + '</section>';
  }
  function balancePanelHtml(a, ac, extra) {
    if (ac) {
      return '<section class="at-card at-act"><div class="at-hd at-subhead"><h3>보유 잔고</h3><span class="at-sub">' + acctAsOf(ac) + '</span></div>' + htsKpiHtml(ac) + (buyFormOn(extra) ? orderFormHtml(ac, extra) + orderStatusHtml(lastControl) : permBarHtml(extra)) + brokerBalanceHtml(ac, extra)
        + '<p class="at-note">' + (extra ? '이 계좌는 자동매매를 하지 않고 수동 주문만 가능합니다(기본은 읽기 전용). ' : '증권사 기준 잔고입니다(엔진이 이미 조회한 값, 추가 호출 없음). ') + '매입가·현재가는 증권사 응답 그대로입니다.</p></section>';
    }
    var positions = (a && a.positions) || [];
    if (!global.KRX_MAP && positions.some(function (r) { return r && r.code && !r.name; })) loadKrxMap();
    if (positions.length) loadPositionQuotes(positions);
    return '<section class="at-card at-act"><div class="at-hd at-subhead"><h3>보유 잔고</h3><span class="at-sub">장부의 열린 포지션 · 현재가는 사이트 시세 · 조회 전용</span></div>'
      + (positions.length ? positionsHtml(positions, posQuotes.map) : '<p class="at-empty">열린 보유 종목이 없거나 에이전트가 아직 내역을 올리지 않았습니다.</p>')
      + '<p class="at-note">매입가는 장부 추정값이며 증권사 HTS 잔고와 다를 수 있습니다. 예수금·평가손익 정확값은 준비 중입니다.</p></section>';
  }
  function acctPickerHtml(c) {
    var list = extraAccounts(c);
    if (!list.length) return '';
    var names = [''].concat(list.map(function (x) { return x.label; }));
    // 표시 순서: 일반 → ISA → 자동매매(2026-12-21 사용자 지시). 목록에 없는 계좌는 그 뒤, 자동매매는 맨 끝.
    var ORDER = ['일반', 'ISA'], rank = function (n) { if (n === '') return 999; var i = ORDER.indexOf(n); return i < 0 ? 100 : i; };
    names.sort(function (a, b) { return rank(a) - rank(b); });
    // 계좌 고르기(알약)와 아래 메뉴 탭(밑줄)을 모양·이름표로 구분한다(2026-12-01 사용자 지시).
    return '<div class="at-acct-row"><span class="at-acct-label" id="at-acct-label">계좌</span><div class="at-acct-pick" role="tablist" aria-labelledby="at-acct-label">' + names.map(function (n) {
      return '<button type="button" role="tab" class="at-acct-chip' + (acctSel === n ? ' is-on' : '') + '" aria-selected="' + (acctSel === n) + '" data-acct-sel="' + esc(n) + '">' + esc(n || '자동매매') + '</button>';
    }).join('') + '</div></div>';
  }
  function acctTabsHtml(c) {
    var tabs = selectedExtra(c) ? ACCT_TABS.slice(0, 4) : ACCT_TABS;
    return acctPickerHtml(c) + '<div class="at-tabs" role="tablist">' + tabs.map(function (t) {
      return '<button type="button" role="tab" class="at-tab' + (acctTab === t[0] ? ' is-on' : '') + '" aria-selected="' + (acctTab === t[0]) + '" data-acct-tab="' + t[0] + '">' + t[1] + '</button>';
    }).join('') + '</div>';
  }
  function acctBodyHtml(c) {
    var extra = selectedExtra(c), ac = extra || c.account;
    if (acctTab === 'fills' || acctTab === 'auto') { if (extra) acctTab = 'hts'; }
    if (acctTab === 'hts') return htsPanelHtml(c, extra, ac);
    if (acctTab === 'balance') return balancePanelHtml(c.activity, ac, extra);
    if (acctTab === 'deposit') {
      if (!ac) return pendingPanelHtml('예수금', '예수금·주문가능금액');
      return '<section class="at-card at-act"><div class="at-hd at-subhead"><h3>예수금</h3><span class="at-sub">' + acctAsOf(ac) + '</span></div>'
        + '<section class="at-kpi at-kpi-one"><div><small>주문가능금액(100% 증거금)</small><b>' + (ac.orderable == null ? '—' : fmtWon(ac.orderable) + '원') + '</b></div></section>'
        + '<p class="at-note">엔진 매수 판단에 쓰는 주문가능금액입니다. 총 예수금·D+2 예수금·출금가능액은 아직 조회하지 않아 표시하지 않습니다.</p></section>';
    }
    if (acctTab === 'pending') {
      if (!ac) return pendingPanelHtml('미체결', '미체결 주문');
      return '<section class="at-card at-act"><div class="at-hd at-subhead"><h3>미체결</h3><span class="at-sub">' + acctAsOf(ac) + '</span></div>' + (canOrderOn(extra) ? orderStatusHtml(lastControl) : permBarHtml(extra)) + pendingTableHtml(ac, extra) + '</section>';
    }
    if (acctTab === 'fills') return fillsPanelHtml(c);
    return controlHtml(c) + activityHtml(c.activity) + targetBuyHtml(c);
  }

  // ---- 웹 수동 주문(2026-11-27): 지정가 매수·보유 매도·미체결 취소. 서버·에이전트가 capability·시간(평일 09:00~15:00)·주문가능금액을 다시 검증한다. ----
  function capOn(name) { return ((lastControl && lastControl.vm && lastControl.vm.capabilities) || []).indexOf(name) >= 0; }
  function orderLocked() { return busy || !!(lastControl && lastControl.pending); }
  function orderStatusHtml(c) {
    var lc = c && c.lastCommand;
    if (!lc || ['buy', 'sell', 'cancel', 'account-grant', 'account-revoke'].indexOf(lc.action) < 0) return '';
    var names = { buy: '지정가 매수', sell: '매도', cancel: '미체결 취소', 'account-grant': '주문 허용', 'account-revoke': '주문 차단' }, res = { ACCEPTED: '접수(봇 처리 대기)', DONE: '완료', FAILED: '실패', EXPIRED: '미처리' };
    return '<p class="at-note">최근 주문 요청: ' + (lc.acct ? esc(lc.acct) + ' ' : '') + esc(names[lc.action]) + (lc.code ? ' ' + esc(lc.code) : '') + ' · ' + esc(res[lc.result] || lc.result || '-')
      + (lc.reason ? ' · ' + esc(lc.reason) : '') + '</p>';
  }
  function orderFormHtml(ac, extra) {
    if (!capOn('manual-buy-v1')) return '<p class="at-note">웹 지정가 매수는 에이전트에서 아직 켜지지 않았습니다(관리자 설정 후 사용).</p>';
    var dis = orderLocked() ? ' disabled' : '';
    return '<form class="at-dl at-order-form" data-order-form><label>종목명·코드 <input name="symbol" list="at-order-symbols" autocomplete="off" placeholder="예: 삼성전자 또는 005930" required></label>'
      + '<datalist id="at-order-symbols"></datalist>'
      + '<label>매수가(원) <input name="price" type="number" min="1" max="10000000" step="1" required></label>'
      + '<label>수량(주) <input name="qty" type="number" min="1" max="100000" step="1" required></label>'
      + '<button class="at-mini is-buy" type="submit"' + dis + '>지정가 매수</button>'
      + '<output class="at-target-calc" data-order-calc aria-live="polite">주문가능 ' + (ac && ac.orderable != null ? fmtWon(ac.orderable) + '원' : '확인 안 됨') + '</output></form>'
      + (extra ? '<p class="at-note"><b>' + esc(extra.label) + '</b> 계좌로 주문합니다.</p>' : '')
      + '<p class="at-note">주문가능금액 이내의 지정가 매수만 가능하며 수동 주문은 평일 09:00~15:00에 접수됩니다. 자동매매 시간 규칙(14:00)과 별개입니다.</p>';
  }
  function openOrderModal(spec) {
    var back = document.createElement('div');
    back.className = 'at-modal-back';
    back.innerHTML = '<div class="at-modal" role="dialog" aria-modal="true" aria-label="' + esc(spec.title) + '"><h3>' + esc(spec.title) + '</h3>'
      + '<p><b>' + esc(spec.name || spec.code) + '</b> <code>' + esc(spec.code) + '</code></p><p>' + spec.lines + '</p>'
      + '<p class="at-warn-text">' + esc(spec.warn) + '</p>'
      + '<p><label>확인을 위해 종목코드 6자리를 입력하세요 <input type="text" inputmode="numeric" maxlength="6" autocomplete="off" data-modal-code></label></p>'
      + '<div class="at-modal-act"><button type="button" class="at-mini" data-modal-cancel>취소</button>'
      + '<button type="button" class="at-ctl-btn is-stop" data-modal-ok disabled>' + esc(spec.okText) + '</button></div></div>';
    document.body.appendChild(back);
    var input = back.querySelector('[data-modal-code]'), ok = back.querySelector('[data-modal-ok]');
    function close() { document.removeEventListener('keydown', onKey); if (back.parentNode) back.parentNode.removeChild(back); }
    function onKey(e) { if (e.key === 'Escape') close(); }
    input.addEventListener('input', function () { ok.disabled = input.value.trim() !== spec.code; });
    document.addEventListener('keydown', onKey);
    back.addEventListener('click', function (e) { if (e.target === back) close(); });
    back.querySelector('[data-modal-cancel]').addEventListener('click', close);
    input.focus();
    ok.addEventListener('click', function () {
      if (ok.disabled || busy) return;
      close();
      busy = true; lastError = ''; renderControl(lastControl);
      ensureGranted(spec.body.acct).then(function () { return controlRequest('/autotrader/command', spec.body); }).catch(function (e) {
        lastError = e && e.message === 'grant-timeout' ? '주문 허용이 아직 반영되지 않았습니다. 잠시 뒤 다시 매수하세요.'
          : e && e.status === 409 ? '서버가 주문을 거부했습니다(시간·주문가능금액·상태 확인).' : '요청을 보내지 못했습니다.';
        global.alert(lastError);
      }).then(function () { busy = false; refresh(); });
    });
  }
  // 추가 계좌가 아직 주문 허용이 아니면 허용 명령을 먼저 보내고, 에이전트가 반영할 때까지 상태를 확인한 뒤 주문을 보낸다.
  function ensureGranted(label) {
    var extra = label ? selectedExtra(lastControl) : null;
    if (!extra || extra.granted === true) return Promise.resolve();
    return controlRequest('/autotrader/command', { action: 'account-grant', acct: label }).then(function () {
      var tries = 0;
      return new Promise(function (resolve, reject) {
        (function poll() {
          controlRequest('/autotrader/status').then(function (c) {
            lastControl = c;
            var ex = selectedExtra(c);
            if (ex && ex.granted === true) return resolve();
            if (++tries >= 12) return reject(new Error('grant-timeout'));
            setTimeout(poll, 2000);
          }).catch(reject);
        })();
      });
    });
  }
  function withAcct(body) {
    var extra = selectedExtra(lastControl);
    if (extra) body.acct = extra.label;
    return body;
  }
  function acctTag() { var extra = selectedExtra(lastControl); return extra ? '[' + extra.label + '] ' : ''; }
  function sendAcctCommand(body) {
    busy = true; lastError = ''; renderControl(lastControl);
    controlRequest('/autotrader/command', body).catch(function (e) {
      lastError = e && e.status === 409 ? '서버가 요청을 거부했습니다(상태·시간 확인).' : '요청을 보내지 못했습니다.';
      global.alert(lastError);
    }).then(function () { busy = false; refresh(); });
  }
  function bindOrderControls() {
    root.querySelectorAll('[data-acct-grant]').forEach(function (b) {
      b.addEventListener('click', function () {
        var label = b.getAttribute('data-acct-grant');
        if (global.confirm(label + ' 계좌의 수동 주문을 오늘 자정까지 허용합니다.\n실계좌로 매수·매도·취소가 나갈 수 있습니다. 허용할까요?')) sendAcctCommand({ action: 'account-grant', acct: label });
      });
    });
    root.querySelectorAll('[data-acct-revoke]').forEach(function (b) {
      b.addEventListener('click', function () { sendAcctCommand({ action: 'account-revoke', acct: b.getAttribute('data-acct-revoke') }); });
    });
    root.querySelectorAll('[data-order-sell]').forEach(function (b) {
      b.addEventListener('click', function () {
        var d = b.dataset, qty = Number(d.qty) || 0, price = Number(d.price) || 0;
        openOrderModal({ title: acctTag() + '실계좌 시장가 매도 확인', code: d.code, name: d.name,
          lines: '매도 수량 <b>' + fmtWon(qty) + '주(매도가능 전량)</b>' + (price > 0 ? ' · 현재가 ' + fmtPrice(price) + '원 기준 약 ' + fmtWon(price * qty) + '원' : ''),
          warn: '시장가로 즉시 주문하며 취소할 수 없습니다. 수수료·세금이 발생합니다. 엔진 장부 종목은 서버가 전량만 받습니다.', okText: '시장가 매도 실행',
          body: withAcct({ action: 'sell', code: d.code, qty: qty }) });
      });
    });
    root.querySelectorAll('[data-order-cancel]').forEach(function (b) {
      b.addEventListener('click', function () {
        openOrderModal({ title: acctTag() + '미체결 주문 취소 확인', code: b.dataset.code, name: b.dataset.name, lines: '이 종목의 미체결 주문을 모두 취소합니다.',
          warn: '이미 체결된 수량은 취소되지 않습니다.', okText: '미체결 전부 취소', body: withAcct({ action: 'cancel', code: b.dataset.code }) });
      });
    });
    var form = root.querySelector('[data-order-form]');
    if (form) {
      bindTargetSymbolSearch(form);
      loadKrxMap();
      var calc = form.querySelector('[data-order-calc]'), ac = selectedExtra(lastControl) || (lastControl && lastControl.account);
      var upd = function () {
        var p = Number(form.elements.price.value), q = Number(form.elements.qty.value);
        calc.textContent = p > 0 && q > 0 ? '주문금액 ' + fmtWon(p * q) + '원' + (ac && ac.orderable != null ? ' / 주문가능 ' + fmtWon(ac.orderable) + '원' + (p * q > ac.orderable ? ' (초과)' : '') : '')
          : '주문가능 ' + (ac && ac.orderable != null ? fmtWon(ac.orderable) + '원' : '확인 안 됨');
      };
      form.elements.price.addEventListener('input', upd); form.elements.qty.addEventListener('input', upd);
      form.addEventListener('submit', function (e) {
        e.preventDefault();
        var stock = resolveTargetSymbol(form.elements.symbol.value), p = Number(form.elements.price.value), q = Number(form.elements.qty.value);
        if (!stock) { form.elements.symbol.setCustomValidity('검색 결과에서 종목을 선택하거나 정확한 종목명·코드를 입력하세요.'); form.elements.symbol.reportValidity(); return; }
        if (!(p >= 1 && q >= 1 && Number.isInteger(p) && Number.isInteger(q))) return;
        if (ac && ac.orderable != null && p * q > ac.orderable) { global.alert('주문가능금액(' + fmtWon(ac.orderable) + '원)을 초과합니다.'); return; }
        openOrderModal({ title: acctTag() + '실계좌 지정가 매수 확인', code: stock.code, name: stock.name,
          lines: fmtPrice(p) + '원 × ' + fmtWon(q) + '주 = <b>' + fmtWon(p * q) + '원</b> (지정가)',
          warn: '실계좌로 지정가 매수 주문을 보냅니다. 체결 여부는 미체결·잔고 탭에서 확인하세요. 인버스·레버리지·현금성 ETF는 거부됩니다.', okText: '지정가 매수 실행',
          body: withAcct({ action: 'buy', code: stock.code, price: p, qty: q }) });
      });
    }
  }

  function renderControl(c) {
    lastControl = c;
    if (gateMode) return;   // 잠금 화면 위에 계좌 내용을 그리지 않는다
    var scroll = global.pageYOffset;
    lastActivity = c.activity;
    // 2026-11-20 사용자 지시("사용자 측면에서 불편, 없어도 된다"): 주도주 조용한 눌림 칸 카드는 화면에서 뺀다. 칸은 내부 설정으로 켜져 자동 매수·매도한다.
    // leaderHtml·leader-config 명령 경로는 보존(다시 표시하거나 설정을 바꿀 때 재사용).
    root.innerHTML = lockBarHtml() + (orderMode
      ? (acctPickerHtml(c) || '<div class="at-acct-row"><span class="at-acct-label">계좌</span><span class="at-acct-chip is-on">자동매매</span></div>') + orderPopupHtml(c)
      : acctTabsHtml(c) + acctBodyHtml(c));
    bindLockBar();
    root.querySelectorAll('[data-acct-sel]').forEach(function (b) {
      b.addEventListener('click', function () { acctSel = b.getAttribute('data-acct-sel') || ''; renderControl(lastControl); });
    });
    root.querySelectorAll('[data-acct-tab]').forEach(function (b) {
      b.addEventListener('click', function () { acctTab = b.getAttribute('data-acct-tab'); renderControl(lastControl); });
    });
    bindOrderControls();
    if (orderMode) bindOrderPopup();
    var targetForm = root.querySelector('[data-target-form]');
    if (targetForm) {
      bindTargetSymbolSearch(targetForm);
      loadKrxMap();
      var syncTargetMode = function () {
        var amountMode = targetDraft.mode !== 'qty';
        targetForm.querySelector('[data-target-amount]').hidden = !amountMode;
        targetForm.querySelector('[data-target-qty]').hidden = amountMode;
        targetForm.elements.amount.disabled = !amountMode;
        targetForm.elements.qty.disabled = amountMode;
      };
      var onTargetInput = function (event) {
        if (!event.target.name) return;
        targetDraft[event.target.name] = event.target.value;
        if (event.target.name === 'mode') syncTargetMode();
        targetForm.querySelector('[data-target-calc]').innerHTML = targetCalcHtml(targetDraft);
      };
      targetForm.addEventListener('input', onTargetInput);
      targetForm.addEventListener('change', onTargetInput);
      targetForm.addEventListener('submit', function (event) {
        event.preventDefault();
        var input = targetForm.elements.symbol;
        var stock = resolveTargetSymbol(input.value);
        if (!stock) {
          input.setCustomValidity(global.KRX_MAP ? '검색 결과에서 종목을 선택하거나 정확한 종목명·코드를 입력하세요.' : '종목 사전을 아직 불러오지 못했습니다.');
          input.reportValidity();
          return;
        }
        var price = Number(targetForm.elements.price.value), qty = Number(targetForm.elements.qty.value), basis = '';
        if (targetDraft.mode !== 'qty') {
          var amountInput = targetForm.elements.amount, plan = targetQtyFromAmount(price, amountInput.value);
          if (!plan || plan.qty < 1 || plan.qty > 100000) {
            amountInput.setCustomValidity(plan && plan.qty > 100000 ? '한 번에 100,000주까지 등록할 수 있습니다.' : '투자금액이 목표가 1주보다 적습니다.');
            amountInput.reportValidity();
            amountInput.setCustomValidity('');
            return;
          }
          qty = plan.qty;
          basis = '투자금액 ' + fmtWon(Number(amountInput.value)) + '원 기준 · ';
        }
        if (global.confirm(stock.name + ' (' + stock.code + ') · ' + basis + fmtWon(price) + '원 × ' + fmtWon(qty) + '주 = 약 ' + fmtWon(price * qty) + '원\n목표가 조건을 등록할까요? 조건이 맞으면 실계좌 주문이 제출됩니다.')) {
          sendTargetCommand({ action: 'target-add', code: stock.code, price: price, qty: qty });
        }
      });
    }
    root.querySelectorAll('[data-target-cancel]').forEach(function (button) {
      button.addEventListener('click', function () {
        sendTargetCommand({ action: 'target-cancel', code: button.getAttribute('data-target-cancel') });
      });
    });
    var day = root.querySelector('[data-trade-day]');
    if (day) day.addEventListener('change', function () { if (day.value) reviewDay = day.value; renderControl(lastControl); });
    var orderDate = root.querySelector('[data-order-day]');
    if (orderDate) orderDate.addEventListener('change', function () { if (orderDate.value) orderDay = orderDate.value; renderControl(lastControl); });
    root.querySelectorAll('[data-act-dl]').forEach(function (button) {
      button.addEventListener('click', function (event) { event.stopPropagation(); downloadActivity(button.getAttribute('data-act-dl')); });
    });
    var decisionToggle=root.querySelector('[data-decision-toggle]');
    if(decisionToggle)decisionToggle.addEventListener('click',function(){activityOpen.decisions=activityOpen.decisions === false;root.querySelector('[data-decision-body]').hidden=!activityOpen.decisions;decisionToggle.textContent=activityOpen.decisions?'접기':'펼치기';decisionToggle.setAttribute('aria-expanded',String(activityOpen.decisions));});
    root.querySelectorAll('[data-act-more]').forEach(function (more) {
      more.addEventListener('toggle', function () { activityOpen[more.getAttribute('data-act-more')] = more.open; });
    });
    root.querySelectorAll('[data-pos-sell],[data-pos-drop]').forEach(function (button) {
      button.addEventListener('click', function () { openPositionModal(button.hasAttribute('data-pos-sell') ? 'sell' : 'drop', button.dataset); });
    });
    root.querySelectorAll('[data-leader]').forEach(function (sel) {
      sel.addEventListener('change', function () { if (leaderDraft) leaderDraft[sel.getAttribute('data-leader')] = Number(sel.value); });
    });
    root.querySelectorAll('[data-leader-set]').forEach(function (button) {
      button.addEventListener('click', function () {
        var mode = button.getAttribute('data-leader-set'), lp = ((lastControl || {}).vm || {}).flags || {};
        lp = lp.leaderPullback || {};
        var on = mode === 'on' ? true : mode === 'off' ? false : !!lp.on;
        var d = leaderDraft || { perStock: lp.perStock, maxStocks: lp.maxStocks };
        var amount = (d.perStock / 10000).toLocaleString('ko-KR') + '만 원 · ' + d.maxStocks + '종목';
        var msg = mode === 'on' && !lp.on
          ? '주도주 조용한 눌림 칸을 켭니다(' + amount + ').\n\n다음 매수 점검부터 조건에 맞는 종목을 실계좌로 매수할 수 있습니다. 계속할까요?'
          : mode === 'off' ? '주도주 조용한 눌림 칸을 끕니다.\n\n새 매수만 멈추며, 이미 산 종목은 이 칸의 매도 기준으로 계속 관리합니다. 계속할까요?'
            : '설정을 저장합니다(' + amount + (on ? ', 켜진 상태 유지' : ', 꺼진 상태') + '). 계속할까요?';
        if (busy || !global.confirm(msg)) return;
        busy = true; lastError = ''; renderControl(lastControl);
        controlRequest('/autotrader/command', { action: 'leader-config', on: on, perStock: d.perStock, maxStocks: d.maxStocks }).catch(function (e) {
          lastError = e && e.status === 403 ? '관리자 Google 로그인이 필요합니다.' : e && e.status === 409 ? '서버가 명령을 거부했습니다. 아래 사유를 확인하세요.' : '명령을 보내지 못했습니다.';
        }).then(function () { busy = false; leaderDraft = null; refresh(); });
      });
    });
    root.querySelectorAll('[data-ctl]').forEach(function (button) {
      button.addEventListener('click', function () {
        var action = button.getAttribute('data-ctl');
        if (busy || !global.confirm(CONFIRM[action])) return;
        busy = true; lastError = ''; renderControl(lastControl);
        controlRequest('/autotrader/command', { action: action }).catch(function (e) {
          lastError = e && e.status === 403 ? '관리자 Google 로그인이 필요합니다.' : e && e.status === 409 ? '서버가 명령을 거부했습니다. 아래 사유를 확인하세요.' : '명령을 보내지 못했습니다.';
        }).then(function () { busy = false; refresh(); });
      });
    });
    global.scrollTo(0, scroll);
  }

  /* ───────────── 계좌관리 비밀번호 잠금(2026-12-04 사용자 지시) ─────────────
   * 서버(/autotrader/lock)가 판정한다. 잠겨 있으면 /autotrader/status·command가 423을 주며 계좌 내용은 받지 않는다.
   * gateMode: '' = 잠금 해제됨, 'setup' = 최초 설정, 'unlock' = 입력, 'change' = 변경. 비밀번호는 화면·저장소에 남기지 않는다. */
  var gateMode = '';
  var gateMsg = '';
  var gateBusy = false;
  var GATE_ERR = { 401: '비밀번호가 맞지 않습니다. 5번 틀리면 15분 동안 잠깁니다.', 429: '여러 번 틀렸거나 너무 자주 시도해 잠시 잠겼습니다. 15분 뒤 다시 시도해 주세요.',
    409: '이미 비밀번호가 설정되어 있습니다. 새로고침한 뒤 입력해 주세요.', 400: '비밀번호는 앞뒤 공백 없이 4~64자로 정해 주세요.', 403: '관리자 Google 로그인이 필요합니다.' };

  // 2026-12-21 사용자 지시: 비밀번호 입력 화면을 금고 다이얼형으로. 상태 = '' 대기 / 'denied' 틀림(빨강) / 'ok' 해제(초록).
  var gateState = '';
  // 2026-12-22 사용자 지시: 금색 원형 금고문. 틀리면 불빛이 빨강, 맞으면 핸들이 돌고 문이 열린 뒤 금고 방 안으로 확대해 들어간다(VAULT_OPEN_MS).
  var VAULT_OPEN_MS = 2600;
  function vaultSvg() {
    var i, j, a, x, y;
    function r1(n) { return n.toFixed(1); }
    var rivets = '';
    for (i = 0; i < 16; i++) { a = (i + .5) * Math.PI / 8; rivets += '<circle cx="' + r1(200 + 98 * Math.cos(a)) + '" cy="' + r1(150 + 98 * Math.sin(a)) + '" r="2.6"/>'; }
    var studs = '';
    for (i = 0; i < 3; i++) for (j = 0; j < 2; j++) {
      studs += '<circle cx="' + (190 + j * 9) + '" cy="' + (64 + i * 9) + '" r="2.4"/><circle cx="' + (211 - j * 9) + '" cy="' + (218 + i * 9) + '" r="2.4"/>';
    }
    var spokes = '';
    for (i = 0; i < 6; i++) { a = i * Math.PI / 3; x = r1(200 + 34 * Math.cos(a)); y = r1(150 + 34 * Math.sin(a));
      spokes += '<line x1="200" y1="150" x2="' + x + '" y2="' + y + '"/>'; }
    var boxes = '';
    for (i = 0; i < 9; i++) for (j = 0; j < 6; j++) {
      x = 128 + i * 16; y = 96 + j * 14;
      boxes += '<rect x="' + x + '" y="' + y + '" width="14.6" height="12.6" rx="1"/><rect class="k" x="' + (x + 5.5) + '" y="' + (y + 7) + '" width="3.6" height="1.6"/>';
    }
    return '<svg class="at-vault-svg" viewBox="0 0 400 300" aria-hidden="true" preserveAspectRatio="xMidYMid slice">'
      + '<defs><radialGradient id="atv-wall" cx="50%" cy="38%" r="75%"><stop offset="0" stop-color="#2e210e"/><stop offset=".6" stop-color="#110c06"/><stop offset="1" stop-color="#050302"/></radialGradient>'
      + '<linearGradient id="atv-gold" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#9c7a3e"/><stop offset=".45" stop-color="#4e3919"/><stop offset=".75" stop-color="#6a5025"/><stop offset="1" stop-color="#2a1d0b"/></linearGradient>'
      + '<linearGradient id="atv-bar" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffe2a0"/><stop offset=".5" stop-color="#a87f3a"/><stop offset="1" stop-color="#5a4119"/></linearGradient>'
      + '<linearGradient id="atv-room" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#d9d6cc"/><stop offset=".62" stop-color="#f7f4ea"/><stop offset="1" stop-color="#c9c3b2"/></linearGradient>'
      + '<clipPath id="atv-hole"><circle cx="200" cy="150" r="102"/></clipPath></defs>'
      + '<g class="v-camera"><rect class="v-wall" x="-200" y="-150" width="800" height="600" fill="url(#atv-wall)"/>'
      // 금고 방: 밝은 천장등·보관함 벽·바닥 원근선
      + '<g class="v-room" clip-path="url(#atv-hole)"><rect x="96" y="46" width="208" height="208" fill="url(#atv-room)"/>'
      + '<g class="v-lamps"><rect x="168" y="66" width="64" height="7" rx="2"/><rect x="182" y="80" width="36" height="4" rx="2"/></g>'
      + '<g class="v-boxes">' + boxes + '</g>'
      + '<g class="v-floor"><path d="M96 254 L128 180 L272 180 L304 254"/><path d="M150 254 L168 180 M200 254 V180 M250 254 L232 180 M112 217 H288"/></g></g>'
      + '<circle class="v-frame" cx="200" cy="150" r="108" stroke="url(#atv-gold)"/>'
      // 금고문: 왼쪽 경첩을 축으로 열린다
      + '<g class="v-door"><circle class="v-plate" cx="200" cy="150" r="106" fill="url(#atv-gold)"/>'
      + '<path class="v-step" d="M182 96h44v20h26v22h56M308 164h-56v26h-26v20h-44v-32h-22v-56h22z" />'
      + '<g class="v-rivets">' + rivets + studs + '</g>'
      + '<g class="v-bolt v-bolt-v"><rect x="195" y="52" width="10" height="196" rx="4" fill="url(#atv-bar)"/><path class="v-glow" d="M200 56V104M200 196V244"/></g>'
      + '<g class="v-bolt v-bolt-d"><path class="v-rod" d="M118 62 L200 150 L128 244"/><path class="v-glow" d="M124 68 L176 124M168 196 L132 238"/></g>'
      + '<g class="v-bolt v-bolt-h"><rect x="232" y="145" width="94" height="10" rx="4" fill="url(#atv-bar)"/><path class="v-glow" d="M238 150H318"/></g>'
      + '<circle class="v-edge v-glow" cx="200" cy="150" r="106" pathLength="100"/>'
      + '<g class="v-wheel"><circle class="v-wheel-face" cx="200" cy="150" r="40" fill="url(#atv-gold)"/><g class="v-spokes">' + spokes + '</g><circle class="v-rim" cx="200" cy="150" r="34"/>'
      + '<circle class="v-hub" cx="200" cy="150" r="9" fill="url(#atv-bar)"/><circle class="v-pin" cx="200" cy="150" r="3"/></g></g>'
      + '<g class="v-side"><rect x="306" y="120" width="94" height="60" fill="url(#atv-gold)"/><path class="v-glow" d="M262 119H400"/></g></g>'
      + '<rect class="v-alarm" x="0" y="0" width="400" height="300"/><rect class="v-flash" x="0" y="0" width="400" height="300"/></svg>';
  }
  // 2026-12-21 사용자 지시: 20칸 박스. 칸을 다 채울 필요 없이 입력한 값이 비밀번호와 맞으면 된다(실제 입력은 숨은 input 하나가 받는다).
  var PIN_LEN = 20;
  function pinField() {
    var boxes = '', i;
    for (i = 0; i < PIN_LEN; i++) boxes += '<i class="at-pin-box"></i>';
    return '<label class="at-pin" data-pin><span class="at-pin-boxes" aria-hidden="true">' + boxes + '</span>'
      + '<input class="at-pin-input" type="password" name="pw" autocomplete="current-password" maxlength="' + PIN_LEN + '" aria-label="비밀번호(최대 ' + PIN_LEN + '자)" required></label>';
  }
  function bindPin(form) {
    var wrap = form.querySelector('[data-pin]');
    if (!wrap) return;
    var input = wrap.querySelector('input'), boxes = wrap.querySelectorAll('.at-pin-box');
    function paint() {
      var n = input.value.length, focus = global.document.activeElement === input;
      Array.prototype.forEach.call(boxes, function (b, i) {
        b.className = 'at-pin-box' + (i < n ? ' is-filled' : '') + (focus && i === Math.min(n, PIN_LEN - 1) ? ' is-cur' : '');
      });
    }
    ['input', 'focus', 'blur'].forEach(function (ev) { input.addEventListener(ev, paint); });
    paint();
  }
  function gateHtml() {
    var title = gateMode === 'setup' ? '계좌관리 비밀번호 설정' : gateMode === 'change' ? '계좌관리 비밀번호 변경' : '계좌관리 잠금';
    var lead = gateMode === 'setup' ? '처음 한 번 계좌관리 화면 비밀번호를 정합니다. 이후 이 화면에 들어올 때마다 입력합니다(30분 동안 쓰지 않으면 다시 잠김).'
      : gateMode === 'change' ? '현재 비밀번호를 확인한 뒤 새 비밀번호로 바꿉니다. 다른 기기의 잠금 해제는 모두 풀립니다.'
      : '계좌 정보를 보려면 비밀번호를 입력하세요.';
    // 2026-12-20 사용자: 아이디 칸 없이 비밀번호만 받는 카드형 로그인 창(가운데 카드·밑줄 입력·넓은 확인 버튼).
    var field = function (name, label, auto) {
      return '<label class="at-gate-field"><span>' + label + '</span><input class="at-gate-input" type="password" name="' + name + '" autocomplete="' + auto + '" maxlength="64" required></label>';
    };
    if (gateState === 'ok') { title = '금고 열림'; lead = '계좌관리 화면을 불러옵니다.'; }
    else if (gateState === 'denied') { title = '접근 거부'; lead = gateMsg || GATE_ERR[401]; }
    return '<section class="at-card at-pwgate at-vault' + (gateState ? ' is-' + gateState : '') + '" aria-labelledby="at-gate-title">'
      + '<div class="at-vault-wrap">' + vaultSvg() + '</div>'
      + '<h2 id="at-gate-title">' + title + '</h2><p class="at-gate-lead">' + esc(lead) + '</p>'
      + '<form data-gate-form novalidate>'
      + (gateMode === 'unlock' ? pinField() : '')
      + (gateMode === 'change' ? field('current', '현재 비밀번호', 'current-password') : '')
      + (gateMode !== 'unlock' ? field('pw', '새 비밀번호(4~64자)', 'new-password') + field('confirm', '새 비밀번호 확인', 'new-password') : '')
      + (gateMsg && gateState !== 'denied' ? '<p class="at-error" role="alert">' + esc(gateMsg) + '</p>' : '')
      + '<div class="at-gate-actions"><button type="submit" class="at-gate-submit"' + (gateBusy ? ' disabled' : '') + '>' + (gateMode === 'unlock' ? '잠금 해제' : '저장') + '</button>'
      + (gateMode === 'change' ? '<button type="button" class="at-gate-cancel" data-gate-cancel>취소</button>' : '') + '</div></form>'
      + '<p class="at-gate-foot">30분 동안 쓰지 않으면 다시 잠깁니다 · 5번 틀리면 15분 잠김</p></section>';
  }

  function showGate(mode, msg) {
    if (mode !== gateMode || !msg) gateState = '';
    gateMode = mode; gateMsg = msg || '';
    root.innerHTML = gateHtml();
    var form = root.querySelector('[data-gate-form]');
    var first = form.querySelector('input');
    bindPin(form);
    if (first) first.focus();
    var cancel = root.querySelector('[data-gate-cancel]');
    if (cancel) cancel.addEventListener('click', function () { gateMode = ''; gateMsg = ''; refresh(); });
    form.addEventListener('submit', function (event) {
      event.preventDefault();
      if (gateBusy) return;
      var el = form.elements, password = el.pw.value;
      if (gateMode !== 'unlock') {
        if (password.length < 4 || password.length > 64 || password !== password.trim()) { showGate(gateMode, GATE_ERR[400]); return; }
        if (password !== el.confirm.value) { showGate(gateMode, '새 비밀번호 확인이 일치하지 않습니다.'); return; }
      } else if (!password) { showGate(gateMode, '비밀번호를 입력해 주세요.'); return; }
      var body = { action: gateMode, password: password };
      if (gateMode === 'change') body.current = el.current.value;
      gateBusy = true;
      controlRequest('/autotrader/lock', body).then(function () {
        gateBusy = false; gateState = 'ok'; root.innerHTML = gateHtml();
        var still = global.matchMedia && global.matchMedia('(prefers-reduced-motion: reduce)').matches;
        setTimeout(function () { gateState = ''; gateMode = ''; gateMsg = ''; refresh(); }, still ? 750 : VAULT_OPEN_MS);
      }).catch(function (e) {
        gateBusy = false; gateState = (e && (e.status === 401 || e.status === 429)) ? 'denied' : '';
        showGate(gateMode, GATE_ERR[e && e.status] || '서버에 요청하지 못했습니다. 잠시 뒤 다시 시도해 주세요.');
      });
    });
  }

  function checkLock() {
    controlRequest('/autotrader/lock').then(function (v) {
      if (v && v.unlocked) { gateMode = ''; refresh(); return; }
      showGate(v && v.configured ? 'unlock' : 'setup', v && v.lockedUntil ? GATE_ERR[429] : '');
    }).catch(function (e) {
      // 서버에 잠금 API가 아직 배포되지 않았으면(404) 서버도 계좌 API를 잠그지 않으므로 기존처럼 연다(VM 배포는 평일 20시 이후 반영).
      if (e && e.status === 404) { gateMode = ''; refresh(); return; }
      root.innerHTML = '<section class="at-card at-ctl"><h2>계좌관리</h2><p class="at-error">'
        + (e && e.status === 403 ? '관리자 Google 로그인이 필요합니다. 사이트에서 Google 관리자 계정으로 로그인한 뒤 새로고침하세요.' : '서버에서 잠금 상태를 읽지 못했습니다(미수신).') + '</p></section>';
    });
  }

  function lockBarHtml() {
    return '<div class="at-lock-bar"><button type="button" class="at-lock-btn" data-acct-pw>비밀번호 변경</button><button type="button" class="at-lock-btn" data-acct-lock>잠그기</button></div>';
  }
  function bindLockBar() {
    var lockBtn = root.querySelector('[data-acct-lock]'), pwBtn = root.querySelector('[data-acct-pw]');
    if (lockBtn) lockBtn.addEventListener('click', function () {
      lockBtn.disabled = true;
      controlRequest('/autotrader/lock', { action: 'lock' }).then(function () { showGate('unlock'); }, function () { lockBtn.disabled = false; checkLock(); });
    });
    if (pwBtn) pwBtn.addEventListener('click', function () { showGate('change'); });
  }

  function refresh() {
    if (!root || gateMode) return;
    controlRequest('/autotrader/status').then(function (c) {
      if (gateMode) return;
      lastError = lastError && busy ? lastError : '';
      renderControl(c);
    }).catch(function (e) {
      if (e && e.status === 423) return;   // controlRequest가 잠금 화면으로 돌린다
      root.innerHTML = '<section class="at-card at-ctl"><h2>자동매매 운영센터</h2><p class="at-error">'
        + (e && e.status === 403 ? '관리자 Google 로그인이 필요합니다. 사이트에서 Google 관리자 계정으로 로그인한 뒤 새로고침하세요.' : '서버에서 상태를 읽지 못했습니다(미수신).') + '</p></section>';
    });
  }

  function init() {
    root = document.getElementById(ROOT_ID);
    if (!root) return;
    // 표시 조건일 뿐이다. 실제 권한은 서버가 관리자 Google 세션으로 판정한다.
    var c = global.T && global.T.config;
    if (!(global.NineAccess && global.NineAccess.isAdmin())) { root.innerHTML = '<p class="at-empty">Google 관리자 로그인 후 이용할 수 있습니다.</p>'; return; }
    if (!global.NineAPI || !global.NineAPI.data) { root.innerHTML = '<p class="at-error">공통 API 모듈을 불러오지 못했습니다.</p>'; return; }
    widen();
    checkLock();   // 비밀번호 잠금을 먼저 확인하고, 풀려 있을 때만 계좌 상태를 읽는다.
    if (timer) clearInterval(timer);
    timer = setInterval(function () { if (!document.hidden && !busy && !(document.activeElement && document.activeElement.closest('[data-target-form], [data-alloc-form], [data-order-form]'))) refresh(); }, REFRESH_MS);
  }

  global.AutoTraderPage = { init: init, analyze: analyze, widen: function (el) { root = el; widen(); } };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})(window);

