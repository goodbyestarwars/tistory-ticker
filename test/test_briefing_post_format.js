/* 마켓 브리핑 글 본문 형식 통일(2026-11-29): skin-main.js styleBriefingPost 계약 회귀 검사.
   DOM 라이브러리가 없어 소스 계약과 판정 정규식을 직접 확인한다. 실제 43개 글 렌더링은 브라우저 하네스로 확인했다. */
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const js = fs.readFileSync(path.join(__dirname, '../js/skin-main.js'), 'utf8');
const css = fs.readFileSync(path.join(__dirname, '../css/briefing-post.css'), 'utf8');
const a = js.indexOf('  (function styleBriefingPost() {');
const fn = js.slice(a, js.indexOf('  })();', a));
assert(a > 0, 'styleBriefingPost 존재');

// 카테고리 확인·원본 보존·중복 적용 방지
assert(fn.includes("!== '마켓 브리핑') return;") && fn.includes("contains('nine-briefing-post')) return;"));
// 글자 모양: 글꼴·자간·장평을 지우고 작은 글은 공통 주석
assert(fn.includes("['font-family', 'letter-spacing', 'font-stretch', 'word-spacing', 'transform']"));
assert(fn.includes("classList.add('nbp-note')"));
// 제목: 칸 하나짜리 표 → 제목 띠, 안에 h2가 있으면 표 상자만 걷어 냄
assert(fn.includes("classList.add('nbp-heading')") && fn.includes("classList.add('nbp-heading-wrap')"));
// 표: 머리줄·행 이름·짧은 칸
['nbp-head', 'nbp-strong', 'nbp-nowrap', 'nbp-box', 'nbp-hr', 'nbp-sources', 'nbp-sources-title', 'nbp-subhead', 'nbp-basis']
  .forEach(c => { assert(fn.includes("'" + c + "'") || fn.includes(c), c + ' 클래스 부여'); assert(css.includes('.' + c), c + ' 스타일'); });
// 상승/하락 색 글자 보존: 무채색(검정~회색)만 지운다
assert(fn.includes('Math.max(r, g, b) - Math.min(r, g, b) <= 12'));
// 출처 이름표 판정
const SRC = new Function('return ' + /var SRC = (\/.*\/i);/.exec(fn)[1])();
['출처', '참고자료 (뉴스 원문)', '참고 기사', '참고: CNBC', '자료 출처', '자료·출처', '자료 및 근거', '8. 참고자료 (뉴스 원문)', '참고 출처', '참고자료 · 원문 기사', 'Sources']
  .forEach(s => assert(SRC.test(s), '출처로 인식: ' + s));
assert(!SRC.test('참고로 말하면'));      // '참고' 뒤에 한글이 붙으면 이름표가 아니다
assert(!SRC.test('출처가 불분명한 소문'));
// 소제목 판정: 번호/Q로 시작하는 굵은 한 줄만
const SUB = new Function('return ' + /!(\/\^\(\\d\{1,2\}.*?\/)\.test\(s\)/.exec(fn)[1])();
['1. 지수 마감', 'Q3. 금리는 왜', '② 이익 추정과 밸류에이션'].forEach(s => assert(SUB.test(s), '소제목: ' + s));
['한 줄 요약', '2026년 11월 3일 미국'].forEach(s => assert(!SUB.test(s), '소제목 아님: ' + s));
// 출처 블록은 링크 없는 본문·면책 문구에서 멈춘다
assert(fn.includes("if (bj.tagName === 'HR' || !(linked || subLabel) || DISCLAIMER.test(text(bj))) break;"));
// 글 안의 <style>·스크립트·붙여 넣은 문서 머리 태그는 본문 뿌리 계산에서 뺀다
assert(fn.includes('SCRIPT|STYLE|LINK|NOSCRIPT|META|TITLE|BASE'));
// CSS: 낱말 단위 줄바꿈, 제목 띠·출처 제목 글꼴 예외
assert(css.includes('word-break: keep-all') && css.includes('@layer np.np'));
assert(js.includes('css/briefing-post.css?v=20261210-dup-title'));
assert(css.includes('.post-single:has(.contents_style.nine-briefing-post) { max-width: 1000px; margin-left: auto; margin-right: auto'));
// 질문 목록: Q로 시작하는 줄 2개 이상만, 번호만 감싸고 글자는 그대로
assert(fn.includes("el.classList.add('nbp-qlist')") && fn.includes("num.className = 'nbp-qnum'") && fn.includes('qs.length !== items.length'));
assert(fn.includes('var lifted = ') && fn.includes("'box-shadow', 'transform', 'rotate'"));
assert(css.includes('.nbp-qlist') && css.includes('.nbp-qnum') && css.includes(':is(h2, h3) *'));
// 글 끝 작성기준 줄(2026-12-10 첨부 2번 모양)
assert(js.includes("'nbp-basis-end'") && css.includes('.nbp-basis-end'));
assert(js.includes("'nbp-dup-title'") && css.includes('.nbp-dup-title'));
console.log('briefing post format tests passed');
