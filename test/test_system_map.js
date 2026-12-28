// node test/test_system_map.js - 관리자 구성도: 배치·연결·단계 정합성과 상태 판정(없는 신호를 정상으로 꾸미지 않는지)
const fs = require('fs'), vm = require('vm'), assert = require('assert');
const read = (p) => fs.readFileSync(__dirname + '/../' + p, 'utf8');
const win = { document: { getElementById: () => null }, NineAPI: { vmUrl: '', data: () => Promise.resolve({}) } };
win.window = win;
const ctx = vm.createContext(Object.assign(win, { console, URL, Date, Intl, isFinite, setInterval, clearInterval }));
vm.runInContext(read('js/system-health.js'), ctx);
vm.runInContext(read('js/system-map.js'), ctx);
const { NODES, EDGES, FLOWS, WIDE, TALL, DETAIL, buildLive, broken, clampZoom } = win.SystemMap._model;

for (const L of [WIDE, TALL]) {
  assert.deepStrictEqual(Object.keys(L.pos).sort().join(), Object.keys(NODES).sort().join(), '두 배치에 모든 블록이 있어야 한다');
  for (const id of Object.keys(L.via)) assert(EDGES[id], '없는 연결의 경로: ' + id);
}
for (const [id, e] of Object.entries(EDGES)) {
  assert(NODES[e.from] && NODES[e.to], id);
  assert(e.how && e.when && (NODES[e.state] || e.state === 'oracleDeploy'), id + ' 통신 방식·주기·상태 대상');
  assert(!/\d{1,3}(\.\d{1,3}){3}|:\d{2,5}\b/.test(e.how + e.when), id + ' 공개 파일에 주소·포트를 적지 않는다');
}
for (const f of FLOWS) for (const s of f.steps || []) for (const id of s.e) assert(EDGES[id], f.id + ' 단계의 없는 연결: ' + id);

const health = read('js/system-health.js');
for (const [id, sec] of Object.entries(DETAIL)) assert(NODES[id] && (health.includes("card('" + sec + "'") || health.includes('data-sh-sec="' + sec + '"')), id + " 상세 보기가 여는 표가 없다: " + sec);
assert(!/fetch\(|NineAPI|\/health\//.test(read('js/system-map.js')), '구성도는 조회하지 않는다(시스템 상태가 한 번만 읽는다)');

const empty = buildLive({});
for (const id of Object.keys(NODES)) assert(['미확인', '확인 안 함'].includes(empty[id].state), id + ' 응답 전에는 정상으로 보이면 안 된다: ' + empty[id].state);
const down = buildLive({ system: null, systemError: '실패' });
assert.strictEqual(down.api.state, '오류');
const live = buildLive({ system: { asOf: '2026-12-26T15:00:00+09:00', sources: [], realtime: [{ id: 'kis_ws', name: 'KIS', state: '멈춤' }, { id: 'src_index_futures', name: '지수', state: '정상' }], schedules: { jobs: [{ name: 'a', state: '정상' }, { name: 'b', state: '지연' }] } },
  servers: { servers: [{ id: 'google-gcp', name: 'g', state: '주의', notes: [], report: null }] } });
assert.strictEqual(live.kis.state, '멈춤', '묶음은 가장 나쁜 상태를 따른다');
assert.strictEqual(live.jobs.state, '지연');
assert.strictEqual(live.jobs.metric, '1/2 정상');
assert.strictEqual(live.runner.state, '주의');
assert.strictEqual(live.telegram.state, '확인 안 함');
// 끊긴 선은 서버가 응답하지 않을 때만. 서버 안 서비스 하나의 실패는 블록 상태로만 알린다.
const srv = (id, state) => ({ id, name: id, state, notes: ['실패한 서비스: x.service'], report: null });
const failedUnit = buildLive({ system: { asOf: '2026-12-27T06:00:00+09:00', sources: [], schedules: { jobs: [{ name: 'a', state: '오류' }] } },
  servers: { servers: [srv('9pay', '오류'), srv('google-gcp', '오류'), srv('google-mcp', '멈춤')] } });
assert.strictEqual(failedUnit.api.state, '오류', '서비스 실패는 블록에 계속 표시한다');
for (const id of ['apiBrowser', 'apiDb', 'hubApi', 'oracleRunner', 'githubRunner']) assert(!broken(id, failedUnit), id + ' 서비스 실패만으로 끊긴 선이 되면 안 된다');
assert(broken('claudeMcp', failedUnit), '보고가 멈춘 서버는 끊긴 선');
assert(broken('apiBrowser', down), 'API가 응답하지 않으면 끊긴 선');
assert(broken('kisHub', live), '외부 연결 멈춤은 끊긴 선');
assert(!/�/.test(read('js/system-map.js') + read('css/system-map.css')));
assert.deepStrictEqual([0.1, 1.25, 9, NaN].map(clampZoom), [0.5, 1.25, 3, 1], '크기는 50~300% 안에서만 바뀐다');
console.log('구성도 검사 통과');
