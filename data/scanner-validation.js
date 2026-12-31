/* 검색기 6개 전략의 검증 결과 모음 (2026-11-27 기준, 고정 연구값).
 * 화면(js/scanner-terminal.js '자동매매 검색기')은 이 값을 그대로 보여 주고, 아래 네 종류를 서로 섞지 않는다.
 *   backtest    과거 5년 일봉 재현(연구 전용)             · 고정값(원문 docs 표기)
 *   dailyPaper  일봉 모의: 서버가 쌓는 포착 추적 기록          · 화면이 /pattern-scan 응답으로 채운다(여기엔 없음)
 *   intraday    장중 모의: 실시간 신호 분봉 전진 검증          · 고정값(해당하는 전략만)
 *   real        실계좌 전략별 체결·손익                        · 장부 연동 전이라 전부 미집계
 * 값이 없으면 null(화면 '미집계'). 숫자를 추정해서 채우지 않는다. 승격은 사용자 승인 없이 하지 않는다.
 */
window.SCANNER_VALIDATION = {
  version: 'scanner-validation-v1',
  asOf: '2026-11-27',
  periods: { train: '2021-01~2023-12', valid: '2024-01~2025-06', test: '2025-07~2026-08' },
  // 승격 검토 요건(docs/SCANNER_MONITORING_2026-11-20.md): exit-v2 기준 끝난 매매 100건 이상 · PF 1.3 이상 · 1건 평균 +1.0% 이상. 통과해도 사용자 승인 전에는 켜지 않는다.
  promotionRule: { minClosed: 100, minPf: 1.3, minAvgPct: 1.0, rule: 'exit-v2' },
  strategies: [
    {
      // 2026-12-31 사용자 지시로 자동매매 검색기 탭에서 삭제. 이유와 되살리는 기준은 docs/stock-search/scanner/REMOVED_SCANNERS.md. 신호 기록은 계속 쌓는다.
      key: 'leaderPullback', label: '주도주 조용한 눌림', horizon: 'swing', adopted: false, removedAt: '2026-12-31', monitorKey: 'pattern:edge:quietLeaderPullback',
      buy: '거래대금 상위 15% 대형 주도주가 120봉 상승 뒤 눌림/반등 중이고 조용함이 그날 상위 30%. KOSPI 종가가 60일선 위일 때만 매수후보, 같은 WICS 업종은 가장 조용한 1종목. 실계좌 칸은 전 거래일 확정 후보를 다음 거래일 지정가로 매수(기준가 +2% 이상이면 추격 안 함).',
      sell: '종가가 -3% 아래로 마감하고 다음 거래일 시가도 손절선 아래면 매도(장중 터치만으로는 팔지 않음) · +30% 익절 · +8% 오른 뒤에는 최고 종가에서 -8% · 최대 10거래일(exit-sw1, 2026-12-10 이후 매수분). 아래 성적은 이전 매도 기준(exit-v3) 값이고 지금 기준은 5년 1,686건 거래당 -0.01%.',
      backtest: {
        exitRule: 'exit-v3 (종가 -10% + 다음 시가 회복 확인 손절 · +10% 뒤 60일선 이탈 · 최대 250거래일)', cost: '왕복 0.7%',
        source: 'docs/RALLY_ANATOMY_STUDY_2026-11-19.md 8단계(scripts/research/stop_close_study.py CLOSE_R)',
        rows: [
          { period: '학습 2021~2023', n: 250, avg: 1.11, pf: 1.15, win: 36.4, mdd: 768 },
          { period: '검증 2024-01~2025-06', n: 222, avg: 11.33, pf: 3.74, win: 56.3, mdd: 139 },
          { period: '시험 2025-07~', n: 371, avg: 11.24, pf: 3.6, win: 59.8, mdd: 480 }
        ],
        note: '누적 낙폭은 진입일 순 매매 수익 단순 합의 %p. 이전 exit-v2(장중 -10%)는 1.19/10.28/9.56%, PF 1.18/3.49/3.27. 손절 1건 평균은 -11%→-13%로 커진다.'
      },
      intraday: null,
      real: { note: '2026-12-26 실계좌 신규 매수 끔, 2026-12-31 화면에서 삭제. 전략별 체결·손익 집계 없음.' }
    },
    {
      // 2026-12-26 사용자 지시로 자동매매 검색기 탭으로 옮김. 모의 계좌는 2026-12-29 사용자 지시로 없앴고 실계좌에도 연결하지 않았다.
      key: 'fanLeader', label: '부챗살 주도주', horizon: 'long', adopted: true, monitorKey: 'pattern:edge:fanLeader',
      adoptedText: '신호만 표시 · 실계좌 미연결',
      buy: '224일선이 가파르게 오르고 5·20·60·112·224일선이 부챗살로 벌어진 주도주. 밤 신호를 다음 거래일 시가에 매수, 60일 상승률이 큰 순서로 최대 10종목, 코스피가 60일선 아래면 3종목까지만.',
      sell: '손절 -8%(저가가 닿으면) · 익절 없이 최고가에서 -20%면 매도 · 최대 60거래일(exit-fl1).',
      backtest: {
        exitRule: 'exit-fl1 (손절 -8% · 최고가 -20% · 최대 60거래일)', cost: '왕복 0.7%',
        source: 'docs/SCANNER_CHANGELOG.md SCN-20261229-FAN-WEAK-SLOTS',
        rows: [{ period: '2021-01~2026-11-18 (10칸, 약세장 3칸)', n: 328, avg: 4.65, pf: null, win: 28, mdd: null }],
        note: '1,000만원 계좌로 3.18배, 낙폭 -26%, 연속 손절 최대 21번. 시총 3,000억원 이상, 현재 상장 종목만 있는 자료다.'
      },
      intraday: null,
      real: { note: '실계좌 미연결(신호만). 연결은 별도 승인.' }
    },
    {
      // 2026-12-26 사용자 승인: 급락한 날에도 사는 예외 스윙. 실계좌 주문은 아직 연결하지 않았다.
      key: 'bottomTurn', label: '바닥 반전', horizon: 'swing', adopted: true, monitorKey: 'pattern:edge:bottomTurn',
      adoptedText: '매일 밤 매수후보 제공 · 실계좌 미연결',
      buy: 'CCI(20) -200 이하, 60일선보다 30% 이상 아래, 앞 저점보다 낮은데 MACD는 덜 내려간 종목. 밤 신호를 다음 거래일 시가에 매수, 60일선에서 먼 순서로 최대 10종목. 급락한 날에도 삽니다. 2026-12-29부터 KOSPI가 60일선 아래인 날의 성적이 좋았고(위인 날은 평균 손실), 같은 날 최대 2종목 권장(자동매매 실행기 반영은 별도 승인).',
      sell: '손절 -20%(저가가 닿으면) · 익절 +20%(고가가 닿으면) · 최대 10거래일(exit-bt1).',
      backtest: {
        exitRule: 'exit-bt1 (손절 -20% · 익절 +20% · 최대 10거래일)', cost: '왕복 0.35%',
        source: 'docs/BOTTOM_INDICATOR_STUDY_2026-12-26.md 운영 기준 재계산(scripts/research/bottom_turn_eval.py)',
        rows: [{ period: '2021-10~2026-11', n: 91, avg: 11.0, pf: null, win: 77, mdd: null }],
        note: '10칸 계좌 1.65배, 낙폭 -10%. 91건 중 39건이 2026년 7월 급락에 몰렸고 빼면 거래당 +7.8%. 현재 상장 종목만 있는 자료다.'
      },
      intraday: null,
      real: { note: '실계좌 미연결. 연결은 별도 승인.' }
    },
    {
      key: 'liveFlow', label: '거래량·가격 회복', horizon: 'short', adopted: false, monitorKey: 'pattern:shape-v2:liveFlow',
      buy: '일봉 모양(눌림 뒤 회복) 후보 + 장중 9Pay A/B 신호(첫 1% 눌림 뒤 재돌파·갭 후 시가 지지, 전일 거래량 70% 이상 유입)와 장중 거래량 급증 감시.',
      sell: '실계좌 9Pay 경로 기준: -5% 즉시·-3% 손절, +3% 뒤 고점 대비 -2.5% 추적, 14:00 규칙. 현재 9Pay 신규 매수는 중지(NINEPAY_ENTRIES=False, 2026-11-20 문서).',
      backtest: {
        exitRule: '20거래일 보유 뒤 종가(E20, 매도 규칙 영향을 뺀 중립 기준)', cost: '왕복 0.7%',
        source: 'docs/SCANNER_MENU_SCORECARD_2026-11-20.md · 일봉 모양 부분만 재현(9Pay 장중 신호는 재현 불가)',
        rows: [
          { period: '학습 2021~2023', n: 12622, avg: -2.01, pf: 0.67, win: null, mdd: null, excess: -0.91 },
          { period: '검증 2024-01~2025-06', n: 9358, avg: -0.67, pf: 0.87, win: null, mdd: null, excess: -0.33 },
          { period: '시험 2025-07~', n: 8128, avg: -0.44, pf: 0.93, win: null, mdd: null, excess: 0.06 }
        ],
        note: '초과는 같은 기간 아무 종목 대비 %p. 판정: 숨김 후보(사용자 승인 대상, 숨기지 않음).'
      },
      intraday: {
        exitRule: '+2.5% 익절 / 진입 전 저가 이탈 손절(X2), 신호 직후 다음 분 시가 매수', cost: '왕복 0.4%',
        source: 'docs/SIGNAL_FORWARD_MINUTE_STUDY_2026-11-26.md · 장중 거래량 급증 신호만(9Pay A/B 신호는 포함되지 않음)',
        rows: [{ period: '2026-10-16~11-26 (30거래일)', n: 1388, avg: -0.78, pf: 0.53, win: 44.8, mdd: null, ci: '[-1.06, -0.48]' }],
        note: '판정 신호 없음. 약 30거래일 한 구간·호가 슬리피지 미반영.'
      },
      real: { note: '2026-10-14 이후 9Pay 단타 실주문 0건(docs/NINEPAY_DAYTRADE_VALIDATION_2026-11-20.md). 장중 A/B 모의 결과는 신호 100건 누적 전이라 미집계.' }
    },
    {
      key: 'trendBreakout', label: '추세 돌파', horizon: 'short', adopted: false, monitorKey: 'pattern:shape-v2:trendBreakout',
      buy: '하락추세선 돌파(두 스윙 고점 연결선을 종가가 처음 돌파, 상승 5일선 위) 또는 이평선 기울기 전환 후보. 일봉 확정 스캔.',
      sell: '자동매매 미사용. 참고 판정용 매도: 20거래일 보유 · exit-v1/v2(손절 -10%).',
      backtest: {
        exitRule: '20거래일 보유 뒤 종가(E20)', cost: '왕복 0.7%', source: 'docs/SCANNER_MENU_SCORECARD_2026-11-20.md',
        rows: [
          { period: '학습 2021~2023', n: 3475, avg: -0.99, pf: 0.83, win: null, mdd: null, excess: 0.11 },
          { period: '검증 2024-01~2025-06', n: 2624, avg: -0.55, pf: 0.90, win: null, mdd: null, excess: -0.21 },
          { period: '시험 2025-07~', n: 2187, avg: 0.30, pf: 1.04, win: null, mdd: null, excess: 0.80 }
        ],
        note: '판정: 고침(차이가 작음).'
      },
      intraday: null, real: { note: '신규 매수 중지 상태(2026-11-20 문서). 실계좌 결과 미집계.' }
    },
    {
      key: 'bottomFormation', label: '바닥 형성', horizon: 'swing', adopted: false, monitorKey: 'pattern:shape-v2:bottomFormation',
      buy: '저점상승·쌍바닥·역헤드앤숄더·박스권 하단 반등 중 하나 이상의 바닥 모양 후보. 일봉 확정 스캔.',
      sell: '스윙 검색기 4개(눌림목·쌍바닥·역헤드앤숄더·구름대) 신규 매수 중지. 참고 매도: exit-v2.',
      backtest: {
        exitRule: '20거래일 보유 뒤 종가(E20)', cost: '왕복 0.7%', source: 'docs/SCANNER_MENU_SCORECARD_2026-11-20.md',
        rows: [
          { period: '학습 2021~2023', n: 1304, avg: -2.02, pf: 0.69, win: null, mdd: null, excess: -0.92 },
          { period: '검증 2024-01~2025-06', n: 1055, avg: -1.15, pf: 0.80, win: null, mdd: null, excess: -0.81 },
          { period: '시험 2025-07~', n: 648, avg: -0.77, pf: 0.90, win: null, mdd: null, excess: -0.27 }
        ],
        note: '판정: 숨김 후보(사용자 승인 대상, 숨기지 않음).'
      },
      intraday: null, real: { note: '신규 매수 중지 상태(2026-11-20 문서). 실계좌 결과 미집계.' }
    },
    {
      key: 'pullbackRebreak', label: '눌림·재돌파', horizon: 'swing', adopted: false, monitorKey: 'pattern:shape-v2:pullbackRebreak',
      buy: '이동평균 눌림목·첫 눌림목 재돌파·급락 후 첫 눌림목 후보. 일봉 확정 스캔.',
      sell: '스윙 신규 매수 중지. 참고 매도: exit-v2.',
      backtest: {
        exitRule: '20거래일 보유 뒤 종가(E20)', cost: '왕복 0.7%', source: 'docs/SCANNER_MENU_SCORECARD_2026-11-20.md',
        rows: [
          { period: '학습 2021~2023', n: 3076, avg: -3.32, pf: 0.53, win: null, mdd: null, excess: -2.22 },
          { period: '검증 2024-01~2025-06', n: 2429, avg: -0.58, pf: 0.90, win: null, mdd: null, excess: -0.24 },
          { period: '시험 2025-07~', n: 1766, avg: -1.53, pf: 0.79, win: null, mdd: null, excess: -1.03 }
        ],
        note: '판정: 숨김 후보(사용자 승인 대상, 숨기지 않음). 매도를 exit-v2로 바꾸면 시험 기간이 좋아지나 학습 기간은 음수.'
      },
      intraday: null, real: { note: '신규 매수 중지 상태(2026-11-20 문서). 실계좌 결과 미집계.' }
    },
    {
      key: 'longTermQuality', label: '224일선·구름대 + 재무', horizon: 'long', adopted: false, monitorKey: 'pattern:shape-v2:longTermQuality',
      buy: '224일선과 일목균형표 구름대가 가까워지며 응축·돌파한 종목 + DART 장기 재무 관문 통과.',
      sell: '스윙 신규 매수 중지(구름대 돌파 포함). 참고 매도: exit-v2.',
      backtest: {
        exitRule: '20거래일 보유 뒤 종가(E20)', cost: '왕복 0.7%', source: 'docs/SCANNER_MENU_SCORECARD_2026-11-20.md · 재무 관문 제외 근사',
        rows: [
          { period: '학습 2021~2023', n: 21940, avg: -1.68, pf: 0.70, win: null, mdd: null, excess: -0.58 },
          { period: '검증 2024-01~2025-06', n: 15899, avg: -0.07, pf: 0.99, win: null, mdd: null, excess: 0.27 },
          { period: '시험 2025-07~', n: 12254, avg: 0.53, pf: 1.10, win: null, mdd: null, excess: 1.03 }
        ],
        note: '판정: 고침. 과거 시점 재무·유동성 자료가 없어 재무 관문을 뺀 근사.'
      },
      intraday: null, real: { note: '신규 매수 중지 상태(2026-11-20 문서). 실계좌 결과 미집계.' }
    }
  ]
};
