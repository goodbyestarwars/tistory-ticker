/* 연말정산 계산 부품 (화면 없음, 서버 전송 없음).
   화면은 js/year-end-tax.js, 페이지는 learn/year-end-tax.html, 손계산 대조는 test/test_year_end_tax_core.js.
   - 해마다 바뀌는 값은 모두 RULES 한 곳에 둔다. 다음 해에는 이 표와 페이지 문구만 바꾼다.
   - 근거(2026-12-26 법제처 현행 조문 대조): 소득세법 47·50·51·52·55·59·59의2·59의3·59의4·61조,
     조세특례제한법 30·58·76·87·92·95의2·126의2조, 소득세법 시행령 별표 2(2026.2.27 개정).
     자녀세액공제는 법 본문이 13세 이상이지만 2026년 귀속은 9세 이상(국세청 2026.12.16 안내).
   - 모든 금액은 원 단위. 국민연금 등 보험료는 연봉으로 어림한 값이다. */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.YearEndTaxCore = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  var M = 10000;

  var RULES = {
    year: 2026,
    deadline: '2026-12-31T23:59:59+09:00',
    pension: { rate: 0.0475, caps: [[6, 637 * M], [6, 659 * M]] },
    health: 0.03595, care: 0.1314, employ: 0.009,
    /* [이 금액 초과, 그 구간까지의 누적액, 초과분 비율] */
    earned: [[0, 0, 0.7], [500 * M, 350 * M, 0.4], [1500 * M, 750 * M, 0.15], [4500 * M, 1200 * M, 0.05], [10000 * M, 1475 * M, 0.02]],
    earnedMax: 2000 * M,
    brackets: [[0, 0, 0.06], [1400 * M, 84 * M, 0.15], [5000 * M, 624 * M, 0.24], [8800 * M, 1536 * M, 0.35],
      [15000 * M, 3706 * M, 0.38], [30000 * M, 9406 * M, 0.40], [50000 * M, 17406 * M, 0.42], [100000 * M, 38406 * M, 0.45]],
    person: 150 * M, senior: 100 * M, disabled: 200 * M, singleParent: 100 * M,
    child: [25 * M, 55 * M, 40 * M], birth: [0, 30 * M, 50 * M, 70 * M], marriage: 50 * M,
    card: { floor: 0.25, high: 7000 * M, credit: 0.15, debit: 0.30, culture: 0.30, market: 0.40,
      base: { low: [300 * M, 350 * M, 400 * M], high: [250 * M, 275 * M, 300 * M] }, extra: { low: 300 * M, high: 200 * M } },
    subscription: { salary: 7000 * M, max: 300 * M, rate: 0.4 }, jeonse: { rate: 0.4, cap: 400 * M },
    mortgageCaps: [800 * M, 1800 * M, 2000 * M, 600 * M],
    annuity: { salary: 5500 * M, low: 0.15, high: 0.12, saving: 600 * M, total: 900 * M },
    insurance: { cap: 100 * M, rate: 0.12 },
    medical: { floor: 0.03, cap: 700 * M, rate: 0.15 },
    education: { rate: 0.15, child: 300 * M, univ: 900 * M },
    rent: { salary: 8000 * M, lowSalary: 5500 * M, low: 0.17, high: 0.15, cap: 1000 * M },
    donation: { step: 1000 * M, low: 0.15, high: 0.30, general: 0.30, church: 0.10, churchOther: 0.20 },
    hometown: { first: 10 * M, second: 20 * M, mid: 0.40, rest: 0.15, max: 2000 * M, gift: 0.30 },
    politics: { first: 10 * M, step: 3000 * M, low: 0.15, high: 0.25 },
    sme: { cap: 200 * M }, standard: 13 * M, local: 0.1
  };

  function step(table, x) {
    var row = table[0];
    for (var i = 0; i < table.length; i++) if (x > table[i][0]) row = table[i];
    return row[1] + (x - row[0]) * row[2];
  }
  function n(v) { v = Number(v); return isFinite(v) && v > 0 ? v : 0; }

  function earnedDeduction(gross) { return Math.min(gross, RULES.earnedMax, step(RULES.earned, gross)); }
  function progressive(base) { return base > 0 ? step(RULES.brackets, base) : 0; }

  function socialInsurance(gross) {
    var month = gross / 12, pension = 0;
    RULES.pension.caps.forEach(function (c) { pension += c[0] * Math.min(month, c[1]) * RULES.pension.rate; });
    var health = gross * RULES.health;
    return { pension: pension, health: health * (1 + RULES.care), employ: gross * RULES.employ };
  }

  function workCredit(gross, tax) {
    var credit = tax <= 130 * M ? tax * 0.55 : 71.5 * M + (tax - 130 * M) * 0.3;
    var cap;
    if (gross <= 3300 * M) cap = 74 * M;
    else if (gross <= 7000 * M) cap = Math.max(66 * M, 74 * M - (gross - 3300 * M) * 0.008);
    else if (gross <= 12000 * M) cap = Math.max(50 * M, 66 * M - (gross - 7000 * M) / 2);
    else cap = Math.max(20 * M, 50 * M - (gross - 12000 * M) / 2);
    return Math.min(credit, cap);
  }

  /* 조세특례제한법 126조의2: 25% 문턱은 공제율이 낮은 신용카드부터 채운다. */
  function cardDeduction(gross, children, use) {
    var c = RULES.card, high = gross > c.high, key = high ? 'high' : 'low';
    var market = n(use.market), culture = high ? 0 : n(use.culture);
    var debit = n(use.debit), credit = n(use.credit) + (high ? n(use.culture) : 0);
    var floor = gross * c.floor, total = market + culture + debit + credit;
    var limit = c.base[key][Math.min(children, 2)];
    var out = { floor: floor, total: total, limit: limit, amount: 0, full: false };
    if (total <= floor) return out;
    var mid = debit + culture, cut;
    if (floor <= credit) cut = floor * c.credit;
    else if (floor <= credit + mid) cut = credit * c.credit + (floor - credit) * c.debit;
    else cut = credit * c.credit + mid * c.debit + (floor - credit - mid) * c.market;
    var special = market * c.market + culture * c.culture;
    var raw = special + debit * c.debit + credit * c.credit - cut;
    out.amount = Math.min(raw, limit);
    if (raw > limit) out.amount += Math.min(raw - limit, Math.min(special, c.extra[key]));
    out.full = raw > out.amount;
    return out;
  }

  function donationCredit(income, d) {
    var r = RULES.donation, church = n(d.church), other = n(d.donation);
    var cap = church > 0 ? income * r.church + Math.min(income * r.churchOther, other) : income * r.general;
    var base = Math.min(church + other, cap);
    return Math.min(base, r.step) * r.low + Math.max(0, base - r.step) * r.high;
  }
  /* 국세분만. 지방소득세 10%는 결정세액에서 한꺼번에 붙인다. */
  function hometownCredit(x) {
    var r = RULES.hometown; x = Math.min(n(x), r.max);
    return Math.min(x, r.first) / 1.1 + Math.max(0, Math.min(x, r.second) - r.first) * r.mid + Math.max(0, x - r.second) * r.rest;
  }
  function politicsCredit(x) {
    var r = RULES.politics; x = n(x);
    var over = Math.max(0, x - r.first);
    return Math.min(x, r.first) / 1.1 + Math.min(over, r.step) * r.low + Math.max(0, over - r.step) * r.high;
  }

  function familySize(p) { return 1 + (p.spouse ? 1 : 0) + n(p.parents) + n(p.children); }

  /* 매달 떼는 세금 어림(시행령 별표 2의 계산식). 월급명세서 합계를 모를 때만 쓴다. */
  function estimateWithheld(gross, p) {
    var size = familySize(p || {}), g = gross, special;
    var over = Math.max(0, g - 3000 * M) * 0.05;
    var tier = g <= 4500 * M ? 0 : g <= 7000 * M ? 1 : 2;
    if (size === 1) special = 310 * M + g * [0.04, 0.015, 0.005][tier];
    else if (size === 2) special = 360 * M + g * [0.04, 0.02, 0.01][tier];
    else special = 500 * M + g * [0.07, 0.05, 0.03][tier] + Math.max(0, g - 4000 * M) * 0.04;
    if (tier === 0) special -= over;
    /* 공식 표는 연금보험료를 4.5%로 반영한 값과 맞는다(월급 350만 원·1인 127,220원 줄과 대조, 차이 약 600원). */
    var base = g - earnedDeduction(g) - size * RULES.person - socialInsurance(g).pension * 0.045 / RULES.pension.rate - special;
    var tax = progressive(base);
    var kids = n(p && p.olderChildren);
    var kidCut = kids ? (kids === 1 ? 25 : 55 + (kids - 2) * 40) * M : 0;
    var year = Math.max(0, tax - workCredit(g, tax) - kidCut);
    /* 감면을 이미 신청한 사람은 매달 떼는 세금도 그만큼 적다. */
    return p && p.sme ? year - Math.min(RULES.sme.cap, year * n(p.sme)) : year;
  }

  function settle(p, itemized) {
    var gross = n(p.gross), R = RULES;
    var income = gross - earnedDeduction(gross), ins = socialInsurance(gross);
    var children = n(p.children);
    var personal = familySize(p) * R.person + n(p.seniors) * R.senior + n(p.disabled) * R.disabled + (p.singleParent && !p.spouse ? R.singleParent : 0);
    var card = cardDeduction(gross, children, p);
    var subscription = gross <= R.subscription.salary ? Math.min(n(p.subscription), R.subscription.max) * R.subscription.rate : 0;
    var housing = subscription, insurance = 0;
    if (itemized) {
      insurance = ins.health + ins.employ;
      housing = Math.min(R.jeonse.cap, subscription + n(p.jeonse) * R.jeonse.rate);
      if (n(p.mortgage)) {
        housing = Math.min(Math.max(housing, R.mortgageCaps[n(p.mortgageType)]), housing + n(p.mortgage));
      }
    }
    var base = Math.max(0, income - personal - ins.pension - insurance - housing - card.amount);
    var tax = progressive(base);
    var relief = p.sme ? Math.min(R.sme.cap, tax * n(p.sme)) : 0;
    var work = workCredit(gross, tax) * (tax > 0 ? 1 - relief / tax : 1);
    var older = n(p.olderChildren);
    var child = older ? (older === 1 ? R.child[0] : R.child[1] + (older - 2) * R.child[2]) : 0;
    var family = child + (R.birth[n(p.birth)] || 0) + (p.married ? R.marriage : 0);
    var a = R.annuity, annuityBase = Math.min(a.total, Math.min(n(p.saving), a.saving) + n(p.irp));
    var annuity = annuityBase * (gross <= a.salary ? a.low : a.high);
    var gifts = hometownCredit(p.hometown) + politicsCredit(p.politics);
    var parts = { family: family, annuity: annuity, gifts: gifts };
    if (itemized) {
      var m = R.medical, floor = gross * m.floor;
      var general = n(p.medicalFamily) - floor;
      parts.medical = (general >= 0 ? Math.min(general, m.cap) + n(p.medicalSelf) : Math.max(0, n(p.medicalSelf) + general)) * m.rate;
      parts.insurance = Math.min(n(p.insurance), R.insurance.cap) * R.insurance.rate;
      parts.education = (Math.min(n(p.eduChild), R.education.child * children) + n(p.eduUniv) + n(p.eduSelf)) * R.education.rate;
      parts.rent = gross <= R.rent.salary ? Math.min(n(p.rent), R.rent.cap) * (gross <= R.rent.lowSalary ? R.rent.low : R.rent.high) : 0;
      parts.donation = donationCredit(income, p);
    } else parts.standard = R.standard;
    var credits = 0;
    Object.keys(parts).forEach(function (k) { credits += parts[k]; });
    var left = Math.max(0, tax - relief - work - credits);
    return { itemized: itemized, gross: gross, income: income, personal: personal, social: ins, card: card, housing: housing,
      base: base, tax: tax, relief: relief, work: work, parts: parts, credits: credits, decided: left,
      wasted: Math.max(0, relief + work + credits - tax), total: left * (1 + R.local) };
  }

  /* 항목별 공제와 표준세액공제(13만 원) 중 세금이 적은 쪽을 고른다. */
  function calculate(p) {
    var full = settle(p, true), simple = settle(p, false);
    var best = simple.decided < full.decided ? simple : full;
    var known = p.withheld !== '' && p.withheld != null && isFinite(Number(p.withheld));
    var paid = known ? Math.max(0, Number(p.withheld)) : estimateWithheld(n(p.gross), p);
    best.paid = paid * (1 + RULES.local);
    best.paidKnown = known;
    best.refund = best.paid - best.total;
    return best;
  }

  /* 지금 상태에서 patch만큼 더하면 세금이 얼마나 줄어드는가(지방소득세 포함). */
  function saving(p, patch) {
    var next = {};
    Object.keys(p).forEach(function (k) { next[k] = p[k]; });
    Object.keys(patch).forEach(function (k) {
      next[k] = typeof patch[k] === 'number' ? n(p[k]) + patch[k] : patch[k];
    });
    return Math.max(0, calculate(p).total - calculate(next).total);
  }

  /* 더 넣어도 세금이 줄지 않는 지점: max 안에서 unit 단위로 마지막으로 도움이 되는 금액. */
  function usefulUpTo(p, key, max, unit) {
    var best = 0, last = 0;
    for (var x = unit; x <= max + 0.5; x += unit) {
      var patch = {}; patch[key] = x;
      var s = saving(p, patch);
      if (s > last + 1) { best = x; last = s; }
    }
    return { amount: best, saved: last };
  }

  /* 더 쓰거나 더 넣을 때의 손익. net = 돌아오는 세금 + 답례품 - 나간 돈(저축은 내 돈으로 남으므로 net을 쓰지 않는다). */
  function advise(p) {
    var out = [], a = RULES.annuity, gross = n(p.gross), low = gross <= a.salary;
    function give(key, max, total) {
      var had = n(p[key]), room = Math.max(0, max - had);
      if (!room) { out.push({ key: key, kind: 'done', room: 0 }); return; }
      var patch = {}; patch[key] = room;
      var saved = saving(p, patch), gift = key === 'hometown' ? room * RULES.hometown.gift : 0;
      out.push({ key: key, kind: saved + gift >= room - 1 ? 'gain' : 'cost', room: room, saved: saved, gift: gift, net: saved + gift - room, target: total });
    }
    give('hometown', RULES.hometown.second, RULES.hometown.second);
    give('politics', RULES.politics.first, RULES.politics.first);

    var savingRoom = Math.max(0, a.saving - n(p.saving));
    var room = Math.max(0, a.total - Math.min(n(p.saving), a.saving) - n(p.irp));
    if (room > 0) {
      var u = usefulUpTo(p, 'irp', room, Math.min(10 * M, room));
      out.push({ key: 'annuity', kind: u.amount ? 'lock' : 'none', room: room, savingRoom: Math.min(savingRoom, room), useful: u.amount, saved: u.saved, rate: (low ? a.low : a.high) * 1.1 });
    } else out.push({ key: 'annuity', kind: 'done', room: 0 });

    if (gross <= RULES.subscription.salary) {
      var sr = Math.max(0, RULES.subscription.max - n(p.subscription));
      if (sr) { var s = saving(p, { subscription: sr }); out.push({ key: 'subscription', kind: s > 0 ? 'lock' : 'none', room: sr, saved: s }); }
      else out.push({ key: 'subscription', kind: 'done', room: 0 });
    }

    var card = cardDeduction(gross, n(p.children), p), short = Math.max(0, card.floor - card.total);
    out.push({ key: 'card', kind: 'cost', short: short, full: card.full, floor: card.floor, total: card.total,
      debit: saving(p, { debit: short + 100 * M }), credit: saving(p, { credit: short + 100 * M }), spend: short + 100 * M });
    var ds = saving(p, { donation: 100 * M });
    out.push({ key: 'donation', kind: 'cost', room: 100 * M, saved: ds, net: ds - 100 * M });
    return out;
  }

  return { RULES: RULES, advise: advise, earnedDeduction: earnedDeduction, progressive: progressive, socialInsurance: socialInsurance,
    workCredit: workCredit, cardDeduction: cardDeduction, hometownCredit: hometownCredit, politicsCredit: politicsCredit,
    estimateWithheld: estimateWithheld, calculate: calculate, saving: saving, usefulUpTo: usefulUpTo };
});
