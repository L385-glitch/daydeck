import crypto from 'node:crypto';
import { db, setSetting, delSetting } from './db.js';

const FETCH_TIMEOUT_MS = 30000;

function fetchIcs(url) {
  return fetch(url, {
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    headers: { 'User-Agent': 'Daydeck/1.0 (personal iCal sync)' },
  });
}

/** Offset in minutes of an IANA timezone at a given instant. */
function tzOffsetMinutes(timeZone, date) {
  try {
    const dtf = new Intl.DateTimeFormat('en-US', {
      timeZone,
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
function parseDateValue(params, raw) {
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

  return { uid, title, description, location, allDay: start.allDay, start: start.start, end };
}

/** Parse an ICS document, return a flat array of events. */
export function parseICS(text) {
  const unfolded = text.replace(/\r\n/g, '\n').replace(/\n[ \t]/g, '');
  const lines = unfolded.split('\n');
  const rawEvents = [];
  let cur = null;

  for (const line of lines) {
    const upper = line.toUpperCase();
    if (upper.startsWith('BEGIN:VEVENT')) { cur = {}; continue; }
    if (upper.startsWith('END:VEVENT')) {
      if (cur) rawEvents.push(cur);
      cur = null;
      continue;
    }
    if (!cur) continue;
    const colon = line.indexOf(':');
    if (colon < 0) continue;
    const head = line.slice(0, colon);
    const value = line.slice(colon + 1);
    const segs = head.split(';');
    const name = segs[0].toUpperCase().trim();
    const params = {};
    for (const s of segs.slice(1)) {
      const eq = s.indexOf('=');
      if (eq > 0) params[s.slice(0, eq).toUpperCase()] = s.slice(eq + 1);
    }
    cur[name] = { params, value };
  }

  return rawEvents.filter((e) => e.DTSTART).map(finalizeEvent).filter(Boolean);
}

/** Fetch + parse + store events for one calendar row. Returns event count. */
export async function syncCalendar(cal) {
  const res = await fetchIcs(cal.url);
  if (!res.ok) throw new Error(`Calendar fetch failed: HTTP ${res.status}`);
  const events = parseICS(await res.text());
  const tx = db.transaction(() => {
    db.prepare('DELETE FROM events WHERE calendar_id = ?').run(cal.id);
    const ins = db.prepare(
      'INSERT INTO events (uid, calendar_id, title, description, location, start, end, all_day) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
    );
    for (const e of events) {
      ins.run(e.uid, cal.id, e.title, e.description, e.location, e.start, e.end, e.allDay ? 1 : 0);
    }
  });
  tx();
  const now = new Date().toISOString();
  db.prepare('UPDATE calendars SET event_count = ?, last_synced_at = ?, last_error = NULL WHERE id = ?').run(
    events.length,
    now,
    cal.id,
  );
  setSetting('calendar_synced_at', now);
  setSetting('calendar_count', String(db.prepare('SELECT COUNT(*) AS n FROM events').get().n));
  delSetting('calendar_last_error');
  return events.length;
}

/** Sync every enabled calendar; per-calendar errors are stored on the row. */
export async function syncAll() {
  const cals = db.prepare('SELECT * FROM calendars WHERE enabled = 1').all();
  if (!cals.length) return 0;
  const results = await Promise.allSettled(cals.map((c) => syncCalendar(c)));
  let total = 0;
  results.forEach((r, i) => {
    const cal = cals[i];
    if (r.status === 'fulfilled') {
      total += r.value;
      console.log(`[calendar] synced ${r.value} events from "${cal.name}"`);
    } else {
      db.prepare('UPDATE calendars SET last_error = ? WHERE id = ?').run(r.reason?.message || String(r.reason), cal.id);
      setSetting('calendar_last_error', `"${cal.name}": ${r.reason?.message || r.reason}`);
      console.error(`[calendar] sync failed for "${cal.name}": ${r.reason?.message || r.reason}`);
    }
  });
  return total;
}

export function startPoller() {
  const minutes = Math.max(1, Number(process.env.CAL_SYNC_MINUTES || 5));
  const tick = async () => {
    try {
      await syncAll();
    } catch (e) {
      console.error(`[calendar] poller error: ${e.message}`);
    }
  };
  tick();
  const t = setInterval(tick, minutes * 60000);
  if (typeof t.unref === 'function') t.unref();
}
