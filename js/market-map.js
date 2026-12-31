/* 9Pay Market Atlas · reference business areas / official KRICS / company modal.
   RS axes use verified cached daily closes and matching KOSPI/KOSDAQ benchmark,
   never random placement, saved personal categories or invented missing returns. */
(function (global) {
  'use strict';

  var PER_SECTOR=24, PAGE_SIZE=300, GROUP_PAGE_SIZE=12, W=1000, H=700, plot={l:78,t:55,r:950,b:635};
  var REFERENCE_CODES=[
    '005930','000660','035420','005380','000270','068270','207940','373220',
    '105560','055550','051910','012330','009540','010140','086790','000810',
    '066570','035720','096770','259960'
  ];
  function numeric(v) {
    if(v===undefined || v===null || v==='') return null;
    var n=Number(v); return Number.isFinite(n)?n:null;
  }
  function esc(v) { return global.NineUI.escapeHtml(String(v===undefined||v===null?'':v)); }
  function money(v) { return v===null?'—':Math.round(v).toLocaleString('ko-KR'); }
  function pct(v) { return v===null?'—':(v>0?'+':'')+v.toFixed(2)+'%'; }
  function capText(v) {
    if(v===null)return '미확인';
    return v>=1e12?(v/1e12).toFixed(1)+'조 원':(v/1e8).toFixed(0)+'억 원';
  }
  function klass(v) {return v===null?'flat':v>0?'up':v<0?'down':'flat';}
  // 기업 사업 소개는 기존 종목분석의 정적 COMPANY_PROFILES 단일 데이터를 재사용한다.
  // 추가 API/수집 없이 이 화면에서 한 번만 지연 로드하고, 실패해도 지도·시세를 막지 않는다.
  var companyProfilesPromise=null;
  function ensureCompanyProfiles(){
    if(global.COMPANY_PROFILES&&global.COMPANY_PROFILES.companies)return Promise.resolve(global.COMPANY_PROFILES);
    if(companyProfilesPromise)return companyProfilesPromise;
    companyProfilesPromise=new Promise(function(resolve,reject){
      var tag=document.createElement('script');
      tag.src='https://goodbyestarwars.github.io/tistory-ticker/data/company-profiles.js';
      tag.async=true;
      tag.onload=function(){
        if(global.COMPANY_PROFILES&&global.COMPANY_PROFILES.companies)resolve(global.COMPANY_PROFILES);
        else reject(new Error('company profiles unavailable'));
      };
      tag.onerror=function(){reject(new Error('company profiles failed to load'));};
      document.head.appendChild(tag);
    }).catch(function(err){companyProfilesPromise=null;throw err;});
    return companyProfilesPromise;
  }
  function businessSummary(state,stock){
    var company=stock&&state.profiles&&state.profiles.companies&&state.profiles.companies[stock.code];
    return company&&typeof company.summary==='string'&&company.summary.trim()||null;
  }
  function businessLine(state,stock){
    var summary=businessSummary(state,stock);
    if(summary)return summary;
    if(state.profileStatus==='loading')return '회사 소개를 불러오는 중입니다.';
    var industry=(stock&&stock.industry)||'업종 미확인';
    return (state.profileStatus==='error'?'회사 소개를 불러오지 못했습니다. ':'사업 소개가 없습니다. ')
      +'확인된 업종: '+industry;
  }
  function loadCompanyDescriptions(state){
    state.profileStatus='loading';
    return ensureCompanyProfiles().then(function(data){
      state.profiles=data;
      state.profileStatus='ready';
      draw(state);
    }).catch(function(){
      state.profileStatus='error';
      draw(state);
    });
  }
  var businessCategoriesPromise=null;
  function ensureBusinessCategories(){
    if(global.SECTOR_MAP)return Promise.resolve(global.SECTOR_MAP);
    if(businessCategoriesPromise)return businessCategoriesPromise;
    businessCategoriesPromise=new Promise(function(resolve,reject){
      var tag=document.createElement('script');
      tag.src='https://goodbyestarwars.github.io/tistory-ticker/data/sectors-v3.js';tag.async=true;
      tag.onload=function(){global.SECTOR_MAP?resolve(global.SECTOR_MAP):reject(Error('business categories unavailable'));};
      tag.onerror=function(){reject(Error('business categories failed'));};document.head.appendChild(tag);
    });
    return businessCategoriesPromise;
  }
  function ensureListingCatalog(){
    function catalog(){return {map:global.KRX_MAP||{},etfs:global.KRX_ETF_NAMES||[]};}
    if(global.KRX_MAP)return Promise.resolve(catalog());
    if(global.StockSearchPanel&&global.StockSearchPanel.ensureKrxMap){
      return global.StockSearchPanel.ensureKrxMap().then(catalog);
    }
    return new Promise(function(resolve,reject){
      var existing=document.querySelector('script[src*="/data/krx_map.js"]'),tag=existing||document.createElement('script');
      tag.addEventListener('load',function(){global.KRX_MAP?resolve(catalog()):reject(Error('listing catalog unavailable'));});
      tag.addEventListener('error',function(){reject(Error('listing catalog failed'));});
      if(!existing){tag.src='https://goodbyestarwars.github.io/tistory-ticker/data/krx_map.js';tag.async=true;document.head.appendChild(tag);}
    });
  }
  function assetOr(promise,fallback){
    return new Promise(function(resolve){
      var done=false,timer=global.setTimeout(function(){finish(fallback);},10000);
      function finish(value){if(done)return;done=true;global.clearTimeout(timer);resolve(value);}
      Promise.resolve(promise).then(finish,function(){finish(fallback);});
    });
  }
  function chooseOverview(rows) {
    var bySector={};
    rows.forEach(function(row){(bySector[row.sector]||(bySector[row.sector]=[])).push(row);});
    return Object.keys(bySector).reduce(function(out,key){
      var list=bySector[key],chosen=list.filter(function(r){return REFERENCE_CODES.indexOf(r.code)>=0;});
      list.forEach(function(r,i){if(chosen.length<PER_SECTOR&&i%Math.max(1,Math.floor(list.length/PER_SECTOR))===0&&chosen.indexOf(r)<0)chosen.push(r);});
      return out.concat(chosen.slice(0,PER_SECTOR));
    },[]).slice(0,PAGE_SIZE);
  }
  function businessTags(row,profiles,defaults) {
    if (row.businessTags && row.businessTags.length) return row.businessTags.slice();
    var tags=[],description=profiles&&profiles.companies&&profiles.companies[row.code];
    var text=description&&description.summary||'';
    Object.keys(defaults||{}).forEach(function(key){
      if(key==='코스피 3대장')return;
      if(defaults[key].some(function(item){return item.code===row.code;}))tags.push(key);
    });
    var refined=[];
    if(/반도체/.test(text)){
      if(/반도체.{0,25}장비/.test(text)&&/제조|생산|개발/.test(text)&&!/장비용\s*부품|장비\s*부품/.test(text))refined.push('반도체 장비');
      if(/반도체.{0,12}(?:소재|특수가스)|실리콘\s*웨이퍼|슬러리|포토레지스트/.test(text))refined.push('반도체 소재');
      if(/반도체.{0,18}(?:부품|소켓|프로브|테스트핀)/.test(text))refined.push('반도체 부품');
      if(/반도체.{0,15}설계|팹리스/.test(text))refined.push('반도체 설계');
      if(/반도체.{0,25}(?:테스트|검사)/.test(text))refined.push('반도체 검사·테스트');
    }
    if(/선박|조선/.test(text)&&/기자재|선박엔진|선박용 엔진|보냉재|피팅|선박용 밸브|선박용 블록/.test(text))refined.push('조선 기자재');
    if(/원자력|원전/.test(text))refined.push('원자력');
    if(/태양광/.test(text))refined.push('태양광');
    if(/풍력/.test(text))refined.push('풍력');
    if(/변압기|배전반|차단기|송전설비|배전설비/.test(text))refined.push('전력설비');
    // Conservative business refinements: require both the official industry and
    // an explicit product/activity in the existing company description.
    var official=row.sector+' '+row.industry;
    [
      [/소재/,/철강|강관|강판|제철|제강|철선|강선/,'철강/제련'],
      [/소재/,/비철금속|알루미늄|동합금|구리|아연|니켈/,'비철금속'],
      [/소재/,/산업용\s*가스|화학제품|석유화학|합성수지|정밀화학|첨가제|특수화학|고분자|우레탄|접착제|도료/,'화학'],
      [/소재/,/포장용지|골판지|판지|제지|인쇄용지|백판지/,'제지·포장'],
      [/소재/,/플라스틱|합성수지|필름/,'플라스틱·필름'],
      [/자본재|산업재/,/산업기계|공작기계|자동화설비|유압|공기압|압축기|펌프/,'산업기계'],
      [/자본재|산업재|소재/,/시멘트|콘크리트|건축자재|건설자재/,'건설자재'],
      [/자본재|산업재/,/건설공사|토목공사|건축공사|주택건설|아파트건설/,'건설'],
      [/자동차/,/자동차.{0,8}부품|차량용.{0,6}부품|타이어|차량용시트|자동차램프|엔진부품/,'자동차 부품'],
      [/제약|생물|건강관리/,/의약품|신약|바이오의약|항체|백신/,'제약/바이오'],
      [/건강관리|의료/,/의료기기|진단|임플란트|수술|치과/,'의료기기·진단'],
      [/소프트웨어|IT/,/소프트웨어|시스템통합|클라우드|IT서비스/,'소프트웨어·IT서비스'],
      [/기술하드웨어|전자|IT/,/전자부품|전자.{0,5}부품|인쇄회로기판|PCB|커넥터/,'전자부품'],
      [/디스플레이/,/디스플레이|LCD|OLED|패널/,'디스플레이'],
      [/미디어|커뮤니케이션/,/게임개발|게임.{0,5}서비스|게임.{0,8}퍼블리싱/,'게임'],
      [/미디어|커뮤니케이션/,/음악|음반|아티스트|매니지먼트/,'음악·엔터테인먼트'],
      [/식품|음료/,/식품.{0,6}제조|식자재.{0,5}유통|유제품|제과|음료.{0,5}생산/,'식품'],
      [/화장품|생활용품|내구소비재/,/화장품|스킨케어|메이크업/,'K뷰티'],
      [/은행/,/은행|금융/,'은행'],
      [/증권|금융/,/증권업|증권중개|투자중개|금융투자업/,'증권'],
      [/보험|금융/,/보험업|생명보험|손해보험|재보험/,'보험'],
      [/운송|산업재/,/항공운송|항공여객|항공화물/,'항공'],
      [/운송|산업재/,/해상운송|해운업|물류|육상운송/,'해운물류'],
      [/통신|커뮤니케이션/,/이동통신|유선통신|통신서비스/,'통신']
    ].forEach(function(rule){if(rule[0].test(official)&&rule[1].test(text))refined.push(rule[2]);});
    if(refined.some(function(t){return t.indexOf('반도체 ')===0;}))tags=tags.filter(function(t){return t!=='반도체부품소재/공정';});
    if(refined.some(function(t){return ['원자력','태양광','풍력'].indexOf(t)>=0;}))tags=tags.filter(function(t){return t!=='신재생/원자력';});
    tags=Array.from(new Set(tags.concat(refined)));
    return tags.length?tags:['KRICS 업종 · '+(row.industry || '업종 미확인')];
  }
  function chooseCandidates(wics,defaults,profiles,catalog,etfs) {
    var source=Object.assign({},wics||{}),excluded=new Set(etfs||[]);
    var nonEquities=new Set((global.SITE_SECTOR_META||{}).nonEquityCodes||[]);
    Object.keys(catalog||{}).forEach(function(name){
      if(excluded.has(name)||nonEquities.has(String(catalog[name]))||/ETN$|(?:스팩|SPAC)(?:제?\d+호?)?$|기업인수목적/i.test(name))return;
      var code=String(catalog[name]);
      if(!source[code])source[code]={name:name,sector:'업종 미등록',industry:'업종 미등록'};
    });
    return Object.keys(source).filter(function(code){return /^[0-9A-Z]{6}$/.test(code)&&!nonEquities.has(code)&&source[code]&&source[code].name&&source[code].sector&&!excluded.has(source[code].name)&&!/ETN$|(?:스팩|SPAC)(?:제?\d+호?)?$|기업인수목적/i.test(source[code].name);})
      .map(function(code){var toss=source[code].tossIndustry;// 토스식 대분류 → 작은 산업(사업 요약 검토, data/toss-style-industry.js)
        var row={code:code,name:source[code].name,sector:(toss&&toss.sector)||source[code].sector,industry:(toss&&toss.industry)||source[code].industry||'세부 업종 미분류',businessTags:source[code].businessTags};
        row.tags=businessTags(row,profiles,defaults);return row;});
  }
  function getRS(quote,rsPayload) {
    var out={rs1m:null,rs1y:null,rsDate:null};
    var market=quote&&quote.market, benchmark=rsPayload&&rsPayload.benchmarks&&rsPayload.benchmarks[market];
    var dates=rsPayload&&rsPayload.prices&&rsPayload.prices[quote.code];
    if(!benchmark||!dates||!benchmark.asOf)return out;
    var end=numeric(dates[benchmark.asOf]);
    if(end===null||end<=0)return out;
    out.rsDate=benchmark.asOf;
    [['1m','base1m','index1m'],['1y','base1y','index1y']].forEach(function(pair){
      var base=benchmark[pair[1]]&&numeric(dates[benchmark[pair[1]]]),index=numeric(benchmark[pair[2]]);
      if(base!==null&&base>0&&index!==null)out['rs'+pair[0]]=100*(end/base-1)-index;
    });
    return out;
  }
  function toStock(row,quote,rs) {
    quote=quote||{};
    var stock={
      code:row.code,name:row.name,sector:row.sector,industry:row.industry,
      tags:row.tags||[],
      market:['KOSPI','KOSDAQ'].indexOf(quote.market)>=0?quote.market:'미분류',
      price:numeric(quote.price),rate:numeric(quote.changeRate),
      cap:numeric(quote.marketCap),volume:numeric(quote.volume),
      amount:numeric(quote.tradeValue),time:quote.time||'',date:quote.dataDate||''
    };
    var strength=getRS(stock,rs);
    stock.rs1m=strength.rs1m;stock.rs1y=strength.rs1y;stock.rsDate=strength.rsDate;
    return stock;
  }
  function stocksOf(state) {
    var byCode=Object.create(null);
    // 2026-12-02: 관계도가 이어서 조회한 나머지 종목 시세(extraQuotes)도 목록·분야 순서·평균 등락에 쓴다.
    // 표본 시세만 쓰면 표본 밖 종목이 많은 분야(예: 전력/에너지)의 시총이 거의 0으로 잡혀 뒤 페이지로 밀렸다.
    var extra=state.extraQuotes||{};
    Object.keys(extra).forEach(function(code){byCode[code]=extra[code];});
    state.quotes.forEach(function(q){if(q&&q.code)byCode[q.code]=q;});
    var term=state.search.trim().toLocaleLowerCase('ko-KR');
    return state.candidates.map(function(row){return toStock(row,byCode[row.code],state.rs);})
      .filter(function(stock){
        if(!stock)return false;
        if(state.sector&&stock.sector!==state.sector)return false;
        if(state.industry&&stock.industry!==state.industry)return false;
        if(state.category&&stock.tags.indexOf(state.category)<0)return false;
        if(!term)return true;
        return [stock.name,stock.code,stock.sector,stock.industry].concat(stock.tags).join(' ').toLocaleLowerCase('ko-KR').includes(term);
      });
  }
  function grouped(state) {
    var map=Object.create(null);
    stocksOf(state).forEach(function(stock){
      (map[stock.sector]||(map[stock.sector]=[])).push(stock);
    });
    return Object.keys(map).map(function(sector){
      var rows=map[sector],known=rows.filter(function(r){return r.rate!==null;});
      return {sector:sector,rows:rows,avg:known.length?known.reduce(function(t,r){return t+r.rate;},0)/known.length:null};
    }).sort(function(a,b){return a.sector.localeCompare(b.sector,'ko-KR');});
  }
  function aggregate(key,rows) {
    var good=rows.filter(function(r){return r.rs1m!==null&&r.rs1y!==null;});
    var mean=function(field){return good.length?good.reduce(function(n,r){return n+r[field];},0)/good.length:null;};
    var daily=rows.filter(function(r){return r.rate!==null;});
    var rate=daily.length?daily.reduce(function(n,r){return n+r.rate;},0)/daily.length:null;
    // 분야 크기·순서는 시세로 확인된 시총 합(과거 비교 자료 유무와 무관). 표시 위치(RS)는 그대로 good만 쓴다.
    var caps=rows.filter(function(r){return r.cap!==null;});
    return {key:key,name:key,rows:rows,rs1m:mean('rs1m'),rs1y:mean('rs1y'),rate:rate,
      cap:caps.length?caps.reduce(function(n,r){return n+r.cap;},0):null,coverage:good.length,
      total:rows.length,kind:'group'};
  }
  function nodesOf(state,allGroups) {
    var stocks=stocksOf(state),groups=Object.create(null);
    if(state.industry||state.category||state.search.trim()){
      return stocks.slice((state.page||0)*PAGE_SIZE,((state.page||0)+1)*PAGE_SIZE)
        .filter(function(stock){return state.market==='ALL'||stock.market===state.market||stock.market==='미분류';})
        .map(function(stock){return Object.assign({key:stock.code,kind:'stock',total:1,coverage:stock.rs1m!==null&&stock.rs1y!==null?1:0},stock);});
    }
    stocks=stocks.filter(function(stock){return state.market==='ALL'||stock.market===state.market||stock.market==='미분류';});
    stocks.forEach(function(stock){
      if(state.mode==='business'){
        stock.tags.forEach(function(key){(groups[key]||(groups[key]=[])).push(stock);});return;
      }
      var key=state.sector?stock.industry:stock.sector;
      (groups[key]||(groups[key]=[])).push(stock);
    });
    // 2026-12-10 사용자 지시: 전체 산업(분야) 목록은 오늘 평균 상승률 높은 순. 시세 미확인(null)은 0으로 두지 않고 뒤로 보내며,
    // 같은 값·미확인끼리는 기존처럼 확인된 시총 합 → 이름 순이다. 분야 쪽 나누기도 같은 순서를 따른다.
    var nodes=Object.keys(groups).map(function(key){return aggregate(key,groups[key]);})
      .sort(function(a,b){
        var ra=a.rate===null?-Infinity:a.rate,rb=b.rate===null?-Infinity:b.rate;
        return (rb>ra?1:rb<ra?-1:0)||(b.cap||0)-(a.cap||0)||a.name.localeCompare(b.name,'ko-KR');
      });
    return allGroups?nodes:nodes.slice((state.groupPage||0)*GROUP_PAGE_SIZE,((state.groupPage||0)+1)*GROUP_PAGE_SIZE);
  }
  function layout(nodes) {
    var valid=nodes.filter(function(n){return n.rs1m!==null&&n.rs1y!==null;});
    if(!valid.length)return {points:[],missing:nodes};
    var maxX=Math.max(6,...valid.map(function(n){return Math.abs(n.rs1y);}));
    var maxY=Math.max(6,...valid.map(function(n){return Math.abs(n.rs1m);}));
    maxX*=1.22;maxY*=1.22;
    var midX=(plot.l+plot.r)/2,midY=(plot.t+plot.b)/2,halfX=(plot.r-plot.l)/2,halfY=(plot.b-plot.t)/2;
    var maxCap=Math.max(1,...valid.map(function(n){return n.cap||0;}));
    var points=valid.map(function(n){
      var size=n.cap===null?12:10+Math.sqrt(Math.max(0,n.cap)/maxCap)*(n.kind==='stock'?20:31);
      var density=n.kind==='stock'&&valid.length>40?Math.sqrt(40/valid.length):1;
      var r=Math.max(6,Math.min(n.kind==='stock'?31:42,Math.max(10,size))*density);
      var ax=midX+n.rs1y/maxX*halfX,ay=midY-n.rs1m/maxY*halfY;
      return {node:n,ax:ax,ay:ay,x:ax,y:ay,r:r};
    }).sort(function(a,b){return b.r-a.r;});
    // Separate overlapping hit areas, then pull each bubble back toward its
    // true RS coordinates; displaced bubbles keep a tether to the actual axes.
    for(var step=0;step<95;step++){
      var moved=false;
      for(var i=0;i<points.length;i++)for(var j=i+1;j<points.length;j++){
        var a=points[i],b=points[j],dx=b.x-a.x,dy=b.y-a.y,d=Math.sqrt(dx*dx+dy*dy);
        var minimum=a.r+b.r+8;
        if(d>=minimum)continue;
        if(d<.001){dx=((i*13+j*7)%5)-2;dy=((i*11+j*17)%7)-3;d=Math.sqrt(dx*dx+dy*dy)||1;}
        var shift=(minimum-d)*.52;
        a.x-=dx/d*shift;a.y-=dy/d*shift;
        b.x+=dx/d*shift;b.y+=dy/d*shift;moved=true;
      }
      points.forEach(function(p){
        p.x+=(p.ax-p.x)*.035;p.y+=(p.ay-p.y)*.035;
        p.x=Math.max(plot.l+p.r,Math.min(plot.r-p.r,p.x));
        p.y=Math.max(plot.t+p.r,Math.min(plot.b-p.r,p.y));
      });
      if(!moved&&step>20)break;
    }
    return {points:points,missing:nodes.filter(function(n){return n.rs1m===null||n.rs1y===null;}),
      maxX:maxX,maxY:maxY};
  }
  var ZOOM_MIN=.5;
  function viewport(state) {
    // 2026-12-20: 100% 아래(최소 50%)로도 줄인다. 전체보다 넓게 볼 때는 가운데에 둔다.
    var zoom=Math.max(ZOOM_MIN,Math.min(2.4,numeric(state.zoom)||1));
    var w=W/zoom,h=H/zoom;
    return {x:w>=W?(W-w)/2:Math.max(0,Math.min(W-w,numeric(state.viewX)||0)),
      y:h>=H?(H-h)/2:Math.max(0,Math.min(H-h,numeric(state.viewY)||0)),w:w,h:h,zoom:zoom};
  }
  function updateViewport(state) {
    var view=viewport(state),svg=state.root.querySelector('[data-mtm-chart] svg');
    state.zoom=view.zoom;state.viewX=view.x;state.viewY=view.y;
    var output=state.root.querySelector('[data-mtm-zoom-label]');
    if(output)output.textContent=Math.round(view.zoom*100)+'%';
    if(svg){
      svg.setAttribute('viewBox',[view.x,view.y,view.w,view.h].join(' '));
      svg.style.setProperty('--mtm-zoom',String(view.zoom));
      svg.querySelectorAll('[data-quadrant]').forEach(function(el){
        var right=el.getAttribute('data-right')==='true',bottom=el.getAttribute('data-bottom')==='true';
        el.setAttribute('transform','translate('+(view.x+(right?view.w-22/view.zoom:22/view.zoom))+' '+(view.y+(bottom?view.h-38/view.zoom:30/view.zoom))+') scale('+(1/view.zoom)+')');
      });
      var boxes=[];
      svg.querySelectorAll('.mtm-stock-label').forEach(function(el){
        var x=Number(el.getAttribute('data-x')),y=Number(el.getAttribute('data-y')),r=Number(el.getAttribute('data-r'));
        var w=Number(el.getAttribute('data-width'))/view.zoom,h=14/view.zoom;
        var yy=y-r-7/view.zoom,box={l:x-w/2,r:x+w/2,t:yy-h,b:yy+3/view.zoom};
        var visible=box.l>=view.x&&box.r<=view.x+view.w&&box.t>=view.y+48/view.zoom&&box.b<=view.y+view.h-48/view.zoom
          &&!boxes.some(function(b){return box.l<b.r&&box.r>b.l&&box.t<b.b&&box.b>b.t;});
        el.style.display=visible?'':'none';
        el.setAttribute('y',yy-y);
        el.style.strokeWidth=3/view.zoom;
        if(visible)boxes.push(box);
      });

    }
  }
  function bindChartTouch(state,host){
    var last=null,blockUntil=0;
    function point(e){
      var a=e.touches[0],b=e.touches[1]||a;
      return {x:(a.clientX+b.clientX)/2,y:(a.clientY+b.clientY)/2,
        d:Math.hypot(a.clientX-b.clientX,a.clientY-b.clientY),n:e.touches.length};
    }
    host.addEventListener('touchstart',function(e){last=point(e);},{passive:true});
    host.addEventListener('touchmove',function(e){
      var svg=host.querySelector('svg'),p=point(e),old=last;last=p;
      if(!svg||!old||old.n!==p.n)return;
      var rect=svg.getBoundingClientRect(),v=viewport(state);
      if(!rect.width||!rect.height)return;
      var dx=p.x-old.x,dy=p.y-old.y;
      if(p.n===1&&v.zoom<=1&&Math.abs(dy)>Math.abs(dx))return;
      if(e.cancelable)e.preventDefault();
      blockUntil=Date.now()+350;
      var before=host.scrollLeft;
      host.scrollLeft-=dx;
      state.viewX=v.x-(dx+host.scrollLeft-before)*v.w/rect.width;
      state.viewY=v.y-dy*v.h/rect.height;
      zoomAt(state,old.d&&p.d?p.d/old.d:1,{x:(old.x-rect.left)/rect.width,y:(old.y-rect.top)/rect.height});
    },{passive:false});
    function end(e){last=e.touches.length?point(e):null;}
    host.addEventListener('touchend',end);
    host.addEventListener('touchcancel',end);
    host.addEventListener('click',function(e){
      if(e.detail&&Date.now()<blockUntil){e.stopPropagation();e.preventDefault();}
    },true);
  }
  function zoomAt(state,factor,anchor) {
    var view=viewport(state),next=Math.max(ZOOM_MIN,Math.min(2.4,view.zoom*factor));
    var u=anchor?Math.max(0,Math.min(1,anchor.x)):.5;
    var v=anchor?Math.max(0,Math.min(1,anchor.y)):.5;
    state.viewX=view.x+u*view.w-u*W/next;
    state.viewY=view.y+v*view.h-v*H/next;
    state.zoom=next;updateViewport(state);
  }
  function svgMarkup(state,lay,ranked) {
    var mx=(plot.l+plot.r)/2,my=(plot.t+plot.b)/2;
    var placed=[
      {l:plot.l+15,r:plot.l+340,t:plot.t,b:plot.t+48},
      {l:plot.r-340,r:plot.r-15,t:plot.t,b:plot.t+48},
      {l:plot.l+15,r:plot.l+340,t:plot.b-50,b:plot.b},
      {l:plot.r-340,r:plot.r-15,t:plot.b-50,b:plot.b}
    ],labelsByKey={};
    lay.points.filter(function(p){return p.node.kind==='group';}).forEach(function(p){
      var full=hotPrefix(state,p.node.name)+p.node.name.replace(/^KRICS 업종 · /,'');
      var name=full.length>14?full.slice(0,13)+'…':full;
      var width=Array.from(name).reduce(function(n,c){return n+(c.charCodeAt(0)>255?16:8.6);},0)+8;
      var candidates=[];
      [-70,-35,0,35,70].forEach(function(shift){
        [[p.x,p.y-p.r-12+shift],[p.x,p.y+p.r+25+shift],
          [p.x+p.r+width/2+12,p.y+6+shift],[p.x-p.r-width/2-12,p.y+6+shift]].forEach(function(v){
          var x=Math.max(plot.l+width/2,Math.min(plot.r-width/2,v[0])),y=Math.max(plot.t+24,Math.min(plot.b-12,v[1]));
          var box={l:x-width/2,r:x+width/2,t:y-17,b:y+3};
          function area(b){return Math.max(0,Math.min(box.r,b.r)-Math.max(box.l,b.l))*Math.max(0,Math.min(box.b,b.b)-Math.max(box.t,b.t));}
          var score=placed.reduce(function(n,b){return n+area(b)*5;},0);
          lay.points.forEach(function(other){score+=area({l:other.x-other.r-3,r:other.x+other.r+3,t:other.y-other.r-3,b:other.y+other.r+3});});
          score+=Math.hypot(x-p.x,y-p.y)*.04;
          candidates.push({x:x,y:y,box:box,score:score,name:name});
        });
      });
      candidates.sort(function(a,b){return a.score-b.score;});
      labelsByKey[p.node.key]=candidates[0];placed.push(candidates[0].box);
    });
    var shape='<svg viewBox="0 0 '+W+' '+H+'" role="img" aria-label="가로축은 최근 250거래일, 세로축은 최근 20거래일의 시장 지수 대비 수익률입니다. 연속 강세 일수가 아닙니다.">';
    shape+='<rect x="0" y="0" width="'+W+'" height="'+H+'" rx="16" class="mtm-canvas-bg"/>';
    if(!lay.points.length)return shape+'<text x="500" y="248" text-anchor="middle" class="mtm-axis">지도에 표시할 비교 자료가 없습니다</text>'
      + '<text x="500" y="280" text-anchor="middle" class="mtm-axis">과거 자료가 부족한 항목은 임의로 표시하지 않습니다</text></svg>';
    shape+='<path d="M'+mx+' '+plot.t+'V'+plot.b+'M'+plot.l+' '+my+'H'+plot.r+'" class="mtm-axis-line"/>';
    var labels=[['단기 강세 · 장기 약세',plot.l+18,plot.t+20,'start','20일 수익률 우위 · 250일 수익률 열위'],
      ['단·장기 모두 강함',plot.r-18,plot.t+20,'end','20일 수익률 우위 · 250일 수익률 우위'],
      ['단·장기 모두 약함',plot.l+18,plot.b-30,'start','20일 수익률 열위 · 250일 수익률 열위'],
      ['장기 강세 · 단기 약세',plot.r-18,plot.b-30,'end','250일 수익률 우위 · 20일 수익률 열위']];
    labels.forEach(function(v,i){shape+='<g data-quadrant data-right="'+(i%2===1)+'" data-bottom="'+(i>1)+'" pointer-events="none"><text text-anchor="'+v[3]+'" class="mtm-quadrant">'+v[0]+'</text>'
      +'<text y="15" text-anchor="'+v[3]+'" class="mtm-quadrant-period">'+v[4]+'</text></g>';});
    [-.5,.5].forEach(function(k){
      var xx=mx+k*(plot.r-plot.l)/2,yy=my+k*(plot.b-plot.t)/2;
      shape+='<line x1="'+xx+'" y1="'+plot.t+'" x2="'+xx+'" y2="'+plot.b+'" class="mtm-gridline"/>';
      shape+='<line x1="'+plot.l+'" y1="'+yy+'" x2="'+plot.r+'" y2="'+yy+'" class="mtm-gridline"/>';
    });
    lay.points.slice().sort(function(a,b){return (b.node.cap||0)-(a.node.cap||0);}).forEach(function(p,i){
      var n=p.node,active=state.selectedCode===n.code;
      var stockRank=n.kind==='stock'?ranked.findIndex(function(r){return r.code===n.code;})+1:0;
      var label=true;
      var labelPosition=labelsByKey[n.key];
      var tooltip=n.name+' · 오늘 '+pct(n.rate);
      if(n.kind==='stock')tooltip+=' · 하는 일: '+businessLine(state,n);
      var displacement=Math.hypot(p.x-p.ax,p.y-p.ay);
      if(displacement>4)shape+='<path d="M'+p.ax.toFixed(1)+' '+p.ay.toFixed(1)+'L'+p.x.toFixed(1)+' '+p.y.toFixed(1)+'" class="mtm-tether"/>';
      shape+='<g class="mtm-point mtm-'+klass(n.rate)+(active?' is-active':'')+'" role="button" tabindex="0" data-mtm-node="'+esc(n.key)+'" aria-label="'+esc(tooltip)+'" transform="translate('+p.x.toFixed(1)+' '+p.y.toFixed(1)+')">'
        + (labelPosition?'<path d="M0 0L'+(labelPosition.x-p.x).toFixed(1)+' '+(labelPosition.y-p.y-7).toFixed(1)+'" class="mtm-label-link"/>':'')
        + '<circle r="'+p.r.toFixed(1)+'" class="mtm-bubble"/><title>'+esc(tooltip)+'</title>'
        + (n.kind==='group'?'<text y="4" text-anchor="middle" class="mtm-bubble-count">'+n.coverage+'개</text>'
          :'<text y="3.5" text-anchor="middle" class="mtm-bubble-number">'+(stockRank<10?'0':'')+stockRank+'</text>')
        + (label?'<text x="'+(labelPosition?(labelPosition.x-p.x).toFixed(1):0)+'" y="'+(labelPosition?(labelPosition.y-p.y).toFixed(1):-p.r-8)+'" text-anchor="middle" class="mtm-bubble-label'+(n.kind==='stock'?' mtm-stock-label':'')+'"'+(n.kind==='stock'?' data-x="'+p.x+'" data-y="'+p.y+'" data-r="'+p.r+'" data-width="'+(Array.from(n.name).length*12+6)+'"':'')+'>'+esc(labelPosition?labelPosition.name:n.name)+'</text>':'')
        + '</g>';
    });
    return shape+'</svg>';
  }
  function summary(state) {
    var rows=stocksOf(state),nodes=nodesOf(state),valid=nodes.filter(function(n){return n.rs1m!==null&&n.rs1y!==null;});
    var level=state.industry||state.category||state.search.trim()?'종목':state.mode==='business'?'사업분야':state.sector?'하위 업종':'산업';
    return {rows:rows,nodes:nodes,valid:valid,level:level,groupCount:level==='종목'?0:nodesOf(state,true).length};
  }
  function selectNode(state,key) {
    var node=nodesOf(state,true).find(function(n){return n.key===key;});
    if(!node)return;
    if(node.kind==='stock'){
      state.selectedCode=node.code;draw(state);
      var dialog=state.root.querySelector('[data-mtm-dialog]');
      if(!dialog.open)dialog.showModal();return;
    }
    else if(state.mode==='business'){state.category=node.key;state.selectedCode='';}
    else if(!state.sector){state.sector=node.key;state.selectedCode='';}
    else if(!state.industry){state.industry=node.key;state.selectedCode='';}
    state.zoom=1;state.page=0;state.groupPage=0;draw(state);load(state);
  }
  function stockDetail(state,stock) {
    if(!stock)return '<div class="mtm-detail-empty">오른쪽 목록에 회사명과 사업 내용을 표시했습니다. 회사 이름을 누르면 자세한 정보를 확인할 수 있습니다.</div>';
    var summary=businessLine(state,stock);
    var source=state.profiles&&businessSummary(state,stock)
      ? (state.profiles.source||'기업개요')+' · '+(state.profiles.asOf||'기준일 미확인')+' 수집'
      : '기존 업종 분류 기반 · 사업 내용은 확인된 자료만 표시';
    var detail='<div class="mtm-detail-heading"><div><small>'+esc(stock.code)+' · '+esc(stock.market)+'</small><h3>'+esc(stock.name)+'</h3></div>'
      +'<strong class="mtm-'+klass(stock.rate)+'">'+pct(stock.rate)+'</strong></div>'
      +'<section class="mtm-business-panel" aria-label="회사 사업 소개"><strong>무슨 회사인가요?</strong>'
      +'<p>'+esc(summary)+'</p><small>'+esc(source)+'</small></section>'
      +'<div class="mtm-big-price">'+money(stock.price)+'<small> 원</small></div>';
    [
      ['세부 섹터',esc(stock.industry)],
      ['사업분야(참고)',esc((stock.tags||[]).join(' · '))],
      ['시가총액',capText(stock.cap)],['거래대금',stock.amount===null?'미제공':capText(stock.amount)],
      ['거래량',stock.volume===null?'미제공':money(stock.volume)+'주'],
      ['시세 조회시각',stock.time?esc(stock.time)+' (공급자 수신)': '미제공'],
      ['비교 기준 날짜',esc(stock.rsDate||'미확인')]
    ].forEach(function(d){detail+='<div class="mtm-detail-row"><span>'+d[0]+'</span><b>'+d[1]+'</b></div>';});
    detail+='<a class="mtm-detail-open" href="/page/stock?view=quote&code='+encodeURIComponent(stock.code)+'">종목정보 자세히 보기</a>';
    return detail;
  }
  // 2026-12-11: 증시온도 HOT 섹터(NineHotSector, 같은 공통 섹터 이름)를 지도·목록·분야 선택에 🔥로 표시한다.
  function isHotName(state,name){
    return !!(state&&state.hot&&state.mode!=='business'&&(name===state.hot||
      (!state.sector&&name===state.hotParent)));
  }
  function hotPrefix(state,name){return isHotName(state,name)?'🔥 ':'';}
  function nodeBusinessRow(state,node,index) {
    var isCompany=node.kind==='stock',selected=isCompany&&state.selectedCode===node.code;
    var members=!isCompany&&node.rows?node.rows.slice().sort(function(a,b){return (b.cap||0)-(a.cap||0);})
      .slice(0,3).map(function(r){return r.name;}).join(' · '):'';
    var business=isCompany?businessLine(state,node):(members?'포함 종목: '+members:'포함 종목 정보 없음');
    return '<button type="button" data-mtm-list-node="'+esc(node.key)+'"'
      +' class="mtm-list-row'+(selected?' is-active':'')+'">'
      +'<span class="mtm-list-number '+(isCompany?'mtm-number-stock':'mtm-number-group')+'"'+(isCompany?'':' title="오늘 평균 등락률 순위"')+'>'+(isCompany||node.rate!==null&&node.rate!==undefined?String(index+1).padStart(2,'0'):'·')+'</span>'
      +'<span class="mtm-list-name"><strong>'+(!isCompany&&isHotName(state,node.name)?'<span aria-hidden="true">🔥</span> ':'')+esc(node.name)
      +(!isCompany&&isHotName(state,node.name)?' <b class="mtm-hot-tag">오늘 HOT</b>':'')+'</strong>'
      +'<small>'+((isCompany?esc(node.code)+' · '+money(node.price)+'원':node.total+'개 종목 · 비교 가능 '+node.coverage+'개'))+'</small>'
      +'<span class="mtm-list-business" title="'+esc(business)+'">'+esc(business)+'</span></span>'
      +'<span class="mtm-list-value mtm-'+klass(node.rate)+'">'+pct(node.rate)
      +'</span></button>';
  }
  // ── 관계도(옵시디언 그래프 뷰 형태) ──
  // 분야(group)와 종목(stock)의 소속 관계만 그린다. 시세·분류·권한은 기존 state를 그대로 쓴다.
  var graphModulePromise=null;
  function ensureGraphModule(){
    if(global.MarketMapGraph)return Promise.resolve(global.MarketMapGraph);
    if(graphModulePromise)return graphModulePromise;
    graphModulePromise=new Promise(function(resolve,reject){
      var tag=document.createElement('script');
      tag.src='https://goodbyestarwars.github.io/tistory-ticker/js/market-map-graph.js?v=20270101-globe';tag.async=true;
      tag.onload=function(){global.MarketMapGraph?resolve(global.MarketMapGraph):reject(Error('graph unavailable'));};
      tag.onerror=function(){reject(Error('graph failed'));};document.head.appendChild(tag);
    }).catch(function(err){graphModulePromise=null;throw err;});
    return graphModulePromise;
  }
  function graphKeysOf(state,stock){
    if(state.mode==='business')return stock.tags;
    return [state.sector?stock.industry:stock.sector];
  }
  function graphData(state){
    var detail=!!(state.industry||state.category||state.search.trim());
    var byCode=Object.create(null);
    var extra=state.extraQuotes||{};
    Object.keys(extra).forEach(function(code){byCode[code]=extra[code];});
    state.quotes.forEach(function(q){if(q&&q.code)byCode[q.code]=q;});
    // 전체 개요는 표본이 아니라 분류된 모든 종목을 그린다(시세는 표본 먼저, 나머지는 이어서 조회).
    var stocks=detail?nodesOf(state)
      :(state.sector?scopeCandidates(state):state.candidates).map(function(row){return toStock(row,byCode[row.code],state.rs);})
        .filter(function(stock){return state.market==='ALL'||stock.market===state.market||stock.market==='미분류';});
    var groups=Object.create(null),order=[],nodes=[],links=[];
    stocks.forEach(function(stock){
      graphKeysOf(state,stock).forEach(function(key){
        if(!groups[key]){groups[key]={key:key,rows:[]};order.push(key);}
        groups[key].rows.push(stock);
      });
    });
    order.forEach(function(key){
      var g=groups[key],known=g.rows.filter(function(r){return r.rate!==null;});
      var rate=known.length?known.reduce(function(n,r){return n+r.rate;},0)/known.length:null;
      // 사업분야에 못 넣은 종목은 공식 업종 노드로 모으고, 같은 이름의 사업분야와 구분해 표시한다.
      var official=/^KRICS 업종 · /.test(key);
      var name=official?key.replace(/^KRICS 업종 · /,'')+' (KRICS 업종)':key;
      var hot=!official&&isHotName(state,key);
      nodes.push({id:'g:'+key,kind:'group',key:key,name:(hot?'🔥 ':'')+name,count:g.rows.length,rate:rate,cap:null,official:official,
        focus:key===state.category||hot,
        tip:name+' · 표시 종목 '+g.rows.length+'개'+(rate===null?'':' · 평균 오늘 '+pct(rate))});
      g.rows.forEach(function(stock){links.push(['g:'+key,'s:'+stock.code]);});
    });
    var seen=Object.create(null);
    stocks.forEach(function(stock){
      if(seen[stock.code])return;seen[stock.code]=1;
      nodes.push({id:'s:'+stock.code,kind:'stock',code:stock.code,name:stock.name,rate:stock.rate,cap:stock.cap,
        tip:stock.name+' · '+stock.code+' · 오늘 '+pct(stock.rate)+' · 시총 '+capText(stock.cap)});
    });
    // 지구본 왼쪽 위 표시: 전체에서는 국내 증시, 분야를 고르거나 검색하면 그 범위와 평균 등락률.
    var inside=detail||!!state.sector,known=stocks.filter(function(stock){return stock.rate!==null;});
    var average=known.length?known.reduce(function(n,stock){return n+stock.rate;},0)/known.length:null;
    var center={detail:inside,up:upLabel(state),name:state.search.trim()?'검색 결과':state.category||state.industry||state.sector||'국내 증시',
      note:inside?pct(average):(state.mode==='business'?'사업분야 ':'업종 ')+order.length+'개'};
    return {nodes:nodes,links:links,center:center};
  }
  // 지구본의 위로 가기 버튼을 누르면 갈 바로 위 단계의 이름. 맨 위면 빈 값.
  function upLabel(state){
    if(state.sector&&state.industry&&!state.search.trim())return state.sector;
    return state.search.trim()||state.category||state.sector||state.industry?'국내 증시':'';
  }
  function goUp(state){
    if(!upLabel(state))return;
    if(state.sector&&state.industry&&!state.search.trim())state.industry='';
    else{state.sector='';state.industry='';state.category='';}
    state.search='';
    var input=state.root.querySelector('[data-mtm-search]');if(input)input.value='';
    state.selectedCode='';state.page=0;state.groupPage=0;draw(state);load(state);
  }
  function selectGraphNode(state,node){
    if(!node)return;
    if(node.kind==='stock'){
      state.selectedCode=node.code;draw(state);
      var dialog=state.root.querySelector('[data-mtm-dialog]');
      if(!dialog.open)dialog.showModal();return;
    }
    var key=node.key;
    if(state.mode==='business'){
      if(state.category===key)return;
      state.category=key;state.sector='';state.industry='';
    }else if(!state.sector)state.sector=key;
    else if(!state.industry)state.industry=key;
    else return;
    state.search='';
    var input=state.root.querySelector('[data-mtm-search]');if(input)input.value='';
    state.selectedCode='';state.page=0;state.groupPage=0;draw(state);load(state);
  }
  function updateGraph(state){
    var host=state.root.querySelector('[data-mtm-graph]');
    if(!host)return;
    var globe=state.graphStyle==='globe';
    if(state.graph&&state.graphGlobe!==globe){state.graph.destroy();state.graph=null;}
    host.classList.toggle('is-globe',globe);
    if(!state.graph){
      if(!global.MarketMapGraph){
        if(state.graphStatus==='loading'||state.graphStatus==='error')return;
        state.graphStatus='loading';
        host.textContent='지도를 불러오는 중입니다.';
        ensureGraphModule().then(function(){state.graphStatus='ready';draw(state);},
          function(){state.graphStatus='error';state.view='scatter';draw(state);});
        return;
      }
      host.textContent='';
      state.graphGlobe=globe;
      state.graph=global.MarketMapGraph.create(host,{globe:globe,
        onSelect:function(node){selectGraphNode(state,node);},onUp:function(){goUp(state);},
        onZoom:function(percent){
          var out=state.root.querySelector('[data-mtm-zoom-label]');if(out)out.textContent=percent+'%';
        }
      });
    }
    state.graph.setData(graphData(state));
    state.graph.setSelected(state.selectedCode?'s:'+state.selectedCode:'');
    var label=state.root.querySelector('[data-mtm-zoom-label]');
    if(label)label.textContent=state.graph.snapshot().zoom+'%';
  }
  function syncChartView(state,view,lay,list){
    var root=state.root,graphView=state.view==='graph';
    var chart=root.querySelector('[data-mtm-chart]'),host=root.querySelector('[data-mtm-graph]');
    chart.hidden=graphView;host.hidden=!graphView;
    root.querySelectorAll('[data-mtm-scatter-only]').forEach(function(el){el.hidden=graphView;});
    root.querySelectorAll('[data-mtm-graph-only]').forEach(function(el){el.hidden=!graphView;});
    if(graphView){updateGraph(state);loadRestQuotes(state);return;}
    chart.innerHTML=svgMarkup(state,lay,list);
  }
  function quotedCount(state){
    var seen=Object.assign({},state.extraQuotes);
    state.quotes.forEach(function(q){if(q&&q.code)seen[q.code]=q;});
    return state.candidates.filter(function(row){return seen[row.code];}).length;
  }
  function draw(state) {
    var root=state.root,view=summary(state),graphView=state.view==='graph',
      lay=graphView?{points:[],missing:[]}:layout(view.nodes);
    var headline=state.search.trim()?'검색 결과':state.category||state.industry||state.sector||(state.mode==='business'?'사업분야 전체':'전체 산업');
    root.querySelector('[data-mtm-headline]').textContent=hotPrefix(state,headline)+headline;
    var overview=!state.sector&&!state.industry&&!state.category&&!state.search.trim();
    root.querySelector('[data-mtm-scope]').textContent=(state.catalogUnavailable?'상장 사전 조회 실패 · 현재 분류 ':'분류·상장 사전 ')+state.candidates.length+'종목 · 현재 시세 '+state.quotes.length+'종목 · 지도 '+view.valid.length+'개'+(overview?(graphView?' · 지도는 분류된 전체 종목 표시 · 시세 확인 '+quotedCount(state)+'종목':' · 전체 개요는 업종별 표본'):' · 선택 범위 '+view.rows.length+'종목');
    root.querySelector('[data-mtm-category]').innerHTML=categoryOptions(state);
    root.querySelector('[data-mtm-category-note]').textContent=state.mode==='business'
      ? '사업분야는 기존 섹터 목록과 기업개요의 명시적 핵심어에 따른 참고 분류입니다. 여러 분야에 속할 수 있으며, 미분류는 공식 업종으로 남깁니다. '+(graphView?'지도 전체 개요는 분류된 모든 종목을 표시하고 시세는 순차 조회합니다.':'전체 개요는 표본이며 분야 선택·검색은 전체 분류 종목을 대상으로 조회합니다.')
      : '기업의 구체적인 사업분야로 구분한 사이트 공통 세부 섹터입니다. 복수 사업은 참고 분류에 함께 표시하며 세분류 대기는 사업 근거 보완이 필요한 종목입니다. 전체 개요는 업종별 표본이며 업종을 선택하거나 종목을 검색하면 해당 종목을 조회합니다.';
    var companies=view.level==='종목',page=companies?(state.page||0):(state.groupPage||0);
    var pages=Math.max(1,Math.ceil(companies?view.rows.length/PAGE_SIZE:view.groupCount/GROUP_PAGE_SIZE)),pager=root.querySelector('[data-mtm-page-nav]');
    pager.hidden=pages===1;
    root.querySelector('[data-mtm-page-label]').textContent=(graphView?'오른쪽 목록 ':'')+(page+1)+' / '+pages+'쪽 · '+(companies?'쪽당 최대 '+PAGE_SIZE+'종목':view.groupCount+'개 분야를 '+GROUP_PAGE_SIZE+'개씩 표시');
    root.querySelector('[data-mtm-page="prev"]').disabled=!page;
    root.querySelector('[data-mtm-page="next"]').disabled=page+1>=pages;
    root.querySelector('[data-mtm-status]').textContent=state.taxonomyLoading?'사업분류·상장 사전 준비 중…':state.loading?'시세·일봉 확인 중…':state.snapshot==='loading'?'전체 종목 시세 새로 받는 중… '+(state.snapshotAt?'지금 표시 '+state.snapshotAt+' KST':''):state.restLoading?'전체 종목 시세 확인 중… '+state.restLoading:
      state.error||('시세 조회 '+(state.checkedAt||'미확인')+' KST · 과거 비교 기준일: 코스피 '
      + (state.rs&&state.rs.benchmarks&&state.rs.benchmarks.KOSPI&&state.rs.benchmarks.KOSPI.asOf||'미확인')
      + ', 코스닥 '+(state.rs&&state.rs.benchmarks&&state.rs.benchmarks.KOSDAQ&&state.rs.benchmarks.KOSDAQ.asOf||'미확인')
      + ' · 지도 위치는 장중 실시간 변화가 아닙니다');
    root.querySelector('[data-mtm-breadcrumb]').innerHTML=
      '<button type="button" data-mtm-nav="root">'+(state.mode==='business'?'사업분야 전체':'산업 전체')+'</button>'
      +(state.category?'<span>›</span><span>'+esc(state.category)+'</span>':'')
      +(state.sector?'<span>›</span><button type="button" data-mtm-nav="sector">'+esc(state.sector)+'</button>':'')
      +(state.industry?'<span>›</span><span>'+esc(state.industry)+'</span>':'');
    var list=view.level==='종목'?view.nodes.slice().sort(function(a,b){return (b.cap||0)-(a.cap||0);}):view.nodes.slice();
    syncChartView(state,view,lay,list);
    var missing=lay.missing.length;
    root.querySelector('[data-mtm-quality]').textContent=state.graphStatus==='error'
      ?'지도를 불러오지 못해 강약 좌표로 표시합니다. 새로고침 후 다시 시도해 주세요.'
      :missing?
      missing+'개 항목은 과거 자료가 부족해 지도에 표시하지 않았습니다. 오른쪽 목록에서 확인할 수 있습니다.':
      '';
    root.querySelector('[data-mtm-node-list]').innerHTML=list.length
      ?list.map(function(n,i){return nodeBusinessRow(state,n,i);}).join('')
      :'<p class="mtm-empty">선택한 조건에 해당하는 종목이 없습니다.</p>';
    var selected=view.rows.find(function(row){return row.code===state.selectedCode;});
    root.querySelector('[data-mtm-detail]').innerHTML=stockDetail(state,selected);
    root.querySelector('[data-mtm-list-title]').textContent=state.industry||state.category||state.search.trim()
      ? '회사 한눈에 보기 · 지도 번호 순서'
      : state.mode==='business'?'사업분야 · 포함 회사':state.sector ? '하위 업종 · 오늘 평균 등락률 순위' : '산업별 오늘 평균 등락률 순위';
    root.querySelector('[data-mtm-identify]').textContent=graphView&&state.graphStyle==='globe'
      ? (overview?'끌면 지구본이 돌아갑니다. 북쪽(위)일수록 오늘 평균 등락률이 높은 분야입니다. 큰 원은 분야, 둘레의 작은 점은 소속 종목이며, 큰 원을 누르면 그 분야의 종목이 열립니다.'
        :'끌면 지구본이 돌아갑니다. 북쪽(위)일수록 오늘 등락률이 높습니다. 종목을 누르면 회사 정보가 열리고, 왼쪽 위 버튼을 누르면 한 단계 위로 갑니다.')
      : graphView
      ? '큰 원은 분야, 작은 점은 종목입니다. 분야 색은 소속 종목의 오늘 평균 등락률(빨강 상승·파랑 하락)이고, 오른쪽 순위는 그 평균이 높은 순서입니다(시세 확인된 종목만 평균). 분야를 누르면 종목이 열립니다.'
      : state.industry||state.category||state.search.trim()
      ? '원 안 번호 = 회사 목록 번호 · 회사를 누르면 정보 창이 열립니다.'
      : '산업과 하위 업종을 선택하면 포함된 회사와 사업을 볼 수 있습니다.';
    root.querySelectorAll('[data-mtm-view]').forEach(function(b){b.setAttribute('aria-pressed',String(b.getAttribute('data-mtm-view')===(graphView&&state.graphStyle==='globe'?'globe':state.view)));});
    root.querySelectorAll('[data-mtm-market]').forEach(function(b){b.setAttribute('aria-pressed',String(b.getAttribute('data-mtm-market')===state.market));});
    root.querySelectorAll('[data-mtm-size]').forEach(function(b){b.setAttribute('aria-pressed',String(b.getAttribute('data-mtm-size')===state.size));});
    if(!graphView)updateViewport(state);
  }
  function scopeCandidates(state) {
    var rows=stocksOf(state);
    if(!state.sector&&!state.industry&&!state.category&&!state.search.trim())return chooseOverview(state.candidates);
    return rows.slice((state.page||0)*PAGE_SIZE,((state.page||0)+1)*PAGE_SIZE);
  }
  function categoryOptions(state) {
    var groups={};
    state.candidates.forEach(function(row){
      var keys=state.mode==='business'?row.tags:[JSON.stringify([row.sector,row.industry])];
      keys.forEach(function(key){groups[key]=(groups[key]||0)+1;});
    });
    var chosen=state.mode==='business'?state.category:(state.industry?JSON.stringify([state.sector,state.industry]):'');
    return '<option value="">'+(state.mode==='business'?'사업분야 전체':'세부 섹터 전체')+'</option>'+Object.keys(groups).sort(function(a,b){return a.localeCompare(b,'ko-KR');}).map(function(key){
      var label=state.mode==='business'?key:Array.from(new Set(JSON.parse(key))).join(' / ');
      var active=state.mode!=='business'&&JSON.parse(key)[1]===state.hot;
      return '<option value="'+esc(key)+'"'+(key===chosen?' selected':'')+'>'+(active?'🔥 ':'')+esc(label)+' · '+groups[key]+'종목'+(active?' (오늘 HOT)':'')+'</option>';
    }).join('');
  }
  // 2026-12-27 사용자 지시("종목표시 속도가 너무 느려"): 전종목 시세를 서버 묶음 하나로 받는다.
  // 묶음이 오래됐거나 채워지는 중이면 받은 만큼 먼저 그리고 다시 묻는다. 실패하면 기존 300종목 단위 조회로 돌아간다.
  function applySnapshot(state,body){
    var at={},extra=Object.assign({},state.extraQuotes);
    body.fields.forEach(function(name,i){at[name]=i;});
    body.rows.forEach(function(row){
      var quote={};body.fields.forEach(function(name){quote[name]=row[at[name]];});
      extra[quote.code]=quote;
    });
    state.extraQuotes=extra;
    state.snapshotAt=body.asOf?String(body.asOf).slice(11,19):'';
    state.quotes=state.quotes.map(function(q){return extra[q.code]||q;});
    if(state.quotes.length)state.checkedAt=state.snapshotAt;
  }
  function loadSnapshot(state){
    var api=global.NineAPI,tries=0,token=state.snapshotToken=(state.snapshotToken||0)+1;
    if(!api||!api.data){state.snapshot='failed';return;}
    state.snapshot='loading';
    state.snapshotReady=new Promise(function(resolve){
      function ask(){
        return api.data(api.vmUrl+'/market-atlas-quotes',{timeoutMs:8000,fetchOptions:{cache:'no-store'}}).then(function(body){
          if(token!==state.snapshotToken||!state.root.isConnected)return resolve(false);
          if(!body||!Array.isArray(body.rows)||!Array.isArray(body.fields)||body.fields.indexOf('code')<0)throw Error('snapshot response invalid');
          if(body.rows.length)applySnapshot(state,body);
          tries+=1;
          var again=body.refreshing&&tries<20;
          state.snapshot=again?'loading':body.rows.length?'ready':'failed';
          if(body.rows.length||!again)resolve(state.snapshot!=='failed');
          if(again)global.setTimeout(ask,body.complete?2500:1000);
          if(!state.taxonomyLoading)draw(state);
        }).catch(function(){
          if(token!==state.snapshotToken)return resolve(false);
          // 한 번이라도 받았으면 그 값과 조회 시각을 유지한다.
          state.snapshot=state.snapshotAt?'ready':'failed';resolve(!!state.snapshotAt);
          if(!state.taxonomyLoading)draw(state);
        });
      }
      ask();
    });
  }
  function scopeQuotes(state,codes){
    return (state.snapshotReady||Promise.resolve(false)).then(function(ok){
      if(ok)return codes.map(function(code){return state.extraQuotes[code];}).filter(Boolean);
      return global.NineAPI.domesticQuotes(codes,{scope:'market-atlas',fallback:false});
    });
  }
  // (예비 경로) 관계도 전체 개요: 표본(첫 조회) 밖 종목의 시세를 기존 공통 API 300종목 단위로 순차 조회한다(RS는 표본만).
  function loadRestQuotes(state){
    var api=global.NineAPI;
    if(state.snapshot==='loading'||state.snapshot==='ready')return;
    if(state.view!=='graph'||state.taxonomyLoading||state.loading||state.restRunning||state.restDone)return;
    if(state.sector||state.industry||state.category||state.search.trim())return;
    if(!api||!api.domesticQuotes)return;
    var have=Object.create(null);
    state.quotes.forEach(function(q){if(q&&q.code)have[q.code]=1;});
    var codes=state.candidates.map(function(r){return r.code;}).filter(function(c){return !have[c];});
    if(!codes.length||!state.quotes.length){state.restDone=!!state.quotes.length;return;}
    var chunks=[];for(var i=0;i<codes.length;i+=PAGE_SIZE)chunks.push(codes.slice(i,i+PAGE_SIZE));
    var token=state.restToken=(state.restToken||0)+1,done=0;
    state.restRunning=true;state.extraQuotes=state.extraQuotes||{};
    state.restLoading='0/'+chunks.length;draw(state);
    (function next(){
      if(token!==state.restToken||!state.root.isConnected){state.restRunning=false;return;}
      var chunk=chunks.shift();
      if(!chunk){state.restRunning=false;state.restDone=true;state.restLoading='';draw(state);return;}
      api.domesticQuotes(chunk,{scope:'market-atlas',fallback:false}).then(function(quotes){
        (Array.isArray(quotes)?quotes:[]).forEach(function(q){if(q&&q.code)state.extraQuotes[q.code]=q;});
      }).catch(function(){state.restFailed=(state.restFailed||0)+chunk.length;})
      .then(function(){
        if(token!==state.restToken)return;
        done+=1;state.restLoading=done+'/'+(done+chunks.length);draw(state);next();
      });
    })();
  }
  function load(state,force) {
    if(force){state.restToken=(state.restToken||0)+1;state.restRunning=false;state.restDone=false;state.restLoading='';state.restFailed=0;if(state.snapshot==='failed')state.extraQuotes={};loadSnapshot(state);}
    if(!state.root.isConnected)return;
    if(state.taxonomyLoading)return;
    if(state.loading){state.reload=true;return;}
    var api=global.NineAPI;
    if(!api||!api.domesticQuotes||!api.data){
      state.error='공통 API를 확인할 수 없습니다. 새로고침해 주세요.';draw(state);return;
    }
    var codes=scopeCandidates(state).map(function(s){return s.code;}),signature=codes.join(',');
    state.cache=state.cache||new Map();
    if(!force&&state.cache.has(signature)){
      var cached=state.cache.get(signature),newer=state.snapshotAt?state.extraQuotes:{};state.quotes=cached.quotes.map(function(q){return newer[q.code]||q;});state.rs=cached.rs;state.checkedAt=state.snapshotAt||cached.checkedAt;state.error=cached.error;draw(state);return;
    }
    if(!codes.length){state.quotes=[];state.rs=null;draw(state);return;}
    state.loading=true;state.error='';draw(state);
    var snapshot={quotes:[],rs:null,error:'',checkedAt:''};
    scopeQuotes(state,codes).then(function(quotes){
      snapshot.quotes=Array.isArray(quotes)?quotes:[];
      snapshot.checkedAt=state.snapshotAt||new Date().toLocaleTimeString('ko-KR',{hour12:false,timeZone:'Asia/Seoul'});
      var supported=codes.filter(function(code){return /^[0-9]{6}$/.test(code);});
      if(!supported.length)return;
      return api.data(api.vmUrl+'/market-atlas-rs?codes='+supported.join(','),{private:true,timeoutMs:15000,fetchOptions:{credentials:'include',cache:'no-store'}})
        .then(function(rs){if(!rs||!rs.benchmarks)throw Error('RS response invalid');snapshot.rs=rs;})
        .catch(function(){snapshot.error='과거 비교 자료를 불러오지 못했습니다. 회사 목록은 유지하며 임의 좌표는 표시하지 않습니다.';});
    }).catch(function(){snapshot.error='시세 조회에 실패했습니다. 네트워크를 확인하고 다시 조회해 주세요.';})
    .then(function(){
      state.loading=false;
      if(!snapshot.error){state.cache.set(signature,snapshot);while(state.cache.size>8)state.cache.delete(state.cache.keys().next().value);}
      if(signature===scopeCandidates(state).map(function(s){return s.code;}).join(',')){
        state.quotes=snapshot.quotes;state.rs=snapshot.rs;state.error=snapshot.error;state.checkedAt=snapshot.checkedAt;
      }
      draw(state);
      if(state.reload){state.reload=false;load(state);}
    });
  }
  function init(container,wics) {
    if(!container||container.__mtm)return;
    var state={root:container,candidates:chooseCandidates(wics),quotes:[],rs:null,taxonomyLoading:true,
      mode:'wics',category:'',page:0,groupPage:0,market:'ALL',sector:'',industry:'',search:'',size:'cap',zoom:1,viewX:0,viewY:0,
      selectedCode:'',loading:false,error:'',checkedAt:'',profiles:null,profileStatus:'loading',
      view:'graph',graphStyle:'globe',graph:null,graphStatus:''};
    container.__mtm=state;
    container.innerHTML='<main class="mtm" aria-label="대동여지도">'
      +'<header class="mtm-header"><div><span class="mtm-eyebrow">9PAY MARKET ATLAS</span>'
      +'<h1>길 위에는 신분도 없고 귀천도 없다</h1><p>사업분야별로 회사를 찾고 시장 흐름을 비교하세요.</p></div>'
      +'</header>'
      +'<div class="mt-hot-strip mtm-hot-strip" data-mtm-hot hidden></div>'
      +'<div class="mtm-toolbar"><div class="mtm-segments" role="group" aria-label="시장 구분">'
      +'<button type="button" data-mtm-market="ALL" aria-pressed="true">전체</button>'
      +'<button type="button" data-mtm-market="KOSPI" aria-pressed="false">KOSPI</button>'
      +'<button type="button" data-mtm-market="KOSDAQ" aria-pressed="false">KOSDAQ</button></div>'
      +'<label class="mtm-search-label"><span>업종·종목 검색</span><input type="search" data-mtm-search placeholder="종목명 / 코드 / 업종" autocomplete="off"></label>'
      +'<button type="button" class="mtm-refresh" data-mtm-refresh>자료 다시 조회</button></div>'
      +'<div class="mtm-category-bar"><label>분류<select data-mtm-mode aria-label="분류 방식"><option value="wics">사이트 공통 세부 섹터</option><option value="business">참고 사업분야·테마</option></select></label>'
      +'<label>분야<select data-mtm-category aria-label="사업분야 또는 공식 업종"></select></label></div><p class="mtm-category-note" data-mtm-category-note></p>'
      +'<div class="mtm-info"><span data-mtm-scope>표본 데이터 확인 중</span><span data-mtm-status>권한 확인 중</span></div>'
      +'<div class="mtm-path"><div data-mtm-breadcrumb></div></div>'
      +'<div class="mtm-layout"><div class="mtm-chart-card">'
      +'<div class="mtm-chart-top">'
      +'<div class="mtm-segments mtm-view-switch" role="group" aria-label="지도 보기 방식">'
      +'<button type="button" data-mtm-view="globe" aria-pressed="true">지구본</button>'
      +'<button type="button" data-mtm-view="graph" aria-pressed="false">관계도</button>'
      +'<button type="button" data-mtm-view="scatter" aria-pressed="false">강약 좌표</button></div>'
      +'<div class="mtm-chart-actions"><span class="mtm-legend-up">● 오늘 상승</span><span class="mtm-legend-down">● 오늘 하락</span>'
      +'<span class="mtm-legend-group" data-mtm-graph-only>● 분야(색 = 평균 등락률)</span>'
      +'<span class="mtm-zoom-group"><button type="button" data-mtm-zoom="out" aria-label="축소">−</button>'
      +'<output data-mtm-zoom-label>100%</output><button type="button" data-mtm-zoom="in" aria-label="확대">+</button>'
      +'<button type="button" data-mtm-zoom="reset" aria-label="지도 배율 초기화">초기화</button></span></div></div>'
      +'<p class="mtm-period-guide" data-mtm-scatter-only><strong>비교 기간</strong> 가로 250거래일(약 1년) · 세로 20거래일(약 1개월)<br>'
      +'20거래일 전→기준일, 250거래일 전→기준일의 전체 수익률을 각각 시장과 비교합니다. 예: 종목 +5%, 시장 +2%면 시장보다 3%p 우위입니다. 며칠 연속 우세했는지는 이 지도에서 계산하지 않습니다.</p>'
      +'<div class="mtm-graph" data-mtm-graph data-no-swipe hidden></div>'
      +'<div class="mtm-chart" data-mtm-chart data-no-swipe></div><p class="mtm-quality" data-mtm-quality></p>'
      +'<div class="mtm-page-nav" data-mtm-page-nav hidden><button type="button" data-mtm-page="prev">이전</button><span data-mtm-page-label></span><button type="button" data-mtm-page="next">다음</button></div>'
      +'<div class="mtm-guide"><span>휠·두 손가락으로 확대·축소 · 드래그로 돌리기·이동 · 초기화로 전체 보기</span><span>원이 클수록 시가총액이 큽니다.</span>'
      +'<span data-mtm-identify>회사를 선택하면 이름과 사업 내용을 볼 수 있습니다.</span></div>'
      +'<details class="mtm-method"><summary>계산 기준과 데이터 안내 <span aria-hidden="true">＋</span></summary>'
      +'<div class="mtm-method-body">가로축은 최근 250거래일, 세로축은 최근 20거래일의 시장 대비 초과수익률(RS)입니다.'
      +' 종목 수익률에서 해당 시장(KOSPI 또는 KOSDAQ) 지수 수익률을 뺀 값(%p)이므로, 시장보다 강하다고 반드시 주가가 오른 것은 아닙니다.'
      +' 산업·하위 업종 원은 자료를 확보한 종목의 단순 평균이며 공식 업종지수가 아닙니다.'
      +' 원 크기는 확인된 시가총액을 기준으로 합니다. 겹친 원은 보기 좋게 이동하고 실제 좌표에 선으로 연결합니다.'
      +' 지구본은 오늘 등락률이 높은 순서로 북쪽부터 놓은 것이며 실제 지리나 회사 위치와는 관계가 없고, 좌우 위치와 도는 움직임에는 뜻이 없습니다. 시세가 없는 항목은 회색으로 남쪽에 둡니다.'
      +' 관계도는 분야(큰 원)와 소속 종목(작은 점)의 연결을 그리며 위치 자체에는 수익률 의미가 없습니다. 여러 분야에 속한 종목은 테두리가 있는 점으로 두 분야를 이어 줍니다.'
      +' 과거 자료가 부족한 종목은 임의 값으로 채우지 않습니다.</div></details></div>'
      +'<aside class="mtm-side"><div class="mtm-side-card"><h2 class="mtm-side-heading" data-mtm-headline>전체 산업</h2><h2 class="mtm-list-heading" data-mtm-list-title>산업별 오늘 평균 등락률 순위</h2>'
      +'<p class="mtm-side-intro">회사명 아래에 실제 사업 소개를 표시합니다. 검색하지 않고 목록에서 바로 확인하세요.</p>'
      +'<div class="mtm-node-list" data-mtm-node-list></div></div>'
      +'</aside></div><dialog class="mtm-company-dialog" aria-label="회사 정보" data-mtm-dialog><button type="button" class="mtm-dialog-close" data-mtm-close aria-label="회사 정보 닫기">×</button><div data-mtm-detail></div></dialog>'
      +'<footer class="mtm-footer">사업분야는 기존 섹터 목록과 기업개요의 명시적 사업 핵심어 기반 참고 분류로 중복 소속될 수 있습니다. 기본 섹터는 기업개요와 명시 지정에 기반한 참고 사업분야입니다. 공식 KRICS 분류는 별도 원자료로 보존합니다. 미국 GICS 11개 섹터와 일대일로 같지 않습니다.'
      +' 지도 위치는 저장된 과거 자료를 기준으로 하며 오늘 주가 등락과 갱신 시각이 다를 수 있습니다.'
      +' 제공되지 않은 가격·거래대금은 추정하지 않습니다. 주문·자동매매와 연결되지 않습니다.</footer></main>';
    container.addEventListener('click',function(event){
      var b=event.target.closest&&event.target.closest('button,[data-mtm-node]');if(!b)return;
      if(b.hasAttribute('data-mtm-close')){container.querySelector('[data-mtm-dialog]').close();}
      else if(b.hasAttribute('data-mtm-market')){state.market=b.getAttribute('data-mtm-market');state.selectedCode='';state.groupPage=0;draw(state);}
      else if(b.hasAttribute('data-mtm-nav')){
        if(b.getAttribute('data-mtm-nav')==='root'){state.sector='';state.industry='';state.category='';}
        else state.industry='';
        state.selectedCode='';state.zoom=1;state.page=0;state.groupPage=0;draw(state);load(state);
      }else if(b.hasAttribute('data-mtm-node'))selectNode(state,b.getAttribute('data-mtm-node'));
      else if(b.hasAttribute('data-mtm-list-node'))selectNode(state,b.getAttribute('data-mtm-list-node'));
      else if(b.hasAttribute('data-mtm-view')){var next=b.getAttribute('data-mtm-view');state.view=next==='globe'?'graph':next;if(next!=='scatter')state.graphStyle=next;draw(state);}
      else if(b.hasAttribute('data-mtm-zoom')){
        var zoomAction=b.getAttribute('data-mtm-zoom');
        if(state.view==='graph'&&state.graph){
          if(zoomAction==='reset')state.graph.reset();else state.graph.zoomBy(zoomAction==='in'?1.2:1/1.2);
        }
        else if(zoomAction==='reset'){state.zoom=1;state.viewX=0;state.viewY=0;updateViewport(state);}
        else zoomAt(state,zoomAction==='in'?1.2:1/1.2);
      }
      else if(b.hasAttribute('data-mtm-page')){var field=summary(state).level==='종목'?'page':'groupPage';state[field]+=b.getAttribute('data-mtm-page')==='next'?1:-1;state.selectedCode='';draw(state);load(state);}
      else if(b.hasAttribute('data-mtm-refresh'))load(state,true);
    });
    bindChartTouch(state,container.querySelector('[data-mtm-chart]'));
    container.querySelector('[data-mtm-chart]').addEventListener('wheel',function(e){
      if(e.ctrlKey||e.metaKey||!e.deltaY)return;
      var svg=this.querySelector('svg');if(!svg)return;
      var bounds=svg.getBoundingClientRect();if(!bounds.width||!bounds.height)return;
      e.preventDefault();
      var delta=e.deltaY*(e.deltaMode===1?16:e.deltaMode===2?bounds.height:1);
      zoomAt(state,Math.exp(-Math.max(-120,Math.min(120,delta))*.002),
        {x:(e.clientX-bounds.left)/bounds.width,y:(e.clientY-bounds.top)/bounds.height});
    },{passive:false});
    container.addEventListener('keydown',function(e){
      if((e.key==='Enter'||e.key===' ')&&e.target.hasAttribute('data-mtm-node')){
        e.preventDefault();selectNode(state,e.target.getAttribute('data-mtm-node'));
      }
    });
    var searchTimer;
    container.querySelector('[data-mtm-search]').addEventListener('input',function(e){
      state.search=e.target.value;state.sector='';state.industry='';state.category='';state.selectedCode='';state.page=0;state.groupPage=0;draw(state);
      global.clearTimeout(searchTimer);searchTimer=global.setTimeout(function(){load(state);},400);
    });
    container.querySelector('[data-mtm-mode]').addEventListener('change',function(e){
      state.mode=e.target.value;state.sector='';state.industry='';state.category='';state.page=0;state.groupPage=0;state.selectedCode='';draw(state);load(state);
    });
    container.querySelector('[data-mtm-category]').addEventListener('change',function(e){
      state.category='';state.sector='';state.industry='';state.page=0;state.groupPage=0;state.selectedCode='';
      if(state.mode==='business')state.category=e.target.value;
      else if(e.target.value){var key=JSON.parse(e.target.value);state.sector=key[0];state.industry=key[1];}
      draw(state);load(state);
    });
    var dialog=container.querySelector('[data-mtm-dialog]');
    dialog.addEventListener('click',function(e){var r=dialog.getBoundingClientRect();if(e.target===dialog&&(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom))dialog.close();});
    dialog.addEventListener('close',function(){var code=state.selectedCode;state.selectedCode='';draw(state);var back=container.querySelector('[data-mtm-list-node="'+code+'"]');if(back)back.focus();});
    draw(state);
    loadSnapshot(state);
    loadHot(state,wics);
    Promise.all([assetOr(ensureBusinessCategories(),{}),assetOr(loadCompanyDescriptions(state),null),assetOr(ensureListingCatalog(),{map:{},etfs:[],unavailable:true})]).then(function(values){
      if(state.profileStatus==='loading')state.profileStatus='error';
      state.catalogUnavailable=!!values[2].unavailable;
      state.candidates=chooseCandidates(wics,values[0],state.profiles,values[2].map,values[2].etfs);state.taxonomyLoading=false;draw(state);load(state);
    });
  }
  // 증시온도와 같은 HOT 줄을 지도 위에 두고, 누르면 그 공통 섹터를 연다(분야 선택과 같은 경로).
  function loadHot(state,wics){
    var hs=global.NineHotSector,strip=state.root.querySelector('[data-mtm-hot]');
    if(!hs||typeof hs.load!=='function'||!strip)return;
    hs.load().then(function(row){
      var raw=String(row&&row.industry||''),related=hs.relatedIndustry?hs.relatedIndustry(raw,wics,row&&row.hot_stock):raw;
      var found=state.candidates.find(function(c){return c.industry===related;});
      state.hot=hs.isHot(row)?related:'';
      state.hotParent=found&&found.sector;
      hs.render(row,strip,function(hot){
        // 분야 선택 목록과 같은 [sector, industry] 짝으로 연다(세부 섹터 이름 우선, 없으면 상위 섹터).
        var name=related,match=state.candidates.find(function(c){return c.industry===name;})||state.candidates.find(function(c){return c.sector===name;});
        if(!match)return;
        if(state.mode!=='wics'){state.mode='wics';var mode=state.root.querySelector('[data-mtm-mode]');if(mode)mode.value='wics';}
        var input=state.root.querySelector('[data-mtm-search]');if(input)input.value='';
        state.search='';state.category='';state.sector=match.sector;state.industry=match.industry===name?name:'';
        state.page=0;state.groupPage=0;state.selectedCode='';draw(state);load(state);
        var card=state.root.querySelector('.mtm-chart-card');if(card&&card.scrollIntoView)card.scrollIntoView({behavior:'smooth',block:'start'});
      });
      if(found&&raw!==related){
        var label=strip.querySelector('.mt-hot-name');
        if(label)label.textContent=(row.hot_stock ? row.hot_stock.name+' · ' : '')+raw+' · 관련 분야 '+found.sector+' / '+related;
      }
      draw(state);
    }).catch(function(){/* HOT 자료가 없으면 지도는 그대로 둔다 */});
  }
  global.MarketMap={init:init,chooseCandidates:chooseCandidates,grouped:grouped,getRS:getRS,layout:layout,nodesOf:nodesOf,
    viewport:viewport,zoomAt:zoomAt,businessSummary:businessSummary,businessLine:businessLine,nodeBusinessRow:nodeBusinessRow,businessTags:businessTags,scopeCandidates:scopeCandidates,graphData:graphData};
})(window);
