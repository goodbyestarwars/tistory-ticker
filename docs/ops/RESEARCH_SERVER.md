# 연구·서버 (claude.ai 지침에서 이전, 2026-12-20)

## 서버
- Oracle VM `ssh 9pay`: API goodbyestar.cloud, 데이터 `ohlc_snapshot.db`(일봉 2024.06.24~), 폴더 `~/kiwoom-api`
- Google VM `ssh google-gcp`: `/home/autotrader/autotrader`, 저장소 `goodbyestarwars/autotrader-private`, 서비스 autotrader-live/bot/research, `research.db`
- 백테스트 `quant-autotrade/backtest/`, 기준 문서 `quant-autotrade/docs/`(STRATEGY_TESTS·TRADING_RULES·PAPER_EXITS), 스프링 지수 `scripts/research/`

## 규칙
- 과거 5년(Yahoo 234종목)과 Oracle DB(2024.06~) 혼합 금지
- 백테스트·일봉모의·장중모의·실거래 분리
- 보고에는 기간·표본·비용·MDD·비교군·한계 포함
- `CLAUDE.md` 먼저 확인, 기존 코드·데이터 재사용, 수정 전후 검증
- autotrader-private/main은 사전 승인 필요
