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
| 화면·스킨 | [화면 세부 정책](docs/policies/frontend.md), [UI 가이드](docs/UI_GUIDE.md) |
| 로그인·공개 화면·API 권한 | [접근 세부 정책](docs/policies/access.md), [접근 정책 명세](docs/ACCESS_POLICY_2026-11-11.md) |
| 뉴스·브리핑·실적·수급·선물 | [시장 데이터·콘텐츠 세부 정책](docs/policies/market-content.md) |
| 실계좌·VM·자동매매 | [운영·주문 경계](docs/policies/operations-and-orders.md) |
| 배포·이력·검색기 기록·UTF-8 | [배포·기록](docs/policies/deploy-and-records.md) |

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

## 핵심 규칙 요약 (세부는 링크 문서)

- **지표 해석:** 숫자보다 차트의 모양·흐름을 우선하고 고정 임계값으로 모양을 강제하지 않는다. 기존 계산·실계좌·주문 경계를 임의 변경하지 않는다. → [세부](docs/policies/deploy-and-records.md)
- **접근 권한:** Google 인증+서버 판정. 익명·일반·관리자의 화면/데이터 접근을 따로 검증한다. → [접근 세부 정책](docs/policies/access.md)
- **운영·주문:** 실계좌 실행·재시작·주문·활성화·정책은 구체적 사용자 승인 없이 바꾸지 않는다(사용자가 직접 지시하면 장중에도 즉시 실행). 에이전트가 스스로 거래중 VM 재시작 금지. 인버스·레버리지·현금성 ETF 신규 주문 제외 유지. 연구/모의는 실계좌 승인이 아니다. → [운영·주문 경계](docs/policies/operations-and-orders.md)
- **배포·기록:** master→Pages/VM 자동 배포, 작업 브랜치 push는 배포 아님. `skin.html`은 고정본(화면은 js/css 런타임으로). 모든 수정은 같은 커밋에 `docs/WORK_HISTORY.md` 상단 기록, 검색기는 `docs/SCANNER_CHANGELOG.md`도 갱신. → [배포·기록](docs/policies/deploy-and-records.md)
- **UTF-8:** 한글 파일은 UTF-8 원문 보존, 배포 전 U+FFFD 검사(`node test/test_utf8_asset_guard.js`). → 같은 문서

## 작업별 원본

| 범위 | 먼저 확인할 원본 |
|---|---|
| 구조·호출 | `ARCHITECTURE.md`, `docs/ARCHITECTURE_SPEC.md` |
| API·운영·배포 | `API_REFERENCE.md`, `docs/API_OPERATION_SPEC.md`, `scripts/cloud-vm/deploy_check.sh` |
| 백엔드·DB | `docs/SOURCE_CODE_SPEC.md`, `docs/DB_SPEC.md`, `scripts/cloud-vm/db_schema.py` |
| UI·스킨 | `docs/UI_GUIDE.md`, `docs/SKIN_HTML_PENDING.md`, `skin.html` |
| GAS | `docs/GAS_AUTO_DEPLOY.md`, `gas/ticker-proxy.gs` |
| 스케줄 | `docs/SCHEDULER_CONSOLIDATION_2026-10-20.md`, `quant-autotrade/docs/SCHEDULER.md` |
| 자동매매 정책·PC 운영·검증·이력 | `quant-autotrade/docs/TRADING_RULES.md`, `quant-autotrade/docs/LIVE_OPERATIONS.md`, `quant-autotrade/docs/STRATEGY_TESTS.md`, `quant-autotrade/docs/CHANGELOG.md` |
| 피드·과거 거래 기록 | `docs/NINEPAY_FEED_INCIDENT_2026-10-20.md`, `quant-autotrade/docs/NINEPAY_LIVE_TRADING_HISTORY.md` |
