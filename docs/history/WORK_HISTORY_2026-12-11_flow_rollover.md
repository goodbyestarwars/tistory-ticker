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

