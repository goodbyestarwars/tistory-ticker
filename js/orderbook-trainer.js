// Local teaching scenarios. No quote subscription, account or order transport.
(function () {
  'use strict';
  var panel = document.getElementById('obTrainer');
  if (!panel) return;
  var scenario = panel.querySelector('select');
  var scenarios = ['얇은 호가', '두꺼운 호가', '매도벽 소진', '매수벽 취소', '잔량 재충전',
    '호가 역상 · 상승 사례', '호가 역상 · 하락 반례', '같은 잔량과 다른 거래량', '체결과 취소', '호가 공백'];
  scenarios.forEach(label => scenario.add(new Option(label, label)));
  var asks, bids, dailyVolume, step;

  function reset() {
    var idx = scenario.selectedIndex;
    var unit = idx === 1 ? 500 : 10;
    asks = Array.from({length:10}, (_,i)=>({price:10000+i*(idx===9?100:10),qty:unit}));
    bids = Array.from({length:10}, (_,i)=>({price:9990-i*10,qty:unit}));
    if ([2,4,5,6].includes(idx)) asks[0].qty = 300;
    if (idx===3) bids[0].qty = 300;
    dailyVolume=100000;
    step=0;
    display('교육용 가상 호가입니다. 처음 상태에서 결과를 예상해 보세요.');
  }
  function display(message) {
    var fmt = n=>n.toLocaleString('ko-KR',{maximumFractionDigits:2});
    var rows = asks.map((a,i)=>'<tr><td>'+fmt(a.price)+'</td><td>'+fmt(a.qty)+'</td><td>'+fmt(bids[i].price)+'</td><td>'+fmt(bids[i].qty)+'</td></tr>').join('');
    panel.querySelector('[data-lab-book]').innerHTML='<table class="learn-table"><thead><tr><th>매도 원</th><th>잔량 주</th><th>매수 원</th><th>잔량 주</th></tr></thead><tbody>'+rows+'</tbody></table>';
    var total=asks.reduce((s,r)=>s+r.qty,0);
    panel.querySelector('[data-lab-log]').textContent=message+' 매도 표시 '+fmt(total)+'주 / 당일 누적 '+fmt(dailyVolume)+'주 = '+fmt(100*total/dailyVolume)+'%.';
  }
  function fill(buy,budget) {
    var levels=buy?asks:bids;
    var r=window.OrderBook.sweepOrderAmount(levels,buy,budget);
    if (!r || !r.qty) return '보이는 호가에서 체결 가능한 정수 수량이 없습니다.';
    var remaining=r.qty;
    levels.forEach(level=>{
      var qty=Math.min(level.qty,remaining);
      level.qty-=qty;
      remaining-=qty;
    });
    dailyVolume+=r.qty;
    return '가상 '+(buy?'매수':'매도')+' '+r.qty+'주 · '+r.moved+'단계 소진 · 평균 '+r.average.toFixed(2)+'원 · 마지막 '+r.last+'원 · 잔액 '+r.left+'원.';
  }
  scenario.addEventListener('change',reset);
  panel.addEventListener('click',function(e){
    var action=e.target.dataset.lab;
    if (!action) return;
    var budget=Number(panel.querySelector('input').value);
    if (action==='reset') return reset();
    if (action==='buy' || action==='sell') {
      return display(Number.isSafeInteger(budget) && budget>0 ? fill(action==='buy',budget) : '양의 정수 금액을 입력하세요.');
    }
    var idx=scenario.selectedIndex, message;
    if (idx===3) {
      message='최우선 매수 '+bids[0].qty+'주 취소. 체결량 변화는 0주입니다.';
      bids[0].qty=0;
    } else if (idx===4) {
      message=fill(true,1000000)+' 같은 매도가에 신규 100주를 추가했습니다.';
      asks[0].qty+=100;
    } else if (idx===7) {
      dailyVolume=dailyVolume===100000?1000000:100000;
      message='동일한 잔량을 가진 다른 가상 종목으로 전환했습니다.';
    } else if (idx===8 && step%2===0) {
      var first=asks.find(r=>r.qty>0);
      if (first) first.qty-=Math.min(5,first.qty);
      message='매도 잔량에서 최대 5주 취소. 누적 체결량을 확인하세요.';
    } else {
      var buy=idx!==6;
      var amount=idx===2?3000000:idx===5?3100000:idx===6?200000:idx===8?50000:1000000;
      message=fill(buy,amount);
    }
    step++;
    display(message);
  });
  reset();
})();
