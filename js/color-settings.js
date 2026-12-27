/**
 * 관리자 색상 설정(2026-12-27 사용자 요청): /page/admin?view=colors
 * - 붓 자국을 누르면 그 자리의 색을 바꾼다. 색 이름·기본값·적용은 공통 NineColors(js/skin-shell.js)가 소유한다.
 * - 바꾼 색은 저장 전까지 이 브라우저에서만 보인다(NineColors.draft). 저장은 VM /site-colors, 관리자 세션만 가능하다.
 */
(function (global) {
  'use strict';
  var d = global.document, C = global.NineColors, root = d.getElementById('color-settings');
  if (!root) return;
  if (!C || !global.NineHttp) { root.textContent = '공통 색 기능을 불러오지 못했습니다. 새로고침하세요.'; return; }

  var GROUPS = [['배경과 박스', 'page card inner panel line'], ['글자', 'strong ink sub mute'], ['강조와 선택', 'accent select hover'],
    ['상승과 하락', 'up down barUp barDown candleUp candleDown']];
  var MODES = [['light', '라이트 모드'], ['dark', '다크 모드']];
  function pack(light, dark) {
    var out = C.defaults(), li = light.split(' '), da = dark.split(' ');
    C.slots.forEach(function (s) { out.light[s[0]] = '#' + li.shift(); if (s[3]) out.dark[s[0]] = '#' + da.shift(); });
    return out;
  }
  // 초기 설정 후보. 순서는 NineColors.slots와 같다(다크는 막대 두 칸이 없다).
  var PRESETS = [
    ['지금 색으로 통일', '지금 쓰는 청록과 흰 종이색', C.defaults()],
    ['맑은 회색', '노란 기운을 뺀 회색과 남색', pack(
      'F5F6F7 FFFFFF F8F9FA F1F3F5 E1E5E9 16191D 2B3138 5C6570 868E96 1F4E79 E7EEF5 F1F3F5 C8372D 1261C4 E8A39E 86AEE1 E88D86 79A7DE',
      '101214 1A1D21 23272C 1F2327 30353B F4F6F8 E8EBEE BCC3CA 959DA6 2C5480 38404A 2A2F35 F0A09A 8DB6EC E88D86 79A7DE')],
    ['먹과 한지', '누런 종이색과 짙은 녹색', pack(
      'F7F3EA FFFDF8 FBF7EE F2ECDF E0D7C6 1E1B16 35302A 6B6358 918878 2E4A3F E6EBDF F2ECDF B93A2B 2A5C9A DFA196 93AFD0 DB8D7E 82A3CB',
      '14120F 1F1C18 29251F 25211C 38332B F4EFE4 E9E3D6 BDB5A5 968D7E 3F6152 3E382E 2E2A23 E8A08F 93B4DE DB8D7E 82A3CB')]
  ];

  var saved = null, revision = null, colors = clone(C.current() || C.defaults()), base = clone(colors), pick = null, busy = false;
  function clone(v) { return JSON.parse(JSON.stringify(v)); }
  function same(a, b) { return JSON.stringify(a).toUpperCase() === JSON.stringify(b).toUpperCase(); }
  function slot(key) { return C.slots.filter(function (s) { return s[0] === key; })[0]; }
  function $(q) { return root.querySelector(q); }
  function all(q) { return Array.prototype.slice.call(root.querySelectorAll(q)); }

  /* ── 붓 ── */
  function random(s) { return function () { s = Math.imul(s ^ s >>> 15, 1 | s) + 0x6D2B79F5 | 0; return ((s ^ s >>> 14) >>> 0) / 4294967296; }; }
  // 가운데는 정확한 색 그대로 두고, 가장자리와 끝에만 붓결을 준다. seed가 같으면 색을 바꿔도 붓결은 그대로다.
  function paint(g, x0, y, x1, w, color, seed) {
    var r = random(seed * 7919 + 13), n = Math.max(8, Math.round(w * 1.1)), L = x1 - x0, phase = r() * 6, amp = w * .05, tilt = (r() - .5) * w * .16, i, k;
    g.strokeStyle = color; g.lineCap = 'round';
    for (i = 0; i < n; i++) {
      var t = i / (n - 1) - .5, e = Math.abs(t) * 2, a = x0 + (r() * .05 + e * e * .035) * L, b = x1 - (r() * r() * .2 + e * e * .07) * L, yy = y + t * w;
      if (e > .86 && r() < .35) continue;
      g.lineWidth = w / n * (e > .8 ? 1.1 : 2.1); g.beginPath();
      var gap = e > .7 ? r() * .5 + .4 : 2;
      for (k = 0; k <= 22; k++) {
        var u = k / 22, x = a + (b - a) * u, v = yy + Math.sin(u * 3 + phase) * amp + tilt * (u - .5);
        if (!k || (u > gap && u < gap + .12)) g.moveTo(x, v); else g.lineTo(x, v);
      }
      g.stroke();
      if (e > .58 && r() < .5) { g.save(); g.globalAlpha = .13; g.strokeStyle = r() < .5 ? '#000' : '#fff'; g.lineWidth = 1; g.stroke(); g.restore(); }
    }
    for (i = 0; i < w / 9; i++) { g.beginPath(); g.arc(x1 - r() * L * .06, y + (r() - .5) * w * 1.05, r() * 1.6 + .4, 0, 7); g.fillStyle = color; g.fill(); }
  }
  function fit(canvas) {
    var q = Math.min(global.devicePixelRatio || 1, 2), w = canvas.clientWidth, h = canvas.clientHeight, g;
    canvas.width = w * q; canvas.height = h * q; g = canvas.getContext('2d'); g.scale(q, q);
    return { g: g, w: w, h: h };
  }
  function stroke(canvas) {
    var f = fit(canvas), b = canvas.parentNode, key = b.getAttribute('data-key');
    paint(f.g, 2, f.h / 2, f.w - 2, f.h * .74, colors[b.getAttribute('data-mode')][key], 1 + C.slots.indexOf(slot(key)));
  }
  // 화면 구조 그림: [왼쪽, 세로 가운데, 오른쪽, 굵기, 색 이름]
  var SCENE = [[0, .5, 1, .94, 'page'], [.07, .13, .46, .075, 'strong'], [.62, .13, .9, .1, 'accent'], [.05, .4, .94, .37, 'line'], [.065, .4, .915, .33, 'card'],
    [.12, .3, .44, .05, 'ink'], [.12, .39, .52, .034, 'sub'], [.12, .47, .38, .034, 'mute'], [.6, .32, .84, .065, 'up'], [.6, .46, .8, .065, 'down'],
    [.05, .78, .94, .24, 'line'], [.065, .78, .915, .2, 'panel'], [.11, .78, .3, .09, 'candleUp'], [.33, .78, .49, .09, 'candleDown'], [.54, .78, .84, .11, 'select']];
  function scene(canvas) {
    var f = fit(canvas), set = colors[canvas.getAttribute('data-scene')];
    SCENE.forEach(function (s, i) { paint(f.g, f.w * s[0], f.h * s[1], f.w * s[2], f.h * s[3], set[s[4]], 11 + i); });
  }

  /* ── 읽기 쉬운지 확인 ── */
  function light(hex) {
    return [1, 3, 5].reduce(function (sum, at, i) {
      var c = parseInt(hex.substr(at, 2), 16) / 255;
      return sum + [.2126, .7152, .0722][i] * (c <= .03928 ? c / 12.92 : Math.pow((c + .055) / 1.055, 2.4));
    }, 0);
  }
  function contrast(a, b) { var x = light(a), y = light(b); return (Math.max(x, y) + .05) / (Math.min(x, y) + .05); }
  var NEED = { strong: 4.5, ink: 4.5, sub: 4.5, mute: 3, up: 4, down: 4 };
  function faint(mode, key) { return NEED[key] && contrast(colors[mode][key], colors[mode].card) < NEED[key]; }

  /* ── 화면 ── */
  function swatch(mode, key) {
    var s = slot(key);
    if (!colors[mode][key]) return '<div class="cs-none"><b>' + s[1] + '</b><span>다크는 ' + (key === 'barUp' ? '상승' : '하락') + ' 숫자 색을 씁니다</span></div>';
    return '<button type="button" class="cs-swatch" data-mode="' + mode + '" data-key="' + key + '" aria-pressed="false"><canvas></canvas><b>' + s[1] + '</b><span class="cs-hex"></span><em></em></button>';
  }
  root.innerHTML =
    '<section class="cs-start" aria-labelledby="cs-start-title"><h2 id="cs-start-title">시작 색 고르기</h2><div class="cs-presets">' + PRESETS.map(function (p, i) {
      return '<button type="button" class="cs-preset" data-preset="' + i + '" aria-pressed="false"><span class="cs-dots">' + ['light', 'dark'].map(function (m) {
        return ['page', 'panel', 'accent', 'ink', 'up', 'down'].map(function (k) { return '<i style="background:' + p[2][m][k] + '"></i>'; }).join('');
      }).join('') + '</span><b>' + p[0] + '</b><small>' + p[1] + '</small></button>';
    }).join('') + '</div></section>'
    + '<div class="cs-modes">' + MODES.map(function (m) {
      return '<section class="cs-mode is-' + m[0] + '" aria-label="' + m[1] + '"><h2>' + m[1] + '</h2><canvas class="cs-scene" data-scene="' + m[0] + '" role="img" aria-label="' + m[1] + ' 색으로 칠한 화면 그림"></canvas>'
        + GROUPS.map(function (g) { return '<h3>' + g[0] + '</h3><div class="cs-grid">' + g[1].split(' ').map(function (k) { return swatch(m[0], k); }).join('') + '</div>'; }).join('') + '</section>';
    }).join('') + '</div>'
    + '<div class="cs-bar"><form class="cs-edit" hidden><b class="cs-name"></b><input type="color" aria-label="색 고르기"><input type="text" maxlength="7" spellcheck="false" autocomplete="off" aria-label="색 번호">'
    + '<button type="button" data-step="8">밝게</button><button type="button" data-step="-8">어둡게</button><button type="button" data-undo>이 색 되돌리기</button></form>'
    + '<div class="cs-actions"><span class="cs-status" role="status">저장된 색을 확인하는 중입니다.</span><button type="button" data-cancel disabled>변경 취소</button><button type="button" data-original disabled>통일 전으로</button><button type="button" class="cs-save" data-save disabled>전체 적용</button></div></div>';

  function label(button) {
    var mode = button.getAttribute('data-mode'), key = button.getAttribute('data-key');
    button.querySelector('.cs-hex').textContent = colors[mode][key].toUpperCase();
    button.querySelector('em').textContent = faint(mode, key) ? '카드 위에서 흐림' : '';
  }
  function draw() { all('.cs-swatch').forEach(function (b) { stroke(b.querySelector('canvas')); label(b); }); all('.cs-scene').forEach(scene); }
  function status(text) { $('.cs-status').textContent = text; }
  function dirty() { return saved ? !same(colors, saved) : C.isDraft(); }
  function controls() {
    $('[data-save]').disabled = busy || revision === null || !dirty();
    $('[data-cancel]').disabled = busy || !dirty();
    $('[data-original]').disabled = busy || revision === null || !saved;
    all('.cs-preset').forEach(function (b, i) { b.setAttribute('aria-pressed', String((saved || C.isDraft()) && same(colors, PRESETS[i][2]))); });
  }
  function idle() {
    status(revision === null ? '저장된 색을 확인하지 못했습니다. 새로고침하세요.' : dirty() ? '이 브라우저에서만 보입니다. 다른 화면도 둘러보세요.'
      : saved ? '모든 방문자에게 적용된 색입니다.' : '아직 통일 전입니다. 시작 색을 고르거나 붓 자국을 누르세요.');
    controls();
  }
  function changed() {
    if (saved && same(colors, saved)) C.draft(null);
    else if (!C.draft(colors)) { C.apply(colors); }
    idle();
  }
  function editor() {
    var form = $('.cs-edit');
    form.hidden = !pick;
    all('.cs-swatch').forEach(function (b) { b.setAttribute('aria-pressed', String(!!pick && b.getAttribute('data-mode') === pick.mode && b.getAttribute('data-key') === pick.key)); });
    if (!pick) return;
    form.querySelector('.cs-name').textContent = (pick.mode === 'light' ? '라이트 ' : '다크 ') + slot(pick.key)[1];
    form.querySelector('[type=color]').value = colors[pick.mode][pick.key].toLowerCase();
    form.querySelector('[type=text]').value = colors[pick.mode][pick.key].toUpperCase();
  }
  function set(hex, typing) {
    colors[pick.mode][pick.key] = hex.toUpperCase();
    all('.cs-swatch[data-mode="' + pick.mode + '"]').forEach(function (b) { if (b.getAttribute('data-key') === pick.key) stroke(b.querySelector('canvas')); label(b); });
    scene($('.cs-scene[data-scene="' + pick.mode + '"]'));
    var form = $('.cs-edit');
    form.querySelector('[type=color]').value = hex.toLowerCase();
    if (!typing) form.querySelector('[type=text]').value = hex.toUpperCase();
    changed();
  }
  // base: 마지막으로 고른 시작 색 또는 저장된 색. '이 색 되돌리기'가 돌아갈 자리다.
  function reset(next) { colors = clone(next); base = clone(next); draw(); editor(); }

  root.addEventListener('click', function (event) {
    var b = event.target.closest('button');
    if (!b || !root.contains(b)) return;
    if (b.hasAttribute('data-key')) { pick = { mode: b.getAttribute('data-mode'), key: b.getAttribute('data-key') }; editor(); }
    else if (b.hasAttribute('data-preset')) { reset(PRESETS[+b.getAttribute('data-preset')][2]); changed(); }
    else if (b.hasAttribute('data-step')) {
      var hex = colors[pick.mode][pick.key], step = +b.getAttribute('data-step');
      set('#' + [1, 3, 5].map(function (i) { return ('0' + Math.max(0, Math.min(255, parseInt(hex.substr(i, 2), 16) + step)).toString(16)).slice(-2); }).join(''));
    } else if (b.hasAttribute('data-undo')) set(base[pick.mode][pick.key]);
    else if (b.hasAttribute('data-cancel')) { C.draft(null); reset(saved || C.defaults()); idle(); }
    else if (b.hasAttribute('data-save')) send(colors);
    else if (b.hasAttribute('data-original') && global.confirm('저장한 색을 지우고 통일하기 전 색으로 돌아갈까요? 모든 방문자에게 바로 적용됩니다.')) send(null);
  });
  $('.cs-edit').addEventListener('submit', function (event) { event.preventDefault(); });
  $('.cs-edit [type=color]').addEventListener('input', function (event) { set(event.target.value); });
  $('.cs-edit [type=text]').addEventListener('input', function (event) {
    var m = /^#?([0-9a-f]{6})$/i.exec(event.target.value.trim());
    event.target.setAttribute('aria-invalid', String(!m));
    if (m) set('#' + m[1], true);
  });

  /* ── 저장 ── */
  function take(data) { saved = C.valid(data.colors) ? clone(data.colors) : null; revision = data.revision; }
  function send(next) {
    busy = true; controls(); status('저장하는 중입니다.');
    global.NineHttp.json(C.url, { private: true, retries: 0, fetchOptions: { method: 'PUT', credentials: 'include', cache: 'no-store',
      headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ colors: next, revision: revision }) } }).then(function (b) {
      take(b.data); C.draft(null); C.saved(b.data); busy = false;
      reset(saved || C.defaults()); idle();
    }).catch(function (error) {
      busy = false; controls();
      status(error.status === 403 ? '관리자 로그인이 끊겼습니다. 다시 로그인한 뒤 저장하세요.' : error.status === 409 ? '다른 곳에서 먼저 저장했습니다. 새로고침한 뒤 다시 저장하세요.'
        : '저장하지 못했습니다. 바꾼 색은 이 브라우저에 남아 있습니다.');
    });
  }
  global.NineHttp.json(C.url, { private: true, retries: 1, fetchOptions: { cache: 'no-store' } }).then(function (b) {
    take(b.data); C.saved(b.data);
    if (!C.isDraft() && !pick) reset(saved || C.defaults());
    idle();
  }).catch(idle);

  C.draft(C.isDraft() ? colors : null);   // 설정 화면에서는 떠 있는 미리보기 표시를 거둔다
  draw(); controls();
  var width = root.clientWidth, timer;
  if (global.ResizeObserver) new global.ResizeObserver(function () {
    if (root.clientWidth === width) return;
    width = root.clientWidth; clearTimeout(timer); timer = setTimeout(draw, 120);
  }).observe(root);
})(window);
