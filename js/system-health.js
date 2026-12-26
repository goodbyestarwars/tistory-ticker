/**
 * 관리자 시스템 상태(2026-11-28 사용자 요청): /page/auto-trader?view=system-health
 * - 원천 데이터 동기화: VM /health/system 의 저장소별 갱신 방식·마지막 동기화·기대 기준일 판정
 * - 배포 동기화: GitHub master 최신 커밋 vs VM 배포 커밋 vs Pages 반영 시각, 정적 데이터 파일 마지막 변경
 * - 예약 작업: 기존 /health/schedules 스냅샷(같은 응답에 포함)
 * - 서버 가비지: /health/system/garbage 점검, 안전 정리(/health/system/cleanup, 관리자·Origin 검증)
 * 읽기 전용 화면이며 주문·자동매매 설정을 바꾸지 않는다. DB 행은 지우지 않는다.
 */
(function (global) {
  'use strict';

  var VM = (global.NineAPI && global.NineAPI.vmUrl) || 'https://goodbyestar.cloud';
  var GH = 'https://api.github.com/repos/goodbyestarwars/tistory-ticker';
  var PAGES = ((typeof NineAsset !== 'undefined' && NineAsset.base) || 'https://goodbyestarwars.github.io/tistory-ticker/');
  // Pages 정적 데이터(GitHub Actions 생성). 내용이 바뀔 때만 커밋되므로 "마지막 변경"은 실패가 아닐 수 있다.
  var STATIC_FILES = [
    { path: 'data/krx_map.js', name: '상장 종목 사전', cadence: '매일 08:25·16:25 (변경 시에만 커밋)', screens: '검색·관심종목' },
    { path: 'data/briefing-index.js', name: '시장 이야기 검색 색인', cadence: '매일 03:35·12:05·19:05·23:05', screens: '시장 이야기 기록실' },
    { path: 'data/official-economic-calendar.js', name: '공식 경제 일정', cadence: '하루 8회', screens: '캘린더' },
    { path: 'dcf-data/index.js', name: 'DCF 공시 원본', cadence: '매시 :17·:47 (30일 경과분 갱신)', screens: 'DCF' },
    { path: 'data/chart-history/global.js', name: '5년 시장지표 이력', cadence: '매주 토요일 09:15', screens: '시장지표 장기 차트' },
    { path: 'data/company-profiles.js', name: '회사 사업 소개', cadence: '수동 생성', screens: '대동여지도·종목정보' }
  ];
  var GH_CACHE_KEY = 'nine_syshealth_gh_v1';
  var GH_CACHE_MS = 10 * 60 * 1000; // GitHub 비인증 API는 시간당 60회라 10분 저장해 쓴다
  var STATE_CLASS = { '정상': 'ok', '정보': 'info', '장외': 'info', '장 마감': 'info', '휴장': 'info', '대기': 'info', '지연': 'warn', '주의': 'warn',
    '미확정': 'warn', '멈춤': 'bad', '오류': 'bad', '미확인': 'unknown', '의도적 비활성화': 'info' };

  function esc(v) { return global.NineUI && global.NineUI.escapeHtml ? global.NineUI.escapeHtml(v == null ? '' : String(v)) : String(v == null ? '' : v).replace(/[&<>"']/g, function (c) { return '&#' + c.charCodeAt(0) + ';'; }); }
  // 2026-11-29 상태 이름에 마우스를 올리면 뜻을 보여 준다(title).
  var TIPS = { '정상': '정해진 시간 안에 최신 상태로 갱신되고 있습니다.', '지연': '갱신이 평소보다 늦습니다. 곧 따라잡을 수 있어 지켜보면 됩니다.',
    '멈춤': '갱신이 오래 멈췄습니다. 원인을 확인해야 합니다.', '오류': '실행 중 오류가 났습니다. 로그 확인이 필요합니다.',
    '미확인': '상태를 읽어 오지 못했거나 판정할 자료가 아직 없습니다(고장이라는 뜻은 아닙니다).',
    '장 마감': '지금은 장 시간이 아니라 갱신이 멈춰 있는 것이 정상입니다.', '장외': '지금은 장 시간이 아니라 갱신이 멈춰 있는 것이 정상입니다.',
    '정보': '문제가 아닌 참고용 표시입니다(판정 대상이 아니거나 일부러 꺼 둔 항목).', '휴장': '휴장일이라 갱신하지 않는 것이 정상입니다.',
    '대기': '다음 갱신을 기다리는 중입니다.', '주의': '오류는 아니지만 확인이 필요한 상태입니다.', '미확정': '결과가 아직 확정되지 않았습니다.',
    '의도적 비활성화': '일부러 꺼 둔 기능입니다.' };
  function tip(state) { return TIPS[state] ? ' title="' + esc(TIPS[state]) + '"' : ''; }
  function badge(state) { return '<span class="sh-badge sh-' + (STATE_CLASS[state] || 'unknown') + '"' + tip(state) + '>' + esc(state || '미확인') + '</span>'; }
  function kst(iso) {
    if (!iso) return '-';
    var d = new Date(iso);
    if (isNaN(d)) return esc(iso);
    return d.toLocaleString('ko-KR', { timeZone: 'Asia/Seoul', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false });
  }
  function age(sec) {
    if (sec == null || !isFinite(sec)) return '';
    sec = Math.max(0, Math.round(sec));
    if (sec < 90) return sec + '초 전';
    if (sec < 5400) return Math.round(sec / 60) + '분 전';
    if (sec < 172800) return Math.round(sec / 3600) + '시간 전';
    return Math.round(sec / 86400) + '일 전';
  }
  function bytes(n) {
    if (n == null) return '-';
    var u = ['B', 'KB', 'MB', 'GB', 'TB'], i = 0;
    while (n >= 1024 && i < u.length - 1) { n /= 1024; i++; }
    return (i ? n.toFixed(1) : n) + u[i];
  }
  function vm(path, opts) {
    var fetchOptions = { credentials: 'include', cache: 'no-store' };
    if (opts && opts.post) { fetchOptions.method = 'POST'; fetchOptions.headers = { 'Content-Type': 'application/json' }; fetchOptions.body = '{}'; }
    return global.NineAPI.data(VM + path, { private: true, timeoutMs: (opts && opts.timeoutMs) || 20000, fetchOptions: fetchOptions });
  }

  // 2026-12-26 구성도와 통합: 탭 3개(구성도·상세 표·저장소 정리). 조회는 이 파일 한 곳에서만 하고 구성도(js/system-map.js)는 받은 값을 그린다.
  var TABS = [{ id: 'map', name: '구성도' }, { id: 'detail', name: '상세 표' }, { id: 'clean', name: '저장소·정리' }];
  var REFRESH_MS = 60 * 1000;
  var page = { root: null, tab: 'map', map: null, res: {}, seq: 0 };

  function card(id, title, note, slot) {
    return '<section class="sh-card" data-sh-sec="' + id + '"><h3 tabindex="-1">' + title + '</h3>' + (note ? '<p class="sh-note">' + note + '</p>' : '') + '<div data-sh-' + slot + '>불러오는 중…</div></section>';
  }
  function shell(root) {
    var panels = {
      map: '<div id="system-map"><p class="sh-empty">구성도를 불러오는 중…</p></div>',
      detail: '<div class="sh-summary" data-sh-summary></div>'
        + card('servers', '서버 3대', 'Oracle·Google 자동매매·Google MCP의 디스크, 메모리, 실패한 서비스입니다. 1시간마다 보고받습니다.', 'servers')
        + card('deploy', '배포 동기화', 'GitHub master 최신 커밋이 VM 백엔드와 Pages 화면에 반영됐는지 봅니다.', 'deploy')
        + card('sources', '원천 데이터 동기화', '화면이 읽는 서버 저장소의 갱신 방식과 마지막 기준일·시각입니다. 일배치는 기대 기준일(거래일 달력)과 비교하고, 장중 수집은 장중에만 경과 시간으로 판정합니다.', 'sources')
        + card('static', '정적 데이터 파일 (GitHub Pages)', 'GitHub Actions가 만드는 파일의 마지막 변경 커밋입니다. 내용이 바뀔 때만 커밋되므로 오래돼도 실패가 아닐 수 있습니다.', 'static')
        + card('jobs', '예약 작업', '', 'jobs')
        + card('live', '실시간 연결 · 캐시 파일', '', 'live'),
      clean: card('storage', 'Oracle 저장 공간', '', 'storage')
        + '<section class="sh-card" data-sh-sec="garbage"><div class="sh-card-head"><h3 tabindex="-1">서버 가비지</h3><div class="sh-actions">'
        + '<button type="button" class="sh-btn" data-sh-scan>다시 점검</button>'
        + '<button type="button" class="sh-btn sh-btn-danger" data-sh-clean>안전 정리</button></div></div>'
        + '<div class="sh-confirm" data-sh-confirm hidden><span>임시 파일과 끝난 작업의 진행 파일만 지웁니다. DB 행은 지우지 않습니다. 진행할까요?</span>'
        + '<button type="button" class="sh-btn sh-btn-danger" data-sh-yes>예, 정리</button><button type="button" class="sh-btn" data-sh-no>아니오</button></div>'
        + '<div class="sh-result" data-sh-clean-result role="status"></div>'
        + '<div data-sh-garbage>불러오는 중…</div></section>'
        + card('files', '서버별 불필요 파일 · 큰 폴더', '크기만 보여 줍니다. 여기서는 지우지 않습니다.', 'files')
    };
    root.innerHTML = '<div class="sh-head"><div class="sh-tabs" role="tablist" aria-label="시스템 상태 보기">'
      + TABS.map(function (t) { return '<button type="button" class="ui-btn-tab" role="tab" id="sh-tab-' + t.id + '" aria-controls="sh-panel-' + t.id + '" data-sh-tab="' + t.id + '">' + t.name + '</button>'; }).join('')
      + '</div><div class="sh-actions"><span class="sh-asof" data-sh-asof role="status">확인 중</span><button type="button" class="sh-btn" data-sh-refresh>새로고침</button></div></div>'
      + TABS.map(function (t) { return '<div class="sh-panel" role="tabpanel" id="sh-panel-' + t.id + '" aria-labelledby="sh-tab-' + t.id + '" data-sh-panel="' + t.id + '" hidden>' + panels[t.id] + '</div>'; }).join('');
  }
  // 1분마다 새로 읽어도 내용이 같으면 그대로 두고, 바뀌면 표의 가로 스크롤 위치를 지킨다.
  function fill(root, slot, html) {
    var box = root.querySelector('[data-sh-' + slot + ']');
    if (box._html === html) return;
    var left = Array.prototype.map.call(box.querySelectorAll('.sh-table-wrap'), function (w) { return w.scrollLeft; });
    box.innerHTML = html; box._html = html;
    box.querySelectorAll('.sh-table-wrap').forEach(function (w, i) { if (left[i]) w.scrollLeft = left[i]; });
  }

  // 주소: 구성도 view=system-map, 상세 표 view=system-health, 저장소·정리 view=system-health&tab=clean. 새로고침해도 보던 탭이 열린다.
  function tabFromUrl() {
    var q = global.NineRoute && global.NineRoute.query ? global.NineRoute.query() : new URLSearchParams(global.location.search);
    return q.get('tab') === 'clean' ? 'clean' : q.get('view') === 'system-health' ? 'detail' : 'map';
  }
  function showTab(root, id, keepUrl) {
    page.tab = id;
    root.querySelectorAll('[data-sh-tab]').forEach(function (b) {
      var on = b.getAttribute('data-sh-tab') === id;
      b.classList.toggle('active', on); b.setAttribute('aria-selected', on ? 'true' : 'false'); b.tabIndex = on ? 0 : -1;
    });
    root.querySelectorAll('[data-sh-panel]').forEach(function (p) { p.hidden = p.getAttribute('data-sh-panel') !== id; });
    if (!keepUrl && global.NineRoute && global.NineRoute.writeQuery) {
      var q = global.NineRoute.query();
      q.set('view', id === 'map' ? 'system-map' : 'system-health');
      if (id === 'clean') q.set('tab', 'clean'); else q.delete('tab');
      try { global.NineRoute.writeQuery(q); } catch (e) { /* 미리보기 등 주소를 못 바꾸는 곳 */ }
    } else if (!keepUrl) {
      var url = new URL(global.location.href);
      url.searchParams.set('view', id === 'map' ? 'system-map' : 'system-health');
      if (id === 'clean') url.searchParams.set('tab', 'clean'); else url.searchParams.delete('tab');
      try { global.history.replaceState(global.history.state, '', url); } catch (e) { /* 미리보기 등 주소를 못 바꾸는 곳 */ }
    }
    if (page.map) page.map.visible(id === 'map');
  }
  function openSection(root, id) {
    var sec = root.querySelector('[data-sh-sec="' + id + '"]');
    if (!sec) return;
    showTab(root, sec.closest('[data-sh-panel]').getAttribute('data-sh-panel'));
    sec.scrollIntoView({ block: 'start' });
    sec.querySelector('h3').focus({ preventScroll: true });
  }
  function toMap(values) {
    Object.keys(values).forEach(function (k) { page.res[k] = values[k]; });
    if (page.map) page.map.update(page.res);
  }
  function attachMap(map) {
    if (!page.root) return;
    page.map = map;
    map.init(page.root.querySelector('#system-map'), { onDetail: function (id) { openSection(page.root, id); } });
    map.visible(page.tab === 'map'); map.update(page.res);
  }

  function table(head, rows) {
    if (!rows.length) return '<p class="sh-empty">표시할 항목이 없습니다.</p>';
    return '<div class="sh-table-wrap"><table class="sh-table"><thead><tr>' + head.map(function (h) { return '<th>' + esc(h) + '</th>'; }).join('')
      + '</tr></thead><tbody>' + rows.join('') + '</tbody></table></div>';
  }

  function renderSummary(root, data) {
    var counts = {};
    (data.sources || []).concat(data.realtime || []).forEach(function (r) { counts[r.state] = (counts[r.state] || 0) + 1; });
    ((data.schedules && data.schedules.jobs) || []).forEach(function (j) { counts[j.state] = (counts[j.state] || 0) + 1; });
    var order = ['정상', '대기', '지연', '주의', '멈춤', '오류', '미확인', '장 마감', '장외', '정보', '의도적 비활성화'];
    root.querySelector('[data-sh-summary]').innerHTML = order.filter(function (k) { return counts[k]; })
      .map(function (k) { return '<span class="sh-chip sh-' + (STATE_CLASS[k] || 'unknown') + '"' + tip(k) + '><b>' + counts[k] + '</b> ' + esc(k) + '</span>'; }).join('')
      + '<span class="sh-chip sh-info" title="국내 주식시장이 지금 열려 있는지 여부입니다.">' + (data.krMarketActive ? '국내 장중' : '국내 장 마감') + '</span>';
  }

  function renderSources(root, data) {
    var rows = (data.sources || []).map(function (r) {
      var when = r.dataDate ? '기준일 ' + esc(r.dataDate) + (r.expectedDate ? '<small>기대 ' + esc(r.expectedDate) + '</small>' : '')
        : r.lastAt ? kst(r.lastAt) + '<small>' + age(r.ageSec) + '</small>' : '-';
      return '<tr><td><b>' + esc(r.name) + '</b>' + (r.note ? '<small>' + esc(r.note) + '</small>' : '') + '</td><td>' + esc(r.kind)
        + '<small>' + esc(r.cadence || '') + '</small></td><td>' + when + '</td><td>' + badge(r.state) + '</td><td class="sh-screens">' + esc(r.screens || '') + '</td></tr>';
    });
    fill(root, 'sources', data.error ? '<p class="sh-error">' + esc(data.error) + '</p>'
      : table(['원천', '갱신 방식', '마지막 동기화', '판정', '쓰는 화면'], rows));
  }

  function renderJobs(root, data) {
    var jobs = (data.schedules && data.schedules.jobs) || [];
    var rows = jobs.map(function (j) {
      var c = j.contract || {};
      var progress = j.progress ? '<small>' + esc(j.progress.phase || '') + ' ' + j.progress.processed + '/' + j.progress.total + '</small>' : '';
      return '<tr><td><b>' + esc(j.name) + '</b><small>' + esc(j.id) + '</small></td><td>' + esc(c.cadenceKST || '-') + '</td><td>' + kst(j.lastSuccessAt)
        // 2026-12-01: 실제 실행 시간과 직렬 잠금 대기를 나눠 보인다(예전 'N분 소요'는 대기를 포함했다).
        + (j.runSec != null ? '<small>실행 ' + (j.runSec < 90 ? j.runSec + '초' : Math.round(j.runSec / 60) + '분')
            + (j.waitSec ? ' · 대기 ' + Math.round(j.waitSec / 60) + '분' : '') + '</small>'
          : j.elapsedSec != null ? '<small>' + Math.round(j.elapsedSec / 60) + '분 소요(대기 포함)</small>' : '') + '</td><td>' + kst(j.nextRunAt) + '</td><td>' + badge(j.state) + progress + '</td></tr>';
    });
    var internal = (data.schedules && data.schedules.internalJobs) || [];
    fill(root, 'jobs', table(['작업', '주기(KST)', '마지막 성공', '다음 실행', '상태'], rows)
      + (internal.length ? '<p class="sh-note">서버 내부 작업: ' + internal.map(function (j) { return esc(j.name || j.id) + ' ' + badge(j.state) + ' 마지막 성공 ' + kst(j.lastSuccessAt); }).join(' · ') + '</p>' : ''));
  }

  function renderLive(root, data) {
    var rows = (data.realtime || []).map(function (r) {
      return '<tr><td><b>' + esc(r.name) + '</b><small>' + esc(r.note || '') + '</small></td><td>' + esc(r.kind) + '</td><td>' + kst(r.lastAt) + '<small>' + age(r.ageSec) + '</small></td><td>' + badge(r.state) + '</td><td class="sh-screens">' + esc(r.screens || '') + '</td></tr>';
    }).concat((data.caches || []).map(function (r) {
      return '<tr><td><b>' + esc(r.name) + '</b><small>' + esc(r.id) + (r.sizeBytes != null ? ' · ' + bytes(r.sizeBytes) : '') + '</small></td><td>' + esc(r.kind) + '</td><td>' + kst(r.lastAt) + '<small>' + age(r.ageSec) + '</small></td><td>' + badge(r.state) + '</td><td class="sh-screens">' + esc(r.screens || '') + '</td></tr>';
    }));
    fill(root, 'live', table(['항목', '방식', '마지막 갱신', '판정', '쓰는 화면'], rows));
  }

  function readGhCache() {
    try { var c = JSON.parse(global.sessionStorage.getItem(GH_CACHE_KEY) || 'null'); return c && Date.now() - c.at < GH_CACHE_MS ? c : null; } catch (e) { return null; }
  }
  function gh(path) {
    return global.fetch(GH + path, { cache: 'no-store' }).then(function (r) { if (!r.ok) throw new Error('GitHub ' + r.status); return r.json(); });
  }
  function loadGithub(force, vmSha) {
    var cached = !force && readGhCache();
    if (cached && cached.vmSha === (vmSha || '')) return Promise.resolve(cached);
    // 백엔드(scripts/cloud-vm)를 마지막으로 바꾼 커밋과 VM 배포 커밋의 시각을 함께 받아, 화면만 바뀐 커밋을 VM 지연으로 보지 않는다.
    var backend = gh('/commits?per_page=1&path=scripts/cloud-vm').then(function (c) { return c && c[0] ? { sha: c[0].sha, date: c[0].commit.committer.date } : null; }).catch(function () { return null; });
    var deployed = vmSha ? gh('/commits/' + encodeURIComponent(vmSha)).then(function (c) { return { sha: c.sha, date: c.commit && c.commit.committer && c.commit.committer.date }; }).catch(function () { return null; }) : Promise.resolve(null);
    var jobs = [gh('/commits/master')].concat(STATIC_FILES.map(function (f) { return gh('/commits?per_page=1&path=' + encodeURIComponent(f.path)).catch(function () { return null; }); }));
    var pages = global.fetch(PAGES + 'js/system-health.js', { method: 'HEAD', cache: 'no-store' }).then(function (r) { return r.headers.get('last-modified'); }).catch(function () { return null; });
    return Promise.all([Promise.all(jobs), pages, backend, deployed]).then(function (res) {
      var master = res[0][0];
      var out = { at: Date.now(), vmSha: vmSha || '', backend: res[2], deployed: res[3], master: { sha: master.sha, date: master.commit && master.commit.committer && master.commit.committer.date },
        files: res[0].slice(1).map(function (c) { return c && c[0] ? { sha: c[0].sha, date: c[0].commit.committer.date } : null; }), pagesModified: res[1] };
      try { global.sessionStorage.setItem(GH_CACHE_KEY, JSON.stringify(out)); } catch (e) { /* 저장 불가여도 화면은 그린다 */ }
      return out;
    });
  }

  // 배포 판정. 시스템 상태 표와 구성도(js/system-map.js)가 같이 쓴다.
  function deployStates(data, ghData) {
    var d = data.deploy || {};
    var master = ghData && ghData.master;
    var vmSha = d.deployedCommit || '';
    var backend = ghData && ghData.backend, deployed = ghData && ghData.deployed;
    var vmState = !master || !vmSha ? '미확인' : vmSha === master.sha || (backend && backend.sha === vmSha) ? '정상'
      : backend && deployed && deployed.date && new Date(deployed.date) >= new Date(backend.date) ? '정상' : !backend || !deployed ? '미확인' : '지연';
    var pagesAt = ghData && ghData.pagesModified ? new Date(ghData.pagesModified) : null;
    var masterAt = master && master.date ? new Date(master.date) : null;
    var pagesState = !pagesAt || !masterAt || isNaN(pagesAt) ? '미확인' : pagesAt >= masterAt ? '정상' : (Date.now() - masterAt > 20 * 60000 ? '지연' : '대기');
    return { master: master, backend: backend, vm: vmState, pages: pagesState, pagesAt: pagesAt && !isNaN(pagesAt) ? pagesAt.toISOString() : null };
  }

  function renderDeploy(root, data, ghData, ghError) {
    var d = data.deploy || {}, judged = deployStates(data, ghData), vmSha = d.deployedCommit || '';
    var master = judged.master, backend = judged.backend, vmState = judged.vm, pagesState = judged.pages;
    var rows = [
      '<tr><td><b>GitHub master</b><small>원본</small></td><td>' + (master ? '<code>' + esc(master.sha.slice(0, 7)) + '</code>' : '-') + '</td><td>' + (master ? kst(master.date) : '-') + '</td><td>' + (ghError ? badge('미확인') + '<small>' + esc(ghError) + '</small>' : badge(master ? '정보' : '미확인')) + '</td></tr>',
      '<tr><td><b>VM 백엔드</b><small>scripts/cloud-vm · 5분마다 배포 점검</small></td><td>' + (vmSha ? '<code>' + esc(vmSha.slice(0, 7)) + '</code>' : '-') + '</td><td>' + kst(d.deployRecordedAt) + '<small>프로세스 시작 ' + kst(d.processStartedAt) + '</small></td><td>' + badge(vmState)
        + (backend ? '<small>마지막 백엔드 변경 ' + esc(backend.sha.slice(0, 7)) + ' · ' + kst(backend.date) + '</small>' : '')
        + (vmState === '지연' ? '<small>백엔드 변경이 아직 VM에 반영되지 않음(배포 점검 5분 주기·장중 재시작 보류일 수 있음)</small>' : '') + '</td></tr>',
      '<tr><td><b>Pages 화면</b><small>js·css·data · 보통 10분 안</small></td><td>-</td><td>' + (judged.pagesAt ? kst(judged.pagesAt) : '-') + '</td><td>' + badge(pagesState) + '</td></tr>'
    ];
    fill(root, 'deploy', table(['대상', '커밋', '반영 시각', '판정'], rows));
    var fileRows = STATIC_FILES.map(function (f, i) {
      var c = ghData && ghData.files ? ghData.files[i] : null;
      var sec = c && c.date ? (Date.now() - new Date(c.date)) / 1000 : null;
      return '<tr><td><b>' + esc(f.name) + '</b><small>' + esc(f.path) + '</small></td><td>' + esc(f.cadence) + '</td><td>' + (c ? kst(c.date) + '<small>' + age(sec) + '</small>' : '-') + '</td><td>' + badge(c ? '정보' : '미확인') + '</td><td class="sh-screens">' + esc(f.screens) + '</td></tr>';
    });
    fill(root, 'static', table(['파일', '생성 주기', '마지막 변경', '판정', '쓰는 화면'], fileRows));
  }

  function renderGarbage(root, g) {
    var rows = (g.findings || []).map(function (f) {
      var detail = f.count == null ? '확인 불가' : f.count + '건' + (f.bytes ? ' · ' + bytes(f.bytes) : '');
      return '<tr><td><b>' + esc(f.name) + '</b>' + (f.sample && f.sample.length ? '<small>' + esc(f.sample.join(', ')) + '</small>' : '') + '</td><td>' + detail + '</td><td>' + badge(f.state) + '</td><td>' + (f.cleanable ? '정리 버튼 대상' : '<small>표시만(원천 재수집으로 수정)</small>') + '</td></tr>';
    });
    var st = g.storage || {};
    var disk = st.disk ? '디스크 사용 ' + st.disk.usedPct + '% · 남은 공간 ' + bytes(st.disk.freeBytes) : '';
    fill(root, 'garbage', table(['점검 항목', '결과', '판정', '처리'], rows) + '<p class="sh-note">' + esc(g.policy || '') + ' · 점검 시각 ' + kst(g.asOf) + '</p>');
    var files = (st.dbFiles || []).filter(function (f) { return /\.db$/.test(f.name); }).sort(function (a, b) { return b.sizeBytes - a.sizeBytes; }), max = files.length ? files[0].sizeBytes || 1 : 1;
    var side = (st.dbFiles || []).filter(function (f) { return !/\.db$/.test(f.name); }).reduce(function (n, f) { return n + (f.sizeBytes || 0); }, 0);
    fill(root, 'storage', '<p class="sh-note">' + esc(disk) + '</p>' + (files.length ? '<ul class="sh-files">' + files.map(function (f) {
      return '<li><span>' + esc(DB_NAMES[f.name] || f.name) + (DB_NAMES[f.name] ? '<small>' + esc(f.name) + '</small>' : '') + '</span><i><em style="width:' + Math.max(1, 100 * f.sizeBytes / max).toFixed(1) + '%"></em></i><b>' + bytes(f.sizeBytes) + '</b></li>';
    }).join('') + '</ul>' : '<p class="sh-empty">DB 크기를 받지 못했습니다.</p>') + (side ? '<p class="sh-note">DB 보조 파일(WAL 등) ' + bytes(side) + '</p>' : ''));
  }
  var DB_NAMES = { 'ohlc_snapshot.db': '일봉·수급·검색 결과', 'ohlc_chart_un.db': '긴 차트 일봉', 'minute_bars.db': '분봉 보관', 'news_momentum.db': '뉴스 모멘텀', 'domestic_news.db': '국내 뉴스·공시',
    'us_news_cache.db': '미국 뉴스', 'us_analysis_cache.db': '미국 종목 분석', 'kiwoom_news.db': '키움 뉴스', 'press_rss.db': '보도자료', 'fx_koreaexim.db': '고시환율', 'binance_quotes.db': '바이낸스 시세',
    'news_keyword_history.db': '뉴스 키워드', 'gap_shadow.db': '갭상승 기록', 'volume_surge_history.db': '거래량 신호', 'hour_validation.db': '1시간 방향 검증', 'naver_usage.db': '네이버 호출 수', 'alpaca_nvda_options.db': '미국 옵션 관측', 'support_breakout_shadow.db': '지지 돌파 기록' };

  function renderServers(root, data) {
    var list = data.servers || [];
    var pct = function (total, free) { return total && free != null ? Math.round(100 * (total - free) / total) + '%' : '-'; };
    var rows = list.map(function (s) {
      var r = s.report || {};
      return '<tr><td><b>' + esc(s.name) + '</b><small>' + esc(s.id) + '</small></td><td>' + pct(r.diskTotal, r.diskFree) + '<small>남은 ' + bytes(r.diskFree) + '</small></td>'
        + '<td>' + pct(r.memTotal, r.memAvailable) + '<small>가용 ' + bytes(r.memAvailable) + '</small></td><td>' + (r.at ? kst(new Date(r.at * 1000).toISOString()) : '-') + '</td>'
        + '<td>' + badge(s.state) + (s.notes || []).map(function (n) { return '<small>' + esc(n) + '</small>'; }).join('') + '</td></tr>';
    });
    var files = [];
    list.forEach(function (s) {
      var r = s.report || {};
      (r.cleanup || []).forEach(function (c) {
        if (c.bytes) files.push('<tr><td>' + esc(s.id) + '</td><td>' + esc(c.name) + '</td><td>' + c.count + '개</td><td>' + bytes(c.bytes) + '</td></tr>');
      });
      (r.folders || []).slice(0, 6).forEach(function (f) {
        files.push('<tr><td>' + esc(s.id) + '</td><td>' + esc(f.path) + '</td><td>폴더' + (f.partial ? '<small>일부는 읽기 권한 없음</small>' : '') + '</td><td>' + bytes(f.bytes) + '</td></tr>');
      });
    });
    fill(root, 'servers', table(['서버', '디스크 사용', '메모리 사용', '점검 시각', '판정'], rows));
    fill(root, 'files', table(['서버', '항목', '건수', '크기'], files));
  }

  function failed(what, e) { return '<p class="sh-error">' + what + '을 불러오지 못했습니다. (' + esc(e && e.message || '') + ')</p>'; }
  function loadServers(root) {
    return vm('/health/system/servers', { timeoutMs: 90000 }).then(function (d) { renderServers(root, d); toMap({ servers: d }); })
      .catch(function (e) { fill(root, 'servers', failed('서버 현황', e)); fill(root, 'files', failed('서버 현황', e)); toMap({ servers: null }); });
  }

  // 1분마다 다시 읽는 것은 여기(상태·실시간)뿐이다. 서버 3대·저장소는 처음 열 때와 새로고침 때만 읽는다.
  function load(root, force) {
    var seq = ++page.seq, asof = root.querySelector('[data-sh-asof]'), first = !page.res.system;
    var mine = function () { return seq === page.seq && root.isConnected; };
    if (first || force) asof.textContent = '확인 중…';
    var realtime = vm('/health/realtime', { timeoutMs: 15000 }).catch(function () { return null; });
    return vm('/health/system').then(function (data) {
      if (!mine()) return null;
      asof.textContent = '서버 기준 ' + kst(data.asOf);
      renderSummary(root, data); renderSources(root, data); renderJobs(root, data); renderLive(root, data);
      if (first) toMap({ system: data, systemError: '' });
      return loadGithub(force, (data.deploy || {}).deployedCommit).then(function (g) { return { g: g }; }, function (e) { return { e: e }; }).then(function (gh) {
        return realtime.then(function (rt) {
          if (!mine()) return;
          renderDeploy(root, data, gh.g || null, gh.e ? gh.e.message : null);
          toMap({ system: data, systemError: '', realtime: rt, deploy: gh.g ? deployStates(data, gh.g) : null });
        });
      });
    }).catch(function (e) {
      if (!mine()) return;
      var msg = e && e.status === 403 ? '관리자 Google 로그인이 필요합니다.' : '서버 상태를 불러오지 못했습니다. (' + esc(e && e.message || '') + ')';
      asof.textContent = '불러오기 실패';
      root.querySelector('[data-sh-summary]').innerHTML = '';
      ['sources', 'jobs', 'live', 'deploy', 'static'].forEach(function (s) { fill(root, s, '<p class="sh-error">' + msg + '</p>'); });
      toMap({ system: null, systemError: msg, realtime: null, deploy: null });
    });
  }

  function loadGarbage(root, force) {
    fill(root, 'garbage', '<p class="sh-empty">' + (force ? '다시 점검하는 중… (전체 테이블을 읽어 수 초 걸릴 수 있습니다)' : '불러오는 중…') + '</p>');
    return vm('/health/system/garbage' + (force ? '?force=1' : ''), { timeoutMs: 60000 }).then(function (g) { renderGarbage(root, g); toMap({ garbage: g }); })
      .catch(function (e) { fill(root, 'garbage', failed('가비지 점검', e)); fill(root, 'storage', failed('저장 공간', e)); toMap({ garbage: null }); });
  }

  function wire(root) {
    root.addEventListener('click', function (event) {
      var t = event.target.closest('button');
      if (!t || !root.contains(t)) return;
      var confirm = root.querySelector('[data-sh-confirm]');
      var result = root.querySelector('[data-sh-clean-result]');
      if (t.hasAttribute('data-sh-tab')) showTab(root, t.getAttribute('data-sh-tab'));
      else if (t.hasAttribute('data-sh-refresh')) { load(root, true); loadGarbage(root, false); loadServers(root); }
      else if (t.hasAttribute('data-sh-scan')) loadGarbage(root, true);
      else if (t.hasAttribute('data-sh-clean')) { confirm.hidden = false; root.querySelector('[data-sh-yes]').focus(); }
      else if (t.hasAttribute('data-sh-no')) confirm.hidden = true;
      else if (t.hasAttribute('data-sh-yes')) {
        confirm.hidden = true; t.disabled = true; result.textContent = '정리하는 중…';
        vm('/health/system/cleanup', { post: true }).then(function (r) {
          result.textContent = '정리 완료: ' + r.removed.length + '개 삭제 · ' + bytes(r.freedBytes) + ' 확보' + (r.failed.length ? ' · 실패 ' + r.failed.length + '개' : '');
          return loadGarbage(root, true);
        }).catch(function (e) { result.textContent = '정리 실패: ' + (e && e.status === 403 ? '관리자 확인 또는 요청 출처 확인 실패' : (e && e.message || '')); })
          .then(function () { t.disabled = false; });
      }
    });
    root.addEventListener('keydown', function (event) {
      var tab = event.target.closest && event.target.closest('[data-sh-tab]'), step = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
      if (tab && step) {
        event.preventDefault();
        var at = TABS.map(function (x) { return x.id; }).indexOf(tab.getAttribute('data-sh-tab')), next = TABS[(at + step + TABS.length) % TABS.length].id;
        showTab(root, next); root.querySelector('[data-sh-tab="' + next + '"]').focus();
      }
      if (event.key === 'Escape') { var c = root.querySelector('[data-sh-confirm]'); if (c && !c.hidden) c.hidden = true; }
    });
  }

  function init(root) {
    if (!root || root.getAttribute('data-sh-ready')) return;
    root.setAttribute('data-sh-ready', '1');
    root.classList.add('system-health');
    page.root = root;
    shell(root); wire(root); showTab(root, tabFromUrl(), true);
    load(root, false); loadGarbage(root, false); loadServers(root);
    var timer = setInterval(function () { if (!root.isConnected) { clearInterval(timer); return; } if (!document.hidden) load(root, false); }, REFRESH_MS);
  }

  global.SystemHealth = { init: init, attachMap: attachMap, util: { esc: esc, tip: tip, kst: kst, age: age, bytes: bytes, stateClass: STATE_CLASS } };
  var mount = document.getElementById('system-health');
  if (mount) init(mount);
})(window);
