> **작업 에이전트 필독:** 먼저 [CLAUDE.md](../CLAUDE.md)를 읽고 상시 정책을 적용한다. 사용자의 추가 프롬프트는 필요하지 않다.

# 9Pay 문서 안내

[전체 Markdown 색인](DOCUMENT_INDEX.md) · [이력 보관 색인](history/README.md)


AI가 시작 토큰을 아끼면서 필요한 정보만 읽도록 문서를 목적별로 분리했다.

| 위치 | 용도 | 로딩 |
|---|---|---|
| `../AGENTS.md` | ChatGPT·Codex가 `CLAUDE.md`로 이동하는 진입점 | 에이전트 시작 시 |
| [CLAUDE.md](../CLAUDE.md) | 공통 정책과 주제별 세부 정책 링크 | 작업 시작 시 |
| [세부 정책 폴더](policies/) | 차트·검색기, 화면, 접근 권한, 보안, 시장 데이터·콘텐츠 | 변경하는 영역만 |
| [종목 검색 폴더](stock-search/README.md) | 검색 원칙·노트·검증 결론, 검색기 명세와 기법 연구 전체 | 종목 검색·검색기·기법 검증 시작 시 |
| `SERVICE_MAP.md` | 서비스·메뉴·공급자·DB·스케줄·주문 경계 상세 지도(규칙 원문은 자동매매 전용 문서) | 관련 구간만 |
| `../quant-autotrade/docs/TRADING_RULES.md` | 자동매매 **매매규칙 공식 기준**: 우선순위·매수·청산·자금·주문 게이트 | 자동매매 정책 확인 |
| `../quant-autotrade/docs/LIVE_OPERATIONS.md` | 실계좌 PC 설치/운영/승인 상태 및 코드·PC 불일치 | 설치·배포·안전 점검 |
| `../quant-autotrade/docs/STRATEGY_TESTS.md` | 단타·스윙·중장기 모의/회귀/성과 근거와 미검증 항목 | 전략 검증 |
| `../quant-autotrade/docs/CHANGELOG.md` | 자동매매 변경·승인·검증·적용 상태별 이력 | 정책 변경 시 |
| `../ARCHITECTURE.md` | 인프라, 호출 흐름, 배포 경로 | 구조·배포 작업 |
| `../API_REFERENCE.md` | goodbyestar.cloud API 명세 | API 작업 |
| `API_OPERATION_SPEC.md` | API 인증·WebSocket·운영·장애 대응 | 운영/배포 작업 |
| `SUPPLY_TRACE_CHART_2026-10-19.md` | 수급 흔적 차트: 3배 거래량·112/224/448 장기선·윗꼬리 후 회복 기준과 로컬 검증 | 차트 표시 |
| `MAJOR_WAVE_CONTEXT_2026-10-20.md` | 대파동 보조 설명 통합·확정/진행 구분·과거 당시/사후 재구성·27조합 검증 | 차트 대파동 |
| `CHART_REGIME_TRACES_2026-10-20.md` | 추세 상태 띠·1일1기호·줌 밀도·중요/상세 및 기존 일봉 재검증(중요 유형 채택0) | 차트 추세·흔적 UI |
| `stock-search/scanner/NINEPAY_INTEGRATED_CONFIRMATION.md` | 확정 전용 화면·Shadow 검증·주문 계약·성과 평가·운영 미적용/롤백 | 검색기/자동매매 통합 |
| `EARNINGS_CALENDAR_2026-10-28.md` | 실적 캘린더 S&P 500·공식 국내 IR·월 통합 검색·출처 제한·검증·배포/롤백 | 캘린더 작업 |
| `ACCESS_POLICY_2026-11-11.md` | 화면 접근 정책: 비로그인 4개 화면·관리자 전체·서버 REST/WS 제한·화면 ON/OFF·배포 순서 | 접근 제어·메뉴·로그인 작업 |
| `DISCUSSION_INTRO_EDITOR.md` | 대화방 관리자 인트로 모달·공용 문구 저장·API/검증 | 대화방 문구 편집 |
| `UI_GUIDE.md` | 맨 앞 "현재 규칙"(색·글꼴·간격·공통 부품·확인 항목) + 날짜별 결정 기록 | **디자인 작업 전 필독** |
| `policies/security.md` | 서버 API·화면·AI 기능과 AI 작업자 보안 규칙 | 입력·저장·외부 연동·AI 작업 |
| `DOMESTIC_VOLUME_POWER.md` | 국내 실시간 종목판 체결강도 순위 API·공유 캐시·PC/모바일 표시 | 체결강도 탭 |
| `../research_data/rising_base_2026-10-22/README.md` | 파인엠텍형 장기 바닥·상승 수렴 연구 검색기, 관찰 종목 누적 사례, 주말 오프라인 실행 | 주말 패턴 연구 |
| `stock-search/scanner/SCANNER_FIVE_GROUPS_2026-10-19.md` | 검색기 5개 통합·DART 연간/단독분기 관문·기존 이력 분리·검증 | 검색기 개편 |
| `stock-search/scanner/NINEPAY_SCANNER_AB_2026-10-19.md` | 기존 검색기 메뉴의 단타/스윙/중장기 분류, 장초반 70% A OR B·화면 계약·#761 충돌 검토(웹/VM 배포 완료) | 장중 검색기 UI·조건 |
| `INDUSTRY_CLASSIFICATION.md`, `SITE_SECTORS.md` | 사이트 공통 세부 사업분야·KRICS 원본 보존·15분 장중 흐름·분류별 종목수/예시 | 업종/섹터 표시 작업 |
| `MARKET_TEMP_METHOD.md` | 증시온도 방향 점수·위험도·원자료·이력 재계산 기준 | 증시온도 작업 |
| `MARKET_BRIEFING_AND_LIVE_2026-10-23.md` | 증시온도의 시장 브리핑(07:00 서버 확정)과 장중 실시간 레인 분리: 스케줄·저장·API·갱신 주기·검증 | 증시온도 브리핑·갱신 작업 |
| `MARKET_BRIEFING_POST_TEMPLATE.md` | 마켓 브리핑 글 본문 양식(제목 선·표/그래프 #FAF8F3·출처·작성기준), ChatGPT·Claude 공용 | 마켓 브리핑 글 작성 |
| `MARKET_BRIEFING_ARCHIVE.md` | 티스토리 마켓 브리핑 전체 검색: 종목·산업·주제·기준일 색인, 일일 생성, 원문 보존·폴백·검증 | 마켓 브리핑 아카이브 검색 작업 |
| `AI_MARKET_COMMENTS_2026-10-23.md` | 증시온도 AI 시장 코멘트 엔진: 사실 계산·Groq(GAS 경유) 생성·검증·저장·조회, 생성 주기·호출 상한·안전장치·운영 확인 | 증시온도 카드 코멘트·Groq 호출 작업 |
| `AUTO_WAVE_VALIDATION_2026-10-13.md` | 자동 파동(대·중·소) 검증 보고: 이전 엔진 문제·기준·수동 기준 대조·미래 비참조 시험·수익성 비교 | 차트 파동 작업 |
| `WAVE_FORECAST_VALIDATION_2026-10-14.md` | 제거된 다음 파동 예측 기능의 과거 검증 기록 | 과거 연구 확인 |
| `stock-search/studies/YEOKMAEGONGPA112_BACKTEST_2026-10-16.md` | 역매공파 112 조건(역배열·매집봉·안착·112근접) 일봉 백테스트: 손절 3.5%/목표 20%·구조 손절·MFE/MAE·시장 구간별(연구용, 실전 연결 없음) | 스윙 검색기 연구 |
| `REALTIME_ALERTS_2026-10-18.md` | 실계좌 엔진 매수·매도 텔레그램 알림 개선, 화면 WebSocket 점검, 거래량 급증 관찰 알림, 전 종목 실시간 감지 가능성(PC 미적용) | 텔레그램·실시간 |
| `stock-search/studies/INVERTED_HAMMER_EXIT_STUDY_2026-10-19.md` | 역배열 역망치 매집·224일선 위 세력 탈출·고점 무거래량 가설의 일봉 검증(2,618종목, 연구용) | 신호 연구 |
| `stock-search/studies/SECTOR_CYCLE_STUDY_2026-11-29.md` | 섹터(sectors-v3 35개) 상승 구간 375개: 저점→고점 중앙 38거래일, 고점→−10% 9일·하락 −17.5%, 외국인은 선행 매집 없이 저점과 동시 유입·고점 직후 이탈, 뉴스 보도량 시점(연구용) | 섹터 순환 연구 |
| `stock-search/studies/EDGE_FACTOR_STUDY_2026-11-13.md` | 상승 전 선행 특성(가격 19·수급 10피처, 2,286종목): 낮은 고유 변동성·낮은 상승일 거래량 비중 2개가 매년 재현, RSI·볼린저 조합·수급 단독은 재현 안 됨(연구용) | 신호·검색기 연구 |
| `stock-search/studies/SURGE_PRECURSOR_STUDY_2026-10-18.md` | 급등 직전 패턴·이상치 탐색(일봉 32피처, 변동성 통제·급락 대조): 선행 신호는 변동성 확대일 뿐 방향 없음(연구용) | 신호 연구 |
| `stock-search/studies/EXIT_STRATEGY_STUDY_2026-10-18.md` | 시가 중심 매수 종목의 매도 전략 A(현재 엔진)·B(시초 구조)·C(ATR) 비교 연구, 실제 장부 재현 검증(연구용, 엔진 변경 없음, 현행 A 유지 권고) | 자동매매 연구 |
| `../research_data/open_volume_2026-10-18/README.md` | 시초 거래량 돌파 연구의 공개 가능한 표본 목록·표집 틀·이벤트 표(비밀정보·원자료 없음, PR #750 교차 검증용) | 연구 데이터 |
| `stock-search/studies/OPEN_VOLUME_TPSL_COMPARE_2026-10-18.md` | 100% 돌파 익절 279건 vs 손절 466건의 진입 전·직후 특징 비교(진입 전 구분 신호 없음, 연구용) | 신호 연구 |
| `stock-search/studies/OPEN_VOLUME_ABSORPTION_STUDY_2026-10-18.md` | 시초 30분 거래량 돌파(전일의 30·50·100·150%)와 매물 흡수·분배 의심 신호의 후속 성과(1분봉, 층화 표본·가중치, 연구용, 도입 근거 없음) | 신호 연구 |
| `stock-search/studies/MA256_BACKTEST_2026-10-17.md` | 256 기법(5·20·60일선 골든크로스) 5년 일봉 백테스트: 손익비·비용 민감도·시장 구간별과 현재 흡사 종목(연구용, 실전 연결 없음) | 스윙 검색기 연구 |
| `stock-search/studies/ACCUMULATION_BAR_CONTEXT_2026-10-17.md` | 차트 매집봉 후보 표시의 기준·5년 일봉 맥락별 사후 성과(후속 확인·상승 뒤 털기?)와 화면 반영 | 차트 매집봉 작업 |
| `AI_COLLABORATION.md` | ChatGPT·Claude Code 공동 개발 협업 규약(Issue 논의·PR 검토·합의/미합의·실계좌 승인) | AI가 Issue/PR로 협업할 때 |
| `stock-search/scanner/SCANNER_CHANGELOG.md` | 검색기 현재 기준·과거 핵심 변경·전후 검증/배포 대장·다음 확인 항목 | 검색기 수정 전후 |
| `stock-search/scanner/SCANNER_HISTORY_INDEX.md` | 2026-07-11부터 복원한 검색기/전략검색/스캔 과거 원문·초기 커밋 색인 | 과거 변경 근거를 찾을 때만 |
| [WORK_HISTORY.md](WORK_HISTORY.md) | 최근 작업 이력 50건과 이전 기록 링크 | 관련 항목만 |
| `SCHEDULER_CONSOLIDATION_2026-10-20.md` | PC·VM·Actions·GAS 스케줄 통합 근거, 기준 성능, 원상복구 | 스케줄러 운영·점검 |
| [이력 보관 폴더](history/) | 이전 작업 기록 원문 | 날짜·제목·경로로 검색 |
| `GAS_AUTO_DEPLOY.md` | GAS 자동 배포(GitHub Actions+clasp) 설정·확인 절차 | GAS 배포 작업 |
| `MARKET_CHART_HISTORY.md` | 시장지표 5년 이력·VM 부하·용량·갱신 | 장기 차트 수정 |
| `COMMODITY_SOURCES.md` | 에너지·원자재 선물 KIS 권한 실측·출처·월물·스테일 정책 | 원자재 소스 수정 |
| `HOUR_DIRECTION_VALIDATION.md` | 1시간 v6 전진 평가 정책·불변 보존·통계·부하·복구 | 방향 성과 검증 |
| `COMPANY_PROFILES.md` | 종목분석 회사 소개 정적 자료·수집/갱신·누락 처리 | 회사 소개 수정 |
| `SITE_INTERACTIONS.md` | 공통 누름 포인터·차트 제외·브리핑/휴장 뉴스 캐러셀·독립 페이지 적용 | 전역 입력 효과 수정 |
| `FX_KOREAEXIM.md` | 시장지표 환율 탭: 수출입은행 일별 고시환율 수집·저장·API·화면, 키 등록, 단위·한도·재시도 | 환율 탭 수정 |
| `DCF.md` | FCFF DCF·정적 DART 수집·자동/수동 입력·실자료/VM 영향 | DCF 수정 |
| `SOURCE_CODE_SPEC.md` | 파일별 역할·함수·코드 품질 점검(속도/오류/보안) | 전체 구조 파악·리팩터링 전 |
| `ARCHITECTURE_SPEC.md` | 컴포넌트 간 호출·인증·캐싱·동시성 상세 | 인프라 심화 작업 |
| `DB_SPEC.md` | SQLite 2종 + 파일 기반 데이터 스키마 정의 | DB/캐시 구조 작업 |
| `SKIN_HTML_PENDING.md` | 고정 스킨의 과거 미반영 기록(신규 항목 추가 중단) | 과거 경위 확인; 현재 정책은 CLAUDE.md |
| `HANDOFF_*.md` | 세션 인수인계서(날짜별). 최신 것부터 본다 | 작업을 이어받을 때 |
| `../.claude/rules/` | 경로별 세부 규칙 | 관련 파일 작업 시 |
| `../.claude/skills/` | 반복 작업 절차 | Skill 호출 시 |

## 유지 원칙

- 공통 규칙은 `CLAUDE.md`에 둔다. 주제별 세부 정책은 해당 문서에서 갱신하고 `AGENTS.md`에는 진입 경로만 둔다.
- 반복 절차는 `.claude/skills/`에 둔다.
- 특정 경로의 규칙은 `.claude/rules/`에 둔다.
- 중요한 작업내역은 `WORK_HISTORY.md`, 세부 변경은 Git 커밋에 둔다.
- 이력 문서는 통독하지 않는다(`CLAUDE.md`의 "문서 읽기 비용 규칙"). 항목이 50건을 넘으면
  오래된 쪽을 `history/`로 옮긴다 - 내용은 지우지 않는다.
- 긴 문서를 자동 import하지 않고 필요한 경우에만 읽는다.
- 문서와 실제 코드가 다르면 코드를 기준으로 문서를 갱신한다.

- 자동매매 프로젝트의 문서 공식 위치: [`quant-autotrade/README.md`](../quant-autotrade/README.md) → [매매규칙](../quant-autotrade/docs/TRADING_RULES.md) · [운영](../quant-autotrade/docs/LIVE_OPERATIONS.md) · [검증](../quant-autotrade/docs/STRATEGY_TESTS.md) · [변경 이력](../quant-autotrade/docs/CHANGELOG.md). 과거 원문은 [전용 보존본](../quant-autotrade/docs/NINEPAY_LIVE_TRADING_HISTORY.md)에서 확인한다.
