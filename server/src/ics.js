import crypto from 'node:crypto';
import { db, setting, setSetting, delSetting, bumpCalendarVersion } from './db.js';
import { resolveTz } from './tz.js';

const FETCH_TIMEOUT_MS = 30000;

function fetchIcs(url) {
  return fetch(url, {
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    headers: { 'User-Agent': 'Daydeck/1.0 (personal iCal sync)' },
  });
}

/**
 * Offset in minutes of a timezone at a given instant. Any calendar TZID works
 * (Windows names like "W. Europe Standard Time" too, see tz.js).
 */
export function tzOffsetMinutes(timeZone, date) {
  try {
    const dtf = new Intl.DateTimeFormat('en-US', {
      timeZone: resolveTz(timeZone),
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
    const parts = {};
    for (const p of dtf.formatToParts(date)) parts[p.type] = p.value;
    const asUTC = Date.UTC(+parts.year, +parts.month - 1, +parts.day, (+parts.hour % 24), +parts.minute, +parts.second);
    return (asUTC - date.getTime()) / 60000;
  } catch {
    return 0;
  }
}

function utcIso(y, mo, d, hh, mm, ss, offsetMinutes) {
  return new Date(Date.UTC(y, mo - 1, d, hh, mm, ss) - offsetMinutes * 60000).toISOString();
}

/**
 * Parse an iCal date value.
 * Returns { allDay, start, end } where start/end are UTC ISO strings
 * (end = last instant of the day for all-day events).
 */
export function parseDateValue(params, raw) {
  const val = String(raw).trim();
  if (params.VALUE === 'DATE' || /^\d{8}$/.test(val)) {
    const y = +val.slice(0, 4), mo = +val.slice(4, 6), d = +val.slice(6, 8);
    return {
      allDay: true,
      start: utcIso(y, mo, d, 0, 0, 0, 0),
      end: utcIso(y, mo, d, 23, 59, 59, 0),
      exclusiveStartMs: Date.UTC(y, mo - 1, d),
    };
  }
  const m = val.match(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})?(Z?)$/);
  if (!m) return null;
  const y = +m[1], mo = +m[2], d = +m[3], hh = +m[4], mi = +m[5], ss = +(m[6] || 0);
  if (m[7] === 'Z') {
    return { allDay: false, start: utcIso(y, mo, d, hh, mi, ss, 0) };
  }
  const wallMs = Date.UTC(y, mo - 1, d, hh, mi, ss);
  if (params.TZID) {
    const off = tzOffsetMinutes(params.TZID, new Date(wallMs));
    return { allDay: false, start: new Date(wallMs - off * 60000).toISOString() };
  }
  // Floating time: assume UTC
  return { allDay: false, start: new Date(wallMs).toISOString() };
}

function unescapeIcsValue(v) {
  return String(v)
    .replace(/\\n/gi, '\n')
    .replace(/\\([,;\\])/g, '$1')
    .replace(/\\"/g, '"');
}

// --- Recurrence (RRULE) expansion -------------------------------------------
// Recurring events are expanded into individual occurrences over a window around
// "now" so they show up in the calendar views. Only the common cases are handled
// (DAILY/WEEKLY/MONTHLY/YEARLY with INTERVAL, BYDAY, BYMONTHDAY, BYMONTH, COUNT,
// UNTIL); exotic rules degrade gracefully to the first occurrence.

const BYDAY_MAP = { MO: 0, TU: 1, WE: 2, TH: 3, FR: 4, SA: 5, SU: 6 };
const DOW_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/** Local date/time parts (in a timezone) of a UTC instant. dow: 0=Sun..6=Sat. Never throws. */
export function tzParts(instantMs, timeZone) {
  let zone = resolveTz(timeZone);
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: zone });
  } catch {
    zone = 'UTC';
  }
  const dtf = new Intl.DateTimeFormat('en-US', {
    timeZone: zone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    weekday: 'short',
  });
  const parts = {};
  for (const p of dtf.formatToParts(new Date(instantMs))) parts[p.type] = p.value;
  return {
    y: +parts.year,
    mo: +parts.month,
    d: +parts.day,
    hh: +parts.hour % 24,
    mi: +parts.minute,
    ss: +parts.second,
    dow: DOW_NAMES.indexOf(parts.weekday),
  };
}

/** UTC instant (ms) of a local wall-clock time in a timezone. */
export function tzInstant(y, mo, d, hh, mi, ss, timeZone) {
  const guess = Date.UTC(y, mo - 1, d, hh, mi, ss);
  return guess - tzOffsetMinutes(timeZone, new Date(guess)) * 60000;
}

/** Add n days to a local date (DST-agnostic), keeping the time. */
function addLocalDays(p, n) {
  const dt = new Date(Date.UTC(p.y, p.mo - 1, p.d + n));
  return { y: dt.getUTCFullYear(), mo: dt.getUTCMonth() + 1, d: dt.getUTCDate(), hh: p.hh, mi: p.mi, ss: p.ss };
}

/** Add n months to a local date, clamping the day to the month length. */
function addLocalMonths(p, n) {
  const total = p.y * 12 + (p.mo - 1) + n;
  const y = Math.floor(total / 12);
  const mo = (total % 12) + 1;
  const dim = new Date(Date.UTC(y, mo, 0)).getUTCDate();
  return { y, mo, d: Math.min(p.d, dim), hh: p.hh, mi: p.mi, ss: p.ss };
}

function parseRRule(value) {
  const rule = { freq: null, interval: 1, byday: [], bymonthday: [], bymonth: [], count: null, until: null };
  for (const part of String(value).split(';')) {
    const eq = part.indexOf('=');
    if (eq < 0) continue;
    const key = part.slice(0, eq).toUpperCase().trim();
    const val = part.slice(eq + 1).trim();
    if (key === 'FREQ') rule.freq = val.toUpperCase();
    else if (key === 'INTERVAL') rule.interval = Math.max(1, parseInt(val, 10) || 1);
    else if (key === 'BYDAY')
      rule.byday = val
        .split(',')
        .map((s) => s.trim().toUpperCase().replace(/^[+-]?\d/, ''))
        .filter((s) => s in BYDAY_MAP);
    else if (key === 'BYMONTHDAY')
      rule.bymonthday = val.split(',').map((s) => parseInt(s, 10)).filter((n) => !isNaN(n));
    else if (key === 'BYMONTH') rule.bymonth = val.split(',').map((s) => parseInt(s, 10)).filter((n) => !isNaN(n));
    else if (key === 'COUNT') rule.count = parseInt(val, 10);
    else if (key === 'UNTIL') rule.until = val;
  }
  return rule;
}

/** Parse an UNTIL value (date or datetime) into a UTC ms (end-of-day for dates). */
function parseUntil(value) {
  const v = String(value).trim();
  const md = v.match(/^(\d{4})(\d{2})(\d{2})$/);
  if (md) return Date.UTC(+md[1], +md[2] - 1, +md[3]) + 86399999;
  const mdt = v.match(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z?$/);
  if (mdt) return Date.UTC(+mdt[1], +mdt[2] - 1, +mdt[3], +mdt[4], +mdt[5], +mdt[6]);
  return null;
}

/** Expand one recurring event into occurrence events within [windowStartMs, windowEndMs]. */
function expandRecurrence(base, rule, windowStartMs, windowEndMs) {
  const startMs = Date.parse(base.start);
  const durationMs = Date.parse(base.end) - startMs;
  const tz = base.tz || 'UTC';
  const exdates = new Set((base.exdates || []).map((s) => Date.parse(s)));
  const untilMs = rule.until ? parseUntil(rule.until) : null;
  const out = [];
  let guard = 0;
  let total = 0;
  const MAX = 4000;

  const emit = (ms) => {
    if (ms < startMs || (untilMs != null && ms > untilMs)) return;
    // COUNT applies to the RRULE set before EXDATE exclusions (RFC 5545 §3.8.5.3).
    total++;
    if (rule.count != null && total > rule.count) return;
    if (exdates.has(ms)) return;
    if (ms < windowStartMs || ms > windowEndMs) return;
    out.push({
      ...base,
      uid: `${base.uid}@${ms}`,
      recurrenceId: new Date(ms).toISOString(),
      start: new Date(ms).toISOString(),
      end: new Date(ms + durationMs).toISOString(),
    });
  };
  const reachedCount = () => rule.count != null && total >= rule.count;

  const sp = tzParts(startMs, tz);
  const at = (p) => tzInstant(p.y, p.mo, p.d, p.hh, p.mi, p.ss, tz);

  if (rule.freq === 'DAILY') {
    let p = { ...sp };
    while (guard++ < MAX) {
      emit(at(p));
      if (reachedCount()) break;
      p = addLocalDays(p, rule.interval);
      if (at(p) > windowEndMs) break;
    }
  } else if (rule.freq === 'WEEKLY') {
    let dows = rule.byday.length ? rule.byday.map((b) => BYDAY_MAP[b]) : [(sp.dow + 6) % 7];
    dows.sort((a, b) => a - b);
    const back = (sp.dow + 6) % 7;
    let week = addLocalDays({ ...sp, hh: 0, mi: 0, ss: 0 }, -back);
    while (guard++ < MAX) {
      let stop = false;
      for (const dow of dows) {
        const p = { y: week.y, mo: week.mo, d: week.d + dow, hh: sp.hh, mi: sp.mi, ss: sp.ss };
        emit(at(p));
        if (reachedCount()) {
          stop = true;
          break;
        }
      }
      if (stop) break;
      week = addLocalDays(week, 7 * rule.interval);
      if (tzInstant(week.y, week.mo, week.d, 0, 0, 0, tz) > windowEndMs) break;
    }
  } else if (rule.freq === 'MONTHLY') {
    const days = (rule.bymonthday.length ? rule.bymonthday : [sp.d]).sort((a, b) => a - b);
    let p = { y: sp.y, mo: sp.mo, d: 1 };
    while (guard++ < MAX) {
      let stop = false;
      for (const day of days) {
        const dp = { y: p.y, mo: p.mo, d: day, hh: sp.hh, mi: sp.mi, ss: sp.ss };
        emit(at(dp));
        if (reachedCount()) {
          stop = true;
          break;
        }
      }
      if (stop) break;
      p = addLocalMonths(p, rule.interval);
      if (tzInstant(p.y, p.mo, 1, 0, 0, 0, tz) > windowEndMs) break;
    }
  } else if (rule.freq === 'YEARLY') {
    const months = rule.bymonth.length ? rule.bymonth : [sp.mo];
    const days = rule.bymonthday.length ? rule.bymonthday : [sp.d];
    let y = sp.y;
    while (guard++ < MAX) {
      let stop = false;
      for (const mo of months) {
        for (const day of days) {
          emit(at({ y, mo, d: day, hh: sp.hh, mi: sp.mi, ss: sp.ss }));
          if (reachedCount()) {
            stop = true;
            break;
          }
        }
        if (stop) break;
      }
      if (stop) break;
      y += rule.interval;
      if (tzInstant(y, 1, 1, 0, 0, 0, tz) > windowEndMs) break;
    }
  }

  return out;
}

/** Expand all recurring events; non-recurring events pass through unchanged. */
export function expandEvents(events, windowStartMs, windowEndMs) {
  const out = [];
  for (const ev of events) {
    if (ev.rrule && ev.rrule.freq) out.push(...expandRecurrence(ev, ev.rrule, windowStartMs, windowEndMs));
    else out.push(ev);
  }
  return out;
}

function finalizeEvent(props) {
  const uid = props.UID ? String(props.UID.value).trim() : crypto.randomUUID();
  const title = props.SUMMARY ? unescapeIcsValue(props.SUMMARY.value).trim() : '(no title)';
  const description = props.DESCRIPTION ? unescapeIcsValue(props.DESCRIPTION.value).trim() : '';
  const location = props.LOCATION ? unescapeIcsValue(props.LOCATION.value).trim() : '';

  const start = parseDateValue(props.DTSTART.params, props.DTSTART.value);
  if (!start) return null;

  let end = null;
  if (props.DTEND) {
    const parsed = parseDateValue(props.DTEND.params, props.DTEND.value);
    if (parsed) {
      if (start.allDay && parsed.allDay) {
        // VALUE=DATE DTEND is exclusive: it marks the day AFTER the last day
        end = new Date((parsed.exclusiveStartMs || Date.parse(parsed.start)) - 1000).toISOString();
      } else {
        end = parsed.end ?? parsed.start;
      }
    }
  }
  if (!end) {
    end = new Date(Date.parse(start.start) + 3600000).toISOString();
  }

  // Recurrence: the event's timezone (for expanding at the same local time), the
  // RRULE if present, and any EXDATE exclusions.
  // Stored as an IANA name: Windows names from Outlook are translated (tz.js).
  const tz = props.DTSTART.params.TZID ? resolveTz(props.DTSTART.params.TZID) : 'UTC';
  const rrule = props.RRULE ? parseRRule(props.RRULE.value) : null;
  const exdates = [];
  for (const ex of props.__exdates || []) {
    for (const raw of String(ex.value).split(',')) {
      const p = parseDateValue(ex.params, raw.trim());
      if (p) exdates.push(p.start);
    }
  }
  // RECURRENCE-ID marks a modified single occurrence of a recurring series.
  let recurrenceId = null;
  if (props['RECURRENCE-ID']) {
    const p = parseDateValue(props['RECURRENCE-ID'].params, props['RECURRENCE-ID'].value);
    if (p) recurrenceId = p.start;
  }
  const cancelled = props.STATUS ? /^CANCELLED$/i.test(String(props.STATUS.value).trim()) : false;

  const rruleRaw = props.RRULE ? String(props.RRULE.value).trim() : null;
  // RFC 7986 COLOR: a CSS colour name set on this event (overrides the calendar's).
  const color = props.COLOR ? String(props.COLOR.value).trim().toLowerCase() : null;
  return { uid, title, description, location, allDay: start.allDay, start: start.start, end, tz, rrule, rruleRaw, color, exdates, recurrenceId, cancelled };
}

/**
 * Parse an ICS document, return a flat array of events.
 * Only top-level VEVENT properties are read (VALARM/other nested components are
 * skipped, so a reminder's DESCRIPTION never replaces the event's). Modified
 * occurrences (RECURRENCE-ID) are returned as their own events and removed from
 * their master's expansion so they do not show twice.
 */
export function parseICS(text) {
  const unfolded = String(text).replace(/\r\n?/g, '\n').replace(/\n[ \t]/g, '');
  const lines = unfolded.split('\n');
  const rawEvents = [];
  const stack = [];
  let cur = null;

  for (const line of lines) {
    const upper = line.toUpperCase();
    if (upper.startsWith('BEGIN:')) {
      const name = upper.slice(6).trim();
      stack.push(name);
      if (name === 'VEVENT') cur = {};
      continue;
    }
    if (upper.startsWith('END:')) {
      const name = upper.slice(4).trim();
      stack.pop();
      if (name === 'VEVENT') {
        if (cur) rawEvents.push(cur);
        cur = null;
      }
      continue;
    }
    if (!cur || stack[stack.length - 1] !== 'VEVENT') continue;
    const colon = line.indexOf(':');
    if (colon < 0) continue;
    const head = line.slice(0, colon);
    const value = line.slice(colon + 1);
    const segs = head.split(';');
    const name = segs[0].toUpperCase().trim();
    const params = {};
    for (const s of segs.slice(1)) {
      const eq = s.indexOf('=');
      if (eq > 0) params[s.slice(0, eq).toUpperCase()] = s.slice(eq + 1).replace(/^"(.*)"$/, '$1');
    }
    if (name === 'EXDATE') (cur.__exdates ||= []).push({ params, value });
    else if (!(name in cur)) cur[name] = { params, value };
  }

  const events = rawEvents.filter((e) => e.DTSTART).map(finalizeEvent).filter(Boolean);
  // Overridden occurrences: exclude them from the master's expansion.
  const overridden = new Map();
  for (const ev of events) {
    if (!ev.recurrenceId) continue;
    if (!overridden.has(ev.uid)) overridden.set(ev.uid, []);
    overridden.get(ev.uid).push(ev.recurrenceId);
  }
  for (const ev of events) {
    if (ev.rrule && !ev.recurrenceId && overridden.has(ev.uid)) ev.exdates = [...ev.exdates, ...overridden.get(ev.uid)];
  }
  return events.filter((ev) => !ev.cancelled);
}

/** Sync one calendar row: CalDAV rows go through the CalDAV client. */
export async function syncCalendar(cal) {
  if (cal.kind === 'caldav') {
    const m = await import('./caldav.js');
    return m.syncCaldavCalendar(cal);
  }
  return syncIcsCalendar(cal);
}

/** Fetch + parse + store events for one ICS-feed calendar row. Returns event count. */
async function syncIcsCalendar(cal) {
  const res = await fetchIcs(cal.url);
  if (!res.ok) throw new Error(`Calendar fetch failed: HTTP ${res.status}`);
  const text = await res.text();
  // A login or error page sent with "200 OK" would read as an empty calendar
  // and wipe the stored events: keep them and report it instead.
  if (!/^\s*BEGIN:VCALENDAR\s*$/im.test(text)) {
    throw new Error('The link did not return a calendar (maybe a login or error page). The events from the last sync are kept.');
  }
  const parsed = parseICS(text);
  // Expand recurring events into occurrences over a window around now (a month
  // back, a year forward) so they appear in the calendar views.
  const nowMs = Date.now();
  const events = expandEvents(parsed, nowMs - 31 * 86400000, nowMs + 365 * 86400000);
  const tx = db.transaction(() => {
    db.prepare('DELETE FROM events WHERE calendar_id = ?').run(cal.id);
    const ins = db.prepare(
      // The same event twice in one feed (same UID and start): the later one counts.
      `INSERT INTO events (uid, calendar_id, title, description, location, start, end, all_day) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(calendar_id, uid, start) DO UPDATE SET title = excluded.title, description = excluded.description,
         location = excluded.location, end = excluded.end, all_day = excluded.all_day`
    );
    for (const e of events) {
      ins.run(e.uid, cal.id, e.title, e.description, e.location, e.start, e.end, e.allDay ? 1 : 0);
    }
  });
  tx();
  try {
    const { storeFeedReminders } = await import('./reminders.js');
    storeFeedReminders(cal, text); // to-dos in the feed: shown, read-only
  } catch (e) {
    console.error(`[calendar] reminders of "${cal.name}": ${e.message}`);
  }
  const now = new Date().toISOString();
  const count = db.prepare('SELECT COUNT(*) AS n FROM events WHERE calendar_id = ?').get(cal.id).n;
  db.prepare('UPDATE calendars SET event_count = ?, last_synced_at = ?, last_error = NULL WHERE id = ?').run(count, now, cal.id);
  bumpCalendarVersion();
  setSetting('calendar_synced_at', now);
  setSetting('calendar_count', String(db.prepare('SELECT COUNT(*) AS n FROM events').get().n));
  delSetting('calendar_last_error');
  return count;
}

/** Sync every enabled calendar (optionally only one kind); per-calendar errors are stored on the row. */
export async function syncAll(kind = null) {
  const cals = db
    .prepare(`SELECT * FROM calendars WHERE enabled = 1${kind ? ' AND kind = ?' : ''}`)
    .all(...(kind ? [kind] : []));

  if (!cals.length) return 0;
  const results = await Promise.allSettled(cals.map((c) => syncCalendar(c)));
  let total = 0;
  results.forEach((r, i) => {
    const cal = cals[i];
    if (r.status === 'fulfilled') {
      total += r.value;
      if (cal.kind !== 'caldav') console.log(`[calendar] synced ${r.value} events from "${cal.name}"`);
    } else {
      db.prepare('UPDATE calendars SET last_error = ? WHERE id = ?').run(r.reason?.message || String(r.reason), cal.id);
      setSetting('calendar_last_error', `"${cal.name}": ${r.reason?.message || r.reason}`);
      console.error(`[calendar] sync failed for "${cal.name}": ${r.reason?.message || r.reason}`);
    }
  });
  return total;
}

/**
 * Background polling. ICS feeds are full downloads, so they stay on a slow
 * interval (CAL_SYNC_MINUTES, default 5). CalDAV calendars sync incrementally
 * — usually one tiny request with nothing to do — so they run every
 * CALDAV_SYNC_SECONDS (default 30). Open clients additionally trigger a sync
 * every few seconds through /api/calendar/live.
 */
export function startPoller() {
  const minutes = Math.max(1, Number(process.env.CAL_SYNC_MINUTES || 5));
  const seconds = Math.max(5, Number(process.env.CALDAV_SYNC_SECONDS || 30));
  const every = (ms, fn) => {
    const t = setInterval(fn, ms);
    if (typeof t.unref === 'function') t.unref();
  };
  const run = (kind) => async () => {
    try {
      await syncAll(kind);
    } catch (e) {
      console.error(`[calendar] poller error: ${e.message}`);
    }
  };
  run(null)();
  // Once after the reminders update: look at the CalDAV account's lists again,
  // so reminder-only lists (Apple Reminders, Tasks) are picked up without a
  // manual "Re-discover". Retried on the next start if the server is away.
  if (process.env.DAYDECK_NO_REDISCOVER !== '1') {
    const t = setTimeout(async () => {
      try {
        if (!setting('caldav_url') || setting('caldav_reminders_discovered') === '1') return;
        const { discoverCalendars, syncCaldavCalendar } = await import('./caldav.js');
        const found = await discoverCalendars(false);
        setSetting('caldav_reminders_discovered', '1');
        const lists = found.filter((c) => c.todos_only && c.enabled);
        await Promise.allSettled(lists.map((c) => syncCaldavCalendar(c)));
        if (lists.length) console.log(`[calendar] found ${lists.length} reminders list(s)`);
      } catch (e) {
        console.error(`[calendar] reminders discovery: ${e.message}`);
      }
    }, 3000);
    if (typeof t.unref === 'function') t.unref();
  }
  every(minutes * 60000, run('ics'));
  every(seconds * 1000, async () => {
    try {
      const { ensureCaldavFresh } = await import('./caldav.js');
      await ensureCaldavFresh(seconds * 1000 - 1000);
    } catch (e) {
      console.error(`[calendar] caldav poller error: ${e.message}`);
    }
  });
}
