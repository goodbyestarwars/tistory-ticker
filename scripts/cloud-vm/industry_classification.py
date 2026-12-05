"""Shared display classification. WICS valuation/scan inputs remain independent."""
import json
from pathlib import Path

VERSION = 'familiar-v2'
_cache = None


def load_map():
    global _cache
    if _cache is not None:
        return _cache
    here = Path(__file__).resolve().parent
    candidates = (here / '../../data/site-sector-map.js', here / 'data/site-sector-map.js')
    path = next((p for p in candidates if p.is_file()), None)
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


def groups():
    result = {}
    for code, row in load_map().items():
        result.setdefault(row['industry'], []).append(dict(code=code, name=row['name'], market=row['market']))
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
                row['sector'] = info.get('industry') or '업종 미확인'
                row['industry'] = row['sector']
                grouped.setdefault(row['sector'], dict(name=row['sector'], matches=[]))['matches'].append(row)
        category['sectors'] = grouped
        for row in category.get('nearMisses') or []:
            row['calculationSector'] = row.get('sector')
            row['sector'] = (mapping.get(str(row.get('code') or '')) or {}).get('industry') or '업종 미확인'
    result['classification'] = dict(basis='9Pay 사업분야', version=VERSION, asOf='2026-12-05', calculationBasis='기존 WICS 판정 유지')
    return result
