# 이전 작업 이력
## 2026-12-11 KST 일반회원 증시온도·지수 데이터 개방
- 목적: 허용목록 일반회원이 증시온도 화면에서 "시장 자료를 받지 못했습니다"·지수 공백을 보던 문제(`/market-temp`·`/futures` 등이 관리자 전용 403).
- 변경: `access_policy.MEMBER_DATA_PREFIXES`(market-temp·futures·investor-trend·industry-flow·market-participation·option-flow·us-quotes·sector-rotation·us-sector-rotation·theme-flow·theme-list)는 허용목록 회원도 통과. 종목 시세·호가·종목판·검색기·`/ws/quotes`는 관리자 유지.
- 검증: `test/test_member_market_data.py`·`test_access_policy.py` 18 passed. `test_access_members_api.py` 2건은 변경 전과 동일한 기존 실패.
- 배포: master → VM 자동 배포. 미완료: 실제 회원 계정 화면 확인은 사용자 로그인 필요.
