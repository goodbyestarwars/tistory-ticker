/* Offline adapter: reuse the browser's company catalog, relevance filter and tokenizer.
 * stdin/stdout JSON only. No network, browser initialization or provider requests. */
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const root = path.resolve(__dirname, '../..');
const document = {readyState:'loading', addEventListener(){}};
const window = {document};
const context = vm.createContext({window,document,URL,URLSearchParams,Set,Map,Intl});
for (const file of ['data/krx_map.js','js/stock-search-panel.js','js/news-stock-matcher.js','js/news-keyword-cloud.js']) {
  vm.runInContext(fs.readFileSync(path.join(root,file),'utf8'),context,{filename:file,timeout:4000});
}
const { extract: extractEvents } = require('./news_event_rules.js');
const input = JSON.parse(fs.readFileSync(0,'utf8'));
const items = input.items.filter(row => row.market === 'crypto' || window.NineNewsStocks.isMarketRelevant(row));
const facts = [];
window.NineKeywordCloud.fromHeadlines(items, row => row.title_ko || row.title || '', value => {
  try { const url = new URL(value); return /^https?:$/.test(url.protocol) ? url.href : ''; } catch (_) { return ''; }
}, window.NineNewsStocks, {onArticle:(item,article,words) => {
  // Structured events come from the headline plus the provider's own short summary when present; neither is stored here.
  const events = extractEvents(article.title + ' ' + String(item.description || item.summary || ''));
  facts.push({market:item.market,date:article.date,title:article.title,url:article.url,words,events,
    official:item.official === true || item.sourceStatus === 'official-release' ||
      ['한국은행 통화정책','한국은행 경제통계','Federal Reserve'].includes(item.source)});
}});
process.stdout.write(JSON.stringify(facts));
