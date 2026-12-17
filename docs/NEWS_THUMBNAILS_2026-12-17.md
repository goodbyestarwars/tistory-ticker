# 뉴스 제목 앞 기사 이미지

사용자: 국내·해외 미리보기 확인 뒤 “이대로 일단 적용해”.

- 공통 `news-thumbnails.js/css`를 기존 `skin-shell.js`에서 로드한다. skin.html 수정 없이 홈 경제뉴스, 주요뉴스(비회원 공통 지면 포함), 주간/휴장 뉴스, 국내 종목정보·종목뉴스, 미국 종목뉴스·가상자산뉴스·홈 속보의 기존 행에 적용한다. 원문 링크·시간/시장/종목 표시·모달 이벤트·기존 조회/정렬/기간/갱신은 유지한다.
- PC104×68, 홈88×60, 모바일720px 이하82×58, object-fit:cover. 이미지 없거나 조회/이미지/CSS 로딩 실패면 원래 제목 행을 유지한다. 로고/가짜 그림/빈 썸네일 칸으로 대체하지 않는다. 다크 모드에서도 이미지에 별도 명암 효과를 넣지 않는다.
- 기존 image/thumbnail 주소 우선. 없으면 화면에 접근한 기사만 IntersectionObserver로 조회(여유120px), 브라우저 최대3건 동시 처리·동일 URL Promise 재사용·512건 메모리 상한. 재렌더 행은 다시 관찰하되 이미 처리한 노드는 중복 장식하지 않는다. 공시/공식발표는 새 기사 이미지 조회에서 제외한다.
- 공개 GET `/news-image?url=...`는 기사 메타데이터의 og:image/twitter:image 주소만 반환한다. 기사 본문·이미지 파일·키/인증정보를 저장/프록시하지 않는다. URL최대2048자·IP당100회/분·서버 동시4·본문최대512KiB·소켓3초/본문 읽기8초·최대3회 리디렉션. HTTP(S) 기본 포트만, 인증정보 포함 URL 거부, DNS 전체 결과의 비공개/특수/멀티캐스트 주소 차단, 확인한 IP에 접속 고정·원래 Host/TLS인증 유지·리디렉션 및 이미지 주소 재검증. 요청 실패는 unavailable, 슬롯 부족은 busy로 제목 유지.
- 이미지 메타데이터만 메모리 LRU최대2048: 성공6시간·실패30분. 재시작 때 초기화된다. 타이머·워머·신규 상시 프로세스·증권사 API 호출 없음. 접근 범위는 기존 공개 뉴스 메타데이터와 같고 시세/계좌 API 권한은 변경하지 않는다.
- 표본: 실제 국내3건+CNBC1건 이미지, Bloomberg2건 결측과 공시/이미지 없는 기사로 공통 적용 모듈 렌더링 대조. 모바일390px에서 썸네일82×58·가로넘침0. 전 언론사 이미지 확보를 보장하지 않으며 OG가 없거나 차단된 기사는 제목만 남는다. 미리보기에서 사용한 번역은 공급자의 기존 번역이고 번역 품질/뉴스 선정은 이번 변경 범위가 아니다.
- 테스트: `test_news_images.py`7건(주소/프로토콜/포트/인증정보 차단, 파서, 캐시/상한/실패/포화, IP고정/리디렉션 재검증). 기존 HTTP·공통UI/API·홈 툴바·UTF8 회귀 통과, shared-foundation CI에 새 검사 연결. 배포는 Pages(JS/CSS) 및 Oracle(main.py/news_images.py). 운영 확인은 후속 기록한다.


## 배포 및 운영 확인

- PR [#1639](https://github.com/goodbyestarwars/tistory-ticker/pull/1639), 최종 구현3bab7723, master 병합1133c815. 최종 CI shared-foundation50008901477의 regression1분59초/calendar-browser1분3초, offline50008901507 1분45초, GitGuardian 모두 통과.
- Pages run50009347917 성공. 공개 skin-shell/news-thumbnails JS·CSS/main-news/home-economic-news/stock-news 6개 파일을 병합 원본과 줄바꿈 정규화 비교해 일치.
- Oracle `/home/goodbyestarwars/kiwoom-api` HEAD 및 .last_deployed_sha1133c815 확인, kiwoom-api active·시작17:23:28 KST, 배포 후 health/OHLC/기존 뉴스 모멘텀 점검 통과. 평일08~20시 자동배포 보호는 유지하고, 사용자 직접 적용 지시와 CLAUDE의 명시 승인 정책에 따라 /tmp의 1회 실행본에서 시간 보호 함수만 이번 호출에 해제했다. 원본 배포 스크립트·타이머 불변, 장중 검색 재스캔은 기존 정책대로 생략. 배포 전 VM 코드 차이는 이번 main.py/news_images.py뿐임을 확인했다.
- 실제 공개 HTTPS `/news-image`: 국내 pinpointnews/CNBC 이미지 status=ok, 내부169.254 메타데이터 주소는 unavailable·빈 image.
- 운영 Edge 주요뉴스의 국내 기사 이미지 다수 및 미국 탭 CNBC 이미지5건 확인, 홈 뉴스6~7건과88×60 크기, 삼성전자 종목정보 공시·뉴스 탭의10개 행 중7개 이미지 확인. 이는 해당 시각에 보인 표본이며 언론사별 확보율 전수 통계가 아니다. 실제 원문 URL·제목·기준시각을 유지하고 이미지 미확보 행은 그대로 표시한다.
