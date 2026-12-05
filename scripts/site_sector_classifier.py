"""Shared classification: choose one familiar sector from validated business facts.

Evidence extraction and source verification are upstream prerequisites.
No ticker-specific overrides, news counts, or free-text keyword matching.
Used by build_site_sectors.py; no trading/valuation input is changed.
"""
SECTORS = (
    '메모리반도체', '반도체 제조', '반도체 설계·IP', '반도체 장비', '반도체 소재·부품', '반도체 패키징·검사', '반도체·기타', 'PCB·기판', '수동부품', '카메라·광학', '소프트웨어', 'IT서비스', '인터넷 플랫폼', '컴퓨터·주변기기', '휴대폰부품', '전자장비·기기',
    '2차전지', '조선', '방산', '반도체', '자동차', '자동차부품', '금융',
    '원자력', '정보기술', 'AI', '로봇', '전력·전기장비', '발전설비',
    '신재생에너지', '정유·가스', '화학', '철강', '비철금속', '기계·장비',
    '전자부품', '디스플레이', '통신', '우주·항공', '제약·바이오',
    '의료기기·헬스케어', '건설·건자재', '운송·물류', '항공운송',
    '식품·음료', '농업·사료', '화장품', '생활용품', '가전', '패션·섬유',
    '유통', '게임', '미디어·콘텐츠', '여행·레저', '종이·포장재', '환경',
    '부동산·리츠', '상사', '지주·복합기업', '교육·서비스', '기타',
)

def _sector(value):
    if value not in SECTORS:
        raise ValueError('분류사전에 없는 업종: '+str(value))
    return value

def _evidence(row):
    return bool(row.get('source') and row.get('sourceDate') and row.get('verified'))

def classify(facts):
    """facts must use one reconciled revenue scope and a single report period.

    A group with wholly classified/reconciled segments uses the largest sector
    revenue, aggregated across segments. Narrative primary-business evidence is
    used only if unique, actual, and not contradicted by comparable revenues.
    Otherwise the mapped provider industry remains the ordinary, nonempty value.
    """
    base=_sector(facts['baseSector'])
    primary=base
    method='표준 업종 매핑'
    sources=[]
    segments=facts.get('segments',[])
    complete=bool(segments and facts.get('segmentsReconciled'))
    if complete:
        scopes={(r.get('scope'),r.get('period'),r.get('unit')) for r in segments}
        valid=(len(scopes)==1 and all(all(v is not None for v in key) for key in scopes)
               and all(_evidence(r) and isinstance(r.get('revenue'),(int,float))
                       and r['revenue']>=0 and r.get('sector') in SECTORS for r in segments))
        if not valid:
            raise ValueError('매출 비교의 출처·기간·범위·단위·분류를 확인해야 합니다')
        totals={}
        for r in segments:
            totals[r['sector']]=totals.get(r['sector'],0)+r['revenue']
        highest=max(totals.values())
        winners=[k for k,v in totals.items() if v==highest]
        if highest>0 and len(winners)==1:
            primary=winners[0]
            method='동일 기준 사업매출 비교'
            sources=[r['source'] for r in segments]
    else:
        main=[r for r in facts.get('mainBusinesses',[])
              if _evidence(r) and r.get('actualBusiness')
              and r.get('explicitPrimary') and not r.get('contradicted')]
        candidates={_sector(r['sector']) for r in main}
        if len(candidates)==1:
            primary=next(iter(candidates))
            method='명시된 주력 사업'
            sources=[r['source'] for r in main]
    related=[]
    for r in facts.get('relatedBusinesses',[]):
        # A customer industry, news mention, or business plan alone isn't proof.
        if (_evidence(r) and r.get('actualBusiness')
                and r.get('relation') in {'직접사업','연결사업','검증된 자회사 사업'}):
            sector=_sector(r['sector'])
            if sector!=primary and sector not in related:related.append(sector)
    return dict(sector=primary,relatedSectors=related,method=method,
                evidenceSources=sorted(set(sources)))

def verify():
    source={'source':'fixture://validated-report','sourceDate':'2026-12-05',
            'verified':True,'actualBusiness':True,'explicitPrimary':True}
    def main(sector):return dict(source,sector=sector)
    def segment(sector,revenue):
        return dict(source,sector=sector,revenue=revenue,scope='연결',
                    period='2025연간',unit='백만원')
    def related(sector,relation):return dict(source,sector=sector,relation=relation)
    cases=[
        ({'baseSector':'전력·전기장비','mainBusinesses':[main('2차전지')]},'2차전지'),
        ({'baseSector':'정보기술','relatedBusinesses':[related('AI','고객사')]},'정보기술'),
        ({'baseSector':'기계·장비','relatedBusinesses':[related('2차전지','뉴스언급')]},'기계·장비'),
        ({'baseSector':'지주·복합기업','segmentsReconciled':True,
          'segments':[segment('2차전지',70),segment('환경',30)]},'2차전지'),
        ({'baseSector':'지주·복합기업','segmentsReconciled':True,
          'segments':[segment('건설·건자재',45),segment('건설·건자재',10),
                      segment('상사',40),segment('생활용품',5)]},'건설·건자재'),
        ({'baseSector':'기계·장비','mainBusinesses':[main('AI'),main('로봇')]},'기계·장비'),
        ({'baseSector':'정보기술','mainBusinesses':[main('AI')]},'AI'),
        ({'baseSector':'기계·장비','segmentsReconciled':True,
          'segments':[segment('2차전지',50),segment('기계·장비',50)]},'기계·장비'),
    ]
    for facts,expected in cases:assert classify(facts)['sector']==expected
    facts={'baseSector':'발전설비','relatedBusinesses':[related('원자력','직접사업')]}
    assert classify(facts)['relatedSectors']==['원자력']
    facts={'baseSector':'정보기술','relatedBusinesses':[related('AI','고객사')]}
    assert not classify(facts)['relatedSectors']
    invalid={'baseSector':'기계·장비','segmentsReconciled':True,
             'segments':[segment('기계·장비',1),dict(segment('AI',2),period='2026상반기')]}
    try:classify(invalid)
    except ValueError:pass
    else:raise AssertionError('다른 보고기간 혼합 허용')
    for sector in SECTORS:assert classify({'baseSector':sector})['sector']==sector
    print('Algorithm prototype: 11 policy cases and',len(SECTORS),'fallback sectors passed')

if __name__=='__main__':verify()
