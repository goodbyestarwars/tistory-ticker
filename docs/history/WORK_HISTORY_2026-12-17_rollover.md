# 2026-12-17 작업 이력 이관

## 2026-12-11 KST 홈 주간선물 카드: 개장 전·첫 시세 전 전일 값 회색 표시
- 목적: 사용자 지시 "주간 선물도 오픈하기 전까지는 회색으로 표시". 09:0x(네이버 지연)엔 등락·고저가가 '-'로 비었다.
- 변경: `js/skin-main.js` 개장 대기(06:00~08:45)·오늘 시세 대기일 때 전일 등락·고저가를 유지하고 `data-home-day-prev` 부여, `css/home-market-board.css` 해당 값·차트 회색. 배포: master→Pages.

## 2026-12-11 09:20 KST 분봉 차트 직전 거래일 봉 이어 붙이기
- 목적: 종목 분봉(LG씨엔에스 1분)이 오늘 봉만 그려 장 시작마다 이평선이 새로 시작되고 이전 봉으로 밀어 볼 수 없던 문제(사용자 지적).
- 변경: `js/stock-search.js` `minuteRowsToBars`가 받은 모든 거래일의 정규장(09:00~15:20) 봉을 시각 정렬·중복 제거해 사용, 분봉 첫 화면은 최근 120봉.
- 검증: `node --check`, 운영 `/ohlc-minute/064400` 응답(900봉, 12-09~12-11)으로 변환 확인. 배포 후 운영 화면 확인.
- 미완료: 주간선물 KIS 전환(근월물 코드 `101W03`→`A01703` 형식 문제 확인)은 별도 작업.

## 2026-12-11 KST 미국 홈 지수 카드: 정규장 밖 숨김 해제
- 목적: 사용자 지시 "미국은 23시간 거래, 쭉 가는거야". 12-09 #1520의 정규장 밖 `.home-index-strip` 숨김을 해제.
- 변경: `js/skin-main.js` 숨김 조건 제거. 정규장 밖은 기존 CME 선물 카드(선물 라벨), 점검 시간은 회색. 배포: master→Pages.

## 2026-12-11 KST 홈 클렌징 타임: 전날 값 숨김 → 회색 표시
- 목적: 사용자 지시 "전 날데이터라도 표시, 회색으로". 06:00~09:00(미국 점검 1시간 포함) 홈이 비어 보이던 문제.
- 변경: `css/home-market-board.css` 클렌징 규칙의 display:none/visibility:hidden을 흑백·opacity .45로 교체. 안내 문구·판정(MarketHours.cleansing)·데이터 무변경. US ETF '지금' 열 투명 처리는 유지.
- 배포: master→Pages.

## 2026-12-11 KST 홈 경제 종합뉴스: 개장 전 2건만 보이던 문제
- 원인: 수집은 정상(08:38 갱신, 50건). PC 넓은 화면에서 목록 기본 높이(인라인 min-height)를 `css/home-market-board.css`의 `min-height:0 !important`가 무시해, 06:00~09:00 초기화로 왼쪽 칸이 짧아지면 목록이 88px로 잘렸다.
- 변경: `js/home-economic-news.js` 기본 높이를 important 인라인으로 지정(최소 10건). 사용자 지시 "뉴스는 기본은 다 표시"로 PC 넓은 화면은 칸 높이로 줄을 숨기지 않고 받은 기사 전부(최대 40건)를 목록 스크롤로 표시. 배포: master→Pages.

이전 이력 원문: [보존본](history/WORK_HISTORY_2026-12-11_flow_rollover.md).

## 2026-12-11 KST SKT형 스크롤 읽기 스킬 추가
- 목적: 사용자 지시 "시장 이야기 SKT 스타일 skill로 만들자", 본인 전용·Codex도 같은 파일 사용.
- 변경: `.claude/skills/skt-scroll-reading/SKILL.md`(원본 `css/briefing-post.css` `.nbp-layout`·`css/learn-cards.css` 수치 정리), `AGENTS.md`에 스킬 폴더 안내 한 줄. 화면 변경 없음.
## 2026-12-11 KST 1분봉 보관 대상: 사후 선택 제거(09:30 전 체결강도 상위) + 단타 타이밍 격자 모의

- 목적: 급등 종목을 "그날 최고 등락률"로 고르면 장 마감 뒤에야 아는 정보라 단타 모의가 부풀려짐(첫 눌림 재돌파 +2~3%/건은 사후 선택 영향).
- 변경: `scripts/cloud-vm/minute_bar_archive.py` `surge_codes()` - 09:30 전 `volume_power_observations`에 처음 든 상승 종목(먼저 든 순, 하루 약 30). 거래대금 순위는 시총 순위가 돼 쓰지 않음(사용자 지적). `scripts/research/daytrade_timing_grid.py` - 매수 시점 x 익절 x 손절 x 보유기간 격자(비용 0.7%, 11월/12월 분리), 모집단은 9Pay 신호와 위 장중 목록(첫 관측 이후 진입).
- 검증: 함수 단독(11-20 30종목, 12-11 32종목). 11-20~12-11 재수집은 운영 서버 임시 실행본으로 진행(주문·설정 변경 없음, 시뮬레이션 전용).
- 미완료: 재수집 뒤 격자 결과 보고. 기간 3주로 짧음.

이전 이력 원문: [보존본](history/WORK_HISTORY_2026-12-17_reading_format_rollover.md).

보존 추가: [전세계 증시 전 이력](history/WORK_HISTORY_2026-12-17_world_rollover.md).
