"""증시온도가 읽는 종목 시장 구분표(dcf-data/markets.js)를 만든다. 키·인증·VM 요청 없음.

scripts/cloud-vm/market_temp_extras.py가 이 파일로 코스피/코스닥을 나누고 ETF·스팩·우선주를 뺀다.
경로와 전역 이름(DCF_MARKETS)은 서버가 읽는 계약이라 DCF 화면을 지운 뒤에도 그대로 둔다(2026-12-27).
"""
from datetime import datetime, timedelta, timezone
import io
import json
from pathlib import Path
import re
import urllib.request
import zipfile

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / 'dcf-data'
KST = timezone(timedelta(hours=9))


def refresh_markets():
    """Public KIS master: same supplier already used by domestic_futures_ws. Raises on failure; the previous file stays.

    Only the documented leading nine-character short-code field is parsed.
    No financial ratios, prices or ambiguous thousand-share fields are imported.
    Source: koreainvestment/open-trading-api stocks_info/kis_*_code_mst.py.
    """
    markets, stocks, preferred_flags = {}, {}, {}
    for market in ('KOSPI', 'KOSDAQ'):
        name = market.lower() + '_code.mst'
        url = 'https://new.real.download.dws.co.kr/common/master/' + name + '.zip'
        with urllib.request.urlopen(url, timeout=30) as response:
            raw = response.read()
        with zipfile.ZipFile(io.BytesIO(raw)) as archive:
            for row in archive.read(name).decode('cp949').replace('\r\n', '\n').splitlines(keepends=True):
                code = row[:9].strip()
                if re.fullmatch(r'[0-9A-Z]{6}', code):
                    markets[code] = market
                    # Official supplier fixed-width layout includes newline.
                    tail = 228 if market == 'KOSPI' else 222
                    group = row[-tail:][:2]
                    stock_name = row[21:-tail].strip()
                    if group in ('ST', 'FS', 'DR', 'RT', 'IF', 'MF') and stock_name:
                        stocks[code] = stock_name
                        preferred_offset = 158 if market == 'KOSPI' else 153
                        flag = row[-tail:][preferred_offset:preferred_offset + 1]
                        if flag in ('1', '2', '9'):
                            preferred_flags[code] = flag
    if markets.get('005930') != 'KOSPI' or markets.get('035900') != 'KOSDAQ':
        raise ValueError('Public master validation failed')
    if stocks.get('005930') != '삼성전자' or len(stocks) < 2000:
        raise ValueError('Public stock-name master validation failed')
    write_js(OUT / 'markets.js', 'DCF_MARKETS', {'generatedAt': datetime.now(KST).isoformat(), 'source': '한국투자증권 공개 종목 마스터', 'markets': markets, 'stocks': stocks, 'preferredFlags': preferred_flags})


def write_js(path, name, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    temp = path.with_suffix('.tmp')
    # Escape HTML-significant characters, also safe if an operator embeds the data.
    body = json.dumps(data, ensure_ascii=False, separators=(',', ':')).replace('<', '\\u003c').replace('\u2028', '\\u2028').replace('\u2029', '\\u2029')
    temp.write_text('window.' + name + '=' + body + ';\n', encoding='utf-8')
    temp.replace(path)


if __name__ == '__main__':
    refresh_markets()
    print('Public market master refreshed.')
