// Calendar time zones that Node on Linux doesn't know: Outlook / Exchange send
// Windows names ("W. Europe Standard Time"), display names and prefixed IANA
// names. They must import at the right time and never break a sync.
// Run on Linux (CI), where Intl rejects Windows names.
import assert from 'node:assert/strict';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const src = process.argv[2] || new URL('../src', import.meta.url).pathname;
const imp = (f) => import(pathToFileURL(path.join(src, f)).href);
const { db } = await imp('db.js');
const { resolveTz, isValidTz } = await imp('tz.js');
const { parseICS, expandEvents, tzParts, tzOffsetMinutes } = await imp('ics.js');

let passed = 0;
let failed = 0;
async function t(name, fn) {
  try {
    await fn();
    passed++;
    console.log(`  ✓ ${name}`);
  } catch (e) {
    failed++;
    console.log(`  ✗ ${name}\n    ${e.stack || e}`);
  }
}

const OUTLOOK = (events) => `BEGIN:VCALENDAR
METHOD:PUBLISH
PRODID:Microsoft Exchange Server 2010
VERSION:2.0
X-WR-CALNAME:Kalender
BEGIN:VTIMEZONE
TZID:W. Europe Standard Time
BEGIN:STANDARD
DTSTART:16010101T030000
TZOFFSETFROM:+0200
TZOFFSETTO:+0100
RRULE:FREQ=YEARLY;INTERVAL=1;BYDAY=-1SU;BYMONTH=10
END:STANDARD
BEGIN:DAYLIGHT
DTSTART:16010101T020000
TZOFFSETFROM:+0100
TZOFFSETTO:+0200
RRULE:FREQ=YEARLY;INTERVAL=1;BYDAY=-1SU;BYMONTH=3
END:DAYLIGHT
END:VTIMEZONE
${events}
END:VCALENDAR
`;
const ev = (uid, tzid, start, end, extra = '') => `BEGIN:VEVENT
UID:${uid}
SUMMARY:${uid}
DTSTART;TZID=${tzid}:${start}
DTEND;TZID=${tzid}:${end}
${extra}END:VEVENT`;

console.log('time zones');

await t('Windows and other calendar names map to IANA zones', () => {
  if (!isValidTz('W. Europe Standard Time')) console.log('    (this Node rejects Windows names, like Linux servers)');
  assert.equal(resolveTz('W. Europe Standard Time'), 'Europe/Berlin');
  assert.equal(resolveTz('"W. Europe Standard Time"'), 'Europe/Berlin', 'quoted');
  assert.equal(resolveTz('w. europe standard time'), 'Europe/Berlin', 'any case');
  assert.equal(resolveTz('Romance Standard Time'), 'Europe/Paris');
  assert.equal(resolveTz('Eastern Standard Time'), 'America/New_York');
  assert.equal(resolveTz('GMT Standard Time'), 'Europe/London');
  assert.equal(resolveTz('(UTC+01:00) Amsterdam, Berlin, Bern, Rome, Stockholm, Vienna'), 'Europe/Berlin');
  assert.equal(resolveTz('/mozilla.org/20050126_1/Europe/Berlin'), 'Europe/Berlin');
  assert.equal(resolveTz('Europe/Zurich'), 'Europe/Zurich');
  assert.equal(resolveTz(''), 'UTC');
});

await t('an unknown name falls back to the user’s time zone instead of failing', () => {
  db.prepare("INSERT INTO settings (key, value) VALUES ('user_tz', 'Europe/Zurich') ON CONFLICT(key) DO UPDATE SET value = excluded.value").run();
  assert.equal(resolveTz('Customized Time Zone'), 'Europe/Zurich');
  assert.doesNotThrow(() => tzParts(Date.parse('2026-12-07T09:15:00Z'), 'Customized Time Zone'));
  assert.equal(tzParts(Date.parse('2026-12-07T09:15:00Z'), 'W. Europe Standard Time').hh, 10);
  assert.equal(tzOffsetMinutes('W. Europe Standard Time', new Date('2026-07-01T12:00:00Z')), 120);
});

await t('Outlook events import at the right time (winter and summer)', () => {
  const evs = parseICS(
    OUTLOOK(
      [
        ev('Winter lecture', 'W. Europe Standard Time', '20261207T101500', '20261207T120000'),
        ev('Summer lecture', 'W. Europe Standard Time', '20260615T101500', '20260615T120000'),
        ev('Quoted', '"W. Europe Standard Time"', '20261208T080000', '20261208T090000'),
      ].join('\n')
    )
  );
  const by = Object.fromEntries(evs.map((e) => [e.uid, e]));
  assert.equal(by['Winter lecture'].start, '2026-12-07T09:15:00.000Z');
  assert.equal(by['Winter lecture'].end, '2026-12-07T11:00:00.000Z');
  assert.equal(by['Summer lecture'].start, '2026-06-15T08:15:00.000Z');
  assert.equal(by.Quoted.start, '2026-12-08T07:00:00.000Z');
  assert.equal(by['Winter lecture'].tz, 'Europe/Berlin', 'stored as an IANA name');
});

await t('a weekly Outlook series expands across the DST change without failing', () => {
  const evs = parseICS(OUTLOOK(ev('Weekly', 'W. Europe Standard Time', '20261019T101500', '20261019T120000', 'RRULE:FREQ=WEEKLY;COUNT=3;BYDAY=MO\n')));
  const occ = expandEvents(evs, Date.parse('2026-10-01T00:00:00Z'), Date.parse('2026-12-01T00:00:00Z')).map((e) => e.start);
  assert.deepEqual(occ, ['2026-10-19T08:15:00.000Z', '2026-10-26T09:15:00.000Z', '2026-11-02T09:15:00.000Z'], 'always 10:15 local');
});

await t('a calendar with an unknown time zone still imports', () => {
  const evs = parseICS(OUTLOOK(ev('Odd', 'Customized Time Zone', '20261207T101500', '20261207T120000', 'RRULE:FREQ=WEEKLY;COUNT=2\n')));
  const occ = expandEvents(evs, Date.parse('2026-12-01T00:00:00Z'), Date.parse('2027-01-01T00:00:00Z'));
  assert.equal(occ.length, 2);
  assert.equal(occ[0].start, '2026-12-07T09:15:00.000Z', 'read in the user’s time zone (Zurich)');
});

await t('webcal:// feed links (iCloud, Outlook) are stored as https://', async () => {
  const { makeApp } = await import(new URL('./harness.mjs', import.meta.url).href);
  const { app, call } = makeApp();
  await (await imp('modules/calendar/calendars.js')).default(app);
  const r = await call('POST', '/api/calendars', { name: 'iCloud', url: 'webcal://127.0.0.1:9/feed.ics' });
  assert.equal(r.code, 201, JSON.stringify(r.body));
  assert.equal(db.prepare("SELECT url FROM calendars WHERE name = 'iCloud'").get().url, 'https://127.0.0.1:9/feed.ics');
  assert.equal((await call('POST', '/api/calendars', { name: 'Bad', url: 'ftp://x/y.ics' })).code, 400);
});

console.log(`${passed} passed${failed ? `, ${failed} failed` : ''}`);
if (failed) process.exit(1);
