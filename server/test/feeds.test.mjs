// Calendar servers and feeds that misbehave: a dropped connection must not
// block later syncs, and a broken feed must not wipe its events.
// Run from server/: npm run test:caldav  (uses a throwaway DATA_DIR)
import assert from 'node:assert/strict';
import http from 'node:http';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { t, summary } from './harness.mjs';

const src = process.argv[2] || new URL('../src', import.meta.url).pathname;
const imp = (f) => import(pathToFileURL(path.join(src, f)).href);
const { db } = await imp('db.js');
const { syncAll } = await imp('ics.js');
const caldav = await imp('caldav.js');

let answer; // (req, res) => …, set per test
const server = http.createServer((req, res) => (req.resume(), answer(req, res)));
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}`;
const within = (p, ms) => Promise.race([p, new Promise((_, no) => setTimeout(() => no(new Error(`still waiting after ${ms} ms`)), ms).unref())]);

const DAY = 86400000;
const stamp = (days) => `${new Date(Date.now() + days * DAY).toISOString().slice(0, 10).replace(/-/g, '')}T090000Z`;
const vevent = (uid, title, days) => `BEGIN:VEVENT\r\nUID:${uid}\r\nDTSTART:${stamp(days)}\r\nSUMMARY:${title}\r\nEND:VEVENT\r\n`;
const vcal = (...events) => `BEGIN:VCALENDAR\r\nVERSION:2.0\r\n${events.join('')}END:VCALENDAR\r\n`;
const send = (body, code = 200) => (_, res) => (res.writeHead(code), res.end(body));

console.log('feeds');
const feed = db.prepare("INSERT INTO calendars (name, url) VALUES ('Uni', ?)").run(`${base}/feed.ics`).lastInsertRowid;
const cal = (id) => db.prepare('SELECT * FROM calendars WHERE id = ?').get(id);
const titles = (id) => db.prepare('SELECT title FROM events WHERE calendar_id = ? ORDER BY start').all(id).map((r) => r.title);

await t('a login page instead of the calendar keeps the events and says so', async () => {
  answer = send(vcal(vevent('a', 'Lecture', 1), vevent('b', 'Lab', 2)));
  await syncAll('ics');
  assert.deepEqual(titles(feed), ['Lecture', 'Lab']);
  for (const body of ['<html><body>Please log in</body></html>', '', '{"error":"BEGIN:VCALENDAR"}']) {
    answer = send(body);
    await syncAll('ics');
    assert.deepEqual(titles(feed), ['Lecture', 'Lab']);
    assert.match(cal(feed).last_error, /did not return a calendar/);
  }
});
await t('the next good answer clears the error; an empty calendar is still valid', async () => {
  answer = send(vcal(vevent('a', 'Lecture', 1)));
  await syncAll('ics');
  assert.deepEqual(titles(feed), ['Lecture']);
  assert.equal(cal(feed).last_error, null);
  answer = send(vcal());
  await syncAll('ics');
  assert.deepEqual(titles(feed), []);
  assert.equal(cal(feed).last_error, null);
});
await t('an event listed twice: the later one counts, the rest still syncs', async () => {
  answer = send(vcal(vevent('a', 'Old room', 1), vevent('a', 'New room', 1), vevent('b', 'Lab', 2)));
  await syncAll('ics');
  assert.deepEqual(titles(feed), ['New room', 'Lab']);
  assert.equal(cal(feed).event_count, 2);
  assert.equal(cal(feed).last_error, null);
});

await t('a new link that does not work leaves the old one in place', async () => {
  const routes = {};
  const app = new Proxy({}, { get: (_, m) => (url, fn) => (routes[`${m.toUpperCase()} ${url}`] = fn) });
  await (await imp('modules/calendar/calendars.js')).default(app);
  const patch = async (body) => {
    let code = 200;
    const reply = { code: (c) => ((code = c), reply), send: (x) => x };
    return { body: await routes['PATCH /api/calendars/:id']({ params: { id: feed }, body }, reply), code };
  };
  answer = (req, res) => (req.url === '/new.ics' ? send(vcal(vevent('n', 'New term', 3)))(req, res) : send('nope', 404)(req, res));
  const bad = await patch({ url: `${base}/typo.ics` });
  assert.equal(bad.code, 400);
  assert.match(bad.body.error, /old one stays/);
  assert.equal(cal(feed).url, `${base}/feed.ics`);
  const good = await patch({ url: `${base}/new.ics`, name: 'Uni 2027' });
  assert.equal(good.code, 200);
  assert.deepEqual([good.body.name, good.body.url], ['Uni 2027', `${base}/new.ics`]);
  assert.deepEqual(titles(feed), ['New term']);
});

console.log('caldav connection');
caldav.saveCaldavAccount({ url: base, user: 'u', token: 't' });
const dav = db.prepare("INSERT INTO calendars (name, url, kind) VALUES ('Dav', ?, 'caldav')").run(`${base}/cal/`).lastInsertRowid;
const multistatus = `<?xml version="1.0"?><multistatus xmlns="DAV:" xmlns:C="urn:ietf:params:xml:ns:caldav"><response><href>/cal/x.ics</href><propstat><prop><getetag>"1"</getetag><C:calendar-data>${vcal(vevent('x', 'Dentist', 1))}</C:calendar-data></prop></propstat></response><sync-token>1</sync-token></multistatus>`;

await t('a connection dropped mid-answer ends that sync with an error', async () => {
  answer = (_, res) => {
    res.writeHead(207, { 'content-length': 5000 });
    res.write('<multistatus>');
    setTimeout(() => res.destroy(), 30);
  };
  await within(caldav.ensureCaldavFresh(0), 3000);
  assert.match(cal(dav).last_error, /closed the connection/);
});
await t('… and the next sync works again', async () => {
  answer = send(multistatus, 207);
  await within(caldav.ensureCaldavFresh(0), 3000);
  assert.deepEqual(titles(dav), ['Dentist']);
  assert.equal(cal(dav).last_error, null);
});

server.closeAllConnections();
server.close();
summary();
