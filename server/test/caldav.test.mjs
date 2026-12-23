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
const { vtimezone, serializeTree } = await imp('icsedit.js');
const study = await imp('studysync.js');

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
  // The VTODO-only list is found as a reminders list; the address book is skipped.
  assert.deepEqual(found.map((c) => c.name), ['Personal', 'Tasks']);
  assert.deepEqual(found.map((c) => c.todos_only), [0, 1]);
  assert.equal(found[0].url, `${fake.url}${fake.personal}`);
  assert.equal(found[0].color, '#FF2968'); // server colour, alpha stripped
  assert.ok(!fake.requests.some((r) => r.path.startsWith('/remote.php')), 'never touched the files WebDAV');
  assert.ok(!fake.requests.some((r) => r.method === 'MKCALENDAR'), 'did not create calendars');
  cal = found[0];
});
await t('principal URL and single-calendar URL also work, no duplicate rows', async () => {
  dav.saveCaldavAccount({ url: `${fake.url}${fake.home}` });
  assert.equal((await dav.discoverCalendars()).length, 2);
  dav.saveCaldavAccount({ url: `${fake.url}${fake.personal}` });
  assert.equal((await dav.discoverCalendars())[0].id, cal.id);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM calendars WHERE kind='caldav'").get().n, 2);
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
  // One sync request per CalDAV list (Personal, and the Tasks reminders list).
  const lists = db.prepare("SELECT COUNT(*) AS n FROM calendars WHERE kind = 'caldav' AND enabled = 1").get().n;
  const n = fake.requests.length;
  await Promise.all([dav.ensureCaldavFresh(0), dav.ensureCaldavFresh(0), dav.ensureCaldavFresh(0)]);
  assert.equal(fake.requests.length, n + lists);
  await dav.ensureCaldavFresh(60000);
  assert.equal(fake.requests.length, n + lists);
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

console.log('repeating events');
const icsOf = (href) => item(href.split('/').pop());
await t('VTIMEZONE for Europe/Zurich has the EU DST rules', () => {
  const text = serializeTree({ name: 'VCALENDAR', items: [vtimezone('Europe/Zurich', 2026)] });
  assert.match(text, /BEGIN:DAYLIGHT\r\nDTSTART:19700329T020000\r\nTZOFFSETFROM:\+0100\r\nTZOFFSETTO:\+0200\r\nRRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=-1SU/);
  assert.match(text, /BEGIN:STANDARD\r\nDTSTART:19701025T030000\r\nTZOFFSETFROM:\+0200\r\nTZOFFSETTO:\+0100\r\nRRULE:FREQ=YEARLY;BYMONTH=10;BYDAY=-1SU/);
  const utc = serializeTree({ name: 'VCALENDAR', items: [vtimezone('UTC', 2026)] });
  assert.match(utc, /TZOFFSETFROM:\+0000/);
});
await t('weekly event, 10 times, stays at 18:00 local across the DST change', async () => {
  // Starts on the Monday 13 days before the next last Sunday of March → crosses into summer time.
  const choirStart = (y) => {
    const mar31 = Date.parse(`${y}-03-31T17:00:00Z`); // 18:00 CET
    return mar31 - (new Date(mar31).getUTCDay() + 13) * DAY;
  };
  const thisYear = new Date(now).getUTCFullYear();
  const start = choirStart(choirStart(thisYear) > now ? thisYear : thisYear + 1);
  const { href } = await dav.createEvent(cal.id, {
    title: 'Choir', start: new Date(start).toISOString(), end: new Date(start + 5400000).toISOString(),
    tz: 'Europe/Zurich', repeat: { freq: 'weekly', count: 10 },
  });
  const ics = icsOf(href);
  assert.match(ics, new RegExp(`DTSTART;TZID=Europe/Zurich:${ymd(start)}T180000`));
  assert.match(ics, /RRULE:FREQ=WEEKLY;COUNT=10/);
  assert.match(ics, /BEGIN:VTIMEZONE\r\nTZID:Europe\/Zurich/);
  const occ = parseICS(ics);
  const { expandEvents } = await imp('ics.js');
  const all = expandEvents(occ, start - 30 * DAY, start + 300 * DAY);
  assert.equal(all.length, 10);
  const local = all.map((o) => new Date(o.start).toLocaleTimeString('de-CH', { timeZone: 'Europe/Zurich', hour: '2-digit', minute: '2-digit' }));
  assert.deepEqual([...new Set(local)], ['18:00']);
  await dav.deleteEvent(rows().find((r) => r.title === 'Choir').id, 'all');
});
await t('weekdays until a date; series rows carry the rule', async () => {
  const s0 = Date.parse(new Date(base + 14 * DAY).toISOString().slice(0, 10) + 'T07:00:00Z');
  const until = new Date(base + 30 * DAY).toISOString().slice(0, 10);
  const { href } = await dav.createEvent(cal.id, {
    title: 'Standup', start: new Date(s0).toISOString(), end: new Date(s0 + 900000).toISOString(), tz: 'Europe/Zurich',
    repeat: { freq: 'weekly', byday: ['MO', 'TU', 'WE', 'TH', 'FR'], until },
  });
  // UNTIL is 23:59:59 in Zurich: 22:59:59 UTC in winter, 21:59:59 in summer.
  assert.match(icsOf(href), /RRULE:FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR;UNTIL=\d{8}T2[12]5959Z/);
  const r = rows().filter((x) => x.title === 'Standup');
  assert.ok(r.length >= 11 && r.length <= 13, `got ${r.length}`);
  assert.ok(r.every((x) => x.rrule && x.rrule.startsWith('FREQ=WEEKLY;BYDAY=MO')));
  assert.ok(r.every((x) => ![0, 6].includes(new Date(x.start).getUTCDay())));
});
await t('turn a single event into a monthly series, then stop repeating', async () => {
  const s0 = Date.parse(new Date(base + 3 * DAY).toISOString().slice(0, 10) + 'T10:00:00Z');
  const { href } = await dav.createEvent(cal.id, { title: 'Rent', start: new Date(s0).toISOString(), end: new Date(s0 + 1800000).toISOString() });
  const single = rows().find((x) => x.title === 'Rent');
  await dav.updateEvent(single.id, { title: 'Rent', start: single.start, end: single.end, tz: 'Europe/Zurich', repeat: { freq: 'monthly' } });
  assert.match(icsOf(href), /RRULE:FREQ=MONTHLY/);
  assert.match(icsOf(href), /DTSTART;TZID=Europe\/Zurich:/);
  const series = rows().filter((x) => x.title === 'Rent');
  assert.ok(series.length >= 10);
  await assert.rejects(dav.updateEvent(series[1].id, { scope: 'this', title: 'Rent', start: series[1].start, end: series[1].end, repeat: null }), (e) => e.status === 400);
  await dav.updateEvent(series[1].id, { scope: 'all', title: 'Rent', start: series[1].start, end: series[1].end, repeat: null });
  assert.doesNotMatch(icsOf(href), /RRULE:FREQ=MONTHLY/);
  assert.equal((icsOf(href).match(/BEGIN:VEVENT/g) || []).length, 1);
  const after = rows().filter((x) => x.title === 'Rent');
  assert.equal(after.length, 1);
  assert.equal(after[0].start, series[1].start);
  assert.equal(after[0].recurring, 0);
});
await t('change a series from weekly to every 2 weeks', async () => {
  const st = rows().find((x) => x.title === 'Standup');
  const before = rows().filter((x) => x.title === 'Standup').length;
  const until = new Date(base + 30 * DAY).toISOString().slice(0, 10);
  await dav.updateEvent(st.id, { scope: 'all', title: 'Standup', start: st.start, end: st.end, repeat: { freq: 'weekly', interval: 2, until } });
  assert.match(item(st.href.split('/').pop()), /RRULE:FREQ=WEEKLY;INTERVAL=2;UNTIL=\d{8}T2[12]5959Z\r\n/);
  assert.ok(rows().filter((x) => x.title === 'Standup').length < before);
  await dav.deleteEvent(rows().find((x) => x.title === 'Standup').id, 'all');
});

await t('custom cycles: every 3 days; every 2 weeks on Tue and Thu', async () => {
  const s0 = Date.parse(new Date(base + 7 * DAY).toISOString().slice(0, 10) + 'T06:00:00Z');
  const a = await dav.createEvent(cal.id, { title: 'Water plants', start: new Date(s0).toISOString(), end: new Date(s0 + 600000).toISOString(), tz: 'Europe/Zurich', repeat: { freq: 'daily', interval: 3, count: 4 } });
  assert.match(icsOf(a.href), /RRULE:FREQ=DAILY;INTERVAL=3;COUNT=4/);
  const days = rows().filter((x) => x.title === 'Water plants').map((x) => Math.round((Date.parse(x.start) - s0) / DAY));
  assert.deepEqual(days, [0, 3, 6, 9]);
  const b = await dav.createEvent(cal.id, { title: 'Tutorial', start: new Date(s0).toISOString(), end: new Date(s0 + 3600000).toISOString(), tz: 'Europe/Zurich', repeat: { freq: 'weekly', interval: 2, byday: ['TU', 'TH'], count: 4 } });
  assert.match(icsOf(b.href), /RRULE:FREQ=WEEKLY;INTERVAL=2;BYDAY=TU,TH;COUNT=4/);
  const wd = rows().filter((x) => x.title === 'Tutorial').map((x) => new Date(x.start).toLocaleDateString('en-GB', { weekday: 'short', timeZone: 'Europe/Zurich' }));
  assert.deepEqual([...new Set(wd)].sort(), ['Thu', 'Tue']);
  assert.equal(wd.length, 4);
  for (const t2 of ['Water plants', 'Tutorial']) await dav.deleteEvent(rows().find((x) => x.title === t2).id, 'all');
});

await t('event colour: set on create, kept on other edits, removed with null', async () => {
  const s0 = Date.parse(new Date(base + 5 * DAY).toISOString().slice(0, 10) + 'T12:00:00Z');
  const { href } = await dav.createEvent(cal.id, { title: 'Lunch', start: new Date(s0).toISOString(), end: new Date(s0 + 3600000).toISOString(), color: 'tomato' });
  assert.match(icsOf(href), /COLOR:tomato/);
  let row = rows().find((x) => x.title === 'Lunch');
  assert.equal(row.color, 'tomato');
  await dav.updateEvent(row.id, { title: 'Lunch with Mara', start: row.start, end: row.end });
  assert.match(icsOf(href), /COLOR:tomato/, 'not sending a colour keeps it');
  row = rows().find((x) => x.title === 'Lunch with Mara');
  await dav.updateEvent(row.id, { title: row.title, start: row.start, end: row.end, color: null });
  assert.doesNotMatch(icsOf(href), /COLOR:/);
  await assert.rejects(dav.updateEvent(row.id, { title: row.title, start: row.start, end: row.end, color: 'url(x)' }), (e) => e.status === 400);
  await dav.deleteEvent(row.id);
});

console.log('study entries');
const task = (fields) => {
  const r = db.prepare("INSERT INTO tasks (title, due, due_end, kind, source, course_id) VALUES (?, ?, ?, ?, 'study', ?)").run(fields.title, fields.due ?? null, fields.due_end ?? null, fields.kind || 'task', fields.course_id ?? null);
  return Number(r.lastInsertRowid);
};
const taskRow = (id) => db.prepare('SELECT * FROM tasks WHERE id = ?').get(id);
await t('an exam with a time becomes a timed event in the Zurich zone', async () => {
  db.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('user_tz', 'Europe/Zurich')").run();
  const course = Number(db.prepare("INSERT INTO courses (name) VALUES ('Analysis 2')").run().lastInsertRowid);
  const day = new Date(base + 20 * DAY).toISOString().slice(0, 10);
  const id = task({ title: 'Final exam', due: `${day}T09:00`, due_end: '11:30', kind: 'exam', course_id: course });
  assert.equal(await study.syncStudyTask(id), null);
  const tr = taskRow(id);
  assert.equal(tr.caldav_cal_id, cal.id);
  const ics = item(tr.caldav_href.split('/').pop());
  assert.match(ics, new RegExp(`DTSTART;TZID=Europe/Zurich:${day.replace(/-/g, '')}T090000`));
  assert.match(ics, new RegExp(`DTEND;TZID=Europe/Zurich:${day.replace(/-/g, '')}T113000`));
  assert.match(ics, /SUMMARY:Final exam \(Analysis 2\)/);
  assert.match(ics, /CATEGORIES:Study\,Exam|CATEGORIES:Study,Exam/);
});
await t('a deadline without time is all-day; editing the task moves the event', async () => {
  const d1 = new Date(base + 21 * DAY).toISOString().slice(0, 10);
  const d2 = new Date(base + 22 * DAY).toISOString().slice(0, 10);
  const id = task({ title: 'Lab report', due: d1, kind: 'deadline' });
  await study.syncStudyTask(id);
  const href = taskRow(id).caldav_href;
  assert.match(item(href.split('/').pop()), new RegExp(`DTSTART;VALUE=DATE:${d1.replace(/-/g, '')}`));
  db.prepare('UPDATE tasks SET due = ?, title = ? WHERE id = ?').run(d2, 'Lab report v2', id);
  await study.syncStudyTask(id);
  assert.equal(taskRow(id).caldav_href, href, 'same event, updated in place');
  assert.match(item(href.split('/').pop()), new RegExp(`DTSTART;VALUE=DATE:${d2.replace(/-/g, '')}`));
  assert.match(item(href.split('/').pop()), /SUMMARY:Lab report v2/);
  // Removing the date removes the event.
  db.prepare('UPDATE tasks SET due = NULL WHERE id = ?').run(id);
  await study.syncStudyTask(id);
  assert.equal(item(href.split('/').pop()), undefined);
  assert.equal(taskRow(id).caldav_href, null);
});
await t('deleting the task deletes the event; deleted on the phone gets recreated', async () => {
  const id = task({ title: 'Quiz', due: new Date(base + 23 * DAY).toISOString().slice(0, 10) });
  await study.syncStudyTask(id);
  const href = taskRow(id).caldav_href;
  fake.del(fake.personal, href.split('/').pop());
  await sync();
  db.prepare('UPDATE tasks SET title = ? WHERE id = ?').run('Quiz 2', id);
  assert.equal(await study.syncStudyTask(id), null);
  const again = taskRow(id).caldav_href;
  assert.match(item(again.split('/').pop()), /SUMMARY:Quiz 2/);
  await study.unlinkStudyTask(taskRow(id));
  assert.equal(item(again.split('/').pop()), undefined);
});
await t("'off' stops new events; backfill adds open entries when turned back on", async () => {
  study.setStudyCalendar('off');
  const id = task({ title: 'Reading', due: new Date(base + 24 * DAY).toISOString().slice(0, 10) });
  await study.syncStudyTask(id);
  assert.equal(taskRow(id).caldav_href, null);
  study.setStudyCalendar(String(cal.id));
  assert.equal(await study.backfillStudyTasks(), 1);
  assert.ok(taskRow(id).caldav_href);
  study.setStudyCalendar('auto');
  assert.equal(study.resolveStudyCalendar().id, cal.id);
});

console.log('reminders');
{
  const rem = await imp('reminders.js');
  const tasksPath = `${fake.home}tasks/`;
  const tomorrow = new Date(now + DAY).toISOString().slice(0, 10).replace(/-/g, '');
  const vtodo = (uid, lines) => `BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//Apple Inc.//Reminders//EN\r\nBEGIN:VTODO\r\nUID:${uid}\r\nDTSTAMP:20261201T080000Z\r\n${lines.join('\r\n')}\r\nEND:VTODO\r\nEND:VCALENDAR\r\n`;
  const remRow = (uid) => db.prepare('SELECT * FROM reminders WHERE uid = ?').get(uid);
  const stored = (col, name) => fake.cols.get(col).items.get(name).ical;
  let tasksCal;

  await t('reminders from a reminders-only list and from a mixed calendar', async () => {
    fake.put(tasksPath, 'milk.ics', vtodo('rem-milk', ['SUMMARY:Buy milk', `DUE;VALUE=DATE:${tomorrow}`, 'STATUS:NEEDS-ACTION']));
    fake.put(tasksPath, 'plants.ics', vtodo('rem-plants', ['SUMMARY:Water plants', 'DTSTART;TZID=Europe/Zurich:20261210T090000', 'DUE;TZID=Europe/Zurich:20261210T090000', 'RRULE:FREQ=WEEKLY', 'BEGIN:VALARM', 'ACTION:DISPLAY', 'DESCRIPTION:Alarm text', 'TRIGGER:-PT15M', 'END:VALARM']));
    fake.put(fake.personal, 'done.ics', vtodo('rem-done', ['SUMMARY:Call mum', `DUE;VALUE=DATE:${tomorrow}`, 'STATUS:COMPLETED', 'COMPLETED:20261201T090000Z']));
    tasksCal = db.prepare("SELECT * FROM calendars WHERE name = 'Tasks'").get();
    assert.equal(tasksCal.todos_only, 1);
    await dav.syncCaldavCalendar(tasksCal);
    await sync();
    const milk = remRow('rem-milk');
    assert.equal(milk.title, 'Buy milk');
    assert.equal(milk.all_day, 1);
    assert.equal(milk.done, 0);
    assert.ok(milk.href.endsWith('/tasks/milk.ics'));
    const plants = remRow('rem-plants');
    assert.equal(plants.due, '2026-12-10T08:00:00.000Z', 'TZID read');
    assert.equal(plants.recurring, 1);
    assert.equal(plants.description, '', "the alarm's text isn't the reminder's");
    assert.equal(remRow('rem-done').done, 1);
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM events WHERE calendar_id = ?').get(tasksCal.id).n, 0, 'no events from a reminders list');
  });

  await t('they come as calendar items with ☐ / ✓', () => {
    const day = `${tomorrow.slice(0, 4)}-${tomorrow.slice(4, 6)}-${tomorrow.slice(6)}`;
    const evs = rem.remindersBetween(day, day).map(rem.reminderAsEvent);
    const milk = evs.find((e) => e.reminder.title === 'Buy milk');
    assert.equal(milk.title, '☐ Buy milk');
    assert.equal(milk.all_day, 1);
    assert.equal(milk.calendar_kind, 'reminder');
    assert.equal(milk.reminder.writable, true);
    assert.equal(evs.find((e) => e.reminder.title === 'Call mum').title, '✓ Call mum');
  });

  await t('an all-day reminder is "today" on its day, not overdue', () => {
    const day = `${tomorrow.slice(0, 4)}-${tomorrow.slice(4, 6)}-${tomorrow.slice(6)}`;
    assert.ok(rem.remindersBetween(day, day).some((r) => r.uid === 'rem-milk'));
    assert.ok(!rem.overdueReminders(day).some((r) => r.uid === 'rem-milk'));
  });

  await t('a reminders list is never a target for new events', async () => {
    await assert.rejects(dav.createEvent(tasksCal.id, { title: 'x', start: new Date(now).toISOString(), end: new Date(now + 3600e3).toISOString() }), /reminders list/);
  });

  await t('ticking off writes back to the server (and unticking)', async () => {
    const id = remRow('rem-milk').id;
    await rem.setReminderDone(id, true);
    const put = lastReq('PUT');
    assert.ok(put.path.endsWith('/tasks/milk.ics'));
    assert.ok(put.headers['if-match'], 'guarded by the ETag');
    let ics = stored(tasksPath, 'milk.ics');
    assert.match(ics, /\r\nSTATUS:COMPLETED\r\n/);
    assert.match(ics, /\r\nCOMPLETED:\d{8}T\d{6}Z\r\n/);
    assert.match(ics, /\r\nPERCENT-COMPLETE:100\r\n/);
    assert.equal((ics.match(/STATUS:/g) || []).length, 1, 'no duplicate STATUS');
    assert.equal(remRow('rem-milk').done, 1);
    await rem.setReminderDone(id, false);
    ics = stored(tasksPath, 'milk.ics');
    assert.match(ics, /STATUS:NEEDS-ACTION/);
    assert.doesNotMatch(ics, /\r\nCOMPLETED:/);
    assert.equal(remRow('rem-milk').done, 0);
  });

  await t('a repeating reminder moves on to its next date instead', async () => {
    const r = await rem.setReminderDone(remRow('rem-plants').id, true);
    assert.equal(r.advanced_to, '2026-12-17T08:00:00.000Z');
    const ics = stored(tasksPath, 'plants.ics');
    assert.match(ics, /DUE;TZID=Europe\/Zurich:20261217T090000/);
    assert.match(ics, /DTSTART;TZID=Europe\/Zurich:20261217T090000/);
    assert.match(ics, /STATUS:NEEDS-ACTION/);
    assert.match(ics, /BEGIN:VALARM[\s\S]*DESCRIPTION:Alarm text[\s\S]*END:VALARM/, 'the alarm is kept');
    assert.match(ics, /RRULE:FREQ=WEEKLY/);
    const row = remRow('rem-plants');
    assert.equal(row.due, '2026-12-17T08:00:00.000Z');
    assert.equal(row.done, 0);
  });

  await t('reminders in a feed are shown but read-only', async () => {
    const feedId = db.prepare("INSERT INTO calendars (name, url, kind) VALUES ('School feed', 'http://127.0.0.1:9/x.ics', 'ics')").run().lastInsertRowid;
    const n = rem.storeFeedReminders({ id: feedId }, vtodo('rem-feed', ['SUMMARY:Hand in form', `DUE;VALUE=DATE:${tomorrow}`]));
    assert.equal(n, 1);
    await assert.rejects(rem.setReminderDone(remRow('rem-feed').id, true), /read-only feed/);
    db.prepare('DELETE FROM calendars WHERE id = ?').run(feedId);
    assert.equal(remRow('rem-feed'), undefined, 'removed with its calendar');
  });

  // ---- reminders ↔ tasks ----
  const { makeApp } = await import(new URL('./harness.mjs', import.meta.url).href);
  const { app, call } = makeApp();
  await (await imp('modules/tasks/routes.js')).default(app);
  db.prepare("INSERT INTO settings (key, value) VALUES ('user_tz', 'Europe/Zurich') ON CONFLICT(key) DO UPDATE SET value = excluded.value").run();
  const taskOf = (uid) => db.prepare('SELECT t.* FROM tasks t JOIN reminders r ON r.task_id = t.id WHERE r.uid = ?').get(uid);
  const tmr = `${tomorrow.slice(0, 4)}-${tomorrow.slice(4, 6)}-${tomorrow.slice(6)}`;
  const syncTasks = async () => dav.syncCaldavCalendar(db.prepare('SELECT * FROM calendars WHERE id = ?').get(tasksCal.id));

  await t('an open reminder ahead gets a task with its name and date (once)', async () => {
    fake.put(tasksPath, 'yoga.ics', vtodo('rem-yoga', ['SUMMARY:Yoga class', `DUE;TZID=Europe/Zurich:${tomorrow}T070000`, 'RRULE:FREQ=WEEKLY']));
    fake.put(tasksPath, 'past.ics', vtodo('rem-past', ['SUMMARY:Old thing', 'DUE;VALUE=DATE:20200101']));
    await syncTasks();
    const milk = taskOf('rem-milk');
    assert.equal(milk.title, 'Buy milk');
    assert.equal(milk.due, tmr, 'all-day → that day');
    assert.equal(milk.source, 'reminder');
    assert.equal(taskOf('rem-yoga').due, `${tmr}T07:00`, 'timed → local time');
    assert.equal(taskOf('rem-past'), undefined, 'not for a reminder in the past');
    assert.equal(taskOf('rem-done'), undefined, 'not for a done reminder');
    const n = db.prepare("SELECT COUNT(*) AS n FROM tasks WHERE source = 'reminder'").get().n;
    await syncTasks();
    await sync();
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM tasks WHERE source = 'reminder'").get().n, n, 'no second task');
  });

  await t('ticking the task ticks the reminder off on the server (and back)', async () => {
    const id = taskOf('rem-milk').id;
    const r = await call('PATCH', `/api/tasks/${id}`, { done: true });
    assert.equal(r.body.reminder_error, null);
    assert.match(stored(tasksPath, 'milk.ics'), /STATUS:COMPLETED/);
    assert.equal(remRow('rem-milk').done, 1);
    assert.equal(taskOf('rem-milk').done, 1);
    await call('PATCH', `/api/tasks/${id}`, { done: false });
    assert.match(stored(tasksPath, 'milk.ics'), /STATUS:NEEDS-ACTION/);
    assert.equal(remRow('rem-milk').done, 0);
  });

  await t('done, renamed or moved on the phone: the task follows', async () => {
    fake.put(tasksPath, 'milk.ics', vtodo('rem-milk', ['SUMMARY:Buy oat milk', `DUE;VALUE=DATE:${tomorrow}`, 'STATUS:COMPLETED', 'COMPLETED:20261201T090000Z']));
    await syncTasks();
    assert.equal(taskOf('rem-milk').title, 'Buy oat milk');
    assert.equal(taskOf('rem-milk').done, 1);
    fake.put(tasksPath, 'milk.ics', vtodo('rem-milk', ['SUMMARY:Buy oat milk', 'DUE;VALUE=DATE:20991231', 'STATUS:NEEDS-ACTION']));
    await syncTasks();
    assert.equal(taskOf('rem-milk').done, 0);
    assert.equal(taskOf('rem-milk').due, '2099-12-31');
  });

  await t('a repeating reminder: ticking its task moves both to the next date', async () => {
    const id = taskOf('rem-yoga').id;
    const r = await call('PATCH', `/api/tasks/${id}`, { done: true });
    assert.equal(r.body.reminder_error, null);
    const next = new Date(Date.parse(`${tmr}T12:00:00Z`) + 7 * 86400000).toISOString().slice(0, 10);
    assert.equal(r.body.done, 0, 'open again');
    assert.equal(r.body.due, `${next}T07:00`);
    assert.match(stored(tasksPath, 'yoga.ics'), new RegExp(`DUE;TZID=Europe/Zurich:${next.replace(/-/g, '')}T070000`));
  });

  await t('the calendar shows the reminder, not a second item for its task', () => {
    const evs = rem.remindersBetween('2099-12-31', '2099-12-31').map(rem.reminderAsEvent);
    assert.equal(evs.length, 1);
    const linked = db.prepare('SELECT task_id FROM reminders WHERE uid = ?').get('rem-milk').task_id;
    const merged = db
      .prepare("SELECT id FROM tasks WHERE done = 0 AND due IS NOT NULL AND caldav_href IS NULL AND id NOT IN (SELECT task_id FROM reminders WHERE task_id IS NOT NULL)")
      .all()
      .map((x) => x.id);
    assert.ok(!merged.includes(linked));
  });

  await t('a ticked-off reminder leaves the calendar', () => {
    const day = tmr;
    assert.ok(rem.remindersBetween(day, day).some((r) => r.uid === 'rem-done'), 'still known');
    assert.ok(!rem.remindersBetween(day, day, { open: true }).some((r) => r.uid === 'rem-done'), 'not shown');
  });

  await t('ticking a reminder without a task puts it in completed tasks', async () => {
    const past = remRow('rem-past');
    assert.equal(past.task_id, null);
    await rem.setReminderDone(past.id, true);
    const task = taskOf('rem-past');
    assert.equal(task.title, 'Old thing');
    assert.equal(task.done, 1);
    assert.ok(task.completed_at);
    assert.equal(task.source, 'reminder');
    // Unticking the task reopens the reminder (and it's back in the calendar).
    await call('PATCH', `/api/tasks/${task.id}`, { done: false });
    assert.equal(remRow('rem-past').done, 0);
  });

  await t('dragging a reminder moves its due date on the server, and its task follows', async () => {
    fake.put(tasksPath, 'move.ics', vtodo('rem-move', ['SUMMARY:Return books', `DUE;VALUE=DATE:${tomorrow}`]));
    fake.put(tasksPath, 'movet.ics', vtodo('rem-movet', ['SUMMARY:Call the bank', `DTSTART;TZID=Europe/Zurich:${tomorrow}T100000`, `DUE;TZID=Europe/Zurich:${tomorrow}T100000`]));
    await syncTasks();
    const later = new Date(Date.parse(`${tmr}T12:00:00Z`) + 3 * 86400000).toISOString().slice(0, 10);
    // All-day: a day.
    await rem.setReminderDue(remRow('rem-move').id, later);
    assert.match(stored(tasksPath, 'move.ics'), new RegExp(`DUE;VALUE=DATE:${later.replace(/-/g, '')}\\r\\n`));
    assert.equal(remRow('rem-move').due.slice(0, 10), later);
    assert.equal(taskOf('rem-move').due, later, 'the task follows');
    // Timed: a new time, the TZID and DTSTART kept in step.
    const to = new Date(Date.parse(remRow('rem-movet').due) + 2 * 86400000 + 90 * 60000).toISOString(); // +2 days, 11:30 local
    await rem.setReminderDue(remRow('rem-movet').id, to);
    const ics = stored(tasksPath, 'movet.ics');
    const d = new Date(Date.parse(`${tmr}T12:00:00Z`) + 2 * 86400000).toISOString().slice(0, 10).replace(/-/g, '');
    assert.match(ics, new RegExp(`DUE;TZID=Europe/Zurich:${d}T113000`));
    assert.match(ics, new RegExp(`DTSTART;TZID=Europe/Zurich:${d}T113000`));
    assert.equal(remRow('rem-movet').due, to);
    assert.match(taskOf('rem-movet').due, /T11:30$/);
    await assert.rejects(rem.setReminderDue(remRow('rem-move').id, 'tomorrow'), /YYYY-MM-DD/);
  });

  await t('a task renamed or moved in Daydeck: the reminder on the server follows', async () => {
    const patch = (uid, body) => call('PATCH', `/api/tasks/${taskOf(uid).id}`, body);
    const day = (n) => new Date(Date.parse(`${tmr}T12:00:00Z`) + n * DAY).toISOString().slice(0, 10);
    const plain = (d) => d.replace(/-/g, '');
    let r = await patch('rem-move', { title: 'Return books, all; 3', due: day(4) });
    assert.equal((r.body ?? r).reminder_error, null);
    assert.match(stored(tasksPath, 'move.ics'), /SUMMARY:Return books\\, all\\; 3/);
    assert.match(stored(tasksPath, 'move.ics'), new RegExp(`DUE;VALUE=DATE:${plain(day(4))}`));
    assert.deepEqual([taskOf('rem-move').title, taskOf('rem-move').due], ['Return books, all; 3', day(4)]);
    // All day → a time, and back; a timed one keeps its zone; no date.
    await patch('rem-move', { due: `${day(5)}T09:15` });
    assert.equal(taskOf('rem-move').due, `${day(5)}T09:15`);
    assert.equal(remRow('rem-move').all_day, 0);
    await patch('rem-move', { due: day(6) });
    assert.match(stored(tasksPath, 'move.ics'), new RegExp(`DUE;VALUE=DATE:${plain(day(6))}`));
    await patch('rem-movet', { due: `${day(3)}T08:00` });
    assert.match(stored(tasksPath, 'movet.ics'), new RegExp(`DUE;TZID=Europe/Zurich:${plain(day(3))}T080000`));
    await patch('rem-move', { due: null });
    assert.doesNotMatch(stored(tasksPath, 'move.ics'), /DUE/);
    assert.equal(taskOf('rem-move').due, null);
  });

  await t('a task you delete stays deleted', async () => {
    const id = taskOf('rem-yoga').id;
    await call('DELETE', `/api/tasks/${id}`);
    await syncTasks();
    assert.equal(taskOf('rem-yoga'), undefined);
    assert.equal(db.prepare("SELECT task_made FROM reminders WHERE uid = 'rem-yoga'").get().task_made, 1);
  });

  await t('a reminder deleted on the server disappears, with its open task', async () => {
    const taskId = taskOf('rem-milk').id;
    fake.del(tasksPath, 'milk.ics');
    await syncTasks();
    assert.equal(remRow('rem-milk'), undefined);
    assert.equal(db.prepare('SELECT id FROM tasks WHERE id = ?').get(taskId), undefined, 'its open task went too');
  });
}

console.log('changing the account');
{
  const routes = {};
  const app = new Proxy({}, { get: (_, m) => (url, fn) => (routes[`${m.toUpperCase()} ${url}`] = fn) });
  await (await imp('modules/calendar/calendars.js')).default(app);
  await (await imp('modules/calendar/routes.js')).default(app);
  const reply = { code: () => reply, send: (x) => x };
  const day = new Date(base + 26 * DAY).toISOString().slice(0, 10);
  const shown = (id) => routes['GET /api/events']({ query: { from: day, to: day } }).filter((e) => e.title.startsWith('Thesis talk')).map((e) => e.id === `task-${id}`);
  const count = (title) => [...fake.cols.values()].flatMap((c) => [...c.items.values()]).filter((x) => x.ical.includes(`SUMMARY:${title}`)).length;
  const connect = async (account) => {
    dav.saveCaldavAccount(account);
    await routes['POST /api/caldav/discover']({}, reply);
    await new Promise((r) => setTimeout(r, 300)); // study entries follow in the background
  };
  const same = { url: fake.url, user: fake.user, token: fake.token };
  let id;
  await t('removed: study entries show from Daydeck itself; the same account back: same event, no copy', async () => {
    id = task({ title: 'Thesis talk', due: day, kind: 'deadline' });
    await study.syncStudyTask(id);
    const href = taskRow(id).caldav_href;
    assert.deepEqual(shown(id), [false], 'the calendar event');
    dav.removeCaldavAccount();
    assert.deepEqual(shown(id), [true], 'the task');
    assert.equal(await study.syncStudyTask(id), null, 'editing it works without an account');
    await connect(same);
    assert.equal(taskRow(id).caldav_href, href);
    assert.deepEqual(shown(id), [false]);
    assert.equal(count('Thesis talk'), 1);
  });
  await t('another account: open entries get an event there, past ones do not', async () => {
    const past = task({ title: 'Thesis talk (last year)', due: '2020-01-01', kind: 'deadline' });
    db.prepare('UPDATE tasks SET caldav_cal_id = NULL, caldav_href = ? WHERE id = ?').run('https://old.example/cal/0b0e7a52-0000-4000-8000-000000000001.ics', past);
    dav.removeCaldavAccount();
    fake.del(fake.personal, taskRow(id).caldav_href.split('/').pop()); // that account never had it
    await connect(same);
    assert.ok(taskRow(id).caldav_cal_id);
    assert.equal(count('Thesis talk'), 1);
    assert.deepEqual(shown(id), [false]);
    assert.equal(taskRow(past).caldav_cal_id, null);
  });
  await t('links broken by an older version: the event is found again', async () => {
    const { caldav_cal_id: calId, caldav_href: href } = taskRow(id);
    db.prepare('UPDATE tasks SET caldav_cal_id = 99999 WHERE id = ?').run(id);
    assert.equal(study.relinkStudyTasks(), 1);
    assert.deepEqual([taskRow(id).caldav_cal_id, taskRow(id).caldav_href], [calId, href]);
  });
}

console.log('calendar server away, renamed, moved');
{
  const routes = {};
  const app = new Proxy({}, { get: (_, m) => (url, fn) => (routes[`${m.toUpperCase()} ${url}`] = fn) });
  await (await imp('modules/calendar/calendars.js')).default(app);
  await (await imp('modules/calendar/routes.js')).default(app);
  const call = async (route, req) => {
    let code = 200;
    const reply = { code: (c) => ((code = c), reply), send: (x) => x };
    return { body: await routes[route](req, reply), code };
  };
  const day = new Date(base + 28 * DAY).toISOString().slice(0, 10);
  const events = (title) => [...fake.cols.values()].flatMap((c) => [...c.items.values()]).filter((x) => x.ical.includes(`SUMMARY:${title}`));
  const cals = () => db.prepare("SELECT * FROM calendars WHERE kind = 'caldav' ORDER BY id").all();
  const setUrl = (url) => db.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('caldav_url', ?)").run(url);
  const away = (on) => {
    for (const c of cals()) db.prepare('UPDATE calendars SET url = ? WHERE id = ?').run(on ? c.url.replace(fake.url, 'http://127.0.0.1:9') : c.url.replace('http://127.0.0.1:9', fake.url), c.id);
    db.prepare(`UPDATE tasks SET caldav_href = replace(caldav_href, ?, ?)`).run(on ? fake.url : 'http://127.0.0.1:9', on ? 'http://127.0.0.1:9' : fake.url);
    db.prepare(`UPDATE caldav_items SET href = replace(href, ?, ?)`).run(on ? fake.url : 'http://127.0.0.1:9', on ? 'http://127.0.0.1:9' : fake.url);
    db.prepare(`UPDATE caldav_deletes SET href = replace(href, ?, ?)`).run(on ? fake.url : 'http://127.0.0.1:9', on ? 'http://127.0.0.1:9' : fake.url);
  };
  let clock = Date.now();
  const retry = () => study.retryStudySync({ now: (clock += 2 * 3600_000) });
  await t('study entries changed while the server was away are caught up, once each', async () => {
    const old = task({ title: 'Lab report', due: day, kind: 'deadline' });
    const gone = task({ title: 'Cancelled quiz', due: day, kind: 'exam' });
    assert.equal(await study.syncStudyTask(old), null);
    assert.equal(await study.syncStudyTask(gone), null);
    away(true);
    db.prepare("UPDATE tasks SET title = 'Lab report v2' WHERE id = ?").run(old);
    assert.ok(await study.syncStudyTask(old), 'says that it failed');
    const fresh = task({ title: 'New talk', due: day, kind: 'exam' });
    assert.ok(await study.syncStudyTask(fresh));
    await study.unlinkStudyTask(taskRow(gone));
    db.prepare('DELETE FROM tasks WHERE id = ?').run(gone);
    assert.equal(await retry(), 0, 'still away');
    away(false);
    assert.deepEqual([events('Lab report v2').length, events('New talk').length, events('Cancelled quiz').length], [0, 0, 1]);
    assert.equal(await retry(), 3);
    assert.deepEqual([events('Lab report v2').length, events('New talk').length, events('Cancelled quiz').length], [1, 1, 0]);
    assert.equal(taskRow(fresh).caldav_retry, null);
    assert.equal(await retry(), 0, 'nothing left');
  });
  await t('an event whose answer got lost is not added twice', async () => {
    const id = task({ title: 'Oral exam', due: day, kind: 'exam' });
    await study.syncStudyTask(id);
    const uid = taskRow(id).caldav_href.split('/').pop().replace('.ics', '');
    db.prepare('UPDATE tasks SET caldav_cal_id = NULL, caldav_href = NULL, caldav_retry = ? WHERE id = ?').run(uid, id); // as if the PUT had timed out
    db.prepare("UPDATE tasks SET title = 'Oral exam (moved)' WHERE id = ?").run(id);
    assert.equal(await retry(), 1);
    assert.equal(events('Oral exam').length, 1);
    assert.equal(events('Oral exam (moved)').length, 1);
    assert.ok(taskRow(id).caldav_href.includes(uid));
  });
  await t('a wrong login is refused and the working one stays', async () => {
    const r = await call('PUT /api/caldav', { body: { url: fake.url, user: fake.user, token: 'typo' } });
    assert.equal(r.code, 400);
    assert.match(r.body.error, /Authentication failed/);
    assert.equal(setting('caldav_token'), fake.token);
    const other = await call('PUT /api/caldav', { body: { url: 'http://127.0.0.1:9', user: fake.user } });
    assert.equal(other.code, 400);
    assert.match(other.body.error, /app password/, 'the saved password is not sent to another server');
    assert.equal(setting('caldav_url'), fake.url);
    assert.equal((await call('PUT /api/caldav', { body: { url: fake.url, user: fake.user } })).code, 200);
  });
  await t('a calendar renamed in Daydeck keeps its name', async () => {
    const c = cals().find((x) => !x.todos_only);
    assert.equal((await call('PATCH /api/calendars/:id', { params: { id: c.id }, body: { name: 'My week' } })).body.name, 'My week');
    await dav.discoverCalendars();
    assert.equal(cals().find((x) => x.id === c.id).name, 'My week');
  });
  await t('a new address for the same server: same calendars, colours and links; others go', async () => {
    const before = cals();
    const id = task({ title: 'Address test', due: day, kind: 'exam' });
    await study.syncStudyTask(id);
    // As if everything had been read from the old address.
    away(true);
    setUrl('http://127.0.0.1:9');
    db.prepare("INSERT INTO calendars (name, url, kind) VALUES ('Only there', 'http://127.0.0.1:9/caldav/luca/only-there/', 'caldav')").run();
    assert.equal((await call('PUT /api/caldav', { body: { url: fake.url, user: fake.user, token: fake.token } })).code, 200);
    await dav.discoverCalendars();
    assert.deepEqual(cals().map((c) => [c.id, c.url, c.color, c.name]), before.map((c) => [c.id, c.url, c.color, c.name]));
    for (const c of cals()) await dav.syncCaldavCalendar(c);
    db.prepare("UPDATE tasks SET title = 'Address test 2' WHERE id = ?").run(id);
    assert.equal(await study.syncStudyTask(id), null);
    assert.equal(events('Address test').length, 1);
    assert.equal(events('Address test 2').length, 1);
    assert.equal(setting('caldav_moved'), null);
  });
}

console.log('other servers');
await t('CDATA, hex and emoji entities in the answer', () => {
  const xml = `<?xml version="1.0"?><d:multistatus xmlns:d="DAV:" xmlns:cal="urn:ietf:params:xml:ns:caldav"><d:response><d:href>/cal/a&#x2F;b.ics</d:href><d:propstat><d:prop><d:getetag>&quot;1&quot;</d:getetag><d:displayname>Uni &#x1F393; &amp;amp; &apos;Home&apos;</d:displayname><cal:calendar-data><![CDATA[BEGIN:VCALENDAR
SUMMARY:A & B < C &amp; D
END:VCALENDAR]]></cal:calendar-data></d:prop><d:status>HTTP/1.1 200 OK</d:status></d:propstat></d:response><d:sync-token><![CDATA[tok/1]]></d:sync-token></d:multistatus>`;
  const { responses, syncToken } = dav.parseMultiStatus(xml);
  assert.equal(responses.length, 1);
  assert.equal(responses[0].href, '/cal/a/b.ics');
  assert.equal(responses[0].etag, '"1"');
  assert.equal(responses[0].displayname, "Uni 🎓 &amp; 'Home'");
  assert.equal(responses[0].calendarData, 'BEGIN:VCALENDAR\nSUMMARY:A & B < C &amp; D\nEND:VCALENDAR');
  assert.equal(syncToken, 'tok/1');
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
