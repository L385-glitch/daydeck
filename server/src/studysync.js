// Study entries → CalDAV calendar.
//
// Tasks created from the Study widget (source 'study') that have a due date are
// mirrored as events in a CalDAV calendar, so exams and deadlines show up on
// the phone too. The event follows the task: edits move/rename it, deleting the
// task deletes it, completing the task keeps it (the exam still happened).
import { db, setting, setSetting } from './db.js';
import { tzInstant } from './ics.js';
import { createEventIn, updateEventAt, deleteEventAt } from './caldav.js';

const KIND_LABEL = { task: 'Task', deadline: 'Deadline', exam: 'Exam' };
const DEFAULT_MINUTES = { exam: 120, deadline: 30, task: 60 };

/** 'auto' (pick a fitting calendar), 'off', or a calendar id. */
export function studyCalendarSetting() {
  const v = setting('study_calendar');
  return v === 'off' ? 'off' : v && /^\d+$/.test(v) ? Number(v) : 'auto';
}

function caldavCalendars() {
  return db.prepare("SELECT id, name, color FROM calendars WHERE kind = 'caldav' AND enabled = 1 ORDER BY id").all();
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

const setLink = db.prepare('UPDATE tasks SET caldav_cal_id = ?, caldav_href = ? WHERE id = ?');

function eventBody(task) {
  const course = task.course_id ? db.prepare('SELECT name FROM courses WHERE id = ?').get(task.course_id)?.name : null;
  const kind = KIND_LABEL[task.kind] || 'Task';
  const title = course && !task.title.toLowerCase().includes(course.toLowerCase()) ? `${task.title} (${course})` : task.title;
  const description = [`${kind}${course ? ` for ${course}` : ''}, added in Daydeck`, task.notes].filter(Boolean).join('\n\n');
  const base = { title, description, categories: ['Study', kind] };
  const due = String(task.due);
  if (due.length <= 10) return { ...base, all_day: true, start: due.slice(0, 10), end: due.slice(0, 10) };
  // A due time is local wall time in the user's zone.
  const tz = setting('user_tz') || 'UTC';
  const [y, m, d] = due.slice(0, 10).split('-').map(Number);
  const [hh, mi] = due.slice(11, 16).split(':').map(Number);
  const startMs = tzInstant(y, m, d, hh, mi, 0, tz);
  let endMs = startMs + (DEFAULT_MINUTES[task.kind] || 60) * 60000;
  if (/^\d{2}:\d{2}$/.test(task.due_end || '')) {
    const [eh, em] = task.due_end.split(':').map(Number);
    const e = tzInstant(y, m, d, eh, em, 0, tz);
    if (e > startMs) endMs = e;
  }
  return { ...base, start: new Date(startMs).toISOString(), end: new Date(endMs).toISOString(), tz };
}

/**
 * Bring a task's calendar event in line with the task. Never throws: returns
 * an error message (the task itself is saved either way).
 */
export async function syncStudyTask(taskOrId) {
  const task = typeof taskOrId === 'object' ? taskOrId : db.prepare('SELECT * FROM tasks WHERE id = ?').get(taskOrId);
  if (!task) return null;
  try {
    const linked = task.caldav_href && task.caldav_cal_id;
    const wanted = task.source === 'study' && !!task.due;
    if (!wanted) {
      if (linked) await deleteEventAt(task.caldav_cal_id, task.caldav_href).catch(() => {});
      if (linked) setLink.run(null, null, task.id);
      return null;
    }
    if (linked) {
      try {
        await updateEventAt(task.caldav_cal_id, task.caldav_href, eventBody(task));
        return null;
      } catch (e) {
        if (e.status !== 404) throw e; // deleted on another device → create it again below
      }
    }
    const cal = resolveStudyCalendar();
    if (!cal) {
      if (linked) setLink.run(null, null, task.id);
      return null;
    }
    const href = await createEventIn(cal.id, eventBody(task));
    setLink.run(cal.id, href, task.id);
    return null;
  } catch (e) {
    console.warn(`[study] calendar sync for task ${task.id} failed: ${e.message}`);
    return e.message;
  }
}

/** Before a task is deleted: remove its event. */
export async function unlinkStudyTask(task) {
  if (!task?.caldav_href || !task.caldav_cal_id) return;
  await deleteEventAt(task.caldav_cal_id, task.caldav_href).catch((e) => console.warn(`[study] could not delete event: ${e.message}`));
}

/** Add calendar events for open study entries that don't have one yet (today onwards). */
export async function backfillStudyTasks() {
  if (!resolveStudyCalendar()) return 0;
  const today = new Date().toISOString().slice(0, 10);
  const tasks = db
    .prepare("SELECT * FROM tasks WHERE source = 'study' AND done = 0 AND due IS NOT NULL AND substr(due, 1, 10) >= ? AND caldav_href IS NULL")
    .all(today);
  let added = 0;
  for (const t of tasks) if (!(await syncStudyTask(t))) added++;
  return added;
}
