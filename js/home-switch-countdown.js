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
        + '&current=temperature_2m,weather_code,is_day&timezone=Asia%2FSeoul';
      var WEATHER_TTL_MS = 30 * 60 * 1000;
      var WEEKDAYS = ['일요일', '월요일', '화요일', '수요일', '목요일', '금요일', '토요일'];
      var el = null, timeEl = null, monthEl = null, dayEl = null, weekdayEl = null;
      var iconEl = null, tempEl = null, weatherEl = null, condEl = null;
      var lastText = '', weather = null, weatherAt = 0, weatherLoading = false;

      // 라인 아이콘(stroke=currentColor). 그림 모양은 WMO 날씨 코드 묶음별로 고른다.
      var SUN = '<circle cx="15" cy="12" r="4.2"/><path d="M15 3.5v2M15 18.5v2M6.5 12h2M21.5 12h2M9 6l1.4 1.4M19.6 16.6 21 18M9 18l1.4-1.4M19.6 7.4 21 6"/>';
      var MOON = '<path d="M19.5 15.5A7 7 0 0 1 11 6a7 7 0 1 0 8.5 9.5z"/>';
      var CLOUD = '<path d="M8 24h13.5a4.5 4.5 0 0 0 .4-9A6.5 6.5 0 0 0 9.6 14.2 4.9 4.9 0 0 0 8 24z"/>';
      var SMALL_SUN = '<circle cx="21" cy="9" r="3.4"/><path d="M21 2.4v1.4M27.6 9h-1.4M25.7 4.3l-1 1M25.7 13.7l-1-1M16.3 4.3l1 1"/>';
      var SMALL_MOON = '<path d="M25.5 11.5A5 5 0 0 1 19.5 5a5 5 0 1 0 6 6.5z"/>';
      var ICONS = {
        clear: function (day) { return day ? SUN : MOON; },
        partly: function (day) { return (day ? SMALL_SUN : SMALL_MOON) + CLOUD; },
        cloudy: function () { return CLOUD; },
        rain: function () { return '<path d="M8 20h13.5a4.5 4.5 0 0 0 .4-9A6.5 6.5 0 0 0 9.6 10.2 4.9 4.9 0 0 0 8 20z"/><path d="M10.5 23.5l-1 3M15.5 23.5l-1 3M20.5 23.5l-1 3"/>'; },
        fog: function () { return '<path d="M5 12h20M3 17h22M7 22h18"/>'; },
        snow: function () { return '<path d="M8 20h13.5a4.5 4.5 0 0 0 .4-9A6.5 6.5 0 0 0 9.6 10.2 4.9 4.9 0 0 0 8 20z"/><path d="M10 25h.01M15 27h.01M20 25h.01"/>'; },
        storm: function () { return '<path d="M8 20h13.5a4.5 4.5 0 0 0 .4-9A6.5 6.5 0 0 0 9.6 10.2 4.9 4.9 0 0 0 8 20z"/><path d="M15.5 21 13 25.5h3.5L14 30"/>'; }
      };
      var LABELS = { clear: '맑음', partly: '구름 조금', cloudy: '흐림', fog: '안개', rain: '비', snow: '눈', storm: '뇌우' };

      function weatherKind(code) {
        code = Number(code);
        if (code === 0 || code === 1) return 'clear';
        if (code === 2) return 'partly';
        if (code === 3) return 'cloudy';
        if (code === 45 || code === 48) return 'fog';
        if ((code >= 71 && code <= 77) || code === 85 || code === 86) return 'snow';
        if (code >= 95) return 'storm';
        if ((code >= 51 && code <= 67) || (code >= 80 && code <= 82)) return 'rain';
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
        el.innerHTML = '<div class="hdc-badge hdc-badge--clock"><time class="hdc-time"></time><span class="hdc-sub">KST</span></div>'
          + '<div class="hdc-badge hdc-badge--cal"><span class="hdc-sub hdc-month"></span><strong class="hdc-day"></strong><span class="hdc-sub hdc-weekday"></span></div>'
          + '<div class="hdc-badge hdc-badge--weather hdc-weather" data-state="empty">'
          + '<svg class="hdc-icon" viewBox="0 0 30 30" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"></svg>'
          + '<span class="hdc-temp">–</span><span class="hdc-sub hdc-cond">날씨</span></div>';
        timeEl = el.querySelector('.hdc-time');
        monthEl = el.querySelector('.hdc-month');
        dayEl = el.querySelector('.hdc-day');
        weekdayEl = el.querySelector('.hdc-weekday');
        weatherEl = el.querySelector('.hdc-weather');
        iconEl = el.querySelector('.hdc-icon');
        tempEl = el.querySelector('.hdc-temp');
        condEl = el.querySelector('.hdc-cond');
        renderWeather();
        return true;
      }

      function renderWeather() {
        if (!weatherEl) return;
        var kind = weather && weatherKind(weather.weather_code);
        var rawTemp = weather ? weather.temperature_2m : null;
        var temp = rawTemp === null || rawTemp === undefined || rawTemp === '' ? null : Number(rawTemp);
        // 결측·실패는 0℃나 맑음으로 바꾸지 않고 '–'(미수신)으로 둔다.
        if (!kind || temp === null || !isFinite(temp)) {
          weatherEl.setAttribute('data-state', 'empty');
          iconEl.innerHTML = '';
          tempEl.textContent = '–';
          condEl.textContent = '날씨';
          weatherEl.setAttribute('title', '날씨 정보를 받지 못했습니다');
          return;
        }
        weatherEl.setAttribute('data-state', 'ok');
        iconEl.innerHTML = ICONS[kind](Number(weather.is_day) !== 0);
        tempEl.textContent = Math.round(temp) + '°';
        condEl.textContent = LABELS[kind];
        weatherEl.setAttribute('title', '서울 ' + LABELS[kind] + ' ' + Math.round(temp) + '°C');
      }

      function loadWeather(now) {
        if (weatherLoading || (weatherAt && now - weatherAt < WEATHER_TTL_MS)) return;
        var http = window.NineHttp;
        if (!http || typeof http.json !== 'function') return;
        weatherLoading = true;
        http.json(WEATHER_URL, { timeoutMs: 10000, ttlMs: WEATHER_TTL_MS }).then(function (data) {
          weather = data && data.current ? data.current : null;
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
          el.setAttribute('aria-label', '한국 시간 ' + p.date + ' ' + p.weekday + ' ' + p.hh + '시 ' + p.mm + '분');
          lastText = text;
        }
        el.hidden = false;
        loadWeather(now);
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
