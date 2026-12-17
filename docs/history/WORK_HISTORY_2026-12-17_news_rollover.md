# 이전 작업 이력
## 2026-12-11 KST 티스토리 포스트 미리보기를 사이트 SKT형으로
- 목적: 사용자 지시 "html로 만들 때 SKT 스타일로, 미리보기 때 보이게".
- 변경: `scripts/tools/post_preview.js`(본문 HTML을 origin/master `style.css`·`css/briefing-post.css`·`js/skin-main.js`를 넣은 글 화면 틀로 감싸 사이트 배치 재사용, 복사 없음), `tistory-post-html` 스킬 6단계, `.gitignore`에 `posts/*.preview.html`.
- 검증: 브라우저 창 1440px에서 왼쪽 제목·목차 8개·본문 24px, 좁은 폭에서 한 단 확인. 운영 화면 변경 없음.

## 2026-12-11 KST 대동여지도에 증시온도 HOT 섹터 표시
- 목적: 사용자 지시 "증시온도에서 로봇이 HOT 테마지? 대동여지도에도 로봇이 HOT인걸 알 수 있게".
- 변경: `js/market-temp.js`가 기존 HOT 판정(`/industry-flow` hotSector·`hotFromPayload_`, 평균 상승일 때만 🔥)을 `NineHotSector`(load·isHot·render)로 공개, `renderHotTheme_`에 대상·이동 콜백 인자 추가(증시온도 동작 불변). `js/market-map.js`는 지도 위에 같은 HOT 줄(누르면 그 섹터 열기), 분야 선택 목록·관계도 큰 원·강약 좌표 이름표·오른쪽 목록에 🔥/‘오늘 HOT’ 배지. `css/market-map.css` 배지, market-map js/css `?v=20261211-hot`. 새 조회 경로 없음.
- 검증: `node --check` 2개, `test_market_map_graph`·`extra_quotes`·`test_utf8_asset_guard` 통과. `test_market_map`·`_zoom`(기존 문구·좌표 단언)·`_ui`(playwright 없음)는 수정 전 원본도 같은 실패.
- 미완료: 배포 후 운영 화면 확인은 아래 보고.
