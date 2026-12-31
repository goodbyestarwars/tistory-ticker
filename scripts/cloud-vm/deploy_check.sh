#!/bin/bash
# 기존 kiwoom-deploy.timer가 5분마다 이 파일을 goodbyestarwars 사용자로 실행한다.
# 코드 배포/FastAPI 재시작과 뉴스 모멘텀 일일 배치는 서로 실패 상태를 전파하지 않는다.
set -euo pipefail

APP_DIR="/home/goodbyestarwars/kiwoom-api"
PYTHON="$APP_DIR/venv/bin/python"
DEPLOYED_FILE="$APP_DIR/.last_deployed_sha"
DEPLOY_LOCK="$APP_DIR/.deploy_check.lock"
MOMENTUM_MARKER="$APP_DIR/.news_momentum_last_run_date"
MOMENTUM_SCHEMA_MARKER="$APP_DIR/.news_momentum_batch_schema_version"
MOMENTUM_SCHEMA_VERSION="4"
MOMENTUM_LOCK="$APP_DIR/.news_momentum_timer.lock"
MOMENTUM_DB="$APP_DIR/news_momentum.db"
SEARCH_SCAN_LOCK="$APP_DIR/.search_scan_refresh.lock"
SEARCH_SCAN_LOG="$APP_DIR/search-scan-refresh.log"
MAINTENANCE_TRIGGER_LOCK="$APP_DIR/.off_hours_maintenance_trigger.lock"
MAINTENANCE_MARKER="$APP_DIR/.off_hours_maintenance_last_run_date"
# 2026-08-02: _issue_labels() 폴백이 만들던 "장중 하락"·"마감 상승" 같은 순수 가격서술
# 이슈를 코드 수정 이후에도 이미 저장된 행은 안 지워지므로, 배포 후 1회만 정리한다.
PRICE_RECAP_CLEANUP_MARKER="$APP_DIR/.news_momentum_price_recap_cleanup_v1_done"

cd "$APP_DIR"

# 2026-08-03 VM 장애 대응(2차): 2026-08-02 SQLite 백업 재시작 증폭 사고 당시 "짧은 시간에
# 여러 커밋을 연속 push하면 deploy_check.sh가 각 push마다 재트리거돼 겹쳐 실행될 수 있다"는
# 문제를 발견했지만 그때는 news_momentum 하위 작업에만 flock을 걸고 배포 블록 자체(git pull -
# backup_sqlite.py - sudo systemctl restart)는 잠금 없이 남겨뒀었다(당시 "후속 과제"로 미룸).
# 오늘 같은 세션에서 짧은 시간에 여러 PR을 연달아 머지하는 동안 실제로 여러 엔드포인트
# (/futures, /market-rank 등)가 한꺼번에 응답 불가 상태가 되는 게 재현돼, 그 후속 과제를
# 지금 처리한다 - 스크립트 전체를 하나의 flock으로 감싸 5분 타이머 회차가 겹치면 뒤 회차는
# 아무 것도 하지 않고 조용히 넘어가게 한다(다음 회차가 다시 최신 커밋을 반영하므로 배포
# 자체가 누락되지 않는다 - git fetch는 멱등이라 건너뛴 회차의 커밋도 다음 회차가 그대로 잡는다).
exec 200>"$DEPLOY_LOCK"
if ! flock -n 200; then
  echo "이전 배포/점검이 아직 진행 중 - 이번 5분 회차는 건너뜁니다."
  exit 0
fi
# 2026-09-14 사용자 승인: 아래에서 `&`로 띄우는 백그라운드 작업(배포 후 검색 재스캔, 새벽
# 유지보수, 지연 측정)은 이 셸의 fd 200을 그대로 물려받는다. flock은 같은 열린 파일을 가진
# 프로세스가 **하나라도** 남아 있으면 풀리지 않으므로, 본체가 끝나도 그 작업이 끝날 때까지
# 다음 5분 회차가 전부 "진행 중"으로 건너뛰었다. 같은 날 /health/latency(본체가 끝까지 돈
# 회차에만 남는 기록) 간격이 5~6분에서 27·51·32분으로 벌어진 게 그 흔적이고, 2026-08-23
# 인수인계서의 "스캔 프로세스가 오래 붙어 있으면 배포가 스킵" 증상도 같은 원인이다.
# 백그라운드로 띄우는 모든 곳에서 `200>&-`로 이 fd를 닫고 넘긴다(각자 자기 잠금은 따로 쓴다).

run_news_momentum_if_due() {
  local verify_after_deploy="${1:-0}"
  local today_kst
  local last_run
  local schema_version
  local lock_status

  if [ "$(id -un)" != "goodbyestarwars" ]; then
    echo "뉴스 모멘텀 건너뜀: 실행 사용자가 goodbyestarwars가 아닙니다." >&2
    return 0
  fi
  if ! grep -q '^NEWS_MOMENTUM_ENABLED=1$' "$APP_DIR/.env" 2>/dev/null; then
    echo "뉴스 모멘텀 건너뜀: feature flag 비활성화"
    return 0
  fi

  today_kst="$(TZ=Asia/Seoul date +%F)"
  last_run="$(cat "$MOMENTUM_MARKER" 2>/dev/null || echo "")"
  schema_version="$(cat "$MOMENTUM_SCHEMA_MARKER" 2>/dev/null || echo "")"
  if [ "$last_run" = "$today_kst" ] && [ "$schema_version" = "$MOMENTUM_SCHEMA_VERSION" ]; then
    if [ "$verify_after_deploy" = "1" ]; then
      "$PYTHON" "$APP_DIR/verify_news_momentum_db.py" \
        && "$PYTHON" "$APP_DIR/post_deploy_check.py" --momentum-only \
        || echo "뉴스 모멘텀 배포 후 확인 실패(다음 배치 날짜에 재검증)" >&2
    fi
    return 0
  fi

  # 2026-09-14 사용자 승인: 이 배치는 전 상장종목(3,913)을 20분 슬라이스로 이어 도는데, 예전엔
  # 배포 잠금(fd 200)을 쥔 채 전면에서 돌아 하루 대부분 배포가 최대 20분씩 밀렸다(같은 날 VM
  # fuser로 확인한 잠금 보유자: deploy_check.sh -> flock -> news_momentum_scan.py). 배포와 무관한
  # 수집이라 백그라운드로 떼고 fd 200은 닫는다. 겹침은 원래 쓰던 전용 잠금($MOMENTUM_LOCK,
  # 실행 중이면 종료코드 75로 즉시 빠짐)이 그대로 막는다. 날짜 마커·검증·로그 문구는 그대로다.
  (
    # flock 종료코드 75는 다른 5분 회차가 이미 배치를 실행 중이라는 뜻이다.
    # --full은 전 상장종목이 대상이지만 한 회차에 20분 시간 예산까지만 쓰고 커서를
    # 남긴다(news_momentum_cursor.json). 종료코드 2 = 시간 예산으로 슬라이스만 끝났고
    # 오늘 API 호출 예산이 남아 있다는 뜻이라, 날짜 마커를 기록하지 않고 다음 5분
    # 회차가 커서부터 이어받는다. 0 = 전수 완료 또는 오늘 호출 예산 소진(= 오늘 할 일 끝).
    # 2026-09-17 장애: 이 배치가 스캔 공용 잠금 밖에서 돌아 저녁 스캔과 겹쳤다(스왑 2GB 소진).
    # 스캔이 돌고 있으면 이번 회차는 건너뛰고(-n) 5분 뒤 다시 본다 - 커서가 남아 이어서 돈다.
    if flock -n -E 76 "$APP_DIR/.scan_serial.lock" \
        flock -n -E 76 "$MAINTENANCE_TRIGGER_LOCK" \
        flock -n -E 75 "$MOMENTUM_LOCK" \
        timeout --signal=TERM --kill-after=30s 25m "$PYTHON" "$APP_DIR/news_momentum_scan.py" \
        --full \
        --db "$MOMENTUM_DB" \
        --lock-file "$APP_DIR/.news_momentum_python.lock"; then
      if "$PYTHON" "$APP_DIR/verify_news_momentum_db.py" \
          && "$PYTHON" "$APP_DIR/post_deploy_check.py" --momentum-only; then
        # 배치·DB·API 검증이 모두 성공한 뒤에만 KST 날짜 마커를 원자적으로 교체한다.
        printf '%s\n' "$today_kst" > "$MOMENTUM_MARKER.tmp"
        mv "$MOMENTUM_MARKER.tmp" "$MOMENTUM_MARKER"
        printf '%s\n' "$MOMENTUM_SCHEMA_VERSION" > "$MOMENTUM_SCHEMA_MARKER.tmp"
        mv "$MOMENTUM_SCHEMA_MARKER.tmp" "$MOMENTUM_SCHEMA_MARKER"
        echo "뉴스 모멘텀 일일 배치 완료: $today_kst"
      else
        echo "뉴스 모멘텀 검증 실패: 날짜 마커 미기록, 5분 뒤 재시도" >&2
      fi
    else
      lock_status=$?
      if [ "$lock_status" = "76" ]; then
        echo "뉴스 모멘텀 건너뜀: 스캔 실행 중(공용 잠금) - 다음 회차에서 이어서 수집"
      elif [ "$lock_status" = "75" ]; then
        echo "뉴스 모멘텀 건너뜀: 이전 배치 실행 중"
      elif [ "$lock_status" = "2" ]; then
        echo "뉴스 모멘텀 슬라이스 완료(전수 수집 진행 중): 날짜 마커 미기록, 다음 회차에서 이어서 수집"
      else
        echo "뉴스 모멘텀 배치 실패(exit=$lock_status): 날짜 마커 미기록, 5분 뒤 재시도" >&2
      fi
    fi
  ) 200>&- &
  disown
  return 0
}

# 코드가 바뀌어도 news_topics에 이미 저장된 행은 자동으로 안 지워지므로(정리는 별도
# 마이그레이션 몫), 마커 파일이 없을 때만 1회 실행하고 성공해야 마커를 남긴다. 실패하면
# 마커를 안 남겨 다음 5분 회차가 재시도한다(모멘텀 배치와 동일한 재시도 패턴).
# 2026-09-04: 장중 스캔 타이머(kiwoom-volumebreakout)는 원래 VM에서 setup 스크립트를
# 한 번 직접 돌려야 했는데, 그 수동 단계가 실제로 걸림돌이 됐다 - Cloud Shell과 VM을
# 구분하지 못해 반복 실패했고, 등록 전까지 차트검색 탭이 계속 비어 있었다.
# 이 스크립트는 이미 5분마다 sudo 권한으로 도니까 여기서 유닛이 없을 때만 등록한다.
# 유닛 파일 존재만 보므로 등록된 뒤에는 파일 확인 한 번으로 지나간다.
ensure_volume_breakout_timer() {
  if [ -f /etc/systemd/system/kiwoom-volumebreakout.timer ]; then
    return 0
  fi
  setup_script="$APP_DIR/scripts/cloud-vm/setup_volumebreakout_timer.sh"
  if [ ! -f "$setup_script" ]; then
    return 0  # 아직 배포가 안 닿았으면 다음 회차에 다시 본다
  fi
  if bash "$setup_script"; then
    echo "kiwoom-volumebreakout.timer 자동 등록 완료"
  else
    echo "kiwoom-volumebreakout.timer 자동 등록 실패: 5분 뒤 재시도" >&2
  fi
  return 0
}

# 2026-09-14 사용자 지시("20:00시까지는 스캔 돌리지마. 장 끝나고 돌려"): 스캔·배치 타이머를
# KRX 애프터마켓·NXT 마감(20:00) 뒤로 옮겼다. 설치 스크립트만 고치면 VM의 유닛 파일은 예전
# 시각 그대로라(volumebreakout 말고는 VM에서 사람이 한 번 돌려야 했다), 스크립트 내용이 바뀐
# 경우에만 여기서 다시 설치하고 타이머를 재시작해 새 시각을 바로 적용한다. 내용 해시를
# 마커로 남기므로 이후 회차는 해시 비교 한 번으로 지나간다.
ensure_scan_timers_current() {
  local name setup_script marker manual_marker current
  # scanreaper: 2026-09-17 신설 - 07:30 KST 마감 타이머(setup_scanreaper_timer.sh 주석 참고).
  # volumebreakout: 2026-09-17 추가 - 아래 ensure_volume_breakout_timer는 유닛이 없을 때만
  # 설치해서, 이미 깔린 VM에는 설치 스크립트 변경(09:05 관측 타이머 신설)이 영영 안 닿았다.
  # 해시 비교로 다시 설치하는 이 목록에 넣어 둔다.
  # swingmonitor: 2026-09-18 신설 - dailyscan의 ExecStartPost에서 떼어낸 후속 작업
  # (setup_swingmonitor_timer.sh 주석 참고).
  for name in dailyscan strategyscan etfstrategyscan anglemomentumscan gongpasanscan week52 batch scanreaper volumebreakout swingmonitor guestbookbackup minutearchive pressrss kiwoomnews quietbook; do
    setup_script="$APP_DIR/scripts/cloud-vm/setup_${name}_timer.sh"
    if [ ! -f "$setup_script" ]; then
      continue  # 아직 배포가 안 닿았으면 다음 회차에 다시 본다
    fi
    marker="$APP_DIR/.timer_${name}.sha256"
    current="$(sha256sum "$setup_script" | cut -d' ' -f1)"
    if [ "$(cat "$marker" 2>/dev/null || echo "")" = "$current" ]; then
      continue
    fi
    # 2026-12-05: 배포 계정 sudoers는 `systemctl restart kiwoom-api` 하나뿐이라 유닛 파일 쓰기(tee)가
    # 항상 거부된다. 그대로 두면 마커가 안 생겨 5분마다 재설치·sudo 인증 실패 로그가 반복됐다
    # (guestbookbackup, 2026-11-21 설치 이후). 비대화형으로 권한만 먼저 묻고, 없으면 같은 스크립트
    # 해시당 한 번만 수동 설치 안내를 남기고 넘어간다. 권한이 생기면 아래 기존 재설치가 그대로 돈다.
    if ! sudo -n -l /usr/bin/tee "/etc/systemd/system/kiwoom-${name}.service" >/dev/null 2>&1; then
      manual_marker="$APP_DIR/.timer_${name}.manual"
      if [ "$(cat "$manual_marker" 2>/dev/null || echo "")" != "$current" ]; then
        printf '%s\n' "$current" > "$manual_marker"
        echo "kiwoom-${name}.timer 설치 스크립트 변경 감지: 배포 계정에 /etc/systemd 쓰기 권한이 없어 ubuntu 계정 수동 설치 필요(setup_${name}_timer.sh)" >&2
      fi
      continue
    fi
    # OnCalendar를 바꾼 뒤에는 start만으로 다음 실행 시각이 새로 계산되지 않을 수 있어 restart한다.
    # 타이머가 Persistent=true라, 오늘 예전 시각(16:00대)에 이미 돌았어도 새 시각(20:10대)이
    # 지난 뒤 재시작하면 "놓친 실행"으로 보고 여섯 개가 한꺼번에 즉시 돈다(daily_scan이 끝나기
    # 전에 DB 전용 스캔이 먼저 도는 순서 역전 포함). 마지막 실행 기록(stamp)을 지금으로 맞춰
    # 그 몰아치기를 막는다 - 다음 실행은 새 시각의 다음 회차다.
    if bash "$setup_script" >/dev/null \
        && sudo touch "/var/lib/systemd/timers/stamp-kiwoom-${name}.timer" \
        && sudo systemctl restart "kiwoom-${name}.timer"; then
      printf '%s\n' "$current" > "$marker"
      echo "kiwoom-${name}.timer 재설치 완료(설치 스크립트 변경 반영)"
    else
      echo "kiwoom-${name}.timer 재설치 실패: 5분 뒤 재시도" >&2
    fi
  done
  return 0
}

# 2026-09-15 장애 대응(1회성): 2026-09-14 23:08 KST 타이머 재설치 직후 스캔이 한꺼번에 떠 VM 응답이
# 전부 멈췄다. 잠금·우선순위가 들어간 새 유닛이 설치되기 전에 이미 떠 있던 스캔은 그대로 남으므로,
# 지금 돌고 있는 스캔 서비스만 한 번 멈춘다(돌고 있지 않으면 아무것도 하지 않는다). 멈춘 스캔은
# 다음 정기 회차(20:10 KST~)에 다시 돌고, 그때까지 화면은 직전 스캔 결과를 그대로 보여준다.
stop_piled_up_scans_once() {
  local marker="$APP_DIR/.scan_pileup_stop_20260915.done"
  local name state stopped=""
  if [ -f "$marker" ]; then
    return 0
  fi
  for name in dailyscan strategyscan anglemomentumscan gongpasanscan week52 batch; do
    # Type=oneshot 서비스는 실행 중에 "activating" 상태라 is-active로는 잡히지 않는다.
    state="$(systemctl show -p ActiveState --value "kiwoom-${name}.service" 2>/dev/null || echo "")"
    if [ "$state" = "activating" ] || [ "$state" = "active" ]; then
      if sudo systemctl stop "kiwoom-${name}.service"; then
        stopped="$stopped $name"
      fi
    fi
  done
  touch "$marker"
  echo "몰린 스캔 정리(1회성): 멈춘 서비스=[${stopped# }]"
  return 0
}

run_price_recap_cleanup_once() {
  if [ -f "$PRICE_RECAP_CLEANUP_MARKER" ]; then
    return 0
  fi
  if [ ! -f "$MOMENTUM_DB" ]; then
    return 0  # DB가 아직 없으면(모멘텀 배치 첫 실행 전) 정리할 것도 없음 - 다음 회차 재확인
  fi
  # 2026-09-14: 뉴스 모멘텀 배치가 백그라운드로 옮겨가 같은 news_momentum.db를 동시에 쓸 수 있어
  # 배치 전용 잠금을 잡고 실행한다. 배치가 도는 중이면 잠금을 못 잡아 아래 실패 분기로 가고
  # 마커가 남지 않으니 다음 5분 회차가 다시 시도한다.
  if flock -n "$MOMENTUM_LOCK" "$PYTHON" "$APP_DIR/cleanup_price_recap_topics.py" \
      --db "$MOMENTUM_DB" --backup-dir "$APP_DIR/backups" --apply; then
    touch "$PRICE_RECAP_CLEANUP_MARKER"
    echo "가격서술 노이즈 이슈 정리 완료(1회성)"
  else
    echo "가격서술 노이즈 이슈 정리 실패: 5분 뒤 재시도" >&2
  fi
  return 0
}

# Pattern/strategy code changes used to wait for the next daily timer, which
# made a newly deployed search rule look broken for up to a day. Refresh the
# DB-only pattern cache and the strategy cache once after a deploy. The lock
# prevents overlapping refreshes when several commits arrive close together.
# 2026-11-08: 모양 선정(검색기 5개 메뉴) 엔진만 바뀐 배포는 전체 재스캔(패턴·전략·ETF, 약 3분) 대신
# shape_scan.py 하나만 다시 돈다. 전체 재스캔(rescan_patterns.py)은 끝에서 이미 shape_scan을 부른다.
# auto-wave.js는 VM 감시 경로 밖이라 FastAPI 재시작 없이 pull만 되므로 이 경로로 따로 반영한다.
run_shape_selection_refresh_after_deploy() {
  local shape_rule_paths="scripts/cloud-vm/shape_scan.py scripts/cloud-vm/shape_scan.js scripts/cloud-vm/chart_flow_scan.py scripts/cloud-vm/chart_flow_scan.js js/auto-wave.js"
  if api_deploy_window_protected; then
    return 0
  fi
  # shellcheck disable=SC2086  # 공백으로 나눈 경로 목록이라 일부러 따옴표를 뺀다
  if [ -z "${LAST_DEPLOYED:-}" ] || ! git cat-file -e "${LAST_DEPLOYED}^{commit}" 2>/dev/null \
      || git diff --quiet "$LAST_DEPLOYED" "$REMOTE" -- $shape_rule_paths; then
    return 0
  fi
  (
    flock -n 210 || exit 0
    echo "$(date -u +%Y-%m-%dT%H:%M:%SZ) shape selection refresh started"
    nice -n 10 "$PYTHON" "$APP_DIR/scheduled_job.py" refresh-shape "$PYTHON" "$APP_DIR/shape_scan.py" \
      || echo "shape selection refresh failed; daily scan will retry" >&2
    echo "$(date -u +%Y-%m-%dT%H:%M:%SZ) shape selection refresh finished"
  ) 200>&- 210>"$SEARCH_SCAN_LOCK" >>"$SEARCH_SCAN_LOG" 2>&1 &
  disown
}

run_search_scan_refresh_after_deploy() {
  if [ "$(id -un)" != "goodbyestarwars" ]; then
    echo "검색 스캔 갱신 건너뜀: 실행 사용자가 goodbyestarwars가 아닙니다."
    return 0
  fi
  # 2026-09-14 사용자 지시("20:00시까지는 스캔 돌리지마"): 평일 장중(08:00~20:00 KST, NXT
  # 프리마켓~애프터마켓 마감)에 배포되면 재스캔을 건너뛴다. 20:00 뒤 정기 스캔 타이머
  # (daily_scan·strategy_scan)가 새 규칙으로 다시 돈다.
  if api_deploy_window_protected; then
    echo "검색 스캔 갱신 건너뜀: 장중(평일 08:00~20:00 KST) - 20:00 이후 정기 스캔이 반영"
    return 0
  fi
  # 2026-09-15 실측(/health/load): 배포마다 도는 재스캔 rescan_patterns.py가 코어 약 50%를 3분 넘게 썼고,
  # 같은 창에서 FastAPI 수집기 전체는 약 1%였다. 검색 규칙 코드가 바뀐 배포에서만 다시 돈다.
  # 직전 배포 SHA를 모르거나 이 체크아웃에 없으면 예전처럼 돈다.
  local scan_rule_paths="scripts/cloud-vm/pattern_detect.py scripts/cloud-vm/rescan_patterns.py scripts/cloud-vm/strategy_scan.py scripts/cloud-vm/etf_strategy_scan.py scripts/cloud-vm/invest_signal.py scripts/cloud-vm/invest_opinion.py scripts/cloud-vm/daily_scan_cache.py scripts/cloud-vm/scan_forward.py data/ :(exclude)data/world-map.js :(exclude)data/company-profiles.js :(exclude)data/chart-history/ :(exclude)data/stock-stories.js :(exclude)data/stories/"
  # shellcheck disable=SC2086  # 공백으로 나눈 경로 목록이라 일부러 따옴표를 뺀다
  if [ -n "${LAST_DEPLOYED:-}" ] && git cat-file -e "${LAST_DEPLOYED}^{commit}" 2>/dev/null \
      && git diff --quiet "$LAST_DEPLOYED" "$REMOTE" -- $scan_rule_paths; then
    echo "검색 스캔 갱신 건너뜀: 검색 규칙 코드 변경 없음"
    run_shape_selection_refresh_after_deploy
    return 0
  fi
  (
    flock -n 210 || exit 0
    echo "$(date -u +%Y-%m-%dT%H:%M:%SZ) search scan refresh started"
    # 2026-09-15: 정기 스캔 타이머와 같은 공용 잠금으로 줄 세우고 우선순위를 낮춘다(스캔이 몰려
    # 1코어 VM 응답이 전부 멈췄던 장애). flock은 기다렸다가 차례가 오면 실행한다.
    nice -n 10 "$PYTHON" "$APP_DIR/scheduled_job.py" refresh-pattern "$PYTHON" "$APP_DIR/rescan_patterns.py" \
      || echo "pattern cache refresh failed; daily timer will retry" >&2
    nice -n 10 "$PYTHON" "$APP_DIR/scheduled_job.py" refresh-strategy "$PYTHON" "$APP_DIR/strategy_scan.py" --non-etf \
      || echo "strategy cache refresh failed; strategy timer will retry" >&2
    nice -n 10 "$PYTHON" "$APP_DIR/scheduled_job.py" refresh-etf "$PYTHON" "$APP_DIR/etf_strategy_scan.py" \
      || echo "ETF strategy cache refresh failed; ETF strategy timer will retry" >&2
    echo "$(date -u +%Y-%m-%dT%H:%M:%SZ) search scan refresh finished"
  ) 200>&- 210>"$SEARCH_SCAN_LOCK" >>"$SEARCH_SCAN_LOG" 2>&1 &
  disown
}

run_off_hours_maintenance_if_due() {
  local hour
  local today_kst
  local last_run
  hour="$(TZ=Asia/Seoul date +%H)"
  today_kst="$(TZ=Asia/Seoul date +%F)"
  last_run="$(cat "$MAINTENANCE_MARKER" 2>/dev/null || echo "")"

  # 새벽 03:00~05:00 KST에만 하루 한 번 실행한다. 별도 flock으로 감싸
  # 유지보수가 길어져도 다음 배포 회차가 서로 막히지 않게 한다.
  if [ "$hour" -lt 3 ] || [ "$hour" -ge 5 ] || [ "$last_run" = "$today_kst" ]; then
    return 0
  fi
  (
    flock -n 211 || exit 0
    # 03:00의 대기자 하나가 공용 잠금에 줄을 선다. -n 재시도는 긴 스캔과 뉴스
    # 모멘텀 슬라이스 사이의 짧은 틈을 계속 놓쳐 9/27 이후 백업이 멈췄다.
    # 별도 트리거 잠금(211)이 중복 대기를 막고, 최대 4시간 기다린다. 실제 유지보수는
    # 여전히 스캔과 겹치지 않으며 09:00 장 시작 전 off-hours 가드도 유지한다.
    maint_wait_started="$(date +%s)"
    if "$PYTHON" "$APP_DIR/scheduled_job.py" maintenance "$PYTHON" "$APP_DIR/maintenance.py"; then
      printf '%s\n' "$today_kst" > "$MAINTENANCE_MARKER.tmp"
      mv "$MAINTENANCE_MARKER.tmp" "$MAINTENANCE_MARKER"
      echo "장외 VM 유지보수 완료: $today_kst wait_plus_run_sec=$(($(date +%s) - maint_wait_started))"
    else
      maint_status=$?
      if [ "$maint_status" = "76" ]; then
        echo "스캔 잠금 대기 4시간 초과 - 다음 회차에서 재시도"
        # 2026-10-11: 9/27 이후 매일 03~05시에 이 문구만 남고 유지보수·백업이 멈춘 원인(누가 .scan_serial.lock을 쥐는지)을
        # 알 수 없어 진단 한 줄을 남긴다. 판정 로직은 바꾸지 않는다.
        echo "  lock holder: $( (fuser -v "$APP_DIR/.scan_serial.lock" 2>&1; ps -eo pid,etime,cmd | grep -E '[s]can|[b]atch' | head -3) | tr '
' ' ' | cut -c1-300)"
      else
        echo "장외 VM 유지보수 실패: 다음 5분 회차에서 재시도" >&2
      fi
    fi
  ) 200>&- 211>"$MAINTENANCE_TRIGGER_LOCK" >>"$APP_DIR/maintenance.log" 2>&1 &
  disown
}

LAST_DEPLOYED="$(cat "$DEPLOYED_FILE" 2>/dev/null || echo "")"
git fetch origin master -q
REMOTE="$(git rev-parse origin/master)"
DEPLOY_OCCURRED=0
POST_CHECK=skipped

# 2026-09-14 사용자 승인: master가 바뀔 때마다(js/css만 바뀐 커밋도) FastAPI를 재시작하고
# 검색 스캔을 다시 돌려, 연속 머지 때 WebSocket이 끊기고 1코어 VM이 무거워졌다(같은 날 라이브
# 측정: 같은 소켓의 핸드셰이크가 몇 분 사이 3초 <-> 9초 넘게 무응답). VM이 실제로 실행하거나
# 로컬에서 읽는 경로가 바뀐 커밋에만 복사·재시작·재스캔한다.
# - scripts/cloud-vm/: VM 코드 전부
# - data/: sector_cards.py가 ../../data/sectors-v3.js를 로컬에서 읽는다. 다른 data/*.js는
#   GitHub Pages URL로 받아 재시작과 무관하지만, 앞으로 로컬로 읽는 파일이 생겨도 빠지지
#   않게 디렉터리째 본다(data/ 변경은 드물다).
# 회사 소개·종목 스토리 정적 자료는 브라우저 전용이다. 격주 데이터 갱신으로 VM을 재시작하거나 스캔하지 않는다.
VM_WATCH_PATHS="scripts/cloud-vm/ data/ :(exclude)data/world-map.js :(exclude)data/company-profiles.js :(exclude)data/chart-history/ :(exclude)data/stock-stories.js :(exclude)data/stories/ :(exclude)data/official-economic-calendar.js"

# 2026-12-31 사용자 지시: 평일 휴장일에는 지킬 장이 없으므로 아래 보호를 풀어 준다.
# 공통 market_calendar.is_kr_trading_day로만 판정한다. 파이썬 실행·모듈·날짜 오류나 달력에 없는 해는
# "휴장일"을 출력하지 못하므로 거래일로 보고 보호를 유지한다.
is_confirmed_kr_market_holiday() {
  local today_kst answer
  today_kst="$(TZ=Asia/Seoul date +%F)" || return 1
  answer="$(PYTHONPATH="$APP_DIR" timeout 10 "$PYTHON" -c '
import sys
from datetime import datetime
from market_calendar import is_kr_trading_day
print("open" if is_kr_trading_day(datetime.strptime(sys.argv[1], "%Y-%m-%d")) else "holiday", end="")
' "$today_kst" 2>/dev/null)" || return 1
  [ "$answer" = "holiday" ]
}

# 배포·배포 후 재스캔이 함께 쓰는 보호 시간: 거래일 08:00~20:00 KST.
api_deploy_window_protected() {
  local kst_dow kst_hm
  kst_dow="$(TZ=Asia/Seoul date +%u)"
  kst_hm=$((10#$(TZ=Asia/Seoul date +%H%M)))
  [ "$kst_dow" -le 5 ] && [ "$kst_hm" -ge 800 ] && [ "$kst_hm" -lt 2000 ] || return 1
  ! is_confirmed_kr_market_holiday
}

# 2026-12-24: 거래량 폭발 뒤 눌림 매수 모의 기록(주문 없음). kiwoom-minutedaily가 그날 1분봉을 다 받은 뒤에만
# 하루 한 번 돈다. 저장된 파일만 읽어 외부 호출이 없고, 실패하면 한 시간 뒤 다시 시도한다.
run_volume_dip_shadow_if_due() {
  local source="/var/lib/minute_lab/daily_status.json"
  local marker="$APP_DIR/.volume_dip_shadow_source.sha256"
  local failed="$APP_DIR/.volume_dip_shadow.failed"
  local current
  if [ ! -r "$source" ] || [ ! -f "$APP_DIR/volume_dip_shadow.py" ] || api_deploy_window_protected; then
    return 0
  fi
  current="$(cat "$source" "$APP_DIR/volume_dip_shadow.py" | sha256sum | cut -d' ' -f1)"
  if [ "$(cat "$marker" 2>/dev/null || echo "")" = "$current" ] \
      || [ -n "$(find "$failed" -mmin -60 2>/dev/null)" ]; then
    return 0
  fi
  (
    flock -n 212 || exit 0
    if nice -n 15 timeout --signal=TERM --kill-after=30s 20m "$PYTHON" "$APP_DIR/volume_dip_shadow.py"; then
      printf '%s\n' "$current" > "$marker.tmp"
      mv "$marker.tmp" "$marker"
      rm -f "$failed"
    else
      touch "$failed"
      echo "$(date -u +%Y-%m-%dT%H:%M:%SZ) 거래량 눌림 모의 기록 실패: 한 시간 뒤 재시도" >&2
    fi
  ) 200>&- 212>"$APP_DIR/.volume_dip_shadow.lock" >>"$APP_DIR/volume-dip-shadow.log" 2>&1 &
  disown
  return 0
}

deploy_pending_revision() {
if [ "$LAST_DEPLOYED" != "$REMOTE" ]; then
  # 직전 배포 SHA를 모르거나(첫 실행·파일 유실) 이 체크아웃에 없는 커밋이면 판단할 수
  # 없으니 예전처럼 전부 수행한다. git diff는 커밋 트리끼리 비교하므로 스파스 체크아웃과 무관하다.
  VM_CODE_CHANGED=1
  # shellcheck disable=SC2086  # VM_WATCH_PATHS는 공백으로 나눈 경로 목록이라 일부러 따옴표를 뺀다
  if [ -n "$LAST_DEPLOYED" ] && git cat-file -e "${LAST_DEPLOYED}^{commit}" 2>/dev/null \
      && git diff --quiet "$LAST_DEPLOYED" "$REMOTE" -- $VM_WATCH_PATHS; then
    VM_CODE_CHANGED=0
  fi

  # Preserve the deployed SHA so the pending backend revision is retried after 20:00.
  # Do not pull/copy backend files or restart a live signal producer during the session.
  if [ "$VM_CODE_CHANGED" = "1" ] && api_deploy_window_protected; then
    echo "VM 배포 보류: 평일 08:00~20:00 KST 신호 피드 보호 (pending=$REMOTE)"
    return 0
  fi
  git pull origin master -q

  if [ "$VM_CODE_CHANGED" = "1" ]; then
    # Fetch/pull may span the start of the protected window.
    if api_deploy_window_protected; then
      echo "VM 배포 보류: pull 중 보호 시간 진입 (pending=$REMOTE)"
      return 0
    fi
    # SQLite 백업은 198MB DB에서 배포를 장시간 붙잡고 VM 자원을 소모하므로 비활성화한다.
    # 기존 backups 파일은 유지하며, 필요할 때 별도 수동 백업으로 처리한다.
    echo "SQLite deploy backup disabled"

    cp "$APP_DIR"/scripts/cloud-vm/*.py "$APP_DIR"/

    # 이 sudo는 기존 FastAPI 배포가 원래 사용하던 재시작 권한이다.
    # 모멘텀 배치 자체에는 sudo나 별도 systemd 유닛이 없다.
    sudo systemctl restart kiwoom-api
    # 2026-09-17: 회귀 점검이 실패해도 여기서 중단하지 않는다. set -e로 끊기면 아래 SHA
    # 기록까지 못 가고, 5분 뒤 같은 커밋을 다시 배포하며 FastAPI를 또 재시작한다. 실제로
    # 이날 아침 기동 시간(41~64초)이 점검 대기(25초)를 넘기면서 이 재시작 루프가 돌았다.
    # 배포는 일어난 대로 기록하고, 점검 결과는 deploy.log와 저널에 남겨 눈에 띄게 한다.
    if "$PYTHON" "$APP_DIR/post_deploy_check.py" --base-only; then
      POST_CHECK=ok
    else
      POST_CHECK=failed
      echo "배포 후 회귀 점검 실패 - 재배포 루프를 막기 위해 SHA는 기록한다(재시작은 이미 끝났다)" >&2
    fi
    DEPLOY_OCCURRED=1
  else
    echo "VM 실행 경로($VM_WATCH_PATHS) 변경 없음 - FastAPI 재시작·검색 스캔 재실행 생략"
  fi

  # 재시작을 건너뛰어도 SHA는 기록한다 - 안 하면 5분마다 같은 커밋을 다시 판정한다.
  printf '%s\n' "$REMOTE" > "$DEPLOYED_FILE"
  echo "$(date -u +%Y-%m-%dT%H:%M:%SZ) deployed $REMOTE vm_code_changed=$VM_CODE_CHANGED post_check=$POST_CHECK" >> "$APP_DIR/deploy.log"
  # 점검이 실패했으면 재스캔은 돌리지 않는다 - API가 성치 않은 상태에서 1코어 VM에 무거운
  # 작업을 얹지 않는다. 다음 커밋이 배포될 때 정상 경로로 다시 돈다.
  if [ "$DEPLOY_OCCURRED" = "1" ] && [ "$POST_CHECK" = "ok" ]; then
    run_search_scan_refresh_after_deploy
  elif [ "$VM_CODE_CHANGED" = "0" ]; then
    run_shape_selection_refresh_after_deploy
  fi
fi
}
deploy_pending_revision

# 유지보수 대기자를 먼저 등록해 뉴스 모멘텀의 연속 슬라이스가 백업을 굶기지 않게 한다.
# 두 작업은 같은 스캔 잠금 아래에서만 실제 실행된다.
run_off_hours_maintenance_if_due || true
# 실패해도 위 배포 결과와 FastAPI 재시작 성공을 되돌리거나 비정상 종료시키지 않는다.
run_news_momentum_if_due "$DEPLOY_OCCURRED" || true
run_price_recap_cleanup_once || true
# 실패해도 배포 결과를 되돌리지 않는다 - 다음 5분 회차에서 다시 시도한다.
ensure_volume_breakout_timer || true
stop_piled_up_scans_once || true
ensure_scan_timers_current || true
run_volume_dip_shadow_if_due || true

# 2026-08-03: 주요 엔드포인트 로컬 응답시간을 5분마다 기록(GET /health/latency로 노출) -
# VM 장애 진단 때 "느려진 것 같다"를 매번 SSH로 curl -w 재던 걸 자동화한 것. 엔드포인트가
# 느려도(최악의 경우 5개 x 25초 타임아웃) 이 배포 타이머 자체가 막히면 안 되므로 백그라운드로
# 던지고 기다리지 않는다 - latency_monitor.py 내부에서 각 호출을 개별 예외 처리하고 결과를
# 파일에 추가만 하므로, 이 회차가 안 끝난 채 다음 5분 회차가 겹쳐도(위 flock과 무관하게 이
# 백그라운드 프로세스는 별도) 로그 줄이 뒤섞이는 정도이지 크래시하지 않는다.
# 2026-09-15 부하 절감: 무거운 엔드포인트(외국인 수급·뉴스 등 7개)를 5분마다 부르던 것을 15분마다로
# 줄인다(e2-micro 부하). 이 스크립트는 5분 주기라 매시 00·15·30·45분이 들어간 회차에서만 잰다.
if [ $((10#$(date -u +%M) % 15)) -lt 5 ]; then
  "$PYTHON" "$APP_DIR/latency_monitor.py" 200>&- >/dev/null 2>&1 &
  disown
fi

