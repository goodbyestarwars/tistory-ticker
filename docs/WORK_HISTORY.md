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

## 2026-12-11 거래량 폭발 → 조용한 쉼 → 재돌파(B형) 검증 (연구)
- 목적: 12-10 +20% 이상 종목 중 놓친 B형(자이언트스텝·SV인베스트먼트)을 거래대금 기준을 낮춰 5년 일봉으로 검증. 사용자 승인 "ㅇㅇ".
- 변경: `docs/BREAKOUT_REST_STUDY_2026-12-11.md`, `scripts/research/breakout_rest_{nextopen,intraday}_study.py`. 운영 불변.
- 결과: B형은 다음 날 시가 매수 10일 -1.33%(n3,184, 비교군 -1.43%), 장중 돌파 즉시 매수 -1.11%(비교군 -0.54%). 돌파가 종가까지 유지되면 +3.3%, 아니면 -5.0%. 수익은 대부분 돌파 당일. 거래대금 기준 완화·전용 메뉴는 만들지 않음.

## 2026-12-10 홈 PC 미국 모드: 글로벌 지수·야간선물을 오른쪽 뉴스 칸 아래로
- 목적: 사용자 "뉴스가 아니라 블럭(야간선물, 글로벌 지수) 이런 걸 옮기는 게 낫지 않아?"(#1572 뉴스 채우기 후속).
- 실측 1440px 미국 탭(주입 미리보기): 블록 이동 후 왼쪽 1372px = 오른쪽 1372px. 뉴스 10건+두 블록이면 오른쪽이 155px 길어 뉴스는 남는 높이만큼(최소 6건)만 표시.
- 변경: `js/skin-main.js` placeHomeMarketCards — 1101px 이상 미국 모드에서 글로벌 지수·야간선물을 #homeEconomicNews 끝으로(창 폭 변경 시 재배치), 1100px 이하·국내 모드는 기존 배치. `js/home-economic-news.js` 채움 최소 10→6건. `style.css` 뉴스 본문 min-height:0 제거(최소 줄 보장이 먹도록). 2026-12-08·09의 "왼쪽 배치" 결정은 PC 2단에 한해 이번 지시로 대체.
- 검증: node --check, utf8 guard, 배포 후 운영 실측.

- 후속 수정(국내 탭): `js/home-widgets.js` syncEconomicHeight가 시장판이 덜 그려진 때 높이(710px)로 뉴스 칸을 `!important` 고정해 한국 탭 좌우 1085/710px로 어긋남 → 1101px 이상 편집형 홈은 고정하지 않고 CSS stretch에 맡김. `js/home-economic-news.js` 목록 자체도 ResizeObserver로 봐 칸이 늘면 줄 수를 다시 맞춤.
## 2026-12-10 홈 시장 이야기·경제이야기 재디자인
- 목적: 사용자 "대시보드 어떻게 안되냐, 다시 디자인해"(두 홈 구역).
- 변경: `style.css` 끝 @layer np.np.flat — 윗글 숨김·제목 24px 고딕, 아카이브 링크 작은 회색 알약. 시장 이야기 카드는 테두리 없는 #f7f8fa 판·둥근 20px·제목 20px·요약 3줄·공유/더 보기 글자 버튼. 경제이야기는 세로 구분선 단 → 같은 회색 판, 아이콘은 장마다 가진 색(--lc-a) 둥근 사각, 제목 17px·설명 2줄·장 수. 다크 대응. 마크업·JS 변경 없음.
- 검증: 운영 홈 1600px·375px에 브랜치 CSS 주입 확인. 다크 미확인.

## 2026-12-10 홈 PC 2단 좌우 균형: 경제 종합뉴스가 시장판 높이만큼 채움
- 목적: 사용자 "좌/우 밸런스가 너무 안맞아"(미국 탭 스크린샷). 실측 1440px 미국 탭: 왼쪽 시장판 1885px, 오른쪽 뉴스는 PC 고정 10건이라 내용 끝 1206 → 칸 끝 2064, 약 860px 빈칸.
- 변경: `js/home-economic-news.js` PC(1101px 이상·모바일 탭 모드 아님)는 최대 40건을 그린 뒤 칸 밖으로 넘치는 줄을 숨김(최소 10건 보장, 시장판·창 크기 변화 시 ResizeObserver로 다시 맞춤, 건수 문구 갱신). 1100px 이하·모바일은 기존 10건/더보기 그대로. `style.css` 뉴스 목록 flex-basis 0·overflow hidden(칸 높이에 기여 안 함). skin-main 버전 20261210-fill-column.
- 검증: node --check, utf8 guard. 배포 후 미국·한국 탭 1440px 빈칸·잘린 줄 확인.

## 2026-12-10 눌림 거래량을 돌파일과 비교 (연구)
- 목적: 사용자 공유 영상("돌파 때 거래량 폭발, 조정 때 거래량 급감이 좋은 차트") 검증.
- 변경: `scripts/research/entry_timing_pullback_vs_breakout_volume.py`, `docs/ENTRY_TIMING_STUDY_2026-12-09.md` 추가 2절. 운영 불변.
- 결과: 상승기 눌림 거래량이 돌파일 이상이면 -1.37%(n315), 돌파일의 0.6배 미만으로 줄면 +0.5~+4.1%. 돌파일 거래량 폭발+눌림 급감 조합이 가장 나음. 하락기는 모두 손실.

## 2026-12-10 시장 이야기 목록(브리핑 아카이브) 요즘 스타일
- 목적: 사용자 "시장 이야기 대시보드 90년대 신문 같아, 보이지도 않고, 요즘 사이트처럼".
- 변경: `css/briefing-archive.css` 끝 @layer np.np.flat — 굵은 검정 테두리 상자·명조 제목·큰 세로 월 숫자·글 사이 굽은 연결선·메모 칸 연결선 제거, 흰 카드(옅은 선·둥근 16px·hover 그림자), 고딕 제목 20px, 회색 요약, 오른쪽 옅은 회색 메모 칸, 알약 꼬리표(종목 청녹), 월 머리 '12월' 고딕 28px. 760px 이하 한 단. 검색·필터·데이터 변경 없음.
- 검증: 운영 /category/마켓 브리핑 1600px에 브랜치 CSS 주입 확인. 모바일·다크 미확인.

## 2026-12-10 경제이야기 본문을 SKT형 스크롤로(카드 넘김은 버튼)
- 목적: 사용자 "경제 이야기도 똑같이 — 본문을 바꿔 달라" → 선택 "SKT형을 기본, 카드는 버튼으로".
- 변경: `js/learn-cards.js` 기본 모드 card→scroll(lc_mode=card 저장한 사람만 카드), 스크롤 모드에 buildSideLayout(왼쪽 고정 장 제목+단락 목록, 현재 단락 검정, 클릭 이동). `css/learn-cards.css` 1001px 이상 2단(398:750, 제목 최대 40px, 목록 20px, 본문 24px/1.8, 단락 상자 제거, 본문 h2 18px 라벨), 라이트 흰 바탕·#484848·강조 고딕 600. 1000px 이하는 기존 한 단.
- 검증: `node --check`, 로컬 1600px asset-allocation — 목록 7개, 3번째 단락에서 3번째 줄 검정. 다른 장·모바일·다크 미확인.

## 2026-12-10 경제이야기 한눈에 보기를 시장 이야기 단 편집으로
- 목적: 사용자 "시장 이야기 아주 맘에 들어, 경제 이야기도 똑같이", "목차 단어는 지워주고, 디자인 다시".
- 변경: `style.css` 끝 @layer np.np.flat — 카드 상자·그림자·큰 번호(01…)·'목차'·'전 20장'·쪽번호·소개 덧말 숨김, 세로 구분선 단, 높이 자동, 아래 얇은 선+'읽기 →'(보라), 제목 18/설명 14px 고딕. 넘김·카드 수·JS 변경 없음.
- 검증: 운영 홈 1600px 주입 확인. 모바일 미확인.
- 후속(사용자 "읽기 색상 보라→청녹"): '읽기 →' 색 #3617CE → var(--accent-dark,#075759).
- 수정(사용자 모바일 캡처): 카드 칸 폭을 20% 고정해 모바일에서 5칸으로 찌그러짐 → 화면별 --learn-columns 유지, 가로 간격만 0.

## 2026-12-10 시장 이야기 글 왼쪽 고정 제목·소제목 목록
- 목적: 사용자 "왼쪽에 큰 제목, 작은 제목은 밑으로, 마우스 내릴 때 해당 제목이 검은색"(security.sktelecom.com 거버넌스 구역). PR #1560의 단락별 왼쪽 제목을 대체.
- 변경: `js/skin-main.js` buildSectionLayout — .nbp-layout(왼쪽 .nbp-aside: 글 제목+소제목 목록, 오른쪽 .nbp-main), 스크롤 위치(화면 40% 선)로 현재 단락 목록만 .is-on, 목록 클릭 시 이동. `css/briefing-post.css` 1001px 이상 2단(왼쪽 34% sticky, 목록 회색 #c4c4c4→현재 검정, 본문 h2는 16px 작은 라벨, 원래 글 제목 숨김), 1000px 이하 한 단(기존 모양).
- 검증: `node --check`, 운영 1320번 글 1400px에서 브랜치 코드 주입 — 목록 10개, 3번째 단락에서 3번째 줄 검정. 모바일·다른 글 미확인.
- 후속(사용자 "본문이 너무 작아, 왼쪽으로 더 이동"): 1001px 이상에서 글 상자 1000→1440px, 왼쪽 30%·간격 72px, 본문 22px/1.85, 큰 제목 최대 46px, 목록 19px, 표 18px. 1920px 주입 확인(왼쪽 x269, 본문 x754·폭 891).
- 후속(사용자 "SKT처럼 해줘"): SKT 1440px 실측(왼쪽 398·간격 92·본문 750, 제목 56/1.5, 목록 20, 본문 24/1.8)으로 비율·크기 맞춤.
- 후속(사용자 "줄이자"): 왼쪽 큰 제목 56px→최대 40px(긴 제목 줄 수 축소).

## 2026-12-10 시장 이야기 글 2단 단락(왼쪽 제목·오른쪽 내용)
- 목적: 사용자 "SKT처럼 왼쪽에" — security.sktelecom.com처럼 소제목을 왼쪽 칸에.
- 변경: `js/skin-main.js` styleBriefingPost 7단계 — 본문 최상위 h2(또는 h2 감싼 제목 표)마다 다음 제목까지를 `.nbp-sec`(머리·본문 칸)로 묶고 번호(01…) 추가, 첫 제목 앞은 `.nbp-sec--lead`, 출처 블록 이후는 한 단(`--tail`). 제목 2개 미만 글은 그대로. `css/briefing-post.css` 2단 grid(왼쪽 26%·간격 56px·제목 sticky·단락 사이 옅은 선), 900px 이하 한 단. 원문 글 변경 없음.
- 검증: `node --check` 통과, 운영 1320번 글에 같은 코드 주입해 12단락 분리·왼쪽 제목 확인. 배포 후 운영 실측, 모바일·다른 글 미확인.

## 2026-12-10 시장 이야기 글 본문 화이트·보라 톤
- 목적: 사용자 "난 이걸(글 본문) 바꾸라고 한 것". 앞선 PR #1553·#1555는 홈 카드만 바꿨음.
- 변경: `css/briefing-post.css` 끝에 라이트 전용 덮어쓰기 — 글 안 --font-serif→고딕, 강조 #3617CE, 패널 #F9F7FE, 본문 #484848, 제목(.post-single-title) 고딕·검정, 소제목 보라 막대, 표 상자 흰 바탕+옅은 테두리·머리줄 라벤더, 글 페이지 배경 흰색. 다크·상승/하락색·그림 유지.
- 검증: 운영 1320번 글에 주입 확인(소제목 rgb(20,20,20)·Pretendard). 배포 후 운영 실측.
- 후속(사용자 "폰트 크기도", "마루부리체가 어울리지", "사이트 폰트 사이즈 참고"): 본문 마루부리 20px/1.8(모바일 17), 강조 고딕 600, 글 제목 마루부리 30~44px, 소제목 28/24px, 주석 15px, 표 17px. 그 사이트 실측(56/24/18/16px, 줄간격 1.5~1.8) 비율. 1차의 --font-serif→고딕 덮어쓰기 제거, 사이트 강제 글꼴(@layer np !important)을 이기도록 @layer np.np.flat에 배치.

## 2026-12-10 시장 이야기·경제이야기 보라 톤 → 청록
- 목적: 사용자 "보라색 노노 청록색". #1553·#1555·#1557의 보라(#3617CE)·라벤더 면(#F9F7FE)이 사이트 강조색(청록 #075759)과 따로 놀았음.
- 변경: `style.css`(시장 이야기 최신 글 표지·더 보기·진행 막대 손잡이·경제이야기 카드 아이콘/호버 11곳), `css/briefing-post.css`(시장 이야기 글 본문 강조·소제목 막대·표 머리 5곳)를 청록 #075759·연청록 면 #EEF4F1(`--ui-accent-soft`와 같은 값)로 교체. `js/skin-main.js` briefing-post.css 버전 20261210-teal. 다크 모드는 기존 --dk-* 그대로.
- 검증: 보라 값 잔존 0건(grep), node --check, utf8 guard. 배포 후 운영 계산색 확인.

## 2026-12-10 시장 이야기 화이트·보라 톤
- 목적: 사용자 "security.sktelecom.com처럼 깔끔하게, 색상도". 흰 바탕·검정 글자·회색 보조·보라 포인트(#3617CE)·라벤더 면(#F9F7FE).
- 변경: `style.css` 시장 이야기 카드 블록 뒤 라이트 전용 덮어쓰기(제목 명조→고딕 굵게 #141414, 본문 #666, 날짜·공유 #767676, 최신 글 라벤더 알약, 더 보기·hover 보라, 구분선 #ececec). 다크·레이아웃·줄 수 변경 없음.
- 검증: 운영 홈에 같은 CSS 주입해 PC 확인 → PR #1553 배포 후 운영 실측(제목 rgb(20,20,20)·더 보기 rgb(54,23,206)).
- 후속(사용자 승인): 진행 막대 보라 손잡이·옅은 회색 트랙, 경제이야기 카드 제목·큰 번호 고딕, 아이콘 라벤더 원+보라 선, hover 보라. 운영 주입으로 확인.

## 2026-12-10 홈 대시보드 섹션 정렬 통일
- 목적: 사용자 "대시보드 UI 손 좀 봐줘. 정렬 맞춤에 신경써서, 요즘 스타일로".
- 실측(1440px, 수정 전): 데이터 카드 글줄 x=49(공통 28px 32px), 실시간 종목판 제목 x=67(알약 띠 안쪽 18px), 시장 이야기 x=34·경제이야기 x=35(18px 여백), 테두리색(잉크 14% vs #ECE8E1)·모서리(20px vs 6/12px) 제각각. PC 2단 아래 끝 시장판 1434 vs 뉴스 1234.
- 변경: `style.css` 끝 np.np 블록 — 시장 이야기·경제이야기 박스 여백 `--ui-card-padding-lg`·테두리 `--ui-border`(다크 `--dk-line`)·모서리 `--ui-radius-card`, 실시간 종목판 제목 띠 좌우 여백·배경 제거, 1101px 이상 경제 종합뉴스 칸을 늘려 시장판과 아래 끝 정렬.
- 검증(운영 페이지 주입): 1440px 모든 섹션 제목·첫 내용 x=49, 2단 아래 끝 동일, 390px 모든 제목 x=31·가로 넘침 없음. 배포 후 재확인.

## 2026-12-10 검색기 하락장 판정을 매수 당일 지수 등락으로 (market-day-v1)
- 목적: 사용자 지시 "60일선 말고 그날 등락률", "1.5%는 좁다" → 검증 후 "응 그렇게 해".
- 변경: `scripts/cloud-vm/market_day.py`(신규 공통 판정), `kiwoom_9pay_live.py`(신호·상태에 marketDay), `shape_scan.js`(주도주 60일선 숨김 해제·marketGate), `shape_scan.py`(entryDayOk 집계), `js/pattern-scan.js`(안내 문구), 연구 `scripts/research/market_regime_gate_study.py`, 문서 `docs/MARKET_DAY_GATE_2026-12-10.md`.
- 검증: pytest market_day 4·9pay/exit_plan/shape 등 61 통과(deploy_check watch_paths 1건은 변경 전에도 실패하는 기존 실패), node 검색기 테스트 12개·UTF-8 가드 통과. Oracle DB 실측: 평균 절대 등락 2.86%, 9/15 이후 하락일 17일.
- 배포: master→VM(20:00 이후)·Pages. 자동매매 주문 기준·PC 수신 계약 불변. 미완료: 장중 표시 확인, 실시간 적용 성과.

## 2026-12-10 조건검색 `9pay_장중1차` 거래량 필수 조건 제거
- 목적: 첫 장중 관찰에서 조건검색이 순위 감시보다 늦음(전달 0.6초, 조건 D 충족 대기 최대 31분). 사용자 지침: 거래량 비율은 동점 우선순위, 필수 아님.
- 변경(영웅문, 사용자): `A(4~20%) and E and H`. 서버 코드 변경 없음. 20:56 자동 재등록은 저장 전 구버전 103건으로 거절, 저장 후 서버 확인 78건·실시간 등록 정상.
- 미완료: 다음 장 재등록·포착 시각 비교, 편입 종목 우선순위(차트 모양→거래량) 서버 계산.

## 2026-12-10 시장 이야기·경제이야기 머리글 여백 정렬
- 목적: 사용자 "여백 정렬 좀 다시 확인". 1440px 실측: 시장 이야기 머리글 x=34인데 첫 글 글줄 x=54(앞서 첫 단에 준 20px), 경제이야기 머리글 간격 작은 문구→제목 0·제목→설명 6px·설명 15.3px로 시장 이야기(11/11/14.4px)와 다름.
- 변경: `style.css` 시장 이야기 첫 단 padding-left 0 복구(머리글 선 정렬, '최신 글' 표지 안쪽 여백은 유지), 경제이야기 머리글 h2 margin 11px 0·설명 14.4px·머리글 아래 여백 정리(nav gap 18px).
- 검증: 배포 후 운영 실측.

## 2026-12-10 경제이야기 한눈에 보기 머리글을 위쪽 한 줄로
- 목적: 사용자 "이것도 한줄로 바꿀까 → 그렇게 하자". 왼쪽 표지 칸이 세로를 통째로 차지하고 아래가 비어 있었음.
- 변경: `style.css` 끝 np.np 블록 — `nav.site-footer-learn` 1단, `.learn-intro`를 머리글 격자(작은 문구·제목·설명 | 오른쪽 '전 20장'), 소개 보조문·쪽 표기(folio) 숨김(구분선은 기존 '목차' 머리선), 1101px 이상 목차 5열. `css/home-weekly-report.css` 휴장판 2단 격자 → 1단. 문서: `docs/policies/frontend.md`.
- 후속: 사용자 "2줄이잖아. 1줄로" → 목차 카드도 가로 한 줄(grid-template-rows:auto), 나머지는 기존 화살표·쪽수로 넘김.
- 후속: 사용자 "목차 ---- 가로줄은 지워" → `.learn-toc-head i` 가로줄 삭제(머리글·목차 사이 선 없음).
- 검증: 배포 후 운영 PC·모바일 확인.

## 2026-12-10 휴장 '이번 주 주요뉴스' 카드 요약 표시·빈 공간 정리
- 목적: 사용자 지적("휴장 쪽인데 왜 제목만 나와", 카드 가운데 큰 빈 공간).
- 원인: `home-weekly-report.js` 카드가 `summary_ko`/`description_ko`만 읽는데 서버(`/domestic-news`·`/foreign-news`)는 이 필드를 주지 않음(코드 전체에 생산처 없음). 요약이 늘 비고, `.wd-news-topics{margin-top:auto}`+카드 최소 높이 420px가 관련 분야를 아래로 밀어 빈 공간 발생.
- 변경: 국내 기사는 수집 API가 이미 담는 한국어 `description`(네이버 발췌)을 요약으로 표시(4줄 말줄임, 제목과 같으면 생략). 미국 영문 발췌는 넣지 않음. 요약 없는 카드는 `.is-title-only`로 최소 높이·관련 분야 아래 밀기 해제. `?v=20261210-news-summary`(JS·CSS, skin-main·guest-home 로더).
- 검증: 정적 Playwright 미리보기(모의 카드) PC·모바일 전후. test_home_weekly_report_css·closed_briefing·weekend_native_content·closed_countdown 통과, test_weekend_dashboard 3건은 수정 전과 동일 실패(기준선).
- 배포: master → Pages. 미완료: 운영 API의 주간 목록 description 실제 채움 비율 미확인(이 환경에서 VM 접속 차단).

## 2026-12-10 시장 이야기 첫 단 여백·본문 2줄 추가, 경제이야기 책등 제거
- 목적: 사용자 지적 "너무 딱 붙었어 · 본문 2줄 더 · 두번째 저 효과 없애줘"(경제이야기 왼쪽 책등 그림자).
- 변경: `style.css` 시장 이야기 첫 단 padding-left 0 제거(모든 단 같은 여백), 본문 미리보기 5→7줄(모바일 4→6), `nav.site-footer-learn::before` 책등 그라데이션 규칙 삭제(제본선·카드 등 다른 책 표현은 유지). UI_GUIDE·frontend 정책 줄 수 갱신.
- 후속: 사용자 "최신글 음영 왜 안고쳤어" — '최신 글' 표지 padding이 공통 리셋에 져 0px(글자가 음영 끝에 붙음) → padding 2px 8px !important. (앞서 "딱 붙었어"를 첫 단 여백으로만 해석해 놓침)
- 후속: 사용자 "여기도 이거 제거해야지" → 경제이야기 소개와 목차 사이 제본선 그라데이션(`.learn-card-area::before`)도 삭제.
- 후속: 운영에서 본문이 3줄로 계산됨(다른 `.post-excerpt` 3줄 클램프 규칙이 이김) → 시장 이야기 line-clamp에 !important.
- 검증: 배포 후 운영 화면 확인.

## 2026-12-10 홈 시장 이야기를 경제신문 단 편집으로 개편
- 목적: 사용자 작업지시서 "사진 없이 읽는 경제신문" — 펼친 노트 카드 제거, 제목·본문·구분선 중심.
- 변경: `style.css` 노트 블록 2개(철 구멍·`노트 NN`·펼친 노트 종이·중앙 접힘·drop-shadow·PC 520px)와 휴장 카드 테두리/폭·장중 342px 카드 폭·노트 여백 규칙 제거 → np.np 신문 단 블록 1개(PC 3단/≤1100 2단/≤720 1단, 세로 구분선, '최신 글'은 첫 글 CSS 표지, 제목 18/16px 3줄, 본문 14/13px 5/4줄, `공유 | 더 보기 →`, 다크 `--dk-*`). `js/skin-main.js` `NineHomeBriefing.build` 미리보기 정리(`<br>`→공백, 공백 접기, 제목 반복 제거, 빈 미리보기 숨김). 비회원 홈·휴장은 같은 마크업이라 함께 적용. 문서: `docs/UI_GUIDE.md`, `docs/policies/frontend.md`.
- 검증: 운영 페이지에 새 규칙을 주입해 1440(3단)·1024(2단)·390(1단, 가로 넘침 없음)·다크 확인, node --check, utf8 guard. 배포 후 운영 확인은 아래 줄.
- 후속(같은 날): 운영 확인에서 인덱스 요약 줄바꿈 처리(`skin-main.js` '인덱스 요약 텍스트 줄바꿈 개선')가 build 뒤에 `<br>`을 다시 넣어 미리보기가 줄 단위로 끊김 → `.home-briefing-card` 안 요약은 건너뜀.
- 미완료: 카테고리 표시는 원본 카드에 `마켓 브리핑` 외 분류가 없어 생략(임의 생성 금지). 티스토리 요약이 문단을 붙여 내보내는 곳("제외고래")은 원본 데이터라 그대로.

## 2026-12-10 증시온도 거래대금 상위 섹터 NEW 배지 간격
- 목적: 사용자 지적 "자동차 뒤에 NEW가 너무 딱 붙었다". 레이어(np.np) 안 margin-left 6px·padding이 style.css 비레이어 리셋에 져 0으로 계산됨.
- 변경: `css/market-temp.css` `.mt-sf-chg` margin-left·`.is-new` padding에 !important, `js/skin-main.js` 증시온도 자산 버전 20261210-new-gap.
- 검증: 운영 계산값 확인(수정 전 margin 0). 배포 후 재확인.

## 2026-12-10 하단 법률·이용 안내 및 릴리스 노트 갱신
- 목적: 사용자 요청. 현재 메뉴 표시명, 공개 가상자산 탭, 메모·MY 처리, GAS 조회 이전, 최신 학습 및 검색 기능과 기존 안내 정합성 개선.
- 변경: `legal/terms.html`, `legal/privacy.html`, `legal/opensource-license.html`, `release-notes.html`, `legal/guide.html`. 기존 시행일·문의 이메일·과거 이력 및 라이선스 고지 유지. 서버·스킨·권한·주문 설정 불변.
- 검증: 저장소 정책·소스·작업 이력 대조, UTF-8·내부 앵커·문의 주소 정적 검사. 운영 페이지·법률 적합성·외부 공급자의 보관 정책 및 서버 실상태는 별도 확인 필요.
- 배포: master → Pages. 실제 운영 반영 별도 확인.

## 2026-12-10 '마켓브리핑' 표시명을 '시장 이야기'로 변경
- 목적: 사용자 요청(대동여지도 이름 변경과 같은 방식).
- 변경: 메뉴(`js/skin-menu.js`, 아이콘 판정은 옛 이름도 인식), 홈·휴장 화면 섹션 제목·안내·aria(`js/skin-main.js`, `js/guest-home.js`, `js/home-widgets.js`, `js/home-weekly-report.js`), 카테고리 목록 머리말 'MARKET STORY / 시장 이야기', 비회원 안내(`js/access-landing.js`), 시스템 상태 화면명. 티스토리 카테고리명·주소(`/category/마켓 브리핑`)와 글 분류 판정(data-cat·배지 비교)은 그대로.
- 검증: test_ui_ia 실패 34건 수정 전과 동일(기준선, 라벨 단언 3건 갱신), test_home_first_paint·briefing_archive·briefing_post_format·access_gate·utf8 guard 통과.
- 배포: master → Pages. 미완료: 티스토리가 직접 그리는 글 배지·브라우저 탭 제목의 '마켓 브리핑'은 카테고리 이름이라 바뀌지 않음(티스토리 관리에서 카테고리명을 바꾸면 주소도 바뀜). 법률·이용안내 HTML 표기 유지.
## 2026-12-10 연구 PR 3건(#1421·#1375·#1349) 최신 master로 이식·병합
- 목적: 사용자 지시("병합해")로 오래된 초안 연구 PR을 병합. 원본 브랜치가 master와 WORK_HISTORY 충돌이라 같은 내용을 최신 master에 이식했다.
- 변경: 연구 스크립트 6개·섹터 주기 문서·docs/README 1줄 신규. 운영·검색기·주문 코드 무변경. 아래 원본 이력 3건 원문 보존.
- 검증: py_compile·node --check 통과. 각 연구의 실데이터 결과·미완료는 원본 항목 그대로(Oracle 실행 미측정 포함).

## 2026-12-03 연구: 파동 각도 배수와 이후 수익 검증(일회성)
- 목적: PR #1420의 '직전 반대 파동 각도 대비 배수' 등급이 이후 5/10/20일 수익과 관계있는지 Oracle 일봉(2024-06-24 이후)으로 검증. 운영 기능·서버 설정 변경 없음.
- 변경: `scripts/research/wave_ratio_study.js`(공통 `js/auto-wave.js` 중파동·chart-core 각도 식 재사용, 확정 봉 다음 날 시가 진입, 왕복 0.3% 비용, 같은 날 전종목 평균 대비 초과수익).
- 검증·결과: 합성 일봉 실행 확인. Oracle 실행 결과는 스레드 보고 참조.
- 재검증(사용자 차트 지적): 모드 C 추가(하락/직전 상승 배수, 상승 전환 확정 진입), 보유 60·120봉, 다음 하락 확정 청산(전종목 동일가중 지수 대비), 120봉 내 직전 고점 회복률, `CODES` 보통주 필터.
- 고가 기준(사용자 지시): `scripts/research/wave_ratio_target.js` 추가. 같은 이벤트의 20/60/120봉 목표가(+5~30%) 고가 도달률·봉 수·MFE, 지정가 매도(시가 갭은 시가 체결)·손절 -10% 병행(같은 봉 동시 도달은 손절 우선), 같은 날 전종목 동일 규칙 비교군.
- 각도 먼저(사용자 지시 "전환은 이미 늦어"): `scripts/research/wave_angle_early.js` 추가. 확정 고점 뒤 현재 저점 기준 1ATR 상승 시점(E1)·저점 후 3봉(E2)의 상승/하락 각도 배수로 전환 확정 전 신호를 만들고 같은 고가 기준 평가(`MODES` 환경변수)로 비교.

## 2026-11-29 섹터 상승→하락 기간·외국인 매집 시점·뉴스 시점 연구
- 사용자 요청: "보통 상승한 섹터는 얼마 만에 하락했어? 뉴스랑 일봉상으로", "외국인 매집이 얼마 전에 이뤄졌는지도 봐", "oracle에 있잖아 저장 좀해".
- 변경(연구 전용, 운영·검색기·주문 무변경): 신규 `scripts/research/sector_cycle_study.py`(Oracle `spring_export_cache.py`·NAVER `fetch_naver_flow_cache.py` 공통 캐시 형식, `sectors-v3.js` 동일가중 섹터 지수, 지그재그 상승/하락, 외국인·뉴스 이벤트 스터디와 무작위 비교군, Oracle `news_momentum.db` 읽기 전용 옵션), 신규 `scripts/research/sector_news_gdelt.py`(GDELT 일별 보도량), 결과 `docs/SECTOR_CYCLE_STUDY_2026-11-29.md`, `docs/README.md` 색인.
- 결과(NAVER 2021-06~2026-11, 35개 섹터·고점 확정 상승 375개): 저점→고점 중앙 38거래일(+33.8%), +15% 확인→고점 20일, 고점→−10% 9일, 고점→다음 저점 −17.5%/20일. 외국인은 저점 직전 1주 최대 순매도(t−8.0)·저점부터 순매수·고점 직전 1주 최대 순매수(t+5.8)·고점 뒤 약 15일 순매도로 선행 매집 없음(누적선 바닥 기준 '70일 선행'은 비교군 66일과 같아 착시). 민감도 7개 설정에서 같은 방향. 뉴스(GDELT 22개 섹터·135구간, 예비): 보도 정점이 가격 고점보다 중앙 7거래일 늦고(기사 2,000건 이상 16개 섹터는 9일, 고점 전·당일 34~39%) 보도량이 가장 많은 때는 고점 뒤 20~30일, 상승 중 보도량은 평소 수준(1.0배). 섹터를 늘릴수록 늦는 날 수가 줄어 전 섹터 규칙은 아님.
- 미완료: Oracle DB 실행(이 세션은 SSH 불가, PC 폴더가 클라우드 세션에 미제공) — 문서 8절 명령으로 실행 필요. 뉴스는 GDELT 한국 매체 영문 기사(2024-06~) 기준이며 국내 한국어 기사량과 다르다. GDELT 32개 섹터 중 22개 수집·9개 실패(429: 자동차·조선사·우주항공·금융·증권·K뷰티·연예기획사·철강/제련·디스플레이)·통신장비는 13건뿐이라 제외.

## 2026-11-27 연구용 일회성: MA112/224 지지+급등이력+돌파 단타 패턴 백테스트 스크립트
- 목적: 사용자 요청(Oracle `ohlc_snapshot.db` 전종목 일봉으로 지지·저점유지·급등이력·거래량 재증가·돌파 패턴의 성공/실패 집계). 운영 기능과 분리된 연구용이며 운영 코드·DB는 수정하지 않는다.
- 변경: `scripts/research/support_breakout_surge_study.py` 신규(`signal_backtest.py` 규칙 재사용: D+1 시가 진입·왕복 0.4%·N=5/10/20·MFE/MAE·±5% 선도달·5일 쿨다운, DB는 `mode=ro`). 비교군 ALL·같은 신호일 전종목 평균·조건4+5만·조건1+2+3만. 기존 `signal_backtest.py`·운영 파일 미변경.
- 검증: `--selftest`로 조건 5개를 명세 원문 구현과 3,512지점 대조·`signal_backtest.outcome()`과 수익률/MFE/MAE/선도달 대조 불일치 0건, 합성 DB로 전체 파이프라인 실행 확인.
- 미완료: 이 세션에서 `ssh 9pay`(Oracle)에 접속하지 못해 실데이터 기간·종목 수·결측·성과는 미측정. Oracle에서 실행한 결과가 필요하다.

## 2026-12-10 증시온도 HOT 섹터를 평소 대비 거래대금 배수로
- 목적: 사용자 지적(거래대금 1위로 뽑으면 매일 삼성전자·SK하이닉스 섹터)·결정(섹터별 오늘 거래대금 ÷ 최근 5거래일 평균 배수, 20일 대신 5일).
- 변경: `scripts/cloud-vm/market_temp_data.py` hot_sector(전 섹터 대상, 기준선 있는 같은 종목 집합으로 배수, 안전장치: 평소 하루 500억 이상·기준선 종목 2개 이상·5일 중 3일 이상 이력, 평균 상승 섹터 우선·없으면 배수 1위를 하락으로). `market_temp.py` 결과 `industryHotSector`, `main.py` `/industry-flow`에 `hotSector`. `js/market-temp.js` HOT 줄은 hotSector 사용(없으면 기존 거래대금 기준으로 물러남), 문구 '평소(5일 평균) 대비 N배(HH:MM 장중 누적)', 표 🔥도 같은 섹터. 기존 거래대금 표·20일 flow_multiple 계약은 유지. API_REFERENCE 갱신. 캐시 버전 `20261210-hot-multiple`.
- 검증: test_market_temp_industry_flow 신규 4건 포함 통과, test_market_temp* 16건 실패는 수정 전과 동일(기준선). Playwright로 HOT 줄·표 PC/모바일/다크, 서버 값 없을 때 기존 기준 확인. 운영 데이터(16:41) 기준 상위 10개 중 배수 최대는 IT서비스 2.15배(20일 기준값, 5일 값은 배포 후 확인).
- 배포: master 병합 시 Pages + VM(장중 자동배포 보류 → 장 마감 뒤 반영, API 재시작 필요). 미완료: 배포 후 실제 5일 배수·HOT 선정 확인.

## 2026-12-10 대동여지도 명칭·전체 산업 상승률 정렬·증시온도 HOT 섹터 🔥
- 목적: 사용자 요청. ① 메뉴·화면 명칭 '마켓 대동여지도' → '대동여지도' ② 대동여지도 오른쪽 '전체 산업' 목록을 상승률 순으로 ③ 증시온도 HOT 섹터를 HOT 줄·업종 로테이션과 같은 불(🔥) 표시로.
- 변경: `js/skin-menu.js` 메뉴 라벨, `js/market-map.js` aria-label·분야(그룹) 정렬을 오늘 평균 등락률 내림차순(미확인은 0으로 두지 않고 뒤, 동률은 시총 합→이름)으로, 종목 목록은 기존 시총 순 유지. `js/market-temp.js` 거래대금 상위 섹터 표의 HOT 섹터(hotSectorRow_, 평균 상승일 때만) 이름 앞 🔥, 안내 문구 명칭. `js/system-health.js` 화면명. 캐시 버전 market-temp `20261210-hot-fire`, market-map `20261210-rate-sort`.
- 검증: test_market_map_extra_quotes(상승률 정렬 단언 추가)·graph 통과, utf8 guard 통과, Playwright로 섹터 표 PC/모바일/다크 확인(🔥는 HOT 행만, 하락 HOT엔 없음). test_market_map·zoom·ui_ia 뉴스 4건 실패는 수정 전과 동일(기준선), market_map_ui·compact_ui는 msedge 없음.
- 배포: master → Pages. 미완료: 법률·이용안내·릴리스 노트 HTML과 학습 검색 색인의 '마켓 대동여지도' 표기는 별도 범위로 그대로 둠. 운영 화면 확인.
## 2026-12-10 기업분석 이야기 지배구조·경영권 승계 추가
- 목적: 사용자 요청. 재무제표와 주가의 관계에서 이사회·대주주·경영권 승계 및 일반주주 이해관계로 확장.
- 변경: `learn/company-analysis.html` 배당수익률 뒤 5개 카드(이사회, 지분·의결권, 승계, 주가 누르기·지배구조 할인, DART/KIND 확인), 가상 사례·SVG·표·퀴즈 2개·공식 법령 링크. 기존 ID·공통 CSS/JS·skin.html 유지.
- 검증: 원문 기반 치환 앵커, ID 중복/내부 링크, section 개폐 수, U+FFFD 검사. 상법·상증세법·자본시장법 조문 확인. 실제 브라우저 PC/모바일/다크 미검증.
- 배포: master → Pages. 이력 보존, 배포 완료 여부는 별도 확인.


## 2026-12-10 뉴스 주별·월별 핵심 키워드 표 강조
- 목적: 사용자 요청("주별, 월별 표는 좋은데 좀 눈에 띄게"). 집계·데이터·API는 변경 없음(화면 표시만).
- 변경: `js/main-news.js` 기간 표 키워드를 쉼표 글자 → 칩(`.mn-period-chip`, 1순위 `.is-top` 채움), 오늘이 든 기간 행 `.is-current`+`진행 중` 배지·aria-current, 빈/실패 행 `.is-empty` 흐리게, 주차 열 50→62px. `css/main-news.css` 기존 기간 표 블록 안에서 칩·현재 행·빈 행·다크(`--ui-*` 토큰)·모바일 규칙. `js/skin-main.js` `?v=20261210-keyword-chips-v1`.
- 검증: Playwright 로컬 하네스(모의 키워드 응답, 실제 main-news.js·CSS)로 PC 1280·모바일 390·다크·주별/월별 전후 캡처, 콘솔 오류 없음. test_news_keyword_history_dates·test_news_keyword_cloud 통과, test_news_week·test_news_24h는 수정 전과 동일 실패(기준선).
- 배포: master → Pages. 미완료: 운영 화면 실데이터 확인.

## 2026-12-10 호가창 '오늘 흐름'에 전일 대비 병기·갭 되돌림 표현
- 목적: 사용자 지적(15:09 KST, KODEX SK하이닉스단일종목레버리지 전일 대비 +5.48%인데 한 줄은 '시가 대비 -4.55% · 당일 범위 하단'+파란 강한 하락 화살표).
- 변경: `js/order-book.js` 한 줄 앞에 머리말과 같은 실시간 전일 대비 등락률, 시가 대비 뒤에 '갭상승 후 밀림/갭상승분 반납/갭하락 후 반등/갭하락분 회복'. 당일 기준(시가 대비+범위 끝) 강한 화살표는 전일 대비와 같은 방향일 때만(최근 5분 고점·저점 구조 화살표는 유지). `js/stock-workspace.js` 시각 없는 시세 틱은 직전 체결 시각을 이어 써 머리말 '체결시각 미제공' 깜빡임 제거.
- 검증: test_order_book_regular_flow 갭상승 사례 추가, order-book JS 11개·workspace flow·utf8 guard 통과.
- 배포: master → Pages. 미완료: 운영 화면 실측.

## 2026-12-10 마켓 브리핑 양식 갱신(제목 띠·표/그래프 패널·출처·작성기준)
- 목적: 사용자 지시(첨부 2장). 제목은 옛 선 양식 → 사이트 제목 띠(둥근 #FAF8F3·#075759·1.12em), 표·그래프 상자 #FAF8F3·가운데 정렬, 출처 `뉴스이름 | 제목`, 글 끝 작성기준 한 줄.
- 변경: `.claude/skills/tistory-post-html/SKILL.md` 인라인 양식(제목·표·그래프 상자·출처·작성기준·검수표). `css/briefing-post.css` 맨 바깥 `.nbp-table-wrap`·SVG 상자 패널·가운데·칸 가운데(글에 적힌 text-align은 유지). `js/skin-main.js`·테스트 `?v=20261210-panel-center`.
- 추가(15:02 사용자 "제목이 반복된다"): 차트 상자 제목 `.ma-title`이 바로 앞 제목(h3 등)과 같으면 `.nbp-dup-title`로 숨김(원문 보존). 운영 1320에 새 JS·CSS 주입 확인: 차트 제목 15개 중 중복 5개만 숨김. `?v=20261210-dup-title`.
- 추가(15:00 사용자 "표 첫 줄과 내용 정렬", "딱 붙은 거 띄워"): 1320 실측 — 머리칸 인라인 text-align:left·표 상자 인라인 margin 아래 8px이 공통 규칙을 이김. 표 칸 전부 가운데(!important)·상자 위아래 14/24px 고정, 글 속 차트 `.ma-panel`도 #FAF8F3 상자·좌우 18px. 운영 1320 글에 새 CSS 주입해 Playwright 확인. `?v=20261210-table-align`.
- 추가(14:52 사용자 "chatgpt가 포스팅해도 적용"): 공용 양식 `docs/MARKET_BRIEFING_POST_TEMPLATE.md`(규칙·조각 HTML·검사표, raw URL로 ChatGPT가 읽음) 추가, 스킬에 공용 원본 링크.
- 추가(14:51 사용자 "한줄요약 위 빈칸"): 기준일 줄 18px + 첫 제목 36px 겹침 → 기준일 줄 바로 다음/글 첫 제목 margin-top 0. 양식 첫 제목도 동일. `?v=20261210-first-gap`.
- 정정(14:50 사용자 "둥근 띠가 아니고 위아래 얇은 선"): 제목 양식 = 첨부(위·아래 1px 선 사이 청록 명조 1.12em). h2·`.nbp-heading` 띠 → 선, 기준일 줄은 원래 모양으로 복구(14:48 띠 철회). 양식 h2 인라인 동일. `?v=20261210-heading-lines`.
- 정정(14:48 사용자 "번호는 없애", "첨부파일이 제목 양식"): 2번→1번 대상은 글 맨 위 기준일 줄. `.nbp-basis`를 선 사이 회색 글 → 둥근 #FAF8F3 띠·청록·13px로. 글 끝 작성기준은 선 없는 13px 회색 글(`.nbp-basis-end`만). 양식 제목 번호 제거. `?v=20261210-basis-band`.
- 추가(14:44 사용자 "첨부 2번"): 글 끝 작성기준 줄을 첨부 2번 모양(위·아래 1px 선, 13px 회색)으로. `styleBriefingPost`가 출처 밖 마지막 "작성기준" 줄에 `.nbp-basis-end` 부여, 양식 인라인도 동일. `?v=20261210-basis-end`.
- 검증: test_briefing_post_format 통과, U+FFFD 신규 없음, Playwright 정적 미리보기(제목 띠·표·SVG 패널·출처·작성기준). 배포: master → Pages. 미완료: 운영 글 PC/모바일/다크 실측.

## 2026-12-10 클렌징 타임(일일 화면 초기화) 추가
- 목적: 사용자 요청. 한국장(지수·투자자 동향·거래량·주간선물)과 증시온도 새벽 미국 장 브리핑을 KST 06:00에 초기화. 미국장은 사용자 선택(결정 카드)으로 23/5 거래의 거래소 점검 1시간 시작(KST 10:00, 서머타임 09:00)에 초기화.
- 변경: `js/skin-shell.js` MarketHours.cleansing()(국내 거래일 06:00~09:00·주간선물 08:45 해제, 미국 us().phase==='maintenance'; 주말·공휴일·휴장 표 없는 해는 제외). `js/skin-main.js` applyHomeCleansing(30초 확인)이 data-home-cleanse 속성·제목 줄 배지·안내 문구만 붙이고 `css/home-market-board.css`가 전날 등락·장중 차트·누적 수급·시장 방향/비율/업종/변동성·미국 ETF '지금' 열을 가림. 지수·선물 가격은 '전일 종가'로 흐리게 유지. `js/market-temp.js` 06:00~07:00(오늘 브리핑 수신 전) "새벽 미국 장 브리핑 · 오늘 · 06:00 초기화 · 07:00 확정 대기". 값·캐시·서버 응답 불변. CSS·market-temp ?v= 갱신.
- 검증: 신규 `test/test_cleansing_time.js`(경계 06:00/08:45/09:00·토요일·공휴일·2028·미국 10:00/11:00·서머타임·브리핑), test_market_temp_briefing·test_closed_countdown·utf8 guard 통과. 홈/증시온도 기존 실패 16건은 수정 전과 동일(기준선). Playwright 시계 고정 06:30·08:50·09:10·10:20·11:10 PC/모바일/다크(데이터 API 차단 환경이라 값은 비어 있음).
- 배포: master → Pages. 미완료: 운영 데이터가 있는 실제 06:00·10:00 화면 확인.

## 2026-12-10 호가창 최근 체결 '방향 미제공' 수정 (키움 0B 상시 전달)
- 목적: 사용자 제보(09:07 KST 장중, 2,660원대 종목 최근 체결이 전부 'REST 체결 수신 · 방향 미제공').
- 원인(장중 실측 09:08~09:20 KST, 관리자 브라우저 wss 수집): `realtime_quotes.py`가 단일 종목(상세 호가) 모드에서 KIS H0UNCNT0이 등록·대기 상태면 키움 0B를 끊음. NXT 미거래 종목(032820·010170)은 KIS 통합 체결·호가 프레임이 25~35초 동안 0건이라 실시간 체결이 없고 REST 표본만 남음. NXT 종목(005930·247540·086520)은 KIS 추정 방향(estimate/unknown)만 표시.
- 변경: `scripts/cloud-vm/realtime_quotes.py` `_forward_kiwoom_event` — 등록 종목의 키움 0B를 항상 전달. `js/order-book.js` 키움 우선 유지, KIS 전환 공백 10초→60초(같은 체결이 두 공급자로 와 목록이 번갈아 지워지지 않게).
- 검증: test_realtime_quotes 11(신규 1), kiwoom/kis hub·order_book 32 통과·16 skip, order-book JS 테스트 11개 통과, utf8 guard. test_ninepay_feed_reliability는 로컬 fastapi 부재로 수정 전후 동일 수집 오류.
- 배포: master 병합 시 VM 자동 배포(API 재시작 포함)·Pages. 미완료: 병합·배포 후 장중 실측.

## 2026-12-10 홈 주요 ETF '지금' 열 5종 추가(DIA·IWM·SCHD·TLT·GLD)
- 목적: 사용자 요청("안나오는 ETF" → "ㅇㅇ"). 기존 '지금' 열은 /futures의 QQQ·SPY·SOXX 시간외 관측만 있어 나머지 5종이 '–'.
- 변경: `foreign_futures.py` EXTRA_EQUITY_ETFS(네이버 코드 실측 DIA·IWM·GLD 무접미사, SCHD.K, TLT.O)를 미국 시간외에 30초 주기당 1종씩 번갈아 저장(종목별 약 2.5분, 세션 차트 기록 없음, 주기당 요청 9회로 기존 예산 10회 이내). `main.py` /futures 명시 요청 허용·출처 문구, `js/skin-main.js` 요청 심볼·머리글 설명.
- 검증: 신규 `test/test_home_etf_now_extra.py` 2건, `test_us_23h_sessions` ETF 호출 수 3→4 갱신(예산 검사 유지). 관련 테스트 수정 전후 동일(기존 Windows 실패 50·오류 1). Oracle에서 5종 실시간 응답 실측: IWM·SCHD·TLT·GLD 값 수신, DIA는 마지막 체결 20분 초과로 기존 규칙대로 미표시.
- 한계: 미국 정규장 시간에는 기존 3종과 같이 시간외 관측이 없어 '–'.

## 2026-12-10 홈 ETF '지금' 툴팁 KST 중복 제거
- 변경: `js/skin-main.js` fillHomeEtfNow 툴팁에서 `homeKstTime()`이 이미 붙이는 ' KST'를 한 번 더 붙이던 문자열 제거("07:36 KST KST 관측" → "07:36 KST 관측").
- 검증: 문자열 1곳 치환, node 구문 검사, U+FFFD 없음. 배포: master → Pages.

## 2026-12-10 눌림 지정가 매수 거래량 구분 (연구)
- 목적: 사용자 질문 "눌림 -3% 매수 때 거래량을 같이 봐야 하지 않나". 
- 변경: `scripts/research/entry_timing_pullback_volume.py`, `docs/ENTRY_TIMING_STUDY_2026-12-09.md` 추가 절. 운영 불변.
- 결과: 상승기 눌림 당일 거래량이 평소 수준(0.8~1.5배)일 때만 +3.07%(n206), 적거나 많으면 손실. 하락기는 모두 손실.
- 미완료: 사전 후보 장중 감시 설계에 '눌림 거래량 보통' 조건을 기록 항목으로 포함.

## 2026-12-09 사이트 업종 분류 familiar-v3로 통일
- 목적: 사용자 지시 "다 통일시켜". 검증 결과 증시온도 HOT·자금흐름·로테이션은 familiar-v3였지만 홈 주도·주의 업종(GAS 시총 버블 `sectors`)은 예전 테마 37개, 로테이션은 3종목 미만 업종 4개(메모리반도체=SK하이닉스, 원자력, 환경, 정보기술)를 빼서 59개 중 55개만 표시.
- 변경: `scripts/cloud-vm/main.py` `/gas?bubble=1` 응답 종목에 공통 업종 `industry`·`classification` 추가(기존 `sectors` 유지). `js/skin-main.js` 홈 주도·주의 업종은 `industry`로만 묶음(캐시 키 v2). `scripts/cloud-vm/sector_rotation.py` MIN_MEMBERS 3→1, `js/home-sector-rotation.js` 상세에 구성 종목 수·표본 적음 표시. `js/sector-dashboard-v4.js` 내 카테고리(사용자 편집 카드) 화면의 "섹터" 문구를 "카테고리"로 — 저장된 카테고리 데이터는 변경 안 함.
- 검증: test_sector_rotation 28 통과(소형 업종 유지 테스트로 갱신), bubble 재분류 함수 실자산 확인, node --check, utf8 guard.
## 2026-12-09 사전 스캔 후보 장중 진입 타이밍 검증 (연구)
- 목적: 사전 선정+장중 확인 구조 합의("ㅇㅇ") 후, 다음 날 시가 매수 대비 장중 신호일 고가 돌파 매수가 나은지 분봉으로 검증.
- 변경: `scripts/research/entry_timing_study.py`, 결과 `docs/ENTRY_TIMING_STUDY_2026-12-09.md`. 운영 코드·선정·매도·주문 불변.
- 결과: 6개 검색기 1,492건(2025-12~2026-11). 3일 안 돌파 여부가 강한 구분(무돌파 시가 매수 -2~-9%), 돌파 순간 매수 자체는 시가 대비 상승장 +0~1%p 수준. 하락장은 모든 방식 손실.
- 배포: 연구 문서만. 미완료: 사전 후보 장중 감시(차트 모양 우선 자리 배정·돌파/탈락 기록) 설계, 국면별 재검증.

## 2026-12-09 업종 로테이션 지도 점 색을 목록 단계와 일치
- 원인: 지도 점 색은 사분면(우상단 빨강·좌하단 파랑), 오른쪽 목록은 서버 단계(phase)라 서로 달랐다. 제약·바이오는 우상단 빨간 점이지만 단계는 중립(목록 없음). 소프트웨어·통신·IT서비스도 같은 상태.
- 변경: `css/home-sector-rotation.css` 점 색을 단계별(유입 청록·주도 빨강·둔화 주황·이탈 파랑·중립 회색)로, 둔화 아이콘도 주황. `js/home-sector-rotation.js` 범례 문구, HOT 이름표에 단계 표시("HOT · 중립"), HOT 섹터가 단계 상위 3개 밖이면 목록 끝에 🔥로 덧붙임. 버전 `20261209-phase-color`. 분류·값 계산 변경 없음.
- 검증: node --check, test_utf8_asset_guard. 운영 확인은 배포 후.

## 2026-12-09 키움 실시간 조건검색(영웅문 `9pay_장중1차`) 관찰 연결
- 목적: 사용자 지적 — 장중 스캔이 HTS보다 늦다. 원인은 순위 상위 20~30종목만 감시(신호 순간 등락률 중앙값 +9.5%). HTS처럼 전 종목 조건 편입을 실시간으로 받는다.
- 조건식(사용자가 영웅문에 저장, seq 30): 등락률 0~20% · 오늘 누적 거래량 ≥ 어제 100% · 거래대금 ≥ 100억 · 1,000원 이상 · 관리/우선주/정지/정리매매/ETF/ETN/스팩 제외. 키움은 결과 100건 초과 시 실시간 거절 → 12-09 마감 기준 73건으로 맞춤(30억·50%일 때 109~114건 거절 실측).
- 변경: `scripts/cloud-vm/kiwoom_ws_hub.py` 기존 허브 연결의 LOGIN 뒤 CNSRLST→CNSRREQ(실시간, KRX) 등록, REAL 편입(I)/이탈(D) 수신·`health.condition` 표시·리스너. 환경변수 `KIWOOM_CONDITION_NAME`(빈 값이면 끔). `kiwoom_9pay_live.py` 편입/이탈을 월별 보존 기록(`type:condition`)에 추가. 후보 선정·판정·주문 불변(관찰 전용).
- 검증: 장외 실 API(별도 연결) 목록·일반 검색 73건·실시간 등록·해제 정상. pytest kiwoom_ws_hub 11(조건 2개 추가)·9pay 41·realtime_quotes/kis_ws_hub 28 통과.
- 배포: master→VM. 미완료: 다음 장 실시간 편입 수신·기존 순위 감시 대비 포착 시각 비교.

## 2026-12-09 KST 미국 홈 야간선물 박스 왼쪽 칸으로
- 목적: PC 미국 모드에서 야간선물이 오른쪽 뉴스 칸 아래에 붙어 왼쪽 칸 밑이 512px 비어 있음(사용자 요청).
- 변경: `js/skin-main.js` placeHomeMarketCards에서 미국 모드는 PC·모바일 모두 야간선물을 #homeMarketBoard 맨 아래에 둠. 국내 모드는 기존대로.
- 검증: node 구문, 운영 페이지 DOM 이동 모의로 두 칸 하단 차이 512px→126px 확인. 배포: master→Pages. 미완료: 배포 후 실화면.

## 2026-12-09 KST 호가창 흐름 판단에 가격별 누적 잔량 보조 반영
- 목적: 매수 누적 잔량 2배인데 요약이 '횡보 전환 확인 중'만 표시(사용자 1번 선택: 잔량은 보조 근거, 체결 방향과 같을 때만 반영).
- 변경: `js/order-book.js` 표시 10단계 누적 잔량이 한쪽 1.5배 이상이면 '호가 잔량 매수/매도 N배' 표기. 최근 흐름(전환 확인 중 방향 포함, 관측 전이면 당일 흐름)과 같고 실제 체결강도가 반대로 강하지 않을 때만 '일치'로 보고 화살표에 반영, 아니면 '참고'.
- 검증: node 구문, test_order_book_* 전부, 샘플(9,748 vs 4,500 → 2.2배 일치/불일치), UTF-8 가드. 배포: master→Pages. 미완료: 장중 실화면.

## 2026-12-09 KIS 미국 순위 조회 KEYB 누락 거절 복구
- 증상: 20:25 KST부터 미국 상승률(HHDFS76290000)·신고신저가(HHDFS76300000)·거래량(HHDFS76310010) 순위가 NAS/NYS/AMS 모두 `OPSQ2001 ERROR INPUT FIELD NOT FOUND [KEYB]`로 실패(30분 약 6천 줄). 사용자 승인("ㅇㅇ 고쳐").
- 원인: KIS가 KEYB(NEXT KEY BUFF) 누락 요청을 거절하기 시작. 정상이던 시총·거래대금 순위는 이미 `KEYB: ''`를 보냄. Oracle에서 같은 토큰으로 KEYB 없음=실패, KEYB 빈값=정상 5건 실측. 공식 예제(open-trading-api updown_rate)도 항상 KEYB 전송.
- 변경(`scripts/cloud-vm/kis_client.py`): 공통 `_fetch_us_rank_rows`가 KEYB 기본값 ''를 넣음(상승률·신고신저가·거래량·거래량급증·체결강도 전부 적용, 기존 값은 유지).
- 검증: 신규 `test/test_kis_us_rank_keyb.py` 2건(수정 전 1 실패 → 수정 후 통과).
- 미완료: 배포 후 Oracle 로그에서 OPSQ2001 소멸 확인.

## 2026-12-09 KST 미국 홈 정규장 밖 상단 카드 3개 숨김
- 목적: PR #1516 뒤에도 정규장 밖 상단에 CME 선물 카드 3개가 계속 보임(사용자 "아직도 나오는데"). 원래 제안은 카드 제거.
- 변경: `js/skin-main.js` 미국 모드·현물 기준·정규장 밖이면 `.home-index-strip` 숨김(정규장 현물 지수 카드, [선물] 선택 시 선물 카드는 유지). `css/home-market-board.css` `[hidden]` display:none !important, 캐시 버전 갱신.
- 검증: node 구문, test_us_23h_ui, UTF-8 가드. 배포: master→Pages. 미완료: 운영 화면 확인.

## 2026-12-09 가상자산 뉴스 영어 제목 → 한국어 번역 복구
- 원인: `/crypto-news`는 캐시 번역만 붙이고 빠진 제목은 백그라운드 번역으로 넘기는데, Oracle VM에서 무료 gtx 경로가 5분 쿨다운 직후마다 429, MyMemory는 익명 일일 한도 소진 → 50건 중 1건만 한국어(미국 뉴스도 30건 중 16건).
- 변경: `scripts/cloud-vm/news_aggregator.py` 번역 실패 시 Google dict-chrome-ex 경로(키 없음, 한 요청 최대 25제목, VM 실측 200) → 남은 것만 MyMemory. 실패는 기존처럼 캐시하지 않음. 테스트 1건 추가, 기존 테스트 1건 격리 mock 추가.
- 검증: 뉴스·번역 관련 테스트 실패 목록이 master 기준선과 동일(기존 6건, Windows fcntl/socket 수집 오류 제외).

## 2026-12-09 캘린더 일정 점 위치: 숫자 앞 → 숫자 아래 가운데
- 목적: 사용자 지시 "숫자 앞에 동그라미, 위치 바꿔줘".
- 변경: `css/stock-calendar.css` `.sc-dot`를 숫자 span 아래 가운데 절대 위치로(숫자 정렬 불변), 휴장 이름표 안 점은 기존처럼 글자 앞(margin 초기화). `js/stock-calendar.js` 주석만.
- 검증: 운영 캘린더에서 점 위치 확인(PC).

## 2026-12-09 KST 미국 홈 상단 ETF 카드 제거 → 주요 ETF 표 '지금' 열
- 목적: 상단 QQQ·SPY·SOXX 카드가 아래 주요 ETF 표와 겹치고, 등락률이 첫 관측값 기준이라 표 1일 값과 어긋남(사용자 결정).
- 변경: `js/skin-main.js` 정규장 밖 상단 카드의 ETF 대체(12-07 도입) 제거 → 기존 CME 선물/현물 지수 동작 복귀. 주요 ETF 표 첫 열에 '지금' 추가: 같은 /futures 응답의 QQQ·SPY·SOXX 현재가를 표의 직전 종가(close) 대비로 계산, 종가 이후 관측이 아니거나 30분 넘게 오래되면 '–'. 다른 ETF는 실시간 관측이 없어 '–'. `test/test_us_23h_ui.js` 기대값 갱신.
- 검증: node 구문, test_us_23h_ui 통과, '지금' 계산 샘플(정상/오래됨/미관측) 확인, UTF-8 가드. test_home_us_third_index·test_ui_ia·test_us_23h_sessions 실패는 master 기준선과 동일 개수. 배포: master→Pages. 미완료: 운영 화면 확인.

## 2026-12-09 키움 시세·차트 유량 감축(초당 3회) 대응 공통 속도 제한
- 배경: 키움 공지(국내주식 시세/차트 카테고리 TR 유량 일시 '초당 3회', 12/09 18~22시 이후). 사용자 승인("ㅇㅇ").
- 영향 점검: 시세(`/mrkcond`)·차트(`/chart`) 호출부는 dailyscan(일봉, 순차 0.25초 간격·실측 초당 약 0.8회), 차트 온디맨드, 국내 시장지표(ka20006/7·ka90007), 호가·수급(KIS 1순위, 키움은 폴백)이며 단독으로 3회/초를 넘지 않음. 다만 공통 클라이언트에 앱키 전체 제한·유량 초과 재시도가 없었다. 12/08~09 Oracle 로그 '초과' 189건은 모두 KIS(EGW00201), 키움 유량 오류 0건.
- 변경(`scripts/cloud-vm/kiwoom_client.py`): `call_tr`·`call_tr_pages`가 시세·차트 경로만 서버 내 모든 프로세스 합계 최소 0.4초 간격(초당 2.5회, `/dev/shm` 파일+fcntl 잠금, 환경변수 `KIWOOM_QUOTE_MIN_GAP_SEC`로 조정)으로 호출. 유량 초과(HTTP 429·'요청…초과') 응답은 1초 뒤 1회만 재시도, 그래도 실패면 기존처럼 오류·원응답 유지(0/정상값 대체 없음). 종목정보·순위 등 다른 카테고리는 변경 없음.
- 검증: 신규 `test/test_kiwoom_quote_limiter.py` 7건, `test_kiwoom_token_lifetime`·`test_kiwoom_market` 통과. kiwoom_client 사용 테스트 12개 파일 변경 전후 동일(기존 Windows 실패 4·오류 1 동일).
- 미완료: 자동매매 Google VM(`quant-autotrade/local_bot`, 0.35초 간격)의 앱키 공유 여부 미확인 - 실계좌 경계라 변경 안 함. 오늘 20:10 dailyscan 누락 수 확인 필요.

## 2026-12-09 거래량·가격 회복 장중 신호 재검증 — 삭제 후보 철회
- 목적: 검색기 정리 이어서. 일봉 검증에서 삭제 후보였던 거래량·가격 회복을 장중 신호 기록으로 재검증.
- 변경: 문서 `docs/NINEPAY_LIVE_RECHECK_2026-12-09.md`, 연구 스크립트 2개(`scripts/research/ninepay_live_*.py`). 화면·서버·주문 불변.
- 검증: Oracle 보존 신호 92건(11-20~) 중 3일 경과 68건. 손절 없음·익절 +15%·3일 평균 +5.65%(중앙값 +4.16%), 비교군(70% 유입·미신호) 3일 +1.13% 대비 약 +5%p. 손절 -3~-5%는 중앙값 음수. 11월 말 반등에 몰려 있어 규칙 변경은 보류.
- 배포: 문서만. 미완료: 신호 약 200건 쌓이면 재계산, 일봉 신호(volumeBreakout) 분리 여부.

## 2026-12-09 증시온도 HOT 섹터를 업종 로테이션 지도에서 강조
- 원인: HOT(오늘 장중 /industry-flow 거래대금 상위 섹터, 제약·바이오)와 로테이션(/sector-rotation, 12.08 종가 5·20일 상대수익)은 같은 familiar-v3 분류지만, 제약·바이오 점(x -1.23, y 0.55)이 원점 근처라 이름표 상위 12개에 못 들어 이름 없는 회색 점으로 묻힘.
- 변경: `js/market-temp.js`가 HOT 섹터 이름을 `window.__nineHotSector`·`nine:hot-sector` 이벤트로 알림, `js/home-sector-rotation.js`가 해당 점을 이름표 우선 배치·🔥 표시·주황 테두리로 강조하고 기준 시점 차이 안내 한 줄 추가(과거 날짜·미국 화면 제외), `css/home-sector-rotation.css`, 버전 `20261209-hot-mark`. 값·분류 계산은 바꾸지 않음.
- 검증: node --check, test_utf8_asset_guard 통과. 운영 확인(PR #1512): 강조 점·안내는 표시됐으나 밀집 구간이라 이름표 자리 없음 → HOT 이름표만 다른 점과 겹침 허용(`hot-mark2`).

## 2026-12-09 옆배열 돌파 단타 조건·최대 20일(exit-sb2)
- 목적: 사용자 "20일로 바꿔"(검증 뒤 승인).
- 변경: `scripts/cloud-vm/shape_scan.js` 단타 조건(sideDayFilter) 미통과 신호는 연구 목록, 정식 후보 exitPlan exit-sb2(손절 -3% 종가 확인·익절 +15%·20일). `scripts/cloud-vm/exit_plan.py` exit-sb2 추가·보호 이평 없는 규칙 종가 손절 판정 수정, `shape_scan.py` 추적 current exit-sb2. `js/pattern-scan.js` 연구 권장·설명·성적 카드 규칙. autotrader-private PR #26(eb3778a) 주문 경로 같은 조건·20일. 대장 SCN-20261209-SIDE-SB2.
- 검증: test_exit_plan(+exit-sb2 4개)·test_shape_selection.py 27 통과, test_breakout_edges(필터 미통과 → 연구)·test_quiet_leader·test_scanner_scorecard·test_shape_selection·test_scanner_groups·test_scanner_terminal·test_utf8_asset_guard·test_market_temp_checkpoint_rules 통과. 비공개 79개 통과, 전체 실패 16 기준선 동일.
- 미완료: Oracle 다음 스캔(평일 20:10) 응답 확인, 실계좌 엔진은 사용자 중지.

## 2026-12-09 옆배열 돌파 exit-sb2 병합
- 사용자 승인 "병합해 허용할께" → autotrader-private PR #25 병합(364102b), Google VM pull 확인. 실계좌 엔진은 사용자 중지 상태. 화면 문구·TRADING_RULES 상태 갱신.

## 2026-12-09 옆배열 돌파 매도 단타 규칙 정렬·중장기 성적 문구 정정
- 목적: 사용자 "옆배열 돌파는 니가 알아서 판단해", "보유중인거? 수동 매수한 것밖에 없는데" 정정.
- 변경: `js/pattern-scan.js` 연구 권장 문구 — 중장기 '보유 중인 거래'를 '과거 자료 모의 계산, 250일 미충족 신호는 11-12 종가'로 정정, 옆배열 돌파는 자동매매 단타 규칙 반영 예정 명시. `docs/SCANNER_ALGO_STUDY_2026-12-09.md` 같은 정정. `quant-autotrade/docs/TRADING_RULES.md` exit-sb2 기록.
- 자동매매: autotrader-private `feat/side-breakout-day-exit` 로컬 커밋 ac91069(12-10 이후 매수분 익절 +15%·손절 -3% 종가 확인·최대 3일). 테스트 77개 통과, 전체 실패 16개 기준선 동일. 푸시는 권한 검사에서 거부돼 대기.
- 미완료: 비공개 PR 푸시·병합, Oracle `exit_plan.BREAKOUT_RULES`(화면 종목 행의 exit-sb1 표시·추적)는 그대로.

## 2026-12-09 계좌관리 잠금 비밀번호 칸 클릭 시 댓글 로그인 창 뜨는 문제
- 원인: Tistory `common.js`의 `commentObserverForAuth`가 문서 전체 클릭에서 입력칸 name이 `name|password|homepage|secret|comment`를 포함하면 "로그인한 사용자에게만 댓글…" 확인창을 띄움(정적 페이지는 ROLE=guest로 내려옴).
- 변경: `js/auto-trader.js` 잠금 폼 입력 name `password`→`pw`(서버 전송 키 `password`는 그대로), `js/skin-main.js` 버전 `20261209-acct-lock-pw`.
- 검증: 운영 페이지에서 confirm 가로채기로 원인 스택 확인, name 변경 후 클릭 시 확인창 0회. `node --check` 통과.

## 2026-12-09 KST 오늘 장중 흐름 기관 선 파란색
- 변경: `js/market-temp.js` 코스피·코스닥 누적 순매수 기관 선·범례 색 보라(#7048e8)→파랑(#1c7ed6). 검증: node 구문·UTF-8 가드. 배포: master→Pages.

## 2026-12-09 주도주 칸 신규 매수분 스윙 매도(exit-sw1) 승인 반영
- 목적: 사용자 승인 "새로 사는 종목만 스윙 규칙".
- 변경: 비공개 autotrader-private PR #24(d5e001b) — 2026-12-10 이후 매수한 주도주 칸만 손절 -3%(종가 확인)·익절 +30%·+8% 뒤 고점 종가 -8% 추적·최대 10거래일. 기존 보유는 exit-v3. 이 저장소: `js/auto-trader.js` 새 사유 4개 문구, `quant-autotrade/docs/TRADING_RULES.md`.
- 검증: 비공개 test_leader_pullback 43개 통과(신규 6), 전체 실패 16개는 기준선 동일. Google VM 코드 pull 확인(d5e001b).
- 미완료: Google VM `autotrader-live.timer` disabled·마지막 상태 12-02 오류 — 실계좌 Runner가 돌지 않아 새 규칙은 실제 주문에 아직 쓰이지 않는다. 재가동은 별도 승인.

## 2026-12-09 검색기 기간 재분류·탈락 숨김·연구 권장 매도 표시
- 목적: 사용자 위임 "검색기는 너에게 일임" 후 연구 결과 화면 반영(사용자 "ㅇㅇ" 승인).
- 변경: `js/pattern-scan.js` 기간 분류(단타 거래량·가격 회복/옆배열 돌파, 스윙 추세 돌파/주도주 조용한 눌림/바닥 형성, 중장기 224일선/눌림·재돌파), 상승장 강한 종목 메뉴·급등 다음날·갭거래량 태그 숨김(`HIDDEN_EDGES`), 매수후보 위 '연구 권장' 매도·성적 한 줄. `js/market-temp.js` 검색기 타일에서 상승장 강한 종목 제거. 서버·주문·자동매매 불변. 대장 SCN-20261209-HORIZON.
- 검증: test_breakout_edges·test_quiet_leader·test_scanner_scorecard·test_shape_selection(새 계약으로 갱신)·test_scanner_groups·test_scanner_terminal·test_market_temp_checkpoint_rules·test_utf8_asset_guard 통과. 로컬 test/pattern-scan.html 세 기간 탭 확인.
- 미완료: 운영 Pages 반영 확인, 자동매매 매도 규칙은 별도 승인 전 불변.

## 2026-12-09 검색기 알고리즘 2단계(연구만) — 하락장 금지·기간별 보유·손익비·매물대
- 목적: 사용자 위임 "검색기는 너에게 일임" + 규칙(하락장 금지·단타 2~3일/스윙 1~2주/중장기 3주+·손익비·매물대 아이디어).
- 변경: `scripts/research/scanner_algo_study.py`(기간별 매도 격자·추적 손절·손익비≥1.5 관문·KOSPI 60일선 관문·자료 오류/미종료 보정), `scripts/research/scanner_grid_study.py`(매물대 특징 ovh10/ovh20/sup10/air), `docs/SCANNER_ALGO_STUDY_2026-12-09.md`. 검색기·자동매매 변경 없음.
- 결과: 스윙 추세 돌파(시험 291건 +1.58%, 손익비 2.14)·주도주 조용한 눌림(123건 +2.64%) 우위, 단타는 최선도 +0.2~0.6%, 중장기 5개 양수(미종료 보유 포함). 매물대는 단타 눌림목·바닥 박스 돌파에서 채택. 급등 다음날·갭거래량·상승장 강한 종목은 전 기간 탈락.
- 미완료: 화면·자동매매 반영 전.

## 2026-12-09 전 검색기 전수 조합 탐색(연구만) — 유지·불안정·삭제 후보 판정
- 목적: 사용자 지시 "최적은 니가 찾아, 답이 없는 검색기는 삭제 후보로, 100번이라도 모든 조합을 만들어 결과를 봐야".
- 변경: `scripts/research/scanner_grid_study.py`(16개 검색기 × 매도 격자 × 특징 25개 거르기 2·3개 조합, 학습·검증 선정·시험 확인, 순서 기준 익절/손절), `scripts/research/edge_replay.js`(급등 다음날·갭거래량·옆배열 돌파·상승장 강한 종목 5년 재현), `docs/SCANNER_GRID_STUDY_2026-12-09.md`. 검색기·자동매매 변경 없음.
- 결과(20일 거래대금 10억 이상): 유지 5(주도주 조용한 눌림·쌍바닥·옆배열 돌파·저점 높이기·224일선 구름대), 불안정 4(추세 돌파·바닥 박스 돌파·바닥 형성·눌림재돌파), 삭제 후보 6(거래량·가격 회복·급등 다음날·상승장 강한 종목·눌림목·역헤드앤숄더·갭거래량), 보류 1(구름대 돌파), 미측정 3. 스윙 매도는 대부분 +30%/-15%/40~60일. "KOSPI 20일 -3.4% 이하 뒤 매수"가 4개 검색기에서 반복 선정 — 하락장 매매 금지 규칙과 충돌, 사용자 결정 필요.
- 미완료: 채택·삭제·조건 변경은 사용자 결정 대기. Oracle research venv에 numba 설치(연구용).

## 2026-12-09 KST 호가창 강한 흐름 화살표 즉시 표시 · 전일 대비 결측 수정
- 목적: 시가 대비 +4.76%·당일 범위 상단인데 화살표가 화면을 연 뒤 1분+20초 확인 후에야 뜸, 호가 패널 전일 대비 '—'.
- 변경: `js/order-book.js` 당일 흐름(시가 대비 같은 방향+당일 범위 끝 1/3)이면 최근 흐름 관측 전에도 화살표 즉시 표시, 최근 흐름이 반대로 확정되면 끔. `js/stock-search.js` 두 번째 `nine-stock-quote` 이벤트에 `change` 누락 수정, `js/stock-workspace.js` 결측 시 체결가·등락률로 역산.
- 검증: node 구문, test_order_book_* 9종·test_stock_workspace_flow_refresh·UTF-8 가드 통과. 배포: master→Pages. 미완료: 장중 실화면 확인.

## 2026-12-09 역배열 바닥 다지기 특징 탐색(연구만) — 바닥 이탈 전 +20% 도달 기준
- 목적: 사용자 지시 "역배열에서 완전 바닥을 다지는 상태의 조건을 찾는 게 너의 롤", 시장 관문 없음.
- 변경: `scripts/research/bottom_feature_study.py` 추가(역배열·1년 고점 -25%·최저가 +25% 안 후보 17만 행, 특징 20개, 5분위·결정나무, 20거래일 중복 제외). 검색기·자동매매 변경 없음.
- 결과: 전체 승률(바닥 40봉 최저가 -2% 종가 이탈 전 +20% 도달) 학습/검증/시험 34/34/34%, 예시 손익 -0.9/-1.0/-1.5%. 바닥 경과일·가격 폭·변동성·거래량 마름·매집봉·외국인·이익 어느 조합도 세 기간 모두 양수 없음. 조용한 바닥(40일 폭 21% 이하·거래량 0.6배 이하)은 승률 20~25%로 가장 나쁨. 저점 높이기·20일선 위는 승률을 40%대로 올리지만 손익은 음수 유지. 기존 엔진 바닥 박스 돌파(12/02, 1,325신호): 박스 최저가 손절 기준 -4.9/+1.9/+2.5%, 승률 43/55/61%, 손절 거리 중앙 -30%.
- 미완료: 돌파 후 손절선(-30%) 축소 연구, 사용자 결정 대기.

## 2026-12-09 중장기 재설계 2·3차(연구만) — 5일선 돌파 매수 + 익절 10%/바닥 손절, 바닥 유지 기간·손절 여유
- 목적: 사용자 지시 "바닥에서 기다가 5일선을 올라탄 날 매수, 10% 익절, 최하단에서 더 빠지면 안 됨", 이어 지표 약점(바닥 재설정·하락 지속 통과) 보완 검증 승인.
- 변경: `scripts/research/long_term_turn_study.py` 추가(X5/T5 매수, TP10/15·바닥 종가 손절+다음 시가 확인·-10%·바닥-ATR/2ATR, 바닥 뒤 20/40거래일 유지 조건). 검색기·지표·자동매매 변경 없음.
- 결과(KOSPI 60일선 위, 학습/검증/시험 평균): 새 안+5일선 TP10 바닥손절 -1.9/-1.5/-1.3%(무작위 TP10·-10% -0.8/-0.7/-0.8%). 바닥 20일 유지+분기 TTM -1.9/-1.0/+1.6%, 바닥-2ATR 손절은 승률 55~75%로 오르나 평균 -3.1/-1.4/+1.6%. 학습·검증 기간에 무작위를 이긴 조합 없음, 시험 기간(2025.7~)만 양수. 원자료 Oracle ~/long_turn*_k60.json.
- 미완료: 교체 결정·익절/손절 구조 연구는 사용자 결정 대기.

## 2026-12-09 중장기 검색기 재설계 검증(연구만) — 이익 우상향 + 전고점 뒤 바닥 + 매수 관찰 박스
- 목적: 사용자 제안 중장기 3조건(이익 우상향·전고점 뒤 바닥에서 기어다님·매수 관찰 박스 모양)과 현재 중장기(longTermQuality) 5년 비교. 교체 여부는 결과 보고 뒤 사용자 결정.
- 변경: `scripts/research/long_term_box_study.py` 추가(DART 분기 영업이익 TTM·연간 2년 증가, 접수일 다음 날부터 / `chart-sr.js` buyZone 이식 / E20·E60·E120·박스 바닥 손절·exit-v3 / 무작위 5% 대비 초과 / GATE=K60). 검색기·자동매매 변경 없음.
- 결과(Oracle ~/long_box*.json, KOSPI 60일선 위, E120 평균 학습/검증/시험): 새 안 -0.8/+8.8/-1.4%(무작위 대비 +1.4/+6.9/-1.0%p, 거래 277/190/242), 분기 TTM만 -3.2/+3.8/+5.9%, 현재 중장기(재무 관문 없는 재현) -2.9/+1.8/+6.5%, 박스만 -8.3/-1.8/+2.9%, 무작위 -2.3/+1.8/-0.3%. 세 기간 모두 무작위를 이긴 조합 없음. 박스 바닥 종가 손절은 모든 묶음에서 손실.
- 미완료: 교체 결정 대기. 현재 중장기 재현은 시총·재무 관문 미포함 근사.

## 2026-12-09 주도주 조용한 눌림 손절 종가 판정(exit-v3) + 자동매매 검색기 화면을 일반검색기와 같게
- 목적: 사용자 지시 — ① 손절을 "종가 -10% 아래 마감, 다음 날 시가에 회복 못하면 매도"로 변경(12/07 삼성SDI 장중 터치 손절 뒤 회복) ② "자동매매 검색기만 설명이 주렁주렁, 다른 검색기랑 같게".
- 변경: `exit_plan.py` exit-v3(stopBasis=close)·CURRENT 변경, `shape_scan.js` EXIT_PLAN exit-v3, `pattern-scan.js` 매도 기준 칩·설명·성적 칸(11.33/11.24%), `scanner-validation.js` 주도주 매도·백테스트 값, `scripts/research/stop_close_study.py`(손절 11개 방식 비교) 추가. `scanner-terminal.js` 자동매매 탭을 별도 설명·성과 카드 대신 일반검색기 화면 그대로 쓰고 채택 전략(스윙 › 주도주 조용한 눌림)만 남김. 연구 8단계·검색기 대장·자동매매 규칙 문서 갱신.
- 검증: test_exit_plan(연구 CLOSE_R과 결과 일치) 14 passed, test_scanner_terminal·test_scanner_scorecard·test_quiet_leader·test_utf8_asset_guard 통과. 전체 JS 실패 71개는 변경 전 기준선과 동일. 운영 페이지에 같은 필터를 주입해 자동매매 탭이 스윙 › 주도주 조용한 눌림 목록·호가·차트로 보이는 것 확인.
- 배포: master→Pages(js/data)·VM(scripts/cloud-vm). 미완료: 자동매매 실계좌 반영은 비공개 `autotrader-private` PR #23 승인 대기. 역배열 끝 옆배열 돌파는 실계좌 연결(12/02)이지만 검증 자료에 채택 표시가 없어 자동매매 탭에 아직 안 나옴.

## 2026-12-08 차트 일봉 보강 보정 — 장중 미완성 마지막 봉 처리 (전 검색기 점검)
- 목적: 사용자 지시 "다른 검색기도 검사해". 검색 캐시(daily_scan·strategy_scan) 후보 3,531종목 점검 결과 #1495 보강 조건이 117종목을 거부 — 차트 저장본 마지막 봉이 장중 미완성 값이라 확정 종가와 1% 넘게 달랐음(예: 107640 12/04 35,450 vs 확정 33,000).
- 변경: `chart_history._fill_from_batch` 마지막 저장 봉은 비교에서 빼고 확정 일봉으로 덮어씀. 회귀 시험 1건.
- 검증: test_chart_history 8 passed. VM 운영 DB 읽기 전용 시뮬레이션: 정체 438종목 모두 보강 가능, 저장본 없음 3,089(검색 일봉으로 초기화), 최신 4, 보강 불가 0.
- 배포: master→VM. 미완료: 검색 일봉 자체가 9~10월에 멈춘 9종목(거래정지·상폐 추정)은 원본 갱신 대상 아님.

## 2026-12-08 차트 일봉 저장본 정체(10/29) 수정 — 검색기 포스코DX 가격 불일치
- 목적: 사용자 지적 — 검색기 포스코DX 목록·호가 25,850원인데 차트는 19,200원. Oracle `chart_daily_prices` 467종목 중 461종목이 12/1 이전에서 멈춤(022100 마지막 2026-10-29, checked_at 10/29 18:35), `daily_prices`는 12/08 정상.
- 원인: `chart_history.get_daily`가 갱신 슬롯을 비차단으로만 얻어, 동시 요청 시 갱신을 로그 없이 건너뛰고 오래된 저장본을 반환.
- 변경: `scripts/cloud-vm/chart_history.py` KRX 저장본 뒤쪽을 daily_scan의 `daily_prices`(같은 키움 수정주가)로 채움(겹치는 최근 5일 종가 1% 초과 차이면 섞지 않음), 갱신 건너뜀 INFO 로그. `test/test_chart_history.py` 회귀 시험 1건.
- 검증: test_chart_history 7 passed. VM에서 022100 get_daily 직접 실행 시 키움 12/08 25,850 수신 확인(키움 경로 정상).
- 배포: master→VM. 미완료: 배포 후 다른 정체 종목 갱신 관측.

## 2026-12-08 모바일 홈 MTS화: 시장 탭 아이콘만·설명 문구 숨김·여백 축소
- 목적: 사용자 지시 — 모바일은 설명 없이 아이콘·그래프·차트로 오밀조밀하게(MTS 지향). 콘텐츠는 유지.
- 변경: `css/home-market-board.css` 767px 이하 블록 추가 — 한국증시/미국증시/휴장 글자 숨김(아이콘만, 탭+시계·달력·날씨 한 줄, 뱃지 44px), 카드 부제·출처/수집·관측 시각·주도업종 범례·ETF 표 기간 안내·뉴스/브리핑/경제이야기 소개문 숨김, 카드 padding 12px. `js/skin-main.js` CSS `?v=` 갱신.
- 검증: 운영 홈 375px에 동일 CSS 주입 확인(가로 넘침 없음, 현물/선물 토글 유지, 출처·관측 문구 0개 표시). PC는 미디어쿼리 밖이라 영향 없음. `test_utf8_asset_guard` PASS.
- 배포: master→Pages. 미완료: 종목판·공시뉴스 탭 내부 세부 설명은 이번 범위 밖.

## 2026-12-08 모바일이 PC 화면으로 계속 열리는 문제 + 다크모드 점검 수정 (#1374 이식)
- 목적: 11/29 사용자 지적("모바일에서 pc버전으로 열려", 다크모드 전수조사) 초안 #1374가 master보다 320커밋 뒤처져 미반영이라 최신 master에 이식(사용자 승인 2026-12-08).
- 변경: #1374와 동일. `js/skin-shell.js` PC 화면 선택을 sessionStorage(현재 탭)로만 유지·예전 localStorage 값 삭제, 좁은 기기에서 PC 모드면 떠 있는 '모바일 화면' 버튼. 다크 대비 보정 CSS 7개 파일·`style.css`(.home-neutral 라이트 한정), `learn/glossary.html` 1줄, 에셋 버전 문자열.
- 검증: 3-way 적용 충돌 없음, node --check 통과, 관련 JS 시험 20개 결과가 수정 전 기준선과 동일(새 실패 없음), UTF-8 가드 통과.
- 배포: 이 브랜치 PR, 병합 시 Pages. 미완료: 모바일 실기기·다크 육안 확인(12/08 원형 메뉴 개편 뒤 로그아웃 버튼 모양 포함).

## 2026-12-08 주간선물 장중(08:45~16:10)만 1분 갱신·개장 전 오늘 시세 대기 표시 (#1381 이식)
- 목적: 12/01 사용자 지시("네이버 1분 갱신, 장중에만")를 담은 초안 #1381이 master보다 282커밋 뒤처져 미반영 상태라 최신 master에 이식(사용자 승인 2026-12-08).
- 변경: #1381과 동일. `domestic_futures.py` `day_futures_poll_interval`(거래일 08:45~16:10 60초, 그 밖 미수집), 분봉도 같은 창. `js/skin-main.js` 홈 카드: 개장했는데 원본 시각이 오늘이 아니면 '오늘 시세 대기'·전일 종가 표시. `system_health.py` 판정 창·주기 문구, `kospi-futures.js` '30분 간격' 문구 제거, API 문서 2곳.
- 검증: pytest domestic_futures_quote_daily·system_health·toss_ws_hub 18 passed(toss 1건은 수정 전 기준선 동일 실패), `test_futures_source_time.js` 통과. 홈 관련 JS 시험 16개는 수정 전에도 실패(기준선 동일).
- 배포: 이 브랜치 PR, 병합 시 Pages+VM. 미완료: 다음 거래일 09:05 이후 홈 카드·시스템 상태 운영 확인.

## 2026-12-08 호가창: 키움 _AL 등록 거절 뒤 KRX 단독 체결을 통합 흐름과 구분
- 목적: 12/04 기록의 미완료("_AL 거절 시 접미사 없이 재등록되는 경우 프런트 구분 불가") 해소.
- 변경: `scripts/cloud-vm/realtime_quotes.py` 키움 0B 체결에 등록 표기 기준 `trade.scope`(AL·KRX·NX) 추가. `js/order-book.js` 흐름 범위 키에 scope 사용(없으면 기존처럼 AL), KRX/NX 단독이면 한 줄 판정을 '판단 보류 · KRX 단독 체결만 수신'으로 표시하고 체결 목록 주석에 단독 등록 표기. 허브 등록·재등록 동작과 KIS 경로는 불변.
- 검증: `node test/test_order_book_one_line.js`(KRX 단독 판정 추가)·나머지 `test_order_book_*.js` 통과, pytest realtime_quotes·kiwoom/kis/toss ws hub 44 passed(toss 1건 실패는 수정 전 기준선 동일), UTF-8 가드 통과.
- 함께 대조: 같은 미완료 목록의 증시온도 과거 날짜 실시간 영역(`historySections`)과 장전 공매도 점수 0점(#1479)은 master에 이미 구현돼 있음.
- 배포: 초안 PR, 병합 시 Pages+VM. 미완료: 병합 후 _AL 거절 상황 운영 확인(평시에는 AL만 옴).
## 2026-12-08 홈 원형 시계 → 원형 뱃지 3개(시계·달력·날씨)
- 사용자 요청: 원형 뱃지를 시계·달력·날씨 3개로 늘려 나란히.
- 변경: `js/home-switch-countdown.js` 같은 자리(`.home-switch-countdown`)에 뱃지 3개 렌더(시계 HH:MM·KST / 달력 N월·일·요일 / 날씨 아이콘·기온·상태). 날씨 실패·결측(기온 null 포함)은 0°·맑음 대신 '–'. `css/home-market-board.css` 흰 배경·회색 1px 원 62px×3(모바일 56px, 탭 아래 줄로 감쌈), 다크는 패널색. 에셋 `?v=20261208-clock-badges3`.
- 검증: countdown 2종(뱃지 순서·달력·null 기온 추가)·home_market_contract(모바일 wrap)·toolbar_preservation·UTF8 통과, Chromium 로컬 렌더 PC/모바일·라이트/다크 확인. 운영 실측은 배포 후.
- 배포: PR 생성, 병합은 사용자 승인 대기.

## 2026-12-08 상단 1차 메뉴 원형 아이콘 + 물결 효과
- 사용자 요청: 상단 메뉴(홈·시장·종목·투자도구·캘린더·대화방·MY·관리자)를 툴바(알림·글쓰기·설정·로그아웃) 같은 원형 테두리 라인 아이콘으로, 선택하면 물결처럼 파동.
- 변경: `js/skin-menu.js` 1차 메뉴에 Lucide 라인 아이콘·`aria-label`·`data-nav-tip`(이름 말풍선) 추가, 누를 때(pointerdown/키보드 click) 동심원 두 겹 물결, 페이지 진입 시 현재 메뉴 한 번 물결, PC 하위 메뉴 카드 맨 위에 그룹 이름. 새 `css/nav-icon-menu.css`(skin-menu.js가 로드)는 style.css 메뉴 규칙이 `@layer np` 안 `!important`라 같은 레이어에 ID 구체성으로 둠. 모바일(≤720px)은 툴팁이 없어 현재 메뉴만 알약 모양으로 이름 표시. 다크는 툴바처럼 활성 흰 원. `.nav-item-label`·주소·권한·2차 메뉴·메뉴 높이(48/40px) 불변, `skin.html` 불변. 줄어든 모션 설정이면 물결 없음.
- 검증: Playwright 합성 화면(PC 1400·모바일 390, 라이트/다크, 말풍선·하위 카드·물결 프레임). `test_ui_ia`·`test_autotrader_menu_end` 실패 목록이 수정 전 기준선과 동일, `test_menu_pattern_hotfix`·`test_scanner_terminal`·`test_utf8_asset_guard` 통과(`test_access_menu` 등 5개 JS 시험은 수정 전부터 실패).
- 배포: 초안 PR, 병합은 사용자 승인 대기. 미완료: 병합 후 운영 실측.
## 2026-12-08 홈 대시보드 블록 제목·여백 통일
- 사용자 지적: 대시보드 블록 제목과 여백이 제각각(투자자 동향·KOSPI200 주간선물·시간별 매매 등). 카드 선택으로 '명조 17px 제목으로 통일' 확정.
- 실측(운영 PC 1600): 블록 7개는 명조 17px·안쪽 28/32px인데 KOSPI/KOSDAQ 카드만 고딕 13px 회색·안쪽 18px. 제목 아래 간격이 0/4/5/10/14/18/26px로 블록마다 다름(옛 margin·min-height·grid gap·다음 요소 margin-top 누적).
- 변경: `js/skin-main.js` 홈 블록 머리말 10곳(지수 카드 3·국내 시장·투자자 동향·공시·경제뉴스·야간/주간선물·시간별 매매·수급 추이)에 공통 `.home-block-head`, 지수명에 `ui-section-title` 추가. `css/home-market-board.css` 기존 `@layer np` 블록에서 `.home-block-head`가 제목 아래 간격(`--home-block-head-gap` 12px)을 소유하고 지수 카드 제목을 공통 명조 토큰으로, 지수 카드 안쪽을 `--ui-card-padding-lg`로 맞춤. 블록별 머리말 margin 3건·`.home-market-overview` gap 중복 제거. 미국 ETF 카드·시장지표 차트는 범위 밖이라 불변. skin.html 불변.
- 검증: 운영 화면에 브랜치 CSS·클래스 주입 실측 — PC·모바일 모두 9개 블록 제목 위치(PC 29/33px, 모바일 15/15px)·17px 700 명조·제목 아래 12px 일치. 전후 스크린샷 PR 첨부.
- 배포: PR, 병합은 사용자 승인 대기. 미완료: 병합 후 운영 실측·다크 모드 육안 확인.
## 2026-12-08 홈 원형 시계 흰 배경·회색 1px 테두리
- 사용자 요청: 시계 배경 흰색, 테두리는 회색으로 가장 얇게.
- 변경: `css/home-market-board.css` 시계 바탕 #fff, 테두리 1px #c9cdd2, 그라데이션 링·그림자 제거. 다크는 카드 패널색 바탕 + #4a5059 1px. CSS `?v=20261208-clock-white`.
- 검증: home_market_contract·countdown 2종·UTF8 테스트 통과, Chromium 로컬 렌더(PC/모바일·라이트/다크) 확인. 운영 실측은 배포 후.
- 배포: PR 생성, 병합은 사용자 승인 대기.

## 2026-12-08 홈 미국 모드 QQQ·SPY·SOXX 카드 제목 줄 상태 문구 한 줄화
- 사용자 지시("칸 넘쳤어. 2줄 쓰지말고, 안될꺼 같으면 삭제해"): '야간 거래 · 체결 12.08 15:23 KST' 등이 카드 밖으로 넘침.
- 변경(`js/skin-main.js`): `setHomeEquityStatus`가 제목 줄에는 상태 단어만(야간 거래·체결 지연·이전 세션·장 상태명) 표시하고 체결 시각 포함 전체 문구는 `title`로 이동. `homeEquityStatus` 반환값·다른 카드 문구는 그대로. (`css/home-market-board.css`) `.home-index-top` 한 줄 고정: 지수명 nowrap, 상태는 남는 폭 초과 시 말줄임.
- 검증: `test_us_23h_ui`·`test_utf8_asset_guard` 통과, `test_home_us_third_index`는 기준선 실패 동일. 동일 CSS 합성 카드(270/300px 폭)에서 세 카드 모두 18px 한 줄·잘림 없음, 240px 이하에서는 가장 긴 '거래소 정기 점검'만 말줄임.
- 배포: master 병합 시 Pages. 미완료: 병합 후 운영 실측.

## 2026-12-08 시장지표 추이 차트 첫 진입 시 가운데 작게 그려지는 문제
- 사용자 지적: 시장지표(예: 신용잔고(빚투) 추이)를 처음 열면 차트가 가운데 작게, 지표를 다시 누르면 전체 폭.
- 원인(`js/indicator-board.js`): 탭이 숨겨진(폭 0) 상태에서 첫 `drawChart`가 `clientWidth || 640`으로 viewBox 640을 만들어, 표시된 뒤에도 높이 고정 SVG가 640px로 가운데 정렬. 재그리기는 window resize에만 걸려 탭 전환을 못 잡음.
- 변경: 공통 `watchWidth`(ResizeObserver)로 차트 영역 폭이 그려진 폭과 달라지면 다시 그림. `create`(표+추이)와 `createChart` 둘 다 적용, destroy 시 해제. 미지원 브라우저는 기존 동작. 호출부·`?v=`·`skin.html` 불변.
- 검증: 숨김→표시 재현 Playwright(PC 1600/모바일 390) 수정 전 viewBox 640 → 수정 후 1568/358. `test_indicator_board`·`test_utf8_asset_guard` 통과. 운영 실측은 배포 후.
- 배포: PR 생성, 병합은 사용자 승인 대기.
## 2026-12-08 증시온도 장중 흐름 시각 불일치 수정 + '오늘 장중 흐름' 촘촘한 축 차트
- 사용자 지적(15:13 KST): 장중 흐름 변화 알림이 다른 화면과 "너무 다르다", '오늘 장중 흐름' 카드 공간 낭비(시장지표 고객예탁금·신용잔고 그래프처럼).
- 원인 확인(운영 응답 15:14 실측): 수급 금액은 세 화면 모두 같은 KIS `FHPTJ04040000` 장중 누적(`investor_trend_intraday`, 억원, 시장별)이라 일치(코스피 외국인 −11,406.58억·코스닥 기관 +482.34억). 차이는 시각 표기: ① 알림의 비교 시점이 30분 슬롯 시작 label(14:00)인데 값은 그 슬롯 마지막 관측(14:29) → 15분 표의 "14:45 매수 전환"과 어긋남, ② 15분 카드 현재값은 구간 첫 관측이라 최대 15분 늦음(15:11에 −11,227억 vs −1.1조). 07:00 브리핑 "강한 하락"과 장중 상승(코스피 +1.67%)은 예측과 실제 차이로 데이터 오류 아님.
- 변경(`js/market-temp.js`, `css/market-temp.css`): 알림 비교 시각을 실제 관측 시각(asOf)으로 표기(없을 때만 label). '오늘 장중 흐름'을 큰 선+카드 4장에서 오른쪽 눈금·격자·점선 기준선·시각축(09~15시 실제 시각)이 있는 작은 차트 3장(상승 종목 비중/코스피·코스닥 외국인·기관 누적 순매수)으로 교체, 현재값 원본 관측 시각 표시. 15분 기록 표·미확인 규칙·서버 계약 불변.
- 검증: `test_market_temp_flow_shift`(관측 시각 케이스 추가)·`test_market_briefing_redesign_ui`(관측 시각 표시 추가, 1280/390/320·라이트/다크)·`test_market_temp_compact_ui`·market_temp JS 시험·UTF8 통과. `test_market_temp_heatmap`·`trend_ui`는 수정 전후 동일 기준선 실패. 실데이터 합성 렌더 PC 카드 높이 약 470→306px.
- 배포: PR, 병합은 사용자 승인 대기. 미완료: 병합 후 운영 실측.

## 2026-12-08 홈 대시보드 카운트다운 → 원형 시계(날씨 연동)
- 사용자 요청: 대시보드 카운트다운을 빼고 첨부 이미지 같은 미니멀 원형 시계(날씨 아이콘·큰 시:분·요일·날짜) 하나, 이메일·전화 아이콘 제외.
- 대상: 홈 시장 전환 툴바 오른쪽 `.home-switch-countdown`(국내/미국 정규장 flip 카운트다운). 휴장 탭 본문의 주말 개장 카운트다운(`home-weekly-report.js`)은 별개라 유지.
- 변경: `js/home-switch-countdown.js`를 원형 시계로 교체(파일 경로·전역 `HomeSwitchCountdown.refresh`·툴바 자리 유지, skin.html 고정본도 같은 파일 로드). KST 시:분·요일·날짜, 날씨는 Open-Meteo(키 없음, 서울 고정, `NineHttp.json` 30분 TTL). 실패·결측은 날씨 줄 숨김(0°/맑음으로 대체 안 함). 시계는 세 탭 모두 표시. CSS는 `css/home-market-board.css` 카운트다운 규칙 대체. 사용자 후속 지시("빈 공간에 작더라도")로 옛 카운트다운 자리(탭 오른쪽)에 툴바 높이를 늘리지 않는 소형 원형(PC 62px/모바일 58px, 날짜 'MM.DD 요일')으로 확정, 다크 전용 색.
- 테스트: `test_home_countdown_scope` 시계 기준 갱신, `test_home_market_contract` 모바일 시계 한 줄 배치로 갱신, `test_home_countdown_restore`를 시계 렌더·KST 자정·TTL·결측 검증으로 교체, 미국 세션 카운트다운 전용 `test_us_next_session_countdown` 삭제. `test_asset_version_guard`는 변경 전부터 실패(타 에셋 4건, 이번 범위 외).
- 배포: PR #1485, 사용자 승인("확인하고 배포해") 후 master 병합→Pages. 운영 화면에 브랜치 파일 주입으로 PC·모바일·다크 확인.

## 2026-12-08 호가창 '오늘 흐름' 강한 상승/하락 배경 번개 화살표
- 사용자 요청: 강한 상승은 붉은 번개 화살표(왼쪽 아래→오른쪽 위), 강한 하락은 파란색 반대 방향을 한 줄 박스 배경에 은은하게.
- 강한 흐름 기준(`js/order-book.js` `strongFlow`): 최근 흐름 방향이 확정(전환 확인 중 아님)된 상승/하락이면서 ① 고점·저점이 같은 방향(높임/낮춤) 또는 ② 시가 대비 같은 부호이고 당일 범위 끝 1/3(상단≥67%/하단≤33%). 횡보·관측 1분 미만·1분 무체결·시간외/장전·미국 호가는 표시 안 함.
- 표시: `#obOneLine[data-strength=up|down]`의 `::before` 마스크 SVG(테마 `--num-up`/`--num-down`, 불투명도 .18, 다크 .26), 글자 뒤 오른쪽. 텍스트·판정식 불변.
- 검증: `test_order_book_regular_flow` 강한 흐름 케이스 추가, 기존 order_book 테스트·layout·UTF8 통과, Chromium 렌더(밝은 화면) 확인. 운영 실측은 배포 후.
- 배포: PR 생성, 병합은 사용자 승인 대기.

## 2026-12-08 홈 미국 모드 글로벌 지수 카드 위 여백 통일
- 사용자 지시("글로벌 지수 여백 통일이 안된거 같아. 통일 시켜").
- 원인: 시장판(`#homeMarketBoard.hmb2`)은 flex gap(PC 20px)이 카드 간격을 소유하는데, 글로벌 지수 패널(`[data-home-global-panel]`)의 `margin-top: var(--ui-section-gap)`이 모바일에서만 0으로 지워져 PC에서 ETF 수익률과의 간격이 40px로 두 배.
- 변경(`css/home-market-board.css`): 직속 카드 margin-top 0 규칙을 모바일 전용 미디어쿼리에서 전체 폭으로 확장. PC에서 이 규칙에 해당하는 시장판 직속 카드는 글로벌 지수뿐(야간선물은 뉴스 칸, 주간선물·흐름은 futures-pair 안)이라 국내 모드 영향 없음.
- 검증: 동일 CSS 합성 DOM(Playwright) 측정 PC 1440px ETF→글로벌 간격 40→20px(지수→ETF 20px와 동일), 모바일 390px 16px 유지, 안쪽 여백 28/32px·14px 동일. `test_utf8_asset_guard`·`test_home_market_contract`·`test_home_first_paint`·`test_futures_time_chart` 통과, 나머지 홈 CSS 관련 5개는 수정 전후 동일 기준선 실패.
- 배포: master 병합 시 Pages. 미완료: 병합 후 운영 실측.

## 2026-12-08 호가창 한 줄 정규장 '오늘 흐름'(초 단위 보합/하락 깜빡임 개선)
- 사용자 지적(09:13 KST): "정규장 수신 구간 하락 -0.27%"가 1초마다 보합/하락으로 바뀌어 전체 흐름을 알 수 없음. 원인: 비교 기준이 화면을 연 뒤 첫 가격이라 한두 호가 움직임에 부호가 바뀜. 장중 실측(삼성전자 09:02~09:04)에서 KIS 통합 체결 방향이 전부 추정/미확인이라 매수·매도 흐름 판정이 붙지 않는 점도 확인(이번 범위 밖, 수정 안 함).
- 변경(`js/order-book.js`, 정규장만): 한 줄을 `오늘 흐름 · 시가 대비 · 당일 범위 상단/중간/하단(%) · 최근 N분(최대 5분) 상승 흐름/하락 흐름/횡보 ±%(고점·저점 높임/낮춤/같은 범위 등락) · 가격`으로 교체. 보합 범위는 고정 %가 아닌 호가 단위 2칸과 최근 1분 등락폭 중앙값의 절반 중 큰 값, 방향 전환은 20초 유지돼야 반영(그 사이 'OO 전환 확인 중'). 오늘 일봉이 아니면 시가/범위 생략, 1분 무체결이면 '마지막 관측값'. 시간외·장전 표시와 체결 흐름 판정식은 불변.
- 검증: 신규 `test/test_order_book_regular_flow.js`, 기존 order_book 9개·wall evidence·layout·UTF8 통과. 운영 장중 화면 실측은 배포 후 필요.
- 장중 재생 검증(09:17~09:49 KST, 실제 KIS 체결 초 단위를 PR 코드에 1초 간격 재생): 비에이치아이 방향 전환 9회/31분, 삼성전자 12회/32분, 오류 0. 같은 시간 운영 기존 표시는 비에이치아이에서 첫 1분에만 상승/하락/보합이 10회 바뀜. 당일 범위는 수집 시작 이후 고저 기준이라 실제 화면과 차이 가능.
- 배포: 사용자 지시("30분 모니터링 후 이상 없으면 병합")로 master 병합→Pages.

## 2026-12-08 홈 미국 모드 '글로벌 지수'를 왼쪽 시장 칸(주요 ETF 수익률 아래)으로 이동
- 사용자 지시("글로벌 지수 왼쪽으로 배치, 주요 ETF 수익률 밑 공간이 너무 빈다").
- 변경(`js/skin-main.js` `placeHomeMarketCards`): 미국 모드에서 글로벌 지수 패널을 `#homeMarketBoard`의 `[data-home-us-etfs]` 바로 뒤로 옮김(ETF 칸이 없으면 기존 위치). KOSPI200 야간선물은 PC 오른쪽(뉴스 아래)·모바일 시장 칸 그대로. 국내 모드 복귀 슬롯·CSS(`[data-home-global-panel]`) 변경 없음. `skin.html` 미수정.
- 검증: `node --check`, `test_home_market_contract`·`test_home_first_paint`·`test_utf8_asset_guard` 통과, `test_home_us_third_index`·`test_home_us_session_single_status`는 수정 전후 동일 기준선 실패. 운영 화면에 같은 DOM 이동을 적용해 PC 1440px(좌 1296px/우 1274px로 높이 균형)·모바일 375px(순서 ETF→글로벌 지수→야간선물, 기존과 동일) 확인.
- 배포: master 병합 시 Pages. 미완료: 병합 후 운영 실측.

## 2026-12-08 홈 '미국 야간 현물 · 한국장 비교' 카드 제거
- 사용자 지시("빼줘"): 홈 미국 모드의 QQQ·SPY·SOXX 야간 현물 가격·정규장 종가 대비·마지막 체결·관측 분 카드를 화면에서 제거.
- 변경(`js/skin-main.js`): 카드 마크업(`data-home-equity-monitor`)과 `renderHomeEquityMonitor` 삭제. `homeEquityStatus`는 지수 카드 상태 문구가 계속 쓰므로 유지.
- 서버 유지: `/futures`의 `equity_monitor`(home_session_chart.py)는 홈 세션 차트·`js/overnight-market.js`가 같이 쓰므로 수집·API 변경 없음.
- 검증: `node --check`, `test_us_23h_ui`(카드 부재 확인으로 갱신)·`test_utf8_asset_guard` 통과. `test_home_*` 11개는 수정 전후 동일하게 기준선 실패(신규 실패 없음).
- 배포: master 병합 시 Pages. 미완료: 운영 화면 실측.

## 2026-12-08 네이버 이전으로 죽은 공매도 압박·연기금·수급 예비를 서버 키움 자료로 교체 + 차트 모양 전환 시도 판정
- 원인: 네이버 frgn.naver·short_trade.naver가 stock.naver.com으로 이동해 `/gas`의 shortPressure·pensionFund·foreignFlow가 GAS 시절부터 PARSE_FAILED.
- 변경(`gas/ticker-proxy.gs`): foreignFlow는 서버 `/foreign-flow`(KIS/키움) 1순위, shortPressure는 `/investor-flow` 키움 공매도·대차 점수(항목별 만점 30/30/20/10/10을 `breakdown_max`로 전달, 외국인·기관은 공매도 기준일 행), pensionFund는 키움 연기금 단독 순매매(백만원→원, 평균매수가 없음). 네이버 경로는 예비로 유지. `js/short-pressure.js` 대차 항목·만점 표시, `js/pension-fund.js` 연기금 단독이면 제목에서 '기관 합산 추정치' 제거.
- 차트 모양(`js/foreign-flow.js` `downsideShape_`): 미확정 최근 고점이 마지막 확정 고점보다 높으면 '고점 낮아짐'으로 보지 않음, 저점 갱신 뒤 직전 고점을 종가로 넘으면 '전환 시도'로 판정. 비에이치아이 실일봉: 저점 31,550 → 직전 고점 41,150 돌파, 현재 종가 37,850은 그 아래(돌파 유지 확인 필요) 문구.
- 검증: 운영 서버에서 수정본 shim 실행(083650·005930) 3개 액션 정상 응답, node --check 통과.
- 후속(같은 날): `investor_flow.fetch_stock`이 장 시작 전 투자자 순매매 전부 0인 당일 행을 앞에서 제외 → 공매도 점수 외국인·기관 항목과 연기금 연속일이 직전 거래일 기준으로 계산됨. pytest test_investor_flow 11 passed.

## 2026-12-08 GAS 웹앱 제거: ticker-proxy를 Oracle 서버 `/gas`로 이전
- 원인: GAS 웹앱 배포 2개가 모두 HTTP 404(배포 삭제). 펀더멘탈 탭 등 GAS 호출 19개 파일이 실패.
- 변경: `gas/ticker-proxy.gs` 원본을 고치지 않고 `scripts/cloud-vm/gas_shim.js`(Node 런타임: UrlFetchApp·CacheService 파일 캐시·PropertiesService env·Utilities)로 요청마다 실행, `legacy_gas.py`+`GET /gas`(동일 쿼리 15초 메모·동시 4개·IP당 분당 240)로 노출. 화면의 GAS 주소를 `https://goodbyestar.cloud/gas`로 교체. goodbyestar.cloud 내부 호출은 127.0.0.1:8080+서버 키로 돌린다. 공개 범위는 기존 GAS 익명 GET과 동일, doPost(Groq, 이미 비활성)는 열지 않음.
- 검증: 신규 test_gas_shim_runtime.js, shared_ui_api 폴백 조건 수정 후 통과. 로컬에서 ?codes·?market=1·?news·?action=fundamentals 응답 확인.
- 기존 결함(이번 범위 밖): 네이버 frgn.naver·short_trade.naver가 stock.naver.com으로 302 이동돼 GAS의 foreignFlow 폴백·연기금·공매도 압박은 GAS 시절에도 PARSE_FAILED. KRX 공시 RSS 별도 GAS(AKfycbxGl…)는 원본이 저장소에 없어 이전 불가(빈 결과 처리).
- 운영 확인: `/gas`의 codes·market·rankNews·bubble·flowChart·patternScan·investSignal·strategyScan·news·fundamentals 모두 200 응답(2026-12-08 03:40 KST), Pages 주소 교체 반영.
- 후속: 공매도 과열 위험 승격 게이트(investor_flow)가 죽은 KRX 공시 GAS를 쓰던 것을 서버 공통 공시 피드(domestic_news.get_disclosures, KIND+DART)로 교체. 화면 공시 패널은 원래 VM `/domestic-disclosures`가 1순위라 영향 없었음.

## 2026-12-08 파동 분석 추세선: 지난 파동 대신 진행 파동을 앞으로 연장
- 사용자 지적(DB 차트 비교 그림): "넌 이미 지난 걸 그렸고 난 예측해서 쭉 그린 거야, 저 빨간선에서 빠지면 추세가 바뀌겠다".
- 변경(`js/chart-core.js` `waveTrendLine`): 마지막 완성 파동 채널 → 진행 중 파동의 최근 스윙 저점(하락은 고점, ATR 0.3배 허용)에서 그 뒤(오늘 제외) 저가를 모두 받치는 지지선(하락은 저항선)과 반대 극값 평행선을 오른쪽 끝까지 연장. 기준점 2개 표시, 이후 종가가 선 밖으로 마감한 첫 봉을 '이탈 · 추세 전환 주의'로 표시, 범례에 기준일. 캐시 `v=20261208-live-trend`.
- DB(012030) 일봉: 기준 11/27 저가 2,240·12/04 저가 2,535(봉당 +59원), 12/07 종가 2,675는 선 위 → 유지 중. Edge 렌더로 사용자 빨간선과 같은 방향·위치 확인.
- 검색기 확인: 추세 돌파 묶음의 `detect_short_ma_breakout`(scripts/cloud-vm/pattern_detect.py)이 최근 30봉 스윙 고점 2개를 이은 하락 추세선을 오늘까지 연장해 종가 첫 돌파(돌파폭 5% 이하)를 잡는다 - 사용자 관점과 같은 방식이라 검색기 코드는 바꾸지 않음.
- 검증: `node --check` 3파일, `test_chart_core`·`test_requested_chart_ui`·`test_chart_clarity`·`test_wave_band`·`test_chart_trend_local`·`test_utf8_asset_guard` 통과.

## 2026-12-08 파동 분석 통합(추세 리본 → 파동 분석, 추세선 연장)
- 사용자 지시: 추세 리본과 파동 분석을 합치고 대·중·소 파동 제거, 하위는 기울기 비교·기간 비교·추세선, 추세선은 마지막 파동에서 직선으로 계속 그어 이탈을 보게.
- 변경: `js/stock-search.js`(종목·미국 차트·지수)·`js/foreign-flow.js` 보조지표에서 기존 '파동 분석'(대·중·소 박스, `data-chart-wave-toggle`) 항목 삭제, '추세 리본'을 '파동 분석'으로 이름 변경. `NineChartWave` 모듈은 RSI 다이버전스가 쓰므로 유지.
- 변경(`js/chart-core.js`): 하위 [추세선] 추가(`nine-chart-waveband-parts.trend`, 기본 켬). 마지막 완성 파동의 시작→끝 기울기로 하락은 모든 고가 위·상승은 모든 저가 아래에 닿는 주선과 반대 극값 평행 점선을 화면 오른쪽 끝까지 직선 연장, 파동 뒤 종가가 주선을 넘어 마감한 첫 봉에 '하락 추세선 돌파/상승 추세선 이탈' 표시, 범례에 추세선 상태. 캐시 `chart-core.js?v=20261208-wave-merge`.
- 검증: `node --check` 3파일, `test_chart_core`·`test_requested_chart_ui`·`test_chart_clarity`·`test_wave_band`·`test_chart_trend_local`·`test_utf8_asset_guard` 통과(`test_index_study_parity`는 Node playwright 없음으로 기준선 실패). Edge 합성 11파동 렌더에서 추세선 연장·돌파 표시 확인.
- DB(012030) 매수 박스 없음: 2026-12-07 고가 2,880으로 1년 신고가(마지막 봉)라 고점 이후 조정 바닥이 없어 규칙상 미표시(계산 정상).
- 미완료: 로그인 운영 화면 실측.

## 2026-12-08 현물/선물 토글·장중 흐름 그래프·관심종목 세션 이름표 통일·브리핑 검색 배치
- 목적: 사용자 지시(토글 UI, 장중 흐름 시각화, 국내 세션 이름표 색 통일, 브리핑 주제·정렬 위치, 헤더 검색창 위 여백).
- 변경: 홈 미국 [현물][선물]을 세그먼트 토글로(`home-us-seg`). 장중 흐름을 상승 비중 선 그래프 + 주체별 누적 수급 미니 차트 카드로(표는 접힘 유지). 관심종목 세션 이름표를 국내·미국 공통 `data-session` 색(정규 초록·프리/애프터 주황·나이트 남색·마감 회색)으로. 브리핑은 검색창 → '전체 N건 · 색인 날짜 · 초기화' → 주제·정렬 순. PC 헤더 검색창 margin-top 8px.
- 검증: 구문 검사, test_briefing_archive·test_market_temp_briefing·test_utf8_asset_guard 통과. 브라우저 테스트는 로컬 Playwright 없음(CI 확인).
- 배포: master → Pages. 미완료: 로그인 화면 실측.
- 후속(사용자 화면 지시): 브리핑 주제·정렬을 검색 버튼 오른쪽으로, '전체 N건 · 색인 · 초기화'는 아래 오른쪽 끝으로 재배치.
- 보관: 가장 오래된 1건을 `docs/history/WORK_HISTORY_2026-12-07_sector_oneline_archive.md`로 이동.

## 2026-12-07 HOT 섹터 공통화·미국장 신호 한 줄·장중 흐름 요약·미국 세션 표시
- 증시온도 HOT: `/theme-flow` 네이버 테마(전자결제 등) 대신 거래대금 상위 섹터와 같은 공통 섹터(`/industry-flow`, familiar-v3) 한 응답에서 상위10개 중 평균 상승 첫 섹터를 표시(없으면 1위·거래 집중). 섹터 원천은 공통 1곳 유지, 사용자 카테고리·테마 기록은 보존.
- 미국장 신호 카드: 판정·미국·한국 영향·근거를 한 줄(`.mt-tm-oneline`)로, 마감 통계·긴 문장은 title로 보존. 장중 흐름: 15분 로그를 처음→지금 요약 한 줄(상승 비중·주체별 누적·매수/매도 전환 시각) + 접힌 숫자 표로 변경. 원자료·미확인 규칙 불변.
- 미국: 홈 대시보드 현물/선물 선택(브라우저 저장, 현물=정규장 지수·그 외 ETF, 선물=CME). 카운트다운을 다음 세션 이름(나이트세션/프리마켓/정규장 시작/애프터마켓까지)으로. 관심종목 미국 세션 이름표(프리·정규·애프터·나이트=마지막 시세). 브리핑 검색 주제·정렬을 검색창 한 줄로. 가상자산 뉴스에 기존 번역 캐시(title_ko, 비차단) 적용.
- CSS는 해당 블록 범위 규칙만 추가(전역 변경 없음). skin.html 불변. 검증: 신규 카운트다운 테스트(9개 시각·주말·성탄), test_us_23h_ui·UTF8·뉴스 번역 단위 통과. 하네스 PC1280 렌더 확인. Python 기준선 실패3건(news_window 기존 테스트·23h 2건)은 변경 전 동일. Playwright 3개 테스트는 로컬 모듈 부재로 미실행(새 구조로 갱신). 배포 결과는 아래 줄에 추가.
- 배포 완료: PR #1470·CI4개 통과·master `c4a0436`. Pages(후속 커밋 배포 포함) 운영 JS5·CSS4 파일이 master 원문과 일치. Oracle 22:23:20 KST 자동 배포·재시작, `/crypto-news` 20건 중 8건 title_ko 확인(나머지는 백그라운드 번역으로 순차 반영). 로그인 계정 실제 화면(HOT 섹터·한 줄 신호·현물/선물 버튼·관심종목 배지)은 미확인.
- 최근50건 유지: [이전 항목 보관](history/WORK_HISTORY_2026-12-07_sector_oneline_archive.md).

## 2026-12-07 추세 리본 기울기·기간 비교 전체 표시·1:1 쌍 강조
- 사용자 지적: "기울기/기간비교가 전체 차트에 안 나와", "기울기/기간이 1:1 매칭, 누르면 맞는 쌍이 같이 표시".
- 원인: 12-06 가독성 정리로 시작점 라벨이 최근 2~6개 파동에만 그려지고 리본 옆 각도·기간 태그가 빠져 이전 파동엔 비교값이 없었다.
- 변경(`js/chart-core.js` `drawLegTags`): 화면에 보이는 모든 파동 리본 옆에 기울기°·봉 수 태그(겹치면 아래/위로 비켜 놓고 생략 안 함). 태그에 마우스를 올리면(누르면 고정, 다시 누르면 해제) 그 파동과 비교 대상(직전 반대 파동)을 굵은 테두리·채운 태그·점선 연결로 강조하고 직전 대비 배수를 표시. 시작점 축약 라벨(최근 2~6개)은 유지. `chart-core.js?v=20261207-ribbon-pairs`(stock-search·foreign-flow).
- 검증: `node --check`, `test_chart_core`·`test_requested_chart_ui`·`test_chart_clarity`·`test_wave_band`·`test_utf8_asset_guard` 통과. Edge 합성 11파동 렌더 태그 11/11, 클릭 쌍 강조 확인.
- 매수 관찰 박스: 계산식은 네이버 일봉 12종목 모두 박스 생성(삼성전자 166,000~195,889 등). 12-06 수정(빈 결과 갱신·이유 표시)은 Pages에 반영됨을 확인. 로그인 화면 실측은 미확인.
- 미완료: 로그인 운영 화면에서 리본·매수 박스·나머지 보조지표 실측.

## 2026-12-07 시간외 실제 체결과 상단 가격 흐름 연결
- 비에이치아이 운영 화면에서 REST 신규 체결은 들어오지만 상단은 WebSocket만 보며 미확인으로 남는 현상 확인. 기존 라벨 변경만으로 해결되지 않았음을 정정. 공통 호가 모듈에 동일 종목·거래일·세션의 실제 REST 체결/원본 시세시각/실시간 체결로 가격 관측을 누적하고, 관측 구간 등락·가격·시각·출처를 표시. 저유동성은 마지막 관측값으로 유지하며 세션/거래일 전환 시 비교 초기화. REST는 전체 체결·매수매도 주도 집계에 혼합하지 않음.
- 날짜 없는 키움 체결은 최근 당일 시각에만 신선도 인정. 오래된 WS 목록보다 새로운 REST 체결이 있으면 REST 목록을 표시. NXT 통합 가격 관측을 KRX 동시호가라는 이유만으로 숨기지 않으며 매수매도 분석의 제약은 유지.
- 기존 NineAPI.flowChart의 명시적 KRX 응답/오늘 일봉/코드/양수값을 검증하고 5분 캐시·동시요청 병합으로 비교 기준 재사용. 운영 KRX 일봉37800원과 사용자의15:30 체결37400원이 달라 정규장 확정 종가로 단정하지 않고 **KRX 일봉 종가**로 표시. 정확한 정규장 종가 확정은 공급자 검증이 필요한 잔여 사항. 전일대비 값을 정규장대비로 대체하지 않음.
- 검증: 신규 세션 가격흐름 회귀(REST 단독·방향 분리·날짜 없는 키움·오래된 WS 대체·기준값 결측/범위/날짜·저유동성·세션/날짜 전환), 기존 방향/요약/시간외잔량/연구/세션 라벨 및 UTF8·구문·diff 검사. 프런트만 Pages 반영, Oracle20시 기존 자동 배포 유지. 원래 열린 탭은 이전 JS를 계속 실행하므로 새로고침 필요.

## 2026-12-07 호가창 장 종료·체결 방향 안내 구분
- 사용자 스크린샷의 REST 최근 체결 '판정불가'는 방향 정보 미제공에 의한 표시임을 확인. REST 행은 '방향 미제공', 개별 체결의 불명 방향은 '방향 미확인'으로 구분. 매수·매도 공급자값/추정값·색·수량·체결기록 보존, 방향을 새로 추정하지 않음.
- 공통 MarketHours를 재사용해 정규장 종료 뒤 시간외 신규 개별 체결이 없으면 상단 '정규장 종료 · 시간외 개별 체결 미수신', 목록은 '마지막 수신 기록'. 실제 현재 세션의 당일 최근60초 체결이 있을 때만 시간외 관측 안내 복원. 종목의 NXT 대상 여부를 시계로 단정하지 않음. 완전 마감/휴장은 '체결 흐름 관측 종료', 단일가격 동시호가/시간외 종가는 연속매매 흐름 비교에서 제외. 세션 시작 전 체결로 새 세션60초 비교를 채우지 않음.
- 검증: 신규 세션별 동작·기존 trade_direction/one_line/overtime_badge/research 테스트 및 UTF8·JS구문·diff 통과. js/order-book.js와 테스트/문서만 변경, Pages 배포 대상이며 Oracle 대기 중인 미국23시간 변경의20시 배포 정책 유지.
- 최근50건 유지: [이전 항목 보관](history/WORK_HISTORY_2026-12-07_book_session_archive.md).

## 2026-12-07 미국 23시간 현물 세션·한미 동시 관측
- 공식12/6 21시ET 시행 기준 야간·차기 거래일·휴장·점검·03:55 전환·DST를 공통 시계에 반영. 정규장 open/breadth 계약 보존. 홈 시간외 선물 자동 대체를 QQQ/SPY/SOXX 현물 ETF로 변경, 글로벌 지표에 ETF 별도 그룹·기존 선물 보존. 공용 홈 시장 패널에 한미 동시간대 비교 추가.
- 실제 네이버 OVERNIGHT 체결3종목 확인. 기존 해외 폴러에서 닫힌 지수5개 요청→ETF3개 대체, 1분 실제 관측400일 저장·국내 기존 관측 재사용. 동일 분/60초 이내 짝의 공통 관측 시작 대비 수익률 차이. 거래량/대금/호가 미제공 null, 정규장 종가로 야간값 대체 없음. 기존 관리자 /futures 명시 요청만 확장, 공개 API·주문·skin.html 변경 없음. 상세 [명세](US_EQUITY_23H.md).
- 미수신 ETF의 null 가격·등락률을 0으로 표시하지 않도록 공용 홈 숫자 처리를 보완.
- 검증: 신규7개 Python 테스트(23개 시각 JS/서버 대조 포함)·신규UI 실행·기존 시장시간6개·선물 시각·UTF8 검사 통과. 과거 홈 차트 Python/JS fixture 실패는 원본 master 동일 결과 확인. Pages 배포 성공·운영 JS 원문 일치·로그인 PC/390px 모바일의 야간 세션·ETF 전환·카운트다운·글로벌 ETF 그룹·선물 보존 확인. 모바일 페이지 폭384px/scrollWidth384px(표 내부만 가로 스크롤). 실제 원본3종목→파서→임시SQLite→조회 검증 통과. Oracle은 기존 평일08~20시 보호로 미반영, 사용자 선택에 따라 오늘20시 기존 자동 배포 유지. 그 전 ETF 미수신 표시, 운영 수집 증가/서버 반영은 미검증.
- 최근50건 유지: [이전 항목 보관](history/WORK_HISTORY_2026-12-07_us_23h_archive.md).

## 2026-12-08 폰트 초기 교체 현상 완화
- css/fonts.css에 공식 Pretendard v1.3.9의 92개 부분집합 선언을 합치고 style.css·legal.css의 외부 폰트 CSS import 제거. 기존 Noto Serif KR 124개 부분집합·가변 굵기·메트릭·실제 WOFF2 URL 및 폰트 역할 보존. 두 글꼴 font-display를 block으로 변경해 브라우저의 유한 초기 대기 중 기본 글꼴 노출 완화. 느린 통신·실패 시 폴백 가능, 전체 화면 가림 없음. skin.html 고정 유지.
- 검증: 공식 CDN 원본 92개 및 기존 명조124개 선언 대조, UTF8 guard·diff 검사 통과. PC/모바일의 크기·굵기·배치 규칙 수정 없음. 로컬 Chromium 실행파일 부재로 렌더/체감속도 미측정. master→Pages 배포 및 정적 응답 확인 대상.
- 최근50건 유지: [이전 항목 보관](history/WORK_HISTORY_2026-12-08_font_loading_archive.md).

## 2026-12-07 모니터별 상단 검색 배치 안정화
- 사용자 모니터 변경 시 검색창 배치 이상 보고. PC 1280px 경계에서 검색창을 24px 아래로 내리고 viewport-960px로 폭을 줄이던 규칙 제거. 실제 헤더의 로고/아이콘 고유 폭과 남은 폭으로 검색창을 배치, 입력 min-width 0 및 박스 크기 보정. 관심종목 서랍으로 헤더 폭이 줄어드는 경우도 고려.
- 확장 검색창의 기존 1240px 상한 유지, 동적 화면 높이 제한 및 닫기 버튼과 입력 영역 분리. 검색 로직/권한/skin.html 변경 없음. 원인 후보 CSS 확인 및 변경, 실제 사용자 모니터 환경·브라우저 렌더 검증은 별도. Pages 배포 대상.
- 최근50건 유지: [이전 항목 보관](history/WORK_HISTORY_2026-12-04_orderbook_layout_archive.md).

## 2026-12-07 투자자 중심 전체 업종 표시 분류
- 사용자 원칙: 투자자가 쉽게 알아볼 산업을 첫 기준으로 적용. 국내 주요종목 읽기 전용 화면에서 전체 59개 기존 업종의 상위 표시 체계를 정의하고 2,732코드에 투자자 표시 분류 적용. 은행·증권·보험·벤처캐피탈, 해운, 통신사/통신장비 등을 분리하고 자동차·부품, 반도체 가치사슬은 상위 카드로 묶음.
- 저장 기업개요에서 명시적 제품/사업을 확인한 55개 회사 기준 코드는 표시 분류 잠정 보완. 출처·기준일·원문 보존, 불명확한 종목은 세부 미확인 유지. 현재 공시 전수 감사가 아니며 기존 대표 업종·공통 서버/로테이션 이력·시세·검색기·주문은 변경하지 않음. 신규 상장 빌더에도 같은 표시 분류 적용.
- 검증: 2,732코드 원본 값 불변 및 동일 회사 표시 분류 상속, 사전 전 항목 포함, JS 구문, 실제 분류 기반 16종목 테스트 입력의 10그룹·누락0·잠정 라벨 확인. 실제 운영 로그인 화면/전체 CI/전종목 최신 공시 검증은 별도. master→Pages 배포 대상.
- 최근50건 유지: [이전 항목 보관](history/WORK_HISTORY_2026-12-04_orderbook_display_archive.md).

## 2026-12-07 국내 주요종목 반도체 상위 산업 카드 통합
- 사용자 최종 검토 전 화면 우선 수정·배포 요청. 국내 주요종목 읽기 전용 목록만 기존 반도체 세부 업종을 상위 반도체 한 카드로 합산하고 하위 업종별 행 표시. 스캔/장중 시세 기준·기존 선별·개인 카테고리·공통 섹터/순환매 이력·검색기·주문은 보존.
- 기존 세부 사업 근거에 공식 제품/사업 소개 출처와 표시용 세분류를 추가: 삼성전자·우 종합반도체(잠정, 동일 범위 매출 미확인 기존 P1 유지), DB하이텍 파운드리, 큐에스아이 광·화합물반도체. 원천 및 생성 맵의 detailEvidence에 동일 반영. 나머지 검증 부족 제조 종목은 세부 미확인. 대표 업종/version 불변.
- 검증: 기존 생성 맵 2,732코드의 원본 섹터/업종 및 신규 표시 필드 제외 모든 값 일치, JS 구문·UTF8 검사, 기존 실제 분류 자료 기반 7종목 테스트 입력에서 반도체6종목/2100억원 합산·중복 없음·세부 표시·기존 개별 그룹 보존 확인. 회귀 테스트 추가. 실제 로그인 화면/PC·모바일 렌더/CI/Pages 확인은 별도. master→Pages 배포 대상, 서버 재시작·매매 변경 없음.
- 최근50건 유지: [이전 항목 보관](history/WORK_HISTORY_2026-12-03_wave_display_archive.md).

## 2026-12-06 추세 리본 가독성·매수 관찰 박스·호가 피드 전환 복구
- 추세 리본(기존 파동 리본)으로 종목검색·독립 차트·종목분석·지수 메뉴 이름 통일. 하위 항목은 기울기 비교/기간 비교, 차트 라벨은 방향·강약·등락·봉 수·진행 중으로 축약. 화면 폭에 따라 최근 보이는 2~6개만 표시하고 겹침·중복 각도/초반 태그를 생략. 원본 계산과 현재 구간 상세 범례·저장 키 유지.
- 매수 박스: 빈 결과에도 같은 공통 캔버스의 update를 유지하고 박스 없음 이유·분봉 미지원·현재 화면 밖 가격을 차트에 표시. 현재가가 바닥과 같거나 아래라는 이유만으로 박스를 버리던 분기를 제거해 하단 이탈 상태도 표시 가능. 조정 깊이/체류 가격대/상단 초과 조건 유지.
- 호가: 서버의 KIS 통합 등록 후 키움 보조 체결 송신 종료에 대응해, 키움 체결 10초 공백 뒤 KIS로 전환(중복 집계 방지·전환 시 통계/목록 초기화). 통합 호가 미수신/수신 공백/개별 체결 상태를 분리하고 공통 MarketHours로 휴장·장 마감 표시. 서버/주문 변경 없음.
- 검증: 신규 test_chart_clarity(피드 전환·중복 제외·빈 박스→동일 캔버스 갱신), 기존 wave_band/study_options_sr_fallback/chart_core/order_book_one_line/trade_direction/research/UTF8 및 5개 JS 구문 통과. 실제 Edge 1280/390px×라이트/다크4조합 합성 봉 렌더·하위 항목·라벨 축약·빈 이유→박스 갱신 통과·화면 검수. test_sr_band는 Canvas mock의 quadraticCurveTo 누락으로 기준선에서도 동일 실패(이번 신규 캔버스 회귀는 통과).
- 배포 완료(21:19 KST): PR #1465·자동검증3개/보안검사 통과, master `90df148` 병합·Pages `47648535350` 성공. 운영 스킨이 읽는 기존 URL의 chart-core/chart-sr/stock-search/foreign-flow/order-book 5개 자산 HTTP200·LF 정규화 SHA256 원문 일치 확인. 일요일로 실제 장중 연속 체결 판정 복구는 미검증. Oracle 서비스 active 확인, 재시작 없음. 오래된 1건은 [보관](history/WORK_HISTORY_2026-12-06_chart_clarity_archive.md).

## 2026-12-06 전역 검색 입력란 포커스 테두리 제거
- 사용자 첨부 검색창의 검정 사각 테두리는 그림자 제거 후 전역으로 추가한 focus-visible outline. 기존 전역 선택자에서 .nav-search-input만 제외해 검색 입력란 테두리 제거, 다른 버튼/링크의 키보드 포커스 표시는 유지. 검색/닫기/입력/최근조회 로직과 skin.html 불변.
- 검증: 실제 스타일시트와 검색 DOM의 PC1280/모바일390·320×라이트/다크6조합에서 포커스·NVDA 입력 유지, border0/outline없음/shadow없음 확인·스크린샷 검수. 기존 검색 가상자산 해석 회귀·UTF8·diff 검사 통과. 로그인 실제 검색화면과 테스트입력 검증은 구분.
- 배포 완료: PR #1464·CI3개 통과·master `69aeeece`, Pages `47647113814` 성공. 운영 스킨의 기존 style.css URL 응답이 저장소 원문과 일치하고 검색 입력란 제외 선택자 반영 확인. 테스트입력6조합 검증과 운영 CSS 확인이며 로그인 실제 검색화면은 별도. 서버 변경 없음.

## 2026-12-06 미국장 브리핑 판단·신뢰 근거 한 패널로 통합
- 사용자 첨부의 첫 판단 박스와 두 번째 신뢰 근거 박스를 통합. 판단/미국장/한국장 영향 바로 아래에 같은 패널 전체 폭으로 과거 표본·확률·유의 문구 배치, 별도 회색 배경/테두리 상자 제거·내부 가로선만 유지. 지표6개와 기준·출처 문구는 뒤에 그대로 표시.
- 기존 판단 제목의 광범위 b/span 선택자를 직접 자식으로 제한해 내부 통계가 큰 제목 크기/방향색을 상속하지 않게 함. 근거 제목12px·통계12.5px 유지. 서버 스냅샷/모델/확률/표본/AI/갱신/API 불변. skin.html 고정본 유지, 기존 시장 화면 로더 버전 갱신.
- 검증: 상승/하락/중립×PC1280/모바일390·320×라이트/다크18사례에서 같은 패널 안 근거1개·전체 폭·지표 순서/6개·통계문구/글씨크기·투명 배경/가로선·넘침 없음 확인 및 스크린샷 검수. 기존 브리핑/카드요약/과거화면·로테이션/UTF8·JS구문 통과. 테스트입력 화면과 로그인 실제 화면 구분.
- 배포 완료: PR #1462·CI4개 통과·master `c0c4ba64`, Pages `47645815453` 성공. 운영 로더/JS/CSS3자산을 실제 기존 로더 URL·새 모듈 URL에서 저장소 원문과 대조해 일치 확인. 테스트입력18화면/기존 회귀와 운영 자산 검증이며 로그인 실제 화면은 별도. 정적 UI 변경, 서버 재시작 없음.

## 2026-12-06 뉴스 기간별 핵심어 목록 정정
- 후속 사용자 요청: 일별 키워드 표시 상한80→40개로 축소. 기사수 순 상위40개만 클라우드/분류/목록에 동일 적용. 주별·월별/원본 집계 불변. 구문·UTF8·diff 검사 통과.
- 월 잘림 수정: colgroup 고정 월108px/주50px·월 nowrap. 흐름 월별은 YYYY년 M월, 주별은 실제 시작~끝 날짜로 표시. 1일은 월 집계 시작일이며 당일 수치가 아님을 선택기간 설명으로 명시. 표 행의 기간을 상세/선택키에 전달해 동일 키워드의 다른 행과 선택 혼동 방지. JS구문/UTF8/diff 검사.
- 후속 요청: 기간별 핵심어를 표로 정렬. 주별은 월/주차/핵심어3열, 같은 월은 rowspan으로 묶어 한 번만 표시. 월별도 월/핵심어2열 적용. 날짜·집계·클릭 동작 보존. JS구문/UTF8/diff 검증, 정적 배포 진행.
- 사용자 정정: 일별은 기존 전체 반복 키워드 클라우드 복원. 주별/월별은 최근8주/6개월 각각의 저장 집계를 조회해 기간 : 핵심어 최대5개 목록으로 표시. 없는 기간은 미집계, 주는 목요일 귀속월 기준 주차와 실제 기간 툴팁. 기존 API/원본 저장 보존. 배포 검증 진행 중.

## 2026-12-06 뉴스 키워드 일·주·월 흐름
- 후속 사용자 요청: 일별 기본, 별도 `주별·월별 흐름` 탭(내부 주/월·마지막 단위 기억), 핵심어 최대10개. 검증 기업/인물·공통 분야 판정·경제/실적 핵심어만 기사수 순 표시, 시간/연속/회복 등 제외. 일별 비교표 숨김·선택 키워드 추이/근거 유지. 원본 집계/저장/백엔드/skin.html 불변. 공통클라우드10회귀/날짜/UTF8, PC1280/390/320×라이트/다크6조합의일별기본·기간탭숨김/전환·최대10개·분류/근거/오류재시도/넘침0 통과. 배포 완료: PR #1457·자동검사4개 통과·master d50e47ead·Pages47600990490 성공. 운영5자산원문일치·실제비회원PC1280/모바일390에서일별기본/기간탭분리/일별비교표숨김/각10개/키워드추이·API200/가로넘침0 및스크린샷 확인. 서버코드변경·재시작없음.
- 사용자 요청: 주요뉴스 키워드의 기간별 흐름. KST 일별/주별(월~일)/월별·날짜/이전/다음/오늘, 이전 기간 기사수·비중/비중차, 키워드 클릭14일/8주/6개월 흐름·보존된 근거 기사. 기존 목록·공개/회원 홈의 주간 계약/skin.html 고정본 유지.
- 기존 일반시장/미국/가상자산 수집 경로에서 기존 JS 추출·상장사전·관련성 필터를 오프라인 재사용해 SQLite파생 사실 누적(400일). 제목·URL근거10일, 원본 뉴스TTL불변. 새공급자/상시프로세스/타이머/외부과거조회 없음. `/news-keyword-history`는공개·빈도제한·읽기전용. 과거 부분·표본/진행중기간·미집계null과 관측0을 구분.
- 검증: 새 Python9개(실공통Node추출 포함), 공통클라우드9개, 날짜탐색/관련성/분야/UTF8, 기존뉴스53개(파생저장격리·국내캐시테스트의 공식피드외부조회격리) 통과. PC1280/모바일390·320×라이트/다크6조합·일주월/14·8·6개/분류/미집계·0/조회실패·재시도/역순응답/가로넘침0 확인. 기존 test_news_week.js는matcher없는구형fixture, test_guest_news_stock_badges.js는삭제된gnt-stock-name계약으로실패(기준master도동일); 새날짜회귀/기존관련성테스트로현계약검증.
- 최근50건 유지: [이전 항목 보관](history/WORK_HISTORY_2026-12-06_NEWS_ARCHIVE.md).
- 배포 완료: PR #1452·자동검사4개 통과·master `4da0ad7c`, Pages `47577426734` 성공. Oracle 기존배포서비스 성공·health ok·프로세스시작2026-12-06 07:32:13 KST·파생추출실패로그0. 초기현재보관표본 국내5000/미국500건 읽기에서 관련성/중복제거 사실3583/210건 처리. 정상수집에서도 누적되며 과거월전체복원아님.
- 운영 확인(07:35 KST): 일64건/55키워드/14칸, 주·월각3782건/상위80개/8·6칸, 응답461~1159ms(네트워크포함). 저장발행일최소10-14~12-06은기존RSS등의산발자료까지포함한부분범위이며 연속완전수집이아님. 운영5자산원문대조일치. 실제비회원둘러보기진입후 주요뉴스PC1280/모바일390의일주월·키워드클릭14/8/6칸·기사연결·API200·가로넘침0 및스크린샷 확인. 관리자로그인화면은별도이며 공개실화면검증과테스트입력6조합을구분.

## 2026-12-06 매트릭스·오른쪽 카드 상단선 정렬
- 사용자 표시한 빨간선에 맞춰 오른쪽 단계 카드 상단을 매트릭스 플롯 상단과 정렬. 버튼 영역의 실제 높이/여백을 측정해 CSS변수로 반영하며 프레임 ResizeObserver로 폰트/크기 변경에 대응. 모바일 세로 배치에는 상단 보정을 적용하지 않음. 관측 해제 포함, 수치/색/단계/기타 영역 보존.
- 검증: 기존 PC1280/모바일390·320 라이트/다크6조합·확대/이동/상세/키보드 검사와 PC 플롯/오른쪽 카드 상단1px이내 일치 통과, 스크린샷 확인. 정적 JS/CSS만 변경, backend/skin.html 불변.
- 배포 완료: PR #1456·CI4개 통과·master `398c502`. Pages47599408194 성공·새 로더URL4자산 Git blob 바이트 일치. 정적 화면만 배포, 서버 재시작 없음. 후속 요청의 장중 흐름 샘플은 실제 렌더러로 가상4관측/매수·매도 전환을 그린 별도 로컬 HTML/PC·모바일PNG로 제공(샘플 명시·API/스크립트 없는 HTML·실제 DB 미기록).

## 2026-12-06 전 종목 분류 근거 대조·정정
- 사용자 승인: 전체 종목 검증 후 반영. 기존 2,625회사 원문 조회, 공개79업종103회 재확인. 회사코드 일치 개요2,578회사·리츠 등25회사 상장/표준소속 대조·15회사 추가자료 미확인.
- 지주 본체/자회사 구분·웨이비스 GaN 제품·우선주 연결로37코드/29회사 업종 정정, 상장형 공모펀드2개 기업 집계 제외. 2,732코드/2,618회사·사전61/사용59 유지. 세분류 설명을 실제 근거에 연결, source-status/B1/S1/P1/U1·미확인 날짜null·잠정 검토100코드 구분. 사업매출 비교 완료0건과 별도.
- familiar-v3 캐시/로테이션/업종순위 분리·기존 테이블 보존·관측시점 변경전 소속/변경기록 추가. 기존 공통 빌더·수집기 재사용, 새 상시수집/주문 변경 없음. 명세 docs/SITE_SECTOR_VERIFICATION.md.
- 검증: Python78건·업종 로더 버전·UTF8·실제 분류 입력 대동여지도 PC1280/모바일390/320 탐색 통과. 로그인 운영 화면·공시 전수 매출비교는 별도. 배포 완료: PR #1453·CI4개 통과·master 8b52eac7·Pages47578016411 성공. 운영9자산 Git 원문 일치·Oracle07:38:25 KST 재기동/health정상·familiar-v3 2,732코드/59그룹 확인. 후보2,916건 전체 행 해시 불변·이전 분류별 이력 행 수 보존.

## 2026-12-06 브리핑 표 본문 폭·콜풋 설명 높이 조정
### 마켓 브리핑 표 너비
- 사용자 첨부1313 표의620px/바깥680px 제한을 공통 처리에서 해제하고 본문 전체 폭 적용. 긴 설명 셀 nowrap만 해제, 짧은 날짜/숫자와 colgroup 비율 보존. 표가 실제로 넘칠 때만 표 상자 내부 스크롤. 새 글 작성 양식도 본문 전체 폭으로 변경.
- 검증: 실제1313 표 내용 불변·표/상자/본문 폭 일치·PC 기존보다 확대·320/390모바일 가로넘침 없음. 기존 출처16사례·형식·UTF8 통과.
### 콜풋 설명 높이
- 공통 설명 제목·두 설명문을 전용 intro로 묶고 중복 문단 여백 대신 동일6px 간격·카드 전16px 적용. 양쪽 카드 위의 공통 설명 위치 유지. 데이터·OI 판정·API·프로파일 계산 불변.
- 검증: PC1280/모바일390·320×라이트/다크6조합에서 설명 간격6px·PC 콜풋 제목 기준선 일치·가로넘침 없음 및 스크린샷 확인(옵션 수치는 테스트입력). OI 문구/접기/원천시각·JS구문 검사 통과. 실제 계정 화면과 구분.
- 배포 완료: PR #1451·CI4개 통과·master `42902d6b`, Pages `47576412289` 성공. 운영 JS/CSS4자산 원문 대조 일치. 실제1313 PC1280에서 표/상자/본문936px, 모바일390에서358px 모두 일치·새 CSS 자동 로드 확인. 콜풋 실제 로그인 화면은 미확인, 테스트입력6조합과 운영 파일 검증으로 구분. skin.html 고정본 유지, 서버 변경 없음.
## 2026-12-06 과거 메뉴 제거·로테이션 매트릭스 정렬/확대/사분면 색
- 사용자 요청: 과거 이력보기 메뉴 진입점 제거. 저장자료·API·기존 렌더러/숨겨진 창은 보존하고 메뉴가 없을 때 연결 함수를 안전하게 종료. 메인 다른 영역/계산은 보존.
- 매트릭스/도구를 같은 최대960px 프레임에 넣어 우측 경계 정렬, PC좌측 지도 비중 확대·높이380px/모바일300px. 하단 설명18px 여백. 우상단 빨강/좌하단 파랑/나머지 회색을 배경과 점에 적용하며 기존 공통 색 토큰 사용. 점 색은 좌표 사분면, 기존 서버 단계는 오른쪽 목록임을 안내(판정/좌표/저장 수치 변경 없음). 휠·드래그·초기화/키보드 상세 유지, 그림자 없음.
- 검증: PC1280/모바일390·320 라이트/다크6조합 메뉴 없음·버튼/플롯 우측1px이내·설명 여백17px이상·높이/사분면색·넘침·확대/이동/초기화·상세/키보드 통과 및 스크린샷 확인. 브리핑/UTF8 회귀. 백엔드·skin.html 불변, 테스트입력 브라우저와 실제 로그인 화면은 구분.
- 배포 완료: PR #1450·CI4개 통과·master `15b791c`. Pages47575859372 성공·운영4자산을 새 로더URL에서 Git blob과 바이트 대조 일치. 정적 자산만 변경, 서버 재시작/가격·판정·저장자료 변경 없음. 테스트입력 PC·모바일6조합 및 운영 파일 검증과 로그인 실제 화면은 구분.

## 2026-12-06 과거 이력 UI 통일·브리핑3개씩2줄
- 과거 창의 텍스트 목록을 공통 카드 면·선 아이콘·수치·단위·저장 상태 타일로 통일. 업종 순위는 번호 타일로 표시하며 저장되지 않은 금액 막대는 생성하지 않음. 미저장 항목/장중 흐름/브리핑도 같은 빈 기록 카드. 중복 출처는 접힌 기준·출처로 이동, 실제 순매수만 기존 빨강/파랑 의미색 적용.
- 과거 브리핑의6개 근거 지표는 PC3열2줄·좁은 창/모바일2열로 배치. 메인6열 기본값/메인 구성·매트릭스는 보존. 시장/수급3열 타일과 원자재/가상자산 좌우 카드로 긴 수급 카드의 빈 여백 축소. 과거 창 범위만 수정, 백엔드/기록/계산/skin.html 불변.
- 검증: 브리핑·갱신·메인 요약·UTF8 회귀, PC1280/모바일390·320 라이트/다크6조합에서6지표3×2/2열·18값/결측6개·수급양음·단위/아이콘/번호타일·가로넘침·메인 DOM 불변 확인. 테스트입력 브라우저 검증과 로그인 실제 화면은 구분.
- 배포 완료: PR #1449·CI4개 통과·master `8a0ff17`. Pages47572772782 성공·운영 JS/CSS/로더3파일을 새 버전URL에서 Git blob과 바이트 대조 일치. 정적 화면 변경만 배포했으며 서버 재시작/저장자료/계산 변경 없음. 로그인 실제 화면은 별도, 테스트입력 PC·모바일6조합과 운영 파일 확인을 구분.

## 2026-12-06 메인 증시온도 복원·과거 이력 배치 범위 수정
- 사용자 정정: 삭제/압축 배치 대상은 메인이 아니라 과거 이력보기. 메인 buildCard를 PR1447 이전 구성으로 복원해 시장 설명/HOT/체크포인트/검색기/지수 안내·매트릭스를 되살림. 주요2열/여백/제목크기도 복원. 별도 요청인 공통 업종 세분화/대동여지도 높이·전역 그림자 제거는 보존.
- 과거 창에만 새벽 브리핑→당일 거래대금 저장순위→시장 한눈에/원자재/가상자산/수급심리→장중 흐름→괴리/체력→로테이션(5/20/40, 매트릭스·검색기 없음) 적용. 단일일 API에 정확한 날짜의 저장 자료를 추가, 저장되지 않은 원금/다른 날짜/현재값은 복원하지 않음. 해외·가상자산 시장기준일/원화·달러·억원 단위 구분.
- 과거 로테이션은 선택일 이하 저장 일봉과 현재 공통 업종 구성으로 순수 재계산(당시 구성 복원 아님), 최신 조회와 상태/스냅샷 미혼합·캐시48개 제한. 컴포넌트 인스턴스를 분리해 메인 상태/매트릭스 불변, 닫기/날짜 변경 시 observer 해제·과거 자동 폴링 없음. skin.html 고정본 유지.
- 검증: 정확한 날짜·결측/0·단위·구 분류명 보존·미래 일봉 제외·과거 쓰기 없음, PC1280/모바일390·320 라이트/다크6조합 메인 영역/매트릭스 복원과 과거 전용 순서·기간 요청·메인 DOM 불변·가로넘침. 운영 실제 로그인 UI와 테스트입력 검증 구분.
- 배포 완료: PR #1448·CI4개 통과·master `63cc267`. Pages47548244429 성공·운영4개 자산 새 로더URL Git blob 바이트 일치. Oracle 기존 배포서비스 성공·health ok·프로세스 시작2026-12-06 02:30:40 KST. 설치 모듈의12-03 시장3/원자재3/가상자산3/수급심리9·당시순위10행/3기간55그룹 확인. 과거 조회 전후v2 스냅샷55행 불변·후보2,946행 수치 해시 불변. 로그인 계정 실제 화면은 별도이며 테스트입력 브라우저 및 운영 모듈·파일 검증과 구분.

## 2026-12-05 증시온도 압축 배치·로테이션 기간·IT 제품 업종 세분화
- 사용자 요청 순서: 새벽 미국 장 브리핑 → 거래대금 상위 → 시장 한눈에/원자재·가상자산/수급 → 장중 흐름 → 괴리/시장 체력 → 로테이션. 검색기·매트릭스/추가 체크포인트/대표지수 안내 제외. 과거 이력보기는 브리핑 우측 제목 서체. 공통 색/카드 유지·그림자 제거·동일2열/14px 여백·모바일2단계 목록, 기존 매트릭스 도구는 그래프 안에서 줄바꿈. skin.html 불변.
- 로테이션5/20/40거래일 실제 상대수익/같은 기간 순위의 직전5일 변화. 참고기간20/40/80일·MA20/확산/거래대금 보조 유지, 기간별5분캐시/허용값422.20/40은 읽기 전용·5일 확정 상태 이력 미혼합. 운영 DB 순수읽기3기간55유효그룹·상위업종차이·1.3/1.6/2.2초 확인.
- 대동여지도 관계도740px/모바일520px·SVG세로560→700, 공통 업종familiar-v2 2,734코드/59표시그룹. 표준 IT/하드웨어 분리 + 기존2026-10-07출처 기업개요의 제품·공정 역할을 구조화 검토. 메모리/제조/설계·IP/장비/소재·부품/패키징·검사·PCB/카메라/수동부품 분리, 근거부족 반도체44코드는 기타에 유지(추정 금지). 전수 매출검증 아님. v2 새 이력으로v1/구자료 보존, 기존 후보/수치/매매 계산 유지.
- 검증: 관련Python86통과·Windows fcntl선택1skip, JS브리핑/체크포인트/갱신/UTF8/분류, PC1280/모바일390·320 라이트/다크6조합 순서/동일열폭/제목서체/그림자 없음/매트릭스·검색기 없음/5·20·40요청/넘침. 대동여지도3폭 실제분류 선택·전체종목수·새SVG높이/드릴다운. 테스트 시세/수급·로그인 운영화면 검증 구분.
- 배포 완료: PR #1447·CI4개 통과·master `3c33e03`. Pages47530169714 성공·9개 운영 자산 Git blob 바이트 일치 및 새 로더5URL 일치. Oracle 기존 배포서비스 성공·health ok·프로세스 시작2026-12-05 23:22:37 KST. 운영 familiar-v2 2,734코드/59업종·3기간55유효그룹·거래대금 캐시v2 갱신 확인. 기존 후보2,946행 선택 수치 해시 배포 전후 일치, 구 로테이션1,236/24/70/v1 42행 및 구 순위150행 보존·v2 로테이션55행 분리. 로그인 계정 실제 UI는 테스트입력 브라우저/운영 모듈·파일 검증과 구분.

## 2026-12-05 블로그 box-shadow 전체 제거
- 사용자 요청: 블로그 CSS의 box-shadow 효과를 전부 제거.
- 기존 공통 style.css의 np.np 하위 flat 레이어로 라이트/다크·호버/선택/눌림·가상요소·지연 로드 스타일을 함께 차단. 그림자로 표현하던 키보드 포커스는 공통 outline으로 유지. skin.html 고정본 유지, 데이터·API 변경 없음.
- 검증: 홈·1315·증시온도(익명 접근 화면)의 실제 HTML+로컬 변경 자산으로 PC1280/모바일390×라이트/다크12조합, DOM744~1,587개 및 before/after의 box-shadow 계산값 전부 none. 늦은 레이어 !important·일반 인라인·가상요소·active와 키보드 포커스2px outline 확인. 1315 모바일 스크린샷 확인. UTF-8 가드·diff 검사 통과. 로그인 내부 화면은 미검증. 배포 완료: PR #1446·자동 검사3개 통과·master 5461ac9·Pages47528712449 성공. 운영 스킨의 기존 style.css URL이 변경 원문과 일치, 실제 운영 홈·1315·증시온도 익명 화면 PC1280/모바일390×라이트/다크12조합에서 DOM/가상요소 그림자 잔여0·포커스 outline2px 확인. CSS 정적 배포이며 Oracle 실행코드 변경 없음.
- 최근50건 유지: [이전 항목 보관](history/WORK_HISTORY_2026-12-05_SHADOW_ARCHIVE.md).

## 2026-12-05 과거 이력보기 단순화
- 사용자 수정 요청: 제목/버튼을 과거 이력보기로 통일하고 선택한 날짜의 이력만 바로 표시. 기준일 조회로 변경, 기존 단일 날짜 API·장중 흐름·마감 집계·확정 브리핑 재사용. 기간 그래프/현재까지 비교는 이 창에서 호출하지 않음. 기간 API/원본 저장 이력과 숫자 겹침 수정은 보존.
- 검증: 브리핑 독립 실패/오늘 AI 미혼입, 선택일 API·기간 요청 없음, PC/모바일 라이트/다크 숫자 배치/가로넘침 검사.

- 배포 완료: PR #1445·CI4개 통과·master `a63f8ae`. Pages47525957423 성공, 실제 운영 로더 URL의 JS가 Git blob과 바이트 일치·과거 이력보기 문구 확인. 정적 JS 변경으로 서버 재시작 없음.

## 2026-12-05 국내 주요종목 공통 업종·히트맵 탐색
- 상단 테마 TOP10을 기존 industry-flow 공통 업종 순위로 변경. 국내 TOP100도 공통 industryMap으로 분류하고 구 KRICS 전역 캐시 재사용 방지. 미국 GICS 유지.
- 섹터명/구역 클릭으로 해당 섹터만 확대, 전체 섹터/Esc 복귀·선택 후 종목분석 연결. 작은 구역도 선택 가능한 업종 버튼 제공. 기본 title 대신 사이트 토큰 기반 현재가·등락·시총·수신상태 정보창 적용.
- PC1280/모바일390 실제 브라우저 테스트입력으로 공통 분류·정보창·필터·복귀 통과. UTF8·구문·diff 검사 통과. 기존 test_market_temp_heatmap.js는 별도 sparkline 추출 테스트의 asOfText_ 미정의로 실패(이번 변경 범위 밖). 실계정 시세 미검증.
- 배포: 작업 브랜치 PR로 제공. 운영 반영은 별도 확인.

## 2026-12-05 거래대금 공통 업종·로테이션 확대·기간 추이 보기
- 거래대금 상위 카드의 누락된 /theme-flow 호출을 familiar-v1 /industry-flow 공통 분류로 연결. HOT/사용자 테마와 기존 테마 대표종목 기록은 별도 보존. 기존 약240종목 표본 추정거래대금임을 명시.
- 로테이션 왼쪽 지도/오른쪽4단계 배치 유지, 마우스 휠1~8배·드래그 이동·버튼/초기화 추가. 원래 상대강도 계산/좌표 보존.
- 과거/현재 추이 보기는 선택일부터 오늘까지 지수100기준·시장 폭·외국인 수급 그래프와 기간 브리핑. 달력일/거래일/관측일 구분, 주말/누락/불완전 수급합 추정 금지. 당시 전망/선택일 저장집계는 접힌 상세. 좁은 집계 카드 숫자 겹침 수정.
- 검증: 기간 순수읽기/결측/연속 거래일/휴장/수급8사례, 기존 브리핑·갱신·분류 회귀, PC1280/모바일390·320 라이트/다크6조합 확대/이동/상세/기간 그래프/넘침·숫자 겹침. 실제 Oracle 저장자료12-01~05는5달력일/4거래일/12-04최근확정. 로그인 운영화면과 테스트입력 검증은 구분.


- 배포 완료: PR #1444·CI4개 통과·master `4db274a`. Pages47514917290 성공·변경4자산 Git blob 바이트 일치 및 기존 운영 로더 URL 최신본 일치. Oracle 기존 배포서비스 성공·health ok·프로세스 시작2026-12-05 20:31:42 KST. 운영 저장자료 기간조회5달력일/4거래일·12-03고점/12-04급락 확인, 익명 새 API401로 기존 인증 경계 유지. 배포 직전/직후 후보2,946행 선택 수치 해시 일치·구 이력1,236/24/70/150행 보존. 로그인 계정 실제 화면은 별도 확인 필요.

## 2026-12-05 마켓 브리핑 전체·새 글 출처 양식 통일
- 사용자 요청: 1319번을 기준으로 기존 마켓 브리핑 전체와 새 글에 출처 앞 구분선·13px 글씨·자료 제목 하이퍼링크 적용.
- 기존 공통 styleBriefingPost/CSS 재사용. 별도 section 안의 ‘자료·출처’도 인식하고, 제목 뒤 원문/URL 링크는 기존 주소로 제목에 합친다. 원문 주소·순서 보존, 제목/주소 부재·다중 링크는 추정하지 않는다. 출처 목록 글머리표·줄간격·하위 글자 크기를 1319처럼 통일. 새 글 작성 양식에 같은 기준과 인라인 폴백 기록. skin.html 고정본 유지.
- 검증: 공개 색인44개 실제 HTML에서 공통 클래스44개·출처 블록40개·전체 URL/순서 불변 확인. 1304/1255/1249/1248은 분리된 출처 링크 목록이 없어 원문 보존. 1311·1315·1319와 링크 경계 입력의 PC1280/모바일390×라이트/다크16사례 통과: 구분선1px·출처13px·출처 가로넘침 없음·중복 실행·면책 문단 분리. 제목 없는 URL/다중 링크 보존. JS 구문·기존 형식 검사·UTF8 통과, 1319 스크린샷 확인. 44개 전체의 시각·글꼴 전수검사와 구분.
- 배포 완료: PR #1442·CI4개 통과·master `590fc683`, Pages `47507437885` 성공. 운영 스킨의 실제 기존 JS URL과 새 CSS URL을 저장소 원문과 대조해 일치 확인. 실제 1315/1319 모바일 페이지에서 새 CSS 자동 로드·출처 1블록·13px·구분선1px 확인(링크14개/9개). 게시글 저장 원문은 변경하지 않고 사이트 공통 표시로 적용.

## 2026-12-05 전종목 공통 업종 알고리즘 적용·로테이션 좌우 UI
- 사용자 직접 배포 승인: 전 종목을 쉬운 업종명으로 분류하고, 로테이션 왼쪽 지도·오른쪽 유입/주도/둔화/이탈 아이콘 배치.
- 공개 표준79업종 스냅샷·공통45분류 사전·출처 명시 사업사실로2,734코드/44업종 생성(표준2,611·사업근거123). 우선주는 보통주 분류 공유, 미수록23코드는 기타. 기존 KRICS/WICS원본·후보·수치·매매계산 보존. 매출 전수검증과 구분.
- 기존 listing-sync에서 신규상장/7일경과 시 표준 업종 저속 갱신·동일 빌더 재실행, 커버리지 감소/미등록 표준명 가드. 신규 타이머·VM 외부 수집 없음.
- PC좌우 지도/2×2단계·모바일 지도아래2×2·이름 줄바꿈·선형아이콘·키보드 상세, 공통 색/서체/카드 유지. 로테이션·업종순위 familiar-v1 새 이력 분리, 구 이력/시장수치 보존.
- 검증: 관련Python80건·판정11사례/45기본값·전종목 코드/출처/재현성·원본/후보 불변, PC1280/모바일390·320 라이트/다크 좌우배치/이름 줄바꿈/상세/키보드/오류 및 대동여지도44업종 통과. 공개 업종 갱신2706코드/103요청 실측 성공.
- 배포 완료: PR #1441·CI4개 통과·master `cee3ae3`. Pages47505662408 성공·운영5개 자산을Git blob과 바이트 대조 일치. Oracle 기존 배포서비스 성공·health ok·프로세스 시작2026-12-05 18:43:06 KST·familiar-v1 2,734코드/44업종/로테이션42유효그룹(12-04 일봉) 확인. 신규상장동기화47505663277 성공. 기존 공개검색후보2,916개와 선택 가격·점수·목표가 등의 해시가 배포 전후 일치. 구 로테이션1,236/24/70행·구 업종순위150행 보존. 로그인 계정 API/실화면은 미검증이며 운영 모듈·DB 읽기와 테스트입력 브라우저 검증을 구분.

## 2026-12-05 15분 장중 흐름·공통 세부 섹터·브리핑 UI 재개편
- 사용자 승인:15분에1회 장중 흐름, UI 예쁨/깔끔함/가독성 재확인 후 배포, 섹터 표 정리.
- 오늘 신규 진입/쉬기 카드를 화면에서 빼고15분 구간의 첫 실제 시장 폭·수급 관측과 전환/증감을 표시. 기존 수집 갱신에서SQLite90일 저장, 과거일은 실저장만 조회. 배포 전/누락 구간 복원 없음. 체크포인트5분 재평가·API주기조회/가상자산WS 구별 명시.
- 미국 막대PC90px·모바일64px, 로테이션 공통 카드/16px제목/중립색/720px이내 지도·라이트/다크 정돈. skin.html 고정본 유지.
- 공통 세부 섹터: 기존 검수231·명시지정5·공식 산업군+기업개요1,022종목, 근거부족1,304종목은 공식 그룹에 세분류대기 표시. 51사업분야+24대기그룹 표 `docs/SITE_SECTORS.md`. 에코프로2차전지/BHI원자력·발전설비/한화오션조선/삼성물산건설·상사(다른 사업 태그 보존). 공식KRICS·WICS계산·후보/수치는 보존, 구 이력과 새 사업분야 테이블 분리.
- 검증:15분 슬롯/첫 관측불변/장외/결측·신선도/대표분류5개, 기존분류7·흐름25·로테이션25·시총5·공개전략계약4, JS브리핑·체크포인트·갱신·수급전환·UTF8. PC1280/모바일390·320, 라이트/다크6화면에서 막대길이/넘침/수급전환/상세/오류 검사 및 스크린샷 확인(시세·수급은 테스트입력). 실제 계정 화면·다음 거래일15분 기록은 별도 운영 확인 필요.
- 배포 완료: PR #1440·CI4개 통과·master `6a3cbca`. Pages47476525393 성공·변경7개 자산 Git blob 바이트 일치. Oracle 기존 배포서비스 성공·health ok·프로세스 시작2026-12-05 13:03:28 KST. 운영 75분류그룹·로테이션70개 유효그룹·대표4종목 분류·전략후보2,916개 수치 불변 확인. 오늘/12-04의 dayFlow는15분·관측0·저장오류없음(토요일/배포전), 이전 이력 보존. 실제 다음 거래일 기록 누적과 로그인 계정 화면은 미검증.

## 2026-12-05 블로그 국내 업종 KRICS 통일·HOT 테마 해석 수정
- 사용자 요청: 마켓대동여지도와 블로그 전체 업종 통일, 첨부 KRICS 표·KRX 참고, 외국인 투자자 분류 확인. 기존 프로젝트 배포 승인에 따라 master/Pages/Oracle까지 반영.
- 자료: 사용자 제공2026-10-30 PDF 전68쪽·2,562종목·9섹터/24산업그룹 일치. `import_krics_map.py`→공통 `data/krics-map.js`(출처 SHA256/기준일). 미수록/이후 변경은 추정하지 않음.
- 변경: 공통 NineAPI 로더·Python 맵으로 대동여지도 기본 분류, 종목판·시총지도·증시온도 업종, 종목분석·검색·기업정보, 전략검색 표시를 통일. 사용자 카테고리·테마는 참고 분류로 유지. 후보/점수/목표가/WICS 계산 비교군은 보존. 미국은 GICS11개, 국내 연관 표기는 KRICS 이름·참고 대응임을 명시.
- 로테이션24그룹·기존 약240종목 거래대금 표본 KRICS 재집계. 옛 테마 이력 보존하고 새 DB테이블·브라우저 저장키로 분리. 과거 수익률도10-30 분류표 재집계이며 당시 구성 복원이 아님. 기존 방향점수·매매 판정/주문은 변경 없음.
- HOT: 운영 캐시 '전자결제'가 맞고 전체시장1위가 아닌 상승률상위20테마 내 추정거래대금1위, 평균−0.36%. 하락/결측 시 HOT 대신 거래집중 테마·하락 중 표시,0% 종목 선두 정렬 보완.
- 검증: 분류·원본불변/이력보존7, 로테이션25, 업종흐름25, 시총지도5, 종목판19, 공개전략계약4 통과. 신규JS 분류/HOT·공통API·브리핑·급락장/수급 전환·UTF-8 통과. PC1280/모바일390·320 실제 KRICS명 기본모드/24선택/하위업종/넘침·페이지오류 검사와 스크린샷 확인(시세/RS 테스트입력). 기존 market_map 단위시험의 과거 문구 단언은 기준선에서도 실패해 별도 기록. skin.html 변경 없음.
- 배포 완료: PR #1439, CI4개 통과, master `0ee1ed8`. Pages 배포47463877995 성공·주요6개 자산을 Git blob과 바이트 대조 일치. Oracle 자동배포·프로세스 시작2026-12-05 10:52:18 KST·health ok. 실제 응답: 로테이션24그룹(12-04), 업종흐름KRICS TOP10, 코스피시총100행, 전략검색KRICS 표시 확인. 기존 이력1,236행/150행 보존·새 로테이션24행 분리 확인. 실제 로그인 계정 화면은 미검증(PC/모바일은 테스트 입력). 상세 기준·한계·갱신: `docs/INDUSTRY_CLASSIFICATION.md`.

## 2026-12-05 증시온도 개편 3차: 페이지 전체 과거 날짜 보기
- 사용자 요청: "오늘 신규 진입의 과거 날짜보기를 이 페이지에 적용".
- 변경(`js/market-temp.js`, `css/market-temp.css`): '과거 날짜 보기' 버튼을 페이지 맨 위로 옮기고, 선택한 날짜의 새벽 미국 장 브리핑(`/morning-briefing?date=` 저장 확정본)과 마감 집계(`/market-temp?date=`, 신규 진입·괴리·체력·검색기)를 한 창에 함께 표시. 두 요청은 독립(한쪽 실패해도 다른 쪽 표시), 확정 브리핑이 없는 날은 없다고 표시, 과거 브리핑에는 오늘 AI 해설을 섞지 않음. 실시간 영역(시장 한눈에·원자재·수급·테마·로테이션)은 날짜별 저장이 없어 제외한다고 명시.
- 검증: `test_market_temp_briefing.js`에 과거 보기 시험(두 주소 호출·AI 미혼입·상태 복원·브리핑 없음/마감 실패) 추가 통과, market_temp JS 통과(heatmap 기준선 동일 실패), UTF-8 가드 통과.
- 미완료: 운영 화면 확인. 실시간 영역의 날짜별 저장은 미구현(서버 저장 추가 필요).

## 2026-12-05 증시온도 개편 3차(일부): 장중 흐름 변화 알림·업종 로테이션 4분면 지도
- 사용자 요청: "시장이 중간에 흐름이 바뀌면 바로 흐름이 바뀌고 있다고 코멘트(외국인 매도 전환 등)", "업종 로테이션을 시각적으로".
- 변경: `js/market-temp.js` `flowShiftAlerts_`·`paintFlowShift_` 추가. 기존 `/investor-trend?period=intraday`(KIS 누적 순매수, 30분 슬롯) 코스피·코스닥 외국인·기관에서 오늘 부호 전환(현재 코스피 300억·코스닥 100억 이상, 직전 반대 값도 기준의 1/3 이상) 또는 1시간 새 같은 방향 기준×3 이상 확대를 최대 4건, 장중·마감 직후에만 페이지 상단 '장중 흐름 변화' 띠로 표시(5분 check 레인, 결측 행은 건너뜀). 기존 체크포인트 장중 변화 문구는 그대로. `js/home-sector-rotation.js`에 `data-hsr-chart="1"`일 때만 그리는 4분면 지도(가로 20일·세로 5일 시장 대비 상대수익, 점 색은 서버 단계, 점 클릭 시 기존 상세) 추가, 증시온도 슬롯에만 속성 부여(홈은 기존 목록 유지). 이름표는 겹치지 않는 자리만 사용. 스크립트·CSS `?v=20261205-map`.
- 검증: `test/test_market_temp_flow_shift.js` 신규(전환·잡음 무시·확대·결측·다른 날) 통과, market_temp JS 통과(heatmap 1건 기준선 동일 실패), UTF-8 가드 통과. 4분면 지도·알림 PC/모바일 미리보기(고정 입력).
- 미완료: 운영 장중 화면 확인, 페이지 전체 과거 날짜 보기, WICS 3단계·HOT테마.

## 2026-12-05 증시온도 개편 2차: 테더·실제 투자자 수급 카드·새벽 미국 섹터
- 사용자 요청: 가상자산에 테더 포함, 프로그램 매매 대신 실제 수급을 한눈에, 새벽 미국 장 브리핑에 섹터 추가.
- 변경(`js/market-temp.js`, `css/market-temp.css`): 원자재·가상자산에 USDT(업비트 원화 시세)와 환율 대비 테더 프리미엄 줄 추가. 수급·심리·금리 첫 카드를 `investorFlowCard_`(기존 `/domestic-market-indicators` investor 일별 외국인·기관·개인 순매수, 두 시장 같은 날만 합산·한 시장만 있으면 그 시장만, 직전 5일 합과 반대 방향·1,000억 이상이면 '외국인 매도/매수 전환')로 교체. 프로그램매매 카드 함수·서버 수집은 유지(화면에서만 제외). 기존 `/us-sector-rotation` SPDR 11개 1일 수익률을 국내 연관 업종 이름과 함께 막대로 표시하고 ±0.5% 이상만 '강세 출발 후보/약세 주의'로 요약(상관 검증 수치 아님 표기).
- 검증: market_temp JS(card_summary·extras·commodity·briefing·ai_comments 갱신) 통과, heatmap 1건은 기준선과 동일 실패, `test_market_temp_close_overview.py` 6 통과, UTF-8 가드 통과.
- 미완료: 병합 후 Pages 배포·운영 화면 확인. WICS 3단계(사용자 선택 대기)·HOT테마, 3차(업종 로테이션 시각화·과거 날짜·장중 흐름 전환).

## 2026-12-05 증시온도 개편 1차: 신규 진입 종합 판정·급락장 국면·하지 말 것 문구·검색기 바로가기
- 사용자 요청: "단순히 이평선 가지고 계산하는 것은 적합하지 않아", 폭락일 '혼조' 판정 오류, 하지 말 것 문구 반복, 검색기별 링크·칸 압축, '새벽 미국 장 브리핑'으로 이름 변경. 목표는 증시온도로 시황 브리핑 대체.
- 변경: `entryReading_`을 5요소 합산(지수 하루 충격·상승하락 종목·외국인+기관 순매수·60일선 위 종목·코스피 60일선, 각 −2~+2)으로 교체, 합계 +3 이상 공격·−2 이하 쉬기, 지수 급락+하락 우세면 쉬기 고정, 확인 요소 3개 미만 판정 보류, 수급은 직전 5거래일과 방향이 바뀌면 '전환' 표시. 판정 배지 글자 축소. `strengthReading_`에 급락장·급등장(지수 평균 ±2.5% 이상+같은 방향 종목 60% 이상) 우선 판정 추가, 체크포인트 국면·근거·확인 문구 반영. 하지 말 것은 '~않기'형 구체 문구(수치 포함)로 바꾸고 매일 반복되던 합산 수급 문구는 두 시장 외국인 방향이 엇갈린 날만. 검색기 타일을 `/page/pattern-scan#scanner=<key>` 링크로, 칸 압축(`js/pattern-scan.js` `openScannerFromHash_`가 해시로 해당 검색기 탭 열기). `scripts/cloud-vm/market_temp_extras.py` 시장별 `investor`(기준일 외국인·기관·개인 억원, 직전 5거래일 합, 기준일 행 없으면 null) 추가. '시장 브리핑' 표시를 '새벽 미국 장 브리핑'으로.
- 검증: `test_market_temp_checkpoint_rules.js`(종합 판정·급락장·문구), `test_market_temp_close_overview.py` 6 통과, `test_market_temp_briefing.js` 제목 갱신 통과. heatmap JS 1건은 기준선과 동일 실패. UTF-8 가드 통과. PC·모바일·다크 미리보기(고정 입력, 수급 값은 가상).
- 미완료: 병합 후 Pages·VM 배포, 운영 investor 값 확인. 2차(미국 섹터·테더·실제 수급 카드·WICS 3단계·HOT테마 분류), 3차(업종 로테이션 시각화·페이지 전체 과거 날짜·장중 흐름 전환 코멘트).

## 2026-12-05 증시온도 '오늘 신규 진입: 공격/보통/쉬기' 결론 카드
- 사용자 요청: 세 마감 카드를 '오늘 얼마나 공격적으로 할까' 결론 한 줄로 묶기.
- 변경: `js/market-temp.js` `entryReading_`·전체 폭 결론 카드(단계 배지·조건 3개 ✓/✕·체감 보정 한 줄·판정 기준 접기·"백테스트 검증 신호 아님, 자동매매 주문과 무관" 표기). 규칙: ① 20일선 위 종목 50% 이상 ② 60일선 위 종목 50% 이상 ③ 코스피 지수 60일 평균 위, 3개=공격·2개=보통·1개 이하=쉬기, 미집계는 미충족. 괴리는 단계 불변·체감 보정만. 검색기 카드는 '점검용·진입 판정에 쓰지 않음'으로 줄인 칩형. `scripts/cloud-vm/market_temp_extras.py` 시장별 `indexMA60`(close·ma·above, 60거래일 지수 종가가 하나라도 없으면 null) 추가. 저장된 과거 집계에는 없어 조건 ③ 미집계로 표시.
- 검증: `test_market_temp_checkpoint_rules.js`(판정 단위 케이스)·`test_market_temp_close_overview.py`(indexMA60) 통과, market_temp JS 중 heatmap 1건과 cards·snapshot py 16건은 변경 전 기준선과 동일 실패. UTF-8 가드 통과. 고정 입력(코스피 60일선 값은 가상) PC·모바일·다크 미리보기.
- 미완료: 병합 후 Pages·VM 자동 배포, 운영 응답의 indexMA60 실값·화면 확인.

## 2026-12-05 증시온도 마감 집계 카드를 시장 한눈에 스타일로 개편
- 사용자 요청("1번(괴리·시장 체력·검색기 포착)을 2번(시장 한눈에·원자재·수급) 스타일로, 무미건조하고 어디에 쓰는지 모르겠다").
- 변경(`js/market-temp.js` `buildCloseOverview_`, `css/market-temp.css`): 세 카드에 아이콘(공통 `commodityIcon_`, Lucide scale·heart-pulse·scan 추가)·방향 화살표 배지·색 배경 타일·큰 숫자 적용. 카드마다 판정 상자(괴리: 두 시장 판정+오늘 확인할 것, 체력: 국면+5일/20일 차 15%p 이상이면 단기 조정·반등, 검색기: 후보 합계·포착 검색기 수·국면 맥락). 괴리 타일에 상승·하락·보합 막대, 체력 타일에 비율 막대. 표본 수·읽는 법은 `읽는 법·표본 보기`로 접음. 검색기 증감은 '신규 추적' 배지로, 직전 기록일이 있고 그날 행이 없으면 '신규 추적 없음'(0건 의미), 오늘 행만 있으면 직전 0건 기준 증감. 판정 기준(`gapReading_`·`strengthReading_`)·서버 응답·체크포인트 문장 불변. 미사용 `closeReadHtml_` 삭제. 다크 모드용 pulse 색 변수를 마감 집계에도 정의.
- 검증: `test_market_temp_checkpoint_rules.js`(새 마크업 단언 추가)·market_temp JS 14개 통과(heatmap 1건은 변경 전 기준선과 동일 실패), `test_market_temp_close_overview.py` 5 통과, UTF-8 가드 통과. PC·모바일 390px·다크 미리보기 스크린샷 확인(고정 입력).
- 미완료: master 병합·Pages 배포는 사용자 승인 후, 운영 화면 확인.

## 2026-12-05 방명록 백업 타이머 재설치 5분 반복 실패 정리
- 증상: VM 배포 로그에 `kiwoom-guestbookbackup.timer 재설치 실패`가 5분마다 반복(journal 보존분 12-03 20:17 KST부터, 실제로는 11-21 설치 이후 계속 추정).
- 원인(Oracle 실측, 조회만): 배포 계정 sudoers는 `systemctl restart kiwoom-api` 하나뿐이라 `sudo tee /etc/systemd/system/...`가 거부되고 해시 마커가 안 생겨 매 회차 재시도. 타이머·백업 자체는 정상(11-29 03:00 성공, 다음 12-06 03:00, 설치 유닛 = 현재 스크립트). 다른 타이머는 마커가 일치해 건너뛰었을 뿐 같은 제약.
- 변경: `deploy_check.sh` `ensure_scan_timers_current`가 재설치 전 `sudo -n -l`로 쓰기 권한을 확인하고, 없으면 스크립트 해시당 한 번만 수동 설치 안내(`.timer_<name>.manual`)를 남기고 넘어감. 권한이 있으면 기존 재설치 그대로. sudoers·설치 스크립트 불변.
- 검증: `test_deploy_check_contract.py` 등 31개 중 29 통과(실패 2건은 변경 전 기준선과 동일), 가짜 sudo로 2회 실행해 안내 1회·설치 미시도 확인.
- 미완료: master 병합 후 VM 자동 배포, 반복 실패 로그 중단 운영 확인.

## 2026-12-05 224일선·구름대+재무 후보 재무 확인 누락 수정
- 사용자 질문("검색기 포착현황 미집계·0건 직접 확인해"): Oracle 실측(조회만) 12-04 스캔·일봉(3,976종목) 정상, 0건 대부분은 폭락(KOSPI −5%)·시장 쉬기. 단 `longTermQuality` 선익시스템이 재무 확인 7일 만료(DISCLOSURE_STALE)로 공개 직전 제외됨.
- 원인: 21:00 `batch_scan.py` 재무 갱신 우선 목록이 `patternScan.maCloudBreakout`만 읽고 모양 검색기 `shapeSelection.*.longTermQuality` 후보는 넣지 않았다.
- 변경: `batch_scan.long_term_candidates()` 공통 함수로 두 출처(groups·extended·research)를 중복 없이 합쳐 우선 목록과 `--long-term-only`에 재사용. 판정식·7일 기한·DART 호출 간격 불변.
- 검증: `test_scanner_batch_efficiency.py`(신규 케이스)·`test_long_term_financial_filter.py`·`test_fundamentals_disclosure.py` 42개 통과.
- 미완료: master 병합 후 VM 자동 배포, 다음 21:00 배치에서 선익시스템 재확인·화면 복귀 운영 확인.

## 2026-12-05 마우스 효과 제거
- 사용자 지시: "마우스 효과 없애줘".
- 변경: `js/site-interactions.js`의 마우스 왼쪽 버튼 누름 꼬리(붉은 선) 효과(`initPointer`·`scrollbar` 및 호출)를 삭제했다. 캐러셀·`SiteInteractions.isExcluded` 공개 계약은 유지. `docs/UI_GUIDE.md` 문구 정리.
- 검증: `node --check js/site-interactions.js`, `node test/test_utf8_asset_guard.js`. 운영 화면 확인은 Pages 반영 후.
- 미완료: 없음.

## 2026-12-04 지수 차트에도 파동 리본·색 선택 적용
- 사용자 지적("지수 차트에는 반영이 안되어 있어"): PR #1428의 파동 리본(각도·기간대칭 하위)과 일목·볼린저 색 선택이 지수 차트 보조지표에 없었다.
- 변경(`js/stock-search.js` 지수 패널): 보조지표에 '파동 리본' 추가(`indexStudies.waveband`, 공통 `core.addWaveBand`), 일목·볼린저·파동 리본 상세(색 단추·하위 체크) 연결. 지수 구름은 회색 고정(0.15)에서 공통 색 선택(기본 하늘)으로, 경계선은 종목 차트처럼 투명.
- 검증: `test_index_study_parity.js`를 로컬 Chromium·로컬 차트 라이브러리로 돌린 사본(기존 '지수 구간별 추정 거래량' 문구 단언은 기준선에서도 실패해 제외)으로 6개 지수 파동 리본 포함 통과·화면 확인. UTF-8 가드 통과.
- 미완료: master 병합·Pages 배포는 사용자 승인 후.

## 2026-12-04 캘린더 일정 점을 휴장 이름 앞으로 이동
- 사용자 요청: 일정 점을 날짜 숫자 앞(PR #1425)이 아니라 휴장 이름(한·미 휴장/한국 휴장/미국 휴장) 글자 앞에 찍기.
- 변경: `js/stock-calendar.js` 일정이 있는 휴장일은 점을 `.sc-holiday-tag` 안 이름 앞에 넣고, 이름 없는 날은 기존 숫자 앞 위치 유지. `css/stock-calendar.css` 이름 줄 안 점(5px, 세로 가운데). `skin.html` 변경 없음.
- 검증: 휴장일(12/25·12/31)에 일정을 넣은 로컬 렌더(390px·1100px) 확인, `test_calendar_market_tabs.js`·`test_calendar_economic_results.js`·`test_weekend_calendar_rest.js`·UTF-8 가드 통과.
- 미완료: master 병합·Pages 배포는 사용자 승인 후.

## 2026-12-04 차트 보조지표 정리(파동 리본·색 선택·지지저항·매수 박스)
- 사용자 요청: 각도·기간대칭을 하위로 내리고 상위 이름, 일목균형표 3~4색·볼린저 밝은 3~4색 선택, DB 차트 지지만 있고 저항 없음·지지 의심, 매수 관찰 박스 안 나옴, 보조지표 계산 확인.
- 변경(`js/chart-core.js`): '각도·기간 대칭' → 상위 **파동 리본**, 보조지표 상세에 하위 [각도]·[기간대칭] 체크(브라우저 저장 `nine-chart-waveband-parts`, 리본 라벨·태그·범례가 따름). 진행 중 파동이 직전 봉 수를 넘으면 '286% 채움' 대신 'N배(진행 중)'. 공통 색 선택 `STUDY_PALETTES`(일목: 하늘(기존)·민트·보라·회색 / 볼린저: 노랑(기존)·하늘·분홍·연두, 저장 `nine-chart-study-colors`)와 상세 단추 `studyPaletteDetail`. 볼린저는 고른 색으로 그림.
- 변경(화면): `js/stock-search.js`·`js/foreign-flow.js` 팝오버 상세 연결(일목·볼린저·파동 리본), 구름 색은 공통 선택 사용(`js/pattern-scan.js`도 읽기만). `css/ui-system.css` 색 단추·하위 체크 스타일.
- 변경(`js/chart-sr.js`): ① 매물대 선을 띠 안 스윙 저점(지지)·고점(저항) 2개 이상이면 그 중앙값에 맞춤(띠·비중 불변). ② 현재가 위(아래)에 2년 매물대가 없으면 기존 터치 방식 고저점 → 1년 최고(최저)가로 그쪽을 채우고 라벨에 출처 표시. ③ `buyZone(bars, price, diag)`가 박스를 못 만든 이유를 남기고 범례에 표시. 데이터 갱신 경로에서 매수 박스만 켠 경우도 다시 그림.
- DB(012030, 키움 일봉 600봉 2024-06-19~2026-12-04): 이전 지지 2,132·1,805 / 저항 없음 → 지지 2,132·1,747 / 저항 2,640(10/28 고점)·2,795(1년 최고가). 2,132는 10/19 저점 2,110·11/06 저점 2,020 사이 매물 21% 띠라 유지. 매수 박스는 오늘이 1년 고점이라 설계상 없음(이유 표시). DB하이텍·DB손해보험은 박스 표시됨.
- 계산 검증: MA20·볼린저(모집단 표준편차)·일목 선행스팬·RSI(와일더) 값을 파이썬 독립 계산과 대조해 일치. 선행스팬은 26봉 뒤(당일 미포함)에 그려 HTS의 25봉 표시와 1봉 차이가 날 수 있음(변경 안 함).
- 검증: 신규 `test/test_study_options_sr_fallback.js`, `test_wave_band.js`, `test_chart_core.js`, UTF-8 가드 통과. `test_ui_ia.py`는 구름 색 단언 3건 갱신 후 기준선과 같은 27건 실패(기존). DB 실데이터 Playwright 렌더(구름 보라·볼린저 분홍, 팝오버 상세) 확인.
- 미완료: master 병합·Pages 배포는 사용자 승인 후. 지수 차트 구름(회색) 색 선택은 범위 밖.

## 2026-12-04 일반 크리스마스 겨울 풍경으로 변경
- 사용자 정정에 따라 버핏 초상·이름·생몰 기간·오마하의 현인·추모 문구를 랜딩에서 모두 제거했다. 왼쪽 전체를 트리·루돌프·눈 내리는 숲의 생성 이미지로 채운다.
- 기존 창 크기·크리스마스 팔레트·로그인/비회원 입장·모달 스택 보존. 사진 마스크와 초상 전용 반폭 제한을 해제했다.
- Node 구문 통과. Pages 배포 후 PC/모바일 사진·버튼 표시 확인 대상.

## 2026-12-04 로그인 랜딩 크리스마스 테마
- 사용자 요청으로 로그인 랜딩을 전나무색·버건디·샴페인 골드로 변경하고 산타 모자/머플러/전구 배경의 AI 생성 버핏 초상을 Pages 정적 자산으로 추가했다. 사진 흑백 효과는 이 테마에서 해제한다.
- 창 크기·추모 문구·생몰 기간·오마하의 현인·인증·비회원 진입·팝업 스택 격리를 유지한다. 로그인/비회원 팝업 색도 같은 팔레트로 조정한다. 움직이는 장식·새 외부 요청·타이머는 추가하지 않는다.
- 검증: Node 구문, UTF-8 손상 없음, 기존 클릭 이벤트 이후 코드 동일. master→Pages 배포 후 PC/모바일·사진 수신·로그인 모달 확인 대상.

## 2026-12-04 증시온도·검색기·캘린더 설명력 개선
- 사용자 지적: 괴리·시장 체력은 숫자만 있어 뜻을 모름, 체크포인트가 네이버 증권 수준의 기본 나열, 검색기 상태 라벨 뜻·후보 0건 사유 없음, 캘린더 일정 점 위치.
- 변경(`js/market-temp.js`·`css/market-temp.css`): 같은 `closeOverview` 응답으로 판정 문장을 붙인다. 괴리 카드는 읽는 법 + 시장별 판정(체감 일치·대형주 쏠림/주도·지수만 하락·중소형 강세 등, |격차| 0.5%p 기준). 시장 체력은 기간 뜻(5일=1주 등)·'10종목 중 약 N종목'·구간(80/60/40/20%)과 단기(5·20) 대 중장기(60·224) 국면 요약. 오늘 투자 체크포인트 앞에 사이트 자료 항목(국면·지수 대 보통 종목·주도주 조용한 눌림/옆배열 돌파 후보 수와 검색기 링크)과 해당 피할 점, 제목도 국면 기준. 값이 없으면 항목을 만들지 않음. 항목 최대 5개.
- 변경(검색기): `js/scanner-terminal.js` 목록 위 '상태 표시의 뜻' 접이식 설명(사전/장중별), 자동매매 검색기에 채택·스윙·우선순위 설명, 보유 기간 표기. `js/pattern-scan.js` 후보 0건 사유(KOSPI 60일선 쉬기·조건 충족 0건·업종 중복/만료·조용함 제외·다른 상태 수, 응답에 없는 값은 추정하지 않음). 검색 조건·판정·주문 경계 변경 없음.
- 변경(캘린더): `js/stock-calendar.js`·`css/stock-calendar.css` 일정 점을 숫자 앞(왼쪽, 숫자 세로 가운데)으로. 숫자 칸 기준 절대 위치라 숫자 정렬 불변.
- 캐시: market-temp·scanner-terminal `?v=20261204-explain`, stock-calendar.js `?v=20261204-dot`.
- 검증: `test_market_temp_checkpoint_rules.js`(해석·사이트 항목 시나리오 추가), checkpoint/front_page/card_summary/visual, UTF-8 가드, 캘린더 2종, 검색기 7종 통과. 합성 데이터로 PC 1280·모바일 390 렌더(가로 넘침 없음), 캘린더 점 위치 측정(숫자 top 불변).
- 미완료: 운영 데이터(로그인 필요)로 화면 확인은 배포 후. 배포는 사용자 확인 후 병합.


## 2026-12-04 13:10 KST 호가창 체결 흐름 키움 피드 결합 복구

- 목적: 장중 모든 종목 호가창 한 줄 판정이 `체결 흐름 미확인 · 동일 시장 실시간 수신 대기`로 고정되는 회귀 복구.
- 원인: 59ed639(12-04 02:02)의 `combinedFlow`가 체결 피드를 KIS `H0UNCNT0`로만 허용. 장중 주 피드인 키움 0B(`_AL` KRX+NXT 통합) 체결이 들어오면 공급자가 Kiwoom으로 바뀌어 항상 미확인.
- 변경: `js/order-book.js` 키움 체결의 흐름 범위를 통합(`Kiwoom/AL`)으로 고정해 틱별 거래소 값에 따른 초기화를 막고, `combinedFlow`가 `KIS/H0UNCNT0`·`Kiwoom/AL`을 함께 허용. 테스트에 키움 경우 추가.
- 검증: `node test/test_order_book_one_line.js`, `node test/test_utf8_asset_guard.js`. 운영 실화면 확인은 병합·Pages 반영 후.
- 미완료: 키움 `_AL` 등록 거절 시 접미사 없이(KRX 단독) 재등록되는 경우는 프런트에서 구분하지 못함.
