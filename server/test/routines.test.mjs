// Routines: when each repeat is due, what the lists get, and that repeating
// tasks from before v1.32 become routines without losing anything.
// Run from server/: npm run test:tasks  (uses a throwaway DATA_DIR)
import assert from 'node:assert/strict';
import { makeApp, t, summary } from './harness.mjs';
const { db } = await import('../src/db.js');
const { appliesOn, nextDue, cleanRule, addDays } = await import('../src/modules/routines/rules.js');
const { moveRepeatingTasks } = await import('../src/modules/routines/moveTasks.js');
const { app, call } = makeApp();
await (await import('../src/modules/routines/routes.js')).default(app);

/** The due days in [from, from + n) as "MM-DD". */
const dueIn = (rule, from, n) => Array.from({ length: n }, (_, i) => addDays(from, i)).filter((d) => appliesOn(rule, d)).map((d) => d.slice(5));
const rule = (body, today = '2026-12-25') => cleanRule(body, today); // a Friday

console.log('repeat rules');
await t('every day, weekdays, weekends', () => {
  assert.equal(dueIn(rule({ frequency: 'daily' }), '2026-12-21', 7).length, 7);
  assert.deepEqual(dueIn(rule({ frequency: 'weekdays' }), '2026-12-21', 7), ['12-21', '12-22', '12-23', '12-24', '12-25']);
  assert.deepEqual(dueIn(rule({ frequency: 'weekend' }), '2026-12-21', 7), ['12-26', '12-27']);
});
await t('weekly on one or several days; without a day: today’s', () => {
  const r = rule({ frequency: 'weekly', days: [0, 4, 1, 4, 9] });
  assert.equal(r.days, '[1,4,0]', 'Monday first, no doubles, nothing odd');
  assert.equal(r.weekday, 1, 'for older versions');
  assert.deepEqual(dueIn(r, '2026-12-21', 14), ['12-21', '12-24', '12-27', '12-28', '12-31', '01-03']);
  assert.equal(rule({ frequency: 'weekly' }).days, '[5]');
  assert.equal(rule({ frequency: 'weekly', weekday: 0 }).days, '[0]', 'from an older app');
  assert.deepEqual(dueIn({ frequency: 'weekly', weekday: null }, '2026-12-21', 7), ['12-27'], 'an old row that lost its Sunday');
});
await t('monthly: the 31st is the last day in shorter months', () => {
  assert.deepEqual(dueIn(rule({ frequency: 'monthly', month_day: 1 }), '2026-12-01', 91), ['12-01', '01-01', '02-01', '03-01']);
  assert.deepEqual(dueIn(rule({ frequency: 'monthly', month_day: 31 }), '2027-01-01', 120), ['01-31', '02-28', '03-31', '04-30']);
});
await t('every n days, weeks and months, counted from the first time', () => {
  assert.deepEqual(dueIn(rule({ frequency: 'every', every_n: 3, every_unit: 'day', start_on: '2026-12-25' }), '2026-12-20', 14), ['12-25', '12-28', '12-31']);
  const weeks = rule({ frequency: 'every', every_n: 2, every_unit: 'week', days: [1, 4], start_on: '2026-12-23' });
  assert.deepEqual(dueIn(weeks, '2026-12-14', 35), ['12-24', '01-04', '01-07'], 'nothing before the first time');
  const months = rule({ frequency: 'every', every_n: 3, every_unit: 'month', month_day: 15, start_on: '2026-11-20' });
  assert.deepEqual(dueIn(months, '2026-11-01', 220), ['02-15', '05-15']);
  assert.equal(nextDue(months, '2026-12-25'), '2027-02-15');
  assert.equal(nextDue(rule({ frequency: 'every', every_n: 99, every_unit: 'month', start_on: '2026-12-26' }), '2026-12-27'), null, 'too far away');
});
await t('x times a week or month: on any day, within limits', () => {
  assert.equal(dueIn(rule({ frequency: 'custom', repeat_count: 3 }), '2026-12-21', 7).length, 7);
  assert.equal(nextDue(rule({ frequency: 'custom', repeat_count: 3 }), '2026-12-25'), null);
  assert.equal(rule({ frequency: 'custom', repeat_count: 40, repeat_period: 'month' }).repeat_count, 28);
  assert.equal(rule({ frequency: 'nonsense' }).frequency, 'daily');
});

console.log('lists');
await t('state per day: due, done, week, streak, next', async () => {
  const r = (await call('POST', '/api/routines', { name: 'Bins', frequency: 'weekly', days: [2, 5] })).body;
  assert.deepEqual(r.days, [2, 5]);
  // Days before a routine existed don't count, so it can't be from the day this test runs.
  db.prepare("UPDATE routines SET created_at = '2026-12-01 08:00:00' WHERE id = ?").run(r.id);
  for (const date of ['2026-12-15', '2026-12-18', '2026-12-22']) await call('POST', `/api/routines/${r.id}/log`, { date, done: true });
  const on = async (date) => (await call('GET', `/api/routines?date=${date}`)).body.find((x) => x.id === r.id);
  const fri = await on('2026-12-25');
  assert.deepEqual([fri.due, fri.done, fri.streak, fri.next], [true, false, 3, '2026-12-25']);
  assert.deepEqual(fri.week, ['na', 'done', 'na', 'na', 'open', 'na', 'na']);
  const sat = await on('2026-12-26');
  assert.deepEqual([sat.due, sat.streak, sat.next], [false, 0, '2026-12-29'], 'missed: it just passes');
  assert.ok(!(await call('GET', '/api/routines/due?date=2026-12-26')).body.some((x) => x.id === r.id));
  await call('POST', `/api/routines/${r.id}/log`, { date: '2026-12-25', done: true });
  assert.equal((await on('2026-12-25')).next, '2026-12-29', 'done today: the one after');
});
await t('once a month stays open until it’s done', async () => {
  const r = (await call('POST', '/api/routines', { name: 'Rent', frequency: 'custom', repeat_count: 1, repeat_period: 'month' })).body;
  const on = async (date) => (await call('GET', `/api/routines/due?date=${date}`)).body.find((x) => x.id === r.id);
  assert.equal((await on('2026-12-28')).period_satisfied, false);
  await call('POST', `/api/routines/${r.id}/log`, { date: '2026-12-28', done: true });
  assert.equal((await on('2026-12-30')).period_satisfied, true);
  assert.equal((await on('2027-01-02')).period_satisfied, false, 'a new month');
});
await t('editing: the rule changes as a whole; an older app can still set one weekday', async () => {
  const r = (await call('POST', '/api/routines', { name: 'Edit me', frequency: 'every', every_n: 2, every_unit: 'week', days: [1], start_on: '2026-12-21' })).body;
  const p = (body) => call('PATCH', `/api/routines/${r.id}`, body).then((x) => x.body);
  assert.deepEqual((await p({ description: 'x' })).days, [1], 'nothing else touched');
  assert.equal((await p({ every_n: 4 })).start_on, '2026-12-21');
  const w = await p({ frequency: 'weekly', weekday: 3 });
  assert.deepEqual([w.days, w.every_n, w.every_unit, w.start_on], [[3], null, null, null]);
  assert.equal((await p({ frequency: 'daily' })).weekday, null);
});

console.log('repeating tasks become routines');
await t('title with its time, notes, quest, weekday or day of the month; nothing is lost', async () => {
  const quest = db.prepare("INSERT INTO quests (title) VALUES ('Fitness')").run().lastInsertRowid;
  const add = (f) => {
    const cols = Object.keys(f);
    return db.prepare(`INSERT INTO tasks (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`).run(...Object.values(f)).lastInsertRowid;
  };
  add({ title: 'Training', due: '2026-12-28T18:00', repeat: 'weekly', notes: 'Bring shoes', quest_id: quest });
  add({ title: 'Pay rent', due: '2027-02-28', repeat: 'monthly', repeat_day: 31 });
  add({ title: 'Vitamins', due: '2026-12-25', repeat: 'daily' });
  const stay = [
    add({ title: 'From the phone', due: '2026-12-28', repeat: 'weekly', source: 'reminder', caldav_href: '/x' }),
    add({ title: 'Sheet', due: '2026-12-28', repeat: 'weekly', source: 'study' }),
    add({ title: 'Once', due: '2026-12-28' }),
    add({ title: 'Done', due: '2026-12-28', repeat: 'weekly', done: 1 }),
  ].map(Number);
  assert.equal(moveRepeatingTasks(), 3);
  assert.equal(moveRepeatingTasks(), 0, 'only once');
  assert.deepEqual(db.prepare('SELECT id FROM tasks ORDER BY id').all().map((x) => x.id), stay);
  const by = (name) => db.prepare('SELECT * FROM routines WHERE name = ?').get(name);
  const tr = by('Training 18:00');
  assert.deepEqual([tr.frequency, tr.days, tr.description, tr.quest_id], ['weekly', '[1]', 'Bring shoes', Number(quest)]);
  assert.deepEqual([by('Pay rent').frequency, by('Pay rent').month_day], ['monthly', 31]);
  assert.equal(by('Vitamins').frequency, 'daily');
  const kept = db.prepare('SELECT * FROM moved_tasks').all();
  assert.equal(kept.length, 3);
  assert.equal(JSON.parse(kept[0].task).due, '2026-12-28T18:00');
});

summary();
