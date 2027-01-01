# 9Pay 증권 DB 정의서

## 뉴스 키워드 흐름 (2026-12-06)

앱 폴더 `news_keyword_history.db`는 기존 일반시장 뉴스 수집의 오프라인 파생 자료다. 공통 JS 추출을 재사용하며 `facts(market,url_hash,title_hash,day,official,words,evidence,captured_at)`에 기사별 키워드 사실을400일 보존한다. market+URL SHA256 PK·market+정규화 제목 SHA256 UNIQUE, day는 발행일KST. words는key/text/kind/group/relation만, evidence는발행21일 이내(네이버 검색 API 약관 서버 보관 최대 21일) 제목·URL·발행시각만 포함하며 기존국내뉴스/미국캐시의 보존 기간을 늘리지 않는다. 만료 근거는 쓰기와읽기 양쪽에서 제외한다. `metadata(key,value)`는collectionStartedAt/lastCapturedAt을 기록한다. 원문본문·설명·키·개인/계좌자료 없음. API는SQLite읽기전용, 수집경로는짧은직렬잠금·타임아웃·실패격리·동일배치메모를 적용한다. 초기시드 최대국내5000/미국500건·현재남아있는부분자료만 포함한다. API계약은 `API_REFERENCE.md`의 `/news-keyword-history`.

## signal_reviews (2026-10-28, 추가 전용)

공통 `db_schema.SIGNAL_REVIEW_SCHEMA`가 소유한다. 기존 OHLC DB에 `signal_id` PK, `data_date`, `evaluated_at`, `payload`를 추가한다. 기준일:종목:패턴:검증버전별 최초 Shadow 평가 JSON을 INSERT OR IGNORE로 보존하며 재시작/재스캔으로 확정 시각을 덮어쓰지 않는다. 180일 보존, 기존 scan_hits/주문/포지션 테이블과 독립. [검증 계약](stock-search/scanner/NINEPAY_INTEGRATED_CONFIRMATION.md).

2026-10-24 국내 지수 long=1 OHLCV: VM 앱 폴더의 `index_daily_history_KOSPI.json` / `index_daily_history_KOSDAQ.json`에 각 최대900봉을 원자 교체로 영속 보존한다. source=kis·collectedAt·confirmed 및 마지막 성공/시도/실패시각 보존, 원단위 미확정. 재시작·배포 때 삭제하지 않는다. 신규 SQLite 테이블/실거래 자료 없음. [증분·재시도·검증](INDEX_VOLUME_CACHE.md).

검색 관찰 전용 `scanner_observation.json`은 소스별 최근 순위 풀과 당일 후보 관측 누계를 보존하고 `scanner_observation.jsonl`은4MiB×2로 회전한다. 기존 응답만 재사용하며 계좌/주문/키/토큰은 저장하지 않는다. 신규 WS/DB/타이머는 없다. `/health/scanner`의 API·캐시 계수는 프로세스 시작 이후이며 재시작 전과 합산하지 않는다. 상태가 복원돼도 오래된 관측은 stale이며 신규 진입 기준으로 재사용하지 않는다. [관찰 범위·정의](stock-search/scanner/SCANNER_EFFICIENCY_2026-10-20.md).

9Pay A/B 장중 관찰 증거는 DB 스키마 추가 없이 `kiwoom_9pay_state.json`에 당일·버전·최초 70/80% 시각·단계·신호를 원자적으로 저장한다. 같은 날짜·규칙 버전의 확인된 증거만 복원하고, 다른 날짜/버전·손상 파일은 과거 충족으로 추정하지 않는다. 파일은 Git 제외 대상이며 계좌·주문 데이터가 없다. [필드·보존·한계](stock-search/scanner/NINEPAY_SCANNER_AB_2026-10-19.md).

## 아침 라이브 갭상승 그림자 기록 (2026-10-16, Issue #697)

`scripts/cloud-vm/gap_shadow.db`(`gap_shadow.py`, 저장소 제외 `*.db`)의 `gap_shadow_signal`은 `(trading_date, code)`당 첫 신호 1행이다. `volume_surge_live`가 30초마다 받는 KIS 순위 행만 재사용하며(추가 외부 호출 없음) 주문·계좌·토큰은 저장하지 않는다. 기존 `openingGap` 검색기와 추적 통계는 건드리지 않는다.

`volume_dip_shadow.json`(`volume_dip_shadow.py`, 저장소 제외, DB 아님)은 2026-12-24부터 쌓는 거래량 폭발 뒤 눌림 매수 모의 기록이다. `/var/lib/minute_lab` 1분봉만 읽어 `(date, code, group)`당 1행을 남기고, 끝난 행은 바꾸지 않는다. 주문 연결 없음.

`bar_reclaim_shadow.json`(`bar_reclaim_shadow.py`, 저장소 제외, DB 아님)은 2026-12-28 신호부터 쌓는 기준봉 되돌림 뒤 20일선 회복 모의 기록이다. `daily_prices`만 읽어 기준봉 신호는 `(code, baseDate)`당, 비교군은 `(code, signalDate)`당 1행을 남기고, 끝난 행은 바꾸지 않는다. 주문 연결 없음.

`supply_return_shadow.json`(`supply_return_shadow.py`, 저장소 제외, DB 아님)은 2026-12-28 신호부터 쌓는 매물대 돌파선 되돌림 모의 기록이다. `daily_prices`와 `future_chart`(KOSPI 종가)만 읽어 `records`에 `(code, signalDate)`당 1행, `peers`에 신호 날짜별 비교 종목의 상태와 수익률을 남기고, 끝난 행은 바꾸지 않는다. 주문 연결 없음.

`theme_rotation_scan.json`(`theme_rotation_scan.py`, 저장소 제외, DB 아님)은 순환매 저녁 눌림의 마지막 결과 하나다. 거래일 15:32~15:58에 `daily_prices`와 키움 현재가로 계산해 덮어쓴다. 주문 연결 없음.

`evening_track.json`(`evening_track.py`, 저장소 제외, DB 아님)은 저녁 검색기 두 개의 날짜별 후보와 실제 결과다. 평일 20:05 이후와 휴장일에만 분봉을 조회해 채운다. 가상 계좌·주문 연결 없음.

`quiet_turn_shadow.json`(`quiet_turn_shadow.py`, 저장소 제외, DB 아님)은 2026-12-28 신호부터 쌓는 횡보 뒤 전환 모의 기록이다. `daily_prices`와 `future_chart`(KOSPI 종가)만 읽어 `records`에 `(code, signalDate)`당 1행, `peers`에 신호 날짜별 비교 종목과 기간별 평균을 남긴다. 정해진 기간 성적은 바꾸지 않는다. 주문 연결 없음.

`/var/lib/minute_lab/book/<YYYYMMDD>.csv.gz`(`quiet_book_record.py`, 저장소 제외, DB 아님)은 2026-12-28부터 거래일 08:40~15:31에 1분마다 쌓는 연구 종목 868개의 KRX 호가 요약이다. 열은 `t`(받은 시각), `code`, `price`, `vol`, `value`(백만 원), `sellTot`·`buyTot`(총 잔량), `sell1`·`buy1`(1호가 잔량), `ask1`·`bid1`, `strength`(체결강도), `expPrice`·`expQty`(예상 체결), `quoteT`(호가 시각)이다. 빈칸은 못 받은 값이며 0이 아니다. 하루 요약은 `/var/lib/minute_lab/book_status.json`에 남는다. 주문 연결 없음.

`scripts/cloud-vm/support_breakout_shadow.db`(`support_breakout_shadow.py`, 저장소 제외 `*.db`)는 2026-11-26 연구 전용 기록이다. `sbs_day`(날짜별 후보 생성 상태)·`sbs_candidate`(장 시작 전 확정한 지지·거래량·전일 고가 돌파 후보와 판정 근거, 사후 D0~D3 일봉)·`sbs_obs`(`(trading_date, slot, code)`당 5분 관측: 시가·고가·저가·현재가·누적 거래량/대금, armed 종목은 KIS 체결강도·10호가 잔량). 결측은 NULL이며 0으로 채우지 않는다. 주문·계좌·토큰은 저장하지 않고 기존 검색기·`gap_shadow`와 섞지 않는다. 설계·사전 판정 기준은 `docs/stock-search/scanner/SUPPORT_BREAKOUT_SHADOW_2026-11-26.md`.

- 규칙(사전 고정): 시초 관측가=09:00~09:03 첫 관측(누적 거래량>0), 갭 +1~+8%, 시초 범위=09:00~09:05 관측가 고저, 신호=09:05~14:00 첫 폴링에서 현재가>범위 고가·현재가≥시초 관측가·누적 거래량/전일 거래량≥5%, 가상 진입=신호 **다음** 폴링 관측가, 손절 후보=범위 저가, 손절폭>4%이면 `risk_ok=0`.
- 저장: `signal_at`/`entry_at`(UTC ISO), `signal_price`/`entry_price`, `prev_close`, `open_obs_price`, `or_high`/`or_low`, `gap_pct`, `signal_cum_volume`·`signal_cum_ratio`, `stop_price`·`stop_pct`·`risk_ok`, 진입 뒤 장중 관측 `intraday_max/min/last`·`stop_hit_intraday`, `daily_json`(D0~D5 일봉)·`outcome_days`. 진입이 없으면 `entry_*`는 NULL(순위권에서 사라진 경우 - 평가에서 제외하되 `signals` 개수에는 남음).
- 일봉은 장 밖 대기 루프(`maybe_update_outcomes`, 30분에 한 번)가 `daily_prices`와 대조해 채운다. D0 일봉 고저는 진입 전 구간을 포함하므로 손절 판정에 쓰지 않고 장중 관측 경로만 쓴다. D1+는 시가 ≤ 손절가면 시가 청산, 저가 ≤ 손절가면 손절가 청산(자료가 일봉뿐이라 같은 날 순서는 보수적으로 손절 우선).
- 관측 완전성(2026-10-16 사후 리뷰): `path_obs_count`·`path_last_obs_ts`(epoch)·`path_max_gap_sec`가 진입 뒤 30초 관측 개수·마지막 관측·최대 간격을 남긴다. 최대 간격 120초 초과이거나 마지막 관측이 15:20 이전이면 장중 경로 불완전(순위권 이탈·재시작)으로 보고 `complete_*` 평가에서 뺀다 - 못 본 급락을 손절·MAE로 계산하지 않기 위해서다. 진입이 없는 신호도 일봉을 채워 진입된 신호와 신호가 대비 D0/D1 수익을 비교하고, `official_open`(D0 일봉 시가)으로 30초 시초 관측가와의 차이를 잰다. 먼저 만들어진 DB에는 `connect()`가 열을 덧붙인다.
- 한계(미확인): 순위 응답에는 시가·고저가 필드가 없어 시초가·첫 5분 고저·MAE/MFE는 30초 관측가이며 공식 OHLC가 아니다. 순위권 밖 종목은 보지 못한다. 거래대금 원필드 단위가 미확인이라 거래량만 쓴다. 체결가·슬리피지·호가는 반영하지 않았다.
- 평가(`/gap-shadow` summary): 비용 0.7%(왕복 가정) 반영 순수익률 기대값, 평균이익/평균손실, 손익비, R 배수(손절폭 기준), +15% 도달 비율, 손절 적용/미적용, `risk_ok` 필터 비교, 중앙값·최대 1건 제외 기대값. 승률은 보조 지표다.

## 장중 거래량 신호 이력 (2026-10-16)

`scripts/cloud-vm/volume_surge_history.db`는 `volume_surge_live.py`의 최초 `EARLY_PACE` 및 `REALTIME_ACCUM` 신호를 `(trading_date, code, signal_type)`당 한 행으로 보존한다. 당일 화면용 JSON 상태가 다음 날 초기화돼도 이 SQLite 파일은 지우지 않는다. `detected_at`은 신호 감지 폴링 시각이고 `usable_at`은 첫 저장에 성공한 폴링 시각이다. 감지가와 누적 거래량도 기록한다. KIS 원필드 `acml_tr_pbmn`이 있을 때만 그 숫자를 `cumulative_value_raw`에 원단위 그대로 보관하며, 단위 미확인이라 원화 환산·VWAP 계산에는 쓰지 않는다. 거래소 원자료 시각은 제공되지 않아 `source_as_of`는 NULL이다. VWAP 대비, 지수 대비는 신뢰할 수 있는 동시각 자료가 없어 NULL이다. 별도 거절 필터가 없으므로 `rejection_reason`도 NULL이다. 계좌·주문·토큰은 저장하지 않는다. 외부 API 호출·신규 프로세스·매매 연결은 없다. 배포 전 이력은 소급 복원하지 않는다. 구버전 당일 JSON에서 복원한 신호는 누적 거래량이 없어 저장을 건너뛴다.

`dcf-data/markets.js`는 증시온도가 읽는 종목 시장 구분표다(SQLite 아님, 주 1회 갱신). DCF 기업별 자료는 2026-12-27 삭제했다.

작성일: 2026-08-17 · 운영 기준 커밋: `0f18642` (`origin/master`) · 근거: `scripts/cloud-vm/db_schema.py`, `scripts/cloud-vm/news_momentum.py`, `domestic_news.py`, `news_aggregator.py`, `us_analysis.py` 확인

이 서비스는 전통적 DB 서버가 아니라 **VM 로컬 SQLite 파일 5개** + **VM 로컬 JSON 캐시 파일 다수** + **저장소 내 정적 `window.XXX` 데이터 파일**로 데이터를 관리한다. 이 문서는 세 계층을 모두 정의한다. SQLite 파일은 `ohlc_snapshot.db`(시세·수급·사용자 설정·스윙 스냅샷), `news_momentum.db`(종목 뉴스 이슈), `domestic_news.db`(국내 일반뉴스·DART 공시), `us_news_cache.db`(미국 종목·글로벌 뉴스 메타데이터), `us_analysis_cache.db`(미국 종목 프로필·분석 캐시)다.

## 목차

1. 개요 — DB를 왜 이렇게 나눴는가
2. `ohlc_snapshot.db` (SQLite)
3. `news_momentum.db` (SQLite)
4. 기타 SQLite 캐시 파일 — `domestic_news.db`, `us_news_cache.db`, `us_analysis_cache.db`
5. 파일 기반 캐시(JSON)
6. 파일 기반 정적 데이터(`window.XXX` .js)
7. 백업/보존 정책
8. 마이그레이션 이력
9. 알려진 이슈

---

## 1. 개요

`db_schema.py` 모듈 상단 주석(원문): "종목 하나씩 `SELECT ... WHERE code=?`로 커서 순회하면 전체 종목 수와 무관하게 메모리에 종목 1개분만 올라가는 게 SQLite를 고른 핵심 이유(JSON 전체 로드 시 메모리 4배 증폭 실측됨)." — 즉 배치가 다루는 종목 수(약 2,700~3,000)가 커지면서 JSON 캐시 파일 전체 로드 방식의 메모리 비용이 문제가 되어 SQLite로 점진 이관한 것이 설계 배경이다. 다만 일부 API(`/investor-flow-batch`, `/fundamentals-batch`, `/daily-scan-batch`, `/week52-batch`)는 여전히 JSON 파일 캐시를 응답 원본으로 쓴다(§5).

`news_momentum.db`는 `ohlc_snapshot.db`와 **완전히 분리된 별도 파일**이다 — 뉴스 원문/HTML/이미지는 저장하지 않고 집계 결과만 저장하며, 사용자 요청 시(`/news-momentum/{code}`) 외부 API를 호출하지 않고 이 DB만 읽는다. 국내뉴스/DART와 미국뉴스/미국분석 캐시도 각각 별도 파일로 분리해 공급자 실패나 보존 정책이 서로 영향을 주지 않게 한다.

`ohlc_snapshot.db`, `news_momentum.db`, 미국뉴스 캐시는 `WAL`을 사용한다. 국내뉴스·미국분석 캐시는 작은 온디맨드 캐시이므로 연결 시 `WAL`과 짧은 busy timeout을 설정한다.

---

## 2. `ohlc_snapshot.db`

경로: `scripts/cloud-vm/ohlc_snapshot.db` (VM 로컬, 이 저장소에는 없음) · 스키마 정의: `db_schema.py:18-249` · 연결: `get_conn()` — `timeout=600`, `PRAGMA journal_mode=WAL`, `PRAGMA busy_timeout=600000`(10분, 장시간 배치의 쓰기 트랜잭션과 충돌 방지).

### ERD

```mermaid
erDiagram
  daily_prices {
    TEXT code PK
    TEXT date PK
    REAL open
    REAL high
    REAL low
    REAL close
    INTEGER volume
  }
  fundamentals {
    TEXT code PK
    TEXT corp_code
    TEXT updated_at
    TEXT annual_json
    TEXT latest_quarter_json
  }
  investor_flow_daily {
    TEXT code PK
    TEXT date PK
    REAL close
    REAL change_pct
    REAL foreign_net
    REAL inst_net
  }
  investor_summary {
    TEXT code PK
    TEXT name
    TEXT updated_at
    TEXT short_json
    TEXT loan_json
    TEXT pension_json
  }
  future_prices {
    TEXT symbol PK
    TEXT name
    REAL price
    REAL change
    REAL change_rate
    REAL high
    REAL low
    TEXT updated_at
    INTEGER oi
    INTEGER oi_change
  }
  option_flow {
    TEXT side PK
    INTEGER volume
    INTEGER oi
    INTEGER oi_change
    TEXT updated_at
  }
  future_chart {
    TEXT symbol PK
    TEXT date PK
    REAL open
    REAL high
    REAL low
    REAL close
  }
  future_chart_minute {
    TEXT symbol PK
    INTEGER ts PK
    REAL open
    REAL high
    REAL low
    REAL close
  }
  kis_flow_cache {
    TEXT code PK
    INTEGER target_days PK
    TEXT updated_at
    TEXT rows_json
  }
  investor_trend_daily {
    TEXT market PK
    TEXT date PK
    REAL ind_amt
    REAL frgn_amt
    REAL orgn_amt
    TEXT updated_at
    REAL index_close
  }
  future_prices ||--o{ future_chart : "symbol"
  future_prices ||--o{ future_chart_minute : "symbol"
```

(`future_prices`↔`future_chart`류는 FK 제약이 실제로 걸려 있지 않음 — 애플리케이션 레벨에서만 symbol로 연결)

### 장중 투자자 관측: `investor_trend_intraday` (2026-10-16)

기존 `ohlc_snapshot.db` 안에 `(market,date,slot)` 복합 PK, `ind_amt/frgn_amt/orgn_amt/frgn_high/frgn_low`(억원), `updated_at`(KST 관측 시각)을 저장한다. 기존 KIS 투자자 동향 폴러의 정상 당일 값만 09:00~15:30에 기록한다. 30분 구간(slot 0~13)의 최신 누적값을 UPSERT하고 구간 내 외국인 고저는 MAX/MIN으로 보존한다. 새 외부 조회·스레드·타이머 없음. 14일보다 오래된 기록은 정상 기록 시 정리한다(시장 2개 × 하루 최대 14행). 재시작 후 보존, 전일 값·휴장일·장외 값은 기록하지 않는다. API 읽기는 DB만 사용하고 과거 일별 값으로 빈 구간을 채우지 않는다.

### 2.1 `daily_prices` — 종목 일봉 260일

| 컬럼 | 타입 | 제약 | 설명 |
|---|---|---|---|
| code | TEXT | PK(복합) | 6자리 종목코드 |
| date | TEXT | PK(복합) | YYYY-MM-DD |
| open/high/low/close | REAL | | 원 |
| volume | INTEGER | | 주 |

인덱스: `idx_daily_prices_code`. INSERT 주체: `daily_scan.py`(일 1회 배치). 읽기: `week52_scan.py`, `rescan_patterns.py`가 API 재호출 없이 이 DB만 재사용.

### 2.1a `chart_daily_prices` — 종목 차트 온디맨드 이력

`/flow-chart/{code}?history=5y`를 사용한 종목만 키움 `ka10081` 수정주가(`upd_stkpc_tp=1`) 연속조회 결과를 `(code,date)` PK로 저장한다. 종목별 최대 1,550행(5년 표시와 지표 준비 구간)이다. 기본 1년 요청은 이 캐시 또는 같은 수정주가 정책의 `daily_prices`에서 즉시 읽고, 당일 봉은 장중 마지막 확인 후 5분·장외 60분이 지나면 요청 시 다시 조회해 같은 날짜 행을 갱신한다. `chart_history_state`는 종목별 이력 조회 여부·확인 시각, `chart_history_fetches`는 날짜별 장기 요청 수(일 20종목 제한)를 저장한다. 단일 동시 장기 요청, 키움 페이지 간 0.35초 간격, 페이지별 15초 제한을 둔다. 검색기와 자동매매가 읽는 `daily_prices`는 변경하지 않는다. 보유 데이터보다 과거가 없는 신규 상장 종목은 실제 확보 날짜만 표시한다.

### 2.2 `fundamentals` — DART 재무제표 요약

| 컬럼 | 타입 | 설명 |
|---|---|---|
| code | TEXT PK | 종목코드 |
| corp_code | TEXT | DART 기업 고유코드 |
| updated_at | TEXT | 갱신 시각 |
| annual_json | TEXT | 5년 연간 추세 직렬화 |
| latest_quarter_json | TEXT | 최근분기 YoY 직렬화 |

`migrate_fundamentals.py`가 구버전 `fundamentals_cache.json`에서 증분 이관. `/fundamentals-batch`, `/fundamentals/{code}`의 원본.

### 2.3 `investor_flow_daily` — 외국인/기관 일별 순매매

| 컬럼 | 타입 | 설명 |
|---|---|---|
| code, date | TEXT PK(복합) | |
| close | REAL | 원 |
| change_pct | REAL | % |
| foreign_net, inst_net | REAL | 주(순매수, 부호 있음) |

KIS UN 확정 일별(키움 KRX fallback)의 주 단위 순매수다. 개인 `ind_net`도 REAL로 보존한다.
인덱스 `idx_investor_flow_daily_code`. `daily_scan.py`가 공통 원천 계층을 통해 기준일·필수값을 검증한 뒤 저장한다.
실패/지난 기준일 자료는 기존 성공 행을 덮지 않는다. 소스 차이·실패·구간 비용은 `daily_scan_cache.json.scanInputs`에 기록한다.

### 2.4 `investor_summary` — 공매도/대차거래/연기금 요약

| 컬럼 | 타입 | 설명 |
|---|---|---|
| code | TEXT PK | |
| name | TEXT | 종목명 |
| updated_at | TEXT | |
| short_json | TEXT | 공매도(ka10014) 직렬화 |
| loan_json | TEXT | 대차거래(ka20068) 직렬화 |
| pension_json | TEXT | 연기금(ka10059) 직렬화 |

`migrate_investor_summary.py`가 `investor_flow_cache.json` 전량 이관.

### 2.5 `future_prices` — 선물/지수/환율/원자재/코인 최신값

| 컬럼 | 타입 | 설명 |
|---|---|---|
| symbol | TEXT PK | 선물·지수·환율·원자재·코인·FRED 거시지표 심볼(현재 31개: KOSPI, KOSDAQ, NASDAQ_INDEX 등, `API_REFERENCE.md` `/futures` 참고) |
| name, price, change, change_rate, high, low | | 지수는 포인트, 환율은 원, 채권은 %, 코인은 해당 통화 |
| updated_at | TEXT | |
| oi, oi_change | INTEGER | 미결제약정 — `KOSPI200_NIGHT`만 값 존재(마이그레이션으로 추가된 컬럼, §7) |
| source_at | TEXT | 공급자 시세 기준 시각(UTC ISO, 2026-11-30 추가). 네이버 지수·주간선물(`KOSPI`·`KOSDAQ`·`KOSPI200`·`KOSPI200_DAY`)의 `localTradedAt`. 주간선물은 약 20분 늦은 시계이고 장 마감 뒤에는 마지막 체결 시각이다. 없으면 NULL(서버 시각으로 대신하지 않음) |
| source_status | TEXT | 공급자 장 상태(네이버 `marketStatus`: `OPEN`/`CLOSE`, 2026-11-30 추가). 없으면 NULL |

UPSERT: `upsert_future_price()`(`db_schema.py:223-234`), `ON CONFLICT(symbol) DO UPDATE`.

### 2.6 `option_flow` — 콜/풋 옵션 수급(최근월물, side 단위 집계)

| 컬럼 | 타입 | 설명 |
|---|---|---|
| side | TEXT PK | `'CALL'` \| `'PUT'` |
| volume, oi, oi_change | INTEGER | 계약수 |
| updated_at | TEXT | |

전체 만기 합산이 아니라 최근월물 기준 1행씩만 저장(상세 행사가별 데이터는 저장하지 않음).

같은 DB의 `option_flow_strike`는 최근월물의 행사가별 원자료를 보관한다.

| 컬럼 | 타입 | 제약 | 설명 |
|---|---|---|---|
| side | TEXT | PK(복합) | `CALL` 또는 `PUT` |
| strike | REAL | PK(복합) | 행사가 |
| volume, oi, oi_change | INTEGER | | 계약수 |
| updated_at | TEXT | | 수집 시각 |

인덱스: `idx_option_flow_strike_side`. 합계 카드와 행사가별 프로파일을 같은 수집 결과에서 제공하기 위한 테이블이다.

### 2.7 `future_chart` / `future_chart_minute` — 선물류 일봉/분봉

| 테이블 | PK | 컬럼 |
|---|---|---|
| future_chart | (symbol, date) | open/high/low/close |
| future_chart_minute | (symbol, ts) | open/high/low/close (ts=UTC epoch초) |

`load_future_chart(limit_days)`는 행 개수 제한, `load_future_chart_since(since_date)`는 날짜 하한 필터 — 심볼마다 거래일 밀도가 달라(채권 주5일 vs BTC 주7일) "N일치"의 의미가 달라지는 문제(2026-07-18 발견)를 `/futures/avg`에서 회피하기 위해 후자를 쓴다. `load_future_chart_minute`은 최근 1,500봉(대략 3~4거래일)만 반환. `future_contracts(symbol,contract_code)`는 KIS 브렌트유의 현재 월물을 기록하고 월물 변경 때 이전 일봉을 분리하는 데 사용한다.

### 2.7.1 `kis_investor_daily` — 종목별 투자자 일별 1년치(2027-01-01)

`code`(PK)·`updated_at`·`complete`(상장일까지 다 받았는지)·`rows_json`(최신 252거래일). `investor_daily.py`가 종목분석에서 조회한 종목만 저장한다. 다시 조회하면 최근 30일만 받아 덮고, 겹치는 날의 종가가 달라졌으면(액면분할 등) 처음부터 다시 받는다.

### 2.8 `kis_flow_cache` — KIS 종목별 투자자매매동향 온디맨드 캐시

| 컬럼 | 타입 | 설명 |
|---|---|---|
| code | TEXT PK(복합) | |
| target_days | INTEGER PK(복합) | 조회 기간(5개 선택지) |
| updated_at, rows_json | TEXT | |

KIS `FHPTJ04160001`이 00:00~15:40(KST)에 TR 자체가 막히는 정책 때문에 도입(2026-07-19). `daily_prices`/`investor_flow_daily`와 달리 배치 대상이 아니라 **온디맨드로 조회된 종목만** 쌓이므로 무한정 커지지 않는다(최악 "조회된 종목 수 × 5"행 수준).

### 2.9 `investor_trend_daily` — 시장별 투자자매매 동향(홈 위젯)

| 컬럼 | 타입 | 설명 |
|---|---|---|
| market | TEXT PK(복합) | `'KOSPI'` \| `'KOSDAQ'` |
| date | TEXT PK(복합) | YYYYMMDD |
| ind_amt, frgn_amt, orgn_amt | REAL | 억원(순매수, 부호 있음) |
| updated_at | TEXT | |
| index_close | REAL, NULL 허용 | 업종지수 종가(KIS `bstp_nmix_prpr`, 2026-10-12 추가). 투자자 누적 순매수와 지수를 같은 기간에 비교하는 화면용. 지수 없이 다시 쓰는 폴백(네이버·키움)은 `COALESCE`로 이미 저장된 값을 지우지 않는다. 컬럼이 없는 기존 DB는 `create_schema`가 `ALTER TABLE ADD COLUMN`으로 채우고, 마이그레이션 전에 읽는 쪽도 `NULL`로 대신해 오류가 나지 않는다 |

당일(장중) 행은 재조회 때마다 UPSERT로 갱신, 과거 확정일은 불변. `load_investor_trend_daily(limit_days=140)`가 주/월 집계의 기반. 시작 시 한 번 KIS 한 번 호출로 최근 약 300영업일(순매수·지수 종가)을 채운다(`/investor-trend/history`용, 총매수·총매도는 저장하지 않는다). 이때 KIS가 돌려준 구간 안에서 거래일이 아닌 날짜의 행(예전 날짜별 백필이 주말·휴장일에 남긴 주간 합계 같은 잘못된 행)은 `delete_investor_trend_non_trading`으로 지운다.

### 2.10 `volume_profile_daily` — 종목분석 매물대 "실제 체결가" 뷰 온디맨드 누적

| 컬럼 | 타입 | 설명 |
|---|---|---|
| code | TEXT PK(복합) | |
| trade_date | TEXT PK(복합) | YYYY-MM-DD(KST) |
| price | REAL PK(복합) | 실제 체결가(호가단위) |
| volume | REAL | 그날 그 가격의 누적 체결거래량 |
| updated_at | TEXT | |

`kis_flow_cache`와 동일하게 배치 없이 **온디맨드로 조회된 종목만** 쌓인다(2026-08-05 도입). KIS `pbar-tratio`(FHPST01130000) 응답 자체가 이미 "그 시점까지의 당일 누적치"라 같은 날 안에서는 UPSERT로 덮어쓰기만 하고 더하지 않는다 - 날짜가 바뀌면 그 행은 더 이상 갱신되지 않아 그날의 마감 근접 스냅샷으로 자연히 고정된다. `main.py`의 `GET /pbar-tratio/{code}?days=N`이 요청마다 오늘 스냅샷을 저장하고, 저장된 과거 거래일(최대 N-1개, `exclude_date`로 오늘 제외)과 오늘 실시간 응답을 가격별로 합산해 반환한다. 그래서 "최근 N일"은 정확히 최근 N거래일이 아니라 "조회된 적 있는 날짜 중 최근 N개"다. 200일보다 오래된 행은 `main.py`가 시간당 최대 1회 정리(`_maybe_prune_volume_profile`, 120거래일 + 주말/휴장일 여유분).

2026-09-15부터 `volume_profile_collector.py`(FastAPI 스레드)가 KRX 거래일 18:10~20:00 KST 하루 1회 종목판 캐시의 국내 순위 종목 + 최근 30일 저장 종목(`list_volume_profile_codes`, 최대 120)을 같은 형식으로 저장한다 - 이 종목들은 거래일마다 빠짐없이 쌓인다. 크기 가늠: 종목·날짜당 가격 수십~수백 행이라 120종목 × 200일 보존이면 수백만 행 수준. 종목분석·MY 화면은 같은 날부터 이 테이블 대신 최근 120거래일 일봉 추정치를 쓴다(실제 체결가 전환은 날수가 쌓인 뒤 검토).

---

### 2.11 `sector_cards_config` — 공용 증시온도 카드 설정

| 컬럼 | 타입 | 제약 | 설명 |
|---|---|---|---|
| id | INTEGER | PK, 항상 1 | 공용 단일 설정 행 |
| config_json | TEXT | NOT NULL | 섹터 카드 구성 JSON |
| revision | INTEGER | NOT NULL | 낙관적 동시성 제어 버전 |
| updated_at | TEXT | NOT NULL | 저장 시각 |

운영자가 편집하는 공용 기본값이다. 시세·분석 원자료와 분리되어 있으며 `/sector-cards`가 읽고 관리자 API가 교체한다.

### 2.12 `app_users` — Google 로그인 사용자

| 컬럼 | 타입 | 제약 | 설명 |
|---|---|---|---|
| id | INTEGER | PK AUTOINCREMENT | 내부 사용자 ID |
| google_sub | TEXT | UNIQUE, NOT NULL | Google 계정의 불변 subject |
| email | TEXT | NOT NULL | 로그인 이메일 |
| name | TEXT | NOT NULL | 표시 이름 |
| created_at, updated_at | TEXT | NOT NULL | 계정 생성·갱신 시각 |

비밀번호를 저장하지 않는다. VM의 HttpOnly 세션이 Google `sub`와 연결한다.

### 2.13 `watchlist_configs` — 사용자별 관심종목

| 컬럼 | 타입 | 제약 | 설명 |
|---|---|---|---|
| user_id | INTEGER | PK, FK | `app_users.id`, 삭제 CASCADE |
| config_json | TEXT | NOT NULL | 종목·그룹·순서·접힘 상태 |
| revision | INTEGER | NOT NULL | 충돌 감지 버전 |
| updated_at | TEXT | NOT NULL | 저장 시각 |

브라우저 `localStorage`가 원본이 아니다. `/watchlist`의 GET/PUT이 Google 로그인 사용자별 설정을 읽고 저장한다.

### 2.14 `user_sector_cards_config` — 사용자별 증시온도 카드 편집본

| 컬럼 | 타입 | 제약 | 설명 |
|---|---|---|---|
| user_id | INTEGER | PK, FK | `app_users.id`, 삭제 CASCADE |
| config_json | TEXT | NOT NULL | 개인 섹터 카드 구성 JSON |
| revision | INTEGER | NOT NULL | 충돌 감지 버전 |
| updated_at | TEXT | NOT NULL | 저장 시각 |

행이 없으면 `sector_cards_config` 공용 기본값을 사용하고, DELETE 시 개인 편집본을 지워 기본값으로 돌아간다.

### 2.14b `money_sector_picks` — 돈이 몰린 섹터 대표 종목 2주 추적

| 컬럼 | 타입 | 제약 | 설명 |
|---|---|---|---|
| rec_date | TEXT | PK(1) | 기록일(KST, YYYY-MM-DD) |
| code | TEXT | PK(2) | 종목코드(같은 날 한 종목은 순위 높은 테마에만) |
| name | TEXT | NOT NULL | 종목명 |
| theme | TEXT | NOT NULL | 키움 테마명 |
| theme_rank | INTEGER | NOT NULL | 그날 거래대금 순위(1~10) |
| rec_price | REAL | NOT NULL | 기록 시점 현재가(기준가) |
| created_at | TEXT | NOT NULL | 기록 시각 |

`theme_flow` 갱신이 거래일 15:35(KST) 이후 첫 성공 때 하루 한 번 TOP10 테마별 2~3종목을 넣고(`money_picks.record_today`), 60일이 지난 행은 지운다. 수익률은 저장하지 않고 화면이 현재가로 계산한다.

### 2.14a `user_top_picks` — 국내 주요종목 '추가 종목' 동기화

| 컬럼 | 타입 | 제약 | 설명 |
|---|---|---|---|
| user_id | INTEGER | PK, FK | `app_users.id`, 삭제 CASCADE |
| picks_json | TEXT | NOT NULL | `[{code, name, price?, change_rate?}]` 최대 100개 |
| updated_at | TEXT | NOT NULL | 저장 시각 |

행이 없으면 아직 동기화한 적 없는 계정이고(`picks: null`), 빈 배열과 구분한다. 마지막 저장이 이긴다(revision 없음).

### 2.15 `swing_recommendation_snapshots` — 국내 2주 스윙 판정 스냅샷

복합 PK는 `(as_of_date, code, model_version)`이다. 차트 국면·대/중/소 파동·모멘텀·펀더멘털·위험·보유자 행동·신규 진입 의견을 판정 당시 값으로 보존한다. `wave_events_json`·`risk_reasons_json`·`auxiliary_states_json`은 상세 근거 배열을 JSON으로 저장한다.

| 범주 | 컬럼 |
|---|---|
| 식별/가격 | `as_of_date`, `code`, `name`, `model_version`, `close`, `created_at` |
| 차트/이평 | `chart_regime`, `current_regime`, `recent_event`, `recent_event_stage`, `ma5`, `ma20`, `ma60`, `ma224`, `relative_strength`, `invalidation_condition` |
| 멀티 타임프레임 | `big_wave`, `mid_wave`, `small_wave`, `wave_diagnosis`, `wave_events_json` |
| 보조 상태 | `momentum_state`, `fundamental_state`, `risk_state`, `risk_reasons_json`, `turning_point` |
| 행동/비교 | `holder_action`, `entry_opinion`, `internal_priority_score`, `legacy_score`, `legacy_stars`, `legacy_label` |
| 사후 검증 | `t5_return`, `t10_return`, `t20_return`, `t5_excess_return`, `t10_excess_return`, `t20_excess_return`, `t20_regime`, `t20_regime_changed`, `mfe`, `mae`, `outcome_updated_at` |

구 레거시 별점·점수 컬럼은 회귀 비교용이며 새 판정의 단일 근거가 아니다. `daily_scan.py`가 판정 스냅샷을 저장하고 `monitor_swing_recommendations.py`가 T+5/T+10 결과를 후속 갱신한다. **2026-08-22**: 운영 기간을 4주(T+5/T+10/T+20)에서 2주(T+5/T+10)로 좁히면서 `t20_*` 컬럼은 하위호환을 위해 스키마에 남겨뒀지만 더 이상 채워지지 않는다(옛 4주 모델 시절 값만 남아있음). `mfe`/`mae`도 이제 T+10(10거래일) 기준으로 계산한다.

### 2.16 `scan_hits` — 스캔 히트 종목(포워드 성과 추적용)

복합 PK는 `(scan_date, scanner, code)`다. 전략검색·차트검색 캐시 JSON은 매일 통째로 덮어써서 이력이 남지 않으므로, 스캔이 돌 때 그날 잡힌 종목과 기준가만 여기에 남긴다.

| 컬럼 | 설명 |
|---|---|
| `scan_date` | KST 기준 스캔일 `YYYY-MM-DD` |
| `scanner` | `strategy:<카테고리id>` / `pattern:<패턴키>` 네임스페이스 문자열 |
| `code`, `name` | 종목 |
| `base_price` | 스캔 시점 종가. 실제 체결가가 아니다 |
| `score` | 스캐너가 매긴 점수(없으면 NULL) |
| `created_at` | 기록 시각(UTC ISO) |

`strategy_scan.py`(캐시 교체 직후)와 `daily_scan.py`(패턴 스캔 직후)가 `scan_forward.record_grouped_hits()`로 INSERT하며, 두 훅 모두 예외를 삼켜 기록 실패가 스캔 서빙을 막지 않는다. **같은 날 재스캔이 돌아도 `INSERT OR IGNORE`라 첫 기록의 기준가를 유지한다** — 장중 재스캔가로 덮으면 성과가 실제보다 좋게 보인다.

**수익률은 이 테이블에 저장하지 않는다.** `GET /scan-performance`가 조회 시점에 `daily_prices`와 대조해 D+N 거래일 수익률을 계산한다(`scan_forward.forward_returns()`). 일봉이 정정되면 성과도 따라 정정되고, 지평(D+1/D+3/D+5)을 바꿔도 재적재가 필요 없다. 지평만큼 거래일이 지나지 않은 히트는 집계에서 빠진다.

---

### 2.17 `market_temp_daily` — 증시온도 일별 이력

| 컬럼 | 타입 | 제약 | 설명 |
|---|---|---|---|
| date | TEXT | PK, `YYYY-MM-DD` | 거래일 |
| temp | REAL | NOT NULL | 그날 마지막으로 계산된 증시온도 |

`/market-temp`의 추이 차트(`recentDays`·`history`) 원본이다. 3분 주기 배치가 갱신하며
최근 N일만 남기고 자른다. **거래일에만 기록한다** - 2026-09-07 이전에는 토·일에도 값이
들어가 추이에 금요일 값이 복사된 것 같은 날이 붙었다(`market_temp.is_kr_trading_day`).

### 2.18 `market_temp_intraday` — 장중 누적 거래대금 이력

| 컬럼 | 타입 | 제약 | 설명 |
|---|---|---|---|
| date | TEXT | PK(date, minute) | 거래일 `YYYY-MM-DD` |
| minute | INTEGER | PK(date, minute) | KST 자정 기준 분, 5분 버킷으로 내림(09:05 = 545) |
| total | REAL | NOT NULL | 그 시각까지의 섹터 풀 누적 거래대금 |

거래대금 배점이 **"직전 거래일들의 같은 시각까지 누적"**과 비교하기 위한 이력이다
(2026-09-07 신설). 예전에는 장중 누적을 종일 총액 평균과 비교해서 분자만 그 시각까지인
탓에 오전 내내 0점이 박혔다. 3분 주기 배치가 정규장(09:00~15:30) 동안만 남기고,
최근 15일치만 보관한다. 이력이 3거래일 미만이면 배점이 진행률 보정으로 폴백한다.

### 2.19 `market_temp_industry_rank` — 업종 TOP 거래일별 순위

| 컬럼 | 타입 | 제약 | 설명 |
|---|---|---|---|
| date | TEXT | PK(date, rank) | 거래일 `YYYY-MM-DD` |
| rank | INTEGER | PK(date, rank) | 거래대금 기준 순위(1부터) |
| industry | TEXT | NOT NULL | 테마 이름(`data/sectors-v3.js`) |

증시온도 "오늘 업종 TOP"의 순위 변화(계단↑↓·NEW) 비교 기준이다(2026-09-14 신설). 전에는
브라우저 localStorage의 '그 브라우저가 마지막으로 본 날'과만 비교해 대부분 전부 NEW였다.
3분 주기 배치가 **정규장이 시작된 거래일에만** 그날 순위를 통째로 덮어써 마지막 계산이 그날
값이 되고, 장 시작 전·주말·휴장에는 기록하지 않는다(시세가 직전 거래일 마감값이라 오늘 날짜로
찍으면 금요일 순위에 월요일 날짜가 붙는다). 최근 15거래일만 보관한다. 조회는
`market_temp_data.industry_rank_baseline()`이 화면 값이 가리키는 거래일의 **직전 거래일**
순위를 돌려준다.

### 2.23 `sector_rotation_daily` — 업종 로테이션 일별 스냅샷(2026-10-04)

PK `(date, sector)`. 업종(운영 `sector_cards` 설정의 테마, "코스피 3대장" 제외)별 1/5/20일 수익률(구성종목 median), 시장 대비 상대수익(`rs5`·`rs20`), 순위(`rank5d`=화면 순위, `rank20d`), 5일 전 순위·변화, 퍼센타일, Breadth(상승 비율·20MA 위 비율), 거래대금 강도(5일/20일 평균 비), 점수, `phase`(EMERGING/LEADING/WEAKENING/LAGGING/NEUTRAL), `final`(1=확정). `daily_prices` 일봉 확정값만으로 계산하며 확정 스냅샷은 덮어쓰지 않는다. 히스테리시스는 직전 스냅샷의 phase를 읽는다. `sector_rotation.py`가 `/sector-rotation` 호출 시 생성(5분 캐시, 하루 1행 세트).

2026-12-05부터 공식 업종은 `data/krics-map.js`(KRICS 2026-10-30, 2,562종목·9섹터/24산업그룹)를
사용한다. 기존 `sector_rotation_daily`는 보존하고 현재 응답은 동일 열 계약의
`sector_rotation_krics_daily`에 저장한다. 과거 수익률도 이 분류표로 재집계하며 당시 구성 복원이 아니다.
기존 `market_temp_industry_rank`는 보존하고 KRICS 표본 업종 순위는
`market_temp_krics_industry_rank`에 별도15일 보존한다. 원본 분류·종목코드 매핑과 갱신 절차는
[공통 업종 분류](INDUSTRY_CLASSIFICATION.md)를 따른다.

### 2.21 `market_temp_snapshot` — 증시온도 일별 구성값(검증용, 2026-10-04)

하루 1행(약 4KB). `date`(PK), `score100`, `axes_json`, `components_json`(10개 지표 원값·점수), `breadth_json`(전종목 등락 종목 수), `updated_at`. 거래일에 3~15분 주기 계산이 같은 날짜 행을 덮어써서 장 마감 뒤 마지막 값이 남는다. 800일 보관. 지표별 예측력을 과거로 검증하려고 만들었다(`scripts/analysis/`).

2026-10-16부터 화면의 `score100`/`recentDays[].score`는 수급·가격 방향 점수다. 과거 `market_temp_daily.score100`은 같은 이름으로 예전 위험 혼합식 값이 남아 있어, 응답 이력은 `components_json`이 있는 날짜만 현재 식으로 다시 계산한다. 스냅샷이 없는 날짜는 점수를 비워 서로 다른 식의 점을 한 그래프에 섞지 않는다. 기존 `temp`·원점수 필드는 호환을 위해 그대로 보존한다.

### 2.22 `night_futures_close` — 야간선물 마감값(검증용, 2026-10-04)

`date`(PK, 야간장이 끝난 아침의 한국 날짜), `night_close`·`night_ts`(오전 6시 이전 마지막 분봉), `bars`(그 구간 분봉 수 - 자료 완전성 확인용), `day_close`·`day_ts`(직전 주간선물 마지막 분봉), `updated_at`. 화~토 오전 6~9시 계산 주기에 기록한다. `future_chart_minute`는 1500봉만 읽혀 며칠 뒤 마감값이 사라지므로 따로 보관한다.

### 2.24 `morning_briefing` · `morning_briefing_runs` — 시장 브리핑 스냅샷과 실행 이력(2026-10-23)

`morning_briefing`: 국내 거래일(`target_date` PK, KST)당 1행. `status`(`final` 확정 / `pending` 미확정·재시도 중 / `failed` 장 마감 전까지 못 만듦), `snapshot_json`(미국 5지표·원/달러 등락률과 기준일·야간선물 최종 봉·신호 합계·구간·통계 문구·미국 휴장 표기), `us_session_date`, `scheduled_at`(그날 07:00), `first_confirmed_at`(최초 확정 시각, 정정해도 불변), `revised_at`·`revision`·`revisions_json`(정정 시각·횟수·사유·이전 판정), `attempts`·`last_attempt_at`·`next_retry_at`·`last_error`(복구용). 시각은 KST 문자열. `final` 행의 본문은 `morning_briefing.revise()` 외에는 바뀌지 않는다. 400행 보관.
`morning_briefing_runs`: 시도(`scheduled`/`manual`/`revise`)마다 1행 `target_date`·`started_at`·`finished_at`·`trigger`·`outcome`·`detail`, 600행 보관. 입력은 `future_chart`(SP500_INDEX·NASDAQ_INDEX·DOW_INDEX·SOX·VIX·USDKRW·KOSPI200_DAY·KOSPI200_NIGHT 일봉)를 읽기만 한다. `ohlc_snapshot.db` 안의 테이블이라 DB 파일 수와 백업·정리 대상은 늘지 않는다.

### 2.25 `ai_comments` · `ai_comment_history` · `ai_comment_runs` — AI 시장 코멘트(2026-10-23)

`ai_comments`: 카드(`slot` PK)당 1행 = 지금 화면에 낼 확정 코멘트. `status`(ok/none), `text`(검증 통과분만), `trade_date`(만든 때의 국내 기준 거래일), `data_asof`(근거 데이터 기준일), `state`·`sig`(만들 때의 시장 상태/재생성 서명), `current_state`·`current_sig`·`checked_at`(가장 최근 점검 때 상태 - `current_state`가 `state`와 반대 극이거나 `__missing__`이면 조회 API가 숨김), `facts_hash`, `angle`(쓴 관점), `model`, `prompt_version`, `run_id`, `generated_at`. 한 번 만든 문장은 같은 서명에서는 바뀌지 않는다.
`ai_comment_history`: 통과한 코멘트 전부(slot·trade_date·text·angle·sig·state·data_asof·generated_at·model·similarity). 최근 14일을 프롬프트에 넣어 반복을 막고 관점 사용 이력으로 쓴다. 120일 보관.
`ai_comment_runs`: Groq(GAS) 호출 묶음 1회당 1행 `group_name`·`trigger`·`started_at`·`outcome`(ok/partial/rejected/failed)·`calls`·`slots_requested/accepted/rejected`·`prompt/completion/total_tokens`·`latency_ms`·`model`·`error`. 일별 호출량·토큰 상한 계산과 `/health/ai-comments`의 원본. 2000행 보관. 시각은 KST 문자열. `ohlc_snapshot.db` 안의 테이블이라 DB 파일 수·백업 대상은 늘지 않는다. [상세](AI_MARKET_COMMENTS_2026-10-23.md)

## 별도 방향 성과 검증용 `hour_validation.db` (2026-10-09)

별도 SQLite WAL/FULL/page-cache1MiB. predictions(내용해시PK·불변verdict/압축snapshot/원시지표), outcomes(prediction_id유일·불변평가), observations(시간/가격별KIS J체결), attempts(재시도), metadata(최초이관). UPDATE/DELETE 차단으로 과거 예측/결과를 보호한다. 초기 기존JSONL은 원본바이트archive 후 v6만 멱등이관, 기존회전파일도 유지. DB와WAL512MiB 도달시 신규기록 실패를 노출하며 기존행은 삭제하지 않는다. 기존장외maintenance에서 무결성검사/최근7개백업, 재배포는.py만복사해DB보존. 복구/정책 상세 [명세](HOUR_DIRECTION_VALIDATION.md).

## 3. `news_momentum.db`

경로: `scripts/cloud-vm/news_momentum.db` (VM 로컬) · 스키마 정의: `news_momentum.py:23-96` · 연결: `get_conn()` — `timeout=5`, `row_factory=sqlite3.Row`, `PRAGMA journal_mode=WAL`, `synchronous=NORMAL`, `foreign_keys=ON`, `busy_timeout=5000`, `temp_store=MEMORY`.


### ERD

```mermaid
erDiagram
  news_topics {
    INTEGER id PK
    TEXT stock_code
    TEXT stock_name
    TEXT topic_name
    TEXT keywords_json
    INTEGER query_version
    TEXT status
    TEXT sentiment
    INTEGER positive_count
    INTEGER neutral_count
    INTEGER negative_count
    INTEGER previous_7d_count
    REAL change_rate
    TEXT momentum_status
    TEXT representative_urls_json
    TEXT first_seen_at
    TEXT last_seen_at
    INTEGER total_count
    INTEGER count_7d
    INTEGER count_30d
    TEXT created_at
    TEXT updated_at
  }
  news_topic_daily {
    INTEGER id PK
    INTEGER topic_id FK
    TEXT stock_code
    TEXT date
    INTEGER news_count
    INTEGER positive_count
    INTEGER neutral_count
    INTEGER negative_count
    REAL search_interest
    TEXT created_at
  }
  datalab_trends {
    INTEGER id PK
    INTEGER topic_id FK
    INTEGER query_version
    TEXT start_date
    TEXT end_date
    TEXT time_unit
    TEXT trend_json
    TEXT fetched_at
  }
  news_stock_coverage {
    TEXT stock_code PK
    TEXT stock_name
    TEXT requested_start_date
    TEXT actual_start_date
    TEXT actual_end_date
    INTEGER backfill_days
    INTEGER backfill_complete
    INTEGER fetched_articles
    INTEGER news_api_calls
    TEXT updated_at
  }
  news_topics ||--o{ news_topic_daily : "topic_id (ON DELETE CASCADE)"
  news_topics ||--o{ datalab_trends : "topic_id (ON DELETE CASCADE)"
```

### 3.1 `news_topics` — 종목별 반복 이슈

`UNIQUE(stock_code, topic_name)`. 감성 집계(`positive_count`/`neutral_count`/`negative_count`), 모멘텀 상태(`momentum_status`: `new`/`expanding`/`declining`/`persistent`), 활성 여부(`status`: 기본 `'active'`)를 담는다. 근거 없는 행은 감성 카운트가 `NULL`로 남고 임의로 0건 처리하지 않는다(`API_REFERENCE.md` `/news-momentum/{code}` 참고).

### 3.2 `news_topic_daily` — 이슈별 일별 기사 수 + 검색관심도

`UNIQUE(topic_id, date)`, `topic_id`는 `news_topics(id)`를 `ON DELETE CASCADE`로 참조 — 이슈가 삭제되면(정리 스크립트 등) 일별 행도 자동 삭제된다. `search_interest`는 NAVER DataLab 상대지수.

### 3.3 `datalab_trends` — DataLab 검색어 트렌드 원본 응답

`topic_id`가 `news_topics(id)`를 `ON DELETE CASCADE`로 참조. `query_version`으로 검색어 조합이 바뀔 때 이전 트렌드와 구분한다.

### 3.4 `news_stock_coverage` — 종목별 90일 백필 진행 상태

| 컬럼 | 설명 |
|---|---|
| stock_code | PK |
| requested_start_date / actual_start_date / actual_end_date | 요청 시작일 vs 실제 도달일 |
| backfill_complete | 1,000건 한도로 90일 경계에 못 닿으면 0 |
| fetched_articles, news_api_calls | 배치 예산 소진 여부 판단용 |

화면의 "데이터 기준일"/"최근 90일 뉴스 백필 완료/부분" 표시는 이 테이블 값을 그대로 쓴다.

### 3.4.1 핵심어 스냅샷 (2026-11-13)

`news_stock_coverage.keyword_cloud_json` nullable TEXT를 기존 `create_schema`의 멱등 마이그레이션으로 추가한다. 기사 본문·HTML은 보관하지 않고 관련성 확인된 제목 핵심어의 7/30일 건수·최대40개 핵심어·대표 기사 제목/URL/날짜(각 최대5건)만 저장한다. 종목별 한 JSON을 교체하며 미검증 과거 집계와 합치지 않는다. 대표 기사 메타데이터는 발행일 기준20일, 집계 스냅샷은30일 보관하며 읽기/기존 prune 양쪽에서 만료를 적용한다. 신규 필드가 없는 DB도 기존 API는 `keywordCloud:null`로 호환한다. 배치는 이 필드가 없는 종목을 재집계하되 기존 커서·예산을 초기화하지 않는다.

### 3.5 인덱스

`idx_news_topics_stock_code`, `idx_news_topics_stock_status(stock_code, status)`, `idx_news_topics_last_seen`, `idx_news_topic_daily_topic_date(topic_id, date)`, `idx_news_topic_daily_stock_date(stock_code, date)`, `idx_datalab_trends_topic_fetched(topic_id, fetched_at)`.

### 3.6 Feature Flag / 예산

`.env`의 `NEWS_MOMENTUM_ENABLED=0`이면 이 DB를 열지 않고 `enabled:false`를 반환한다. 배치 예산은 네이버 검색 API(일 22,000회/월 680,000회, `/naver-news`와 공유)와 DataLab(일 900회)로 이원화되어 `news_momentum_cursor.json`(VM 로컬 상태 파일, DB 아님)에 KST 일·월 단위로 누적된다.

---

## 4. 기타 SQLite 캐시 파일

### 4.1 `domestic_news.db` — 국내 일반뉴스·DART 공시

경로: `scripts/cloud-vm/domestic_news.db` · 스키마 생성: `domestic_news._connect()`.

| 컬럼 | 설명 |
|---|---|
| `item_key` | canonical URL 또는 제목의 SHA-1, PK |
| `title`, `link`, `description` | 제목·원문 링크·설명 |
| `pub_date`, `source` | 발행 시각·매체 |
| `category`, `kind` | 실적/공시/시장 등 분류 및 항목 종류 |
| `stock_code`, `stock_name`, `relevance` | 종목 연결·관련도 |
| `fetched_at` | 수집 epoch 시각 |

`/domestic-news`, `/earnings-calendar`, 관심종목 주간공시가 사용한다. 같은 제목/URL은
`item_key`로 합치며, DART 원문 자체를 저장하는 DB가 아니라 화면에 필요한 공시 메타데이터
캐시다. 국내시장 선택 시 국내 일반뉴스와 DART 공시를 기준으로 사용한다.

### 4.2 `us_news_cache.db` — 미국 종목·글로벌 뉴스 메타데이터

경로: `scripts/cloud-vm/us_news_cache.db`(환경변수 `US_NEWS_CACHE_DB`로 대체 가능) ·
스키마 생성: `news_aggregator._cache_connect()`.

`us_news_cache(symbol, link, title, pub_date, source, provider, sentiment_json,
published_ts, fetched_at)`와 `us_news_cache_meta(symbol, fetched_at)`를 둔다.
기사 본문·HTML·이미지는 저장하지 않고 제목·출처·발행시각·원문 링크·감성 메타데이터만
보관한다. 종목뉴스 기본 TTL은 30분, 일반뉴스 메모리 캐시 TTL은 5분이다. Alpha Vantage,
Finnhub, Google News RSS, Naver fallback 결과가 같은 캐시 정책을 공유한다.

### 4.3 `us_analysis_cache.db` — 미국 종목 분석 캐시

경로: `scripts/cloud-vm/us_analysis_cache.db`(환경변수 `US_ANALYSIS_CACHE_DB`로 대체 가능).
테이블 `us_analysis_cache(symbol TEXT PRIMARY KEY, payload_json TEXT NOT NULL,
fetched_at INTEGER NOT NULL)` 하나를 사용한다. `/us-analysis/{symbol}`에서 Finnhub
기업 프로필·분석 데이터를 재사용하며 분석 캐시 TTL은 6시간, 프로필 메모리 캐시 TTL은
24시간이다. 키가 없거나 공급자가 실패하면 빈/부분 응답으로 폴백하며 API 키를 저장소에
기록하지 않는다.

### 4.4 `fx_koreaexim.db` — 한국수출입은행 일별 고시환율 (2026-10-11)

경로: `scripts/cloud-vm/fx_koreaexim.db`(gitignore `*.db`, 백업 대상 아님 - 사라지면 최근 380일을 다시 수집).
`fx_rates(rate_date, cur_unit, cur_code, unit, cur_nm, deal_bas_r, ttb, tts, bkpr, kftc_deal_bas_r, kftc_bkpr, yy_efee_r, ten_dd_efee_r, fetched_at; PK rate_date+cur_unit)` - 값은 API의
쉼표 문자열을 숫자로 바꿔 **기준 단위 그대로** 저장(`cur_unit`이 `JPY(100)`이면 100단위). `fx_dates(rate_date PK, status DATA|EMPTY|WEEKEND, rows, checked_at, final)` - 날짜별 조회 결과로
과거 날짜를 다시 호출하지 않는다(같은 날의 빈 응답은 `final=0`, 다음 날 확정). `fx_meta(key, value)` - `last_check_at`·`last_success_at`·`last_error`·`quota_blocked_date`·`calls:YYYY-MM-DD`(일일 호출 수).
쓰기는 `fx-koreaexim-poll` 스레드 하나, 읽기는 `/fx-rates`·`/fx-rates/history`. 인증키(`KOREAEXIM_API_KEY`)는 이 DB에 저장하지 않는다. [FX_KOREAEXIM.md](FX_KOREAEXIM.md).

---

## 5. 파일 기반 캐시(JSON, VM 로컬)

`ohlc_snapshot.db`로 전부 이관되지 않은 배치 결과는 여전히 JSON 파일로 캐시되며 `main.py`가 파일 mtime/크기 변경 시에만 재파싱한다.

| 파일 | 채우는 스크립트 | 소비하는 라우트 |
|---|---|---|
| `investor_flow_cache.json` | `batch_scan.py`(하루 1회) | `/investor-flow-batch` |
| `fundamentals_cache.json` | `batch_scan.py`(하루 1회), 이후 `migrate_fundamentals.py`로 SQLite 이관 진행 중 | `/fundamentals-batch`, `/fundamentals/{code}` |
| `daily_scan_cache.json` | `daily_scan.py`(하루 1회) | `/daily-scan-batch`(패턴/눌림목/투자시그널) |
| `week52_cache.json` | `week52_scan.py`(하루 1회) | `/week52-batch` |
| `strategy_scan_cache.json` | `strategy_scan.py`(하루 1회) | `/strategy-scan-batch` |
| `weekly_report_cache.json` | `main.py` 주간 리포트 생성 | `/weekly-report`의 주간 스냅샷 재사용 |
| `hour_candidate_checks.jsonl` / `.1` | `hour_candidates.py` 수동 확인 때 입력·결과 기록 | 후속 전진 검증용. 선택 방향 확인의 directionModelVersion·directionVerdict와 원본 입력도 포함. v6 방향 기록은 objective:direction·기준체결가referencePrice와 목표/손절null이며 전일거래량을 수집하지 않는다. 각 파일 최대 약 5MB 회전(최대 두 파일), IP·인증·주문정보 없음, 저장 실패는 `recorded:false`. DB 테이블 추가 없음 |
| `latency_monitor.log` | `latency_monitor.py`(5분 주기) | `/health/latency` |
| `news_momentum_cursor.json` | `news_momentum_scan.py` | 배치 자체(전종목 이어달리기 커서 + API 호출 예산 누적) |

이 파일들은 이 git 저장소에는 없다(VM 로컬 생성물, `.gitignore` 대상).

---

## 6. 파일 기반 정적 데이터 (`data/`, `window.XXX` 규약)

프론트엔드는 별도 DB 없이 저장소에 커밋된 정적 `.js` 파일을 "읽기 전용 참조 테이블"처럼 쓴다.

| 파일 | 전역 변수 | 사실상의 스키마 | 갱신 |
|---|---|---|---|
| `data/krx_map.js` | `window.KRX_MAP` | `{ [종목명]: 코드6자리 }` | 수동 |
| `data/wics-map.js` | `window.WICS_MAP` | `{ [코드]: {name, sector, industry} }` | 수동 |
| `data/sectors-v3.js` | (배열 리터럴) | `[{ name, code, market }]` × 37개 섹터, 종목 중복 소속 허용 | 수동, `sectors-v3-검수표.md`로 사람이 대조 |
| `data/marketcap-codes.js` | (배열/객체 리터럴) | ETF/레버리지/인버스 코드 목록 | 수동 |
| `data/investor-flow-cache.js` | `window.INVESTOR_FLOW_CACHE` | `{ [코드]: {공매도/대차/연기금 요약} }`, `sectors-v3.js` 종목 풀만 커버 | PC 로컬 스크립트 1일 1회 → git push |

이 파일들은 GAS(`fetchSectorUniverseWithSectors_` 등)가 HTTP GET으로 텍스트째 받아 정규식으로 파싱하는 방식으로도 재사용된다(§2 아키텍처 정의서 §5 참고) — 즉 GitHub Pages가 사실상 "읽기 전용 API 서버" 역할도 겸한다.

---

## 7. 백업/보존 정책

- `backup_sqlite.py`: 장외 유지보수에서 삭제 전 `news_momentum.db`를 `backups/`에 원자적 백업하고 무결성 검사 후 **최근 7개만 보관**한다. 대용량 `ohlc_snapshot.db`의 배포 직전 백업은 I/O 병목 이력 때문에 비활성화되어 있다.
- `news_momentum.db`는 `RETENTION_DAYS = 90`(`news_momentum.py:20`) 기준으로 `maintenance.py`가 장외 시간에 `news_topic_daily`와 종료된 이슈의 오래된 DataLab 원본을 삭제한다.
- `volume_profile_daily`는 `maintenance.py`와 API 요청 경로가 200일 이전 행을 삭제한다. 운영 SQLite는 장외 유지보수 때 대상 DB별로 WAL 체크포인트와 `PRAGMA optimize`를 실행하며, 온디맨드 뉴스 캐시는 자체 TTL·UPSERT 정책으로 관리한다.
- 앱 로그는 최근 10,000줄만 유지한다. 주말 장외 유지보수에는 root 권한이 필요한 VM OS 정리도 비대화식 `sudo -n`으로 수행한다: 현재 syslog 계열 파일은 0바이트로 만들고, `/var/log` 바로 아래의 회전·압축 로그를 삭제하며, systemd journal은 14일·500MB 상한으로 vacuum한다. 권한이 없으면 유지보수를 실패 처리해 날짜 마커를 남기지 않고 다음 회차에 재시도한다.
- `verify_news_momentum_db.py`가 배포 검증 단계에서 `news_momentum.db`의 무결성/커버리지를 점검한다.
- GAS `CacheService`는 자체 만료(TTL) 외 별도 백업이 없다 — 애초에 재생성 가능한 캐시이므로 보존 대상이 아니다.

## 8. 마이그레이션 이력 (코드 근거 기준)

| 시점(주석 기준) | 변경 | 처리 방식 |
|---|---|---|
| (버전 미상) | `future_prices`에 `oi`/`oi_change` 컬럼 추가 | `_ensure_column()`(`db_schema.py:142-148`)로 `ALTER TABLE ADD COLUMN` |
| 2026-07-20 | `investor_trend_daily`를 코스피 단일 시장→다중 시장으로 확장, PK를 `date`→`(market, date)` 복합키로 변경 | `_migrate_investor_trend_market()`(`db_schema.py:150-174`) — SQLite가 PK 변경을 지원하지 않아 테이블 RENAME→재생성→INSERT SELECT→DROP 방식, 기존 행은 전부 `'KOSPI'`로 태깅(재수집 가능한 데이터라 유실 부담 없음) |
| (버전 미상) | `fundamentals_cache.json` → `fundamentals` 테이블 | `migrate_fundamentals.py`(증분) |
| (버전 미상) | `investor_flow_cache.json` → `investor_summary` 테이블 | `migrate_investor_summary.py`(전량) |

`create_schema(conn)`(`db_schema.py:177-182`)가 `CREATE TABLE IF NOT EXISTS` 실행 후 위 두 마이그레이션 헬퍼를 매번 호출하므로, 스키마는 기동 시점마다 최신 상태로 자체 수렴한다(idempotent).

## 9. 알려진 이슈

- **동시 쓰기 스레드 다수 vs 단일 SQLite 파일**: `ohlc_snapshot.db`에 최대 7개 백그라운드 폴러 + 요청 핸들러가 동시에 쓴다. WAL/busy_timeout으로 파일 잠금 충돌은 해소되지만, `future_chart_minute`의 `KOSPI200_NIGHT` 심볼처럼 **서로 다른 두 폴러가 같은 키를 다른 값으로 upsert**하는 논리적 충돌은 스키마·동시성 설정만으로 막을 수 없다(`ARCHITECTURE_SPEC.md` §2.3.2, `SOURCE_CODE_SPEC.md` §6.2 참고).
- **JSON 캐시와 SQLite의 이원화가 진행 중**: `fundamentals`/`investor_summary`는 SQLite로 이관됐지만 `daily_scan_cache.json`/`week52_cache.json`은 여전히 파일 기반이다 — 두 저장 방식이 당분간 공존한다.
- **운영 장기 보존 정책**: `maintenance.py`가 장외 시간에 뉴스·매물대 보존 정리를 수행한다(§6). 운영 VM에서는 `deploy_check.sh`의 유지보수 로그와 날짜 마커로 실행 성공 여부를 확인한다.

### 가상자산 탭 캐시 (2026-10-08)
새 DB 테이블 없음. `/crypto-news`는 최대100건 RSS 메타데이터를 프로세스 메모리에10분 보관하고 기존 뉴스 제목 번역 캐시를 재사용. 토큰 일봉 이력과 평균은 방문자 브라우저 메모리에1시간 캐시하며 VM에 저장하지 않음.

### 시장지표 5년 정적 이력 (2026-10-08)

`data/chart-history/*.js` / `window.MARKET_HISTORY_ARCHIVES[group]`: `{updatedAt,from,to,years,sources,series}`. 가격 선형 차트는 `[YYYYMMDD,close]`, 국내 캔들은 `[YYYYMMDD,open,high,low,close]`. SQLite 추가 없음. VM 재시작/재검색 감지 제외. [조회·갱신·용량](MARKET_CHART_HISTORY.md).

### home_session_prices (2026-10-16)
홈 미국 현물 2종·CME 선물 2종의 기존 시세 폴러 관측을 30분별로 보존. PK `(symbol,session,slot)`, `open/high/low/close`는 실제 수집 표본, `ts`는 공급자 시세 UTC 초. 같은 구간 최신 시세로 종가 갱신·고저 보존, 역순 시세로 종가 후퇴 없음. 14일 전 날짜 삭제. 새 외부 호출/스레드 없음. 야간은 별도 저장 없이 `future_chart_minute`를 읽어 집계한다.

2026-10-22 추가: `symbol='KOSPI200_NIGHT'`도 저장한다. 야간선물 실시간 틱(`night_futures_ws._upsert_tick` → `home_session_chart.record_night_tick`)을 같은 30분 구간 관측값으로 모아(구간별 10초마다 저장) 두고, 홈 야간선물 차트(`get_results`)가 **KIS 분봉(`future_chart_minute`)이 없는 구간만** 이 관측값으로 채운다(분봉 우선, 틈은 틈으로 유지). 분봉 수집이 자정 이후 멈춰 차트가 23:58에서 끊긴 사고 대응이며, 새 외부 공급자를 쓰지 않고 이미 수신 중인 같은 KIS 틱만 쓴다.



## futures_flow_observations (2026-11-13)

기존 ohlc_snapshot.db의 전용 경량 관측표. `session TEXT`, `observed_ts INTEGER`, `foreign_net/institution_net/individual_net INTEGER NOT NULL`; PK(session,observed_ts). 단위는 누적 순매수 **계약**, 현물 investor_trend의 억원과 혼합하지 않는다. 실제 새 조회시각을 INSERT OR IGNORE·14일 보존, 기존 폴러/SQLite트랜잭션 사용. 한국거래일08:45~15:45 KST·동일날조회·60초이내·stale=false만저장. 역사적 체결이 아닌 서버관측이며 과거구간을 복원/제로기준 초기화하지 않는다. 재시작 시 유지한다.

## futures_flow_observations 단위 구분 (2026-11-30)

nullable `unit TEXT`를 SCHEMA와 `_ensure_column`으로 추가한다. 네이버 공개 투자자 동향(당일 누적 순매수 **금액, 억원**) 관측은 `'eok'`, 이전 KIS 계약 관측은 NULL(=`contracts`)이다. `get_futures_history(unit)`은 같은 단위의 가장 최근 세션만 읽어 계약과 억원을 한 차트에 섞지 않는다. 이전 KIS 행은 삭제하지 않고 보존한다. 네이버 소스는 공급자 기준일(`bizdate`)이 오늘일 때만 저장한다.

## volume_power_observations (2026-11-14)

기존 ohlc_snapshot.db의 체결강도 순위 연구 기록. `session TEXT`, `slot INTEGER`(장중 분÷5×5), `observed_ts INTEGER`(종목판 `updated_at`), `rank INTEGER`, `code TEXT`, `name`, `price`, `change_rate`, `strength REAL NOT NULL`(KIS FHPST01680000 `tday_rltv`), `trade_amount`; PK(session,slot,code). 원천은 기존 `/market-board` 국내 KIS 응답의 `volumePowerStocks`(ETF·ETN·스팩 제외) 상위 30행이며 새 외부 호출·폴러는 없다. 한국 거래일 09:00~15:30 KST·조회 120초 이내만 저장, 같은 슬롯은 처음 값 유지(INSERT OR IGNORE), 결측·비정상 강도는 행 제외, 400일 보존. 종목판이 갱신될 때(방문 또는 기존 트래픽 연동 워머)만 기록하므로 빈 슬롯은 미관측이며 0이나 직전 값으로 채우지 않는다. KRX 순위값이며 NXT 통합·체결 스트리밍이 아니다. 주문·검색기 판정에 쓰지 않는 연구 자료다(`scripts/cloud-vm/volume_power_log.py`).

## futures_flow_observations 계약 분해 (2026-11-17)

기존 session/observed_ts PK 및 foreign_net/institution_net/individual_net을 보존하고 nullable details_json TEXT를 공통 create_schema/_ensure_column으로 추가한다. JSON은 검증된 participants{foreign,institution,individual,other?}{buy,sell,net} 및 totalContracts/totalStatus/totalBasis다. 현재 관측의 3주체 net과 일치할 때만 저장하며, 중복 관측 INSERT OR IGNORE·14일보존은 유지한다. 과거행은 NULL 그대로이며 매수/매도/전체계약을 순매수에서 소급 복원하지 않는다. 신규 수집/프로세스/주문 없음.

## 2026-12-05 후속: 공통 세부 섹터·15분 장중 관측

현재 국내 표시 업종은 `data/site-sector-map.js`(9Pay 사업분야,2026-12-05)다. 공식KRICS는
원본·officialSector/officialIndustry로 보존한다. 로테이션/시총지도/전략검색/종목판은 공통 분류를
사용하고 과거 계산 후보·WICS 비교군·숫자는 그대로다. `sector_rotation_business_daily`와
`market_temp_business_industry_rank`는 이전 테마/KRICS 이력을 보존하는 별도 네임스페이스다.
`market_day_flow(date,slot,observed_at,payload)`는PK(date,slot),15분 구간의 첫 실제 관측,90일 보존.
`GET /market-temp` 및 `?date=`의 `dayFlow={date,intervalMinutes:15,rows:[{slot,time,observedAt,breadth,investors}],note}`로
제공한다. 시장 폭은 성공한 당회 수집만, 수급은 당일15분 이내 서버 관측만 쓰며 구간을 소급 생성하지 않는다.
자세한 분류/표와 갱신 제약은 `docs/INDUSTRY_CLASSIFICATION.md`, `docs/SITE_SECTORS.md`.

`press_rss.db`(2026-12-19, 연구 전용, 공개 API 없음): `articles(source,title_key,title,url,published,day,section,fetched_at)`, PK(source,title_key). 한국경제·매일경제·머니투데이·이데일리 공식 RSS의 제목·링크·발행시각만 30일 보관하고 본문·요약은 저장하지 않는다. 수집은 `press_rss_archive.py`(systemd 매시 7분)이며 상태는 `press_rss_archive_status.json`.
