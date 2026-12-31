'use strict';
// 2026-12-08: 홈 툴바 카운트다운 → 원형 뱃지 3개(시계·달력·날씨). KST 표시·날씨 렌더·결측 표시·재조회 간격을 검증한다.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const source = fs.readFileSync('js/home-switch-countdown.js', 'utf8');

function node() {
  return { textContent: '', innerHTML: '', hidden: true, attrs: {}, setAttribute(k, v) { this.attrs[k] = v; }, getAttribute(k) { return this.attrs[k] ?? null; }, removeAttribute(k) { delete this.attrs[k]; } };
}
function boot(iso, reply, storms, observed) {
  const parts = {};
  for (const k of ['.hdc-time', '.hdc-hand--h', '.hdc-hand--m', '.hdc-hand--s', '.hdc-badge--cal', '.hdc-month', '.hdc-day', '.hdc-weekday', '.hdc-weather', '.hdc-icon', '.hdc-temp', '.hdc-cond']) parts[k] = node();
  const clock = Object.assign(node(), { isConnected: true, classList: { add() {} }, querySelector: q => parts[q] });
  let now = Date.parse(iso);
  class FixedDate extends Date { constructor(...a) { super(...(a.length ? a : [now])); } static now() { return now; } }
  const calls = [], stormCalls = [], intervals = [];
  const http = { json(url, opts) { if (/gdacs/.test(url)) { stormCalls.push(url); return storms ? Promise.resolve(storms) : Promise.reject(new Error('204')); } calls.push({ url, opts }); return reply(calls.length); } };
  vm.runInNewContext(source, {
    Date: FixedDate, Number, Math, String, isFinite,
    document: { body: { id: 'tt-body-index' }, hidden: false, querySelector: () => clock, createElement: () => node(), addEventListener() {} },
    Promise, Object, window: { NineHttp: http, NineAPI: observed && { weatherNow: observed }, addEventListener() {} },
    setInterval: fn => intervals.push(fn)
  });
  return { clock, parts, calls, stormCalls, tick: () => intervals[0](), advance: ms => { now += ms; } };
}
const flush = () => new Promise(r => setImmediate(r));

(async () => {
  // UTC 2026-12-08 06:07 = KST 15:07 화요일
  const ok = boot('2026-12-08T06:07:30Z', () => Promise.resolve({ current: { temperature_2m: 2.6, weather_code: 2, is_day: 1 } }));
  assert.equal(ok.clock.hidden, false);
  assert.equal(ok.parts['.hdc-time'].textContent, '15:07');
  assert.match(ok.clock.innerHTML, /hdc-badge--clock[\s\S]*hdc-badge--cal[\s\S]*hdc-badge--weather/, 'clock, calendar, weather in order');
  assert.equal(ok.parts['.hdc-month'].textContent, '12월');
  assert.equal(ok.parts['.hdc-day'].textContent, '8');
  assert.equal(ok.parts['.hdc-weekday'].textContent, '화요일');
  assert.equal(ok.parts['.hdc-hand--s'].attrs.transform, 'rotate(180 50 50)');
  assert.equal(ok.parts['.hdc-badge--cal'].attrs['data-dow'], '2');
  assert.match(ok.clock.attrs['aria-label'], /2026.12.08 화요일 15시 07분/);
  await flush(); await flush();
  assert.equal(ok.parts['.hdc-weather'].attrs['data-state'], 'ok');
  assert.equal(ok.parts['.hdc-temp'].textContent, '3°');
  assert.equal(ok.parts['.hdc-cond'].textContent, '구름 조금');
  assert.match(ok.parts['.hdc-icon'].innerHTML, /circle/);
  assert.match(ok.calls[0].url, /api\.open-meteo\.com/);
  assert.match(ok.calls[0].url, /timezone=Asia%2FSeoul/);
  // 30분 안에는 다시 부르지 않는다.
  ok.advance(10 * 60 * 1000); ok.tick();
  assert.equal(ok.calls.length, 1);
  ok.advance(21 * 60 * 1000); ok.tick();
  assert.equal(ok.calls.length, 2);

  // 자정 경계: UTC 15:00 = KST 다음날 00:00
  const mid = boot('2026-12-08T15:00:00Z', () => new Promise(() => {}));
  assert.equal(mid.parts['.hdc-time'].textContent, '00:00');
  assert.equal(mid.parts['.hdc-day'].textContent, '9');
  assert.equal(mid.parts['.hdc-weekday'].textContent, '수요일');

  // 실패·결측은 0°나 맑음으로 바꾸지 않고 '–'로 둔다.
  const fail = boot('2026-12-08T06:07:30Z', () => Promise.reject(new Error('net')));
  await flush(); await flush();
  assert.notEqual(fail.parts['.hdc-weather'].attrs['data-state'], 'ok', 'failed fetch never renders a value');
  assert.notEqual(fail.parts['.hdc-temp'].textContent, '0°');
  assert.equal(fail.clock.hidden, false, 'clock still shows without weather');
  const missing = boot('2026-12-08T06:07:30Z', () => Promise.resolve({ current: { weather_code: 3 } }));
  await flush(); await flush();
  assert.equal(missing.parts['.hdc-weather'].attrs['data-state'], 'empty');
  assert.equal(missing.parts['.hdc-temp'].textContent, '–');
  const nullTemp = boot('2026-12-08T06:07:30Z', () => Promise.resolve({ current: { temperature_2m: null, weather_code: 0, is_day: 1 } }));
  await flush(); await flush();
  assert.equal(nullTemp.parts['.hdc-temp'].textContent, '–', 'null temperature is not 0°');
  // 툴바 배경 효과는 날짜와 무관하게 실제 날씨만 따른다(눈·비·뇌우, 그 외는 표시 없음).
  for (const [code, sky] of [[73, 'snow'], [61, 'rain'], [95, 'storm'], [0, undefined], [3, undefined]]) {
    const bar = { attrs: {}, setAttribute(k, v) { this.attrs[k] = v; }, removeAttribute(k) { delete this.attrs[k]; } };
    const w = boot('2026-12-24T06:07:30Z', () => Promise.resolve({ current: { temperature_2m: -1, weather_code: code, is_day: 1 } }));
    w.parts['.hdc-weather'].closest = () => bar;
    await flush(); await flush();
    assert.equal(bar.attrs['data-sky'], sky, `weather code ${code}`);
  }
  // 비 코드라도 습구온도 0.3℃ 이하면 눈(2026-12-31 실제 응답: 코드 55, 0.4℃, 습구 -0.2℃). 값이 없거나 높으면 비, 뇌우·흐림은 그대로.
  for (const [code, wet, sky, label] of [[55, -0.2, 'snow', '눈'], [61, 0.3, 'snow', '눈'], [61, 0.4, 'rain', '비'], [55, null, 'rain', '비'], [55, undefined, 'rain', '비'], [95, -1, 'storm', '뇌우'], [3, -5, undefined, '흐림']]) {
    const bar = node();
    const w = boot('2026-12-31T06:07:30Z', () => Promise.resolve({ current: { temperature_2m: 0.4, weather_code: code, is_day: 1, precipitation: 0.28, interval: 900, wet_bulb_temperature_2m: wet } }));
    w.parts['.hdc-weather'].closest = () => bar;
    await flush(); await flush();
    assert.equal(bar.attrs['data-sky'], sky, `wet bulb ${code}/${wet}`);
    assert.equal(w.parts['.hdc-cond'].textContent, label);
    if (sky === 'snow') assert.equal(bar.attrs['data-rain'], undefined, '눈이면 웅덩이 없음');
  }
  // 기상청 관측이 있으면 기온·눈비를 관측값으로, 없거나 오래됐거나 실패하면 Open-Meteo 그대로.
  const seen = '2026-12-31T15:00:00+09:00', obs = o => Object.assign({ available: true, observedAt: seen, temperature: -0.6, precipitation: 'snow', rainMm1h: 0 }, o);
  for (const [name, reply, code, label, temp, sky, level] of [
    ['snow', () => Promise.resolve(obs()), 55, '눈', '-1°', 'snow', undefined], ['sleet', () => Promise.resolve(obs({ precipitation: 'sleet' })), 3, '진눈깨비', '-1°', 'snow', undefined],
    ['rain', () => Promise.resolve(obs({ precipitation: 'rain', temperature: 3.2, rainMm1h: 1.5 })), 3, '비', '3°', 'rain', '3'],
    ['dry', () => Promise.resolve(obs({ precipitation: 'none', temperature: 5 })), 61, '흐림', '5°', undefined, undefined], ['dry clear', () => Promise.resolve(obs({ precipitation: 'none', temperature: 5 })), 0, '맑음', '5°', undefined, undefined],
    ['old', () => Promise.resolve(obs({ observedAt: '2026-12-31T12:00:00+09:00' })), 61, '비', '4°', 'rain', '1'], ['off', () => Promise.resolve({ available: false }), 61, '비', '4°', 'rain', '1'],
    ['bad', () => Promise.resolve(obs({ temperature: null })), 61, '비', '4°', 'rain', '1'], ['fail', () => Promise.reject(new Error('x')), 61, '비', '4°', 'rain', '1']
  ]) {
    const bar = node();
    const w = boot('2026-12-31T06:30:00Z', () => Promise.resolve({ current: { temperature_2m: 4, weather_code: code, is_day: 1, precipitation: 0.05, interval: 900, wet_bulb_temperature_2m: 3 } }), null, reply);
    w.parts['.hdc-weather'].closest = () => bar;
    for (let i = 0; i < 4; i++) await flush();
    assert.deepEqual([w.parts['.hdc-cond'].textContent, w.parts['.hdc-temp'].textContent, bar.attrs['data-sky'], bar.attrs['data-rain']], [label, temp, sky, level], 'observed ' + name);
  }
  // 웅덩이 개수 단계: 15분 강수량은 시간당으로 바꾸고, 양이 없으면 날씨 코드로 정한다. 비가 아니면 단계 없음.
  for (const [code, precipitation, interval, level] of [
    [51, 0, 900, '1'], [53, 0.1, 900, '1'], [53, 0.15, 900, '2'], [61, 0.25, 900, '3'], [95, 0.75, 900, '4'], [61, 1, 3600, '3'],
    [51, null, 900, '1'], [61, undefined, 900, '2'], [63, null, 900, '3'], [65, null, 900, '4'], [73, 2, 900, undefined], [3, 0, 900, undefined]
  ]) {
    const bar = node();
    const w = boot('2026-12-24T06:07:30Z', () => Promise.resolve({ current: { temperature_2m: 3, weather_code: code, is_day: 1, precipitation, interval } }));
    w.parts['.hdc-weather'].closest = () => bar;
    await flush(); await flush();
    assert.equal(bar.attrs['data-rain'], level, `rain ${code}/${precipitation}`);
  }
  // 회오리바람: 풍속 9m/s 또는 순간풍속 14m/s 이상, 또는 24시간 안에 갱신된 태풍이 800km 안. 결측은 표시 없음.
  const storm = (lon, lat, todate) => ({ features: [{ geometry: { coordinates: [lon, lat] }, properties: { eventtype: 'TC', eventname: 'HINNAMNOR-22', todate } }] });
  for (const [speed, gust, storms, wind] of [
    [3, 8, null, undefined], [9, 10, null, 'strong'], [5, 14, null, 'strong'], [null, null, null, undefined], [undefined, undefined, null, undefined],
    [3, 8, storm(130.6, 36.5, '2026-09-06T00:00:00'), 'typhoon'],
    [3, 8, storm(-148.9, -15.3, '2026-09-06T00:00:00'), undefined],
    [3, 8, storm(130.6, 36.5, '2026-09-04T00:00:00'), undefined]
  ]) {
    const bar = Object.assign(node(), { kids: [], querySelector() { return this.kids[0] || null; }, appendChild(k) { this.kids.push(k); } });
    const w = boot('2026-09-06T06:00:00Z', () => Promise.resolve({ current: { temperature_2m: 20, weather_code: 61, is_day: 1, wind_speed_10m: speed, wind_gusts_10m: gust } }), storms);
    w.parts['.hdc-weather'].closest = () => bar;
    await flush(); await flush();
    assert.equal(bar.attrs['data-wind'], wind, `wind ${speed}/${gust}`);
    assert.equal(bar.attrs['data-sky'], 'rain', 'wind keeps rain');
    assert.equal(bar.kids.length, wind ? 1 : 0);
    w.tick(); assert.equal(w.stormCalls.length, 1, 'typhoon list is cached for 30 minutes');
    if (wind === 'typhoon') assert.match(w.parts['.hdc-weather'].attrs.title, /태풍 HINNAMNOR 접근/);
  }
  console.log('PASS: KST clock, weather render, TTL refetch, missing/failed weather as dash');
})().catch(e => { console.error(e); process.exit(1); });
