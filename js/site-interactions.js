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
  // 실물 선택기(tc-pick): 글자가 아니라 손잡이를 누르면 다음 눈금의 기존 버튼을 대신 누른다(끝이면 처음으로).
  if(global.document&&global.document.addEventListener)global.document.addEventListener('click',function(event){
    var pick=event.target;
    if(!pick||!pick.classList||!pick.classList.contains('tc-pick'))return;
    var buttons=Array.from(pick.children).filter(function(b){return b.tagName==='BUTTON'&&!b.disabled;});
    var current=buttons.findIndex(function(b){return b.getAttribute('aria-pressed')==='true';});
    if(buttons.length>1)buttons[(current+1)%buttons.length].click();
  });
  global.SiteInteractions={carousel:carousel,isExcluded:isExcluded};
})(window);
