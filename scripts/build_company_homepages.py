# -*- coding: utf-8 -*-
"""종목분석 회사 소개용 공식 홈페이지 링크를 DART 기업개황(company.json)의 hm_url에서 모아
data/company-homepages.js(window.COMPANY_HOMEPAGES)를 만든다(2026-12-21).

- 회사 소개 정적 자료(data/company-profiles.js)의 sourceCode(우선주는 보통주 코드)만 조회한다.
- DART 키는 환경변수 DART_API_KEY에서만 읽는다(Git·로그에 남기지 않는다). 서버(Oracle)의 기존
  비공개 키로 장외에 한 번 실행하고 결과 JS만 커밋한다. 호출 간격 0.12초, 한도 오류 시 중단.
- 값이 없거나 형식이 이상한 회사는 넣지 않는다(화면은 링크를 숨긴다). 기존 값은 덮어쓰지 않고 유지한다.

사용:  DART_API_KEY=... python3 scripts/build_company_homepages.py [--profiles PATH] [--out PATH]
"""

import argparse
import json
import os
import re
import sys
import time
from datetime import datetime, timedelta, timezone
from pathlib import Path
from urllib.parse import urlparse

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE / 'cloud-vm'))

_HOST_RE = re.compile(r'^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,}$', re.I)


def normalize_homepage(value):
    """DART hm_url 원문을 안전한 http(s) URL로 정리한다. 쓸 수 없으면 None."""
    text = str(value or '').strip()
    if not text:
        return None
    text = re.split(r'[\s,;]+', text)[0].strip('<>()[]"\'')
    if not text or text in ('-', '없음', '해당없음'):
        return None
    if not re.match(r'^[a-z][a-z0-9+.-]*://', text, re.I):
        if ':' in text.split('/')[0]:
            return None
        text = 'http://' + text
    parsed = urlparse(text)
    if parsed.scheme.lower() not in ('http', 'https'):
        return None
    host = (parsed.hostname or '').lower()
    if not _HOST_RE.match(host) or parsed.username or parsed.password:
        return None
    return parsed.geturl().rstrip('/') if not parsed.path.strip('/') and not parsed.query else parsed.geturl()


def load_source_codes(path):
    text = Path(path).read_text(encoding='utf-8')
    payload = text.split('window.COMPANY_PROFILES=', 1)[1].rsplit(';', 1)[0]
    companies = json.loads(payload)['companies']
    return sorted({item.get('sourceCode') or code for code, item in companies.items()})


def main():
    import dart_client

    parser = argparse.ArgumentParser()
    parser.add_argument('--profiles', default=str(HERE.parent / 'data/company-profiles.js'))
    parser.add_argument('--out', default=str(HERE.parent / 'data/company-homepages.js'))
    parser.add_argument('--limit', type=int)
    args = parser.parse_args()

    key = os.environ.get('DART_API_KEY', '').strip()
    if not key:
        print('DART_API_KEY 환경변수가 필요합니다. 기존 파일은 유지됩니다.', file=sys.stderr)
        return 2
    codes = load_source_codes(args.profiles)
    if args.limit:
        codes = codes[:args.limit]
    out = Path(args.out)
    existing = {}
    if out.exists():
        try:
            existing = json.loads(out.read_text(encoding='utf-8').split('window.COMPANY_HOMEPAGES=', 1)[1]
                                  .rsplit(';', 1)[0]).get('homepages', {})
        except Exception:
            existing = {}
    corp_map = dart_client.get_corp_code_map(key)
    homepages = dict(existing)
    stats = {'no_corp': 0, 'no_url': 0, 'bad_url': 0, 'ok': 0, 'error': 0}
    for i, code in enumerate(codes, 1):
        corp = corp_map.get(code)
        if not corp:
            stats['no_corp'] += 1
            continue
        try:
            info = dart_client.call_company(key, corp)
        except dart_client.DartRateLimitError as exc:
            print('호출 한도로 중단: %s' % exc, file=sys.stderr)
            break
        except Exception as exc:  # 네트워크 일시 오류는 해당 종목만 건너뛴다.
            stats['error'] += 1
            print('%s 실패: %s' % (code, str(exc)[:80]), file=sys.stderr)
            time.sleep(1)
            continue
        raw = (info or {}).get('hm_url')
        if not str(raw or '').strip():
            stats['no_url'] += 1
        else:
            url = normalize_homepage(raw)
            if url:
                homepages[code] = url
                stats['ok'] += 1
            else:
                stats['bad_url'] += 1
        time.sleep(0.12)
        if i % 200 == 0:
            print('진행 %d/%d %s' % (i, len(codes), stats), flush=True)

    data = {'asOf': datetime.now(timezone(timedelta(hours=9))).date().isoformat(),
            'source': 'DART 기업개황(hm_url)', 'count': len(homepages), 'homepages': dict(sorted(homepages.items()))}
    out.write_text('window.COMPANY_HOMEPAGES=' + json.dumps(data, ensure_ascii=False, separators=(',', ':')) + ';\n',
                   encoding='utf-8')
    print('완료: %d개 홈페이지, 통계 %s' % (len(homepages), stats))
    return 0


if __name__ == '__main__':
    sys.exit(main())
