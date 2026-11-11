// CalDAV account settings + event CRUD (writes go to the CalDAV server,
// the NAS-side calendar stays the single source of truth).
import { db, setting } from '../db.js';
import {
  caldavAccount,
  saveCaldavAccount,
  removeCaldavAccount,
  discoverCalendars,
  createEvent,
  updateEvent,
  deleteEvent,
} from '../caldav.js';

// Wrap CalDAV calls so failures become clean 4xx/5xx JSON errors.
async function call(reply, fn) {
  try {
    return await fn();
  } catch (e) {
    const code = /authentication|401|not configured|not found|cannot be|required|valid|failed: HTTP 4/.test(e.message)
      ? 400
      : 502;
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
    const url = String(body.url || '').trim();
    const user = String(body.user || '').trim();
    const token = String(body.token || '').trim();
    if (url && !/^https?:\/\//.test(url)) {
      return reply.code(400).send({ error: 'URL must start with http:// or https://' });
    }
    if (!caldavAccount().configured && (!url || !user || !token)) {
      return reply.code(400).send({ error: 'URL, user and app token are required' });
    }
    return saveCaldavAccount({
      url,
      user,
      token: token || undefined,
      insecure: body.insecure === undefined ? undefined : !!body.insecure,
    });
  });

  app.delete('/api/caldav', () => removeCaldavAccount());

  app.post('/api/caldav/discover', async (req, reply) =>
    call(reply, async () => {
      const found = await discoverCalendars();
      const ids = found.map((c) => c.id);
      if (ids.length) {
        // Sync right away so events appear immediately.
        const { syncCaldavCalendar } = await import('../caldav.js');
        const rows = db.prepare(`SELECT * FROM calendars WHERE id IN (${ids.map(() => '?').join(',')})`).all(...ids);
        await Promise.allSettled(rows.map((r) => syncCaldavCalendar(r)));
      }
      return {
        calendars: db.prepare("SELECT * FROM calendars WHERE kind = 'caldav' ORDER BY id").all(),
        found: found.length,
      };
    })
  );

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
    call(reply, () => deleteEvent(Number(req.params.id)))
  );
}
