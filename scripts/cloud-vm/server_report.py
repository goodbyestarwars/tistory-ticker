"""서버 현황 수집·보관(2026-12-23 사용자 지시): Oracle(9pay)·google-gcp·google-mcp.

세 서버가 같은 collect()를 쓴다. 읽기만 하며 아무것도 지우지 않는다. 표준 라이브러리만 쓴다.
Google 서버는 `python3 server_report.py --post URL --name NAME --token-file PATH`로 보고하고,
Oracle API는 token이 맞는 보고만 허용 필드를 골라 저장한다.
"""
import hmac
import json
import os
import re
import shutil
import socket
import subprocess
import sys
import tempfile
import time
import urllib.request

APP_DIR = os.path.dirname(os.path.abspath(__file__))
REPORT_DIR = os.path.join(APP_DIR, 'server_reports')
TOKEN_FILE = os.environ.get('SERVER_REPORT_TOKEN_FILE', '/etc/kiwoom-api/server-report-token')
SERVERS = (('9pay', 'Oracle 사이트 백엔드'), ('google-gcp', 'Google 자동매매'), ('google-mcp', 'Google 개인 MCP'))
REMOTE = ('google-gcp', 'google-mcp')
FOLDERS = ('/tmp', '/var/tmp', '/var/log', '/var/cache', '/var/backups', '/var/lib/docker', '/opt')
OLD_TMP_SEC = 7 * 86400
STALE_SEC = 3 * 3600
LOCAL_TTL_SEC = 600
# systemd-run이 이름 없이 만든 일회성 작업(run-u36904.service 등). 운영 서비스가 아니라 상태를 올리지 않는다.
ONE_OFF_UNIT = re.compile(r'run-(u\d+|p\d+-i\d+|r[0-9a-f]{32})\.(service|scope)')
_local = {'at': 0.0, 'data': None}


def _run(args, timeout=60):
    try:
        return subprocess.run(args, capture_output=True, text=True, timeout=timeout).stdout
    except (OSError, subprocess.SubprocessError):
        return ''


def _du(path):
    """(바이트, 일부만 읽음). 없거나 읽지 못하면 (None, True)."""
    try:
        done = subprocess.run(['du', '-xsb', path], capture_output=True, text=True, timeout=60)
        head = done.stdout.split()
        return (int(head[0]) if head else None), done.returncode != 0
    except (OSError, subprocess.SubprocessError, ValueError):
        return None, True


def _meminfo():
    out = {}
    try:
        with open('/proc/meminfo') as stream:
            for line in stream:
                key, _, rest = line.partition(':')
                out[key] = int(rest.split()[0]) * 1024
    except (OSError, ValueError, IndexError):
        pass
    return out


def _walk_bytes(root, keep, now):
    count = total = 0
    for base, _, files in os.walk(root):
        for name in files:
            try:
                st = os.lstat(os.path.join(base, name))
            except OSError:
                continue
            if keep(name, st, now):
                count += 1
                total += st.st_size
    return count, total


def collect(now=None):
    now = now or time.time()
    disk = shutil.disk_usage('/')
    mem = _meminfo()
    folders = list(FOLDERS)
    try:
        folders += sorted('/home/' + n for n in os.listdir('/home'))
    except OSError:
        pass
    sizes = []
    for path in folders:
        if not os.path.isdir(path):
            continue
        size, partial = _du(path)
        sizes.append({'path': path, 'bytes': size, 'partial': partial})
    old = _walk_bytes('/tmp', lambda n, st, t: t - st.st_mtime >= OLD_TMP_SEC, now)
    rotated = _walk_bytes('/var/log', lambda n, st, t: n.endswith(('.gz', '.1', '.old')), now)
    apt = _walk_bytes('/var/cache/apt', lambda n, st, t: n.endswith('.deb'), now)
    failed = [line.split()[0] for line in _run(['systemctl', '--failed', '--plain', '--no-legend'], 15).splitlines() if line.split()]
    try:
        with open('/proc/uptime') as stream:
            uptime = int(float(stream.read().split()[0]))
    except (OSError, ValueError, IndexError):
        uptime = None
    return {
        'at': int(now),
        'host': socket.gethostname(),
        'diskTotal': disk.total, 'diskFree': disk.free,
        'memTotal': mem.get('MemTotal'), 'memAvailable': mem.get('MemAvailable'),
        'swapTotal': mem.get('SwapTotal'), 'swapFree': mem.get('SwapFree'),
        'uptimeSec': uptime,
        'rebootRequired': os.path.exists('/var/run/reboot-required'),
        'failedUnits': failed[:20],
        'folders': sorted(sizes, key=lambda r: -(r['bytes'] or 0)),
        'cleanup': [
            {'name': '7일 넘은 /tmp 파일', 'count': old[0], 'bytes': old[1]},
            {'name': '지난 로그(.gz/.1/.old)', 'count': rotated[0], 'bytes': rotated[1]},
            {'name': 'apt 설치 파일 캐시', 'count': apt[0], 'bytes': apt[1]},
        ],
    }


def _num(value):
    return value if isinstance(value, (int, float)) and not isinstance(value, bool) else None


def sanitize(raw):
    """받은 보고에서 허용 필드만 남긴다. 형식이 아니면 ValueError."""
    if not isinstance(raw, dict) or _num(raw.get('diskTotal')) is None:
        raise ValueError('invalid report')
    text = lambda v: str(v)[:120]
    rows = lambda key: [r for r in (raw.get(key) if isinstance(raw.get(key), list) else [])[:30] if isinstance(r, dict)]
    out = {key: _num(raw.get(key)) for key in ('at', 'diskTotal', 'diskFree', 'memTotal', 'memAvailable',
                                              'swapTotal', 'swapFree', 'uptimeSec')}
    failed = raw.get('failedUnits') if isinstance(raw.get('failedUnits'), list) else []
    out.update(host=text(raw.get('host', '')), rebootRequired=raw.get('rebootRequired') is True,
               failedUnits=[text(v) for v in failed[:20]],
               folders=[{'path': text(r.get('path', '')), 'bytes': _num(r.get('bytes')), 'partial': r.get('partial') is True}
                        for r in rows('folders')],
               cleanup=[{'name': text(r.get('name', '')), 'count': _num(r.get('count')), 'bytes': _num(r.get('bytes'))}
                        for r in rows('cleanup')])
    return out


def token_ok(given, token_file=None):
    try:
        with open(token_file or TOKEN_FILE, encoding='ascii') as stream:
            expected = stream.read().strip()
    except OSError:
        return False
    return len(expected) >= 32 and hmac.compare_digest(expected.encode(), str(given or '').encode('utf-8'))


def save(name, raw, report_dir=None, now=None):
    if name not in REMOTE:
        raise ValueError('unknown server')
    data = sanitize(raw)
    data['receivedAt'] = int(now or time.time())
    folder = report_dir or REPORT_DIR
    os.makedirs(folder, exist_ok=True)
    fd, tmp = tempfile.mkstemp(dir=folder, suffix='.tmp')
    with os.fdopen(fd, 'w', encoding='utf-8') as stream:
        json.dump(data, stream, ensure_ascii=False)
    os.replace(tmp, os.path.join(folder, name + '.json'))


def _read(name, folder):
    try:
        with open(os.path.join(folder, name + '.json'), encoding='utf-8') as stream:
            return json.load(stream)
    except (OSError, ValueError):
        return None


def judge(data, now):
    """(상태, 사유 목록)."""
    if not data:
        return '미확인', ['아직 보고가 없습니다']
    if now - (data.get('receivedAt') or data.get('at') or 0) > STALE_SEC:
        return '멈춤', ['3시간 넘게 보고가 없습니다']
    notes = []
    failed = data.get('failedUnits') or []
    one_off = [name for name in failed if ONE_OFF_UNIT.fullmatch(name)]
    failed = [name for name in failed if name not in one_off]
    if failed:
        notes.append('실패한 서비스: ' + ', '.join(failed))
    total, free = data.get('diskTotal'), data.get('diskFree')
    if total and free is not None and (total - free) / total >= 0.85:
        notes.append('디스크 85% 이상')
    total, free = data.get('memTotal'), data.get('memAvailable')
    if total and free is not None and free / total < 0.1:
        notes.append('가용 메모리 10% 미만')
    if data.get('rebootRequired'):
        notes.append('재부팅 필요')
    state = '오류' if failed else '주의' if notes else '정상'
    if one_off:
        notes.append('참고: 일회성 작업 실패 %d건' % len(one_off))
    return state, notes


def snapshot(report_dir=None, now=None, local=None):
    """세 서버 현황. Oracle 보고 파일(root 타이머)이 없으면 API 프로세스 권한으로 직접 읽는다(10분 캐시)."""
    now = now or time.time()
    folder = report_dir or REPORT_DIR
    rows = []
    for name, label in SERVERS:
        data = _read(name, folder)
        if name == '9pay' and (not data or now - (data.get('at') or 0) > STALE_SEC):
            if local is None and (not _local['data'] or time.monotonic() - _local['at'] > LOCAL_TTL_SEC):
                _local.update(at=time.monotonic(), data=collect(now))
            data = local or _local['data']
        state, notes = judge(data, now)
        rows.append({'id': name, 'name': label, 'state': state, 'notes': notes, 'report': data})
    return {'servers': rows}


def main(argv=None):
    import argparse
    parser = argparse.ArgumentParser()
    parser.add_argument('--post')
    parser.add_argument('--name', default='9pay')
    parser.add_argument('--token-file')
    parser.add_argument('--out')
    args = parser.parse_args(argv)
    report = collect()
    if args.out:  # Oracle: root 타이머가 자기 서버 결과를 파일로 남긴다
        os.makedirs(os.path.dirname(args.out), exist_ok=True)
        with open(args.out + '.tmp', 'w', encoding='utf-8') as stream:
            json.dump(report, stream, ensure_ascii=False)
        os.chmod(args.out + '.tmp', 0o644)
        os.replace(args.out + '.tmp', args.out)
    elif args.post:
        with open(args.token_file, encoding='ascii') as stream:
            token = stream.read().strip()
        request = urllib.request.Request(args.post, data=json.dumps({'name': args.name, 'report': report}).encode(),
                                         headers={'Content-Type': 'application/json', 'X-Server-Report-Token': token,
                                                  'User-Agent': '9pay-server-report'})
        urllib.request.urlopen(request, timeout=30).read()
    else:
        print(json.dumps(report, ensure_ascii=False, indent=1))


if __name__ == '__main__':
    sys.exit(main())
