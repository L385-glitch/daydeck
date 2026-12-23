// Repeating events and how feed events are read: the right days, times and
// lengths, and moving a whole series. Expected dates were compared with
// python-dateutil. Run from server/: npm run test:caldav
import assert from 'node:assert/strict';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { t, summary } from './harness.mjs';

const src = process.argv[2] || new URL('../src', import.meta.url).pathname;
const imp = (f) => import(pathToFileURL(path.join(src, f)).href);
const { setSetting } = await imp('db.js');
const { parseICS, expandEvents } = await imp('ics.js');
const { editSeries, editSingle } = await imp('icsedit.js');
setSetting('user_tz', 'Europe/Zurich');

const ics = (...lines) => `BEGIN:VCALENDAR\r\nVERSION:2.0\r\nBEGIN:VEVENT\r\nUID:x\r\n${lines.join('\r\n')}\r\nSUMMARY:t\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n`;
const YEAR = [Date.UTC(2026, 0, 1), Date.UTC(2026, 11, 31, 23)];
const occ = (text, [a, b] = YEAR) => expandEvents(parseICS(text), a, b);
const days = (text, range) => occ(text, range).map((o) => o.start.slice(5, 10));
/** First days (MM-DD) in 2026 of a rule starting at `start` 10:00 in Zurich. */
const rule = (rrule, start = '20260108', n = 5) => days(ics(`DTSTART;TZID=Europe/Zurich:${start}T100000`, `RRULE:${rrule}`)).slice(0, n).join(' ');

console.log('which days a rule falls on');
await t('nth weekday of the month, also counted from the end', () => {
  assert.equal(rule('FREQ=MONTHLY;BYDAY=2TH'), '01-08 02-12 03-12 04-09 05-14');
  assert.equal(rule('FREQ=MONTHLY;BYDAY=-1FR', '20260130'), '01-30 02-27 03-27 04-24 05-29');
  assert.equal(rule('FREQ=MONTHLY;BYDAY=MO,TU,WE,TH,FR;BYSETPOS=-1', '20260130'), '01-30 02-27 03-31 04-30 05-29');
  assert.equal(rule('FREQ=YEARLY;BYMONTH=3;BYDAY=-1SU', '20200329'), '03-29');
});
await t('daily on weekdays only', () => {
  assert.equal(rule('FREQ=DAILY;BYDAY=MO,TU,WE,TH,FR'), '01-08 01-09 01-12 01-13 01-14');
});
await t('a day the month does not have is left out; -1 is the last day', () => {
  assert.equal(rule('FREQ=MONTHLY', '20260131'), '01-31 03-31 05-31 07-31 08-31');
  assert.equal(rule('FREQ=MONTHLY;BYMONTHDAY=-1', '20260131'), '01-31 02-28 03-31 04-30 05-31');
  assert.equal(rule('FREQ=YEARLY', '20240229'), '');
});
await t('every 2 weeks on two days, also with weeks that start on Sunday', () => {
  assert.equal(rule('FREQ=WEEKLY;INTERVAL=2;BYDAY=SU,TU', '20260106', 4), '01-06 01-11 01-20 01-25');
  assert.equal(rule('FREQ=WEEKLY;INTERVAL=2;BYDAY=SU,TU;WKST=SU', '20260106', 4), '01-06 01-18 01-20 02-01');
});
await t('COUNT and UNTIL (a plain date includes that day, where the event is)', () => {
  assert.equal(rule('FREQ=WEEKLY;COUNT=3'), '01-08 01-15 01-22');
  assert.equal(rule('FREQ=DAILY;UNTIL=20260110'), '01-08 01-09 01-10');
  const late = ics('DTSTART;TZID=America/New_York:20260108T230000', 'RRULE:FREQ=DAILY;UNTIL=20260110');
  assert.equal(occ(late).length, 3);
});
await t('EXDATE takes a day out, RDATE adds one, with or without a rule', () => {
  assert.equal(days(ics('DTSTART:20260108T100000Z', 'RRULE:FREQ=WEEKLY;COUNT=3', 'EXDATE:20260115T100000Z', 'RDATE:20260116T100000Z')).join(' '), '01-08 01-16 01-22');
  assert.equal(days(ics('DTSTART:20260108T100000Z', 'RDATE:20260110T100000Z,20260112T100000Z')).join(' '), '01-08 01-10 01-12');
});
await t('an old daily event still shows today, and keeps its local time', () => {
  const o = occ(ics('DTSTART;TZID=Europe/Zurich:20050102T080000', 'RRULE:FREQ=DAILY'));
  assert.equal(o.length, 365);
  assert.equal(o[0].start, '2026-01-01T07:00:00.000Z');
  assert.equal(o[180].start.slice(11), '06:00:00.000Z');
});
await t('a rule Daydeck does not know shows the first event only', () => {
  assert.equal(rule('FREQ=YEARLY;BYWEEKNO=20'), '01-08');
  assert.equal(rule('FREQ=HOURLY'), '01-08');
});

console.log('reading events');
const one = (...lines) => parseICS(ics(...lines)).map((e) => [e.start.slice(5, 16), e.end.slice(5, 16)])[0];
await t('Outlook time zone with a colon in quotes', () => {
  const tz = 'TZID="(UTC+01:00) Amsterdam, Berlin, Bern"';
  assert.deepEqual(one(`DTSTART;${tz}:20260108T090000`, `DTEND;${tz}:20260108T100000`), ['01-08T08:00', '01-08T09:00']);
});
await t('DURATION instead of an end', () => {
  assert.deepEqual(one('DTSTART:20260108T090000Z', 'DURATION:PT1H30M'), ['01-08T09:00', '01-08T10:30']);
  assert.deepEqual(one('DTSTART;VALUE=DATE:20260108', 'DURATION:P2D'), ['01-08T00:00', '01-09T23:59']);
  assert.deepEqual(one('DTSTART;VALUE=DATE:20260108'), ['01-08T00:00', '01-08T23:59']);
});
await t('a time without a zone is meant where the user is, winter and summer', () => {
  assert.equal(one('DTSTART:20260108T090000')[0], '01-08T08:00');
  assert.equal(one('DTSTART:20260708T090000')[0], '07-08T07:00');
});
await t('times right around a DST change', () => {
  assert.equal(one('DTSTART;TZID=Europe/Zurich:20260329T013000')[0], '03-29T00:30');
  assert.equal(one('DTSTART;TZID=America/New_York:20260308T040000')[0], '03-08T08:00');
});

console.log('reminders');
await t('a repeating reminder without a zone moves on in the user’s time', async () => {
  const { setTodoDone } = await imp('reminders.js');
  const todo = 'BEGIN:VCALENDAR\r\nBEGIN:VTODO\r\nUID:x\r\nDUE:20260326T090000\r\nRRULE:FREQ=WEEKLY\r\nSUMMARY:t\r\nEND:VTODO\r\nEND:VCALENDAR\r\n';
  assert.match(setTodoDone(todo, 'x', true).ical, /DUE:20260402T090000\r\n/);
});

console.log('moving a whole series');
const zurich = (iso) => Date.parse(iso);
const move = (text, from, to, extra = {}) =>
  editSeries(text, zurich(from), { title: 't', description: '', location: '', allDay: false, startMs: zurich(to), endMs: zurich(to) + 3600000, ...extra });
const line = (text, name) => text.match(new RegExp(`^${name}.*$`, 'm'))[0].trim();
await t('weekly on Monday → Tuesday', () => {
  const out = move(ics('DTSTART;TZID=Europe/Zurich:20260105T100000', 'RRULE:FREQ=WEEKLY;BYDAY=MO;COUNT=4', 'EXDATE;TZID=Europe/Zurich:20260119T100000'), '2026-01-12T10:00+01:00', '2026-01-13T11:00+01:00');
  assert.equal(line(out, 'RRULE'), 'RRULE:FREQ=WEEKLY;BYDAY=TU;COUNT=4');
  assert.equal(days(out).join(' '), '01-06 01-13 01-27', 'the exception moves along');
});
await t('every 2 weeks on two days keeps its rhythm', () => {
  const text = ics('DTSTART;TZID=Europe/Zurich:20260105T100000', 'RRULE:FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,WE');
  assert.equal(days(text).slice(0, 4).join(' '), '01-05 01-07 01-19 01-21');
  assert.equal(days(move(text, '2026-01-07T10:00+01:00', '2026-01-06T10:00+01:00')).slice(0, 4).join(' '), '01-04 01-06 01-18 01-20');
});
await t('day of the month and end date move along', () => {
  const out = move(ics('DTSTART;TZID=Europe/Zurich:20260110T100000', 'RRULE:FREQ=MONTHLY;BYMONTHDAY=10;UNTIL=20260410T080000Z'), '2026-02-10T10:00+01:00', '2026-02-12T15:00+01:00');
  assert.equal(days(out).join(' '), '01-12 02-12 03-12 04-12');
});
await t('moved from winter into summer time: the local time stays right', () => {
  const out = move(ics('DTSTART;TZID=Europe/Zurich:20260301T100000', 'RRULE:FREQ=WEEKLY'), '2026-03-22T10:00+01:00', '2026-03-29T10:00+02:00');
  assert.equal(line(out, 'DTSTART'), 'DTSTART;TZID=Europe/Zurich:20260308T100000');
});
await t('only the time or title changes: the rule stays exactly as it was', () => {
  const text = ics('DTSTART;TZID=Europe/Zurich:20260108T100000', 'RRULE:FREQ=MONTHLY;BYDAY=2TH;X-FOO=1');
  assert.equal(line(move(text, '2026-01-08T10:00+01:00', '2026-01-08T12:00+01:00'), 'RRULE'), 'RRULE:FREQ=MONTHLY;BYDAY=2TH;X-FOO=1');
});
await t('"2nd Thursday" to another day is refused with an explanation', () => {
  assert.throws(() => move(ics('DTSTART;TZID=Europe/Zurich:20260108T100000', 'RRULE:FREQ=MONTHLY;BYDAY=2TH'), '2026-01-08T10:00+01:00', '2026-01-09T10:00+01:00'), (e) => e.status === 400 && /2nd Thursday/.test(e.message));
});
await t('edits keep an Outlook zone and a time without zone as they were', () => {
  const ev = { title: 't', description: '', location: '', allDay: false, startMs: zurich('2026-01-08T11:00+01:00'), endMs: zurich('2026-01-08T12:00+01:00') };
  assert.match(editSingle(ics('DTSTART;TZID="(UTC+01:00) Amsterdam, Berlin":20260108T090000'), ev), /DTSTART;TZID="\(UTC\+01:00\) Amsterdam, Berlin":20260108T110000/);
  assert.match(editSingle(ics('DTSTART:20260108T090000'), ev), /DTSTART:20260108T110000\r\n/);
});

summary();
