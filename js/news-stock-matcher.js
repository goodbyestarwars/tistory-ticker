/* Shared listed-company matcher for public/home news. Reuses KRX_MAP and StockSearchPanel;
 * title-based only, no price/news fetch or theme-stock speculation. */
(function (global) {
  'use strict';
  if (global.NineNewsStocks) return;
  var doc = global.document;
  /* 뉴스 제목에 직접 등장한 상장사만 표시한다. '테마 연관주' 추측이나 시세 조회는 하지 않는다. */
  var stockCatalog = null, stockCatalogMap = null, stockCatalogPanel = null;
  // Keep verified people in one place, shared by company matching and keyword grouping.
  var VERIFIED_PEOPLE = [
    {name:'젠슨 황', market:'us', code:'NVDA', terms:['젠슨 황', '젠슨황', 'Jensen Huang']}
  ];
  var STOCK_MAP_URL = ((typeof NineAsset !== 'undefined' && NineAsset.base) || 'https://goodbyestarwars.github.io/tistory-ticker/') + 'data/krx_map.js';

  function loadCatalog(url, name, attribute, timeout) {
    if (global[name]) return Promise.resolve();
    return new Promise(function (resolve) {
      var tag = doc.querySelector('script[src*="' + url.slice(url.lastIndexOf('/')) + '"]');
      var timer, finished = false;
      function finish() {
        if (finished) return;
        finished = true;
        global.clearTimeout(timer);
        resolve();
      }
      if (!tag) {
        tag = doc.createElement('script');
        tag.src = url;
        tag.setAttribute(attribute, '1');
      }
      tag.addEventListener('load', finish, { once: true });
      tag.addEventListener('error', finish, { once: true });
      // 종목 사전 실패·지연도 뉴스 자체를 막지 않는다.
      timer = global.setTimeout(finish, timeout);
      if (!tag.parentNode) (doc.head || doc.documentElement).appendChild(tag);
    });
  }

  function loadStockCatalog() { return loadCatalog(STOCK_MAP_URL, 'KRX_MAP', 'data-guest-news-stock-map', 5000); }
  var sectorReady = null;
  function loadSectorCatalog() {
    if (!sectorReady) sectorReady = loadCatalog('https://goodbyestarwars.github.io/tistory-ticker/data/sectors-v3.js', 'SECTOR_MAP', 'data-news-sector-map', 2500);
    return sectorReady;
  }
  /* 2026-11-21 사용자 지시: 기업 언급이 없어도 제목에 '반도체'·'AI' 등이 적힌 기사는 관련 분야로 표시한다
   * ('반도체 살 돈도 빚 갚는 데…AI 기업 상장의 역설'이 '확인된 분야 없음'이던 문제). 관련성 필터(INDUSTRY_TERMS)가
   * 통과시킨 산업 단어와 같은 범위만, 제목에 직접 적힌 경우에 한해 고정 사전으로 옮긴다. 수혜주·파급 효과는 추측하지 않는다.
   * 라벨은 가능하면 SECTOR_MAP의 기존 분야명을 쓴다(AI·데이터센터는 SECTOR_MAP에 없는 제목 키워드 표기). */
  var INDUSTRY_LABELS = [
    ['반도체', /반도체|\bHBM\b|D램|\bDRAM\b|낸드|\bNAND\b|웨이퍼|파운드리|\bsemiconductors?\b|\bchipmakers?\b|\bfoundr(?:y|ies)\b|\bwafers?\b|엔비디아|\bnvidia\b|\btsmc\b|마이크론|\bmicron\b|브로드컴|\bbroadcom\b|\basml\b|\bAMD\b/i],
    ['AI', /(?:^|[^A-Za-z0-9])(?:AI|A\.I\.)(?![A-Za-z0-9])|인공지능|챗GPT|\bChatGPT\b|\bLLM\b|거대\s*언어\s*모델|\bOpenAI\b|앤트로픽|\bAnthropic\b|\b[Aa]rtificial [Ii]ntelligence\b/],
    ['데이터센터', /데이터\s*센터|\bdata\s*centers?\b/i],
    ['로봇', /로봇|\brobots?\b|\brobotics\b/i],
    ['우주항공', /우주항공|우주산업|발사체|인공위성|누리호|\bsatellites?\b/i],
    ['전력/에너지', /전력망|전력기기|변압기|\bpower grid\b/i],
    ['신재생/원자력', /원자력|원전|\bSMR\b|태양광|풍력|\bnuclear power\b|\bsolar (?:power|panels?)\b|\bwind power\b/i],
    ['방위산업', /방산|방위산업/],
    ['조선사', /조선(?:업|사|소|해양|3사)|\bshipbuilding\b/i],
    ['해운물류', /해운/],
    ['택배', /택배/],
    ['항공', /항공사|항공주|항공업|여객기|\bairlines?\b/i],
    ['2차전지', /[2이]차\s*전지|배터리|양극재|음극재|전고체|\bbatter(?:y|ies)\b/i],
    ['제약/바이오', /제약|바이오|신약|임상(?:시험|\s*[1-3]상)|\bpharma(?:ceutical)?s?\b|\bbiotech\b|\bdrugmakers?\b/i],
    ['자동차', /자동차|전기차|완성차|\belectric vehicles?\b|\bautomakers?\b|\bcarmakers?\b/i],
    ['석유/정유', /정유|석유(?!화학)|국제유가|\bcrude oil\b|\boil prices?\b/i],
    ['화학', /석유화학|화학업|화학주|\bpetrochemicals?\b/i],
    ['철강/제련', /철강|제철|\bsteelmakers?\b/i],
    ['건설', /건설(?:업|사|주|업계|경기|수주)|\bhomebuilders?\b/i],
    ['금융', /금융지주|금융주|은행주|시중은행|저축은행/],
    ['증권', /증권사|증권주/],
    ['보험', /보험사|보험주|보험업|손해보험|생명보험/],
    ['리츠', /리츠|\bREITs?\b/],
    ['지주사', /지주사|지주회사/],
    ['IT/스테이블코인', /스테이블코인|\bstablecoins?\b/i],
    ['디스플레이', /디스플레이|\bOLED\b|\bLCD\b/],
    ['통신', /통신사|이동통신|통신업|\b[56]G\b|\btelecom\b/i],
    ['게임', /게임사|게임주|게임업|\bvideo games?\b|\bgame (?:makers?|developers?|publishers?)\b/i],
    ['연예기획사', /연예기획사|엔터주|엔터사|엔터테인먼트(?:사|업)|K-?팝|케이팝/i],
    ['K뷰티', /화장품|K\s*뷰티|뷰티/],
    ['식품', /식품업|식품사|식품주|식음료/],
    ['생활가전', /생활가전|가전업|가전제품|\bhome appliances?\b/i],
    ['백화점/대형마트', /백화점|대형마트/],
    ['면세/카지노', /면세점|면세업|카지노|\bduty.free\b/i]
  ];
  function industryLabels(item) {
    var titles = [item && item.title, item && item.title_ko].filter(Boolean);
    var found = [];
    INDUSTRY_LABELS.forEach(function (row) {
      var best = Infinity;
      titles.forEach(function (title) {
        var match = row[1].exec(String(title));
        if (match && match.index < best) best = match.index;
      });
      if (best !== Infinity) found.push({label: row[0], at: best});
    });
    found.sort(function (a, b) { return a.at - b.at; });
    return found.map(function (row) { return row.label; });
  }
  function relatedSectors(item) {
    var provided = Array.isArray(item && item.krSectors) ? item.krSectors.filter(function(s){return typeof s === 'string' && s.trim();}) : [];
    var codes = relatedStocks(item).filter(function(stock){return stock.market === 'kr';}).map(function(stock){return stock.code;});
    var map = global.SECTOR_MAP || {};
    Object.keys(map).forEach(function(name){
      if (name.replace(/\s/g,'') === '코스피3대장' || !Array.isArray(map[name])) return;
      if(map[name].some(function(stock){return stock && codes.indexOf(String(stock.code)) >= 0;}))provided.push(name);
    });
    return provided.concat(industryLabels(item)).filter(function(name,i,rows){return rows.indexOf(name) === i;}).slice(0,4);
  }

  function stockCandidates() {
    if (stockCatalog && stockCatalogMap === global.KRX_MAP && stockCatalogPanel === global.StockSearchPanel) return stockCatalog;
    var map = global.KRX_MAP || {};
    var etfs = new Set(global.KRX_ETF_NAMES || []);
    var rows = [];
    Object.keys(map).forEach(function (name) {
      var code = String(map[name] || '');
      // ETF·스팩·우선주·짧은 일반 단어는 기업 매칭 후보에서 제외.
      if (name.length < 3 || !/^[0-9A-Z]{6}$/.test(code) || etfs.has(name) ||
          /(?:우[A-Z0-9]?|스팩|기업인수목적)$/.test(name)) return;
      rows.push({ name: name, code: code, terms: [name].concat(code === '000660' ? ['하이닉스'] : []).concat(code === '035420' ? ['네이버'] : []), market: 'kr' });
    });
    var us = global.StockSearchPanel && global.StockSearchPanel.knownUsStocks
      ? global.StockSearchPanel.knownUsStocks() : [];
    var ignore = { SPCX: 1, SKHY: 1, CBRS: 1, SPY: 1, QQQ: 1 };
    us.forEach(function (row) {
      if (!row || !/^[A-Z]{2,5}$/.test(row.symbol) || ignore[row.symbol]) return;
      var terms = [row.name, row.symbol].concat(String(row.aliases || '').split(/\s+/).filter(function (word) {
        return word.length >= 5 && !/^(?:inc|corporation|technology|technologies|advanced|systems|company|group|global|spacemobile)$/i.test(word);
      }));
      VERIFIED_PEOPLE.forEach(function (person) {
        if (person.market === 'us' && person.code === row.symbol) terms = terms.concat(person.terms);
      });
      rows.push({ name: row.name, code: row.symbol, terms: terms, market: 'us' });
    });
    if (stockCatalogMap !== global.KRX_MAP || stockCatalogPanel !== global.StockSearchPanel) stockMatchesCache.clear();
    stockCatalogMap = global.KRX_MAP;
    stockCatalogPanel = global.StockSearchPanel;
    stockCatalog = rows;
    return rows;
  }

  /* 부분문자열 오인식 방지: 독립된 회사명 또는 조사로 끝나는 명시적 언급만 허용한다. */
  function mentionAt(title, term) {
    if (!title || !term) return -1;
    var text = String(title), needle = String(term);
    var low = text.toLowerCase(), target = needle.toLowerCase(), at = 0;
    while ((at = low.indexOf(target, at)) >= 0) {
      var before = at ? text.charAt(at - 1) : '';
      var end = at + needle.length;
      var after = text.slice(end);
      at += 1;
      if (/[a-z0-9가-힣]/i.test(before)) continue;
      if (/^[a-z0-9]/i.test(after)) continue;
      if (/^우(?:[A-Z0-9]|$)/.test(after)) continue;
      if (/^[가-힣]/.test(after) && !/^(?:은|는|이|가|을|를|의|에|와|과|도|만|로|으로|에서|에게|측|발|주가|주식|실적)(?=$|[^a-z0-9]|[가-힣])/i.test(after)) continue;
      // 짧은 영문 약어는 대문자 티커로 명시됐을 때만 종목으로 해석.
      if (/^[a-z]{2,5}$/i.test(needle) && needle === needle.toUpperCase() && text.slice(at - 1, end) !== needle) continue;
      return at - 1;
    }
    return -1;
  }

  var stockMatchesCache = new Map();
  function relatedStocks(item) {
    if (!item) return [];
    var titles = [item.title, item.title_ko].filter(Boolean);
    var catalog = stockCandidates();
    var key = titles.join('\u0001');
    if (stockMatchesCache.has(key)) return stockMatchesCache.get(key).slice();
    var seen = {}, found = [];
    catalog.forEach(function (row) {
      var best = Infinity;
      row.terms.forEach(function (term) {
        if (!term || term.length < 2) return;
        titles.forEach(function (title) {
          var at = mentionAt(title, term);
          if (at >= 0 && at < best) best = at;
        });
      });
      if (best === Infinity || seen[row.market + ':' + row.code]) return;
      seen[row.market + ':' + row.code] = true;
      found.push({ name: row.name, code: row.code, market: row.market, at: best });
    });
    found.sort(function (a, b) { return a.at - b.at || b.name.length - a.name.length; });
    var result = found.slice(0, 3);
    stockMatchesCache.set(key, result);
    if (stockMatchesCache.size > 150) stockMatchesCache.delete(stockMatchesCache.keys().next().value);
    return result.slice();
  }

  // For the cloud, distinguish a direct company mention from a person connected
  // with that company. "Jensen Huang" alone must not inflate NVIDIA mentions.
  function headlineEntities(item) {
    if (!item) return {companies:[], people:[]};
    var titles = [item.title, item.title_ko].filter(Boolean);
    var candidates = stockCandidates(), matches = relatedStocks(item);
    var people = VERIFIED_PEOPLE.reduce(function (found, person) {
      var aliases = person.terms.filter(function (term) {
        return titles.some(function (title) { return mentionAt(title, term) >= 0; });
      });
      if (!aliases.length) return found;
      var linked = candidates.filter(function (row) { return row.code === person.code && row.market === person.market; })[0];
      found.push({name:person.name, code:person.code, market:person.market,
        companyName:linked ? linked.name : '', terms:aliases});
      return found;
    }, []);
    var companies = matches.reduce(function (found, match) {
      var row = candidates.filter(function (candidate) {
        return candidate.code === match.code && candidate.market === match.market;
      })[0];
      if (!row) return found;
      var peopleTerms = VERIFIED_PEOPLE.filter(function (person) {
        return person.code === match.code && person.market === match.market;
      }).reduce(function (all, person) { return all.concat(person.terms); }, []);
      var terms = row.terms.filter(function (term) {
        return term && !peopleTerms.some(function (personTerm) { return personTerm.toLowerCase() === term.toLowerCase(); })
          && titles.some(function (title) { return mentionAt(title, term) >= 0; });
      });
      if (terms.length) found.push({name:row.name, code:row.code, market:row.market, terms:terms});
      return found;
    }, []);
    return {companies:companies, people:people};
  }

  // Display-only editorial filter. Raw provider headlines and history stay intact
  // so new classifications can be applied later without recollecting old feeds.
  // Reuse the existing listed-company/verified-alias matcher, not a new stock list.
  var MARKET_TERMS = /(?:증시|주식|주가|지수|코스피|코스닥|나스닥|거래소|채권|국채|기준금리|금리|환율|원\/달러|물가|인플레이션|경제성장|경기침체|경기둔화|고용지표|실업률|외국인\s*(?:순매수|순매도)|기관\s*(?:순매수|순매도)|실적|영업이익|당기순이익|매출액|배당|기업공개|상장|증자|자사주|공모주|유상증자|인수합병|관세|무역전쟁|수출규제|보조금|설비투자|투자유치|수주계약|신용등급|파산|부도|유가|원자재\s*가격)|\b(?:stocks?|shares?|shareholders?|equities|nasdaq|wall street|s&p\s*500|dow jones|earnings?|revenues?|profits?|dividends?|investors?|investments?|fundrais(?:e|ing)|valuations?|ipo|bonds?|treasur(?:y|ies)|yields?|interest rates?|inflation|federal reserve|central bank|economic|economy|gdp|cpi|unemployment|tariffs?|export controls?|sanctions?|mergers?|acquisitions?|buyouts?|bankrupt(?:cy|cies)|securities|capex|crude oil|oil prices?)\b/i;
  var INDUSTRY_TERMS = /(?:인공지능|반도체|데이터센터|전력망|원자력|원전|방산|조선|해운|이차전지|2차전지|배터리|제약|바이오|자동차|정유|철강|수출산업)|\b(?:artificial intelligence|ai|semiconductors?|chipmakers?|foundries|data\s*centers?|hbm|gpus?|cloud infrastructure|electric vehicles?|batter(?:y|ies)|pharma(?:ceutical)?|biotech|defense|shipbuilding|shipping|nuclear power|energy infrastructure)\b/i;
  var BUSINESS_TERMS = /(?:투자|공급|수급|수요|생산|수출|수입|공장|증설|매출|실적|계약|경영|규제|정책|관세|시장|기업|업체|자금|자본|가격|감산|주문|위기|공급망|인수|합병)|\b(?:invest(?:s|ed|ment|ments|ing)?|fund(?:ing|s|ed)?|spend(?:ing|s)?|manufactur(?:e|ing)|produc(?:e|tion)|supply|demand|exports?|imports?|capacity|factory|factories|contracts?|regulat(?:ion|ory|ions)|policy|tariffs?|market|companies|business|industr(?:y|ies)|customers?|order(?:s|ed)?|prices?|sales|strategy|expansion|shortage)\b/i;
  // Product reviews/how-to content is not financial reporting merely because a
  // listed maker is named. Explicit financial reporting still passes.
  var CONSUMER_TERMS = /(?:사용법|사용기|체험기|구매\s*가이드|제품\s*리뷰|앱\s*리뷰|게임\s*리뷰|추천\s*앱|핸즈온)|\b(?:hands.on|review|reviews|how.to|tutorial|buying guide|gift guide|best apps?|best phones?|product test|unboxing)\b/i;

  function isMarketRelevant(item) {
    if (!item) return false;
    if (item.kind === 'disclosure' || item.official === true || item.sourceStatus === 'official-release'
        || item.provider === 'SEC EDGAR') return true;
    var title = [item.title, item.title_ko].filter(Boolean).join(' ').trim();
    if (!title) return false;
    var financial = MARKET_TERMS.test(title);
    if (CONSUMER_TERMS.test(title) && !financial) return false;
    if (relatedStocks(item).length) return true;
    return financial || (INDUSTRY_TERMS.test(title) && BUSINESS_TERMS.test(title));
  }

  global.NineNewsStocks = { mentionAt: mentionAt, relatedStocks: relatedStocks, loadStockCatalog: loadStockCatalog, loadSectorCatalog:loadSectorCatalog, relatedSectors:relatedSectors, isMarketRelevant:isMarketRelevant, headlineEntities:headlineEntities };
})(window);
