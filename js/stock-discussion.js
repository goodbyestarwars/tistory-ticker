(function () {
  'use strict';

  var root = document.querySelector('[data-market-discussion]');
  if (!root) return;
  document.title = 'PC통신';

  var input = root.querySelector('#discussionStockInput');
  var current = root.querySelector('[data-discussion-current]');
  var count = root.querySelector('[data-discussion-count]');
  var entries = Array.prototype.slice.call(root.querySelectorAll('[data-discussion-entry]'));
  var buttons = Array.prototype.slice.call(root.querySelectorAll('[data-discussion-stock]'));
  var names = Object.assign(Object.create(null), { '005930': '삼성전자', '000660': 'SK하이닉스', '042660': '한화오션' });
  var stockPanel = window.StockSearchPanel;
  var stocks = [];
  var domesticCode = /^[0-9][0-9A-Z]{5}$/;
  var navigation = 0;
  var catalogLoaded = !!window.KRX_MAP;
  var suggestionBox = document.createElement('ul');
  suggestionBox.className = 'discussion-stock-suggest';
  suggestionBox.setAttribute('role', 'listbox');
  var inputWrap = input.parentNode;
  if (!inputWrap.classList.contains('discussion-stock-input-wrap')) {
    inputWrap = document.createElement('div');
    inputWrap.className = 'discussion-stock-input-wrap';
    input.parentNode.insertBefore(inputWrap, input);
    inputWrap.appendChild(input);
  }
  inputWrap.appendChild(suggestionBox);

  function initials(value) {
    var cho = ['ㄱ', 'ㄲ', 'ㄴ', 'ㄷ', 'ㄸ', 'ㄹ', 'ㅁ', 'ㅂ', 'ㅃ', 'ㅅ', 'ㅆ', 'ㅇ', 'ㅈ', 'ㅉ', 'ㅊ', 'ㅋ', 'ㅌ', 'ㅍ', 'ㅎ'];
    return value.split('').map(function (char) {
      var code = char.charCodeAt(0);
      if (code < 0xAC00 || code > 0xD7A3) return char;
      return cho[Math.floor((code - 0xAC00) / 588)];
    }).join('');
  }
  function searchKey(value) {
    return String(value || '').toLowerCase().replace(/\s/g, '');
  }
  function indexStocks() {
    var aliases = Object.create(null);
    Object.keys(window.KRX_MAP || {}).forEach(function (name) {
      var code = window.KRX_MAP[name];
      if (domesticCode.test(code)) names[code] = name;
    });
    if (stockPanel && stockPanel.knownUsStocks) stockPanel.knownUsStocks().forEach(function (row) {
      var code = 'US:' + row.symbol;
      names[code] = row.name;
      aliases[code] = [row.symbol].concat(row.aliases.split(' ')).map(searchKey);
    });
    stocks = Object.keys(names).map(function (code) {
      var key = searchKey(names[code]);
      return { code: code, name: names[code], keys: [code.toLowerCase(), key].concat(aliases[code] || []), initial: initials(key) };
    });
  }
  indexStocks();
  var catalogReady = stockPanel && stockPanel.ensureKrxMap
    ? stockPanel.ensureKrxMap().then(function () {
      indexStocks();
      catalogLoaded = !!window.KRX_MAP;
    }).catch(function () { /* 이미 확보한 종목은 계속 사용할 수 있다. */ })
    : Promise.resolve();

  function suggestionRank(item, query) {
    if (item.keys.indexOf(query) !== -1) return 0;
    if (item.keys.some(function (key) { return key.indexOf(query) === 0; })) return 1;
    if (item.initial.indexOf(query) === 0) return 2;
    if (item.keys.some(function (key) { return key.indexOf(query) !== -1; })) return 3;
    return item.initial.indexOf(query) !== -1 ? 4 : -1;
  }
  function findSuggestions(value) {
    var query = searchKey(value);
    if (!query) return [];
    return stocks.map(function (item) {
      return { item: item, rank: suggestionRank(item, query) };
    }).filter(function (result) { return result.rank !== -1; })
      .sort(function (a, b) { return a.rank - b.rank || a.item.name.localeCompare(b.item.name, 'ko'); })
      .slice(0, 8).map(function (result) { return result.item; });
  }
  function escapeHtml(s) { return window.NineUI.escapeHtml(s); }

  function closeSuggestions() {
    suggestionBox.classList.remove('is-open');
  }
  function renderSuggestionResults(results) {
    suggestionBox.innerHTML = '';
    results.forEach(function (item, index) {
      var li = document.createElement('li');
      li.className = 'discussion-stock-suggest-row';
      var button = document.createElement('button');
      button.type = 'button';
      button.className = 'discussion-stock-suggest-select';
      button.setAttribute('role', 'option');
      button.setAttribute('data-suggestion-index', index);
      var iconCode = String(item.code).replace(/^US:/i, '');
      button.innerHTML = '<img class="discussion-stock-suggest-icon" data-icon-code="' + escapeHtml(iconCode) + '" src="https://goodbyestarwars.github.io/tistory-ticker/img/stock-icons/' + encodeURIComponent(iconCode) + '.svg" alt="" onerror="window.StockIconFallback ? window.StockIconFallback(this) : this.style.display=\'none\'">' + '<span class="name">' + escapeHtml(item.name) + '</span><span class="code">' + escapeHtml(iconCode) + '</span>';
      button.addEventListener('click', function () {
        chooseRoom(item.code);
        input.focus();
      });
      var favorite = document.createElement('button');
      favorite.type = 'button';
      favorite.className = 'discussion-stock-suggest-favorite';
      favorite.setAttribute('aria-label', item.name + ' 관심종목');
      favorite.textContent = '♡';
      favorite.addEventListener('click', function (event) {
        event.stopPropagation();
        favorite.classList.toggle('is-active');
        favorite.textContent = favorite.classList.contains('is-active') ? '♥' : '♡';
      });
      li.appendChild(button);
      li.appendChild(favorite);
      suggestionBox.appendChild(li);
    });
    suggestionBox.classList.toggle('is-open', results.length > 0);
  }

  function showSuggestions(value) { renderSuggestionResults(findSuggestions(value)); }

  function resolve(value) {
    var query = searchKey(value);
    if (!query || query === '전체' || query === '일반방' || query === 'all') return '';
    var code = query.toUpperCase();
    if (names[code]) return code;
    var exact = stocks.find(function (item) { return item.keys.indexOf(query) !== -1; });
    return exact ? exact.code : null;
  }
  var tagPattern = /^\s*\[([0-9][0-9A-Z]{5}|US:[A-Z][A-Z0-9.\-^=]{0,11})\]\s*/;
  var entryRooms = new Map();
  entries.forEach(function (entry) {
    var body = entry.querySelector('.discussion-item-body');
    var tag = body && body.textContent.match(tagPattern);
    entryRooms.set(entry, tag ? tag[1] : '');
    if (tag && body.firstChild && body.firstChild.nodeType === 3) {
      body.firstChild.data = body.firstChild.data.replace(tagPattern, '');
    }
  });
  var activeCode = '';
  var returnRoomKey = '9pay.discussion.returnRoom';
  var guestSessionKey = '9pay.discussion.guest';
  var renderClassic = function () {};
  // The stock quote feed is manager-only. Never open /ws/quotes for public visitors.
  var roomQuoteSocket = null, roomQuoteRetry = null, roomQuotePing = null;
  function stopRoomQuote() {
    clearTimeout(roomQuoteRetry); clearInterval(roomQuotePing);
    roomQuoteRetry = null; roomQuotePing = null;
    if (roomQuoteSocket) { var old = roomQuoteSocket; roomQuoteSocket = null; old.onclose = null; old.close(); }
  }
  function startRoomQuote(code) {
    stopRoomQuote();
    if (!/^\\d{6}$/.test(code) || document.hidden ||
        !window.NineAccess || !window.NineAccess.isAdmin() || !('WebSocket' in window)) return;
    var badge = document.createElement('span');
    badge.className = 'discussion-current-quote';
    badge.setAttribute('role', 'status');
    badge.textContent = '실시간 시세 연결 중';
    current.appendChild(badge);
    function connect() {
      if (code !== activeCode || document.hidden || !window.NineAccess || !window.NineAccess.isAdmin()) return;
      var socket = new WebSocket('wss://goodbyestar.cloud/ws/quotes?codes=' + encodeURIComponent(code));
      roomQuoteSocket = socket;
      socket.onopen = function () {
        clearInterval(roomQuotePing);
        roomQuotePing = setInterval(function () {
          if (socket.readyState === WebSocket.OPEN) socket.send('ping');
        }, 20000);
      };
      socket.onmessage = function (event) {
        if (socket !== roomQuoteSocket || code !== activeCode) return;
        try {
          var item = JSON.parse(event.data);
          if (item.type === 'quote' && item.code === code && Number(item.price) > 0) {
            var rate = Number(item.changeRate);
            var price = Number(item.price).toLocaleString('ko-KR') + '원';
            badge.textContent = price + (isFinite(rate) ? ' · ' + (rate > 0 ? '+' : '') + rate.toFixed(2) + '%' : '') + (item.delayed ? ' · 지연' : '');
            badge.classList.toggle('is-up', isFinite(rate) && rate > 0);
            badge.classList.toggle('is-down', isFinite(rate) && rate < 0);
          } else if (item.type === 'coverage' && Array.isArray(item.delayed) && item.delayed.indexOf(code) !== -1) {
            badge.textContent = '실시간 등록 대기 · 지연 시세';
          }
        } catch (error) { /* malformed feed ignored */ }
      };
      socket.onerror = function () { socket.close(); };
      socket.onclose = function () {
        clearInterval(roomQuotePing); roomQuotePing = null;
        if (socket !== roomQuoteSocket) return;
        roomQuoteSocket = null; badge.textContent = '시세 연결 지연';
        if (code === activeCode && !document.hidden) roomQuoteRetry = setTimeout(connect, 7000);
      };
    }
    connect();
  }

  function addText(parent, tag, className, text) {
    var element = document.createElement(tag);
    element.className = className;
    element.textContent = text;
    parent.appendChild(element);
    return element;
  }

  function messageText(node) {
    if (node.nodeType === 3) return node.data;
    if (node.nodeName === 'BR') return '\n';
    if (node.nodeType !== 1 || node.hidden ||
        /^(SCRIPT|STYLE|TEMPLATE|NOSCRIPT)$/.test(node.nodeName)) return '';
    return Array.from(node.childNodes).map(messageText).join('');
  }

  /* 표: 글은 '|'로 나눈 글자 그대로 저장하고 화면에서만 표로 그린다. 칸 수가 같은 줄이 두 줄 이상 이어질 때만 표로 본다. */
  function tableCells(line) {
    var text = line.trim();
    if (text.indexOf('|') === -1) return null;
    if (text.length > 1 && text[0] === '|' && text[text.length - 1] === '|') text = text.slice(1, -1);
    var cells = text.split('|').map(function (cell) { return cell.trim(); });
    return cells.length > 1 ? cells : null;
  }
  var numberCell = /^[+\-−▲▼△▽]?\s*[$₩]?\d[\d,.]*\s*(%|%p|원|주|배|만|억|조|만원|억원|조원|달러)?$/;
  function appendTable(parent, rows) {
    var isRule = function (cell) { return /^:?-{3,}:?$/.test(cell); };
    if (rows.length > 2 && rows[1].every(isRule)) rows = [rows[0]].concat(rows.slice(2));
    var numeric = rows[0].map(function (_, column) {
      var values = rows.slice(1).map(function (row) { return row[column]; }).filter(function (cell) { return cell && cell !== '-'; });
      return values.length > 0 && values.every(function (cell) { return numberCell.test(cell); });
    });
    var wrap = addText(parent, 'div', 'discussion-table-wrap', '');
    var table = addText(wrap, 'table', 'discussion-table', '');
    var head = addText(table, 'thead', '', ''), body = addText(table, 'tbody', '', '');
    rows.forEach(function (row, index) {
      var line = addText(index ? body : head, 'tr', '', '');
      row.forEach(function (cell, column) {
        var element = addText(line, index ? 'td' : 'th', numeric[column] ? 'is-number' : '', cell);
        if (!index) element.scope = 'col';
      });
    });
  }
  function appendMessage(parent, text) {
    var lines = text.split('\n'), plain = [], index = 0;
    function flush() {
      if (plain.length) parent.appendChild(document.createTextNode(plain.join('\n')));
      plain = [];
    }
    while (index < lines.length) {
      var first = tableCells(lines[index]), rows = [], next = index;
      while (first && next < lines.length) {
        var cells = tableCells(lines[next]);
        if (!cells || cells.length !== first.length) break;
        rows.push(cells); next += 1;
      }
      if (rows.length > 1) { flush(); appendTable(parent, rows); index = next; }
      else { plain.push(lines[index]); index += 1; }
    }
    flush();
  }
  /* 엑셀·구글 시트에서 복사한 칸(탭 구분, 줄바꿈이 든 칸은 따옴표)을 '|' 글자로 바꾼다. 표가 아니면 null. */
  function sheetToText(text) {
    var rows = [[]], cell = '', quoted = false, source = text.replace(/\r\n?/g, '\n').replace(/\n$/, '');
    function endCell() { rows[rows.length - 1].push(cell.replace(/\s+/g, ' ').trim().replace(/\|/g, '｜')); cell = ''; }
    for (var i = 0; i < source.length; i += 1) {
      var char = source[i];
      if (quoted) {
        if (char !== '"') cell += char;
        else if (source[i + 1] === '"') { cell += '"'; i += 1; }
        else quoted = false;
      } else if (char === '"' && !cell && /^"(?:[^"]|"")*"(?=[\t\n]|$)/.test(source.slice(i))) quoted = true;
      else if (char === '\t') endCell();
      else if (char === '\n') { endCell(); rows.push([]); }
      else cell += char;
    }
    endCell();
    if (rows.length < 2 || rows[0].length < 2 || rows.some(function (row) { return row.length !== rows[0].length; })) return null;
    /* 양 끝이 빈 칸이면 줄 끝 공백이 지워져도 칸 수가 유지되게 양쪽을 '|'로 감싼다. */
    var edge = rows.some(function (row) { return !row[0] || !row[row.length - 1]; });
    return rows.map(function (row) { return edge ? '| ' + row.join(' | ') + ' |' : row.join(' | '); }).join('\n');
  }
  function setupTablePaste(textarea) {
    textarea.addEventListener('paste', function (event) {
      var table = event.clipboardData && sheetToText(event.clipboardData.getData('text/plain'));
      if (!table) return;
      event.preventDefault();
      var before = textarea.value.slice(0, textarea.selectionStart), after = textarea.value.slice(textarea.selectionEnd);
      if (before && !/\n$/.test(before)) table = '\n' + table;
      if (!/^\n/.test(after)) table += '\n';
      var limit = textarea.maxLength > 0 ? textarea.maxLength : 1000, total = before.length + table.length + after.length;
      if (total > limit) {
        window.alert('표를 넣으면 ' + total.toLocaleString() + '자가 되어 한 글 한도 ' + limit.toLocaleString() + '자를 넘습니다. 나눠서 붙여넣어 주세요.');
        return;
      }
      /* insertText는 실행 취소(Ctrl+Z)를 유지한다. */
      if (!document.execCommand('insertText', false, table)) {
        textarea.setRangeText(table, textarea.selectionStart, textarea.selectionEnd, 'end');
        textarea.dispatchEvent(new Event('input', { bubbles: true }));
      }
    });
  }

  /* 글쓴이는 Google 로그인 계정이다. 티스토리 비회원 글에 필요한 이름·확인번호는 서버가 계정마다 정해 주고 화면에는 보이지 않는다. */
  var identity = null;
  function ownMessage(message) {
    var name = message.name.textContent.trim();
    if (message.entry.classList.contains('guest_admin')) {
      return !!(window.T && window.T.config && window.T.config.ROLE === 'owner') ||
        !!(window.NineAccess && window.NineAccess.isAdmin());
    }
    return !!identity && identity.name === name;
  }
  function setupIdentity(form) {
    var fields = form.querySelector('.discussion-guest-fields'); /* 티스토리 로그인 상태에서는 없다 */
    var notice = null, noticeText = null, login = null, turn = 0;
    if (fields) {
      fields.hidden = true;
      notice = document.createElement('div');
      notice.className = 'discussion-login-notice';
      notice.setAttribute('role', 'status');
      noticeText = addText(notice, 'span', '', '');
      login = addText(notice, 'button', '', '로그인');
      login.type = 'button';
      login.addEventListener('click', function () {
        if (window.NinePayAccountLogin) window.NinePayAccountLogin.open();
        else if (window.NineAccess) location.href = window.NineAccess.googleLoginUrl();
      });
      form.querySelector('.discussion-write').prepend(notice);
    }
    function show(text, canLogin) {
      if (!fields) return;
      form.classList.toggle('is-locked', !!text);
      notice.hidden = !text;
      noticeText.textContent = text;
      login.hidden = !canLogin;
    }
    function apply(value) {
      identity = value;
      if (fields) {
        fields.querySelector('input[name=name]').value = value ? value.name : '';
        fields.querySelector('input[type=password]').value = value ? value.password : '';
      }
      renderClassic();
    }
    function sync() {
      var request = ++turn;
      var policy = window.NineAccess && window.NineAccess.policy();
      if (!policy || !policy.authenticated) {
        apply(null);
        show('로그인하면 글을 쓸 수 있습니다.', true);
        return;
      }
      if (!identity) show('로그인 정보를 확인하는 중…', false);
      window.NineHttp.json('https://goodbyestar.cloud/discussion-identity', { private: true, retries: 1,
        fetchOptions: { credentials: 'include', cache: 'no-store' } }).then(function (result) {
        if (request !== turn) return;
        var value = result && result.data;
        if (!value || !value.name || !value.password) throw new Error('identity');
        apply(value);
        show('', false);
      }).catch(function () {
        if (request !== turn) return;
        apply(null);
        show('로그인 정보를 확인하지 못했습니다. 새로고침해 주세요.', false);
      });
    }
    try { sessionStorage.removeItem(guestSessionKey); } catch (error) { /* 예전에 저장한 이름·비밀번호를 지운다 */ }
    show('로그인 정보를 확인하는 중…', false);
    window.addEventListener('nineaccess:change', sync);
    if (window.NineAccess) window.NineAccess.ready.then(sync);
    else window.addEventListener('nineaccess:ready', sync, { once: true });
  }
  function deleteFailure(text) {
    var error = new Error(text);
    error.userMessage = text;
    return error;
  }
  /* 티스토리 방명록 삭제 창(/comment/manage)과 같은 요청을 보내고, 목록에서 실제로 사라졌는지 다시 읽어 확인한다. */
  function deleteMessage(entry) {
    /* 글 번호와 페이지 값은 티스토리가 원본 삭제 링크에 넣어 준 것을 쓴다(페이지 값이 없으면 412로 거절한다). */
    var native = Array.from(entry.querySelectorAll('.control a')).map(function (link) {
      return /deleteGuestbookComment\((\d+),\s*(\d+)\)/.exec(link.getAttribute('onclick') || '');
    }).find(Boolean);
    var id = native && native[1], writtenPage = native && native[2];
    if (!id) return Promise.reject(deleteFailure('글 번호를 찾지 못해 삭제하지 못했습니다.'));
    function read(url, options) {
      return fetch(url, Object.assign({ credentials: 'same-origin', cache: 'no-store' }, options)).then(function (response) {
        if (!response.ok) throw new Error('HTTP ' + response.status);
        return response.text();
      });
    }
    return read('/comment/manage/' + id + '?guestbookWrittenPage=' + writtenPage).then(function (html) {
      function flag(name) { return new RegExp(name + '\\s*:\\s*true').test(html); }
      var needsPassword = flag('needDeletePassword');
      if (flag('permissionDenied') || (needsPassword && (!identity || entry.classList.contains('guest_admin')))) {
        throw deleteFailure('티스토리 계정으로 쓴 글입니다. 티스토리에 로그인한 뒤 삭제해 주세요.');
      }
      var body = new URLSearchParams({ commentId: id, mode: 'delete', password: '', migPassword: '', guestbookWrittenPage: writtenPage });
      if (needsPassword) {
        var hash = function (text) {
          var sha = new window.jsSHA('SHA-256', 'TEXT');
          sha.update(text);
          return sha.getHash('HEX');
        };
        body.set('password', hash(window.md5(encodeURIComponent(identity.password))));
        body.set('migPassword', hash(identity.password));
      }
      return read('/comment/delete/' + id, { method: 'POST', body: body });
    }).then(function () {
      return read('/guestbook');
    }).then(function (html) {
      if (new DOMParser().parseFromString(html, 'text/html').getElementById('comment' + id)) {
        throw deleteFailure('티스토리가 삭제를 받아들이지 않았습니다. 이 계정으로 쓴 글인지 확인해 주세요.');
      }
    });
  }

  // Edit these three fields to refresh the terminal intro.
  var intro = {
    title: '',
    art: [
      '      ▧▨',
      ' ▨▤ ▨▧ ▧▨',
      ' ▥▨▓▓▓▧▨',
      '   ▓▓▓▓',
      '▤▨▓▓▓▓▩▥',
      ' ▧▥▓▓▓ ▤▧',
      '     ▥▧ ▩▥',
      '     ▨▥ ▨₩',
      '           ₩',
      '           ₩',
      ' ▧▨        ₩',
      '   ▨▥▤     ₩',
      '  ▨▥▤▧▥₩',
      '      ▨▤  ₩',
      '            ₩'
    ],
    lines: [
      '눈부신 아침은',
      '하루에 두 번 오지 않습니다.',
      '찬란한 그대 젊음도',
      '인생에 두 번 다시 오지 않습니다.',
      '어처구니 사랑도',
      '슬픔도, 꿈과 이상도',
      '몸부림친 고뇌와 보석과',
      '같은 눈물이 가슴앓이로',
      '젖는 용기입니다.',
      '실패를 겁내지 않는',
      '실패도 할 수 있는 용기도 오롯',
      '그대 젊음의 것입니다.'
    ]
  };

  // 글자 그림: 블록 문자는 1칸, 공백·₩·영숫자는 반 칸. 글자는 textContent로만 넣는다.
  function drawArt(pre, art) {
    pre.textContent = '';
    String(art || '').split('\n').forEach(function (row, index) {
      if (index) pre.appendChild(document.createTextNode('\n'));
      Array.from(row).forEach(function (ch) {
        var cell = document.createElement('span');
        if (/[\u0020-\u007e\u20a9]/.test(ch)) cell.className = 'is-half';
        if (ch === '\u2593') cell.className = 'is-shade';
        cell.textContent = ch;
        pre.appendChild(cell);
      });
    });
  }

  // 둥근모꼴을 실제로 받은 경우에만 ▓ 폭 보정(has-dung)을 켠다. 다른 글꼴에서는 2배로 늘리면 겹친다.
  function watchArtFont(pre) {
    var fonts = document.fonts;
    if (!fonts || !fonts.addEventListener) return;
    function mark() {
      fonts.forEach(function (face) {
        if (face.status === 'loaded' && face.family.replace(/["']/g, '') === 'DungGeunMo') pre.classList.add('has-dung');
      });
    }
    mark();
    fonts.ready.then(mark);
    fonts.addEventListener('loadingdone', mark);
  }

  // Public text is rendered with textContent; writes always require server Google-admin verification.
  function setupIntroEditor(welcome, poem, rose, etiquette) {
    var endpoint = 'https://goodbyestar.cloud/discussion-intro';
    var data = { revision: 0, content: {
      title: intro.title, body: intro.lines.join('\n'), art: intro.art.join('\n'),
      etiquette: etiquette.textContent
    } };
    var edit = addText(welcome, 'button', 'discussion-intro-edit', '문구 편집');
    welcome.insertBefore(edit, etiquette);
    edit.type = 'button'; edit.hidden = true;
    var dialog = null, busy = false;
    function admin() { return !!(window.NineAccess && window.NineAccess.isAdmin()); }
    function syncAdmin() {
      edit.hidden = !admin();
      if (!admin() && dialog && !busy) dialog.close();
    }
    function request(body) {
      return window.NineHttp.json(endpoint, { private: !!body, retries: 0, fetchOptions: {
        method: body ? 'PUT' : 'GET', credentials: 'include', cache: 'no-store',
        headers: body ? { 'Content-Type': 'application/json' } : {},
        body: body ? JSON.stringify(body) : undefined
      } }).then(function (result) {
        if (!result.data || !Number.isInteger(result.data.revision)) throw new Error('response');
        return result.data;
      });
    }
    function apply(saved) {
      if (saved.revision < data.revision) return;
      data.revision = saved.revision;
      if (saved.content) data.content = saved.content;
      poem.querySelector('p').textContent = data.content.body;
      drawArt(rose, data.content.art);
      etiquette.textContent = data.content.etiquette;
    }
    request().then(apply).catch(function () { /* Preserve the existing intro on read failure. */ });
    if (window.NineAccess) window.NineAccess.ready.then(syncAdmin);
    window.addEventListener('nineaccess:change', syncAdmin);
    window.addEventListener('nineaccess:ready', syncAdmin);
    edit.addEventListener('click', function () {
      if (!admin() || dialog) return;
      dialog = document.createElement('dialog');
      dialog.className = 'discussion-intro-dialog';
      dialog.setAttribute('aria-labelledby', 'discussionIntroTitle');
      dialog.innerHTML = '<form><h2 id="discussionIntroTitle">인트로 문구 편집</h2>' +
        '<p>저장하면 모든 방문자에게 적용됩니다. 줄바꿈은 그대로 표시하며 HTML은 실행되지 않습니다.</p>' +
        '<label>본문 · 최대 4,000자<textarea name="body" required maxlength="4000" rows="9"></textarea></label>' +
        '<label>문자 그림 · 최대 2,000자<textarea name="art" maxlength="2000" rows="5" spellcheck="false"></textarea></label>' +
        '<label>하단 안내 · 최대 200자<input name="etiquette" required maxlength="200"></label>' +
        '<p class="discussion-intro-status" role="status" aria-live="polite">불러오는 중…</p>' +
        '<div class="discussion-intro-actions"><button type="button" data-intro-close>닫기</button><button type="submit" disabled>저장</button></div></form>';
      document.body.appendChild(dialog);
      var form = dialog.querySelector('form'), status = dialog.querySelector('[role="status"]');
      var save = form.querySelector('[type="submit"]');
      function close() { if (!busy) dialog.close(); }
      dialog.addEventListener('close', function () { dialog.remove(); dialog = null; edit.focus(); });
      dialog.addEventListener('cancel', function (event) { if (busy) event.preventDefault(); });
      dialog.addEventListener('click', function (event) {
        if (event.target.closest('[data-intro-close]')) close();
        if (event.target === dialog) {
          var r = dialog.getBoundingClientRect();
          if (event.clientX < r.left || event.clientX > r.right || event.clientY < r.top || event.clientY > r.bottom) close();
        }
      });
      dialog.showModal();
      request().then(function (saved) {
        if (!dialog || !admin()) return;
        apply(saved);
        Object.keys(data.content).forEach(function (key) { if (form.elements[key]) form.elements[key].value = data.content[key]; });
        status.textContent = ''; save.disabled = false; form.elements.body.focus();
      }).catch(function () { if (dialog) status.textContent = '읽기에 실패했습니다. 닫고 다시 열어 주세요.'; });
      form.addEventListener('submit', function (event) {
        event.preventDefault();
        if (busy || !admin() || !form.reportValidity()) return;
        var content = {};
        Object.keys(data.content).forEach(function (key) { content[key] = form.elements[key] ? form.elements[key].value : ''; });
        busy = true; save.disabled = true; status.textContent = '저장 중…';
        request({ content: content, revision: data.revision }).then(function (saved) {
          apply(saved); busy = false; dialog.close();
        }).catch(function () {
          busy = false; save.disabled = false;
          status.textContent = '저장하지 못했습니다. 로그인·글자 수를 확인해 주세요. 다른 곳에서 수정했다면 닫고 다시 열어 주세요.';
        });
      });
    });
  }



  // Admin-only manual guestbook backup (same job as the weekly timer); shows counts only.
  function setupBackupControl(welcome, etiquette) {
    var base = 'https://goodbyestar.cloud/guestbook-backup/';
    var box = addText(welcome, 'div', 'discussion-backup', '');
    var button = addText(box, 'button', 'discussion-backup-run', '방명록 백업');
    var note = addText(box, 'span', 'discussion-backup-status', '');
    welcome.insertBefore(box, etiquette);
    button.type = 'button'; box.hidden = true; note.setAttribute('role', 'status');
    var busy = false, loaded = false;
    function admin() { return !!(window.NineAccess && window.NineAccess.isAdmin()); }
    function stamp(value) {
      var d = new Date(value);
      return isNaN(d) ? '' : d.toLocaleString('ko-KR', { timeZone: 'Asia/Seoul', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false });
    }
    function show(status, summary) {
      if (!status || !status.exists) { note.textContent = status && status.broken ? '백업 파일을 읽을 수 없습니다.' : '아직 백업이 없습니다.'; return; }
      var text = '마지막 ' + stamp(status.updatedAt) + ' · 보관 ' + status.entries + '건';
      if (status.missing) text += ' · 화면에서 사라진 글 ' + status.missing + '건';
      if (summary) text = '완료: 확인 ' + summary.fetched + '건, 새 글 ' + summary.new + ', 변경 ' + summary.changed + (summary.complete ? '' : ' (일부 페이지만 확인)') + ' · ' + text;
      note.textContent = text;
    }
    function call(path, method) {
      return window.NineHttp.json(base + path, { private: method === 'POST', retries: 0, fetchOptions: {
        method: method, credentials: 'include', cache: 'no-store'
      } }).then(function (result) { return result.data; });
    }
    function sync() {
      box.hidden = !admin();
      if (box.hidden || loaded) return;
      loaded = true;
      call('status', 'GET').then(function (status) { show(status); }).catch(function () { note.textContent = '백업 상태를 읽지 못했습니다.'; });
    }
    button.addEventListener('click', function () {
      if (busy || !admin()) return;
      busy = true; button.disabled = true; note.textContent = '백업 중…';
      call('run', 'POST').then(function (data) { show(data.status, data.summary); }).catch(function (error) {
        var message = error && error.message ? String(error.message) : '';
        note.textContent = /429|1분/.test(message) ? '방금 백업했습니다. 1분 뒤에 다시 눌러 주세요.' : '백업하지 못했습니다. 기존 백업은 그대로입니다.';
      }).then(function () { busy = false; button.disabled = false; });
    });
    if (window.NineAccess) window.NineAccess.ready.then(sync);
    window.addEventListener('nineaccess:change', sync);
    window.addEventListener('nineaccess:ready', sync);
  }

  // 토론방 글꼴 선택(보는 사람별). 위(인사말)와 아래(채팅)를 따로 고르고, 기본은 위 둥근모꼴 · 아래 Pretendard.
  function setupFontChoice(welcome) {
    var box = addText(welcome, 'div', 'discussion-font-choice', '');
    welcome.insertBefore(box, welcome.firstChild);
    [['top', '위', 'dung'], ['bottom', '아래', 'sans']].forEach(function (area) {
      var key = 'nine:discussion-font-' + area[0];
      var row = addText(box, 'div', '', '');
      row.setAttribute('role', 'group');
      row.setAttribute('aria-label', area[1] + ' 글꼴');
      addText(row, 'span', '', area[1]);
      var choices = [['dung', '둥근모꼴'], ['sans', 'Pretendard']].map(function (item) {
        var button = addText(row, 'button', '', item[1]);
        button.type = 'button';
        button.addEventListener('click', function () {
          apply(item[0]);
          try { localStorage.setItem(key, item[0]); } catch (e) { /* 저장 불가: 이번 화면에만 적용 */ }
        });
        return { value: item[0], button: button };
      });
      function apply(value) {
        root.setAttribute('data-' + area[0] + '-font', value);
        choices.forEach(function (choice) { choice.button.setAttribute('aria-pressed', String(choice.value === value)); });
      }
      var saved = null;
      try { saved = localStorage.getItem(key); } catch (e) { /* 기본값 사용 */ }
      apply(saved === 'dung' || saved === 'sans' ? saved : area[2]);
    });
  }

  function setupClassic() {
    var form = root.querySelector('.discussion-native-guestbook');
    var stockbar = root.querySelector('.discussion-stockbar');
    var room = root.querySelector('.discussion-current');
    var heading = root.querySelector('.discussion-heading');
    var nativeHeading = root.querySelector('.discussion-list-heading');
    var nativeList = root.querySelector('.discussion-list');
    if (!form || !stockbar || !room || !nativeHeading) return;

    var panel = document.createElement('section');
    panel.className = 'discussion-terminal';
    panel.setAttribute('aria-label', '클래식 종목 채팅');
    var welcome = addText(panel, 'div', 'discussion-terminal-welcome', '');
    var screen = addText(welcome, 'div', 'discussion-terminal-screen', '');
    var rose = addText(screen, 'pre', 'discussion-terminal-rose', '');
    drawArt(rose, intro.art.join('\n'));
    watchArtFont(rose);
    rose.setAttribute('aria-hidden', 'true');
    var poem = addText(screen, 'div', 'discussion-terminal-poem', '');
    /* 제목은 쓰지 않는다(2026-11-21 사용자 지시). 저장된 과거 제목이 있어도 표시하지 않는다. */
    addText(poem, 'p', '', intro.lines.join('\n'));
    var etiquette = addText(welcome, 'p', 'discussion-terminal-etiquette', '대화실 이용 시 건전한 언어를 사용합시다.');
    setupIntroEditor(welcome, poem, rose, etiquette);
    setupBackupControl(welcome, etiquette);
    setupFontChoice(welcome);
    var toolbar = addText(panel, 'div', 'discussion-terminal-bar', '');
    var banner = addText(toolbar, 'div', 'discussion-terminal-banner', '');
    addText(banner, 'strong', '', '9PAY PC통신  ▸  종목 채팅');
    addText(banner, 'small', 'discussion-terminal-modem', '56K로 가느라 좀 느립니다.');
    var refresh = addText(toolbar, 'button', '', '[ 새로고침 ]');
    refresh.type = 'button';
    refresh.addEventListener('click', function () {
      var textarea = form.querySelector('textarea');
      if (!textarea || !textarea.value.trim() || window.confirm('작성 중인 글을 지우고 새로고침할까요?')) {
        location.reload();
      }
    });
    /* 새 창: 같은 방명록 주소를 화면 크기의 창으로 연다(popup=1이면 사이트 머리·메뉴·푸터는 숨긴다). 현재 보는 방(종목)도 같이 넘긴다. */
    var isPopup = /(^|[?&])popup=1(&|$)/.test(location.search) || window.name === 'nine_chat';
    if (isPopup) {
      document.documentElement.classList.add('discussion-popup');
    } else {
      var popout = addText(welcome, 'button', 'discussion-popout', '[ 새 창 ]');
      popout.type = 'button';
      popout.title = '대화방을 별도 창으로 띄웁니다';
      popout.addEventListener('click', function () {
        var u = new URL(location.href);
        u.searchParams.set('popup', '1');
        if (activeCode) u.searchParams.set('stock', activeCode); else u.searchParams.delete('stock');
        var sw = (window.screen && screen.availWidth) || 1280, sh = (window.screen && screen.availHeight) || 800;
        var w = window.open(u.toString(), 'nine_chat', 'popup=yes,left=0,top=0,width=' + sw + ',height=' + sh + ',resizable=yes,scrollbars=yes');
        if (w) { w.focus(); } else { location.href = u.toString(); }
      });
    }
    panel.append(stockbar, room);
    var log = addText(panel, 'ol', 'discussion-terminal-log', '');
    log.setAttribute('aria-label', '공개 채팅 목록, 오래된 글부터');
    log.tabIndex = 0;
    var adminBar = addText(panel, 'div', 'discussion-terminal-bar', '');
    log.before(adminBar);
    /* 전체 글이 보이는 일반방으로 돌아가는 버튼. 선택 상태는 종목 버튼과 같이 applyFilter가 맞춘다. */
    var general = addText(adminBar, 'button', 'discussion-stock-btn', '일반방');
    general.type = 'button';
    general.setAttribute('data-discussion-stock', 'all');
    general.addEventListener('click', function () { chooseRoom(''); });
    buttons.push(general);
    form.querySelector('.discussion-write-note')?.remove();
    var textarea = form.querySelector('textarea');
    if (textarea) {
      form.querySelector('.discussion-write-title')?.remove();
      form.querySelector('.discussion-write-help')?.remove();
      var composer = document.createElement('div');
      composer.className = 'discussion-composer';
      textarea.before(composer);
      var prompt = addText(composer, 'label', 'discussion-composer-prompt', '> 메시지 입력');
      composer.before(prompt);
      textarea.id = 'discussionMessage';
      prompt.htmlFor = textarea.id;
      var inputArea = addText(composer, 'div', 'discussion-composer-input', '');
      inputArea.append(textarea);
      textarea.rows = 2;
      textarea.placeholder = ' ';
      textarea.setAttribute('aria-label', '메시지');
      setupTablePaste(textarea);
      setupIdentity(form);
    }
    var submit = form.querySelector('.discussion-write input[type=submit]');
    if (submit) {
      submit.value = '↵';
      submit.setAttribute('aria-label', '보내기');
      submit.title = '보내기 (Ctrl+Enter)';
      submit.setAttribute('aria-keyshortcuts', 'Control+Enter');
      if (textarea) textarea.addEventListener('keydown', function (event) {
        if (event.key !== 'Enter' || !event.ctrlKey || event.isComposing || event.keyCode === 229) return;
        event.preventDefault();
        if (!event.repeat && textarea.value.trim()) submit.click();
      });
    }
    var messages = entries.filter(function (entry) {
      /* 블로그 주인(guest_admin)의 공개 글도 일반 글과 같이 보여 준다. 비밀글은 계속 제외한다. */
      return (entry.classList.contains('guest_general') || entry.classList.contains('guest_admin')) &&
        !entry.hidden && !entry.matches('.guest_secret, .secret, [class*="secret"], [data-secret="true"]');
    }).map(function (entry) {
      return {
        entry: entry,
        date: entry.querySelector('.discussion-item-head .date'),
        name: entry.querySelector('.discussion-item-head .name'),
        body: entry.querySelector('.discussion-item-body')
      };
    }).filter(function (message) { return message.date && message.name && message.body; });

    renderClassic = function () {
      var visible = messages.filter(function (message) { return !message.entry.hidden; });
      log.replaceChildren();
      if (!visible.length) addText(log, 'li', '', '표시할 공개 의견이 없습니다.');
      visible.reverse().forEach(function (message) {
        var line = addText(log, 'li', '', '');
        var room = entryRooms.get(message.entry);
        addText(line, 'span', 'discussion-terminal-date', Array.from(message.date.childNodes).filter(function (node) { return node.nodeType === 3; }).map(messageText).join('').trim());
        addText(line, 'bdi', 'discussion-terminal-name', message.name.textContent.trim());
        if (!activeCode && room) addText(line, 'span', 'discussion-terminal-room', '[' + (names[room] || room) + ']');
        appendMessage(addText(line, 'div', 'discussion-terminal-body', ''), messageText(message.body).trim());
        if (!ownMessage(message)) return;
        var remove = addText(line, 'button', 'discussion-terminal-delete', '삭제');
        remove.type = 'button';
        remove.addEventListener('click', function () {
          if (!window.confirm('이 글을 삭제할까요? 되돌릴 수 없습니다.')) return;
          remove.disabled = true;
          deleteMessage(message.entry).then(function () {
            messages.splice(messages.indexOf(message), 1);
            entries.splice(entries.indexOf(message.entry), 1);
            message.entry.remove();
            applyFilter(activeCode, false);
          }).catch(function (error) {
            remove.disabled = false;
            window.alert(error && error.userMessage || '삭제하지 못했습니다. 새로고침한 뒤 다시 시도해 주세요.');
          });
        });
      });
      log.scrollTop = log.scrollHeight;
    };
    catalogReady.then(function () { renderClassic(); });

    form.before(panel);
    panel.append(form);
    if (heading) heading.hidden = true;
    root.classList.add('discussion-classic');
    nativeHeading.hidden = true;
    if (nativeList) nativeList.hidden = true;
  }

  function applyFilter(code, updateUrl) {
    if (code && !names[code]) return;
    activeCode = code;
    input.setCustomValidity('');
    closeSuggestions();
    var label = code ? names[code] + ' · ' + code : '일반방';
    current.textContent = label;
    startRoomQuote(code);
    input.value = code ? names[code] : '';
    buttons.forEach(function (button) {
      var selected = button.getAttribute('data-discussion-stock') === (code || 'all');
      button.classList.toggle('is-active', selected);
      button.setAttribute('aria-pressed', String(selected));
    });
    var shown = 0;
    entries.forEach(function (entry) {
      var match = !code || entryRooms.get(entry) === code; /* 일반방은 전체 글, 종목방은 그 종목 글만 */
      entry.hidden = !match;
      if (match) shown++;
    });
    count.textContent = shown ? shown + '개 의견' : '아직 의견이 없습니다';
    renderClassic();
    if (updateUrl && window.history && history.replaceState) {
      var url = new URL(location.href);
      if (code) url.searchParams.set('stock', code); else url.searchParams.delete('stock');
      history.replaceState(null, '', url.toString());
    }
  }
  function chooseRoom(code) {
    navigation++;
    applyFilter(code, true);
  }
  buttons.forEach(function (button) {
    var code = resolve(button.getAttribute('data-discussion-stock'));
    if (code === null) { button.hidden = true; return; }
    button.addEventListener('click', function () { chooseRoom(code); });
  });
  var generalButton = root.querySelector('[data-discussion-stock="all"]');
  if (generalButton) {
    generalButton.textContent = '일반방';
    var recentHeading = document.createElement('span');
    recentHeading.className = 'discussion-recent-heading';
    recentHeading.textContent = '최근 이야기한 토론방';
    generalButton.insertAdjacentElement('afterend', recentHeading);
  }
  var clear = root.querySelector('[data-discussion-clear]');
  if (clear) clear.remove();
  input.addEventListener('input', function () {
    var request = ++navigation;
    input.setCustomValidity('');
    showSuggestions(input.value);
    if (!catalogLoaded) catalogReady.then(function () {
      if (catalogLoaded && request === navigation && document.activeElement === input) showSuggestions(input.value);
    });
  });
  input.addEventListener('keydown', function (event) {
    if (event.key === 'Escape') { navigation++; return closeSuggestions(); }
    if (event.key !== 'Enter' || event.isComposing || event.keyCode === 229) return;
    event.preventDefault();
    var request = ++navigation;
    catalogReady.then(function () {
      if (request !== navigation) return;
      var code = resolve(input.value);
      var match = code === null && findSuggestions(input.value)[0];
      if (code !== null || match) chooseRoom(match ? match.code : code);
      else {
        closeSuggestions();
        input.setCustomValidity(catalogLoaded ? '검색 결과에서 상장 종목을 선택하세요.' : '종목 목록을 불러오지 못했습니다. 새로고침한 뒤 다시 검색하세요.');
        input.reportValidity();
      }
    });
  });
  document.addEventListener('click', function (event) { if (!input.parentNode.contains(event.target)) closeSuggestions(); });

  root.addEventListener('click', function (event) {
    var submit = event.target.closest && event.target.closest('.discussion-write input[type=submit]');
    if (!submit) return;
    if (root.querySelector('.discussion-guest-fields') && !identity) {
      event.preventDefault();
      event.stopImmediatePropagation();
      return;
    }
    var textarea = root.querySelector('.discussion-write textarea');
    if (!textarea || !textarea.value.trim()) return;
    var code = activeCode;
    try {
      if (code) sessionStorage.setItem(returnRoomKey, code);
      else sessionStorage.removeItem(returnRoomKey);
    } catch (error) {
      // Posting still works when browser storage is unavailable.
    }
    if (code && textarea.value.indexOf('[' + code + ']') !== 0) textarea.value = '[' + code + '] ' + textarea.value;
  }, true);

  var initial = new URLSearchParams(location.search).get('stock') || '';
  var returnRoom = '';
  try {
    returnRoom = sessionStorage.getItem(returnRoomKey) || '';
    sessionStorage.removeItem(returnRoomKey);
  } catch (error) {
    // The URL still selects the room when browser storage is unavailable.
  }
  setupClassic();
  var requestedRoom = initial || returnRoom;
  var initialCode = resolve(requestedRoom);
  applyFilter(initialCode || '', !initial && !!returnRoom && initialCode !== null);
  if (initialCode === null) catalogReady.then(function () {
    if (navigation) return;
    var code = resolve(requestedRoom);
    if (code !== null) applyFilter(code, true);
    else if (catalogLoaded) applyFilter('', true);
  });
  document.addEventListener('visibilitychange', function () {
    if (document.hidden) stopRoomQuote(); else startRoomQuote(activeCode);
  });
  window.addEventListener('nineaccess:ready', function () { startRoomQuote(activeCode); });
  window.addEventListener('nineaccess:change', function () { startRoomQuote(activeCode); });
}());
