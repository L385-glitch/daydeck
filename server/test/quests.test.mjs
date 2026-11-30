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
await t('a new install starts with Quests off; its routes answer 404', async () => {
  assert.ok(!mods.enabledModules().some((m) => m.id === 'quests'));
  assert.equal((await call('GET', '/api/quests')).code, 404);
  assert.equal((await call('POST', '/api/quests', { title: 'x' })).code, 404);
});
await t('Tasks works the same while Quests is off (quest_id stays empty)', async () => {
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
await t('create: title required, colour and hours cleaned', async () => {
  assert.equal((await call('POST', '/api/quests', { title: '  ' })).code, 400);
  const r = await call('POST', '/api/quests', { title: 'Thesis', color: 'red', weekly_hours: '10.1', icon: '🎓x' });
  assert.equal(r.code, 200);
  thesis = r.body;
  assert.equal(thesis.color, '#6366f1', 'invalid colour → default');
  assert.equal(thesis.weekly_hours, 10);
  assert.equal(thesis.icon, '🎓x', 'at most two characters (an emoji)');
  assert.equal(thesis.status, 'active');
  sport = (await call('POST', '/api/quests', { title: 'Sport', color: '#10B981', weekly_hours: 0 })).body;
  assert.equal(sport.color, '#10b981');
  assert.equal(sport.weekly_hours, null, '0 h = no target');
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

console.log('switching off');
await t('off again: routes 404, data kept', async () => {
  off();
  assert.equal((await call('GET', '/api/quests')).code, 404);
  assert.ok(db.prepare('SELECT COUNT(*) AS n FROM quests').get().n >= 2);
  on();
  assert.ok((await call('GET', '/api/quests')).body.length >= 2);
});

summary();
