import { setting } from '../db.js';
import { versionInfo, versionLabel } from '../version.js';

export default async function (app) {
  app.get('/api/health', () => ({ ok: true, name: 'daydeck', version: versionInfo().version }));

  // The version this backend runs: { version, commit, channel, label }.
  app.get('/api/version', () => {
    const v = versionInfo();
    return { ...v, label: versionLabel(v) };
  });

  app.get('/api/settings', () => ({
    calendar_synced_at: setting('calendar_synced_at') || null,
    calendar_count: setting('calendar_count') || null,
    calendar_last_error: setting('calendar_last_error') || null,
  }));
}
