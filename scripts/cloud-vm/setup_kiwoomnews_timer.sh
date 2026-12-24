#!/bin/bash
# kiwoom-kiwoomnews.service/.timer: 키움 뉴스 저장(kiwoom_news.py, 2026-12-24 사용자 승인).
# 30분마다 한 번: 오늘 새 기사, 장외에는 지난 30일 채우기(회차당 20분 예산). 상시 프로세스 없음.
# 배포 계정은 /etc/systemd 쓰기 권한이 없어 deploy_check 자동 재설치가 안 된다 -> ubuntu 계정에서 수동 설치:
# ssh 9pay "USER=goodbyestarwars HOME=/home/goodbyestarwars bash -s" < scripts/cloud-vm/setup_kiwoomnews_timer.sh
set -e
HOME_DIR="$HOME/kiwoom-api"

sudo tee /etc/systemd/system/kiwoom-kiwoomnews.service > /dev/null << SERVICEEOF
[Unit]
Description=Store Kiwoom news titles (no public API)
# 코드가 아직 배포되지 않았으면 조용히 건너뛴다.
ConditionPathExists=$HOME_DIR/kiwoom_news.py

[Service]
Type=oneshot
TimeoutStartSec=28min
TimeoutStopSec=35
User=$USER
WorkingDirectory=$HOME_DIR
ExecStart=$HOME_DIR/venv/bin/python $HOME_DIR/kiwoom_news.py
Nice=15
CPUWeight=10
IOSchedulingClass=idle
SERVICEEOF

sudo tee /etc/systemd/system/kiwoom-kiwoomnews.timer > /dev/null << TIMEREOF
[Unit]
Description=Run kiwoom-kiwoomnews every 30 minutes

[Timer]
OnCalendar=*-*-* *:11,41:00 Asia/Seoul
Persistent=false

[Install]
WantedBy=timers.target
TIMEREOF

sudo systemctl daemon-reload
sudo systemctl enable kiwoom-kiwoomnews.timer
sudo systemctl start kiwoom-kiwoomnews.timer
systemctl list-timers kiwoom-kiwoomnews.timer --no-pager
