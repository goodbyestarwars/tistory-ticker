"""Refresh per-company source observations; never infer a new industry here.

Raw excerpts/checkpoints stay in an explicitly supplied local cache directory.
The public file records source availability and exact-text corroboration only.
"""
import argparse
import hashlib
import json
import re
import threading
import time
from datetime import datetime, timedelta, timezone
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path
from build_company_profiles import _download, _OverviewParser, source_url, load_universe
from build_site_sectors import read_js, ROOT
from sector_verification import normalize

_lock = threading.Lock()
_last = 0.0


def collect(code, cache, as_of):
    global _last
    path = cache / (code + '.json')
    if path.exists():
        old = json.loads(path.read_text(encoding='utf-8'))
        if old.get('identityMatched') and old.get('retrievedAt') == as_of:
            return old
    try:
        with _lock:
            time.sleep(max(0, .15 - (time.monotonic() - _last)))
            _last = time.monotonic()
        html = _download(source_url(code))
        parser = _OverviewParser()
        parser.feed(html)
        identity = bool(re.search(r'data-cd=["\']' + re.escape(code) + r'["\']', html))
        row = dict(code=code, url=source_url(code), retrievedAt=as_of,
                   identityMatched=identity, paragraphs=parser.paragraphs,
                   sha256=hashlib.sha256(html.encode('utf-8')).hexdigest(),
                   status='retrieved' if identity and parser.paragraphs else
                   'identity_mismatch' if parser.paragraphs else 'empty')
    except Exception as error:
        row = dict(code=code, url=source_url(code), status='failed', error=type(error).__name__)
    path.write_text(json.dumps(row, ensure_ascii=False), encoding='utf-8')
    return row


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--cache', type=Path, required=True)
    parser.add_argument('--collect', action='store_true')
    parser.add_argument('--as-of', default=datetime.now(timezone(timedelta(hours=9))).date().isoformat())
    args = parser.parse_args()
    args.cache.mkdir(parents=True, exist_ok=True)
    targets, _ = load_universe(ROOT / 'data/krx_map.js')
    if args.collect:
        with ThreadPoolExecutor(max_workers=2) as pool:
            futures = [pool.submit(collect, code, args.cache, args.as_of) for code in targets]
            for index, future in enumerate(as_completed(futures), 1):
                future.result()
                if index % 100 == 0 or index == len(futures):
                    print('Observed', index, '/', len(futures), flush=True)
    result = {}
    current=read_js(ROOT/'data/site-sector-map.js','window.KRICS_MAP=')
    for code in targets:
        path = args.cache / (code + '.json')
        raw = json.loads(path.read_text(encoding='utf-8')) if path.exists() else {}
        # Missing/foreign-company overviews are never promoted to verified.
        result[code] = {key: raw.get(key) for key in (
            'status', 'retrievedAt', 'sha256', 'identityMatched', 'fallbackStatus', 'listingCheck')}
        result[code]['url'] = source_url(code)
        statement=(current.get(code) or {}).get('classificationEvidence') or ''
        result[code]['evidenceTextMatched']=bool(statement and raw.get('identityMatched') and any(normalize(statement) in normalize(p) for p in raw.get('paragraphs', [])))
        result[code]['evidenceDigest']=hashlib.sha256(statement.encode('utf-8')).hexdigest()
    payload = dict(asOf=args.as_of, scope='source-observation-not-revenue-audit',
                   companies=result)
    text = 'window.SITE_SECTOR_VERIFICATION=' + json.dumps(payload, ensure_ascii=False, separators=(',', ':')) + ';\n'
    (ROOT / 'data/site-sector-verification.js').write_text(text, encoding='utf-8')
    print('Observation manifest:', len(result), 'companies')


if __name__ == '__main__':
    main()
