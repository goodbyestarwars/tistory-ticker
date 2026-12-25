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
    ['반도체', /반도체|\bHBM\b|D램|\bDRAM\b|낸드|\bNAND\b|웨이퍼|파운드리|\bsemiconductors?\b|(?<!blue[ -])\bchips?\b|칩피크|칩\s*(?:규제|수출|업체|제조)|\bchipmakers?\b|\bfoundr(?:y|ies)\b|\bwafers?\b|엔비디아|\bnvidia\b|\btsmc\b|마이크론|\bmicron\b|브로드컴|\bbroadcom\b|\basml\b|\bAMD\b/i],
    ['AI', /(?:^|[^A-Za-z0-9])(?:AI|A\.I\.)(?![A-Za-z0-9])|인공지능|챗GPT|\bChatGPT\b|\bLLM\b|거대\s*언어\s*모델|\bOpenAI\b|앤트로픽|\bAnthropic\b|\b[Aa]rtificial [Ii]ntelligence\b/],
    ['데이터센터', /데이터\s*센터|\bdata\s*centers?\b/i],
    ['로봇', /로봇|\brobots?\b|\brobotics\b/i],
    ['우주항공', /우주항공|우주산업|발사체|인공위성|누리호|\bsatellites?\b/i],
    ['전력/에너지', /전력망|전력기기|변압기|전력난|전력\s*사용|연료\s*위기|\bpower (?:grid|use)\b|\belectricity\b|\bfuel ['‘]?(?:crisis|shortages?|supply|supplies|prices?)/i],
    ['신재생/원자력', /원자력|원전|\bSMR\b|태양광|풍력|\bnuclear power\b|\bsolar (?:power|panels?)\b|\bwind power\b/i],
    ['방위산업', /방산|방위산업/],
    ['조선사', /조선(?:업|사|소|해양|3사|주(?![가-힣]))|조선(?=[·,]\s*(?:방산|원전|해운|기계))|\bshipbuilding\b/i],
    ['해운물류', /해운/],
    ['택배', /택배/],
    ['항공', /항공사|항공주|항공업|여객기|\bairlines?\b/i],
    ['2차전지', /[2이]차\s*전지|배터리|양극재|음극재|전고체|\bbatter(?:y|ies)\b/i],
    ['제약/바이오', /제약|바이오|신약|임상(?:시험|\s*[1-3]상)|\bpharma(?:ceutical)?s?\b|\bbiotech\b|\bdrugmakers?\b/i],
    ['자동차', /자동차|전기차|완성차|\belectric vehicles?\b|\bautomakers?\b|\bcarmakers?\b/i],
    ['석유/정유', /정유|석유(?!화학)|국제유가|유가(?!증권)|원유|\bcrude\b|\boil\b/i],
    ['원자재', /구리|금값|은값|리튬|희토류|\bcopper\b|\bgold prices?\b|\blithium\b|\brare earths?\b/i],
    ['화학', /석유화학|화학업|화학주|\bpetrochemicals?\b/i],
    ['철강/제련', /철강|제철|\bsteelmakers?\b/i],
    ['건설', /건설(?:업|사|주|업계|경기|수주)|\bhomebuilders?\b/i],
    ['금융', /\d대\s*금융(?!위기)|금융그룹|금융지주|금융주|은행주|시중은행|저축은행/],
    ['증권', /증권주|증권업|증권사(?!\s*(?:코스피|전망|목표|리포트|보고서|['‘"“]|\d))/],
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
  /* 2026-12-26 사용자 지적('확인된 분야 없음'이 대부분): 산업이 아닌 시황 기사는 무엇에 관한 기사인지(시장·금리·환율 등)로 표시한다. */
  var TOPIC_LABELS = [
    ['국내 증시', /코스피|코스닥|국내\s*(?:증시|주식|대형\s*증권사)|한국\s*증시|국장|\bKOSPI\b/i],
    ['미국 증시', /뉴욕\s*증시|뉴욕증권거래소|(?:미국|美)\s*(?:증시|주식|S&P)|나스닥|S&P\s*500|월가|서학개미|\bWall Street\b(?! Journal)|\bNasdaq\b/i],
    ['중국 증시', /(?:중국|中)\s*(?:증시|주식)|상하이종합|\bChin(?:a|ese) (?:stocks?|shares)\b/i],
    ['일본 증시', /(?:일본|日)\s*(?:증시|주식)|닛케이|\bJapan(?:ese)? (?:stocks?|shares)\b|\bNikkei\b/i],
    ['금리·통화정책', /금리|연준|연방준비제도|통화\s*(?:정책|완화|긴축)|중앙은행|금융통화위원회|금통위|\bFed\b|[Cc]entral [Bb]ank|\b[Ii]nterest [Rr]ates?\b/],
    ['물가', /물가|인플레이션|\binflation\b|\bCPI\b/i],
    ['채권', /채권|국채|\bbonds?\b|\btreasur(?:y|ies)\b/i],
    ['환율', /환율|원[·\/]달러|킹달러|달러화|달러\s*(?:강세|약세)|환\s*헤지/],
    ['연기금', /국민연금|연기금/],
    ['공모주·상장', /공모주|공모액|공모가|기업공개|\bIPOs?\b/],
    ['배당·자사주', /자사주|배당|주주\s*환원|\bbuybacks?\b|\bdividends?\b/i],
    ['ETF', /\bETFs?\b|상장지수펀드/i],
    ['무역·관세', /관세|무역\s*(?:전쟁|휴전|협상)|수출\s*(?:규제|통제)|\btariffs?\b|\bexport (?:curbs?|controls?)\b/i],
    ['가상자산', /비트코인|이더리움|가상자산|암호화폐|\bbitcoin\b|\bcrypto\b/i]
  ];
  function itemTitles(item) { return [item && item.title, item && item.title_ko].filter(Boolean).map(String); }
  // 네이버 발췌는 제목과 같거나 '...'로 이어 붙인 본문 일부다. 기사에 실제로 적힌 글자만 근거로 쓴다.
  function itemBody(item) { return [item && (item.summary_ko || item.description_ko || item.description)].filter(Boolean).map(String); }
  function labelsIn(texts, table) {
    var found = [];
    table.forEach(function (row) {
      var best = Infinity;
      texts.forEach(function (text) {
        var match = row[1].exec(text);
        if (match && match.index < best) best = match.index;
      });
      if (best !== Infinity) found.push({label: row[0], at: best});
    });
    return found.sort(function (a, b) { return a.at - b.at; }).map(function (row) { return row.label; });
  }
  // 본문의 '증권사들은 …라고 봤다'는 말한 쪽이라 증권 업종 기사로 보지 않는다.
  function bodyIndustries(body) {
    return labelsIn(body, INDUSTRY_LABELS).filter(function (label) { return label !== '증권' || body.some(function (text) { return /증권주|증권업/.test(text); }); });
  }
  /* 순서: 서버 제공 → 제목에 적힌 기업의 등록 분야 → 제목의 산업 → 제목의 주제 → 본문의 산업(2개까지). 그래도 없으면 본문의 주제. 최대 4개. */
  function relatedSectors(item) {
    var provided = Array.isArray(item && item.krSectors) ? item.krSectors.filter(function(s){return typeof s === 'string' && s.trim();}) : [];
    var titles = itemTitles(item), body = itemBody(item);
    var named = articleStocks({title:titles[0], title_ko:titles[1]});
    var codes = named.filter(function(stock){return stock.market === 'kr';}).map(function(stock){return stock.code;});
    var map = global.SECTOR_MAP || {};
    Object.keys(map).forEach(function(name){
      if (name.replace(/\s/g,'') === '코스피3대장' || !Array.isArray(map[name])) return;
      if(map[name].some(function(stock){return stock && codes.indexOf(String(stock.code)) >= 0;}))provided.push(name);
    });
    named.forEach(function (stock) { if (stock.market === 'us' && US_SECTORS[stock.code]) provided.push(US_SECTORS[stock.code]); });
    var labels = provided.concat(labelsIn(titles, INDUSTRY_LABELS), labelsIn(titles, TOPIC_LABELS), bodyIndustries(body).slice(0, 2));
    if (!labels.length) labels = labelsIn(body, TOPIC_LABELS).slice(0, 2);
    return labels.filter(function(name,i,rows){return rows.indexOf(name) === i;}).slice(0,4);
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

  /* '기사에 언급된 종목'(2026-12-26): 제목 + 본문 발췌에 실제로 적힌 상장사. 제목 전용 relatedStocks는 키워드 집계·관련성 필터가 쓰므로 그대로 둔다.
   * 공통 목록에 없는 이름(별칭·두 글자 상장사·미국 대형주)은 여기서만 보탠다. */
  var ALIASES = {'005930':['삼전','삼전닉스'], '000660':['삼전닉스']};
  var SHORT_KR = ['기아','한화','두산','효성','농심','휴젤','파두','엔켐','루닛','안랩','웹젠','씨젠','심텍','천보'];
  var EXTRA_US = [
    ['SPCX','스페이스X',['SpaceX']], ['CBRS','세레브라스',['Cerebras']], ['GM','GM',['제너럴모터스','제너럴 모터스','General Motors']], ['F','포드',['Ford Motor']],
    ['TSM','TSMC',[]], ['ASML','ASML',[]], ['QCOM','퀄컴',['Qualcomm']], ['ARM','ARM',['Arm Holdings']], ['BA','보잉',['Boeing']], ['LMT','록히드마틴',['Lockheed Martin']],
    ['WMT','월마트',['Walmart']], ['COST','코스트코',['Costco']], ['KO','코카콜라',['Coca-Cola']], ['DIS','디즈니',['Disney']], ['NKE','나이키',['Nike']], ['SBUX','스타벅스',['Starbucks']],
    ['PFE','화이자',['Pfizer']], ['NVO','노보노디스크',['노보 노디스크','Novo Nordisk']], ['MRNA','모더나',['Moderna']], ['COIN','코인베이스',['Coinbase']], ['MSTR','스트래티지',['MicroStrategy']],
    ['XOM','엑손모빌',['Exxon','Exxon Mobil']], ['CVX','셰브론',['Chevron']], ['CRM','세일즈포스',['Salesforce']], ['UBER','우버',['Uber']], ['BRK','버크셔 해서웨이',['버크셔','Berkshire']]
  ];
  var US_SECTORS = {NVDA:'반도체',AMD:'반도체',AVGO:'반도체',INTC:'반도체',MU:'반도체',MRVL:'반도체',SNDK:'반도체',CBRS:'반도체',TSM:'반도체',ASML:'반도체',QCOM:'반도체',ARM:'반도체',
    AAPL:'빅테크',MSFT:'빅테크',GOOGL:'빅테크',AMZN:'빅테크',META:'빅테크',ANT:'AI',PLTR:'AI',ORCL:'AI',TSLA:'자동차',GM:'자동차',F:'자동차',SPCX:'우주항공',RKLB:'우주항공',ASTS:'우주항공',BA:'항공',
    LMT:'방위산업',LLY:'제약/바이오',PFE:'제약/바이오',NVO:'제약/바이오',MRNA:'제약/바이오',XOM:'석유/정유',CVX:'석유/정유',COIN:'가상자산',MSTR:'가상자산',IONQ:'양자컴퓨터',RGTI:'양자컴퓨터'};
  // 언론사(출처 표기)와 일반 단어·다른 회사 약칭으로 읽히는 상장사명은 제목에 있을 때만 종목으로 본다.
  var TITLE_ONLY = {'YTN':1,'SBS':1,'한국경제TV':1,'아시아경제':1,'디지틀조선':1,'iMBC':1,'스포츠서울':1,'머니투데이':1,
    '우리로':1,'유니크':1,'오로라':1,'정다운':1,'삼천리':1,'광전자':1,'머큐리':1,'제우스':1,'이글루':1,'유니온':1,'자비스':1,'손오공':1,'링크드':1,'이월드':1,'프리티':1,'사람인':1,'모비스':1};
  var OPINION = /전망|목표\s*(?:주가|치|지수)|리포트|보고서|투자의견|분석|애널리스트|연구원|추천|진단|예상/;
  var articleRows = null, articleBase = null;
  function articleCandidates() {
    var base = stockCandidates();
    if (articleBase === base) return articleRows;
    var map = global.KRX_MAP || {}, seen = {};
    var rows = base.map(function (row) { seen[row.market + row.code] = 1; return {name:row.name, code:row.code, market:row.market, terms:row.terms.concat(ALIASES[row.code] || [])}; });
    SHORT_KR.forEach(function (name) { if (map[name] && !seen['kr' + map[name]]) rows.push({name:name, code:String(map[name]), market:'kr', terms:[name]}); });
    EXTRA_US.forEach(function (row) { if (!seen['us' + row[0]]) rows.push({name:row[1], code:row[0], market:'us', terms:[row[1]].concat(row[2])}); });
    rows.forEach(function (row) { row.terms = row.terms.filter(function (term) { return term && term.length >= 2; }); row.low = row.terms.map(function (term) { return term.toLowerCase(); }); });
    articleBase = base; articleRows = rows;
    return rows;
  }
  // 증권사가 시장을 전망한 '말한 쪽'이면 종목 기사가 아니다. 증권사 자신의 주가·실적 기사는 남긴다.
  function isSpeaker(row, text, end) {
    return row.market === 'kr' && /증권$/.test(row.name) && OPINION.test(text)
      && !/^(?:은|는|이|가|의|도)?\s*(?:주가|주식|실적|영업이익|순이익|배당|자사주|상장|인수|유상증자)/.test(text.slice(end));
  }
  function stocksIn(text, isBody) {
    var low = text.toLowerCase(), spans = [];
    articleCandidates().forEach(function (row) {
      if (isBody && TITLE_ONLY[row.name]) return;
      row.low.forEach(function (term, i) {
        if (low.indexOf(term) < 0) return;
        var at = mentionAt(text, row.terms[i]);
        if (at >= 0 && !isSpeaker(row, text, at + term.length)) spans.push({row:row, at:at, end:at + term.length});
      });
    });
    // '두산에너빌리티' 안의 '두산'처럼 더 긴 이름에 덮인 것은 버린다(조사 '에'로 오인).
    return spans.filter(function (a) { return !spans.some(function (b) { return b !== a && b.at <= a.at && b.end >= a.end && b.end - b.at > a.end - a.at; }); })
      .sort(function (a, b) { return a.at - b.at || (b.end - b.at) - (a.end - a.at); });
  }
  var articleCache = new Map();
  function articleStocks(item) {
    var titles = itemTitles(item), body = itemBody(item), key = titles.join('\u0001') + '\u0002' + body.join('');
    if (articleBase !== stockCandidates()) articleCache.clear();
    if (articleCache.has(key)) return articleCache.get(key).slice();
    var seen = {}, found = [];
    [[titles, false], [body, true]].forEach(function (part) {
      part[0].forEach(function (text) {
        stocksIn(text, part[1]).forEach(function (span) {
          var id = span.row.market + ':' + span.row.code;
          if (!seen[id]) { seen[id] = 1; found.push({name:span.row.name, code:span.row.code, market:span.row.market}); }
        });
      });
    });
    found = found.slice(0, 4);
    articleCache.set(key, found);
    if (articleCache.size > 300) articleCache.delete(articleCache.keys().next().value);
    return found.slice();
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

  global.NineNewsStocks = { mentionAt: mentionAt, relatedStocks: relatedStocks, loadStockCatalog: loadStockCatalog, loadSectorCatalog:loadSectorCatalog, relatedSectors:relatedSectors, articleStocks:articleStocks, isMarketRelevant:isMarketRelevant, headlineEntities:headlineEntities };
})(window);
