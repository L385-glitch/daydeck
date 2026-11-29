// Study routes, called directly. Run from server/: npm run test:study
import assert from 'node:assert/strict';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const src = process.argv[2] || new URL('../src', import.meta.url).pathname;
const imp = (f) => import(pathToFileURL(path.join(src, f)).href);
const { db, setSetting } = await imp('db.js');
setSetting('study_calendar', 'off'); // no CalDAV in this test

// An old course item, as stored before the move.
const course = Number(db.prepare("INSERT INTO courses (name, semester, status, source) VALUES ('Analysis 2', 'HS 26', 'active', 'calendar')").run().lastInsertRowid);
db.prepare("INSERT INTO study_items (course_id, title, kind, due, done) VALUES (?, 'Exam', 'exam', '2027-01-20', 0)").run(course);
db.prepare("INSERT INTO study_items (course_id, title, kind, due, done) VALUES (?, 'Sheet 1', 'task', '2026-10-01', 1)").run(course);

const routes = {};
const app = new Proxy({}, { get: (_, m) => (url, fn) => (routes[`${m.toUpperCase()} ${url}`] = fn) });
await (await imp('modules/study/routes.js')).default(app);
async function call(method, url, { body, params = {}, query = {} } = {}) {
  let code = 200;
  const reply = { code: (c) => ((code = c), reply), send: (x) => ({ __code: code, ...x }) };
  return routes[`${method} ${url}`]({ body, params, query }, reply);
}

let passed = 0;
async function t(name, fn) {
  try {
    await fn();
    passed++;
    console.log(`  ✓ ${name}`);
  } catch (e) {
    console.log(`  ✗ ${name}\n    ${e.stack.split('\n').slice(0, 3).join('\n    ')}`);
    process.exitCode = 1;
  }
}

console.log('study');
await t('old course items are moved to study tasks (once)', async () => {
  assert.equal(db.prepare('SELECT COUNT(*) n FROM study_items').get().n, 0);
  const items = await call('GET', '/api/study/items', { query: { course_id: course } });
  assert.deepEqual(items.map((i) => [i.title, i.kind, i.done]), [['Sheet 1', 'task', 1], ['Exam', 'exam', 0]]);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM tasks WHERE source = 'study'").get().n, 2);
});
await t('items added on a course card are study tasks (shared with the widget)', async () => {
  const it = await call('POST', '/api/study/items', { body: { course_id: course, title: 'Project hand-in', kind: 'deadline', due: '2027-01-10T23:59' } });
  assert.equal(it.due, '2027-01-10T23:59');
  assert.equal(db.prepare('SELECT source FROM tasks WHERE id = ?').get(it.id).source, 'study');
  const done = await call('PATCH', '/api/study/items/:id', { params: { id: it.id }, body: { done: true } });
  assert.equal(done.done, 1);
  await call('DELETE', '/api/study/items/:id', { params: { id: it.id } });
  assert.equal(db.prepare('SELECT COUNT(*) n FROM tasks WHERE id = ?').get(it.id).n, 0);
});
await t('ECTS use real credits (6-credit module counts 6)', async () => {
  const plan = Number(db.prepare("INSERT INTO courses (name, source, ects, status) VALUES ('Projektarbeit', 'roadmap', 6, 'active')").run().lastInsertRowid);
  db.prepare("INSERT INTO courses (name, semester, status, source, roadmap_course_id, grade) VALUES ('Projektarbeit', 'HS 26', 'passed', 'calendar', ?, 5.5)").run(plan);
  db.prepare("INSERT INTO courses (name, semester, status, source, grade) VALUES ('Englisch', 'HS 26', 'passed', 'calendar', 4.0)").run();
  const s = await call('GET', '/api/study/summary');
  assert.equal(s.ects, 9); // 6 + 3
  assert.equal(s.bySemester.find((x) => x.semester === 'HS 26').ects, 9);
});
await t('grade average is ECTS-weighted and counts a graded module once', async () => {
  // Also grade the plan module itself: must not count twice.
  db.prepare("UPDATE courses SET grade = 5.5, status = 'passed' WHERE source = 'roadmap' AND name = 'Projektarbeit'").run();
  // A failed course's grade doesn't go into the average.
  db.prepare("INSERT INTO courses (name, semester, status, source, grade) VALUES ('Physik', 'HS 26', 'failed', 'calendar', 3.0)").run();
  const s = await call('GET', '/api/study/summary');
  assert.equal(s.gradedCount, 2);
  assert.equal(s.gradeAvg, Math.round(((5.5 * 6 + 4.0 * 3) / 9) * 100) / 100); // 5.0
});
console.log(`\n${passed} passed${process.exitCode ? ', some FAILED' : ''}`);
