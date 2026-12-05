
## 2026-12-02 홈 평일 국내 화면 전환 08:00→07:00
- 사용자 요청: "평일은 07:00시로 바꿔", "월요일만 06:00시".
- 변경: `js/skin-shell.js` `HOME_DOMESTIC_START_KST_MINUTES` M(8)→M(7)(화~금 미국→국내 홈 화면). 월요일 06:00·국내→미국 21:00·토요일/공휴일 규칙은 그대로. 거래소 개장 시각이나 VM 뉴스 기본 시장은 바꾸지 않음.
- 검증: `test_market_hours.py` 홈 경계 사례를 07:00으로 고치고 40건 직접 실행 일치(같은 파일 pytest는 Windows 명령줄 길이 WinError 206으로 기존부터 실행 불가). `test_ui_ia.py` 해당 테스트는 기존 낡은 `M(20)` 단언으로 master에서도 실패.

이전 항목 보관: [원문](history/WORK_HISTORY_2026-12-05-sector-archive.md)

## 2026-12-02 경제이야기 한눈에 보기 전수 개정
- 푸터의 이야기 20개와 금융용어사전에서 연결되는 주식·경제·절세 하위 챕터까지 학습 HTML 47개를 검토했다. 생활 속 숫자로 개념을 설명하고 비교표 48개와 그래프 11개를 추가했다.
- 한국거래소·넥스트레이드 체결과 접수 시간, 이동평균과 실제 체결 평균, ETF 순자산가치, 2026년 카드 소득공제와 증권거래세, 혼인세액공제와 예금보호를 보완했다. 기존 카드·스크롤 양식과 스타일을 재사용하고 전체 검색 색인을 다시 만들었다.
- 검증은 학습 테스트 14개, 모바일 홈 카드 테스트, 전체 학습 URL·기존 앵커·스타일 비교, 모바일·PC 렌더링에서 했다. 배포 대상은 master → GitHub Pages 정적 파일이다.

이전 항목 보관: [원문](history/WORK_HISTORY_2026-12-05-sector-archive.md)
추가 보관: [홈 평일 화면 전환 원문](history/WORK_HISTORY_2026-12-05-briefing-archive.md)

## 2026-12-02 호가창 한 줄 요약
- 사용자 요청: 호가창 설명의 "한 줄 요약을 넣어줘".
- 변경: `js/order-book.js` `bookOneLine`이 배지와 같은 판정(호가 역상 `IMBALANCE_RATIO`, `findWallCandidate` 벽·허수 의심 제외, `sweepOrderAmount` 5천만원 소화, 최근 체결 유무)으로 결론 한 줄을 만들어 배지 위 `#obOneLine`에 표시. 국내 호가만, 미국 호가창은 비움. `css/order-book.css` 옅은 패널(다크 `--dk-inner`), `css/stock-search.css` 격자 전체 폭. 방향 예측·주문·검색기와 연결 없음.
- 검증: 새 `test/test_order_book_one_line.js`(스크린샷과 같은 모양·균형 호가·한쪽 전멸), 기존 depth_visibility·trade_direction·wall-evidence·`test_order_book.py` 8건 통과, JS 구문·U+FFFD 0. `test_stock_search_orderbook_layout.js`는 로컬 playwright 없음으로 미실행.

추가 보관: [기간 추이 작업 보관](history/WORK_HISTORY_2026-12-05_archive.md)

## 2026-12-02 종목검색 지수 차트 그림 계정 저장
- 사용자 요청: "지수차트도 저장하게 하면 문제가 생기나?" → "바꿔".
- 변경: `js/stock-search.js` 지수 바로가기 차트(KOSPI·KOSDAQ·미국 지수)의 그리기 `sync: false` → `indexTimeframe !== 'minute'`. 종목 차트와 같은 공통 `chart-drawing.js` 계정 저장(브라우저 저장 우선, 로그인 시 /chart-drawings, 서버에 없으면 이 브라우저 그림을 한 번 올림). 저장 이름 `INDEX_V2_<지수>`·브라우저 키 그대로. 시장지표·선물 화면 차트는 범위 밖이라 그대로.
- 검증: 서버 `chart_drawings` 코드 형식(영숫자·밑줄 20자)·주기(day/week/month)·계정당 600행 한도와 대조. 미확인: 로그인 계정 실제 저장 왕복(테스트 브라우저 미로그인).

## 2026-12-02 증시온도 마감 카드 저녁 8시 '미집계' 해소
- 사용자 요청: "증시온도인데 왜 미집계야?" → "고쳐". 원인: 마감 카드 기준일이 20:00에 오늘로 바뀌는데 오늘 종목 일봉·검색기 결과를 만드는 저녁 배치(dailyscan)는 20:10 시작이라, 그 사이 지수 등락률만 나오고 나머지가 미집계.
- 변경: `scripts/cloud-vm/market_temp_extras.py` `close_overview` 추가(오늘 종목 일봉이 없으면 시장 카드, 오늘 검색기 결과가 없으면 검색기 카드만 직전 거래일 집계로 표시, 각 카드 asOf로 날짜 표시), 시장 집계 캐시를 날짜별로. `market_temp.py`는 이 함수를 쓰고 이력은 오늘 것만 저장(직전일 자료를 오늘 날짜로 저장하지 않음).
- 검증: `test_market_temp_close_overview.py` 새 사례 포함 통과. `test_market_temp*.py` 실패 16건은 master와 동일(기준선). 운영 확인은 다음 20:00~배치 완료 구간.

## 2026-12-02 마켓 브리핑 목록: 옛 화면 깜빡임 제거
- 사용자 요청: "불러오기 전에 전 css 화면을 불러와 code flow 체크". 실측(운영, 캐시): 0.4초 원본 카드 → 1.6초 skin-main이 옛 가로 선반으로 옮김 → 1.9초 기록실 JS·CSS 요청 → 2.2초 색인 요청(JS 받은 뒤 직렬) → 2.4초 스토리보드.
- 변경: `style.css` 이 카테고리(og:title 메타로 판별)에서 `html.ba-settled` 전까지 원본 카드·선반·페이지 번호를 가림(4초 뒤 자동 해제). `js/briefing-archive.js` 그리기 완료·원본 목록 복귀 시 `ba-settled`, skin-main이 먼저 받은 색인 요청 재사용. `js/skin-main.js` 색인을 기록실 JS와 동시에 요청, 모듈 실패·빈 목록이면 즉시 해제, 기록실 `?v=20261202-no-flash`.
- 검증: 아래 PR 본문·운영 측정.
