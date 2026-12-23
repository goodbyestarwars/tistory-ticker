const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
// 종목판 이름으로 뉴스에 종목을 붙일 때 글자 조각이 아니라 독립된 단어만 인정하는지 확인한다.
const read = file => fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
const cut = (text, from, to) => text.slice(text.indexOf(from), text.indexOf(to, text.indexOf(from)));
const matcher = read('js/news-stock-matcher.js'), news = read('js/home-economic-news.js');
const entry = (name, rate) => ({ name, rate });
const box = { state: { quoteMap: {} } };
vm.runInNewContext(cut(matcher, '  function mentionAt(', '  var stockMatchesCache') + cut(news, '  function quoteFor(', '  // The full existing listing')
  + ';global = { NineNewsStocks: { mentionAt } }; this.quoteFor = quoteFor;', box);
[['TE', -2.83], ['P', -8.3], ['Open', 5], ['한화', 1], ['LG전자', 2]].forEach(([name, rate]) => { box.state.quoteMap['name:' + name.toLowerCase()] = entry(name, rate); });
box.state.quoteMap['005930'] = entry('삼성전자', 1);
const hit = title => { const q = box.quoteFor({ title }); return q && q.name; };
assert.equal(hit('Golden State Warriors stake sold'), null);
assert.equal(hit('Trump signs farm bill into law'), null);
assert.equal(hit('US stocks open higher'), null);
assert.equal(hit('한화오션 수주'), null);
assert.equal(hit('TE shares slide after earnings'), 'TE');
assert.equal(hit('LG전자, 2분기 실적 발표'), 'LG전자');
assert.equal(box.quoteFor({ title: '무관', stockCode: '005930' }).name, '삼성전자');
console.log('PASS news quote fallback');
