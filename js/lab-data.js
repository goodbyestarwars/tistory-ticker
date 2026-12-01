/**
 * 관리자 '시험 데이터'(2026-12-02 사용자 지시): /page/auto-trader?view=lab-data
 * - 헤지펀드 재진입 판정(시험): VM /lab/hf-reentry 의 날짜별 판정·판정 변경 내역·청산 가격대·금감원 국가별 표
 * - 서버가 날짜마다 그날까지의 수급만으로 다시 계산하므로, 기존 수급 수집이 쌓이면 내역이 자동으로 늘어난다.
 * 읽기 전용 연구 화면이며 검색기·자동매매·주문과 연결하지 않는다.
 */
(function (global) {
  'use strict';

  var VM = (global.NineAPI && global.NineAPI.vmUrl) || 'https://goodbyestar.cloud';
  var VERDICT_CLASS = { '재진입 확정': 'ok', '재진입 초기': 'warn', '청산 진행': 'bad', '중립': 'info' };
  var VERDICT_TIP = {
    '재진입 확정': '네 조건(10일 순매수·상승일 매수·하락일 흡수·변동성 하락)을 모두 충족했습니다.',
    '재진입 초기': '10일 순매수가 플러스이고 상승일에 사지만, 하락일 흡수나 변동성 하락은 아직입니다.',
    '청산 진행': '10일 순매도이고 하락일에 매도가 몰립니다(지수 등락과 수급이 같은 방향).',
    '중립': '위 어느 단계에도 해당하지 않습니다.'
  };
  var DAYS_STEP = 20;
  var CHANGES_SHOWN = 15;

  function esc(v) { return global.NineUI && global.NineUI.escapeHtml ? global.NineUI.escapeHtml(v == null ? '' : String(v)) : String(v == null ? '' : v).replace(/[&<>"']/g, function (c) { return '&#' + c.charCodeAt(0) + ';'; }); }
  function badge(v) { return '<span class="ld-badge ld-' + (VERDICT_CLASS[v] || 'info') + '" title="' + esc(VERDICT_TIP[v] || '') + '">' + esc(v || '-') + '</span>'; }
  function jo(eok) { return eok == null ? '-' : (eok >= 0 ? '+' : '−') + (Math.abs(eok) / 1e4).toFixed(1) + '조'; }
  function signCls(n) { return n > 0 ? 'ld-up' : n < 0 ? 'ld-down' : ''; }
  function pct(x, digits) { return x == null ? '-' : (x >= 0 ? '+' : '−') + (Math.abs(x) * 100).toFixed(digits == null ? 1 : digits) + '%'; }
  function num(x) { return x == null ? '-' : Number(x).toLocaleString('ko-KR', { maximumFractionDigits: 0 }); }
  function mark(ok) { return ok === true ? '<span class="ld-yes">충족</span>' : ok === false ? '<span class="ld-no">미충족</span>' : '<span class="ld-na">해당 없음</span>'; }
  function kst(iso) {
    if (!iso) return '-';
    var d = new Date(iso);
    return isNaN(d) ? esc(iso) : d.toLocaleString('ko-KR', { timeZone: 'Asia/Seoul', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false });
  }
  function table(head, rows, cls) {
    if (!rows.length) return '<p class="ld-empty">표시할 항목이 없습니다.</p>';
    return '<div class="ld-table-wrap"><table class="ld-table' + (cls ? ' ' + cls : '') + '"><thead><tr>' + head.map(function (h) { return '<th>' + esc(h) + '</th>'; }).join('')
      + '</tr></thead><tbody>' + rows.join('') + '</tbody></table></div>';
  }

  function shell(root) {
    root.innerHTML = ''
      + '<div class="ld-head"><p class="ld-sub">검증 중인 가설을 실제 데이터로 매일 다시 계산해 보는 관리자 전용 화면입니다. 매매 신호가 아니며 주문·검색기와 연결되지 않습니다.</p>'
      + '<div class="ld-actions"><span class="ld-asof" data-ld-asof>확인 중</span><button type="button" class="ld-btn" data-ld-refresh>새로고침</button></div></div>'
      + '<section class="ld-card"><div class="ld-card-head"><h3>헤지펀드 재진입 판정 <small>시험 · KOSPI 외국인</small></h3><div data-ld-verdict></div></div>'
      + '<p class="ld-note">가설: 고점 대비 −10% 한도로 운용하는 외국인 단기 자금은 한도에 닿으면 하락일에 몰아 팔고, 청산이 끝나 변동성이 줄면 다시 들어온다. 최근 10거래일 외국인 순매수로 단계를 판정합니다.</p>'
      + '<div data-ld-conds>불러오는 중…</div></section>'
      + '<section class="ld-card"><h3>다음 청산 가격대</h3><p class="ld-note">최근 60거래일 저점 이후 고점에서 −10% 가격입니다. 지금 들어온 자금이 같은 규칙을 쓰면 이 가격 근처에서 매도가 몰릴 수 있습니다.</p><div data-ld-stop>불러오는 중…</div></section>'
      + '<section class="ld-card"><h3>판정 변경 내역</h3><p class="ld-note">판정이 바뀐 날만 모았습니다. 날짜마다 그날까지의 데이터만으로 계산하므로 나중 데이터로 과거 판정이 바뀌지 않습니다.</p><div data-ld-changes>불러오는 중…</div></section>'
      + '<section class="ld-card"><h3>일별 계산 내역</h3><div data-ld-days>불러오는 중…</div></section>'
      + '<section class="ld-card"><h3>금감원 국가별 순매수 <small>월간 · 결제일 기준</small></h3><p class="ld-note">영국·케이맨제도는 헤지펀드 비중이 높은 자금으로 보는 대용 지표입니다(헤지펀드만 따로 집계한 값이 아님). 매월 중순 보도자료를 수동 반영합니다.</p><div data-ld-fss>불러오는 중…</div></section>'
      + '<section class="ld-card"><h3>선물 외국인 순매수 <small>참고 · 판정 제외</small></h3><div data-ld-futures>불러오는 중…</div></section>';
  }

  function renderVerdict(root, d) {
    var l = d.latest;
    root.querySelector('[data-ld-verdict]').innerHTML = l ? badge(l.verdict) + '<span class="ld-date">' + esc(l.date) + (d.provisional ? ' · 장중 잠정' : '') + '</span>' : '';
    if (!l) { root.querySelector('[data-ld-conds]').innerHTML = '<p class="ld-empty">판정할 데이터가 부족합니다.</p>'; return; }
    var c = l.conditions || {};
    var rows = [
      ['10일 순매수 합계가 플러스', '<b class="' + signCls(l.net10) + '">' + jo(l.net10) + '</b>', c.netPositive],
      ['지수 오른 날에 매수', l.upBuy + '/' + l.upDays + '일 매수 · 합계 <b class="' + signCls(l.upSum) + '">' + jo(l.upSum) + '</b>', c.buyOnUp],
      ['지수 내린 날에도 일부 매수(흡수)', l.downBuy + '/' + l.downDays + '일 매수 · 합계 <b class="' + signCls(l.downSum) + '">' + jo(l.downSum) + '</b>', c.absorbOnDown],
      ['20일 변동성이 10거래일 전보다 낮음', (l.vol20 == null ? '-' : (l.vol20 * 100).toFixed(0) + '%') + ' <small>10거래일 전 ' + (l.vol20Prev == null ? '-' : (l.vol20Prev * 100).toFixed(0) + '%') + '</small>', c.volFalling]
    ].map(function (r) { return '<tr><td>' + esc(r[0]) + '</td><td>' + r[1] + '</td><td>' + mark(r[2]) + '</td></tr>'; });
    root.querySelector('[data-ld-conds]').innerHTML = table(['조건', '현재 값', '판정'], rows)
      + '<p class="ld-foot">지수 등락과 수급의 상관 ' + (l.corr == null ? '-' : l.corr.toFixed(2)) + ' (1에 가까울수록 오른 날 사고 내린 날 파는 추세 추종형 매매) · 당일 외국인 <b class="' + signCls(l.foreignNet) + '">' + jo(l.foreignNet) + '</b> · KOSPI ' + num(l.close) + ' (' + pct(l.ret, 2) + ')</p>';
  }

  function renderStop(root, d) {
    var l = d.latest;
    if (!l) { root.querySelector('[data-ld-stop]').innerHTML = '<p class="ld-empty">데이터 부족</p>'; return; }
    var gap = l.toStop;
    root.querySelector('[data-ld-stop]').innerHTML = '<div class="ld-stops">'
      + '<div><span>최근 저점</span><b>' + num(l.low.close) + '</b><small>' + esc(l.low.date) + '</small></div>'
      + '<div><span>저점 이후 고점</span><b>' + num(l.peak.close) + '</b><small>' + esc(l.peak.date) + '</small></div>'
      + '<div class="ld-stop-key"><span>고점 대비 −10%</span><b>' + num(l.stop) + '</b><small>저점과 ' + pct(l.stop / l.low.close - 1) + '</small></div>'
      + '<div><span>현재</span><b>' + num(l.close) + '</b><small>청산선까지 ' + pct(-gap / (1 + gap)) + '</small></div></div>';
  }

  function renderChanges(root, d, all) {
    var list = (d.changes || []).slice().reverse();
    var rows = list.slice(0, all ? list.length : CHANGES_SHOWN).map(function (e) {
      return '<tr><td>' + esc(e.date) + '</td><td>' + (e.from ? badge(e.from) : '<span class="ld-na">시작</span>') + ' → ' + badge(e.to) + '</td><td>' + num(e.close) + '</td><td class="' + signCls(e.net10) + '">' + jo(e.net10) + '</td></tr>';
    });
    var more = !all && list.length > CHANGES_SHOWN ? '<button type="button" class="ld-btn ld-more" data-ld-changes-all>이전 ' + (list.length - CHANGES_SHOWN) + '건 모두 보기</button>' : '';
    root.querySelector('[data-ld-changes]').innerHTML = table(['날짜', '변경', 'KOSPI', '10일 순매수'], rows) + more;
  }

  function renderDays(root, d, shown) {
    var hist = (d.history || []).slice().reverse();
    var rows = hist.slice(0, shown).map(function (h) {
      return '<tr><td>' + esc(h.date) + '</td><td>' + badge(h.verdict) + '</td><td>' + num(h.close) + '<small class="' + signCls(h.ret) + '">' + pct(h.ret, 2) + '</small></td>'
        + '<td class="' + signCls(h.foreignNet) + '">' + jo(h.foreignNet) + '</td><td class="' + signCls(h.net10) + '">' + jo(h.net10) + '</td>'
        + '<td>' + h.upBuy + '/' + h.upDays + ' · ' + h.downBuy + '/' + h.downDays + '</td>'
        + '<td>' + (h.corr == null ? '-' : h.corr.toFixed(2)) + '</td><td>' + (h.vol20 == null ? '-' : (h.vol20 * 100).toFixed(0) + '%') + '</td><td>' + num(h.stop) + '</td></tr>';
    });
    var more = hist.length > shown ? '<button type="button" class="ld-btn ld-more" data-ld-more>' + Math.min(DAYS_STEP, hist.length - shown) + '일 더 보기</button>' : '';
    root.querySelector('[data-ld-days]').innerHTML = table(['날짜', '판정', 'KOSPI', '외국인', '10일 합계', '상승일·하락일 매수', '상관', '20일 변동성', '청산선'], rows, 'ld-days') + more;
  }

  function renderFss(root, d) {
    var f = d.fss || {};
    function cell(v, est) { return v == null ? '<td class="ld-na">-</td>' : '<td class="' + signCls(v) + '">' + (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v).toFixed(1) + (est ? '<sup title="누계 차이·보유액 변화 등으로 구한 값">추정</sup>' : '') + '</td>'; }
    var rows = (f.months || []).slice().reverse().map(function (m) {
      return '<tr><td>' + esc(m.month) + '</td>' + cell(m.total) + cell(m.us) + cell(m.uk) + cell(m.cayman, m.estimated) + '</tr>';
    });
    root.querySelector('[data-ld-fss]').innerHTML = table(['월', '외국인 전체', '미국', '영국', '케이맨제도'], rows)
      + '<p class="ld-foot">단위 조원. ' + esc(f.note || '') + ' <a href="' + esc(f.source || '#') + '" target="_blank" rel="noopener">금감원 보도자료</a></p>';
  }

  function renderFutures(root, d) {
    var rows = (d.futures || []).map(function (r) {
      return '<tr><td>' + esc(r.session) + '</td><td class="' + signCls(r.foreignNet) + '">' + num(r.foreignNet) + '</td><td>' + (r.unit === 'eok' ? '억원 (네이버)' : '계약 (KIS)') + '</td></tr>';
    });
    root.querySelector('[data-ld-futures]').innerHTML = table(['날짜', '외국인 당일 누적', '단위'], rows)
      + '<p class="ld-foot">2026-12-01부터 출처·단위가 바뀌어(KIS 계약 → 네이버 억원) 이어 볼 수 없으므로 판정에 쓰지 않습니다.</p>';
  }

  function load(root) {
    var asof = root.querySelector('[data-ld-asof]');
    asof.textContent = '확인 중…';
    return global.NineAPI.data(VM + '/lab/hf-reentry', { private: true, timeoutMs: 20000, fetchOptions: { credentials: 'include', cache: 'no-store' } }).then(function (d) {
      root._ldData = d; root._ldShown = DAYS_STEP;
      asof.textContent = '수급 수집 ' + kst(d.collectedAt) + ' · 계산 ' + kst(d.asOf);
      renderVerdict(root, d); renderStop(root, d); renderChanges(root, d); renderDays(root, d, DAYS_STEP); renderFss(root, d); renderFutures(root, d);
    }).catch(function (e) {
      asof.textContent = '불러오기 실패';
      var msg = e && e.status === 403 ? '관리자 Google 로그인이 필요합니다.' : '시험 데이터를 불러오지 못했습니다. (' + esc(e && e.message || '') + ')';
      ['[data-ld-conds]', '[data-ld-stop]', '[data-ld-changes]', '[data-ld-days]', '[data-ld-fss]', '[data-ld-futures]'].forEach(function (s) { root.querySelector(s).innerHTML = '<p class="ld-error">' + msg + '</p>'; });
    });
  }

  function init(root) {
    if (!root || root.getAttribute('data-ld-ready')) return;
    root.setAttribute('data-ld-ready', '1');
    shell(root);
    root.addEventListener('click', function (event) {
      var t = event.target.closest('button');
      if (!t || !root.contains(t)) return;
      if (t.hasAttribute('data-ld-refresh')) load(root);
      else if (t.hasAttribute('data-ld-changes-all') && root._ldData) renderChanges(root, root._ldData, true);
      else if (t.hasAttribute('data-ld-more') && root._ldData) { root._ldShown += DAYS_STEP; renderDays(root, root._ldData, root._ldShown); }
    });
    load(root);
  }

  global.LabData = { init: init };
  var mount = document.getElementById('lab-data');
  if (mount) init(mount);
})(window);
