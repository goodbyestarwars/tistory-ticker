'use strict';
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const { checkLine, run } = require('../scripts/check_css_style.js');

const ids = (line) => checkLine(line).map((r) => r.id).sort();

assert.deepStrictEqual(ids('  color: #d92b1c;'), ['color']);
assert.deepStrictEqual(ids('.a { background: rgba(0,0,0,.2); }'), ['color']);
assert.deepStrictEqual(ids('  color: var(--num-up, #c8372d);'), []);
assert.deepStrictEqual(ids('  --num-up: #C8372D;'), []);
assert.deepStrictEqual(ids('#add .x { color: var(--text-main); }'), []);
assert.deepStrictEqual(ids('a:hover { color: inherit; }'), []);
assert.deepStrictEqual(ids('  font-family: Arial, sans-serif;'), ['font']);
assert.deepStrictEqual(ids('  font-family: var(--font-ui);'), []);
assert.deepStrictEqual(ids('  font: 500 12px/1.5 Arial;'), ['font']);
assert.deepStrictEqual(ids('  font: 500 13px/1.5 var(--font-ui, sans-serif);'), []);
assert.deepStrictEqual(ids('  font: inherit;'), []);
assert.deepStrictEqual(ids('  box-shadow: none !important;'), ['important']);
assert.deepStrictEqual(ids('  box-shadow: 0 1px 2px var(--rule);'), ['shadow']);
assert.deepStrictEqual(ids('  border-left: 4px solid var(--accent-dark);'), ['left-bar']);
assert.deepStrictEqual(ids('  border-left: 1px solid var(--rule);'), []);
assert.deepStrictEqual(ids('  /* 예전 색 #fff */'), []);

// 기존 위반은 두고, 새로 추가한 줄과 새 파일만 잡는다.
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'css-check-'));
const git = (...a) => execFileSync('git', a, { cwd: dir, stdio: 'pipe' });
git('init', '-q');
fs.writeFileSync(path.join(dir, 'a.css'), '.a { color: #000; }\n');
git('add', '.');
git('-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', 'base');
assert.deepStrictEqual(run(dir), []);
fs.appendFileSync(path.join(dir, 'a.css'), '.b { color: #111; }\n');
fs.writeFileSync(path.join(dir, 'b.css'), '.c { box-shadow: 0 0 1px var(--rule); }\n');
const found = run(dir);
assert.strictEqual(found.length, 2);
assert.ok(found[0].startsWith('a.css:2 [color]'));
assert.ok(found[1].startsWith('b.css:1 [shadow]'));
fs.rmSync(dir, { recursive: true, force: true });
console.log('CSS style check tests passed');
