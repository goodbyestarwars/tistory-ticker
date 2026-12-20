'use strict';
const assert = require('assert');
const { extract } = require('../scripts/cloud-vm/news_event_rules.js');

// 제목 하나로 주체·방향·규모를 복원한다(문장은 저장하지 않음).
let r = extract('삼전·하이닉스 8조 넘게 던졌다…외국인 언제 돌아올까');
assert.deepStrictEqual(r.events, [{ actor: '외국인', verb: 'net_sell', dir: -1 }]);
assert.deepStrictEqual(r.amounts, ['8조']);
assert(r.topics.includes('수급'));

// 요약 문장: 연속일·금액·등락률·주체.
r = extract('외국인 11거래일 연속 12조 원 넘게 팔아치운 가운데 코스피 3.47% 하락');
assert.deepStrictEqual(r.streak, [{ n: 11, unit: '거래일' }]);
assert.deepStrictEqual(r.amounts, ['12조원']);
assert.deepStrictEqual(r.percents, ['3.47%']);
assert(r.events.some(e => e.actor === '외국인' && e.verb === 'net_sell'));

// 가격 움직임은 같은 문장의 다른 주체(연준)를 물려받지 않는다.
r = extract('연준 금리 인하 시사에 나스닥 급등');
assert(r.events.find(e => e.verb === 'surge').actor === '');
assert(r.events.find(e => e.verb === 'rate_cut').actor === '연준');

// 동결은 방향 0, 모르는 문장은 빈 결과(추측 금지).
assert.strictEqual(extract('한국은행 기준금리 동결').events[0].dir, 0);
assert.deepStrictEqual(extract('오늘의 날씨는 맑겠습니다').events, []);
console.log('PASS news event rules');
