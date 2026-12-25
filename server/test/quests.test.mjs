// Quests section (ROADMAP.md, Phase 4): module gate, quest CRUD, tasks joining
// quests, ending a quest, and that Tasks is unchanged while the section is off.
// Run from server/: npm run test:quests  (uses a throwaway DATA_DIR)
import assert from 'node:assert/strict';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { makeApp, t, summary } from './harness.mjs';

const src = process.argv[2] || new URL('../src', import.meta.url).pathname;
const imp = (f) => import(pathToFileURL(path.join(src, f)).href);
const { db } = await imp('db.js');
const mods = await imp('modules/index.js');

const { app, call } = makeApp();
mods.initModules(); // fresh DB → new install → core only
await mods.registerModuleRoutes(app);
const CORE = mods.MODULES.filter((m) => m.core).map((m) => m.id);
const on = () => mods.setEnabledModules([...CORE, 'quests']);
const off = () => mods.setEnabledModules(CORE);

console.log('section switch');
await t('Quests is core: on for a new install, and switching it off is ignored', async () => {
  assert.ok(mods.enabledModules().some((m) => m.id === 'quests'));
  off();
  assert.ok(mods.enabledModules().some((m) => m.id === 'quests'));
  assert.equal((await call('GET', '/api/quests')).code, 200);
});
// An existing install that had the (then optional) section off: its stored
// list lacks 'quests', but core modules are on regardless.
await t('an install whose saved list lacks quests still has it on', async () => {
  db.prepare("UPDATE settings SET value = ? WHERE key = 'enabled_modules'").run(JSON.stringify(['today', 'calendar', 'tasks']));
  assert.ok(mods.isModuleEnabled('quests'));
  off();
});
await t('tasks without a quest work as before (quest_id stays empty)', async () => {
  const r = await call('POST', '/api/tasks', { title: 'Plain task', due: '2026-12-01' });
  assert.equal(r.code, 200);
  assert.equal(r.body.title, 'Plain task');
  assert.equal(r.body.quest_id, null);
  const p = await call('PATCH', `/api/tasks/${r.body.id}`, { quest_id: 999 });
  assert.equal(p.body.quest_id, null, 'unknown quest ids are dropped');
});
await t('switching it on makes the routes answer', async () => {
  on();
  const r = await call('GET', '/api/quests');
  assert.equal(r.code, 200);
  assert.deepEqual(r.body, []);
});

console.log('quests');
let thesis;
let sport;
await t('create: title required, colour cleaned, weekly hours ignored', async () => {
  assert.equal((await call('POST', '/api/quests', { title: '  ' })).code, 400);
  const r = await call('POST', '/api/quests', { title: 'Thesis', color: 'red', weekly_hours: '10.1', icon: '🎓x' });
  assert.equal(r.code, 200);
  thesis = r.body;
  assert.equal(thesis.color, '#6366f1', 'invalid colour → default');
  assert.equal(thesis.weekly_hours, null, 'not used any more (v1.30)');
  assert.equal(thesis.icon, '🎓x', 'at most two characters (an emoji)');
  assert.equal(thesis.status, 'active');
  sport = (await call('POST', '/api/quests', { title: 'Sport', color: '#10B981' })).body;
  assert.equal(sport.color, '#10b981');
  assert.ok(sport.sort_order > thesis.sort_order, 'new quests go last');
});
await t('update: dates must be in order', async () => {
  const bad = await call('PATCH', `/api/quests/${thesis.id}`, { starts_on: '2026-12-10', ends_on: '2026-12-01' });
  assert.equal(bad.code, 400);
  const ok = await call('PATCH', `/api/quests/${thesis.id}`, { starts_on: '2026-12-01', ends_on: '2027-02-01', description: 'Write it' });
  assert.equal(ok.body.ends_on, '2027-02-01');
  assert.equal(ok.body.description, 'Write it');
  assert.equal((await call('PATCH', '/api/quests/9999', { title: 'x' })).code, 404);
});
await t('reorder', async () => {
  await call('PUT', '/api/quests/order', { ids: [sport.id, thesis.id] });
  const list = (await call('GET', '/api/quests')).body;
  assert.deepEqual(list.map((q) => q.id), [sport.id, thesis.id]);
});

console.log('tasks in quests');
let t1;
let t2;
let t3;
await t('tasks join a quest on create and on update', async () => {
  t1 = (await call('POST', '/api/tasks', { title: 'Outline', quest_id: thesis.id })).body;
  t2 = (await call('POST', '/api/tasks', { title: 'Methods', quest_id: String(thesis.id) })).body;
  t3 = (await call('POST', '/api/tasks', { title: 'Run' })).body;
  assert.equal(t1.quest_id, thesis.id);
  assert.equal(t2.quest_id, thesis.id);
  const p = await call('PATCH', `/api/tasks/${t3.id}`, { quest_id: sport.id, sort_order: 3 });
  assert.equal(p.body.quest_id, sport.id);
  assert.equal(p.body.sort_order, 3);
  await call('PATCH', `/api/tasks/${t2.id}`, { done: true });
});
await t('stats: open/done counts and time in a range', async () => {
  const ins = db.prepare('INSERT INTO time_entries (task_id, quest_id, title, started_at, ended_at) VALUES (?, ?, ?, ?, ?)');
  ins.run(t1.id, thesis.id, 'Outline', '2026-11-30T08:00:00Z', '2026-11-30T09:30:00Z'); // 1.5 h inside
  ins.run(t1.id, thesis.id, 'Outline', '2026-11-29T23:00:00Z', '2026-11-30T01:00:00Z'); // 1 h inside
  ins.run(t1.id, thesis.id, 'Outline', '2026-11-20T08:00:00Z', '2026-11-20T09:00:00Z'); // outside
  const list = (await call('GET', '/api/quests?from=2026-11-30T00:00:00Z&to=2026-12-07T00:00:00Z')).body;
  const q = list.find((x) => x.id === thesis.id);
  assert.equal(q.open_tasks, 1);
  assert.equal(q.done_tasks, 1);
  assert.equal(q.range_seconds, 2.5 * 3600);
  assert.equal(q.total_seconds, 4.5 * 3600);
  assert.equal(list.find((x) => x.id === sport.id).range_seconds, 0);
  assert.equal((await call('GET', '/api/quests')).body[0].range_seconds, null, 'no range → null');
  const wk = (await call('GET', '/api/quests?from=2026-11-30T00:00:00Z&to=2026-12-07T00:00:00Z&weeks=3')).body.find((x) => x.id === thesis.id);
  assert.deepEqual(wk.weekly_seconds, [3600, 3600, 2.5 * 3600], 'three weeks, oldest first');
  assert.equal(q.weekly_seconds, undefined, 'only when asked for');
});

console.log('ending a quest');
await t('move open tasks to another quest; done ones and time stay', async () => {
  const bad = await call('POST', `/api/quests/${thesis.id}/end`, { open_tasks: 'move', move_to: thesis.id });
  assert.equal(bad.code, 400);
  const r = await call('POST', `/api/quests/${thesis.id}/end`, { status: 'completed', open_tasks: 'move', move_to: sport.id });
  assert.equal(r.body.quest.status, 'completed');
  assert.ok(r.body.quest.completed_at);
  assert.equal(r.body.open_tasks, 1);
  assert.equal(db.prepare('SELECT quest_id FROM tasks WHERE id = ?').get(t1.id).quest_id, sport.id);
  assert.equal(db.prepare('SELECT quest_id FROM tasks WHERE id = ?').get(t2.id).quest_id, thesis.id, 'done task stays');
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM time_entries WHERE quest_id = ?').get(thesis.id).n, 3);
  const list = (await call('GET', '/api/quests')).body;
  assert.equal(list[list.length - 1].id, thesis.id, 'ended quests are listed after active ones');
});
await t('reopen', async () => {
  const r = await call('POST', `/api/quests/${thesis.id}/reopen`);
  assert.equal(r.body.status, 'active');
  assert.equal(r.body.completed_at, null);
});
await t('archive and unassign open tasks', async () => {
  const x = (await call('POST', '/api/tasks', { title: 'Loose end', quest_id: thesis.id })).body;
  await call('POST', `/api/quests/${thesis.id}/end`, { status: 'archived', open_tasks: 'unassign' });
  assert.equal(db.prepare('SELECT quest_id FROM tasks WHERE id = ?').get(x.id).quest_id, null);
  assert.equal(db.prepare('SELECT status FROM quests WHERE id = ?').get(thesis.id).status, 'archived');
});
await t('delete open tasks when ending', async () => {
  const q = (await call('POST', '/api/quests', { title: 'Short' })).body;
  const x = (await call('POST', '/api/tasks', { title: 'Gone', quest_id: q.id })).body;
  await call('POST', `/api/quests/${q.id}/end`, { open_tasks: 'delete' });
  assert.equal(db.prepare('SELECT 1 AS x FROM tasks WHERE id = ?').get(x.id), undefined);
});
await t('deleting a quest unlinks its tasks and keeps its time (without quest)', async () => {
  await call('DELETE', `/api/quests/${sport.id}`);
  assert.equal(db.prepare('SELECT quest_id FROM tasks WHERE id = ?').get(t1.id).quest_id, null);
  assert.ok(db.prepare('SELECT 1 AS x FROM tasks WHERE id = ?').get(t3.id), 'task kept');
  assert.equal((await call('DELETE', `/api/quests/${sport.id}`)).code, 404);
});

console.log('core section');
await t('a request to switch it off keeps everything there', async () => {
  off();
  assert.equal((await call('GET', '/api/quests')).code, 200);
  assert.ok((await call('GET', '/api/quests')).body.length >= 2);
  on();
});

console.log('timer and log');
const timer = await imp('modules/quests/timer.js');
const ago = (h) => new Date(Date.now() - h * 3600000).toISOString();
let qa;
let ta;
await t('start: snapshots the task’s quest and title; one timer at a time', async () => {
  qa = (await call('POST', '/api/quests', { title: 'Timer quest' })).body;
  ta = (await call('POST', '/api/tasks', { title: 'Timed task', quest_id: qa.id })).body;
  const r = await call('POST', '/api/quests/timer/start', { task_id: ta.id });
  assert.equal(r.body.running.task_id, ta.id);
  assert.equal(r.body.running.quest_id, qa.id);
  assert.equal(r.body.running.title, 'Timed task');
  assert.equal(r.body.running.quest_title, 'Timer quest');
  assert.equal((await call('POST', '/api/quests/timer/start', { title: 'Emails' })).code, 400, 'a title is not enough');
  const tb = (await call('POST', '/api/tasks', { title: 'Emails' })).body;
  const r2 = await call('POST', '/api/quests/timer/start', { task_id: tb.id });
  assert.equal(r2.body.running.task_id, tb.id);
  assert.equal(r2.body.running.quest_id, null, 'a task without a quest');
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM time_entries WHERE ended_at IS NULL').get().n, 1);
  assert.ok(db.prepare('SELECT ended_at FROM time_entries WHERE task_id = ? ORDER BY id DESC').get(ta.id).ended_at, 'first one stopped');
  assert.equal((await call('POST', '/api/quests/timer/start', {})).code, 400);
  assert.equal((await call('POST', '/api/quests/timer/start', { task_id: 99999 })).code, 400);
});
await t('focus on a quest: no task needed, and what was ticked off meanwhile is listed', async () => {
  const q = (await call('POST', '/api/quests', { title: 'Focus quest' })).body;
  const one = (await call('POST', '/api/tasks', { title: 'Step one', quest_id: q.id })).body;
  const other = (await call('POST', '/api/tasks', { title: 'Elsewhere', quest_id: qa.id })).body;
  const cards = (await call('POST', '/api/routines', { name: 'Flash cards', quest_id: q.id })).body;
  const a = (await call('POST', '/api/quests/timer/start', { quest_id: q.id })).body.running;
  assert.deepEqual([a.quest_id, a.task_id, a.title, a.did], [q.id, null, 'Focus quest', []]);
  assert.equal((await call('POST', '/api/quests/timer/start', { quest_id: q.id })).body.running.id, a.id, 'pressed twice: goes on');
  await call('PATCH', `/api/tasks/${one.id}`, { done: true });
  await call('PATCH', `/api/tasks/${other.id}`, { done: true });
  await call('POST', `/api/routines/${cards.id}/log`, { date: new Date().toISOString().slice(0, 10), done: true });
  const run = (await call('GET', '/api/quests/timer')).body.running;
  assert.equal(run.id, a.id, 'ticking off a task doesn’t end it');
  assert.deepEqual(run.did, ['Step one', 'Flash cards']);
  await call('PATCH', `/api/tasks/${one.id}`, { done: false });
  assert.deepEqual((await call('GET', '/api/quests/timer')).body.running.did, ['Flash cards'], 'undone again');
  assert.deepEqual((await call('POST', '/api/quests/timer/stop')).body.stopped.did, ['Flash cards']);
  await call('POST', '/api/quests/timer/start', { quest_id: q.id });
  await call('POST', `/api/quests/${q.id}/end`, {});
  assert.equal((await call('GET', '/api/quests/timer')).body.running, null, 'completing the quest ends it');
  assert.equal((await call('POST', '/api/quests/timer/start', { quest_id: q.id })).code, 400, 'not on a completed one');
  await call('DELETE', `/api/routines/${cards.id}`);
});
await t('focus on a quest whose time isn’t tracked: shown everywhere, counted nowhere', async () => {
  const q = (await call('POST', '/api/quests', { title: 'Quiet quest', track_time: false })).body;
  const before = db.prepare('SELECT COUNT(*) AS n FROM time_entries').get().n;
  const run = (await call('POST', '/api/quests/timer/start', { quest_id: q.id })).body.running;
  assert.equal(run.source, 'quiet');
  db.prepare('UPDATE time_entries SET started_at = ? WHERE id = ?').run(ago(4), run.id);
  assert.deepEqual(timer.timerReminders({ now: Date.now() }), [], 'no “still running?”');
  const span = `from=${encodeURIComponent(ago(24))}&to=${encodeURIComponent(ago(-1))}`;
  const stats = (await call('GET', `/api/quests?${span}`)).body.find((x) => x.id === q.id);
  assert.deepEqual([stats.total_seconds, stats.range_seconds], [0, 0]);
  assert.ok(!(await call('GET', `/api/quests/entries?${span}`)).body.some((e) => e.id === run.id));
  assert.deepEqual((await call('POST', '/api/quests/timer/stop')).body, { stopped: null, running: null });
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM time_entries').get().n, before);
  await call('POST', '/api/quests/timer/start', { quest_id: q.id });
  db.prepare('UPDATE time_entries SET started_at = ? WHERE ended_at IS NULL').run(ago(13));
  timer.autoStopForgotten();
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM time_entries').get().n, before, 'a forgotten one ends too');
  await call('POST', '/api/quests/timer/start', { task_id: ta.id });
});
await t('stop (also at a given earlier time, never before the start)', async () => {
  const run = (await call('GET', '/api/quests/timer')).body.running;
  assert.ok(run);
  const r = await call('POST', '/api/quests/timer/stop', { ended_at: '2000-01-01T00:00:00Z' });
  assert.equal(r.body.stopped.ended_at, run.started_at, 'clamped to the start');
  assert.equal((await call('GET', '/api/quests/timer')).body.running, null);
  assert.equal((await call('GET', '/api/quests/timer')).body.last.id, run.id, 'last = the one just stopped');
  assert.equal((await call('POST', '/api/quests/timer/stop')).body.stopped, null, 'nothing running → null');
});
await t('start and stop pressed offline count from when they were pressed', async () => {
  const queued = (h) => ({ 'x-daydeck-queued-ms': String(h * 3600000) });
  const near = (v, h) => assert.ok(Math.abs(Date.parse(v) - (Date.now() - h * 3600000)) < 5000, `${v} is not ${h} h ago`);
  const start = (h) => call('POST', '/api/quests/timer/start', { task_id: ta.id }, queued(h));
  const stop = (h) => call('POST', '/api/quests/timer/stop', {}, queued(h));
  const ids = [];
  ids.push((await start(4)).body.running.id);
  const s = (await stop(3)).body.stopped;
  near(s.started_at, 4);
  near(s.ended_at, 3);
  // A timer started later on another device isn't touched by older clicks.
  const now = (await start(0)).body.running;
  ids.push(now.id);
  assert.equal((await stop(1)).body.running.id, now.id);
  assert.equal((await start(1)).body.running.id, now.id);
  await stop(0);
  // The 12 h limit ended the timer before the offline stop arrived.
  ids.push((await start(14)).body.running.id);
  timer.autoStopForgotten();
  const late = (await stop(10)).body.stopped;
  near(late.ended_at, 10);
  assert.equal(late.note, '');
  assert.equal(timer.runningEntry(), null);
  for (const id of ids) await call('DELETE', `/api/quests/entries/${id}`);
});
await t('log time by hand: validated', async () => {
  const bad = [
    { task_id: ta.id, started_at: ago(2), ended_at: ago(3) },
    { task_id: ta.id, started_at: ago(1), ended_at: new Date(Date.now() + 3600000).toISOString() },
    { task_id: ta.id, started_at: ago(30), ended_at: ago(2) },
    { task_id: ta.id, started_at: ago(2) },
  ];
  for (const b of bad) assert.equal((await call('POST', '/api/quests/entries', b)).code, 400, JSON.stringify(b));
  const r = await call('POST', '/api/quests/entries', { title: 'Reading', quest_id: qa.id, started_at: ago(3), ended_at: ago(2), note: 'ch. 2' });
  assert.equal(r.code, 200);
  assert.equal(r.body.source, 'manual');
  assert.equal(r.body.quest_id, qa.id);
  assert.equal(r.body.note, 'ch. 2');
});
await t('fix an entry; a running entry only moves its start', async () => {
  const e = db.prepare("SELECT * FROM time_entries WHERE title = 'Reading'").get();
  assert.equal((await call('PATCH', `/api/quests/entries/${e.id}`, { ended_at: ago(4) })).code, 400);
  const ok = await call('PATCH', `/api/quests/entries/${e.id}`, { started_at: ago(3.5), title: 'Reading papers', quest_id: null });
  assert.equal(ok.body.title, 'Reading papers');
  assert.equal(ok.body.quest_id, null);
  const run = (await call('POST', '/api/quests/timer/start', { task_id: ta.id })).body.running;
  const p = await call('PATCH', `/api/quests/entries/${run.id}`, { started_at: ago(0.5), ended_at: ago(0.1) });
  assert.equal(p.body.ended_at, null, 'still running');
  assert.ok(Math.abs(Date.parse(p.body.started_at) - (Date.now() - 1800000)) < 5000);
});
await t('an entry of 0 seconds can be renamed, but not made', async () => {
  const at = ago(1).replace(/\.\d+Z$/, 'Z');
  const id = Number(db.prepare("INSERT INTO time_entries (task_id, title, started_at, ended_at) VALUES (?, 'Oops', ?, ?)").run(ta.id, at, at).lastInsertRowid);
  assert.equal((await call('PATCH', `/api/quests/entries/${id}`, { title: 'Short', started_at: at, ended_at: at })).body.title, 'Short');
  assert.equal((await call('PATCH', `/api/quests/entries/${id}`, { started_at: ago(2), ended_at: ago(2) })).code, 400);
  await call('DELETE', `/api/quests/entries/${id}`);
});
await t('time on a quest alone can be linked to a task afterwards', async () => {
  const e = (await call('POST', '/api/quests/entries', { title: 'Exploring', quest_id: qa.id, started_at: ago(2), ended_at: ago(1.5) })).body;
  assert.equal(e.task_id, null);
  assert.equal((await call('PATCH', `/api/quests/entries/${e.id}`, { task_id: 999999 })).code, 400, 'unknown task');
  const task = (await call('POST', '/api/tasks', { title: 'Read related work', quest_id: qa.id })).body;
  const linked = await call('PATCH', `/api/quests/entries/${e.id}`, { task_id: task.id, title: 'Read related work' });
  assert.equal(linked.code, 200);
  assert.equal(linked.body.task_id, task.id);
  assert.equal(linked.body.quest_id, qa.id, 'quest unchanged');
  assert.equal((await call('PATCH', `/api/quests/entries/${e.id}`, { task_id: null })).body.task_id, null, 'unlink');
  await call('DELETE', `/api/quests/entries/${e.id}`);
  await call('DELETE', `/api/tasks/${task.id}`);
});
await t('the log lists entries overlapping a range', async () => {
  const list = (await call('GET', `/api/quests/entries?from=${encodeURIComponent(ago(5))}&to=${encodeURIComponent(new Date().toISOString())}`)).body;
  assert.ok(list.some((e) => e.title === 'Reading papers'));
  assert.ok(list.some((e) => e.ended_at === null), 'running entry included');
  assert.equal((await call('GET', '/api/quests/entries')).code, 400);
});
await t('a long-running timer gets one reminder, then stops itself after 12 h', async () => {
  const run = timer.runningEntry();
  assert.deepEqual(timer.timerReminders({ now: Date.now() }), [], 'no reminder yet');
  db.prepare('UPDATE time_entries SET started_at = ? WHERE id = ?').run(ago(4), run.id);
  const items = timer.timerReminders({ now: Date.now() });
  assert.equal(items.length, 1);
  assert.equal(items[0].key, `quests:timer:${run.id}`);
  assert.equal(timer.autoStopForgotten(), null, 'not yet');
  db.prepare('UPDATE time_entries SET started_at = ? WHERE id = ?').run(ago(13), run.id);
  const stopped = timer.autoStopForgotten();
  assert.ok(Math.abs(Date.parse(stopped.ended_at) - Date.parse(stopped.started_at) - 12 * 3600000) < 1000, 'ends 12 h after its start');
  assert.match(stopped.note, /automatically/);
  assert.equal(timer.runningEntry(), null);
});
await t('a long-running timer reminds (the section is always on)', async () => {
  await call('POST', '/api/quests/timer/start', { task_id: ta.id });
  db.prepare('UPDATE time_entries SET started_at = ? WHERE ended_at IS NULL').run(ago(4));
  assert.ok(mods.collectModuleNotifications({ now: Date.now(), today: '', dueStatus: () => null, dueLabel: String }).some((i) => i.key.startsWith('quests:timer:')));
  await call('POST', '/api/quests/timer/stop');
});
await t('delete an entry', async () => {
  const e = db.prepare("SELECT id FROM time_entries WHERE title = 'Reading papers'").get();
  assert.equal((await call('DELETE', `/api/quests/entries/${e.id}`)).code, 200);
  assert.equal((await call('DELETE', `/api/quests/entries/${e.id}`)).code, 404);
});

console.log('plan board');
await t('a column’s new order sets the day (keeping the time) and the position', async () => {
  const a = (await call('POST', '/api/tasks', { title: 'A', due: '2026-12-01T14:30' })).body;
  const b = (await call('POST', '/api/tasks', { title: 'B', due: '2026-12-03' })).body;
  const c = (await call('POST', '/api/tasks', { title: 'C' })).body;
  const r = await call('PUT', '/api/quests/plan/order', { day: '2026-12-02', ids: [b.id, a.id, c.id] });
  assert.equal(r.body.moved, 3);
  const get = (id) => db.prepare('SELECT due, sort_order FROM tasks WHERE id = ?').get(id);
  assert.deepEqual(get(b.id), { due: '2026-12-02', sort_order: 1 });
  assert.deepEqual(get(a.id), { due: '2026-12-02T14:30', sort_order: 2 });
  assert.deepEqual(get(c.id), { due: '2026-12-02', sort_order: 3 });
  await call('PUT', '/api/quests/plan/order', { day: null, ids: [a.id] });
  assert.equal(get(a.id).due, null, 'the no-date column clears the date');
  assert.equal((await call('PUT', '/api/quests/plan/order', { day: 'monday', ids: [] })).code, 400);
});

console.log('weekly review');
const review = await imp('modules/quests/review.js');
await t('pushing a task to a later day counts; repeats rolling over and earlier dates don’t', async () => {
  const x = (await call('POST', '/api/tasks', { title: 'Procrastinated', due: '2026-12-01' })).body;
  await call('PATCH', `/api/tasks/${x.id}`, { due: '2026-12-02' });
  await call('PATCH', `/api/tasks/${x.id}`, { due: '2026-12-01' }); // earlier: no
  await call('PUT', '/api/quests/plan/order', { day: '2026-12-05', ids: [x.id] });
  assert.equal(db.prepare('SELECT moved_count FROM tasks WHERE id = ?').get(x.id).moved_count, 2);
  const r = (await call('POST', '/api/tasks', { title: 'Daily', due: '2026-11-01', repeat: 'daily' })).body;
  await call('PATCH', `/api/tasks/${r.id}`, { done: true });
  assert.equal(db.prepare('SELECT moved_count FROM tasks WHERE id = ?').get(r.id).moved_count, 0);
});
await t('the week in numbers', async () => {
  // Week of Mon 2026-11-23 (UTC here).
  const from = '2026-11-23T00:00:00Z';
  const to = '2026-11-30T00:00:00Z';
  const q = (await call('POST', '/api/quests', { title: 'Review quest', color: '#ef4444' })).body;
  const ins = db.prepare('INSERT INTO time_entries (task_id, quest_id, title, started_at, ended_at) VALUES (?, ?, ?, ?, ?)');
  ins.run(null, q.id, 'Work', '2026-11-23T08:00:00Z', '2026-11-23T10:00:00Z'); // Mon 2 h
  ins.run(null, q.id, 'Work', '2026-11-25T08:00:00Z', '2026-11-25T09:00:00Z'); // Wed 1 h
  ins.run(null, null, 'Admin', '2026-11-26T08:00:00Z', '2026-11-26T08:30:00Z'); // Thu 0.5 h, no quest
  ins.run(null, q.id, 'Old', '2026-11-10T08:00:00Z', '2026-11-10T12:00:00Z'); // 2 weeks before
  db.prepare("INSERT INTO tasks (title, done, completed_at) VALUES ('Finished', 1, '2026-11-24T10:00:00.000Z')").run();
  db.prepare("INSERT INTO tasks (title, due, kind) VALUES ('Exam stats', '2026-12-03', 'exam')").run();
  const rid = db.prepare("INSERT INTO routines (name, frequency, created_at) VALUES ('Stretch', 'daily', '2026-01-01T00:00:00Z')").run().lastInsertRowid;
  for (const d of ['2026-11-23', '2026-11-24', '2026-11-25']) db.prepare('INSERT INTO routine_logs (routine_id, date, done) VALUES (?, ?, 1)').run(rid, d);
  const r = (await call('GET', `/api/quests/review?from=${from}&to=${to}&week=2026-11-23&today=2026-11-29`)).body;
  const row = r.quests.find((x) => x.id === q.id);
  assert.equal(row.seconds, 3 * 3600);
  assert.equal(r.other_seconds, 1800);
  assert.equal(r.daily[0], 2 * 3600);
  assert.equal(r.daily[2], 3600);
  assert.equal(r.daily[3], 1800);
  assert.deepEqual([r.daily_quest[0], r.daily_quest[2], r.daily_quest[3]], [2 * 3600, 3600, 0], 'per day, quests only');
  assert.equal(r.trend.length, 12);
  assert.equal(r.trend[11].quest_seconds >= 3 * 3600, true);
  assert.equal(r.trend[9].quest_seconds >= 4 * 3600, true, 'two weeks back');
  assert.ok(r.tasks_done.some((x) => x.title === 'Finished'));
  assert.ok(r.next_week.some((x) => x.title === 'Exam stats'));
  const st = r.routines.rows.find((x) => x.name === 'Stretch');
  assert.deepEqual([st.due, st.done], [6, 3], 'today isn’t missed yet');
  assert.deepEqual(st.week, ['done', 'done', 'done', 'open', 'open', 'open', 'open']);
  assert.deepEqual(row.daily, [2 * 3600, 0, 3600, 0, 0, 0, 0], 'per quest and day');
  assert.equal(r.trend[11].routines.done, 3);
  assert.equal(r.review, null);
  assert.equal((await call('GET', '/api/quests/review?week=2026-11-23')).code, 400);
});
await t('routines in the review: every kind, counted fairly', async () => {
  const mk = async (body, logs) => {
    const { id } = (await call('POST', '/api/routines', body)).body;
    db.prepare("UPDATE routines SET created_at = '2026-01-01T00:00:00Z' WHERE id = ?").run(id);
    for (const d of logs) await call('POST', `/api/routines/${id}/log`, { date: d, done: true });
    return id;
  };
  const read = async (week, next, today) =>
    (await call('GET', `/api/quests/review?from=${week}T00:00:00Z&to=${next}T00:00:00Z&week=${week}&today=${today}`)).body.routines;
  const days = await mk({ name: 'Mon and Thu', frequency: 'weekly', days: [1, 4] }, ['2026-11-23']);
  const times = await mk({ name: 'Three times', frequency: 'custom', repeat_count: 3, repeat_period: 'week' }, ['2026-11-24', '2026-11-17', '2026-11-18', '2026-11-19', '2026-11-20']);
  const month = await mk({ name: 'Rent', frequency: 'custom', repeat_count: 1, repeat_period: 'month' }, ['2026-11-25']);
  const paused = await mk({ name: 'Paused', frequency: 'daily' }, ['2026-11-23']);
  await call('PATCH', `/api/routines/${paused}`, { active: false });
  const pick = (r, id) => { const x = r.rows.find((y) => y.id === id); return x && [x.done, x.due]; };
  // Thursday: Monday's done, today still open.
  let r = await read('2026-11-23', '2026-11-30', '2026-11-26');
  assert.deepEqual([days, times, month, paused].map((id) => pick(r, id)), [[1, 1], [1, 3], [1, 1], [1, 1]]);
  assert.deepEqual(r.rows.find((x) => x.id === days).week, ['done', 'na', 'na', 'open', 'na', 'na', 'na']);
  assert.equal(r.due, r.rows.reduce((n, x) => n + x.due, 0));
  // Friday: Thursday was missed.
  r = await read('2026-11-23', '2026-11-30', '2026-11-27');
  assert.deepEqual(pick(r, days), [1, 2]);
  // The week before: more often than planned is fine; nothing done of Rent, so it isn't there.
  r = await read('2026-11-16', '2026-11-23', '2026-11-27');
  assert.deepEqual([pick(r, days), pick(r, times), pick(r, month)], [[0, 2], [4, 4], undefined]);
  for (const id of [days, times, month, paused]) await call('DELETE', `/api/routines/${id}`);
});
await t('routines count from the day they were made', async () => {
  const mk = (name, frequency, extra = '') =>
    db.prepare(`INSERT INTO routines (name, frequency, repeat_count, repeat_period, created_at) VALUES (?, ?, ${extra || 'NULL, NULL'}, '2026-11-27T09:00:00Z')`).run(name, frequency).lastInsertRowid; // Friday
  const a = mk('Floss', 'daily');
  const b = mk('Swim', 'custom', "5, 'week'");
  db.prepare('INSERT INTO routine_logs (routine_id, date, done) VALUES (?, ?, 1)').run(a, '2026-11-26'); // ticked for the day before
  const r = (await call('GET', '/api/quests/review?from=2026-11-23T00:00:00Z&to=2026-11-30T00:00:00Z&week=2026-11-23&today=2026-11-29')).body.routines.rows;
  assert.deepEqual([r.find((x) => x.id === a).due, r.find((x) => x.id === a).done], [3, 1]);
  assert.equal(r.find((x) => x.id === b).due, 3);
  const before = (await call('GET', '/api/quests/review?from=2026-11-16T00:00:00Z&to=2026-11-23T00:00:00Z&week=2026-11-16&today=2026-11-29')).body.routines.rows;
  assert.ok(!before.some((x) => x.id === a || x.id === b));
  db.prepare('DELETE FROM routines WHERE id IN (?, ?)').run(a, b);
});
await t('a week in which the clocks change has its days at the right hour', async () => {
  const { setSetting } = await imp('db.js');
  setSetting('user_tz', 'Europe/Zurich');
  const id = db.prepare('INSERT INTO time_entries (title, started_at, ended_at) VALUES (?, ?, ?)').run('Late', '2027-03-28T21:15:00Z', '2027-03-28T21:45:00Z').lastInsertRowid; // Sunday 23:15 summer time
  const mon = db.prepare('INSERT INTO time_entries (title, started_at, ended_at) VALUES (?, ?, ?)').run('Early', '2027-03-28T22:15:00Z', '2027-03-28T22:45:00Z').lastInsertRowid; // Monday 00:15
  const r = (await call('GET', '/api/quests/review?from=2027-03-21T23:00:00Z&to=2027-03-28T22:00:00Z&week=2027-03-22&today=2027-03-28')).body;
  assert.equal(r.daily[6], 1800);
  const next = (await call('GET', '/api/quests/review?from=2027-03-28T22:00:00Z&to=2027-04-04T22:00:00Z&week=2027-03-29&today=2027-03-29')).body;
  assert.equal(next.daily[0], 1800);
  assert.equal(next.trend[10].total_seconds, 1800, 'the week before, without the hour of the next one');
  assert.equal(next.trend[11].total_seconds, 1800);
  db.prepare('DELETE FROM time_entries WHERE id IN (?, ?)').run(id, mon);
  setSetting('user_tz', '');
});
await t('saving the reflection turns the top 3 into next Monday’s tasks, once', async () => {
  const q = db.prepare("SELECT id FROM quests WHERE title = 'Review quest'").get();
  const body = { week: '2026-11-23', went_well: 'Focus mornings', change: 'Fewer meetings', top3: [{ title: 'Draft intro', quest_id: q.id }, { title: 'Call mum' }, { title: '' }] };
  const r1 = (await call('PUT', '/api/quests/review', body)).body;
  assert.equal(r1.created, 2);
  assert.equal(r1.review.went_well, 'Focus mornings');
  const t1 = db.prepare("SELECT * FROM tasks WHERE title = 'Draft intro'").get();
  assert.equal(t1.due, '2026-11-30');
  assert.equal(t1.quest_id, q.id);
  const r2 = (await call('PUT', '/api/quests/review', { ...body, change: 'Fewer meetings, more sleep' })).body;
  assert.equal(r2.created, 0, 'unchanged lines are not added again');
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM tasks WHERE title = 'Draft intro'").get().n, 1);
  const r3 = (await call('PUT', '/api/quests/review', { ...body, top3: [{ title: 'Draft intro', quest_id: q.id }, { title: 'Call dad' }] })).body;
  assert.equal(r3.created, 1);
  assert.equal(r3.review.top3.length, 2);
  const saved = (await call('GET', '/api/quests/review?from=2026-11-23T00:00:00Z&to=2026-11-30T00:00:00Z&week=2026-11-23')).body.review;
  assert.equal(saved.change, 'Fewer meetings', 'the last save wins');
  assert.deepEqual(saved.top3.map((x) => x.title), ['Draft intro', 'Call dad']);
});
await t('Sunday-evening reminder until the review is written', async () => {
  const { setSetting } = await imp('db.js');
  setSetting('user_tz', 'UTC');
  const sunday = Date.parse('2026-12-06T19:00:00Z');
  assert.equal(review.reviewReminder({ now: Date.parse('2026-12-06T10:00:00Z') }).length, 0, 'not in the morning');
  assert.equal(review.reviewReminder({ now: Date.parse('2026-12-05T19:00:00Z') }).length, 0, 'not on Saturday');
  const items = review.reviewReminder({ now: sunday });
  assert.equal(items.length, 1);
  assert.equal(items[0].key, 'quests:review:2026-11-30');
  await call('PUT', '/api/quests/review', { week: '2026-11-30', went_well: 'ok', top3: [] });
  assert.equal(review.reviewReminder({ now: sunday }).length, 0);
});

console.log('course titles and routines in quests');
on();
await t('study entries carry their course in the title lists show; the stored title stays', async () => {
  const cid = db.prepare("INSERT INTO courses (name) VALUES ('Physics')").run().lastInsertRowid;
  const a = (await call('POST', '/api/tasks', { title: 'Lab report', kind: 'deadline', course_id: cid })).body;
  const b = (await call('POST', '/api/tasks', { title: 'Physics exam prep', course_id: cid })).body;
  const c = (await call('POST', '/api/tasks', { title: 'Groceries' })).body;
  const list = (await call('GET', '/api/tasks?all=1')).body;
  const by = (id) => list.find((x) => x.id === id);
  assert.equal(by(a.id).title, 'Lab report', 'stored title unchanged');
  assert.equal(by(a.id).course_name, 'Physics');
  assert.equal(by(a.id).display_title, 'Lab report (Physics)');
  assert.equal(by(b.id).display_title, 'Physics exam prep', 'no doubling when the title names the course');
  assert.equal(by(c.id).display_title, 'Groceries');
  assert.equal(by(c.id).course_name, null);
  // Renaming the course follows everywhere.
  db.prepare("UPDATE courses SET name = 'Physik' WHERE id = ?").run(cid);
  assert.equal((await call('GET', '/api/tasks')).body.find((x) => x.id === a.id).display_title, 'Lab report (Physik)');
  // A timer started on it logs the full title.
  const run = (await call('POST', '/api/quests/timer/start', { task_id: a.id })).body;
  assert.equal(run.running.title, 'Lab report (Physik)');
  await call('POST', '/api/quests/timer/stop', {});
});
await t('routines can join a quest and count toward it in the review', async () => {
  const q = (await call('POST', '/api/quests', { title: 'Fitness' })).body;
  const r = (await call('POST', '/api/routines', { name: 'Run', frequency: 'daily', quest_id: q.id })).body;
  assert.equal(r.quest_id, q.id);
  const plain = (await call('POST', '/api/routines', { name: 'Read', frequency: 'daily', quest_id: 9999 })).body;
  assert.equal(plain.quest_id, null, 'unknown quest ids are dropped');
  db.prepare("UPDATE routines SET created_at = '2026-01-01T00:00:00Z' WHERE id = ?").run(r.id);
  for (const d of ['2026-11-23', '2026-11-24']) db.prepare('INSERT INTO routine_logs (routine_id, date, done) VALUES (?, ?, 1)').run(r.id, d);
  const rv = (await call('GET', '/api/quests/review?from=2026-11-23T00:00:00Z&to=2026-11-30T00:00:00Z&week=2026-11-23&today=2026-11-29')).body;
  assert.deepEqual(rv.quests.find((x) => x.id === q.id).routines, { due: 6, done: 2 });
  assert.equal(rv.routines.rows.find((x) => x.id === r.id).quest_id, q.id);
  // Editing other fields keeps the quest; null unassigns.
  assert.equal((await call('PATCH', `/api/routines/${r.id}`, { name: 'Run 5k' })).body.quest_id, q.id);
  assert.equal((await call('PATCH', `/api/routines/${r.id}`, { quest_id: null })).body.quest_id, null);
  await call('PATCH', `/api/routines/${r.id}`, { quest_id: q.id });
  // Deleting the quest unlinks the routine but keeps it.
  await call('DELETE', `/api/quests/${q.id}`);
  assert.equal(db.prepare('SELECT quest_id FROM routines WHERE id = ?').get(r.id).quest_id, null);
});

console.log('exams as quests');
await t('an exam becomes a quest: named after its course, ends on the exam day, keeps the course', async () => {
  const course = db.prepare("INSERT INTO courses (name, color) VALUES ('Statistics I', '#0ea5e9')").run().lastInsertRowid;
  const future = new Date(Date.now() + 20 * 86400000).toISOString().slice(0, 10);
  const exam = db.prepare("INSERT INTO tasks (title, due, kind, course_id) VALUES ('Exam', ?, 'exam', ?)").run(`${future}T09:00`, course).lastInsertRowid;
  const lab = db.prepare("INSERT INTO tasks (title, due, kind, course_id) VALUES ('Lab report', ?, 'deadline', ?)").run(future, course).lastInsertRowid;
  const sheet = db.prepare("INSERT INTO tasks (title, kind, course_id) VALUES ('Exercise sheet 4', 'task', ?)").run(course).lastInsertRowid;
  const other = db.prepare("INSERT INTO tasks (title, kind) VALUES ('Unrelated', 'task')").run().lastInsertRowid;

  // Suggested: the exam (with its course's tasks to add); tasks and deadlines are never suggested as quests.
  const sug = (await call('GET', '/api/quests/suggestions')).body;
  const s = sug.exams.find((x) => x.id === Number(exam));
  assert.ok(s, 'exam suggested');
  assert.equal(s.display_title, 'Exam (Statistics I)');
  assert.deepEqual(s.course_tasks.map((x) => x.id).sort(), [Number(lab), Number(sheet)].sort());
  assert.ok(!sug.exams.some((x) => x.id === Number(lab) || x.id === Number(sheet)));

  // Tasks and deadlines can't be turned into quests.
  assert.equal((await call('POST', `/api/quests/from-exam/${lab}`)).code, 400);

  const r = await call('POST', `/api/quests/from-exam/${exam}`, { task_ids: [lab, other] });
  assert.equal(r.code, 200);
  const q = r.body.quest;
  assert.equal(q.title, 'Statistics I exam');
  assert.equal(q.ends_on, future);
  assert.equal(q.course_id, Number(course));
  assert.equal(q.exam_task_id, Number(exam));
  assert.equal(q.color, '#0ea5e9', 'the course colour');
  assert.equal(r.body.added_tasks, 1, 'only tasks of the same course are added');
  const qid = (id) => db.prepare('SELECT quest_id FROM tasks WHERE id = ?').get(id).quest_id;
  assert.equal(qid(exam), null, 'the exam stays a task of its own — the quest is the exam');
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM tasks WHERE quest_id = ? AND done = 0').get(q.id).n, 2, 'the learn task + the picked lab report');
  assert.equal(qid(lab), q.id);
  assert.equal(qid(other), null);
  assert.equal((await call('POST', `/api/quests/from-exam/${exam}`)).code, 409, 'only once');

  // Now: no exam suggestion, but the course's remaining task is offered for the quest.
  const sug2 = (await call('GET', '/api/quests/suggestions')).body;
  assert.ok(!sug2.exams.some((x) => x.id === Number(exam)));
  const add = sug2.add_tasks.find((x) => x.quest_id === q.id);
  assert.deepEqual(add.tasks.map((x) => x.id), [Number(sheet)]);
  assert.equal((await call('POST', `/api/quests/${q.id}/tasks`, { task_ids: [sheet] })).body.added, 1);
  assert.ok(!(await call('GET', '/api/quests/suggestions')).body.add_tasks.some((x) => x.quest_id === q.id));
  const listed = (await call('GET', '/api/quests')).body.find((x) => x.id === q.id);
  assert.equal(listed.course_name, 'Statistics I');

  // No goals any more (v1.30); it got a "Learn the course" task to focus on.
  assert.equal(q.goal_id, null);
  const learn = db.prepare("SELECT * FROM tasks WHERE quest_id = ? AND title = 'Learn the course'").get(q.id);
  assert.ok(learn, 'learn task');
  assert.equal(learn.course_id, Number(course));
  assert.equal(learn.due, null, 'no date of its own');
  const shown = (await call('GET', '/api/tasks?all=1')).body.find((x) => x.id === learn.id);
  assert.equal(shown.display_title, 'Learn the course (Statistics I)');
  assert.equal((await call('POST', '/api/quests/timer/start', { task_id: learn.id })).code, 200, 'ready to focus on');
  await call('POST', '/api/quests/timer/stop');

  // An exam without a course: "Learn for the exam".
  const later = new Date(Date.now() + 40 * 86400000).toISOString().slice(0, 10);
  const exam2 = db.prepare("INSERT INTO tasks (title, due, kind) VALUES ('Language test', ?, 'exam')").run(later).lastInsertRowid;
  const q2 = (await call('POST', `/api/quests/from-exam/${exam2}`)).body.quest;
  assert.ok(db.prepare("SELECT 1 AS x FROM tasks WHERE quest_id = ? AND title = 'Learn for the exam'").get(q2.id), 'no course → "Learn for the exam"');

  // Exam quests made before this existed: updated once, by the backfill.
  const { backfillExamQuests } = await imp('modules/quests/exams.js');
  const exam4 = db.prepare("INSERT INTO tasks (title, due, kind) VALUES ('Old exam quest', ?, 'exam')").run(later).lastInsertRowid;
  const old = db.prepare("INSERT INTO quests (title, ends_on, exam_task_id) VALUES ('Old', ?, ?)").run(later, exam4).lastInsertRowid;
  db.prepare('UPDATE tasks SET quest_id = ? WHERE id = ?').run(old, exam4);
  db.prepare("DELETE FROM settings WHERE key = 'quests_exam_goal_backfill'").run();
  // Every active exam quest is looked at (the 2 made above and "Old").
  assert.equal(backfillExamQuests(), 3);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM tasks WHERE quest_id = ? AND title = 'Learn the course'").get(q.id).n, 1, 'no second learn task');
  assert.equal(db.prepare('SELECT quest_id FROM tasks WHERE id = ?').get(exam4).quest_id, null, 'exam left the quest');
  assert.ok(db.prepare("SELECT 1 AS x FROM tasks WHERE quest_id = ? AND title = 'Learn for the exam'").get(old));
  assert.equal(backfillExamQuests(), 0, 'only once');

  for (const x of [q2]) await call('DELETE', `/api/quests/${x.id}`);
  db.prepare('DELETE FROM quests WHERE id = ?').run(old);
  for (const id of [exam2, exam4]) db.prepare('DELETE FROM tasks WHERE id = ?').run(id);
});

await t('plans are a layer: planning never changes a task or the calendar', async () => {
  on();
  const task = (await call('POST', '/api/tasks', { title: 'Write chapter 3', due: '2026-12-10T09:00', quest_id: qa.id })).body;
  const p = await call('POST', '/api/quests/plans', { task_id: task.id, day: '2026-12-03', start_min: 600, end_min: 690 });
  assert.equal(p.code, 200);
  assert.equal(p.body.title, 'Write chapter 3');
  assert.equal(p.body.quest_id, qa.id, 'the quest comes from the task');
  const due = () => db.prepare('SELECT due FROM tasks WHERE id = ?').get(task.id).due;
  assert.equal(due(), '2026-12-10T09:00', 'the task keeps its date');

  // Move, unplan the time, validation
  assert.equal((await call('PATCH', `/api/quests/plans/${p.body.id}`, { day: '2026-12-04', start_min: 840, end_min: 900 })).body.day, '2026-12-04');
  const untimed = (await call('PATCH', `/api/quests/plans/${p.body.id}`, { start_min: null })).body;
  assert.equal(untimed.start_min, null);
  assert.equal(untimed.end_min, null, 'no start, no end');
  assert.equal((await call('PATCH', `/api/quests/plans/${p.body.id}`, { start_min: 600, end_min: 500 })).code, 400);
  assert.equal(due(), '2026-12-10T09:00', 'still unchanged');

  const list = (await call('GET', '/api/quests/plans?from=2026-12-01&to=2026-12-07')).body;
  assert.ok(list.some((x) => x.id === p.body.id));
  assert.equal((await call('GET', '/api/quests/plans?from=x&to=y')).code, 400);

  // A new title creates a task without a date
  const fresh = (await call('POST', '/api/quests/plans', { title: 'Read the reviews', quest_id: qa.id, day: '2026-12-03' })).body;
  const ft = db.prepare('SELECT * FROM tasks WHERE id = ?').get(fresh.task_id);
  assert.equal(ft.due, null, 'no date: nothing new in the calendar');
  assert.equal(ft.quest_id, qa.id);

  // Removing a plan keeps the task; deleting the task removes its plans
  assert.equal((await call('DELETE', `/api/quests/plans/${p.body.id}`)).code, 204);
  assert.ok(db.prepare('SELECT 1 AS x FROM tasks WHERE id = ?').get(task.id));
  await call('DELETE', `/api/tasks/${fresh.task_id}`);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM quest_plans WHERE id = ?').get(fresh.id).n, 0);
  await call('DELETE', `/api/tasks/${task.id}`);

  // Quests is core: the plans API is always there.
  assert.equal((await call('GET', '/api/quests/plans?from=2026-12-01&to=2026-12-07')).code, 200);
});

await t('ending a quest with "delete" keeps entries that are also in the calendar', async () => {
  const q = (await call('POST', '/api/quests', { title: 'Short quest' })).body;
  const plain = (await call('POST', '/api/tasks', { title: 'Plain', quest_id: q.id })).body;
  const cal = (await call('POST', '/api/tasks', { title: 'In the calendar', quest_id: q.id })).body;
  db.prepare("UPDATE tasks SET caldav_href = '/cal/x.ics' WHERE id = ?").run(cal.id);
  const r = await call('POST', `/api/quests/${q.id}/end`, { status: 'completed', open_tasks: 'delete' });
  assert.equal(r.body.kept_in_calendar, 1);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM tasks WHERE id = ?').get(plain.id).n, 0, 'plain task deleted');
  const kept = db.prepare('SELECT * FROM tasks WHERE id = ?').get(cal.id);
  assert.ok(kept, 'calendar task kept');
  assert.equal(kept.quest_id, null, 'but unlinked');
  db.prepare('DELETE FROM tasks WHERE id = ?').run(cal.id);
});

await t('areas group quests; course and exam quests land in the study area by themselves', async () => {
  const study = (await call('POST', '/api/quests/areas', { title: 'Study', vision: 'Finish the bachelor', color: '#22c55e' })).body;
  const health = (await call('POST', '/api/quests/areas', { title: 'Health', kind: 'nonsense' })).body;
  assert.equal(study.kind, 'study', 'an area called Study is the study area, if there is none yet');
  assert.equal((await call('POST', '/api/quests/areas', { title: 'Uni' })).body.kind, null, 'only the first one');
  db.prepare("DELETE FROM quest_areas WHERE title = 'Uni'").run();
  assert.equal(health.kind, null, 'unknown kind → none');
  assert.equal((await call('POST', '/api/quests/areas', { title: ' ' })).code, 400);

  const q2 = (await call('POST', '/api/quests', { title: 'Run 3x a week', area_id: health.id })).body;
  assert.equal((await call('POST', '/api/quests', { title: 'x', area_id: 99999 })).body.area_id, null, 'unknown area → none');
  db.prepare("DELETE FROM quests WHERE title = 'x'").run();
  const course = db.prepare("INSERT INTO courses (name) VALUES ('Linear Algebra')").run().lastInsertRowid;
  const q3 = (await call('POST', '/api/quests', { title: 'LA exam' })).body;
  db.prepare('UPDATE quests SET course_id = ? WHERE id = ?').run(course, q3.id);
  // An exam without a course, made a quest, is study too
  const loneExam = db.prepare("INSERT INTO tasks (title, kind, due) VALUES ('Language test', 'exam', '2027-01-20')").run().lastInsertRowid;
  const q4 = (await call('POST', `/api/quests/from-exam/${loneExam}`)).body.quest;

  const list = (await call('GET', '/api/quests')).body;
  const byId = (id) => list.find((x) => x.id === id);
  assert.equal(byId(q2.id).in_area_id, health.id, 'its own area');
  assert.equal(byId(q3.id).in_area_id, study.id, 'a course quest lands in the study area');
  assert.equal(byId(q4.id).in_area_id, study.id, 'an exam quest without a course lands there too');
  assert.equal((await call('PATCH', `/api/quests/${q4.id}`, { area_id: health.id })).body.area_id, health.id, 'unless put elsewhere');

  const dir = (await call('GET', '/api/quests/direction')).body;
  assert.deepEqual(dir.areas.map((a) => a.title), ['Study', 'Health']);
  assert.deepEqual(dir.goals, [], 'older desktop apps still get a list');
  assert.deepEqual((await call('PUT', '/api/quests/areas/order', { ids: [health.id, study.id] })).body.areas.map((a) => a.id), [health.id, study.id]);

  // Review: time per area
  await call('POST', '/api/quests/entries', { title: 'Running', quest_id: q2.id, started_at: '2026-03-03T09:00:00Z', ended_at: '2026-03-03T11:00:00Z' });
  const rv = (await call('GET', '/api/quests/review?from=2026-03-02T00:00:00Z&to=2026-03-09T00:00:00Z&week=2026-03-02')).body;
  assert.equal(rv.areas.find((x) => x.id === health.id).seconds, 7200);
  assert.equal(rv.areas.find((x) => x.id === study.id).seconds, 0, 'other areas show 0');
  assert.equal(rv.unlinked_seconds, 0);

  assert.equal((await call('DELETE', `/api/quests/areas/${health.id}`)).code, 204);
  assert.equal(db.prepare('SELECT area_id FROM quests WHERE id = ?').get(q2.id).area_id, null, 'the quest stays');
  for (const q of [q2, q3, q4]) await call('DELETE', `/api/quests/${q.id}`);
  db.prepare('DELETE FROM tasks WHERE id = ?').run(loneExam);
  db.prepare("DELETE FROM tasks WHERE title = 'Learn for the exam'").run();
  await call('DELETE', `/api/quests/areas/${study.id}`);
  db.prepare('DELETE FROM courses WHERE id = ?').run(course);
});

await t('track time: on by default, a new quest follows the last one in its area', async () => {
  const mk = async (body) => (await call('POST', '/api/quests', body)).body;
  const home = (await call('POST', '/api/quests/areas', { title: 'Home' })).body;
  const uni = (await call('POST', '/api/quests/areas', { title: 'Study' })).body;
  const a = await mk({ title: 'Paint the kitchen', area_id: home.id });
  assert.equal(a.track_time, 1, 'the first one');
  const b = await mk({ title: 'Tidy the cellar', area_id: home.id, track_time: false });
  assert.equal(b.track_time, 0);
  assert.equal((await mk({ title: 'Fix the shelf', area_id: home.id })).track_time, 0, 'like the last one there');
  assert.equal((await mk({ title: 'Elsewhere' })).track_time, 1, 'in no area: on');
  assert.equal((await call('PATCH', `/api/quests/${b.id}`, { track_time: true })).body.track_time, 1);
  assert.equal((await call('PATCH', `/api/quests/${b.id}`, { title: 'Cellar' })).body.track_time, 1, 'left alone');
  await mk({ title: 'Reading list', area_id: uni.id, track_time: 0 });
  const exam = db.prepare("INSERT INTO tasks (title, kind, due) VALUES ('Oral exam', 'exam', '2030-01-20')").run().lastInsertRowid;
  assert.equal((await call('POST', `/api/quests/from-exam/${exam}`)).body.quest.track_time, 0, 'exam quests too');
  // The timer still works on its tasks (from the opened task), and logged time stays.
  const t0 = (await call('POST', '/api/tasks', { title: 'Buy paint', quest_id: a.id })).body;
  await call('PATCH', `/api/quests/${a.id}`, { track_time: false });
  assert.equal((await call('POST', '/api/quests/timer/start', { task_id: t0.id })).code, 200);
  await call('POST', '/api/quests/timer/stop');
  db.prepare("DELETE FROM quests WHERE title IN ('Paint the kitchen', 'Cellar', 'Fix the shelf', 'Elsewhere', 'Reading list', 'Oral exam')").run();
  db.prepare("DELETE FROM tasks WHERE title IN ('Oral exam', 'Buy paint', 'Learn for the exam')").run();
  db.prepare('DELETE FROM quest_areas').run();
});

await t('goals from before v1.30 become areas, once; nothing is deleted', async () => {
  const { goalsToAreas } = await imp('modules/quests/areas.js');
  const ins = (sql, ...v) => Number(db.prepare(sql).run(...v).lastInsertRowid);
  const work = ins("INSERT INTO quest_areas (title) VALUES ('Work')");
  const goal = (title, area, kind = null) => ins('INSERT INTO quest_goals (title, area_id, kind) VALUES (?, ?, ?)', title, area, kind);
  const inArea = goal('Get promoted', work);
  const alone = goal('Get fit', null);
  const exams = goal('Pass all exams this semester', null, 'exams');
  const empty = goal('Learn Italian', null);
  const quest = (title, goalId, area = null) => ins('INSERT INTO quests (title, goal_id, area_id, color) VALUES (?, ?, ?, ?)', title, goalId, area, '#10b981');
  const a = quest('Certificate', inArea);
  const b = quest('Run 5k', alone);
  const c = quest('Swim', alone);
  const d = quest('Maths exam', exams);
  const e = quest('Placed by hand', alone, work);
  const f = quest('Loose', null);
  db.prepare("UPDATE quests SET status = 'completed' WHERE id = ?").run(c);
  db.prepare("DELETE FROM settings WHERE key = 'quests_goals_to_areas'").run();

  assert.equal(goalsToAreas(), 4);
  const areaOf = (id) => db.prepare('SELECT a.title, a.kind FROM quests q LEFT JOIN quest_areas a ON a.id = q.area_id WHERE q.id = ?').get(id);
  assert.equal(areaOf(a).title, 'Work', 'the goal’s area');
  assert.equal(areaOf(b).title, 'Get fit', 'a goal without an area becomes one');
  assert.equal(areaOf(c).title, 'Get fit', 'completed quests stay with them');
  assert.deepEqual(areaOf(d), { title: 'Study', kind: 'study' }, 'the exams goal: Study');
  assert.equal(areaOf(e).title, 'Work', 'placed by hand: stays');
  assert.equal(areaOf(f).title, null);
  assert.ok(!db.prepare("SELECT 1 AS x FROM quest_areas WHERE title = 'Learn Italian'").get(), 'a goal without quests has nothing to group');
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM quest_goals').get().n, 4, 'goals stay in the database');
  assert.equal(db.prepare('SELECT goal_id FROM quests WHERE id = ?').get(b).goal_id, alone);

  await call('PATCH', `/api/quests/${b}`, { area_id: null });
  assert.equal(goalsToAreas(), 0, 'only once');
  assert.equal(areaOf(b).title, null, 'moved out afterwards: stays out');

  for (const id of [a, b, c, d, e, f]) db.prepare('DELETE FROM quests WHERE id = ?').run(id);
  db.prepare('DELETE FROM quest_goals').run();
  db.prepare('DELETE FROM quest_areas').run();
  void empty;
});

await t('next up: deadlines first, then one step per quest in the order of the areas', async () => {
  on();
  const A = (await call('POST', '/api/quests/areas', { title: 'Study' })).body;
  const B = (await call('POST', '/api/quests/areas', { title: 'Health' })).body;
  const qA = (await call('POST', '/api/quests', { title: 'Thesis', area_id: A.id })).body;
  const qB = (await call('POST', '/api/quests', { title: 'Running', area_id: B.id })).body;
  const qN = (await call('POST', '/api/quests', { title: 'Loose quest' })).body;
  const mk = async (title, extra) => (await call('POST', '/api/tasks', { title, ...extra })).body;
  const t1 = await mk('Run 5k', { quest_id: qB.id });
  const t2 = await mk('Outline', { quest_id: qA.id, due: '2030-01-10' });
  const t3 = await mk('Write intro', { quest_id: qA.id });
  const t4 = await mk('Loose step', { quest_id: qN.id });
  const t5 = await mk('Buy milk', {});
  const t6 = await mk('Physio', { quest_id: qB.id, due: '2030-01-02' });
  const mine = [t1, t2, t3, t4, t5, t6].map((x) => x.id);

  const r = await call('GET', '/api/quests/next?today=2030-01-01&limit=50');
  assert.equal(r.code, 200);
  const order = r.body.filter((x) => mine.includes(x.id)).map((x) => x.title);
  assert.deepEqual(order, ['Physio', 'Outline', 'Run 5k', 'Loose step', 'Write intro']);
  const physio = r.body.find((x) => x.id === t6.id);
  assert.equal(physio.reason, 'due');
  const outline = r.body.find((x) => x.id === t2.id);
  assert.equal(outline.reason, 'area');
  assert.equal(outline.why.area.title, 'Study');
  assert.equal((await call('GET', '/api/quests/next')).code, 400, 'today is required');

  for (const id of mine) await call('DELETE', `/api/tasks/${id}`);
  for (const q of [qA, qB, qN]) await call('DELETE', `/api/quests/${q.id}`);
  for (const a of [A, B]) await call('DELETE', `/api/quests/areas/${a.id}`);
});


await t('review nudge: Sunday 16:00, until the Review tab is opened or it is ignored', async () => {
  on();
  const { reviewNudge, reviewNudgeNotifications, nudgeSunday } = await imp('modules/quests/review.js');
  const set = (k, v) => db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(k, v);
  const del = (k) => db.prepare('DELETE FROM settings WHERE key = ?').run(k);
  set('user_tz', 'Europe/Zurich');
  set('quests_review_nudge_since', '2026-11-01');
  del('quests_review_opened');
  del('quests_review_ignored');
  const q = (await call('POST', '/api/quests', { title: 'Nudge quest' })).body;
  const at = (iso) => Date.parse(iso);

  // Sunday 6 Dec, 15:00 in Zurich: not yet — last week's Sunday is the one that counts.
  assert.equal(nudgeSunday(at('2026-12-06T14:00:00Z')), '2026-11-29');
  assert.deepEqual(reviewNudgeNotifications({ now: at('2026-12-06T14:00:00Z') }), []);
  // 16:30: due, once per Sunday (the key), pointing at Review.
  const sun = at('2026-12-06T15:30:00Z');
  assert.deepEqual(reviewNudge(sun), { pending: true, sunday: '2026-12-06' });
  const [n] = reviewNudgeNotifications({ now: sun });
  assert.equal(n.key, 'quests:review-nudge:2026-12-06');
  assert.equal(n.href, '#/quests/review');
  assert.match(n.message, /^(.+ routines\. )?Take five minutes/);
  // Reviewed that Sunday: no notification, nothing pending.
  set('quests_review_opened', '2026-12-06');
  assert.equal(reviewNudge(sun).pending, false);
  assert.deepEqual(reviewNudgeNotifications({ now: sun }), []);
  // Not reviewed: still pending on Wednesday (shown when Daydeck opens), but no new notification.
  set('quests_review_opened', '2026-12-05');
  const wed = at('2026-12-09T08:00:00Z');
  assert.deepEqual(reviewNudge(wed), { pending: true, sunday: '2026-12-06' });
  assert.deepEqual(reviewNudgeNotifications({ now: wed }), []);
  // Ignored: gone until the next Sunday.
  set('quests_review_ignored', '2026-12-06');
  assert.equal(reviewNudge(wed).pending, false);
  assert.equal(reviewNudge(at('2026-12-13T15:30:00Z')).pending, true, 'the next Sunday starts over');
  // Sundays before the feature existed don't count.
  set('quests_review_nudge_since', '2026-12-10');
  assert.equal(reviewNudge(wed).pending, false);
  // Without active quests there's nothing to review.
  set('quests_review_nudge_since', '2026-11-01');
  del('quests_review_ignored');
  await call('DELETE', `/api/quests/${q.id}`);
  const active = db.prepare("SELECT COUNT(*) AS n FROM quests WHERE status = 'active'").get().n;
  if (!active) assert.equal(reviewNudge(wed).pending, false);

  // The API: state, "opened" (today, local) and "ignore".
  const st = (await call('GET', '/api/quests/review/nudge')).body;
  assert.ok('pending' in st && /^\d{4}-\d{2}-\d{2}$/.test(st.sunday));
  assert.equal((await call('POST', '/api/quests/review/opened')).body.pending, false);
  assert.match(db.prepare("SELECT value FROM settings WHERE key = 'quests_review_opened'").get().value, /^\d{4}-\d{2}-\d{2}$/);
  assert.equal((await call('POST', '/api/quests/review/nudge/ignore')).body.pending, false);
  for (const k of ['user_tz', 'quests_review_opened', 'quests_review_ignored']) del(k);
});


await t('exams are never timed and never "next up" — their quest\'s tasks are', async () => {
  on();
  const due = new Date(Date.now() + 3 * 86400000).toISOString().slice(0, 10);
  const exam = (await call('POST', '/api/tasks', { title: 'Exam', kind: 'exam', due })).body;
  const r = await call('POST', '/api/quests/timer/start', { task_id: exam.id });
  assert.equal(r.code, 400);
  assert.match(r.body.error, /exam/);
  assert.equal((await call('GET', '/api/quests/timer')).body.running?.task_id ?? null, null);
  const next = (await call('GET', `/api/quests/next?today=${new Date().toISOString().slice(0, 10)}&limit=50`)).body;
  assert.ok(!next.some((x) => x.id === exam.id), 'not in Next up');
  await call('DELETE', `/api/tasks/${exam.id}`);
});

summary();
