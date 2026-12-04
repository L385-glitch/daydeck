import { db } from '../../db.js';
import { nowIso, withCourseTitle, TASK_COURSE_JOIN } from '../../routes/helpers.js';
import { questIdOrNull } from '../quests/lib.js';
import { syncStudyTask, unlinkStudyTask, studyCalendarSetting, resolveStudyCalendar, setStudyCalendar, backfillStudyTasks } from '../../studysync.js';

const castTime = (v) => (/^\d{2}:\d{2}$/.test(String(v || '')) ? String(v) : null);
// Changes that the study entry's calendar event has to follow.
const EVENT_FIELDS = ['title', 'notes', 'due', 'due_end', 'kind', 'course_id'];

const REPEATS = ['daily', 'weekly', 'monthly'];
const castRepeat = (v) => (v && REPEATS.includes(String(v)) ? String(v) : null);
const KINDS = ['task', 'deadline', 'exam'];
const castKind = (v) => (KINDS.includes(String(v)) ? String(v) : 'task');

const PATCH_SCHEMA = [
  { col: 'title', cast: (v) => String(v || '').trim() || null },
  { col: 'notes', cast: (v) => String(v ?? '') },
  { col: 'due', cast: (v) => (v ? String(v).slice(0, 16) : null) },
  { col: 'priority', cast: (v) => [0, 1, 2, 3].includes(Number(v)) ? Number(v) : 0 },
  { col: 'repeat', cast: castRepeat },
  { col: 'kind', cast: castKind },
  { col: 'course_id', cast: (v) => (v ? Number(v) : null) },
  { col: 'due_end', cast: castTime },
  // Quests section (Phase 4): which quest the task belongs to, and its manual
  // order within a day on the Plan board.
  { col: 'quest_id', cast: questIdOrNull },
  { col: 'sort_order', cast: (v) => (Number.isInteger(Number(v)) ? Number(v) : 0) },
];

function sanitize(body) {
  const title = String(body?.title ?? '').trim();
  return {
    title,
    notes: String(body?.notes ?? ''),
    due: body?.due ? String(body.due).slice(0, 16) : null,
    priority: [0, 1, 2, 3].includes(Number(body?.priority)) ? Number(body.priority) : 0,
    repeat: castRepeat(body?.repeat),
    kind: castKind(body?.kind),
    source: String(body?.source ?? '').trim().slice(0, 20),
    course_id: body?.course_id ? Number(body.course_id) : null,
    due_end: castTime(body?.due_end),
    quest_id: questIdOrNull(body?.quest_id),
  };
}

/** Monthly occurrence: anchor day clamped to the month's length (31st in Feb -> 28th/29th) */
function monthOccurrence(y, m0, anchor) {
  const daysInMonth = new Date(Date.UTC(y, m0 + 1, 0)).getUTCDate();
  return new Date(Date.UTC(y, m0, Math.min(anchor, daysInMonth)));
}

/** Next occurrence (YYYY-MM-DD[THH:mm]) strictly after `today` (YYYY-MM-DD) */
function nextDue(repeat, today, due) {
  const [y, m, d] = today.split('-').map(Number);
  const time = due && due.length > 10 ? due.slice(10) : '';
  let date;
  if (repeat === 'weekly') {
    date = new Date(Date.UTC(y, m - 1, d + 7));
  } else if (repeat === 'monthly') {
    const anchor = due ? Number(due.slice(8, 10)) || d : d;
    date = monthOccurrence(y, m - 1, anchor);
    if (date.getTime() <= Date.UTC(y, m - 1, d)) date = monthOccurrence(y, m, anchor);
  } else {
    date = new Date(Date.UTC(y, m - 1, d + 1));
  }
  return date.toISOString().slice(0, 10) + time;
}

export default async function (app) {
  // Which CalDAV calendar study entries go to ('auto', 'off' or a calendar id).
  app.get('/api/study/calendar', () => ({
    setting: studyCalendarSetting(),
    calendar: resolveStudyCalendar(),
    calendars: db.prepare("SELECT id, name, color FROM calendars WHERE kind = 'caldav' AND enabled = 1 AND todos_only = 0 ORDER BY id").all(),
  }));
  app.put('/api/study/calendar', async (req) => {
    setStudyCalendar(req.body?.calendar);
    const added = await backfillStudyTasks();
    return { setting: studyCalendarSetting(), calendar: resolveStudyCalendar(), added };
  });

  app.get('/api/tasks', (req) => {
    const all = req.query.all === '1';
    const order = 'ORDER BY (t.due IS NULL) ASC, (CASE WHEN t.done = 0 THEN 0 ELSE 1 END) ASC, t.due ASC, t.priority DESC, t.id DESC';
    // course_name + display_title: study entries show their course ("Lab report (Physics)").
    return db
      .prepare(`SELECT t.*, c.name AS course_name FROM tasks t ${TASK_COURSE_JOIN} ${all ? '' : 'WHERE t.done = 0 '}${order}`)
      .all()
      .map(withCourseTitle);
  });

  app.post('/api/tasks', async (req, reply) => {
    const t = sanitize(req.body);
    if (!t.title) return reply.code(400).send({ error: 'title is required' });
    const r = db
      .prepare('INSERT INTO tasks (title, notes, due, priority, repeat, kind, source, course_id, due_end, quest_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .run(t.title, t.notes, t.due, t.priority, t.repeat, t.kind, t.source, t.course_id, t.due_end, t.quest_id);
    const calendar_error = t.source === 'study' ? await syncStudyTask(Number(r.lastInsertRowid)) : null;
    return { ...db.prepare('SELECT * FROM tasks WHERE id = ?').get(r.lastInsertRowid), calendar_error };
  });

  app.patch('/api/tasks/:id', async (req, reply) => {
    const id = Number(req.params.id);
    const cur = db.prepare('SELECT * FROM tasks WHERE id = ?').get(id);
    if (!cur) return reply.code(404).send({ error: 'not found' });

    const body = req.body || {};
    const fields = {};
    for (const { col, cast } of PATCH_SCHEMA) {
      if (col in body) {
        const v = cast(body[col]);
        if (col === 'title' && !v) return reply.code(400).send({ error: 'title cannot be empty' });
        fields[col] = v;
      }
    }
    if ('done' in body) {
      if (body.done && cur.repeat) {
        // Recurring task: complete it by rolling the due date to the next occurrence
        fields.done = 0;
        fields.completed_at = null;
        fields.due = nextDue(cur.repeat, nowIso().slice(0, 10), cur.due);
      } else {
        fields.done = body.done ? 1 : 0;
        fields.completed_at = body.done ? nowIso() : null;
      }
    }
    if (!Object.keys(fields).length) return reply.code(400).send({ error: 'nothing to update' });
    // Pushed to a later day by hand (a repeat rolling over doesn't count).
    if ('due' in body && fields.due && cur.due && !cur.done && !('done' in body) && fields.due.slice(0, 10) > cur.due.slice(0, 10)) {
      fields.moved_count = (cur.moved_count || 0) + 1;
    }

    const set = Object.keys(fields).map((k) => `${k} = ?`).join(', ');
    const stmt = db.prepare(`UPDATE tasks SET ${set} WHERE id = ?`);
    stmt.run(...Object.values(fields), id);
    const updated = db.prepare('SELECT * FROM tasks WHERE id = ?').get(id);
    const touchesEvent = EVENT_FIELDS.some((c) => c in fields && fields[c] !== cur[c]);
    const calendar_error = touchesEvent && (updated.source === 'study' || updated.caldav_href) ? await syncStudyTask(updated) : null;
    // A task made from a calendar reminder: ticking it (or unticking) does the
    // same to the reminder, so it's done on the phone too. A repeating
    // reminder moves on to its next date, and its task opens again with it.
    let reminder_error = null;
    if ('done' in body) {
      const rem = db.prepare('SELECT id, done FROM reminders WHERE task_id = ?').get(id);
      if (rem && !!rem.done !== !!fields.done) {
        try {
          const { setReminderDone } = await import('../../reminders.js');
          await setReminderDone(rem.id, !!fields.done);
        } catch (e) {
          reminder_error = e.message;
        }
      }
    }
    return { ...db.prepare('SELECT * FROM tasks WHERE id = ?').get(id), calendar_error, reminder_error };
  });

  app.delete('/api/tasks/:id', async (req, reply) => {
    await unlinkStudyTask(db.prepare('SELECT * FROM tasks WHERE id = ?').get(Number(req.params.id)));
    const r = db.prepare('DELETE FROM tasks WHERE id = ?').run(Number(req.params.id));
    if (!r.changes) return reply.code(404).send({ error: 'not found' });
    return { ok: true };
  });
}
