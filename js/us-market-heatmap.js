/* Shared KIS market-cap top100 sector map (KOSPI, KOSDAQ, S&P500).
 * One bootstrap /market-board/sector-top20 request then authenticated
 * /ws/quotes ticks; all cap/sector classification remains snapshot-based.
 * S&P constituents are verified server-side against a dated public index list.
 */
(function (global) {
  'use strict';
  var API='https://goodbyestar.cloud';
  var MAX=100, WS_MAX=20, active=null, retry=null, heartbeat=null, paintTimer=null;
  var SECTOR_KO={'Information Technology':'정보기술','Communication Services':'커뮤니케이션','Consumer Discretionary':'경기소비재','Consumer Staples':'필수소비재','Financials':'금융','Health Care':'헬스케어','Industrials':'산업재','Energy':'에너지','Materials':'소재','Utilities':'유틸리티','Real Estate':'부동산'};
  function number(x){if(x==null||x==='')return NaN;var v=Number(x);return isFinite(v)?v:NaN;}
  function label(m){return m==='kosdaq'?'코스닥':m==='sp500'?'S&P 500':'코스피';}
  function currency(m,cap) {
    var v=number(cap);
    if(!(v>0))return '시총 미확인';
    if(m==='sp500')return v>=1000000?'$'+(v/1000000).toFixed(2)+'조':'$'+(v/1000).toFixed(1)+'십억';
    return v>=10000?(v/10000).toFixed(2)+'조원':v.toLocaleString('ko-KR',{maximumFractionDigits:0})+'억원';
  }
  function price(m,p){var v=number(p);return v>0?(m==='sp500'?'$'+v.toFixed(2):v.toLocaleString('ko-KR')+'원'):'가격 미확인';}
  function pct(v){var n=number(v);return isFinite(n)?(n>0?'+':'')+n.toFixed(2)+'%':'등락 미확인';}
  function isAdmin(){return !!(global.NineAccess&&global.NineAccess.isAdmin&&global.NineAccess.isAdmin());}
  function visible(){
    return active&&active.panel.isConnected&&!document.hidden&&!active.panel.hidden&&!active.panel.closest('[hidden]');
  }
  function stateText(t){var el=active&&active.panel.querySelector('[data-uh-status]');if(el)el.textContent=t;}
  function disconnect(){
    clearTimeout(retry);retry=null;clearInterval(heartbeat);heartbeat=null;
    var ws=active&&active.socket;
    if(active)active.socket=null;
    if(ws){ws.onclose=null;try{ws.close();}catch(e){}}
  }
  function pause(){hideTip();disconnect();}
  function scheduleDraw(){
    if(paintTimer)return;
    paintTimer=setTimeout(function(){paintTimer=null;if(visible())draw();},220);
  }
  function connect(){
    if(!visible()||!isAdmin()||!active.rows.length||active.socket||!global.WebSocket)return;
    var market=active.market,codes=active.rows.slice(0,WS_MAX).map(function(x){return encodeURIComponent(x.code);});
    var socket;
    try{socket=new WebSocket('wss://goodbyestar.cloud/ws/quotes?codes='+codes.join(','));}
    catch(e){stateText('WebSocket 접속 실패');reconnect();return;}
    active.socket=socket;
    var owner=active;
    stateText('KIS WebSocket 연결 중 · 시총 상위 최대20종목 수신 대기 · 나머지는 조회값');
    socket.onopen=function(){
      if(active!==owner||owner.socket!==socket)return;
      clearInterval(heartbeat);
      heartbeat=setInterval(function(){if(socket.readyState===1)socket.send('ping');},20000);
    };
    socket.onmessage=function(event){
      if(active!==owner||owner.socket!==socket)return;
      var msg;
      try{msg=JSON.parse(event.data);}catch(e){return;}
      if(!msg||msg.type!=='quote')return;
      var row=owner.byCode[msg.code],p=number(msg.price),r=number(msg.changeRate);
      if(!row||!(p>0))return;
      row.price=p;if(isFinite(r))row.change_rate=r;
      row.lastSeen=Date.now();row.source=String(msg.source||'WebSocket');
      stateText('WebSocket 체결 수신 '+new Date(row.lastSeen).toLocaleTimeString('ko-KR')+
        ' · 확인 '+owner.rows.filter(function(a){return isCurrent(a);}).length+'/'+Math.min(WS_MAX,owner.rows.length)+'종목 · 나머지는 조회값');
      scheduleDraw();
    };
    socket.onerror=function(){try{socket.close();}catch(e){}};
    socket.onclose=function(){
      if(active!==owner||owner.socket!==socket)return;
      owner.socket=null;clearInterval(heartbeat);heartbeat=null;
      stateText('연결 끊김 · 조회값 또는 마지막 WS 수신값 표시');
      reconnect();
    };
  }
  function reconnect(){
    if(retry||!visible()||!isAdmin())return;
    retry=setTimeout(function(){retry=null;connect();},9500);
  }
  function isCurrent(row){
    return !!(active&&active.socket&&active.socket.readyState===1&&row.lastSeen&&Date.now()-row.lastSeen<90000);
  }
  function treemap(items,x,y,w,h,out){
    if(!items.length||w<=0||h<=0)return;
    if(items.length===1){out.push({item:items[0],x:x,y:y,w:w,h:h});return;}
    var total=items.reduce(function(sum,a){return sum+a.cap;},0),half=0,split=1,near=Infinity;
    for(var i=1;i<items.length;i++){
      half+=items[i-1].cap;
      var diff=Math.abs(half/total-.5);
      if(diff<near){near=diff;split=i;} else if(i>2)break;
    }
    var a=items.slice(0,split),b=items.slice(split);
    var weight=a.reduce(function(sum,r){return sum+r.cap;},0)/total;
    if(w>=h){
      var cut=w*weight;treemap(a,x,y,cut,h,out);treemap(b,x+cut,y,w-cut,h,out);
    }else{
      var cutY=h*weight;treemap(a,x,y,w,cutY,out);treemap(b,x,y+cutY,w,h-cutY,out);
    }
  }
  // 2026-12-29 사용자 지시: 구역에 마우스를 올리면 업종 정보 창을 띄운다. 코스피·코스닥·S&P 500이 함께 쓰고, 이미 받은 TOP100 시세만 센다.
  function toneOf(rate){return rate>0?'is-up':rate<0?'is-down':'';}
  // 전일 시총을 무게로 둔 평균 등락률. 등락률을 모르는 종목은 0으로 치지 않고 뺀다.
  function weightedRate(rows){
    var before=0,change=0;
    rows.forEach(function(row){
      var rate=number(row.change_rate);
      if(!isFinite(rate)||!(row.cap>0)||rate<=-100)return;
      var weight=row.cap/(1+rate/100);before+=weight;change+=weight*rate;
    });
    if(!before)return NaN;
    var value=Math.round(change/before*100)/100;
    return value===0?0:value;
  }
  // 업종별 상위 섹터는 공통 업종 사전에서 그 업종 종목의 80% 이상이 속한 분류만 쓴다. 애매하면 비운다.
  function parentSectors(industries){
    var tally={},out={};
    Object.keys(industries||{}).forEach(function(code){
      var info=industries[code]||{},parent=info.tossIndustry&&info.tossIndustry.sector;
      if(!info.industry)return;
      var item=tally[info.industry]=tally[info.industry]||{total:0,parents:{}};
      item.total++;if(parent)item.parents[parent]=(item.parents[parent]||0)+1;
    });
    Object.keys(tally).forEach(function(industry){
      var parents=tally[industry].parents;
      Object.keys(parents).forEach(function(parent){
        if(parent!==industry&&parents[parent]>=tally[industry].total*.8)out[industry]=parent;
      });
    });
    return out;
  }
  function sectorSummary(rows,sector,parents){
    var members=rows.filter(function(row){return row.sector===sector;}).sort(function(a,b){return b.cap-a.cap;});
    var counts={up:0,flat:0,down:0,missing:0};
    members.forEach(function(row){
      var rate=number(row.change_rate);
      counts[!isFinite(rate)?'missing':rate>0?'up':rate<0?'down':'flat']++;
    });
    var parent=parents&&parents[sector]||'';
    var family=parent?rows.filter(function(row){return parents[row.sector]===parent;}):[];
    // 상위 섹터에 이 업종뿐이면 같은 숫자가 두 번 나오므로 줄을 뺀다.
    if(family.length===members.length)parent='';
    return {sector:sector,members:members,counts:counts,rate:weightedRate(members),
      parent:parent,parentRate:parent?weightedRate(family):NaN};
  }
  function node(tag,className,text){
    var el=document.createElement(tag);if(className)el.className=className;if(text!=null)el.textContent=text;return el;
  }
  function fillCard(card,sector,code){
    var info=sectorSummary(active.rows,sector,active.parents),counts=info.counts;
    card.replaceChildren();
    if(info.parent){
      var parent=node('div','uh-card-parent',info.parent+' 섹터 ');
      parent.appendChild(node('b',toneOf(info.parentRate),pct(info.parentRate)));card.appendChild(parent);
    }
    var head=node('div','uh-card-head');
    head.append(node('strong','',sector),node('b',toneOf(info.rate),pct(info.rate)));card.appendChild(head);
    var holder=document.createElement('div');
    holder.innerHTML=global.NineUI&&global.NineUI.categoryBreadth?global.NineUI.categoryBreadth(info.members.map(function(row){return row.change_rate;})):'';
    var bar=holder.querySelector('.nine-breadth-bar');if(bar)card.appendChild(bar);
    var line=node('div','uh-card-counts',info.members.length+'종목 중 ');
    line.append(node('b','is-up',counts.up+'개 상승'),' · '+counts.flat+'개 보합 · ',node('b','is-down',counts.down+'개 하락'));
    if(counts.missing)line.append(' · '+counts.missing+'개 미확인');
    card.append(line,node('div','uh-card-title','시가총액 상위 '+Math.min(5,info.members.length)));
    var list=node('ol','uh-card-list'),pointed=null;
    info.members.forEach(function(row,index){
      var here=!!code&&row.code===code;if(here)pointed=row;
      if(index>4&&!here)return;
      var item=node('li',index>4?'is-extra':''),name=node('span','uh-card-name'),quote=node('span','uh-card-quote');
      var title=node('span','',row.name);if(here)title.append(' ',node('em','','가리킨 종목'));
      name.append(title,node('small','',row.symbol+' · '+(row.cap>0?'시총 ':'')+currency(active.market,row.cap)));
      quote.append(node('span','',price(active.market,row.price)),node('b',toneOf(number(row.change_rate)),pct(row.change_rate)));
      item.append(node('i','',String(index+1)),name,quote);list.appendChild(item);
    });
    card.appendChild(list);
    var notes=[label(active.market)+(active.market==='sp500'?' 표본':'')+' TOP100 안에서 집계 · 업종 등락률은 시총 가중 평균'];
    if(pointed){
      var state=[pointed.name,isCurrent(pointed)?'실시간 수신':pointed.lastSeen?'마지막 수신값':'조회값'];
      if(pointed.verification){
        state.push('업종 근거 '+(({R1:'사업 매출 비교',R2:'매출·이익 비교',B1:'주력 사업 자료',S1:'표준 업종 자료',P1:'잠정 분류',U1:'미확인'})[pointed.verification.decisionMethod]||'확인 중'));
        if(pointed.verification.reviewRequired)state.push('추가 확인 필요');
      }
      notes.push(state.join(' · '));
    }
    notes.forEach(function(text){card.appendChild(node('div','uh-card-note',text));});
  }
  function markSector(sector){
    active.panel.querySelectorAll('.uh-sector').forEach(function(el){el.classList.toggle('is-pointed',el.__uhSector===sector);});
  }
  function hideTip(){
    if(!active)return;
    active.hover=null;markSector(null);
    var tip=active.panel.querySelector('[data-uh-tip]');
    if(tip)tip.hidden=true;
  }
  function showTip(sector,code,x,y){
    var tip=active.panel.querySelector('[data-uh-tip]'),last=active.hover;
    if(!tip)return;
    active.hover={sector:sector,code:code,x:x,y:y};
    if(tip.hidden||!last||last.sector!==sector||last.code!==code){fillCard(tip,sector,code);markSector(sector);tip.hidden=false;}
    // 오른쪽에 자리가 없으면 커서 왼쪽에 둔다. 어느 쪽이든 화면 안에 맞춘다.
    var left=x+16+tip.offsetWidth+8<=global.innerWidth?x+16:x-16-tip.offsetWidth;
    tip.style.left=Math.max(8,Math.min(left,global.innerWidth-tip.offsetWidth-8))+'px';
    tip.style.top=Math.max(8,Math.min(y+16,global.innerHeight-tip.offsetHeight-8))+'px';
  }
  // 체결 때마다 칸을 새로 그려도 창이 꺼지지 않도록 칸이 아니라 지도 틀에서 듣는다.
  function wireTip(chart){
    function target(event){
      var area=event.target.closest&&event.target.closest('.uh-sector');
      var tile=event.target.closest&&event.target.closest('.uh-tile');
      return area&&chart.contains(area)?{sector:area.__uhSector,code:tile&&tile.__uhCode||null,el:tile||area}:null;
    }
    chart.addEventListener('pointermove',function(event){
      if(event.pointerType==='touch'||!active)return;
      var hit=target(event);
      if(hit)showTip(hit.sector,hit.code,event.clientX,event.clientY);else hideTip();
    });
    chart.addEventListener('pointerleave',hideTip);
    chart.addEventListener('focusin',function(event){
      var hit=target(event);if(!hit||!active||!event.target.matches(':focus-visible'))return;
      var rect=event.target.getBoundingClientRect();
      showTip(hit.sector,hit.code,rect.left+rect.width/2,rect.top+24);
    });
    chart.addEventListener('focusout',function(){if(!chart.__uhDrawing)hideTip();});
  }
  function selectSector(sector){
    if(!active)return;
    active.selectedSector=sector;hideTip();
    var table=active.panel.querySelector('[data-uh-rows]');if(table)table.replaceChildren();
    draw();
    var button=active.panel.querySelector('[data-uh-sector-current]');if(button)button.focus({preventScroll:true});
    var summary=active.panel.querySelector('[data-uh-summary]');
    if(summary&&!summary.hidden)summary.scrollIntoView({block:'center'});
  }
  function drawSectorNav(root){
    var nav=root.querySelector('[data-uh-sectors]');if(!nav)return;
    nav.replaceChildren();
    var names=Array.from(new Set(active.rows.map(function(row){return row.sector;})));
    ['전체 섹터'].concat(names).forEach(function(name,index){
      var value=index?name:null,button=document.createElement('button');button.type='button';button.textContent=name;
      button.setAttribute('aria-pressed',String(active.selectedSector===value));
      if(active.selectedSector===value)button.setAttribute('data-uh-sector-current','');
      button.addEventListener('click',function(){selectSector(value);});nav.appendChild(button);
    });
  }
  // 2026-12-24 사용자 지시: 칸이 작을수록 글자를 줄여 보여 주고, 7px로도 안 들어가는 칸만 비운다(마우스를 올리면 설명창).
  var measureContext=null;
  function emWidth(text){
    if(measureContext===null){
      var canvas=document.createElement('canvas');measureContext=canvas.getContext&&canvas.getContext('2d')||false;
      if(measureContext)measureContext.font='800 100px "Pretendard Variable",Pretendard,sans-serif';
    }
    return measureContext?measureContext.measureText(text).width/100:String(text).length*.95;
  }
  // 이름은 한 줄로만 쓴다(줄바꿈 금지). 칸이 작을수록 작게, 7px로도 한 줄에 안 들어가면 비운다.
  function fitTile(label,rate,w,h){
    var width=w-9,height=h-7,nameEm=emWidth(String(label)),rateEm=emWidth(rate);
    var cap=Math.max(8,Math.min(18,Math.sqrt(w*h)/9));
    var size=Math.floor(Math.min(cap,width/nameEm,height/1.12)*2)/2;
    if(!(size>=7))return null;
    var rateSize=Math.floor(Math.min(12,size*.85,width/rateEm,(height-size*1.12)/1.2));
    return {size:size,rate:rateSize>=7?rateSize:0};
  }
  function draw(){
    if(!active||!active.panel)return;
    var root=active.panel,chart=root.querySelector('[data-uh-tiles]'),tbody=root.querySelector('[data-uh-rows]');
    if(!chart||!tbody)return;
    var hover=active.hover,focused=chart.contains(document.activeElement)?document.activeElement:null;
    var focusCode=focused&&focused.__uhCode,focusSector=focused&&focused.parentNode.__uhSector;
    chart.__uhDrawing=true;
    chart.replaceChildren();
    var w=Math.max(300,Math.round(chart.clientWidth||root.clientWidth||720)),h=w<580?680:780;
    chart.style.height=h+'px';
    var groups={},rows=active.selectedSector?active.rows.filter(function(row){return row.sector===active.selectedSector;}):active.rows;
    drawSectorNav(root);
    rows.forEach(function(r){
      var sector=r.sector||'업종 미분류';
      (groups[sector]=groups[sector]||[]).push(r);
    });
    var areas=Object.keys(groups).map(function(key){
      return {sector:key,items:groups[key],cap:groups[key].reduce(function(sum,r){return sum+r.cap;},0)};
    }).sort(function(a,b){return b.cap-a.cap;});
    var layout=[];treemap(areas,0,0,w,h,layout);
    layout.forEach(function(group){
      var sector=group.item,space=document.createElement('section');
      space.className='uh-sector';space.__uhSector=sector.sector;
      Object.assign(space.style,{left:group.x.toFixed(1)+'px',top:group.y.toFixed(1)+'px',
        width:group.w.toFixed(1)+'px',height:group.h.toFixed(1)+'px'});
      var title=document.createElement('button');title.type='button';title.className='uh-sector-title';
      title.textContent=sector.sector+' ↗';title.setAttribute('aria-label',sector.sector+' 섹터만 보기');
      title.addEventListener('click',function(){selectSector(sector.sector);});space.appendChild(title);
      var head=group.h>=50?28:0;
      var cells=[];
      var items=sector.items.slice().sort(function(a,b){return b.cap-a.cap;});
      treemap(items,0,head,Math.max(group.w-3,1),Math.max(group.h-head-3,1),cells);
      cells.forEach(function(cell){
        var row=cell.item,up=number(row.change_rate),tile=document.createElement('a');
        tile.className='uh-tile '+(up>0?'uh-up':up<0?'uh-down':'uh-flat');
        tile.__uhCode=row.code;
        tile.href='/page/stock?view=quote&code='+encodeURIComponent(row.code);
        Object.assign(tile.style,{left:cell.x.toFixed(1)+'px',top:cell.y.toFixed(1)+'px',
          width:cell.w.toFixed(1)+'px',height:cell.h.toFixed(1)+'px'});
        tile.style.setProperty('--uh-strength',Math.round(Math.min(.68,Math.max(.25,Math.abs(up||0)/10))*100)+'%');
        var fullLabel=row.name+' '+pct(row.change_rate)+' '+currency(active.market,row.cap);
        tile.setAttribute('aria-label',row.sector+' · '+fullLabel+(active.selectedSector?' 종목분석 열기':' · 클릭하면 이 섹터만 보기'));
        tile.addEventListener('click',function(event){
          if(!active.selectedSector&&!event.ctrlKey&&!event.metaKey&&!event.shiftKey){event.preventDefault();selectSector(row.sector);}
        });
        var label=active.market==='sp500'?row.symbol:row.name;
        var fit=fitTile(label,pct(row.change_rate),cell.w,cell.h);
        if(fit){
          var title=document.createElement('strong');title.textContent=label;
          title.style.fontSize=fit.size+'px';
          tile.appendChild(title);
        }
        if(cell.w>75&&cell.h>63&&active.market==='sp500'){
          var name=document.createElement('span');name.className='uh-name';name.textContent=row.name;tile.appendChild(name);
        }
        if(fit&&fit.rate){
          var rate=document.createElement('b');rate.textContent=pct(row.change_rate);rate.style.fontSize=fit.rate+'px';tile.appendChild(rate);
        }
        if(cell.w>105&&cell.h>95){
          var cap=document.createElement('small');cap.textContent=currency(active.market,row.cap);tile.appendChild(cap);
        }
        space.appendChild(tile);
      });
      chart.appendChild(space);
    });
    if(focused)Array.from(chart.querySelectorAll('.uh-tile,.uh-sector-title')).some(function(el){
      if(el.__uhCode!==focusCode||el.parentNode.__uhSector!==focusSector)return false;
      el.focus({preventScroll:true});return true;
    });
    chart.__uhDrawing=false;
    active.hover=null;
    if(hover&&groups[hover.sector])showTip(hover.sector,hover.code,hover.x,hover.y);else hideTip();
    // 마우스가 없는 화면은 업종을 눌러 크게 볼 때 같은 정보를 지도 위에 펼쳐 둔다.
    var summary=root.querySelector('[data-uh-summary]');
    if(summary){
      summary.hidden=!(active.selectedSector&&global.matchMedia&&global.matchMedia('(hover: none)').matches);
      if(!summary.hidden)fillCard(summary,active.selectedSector,null);
    }
    drawTable(tbody, rows, active.market);
    var count=root.querySelector('[data-uh-count]');
    if(count)count.textContent=(active.selectedSector?active.selectedSector+' · ':label(active.market)+' · ')+rows.length+'종목 · '+(active.selectedSector?'선택한 섹터 내 시총 비중':areas.length+'개 섹터');
  }
  function drawTable(tbody, rows, market) {
    // Rows are cleared only when the market changes. Quotes update the existing
    // cells so the scroll position and focused stock link survive each redraw.
    rows.forEach(function (row, index) {
      var tr = tbody.rows[index];
      if (!tr) {
        tr = tbody.insertRow();
        var link = document.createElement('a');
        link.href = '/page/stock?view=quote&code=' + encodeURIComponent(row.code);
        link.textContent = row.symbol || row.code;
        tr.insertCell().appendChild(link);
        [row.name, row.sector, currency(market, row.cap)].forEach(function (value) {
          tr.insertCell().textContent = value;
        });
        for (var i = 0; i < 3; i++) tr.insertCell();
      }
      var rate = number(row.change_rate);
      var values = [price(market, row.price), pct(rate), isCurrent(row) ? 'WS 수신' : row.lastSeen ? '마지막 WS' : '조회값'];
      values.forEach(function (value, offset) {
        var cell = tr.cells[4 + offset];
        if (cell.textContent !== value) cell.textContent = value;
      });
      var rateClass = rate > 0 ? 'is-up' : rate < 0 ? 'is-down' : '';
      if (tr.cells[5].className !== rateClass) tr.cells[5].className = rateClass;
    });
  }
  function load(market){
    disconnect();
    var owner=active,id=++owner.seq;
    hideTip();owner.selectedSector=null;owner.market=market;owner.rows=[];owner.byCode={};owner.parents={};
    var chart=owner.panel.querySelector('[data-uh-tiles]');
    var table=owner.panel.querySelector('[data-uh-rows]');
    if(chart)chart.replaceChildren();if(table)table.replaceChildren();
    ['[data-uh-count]','[data-uh-source]','[data-uh-disclaimer]'].forEach(function(k){var el=owner.panel.querySelector(k);if(el)el.textContent='';});
    stateText(label(market)+' 시총순위 확인 중');
    var buttonWrap=owner.panel.querySelector('[data-uh-select]');
    if(buttonWrap)buttonWrap.querySelectorAll('button').forEach(function(b){
      b.classList.toggle('is-active',b.getAttribute('data-mkt')===market);
    });
    return Promise.all([
      global.NineHttp.json(API+'/market-board/sector-top20?market='+encodeURIComponent(market)+'&limit=100',{timeoutMs:26000}),
      market==='sp500' ? Promise.resolve(null) : global.NineAPI.industryMap()
    ]).then(function(results){
        var payload=results[0],industries=results[1];
        if(active!==owner||id!==owner.seq)return;
        var data=payload&&payload.data||payload;
        var raw=data&&data.rows;
        if(!Array.isArray(raw)||!raw.length)throw Error('시총순위 응답 없음');
        var seen={};
        owner.rows=raw.filter(function(r){
          var key=String(r.code||''),cap=number(r.market_cap);
          if(!key||seen[key]||!(cap>0))return false;
          seen[key]=true;return true;
        }).sort(function(a,b){return number(b.market_cap)-number(a.market_cap);}).slice(0,MAX).map(function(r){
          var info=industries && industries[String(r.code)]||{};
          return {code:String(r.code),symbol:String(r.symbol||r.code).replace(/^US:/,''),
            name:String(r.name_ko||r.name||r.symbol||r.code),sector:industries ? ((industries[String(r.code)]||{}).industry||'업종 미확인')
              : (SECTOR_KO[String(r.sector||'')]||String(r.sector||'업종 미분류')),
            verification:info.verification||null,
            cap:number(r.market_cap),price:number(r.price),change_rate:number(r.change_rate),lastSeen:0};
        });
        if(!owner.rows.length)throw Error('시총 정보 미제공');
        owner.parents=parentSectors(industries);
        owner.byCode={};owner.rows.forEach(function(r){owner.byCode[r.code]=r;});
        var source=owner.panel.querySelector('[data-uh-source]');
        if(source)source.textContent=(data.source||'KIS 시총순위')+' · '+(data.universe||'검증 가능한 조회 표본')+
          ' · 시총 '+(data.market_cap_unit||'단위 미확인')+
          ' · 서버 조회 '+(data.updated_at?new Date(data.updated_at*1000).toLocaleString('ko-KR'):'시각 미확인');
        if(source && market==='sp500' && data.sector_source) {
          var cite=document.createElement('a');
          cite.href=String(data.sector_source);
          cite.target='_blank';cite.rel='noopener noreferrer';
          cite.textContent=' · S&P 500 구성종목·GICS 섹터 원문(Wikipedia, CC BY-SA 4.0)';
          source.appendChild(cite);
        }
        var note=owner.panel.querySelector('[data-uh-disclaimer]');
        if(note)note.textContent=market==='sp500'
          ? 'S&P 500 편입 확인: Wikipedia 목록(GICS 섹터, CC BY-SA 4.0) · '+(data.membership_count||'?')+
            '개 편입 종목 명단과 KIS 거래소별 최대100개 조회 표본 교집합 중 최대100개. S&P 500 전체 시총순위나 공식 지수 가중치가 아닙니다.'
          : 'NAVER '+label(market)+' 보통주 시총순위 상위100(확인된 종목만). 사이트 공통 세부 섹터·시총 구역면적 기준, 시장 전체 종목 수와는 다릅니다.';
        if(note)note.textContent+=' 실제 확인 '+owner.rows.length+'/100종목. 면적은 시총, 색은 전일 대비 등락이며 실제 자금 유입·유출액은 아닙니다. WS는 시총 상위 최대20종목만 구독하며 나머지는 조회값입니다.';
        draw();connect();
      }).catch(function(e){
        if(active!==owner||id!==owner.seq)return;
        stateText(label(market)+' 섹터 지도 조회 실패');
        var error=owner.panel.querySelector('[data-uh-count]');
        if(error)error.textContent='확인된 순위 데이터가 없습니다. '+(e&&e.message||'서버 자료 오류');
      });
  }
  function init(panel,kind){
    if(!panel)return;
    disconnect();
    active={panel:panel,kind:kind||'sp500',market:kind==='domestic'?'kospi':/^(kospi|kosdaq)$/.test(kind)?kind:'sp500',
      seq:0,rows:[],byCode:{},parents:{},hover:null,socket:null,selectedSector:null};
    var domestic=kind==='domestic';
    // Only the dedicated stock TOP100 tabs have the separate-window action.
    var tab=panel.getAttribute('data-stocks-panel');
    var popout=/^(etf|kosdaq|us)$/.test(tab||'')
      ? '<a class="uh-popout" href="/page/stock?view=top&amp;heatmap='+tab+'" target="_blank" rel="noopener" aria-label="'+label(active.market)+' 히트맵 새 창으로 열기">새 창 ↗</a>' : '';
    var status='<span class="uh-status" data-uh-status role="status">준비 중</span>';
    panel.innerHTML='<section class="uh-panel">'
      +'<div class="uh-head"><div><h3>'+(domestic?'국내 시가총액 TOP100':/^(kospi|kosdaq)$/.test(kind)?label(kind)+' 시가총액 TOP100':'S&P 500 표본 시총 TOP100')+'</h3>'
      +'<p>섹터별 구역 · 종목 시총에 비례하는 면적 · 전일 대비 상승 빨강 / 하락 파랑</p></div>'
      +(popout?'<div class="uh-head-actions">'+popout+status+'</div>':status)+'</div>'
      +(domestic?'<div class="uh-filters" data-uh-select role="group" aria-label="국내 시장">'
        +'<button type="button" class="is-active" data-mkt="kospi">코스피 TOP100</button>'
        +'<button type="button" data-mkt="kosdaq">코스닥 TOP100</button></div>':'')
      +'<p class="uh-selection-help">구역이나 섹터명을 누르면 해당 업종만 크게 보고 업종 정보를 확인합니다. 선택 후 종목을 누르면 종목분석이 열립니다.</p>'
      +'<div class="uh-sector-nav" data-uh-sectors role="group" aria-label="섹터 선택"></div>'
      +'<div class="uh-count" data-uh-count aria-live="polite"></div>'
      +'<div class="uh-card uh-summary" data-uh-summary hidden></div>'
      +'<div class="uh-card uh-tooltip" data-uh-tip role="tooltip" hidden></div>'
      +'<div class="uh-tiles" data-uh-tiles aria-label="섹터별 시가총액 히트맵"></div>'
      +'<p class="uh-source" data-uh-source></p>'
      +'<p class="uh-disclaimer" data-uh-disclaimer></p>'
      +'<details class="uh-details"><summary>시가총액·섹터·수신상태 표 보기</summary>'
      +'<div class="uh-table-scroller" tabindex="0" role="region" aria-label="시가총액·섹터·수신상태 표"><table class="uh-table"><thead><tr><th>코드</th><th>회사</th><th>섹터</th><th>시가총액</th><th>가격</th><th>등락률</th><th>상태</th></tr></thead>'
      +'<tbody data-uh-rows></tbody></table></div></details></section>';
    if(domestic)panel.querySelector('[data-uh-select]').addEventListener('click',function(e){
      var b=e.target.closest('[data-mkt]');if(b&&visible())load(b.getAttribute('data-mkt'));
    });
    panel.addEventListener('keydown',function(event){if(event.key==='Escape'){hideTip();if(active&&active.panel===panel&&active.selectedSector)selectSector(null);}});
    wireTip(panel.querySelector('[data-uh-tiles]'));
    load(active.market);
  }
  document.addEventListener('visibilitychange',function(){
    if(document.hidden)disconnect();else if(visible())connect();
  });
  global.addEventListener('resize',function(){if(visible())scheduleDraw();});
  global.addEventListener('nineaccess:change',function(){disconnect();if(visible())connect();});
  // Keep the legacy export (the main page loader already refers to it).
  global.NineUsHeatmap={init:init,pause:pause,resume:function(){if(visible())connect();},
    sectorSummary:sectorSummary,parentSectors:parentSectors};
})(window);
