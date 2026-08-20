import { db, setting, setSetting, listCalendars, getCalendar, nextColor } from '../db.js';
import { verifyPin, signToken } from '../auth.js';
import { syncCalendar, syncAll } from '../ics.js';

export default async function (app) {
  app.get('/api/health', () => ({ ok: true, name: 'daydeck', version: '1.0.0' }));

  app.get('/api/me', () => ({ authenticated: true }));

  app.post('/api/login', (req, reply) => {
    const pin = String(req.body?.pin ?? '').trim();
    if (!pin || !verifyPin(pin)) {
      return reply.code(401).send({ error: 'Wrong PIN' });
    }
    // NOTE: setCookie is synchronous in @fastify/cookie v11 and returns the
    // reply object, which is thenable — never await it.
    reply.setCookie('dash_session', signToken(), {
      path: '/',
      httpOnly: true,
      sameSite: 'lax',
      maxAge: 60 * 60 * 24 * 30,
    });
    return { ok: true };
  });

  app.post('/api/logout', (req, reply) => {
    reply.clearCookie('dash_session', { path: '/' });
    return { ok: true };
  });

  app.get('/api/settings', () => ({
    calendar_synced_at: setting('calendar_synced_at') || null,
    calendar_count: setting('calendar_count') || null,
    calendar_last_error: setting('calendar_last_error') || null,
  }));

  function validateCalendarUrl(url) {
    if (!/^https?:\/\//.test(url)) return 'URL must start with http:// or https://';
    return null;
  }

  app.get('/api/calendars', () => listCalendars());

  app.post('/api/calendars', async (req, reply) => {
    const body = req.body || {};
    const name = String(body.name || '').trim();
    const url = String(body.url || '').trim();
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

  app.patch('/api/calendars/:id', (req, reply) => {
    const cal = getCalendar(Number(req.params.id));
    if (!cal) return reply.code(404).send({ error: 'Calendar not found' });
    const body = req.body || {};
    const sets = [];
    const args = [];
    if (body.name !== undefined) {
      const name = String(body.name).trim();
      if (!name) return reply.code(400).send({ error: 'Calendar name cannot be empty' });
      sets.push('name = ?');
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
      const url = String(body.url).trim();
      const urlErr = validateCalendarUrl(url);
      if (urlErr) return reply.code(400).send({ error: urlErr });
      const dup = db.prepare('SELECT id FROM calendars WHERE url = ? AND id != ?').get(url, cal.id);
      if (dup) return reply.code(400).send({ error: 'A calendar with this URL already exists' });
      sets.push('url = ?');
      args.push(url);
    }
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
  app.get('/api/events', (req) => {
    const from = String(req.query.from || '').slice(0, 10);
    const to = String(req.query.to || '').slice(0, 10);
    const fromIso = `${from}T00:00:00Z`;
    const toIso = `${to}T23:59:59Z`;
    return db
      .prepare(
        `SELECT e.*, c.name AS calendar_name, c.color AS calendar_color
         FROM events e
         LEFT JOIN calendars c ON c.id = e.calendar_id
         WHERE c.enabled = 1 AND e.start <= ? AND (e.end IS NULL OR e.end >= ?)
         ORDER BY e.start ASC`
      )
      .all(toIso, fromIso);
  });
}
