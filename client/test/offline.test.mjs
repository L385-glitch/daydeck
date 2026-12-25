// The offline queue (src/lib/offline.js, offlineView.js, api.js) with a fake
// browser: nothing gets lost, reordered or silently dropped.
// Run: npm run test:offline --workspace client
import assert from 'node:assert/strict';

// ---------- fake browser ----------
const store = new Map();
globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => void store.set(k, String(v)), removeItem: (k) => void store.delete(k) };
globalThis.window = new EventTarget();
let sent = []; // requests that reached "the server"
let server = () => null; // (method, url, body) => [status, body, type?] | null = unreachable
globalThis.fetch = async (url, opts = {}) => {
  const method = opts.method || 'GET';
  const body = opts.body ? JSON.parse(opts.body) : undefined;
  const r = server(method, url, body);
  if (!r) throw new TypeError('fetch failed');
  sent.push({ method, url, body, age: Number(opts.headers?.['X-Daydeck-Queued-Ms'] ?? 0) });
  const [status, data, type = 'application/json'] = r;
  return new Response(type.includes('json') ? JSON.stringify(data) : data, { status, headers: { 'content-type': type } });
};
const synced = [];
window.addEventListener('daydeck:synced', (e) => synced.push(e.detail));

const { api } = await import('../src/lib/api.js');
const { loadQueue, replayQueue, queueMutation, resolveId, saveCache } = await import('../src/lib/offline.js');

const reset = () => (store.clear(), (sent = []), (synced.length = 0), (server = () => null));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let passed = 0;
async function t(name, fn) {
  reset();
  try {
    await fn();
    passed++;
    console.log(`  ✓ ${name}`);
  } catch (e) {
    console.log(`  ✗ ${name}\n    ${e.stack.split('\n').slice(0, 6).join('\n    ')}`);
    process.exitCode = 1;
  }
}

console.log('offline queue');
await t('a note created and edited offline is saved once, under its real id', async () => {
  saveCache('/api/notes', [{ id: 1, title: 'Old', body: '# Old', pinned: 0, updated_at: '2026-01-01T00:00:00Z' }]);
  const { queued, queued_id: tmp } = await api.post('/api/notes', { title: 'New Note', body: '# ' });
  assert.ok(queued);
  for (const x of ['H', 'He', 'Hey']) await api.patch(`/api/notes/${tmp}`, { title: x, body: `# ${x}` });
  assert.equal(loadQueue().length, 2, 'typing is one entry');
  assert.deepEqual((await api.get('/api/notes')).map((n) => [n.id, n.title]), [[tmp, 'Hey'], [1, 'Old']], 'shown offline');
  server = (m, u) => [200, m === 'POST' ? { id: 7 } : { ok: true }];
  await replayQueue();
  assert.deepEqual(sent.map((s) => `${s.method} ${s.url}`), ['POST /api/notes', 'PATCH /api/notes/7']);
  assert.equal(sent[1].body.title, 'Hey');
  assert.equal(loadQueue().length, 0);
  assert.equal(resolveId(tmp), 7);
  assert.deepEqual(synced[0].ids, { [tmp]: 7 });
  await api.patch(`/api/notes/${tmp}`, { title: 'Later' }); // an open page still knows the stand-in id
  assert.equal(sent.at(-1).url, '/api/notes/7');
});
await t('a proxy error or a login page keeps everything queued, in order', async () => {
  await api.patch('/api/tasks/1', { done: true });
  await api.patch('/api/tasks/2', { done: true });
  for (const answer of [[502, 'Bad gateway', 'text/html'], [404, '404 page not found', 'text/plain'], [200, '<html>Log in</html>', 'text/html'], [503, {}]]) {
    server = () => answer;
    assert.equal((await replayQueue()).blocked, true);
    assert.equal(loadQueue().length, 2, String(answer));
  }
  assert.equal(synced.length, 0);
  server = () => [200, {}];
  assert.equal((await replayQueue()).synced, 2);
});
await t('a refused change is dropped and reported, the rest goes through', async () => {
  await api.patch('/api/tasks/1', { title: 'Gone' });
  await api.del('/api/tasks/2'); // already deleted: fine
  await api.patch('/api/tasks/3', { done: true });
  server = (m, u) => (u.endsWith('/3') ? [200, {}] : [404, { error: 'not found' }]);
  const r = await replayQueue();
  assert.equal(r.synced, 2);
  assert.deepEqual(r.refused.map((x) => [x.url, x.error]), [['/api/tasks/1', 'not found']]);
  assert.equal(loadQueue().length, 0);
});
await t('a change Daydeck fails on stays, without holding back the others, and is given up after an hour', async () => {
  await api.patch('/api/tasks/1', { done: true });
  await api.patch('/api/tasks/2', { done: true });
  server = (m, u) => (u.endsWith('/1') ? [500, { error: 'boom' }] : [200, {}]);
  assert.equal((await replayQueue()).synced, 1);
  assert.equal(loadQueue().length, 1);
  await api.patch('/api/tasks/3', { done: true });
  assert.equal(sent.at(-1).url, '/api/tasks/3', 'new changes still go directly');
  const q = loadQueue();
  q[0].failing_since -= 2 * 3600_000;
  localStorage.setItem('daydeck.queue.v1', JSON.stringify(q));
  assert.equal((await replayQueue()).refused[0].error, 'boom');
  assert.equal(loadQueue().length, 0);
});
await t('waiting changes go before a new one; still offline → the new one waits too', async () => {
  await api.post('/api/work/stop');
  await api.post('/api/work/start');
  assert.deepEqual(loadQueue().map((m) => m.url), ['/api/work/stop', '/api/work/start']);
  server = () => [200, { ok: true }];
  await api.post('/api/work/stop');
  assert.deepEqual(sent.map((s) => s.url), ['/api/work/stop', '/api/work/start', '/api/work/stop']);
});
await t('changes carry how long they waited, counted from the click', async () => {
  const slow = globalThis.fetch;
  globalThis.fetch = async (...a) => (await wait(60), slow(...a)); // a request that hangs before it fails
  await api.post('/api/work/stop');
  globalThis.fetch = slow;
  await wait(50);
  server = () => [200, { ok: true }];
  await replayQueue();
  assert.ok(sent[0].age >= 105 && sent[0].age < 1000, `age ${sent[0].age}`);
});
await t('two replays at once send everything once', async () => {
  for (let i = 0; i < 5; i++) await api.post('/api/tasks', { title: `T${i}` });
  server = (m) => [200, m === 'GET' ? [] : { id: 1 }];
  await Promise.all([replayQueue(), replayQueue(), api.get('/api/tasks')]);
  assert.equal(sent.filter((s) => s.method === 'POST').length, 5);
});
await t('full storage: cached answers make room; if that is not enough, the write fails loudly', async () => {
  saveCache('/api/tasks', ['x'.repeat(5000)]);
  const set = localStorage.setItem;
  localStorage.setItem = (k, v) => {
    const size = [...store].reduce((n, [kk, vv]) => n + (kk === k ? 0 : vv.length), v.length);
    if (size > 5200) throw new Error('QuotaExceededError');
    store.set(k, v);
  };
  try {
    assert.ok(queueMutation('POST', '/api/tasks', { title: 'y'.repeat(400) }));
    assert.equal(loadQueue().length, 1);
    await assert.rejects(api.post('/api/tasks', { title: 'z'.repeat(9000) }), /Offline/);
    assert.equal(loadQueue().length, 1, 'the earlier one is still there');
  } finally {
    localStorage.setItem = set;
  }
});

console.log('what the screen shows');
await t('work: start and stop show right away, also on an answer cached yesterday', async () => {
  saveCache('/api/work', { today: '2020-01-01', open_block: null, days: [{ day: '2020-01-01', is_today: true, blocks: [], working: false }], weekly: { weeks: [] } });
  await api.post('/api/work/start');
  let w = await api.get('/api/work');
  assert.ok(w.open_block);
  assert.equal(w.days.length, 2);
  assert.equal(w.days[0].is_today && w.days[0].working, true);
  await api.post('/api/work/stop');
  w = await api.get('/api/work');
  assert.equal(w.open_block, null);
  assert.ok(w.days[0].blocks[0].stop);
});
await t('quests timer: shows the task from the cached list', async () => {
  saveCache('/api/tasks', [{ id: 4, title: 'Thesis chapter', quest_id: null }]);
  saveCache('/api/quests/timer', { running: null, last: null });
  await api.post('/api/quests/timer/start', { task_id: 4 });
  assert.equal((await api.get('/api/quests/timer')).running.title, 'Thesis chapter');
  await api.post('/api/quests/timer/stop', {});
  assert.equal((await api.get('/api/quests/timer')).running, null);
});
await t('focus on a quest: shows it from the cached list; its tasks don’t end it', async () => {
  saveCache('/api/quests?from=a&to=b', [{ id: 7, title: 'Thesis', color: '#10b981', track_time: 1 }, { id: 8, title: 'Trip', track_time: 0 }]);
  saveCache('/api/tasks', [{ id: 4, title: 'Chapter', quest_id: 7, done: 0 }]);
  saveCache('/api/quests/timer', { running: null, last: null });
  await api.post('/api/quests/timer/start', { quest_id: 7 });
  await api.patch('/api/tasks/4', { done: true });
  const r = (await api.get('/api/quests/timer')).running;
  assert.deepEqual([r.title, r.quest_id, r.task_id, r.source], ['Thesis', 7, null, 'timer']);
  await api.post('/api/quests/timer/start', { quest_id: 8 });
  assert.equal((await api.get('/api/quests/timer')).running.source, 'quiet', 'time isn’t tracked there');
});
await t('tasks: added, ticked, edited and deleted ones show right away', async () => {
  const list = [{ id: 1, title: 'A', display_title: 'A (Physics)', due: '2026-01-02', done: 0, priority: 0 }, { id: 2, title: 'B', due: null, done: 0, priority: 0 }, { id: 3, title: 'C', due: null, done: 0, priority: 0 }];
  saveCache('/api/tasks', list);
  saveCache('/api/tasks?all=1', list);
  const { queued_id: tmp } = await api.post('/api/tasks', { title: 'New', due: '2026-01-01' });
  await api.patch('/api/tasks/2', { done: true });
  await api.patch('/api/tasks/1', { title: 'A2' });
  await api.del('/api/tasks/3');
  assert.deepEqual((await api.get('/api/tasks')).map((x) => x.display_title || x.title), ['New', 'A2']);
  assert.deepEqual((await api.get('/api/tasks?all=1')).map((x) => [x.id, x.done]), [[tmp, 0], [1, 0], [2, 1]]);
});
await t('a timer on a task added offline; completing it stops the timer', async () => {
  saveCache('/api/quests/timer', { running: null });
  const { queued_id: tmp } = await api.post('/api/tasks', { title: 'New' });
  await api.post('/api/quests/timer/start', { task_id: tmp });
  assert.equal((await api.get('/api/quests/timer')).running.title, 'New');
  await api.patch(`/api/tasks/${tmp}`, { done: true });
  assert.equal((await api.get('/api/quests/timer')).running, null);
  server = (m, u) => [200, u === '/api/tasks' ? { id: 9 } : {}];
  await replayQueue();
  assert.equal(sent[1].body.task_id, 9);
  assert.equal(sent[2].url, '/api/tasks/9');
});

console.log(`\n${passed} passed${process.exitCode ? ', some failed' : ''}`);
