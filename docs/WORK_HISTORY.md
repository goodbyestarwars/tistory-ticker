## 2026-12-17 KST 종목 메뉴 '지수 비교' 추가

- 목적: 코스피·코스닥·나스닥·S&P500을 골라 한 차트에서 시작일 대비 등락률 비교(사용자 지시).
- 변경: `js/index-compare.js` 신규(SVG 정규화 선 차트, 1M~5Y, 휴장일은 직전 종가 연결), `js/stock-search.js`가 `?tool=index-compare`일 때 이 모듈을 붙임, `js/skin-menu.js` 종목 하위 메뉴·아이콘 추가. 데이터는 기존 Pages 5년 일봉 이력(`market-history.js`) 재사용, 새 API 없음.
- 검증: node --check 3파일, 로컬 정적 서버에서 실데이터 렌더 확인(1Y 코스피 +24.85%, 나스닥 +3.94%, S&P500 +5.13%, 기준 2026-12-11).
- 후속: 페이지 제목과 겹치던 본문 '지수 비교' 제목(h2) 삭제(사용자 지적).
- 배포: master → Pages. 미완료: 운영 화면 실측, 이력은 Pages 갱신 주기만큼 늦을 수 있음.
## 2026-12-17 KST Markdown 문서 정리
- Markdown 294개 전수 확인, 보관 문서의 깨진 상대 링크 47곳 복구.
- 최근 이력 185건 중 136건을 [보관본](history/WORK_HISTORY_2026-12-04_2026-12-11_rollover.md)으로 옮겨 이번 기록 포함 50건 유지.
- 루트 README·전체 문서 색인·이력 색인 추가, 스킨 과거 기록 안내 정정.
- 검증: 문서 상대 링크 대상 존재·UTF-8 손상문자·보관 전후 본문 보존 확인. 문서 전용 브랜치, 운영 실행 상태 확인은 범위 밖.

## 2026-12-16 KST 시장 이야기 글 최종 CSS 정리(장평·문단 간격·!important 축소)
- 목적: 사용자 "본문 장평·문단 간격 다시 보고 최종 CSS, skill로 되어 있나, !important 쓰지 말라고 했는데".
- 측정(변경 전): 장평 100%·자간 -.01em·24px/1.8은 맞았으나 문단 아래 여백이 글마다 4·7·12·14·17px로 제각각(인라인 스타일·글 안 `<style>`).
- 변경: `css/briefing-post.css`를 날짜별 덧쓰기 구조에서 구역별 한 벌(토큰·본문·제목·상자·표·그래프·출처·폭·SKT 배치·예외)로 재작성, `!important` 95 → 15(맨 끝 `@layer np.np.flat` 글꼴·제목 굵기·모바일 제목 크기만). 문단 간격 1em(PC 24px·모바일 17px), li .4em. `js/skin-main.js`가 문단 인라인 여백·줄간격, 표 칸 정렬·크기, 표 감싼 상자·차트 상자 인라인 여백, 티스토리 `data-ke-size`·`data-ke-list-type`을 화면에서만 뗌. CSS `?v=20261216-final`. 스킬 `skt-scroll-reading`에 최종 수치·!important 규칙 기록.
- 검증: 운영 글 1270·1277·1310·1311·1312·1315·1319·1320에 브랜치 CSS/JS 주입, 변경 전후 계산 스타일 비교. 1440px 본문 문단 전부 24px·간격 24px·자간 -0.24px·글머리 0, 375px 17px·간격 17px·표/그래프 넘침 0·제목 26px. 의도 외 차이(출처 글자·Q번호 색·차트 캡션) 발견 후 수정.
- 배포: master → Pages. 미완료: 다크 모드 실물 육안 확인.

## 2026-12-16 KST 모바일 캘린더 오늘 일정 1열
- 목적: 사용자 모바일 캡처 — 오늘의 일정 2열(#1055) 칸이 폰에서 약 168px라 종목명·공시명이 한두 글자씩 꺾임.
- 변경: `css/stock-calendar.css` 720px 이하에서 `.sc-today-rows`·`.sc-today-extra` 1열, 접힌 나머지 묶음은 전체 폭. PC 2열 유지.
- 검증: 운영 /page/stock-calendar 375px에 규칙 주입 → 열 168px×2 → 343px×1, 문서 폭 375. 배포: master → Pages.

## 2026-12-16 KST 시장 이야기 글 공통 CSS 재점검(목차·장식 삭제·그래프 폭·출처 접기)
- 목적: 사용자 "이야기 시리즈 css 안 먹은 게 보여"(1315·1312·1310·1319 첨부). 마켓 브리핑 30건 원문 구조 조사 결과 h2만 찾는 목차가 글 절반에서 안 생김.
- 변경: `js/skin-main.js` buildSectionLayout이 h2 → section/div 안 h2 → 칸 하나 표 → h3 → 굵은 번호 줄 순으로 단락 제목을 찾음(출처 탐색이 root를 바꿔도 본문 뿌리 유지). 제목 앞 번호(1. ②)는 `.nbp-hnum`으로 숨김(Q번호 유지), 출처는 같은 모양의 `<details>` 접기, 그림 상자의 620px 고정 폭 해제. `css/briefing-post.css`: 언급 종목 상자·티스토리 점 구분선·글머리 동그라미·카드 바깥 테두리·제목 막대 삭제, 그래프·그림 100%, 표 PC 15px·모바일 12.5px 줄바꿈으로 본문 폭에 맞춤. CSS `?v=20261216-toc-all`.
- 검증: 운영 글에 브랜치 CSS/JS 주입 1440px — 1270·1275·1278·1309~1312·1315·1318~1320 모두 목차 생성(4~13개), SVG 755px/본문 779px, 출처 접힘. 375px — 1310·1311·1312·1318·1275·1320 표 넘침 0·문서 폭 375. 언급 상자 숨김은 가짜 상자로 선택자 확인(운영에서 상자 미표시 상태라 실물 미확인).
- 배포: master → Pages. 미완료: 배포 후 실제 글 재확인, 1300·1277처럼 제목이 없는 글은 목차 없이 한 단 유지.
- 후속(사용자 "목차는 왼쪽, 폰트 사이즈만 맞춰, 왼쪽 정렬"): 목차가 안 생기는 글(1277)은 1440px 상자 왼쪽 860px 한 단, 큰 제목 40px·본문 24px·단락 제목 18px·표 15px로 목차형 글과 맞춤(`?v=20261216-nolayout`). 1440px 운영 글 주입 측정 확인. 1304는 출처가 없는 글이라 접기 대상 아님.

## 2026-12-16 KST 개별 HOT 종목의 로테이션 연결
- 개별 HOT에서 해당 종목의 세부 업종으로 직접 연결. 삼성전자·한화오션·비에이치아이·에이비엘바이오 분류 및 Oracle 12.15 종가 로테이션 기록 확인.
- 검증: 4종목 분류 및 모바일 HOT 연동. master → Pages.

## 2026-12-16 KST 장중 HOT 선정과 표 순위 기준
- 최근 5개 수집 거래일의 같은 5분 구간을 비교하고 최소 3일이 있는 종목으로 계산. 섹터는 1.5배·100억원 이상 및 상승 종목 과반(최소 2종목). 개별 후보는 상승·30억원 이상이며 동시간 이력이 부족하면 절대 거래대금 기준으로 표시.
- 순위표는 거래대금/거래량 전환과 순위권 밖 HOT을 지원. 개별 HOT은 소속 업종을 로테이션과 연결. 전일 로테이션 단계 유지.
- 서버 회귀 30건, 모바일 연동 및 UTF-8 검사 통과. master에서 Pages와 Oracle 배포 경로를 사용.

## 2026-12-16 KST 항공운송 HOT과 모바일 대동여지도
- 거래대금 상위 10개 밖의 HOT은 서버 amount_rank로 추가 표시. 분류 연결은 공통 업종 구성의 과반이 속한 세부 업종만 사용. 항공운송 → 운송·물류 / 항공사로 연결하고 로테이션 중립 점도 강조.
- 관계도 터치 이동과 핀치 중심 이동, 강약 좌표 확대·이동 및 로테이션 확대 후 터치 이동. PC 노드 드래그 유지.
- 검증: 터치 에뮬레이션 Edge 390px, 예시 13위 및 항공사 중립 표시, 그래프 구성·추가 시세·UTF-8 통과. 기존 test_market_map, test_market_map_zoom, test_rotation_side_layout은 변경 전후 동일하게 문구·축·색상 기대값 불일치.
- 로컬 브랜치 검증. Pages 배포와 로그인한 실제 기기 확인은 미완료. 서버 및 skin.html 변경 없음.

## 2026-12-13 KST 홈 달력 원형 배지
- 변경: 달력에 시계·날씨와 같은 지름의 공통 원형 배지를 적용하고 월 표시와 고리를 원 안에 배치. 다크 모드 주말 색상은 기존 테마 토큰 사용.
- 검증: 모바일 미리보기 375px, 홈 계약 및 UTF-8 검사.
- 배포: master → Pages.

## 2026-12-12 KST 모바일 종목 차트 첫 표시 기간 보정 + 모바일 자가 확인 페이지

## 2026-12-13 KST 검색기: 눌림·재돌파를 단순형(20일선 재돌파 & 60일선 상승)으로 교체

- 목적: 사용자 "기본으로 돌아가자" - 메뉴 7개를 조건 1~2개 단순형과 같은 자료·매도 규칙으로 비교, 단순형이 나은 눌림·재돌파만 교체(승인 "응"). 관찰 전용.
- 변경: `js/auto-wave.js` `maRebreakOf`, `scripts/cloud-vm/shape_scan.js`(메뉴 `maRebreak`·exit-mr1), `shape_scan.py`(그룹·추적 키·exitTracking), `exit_plan.py` `MAREBREAK_RULES`, `js/pattern-scan.js`(중장기 메뉴 교체·설명·성적·추적 카드, 기존은 "이전 눌림·재돌파"로 숨김·보존), `scripts/research/simple_vs_current.py`, 테스트. 상세 SCN-20261213-MAREBREAK.
- 검증: `test_ma_rebreak.js`·`test_breakout_edges.js`·`test_scanner_groups.js` 등 검색기 node 테스트 통과, `test_shape_selection.py`·`test_exit_plan.py` 27 passed(기준선과 동일).
- 배포: master 병합 시 Pages·VM 자동. 첫 실제 후보는 다음 평일 20:10 스캔.
- 미완료: 운영 응답·화면 확인, 성과 관측. 수박지표 근사 연구(통과 0)는 사용자 "접자"로 종료.

## 2026-12-13 KST 공개 GAS 호환 API 권한 검증

- GAS 작업을 공개·회원·관리자로 분류하고 로그인 및 역할 확인을 캐시 조회 전에 수행한다. 보호 작업의 응답은 역할별 캐시에 저장한다.
- 공개 뉴스의 기존 연동은 유지하고 내부 API 키는 로컬 읽기 요청에만 경로별로 사용한다.
- 검증 및 배포 대상은 Oracle API와 GAS Node 런타임이다.
- 후속 조치로 계좌 다시 잠금과 사이트 로그아웃 시 기존 잠금 해제 토큰을 폐기한다. 상태 조회와 토큰 갱신이 동시에 진행되어도 폐기된 토큰은 갱신되지 않는다.
- GAS 실행 중복 또는 포화 시 대기 대신 503을 반환한다. 홈 뉴스와 일정 링크는 공통 URL 검증을 적용한다.

- 목적: 사용자 지시 "모바일도 니가 스스로 볼수 있는 테스트 ui 구축", #1612 후속(DB 012030 1년인데 넓게 열림).
- 원인(운영 확인): 모바일은 차트 탭이 숨은 채 `#ssChart` 폭 0으로 그려져 1년 범위가 어긋나 약 2년 폭으로 열림. [1년]을 다시 누르면 정상.
- 변경: `js/stock-search.js` 폭 0으로 그려진 차트가 처음 보일 때 한 번만 같은 기간을 다시 적용(ResizeObserver). `test/mobile-preview.html` 추가(배지 9상태·시장 이야기 카드, 다크·영역 선택). `docs/policies/frontend.md` 모바일·다크 자가 확인 절차.
- 검증: 내장 브라우저 모바일(375×812)로 운영 DB 차트 재현·폭 0 확인, 미리보기 페이지 라이트·다크 캡처, JS 구문.
- 배포: master → Pages(`stock-search.js`는 `?v` 없이 로드돼 Pages 캐시 약 10분 후 반영).
- 미완료: 배포 후 운영 모바일에서 DB 첫 표시 1년 재확인.


## 2026-12-12 KST · 홈 국내 장 마감·휴장 회색 표시
- 목적: 사용자 지적 "한국 증시 끝났는데 회색 처리 안해?" — 정규장 밖에도 지수·등락·수급이 컬러로 보였다.
- 변경: `js/skin-main.js` applyHomeCleansing에 `data-home-kr-closed`(MarketHours.krCash().open=false)·`data-home-kr-futures-closed`(krFutures 정규장 밖) 토글, `css/home-market-board.css`에 회색 규칙. 아침 클렌징 중에는 클렌징이 우선. 값·캐시 불변.
- 검증: 운영 페이지에 CSS·속성 주입해 국내 화면 회색 확인, utf8 가드 PASS.
- 추가(같은 날, 사용자 "미국 장은 왜 회색으로 안변해?"): `data-home-us-closed`(MarketHours.us().trading=false, 주말·휴장) — 미국 지수 카드·업종·ETF 표 회색. 운영 주입 검증.

## 2026-12-12 KST 검색기: 낙폭과대 반등(단타 관찰 메뉴) 신규

- 목적: 사용자 승인("띄워") - 단타 진입 지표 탐색 결과(RSI14<=36 & 5일 -13%)를 기본+강화 1개 검색기로 화면·서버에 올림. 관찰 전용, 주문 연결 없음.
- 변경: `js/auto-wave.js` `oversoldReboundOf`, `scripts/cloud-vm/shape_scan.js`(메뉴 `oversoldRebound`·exitPlan exit-or1), `shape_scan.py`(그룹·추적 키·exitTracking), `exit_plan.py` `OVERSOLD_RULES`, `js/pattern-scan.js`(단타 첫 칸·설명·성적·실제 추적 카드), 테스트. 상세 `docs/SCANNER_CHANGELOG.md` SCN-20261212-OVERSOLD.
- 검증: `test_oversold_rebound.js`·`test_breakout_edges.js`·`test_scanner_groups.js` 등 검색기 node 테스트 통과, CI node 목록 실패 4건과 pytest 42건은 origin/master 기준선과 동일(로컬 환경).
- 배포: master 병합 시 Pages·VM 자동. 첫 실제 후보는 다음 평일 20:10 스캔부터.
- 미완료: 운영 응답·화면 확인, 성과 관측.

## 2026-12-12 KST 모바일 종목 차트 1년인데 5년 폭으로 열리는 문제

- 목적: 사용자 제보(모바일 DB 012030 일봉, 1년 선택 상태인데 캔들이 오른쪽 20%에만).
- 원인(추정): DB는 1년치 일봉 결측 없음(토스 260봉 확인). `NineChartData.loadOnLeftScroll`이 모바일 크기 변경 등 사용자 조작 없는 범위 변화에서도 왼쪽 끝으로 판정해 5년 자료를 받고 당시 폭을 `viewportOverrides`로 고정.
- 변경: `js/chart-data.js` 끌기·휠·터치 직후(1.2초 안)에만 왼쪽 추가 로딩. `chart-core.js` 모듈 `v`·`pattern-scan.js` 로드 `?v=20261212-leftscroll-user`.
- 검증: JS 구문, `test_chart_ranges`·`test_new_listing_0013y0` 통과. `test_us_chart_ranges`는 수정 범위 밖 237행(toolsRow 목업) 오류로 실패 - 기존 기준선 여부 미확인. 로그인 필요로 운영 응답 재현 못 함.
- 배포: master → Pages.
- 미완료: 모바일 실기기에서 DB 1년 표시 확인.

## 2026-12-12 KST 홈 일력 테두리 정리·뜯긴 장 제거

- 목적: 사용자 지시(일력 검은 테두리가 어색, 어제 날짜 장 불필요, #1609 후속).
- 변경: `css/home-market-board.css` 일력 검은 외곽선 제거→부드러운 종이 겹침 그림자·둥근 빨간 머리판, 폭 축소. `js/home-switch-countdown.js` `.hdc-torn` 제거. `?v=20261212-cal-soft`.
- 검증: Edge 헤드리스 캡처, JS 구문, `test_utf8_asset_guard`.
- 배포: master → Pages.

## 2026-12-12 KST 홈 달력 배지를 뜯어 쓰는 일력 그림으로

- 목적: 사용자 지시(일력 샘플 그림, #1608 후속).
- 변경: `js/home-switch-countdown.js` 뜯겨 떨어진 어제 날짜 장(`.hdc-torn`, 장식) 추가. `css/home-market-board.css` 달력을 원→빨간 머리판·링·겹친 종이 일력으로, 다크 테두리·모바일 글자 크기. `?v=20261212-cal-tearoff`.
- 검증: Edge 헤드리스 캡처, JS 구문, `test_utf8_asset_guard` PASS.
- 배포: master → Pages.
- 추가: 시계를 경주 시계 콘셉트로(샘플 참고, 그림은 새로 그림 - 초침 토끼·분침 거북이·시침 결승 깃발, 흰 판·검은 테두리). 달력·시계 글자 Pretendard. `?v=20261212-race-clock`.
- 미완료: 모바일·다크 실화면 확인.

## 2026-12-12 KST 홈 시계·달력 원형 배지 사실적 표현

- 목적: 사용자 승인(날씨 배지 #1607 후속, 시계=아날로그·달력=일력 추천안).
- 변경: `js/home-switch-countdown.js` 시계 배지에 SVG 시계판(눈금·시/분/빨간 초침, KST 기준 매 초), 기존 `<time>`은 숨김 유지. 달력 배지에 링·`data-dow`(일 빨강·토 파랑). `css/home-market-board.css` 금속 테두리 시계판, 빨간 머리띠+종이 겹침 일력, 다크 대응, 모바일 월 표시. `?v=20261212-clock-cal`.
- 검증: Edge 헤드리스 캡처(토요일 파랑·바늘 위치), JS 구문, `test_utf8_asset_guard` PASS.
- 배포: master → Pages.
- 미완료: 모바일·다크 실화면 확인.

## 2026-12-12 KST 홈 날씨 원형 배지 사실적 표현

- 목적: 사용자 지시 "좀 사실적으로, 날씨도 실제 비오는 모습"(핀터레스트 샘플은 참고만).
- 변경: `js/home-switch-countdown.js` 라인 아이콘→그라데이션 해·달·구름·번개 SVG, 배지에 `data-kind`/`data-day`·`.hdc-fx` 추가. `css/home-market-board.css` 상태별 하늘 배경(밤 어둡게·별), 비 줄기·눈송이·안개 띠·구름 흐름·번개 깜빡임 애니메이션, 움직임 줄이기 시 정지. 결측은 기존 흰 원 유지. `js/skin-main.js` `?v=20261212-real-weather`.
- 검증: 가짜 응답으로 9개 상태(맑음 낮/밤·구름 조금·흐림·비 낮/밤·눈·뇌우·안개) Edge 헤드리스 캡처 확인, JS 구문 통과, `test_utf8_asset_guard` PASS.
- 배포: master → Pages.
- 미완료: 모바일 실기기 확인.

## 2026-12-12 KST 시장 이야기 글 깜빡임 수정(기본 모양 → SKT 배치)

- 목적: 사용자 지적 "시장 이야기 > 클릭하면 다른 css 뜨고, SKT가 뜬다".
- 원인: 마켓 브리핑 글 꾸미기(`styleBriefingPost`)가 `skin-main.js`의 접근 판정(`NineAccess.run`) 뒤 `start()` 안에 있어 약 1.1초 늦게 돌았고, 전용 CSS(`briefing-post.css`)도 배치를 다 만든 뒤에야 요청됨(운영 측정: CSS 요청 1385ms·완료 1594ms, DCL 560ms).
- 변경: `js/skin-main.js` 꾸미기를 파일 앞쪽 `window.NineStyleBriefingPost`로 옮겨 DOM 준비 즉시 실행(공개 글이라 판정 불필요, 원래 자리는 이미 적용 시 무시되는 호출). 전용 CSS를 배치 작업 전에 요청하고 받을 때까지 `html.nbp-wait`. `style.css`에 마켓 브리핑 배지 글은 꾸미기·CSS 완료 전까지 본문 가림(3초 뒤 무조건 표시).
- 검증: 운영 글 /1320에 원본 글 DOM을 다시 넣고 새 함수 실행 → 134ms에 배치 완성(목차 10), CSS 수신 후 nbp-wait 해제·본문 보임. JS 구문 통과, `test_utf8_asset_guard` PASS.
- 배포: master → Pages.

## 2026-12-12 KST 티스토리 공감·구독 버튼 묶음 숨김

- 목적: 사용자 지시 "모든 페이지에 저 붉은색 표시(공감·공유·더보기·구독하기·CCL)가 안 보이게".
- 변경: `style.css`에 `.container_postbtn, #post_button_group { display: none !important; }` 추가(티스토리가 본문 아래 자동 삽입하는 묶음, 운영 DOM에서 경로 확인).
- 검증: 운영 페이지에 같은 규칙 주입 시 묶음 숨김 확인.
- 배포: master → Pages(`style.css`는 Pages URL로 로드, 약 10분 내 갱신).

## 2026-12-12 KST 홈 시장 이야기 일반 카드 면 #FEFDFA

- 목적: 사용자 지시(최신 카드 옆 일반 카드 3장 색 변경).
- 변경: `css/home-editorial.css` `.home-briefing-card` 라이트 면 `#fff`→`#FEFDFA`. 최신(초록)·다크 모드는 그대로.
- 검증: 선택자 우선순위상 `.is-latest`·다크 규칙이 덮음 확인, `test_utf8_asset_guard` 실행.
- 배포: master → Pages.
- 추가: 일반 카드 제목을 2줄 높이로 고정해 요약 글자 줄을 카드끼리 맞춤(#1603 구분선은 오해라 제거), 최신 카드 제외.
- 추가: 일반 카드 제목 크기를 최신(NEW) 카드와 같게(PC 20px/1.4, 모바일 18px).

## 2026-12-12 KST 자동매매 잠금 화면 원래 단순형으로 복귀

- 목적: 사용자 지시 "그냥 단순하게 가자"(오로라 #1597·엑스레이 #1598·장기 실사 #1599 디자인 철회).
- 변경: `js/auto-trader.js`·`css/auto-trader.css`를 #1597 직전(eaeaa77b) 판으로 되돌림. 단 잠금 상자 클래스를 `at-gate`→`at-pwgate`로 분리해 시장 위험 상자(`.at-gate`)가 420px로 좁아지던 겹침은 고친 채 유지. `?v=20261212-lock-simple`.
- 검증: eaeaa77b 대비 차이 3줄(클래스 이름)만, JS 구문 통과, `test_utf8_asset_guard` PASS.
- 배포: master → Pages.

## 2026-12-12 KST 자동매매 잠금 화면 3차: 회색 제거·장기 실사 색

- 목적: 사용자 지시 "회색 색상을 다 날려줘. 다른 장기들도(심장, 폐, 신장 등) 좀 더 확실하고 사실적으로"(PR #1598 후속).
- 변경: `js/auto-trader.js` `xrayBodySvg` 다시 그림 — 폐(분홍·엽 경계·기관지·기관 연골), 심장(빨강·대동맥·대정맥/폐동맥 파랑·관상동맥), 식도·위(주름), 대장(마디)·소장(똬리), 신장·요관, 비장, 췌장, 담낭 추가, 척추·쇄골 상아색. `css/auto-trader.css` 회색 배경·선·채움 제거(흰 배경, 살구빛 몸 윤곽). 간 클릭→유리창 동작 유지. `?v=20261212-xray-organs`.
- 검증: 로컬 가짜 응답 페이지 1280px 표시·간 클릭 열림·입력 포커스·배경 흰색 확인, JS 구문 통과, `test_utf8_asset_guard` PASS.
- 배포: master → Pages. 미완료: 실제 사이트 육안 확인은 관리자 로그인 필요.

## 2026-12-11 KST 상단 로고 글꼴·굵기 원복

- 목적: 사용자 지적 "배너 폰트 굵기 변경 하라고 한 적 없는데".
- 원인: 9166c505(홈 카드형 분리)가 style.css 옛 제목 공통 규칙(`:is(h1, h2, .nav-logo-name, …)` UI 글꼴 400 !important)을 지우면서 로고가 명조 예외 목록 + 기본 800으로 그려졌다.
- 변경: `style.css` 명조 예외 목록에서 로고 제외, 같은 레이어에 로고만 그 전 값(`--font-ui` 400, 자간 -0.01em) 지정. 다른 제목은 손대지 않음.
- 검증: 운영 페이지에 같은 규칙 주입 시 Pretendard 400 확인, `test_utf8_asset_guard` 통과.
- 후속(사용자 지적 "폰트가 잘못"): 첫 수정이 글꼴을 Pretendard로 잘못 되돌림 → UI_GUIDE 2026-10-08 로고 규칙(Noto Serif KR 400, 자간 -.01em)으로 정정.

## 2026-12-12 KST 자동매매 잠금 화면 2차: 엑스레이 인체 + 간 누르면 유리창

- 목적: 사용자 지시 "별로야, 이런 배경에 간을 클릭하면 패스워드 창이 (유리창) 뜨는 거 어때?"(1차 오로라 화면 PR #1597 대체).
- 변경: `js/auto-trader.js` 잠금 화면을 흰 엑스레이 인체 SVG(직접 그림: 몸·갈비뼈·척추·폐·심장·위·창자)로 교체, 간만 붉게 빛나며 누르기(클릭·Enter/Space)로 반투명 유리창 비밀번호 창을 연다. X·바깥·Esc로 닫힘, 오류·비밀번호 변경 화면은 바로 열림. 시계 제거. 폼 계약·서버 흐름·문구 유지. `css/auto-trader.css` 잠금 블록 교체, `js/skin-main.js` `?v=20261212-liver-lock`.
- 검증: 로컬 가짜 응답 페이지로 PC 1280px·모바일 375px 표시, 간 클릭/Enter 열림·Esc 닫힘·입력칸 포커스, 401 오류 시 창 유지·문구 확인. JS 구문 통과, `test_utf8_asset_guard` PASS.
- 배포: master → Pages. 미완료: 실제 사이트 육안 확인은 관리자 로그인 필요.

## 2026-12-12 KST 자동매매 계좌관리 잠금 화면 디자인 개편

- 목적: 사용자 지시 "패스워드 창을 좀 바꾸고 싶은데, 배경도 너무 심심하고. 좀 획기적인 요즘 스타일로"(`/page/auto-trader`).
- 변경: `js/auto-trader.js` `gateHtml`을 잠금 화면(`.at-lockscreen`)으로 교체 — 움직이는 오로라 배경·격자, 큰 KST 시계·날짜, 유리 카드, 회전 테두리 자물쇠, 비밀번호 보기 버튼, 오류 시 흔들림. 폼 계약(`data-gate-form`·`name`·`autocomplete`·서버 `/autotrader/lock` 흐름)과 문구는 그대로. `css/auto-trader.css` 잠금 블록 교체(움직임 줄이기 설정 시 애니메이션 끔). 기존 잠금용 `.at-gate { max-width:420px }`가 시장 위험 상자(`.at-gate`)까지 좁히던 겹침도 이번에 해소. `js/skin-main.js` 에셋 `?v=20261212-lockscreen`.
- 검증: 로컬 시험 페이지(가짜 서버 응답)로 PC 1280px·모바일 375px에서 입력·설정 화면 표시, 비밀번호 보기 전환, 401 오류 문구·흔들림 확인. JS 구문 통과, U+FFFD 0.
- 배포: master → Pages.
- 미완료: 실제 사이트 잠금 화면 육안 확인은 관리자 로그인 필요.

## 2026-12-12 KST 토스식 산업 분류: 남은 검토 대기 10개 직접 배정

- 목적: 사용자 지시 "남은 것도 직접 배정해". WISEreport 기업개요가 없던 10개를 공개 회사 소개로 확인해 배정, 검토 대기 0개.
- 배정: 코다코 자동차부품, 스타코링크 게임, 와이어블 통신장비(공용 무선기지국), 코스나인 화장품(OEM/ODM), 맵스리얼티1 리츠, 알에프세미 전력·개별소자 반도체, 한전산업 발전·에너지사업(발전설비 운전·정비), 시스웍 산업장비·자동화(클린룸 제어), 기도산업 의류·패션(방수 의류 OEM), 오아 가전.
- 변경: `data/toss-style-industry.js` 2,619곳, `build_site_sectors.py` 재생성(`site-sector-map.js` `tossIndustryPending` 빈 목록, `docs/SITE_SECTORS.md`).
- 검증: `test_toss_style_industry` 3 passed, `test_utf8_asset_guard` PASS.
- 배포: master → Pages.

## 2026-12-12 KST 토스식 산업 분류 후속: 검토 대기 배정·서버 업종 묶음 통일

- 목적: 사용자 지시 "남은일 계속해"(#1593 미완료 2건).
- 검토 대기: 기존 수집기 `build_company_profiles.fetch_one`으로 대기 회사 기업개요를 다시 받아 44곳 배정(`data/toss-style-industry.js` 2,609곳). 남은 대기 10개 코드는 출처에 기업개요가 없음(코다코·스타코링크·와이어블·코스나인·맵스리얼티·알에프세미·한전산업·시스웍·기도산업·오아) → 기본값 유지.
- 서버: `industry_classification.label()` 추가(토스식 작은 산업 → 기존 사이트 섹터). 검색기 공개 묶음(`display_rows`)·업종 순환(`groups`)·시총 버블 `industry`·국내 종목판/시총 목록 업종을 이 라벨로. `js/skin-shell.js` GAS 대체 경로도 같은 라벨.
- 유지: 증시온도 업종 흐름(`market_temp` familiar-v3 순위 이력 테이블)은 과거 순위와 이어지도록 기존 사이트 섹터 그대로.
- 검증: `test_toss_style_industry` 포함 관련 5개 파일 52 passed, 업종·섹터·검색기 관련 묶음 실행 결과 변경 전후 동일(`test_market_day_flow` 1건과 Windows socket 수집 오류는 기존). `test_market_sector_top100` 스텁에 `label` 추가.
- 배포: master → Pages·VM 자동 배포.

## 2026-12-11 KST 토스식 산업 분류(대분류 → 작은 산업) 도입

- 목적: 사용자 지시 "섹터는 단 한가지, 사용자가 직관적으로 알아봐야 한다 … 토스로 맞추자", 신규상장 때마다 자동 갱신.
- 확인: 토스 TICS API는 서버 요청을 막아(400 invalid-client-state) 직접 동기화하지 않음(우회 안 함). 키움은 테마/업종 지수만 제공, KIS는 업종만.
- 변경: `data/toss-style-industry.js` 신설 — 대분류 31개·작은 산업 160개 표와 회사별 배정 2,565곳(`data/company-profiles.js` 사업 요약을 읽어 배정, 초안 점수기 결과 중 729곳 직접 수정). `scripts/build_site_sectors.py`가 각 종목에 `tossIndustry{sector,industry,reviewed,source}`, 메타에 `tossIndustryTree`·`tossIndustryPending`을 붙이고 `docs/SITE_SECTORS.md`에 표 생성. 기존 `sector`/`industry`/`familiar-v3` 계약은 그대로.
- 화면: 대동여지도(`js/market-map.js`)가 대분류 → 작은 산업 → 종목(등락) 트리로 표시. 종목 검색·종목 작업창·외국인 수급 종목 배지/업종별 묶음은 작은 산업 이름을 표시.
- 신규상장: listing-sync 워크플로의 기존 `build_site_sectors.py` 실행으로 자동 반영. 검토 전 종목은 사이트 섹터 기본 작은 산업 + `reviewed=false`(현재 58개 코드, 사업 요약 없는 종목 포함).
- 검증: `test/test_toss_style_industry.py` 3 passed, `test_industry_map_version`·`test_domestic_semiconductor_display`·`test_market_map_graph`·`test_market_map_extra_quotes`·`test_utf8_asset_guard`·`test_krx_map_etn`·`test_recent_kosdaq_listings` 통과. `test_krics_display`·`test_market_map`·`test_market_map_zoom`는 수정 전과 같은 줄에서 실패(기존), playwright UI 4종은 로컬 미설치로 실행 못 함 → 실제 데이터로 로컬 브라우저에서 시장지도 2,733종목·대분류 31개·선택 목록 확인.
- 미완료: 검토 대기 종목(사업 요약 없음) 사업 요약 확보 후 배정, 서버 집계 업종(검색기·홈 실시간 업종표)은 기존 사이트 섹터 유지.

## 2026-12-11 KST 경제이야기 카드 파스텔 선그림형(194×235)

- 목적: 사용자 확정 "티스토리 운영 Tip 카드처럼" - 옅은 색 면 + 굵은 소제목·제목 + 오른쪽 아래 선 그림, 카드 크기 194×235.
- 변경: `css/home-editorial.css` 경제이야기 카드를 194px 열·2줄·`aspect-ratio 194/235`·6px 모서리·`--lc-b` 기반 파스텔 면으로, 아이콘·↗·설명은 숨기고 소제목(11px 명조 굵게)을 제목 위로. 모바일(≤720px)은 같은 비율로 2열×2줄(오늘 오전의 정사각 타일 대체). `js/skin-shell.js` `decorateLearnCards`가 링크 파일 이름별 SVG 선 그림 22종을 `.learn-art`로 붙인다(마크업·링크·`.learn-icon` DOM 계약 유지, 쪽수·넘김은 기존 `initMobileStoryCarousel` 재사용). 제목은 style.css 명조 예외(12-11 복원)를 유지해 명조 굵게.
- 검증: 로컬 `test/home-editorial-cards.html` PC 1024px 카드 194×235·그림 22/22·쪽수 01/03, 모바일 375px 152×184·01/06→02/06 넘김, 다크 대비 확인. `test_mobile_home_story_card.js`(기대값 갱신)·`test_utf8_asset_guard` 통과. `test_site_interactions.js`(8 fail)·`test_ui_ia` beginner_study·`test_common_spacing` carousel 2건은 변경 전 origin/master와 같은 기존 실패.
- 배포: master → Pages. 미완료: 없음(운영 반영은 아래 보고 기준).

## 2026-12-11 KST 미국 홈 현물/선물 토글이 정규장 밖에서 안 바뀌던 문제

- 목적: 사용자 지적 "선물 --> 현물 안바뀌네".
- 원인: #1582로 정규장 밖에도 지수 카드를 보이게 했지만, [현물] 선택의 정규장 밖 분기가 CME 선물로 떨어져 [선물]과 같은 카드를 그렸다.
- 변경: `js/skin-main.js` [현물]의 정규장 밖 = 23시간 현물 ETF(QQQ·SPY·SOXX, 기존 체결 상태 표시 재사용), 정규장 = 공식 지수 유지, [선물] = CME(다우 포함) 유지. `test/test_us_23h_ui.js` 기대값 갱신.
- 검증: `node --check`, `test_us_23h_ui`·`test_utf8_asset_guard` 통과. `test_home_us_third_index`는 수정 전과 같이 실패(테스트 문맥에 homeUsSourcePref 없음).


## 2026-12-11 KST 1분봉 보관 대상: 사후 선택 제거(09:30 전 체결강도 상위) + 단타 타이밍 격자 모의

- 목적: 급등 종목을 "그날 최고 등락률"로 고르면 장 마감 뒤에야 아는 정보라 단타 모의가 부풀려짐(첫 눌림 재돌파 +2~3%/건은 사후 선택 영향).
- 변경: `scripts/cloud-vm/minute_bar_archive.py` `surge_codes()` - 09:30 전 `volume_power_observations`에 처음 든 상승 종목(먼저 든 순, 하루 약 30). 거래대금 순위는 시총 순위가 돼 쓰지 않음(사용자 지적). `scripts/research/daytrade_timing_grid.py` - 매수 시점 x 익절 x 손절 x 보유기간 격자(비용 0.7%, 11월/12월 분리), 모집단은 9Pay 신호와 위 장중 목록(첫 관측 이후 진입).
- 검증: 함수 단독(11-20 30종목, 12-11 32종목). 11-20~12-11 재수집은 운영 서버 임시 실행본으로 진행(주문·설정 변경 없음, 시뮬레이션 전용).
- 미완료: 재수집 뒤 격자 결과 보고. 기간 3주로 짧음.

## 2026-12-11 KST 일반회원 증시온도·지수 데이터 개방
- 목적: 허용목록 일반회원이 증시온도 화면에서 "시장 자료를 받지 못했습니다"·지수 공백을 보던 문제(`/market-temp`·`/futures` 등이 관리자 전용 403).
- 변경: `access_policy.MEMBER_DATA_PREFIXES`(market-temp·futures·investor-trend·industry-flow·market-participation·option-flow·us-quotes·sector-rotation·us-sector-rotation·theme-flow·theme-list)는 허용목록 회원도 통과. 종목 시세·호가·종목판·검색기·`/ws/quotes`는 관리자 유지.
- 검증: `test/test_member_market_data.py`·`test_access_policy.py` 18 passed. `test_access_members_api.py` 2건은 변경 전과 동일한 기존 실패.
- 배포: master → VM 자동 배포. 미완료: 실제 회원 계정 화면 확인은 사용자 로그인 필요.

## 2026-12-11 KST 사이트 문구 띄어쓰기 점검
- 목적: 사용자 지시 "사이트 내 띄어쓰기가 잘못된 것 확인".
- 점검: js·scripts/cloud-vm·gas 문자열 리터럴(수 있/때/것/해야 하/어 있/지 않/안 되/~중/~시/조사·부호 앞 공백 패턴) + 운영 홈·메뉴 9종·최근 글 8건 1280/390 렌더링 텍스트.
- 변경: `js/stock-discussion.js` 기본 문구 "이용시"→"이용 시", "56K 로"→"56K로". 그 밖의 코드 문구는 오류 없음(장중·~하지 못합니다 등 정상).
- 코드 밖(보고만): 종목 채팅 소개 시(관리자 저장본, /discussion-intro)의 "항해 되지"·"한달"·쉼표 앞 공백, 글 본문(1264·1270·카테고리)의 "되어있음"·"남아있는"·"해야할"·"봐야함"·"$종목 의", 홈 글 요약 끝 " .."(티스토리 요약).

## 2026-12-11 KST 모바일 홈 '이야기' 탭 통합·경제이야기 정사각 타일

- 목적: 사용자 지시 "모바일에서 브리핑, 경제이야기가 따로 되어 있는데 이야기로 하나로 묶고, 시장 이야기 밑에 경제이야기 배치, 경제 이야기 box는 애플워치 네모칸 사이즈(효과 X)".
- 변경: `js/home-mobile-tabs.js` 장중 그룹 brief+story → `이야기` 한 쪽(pack: 시장 이야기 → `#homeStorySeries`, 순서 보정, 모바일 탭 끌 때 래퍼 해제), 휴장 c-brief+c-story → `.wd-reading` 한 쪽(둘 다 비면 탭 숨김), 예전 `#tab=story`/`c-story`는 이야기로. `css/home-mobile-tabs.css` 묶음 세로 배치. `css/home-editorial.css` ≤720px 경제이야기 카드를 정사각 타일(3열×2줄, 아이콘+제목, hover·눌림 효과 없음). `js/skin-shell.js` 쪽수 계산에 줄 수 반영. 에셋 버전 `20261211-story`.
- 검증: `node --check` 3개, `test_mobile_home_story_card`·`test_utf8_asset_guard` 통과. `test_mobile_account`·`test_access_menu`는 수정 전과 같이 playwright 미설치로 실패. 운영 모바일 확인은 배포 후.
- 후속: 모바일→PC 폭 전환 뒤 늦은 갱신이 묶음·이야기를 다시 옮기던 문제 수정(꺼진 상태면 refresh가 되돌리기만), 버전 `20261211-story2`.
- 미완료: 없음.

## 2026-12-11 KST 대동여지도 관계도: 하위 섹터 선택 시 화면 이탈 수정·높이 확대

- 목적: 오른쪽 목록에서 하위 섹터를 누르면 점 묶음이 원점 쪽으로 흘러가 화면 밖으로 빠지던 문제 해결, 관계도를 지구본처럼 위아래로 더 크게.
- 변경: `js/market-map-graph.js` 맞춤 계산을 `fitView()`로 분리하고, 사용자가 확대·이동하지 않았으면 배치가 움직이는 동안 매 프레임 화면을 따라가게 함. `css/market-map.css` 관계도 높이 740px → `clamp(740px,58vw,1040px)`(모바일 520px 유지). 에셋 `?v=20261211-globe`.
- 검증: 운영에서 재현(1600px, 생활용품→생활용품 선택 후 10초간 그림 범위가 x 607→1746으로 오른쪽 끝까지 이동). `test_market_map_graph`·`test_market_map_extra_quotes`·`test_utf8_asset_guard` 통과, `test_market_map_zoom`은 수정 전과 같은 기존 실패.
- 미완료: 없음.

## 2026-12-11 KST 대동여지도에 증시온도 HOT 섹터 표시
- 목적: 사용자 지시 "증시온도에서 로봇이 HOT 테마지? 대동여지도에도 로봇이 HOT인걸 알 수 있게".
- 변경: `js/market-temp.js`가 기존 HOT 판정(`/industry-flow` hotSector·`hotFromPayload_`, 평균 상승일 때만 🔥)을 `NineHotSector`(load·isHot·render)로 공개, `renderHotTheme_`에 대상·이동 콜백 인자 추가(증시온도 동작 불변). `js/market-map.js`는 지도 위에 같은 HOT 줄(누르면 그 섹터 열기), 분야 선택 목록·관계도 큰 원·강약 좌표 이름표·오른쪽 목록에 🔥/‘오늘 HOT’ 배지. `css/market-map.css` 배지, market-map js/css `?v=20261211-hot`. 새 조회 경로 없음.
- 검증: `node --check` 2개, `test_market_map_graph`·`extra_quotes`·`test_utf8_asset_guard` 통과. `test_market_map`·`_zoom`(기존 문구·좌표 단언)·`_ui`(playwright 없음)는 수정 전 원본도 같은 실패.
- 미완료: 배포 후 운영 화면 확인은 아래 보고.

## 2026-12-11 KST 티스토리 포스트 미리보기를 사이트 SKT형으로
- 목적: 사용자 지시 "html로 만들 때 SKT 스타일로, 미리보기 때 보이게".
- 변경: `scripts/tools/post_preview.js`(본문 HTML을 origin/master `style.css`·`css/briefing-post.css`·`js/skin-main.js`를 넣은 글 화면 틀로 감싸 사이트 배치 재사용, 복사 없음), `tistory-post-html` 스킬 6단계, `.gitignore`에 `posts/*.preview.html`.
- 검증: 브라우저 창 1440px에서 왼쪽 제목·목차 8개·본문 24px, 좁은 폭에서 한 단 확인. 운영 화면 변경 없음.

## 2026-12-11 KST 단타 연구: 1분봉 보관 + 9Pay·스윙 매도 모의 (시뮬레이션만)
- 목적: 사용자 지시 "별도 이야기 전까지 시뮬레이션만, 지금은 단타만", "분봉 저장(용량 작게)" 승인. 실계좌 코드·설정 변경 없음.
- 변경: `scripts/cloud-vm/minute_bar_archive.py`(평일 20:02 KST, 9Pay 신호+체결강도 관측 상위 합계 50종목 이내 키움 ka10080 1분봉 → `minute_bars.db`, 183일 보관), `setup_minutearchive_timer.sh`, `deploy_check.sh` 타이머 목록. 연구: `scripts/research/swing_period_exit_study.py`, `ninepay_ab_exit_sim.py`, `ninepay_ab_filter_sim.py`.
- 측정: 스윙 3종 1~2주 매도 60조합 모두 valid PF<1.2(미채택, 스윙 매수는 11-20부터 꺼짐 유지). 9Pay 신호 107건 최선(-2% 진입·손절 -3%) 거래당 -0.75%, 필터 조합 두 달 모두 플러스 없음. 1분봉 343종목-일 ≈ 5MB(백필 진행 중).
- 배포: master→VM 자동(스크립트). 타이머는 배포 계정 권한 없어 ubuntu 계정 수동 설치 필요. 미완료: 첫 정기 실행 확인(오늘 20:02), 첫 눌림 재돌파·종가 베팅 모의.

## 2026-12-11 KST SKT형 스크롤 읽기 스킬 추가
- 목적: 사용자 지시 "시장 이야기 SKT 스타일 skill로 만들자", 본인 전용·Codex도 같은 파일 사용.
- 변경: `.claude/skills/skt-scroll-reading/SKILL.md`(원본 `css/briefing-post.css` `.nbp-layout`·`css/learn-cards.css` 수치 정리), `AGENTS.md`에 스킬 폴더 안내 한 줄. 화면 변경 없음.

## 2026-12-11 KST 홈 주간선물 카드: 개장 전·첫 시세 전 전일 값 회색 표시
- 목적: 사용자 지시 "주간 선물도 오픈하기 전까지는 회색으로 표시". 09:0x(네이버 지연)엔 등락·고저가가 '-'로 비었다.
- 변경: `js/skin-main.js` 개장 대기(06:00~08:45)·오늘 시세 대기일 때 전일 등락·고저가를 유지하고 `data-home-day-prev` 부여, `css/home-market-board.css` 해당 값·차트 회색. 배포: master→Pages.

## 2026-12-11 09:20 KST 분봉 차트 직전 거래일 봉 이어 붙이기
- 목적: 종목 분봉(LG씨엔에스 1분)이 오늘 봉만 그려 장 시작마다 이평선이 새로 시작되고 이전 봉으로 밀어 볼 수 없던 문제(사용자 지적).
- 변경: `js/stock-search.js` `minuteRowsToBars`가 받은 모든 거래일의 정규장(09:00~15:20) 봉을 시각 정렬·중복 제거해 사용, 분봉 첫 화면은 최근 120봉.
- 검증: `node --check`, 운영 `/ohlc-minute/064400` 응답(900봉, 12-09~12-11)으로 변환 확인. 배포 후 운영 화면 확인.
- 미완료: 주간선물 KIS 전환(근월물 코드 `101W03`→`A01703` 형식 문제 확인)은 별도 작업.

## 2026-12-11 KST 미국 홈 지수 카드: 정규장 밖 숨김 해제
- 목적: 사용자 지시 "미국은 23시간 거래, 쭉 가는거야". 12-09 #1520의 정규장 밖 `.home-index-strip` 숨김을 해제.
- 변경: `js/skin-main.js` 숨김 조건 제거. 정규장 밖은 기존 CME 선물 카드(선물 라벨), 점검 시간은 회색. 배포: master→Pages.

## 2026-12-11 KST 홈 클렌징 타임: 전날 값 숨김 → 회색 표시
- 목적: 사용자 지시 "전 날데이터라도 표시, 회색으로". 06:00~09:00(미국 점검 1시간 포함) 홈이 비어 보이던 문제.
- 변경: `css/home-market-board.css` 클렌징 규칙의 display:none/visibility:hidden을 흑백·opacity .45로 교체. 안내 문구·판정(MarketHours.cleansing)·데이터 무변경. US ETF '지금' 열 투명 처리는 유지.
- 배포: master→Pages.

## 2026-12-11 KST 홈 경제 종합뉴스: 개장 전 2건만 보이던 문제
- 원인: 수집은 정상(08:38 갱신, 50건). PC 넓은 화면에서 목록 기본 높이(인라인 min-height)를 `css/home-market-board.css`의 `min-height:0 !important`가 무시해, 06:00~09:00 초기화로 왼쪽 칸이 짧아지면 목록이 88px로 잘렸다.
- 변경: `js/home-economic-news.js` 기본 높이를 important 인라인으로 지정(최소 10건). 사용자 지시 "뉴스는 기본은 다 표시"로 PC 넓은 화면은 칸 높이로 줄을 숨기지 않고 받은 기사 전부(최대 40건)를 목록 스크롤로 표시. 배포: master→Pages.

## 2026-12-11 KST 홈 주간선물 카드: 개장 전 '장 마감' → '개장 대기'
- 목적: 08:30 사용자 화면에서 주간선물 카드 상태가 '장 마감'(본문은 '08:45 개장 대기')으로 엇갈림.
- 변경: `js/skin-main.js` 거래일 06:00~08:45(휴장 아님) 상태를 '개장 대기'로. 시세·캐시·다른 카드 무변경.
- 검증: node --check, 한글 U+FFFD 검사. 배포: master→Pages.

## 2026-12-11 KST CSS 정리 2차: 마크업에서 사라진 클래스 규칙 제거
- 목적: 사용자 지시 "이어서 진행"(1차 #1577 후속) — 기능 개편 뒤 CSS만 남은 규칙 정리.
- 기준: 파일 고유 접두어(mt-·ff-·ob-·us- 등) 클래스 중 저장소 코드(js·gas·scripts·data·skin.html)와 운영 HTML(홈·글·/page 16종 서버 HTML + 1280/390 렌더링 DOM)에 문자열로 없고, 조합 조각('mt-tone-' + x, `x${n}`, '-row' 접미)도 없는 클래스. 그 클래스를 반드시 요구하는 선택자만 목록에서 빼고(:not/:is/:where 내부는 무시) 빈 규칙 삭제.
- 변경: `css/*.css` 27개, 미사용 클래스 492개·선택자 1,382개·규칙 1,225개, 약 135KB 감소(market-temp 50KB, foreign-flow 15KB, us-stocks 14KB).
- 검증: 운영 홈·글 1320·/page 4종 1280/390 라이트·다크에서 원본↔정리본 계산 스타일 차이 0(애니메이션 opacity 잡음 제외). node 테스트 실패 목록 master 기준선(72건)과 동일, 새 실패 없음.
- 미완료: 로그인 전용 위젯 실화면은 비로그인이라 렌더링 비교 못 함(코드상 해당 클래스를 만드는 경로 없음으로 판단). 티스토리 글 본문에 손으로 넣은 클래스는 홈·글 1건만 대조.

## 2026-12-11 KST CSS 정리 1차: 뒤 규칙이 덮어써 적용되지 않던 선언 제거
- 목적: 사용자 지시 "계속 덮어써서 남은 예전 코드·불필요 코드 정리, 특히 CSS".
- 기준: 같은 파일·같은 @media/@layer·같은 선택자에서 뒤 규칙이 같은 속성을 다시 선언(중요도 동일 이상)해 절대 적용될 수 없는 앞 선언만 제거. 같은 규칙 안 fallback, 뒤 값이 dvh·clamp·color-mix·-webkit- 등 신기능이면 유지. 비게 된 규칙·미디어 블록 삭제.
- 변경: `style.css`·`css/*.css` 27개, 선언 1,038개·빈 규칙 240개, 약 39KB 감소(market-temp 446개/15KB, style.css 134개/9KB). 테스트 2건(`test_home_market_contract`·`test_mobile_market`)이 이미 덮인 옛 문구(툴바 wrap·44px)를 검사하고 있어 실제 적용값(nowrap·34px)으로 수정, 홈 툴바 옛 주석 갱신.
- 검증: 운영 ghlee.tistory.com 홈·/page 4종을 1280/390px 라이트·다크로 렌더링 후 원본↔정리본 CSS 교체, 전 요소+::before/::after 계산 스타일 비교 차이 0(원본↔원본 비교에도 나오는 애니메이션 opacity 1건 제외). 비로그인이라 /page/* 는 게이트 화면만 확인. CSS 관련 node 테스트 실패 목록 master 기준선과 동일, utf8 guard·home_weekly_report_css 통과.
- 미완료(보고만): 저장소에서 로드 경로를 찾지 못한 CSS 9개(invest-signal·liquid-glass·pattern-scan·pension-fund·sector-dashboard-v3·short-pressure·stock-news·strategy-search·ui-spacing)는 티스토리 페이지 본문 링크 가능성이 있어 유지. 미사용 클래스 정리는 다음 단계.

## 2026-12-11 KST 시장 이야기 글 모바일 소제목 정리
- 목적: 모바일에서 h2가 왼쪽 막대+위아래 줄로 상자처럼 무거움(사용자 지적).
- 변경: `css/briefing-post.css` 1000px 이하 h2 테두리 제거, 위 짧은 청록 막대+20px 고딕.
- 검증: 운영 글 1320 모바일 375px에 CSS 주입 확인. 다크모드 미확인.

## 2026-12-11 홈 시장 이야기·경제이야기 카드형 분리 (KST)
- 목적: 사용자 작업지시서(시안 artifact 5eaf79fb) — 두 섹션 안쪽 머리줄·카드만 카드형으로, 배경·위치·바깥 박스·폭 토큰 유지.
- 변경: 새 `css/home-editorial.css`·`js/home-editorial.js`(NineHomeBriefing 이전, 전역 계약 유지), `js/skin-shell.js`(로더·`NineHomeEditorialReady`, 경제이야기 머리줄·카드 마크업, 쪽수 `01 / 05`), `js/skin-main.js`·`js/guest-home.js`(빌더 대기), `style.css`(옛 브리핑·이야기 규칙 414개 제거, 전역 `.post-card`·`.btn-read/share`·푸터 링크 important 셀렉터에서 홈 카드만 제외), 문서 2종 규칙 교체, `test/test_mobile_home_story_card.js`, `test/home-editorial-cards.html`(확인 픽스처).
- 측정: style.css `!important` 2197→1791(기준선 낮춤), 새 CSS 0개. 탭·분류 칩·종목명: 운영 브리핑 8건 모두 태그·종목 데이터 없음 → 탭 미적용, 칩·종목명은 태그 있을 때만 표시.
- 검증: 픽스처 1440/1100/375 라이트·다크 스크린샷, 홈 관련 테스트 master 기준선과 동일(경제이야기 테스트 실패→통과). 기준선 실패(site_interactions·ui_ia·common_spacing·important 타 파일 증가 등)는 기존 그대로.
- 후속(운영 실측): 시장 이야기 바깥 여백이 공통 `.home-widget` 규칙에 18px로 덮여 `--card-pad-override`로 28px 32px 복원, 제목이 공통 17px 묶음에 걸려 `.home-section-heading:not(.he-head)`로 제외(기존 24px 유지).
- 후속(사용자 지시): 시장 이야기 PC 카드 3장→4장, 경제이야기 바깥 박스 투명→흰 면(`--ui-card-surface`, 다크 `--dk-card`).
- 후속(사용자 지시): 홈 시장 이야기 카드 '읽어보기/더 보기'를 모달(`readPost`) 대신 글 페이지 링크로 이동.
- 후속(사용자 지시): 경제이야기 화살표가 푸터 회색 강제 규칙(`.site-footer-links button`)에 덮여 회색 → 5곳에서 `.he-round` 제외, 검은 원 안 흰 화살표.
- 후속(사용자 지시): 모바일 시장 이야기 가로 넘침 방지 — 카드 줄 `contain: inline-size`·폭 100% 고정, 박스 `overflow-x: clip`, 머리줄 버튼 줄바꿈.
- 후속(사용자 지시): 홈 KOSPI200 야간선물 카드 세션(18:00~06:00) 밖·휴장에 가격·등락·고저·차트 회색(`data-home-night-closed`, 주간선물 회색 처리와 같은 방식).
- 후속(사용자 지시): 마켓 브리핑 글 모바일 가로 넘침(390px 화면이 812px로 늘어남) — 원인은 `.feed` 세로 flex 안 `margin:auto`로 글이 표 최소 폭만큼 넓어진 것. `css/briefing-post.css`에 `width:100%; min-width:0` 추가, 표·차트는 자기 상자 안에서만 가로 스크롤.
- 후속(사용자 지시): 브리핑 글 모바일 표 숫자 글자 단위 꺾임(291,0/00원) — 표 상자 안 표는 `min-width:100%`·`max-width:none`, 칸 `overflow-wrap:normal`(낱말 단위 줄바꿈), 넓으면 표 상자 안 가로 스크롤.
- 후속(사용자 지적 "대시보드 표시 전 이상한 무늬"): 원인은 비동기 `css/home-editorial.css`가 붙기 전 경제이야기 22장이 스타일 없이 큰 아이콘 세로줄(약 5,000px)로 그려진 것. `js/skin-shell.js`에 `NineHomeEditorialCssReady`(로드·실패·4초) 추가, 경제이야기는 그때까지 숨기고 시장 이야기 빌드도 CSS 뒤로.
- 후속(사용자 지시 "폰트 원래 규칙대로"): 시장 이야기·경제이야기 한눈에 보기 제목, 시장 이야기 카드 제목, 경제이야기 카드 제목을 Pretendard 800 → Noto Serif KR 700(`--font-serif`, UI_GUIDE 홈 영역 제목·미리보기/이야기 카드 제목 규칙). 크기는 그대로. 실제 원인은 카드형 정리 스크립트가 style.css 명조 예외 목록(`.home-briefing-section .home-section-heading > div > strong`·`.learn-intro h2`·`a.learn-card b`·`.briefing-carousel-track .post-title`)까지 지운 것이라 그 셀렉터를 원래 목록에 복원(`!important` 선언 수 변화 없음).
- 미완료: 로그인 회원·휴장 실화면은 배포 후 관리자 세션으로만 확인.

