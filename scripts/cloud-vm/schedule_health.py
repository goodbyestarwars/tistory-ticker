"""Sanitized, read-only systemd schedule snapshot for the owner dashboard."""
import os
import re
import subprocess
import threading
import time
import json
from datetime import datetime, timezone, timedelta

KST = timezone(timedelta(hours=9))
JOBS = (
    ('deploy', 'VM 배포·점검'),
    ('dailyscan', '기본 패턴·일봉'),
    ('etfstrategyscan', 'ETF 일별'),
    ('anglemomentumscan', '각도 모멘텀'),
    ('gongpasanscan', '공파산'),
    ('week52', '52주'),
    ('batch', '재무·수급 배치'),
    ('strategyscan', '비ETF 주별'),
    ('volumebreakout', '장중 거래량'),
    ('scanreaper', '스캔 마감'),
    ('swingmonitor', '스윙 후속'),
    ('minutearchive', '분봉 보관'),
    ('minutedaily', '분봉 일괄'),
    ('quietbook', '호가 1분 기록'),
    ('kiwoomnews', '키움 뉴스 저장'),
    ('pressrss', '언론사 RSS'),
    ('guestbookbackup', '방명록 백업'),
    ('stock-stories', '종목 스토리 갱신'),
)
_UNIT_PREFIX = {'stock-stories': 'ninepay-'}
_CADENCE = {'minutearchive': '평일 20:02', 'minutedaily': '평일 20:30', 'quietbook': '평일 08:40~15:31', 'kiwoomnews': '30분마다', 'pressrss': '매시',
            'guestbookbackup': '일요일 03:00', 'stock-stories': '격주 일요일 10:00'}
_ALL_DAY = {'quietbook'}      # 장중 내내 도는 작업: 도는 동안에는 끝난 시각이 없다
_lock = threading.Lock()
_cache = {'at': 0.0, 'data': None}
# systemctl show는 VM 시간대의 약어로 시각을 찍는다(UTC 또는 KST). 2026-12-01 운영 응답에서 모든 작업이
# '미확인'·다음 실행 없음으로 나왔다 - 'UTC'만 읽어 'Mon 2026-11-30 20:10:04 KST'를 버렸기 때문이다.
_TIME = re.compile(r'\b(\d{4}-\d\d-\d\d) (\d\d:\d\d:\d\d) (UTC|GMT|KST|[+-]\d{2}(?::?\d{2})?)\b')
_ZONES = {'UTC': timezone.utc, 'GMT': timezone.utc, 'KST': timezone(timedelta(hours=9))}
_SLOW_SEC = {'dailyscan': 2 * 3600, 'etfstrategyscan': 3600,
             'anglemomentumscan': 3600, 'gongpasanscan': 3600,
             'week52': 3600, 'batch': 2 * 3600, 'strategyscan': 2 * 3600}
# Heartbeat age limits: daily jobs record even on holidays; weekly/weekday timers get their gap.
_STALE_SEC = {'deploy': 10**9, 'strategyscan': 8 * 86400, 'volumebreakout': 4 * 86400}


def _kst_stamp(value):
    hit = _TIME.search(value or '')
    if not hit:
        return None
    day, clock, zone = hit.groups()
    if zone in _ZONES:
        tz = _ZONES[zone]
    else:
        digits = zone[1:].replace(':', '')
        offset = timedelta(hours=int(digits[:2]), minutes=int(digits[2:4] or 0))
        tz = timezone(offset if zone[0] == '+' else -offset)
    return datetime.fromisoformat(day + 'T' + clock).replace(tzinfo=tz).astimezone(KST).isoformat(timespec='seconds')


def _read_units():
    names = [f"{_UNIT_PREFIX.get(key, 'kiwoom-')}{key}.{suffix}" for key, _ in JOBS for suffix in ('service', 'timer')]
    completed = subprocess.run(['systemctl', 'show', *names, '-p', 'Id', '-p', 'ActiveState',
                                '-p', 'Result', '-p', 'ExecMainStatus', '-p', 'ExecMainStartTimestamp',
                                '-p', 'ExecMainExitTimestamp', '-p', 'NextElapseUSecRealtime',
                                '--no-pager'], capture_output=True, text=True, timeout=5, check=True)
    out = {}
    for block in completed.stdout.strip().split('\n\n'):
        fields = dict(line.split('=', 1) for line in block.splitlines() if '=' in line)
        if fields.get('Id'):
            out[fields['Id']] = fields
    return out


def collect(app_dir=None, now=None, units=None):
    now = now or datetime.now(KST)
    units = _read_units() if units is None else units
    rows = []
    from scheduled_job import CONTRACTS
    try:
        with open(os.path.join(app_dir or os.path.dirname(__file__), 'scheduled_jobs.json'), encoding='utf-8') as stream:
            executions = json.load(stream)
    except (OSError, ValueError):
        executions = {}
    for key, label in JOBS:
        prefix = _UNIT_PREFIX.get(key, 'kiwoom-')
        service = units.get(f'{prefix}{key}.service', {})
        timer = units.get(f'{prefix}{key}.timer', {})
        started = _kst_stamp(service.get('ExecMainStartTimestamp'))
        finished = _kst_stamp(service.get('ExecMainExitTimestamp'))
        duration = None
        if started and finished:
            duration = max(0, int((datetime.fromisoformat(finished) - datetime.fromisoformat(started)).total_seconds()))
        active = timer.get('ActiveState') == 'active'
        result = service.get('Result')
        state = ('미확인' if not timer else '의도적 비활성화' if not active else
                 '오류' if result and result != 'success' else '정상' if finished
                 or (key in _ALL_DAY and service.get('ActiveState') == 'active') else '미확인')
        execution = executions.get(key) or {}
        # 2026-12-01: systemd 시작~종료(elapsed)에는 스캔 직렬 잠금 대기가 들어 있다. 운영에서 ETF·각도·공파산이
        # 실제 3~41초 실행인데 65~110분 대기 때문에 '지연'으로 보였다. 느림은 작업 기록의 실제 실행 시간으로,
        # 대기는 계약 maxWait 초과일 때만 지연으로 본다.
        # 2026-12-27: 휴장·시간 밖으로 건너뛴 기록은 finishedAt만 새로 쓰고 startedAt·waitSec는 직전 거래일 값이 남는다.
        # 그 둘을 빼면 이틀짜리 실행이 되어 주말마다 '지연'으로 보였으므로 실행·대기 시간을 계산하지 않는다.
        skipped = execution.get('state') in ('holiday', 'outside_window')
        run_sec = None
        try:
            if not skipped and execution.get('startedAt') and execution.get('finishedAt'):
                run_sec = max(0, int((datetime.fromisoformat(execution['finishedAt'])
                                      - datetime.fromisoformat(execution['startedAt'])).total_seconds()))
        except (TypeError, ValueError):
            run_sec = None
        wait_sec = execution.get('waitSec') if not skipped and isinstance(execution.get('waitSec'), (int, float)) else None
        slow_basis = run_sec if run_sec is not None else duration
        if state == '정상' and slow_basis is not None and slow_basis > _SLOW_SEC.get(key, 10**9):
            state = '지연'
        max_wait = (CONTRACTS.get(key) or {}).get('maxWait')
        if state == '정상' and wait_sec is not None and max_wait and wait_sec > max_wait:
            state = '지연'
        # scheduled_jobs.json is the heartbeat: every terminal record overwrites finishedAt.
        beat = execution.get('finishedAt')
        if (active and beat and service.get('ActiveState') != 'activating'
                and (now - datetime.fromisoformat(beat)).total_seconds() > _STALE_SEC.get(key, 26 * 3600)):
            state = '멈춤'
        progress = None
        try:
            with open(os.path.join(app_dir or os.path.dirname(__file__), 'scan_progress_' + key + '.json'), encoding='utf-8') as stream:
                candidate = json.load(stream)
            if (candidate.get('runStartedAt') == execution.get('startedAt')
                    and execution.get('state') == 'running'
                    and isinstance(candidate.get('processed'), int)
                    and isinstance(candidate.get('total'), int)
                    and 0 <= candidate['processed'] <= candidate['total']
                    and candidate['total'] > 0):
                progress = {field: candidate.get(field) for field in
                            ('runStartedAt', 'updatedAt', 'phase', 'processed', 'total', 'unit')}
        except (OSError, ValueError, AttributeError, TypeError):
            pass
        rows.append({'progress': progress, 'id': key, 'name': label, 'state': state, 'lastStartedAt': started,
                     'lastSuccessAt': finished if result == 'success' else None,
                     'lastResult': result, 'nextRunAt': _kst_stamp(timer.get('NextElapseUSecRealtime')),
                     'elapsedSec': duration, 'runSec': run_sec, 'waitSec': int(wait_sec) if wait_sec is not None else None,
                     'contract': CONTRACTS.get(key) or ({'cadenceKST': _CADENCE[key]} if key in _CADENCE else None),
                     'lastExecution': executions.get(key)})
    marker = os.path.join(app_dir or os.path.dirname(__file__), '.off_hours_maintenance_last_run_date')
    try:
        with open(marker, encoding='ascii') as stream:
            last_date = stream.read().strip()
        datetime.strptime(last_date, '%Y-%m-%d')
    except (OSError, ValueError):
        last_date = None
    days_old = (now.date() - datetime.fromisoformat(last_date).date()).days if last_date else None
    maintenance_state = '미확인' if days_old is None else '오류' if days_old > 1 else '정상'
    next_maintenance = now.replace(hour=3, minute=0, second=0, microsecond=0)
    if now >= next_maintenance:
        next_maintenance += timedelta(days=1)
    rows.append({'id': 'maintenance', 'name': '장외 백업·정리', 'state': maintenance_state,
                 'lastSuccessAt': last_date, 'nextRunAt': next_maintenance.isoformat(timespec='seconds'),
                 'lastResult': 'success' if last_date else None, 'elapsedSec': None,
                 'contract': CONTRACTS['maintenance'], 'lastExecution': executions.get('maintenance')})
    return {'asOf': now.isoformat(timespec='seconds'), 'jobs': rows}


def snapshot():
    now = time.monotonic()
    with _lock:
        if _cache['data'] is not None and now - _cache['at'] < 60:
            return _cache['data']
        try:
            data = collect()
        except (OSError, subprocess.SubprocessError, ValueError):
            data = {'asOf': datetime.now(KST).isoformat(timespec='seconds'), 'jobs': [], 'state': '미확인'}
        _cache.update(at=now, data=data)
        return data
