// node test/test_first_screen_boot.js - 첫 화면 앞당기기(stock-icon.js): 주소 일치, 표시 조건, 뒤쪽 그리기 생략과 해제
'use strict';
const fs = require('fs'), vm = require('vm'), assert = require('assert');
const read = (f) => fs.readFileSync(__dirname + '/../js/' + f, 'utf8');
const boot = read('stock-icon.js'), gate = read('access-gate.js'), shell = read('skin-shell.js'), landing = read('access-landing.js');
const version = (src, file) => (src.match(new RegExp(file.replace('.', '\\.') + "\\?v=([\\w-]+)")) || [])[1];

// 주소가 어긋나면 같은 파일을 두 번 받는다
assert(version(boot, 'access-gate.js')); assert.strictEqual(version(boot, 'access-gate.js'), version(shell, 'access-gate.js'), 'access-gate version');
assert(version(boot, 'access-landing.js')); assert.strictEqual(version(boot, 'access-landing.js'), version(gate, 'access-landing.js'), 'access-landing version');
const photo = boot.match(/img\/(landing-[\w-]+)'/)[1];
assert(landing.includes("'img/" + photo + "'"), 'landing photo'); assert(landing.includes('landing-night-sky.webp'), 'sky photo');
assert(landing.includes('sizes="' + boot.match(/imagesizes: '([^']+)'/)[1] + '"'), 'image sizes');

function run(o) {
  o = o || {};
  const classes = new Set(), added = [], on = {}, timers = []; let observer = null;
  const store = (d) => ({ getItem: (k) => (d && k in d ? d[k] : null) });
  const root = { classList: { add: (c) => { classes.add(c); if (observer) observer(); }, remove: (c) => { const had = classes.delete(c); if (had && observer) observer(); }, contains: (c) => classes.has(c) } };
  const doc = { documentElement: root, head: { appendChild: (n) => added.push(n) }, getElementById: () => null,
    createElement: (t) => ({ tag: t, attrs: {}, setAttribute(k, v) { this.attrs[k] = v; } }), addEventListener: (t, f) => { on[t] = f; } };
  const win = { document: doc, location: { pathname: o.path || '/', search: o.search || '', hash: o.hash || '' }, localStorage: store(o.local), sessionStorage: store(o.session),
    setTimeout: (f) => timers.push(f), MutationObserver: function (f) { this.observe = () => { observer = f; }; this.disconnect = () => { observer = null; }; } };
  win.window = win; win.self = win; win.top = o.framed ? {} : win;
  vm.runInNewContext(boot, win);
  const script = added.find((n) => n.tag === 'script');
  return { win, classes, added, on, timers, script, open: () => { win.NineLanding = { seen: () => false, show: () => classes.add('nine-landing-open') }; script.onload(); } };
}
const WAIT = 'nine-landing-wait';
let r = run(); assert(r.script && r.classes.has(WAIT), 'first visit starts landing');
r.open(); assert(r.classes.has('nine-landing-open') && r.classes.has(WAIT), 'page behind stays unrendered');
r.timers.forEach((f) => f()); assert(r.classes.has(WAIT), 'timeout does not release while landing is open');
r.win.document.documentElement.classList.remove('nine-landing-open'); assert(!r.classes.has(WAIT), 'closing releases');
r = run(); r.open(); r.on.click({ target: { closest: (s) => (s === '[data-nl-guest]' ? {} : null) } }); assert(!r.classes.has(WAIT), 'guest intent releases');
r = run(); r.script.onerror(); assert(!r.classes.has(WAIT), 'load failure releases');
r = run(); r.timers.forEach((f) => f()); assert(!r.classes.has(WAIT), 'timeout releases');
r = run(); r.win.NineLanding = { seen: () => true, show() { throw new Error('no'); } }; r.script.onload(); assert(!r.classes.has(WAIT), 'already seen releases');
[{ path: '/page/market' }, { search: '?view=market' }, { search: '?a=1&google_auth_error=x' }, { hash: '#__nine_login=abc' }, { local: { nine_authed: '1' } },
  { session: { nine_guest: '1' } }, { session: { nine_landing_seen: '1' } }, { session: { nine_logout_step: 'site' } }, { framed: true }]
  .forEach((o) => { r = run(o); assert(!r.script && !r.classes.has(WAIT), JSON.stringify(o)); });
r = run({ path: '/page/market' }); assert(r.added.some((n) => n.attrs.rel === 'preload' && /access-gate/.test(n.attrs.href)), 'gate preloads on every page');

// 첫 화면 파일이 판정보다 늦게 와도 뒤쪽 홈은 기다린다(access-gate.js afterLanding을 그대로 꺼내 검사)
function waiting(classes) {
  const start = gate.indexOf('  function afterLanding(fn) {'), end = gate.indexOf('  function mountGuestHome() {');
  assert(start > 0 && end > start);
  let observer = null, click = null, ran = 0;
  const set = new Set(classes), g = { NineLanding: null, MutationObserver: function (f) { this.observe = () => { observer = f; }; this.disconnect = () => { observer = null; }; } };
  const doc = { documentElement: { classList: { contains: (c) => set.has(c) } }, addEventListener: (t, f) => { click = f; }, removeEventListener: () => { click = null; } };
  new Function('global', 'doc', 'setTimeout', gate.slice(start, end) + '\nreturn afterLanding;')(g, doc, (f) => f())(() => { ran += 1; });
  return { g, set, change: () => { if (observer) observer(); }, click: () => click && click({ target: { closest: () => ({}) } }), ran: () => ran };
}
let w = waiting([]); assert.strictEqual(w.ran(), 1, 'no landing mounts at once');
w = waiting([WAIT]); assert.strictEqual(w.ran(), 0, 'late landing file keeps guest home waiting');
w.g.NineLanding = { isOpen: () => w.set.has('nine-landing-open') }; w.set.add('nine-landing-open'); w.change(); assert.strictEqual(w.ran(), 0, 'still covered');
w.click(); assert.strictEqual(w.ran(), 1, 'guest intent mounts once'); w.set.clear(); w.change(); assert.strictEqual(w.ran(), 1);
w = waiting([WAIT]); w.set.clear(); w.change(); assert.strictEqual(w.ran(), 1, 'landing failure mounts guest home');
// 비회원 홈 가상자산 묶음: 안쪽 패널이 카드라 바깥은 카드(.home-widget)가 아니어야 한다(두 겹 테두리 방지)
const cryptoWrap = /<section class="([^"]*)" aria-label="가상자산">/.exec(fs.readFileSync('js/guest-home.js', 'utf8'));
assert(cryptoWrap && /weekend-dashboard/.test(cryptoWrap[1]) && !/home-widget/.test(cryptoWrap[1]), 'crypto wrapper has no card frame');
console.log('first screen boot ok');
