# 2026-12-17 IRP 작업 이력 이관

## 2026-12-11 KST 모바일 홈 '이야기' 탭 통합·경제이야기 정사각 타일

- 목적: 사용자 지시 "모바일에서 브리핑, 경제이야기가 따로 되어 있는데 이야기로 하나로 묶고, 시장 이야기 밑에 경제이야기 배치, 경제 이야기 box는 애플워치 네모칸 사이즈(효과 X)".
- 변경: `js/home-mobile-tabs.js` 장중 그룹 brief+story → `이야기` 한 쪽(pack: 시장 이야기 → `#homeStorySeries`, 순서 보정, 모바일 탭 끌 때 래퍼 해제), 휴장 c-brief+c-story → `.wd-reading` 한 쪽(둘 다 비면 탭 숨김), 예전 `#tab=story`/`c-story`는 이야기로. `css/home-mobile-tabs.css` 묶음 세로 배치. `css/home-editorial.css` ≤720px 경제이야기 카드를 정사각 타일(3열×2줄, 아이콘+제목, hover·눌림 효과 없음). `js/skin-shell.js` 쪽수 계산에 줄 수 반영. 에셋 버전 `20261211-story`.
- 검증: `node --check` 3개, `test_mobile_home_story_card`·`test_utf8_asset_guard` 통과. `test_mobile_account`·`test_access_menu`는 수정 전과 같이 playwright 미설치로 실패. 운영 모바일 확인은 배포 후.
- 후속: 모바일→PC 폭 전환 뒤 늦은 갱신이 묶음·이야기를 다시 옮기던 문제 수정(꺼진 상태면 refresh가 되돌리기만), 버전 `20261211-story2`.
- 미완료: 없음.

이전 이력 원문: [보존본](history/WORK_HISTORY_2026-12-17_cb_rollover.md).
