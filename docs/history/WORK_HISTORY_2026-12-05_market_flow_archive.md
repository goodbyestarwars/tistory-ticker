## 2026-12-02 역배열 끝 옆배열 돌파 실계좌 연결(판단 로그 표시)
- 사용자 승인: "옆배열 돌파만 연결". 비공개 autotrader-private PR #21 병합(후보 수집 `groups.sideBreakout`, 칸 `SIDEBRK`, 주도주 다음 순서·전역 1종목, 매도 exit-sb1). 상승장 강한 종목은 연결하지 않음.
- 변경(이 저장소): `scripts/cloud-vm/autotrader_control.py` 판단 로그 허용 검색기에 `revSideBreakout`, `js/auto-trader.js` 검색기 이름·SIDE_* 사유·엔진 상태 문구.
- 검증: `test_autotrader_control.py`, `node --check js/auto-trader.js`. 비공개 저장소 `test_side_breakout.py` 30 passed, 전체 실패 16개는 main 기준선과 같음.
- 미완료: 실행 중인 runner가 새 코드를 쓰는 시점(다음 시작 08:55 KST) 이후 실제 후보·주문 확인.


이전 기록: [업종 통일 시 보관한 이력](history/WORK_HISTORY_2026-11-28_2026-12-02_krics_archive.md).
