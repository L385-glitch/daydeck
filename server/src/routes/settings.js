import { setting } from '../db.js';

export default async function (app) {
  app.get('/api/health', () => ({ ok: true, name: 'daydeck', version: '1.0.0' }));

  app.get('/api/settings', () => ({
    calendar_synced_at: setting('calendar_synced_at') || null,
    calendar_count: setting('calendar_count') || null,
    calendar_last_error: setting('calendar_last_error') || null,
  }));
}
