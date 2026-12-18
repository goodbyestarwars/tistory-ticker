/* KIS-only index map. Opening this dialog never changes HomeMarketSelection. */
(function (global) {
  'use strict';
  if (global.WorldMarkets) return;
  var base = (global.NineAsset && global.NineAsset.base) || 'https://goodbyestarwars.github.io/tistory-ticker/';
  var escape = global.NineUI.escapeHtml, dialog, back, pending, assets, timer, busy = false, centeredFor = '', early = null, earlyAt = 0;
  var state = {items:[], region:'all', selected:'kr', code:null};
  var params = new URLSearchParams(global.location.search);
  var popupMode = params.get('world-markets') === '1';
  if (popupMode) {
    var region = params.get('region'), country = params.get('country');
    if (['all','asia','america','europe'].indexOf(region) >= 0) state.region = region;
    if (/^[a-z]{2}$/.test(country || '')) state.selected = country;
    state.code = params.get('index') || null;
  }
  function openPopup() {
    var url = new URL('/', global.location.href);
    url.searchParams.set('world-markets', '1');
    url.searchParams.set('region', state.region);
    url.searchParams.set('country', state.selected);
    if (state.code) url.searchParams.set('index', state.code);
    var width = Math.min(1440, global.screen.availWidth || 1280);
    var height = Math.min(1000, global.screen.availHeight || 800);
    var child = global.open(url.href, '_blank', 'popup=yes,width='+width+',height='+height+',resizable=yes,scrollbars=yes');
    if (!child) { global.alert('새 창이 차단되었습니다. 팝업을 허용한 뒤 다시 눌러주세요.'); return; }
    child.opener = null;
    dialog.close();
  }
  var core = {de:[22,115],fr:[24,225],cn:[345,74],kr:[516,160],hk:[337,287],jp:[671,265],au:[535,448],ca:[983,65],us:[925,201],br:[1005,408]};
  function finite(n) { return n != null && Number.isFinite(Number(n)); }
  function rate(row) { return finite(row.changeRate) ? (row.changeRate>0?'+':'')+Number(row.changeRate).toFixed(2)+'%' : '—'; }
  function tone(row) { return finite(row.changeRate) ? row.changeRate>0?'is-up':row.changeRate<0?'is-down':'' : ''; }
  function value(row) { return finite(row.price) ? Number(row.price).toLocaleString('ko-KR',{minimumFractionDigits:2,maximumFractionDigits:2}) : '—'; }
  function status(row) { return row.status==='stale'?'갱신 실패 · 이전 값':row.status==='old'?'과거 자료':row.status==='pending'?'조회 중':row.status==='unavailable'?'자료 없음':'조회 일봉'; }
  function flag(iso) {
    var available = global.NineWorldMap.flagCodes || Object.keys(core);
    return available.indexOf(iso) >= 0 ? '<svg class="wm-flag" viewBox="0 0 30 20" aria-hidden="true"><use href="#flag-'+iso+'" width="30" height="20"/></svg>' : '<span class="wm-iso" aria-hidden="true">'+escape(iso.toUpperCase())+'</span>';
  }
  function countries() {
    var grouped = [];
    state.items.forEach(function (row) {
      var group = grouped.find(function (g) { return g.iso===row.iso; });
      if (!group) { group={iso:row.iso,country:row.country,region:row.region,lon:row.lon,lat:row.lat,rows:[]}; grouped.push(group); }
      group.rows.push(row);
    });
    return grouped;
  }
  function centerSelection() {
    if (!dialog || !dialog.open) return;
    var scroll=dialog.querySelector('.wm-scroll'), r=state.items.find(function(r){return r.iso===state.selected;});
    if (!r || !scroll.firstChild) return;
    var key=state.selected+':'+scroll.clientWidth;
    if (key===centeredFor) return;
    var lon=r.lon>330?r.lon-360:r.lon;
    scroll.scrollLeft=Math.max(0,((lon+30)/360)*scroll.scrollWidth-scroll.clientWidth/2);
    centeredFor=key;
  }
  function draw() {
    var groups = countries(), filter = state.region, points = [];
    groups.slice().sort(function(a,b){return Number(!!core[a.iso])-Number(!!core[b.iso]);}).forEach(function (g) {
      var r = g.rows.find(function (r) {return r.code===state.code;}) || g.rows[0];
      var lon=g.lon>330?g.lon-360:g.lon, x=(lon+30)/360*1200, y=(84-g.lat)/142*560;
      var active=filter==='all'||filter===g.region, pos=core[g.iso];
      var content='<circle class="wm-point" cx="'+x+'" cy="'+y+'" r="'+(g.iso===state.selected?5:3.5)+'"/>';
      if (pos) {
        var endY=pos[1]>y?pos[1]:pos[1]+78;
        content='<path class="wm-connector" d="M'+x+','+y+'L'+(pos[0]+80)+','+endY+'"/>'+content
          +'<g transform="translate('+pos[0]+','+pos[1]+')"><rect class="wm-map-card" width="160" height="78" rx="9"/>'
          +'<use href="#flag-'+g.iso+'" x="12" y="10" width="25" height="17"/>'
          +'<text class="wm-map-name" x="43" y="24">'+escape(g.country)+'</text><text class="wm-map-index" x="12" y="43">'+escape(r.name)+'</text>'
          +'<text class="wm-map-rate" x="12" y="62">'+escape(rate(r))+'</text><text class="wm-map-date" x="148" y="70" text-anchor="end">'+escape((r.asOfDate||'').slice(5))+'</text></g>';
      }
      points.push('<g role="button" tabindex="'+(active?'0':'-1')+'" aria-label="'+escape(g.country)+' 지수 선택" data-wm-country="'+g.iso+'" class="wm-market '+tone(r)+(g.iso===state.selected?' selected':'')+(active?'':' dimmed')+'">'+content+'<title>'+escape(g.country+' · '+r.name+' '+rate(r))+'</title></g>');
    });
    dialog.querySelector('[data-wm-map]').innerHTML='<svg viewBox="0 0 1200 560" class="wm-world" xmlns="http://www.w3.org/2000/svg" aria-label="국가별 지수 지도">'+global.NineWorldMap.flags+'<rect class="wm-sea" width="1200" height="560"/>'+global.NineWorldMap.paths+points.join('')+'</svg>';
    var selected=groups.find(function(g){return g.iso===state.selected;})||groups[0];
    if (selected) {
      var r=selected.rows.find(function(r){return r.code===state.code;})||selected.rows[0];
      dialog.querySelector('[data-wm-detail]').innerHTML='<div class="wm-selected-head">'+flag(selected.iso)+'<div><b>'+escape(selected.country+' · '+r.name)+'</b><small>KIS · 기준일 '+escape(r.asOfDate||'미확인')+' · '+escape(status(r))+'</small></div><div class="wm-selected-price '+tone(r)+'"><b>'+escape(value(r))+'</b><strong>'+escape(rate(r))+'</strong></div></div>'
        +'<div class="wm-index-options">'+selected.rows.map(function(v){return '<button type="button" data-wm-index="'+escape(v.code)+'" aria-pressed="'+(v.code===r.code)+'">'+escape(v.name)+' <span class="'+tone(v)+'">'+escape(rate(v))+'</span></button>';}).join('')+'</div>'
        +'<p class="wm-detail-note">시세 제공 시각·지연 여부 미확인'+(r.receivedAt?' · 서버 확보 '+escape(new Date(r.receivedAt).toLocaleString('ko-KR',{timeZone:'Asia/Seoul'}))+' KST':'')+(r.code==='VIX'?' · VIX 상승은 주식시장 강세를 뜻하지 않습니다.':'')+'</p>';
    }
    dialog.querySelector('[data-wm-list]').innerHTML=groups.filter(function(g){return filter==='all'||filter===g.region;}).map(function(g){return '<section class="wm-country-block"><button type="button" class="wm-country-name" data-wm-country="'+g.iso+'">'+flag(g.iso)+escape(g.country)+'</button>'+g.rows.map(function(r){return '<button type="button" class="wm-list-row" data-wm-index="'+escape(r.code)+'"><span>'+escape(r.name)+'<small>'+escape(r.asOfDate||status(r))+(r.status==='stale'?' · 갱신 실패':'')+'</small></span><span class="wm-list-value '+tone(r)+'"><b>'+escape(value(r))+'</b><strong>'+escape(rate(r))+'</strong></span></button>';}).join('')+'</section>';}).join('');
    dialog.querySelectorAll('[data-wm-region]').forEach(function(b){b.setAttribute('aria-pressed',String(b.dataset.wmRegion===state.region));});
    centerSelection();
  }
  function fetchIndices() { return global.NineAPI.worldIndices ? global.NineAPI.worldIndices() : global.NineAPI.data(global.NineAPI.vmUrl+'/world-indices',{timeoutMs:12000}); }
  // 지수 요청을 에셋(CSS·지도) 다운로드와 동시에 시작한다. 마우스를 올리거나 터치한 순간에도 미리 시작하고, 20초가 지나면 버린다.
  function startData() {
    if (early && Date.now()-earlyAt < 20000) return;
    earlyAt = Date.now();
    early = fetchIndices();
    early.catch(function(){});
  }
  // 지수가 오기 전에도 빈 지도(육지·국기)를 먼저 보여 화면이 비어 있지 않게 한다.
  function drawBase() {
    var holder = dialog.querySelector('[data-wm-map]');
    if (holder.firstChild) return;
    holder.innerHTML='<svg viewBox="0 0 1200 560" class="wm-world" xmlns="http://www.w3.org/2000/svg" aria-label="국가별 지수 지도">'+global.NineWorldMap.flags+'<rect class="wm-sea" width="1200" height="560"/>'+global.NineWorldMap.paths+'</svg>';
  }
  function selectCountry(iso) { state.selected=iso; state.code=null; draw(); }
  function load() {
    if (!dialog.open || busy || document.hidden) return;
    busy=true;
    dialog.querySelector('[data-wm-refresh]').disabled=true;
    var request = early && Date.now()-earlyAt < 20000 ? early : fetchIndices();
    early = null;
    request.then(function(data){
      if (data.source!=='KIS'||!Array.isArray(data.items)) throw new Error('index source unavailable');
      if (!dialog.open) return;
      state.items=data.items;
      dialog.querySelector('[data-wm-status]').textContent=data.refreshing?'지수 조회 중 '+data.completed+'/'+data.total:'KIS · '+countries().length+'개 국가·지역 · '+data.total+'개 지수 · 5분 캐시 · 실시간 보장 아님';
      draw();
      if (dialog.open) timer=setTimeout(load,data.refreshing?3000:60000);
    }).catch(function(){
      dialog.querySelector('[data-wm-status]').textContent='지수 조회 실패'+(state.items.length?' · 이전 조회값 유지':' · 잠시 후 다시 시도해주세요.');
      if (dialog.open) timer=setTimeout(load,60000);
    }).then(function(){busy=false;dialog.querySelector('[data-wm-refresh]').disabled=false;});
  }
  function build() {
    dialog=document.createElement('dialog'); dialog.className='wm-dialog'+(popupMode?' wm-popup':''); dialog.setAttribute('aria-label','전 세계 증시'); dialog.setAttribute('aria-modal','true');
    dialog.innerHTML='<header class="wm-header"><div><h2>전 세계 증시</h2><p>국가별 대표지수 · KIS 조회 일봉 · 전일 종가 대비</p></div><div class="wm-header-actions"><button type="button" class="wm-rotate" data-wm-rotate aria-pressed="false">가로 보기</button>'+(popupMode?'':'<button type="button" class="wm-popout" data-wm-popout aria-label="전 세계 증시 새 창으로 열기">새 창 ↗</button>')+'<button type="button" class="wm-close" data-wm-close aria-label="전 세계 증시 닫기">×</button></div></header>'
      +'<div class="wm-toolbar"><nav aria-label="지역별 지수">'+[['all','전체'],['asia','아시아·태평양'],['america','아메리카'],['europe','유럽']].map(function(p){return '<button type="button" data-wm-region="'+p[0]+'" aria-pressed="'+(p[0]==='all')+'">'+p[1]+'</button>';}).join('')+'</nav><button type="button" data-wm-refresh>갱신</button></div>'
      +'<p class="wm-status" data-wm-status>지수를 확인하고 있습니다.</p><div class="wm-scroll" data-wm-map></div><section class="wm-detail" data-wm-detail></section><p class="wm-notice">KIS 최신 조회 일봉입니다. 체결 시각·지연 여부를 제공하지 않아 실시간으로 보장하지 않습니다. 국가별 기준일을 확인하세요.</p><div class="wm-list" data-wm-list></div><footer class="wm-footer">지도 경계: Natural Earth · 국내 지수는 기존 KIS 일봉 저장값 재사용 · 네이버·야후·토스 등 대체 시세 없음</footer>';
    document.body.appendChild(dialog);
    dialog.addEventListener('click',function(e){
      var b=e.target.closest('[data-wm-country],[data-wm-index],[data-wm-region],[data-wm-close],[data-wm-refresh],[data-wm-popout],[data-wm-rotate]');
      if (!b) { var rect=dialog.getBoundingClientRect(); if(e.target===dialog&&(e.clientX<rect.left||e.clientX>rect.right||e.clientY<rect.top||e.clientY>rect.bottom))dialog.close(); return; }
      if(b.hasAttribute('data-wm-rotate')){var on=dialog.classList.toggle('wm-rotated');b.setAttribute('aria-pressed',String(on));b.textContent=on?'세로 보기':'가로 보기';centerSelection();}
      else if(b.hasAttribute('data-wm-popout'))openPopup();
      else if(b.hasAttribute('data-wm-close'))dialog.close();
      else if(b.hasAttribute('data-wm-country'))selectCountry(b.dataset.wmCountry);
      else if(b.hasAttribute('data-wm-region')){state.region=b.dataset.wmRegion;draw();}
      else if(b.hasAttribute('data-wm-index')){var row=state.items.find(function(r){return r.code===b.dataset.wmIndex;});if(row){state.selected=row.iso;state.code=row.code;draw();}}
      else {clearTimeout(timer);load();}
    });
    dialog.addEventListener('keydown',function(e){var g=e.target.closest('g[data-wm-country]');if(g&&(e.key==='Enter'||e.key===' ')){e.preventDefault();selectCountry(g.dataset.wmCountry);}});
    dialog.addEventListener('close',function(){
      clearTimeout(timer);
      if(popupMode){global.close();if(!global.closed)global.location.replace('/');return;}
      if(back&&back.isConnected)back.focus();
    });
    document.addEventListener('visibilitychange',function(){clearTimeout(timer);if(!document.hidden&&dialog.open)load();});
    global.addEventListener('resize',centerSelection);
  }
  function ready() {
    if (assets) return assets;
    assets=Promise.all([global.NineUI.loadStyle(base+'css/world-markets.css'),new Promise(function(resolve,reject){
      if(global.NineWorldMap){resolve();return;}var s=document.createElement('script');s.src=base+'data/world-map.js';s.onload=resolve;s.onerror=reject;document.head.appendChild(s);
    })]).catch(function(e){assets=null;throw e;});
    return assets;
  }
  function open(button) {
    back=button;
    if(pending)return pending;
    startData();
    pending=ready().then(function(){if(!dialog)build();if(!dialog.open)dialog.showModal();if(state.items.length)draw();else drawBase();clearTimeout(timer);load();}).catch(function(){if(button){button.title='전 세계 증시를 불러오지 못했습니다. 다시 눌러주세요.';if(popupMode)button.textContent='전 세계 증시 다시 불러오기';}}).then(function(){pending=null;});
    return pending;
  }
  // 홈에서 미리 데이터/에셋을 받아 둔다(창은 열지 않는다). withData=false면 CSS·지도 파일만, true면 지수 요청도 시작한다.
  function warm(withData) { ready().catch(function(){}); if (withData) startData(); }
  global.WorldMarkets={open:open,warm:warm};
})(window);
