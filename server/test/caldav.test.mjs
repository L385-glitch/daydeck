// End-to-end: Daydeck's CalDAV client against the fake openCloud/Radicale.
// Run from server/: npm run test:caldav  (uses a throwaway DATA_DIR)
import assert from 'node:assert/strict';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { startFake } from './fake-opencloud.mjs';

const src = process.argv[2] || new URL('../src', import.meta.url).pathname;
const imp = (f) => import(pathToFileURL(path.join(src, f)).href);
const { db, setting, calendarVersion } = await imp('db.js');
const dav = await imp('caldav.js');
const { parseICS } = await imp('ics.js');

let passed = 0;
async function t(name, fn) {
  try {
    await fn();
    passed++;
    console.log(`  ✓ ${name}`);
  } catch (e) {
    console.log(`  ✗ ${name}\n    ${e.stack.split('\n').slice(0, 3).join('\n    ')}`);
    process.exitCode = 1;
  }
}

const fake = await startFake();
const DAY = 86400000;
const now = Date.now();
const ymd = (ms) => new Date(ms).toISOString().slice(0, 10).replace(/-/g, '');
const base = now - (now % DAY) + 7 * DAY; // a week from today, 00:00Z
const crlf = (s) => s.trim().split('\n').map((l) => l.trim()).join('\r\n') + '\r\n';

// Seed: a meeting with an alarm/attendee/category, a weekly series in
// Europe/Zurich with one moved occurrence, and a 3-day all-day trip.
fake.put(fake.personal, 'meeting.ics', crlf(`
  BEGIN:VCALENDAR
  VERSION:2.0
  PRODID:-//Apple Inc.//iOS 18//EN
  BEGIN:VEVENT
  UID:meeting-1
  DTSTAMP:20261101T000000Z
  DTSTART:${ymd(base)}T090000Z
  DTEND:${ymd(base)}T100000Z
  SUMMARY:Team sync
  DESCRIPTION:Agenda in the doc
  CATEGORIES:Work
  ATTENDEE;CN=Anna:mailto:anna@example.com
  BEGIN:VALARM
  ACTION:DISPLAY
  DESCRIPTION:Reminder
  TRIGGER:-PT15M
  END:VALARM
  END:VEVENT
  END:VCALENDAR`));
const seriesStart = base + 1 * DAY; // weekly, 5 occurrences
fake.put(fake.personal, 'gym.ics', crlf(`
  BEGIN:VCALENDAR
  VERSION:2.0
  PRODID:-//Mozilla.org/NONSGML Mozilla Calendar V1.1//EN
  BEGIN:VTIMEZONE
  TZID:Europe/Zurich
  BEGIN:STANDARD
  DTSTART:19701025T030000
  TZOFFSETFROM:+0200
  TZOFFSETTO:+0100
  RRULE:FREQ=YEARLY;BYMONTH=10;BYDAY=-1SU
  END:STANDARD
  BEGIN:DAYLIGHT
  DTSTART:19700329T020000
  TZOFFSETFROM:+0100
  TZOFFSETTO:+0200
  RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=-1SU
  END:DAYLIGHT
  END:VTIMEZONE
  BEGIN:VEVENT
  UID:gym-1
  DTSTAMP:20261101T000000Z
  DTSTART;TZID=Europe/Zurich:${ymd(seriesStart)}T180000
  DTEND;TZID=Europe/Zurich:${ymd(seriesStart)}T190000
  RRULE:FREQ=WEEKLY;COUNT=5
  SUMMARY:Gym
  BEGIN:VALARM
  ACTION:DISPLAY
  DESCRIPTION:Gym reminder
  TRIGGER:-PT30M
  END:VALARM
  END:VEVENT
  BEGIN:VEVENT
  UID:gym-1
  DTSTAMP:20261101T000000Z
  RECURRENCE-ID;TZID=Europe/Zurich:${ymd(seriesStart + 7 * DAY)}T180000
  DTSTART;TZID=Europe/Zurich:${ymd(seriesStart + 7 * DAY)}T200000
  DTEND;TZID=Europe/Zurich:${ymd(seriesStart + 7 * DAY)}T210000
  SUMMARY:Gym (late)
  END:VEVENT
  END:VCALENDAR`));
fake.put(fake.personal, 'trip.ics', crlf(`
  BEGIN:VCALENDAR
  VERSION:2.0
  PRODID:-//x//EN
  BEGIN:VEVENT
  UID:trip-1
  DTSTAMP:20261101T000000Z
  DTSTART;VALUE=DATE:${ymd(base + 2 * DAY)}
  DTEND;VALUE=DATE:${ymd(base + 5 * DAY)}
  SUMMARY:Trip
  END:VEVENT
  END:VCALENDAR`));

const rows = () => db.prepare('SELECT * FROM events ORDER BY start').all();
const item = (name) => fake.cols.get(fake.personal).items.get(name)?.ical;
const lastReq = (method) => [...fake.requests].reverse().find((r) => r.method === method);
let cal;

console.log('discovery');
await t('wrong token → clear auth error', async () => {
  dav.saveCaldavAccount({ url: fake.url, user: fake.user, token: 'wrong' });
  await assert.rejects(dav.discoverCalendars(), /Authentication failed/);
});
await t('bare openCloud address finds calendars via .well-known → /caldav', async () => {
  dav.saveCaldavAccount({ url: fake.url, user: fake.user, token: fake.token });
  const found = await dav.discoverCalendars();
  assert.deepEqual(found.map((c) => c.name), ['Personal']); // VTODO-only list and address book skipped
  assert.equal(found[0].url, `${fake.url}${fake.personal}`);
  assert.equal(found[0].color, '#FF2968'); // server colour, alpha stripped
  assert.ok(!fake.requests.some((r) => r.path.startsWith('/remote.php')), 'never touched the files WebDAV');
  assert.ok(!fake.requests.some((r) => r.method === 'MKCALENDAR'), 'did not create calendars');
  cal = found[0];
});
await t('principal URL and single-calendar URL also work, no duplicate rows', async () => {
  dav.saveCaldavAccount({ url: `${fake.url}${fake.home}` });
  assert.equal((await dav.discoverCalendars()).length, 1);
  dav.saveCaldavAccount({ url: `${fake.url}${fake.personal}` });
  assert.equal((await dav.discoverCalendars())[0].id, cal.id);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM calendars WHERE kind='caldav'").get().n, 1);
  dav.saveCaldavAccount({ url: fake.url });
});

console.log('sync + parsing');
const sync = async () => dav.syncCaldavCalendar(db.prepare('SELECT * FROM calendars WHERE id = ?').get(cal.id));
await t('initial sync-collection is well-formed and imports everything', async () => {
  await sync();
  assert.ok(!/nthreads/.test(lastReq('REPORT').body));
  const r = rows();
  assert.equal(r.filter((x) => x.title === 'Team sync').length, 1);
  assert.equal(r.filter((x) => x.title.startsWith('Gym')).length, 5, 'moved occurrence not duplicated');
  assert.ok(db.prepare('SELECT sync_token FROM calendars WHERE id = ?').get(cal.id).sync_token);
});
await t("alarm text does not replace the event's notes", () => {
  assert.equal(rows().find((x) => x.title === 'Team sync').description, 'Agenda in the doc');
  assert.equal(rows().find((x) => x.title === 'Gym').description, '');
});
await t('moved occurrence shows at its new time; series rows are editable', () => {
  const late = rows().find((x) => x.title === 'Gym (late)');
  assert.equal(late.recurring, 1);
  assert.ok(late.recurrence_id && late.start > late.recurrence_id);
  assert.ok(rows().filter((x) => x.title.startsWith('Gym')).every((x) => x.href && !x.readonly));
});
await t('3-day all-day event spans 3 days', () => {
  const trip = rows().find((x) => x.title === 'Trip');
  assert.equal(trip.start.slice(0, 10), new Date(base + 2 * DAY).toISOString().slice(0, 10));
  assert.equal(trip.end.slice(0, 10), new Date(base + 4 * DAY).toISOString().slice(0, 10));
});
await t('incremental sync picks up a change made on the phone', async () => {
  fake.put(fake.personal, 'phone.ics', item('trip.ics').replace('UID:trip-1', 'UID:phone-1').replace('SUMMARY:Trip', 'SUMMARY:From phone'));
  await sync();
  assert.ok(rows().some((x) => x.title === 'From phone'));
  assert.match(lastReq('REPORT').body, /sync\/\d+/);
  fake.del(fake.personal, 'phone.ics');
  await sync();
  assert.ok(!rows().some((x) => x.title === 'From phone'), 'deletion propagated');
});

console.log('live updates');
await t('a sync with nothing new is one request, no rebuild, same version', async () => {
  await sync();
  const v = calendarVersion();
  const n = fake.requests.length;
  await sync();
  assert.equal(fake.requests.length, n + 1);
  assert.equal(calendarVersion(), v);
});
await t('a change on the phone bumps the version through ensureCaldavFresh', async () => {
  const v = calendarVersion();
  fake.put(fake.personal, 'live.ics', item('trip.ics').replace('UID:trip-1', 'UID:live-1').replace('SUMMARY:Trip', 'SUMMARY:Live'));
  await dav.ensureCaldavFresh(0);
  assert.ok(calendarVersion() > v);
  assert.ok(rows().some((x) => x.title === 'Live'));
  fake.del(fake.personal, 'live.ics');
  await dav.ensureCaldavFresh(0);
});
await t('concurrent viewers share one sync, and a fresh result is reused', async () => {
  const n = fake.requests.length;
  await Promise.all([dav.ensureCaldavFresh(0), dav.ensureCaldavFresh(0), dav.ensureCaldavFresh(0)]);
  assert.equal(fake.requests.length, n + 1);
  await dav.ensureCaldavFresh(60000);
  assert.equal(fake.requests.length, n + 1);
});

console.log('writes');
let created;
await t('create timed event: PUT <uid>.ics, If-None-Match, no METHOD', async () => {
  const start = new Date(base + 3 * DAY + 14 * 3600000).toISOString();
  const end = new Date(base + 3 * DAY + 15 * 3600000).toISOString();
  const r = await dav.createEvent(cal.id, { title: 'Dentist, then lunch', start, end, location: 'Basel', description: 'Line 1\nLine 2' });
  created = r.href.split('/').pop();
  const req = lastReq('PUT');
  assert.equal(req.headers['if-none-match'], '*');
  assert.ok(!fake.requests.some((x) => x.method === 'POST'));
  const ics = item(created);
  assert.match(ics, /SUMMARY:Dentist\\, then lunch/);
  assert.match(ics, /DESCRIPTION:Line 1\\nLine 2/);
  assert.equal(created, `${ics.match(/UID:(\S+)/)[1]}.ics`);
  const row = rows().find((x) => x.title === 'Dentist, then lunch');
  assert.equal(row.start, start);
});
await t('create multi-day all-day event writes exclusive DTEND', async () => {
  const s = new Date(base + 10 * DAY).toISOString().slice(0, 10);
  const e = new Date(base + 12 * DAY).toISOString().slice(0, 10);
  const r = await dav.createEvent(cal.id, { title: 'Conference', all_day: true, start: s, end: e });
  const ics = item(r.href.split('/').pop());
  assert.match(ics, new RegExp(`DTSTART;VALUE=DATE:${s.replace(/-/g, '')}`));
  assert.match(ics, new RegExp(`DTEND;VALUE=DATE:${ymd(base + 13 * DAY)}`));
  assert.equal(rows().find((x) => x.title === 'Conference').end.slice(0, 10), e);
});
await t('edit keeps alarm, attendee, category; bumps SEQUENCE; sends If-Match', async () => {
  const row = rows().find((x) => x.title === 'Team sync');
  const etag = fake.cols.get(fake.personal).items.get('meeting.ics').etag;
  await dav.updateEvent(row.id, {
    title: 'Team sync (moved)',
    start: new Date(base + 11 * 3600000).toISOString(),
    end: new Date(base + 12 * 3600000).toISOString(),
    description: 'Agenda in the doc',
  });
  assert.equal(lastReq('PUT').headers['if-match'], etag);
  const ics = item('meeting.ics');
  for (const keep of ['BEGIN:VALARM', 'TRIGGER:-PT15M', 'ATTENDEE;CN=Anna', 'CATEGORIES:Work', 'PRODID:-//Apple'])
    assert.ok(ics.includes(keep), `kept ${keep}`);
  assert.match(ics, /SEQUENCE:1/);
  assert.match(ics, new RegExp(`DTSTART:${ymd(base)}T110000Z`));
  const after = rows().find((x) => x.title === 'Team sync (moved)');
  assert.equal(after.id, row.id, 'row id survives the edit');
});
await t('edit after a change on another device → 409, nothing overwritten', async () => {
  const row = rows().find((x) => x.title === 'Team sync (moved)');
  fake.put(fake.personal, 'meeting.ics', item('meeting.ics').replace('SUMMARY:Team sync (moved)', 'SUMMARY:Renamed on phone'));
  await assert.rejects(
    dav.updateEvent(row.id, { title: 'Mine', start: row.start, end: row.end }),
    (e) => e.status === 409
  );
  assert.match(item('meeting.ics'), /Renamed on phone/);
  assert.ok(rows().some((x) => x.title === 'Renamed on phone'), 'reloaded latest');
});

console.log('recurring');
const gym = () => rows().filter((x) => x.recurring && /Gym|Swim/.test(x.title));
await t('edit one occurrence → RECURRENCE-ID override in the series TZID', async () => {
  const third = gym()[2];
  const newStart = Date.parse(third.start) + 3600000;
  await dav.updateEvent(third.id, { scope: 'this', title: 'Gym (leg day)', start: new Date(newStart).toISOString(), end: new Date(newStart + 3600000).toISOString() });
  const ics = item('gym.ics');
  assert.equal(parseICS(ics).filter((e) => e.recurrenceId).length, 2);
  assert.match(ics, /RECURRENCE-ID;TZID=Europe\/Zurich:/);
  assert.match(ics, /BEGIN:VTIMEZONE/);
  assert.equal((ics.match(/RRULE:FREQ=WEEKLY/g) || []).length, 1, 'override has no RRULE');
  assert.equal(gym().length, 5);
  assert.equal(gym().filter((x) => x.title === 'Gym').length, 3);
});
await t('edit all events renames the series and shifts it by the same delta', async () => {
  const first = gym()[0];
  const ns = Date.parse(first.start) + 1800000; // 30 min later
  await dav.updateEvent(first.id, { scope: 'all', title: 'Swim', start: new Date(ns).toISOString(), end: new Date(ns + 3600000).toISOString() });
  const ics = item('gym.ics');
  assert.match(ics, new RegExp(`DTSTART;TZID=Europe/Zurich:${ymd(seriesStart)}T183000`));
  assert.match(ics, /BEGIN:VALARM[\s\S]*Gym reminder/, 'series alarm kept');
  const g = gym();
  assert.equal(g.length, 5, 'overrides still line up after the shift');
  assert.equal(g.filter((x) => x.title === 'Swim').length, 3);
});
await t('delete one occurrence → EXDATE, other occurrences stay', async () => {
  const before = gym();
  await dav.deleteEvent(before[1].id, 'this');
  assert.match(item('gym.ics'), /EXDATE;TZID=Europe\/Zurich:/);
  assert.equal(gym().length, 4);
  assert.ok(!gym().some((x) => x.id === before[1].id));
});
await t('switching a whole series to all-day is refused clearly', async () => {
  const g = gym()[0];
  await assert.rejects(dav.updateEvent(g.id, { scope: 'all', title: 'Swim', all_day: true, start: g.start.slice(0, 10), end: g.start.slice(0, 10) }), (e) => e.status === 400);
});
await t('delete the whole series', async () => {
  await dav.deleteEvent(gym()[0].id, 'all');
  assert.equal(item('gym.ics'), undefined);
  assert.equal(gym().length, 0);
});
await t('delete a single event uses If-Match', async () => {
  const row = rows().find((x) => x.title === 'Dentist, then lunch');
  await dav.deleteEvent(row.id);
  assert.ok(lastReq('DELETE').headers['if-match']);
  assert.equal(item(created), undefined);
});
await t('a fresh sync agrees with what writes left locally', async () => {
  const local = rows().map((r) => `${r.title}|${r.start}`).join('\n');
  db.prepare('UPDATE calendars SET sync_token = NULL').run();
  await sync();
  assert.equal(rows().map((r) => `${r.title}|${r.start}`).join('\n'), local);
});

console.log('empty account');
await t('new account without event calendars gets a Personal calendar in its home', async () => {
  for (const k of [...fake.cols.keys()]) fake.cols.delete(k);
  await dav.discoverCalendars();
  const mk = lastReq('MKCALENDAR');
  assert.ok(mk.path.startsWith(fake.home));
});

fake.close();
console.log(`\n${passed} passed${process.exitCode ? ', some FAILED' : ''}`);
