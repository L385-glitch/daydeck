import { setting, setSetting } from '../db.js';

// The Today page's widget layout, one per device type: phones (one column)
// and desktops/tablets. Stored in the DB (settings), so it's the same on
// every device of that type and part of backups. The server only checks the
// shape; which widget ids exist is the client's business (lib/widgets.js).
const LAYOUT_DEVICES = ['desktop', 'phone'];
const layoutKey = (device) => `today_layout_${device}`;
const MAX_WIDGETS = 60;

export function cleanLayout(list) {
  if (!Array.isArray(list) || list.length > MAX_WIDGETS) return null;
  const seen = new Set();
  const out = [];
  for (const l of list) {
    const id = typeof l?.id === 'string' ? l.id.trim() : '';
    if (!/^[a-z0-9_-]{1,40}$/i.test(id) || seen.has(id)) continue;
    const w = Math.round(Number(l.w));
    const h = Math.round(Number(l.h));
    if (!(w >= 1 && w <= 24 && h >= 1 && h <= 24)) continue;
    seen.add(id);
    out.push({ id, w, h });
  }
  return out;
}

function storedLayout(device) {
  try {
    return cleanLayout(JSON.parse(setting(layoutKey(device)) || 'null'));
  } catch {
    return null;
  }
}
import { versionInfo, versionLabel } from '../version.js';

export default async function (app) {
  app.get('/api/health', () => ({ ok: true, name: 'daydeck', version: versionInfo().version }));

  // The version this backend runs: { version, commit, channel, label }.
  app.get('/api/version', () => {
    const v = versionInfo();
    return { ...v, label: versionLabel(v) };
  });

  // ?device=desktop|phone → { device, layout } (layout null = never saved: the
  // client uses its local copy or the default and uploads it).
  app.get('/api/today/layout', (req, reply) => {
    const device = req.query?.device;
    if (!LAYOUT_DEVICES.includes(device)) return reply.code(400).send({ error: 'device must be desktop or phone' });
    return { device, layout: storedLayout(device) };
  });

  // { device, layout: [{ id, w, h }, …] } → { device, layout } as stored.
  app.put('/api/today/layout', (req, reply) => {
    const device = req.body?.device;
    if (!LAYOUT_DEVICES.includes(device)) return reply.code(400).send({ error: 'device must be desktop or phone' });
    const layout = cleanLayout(req.body?.layout);
    if (!layout) return reply.code(400).send({ error: `layout must be a list of at most ${MAX_WIDGETS} widgets` });
    setSetting(layoutKey(device), JSON.stringify(layout));
    return { device, layout };
  });

  app.get('/api/settings', () => ({
    calendar_synced_at: setting('calendar_synced_at') || null,
    calendar_count: setting('calendar_count') || null,
    calendar_last_error: setting('calendar_last_error') || null,
  }));
}
