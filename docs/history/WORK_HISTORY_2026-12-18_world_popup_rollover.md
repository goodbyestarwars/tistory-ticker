## 2026-12-11 KST 미국 홈 현물/선물 토글이 정규장 밖에서 안 바뀌던 문제

- 목적: 사용자 지적 "선물 --> 현물 안바뀌네".
- 원인: #1582로 정규장 밖에도 지수 카드를 보이게 했지만, [현물] 선택의 정규장 밖 분기가 CME 선물로 떨어져 [선물]과 같은 카드를 그렸다.
- 변경: `js/skin-main.js` [현물]의 정규장 밖 = 23시간 현물 ETF(QQQ·SPY·SOXX, 기존 체결 상태 표시 재사용), 정규장 = 공식 지수 유지, [선물] = CME(다우 포함) 유지. `test/test_us_23h_ui.js` 기대값 갱신.
- 검증: `node --check`, `test_us_23h_ui`·`test_utf8_asset_guard` 통과. `test_home_us_third_index`는 수정 전과 같이 실패(테스트 문맥에 homeUsSourcePref 없음).
