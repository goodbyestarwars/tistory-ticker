'use strict';
// 관심·최근 서랍의 별: 목록 상태 구분(불러오는 중·로그인 전·없음)과 추가·해제.
const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const source = fs.readFileSync(path.join(__dirname, '../js/stock-workspace.js'), 'utf8');
const code = source.slice(source.indexOf('  function drawerRows('), source.indexOf('  function setDrawer('));
let items = [], status = { phase: 'loading', message: '' }; const alerts = [];
const list = { MAX_ITEMS: 100, getStatus: () => status, isReady: () => status.phase === 'ready', has: c => items.some(i => i.code === c),
  add: (c, n) => { items.push({ code: c, name: n }); return { ok: true }; }, remove: c => { items = items.filter(i => i.code !== c); } };
const el = { drawer: { innerHTML: '', querySelector: () => null } }, global = { alert: m => alerts.push(m) };
const api = { getFavorites: () => items, getRecent: () => [{ code: '012030', name: 'DB' }] };
const fn = new Function('global', 'el', 'esc', 'panelApi', code + ';return {renderDrawer:renderDrawer,toggle:toggleDrawerFavorite};')(global, el, String, () => api);
const btn = { getAttribute: k => k === 'data-ssw-fav' ? '012030' : 'DB' };
fn.renderDrawer(); assert.match(el.drawer.innerHTML, /불러오는 중/); assert.doesNotMatch(el.drawer.innerHTML, /관심종목이 없습니다/);
global.Watchlist = list;
fn.toggle(btn); assert.equal(items.length, 0); assert.match(alerts[0], /불러오는 중/);
status = { phase: 'signed-out', message: '관심종목을 보려면 로그인하세요.' };
fn.renderDrawer(); assert.match(el.drawer.innerHTML, /로그인하세요/);
status = { phase: 'ready', message: '' };
fn.renderDrawer(); assert.match(el.drawer.innerHTML, /관심종목이 없습니다/); assert.match(el.drawer.innerHTML, /data-ssw-fav="012030"[^>]*aria-pressed="false"/);
fn.toggle(btn); assert.equal(items.length, 1); assert.match(el.drawer.innerHTML, /aria-pressed="true"[^>]*>★/);
fn.toggle(btn); assert.equal(items.length, 0);
console.log('PASS drawer star');
