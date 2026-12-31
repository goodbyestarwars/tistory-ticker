    // ---- 홈 대시보드 원형 뱃지 3개(시계·달력·날씨) ----
    // 2026-12-08 사용자 지시: 원형 시계 하나를 시계·달력·날씨 세 뱃지로 나란히 늘린다.
    // 2026-12-08 사용자 지시: 툴바의 정규장 카운트다운을 빼고 미니멀한 원형 시계로 교체한다.
    // 운영 skin.html 고정본과 skin-main.js가 이 파일을 HomeSwitchCountdown 이름으로 로드하므로
    // 파일 경로·전역 이름·툴바 자리(.home-switch-countdown)는 유지한다.
    (function setupHomeSwitchCountdown() {
      if (window.HomeSwitchCountdown) { window.HomeSwitchCountdown.refresh(); return; }
      if (!document.body && document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', setupHomeSwitchCountdown, { once: true });
        return;
      }
      if (!document.body || document.body.id !== 'tt-body-index') return;

      // 사이트 기준 시간대(KST)·대표 위치(서울 시청). 위치 권한은 묻지 않는다.
      var WEATHER_URL = 'https://api.open-meteo.com/v1/forecast?latitude=37.5665&longitude=126.978'
        + '&current=temperature_2m,weather_code,is_day,precipitation,wet_bulb_temperature_2m,wind_speed_10m,wind_gusts_10m&wind_speed_unit=ms&timezone=Asia%2FSeoul';
      var WEATHER_TTL_MS = 30 * 60 * 1000;
      // 2026-12-28 사용자 지시: 바람이 강하거나 태풍이 가까우면 회오리바람. 서울 풍속 9m/s 또는 순간풍속 14m/s 이상
      // (최근 1년 약 20일). 태풍은 GDACS(무료·키 없음) 최신 중심이 한반도 중심에서 800km 안이고 24시간 안에 갱신된 것만 본다.
      var WIND_MS = 9, GUST_MS = 14;
      var TYPHOON_URL = 'https://www.gdacs.org/gdacsapi/api/events/geteventlist/SEARCH?eventlist=TC&alertlevel=';
      var TYPHOON_KM = 800, TYPHOON_FRESH_MS = 24 * 60 * 60 * 1000;
      var WEEKDAYS = ['일요일', '월요일', '화요일', '수요일', '목요일', '금요일', '토요일'];
      var el = null, timeEl = null, monthEl = null, dayEl = null, weekdayEl = null;
      var handH = null, handM = null, handS = null, calEl = null, orbitEl = null;
      var orbitKey = '', orbitArcs = '', orbitNote = '';
      var iconEl = null, tempEl = null, weatherEl = null, condEl = null;
      var lastText = '', weather = null, weatherAt = 0, weatherLoading = false;
      var typhoon = '', typhoonAt = 0;
      var zoomEl = null, zoomKind = '', zoomHtml = '';

      // 2026-12-12 사용자 지시("좀 사실적으로, 날씨도 실제 비오는 모습"): 라인 아이콘 대신 그라데이션으로 칠한 해·달·구름.
      // 배경 하늘색과 비·눈·번개 움직임은 css/home-market-board.css의 [data-kind]/[data-day]가 맡는다.
      var DEFS = '<defs>'
        + '<radialGradient id="hdcSunG" cx=".38" cy=".34" r=".7"><stop offset="0" stop-color="#fffbe0"/><stop offset=".35" stop-color="#ffd54a"/><stop offset=".8" stop-color="#ff9a1f"/><stop offset="1" stop-color="#f0700e"/></radialGradient>'
        + '<radialGradient id="hdcGlowG"><stop offset=".35" stop-color="#ffcf5a" stop-opacity=".7"/><stop offset="1" stop-color="#ffb03a" stop-opacity="0"/></radialGradient>'
        + '<radialGradient id="hdcMoonG" cx=".4" cy=".35" r=".75"><stop offset="0" stop-color="#ffffff"/><stop offset=".55" stop-color="#d9dde3"/><stop offset="1" stop-color="#8f97a3"/></radialGradient>'
        + '<linearGradient id="hdcCloudG" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffffff"/><stop offset=".6" stop-color="#eef1f4"/><stop offset="1" stop-color="#b9c1ca"/></linearGradient>'
        + '<linearGradient id="hdcDarkCloudG" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#c9ced5"/><stop offset=".55" stop-color="#8d96a1"/><stop offset="1" stop-color="#5b636e"/></linearGradient>'
        + '</defs>';
      function cloud(dx, dy, scale, fill) {
        return '<g transform="translate(' + dx + ' ' + dy + ') scale(' + scale + ')" fill="url(#' + fill + ')">'
          + '<circle cx="10" cy="17" r="5"/><circle cx="15.5" cy="13" r="6.5"/><circle cx="21" cy="16.5" r="4.6"/>'
          + '<rect x="7" y="16" width="17" height="6" rx="3"/></g>';
      }
      var SUN = '<circle cx="15" cy="15" r="14" fill="url(#hdcGlowG)"/><circle cx="15" cy="15" r="7.5" fill="url(#hdcSunG)"/>';
      var MOON = '<circle cx="15" cy="15" r="13" fill="#dfe6f5" opacity=".12"/><circle cx="15" cy="15" r="7.5" fill="url(#hdcMoonG)"/>'
        + '<g fill="#7d8592" opacity=".35"><circle cx="12.5" cy="13" r="1.6"/><circle cx="17.5" cy="17.5" r="1.1"/><circle cx="16" cy="11.5" r=".7"/></g>';
      var SMALL_SUN = '<circle cx="19" cy="10" r="10" fill="url(#hdcGlowG)"/><circle cx="19" cy="10" r="5.5" fill="url(#hdcSunG)"/>';
      var SMALL_MOON = '<circle cx="19" cy="10" r="5.5" fill="url(#hdcMoonG)"/><circle cx="17.5" cy="9" r="1" fill="#7d8592" opacity=".35"/>';
      var BOLT = '<path class="hdc-bolt" d="M17 17.5 12.5 24h3.6l-2.3 6 6.4-8.2h-3.8l2.4-4.3z" fill="#ffe14d" stroke="#fff6b0" stroke-width=".5"/>';
      var ICONS = {
        clear: function (day) { return day ? SUN : MOON; },
        partly: function (day) { return (day ? SMALL_SUN : SMALL_MOON) + cloud(-1, 2, 1, 'hdcCloudG'); },
        cloudy: function () { return cloud(4, -4, .85, 'hdcDarkCloudG') + cloud(-1, 2, 1, 'hdcCloudG'); },
        rain: function () { return cloud(-1, -3, 1, 'hdcDarkCloudG'); },
        fog: function () { return cloud(-1, -2, 1, 'hdcCloudG'); },
        snow: function () { return cloud(-1, -3, 1, 'hdcCloudG'); },
        storm: function () { return cloud(-1, -4, 1, 'hdcDarkCloudG') + BOLT; }
      };
      var LABELS = { clear: '맑음', partly: '구름 조금', cloudy: '흐림', fog: '안개', rain: '비', snow: '눈', storm: '뇌우' };

      // 2026-12-31 사용자 신고("눈 오는데 비가 오네"): 서울 값은 일본 기상청 모델이라 눈을 비로 줄 때가 있다.
      // 비 코드여도 습구온도(습도를 반영한 온도)가 0.3℃ 이하면 눈으로 본다. 김포공항 관측 193시간 대조 근거는 WORK_HISTORY. 값이 없으면 코드 그대로 쓴다.
      var SNOW_WET_BULB_C = 0.3;
      function weatherKind(code, wetBulb) {
        code = Number(code);
        wetBulb = finiteOrNull(wetBulb);
        if (code === 0 || code === 1) return 'clear';
        if (code === 2) return 'partly';
        if (code === 3) return 'cloudy';
        if (code === 45 || code === 48) return 'fog';
        if ((code >= 71 && code <= 77) || code === 85 || code === 86) return 'snow';
        if (code >= 95) return 'storm';
        if ((code >= 51 && code <= 67) || (code >= 80 && code <= 82)) return wetBulb !== null && wetBulb <= SNOW_WET_BULB_C ? 'snow' : 'rain';
        return null;
      }

      function kstParts(now) {
        // 브라우저 시간대와 무관하게 KST(UTC+9, 서머타임 없음)로 표시한다.
        var k = new Date(now + 9 * 60 * 60 * 1000);
        return {
          hh: String(k.getUTCHours()).padStart(2, '0'),
          mm: String(k.getUTCMinutes()).padStart(2, '0'),
          weekday: WEEKDAYS[k.getUTCDay()],
          month: k.getUTCMonth() + 1,
          day: k.getUTCDate(),
          date: k.getUTCFullYear() + '.' + String(k.getUTCMonth() + 1).padStart(2, '0') + '.' + String(k.getUTCDate()).padStart(2, '0')
        };
      }

      function mount() {
        // skin-main.js가 대시보드를 비동기로 다시 그릴 수 있으므로 기존 자리에만 붙는다.
        if (el && el.isConnected) return true;
        el = null;
        lastText = '';
        el = document.querySelector('.home-dashboard .home-market-toolbar > .home-switch-countdown');
        if (!el) return false;
        el.hidden = true;
        el.classList.add('home-dash-clock');
        el.setAttribute('role', 'timer');
        el.setAttribute('aria-live', 'off');
        el.innerHTML = '<div class="hdc-badge hdc-badge--clock" role="button" tabindex="0" aria-haspopup="dialog" aria-label="시계 크게 보기">'
          // 2026-12-12 사용자 지시(날씨처럼 사실적으로): 아날로그 시계판. 기존 <time>은 스크린리더·datetime 계약용으로 남기고 화면에서는 숨긴다.
          + '<svg class="hdc-dial" viewBox="0 0 100 100" aria-hidden="true">'
          // 2026-12-12 사용자 지시(경주 시계 샘플 참고, 그림은 새로 그림): 시침=결승 깃발, 분침=거북이, 초침=토끼.
          + '<text class="hdc-dial-kst" x="50" y="80" text-anchor="middle">KST</text>'
          + '<g class="hdc-hand hdc-hand--h"><line x1="50" y1="50" x2="50" y2="31" stroke="#8a6a3a" stroke-width="3.2" stroke-linecap="round"/>'
          + '<path d="M50 31V20" stroke="#5c4422" stroke-width="1.6"/><path d="M50.5 20h9l-2.6 3.2 2.6 3.2h-9z" fill="#e0413a" stroke="#2a2e33" stroke-width=".8" stroke-linejoin="round"/></g>'
          + '<g class="hdc-hand hdc-hand--m"><line x1="50" y1="50" x2="50" y2="25" stroke="#7cc242" stroke-width="2.6" stroke-linecap="round"/>'
          + '<ellipse cx="50" cy="20" rx="6.4" ry="4.6" fill="#7cc242" stroke="#2a2e33" stroke-width=".9"/>'
          + '<path d="M46.5 19.5q3.5-3 7 0M47 22l6-4.5" stroke="#4e8a22" stroke-width=".8" fill="none"/>'
          + '<circle cx="57.2" cy="16.6" r="2.6" fill="#7cc242" stroke="#2a2e33" stroke-width=".9"/><circle cx="58" cy="16" r=".6" fill="#2a2e33"/>'
          + '<path d="M45.5 23.5l-1 2.2M53.5 23.8l1 2" stroke="#2a2e33" stroke-width="1.2" stroke-linecap="round"/></g>'
          + '<g class="hdc-hand hdc-hand--s"><line x1="50" y1="56" x2="50" y2="16" stroke="#9aa0a6" stroke-width="1.2" stroke-linecap="round"/>'
          + '<ellipse cx="50" cy="12" rx="4.6" ry="3.4" fill="#fff" stroke="#2a2e33" stroke-width=".9"/><circle cx="45.6" cy="11" r="1.5" fill="#fff" stroke="#2a2e33" stroke-width=".7"/>'
          + '<circle cx="54" cy="8.4" r="2.6" fill="#fff" stroke="#2a2e33" stroke-width=".9"/><circle cx="54.9" cy="8" r=".55" fill="#2a2e33"/>'
          + '<path d="M53 6.2q-1.6-4.4-.4-5.2q1.2.4 1.6 4.8M55 6.2q.6-4.2 2-4.6q.9.9-.6 5" fill="#fff" stroke="#2a2e33" stroke-width=".8"/>'
          + '<path d="M47.5 15l-1.2 2.4M52 15.2l.8 2.4" stroke="#2a2e33" stroke-width="1" stroke-linecap="round"/></g>'
          + '<circle class="hdc-pin" cx="50" cy="50" r="2.6"/></svg>'
          + '<time class="hdc-time"></time></div>'
          + '<div class="hdc-badge hdc-badge--cal" role="button" tabindex="0" aria-haspopup="dialog" aria-label="달력 크게 보기"><svg class="hdc-orbit" viewBox="0 0 100 100" aria-hidden="true"></svg>'
          + '<span class="hdc-date"><span class="hdc-sub hdc-month"></span><b class="hdc-sub hdc-weekday"></b></span><strong class="hdc-day"></strong>'
          + '</div>'
          + '<div class="hdc-badge hdc-badge--weather hdc-weather" data-state="empty" role="button" tabindex="0" aria-haspopup="dialog" aria-label="날씨 크게 보기">'
          + '<span class="hdc-fx" aria-hidden="true"></span><svg class="hdc-icon" viewBox="0 0 30 30" aria-hidden="true"></svg>'
          + '<span class="hdc-temp">–</span><span class="hdc-sub hdc-cond">날씨</span></div>';
        timeEl = el.querySelector('.hdc-time');
        handH = el.querySelector('.hdc-hand--h');
        handM = el.querySelector('.hdc-hand--m');
        handS = el.querySelector('.hdc-hand--s');
        calEl = el.querySelector('.hdc-badge--cal');
        orbitEl = el.querySelector('.hdc-orbit');
        monthEl = el.querySelector('.hdc-month');
        dayEl = el.querySelector('.hdc-day');
        weekdayEl = el.querySelector('.hdc-weekday');
        weatherEl = el.querySelector('.hdc-weather');
        iconEl = el.querySelector('.hdc-icon');
        tempEl = el.querySelector('.hdc-temp');
        condEl = el.querySelector('.hdc-cond');
        el.onclick = function (event) { openZoom(event.target.closest('.hdc-badge')); };
        el.onkeydown = function (event) {
          var badge = event.target.closest('.hdc-badge');
          if (!badge || (event.key !== 'Enter' && event.key !== ' ')) return;
          event.preventDefault();
          openZoom(badge);
        };
        renderWeather();
        return true;
      }

      // 2026-12-29 사용자 지시(시안 B): 달력 뱃지를 24시간 다이얼로. 하루를 원으로 놓고 국내·미국 정규장 시간을 호로, 지금 시각을 점으로 표시한다.
      // 세션·휴장 판정은 공용 MarketHours만 쓴다. 자정이 맨 위이고 시계 방향이다.
      function orbitPoint(minutes, radius) {
        var a = minutes / 1440 * Math.PI * 2 - Math.PI / 2;
        return (50 + radius * Math.cos(a)).toFixed(2) + ' ' + (50 + radius * Math.sin(a)).toFixed(2);
      }

      function orbitArc(from, to, name) {
        return '<path class="hdc-arc hdc-arc--' + name + '" d="M' + orbitPoint(from, 43) + 'A43 43 0 ' + (to - from > 720 ? 1 : 0) + ' 1 ' + orbitPoint(to, 43) + '"/>';
      }

      // 하루를 step분 간격으로 물어 같은 구간끼리 묶는다. 경계는 모두 30분 단위다(조기 마감·서머타임 포함).
      function orbitRuns(dayStart, pick) {
        var runs = [], last = null;
        for (var m = 0; m < 1440; m += 30) {
          var name = pick(new Date(dayStart + m * 60000));
          if (last && last.name === name) last.to = m + 30;
          else { last = { name: name, from: m, to: m + 30 }; runs.push(last); }
        }
        return runs.filter(function (run) { return run.name; });
      }

      function hhmm(minutes) {
        return String(Math.floor(minutes / 60) % 24).padStart(2, '0') + ':' + String(minutes % 60).padStart(2, '0');
      }

      function buildOrbit(dayStart, hours) {
        var kr = orbitRuns(dayStart, function (at) {
          var phase = hours.krCash(at).phase;
          return phase === 'regular' ? 'kr' : phase === 'pre' || phase === 'preAuction' || phase === 'after' ? 'kr-ext' : '';
        });
        var us = orbitRuns(dayStart, function (at) { return hours.us(at).phase === 'regular' ? 'us' : ''; });
        orbitArcs = us.concat(kr).map(function (run) { return orbitArc(run.from, run.to, run.name); }).join('');
        var krDay = kr.filter(function (run) { return run.name === 'kr'; })[0];
        var dawn = us.filter(function (run) { return run.from === 0; })[0], night = us.filter(function (run) { return run.from >= 720; })[0];
        orbitNote = '<span class="hdc-key hdc-key--kr">국내 ' + (krDay ? hhmm(krDay.from) + '–' + hhmm(krDay.to) : '휴장') + '</span>'
          + '<span class="hdc-key hdc-key--us">미국 ' + (night ? hours.us(new Date(dayStart + night.from * 60000)).kst.regular.replace('~', '–') : dawn ? '새벽 ' + hhmm(dawn.to) + '까지' : '휴장') + '</span>';
        var marks = '';
        for (var h = 0; h < 24; h++) if (h % 6 && h % 12 !== 1 && h % 12 !== 11) marks += 'M' + orbitPoint(h * 60, 38) + 'L' + orbitPoint(h * 60, 36.6);
        // 눈금과 시각 숫자는 크게 볼 때만 보인다(css). 일반 시계와 헷갈리지 않게 자정·정오를 함께 적는다.
        orbitArcs = '<circle class="hdc-track" cx="50" cy="50" r="43"/>' + orbitArcs + '<g class="hdc-orbit-detail"><path d="' + marks + '"/>'
          + '<text x="50" y="18.8">자정 0시</text><text x="81" y="51.8">6시</text><text x="50" y="84.8">정오 12시</text><text x="19.6" y="51.8">18시</text></g>';
      }

      // 다이얼 가운데 한 줄: 국내장이 열려 있으면 국내, 아니면 미국 정규장, 둘 다 아니면 쉬는 이유.
      function orbitState(now, hours, dateKey) {
        var at = new Date(now), kr = hours.krCash(at);
        if (kr.phase !== 'closed') return kr.label;
        if (hours.us(at).phase === 'regular') return '미국 정규장';
        if (!hours.isKrHoliday(at)) return kr.label;
        var info = hours.krHolidayInfo && hours.krHolidayInfo(dateKey), name = info && info.name;
        return name ? (/휴장$/.test(name) ? name : name + ' 휴장') : '주말 휴장';
      }

      function renderOrbit(now, p) {
        var hours = window.MarketHours;
        if (!orbitEl || !hours) return;
        var minutes = Number(p.hh) * 60 + Number(p.mm), dateKey = p.date.replace(/\./g, '-');
        if (orbitKey !== dateKey) {
          buildOrbit(Date.parse(dateKey + 'T00:00:00+09:00'), hours);
          orbitKey = dateKey;
        }
        var dot = orbitPoint(minutes, 43).split(' ');
        orbitEl.innerHTML = orbitArcs + '<text class="hdc-orbit-state" x="50" y="71.5">' + p.hh + ':' + p.mm + ' ' + orbitState(now, hours, dateKey) + '</text>'
          + '<circle class="hdc-now" cx="' + dot[0] + '" cy="' + dot[1] + '" r="4.6"/>';
      }

      // 2026-12-29 사용자 지시: 뱃지를 누르면 모달로 크게 본다. 누른 뱃지를 그대로 복제해 CSS zoom으로 키우므로
      // 그림·색·움직임은 작은 뱃지와 항상 같다. 뱃지와 같은 스타일 범위(.home-editorial-page) 안에 둔다.
      function openZoom(badge) {
        var page = badge && badge.closest('.home-editorial-page');
        if (!page) return;
        if (!zoomEl || !zoomEl.isConnected) {
          zoomEl = document.createElement('dialog');
          zoomEl.className = 'hdc-zoom';
          zoomEl.innerHTML = '<button type="button" class="hdc-zoom-close" aria-label="닫기">×</button>'
            + '<div class="hdc-zoom-stage home-switch-countdown" aria-hidden="true"></div>'
            + '<p class="hdc-zoom-main"></p><p class="hdc-zoom-note"></p>';
          // 상자가 보이지 않으므로 어디를 눌러도 닫는다.
          zoomEl.addEventListener('click', function () { zoomEl.close(); });
          page.appendChild(zoomEl);
        }
        zoomKind = badge.classList.contains('hdc-badge--clock') ? 'clock' : badge.classList.contains('hdc-badge--cal') ? 'cal' : 'weather';
        zoomEl.setAttribute('aria-label', { clock: '시계', cal: '달력', weather: '날씨' }[zoomKind]);
        zoomHtml = '';
        renderZoom();
        if (!zoomEl.open) zoomEl.showModal();
      }

      function renderZoom() {
        var badge = el && el.querySelector('.hdc-badge--' + zoomKind);
        if (!badge) return;
        // 내용이 바뀐 때만 다시 그려 날씨 움직임이 매초 처음으로 돌아가지 않게 한다.
        if (badge.outerHTML !== zoomHtml) {
          zoomHtml = badge.outerHTML;
          var copy = badge.cloneNode(true);
          ['role', 'tabindex', 'aria-haspopup', 'aria-label', 'title'].forEach(function (name) { copy.removeAttribute(name); });
          zoomEl.querySelector('.hdc-zoom-stage').replaceChildren(copy);
        }
        var now = Date.now(), p = kstParts(now), date = p.date.split('.').map(Number);
        var main = date[0] + '년 ' + date[1] + '월 ' + date[2] + '일 ' + p.weekday, note = '한국 시간';
        if (zoomKind === 'clock') {
          note = main + ' · 한국 시간';
          main = p.hh + ':' + p.mm + ':' + String(new Date(now).getUTCSeconds()).padStart(2, '0');
        } else if (zoomKind === 'weather') {
          var speed = weather ? finiteOrNull(weather.wind_speed_10m) : null;
          main = badge.getAttribute('title') || '날씨 정보를 받지 못했습니다';
          note = '서울시청 기준' + (weather && weather.observedAt ? ' · ' + weather.observedAt + ' 기상청 관측' : weather && weather.time ? ' · ' + String(weather.time).slice(11, 16) + ' 자료' : '')
            + (speed !== null ? ' · 바람 ' + Math.round(speed) + 'm/s' : '');
        }
        zoomEl.querySelector('.hdc-zoom-main').textContent = main;
        var noteEl = zoomEl.querySelector('.hdc-zoom-note');
        // 달력은 장 시간 두 칸(고정 문구와 시각뿐이라 외부 글자가 들어가지 않는다), 나머지는 글자 한 줄.
        if (zoomKind === 'cal' && orbitNote) { if (noteEl.innerHTML !== orbitNote) noteEl.innerHTML = orbitNote; }
        else noteEl.textContent = note;
      }

      // 2026-12-20 사용자 지시: 툴바 뒤 효과는 실제 날씨를 따른다. 눈=눈, 비=비, 뇌우=번개 치는 비, 그 외(맑음·구름·안개·낮밤)와 미수신은 표시 없음.
      function setSky(kind) {
        var bar = weatherEl && weatherEl.closest ? weatherEl.closest('.home-market-toolbar') : null;
        if (!bar) return;
        var sky = kind === 'snow' || kind === 'rain' || kind === 'storm' ? kind : '';
        if (sky) bar.setAttribute('data-sky', sky); else bar.removeAttribute('data-sky');
        if (sky === 'rain' || sky === 'storm') bar.setAttribute('data-rain', String(rainLevel()));
        else bar.removeAttribute('data-rain');
      }

      // 2026-12-28 사용자 지시: 웅덩이 개수는 비 양을 따른다. 시간당 0.5mm 미만 1, 1mm 미만 2, 3mm 미만 3, 그 이상 4단계.
      // current.precipitation은 interval(초) 동안 내린 양이라 시간당으로 바꾼다. 양이 없으면 날씨 코드의 약함·보통·강함을 쓴다.
      function rainLevel() {
        var amount = finiteOrNull(weather.precipitation), code = Number(weather.weather_code);
        if (amount === null || amount < 0) {
          return [65, 67, 82, 97, 99].indexOf(code) >= 0 ? 4 : [55, 63, 81, 95, 96].indexOf(code) >= 0 ? 3
            : [53, 57, 61, 66, 80].indexOf(code) >= 0 ? 2 : 1;
        }
        var perHour = amount * 3600 / (Number(weather.interval) || 3600);
        return perHour >= 3 ? 4 : perHour >= 1 ? 3 : perHour >= 0.5 ? 2 : 1;
      }

      // 2026-12-31 사용자 지시: 기온·눈비는 기상청 관측값(VM /weather/now)으로 맞추고, 하늘 상태와 바람은 Open-Meteo를 그대로 쓴다.
      // 관측이 2시간 넘게 지났거나 값이 없으면 Open-Meteo만 쓴다. 진눈깨비는 눈으로 그린다.
      function withObserved(base, obs, now) {
        var temp = obs && obs.available ? finiteOrNull(obs.temperature) : null, seen = Date.parse(obs && obs.observedAt || '');
        var wet = { none: null, rain: 'rain', snow: 'snow', sleet: 'snow' }, type = obs && obs.precipitation;
        if (!base || temp === null || !Object.prototype.hasOwnProperty.call(wet, type) || !(now - seen <= 2 * 60 * 60 * 1000)) return base;
        var out = {}, mm = finiteOrNull(obs.rainMm1h), was = weatherKind(base.weather_code, base.wet_bulb_temperature_2m);
        Object.keys(base).forEach(function (key) { out[key] = base[key]; });
        out.temperature_2m = temp;
        out.observedAt = new Date(seen + 9 * 60 * 60 * 1000).toISOString().slice(11, 16);
        // 비가 안 오는 관측인데 예보가 비·눈이면 흐림으로 둔다. 뇌우는 관측이 비일 때만 남긴다.
        out.kind = wet[type] ? (was === 'storm' && type === 'rain' ? 'storm' : wet[type]) : was === 'rain' || was === 'snow' || was === 'storm' ? 'cloudy' : was;
        out.label = type === 'sleet' ? '진눈깨비' : '';
        if (wet[type] === 'rain' && mm !== null) { out.precipitation = mm; out.interval = 3600; }
        return out;
      }

      function finiteOrNull(value) {
        return value === null || value === undefined || value === '' || !isFinite(Number(value)) ? null : Number(value);
      }

      // 눈·비(data-sky)와 별개로 겹쳐 나온다. 결측·실패는 바람 없음으로 추정하지 않고 표시만 하지 않는다.
      function renderWind() {
        var bar = weatherEl && weatherEl.closest ? weatherEl.closest('.home-market-toolbar') : null;
        if (!bar) return;
        var speed = weather ? finiteOrNull(weather.wind_speed_10m) : null, gust = weather ? finiteOrNull(weather.wind_gusts_10m) : null;
        var wind = typhoon ? 'typhoon' : (speed !== null && speed >= WIND_MS) || (gust !== null && gust >= GUST_MS) ? 'strong' : '';
        if (!wind) { bar.removeAttribute('data-wind'); return; }
        if (!bar.querySelector('.home-whirl')) {
          var whirl = document.createElement('span');
          whirl.className = 'home-whirl';
          whirl.setAttribute('aria-hidden', 'true');
          bar.appendChild(whirl);
        }
        bar.setAttribute('data-wind', wind);
        var note = typhoon ? ' · 태풍 ' + typhoon + ' 접근' : ' · 강한 바람';
        if (gust !== null) note += ' (순간풍속 ' + Math.round(gust) + 'm/s)';
        weatherEl.setAttribute('title', (weatherEl.getAttribute('title') || '') + note);
      }

      function distanceKm(lat, lon) {
        var rad = Math.PI / 180, a = 36 * rad, b = lat * rad;
        var c = Math.sin(a) * Math.sin(b) + Math.cos(a) * Math.cos(b) * Math.cos((lon - 127.8) * rad);
        return 6371 * Math.acos(Math.min(1, Math.max(-1, c)));
      }

      function nearTyphoon(data, now) {
        var hit = ((data && data.features) || []).filter(function (f) {
          var p = f.properties || {}, xy = (f.geometry && f.geometry.coordinates) || [];
          var seen = Date.parse(String(p.todate || '') + 'Z');
          return p.eventtype === 'TC' && isFinite(seen) && now - seen <= TYPHOON_FRESH_MS
            && typeof xy[0] === 'number' && typeof xy[1] === 'number' && distanceKm(xy[1], xy[0]) <= TYPHOON_KM;
        })[0];
        return hit ? String(hit.properties.eventname || '').replace(/-\d+$/, '') || '이름 미상' : '';
      }

      function loadTyphoon(now) {
        if (typhoonAt && now - typhoonAt < WEATHER_TTL_MS) return;
        var http = window.NineHttp;
        if (!http || typeof http.json !== 'function') return;
        typhoonAt = now;
        var day = function (t) { return new Date(t).toISOString().slice(0, 10); };
        http.json(TYPHOON_URL + '&fromdate=' + day(now - 2 * 86400000) + '&todate=' + day(now + 86400000), { timeoutMs: 10000, ttlMs: WEATHER_TTL_MS }).then(function (data) {
          typhoon = nearTyphoon(data, now);
          renderWeather();
        }, function () {
          // 진행 중인 태풍이 없으면 빈 응답(204)이라 여기로 온다. 표시하지 않고 30분 뒤 다시 본다.
          typhoon = '';
          renderWeather();
        });
      }

      function renderWeather() {
        paintWeather();
        renderWind();
      }

      function paintWeather() {
        if (!weatherEl) return;
        var kind = weather && (weather.kind || weatherKind(weather.weather_code, weather.wet_bulb_temperature_2m));
        var label = weather && weather.label || LABELS[kind];
        var rawTemp = weather ? weather.temperature_2m : null;
        var temp = rawTemp === null || rawTemp === undefined || rawTemp === '' ? null : Number(rawTemp);
        // 결측·실패는 0℃나 맑음으로 바꾸지 않고 '–'(미수신)으로 둔다.
        if (!kind || temp === null || !isFinite(temp)) {
          weatherEl.setAttribute('data-state', 'empty');
          weatherEl.removeAttribute('data-kind');
          weatherEl.removeAttribute('data-day');
          setSky('');
          iconEl.innerHTML = '';
          tempEl.textContent = '–';
          condEl.textContent = '날씨';
          weatherEl.setAttribute('title', '날씨 정보를 받지 못했습니다');
          return;
        }
        var isDay = Number(weather.is_day) !== 0;
        weatherEl.setAttribute('data-state', 'ok');
        weatherEl.setAttribute('data-kind', kind);
        weatherEl.setAttribute('data-day', isDay ? '1' : '0');
        setSky(kind);
        iconEl.innerHTML = DEFS + ICONS[kind](isDay);
        tempEl.textContent = Math.round(temp) + '°';
        condEl.textContent = label;
        weatherEl.setAttribute('title', '서울 ' + label + ' ' + Math.round(temp) + '°C');
      }

      function loadWeather(now) {
        if (weatherLoading || (weatherAt && now - weatherAt < WEATHER_TTL_MS)) return;
        var http = window.NineHttp;
        if (!http || typeof http.json !== 'function') return;
        weatherLoading = true;
        var api = window.NineAPI;
        var observed = api && typeof api.weatherNow === 'function' ? api.weatherNow().catch(function () { return null; }) : Promise.resolve(null);
        Promise.all([http.json(WEATHER_URL, { timeoutMs: 10000, ttlMs: WEATHER_TTL_MS }), observed]).then(function (got) {
          var data = got[0];
          weather = withObserved(data && data.current ? data.current : null, got[1], Date.now());
          weatherAt = Date.now();
          renderWeather();
        }, function () {
          // 실패 시 마지막 정상값은 유지하고, 5분 뒤 다시 시도한다.
          weatherAt = Date.now() - WEATHER_TTL_MS + 5 * 60 * 1000;
        }).then(function () { weatherLoading = false; });
      }

      function tick() {
        if (!mount()) return;
        var now = Date.now();
        var p = kstParts(now);
        var text = p.hh + ':' + p.mm + ' ' + p.weekday + ' ' + p.date;
        if (text !== lastText) {
          timeEl.textContent = p.hh + ':' + p.mm;
          timeEl.setAttribute('datetime', p.date.replace(/\./g, '-') + 'T' + p.hh + ':' + p.mm + '+09:00');
          monthEl.textContent = p.month + '월';
          dayEl.textContent = String(p.day);
          weekdayEl.textContent = p.weekday;
          renderOrbit(now, p);
          el.setAttribute('aria-label', '한국 시간 ' + p.date + ' ' + p.weekday + ' ' + p.hh + '시 ' + p.mm + '분');
          lastText = text;
        }
        // 바늘은 매 초 돌린다(초침 포함). KST 기준.
        var k = new Date(now + 9 * 60 * 60 * 1000);
        var sec = k.getUTCSeconds(), min = k.getUTCMinutes() + sec / 60, hr = (k.getUTCHours() % 12) + min / 60;
        handH.setAttribute('transform', 'rotate(' + (hr * 30).toFixed(2) + ' 50 50)');
        handM.setAttribute('transform', 'rotate(' + (min * 6).toFixed(2) + ' 50 50)');
        handS.setAttribute('transform', 'rotate(' + (sec * 6) + ' 50 50)');
        calEl.setAttribute('data-dow', String(k.getUTCDay()));
        el.hidden = false;
        loadWeather(now);
        loadTyphoon(now);
        if (zoomEl && zoomEl.open) renderZoom();
      }

      window.HomeSwitchCountdown = { refresh: tick };
      tick();
      // 백그라운드 탭에서는 멈추고, 다시 보이면 즉시 갱신한다(분 단위 표시라 1초 간격으로 충분).
      setInterval(function () { if (!document.hidden) tick(); }, 1000);
      document.addEventListener('visibilitychange', function () {
        if (!document.hidden) tick();
      });
      window.addEventListener('home-market-change', tick);
    })();
