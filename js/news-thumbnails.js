/* Shared article previews: visible news only; original rows/links/events preserved. */
(function (global) {
  'use strict';
  if (global.NineNewsThumbnails || !global.NineHttp || !global.NineUI) return;
  var selector = 'a.hen-regular, a.hen-breaking-row, a.mn-row, a.ss-news-item, a.cm-news-item, a.wd-news-title, article.sn-news-timeline-event[data-news-url]';
  var seen = new WeakSet(), jobs = [], active = 0, pending = new Map(), memo = new Map(), timer, saveTimer, flushTimer;
  var API = 'https://goodbyestar.cloud/', BATCH = 6, batchOff = false;
  var CACHE_KEY = 'nine_news_previews_v2', CACHE_LIMIT = 256, OK_TTL = 6 * 60 * 60 * 1000, MISS_TTL = 30 * 60 * 1000;
  var base = (global.NineAsset && global.NineAsset.base) || 'https://goodbyestarwars.github.io/tistory-ticker/';
  var styleReady = global.NineUI.loadStyle(base + 'css/news-thumbnails.css').then(function () { return true; }, function () { return false; });

  function safe(value) {
    var url = global.NineUI.safeUrl(value);
    if (!url) return '';
    try {
      var host = new URL(url).hostname;
      if (/^(localhost|127\.|10\.|192\.168\.|169\.254\.|\[|0\.)/i.test(host) || /^172\.(1[6-9]|2\d|3[01])\./.test(host)) return '';
      return url;
    } catch (_) { return ''; }
  }
  // Public article metadata only. Session cache survives page refresh/navigation,
  // but does not retain a user's browsing data across browser sessions.
  try {
    var saved = JSON.parse(global.sessionStorage.getItem(CACHE_KEY) || '[]');
    if (Array.isArray(saved)) saved.slice(-CACHE_LIMIT).forEach(function (entry) {
      if (!Array.isArray(entry) || !safe(entry[0]) || !entry[1] || entry[1].expires <= Date.now()) return;
      var image = entry[1].image ? safe(entry[1].image) : '';
      if (entry[1].image && !image) return;
      memo.set(entry[0], {image:image, expires:entry[1].expires});
    });
  } catch (_) {}
  function save() {
    if (saveTimer) return;
    saveTimer = setTimeout(function () {
      saveTimer = null;
      try { global.sessionStorage.setItem(CACHE_KEY, JSON.stringify(Array.from(memo.entries()).filter(function (entry) { return entry[1].expires > Date.now(); }))); } catch (_) {}
    }, 100);
  }
  function remember(url, data) {
    if (!data || (data.status !== 'ok' && data.status !== 'unavailable')) return;
    var image = data.image ? safe(data.image) : '';
    if (data.image && !image) return;
    memo.delete(url);
    memo.set(url, {image:image, expires:Date.now() + (image ? OK_TTL : MISS_TTL)});
    while (memo.size > CACHE_LIMIT) memo.delete(memo.keys().next().value);
    save();
  }
  function finish(job, data) {
    remember(job.url, data);
    pending.delete(job.url);
    job.resolve(data);
  }
  function single(job) {
    return global.NineHttp.json(API + 'news-image?url=' + encodeURIComponent(job.url), { timeoutMs: 12000 })
      .then(function (reply) { finish(job, reply && (reply.data || reply)); }, function () { finish(job, null); });
  }
  // One request carries several visible articles; the server looks them up in
  // parallel. Falls back to per-article requests if the batch route is missing.
  function batch(group) {
    var query = group.map(function (job) { return 'u=' + encodeURIComponent(job.url); }).join('&');
    return global.NineHttp.json(API + 'news-images?' + query, { timeoutMs: 12000 }).then(function (reply) {
      var items = reply && (reply.data || reply) && (reply.data || reply).items;
      if (!Array.isArray(items)) throw new Error('batch unavailable');
      var byUrl = {};
      items.forEach(function (item) { if (item && item.url) byUrl[item.url] = item; });
      group.forEach(function (job) { finish(job, byUrl[job.url] || null); });
    }, function () {
      batchOff = true;
      return Promise.all(group.map(single));
    });
  }
  function pump() {
    while (active < (batchOff ? 3 : 2) && jobs.length) {
      var group = [];
      while (jobs.length && group.length < (batchOff ? 1 : BATCH)) {
        var job = jobs.shift();
        // Switching markets or refreshing a list must not delay new visible rows
        // behind metadata requests for detached articles.
        if (!Array.from(job.rows).some(function (row) { return row.isConnected; })) {
          pending.delete(job.url);
          job.resolve(null);
          continue;
        }
        group.push(job);
      }
      if (!group.length) break;
      active++;
      (batchOff ? single(group[0]) : batch(group)).then(function () { active--; pump(); });
    }
  }
  function queue() {
    // Collect rows revealed in the same frame/scroll into one batch.
    if (flushTimer) return;
    flushTimer = setTimeout(function () { flushTimer = null; pump(); }, 30);
  }
  function lookup(url, row) {
    var cached = memo.get(url);
    if (cached && cached.expires > Date.now()) return Promise.resolve(cached);
    if (cached) memo.delete(url);
    var job = pending.get(url);
    if (job) { job.rows.add(row); return job.promise; }
    job = {url:url, rows:new Set([row])};
    job.promise = new Promise(function (resolve) { job.resolve = resolve; });
    pending.set(url, job);
    jobs.push(job);
    queue();
    return job.promise;
  }
  function attach(row, source) {
    source = safe(source);
    if (!source || !row.isConnected) return;
    var body = row.querySelector('.app-news-body, .mn-row-body') || row;
    if (row.querySelector('.nine-news-thumb')) return;
    var image = new Image();
    image.className = 'nine-news-thumb'; image.alt = '';
    image.width = 104; image.height = 68; image.decoding = 'async'; image.referrerPolicy = 'no-referrer';
    // 사진이 오기 전에 자리를 먼저 잡아 글자가 밀리지 않게 한다. 실패하면 자리를 없앤다.
    image.onerror = function () { image.remove(); };
    styleReady.then(function (ready) {
      if (!ready || !row.isConnected || row.querySelector('.nine-news-thumb')) return;
      var copy = body;
      if (body === row) {
        copy = document.createElement('span'); copy.className = 'nine-news-copy';
        while (body.firstChild) copy.appendChild(body.firstChild);
        body.appendChild(image); body.appendChild(copy); body.classList.add('nine-news-illustrated');
      } else {
        // Preserve direct-child title/metadata selectors and their inherited styles.
        var wrap = document.createElement('div'); wrap.className = 'nine-news-illustrated';
        body.parentNode.insertBefore(wrap, body);
        wrap.appendChild(image); wrap.appendChild(body); body.classList.add('nine-news-copy');
      }
      if (row.classList.contains('mn-row')) {
        var badge = row.querySelector('.mn-market'), meta = copy.querySelector('.mn-row-meta');
        if (badge && meta) meta.insertBefore(badge, meta.firstChild);
        row.classList.add('nine-news-main');
      }
    });
    image.src = source;
  }
  function load(row, retried) {
    var supplied = safe(row.getAttribute('data-news-image'));
    if (supplied) { attach(row, supplied); return; }
    var url = safe(row.getAttribute('data-news-url') || row.getAttribute('href'));
    if (!url) return;
    lookup(url, row).then(function (reply) {
      var data = reply && (reply.data || reply);
      if (data && data.image) attach(row, data.image);
      else if (data && data.status === 'busy' && !retried && row.isConnected) {
        setTimeout(function () { if (row.isConnected) load(row, true); }, 1500);
      }
    });
  }
  var visible = global.IntersectionObserver ? new IntersectionObserver(function (entries) {
    entries.forEach(function (entry) { if (entry.isIntersecting) { visible.unobserve(entry.target); load(entry.target); } });
  }, {rootMargin:'480px'}) : null;
  function scan() {
    document.querySelectorAll(selector).forEach(function (row) {
      if (seen.has(row)) return;
      seen.add(row);
      var kind = row.querySelector('.app-news-type');
      if (kind && /공시|공식/.test(kind.textContent)) return;
      if (visible) visible.observe(row); else load(row);
    });
  }
  function schedule() { if (!timer) timer = setTimeout(function () { timer = null; scan(); }, 120); }
  global.NineNewsThumbnails = {scan:scan};
  var changes = new MutationObserver(schedule);
  changes.observe(document.documentElement, {childList:true, subtree:true});
  scan();
})(window);
