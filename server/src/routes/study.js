import { db, getCalendar, studyCalendarId } from '../db.js';
import { ROADMAP } from '../data/roadmap.js';

const COURSE_STATUSES = new Set(['planned', 'active', 'passed', 'failed']);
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

/** FHNW semester label for a date: Aug–Dec -> "HS yy", Jan -> "HS yy-1", Feb–Jul -> "SoSe yy". */
function semesterForDate(iso) {
  const m = +String(iso).slice(5, 7);
  const y = +String(iso).slice(0, 4);
  if (m >= 8) return `HS ${String(y).slice(-2)}`;
  if (m === 1) return `HS ${String(y - 1).slice(-2)}`;
  return `SoSe ${String(y).slice(-2)}`;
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

function semesterKey(semester) {
  const s = String(semester || '').trim();
  const m = s.match(/^(HS|SoSe|FS|SS)\s*(\d{2,4})$/i);
  if (!m) return s ? 99998 : 99999;
  const year = +m[2] < 100 ? 2000 + Number(m[2]) : Number(m[2]);
  return m[1].toUpperCase() === 'HS' ? year * 2 : year * 2 + 1;
}

export default async function (app) {
  // Overview numbers for the header + charts
  app.get('/api/study/summary', () => {
    const today = new Date().toISOString().slice(0, 10);
    const inWeek = new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10);
    const open = db.prepare('SELECT COUNT(*) AS n FROM study_items WHERE done = 0').get().n;
    const soon = db
      .prepare('SELECT COUNT(*) AS n FROM study_items WHERE done = 0 AND due IS NOT NULL AND due >= ? AND due <= ?')
      .get(today, inWeek).n;
    const total = db.prepare("SELECT COUNT(*) AS n FROM courses WHERE source = 'calendar'").get().n;
    const buckets = { planned: 0, active: 0, passed: 0, failed: 0 };
    const semMap = new Map();
    for (const r of db
      .prepare("SELECT status, semester, COUNT(*) AS n FROM courses WHERE source = 'calendar' GROUP BY status, semester")
      .all()) {
      if (r.status in buckets) buckets[r.status] += r.n;
      const key = semesterKey(r.semester);
      if (!semMap.has(key)) {
        semMap.set(key, { key, semester: r.semester || '', planned: 0, active: 0, passed: 0, failed: 0, total: 0 });
      }
      const s = semMap.get(key);
      if (r.status in s) s[r.status] += r.n;
      s.total += r.n;
    }
    const bySemester = [...semMap.values()].sort((a, b) => a.key - b.key);
    const done = buckets.passed + buckets.failed;
    return {
      total,
      ...buckets,
      passRate: done ? Math.round((buckets.passed / done) * 100) : null,
      open,
      dueThisWeek: soon,
      courses: buckets.active,
      bySemester,
    };
  });

  // Import courses from the study calendar (creates new ones, never touches existing)
  app.post('/api/study/courses/sync', () => {
    const calId = studyCalendarId();
    if (!calId) return { added: 0, total: 0, calendar: null };
    const cal = getCalendar(calId);
    const titles = db
      .prepare('SELECT DISTINCT title FROM events WHERE calendar_id = ?')
      .all(calId)
      .map((r) => r.title);
    const existing = new Set(
      db.prepare("SELECT name FROM courses WHERE source = 'calendar'").all().map((r) => r.name.toLowerCase())
    );
    const usedColors = new Set(db.prepare("SELECT color FROM courses WHERE source = 'calendar'").all().map((r) => r.color));
    const ins = db.prepare("INSERT INTO courses (name, semester, color, status, source) VALUES (?, ?, ?, ?, 'calendar')");
    let added = 0;
    for (const raw of titles) {
      const name = cleanCourseTitle(raw);
      if (existing.has(name.toLowerCase())) continue;
      const starts = db
        .prepare('SELECT start FROM events WHERE calendar_id = ? AND title = ?')
        .all(calId, raw)
        .map((r) => r.start);
      const color = COURSE_COLORS.find((c) => !usedColors.has(c)) || COURSE_COLORS[added % COURSE_COLORS.length];
      ins.run(name, inferSemester(starts), color, 'active');
      usedColors.add(color);
      existing.add(name.toLowerCase());
      added++;
    }
    return { added, total: titles.length, calendar: cal.name };
  });

  app.get('/api/study/courses', () => db.prepare('SELECT * FROM courses ORDER BY id ASC').all());

  // Module groups + semester labels of the study plan (for the "All Courses" view)
  app.get('/api/study/roadmap', () => ({
    program: ROADMAP.program,
    semesters: ROADMAP.semesters,
    groups: ROADMAP.groups,
  }));

  app.post('/api/study/courses', (req, reply) => {
    const name = String(req.body?.name ?? '').trim();
    if (!name) return reply.code(400).send({ error: 'name is required' });
    const r = db
      .prepare(
        'INSERT INTO courses (name, code, semester, color, status, source, module_group, roadmap_sem) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
      )
      .run(
        name,
        String(req.body?.code ?? '').trim(),
        String(req.body?.semester ?? '').trim(),
        /^#[0-9a-fA-F]{6}$/.test(String(req.body?.color ?? '')) ? req.body.color : '#6366f1',
        COURSE_STATUSES.has(req.body?.status) ? req.body.status : 'active',
        req.body?.source === 'roadmap' ? 'roadmap' : 'calendar',
        String(req.body?.module_group ?? '').trim(),
        Number.isInteger(req.body?.roadmap_sem) ? req.body.roadmap_sem : null
      );
    return db.prepare('SELECT * FROM courses WHERE id = ?').get(r.lastInsertRowid);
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
    if ('semester' in body) fields.semester = String(body.semester ?? '').trim();
    if ('color' in body && /^#[0-9a-fA-F]{6}$/.test(String(body.color ?? ''))) fields.color = body.color;
    if ('status' in body && COURSE_STATUSES.has(body.status)) fields.status = body.status;
    if ('module_group' in body) fields.module_group = String(body.module_group ?? '').trim();
    if ('roadmap_sem' in body) fields.roadmap_sem = Number.isInteger(body.roadmap_sem) ? body.roadmap_sem : null;
    if (!Object.keys(fields).length) return reply.code(400).send({ error: 'nothing to update' });
    const set = Object.keys(fields).map((k) => `${k} = ?`).join(', ');
    db.prepare(`UPDATE courses SET ${set} WHERE id = ?`).run(...Object.values(fields), id);
    return db.prepare('SELECT * FROM courses WHERE id = ?').get(id);
  });

  app.delete('/api/study/courses/:id', (req, reply) => {
    const r = db.prepare('DELETE FROM courses WHERE id = ?').run(Number(req.params.id));
    if (!r.changes) return reply.code(404).send({ error: 'not found' });
    return { ok: true };
  });

  app.get('/api/study/items', (req) => {
    const courseId = req.query.course_id ? Number(req.query.course_id) : null;
    if (courseId) {
      return db
        .prepare('SELECT * FROM study_items WHERE course_id = ? ORDER BY (due IS NULL) ASC, due ASC, id ASC')
        .all(courseId);
    }
    return db
      .prepare('SELECT * FROM study_items ORDER BY (due IS NULL) ASC, due ASC, id ASC')
      .all();
  });

  app.post('/api/study/items', (req, reply) => {
    const title = String(req.body?.title ?? '').trim();
    if (!title) return reply.code(400).send({ error: 'title is required' });
    const kind = ITEM_KINDS.has(req.body?.kind) ? req.body.kind : 'task';
    const courseId = req.body?.course_id ? Number(req.body.course_id) : null;
    const r = db
      .prepare('INSERT INTO study_items (course_id, title, kind, due, notes) VALUES (?, ?, ?, ?, ?)')
      .run(
        courseId,
        title,
        kind,
        req.body?.due ? String(req.body.due).slice(0, 10) : null,
        String(req.body?.notes ?? '').trim()
      );
    return db.prepare('SELECT * FROM study_items WHERE id = ?').get(r.lastInsertRowid);
  });

  app.patch('/api/study/items/:id', (req, reply) => {
    const id = Number(req.params.id);
    const cur = db.prepare('SELECT * FROM study_items WHERE id = ?').get(id);
    if (!cur) return reply.code(404).send({ error: 'not found' });
    const fields = {};
    const body = req.body || {};
    if ('title' in body) {
      const t = String(body.title || '').trim();
      if (!t) return reply.code(400).send({ error: 'title cannot be empty' });
      fields.title = t;
    }
    if ('kind' in body && ITEM_KINDS.has(body.kind)) fields.kind = body.kind;
    if ('due' in body) fields.due = body.due ? String(body.due).slice(0, 10) : null;
    if ('notes' in body) fields.notes = String(body.notes ?? '').trim();
    if ('done' in body) fields.done = body.done ? 1 : 0;
    if ('course_id' in body) fields.course_id = body.course_id ? Number(body.course_id) : null;
    if (!Object.keys(fields).length) return reply.code(400).send({ error: 'nothing to update' });
    const set = Object.keys(fields).map((k) => `${k} = ?`).join(', ');
    db.prepare(`UPDATE study_items SET ${set} WHERE id = ?`).run(...Object.values(fields), id);
    return db.prepare('SELECT * FROM study_items WHERE id = ?').get(id);
  });

  app.delete('/api/study/items/:id', (req, reply) => {
    const r = db.prepare('DELETE FROM study_items WHERE id = ?').run(Number(req.params.id));
    if (!r.changes) return reply.code(404).send({ error: 'not found' });
    return { ok: true };
  });
}
