# 홈 전세계 증시 모달

사용자 지시: 한국증시/미국증시/휴장 앞에 전세계 증시 버튼, 지도 모달, 추가 지수 확인. 외부 시세 대신 키움/KIS/토스 범위에서 확인.

## 화면과 기존 기능

- skin-main의 기존 시장 전환 앞에 별도 `전세계 증시` 버튼을 추가한다. data-home-market-switch나 HomeMarketSelection에 새 값을 넣지 않아 기존 한국/미국/휴장·기억값·홈 갱신/시계는 유지한다. 버튼을 누를 때만 world-markets.js/CSS와 정적 지도 자료를 지연 로드한다. skin.html은 수정하지 않는다.
- 네이티브 dialog 모달, Esc/닫기/바깥 클릭, 포커스 복귀, 모바일 내부 스크롤·지도 좌우 스크롤. 10개 주요 지역의 지도 카드와 전체 지역 점, 지역 필터·국가/지수 선택·전체 목록. 공통 NineUI(escaping/style)·NineAPI/NineHttp(HTTP) 재사용, 외부 지도 서비스 없음. 지도 경계는 Natural Earth 공개 도형이며 시세 소스와 분리한다.
- 예시 숫자를 운영 코드에 넣지 않는다. 국가별 기준일, 서버 확보 시각, 조회 일봉/과거 자료/갱신 실패/자료 없음 상태를 표시한다. KIS 응답은 일 단위 기준일만 확인되고 지연/체결시각은 미제공이므로 실시간으로 보장하지 않는다는 문구를 지도 위와 아래에 표시한다. VIX는 변동성 지수로 상승=시장 강세로 해석하지 않는다.

## 공급자 검증과 조회 계약

- 공식 KIS frgn_code.mst.zip의 W/P 지수 코드와 `inquire-daily-chartprice`(FHKST03030100, 시장 N) 공식 샘플을 확인했다. 코드에 #이 포함된 해외지수는 urlencode로 전송한다. master의 오래된 이름과 실제 현행 명칭을 혼동하지 않도록 DAX/PSI 등은 중립 표기, 호주는 ASX200을 사칭하지 않고 실제 응답 AOI(All Ordinaries)로 표시한다.
- Oracle에서 38개 후보 응답을 확인했다(앞선 4개 해외+32개 추가 해외+국내2). 칠레는 기준일 없는 응답, 아르헨티나는 0/날짜 없음으로 미채택. 최종28개 국가·지역/36개 지수 모두 실제 양수 값과 날짜를 확인했다. 날짜는 국가별로12월15~17일 등 다르며 최신/당일이라고 일괄 표시하지 않는다.
- 국내 KOSPI/KOSDAQ는 기존 index_daily_history.peek의 source=kis 저장 일봉·최근2일로 등락률을 계산한다. 새 국내 공급자 요청이나 다른 저장 자료 혼합 없음. 해외34개는 기존 kis_client HTTP·토큰 캐시/만료 재시도 공통 함수를 재사용한다. 임의 코드/URL 입력 API는 만들지 않는다.
- 공개 `GET /world-indices`(IP30회/분)는 넓은 시장 지수만 전달한다. 기존 개별 종목/시세/계좌/주문 접근 정책은 불변. source=KIS, liveVerified=false, timePrecision=date, delayStatus=not_provided, asOfDate/receivedAt, price/changeRate, status, refreshing/completed/total/cacheSeconds.
- 열람 요청 시에만 서버 한 직렬 스레드가 갱신하며 5분 캐시를 공유한다. 해외 호출 간250ms 및 요청5초 상한. 모달 열림·탭 전경일 때만 브라우저60초 조회, 첫 갱신 중3초 진행 조회, 닫힘/숨김 시 정지. 새 상시 프로세스/타이머/백필 없음. 실제 운영 uvicorn은 단일 워커임을 확인했다.
- 기존 snapshot_io.atomic_json으로 작은 world_indices_cache.json만 원자 저장, 재시작 시 이전 값으로 구분. 실패는 이전 값/원래 날짜 유지(stale), 값/날짜/유한성/양수 검증 실패는 결측. 정상0%와 결측을 구분한다. 기준일7일 초과는 과거 자료로 표시한다. 키/토큰은 기존 서버 .env에만 있고 공개응답/로그/자료에는 넣지 않는다.
- data/world-map.js는 브라우저 정적 도형으로 VM 재시작/검색 재스캔 감시에서 제외한다. 판정/선정/매매/실계좌/Google VM 변경 없음.

## 채택 목록

| 국가·지역 | 지수 (KIS 코드) |
|---|---|
|한국|KOSPI (`KOSPI`) · KOSDAQ (`KOSDAQ`)|
|미국|S&P 500 (`SPX`) · 다우 (`.DJI`) · 나스닥 종합 (`COMP`) · 나스닥 100 (`NDX`) · 필라델피아 반도체 (`SOX`) · VIX 변동성 (`VIX`)|
|중국|상하이종합 (`SHANG`) · CSI 300 (`CH#000300`)|
|홍콩|항셍 (`HK#HS`) · 홍콩 H (`HSCE`)|
|일본|닛케이 225 (`JP#NI225`)|
|호주|All Ordinaries (`AUD#XAO`)|
|캐나다|S&P/TSX (`CAN#COM`)|
|브라질|보베스파 (`BR#BOVE`)|
|독일|DAX (`GR#DAX`)|
|프랑스|CAC 40 (`FR#CAC`)|
|영국|FTSE 100 (`GB#FTSE`)|
|대만|대만 가권 (`TW#WT`)|
|인도|SENSEX (`IN#BOMBAY`)|
|베트남|VN 지수 (`VN#VNI`)|
|인도네시아|자카르타 종합 (`ID#JK`)|
|말레이시아|KLCI (`MY#KLSE`)|
|태국|SET (`TH#BANG`)|
|뉴질랜드|NZ 50 (`NZ#NZSE`)|
|유로존|유로 STOXX 50 (`SX5E`)|
|스위스|SMI (`SW#SM`)|
|네덜란드|AEX (`NL#AEX`)|
|스페인|IBEX 35 (`SPN#IBEX`)|
|스웨덴|OMX Stockholm (`SXAXPI`)|
|덴마크|코펜하겐 20 (`DEN#KFX`)|
|벨기에|BEL 20 (`BEL#BEL`)|
|오스트리아|ATX (`ATX`)|
|폴란드|WIG (`POL#WIG`)|
|포르투갈|PSI (`PT#PSI`)|

## 검증 및 배포

- Python7건: 날짜/0/비유한/결측/현재가-일봉 불일치, 과거일, 국내 저장자료 재사용, 서버 단일 갱신/고정 목록/실시간 미확인 메타, 실패 시 이전 값, 토큰 실패와 국내 독립. 기존 HTTP/공통UI·홈 시장 계약/툴바 회귀 통과. shared-foundation CI에 연결.
- 실제 KIS 조회 표본으로 운영용 모달 모듈 로컬 렌더: 28지역/36행, 아메리카3지역/8행, Esc 닫기·포커스 복귀·기존 미국 선택 유지 확인. 배포는 master→Pages(JS/CSS/지도), Oracle(main.py/world_indices.py/배포 정적 예외). 최종 CI·운영 화면/API는 후속 기록.


## 운영 반영 확인

- PR [#1641](https://github.com/goodbyestarwars/tistory-ticker/pull/1641), 최종236b38f4, 병합918f7989. 최종 shared-foundation50053674429 regression1분59초/calendar-browser53초, offline50053674431 2분, GitGuardian 모두 성공.
- Pages50054223141 성공. 공개 skin-main/skin-shell/world-markets JS·CSS/world-map 자료5개를 병합 원본과 줄바꿈 정규화 대조해 모두 일치.
- Oracle 실제 폴더 `/home/goodbyestarwars/kiwoom-api`, HEAD/.last_deployed_sha918f7989, kiwoom-api active·2026-12-17 21:35:59 KST 시작. 이번 커밋의 정상 배포 스크립트를 /tmp의1회 실행본으로 사용(시간 보호 변경 없음, 전송 CRLF를 LF로 정규화). 기본 health/OHLC/기존 뉴스 모멘텀 검증 통과. 검색 규칙 변경 없음으로 재스캔 생략 확인.
- 실제 공개 HTTPS API에서 진행0→7→13→18→23→29→34→36을 관측, 28개 국가·지역/36개 고유 코드·36개 양수 가격/기준일/source KIS/liveVerified=false/timePrecision=date/delayStatus=not_provided 확인. 예시·다른 공급자 자료 없음.
- 운영 Edge 홈에서 전세계 증시→한국증시→미국증시→휴장 순서, 모달 열림, 28지역36행, 실시간 미보장/5분 캐시 안내 확인. 대만 선택 시 KIS12월17일 기준38,267.23/+3.80%와 확보 시각 표시, Esc 닫기·버튼 포커스 복귀·기존 미국 선택 유지 확인.
- 로컬 모바일390px: 페이지 가로 넘침0, 모달 약382px/내부본문376px, 지도만920px 좌우 스크롤, 선택 한국 중앙 배치(scrollLeft214px)·목록1열 확인. 운영 전체국가 시세 제공의 지속성·지연시간은 이 표본으로 보장하지 않는다.


## 국기 보완

기존 주요10개 외18개 국가·지역도 정적 SVG 국기를 추가한다. 상세 선택과 전체 목록에서 영문코드 대체 표시. 유로존은 EU기를 사용한다. 추가 벡터는 flag-icons(MIT, https://github.com/lipis/flag-icons), 라이선스 원문은 FLAG_ICONS_LICENSE.txt. SVG 내부 ID를 국가별로 구분해 충돌을 막고, 28개 전체 코드와 지도 자료를 대조했다. 브라우저 국기 이모지/외부 이미지 호출 없이 기존 자료에서 렌더한다.


- 국기/문구 후속 PR [#1642](https://github.com/goodbyestarwars/tistory-ticker/pull/1642): b2df8d69 → master2571e1da. CI50057041772 regression/calendar-browser/GitGuardian 성공, Pages50057574289 성공. 공개 skin-main/world-markets/world-map 파일의 새 문구와 flagCodes 확인.
- 로컬 실제 모듈 렌더에서28개 국기, 영문코드 대체0, SVG 참조 누락0 및 유럽13개/EU기 확인. 버튼은 전 세계 증시로 띄어쓰기 수정, 공통 글꼴13px·자간normal·아이콘 간격6px 유지. 운영 Edge의 스타일 수치는 확인했으나 이전 캐시 문구가 남고 이후 브라우저 제어 시간 초과가 발생해 새 화면 최종 확인은 미완료. API/Oracle 변경 없음.

## 2026-12-18 새 창 보기

- 모달 머리말 ‘새 창 ↗’에서 같은 블로그 홈 `/?world-markets=1`을 팝업으로 열고 지역·국가·지수 선택을 쿼리에 전달한다. 기존 홈 접근 정책을 통과한 뒤 공통 `world-markets.js`만 초기화하고 홈 대시보드 로더는 실행하지 않는다. 새 창은 동일한 지도/목록/갱신 기능을 화면 전체에 표시한다. 팝업 열기 성공 시 원래 모달을 닫아 중복 모달 조회를 줄이고 홈 선택은 보존한다. 팝업 차단 시 안내하며 기존 모달은 유지한다. 새 창에서 닫기/Esc는 창 종료(직접 URL 진입 시 홈 복귀)를 시도한다. 스킨 고정본·API·서버는 변경하지 않는다.
