// 2026-12-08 GAS 웹앱 제거: gas/ticker-proxy.gs를 서버 Node에서 그대로 실행하는 gas_shim.js 계약 검사(네트워크 없음).
'use strict';
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gas-shim-'));
const src = path.join(dir, 'fake.gs');
fs.writeFileSync(src, `
function doGet(e) {
  var p = e.parameter || {};
  var cache = CacheService.getScriptCache();
  if (p.put) cache.put('k', p.put, 60);
  var props = PropertiesService.getScriptProperties();
  return ContentService.createTextOutput(JSON.stringify({
    echo: p.code || null,
    cached: cache.get('k'),
    vmUrl: props.getProperty('KIWOOM_VM_URL'),
    hasToken: !!props.getProperty('KIWOOM_VM_TOKEN'),
    day: Utilities.formatDate(new Date(Date.UTC(2026, 11, 7, 18, 30, 5)), 'Asia/Seoul', 'yyyy-MM-dd HH:mm:ss u'),
    digestLen: Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, 'abc').length
  })).setMimeType(ContentService.MimeType.JSON);
}`);
const env = Object.assign({}, process.env, { GAS_SHIM_SOURCE: src, GAS_SHIM_CACHE_DIR: path.join(dir, 'cache'), API_TOKEN: 'test-token', GAS_SHIM_LOCAL_API: 'http://127.0.0.1:9' });
const run = (params) => JSON.parse(execFileSync(process.execPath, ['scripts/cloud-vm/gas_shim.js'], { input: JSON.stringify({ params }), env }).toString('utf8'));

const first = run({ code: '083650', put: 'v1' });
assert.equal(first.echo, '083650');
assert.equal(first.cached, 'v1');
assert.equal(first.vmUrl, 'http://127.0.0.1:9');
assert.equal(first.hasToken, true);
assert.equal(first.day, '2026-12-08 03:30:05 2');
assert.equal(first.digestLen, 32);
assert.equal(run({}).cached, 'v1', '파일 캐시는 프로세스 사이에 유지된다');

// 실제 원본이 문법 오류 없이 적재되는지(doGet 존재) - 요청 없이 빈 codes → []
const realEnv = Object.assign({}, env, { GAS_SHIM_SOURCE: path.join('gas', 'ticker-proxy.gs') });
const empty = execFileSync(process.execPath, ['scripts/cloud-vm/gas_shim.js'], { input: JSON.stringify({ params: {} }), env: realEnv }).toString('utf8');
assert.equal(empty, '[]');
fs.rmSync(dir, { recursive: true, force: true });
console.log('gas shim runtime ok');
