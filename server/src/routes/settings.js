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

// The default Today layout, per device type. Keep in sync with CURATED in
// client/src/lib/widgets.js (today-layout.test.mjs checks that they match).
export const DEFAULT_TODAY_LAYOUTS = {
  desktop: [
    { id: 'schedule', w: 8, h: 7 },
    { id: 'tasks', w: 4, h: 7 },
    { id: 'study', w: 5, h: 4 },
    { id: 'studyadd', w: 4, h: 4 },
    { id: 'routines', w: 3, h: 4 },
  ],
  phone: [
    { id: 'tasks', w: 12, h: 6 },
    { id: 'schedule', w: 12, h: 6 },
    { id: 'quests', w: 12, h: 5 },
    { id: 'routines', w: 12, h: 5 },
    { id: 'study', w: 12, h: 4 },
    { id: 'studyadd', w: 12, h: 4 },
    { id: 'work', w: 12, h: 3 },
    { id: 'notes', w: 12, h: 4 },
  ],
};

// One-time (Dec 2026, v1.21): every install switches to the new default
// layout once, on desktop and phone. It's written into the saved layouts
// (not deleted), because clients take a saved layout over their local copy —
// so every device, older desktop apps included, picks it up on its next
// load. The marker makes sure it never happens again: whatever the user
// arranges afterwards is kept.
const DEFAULT_APPLIED = 'today_layout_default_applied';
export function applyDefaultLayoutOnce() {
  if (setting(DEFAULT_APPLIED)) return false;
  for (const device of LAYOUT_DEVICES) setSetting(layoutKey(device), JSON.stringify(DEFAULT_TODAY_LAYOUTS[device]));
  setSetting(DEFAULT_APPLIED, new Date().toISOString());
  return true;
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
  if (applyDefaultLayoutOnce()) console.log('[today] default layout applied (one-time)');
  app.get('/api/health', () => ({ ok: true, name: 'daydeck', version: versionInfo().version }));

  // The version this backend runs: { version, commit, channel, label }.
  app.get('/api/version', () => {
    const v = versionInfo();
    return { ...v, label: versionLabel(v) };
  });

  // ?device=desktop|phone → { device, layout } (layout null = never saved: the
  // client uses its local copy or the default and uploads it; since the
  // one-time default above, every install has both saved).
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
