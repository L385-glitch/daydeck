// Calendar sources (ICS feeds + CalDAV calendars), sync status and the merged
// events feed. Split out of routes/settings.js unchanged.
import { db, setting, setSetting, delSetting, listCalendars, getCalendar, nextColor, studyCalendarId } from '../../db.js';
import { syncCalendar, syncAll } from '../../ics.js';
import { LOST_LINK, taskTimes } from '../../studysync.js';
import { remindersBetween, overdueReminders, reminderAsEvent, setReminderDone, setReminderDue } from '../../reminders.js';
import { tr } from '../../i18n.js';

export default async function (app) {
  function validateCalendarUrl(url) {
    if (!/^https?:\/\//.test(url)) return 'URL must start with http:// or https:// (or webcal://)';
    return null;
  }
  // iCloud and Outlook hand out webcal:// links: the same feed over https.
  const feedUrl = (raw) => String(raw || '').trim().replace(/^webcals?:\/\//i, 'https://');

  app.get('/api/calendars', () => {
    const studyId = studyCalendarId();
    return listCalendars().map((c) => ({ ...c, is_study: c.id === studyId }));
  });

  app.post('/api/calendars', async (req, reply) => {
    const body = req.body || {};
    const name = String(body.name || '').trim();
    const url = feedUrl(body.url);
    const color = String(body.color || '').trim() || nextColor();
    if (!name) return reply.code(400).send({ error: 'Calendar name is required' });
    if (!url) return reply.code(400).send({ error: 'Calendar URL is required' });
    const urlErr = validateCalendarUrl(url);
    if (urlErr) return reply.code(400).send({ error: urlErr });
    const dup = db.prepare('SELECT id FROM calendars WHERE url = ?').get(url);
    if (dup) return reply.code(400).send({ error: 'A calendar with this URL already exists' });
    const info = db
      .prepare('INSERT INTO calendars (name, url, color) VALUES (?, ?, ?)')
      .run(name, url, color);
    const cal = getCalendar(info.lastInsertRowid);
    // Sync right away so events appear immediately; failures stay on the row.
    try {
      const n = await syncCalendar(cal);
      return reply.code(201).send({ ...getCalendar(cal.id), synced: n });
    } catch (e) {
      db.prepare('UPDATE calendars SET last_error = ? WHERE id = ?').run(e.message, cal.id);
      return reply.code(201).send({ ...getCalendar(cal.id), synced: null, error: e.message });
    }
  });

  app.patch('/api/calendars/:id', async (req, reply) => {
    const cal = getCalendar(Number(req.params.id));
    if (!cal) return reply.code(404).send({ error: 'Calendar not found' });
    const body = req.body || {};
    const sets = [];
    const args = [];
    if (body.name !== undefined) {
      const name = String(body.name).trim();
      if (!name) return reply.code(400).send({ error: 'Calendar name cannot be empty' });
      sets.push('name = ?', 'name_own = 1');
      args.push(name);
    }
    if (body.color !== undefined) {
      sets.push('color = ?');
      args.push(String(body.color).trim() || cal.color);
    }
    if (body.enabled !== undefined) {
      sets.push('enabled = ?');
      args.push(body.enabled ? 1 : 0);
    }
    if (body.url !== undefined) {
      const url = feedUrl(body.url);
      const urlErr = validateCalendarUrl(url);
      if (urlErr) return reply.code(400).send({ error: urlErr });
      const dup = db.prepare('SELECT id FROM calendars WHERE url = ? AND id != ?').get(url, cal.id);
      if (dup) return reply.code(400).send({ error: 'A calendar with this URL already exists' });
      if (url !== cal.url) {
        if (cal.kind === 'caldav') return reply.code(400).send({ error: 'This calendar belongs to an account: change the login instead' });
        // Loaded first: a wrong link doesn't replace one that works.
        try {
          await syncCalendar({ ...cal, url });
        } catch (e) {
          return reply.code(400).send({ error: `The new link couldn’t be loaded, so the old one stays. ${e.message}` });
        }
        sets.push('url = ?');
        args.push(url);
      }
    }
    if (body.study === true) setSetting('study_calendar_id', String(cal.id));
    else if (body.study === false) delSetting('study_calendar_id');
    if (sets.length) {
      args.push(cal.id);
      db.prepare(`UPDATE calendars SET ${sets.join(', ')} WHERE id = ?`).run(...args);
    }
    return getCalendar(cal.id);
  });

  app.delete('/api/calendars/:id', (req, reply) => {
    const cal = getCalendar(Number(req.params.id));
    if (!cal) return reply.code(404).send({ error: 'Calendar not found' });
    const tx = db.transaction(() => {
      db.prepare('DELETE FROM events WHERE calendar_id = ?').run(cal.id);
      db.prepare('DELETE FROM calendars WHERE id = ?').run(cal.id);
    });
    tx();
    setSetting('calendar_count', String(db.prepare('SELECT COUNT(*) AS n FROM events').get().n));
    return { ok: true };
  });

  app.post('/api/calendars/:id/sync', async (req, reply) => {
    const cal = getCalendar(Number(req.params.id));
    if (!cal) return reply.code(404).send({ error: 'Calendar not found' });
    try {
      const n = await syncCalendar(cal);
      return { ok: true, count: n, synced_at: getCalendar(cal.id).last_synced_at };
    } catch (e) {
      db.prepare('UPDATE calendars SET last_error = ? WHERE id = ?').run(e.message, cal.id);
      return reply.code(502).send({ error: e.message });
    }
  });

  app.get('/api/calendar/status', () => {
    const cals = listCalendars();
    const synced = cals.filter((c) => c.last_synced_at);
    const errors = cals.filter((c) => c.last_error);
    return {
      synced_at: synced.length ? synced.map((c) => c.last_synced_at).sort().at(-1) : null,
      count: cals.reduce((sum, c) => sum + (c.event_count || 0), 0),
      last_error: errors.length ? errors.map((c) => `"${c.name}": ${c.last_error}`).join('; ') : null,
      configured: cals.some((c) => c.enabled),
    };
  });

  app.post('/api/calendar/sync', async (req, reply) => {
    const cals = listCalendars().filter((c) => c.enabled);
    if (!cals.length) return reply.code(400).send({ error: 'No calendars configured' });
    try {
      const n = await syncAll();
      return { ok: true, count: n, synced_at: setting('calendar_synced_at') };
    } catch (e) {
      return reply.code(502).send({ error: e.message });
    }
  });

  // Events overlapping [from, to]. Dates are YYYY-MM-DD (local); storage is UTC,
  // so widen by treating them as UTC bounds and let the client filter the view.
  // Open study items and tasks with a due date are merged in (all day, or at their time),
  // so tasks, deadlines and exams show up in the calendar views (sync-back).
  // Reminders: due between two days, plus (overdue=1) open ones due before `from`.
  app.get('/api/reminders', (req) => {
    const from = String(req.query.from || '').slice(0, 10);
    const to = String(req.query.to || from).slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to)) return { reminders: [] };
    const list = remindersBetween(from, to);
    return { reminders: req.query.overdue === '1' ? [...overdueReminders(from), ...list] : list };
  });
  // Tick off / untick ({ done }) or move ({ due: YYYY-MM-DD | ISO time }) —
  // written back to the CalDAV server.
  app.patch('/api/reminders/:id', async (req, reply) => {
    try {
      if (req.body?.due !== undefined) return await setReminderDue(Number(req.params.id), req.body.due);
      return await setReminderDone(Number(req.params.id), !!req.body?.done);
    } catch (e) {
      return reply.code(e.statusCode || e.status || 502).send({ error: e.message });
    }
  });

  app.get('/api/events', (req) => {
    const from = String(req.query.from || '').slice(0, 10);
    const to = String(req.query.to || '').slice(0, 10);
    const fromIso = `${from}T00:00:00Z`;
    const toIso = `${to}T23:59:59Z`;
    const events = db
      .prepare(
        `SELECT e.*, c.name AS calendar_name, c.color AS calendar_color, c.kind AS calendar_kind
         FROM events e
         LEFT JOIN calendars c ON c.id = e.calendar_id
         WHERE c.enabled = 1 AND e.start <= ? AND (e.end IS NULL OR e.end >= ?)
         ORDER BY e.start ASC`
      )
      .all(toIso, fromIso);
    const tasks = db
      .prepare(
        `SELECT id, title, notes, due, due_end, kind
         FROM tasks
         WHERE done = 0 AND due IS NOT NULL AND substr(due, 1, 10) >= ? AND substr(due, 1, 10) <= ?
           AND (caldav_href IS NULL OR (${LOST_LINK}))
           AND id NOT IN (SELECT task_id FROM reminders WHERE task_id IS NOT NULL)`
      )
      .all(from, to);
    // Open reminders (to-dos of synced calendars) on their due day; a reminder
    // ticked off leaves the calendar (it's in completed tasks then).
    for (const r of remindersBetween(from, to, { open: true })) events.push(reminderAsEvent(r));
    for (const t of tasks) {
      const at = taskTimes(t);
      events.push({
        id: `task-${t.id}`,
        uid: `task-${t.id}`,
        calendar_id: -1,
        title: t.title,
        description: t.notes || '',
        location: '',
        start: at.all_day ? `${at.start}T00:00:00Z` : at.start,
        end: at.all_day ? `${at.end}T23:59:59Z` : at.end,
        all_day: at.all_day ? 1 : 0,
        calendar_name: tr('Tasks'),
        calendar_color: '#f59e0b',
      });
    }
    return events;
  });
}
