#!/bin/bash
# kiwoom-pressrss.service/.timer: 언론사 공식 RSS 제목·링크 보관(press_rss_archive.py, 2026-12-19 사용자 승인).
# 네이버 21일 보관 상한 이후 구간을 네이버와 무관한 출처로 재조립할 수 있는지 일주일 조사하는 연구용 수집이다.
# 매시 7분(KST)에 한 번, 6개 피드를 1.5초 간격으로 받아 10초 안팎에 끝난다. 상시 프로세스 없음.
# 저장: $HOME/kiwoom-api/press_rss.db (30일 보관, 공개 API·화면 연결 없음). 상태: press_rss_archive_status.json.
# 배포 계정은 /etc/systemd 쓰기 권한이 없어 deploy_check 자동 재설치가 안 된다 -> ubuntu 계정에서 수동 설치:
# ssh 9pay "USER=goodbyestarwars HOME=/home/goodbyestarwars bash -s" < scripts/cloud-vm/setup_pressrss_timer.sh
set -e
HOME_DIR="$HOME/kiwoom-api"

sudo tee /etc/systemd/system/kiwoom-pressrss.service > /dev/null << SERVICEEOF
[Unit]
Description=Archive press RSS titles and links (research, no public API)

[Service]
Type=oneshot
TimeoutStartSec=5min
TimeoutStopSec=35
User=$USER
WorkingDirectory=$HOME_DIR
ExecStart=$HOME_DIR/venv/bin/python $HOME_DIR/press_rss_archive.py
Nice=15
CPUWeight=10
IOSchedulingClass=idle
SERVICEEOF

sudo tee /etc/systemd/system/kiwoom-pressrss.timer > /dev/null << TIMEREOF
[Unit]
Description=Run kiwoom-pressrss hourly at minute 7 KST

[Timer]
OnCalendar=*-*-* *:07:00 Asia/Seoul
Persistent=false

[Install]
WantedBy=timers.target
TIMEREOF

sudo systemctl daemon-reload
sudo systemctl enable kiwoom-pressrss.timer
sudo systemctl start kiwoom-pressrss.timer
systemctl list-timers kiwoom-pressrss.timer --no-pager
