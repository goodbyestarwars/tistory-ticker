# 종목 검색 문서 안내

주식 검색·검색기·매매 기법 검증 문서는 모두 이 폴더에 둔다(2026-12-28 통합). 새 문서도 여기에 만들고 이 목록에 한 줄을 더한다.

대화에서 나온 자리·기준·검증 결론은 [공통 개발 정책](../../CLAUDE.md)의 "종목 검색 내용 자동 저장" 규칙에 따라 자동으로 기록한다.

## 먼저 볼 것

| 하려는 일 | 문서 |
|---|---|
| 기준 확인, 새 기법 검증 | [원칙과 검증 기준](PRINCIPLES.md) |
| 봐 둔 자리·원칙 기록 | [종목검색 노트](NOTES.md) |
| 이미 해 본 검증인지 확인 | [검증 결론 모음](RESULTS.md) |
| 삭제한 검색기를 다시 거론할 때 | [삭제·통합한 검색기와 이유](scanner/REMOVED_SCANNERS.md) |
| 검색기 코드 수정 | [차트·검색기 세부 정책](../policies/chart-and-scanner.md), [변경·검증 대장](scanner/SCANNER_CHANGELOG.md) |
| 검색기 선정 조건 | [검색기 5개 통합 명세](scanner/SCANNER_FIVE_GROUPS_2026-10-19.md) 맨 아래 최신 절 |
| 자동매매 매수·매도 규칙 | [매매 규칙](../../quant-autotrade/docs/TRADING_RULES.md) |

차트 표시(파동·추세 띠·수급 흔적) 문서와 자동매매 운영 문서는 원래 자리에 둔다.

옛 경로는 `docs/파일이름.md`였다. 파일 이름은 바꾸지 않았으므로 코드 주석이나 과거 기록에서 옛 경로를 보면 아래에서 같은 이름을 찾는다.

## 검색기 명세·변경 기록

- [첫 눌림 재돌파](scanner/FIRST_PULLBACK_BREAKOUT.md)
- [하락장 판정: 60일선 → 매수 당일 지수 등락 (market-day-v1, 2026-12-10)](scanner/MARKET_DAY_GATE_2026-12-10.md)
- [9Pay 확정 신호·Shadow 검증 통합 (2026-10-28)](scanner/NINEPAY_INTEGRATED_CONFIRMATION.md)
- [9Pay 장중 A/B 검색기 · 메뉴 및 데이터 계약](scanner/NINEPAY_SCANNER_AB_2026-10-19.md)
- [검색기 변경·검증 대장](scanner/SCANNER_CHANGELOG.md)
- [검색·관찰 스캔 효율화 (2026-10-20)](scanner/SCANNER_EFFICIENCY_2026-10-20.md)
- [검색기 5개 통합 · DART 재무 필터 (2026-10-19)](scanner/SCANNER_FIVE_GROUPS_2026-10-19.md)
- [검색기 과거 변경 기록 색인](scanner/SCANNER_HISTORY_INDEX.md)
- [검색기 종목 아래 상세 차트 · 2026-10-28](scanner/SCANNER_INLINE_CHART.md)
- [검색기 메뉴 성적표 (2026-11-20 KST)](scanner/SCANNER_MENU_SCORECARD_2026-11-20.md)
- [검색기 모니터링과 다시 쓰는 기준 (2026-11-20 KST)](scanner/SCANNER_MONITORING_2026-11-20.md)
- [9Pay 검색기 공개 상태 통합 · 2026-10-28](scanner/SCANNER_PUBLIC_STATUS_2026-10-28.md)
- [검색기 터미널 개편 (2026-11-27)](scanner/SCANNER_TERMINAL_2026-11-27.md)
- [지지 방어·거래량 재폭발·전일 고가 돌파 단타 — 장중 그림자 기록 (2026-11-26)](scanner/SUPPORT_BREAKOUT_SHADOW_2026-11-26.md)

## 매매 기법 연구 원문

연구 기록이며 운영 채택이나 실거래 성과를 뜻하지 않는다.

- [매집봉 표시의 기준과 맥락 구분 (2026-10-17)](studies/ACCUMULATION_BAR_CONTEXT_2026-10-17.md)
- [고점 막힘 + 저점 상승 모양의 윗선 매도 검증 (2026-12-27, 연구)](studies/ASCENDING_BOX_STUDY_2026-12-27.md)
- [바닥 지표 전수 비교 (2026-12-26)](studies/BOTTOM_INDICATOR_STUDY_2026-12-26.md)
- [거래량 폭발 → 조용한 쉼 → 재돌파(B형) 검증 (2026-12-11 KST)](studies/BREAKOUT_REST_STUDY_2026-12-11.md)
- [종가배팅 검색식 "좋은 조건만 뽑기" 구간 분할 검증 v2 (2026-11-27)](studies/CLOSING_BET_COMBO_STUDY_2026-11-27.md)
- [「누구나 따라할 수 있는 종가배팅&스윙 검색식」 일봉 검증 사전 판정 기준 (2026-11-27)](studies/CLOSING_BET_FORMULA_STUDY_2026-11-27.md)
- [1차 조건검색 포착 뒤 2차 매수 단타 검증 (2026-12-27)](studies/CONDITION_STAGE2_STUDY_2026-12-27.md)
- [단타 매수·매도 타이밍 전수 비교 (2026-12-26)](studies/DAYTRADE_TIMING_STUDY_2026-12-26.md)
- [상승 전 선행 특성 연구 — 가격 지표 vs 수급, "숫자 1~2개" (2026-11-13)](studies/EDGE_FACTOR_STUDY_2026-11-13.md)
- [사전 스캔 후보 장중 진입 타이밍 검증 (2026-12-09)](studies/ENTRY_TIMING_STUDY_2026-12-09.md)
- [시가 중심 매도 전략 재검증 — A(현재 엔진)·B(시초 가격 구조)·C(ATR) (2026-10-18)](studies/EXIT_STRATEGY_STUDY_2026-10-18.md)
- [차트 흐름 규칙의 손익비 검증 (2026-12-27, 연구)](studies/FLOW_PAYOFF_STUDY_2026-12-27.md)
- [역망치 매집 · 224일선 위 세력 탈출 · 고점 무거래량 일봉 검증 (2026-10-19, 연구용, 도입 근거 없음)](studies/INVERTED_HAMMER_EXIT_STUDY_2026-10-19.md)
- [KIS Strategy Builder 기본 전략 일봉 백테스트 (2026-11-27)](studies/KIS_DEFAULT_STRATEGIES_STUDY_2026-11-27.md)
- [KIS 기본 전략 v2 — 시장 필터·청산 비교·분봉 선터치 (2026-11-27)](studies/KIS_DEFAULT_STRATEGIES_V2_STUDY_2026-11-27.md)
- [키움 중심 9Pay 장중 관찰 연구](studies/KIWOOM_9PAY_RESEARCH.md)
- [256 기법(5·20·60일선) 백테스트 (2026-10-17, 연구용)](studies/MA256_BACKTEST_2026-10-17.md)
- [아침 단타(9시 초 매수·+2.5% 익절·며칠 보유) 검증 — 2026-12-27](studies/MORNING_LEADER_STUDY_2026-12-27.md)
- [9Pay 단타 검증 (2026-11-20 KST 설계)](studies/NINEPAY_DAYTRADE_VALIDATION_2026-11-20.md)
- [거래량·가격 회복(liveFlow) 장중 신호 재검증 (2026-12-09)](studies/NINEPAY_LIVE_RECHECK_2026-12-09.md)
- [오돌이·옆배열 돌파·상승장 강세 검증과 승격 (2026-12-02)](studies/ODORI_STUDY_2026-12-02.md)
- [시초 거래량 급증 · 매물 흡수 · 분배 위험 연구 (2026-10-18)](studies/OPEN_VOLUME_ABSORPTION_STUDY_2026-10-18.md)
- [100% 돌파 익절 279건 vs 손절 466건 비교 (2026-10-18, 연구용, 도입 근거 없음)](studies/OPEN_VOLUME_TPSL_COMPARE_2026-10-18.md)
- [체결 흐름 결합 · 2026-12-04 KST](studies/ORDER_BOOK_RESEARCH.md)
- [상승 구간 해부 — 오른 구간에서 공통 분모 찾기 (2026-11-19, 설계·1단계)](studies/RALLY_ANATOMY_STUDY_2026-11-19.md)
- [검색기 알고리즘 2단계 — 사용자 규칙 반영 전수 탐색 (2026-12-09)](studies/SCANNER_ALGO_STUDY_2026-12-09.md)
- [전 검색기 전수 조합 탐색 (2026-12-09)](studies/SCANNER_GRID_STUDY_2026-12-09.md)
- [단타·스윙·중장기 검색기 3종 연구 (2026-12-23)](studies/SCANNER_THREE_STUDY_2026-12-23.md)
- [섹터 상승 → 하락까지 걸린 시간 · 외국인 매집 시점 · 뉴스 시점 (2026-11-29, 연구 전용)](studies/SECTOR_CYCLE_STUDY_2026-11-29.md)
- [단기이평 돌파형 개선안 비교 보고서 (1차, 2026-10-10)](studies/SHORT_MA_COMPARE_2026-10-10.md)
- [차트검색기 8종 수익률 백테스트 (2026-10-04)](studies/SIGNAL_BACKTEST_2026-10-04.md)
- [실시간 신호 기준 단타 분봉 전진 검증 사전 판정 기준 (2026-11-26)](studies/SIGNAL_FORWARD_MINUTE_STUDY_2026-11-26.md)
- [스프링 지수 (Coil → Ignition) — 신규 지표 컨셉 (2026-11-19, 초안)](studies/SPRING_INDEX_CONCEPT_2026-11-19.md)
- [주가 4단계 이론 + 영업이익 증가율 검증 (2026-12-27, 연구)](studies/STAGE_EARNINGS_STUDY_2026-12-27.md)
- [지지 돌파 단타 — 분봉 백테스트 사전 판정 기준 (2026-11-26)](studies/SUPPORT_BREAKOUT_MINUTE_STUDY_2026-11-26.md)
- [수평 지지선 진입 분봉 백테스트 v2 사전 판정 기준 (2026-11-26)](studies/SUPPORT_HORIZONTAL_MINUTE_STUDY_2026-11-26.md)
- [지지선 근처 진입 분봉 백테스트 사전 판정 기준 (2026-11-26)](studies/SUPPORT_PULLBACK_MINUTE_STUDY_2026-11-26.md)
- [급등 직전 패턴·이상치 감별 연구 (2026-10-18)](studies/SURGE_PRECURSOR_STUDY_2026-10-18.md)
- [일별 상승률 TOP30 공통점 연구 (2026-11-27)](studies/TOP_GAINERS_COMMON_STUDY_2026-11-27.md)
- [+10% 종목의 정체와 볼린저·RSI 바닥 잡기 (2026-12-26)](studies/UP10_BOTTOM_STUDY_2026-12-26.md)
- [역매공파 112 조건 백테스트 (2026-10-16, 연구용)](studies/YEOKMAEGONGPA112_BACKTEST_2026-10-16.md)
- [틈 지수와 추세선 돌파 뒤 눌림 지지 검증 (2026-12-31, 연구)](studies/GAP_INDEX_STUDY_2026-12-31.md)
- [A~Z 조건 26개 조합 전수 검증 (2026-12-31, 연구)](studies/AZ_COMBO_STUDY_2026-12-31.md)
- [하락 채널 돌파 검색기 조건과 5년 성적 (2027-01-01)](studies/CHANNEL_BREAKOUT_STUDY_2027-01-01.md)
