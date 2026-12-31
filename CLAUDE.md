> **상시 적용 규칙:** 이 문서를 읽은 에이전트는 사용자의 별도 요청·프롬프트·재확인 없이 아래 정책을 모든 작업의 기본으로 적용한다. 기존 공통 모듈·호출부 확인 → 재사용 → 필요한 공통 확장 순서로 작업하며 동일 기능의 중복 구현을 금지한다.

# 9Pay 공통 개발 정책

한국 주식시장 데이터 수집·분석·시각화 서비스. 기본·배포 브랜치는 `master`다.
운영 사이트 https://ghlee.tistory.com · VM API https://goodbyestar.cloud

## 시작 순서

1. 이 문서의 공통 규칙을 먼저 적용한다. [문서 안내](docs/README.md)에서 작업에 필요한 명세와 관련 인계 문서를 찾는다.
2. 아래 세부 정책 중 변경하는 영역만 읽는다. 정책의 세부 조항은 연결된 문서에서도 적용된다.
3. [작업 이력](docs/WORK_HISTORY.md)은 최근 관련 항목만 확인한다. 문서·Git 기록과 실제 운영 응답을 대조하고, 시각은 KST로 기록한다.

| 작업 영역 | 세부 정책 |
|---|---|
| 차트·검색기 | [추세선·눌림목·후보 선정](docs/policies/chart-and-scanner.md) |
| 종목 검색 원칙·노트·기법 검증 | [종목 검색 문서 안내](docs/stock-search/README.md) |
| 화면·스킨 | **디자인 작업 전 필독:** [UI 가이드 "현재 규칙"](docs/UI_GUIDE.md), [화면 세부 정책](docs/policies/frontend.md) |
| 외부 입력·저장 API·AI 연동 | [보안 세부 정책](docs/policies/security.md) |
| 로그인·공개 화면·API 권한 | [접근 세부 정책](docs/policies/access.md), [접근 정책 명세](docs/ACCESS_POLICY_2026-11-11.md) |
| 뉴스·브리핑·실적·수급·선물 | [시장 데이터·콘텐츠 세부 정책](docs/policies/market-content.md) |

## 문서 읽기 비용 규칙

- 공통 지침은 이 문서에 둔다. 화면별 구현 조건과 후속 조정은 해당 세부 정책이나 기존 명세에서 갱신한다.
- 과거 기록은 [보관 폴더](docs/history/)에서 제목·날짜·관련 경로로 검색한다. 이력·명세·보관본은 필요한 구간만 읽는다.
- 경로별 규칙은 [.claude/rules](.claude/rules/), 반복 작업 절차는 [.claude/skills](.claude/skills/)를 확인한다.

## 수정 원칙

- 기존 기능·직접 URL·DOM/전역 객체 계약·저장 데이터·캐시를 임의 삭제하지 않는다.
- 수정 전 호출 관계와 배포 경로를 확인한다. 요청 범위 밖 변경을 섞지 않는다.
- **같은 기능은 공통 모듈을 재사용한다.** 차트는 `js/chart-core.js`와 그 모듈
  (`chart-data`, `chart-drawing`, `chart-wave-overlay`, `chart-sr` 등), 호가는 `js/order-book.js`를 재사용한다.
  표는 `js/indicator-board.js`, 입력 효과/캐러셀은 `js/site-interactions.js`를 먼저 확인한다.
- 공통 진입점 `js/skin-shell.js`의 `NineHttp.json`(전송)·`NineAPI`(정식 경로/공통 계약/fallback)·
  `NineUI`(포맷/로딩)를 재사용한다. 화면별 transport를 새로 만들지 않고 특수 단위·표시는 호출부가 소유한다.
- VM 공통 기능은 `scripts/cloud-vm/`의 `scheduled_job.py`(실행 계약), `snapshot_io.py`(원자 JSON 저장),
  `scan_inputs.py`(일봉/확정 수급 검증·재사용), `market_calendar.py`(휴장 판정)를 먼저 확인한다.
- 새 공통 모듈이 불가피하면 기존 모듈로 해결할 수 없는 차이와 이유를 명시한다. 공통 모듈을 복사해
  별도 버전을 만들지 않고 기존 호출부의 로드 순서·응답 계약·단위·기준일을 함께 검증한다.
- VM/GAS API를 같은 것으로 가정해 바꾸지 않는다. 공급자·시장(KRX/NXT/UN)·페이로드·거래일·
  단위를 확인한다. 지연/결측/실패를 오늘 정상값이나 0으로 바꾸지 않는다.
  종목분석 신용융자는 상세·시계열·반대매매 감지에 유효 행을 공통 적용하고 상세에 잔고 기준일과 미집계일을 표시한다.
- 화면 작업은 폰트 스타일·네모 박스 간 간격·정렬·단어 잘림 금지를 직접 보고 맞춘다(2026-12-19 사용자 지시, [화면 공통 점검](docs/policies/frontend.md)).
- **`!important`는 되도록 쓰지 않는다. 전역 디자인(공통 토큰·공통 스킨 규칙)에만 쓴다**(2026-12-19 사용자 지시). 개별 화면은 선택자 구체성·순서·`@layer` 위치로 해결하고, 덮어써지면 전역 디자인 쪽 규칙을 고친다. 상세는 [화면 세부 정책](docs/policies/frontend.md).
- 키·토큰·계좌·IP·`.env`·DB·원시 로그는 Git/문서/공개 응답에 올리지 않는다.
- KRX 내부 크롤링 신규 경로 금지. KIND 시장조치 공시는 승인된 예외다(`docs/MARKET_HALT_KIND.md`).
- 데이터 파일은 `window.XXX = {...}` 형태의 `.js`다.

## 지표 해석·개선 원칙 (사용자 지침, 2026-11-05)

- 모든 지표는 숫자보다 차트의 모양·흐름·앞뒤 맥락을 우선한다. 상승·조정·횡보의 연결, 고점·저점 구조, 기울기·기간·봉 크기·거래량 변화로 사람이 자연스럽게 인식하는 형태를 먼저 설명·모델링하고, 수치는 이를 확인하는 보조 근거로 쓴다.
- 특정 봉 수·되돌림 비율 등 고정 임계값만으로 모양을 강제하거나 정상적인 패턴을 배제하지 않는다. 눌림목도 고점 후 N봉이 아닌 상승 후 조정의 형태로 해석한다. 수치 기준은 변동성·규모·상황에 맞춰 검증하고, 형성 중·반등 시도·재상승과 사후 확정을 구분한다.
- 이는 향후 해석·설계의 우선 원칙이며 기존 계산·실계좌·주문 경계를 임의 변경하는 승인이 아니다.

## 종목 검색 내용 자동 저장 (사용자 지침, 2026-12-28)

- 대화에서 아래 내용이 나오면 사용자가 저장하라고 하지 않아도 그 작업을 마치기 전에 `docs/stock-search/`에 기록한다.
  - 사용자가 알려 준 매매 자리·차트 모양·종목 예시 → `NOTES.md`
  - 사용자가 정하거나 고친 검색·검증·매도 기준 → `PRINCIPLES.md`(기존 항목과 다르면 새 기준으로 고치고 날짜를 적는다)
  - 끝난 기법 검증의 결론 → `RESULTS.md`, 긴 보고서는 `studies/`에 만들고 `README.md` 목록에 추가
- 기록 전에 같은 항목이 있는지 찾아 있으면 갱신한다. 날짜·조건·표본·결과·미확정 여부를 짧게 적고, 확인하지 않은 내용은 미확인으로 쓴다.
- 검색기를 삭제·통합하면 이유와 되살리는 기준을 `docs/stock-search/scanner/REMOVED_SCANNERS.md`에 적는다. 사용자가 검색기나 기법을 말하면 이 문서와 `RESULTS.md`를 먼저 찾아, 있으면 언제 어떤 이유로 삭제했는지부터 답한다(2026-12-31 사용자 지시).
- 단순 질문, 시세 조회, 진행 중인 계산, Claude의 추측은 저장하지 않는다. 사용자가 "저장하지 마"라고 한 내용도 제외한다.
- 저장소는 공개다. 계좌·보유 종목·매매 금액·개인 정보는 적지 않는다.
- 최신 `origin/master`에서 딴 별도 작업 폴더(worktree)에서 이 문서들만 고쳐 PR로 병합한다. 다른 미완료 수정은 섞지 않는다. 노트·결론 추가만으로는 `docs/WORK_HISTORY.md`에 적지 않는다.
- 답변 끝에 무엇을 어느 파일에 저장했는지 한 줄로 알린다. 이 규칙은 검색기 코드·주문 규칙을 바꾸는 승인이 아니다.

## 접근 권한

- 사이트 계정은 Google 인증과 서버 판정을 사용한다. `NineAccess`·`/access-policy`의 화면 등급과 서버 API 접근 상한을 함께 지킨다.
- 익명·일반회원·관리자의 화면 접근과 데이터 접근을 따로 검증한다. 권한 예외, 공개 범위 및 관리자 기능을 수정하기 전 [접근 세부 정책](docs/policies/access.md)을 확인한다.

## 운영·주문 경계

- 하락장 신규 매수 제어(2026-11-18): 기존 `/futures` KOSPI/KOSDAQ 당일 등락률로 신규 매수만 차단하고 기존 청산·`HOLD_BUY`·`MANUAL_STOP`을 보존한다. `js/auto-trader.js`는 **VM 에이전트가 실제 보고한** `flags.marketBuyGate`만 표시한다. 비공개 `autotrader-private` PR #2는 기본 OFF/실계좌 승인 대기이므로 별도 구체적 승인 전 병합·VM 자동배포·환경변수 활성·재시작 금지. 세부 기준은 `quant-autotrade/docs/TRADING_RULES.md`.

- 구성(2026-10-30 인계 기준): 사이트 백엔드 `goodbyestar.cloud`는 Oracle A1, 자동매매 runner·봇·연구는 별도 Google VM(`instance-20260712-153038`, 자동매매 전용, PC 작업은 삭제됨)이다. 아래 VM 제한은 사이트 백엔드 기준이며, 구성이 다르게 적힌 문서는 `docs/HANDOFF_2026-10-30.md`가 우선한다.
- 백엔드 VM(Oracle A1) 실측 메모리 23GB·가용 22GB(2026-11-19). 그래도 전종목 데이터는 종목별로 읽고, 새 상시 프로세스/수집 주체를 늘리지 않는다. 연구 일회성 실행은 장외·nice로 한다.
- 공급자 호출 간격·예산을 유지한다. 일봉과 수급의 최신성·누락·실패를 독립적으로 기록한다.
- 거래중 VM 재시작은 피드 단절 위험이 있으므로 **에이전트가 스스로** 하지 않는다. 장외에도 배포 전 상태·회복을 확인한다.
- **사용자가 직접 지시·승인하면 장중이어도 즉시 실행한다(2026-11-20 사용자 지시 "내가 시킬때는 장에 문제 없어 그냥 해").** 장 마감·20:00 보호 시간까지 미루자고 되묻지 않는다. 지시 범위(병합·재시작·배포 대상)만 실행하고, 실행 뒤 상태·로그를 확인해 보고한다. 지시에 없는 다른 대기 변경을 끼워 넣지 않는다.
- 실계좌 실행·재시작·주문·활성화·정책은 구체적인 사용자 승인 없이는 바꾸지 않는다.
- 자동매매 Google VM은 08:55 예약·14:00 KST 절대 주문 종료를 사용한다. 웹 [중지]는 공유 `MANUAL_STOP`으로 Runner와 봇 주문을 함께 차단하며 사용자 [시작] 전까지 날짜가 바뀌어도 해제하지 않는다. `HOLD_BUY`는 당일 신규 매수 보류만 담당한다. 직접 주문 경로는 공통 `order_guard.py` 시간·수동중지·직렬 잠금과 기존 계좌 승인·불확실 장부 검증을 모두 통과해야 한다. `control/autotrader-control.sudoers` 설치는 Git 배포와 별개로 VM에서 검증한다.
- 인버스·레버리지 및 CD/KOFR/SOFR/MMF/머니마켓/단기채 등 현금성·금리형 신규 주문 제외를
  유지한다. 일반 ETF 전체 제외가 아니다. 피드 큐 누락값을 초기화해 신규 매수를 재개하지 않는다.
- 연구/모의 결과는 실계좌 승인으로 해석하지 않는다. `quant-autotrade/`의 별도 운영 경계를 준수한다.
- 자동매매 운영센터 `/page/auto-trader`의 매매 판단 로그는 기존 `/autotrader/status`의 `activity`만 읽는다. private 에이전트의 `live_orders.db.intents.note`는 허용된 검색기·가격/순위/손절 지표만 추출해 `decision`으로, `skips`와 별도 봇 주문은 이유·횟수만 비식별화해 전달한다. Oracle `autotrader_control.py`가 2차 허용 목록으로 재검증한다. 계좌·주문번호·원문 비고·체결 확정은 전송·추정하지 않는다. 화면은 매매 판단 로그·주문 내역을 각각 기본 KST 오늘의 하루치만 표시하고 날짜 선택으로 다른 날을 조회한다. 각 날짜 옆 CSV는 해당 날짜만 내보내며 판단 CSV에는 별도 봇·미진입 사유도 포함한다. 조회는 기존 수신 범위 안에서만 가능하다. 판단 카드의 왼쪽 굵은 색 강조선은 사용하지 않는다. 후보 근거는 원본 스캔 날짜를 맞추고, 텔레그램 추천 목록은 표시된 스캔일의 후보이며 주문 보장이 아님을 명시한다. 이는 주문·체결·설정 변경이 아니다. private 에이전트 PR #1은 사용자 장외 배포 승인 후 2026-11-14 KST 병합·Google VM 자동 pull 및 운영 화면 수신 검증을 완료했다. 이후 변경도 실계좌 실행·재시작·주문 경계의 구체적 승인을 따른다.
- 자동매매 화면의 종목 배분 미리보기는 제거됐다(계좌 최대치 매매, 계좌별 배분은 추후). 갱신·스케줄 상태 패널도 제거(VM `/health/schedules`는 유지). 보유 종목 [매도]·PENDING [기록 삭제]는 서버 명령 `sell`/`position-drop` + 에이전트 capability(`manual-sell-v1`/`position-drop-v1`) 게이트이며 에이전트 구현 전에는 비활성이다. 실주문 변경은 항상 별도 승인.

## 작업별 원본

| 범위 | 먼저 확인할 원본 |
|---|---|
| 구조·호출 | `ARCHITECTURE.md`, `docs/ARCHITECTURE_SPEC.md` |
| API·운영·배포 | `API_REFERENCE.md`, `docs/API_OPERATION_SPEC.md`, `scripts/cloud-vm/deploy_check.sh` |
| 백엔드·DB | `docs/SOURCE_CODE_SPEC.md`, `docs/DB_SPEC.md`, `scripts/cloud-vm/db_schema.py` |
| UI·스킨 | `docs/UI_GUIDE.md`, `docs/SKIN_HTML_PENDING.md`, `skin.html` |
| GAS 이전 코드(`/gas`) | `scripts/cloud-vm/legacy_gas.py`, `gas/ticker-proxy.gs` |
| 스케줄 | `docs/SCHEDULER_CONSOLIDATION_2026-10-20.md`, `quant-autotrade/docs/SCHEDULER.md` |
| 자동매매 정책·PC 운영·검증·이력 | `quant-autotrade/docs/TRADING_RULES.md`, `quant-autotrade/docs/LIVE_OPERATIONS.md`, `quant-autotrade/docs/STRATEGY_TESTS.md`, `quant-autotrade/docs/CHANGELOG.md` |
| 피드·과거 거래 기록 | `docs/NINEPAY_FEED_INCIDENT_2026-10-20.md`, `quant-autotrade/docs/NINEPAY_LIVE_TRADING_HISTORY.md` |
| 서버 접속·연구 규칙 | `docs/ops/RESEARCH_SERVER.md` |
| 개인용 MCP 서버 | `docs/ops/PERSONAL_MCP.md` |
| 블로그·티스토리 작업·승인 예외 | `docs/ops/BLOG_DESIGN_UI.md`, `.claude/skills/` |

## 배포·기록

- `js/css/data/style.css`는 master → Pages, `scripts/cloud-vm`은 master → VM 자동 배포다.
  종목 스토리 정적 자료(`data/stock-stories.js`, `data/stories/`)는 VM 코드·재스캔 감시에서 제외한다.
  종목 스토리 수집·생성은 **Oracle 서버의 기존 비공개 키**로만 수행한다. GitHub Actions·Secrets·로그·커밋에 키움 인증정보를 전달하거나 복제하지 않는다.
  격주 일요일 10:00 KST 갱신은 Oracle 서버 Claude Code가 설치·검증하는 systemd 타이머가 소유하며, GitHub에는 검증된 공개 카드 JS만 배포한다. 구체적 설치·검증 절차는 `docs/ORACLE_STOCK_STORY_REFRESH.md`를 따른다.
  `gas/ticker-proxy.gs`도 Oracle 서버가 `/gas`로 실행하므로 master → VM 자동 배포다(GAS·clasp 배포는 2026-12-30 제거). 작업 브랜치 push는 운영 배포가 아니다.
- **`skin.html`은 오래 갱신되지 않은 고정본이다(2026-11-19 사용자 확인·운영 HTML 실측: 에셋 `?v=`가 2026-10-25 상태 그대로).**
  사용자는 더 이상 스킨 HTML을 수동 반영하지 않으므로 `skin.html` 수정은 운영에 닿지 않는다. 로고 문구·헤더·로그인 위치 등
  화면 변경은 `js/`(skin-menu·skin-shell·access-landing 등)·`css/`·`style.css`의 런타임 처리로 직접 구현해 master→Pages로 배포한다.
  "HTML로 해결할 문제에 런타임 우회 금지" 규칙(2026-09-05)은 폐기됐다. 마크업이 바뀌면 `skin.html`도 참고용으로 같이 맞추되
  반영 완료로 보고하지 않는다. `docs/SKIN_HTML_PENDING.md`는 과거 기록이며 신규 항목을 쌓지 않는다.
- `?v=`만 바꾼 수정은 스킨 수동 반영의 전제가 아니다. Pages는 기존 URL도 약 10분 안에 갱신한다.
- 관련 검증과 PC/모바일·장외/결측·재연결을 확인한다. 전체 테스트 기준선과 이번 검증을 구분한다.
- 모든 수정은 코드와 같은 커밋 범위에 `docs/WORK_HISTORY.md` 상단으로 날짜·목적·변경·검증·배포·미완료를 짧게 기록한다. 사소한 문구/스타일은 같은 목적 항목에 한 줄 누적할 수 있다. 최종 보고는 파일·측정치·검증·배포·미완료를 구분한다.
- 검색기 수정은 `docs/stock-search/scanner/SCANNER_CHANGELOG.md`에 ID·이유·이전→이후·정책/추적 버전·원본/커밋·동일 입력 전후 비교·오탐/누락·배포/운영 상태·남은 검증을 같은 커밋으로 갱신한다(2026-11-13 사용자 지시). 과거 근거는 `docs/stock-search/scanner/SCANNER_HISTORY_INDEX.md`로 찾고 임계값/판정식은 원본 명세에만 둔다. 코드 반영·로컬 검증·배포·운영 확인·성과 관측을 구분하며, 미측정은 미측정으로 기록한다. 과거/연구 성과를 새 버전 통계나 실체결로 합치지 않는다.
- 작업 이력에는 제목 형식과 무관하게 최근 50건까지 유지한다. 오래된 기록은 날짜 범위별로 `docs/history/`에 원문을 옮기고 보관 링크를 남긴다.
  명세도 관련 구간만 읽으며, 공통 정책·현재 구조·과거 이력을 서로 복제하지 않는다.

## UTF-8 원문 보존 (2026-11-17)

- 한글 포함 파일은 GitHub content API의 UTF-8 원문을 보존해 수정·전송한다. 셸 stdout의 시스템 문자셋으로 파일 원문을 왕복하지 않는다. 로컬 왕복이 필요하면 읽기·쓰기·출력의 UTF-8을 명시하고 전후 텍스트/해시를 대조한다.
- 배포 전 변경 파일의 U+FFFD 손상문자와 주요 한국어 표시문을 검사한다. `node test/test_utf8_asset_guard.js`는 홈/선물 관련5개 파일의 손상 및 표시문 누락을 검사한다. JS 구문 통과만으로 한글 인코딩 정상이라고 판단하지 않는다.
