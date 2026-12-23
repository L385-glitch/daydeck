// Two devices at once: the change counter (src/changes.js) and the same note
// edited on both. Plus the forecast while the weather service is down.
// Run: npm run test:tasks --workspace server (uses a temp DATA_DIR)
import assert from 'node:assert/strict';
import Fastify from 'fastify';
import { t, summary } from './harness.mjs';

const { default: registerRoutes } = await import('../src/routes/index.js');
const { db, setSetting } = await import('../src/db.js');
const mods = await import('../src/modules/index.js');
const app = Fastify();
await app.register(registerRoutes);
await app.ready();
mods.setEnabledModules(['calendar', 'tasks', 'study', 'notes']);

const as = (client) => async (method, url, payload) => {
  const r = await app.inject({ method, url, payload, headers: client ? { 'x-daydeck-client': client } : {} });
  return { code: r.statusCode, body: r.json() };
};
const laptop = as('laptop');
const phone = as('phone');
const seen = async (dev) => (await dev('GET', '/api/changes')).body.changes;
const pause = () => new Promise((r) => setTimeout(r, 5));

console.log('changes from other devices');
await t("a change is news for the others, not for the device that made it", async () => {
  const [l, p] = [await seen(laptop), await seen(phone)];
  assert.equal((await phone('POST', '/api/tasks', { title: 'Milk' })).code, 200);
  assert.equal(await seen(phone), p);
  assert.notEqual(await seen(laptop), l);
});
await t('reading, refused writes and the Today layout are no news', async () => {
  const l = await seen(laptop);
  await phone('GET', '/api/tasks');
  assert.equal((await phone('PATCH', '/api/tasks/999999', { title: 'x' })).code, 404);
  await phone('PUT', '/api/today/layout', { device: 'phone', layout: [{ id: 'tasks', w: 12, h: 6 }] });
  await phone('POST', '/api/study/courses/sync');
  assert.equal(await seen(laptop), l);
});

console.log('one note on two devices');
const make = async (body) => {
  const r = await laptop('POST', '/api/notes', { title: 'Trip', body });
  assert.equal(r.code, 200);
  return r.body;
};
const count = () => db.prepare('SELECT COUNT(*) AS n FROM notes').get().n;
await t('both texts are kept, the typed one in the note itself', async () => {
  const n = await make('# Trip\nhotel');
  await pause();
  const r1 = await phone('PATCH', `/api/notes/${n.id}`, { title: 'Trip', body: '# Trip\nhotel booked', base: n.updated_at });
  assert.equal(r1.body.other_version, undefined, 'started from the newest version');
  await pause();
  const r2 = await laptop('PATCH', `/api/notes/${n.id}`, { title: 'Trip', body: '# Trip\ntrain', base: n.updated_at });
  assert.equal(r2.body.body, '# Trip\ntrain');
  assert.equal(r2.body.other_version.title, 'Trip (other version)');
  assert.equal(r2.body.other_version.body, '# Trip (other version)\nhotel booked');
  const before = count();
  await pause();
  // The laptop goes on typing, even when an answer got lost and its base is old.
  await laptop('PATCH', `/api/notes/${n.id}`, { title: 'Trip', body: '# Trip\ntrai', base: n.updated_at });
  assert.equal(count(), before, 'no copy of its own text');
});
await t('nothing is copied when nothing would be lost', async () => {
  const n = await make('# Trip\nhotel');
  await pause();
  await phone('PATCH', `/api/notes/${n.id}`, { body: '# Trip\nhotel\nbus', base: n.updated_at });
  const before = count();
  await laptop('PATCH', `/api/notes/${n.id}`, { body: '# Trip\nhotel\nbus\ntaxi', base: n.updated_at });
  await phone('PATCH', `/api/notes/${n.id}`, { body: 'from an older app, without a base' });
  assert.equal(count(), before);
});
await t('an empty note goes, unless the other device wrote in it', async () => {
  const a = await make('# ');
  const b = await make('# ');
  await phone('PATCH', `/api/notes/${b.id}`, { title: 'Hi', body: '# Hi', base: '' });
  await laptop('DELETE', `/api/notes/${a.id}?permanent=1&base=`);
  assert.equal((await laptop('DELETE', `/api/notes/${b.id}?permanent=1&base=`)).body.kept, true);
  const ids = (await laptop('GET', '/api/notes')).body.map((x) => x.id);
  assert.ok(!ids.includes(a.id) && ids.includes(b.id));
});
await t("pinning doesn't change when a note was edited", async () => {
  const n = await make('# Trip\nhotel');
  const e = (await laptop('PATCH', `/api/notes/${n.id}`, { body: '# Trip\nx' })).body.updated_at;
  await pause();
  assert.equal((await laptop('PATCH', `/api/notes/${n.id}`, { pinned: true })).body.updated_at, e);
  assert.equal((await laptop('PATCH', `/api/notes/${n.id}`, { widget: true })).body.updated_at, e);
  assert.equal((await laptop('PATCH', `/api/notes/${n.id}`, { body: '# Trip\nx' })).body.updated_at, e, 'same text');
});

console.log('weather');
await t('the last forecast stays while the service is down', async () => {
  setSetting('weather_lat', '47.4');
  setSetting('weather_lon', '8.05');
  const realFetch = globalThis.fetch;
  const realNow = Date.now;
  let calls = 0;
  let up = false;
  globalThis.fetch = async () => {
    calls++;
    if (!up) throw new Error('down');
    return new Response(JSON.stringify({ daily: { time: ['2026-12-23'], weather_code: [3], temperature_2m_max: [4.4], temperature_2m_min: [-1.2] } }));
  };
  try {
    assert.equal((await laptop('GET', '/api/weather')).code, 502);
    await laptop('GET', '/api/weather');
    assert.equal(calls, 1, 'not asked again right away');
    up = true;
    Date.now = () => realNow() + 3 * 60_000;
    assert.equal((await laptop('GET', '/api/weather')).body.days['2026-12-23'].tmax, 4);
    up = false;
    Date.now = () => realNow() + 5 * 3600_000;
    const r = await laptop('GET', '/api/weather');
    assert.equal(r.code, 200);
    assert.equal(r.body.stale, true);
    assert.equal(r.body.days['2026-12-23'].tmax, 4);
  } finally {
    globalThis.fetch = realFetch;
    Date.now = realNow;
  }
});

await app.close();
summary();
