# -*- coding: utf-8 -*-
"""연구용(2026-11-29): 섹터별 뉴스 보도량 일별 시계열을 GDELT DOC 2.0 timelinevolraw로 받는다.

왜 GDELT인가: 운영 VM의 뉴스 DB는 보관이 짧고(news_momentum.db 90일, domestic_news.db 일반뉴스 10일),
NAVER 종목 뉴스 API는 대형주 기준 최근 4~5개월(약 100페이지)까지만 내려준다. 2021년 이후 섹터 상승·하락과
뉴스 시점을 비교하려면 장기 일별 보도량이 필요하다. GDELT는 키 없는 공개 API로 2017년 이후 일별 기사 수와
그날 전체 감시 기사 수(norm)를 함께 준다.
한계(문서에 명시): 한국어 검색은 요청 제한이 잦아 **한국 매체(sourcecountry:southkorea)의 영문 기사** 키워드 일치 수를
쓴다. 국내 한국어 기사량과 같지 않으며, 키워드 사전은 탐색용이다. 기사 본문·URL은 받지 않고 일별 건수만 저장한다.
요청 간 10초·실패 시 30~180초 대기(공개 API 제한, 공유 출구 IP는 429/연결 끊김이 잦다), 결과는 작업 폴더에만 두고 저장소에 올리지 않는다. 운영 코드·VM과 무관하다.

실행: python sector_news_gdelt.py <작업 폴더> [시작YYYYMMDD] [종료YYYYMMDD]  -> <작업 폴더>/news/<섹터>.json
  {"query": ..., "rows": [[YYYYMMDD, 일치 기사 수, 전체 감시 기사 수], ...]}
"""
import json
import os
import sys
import time
import urllib.parse
import urllib.request

# data/sectors-v3.js 섹터 이름 -> 영문 키워드(OR). 키워드를 정할 수 없는 섹터(지주사·리츠 등)는 넣지 않는다.
QUERIES = {
    '반도체': '(semiconductor OR chipmaker OR HBM OR "memory chip")',
    '반도체부품소재/공정': '("chip equipment" OR "semiconductor equipment" OR "chip materials")',
    '2차전지': '("EV battery" OR "battery maker" OR "secondary battery" OR cathode)',
    '전력/에너지': '("power grid" OR transformer OR "power equipment" OR "electricity demand")',
    '신재생/원자력': '("nuclear power" OR "nuclear plant" OR "small modular reactor" OR "nuclear reactor")',
    '로봇': '(robot OR robotics OR humanoid)',
    '자동차': '(automaker OR "Hyundai Motor" OR "Kia")',
    '조선사': '(shipbuilding OR shipbuilder OR shipyard)',
    '우주항공': '(aerospace OR satellite OR "space launch")',
    '방위산업': '("defense industry" OR "arms export" OR "defense exports" OR "Hanwha Aerospace" OR "K2 tank")',
    '건설': '("construction firm" OR "construction industry" OR "construction company")',
    '건설기계': '("construction equipment" OR excavator)',
    '금융': '("financial holding" OR "value-up" OR "bank holding")',
    '증권': '(brokerage OR "securities firm" OR "brokerage house")',
    '보험': '(insurer OR "insurance company")',
    'K뷰티': '("K-beauty" OR cosmetics)',
    '항공': '(airline OR "Korean Air" OR "low-cost carrier")',
    '해운물류': '(shipping OR "container rates" OR "freight rates")',
    '제약/바이오': '(biotech OR pharmaceutical OR "drug developer" OR biosimilar)',
    '게임': '("game company" OR "video game" OR Krafton OR Nexon OR NCSoft)',
    '연예기획사': '(K-pop OR HYBE OR "entertainment agency")',
    '식품': '("food company" OR ramyeon OR "K-food")',
    '철강/제련': '(steelmaker OR "steel industry" OR POSCO OR "Korea Zinc")',
    '화학': '(petrochemical OR "chemical company")',
    '석유/정유': '(refiner OR "refining margin" OR "oil refinery")',
    '디스플레이': '(OLED OR "display panel")',
    '통신': '(telecom OR "SK Telecom" OR "LG Uplus")',
    '면세/카지노': '("duty-free" OR casino)',
    '백화점/대형마트': '("department store" OR "discount store")',
    'IT/스테이블코인': '(stablecoin OR "Naver Corp" OR "Kakao Corp")',
    '생활가전': '("home appliance" OR "home appliances")',
    '통신장비': '("telecom equipment" OR "5G equipment")',
}

API = 'https://api.gdeltproject.org/api/v2/doc/doc?'


def fetch(query, start, end):
    url = API + urllib.parse.urlencode({
        'query': query + ' sourcecountry:southkorea', 'mode': 'timelinevolraw',
        'startdatetime': start + '000000', 'enddatetime': end + '000000', 'format': 'json'})
    for attempt in range(8):
        try:
            req = urllib.request.Request(url, headers={'User-Agent': 'research-script/1.0'})
            text = urllib.request.urlopen(req, timeout=120).read().decode('utf-8', 'ignore')
            data = json.loads(text)['timeline'][0]['data']
            return [[d['date'][:8], int(d['value']), int(d.get('norm') or 0)] for d in data]
        except Exception as exc:  # 429·일시 오류는 기다렸다 다시
            print('  retry', attempt + 1, type(exc).__name__, str(exc)[:80], flush=True)
            time.sleep(min(180, 30 * (attempt + 1)))
    return None


if __name__ == '__main__':
    work = sys.argv[1]
    start = sys.argv[2] if len(sys.argv) > 2 else '20240601'  # 2021년부터의 긴 요청은 429·연결 끊김이 반복됐다(2026-11-29)
    end = sys.argv[3] if len(sys.argv) > 3 else time.strftime('%Y%m%d')
    out = os.path.join(work, 'news')
    os.makedirs(out, exist_ok=True)
    for sector, query in QUERIES.items():
        path = os.path.join(out, sector.replace('/', '_') + '.json')
        if os.path.exists(path):
            continue
        rows = fetch(query, start, end)
        if rows is None:
            print('FAIL', sector, flush=True)
        else:
            tmp = path + '.tmp'
            with open(tmp, 'w', encoding='utf-8') as fh:
                json.dump({'sector': sector, 'query': query, 'rows': rows}, fh, ensure_ascii=False)
            os.replace(tmp, path)
            print(sector, len(rows), 'days', sum(r[1] for r in rows), 'articles', flush=True)
        time.sleep(10)
