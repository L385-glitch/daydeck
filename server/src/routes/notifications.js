import { setting, setSetting, delSetting } from '../db.js';
import { ntfyUrl, ntfyTopic, isEnabled, DEFAULT_URL, runCheck, sendTest, collectDue, notifyFrom } from '../notify.js';

export default async function (app) {
  app.get('/api/notifications', () => ({
    enabled: isEnabled(),
    url: (setting('ntfy_url') || '').trim() || null,
    env_url: process.env.NTFY_URL || null,
    default_url: DEFAULT_URL,
    topic: (setting('ntfy_topic') || '').trim() || null,
    env_topic: process.env.NTFY_TOPIC || null,
    effective_url: ntfyUrl(),
    effective_topic: ntfyTopic() || null,
    from: notifyFrom(), // when tasks due today are announced
    last_sent: setting('ntfy_last_sent') || null,
    last_error: setting('ntfy_last_error') || null,
  }));

  app.patch('/api/notifications', (req, reply) => {
    const body = req.body || {};
    if ('enabled' in body) setSetting('ntfy_enabled', body.enabled ? '1' : '0');
    if ('url' in body) {
      const url = String(body.url ?? '').trim().replace(/\/+$/, '');
      if (!url) {
        delSetting('ntfy_url');
      } else {
        if (!/^https?:\/\//.test(url)) return reply.code(400).send({ error: 'URL must start with http:// or https://' });
        setSetting('ntfy_url', url);
      }
    }
    if ('topic' in body) {
      const topic = String(body.topic ?? '').trim();
      if (!topic) delSetting('ntfy_topic');
      else setSetting('ntfy_topic', topic);
    }
    if ('from' in body) {
      if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(String(body.from))) return reply.code(400).send({ error: 'The time must be HH:MM' });
      setSetting('notify_from', String(body.from));
    }
    return { ok: true };
  });

  app.post('/api/notifications/test', async (req, reply) => {
    try {
      await sendTest();
      return { ok: true };
    } catch (e) {
      return reply.code(502).send({ error: `Test notification failed: ${e.message}` });
    }
  });

  // Everything that needs a reminder right now, from the enabled modules
  // ({ key, title, message, tag }). Read-only: nothing is marked as sent —
  // the desktop app polls this and remembers per computer what it has shown
  // (independent of the ntfy channel and its dedupe table).
  app.get('/api/notifications/due', () => ({ items: collectDue(), now: new Date().toISOString() }));

  // Run the due/overdue check immediately (Settings → Check now)
  app.post('/api/notifications/check', async (req, reply) => {
    try {
      return await runCheck();
    } catch (e) {
      return reply.code(500).send({ error: e.message });
    }
  });
}
