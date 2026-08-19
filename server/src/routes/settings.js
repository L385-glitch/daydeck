import { db, setting, setSetting } from '../db.js';
import { verifyPin, signToken } from '../auth.js';
import { syncFromUrl } from '../ics.js';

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
    calendar_url: setting('calendar_url') || null,
    calendar_synced_at: setting('calendar_synced_at') || null,
    calendar_count: setting('calendar_count') || null,
    calendar_last_error: setting('calendar_last_error') || null,
  }));

  app.post('/api/settings', (req, reply) => {
    const body = req.body || {};
    if (body.calendar_url !== undefined) {
      const url = String(body.calendar_url || '').trim();
      if (url && !/^https?:\/\//.test(url)) {
        return reply.code(400).send({ error: 'calendar_url must start with http:// or https://' });
      }
      setSetting('calendar_url', url);
    }
    return { ok: true };
  });

  app.get('/api/calendar/status', () => ({
    synced_at: setting('calendar_synced_at') || null,
    count: setting('calendar_count') || null,
    last_error: setting('calendar_last_error') || null,
    configured: !!setting('calendar_url'),
  }));

  app.post('/api/calendar/sync', async (req, reply) => {
    const url = setting('calendar_url');
    if (!url) return reply.code(400).send({ error: 'No calendar URL configured' });
    try {
      const n = await syncFromUrl(url);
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
      .prepare('SELECT * FROM events WHERE start <= ? AND (end IS NULL OR end >= ?) ORDER BY start ASC')
      .all(toIso, fromIso);
  });
}
