# 2026-12-17 채권 이야기 작업 이력 이관

## 2026-12-11 KST 대동여지도 관계도: 하위 섹터 선택 시 화면 이탈 수정·높이 확대

- 목적: 오른쪽 목록에서 하위 섹터를 누르면 점 묶음이 원점 쪽으로 흘러가 화면 밖으로 빠지던 문제 해결, 관계도를 지구본처럼 위아래로 더 크게.
- 변경: `js/market-map-graph.js` 맞춤 계산을 `fitView()`로 분리하고, 사용자가 확대·이동하지 않았으면 배치가 움직이는 동안 매 프레임 화면을 따라가게 함. `css/market-map.css` 관계도 높이 740px → `clamp(740px,58vw,1040px)`(모바일 520px 유지). 에셋 `?v=20261211-globe`.
- 검증: 운영에서 재현(1600px, 생활용품→생활용품 선택 후 10초간 그림 범위가 x 607→1746으로 오른쪽 끝까지 이동). `test_market_map_graph`·`test_market_map_extra_quotes`·`test_utf8_asset_guard` 통과, `test_market_map_zoom`은 수정 전과 같은 기존 실패.
- 미완료: 없음.

이전 이력 원문: [보존본](history/WORK_HISTORY_2026-12-17_story_layout_rollover.md).

보존 추가: [뉴스 작업 전 이력](history/WORK_HISTORY_2026-12-17_news_rollover.md).
