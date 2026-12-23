// Study routes, called directly. Run from server/: npm run test:study
import assert from 'node:assert/strict';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const src = process.argv[2] || new URL('../src', import.meta.url).pathname;
const imp = (f) => import(pathToFileURL(path.join(src, f)).href);
const { db, setSetting, studyCalendarId: studyCal } = await imp('db.js');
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
  const reply = { code: (c) => ((code = c), reply), send: (x) => ({ __code: code, ...x }), header: () => reply };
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
console.log('program (in the DB, template applied once)');
const prog = await imp('modules/study/program.js');
const { getTemplate, FHNW_TEMPLATE_ID } = await imp('data/templates/index.js');
const fhnw = getTemplate(FHNW_TEMPLATE_ID);
const planCount = () => db.prepare("SELECT COUNT(*) n FROM courses WHERE source = 'roadmap'").get().n;
await t('the FHNW template was applied: program stored, plan courses seeded', async () => {
  const p = prog.getProgram();
  assert.equal(p.template, FHNW_TEMPLATE_ID);
  assert.equal(p.program, fhnw.program);
  assert.equal(p.groups.length, fhnw.groups.length);
  assert.ok(!('courses' in p), 'course list lives in the courses table, not in the setting');
  assert.ok(planCount() >= fhnw.courses.length);
  const r = await call('GET', '/api/study/roadmap');
  assert.equal(r.program, fhnw.program);
  assert.deepEqual(r.plannerSemesters, fhnw.semesters); // the planner follows the plan's semesters
});
await t('later starts leave the DB alone (no more per-start resync)', async () => {
  const first = db.prepare("SELECT id FROM courses WHERE source = 'roadmap' ORDER BY id LIMIT 1").get().id;
  db.prepare("UPDATE courses SET color = '#123456' WHERE id = ?").run(first);
  const n = planCount();
  prog.initStudyProgram(); // what a restart does
  assert.equal(db.prepare('SELECT color FROM courses WHERE id = ?').get(first).color, '#123456');
  assert.equal(planCount(), n);
});
await t('the stored program is what the routes use (editable in the DB)', async () => {
  const p = prog.getProgram();
  prog.saveProgram({ ...p, program: 'Renamed program' });
  assert.equal((await call('GET', '/api/study/roadmap')).program, 'Renamed program');
  prog.saveProgram(p);
});
await t('apply-template on request re-syncs and re-adds, keeping user data', async () => {
  const first = db.prepare("SELECT id FROM courses WHERE source = 'roadmap' ORDER BY id LIMIT 1").get().id;
  const gone = { name: fhnw.courses.at(-1).name };
  db.prepare("DELETE FROM courses WHERE source = 'roadmap' AND lower(name) = lower(?)").run(gone.name);
  const r = await call('POST', '/api/study/program/apply-template', { body: { template: FHNW_TEMPLATE_ID } });
  assert.equal(r.ok, true);
  assert.equal(r.added, 1);
  assert.ok(r.fixed >= 1);
  assert.notEqual(db.prepare('SELECT color FROM courses WHERE id = ?').get(first).color, '#123456');
  assert.ok(db.prepare("SELECT 1 FROM courses WHERE source = 'roadmap' AND name = ?").get(gone.name));
  assert.ok(db.prepare("SELECT 1 FROM courses WHERE name = 'Analysis 2'").get(), 'own courses untouched');
  assert.equal((await call('POST', '/api/study/program/apply-template', { body: { template: 'nope' } })).__code, 400);
});
await t('the FHNW template has the 12 assessment modules of the plan as a tag group', () => {
  const g = fhnw.groups.find((x) => x.name === 'Assessmentmodule');
  assert.ok(g && g.unit === 'modules' && g.required === 12);
  assert.equal(fhnw.courses.filter((c) => (c.tags || []).includes('Assessmentmodule')).length, 12);
});
await t('re-applying renames plan courses from older template versions (no duplicates)', async () => {
  // An install seeded by the template before 2026-12-03: old names, old group.
  db.prepare("DELETE FROM courses WHERE source = 'roadmap' AND name IN ('Einführung in die Informatik', 'Artificial Intelligence')").run();
  const oldInf = Number(db.prepare("INSERT INTO courses (name, source, status, module_group, grade) VALUES ('Einführung Informatik', 'roadmap', 'passed', 'Grundlagen Mathematik', 5)").run().lastInsertRowid);
  const ai = Number(db.prepare("INSERT INTO courses (name, source, status, module_group) VALUES ('Artificial Intelligence', 'roadmap', 'active', 'QSQ Digitalisierung')").run().lastInsertRowid);
  const legacy = Number(db.prepare("INSERT INTO courses (name, source, status, module_group) VALUES ('My Future + Modul zu 1 Credit', 'roadmap', 'active', 'Betriebswirtschaft, Methodik, Soft Skills')").run().lastInsertRowid);
  const n = planCount();
  const r = await call('POST', '/api/study/program/apply-template', { body: { template: FHNW_TEMPLATE_ID } });
  assert.equal(r.added, 0);
  assert.equal(planCount(), n, 'renamed, not added next to it');
  const inf = db.prepare('SELECT name, code, grade, status, offer FROM courses WHERE id = ?').get(oldInf);
  assert.deepEqual([inf.name, inf.code, inf.grade, inf.status, inf.offer], ['Einführung in die Informatik', 'B-LS-MI 001', 5, 'passed', 'BEIDE']);
  const a = db.prepare('SELECT module_group, color, tags FROM courses WHERE id = ?').get(ai);
  assert.equal(a.module_group, 'Interdisziplinär', 'follows the template group');
  assert.equal(a.color, fhnw.groups.find((g) => g.name === 'Interdisziplinär').color);
  assert.deepEqual(JSON.parse(a.tags), ['QSQ Digitalisierung']);
  assert.ok(db.prepare('SELECT 1 FROM courses WHERE id = ?').get(legacy), 'courses the template no longer has are kept');
  assert.ok(!('renames' in prog.getProgram()), 'renames are not stored in the program');
});
await t('re-applying the same template keeps the planner semester count', async () => {
  const p = prog.getProgram();
  const eight = { ...fhnw.semesters, 7: 'HS 28', 8: 'FS 29' };
  prog.saveProgram({ ...p, plannerSemesters: eight });
  await call('POST', '/api/study/program/apply-template', { body: { template: FHNW_TEMPLATE_ID } });
  assert.deepEqual(prog.getProgram().plannerSemesters, eight);
});
await t('the planner prefills from My Courses (linked plan module, its semester), once', async () => {
  db.prepare('DELETE FROM study_plan_slots').run();
  db.prepare("DELETE FROM settings WHERE key = 'study_plan_autoplaced'").run();
  const plan = (name) => db.prepare("SELECT id FROM courses WHERE source = 'roadmap' AND name = ?").get(name).id;
  const recht = plan('Umweltrecht');
  const cad = plan('Konstruktion und CAD');
  db.prepare("INSERT INTO courses (name, semester, status, source, roadmap_course_id) VALUES ('Umweltrecht (FS)', 'FS 27', 'active', 'calendar', ?)").run(recht);
  db.prepare("INSERT INTO courses (name, semester, status, source, roadmap_course_id) VALUES ('CAD', 'HS 26', 'failed', 'calendar', ?)").run(cad);
  const labels = (await call('GET', '/api/study/roadmap')).plannerSemesters;
  const rowOf = (label) => Number(Object.keys(labels).find((k) => labels[k] === label));
  let slots = (await call('GET', '/api/study/plan')).slots;
  assert.ok(slots.some((x) => x.course_id === recht && x.semester === rowOf('FS 27')), 'active course placed in its semester');
  assert.ok(!slots.some((x) => x.course_id === cad), 'failed courses are not placed');
  const unlinked = db.prepare("SELECT id FROM courses WHERE name = 'Analysis 2'").get().id;
  assert.ok(!slots.some((x) => x.course_id === unlinked), 'with a plan, only plan modules go into the grid');
  // Taken out by hand: stays out.
  await call('PUT', '/api/study/plan', { body: { slots: slots.filter((x) => x.course_id !== recht) } });
  slots = (await call('GET', '/api/study/plan')).slots;
  assert.ok(!slots.some((x) => x.course_id === recht));
});
await t('GET /api/study/program lists the templates', async () => {
  const r = await call('GET', '/api/study/program');
  assert.equal(r.program.template, FHNW_TEMPLATE_ID);
  assert.ok(r.templates.some((x) => x.id === FHNW_TEMPLATE_ID && x.courses === fhnw.courses.length));
});
console.log('scheme (terms, grading, credits)');
await t('existing program without scheme fields counts like FHNW', async () => {
  const p = prog.getProgram();
  const { terms, grading, creditUnit, defaultCredits, ...rest } = p;
  prog.saveProgram(rest); // what PR-B installs have stored
  const r = await call('GET', '/api/study/roadmap');
  assert.equal(r.scheme.terms.id, 'hs-fs');
  assert.equal(r.scheme.grading.id, 'ch');
  assert.equal(r.scheme.creditUnit, 'ECTS');
  assert.equal(r.scheme.defaultCredits, 3);
  prog.saveProgram(p);
});
await t('grading scale decides the valid grade range', async () => {
  const id = Number(db.prepare("INSERT INTO courses (name, source, status) VALUES ('Scale test', 'calendar', 'active')").run().lastInsertRowid);
  assert.equal((await call('PATCH', '/api/study/courses/:id', { params: { id }, body: { grade: 85 } })).__code, 400);
  await call('PATCH', '/api/study/program', { body: { grading: 'percent' } });
  const ok = await call('PATCH', '/api/study/courses/:id', { params: { id }, body: { grade: 85 } });
  assert.notEqual(ok.__code, 400);
  assert.equal(db.prepare('SELECT grade FROM courses WHERE id = ?').get(id).grade, 85);
  await call('PATCH', '/api/study/program', { body: { grading: 'ch' } });
  db.prepare('DELETE FROM courses WHERE id = ?').run(id);
});
await t('default credits apply to new courses', async () => {
  await call('PATCH', '/api/study/program', { body: { defaultCredits: 5 } });
  const c = await call('POST', '/api/study/courses', { body: { name: 'Five credit course' } });
  assert.equal(db.prepare('SELECT ects FROM courses WHERE id = ?').get(c.id ?? c.lastInsertRowid ?? db.prepare("SELECT id FROM courses WHERE name = 'Five credit course'").get().id).ects, 5);
  await call('PATCH', '/api/study/program', { body: { defaultCredits: 3 } });
});
await t('term system decides the current term label', async () => {
  await call('PATCH', '/api/study/program', { body: { terms: 'ws-ss' } });
  assert.match((await call('GET', '/api/study/summary')).currentSemester, /^(WS \d\d\/\d\d|SS \d\d)$/);
  await call('PATCH', '/api/study/program', { body: { terms: 'hs-fs' } });
  assert.match((await call('GET', '/api/study/summary')).currentSemester, /^(HS|FS) \d\d$/);
});
await t('program edits are validated', async () => {
  for (const body of [{ terms: 'quarters' }, { grading: 'abc' }, { creditUnit: ' ' }, { defaultCredits: 0 }, { ectsRequired: -1 }, { program: '' }]) {
    assert.equal((await call('PATCH', '/api/study/program', { body })).__code, 400, JSON.stringify(body));
  }
  const r = await call('PATCH', '/api/study/program', { body: { creditUnit: 'CP', ectsRequired: 210 } });
  assert.equal(r.scheme.creditUnit, 'CP');
  assert.equal(r.program.ectsRequired, 210);
  await call('PATCH', '/api/study/program', { body: { creditUnit: 'ECTS', ectsRequired: 180 } });
});
console.log('tags (replace the QSQ flag)');
await t('QSQ plan modules carry the tag, the qsq column stays in sync', async () => {
  const r = db.prepare("SELECT tags, qsq FROM courses WHERE source = 'roadmap' AND name = 'Artificial Intelligence'").get();
  assert.deepEqual(JSON.parse(r.tags), ['QSQ Digitalisierung']);
  assert.equal(r.qsq, 1);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM courses WHERE source = 'roadmap' AND qsq = 1 AND tags NOT LIKE '%QSQ Digitalisierung%'").get().n, 0);
});
await t('tags can be edited; the legacy flag follows the QSQ tag', async () => {
  const id = Number(db.prepare("INSERT INTO courses (name, source, status) VALUES ('Tag test', 'calendar', 'active')").run().lastInsertRowid);
  let r = await call('PATCH', '/api/study/courses/:id', { params: { id }, body: { tags: [' Minor ', 'minor', 'QSQ Digitalisierung', ''] } });
  assert.deepEqual(r.tags, ['Minor', 'QSQ Digitalisierung']);
  assert.equal(db.prepare('SELECT qsq FROM courses WHERE id = ?').get(id).qsq, 1);
  r = await call('PATCH', '/api/study/courses/:id', { params: { id }, body: { tags: 'Seminar, Language' } });
  assert.deepEqual(r.tags, ['Seminar', 'Language']);
  assert.equal(db.prepare('SELECT qsq FROM courses WHERE id = ?').get(id).qsq, 0);
  db.prepare('DELETE FROM courses WHERE id = ?').run(id);
});
await t('a linked calendar course shows its plan course tags too', async () => {
  const plan = db.prepare("SELECT id, name FROM courses WHERE source = 'roadmap' AND name = 'Artificial Intelligence'").get();
  const id = Number(db.prepare("INSERT INTO courses (name, source, status, roadmap_course_id, tags) VALUES (?, 'calendar', 'active', ?, '[\"Own\"]')").run(plan.name, plan.id).lastInsertRowid);
  const rows = await call('GET', '/api/study/courses');
  const mine = rows.find((c) => c.id === id);
  assert.deepEqual(mine.tags, ['Own', 'QSQ Digitalisierung']);
  assert.ok(rows.every((c) => Array.isArray(c.tags)), 'tags are arrays in the API');
  db.prepare('DELETE FROM courses WHERE id = ?').run(id);
});
await t('program files carry tags (and old qsq flags become the tag)', async () => {
  const { programFromFile, exportProgram } = await imp('modules/study/program.js');
  const out = exportProgram();
  assert.deepEqual(out.courses.find((c) => c.name === 'Artificial Intelligence').tags, ['QSQ Digitalisierung']);
  const { template } = programFromFile({ program: 'P', courses: [{ name: 'A', tags: ['Minor X'] }, { name: 'B', qsq: true }] });
  assert.deepEqual(template.courses[0].tags, ['Minor X']);
  assert.deepEqual(template.courses[1].tags, ['QSQ Digitalisierung']);
});
await t('courses follow the calendar marked for Study (untouched ones from another calendar go)', async () => {
  const mkCal = (name) => Number(db.prepare("INSERT INTO calendars (name, url) VALUES (?, 'x')").run(name).lastInsertRowid);
  const ev = (cal, title) => db.prepare("INSERT INTO events (uid, calendar_id, title, start) VALUES (?, ?, ?, '2026-10-05T10:00')").run(`${cal}-${title}`, cal, title);
  const wrong = mkCal('Holidays');
  const right = mkCal('University timetable');
  ev(wrong, 'Christmas'); ev(wrong, 'New Year'); ev(wrong, 'Shared Name');
  ev(right, 'Databases'); ev(right, 'Shared Name');

  // The wrong calendar was marked for Study once: its events became courses.
  setSetting('study_calendar_id', String(wrong));
  const first = await call('POST', '/api/study/courses/sync');
  assert.equal(first.added, 3);
  const id = (n) => db.prepare("SELECT id FROM courses WHERE name = ? AND source = 'calendar'").get(n)?.id;
  // One of them got a grade — that's yours, it must stay.
  db.prepare("UPDATE courses SET grade = 5, status = 'passed' WHERE id = ?").run(id('New Year'));
  // A course added by hand (no calendar) is never touched.
  const own = Number(db.prepare("INSERT INTO courses (name, source, status) VALUES ('My own course', 'calendar', 'active')").run().lastInsertRowid);

  // Now the right calendar is marked.
  setSetting('study_calendar_id', String(right));
  const second = await call('POST', '/api/study/courses/sync');
  assert.equal(second.added, 1, 'Databases');
  assert.equal(second.removed, 1, 'Christmas (untouched) went');
  assert.equal(id('Christmas'), undefined);
  assert.ok(id('New Year'), 'the graded one stays');
  assert.ok(id('Shared Name'), 'a course in both calendars stays');
  assert.equal(db.prepare('SELECT calendar_id FROM courses WHERE id = ?').get(id('Shared Name')).calendar_id, right, 'and now belongs to the study calendar');
  assert.ok(db.prepare('SELECT 1 FROM courses WHERE id = ?').get(own), 'hand-added stays');

  // Switching back brings the untouched one back (it was only a copy of the events).
  setSetting('study_calendar_id', String(wrong));
  await call('POST', '/api/study/courses/sync');
  assert.ok(id('Christmas'));

  for (const n of ['Christmas', 'New Year', 'Shared Name', 'Databases']) db.prepare('DELETE FROM courses WHERE id = ?').run(id(n));
  db.prepare('DELETE FROM courses WHERE id = ?').run(own);
  db.prepare('DELETE FROM events WHERE calendar_id IN (?, ?)').run(wrong, right);
  db.prepare('DELETE FROM calendars WHERE id IN (?, ?)').run(wrong, right);
  setSetting('study_calendar_id', '');
});

await t('every semester from the start of studies shows; finished active courses wait for a grade', async () => {
  const { setSetting: set, setting } = await imp('db.js');
  const prog = JSON.parse(setting('study_program'));
  const saved = JSON.stringify(prog);
  set('study_program', JSON.stringify({ ...prog, terms: 'hs-fs', semesters: { 1: 'HS 22', 2: 'FS 23' } }));
  const past = Number(db.prepare("INSERT INTO courses (name, semester, status, source) VALUES ('Old Course', 'FS 24', 'active', 'calendar')").run().lastInsertRowid);
  const s = await call('GET', '/api/study/summary');
  const labels = s.bySemester.map((x) => x.semester);
  for (const l of ['HS 22', 'FS 23', 'HS 23', 'FS 24', 'HS 24', 'FS 25', 'HS 25']) assert.ok(labels.includes(l), `${l} is listed`);
  assert.equal(s.bySemester.find((x) => x.semester === 'HS 22').total, 0, 'an empty past semester');
  assert.equal(s.bySemester.find((x) => x.semester === 'HS 22').past, true);
  const fs24 = s.bySemester.find((x) => x.semester === 'FS 24');
  assert.equal(fs24.ungraded, 1);
  assert.equal(fs24.active, 0);
  assert.ok(s.ungraded >= 1);
  const cur = s.bySemester.find((x) => x.semester === s.currentSemester);
  assert.equal(cur.past, false, 'the current semester is not past');
  db.prepare('DELETE FROM courses WHERE id = ?').run(past);
  set('study_program', saved);
});
await t('failing a course puts one retry into the following semester', async () => {
  const orig = Number(db.prepare("INSERT INTO courses (name, code, semester, status, source, ects, tags) VALUES ('Statistik', 'STAT', 'HS 25', 'active', 'calendar', 6, ?)").run('["Mathe"]').lastInsertRowid);
  await call('PATCH', '/api/study/courses/:id', { params: { id: orig }, body: { grade: 3.2, status: 'failed' } });
  const retry = db.prepare('SELECT * FROM courses WHERE retry_of = ?').get(orig);
  assert.ok(retry, 'a retry was made');
  assert.equal(retry.semester, 'FS 26');
  assert.equal(retry.status, 'active');
  assert.equal(retry.grade, null);
  assert.deepEqual([retry.name, retry.code, retry.ects, retry.tags], ['Statistik', 'STAT', 6, '["Mathe"]']);
  const o = db.prepare('SELECT semester, status, grade FROM courses WHERE id = ?').get(orig);
  assert.deepEqual([o.semester, o.status, o.grade], ['HS 25', 'failed', 3.2], 'the failed attempt stays');

  // failing the retry too: no third attempt
  await call('PATCH', '/api/study/courses/:id', { params: { id: retry.id }, body: { grade: 3.5, status: 'failed' } });
  assert.equal(db.prepare('SELECT COUNT(*) n FROM courses WHERE retry_of = ?').get(retry.id).n, 0);
  assert.equal((await call('POST', '/api/study/courses/:id/retry', { params: { id: retry.id } })).__code, 400);

  // "Not retrying", then "Add a retry" (into a later semester)
  db.prepare('DELETE FROM courses WHERE id = ?').run(retry.id);
  const again = await call('POST', '/api/study/courses/:id/retry', { params: { id: orig }, body: { semester: 'HS 26' } });
  assert.equal(again.semester, 'HS 26');
  assert.equal(again.retry_of, orig);
  const same = await call('POST', '/api/study/courses/:id/retry', { params: { id: orig } });
  assert.equal(same.id, again.id, 'never two retries');

  // a corrected grade removes the untouched retry
  await call('PATCH', '/api/study/courses/:id', { params: { id: orig }, body: { grade: 4.5, status: 'passed' } });
  assert.equal(db.prepare('SELECT COUNT(*) n FROM courses WHERE retry_of = ?').get(orig).n, 0);
  db.prepare('DELETE FROM courses WHERE id = ?').run(orig);
});
await t('the planner shows a retried module in both semesters', async () => {
  const mod = Number(db.prepare("INSERT INTO courses (name, source, ects) VALUES ('Retrymodul', 'roadmap', 6)").run().lastInsertRowid);
  const labels = (await call('GET', '/api/study/roadmap')).plannerSemesters;
  const rowOf = (label) => Number(Object.keys(labels).find((k) => labels[k] === label));
  const grid = async () => {
    const { slots } = await call('GET', '/api/study/plan');
    return (id) => slots.filter((x) => x.course_id === id).map((x) => [labels[x.semester], x.span]);
  };
  const patch = (id, body) => call('PATCH', '/api/study/courses/:id', { params: { id }, body });
  const retryOf = (id) => db.prepare('SELECT * FROM courses WHERE retry_of = ?').get(id);
  const add = () =>
    Number(db.prepare("INSERT INTO courses (name, semester, status, source, roadmap_course_id) VALUES ('Retrymodul', 'HS 26', 'active', 'calendar', ?)").run(mod).lastInsertRowid);
  const reset = (id) => {
    db.prepare('DELETE FROM courses WHERE id = ? OR retry_of = ?').run(id, id);
    db.prepare('DELETE FROM study_plan_slots WHERE course_id = ?').run(mod);
    db.prepare("UPDATE settings SET value = '[]' WHERE key = 'study_plan_autoplaced'").run();
  };
  assert.ok(rowOf('HS 26') && rowOf('FS 27') && rowOf('HS 27'));

  // Placed while active, then failed: the retry gets its own tile (with the module's credits → 2 slots).
  let orig = add();
  assert.deepEqual((await grid())(mod), [['HS 26', 2]]);
  await patch(orig, { grade: 3, status: 'failed' });
  let r = retryOf(orig);
  let at = await grid();
  assert.deepEqual([at(mod), at(r.id)], [[['HS 26', 2]], [['FS 27', 2]]]);
  // Saving the grid keeps both tiles.
  const { slots } = await call('GET', '/api/study/plan');
  await call('PUT', '/api/study/plan', { body: { slots } });
  assert.deepEqual((await call('GET', '/api/study/plan')).slots, slots);
  // The retry moves to another semester: its tile follows.
  await patch(r.id, { semester: 'HS 27' });
  at = await grid();
  assert.deepEqual([at(mod), at(r.id)], [[['HS 26', 2]], [['HS 27', 2]]]);
  // Taken out by hand: stays out.
  await call('PUT', '/api/study/plan', { body: { slots: (await call('GET', '/api/study/plan')).slots.filter((x) => x.course_id !== r.id) } });
  assert.deepEqual((await grid())(r.id), []);
  reset(orig);

  // Never opened before the retry was passed too: both semesters.
  orig = add();
  await patch(orig, { grade: 3, status: 'failed' });
  r = retryOf(orig);
  await patch(r.id, { grade: 5, status: 'passed' });
  at = await grid();
  assert.deepEqual([at(mod), at(r.id)], [[['HS 26', 2]], [['FS 27', 2]]]);
  reset(orig);

  // Existing grid with the module only in the retry's semester: the failed semester is added.
  orig = add();
  await patch(orig, { grade: 3, status: 'failed' });
  r = retryOf(orig);
  await call('PUT', '/api/study/plan', { body: { slots: [{ semester: rowOf('FS 27'), slot: 4, course_id: mod }] } });
  setSetting('study_plan_autoplaced', JSON.stringify([mod]));
  at = await grid();
  assert.deepEqual([at(mod), at(r.id)], [[['HS 26', 2]], [['FS 27', 2]]]);
  assert.equal(db.prepare('SELECT slot FROM study_plan_slots WHERE course_id = ?').get(r.id).slot, 4, 'same place as before');
  // A corrected grade removes the retry and its tile.
  await patch(orig, { grade: 4.5, status: 'passed' });
  assert.equal(retryOf(orig), undefined);
  at = await grid();
  assert.deepEqual([at(mod), at(r.id)], [[['HS 26', 2]], []]);
  reset(orig);
  db.prepare('DELETE FROM courses WHERE id = ?').run(mod);
});
await t('a failed course back in the calendar gets its retry; the failed attempt stays', async () => {
  const cal = Number(db.prepare("INSERT INTO calendars (name, url) VALUES ('Uni', 'x')").run().lastInsertRowid);
  const { userDay } = await imp('routes/helpers.js');
  db.prepare('INSERT INTO events (uid, calendar_id, title, start) VALUES (?, ?, ?, ?)').run('r-1', cal, 'Physik Retake', `${userDay()}T10:00`);
  setSetting('study_calendar_id', String(cal));
  const orig = Number(db.prepare("INSERT INTO courses (name, semester, status, source, grade, calendar_id) VALUES ('Physik Retake', 'FS 24', 'failed', 'calendar', 3, ?)").run(cal).lastInsertRowid);
  const list = await call('GET', '/api/study/courses');
  const current = (await call('GET', '/api/study/summary')).currentSemester;
  const physik = list.filter((c) => c.name === 'Physik Retake');
  assert.equal(physik.length, 2);
  const o = physik.find((c) => c.id === orig);
  const r = physik.find((c) => c.retry_of === orig);
  assert.deepEqual([o.semester, o.status], ['FS 24', 'failed'], 'the old attempt is not moved');
  assert.deepEqual([r.semester, r.status], [current, 'active']);
  await call('GET', '/api/study/courses'); // again: still one retry
  // failed in the current semester (its events are still there): no retry from the calendar
  const now = Number(db.prepare("INSERT INTO courses (name, semester, status, source, grade) VALUES ('Chemie Now', ?, 'failed', 'calendar', 3)").run(current).lastInsertRowid);
  db.prepare('INSERT INTO events (uid, calendar_id, title, start) VALUES (?, ?, ?, ?)').run('r-2', cal, 'Chemie Now', `${userDay()}T12:00`);
  await call('GET', '/api/study/courses');
  assert.equal(db.prepare('SELECT COUNT(*) n FROM courses WHERE retry_of = ?').get(now).n, 0);
  db.prepare("DELETE FROM courses WHERE name = 'Chemie Now'").run();
  assert.equal(db.prepare("SELECT COUNT(*) n FROM courses WHERE name = 'Physik Retake'").get().n, 2);
  db.prepare("DELETE FROM courses WHERE name = 'Physik Retake'").run();
  db.prepare('DELETE FROM events WHERE calendar_id = ?').run(cal);
  db.prepare('DELETE FROM calendars WHERE id = ?').run(cal);
  setSetting('study_calendar_id', '');
});
await t('older imported courses learn which calendar they came from (once)', async () => {
  const { backfillCourseCalendars } = await imp('modules/study/routes.js');
  const cal = Number(db.prepare("INSERT INTO calendars (name, url) VALUES ('Old import', 'x')").run().lastInsertRowid);
  db.prepare("INSERT INTO events (uid, calendar_id, title, start) VALUES ('bf', ?, 'Statistics', '2026-10-05T10:00')").run(cal);
  const c = Number(db.prepare("INSERT INTO courses (name, source, status) VALUES ('Statistics', 'calendar', 'active')").run().lastInsertRowid);
  const lone = Number(db.prepare("INSERT INTO courses (name, source, status) VALUES ('Nowhere', 'calendar', 'active')").run().lastInsertRowid);
  setSetting('courses_calendar_backfilled', '');
  backfillCourseCalendars();
  assert.equal(db.prepare('SELECT calendar_id FROM courses WHERE id = ?').get(c).calendar_id, cal);
  assert.equal(db.prepare('SELECT calendar_id FROM courses WHERE id = ?').get(lone).calendar_id, null, 'found nowhere: stays NULL (never removed)');
  db.prepare('DELETE FROM courses WHERE id IN (?, ?)').run(c, lone);
  db.prepare('DELETE FROM events WHERE calendar_id = ?').run(cal);
  db.prepare('DELETE FROM calendars WHERE id = ?').run(cal);
});
await t('a deleted course is not imported from the timetable again, until it is brought back', async () => {
  const before = studyCal();
  const cal = Number(db.prepare("INSERT INTO calendars (name, url) VALUES ('Timetable', 'tt')").run().lastInsertRowid);
  const start = new Date().toISOString();
  for (const x of ['Weihnachtsapero', 'Hydrology']) db.prepare('INSERT INTO events (uid, calendar_id, title, start) VALUES (?, ?, ?, ?)').run(x, cal, x, start);
  setSetting('study_calendar_id', String(cal));
  const sync = () => call('POST', '/api/study/courses/sync');
  const find = (name) => db.prepare("SELECT * FROM courses WHERE source = 'calendar' AND name = ?").all(name);
  const gone = async () => (await call('GET', '/api/study/program')).deletedCourses;
  await sync();
  const item = await call('POST', '/api/study/items', { body: { title: 'Bring cake', course_id: find('Weihnachtsapero')[0].id } });
  await call('DELETE', '/api/study/courses/:id', { params: { id: find('Weihnachtsapero')[0].id } });
  assert.equal((await sync()).added, 0);
  assert.equal(find('Weihnachtsapero').length, 0);
  assert.equal(find('Hydrology').length, 1);
  assert.equal(db.prepare('SELECT course_id FROM tasks WHERE id = ?').get(item.id).course_id, null, 'its tasks stay');
  assert.deepEqual(await gone(), ['Weihnachtsapero']);
  assert.deepEqual((await call('POST', '/api/study/courses/bring-back', { body: { name: 'weihnachtsapero' } })).deletedCourses, []);
  assert.equal((await sync()).added, 1);
  // Adding it by hand counts as wanting it, too.
  await call('DELETE', '/api/study/courses/:id', { params: { id: find('Weihnachtsapero')[0].id } });
  const own = await call('POST', '/api/study/courses', { body: { name: 'Weihnachtsapero' } });
  assert.deepEqual(await gone(), []);

  // "Not retrying?": the retry stays away although the timetable has the course this semester.
  const h = find('Hydrology')[0].id;
  db.prepare("UPDATE courses SET semester = 'HS 20', status = 'failed' WHERE id = ?").run(h);
  const retry = () => db.prepare('SELECT * FROM courses WHERE retry_of = ?').get(h);
  await call('GET', '/api/study/courses');
  assert.ok(retry(), 'retaken: gets its retry');
  await call('DELETE', '/api/study/courses/:id', { params: { id: retry().id } });
  await call('GET', '/api/study/courses');
  await sync();
  assert.equal(retry(), undefined);
  const again = await call('POST', '/api/study/courses/:id/retry', { params: { id: h }, body: {} });
  assert.equal(again.retry_of, h);
  // Without the failed attempt, the retry is a course of its own.
  await call('DELETE', '/api/study/courses/:id', { params: { id: h } });
  assert.equal(db.prepare('SELECT retry_of FROM courses WHERE id = ?').get(again.id).retry_of, null);

  for (const id of [again.id, own.id]) await call('DELETE', '/api/study/courses/:id', { params: { id } });
  db.prepare('DELETE FROM tasks WHERE id = ?').run(item.id);
  db.prepare('DELETE FROM events WHERE calendar_id = ?').run(cal);
  db.prepare('DELETE FROM calendars WHERE id = ?').run(cal);
  setSetting('study_calendar_id', before ? String(before) : '');
});
console.log(`\n${passed} passed${process.exitCode ? ', some FAILED' : ''}`);
