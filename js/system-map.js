/**
 * 관리자 시스템 상태의 '구성도' 탭(2026-12-26 사용자 요청, 같은 날 시스템 상태와 통합).
 * - 외부 API · Oracle · Google VM · 티스토리 · GitHub · DB 연결을 입체 블록과 흐르는 점으로 그린다.
 * - 흐름을 고르면 단계별로 따라가고, 블록을 누르면 역할·현재 상태와 상세 표로 가는 버튼을 보인다.
 * - 조회는 하지 않는다. js/system-health.js(먼저 로드)가 읽은 값을 update()로 받아 그린다.
 * - 상태를 점검하지 않는 곳('확인 안 함')은 불을 켜지 않는다. 회색 불은 대기(쉬는 중)만, 빈 동그라미는 받지 못한 상태(미확인)다.
 */
(function (global) {
  'use strict';

  var U = global.SystemHealth && global.SystemHealth.util;
  var A = 0.866, B = 0.5; // 등각 투영 축
  var PLAY_MS = 4500;

  // kind: api 외부 API, oracle, google, front, dev, ext(그 밖의 상대)
  var NODES = {
    kis: { name: 'KIS 한국투자', kind: 'api', role: '실시간 체결·호가(WebSocket), 지수·선물, 투자자 수급, 시장 순위', back: '국내 지수·주간선물을 못 받으면 네이버로 바꿔 받습니다.' },
    kiwoom: { name: '키움증권', kind: 'api', role: '국내 현재가(100종목 묶음), 일봉, 재무 보조, 뉴스, 실시간 체결 200종목', back: '현재가를 못 받으면 네이버로 바꿔 받습니다.' },
    toss: { name: '토스증권', kind: 'api', role: '많은 종목을 한꺼번에 볼 때 201~400번째 종목의 실시간 체결', back: '체결이 안 오는 종목은 KIS 현재가 조회로 채웁니다.' },
    naver: { name: '네이버·언론사', kind: 'api', role: '뉴스 검색, 해외 지수, 증권사 시세의 예비 경로. 기사 제목은 언론사 RSS로도 받습니다.', back: '뉴스 검색은 하루 5,000회 한도라 4,900회에서 스스로 멈춥니다.' },
    gov: { name: '공시·공공', kind: 'api', role: 'DART 재무·공시, KIND 시장조치, 공공데이터포털, 수출입은행 환율, FRED', back: '못 받으면 마지막 확정값과 기준일을 보입니다.' },
    world: { name: '해외·코인', kind: 'api', role: 'Finnhub·Yahoo·Cboe·Alpaca(미국 주식·선물·옵션), 업비트·바이낸스(코인)', back: '자료마다 마지막 정상값과 시각을 보입니다.' },
    ai: { name: 'AI·번역', kind: 'api', role: '시장 코멘트 문장은 Groq(구글 스크립트를 거침), 해외 뉴스 번역은 Google 번역·MyMemory가 만듭니다.', back: '문장을 못 만들거나 숫자 검사에 걸리면 AI 문장 없이, 번역이 안 되면 원문으로 보입니다.' },
    direct: { name: '코인·날씨', kind: 'api', role: '업비트·빗썸·바이낸스·Open-Meteo. 서버를 거치지 않고 화면이 바로 받습니다.' },
    google: { name: 'Google 로그인', kind: 'api', role: '사이트 로그인과 관리자 확인', back: '로그인이 안 되면 공개 화면만 열립니다.' },
    hub: { name: '실시간 수집', kind: 'oracle', role: '증권사 WebSocket 연결을 하나로 모아 모든 방문자에게 나눠 보냅니다. 지수·환율·코인은 정해진 간격으로 받아 저장합니다.' },
    api: { name: 'API 서버', kind: 'oracle', role: 'FastAPI(goodbyestar.cloud). 화면 조회와 로그인 판정, 옛 구글 스크립트 기능(/gas)을 처리하고 거래일 07:00 시장 브리핑을 확정합니다.' },
    db: { name: 'DB', kind: 'oracle', shape: 'db', role: 'SQLite 여러 개와 JSON 캐시. 일봉·수급·재무·검색 결과·뉴스를 저장합니다.' },
    jobs: { name: '예약 작업', kind: 'oracle', role: '장중 호가 기록, 저녁 스캔과 분봉 저장, 30분마다 키움 뉴스, 매시 언론사 RSS, 03:00 백업·정리, 5분마다 배포 점검' },
    browser: { name: '방문자 화면', kind: 'front', shape: 'screen', role: 'PC·휴대폰 브라우저. 화면 파일과 시세를 각각 받아 합칩니다.' },
    tistory: { name: '티스토리', kind: 'front', role: '블로그 글과 기본 틀(ghlee.tistory.com). 스킨 HTML은 고정본이라 여기서는 바꾸지 않습니다.' },
    pages: { name: 'GitHub Pages', kind: 'front', role: '화면을 만드는 js·css·data 파일을 내려 줍니다.' },
    github: { name: 'GitHub', kind: 'dev', role: '사이트 저장소와 비공개 자동매매 저장소. 브리핑 색인, 상장 종목, 경제 일정은 Actions가 정해진 시각에 만듭니다.' },
    runner: { name: '자동매매', kind: 'google', role: '실행기(켜 두면 08:55 시작, 14:00 주문 종료), 화면에서 낸 주문 처리, 텔레그램 봇, 평일 20:15 연구 작업' },
    research: { name: '연구·장부 DB', kind: 'google', shape: 'db', role: 'research.db와 주문 장부. Oracle DB와 섞지 않습니다.' },
    order: { name: '키움 계좌', kind: 'ext', role: '실제 주문이 나가는 곳(자동매매·일반·ISA). 주문은 Google VM에서만 냅니다.' },
    telegram: { name: '텔레그램', kind: 'ext', role: '알림을 받고 명령을 보냅니다.' },
    claude: { name: 'Claude 앱', kind: 'ext', role: '개인용 커넥터로 MCP 서버를 부릅니다.' },
    mcp: { name: 'MCP 서버', kind: 'google', role: '개인용 도구 서버. 사이트·자동매매와 분리되어 있습니다.' },
    mybox: { name: 'MYBOX', kind: 'ext', role: '네이버 클라우드 파일 조회·정리' }
  };

  // how 통신 방식, when 주기, state 상태를 읽을 대상(공개 파일이므로 주소·포트·IP는 적지 않는다).
  // type: data 시세·자료, store 저장, deploy 배포, control 명령·알림. to 방향으로 점이 흐르고 both면 양쪽으로 흐른다.
  var EDGES = {
    kisHub: { from: 'kis', to: 'hub', type: 'data', how: 'WebSocket · HTTPS', when: '상시 연결', state: 'kis' },
    tossHub: { from: 'toss', to: 'hub', type: 'data', how: 'WebSocket', when: '201번째 종목부터', state: 'toss' },
    kiwoomApi: { from: 'kiwoom', to: 'api', type: 'data', how: 'HTTPS · WebSocket', when: '화면 요청 때 · 상시', state: 'kiwoom' },
    worldHub: { from: 'world', to: 'hub', type: 'data', how: 'HTTPS · WebSocket', when: '자료마다 정해진 간격', state: 'world' },
    naverHub: { from: 'naver', to: 'hub', type: 'data', how: 'HTTPS', when: '정해진 간격 · 예비', state: 'naver' },
    aiApi: { from: 'ai', to: 'api', type: 'data', both: true, how: 'HTTPS', when: '새 자료가 나올 때', state: 'ai' },
    directBrowser: { from: 'direct', to: 'browser', type: 'data', how: 'HTTPS · WebSocket', when: '화면을 보는 동안', state: 'direct' },
    govJobs: { from: 'gov', to: 'jobs', type: 'data', how: 'HTTPS', when: '저녁 배치 · 공시 확인', state: 'gov' },
    hubApi: { from: 'hub', to: 'api', type: 'data', how: '서버 안에서 전달', when: '체결이 올 때마다', state: 'hub' },
    apiDb: { from: 'db', to: 'api', type: 'store', both: true, how: 'SQLite 파일', when: '조회할 때마다', state: 'db' },
    jobsDb: { from: 'jobs', to: 'db', type: 'store', how: 'SQLite 파일', when: '작업이 끝날 때', state: 'jobs' },
    googleApi: { from: 'google', to: 'api', type: 'control', both: true, how: 'HTTPS(OAuth)', when: '로그인할 때', state: 'google' },
    apiBrowser: { from: 'api', to: 'browser', type: 'data', both: true, how: 'HTTPS · WebSocket', when: '화면을 보는 동안', state: 'api' },
    tistoryBrowser: { from: 'tistory', to: 'browser', type: 'data', how: 'HTTPS', when: '화면을 열 때', state: 'tistory' },
    pagesBrowser: { from: 'pages', to: 'browser', type: 'data', how: 'HTTPS', when: '화면을 열 때(10분 보관)', state: 'pages' },
    githubPages: { from: 'github', to: 'pages', type: 'deploy', how: 'Pages 배포', when: 'master에 올릴 때', state: 'pages' },
    githubJobs: { from: 'github', to: 'jobs', type: 'deploy', how: 'git 가져오기', when: '5분마다', state: 'oracleDeploy' },
    githubRunner: { from: 'github', to: 'runner', type: 'deploy', how: 'git 가져오기', when: '2분마다', state: 'runner' },
    oracleRunner: { from: 'api', to: 'runner', type: 'control', both: true, how: 'HTTPS(VM이 먼저 요청)', when: 'VM이 20초마다', state: 'runner' },
    runnerResearch: { from: 'runner', to: 'research', type: 'store', how: 'SQLite 파일', when: '작업·주문 때', state: 'runner' },
    runnerOrder: { from: 'runner', to: 'order', type: 'control', both: true, how: 'HTTPS', when: '주문·잔고 확인 때', state: 'order' },
    runnerTelegram: { from: 'runner', to: 'telegram', type: 'control', both: true, how: 'HTTPS(봇이 먼저 요청)', when: '상시', state: 'telegram' },
    claudeMcp: { from: 'claude', to: 'mcp', type: 'control', both: true, how: 'HTTPS(MCP)', when: '도구를 부를 때', state: 'mcp' },
    mcpMybox: { from: 'mcp', to: 'mybox', type: 'control', both: true, how: 'HTTPS', when: '도구를 부를 때', state: 'mybox' }
  };
  var TYPES = { data: '시세·자료', store: '저장', deploy: '배포', control: '명령·알림' };

  var FLOWS = [
    { id: 'all', name: '전체' },
    { id: 'quote', name: '실시간 시세', steps: [
      { t: '증권사가 체결을 보냄', d: '목록은 1~200번째 종목을 키움, 201~400번째를 토스가 맡습니다. 종목 하나를 볼 때와 미국 종목은 KIS입니다.', e: ['kisHub', 'tossHub', 'kiwoomApi'] },
      { t: '한곳에 모음', d: '방문자가 많아도 증권사 연결은 늘리지 않고 하나를 나눠 씁니다.', e: ['hubApi'] },
      { t: '화면으로 바로 보냄', d: '웹소켓(/ws/quotes)으로 밀어 줍니다. 화면이 계속 물어보지 않습니다.', e: ['apiBrowser'] },
      { t: '막히면 예비 경로', d: '키움·KIS를 못 받으면 네이버로 바꿔 받고, 상태에 예비 사용으로 표시합니다.', e: ['naverHub', 'hubApi', 'apiBrowser'] }] },
    { id: 'page', name: '화면 열기', steps: [
      { t: '글과 기본 틀', d: '주소를 열면 티스토리가 블로그 글과 기본 HTML을 줍니다.', e: ['tistoryBrowser'] },
      { t: '화면 부품', d: 'GitHub Pages에서 js·css·data 파일을 받아 메뉴와 카드를 그립니다.', e: ['pagesBrowser'] },
      { t: '로그인 확인', d: 'Google 로그인 결과를 API 서버가 판정해 열 수 있는 화면을 정합니다.', e: ['googleApi', 'apiBrowser'] },
      { t: '숫자 채우기', d: 'API 서버가 DB와 캐시를 읽어 화면에 보냅니다. 코인 시세와 날씨는 화면이 바로 받습니다.', e: ['apiDb', 'apiBrowser', 'directBrowser'] }] },
    { id: 'night', name: '저녁 수집', steps: [
      { t: '20:10 일봉 수집', d: '거래일 저녁 전 종목 일봉을 키움에서 받고, 연구용 1분봉은 20:02와 20:30에 따로 쌓습니다. 연구용 호가는 장중에 1분마다 받아 둡니다.', e: ['kiwoomApi', 'jobsDb'] },
      { t: '20:30~20:50 스캔', d: 'ETF, 각도, 공파산, 52주 순서로 하나씩 돌립니다. 앞 작업이 늦으면 뒤도 밀립니다. ETF가 아닌 종목의 전략 스캔은 월요일 21:10에 돕니다.', e: ['jobsDb'] },
      { t: '21:00 재무·수급', d: 'DART 새 공시와 외국인·기관 확정 수급을 채웁니다.', e: ['govJobs', 'jobsDb'] },
      { t: '검색기에 반영', d: '저장된 결과를 API 서버가 읽어 검색기 화면에 보냅니다.', e: ['apiDb', 'apiBrowser'] }] },
    { id: 'news', name: '뉴스·브리핑', steps: [
      { t: '기사 모으기', d: '네이버 검색과 언론사 RSS는 정해진 간격으로, 키움 뉴스 제목은 30분마다 받습니다.', e: ['naverHub', 'kiwoomApi'] },
      { t: '저장과 정리', d: '같은 소식은 한 건으로 묶고 종목과 이어 DB에 저장합니다.', e: ['hubApi', 'apiDb', 'jobsDb'] },
      { t: '문장과 번역', d: '서버가 계산한 숫자만 AI에 보내 코멘트를 받고, 숫자가 맞는지 검사한 뒤 씁니다. 해외 기사는 번역합니다.', e: ['aiApi'] },
      { t: '화면에 표시', d: '거래일 07:00에 확정한 시장 브리핑과 뉴스를 화면에 보냅니다.', e: ['apiDb', 'apiBrowser'] }] },
    { id: 'trade', name: '자동매매', steps: [
      { t: '신호와 후보 읽기', d: 'Google VM이 Oracle의 신호와 스캔 결과를 가져갑니다. 밖에서 VM으로 들어가는 연결은 없습니다.', e: ['oracleRunner'] },
      { t: '검사 후 주문', d: '자동 주문은 시간, 수동 중지, 승인, 잔고 검사를 모두 통과해야 나갑니다. 화면에서 낸 주문은 [주문 허용(오늘만)]을 켠 날만 받습니다.', e: ['runnerOrder'] },
      { t: '기록과 알림', d: '장부에 남기고 텔레그램으로 알립니다.', e: ['runnerResearch', 'runnerTelegram'] },
      { t: '계좌관리 화면', d: 'VM이 20초마다 상태를 올리고, 화면의 명령을 가져가서 실행합니다.', e: ['oracleRunner', 'apiDb', 'apiBrowser'] }] },
    { id: 'deploy', name: '배포', steps: [
      { t: '화면 파일', d: 'master에 올리면 Pages가 보통 10분 안에 새 파일을 내려 줍니다.', e: ['githubPages', 'pagesBrowser'] },
      { t: '서버 코드', d: 'Oracle이 5분마다 새 커밋을 확인해 스스로 반영합니다.', e: ['githubJobs'] },
      { t: '자동매매 코드', d: '비공개 저장소를 Google VM이 2분마다 확인합니다.', e: ['githubRunner'] }] },
    { id: 'mcp', name: '개인 MCP', steps: [
      { t: 'Claude가 도구를 부름', d: '휴대폰이나 웹의 Claude가 개인 커넥터로 MCP 서버에 요청합니다.', e: ['claudeMcp'] },
      { t: '파일 처리', d: 'MCP 서버가 MYBOX에서 찾기, 이동, 정리를 합니다.', e: ['mcpMybox'] }] }
  ];

  // 배치. pos=[x, 바닥 중심 y]. via: u는 오른쪽 아래 축을 먼저, v는 오른쪽 위 축을 먼저, 배열은 직접 지정한 꺾임.
  var WIDE = { box: '50 30 1260 890', size: 44, font: 14,
    pos: { kis: [110, 262], kiwoom: [220, 104], toss: [110, 393], world: [110, 524], naver: [110, 655], gov: [110, 786],
      google: [974, 121], ai: [600, 121], direct: [1250, 315], hub: [420, 441], api: [560, 360], db: [700, 441], jobs: [560, 522],
      browser: [1120, 390], tistory: [1250, 465], pages: [950, 488], github: [725, 617],
      runner: [560, 770], order: [400, 678], telegram: [400, 862], research: [700, 851],
      claude: [1130, 658], mcp: [980, 745], mybox: [1130, 832] },
    via: { kisHub: 'u', tossHub: 'v', kiwoomApi: 'u', worldHub: 'u', naverHub: 'v', govJobs: 'u', hubApi: 'v', apiDb: 'u', jobsDb: 'v', googleApi: 'v', aiApi: 'u',
      apiBrowser: 'v', tistoryBrowser: 'u', pagesBrowser: 'v', githubPages: 'v', githubJobs: 'u', githubRunner: 'u', oracleRunner: [], runnerResearch: 'u',
      runnerOrder: 'u', runnerTelegram: 'v', claudeMcp: 'v', mcpMybox: 'u' },
    plates: [{ c: [560, 441], u: 155, v: 155, name: 'Oracle 서버', at: [560, 612], kind: 'oracle' }, { c: [630, 811], u: 155, v: 72, name: 'Google VM', at: [800, 800], kind: 'google' },
      { c: [980, 745], u: 74, v: 74, name: 'Google MCP', at: [980, 832], kind: 'google' }] };
  var TALL = { box: '0 24 372 920', size: 21, font: 12,
    pos: { tistory: [62, 62], pages: [186, 62], github: [310, 62], browser: [186, 172], google: [62, 172], direct: [304, 172], ai: [300, 520],
      api: [186, 300], hub: [106, 352], db: [266, 352], jobs: [186, 404],
      kis: [48, 520], kiwoom: [140, 520], toss: [232, 520], naver: [48, 604], gov: [140, 604], world: [232, 604],
      runner: [186, 722], research: [290, 722], order: [62, 690], telegram: [62, 772], claude: [62, 880], mcp: [186, 880], mybox: [310, 880] },
    via: { kisHub: [[48, 470]], kiwoomApi: [[140, 470], [128, 420], [146, 330]], tossHub: [[232, 470], [106, 440]], worldHub: [[186, 575], [186, 480], [106, 440]], naverHub: [[94, 575], [94, 470]],
      govJobs: [[186, 575]], githubJobs: [[350, 90], [350, 440], [240, 440]], githubRunner: [[362, 90], [362, 660], [240, 660]], oracleRunner: [[300, 292], [336, 322], [336, 648], [270, 672]], googleApi: [[62, 220], [140, 275]], aiApi: [[300, 312]] },
    plates: [{ c: [186, 352], u: 82, v: 82, name: 'Oracle 서버', at: [70, 268], kind: 'oracle' }, { c: [238, 722], w: 172, h: 92, name: 'Google VM', at: [312, 660], kind: 'google' },
      { c: [186, 880], w: 84, h: 92, name: 'Google MCP', at: [186, 820], kind: 'google' }] };

  var state = { flow: 'all', step: 0, playing: false, node: null, live: {}, layout: null, timer: null, root: null, res: null, shown: false, onDetail: null, zoom: 1 };
  var ZOOM_MIN = 0.5, ZOOM_MAX = 3, ZOOM_STEP = 0.25, TALL_MAX = 460;
  var RANK = { bad: 5, warn: 4, ok: 3, info: 2, unknown: 1, none: 0 };

  function esc(v) { return U.esc(v); }
  function cls(name) { return name === '확인 안 함' ? 'none' : (U.stateClass[name] || 'unknown'); }
  function worst(names) {
    return names.filter(Boolean).reduce(function (a, b) { return !a || RANK[cls(b)] > RANK[cls(a)] ? b : a; }, '') || '미확인';
  }
  function pt(p) { return p[0].toFixed(1) + ',' + p[1].toFixed(1); }

  // ---- 그리기 ----
  function routePoints(id, L) {
    var e = EDGES[id], a = L.pos[e.from], b = L.pos[e.to], via = L.via[id];
    if (Array.isArray(via)) return [a].concat(via, [b]);
    if (!via) return [a, b];
    var dx = b[0] - a[0], dy = b[1] - a[1], u = (dx / A + dy / B) / 2, v = (dx / A - dy / B) / 2;
    var mid = via === 'u' ? [a[0] + u * A, a[1] + u * B] : [a[0] + v * A, a[1] - v * B];
    return Math.abs(u) < 12 || Math.abs(v) < 12 ? [a, b] : [a, mid, b];
  }
  function plateSvg(p) {
    var c = p.c, pts;
    if (p.w) {
      var x = c[0] - p.w / 2, y = c[1] - p.h / 2 - 6;
      return '<g class="sm-plate sm-k-' + p.kind + '"><rect x="' + x + '" y="' + y + '" width="' + p.w + '" height="' + (p.h + 12) + '" rx="12"/>' + plateName(p) + '</g>';
    }
    pts = [[-p.u, -p.v], [p.u, -p.v], [p.u, p.v], [-p.u, p.v]].map(function (q) { return [c[0] + (q[0] + q[1]) * A, c[1] + (q[0] - q[1]) * B]; });
    return '<g class="sm-plate sm-k-' + p.kind + '"><polygon points="' + pts.map(pt).join(' ') + '"/>' + plateName(p) + '</g>';
  }
  function plateName(p) { return '<text x="' + p.at[0] + '" y="' + p.at[1] + '" text-anchor="middle" class="sm-plate-name">' + p.name + '</text>'; }

  function blockSvg(id, L) {
    var n = NODES[id], p = L.pos[id], s = L.size, h = s * (n.shape === 'db' ? 1.05 : 0.8), w = s * A, d = s * B, x = p[0], y = p[1], out;
    var top = [[x, y - h - d], [x + w, y - h], [x, y - h + d], [x - w, y - h]];
    if (n.shape === 'db') {
      var rx = w * 0.86, ry = d * 0.86;
      out = '<path class="sm-left" d="M' + (x - rx) + ' ' + (y - h) + 'V' + y + 'A' + rx + ' ' + ry + ' 0 0 0 ' + (x + rx) + ' ' + y + 'V' + (y - h) + 'Z"/>';
      [0.33, 0.66].forEach(function (k) { out += '<path class="sm-line" d="M' + (x - rx) + ' ' + (y - h * k) + 'A' + rx + ' ' + ry + ' 0 0 0 ' + (x + rx) + ' ' + (y - h * k) + '"/>'; });
      out += '<ellipse class="sm-top" cx="' + x + '" cy="' + (y - h) + '" rx="' + rx + '" ry="' + ry + '"/>';
    } else if (n.shape === 'screen') {
      var t = s * 0.12;
      out = '<polygon class="sm-left" points="' + [[x - w, y], [x, y + d], [x, y + d + t], [x - w, y + t]].map(pt).join(' ') + '"/><polygon class="sm-right" points="' + [[x, y + d], [x + w, y], [x + w, y + t], [x, y + d + t]].map(pt).join(' ') + '"/>'
        + '<polygon class="sm-top" points="' + [[x, y - d], [x + w, y], [x, y + d], [x - w, y]].map(pt).join(' ') + '"/>'
        + '<polygon class="sm-right" points="' + [[x, y - d], [x + w, y], [x + w, y - h * 1.35], [x, y - d - h * 1.35]].map(pt).join(' ') + '"/>'
        + '<polyline class="sm-spark" points="' + [[0.15, 0.4], [0.35, 0.72], [0.52, 0.55], [0.7, 0.95], [0.86, 0.86]].map(function (q) { return pt([x + w * q[0], y - d + d * q[0] - h * 1.2 * q[1]]); }).join(' ') + '"/>';
    } else {
      out = '<polygon class="sm-left" points="' + [top[3], top[2], [x, y + d], [x - w, y]].map(pt).join(' ') + '"/><polygon class="sm-right" points="' + [top[2], top[1], [x + w, y], [x, y + d]].map(pt).join(' ') + '"/>'
        + '<polygon class="sm-top" points="' + top.map(pt).join(' ') + '"/>';
      [0.36, 0.68].forEach(function (k) { out += '<path class="sm-line" d="M' + pt([x + w * 0.18, y + d * 0.82 - h * k]) + 'L' + pt([x + w * 0.62, y + d * 0.38 - h * k]) + '"/>'; });
    }
    var ly = y + d + (n.shape === 'screen' ? s * 0.12 : 0) + L.font + 5;
    var info = state.live[id] || {};
    return '<g class="sm-node sm-k-' + n.kind + '" data-node="' + id + '" tabindex="0" role="button" aria-label="' + esc(n.name) + ' 상태 보기">'
      + '<rect class="sm-hit" x="' + (x - w - 8) + '" y="' + (y - h - d - 8) + '" width="' + (w * 2 + 16) + '" height="' + (h + d * 2 + L.font * 2.6 + 14) + '" rx="10"/>'
      + out + (cls(info.state) === 'none' ? '' : mark(cls(info.state), x + w * 0.78, y - h - d * 0.62, Math.max(4.5, s * 0.13)))
      + '<text class="sm-name" x="' + x + '" y="' + ly + '" text-anchor="middle">' + esc(n.name) + '</text>'
      + '<text class="sm-metric" x="' + x + '" y="' + (ly + L.font + 2) + '" text-anchor="middle">' + esc(info.metric || '') + '</text></g>';
  }
  // 상태 표시. 색만으로 구분하지 않도록 주의는 세모, 오류는 별표, 나머지는 동그라미다(2026-12-29 사용자 요청). 블록과 아래 범례가 함께 쓴다.
  function mark(k, x, y, r) {
    if (k !== 'warn' && k !== 'bad') return '<circle class="sm-dot sm-s-' + k + '" cx="' + x + '" cy="' + y + '" r="' + r + '"/>';
    var n = k === 'warn' ? 3 : 10, points = [];
    for (var i = 0; i < n; i += 1) {
      var a = -Math.PI / 2 + i * 2 * Math.PI / n, q = r * (k === 'warn' ? 1.45 : i % 2 ? 0.68 : 1.55);
      points.push((x + q * Math.cos(a)).toFixed(1) + ',' + (y + (k === 'warn' ? r * 0.25 : 0) + q * Math.sin(a)).toFixed(1));
    }
    return '<polygon class="sm-dot sm-s-' + k + '" points="' + points.join(' ') + '"/>';
  }
  function edgeActive(id) {
    var flow = current();
    if (!flow.steps) return true;
    return flow.steps[state.step].e.indexOf(id) >= 0;
  }
  function inFlow(id) { var f = current(); return !f.steps || f.steps.some(function (s) { return s.e.indexOf(id) >= 0; }); }
  function current() { return FLOWS.filter(function (f) { return f.id === state.flow; })[0]; }
  // 상대 서버·API 자체가 멈춘 경우만 끊긴 선으로 그린다. 예약 작업 하나의 오류나 DB 기준일 지연은 통신 끊김이 아니다.
  // 우리 서버 블록(api·runner·mcp)은 buildLive가 정한 down만 본다. 실패한 서비스로 '오류'가 돼도 서버가 응답하면 선은 잇는다.
  function broken(id, from) {
    var e = EDGES[id], all = from || state.live;
    return [e.from, e.to].some(function (n) {
      var live = all[n] || {};
      return ['db', 'jobs', 'hub', 'github', 'pages'].indexOf(n) < 0 && (live.down === undefined ? cls(live.state) === 'bad' : live.down);
    });
  }

  function reduced() { return !!(global.matchMedia && global.matchMedia('(prefers-reduced-motion: reduce)').matches); }
  function packets(id, d, len) {
    if (reduced() || broken(id)) return '';
    var e = EDGES[id], focus = !!current().steps, speed = focus ? 150 : 90, dur = Math.max(1.4, len / speed), count = focus ? Math.max(2, Math.round(len / 110)) : Math.max(1, Math.round(len / 260)), out = '';
    var r = state.layout === TALL ? 3.4 : 5;
    for (var i = 0; i < count; i++) {
      var back = e.both && i % 2 === 1;
      out += '<path class="sm-packet sm-t-' + e.type + '" d="M0 ' + -r + 'L' + r * 1.3 + ' 0L0 ' + r + 'L' + -r * 1.3 + ' 0Z"><animateMotion dur="' + dur.toFixed(2) + 's" begin="' + (-dur * i / count).toFixed(2) + 's" repeatCount="indefinite" path="' + d + '"'
        + (back ? ' keyPoints="1;0" keyTimes="0;1" calcMode="linear"' : '') + '/></path>';
    }
    return out;
  }
  function draw(root) {
    var stage = root.querySelector('[data-sm-stage]');
    var L = state.layout = stage.clientWidth && stage.clientWidth < 760 ? TALL : WIDE;
    var touched = {}, lines = '', dots = '';
    Object.keys(EDGES).forEach(function (id) {
      var pts = routePoints(id, L), d = 'M' + pts.map(pt).join('L'), on = edgeActive(id), e = EDGES[id], len = 0;
      for (var i = 1; i < pts.length; i++) len += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
      if (on) { touched[e.from] = touched[e.to] = 1; dots += packets(id, d, len); }
      lines += '<path class="sm-edge sm-t-' + e.type + (on ? ' is-on' : inFlow(id) ? ' is-in' : ' is-off') + (broken(id) ? ' is-broken' : '') + '" d="' + d + '"/>';
    });
    var order = Object.keys(NODES).sort(function (a, b) { return L.pos[a][1] - L.pos[b][1]; });
    var focus = !!current().steps;
    stage.innerHTML = '<svg class="' + (L === TALL ? 'is-tall' : 'is-wide') + (focus ? ' is-focus' : '') + '" viewBox="' + L.box + '" role="group" aria-label="시스템 구성도">'
      + L.plates.map(plateSvg).join('') + '<g>' + lines + '</g><g aria-hidden="true">' + dots + '</g>'
      + order.map(function (id) { return blockSvg(id, L); }).join('') + '</svg>';
    Object.keys(touched).forEach(function (id) { var g = stage.querySelector('[data-node="' + id + '"]'); if (g) g.classList.add('is-on'); });
    if (state.node) { var s = stage.querySelector('[data-node="' + state.node + '"]'); if (s) s.classList.add('is-picked'); }
    sizeStage(root);
  }

  // ---- 크기 조절 ---- 100%보다 크면 그림 칸의 높이는 그대로 두고 안에서 끌거나 밀어 본다.
  function clampZoom(z) { return Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, Math.round((Number(z) || 1) * 100) / 100)); }
  function sizeStage(root) {
    var stage = root.querySelector('[data-sm-stage]'), z = state.zoom, box = state.layout.box.split(' ').map(Number);
    var base = state.layout === TALL ? Math.min(TALL_MAX, stage.clientWidth) : stage.clientWidth;
    stage.classList.toggle('is-zoomed', z > 1);
    stage.style.height = z > 1 && base ? Math.round(base * box[3] / box[2]) + 'px' : '';
    stage.style.setProperty('--sm-zoom', z);
    root.querySelector('[data-sm-zoom-label]').textContent = Math.round(z * 100) + '%';
    root.querySelector('[data-zoom="out"]').disabled = z <= ZOOM_MIN;
    root.querySelector('[data-zoom="in"]').disabled = z >= ZOOM_MAX;
    root.querySelector('[data-zoom="reset"]').disabled = z === 1;
  }
  // 화면 전체 배율(CSS zoom)이 걸리면 화면 좌표와 스크롤 단위가 다르다.
  function pageScale(stage) { return stage.offsetWidth ? stage.getBoundingClientRect().width / stage.offsetWidth : 1; }
  // at: 화면에서 제자리에 둘 지점(없으면 그림 칸 가운데)
  function zoomTo(root, z, at) {
    var stage = root.querySelector('[data-sm-stage]'), svg = stage.querySelector('svg');
    z = clampZoom(z);
    if (!svg || z === state.zoom) return;
    var r = stage.getBoundingClientRect(), a = svg.getBoundingClientRect(), x = at ? at.x : r.left + r.width / 2, y = at ? at.y : r.top + r.height / 2;
    var fx = (x - a.left) / a.width, fy = (y - a.top) / a.height;
    state.zoom = z; sizeStage(root);
    var b = svg.getBoundingClientRect();
    var k = pageScale(stage);
    stage.scrollLeft += (b.left + fx * b.width - x) / k;
    stage.scrollTop += (b.top + fy * b.height - y) / k;
  }
  function wireZoom(root) {
    var stage = root.querySelector('[data-sm-stage]'), drag = null, moved = false, pinch = null;
    stage.addEventListener('wheel', function (e) {
      if (!e.ctrlKey && !e.metaKey) return;   // 그냥 굴리면 화면이 움직인다
      e.preventDefault();
      zoomTo(root, state.zoom * Math.exp(-Math.max(-120, Math.min(120, e.deltaY)) * 0.002), { x: e.clientX, y: e.clientY });
    }, { passive: false });
    stage.addEventListener('pointerdown', function (e) {
      moved = false;
      if (e.pointerType === 'mouse' && e.button === 0 && state.zoom > 1) drag = { x: e.clientX, y: e.clientY, left: stage.scrollLeft, top: stage.scrollTop, k: pageScale(stage) };
    });
    stage.addEventListener('pointermove', function (e) {
      if (!drag) return;
      var dx = e.clientX - drag.x, dy = e.clientY - drag.y;
      if (!moved && Math.hypot(dx, dy) < 5) return;
      if (!moved) { moved = true; stage.setPointerCapture(e.pointerId); stage.classList.add('is-dragging'); var f = document.activeElement; if (f && stage.contains(f)) f.blur(); }
      stage.scrollLeft = drag.left - dx / drag.k; stage.scrollTop = drag.top - dy / drag.k;
    });
    ['pointerup', 'pointercancel', 'lostpointercapture'].forEach(function (name) { stage.addEventListener(name, function () { drag = null; stage.classList.remove('is-dragging'); }); });
    // 끌어서 옮긴 뒤 손을 뗀 것은 블록 선택이 아니다
    stage.addEventListener('click', function (e) { if (moved) { moved = false; e.stopPropagation(); } }, true);
    function two(e) {
      var a = e.touches[0], b = e.touches[1];
      return { d: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY), x: (a.clientX + b.clientX) / 2, y: (a.clientY + b.clientY) / 2 };
    }
    stage.addEventListener('touchstart', function (e) { pinch = e.touches.length === 2 ? { d: two(e).d, z: state.zoom } : null; }, { passive: true });
    stage.addEventListener('touchmove', function (e) {
      if (!pinch || e.touches.length !== 2) return;
      if (e.cancelable) e.preventDefault();
      var p = two(e);
      if (pinch.d) zoomTo(root, pinch.z * p.d / pinch.d, p);
    }, { passive: false });
    stage.addEventListener('touchend', function () { pinch = null; });
  }

  // ---- 흐름 선택·단계 ----
  function renderFlow(root) {
    var f = current(), box = root.querySelector('[data-sm-step]');
    root.querySelectorAll('[data-flow]').forEach(function (b) { var on = b.getAttribute('data-flow') === state.flow; b.classList.toggle('active', on); b.setAttribute('aria-pressed', on ? 'true' : 'false'); });
    if (!f.steps) {
      box.innerHTML = '<p class="sm-step-text">위에서 흐름을 고르면 데이터가 지나가는 길을 순서대로 보여 줍니다. 블록을 누르면 역할과 지금 상태가 나옵니다.</p>';
      return;
    }
    var s = f.steps[state.step];
    box.innerHTML = '<ol class="sm-steps">' + f.steps.map(function (x, i) {
      return '<li><button type="button" data-step="' + i + '" class="' + (i === state.step ? 'is-now' : i < state.step ? 'is-done' : '') + '"' + (i === state.step ? ' aria-current="step"' : '') + '><i>' + (i + 1) + '</i><span>' + esc(x.t) + '</span></button></li>';
    }).join('') + '</ol><div class="sm-step-row"><p class="sm-step-text" aria-live="polite"><b>' + (state.step + 1) + '. ' + esc(s.t) + '</b>' + esc(s.d) + '</p><div class="sm-step-btns">'
      + '<button type="button" class="sm-btn" data-play aria-pressed="' + state.playing + '">' + (state.playing ? '멈춤' : '자동 재생') + '</button>'
      + '<button type="button" class="sm-btn" data-prev' + (state.step ? '' : ' disabled') + '>이전</button>'
      + '<button type="button" class="sm-btn sm-btn-main" data-next>' + (state.step === f.steps.length - 1 ? '처음으로' : '다음') + '</button></div></div>';
  }
  function go(root, step) {
    var f = current();
    state.step = f.steps ? (step + f.steps.length) % f.steps.length : 0;
    renderFlow(root); draw(root);
  }
  function play(root, on) {
    clearInterval(state.timer); state.playing = on;
    if (on) state.timer = setInterval(function () { if (!root.isConnected) { clearInterval(state.timer); return; } if (!document.hidden) go(root, state.step + 1); }, PLAY_MS);
  }

  // ---- 상태 ----
  function rowById(data, id) {
    return ((data && data.sources) || []).concat((data && data.realtime) || []).filter(function (r) { return r.id === id; })[0];
  }
  function line(r) {
    if (!r) return null;
    var when = r.dataDate ? '기준일 ' + r.dataDate : r.lastAt ? U.kst(r.lastAt) + ' (' + U.age(r.ageSec) + ')' : '';
    return { name: r.name, state: r.state, text: [when, r.note].filter(Boolean).join(' · ') || '-' };
  }
  function fromRows(rows, metric) {
    rows = rows.filter(Boolean);
    return { state: rows.length ? worst(rows.map(function (r) { return r.state; })) : '미확인', metric: metric || '', rows: rows };
  }
  function pct(total, free) { return total && free != null ? Math.round(100 * (total - free) / total) + '%' : '-'; }
  function serverRows(s) {
    if (!s) return [];
    var r = s.report || {};
    return [{ name: s.name, state: s.state, text: (s.notes || []).join(' · ') || '실패한 서비스 없음' },
      { name: '디스크 · 메모리 사용', state: '정보', text: pct(r.diskTotal, r.diskFree) + ' · ' + pct(r.memTotal, r.memAvailable) },
      { name: '점검 시각', state: '정보', text: r.at ? U.kst(new Date(r.at * 1000).toISOString()) : '-' }];
  }

  function buildLive(res) {
    var d = res.system, rt = res.realtime, sv = {}, live = {}, files = (res.garbage && res.garbage.storage && res.garbage.storage.dbFiles) || [];
    ((res.servers && res.servers.servers) || []).forEach(function (s) { sv[s.id] = s; });
    var get = function (id) { return line(rowById(d, id)); };
    var kws = rt && rt.kiwoom, tws = rt && rt.toss;

    live.kis = fromRows([get('kis_ws'), get('src_index_futures'), get('future_prices_night')], rt ? '구독 ' + rt.registered + '/' + rt.maxRegistrations : '');
    live.kiwoom = fromRows([get('src_domestic_quotes'), kws && { name: '실시간 연결', state: kws.connected ? '정상' : kws.desiredCodes ? '지연' : '대기', text: kws.connected ? '연결됨 · ' + kws.registeredCodes + '/' + kws.maxCodes + '종목' : kws.desiredCodes ? '연결 중' : '지금 요청한 종목 없음' },
      get('kiwoom_news'), get('daily_prices')], kws ? '실시간 ' + kws.registeredCodes + '/' + kws.maxCodes : '');
    live.toss = fromRows([tws && { name: '실시간 연결', state: tws.connected ? '정상' : tws.running ? '지연' : '대기', text: tws.running ? '연결 ' + Number(tws.connected) + '개' : '지금 요청한 종목 없음(201번째부터 사용)' }], tws && tws.connected ? '연결됨' : '');
    var nv = get('naver_news_calls'), calls = nv && /오늘 ([\d,]+회)/.exec(nv.text);
    live.naver = fromRows([nv], calls ? '뉴스 ' + calls[1] : '');
    live.gov = fromRows([get('fundamentals')], '');
    live.world = fromRows([get('future_prices_macro'), get('future_prices_global')], '');
    live.google = d ? { state: '정상', metric: '', rows: [{ name: '관리자 로그인', state: '정상', text: '이 화면이 열린 것으로 확인' }] } : { state: '미확인', rows: [] };

    var orc = sv['9pay'];
    live.hub = fromRows([get('kis_ws')], rt ? '보는 화면 ' + rt.subscribers : '');
    live.api = d ? fromRows([{ name: 'API 응답', state: '정상', text: '서버 기준 ' + U.kst(d.asOf) + ' · 시작 ' + U.kst(d.deploy && d.deploy.processStartedAt) }].concat(serverRows(orc), get('morning_briefing') || []), orc && orc.report ? '메모리 ' + pct(orc.report.memTotal, orc.report.memAvailable) : '응답 중')
      : { state: res.systemError ? '오류' : '미확인', metric: '', rows: [{ name: 'API 응답', state: '오류', text: res.systemError || '' }] };
    live.api.down = !d && !!res.systemError;
    var size = files.reduce(function (n, f) { return n + (f.sizeBytes || 0); }, 0), main = files.filter(function (f) { return /\.db$/.test(f.name); });
    live.db = d ? fromRows([{ name: '원천 DB', state: d.error ? '오류' : '정상', text: d.error || (files.length ? main.length + '개 · ' + U.bytes(size) : '열림') }, get('daily_prices'), get('investor_flow_daily'), get('scan_hits')], files.length ? U.bytes(size) : '') : { state: '미확인', rows: [] };
    var jobs = ((d && d.schedules && d.schedules.jobs) || []).map(function (j) { return { name: j.name, state: j.state, text: '성공 ' + U.kst(j.lastSuccessAt) + (j.nextRunAt ? ' · 다음 ' + U.kst(j.nextRunAt) : '') }; });
    live.jobs = fromRows(jobs, jobs.length ? jobs.filter(function (j) { return cls(j.state) === 'ok'; }).length + '/' + jobs.length + ' 정상' : '');

    var dep = res.deploy;
    live.github = dep && dep.master ? { state: '정상', metric: dep.master.sha.slice(0, 7), rows: [{ name: 'master 최신 커밋', state: '정보', text: dep.master.sha.slice(0, 7) + ' · ' + U.kst(dep.master.date) }, { name: 'Oracle 반영', state: dep.vm, text: (d.deploy && d.deploy.deployedCommitShort || '-') + ' · ' + U.kst(d.deploy && d.deploy.deployRecordedAt) }] } : { state: '미확인', rows: [] };
    live.oracleDeploy = { state: dep ? dep.vm : '미확인', rows: [] };
    live.pages = dep ? { state: dep.pages, metric: '', rows: [{ name: '화면 파일 반영', state: dep.pages, text: dep.pagesAt ? U.kst(dep.pagesAt) : '-' }] } : { state: '미확인', rows: [] };
    [['runner', 'google-gcp'], ['mcp', 'google-mcp']].forEach(function (p) {
      var s = sv[p[1]];
      live[p[0]] = s ? { state: s.state, metric: s.report ? '메모리 ' + pct(s.report.memTotal, s.report.memAvailable) : '', rows: serverRows(s) } : { state: '미확인', rows: [] };
      live[p[0]].down = !!s && s.state === '멈춤';
    });
    Object.keys(NODES).forEach(function (id) { if (!live[id]) live[id] = { state: '확인 안 함', metric: '', rows: [] }; });
    return live;
  }

  function badge(name) { return '<span class="sm-badge sm-s-' + cls(name) + '"' + U.tip(name) + '>' + esc(name) + '</span>'; }
  // 블록의 '상세 보기'가 여는 시스템 상태의 표(js/system-health.js data-sh-sec). 읽는 상태가 없는 블록은 두지 않는다.
  var DETAIL = { kis: 'live', kiwoom: 'live', hub: 'live', naver: 'sources', gov: 'sources', world: 'sources', api: 'servers', runner: 'servers', mcp: 'servers', db: 'storage', jobs: 'jobs', github: 'deploy', pages: 'deploy' };
  function renderNode(root) {
    var box = root.querySelector('[data-sm-node]'), id = state.node;
    if (!id) { box.hidden = true; return; }
    var n = NODES[id], live = state.live[id] || { state: '미확인', rows: [] };
    box.hidden = false;
    box.innerHTML = '<div class="sm-node-head"><h3>' + esc(n.name) + '</h3>' + badge(live.state) + '<div class="sm-node-btns">' + (DETAIL[id] ? '<button type="button" class="sm-btn sm-btn-main" data-detail="' + DETAIL[id] + '">상세 보기</button>' : '') + '<button type="button" class="sm-btn" data-close>닫기</button></div></div>'
      + '<p>' + esc(n.role) + '</p>' + (n.back ? '<p class="sm-muted">' + esc(n.back) + '</p>' : '')
      + (live.rows.length ? '<ul>' + live.rows.map(function (r) { return '<li><b>' + esc(r.name) + '</b><span>' + esc(r.text) + '</span>' + badge(r.state) + '</li>'; }).join('') + '</ul>'
        : '<p class="sm-muted">' + (live.state === '확인 안 함' ? '이 화면에서는 상태를 읽지 않습니다. 연결 구조만 보여 줍니다.' : '상태를 아직 받지 못했습니다.') + '</p>');
  }
  function renderLinks(root) {
    root.querySelector('[data-sm-links]').innerHTML = Object.keys(TYPES).map(function (type) {
      var ids = Object.keys(EDGES).filter(function (id) { return EDGES[id].type === type; });
      return '<div class="sm-t-' + type + '"><h4><i class="sm-key sm-key-type"></i>' + TYPES[type] + '</h4><ul class="sm-links">' + ids.map(function (id, i) {
        var e = EDGES[id], st = (state.live[e.state] || {}).state || '미확인', stop = broken(id);
        return '<li class="' + (stop ? 'is-broken' : '') + (e.both ? ' is-both' : '') + '" style="--sm-delay:' + (-0.37 * i).toFixed(2) + 's"><div class="sm-lane"><b>' + esc(NODES[e.from].name) + '</b><i aria-hidden="true"><em></em></i><b>' + esc(NODES[e.to].name) + '</b></div>'
          + '<small>' + esc(e.how) + ' · ' + esc(e.when) + '</small>' + (cls(st) === 'none' ? '' : badge(st)) + '</li>';
      }).join('') + '</ul></div>';
    }).join('');
  }
  function renderApis(root) {
    root.querySelector('[data-sm-api]').innerHTML = Object.keys(NODES).filter(function (id) { return NODES[id].kind === 'api'; }).map(function (id) {
      var l = state.live[id] || {};
      return '<button type="button" data-pick="' + id + '"><b>' + esc(NODES[id].name) + '</b>' + badge(l.state || '미확인') + '<small>' + esc(l.metric || '') + '</small></button>';
    }).join('');
  }

  function apply(root, res) {
    state.live = buildLive(res);
    draw(root); renderNode(root); renderLinks(root); renderApis(root);
    var c = { ok: 0, warn: 0, bad: 0, info: 0, unknown: 0, none: 0 };
    Object.keys(NODES).forEach(function (id) { var k = cls(state.live[id].state); c[k]++; });
    root.querySelector('[data-sm-sum]').innerHTML = [['ok', '정상'], ['warn', '지연·주의'], ['bad', '멈춤·오류'], ['info', '대기']].concat(c.unknown ? [['unknown', '미확인']] : []).map(function (x) { return '<span><svg class="sm-mark" viewBox="0 0 16 16" aria-hidden="true">' + mark(x[0], 8, 8, x[0] === 'warn' || x[0] === 'bad' ? 5 : 6) + '</svg>' + x[1] + ' <b>' + c[x[0]] + '</b></span>'; }).join('')
      + '<span title="연결 구조만 보여 주는 곳입니다. 고장이라는 뜻이 아닙니다.">불 없음 = 점검하지 않는 곳 <b>' + c.none + '</b></span>';
  }
  function shell(root) {
    root.innerHTML = '<section class="sm-card"><div class="sm-bar"><div class="sm-flows" role="group" aria-label="흐름 선택">' + FLOWS.map(function (f) { return '<button type="button" class="ui-btn-tab" data-flow="' + f.id + '">' + f.name + '</button>'; }).join('') + '</div>'
      + '<div class="sm-zoom" role="group" aria-label="구성도 크기"><button type="button" class="sm-btn" data-zoom="out" aria-label="축소">−</button><output data-sm-zoom-label>100%</output><button type="button" class="sm-btn" data-zoom="in" aria-label="확대">+</button><button type="button" class="sm-btn" data-zoom="reset">원래 크기</button></div></div>'
      + '<div class="sm-step" data-sm-step></div>'
      + '<div class="sm-stage" data-sm-stage></div>'
      + '<div class="sm-legend"><div>' + Object.keys(TYPES).map(function (k) { return '<span><i class="sm-key sm-key-type sm-t-' + k + '"></i>' + TYPES[k] + '</span>'; }).join('') + '</div><div data-sm-sum></div></div></section>'
      + '<section class="sm-card sm-node-card" data-sm-node hidden></section>'
      + '<section class="sm-card"><h3>외부 API</h3><div class="sm-apis" data-sm-api></div></section>'
      + '<section class="sm-card"><h3>통신 현황</h3><p class="sm-muted">어디서 어디로, 어떤 방식으로, 언제 오가는지입니다. 멈춘 곳은 선이 끊기고 점이 서 있습니다.</p><div class="sm-link-groups" data-sm-links></div></section>';
  }
  function pick(root, id, scroll) {
    state.node = state.node === id && !scroll ? null : id;
    root.querySelectorAll('.sm-node').forEach(function (g) { g.classList.toggle('is-picked', g.getAttribute('data-node') === state.node); });
    renderNode(root);
    var box = root.querySelector('[data-sm-node]');
    if (state.node && box.scrollIntoView) box.scrollIntoView({ block: 'nearest', behavior: reduced() ? 'auto' : 'smooth' });
  }
  function wire(root) {
    root.addEventListener('click', function (event) {
      var node = event.target.closest('[data-node]'), b = event.target.closest('button');
      if (node) { pick(root, node.getAttribute('data-node')); return; }
      if (!b) return;
      if (b.hasAttribute('data-flow')) { state.flow = b.getAttribute('data-flow'); play(root, false); go(root, 0); }
      else if (b.hasAttribute('data-step')) { play(root, false); go(root, Number(b.getAttribute('data-step'))); }
      else if (b.hasAttribute('data-next')) { play(root, false); go(root, state.step + 1); root.querySelector('[data-next]').focus({ preventScroll: true }); }
      else if (b.hasAttribute('data-prev')) { play(root, false); go(root, state.step - 1); }
      else if (b.hasAttribute('data-play')) { play(root, !state.playing); renderFlow(root); }
      else if (b.hasAttribute('data-zoom')) {
        var kind = b.getAttribute('data-zoom');
        zoomTo(root, kind === 'reset' ? 1 : state.zoom + (kind === 'in' ? ZOOM_STEP : -ZOOM_STEP));
      }
      else if (b.hasAttribute('data-pick')) pick(root, b.getAttribute('data-pick'), true);
      else if (b.hasAttribute('data-close')) pick(root, state.node);
      else if (b.hasAttribute('data-detail')) { if (state.onDetail) state.onDetail(b.getAttribute('data-detail')); }
    });
    root.addEventListener('keydown', function (event) {
      var node = event.target.closest && event.target.closest('[data-node]');
      if (node && (event.key === 'Enter' || event.key === ' ')) { event.preventDefault(); pick(root, node.getAttribute('data-node')); }
    });
    global.addEventListener('resize', function () {
      if (!state.shown) return;
      var now = root.querySelector('[data-sm-stage]').clientWidth < 760;
      if (!state.layout) return;
      if (now !== (state.layout === TALL)) draw(root); else sizeStage(root);
    });
  }
  function init(root, opts) {
    state.root = root; state.onDetail = opts && opts.onDetail;
    shell(root); wire(root); wireZoom(root); renderFlow(root);
  }
  // 다른 탭을 보는 동안에는 그리지 않고, 돌아올 때 최신 값으로 한 번 그린다.
  function visible(on) {
    state.shown = on;
    if (!on && state.playing) { play(state.root, false); renderFlow(state.root); }
    if (on && state.res) apply(state.root, state.res);
  }
  function update(res) { state.res = res; if (state.shown) apply(state.root, res); }

  global.SystemMap = { init: init, visible: visible, update: update, _model: { NODES: NODES, EDGES: EDGES, FLOWS: FLOWS, WIDE: WIDE, TALL: TALL, DETAIL: DETAIL, buildLive: buildLive, broken: broken, clampZoom: clampZoom } };
  if (global.SystemHealth && global.SystemHealth.attachMap) global.SystemHealth.attachMap(global.SystemMap);
})(window);
