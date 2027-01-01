/* 투자자별 순매수 추이 + 고객예탁금·신용잔고 흐름 (시장지표 > 국내 시장지표 02·03, 2026-10-12)
 *
 * InvestorFlow.mount(host)        - 02 투자자별 매매동향: 기간 누적 순매수 선(지수 겹쳐 보기 선택, 날짜별 툴팁에 당일·기간 누적), 하단 요약표,
 *                                   투자자별 규칙 기반 요약
 *                                   (2026-10-16: 일별·주간·월간 순매수 막대 그래프는 제거했다. 일별 수치는 누적 선 툴팁과 요약표에서 본다.)
 * InvestorFlow.mountBalance(host) - 03 증시자금: 고객예탁금·신용잔고 추이·5/20거래일 변화·20일 평균 대비·규칙 기반 해설
 * (처음엔 '04 국내 증시 자금 흐름'이라는 독립 구역이었으나, 02와 같은 순매수 데이터를 다뤄 02로 합쳤다.)
 *
 * 데이터
 *  - 투자자별: VM `GET /investor-trend/history?market=kospi|kosdaq&days=300` (KIS 시장별 투자자매매동향(일별) FHPTJ04040000이 SQLite에 쌓은 값,
 *    단위 억원, 거래일만, 날짜 오름차순). 외국인은 등록 외국인 순매수 기준이다. 이 원자료에는 **순매수만** 있어 총매수·총매도는 지원하지 않는다
 *    (순매수에서 거꾸로 계산하지 않는다).
 *  - 고객예탁금·신용잔고: 부모 모듈(js/domestic-market-indicators.js)이 이미 받은 `funds.series`를 그대로 넘겨 받는다(추가 요청 없음).
 * 표현 원칙: 투자자별 순매수는 시장 안에서 주체별 매매 우위를 보여 주는 자료이며 시장 전체의 신규 자금 유입액이 아니다. 요약은 정해진 계산 규칙의
 * 서술일 뿐 매수·매도 추천이나 점수·판정이 아니다.
 */
(function (global) {
  'use strict';

  var API = global.INVESTOR_FLOW_API_BASE || 'https://goodbyestar.cloud';
  var HISTORY_DAYS = 300;
  var TTL_MS = 5 * 60 * 1000;
  var PERIODS = [{ key: 'w', label: '1주', n: 5 }, { key: 'm', label: '1개월', n: 20 }, { key: 'q', label: '3개월', n: 60 }, { key: 'y', label: '1년', n: 250 }];
  var INVESTORS = [
    { key: 'foreign', label: '외국인', color: 'var(--mi-inv-foreign, #D94F45)' },
    { key: 'institution', label: '기관', color: 'var(--mi-inv-inst, #3273C8)' },
    { key: 'individual', label: '개인', color: 'var(--mi-inv-indiv, #168B70)' }
  ];
  var MARKETS = [{ key: 'kospi', label: 'KOSPI' }, { key: 'kosdaq', label: 'KOSDAQ' }];
  var TREND_PCT = 1.0;      // 20거래일 변화율이 이 값(%) 이상이면 증가 추세, 이하(음수)면 감소 추세, 안쪽이면 보합권
  var STREAK_MIN = 5;       // 문장에서 '연속'을 언급하는 최소 거래일 수

  function esc(value) { return global.NineUI.escapeHtml(value); }

  /* ───────────── 계산(순수 함수, 테스트 대상) ───────────── */
  function fmtEok(v, signed) {
    if (global.IndicatorBoard) return global.IndicatorBoard.util.fmtEok(v, signed);
    // 홈처럼 IndicatorBoard가 없는 화면: indicator-board.js의 fmtEok와 같은 규칙(억원 → 조/억).
    if (v == null || !isFinite(v)) return '-';
    var abs = Math.abs(v), sign = v < 0 ? '-' : (signed && v > 0 ? '+' : '');
    if (abs >= 10000) return sign + (abs / 10000).toLocaleString('ko-KR', { minimumFractionDigits: abs >= 100000 ? 1 : 2, maximumFractionDigits: abs >= 100000 ? 1 : 2 }) + '조';
    return sign + Math.round(abs).toLocaleString('ko-KR') + '억';
  }

  function lastRows(rows, n) { return rows.slice(Math.max(0, rows.length - n)); }

  function sumOf(rows, key) {
    var total = 0;
    rows.forEach(function (r) { total += Number(r[key]) || 0; });
    return total;
  }

  /* 기간 누적: 기간 직전 거래일을 시작점(0)으로 두고 그날부터 순매수를 더해 간다. 직전 거래일 자료가 없으면 '기간 시작'(0)을 앞에 둔다.
     같은 길이의 지수 종가(보조 축용)를 함께 만든다. */
  function cumulative(rows, n) {
    var take = lastRows(rows, n);
    var before = rows.length > take.length ? rows[rows.length - take.length - 1] : null;
    var dates = [before ? before.date : '기간 시작'];
    var index = [before && before.indexClose != null ? before.indexClose : null];
    var out = {}, daily = {};
    INVESTORS.forEach(function (inv) { out[inv.key] = [0]; daily[inv.key] = [null]; });   // 기준점(0)에는 '당일' 값이 없다
    take.forEach(function (r) {
      dates.push(r.date);
      index.push(r.indexClose != null ? r.indexClose : null);
      INVESTORS.forEach(function (inv) {
        var arr = out[inv.key], v = Number(r[inv.key]) || 0;
        arr.push(arr[arr.length - 1] + v);
        daily[inv.key].push(v);
      });
    });
    return { dates: dates, series: out, daily: daily, index: index, days: take.length, hasBaselineDate: !!before };
  }

  /* 끝에서부터 같은 부호가 이어진 거래일 수. sign: 1 순매수, -1 순매도, 0 값 없음 */
  function streak(rows, key) {
    var sign = 0, days = 0;
    for (var i = rows.length - 1; i >= 0; i--) {
      var v = Number(rows[i][key]) || 0;
      var s = v > 0 ? 1 : v < 0 ? -1 : 0;
      if (i === rows.length - 1) { if (!s) break; sign = s; days = 1; continue; }
      if (s === sign) days++; else break;
    }
    return { sign: sign, days: days };
  }

  function pctChange(now, before) { return before ? (now - before) / Math.abs(before) * 100 : null; }

  /* 잔고형 시계열([[날짜, 값], ...] 오름차순)의 최근 5·20거래일 변화와 20거래일 평균 대비 */
  function balanceStats(points) {
    var n = points.length, out = { count: n, last: n ? points[n - 1][1] : null, lastDate: n ? points[n - 1][0] : null };
    function back(k) { return n > k ? points[n - 1 - k][1] : null; }
    var v5 = back(5), v20 = back(20);
    out.change5 = v5 != null ? out.last - v5 : null;
    out.pct5 = v5 != null ? pctChange(out.last, v5) : null;
    out.change20 = v20 != null ? out.last - v20 : null;
    out.pct20 = v20 != null ? pctChange(out.last, v20) : null;
    if (n >= 20) {
      var sum = 0; for (var i = n - 20; i < n; i++) sum += points[i][1];
      out.avg20 = sum / 20;
      out.vsAvg20Pct = pctChange(out.last, out.avg20);
    } else { out.avg20 = null; out.vsAvg20Pct = null; }
    out.trend = out.pct20 == null ? null : out.pct20 >= TREND_PCT ? 'up' : out.pct20 <= -TREND_PCT ? 'down' : 'flat';
    return out;
  }

  var TREND_TEXT = { up: '증가 추세', down: '감소 추세', flat: '보합권' };

  function balanceSeries(funds, field) {
    var out = [];
    ((funds && funds.series) || []).forEach(function (row) {
      var raw = field === 'credit' ? row.credit : row.market_funds;
      var picked = field === 'credit'
        ? (raw != null && typeof raw === 'object' ? raw.loan_total : raw)
        : (raw && raw.investor_deposits);
      var date = String(row.date || '').slice(0, 10);
      // null·빈 값은 0원이 아니라 '값 없음'이므로 건너뛴다(Number(null) === 0 이라 isFinite 만으로는 걸러지지 않는다).
      if (!date || picked == null || picked === '') return;
      var value = Number(picked);
      if (isFinite(value)) out.push([date, value]);
    });
    out.sort(function (a, b) { return a[0] < b[0] ? -1 : 1; });
    return out;
  }

  function mmdd(iso) { return String(iso).slice(5).replace('-', '.'); }

  /* 요약: 정해진 규칙으로만 만든다(추천·점수·판정 없음). 투자자 요약(02)과 잔고 요약(03)을 따로 만들고, summarize 는 둘을 이어 붙인 래퍼다. */
  function summarizeInvestors(rows, marketLabel) {
    var lines = [], sentences = [];
    var n20 = lastRows(rows, 20);
    if (n20.length >= 20) {
      var buyers = [], sellers = [];
      INVESTORS.forEach(function (inv) {
        var sum = sumOf(n20, inv.key);
        lines.push({ label: inv.label, text: '최근 20거래일 ' + (sum >= 0 ? '순매수 ' : '순매도 ') + fmtEok(Math.abs(sum)), tone: sum > 0 ? 'up' : sum < 0 ? 'down' : '', sum: sum });
        (sum >= 0 ? buyers : sellers).push(inv.label);
      });
      var parts = [];
      if (buyers.length) parts.push(buyers.join('·') + ' 순매수');
      if (sellers.length) parts.push(sellers.join('·') + ' 순매도');
      var s1 = marketLabel + ' 최근 20거래일 합계는 ' + parts.join(', ') + '입니다.';
      var best = null;
      INVESTORS.forEach(function (inv) { var st = streak(rows, inv.key); if (st.days >= STREAK_MIN && (!best || st.days > best.days)) best = { label: inv.label, days: st.days, sign: st.sign }; });
      if (best) s1 += ' ' + best.label + ' ' + best.days + '거래일 연속 ' + (best.sign > 0 ? '순매수' : '순매도') + ' 중입니다.';
      sentences.push(s1);
    } else {
      lines.push({ label: '투자자별', text: n20.length ? '확보된 거래일 ' + n20.length + '일(20일 미만)이라 요약하지 않습니다.' : '투자자별 자료가 없어 요약하지 않습니다.', tone: '' });
    }
    return { lines: lines, sentences: sentences };
  }

  function summarizeBalances(deposits, credit) {
    var lines = [], sentences = [];
    function balanceLine(label, st) {
      if (!st || st.pct20 == null) { lines.push({ label: label, text: '자료 부족(21거래일 미만)', tone: '' }); return; }
      lines.push({ label: label, text: TREND_TEXT[st.trend] + ' (20거래일 ' + (st.pct20 > 0 ? '+' : '') + st.pct20.toFixed(1) + '%)', tone: st.trend === 'up' ? 'up' : st.trend === 'down' ? 'down' : '' });
    }
    balanceLine('고객예탁금', deposits);
    balanceLine('신용잔고', credit);
    if (deposits && credit && deposits.trend && credit.trend) {
      var d = deposits.trend, c = credit.trend, s2;
      if (d === 'up' && c === 'up') s2 = '고객예탁금이 늘어 대기자금이 커지고 있고, 신용잔고도 함께 늘고 있어 레버리지 확대 여부를 살펴볼 필요가 있습니다.';
      else if (d === 'up' && c === 'flat') s2 = '고객예탁금은 늘고 있고 신용잔고는 보합권이라 대기자금은 커지지만 차입 투자 확대는 뚜렷하지 않습니다.';
      else if (d === 'up' && c === 'down') s2 = '고객예탁금은 늘고 신용잔고는 줄어 대기자금이 커지는 동안 차입 투자는 줄고 있습니다.';
      else if (d === 'flat' && c === 'up') s2 = '고객예탁금은 보합권인데 신용잔고는 늘어 차입 투자 비중이 커지는지 살펴볼 필요가 있습니다.';
      else if (d === 'flat' && c === 'flat') s2 = '고객예탁금과 신용잔고 모두 보합권입니다.';
      else if (d === 'flat' && c === 'down') s2 = '고객예탁금은 보합권이고 신용잔고는 줄어 차입 투자가 줄고 있습니다.';
      else if (d === 'down' && c === 'up') s2 = '고객예탁금은 줄었는데 신용잔고는 늘어, 대기자금은 줄고 차입 투자 비중은 커지는 모습입니다.';
      else if (d === 'down' && c === 'flat') s2 = '고객예탁금은 줄었고 신용잔고는 보합권이라 대기자금이 줄어드는 흐름입니다.';
      else s2 = '고객예탁금과 신용잔고가 모두 줄어 대기자금과 차입 투자가 함께 줄어드는 흐름입니다.';
      sentences.push(s2);
    }
    return { lines: lines, sentences: sentences };
  }

  function summarize(rows, deposits, credit, marketLabel) {
    var a = summarizeInvestors(rows, marketLabel), b = summarizeBalances(deposits, credit);
    return { lines: a.lines.concat(b.lines), sentences: a.sentences.concat(b.sentences) };
  }

  /* 시장 거래대금(억원): 마감된 마지막 거래일을 직전 20거래일 평균과 비교한다. 장중 누적은 하루 전체와 비교하지 않는다.
     평소의 90~110%는 '평소 수준', 그 아래는 '한산', 위는 '활발'이다. 거래 규모 표시일 뿐 매매 신호가 아니다. */
  var TURNOVER_AVG_DAYS = 20;
  /* 기준선(억원). 지수가 하루 +1% 안팎(+0.5~1.5%) 오른 날의 최근 60거래일 거래대금 중앙값(2026-12-30 계산: 코스피 15.1조, 코스닥 6.2조)을 조 단위로 맞췄다.
     내린 날의 거래대금도 비슷해서 이 선은 거래 규모만 가른다. */
  var TURNOVER_REF = { kospi: 150000, kosdaq: 60000 };
  var TURNOVER_TONE = { up: 'var(--num-up, #C8372D)', down: 'var(--num-down, #1261C4)' };
  function turnoverRefText(key) { return TURNOVER_REF[key] / 10000 + '조'; }
  function turnoverStats(rows, open) {
    var pts = (open ? rows.slice(0, -1) : rows).filter(function (r) { return Number(r.turnover) > 0; });
    var last = pts[pts.length - 1], prev = pts.slice(0, -1).slice(-TURNOVER_AVG_DAYS);
    if (!last) return { last: null, date: null, avg: null, pct: null, state: null };
    var avg = prev.length === TURNOVER_AVG_DAYS ? sumOf(prev, 'turnover') / TURNOVER_AVG_DAYS : null;
    var pct = avg ? Math.round(last.turnover / avg * 100) : null;   // 화면에 보이는 정수 %로 판정한다
    return { last: last.turnover, date: last.date, avg: avg, pct: pct, state: pct == null ? null : pct < 90 ? '한산' : pct > 110 ? '활발' : '평소 수준' };
  }

  /* 시장 하나의 거래대금 선. 기준선 이상은 빨강, 미만은 파랑. 장중 누적은 하루치가 아니라 선이 꺾여 보이므로 빼고 문장으로만 알린다. */
  function turnoverSpec(key, book, n) {
    var label = MARKETS.filter(function (m) { return m.key === key; })[0].label, ref = TURNOVER_REF[key];
    var rows = (book.open ? book.rows.slice(0, -1) : book.rows).filter(function (r) { return Number(r.turnover) > 0; }).slice(-n);
    return {
      type: 'lines', dates: rows.map(function (r) { return r.date; }),
      series: rows.length ? [{ key: key, label: label, color: TURNOVER_TONE.up, split: { value: ref, up: TURNOVER_TONE.up, down: TURNOVER_TONE.down },
        values: rows.map(function (r) { return Number(r.turnover); }) }] : [],
      fmt: function (v) { return fmtEok(v); }, axisFmt: global.IndicatorBoard.util.fmtEokAxis, zero: true,
      refLines: [{ value: ref, label: '기준 ' + turnoverRefText(key), start: true }],
      ariaLabel: label + ' 거래대금 추이', emptyText: '거래대금 자료를 아직 받지 못했습니다.'
    };
  }

  /* ───────────── 화면 ───────────── */
  var NOTE_NET = '투자자별 순매수는 시장 안에서 투자 주체별 매매 우위를 보여 주는 자료입니다. 한 주체가 순매수한 만큼 다른 주체가 순매도(상대방)하므로, 순매수 금액을 시장 전체의 신규 자금 유입액으로 읽으면 안 됩니다. 개인·외국인·기관 세 주체의 합이 0이 아닌 것은 기타법인 등 나머지 주체가 있기 때문입니다.';

  function kstStamp(iso) {
    var t = Date.parse(iso);
    if (!isFinite(t)) return '-';
    return new Date(t + 9 * 3600000).toISOString().slice(0, 16).replace('T', ' ') + ' KST';
  }

  function periodOf(key) { return PERIODS.filter(function (x) { return x.key === key; })[0]; }
  function marketOf(key) { return MARKETS.filter(function (m) { return m.key === key; })[0]; }


  /* 누적 순매수 선 그래프 명세(IndicatorBoard.createChart 입력). 툴팁은 투자자마다 [당일 순매수 | 기간 누적]을 나란히 보이고,
     기준점(누적 0)에는 당일 값이 없어 '-'로 두며 제목에 '누적 시작점'이라고 밝힌다. 지수 겹쳐 보기를 켜면 지수가 오른쪽 축 점선과 툴팁 한 줄로 나온다. */
  function lineSpec(cum, label, showIndex) {
    var IB = global.IndicatorBoard;
    var hasIndex = showIndex && cum.index.some(function (v) { return v != null; });
    return {
      type: 'lines', dates: cum.dates,
      tipHeads: ['당일 순매수', '기간 누적'],
      meta: cum.dates.map(function (d, i) { return i === 0 ? { tip: (cum.hasBaselineDate ? mmdd(d) + ' · ' : '') + '누적 시작점(0)' } : null; }),
      series: INVESTORS.map(function (inv) { return { key: inv.key, label: inv.label, color: inv.color, fillColor: inv.key === 'foreign' ? 'var(--chart-fill-up)' : inv.key === 'institution' ? 'var(--chart-fill-down)' : inv.color, values: cum.series[inv.key], tipExtra: { label: '당일 순매수', values: cum.daily[inv.key] } }; }),
      fmt: fmtEok, axisFmt: IB.util.fmtEokAxis, zero: true, ariaLabel: label + ' 투자자별 누적 순매수',
      axisTitles: hasIndex ? { left: '누적 순매수(원)', right: label + ' 지수(포인트)' } : { left: '누적 순매수(원)' },
      secondary: hasIndex ? { label: label + ' 지수', values: cum.index, fmt: function (v) { return IB.util.num(v, 2); }, axisFmt: function (v) { return IB.util.num(v, 0); } } : null
    };
  }

  /* 01 투자자별 매매동향과 02 시장 거래대금(opts.turnoverHost, 기간은 따로 고른다) - 투자자별 순매수 추이(일별 막대 · 누적 선 · 실제 매수·매도 · 요약). 시장 전환·기간은 이 안의 모든 그래프·표가 같이 따른다. */
  function mount(host, options) {
    var opts = options || {};
    var IB = global.IndicatorBoard;
    var state = { market: 'kospi', period: 'm', turnPeriod: 'm', showIndex: true, data: {}, error: null, loading: false };
    var charts = {};
    var timer = null;
    var api = opts.apiBase || API;

    function seg(name, items, current, attr) {
      return '<div class="ifl-seg" role="group" aria-label="' + name + '">' + items.map(function (it) {
        return '<button type="button" class="ui-btn ui-btn-tab ifl-seg-btn' + (it.key === current ? ' is-active active' : '') + '" ' + attr + '="' + it.key + '" aria-pressed="' + (it.key === current) + '">' + esc(it.label) + '</button>';
      }).join('') + '</div>';
    }

    host.innerHTML = '<div class="ibd ifl">'
      + '<div class="mi-sub-title">투자자별 순매수 추이</div>'
      + '<div class="mi-sub-cap">외국인·기관·개인의 순매수를 기간 누적 선으로 봅니다. 시장과 기간을 고르면 이 박스의 그래프와 표가 모두 따라 바뀝니다. 그래프에 마우스를 올리면 그날의 당일 순매수와 기간 누적 순매수가 함께 나옵니다.</div>'
      + '<div class="ifl-controls">' + seg('시장', MARKETS, 'kospi', 'data-if-market') + seg('기간', PERIODS, 'm', 'data-if-period')
      + '<span class="ifl-asof nt-stamp" data-if-asof></span></div>'
      + '<div class="ifl-state" data-if-state role="status" hidden></div>'
      + '<section class="ifl-sec"><div class="ifl-sechead"><div class="mi-sub2-title">누적 순매수 추이</div>'
      + '<label class="ifl-check"><input type="checkbox" data-if-index checked /> 지수 겹쳐 보기(오른쪽 축)</label></div>'
      + '<div class="ifl-cap" data-if-linecap></div><div data-if-lines></div>'
      + '<table class="ifl-table" data-if-cumtable><caption class="ibd-sr">투자자별 기간 누적 순매수</caption><thead><tr><th>투자자</th><th class="num">기간 누적 순매수</th><th class="num">최근 1일</th><th class="num">연속 일수</th></tr></thead><tbody></tbody></table>'
      + '<div class="ifl-note">' + esc(NOTE_NET) + '</div><div class="ifl-note" data-if-basis></div></section>'
      + '<section class="ifl-sec ifl-summary"><div class="mi-sub2-title">투자자별 순매수 요약</div><div data-if-summary></div></section>'
      + '</div>';
    // 시장 거래대금은 번호가 다른 박스(02)에 그린다. 자리를 받지 못하면 추이 아래에 둔다.
    var turnHost = opts.turnoverHost || host.appendChild(document.createElement('div'));
    turnHost.innerHTML = '<div class="ibd ifl"><div class="ifl-controls">' + seg('거래대금 기간', PERIODS, 'm', 'data-if-turnperiod') + '</div>'
      + '<div class="ifl-cap" data-if-turncap></div><div class="ifl-pair">' + MARKETS.map(function (m) { return '<div><div class="ifl-minih">' + esc(m.label) + '</div><div data-if-turnover="' + m.key + '"></div></div>'; }).join('') + '</div>'
      + '<table class="ifl-table" data-if-turntable><caption class="ibd-sr">시장 거래대금 비교</caption><thead><tr><th>시장</th><th class="num">거래대금</th><th class="num">직전 20일 평균</th><th class="num">평소 대비</th></tr></thead><tbody></tbody></table>'
      + '<div class="ifl-note">평소의 90~110%는 평소 수준, 그 아래는 한산, 위는 활발로 적습니다. 거래가 얼마나 활발한지만 보여 주며 오르고 내리는 방향이나 매수·매도 신호가 아닙니다.</div></div>';
    var root = host.querySelector('.ifl');
    function q(sel) { return root.querySelector(sel) || turnHost.querySelector(sel); }
    charts.lines = IB.createChart(q('[data-if-lines]'), { height: 240, emptyText: '선택한 기간의 자료가 없습니다.' });

    MARKETS.forEach(function (m) { charts['turnover-' + m.key] = IB.createChart(q('[data-if-turnover="' + m.key + '"]'), { height: 180, emptyText: '거래대금 자료를 아직 받지 못했습니다.' }); });

    function rowsOf() { var d = state.data[state.market]; return d && d.rows ? d.rows : []; }

    function setButtons() {
      var rows = rowsOf();
      Array.prototype.forEach.call(root.querySelectorAll('[data-if-market]'), function (b) {
        var on = b.getAttribute('data-if-market') === state.market;
        b.classList.toggle('is-active', on); b.classList.toggle('active', on); b.setAttribute('aria-pressed', String(on));
      });
      var kospi = state.data.kospi, turnRows = (kospi && kospi.rows) || [];
      [[root, 'data-if-period', state.period, rows], [turnHost, 'data-if-turnperiod', state.turnPeriod, turnRows]].forEach(function (group) {
        Array.prototype.forEach.call(group[0].querySelectorAll('[' + group[1] + ']'), function (b) {
          var p = periodOf(b.getAttribute(group[1])), have = group[3].length;
          var on = p.key === group[2], short = have && have < p.n;
          b.classList.toggle('is-active', on); b.classList.toggle('active', on); b.setAttribute('aria-pressed', String(on));
          b.disabled = !!short;
          b.title = short ? '확보된 자료가 ' + have + '거래일이라 선택할 수 없습니다' : (p.n + '거래일 기준');
        });
      });
    }

    function renderAsOf() {
      var d = state.data[state.market], el = q('[data-if-asof]');
      if (!d) { el.textContent = ''; return; }
      el.textContent = ((window.NineTime && window.NineTime.asOf(d.latestDate)) || ('기준일 ' + (d.latestDate || '-'))) + ' · ' + ((window.NineTime && window.NineTime.updated(d.asOf)) || ('갱신 ' + kstStamp(d.asOf))) + ' · 자료 ' + d.count + '거래일(' + (d.from || '-') + ' ~ ' + (d.to || '-') + ')';
    }

    function renderState() {
      var el = q('[data-if-state]'), d = state.data[state.market], msgs = [];
      if (state.error && !d) msgs.push('투자자별 순매수 자료를 불러오지 못했습니다. 잠시 후 다시 시도합니다.');
      if (state.loading && !d) msgs.push('불러오는 중입니다.');
      if (d && d.provisional) msgs.push('오늘 값은 장중 누적 또는 마감 직후 잠정치이며 마감 후 일부 고쳐질 수 있습니다.');
      if (d && d.count < 20) msgs.push('확보된 자료가 ' + d.count + '거래일뿐이라 일부 기간은 선택할 수 없습니다.');
      el.hidden = !msgs.length; el.textContent = msgs.join(' ');
    }

    function renderLines() {
      var rows = rowsOf(), p = periodOf(state.period);
      var cum = cumulative(rows, p.n);
      var label = marketOf(state.market).label;
      q('[data-if-linecap]').textContent = '선택한 기간의 시작을 0으로 두고 거래일마다 순매수를 더한 값입니다. 기간을 바꾸면 그 기간 기준으로 다시 누적합니다. 마우스를 올리면 그날의 당일 순매수와 기간 누적 순매수를 함께 봅니다.' + (state.showIndex ? ' 진회색 점선은 ' + label + ' 지수입니다(오른쪽 축).' : '');
      if (!cum.days) { charts.lines.update({ type: 'lines', dates: [], series: [], emptyText: '선택한 기간의 자료가 없습니다.' }); renderCumTable(rows, cum, p); return; }
      charts.lines.update(lineSpec(cum, label, state.showIndex));
      renderCumTable(rows, cum, p);
    }

    function renderCumTable(rows, cum, p) {
      var body = q('[data-if-cumtable] tbody'), take = lastRows(rows, p.n), last = take.length ? take[take.length - 1] : null;
      body.innerHTML = INVESTORS.map(function (inv) {
        var arr = cum.series[inv.key], total = take.length ? arr[arr.length - 1] : null, st = streak(rows, inv.key);
        function cell(v, label) { return '<td class="num ' + (v > 0 ? 'up' : v < 0 ? 'down' : '') + '" data-label="' + label + '">' + (v == null ? '-' : esc(fmtEok(v, true))) + '</td>'; }
        return '<tr><th scope="row"><i class="ibd-swatch" style="background:' + inv.color + '"></i> ' + inv.label + '</th>' + cell(total, '기간 누적 순매수') + cell(last ? Number(last[inv.key]) : null, '최근 1일')
          + '<td class="num" data-label="연속 일수">' + (st.days ? st.days + '일 연속 ' + (st.sign > 0 ? '순매수' : '순매도') : '-') + '</td></tr>';
      }).join('');
    }

    function renderTurnover() {
      var book = {}, live = [], anyOpen = false;
      MARKETS.forEach(function (m) {
        var d = state.data[m.key], open = !!(d && d.turnover && d.turnover.provisional);
        book[m.key] = { rows: (d && d.rows) || [], open: open };
        if (!open) return;
        anyOpen = true;
        var now = state.sameTime && state.sameTime[m.key.toUpperCase()];
        if (now && now.status === 'ok' && now.index100 != null) live.push(m.label + ' ' + fmtEok(now.current / 1e8) + '(최근 5거래일 같은 시각의 ' + Math.round(now.index100) + '%, ' + String(now.asOf).slice(11, 16) + ')');
      });
      MARKETS.forEach(function (m) { charts['turnover-' + m.key].update(turnoverSpec(m.key, book[m.key], periodOf(state.turnPeriod).n)); });
      q('[data-if-turncap]').textContent = '정규시장에서 하루 동안 사고판 금액입니다. 점선은 지수가 하루 1% 안팎 오른 날의 보통 거래대금으로, 코스피 ' + turnoverRefText('kospi') + '·코스닥 ' + turnoverRefText('kosdaq') + '입니다. 이 선 위는 빨간색, 아래는 파란색입니다.'
        + (anyOpen ? (live.length ? ' 오늘은 지금까지 ' + live.join(', ') + '입니다.' : ' 오늘 값은 마감 뒤에 더해집니다.') : '');
      q('[data-if-turntable] tbody').innerHTML = MARKETS.map(function (m) {
        var st = turnoverStats(book[m.key].rows, book[m.key].open);
        return '<tr><th scope="row"><i class="ibd-swatch" style="background:' + (st.last == null ? 'transparent' : TURNOVER_TONE[st.last >= TURNOVER_REF[m.key] ? 'up' : 'down']) + '"></i> ' + esc(m.label) + '<small> ' + esc(st.date ? mmdd(st.date) : '') + '</small></th><td class="num">' + esc(fmtEok(st.last))
          + (st.last ? '<small> (' + turnoverRefText(m.key) + ' ' + (st.last >= TURNOVER_REF[m.key] ? '이상' : '미만') + ')</small>' : '') + '</td><td class="num">' + esc(fmtEok(st.avg))
          + '</td><td class="num">' + (st.pct == null ? '-' : st.pct + '%<small> (' + st.state + ')</small>') + '</td></tr>';
      }).join('');
      if (anyOpen && global.NineAPI && global.NineAPI.marketParticipation && !(state.sameTimeAt && Date.now() - state.sameTimeAt < TTL_MS)) {
        state.sameTimeAt = Date.now();
        global.NineAPI.marketParticipation('domestic').then(function (body) {
          var by = (body && body.byIndex) || {}; state.sameTime = {};
          Object.keys(by).forEach(function (k) { state.sameTime[k] = by[k].turnoverIndex; });
          renderTurnover();
        }).catch(function () { /* 같은 시각 비교만 빠지고 선은 그대로 보인다 */ });
      }
    }

    function renderBasis() {
      var d = state.data[state.market];
      q('[data-if-basis]').textContent = d && d.foreignBasis ? '외국인은 ' + d.foreignBasis + ' 기준입니다. 이 자료에는 순매수만 있고 매수·매도 총액은 없습니다.' : '';
    }

    function renderSummary() {
      var label = marketOf(state.market).label, s = summarizeInvestors(rowsOf(), label);
      q('[data-if-summary]').innerHTML = '<ul class="ifl-lines">' + s.lines.map(function (l) {
        return '<li><span class="ifl-lk">' + esc(l.label) + '</span><span class="ifl-lv ' + (l.tone || '') + '">' + esc(l.text) + '</span></li>';
      }).join('') + '</ul>' + (s.sentences.length ? '<div class="ifl-sentence">' + s.sentences.map(esc).join(' ') + '</div>' : '')
        + '<div class="ifl-note">위 문장은 정해진 계산 규칙(최근 20거래일 순매수 합계의 부호)으로 만든 자료 요약이며 매수·매도 추천이 아닙니다. 요약은 선택한 시장(' + esc(label) + ') 기준입니다.</div>';
    }

    function renderAll() {
      setButtons(); renderAsOf(); renderState(); renderLines(); renderTurnover(); renderBasis(); renderSummary();
    }

    function load(market, force) {
      var hit = state.data[market];
      if (!force && hit && Date.now() - hit._at < TTL_MS) return Promise.resolve();
      state.loading = true; renderState();
      return global.NineHttp.json(api + '/investor-trend/history?market=' + market + '&days=' + HISTORY_DAYS, {timeoutMs:15000})
        .then(function (json) {
          if (!json || json.success !== true || !json.data || !Array.isArray(json.data.rows)) throw new Error('bad payload');
          json.data._at = Date.now();
          state.data[market] = json.data; state.error = null;
        })
        .catch(function (e) { state.error = e; })
        .then(function () { state.loading = false; renderAll(); });
    }

    root.addEventListener('click', function (event) {
      var t = event.target.closest ? event.target : null;
      if (!t) return;
      var mk = t.closest('[data-if-market]');
      if (mk) { state.market = mk.getAttribute('data-if-market'); renderAll(); load(state.market, false); return; }
      var pk = t.closest('[data-if-period]');
      if (pk && !pk.disabled) { state.period = pk.getAttribute('data-if-period'); renderAll(); return; }
    });
    turnHost.addEventListener('click', function (event) {
      var pk = event.target.closest ? event.target.closest('[data-if-turnperiod]') : null;
      if (pk && !pk.disabled) { state.turnPeriod = pk.getAttribute('data-if-turnperiod'); setButtons(); renderTurnover(); }
    });
    q('[data-if-index]').addEventListener('change', function (e) { state.showIndex = !!e.target.checked; renderLines(); });

    renderAll();
    load('kosdaq', true);   // 거래대금 선은 두 시장을 함께 그린다
    load('kospi', true).then(function () {
      // 기본 기간(1개월)이 확보된 자료보다 길면 가장 긴 선택 가능 기간으로 낮춘다.
      var rows = rowsOf(), cur = periodOf(state.period);
      if (rows.length && rows.length < cur.n) {
        var ok = PERIODS.filter(function (x) { return rows.length >= x.n; }).pop();
        if (ok) { state.period = state.turnPeriod = ok.key; renderAll(); }
      }
    });
    timer = setInterval(function () { if (!document.hidden && document.body.contains(root) && (root.offsetParent !== null || turnHost.offsetParent !== null)) MARKETS.forEach(function (m) { load(m.key, true); }); }, TTL_MS);

    return {
      update: function () { /* 투자자별 자료는 자체 API 를 쓰므로 부모가 넘기는 funds 는 쓰지 않는다 */ },
      redraw: function () { Object.keys(charts).forEach(function (k) { charts[k].redraw(); }); },
      destroy: function () { clearInterval(timer); Object.keys(charts).forEach(function (k) { charts[k].destroy(); }); }
    };
  }

  /* 03 증시자금 - 고객예탁금·신용잔고 흐름(최근 값 · 5·20거래일 변화 · 20일 평균 대비 · 규칙 기반 해설). 부모가 넘기는 funds.series 만 쓴다. */
  var BALANCE_CHART_DAYS = 60;

  function mountBalance(host, options) {
    var opts = options || {};
    var IB = global.IndicatorBoard;
    var state = { funds: opts.funds || null };
    host.innerHTML = '<div class="ibd ifl ifl-bal">'
      + '<div class="mi-sub-title">고객예탁금·신용잔고 흐름</div>'
      + '<div class="mi-sub-cap">두 값은 개념이 달라 합치지 않습니다. 고객예탁금 증가는 대기자금 확대, 신용잔고 증가는 차입 투자 확대를 보는 참고 지표입니다. 그래프는 최근 ' + BALANCE_CHART_DAYS + '거래일이며 점선은 20거래일 평균입니다.</div>'
      + '<div class="ifl-pair"><div><div class="ifl-minih">고객예탁금</div><div data-if-deposit></div></div><div><div class="ifl-minih">신용잔고</div><div data-if-credit></div></div></div>'
      + '<table class="ifl-table" data-if-baltable><caption class="ibd-sr">고객예탁금·신용잔고 변화</caption><thead><tr><th>지표</th><th class="num">최근 값</th><th class="num">5거래일 변화</th><th class="num">20거래일 변화</th><th class="num">20일 평균 대비</th></tr></thead><tbody></tbody></table>'
      + '<div class="ifl-note" data-if-balnote></div>'
      + '<div class="ifl-sec ifl-summary"><div class="mi-sub2-title">흐름 해설 (계산 규칙 기반)</div><div data-if-balsum></div></div>'
      + '</div>';
    var root = host.querySelector('.ifl');
    function q(sel) { return root.querySelector(sel); }
    var charts = {
      deposit: IB.createChart(q('[data-if-deposit]'), { height: 170, emptyText: '고객예탁금 자료가 없습니다.' }),
      credit: IB.createChart(q('[data-if-credit]'), { height: 170, emptyText: '신용잔고 자료가 없습니다.' })
    };

    function render() {
      var depositPts = balanceSeries(state.funds, 'deposits'), creditPts = balanceSeries(state.funds, 'credit');
      var deposits = balanceStats(depositPts), credit = balanceStats(creditPts);
      function chartSpec(points, label) {
        var take = points.slice(Math.max(0, points.length - BALANCE_CHART_DAYS));
        var st = balanceStats(points), ref = st.avg20 != null ? [{ value: st.avg20, label: '20일 평균' }] : [];
        return { type: 'lines', dates: take.map(function (x) { return x[0]; }), series: [{ key: label, label: label, color: 'var(--ibd-num)', values: take.map(function (x) { return x[1]; }) }],
          fmt: fmtEok, axisFmt: IB.util.fmtEokAxis, zero: false, refLines: ref, ariaLabel: label + ' 추이', emptyText: label + ' 자료가 없습니다.' };
      }
      charts.deposit.update(chartSpec(depositPts, '고객예탁금'));
      charts.credit.update(chartSpec(creditPts, '신용잔고'));
      function pctText(v) { return global.NineUI.signedPercent(v); }
      function chg(change, pct) {
        if (change == null) return '<td class="num">-</td>';
        return '<td class="num ' + (change > 0 ? 'up' : change < 0 ? 'down' : '') + '">' + esc(fmtEok(change, true)) + '<small> (' + pctText(pct) + ')</small></td>';
      }
      function rowHtml(label, st) {
        return '<tr><th scope="row">' + label + '</th><td class="num">' + (st.last == null ? '-' : esc(fmtEok(st.last))) + '</td>' + chg(st.change5, st.pct5) + chg(st.change20, st.pct20)
          + '<td class="num ' + (st.vsAvg20Pct > 0 ? 'up' : st.vsAvg20Pct < 0 ? 'down' : '') + '">' + pctText(st.vsAvg20Pct) + '</td></tr>';
      }
      q('[data-if-baltable] tbody').innerHTML = rowHtml('고객예탁금', deposits) + rowHtml('신용잔고', credit);
      q('[data-if-balnote]').textContent = '변화율 ±' + TREND_PCT + '% 이내는 보합권으로 봅니다. 기준일 ' + (deposits.lastDate || '-') + ' · 자료 ' + deposits.count + '거래일(확보된 만큼만 계산).';
      var s = summarizeBalances(deposits, credit);
      q('[data-if-balsum]').innerHTML = '<ul class="ifl-lines">' + s.lines.map(function (l) {
        return '<li><span class="ifl-lk">' + esc(l.label) + '</span><span class="ifl-lv ' + (l.tone || '') + '">' + esc(l.text) + '</span></li>';
      }).join('') + '</ul>' + (s.sentences.length ? '<div class="ifl-sentence">' + s.sentences.map(esc).join(' ') + '</div>' : '')
        + '<div class="ifl-note">위 문장은 정해진 계산 규칙(고객예탁금·신용잔고 20거래일 변화율 ±' + TREND_PCT + '%)으로 만든 자료 요약이며 매수·매도 추천이 아닙니다.</div>';
    }
    render();

    return {
      update: function (funds) { state.funds = funds; render(); },
      redraw: function () { Object.keys(charts).forEach(function (k) { charts[k].redraw(); }); },
      destroy: function () { Object.keys(charts).forEach(function (k) { charts[k].destroy(); }); }
    };
  }

  /* 홈 요약(작은 카드): 원본 '누적 순매수 추이'의 동일한 20거래일 누적 계산을 사용.
     진입점 하나로 지수/시장별 차트 모두 그리며 대시보드에 계산식 복제 금지. */
  function miniChart(rows, options) {
    var opts = options || {}, intraday = opts.period === 'intraday';
    var data = Array.isArray(rows) ? rows : [], cum;
    if (intraday) {
      data = intradayRows(data, opts.date);
      if (!data.length) return '<div class="hmb-investor-spark-empty">장중 저장 관측값 없음</div>';
      cum = {dates: data.map(function (r) { return slotLabel(r.slot); }), series: {}, index: [], days: 1};
      INVESTORS.forEach(function (inv, i) {
        cum.series[inv.key] = data.map(function (r) { return validAmount(r[['frgn','orgn','ind'][i]]) ? Number(r[['frgn','orgn','ind'][i]]) : null; });
      });
    } else {
      data = data.filter(function (r) {
        return r && /^\d{4}-\d{2}-\d{2}$/.test(String(r.date || ''))
          && INVESTORS.every(function (i) { return validAmount(r[i.key]); });
      });
      if (!data.length) return '<div class="hmb-investor-spark-empty">누적 수급 자료 없음</div>';
      cum = cumulative(data, opts.days || 20);
    }
    var n = cum.dates.length;
    if (!intraday && n < 2) return '<div class="hmb-investor-spark-empty">누적 수급 자료 없음</div>';
    var width = 240, height = 70, left = 3, right = width - 3, top = 5, bottom = height - 5;
    var amounts = [0];
    INVESTORS.forEach(function (inv) {
      cum.series[inv.key].forEach(function (v) { if (validAmount(v)) amounts.push(v); });
    });
    var min = Math.min.apply(Math, amounts), max = Math.max.apply(Math, amounts);
    var gap = Math.max(1, (max - min) * .08);
    min -= gap; max += gap;
    function x(i) { return left + (right - left) * (intraday ? data[i].slot / 13 : i / (n - 1)); }
    function y(v) { return bottom - (v - min) / (max - min) * (bottom - top); }
    function fmt(v) {
      var a = Math.abs(v);
      return (v > 0 ? '+' : v < 0 ? '-' : '') + (a >= 10000 ? (a / 10000).toFixed(2) + '조' : Math.round(a).toLocaleString('ko-KR') + '억');
    }
    var svg = '<line x1="' + left + '" x2="' + right + '" y1="' + y(0).toFixed(2)
      + '" y2="' + y(0).toFixed(2) + '" stroke="var(--hmb-line, #e0e4e8)" stroke-width=".8" vector-effect="non-scaling-stroke"/>';
    INVESTORS.forEach(function (inv) {
      var arr = cum.series[inv.key], groups = [], group = [];
      arr.forEach(function (v, i) {
        if (!validAmount(v)) { if (group.length) groups.push(group); group = []; return; }
        if (intraday && group.length && data[i].slot !== data[group[group.length-1]].slot + 1) { groups.push(group); group = []; }
        group.push(i);
      });
      if (group.length) groups.push(group);
      groups.forEach(function (g) {
        if (g.length < 2) return;
        svg += '<polyline points="' + g.map(function (i) { return x(i).toFixed(2) + ',' + y(arr[i]).toFixed(2); }).join(' ')
          + '" fill="none" stroke="' + inv.color + '" stroke-width="1.6" stroke-linejoin="round" stroke-linecap="round" vector-effect="non-scaling-stroke">'
          + '<title>' + inv.label + ' 누적 ' + fmt(arr[g[g.length-1]]) + '</title></polyline>';
      });
      arr.forEach(function (v, i) {
        if (!validAmount(v)) return;
        // Isolated samples remain visible; never join missing slots or fields.
        if (intraday || i === n-1) svg += '<circle cx="' + x(i).toFixed(2) + '" cy="' + y(v).toFixed(2) + '" r="1.8" fill="' + inv.color + '"><title>'
          + esc(cum.dates[i] + ' · ' + inv.label + ' 누적 ' + fmt(v)) + '</title></circle>';
      });
    });
    var indexes = cum.index.filter(function (v) { return v != null && isFinite(Number(v)); });
    var showIndex = !intraday && opts.showIndex !== false && indexes.length >= 2;
    if (showIndex) {
      var low = Math.min.apply(Math, indexes), high = Math.max.apply(Math, indexes);
      var span = high - low || 1, paths = [], group = [];
      cum.index.forEach(function (v, i) {
        if (v == null || !isFinite(Number(v))) {
          if (group.length > 1) paths.push(group.join(' '));
          group = [];
          return;
        }
        group.push(x(i).toFixed(2) + ',' + (bottom - (Number(v) - low) / span * (bottom - top)).toFixed(2));
      });
      if (group.length > 1) paths.push(group.join(' '));
      paths.forEach(function (pts) {
        svg += '<polyline points="' + pts
          + '" fill="none" stroke="var(--hmb-mute, #808a96)" stroke-width="1.1" stroke-dasharray="3 3" opacity=".75" vector-effect="non-scaling-stroke">'
          + '<title>' + esc(opts.market || '시장') + ' 지수(별도 축)</title></polyline>';
      });
    }
    var points = [];
    cum.dates.forEach(function (date, i) {
      var tip = (intraday ? opts.date + ' · ' + date + ' KST 슬롯' : date) + '\n' + INVESTORS.map(function (inv) {
        return inv.label + ' 누적 ' + (validAmount(cum.series[inv.key][i]) ? fmt(cum.series[inv.key][i]) : '미관측');
      }).join(' · ');
      if (intraday) tip += '\n실제 관측 ' + data[i].asOf;
      else if (cum.index[i] != null && isFinite(cum.index[i])) tip += '\n지수 ' + Number(cum.index[i]).toLocaleString('ko-KR', {maximumFractionDigits:2}) + ' (별도 축)';
      INVESTORS.forEach(function (inv) {
        var v = cum.series[inv.key][i];
        if (validAmount(v)) points.push([Math.round(x(i) / width * 10000) / 100, Math.round(y(v) / height * 10000) / 100, tip]);
      });
    });
    var first = cum.dates[0], last = cum.dates[n - 1];
    var label = (opts.market || '시장') + (intraday ? ' ' + opts.date + ' 당일 30분 슬롯별 누적 순매수 (재합산 없음)' : ' 최근 ' + cum.days + '거래일 누적 순매수');
    return '<div class="hmb-investor-spark-wrap hmb-investor-mini-cumulative" data-hover-points="' + esc(JSON.stringify(points))
      + '"><svg class="hmb-investor-spark" viewBox="0 0 ' + width + ' ' + height
      + '" preserveAspectRatio="none" role="img" aria-label="' + esc(label) + '">'
      + svg + '</svg></div>'
      + (intraday ? '<div class="hmb-investor-mini-dates"><span>09:00</span><span>12:00</span><span>15:30</span></div>'
        : '<div class="hmb-investor-mini-dates"><span>' + esc(first === '기간 시작' ? '누적 시작' : first.slice(5)) + '</span><span>' + esc(last.slice(5)) + '</span></div>');
  }

  function validAmount(v) { return v != null && v !== '' && typeof v !== 'boolean' && isFinite(Number(v)); }
  function slotLabel(slot) {
    var minutes = 540 + slot * 30;
    return String(Math.floor(minutes/60)).padStart(2, '0') + ':' + String(minutes%60).padStart(2, '0');
  }
  function intradayRows(rows, date) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(date || ''))) return [];
    var slots = {};
    (Array.isArray(rows) ? rows : []).forEach(function (r) {
      if (!r || !Number.isInteger(r.slot) || r.slot < 0 || r.slot > 13 || !r.asOf) return;
      var stamp = Date.parse(r.asOf), start = Date.parse(date + 'T09:00:00+09:00');
      var minute = (stamp - start) / 60000;
      // Backend stores each slot's last observation, including the final 15:30 minute.
      if (!isFinite(stamp) || minute < r.slot*30 || minute >= (r.slot === 13 ? 391 : (r.slot+1)*30)) return;
      if (!['frgn','orgn','ind'].some(function (k) { return validAmount(r[k]); })) return;
      if (!slots[r.slot] || stamp > Date.parse(slots[r.slot].asOf)) slots[r.slot] = r;
    });
    return Object.keys(slots).map(function (k) { return slots[k]; }).sort(function (a,b) { return a.slot-b.slot; });
  }


  // Compact summary of the same validated intraday snapshot; never sum cumulative slots.
  function miniBars(rows, options) {
    var opts = options || {}, contracts = opts.unit === 'contracts';
    var valid = contracts && opts.snapshot ? [opts.snapshot] : intradayRows(rows, opts.date);
    if (!valid.length) return '<div class="hmb-investor-spark-empty">장중 저장 관측값 없음</div>';
    var last = valid[valid.length-1], fields = ['frgn','orgn','ind'];
    var maximum = Math.max(1, Number(opts.maxAbs) || 0);
    fields.forEach(function (key) { if (validAmount(last[key])) maximum = Math.max(maximum, Math.abs(Number(last[key]))); });
    return '<div class="hmb-investor-bars" role="list" aria-label="' + esc((opts.market || '시장') + ' ' + (opts.date || '') + ' 당일 누적 순매수; 막대 길이는 ' + (contracts ? '절대계약수' : '절대금액')) + '">'
      + INVESTORS.map(function (inv,i) {
        var raw = last[fields[i]], known = validAmount(raw), value = known ? Number(raw) : null;
        var width = known ? Math.min(100, Math.abs(value)/maximum*100) : 0;
        var amount = known ? (value > 0 ? '+' : value < 0 ? '−' : '') + Math.round(Math.abs(value)).toLocaleString('ko-KR') + (contracts ? '계약' : '억') : '미관측';
        var direction = known ? value > 0 ? '순매수' : value < 0 ? '순매도' : '보합' : '';
        return '<div class="hmb-investor-bar-row" role="listitem" style="--investor-color:' + inv.color + ';--investor-fill:' + (i === 0 ? 'var(--chart-fill-up)' : i === 1 ? 'var(--chart-fill-down)' : 'color-mix(in srgb, var(--investor-color) 13%, transparent)') + '">'
          + '<span class="hmb-investor-bar-name">' + inv.label + '</span>'
          + '<div class="hmb-investor-bar-track"><i aria-hidden="true" style="width:' + width.toFixed(2) + '%"></i>'
          + '<span class="hmb-investor-bar-value">' + amount + '<small>' + direction + '</small></span></div></div>';
      }).join('') + '</div>';
  }

  // Futures observations use server retrieval timestamps, never fabricated exchange ticks.
  function futuresActivity(participants) {
    var checked = {}, total = 0, sells = 0;
    ['foreign','institution','individual','other'].forEach(function(key) {
      var p = participants && participants[key], fields = p && [p.buy,p.sell,p.net];
      if (!fields || !fields.every(function(v){return typeof v === 'number' && Number.isSafeInteger(v);}) || p.buy < 0 || p.sell < 0 || p.buy-p.sell !== p.net) return;
      checked[key] = {buy:p.buy,sell:p.sell,net:p.net};
      total += p.buy; sells += p.sell;
    });
    return {participants:checked,totalContracts:Object.keys(checked).length===4 && total===sells ? total : null};
  }

  function futuresRows(rows, date) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(date || ''))) return [];
    var start = Date.parse(date + 'T08:45:00+09:00'), slots = {};
    (Array.isArray(rows) ? rows : []).forEach(function (r) {
      var ts = Number(r && r.ts), elapsed = (ts * 1000 - start) / 60000;
      if (!isFinite(ts) || ts <= 0 || elapsed < 0 || elapsed > 450) return;
      // 마감(15:45) 뒤 16:15까지의 관측은 늦게 도착한 최종값이라 마지막 칸(14)에 둔다.
      var slot = Math.min(14, Math.floor(elapsed / 30));
      if (!slots[slot] || ts > slots[slot].ts) slots[slot] = Object.assign({}, r, {ts:ts,slot:slot});
    });
    var out = Object.keys(slots).map(function (k) { return slots[k]; }).sort(function (a,b) { return a.slot-b.slot; });
    out.forEach(function (r,i) {
      var before = out[i-1], continuous = before && r.slot === before.slot+1 && r.ts-before.ts <= 2400;
      r.previousTs = continuous ? before.ts : null;
      r.activity = futuresActivity(r.participants);
      r.activityDelta = {participants:{},totalContracts:null};
      if (continuous) {
        var deltas = {};
        ['foreign','institution','individual','other'].forEach(function(key) {
          var p=r.activity.participants[key], prev=before.activity.participants[key];
          if(p && prev && p.buy>=prev.buy && p.sell>=prev.sell)
            deltas[key]={buy:p.buy-prev.buy,sell:p.sell-prev.sell,net:p.net-prev.net};
        });
        r.activityDelta=futuresActivity(deltas);
      }
      ['foreign','institution','individual'].forEach(function (key) {
        r[key] = validAmount(r[key]) ? Number(r[key]) : null;
        r[key+'Delta'] = continuous && r[key]!=null && validAmount(before[key]) ? r[key]-Number(before[key]) : null;
      });
    });
    return out;
  }



  // One observed time axis, two independently scaled net-contract panels.
  // 2026-11-30: opts.unit==='eok'이면 네이버 순매수 금액(억원)으로 표기한다. 기본은 기존 계약 단위.
  function futuresChart(rows, options) {
    var opts=options||{}, actor=['foreign','institution','individual','all'].indexOf(opts.actor)>=0?opts.actor:'all';
    var unitLabel=opts.unit==='eok'?'억원':'계약';
    var actors=actor==='all'?['foreign','institution','individual']:[actor], names={foreign:'외국인',institution:'기관',individual:'개인'};
    var data=futuresRows(rows,opts.date), cum=[];
    data.forEach(function(r){actors.forEach(function(k){if(validAmount(r[k]))cum.push(Math.abs(r[k]));});});
    var cm=Math.max.apply(null,[1].concat(cum));
    var xOf=function(slot){return 4+slot/14*92;};
    var fmt=function(v){return (v>0?'+':v<0?'−':'')+Math.abs(v).toLocaleString('ko-KR');};
    var time=function(ts){return new Date(ts*1000).toLocaleTimeString('ko-KR',{timeZone:'Asia/Seoul',hour12:false});};
    var marks=[5,50,95].map(function(y){return '<line x1="4" x2="96" y1="'+y+'" y2="'+y+'" class="hmb-investor-zero" vector-effect="non-scaling-stroke"/>';}).join('');
    actors.forEach(function(k){
      var points=[],prevSlot=null;
      function flush(){if(points.length>1)marks+='<polyline class="hff-flow-line hff-actor-'+k+'" points="'+points.join(' ')+'" vector-effect="non-scaling-stroke"/>';points=[];}
      data.forEach(function(r){
        if(!validAmount(r[k])){flush();prevSlot=null;return;}
        if(prevSlot!==null&&r.slot!==prevSlot+1)flush();
        var x=xOf(r.slot),y=50-r[k]/cm*45;points.push(x+','+y);
        marks+='<path data-futures-slot="'+r.slot+'" class="hff-flow-dot hff-actor-'+k+'" d="M'+x+' '+y+'h0.001" vector-effect="non-scaling-stroke"><title>'+esc(names[k]+' '+time(r.ts)+' 서버 관측 · 누적 '+fmt(r[k])+unitLabel)+'</title></path>';
        prevSlot=r.slot;
      });
      flush();
    });
    var legend='<div class="hff-legend">'+actors.map(function(k){return '<span class="hff-actor-'+k+'">'+names[k]+'</span>';}).join('')+'<small>당일 누적 순매수 · '+unitLabel+'</small></div>';
    var axis=function(max){return '<div class="hff-axis-scale"><span>+'+max.toLocaleString('ko-KR')+'</span><span>0</span><span>−'+max.toLocaleString('ko-KR')+'</span></div>';};
    var empty=!data.length?'장중 관측 이력 대기 · 과거 구간 복원 안 함':!cum.length?'유효한 순매수 관측 없음':'';
    return legend+'<div class="hff-chart-shell"><div class="hff-value-axis" aria-hidden="true">'+axis(cm)+'</div><div class="hmb-investor-spark-wrap hff-timeline"><svg class="hmb-investor-spark hff-combined-plot" viewBox="0 0 100 100" preserveAspectRatio="none" role="img" aria-label="'+esc((opts.date||'관측 대기')+' 당일 누적 순매수 선. 선택 구간 증감은 아래 카드에서 확인. 관측 공백과 초기 구간은 이어 그리지 않음')+'">'+marks+'</svg>'+(empty?'<span class="hff-empty">'+empty+'</span>':'')+'</div><div class="hmb-investor-axis"><span>08:45</span><span>12:15</span><span>15:45 KST</span></div></div>';
  }


  // 2026-12-23: 선물 3주체 요약 상자(당일 누적·선택 구간 증감) - 홈과 시장지표 선물 화면이 함께 쓴다.
  function futuresKpis(row, options) {
    var opts = options || {}, eok = opts.unit === 'eok';
    var tone = opts.tone || function (v) { return v == null || v === 0 ? '' : v > 0 ? 'hff-up' : 'hff-down'; };
    var fmt = function (v) { return v == null ? '미집계' : (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v).toLocaleString('ko-KR', {maximumFractionDigits:0}); };
    var metric = function (label, v) { return '<div class="hff-kpi-metric"><small>' + label + (eok ? '(억원)' : '') + '</small><strong class="' + tone(v) + '">' + fmt(v) + '</strong></div>'; };
    return [['foreign','외국인'],['institution','기관'],['individual','개인']].map(function (a) {
      return '<div><span class="hff-actor-' + a[0] + '">' + a[1] + '</span>' + metric('당일 누적', row ? row[a[0]] : null)
        + metric('선택 구간 증감', row ? row[a[0] + 'Delta'] : null) + '</div>';
    }).join('');
  }

  function futuresActivityTable(rows, options) {
    var opts=options||{}, interval=opts.mode==='interval', data=futuresRows(rows,opts.date);
    function num(v){return v==null?'미집계':Number(v).toLocaleString('ko-KR');}
    function cell(p,net) {
      return '<td><b class="'+(net>0?'home-positive':net<0?'home-negative':'')+'">'+(net==null?'미집계':(net>0?'+':net<0?'−':'')+num(Math.abs(net)))+'</b><span>매수 '+num(p&&p.buy)+'</span><span>매도 '+num(p&&p.sell)+'</span></td>';
    }
    function rowHtml(row,label,activity,fields,extra) {
      return '<tr'+(typeof row.slot==='number'?' data-futures-row="'+row.slot+'"':'')+(row.slot===opts.selectedSlot?' class="is-selected"':'')+'><th scope="row">'+esc(label)+(extra?'<small>'+esc(extra)+'</small>':'')+'</th>'
        +'<td>'+num(activity.totalContracts)+'</td>'
        +['foreign','institution','individual','other'].map(function(key){
          var p=activity.participants[key],net=fields?fields[key]:p?p.net:null;
          return cell(p,net);
        }).join('')+'</tr>';
    }
    var html=data.map(function(row){
      var time=new Date(row.ts*1000).toLocaleTimeString('en-GB',{timeZone:'Asia/Seoul',hour:'2-digit',minute:'2-digit'});
      var start=interval&&row.previousTs?new Date(row.previousTs*1000).toLocaleTimeString('en-GB',{timeZone:'Asia/Seoul',hour:'2-digit',minute:'2-digit'})+'→':'';
      var fields={};['foreign','institution','individual'].forEach(function(k){fields[k]=row[k+(interval?'Delta':'')];});
      var activity=interval?row.activityDelta:row.activity;fields.other=activity.participants.other?activity.participants.other.net:null;
      return rowHtml(row,start+time,activity,fields,interval&&!row.previousTs?'이전 관측 없음':'서버 관측');
    }).join('');
    var snapshot=opts.snapshot, footer='';
    if(snapshot && snapshot.available && snapshot.participants) {
      var stamp=String(snapshot.retrievedAt||''),time=stamp?new Date(stamp).toLocaleTimeString('en-GB',{timeZone:'Asia/Seoul',hour:'2-digit',minute:'2-digit'}):'시각 미확인';
      footer='<tfoot>'+rowHtml({},'최근 조회 '+time,futuresActivity(snapshot.participants),null,'당일 누적 · 원본 시각 미제공'+(snapshot.stale?' · 지연':''))+'</tfoot>';
    }
    return '<div class="hff-activity-scroll"><table class="hff-activity-table"><caption>'+(interval?'직전 관측 이후 구간 계약 수':'각 관측 시점까지 당일 누적 계약 수')+' · 30분별 마지막 관측 · 단위 계약</caption><thead><tr><th>관측 시각(KST)</th><th>전체 거래량</th><th>외국인</th><th>기관</th><th>개인</th><th>기타법인</th></tr></thead><tbody>'+html+'</tbody>'+footer+'</table></div>'
      +'<p class="hff-activity-note">전체=외국인·기관·개인·기타법인의 매수 합계(매도 합계와 일치할 때만 표시). 매수+매도 합산 아님. 기존 순매수만 저장된 시간대의 매수·매도·전체는 미집계입니다.</p>';
  }

  /* 홈 '증시 수급 추이' 카드(2026-11-20): 시장지표 국내 수급과 같은 `/domestic-market-indicators` 응답만 쓴다.
     예탁금·신용은 03 증시자금의 balanceSeries/balanceStats/summarizeBalances를 그대로 재사용한다.
     (2026-11-20 사용자 지시: 투자자 순매수 표·거래량 줄은 빼고 그래프+그래프 위 수치만 남긴다.)
     결측은 0으로 바꾸지 않고 '자료 없음'으로 둔다. 추천·점수 아님. */
  function liquiditySpark(points, avg) {
    var take = points.slice(Math.max(0, points.length - BALANCE_CHART_DAYS));
    if (take.length < 2) return '<div class="hmb-investor-spark-empty">추이 자료 부족</div>';
    var vals = take.map(function (p) { return p[1]; }).concat(avg != null ? [avg] : []);
    var lo = Math.min.apply(Math, vals), hi = Math.max.apply(Math, vals), pad = Math.max(1, (hi - lo) * .08);
    lo -= pad; hi += pad;
    var w = 240, h = 56, n = take.length;
    function x(i) { return (3 + (w - 6) * i / (n - 1)).toFixed(2); }
    function y(v) { return (h - 4 - (v - lo) / (hi - lo) * (h - 8)).toFixed(2); }
    var svg = avg != null ? '<line class="hlq-avg" x1="3" x2="' + (w - 3) + '" y1="' + y(avg) + '" y2="' + y(avg) + '" vector-effect="non-scaling-stroke"><title>20거래일 평균 ' + esc(fmtEok(avg)) + '</title></line>' : '';
    svg += '<polyline class="hlq-line" fill="none" points="' + take.map(function (p, i) { return x(i) + ',' + y(p[1]); }).join(' ') + '" vector-effect="non-scaling-stroke"/>';
    svg += '<circle class="hlq-dot" r="2" cx="' + x(n - 1) + '" cy="' + y(take[n - 1][1]) + '"><title>' + esc(take[n - 1][0] + ' ' + fmtEok(take[n - 1][1])) + '</title></circle>';
    return '<svg class="hlq-spark" viewBox="0 0 ' + w + ' ' + h + '" preserveAspectRatio="none" role="img" aria-label="최근 ' + n + '거래일 추이">' + svg + '</svg>'
      + '<div class="hmb-investor-mini-dates"><span>' + esc(mmdd(take[0][0])) + '</span><span>' + esc(mmdd(take[n - 1][0])) + '</span></div>';
  }

  function homeLiquidity(data, options) {
    var opts = options || {}, d = data || {}, funds = d.funds || {};
    var depPts = balanceSeries(funds, 'deposits'), crdPts = balanceSeries(funds, 'credit');
    var dep = balanceStats(depPts), crd = balanceStats(crdPts);
    function pct(v) { return v == null ? '-' : (v > 0 ? '+' : '') + v.toFixed(1) + '%'; }
    function tone(v) { return v > 0 ? 'home-positive' : v < 0 ? 'home-negative' : 'home-neutral'; }
    function balance(label, desc, st, pts) {
      return '<div class="hlq-balance"><div class="hlq-name"><strong>' + label + '</strong><small>' + desc + '</small></div>'
        + '<div class="hlq-value">' + (st.last == null ? '자료 없음' : esc(fmtEok(st.last))) + '</div>'
        + '<div class="hlq-change"><span class="' + tone(st.pct20) + '">20거래일 ' + pct(st.pct20) + '</span><span class="' + tone(st.pct5) + '">5거래일 ' + pct(st.pct5) + '</span></div>'
        + liquiditySpark(pts, st.avg20) + '</div>';
    }
    var sameDate = dep.lastDate && dep.lastDate === crd.lastDate;
    var dateLabel = sameDate ? '예탁금·신용 기준일 ' + dep.lastDate
      : '예탁금 기준일 ' + (dep.lastDate || '미확인') + ' · 신용 기준일 ' + (crd.lastDate || '미확인');
    var sentence = sameDate ? summarizeBalances(dep, crd).sentences.join(' ') : '';
    return '<div class="hlq-balances">' + balance('고객예탁금', '주식 살 대기자금', dep, depPts) + balance('신용잔고', '빚내서 산 금액', crd, crdPts) + '</div>'
      + (sentence ? '<p class="hlq-sentence">' + esc(sentence) + '</p>' : '')
      + '<small class="ui-kpi-source">' + esc(dateLabel) + ' · 점선은 20거래일 평균 · '
      + '<a href="' + esc(opts.detailUrl || '/page/market?view=index&tab=domestic&section=funds') + '">자세히</a></small>';
  }

  global.InvestorFlow = {
    homeLiquidity: homeLiquidity,
    mount: mount,
    miniChart: miniChart,
    miniBars: miniBars,
    futuresChart: futuresChart,
    futuresRows: futuresRows,
    futuresKpis: futuresKpis,
    futuresActivityTable: futuresActivityTable,
    futuresActivity: futuresActivity,
    intradayRows: intradayRows,
    mountBalance: mountBalance,
    _calc: { cumulative: cumulative, streak: streak, balanceStats: balanceStats, balanceSeries: balanceSeries, summarize: summarize, summarizeInvestors: summarizeInvestors, summarizeBalances: summarizeBalances, lastRows: lastRows, sumOf: sumOf, PERIODS: PERIODS, TREND_PCT: TREND_PCT, INVESTORS: INVESTORS,
      mmdd: mmdd, lineSpec: lineSpec, turnoverStats: turnoverStats, turnoverSpec: turnoverSpec }
  };
})(window);


