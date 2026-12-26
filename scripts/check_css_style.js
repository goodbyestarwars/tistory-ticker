'use strict';
// UI 가이드 "현재 규칙" 중 기계로 판정할 수 있는 항목을 "새로 추가한 CSS 줄"에만 검사한다.
// 사용: node scripts/check_css_style.js [--hook] [base]   (base 기본값 HEAD)
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const SKIP = [/^css\/fonts\.css$/, /(^|\/)vendor\//, /\.min\.css$/];
const RULES = [
  { id: 'color', msg: '색을 직접 적지 말고 토큰(var(--...))을 쓰세요',
    test: (v) => /(#[0-9a-fA-F]{3,8}\b|\b(rgb|rgba|hsl|hsla)\()/.test(v.replace(/var\([^()]*\)/g, '').replace(/url\([^)]*\)/g, '')) },
  { id: 'font', msg: '글꼴 이름 대신 var(--font-ui) 또는 var(--font-serif)를 쓰세요',
    test: (v, p) => (p === 'font-family' && !/^\s*(var\(|inherit|initial|unset)/.test(v))
      || (p === 'font' && !/var\(|^\s*(inherit|initial|unset)\b/.test(v)) },
  { id: 'shadow', msg: '그림자는 쓰지 않습니다 (면 색 + 1px 테두리, 포커스는 outline)',
    test: (v, p) => /^(-webkit-)?box-shadow$/.test(p) && !/^\s*(none|inherit|initial|unset)\b/.test(v) },
  { id: 'important', msg: '!important는 전역 디자인 규칙에만 허용됩니다',
    test: (v) => /!\s*important/.test(v) },
  { id: 'underline', msg: '밑줄은 절대 쓰지 않습니다',
    test: (v, p) => /^(-webkit-)?text-decoration(-line)?$/.test(p) && /\bunderline\b/.test(v) },
  { id: 'left-bar', msg: '카드 왼쪽의 굵은 색 띠는 쓰지 않습니다',
    test: (v, p) => p === 'border-left' && /^\s*([2-9]|\d{2,})px\s+solid/.test(v) },
];

// 한 줄에서 선언만 뽑는다. 토큰 정의(--name: 값)는 색 원본이므로 검사하지 않는다.
function checkLine(line) {
  const code = line.replace(/\/\*.*?\*\//g, '').replace(/\/\*.*$/, '');
  if (/^\s*\*/.test(code)) return [];
  const found = new Set();
  const re = /(?:^|[;{])\s*([-a-zA-Z]+)\s*:\s*([^;{}]+)(?=[;}]|$)/g;
  let m;
  while ((m = re.exec(code))) {
    const prop = m[1].toLowerCase();
    if (prop.startsWith('--')) continue;
    for (const r of RULES) if (r.test(m[2], prop)) found.add(r);
    re.lastIndex = m.index + m[0].length;
  }
  return [...found];
}

function git(args, cwd) {
  return execFileSync('git', args, { cwd, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
}

// CSS가 아닌 파일(js·html)에 섞인 밑줄. 검사 도구와 테스트 코드는 제외한다.
const UNDERLINE_CODE = /text-decoration(-line)?\s*:\s*[^;"'}]*\bunderline\b|textDecoration(Line)?\s*=\s*['"`][^'"`]*underline|<u[\s>]/i;
const CODE_GLOBS = ['*.js', '*.html', ':(exclude)test', ':(exclude)scripts', ':(exclude)**/vendor/**', ':(exclude)*.min.js'];

function addedLines(cwd, base, globs = ['*.css']) {
  const out = [];
  let file = null;
  let no = 0;
  for (const l of git(['-c', 'core.quotepath=false', 'diff', '-U0', base, '--', ...globs], cwd).split('\n')) {
    if (l.startsWith('+++ ')) { file = l.startsWith('+++ b/') ? l.slice(6) : null; continue; }
    const h = /^@@ -\S+ \+(\d+)/.exec(l);
    if (h) { no = Number(h[1]); continue; }
    if (file && l.startsWith('+')) out.push({ file, no: no++, text: l.slice(1) });
  }
  // 아직 git에 올리지 않은 새 CSS 파일
  for (const f of git(['ls-files', '--others', '--exclude-standard', '--', ...globs], cwd).split('\n').filter(Boolean)) {
    fs.readFileSync(path.join(cwd, f), 'utf8').split('\n').forEach((text, i) => out.push({ file: f, no: i + 1, text }));
  }
  return out.filter((x) => !SKIP.some((s) => s.test(x.file)));
}

function run(cwd, base = 'HEAD') {
  const problems = [];
  for (const x of addedLines(cwd, base)) {
    for (const r of checkLine(x.text)) problems.push(`${x.file}:${x.no} [${r.id}] ${r.msg}\n    ${x.text.trim().slice(0, 160)}`);
  }
  for (const x of addedLines(cwd, base, CODE_GLOBS)) {
    if (UNDERLINE_CODE.test(x.text)) problems.push(`${x.file}:${x.no} [underline] 밑줄은 절대 쓰지 않습니다\n    ${x.text.trim().slice(0, 160)}`);
  }
  return problems;
}

module.exports = { checkLine, run };

if (require.main === module) {
  const args = process.argv.slice(2);
  const hook = args.includes('--hook');
  const problems = run(path.resolve(__dirname, '..'), args.find((a) => a !== '--hook') || 'HEAD');
  if (!problems.length) {
    if (!hook) console.log('CSS 스타일 검사 통과');
    process.exit(0);
  }
  console.error(`CSS 스타일 검사: ${problems.length}건 (기준 docs/UI_GUIDE.md "현재 규칙")\n${problems.join('\n')}\n전역 디자인처럼 의도한 예외라면 고치지 말고 이유를 사용자에게 알리세요.`);
  process.exit(hook ? 2 : 1);
}
