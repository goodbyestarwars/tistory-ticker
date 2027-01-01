/**
 * 종목분석 수급 탭 "투자자별 일별 매매" 표(2027-01-01 사용자 요청: 키움 [0796] 종목별투자자와 같은 구성, 1년치).
 * 자료: VM /foreign-flow/{code}/daily (KIS 통합, 금액은 백만원 단위 실제 금액).
 * 한 화면에 10거래일(2주)이 보이고 나머지는 표 안에서 스크롤한다. js/foreign-flow.js가 수급 탭을 처음 열 때 불러온다.
 */
(function (global) {
  'use strict';
  var API = 'https://goodbyestar.cloud/foreign-flow/';
  var LABELS = {
    ind: '개인', foreign: '외국인', inst: '기관계', finance: '금융투자', insurance: '보험', trust: '투신', etc_finance: '기타금융',
    bank: '은행', pension: '연기금등', 'private': '사모펀드', nation: '국가', etc_corp: '기타법인', etc_foreign: '내외국인'
  };
  // 응답 v 배열 안의 위치: [순매수 수량, 순매수 금액, 매수 수량, 매수 금액, 매도 수량, 매도 금액]
  var SIDE = { net: 0, buy: 2, sell: 4 };
  var SIDE_LABEL = { net: '순매수', buy: '매수', sell: '매도' };
  var PRESETS = [['5', '5일'], ['10', '10일'], ['20', '20일'], ['m1', '1개월'], ['m3', '3개월'], ['m6', '6개월'], ['m12', '1년']];
  var cache = {};

  function esc(v) { return global.NineUI.escapeHtml(v); }
  function valueOf(row, col, st) {
    var cell = row.v && row.v[col];
    var v = cell ? cell[SIDE[st.side] + (st.kind === 'amt' ? 1 : 0)] : null;
    return v == null ? null : Number(v);
  }
  // 키움 화면처럼 0은 빈칸, 자료가 없으면 '-'(0과 구분한다). 천주는 반올림한다.
  function text(v, st) {
    if (v == null || !isFinite(v)) return '-';
    var n = st.kind === 'qty' && st.unit === 'k' ? Math.sign(v) * Math.round(Math.abs(v) / 1000) : Math.round(v);
    if (!n) return '';
    return (n > 0 && st.side === 'net' ? '+' : '') + n.toLocaleString('ko-KR');
  }
  function tone(v, st) { return st.side !== 'net' || !v ? '' : v > 0 ? 'ff-buy' : 'ff-sell'; }

  /** 기간 안의 합계. 자료 없는 날은 빼고 몇 칸이 빠졌는지 센다. */
  function totals(rows, from, to, st, count) {
    var sums = [], missing = 0, days = 0;
    for (var i = 0; i < count; i++) sums.push(null);
    rows.forEach(function (row) {
      if (row.date < from || row.date > to) return;
      days++;
      var hole = false;
      for (var c = 0; c < count; c++) {
        var v = valueOf(row, c, st);
        if (v == null) hole = true; else sums[c] = (sums[c] || 0) + v;
      }
      if (hole) missing++;
    });
    return { sums: sums, days: days, missing: missing };
  }
  function shiftMonths(date, months) {
    var p = date.split('-').map(Number), last = new Date(Date.UTC(p[0], p[1] - months, 0)).getUTCDate();
    return new Date(Date.UTC(p[0], p[1] - 1 - months, Math.min(p[2], last))).toISOString().slice(0, 10);
  }
  function rangeOf(rows, preset) {
    var to = rows[0].date, from;
    if (preset.charAt(0) === 'm') from = new Date(Date.parse(shiftMonths(to, Number(preset.slice(1))) + 'T00:00:00Z') + 86400000).toISOString().slice(0, 10);
    else from = rows[Math.min(Number(preset), rows.length) - 1].date;
    var oldest = rows[rows.length - 1].date;
    return { from: from < oldest ? oldest : from, to: to };
  }
  function weekOf(date) { return Math.floor((Date.parse(date + 'T00:00:00Z') / 86400000 + 3) / 7); } // 월요일 시작

  function tableHtml(data, st) {
    var cols = data.columns, rows = data.rows;
    var sum = totals(rows, st.from, st.to, st, cols.length);
    var html = '<table class="ffi-table"><thead><tr><th scope="col">일자</th><th scope="col">종가</th>'
      + '<th scope="col"><button type="button" data-ffi="change" title="대비와 등락률 바꾸기">' + (st.change === 'pct' ? '등락률' : '대비') + '</button></th><th scope="col">거래량</th>'
      + cols.map(function (c) { return '<th scope="col" class="ffi-h-' + c + '">' + LABELS[c] + '</th>'; }).join('') + '</tr>'
      + '<tr class="ffi-total"><th scope="row">누적' + SIDE_LABEL[st.side] + '</th><td colspan="3">' + (st.from + '~' + st.to).replace(/\d\d(\d\d)-(\d\d)-(\d\d)/g, '$1/$2/$3') + '</td>'
      + sum.sums.map(function (v) { return '<td class="' + tone(v, st) + '">' + text(v, st) + '</td>'; }).join('') + '</tr></thead><tbody>';
    var firstWeek = weekOf(rows[0].date);
    rows.forEach(function (r) {
      var up = r.change > 0, down = r.change < 0;
      var diff = r.change == null ? '-' : st.change === 'pct'
        ? (r.change_pct == null ? '-' : (r.change_pct > 0 ? '+' : '') + Number(r.change_pct).toFixed(2) + '%')
        : (up ? '▲' : down ? '▼' : '') + Math.abs(r.change).toLocaleString('ko-KR');
      var cls = up ? 'ff-buy' : down ? 'ff-sell' : '';
      html += '<tr class="' + ((firstWeek - weekOf(r.date)) % 2 ? 'ffi-alt' : '') + '"><th scope="row">' + r.date.slice(2).replace(/-/g, '/')
        + (r.provisional ? '<i title="확정 전 잠정 값">*</i>' : '') + '</th>'
        + '<td class="' + cls + '">' + (r.close == null ? '-' : r.close.toLocaleString('ko-KR')) + '</td><td class="' + cls + '">' + diff + '</td>'
        + '<td>' + (r.volume == null ? '-' : r.volume.toLocaleString('ko-KR')) + '</td>'
        + cols.map(function (c, i) { var v = valueOf(r, i, st); return '<td class="' + tone(v, st) + '">' + text(v, st) + '</td>'; }).join('') + '</tr>';
    });
    return { html: html + '</tbody></table>', sum: sum };
  }

  function seg(name, value, options, label) {
    return '<div class="ffi-seg" role="group" aria-label="' + label + '">' + options.map(function (o) {
      return '<button type="button" data-ffi="' + name + '" data-value="' + o[0] + '" aria-pressed="' + (o[0] === value) + '">' + o[1] + '</button>';
    }).join('') + '</div>';
  }

  function render(mount, data, st, loadingMore) {
    var old = mount.querySelector('.ffi-scroll'), top = old ? old.scrollTop : 0, left = old ? old.scrollLeft : 0;
    var t = tableHtml(data, st), oldest = data.rows[data.rows.length - 1].date, newest = data.rows[0].date;
    var notes = [];
    if (data.rows.some(function (r) { return r.provisional; })) notes.push('* 표시한 날은 확정 전이라 한국거래소 거래만 담은 잠정 값입니다.');
    if (t.sum.missing) notes.push('누적에서 자료가 빠진 날 ' + t.sum.missing + '일이 있습니다.');
    if (loadingMore) notes.push('1년치를 불러오는 중입니다.');
    else if (!data.complete) notes.push('지금은 ' + oldest.replace(/-/g, '.') + ' 자료까지만 받을 수 있습니다.');
    mount.innerHTML = '<div class="ffi-bar">'
      + seg('kind', st.kind, [['amt', '금액'], ['qty', '수량']], '금액 또는 수량')
      + seg('side', st.side, [['net', '순매수'], ['buy', '매수'], ['sell', '매도']], '매매 구분')
      + (st.kind === 'qty' ? seg('unit', st.unit, [['k', '천주'], ['1', '단주']], '수량 단위') : '<span class="ffi-unit">단위: 백만원</span>')
      + '</div><div class="ffi-bar ffi-range"><span class="ffi-label">누적 기간</span>'
      + seg('preset', st.preset, PRESETS, '누적 기간')
      + '<span class="ffi-dates"><input type="date" data-ffi-date="from" aria-label="누적 시작일" min="' + oldest + '" max="' + newest + '" value="' + st.from + '"><span>~</span>'
      + '<input type="date" data-ffi-date="to" aria-label="누적 종료일" min="' + oldest + '" max="' + newest + '" value="' + st.to + '"></span>'
      + '<span class="ffi-unit">' + t.sum.days + '거래일</span></div>'
      + '<div class="ffi-scroll" tabindex="0" role="region" aria-label="투자자별 일별 매매 표">' + t.html + '</div>'
      + (notes.length ? '<p class="ffi-note">' + esc(notes.join(' ')) + '</p>' : '');
    var box = mount.querySelector('.ffi-scroll');
    // 실제 줄 높이로 10거래일(2주)까지만 보이게 한다. 숨은 상태면 CSS 기본 높이를 쓴다.
    var tenth = box.querySelectorAll('tbody tr')[9], head = box.querySelector('thead');
    if (tenth && tenth.offsetHeight) {
      var zoom = box.offsetHeight / box.getBoundingClientRect().height || 1; // 화면 전체에 zoom이 걸려 있으면 실측값을 되돌린다
      box.style.maxHeight = Math.ceil((tenth.getBoundingClientRect().bottom - head.getBoundingClientRect().top) * zoom + box.offsetHeight - box.clientHeight) + 'px';
    }
    box.scrollTop = top; box.scrollLeft = left;
  }

  function request(code, days) {
    return global.NineHttp.json(API + encodeURIComponent(code) + '/daily?days=' + days, { timeoutMs: 45000 }).then(function (payload) {
      var d = payload && payload.data;
      if (!d || !Array.isArray(d.rows) || !d.rows.length || !Array.isArray(d.columns)) throw new Error('투자자별 일별 자료 없음');
      return d;
    });
  }

  /** 최근 30일을 먼저 그리고 1년치로 바꾼다. 처음부터 실패하면 reject(호출부가 예전 표를 보여 준다). */
  function mount(el, code) {
    var st = { kind: 'amt', side: 'net', unit: 'k', change: 'diff', preset: 'm1', from: '', to: '' };
    var data = null, more = false;
    function applyPreset() {
      if (!st.preset) return;
      var r = rangeOf(data.rows, st.preset); st.from = r.from; st.to = r.to;
    }
    function draw() { applyPreset(); render(el, data, st, more); }
    el.addEventListener('click', function (ev) {
      var b = ev.target.closest('[data-ffi]');
      if (!b || !data) return;
      var name = b.getAttribute('data-ffi');
      if (name === 'change') st.change = st.change === 'pct' ? 'diff' : 'pct';
      else st[name] = b.getAttribute('data-value');
      draw();
      var again = el.querySelector(name === 'change' ? '[data-ffi="change"]' : '[data-ffi="' + name + '"][data-value="' + st[name] + '"]');
      if (again) again.focus({ preventScroll: true });
    });
    el.addEventListener('change', function (ev) {
      var which = ev.target.getAttribute('data-ffi-date');
      if (!which || !data || !ev.target.value) return;
      st[which] = ev.target.value; st.preset = '';
      if (st.from > st.to) { if (which === 'from') st.to = st.from; else st.from = st.to; }
      draw();
    });
    var hit = cache[code];
    if (hit && Date.now() - hit.t < 300000) { data = hit.data; draw(); return Promise.resolve(data); }
    return request(code, 30).then(function (d) {
      data = d; more = true; draw();
      return request(code, 252).then(function (full) {
        more = false; data = full;
        if (full.complete) cache[code] = { t: Date.now(), data: full };
        draw();
        return full;
      }, function () { more = false; data.complete = false; draw(); return data; });
    });
  }

  global.NineInvestorDaily = { mount: mount, totals: totals, rangeOf: rangeOf, text: text, weekOf: weekOf };
})(window);
