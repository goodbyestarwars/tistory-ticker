#!/usr/bin/env node
/*
 * 2026-12-08 Google Apps Script 웹앱 배포가 사라져(HTTP 404) GAS 의존을 없앤다.
 * gas/ticker-proxy.gs 원본을 고치지 않고 그대로 Oracle 서버 Node에서 실행하기 위한 최소 런타임.
 * - 요청 1건 = 프로세스 1회(상시 프로세스를 늘리지 않는다). FastAPI(legacy_gas.py)가 stdin으로
 *   {method, params, body}를 넘기고 stdout의 JSON 본문을 그대로 응답한다.
 * - UrlFetchApp: 동기 API라 자식 프로세스(--fetch 모드)로 병렬 요청 후 결과를 받는다.
 * - CacheService: 파일 기반(만료 포함). PropertiesService: 환경변수.
 * - goodbyestar.cloud 호출은 로컬 uvicorn(127.0.0.1)으로 돌리고 서버 API 키를 붙인다(키는 env에서만 읽음).
 */
'use strict';
var fs = require('fs');
var path = require('path');
var vm = require('vm');
var crypto = require('crypto');
var childProcess = require('child_process');

var LOCAL_API = process.env.GAS_SHIM_LOCAL_API || 'http://127.0.0.1:8080';
var API_TOKEN = process.env.API_TOKEN || '';
var ACCESS = process.env.GAS_SHIM_ACCESS || 'public';
var MEMBER_PATHS = new Set(['/futures', '/market-temp', '/kofia-market']);
var CACHE_DIR = process.env.GAS_SHIM_CACHE_DIR || path.join(require('os').tmpdir(), 'gas-shim-cache');
var FETCH_TIMEOUT_MS = Number(process.env.GAS_SHIM_FETCH_TIMEOUT_MS || 20000);

function readStdin() {
  try { return fs.readFileSync(0, 'utf8'); } catch (e) { return ''; }
}

// ---------- --fetch 모드: 요청 배열을 병렬로 보내고 결과 배열을 출력 ----------
async function fetchMode() {
  var reqs = JSON.parse(readStdin() || '[]');
  var out = await Promise.all(reqs.map(async function (r) {
    var ctrl = new AbortController();
    var timer = setTimeout(function () { ctrl.abort(); }, FETCH_TIMEOUT_MS);
    try {
      var res = await fetch(r.url, { method: r.method || 'GET', headers: r.headers || {}, body: r.body, signal: ctrl.signal, redirect: r.redirect });
      var buf = Buffer.from(await res.arrayBuffer());
      var headers = {};
      res.headers.forEach(function (v, k) { headers[k] = v; });
      return { status: res.status, body: buf.toString('base64'), headers: headers };
    } catch (err) {
      return { error: String(err && err.message || err) };
    } finally { clearTimeout(timer); }
  }));
  process.stdout.write(JSON.stringify(out));
}

// ---------- GAS 전역 ----------
function rewriteUrl(url) {
  var u = String(url);
  var m = /^https?:\/\/(goodbyestar\.cloud|ghlee\.duckdns\.org)(\/.*)?$/i.exec(u);
  if (m) return { url: LOCAL_API + (m[2] || '/'), local: true };
  if (new URL(u).origin === new URL(LOCAL_API).origin) return { url: u, local: true };
  return { url: u, local: false };
}

function toRequest(urlOrReq, opts) {
  var r = typeof urlOrReq === 'string' ? Object.assign({ url: urlOrReq }, opts || {}) : Object.assign({}, urlOrReq);
  var rw = rewriteUrl(r.url);
  var headers = new Headers(r.headers || {});
  headers.delete('X-API-Key');
  var method = String(r.method || 'GET').toUpperCase();
  if (rw.local && API_TOKEN && method === 'GET') {
    var pathname = new URL(rw.url).pathname;
    if (pathname === '/naver-news' || ACCESS === 'admin' || (ACCESS === 'member' && MEMBER_PATHS.has(pathname))) {
      headers.set('X-API-Key', API_TOKEN);
    }
  }
  var body = r.payload;
  if (body != null && typeof body === 'object') body = JSON.stringify(body);
  if (r.contentType) headers.set('Content-Type', r.contentType);
  return { url: rw.url, method: method, headers: Object.fromEntries(headers), body: body == null ? undefined : String(body), mute: !!r.muteHttpExceptions, redirect: rw.local ? 'error' : 'follow' };
}

function HTTPResponse(raw) {
  this._raw = raw;
  this._buf = raw.body ? Buffer.from(raw.body, 'base64') : Buffer.alloc(0);
}
HTTPResponse.prototype.getResponseCode = function () { return this._raw.status || 0; };
HTTPResponse.prototype.getContentText = function (charset) {
  var cs = String(charset || 'UTF-8').toLowerCase();
  try { return new TextDecoder(cs === 'euc-kr' ? 'euc-kr' : cs).decode(this._buf); } catch (e) { return this._buf.toString('utf8'); }
};
HTTPResponse.prototype.getHeaders = function () { return this._raw.headers || {}; };
HTTPResponse.prototype.getAllHeaders = HTTPResponse.prototype.getHeaders;

function runFetch(reqs) {
  var out = childProcess.execFileSync(process.execPath, [__filename, '--fetch'], {
    input: JSON.stringify(reqs), maxBuffer: 256 * 1024 * 1024, timeout: FETCH_TIMEOUT_MS + 5000,
    env: process.env
  });
  return JSON.parse(out.toString('utf8'));
}

function finish(req, raw) {
  if (raw.error) throw new Error('Exception: ' + raw.error + ' (' + req.url + ')');
  var res = new HTTPResponse(raw);
  if (!req.mute && res.getResponseCode() >= 400) throw new Error('Request failed for ' + req.url + ' returned code ' + res.getResponseCode());
  return res;
}

var UrlFetchApp = {
  fetch: function (url, opts) { var req = toRequest(url, opts); return finish(req, runFetch([req])[0]); },
  fetchAll: function (list) {
    var reqs = (list || []).map(function (r) { return toRequest(r); });
    var raws = runFetch(reqs);
    return raws.map(function (raw, i) { return finish(reqs[i], raw); });
  }
};

function cacheFile(key) { return path.join(CACHE_DIR, crypto.createHash('sha1').update(String(key)).digest('hex') + '.json'); }
var scriptCache = {
  get: function (key) {
    try {
      var row = JSON.parse(fs.readFileSync(cacheFile(key), 'utf8'));
      if (row.exp < Date.now()) return null;
      return row.v;
    } catch (e) { return null; }
  },
  put: function (key, value, ttl) {
    try {
      fs.mkdirSync(CACHE_DIR, { recursive: true });
      var sec = Math.min(Math.max(Number(ttl) || 600, 1), 21600);
      var file = cacheFile(key), tmp = file + '.' + process.pid + '.tmp';
      fs.writeFileSync(tmp, JSON.stringify({ exp: Date.now() + sec * 1000, v: String(value) }));
      fs.renameSync(tmp, file);
    } catch (e) { /* 캐시 실패는 응답에 영향 없음 */ }
  },
  remove: function (key) { try { fs.unlinkSync(cacheFile(key)); } catch (e) {} },
  getAll: function (keys) { var o = {}; (keys || []).forEach(function (k) { var v = scriptCache.get(k); if (v !== null) o[k] = v; }); return o; },
  putAll: function (obj, ttl) { Object.keys(obj || {}).forEach(function (k) { scriptCache.put(k, obj[k], ttl); }); },
  removeAll: function (keys) { (keys || []).forEach(scriptCache.remove); }
};
var CacheService = { getScriptCache: function () { return scriptCache; }, getDocumentCache: function () { return scriptCache; }, getUserCache: function () { return scriptCache; } };

// 스크립트 속성: KIWOOM_VM_URL/TOKEN은 로컬 API로 고정, 나머지는 GAS_PROP_<이름> 환경변수.
var props = {
  getProperty: function (name) {
    if (name === 'KIWOOM_VM_URL') return LOCAL_API;
    if (name === 'KIWOOM_VM_TOKEN') return API_TOKEN || null;
    var v = process.env['GAS_PROP_' + name];
    return v == null || v === '' ? null : v;
  },
  setProperty: function () { return props; }, getProperties: function () { return {}; }
};
var PropertiesService = { getScriptProperties: function () { return props; } };

function pad(n, w) { n = String(n); while (n.length < (w || 2)) n = '0' + n; return n; }
function formatDate(date, tz, fmt) {
  var d = new Date(date);
  var parts = {};
  new Intl.DateTimeFormat('en-US', { timeZone: tz || 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', weekday: 'short', hourCycle: 'h23' })
    .formatToParts(d).forEach(function (p) { parts[p.type] = p.value; });
  var dow = { Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6, Sun: 7 }[parts.weekday];
  var map = { yyyy: parts.year, yy: parts.year.slice(2), MM: parts.month, dd: parts.day, HH: pad(Number(parts.hour) % 24), mm: parts.minute, ss: parts.second, u: String(dow), EEE: parts.weekday };
  return String(fmt).replace(/yyyy|yy|MM|dd|HH|mm|ss|EEE|u|'[^']*'/g, function (t) { return t.charAt(0) === "'" ? t.slice(1, -1) : map[t]; });
}
var Utilities = {
  DigestAlgorithm: { MD5: 'md5', SHA_1: 'sha1', SHA_256: 'sha256', SHA_512: 'sha512' },
  Charset: { UTF_8: 'utf8', US_ASCII: 'ascii' },
  formatDate: formatDate,
  computeDigest: function (alg, value) {
    var buf = crypto.createHash(alg).update(typeof value === 'string' ? Buffer.from(value, 'utf8') : Buffer.from(value)).digest();
    return Array.prototype.map.call(buf, function (b) { return b > 127 ? b - 256 : b; });
  },
  sleep: function (ms) { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, Math.min(Number(ms) || 0, 10000)); },
  base64Encode: function (s) { return Buffer.from(typeof s === 'string' ? s : Buffer.from(s)).toString('base64'); },
  base64Decode: function (s) { return Array.prototype.slice.call(Buffer.from(s, 'base64')); }
};

function TextOutput(text) { this.text = String(text || ''); }
TextOutput.prototype.setMimeType = function () { return this; };
TextOutput.prototype.getContent = function () { return this.text; };
var ContentService = { MimeType: { JSON: 'json', TEXT: 'text' }, createTextOutput: function (t) { return new TextOutput(t); } };

var noTrigger = { getHandlerFunction: function () { return ''; } };
var ScriptApp = {
  getProjectTriggers: function () { return []; }, deleteTrigger: function () {},
  newTrigger: function () { var b = { timeBased: function () { return b; }, everyMinutes: function () { return b; }, everyHours: function () { return b; }, everyDays: function () { return b; }, atHour: function () { return b; }, nearMinute: function () { return b; }, inTimezone: function () { return b; }, onWeekDay: function () { return b; }, create: function () { return noTrigger; } }; return b; }
};
var Logger = { log: function () { process.stderr.write(Array.prototype.join.call(arguments, ' ') + '\n'); } };

function main() {
  var req = JSON.parse(readStdin() || '{}');
  var gasFile = process.env.GAS_SHIM_SOURCE || path.join(__dirname, '..', '..', 'gas', 'ticker-proxy.gs');
  var ctx = vm.createContext({
    UrlFetchApp: UrlFetchApp, CacheService: CacheService, PropertiesService: PropertiesService, Utilities: Utilities,
    ContentService: ContentService, ScriptApp: ScriptApp, Logger: Logger, console: { log: Logger.log, error: Logger.log, warn: Logger.log },
    Date: Date, Math: Math, JSON: JSON, Intl: Intl
  });
  vm.runInContext(fs.readFileSync(gasFile, 'utf8'), ctx, { filename: 'ticker-proxy.gs' });
  var e = { parameter: req.params || {}, parameters: {}, postData: req.body != null ? { contents: String(req.body), type: 'application/json' } : undefined };
  Object.keys(e.parameter).forEach(function (k) { e.parameters[k] = [e.parameter[k]]; });
  var fn = String(req.method || 'GET').toUpperCase() === 'POST' ? ctx.doPost : ctx.doGet;
  var result = fn(e);
  process.stdout.write(result && typeof result.getContent === 'function' ? result.getContent() : JSON.stringify(result == null ? null : result));
}

if (process.argv[2] === '--fetch') {
  fetchMode().catch(function (err) { process.stderr.write(String(err && err.stack || err)); process.exit(1); });
} else {
  try { main(); } catch (err) { process.stderr.write(String(err && err.stack || err)); process.stdout.write(JSON.stringify({ error: 'GAS_SHIM_ERROR' })); }
}
