"""Paced public industry membership refresh, reused by existing listing sync.

No production API/keys, timers, or company-profile collection. Defaults to once
per seven days, or when the existing listing sync adds an unobserved equity.
"""
import argparse
from datetime import datetime,timezone,timedelta
import json
from pathlib import Path
import time
import urllib.parse
import urllib.request
from build_company_profiles import load_universe
from build_site_sectors import read_js, STANDARD_TO_SITE
ROOT=Path(__file__).resolve().parents[1]
URL='https://m.stock.naver.com/api/stocks/industry?upjongType=1&page=1&pageSize=100'

def main():
    parser=argparse.ArgumentParser();parser.add_argument('--force',action='store_true');args=parser.parse_args()
    path=ROOT/'data/standard-industry-map.js'
    old=read_js(path,'window.STANDARD_INDUSTRY_MAP=')
    _,aliases=load_universe(ROOT/'data/krx_map.js')
    today=datetime.now(timezone(timedelta(hours=9))).date()
    unseen=set(aliases)-set(old.get('universeCodes',old['companies']))
    if not args.force and not unseen and (today-datetime.strptime(old['asOf'],'%Y-%m-%d').date()).days<7:
        print('Industry snapshot fresh; no new equity codes');return
    requests=0
    def fetch(url):
        nonlocal requests
        requests+=1
        if requests>200:raise ValueError('Industry refresh request budget exceeded')
        time.sleep(.3)
        req=urllib.request.Request(url,headers={'User-Agent':'tistory-ticker-industry-maintenance/1.0'})
        with urllib.request.urlopen(req,timeout=15) as response:return json.load(response)
    groups=fetch(URL)['groups']
    if not 70<=len(groups)<=120:raise ValueError('Unexpected industry category count')
    unknown={g['name'] for g in groups}-set(STANDARD_TO_SITE)
    if unknown:raise ValueError('Update explicit industry crosswalk before publishing: '+str(unknown))
    output={}
    for g in groups:
        cursor=None;seen=set()
        for page in range(30):
            params={'sortType':'marketCap','sortDirection':'desc','size':100}
            if cursor:params['cursor']=cursor
            data=fetch('https://stock.naver.com/api/domestic/market/upjong/'+str(g['no'])+'/stocklist?'+urllib.parse.urlencode(params))
            for item in data['items']:
                code=item['itemCode']
                if code not in aliases:continue
                if code in output:raise ValueError('Conflicting industry membership: '+code)
                output[code]=dict(name=item['itemName'],industry=g['name'],industryId=str(g['no']))
            if not data.get('hasNext'):break
            cursor=data.get('cursor')
            if not cursor or cursor in seen:raise ValueError('Invalid continuation cursor')
            seen.add(cursor)
        else:raise ValueError('Industry pagination incomplete')
    retained=set(old['companies'])&set(aliases)
    if len(set(output)&retained)<len(retained)*.98:raise ValueError('Industry coverage declined; preserving old snapshot')
    payload=dict(asOf=today.isoformat(),source='네이버 공개 업종 79개',sourceUrl=URL,
                 universeCodes=sorted(aliases),companies=output)
    text='window.STANDARD_INDUSTRY_MAP='+json.dumps(payload,ensure_ascii=False,separators=(',',':'))+';\n'
    tmp=path.with_suffix('.tmp');tmp.write_text(text,encoding='utf-8');tmp.replace(path)
    print('Industry memberships:',len(output),'requests:',requests)

if __name__=='__main__':main()
