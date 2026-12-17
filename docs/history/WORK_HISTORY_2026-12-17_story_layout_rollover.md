# 2026-12-17 이야기 디자인 작업 이력 이관

## 2026-12-11 KST 단타 연구: 1분봉 보관 + 9Pay·스윙 매도 모의 (시뮬레이션만)
- 목적: 사용자 지시 "별도 이야기 전까지 시뮬레이션만, 지금은 단타만", "분봉 저장(용량 작게)" 승인. 실계좌 코드·설정 변경 없음.
- 변경: `scripts/cloud-vm/minute_bar_archive.py`(평일 20:02 KST, 9Pay 신호+체결강도 관측 상위 합계 50종목 이내 키움 ka10080 1분봉 → `minute_bars.db`, 183일 보관), `setup_minutearchive_timer.sh`, `deploy_check.sh` 타이머 목록. 연구: `scripts/research/swing_period_exit_study.py`, `ninepay_ab_exit_sim.py`, `ninepay_ab_filter_sim.py`.
- 측정: 스윙 3종 1~2주 매도 60조합 모두 valid PF<1.2(미채택, 스윙 매수는 11-20부터 꺼짐 유지). 9Pay 신호 107건 최선(-2% 진입·손절 -3%) 거래당 -0.75%, 필터 조합 두 달 모두 플러스 없음. 1분봉 343종목-일 ≈ 5MB(백필 진행 중).
- 배포: master→VM 자동(스크립트). 타이머는 배포 계정 권한 없어 ubuntu 계정 수동 설치 필요. 미완료: 첫 정기 실행 확인(오늘 20:02), 첫 눌림 재돌파·종가 베팅 모의.

이전 이력 원문: [보존본](history/WORK_HISTORY_2026-12-17_rollover.md).
