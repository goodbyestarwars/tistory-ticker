#!/bin/bash
# kiwoom-minutearchive.service/.timer: 단타 연구용 1분봉 보관(minute_bar_archive.py, 2026-12-11 사용자 승인).
# 평일 20:02 KST(NXT 마감 뒤, dailyscan 20:10 전) 한 번. 대상은 그날 9Pay 신호 종목 + 체결강도 관측 상위
# 합계 50종목 이내, 키움 호출 간격 0.4초라 1분 안팎에 끝난다. 휴장일은 스크립트가 건너뛴다.
# 저장: $HOME/kiwoom-api/minute_bars.db (183일 보관, 연구 전용, 공개 API 없음).
# 배포 계정은 /etc/systemd 쓰기 권한이 없어 deploy_check 자동 재설치가 안 된다 -> ubuntu 계정에서 수동 설치:
# ssh 9pay "USER=goodbyestarwars HOME=/home/goodbyestarwars bash -s" < scripts/cloud-vm/setup_minutearchive_timer.sh
set -e
HOME_DIR="$HOME/kiwoom-api"

sudo tee /etc/systemd/system/kiwoom-minutearchive.service > /dev/null << SERVICEEOF
[Unit]
Description=Archive 1-minute bars for day-trade research (signals + surge, max 50)

[Service]
Type=oneshot
TimeoutStartSec=30min
TimeoutStopSec=35
User=$USER
WorkingDirectory=$HOME_DIR
EnvironmentFile=$HOME_DIR/.env
ExecStart=$HOME_DIR/venv/bin/python $HOME_DIR/minute_bar_archive.py
Nice=15
CPUWeight=10
IOSchedulingClass=idle
SERVICEEOF

sudo tee /etc/systemd/system/kiwoom-minutearchive.timer > /dev/null << TIMEREOF
[Unit]
Description=Run kiwoom-minutearchive on weekdays at 20:02 KST

[Timer]
OnCalendar=Mon..Fri *-*-* 20:02:00 Asia/Seoul
Persistent=true

[Install]
WantedBy=timers.target
TIMEREOF

sudo systemctl daemon-reload
sudo systemctl enable kiwoom-minutearchive.timer
sudo systemctl start kiwoom-minutearchive.timer
systemctl list-timers kiwoom-minutearchive.timer --no-pager
