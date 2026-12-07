# 미국 23/5 현물 세션과 한미 동시간대 관측

2026-12-07 KST 적용. 주식 주문·자동매매·공식 정규장 일봉·지수 산출·breadth는 변경하지 않는다.

## 세션

Nasdaq의 2026-12-04 시행 공지와 2026-12 issuer FAQ를 기준으로 미국 동부시간
2026-12-06 21:00부터 적용한다. 야간 21:00~03:55, 03:55~04:00 세션 전환,
프리 04:00~09:30, 정규 09:30~16:00, 애프터 16:00~20:00, 점검 20:00~21:00.
주말·공휴일 및 기존 조기 종료 달력은 유지한다. 21시 이후 체결은 다음 미국 거래일에
귀속하므로 휴일 전날 밤은 닫히고 다음 날이 거래일인 휴일 저녁에는 열린다.
겨울 KST 점검 10~11시·야간11~17:55·전환17:55~18시, 서머타임은 한 시간 빠르다.

공통 시계는 `js/skin-shell.js` MarketHours.us와 `market_clock.us_equity_session`.
프론트 `open`은 기존 **정규장만 true** 계약을 보존하며 거래 가능 여부는 `trading`,
`phase`와 `tradeDate`를 사용한다. 거래시간을 실제 종목 체결 수신으로 해석하지 않는다.
기존 한국/미국 홈 자동 전환 시각과 사용자 선택은 보존한다. 한국 휴일에 미국이 실제
열려 있을 때는 미국 화면을 선택한다. 점검은 거래소 점검이며 사이트 장애 문구가 아니다.

## 공급자와 예산

기존 `foreign_futures` 폴러(30초)의 네이버 worldstock/stock 경로를 사용한다.
QQQ.O, SPY, SOXX.O는 12/7 실제 응답의 symbolCode와 OVERNIGHT·OPEN·체결 시각을 확인했다.
시간외에는 닫힌 현물지수5개 요청을 ETF3개로 대체하므로 기존 회차별 호출 예산을 늘리지 않는다.
CME 선물은 계속 수집·표시하며 기존 이력을 보존한다. 새 프로세스·폴러·유료 계약은 없다.
프리/애프터는 명시적 PRE_MARKET/AFTER_MARKET 공급자 상태일 때만 받아들이며 미수신이면
정규장 종가로 야간 가격을 만들지 않는다. 출처는 Naver이며 실제 거래 장소는 미제공이다.

실제 체결 시각이 현재 세션·거래일과 일치하고 미래가 아니며 20분 이내일 때만 저장한다.
화면은 2분 초과 체결을 지연으로 표시한다. 수신 시각은 체결 시각을 대체하지 않는다.
야간 거래량·거래대금·호가는 현재 응답에 없어서 모두 null이다. 정규장 누적 거래량을
시간외 거래량으로 복사하지 않으며 거래량이 적다고 자동 판정하지 않는다.

## 저장과 비교

기존 ohlc_snapshot DB의 `us_equity_observations`를 사용한다. UTC 분 슬롯당 종목·미국 거래일·
세션별 마지막 실제 체결1개, 원본 체결시각/서버관측시각/출처/가격을 저장한다.
반복된 체결을 새 분으로 복사하지 않으며 과거 자료를 복원하지 않는다. 보존400일.
거래량/거래대금/bid/ask는 향후 검증된 소스 확장용 nullable 열이며 현재는 채우지 않는다.
기존 home_session_prices의 KOSPI/KOSDAQ 실제 관측 시각을 재사용해 같은 DB에 보존한다.
국내 정규장 중 당일2분 이내 관측만 사용하고 별도 외부 호출은 하지 않는다.

QQQ/SPY/SOXX 야간과 KOSPI/KOSDAQ의 같은 UTC분·시각 차이60초 이내 자료만 짝짓는다.
처음과 마지막 유효 짝이 1분 이상 떨어져야 각 가격의 최초 **공통 관측** 대비 수익률과
`국내 수익률−미국 ETF 수익률(%p)`을 계산한다. 이는 현지통화 수익률 차이이며
저평가/차익거래 신호가 아니다. 표본 수·시작·끝 시각을 표시한다. 끊긴 구간은 보간하지 않는다.
정규장 마감 뒤 남는 비교는 '과거 관측 구간'이다. 도입 첫날 과거11시 자료를 생성하지 않는다.

## API와 화면

기존 관리자 전용 `/futures?symbols=QQQ,SPY,SOXX&stored_only=true`로만 ETF 자료를 제공한다.
기본 전체 응답에는 ETF를 추가하지 않는다. 새 공개 시세 API와 WS 권한 변경은 없다.
ETF 항목의 `source_at`/`source_status`와 `equity_monitor`가 sourceAt, phase, tradeDate,
ageSeconds, currentSession, observationCount, null 거래량/호가, comparisons, session_chart를 제공한다.
`session_chart`는 실제 관측으로 만든 30분 OHLC로 거래소 공식 봉이 아니다.
기존 공개 `/home-session-chart`에는 새 ETF 시세를 추가하지 않는다.

홈은 정규장에 공식 지수, 시간외에 ETF를 명확한 이름으로 표시하고 선물은 글로벌 시장지표에
보존한다. 국내/미국 화면의 공용 시장 패널 안에 ETF3개와 QQQ 대비 한미 비교를 표시하므로
모바일 시장 스와이프에도 같은 노드를 사용한다. 글로벌 시장지표에도 별도 현물 ETF 그룹을 둔다.
거래소 점검·5분 전환·체결 지연·직전 세션을 구분하며 미국 카운트다운도 같은 시계 경계를 쓴다.

## 검증과 배포

`test_us_23h_sessions.py`는 23개 시간 경계의 JS/Python 일치·휴일·DST·차기 거래일,
SQLite 중복 방지/시간 정렬/동시 비교/미수신·미제공 값/호출 예산/기존 stored-only API를 검증한다.
`test_us_23h_ui.js`는 공식 지수와 ETF 선택·점검·지연 표시·비교 수치·모바일 부모 노드를 검증한다.
기존 market_hours·futures_source_time·UTF8 검사도 별도 실행한다.

기존 home_session_chart Python 테스트와 두 홈 JS fixture 테스트는 수정 전 master에서도
동일한 실패가 있어 전체 통과로 보고하지 않는다. 실제 배포는 master→Pages와 Oracle 자동 배포를
분리해 확인하며 운영 DB 수집은 관리자 화면의 관측 수 증가로 확인한다.

12/7 배포 결과: Pages 성공, 운영 홈 PC/390px 모바일 및 글로벌 지표에서 신규 화면 확인.
실제 공급자3종목의 파서/임시SQLite 검증 통과. Oracle은 08~20시 자동 배포 보호 중이며
사용자가 **오늘20시 기존 자동 배포 유지**를 선택했다. 서버 반영 전까지 ETF는 미수신으로
표시한다. 운영 수집 확인은 아직 완료되지 않았다. 오늘 국내장 구간은 소급 생성하지 않으며
한미 동시 비교는 다음 실제 겹치는 세션에서 표본이 쌓인 뒤 표시된다.

출처: https://www.nasdaqtrader.com/TraderNews.aspx?id=ETA2026-77
https://www.nasdaq.com/docs/nasdaq-global-trading-hours-faqs-for-issuers
https://www.nasdaqtrader.com/TraderNews.aspx?id=DN2026-8
