// Tasks: repeating dates, completing (also offline) and the running timer.
// Run from server/: npm run test:tasks  (uses a throwaway DATA_DIR)
import assert from 'node:assert/strict';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { makeApp, t, summary } from './harness.mjs';

const src = process.argv[2] || new URL('../src', import.meta.url).pathname;
const imp = (f) => import(pathToFileURL(path.join(src, f)).href);
const { db, setSetting } = await imp('db.js');
setSetting('user_tz', 'Europe/Zurich');
const mods = await imp('modules/index.js');
const { nextDue } = await imp('modules/tasks/routes.js');
const { userDay } = await imp('routes/helpers.js');
const { app, call } = makeApp();
mods.initModules();
await mods.registerModuleRoutes(app);

const DAY = 86400000;
const day = (n) => userDay(new Date(Date.now() + n * DAY));
const add = async (body) => (await call('POST', '/api/tasks', { title: 'T', ...body })).body;
const patch = async (id, body, headers) => (await call('PATCH', `/api/tasks/${id}`, body, headers)).body;

console.log('next date of a repeating task');
await t('weekly keeps its weekday: on time, early, late, long overdue', () => {
  // 2026-01-05 is a Monday
  assert.equal(nextDue('weekly', '2026-01-05', '2026-01-05'), '2026-01-12');
  assert.equal(nextDue('weekly', '2026-01-05', '2026-01-02'), '2026-01-12', 'done early: skips that Monday');
  assert.equal(nextDue('weekly', '2026-01-05', '2026-01-07'), '2026-01-12');
  assert.equal(nextDue('weekly', '2026-01-05', '2026-01-12'), '2026-01-19');
  assert.equal(nextDue('weekly', '2026-01-05', '2026-02-18'), '2026-02-23');
});
await t('daily: done a day early skips that day, late goes to tomorrow', () => {
  assert.equal(nextDue('daily', '2026-01-05', '2026-01-05'), '2026-01-06');
  assert.equal(nextDue('daily', '2026-01-05', '2026-01-04'), '2026-01-06');
  assert.equal(nextDue('daily', '2026-01-05', '2026-01-20'), '2026-01-21');
});
await t('monthly: early, late, over the year, with a time', () => {
  assert.equal(nextDue('monthly', '2026-01-15', '2026-01-10'), '2026-02-15');
  assert.equal(nextDue('monthly', '2026-01-15', '2026-03-20'), '2026-04-15');
  assert.equal(nextDue('monthly', '2026-12-31T18:30', '2026-12-31'), '2027-01-31T18:30');
});
await t('monthly on the 31st: last day of short months, then the 31st again', async () => {
  const { id } = await add({ due: '2030-01-31', repeat: 'monthly' });
  const seen = [];
  for (let i = 0; i < 4; i++) seen.push((await patch(id, { done: true })).due);
  assert.deepEqual(seen, ['2030-02-28', '2030-03-31', '2030-04-30', '2030-05-31']);
  // Undo, and an edit that leaves the date alone, keep the 31st …
  await patch(id, { due: '2030-04-30', done: false });
  assert.equal((await patch(id, { title: 'Rent', due: '2030-04-30' })).repeat_day, 31);
  assert.equal((await patch(id, { done: true })).due, '2030-05-31');
  // … another date is meant as that date.
  await patch(id, { due: '2030-06-10' });
  assert.equal((await patch(id, { done: true })).due, '2030-07-10');
});
await t('without a date it starts from today; undo is not a "moved" task', async () => {
  const { id } = await add({ repeat: 'daily' });
  assert.equal((await patch(id, { done: true })).due, day(1));
  const w = await add({ due: day(3), repeat: 'weekly' });
  assert.equal((await patch(w.id, { done: true })).due, day(10));
  const u = await patch(w.id, { due: day(3), done: false });
  assert.deepEqual([u.due, u.done, u.moved_count], [day(3), 0, 0]);
});

console.log('completing');
await t('ticked offline: counts from when it was ticked', async () => {
  const headers = { 'x-daydeck-queued-ms': String(2 * DAY) };
  const a = await add({});
  const done = await patch(a.id, { done: true }, headers);
  assert.ok(Math.abs(Date.parse(done.completed_at) - (Date.now() - 2 * DAY)) < 5000);
  const b = await add({ due: day(-2), repeat: 'daily' });
  assert.equal((await patch(b.id, { done: true }, headers)).due, day(-1), 'yesterday is still open');
});
await t('completing a task stops its timer, and only its own', async () => {
  const running = async () => (await call('GET', '/api/quests/timer')).body.running;
  const [a, b] = [await add({ title: 'A' }), await add({ title: 'B', repeat: 'daily', due: day(0) })];
  await call('POST', '/api/quests/timer/start', { task_id: a.id });
  await patch(b.id, { done: true });
  assert.equal((await running()).task_id, a.id);
  await patch(a.id, { title: 'A2' });
  assert.ok(await running());
  await patch(a.id, { done: true });
  assert.equal(await running(), null);
  await call('POST', '/api/quests/timer/start', { task_id: b.id });
  await patch(b.id, { done: true });
  assert.equal(await running(), null, 'a repeating one too');
  const s = (await call('POST', '/api/study/items', { title: 'Sheet 3' })).body;
  await call('POST', '/api/quests/timer/start', { task_id: s.id });
  await call('PATCH', `/api/study/items/${s.id}`, { done: true });
  assert.equal(await running(), null, 'ticked in Study');
});

console.log('tasks in the calendar');
await t('a task shows all day, or at its time in the user’s zone', async () => {
  const shown = async (id, d) => (await call('GET', `/api/events?from=${d}&to=${d}`)).body.find((e) => e.id === `task-${id}`);
  const all = await add({ title: 'All day', due: '2026-07-01' });
  assert.deepEqual((({ all_day, start, end }) => [all_day, start, end])(await shown(all.id, '2026-07-01')), [1, '2026-07-01T00:00:00Z', '2026-07-01T23:59:59Z']);
  const timed = await add({ title: 'Call', due: '2026-07-01T14:30' });
  assert.deepEqual((({ all_day, start, end }) => [all_day, start, end])(await shown(timed.id, '2026-07-01')), [0, '2026-07-01T12:30:00.000Z', '2026-07-01T13:30:00.000Z']);
  const until = await add({ title: 'Oral', due: '2026-07-01T14:30', due_end: '14:50' });
  assert.equal((await shown(until.id, '2026-07-01')).end, '2026-07-01T12:50:00.000Z');
});

console.log('exam quests and routines');
await t('moving an exam moves its quest and the exams goal', async () => {
  const quest = (id) => db.prepare('SELECT * FROM quests WHERE id = ?').get(id);
  const goal = (q) => db.prepare('SELECT target_date FROM quest_goals WHERE id = ?').get(quest(q).goal_id).target_date;
  const make = async (due) => {
    const exam = await add({ title: 'Exam', kind: 'exam', due });
    return { exam: exam.id, quest: (await call('POST', `/api/quests/from-exam/${exam.id}`)).body.quest.id };
  };
  const [a, b] = [await make(`${day(20)}T09:00`), await make(day(30))];
  await patch(a.exam, { due: `${day(25)}T14:00` });
  assert.equal(quest(a.quest).ends_on, day(25));
  assert.equal(goal(a.quest), day(30), 'the goal is about the latest exam');
  await patch(b.exam, { due: day(40) });
  assert.equal(goal(a.quest), day(40));
  await patch(b.exam, { due: day(22) });
  assert.equal(goal(a.quest), day(25), 'and comes back with it');
  await patch(a.exam, { due: `${day(25)}T16:00` });
  assert.equal(quest(a.quest).ends_on, day(25), 'only the time changed');
  // An end set by hand stays; no date → no end.
  await call('PATCH', `/api/quests/${b.quest}`, { ends_on: day(18) });
  await patch(b.exam, { due: day(35) });
  assert.equal(quest(b.quest).ends_on, day(18));
  await patch(a.exam, { due: null });
  assert.equal(quest(a.quest).ends_on, null);
  await patch(a.exam, { due: day(28) });
  assert.equal(quest(a.quest).ends_on, day(28));
  // Also from a course card in Study.
  const s = (await call('POST', '/api/study/items', { title: 'Oral', kind: 'exam', due: day(10) })).body;
  const q = (await call('POST', `/api/quests/from-exam/${s.id}`)).body.quest.id;
  await call('PATCH', `/api/study/items/${s.id}`, { due: day(12) });
  assert.equal(quest(q).ends_on, day(12));
});
await t('a Sunday routine stays on Sunday when it is edited', async () => {
  const r = (await call('POST', '/api/routines', { name: 'Review', frequency: 'weekly', weekday: 0 })).body;
  assert.equal((await call('PATCH', `/api/routines/${r.id}`, { name: 'Weekly review', weekday: 0 })).body.weekday, 0);
  assert.equal((await call('PATCH', `/api/routines/${r.id}`, { weekday: 3 })).body.weekday, 3);
  assert.equal((await call('PATCH', `/api/routines/${r.id}`, { weekday: null })).body.weekday, null);
});

summary();
