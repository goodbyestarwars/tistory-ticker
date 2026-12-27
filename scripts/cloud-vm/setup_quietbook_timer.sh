#!/bin/bash
# kiwoom-quietbook.service/.timer: 호가·체결강도 1분 기록(quiet_book_record.py, 2026-12-27 사용자 승인, 주문 없음).
# 거래일 08:40에 시작해 15:31에 스스로 끝난다. 휴장일은 바로 끝난다.
# 배포 계정은 /etc/systemd 쓰기 권한이 없어 deploy_check 자동 재설치가 안 된다 -> ubuntu 계정에서 수동 설치:
# ssh 9pay "USER=goodbyestarwars HOME=/home/goodbyestarwars bash -s" < scripts/cloud-vm/setup_quietbook_timer.sh
set -e
HOME_DIR="$HOME/kiwoom-api"

sudo tee /etc/systemd/system/kiwoom-quietbook.service > /dev/null << SERVICEEOF
[Unit]
Description=Record 1-minute order book totals for the research universe (research only, no orders)
# 코드가 아직 배포되지 않았으면 조용히 건너뛴다.
ConditionPathExists=$HOME_DIR/quiet_book_record.py

[Service]
Type=simple
RuntimeMaxSec=8h
TimeoutStopSec=35
# 메모리 부족 등으로 강제 종료됐을 때만 다시 켠다. 실패로 끝난 날을 다시 켜서 정상으로 덮지 않는다.
Restart=on-abnormal
RestartSec=60
User=$USER
WorkingDirectory=$HOME_DIR
EnvironmentFile=$HOME_DIR/.env
ExecStart=$HOME_DIR/venv/bin/python $HOME_DIR/quiet_book_record.py
Nice=15
CPUWeight=10
IOSchedulingClass=idle
SERVICEEOF

sudo tee /etc/systemd/system/kiwoom-quietbook.timer > /dev/null << TIMEREOF
[Unit]
Description=Run kiwoom-quietbook on weekdays at 08:40 KST

[Timer]
OnCalendar=Mon..Fri *-*-* 08:40:00 Asia/Seoul
AccuracySec=5s
Persistent=false

[Install]
WantedBy=timers.target
TIMEREOF

sudo systemctl daemon-reload
sudo systemctl enable kiwoom-quietbook.timer
sudo systemctl start kiwoom-quietbook.timer
systemctl list-timers kiwoom-quietbook.timer --no-pager
