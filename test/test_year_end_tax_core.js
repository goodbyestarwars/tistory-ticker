/* 연말정산 계산 부품을 조문으로 손계산한 값과 대조한다. 실행: node test/test_year_end_tax_core.js */
'use strict';
const assert = require('assert/strict');
const test = require('node:test');
const C = require('../js/year-end-tax-core.js');
const M = 10000;
const near = (a, b, tol = 1) => assert.ok(Math.abs(a - b) <= tol, `${a} != ${b}`);
const base = { gross: 5000 * M, credit: 1500 * M, debit: 300 * M, market: 100 * M, insurance: 80 * M };

test('근로소득공제와 세율표', () => {
  near(C.earnedDeduction(5000 * M), 1225 * M);
  near(C.earnedDeduction(40000 * M), 2000 * M);
  near(C.progressive(3000 * M), 324 * M);
  near(C.progressive(8800 * M), 1536 * M);
});
test('근로소득세액공제 한도', () => {
  near(C.workCredit(3000 * M, 300 * M), 74 * M);
  near(C.workCredit(5000 * M, 320 * M), 66 * M);
  near(C.workCredit(7000 * M + 20 * M, 700 * M), 56 * M);
  near(C.workCredit(20000 * M, 3000 * M), 20 * M);
});
test('카드: 문턱은 신용카드부터 채우고 한도를 넘으면 시장·교통만 더 얹는다', () => {
  near(C.cardDeduction(5000 * M, 0, base).amount, (250 * .15 + 300 * .3 + 100 * .4) * M);
  assert.equal(C.cardDeduction(5000 * M, 0, { credit: 1250 * M }).amount, 0);
  near(C.cardDeduction(4000 * M, 0, { debit: 1500 * M }).amount, 150 * M);
  near(C.cardDeduction(4000 * M, 1, { credit: 6000 * M }).amount, 350 * M);
  near(C.cardDeduction(4000 * M, 0, { credit: 6000 * M, market: 1000 * M }).amount, 600 * M);
  near(C.cardDeduction(8000 * M, 2, { credit: 9000 * M, market: 100 * M }).amount, 340 * M);
});
test('고향사랑·정치자금: 지방소득세까지 더한 환급', () => {
  near(C.saving(base, { hometown: 10 * M }), 10 * M);
  near(C.saving(base, { hometown: 20 * M }), 14.4 * M);
  near(C.saving(base, { hometown: 100 * M }), 27.6 * M);
  near(C.saving(base, { politics: 10 * M }), 10 * M);
});
test('연금 한도와 소득별 공제율', () => {
  near(C.saving(base, { saving: 900 * M }), 99 * M);
  near(C.saving(base, { saving: 600 * M, irp: 600 * M }), 148.5 * M);
  near(C.saving(Object.assign({}, base, { gross: 6000 * M }), { irp: 900 * M }), 118.8 * M);
});
test('월세·의료비', () => {
  near(C.saving(base, { rent: 600 * M }), 112.2 * M);
  near(C.saving(base, { medicalFamily: 150 * M }), 0);
  near(C.saving(base, { medicalFamily: 170 * M }), 3.3 * M);
  near(C.saving(base, { medicalFamily: 1000 * M }), 115.5 * M);
  near(C.saving(base, { medicalSelf: 1000 * M }), 140.25 * M);
  assert.equal(C.saving(Object.assign({}, base, { gross: 8500 * M }), { rent: 600 * M }), 0);
});
test('연봉 5,000만 원 전체 계산을 손으로 푼 값과 맞춘다', () => {
  // 5000-1225=3775, -150 -237.5(연금) -203.36915(건강·요양) -45(고용) -167.5(카드) = 2971.63085만
  const r = C.calculate(base);
  near(r.base, 2971.63085 * M);
  near(r.tax, (84 + 1571.63085 * .15) * M);
  near(r.decided, r.tax - 66 * M - 9.6 * M);
  near(r.total, r.decided * 1.1);
});
test('낼 세금이 0원이면 무엇을 더 해도 돌아오지 않는다', () => {
  const p = { gross: 1300 * M };
  assert.equal(C.calculate(p).total, 0);
  assert.equal(C.saving(p, { irp: 900 * M }), 0);
  const a = C.advise(p);
  assert.equal(a.find((x) => x.key === 'annuity').kind, 'none');
  assert.equal(a.find((x) => x.key === 'hometown').kind, 'cost');
});
test('조언: 20만 원 고향사랑은 이득, 일반 기부와 카드는 지출이 더 크다', () => {
  const by = Object.fromEntries(C.advise(base).map((x) => [x.key, x]));
  assert.equal(by.hometown.kind, 'gain');
  near(by.hometown.net, 0.4 * M);
  assert.equal(by.donation.kind, 'cost');
  near(by.donation.saved, 16.5 * M);
  near(by.card.debit, 4.95 * M);
  assert.equal(by.annuity.useful, 900 * M);
});
test('세금이 적으면 연금은 도움이 되는 금액까지만 권한다', () => {
  const p = { gross: 2800 * M }, u = C.advise(p).find((x) => x.key === 'annuity');
  const total = C.calculate(p).total;
  assert.ok(u.useful > 0 && u.useful < 900 * M);
  near(u.saved, total);
});
test('미리 떼는 세금 어림은 공식 표(월급 350만 원·1인 127,220원)와 1% 안쪽', () => {
  near(C.estimateWithheld(351 * 12 * M, {}) / 12, 127220, 1272);
});
test('중소기업 청년 감면은 200만 원을 넘지 않는다', () => {
  const r = C.calculate(Object.assign({}, base, { sme: 0.9 }));
  near(r.relief, 200 * M);
});
