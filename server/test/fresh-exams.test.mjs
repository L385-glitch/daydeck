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
  console.log('    course', JSON.stringify(course).slice(0, 160));
  const exam = (await call('POST', '/api/study/items', { title: 'Exam', kind: 'exam', due: inDays(30), course_id: course.id })).body;
  console.log('    exam', JSON.stringify(exam).slice(0, 200));
  console.log('    row', JSON.stringify(db.prepare('SELECT id, title, kind, due, done, quest_id, course_id, source FROM tasks WHERE id = ?').get(exam.id)));
  const sug = (await call('GET', '/api/quests/suggestions')).body;
  console.log('    suggestions', JSON.stringify(sug).slice(0, 300));
  assert.equal(sug.exams.length, 1);
});
summary();
