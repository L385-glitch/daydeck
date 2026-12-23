import crypto from 'node:crypto';
import { db, setting, setSetting, delSetting, bumpCalendarVersion } from './db.js';
import { resolveTz, fallbackTz, tzInstant, tzOffsetMinutes, tzParts } from './tz.js';
import { parseRRule, expandRecurrence, isSeries } from './recurrence.js';

export { tzInstant, tzOffsetMinutes, tzParts };

const FETCH_TIMEOUT_MS = 30000;

function fetchIcs(url) {
  return fetch(url, {
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    headers: { 'User-Agent': 'Daydeck/1.0 (personal iCal sync)' },
  });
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
  // Without a zone ("floating") it means that time wherever the user is.
  return { allDay: false, start: new Date(tzInstant(y, mo, d, hh, mi, ss, params.TZID || fallbackTz())).toISOString() };
}

/** Length in ms of a DURATION value ("PT1H30M", "P2D", "P1W"), or null. */
export function parseDuration(value) {
  const m = String(value).trim().match(/^([+-])?P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/i);
  if (!m) return null;
  const [w, d, h, mi, s] = m.slice(2).map((x) => Number(x || 0));
  return (m[1] === '-' ? -1 : 1) * ((((w * 7 + d) * 24 + h) * 60 + mi) * 60 + s) * 1000;
}

/**
 * Split a property line into { name, params, value, head } (head = everything
 * before the value's colon). Quoted parameters may contain colons, semicolons
 * and commas: DTSTART;TZID="(UTC+01:00) Amsterdam, Berlin":20260108T090000
 */
export function splitProp(line) {
  const segs = [];
  let quoted = false;
  let from = 0;
  let colon = -1;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (c === '"') quoted = !quoted;
    else if (!quoted && (c === ';' || c === ':')) {
      segs.push(line.slice(from, i));
      from = i + 1;
      if (c === ':') {
        colon = i;
        break;
      }
    }
  }
  if (colon < 0) {
    // A stray quote (or no value at all): split at the first colon.
    colon = line.indexOf(':');
    segs.splice(0, segs.length, ...(colon < 0 ? line : line.slice(0, colon)).split(';'));
  }
  const params = {};
  for (const s of segs.slice(1)) {
    const eq = s.indexOf('=');
    if (eq > 0) params[s.slice(0, eq).toUpperCase().trim()] = s.slice(eq + 1).replace(/^"(.*)"$/, '$1');
  }
  return { name: segs[0].toUpperCase().trim(), params, value: colon < 0 ? '' : line.slice(colon + 1), head: colon < 0 ? line : line.slice(0, colon) };
}

function unescapeIcsValue(v) {
  return String(v)
    .replace(/\\n/gi, '\n')
    .replace(/\\([,;\\])/g, '$1')
    .replace(/\\"/g, '"');
}

/** Expand all recurring events; non-recurring events pass through unchanged. */
export function expandEvents(events, windowStartMs, windowEndMs) {
  const out = [];
  for (const ev of events) {
    if (isSeries(ev) && !ev.recurrenceId) out.push(...expandRecurrence(ev, windowStartMs, windowEndMs));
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
  const duration = !end && props.DURATION ? parseDuration(props.DURATION.value) : null;
  if (duration != null && duration >= 0) {
    // All-day: "P1D" is that one day, up to its last second (like DTEND above).
    end = new Date(Date.parse(start.start) + Math.max(duration - (start.allDay ? 1000 : 0), 0)).toISOString();
  }
  if (!end) end = start.allDay ? start.end : new Date(Date.parse(start.start) + 3600000).toISOString();

  // Recurrence: the event's timezone (for expanding at the same local time), the
  // RRULE if present, and any EXDATE exclusions.
  // Stored as an IANA name: Windows names from Outlook are translated (tz.js).
  const floating = !start.allDay && !props.DTSTART.params.TZID && !/Z$/.test(String(props.DTSTART.value).trim());
  const tz = props.DTSTART.params.TZID ? resolveTz(props.DTSTART.params.TZID) : floating ? fallbackTz() : 'UTC';
  const rrule = props.RRULE ? parseRRule(props.RRULE.value) : null;
  const dates = (list) =>
    (list || []).flatMap((x) =>
      String(x.value)
        .split(',')
        .map((raw) => parseDateValue(x.params, raw.trim().split('/')[0])?.start) // RDATE may be a period: start/end
        .filter(Boolean)
    );
  const exdates = dates(props.__exdates);
  const rdates = dates(props.__rdates);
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
  return { uid, title, description, location, allDay: start.allDay, start: start.start, end, tz, rrule, rruleRaw, color, exdates, rdates, recurrenceId, cancelled };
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
    if (!line.includes(':')) continue;
    const { name, params, value } = splitProp(line);
    if (name === 'EXDATE') (cur.__exdates ||= []).push({ params, value });
    else if (name === 'RDATE') (cur.__rdates ||= []).push({ params, value });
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
    if (isSeries(ev) && !ev.recurrenceId && overridden.has(ev.uid)) ev.exdates = [...ev.exdates, ...overridden.get(ev.uid)];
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
      const { retryStudySync } = await import('./studysync.js');
      await retryStudySync();
    } catch (e) {
      console.error(`[calendar] caldav poller error: ${e.message}`);
    }
  });
}
