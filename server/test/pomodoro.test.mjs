// The end of a Pomodoro round or break on the phone (ntfy): announced once,
// whoever notices first, the page or the server.
// Run from server/: npm run test:quests  (uses a throwaway DATA_DIR)
import assert from 'node:assert/strict';
import http from 'node:http';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { makeApp, t, summary } from './harness.mjs';

const src = process.argv[2] || new URL('../src', import.meta.url).pathname;
const imp = (f) => import(pathToFileURL(path.join(src, f)).href);
const { db, setSetting, setting } = await imp('db.js');
const mods = await imp('modules/index.js');
const pomo = await imp('modules/quests/pomodoro.js');
const { app, call } = makeApp();
mods.initModules();
await mods.registerModuleRoutes(app);

let got = [];
const ntfy = http.createServer((req, res) => (req.resume(), got.push(req.headers.title), res.end('{}')));
await new Promise((r) => ntfy.listen(0, '127.0.0.1', r));
const sent = async () => (await new Promise((r) => setTimeout(r, 60)), got.splice(0));
setSetting('ntfy_url', `http://127.0.0.1:${ntfy.address().port}`);

const MIN = 60000;
const FOCUS = 'Time for a break.';
const BREAK = 'Break over.';
const quest = (await call('POST', '/api/quests', { title: 'Thesis' })).body;
const tell = (round, phase, left_ms = 0) => call('POST', '/api/quests/pomodoro', { round, phase, left_ms, break_ms: 5 * MIN });
const stop = (body) => call('POST', '/api/quests/timer/stop', body);
let n = 0;
async function start(left = 25 * MIN) {
  await stop();
  await call('POST', '/api/quests/timer/start', { quest_id: quest.id });
  const round = `r${++n}`;
  const r = await tell(round, 'focus', left);
  return { round, push: r.body.push };
}
const state = () => JSON.parse(setting('pomodoro') || 'null');
const later = (min) => pomo.tick(Date.now() + min * MIN + 1000);

console.log('pomodoro on the phone');
await t('without ntfy nothing is sent, and the page is told so', async () => {
  assert.equal((await start()).push, false);
  later(25);
  assert.deepEqual(await sent(), []);
});
setSetting('ntfy_enabled', '1');
setSetting('ntfy_topic', 'test');
await t('the page is asleep: the server announces round and break, each once', async () => {
  const { round, push } = await start();
  assert.equal(push, true);
  later(24);
  assert.deepEqual(await sent(), [], 'not before the end');
  later(25);
  assert.deepEqual(await sent(), [FOCUS]);
  // The page wakes up and catches up: stops the timer at the end of the round.
  await stop();
  await tell(round, 'break', 4 * MIN);
  assert.deepEqual(await sent(), [], 'said already');
  later(30);
  assert.deepEqual(await sent(), [BREAK]);
  await tell(round, 'ready');
  assert.deepEqual(await sent(), []);
  assert.equal(state(), null);
});
await t('the page is closed for good: the timer ends with the round', async () => {
  await start();
  const { id } = (await call('GET', '/api/quests/timer')).body.running;
  db.prepare("UPDATE time_entries SET started_at = strftime('%Y-%m-%dT%H:%M:%SZ', 'now', '-31 minutes') WHERE id = ?").run(id);
  setSetting('pomodoro', JSON.stringify({ ...state(), ends: Date.now() - 6 * MIN }));
  pomo.tick(); // 6 minutes late: silent
  setSetting('pomodoro', JSON.stringify({ ...state(), ends: Date.now() - MIN }));
  pomo.tick();
  assert.deepEqual(await sent(), [BREAK]);
  const e = db.prepare("SELECT strftime('%s', ended_at) - strftime('%s', started_at) AS s FROM time_entries WHERE id = ?").get(id);
  assert.ok(Math.abs(e.s - 25 * 60) < 5, `${e.s} s`);
});
await t('the page is a moment earlier than the server', async () => {
  const { round } = await start();
  await stop();
  await tell(round, 'break', 5 * MIN);
  assert.deepEqual(await sent(), [FOCUS]);
  await tell(round, 'ready');
  assert.deepEqual(await sent(), [BREAK]);
});
await t('it really waits for the end', async () => {
  await start(80);
  await new Promise((r) => setTimeout(r, 150));
  assert.deepEqual(await sent(), [FOCUS]);
  assert.equal(state().phase, 'break');
});
await t('switched off, stopped elsewhere or a new round: the old one is silent', async () => {
  const a = await start();
  await tell(a.round, null);
  later(25);
  assert.deepEqual(await sent(), []);
  await start();
  await stop(); // pressed on another device, long before the end
  later(25);
  assert.deepEqual(await sent(), []);
  const old = await start();
  const now = await start();
  await tell(old.round, null);
  await tell(old.round, 'break', MIN);
  assert.deepEqual(await sent(), []);
  assert.equal(state().round, now.round);
});
await t('focusing again during the break: no “Break over”', async () => {
  await start();
  later(25);
  await sent();
  await stop();
  await call('POST', '/api/quests/timer/start', { quest_id: quest.id });
  later(30);
  assert.deepEqual(await sent(), []);
});
await t('after a restart: goes on, but says nothing that is long past', async () => {
  const { round } = await start();
  later(40);
  assert.deepEqual(await sent(), [], 'the server was off at the end of the round');
  assert.equal(state().phase, 'break');
  await tell(round, null);
  await start(50);
  pomo.arm();
  await new Promise((r) => setTimeout(r, 120));
  assert.deepEqual(await sent(), [FOCUS]);
});
await t('ntfy is down: noted in Settings, nothing breaks', async () => {
  await start();
  setSetting('ntfy_url', 'http://127.0.0.1:9');
  later(25);
  await sent();
  assert.ok(setting('ntfy_last_error'));
});
await t('odd requests are refused', async () => {
  assert.equal((await call('POST', '/api/quests/pomodoro', {})).code, 400);
  assert.equal((await tell('x', 'nap')).code, 400);
});
summary();
ntfy.close();
db.prepare("DELETE FROM settings WHERE key = 'pomodoro'").run();
