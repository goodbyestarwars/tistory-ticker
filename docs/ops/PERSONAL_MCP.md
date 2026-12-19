# 개인용 MCP 서버 (Google VM #2, 2026-12-20)

용도: 개인용 MCP 도구를 한곳에 올려 claude.ai 커스텀 커넥터(폰·웹)로 쓰는 서버. 현재 MYBOX만 운영, ISMS 등은 추가 예정(미설치).

## 서버
- `ssh google-mcp`, mcp-server (e2-micro 1GB, Ubuntu 24.04, us-central1-c, 고정 IP), 체험판 종료 2027-03-21(Always Free 구성, 예산 알림 월 ₩100)
- 주소: mcp.goodbyestar.cloud (가비아 A 레코드 `mcp`). HTTPS는 Caddy 자동 인증서
- gcloud 활성 계정이 두 번째 계정으로 바뀌어 있음 → 기존 VM(google-gcp)은 `--account goodbyestarwars` 지정
- IP·프로젝트 ID·계정명은 공개 저장소에 적지 않는다(필요하면 지침/서버에서 확인)

## 구조·규칙
- MCP 하나 = systemd 서비스 하나 + 포트 하나(127.0.0.1만) + 코드 `/opt/<이름>/` + 설정 `/etc/<이름>/env`(600). 전용 계정으로 실행(ProtectSystem=strict)
- 인증: 접속 주소 경로에 비밀 값(32자↑, MCP별로 따로). 주소가 곧 비밀번호이므로 대화·문서·Git에 올리지 않음. 노출 시 env의 값만 교체 후 재시작
- 토큰·키는 env에만 두고 출력 금지. 위험 동작(영구 삭제 등)은 confirm 인자 필수
- 새 MCP 추가 절차: 코드 배포 → env 작성 → systemd 등록 → Caddyfile에 경로별 reverse_proxy 추가(현재는 전 경로가 8000으로 연결되므로 추가 시 경로 분기 필요) → 도구 목록 확인 → claude.ai 커넥터 등록
- 라이브러리: mcp 1.27.2 고정(2.x는 FastMCP 구조가 달라 호환 안 됨). 메모리 1GB라 서비스 개수·메모리 확인 후 추가

## 운영 중: MYBOX (포트 8000, 서비스 mybox-mcp, 커넥터 `goodbyestar MCP`)
- 코드 /opt/mybox, 설정 /etc/mybox/env(MYBOX_PAT·MYBOX_MCP_SECRET), 원본 PC Downloads\MYBOX Open API_files(mybox_client.py, mybox_mcp_remote.py)
- 도구 15개: 조회·검색·폴더 생성/검색·이동·복사·이름변경·삭제(휴지통)·복원·영구삭제. 업로드·파일 저장 다운로드는 서버 환경상 제외(다운로드는 10분 1회용 링크)
- 토큰은 발급 시 정한 기간(30~180일) 후 만료 → MYBOX 웹에서 재발급 후 env의 MYBOX_PAT만 교체하고 서비스 재시작. 검색 API 분당 30회 한도

## 예정: ISMS 및 기타 개인용 MCP
- 미설치. 추가 시 위 규칙대로 별도 서비스·포트·비밀 경로로 올리고 이 문서에 항목 추가
