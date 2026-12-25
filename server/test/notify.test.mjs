// Phone notifications (ntfy): titles with emoji / umlauts, and one refused
// message must not hold back the others.
// Run from server/: npm run test:notify  (uses a throwaway DATA_DIR)
import assert from 'node:assert/strict';
import http from 'node:http';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { t, summary } from './harness.mjs';

const src = process.argv[2] || new URL('../src', import.meta.url).pathname;
const imp = (f) => import(pathToFileURL(path.join(src, f)).href);
const { db, setSetting, setting } = await imp('db.js');
const { runCheck, sendNtfy, dueStatus } = await imp('notify.js');

// Fake ntfy: decodes RFC 2047 titles like the real one.
let got = [];
let status = () => 200; // (title) => HTTP status
const server = http.createServer((req, res) => {
  let body = '';
  req.setEncoding('utf8').on('data', (c) => (body += c)).on('end', () => {
    const raw = req.headers.title;
    const m = raw.match(/^=\?UTF-8\?B\?(.*)\?=$/);
    const title = m ? Buffer.from(m[1], 'base64').toString('utf8') : raw;
    got.push({ raw, title, body });
    res.writeHead(status(title));
    res.end('{}');
  });
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
setSetting('ntfy_enabled', '1');
setSetting('ntfy_topic', 'test');
setSetting('notify_from', '00:00');
setSetting('ntfy_url', `http://127.0.0.1:${server.address().port}`);
const reset = (...titles) => {
  got = [];
  status = () => 200;
  db.exec('DELETE FROM tasks; DELETE FROM notifications;');
  for (const x of titles) db.prepare("INSERT INTO tasks (title, due) VALUES (?, '2026-01-05')").run(x);
};
const all = () => got.map((g) => g.title).join('\n');

console.log('notify');
await t('emoji, umlauts and dashes arrive intact and block nothing', async () => {
  const titles = ['Buy 🎁 for mum', 'Übung „Analysis“ – abgeben', 'Pay rent'];
  reset(...titles);
  assert.equal((await runCheck()).sent, 3);
  for (const x of titles) assert.ok(all().includes(x), `${x} in ${all()}`);
  assert.equal((await runCheck()).sent, 0, 'each one is sent once');
});
await t('plain titles are sent as before; line breaks become spaces', async () => {
  reset();
  await sendNtfy('Daydeck test', 'Hi');
  await sendNtfy('Two\nlines', 'Hi');
  assert.deepEqual(got.map((g) => g.raw), ['Daydeck test', 'Two lines']);
});
await t('a message ntfy refuses does not hold back the others', async () => {
  reset('Refused', 'Pay rent');
  status = (title) => (title.includes('Refused') ? 400 : 200);
  assert.equal((await runCheck()).sent, 1);
  assert.ok(all().includes('Pay rent'));
});
await t('ntfy itself in trouble: stop, and send everything on the next check', async () => {
  reset('One', 'Two');
  status = () => 503;
  assert.equal((await runCheck()).sent, 0);
  assert.equal(got.length, 1);
  assert.match(setting('ntfy_last_error'), /503/);
  status = () => 200;
  assert.equal((await runCheck()).sent, 2);
});

await t('times are the user’s, whatever zone the server is in; days wait for the morning', () => {
  setSetting('user_tz', 'Europe/Zurich');
  setSetting('notify_from', '08:00');
  const st = (due, utc) => {
    const now = Date.parse(utc);
    return dueStatus(due, new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Zurich' }).format(now), now);
  };
  assert.equal(st('2026-12-23T14:00', '2026-12-23T12:30:00Z'), 'soon');
  assert.equal(st('2026-12-23T14:00', '2026-12-23T13:20:00Z'), 'overdue');
  assert.equal(st('2026-12-23T14:00', '2026-12-23T11:00:00Z'), null);
  assert.equal(st('2026-12-24T00:30', '2026-12-23T23:00:00Z'), 'soon');
  assert.equal(st('2026-12-23', '2026-12-22T23:05:00Z'), null, 'just after midnight');
  assert.equal(st('2026-12-23', '2026-12-23T07:01:00Z'), 'today');
  assert.equal(st('2026-12-22', '2026-12-22T23:05:00Z'), null);
  assert.equal(st('2026-12-22', '2026-12-23T07:01:00Z'), 'overdue');
  assert.equal(st('2026-12-24', '2026-12-23T12:00:00Z'), null);
});

await t('exams and deadlines also come the evening before; tasks don’t', async () => {
  const { dueTaskReminders } = await imp('modules/tasks/notifications.js');
  db.exec('DELETE FROM tasks');
  const add = (title, due, kind, source = '') => db.prepare('INSERT INTO tasks (title, due, kind, source) VALUES (?, ?, ?, ?)').run(title, due, kind, source);
  add('Statistics', '2026-12-24T09:00', 'exam', 'study');
  add('Essay', '2026-12-24', 'deadline');
  add('Pay rent', '2026-12-24', 'task');
  add('Physics', '2026-12-25', 'exam');
  add('Night exam', '2026-12-24T00:30', 'exam');
  const at = (utc) => {
    const now = Date.parse(utc);
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Zurich' }).format(now);
    return dueTaskReminders({ today, now, dueStatus, dueLabel: String });
  };
  const titles = (utc) => at(utc).map((x) => x.title);
  assert.deepEqual(titles('2026-12-23T16:50:00Z'), [], 'not before 18:00');
  assert.deepEqual(titles('2026-12-23T17:00:00Z'), ['Tomorrow: Statistics', 'Tomorrow: Essay', 'Tomorrow: Night exam']);
  assert.deepEqual(titles('2026-12-23T22:40:00Z'), ['Tomorrow: Statistics', 'Tomorrow: Essay', 'Due soon: Night exam'], 'one message at a time');
  const keys = [...at('2026-12-23T17:00:00Z'), ...at('2026-12-24T07:30:00Z')].map((x) => x.key);
  assert.equal(new Set(keys).size, keys.length, 'the day itself is announced too');
  assert.ok(titles('2026-12-24T07:30:00Z').includes('Due soon: Statistics'));
});
await t('iPhone reminders are left to the iPhone, unless they became an exam or a deadline here', async () => {
  reset('Mine');
  setSetting('notify_from', '00:00');
  db.prepare("INSERT INTO tasks (title, due, kind, source) VALUES ('From the iPhone', '2026-01-05', 'task', 'reminder'), ('Hand in', '2026-01-05', 'deadline', 'reminder')").run();
  assert.equal((await runCheck()).sent, 2);
  assert.ok(all().includes('Mine') && all().includes('Hand in') && !all().includes('From the iPhone'));
});

server.closeAllConnections();
server.close();
summary();
