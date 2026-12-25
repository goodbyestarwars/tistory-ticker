const vm=require('vm'),fs=require('fs'),assert=require('assert');
const w={KRX_MAP:{'에코프로':'086520','에코프로머티':'450080'},SECTOR_MAP:{'코스피 3대장':[{code:'086520'}],'2차전지':[{code:'086520'},{code:'450080'}],'소재':[{code:'450080'}]}};
vm.runInNewContext(fs.readFileSync('js/news-stock-matcher.js','utf8'),{window:w,document:{},Map,Set});
const article={title:'에코프로 그룹주, 에코프로머티 20%대 상승'};
assert.deepEqual(Array.from(w.NineNewsStocks.relatedSectors(article)),['2차전지','소재']);
assert.deepEqual(Array.from(w.NineNewsStocks.relatedSectors({title:'기업 언급이 없는 일반 뉴스'})),[]);
assert.deepEqual(Array.from(w.NineNewsStocks.relatedSectors({title:'에코프로',krSectors:['2차전지','2차전지']})),['2차전지']);
assert.equal(w.NineNewsStocks.relatedStocks(article).length,2);
const rs=t=>Array.from(w.NineNewsStocks.relatedSectors(typeof t==='string'?{title:t}:t));
// 2026-11-21: 기업 언급이 없어도 제목에 적힌 산업 키워드는 관련 분야로 표시(등장 순서, 중복 제거, 최대 4개)
assert.deepEqual(rs('"반도체 살 돈도 빚 갚는 데 쓸 수도"…AI 기업 상장의 역설'),['반도체','AI']);
assert.deepEqual(rs('인공지능 칩 수요에 반도체 장비주 강세'),['AI','반도체']);
assert.deepEqual(rs('HBM 수요 확대, 데이터센터 전력망 투자 늘어'),['반도체','데이터센터','전력/에너지']);
assert.deepEqual(rs('AI반도체 배터리 자동차 조선업 원전 제약 정유 (초과분은 4개까지)'),['AI','반도체','2차전지','자동차']);
assert.deepEqual(rs('Taiwan Airways said strong sales'),[]);                 // 단어 속 'ai'는 AI가 아니다
assert.deepEqual(rs('조선일보 보도: 북조선 관련 소식'),[]);                      // 조선일보·북조선은 조선업이 아니다
assert.deepEqual(rs('에코프로 배터리 증설'),['2차전지']);              // 기업 분류와 같은 분야는 중복 표시하지 않는다
assert.deepEqual(rs({title:'AI 기업 상장',krSectors:['반도체']}),['반도체','AI']); // 서버 제공 분류가 먼저
// 2026-11-21 확장: SECTOR_MAP 분야명 전반 + 대표 글로벌 반도체·AI 기업명
assert.deepEqual(rs('엔비디아 실적 호조…AI 반도체 수요'),['반도체','AI']);
assert.deepEqual(rs('Anthropic의 혼란스러운 거래 데뷔를 둘러싼 책임 공방'),['AI']);
assert.deepEqual(rs('로봇 산업 투자 확대, 우주항공 발사체 수주'),['로봇','우주항공']);
assert.deepEqual(rs('석유화학 업황 부진'),['화학']);                          // 석유화학은 정유가 아니라 화학
assert.deepEqual(rs('국제유가 급등, 정유주 강세'),['석유/정유']);
assert.deepEqual(rs('K팝 엔터사 실적, 리츠 배당 확대'),['연예기획사','리츠','배당·자사주']);
assert.deepEqual(rs('스테이블코인 발행 확대에 증권사 주목'),['IT/스테이블코인','증권']);
assert.deepEqual(rs('SMR 원전 수주, 태양광 풍력 확대'),['신재생/원자력']);
assert.deepEqual(rs('5G 통신사 요금제'),['통신']);
assert.deepEqual(rs('건설적인 논의가 이어졌다'),[]);                           // 건설적 ≠ 건설업
assert.deepEqual(rs('식품의약품안전처 발표'),[]);                              // 식품의약품안전처 ≠ 식품업
assert.deepEqual(rs('연합뉴스 통신 기사 모음'),[]);                            // 통신사(通信社) 아닌 일반 단어
assert.deepEqual(rs('Samsung said the deal is paid in full'),[]);            // 단어 속 AMD/AI 아님(paid·said)
// 2026-12-26: 본문 발췌까지 보고, 산업이 아닌 시황 기사는 시장 주제로 표시한다(실제 기사 문구).
Object.assign(w.KRX_MAP,{'삼성전자':'005930','SK하이닉스':'000660','키움증권':'039490','두산':'000150','두산에너빌리티':'034020','우리로':'046970','YTN':'040300'});
w.KRX_MAP=Object.assign({},w.KRX_MAP);
w.StockSearchPanel={knownUsStocks:()=>[{symbol:'NVDA',name:'엔비디아',aliases:'엔비디아 nvidia'},{symbol:'ANT',name:'앤트로픽',aliases:'앤트로픽 anthropic'},{symbol:'CBRS',name:'세레브라스 시스템즈',aliases:'세레브라스 cerebras'}]};
const st=(title,description)=>Array.from(w.NineNewsStocks.articleStocks({title,description}),s=>s.name);
assert.deepEqual(st('세레브라스, 고점 대비 66% 급락','◇ 엔비디아·마이크로소프트와 협력'),['세레브라스','엔비디아']);
assert.deepEqual(st('앤트로픽 상장 후 최고가…스페이스X 시총 추격'),['앤트로픽','스페이스X']);
assert.deepEqual(st('GM, 3년간 주가 152% 상승'),['GM']);
assert.deepEqual(st('자사주 매입 100조 시대…85%는 삼전닉스').sort(),['SK하이닉스','삼성전자']);
assert.deepEqual(st('삼성전자에 쏠린 뭉칫돈','삼성전자와 SK하이닉스 등 일부 종목에 집중'),['삼성전자','SK하이닉스']);
assert.deepEqual(st('두산에너빌리티 원전 수주'),['두산에너빌리티']);      // 긴 이름 속 '두산'은 버린다
assert.deepEqual(st('코스피 내년 전망은?','키움증권은 하반기 증시 반등을 예상했다'),[]);  // 전망을 말한 증권사
assert.deepEqual(st('키움증권 주가 급등, 실적 전망 상향'),['키움증권']);
assert.deepEqual(st('증시 마감','우리로 돈이 몰렸다. YTN 보도'),[]);
assert.deepEqual(rs('연말연시 뉴욕 증시에 산타가 올까요'),['미국 증시']);
assert.deepEqual(rs({title:'국민연금, 내년 국내 주식 비중 상한 24.8%…환 헤지 조치'}),['연기금','국내 증시','환율']);
assert.deepEqual(rs({title:'반년새 3145兆 증발',description:'올해 코스피는 반 토막을 겪었다. 주요 증권사들이 전망을 냈다.'}),['국내 증시']);
assert.deepEqual(rs('증권사 코스피 전망의 오차…9,300 돌파'),['국내 증시']);
assert.deepEqual(rs('China stocks fall as tighter US chip curbs hit sentiment'),['반도체','중국 증시']);
assert.deepEqual(rs('Oil steady as Iran fears ease'),['석유/정유']);
assert.deepEqual(rs('유가증권시장 공시'),[]);
console.log('news business-sector badges: explicit companies only, provided metadata, dedup, curated group excluded PASS');
