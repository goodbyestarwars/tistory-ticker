/**
 * 9Pay 비로그인 첫 화면(로그인 랜딩) (2026-11-11).
 * 비로그인 방문자가 한 브라우저 세션에서 처음 보는 화면 위에 사용자 지정 배경 사진과 함께 덮는다.
 * 상단 메뉴는 공개 4개 화면, [로그인]을 누르면 Google·네이버·카카오(블로그 관리자) 선택.
 * 겨울밤 크리스마스 풍경(SVG·눈 내림)과 중앙 로그인 카드로 구성한다(2026-12-19 개편). 인증·비회원 진입 계약은 유지한다.
 * 판정은 NineAccess가 한다: 로그인한 사용자·관리자에게는 보이지 않고, 이 파일은 표시만 맡는다.
 * 카카오는 사이트 회원 로그인이 아니라 기존 티스토리 관리자 로그인(.nav-manage-btn)으로 연결한다.
 */
(function (global) {
  'use strict';
  if (global.NineLanding) return;
  var doc = global.document;
  var SEEN_KEY = 'nine_landing_seen';
  var API = 'https://goodbyestar.cloud';
  var root = null;

  var CSS =
    'html.nine-landing-open,html.nine-landing-open body{overflow:hidden}' +
    '#nineLanding{position:fixed;inset:0;z-index:2147000000;box-sizing:border-box;display:flex;align-items:center;justify-content:center;overflow:auto;padding:clamp(16px,4vw,56px);background:#0a1830;color:#f6efe2;font-family:var(--font-ui,"Pretendard Variable",system-ui,sans-serif)}' +
    '#nineLanding .nl-scene{position:fixed;inset:0;width:100%;height:100%;display:block;pointer-events:none}' +
    '#nineLanding .nl-snow{position:fixed;inset:0;overflow:hidden;pointer-events:none}' +
    '#nineLanding .nl-flake{position:absolute;top:-12px;border-radius:50%;background:#fff;opacity:.85;animation:nlFall linear infinite;will-change:transform}' +
    '@keyframes nlFall{0%{transform:translate3d(0,-5vh,0)}50%{transform:translate3d(var(--dx,24px),52vh,0)}100%{transform:translate3d(calc(var(--dx,24px) * -.6),108vh,0)}}' +
    '@media (prefers-reduced-motion:reduce){#nineLanding .nl-flake{animation:none;top:var(--ty,30%)}}' +
    '#nineLanding .nl-layout{position:relative;z-index:1;box-sizing:border-box;width:min(520px,100%);margin:auto;padding:clamp(28px,4vw,44px) clamp(22px,4vw,40px);text-align:center;border-radius:22px;background:rgba(10,24,48,.58);border:1px solid rgba(255,255,255,.2);box-shadow:0 24px 70px rgba(2,8,20,.5),inset 0 1px rgba(255,255,255,.14);-webkit-backdrop-filter:blur(14px) saturate(1.2);backdrop-filter:blur(14px) saturate(1.2)}' +
    '#nineLanding .nl-christmas-greeting{margin:0 0 14px;font-size:12px;font-weight:600;letter-spacing:.3em;line-height:1.6;color:#f0cf8a;text-indent:.3em}' +
    '#nineLanding .nl-sub{margin:0 0 28px;font-family:var(--font-serif,"Noto Serif KR",serif);font-size:clamp(22px,4.6vw,30px);font-weight:700;line-height:1.5;color:#fff7e8;word-break:keep-all}' +
    '#nineLanding .nl-note{margin:0 0 14px;font-size:13px;line-height:1.5;color:#ffc9c0}' +
    '#nineLanding .nl-actions{display:grid;gap:10px}' +
    '#nineLanding .nl-btn{box-sizing:border-box;width:100%;min-height:50px;border-radius:12px;font:inherit;font-weight:700;cursor:pointer;padding:10px 14px;transition:background .18s,border-color .18s}' +
    '#nineLanding .nl-btn.primary{background:#b3263a;border:1px solid #b3263a;color:#fff6e8;box-shadow:0 8px 22px rgba(120,12,30,.38)}#nineLanding .nl-btn.primary:hover{background:#c8344a;border-color:#c8344a}' +
    '#nineLanding .nl-btn.ghost{background:rgba(255,255,255,.06);border:1px solid rgba(255,255,255,.35);color:#f6efe2}#nineLanding .nl-btn.ghost:hover{background:rgba(255,255,255,.14)}' +
    '#nineLanding .nl-btn:focus-visible,#nineLanding .nl-x:focus-visible,#nineLanding .nl-pv:focus-visible{outline:2px solid #f0cf8a;outline-offset:3px}' +
    '.nl-modal{position:fixed;inset:0;z-index:10;color:#292721;display:flex;align-items:center;justify-content:center;padding:20px;background:rgba(4,10,22,.7)}' +
    '.nl-modal[hidden]{display:none}' +
    '.nl-card{position:relative;box-sizing:border-box;width:min(600px,100%);max-height:100%;overflow:auto;padding:clamp(24px,4vw,44px);border-radius:20px;background:#f8f3e8;border:1px solid #e6dcc4;box-shadow:0 24px 70px rgba(0,0,0,.4);text-align:left}' +
    '.nl-x{position:absolute;top:10px;right:10px;width:40px;height:40px;border:1px solid #d9ccb0;border-radius:50%;background:#f1e9d6;color:#244d3c;font-size:26px;line-height:1;cursor:pointer}' +
    '.nl-card:focus{outline:none}.nl-card h2{margin:0 44px 8px 0;font-size:clamp(22px,3.4vw,28px);font-weight:800}' +
    '.nl-card p{margin:0 0 20px;font-size:14.5px;line-height:1.6;color:#554d40}' +
    '.nl-pv{display:flex;align-items:center;gap:12px;width:100%;margin-top:10px;padding:14px 16px;border:1px solid #b3263a;border-radius:12px;font:inherit;font-size:17px;font-weight:700;cursor:pointer;text-align:left;text-decoration:none;box-sizing:border-box}' +
    '.nl-pv i{display:inline-flex;align-items:center;justify-content:center;width:26px;height:26px;border-radius:50%;font-style:normal;font-weight:800;font-size:14px;flex:none}' +
    '.nl-pv small{display:block;font-size:11.5px;font-weight:500;opacity:.75}' +
    '.nl-google,.nl-google:visited{background:#b3263a;color:#fff6e8}.nl-google:hover{background:#c8344a;color:#fff}.nl-google i{background:#f1f3f4;color:#4285f4}' +
    '.nl-card .nl-note{margin:14px 0 0;font-size:12px;line-height:1.5;color:#554d40}' +
    '.nl-card .nl-quote{margin:0 0 16px;padding:14px 16px;border-radius:12px;background:#efe6d2;color:#3a3226;font-size:14px;line-height:1.7}' +
    '.nl-card ul.nl-points{margin:0 0 18px;padding:0 0 0 18px;font-size:14.5px;line-height:1.7;color:#554d40}.nl-card ul.nl-points li{margin:0 0 6px}' +
    '.nl-card .nl-two{display:grid;gap:10px;margin-top:6px}' +
    '.nl-card .nl-btn.primary{background:#b3263a;border:1px solid #b3263a;color:#fff6e8}.nl-card .nl-btn.ghost{background:#f1e9d6;border:1px solid #d2bd8c;color:#294336}' +
    '.nl-card .nl-btn{box-sizing:border-box;min-height:48px;border-radius:12px;font:inherit;font-weight:700;cursor:pointer;padding:10px 14px}' +
    '#nineLanding .nl-card .nl-note{color:#554d40}#nineLanding .nl-m{display:none}' +
    '@media (max-width:720px){#nineLanding .nl-layout{padding:26px 20px}#nineLanding .nl-d{display:none}#nineLanding .nl-m{display:inline}}';

  /* 겨울밤 풍경: 이미지 없이 SVG로 그린다(눈 쌓인 전나무, 불 켜진 오두막, 장식 트리). */
  function pine(x, y, s, c, snow) {
    var t = '<g transform="translate(' + x + ' ' + y + ') scale(' + s + ')">' +
      '<rect x="-9" y="-6" width="18" height="30" fill="#2b1d16"/>' +
      '<polygon points="0,-230 62,-120 -62,-120" fill="' + c + '"/>' +
      '<polygon points="0,-170 82,-50 -82,-50" fill="' + c + '"/>' +
      '<polygon points="0,-100 104,12 -104,12" fill="' + c + '"/>';
    if (snow) t += '<polygon points="0,-230 24,-186 8,-192 0,-180 -9,-192 -24,-186" fill="#eef5fb"/>' +
      '<polygon points="0,-170 34,-130 14,-138 0,-126 -12,-138 -34,-130" fill="#eef5fb"/>' +
      '<polygon points="0,-100 44,-58 18,-66 0,-52 -16,-66 -44,-58" fill="#eef5fb"/>';
    return t + '</g>';
  }
  function bulbs() {
    var pts = [[-22,-150,'#ff5a5f'],[16,-140,'#ffd36b'],[-46,-96,'#ffd36b'],[4,-100,'#ff5a5f'],[44,-90,'#7fd1ff'],[-70,-36,'#ff5a5f'],[-24,-40,'#7fd1ff'],[28,-34,'#ffd36b'],[68,-30,'#ff5a5f']], o = '';
    pts.forEach(function (p) { o += '<circle cx="' + p[0] + '" cy="' + p[1] + '" r="5" fill="' + p[2] + '"/><circle cx="' + p[0] + '" cy="' + p[1] + '" r="11" fill="' + p[2] + '" opacity=".25"/>'; });
    return o;
  }
  function scene() {
    var stars = '', i, sx = [90,210,330,470,610,760,890,1010,1140,1280,1400,1510,150,540,980,1220,1450,700], sy = [70,150,60,120,40,100,60,150,50,110,70,160,230,210,200,240,260,190];
    for (i = 0; i < sx.length; i++) stars += '<circle cx="' + sx[i] + '" cy="' + sy[i] + '" r="' + (i % 3 ? 1.3 : 2) + '" fill="#fff" opacity="' + (i % 2 ? .6 : .9) + '"/>';
    return '<svg class="nl-scene" viewBox="0 0 1600 900" preserveAspectRatio="xMidYMax slice" aria-hidden="true" focusable="false">' +
      '<defs><linearGradient id="nlSky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#07122a"/><stop offset=".55" stop-color="#17325c"/><stop offset="1" stop-color="#d98f66"/></linearGradient>' +
      '<radialGradient id="nlMoon"><stop offset="0" stop-color="#fff8dd" stop-opacity=".55"/><stop offset="1" stop-color="#fff8dd" stop-opacity="0"/></radialGradient></defs>' +
      '<rect width="1600" height="900" fill="url(#nlSky)"/>' + stars +
      '<circle cx="1290" cy="170" r="130" fill="url(#nlMoon)"/><circle cx="1290" cy="170" r="42" fill="#fff6d6"/><circle cx="1304" cy="160" r="42" fill="#17325c" opacity=".0"/>' +
      '<path d="M0 600 Q220 500 420 580 T820 560 T1220 590 T1600 540 V900 H0Z" fill="#2c4a74"/>' +
      pine(120, 610, .6, '#112a33', 1) + pine(230, 630, .5, '#112a33', 1) + pine(1380, 600, .62, '#112a33', 1) + pine(1490, 625, .5, '#112a33', 1) + pine(1290, 640, .45, '#112a33', 1) +
      '<path d="M0 700 Q300 630 620 690 T1240 670 T1600 700 V900 H0Z" fill="#dfe9f4"/>' +
      '<g class="nl-d"><g transform="translate(1180 690)"><polygon points="-70,0 -70,-58 0,-100 70,-58 70,0" fill="#4a2f22"/><polygon points="-86,-52 0,-112 86,-52 70,-46 0,-92 -70,-46" fill="#eef5fb"/><rect x="-22" y="-40" width="26" height="26" fill="#ffc861"/><circle cx="-9" cy="-27" r="30" fill="#ffc861" opacity=".22"/><rect x="26" y="-34" width="18" height="34" fill="#2b1d16"/><rect x="34" y="-120" width="14" height="30" fill="#3a251b"/></g></g>' +
      '<path d="M0 780 Q400 730 800 770 T1600 760 V900 H0Z" fill="#f2f7fc"/>' +
      '<g class="nl-d"><g transform="translate(300 790)">' + pine(0, 0, 1.25, '#17533a', 1).replace('<g ', '<g ') + '<g transform="scale(1.25)">' + bulbs() + '<polygon points="0,-262 7,-242 28,-242 11,-230 17,-210 0,-222 -17,-210 -11,-230 -28,-242 -7,-242" fill="#ffd36b"/><circle cx="0" cy="-236" r="30" fill="#ffd36b" opacity=".25"/></g></g></g>' +
      '<g class="nl-m"><g transform="translate(690 845) scale(.52)">' + pine(0, 0, 1.25, '#17533a', 1) + '<g transform="scale(1.25)">' + bulbs() + '<polygon points="0,-262 7,-242 28,-242 11,-230 17,-210 0,-222 -17,-210 -11,-230 -28,-242 -7,-242" fill="#ffd36b"/></g></g>' +
      '<g transform="translate(930 745) scale(.75)"><polygon points="-70,0 -70,-58 0,-100 70,-58 70,0" fill="#4a2f22"/><polygon points="-86,-52 0,-112 86,-52 70,-46 0,-92 -70,-46" fill="#eef5fb"/><rect x="-22" y="-40" width="26" height="26" fill="#ffc861"/><circle cx="-9" cy="-27" r="30" fill="#ffc861" opacity=".22"/><rect x="26" y="-34" width="18" height="34" fill="#2b1d16"/></g></g>' +
      '<path d="M0 850 Q500 810 1000 845 T1600 835 V900 H0Z" fill="#fff"/></svg>';
  }
  function snowfall() {
    var out = '<div class="nl-snow" aria-hidden="true">', i, n = 46, sz, seed;
    for (i = 0; i < n; i++) {
      seed = (i * 9301 + 49297) % 233280 / 233280;
      sz = 2 + Math.round(seed * 4);
      out += '<span class="nl-flake" style="left:' + ((i * 37 + seed * 40) % 100).toFixed(1) + '%;width:' + sz + 'px;height:' + sz + 'px;opacity:' + (0.45 + seed * 0.5).toFixed(2) + ';--dx:' + Math.round(seed * 60 - 20) + 'px;--ty:' + Math.round(seed * 90) + '%;animation-duration:' + (9 + seed * 12).toFixed(1) + 's;animation-delay:-' + (seed * 20).toFixed(1) + 's"></span>';
    }
    return out + '</div>';
  }

  function esc(s) { return String(s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function markSeen() { try { global.sessionStorage.setItem(SEEN_KEY, '1'); } catch (e) { /* 저장소 차단 */ } }
  function seen() { try { return global.sessionStorage.getItem(SEEN_KEY) === '1'; } catch (e) { return false; } }

  function googleLoginUrl() {
    return global.NineAccess && global.NineAccess.googleLoginUrl
      ? global.NineAccess.googleLoginUrl()
      : API + '/auth/google/start?return_to=' + encodeURIComponent(global.location.href);
  }

  function close() {
    if (!root) return;
    doc.removeEventListener('keydown', onKey);
    root.remove(); root = null;
    doc.documentElement.classList.remove('nine-landing-open');
  }

  var lastFocus = null;
  function focusables(box) {
    return Array.prototype.slice.call(box.querySelectorAll('a[href],button:not([disabled])')).filter(function (n) { return n.offsetParent !== null || n === doc.activeElement; });
  }
  function closeModal() {
    if (!root) return;
    var modal = root.querySelector('.nl-modal:not([hidden])');
    if (!modal) return;
    modal.hidden = true;
    if (lastFocus && lastFocus.focus) lastFocus.focus();
  }
  function openModal(which) {
    var modal = root.querySelector(which === 'guest' ? '.nl-modal[data-nl-guestmodal]' : '.nl-modal:not([data-nl-guestmodal])');
    lastFocus = doc.activeElement;
    modal.hidden = false;
    modal.querySelector('.nl-card').focus();
  }
  /* 비회원 입장: 인증 없이 공개 화면(비회원 홈)으로. 인증된 사용자가 아니다. */
  function enterGuest() {
    markSeen();
    if (global.NineAccess && global.NineAccess.enterGuest) global.NineAccess.enterGuest();
    else { try { global.sessionStorage.setItem('nine_guest', '1'); } catch (e) { /* 저장소 차단 */ } }
    // 다른 화면(예: /guestbook)에서는 이동이 끝날 때까지 랜딩을 유지한다.
    // 먼저 닫으면 네트워크가 느릴 때 이전 화면이 잠깐 드러난다.
    if (global.location.pathname !== '/' && global.location.pathname !== '') {
      global.location.assign('/');
      return;
    }
    // 홈에서는 페이지 이동 없이 기존 비회원 홈을 보여 준다.
    close();
  }

  function onKey(e) {
    if (!root) return;
    var modal = root.querySelector('.nl-modal:not([hidden])');
    if (!modal) return;
    if (e.key === 'Escape') { e.preventDefault(); closeModal(); return; }
    if (e.key === 'Tab') { // 모달 안에서만 포커스 이동
      var items = focusables(modal);
      if (!items.length) return;
      var first = items[0], last = items[items.length - 1];
      if (e.shiftKey && (doc.activeElement === first || doc.activeElement === modal.querySelector('.nl-card'))) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && doc.activeElement === last) { e.preventDefault(); first.focus(); }
    }
  }

  function build(naverConfigured) {
    root.innerHTML = scene() + snowfall() + '<div class="nl-layout"><p class="nl-christmas-greeting">MERRY CHRISTMAS</p>' +
      '<p class="nl-sub">오늘도, 나만의 투자 원칙으로.</p>' +
      '<p class="nl-note" data-nl-error role="status" hidden></p>' +
      '<div class="nl-actions"><button type="button" class="nl-btn primary" data-nl-login="1">로그인</button>' +
      '<button type="button" class="nl-btn ghost" data-nl-guest="1">비회원으로 둘러보기</button></div></div>' +
      '<div class="nl-modal" hidden><section class="nl-card" role="dialog" tabindex="-1" aria-modal="true" aria-labelledby="nlLoginTitle">' +
      '<button type="button" class="nl-x" data-nl-back="1" aria-label="닫기">×</button>' +
      '<h2 id="nlLoginTitle">로그인</h2><p>Google 계정으로 로그인하세요. 회원·관리자 권한은 등록된 계정에 따라 적용됩니다.</p>' +
      '<a class="nl-pv nl-google" href="' + esc(googleLoginUrl()) + '"><i>G</i><span>Google로 계속하기<small>관리자 계정이면 전체 서비스</small></span></a>' +
      '<p class="nl-note">티스토리 글·댓글 관리는 별도 블로그 관리에서 이용합니다.</p>' +
      '</section></div>' +
      '<div class="nl-modal" data-nl-guestmodal="1" hidden><section class="nl-card" role="dialog" tabindex="-1" aria-modal="true" aria-labelledby="nlGuestTitle">' +
      '<button type="button" class="nl-x" data-nl-back="1" aria-label="닫기">×</button>' +
      '<h2 id="nlGuestTitle">비회원 이용 안내</h2>' +
      '<p>로그인 없이 공개 콘텐츠를 둘러볼 수 있습니다.</p>' +
      '<div class="nl-quote"><b>이용약관</b><br>고객은 회사에서 제공하는 시세(국내주식, 해외주식, 국내선물/옵션 등)정보를 고객이 직접 개발한 프로그램 등 개인의 업무에 한하여 이용해야 하며, 제3자에게 제공해서는 아니 된다.</div>' +
      '<ul class="nl-points"><li>이 약관에 따라 <b>시세·호가·수급 등 시세 정보는 비회원에게 제공하지 않습니다.</b></li>' +
      '<li>비회원은 뉴스, 시장 이야기, 이야기 시리즈, 캘린더 같은 공개 콘텐츠를 볼 수 있습니다.</li>' +
      '<li><b>회원 가입은 무료이며 별도 문의로 안내합니다.</b> 약관상 허용되는 범위를 알려 드립니다.</li></ul>' +
      '<div class="nl-two"><a class="nl-btn primary" style="display:flex;align-items:center;justify-content:center;text-decoration:none" href="mailto:goodbyestarwars@gmail.com?subject=%ED%9A%8C%EC%9B%90%20%EA%B0%80%EC%9E%85%20%EB%AC%B8%EC%9D%98">회원 가입 문의하기</a>' +
      '<button type="button" class="nl-btn ghost" data-nl-guestgo="1">확인하고 공개 콘텐츠 보기</button></div>' +
      '</section></div>';
    root.addEventListener('click', function (e) {
      var t = e.target.closest ? e.target : null;
      if (!t) return;
      if (t.closest('.nl-google') && global.NineAccess && global.NineAccess.prepareGoogleLogin) {
        e.preventDefault();
        global.NineAccess.prepareGoogleLogin().then(function (url) { global.location.assign(url); });
        return;
      }
      if (t.closest('[data-nl-guestgo]')) { closeModal(); enterGuest(); return; }
      if (t.closest('[data-nl-guest]')) { openModal('guest'); return; }
      if (t.closest('[data-nl-login]')) {
        root.querySelector('.nl-google').href = googleLoginUrl();
        openModal();
        return;
      }
      if (t.closest('[data-nl-back]') || t.classList.contains('nl-modal')) closeModal();
    });
    doc.addEventListener('keydown', onKey);
    showLoginError();
  }
  function showLoginError() {
    var note = root && root.querySelector('[data-nl-error]');
    if (note) {
      note.textContent = global.NineAccess && global.NineAccess.loginError ? global.NineAccess.loginError() : '';
      note.hidden = !note.textContent;
    }
  }

  function show(naverConfigured) {
    if (root) return;
    if (!doc.getElementById('nine-landing-css')) {
      var st = doc.createElement('style'); st.id = 'nine-landing-css'; st.textContent = CSS; (doc.head || doc.documentElement).appendChild(st);
    }
    root = doc.createElement('div');
    root.className = 'nl';
    root.id = 'nineLanding';
    doc.documentElement.classList.add('nine-landing-open');
    (doc.body || doc.documentElement).appendChild(root);
    build(!!naverConfigured);
  }

  function showLogin(naverConfigured) {
    if (!root) show(naverConfigured);
    openModal();
  }

  global.NineLanding = {
    seen: seen,
    show: show,
    showLogin: showLogin,
    close: close,
    isOpen: function () { return !!root; },
    /* 정책 판정 결과 반영: 로그인했으면 닫고, 비로그인이면 네이버 버튼 여부를 맞춘다. */
    settle: function (data) {
      if (data && data.authenticated) { close(); return; }
      if (!root) return;
      showLoginError();

    }
  };
})(window);
