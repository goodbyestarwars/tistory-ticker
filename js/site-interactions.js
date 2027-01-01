/* Shared local-only carousel interactions. No data requests. (2026-12-05: 마우스 누름 꼬리 효과 제거) */
(function (global) {
  'use strict';
  if (global.SiteInteractions) return;
  // Controls and surfaces that own pointer gestures. Avoid
  // name-pattern selectors here: many ordinary cards and information panels
  // contain "chart" or "slider" in their class names without being interactive.
  var excluded = '[data-no-pointer-effect],[data-drag-ready],[draggable="true"],[role="scrollbar"],[role="slider"],[role="separator"],canvas,iframe,input,textarea,select,button,label,[contenteditable]:not([contenteditable="false"]),.ss-chart,.ss-lw-chart-root,.dmi-chart,.ff-chart-candle,.kf-chart,.ps-chart,.om-chart,.qi-card-chart,.umi-history-chart,.us-native-chart-mount,.ss-drawing-layer,.dmi-drawing-layer,.nc-drawing-layer';
  function isExcluded(target) { return !target || !target.closest || !!target.closest(excluded); }
  var carousels = new WeakMap();
  function carousel(section,options) {
    if(carousels.has(section))return carousels.get(section);
    var track=section.querySelector(options.track),previous=section.querySelector(options.previous),next=section.querySelector(options.next);
    if(!track||!previous||!next)return null;
    track.setAttribute('data-no-pointer-effect','');
    var progress=options.progress&&section.querySelector(options.progress),page=options.page&&section.querySelector(options.page);
    var drag=null,suppressClick=false,clearClick=0,frame=0;
    function sync() {
      var cards=Array.from(track.querySelectorAll(options.card)).filter(function(c){return !c.hidden;});
      var max=Math.max(0,track.scrollWidth-track.clientWidth);
      previous.disabled=max<=1||track.scrollLeft<=1;next.disabled=max<=1||track.scrollLeft>=max-1;
      if(progress){progress.disabled=max<=1;progress.value=max?Math.round(track.scrollLeft/max*1000):0;}
      if(page){
        var width=cards.length?cards[0].getBoundingClientRect().width:track.clientWidth;
        var gap=parseFloat(global.getComputedStyle(track).columnGap)||0;
        var per=Math.max(1,Math.floor((track.clientWidth+gap+1)/(width+gap)));
        var total=Math.ceil(cards.length/per),current=total?Math.min(total,Math.round(track.scrollLeft/((width+gap)*per))+1):0;
        if(max>1&&track.scrollLeft>=max-1)current=total;
        page.textContent=current+' / '+total;
      }
    }
    function requestSync(){if(!frame)frame=global.requestAnimationFrame(function(){frame=0;sync();});}
    function move(direction) {
      var card=Array.from(track.querySelectorAll(options.card)).find(function(c){return !c.hidden;});
      var gap=parseFloat(global.getComputedStyle(track).columnGap)||0;
      var step=card?card.getBoundingClientRect().width+gap:track.clientWidth;
      if(options.page)step*=Math.max(1,Math.floor((track.clientWidth+gap+1)/step));
      track.scrollBy({left:direction*step,behavior:global.matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth'});
    }
    previous.addEventListener('click',function(){move(-1);});next.addEventListener('click',function(){move(1);});
    if(progress)progress.addEventListener('input',function(){track.scrollLeft=Math.max(0,track.scrollWidth-track.clientWidth)*Number(progress.value)/1000;});
    track.addEventListener('scroll',requestSync,{passive:true});
    track.addEventListener('keydown',function(event) {
      if(!['ArrowLeft','ArrowRight'].includes(event.key)||event.target.closest('input,textarea,select'))return;
      event.preventDefault();move(event.key==='ArrowLeft'?-1:1);
    });
    track.addEventListener('pointerdown',function(event) {
      if(event.pointerType!=='mouse'||event.button!==0||event.target.closest('button,input'))return;
      global.clearTimeout(clearClick);suppressClick=false;
      drag={id:event.pointerId,x:event.clientX,scroll:track.scrollLeft,moved:false};
    });
    track.addEventListener('pointermove',function(event) {
      if(!drag||drag.id!==event.pointerId)return;
      if(!(event.buttons&1)){finishDrag();return;}
      var delta=event.clientX-drag.x;
      if(!drag.moved&&Math.abs(delta)>6){drag.moved=true;track.setPointerCapture(event.pointerId);track.classList.add('is-dragging');}
      if(drag.moved){event.preventDefault();track.scrollLeft=drag.scroll-delta;}
    });
    function finishDrag(){
      if(!drag)return;
      var completed=drag;drag=null;suppressClick=completed.moved;
      if(track.hasPointerCapture(completed.id))track.releasePointerCapture(completed.id);
      track.classList.remove('is-dragging');
      clearClick=global.setTimeout(function(){suppressClick=false;},0);
    }
    track.addEventListener('pointerup',finishDrag);track.addEventListener('pointercancel',finishDrag);
    track.addEventListener('lostpointercapture',finishDrag);
    track.addEventListener('pointerleave',function(){if(drag&&!drag.moved)finishDrag();});
    // Per-widget global listeners are removed when its report DOM is replaced.
    global.addEventListener('pointerup',finishDrag);global.addEventListener('blur',finishDrag);
    track.addEventListener('click',function(event){if(suppressClick){suppressClick=false;event.preventDefault();event.stopPropagation();}},true);
    track.addEventListener('dragstart',function(event){event.preventDefault();});
    var resize=global.ResizeObserver?new ResizeObserver(requestSync):null;
    if(resize)resize.observe(track);else global.addEventListener('resize',requestSync);
    var changes=new MutationObserver(function(){track.scrollLeft=0;requestSync();});
    changes.observe(track,{subtree:true,attributes:true,attributeFilter:['hidden']});
    var api={refresh:requestSync,destroy:function(){
      finishDrag();global.clearTimeout(clearClick);global.cancelAnimationFrame(frame);
      global.removeEventListener('pointerup',finishDrag);global.removeEventListener('blur',finishDrag);
      global.removeEventListener('resize',requestSync);if(resize)resize.disconnect();changes.disconnect();carousels.delete(section);
    }};
    carousels.set(section,api);sync();return api;
  }
  /* 표 칸 너비 조절(2026-12-31 사용자 지시, 엑셀 방식): 제목 칸 오른쪽 경계를 끌면 그 칸만 넓어지거나 좁아지고 표 전체 폭이 함께 변한다.
   * 직접 줄인 칸만 글자가 잘리고, 손대지 않은 칸은 지금 너비를 지키다가 값이 길어지면 스스로 넓어진다(시세가 잘려 보이지 않게).
   * 경계를 두 번 누르면 그 칸이 기본 너비로 돌아간다. 칸 구성이 같은 표끼리 너비를 함께 쓰고 브라우저(storageKey)에 저장한다.
   * 제목 줄을 다시 그린 뒤에는 같은 인자로 다시 부르면 된다. 칸이 몇 개만 보이는 휴대폰 폭에서는 쓰지 않는다. */
  var COLUMN_MIN=44,columnTables=0,wideScreen=global.matchMedia?global.matchMedia('(min-width: 721px)'):null;
  // 이 이름으로 저장한 칸 너비가 하나라도 있는지. 바뀔 때마다 window에 'column-sizes-change'를 알린다.
  function hasColumnSizes(storageKey){
    try{return Object.keys(JSON.parse(global.localStorage.getItem(storageKey))||{}).length>0;}catch(error){return false;}
  }
  function columnsChanged(storageKey){
    if(global.dispatchEvent&&global.CustomEvent)global.dispatchEvent(new global.CustomEvent('column-sizes-change',{detail:storageKey}));
  }
  // 같은 이름을 쓰는 표의 칸 너비를 모두 기본값으로(지금 안 보이는 표의 저장값 포함).
  function resetColumns(storageKey){
    try{global.localStorage.removeItem(storageKey);}catch(error){/* 저장소를 못 쓰면 지울 값도 없다 */}
    Array.prototype.forEach.call(document.querySelectorAll('table[data-col-sizes]'),function(table){
      if(table._columnKey===storageKey)table._applyColumnSizes();
    });
    columnsChanged(storageKey);
  }
  function resizableColumns(table,storageKey) {
    var row=table&&table.tHead&&table.tHead.rows[0];
    if(!row)return;
    var cells=Array.prototype.slice.call(row.cells);
    var signature=cells.map(function(cell){return cell.getAttribute('data-field')||cell.textContent.trim();}).join('|');
    function readAll(){try{return JSON.parse(global.localStorage.getItem(storageKey))||{};}catch(error){return {};}}
    // sizes: 칸마다 [너비, 직접 조절했으면 1]
    function save(sizes){
      var all=readAll();
      if(sizes)all[signature]=sizes.map(function(size){return [Math.ceil(size[0]),size[1]];});else delete all[signature];
      try{global.localStorage.setItem(storageKey,JSON.stringify(all));}catch(error){/* 저장 못 해도 이번 화면에는 적용된다 */}
      columnsChanged(storageKey);
    }
    function saved(){
      var sizes=readAll()[signature];
      return Array.isArray(sizes)&&sizes.length===cells.length&&sizes.every(function(size){return Array.isArray(size)&&size[0]>=0&&size[0]<5000;})?sizes:null;
    }
    function apply(sizes){
      var style=table._columnStyle,base;
      if(!sizes||(wideScreen&&!wideScreen.matches)){
        if(style)style.textContent='';
        return;
      }
      if(!style){
        style=table._columnStyle=document.createElement('style');
        table.setAttribute('data-col-sizes',String(++columnTables));
        table.parentNode.appendChild(style);
      }
      // 줄은 시세가 올 때마다 다시 그려지므로 칸마다 쓰지 않고 규칙으로 건다. :not(#_)은 화면별 표 규칙보다 앞서게 하는 용도다.
      base='table[data-col-sizes="'+table.getAttribute('data-col-sizes')+'"]:not(#_):not(#_):not(#_)';
      style.textContent=base+'{width:max-content;min-width:0;table-layout:auto}'+sizes.map(function(size,i){
        var width=size[0]+'px';
        return base+' tr>:nth-child('+(i+1)+'):not([colspan]){min-width:'+width+(size[1]?';width:'+width+';max-width:'+width+';overflow:hidden;text-overflow:ellipsis':'')+'}';
      }).join('');
    }
    // 화면 배율(zoom)이 걸려 있으면 마우스 이동 거리와 CSS 픽셀이 다르다.
    function scale(){return table.offsetWidth?table.getBoundingClientRect().width/table.offsetWidth||1:1;}
    function measure(){
      var k=scale(),before=saved();
      return cells.map(function(cell,i){return [cell.getBoundingClientRect().width/k,before&&before[i][1]?1:0];});
    }
    function resized(from,index,delta){var next=from.slice();next[index]=[Math.max(COLUMN_MIN,from[index][0]+delta),1];return next;}
    // 그 칸만 기본값으로. 조절한 칸이 하나도 남지 않으면 표 전체가 원래 모양이다.
    function reset(index){
      var sizes=saved();
      if(sizes){sizes[index]=[0,0];if(!sizes.some(function(size){return size[1];}))sizes=null;}
      save(sizes);apply(sizes);
    }
    cells.forEach(function(cell,index){
      if(cell.querySelector('.col-size-handle'))return;
      var handle=document.createElement('i'),drag=null;
      handle.className='col-size-handle';handle.title='끌어서 칸 너비 조절 · 두 번 누르면 기본값';
      handle.setAttribute('role','separator');handle.setAttribute('aria-orientation','vertical');handle.setAttribute('tabindex','0');
      handle.setAttribute('aria-label',cell.textContent.trim()+' 칸 너비');
      handle.addEventListener('pointerdown',function(event){
        if(event.button>0)return;
        drag={id:event.pointerId,x:event.clientX,scale:scale(),from:measure(),now:null};
        handle.classList.add('is-dragging');
        if(handle.setPointerCapture)handle.setPointerCapture(event.pointerId);
        event.preventDefault();event.stopPropagation();
      });
      handle.addEventListener('pointermove',function(event){
        if(!drag||event.pointerId!==drag.id||(!drag.now&&Math.abs(event.clientX-drag.x)<3))return;
        drag.now=resized(drag.from,index,(event.clientX-drag.x)/drag.scale);
        apply(drag.now);
      });
      function stop(event){
        if(!drag||event.pointerId!==drag.id)return;
        handle.classList.remove('is-dragging');
        if(drag.now)save(drag.now);
        drag=null;
      }
      handle.addEventListener('pointerup',stop);handle.addEventListener('pointercancel',stop);
      handle.addEventListener('click',function(event){event.stopPropagation();});
      handle.addEventListener('dblclick',function(event){event.stopPropagation();reset(index);});
      handle.addEventListener('keydown',function(event){
        var step=event.key==='ArrowLeft'?-12:event.key==='ArrowRight'?12:0,next;
        if(!step&&event.key!=='Enter')return;
        if(step){next=resized(measure(),index,step);save(next);apply(next);}else reset(index);
        event.preventDefault();event.stopPropagation();
      });
      cell.appendChild(handle);
    });
    table._columnKey=storageKey;
    table._applyColumnSizes=function(){apply(saved());};
    if(wideScreen&&wideScreen.addEventListener&&!table._columnSizeWatch){
      table._columnSizeWatch=function(){if(document.contains(table))table._applyColumnSizes();else wideScreen.removeEventListener('change',table._columnSizeWatch);};
      wideScreen.addEventListener('change',table._columnSizeWatch);
    }
    table._applyColumnSizes();
  }
  global.SiteInteractions={carousel:carousel,isExcluded:isExcluded,resizableColumns:resizableColumns,resetColumns:resetColumns,hasColumnSizes:hasColumnSizes};
})(window);
