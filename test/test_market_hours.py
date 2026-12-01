"""시장 시간 단일 기준(js/skin-shell.js의 MarketHours) 경계 검증.

사용자가 준 한국거래소·미국 시간표를 그대로 못박는다. 소스 문자열을 훑는 게 아니라
node로 모듈을 실제 실행해 경계를 확인한다 - 경계는 문자열이 아니라 동작이라서다.
"""
import json
import os
import shutil
import subprocess
import unittest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SHELL = os.path.join(ROOT, "js", "skin-shell.js")

# KST 문자열을 넣고 (기대 phase, 기대 open)을 받는다.
KR_CASH = [
    ("2026-09-07T07:59", "closed", False),       # 프리마켓 개장 전
    ("2026-09-07T08:00", "pre", False),          # 프리마켓 08:00~08:30
    ("2026-09-07T08:30", "preAuction", False),   # 장 시작 동시호가 08:30~09:00
    ("2026-09-07T08:59", "preAuction", False),
    ("2026-09-07T09:00", "regular", True),       # 정규장 09:00~15:30
    ("2026-09-07T15:29", "regular", True),
    # 2026-09-21 검토: 코드가 파일 헤더의 시간표와 어긋나 있었다(시간외 종가를
    # 15:30~15:40, 애프터마켓을 15:40~으로). 헤더 표(출처: 토스증권 공지)가 기준이다.
    ("2026-09-07T15:30", "nxt", False),          # 정규장 끝~시간외 종가 전: 대체거래소만
    ("2026-09-07T15:40", "afterClose", False),   # 시간외 종가 15:40~16:00
    ("2026-09-07T15:59", "afterClose", False),
    # 2026-09-14 개편: 시간외 단일가(16:00~18:00) 폐지, 애프터마켓 16:00~20:00 신설.
    ("2026-09-07T16:00", "after", False),
    ("2026-09-07T17:59", "after", False),
    ("2026-09-07T18:00", "after", False),        # 예전엔 NXT만 열려 'nxt'였던 구간
    ("2026-09-07T19:59", "after", False),
    ("2026-09-07T20:00", "closed", False),       # 애프터마켓·NXT 동시 종료
    ("2026-09-25T10:00", "closed", False),       # 추석 휴장일
]

KR_FUTURES = [
    ("2026-09-07T08:44", "closed"),
    ("2026-09-07T08:45", "regular"),             # 2026-12-01: 실제 첫 분봉 08:45부터 정규장
    ("2026-09-07T15:44", "regular"),             # 선물은 현물보다 15분 늦게 끝난다
    ("2026-09-07T15:45", "closed"),
    ("2026-09-07T18:00", "night"),               # KRX 야간 파생상품시장 18:00~익일 06:00(2025-06-09~)
    ("2026-09-08T04:59", "night"),
    ("2026-09-08T05:59", "night"),               # 2026-12-01 정정: 05:00~06:00도 거래 중
    ("2026-09-08T06:00", "closed"),
]

# 9월은 서머타임(EDT), 1월은 표준시(EST).
# 2026-09-07은 미국 노동절이라 세션 케이스를 하루 뒤(9/8 화)로 옮겼다 - 예전 케이스가
# 하필 휴장일을 잡고 있었고, 휴장일 표가 없던 탓에 "정규장"으로 통과하고 있었다.
US = [
    ("2026-09-08T16:59", "closed"),
    ("2026-09-08T17:00", "pre"),                 # EDT 프리마켓 17:00~22:30
    ("2026-09-08T22:30", "regular"),             # EDT 정규장 22:30~05:00
    ("2026-09-09T04:59", "regular"),
    ("2026-09-09T05:00", "after"),               # EDT 애프터 05:00~09:00
    ("2026-09-09T09:00", "closed"),
    # 노동절: 같은 시각이라도 뉴욕 현지 날짜가 휴장일이면 닫혀 있어야 한다.
    ("2026-09-07T22:30", "closed"),
    ("2026-09-08T04:59", "closed"),              # KST로 8일이지만 뉴욕은 아직 7일(노동절)
    ("2026-12-25T23:30", "closed"),              # 성탄절
    ("2026-11-27T23:30", "regular"),             # 조기 마감일도 개장은 한다
    ("2026-11-28T03:01", "after"),               # 13:00 ET 조기 마감 직후
    ("2026-01-05T17:00", "closed"),              # EST는 한 시간 늦다
    ("2026-01-05T18:00", "pre"),
    ("2026-01-05T23:30", "regular"),
    ("2026-01-06T06:00", "after"),
    ("2026-01-06T10:00", "closed"),
]

HOME = [
    # 월요일만 휴장→KR 전환을 06:00로 앞당긴다. 화~금의 US→KR은 07:00(2026-12-02).
    ("2026-10-12T05:59", "closed"),
    ("2026-10-12T06:00", "domestic"),
    ("2026-11-23T05:59", "closed"),
    ("2026-11-23T06:00", "domestic"),
    ("2026-11-23T20:59", "domestic"),
    ("2026-11-23T21:00", "us"),
    ("2026-09-07T05:59", "closed"),
    ("2026-09-07T06:00", "domestic"),
    ("2026-09-08T05:59", "us"),
    ("2026-09-08T06:00", "us"),
    ("2026-09-08T06:59", "us"),
    ("2026-09-08T07:00", "domestic"),
    ("2026-11-24T06:59", "us"),
    ("2026-11-24T07:00", "domestic"),
    # 공휴일은 국내 화면 시간에 휴장, 21:00부터 미국 화면.
    ("2026-10-09T06:00", "us"),
    ("2026-10-09T06:59", "us"),
    ("2026-10-09T07:00", "closed"),
    ("2026-10-09T12:00", "closed"),
    ("2026-10-09T20:59", "closed"),
    ("2026-10-09T21:00", "us"),
    ("2026-09-25T12:00", "closed"),
    ("2026-10-05T12:00", "closed"),
    ("2026-12-25T12:00", "closed"),
    ("2026-10-08T12:00", "domestic"),
    # 토요일에는 KR로 잠깐 전환하지 않는다. 미국 금요일 애프터 종료 시각에 휴장.
    ("2026-09-05T06:00", "us"),                 # 미국 서머타임
    ("2026-09-05T08:30", "us"),
    ("2026-09-05T08:59", "us"),
    ("2026-09-05T09:00", "closed"),
    ("2026-01-03T06:00", "us"),                 # 미국 표준시
    ("2026-01-03T09:00", "us"),
    ("2026-01-03T09:59", "us"),
    ("2026-01-03T10:00", "closed"),
    ("2026-09-06T14:00", "closed"),             # 일요일 종일 휴장
    # 국내→미국 자동 전환은 서머타임 관계없이 21:00.
    ("2026-09-07T17:00", "domestic"),
    ("2026-09-07T20:00", "domestic"),
    ("2026-09-07T20:59", "domestic"),
    ("2026-09-07T21:00", "us"),
    ("2026-01-05T18:00", "domestic"),
    ("2026-01-05T20:59", "domestic"),
    ("2026-01-05T21:00", "us"),
]


def _run():
    source = open(SHELL, encoding="utf-8").read()
    module = source[: source.index("})(window);") + len("})(window);")]
    script = (
        "global.window = global;\n"
        "global.addEventListener = () => {}; global.removeEventListener = () => {};\n"
        # 첫 IIFE 뒤쪽의 접근 게이트 확인이 document를 읽는다. 장 시간 계산과 무관한 최소 대역만 둔다.
        "global.document = {getElementById: () => null, querySelector: () => null, querySelectorAll: () => [],"
        " addEventListener() {}, createElement: () => ({setAttribute() {}, addEventListener() {}, style: {}}),"
        " head: {appendChild() {}}, documentElement: {classList: {add() {}, remove() {}, contains: () => false}}, readyState: 'complete'};\n"
        + module
        + """
const MH = global.MarketHours;
const at = s => new Date(s + ':00+09:00');
const arg = JSON.parse(process.env.MH_CASES);
console.log(JSON.stringify({
  cash: arg.cash.map(t => { const c = MH.krCash(at(t)); return [c.phase, c.open]; }),
  futures: arg.futures.map(t => MH.krFutures(at(t)).phase),
  us: arg.us.map(t => MH.us(at(t)).phase),
  home: arg.home.map(t => MH.homeMarket(at(t))),
  dst: [MH.us(at('2026-09-07T12:00')).dst, MH.us(at('2026-01-05T12:00')).dst],
  windows: [MH.us(at('2026-09-07T12:00')).kst.regular, MH.us(at('2026-01-05T12:00')).kst.regular],
  auction: [MH.krCash(at('2026-09-07T15:20')).closeAuction, MH.krCash(at('2026-09-07T15:19')).closeAuction],
  preClose: [MH.krCash(at('2026-09-07T08:30')).preClosePrice, MH.krCash(at('2026-09-07T08:40')).preClosePrice],
  nxt: [MH.krCash(at('2026-09-07T08:00')).nxtOpen, MH.krCash(at('2026-09-07T07:59')).nxtOpen,
        MH.krCash(at('2026-09-07T19:59')).nxtOpen, MH.krCash(at('2026-09-07T20:00')).nxtOpen],
  labels: [MH.krCash(at('2026-09-07T08:00')).label, MH.krCash(at('2026-09-07T09:00')).label,
           MH.krCash(at('2026-09-07T15:30')).label, MH.krCash(at('2026-09-07T15:40')).label],
  weekend: [MH.isWeekendClosed(at('2026-09-05T07:30')), MH.isWeekendClosed(at('2026-09-05T09:00'))],
  // 추석 연휴 09-25(금) 밤에 시작한 세션은 09-26(토) 새벽까지 같은 휴장일로 본다.
  nightHoliday: [MH.isNightSessionHoliday(at('2026-09-26T05:59')),
                 MH.isNightSessionHoliday(at('2026-09-08T04:59'))]
}));
"""
    )
    payload = json.dumps({
        "cash": [c[0] for c in KR_CASH],
        "futures": [c[0] for c in KR_FUTURES],
        "us": [c[0] for c in US],
        "home": [c[0] for c in HOME],
    })
    env = dict(os.environ, MH_CASES=payload)
    out = subprocess.run(["node", "-e", script],
                         capture_output=True, text=True, encoding="utf-8", timeout=60, env=env)
    if out.returncode != 0:
        raise AssertionError(out.stderr)
    return json.loads(out.stdout)


@unittest.skipUnless(shutil.which("node"), "node 필요")
class MarketHoursTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.result = _run()

    def test_kr_cash_sessions(self):
        for (when, phase, open_), got in zip(KR_CASH, self.result["cash"]):
            with self.subTest(when=when):
                self.assertEqual([phase, open_], got)

    def test_kr_futures_close_15_minutes_after_cash(self):
        for (when, phase), got in zip(KR_FUTURES, self.result["futures"]):
            with self.subTest(when=when):
                self.assertEqual(phase, got)

    def test_us_sessions_follow_daylight_saving(self):
        for (when, phase), got in zip(US, self.result["us"]):
            with self.subTest(when=when):
                self.assertEqual(phase, got)
        self.assertEqual([True, False], self.result["dst"])
        self.assertEqual(["22:30~05:00", "23:30~06:00"], self.result["windows"])

    def test_home_market_has_one_boundary(self):
        for (when, market), got in zip(HOME, self.result["home"]):
            with self.subTest(when=when):
                self.assertEqual(market, got)

    def test_overlapping_rules_are_reported_as_flags(self):
        self.assertEqual([True, False], self.result["auction"])    # 마감 동시호가 15:20~15:30
        self.assertEqual([True, False], self.result["preClose"])   # 시간외 종가(전일) 08:30~08:40
        self.assertEqual([True, False, True, False], self.result["nxt"])  # NXT 08:00~20:00
        # 08:00 / 09:00 / 15:30 / 15:40 순.
        self.assertEqual(["프리마켓", "정규장", "대체거래소 거래", "시간외 종가"],
                         self.result["labels"])
        self.assertEqual([False, True], self.result["weekend"])
        # 야간 세션은 00:00~06:00 동안 전날 기준으로 휴장을 따진다.
        self.assertEqual([True, False], self.result["nightHoliday"])

    def test_holiday_table_lives_in_one_place(self):
        """휴장일 표가 다시 여러 파일로 흩어지지 않게 막는다."""
        holders = []
        for name in os.listdir(os.path.join(ROOT, "js")):
            if not name.endswith(".js"):
                continue
            body = open(os.path.join(ROOT, "js", name), encoding="utf-8").read()
            if "'20260924'" in body:
                holders.append(name)
        self.assertEqual(["skin-shell.js"], holders)


if __name__ == "__main__":
    unittest.main()
