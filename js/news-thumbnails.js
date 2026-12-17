/* Shared article previews: visible news only; original rows/links/events preserved. */
(function (global) {
  'use strict';
  if (global.NineNewsThumbnails || !global.NineHttp || !global.NineUI) return;
  var selector = 'a.hen-regular, a.hen-breaking-row, a.mn-row, a.ss-news-item, a.cm-news-item, a.wd-news-title, article.sn-news-timeline-event[data-news-url]';
  var seen = new WeakSet(), jobs = [], active = 0, memo = new Map(), timer;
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
  function pump() {
    while (active < 3 && jobs.length) {
      active++;
      var job = jobs.shift();
      global.NineHttp.json('https://goodbyestar.cloud/news-image?url=' + encodeURIComponent(job.url), { timeoutMs: 12000 })
        .then(job.resolve, function () { job.resolve(null); })
        .then(function () { active--; pump(); });
    }
  }
  function lookup(url) {
    if (!memo.has(url)) {
      memo.set(url, new Promise(function (resolve) { jobs.push({url:url, resolve:resolve}); }));
      if (memo.size > 512) memo.delete(memo.keys().next().value);
      pump();
    }
    return memo.get(url);
  }
  function attach(row, source) {
    source = safe(source);
    if (!source || !row.isConnected) return;
    var body = row.querySelector('.app-news-body, .mn-row-body') || row;
    if (row.querySelector('.nine-news-thumb')) return;
    var image = new Image();
    image.className = 'nine-news-thumb'; image.alt = '';
    image.width = 104; image.height = 68; image.decoding = 'async'; image.referrerPolicy = 'no-referrer';
    image.onload = function () {
      if (!row.isConnected || row.querySelector('.nine-news-thumb')) return;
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
    };
    styleReady.then(function (ready) { if (ready) image.src = source; }); // Failure leaves the original text row untouched.
  }
  function load(row) {
    var supplied = safe(row.getAttribute('data-news-image'));
    if (supplied) { attach(row, supplied); return; }
    var url = safe(row.getAttribute('data-news-url') || row.getAttribute('href'));
    if (!url) return;
    lookup(url).then(function (reply) {
      var data = reply && (reply.data || reply);
      if (data && data.image) attach(row, data.image);
    });
  }
  var visible = global.IntersectionObserver ? new IntersectionObserver(function (entries) {
    entries.forEach(function (entry) { if (entry.isIntersecting) { visible.unobserve(entry.target); load(entry.target); } });
  }, {rootMargin:'120px'}) : null;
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
