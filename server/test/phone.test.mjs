// Phones through the relay (src/phone/link.js): what they may ask for, writes
// that arrive twice, and that it's all off by default. The connection itself is
// tested with the real relay in phone-relay/ (test.mjs, e2e.mjs).
// Run: npm run test:phone --workspace server
import assert from 'node:assert/strict';
import fs from 'node:fs';
import Fastify from 'fastify';
import { t, summary } from './harness.mjs';

const read = (p) => fs.readFileSync(new URL(p, import.meta.url), 'utf8');
const { default: registerRoutes } = await import('../src/routes/index.js');
const { answer, startPhoneLink, stopPhoneLink } = await import('../src/phone/link.js');

const off = Fastify();
await off.register((await import('../src/routes/phone.js')).default);
await t('off by default: nothing but “not enabled”', async () => {
  assert.deepEqual((await off.inject('/api/phone')).json(), { enabled: false });
  assert.equal((await off.inject({ method: 'POST', url: '/api/phone/pairing' })).statusCode, 404);
});

process.env.DAYDECK_PHONE = '1';
process.env.DAYDECK_PHONE_RELAY = 'http://127.0.0.1:9'; // nobody there
const app = Fastify();
await app.register(registerRoutes);
startPhoneLink(app);
const json = { 'content-type': 'application/json' };
const tasks = async () => JSON.parse((await answer({ path: '/api/tasks' })).body);

await t('both copies of the encryption are the same file', () => {
  assert.equal(read('../src/phone/channel.js'), read('../../client/src/lib/phone/channel.js'));
});
await t('a phone reads and writes like a browser does', async () => {
  const r = await answer({ method: 'POST', path: '/api/tasks', headers: json, body: '{"title":"From the phone"}' });
  assert.equal(r.status < 300, true);
  assert.deepEqual((await tasks()).map((x) => x.title), ['From the phone']);
  const bad = await answer({ method: 'POST', path: '/api/tasks', headers: json, body: '{"title":""}' });
  assert.equal(bad.status, 400);
});
await t('a write that arrives twice is carried out once, also when both are under way', async () => {
  const seen = new Map();
  const m = { method: 'POST', path: '/api/tasks', headers: json, body: '{"title":"Once"}', rid: 'abc' };
  const [a, b] = await Promise.all([answer(m, seen), answer(m, seen)]);
  assert.equal(a.body, b.body);
  assert.equal((await answer(m, seen)).body, a.body);
  assert.equal((await tasks()).filter((x) => x.title === 'Once').length, 1);
  await answer({ ...m, rid: 'def' }, seen);
  assert.equal((await tasks()).filter((x) => x.title === 'Once').length, 2, 'another request is another task');
});
await t('no backup, no managing phones, nothing outside the API', async () => {
  for (const path of ['/api/backup', '/api/%62ackup', '/api/x/../backup', '/api/x/%2e%2e/backup', '/API/BACKUP', '/api/phone', '/api/phone/pairing', '/', '/index.html', '//evil.example/api/tasks', 'http://evil.example/api/tasks', '/api/%', null]) {
    const r = await answer({ path });
    assert.ok([400, 403].includes(r.status), `${path} → ${r.status}`);
  }
  assert.equal((await answer({ method: 'POST', path: '/api/backup', body: 'x' })).status, 403);
  assert.equal((await answer({ method: 'TRACE', path: '/api/tasks' })).status, 403);
});
await t('a pairing code can be made and cancelled; the key isn’t in the database', async () => {
  const s = (await app.inject({ method: 'POST', url: '/api/phone/pairing' })).json();
  assert.match(s.pairing.url, /^http:\/\/127\.0\.0\.1:9\/#k=[\w-]{43}$/);
  assert.equal((await app.inject({ method: 'DELETE', url: '/api/phone/pairing' })).json().pairing, null);
  const { db } = await import('../src/db.js');
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM settings WHERE key LIKE '%phone_link%' OR value LIKE '%#k=%'").get().n, 0);
});
stopPhoneLink();
await app.close();
summary();
process.exit();
