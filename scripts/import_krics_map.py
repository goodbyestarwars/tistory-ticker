#!/usr/bin/env python3
"""Import a user-supplied KRX classification PDF; never crawl KRX internals.

Requires PyMuPDF only for this offline import. Runtime uses the generated JS.
"""
import argparse
import hashlib
import json
from pathlib import Path
import re

ROOT = Path(__file__).resolve().parents[1]
LABELS = {'금융및부동산':'금융 및 부동산', '배터리및전기장비':'배터리 및 전기장비',
          '무역및물류서비스':'무역 및 물류서비스', '자동차및부품':'자동차 및 부품',
          '반도체및디스플레이':'반도체 및 디스플레이',
          '헬스케어제품및서비스':'헬스케어제품 및 서비스', '제약및바이오':'제약 및 바이오'}
ROW = re.compile(
    r'(?m)^A([0-9A-Z]{6})\n(KR[0-9A-Z]{10})\n([^\n]+)\n([^\n]+)\n'
    r'\[(\d{2})\]\s*([^\n]+)\n\[(\d{2})\]\s*([^\n]+)')


def parse_pages(pages):
    result = {}
    for number, text in enumerate(pages, 1):
        matches = ROW.findall(text)
        expected = re.findall(r'(?m)^A[0-9A-Z]{6}$', text)
        if len(matches) != len(expected) or not matches:
            raise ValueError('Incomplete classification page: %d' % number)
        for code, isin, name, market, sector_code, sector, group_code, industry in matches:
            if code in result or market not in ('유가증권', '코스닥'):
                raise ValueError('Duplicate code or unsupported market: ' + code)
            result[code] = dict(name=name.strip(), sector=LABELS.get(sector.strip(), sector.strip()),
                                industry=LABELS.get(industry.strip(), industry.strip()),
                                sectorCode=sector_code, industryCode=sector_code + group_code,
                                market='KOSPI' if market == '유가증권' else 'KOSDAQ')
    if len({r['sectorCode'] for r in result.values()}) != 9 or len({r['industryCode'] for r in result.values()}) != 24:
        raise ValueError('Expected KRICS 9 sectors / 24 industry groups')
    return dict(sorted(result.items()))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('pdf', type=Path)
    parser.add_argument('--as-of', required=True)
    parser.add_argument('--output', type=Path, default=ROOT / 'data/krics-map.js')
    args = parser.parse_args()
    if not re.fullmatch(r'\d{4}-\d{2}-\d{2}', args.as_of):
        parser.error('--as-of must be YYYY-MM-DD (source date, not import date)')
    import pymupdf
    with pymupdf.open(args.pdf) as document:
        data = parse_pages([page.get_text() for page in document])
    meta = dict(basis='KRICS', asOf=args.as_of, sourceFile=args.pdf.name,
                sourceSha256=hashlib.sha256(args.pdf.read_bytes()).hexdigest(),
                sourceUrl='https://index.krx.co.kr/', count=len(data), sectorCount=9, industryCount=24,
                coverage='첨부 기준일 분류표 수록 종목. 이후 신규상장·분류 변경은 미반영.')
    dump = lambda value: json.dumps(value, ensure_ascii=False, separators=(',', ':'))
    args.output.write_text('window.KRICS_MAP=' + dump(data) + ';\nwindow.KRICS_META=' + dump(meta) + ';\n', encoding='utf-8')
    print('KRICS imported:', len(data), 'stocks; 9 sectors / 24 groups;', args.as_of)


if __name__ == '__main__':
    main()
