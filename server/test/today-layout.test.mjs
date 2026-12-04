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

await t('a device type without a saved layout gets null', async () => {
  for (const device of ['desktop', 'phone']) {
    const r = await call('GET', `/api/today/layout?device=${device}`);
    assert.deepEqual(r.body, { device, layout: null });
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
