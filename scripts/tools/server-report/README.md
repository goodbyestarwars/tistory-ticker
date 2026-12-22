# 서버 현황 보고 (시스템 상태의 "서버 3대")

읽기 전용 1시간 타이머. 설치는 Git 배포와 별개이며 서버마다 한 번 한다.

- 코드: `scripts/cloud-vm/server_report.py` → `/opt/9pay-report/`(root 소유)
- `/etc/9pay-report/env`의 `REPORT_ARGS`
  - Oracle: `--out <API 폴더>/server_reports/9pay.json`
  - Google: `--post https://goodbyestar.cloud/health/system/server-report --name google-gcp --token-file /etc/9pay-report/token`
- 토큰(32자 이상)은 Oracle `/etc/kiwoom-api/server-report-token`(API 계정 읽기)과 각 Google 서버 `/etc/9pay-report/token`(600)에만 둔다.
