"""토스식 대분류→작은 산업 분류가 전 종목에 하나씩 붙는지 검사."""
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]

def _site():
    text = (ROOT / 'data/site-sector-map.js').read_text(encoding='utf-8')
    head, tail = text.split(';\nwindow.SITE_SECTOR_META=')
    return json.loads(head[len('window.KRICS_MAP='):]), json.loads(tail.rstrip().rstrip(';'))

def test_every_code_has_one_toss_industry_in_tree():
    rows, meta = _site()
    tree = meta['tossIndustryTree']
    leaf_parent = {leaf: parent for parent, leaves in tree.items() for leaf in leaves}
    assert len(leaf_parent) == sum(len(v) for v in tree.values()), '작은 산업 이름 중복'
    for code, row in rows.items():
        toss = row['tossIndustry']
        assert leaf_parent[toss['industry']] == toss['sector'], code
    pending = {c for c, r in rows.items() if not r['tossIndustry']['reviewed']}
    assert pending == set(meta['tossIndustryPending'])
    assert len(pending) < len(rows) * 0.05

def test_known_companies_and_preferred_share_follow_company():
    rows, _ = _site()
    assert rows['005930']['tossIndustry']['industry'] == '종합반도체'
    assert rows['247540']['tossIndustry']['industry'] == '배터리소재'
    assert rows['003490']['tossIndustry']['industry'] == '항공사'
    assert rows['005935']['tossIndustry'] == rows['005930']['tossIndustry']

def test_existing_site_sector_contract_kept():
    rows, meta = _site()
    assert meta['version'] == 'familiar-v3'
    assert all(r['sector'] and r['industry'] for r in rows.values())
