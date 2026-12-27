/* 시장지표 > 환율 탭 (2026-10-11)
 *
 * 한국수출입은행이 영업일마다 고시하는 '일별 공식 환율(매매기준율)'을 표로 보여 준다. 실시간 시장환율이 아니다 -
 * 실시간 원/달러는 기존 글로벌 시장지표 탭이 그대로 담당한다.
 *
 * 데이터: VM `GET /fx-rates`(최신 고시일 전 통화 + 전일 대비), `GET /fx-rates/history?cur=USD&range=3m`(추이).
 *   인증키는 VM 서버 환경변수에만 있고 이 파일·브라우저에는 없다. 요청은 VM이 SQLite에 저장해 둔 값만 읽는다.
 * 단위: JPY(100)·IDR(100)처럼 API가 100단위로 주는 통화는 그 기준 단위 그대로 표시한다(1단위로 환산하지 않는다).
 * 차트: 의존성 없는 SVG. 상승(빨강)·하락(파랑) 의미색은 사이트 공통 규칙을 따른다.
 * 테스트 훅: window.FX_RATES_API_BASE 로 API 주소를 바꿀 수 있다(로컬 미리보기용, 기본은 운영 VM).
 */
(function (global) {
  'use strict';

  var ROOT_ID = 'fx-rates';
  var API = global.FX_RATES_API_BASE || 'https://goodbyestar.cloud';
  var REFRESH_MS = 5 * 60 * 1000;
  var HISTORY_TTL_MS = 10 * 60 * 1000;
  var RANGES = [['1m', '1개월'], ['3m', '3개월'], ['1y', '1년']];
  var WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토'];
  var UP = 'var(--num-up, #C8372D)', DOWN = 'var(--num-down, #1261C4)';   // 관리자 '색상 설정'의 상승·하락 색

  var root = null, timer = null, busy = false, resizeTimer = null;
  var snapshot = null, snapshotAt = 0, selected = 'USD', range = '3m';
  var historyCache = {}, chartState = null, mapPromise = null, mapRegion = 'all';
  var MAP_POINTS = {USD:[-98,39], CAD:[-106,56], EUR:[12,50], GBP:[-2,55], CHF:[8,47], DKK:[10,56], NOK:[10,64], SEK:[17,61], JPY:[138,36], CNH:[104,35], CNY:[104,35], HKD:[114,22], SGD:[104,1], MYR:[102,4], IDR:[118,-3], THB:[101,15], BND:[115,5], AUD:[134,-25], NZD:[172,-41], KWD:[48,29], BHD:[51,26], SAR:[45,24], AED:[55,24], INR:[79,22], TWD:[121,24], VND:[108,16]};
  // 통화 → 국기(ISO). 유로는 EU기. 칩(국기+통화+등락률) 좌상단 좌표는 밀집 지역(유럽·걸프·동남아)이 겹치지 않게 고정한다.
  var MAP_FLAG = {USD:'us',CAD:'ca',EUR:'eu',GBP:'gb',CHF:'ch',DKK:'dk',NOK:'no',SEK:'se',JPY:'jp',CNH:'cn',CNY:'cn',HKD:'hk',SGD:'sg',MYR:'my',IDR:'id',THB:'th',BND:'bn',AUD:'au',NZD:'nz',KWD:'kw',BHD:'bh',SAR:'sa',AED:'ae',INR:'in',TWD:'tw',VND:'vn'};
  // 지도 지역 탭(기본 전체). 통화의 소속 지역과 탭 이름. 지역을 고르면 해당 통화 칩만 남기고 지도를 그 지역으로 확대한다.
  var MAP_REGIONS = [['all','전체'],['asia','아시아·태평양'],['america','아메리카'],['europe','유럽'],['mideast','중동']];
  var CURRENCY_REGION = {USD:'america',CAD:'america',EUR:'europe',GBP:'europe',CHF:'europe',DKK:'europe',NOK:'europe',SEK:'europe',KWD:'mideast',BHD:'mideast',SAR:'mideast',AED:'mideast'};
  function regionOf(code) { return CURRENCY_REGION[code] || 'asia'; }
  var CHIP_W = 68, CHIP_H = 38;
  var MAP_CHIPS = {USD:[940,190],CAD:[915,70],NOK:[95,10],SEK:[190,48],DKK:[180,90],EUR:[190,135],CHF:[100,178],GBP:[10,125],KWD:[180,196],BHD:[270,185],SAR:[190,250],AED:[300,250],INR:[300,300],CNH:[400,140],CNY:[490,140],JPY:[600,150],HKD:[430,205],TWD:[560,215],VND:[380,255],THB:[400,300],MYR:[370,345],SGD:[460,372],BND:[540,312],IDR:[550,355],AUD:[560,440],NZD:[690,440]};

  function esc(value) { return global.NineUI.escapeHtml(value); }

  function num(value, digits) {
    if (value == null || !isFinite(value)) return '-';
    return Number(value).toLocaleString('ko-KR', { minimumFractionDigits: digits, maximumFractionDigits: digits });
  }

  /* 환율은 소수 둘째 자리까지가 기본이고, 원자료에 그보다 자세한 값이 있으면 넷째 자리까지 보여 준다. */
  function rate(value) {
    if (value == null || !isFinite(value)) return '-';
    var scaled = Math.abs(value * 100 - Math.round(value * 100));
    return num(value, scaled > 1e-6 ? 4 : 2);
  }

  function tone(value) { return value > 0 ? 'up' : value < 0 ? 'down' : 'flat'; }

  function dayLabel(iso) {
    if (!iso) return '-';
    var d = new Date(iso + 'T00:00:00Z');
    return isNaN(d) ? iso : iso + '(' + WEEKDAYS[d.getUTCDay()] + ')';
  }

  /* 서버 시각은 +09:00(KST) ISO 문자열이다. 시간대를 다시 계산하지 않고 표기만 자른다. */
  function kstStamp(iso) {
    if (!iso || String(iso).length < 16) return '-';
    return String(iso).slice(0, 10) + ' ' + String(iso).slice(11, 16) + ' KST';
  }

  function get(path, timeoutMs) {
    return global.NineHttp.json(API + path, {timeoutMs:timeoutMs || 15000}).then(function (json) {
      if (!json || json.success !== true || !json.data) throw new Error('bad payload');
      return json.data;
    });
  }

  /* ---- 화면 뼈대 ---- */
  function shell() {
    return '<div class="fxr">'
      + '<p class="fxr-meta" data-fx-meta>데이터를 불러오는 중입니다.</p>'
      + '<p class="fxr-state" data-fx-state role="status" hidden></p>'
      + '<p class="fxr-note mi-tab-explainer">한국수출입은행의 일별 고시환율입니다. 영업일 오전 11시 이후 공개되므로 장중 실시간 환율과 다르며, 주말·공휴일에는 직전 고시일 값을 표시합니다. JPY·IDR은 100단위 기준이고 TTB·TTS는 은행 송금 적용 환율입니다. 실시간 원/달러는 글로벌 시장지표에서 확인하세요.</p>'
      + '<section class="fxr-world-section"><div class="nine-heat-head"><h3 class="fxr-subtitle">세계 환율 지도</h3><a href="/page/market?view=index&amp;tab=fx" target="_blank" rel="noopener" aria-label="환율 새 창으로 열기">↗</a></div><div class="fxr-region" role="group" aria-label="지도 지역" data-fx-regions>'
      + MAP_REGIONS.map(function (r) { return '<button type="button" class="fxr-range-btn fxr-region-btn' + (r[0] === mapRegion ? ' is-active' : '') + '" data-fx-region="' + r[0] + '" aria-pressed="' + (r[0] === mapRegion) + '">' + r[1] + '</button>'; }).join('')
      + '</div><p class="fxr-hint">원화 매매기준율 · 전일 고시 대비 · 빨강 상승, 파랑 하락, 회색 미집계. 통화를 선택하면 아래 추이가 바뀝니다.</p><div class="fxr-world-scroll" data-fx-map>지도를 불러오는 중입니다.</div></section>'
      + '<div class="fxr-tablewrap"><table class="fxr-table" data-fx-table><caption class="fxr-sr">매매기준율·전일 대비·송금환율 표</caption>'
      + '<thead><tr><th scope="col" class="fxr-h-cur">통화 (기준 단위)</th><th scope="col">매매기준율 (원)</th><th scope="col">전일 대비</th><th scope="col">등락률</th>'
      + '<th scope="col" title="송금 받을 때 적용 환율(TTB)">송금 받을 때</th><th scope="col" title="송금 보낼 때 적용 환율(TTS)">송금 보낼 때</th></tr></thead>'
      + '<tbody data-fx-body><tr><td colspan="6" class="fxr-empty">불러오는 중</td></tr></tbody></table></div>'
      + '<section class="fxr-chartsec" aria-live="polite">'
      + '<div class="fxr-charthead"><h3 class="fxr-subtitle" data-fx-chart-title>환율 추이</h3>'
      + '<div class="fxr-range" role="group" aria-label="추이 기간">'
      + RANGES.map(function (r) { return '<button type="button" class="fxr-range-btn' + (r[0] === range ? ' is-active' : '') + '" data-fx-range="' + r[0] + '" aria-pressed="' + (r[0] === range) + '">' + r[1] + '</button>'; }).join('')
      + '</div></div>'
      + '<div class="fxr-chart" data-fx-chart><span class="fxr-empty">추이를 불러오는 중</span></div>'
      + '<dl class="fxr-stats" data-fx-stats hidden></dl>'
      + '<p class="fxr-hint" data-fx-hint></p></section>'
      + '</div>';
  }

  function mapReady() {
    if (global.NineWorldMap) return Promise.resolve();
    if (!mapPromise) mapPromise = new Promise(function(resolve,reject) {
      var script = document.createElement('script');
      script.src = ((global.NineAsset && global.NineAsset.base) || 'https://goodbyestarwars.github.io/tistory-ticker/') + 'data/world-map.js';
      script.onload = resolve; script.onerror = function() { script.remove(); reject(new Error('map')); };
      document.head.appendChild(script);
    }).catch(function(error) { mapPromise = null; throw error; });
    return mapPromise;
  }
  function heat(item) {
    var v = item.changeRate == null ? null : Number(item.changeRate);
    if (v === null || !isFinite(v)) return {tone:'missing',pct:'미집계',strength:0};
    return {tone:tone(v),pct:(v>0?'+':'')+num(v,2)+'%',strength:Math.min(65,18+Math.abs(v)*15)};
  }
  function renderMap() {
    var map = root.querySelector('[data-fx-map]');
    var focusedMap = map.contains(document.activeElement) ? document.activeElement.closest('[data-fx-code]') : null;
    mapReady().then(function() {
      if (!global.NineWorldMap || !map.isConnected) return;
      var current = (snapshot && snapshot.currencies) || [];
      var box = [1e9, 1e9, -1e9, -1e9];
      function grow(x0, y0, x1, y1) { box[0] = Math.min(box[0], x0); box[1] = Math.min(box[1], y0); box[2] = Math.max(box[2], x1); box[3] = Math.max(box[3], y1); }
      var shown = mapRegion === 'all' ? current : current.filter(function (item) { return regionOf(item.code) === mapRegion; });
      var points = shown.map(function(item) {
        var pos=MAP_POINTS[item.code], chip=MAP_CHIPS[item.code]; if (!pos) return '';
        var lon=pos[0]<-30?pos[0]+360:pos[0], x=(lon+30)/360*1200, y=(84-pos[1])/142*560;
        var h=heat(item), active=item.code===selected, label=item.code+' · '+unitText(item)+' '+rate(item.dealBasR)+'원 · '+h.pct;
        var iso=MAP_FLAG[item.code], hasFlag=iso&&(global.NineWorldMap.flagCodes||[]).indexOf(iso)>=0;
        var cx=chip?chip[0]:x+10, cy=chip?chip[1]:y+10;
        grow(Math.min(x, cx), Math.min(y, cy), Math.max(x, cx + CHIP_W), Math.max(y, cy + CHIP_H));
        return '<g class="fxr-map-point '+h.tone+(active?' selected':'')+'" role="button" tabindex="0" data-fx-code="'+esc(item.code)+'" aria-pressed="'+active+'" aria-label="'+esc(label)+'"><title>'+esc(label)+'</title>'
          +'<path class="fxr-map-line" d="M'+x+','+y+'L'+(cx+CHIP_W/2)+','+(cy+CHIP_H/2)+'"/><circle cx="'+x+'" cy="'+y+'" r="'+(active?5:3.5)+'"/>'
          +'<g transform="translate('+cx+','+cy+')"><rect class="fxr-map-chip" width="'+CHIP_W+'" height="'+CHIP_H+'" rx="8"/>'
          +(hasFlag?'<use href="#flag-'+iso+'" x="7" y="6" width="20" height="13"/>':'')
          +'<text class="fxr-map-code" x="'+(hasFlag?32:7)+'" y="16">'+esc(item.code)+'</text><text class="fxr-map-pct" x="7" y="'+(CHIP_H-7)+'">'+esc(h.pct)+'</text></g></g>';
      }).join('');
      var firstDraw=!map.querySelector('svg'), keepLeft=map.scrollLeft;
      // 지역 탭: 그 지역 칩이 모두 들어오는 영역(여백 포함, 지도 가로세로비 유지)으로 viewBox 를 좁힌다. 전체는 세계 전체.
      var vb = [0, 0, 1200, 560];
      if (mapRegion !== 'all' && box[0] < 1e8) {
        var w = Math.max(box[2] - box[0] + 60, 360), h = Math.max(box[3] - box[1] + 60, w * 560 / 1200);
        w = Math.max(w, h * 1200 / 560);
        if (w > 1200) { w = 1200; h = 560; }
        vb = [Math.min(Math.max(0, (box[0] + box[2]) / 2 - w / 2), 1200 - w), Math.min(Math.max(0, (box[1] + box[3]) / 2 - h / 2), 560 - h), w, h];
      }
      map.setAttribute('data-region', mapRegion);
      map.innerHTML='<svg viewBox="'+vb.map(function(n){return Math.round(n*10)/10;}).join(' ')+'" xmlns="http://www.w3.org/2000/svg" aria-label="통화별 환율 등락 지도">'+global.NineWorldMap.flags+'<rect class="fxr-sea" width="1200" height="560"/>'+global.NineWorldMap.paths+points+'</svg>';
      // 칩을 눌러 다시 그려도 스크롤 위치를 유지하고, 처음에는 선택한 통화(기본 USD)가 화면 가운데 오게 한다(모바일에서 지도 양끝 칩이 잘려 보이지 않도록).
      if (mapRegion !== 'all') map.scrollLeft = 0;
      else if (map.scrollWidth>map.clientWidth) { var sc=MAP_CHIPS[selected]; map.scrollLeft = firstDraw && sc ? Math.max(0,(sc[0]+CHIP_W/2)/1200*map.scrollWidth-map.clientWidth/2) : keepLeft; }
      if (focusedMap) Array.prototype.forEach.call(map.querySelectorAll('[data-fx-code]'), function(el){if(el.getAttribute('data-fx-code')===focusedMap.getAttribute('data-fx-code')) el.focus();});
    }).catch(function(){ map.textContent='지도 경계를 불러오지 못했습니다. 아래 통화 히트맵에서 확인하세요.'; });
  }

  function setRegion(value) {
    if (!MAP_REGIONS.some(function (r) { return r[0] === value; }) || value === mapRegion) return;
    mapRegion = value;
    Array.prototype.forEach.call(root.querySelectorAll('[data-fx-region]'), function (b) {
      var on = b.getAttribute('data-fx-region') === mapRegion;
      b.classList.toggle('is-active', on); b.setAttribute('aria-pressed', String(on));
    });
    renderMap();
  }

  /* ---- 표 ---- */
  function unitText(item) {
    return (item.unit > 1 ? item.unit : 1) + ' ' + item.code + '당';
  }

  /* 표시용 통화명. API 가 주는 이름 중 어색한 표기만 일반적인 한글 표기로 바꾼다(환율 값·코드는 그대로). */
  var DISPLAY_NAMES = { JPY: '일본 엔', CNH: '중국 위안', DKK: '덴마크 크로네', MYR: '말레이시아 링깃' };
  function displayName(item) { return DISPLAY_NAMES[item.code] || item.name || item.code; }

  function rowHtml(item) {
    var t = tone(item.change);
    var arrow = t === 'up' ? '▲' : t === 'down' ? '▼' : '';
    var pctText = item.changeRate == null ? '-' : (item.changeRate > 0 ? '+' : '') + num(item.changeRate, 2) + '%';
    var changeText = item.change == null ? '-' : arrow + ' ' + num(Math.abs(item.change), item.change !== Math.round(item.change * 100) / 100 ? 4 : 2);
    var on = item.code === selected;
    return '<tr class="fxr-row' + (on ? ' is-selected' : '') + '" data-code="' + esc(item.code) + '" tabindex="0" aria-selected="' + on + '">'
      + '<th scope="row" class="fxr-cur"><span class="fxr-name">' + esc(displayName(item)) + '</span> <span class="fxr-code">' + esc(item.code) + '</span><span class="fxr-unit">' + esc(unitText(item)) + '</span></th>'
      + '<td class="fxr-rate"><strong>' + rate(item.dealBasR) + '</strong></td>'
      + '<td class="fxr-chg ' + t + '" data-label="전일 대비" data-short="전일">' + changeText + '</td>'
      + '<td class="fxr-pct ' + t + '" data-label="등락률">' + pctText + '</td>'
      + '<td class="fxr-ttb" data-label="송금 받을 때" data-short="받을 때">' + rate(item.ttb) + '</td>'
      + '<td class="fxr-tts" data-label="송금 보낼 때" data-short="보낼 때">' + rate(item.tts) + '</td></tr>';
  }

  function renderTable() {
    var body = root.querySelector('[data-fx-body]');
    var items = (snapshot && snapshot.currencies) || [];
    if (!items.length) {
      body.innerHTML = '<tr><td colspan="6" class="fxr-empty">' + esc(snapshot && snapshot.stateMessage ? snapshot.stateMessage : '표시할 환율 데이터가 아직 없습니다.') + '</td></tr>';
      return;
    }
    var html = '', section = '';
    items.forEach(function (item) {
      var name = item.featured ? '주요 통화' : '기타 통화';
      if (name !== section) {
        section = name;
        html += '<tr class="fxr-section"><th colspan="6" scope="colgroup">' + name + '</th></tr>';
      }
      html += rowHtml(item);
    });
    body.innerHTML = html;
  }

  function renderMeta() {
    var meta = root.querySelector('[data-fx-meta]');
    var state = root.querySelector('[data-fx-state]');
    if (!snapshot) { meta.textContent = '환율 정보를 불러오지 못했습니다. 잠시 후 다시 확인합니다.'; return; }
    var parts = [];
    parts.push('<span><em>고시 기준일</em> <b>' + esc(dayLabel(snapshot.baseDate)) + '</b></span>');
    if (snapshot.prevDate) parts.push('<span><em>전일 대비 기준</em> ' + esc(dayLabel(snapshot.prevDate)) + '</span>');
    parts.push('<span><em>마지막 수집</em> ' + esc(kstStamp(snapshot.lastCollectedAt)) + '</span>');
    if (snapshot.lastCheckedAt) parts.push('<span><em>마지막 확인</em> ' + esc(kstStamp(snapshot.lastCheckedAt)) + '</span>');
    parts.push('<span><em>출처</em> ' + esc(snapshot.source || '한국수출입은행 환율정보 Open API') + ' · ' + esc(snapshot.kind || '일별 공식 고시환율') + '</span>');
    meta.innerHTML = parts.join('');
    var messages = [];
    if (snapshot.pendingToday && snapshot.baseDate) {
      messages.push('오늘 고시는 영업일 오전 11시경 이후 공개됩니다. 공개 전이거나 공휴일이면 직전 정상 고시일(' + snapshot.baseDate + ') 데이터를 계속 표시합니다.');
    }
    if (snapshot.state && snapshot.state !== 'ok' && snapshot.stateMessage) messages.push(snapshot.stateMessage);
    state.hidden = messages.length === 0;
    state.className = 'fxr-state' + (snapshot.state && snapshot.state !== 'ok' && snapshot.state !== 'collecting' ? ' is-warn' : '');
    state.textContent = messages.join(' ');
  }

  /* ---- 추이 차트(SVG) ---- */
  function currentItem() {
    var items = (snapshot && snapshot.currencies) || [];
    for (var i = 0; i < items.length; i++) if (items[i].code === selected) return items[i];
    return null;
  }

  function chartTitle(item) {
    if (!item) return selected + '/KRW 환율 추이';
    return item.code + '/KRW 환율 추이 · ' + (item.unit > 1 ? item.unit + ' ' + item.code + '당 ' : '') + '매매기준율(원)';
  }

  function pointStats(points) {
    var first = points[0][1], last = points[points.length - 1][1], hi = -Infinity, lo = Infinity, sum = 0, hiDate = '', loDate = '';
    points.forEach(function (p) {
      sum += p[1];
      if (p[1] > hi) { hi = p[1]; hiDate = p[0]; }
      if (p[1] < lo) { lo = p[1]; loDate = p[0]; }
    });
    return { first: first, last: last, hi: hi, lo: lo, hiDate: hiDate, loDate: loDate, avg: sum / points.length, change: last - first, rate: first ? (last - first) / first * 100 : null };
  }

  function niceTicks(lo, hi, count) {
    var span = hi - lo || Math.abs(hi) * 0.01 || 1;
    var step = Math.pow(10, Math.floor(Math.log10(span / count)));
    var err = span / count / step;
    step *= err >= 5 ? 5 : err >= 2 ? 2 : 1;
    var ticks = [];
    for (var v = Math.ceil(lo / step) * step; v <= hi + step * 1e-9; v += step) ticks.push(Math.round(v / step) * step);
    return ticks;
  }

  function drawChart(data) {
    var host = root.querySelector('[data-fx-chart]');
    var stats = root.querySelector('[data-fx-stats]');
    var hint = root.querySelector('[data-fx-hint]');
    var points = data && data.points || [];
    if (points.length < 2) {
      host.innerHTML = '<span class="fxr-empty">' + (points.length ? '수집된 고시일이 1일뿐이라 추이를 그릴 수 없습니다.' : '이 통화의 이력이 아직 수집되지 않았습니다.') + '</span>';
      stats.hidden = true;
      hint.textContent = '';
      chartState = null;
      return;
    }
    var width = Math.max(260, host.clientWidth || 640), height = 230;
    var m = { l: 6, r: 58, t: 14, b: 26 };
    var s = pointStats(points);
    var pad = (s.hi - s.lo) * 0.08 || s.hi * 0.002;
    var lo = s.lo - pad, hi = s.hi + pad;
    var x = function (i) { return m.l + (width - m.l - m.r) * (i / (points.length - 1)); };
    var y = function (v) { return m.t + (height - m.t - m.b) * (1 - (v - lo) / (hi - lo)); };
    var color = s.change >= 0 ? UP : DOWN;
    var path = points.map(function (p, i) { return (i ? 'L' : 'M') + x(i).toFixed(1) + ' ' + y(p[1]).toFixed(1); }).join('');
    var area = path + 'L' + x(points.length - 1).toFixed(1) + ' ' + (height - m.b) + 'L' + x(0).toFixed(1) + ' ' + (height - m.b) + 'Z';
    var grid = niceTicks(lo, hi, 4).map(function (v) {
      return '<line class="fxr-grid" x1="' + m.l + '" x2="' + (width - m.r) + '" y1="' + y(v).toFixed(1) + '" y2="' + y(v).toFixed(1) + '"/>'
        + '<text class="fxr-axis" x="' + (width - m.r + 6) + '" y="' + (y(v) + 4).toFixed(1) + '">' + num(v, v === Math.round(v) ? 0 : 2) + '</text>';
    }).join('');
    var xlabels = [0, Math.floor((points.length - 1) / 2), points.length - 1].map(function (i, n) {
      var anchor = n === 0 ? 'start' : n === 2 ? 'end' : 'middle';
      return '<text class="fxr-axis" text-anchor="' + anchor + '" x="' + x(i).toFixed(1) + '" y="' + (height - 8) + '">' + esc(points[i][0].slice(2).replace(/-/g, '.')) + '</text>';
    }).join('');
    host.innerHTML = '<svg class="fxr-svg" viewBox="0 0 ' + width + ' ' + height + '" width="100%" height="' + height + '" role="img" aria-label="' + esc(chartTitle(currentItem())) + '">'
      + grid + '<path class="fxr-area" d="' + area + '" fill="' + color + '"/><path class="fxr-line" d="' + path + '" stroke="' + color + '"/>' + xlabels
      + '<circle class="fxr-last" cx="' + x(points.length - 1).toFixed(1) + '" cy="' + y(s.last).toFixed(1) + '" r="3.5" fill="' + color + '"/>'
      + '<line class="fxr-cross" data-fx-cross y1="' + m.t + '" y2="' + (height - m.b) + '" hidden/><circle class="fxr-dot" data-fx-dot r="4" hidden stroke="' + color + '"/>'
      + '<rect class="fxr-hit" x="' + m.l + '" y="' + m.t + '" width="' + (width - m.l - m.r) + '" height="' + (height - m.t - m.b) + '"/></svg>'
      + '<div class="fxr-tip" data-fx-tip hidden></div>';
    chartState = { points: points, x: x, y: y, width: width, height: height, m: m, unit: data.unit || 1 };
    wireHover(host);
    var t = tone(s.change);
    var cells = [['시작', num(s.first, 2) + ' <small>' + esc(points[0][0]) + '</small>'], ['종료', num(s.last, 2) + ' <small>' + esc(points[points.length - 1][0]) + '</small>'],
      ['기간 변동', '<span class="' + t + '">' + (s.change > 0 ? '+' : '') + num(s.change, 2) + (s.rate == null ? '' : ' (' + (s.rate > 0 ? '+' : '') + num(s.rate, 2) + '%)') + '</span>'],
      ['최고', '<span class="up">' + num(s.hi, 2) + '</span> <small>' + esc(s.hiDate) + '</small>'], ['최저', '<span class="down">' + num(s.lo, 2) + '</span> <small>' + esc(s.loDate) + '</small>'],
      ['평균', num(s.avg, 2)]];
    stats.innerHTML = cells.map(function (c) { return '<div class="fxr-stat"><dt>' + c[0] + '</dt><dd>' + c[1] + '</dd></div>'; }).join('');
    stats.hidden = false;
    var note = '고시일 ' + points.length + '일 · ' + data.from + ' ~ ' + data.to;
    if (data.incomplete) note += ' · 선택한 기간보다 수집된 이력이 짧습니다(실제 시작 ' + data.coverageFrom + '). 과거 고시환율을 순차적으로 채우는 중일 수 있습니다.';
    hint.textContent = note;
  }

  function wireHover(host) {
    var svg = host.querySelector('svg'), hit = host.querySelector('.fxr-hit');
    var cross = host.querySelector('[data-fx-cross]'), dot = host.querySelector('[data-fx-dot]'), tip = host.querySelector('[data-fx-tip]');
    function show(clientX) {
      var rect = svg.getBoundingClientRect();
      var scale = chartState.width / rect.width;
      var px = (clientX - rect.left) * scale, pts = chartState.points, m = chartState.m;
      var i = Math.round((px - m.l) / (chartState.width - m.l - m.r) * (pts.length - 1));
      i = Math.max(0, Math.min(pts.length - 1, i));
      var cx = chartState.x(i), cy = chartState.y(pts[i][1]);
      cross.setAttribute('x1', cx); cross.setAttribute('x2', cx); cross.removeAttribute('hidden');
      dot.setAttribute('cx', cx); dot.setAttribute('cy', cy); dot.removeAttribute('hidden');
      var prev = i ? pts[i - 1][1] : null;
      var diff = prev == null ? '' : '<br>전 고시일 대비 <span class="' + tone(pts[i][1] - prev) + '">' + (pts[i][1] - prev > 0 ? '+' : '') + num(pts[i][1] - prev, 2) + '</span>';
      tip.innerHTML = '<b>' + esc(dayLabel(pts[i][0])) + '</b><br>' + num(pts[i][1], 2) + '원' + (chartState.unit > 1 ? ' (' + chartState.unit + '단위)' : '') + diff;
      tip.hidden = false;
      var left = cx / scale + 10;
      if (left + 150 > rect.width) left = cx / scale - 160;
      tip.style.left = Math.max(0, left) + 'px';
      tip.style.top = Math.max(0, cy / scale - 56) + 'px';
    }
    function hide() { cross.setAttribute('hidden', ''); dot.setAttribute('hidden', ''); tip.hidden = true; }
    hit.addEventListener('pointermove', function (e) { show(e.clientX); });
    hit.addEventListener('pointerdown', function (e) { show(e.clientX); });
    hit.addEventListener('pointerleave', hide);
  }

  /* ---- 데이터 ---- */
  function loadHistory(force) {
    var key = selected + '|' + range, hit = historyCache[key];
    var title = root.querySelector('[data-fx-chart-title]');
    title.textContent = chartTitle(currentItem());
    if (!force && hit && Date.now() - hit.at < HISTORY_TTL_MS) { drawChart(hit.data); return Promise.resolve(); }
    return get('/fx-rates/history?cur=' + encodeURIComponent(selected) + '&range=' + range).then(function (data) {
      historyCache[key] = { at: Date.now(), data: data };
      if (key === selected + '|' + range) drawChart(data);
    }).catch(function () {
      if (key === selected + '|' + range) {
        root.querySelector('[data-fx-chart]').innerHTML = '<span class="fxr-empty">추이를 불러오지 못했습니다. 잠시 후 다시 시도합니다.</span>';
        root.querySelector('[data-fx-stats]').hidden = true;
      }
    });
  }

  function loadSnapshot(force) {
    if (!force && snapshot && Date.now() - snapshotAt < REFRESH_MS) return Promise.resolve();
    return get('/fx-rates').then(function (data) {
      snapshot = data; snapshotAt = Date.now();
      if (!currentItem() && data.currencies && data.currencies.length) selected = data.currencies[0].code;
    }).catch(function () {
      if (!snapshot) snapshot = null;
    }).then(function () { renderMeta(); renderTable(); renderMap(); });
  }

  function active() { return !!root && document.body.contains(root) && root.offsetParent !== null && !document.hidden; }

  function refresh(force) {
    if (busy || !root) return Promise.resolve();
    busy = true;
    return loadSnapshot(force).then(function () { return loadHistory(false); }).finally(function () { busy = false; });
  }

  function select(code) {
    if (!code || code === selected) return;
    selected = code;
    Array.prototype.forEach.call(root.querySelectorAll('.fxr-row'), function (row) {
      var on = row.getAttribute('data-code') === code;
      row.classList.toggle('is-selected', on);
      row.setAttribute('aria-selected', String(on));
    });
    renderMap();
    loadHistory(false);
  }

  function bind() {
    root.addEventListener('click', function (event) {
      var rangeBtn = event.target.closest && event.target.closest('[data-fx-range]');
      if (rangeBtn) {
        range = rangeBtn.getAttribute('data-fx-range');
        Array.prototype.forEach.call(root.querySelectorAll('[data-fx-range]'), function (b) {
          var on = b === rangeBtn;
          b.classList.toggle('is-active', on); b.setAttribute('aria-pressed', String(on));
        });
        loadHistory(false);
        return;
      }
      var regionBtn = event.target.closest && event.target.closest('[data-fx-region]');
      if (regionBtn) { setRegion(regionBtn.getAttribute('data-fx-region')); return; }
      var point = event.target.closest && event.target.closest('[data-fx-code]');
      if (point) { select(point.getAttribute('data-fx-code')); return; }
      var row = event.target.closest && event.target.closest('.fxr-row');
      if (row) select(row.getAttribute('data-code'));
    });
    root.addEventListener('keydown', function (event) {
      if (event.key !== 'Enter' && event.key !== ' ') return;
      var point = event.target.closest && event.target.closest('g[data-fx-code]');
      if (point) { event.preventDefault(); select(point.getAttribute('data-fx-code')); return; }
      var row = event.target.closest && event.target.closest('.fxr-row');
      if (row) { event.preventDefault(); select(row.getAttribute('data-code')); }
    });
    global.addEventListener('resize', function () {
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(function () {
        var hit = historyCache[selected + '|' + range];
        if (active() && hit) drawChart(hit.data);
      }, 150);
    });
  }

  function init() {
    root = document.getElementById(ROOT_ID);
    if (!root) return;
    if (!root.querySelector('.fxr')) {
      root.innerHTML = shell();
      bind();
    }
    // 탭을 열 때마다 호출된다: 보이는 상태에서 다시 그려 숨은 컨테이너의 0폭 차트 문제를 피한다.
    refresh(false).then(function () {
      var hit = historyCache[selected + '|' + range];
      if (hit && active()) drawChart(hit.data);
    });
    if (!timer) timer = setInterval(function () { if (active()) refresh(true); }, REFRESH_MS);
  }

  global.FxRates = { init: init, _util: { rate: rate, num: num, tone: tone, dayLabel: dayLabel, kstStamp: kstStamp, pointStats: pointStats, niceTicks: niceTicks, unitText: unitText, displayName: displayName } };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})(window);
