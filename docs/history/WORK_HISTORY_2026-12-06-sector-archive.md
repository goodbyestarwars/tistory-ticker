## 2026-12-03 국내 시총 TOP100 지도: 칸 묶음을 37개 섹터로
- 사용자 지적("섹터가 너무 이상한데")·지시("37개 섹터로 바꿔"): WICS 대분류 10개라 2차전지가 IT/소재로 갈리고 로봇·방산·조선·지주사가 '산업재' 한 칸이었다.
- 변경: `scripts/cloud-vm/market_board.py` `load_custom_sector_map()`(기존 `sector_cards.load_static_sector_map`으로 `data/sectors-v3.js` 읽기, 종목당 파일에 처음 나오는 섹터 1개, '코스피 3대장' 제외, 6시간 캐시·실패 시 직전 값). KOSPI/KOSDAQ TOP100(NAVER)·TOP20(KIS) 행의 `sector`를 37개 섹터 우선·없으면 WICS 대분류로, `industry`는 WICS 그대로, 행별 `sector_source`(custom/WICS)·`sector_basis` 'sectors-v3+WICS'·출처 문구 갱신. S&P 500·화면 JS·시총/시세 조회는 그대로.
- 검증: `python -m pytest test/test_market_sector_top100.py`(37개 섹터 우선·WICS 대체·3대장 제외·실제 파일 대형주).
- 추가(사용자 선택 1번): 실측 코스닥 TOP100 중 63개가 37개 섹터에 없어 WICS로 남았다. `_WICS_INDUSTRY_TO_CUSTOM`으로 뜻이 같은 WICS 업종만 37개 섹터 이름으로 연결(반도체와반도체장비→반도체부품소재/공정, 제약과생물공학·건강관리장비와서비스→제약/바이오, 은행·다각화된금융→금융, 증권·보험·디스플레이는 같은 이름, 자동차와부품→자동차, 식품,음료,담배→식품, 전기통신서비스→통신). 행 `sector_source`는 'WICS-mapped'. sectors-v3.js 불변, 자본재 등 짝 없는 업종은 WICS 대분류 유지.


이전 항목 보관: [관리자 페이지 제목 글꼴 원문](history/WORK_HISTORY_2026-12-06-layout-archive.md)

## 2026-12-03 공통 개발 문서와 작업 이력 정리
- `CLAUDE.md`에서 작업별 세부 정책을 주제별 문서로 옮기고, 공통 작업·접근·실계좌·배포 원칙과 정책 탐색 링크를 남겼다.
- 오래된 작업 이력은 원문을 보존해 아래 날짜 범위별 파일로 옮겼다. 최신 작업 이력은 이 문서에서 확인한다.
- 검증은 기존 지침과 이력 원문 대조, 상대 경로 링크, UTF-8 및 Git 변경 범위를 확인했다. 저장소 문서만 갱신한다.


이전 기록: [섹터 검증 작업 시 보관](history/WORK_HISTORY_2026-12-06-sector-archive.md)

