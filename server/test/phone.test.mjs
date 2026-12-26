// Phones through the relay (src/phone/link.js): what they may ask for, writes
// that arrive twice, and that it's all off by default. The connection itself is
// tested with the real relay in phone-relay/ (test.mjs, e2e.mjs).
// Run: npm run test:phone --workspace server
import assert from 'node:assert/strict';
import fs from 'node:fs';
import Fastify from 'fastify';
import { t, summary } from './harness.mjs';

const read = (p) => fs.readFileSync(new URL(p, import.meta.url), 'utf8');
process.env.DAYDECK_PHONE = '1'; // before the database is opened, as in the app
const { default: registerRoutes } = await import('../src/routes/index.js');
const { answer, startPhoneLink, stopPhoneLink } = await import('../src/phone/link.js');

delete process.env.DAYDECK_PHONE;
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

// ---------- full sync with a phone (src/phone/sync.js) ----------
const { db, setSetting } = await import('../src/db.js');
const { phoneSync } = await import('../src/phone/sync.js');
const { sync } = await import('../src/sync/index.js');
const { createSync, RANGE } = await import('../src/sync/engine.js');
const { forgetSync, withId } = await import('../src/sync/setup.js');
const { default: Database } = await import('better-sqlite3');
const { default: zlib } = await import('node:zlib');

/** A phone without a network in between: what the computer sends lands in `got`. */
function phoneFor(phone) {
  const got = [];
  const pc = phoneSync({ phone, send: (m) => got.push(JSON.parse(JSON.stringify(m))), save() {} });
  const say = (op, m = {}) => pc.receive({ t: 'sync', op, data: 1, needs: 1, events: {}, ...m });
  const take = (op) => got.splice(0).filter((m) => m.op === op);
  return { pc, say, take };
}
async function loadCopy(p) {
  p.say('copy');
  let pieces = [];
  for (let i = 0; i < 100 && !pieces.at(-1)?.copy; i++) {
    await new Promise((r) => setTimeout(r, 10));
    pieces = [...pieces, ...p.take('copy')];
  }
  const bytes = zlib.gunzipSync(Buffer.from(pieces.map((x) => x.data).join(''), 'base64'));
  return { copy: pieces.at(-1).copy, bytes };
}

await t('new rows get their id from the own range; everything else stays as written', () => {
  const has = (t) => t !== 'settings';
  assert.equal(withId('INSERT INTO tasks (title, due) VALUES (?, ?)', has), "INSERT INTO tasks (id, title, due) VALUES (own_id('tasks'), ?, ?)");
  assert.equal(withId("INSERT INTO\n  notes (title)\n  VALUES ('a')", has), "INSERT INTO\n  notes (id, title)\n  VALUES (own_id('notes'), 'a')");
  for (const same of ["INSERT INTO settings (key, value) VALUES ('a', 'b')", 'INSERT INTO tasks (id, title) VALUES (1, ?)', 'UPDATE tasks SET title = ?', 'SELECT 1']) assert.equal(withId(same, has), same);
});
const phone = { id: 'x', name: 'Test', n: 3, site: 'pold' };
const p = phoneFor(phone);
let copy;
await t('the first copy: all data, but no accounts, passwords or private links, not even as leftovers in the file', async () => {
  db.exec("INSERT INTO calendars (id, name, url, kind, sync_token) VALUES (1, 'Uni', 'https://example.com/SECRETlink.ics', 'ics', 'SECRETtoken')");
  db.exec("INSERT INTO events (uid, calendar_id, title, start) VALUES ('u1', 1, 'Lecture', '2026-12-27T08:00:00Z')");
  for (const k of ['caldav_url', 'caldav_user', 'caldav_token', 'ntfy_topic', 'feedback_name', 'feedback_install_id']) setSetting(k, `SECRET${k}`);
  setSetting('weather_place', 'Basel');
  const task = db.prepare("INSERT INTO tasks (title, source) VALUES ('From an iPhone reminder', 'reminder')").run().lastInsertRowid;
  db.prepare("INSERT INTO reminders (calendar_id, uid, href, title, task_id) VALUES (1, 'r1', '/SECREThref', 'x', ?)").run(task);
  db.exec("INSERT INTO caldav_items (calendar_id, href, ical) VALUES (1, '/a', 'SECRETical')");
  p.say('hello', { copy: null });
  assert.equal(p.take('hello')[0].fresh, true);
  copy = await loadCopy(p);
  assert.ok(!copy.bytes.includes('SECRET'), 'a secret is in the file');
  assert.notEqual(phone.site, 'pold', 'a new copy is a new device');
});
let there; // the phone's database
let theirs;
await t('phone and computer exchange changes; what isn’t confirmed is sent again', () => {
  there = new Database(copy.bytes);
  there.pragma('foreign_keys = ON');
  theirs = createSync(there);
  assert.ok(theirs.start());
  assert.deepEqual([theirs.site, there.prepare('SELECT title FROM events').get().title, there.prepare("SELECT value FROM settings WHERE key = 'weather_place'").get().value], [phone.site, 'Lecture', 'Basel']);
  assert.ok(there.prepare("SELECT 1 AS x FROM tasks WHERE source = 'reminder'").get(), 'tasks from reminders are there');
  p.say('hello', { copy: copy.copy, events: JSON.parse(theirs.state('events')) });
  assert.equal(p.take('hello')[0].fresh, undefined);
  db.exec("UPDATE tasks SET title = 'Changed on the computer' WHERE title = 'From an iPhone reminder'");
  p.pc.poke();
  assert.equal(p.take('changes').length, 1);
  p.pc.poke();
  assert.equal(p.take('changes').length, 0, 'waits for the answer');
  p.pc.pause(); // the connection broke before it
  p.say('hello', { copy: copy.copy, events: JSON.parse(theirs.state('events')) });
  const [again] = p.take('changes');
  theirs.apply(sync.site, again.rows);
  p.say('ack', { upTo: again.upTo });
  assert.equal(p.pc.info().waiting, 0);
  assert.ok(there.prepare("SELECT 1 AS x FROM tasks WHERE title = 'Changed on the computer'").get());
  const id = theirs.ownId('tasks');
  assert.equal(id, 3 * RANGE + 1);
  there.prepare('INSERT INTO tasks (id, title) VALUES (?, ?)').run(id, 'From the phone');
  const mine = theirs.changesFor(sync.site, theirs.acked(sync.site));
  assert.deepEqual(mine.rows.map((r) => r.k), [[id]], 'only what’s new, not what came from the computer');
  p.say('changes', mine);
  assert.equal(p.take('ack')[0].upTo, mine.upTo);
  assert.ok(db.prepare("SELECT 1 AS x FROM tasks WHERE title = 'From the phone'").get());
  assert.ok(db.prepare("INSERT INTO tasks (title) VALUES ('Next here')").run().lastInsertRowid < RANGE, 'the computer goes on in its own range');
});
await t('calendars: only when something in them changed', () => {
  p.pc.pause();
  p.say('hello', { copy: copy.copy, events: JSON.parse(theirs.state('events')) });
  assert.equal(p.take('events').length, 0, 'the copy had them');
  const refetch = (title) => {
    db.exec('DELETE FROM events');
    db.prepare("INSERT INTO events (uid, calendar_id, title, start) VALUES ('u1', 1, ?, '2026-12-27T08:00:00Z')").run(title);
    setSetting('calendar_version', String(Math.random()).slice(2, 8));
    p.pc.poke();
    return p.take('events');
  };
  assert.equal(refetch('Lecture').length, 0, 'the same feed again');
  assert.equal(refetch('Lecture moved')[0].changed[0].rows.length, 1);
});
await t('versions: older apps go on syncing; only a change of meaning stops it, and says who needs the update', () => {
  p.say('hello', { copy: copy.copy, data: 1, needs: 99 });
  assert.equal(p.take('hello')[0].problem, 'computer');
  p.say('hello', { copy: copy.copy, data: 0, needs: 0 });
  assert.equal(p.take('hello')[0].problem, 'phone');
  assert.equal(p.pc.poke(), false, 'nothing is sent');
  assert.equal(p.pc.info().sync_problem, 'phone');
});
await t('after a restored backup, or switched off, nothing of sync is left and phones need a new copy', () => {
  p.pc.pause();
  assert.ok(forgetSync(db));
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE name LIKE '%sync!_%' ESCAPE '!'").get().n, 0);
  assert.ok(db.prepare("INSERT INTO tasks (title) VALUES ('Still works')").run().changes);
  p.say('hello', { copy: copy.copy });
  assert.equal(p.take('hello')[0].fresh, true);
  p.pc.pause();
});

stopPhoneLink();
await app.close();
summary();
process.exit();
