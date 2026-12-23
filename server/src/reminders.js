// Reminders: the to-dos (VTODO) of synced calendars — Apple Reminders lists on
// a CalDAV account, Nextcloud/openCloud task lists, to-dos inside ICS feeds.
//
// They're read on every sync into the reminders table (one row per to-do, by
// UID) and shown in the Calendar and on Today on their due day. Ticking one
// off writes back to the CalDAV server (STATUS:COMPLETED, COMPLETED,
// PERCENT-COMPLETE:100), so it's done on the phone too; feeds are read-only.
// A repeating reminder isn't completed: like Apple Reminders, ticking it moves
// its due date to the next time it's due.
//
// Tasks: an open reminder due today or later gets a Daydeck task (same name,
// same date, source 'reminder') — once; delete the task and it stays gone.
// They stay in step: a reminder renamed, moved or ticked off on the phone
// changes its task; ticking the task off ticks the reminder off (tasks route).
// A reminder deleted on the server takes its still-open task with it.
import { db, setting } from './db.js';
import { parseDateValue, parseICS, expandEvents, splitProp, tzParts } from './ics.js';
import { resolveTz, fallbackTz, tzInstant } from './tz.js';
import { escapeText } from './icsedit.js';
import { stopForTask } from './modules/quests/timer.js';
import { noteChange } from './changes.js';

// ---------- reading ----------------------------------------------------------

function unfold(text) {
  return String(text).replace(/\r\n?/g, '\n').replace(/\n[ \t]/g, '');
}
function unescapeValue(v) {
  return String(v)
    .replace(/\\n/gi, '\n')
    .replace(/\\([,;\\])/g, '$1');
}
const parseLine = (line) => (line.includes(':') ? splitProp(line) : null);

/**
 * The to-dos in an iCalendar text: [{ uid, title, description, due, allDay,
 * done, completedAt, priority, recurring }]. due is an ISO instant (all-day:
 * that day 00:00Z) or null. Only top-level VTODO properties are read (a
 * VALARM's DESCRIPTION never replaces the to-do's). Cancelled ones are skipped.
 */
export function parseTodos(text) {
  const out = [];
  const stack = [];
  let cur = null;
  for (const line of unfold(text).split('\n')) {
    const upper = line.toUpperCase();
    if (upper.startsWith('BEGIN:')) {
      const name = upper.slice(6).trim();
      stack.push(name);
      if (name === 'VTODO' && stack.length >= 1) cur = {};
      continue;
    }
    if (upper.startsWith('END:')) {
      const name = upper.slice(4).trim();
      stack.pop();
      if (name === 'VTODO' && cur) {
        out.push(cur);
        cur = null;
      }
      continue;
    }
    if (!cur || stack[stack.length - 1] !== 'VTODO') continue;
    const p = parseLine(line);
    if (p && !(p.name in cur)) cur[p.name] = p;
  }
  return out
    .filter((t) => t.UID && String(t.STATUS?.value || '').toUpperCase() !== 'CANCELLED')
    .map((t) => {
      const dueProp = t.DUE || t.DTSTART || null;
      const due = dueProp ? parseDateValue(dueProp.params, dueProp.value) : null;
      const status = String(t.STATUS?.value || '').toUpperCase();
      const pct = Number(t['PERCENT-COMPLETE']?.value);
      const completed = t.COMPLETED ? parseDateValue(t.COMPLETED.params, t.COMPLETED.value) : null;
      return {
        uid: t.UID.value.trim(),
        title: unescapeValue(t.SUMMARY?.value || '').trim() || '(No title)',
        description: unescapeValue(t.DESCRIPTION?.value || ''),
        due: due ? due.start : null,
        allDay: !!due?.allDay,
        done: status === 'COMPLETED' || pct === 100 || (!!completed && status !== 'NEEDS-ACTION' && status !== 'IN-PROCESS'),
        completedAt: completed ? completed.start : null,
        priority: t.PRIORITY ? Number(t.PRIORITY.value) || null : null,
        recurring: !!t.RRULE,
      };
    });
}

// ---------- storing -----------------------------------------------------------

const upsert = db.prepare(`INSERT INTO reminders (calendar_id, uid, href, title, description, due, all_day, done, completed_at, priority, recurring)
  VALUES (@calendar_id, @uid, @href, @title, @description, @due, @all_day, @done, @completed_at, @priority, @recurring)
  ON CONFLICT(calendar_id, uid) DO UPDATE SET href = excluded.href, title = excluded.title, description = excluded.description,
    due = excluded.due, all_day = excluded.all_day, done = excluded.done, completed_at = excluded.completed_at,
    priority = excluded.priority, recurring = excluded.recurring`);

// ---------- the reminder's task -------------------------------------------------

const userTz = () => resolveTz(setting('user_tz') || Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC');
const two = (n) => String(n).padStart(2, '0');
/** A reminder's due as a task due: YYYY-MM-DD (all-day) or local YYYY-MM-DDTHH:MM. */
export function taskDueOf(r) {
  if (!r.due) return null;
  if (r.all_day) return r.due.slice(0, 10);
  const p = tzParts(Date.parse(r.due), userTz());
  return `${p.y}-${two(p.mo)}-${two(p.d)}T${two(p.hh)}:${two(p.mi)}`;
}
function todayLocal() {
  const p = tzParts(Date.now(), userTz());
  return `${p.y}-${two(p.mo)}-${two(p.d)}`;
}

/** After a reminder row changed (prev = the row before, or undefined if new). */
function linkTask(row, prev) {
  const task = row.task_id ? db.prepare('SELECT * FROM tasks WHERE id = ?').get(row.task_id) : null;
  if (task) {
    const set = {};
    if (!prev || prev.title !== row.title) set.title = row.title;
    if (!prev || prev.due !== row.due) {
      set.due = taskDueOf(row);
      // A new date for an open reminder (e.g. a repeating one done on the
      // phone moved on): the task is open again.
      if (prev && !row.done && task.done) Object.assign(set, { done: 0, completed_at: null });
    }
    if (prev && !!prev.done !== !!row.done) Object.assign(set, { done: row.done ? 1 : 0, completed_at: row.done ? row.completed_at || new Date().toISOString() : null });
    const keys = Object.keys(set).filter((k) => set[k] !== task[k]);
    if (keys.length) {
      db.prepare(`UPDATE tasks SET ${keys.map((k) => `${k} = ?`).join(', ')} WHERE id = ?`).run(...keys.map((k) => set[k]), task.id);
      noteChange(); // open pages reload their tasks
    }
    if (set.done && !task.done) stopForTask(task.id); // ticked off on the phone or in the calendar
    return;
  }
  if (row.task_made || row.done || !row.due) return;
  const due = taskDueOf(row);
  if (due.slice(0, 10) < todayLocal()) return; // only reminders still ahead
  const id = Number(
    db.prepare("INSERT INTO tasks (title, notes, due, kind, source) VALUES (?, ?, ?, 'task', 'reminder')").run(row.title, row.description || '', due).lastInsertRowid
  );
  db.prepare('UPDATE reminders SET task_id = ?, task_made = 1 WHERE id = ?').run(id, row.id);
  noteChange();
}

function store(calendarId, list) {
  db.transaction(() => {
    const before = new Map(db.prepare('SELECT * FROM reminders WHERE calendar_id = ?').all(calendarId).map((r) => [r.uid, r]));
    const byUid = db.prepare('SELECT * FROM reminders WHERE calendar_id = ? AND uid = ?');
    const keep = new Set();
    for (const r of list) {
      keep.add(r.uid);
      upsert.run({
        calendar_id: calendarId,
        uid: r.uid,
        href: r.href ?? null,
        title: r.title,
        description: r.description,
        due: r.due,
        all_day: r.allDay ? 1 : 0,
        done: r.done ? 1 : 0,
        completed_at: r.completedAt,
        priority: r.priority,
        recurring: r.recurring ? 1 : 0,
      });
      linkTask(byUid.get(calendarId, r.uid), before.get(r.uid));
    }
    // Gone from the server (its still-open task goes too: trigger in db.js).
    const del = db.prepare('DELETE FROM reminders WHERE id = ?');
    for (const row of before.values()) if (!keep.has(row.uid)) del.run(row.id);
  })();
}

/** CalDAV: the reminders in a calendar's stored objects (each remembers its href). */
export function rebuildReminders(cal, items) {
  const list = [];
  for (const it of items) {
    if (!/BEGIN:VTODO/i.test(it.ical)) continue;
    for (const t of parseTodos(it.ical)) list.push({ ...t, href: it.href });
  }
  store(cal.id, list);
  return list.length;
}

/** ICS feed: the reminders in the downloaded text (read-only). */
export function storeFeedReminders(cal, text) {
  const list = /BEGIN:VTODO/i.test(text) ? parseTodos(text) : [];
  store(cal.id, list);
  return list.length;
}

// ---------- listing -----------------------------------------------------------

const SELECT = `SELECT r.*, c.name AS calendar_name, c.color AS calendar_color, c.kind AS calendar_kind
  FROM reminders r JOIN calendars c ON c.id = r.calendar_id WHERE c.enabled = 1`;

/** Reminders due between two days (YYYY-MM-DD, inclusive); { open: true } leaves out done ones. */
export function remindersBetween(from, to, { open = false } = {}) {
  // Stored instants end in ".000Z" — compare in the same form (".000Z" sorts before "Z").
  return db
    .prepare(`${SELECT} AND r.due IS NOT NULL AND r.due >= ? AND r.due <= ?${open ? ' AND r.done = 0' : ''} ORDER BY r.due`)
    .all(`${from}T00:00:00.000Z`, `${to}T23:59:59.999Z`)
    .map(shape);
}

/** Open reminders due before a day (YYYY-MM-DD): overdue. */
export function overdueReminders(beforeDay) {
  return db.prepare(`${SELECT} AND r.done = 0 AND r.due IS NOT NULL AND r.due < ? ORDER BY r.due`).all(`${beforeDay}T00:00:00.000Z`).map(shape);
}

const shape = (r) => ({ ...r, done: !!r.done, all_day: !!r.all_day, recurring: !!r.recurring, writable: r.calendar_kind === 'caldav' && !!r.href });

/** A reminder as a calendar item for /api/events (all-day, or a 15-minute block at its time). */
export function reminderAsEvent(r) {
  const day = r.due.slice(0, 10);
  return {
    id: `rem-${r.id}`,
    uid: `rem-${r.uid}`,
    calendar_id: r.calendar_id,
    title: `${r.done ? '✓' : '☐'} ${r.title}`, // every calendar view marks it as a reminder
    description: r.description,
    location: '',
    start: r.all_day ? `${day}T00:00:00Z` : r.due,
    end: r.all_day ? `${day}T23:59:59Z` : new Date(Date.parse(r.due) + 15 * 60000).toISOString(),
    all_day: r.all_day ? 1 : 0,
    readonly: 1,
    calendar_name: r.calendar_name,
    calendar_color: r.calendar_color,
    calendar_kind: 'reminder', // not an event: the calendar moves it via .reminder (its due date)
    reminder: { id: r.id, title: r.title, due: r.due, all_day: r.all_day, done: r.done, writable: r.writable, recurring: r.recurring },
  };
}

// ---------- ticking off ---------------------------------------------------------

const fmtUtc = (ms) => new Date(ms).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');

/** A date-time value in the same form as `prop` had (DATE, UTC, TZID or floating). */
function formatLike(prop, ms) {
  const v = String(prop.value).trim();
  const two = (n) => String(n).padStart(2, '0');
  if (prop.params.VALUE === 'DATE' || /^\d{8}$/.test(v)) {
    const d = new Date(ms);
    return `${d.getUTCFullYear()}${two(d.getUTCMonth() + 1)}${two(d.getUTCDate())}`;
  }
  if (/Z$/.test(v)) return fmtUtc(ms);
  const p = tzParts(ms, prop.params.TZID || fallbackTz()); // no zone: the user's, as parseDateValue reads it
  return `${p.y}${two(p.mo)}${two(p.d)}T${two(p.hh)}${two(p.mi)}${two(p.ss || 0)}`;
}

/** The next due instant of a repeating to-do after its current one, or null. */
function nextDue(dueProp, rrule) {
  const doc = `BEGIN:VCALENDAR\nBEGIN:VEVENT\nUID:x\n${dueProp.head.replace(/^[^;:]+/, 'DTSTART')}:${dueProp.value}\nRRULE:${rrule}\nEND:VEVENT\nEND:VCALENDAR\n`;
  const [ev] = parseICS(doc);
  if (!ev) return null;
  const cur = Date.parse(ev.start);
  const occ = expandEvents([ev], cur + 1000, cur + 3 * 366 * 86400000)
    .map((o) => Date.parse(o.start))
    .filter((t) => t > cur)
    .sort((a, b) => a - b);
  return occ.length ? { from: cur, to: occ[0] } : null;
}

/**
 * Edit the to-do `uid` in an iCalendar text: fn(api) changes its top-level
 * properties through api = { get(name), set(name, line), drop(name) }.
 * LAST-MODIFIED / DTSTAMP are refreshed and SEQUENCE counted up. Returns the
 * new text (CRLF).
 */
function editTodo(ical, uid, fn, now = Date.now()) {
  const lines = unfold(ical).split('\n');
  let start = -1;
  let end = -1;
  let depth = 0;
  for (let i = 0; i < lines.length && end < 0; i++) {
    const up = lines[i].toUpperCase();
    if (start < 0) {
      if (up.startsWith('BEGIN:VTODO')) (start = i), (depth = 0);
      continue;
    }
    if (up.startsWith('BEGIN:')) depth++;
    else if (up.startsWith('END:VTODO') && depth === 0) {
      const uidLine = lines.slice(start + 1, i).find((l) => /^UID[;:]/i.test(l));
      if (uidLine && uidLine.slice(uidLine.indexOf(':') + 1).trim() === uid) end = i;
      else start = -1;
    } else if (up.startsWith('END:')) depth--;
  }
  if (start < 0 || end < 0) throw new Error('Reminder not found in its calendar object');
  // Top-level property lines of the block (not inside VALARM etc.).
  const top = [];
  depth = 0;
  for (let i = start + 1; i < end; i++) {
    const up = lines[i].toUpperCase();
    if (up.startsWith('BEGIN:')) depth++;
    else if (up.startsWith('END:')) depth--;
    else if (depth === 0) top.push(i);
  }
  const at = (name) => top.find((i) => parseLine(lines[i])?.name === name);
  const remove = new Set();
  const api = {
    get: (name) => {
      const i = at(name);
      return i === undefined ? null : parseLine(lines[i]);
    },
    set: (name, text) => {
      const i = at(name);
      if (i !== undefined) lines[i] = text;
      else lines.splice(end, 0, text), end++;
    },
    drop: (name) => {
      const i = at(name);
      if (i !== undefined) remove.add(i);
    },
  };
  const result = fn(api);
  api.set('LAST-MODIFIED', `LAST-MODIFIED:${fmtUtc(now)}`);
  api.set('DTSTAMP', `DTSTAMP:${fmtUtc(now)}`);
  const seq = api.get('SEQUENCE');
  if (seq) api.set('SEQUENCE', `SEQUENCE:${(Number(seq.value) || 0) + 1}`);
  const out = lines.filter((_, i) => !remove.has(i)).filter((l, i, arr) => !(l === '' && i === arr.length - 1));
  return { ical: `${out.join('\r\n')}\r\n`, result };
}

/** Move DUE (and DTSTART with it) by `shift` ms, each in its own form. */
function shiftDates(api, shift) {
  for (const name of ['DUE', 'DTSTART']) {
    const p = api.get(name);
    if (!p) continue;
    api.set(name, `${p.head}:${formatLike(p, Date.parse(parseDateValue(p.params, p.value).start) + shift)}`);
  }
}

/**
 * The iCalendar text with its to-do `uid` marked done (or not done). A
 * repeating to-do marked done moves on to its next due date instead.
 * Returns { ical, advancedTo? }.
 */
export function setTodoDone(ical, uid, done, now = Date.now()) {
  const { ical: out, result } = editTodo(
    ical,
    uid,
    (api) => {
      const rrule = api.get('RRULE');
      if (done && rrule) {
        // Repeating: move DUE (and DTSTART with it) to the next occurrence.
        const dueProp = api.get('DUE') || api.get('DTSTART');
        const step = dueProp ? nextDue(dueProp, rrule.value) : null;
        if (!step) throw new Error('This reminder repeats, but its next date could not be worked out — tick it off on your phone');
        shiftDates(api, step.to - step.from);
        api.drop('COMPLETED');
        api.set('STATUS', 'STATUS:NEEDS-ACTION');
        api.set('PERCENT-COMPLETE', 'PERCENT-COMPLETE:0');
        return new Date(step.to).toISOString();
      }
      if (done) {
        api.set('STATUS', 'STATUS:COMPLETED');
        api.set('COMPLETED', `COMPLETED:${fmtUtc(now)}`);
        api.set('PERCENT-COMPLETE', 'PERCENT-COMPLETE:100');
      } else {
        api.set('STATUS', 'STATUS:NEEDS-ACTION');
        api.drop('COMPLETED');
        api.set('PERCENT-COMPLETE', 'PERCENT-COMPLETE:0');
      }
      return null;
    },
    now
  );
  return { ical: out, advancedTo: result };
}

/**
 * The iCalendar text with its to-do `uid` due at `due`: "YYYY-MM-DD" (a day)
 * or an ISO instant. The DUE keeps its form (all-day stays all-day, a TZID
 * stays); DTSTART moves along by the same amount.
 */
export function setTodoDue(ical, uid, due, now = Date.now()) {
  return editTodo(
    ical,
    uid,
    (api) => {
      const cur = api.get('DUE') || api.get('DTSTART');
      const dayOnly = /^\d{4}-\d{2}-\d{2}$/.test(due);
      if (!cur) {
        api.set('DUE', dayOnly ? `DUE;VALUE=DATE:${due.replace(/-/g, '')}` : `DUE:${fmtUtc(Date.parse(due))}`);
        return;
      }
      const from = Date.parse(parseDateValue(cur.params, cur.value).start);
      const to = dayOnly ? Date.parse(`${due}T00:00:00Z`) : Date.parse(due);
      if (Number.isNaN(to)) throw new Error('Not a date');
      shiftDates(api, to - from);
    },
    now
  ).ical;
}

/**
 * The iCalendar text with its to-do `uid` changed to a task's title and/or due
 * (a task's form: YYYY-MM-DD, or local YYYY-MM-DDTHH:MM; null = no date).
 */
export function setTodoFromTask(ical, uid, { title, due }, now = Date.now()) {
  let out = ical;
  if (due) {
    const [y, m, d] = due.slice(0, 10).split('-').map(Number);
    const [hh, mi] = due.slice(11, 16).split(':').map(Number);
    const to = due.length > 10 ? new Date(tzInstant(y, m, d, hh, mi, 0, userTz())).toISOString() : due;
    out = editTodo(
      out,
      uid,
      (api) => {
        const cur = api.get('DUE') || api.get('DTSTART');
        const wasDay = cur && !!parseDateValue(cur.params, cur.value)?.allDay;
        if (!cur || wasDay === (due.length <= 10)) return;
        // From a day to a time or back: a new value, DTSTART in the same form.
        const value = due.length > 10 ? `:${fmtUtc(Date.parse(to))}` : `;VALUE=DATE:${due.replace(/-/g, '')}`;
        for (const name of ['DUE', 'DTSTART']) if (api.get(name)) api.set(name, name + value);
      },
      now
    ).ical;
    out = setTodoDue(out, uid, to, now);
  }
  return editTodo(
    out,
    uid,
    (api) => {
      if (title !== undefined) api.set('SUMMARY', `SUMMARY:${escapeText(title)}`);
      if (due === null) {
        if (api.get('RRULE')) throw new Error('This reminder repeats, so it needs a date');
        api.drop('DUE');
        api.drop('DTSTART');
      }
    },
    now
  ).ical;
}

/** A task made from a reminder was renamed or moved: the reminder follows, so the phone shows the same. */
export async function updateReminderFromTask(taskId, change) {
  const r = db.prepare(`${SELECT} AND r.task_id = ?`).get(taskId);
  if (!r || r.calendar_kind !== 'caldav' || !r.href) return; // none, or from a read-only feed
  const { storedItem, writeItem } = await import('./caldav.js');
  const item = storedItem(r.calendar_id, r.href);
  if (!item) throw new Error('Not found on the calendar server any more — sync and try again');
  await writeItem(r.calendar_id, r.href, setTodoFromTask(item.ical, r.uid, change));
}

/** Move a reminder to another day / time (dragged in the calendar) — written back. */
export async function setReminderDue(id, due) {
  const r = db.prepare(`${SELECT} AND r.id = ?`).get(id);
  if (!r) throw Object.assign(new Error('Reminder not found'), { statusCode: 404 });
  if (r.calendar_kind !== 'caldav' || !r.href) throw Object.assign(new Error(`“${r.calendar_name}” is a read-only feed`), { statusCode: 400 });
  if (!/^\d{4}-\d{2}-\d{2}(T.+)?$/.test(String(due || ''))) throw Object.assign(new Error('due must be YYYY-MM-DD or an ISO time'), { statusCode: 400 });
  const { storedItem, writeItem } = await import('./caldav.js');
  const item = storedItem(r.calendar_id, r.href);
  if (!item) throw Object.assign(new Error('Not found on the calendar server any more — sync and try again'), { statusCode: 404 });
  await writeItem(r.calendar_id, r.href, setTodoDue(item.ical, r.uid, String(due)));
  return { ok: true, reminder: shape(db.prepare(`${SELECT} AND r.id = ?`).get(id) || r) };
}

/** Tick a reminder off (or back on) — written back to the CalDAV server. */
export async function setReminderDone(id, done) {
  const r = db.prepare(`${SELECT} AND r.id = ?`).get(id);
  if (!r) {
    const e = new Error('Reminder not found');
    e.statusCode = 404;
    throw e;
  }
  if (r.calendar_kind !== 'caldav' || !r.href) {
    const e = new Error(`“${r.calendar_name}” is a read-only feed — tick this reminder off where it comes from`);
    e.statusCode = 400;
    throw e;
  }
  const { storedItem, writeItem } = await import('./caldav.js');
  const item = storedItem(r.calendar_id, r.href);
  if (!item) {
    const e = new Error('Not found on the calendar server any more — sync and try again');
    e.statusCode = 404;
    throw e;
  }
  const { ical, advancedTo } = setTodoDone(item.ical, r.uid, !!done);
  await writeItem(r.calendar_id, r.href, ical);
  // Ticked off in Daydeck but without a task yet (e.g. overdue, or from before
  // tasks were made): it gets one, already done, so it's in completed tasks.
  if (done && !advancedTo) {
    const row = db.prepare('SELECT * FROM reminders WHERE id = ?').get(id);
    if (row && !row.task_id && !row.task_made) {
      const taskId = Number(
        db
          .prepare("INSERT INTO tasks (title, notes, due, kind, source, done, completed_at) VALUES (?, ?, ?, 'task', 'reminder', 1, ?)")
          .run(row.title, row.description || '', taskDueOf(row), new Date().toISOString()).lastInsertRowid
      );
      db.prepare('UPDATE reminders SET task_id = ?, task_made = 1 WHERE id = ?').run(taskId, id);
    }
  }
  return { ok: true, advanced_to: advancedTo, reminder: shape(db.prepare(`${SELECT} AND r.id = ?`).get(id) || r) };
}
