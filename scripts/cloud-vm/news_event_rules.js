/* Rule-based event facts from a headline (+ optional provider summary).
 * Output is derived structure only — actor / action / direction / amounts / streak / topics —
 * never the text itself, so it can outlive the 21-day title evidence. Deterministic, offline,
 * no network. Unmatched text yields empty arrays (never a guessed event). */
'use strict';

const ACTORS = ['외국인', '기관', '개인', '연기금', '기타법인', '금융투자', '투신', '사모펀드',
  '한국은행', '한은', '연준', 'Fed', '연방준비제도', '정부', '중앙은행'];

// Order matters within a group (first match wins); different groups may each fire once per clause.
const VERBS = [
  { verb: 'net_sell', dir: -1, group: 'sell', re: /순매도|매도세|팔아치|던졌|팔았|처분/ },
  { verb: 'net_buy', dir: 1, group: 'buy', re: /순매수|매수세|사들|담았|쓸어 ?담/ },
  { verb: 'surge', dir: 1, group: 'up', re: /급등|치솟|폭등|신고가|최고가|사상 ?최고/ },
  { verb: 'plunge', dir: -1, group: 'down', re: /급락|폭락|신저가|곤두박/ },
  { verb: 'rise', dir: 1, group: 'up', re: /상승|올랐|오른|강세|반등|뛰었/ },
  { verb: 'fall', dir: -1, group: 'down', re: /하락|내렸|내린|약세|떨어|밀렸|부진/ },
  { verb: 'rate_hike', dir: 1, group: 'rate', re: /금리 ?인상|인상/ },
  { verb: 'rate_cut', dir: -1, group: 'rate', re: /금리 ?인하|인하/ },
  { verb: 'earn_up', dir: 1, group: 'earn', re: /호실적|어닝 ?서프라이즈|흑자 ?전환|사상 ?최대 ?(?:실적|영업이익|매출)/ },
  { verb: 'earn_down', dir: -1, group: 'earn', re: /어닝 ?쇼크|적자|실적 ?악화|영업손실/ },
  { verb: 'hold', dir: 0, group: 'hold', re: /동결|유지/ },
];

const TOPICS = {
  수급: /순매[수도]|매[수도]세|외국인|기관|연기금|개인/,
  실적: /실적|영업이익|매출|어닝|흑자|적자/,
  금리: /금리|국채|기준금리/,
  환율: /환율|원화|달러|엔화/,
  반도체: /반도체|HBM|메모리|파운드리/,
  AI: /\bAI\b|인공지능|엔비디아/,
  자사주: /자사주/,
  정책: /정부|정책|규제|관세|법안|세제/,
  유가: /유가|WTI|OPEC/,
  부동산: /부동산|아파트|집값/,
};

const AMOUNT = /(\d[\d,]*(?:\.\d+)?)\s*(?:(조|억|만)\s*(원|달러|위안|엔|유로)?|(원|달러|위안|엔|유로))/g;
const PERCENT = /(\d[\d,]*(?:\.\d+)?)\s*%/g;
const STREAK = /(\d+)\s*(거래일|영업일|일|주|개월)\s*(?:연속|째)/g;

function clauses(text) {
  return String(text || '').split(/[…·,;|]|\s-\s|\.\s|\?|"|“|”|'|‘|’/).map(s => s.trim()).filter(Boolean);
}

function extract(text) {
  const events = [], seen = new Set();
  // A headline naming exactly one market actor attributes actor-less clauses to it ("…던졌다…외국인 언제").
  const named = ACTORS.filter(a => String(text || '').includes(a));
  const soleActor = named.length === 1 ? named[0] : '';
  for (const clause of clauses(text)) {
    const own = ACTORS.find(a => clause.includes(a)) || '';
    const fired = new Set();
    for (const rule of VERBS) {
      if (fired.has(rule.group) || !rule.re.test(clause)) continue;
      fired.add(rule.group);
      // Actors are attributed only for acts an actor performs (trading, rate decisions). A price or earnings
      // move belongs to its own subject (the asset words), so it never inherits a named actor.
      const acts = rule.group === 'sell' || rule.group === 'buy' || rule.group === 'rate' || rule.group === 'hold';
      const actor = !acts ? '' : own || (rule.group === 'sell' || rule.group === 'buy' ? soleActor : '');
      const key = actor + '|' + rule.verb;
      if (seen.has(key)) continue;
      seen.add(key);
      events.push({ actor, verb: rule.verb, dir: rule.dir });
    }
  }
  const joined = String(text || '');
  const amounts = [];
  for (const m of joined.matchAll(AMOUNT)) amounts.push(m[1].replace(/,/g, '') + (m[2] || '') + (m[3] || m[4] || ''));
  const percents = [];
  for (const m of joined.matchAll(PERCENT)) percents.push(m[1].replace(/,/g, '') + '%');
  const streak = [];
  for (const m of joined.matchAll(STREAK)) streak.push({ n: Number(m[1]), unit: m[2] });
  const topics = Object.keys(TOPICS).filter(k => TOPICS[k].test(joined));
  return {
    events: events.slice(0, 6),
    amounts: [...new Set(amounts)].slice(0, 4),
    percents: [...new Set(percents)].slice(0, 4),
    streak: streak.slice(0, 2),
    topics,
  };
}

module.exports = { extract };
