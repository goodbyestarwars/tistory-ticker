# 작업 이력 보관

## 2026-12-02 시험 데이터·시스템 상태 페이지 제목 글꼴 통일
- 사용자 요청: "시험 데이터 폰트 변경해 기존 메뉴처럼". 원인: 관리자 페이지의 `?view=lab-data`·`?view=system-health` 보기는 화면 루트가 `#lab-data`·`#system-health`라 페이지 제목 명조 규칙(`#auto-trader` 등)에 걸리지 않았다.
- 변경: `style.css` 페이지 제목 명조 700·`--ui-title-size` 선택자 두 곳에 `#system-health`, `#lab-data` 추가.
- 검증: 선택자 확인. 운영 화면은 관리자 로그인 필요(미확인).
