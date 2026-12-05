
## 2026-12-02 홈 평일 국내 화면 전환 08:00→07:00
- 사용자 요청: "평일은 07:00시로 바꿔", "월요일만 06:00시".
- 변경: `js/skin-shell.js` `HOME_DOMESTIC_START_KST_MINUTES` M(8)→M(7)(화~금 미국→국내 홈 화면). 월요일 06:00·국내→미국 21:00·토요일/공휴일 규칙은 그대로. 거래소 개장 시각이나 VM 뉴스 기본 시장은 바꾸지 않음.
- 검증: `test_market_hours.py` 홈 경계 사례를 07:00으로 고치고 40건 직접 실행 일치(같은 파일 pytest는 Windows 명령줄 길이 WinError 206으로 기존부터 실행 불가). `test_ui_ia.py` 해당 테스트는 기존 낡은 `M(20)` 단언으로 master에서도 실패.

이전 항목 보관: [원문](history/WORK_HISTORY_2026-12-05-sector-archive.md)
