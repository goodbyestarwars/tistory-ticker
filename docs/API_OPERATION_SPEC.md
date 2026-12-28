# API 운영 명세서 — `goodbyestar.cloud`

작성일: 2026-08-17 · 운영 기준 커밋: `0f18642` (`origin/master`)

이 문서는 `scripts/cloud-vm/main.py`의 FastAPI 운영 경계를 정리한다. 필드별 상세 응답은
루트 `API_REFERENCE.md`, 시스템 배포·호출 흐름은 `ARCHITECTURE.md`와
`docs/ARCHITECTURE_SPEC.md`, 저장 데이터는 `docs/DB_SPEC.md`를 기준으로 한다.

## 1. 운영 주소와 프로토콜

증시온도 갱신(2026-10-23 개정)은 **시장 브리핑(국내 거래일 07:00 서버 확정, `/morning-briefing`)과 장중 레인을 분리**한다. 장중은 요청 경로 재수집 없이 `/market-temp`·`/domestic-market-indicators`·`/theme-flow`의 기존 캐시와 `/futures?stored_only=true`의 저장 자료를 읽으며, 국내 지표 1분·요약/섹터 2분·체크포인트 5분(장중 09:00~15:30), 마감 후 후속 10분(15:30~16:30), 그 뒤·휴장일 중지, 해외·원자재·가상자산·금리는 별도 5분(거래일)/15분(휴장·마감)/30분(주말 휴장창), 숨김·오프라인 중단·실패 시 최대 10분 재시도다. 원본 폴러 주기·VM 스레드·수집 예산은 변경하지 않았다(브리핑 스레드 1개 추가, DB 읽기 위주). 상세 `docs/MARKET_BRIEFING_AND_LIVE_2026-10-23.md`. futures 저장 모드는 기본 모드와 캐시가 분리되며 `X-Market-Read-Mode: stored`로 적용 여부를 확인한다.

| 항목 | 값 |
|---|---|
| Base URL | `https://goodbyestar.cloud` |
| REST 문서 | `https://goodbyestar.cloud/docs`, `/openapi.json` |
| 헬스체크 | `GET /health` |
| 지연 모니터 | `GET /health/latency?lines=50` |
| WebSocket | `wss://goodbyestar.cloud/ws/quotes`, `wss://goodbyestar.cloud/ws/economic-news` |
| 실행 형태 | FastAPI + Uvicorn, VM systemd 서비스 |
| 배포 | `master` push 후 VM 자동 배포, 약 5분 내 반영. FastAPI 재시작·검색 스캔 재실행은 `scripts/cloud-vm/`·`data/`가 바뀐 커밋에만(js/css만 바뀐 커밋은 재시작 없음) |

REST 성공 응답은 일반적으로 다음 envelope을 사용한다.

```json
{
  "success": true,
  "updatedAt": "2026-08-17T06:00:00+00:00",
  "data": {}
}
```

`updatedAt`은 응답 생성 시각이며, 실제 데이터 수집 시각은 각 데이터의 `updated_at`,
`asOf`, `scannedAt`, `fetchedAt` 같은 필드를 따로 확인한다. OAuth redirect와 일부
레거시 경로는 이 envelope을 사용하지 않을 수 있다.

## 2. 인증과 CORS

### 2.1 서버 간 비공개 API

GAS에서 VM을 호출하는 배치·프록시 경로는 다음 헤더가 필요하다.

```http
X-API-Key: <VM_API_TOKEN>
```

토큰 값은 문서·소스·프론트에 기록하지 않는다. GAS에서는 Script Properties의
`KIWOOM_VM_TOKEN`, VM에서는 환경변수 `API_TOKEN`으로 관리한다.

대표 비공개 경로:

`/quote`, `/ohlc/{code}`, `/naver-news`, `/investor-flow-batch`,
`/fundamentals-batch`, `/fundamentals/{code}`, `/daily-scan-batch`,
`/strategy-scan-batch`, `/week52-batch`.

### 2.2 브라우저 공개 API

시세·시장판·뉴스 조회 경로는 별도 API 키 없이 호출한다. 브라우저 CORS 허용 Origin은
`https://ghlee.tistory.com`이며 GET 중심으로 운영한다. CORS는 브라우저 정책이지
서버 간 호출 방화벽이 아니므로, 공개 경로는 서버 간 요청을 완전히 차단하지 않는다.

### 2.3 Google 사용자 세션

관심종목과 개인 카드 설정은 Google OAuth 로그인 후 HttpOnly·Secure 세션 쿠키로 인증한다.
`/watchlist`, `/watchlist/disclosures`, `/sector-cards/me`, `/top-picks/me`는 로그인 세션이 필요하다.
`GET /watchlist`와 공시 조회의 사용자 목록 읽기는 SQLite 읽기 전용 연결로 세션 sub에 해당하는 사용자 ID와 기존 설정을 SELECT한다. 사용자 생성·프로필 갱신을 위해 UPSERT하지 않으며, 신규 로그인 계정의 빈 목록 조회도 쓰지 않는다. 최초 사용자 생성·설정 저장은 기존 PUT 경로가 담당한다. 야간 스캔의 쓰기 잠금이 목록 조회를 막지 않도록 이 경계를 유지한다.
공용 카드 설정의 PUT은 Google 관리자 허용목록과 `X-API-Key`를 함께 확인한다.

## 3. 엔드포인트 운영표

### 3.1 상태·인증·사용자 설정

| Method | Endpoint | 인증 | 운영 역할 |
|---|---|---|---|
| GET | `/health` | 없음 | 서비스 상태와 배포 가드 버전 + `deployedCommit`/`deployedCommitShort`(VM이 처리한 master 커밋), `deployRecordedAt`(그 기록 시각), `processStartedAt`(FastAPI 시작 시각 - 이 값이 기록 시각보다 뒤면 그 커밋의 VM 코드가 실행 중) |
| GET | `/health/load` | 없음 | VM 부하 스냅샷: loadAvg, 메모리·스왑(MB), FastAPI 스레드별 누적 CPU 초(상위 12), 다른 파이썬 프로세스의 .py 이름·RSS·누적 CPU 초·경과 초(상위 10). 명령줄 인자는 내보내지 않음. 분당 20회 제한 |
| GET | `/health/latency` | 없음 | VM 지연 모니터 최근 로그 |
| GET | `/health/realtime` | 없음 | KIS·키움 실시간 공유 허브와 9Pay 읽기 전용 관찰기 상태. A/B 계약 `ruleVersion=ab70-v1`·후보 `items`·최초 충족·신호·결측·저장 오류는 [별도 명세](stock-search/scanner/NINEPAY_SCANNER_AB_2026-10-19.md). 계좌·주문 미연동 |
| GET | `/health/9pay` | 없음 | PC 신호 수신 전용 비동기 메모리 응답. 기존 `data.ninePayResearch` 계약 중 상태·순위 시각·완전성·신호 근거만 반환한다. 다른 허브 스냅샷·동기 API 스레드 풀·외부 조회를 사용하지 않는다. 신호 만료·누락 차단은 PC에서 그대로 검사한다 |
| GET | `/health/schedules` | 없음 | VM systemd 예약·최근 결과·다음 실행 및 장외 유지보수 날짜 마커의 비밀정보 없는 상태. 60초 캐시; 실제 백업 성공은 별도 무결성 로그로 확인 |
| GET | `/theme-flow` | 없음 | 국내 주요종목 "오늘 돈이 몰린 섹터" - 키움 테마(ka90001/ka90002) 등락률 상위 20개, 거래대금 순, 3분 백그라운드 행마다 `rank`·`prev_rank`·`rank_change`·`rank_basis`(직전 갱신 대비 순위 변화) |
| GET | `/morning-briefing` | 없음 | 시장 브리핑(국내 거래일 07:00 서버 확정 스냅샷) - SQLite `morning_briefing`을 읽기만 한다. 확정본 30초 캐시, 그 외 no-store. 스케줄은 FastAPI 스레드(별도 타이머 없음), `/health/schedules.internalJobs`에 상태 |
| POST | `/morning-briefing/revise` | API 토큰 | 운영자 정정(최초 확정 시각 유지, 정정 이력 기록) |
| GET | `/ai-comments` | 없음 | AI 시장 코멘트(증시온도 카드별 한 줄 해설) - SQLite `ai_comments`를 읽기만 한다. 반대 극으로 뒤집힌/오래된/입력 미수신 코멘트는 응답에서 빠지고 `hidden`에 사유. 30초 캐시 |
| GET | `/health/ai-comments` | 없음 | AI 코멘트 호출량·토큰·묶음별 마지막 성공/오류·화면에 보이는 코멘트 수. 스케줄은 FastAPI 스레드 `ai-comments`(별도 타이머 없음), `/health/schedules.internalJobs`에도 요약 |
| GET | `/money-picks` | 없음 | 증시온도 '돈이 몰린 섹터' 대표 종목의 최근 14일 기록 `{history:[{date,code,name,theme,rank,rec_price}],windowDays,recordAfter,perTheme}`. 기준가만 주며 수익률은 화면이 현재가로 계산 |
| GET | `/theme-list` | 없음 | 키움 전체 테마 목록 `{themes:[{code,name,stock_count,change_rate}],count}`(카테고리 추가 후보, 3분 백그라운드 값) |
| GET | `/theme-stocks?code=` | 없음 | 한 테마의 구성종목 `{code,stocks:[{code,name,price,change_rate}]}`. 목록에 있는 테마코드만, 3분 캐시, 시장(KOSPI/KOSDAQ) 구분 없음 |
| GET | `/binance-kr-equity` | 없음 | 바이낸스 국내주식 토큰(SAMSUNGUSDT·SKHYNIXUSDT) 참고 시세: 가격(USDT)·24시간 등락·마크가격·펀딩비·1시간 종가 48개. 국내 장 닫힘 5분/장중 30분 백그라운드, 451이면 `restricted`. 2026-09-15부터 화면은 방문자 브라우저가 `fapi.binance.com`을 직접 조회하고(CORS 허용) 이 엔드포인트는 폴백 |
| GET | `/api/circuit-breaker` | 없음 | 메인페이지 VI·사이드카 배지 캐시. `sidecar{available,active,market,triggered_at,note}`, `vi_active_count`, `vi_list[{code,name,status(active|released),triggered_at,released_at}]`(최근 발동 순 최대 10, 해제 후 5분까지), `fetchedAt`, `error`. 서버가 KIS 변동성완화장치(VI) 현황(FHPST01390000)을 거래일 08:55~15:35·15:55~20:05에 20초마다 1회 조회. 사이드카는 확인된 출처가 없어 `available=false` |
| GET | `/volume-surge-live` | 없음 | 차트검색 "거래량 돌파" 탭의 장중 사전포착 목록(서버 메모리). `items[]`는 `/pattern-scan` 패턴 행과 같은 모양(`price`=감지가, `patternDetail.status` early|moving·`pace3`·`gainSinceDetectPct`), `ranCount`(감지 후 +6% 이상 올라 제외), `expiredCount`, `active`, `updatedAt`, `intervalSec`. 평일 09:00~15:35에 30초마다 KIS 거래량·거래증가율·거래대금·상승률 순위(ETF 제외)를 읽어 "최근 3분 거래량이 전일 거래량의 3% 이상(3분 환산)이면서 등락률 +5% 이하"인 종목을 감지. 순위권 밖 종목은 놓칠 수 있음 |
| GET | `/gap-shadow` | 없음 | (2026-10-16, Issue #697) 아침 라이브 갭상승 **그림자 검색기**의 규칙·성과 요약·최근 신호. 읽기 전용, 주문·계좌 없음, 요청 제한 30/분. 응답 `rules{openObsEnd,orEnd,signalEnd,gapPct,cumVolumeRatioMin,maxStopPct,costPct}`, `summary{signals,entered,costPct,minSample,byHorizon{D0|D1|D3|D5{all|riskOk × withStop|noStop → n,enough,expectancyNetPct,medianNetPct,winRatePct,avgWinPct,avgLossPct,payoffRatio,expectancyR,reach15Pct,stoppedPct,worstNetPct,expectancyNetExTopPct}},note}`, `recent[]`(신호·진입 시각/가격, 시초 관측가, 첫 5분 고저, 손절 후보가·손절폭, 장중 MAE/MFE 관측). 기존 `openingGap`(일봉 배치)은 대체하지 않고 별도로 유지. 시초가·고저가는 순위 응답에 필드가 없어 30초 관측가이며 공식 OHLC가 아니다. 표본 15건 미만은 `enough=false`(결론으로 쓰지 않는다). 사후 리뷰 보완(2026-10-16): `summary.byHorizon`에 `complete_*`·`completeRiskOk_*`(진입 뒤 30초 관측이 장 마감까지 120초 간격 안에서 이어진 건만) 추가, `summary.observation{entryMissing,entryMissingPct,pathComplete,pathIncomplete,forwardFromSignalPrice{entered|entryMissing → D0|D1}}`(순위권 이탈로 진입이 누락된 신호와 선택 편향 점검), `summary.openObsVsOfficial`(30초 시초 관측가 대 D0 일봉 시가 차이), `runtime{date,polls,lastObserveAt,watched,statusCounts}`(오늘 이 프로세스가 본 것, 재시작 시 초기화), `rules.stopRule`(손절은 시초 범위 저가이며 실계좌 -3%·2회 확인과 다름) |
| GET | `/paper-account` | 관리자 | (2026-12-26) 검색기별 모의 계좌. 저장 파일만 읽는다. 키는 `fanLeader`, 비교용 `fanLeaderMa20`(2026-12-28). `dataDate`, `accounts{키{label,slots,rule,costPct,research,summary{value,returnPct,maxDrawdownPct,closed,open,avgPct,winPct,maxLossStreak},nextBuys[],state{positions[],trades[],skipped[],equity[]}}}`. 파일이 없으면 `status=missing`. 실주문 없음, 요청 제한 30/분 |
| GET | `/auth/google/start` | 없음 | OAuth 시작, `return_to` 선택 |
| GET | `/auth/google/callback` | OAuth state/nonce | OAuth 콜백 및 세션 발급 |
| GET | `/auth/google/me` | 세션 선택 | 로그인 상태 확인 |
| GET | `/auth/google/logout` | 없음 | 세션 쿠키 삭제 |
| GET/PUT | `/watchlist` | Google 세션 | 사용자 관심종목 조회·저장, revision 충돌 시 409 |
| GET | `/watchlist/disclosures` | Google 세션 | 관심종목 최근 7일 국내 DART 공시 |
| GET | `/sector-cards` | 없음 | 공용 증시온도 카드 설정 |
| PUT | `/sector-cards` | 관리자 + API 키 | 공용 카드 설정 전체 교체 |
| GET/PUT/DELETE | `/sector-cards/me` | Google 세션 | 개인 카드 설정 조회·저장·공용 기본값 복귀 |
| GET/PUT | `/top-picks/me` | Google 세션 | 국내 주요종목 '추가 종목' 계정 동기화(마지막 저장 우선) |

PUT 요청 본문은 JSON 객체여야 하며, revision이 오래된 경우 임의 덮어쓰지 않고 409를
반환한다. 사용자는 다시 GET한 뒤 최신 revision으로 재저장해야 한다.

### 3.2 국내 종목·분석·검색

브라우저의 정식 도메인 경로는 `skin-shell.js`의 `NineAPI`가 소유한다.
국내 시세 `domesticQuotes`는 30코드 이하 `/domestic-quotes`, 이상 `/sector-quotes`를
최대300개씩 순차 사용한다. 같은 네이버 원천·5초 캐시이며 원/주/% 단위다.
GAS `?codes=`는 실패 시 명시적 대체 경로이고 `degraded/transportSource`를 남긴다.
`time`은 조회 시각이므로 거래일로 해석하지 않으며 원천 기준일이 없으면 `dataDate:null`이다.
차트는 `/flow-chart/{code}` → GAS `?action=flowChart`(VM 일봉 파생) 순서이며
OHLC 유효성을 확인하고 대체임을 표시한다. 확장5년 조회는 기존 별도 이력 옵션을 유지한다.
전략은 공개 `/strategy-scan` → GAS `?strategyScan=1`이며 같은 저장 파일의 공개 필드만
반환한다. `scannedAt`을 보존하고 신규 스캔/공급자 조회를 실행하지 않는다.
홈 온도·방향·환율은 증시온도 페이지와 같은 VM `/market-temp`의 score100/components를 사용한다.
GAS 온도(℃)와 원천 구성이 달라 대체 점수로 쓰지 않으며 이전 온도 캐시는 재사용하지 않는다.
GAS 펀더멘털(기본정보+재무 합성), 확정 수급(KIS UN)과 GAS 수급 대체는 서로 다른 계약이므로
같은 URL로 치환하지 않는다. 인증된 batch·주문 경계도 유지한다.

| Endpoint | 인증 | 캐시/갱신 | 비고 |
|---|---|---|---|
| `/quote?code=000000` | API 키 | VM 단기 LRU | 키움 기본정보 원본 가공 응답 |
| `/sector-quotes?codes=...` | 없음 | 기존 시세 캐시·다운로드 잠금 공유 | 최대300코드·분당20회/IP, 공통 국내 시세 클라이언트의 대량 조회, GAS 장애 폴백, 새 타이머 없음 |
| `/domestic-quotes?codes=083650,006800` | 없음 | 종목별 5초·최대 300개, 다운로드 동시 1건 | 검색·호가 현재가. 최대 30코드·분당 60회/IP, 네이버 직접 조회(장외 NXT 규칙 유지), 타이머 없음 |
| `/ohlc/{code}` | API 키 | VM 단기 LRU | 국내 일봉 |
| `/ohlc-minute/{code}` | 없음 | VM 단기 LRU | 국내 분봉 |
| `/hour-direction` | 없음 | no-store | 09:05~14:30 전 선택 1종목·최근 30분 직접 확인의 양방향 규칙 가설, 후보 API와 동시 1회·IP 분당 3회 버킷 공유. 새 폴러·추가 분봉 조회 없음. v6 방향만 판단: ±3% 검사 없음, 기준체결가referencePrice·목표가격null, 전일거래량조회 제외·정상4회; 확률 null·validated:false |
| `/hour-candidates` | 없음 | no-store(전일 확정 거래량만 메모리 캐시) | 오전 09:05~09:15 수동 60분 +3% 실험 필터, 최대 24개 상세·동시 1회·IP 분당 3회. 확률 미검증, 순위 일부만 검사 |
| `/hour-direction/performance` | 없음 | no-store | v6 성과 SQL 집계·IP분당10회·외부조회0회·모델/시간/종목 분리·장외보류 별도 |
| `/hour-direction/records` | X-API-Key | no-store | 불변 원본/스냅샷/평가 근거 export·최대100행/페이지 |
| `/pbar-tratio/{code}?days=N` | 없음 | VM 5분 + SQLite(온디맨드 + 거래일 18:10 일별 수집) | 실제 체결가 매물대(화면은 2026-09-15부터 일봉 추정치 사용) |
| `/health/volume-profile` | 없음 | 실시간 | 매물대 실제 체결가 일별 수집 상태 |
| `/etf-components/{code}` | 없음 | VM 캐시 | ETF 구성종목 |
| `/foreign-flow/{code}?days=N` | 없음 | VM 5분 | 외국인·기관 일별 수급 |
| `/investor-flow/{code}?name=...` | 없음 | VM 5분 | 공매도·대차·연기금 |
| `/investor-flow-batch` | API 키 | 하루 1회 배치 캐시 | 배치 수급 요약 |
| `/fundamentals-batch` | API 키 | 하루 1회 배치 캐시 | DART 재무제표 배치 |
| `/fundamentals/{code}` | API 키 | 배치 캐시 읽기 | 종목별 DART 재무제표 |
| `/daily-scan-batch` | API 키 | VM 일일 스냅샷 | 차트 패턴·스윙 스냅샷 |
| `/strategy-scan-batch` | API 키 | VM 일일 캐시 | 전략검색 후보군 |
| `/strategy-scan` | 없음 | 같은 전략 파일 mtime 캐시·gzip | GAS와 같은 공개 projection, 분당30회/IP·원본 batch 인증 유지 |
| `/week52-batch` | API 키 | VM 일일 캐시 | 52주 신고가·신저가 |
| `/investor-trend?period=week&market=kospi` | 없음 | SQLite 백그라운드 폴러 | 코스피·코스닥 투자자 동향 |
| `/market-rank?limit=5` | 없음 | 약 30초 | 거래량·상한가·하한가 |
| `/market-board?market=domestic&tab=...` | 없음 | 시장별 단기 캐시 | 실시간 종목판·업종 TOP |
| `/order-book/{code}` | 없음 | 약 1.5초 | 호가·체결강도, 프론트 2초 폴링 |

`daily_prices`의 대파동 판정은 224거래일 미만이면 억지로 장기 추세를 만들지 않는다.
국내 2주 스윙 스냅샷의 `big_wave`, `mid_wave`, `small_wave`, 최근 이벤트와 근거는
`ohlc_snapshot.db`에 함께 저장한다.

### 3.3 시장지표·뉴스·주간 리포트

| Endpoint | 인증 | 캐시/갱신 | 비고 |
|---|---|---|---|
| `/futures?interval=day&days=90` | 없음 | SQLite 폴러 읽기 | 국내·미국 지수, 환율, 채권, 원자재, BTC/ETH. WTI·금은 Naver, 브렌트유는 KIS ICE. 원자재 행의 `source`,`source_delay`,`contract_code`,`stale` 참고 (`COMMODITY_SOURCES.md`) |
| `PUT /futures/refresh-macro`, `GET /futures/refresh-macro` | 없음 | FRED 수동 수집 요청·상태 조회 | 미국 경제 발표 11종만 백그라운드 확인. 동시 요청 합침, 서버 전체 5분 재요청 제한, 완료 후 `/futures` 캐시 무효화. 원본 장애 시 `error`·`failed` 확인 |
| `/futures/avg?symbol=BTC&days=365` | 없음 | 즉시 계산 | 지정 심볼 장기 평균·고저 |
| `/option-flow` | 없음 | 5분 폴러 | 콜·풋 옵션 수급 |
| `/kofia-market?days=30` | 없음 | VM 캐시 | 신용융자·예탁금·반대매매 보조지표 |
| `/domestic-market-indicators` | 없음 | VM 캐시, `fresh`는 관리자·서버 전용 | 국내시장 지표 |
| `/earnings-calendar?year=YYYY&month=M` | 없음 | 10분 메모리 | DART 실적공시 + 미국 실적 공급자 결과 |
| `/domestic-news?limit=50` | 없음 | SQLite/5분 | 국내 일반뉴스·DART 공시 |
| `/foreign-news?limit=30` | 없음 | 미국 공급자/5분 | 미국·글로벌 일반뉴스 |
| `/news-momentum/{code}` | 없음 | `news_momentum.db` | 외부 API 없는 종목 이슈 집계 |
| `/weekly-report`(`fresh`는 관리자·서버 전용) | 없음 | 주간 스냅샷 + 15분 메모리 | 지난 주 시장·뉴스·후보·실적 일정 |
| `/weekly-analysis` | 없음 | 거래일 단위 파일 저장본(미완성은 10분 메모리) | 휴장 화면 주간 분석: 질문·답·근거 문장(2026-12-25) |
| `/weekend-us-themes` | 없음 | 30분 메모리 | 주말 미국 뉴스 제목 기반 관심 테마·관련 종목(2026-10-04) |

2026-10-24 주간 리포트의 지수·환율 읽기는 futures의 기존 기본 모드 `stored_only=False`와
동일한 `(interval, days, symbols, stored_only)` 4개 캐시 키를 사용한다. 3개 키를 읽던
구버전에서 빈 자산이 저장될 수 있어 디스크 스냅샷 버전을 10으로 올렸다. v9는 재사용하지
않으며 다음 조회에서 한 번 재생성한다. 금융 계산식과 DB 수집 주기는 그대로다.

2026-10-25 주간 리포트는 같은 futures 경로의 `DOW_INDEX`·`SOX`도 함께 읽어
`indices`로 변환한다. 두 지수가 빠진 v10 스냅샷은 v11로 재생성한다. 휴장 브라우저는
정상 주간 값이 있으면 별도 지수 요청을 생략하며, 이전 로컬 보고서/누락값에만 기존
`/futures?interval=day&days=30&symbols=DOW_INDEX,SOX` 폴백을 사용한다.

`/futures?symbols=KOSPI200`은 선물 시장 베이시스용 KOSPI200 현물(네이버 `KPI200`, 실시간+일봉)을 명시 요청할 때만 내려주며 기본 응답에는 포함하지 않는다(2026-11-21).

시장 선택은 프론트 상태와 API의 `market`/전용 경로를 함께 사용한다. 국내시장 화면에서
미국 일반뉴스를 국내 뉴스 목록으로 섞지 않으며, 경제 종합뉴스의 속보는 별도 규칙으로
공통 거시 이벤트를 포함할 수 있다.

### 3.4 미국 종목

| Endpoint | 인증 | 캐시/갱신 | 비고 |
|---|---|---|---|
| `/us-search?q=...` | 없음 | 공급자/메모리 캐시 | 미국 종목 검색 |
| `/us-quote/{symbol}` | 없음 | 공급자별 단기 캐시 | 미국 현재가 |
| `/us-quotes?symbols=AAPL,MSFT` | 없음 | 공급자별 단기 캐시 | 관심종목용 미국 현재가 최대 50종목 일괄 조회 |
| `/us-orderbook/{symbol}` | 없음 | 요청 시 키움 REST 조회 | 미국 10단계 호가. 상세 화면에서 응답 완료 후 장중 3초·장 마감 15초 재조회, 실패 시 15초 재시도. 숨긴 화면·국내 종목 전환 시 중지 |
| `/us-options/{symbol}` | 없음 | `us_options.py`가 Cboe 지연 시세(`cdn-api.cboe.com/api/global/delayed_quotes/options/{심볼}.json`, 1.5~6MB)를 받아 요약만 캐시 | 서버 부담 최소화: 같은 종목 동시 요청 1회·전체 동시 다운로드 1건·4MB 초과 응답은 받다가 중단하고 1시간 '지원 안 함'·캐시 40종목 상한. 화면은 종목당 1회+5분 간격(숨은 탭 제외) |
| `/us-chart/{symbol}` | 없음 | 공급자 캐시 | 미국 차트 |
| `/us-news/{symbol}` | 없음 | `us_news_cache.db`, 기본 30분 | Alpha Vantage/Finnhub/Google RSS/Naver fallback |
| `/us-analysis/{symbol}` | 없음 | `us_analysis_cache.db`, 기본 6시간 | Finnhub 분석·프로필 |

미국은 국내 DART가 없으므로 미국 기업 뉴스·실적·프로필 공급자를 사용한다. 미국
실적 일정은 `/earnings-calendar`의 미국 공급자 결과로 보완하며 국내 DART와 같은 DB에
합쳐 저장하지 않는다.

미국 의회 거래는 유료 API를 서버에서 재배포하지 않는다. 미국 종목분석 화면에는 선택한
티커를 붙인 Quiver 종목별 거래 페이지와 미 하원 공식 신고자료 페이지로 연결되는 외부 링크만
표시한다. 거래 원자료·API 응답·캐시는 저장하지 않으며, 외부 페이지에서 거래일과 신고일을
직접 확인하도록 안내한다.

## 4. WebSocket 운영

### `/ws/quotes`

- Origin은 `https://ghlee.tistory.com`만 허용한다.
- 쿼리 `codes`에 국내 6자리 코드와 `US:SYMBOL`을 쉼표로 전달한다.
- 서버 인증키·외부 공급자 자격증명은 브라우저로 전달하지 않는다.
- 동시 연결 상한은 200이다.
- KIS 국내·미국 WebSocket을 우선 사용하고, 설정·실패 시 기존 키움/Finnhub 경로로
  폴백한다.
- KIS 경로는 브라우저 연결마다 KIS 세션을 열지 않는다. 프로세스 공용 허브
  (`kis_ws_hub.py`)가 KIS WebSocket 하나를 유지하고, 야간선물·주간선물·옵션 수집기와 이
  중계가 모두 여기에 구독만 한다(2026-09-14, 같은 앱키 세션끼리 충돌해 체결이 0건이던 장애).
- 국내 KIS 개별 체결 quote에는 기존 가격·누적량 필드를 유지하고 선택적 `trade` 객체
  `{time,date,price,qty,direction,directionSource,market}`를 더한다. `date`는 원본 영업일자
  (없으면 빈 문자열)이고 `qty`는 KIS `CNTG_VOL`이며
  누적량 차이가 아니다. KRX `CCLD_DVSN` 1/5는 공급자 구분(`provider`), 통합/NXT는
  같은 프레임의 최우선 호가로 판정 가능한 경우만 `estimate`, 나머지는 `unknown`이다.
  원본 이벤트 ID가 없어 동일 값 체결의 중복·누락을 확정할 수 없고, REST·키움 폴백
  quote에는 이 객체가 없다. 호가창은 2초 REST 표본을 별도로 표시한다.
- 틱이 없는 동안 15초마다 `{"type":"status","upstream":"connected|retrying","lastTickAgeSec":…}`를
  보낸다. 화면은 이것으로 "지연"을 판단할 수 있다.
- 구독 3초 뒤부터 1초마다 허브 실제 등록 여부를 보고, 바뀌면
  `{"type":"coverage","live":[…],"delayed":[…]}`를 보낸다(2026-09-14). `delayed` 종목(등록 자리 40에
  못 들어갔거나 KIS 연결이 끊긴 종목)은 서버가 주식현재가 시세(FHKST01010100, 시장 `UN`)를
  평일 07:55~20:05엔 15초, 그 외 10분 간격으로 서버 전체 한 번만 조회해
  `{"type":"quote",…,"source":"KIS REST","delayed":true}`로 대신 보낸다(`rest_quote_fallback.py`).
  화면(홈 종목판·국내 주요종목 카드·관심종목·홈 MY)은 해당 행에 "지연"을 표시한다.
- 2026-09-15부터 KIS 자리에 못 들어간 종목은 REST보다 먼저 키움 공유 허브(`kiwoom_ws_hub.py`,
  키움 WebSocket 1개)에 구독해 `{"type":"quote",…,"source":"Kiwoom WebSocket"}`(가격·대비·등락률,
  거래량 없음)으로 보낸다. 키움이 받는 종목은 `coverage.live`에 들어가고 REST 폴백을 부르지 않는다.
  구독자가 없으면 키움에 연결하지 않고, 모두 떠나면 60초 뒤 닫는다. 미검증 값은 환경변수로 둔다:
  연결당 등록 수 `KIWOOM_WS_MAX_CODES`(기본 100), 통합 종목코드 접미사 `KIWOOM_WS_CODE_SUFFIX`(기본
  `_AL`, 등록 거절 시 접미사 없이 1회 재등록). 목록이 바뀌면 `REG`를 `refresh:'0'` 전체 목록으로 다시 보낸다.
  상태는 `/health/realtime`의 `kiwoom`(로그인·등록 응답·체결 수·접미사)으로 확인한다.
- 한 연결은 국내 종목을 300개까지 요청할 수 있다. 실시간 등록은 앞 50종목까지만 하고 나머지는
  처음부터 `delayed`로 REST 폴백을 받는다. REST 폴백은 서버 전체 초당 5건으로 제한한다(KIS REST
  초당 한도를 종목판·수급 등 다른 작업과 나눠 쓰므로). 키움 폴백 경로는 50종목까지 그대로.
- 허브 상태는 `GET /health/realtime`(연결 여부, 마지막 체결 시각, 등록·누락 구독 수,
  재접속·워치독 횟수, KIS 마지막 오류 메시지)으로 확인한다. 세션당 등록 상한은 미검증이라
  `KIS_WS_MAX_REGISTRATIONS`(기본 40)로 두고, 넘치면 선물 > 종목 체결 > 호가 > 옵션 순으로 남긴다.
  옵션은 자리의 4분의 1(`KIS_WS_OPTIONS_BUDGET`, 기본 10 - 2026-09-15 20에서 축소)까지만 쓰고, 새 키가 들어갈 자리가 없을 때만
  쓰지 않는 키를 해제 프레임(tr_type `2`, KIS 공식 예제 기준)으로 비운다 - 세션을 다시 맺지 않는다.
- 연결이 끊기면 프론트가 재연결하며, 휴장 중 값이 움직이지 않는 것은 정상이다.

### `/ws/economic-news`

- Origin은 `https://ghlee.tistory.com`만 허용하고 연결 직후 시장 스냅샷을 1회 보낸다.
- 서버 공유 캐시는 4분, 브로드캐스트 수집 주기는 5분이다.
- `market` 기본값은 KST 시간대에 따라 서버가 계산하지만, 탭 선택 프론트는 선택 시장과
  다른 패킷을 표시하지 않는다.
- 속보 화면의 아날로그 스코어보드식 한 건 전환은 프론트 5초 타이머다. 5초마다 외부
  뉴스 API를 다시 호출하는 구조가 아니다.
- 속보에서 단순 지수 기사는 오탐 방지를 위해 제거 대상이며, DART/실적·거시 이벤트
  우선순위 규칙은 `main.py`의 `_build_flash_items`가 관리한다.

## 5. 오류·장애 대응

| 상태 | 의미 | 우선 확인 |
|---|---|---|
| 401 | API 키 누락/불일치 | GAS Script Properties와 VM `API_TOKEN` |
| 403/1008 | CORS 또는 WebSocket Origin 거부 | Tistory Origin, HTTPS/WSS 여부 |
| 404 | 종목·캐시 데이터 없음 | 종목코드·배치 생성 여부 |
| 409 | revision 충돌 | 최신 설정 GET 후 재저장 |
| 422 | 파라미터 형식 오류 | 코드 6자리, days/limit 범위 |
| 502 | 키움/KIS/Finnhub 등 상위 공급자 실패 | VM 로그와 공급자 키/장 운영시간 |
| 503 | 필수 환경변수·배치 캐시 미준비 | `/health`, 캐시 파일, systemd 로그 |

점검 순서는 `GET /health` → `GET /health/latency` → 해당 공개 API → 인증 API 순서로
진행한다. 공급자 장애를 프론트에서 임의의 정상값으로 채우지 않고, 응답의 null·빈 배열·
오류 상태를 유지한다.

## 6. 배포·운영 체크리스트

2026-10-20 피드 장애 대응: `deploy_check.sh`는 평일 **08:00 이상~20:00 미만 KST**에 VM 실행 경로 변경을 배포하지 않는다. pull/파일 복사/API 재시작 전에 확인하고, 보류한 커밋은 배포 SHA에 기록하지 않아 20시 이후 다음 회차에 재판정한다. 휴장일도 보수적으로 같은 평일 시간 보호를 적용한다. 정적 전용 커밋은 기존처럼 처리하며, 이 보호는 자동 배포 경로에만 적용된다. 수동 systemctl/VM 재시작에 대한 사용자 사전 승인 규칙은 별도로 유지한다.

1. 최신 `origin/master`에서 변경 범위를 확인한다.
2. Python 컴파일·JavaScript 문법 검사와 관련 UI/회귀 테스트를 실행한다.
3. `master` push 후 GitHub Pages 정적 자산 반영을 기다린다.
4. `scripts/cloud-vm/` 변경이면 VM 자동 배포 후 `/health`가 200인지 확인한다.
5. `gas/` 변경이면 GitHub Actions의 `Deploy GAS ticker-proxy`가 성공했는지 확인한다.
6. `skin.html` 변경이면 Tistory 관리자 스킨 편집기에 수동 붙여넣었는지 별도 확인한다.
7. API 응답 필드 변경 시 GAS `CacheService` 키 버전과 프론트 캐시 버전을 함께 검토한다.

## 7. 금지사항

- API 토큰·외부 공급자 키를 문서·Git·브라우저에 기록하지 않는다.
- 공개 CORS를 인증으로 오해하지 않는다.
- 휴장 상태를 임의로 이전 가격이나 가짜 실시간 값으로 채우지 않는다.
- 저장소에 VM SQLite 실데이터·뉴스 원문·API 응답 대량 덤프를 커밋하지 않는다.
- 티스토리 스킨은 고정본이라 반영 단계가 없다. 화면 변경은 GitHub Pages 반영으로 확인한다.

### /crypto-news 운영 (2026-10-08)
- CoinDesk/Cointelegraph RSS 2개만 FastAPI 요청 시 조회, 병렬2개·HTTP_TIMEOUT8초. 최대100기사의 메모리 캐시 TTL600초, 호출 limit1~50. 한국어 제목은 기존 번역 캐시/배치 재사용.
- 새 VM 타이머/프로세스/DB 없음. 콜드 요청만 잠금 대기, 기존 캐시가 있으면 다른 요청은 stale 캐시 반환. 공급자 실패는 기존 기사 유지, 빈 결과도10분 캐시해 장애 때 반복 외부 조회를 막는다.
- 프론트 전용 탭에서 뉴스5분 캐시, 시세30초 갱신은 페이지와 패널이 보일 때만 수행. 토큰 완료 일봉366개 브라우저 직접 조회·1시간 캐시·동시3종목. 365/180개 연속 완료 일봉 부족 시 평균값/참고선을 만들지 않는다.

### 시장지표 5년 이력 (2026-10-08)

`/futures`의 최대500행과 기존 수집 범위를 늘리지 않는다. 5년 자료는 `data/chart-history/*.js` 정적 자산에서 브라우저가 병합한다. API/타이머/DB 신설 없음. 국고채3년 수집만 폐쇄된 Naver HTML→KFIA103000 JSON으로 교체(58→7회,6시간 유지). [운영 절차](MARKET_CHART_HISTORY.md).

### 환율 탭 인증키 (2026-10-11)
VM `.env`(`/home/goodbyestarwars/kiwoom-api/.env`)의 `KOREAEXIM_API_KEY`(한국수출입은행 환율정보 인증키)와 선택 `KOREAEXIM_DAILY_BUDGET`(하루 호출 상한, 기본 300). 서비스 재시작 없이 다음 주기(최대 15분)에 읽는다. 키가 없으면 `/fx-rates`가 `state:no_key`. 점검은 `GET /fx-rates`의 `state`·`lastSuccessAt`. [FX_KOREAEXIM.md](FX_KOREAEXIM.md).

### 호가 장전·미수신 구분 (2026-10-21)

`order_book.py`는0원 필드가 있다는 이유만으로 정상 호가로 판정하지 않는다. 한쪽 유효 호가도 정상으로 인정하고, 운영시간 중 빈KIS응답은 키움으로 재조회한다. 양쪽 공급자 모두 빈 경우 `available:false/status:unavailable`, 장전은 `preopen`, 장외/휴장은 `closed`다. TTL1.5초·2초 폴링·프로세스/타이머/DB 구조는 그대로다. `checkedAt`은 조회시각이며 호가발생시각이 아니다. 공식시간: NXT 대상종목08:00, KRX정규호가08:30. 관련 주문/9Pay 신호 모듈은 호출하지 않는다.

### AI 시장 코멘트 운영(2026-10-23)

VM이 정량 분석한 사실 객체를 **GAS `doPost`(`?action=marketComments`, 본문 `token`=VM `API_TOKEN`)**로 보내 Groq가 문장을 만들고, VM이 검증·저장한다. Groq 키는 GAS 스크립트 속성(`GROQ_API_KEY`)에만 있으며 VM·브라우저에는 없다. GAS는 토큰을 상수시간 비교하고 프롬프트 길이·출력 토큰·하루 호출(`MARKET_COMMENTS_DAILY_CAP`, 기본 200)을 제한한다. VM 선택 환경변수: `AI_COMMENTS_ENABLED`(`0`이면 끔), `AI_COMMENTS_DAILY_CALLS`(60), `AI_COMMENTS_DAILY_TOKENS`(150000), `AI_COMMENTS_GAS_URL`(기본 운영 웹앱). 점검: `GET /health/ai-comments`(`state`가 `오류`면 `lastRun.error` 확인: `GAS 응답이 JSON 이 아님`=GAS 미배포, `GAS 오류: unauthorized`=토큰 불일치, `daily-cap`=GAS 하루 상한, `groq-failed`=Groq 키/한도). GAS 배포는 master `gas/` 변경 시 `deploy-gas.yml`. 상세 [AI_MARKET_COMMENTS_2026-10-23.md](AI_MARKET_COMMENTS_2026-10-23.md).

### 400종목 혼합 WebSocket 라우팅 (2026-10-27)

- `MAX_REQUEST_CODES=400`, 키움 한 세션 기본 구독 `KIWOOM_WS_MAX_CODES=200`(공식 허용 범위), 토스 `trade:kr` 공용 허브 2연결×100주제.
- VM 환경변수 `TOSS_CLIENT_ID`·`TOSS_CLIENT_SECRET`이 모두 설정되어야 새 경로가 켜진다. 허용 IP에 VM 공인 송신 IP 등록 필수. 앱키/시크릿은 코드·Git 기록/브라우저로 전달하지 않는다. 미설정 시 기존 KIS 우선 경로 유지.
- 주식판 요청 순서 기준 키움 앞200/토스 뒤200, 두 WS 미수신·연결장애는 공유 KIS 남은 등록 슬롯 최대24→기존 KIS REST 지연 시세 순서. 단일 호가화면과 미국 실시간은 KIS 우선. 실제 등록 수/갱신은 `/health/realtime`의 `kis`·`kiwoom`·`toss`와 브라우저 `coverage`를 비교한다.
- 토스 공식 체결 `trade:kr`은 유실 가능하고 누적거래량/매수매도 방향/등락률 미제공. 시세 표시용 가격/개별체결만 반영; 주문/신호용 틱, 거래량 누적 등에 합산하지 않는다.
- KIS 옵션 전광판은 WebSocket 대신 **30분 REST**, 코스피200 주간선물 현재가도 **30분 REST**로 조정. **2026-12-01 사용자 지시: 주간선물 현재가·분봉(네이버)은 거래일 08:45~16:10만 1분(분봉 5분), 그 밖에는 받지 않는다**(KIS 실시간 예산 무관, 네이버 원본 약 20분 지연은 그대로). KOSPI/KOSDAQ·환율/분봉 기존 스케줄 유지. 야간선물 분봉과 시장정지·VI는 실시간 입력 의존성을 보존한다(해당 KIS WS 계속 사용).
- 등록 가능 400건은 지연 보장이나 live 400 종목을 의미하지 않는다. 토스 자격증명·현장 구독거부·CPU/메모리/큐 및 장초반 부하 실측 필요.


## API 루트 브라우저 진입(2026-11-14)

`scripts/nginx-api-root.conf`를 기존 HTTPS server에 include하면 정확히 `/`만 nginx404로 처리해 기존 `9pay-unified-error-page.conf`의 공통 HTML 오류 페이지를 표시한다. 다른 API location의 proxy_intercept_errors는 끈 상태로 유지하며 JSON 오류/상태코드·인증·WS는 변경하지 않는다. nginx -t 후 graceful reload만 사용한다(kiwoom-api·거래 프로세스 재시작 없음).

### 무료 공식 발표 및 수신 상태 (2026-11-16)

기존 `/domestic-news`(종목/검색 조건 없는 시장 조회)·`/foreign-news`에 `officialItems`(동일 hours 창의 공식 발표), `sourceStatus` 배열을 추가한다. 한국은행 통화정책·경제통계/연준 통화정책 RSS만15분 memo, 외부 호출은 기존 요청·워머 경로. sourceStatus 항목은 provider/status(ok,empty,error,not-checked)/checkedAt/lastSuccessAt/articleCount/duplicateCount/latestPublishedAt이며 실제 피드 응답 기준이다. 마지막 성공은 프로세스 메모리 범위이며, 빈 피드 정상수신과 오류를 구분한다. source/providers는 반환 기사에 실제 있는 출처만 표시한다. 본문/키/환경설정 노출 없음. 신규 피드 공식 안내: https://www.bok.or.kr/static/view/popup/rss_popup.html · https://www.federalreserve.gov/feeds/feeds.htm . BLS403/인포맥스 범위 미검증으로 미연결. `test/test_free_news.py`는 캐시·실패·발행일·URL 식별·동일제목 회귀만 검증하며 운영 API를 호출하지 않는다.
