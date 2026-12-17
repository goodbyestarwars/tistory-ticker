## 2026-12-11 KST 시장 이야기 글 모바일 소제목 정리
- 목적: 모바일에서 h2가 왼쪽 막대+위아래 줄로 상자처럼 무거움(사용자 지적).
- 변경: `css/briefing-post.css` 1000px 이하 h2 테두리 제거, 위 짧은 청록 막대+20px 고딕.
- 검증: 운영 글 1320 모바일 375px에 CSS 주입 확인. 다크모드 미확인.

## 2026-12-11 홈 시장 이야기·경제이야기 카드형 분리 (KST)
- 목적: 사용자 작업지시서(시안 artifact 5eaf79fb) — 두 섹션 안쪽 머리줄·카드만 카드형으로, 배경·위치·바깥 박스·폭 토큰 유지.
- 변경: 새 `css/home-editorial.css`·`js/home-editorial.js`(NineHomeBriefing 이전, 전역 계약 유지), `js/skin-shell.js`(로더·`NineHomeEditorialReady`, 경제이야기 머리줄·카드 마크업, 쪽수 `01 / 05`), `js/skin-main.js`·`js/guest-home.js`(빌더 대기), `style.css`(옛 브리핑·이야기 규칙 414개 제거, 전역 `.post-card`·`.btn-read/share`·푸터 링크 important 셀렉터에서 홈 카드만 제외), 문서 2종 규칙 교체, `test/test_mobile_home_story_card.js`, `test/home-editorial-cards.html`(확인 픽스처).
- 측정: style.css `!important` 2197→1791(기준선 낮춤), 새 CSS 0개. 탭·분류 칩·종목명: 운영 브리핑 8건 모두 태그·종목 데이터 없음 → 탭 미적용, 칩·종목명은 태그 있을 때만 표시.
- 검증: 픽스처 1440/1100/375 라이트·다크 스크린샷, 홈 관련 테스트 master 기준선과 동일(경제이야기 테스트 실패→통과). 기준선 실패(site_interactions·ui_ia·common_spacing·important 타 파일 증가 등)는 기존 그대로.
- 후속(운영 실측): 시장 이야기 바깥 여백이 공통 `.home-widget` 규칙에 18px로 덮여 `--card-pad-override`로 28px 32px 복원, 제목이 공통 17px 묶음에 걸려 `.home-section-heading:not(.he-head)`로 제외(기존 24px 유지).
- 후속(사용자 지시): 시장 이야기 PC 카드 3장→4장, 경제이야기 바깥 박스 투명→흰 면(`--ui-card-surface`, 다크 `--dk-card`).
- 후속(사용자 지시): 홈 시장 이야기 카드 '읽어보기/더 보기'를 모달(`readPost`) 대신 글 페이지 링크로 이동.
- 후속(사용자 지시): 경제이야기 화살표가 푸터 회색 강제 규칙(`.site-footer-links button`)에 덮여 회색 → 5곳에서 `.he-round` 제외, 검은 원 안 흰 화살표.
- 후속(사용자 지시): 모바일 시장 이야기 가로 넘침 방지 — 카드 줄 `contain: inline-size`·폭 100% 고정, 박스 `overflow-x: clip`, 머리줄 버튼 줄바꿈.
- 후속(사용자 지시): 홈 KOSPI200 야간선물 카드 세션(18:00~06:00) 밖·휴장에 가격·등락·고저·차트 회색(`data-home-night-closed`, 주간선물 회색 처리와 같은 방식).
- 후속(사용자 지시): 마켓 브리핑 글 모바일 가로 넘침(390px 화면이 812px로 늘어남) — 원인은 `.feed` 세로 flex 안 `margin:auto`로 글이 표 최소 폭만큼 넓어진 것. `css/briefing-post.css`에 `width:100%; min-width:0` 추가, 표·차트는 자기 상자 안에서만 가로 스크롤.
- 후속(사용자 지시): 브리핑 글 모바일 표 숫자 글자 단위 꺾임(291,0/00원) — 표 상자 안 표는 `min-width:100%`·`max-width:none`, 칸 `overflow-wrap:normal`(낱말 단위 줄바꿈), 넓으면 표 상자 안 가로 스크롤.
- 후속(사용자 지적 "대시보드 표시 전 이상한 무늬"): 원인은 비동기 `css/home-editorial.css`가 붙기 전 경제이야기 22장이 스타일 없이 큰 아이콘 세로줄(약 5,000px)로 그려진 것. `js/skin-shell.js`에 `NineHomeEditorialCssReady`(로드·실패·4초) 추가, 경제이야기는 그때까지 숨기고 시장 이야기 빌드도 CSS 뒤로.
- 후속(사용자 지시 "폰트 원래 규칙대로"): 시장 이야기·경제이야기 한눈에 보기 제목, 시장 이야기 카드 제목, 경제이야기 카드 제목을 Pretendard 800 → Noto Serif KR 700(`--font-serif`, UI_GUIDE 홈 영역 제목·미리보기/이야기 카드 제목 규칙). 크기는 그대로. 실제 원인은 카드형 정리 스크립트가 style.css 명조 예외 목록(`.home-briefing-section .home-section-heading > div > strong`·`.learn-intro h2`·`a.learn-card b`·`.briefing-carousel-track .post-title`)까지 지운 것이라 그 셀렉터를 원래 목록에 복원(`!important` 선언 수 변화 없음).
- 미완료: 로그인 회원·휴장 실화면은 배포 후 관리자 세션으로만 확인.

## 2026-12-11 KST CSS 정리 1차: 뒤 규칙이 덮어써 적용되지 않던 선언 제거
- 목적: 사용자 지시 "계속 덮어써서 남은 예전 코드·불필요 코드 정리, 특히 CSS".
- 기준: 같은 파일·같은 @media/@layer·같은 선택자에서 뒤 규칙이 같은 속성을 다시 선언(중요도 동일 이상)해 절대 적용될 수 없는 앞 선언만 제거. 같은 규칙 안 fallback, 뒤 값이 dvh·clamp·color-mix·-webkit- 등 신기능이면 유지. 비게 된 규칙·미디어 블록 삭제.
- 변경: `style.css`·`css/*.css` 27개, 선언 1,038개·빈 규칙 240개, 약 39KB 감소(market-temp 446개/15KB, style.css 134개/9KB). 테스트 2건(`test_home_market_contract`·`test_mobile_market`)이 이미 덮인 옛 문구(툴바 wrap·44px)를 검사하고 있어 실제 적용값(nowrap·34px)으로 수정, 홈 툴바 옛 주석 갱신.
- 검증: 운영 ghlee.tistory.com 홈·/page 4종을 1280/390px 라이트·다크로 렌더링 후 원본↔정리본 CSS 교체, 전 요소+::before/::after 계산 스타일 비교 차이 0(원본↔원본 비교에도 나오는 애니메이션 opacity 1건 제외). 비로그인이라 /page/* 는 게이트 화면만 확인. CSS 관련 node 테스트 실패 목록 master 기준선과 동일, utf8 guard·home_weekly_report_css 통과.
- 미완료(보고만): 저장소에서 로드 경로를 찾지 못한 CSS 9개(invest-signal·liquid-glass·pattern-scan·pension-fund·sector-dashboard-v3·short-pressure·stock-news·strategy-search·ui-spacing)는 티스토리 페이지 본문 링크 가능성이 있어 유지. 미사용 클래스 정리는 다음 단계.

## 2026-12-11 KST CSS 정리 2차: 마크업에서 사라진 클래스 규칙 제거
- 목적: 사용자 지시 "이어서 진행"(1차 #1577 후속) — 기능 개편 뒤 CSS만 남은 규칙 정리.
- 기준: 파일 고유 접두어(mt-·ff-·ob-·us- 등) 클래스 중 저장소 코드(js·gas·scripts·data·skin.html)와 운영 HTML(홈·글·/page 16종 서버 HTML + 1280/390 렌더링 DOM)에 문자열로 없고, 조합 조각('mt-tone-' + x, `x${n}`, '-row' 접미)도 없는 클래스. 그 클래스를 반드시 요구하는 선택자만 목록에서 빼고(:not/:is/:where 내부는 무시) 빈 규칙 삭제.
- 변경: `css/*.css` 27개, 미사용 클래스 492개·선택자 1,382개·규칙 1,225개, 약 135KB 감소(market-temp 50KB, foreign-flow 15KB, us-stocks 14KB).
- 검증: 운영 홈·글 1320·/page 4종 1280/390 라이트·다크에서 원본↔정리본 계산 스타일 차이 0(애니메이션 opacity 잡음 제외). node 테스트 실패 목록 master 기준선(72건)과 동일, 새 실패 없음.
- 미완료: 로그인 전용 위젯 실화면은 비로그인이라 렌더링 비교 못 함(코드상 해당 클래스를 만드는 경로 없음으로 판단). 티스토리 글 본문에 손으로 넣은 클래스는 홈·글 1건만 대조.

## 2026-12-11 KST 홈 주간선물 카드: 개장 전 '장 마감' → '개장 대기'
- 목적: 08:30 사용자 화면에서 주간선물 카드 상태가 '장 마감'(본문은 '08:45 개장 대기')으로 엇갈림.
- 변경: `js/skin-main.js` 거래일 06:00~08:45(휴장 아님) 상태를 '개장 대기'로. 시세·캐시·다른 카드 무변경.
- 검증: node --check, 한글 U+FFFD 검사. 배포: master→Pages.

## 2026-12-11 KST 미국 홈 현물/선물 토글이 정규장 밖에서 안 바뀌던 문제

- 목적: 사용자 지적 "선물 --> 현물 안바뀌네".
- 원인: #1582로 정규장 밖에도 지수 카드를 보이게 했지만, [현물] 선택의 정규장 밖 분기가 CME 선물로 떨어져 [선물]과 같은 카드를 그렸다.
- 변경: `js/skin-main.js` [현물]의 정규장 밖 = 23시간 현물 ETF(QQQ·SPY·SOXX, 기존 체결 상태 표시 재사용), 정규장 = 공식 지수 유지, [선물] = CME(다우 포함) 유지. `test/test_us_23h_ui.js` 기대값 갱신.
- 검증: `node --check`, `test_us_23h_ui`·`test_utf8_asset_guard` 통과. `test_home_us_third_index`는 수정 전과 같이 실패(테스트 문맥에 homeUsSourcePref 없음).
