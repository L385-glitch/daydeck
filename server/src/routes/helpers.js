import { db, setting } from '../db.js';

/**
 * Apply a whitelisted partial update.
 * schema: [{ col, cast? }] — column names must be valid identifiers (they are, by construction).
 * Returns the result info of the UPDATE ('changes'), or null if nothing to update.
 */
export function applyUpdate(table, id, body, schema) {
  if (!body || typeof body !== 'object') return null;
  const set = [];
  const params = [];
  for (const { col, cast } of schema) {
    if (col in body) {
      set.push(`${col} = ?`);
      params.push(cast ? cast(body[col]) : body[col]);
    }
  }
  if (!set.length) return null;
  const stmt = db.prepare(`UPDATE ${table} SET ${set.join(', ')} WHERE id = ?`);
  params.push(id);
  return stmt.run(...params);
}

/**
 * A task's title with its course, as Tasks, Quests and the calendar show it:
 * "Lab report (Physics)". Left as is when the title already names the course.
 */
export function courseTitle(title, course) {
  const t = String(title ?? '');
  return course && !t.toLowerCase().includes(String(course).toLowerCase()) ? `${t} (${course})` : t;
}

/** Task rows with `course_name` and `display_title` (title + course) added. */
export const withCourseTitle = (row) => (row ? { ...row, display_title: courseTitle(row.title, row.course_name) } : row);

/** SELECT list + join that adds `course_name` to task rows (alias the tasks table as `t`). */
export const TASK_COURSE_JOIN = 'LEFT JOIN courses c ON c.id = t.course_id';

export const nowIso = () => new Date().toISOString();

export const clampInt = (v, min, max) => {
  const n = Number.parseInt(v, 10);
  if (!Number.isFinite(n)) return min;
  return Math.min(max, Math.max(min, n));
};

/** Calendar day ("YYYY-MM-DD") of an instant in the user's timezone (sent by the browser). */
export function userDay(instant = new Date()) {
  let tz = setting('user_tz') || undefined;
  try {
    if (tz) new Intl.DateTimeFormat('en', { timeZone: tz });
  } catch {
    tz = undefined;
  }
  return new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(instant);
}

export const SKEW_MS = 60 * 1000; // clocks of phone/laptop/server differ a little
const MAX_QUEUED_MS = 30 * 24 * 3600 * 1000;

/**
 * When the user really made this change (ms). A change made offline is sent
 * later, with how long it waited (client/src/lib/offline.js); an age instead
 * of a time, so a device whose clock is off doesn't matter.
 */
export function madeAt(req) {
  const age = Number(req.headers?.['x-daydeck-queued-ms']);
  return Date.now() - (age > 0 ? Math.min(age, MAX_QUEUED_MS) : 0);
}
