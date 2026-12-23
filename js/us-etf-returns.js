/* 주요 미국 ETF 수익률 표 (2026-12-24 홈 대시보드 → 시장지표 > 글로벌 시장지표).
 * 일봉 수익률은 /us-etf-returns, '지금' 열은 정규장이면 같은 응답의 KIS 현재가, 그 밖에는 /futures 의 ETF 현재가를
 * 직전 종가와 비교한다. 관측이 그 종가 이후가 아니거나 30분 넘게 오래되면 '–'(0으로 꾸미지 않음). */
(function (global) {
  'use strict';
  var API = 'https://goodbyestar.cloud';
  var REFRESH_MS = 60000;
  var timer = null;

  function esc(v) { return global.NineUI.escapeHtml(v == null ? '' : v); }
  function pct(v) { return global.NineUI.signedPercent(v); }
  function tone(v) { return v > 0 ? 'om-pos' : v < 0 ? 'om-neg' : 'om-zero'; }

  function shell() {
    return '<div class="om-cat-head"><span class="om-cat-label">주요 미국 ETF 수익률</span>'
      + '<div class="om-cat-hint" data-etf-meta>1일 · 1개월 · 3개월 · 6개월 · 연초 이후</div></div>'
      + '<div class="om-etf-wrap"><table class="hmb-etf-table om-etf-table" aria-label="주요 미국 ETF 수익률 비교">'
      + '<thead><tr><th scope="col">ETF</th><th scope="col" title="직전 미국 종가 대비 현재(정규장·시간외) 관측 등락률">지금</th>'
      + '<th scope="col">1일</th><th scope="col">1개월</th><th scope="col">3개월</th><th scope="col">6개월</th><th scope="col">YTD</th></tr></thead>'
      + '<tbody></tbody></table></div>';
  }

  function setNow(cell, rate, title) {
    var ok = Number.isFinite(rate);
    cell.textContent = ok ? pct(Math.round(rate * 100) / 100) : '–';
    cell.className = ok ? tone(rate) : 'om-zero';
    if (ok) cell.title = title; else cell.removeAttribute('title');
  }

  function fillFromQuotes(box, items, quotes) {
    var bySymbol = {};
    quotes.forEach(function (q) { bySymbol[q.symbol] = q; });
    items.forEach(function (it) {
      var cell = box.querySelector('[data-etf-now="' + it.symbol + '"]');
      if (!cell) return;
      var q = bySymbol[it.symbol];
      var price = q ? Number(q.price) : NaN, at = q ? Date.parse(q.source_at) : NaN, base = Number(it.close);
      var ok = base > 0 && price > 0 && at > Date.parse(it.date + 'T20:00:00Z') && Date.now() - at < 1800000;
      setNow(cell, ok ? (price / base - 1) * 100 : NaN, it.date + ' 종가 ' + base + ' 대비 · 현재 ' + price);
    });
  }

  function render(box, data) {
    var items = data.items;
    box.querySelector('tbody').innerHTML = items.map(function (it) {
      var title = (it.symbol || '') + ' ' + (it.name || '') + ' · 1주 ' + pct(it.return1w);
      return '<tr title="' + esc(title) + '"><td><span class="hmb-etf-name"><b>' + esc(it.symbol) + '</b><span>' + esc(it.name) + '</span></span></td>'
        + '<td class="om-zero" data-etf-now="' + esc(it.symbol) + '">–</td>'
        + [it.return1d, it.return1m, it.return3m, it.return6m, it.returnYtd].map(function (v) {
          return '<td class="' + tone(v) + '">' + pct(v) + '</td>';
        }).join('') + '</tr>';
    }).join('');
    if (data.date) {
      box.querySelector('[data-etf-meta]').textContent = data.date.slice(5).replace('-', '.')
        + (data.live ? ' 미국 장중' : ' 미국 종가' + (data.final === false ? '(잠정)' : '')) + ' · 1일 · 1개월 · 3개월 · 6개월 · 연초 이후';
    }
    box.hidden = false;
  }

  function load(box, state) {
    var stale = !state.data || Date.now() - state.at >= (state.data.live ? 55000 : 600000);
    var job = !stale ? Promise.resolve(state.data) : global.NineHttp.json(API + '/us-etf-returns').then(function (env) {
      var data = env && env.data ? env.data : env;
      if (!data || !data.items || !data.items.length) return state.data;
      state.data = data; state.at = Date.now();
      render(box, data);
      return data;
    });
    return job.then(function (data) {
      if (!data) return;
      if (data.live) {
        data.items.forEach(function (it) {
          var cell = box.querySelector('[data-etf-now="' + it.symbol + '"]');
          if (cell && it.now) setNow(cell, Number(it.now.rate), '정규장 KIS 현재가 ' + it.now.price + ' · 전일 종가 대비(지연 가능)');
        });
        return;
      }
      var symbols = data.items.map(function (it) { return it.symbol; }).join(',');
      return global.NineHttp.json(API + '/futures?days=5&symbols=' + encodeURIComponent(symbols)).then(function (json) {
        fillFromQuotes(box, data.items, json && json.data || []);
      });
    }).catch(function () { /* 받은 표는 유지하고, 처음부터 실패하면 칸을 숨긴 채 둔다. */ });
  }

  function mount(box) {
    if (!box) return;
    if (timer) clearInterval(timer);
    box.innerHTML = shell();
    var state = { data: null, at: 0 };
    load(box, state);
    timer = setInterval(function () {
      if (!document.body.contains(box)) { clearInterval(timer); return; }
      if (document.hidden || box.closest('.mi-panel[hidden]')) return;
      load(box, state);
    }, REFRESH_MS);
  }

  global.UsEtfReturns = { mount: mount };
})(window);
