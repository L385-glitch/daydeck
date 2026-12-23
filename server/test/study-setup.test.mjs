// Study on a brand-new install: setup levels, program files.
// Run from server/: npm run test:study  (uses a throwaway DATA_DIR)
import assert from 'node:assert/strict';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const src = process.argv[2] || new URL('../src', import.meta.url).pathname;
const imp = (f) => import(pathToFileURL(path.join(src, f)).href);
const { db, setting } = await imp('db.js');

const routes = {};
const app = new Proxy({}, { get: (_, m) => (url, fn) => (routes[`${m.toUpperCase()} ${url}`] = fn) });
await (await imp('modules/study/routes.js')).default(app);
async function call(method, url, { body, params = {}, query = {} } = {}) {
  let code = 200;
  const reply = { code: (c) => ((code = c), reply), send: (x) => ({ __code: code, ...x }), header: () => reply };
  const out = await routes[`${method} ${url}`]({ body, params, query }, reply);
  return out && out.__code ? out : { __code: 200, ...out };
}
const planCount = () => db.prepare("SELECT COUNT(*) n FROM courses WHERE source = 'roadmap'").get().n;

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

console.log('study setup (new install)');
await t('a new install seeds no plan and asks for a setup level', async () => {
  assert.equal(planCount(), 0);
  assert.equal(setting('study_program'), null);
  const r = await call('GET', '/api/study/roadmap');
  assert.equal(r.level, null);
  assert.deepEqual(r.groups, []);
  assert.equal(r.scheme.grading.id, 'ch');
});
await t('level "track": no plan, own courses with default credits', async () => {
  const r = await call('POST', '/api/study/setup', { body: { level: 'track', grading: 'de', defaultCredits: 5 } });
  assert.equal(r.level, 'track');
  assert.equal(r.scheme.grading.id, 'de');
  assert.equal(planCount(), 0);
  await call('POST', '/api/study/courses', { body: { name: 'Mathe 1' } });
  assert.equal(db.prepare("SELECT ects FROM courses WHERE name = 'Mathe 1'").get().ects, 5);
  assert.equal((await call('GET', '/api/study/roadmap')).level, 'track');
});
await t('level "degree": program info, generated semester labels, keeps own courses', async () => {
  const r = await call('POST', '/api/study/setup', {
    body: { level: 'degree', program: 'BSc Informatik', ectsRequired: 180, semesters: 6, startYear: 2025, startTerm: 'autumn', terms: 'ws-ss' },
  });
  assert.equal(r.__code, 200);
  assert.equal(r.program.program, 'BSc Informatik');
  assert.deepEqual(r.program.plannerSemesters, { 1: 'WS 25/26', 2: 'SS 26', 3: 'WS 26/27', 4: 'SS 27', 5: 'WS 27/28', 6: 'SS 28' });
  assert.equal(r.scheme.grading.id, 'de', 'scheme chosen before is kept');
  assert.ok(db.prepare("SELECT 1 FROM courses WHERE name = 'Mathe 1'").get());
  const hs = await call('POST', '/api/study/setup', { body: { level: 'degree', program: 'X', ectsRequired: 180, semesters: 2, startYear: 2026, startTerm: 'spring', terms: 'hs-fs' } });
  assert.deepEqual(hs.program.plannerSemesters, { 1: 'FS 26', 2: 'HS 26' });
  assert.equal((await call('POST', '/api/study/setup', { body: { level: 'degree', program: '', ectsRequired: 180, semesters: 6, startYear: 2025 } })).__code, 400);
});
await t('without a plan the planner prefills with the calendar courses themselves', async () => {
  // Program "X" from the test above: planner rows FS 26, HS 26.
  const algo = Number(db.prepare("INSERT INTO courses (name, semester, status, source) VALUES ('Algorithmen', 'HS 26', 'active', 'calendar')").run().lastInsertRowid);
  const later = Number(db.prepare("INSERT INTO courses (name, semester, status, source) VALUES ('Später', 'FS 30', 'active', 'calendar')").run().lastInsertRowid);
  const slots = (await call('GET', '/api/study/plan')).slots;
  assert.ok(slots.some((x) => x.course_id === algo && x.semester === 2));
  assert.ok(!slots.some((x) => x.course_id === later), 'a semester that is not a planner row stays in the pool');
  // A retried course: both attempts, each in its semester.
  const first = Number(db.prepare("INSERT INTO courses (name, semester, status, source) VALUES ('Statistik', 'FS 26', 'failed', 'calendar')").run().lastInsertRowid);
  const retry = Number(db.prepare("INSERT INTO courses (name, semester, status, source, retry_of) VALUES ('Statistik', 'HS 26', 'active', 'calendar', ?)").run(first).lastInsertRowid);
  const both = (await call('GET', '/api/study/plan')).slots;
  assert.deepEqual([first, retry].map((id) => both.find((x) => x.course_id === id)?.semester), [1, 2]);
  db.prepare('DELETE FROM courses WHERE id IN (?, ?)').run(first, retry);
  await call('PUT', '/api/study/plan', { body: { slots: [] } });
  db.prepare("DELETE FROM settings WHERE key = 'study_plan_autoplaced'").run();
});
await t('level "plan" from the FHNW template seeds the plan', async () => {
  const r = await call('POST', '/api/study/setup', { body: { level: 'plan', template: 'fhnw-uiw-hs25' } });
  assert.equal(r.level, 'plan');
  assert.ok(planCount() > 50);
  assert.equal(r.program.template, 'fhnw-uiw-hs25');
});
await t('export → import round trip (into the same install: nothing duplicated)', async () => {
  const file = await call('GET', '/api/study/program/export');
  assert.equal(file.format, 'daydeck-study-program');
  assert.equal(file.courses.length, planCount());
  assert.ok(file.groups.length > 0);
  const n = planCount();
  const r = await call('POST', '/api/study/setup', { body: { level: 'plan', file } });
  assert.equal(r.__code, 200);
  assert.equal(planCount(), n);
  assert.equal(r.program.program, file.program);
});
await t('importing a classmate file adds its courses and groups', async () => {
  const file = {
    format: 'daydeck-study-program',
    program: 'BSc Test',
    ectsRequired: 120,
    terms: 'fall-spring',
    grading: 'gpa',
    creditUnit: 'credits',
    defaultCredits: 4,
    semesters: { 1: 'Fall 25', 2: 'Spring 26' },
    groups: [{ name: 'Core', required: 8 }],
    courses: [{ name: 'Intro A', group: 'Core', sem: 1, offer: 'autumn' }, { name: 'Intro B', group: 'Electives', ects: 8 }, { name: '' }],
  };
  const r = await call('POST', '/api/study/setup', { body: { level: 'plan', file } });
  assert.equal(r.__code, 200);
  assert.equal(r.program.program, 'BSc Test');
  assert.equal(r.scheme.grading.id, 'gpa');
  assert.ok(r.program.groups.some((g) => g.name === 'Electives'), 'unknown group gets created');
  const a = db.prepare("SELECT * FROM courses WHERE source = 'roadmap' AND name = 'Intro A'").get();
  assert.equal(a.ects, 4);
  assert.equal(a.offer, 'HS');
  assert.equal(a.semester, 'Fall 25');
  assert.equal(db.prepare("SELECT ects FROM courses WHERE source = 'roadmap' AND name = 'Intro B'").get().ects, 8);
});
await t('the planner semester count changes with the arrows (labels continue, filled rows stay)', async () => {
  // Program from the file above: 2 semesters (Fall 25, Spring 26), planner follows them.
  assert.deepEqual((await call('GET', '/api/study/roadmap')).plannerSemesters, { 1: 'Fall 25', 2: 'Spring 26' });
  let r = await call('PUT', '/api/study/plan/semesters', { body: { count: 4 } });
  assert.deepEqual(r.plannerSemesters, { 1: 'Fall 25', 2: 'Spring 26', 3: 'Fall 26', 4: 'Spring 27' });
  assert.deepEqual((await call('GET', '/api/study/roadmap')).plannerSemesters, r.plannerSemesters);
  // A module in semester 4: the 4th row can't be removed, the planner accepts it there.
  const a = db.prepare("SELECT id FROM courses WHERE source = 'roadmap' AND name = 'Intro A'").get().id;
  assert.equal((await call('PUT', '/api/study/plan', { body: { slots: [{ semester: 4, slot: 1, course_id: a }] } })).count, 1);
  assert.equal((await call('PUT', '/api/study/plan/semesters', { body: { count: 3 } })).__code, 409);
  await call('PUT', '/api/study/plan', { body: { slots: [{ semester: 1, slot: 1, course_id: a }] } });
  r = await call('PUT', '/api/study/plan/semesters', { body: { count: 3 } });
  assert.deepEqual(r.plannerSemesters, { 1: 'Fall 25', 2: 'Spring 26', 3: 'Fall 26' });
  assert.equal((await call('PUT', '/api/study/plan', { body: { slots: [{ semester: 4, slot: 1, course_id: a }] } })).count, 0, 'rows past the count are refused');
  for (const count of [0, 21, 2.5, 'x']) assert.equal((await call('PUT', '/api/study/plan/semesters', { body: { count } })).__code, 400);
});
await t('courses per semester: 10 by default, up to 12, used slots stay, the plan can change', async () => {
  const a = db.prepare("SELECT id FROM courses WHERE source = 'roadmap' AND name = 'Intro A'").get().id;
  const put = (slot) => call('PUT', '/api/study/plan', { body: { slots: [{ semester: 1, slot, course_id: a }] } });
  assert.equal((await call('GET', '/api/study/plan')).slotsPerSemester, 10);
  assert.equal((await put(11)).count, 0, 'slot 11 is refused with 10 slots');
  assert.equal((await call('PUT', '/api/study/plan/slots', { body: { count: 12 } })).slotsPerSemester, 12);
  assert.equal((await put(12)).count, 1);
  assert.equal((await call('PUT', '/api/study/plan/slots', { body: { count: 11 } })).__code, 409, 'slot 12 is in use');
  const { applyTemplate } = await imp('modules/study/program.js');
  const prev = JSON.parse(setting('study_program'));
  applyTemplate({ id: 'x', title: 'X', program: 'X', groups: [], courses: [], semesters: { 1: 'Fall 25' } });
  const plan = await call('GET', '/api/study/plan');
  assert.equal(plan.slotsPerSemester, 12, 'another plan keeps it');
  assert.ok(plan.slots.some((s) => s.slot === 12 && s.course_id === a), 'and the tile');
  (await imp('modules/study/program.js')).saveProgram(prev);
  await put(1);
  assert.equal((await call('PUT', '/api/study/plan/slots', { body: { count: 10 } })).slotsPerSemester, 10);
  for (const count of [0, 13, 2.5, 'x']) assert.equal((await call('PUT', '/api/study/plan/slots', { body: { count } })).__code, 400);
});
await t('a program without semester labels: new planner rows start at the current term', async () => {
  const { saveProgram, blankProgram } = await imp('modules/study/program.js');
  const { currentSemesterLabel } = await imp('modules/study/routes.js');
  const prev = JSON.parse(setting('study_program'));
  saveProgram(blankProgram({ program: 'Empty' }));
  db.prepare('DELETE FROM study_plan_slots').run();
  const r = await call('PUT', '/api/study/plan/semesters', { body: { count: 7 } });
  assert.equal(Object.keys(r.plannerSemesters).length, 7);
  assert.equal(r.plannerSemesters[1], currentSemesterLabel());
  saveProgram(prev);
});
await t('another naming of the semesters goes along everywhere', async () => {
  const id = (await call('POST', '/api/study/courses', { body: { name: 'Naming course', semester: 'Fall 25' } })).id;
  const odd = (await call('POST', '/api/study/courses', { body: { name: 'Year abroad', semester: 'Exchange' } })).id;
  const sem = (x) => db.prepare('SELECT semester FROM courses WHERE id = ?').get(x).semester;
  const terms = async (v) => (await call('PATCH', '/api/study/program', { body: { terms: v } })).program;
  const before = (await call('GET', '/api/study/roadmap')).plannerSemesters;
  const old = (await call('GET', '/api/study/program')).program.terms;
  const p = await terms('ws-ss');
  assert.ok(Object.values(p.plannerSemesters).every((l) => /^(WS|SS) /.test(l)), JSON.stringify(p.plannerSemesters));
  assert.equal(sem(id), 'WS 25/26');
  assert.equal(sem(odd), 'Exchange');
  assert.deepEqual((await terms(old)).plannerSemesters, before);
  assert.equal(sem(id), 'Fall 25');
  db.prepare('DELETE FROM courses WHERE id IN (?, ?)').run(id, odd);
});
await t('bad files are rejected', async () => {
  for (const file of [null, { format: 'other', program: 'x' }, { courses: [] }]) {
    assert.equal((await call('POST', '/api/study/setup', { body: { level: 'plan', file } })).__code, 400, JSON.stringify(file));
  }
  assert.equal((await call('POST', '/api/study/setup', { body: { level: 'nope' } })).__code, 400);
});
await t('the degree list: templates with school, start and course count', async () => {
  const r = await call('GET', '/api/study/program');
  const fhnw = r.templates.find((x) => x.id === 'fhnw-uiw-hs25');
  assert.ok(fhnw, 'FHNW template listed');
  assert.equal(fhnw.school, 'FHNW · Hochschule für Life Sciences');
  assert.equal(fhnw.start, 'HS 2025');
  assert.ok(fhnw.courses > 10);
});
await t('JSON templates in the folder are loaded; bad ones are skipped', async () => {
  const fs = await import('node:fs');
  const os = await import('node:os');
  const { loadTemplateFiles } = await imp('data/templates/index.js');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dd-tpl-'));
  const good = {
    title: 'Test · BSc Chemistry (start HS 2026)',
    program: 'BSc Chemistry',
    school: 'Test School',
    start: 'HS 2026',
    calendarHint: 'Timetable portal → Export → ICS',
    ectsRequired: 180,
    groups: [{ name: 'Basics', required: 30 }],
    courses: [{ name: 'Chemie I', group: 'Basics', sem: 1, ects: 6 }, { name: 'Physik I', group: 'Basics', sem: 1 }],
  };
  fs.writeFileSync(path.join(dir, 'test-bsc-chemistry.json'), JSON.stringify(good));
  fs.writeFileSync(path.join(dir, 'Bad Name.json'), JSON.stringify(good));
  fs.writeFileSync(path.join(dir, 'broken.json'), '{ nope');
  fs.writeFileSync(path.join(dir, 'no-program.json'), JSON.stringify({ courses: [] }));
  const warn = console.warn;
  console.warn = () => {};
  const got = loadTemplateFiles(dir);
  console.warn = warn;
  assert.deepEqual(Object.keys(got), ['test-bsc-chemistry']);
  const tpl = got['test-bsc-chemistry'];
  assert.equal(tpl.id, 'test-bsc-chemistry');
  assert.equal(tpl.school, 'Test School');
  assert.equal(tpl.calendarHint, 'Timetable portal → Export → ICS');
  assert.equal(tpl.courses.length, 2);
  assert.equal(tpl.courses[1].ects, 3); // default credits
});
await t('FHNW HLS: 10 degrees × 3 start years, all files valid', async () => {
  const { loadTemplateFiles } = await imp('data/templates/index.js');
  const warns = [];
  const warn = console.warn;
  console.warn = (m) => warns.push(m);
  const files = loadTemplateFiles();
  console.warn = warn;
  assert.deepEqual(warns, []);
  assert.equal(Object.keys(files).length, 29); // + fhnw-uiw-hs25.js = 30
  const r = await call('GET', '/api/study/program');
  const fhnw = r.templates.filter((x) => x.school === 'FHNW · Hochschule für Life Sciences');
  const degrees = new Map();
  for (const t of fhnw) degrees.set(t.degree, [...(degrees.get(t.degree) || []), t.startYear].sort());
  assert.equal(degrees.size, 10);
  for (const [d, years] of degrees) assert.deepEqual(years, [2024, 2025, 2026], d);
  // Existing installs keep their template: UT Umweltingenieurswesen 2025 is still fhnw-uiw-hs25.
  assert.equal(fhnw.find((t) => t.degree === 'fhnw-hls-ut-uiw' && t.startYear === 2025).id, 'fhnw-uiw-hs25');
  for (const [id, t] of Object.entries(files)) {
    const groups = new Set(t.groups.map((g) => g.name));
    for (const c of t.courses) {
      assert.ok(groups.has(c.group), `${id}: ${c.name} → unknown group ${c.group}`);
      for (const tag of c.tags || []) assert.ok(groups.has(tag), `${id}: ${c.name} → unknown tag ${tag}`);
    }
    assert.equal(t.calendarGuide, 'fhnw');
  }
});
await t('the start of studies sets the semesters and the planner', async () => {
  const r = await call('POST', '/api/study/setup', { body: { level: 'plan', template: 'fhnw-hls-bt-hs24', startYear: 2023 } });
  assert.equal(r.__code, 200);
  assert.equal(r.program.semesters[1], 'HS 23');
  assert.equal(r.program.semesters[6], 'FS 26');
  assert.equal(r.program.plannerSemesters[1], 'HS 23');
  // Grow the planner, then change the start: the count stays, the labels follow.
  await call('PUT', '/api/study/plan/semesters', { body: { count: 8 } });
  const again = await call('POST', '/api/study/setup', { body: { level: 'plan', template: 'fhnw-hls-bt-hs24', startYear: 2024 } });
  assert.equal(again.program.semesters[1], 'HS 24');
  assert.equal(Object.keys(again.program.plannerSemesters).length, 8);
  assert.equal(again.program.plannerSemesters[8], 'FS 28');
  assert.equal((await call('POST', '/api/study/setup', { body: { level: 'plan', template: 'fhnw-hls-bt-hs24', startYear: 1800 } })).__code, 400);
  // List-only fields aren't stored in the program.
  assert.equal(again.program.degree, undefined);
  assert.equal(again.program.calendarGuide, undefined);
});
await t('going back to "track" deletes nothing', async () => {
  const n = planCount();
  await call('POST', '/api/study/setup', { body: { level: 'track' } });
  assert.equal(planCount(), n);
  assert.equal((await call('GET', '/api/study/roadmap')).level, 'track');
});

console.log(`\n${passed} passed${process.exitCode ? ', some FAILED' : ''}`);
