"""Build shared business sectors from existing descriptions and curated lists.

This is a site classification, never an official replacement for KRICS.
"""
import json
from pathlib import Path
import re
import sys
ROOT = Path(__file__).resolve().parents[1]

def read_js(path, prefix):
    text = path.read_text(encoding='utf-8')
    return json.JSONDecoder().raw_decode(text[text.index(prefix)+len(prefix):])[0]

OVERRIDES = {
    '086520': ('2차전지', '사용자 지정: 에코프로'),
    '247540': ('2차전지', '기존 사업분야: 에코프로비엠'),
    '083650': ('원자력·발전설비', '사용자 지정: 비에이치아이'),
    '042660': ('조선', '사용자 지정: 한화오션'),
    '028260': ('건설·상사', '복수 사업: 삼성물산'),
}
# Specific products before broad activities. Multiple matches are retained as tags.
RULES = [
 ('환경·오염저감', r'유해가스 제거|온실가스 감축|미세먼지 저감|폐기물|폐수처리'),
 ('2차전지', r'이차전지|2차전지|리튬.?이온|양극재|음극재|전해액|전지용|배터리 소재'),
 ('원자력·발전설비',r'원자력|원전|발전용 보일러|배열회수보일러|HRSG'),
 ('방산',r'방위산업|방산|유도무기|군용|탄약|자주포'),
 ('조선',r'선박 건조|선박건조|조선업|LNG운반선|조선 기자재|선박엔진|선박용'),
 ('우주·항공',r'항공기|우주항공|인공위성|발사체'),
 ('로봇',r'산업용 로봇|협동로봇|서비스 로봇|로봇 제조|로봇제조'),
 ('전력기기',r'변압기|배전반|차단기|송전|전력케이블'),
 ('반도체 장비',r'반도체.{0,12}장비|반도체.{0,10}검사|웨이퍼.{0,10}장비'),
 ('반도체 소재·부품',r'반도체.{0,12}소재|반도체.{0,12}부품|반도체용'),
 ('반도체',r'반도체|DRAM|NAND|파운드리'),
 ('디스플레이',r'디스플레이|OLED|LCD'),
 ('태양광·풍력',r'태양광|풍력'),
 ('제약·바이오',r'의약품|신약|바이오의약|백신|항체'),
 ('의료기기·진단',r'의료기기|진단기기|임플란트|체외진단'),
 ('자동차 부품',r'자동차.{0,10}부품|차량용.{0,8}부품|타이어'),
 ('자동차',r'완성차|자동차 제조|자동차제조'),
 ('게임',r'게임 개발|게임개발|온라인게임|모바일게임'),
 ('음악·영상 콘텐츠',r'음반|아티스트|영화 제작|드라마 제작|엔터테인먼트'),
 ('화장품',r'화장품|스킨케어|메이크업'),
 ('철강',r'철강|강판|강관|제철|제강'),
 ('비철금속',r'비철금속|알루미늄|동합금|아연 제련'),
 ('전자부품',r'전자부품|인쇄회로기판|PCB|커넥터'),
 ('건설·건자재',r'건설업|건설공사|토목공사|주택건설|시멘트|콘크리트'),
 ('산업기계',r'산업기계|공작기계|유압|공기압|자동화 설비'),
 ('식품·음료',r'식품|식자재|유제품|제과|음료'),
 ('소프트웨어·IT서비스',r'소프트웨어|시스템통합|클라우드|IT서비스'),
 ('통신',r'이동통신|유선통신|통신서비스'),
 ('해운·물류',r'해상운송|해운업|물류|육상운송'),
 ('항공운송',r'항공운송|항공여객|항공화물'),
 ('은행',r'은행업|시중은행|지방은행'),
 ('증권',r'증권업|증권중개|투자중개|금융투자업'),
 ('보험',r'보험업|생명보험|손해보험|재보험'),
 ('유통',r'백화점|대형마트|편의점|홈쇼핑|전자상거래'),
 ('정유·가스',r'정유|석유정제|도시가스|LPG'),
 ('화학',r'석유화학|정밀화학|합성수지|화학제품'),
 ('섬유·의류',r'의류|섬유|봉제|메리야스'),
 ('제지·포장',r'제지|골판지|포장용지'),
 ('호텔·여행·레저',r'호텔|여행업|카지노|리조트'),
 ('부동산·리츠',r'부동산투자|리츠|부동산 임대'),
]
ALLOWED = {
 '2차전지':{'20','30','50'}, '원자력·발전설비':{'10','30'}, '방산':{'30','50'}, '조선':{'30'},
 '우주·항공':{'30','50'}, '로봇':{'30','50'}, '전력기기':{'30'}, '반도체 장비':{'50'},
 '반도체 소재·부품':{'20','50'}, '반도체':{'50'}, '디스플레이':{'50'}, '태양광·풍력':{'10','30'},
 '제약·바이오':{'80'}, '의료기기·진단':{'80'}, '자동차 부품':{'40'}, '자동차':{'40'},
 '게임':{'90'}, '음악·영상 콘텐츠':{'90'}, '화장품':{'70'}, '철강':{'20'}, '비철금속':{'20'},
 '전자부품':{'50'}, '건설·건자재':{'20','30'}, '산업기계':{'30'}, '식품·음료':{'70'},
 '소프트웨어·IT서비스':{'50'}, '통신':{'90'}, '해운·물류':{'30','40'}, '항공운송':{'40'},
 '은행':{'60'}, '증권':{'60'}, '보험':{'60'}, '유통':{'70'}, '정유·가스':{'10'}, '화학':{'10','20'},
 '섬유·의류':{'70'}, '제지·포장':{'20'}, '호텔·여행·레저':{'70'}, '부동산·리츠':{'60'},
 '환경·오염저감':{'30','20','50'},
}

def main():
    mapping=read_js(ROOT/'data/krics-map.js','window.KRICS_MAP=')
    profiles=read_js(ROOT/'data/company-profiles.js','window.COMPANY_PROFILES=')['companies']
    sys.path.insert(0,str(ROOT/'scripts/cloud-vm'))
    import sector_cards
    aliases={'제약/바이오':'제약·바이오','반도체부품소재/공정':'반도체 소재·부품','조선사':'조선','방위산업':'방산',
             'K뷰티':'화장품','해운물류':'해운·물류','SI':'소프트웨어·IT서비스','연예기획사':'음악·영상 콘텐츠',
             '식품':'식품·음료','석유/정유':'정유·가스','철강/제련':'철강','백화점/대형마트':'유통','리츠':'부동산·리츠',
             '우주항공':'우주·항공','항공':'항공운송','건설':'건설·건자재','지주사':'지주·다각화','금융':'금융서비스',
             'IT/스테이블코인':'인터넷·플랫폼','신재생/원자력':'원자력·신재생','전력/에너지':'전력·에너지'}
    curated={}
    for category,items in sector_cards.load_static_sector_map().items():
        if category=='코스피 3대장':continue
        for item in items:curated.setdefault(item['code'],[]).append(aliases.get(category,category))
    out={}
    for code, row in mapping.items():
        text=(profiles.get(code) or {}).get('summary') or ''
        permitted=lambda label:row['sectorCode'] in ALLOWED.get(label,set())
        tags=[label for label, pattern in RULES if permitted(label) and re.search(pattern,text,re.I)]
        first_clause=re.split(r'하고 있으며|이며|하며,',text)[0]
        first_tags=[label for label,pattern in RULES if permitted(label) and re.search(pattern,first_clause,re.I)]
        if first_tags:tags=first_tags+[tag for tag in tags if tag not in first_tags]
        if '건설' in row['name'] and row['sectorCode']=='30':tags=['건설·건자재']+[t for t in tags if t!='건설·건자재']
        if code in OVERRIDES:
            label,evidence=OVERRIDES[code]
            tags=[label]+[t for t in tags if t!=label]
            source='명시 지정'; reason=evidence
        elif curated.get(code):
            label=curated[code][0];tags=curated[code]+[tag for tag in tags if tag not in curated[code]]
            if label in {'원자력·신재생','전력·에너지'}:
                specific=next((tag for tag in tags if tag in {'원자력·발전설비','전력기기','태양광·풍력'}),None)
                if specific:label=specific
            source='기존 공통 사업분야';reason='sectors-v3.js 기존 검수 목록'
        elif tags:
            label=tags[0];source='공식 산업군+기업개요 핵심 사업';reason=next((m.group(0) for l,p in RULES if l==label and (m:=re.search(p,text,re.I))),row['name'])
        else:
            label=row['industry']+' · 세분류 대기';tags=[label];source='공식 산업그룹 보존';reason='사업 근거 부족: 추정하지 않음'
        out[code]=dict(row,sector=label,industry=label,officialSector=row['sector'],officialIndustry=row['industry'],
                       businessTags=tags,classificationSource=source,classificationEvidence=reason)
        if code=='028260':out[code]['businessTags']=['건설·상사','패션','리조트','급식·식자재','바이오']
    meta=dict(basis='9Pay 사업분야',asOf='2026-12-05',officialAsOf='2026-10-30',profileAsOf='2026-10-07',count=len(out),
              note='기업개요 기반 참고 분류·복수 사업 태그. 공식 KRICS와 별도이며 주사업 매출비중 확정 아님.')
    dump=lambda v:json.dumps(v,ensure_ascii=False,separators=(',',':'))
    (ROOT/'data/site-sector-map.js').write_text('window.KRICS_MAP='+dump(out)+';\nwindow.SITE_SECTOR_META='+dump(meta)+';\n',encoding='utf-8',newline='\n')
    groups={}
    for code,row in out.items():groups.setdefault(row['industry'],[]).append((code,row['name']))
    lines=['# 사이트 공통 세부 섹터','',meta['note'],'','## 사업분야별 표','','| 세부 섹터 | 종목 수 | 예시 |','|---|---:|---|']
    priority=['086520','083650','042660','028260','373220','005930','000660','012450','009540','034020','207940']
    for label,items in sorted(groups.items()):
        if '세분류 대기' in label:continue
        items=sorted(items,key=lambda pair:priority.index(pair[0]) if pair[0] in priority else 999)
        lines.append('| '+label+' | '+str(len(items))+' | '+', '.join(n for c,n in items[:4])+' |')
    lines+=['','## 사업 근거 보완 대상','','| 현재 산업그룹 | 종목 수 | 예시 |','|---|---:|---|']
    for label,items in sorted(groups.items()):
        if '세분류 대기' in label:lines.append('| '+label+' | '+str(len(items))+' | '+', '.join(n for c,n in items[:4])+' |')
    lines+=['','- 기준: 기업개요 2026-10-07, 공식 분류 2026-10-30, 사용자 지정 2026-12-05.','- 다각화 기업은 다른 사업 태그도 보존하고 지도에서는 중복 시총을 피하기 위해 대표 한 곳에 표시.','- 세분류 대기는 확인되지 않은 기업을 임의로 원자력·방산 등에 편입하지 않았다는 뜻.']
    (ROOT/'docs/SITE_SECTORS.md').write_text('\n'.join(lines)+'\n',encoding='utf-8')
    print(len(out),'stocks;',len(groups),'business sectors')

if __name__=='__main__':main()
