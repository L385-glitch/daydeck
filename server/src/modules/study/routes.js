import { db, getCalendar, studyCalendarId, setting, setSetting } from '../../db.js';
import { userDay, madeAt } from '../../routes/helpers.js';
import { stopForTask } from '../quests/timer.js';
import { moveExamQuest } from '../quests/exams.js';
import { syncStudyTask, unlinkStudyTask, backfillStudyTasks, relinkStudyTasks } from '../../studysync.js';
import {
  initStudyProgram, currentProgram, applyTemplate, saveProgram, getProgram, blankProgram,
  getSetup, setSetup, exportProgram, programFromFile, withStart, SETUP_LEVELS,
} from './program.js';
import { parseTags, cleanTags, tagColumns, union } from './tags.js';
import { schemeOf, termKey, termForDate, termLabelForKey, cleanScheme, SCHEME_DEFAULTS, TERM_SYSTEMS, GRADING_SCALES } from './scheme.js';
import { listTemplates, getTemplate } from '../../data/templates/index.js';
import { tr } from '../../i18n.js';

/** The year a template's plan starts (from `start` "HS 2025" or its first semester label). */
function startYearOf(t) {
  const k = termKey(t.start || (t.semesters || {})[1] || '');
  return k < 99998 ? Math.floor(k / 2) : null;
}

// Settle the program / setup level once, before anything reads it.
initStudyProgram();

const COURSE_STATUSES = new Set(['active', 'passed', 'failed']);
/** A course row as the API returns it (tags parsed). */
function courseRow(id) {
  const r = db.prepare('SELECT * FROM courses WHERE id = ?').get(id);
  if (r) r.tags = parseTags(r.tags);
  return r;
}
// Credits of a course: a calendar course linked to a study-plan module has
// that module's credits (e.g. 6 for the Projektarbeit), else its own, else the
// program's default credits per course.
const effectiveEcts = () =>
  `COALESCE((SELECT p.ects FROM courses p WHERE p.id = c.roadmap_course_id), c.ects, ${Number(defaultCredits())})`;
const defaultCredits = () => schemeOf(currentProgram()).defaultCredits;
// A module worth twice the default credits (e.g. 6 for 3-credit modules)
// takes two planner slots.
const spanOf = (ects) => (ects === 2 * defaultCredits() ? 2 : 1);
const ITEM_KINDS = new Set(['task', 'deadline', 'exam']);
const COURSE_COLORS = [
  '#6366f1', '#0ea5e9', '#10b981', '#f59e0b', '#ef4444',
  '#a855f7', '#ec4899', '#84cc16', '#f97316', '#14b8a6',
];

const DAY_WORDS = new Set([
  'mo', 'di', 'mi', 'do', 'fr', 'sa', 'so',
  'montag', 'dienstag', 'mittwoch', 'donnerstag', 'freitag', 'samstag', 'sonntag',
  'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday',
]);

/** True if a parenthesized group is a session marker like "(HS)", "(Do: UT)", "(KW23/24)". */
function isMarkerGroup(inner) {
  const tokens = String(inner).split(/[^a-z0-9]+/i).filter(Boolean);
  if (!tokens.length) return false;
  return tokens.every((t) => {
    const low = t.toLowerCase();
    if (/^kw\d+$/.test(low)) return true;
    if (/^\d+$/.test(low)) return true;
    if (/^[a-z]{1,4}$/.test(low) && t === t.toUpperCase()) return true;
    return DAY_WORDS.has(low) || low === 'slot';
  });
}

/** Strip trailing session markers: "Einführung Informatik (HS) (Mi: MI, UT)" -> "Einführung Informatik". */
export function cleanCourseTitle(title) {
  const original = String(title).trim();
  let t = original;
  for (;;) {
    const m = t.match(/^(.*)\s*\(([^()]*)\)\s*$/);
    if (!m || !isMarkerGroup(m[2])) break;
    t = m[1].trim();
  }
  return t || original;
}

// Standalone roman-numeral tokens -> arabic, so "Analysis I" and "Analysis 1" match.
const ROMAN = { i: 1, ii: 2, iii: 3, iv: 4, v: 5, vi: 6, vii: 7, viii: 8, ix: 9, x: 10 };

/** Normalize a course name for matching: lowercase, punctuation->space, roman->arabic, collapse spaces. */
export function normalizeCourseName(name) {
  const s = String(name).toLowerCase().replace(/[^a-z0-9]+/g, ' ');
  return s
    .split(' ')
    .map((t) => (ROMAN[t] != null ? String(ROMAN[t]) : t))
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Containment similarity: |A∩B| / min(|A|,|B|). Handles the common case where the
 *  calendar title is a subset of the (longer) study-plan name, e.g. "Analysis 1"
 *  vs "Grundlagen Mathematik Analysis I". */
function nameSimilarity(a, b) {
  const ta = new Set(a.split(' ').filter(Boolean));
  const tb = new Set(b.split(' ').filter(Boolean));
  if (!ta.size || !tb.size) return 0;
  const inter = [...ta].filter((t) => tb.has(t)).length;
  return inter / Math.min(ta.size, tb.size);
}

/** Best study-plan (roadmap) course for a calendar title. Exact normalized match wins;
 *  otherwise the highest containment score. `unique` is false when two candidates tie,
 *  so ambiguous cases are left to the manual override. */
export function bestRoadmapMatch(name, roadmapCourses) {
  const norm = normalizeCourseName(name);
  const exact = roadmapCourses.find((c) => normalizeCourseName(c.name) === norm);
  if (exact) return { course: exact, score: 1, unique: true };
  let best = null;
  let ties = 0;
  for (const c of roadmapCourses) {
    const score = nameSimilarity(norm, normalizeCourseName(c.name));
    if (!best || score > best.score + 1e-9) {
      best = { course: c, score };
      ties = 1;
    } else if (Math.abs(score - best.score) <= 1e-9) {
      ties++;
    }
  }
  if (!best) return null;
  return { course: best.course, score: best.score, unique: ties === 1 };
}

// Link every unlinked calendar course to its best study-plan match (confident +
// unambiguous). Runs on startup (backfill for courses created before this feature)
// and after each sync. Returns the number of courses linked.
export function linkUnlinkedCourses() {
  const roadmapCourses = db
    .prepare("SELECT id, name, module_group, color FROM courses WHERE source = 'roadmap'")
    .all();
  if (!roadmapCourses.length) return 0;
  const unlinked = db
    .prepare("SELECT id, name FROM courses WHERE source = 'calendar' AND roadmap_course_id IS NULL")
    .all();
  const link = db.prepare('UPDATE courses SET roadmap_course_id = ? WHERE id = ?');
  let linked = 0;
  for (const c of unlinked) {
    const match = bestRoadmapMatch(c.name, roadmapCourses);
    if (match && match.score >= 0.66 && match.unique) {
      link.run(match.course.id, c.id);
      linked++;
    }
  }
  return linked;
}

/** Term label of a date in the program's term system (FHNW: Aug–Jan "HS yy", Feb–Jul "FS yy"). */
function semesterForDate(iso) {
  return termForDate(currentProgram(), iso);
}

/** Majority vote over a course's event dates; ties go to the earliest semester. */
function inferSemester(starts) {
  const counts = new Map();
  let first = null;
  for (const s of [...starts].sort()) {
    const label = semesterForDate(s);
    if (!first) first = label;
    counts.set(label, (counts.get(label) || 0) + 1);
  }
  let best = null;
  for (const [label, n] of counts) if (!best || n > best[1]) best = [label, n];
  return best ? best[0] : first || '';
}

/** Chronological sort key of a term label (see scheme.js termKey). */
const semesterKey = termKey;

/**
 * Courses imported before courses.calendar_id existed: find the calendar
 * they came from — the study calendar if it has events with that title, else
 * another calendar that does. Ones found nowhere stay NULL (never removed).
 * Runs once (setting courses_calendar_backfilled).
 */
export function backfillCourseCalendars() {
  if (setting('courses_calendar_backfilled')) return;
  const studyId = studyCalendarId();
  const byTitle = new Map(); // cleaned title (lower) -> Set(calendar ids)
  for (const r of db.prepare('SELECT DISTINCT calendar_id, title FROM events').all()) {
    const k = cleanCourseTitle(r.title).toLowerCase();
    if (!byTitle.has(k)) byTitle.set(k, new Set());
    byTitle.get(k).add(r.calendar_id);
  }
  const set = db.prepare('UPDATE courses SET calendar_id = ? WHERE id = ?');
  db.transaction(() => {
    for (const c of db.prepare("SELECT id, name FROM courses WHERE source = 'calendar' AND calendar_id IS NULL").all()) {
      const cals = byTitle.get(c.name.toLowerCase());
      if (!cals) continue;
      set.run(cals.has(studyId) ? studyId : [...cals][0], c.id);
    }
  })();
  setSetting('courses_calendar_backfilled', '1');
}

/**
 * Removes courses imported from a calendar other than the study calendar
 * (e.g. the wrong one was marked for Study once) — only if nothing was added
 * to them: still active, no grade, no tags/code/group/offer, semester not set
 * by hand, credits unchanged, and no tasks, study items, quests or planner
 * slots. Those are plain copies of calendar events; switching back re-imports
 * them. Courses with anything of yours stay. Returns how many went.
 */
export function removeStaleCourses(calId) {
  if (!calId) return 0;
  const r = db
    .prepare(
      `DELETE FROM courses
        WHERE source = 'calendar' AND calendar_id IS NOT NULL AND calendar_id != ?
          AND status = 'active' AND grade IS NULL AND semester_manual = 0
          AND tags = '[]' AND code = '' AND module_group = '' AND offer = '' AND ects = ?
          AND NOT EXISTS (SELECT 1 FROM tasks t WHERE t.course_id = courses.id)
          AND NOT EXISTS (SELECT 1 FROM study_items s WHERE s.course_id = courses.id)
          AND NOT EXISTS (SELECT 1 FROM quests q WHERE q.course_id = courses.id)
          AND NOT EXISTS (SELECT 1 FROM study_plan_slots p WHERE p.course_id = courses.id)`
    )
    .run(calId, defaultCredits());
  return r.changes;
}

/** Term label for today in the program's term system, e.g. "HS 26" or "FS 27". */
export function currentSemesterLabel() {
  return semesterForDate(userDay());
}

// ---- retries ------------------------------------------------------------------------
// Failing a course (FHNW: the exam can be retaken the following semester)
// puts a retry into the following semester: a copy of the course without a
// grade, linked by retry_of. The failed attempt stays where it was. One retry
// at most: a failed retry gets none.

/** The semester after `label` in the program's term system ("HS 25" → "FS 26"). */
export function nextSemesterLabel(label) {
  const k = semesterKey(label);
  return k < 99998 ? termLabelForKey(currentProgram().terms, k + 1) : '';
}

/** The retry of a failed first attempt (creates it if missing). semester: where it goes. */
export function ensureRetry(courseId, semester = null) {
  const c = db.prepare("SELECT * FROM courses WHERE id = ? AND source = 'calendar'").get(courseId);
  if (!c || c.status !== 'failed' || c.retry_of != null) return null;
  const existing = db.prepare('SELECT id FROM courses WHERE retry_of = ?').get(c.id);
  if (existing) return existing.id;
  const sem = semester || nextSemesterLabel(c.semester) || currentSemesterLabel();
  return Number(
    db
      .prepare(
        `INSERT INTO courses (name, code, semester, color, status, source, module_group, roadmap_course_id, semester_manual, qsq, tags, offer, ects, retry_of)
         VALUES (?, ?, ?, ?, 'active', 'calendar', ?, ?, 0, ?, ?, ?, ?, ?)`
      )
      .run(c.name, c.code, sem, c.color, c.module_group, c.roadmap_course_id, c.qsq, c.tags, c.offer, c.ects, c.id).lastInsertRowid
  );
}

// ---- planner rows + what it placed itself (used by the planner routes and retries) ----

/**
 * Another naming of the terms ("HS 25" → "WS 25/26"): every stored label goes
 * along — the semesters, the planner's rows and the courses — so they still
 * match. Labels that aren't a term ("Exchange") stay as they are.
 */
const saveWithTerms = db.transaction((next, before) => {
  if ((next.terms || SCHEME_DEFAULTS.terms) !== (before?.terms || SCHEME_DEFAULTS.terms)) {
    const relabel = (l) => (termKey(l) < 99998 ? termLabelForKey(next.terms, termKey(l)) : l);
    for (const k of ['semesters', 'plannerSemesters']) {
      if (next[k]) next = { ...next, [k]: Object.fromEntries(Object.entries(next[k]).map(([n, l]) => [n, relabel(l)])) };
    }
    const upd = db.prepare('UPDATE courses SET semester = ? WHERE semester = ?');
    const labels = db.prepare("SELECT DISTINCT semester FROM courses WHERE semester != ''").all().map((r) => r.semester);
    for (const l of labels) if (relabel(l) !== l) upd.run(relabel(l), l);
  }
  saveProgram(next);
});

/** Planner rows, { 1: "HS 25", … }: the program's planner semesters, else its semesters. */
const plannerLabels = () => {
  const p = currentProgram();
  if (Object.keys(p.plannerSemesters || {}).length) return p.plannerSemesters;
  return p.semesters || {};
};

// Courses placed by the planner itself are remembered, so one the user takes
// out of the grid stays out (the first time this runs, everything already in
// the grid counts as placed before).
const AUTOPLACED_KEY = 'study_plan_autoplaced';
const autoplaced = () => {
  try {
    const v = JSON.parse(setting(AUTOPLACED_KEY) || 'null');
    if (Array.isArray(v)) return new Set(v.map(Number));
  } catch {
    /* malformed → start over */
  }
  return new Set(db.prepare('SELECT course_id FROM study_plan_slots').all().map((r) => r.course_id));
};

/**
 * A retry moved to another semester: if its planner tile still sits in the old
 * semester's row, take it out, so the planner places it again in the new one.
 * A tile the user dragged elsewhere (or took out) is left alone.
 */
function releaseRetryTile(retryId, oldSemester) {
  const tile = db.prepare('SELECT semester FROM study_plan_slots WHERE course_id = ?').get(retryId);
  if (!tile || plannerLabels()[tile.semester] !== oldSemester) return;
  const remembered = autoplaced();
  remembered.delete(retryId);
  db.prepare('DELETE FROM study_plan_slots WHERE course_id = ?').run(retryId);
  setSetting(AUTOPLACED_KEY, JSON.stringify([...remembered]));
}

/** A course that no longer counts as failed loses its retry (and its planner tile), if nothing was done with it yet. */
export function dropUntouchedRetry(courseId) {
  return db
    .prepare(
      `DELETE FROM courses
        WHERE retry_of = ? AND status = 'active' AND grade IS NULL
          AND NOT EXISTS (SELECT 1 FROM tasks t WHERE t.course_id = courses.id)
          AND NOT EXISTS (SELECT 1 FROM study_items s WHERE s.course_id = courses.id)
          AND NOT EXISTS (SELECT 1 FROM quests q WHERE q.course_id = courses.id)`
    )
    .run(courseId).changes;
}

// ---- deleted courses ----------------------------------------------------------------
// Courses come from the timetable on every Study page load, so a deleted one
// has to be remembered (by name) or it would be back right away. Adding the
// course again by hand, or "Bring back" in Study settings, forgets that.
const DELETED_KEY = 'study_deleted_courses';
const deletedCourses = () => {
  try {
    const list = JSON.parse(setting(DELETED_KEY) || '[]');
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
};
const sameName = (a, b) => String(a).toLowerCase() === String(b).toLowerCase();
const isDeletedCourse = (name) => deletedCourses().some((x) => sameName(x, name));
const rememberDeleted = (name) => !isDeletedCourse(name) && setSetting(DELETED_KEY, JSON.stringify([...deletedCourses(), name]));
const forgetDeleted = (name) => isDeletedCourse(name) && setSetting(DELETED_KEY, JSON.stringify(deletedCourses().filter((x) => !sameName(x, name))));
/** The deleted ones that are in the study calendar, so they would be imported otherwise. */
function deletedInTimetable() {
  const calId = studyCalendarId();
  if (!calId) return [];
  const titles = new Set(db.prepare('SELECT DISTINCT title FROM events WHERE calendar_id = ?').all(calId).map((r) => cleanCourseTitle(r.title).toLowerCase()));
  return deletedCourses().filter((n) => titles.has(n.toLowerCase()));
}

/**
 * Auto-detect the courses of the current semester:
 * - A failed first attempt that has events in the current semester is being
 *   retaken: it gets its retry in the current semester (if it has none yet);
 *   the failed attempt stays in its own semester. A failed retry stays failed.
 * - An active course whose events are in the current semester gets its stored
 *   semester refreshed.
 * Old courses keep their status until the user marks them passed or failed.
 * Runs on startup and before every course list, so the switch happens on the
 * first page load after a semester begins. Returns the number of courses
 * changed.
 */
export function activateCurrentSemester() {
  const key = semesterKey(currentSemesterLabel());
  const current = currentSemesterLabel();
  const calId = studyCalendarId();
  // The semester keys each course actually has events in. A retake shows up as
  // new events in the new semester even though the course row (and its stored
  // semester) is from the old one.
  const eventSems = new Map();
  if (calId) {
    for (const r of db.prepare('SELECT title, start FROM events WHERE calendar_id = ?').all(calId)) {
      const name = cleanCourseTitle(r.title);
      const k = semesterKey(semesterForDate(String(r.start).slice(0, 10)));
      if (!eventSems.has(name)) eventSems.set(name, new Set());
      eventSems.get(name).add(k);
    }
  }
  const activate = db.prepare("UPDATE courses SET status = 'active', semester = ? WHERE id = ?");
  let n = 0;
  // semester_manual = 1 → the user set this by hand, so don't touch it.
  // Per name, the newest attempt only: a retry's events belong to the retry.
  const rows = db.prepare("SELECT id, name, semester, status, retry_of FROM courses WHERE source = 'calendar' AND semester_manual = 0").all();
  const retried = new Set(rows.filter((r) => r.retry_of != null).map((r) => r.retry_of));
  for (const r of rows) {
    if (retried.has(r.id)) continue;
    const hasCurrent = (eventSems.get(r.name) || new Set()).has(key);
    const storedIsCurrent = semesterKey(r.semester) === key;
    if (r.status === 'failed') {
      // only a course failed in an earlier semester: one failed this semester still has this semester's events
      if (hasCurrent && !storedIsCurrent && semesterKey(r.semester) < key && r.retry_of == null && !isDeletedCourse(r.name) && !db.prepare('SELECT 1 FROM courses WHERE retry_of = ?').get(r.id)) {
        ensureRetry(r.id, current);
        n++;
      }
    } else if (r.status !== 'passed' && hasCurrent && !storedIsCurrent) {
      activate.run(current, r.id);
      if (r.retry_of != null) releaseRetryTile(r.id, r.semester);
      n++;
    }
  }
  return n;
}

export default async function (app) {
  // Overview numbers for the header + charts
  app.get('/api/study/summary', () => {
    const today = userDay();
    const inWeek = userDay(new Date(Date.now() + 7 * 86400000));
    const open = db.prepare("SELECT COUNT(*) AS n FROM tasks WHERE source = 'study' AND done = 0").get().n;
    const soon = db
      .prepare("SELECT COUNT(*) AS n FROM tasks WHERE source = 'study' AND done = 0 AND due IS NOT NULL AND substr(due, 1, 10) >= ? AND substr(due, 1, 10) <= ?")
      .get(today, inWeek).n;
    const total = db.prepare("SELECT COUNT(*) AS n FROM courses WHERE source = 'calendar'").get().n;
    // An active course of a semester that's over isn't being taken any more:
    // it's waiting for its grade ('ungraded'), which settles it as passed or failed.
    const currentKey = semesterKey(currentSemesterLabel());
    const buckets = { active: 0, ungraded: 0, passed: 0, failed: 0 };
    const semMap = new Map();
    for (const r of db
      .prepare(
        `SELECT status, semester, COUNT(*) AS n, SUM(CASE WHEN status = 'passed' THEN ${effectiveEcts()} ELSE 0 END) AS ects
         FROM courses c WHERE source = 'calendar' GROUP BY status, semester`
      )
      .all()) {
      const key = semesterKey(r.semester);
      const status = r.status === 'active' && key < currentKey ? 'ungraded' : r.status;
      if (status in buckets) buckets[status] += r.n;
      if (!semMap.has(key)) semMap.set(key, { key, semester: r.semester || '', active: 0, ungraded: 0, passed: 0, failed: 0, total: 0, ects: 0 });
      const s = semMap.get(key);
      if (status in s) s[status] += r.n;
      s.total += r.n;
      s.ects += r.ects || 0;
    }
    // Every semester from the start of studies (set up in Study) to now shows,
    // even without courses: university calendars often keep only the latest
    // semesters, so earlier ones have to be added by hand.
    const first = semesterKey((currentProgram().semesters || {})[1] || '');
    if (first < 99998) {
      for (let k = Math.max(first, currentKey - 40); k <= currentKey; k++) {
        if (!semMap.has(k)) semMap.set(k, { key: k, semester: termLabelForKey(currentProgram().terms, k), active: 0, ungraded: 0, passed: 0, failed: 0, total: 0, ects: 0 });
      }
    }
    const bySemester = [...semMap.values()].sort((a, b) => a.key - b.key);
    for (const s of bySemester) s.past = s.key < currentKey;
    const done = buckets.passed + buckets.failed;
    // ECTS: the credits of every passed module. A study-plan module counts as
    // passed if it — or a calendar course linked to it — is passed; passed
    // calendar courses not linked to a module count with their own credits.
    const planPassed = db
      .prepare(
        `SELECT COALESCE(SUM(ects), 0) AS n FROM courses
         WHERE source = 'roadmap' AND (
           status = 'passed'
           OR EXISTS (SELECT 1 FROM courses l WHERE l.roadmap_course_id = courses.id AND l.status = 'passed')
         )`
      )
      .get().n;
    const unlinkedPassed = db
      .prepare("SELECT COALESCE(SUM(ects), 0) AS n FROM courses WHERE source = 'calendar' AND status = 'passed' AND roadmap_course_id IS NULL")
      .get().n;
    // Grade average: ECTS-weighted over passed courses with a grade. A module
    // graded both on the study plan and on its linked calendar course counts once.
    const graded = db
      .prepare(
        `SELECT c.grade AS grade, ${effectiveEcts()} AS ects FROM courses c
         WHERE c.grade IS NOT NULL AND c.status = 'passed'
           AND NOT (c.source = 'roadmap' AND EXISTS (
             SELECT 1 FROM courses l WHERE l.roadmap_course_id = c.id AND l.grade IS NOT NULL AND l.status = 'passed'))`
      )
      .all();
    const credits = graded.reduce((s, g) => s + g.ects, 0);
    const gradeAvg = credits ? Math.round((graded.reduce((s, g) => s + g.grade * g.ects, 0) / credits) * 100) / 100 : null;
    return {
      total,
      ...buckets,
      passRate: done ? Math.round((buckets.passed / done) * 100) : null,
      ects: planPassed + unlinkedPassed,
      gradeAvg,
      gradedCount: graded.length,
      open,
      dueThisWeek: soon,
      courses: buckets.active,
      currentSemester: currentSemesterLabel(),
      bySemester,
    };
  });

  // Courses follow the calendar marked for Study: imports its new courses,
  // claims same-named ones, and removes courses imported from a calendar that
  // isn't the study calendar any more — but only untouched ones (see
  // removeStaleCourses). Runs on every Study page load.
  app.post('/api/study/courses/sync', () => {
    backfillCourseCalendars();
    const calId = studyCalendarId();
    if (!calId) return { added: 0, removed: 0, total: 0, calendar: null };
    const cal = getCalendar(calId);
    const titles = db
      .prepare('SELECT DISTINCT title FROM events WHERE calendar_id = ?')
      .all(calId)
      .map((r) => r.title);
    const existing = new Set(
      db.prepare("SELECT name FROM courses WHERE source = 'calendar'").all().map((r) => r.name.toLowerCase())
    );
    const deleted = new Set(deletedCourses().map((n) => n.toLowerCase()));
    const usedColors = new Set(db.prepare("SELECT color FROM courses WHERE source = 'calendar'").all().map((r) => r.color));
    const ins = db.prepare("INSERT INTO courses (name, semester, color, status, source, ects, calendar_id) VALUES (?, ?, ?, ?, 'calendar', ?, ?)");
    // A course of the same name imported from another calendar now belongs to this one.
    const claim = db.prepare("UPDATE courses SET calendar_id = ? WHERE source = 'calendar' AND calendar_id IS NOT NULL AND calendar_id != ? AND lower(name) = lower(?)");
    let added = 0;
    for (const raw of titles) {
      const name = cleanCourseTitle(raw);
      if (existing.has(name.toLowerCase())) {
        claim.run(calId, calId, name);
        continue;
      }
      if (deleted.has(name.toLowerCase())) continue;
      const starts = db
        .prepare('SELECT start FROM events WHERE calendar_id = ? AND title = ?')
        .all(calId, raw)
        .map((r) => r.start);
      const color = COURSE_COLORS.find((c) => !usedColors.has(c)) || COURSE_COLORS[added % COURSE_COLORS.length];
      ins.run(name, inferSemester(starts), color, 'active', defaultCredits(), calId);
      usedColors.add(color);
      existing.add(name.toLowerCase());
      added++;
    }
    const removed = removeStaleCourses(calId);
    // Link the new courses (and any previously unlinked ones) to their study-plan match.
    const linked = linkUnlinkedCourses();
    return { added, removed, linked, total: titles.length, calendar: cal.name };
  });

  app.get('/api/study/courses', () => {
    // Idempotent: (re)activates the current semester's courses, so the switch
    // happens on the first page load after a semester begins.
    activateCurrentSemester();
    const rows = db.prepare('SELECT * FROM courses ORDER BY id ASC').all();
    for (const r of rows) r.tags = parseTags(r.tags);
    const byId = new Map(rows.map((r) => [r.id, r]));
    // A calendar course inherits its module group + color + offer from the
    // linked plan course unless set on it directly (manual wins), and gets the
    // plan course's tags in addition to its own.
    for (const r of rows) {
      const linked = r.roadmap_course_id ? byId.get(r.roadmap_course_id) : null;
      if (linked) {
        if (!r.module_group) {
          r.module_group = linked.module_group;
          r.color = linked.color;
        }
        if (!r.qsq) r.qsq = linked.qsq;
        r.tags = union(r.tags, linked.tags);
        if (!r.offer) r.offer = linked.offer;
      }
    }
    return rows;
  });

  // Module groups + semester labels of the study plan (for the "All Courses" view)
  app.get('/api/study/roadmap', () => {
    const p = currentProgram();
    return {
      program: p.program,
      ectsRequired: p.ectsRequired,
      semesters: p.semesters,
      plannerSemesters: plannerLabels(), // the planner's rows (falls back to the plan's semesters)
      groups: p.groups,
      scheme: schemeOf(p),
      level: getSetup(), // null = not set up yet (Study shows the setup chooser)
    };
  });

  // ---- setup levels ----------------------------------------------------------------
  // { level: 'track' }                      just track courses (no plan, no planner)
  // { level: 'degree', program, ectsRequired, semesters, startYear, startTerm }
  //                                          program info + planner with free slots
  // { level: 'plan', template } | { level: 'plan', file }
  //                                          a full plan from a template or a program file
  // Plus optional scheme fields (terms, grading, creditUnit, defaultCredits).
  // Switching levels never deletes anything: plan courses, grades and planner
  // placements stay in the DB (a lower level just doesn't show them).
  app.post('/api/study/setup', (req, reply) => {
    const body = req.body || {};
    const level = String(body.level || '');
    if (!SETUP_LEVELS.includes(level)) return reply.code(400).send({ error: 'level must be track, degree or plan' });
    const { fields, error } = cleanScheme(body);
    if (error) return reply.code(400).send({ error });
    if (level === 'track') {
      saveWithTerms({ ...(getProgram() || blankProgram()), ...fields }, getProgram());
    } else if (level === 'degree') {
      const name = String(body.program || '').trim().slice(0, 120);
      if (!name) return reply.code(400).send({ error: 'Enter the name of your program' });
      const total = Number(body.ectsRequired);
      if (!Number.isFinite(total) || total <= 0 || total > 1000) return reply.code(400).send({ error: 'Total credits must be between 0 and 1000' });
      const count = Number(body.semesters);
      if (!Number.isInteger(count) || count < 1 || count > 20) return reply.code(400).send({ error: 'Semesters must be between 1 and 20' });
      const year = Number(body.startYear);
      if (!Number.isInteger(year) || year < 1990 || year > 2100) return reply.code(400).send({ error: 'Enter the year you started' });
      const base = { ...(getProgram() || blankProgram()), ...fields };
      const first = year * 2 + (body.startTerm === 'spring' ? 0 : 1);
      const labels = Object.fromEntries(Array.from({ length: count }, (_, i) => [i + 1, termLabelForKey(base.terms, first + i)]));
      saveWithTerms({ ...base, program: name, ectsRequired: total, semesters: labels, plannerSemesters: labels }, getProgram());
    } else {
      let tpl = null;
      if (body.file) {
        const r = programFromFile(body.file);
        if (r.error) return reply.code(400).send({ error: r.error });
        tpl = r.template;
      } else {
        tpl = getTemplate(String(body.template || ''));
        if (!tpl) return reply.code(400).send({ error: 'Pick a template or a program file' });
      }
      // Start of studies: the semesters (and the planner) begin there.
      if (body.startYear !== undefined && body.startYear !== null && body.startYear !== '') {
        const year = Number(body.startYear);
        if (!Number.isInteger(year) || year < 1990 || year > 2100) return reply.code(400).send({ error: 'Enter the year you started' });
        tpl = withStart(tpl, year, body.startTerm === 'spring' ? 'spring' : 'autumn');
      }
      const before = getProgram();
      applyTemplate(tpl);
      saveWithTerms({ ...currentProgram(), ...fields }, before);
    }
    setSetup(level);
    return { ok: true, level, program: currentProgram(), scheme: schemeOf(currentProgram()) };
  });

  // The current program + its plan courses as a JSON file to share.
  app.get('/api/study/program/export', (req, reply) => {
    const file = exportProgram();
    const slug = (file.program || 'study-program').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'study-program';
    reply.header('Content-Disposition', `attachment; filename="${slug}.daydeck.json"`);
    return file;
  });

  // The stored program + the templates it can be (re)built from + the term
  // systems and grading scales to choose from.
  app.get('/api/study/program', () => ({
    program: currentProgram(),
    scheme: schemeOf(currentProgram()),
    deletedCourses: deletedInTimetable(),
    termSystems: Object.values(TERM_SYSTEMS).map(({ id, name }) => ({ id, name: tr(name) })),
    gradingScales: Object.values(GRADING_SCALES).map((g) => ({ ...g, name: tr(g.name) })),
    templates: listTemplates().map((t) => ({
      id: t.id,
      title: t.title,
      program: t.program,
      school: t.school || '',
      degree: t.degree || t.id,
      start: t.start || '',
      startYear: startYearOf(t),
      startTerm: termKey(t.start || (t.semesters || {})[1] || '') % 2 === 0 ? 'spring' : 'autumn',
      calendarHint: t.calendarHint || '',
      calendarGuide: t.calendarGuide || '',
      ectsRequired: t.ectsRequired || null,
      creditUnit: t.creditUnit || 'ECTS',
      courses: t.courses.length,
    })),
    level: getSetup(),
  }));

  // Edit the program: { program, ectsRequired, terms, grading, creditUnit, defaultCredits }.
  app.patch('/api/study/program', (req, reply) => {
    const body = req.body || {};
    const { fields, error } = cleanScheme(body);
    if (error) return reply.code(400).send({ error });
    if (body.program !== undefined) {
      const name = String(body.program).trim().slice(0, 120);
      if (!name) return reply.code(400).send({ error: 'The program name cannot be empty' });
      fields.program = name;
    }
    if (body.ectsRequired !== undefined) {
      const n = Number(body.ectsRequired);
      if (!Number.isFinite(n) || n <= 0 || n > 1000) return reply.code(400).send({ error: 'Total credits must be between 0 and 1000' });
      fields.ectsRequired = n;
    }
    saveWithTerms({ ...currentProgram(), ...fields }, currentProgram());
    return { program: currentProgram(), scheme: schemeOf(currentProgram()) };
  });

  // { template } — re-apply a template: adds its missing courses, syncs colors,
  // offers and credits of the plan courses, replaces the program info. Courses,
  // grades and planner placements the user has are kept.
  app.post('/api/study/program/apply-template', (req, reply) => {
    const tpl = getTemplate(String(req.body?.template || currentProgram().template || ''));
    if (!tpl) return reply.code(400).send({ error: 'Unknown template' });
    return { ok: true, ...applyTemplate(tpl), program: currentProgram() };
  });

  // ---- Study planner: N semesters x M slots, independent of the schedule ----
  // Planner rows: see plannerLabels (6 if the program has none).
  // The count is changed with the planner's arrows (PUT /api/study/plan/semesters).
  const PLAN_MAX_SEMS = 20;
  const DEFAULT_PLAN_SEMS = 6;
  const planSems = () => Object.keys(plannerLabels()).length || DEFAULT_PLAN_SEMS;
  // Slots (courses) per semester row, changed with the arrows next to it. Its own
  // setting, not part of the program: re-applying or changing the plan keeps it.
  const PLAN_DEFAULT_SLOTS = 10;
  const PLAN_MAX_SLOTS = 12;
  const PLAN_SLOTS_KEY = 'study_plan_slots_per_semester';
  const planSlots = () => {
    const n = Number(setting(PLAN_SLOTS_KEY));
    return Number.isInteger(n) && n >= 1 && n <= PLAN_MAX_SLOTS ? n : PLAN_DEFAULT_SLOTS;
  };

  // { count } — how many courses fit in a semester (1–12). Slots can only be
  // removed while they're empty in every semester, so no placement is dropped.
  app.put('/api/study/plan/slots', (req, reply) => {
    const count = Number(req.body?.count);
    if (!Number.isInteger(count) || count < 1 || count > PLAN_MAX_SLOTS) {
      return reply.code(400).send({ error: `Courses per semester must be between 1 and ${PLAN_MAX_SLOTS}` });
    }
    const full = db.prepare('SELECT semester FROM study_plan_slots WHERE slot + span - 1 > ? ORDER BY semester LIMIT 1').get(count);
    if (full) {
      return reply.code(409).send({ error: `Semester ${full.semester} has a module further right. Move it out first.` });
    }
    setSetting(PLAN_SLOTS_KEY, String(count));
    return { slotsPerSemester: count };
  });

  // { count } — how many semesters the planner shows (1–20). New rows continue
  // the term labels (HS 28, FS 29, …); a row can only be removed while it's
  // empty, so no placement is ever dropped. Returns { plannerSemesters }.
  app.put('/api/study/plan/semesters', (req, reply) => {
    const count = Number(req.body?.count);
    if (!Number.isInteger(count) || count < 1 || count > PLAN_MAX_SEMS) {
      return reply.code(400).send({ error: `Semesters must be between 1 and ${PLAN_MAX_SEMS}` });
    }
    const p = currentProgram();
    const old = plannerLabels();
    const filled = db.prepare('SELECT MAX(semester) AS n FROM study_plan_slots').get().n || 0;
    if (count < filled) {
      return reply.code(409).send({ error: `Semester ${filled} still has modules. Move them out first.` });
    }
    const labels = {};
    let prevKey = null;
    for (let n = 1; n <= count; n++) {
      if (old[n]) {
        labels[n] = old[n];
        prevKey = termKey(old[n]);
        if (prevKey >= 99998) prevKey = null; // own label we can't continue from
        continue;
      }
      // Continue after the previous row; with no label to go on, start at the current term.
      const key = prevKey != null ? prevKey + 1 : termKey(currentSemesterLabel());
      labels[n] = prevKey != null || n === 1 ? termLabelForKey(p.terms, key) : '';
      prevKey = labels[n] ? key : null;
    }
    saveProgram({ ...p, plannerSemesters: labels });
    return { plannerSemesters: labels };
  });

  app.get('/api/study/plan', () => {
    // Prefill the grid from what is known (each course once, first empty slot of
    // its semester row; persisted, so later manual moves survive):
    //  1. passed plan modules: in the semester they were passed in (the linked
    //     calendar course's semester, else their own, else the recommended one);
    //  2. "My Courses" (the calendar/timetable courses, active or passed) in the
    //     semester they belong to, through their linked plan module. Without a
    //     plan (setup "degree"), the calendar courses themselves;
    //  3. a retried course in both semesters: the plan module stands for the
    //     failed attempt, the retry (its calendar course) gets its own tile.
    // So past and current semesters fill themselves; only future ones are planned
    // by hand. Courses whose semester isn't a planner row stay in the pool.
    const labelToSem = Object.fromEntries(
      Object.entries(plannerLabels()).map(([n, l]) => [l, Number(n)])
    );
    const placedIds = new Set(db.prepare('SELECT course_id FROM study_plan_slots').all().map((r) => r.course_id));
    const remembered = autoplaced();
    const occupied = new Set(
      db
        .prepare('SELECT semester, slot, span FROM study_plan_slots')
        .all()
        .flatMap((r) => Array.from({ length: r.span }, (_, i) => `${r.semester}:${r.slot + i}`))
    );
    const byName = (a, b) => a.name.localeCompare(b.name, 'de');
    // Retries whose two attempts are both planner rows (with a plan: linked to the same module).
    const retries = db
      .prepare(
        `SELECT r.id, r.semester, o.semester AS first_semester, p.id AS plan_id, p.ects
         FROM courses r JOIN courses o ON o.id = r.retry_of
         JOIN courses p ON p.id = r.roadmap_course_id AND p.id = o.roadmap_course_id
         WHERE p.source = 'roadmap' ORDER BY r.id`
      )
      .all()
      .map((r) => ({ id: r.id, planId: r.plan_id, ects: r.ects, sem: labelToSem[r.semester], firstSem: labelToSem[r.first_semester] }))
      .filter((r) => r.sem && r.firstSem && r.sem !== r.firstSem);
    const firstSemOf = new Map(retries.map((r) => [r.planId, r.firstSem]));
    const passed = db
      .prepare(
        `SELECT c.id, c.name, c.roadmap_sem, c.ects,
           COALESCE(
             NULLIF((SELECT l.semester FROM courses l
                     WHERE l.roadmap_course_id = c.id AND l.status = 'passed' AND l.semester <> ''
                     LIMIT 1), ''),
             NULLIF(c.semester, '')
           ) AS passed_sem
         FROM courses c
         WHERE c.source = 'roadmap' AND (
           c.status = 'passed'
           OR EXISTS (SELECT 1 FROM courses l WHERE l.roadmap_course_id = c.id AND l.status = 'passed')
         )`
      )
      .all()
      .sort(byName)
      .map((c) => ({ id: c.id, ects: c.ects, sem: firstSemOf.get(c.id) || labelToSem[String(c.passed_sem || '').trim()] || c.roadmap_sem || null }));
    const hasPlan = !!db.prepare("SELECT 1 AS x FROM courses WHERE source = 'roadmap' LIMIT 1").get();
    // Failed courses are left out, unless they are being (or were) retried.
    const isTaken = (t) =>
      `(${t}.status IN ('active', 'passed') OR (${t}.status = 'failed' AND (${t}.retry_of IS NOT NULL OR EXISTS (SELECT 1 FROM courses r WHERE r.retry_of = ${t}.id))))`;
    const taken = (
      hasPlan
        ? db
            .prepare(
              `SELECT p.id, p.name, p.ects, l.semester FROM courses l JOIN courses p ON p.id = l.roadmap_course_id
               WHERE l.source = 'calendar' AND p.source = 'roadmap' AND ${isTaken('l')} AND l.semester <> ''`
            )
            .all()
        : db
            .prepare(
              `SELECT c.id, c.name, c.ects, c.semester FROM courses c WHERE c.source = 'calendar' AND ${isTaken('c')} AND c.semester <> ''`
            )
            .all()
    )
      .sort(byName)
      .map((c) => ({ id: c.id, ects: c.ects, sem: firstSemOf.get(c.id) || labelToSem[String(c.semester).trim()] || null }));
    const ins = db.prepare('INSERT INTO study_plan_slots (semester, slot, course_id, span) VALUES (?, ?, ?, ?)');
    let changed = false;
    // First free slot of a row (6-ECTS modules need two adjacent ones), or null.
    const freeSlot = (sem, span) => {
      for (let slot = 1; slot + span - 1 <= planSlots(); slot++) {
        if (Array.from({ length: span }, (_, i) => !occupied.has(`${sem}:${slot + i}`)).every(Boolean)) return slot;
      }
      return null;
    };
    const place = (id, sem, span) => {
      const slot = freeSlot(sem, span);
      if (slot == null) return false;
      ins.run(sem, slot, id, span);
      for (let i = 0; i < span; i++) occupied.add(`${sem}:${slot + i}`);
      placedIds.add(id);
      remembered.add(id);
      return (changed = true);
    };
    for (const c of [...passed, ...taken]) {
      if (placedIds.has(c.id) || remembered.has(c.id)) continue;
      if (!c.sem || c.sem < 1 || c.sem > planSems()) continue;
      place(c.id, c.sem, spanOf(c.ects));
    }
    for (const r of retries) {
      if (placedIds.has(r.id) || remembered.has(r.id)) continue;
      const tile = db.prepare('SELECT semester, slot, span FROM study_plan_slots WHERE course_id = ?').get(r.planId);
      if (tile?.semester !== r.sem) {
        place(r.id, r.sem, spanOf(r.ects));
        continue;
      }
      // The module already sits in the retry's semester: that tile becomes the
      // retry, and the module moves to the semester of the failed attempt.
      if (freeSlot(r.firstSem, tile.span) == null) continue;
      db.prepare('UPDATE study_plan_slots SET course_id = ? WHERE semester = ? AND slot = ?').run(r.id, tile.semester, tile.slot);
      placedIds.add(r.id);
      remembered.add(r.id);
      place(r.planId, r.firstSem, tile.span);
    }
    if (changed || setting(AUTOPLACED_KEY) == null) setSetting(AUTOPLACED_KEY, JSON.stringify([...remembered]));
    return {
      slotsPerSemester: planSlots(),
      slots: db
        .prepare('SELECT semester, slot, course_id, span FROM study_plan_slots ORDER BY semester, slot')
        .all(),
    };
  });

  // Replace the whole grid in one transaction. Invalid entries (out-of-range
  // semester/slot, unknown course) are dropped; a course may occupy at most one
  // slot (first occurrence wins), matching the client's uniqueness rule.
  app.put('/api/study/plan', (req, reply) => {
    const body = Array.isArray(req.body?.slots) ? req.body.slots : null;
    if (!body) return reply.code(400).send({ error: 'slots array is required' });
    const courseById = new Map(db.prepare(`SELECT c.id, ${effectiveEcts()} AS ects FROM courses c`).all().map((r) => [r.id, r]));
    const rows = [];
    const seen = new Set();
    const maxSlot = planSlots();
    const occupied = new Set(); // "sem:slot" — entries overlapping an earlier one are dropped
    for (const s of body) {
      const sem = Number(s?.semester);
      const slot = Number(s?.slot);
      const cid = Number(s?.course_id);
      if (!Number.isInteger(sem) || sem < 1 || sem > planSems()) continue;
      if (!Number.isInteger(slot) || slot < 1 || slot > maxSlot) continue;
      const course = courseById.get(cid);
      if (!course || seen.has(cid)) continue;
      // span is derived from the course (6 ECTS -> 2 slots), not trusted from the client
      const span = spanOf(course.ects);
      if (slot + span - 1 > maxSlot) continue;
      const keys = Array.from({ length: span }, (_, i) => `${sem}:${slot + i}`);
      if (keys.some((k) => occupied.has(k))) continue;
      keys.forEach((k) => occupied.add(k));
      seen.add(cid);
      rows.push([sem, slot, cid, span]);
    }
    const tx = db.transaction(() => {
      db.prepare('DELETE FROM study_plan_slots').run();
      const ins = db.prepare('INSERT INTO study_plan_slots (semester, slot, course_id, span) VALUES (?, ?, ?, ?)');
      for (const r of rows) ins.run(...r);
    });
    tx();
    return { ok: true, count: rows.length };
  });

  app.post('/api/study/courses', (req, reply) => {
    const name = String(req.body?.name ?? '').trim();
    if (!name) return reply.code(400).send({ error: 'name is required' });
    if (req.body?.source !== 'roadmap') forgetDeleted(name);
    const r = db
      .prepare(
        'INSERT INTO courses (name, code, semester, color, status, source, module_group, roadmap_sem, ects) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
      )
      .run(
        name,
        String(req.body?.code ?? '').trim(),
        String(req.body?.semester ?? '').trim(),
        /^#[0-9a-fA-F]{6}$/.test(String(req.body?.color ?? '')) ? req.body.color : '#6366f1',
        COURSE_STATUSES.has(req.body?.status) ? req.body.status : 'active',
        req.body?.source === 'roadmap' ? 'roadmap' : 'calendar',
        String(req.body?.module_group ?? '').trim(),
        Number.isInteger(req.body?.roadmap_sem) ? req.body.roadmap_sem : null,
        Number(req.body?.ects) > 0 ? Number(req.body.ects) : defaultCredits()
      );
    return courseRow(r.lastInsertRowid);
  });

  // Add a study-plan (catalog) course to the schedule for a semester. Creates a
  // calendar course entry linked to it so it shows up in "My Courses" under that
  // semester. Reuses an entry parked in "No semester" (removed earlier) instead of
  // duplicating, and is idempotent when the course is already in that semester.
  app.post('/api/study/schedule', (req, reply) => {
    const courseId = req.body?.course_id ? Number(req.body.course_id) : null;
    const semester = String(req.body?.semester ?? '').trim();
    if (!courseId || !semester) return reply.code(400).send({ error: 'course_id and semester are required' });
    const plan = db.prepare("SELECT * FROM courses WHERE id = ? AND source = 'roadmap'").get(courseId);
    if (!plan) return reply.code(404).send({ error: 'not found' });
    forgetDeleted(plan.name);
    const inSem = db
      .prepare("SELECT * FROM courses WHERE source = 'calendar' AND semester = ? AND (roadmap_course_id = ? OR name = ?)")
      .get(semester, courseId, plan.name);
    if (inSem) return courseRow(inSem.id);
    const parked = db
      .prepare(
        "SELECT * FROM courses WHERE source = 'calendar' AND (semester IS NULL OR semester = '') AND (roadmap_course_id = ? OR name = ?)"
      )
      .get(courseId, plan.name);
    if (parked) {
      const tc = tagColumns(union(parseTags(parked.tags), parseTags(plan.tags)));
      db.prepare('UPDATE courses SET semester = ?, semester_manual = 1, qsq = ?, tags = ?, offer = ? WHERE id = ?')
        .run(semester, tc.qsq, tc.tags, parked.offer || plan.offer || '', parked.id);
      return courseRow(parked.id);
    }
    const r = db
      .prepare(
        "INSERT INTO courses (name, code, semester, color, status, source, module_group, roadmap_course_id, semester_manual, qsq, tags, offer) VALUES (?, ?, ?, ?, 'active', 'calendar', ?, ?, 1, ?, ?, ?)"
      )
      .run(plan.name, plan.code || '', semester, plan.color || '#64748b', plan.module_group || '', courseId, plan.qsq ? 1 : 0, plan.tags || '[]', plan.offer || '');
    return courseRow(r.lastInsertRowid);
  });

  app.patch('/api/study/courses/:id', (req, reply) => {
    const id = Number(req.params.id);
    const cur = db.prepare('SELECT * FROM courses WHERE id = ?').get(id);
    if (!cur) return reply.code(404).send({ error: 'not found' });
    const fields = {};
    const body = req.body || {};
    if ('name' in body) {
      const n = String(body.name || '').trim();
      if (!n) return reply.code(400).send({ error: 'name cannot be empty' });
      fields.name = n;
    }
    if ('code' in body) fields.code = String(body.code ?? '').trim();
    if ('semester' in body) {
      fields.semester = String(body.semester ?? '').trim();
      fields.semester_manual = 1; // user took over — stop auto-detecting this course
    }
    if ('color' in body && /^#[0-9a-fA-F]{6}$/.test(String(body.color ?? ''))) fields.color = body.color;
    if ('status' in body && COURSE_STATUSES.has(body.status)) fields.status = body.status;
    if ('module_group' in body) {
      fields.module_group = String(body.module_group ?? '').trim();
      // Clearing the group also unlinks the course so it stops inheriting one.
      if (!fields.module_group) fields.roadmap_course_id = null;
    }
    if ('tags' in body) Object.assign(fields, tagColumns(body.tags));
    if ('roadmap_sem' in body) fields.roadmap_sem = Number.isInteger(body.roadmap_sem) ? body.roadmap_sem : null;
    if ('roadmap_course_id' in body)
      fields.roadmap_course_id = body.roadmap_course_id ? Number(body.roadmap_course_id) : null;
    if ('grade' in body) {
      if (body.grade === null || body.grade === '') {
        fields.grade = null; // clear the grade
      } else {
        const g = Number(body.grade);
        const scale = schemeOf(currentProgram()).grading;
        if (Number.isNaN(g) || g < scale.min || g > scale.max)
          return reply.code(400).send({ error: `grade must be a number between ${scale.min} and ${scale.max}` });
        fields.grade = Math.round(g * 100) / 100;
      }
    }
    if (!Object.keys(fields).length) return reply.code(400).send({ error: 'nothing to update' });
    const set = Object.keys(fields).map((k) => `${k} = ?`).join(', ');
    db.prepare(`UPDATE courses SET ${set} WHERE id = ?`).run(...Object.values(fields), id);
    if (cur.retry_of != null && 'semester' in fields && fields.semester !== cur.semester) releaseRetryTile(id, cur.semester);
    // Failed → a retry in the following semester; no longer failed → the retry
    // goes again if it's untouched (a corrected grade).
    if (fields.status === 'failed' && cur.status !== 'failed') ensureRetry(id);
    else if (fields.status && fields.status !== 'failed' && cur.status === 'failed') dropUntouchedRetry(id);
    return courseRow(id);
  });

  // "Add a retry" on a failed first attempt without one (e.g. failed before
  // retries existed, or after "Not retrying"). → the retry course.
  app.post('/api/study/courses/:id/retry', (req, reply) => {
    const c = db.prepare("SELECT * FROM courses WHERE id = ? AND source = 'calendar'").get(Number(req.params.id));
    if (!c) return reply.code(404).send({ error: 'not found' });
    if (c.status !== 'failed') return reply.code(400).send({ error: 'Only a failed course can be retried' });
    if (c.retry_of != null) return reply.code(400).send({ error: 'This is already the retry' });
    forgetDeleted(c.name);
    const semester = req.body?.semester ? String(req.body.semester).trim() : null;
    return courseRow(ensureRetry(c.id, semester));
  });

  app.delete('/api/study/courses/:id', (req, reply) => {
    const c = db.prepare('SELECT * FROM courses WHERE id = ?').get(Number(req.params.id));
    if (!c) return reply.code(404).send({ error: 'not found' });
    db.transaction(() => {
      db.prepare('DELETE FROM courses WHERE id = ?').run(c.id);
      db.prepare('UPDATE courses SET retry_of = NULL WHERE retry_of = ?').run(c.id); // its retry is a course of its own then
      if (c.source === 'calendar') rememberDeleted(c.name);
    })();
    return { ok: true };
  });

  // Import a deleted course from the timetable again: { name }. The next Study load does it.
  app.post('/api/study/courses/bring-back', (req) => {
    forgetDeleted(String(req.body?.name ?? ''));
    return { deletedCourses: deletedInTimetable() };
  });

  // Study items are tasks with source 'study' — the same entries the Today
  // widget creates — so they show everywhere and go to the CalDAV calendar.
  const ITEM_COLS = 'id, course_id, title, kind, due, due_end, notes, done, caldav_href';
  const getItem = (id) => db.prepare(`SELECT ${ITEM_COLS} FROM tasks WHERE id = ? AND source = 'study'`).get(id);

  app.get('/api/study/items', (req) => {
    const courseId = req.query.course_id ? Number(req.query.course_id) : null;
    return db
      .prepare(
        `SELECT ${ITEM_COLS} FROM tasks WHERE source = 'study' ${courseId ? 'AND course_id = ?' : ''}
         ORDER BY (due IS NULL) ASC, due ASC, id ASC`
      )
      .all(...(courseId ? [courseId] : []));
  });

  const cleanDue = (v) => {
    const s = String(v || '').trim();
    return /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2})?$/.test(s) ? s : null;
  };
  const cleanTime = (v) => (/^\d{2}:\d{2}$/.test(String(v || '')) ? String(v) : null);

  app.post('/api/study/items', async (req, reply) => {
    const title = String(req.body?.title ?? '').trim();
    if (!title) return reply.code(400).send({ error: 'title is required' });
    const kind = ITEM_KINDS.has(req.body?.kind) ? req.body.kind : 'task';
    const courseId = req.body?.course_id ? Number(req.body.course_id) : null;
    const r = db
      .prepare("INSERT INTO tasks (title, kind, due, due_end, notes, course_id, source) VALUES (?, ?, ?, ?, ?, ?, 'study')")
      .run(title, kind, cleanDue(req.body?.due), cleanTime(req.body?.due_end), String(req.body?.notes ?? '').trim(), courseId);
    const calendar_error = await syncStudyTask(Number(r.lastInsertRowid));
    return { ...getItem(r.lastInsertRowid), calendar_error };
  });

  app.patch('/api/study/items/:id', async (req, reply) => {
    const id = Number(req.params.id);
    const cur = getItem(id);
    if (!cur) return reply.code(404).send({ error: 'not found' });
    const fields = {};
    const body = req.body || {};
    if ('title' in body) {
      const t = String(body.title || '').trim();
      if (!t) return reply.code(400).send({ error: 'title cannot be empty' });
      fields.title = t;
    }
    if ('kind' in body && ITEM_KINDS.has(body.kind)) fields.kind = body.kind;
    if ('due' in body) fields.due = cleanDue(body.due);
    if ('due_end' in body) fields.due_end = cleanTime(body.due_end);
    if ('notes' in body) fields.notes = String(body.notes ?? '').trim();
    if ('done' in body) {
      fields.done = body.done ? 1 : 0;
      fields.completed_at = body.done ? new Date(madeAt(req)).toISOString() : null;
      if (body.done) stopForTask(id, madeAt(req));
    }
    if ('course_id' in body) fields.course_id = body.course_id ? Number(body.course_id) : null;
    if (!Object.keys(fields).length) return reply.code(400).send({ error: 'nothing to update' });
    const set = Object.keys(fields).map((k) => `${k} = ?`).join(', ');
    db.prepare(`UPDATE tasks SET ${set} WHERE id = ?`).run(...Object.values(fields), id);
    if ('due' in fields) moveExamQuest(id, cur.due, fields.due);
    // Completing keeps the calendar event; other changes update it.
    const touchesEvent = ['title', 'kind', 'due', 'due_end', 'notes', 'course_id'].some((k) => k in fields);
    const calendar_error = touchesEvent ? await syncStudyTask(id) : null;
    return { ...getItem(id), calendar_error };
  });

  app.delete('/api/study/items/:id', async (req, reply) => {
    const id = Number(req.params.id);
    const cur = db.prepare("SELECT * FROM tasks WHERE id = ? AND source = 'study'").get(id);
    if (!cur) return reply.code(404).send({ error: 'not found' });
    await unlinkStudyTask(cur);
    db.prepare('DELETE FROM tasks WHERE id = ?').run(id);
    return { ok: true };
  });

  // Study entries whose calendar was removed and added again: find their events.
  try {
    relinkStudyTasks();
  } catch (e) {
    console.error('[study] finding calendar events failed:', e.message);
  }

  // One-time: course items used to live in their own table, invisible to the
  // Today widget, the task list and the calendar. Move them to study tasks.
  if (!setting('study_items_moved')) {
    try {
      const moved = db.transaction(() => {
        const rows = db.prepare('SELECT * FROM study_items').all();
        const ins = db.prepare(
          "INSERT INTO tasks (title, notes, due, kind, source, course_id, done, completed_at, created_at) VALUES (?, ?, ?, ?, 'study', ?, ?, ?, ?)"
        );
        for (const r of rows) {
          ins.run(r.title, r.notes || '', r.due || null, ITEM_KINDS.has(r.kind) ? r.kind : 'task', r.course_id, r.done ? 1 : 0, r.done ? r.created_at : null, r.created_at);
        }
        db.prepare('DELETE FROM study_items').run();
        return rows.length;
      })();
      setSetting('study_items_moved', '1');
      if (moved) {
        console.log(`[study] moved ${moved} course item(s) to study tasks`);
        // Put the upcoming ones into the study calendar (in the background).
        backfillStudyTasks().catch((e) => console.warn(`[study] calendar backfill failed: ${e.message}`));
      }
    } catch (e) {
      console.error('[study] moving course items failed:', e.message);
    }
  }

  // Backfill on startup: link calendar courses that were imported before the
  // auto-linking feature existed, so they get their module group + color too.
  try {
    const n = linkUnlinkedCourses();
    if (n) console.log(`[study] linked ${n} calendar course(s) to their study-plan course`);
  } catch (e) {
    console.error('[study] backfill link failed:', e.message);
  }
  // Activate the current semester's courses (no-op if already done).
  try {
    const n = activateCurrentSemester();
    if (n) console.log(`[study] activated ${n} course(s) for ${currentSemesterLabel()}`);
  } catch (e) {
    console.error('[study] semester activation failed:', e.message);
  }
}
