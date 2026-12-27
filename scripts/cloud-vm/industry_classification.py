"""Shared display classification. WICS valuation/scan inputs remain independent."""
import json
import logging
import re
from pathlib import Path

VERSION = 'familiar-v3'
_cache = None
_listed_names = None


def _data_file(filename):
    here = Path(__file__).resolve().parent
    return next((p for p in (here / '../../data' / filename, here / 'data' / filename) if p.is_file()), None)


def listed_names():
    """{종목코드: 종목명}. 화면 검색과 같은 원본(data/krx_map.js)의 일반주·스팩·ETF·ETN이다.

    업종 분류(load_map)에는 ETF가 없고 이름도 화면과 다른 종목이 있어 이름 확인에는 이 목록을 쓴다.
    data/가 바뀌면 배포가 서버를 다시 시작하므로 한 번만 읽는다. 읽지 못하면 빈 목록이다.
    """
    global _listed_names
    if _listed_names is None:
        path = _data_file('krx_map.js')
        if path is None:
            logging.getLogger('main').warning('krx_map.js unavailable; stock names cannot be verified')
            return {}
        # KRX_MAP은 "이름":"코드", KRX_ETN은 ["이름","코드"] 형식이다(scripts/krx_map_io.py).
        _listed_names = {m.group(2): m.group(1) for m in re.finditer(
            r'"([^"]+)"[:,]"([0-9][0-9A-Z]{5})"', path.read_text(encoding='utf-8'))}
    return _listed_names


def load_map():
    global _cache
    if _cache is not None:
        return _cache
    path = _data_file('site-sector-map.js')
    if path is None:
        raise RuntimeError('KRICS classification asset unavailable')
    text = path.read_text(encoding='utf-8')
    prefix = 'window.KRICS_MAP='
    if not text.startswith(prefix):
        raise ValueError('Invalid KRICS asset')
    data, _ = json.JSONDecoder().raw_decode(text[len(prefix):])
    if not data:
        raise ValueError('Empty KRICS classification')
    _cache = data
    return data


def label(info):
    """종목 하나의 표시 업종: 토스식 작은 산업(data/toss-style-industry.js) → 기존 사이트 섹터."""
    info = info or {}
    toss = info.get('tossIndustry') or {}
    return toss.get('industry') or info.get('industry')


def groups():
    result = {}
    for code, row in load_map().items():
        result.setdefault(label(row), []).append(dict(code=code, name=row['name'], market=row['market']))
    return result


def display_rows(payload):
    """Regroup public strategy output without changing calculation or saved scan."""
    import copy
    result = copy.deepcopy(payload)
    mapping = load_map()
    for key, category in (result.get('categories') or {}).items():
        if key == 'etfReturn' or key.startswith('etf_'):
            continue
        grouped = {}
        for group in (category.get('sectors') or {}).values():
            for raw in group.get('matches') or []:
                row = dict(raw)
                info = mapping.get(str(row.get('code') or '')) or {}
                row['calculationSector'] = row.get('sector') or group.get('name')
                row['sector'] = label(info) or '업종 미확인'
                row['industry'] = row['sector']
                grouped.setdefault(row['sector'], dict(name=row['sector'], matches=[]))['matches'].append(row)
        category['sectors'] = grouped
        for row in category.get('nearMisses') or []:
            row['calculationSector'] = row.get('sector')
            row['sector'] = label(mapping.get(str(row.get('code') or ''))) or '업종 미확인'
    result['classification'] = dict(basis='9Pay 사업분야', version=VERSION, asOf='2026-12-06', calculationBasis='기존 WICS 판정 유지')
    return result
