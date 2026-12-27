/* 첫 화면 앞당기기(2026-12-27): 고정된 skin.html에서 가장 먼저 실행되는 자체 스크립트가 이 파일이다.
 * 예전에는 skin-shell -> access-gate -> access-landing -> 배경 그림을 차례로 받은 뒤에야 로그인 첫 화면이 떴다.
 * 필요한 파일을 여기서 한꺼번에 요청하고, 처음 온 비로그인 방문자의 홈에는 첫 화면을 바로 띄운다.
 * 판정의 원본은 계속 access-gate.js다. 조건이 하나라도 애매하면 띄우지 않고 기존 순서에 맡긴다.
 * 주소(?v= 포함)는 skin-shell.js·access-gate.js와 같아야 두 번 받지 않는다(test/test_first_screen_boot.js가 검사). */
(function (global) {
  'use strict';
  var doc = global.document;
  if (!doc || !doc.head || global.self !== global.top) return;
  var BASE = 'https://goodbyestarwars.github.io/tistory-ticker/';
  var GATE = BASE + 'js/access-gate.js?v=20261227-group-url2';
  var LANDING = BASE + 'js/access-landing.js?v=20261126-safari-session';
  function link(attrs) {
    var tag = doc.createElement('link');
    Object.keys(attrs).forEach(function (k) { tag.setAttribute(k, attrs[k]); });
    doc.head.appendChild(tag);
  }
  function stored(store, key) { try { return global[store].getItem(key); } catch (e) { return null; } }
  if (!global.NineAccess && !doc.getElementById('nine-access-gate-js')) link({ rel: 'preload', as: 'script', href: GATE });
  link({ rel: 'preconnect', href: 'https://goodbyestar.cloud', crossorigin: 'use-credentials' });
  link({ rel: 'preconnect', href: 'https://fonts.gstatic.com', crossorigin: 'anonymous' });
  var here = global.location;
  if ((here.pathname !== '/' && here.pathname !== '') || /[?&](?:view|google_auth_error)=/.test(here.search) || /__nine_login=/.test(here.hash)) return;
  if (stored('localStorage', 'nine_authed') === '1' || stored('sessionStorage', 'nine_guest') === '1' ||
      stored('sessionStorage', 'nine_landing_seen') === '1' || stored('sessionStorage', 'nine_logout_step')) return;
  var photo = BASE + 'img/landing-moon-sword';
  link({ rel: 'preload', as: 'image', fetchpriority: 'high', href: photo + '.webp',
    imagesrcset: photo + '-960.webp 960w, ' + photo + '.webp 1536w', imagesizes: '(max-width:720px) 100vw, min(63vw, 860px)' });
  link({ rel: 'preload', as: 'image', href: BASE + 'img/landing-night-sky.webp' });
  var tag = doc.createElement('script');
  tag.id = 'nine-access-landing-js';
  tag.src = LANDING;
  /* 첫 화면이 덮는 동안 뒤쪽 홈은 그리지 않는다(모바일에서 가려질 화면을 그리느라 약 0.5초 늦었다).
     [비회원으로 둘러보기]를 누르거나, 첫 화면이 닫히거나, 6초 안에 뜨지 않으면 바로 되돌린다. */
  var root = doc.documentElement, WAIT = 'nine-landing-wait';
  var style = doc.createElement('style');
  style.textContent = 'html.' + WAIT + ' body>:not(#nineLanding){content-visibility:hidden}';
  doc.head.appendChild(style);
  root.classList.add(WAIT);
  function isOpen() { return root.classList.contains('nine-landing-open'); }
  function release() { root.classList.remove(WAIT); }
  doc.addEventListener('click', function (e) { if (e.target.closest && e.target.closest('[data-nl-guest]')) release(); });
  global.setTimeout(function () { if (!isOpen()) release(); }, 6000);
  tag.onerror = release;
  tag.onload = function () {
    if (global.NineLanding && !global.NineLanding.seen()) global.NineLanding.show(false);
    if (!isOpen()) { release(); return; }
    var watch = new global.MutationObserver(function () { if (!isOpen()) { watch.disconnect(); release(); } });
    watch.observe(root, { attributes: true, attributeFilter: ['class'] });
  };
  doc.head.appendChild(tag);
})(window);

/* Shared stock-icon fallback.
 *
 * A missing local asset is not treated as a dead end. The browser tries the
 * Naver market logo, then a local PNG, a known brand icon/favicon, and finally
 * a small generated initials badge. This keeps newly discovered symbols
 * visible without requiring a code change for every missing logo.
 */
(function (global) {
  'use strict';

  var LOCAL_BASE = ((typeof NineAsset !== 'undefined' && NineAsset.base) || 'https://goodbyestarwars.github.io/tistory-ticker/') + 'img/stock-icons/';
  var NAVER_BASE = 'https://ssl.pstatic.net/imgstock/fn/real/logo/stock/Stock';
  var ICONIFY_BASE = 'https://api.iconify.design/';
  var FAVICON_BASE = 'https://icons.duckduckgo.com/ip3/';
  var SYMBOL_BASE = 'https://assets.parqet.com/logos/symbol/';

  var BRAND_ICON_MAP = {
    AAPL: ['simple-icons', 'apple'], MSFT: ['simple-icons', 'microsoft'],
    NVDA: ['simple-icons', 'nvidia'], AMZN: ['simple-icons', 'amazon'],
    GOOGL: ['simple-icons', 'google'], GOOG: ['simple-icons', 'google'],
    TSLA: ['simple-icons', 'tesla'], META: ['simple-icons', 'meta'],
    INTC: ['simple-icons', 'intel'], CSCO: ['simple-icons', 'cisco'],
    AMD: ['simple-icons', 'amd'], AVGO: ['simple-icons', 'broadcom'],
    ORCL: ['simple-icons', 'oracle'],
    SPCX: ['simple-icons', 'spacex'],
    SNDK: ['thesvg-color', 'sandisk'], AZN: ['thesvg-color', 'astrazeneca']
  };

  var BRAND_DOMAIN_MAP = {
    CBRS: 'cerebras.ai',
    RGTI: 'rigetti.com', RKLB: 'rocketlabusa.com', ORCL: 'oracle.com',
    LLY: 'lilly.com', DELL: 'dell.com', IONQ: 'ionq.com',
    SKHY: 'skhynix.com', ASTS: 'ast-science.com',
    MRVL: 'marvell.com', MCD: 'mcdonalds.com', WFC: 'wellsfargo.com',
    HWM: 'howmet.com', NSC: 'norfolksouthern.com', CCL: 'carnival.com'
  };

  function codeOf(image) {
    var explicit = image.getAttribute('data-icon-code');
    if (explicit) return String(explicit).replace(/^US:/i, '').toUpperCase();
    var match = String(image.src || '').match(/stock-icons\/([^/?]+)\.(?:svg|png)/i);
    return match ? decodeURIComponent(match[1]).replace(/^US:/i, '').toUpperCase() : '';
  }

  function marketOf(image, code) {
    var explicit = String(image.getAttribute('data-icon-market') || '').toLowerCase();
    if (explicit) return explicit;
    return /^[A-Z][A-Z0-9.-]*$/.test(code) ? 'us' : 'domestic';
  }

  function setStage(image, stage) {
    image.setAttribute('data-icon-stage', stage);
  }

  function generatedIcon(image, code) {
    if (!code) { image.style.display = 'none'; return; }
    var initials = code.slice(0, 2);
    var svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48">'
      + '<rect width="48" height="48" rx="12" fill="#eef1f4"/>'
      + '<text x="24" y="29" text-anchor="middle" font-family="Pretendard Variable,sans-serif" font-size="14" fill="#657184">'
      + initials + '</text></svg>';
    setStage(image, 'generated');
    image.src = 'data:image/svg+xml;charset=UTF-8,' + encodeURIComponent(svg);
  }

  function fallback(image) {
    if (!image) return;
    var code = codeOf(image);
    // Keep the identity after src moves from the local asset to another host.
    if (code) image.setAttribute('data-icon-code', code);
    var market = marketOf(image, code);
    var stage = image.getAttribute('data-icon-stage') || 'local';
    var brand = BRAND_ICON_MAP[code];
    var domain = BRAND_DOMAIN_MAP[code];

    if (stage === 'local') {
      setStage(image, 'naver');
      var naverCode = market === 'us' ? code + '.O' : code;
      image.setAttribute('data-icon-naver-code', naverCode);
      image.src = NAVER_BASE + encodeURIComponent(naverCode) + '.svg';
      return;
    }
    if (stage === 'naver' && market === 'us' && image.getAttribute('data-icon-naver-code') === code + '.O') {
      setStage(image, 'naver-bare');
      image.setAttribute('data-icon-naver-code', code);
      image.src = NAVER_BASE + encodeURIComponent(code) + '.svg';
      return;
    }
    if (stage === 'naver' || stage === 'naver-bare') {
      setStage(image, 'png');
      image.src = LOCAL_BASE + encodeURIComponent(code) + '.png';
      return;
    }
    if (stage === 'png' && market === 'us') {
      setStage(image, 'symbol');
      image.src = SYMBOL_BASE + encodeURIComponent(code.replace(/\./g, '-')) + '?format=svg';
      return;
    }
    if ((stage === 'png' || stage === 'symbol') && brand) {
      setStage(image, 'iconify');
      image.src = ICONIFY_BASE + encodeURIComponent(brand[0]) + '/' + encodeURIComponent(brand[1]) + '.svg';
      return;
    }
    if ((stage === 'png' || stage === 'symbol' || stage === 'iconify') && domain) {
      setStage(image, 'favicon');
      image.src = FAVICON_BASE + encodeURIComponent(domain) + '.ico';
      return;
    }
    generatedIcon(image, code);
  }

  // Loaded before page modules in skin.html. Modules keep their local fallback
  // for standalone test pages, but production pages use this shared version.
  global.__stockIconFallback = fallback;
  global.StockIconFallback = fallback;
})(window);
