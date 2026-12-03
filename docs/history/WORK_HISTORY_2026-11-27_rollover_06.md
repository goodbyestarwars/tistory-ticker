## 2026-11-27 주말 카운트다운 테스트 경계 갱신
- 목적: CI `regression`의 기존 실패(`test_weekend_countdown_window.js` 2026-11-02 07:59:59 기대 불일치) 해소.
- 원인: 2026-11-23 사용자 지정으로 월요일 휴장→국내 화면 전환이 06:00 KST(`HOME_MONDAY_START_KST_MINUTES`)가 되어 주말 카운트다운도 06:00에 끝나는데, 테스트는 예전 08:00 경계를 기대.
- 변경: 테스트만 갱신(05:59:59 표시, 06:00·08:00 숨김). 앱 코드 변경 없음.
- 검증: 해당 테스트 통과, shared-foundation regression의 Node 테스트 33개 로컬 통과.
