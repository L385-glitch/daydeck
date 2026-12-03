// A brand-new install: Quests switched on, a course and an exam added in
// Study → the exam is suggested as a quest (and lands in the exams goal).
import assert from 'node:assert/strict';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { makeApp, t, summary } from './harness.mjs';

const src = process.argv[2] || new URL('../src', import.meta.url).pathname;
const imp = (f) => import(pathToFileURL(path.join(src, f)).href);
const { db } = await imp('db.js');
const mods = await imp('modules/index.js');
const { app, call } = makeApp();
mods.initModules();
await mods.registerModuleRoutes(app);
const CORE = mods.MODULES.filter((m) => m.core).map((m) => m.id);

const inDays = (n) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);

console.log('fresh install: exams → quest suggestions');
await t('an exam added in Study is suggested once Quests is on', async () => {
  mods.setEnabledModules([...CORE, 'quests']);
  const course = (await call('POST', '/api/study/courses', { name: 'Linear Algebra' })).body;
  const exam = (await call('POST', '/api/study/items', { title: 'Exam', kind: 'exam', due: inDays(30), course_id: course.id })).body;
  const sug = (await call('GET', '/api/quests/suggestions')).body;
  assert.equal(sug.exams.length, 1);
  assert.equal(sug.exams[0].id, exam.id);
});

await t('without any areas yet, "Make it a quest" still makes the goal and the learn task', async () => {
  const exam = db.prepare("SELECT id FROM tasks WHERE kind = 'exam'").get();
  const r = await call('POST', `/api/quests/from-exam/${exam.id}`, {});
  assert.equal(r.code, 200, JSON.stringify(r.body));
  const goal = db.prepare('SELECT * FROM quest_goals WHERE id = ?').get(r.body.quest.goal_id);
  assert.equal(goal.title, 'Pass all exams this semester');
  assert.equal(goal.area_id, null, 'no Study area yet');
  assert.ok(db.prepare("SELECT 1 AS x FROM tasks WHERE quest_id = ? AND title = 'Learn the course'").get(r.body.quest.id));
  assert.equal((await call('GET', '/api/quests/suggestions')).body.exams.length, 0, 'no longer suggested');
  // A Study area made later: the goal moves in with the next exam.
  const area = (await call('POST', '/api/quests/areas', { title: 'Study', kind: 'study' })).body;
  const exam2 = (await call('POST', '/api/study/items', { title: 'Exam 2', kind: 'exam', due: inDays(40) })).body;
  await call('POST', `/api/quests/from-exam/${exam2.id}`, {});
  assert.equal(db.prepare('SELECT area_id FROM quest_goals WHERE id = ?').get(goal.id).area_id, area.id);
});
summary();
