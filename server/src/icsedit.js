// Lossless editing of iCalendar objects stored on a CalDAV server.
//
// Instead of rebuilding a VEVENT from Daydeck's handful of fields (which drops
// alarms, attendees, categories, VTIMEZONEs, …), the stored object is parsed
// into a tree, only the properties Daydeck owns are replaced, and everything
// else is written back untouched.
import crypto from 'node:crypto';
import { parseDateValue, tzParts } from './ics.js';

// ---------- tree ------------------------------------------------------------------

/** Parse iCalendar text into { name, items } where items are lines or child components. */
export function parseTree(text) {
  const lines = String(text)
    .replace(/\r\n?/g, '\n')
    .replace(/\n[ \t]/g, '')
    .split('\n')
    .filter((l) => l.trim() !== '');
  const root = { name: '#root', items: [] };
  const stack = [root];
  for (const line of lines) {
    const up = line.toUpperCase();
    if (up.startsWith('BEGIN:')) {
      const comp = { name: up.slice(6).trim(), items: [] };
      stack[stack.length - 1].items.push(comp);
      stack.push(comp);
    } else if (up.startsWith('END:') && stack.length > 1) {
      stack.pop();
    } else {
      stack[stack.length - 1].items.push(line);
    }
  }
  const cal = root.items.find((c) => typeof c === 'object' && c.name === 'VCALENDAR');
  if (!cal) throw new Error('Stored calendar object is not a VCALENDAR');
  return cal;
}

function foldLine(line) {
  // RFC 5545: max 75 octets per line, continuation lines start with one space.
  if (Buffer.byteLength(line, 'utf8') <= 75) return [line];
  const out = [];
  let cur = '';
  let len = 0;
  for (const ch of line) {
    const w = Buffer.byteLength(ch, 'utf8');
    if (len + w > (out.length ? 74 : 75)) {
      out.push(cur);
      cur = ' ' + ch;
      len = 1 + w;
    } else {
      cur += ch;
      len += w;
    }
  }
  out.push(cur);
  return out;
}

function serializeComp(comp, out) {
  out.push(`BEGIN:${comp.name}`);
  for (const it of comp.items) {
    if (typeof it === 'string') out.push(...foldLine(it));
    else serializeComp(it, out);
  }
  out.push(`END:${comp.name}`);
}

export function serializeTree(cal) {
  const out = [];
  serializeComp(cal, out);
  return out.join('\r\n') + '\r\n';
}

// ---------- properties ----------------------------------------------------------

export function propName(line) {
  const m = String(line).match(/^([^:;]+)/);
  return m ? m[1].toUpperCase().trim() : '';
}

function parseLine(line) {
  const colon = line.indexOf(':');
  const head = colon < 0 ? line : line.slice(0, colon);
  const value = colon < 0 ? '' : line.slice(colon + 1);
  const segs = head.split(';');
  const params = {};
  for (const s of segs.slice(1)) {
    const eq = s.indexOf('=');
    if (eq > 0) params[s.slice(0, eq).toUpperCase()] = s.slice(eq + 1).replace(/^"(.*)"$/, '$1');
  }
  return { name: segs[0].toUpperCase().trim(), params, value };
}

export function getProp(comp, name) {
  const line = comp.items.find((it) => typeof it === 'string' && propName(it) === name);
  return line ? parseLine(line) : null;
}

function getProps(comp, name) {
  return comp.items.filter((it) => typeof it === 'string' && propName(it) === name).map(parseLine);
}

/** Replace every `name` line of comp with `lines` (string or array; empty removes). */
export function setProp(comp, name, lines) {
  const list = lines == null ? [] : Array.isArray(lines) ? lines : [lines];
  let at = comp.items.findIndex((it) => typeof it === 'string' && propName(it) === name);
  comp.items = comp.items.filter((it) => !(typeof it === 'string' && propName(it) === name));
  if (at < 0 || at > comp.items.length) {
    // New property: before the first nested component (e.g. VALARM).
    at = comp.items.findIndex((it) => typeof it === 'object');
    if (at < 0) at = comp.items.length;
  }
  comp.items.splice(at, 0, ...list);
}

export function escapeText(v) {
  return String(v).replace(/\\/g, '\\\\').replace(/\r?\n/g, '\\n').replace(/;/g, '\\;').replace(/,/g, '\\,');
}

// ---------- dates -----------------------------------------------------------------

function validTz(tz) {
  if (!tz) return false;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

const pad = (n, w = 2) => String(n).padStart(w, '0');

function utcStamp(ms) {
  return new Date(ms).toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
}

/**
 * How an instant is written: { kind: 'date' } | { kind: 'tz', tzid } | { kind: 'utc' }.
 * Derived from an existing property so edits keep the event's own timezone.
 */
export function styleOf(prop) {
  if (!prop) return { kind: 'utc' };
  if (prop.params.VALUE === 'DATE' || /^\d{8}$/.test(prop.value.trim())) return { kind: 'date' };
  if (prop.params.TZID && validTz(prop.params.TZID)) return { kind: 'tz', tzid: prop.params.TZID };
  return { kind: 'utc' };
}

function formatValue(ms, style) {
  if (style.kind === 'date') {
    const d = new Date(ms);
    return `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}`;
  }
  if (style.kind === 'tz') {
    const p = tzParts(ms, style.tzid);
    return `${p.y}${pad(p.mo)}${pad(p.d)}T${pad(p.hh)}${pad(p.mi)}${pad(p.ss)}`;
  }
  return utcStamp(ms);
}

function paramsFor(style) {
  if (style.kind === 'date') return ';VALUE=DATE';
  if (style.kind === 'tz') return `;TZID=${style.tzid}`;
  return '';
}

export function dateLine(name, ms, style) {
  return `${name}${paramsFor(style)}:${formatValue(ms, style)}`;
}

/** Instant (ms) of a DATE/DATE-TIME property value. */
function propMs(prop, raw) {
  const p = parseDateValue(prop.params, raw ?? prop.value);
  return p ? Date.parse(p.start) : NaN;
}

// ---------- event fields ----------------------------------------------------------

/**
 * Apply Daydeck's editable fields to a VEVENT. `ev` = { title, description,
 * location, allDay, startMs, endMs } where for all-day events endMs is the
 * start of the last day (inclusive) and is written as an exclusive DTEND.
 * `timedStyle` controls how timed values are written (keeps the TZID).
 */
function applyFields(vevent, ev, timedStyle) {
  const style = ev.allDay ? { kind: 'date' } : timedStyle.kind === 'date' ? { kind: 'utc' } : timedStyle;
  setProp(vevent, 'DTSTART', dateLine('DTSTART', ev.startMs, style));
  setProp(vevent, 'DURATION', null);
  const endMs = ev.allDay ? ev.endMs + 86400000 : ev.endMs;
  setProp(vevent, 'DTEND', dateLine('DTEND', endMs, style));
  setProp(vevent, 'SUMMARY', `SUMMARY:${escapeText(ev.title)}`);
  setProp(vevent, 'DESCRIPTION', ev.description ? `DESCRIPTION:${escapeText(ev.description)}` : null);
  setProp(vevent, 'LOCATION', ev.location ? `LOCATION:${escapeText(ev.location)}` : null);
}

function touch(vevent) {
  const now = utcStamp(Date.now());
  setProp(vevent, 'DTSTAMP', `DTSTAMP:${now}`);
  setProp(vevent, 'LAST-MODIFIED', `LAST-MODIFIED:${now}`);
  const seq = getProp(vevent, 'SEQUENCE');
  setProp(vevent, 'SEQUENCE', `SEQUENCE:${(parseInt(seq?.value, 10) || 0) + 1}`);
}

function vevents(cal) {
  return cal.items.filter((it) => typeof it === 'object' && it.name === 'VEVENT');
}

function masterOf(cal) {
  return vevents(cal).find((v) => !getProp(v, 'RECURRENCE-ID')) || vevents(cal)[0];
}

function overrideFor(cal, recurrenceMs) {
  return vevents(cal).find((v) => {
    const rid = getProp(v, 'RECURRENCE-ID');
    return rid && propMs(rid) === recurrenceMs;
  });
}

function cleanCalendar(cal) {
  // RFC 4791 §4.1: stored calendar object resources must not carry METHOD.
  setProp(cal, 'METHOD', null);
}

// ---------- public operations -----------------------------------------------------

/** A new calendar object with one VEVENT. Returns { uid, ical }. */
export function newEventIcs(ev) {
  const uid = crypto.randomUUID();
  const cal = {
    name: 'VCALENDAR',
    items: ['VERSION:2.0', 'PRODID:-//Daydeck//Daydeck 1.0//EN', 'CALSCALE:GREGORIAN'],
  };
  const vevent = { name: 'VEVENT', items: [`UID:${uid}`] };
  applyFields(vevent, ev, { kind: 'utc' });
  const now = utcStamp(Date.now());
  setProp(vevent, 'DTSTAMP', `DTSTAMP:${now}`);
  setProp(vevent, 'CREATED', `CREATED:${now}`);
  setProp(vevent, 'LAST-MODIFIED', `LAST-MODIFIED:${now}`);
  setProp(vevent, 'SEQUENCE', 'SEQUENCE:0');
  cal.items.push(vevent);
  return { uid, ical: serializeTree(cal) };
}

/** Edit a non-recurring event (the object's only/first VEVENT). */
export function editSingle(ical, ev) {
  const cal = parseTree(ical);
  const vevent = masterOf(cal);
  if (!vevent) throw new Error('Stored object has no VEVENT');
  applyFields(vevent, ev, styleOf(getProp(vevent, 'DTSTART')));
  touch(vevent);
  cleanCalendar(cal);
  return serializeTree(cal);
}

/**
 * Edit one occurrence of a recurring series: update (or create) the
 * RECURRENCE-ID override for the occurrence originally starting at recurrenceMs.
 */
export function editOccurrence(ical, recurrenceMs, ev) {
  const cal = parseTree(ical);
  const master = masterOf(cal);
  if (!master) throw new Error('Stored object has no VEVENT');
  const masterStyle = styleOf(getProp(master, 'DTSTART'));
  let ov = overrideFor(cal, recurrenceMs);
  if (!ov) {
    // Clone the master minus its recurrence rules and timing.
    const skip = new Set(['RRULE', 'RDATE', 'EXDATE', 'EXRULE', 'DTSTART', 'DTEND', 'DURATION', 'RECURRENCE-ID']);
    ov = {
      name: 'VEVENT',
      items: master.items
        .filter((it) => typeof it === 'object' || !skip.has(propName(it)))
        .map((it) => (typeof it === 'object' ? structuredClone(it) : it)),
    };
    setProp(ov, 'RECURRENCE-ID', dateLine('RECURRENCE-ID', recurrenceMs, masterStyle));
    cal.items.push(ov);
  }
  applyFields(ov, ev, masterStyle);
  touch(ov);
  cleanCalendar(cal);
  return serializeTree(cal);
}

/** Shift every value of a DATE/DATE-TIME line by deltaMs, keeping its params. */
function shiftLine(line, deltaMs) {
  const p = parseLine(line);
  const style = styleOf(p);
  const vals = p.value.split(',').map((raw) => {
    const ms = propMs(p, raw.trim());
    return Number.isNaN(ms) ? raw : formatValue(ms + deltaMs, style);
  });
  return line.slice(0, line.indexOf(':') + 1) + vals.join(',');
}

/**
 * Edit the whole series. The occurrence the user edited (recurrenceMs) moves
 * to ev.startMs; the series start, its exceptions and overrides shift by the
 * same amount so they stay aligned. Duration comes from the edit.
 */
export function editSeries(ical, recurrenceMs, ev) {
  const cal = parseTree(ical);
  const master = masterOf(cal);
  if (!master) throw new Error('Stored object has no VEVENT');
  const dtstart = getProp(master, 'DTSTART');
  const style = styleOf(dtstart);
  const masterStart = propMs(dtstart);
  if (!!ev.allDay !== (style.kind === 'date')) {
    const e = new Error('A whole series cannot be switched between all-day and timed here — change this event only, or do it in your calendar app');
    e.status = 400;
    throw e;
  }
  const delta = ev.startMs - recurrenceMs;
  const duration = ev.endMs - ev.startMs;
  applyFields(master, { ...ev, startMs: masterStart + delta, endMs: masterStart + delta + duration }, style);
  if (delta !== 0) {
    master.items = master.items.map((it) =>
      typeof it === 'string' && (propName(it) === 'EXDATE' || propName(it) === 'RDATE') ? shiftLine(it, delta) : it
    );
    for (const v of vevents(cal)) {
      const rid = v.items.findIndex((it) => typeof it === 'string' && propName(it) === 'RECURRENCE-ID');
      if (rid >= 0) v.items[rid] = shiftLine(v.items[rid], delta);
    }
  }
  touch(master);
  cleanCalendar(cal);
  return serializeTree(cal);
}

/** Remove one occurrence: EXDATE on the master and drop its override, if any. */
export function deleteOccurrence(ical, recurrenceMs) {
  const cal = parseTree(ical);
  const master = masterOf(cal);
  if (!master) throw new Error('Stored object has no VEVENT');
  const style = styleOf(getProp(master, 'DTSTART'));
  const existing = getProps(master, 'EXDATE').some((p) =>
    p.value.split(',').some((raw) => propMs(p, raw.trim()) === recurrenceMs)
  );
  if (!existing) {
    const at = master.items.findIndex((it) => typeof it === 'object');
    const line = dateLine('EXDATE', recurrenceMs, style);
    if (at < 0) master.items.push(line);
    else master.items.splice(at, 0, line);
  }
  const ov = overrideFor(cal, recurrenceMs);
  if (ov) cal.items = cal.items.filter((it) => it !== ov);
  touch(master);
  cleanCalendar(cal);
  return serializeTree(cal);
}
