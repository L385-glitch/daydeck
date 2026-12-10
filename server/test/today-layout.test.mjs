// Today layout in the DB: one per device type (desktop, phone).
// Run from server/: npm run test:modules  (uses a throwaway DATA_DIR)
import assert from 'node:assert/strict';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { makeApp, t, summary } from './harness.mjs';

const src = process.argv[2] || new URL('../src', import.meta.url).pathname;
const imp = (f) => import(pathToFileURL(path.join(src, f)).href);
const { setting } = await imp('db.js');
const settings = (await imp('routes/settings.js')).default;
const { app, call } = makeApp();
await settings(app);

const { DEFAULT_TODAY_LAYOUTS, applyDefaultLayoutOnce } = await imp('routes/settings.js');
const fs = await import('node:fs');

await t('starting the server applies the default layout once (desktop and phone)', async () => {
  for (const device of ['desktop', 'phone']) {
    const r = await call('GET', `/api/today/layout?device=${device}`);
    assert.deepEqual(r.body, { device, layout: DEFAULT_TODAY_LAYOUTS[device] });
  }
  assert.ok(setting('today_layout_default_applied'));
});

await t('the server default matches the client default (lib/widgets.js)', () => {
  const js = fs.readFileSync(new URL('../../client/src/lib/widgets.js', import.meta.url), 'utf8');
  const block = js.slice(js.indexOf('const CURATED = {'), js.indexOf('};', js.indexOf('const CURATED = {')));
  for (const device of ['desktop', 'phone']) {
    const part = block.slice(block.indexOf(`${device}: [`), block.indexOf(']', block.indexOf(`${device}: [`)));
    const list = [...part.matchAll(/\{ id: '([a-z0-9_-]+)', w: (\d+), h: (\d+) \}/g)].map((m) => ({ id: m[1], w: +m[2], h: +m[3] }));
    assert.deepEqual(list, DEFAULT_TODAY_LAYOUTS[device], device);
  }
});

await t('desktop and phone layouts are saved separately in the settings', async () => {
  const desk = [{ id: 'schedule', w: 8, h: 4 }, { id: 'tasks', w: 4, h: 3 }];
  const phone = [{ id: 'tasks', w: 12, h: 3 }];
  assert.deepEqual((await call('PUT', '/api/today/layout', { device: 'desktop', layout: desk })).body.layout, desk);
  await call('PUT', '/api/today/layout', { device: 'phone', layout: phone });
  assert.deepEqual((await call('GET', '/api/today/layout?device=desktop')).body.layout, desk);
  assert.deepEqual((await call('GET', '/api/today/layout?device=phone')).body.layout, phone);
  assert.deepEqual(JSON.parse(setting('today_layout_phone')), phone);
});

await t('only once: a layout saved afterwards is kept on the next start', async () => {
  assert.equal(applyDefaultLayoutOnce(), false);
  await settings(makeApp().app); // a restart registers the routes again
  assert.deepEqual((await call('GET', '/api/today/layout?device=phone')).body.layout, [{ id: 'tasks', w: 12, h: 3 }]);
});

await t('the shape is cleaned: bad entries and duplicates are dropped, sizes rounded', async () => {
  const r = await call('PUT', '/api/today/layout', {
    device: 'desktop',
    layout: [{ id: 'tasks', w: 4.4, h: '3' }, { id: 'tasks', w: 2, h: 2 }, { id: 'x y', w: 2, h: 2 }, { id: 'notes', w: 0, h: 2 }, null, 'nope'],
  });
  assert.deepEqual(r.body.layout, [{ id: 'tasks', w: 4, h: 3 }]);
  assert.deepEqual((await call('PUT', '/api/today/layout', { device: 'desktop', layout: [] })).body.layout, []);
});

await t('bad requests are rejected and change nothing', async () => {
  const before = setting('today_layout_desktop');
  assert.equal((await call('GET', '/api/today/layout?device=tablet')).code, 400);
  assert.equal((await call('PUT', '/api/today/layout', { device: 'tv', layout: [] })).code, 400);
  assert.equal((await call('PUT', '/api/today/layout', { device: 'desktop', layout: { id: 'tasks' } })).code, 400);
  const many = Array.from({ length: 61 }, (_, i) => ({ id: `w${i}`, w: 2, h: 2 }));
  assert.equal((await call('PUT', '/api/today/layout', { device: 'desktop', layout: many })).code, 400);
  assert.equal(setting('today_layout_desktop'), before);
});

summary();
