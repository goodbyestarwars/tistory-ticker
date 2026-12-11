"""Build shared equity sectors from standard membership and declared facts.

No company override or first-keyword matching. Original KRICS/WICS unchanged.
"""
import collections
import json
from pathlib import Path
from build_company_profiles import load_universe
from site_sector_classifier import classify, SECTORS
from sector_verification import assess, taxonomy_digest
ROOT=Path(__file__).resolve().parents[1]
VERSION='familiar-v3'
STANDARD_GROUPS={
 '가전':['가정용기기와용품','전자제품'],
 '비철금속':['비철금속'], '통신':['다각화된통신서비스','무선통신서비스','통신장비'],
 '정보기술':['소프트웨어','IT서비스','양방향미디어와서비스'],
 '식품·음료':['담배','음료','식품'], '여행·레저':['레저용장비와제품','호텔,레스토랑,레저'],
 '교육·서비스':['상업서비스와공급품','교육서비스','다각화된소비자서비스'],
 '운송·물류':['해운사','운송인프라','도로와철도운송','항공화물운송과물류'],
 '상사':['무역회사와판매업체','판매업체'],
 '유통':['전문소매','식품과기본식료품소매','백화점과일반상점','인터넷과카탈로그소매'],
 '금융':['은행','손해보험','카드','기타금융','생명보험','증권','창업투자'],
 '부동산·리츠':['부동산'], '생활용품':['가구','가정용품','문구류'],
 '건설·건자재':['건축제품','건설','건축자재'], '패션·섬유':['섬유,의류,신발,호화품'],
 '미디어·콘텐츠':['출판','광고','방송과엔터테인먼트'],
 '전력·전기장비':['복합유틸리티','전기유틸리티','전기제품','전기장비'],
 '종이·포장재':['종이와목재','포장재'], '제약·바이오':['제약','생명과학도구및서비스','생물공학'],
 '정유·가스':['가스유틸리티','석유와가스'],
 '전자부품':['컴퓨터와주변기기','사무용전자제품','핸드셋','전자장비와기기'],
 '자동차':['자동차'], '자동차부품':['자동차부품'], '철강':['철강'],
 '화장품':['화장품'], '게임':['게임엔터테인먼트'], '지주·복합기업':['복합기업'],
 '의료기기·헬스케어':['건강관리업체및서비스','건강관리장비와용품','건강관리기술'],
 '디스플레이':['디스플레이장비및부품','디스플레이패널'], '화학':['화학'],
 '우주·항공':['우주항공과국방'], '발전설비':['에너지장비및서비스'],
 '반도체':['반도체와반도체장비'], '조선':['조선'], '기계·장비':['기계'],
 '항공운송':['항공사'], '기타':['기타'],
}
STANDARD_TO_SITE={source:site for site,sources in STANDARD_GROUPS.items() for source in sources}
KRICS_TO_SITE={
 '자본재':'기계·장비','소재':'화학','제약 및 바이오':'제약·바이오',
 '반도체 및 디스플레이':'반도체','자유소비재':'생활용품','IT 하드웨어':'전자부품',
 '필수소비재':'생활용품','자동차 및 부품':'자동차부품',
 '헬스케어제품 및 서비스':'의료기기·헬스케어','배터리 및 전기장비':'전력·전기장비',
 '금융':'금융','IT 소프트웨어':'정보기술','콘텐츠':'미디어·콘텐츠','IT 서비스':'정보기술',
 '미디어':'미디어·콘텐츠','에너지':'정유·가스','무역 및 물류서비스':'운송·물류',
 '부동산':'부동산·리츠','기업서비스':'교육·서비스','기초화학':'화학',
 '복합기업':'지주·복합기업','모빌리티서비스':'운송·물류','유틸리티':'전력·전기장비',
 '통신서비스':'통신',
}
def read_js(path,prefix):
    text=path.read_text(encoding='utf-8')
    return json.JSONDecoder().raw_decode(text[text.index(prefix)+len(prefix):])[0]

def investor_display(row, taxonomy):
    """Display taxonomy only; preserve canonical industry and historical statistics."""
    fact=taxonomy['facts'].get(row['companyCode'])
    if fact:
        return dict(sector=fact['sector'],subsector=fact['subsector'],
                    method=fact['method'],reviewRequired=True,evidence=fact)
    base=row['sector']
    parent=next((p for p,children in taxonomy['groups'].items() if base in children), '업종 미확인')
    pair=taxonomy['standard'].get(base,{}).get(row.get('standardIndustry'))
    sector=pair[0] if pair else parent
    detail=row.get('detailEvidence') or {}
    sub=pair[1] if pair else {'반도체 제조':'반도체 제조(세부 미확인)',
         '반도체':'반도체·기타','전자장비·기기':'전자장비(세부 미확인)',
         '기타':'업종 미확인'}.get(base,base)
    if (detail.get('verified') and detail.get('parent')=='반도체'
            and detail.get('sector')==base and detail.get('displaySubsectorSource')
            and detail.get('displaySubsectorReviewedAt') and detail.get('displaySubsector')):
        sub=detail['displaySubsector']
    return dict(sector=sector,subsector='' if sub==sector else sub,
                method='공개 표준 업종 세분화' if pair else '기존 대표 업종 계층화',
                reviewRequired=bool((row.get('verification') or {}).get('reviewRequired')
                                    or base in {'기타','전자장비·기기','반도체·기타'}))


def build():
    official=read_js(ROOT/'data/krics-map.js','window.KRICS_MAP=')
    standard=read_js(ROOT/'data/standard-industry-map.js','window.STANDARD_INDUSTRY_MAP=')
    evidence=read_js(ROOT/'data/site-sector-evidence.js','window.SITE_SECTOR_EVIDENCE=')['companies']
    profiles=read_js(ROOT/'data/company-profiles.js','window.COMPANY_PROFILES=')['companies']
    details=read_js(ROOT/'data/site-sector-detail-evidence.js','window.SITE_SECTOR_DETAIL_EVIDENCE=')['companies']
    verification_path=ROOT/'data/site-sector-verification.js'
    verification=read_js(verification_path,'window.SITE_SECTOR_VERIFICATION=') if verification_path.exists() else {}
    _,aliases=load_universe(ROOT/'data/krx_map.js')
    names=read_js(ROOT/'data/krx_map.js','window.KRX_MAP=')
    names_by_code={code:name for name,code in names.items()}
    taxonomy=read_js(ROOT/'data/investor-sector-taxonomy.js','window.INVESTOR_SECTOR_TAXONOMY=')
    toss=read_js(ROOT/'data/toss-style-industry.js','window.TOSS_STYLE_INDUSTRY=')
    leaf_parent={leaf:parent for parent,leaves in toss['tree'].items() for leaf in leaves}
    if set(toss['defaultsBySiteSector'])!=set(SECTORS) or any(l not in leaf_parent for l in list(toss['companies'].values())+list(toss['defaultsBySiteSector'].values())):
        raise ValueError('토스식 산업 분류표와 배정 불일치')
    flattened=[label for children in taxonomy['groups'].values() for label in children]
    if len(flattened)!=len(set(flattened)) or set(flattened)!=set(SECTORS):
        raise ValueError('투자자 표시 분류의 누락 또는 중복')
    output={}
    for code,canonical in sorted(aliases.items()):
        original=official.get(code) or official.get(canonical) or {}
        row=standard['companies'].get(code) or standard['companies'].get(canonical) or {}
        base=STANDARD_TO_SITE.get(row.get('industry')) or KRICS_TO_SITE.get(original.get('industry')) or '기타'
        facts=dict(evidence.get(canonical) or evidence.get(code) or {},baseSector=base)
        decision=classify(facts)
        main=facts.get('mainBusinesses',[])
        detail=details.get(canonical) or details.get(code)
        source_code=(profiles.get(code) or {}).get('sourceCode')
        if not detail and source_code and source_code!=code:
            shared=details.get(source_code)
            if shared and shared.get('statement')==(profiles.get(code) or {}).get('summary'):
                detail=shared
        parent=decision['sector']
        if detail and detail.get('verified') and detail.get('parent')==parent:
            if detail['sector'] not in SECTORS or not all(detail.get(k) for k in ('statement','source','sourceDate')):
                raise ValueError('세부 사업 근거 부족: '+code)
            decision.update(sector=detail['sector'],method='검토된 제품·공정 역할',evidenceSources=[detail['source']])
        elif parent=='정보기술':
            decision['sector']={'소프트웨어':'소프트웨어','IT서비스':'IT서비스','양방향미디어와서비스':'인터넷 플랫폼'}.get(row.get('industry'),'정보기술')
        elif parent=='전자부품':
            decision['sector']={'컴퓨터와주변기기':'컴퓨터·주변기기','사무용전자제품':'컴퓨터·주변기기','핸드셋':'휴대폰부품','전자장비와기기':'전자장비·기기'}.get(row.get('industry'),'전자부품')
        elif parent=='반도체':
            decision['sector']='반도체·기타'

        output[code]=dict(original, name=row.get('name') or names_by_code.get(code) or original.get('name') or code,
            market=original.get('market') or '미확인',sector=decision['sector'],industry=decision['sector'],
            officialSector=original.get('sector'),officialIndustry=original.get('industry'),
            standardIndustry=row.get('industry'),standardIndustryId=row.get('industryId'),
            companyCode=canonical,businessTags=[decision['sector']]+decision['relatedSectors'],
            classificationSource=decision['method'],classificationEvidence=(detail['statement'] if decision['method']=='검토된 제품·공정 역할' else (main[0].get('statement') if main else None)) or row.get('industry') or original.get('industry') or '공개 업종자료 미수록',
            evidenceSources=decision['evidenceSources'] or ([standard['sourceUrl']] if row else []),
            classificationVersion=VERSION,detailEvidence=detail if detail and detail.get('parent')==parent else None)
        observation=dict((verification.get('companies') or {}).get(canonical) or {})
        if any(item.get('verified') and item.get('reviewType')=='공식 사업소개 대조' and item.get('reviewedAt')==verification.get('asOf') for item in main):
            observation['businessReviewed']=True
        output[code]['verification']=assess(output[code],observation)
        if facts.get('auditReview'):
            output[code]['verification'].update(decisionMethod='P1',reviewRequired=True)
            output[code]['verification']['reviewReasons'].append(facts['auditReview'])
        output[code]['taxonomyRevision']=taxonomy_digest(SECTORS)
        reviewed=toss['companies'].get(canonical) or toss['companies'].get(code)
        leaf=reviewed or toss['defaultsBySiteSector'][decision['sector']]
        output[code]['tossIndustry']=dict(sector=leaf_parent[leaf],industry=leaf,reviewed=bool(reviewed),
            source='사업 요약 검토' if reviewed else '신규·근거 없음: 사이트 섹터 기본값(검토 대기)')
    for row in output.values():
        row['investorDisplay']=investor_display(output.get(row['companyCode'],row),taxonomy)
    groups=collections.defaultdict(list)
    for code,row in output.items():groups[row['industry']].append((code,row['name']))
    security_path=ROOT/'data/security-issuer-map.js'
    securities=read_js(security_path,'window.SECURITY_ISSUER_MAP=')['securities'] if security_path.exists() else {}
    meta=dict(basis='9Pay 사업분야',version=VERSION,asOf=standard['asOf'],standardAsOf=standard['asOf'],
        officialAsOf='2026-10-30',count=len(output),companyCount=len(set(aliases.values())),
        dictionary=list(SECTORS),groups=len(groups),sourceCounts=dict(collections.Counter(r['classificationSource'] for r in output.values())),
        taxonomyRevision=taxonomy_digest(SECTORS),verificationAsOf=verification.get('asOf'),
        nonEquityCodes=sorted(code for code,row in securities.items() if row.get('type') in {'fund','etf','etn','spac'}),
        verificationCounts=dict(collections.Counter(r['verification']['sourceStatus'] for r in output.values())),
        note='공개 표준 업종과 출처에 명시된 주력 사업을 적용하고, 검토된 실제 제품·공정 역할로 IT 업종을 세분화. 매출 전수검증·공식 KRICS 대체·과거 당시 구성 복원 아님.')
    meta.update(tossIndustryVersion=toss['version'],tossIndustryTree=toss['tree'],
                tossIndustryPending=sorted(c for c,r in output.items() if not r['tossIndustry']['reviewed']))
    meta.update(investorDisplayVersion=taxonomy['version'],
                investorDisplayGroups=len({r['investorDisplay']['sector'] for r in output.values()}))
    return output,meta,groups

def main():
    output,meta,groups=build()
    dump=lambda o:json.dumps(o,ensure_ascii=False,separators=(',',':'))
    (ROOT/'data/site-sector-map.js').write_text('window.KRICS_MAP='+dump(output)+';\nwindow.SITE_SECTOR_META='+dump(meta)+';\n',encoding='utf-8',newline='\n')
    lines=['# 사이트 공통 업종 분류','',meta['note'],'',
        f"기준일 {meta['asOf']} · {meta['count']:,}종목 코드 · {meta['companyCount']:,}개 회사 기준 코드 · 표시 업종 {meta['groups']}개",'',
        '| 업종 | 종목 수 | 예시 |','|---|---:|---|']
    for label,items in sorted(groups.items()):lines.append('| '+label+' | '+str(len(items))+' | '+', '.join(n for c,n in items[:6])+' |')
    lines+=['','## 적용 규칙','','대표 업종은 동일 기준 매출 비교 → 명시된 주력 사업 → 표준 업종 매핑 순서로 결정한다. 이번 입력에는 매출 비교 확정 자료가 없으므로 명시된 사업 사실과 표준 업종을 사용한다.',
        '표준 79개 업종의 변환표는 build_site_sectors.py, 공통 판정은 site_sector_classifier.py, 명시된 사업 근거는 data/site-sector-evidence.js다.',
        'IT서비스/소프트웨어/인터넷 플랫폼 및 휴대폰부품/컴퓨터·주변기기는 공개 표준 업종으로 나눈다. 반도체·PCB·카메라·수동부품은 site-sector-detail-evidence.js의 검토된 제품 사실을 적용한다. 신규 종목은 표준 업종으로 먼저 연결하고 근거 없는 제품 역할은 추정하지 않는다.',
        '세부 사업 역할은 2026-10-07 기업개요 저장본을 2026-12-05 검토한 자료다. 고객 산업·테마·향후 진출만으로 바꾸지 않으며, 제품 근거가 불명확한 반도체 종목은 반도체·기타로 남긴다. 표의 예시는 일부이고 종목 수는 전체 코드 기준이다.',
        '일반 사업회사와 우선주를 대상으로 하며 ETF·ETN·스팩은 기존 별도 상품 분류를 유지한다. 우선주는 보통주와 같은 회사 분류를 공유한다.',
        '기타는 미수록 기본값이다. 관련 분야는 업종 시총·종목 수에 중복 합산하지 않는다. 공식 KRICS 소속은 officialSector/officialIndustry로 보존하며 원본 파일은 변경하지 않는다.',
        '자료 갱신 후 python scripts/build_site_sectors.py로 전 종목에 같은 규칙을 재적용한다. 뉴스·고객사·진출 계획만으로 주력 업종을 바꾸지 않는다.']
    tg=collections.defaultdict(lambda:collections.defaultdict(list))
    for code,row in output.items():tg[row['tossIndustry']['sector']][row['tossIndustry']['industry']].append(row['name'])
    lines+=['','## 토스식 산업 분류 (대분류 → 작은 산업)','',
        '종목마다 사용자가 바로 알아보는 대표 산업 1개를 둔다. 토스증권 산업 화면의 구성 방식을 참고했지만 토스 데이터를 수집·복제하지 않았다. 배정 근거는 data/company-profiles.js 회사별 사업 요약이며 결과는 data/toss-style-industry.js에 있다.',
        '사업 요약이 없는 종목과 신규상장 종목은 위 사이트 섹터의 기본 작은 산업으로 먼저 연결하고 reviewed=false(검토 대기)로 표시한다. 요약 검토 후 toss-style-industry.js의 companies에 추가한다.','',
        '| 대분류 | 작은 산업 | 종목 수 |','|---|---|---:|']
    for parent in meta['tossIndustryTree']:
        for leaf in meta['tossIndustryTree'][parent]:
            if tg[parent][leaf]:lines.append(f'| {parent} | {leaf} | {len(tg[parent][leaf])} |')
    lines+=['',f"검토 대기 {len(meta['tossIndustryPending'])}개 코드."]
    (ROOT/'docs/SITE_SECTORS.md').write_text('\n'.join(lines)+'\n',encoding='utf-8')
    print(meta['count'],'codes;',meta['companyCount'],'companies;',len(groups),'sectors;',meta['sourceCounts'])

if __name__=='__main__':main()
