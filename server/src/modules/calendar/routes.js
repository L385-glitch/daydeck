// CalDAV account settings + event CRUD (writes go to the CalDAV server,
// the NAS-side calendar stays the single source of truth).
import { db, setting, setSetting, calendarVersion } from '../../db.js';
import {
  caldavAccount,
  saveCaldavAccount,
  checkCaldavLogin,
  removeCaldavAccount,
  discoverCalendars,
  createEvent,
  updateEvent,
  deleteEvent,
  ensureCaldavFresh,
} from '../../caldav.js';
import { restoreStudyEvents } from '../../studysync.js';

// Wrap CalDAV calls so failures become clean 4xx/5xx JSON errors.
async function call(reply, fn) {
  try {
    return await fn();
  } catch (e) {
    const code =
      e.status ||
      (/authentication|401|not configured|not found|cannot be|required|valid|failed: HTTP 4/.test(e.message) ? 400 : 502);
    return reply.code(code).send({ error: e.message });
  }
}

export default async function (app) {
  app.get('/api/caldav', () => ({
    ...caldavAccount(),
    calendars: db.prepare("SELECT COUNT(*) AS n FROM calendars WHERE kind = 'caldav'").get().n,
    synced_at: setting('calendar_synced_at') || null,
  }));

  app.put('/api/caldav', async (req, reply) => {
    const body = req.body || {};
    // Forward only the fields that were actually sent (partial saves keep the rest).
    const fields = {};
    if (body.url !== undefined) {
      fields.url = String(body.url).trim();
      if (fields.url && !/^https?:\/\//.test(fields.url)) {
        return reply.code(400).send({ error: 'URL must start with http:// or https://' });
      }
    }
    if (body.user !== undefined) fields.user = String(body.user).trim();
    if (body.token !== undefined && String(body.token).trim()) fields.token = String(body.token).trim();
    if (body.insecure !== undefined) fields.insecure = !!body.insecure;
    if (!caldavAccount().configured && !(fields.url && fields.user && fields.token)) {
      return reply.code(400).send({ error: 'URL, user and app token are required' });
    }
    // Checked first: a typo doesn't replace a login that works.
    return call(reply, async () => {
      await checkCaldavLogin(fields);
      return saveCaldavAccount(fields);
    });
  });

  app.delete('/api/caldav', () => removeCaldavAccount());

  app.post('/api/caldav/discover', async (req, reply) =>
    call(reply, async () => {
      const found = await discoverCalendars();
      const ids = found.map((c) => c.id);
      if (ids.length) {
        // Sync right away so events appear immediately.
        const { syncCaldavCalendar } = await import('../../caldav.js');
        const rows = db.prepare(`SELECT * FROM calendars WHERE id IN (${ids.map(() => '?').join(',')})`).all(...ids);
        const synced = await Promise.allSettled(rows.map((r) => syncCaldavCalendar(r)));
        // Study entries of an account connected before (in the background). Only
        // when every calendar was read: otherwise an event could be added twice.
        if (synced.every((r) => r.status === 'fulfilled')) restoreStudyEvents().catch((e) => console.warn(`[study] calendar events not restored: ${e.message}`));
      }
      return {
        calendars: db.prepare("SELECT * FROM calendars WHERE kind = 'caldav' ORDER BY id").all(),
        found: found.length,
      };
    })
  );

  // ---- live updates ----------------------------------------------------------
  // Open clients poll this every few seconds while visible. It pulls CalDAV
  // changes (at most every LIVE_MAX_AGE_MS, never longer than 4s per call) and
  // returns a counter that changes whenever any calendar's events changed.
  app.get('/api/calendar/live', async (req, reply) => {
    // The browser's timezone: new events are written in it (so repeats follow DST).
    const tz = String(req.query.tz || '');
    if (tz && tz !== setting('user_tz') && /^[A-Za-z_]+(\/[A-Za-z0-9_+-]+)*$/.test(tz)) setSetting('user_tz', tz);
    const timeout = new Promise((r) => setTimeout(r, 4000));
    await Promise.race([ensureCaldavFresh(Number(process.env.LIVE_MAX_AGE_MS || 8000)).catch(() => {}), timeout]);
    reply.header('Cache-Control', 'no-store');
    return { version: calendarVersion() };
  });

  // ---- events ----------------------------------------------------------------

  app.post('/api/events', async (req, reply) => {
    const body = req.body || {};
    const calendarId = Number(body.calendar_id);
    if (!calendarId) return reply.code(400).send({ error: 'calendar_id is required' });
    return call(reply, () => createEvent(calendarId, body));
  });

  app.patch('/api/events/:id', async (req, reply) =>
    call(reply, () => updateEvent(Number(req.params.id), req.body || {}))
  );

  app.delete('/api/events/:id', async (req, reply) =>
    call(reply, () => deleteEvent(Number(req.params.id), req.query.scope === 'all' ? 'all' : 'this'))
  );
}
