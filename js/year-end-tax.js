/* learn/year-end-tax.html 화면. 계산은 js/year-end-tax-core.js가 맡는다.
   입력값은 메모리에만 둔다(전송·localStorage·URL 기록 없음). */
(function () {
  'use strict';
  var C = window.YearEndTaxCore, form = document.getElementById('yt-form');
  if (!C || !form) return;
  var M = 10000, R = C.RULES;
  var $ = function (id) { return document.getElementById(id); };
  var checked = {};
  var SPENT = ['credit', 'debit', 'market', 'culture', 'medicalSelf', 'medicalFamily', 'eduChild', 'eduUniv', 'eduSelf', 'insurance',
    'rent', 'subscription', 'jeonse', 'mortgage', 'saving', 'irp', 'hometown', 'politics', 'donation', 'church'];

  function won(v) {
    v = Math.round(v / 1000) * 1000;
    var man = Math.floor(v / M), rest = Math.round((v - man * M) / 1000);
    if (!man) return rest ? rest + '천 원' : '0원';
    return man.toLocaleString('ko-KR') + '만' + (rest ? ' ' + rest + '천' : '') + ' 원';
  }
  function el(tag, cls, text) {
    var node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text != null) node.textContent = text;
    return node;
  }
  function parse(text) {
    var v = parseFloat(String(text).replace(/[^0-9.]/g, ''));
    return isFinite(v) ? v : 0;
  }
  function read() {
    var p = {};
    form.querySelectorAll('[data-won]').forEach(function (i) { p[i.dataset.won] = parse(i.value) * M; });
    form.querySelectorAll('[data-num]').forEach(function (i) { p[i.dataset.num] = Number(i.value); });
    form.querySelectorAll('[data-flag]').forEach(function (i) { p[i.dataset.flag] = i.checked; });
    if (!form.querySelector('[data-won="withheld"]').value.trim()) p.withheld = null;
    p.olderChildren = Math.min(p.olderChildren, p.children);
    return p;
  }
  function open() { return Date.now() <= Date.parse(R.deadline); }

  function drawResult(p, r) {
    var box = $('yt-result'), back = r.refund >= 0;
    box.textContent = '';
    box.appendChild(el('p', 'yt-label', back ? '돌려받을 돈' : '더 낼 돈'));
    box.appendChild(el('p', 'yt-big ' + (back ? 'is-back' : 'is-pay'), '약 ' + won(Math.abs(r.refund))));
    var dl = el('dl', 'yt-lines');
    [['월급에서 이미 뗀 세금' + (r.paidKnown ? '' : '(어림)'), r.paid], ['실제로 낼 세금', r.total]].forEach(function (x) {
      dl.appendChild(el('dt', '', x[0])); dl.appendChild(el('dd', '', won(x[1])));
    });
    box.appendChild(dl);
    var top = Math.max(r.paid, r.total, 1);
    [['뗀 세금', r.paid, 'is-paid'], ['낼 세금', r.total, 'is-due']].forEach(function (x) {
      var bar = el('div', 'yt-meter'); bar.setAttribute('aria-hidden', 'true');
      bar.appendChild(el('span', '', x[0]));
      var track = el('i'), fill = el('b', x[2]); fill.style.width = (x[1] / top * 100) + '%';
      track.appendChild(fill); bar.appendChild(track); box.appendChild(bar);
    });
    var note;
    if (r.total < 1) note = '낼 세금이 0원이다. 공제를 더 넣어도 돌려받을 돈은 늘지 않는다.';
    else if (!SPENT.some(function (k) { return p[k]; })) note = '아직 연봉과 가족만 넣은 결과다. 카드값, 보험료, 월세를 넣으면 낼 세금이 줄어든다.';
    else if (!r.paidKnown) note = '뗀 세금을 어림한 값이다. 급여명세서의 소득세 합계를 넣으면 더 가까워진다. 아래 조언은 이 어림과 관계없이 맞는다.';
    else note = '공제를 더 챙기면 최대 ' + won(r.total) + '까지 더 줄일 수 있다.';
    box.appendChild(el('p', 'yt-note', note));
    if (!r.itemized) box.appendChild(el('p', 'yt-note', '항목별 공제보다 표준세액공제 13만 원이 유리해서 그쪽으로 계산했다.'));
    var bar = $('yt-bar'); bar.hidden = false;
    bar.firstChild.textContent = (back ? '돌려받을 돈 약 ' : '더 낼 돈 약 ') + won(Math.abs(r.refund));
  }

  var BADGE = { gain: '이득', cost: '나가는 돈이 더 크다', lock: '세금은 준다, 돈은 묶인다', none: '더 해도 효과 없음', done: '이미 채웠다' };
  function advice(a, p) {
    var t = { title: '', lead: '', body: '' };
    if (a.key === 'hometown') {
      t.title = '고향사랑기부는 20만 원까지만';
      if (a.kind === 'done') t.body = '공제율이 높은 20만 원을 넘겼다. 넘은 돈은 16.5%만 돌아온다.';
      else {
        t.lead = won(a.room) + ' 더 내면 ' + won(a.saved) + ' 돌아온다';
        t.body = '답례품 ' + won(a.gift) + '어치까지 더하면 ' + (a.net >= 0 ? won(a.net) + ' 남는다.' : won(-a.net) + ' 모자란다. 낼 세금이 적어서 다 돌려받지 못한다.') + ' 20만 원을 넘는 돈은 16.5%만 돌아오니 거기서 멈춘다.';
      }
    } else if (a.key === 'politics') {
      t.title = '정치자금 기부는 10만 원까지만';
      if (a.kind === 'done') t.body = '전액 돌려받는 10만 원을 채웠다. 넘은 돈은 16.5%만 돌아온다.';
      else {
        t.lead = won(a.room) + ' 내면 ' + won(a.saved) + ' 돌아온다';
        t.body = a.kind === 'gain' ? '낸 만큼 돌아오는 본전이다. 응원하는 곳이 있을 때만 하면 된다.' : '낼 세금이 적어서 낸 돈을 다 돌려받지 못한다.';
      }
    } else if (a.key === 'annuity') {
      t.title = '연금저축·IRP는 어디까지';
      if (a.kind === 'done') t.body = '공제 한도 900만 원을 채웠다. 더 넣어도 올해 세금은 줄지 않는다.';
      else if (a.kind === 'none') t.body = '지금은 낼 세금이 없어 더 넣어도 돌려받을 돈이 없다.';
      else {
        t.lead = won(a.useful) + '까지 넣으면 ' + won(a.saved) + ' 돌아온다';
        t.body = (a.useful < a.room ? '한도는 더 남았지만 그 뒤로는 낼 세금이 0원이라 돌아오는 돈이 없다. ' : a.savingRoom < a.room ? '연금저축에는 ' + won(a.savingRoom) + '까지, 나머지는 IRP에 넣어야 공제된다. ' : '') +
          '55세 전에 깨면 돌려받은 돈과 불어난 돈에 16.5%를 뗀다. 곧 쓸 돈이면 넣지 않는 편이 낫다.';
      }
    } else if (a.key === 'subscription') {
      t.title = '주택청약은 1년 300만 원까지만';
      if (a.kind === 'done') t.body = '공제되는 300만 원을 채웠다.';
      else if (a.kind === 'none') t.body = '지금은 더 넣어도 줄어들 세금이 없다.';
      else { t.lead = won(a.room) + ' 더 넣으면 ' + won(a.saved) + ' 돌아온다'; t.body = '집이 없는 세대만 된다. 은행에 무주택확인서를 내야 하고, 5년 안에 깨면 받은 세금을 물어낼 수 있다.'; }
    } else if (a.key === 'card') {
      t.title = '공제 받으려고 카드를 더 쓰면 손해';
      if (a.full) t.body = '카드 공제 한도를 다 채웠다. 같은 곳에 더 써도 돌아오는 돈이 없다.';
      else {
        t.lead = won(a.spend) + '을 더 쓰면 ' + won(a.debit) + ' 돌아온다';
        t.body = (a.short > 0 ? '연봉의 25%인 ' + won(a.floor) + '을 넘어야 공제가 시작된다. 아직 ' + won(a.short) + ' 모자란다. ' : '이미 25% 문턱을 넘었다. ') +
          '위 금액은 체크카드 기준이고 신용카드면 ' + won(a.credit) + '이다. 어차피 쓸 돈일 때만 체크카드로 쓴다.';
      }
    } else {
      t.title = '일반 기부는 나누는 마음만큼';
      t.lead = won(a.room) + ' 기부하면 ' + won(a.saved) + ' 돌아온다';
      t.body = '실제로 나가는 돈은 ' + won(-a.net) + '이다. 세금을 줄이려고 하는 기부는 손해다. 이미 했다면 영수증을 꼭 챙긴다.';
    }
    return t;
  }
  function drawAdvice(p) {
    var host = $('yt-advice'); host.textContent = '';
    $('yt-when').textContent = open()
      ? '12월 31일까지 낸 돈만 이번 정산에 들어간다. 금융회사와 기부 사이트는 자정보다 일찍 마감하기도 한다.'
      : '2026년에 쓴 돈은 이제 바꿀 수 없다. 아래는 2027년에 얼마를 할지 정할 때 참고한다. 공제율과 한도는 그해에 다시 확인한다.';
    C.advise(p).forEach(function (a) {
      var t = advice(a, p), card = el('article', 'yt-card is-' + a.kind);
      card.appendChild(el('span', 'yt-badge', a.key === 'politics' && a.kind === 'gain' ? '본전' : BADGE[a.kind]));
      card.appendChild(el('h3', '', t.title));
      if (t.lead) card.appendChild(el('p', 'yt-lead', t.lead));
      card.appendChild(el('p', '', t.body));
      host.appendChild(card);
    });
  }

  /* 빠뜨리기 쉬운 것. add = 넣었다고 칠 예시, field = 눌렀을 때 갈 입력칸 */
  function missingItems(p) {
    var list = [];
    function add(id, title, why, patch, sample, field) { list.push({ id: id, title: title, why: why, patch: patch, sample: sample, field: field }); }
    if (!p.rent && p.gross <= R.rent.salary) add('rent', '월세', '이체 내역과 계약서가 있으면 된다. 집주인 동의는 필요 없다.', { rent: 600 * M }, '월 50만 원을 냈다면', 'rent');
    if (!p.parents) add('parents', '따로 사는 부모님', '60세 이상이고 소득이 거의 없으면 된다. 형제 중 한 사람만 올린다.', { parents: 1 }, '한 분을 올리면', 'parents');
    if (!p.sme) add('sme', '중소기업 취업자 감면', '34세 이하(군 복무 기간은 더해 준다)에 중소기업에 들어갔다면 5년 동안 받는다. 회사에 직접 신청해야 한다.', { sme: 0.9 }, '청년이라면', 'sme');
    if (!p.disabled) add('disabled', '중증환자 가족', '암처럼 계속 치료받는 가족은 병원에서 장애인증명서를 떼면 세법상 장애인으로 공제된다.', { disabled: 1 }, '이미 공제에 넣은 가족이라면', 'disabled');
    add('glasses', '안경·렌즈·보청기 영수증', '병원비를 다 더해 연봉의 3%(' + won(p.gross * R.medical.floor) + ')를 넘을 때만 공제된다.', { medicalFamily: 50 * M }, '50만 원을 더 넣으면', 'medicalFamily');
    if (p.children) add('academy', '초2 이하 태권도·피아노 학원비', '이번에 새로 생겼다. 학원에서 납입증명서를 받는다.', { eduChild: 120 * M }, '월 10만 원을 냈다면', 'eduChild');
    if (p.children) add('uniform', '중고생 교복', '1인 50만 원까지. 영수증을 직접 낸다.', { eduChild: 50 * M }, '50만 원을 냈다면', 'eduChild');
    if (p.birth) add('care', '산후조리원', '출산 한 번에 200만 원까지 병원비로 친다.', { medicalFamily: 200 * M }, '200만 원을 냈다면', 'medicalFamily');
    if (!p.church) add('church', '종교단체·작은 단체 기부금', '간소화에 안 뜨는 곳이 많다. 단체에 영수증을 달라고 한다.', { church: 100 * M }, '100만 원을 냈다면', 'church');
    if (!p.eduSelf) add('loan', '학자금 대출 갚은 돈', '본인 이름의 대출이면 한도 없이 교육비로 공제된다.', { eduSelf: 100 * M }, '100만 원을 갚았다면', 'eduSelf');
    if (!p.subscription && p.gross <= R.subscription.salary) add('house', '청약통장 무주택확인서', '넣기만 하고 확인서를 안 내면 공제되지 않는다. 다음 해 2월 말까지 은행에 낸다.', { subscription: 120 * M }, '월 10만 원을 넣었다면', 'subscription');
    add('realloss', '실손보험으로 돌려받은 병원비', '빼지 않으면 나중에 세금과 가산세를 함께 낸다.', null, '빼먹으면 손해', 'medicalSelf');
    add('job', '이직했다면 전 회사 원천징수영수증', '합치지 않으면 5월에 직접 신고해야 하고, 놓치면 가산세가 붙는다.', null, '빼먹으면 손해', 'withheld');
    return list;
  }
  function drawMissing(p) {
    var host = $('yt-missing'), items = missingItems(p), done = 0;
    host.textContent = '';
    items.forEach(function (m) {
      var li = el('li', checked[m.id] ? 'is-done' : ''), label = el('label'), box = el('input');
      box.type = 'checkbox'; box.checked = !!checked[m.id];
      if (box.checked) done++;
      box.addEventListener('change', function () { checked[m.id] = box.checked; li.classList.toggle('is-done', box.checked); count(items); });
      label.appendChild(box); label.appendChild(el('b', '', m.title));
      li.appendChild(label);
      var gain = el('span', 'yt-gain');
      if (m.patch) {
        var s = C.saving(p, m.patch);
        gain.textContent = m.sample + ' ' + (s > 500 ? won(s) + ' 덜 낸다' : '지금은 달라지지 않는다');
        if (s > 500) gain.classList.add('is-on');
      } else gain.textContent = m.sample;
      li.appendChild(gain);
      li.appendChild(el('p', '', m.why));
      var go = el('button', 'yt-go', '입력칸으로'); go.type = 'button';
      go.addEventListener('click', function () { focusField(m.field); });
      li.appendChild(go);
      host.appendChild(li);
    });
    count(items);
  }
  function count(items) {
    var done = items.filter(function (m) { return checked[m.id]; }).length;
    $('yt-count').textContent = items.length + '개 중 ' + done + '개 확인함.';
  }
  function focusField(key) {
    var input = form.querySelector('[data-won="' + key + '"], [data-num="' + key + '"], [data-flag="' + key + '"]');
    if (!input) return;
    var box = input.closest('details'); if (box) box.open = true;
    input.focus({ preventScroll: true });
    input.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }

  function drawTry(p) {
    var key = $('yt-try-key').value, add = Number($('yt-try-range').value) * M, out = $('yt-try-out');
    $('yt-try-amount').textContent = won(add);
    var patch = {}; patch[key] = add;
    var s = add ? C.saving(p, patch) : 0, gift = key === 'hometown' ? add * R.hometown.gift : 0;
    var stay = key === 'irp' || key === 'saving' || key === 'subscription';
    out.textContent = '';
    out.appendChild(el('p', 'yt-lead', won(add) + ' 더 하면 ' + won(s) + ' 돌아온다'));
    var text;
    if (!add) text = '막대를 움직여 금액을 정한다.';
    else if (stay) text = s ? '넣은 ' + won(add) + '은 내 돈으로 남지만 한동안 꺼내기 어렵다.' : '한도를 채웠거나 낼 세금이 없어서 효과가 없다.';
    else {
      var net = s + gift - add;
      text = (gift ? '답례품 ' + won(gift) + '어치를 더하면 ' : '') + (Math.abs(net) < 1000 ? '낸 만큼 돌아온다. 본전이다.' : net > 0 ? won(net) + ' 이득이다.' : '내 주머니에서 ' + won(-net) + ' 나간다.');
    }
    out.appendChild(el('p', '', text));
  }

  function draw() {
    var p = read(), ready = p.gross > 0;
    $('yt-after').hidden = !ready;
    if (!ready) {
      $('yt-bar').hidden = true;
      $('yt-result').textContent = '';
      $('yt-result').appendChild(el('p', 'yt-empty', '연봉을 넣으면 여기에 결과가 나온다.'));
      return;
    }
    drawResult(p, C.calculate(p));
    drawAdvice(p); drawTry(p); drawMissing(p);
  }

  form.addEventListener('submit', function (e) { e.preventDefault(); });
  form.addEventListener('input', draw);
  form.addEventListener('change', function (e) {
    /* 50,000,000처럼 원 단위로 적으면 만 원으로 고쳐 준다. */
    if (e.target.dataset.won === 'gross' && parse(e.target.value) >= 1000000) e.target.value = parse(e.target.value) / M;
    if (e.target.dataset.won && e.target.value.trim()) e.target.value = parse(e.target.value).toLocaleString('ko-KR', { maximumFractionDigits: 4 });
    draw();
  });
  $('yt-try-key').addEventListener('change', function () { drawTry(read()); });
  $('yt-try-range').addEventListener('input', function () { drawTry(read()); });

  function openHash() {
    var target = location.hash && document.getElementById(location.hash.slice(1));
    if (target && target.matches('details')) { target.open = true; target.scrollIntoView(); }
  }
  window.addEventListener('hashchange', openHash);
  openHash(); draw();
})();
