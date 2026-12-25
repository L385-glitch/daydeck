// Study entries → CalDAV calendar.
//
// Tasks created from the Study widget (source 'study') that have a due date are
// mirrored as events in a CalDAV calendar, so exams and deadlines show up on
// the phone too. The event follows the task: edits move/rename it, deleting the
// task deletes it, completing the task keeps it (the exam still happened).
// When the calendar can't be reached the change is noted and tried again after
// a later sync (retryStudySync).
import crypto from 'node:crypto';
import { db, setting, setSetting } from './db.js';
import { tzInstant } from './ics.js';
import { createEventIn, updateEventAt, deleteEventAt } from './caldav.js';
import { courseTitle, userDay } from './routes/helpers.js';
import { fallbackTz } from './tz.js';
import { tr } from './i18n.js';

const KIND_LABEL = { task: 'Task', deadline: 'Deadline', exam: 'Exam' };
const DEFAULT_MINUTES = { exam: 120, deadline: 30, task: 60 };

/** 'auto' (pick a fitting calendar), 'off', or a calendar id. */
export function studyCalendarSetting() {
  const v = setting('study_calendar');
  return v === 'off' ? 'off' : v && /^\d+$/.test(v) ? Number(v) : 'auto';
}

function caldavCalendars() {
  return db.prepare("SELECT id, name, color FROM calendars WHERE kind = 'caldav' AND enabled = 1 AND todos_only = 0 ORDER BY id").all();
}

/** The calendar study entries go to, or null when off / none connected. */
export function resolveStudyCalendar() {
  const s = studyCalendarSetting();
  if (s === 'off') return null;
  const cals = caldavCalendars();
  if (typeof s === 'number') return cals.find((c) => c.id === s) || null;
  return cals.find((c) => /uni|study|studium|school|schule|hochschule|course|kurs|eth|epfl/i.test(c.name)) || cals[0] || null;
}

export function setStudyCalendar(value) {
  setSetting('study_calendar', value === 'off' ? 'off' : value === 'auto' || !value ? '' : String(Number(value)));
}

// A task's event is only reachable while its calendar is in Daydeck. After the
// CalDAV account was changed or removed the link points nowhere: the task then
// counts as not in a calendar (Daydeck shows it itself again).
const hasCalendar = (task) => !!task.caldav_href && !!task.caldav_cal_id && !!db.prepare('SELECT 1 AS x FROM calendars WHERE id = ?').get(task.caldav_cal_id);
export const LOST_LINK = 'caldav_href IS NOT NULL AND (caldav_cal_id IS NULL OR caldav_cal_id NOT IN (SELECT id FROM calendars))';

const setLink = db.prepare('UPDATE tasks SET caldav_cal_id = ?, caldav_href = ? WHERE id = ?');
const setRetry = db.prepare('UPDATE tasks SET caldav_retry = ? WHERE id = ?');

/** Delete a task's event; when that doesn't work now, later. */
async function dropEvent(calendarId, href) {
  try {
    await deleteEventAt(calendarId, href);
  } catch (e) {
    console.warn(`[study] could not delete event, trying again later: ${e.message}`);
    db.prepare('INSERT OR IGNORE INTO caldav_deletes (calendar_id, href) VALUES (?, ?)').run(calendarId, href);
  }
}

/** When a task with a due date is in the calendar: all day, or from its time (local, in the user's zone) on. */
export function taskTimes(task) {
  const due = String(task.due);
  const day = due.slice(0, 10);
  if (due.length <= 10) return { all_day: true, start: day, end: day };
  const tz = fallbackTz();
  const at = (hhmm) => {
    const [y, m, d] = day.split('-').map(Number);
    const [hh, mi] = hhmm.split(':').map(Number);
    return tzInstant(y, m, d, hh, mi, 0, tz);
  };
  const startMs = at(due.slice(11, 16));
  const until = /^\d{2}:\d{2}$/.test(task.due_end || '') ? at(task.due_end) : 0;
  const endMs = until > startMs ? until : startMs + (DEFAULT_MINUTES[task.kind] || 60) * 60000;
  return { start: new Date(startMs).toISOString(), end: new Date(endMs).toISOString(), tz };
}

function eventBody(task) {
  const course = task.course_id ? db.prepare('SELECT name FROM courses WHERE id = ?').get(task.course_id)?.name : null;
  const kind = tr(KIND_LABEL[task.kind] || 'Task');
  const title = courseTitle(task.title, course);
  const description = [course ? tr('{kind} for {course}, added in Daydeck', { kind, course }) : tr('{kind}, added in Daydeck', { kind }), task.notes].filter(Boolean).join('\n\n');
  return { title, description, categories: ['Study', kind], ...taskTimes(task) };
}

/**
 * The event a lost link was for, if its calendar is connected again (events are
 * stored under a random name, <uuid>.ics, so the name is enough). Links it.
 */
function relink(task) {
  const file = String(task.caldav_href || '').split('/').pop();
  if (!/^[0-9a-f-]{36}\.ics$/i.test(file)) return null;
  const hit = db
    .prepare("SELECT i.calendar_id, i.href FROM caldav_items i JOIN calendars c ON c.id = i.calendar_id WHERE c.kind = 'caldav' AND substr(i.href, -?) = ?")
    .get(file.length + 1, `/${file}`);
  if (!hit) return null;
  setLink.run(hit.calendar_id, hit.href, task.id);
  return { ...task, caldav_cal_id: hit.calendar_id, caldav_href: hit.href };
}

/** Find the events of all lost links again. Returns how many. */
export function relinkStudyTasks() {
  return db.prepare(`SELECT * FROM tasks WHERE ${LOST_LINK}`).all().filter((t) => relink(t)).length;
}

/**
 * After a CalDAV account was connected: study entries of the previous account
 * get their events back, or new ones in the study calendar (open, today on).
 * Only for entries whose account was removed (caldav_cal_id NULL).
 */
export async function restoreStudyEvents() {
  relinkStudyTasks();
  if (!resolveStudyCalendar()) return 0;
  const tasks = db
    .prepare("SELECT * FROM tasks WHERE source = 'study' AND done = 0 AND substr(due, 1, 10) >= ? AND caldav_href IS NOT NULL AND caldav_cal_id IS NULL")
    .all(userDay());
  let added = 0;
  for (const t of tasks) if (!(await syncStudyTask(t))) added++;
  return added;
}

/**
 * Bring a task's calendar event in line with the task. Never throws: returns
 * an error message (the task itself is saved either way).
 */
export async function syncStudyTask(taskOrId) {
  let task = typeof taskOrId === 'object' ? taskOrId : db.prepare('SELECT * FROM tasks WHERE id = ?').get(taskOrId);
  if (!task) return null;
  const uid = task.caldav_retry || crypto.randomUUID(); // a second try uses the first one's: never two events
  const done = () => {
    if (task.caldav_retry) setRetry.run(null, task.id);
    return null;
  };
  try {
    if (task.caldav_href && !hasCalendar(task)) task = relink(task) || task;
    const linked = hasCalendar(task);
    const wanted = task.source === 'study' && !!task.due;
    if (!wanted) {
      if (linked) await dropEvent(task.caldav_cal_id, task.caldav_href);
      if (task.caldav_href) setLink.run(null, null, task.id);
      return done();
    }
    if (linked) {
      try {
        await updateEventAt(task.caldav_cal_id, task.caldav_href, eventBody(task));
        return done();
      } catch (e) {
        if (e.status !== 404) throw e; // deleted on another device → create it again below
      }
    }
    const cal = resolveStudyCalendar();
    if (!cal) {
      if (linked) setLink.run(null, null, task.id);
      return done();
    }
    const made = await createEventIn(cal.id, eventBody(task), uid);
    setLink.run(cal.id, made.href, task.id);
    if (made.existed) await updateEventAt(cal.id, made.href, eventBody(task)); // changed since the first try
    return done();
  } catch (e) {
    console.warn(`[study] calendar sync for task ${task.id} failed: ${e.message}`);
    setRetry.run(uid, task.id);
    return e.message;
  }
}

/** Before a task is deleted: remove its event. */
export async function unlinkStudyTask(task) {
  if (task?.caldav_href && !hasCalendar(task)) task = relink(task);
  if (!task?.caldav_href) return;
  await dropEvent(task.caldav_cal_id, task.caldav_href);
}

const RETRY_MS = 60_000; // doubles up to an hour while something keeps failing
const GIVE_UP_DAYS = 30;
let lastRetry = 0;
let wait = RETRY_MS;
let retrying = false;

/** What couldn't be written to the calendar earlier, once it can be reached again. Returns how many are done. */
export async function retryStudySync({ now = Date.now() } = {}) {
  if (retrying || now - lastRetry < wait) return 0;
  // Only calendars whose last sync worked: no point in waiting for the others.
  const up = new Set(db.prepare("SELECT id FROM calendars WHERE kind = 'caldav' AND enabled = 1 AND last_error IS NULL").all().map((c) => c.id));
  const tasks = db.prepare('SELECT * FROM tasks WHERE caldav_retry IS NOT NULL').all().filter((x) => up.has(x.caldav_cal_id ?? resolveStudyCalendar()?.id));
  const deletes = db.prepare('SELECT * FROM caldav_deletes').all();
  if (!tasks.length && !deletes.length) return 0;
  lastRetry = now;
  retrying = true;
  let ok = 0;
  try {
    for (const x of tasks) if (!(await syncStudyTask(x.id))) ok++;
    const forget = db.prepare('DELETE FROM caldav_deletes WHERE calendar_id = ? AND href = ?');
    for (const d of deletes) {
      if (up.has(d.calendar_id)) {
        try {
          await deleteEventAt(d.calendar_id, d.href);
          forget.run(d.calendar_id, d.href);
          ok++;
          continue;
        } catch (e) {
          console.warn(`[study] event still not deleted: ${e.message}`);
        }
      }
      if (now - Date.parse(d.created_at) > GIVE_UP_DAYS * 864e5) forget.run(d.calendar_id, d.href);
    }
    const left = db.prepare('SELECT (SELECT COUNT(*) FROM tasks WHERE caldav_retry IS NOT NULL) + (SELECT COUNT(*) FROM caldav_deletes) AS n').get().n;
    wait = left ? Math.min(3600_000, wait * 2) : RETRY_MS;
  } finally {
    retrying = false;
  }
  return ok;
}

/** Add calendar events for open study entries that don't have one yet (today onwards). */
export async function backfillStudyTasks() {
  if (!resolveStudyCalendar()) return 0;
  const tasks = db
    .prepare("SELECT * FROM tasks WHERE source = 'study' AND done = 0 AND due IS NOT NULL AND substr(due, 1, 10) >= ? AND (caldav_href IS NULL OR (" + LOST_LINK + '))')
    .all(userDay());
  let added = 0;
  for (const t of tasks) if (!(await syncStudyTask(t))) added++;
  return added;
}
