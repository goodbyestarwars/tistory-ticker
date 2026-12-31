"""Execute real deployment functions with inert git/copy/systemctl stubs."""
from pathlib import Path
import os
import shutil
import subprocess
import sys

import pytest

ROOT = Path(__file__).resolve().parents[1]
BASH = (r'C:\Program Files\Git\bin\bash.exe' if os.name == 'nt' else shutil.which('bash'))
SCRIPT = (ROOT/'scripts/cloud-vm/deploy_check.sh').read_text(encoding='utf-8')


def function(name):
    start = SCRIPT.index(name + '() {')
    return SCRIPT[start:SCRIPT.index('\n}\n', start)+3]


@pytest.mark.parametrize('day,hm,changed,crosses,expected', [
    (2, '0759', 1, False, 'new'), (2, '0800', 1, False, 'old'),
    (2, '0900', 1, False, 'old'), (2, '1535', 1, False, 'old'),
    (2, '1959', 1, False, 'old'), (2, '2000', 1, False, 'new'),
    (6, '0900', 1, False, 'new'), (7, '0900', 1, False, 'new'),
    (2, '0900', 0, False, 'new'), (2, '0759', 1, True, 'old')])
def test_pending_backend_keeps_sha_and_retries_after_session(tmp_path, day, hm, changed, crosses, expected):
    if not BASH or not Path(BASH).exists():
        pytest.skip('bash is unavailable')
    script = function('is_confirmed_kr_market_holiday') + function('api_deploy_window_protected') + function('deploy_pending_revision')
    script += f'''
set -euo pipefail
APP_DIR="$PWD"
DEPLOYED_FILE="$PWD/deployed"
LAST_DEPLOYED=old
REMOTE=new
DEPLOY_OCCURRED=0
POST_CHECK=skipped
VM_WATCH_PATHS='scripts/cloud-vm/ data/'
PYTHON=post_check
hm={hm}
printf old > "$DEPLOYED_FILE"
date() {{
  case "$*" in
    +%u) printf {day} ;;
    +%H%M) printf '%s' "$hm" ;;
    *) printf test-time ;;
  esac
}}
git() {{
  case "$1" in
    cat-file) return 0 ;;
    diff) return {changed} ;;
    pull) printf 'pull\\n' >> calls; {'hm=0800' if crosses else ':'} ;;
  esac
}}
cp() {{ printf 'copy\\n' >> calls; }}
sudo() {{ printf 'restart\\n' >> calls; }}
post_check() {{ printf 'check\\n' >> calls; }}
run_search_scan_refresh_after_deploy() {{ printf 'rescan\\n' >> calls; }}
run_shape_selection_refresh_after_deploy() {{ :; }}
deploy_pending_revision
'''
    result = subprocess.run([BASH, '-c', script], cwd=tmp_path, capture_output=True,
                            text=True, encoding='utf-8', timeout=15)
    assert result.returncode == 0, result.stderr
    assert (tmp_path/'deployed').read_text().strip() == expected
    calls = (tmp_path/'calls').read_text().splitlines() if (tmp_path/'calls').exists() else []
    if expected == 'old':
        assert calls == (['pull'] if crosses else [])
        assert not (tmp_path/'deploy.log').exists()
    elif changed:
        assert calls == ['pull', 'copy', 'restart', 'check', 'rescan']
    else:
        assert calls == ['pull']


def run_guard(tmp_path, body, day='2026-12-31', dow=4, hm='0900', calendar=True, python=None):
    """실제 셸 함수를 실제 market_calendar.py와 함께 돌린다. date만 고정한다."""
    if not BASH or not Path(BASH).exists():
        pytest.skip('bash is unavailable')
    if calendar:
        shutil.copy(ROOT/'scripts/cloud-vm/market_calendar.py', tmp_path)
    python = python or Path(sys.executable).as_posix()
    script = function('is_confirmed_kr_market_holiday') + function('api_deploy_window_protected') + f'''
set -euo pipefail
APP_DIR=.
PYTHON="{python}"
date() {{
  case "$*" in
    +%u) printf {dow} ;;
    +%H%M) printf '%s' "{hm}" ;;
    +%F) printf '%s' "{day}" ;;
    *) printf test-time ;;
  esac
}}
''' + body
    result = subprocess.run([BASH, '-c', script], cwd=tmp_path, capture_output=True,
                            text=True, encoding='utf-8', timeout=30)
    assert result.returncode == 0, result.stderr
    return result.stdout


GUARD = 'if api_deploy_window_protected; then echo protected; else echo open; fi\n'


@pytest.mark.parametrize('day,dow,hm,expected', [
    ('2026-12-31', 4, '0900', 'open'), ('2027-01-01', 5, '1500', 'open'),
    ('2026-12-30', 3, '0900', 'protected'), ('2027-01-04', 1, '0800', 'protected'),
    ('2027-01-04', 1, '2000', 'open'), ('2028-01-03', 1, '0900', 'protected')])
def test_weekday_holiday_is_not_protected(tmp_path, day, dow, hm, expected):
    assert run_guard(tmp_path, GUARD, day, dow, hm).strip() == expected


@pytest.mark.parametrize('broken', [
    dict(calendar=False), dict(python='./no-such-python'), dict(day='not-a-date')])
def test_calendar_failure_keeps_protection(tmp_path, broken):
    assert run_guard(tmp_path, GUARD, **broken).strip() == 'protected'


@pytest.mark.parametrize('name', [
    'run_shape_selection_refresh_after_deploy', 'run_search_scan_refresh_after_deploy'])
@pytest.mark.parametrize('day,dow,runs', [('2026-12-31', 4, True), ('2026-12-30', 3, False)])
def test_rescans_follow_the_same_guard(tmp_path, name, day, dow, runs):
    body = function(name) + f'''
LAST_DEPLOYED=old
REMOTE=new
SEARCH_SCAN_LOCK=scan.lock
SEARCH_SCAN_LOG=scan.log
id() {{ printf goodbyestarwars; }}
git() {{ [ "$1" = cat-file ]; }}
flock() {{ return 0; }}
nice() {{ printf 'scan\\n' >> calls; }}
disown() {{ :; }}
{name}
wait
'''
    run_guard(tmp_path, body, day, dow)
    assert (tmp_path/'calls').exists() is runs
