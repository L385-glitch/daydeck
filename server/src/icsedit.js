// Lossless editing of iCalendar objects stored on a CalDAV server.
//
// Instead of rebuilding a VEVENT from Daydeck's handful of fields (which drops
// alarms, attendees, categories, VTIMEZONEs, …), the stored object is parsed
// into a tree, only the properties Daydeck owns are replaced, and everything
// else is written back untouched.
import crypto from 'node:crypto';
import { parseDateValue, splitProp } from './ics.js';
import { resolveTz, fallbackTz, tzParts, tzOffsetMinutes, tzInstant } from './tz.js';
import { shiftRRule } from './recurrence.js';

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

export function getProp(comp, name) {
  const line = comp.items.find((it) => typeof it === 'string' && propName(it) === name);
  return line ? splitProp(line) : null;
}

function getProps(comp, name) {
  return comp.items.filter((it) => typeof it === 'string' && propName(it) === name).map(splitProp);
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

const unescapeText = (v) => String(v).replace(/\\([,;\\])/g, '$1');

// ---------- dates -----------------------------------------------------------------

export function validTz(tz) {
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
 * How an instant is written: { kind: 'date' } | { kind: 'tz', tzid } | { kind: 'utc' }
 * | { kind: 'floating', tzid } (no zone given: tzid is the user's, it isn't written).
 * Derived from an existing property so edits keep the event's own timezone.
 */
export function styleOf(prop) {
  if (!prop) return { kind: 'utc' };
  if (prop.params.VALUE === 'DATE' || /^\d{8}$/.test(prop.value.trim())) return { kind: 'date' };
  // Keeps the event's own TZID, Windows names included (computed via tz.js's IANA match).
  if (prop.params.TZID && validTz(resolveTz(prop.params.TZID))) return { kind: 'tz', tzid: prop.params.TZID };
  if (!prop.params.TZID && !/Z$/.test(prop.value.trim())) return { kind: 'floating', tzid: fallbackTz() };
  return { kind: 'utc' };
}

function formatValue(ms, style) {
  if (style.kind === 'date') {
    const d = new Date(ms);
    return `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}`;
  }
  if (style.kind === 'tz' || style.kind === 'floating') {
    const p = tzParts(ms, style.tzid);
    return `${p.y}${pad(p.mo)}${pad(p.d)}T${pad(p.hh)}${pad(p.mi)}${pad(p.ss)}`;
  }
  return utcStamp(ms);
}

function paramsFor(style) {
  if (style.kind === 'date') return ';VALUE=DATE';
  if (style.kind === 'tz') return `;TZID=${/[:;,]/.test(style.tzid) ? `"${style.tzid}"` : style.tzid}`;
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
  if (ev.color !== undefined) setProp(vevent, 'COLOR', ev.color ? `COLOR:${ev.color}` : null);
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

// ---------- repeat rules -----------------------------------------------------------

const FREQS = ['DAILY', 'WEEKLY', 'MONTHLY', 'YEARLY'];
const WD = ['MO', 'TU', 'WE', 'TH', 'FR', 'SA', 'SU'];

/**
 * Validate a repeat rule from the client: undefined = leave as is, null = no
 * repeat, else { freq, interval, byday, count, until } (until = YYYY-MM-DD).
 */
export function normalizeRepeat(r) {
  if (r === undefined) return undefined;
  if (r === null || r === 'none' || r === false) return null;
  const freq = String(r.freq || '').toUpperCase();
  if (!FREQS.includes(freq)) throw Object.assign(new Error('Unknown repeat frequency'), { status: 400 });
  const interval = Math.min(99, Math.max(1, parseInt(r.interval, 10) || 1));
  const byday = Array.isArray(r.byday) ? r.byday.map((d) => String(d).toUpperCase()).filter((d) => WD.includes(d)) : [];
  const count = r.count ? Math.min(999, Math.max(1, parseInt(r.count, 10) || 0)) : null;
  const until = !count && /^\d{4}-\d{2}-\d{2}$/.test(String(r.until || '')) ? String(r.until) : null;
  return { freq, interval, byday: freq === 'WEEKLY' ? byday : [], count, until };
}

function rruleLine(rule, style) {
  let v = `FREQ=${rule.freq}`;
  if (rule.interval > 1) v += `;INTERVAL=${rule.interval}`;
  if (rule.byday.length) v += `;BYDAY=${rule.byday.join(',')}`;
  if (rule.count) v += `;COUNT=${rule.count}`;
  else if (rule.until) {
    const [y, m, d] = rule.until.split('-').map(Number);
    // UNTIL is a DATE for all-day series, otherwise the end of that day as UTC.
    if (style.kind === 'date') v += `;UNTIL=${rule.until.replace(/-/g, '')}`;
    else if (style.kind === 'floating') v += `;UNTIL=${rule.until.replace(/-/g, '')}T235959`;
    else {
      const ms = style.kind === 'tz' ? tzInstant(y, m, d, 23, 59, 59, style.tzid) : Date.UTC(y, m - 1, d, 23, 59, 59);
      v += `;UNTIL=${utcStamp(ms)}`;
    }
  }
  return `RRULE:${v}`;
}

// ---------- VTIMEZONE ---------------------------------------------------------------

const fmtOffset = (min) => `${min < 0 ? '-' : '+'}${pad(Math.floor(Math.abs(min) / 60))}${pad(Math.abs(min) % 60)}`;

function nthWeekdayOfMonth(year, month, jsDow, n) {
  if (n > 0) {
    const first = new Date(Date.UTC(year, month - 1, 1)).getUTCDay();
    return 1 + ((jsDow - first + 7) % 7) + (n - 1) * 7;
  }
  const dim = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const last = new Date(Date.UTC(year, month - 1, dim)).getUTCDay();
  return dim - ((last - jsDow + 7) % 7);
}

/**
 * A VTIMEZONE for an IANA zone, derived from the platform's tz database: the
 * year's DST transitions become yearly rules (e.g. last Sunday of March).
 * RFC 5545 requires one for every TZID an object uses.
 */
export function vtimezone(tzid, year = new Date().getUTCFullYear()) {
  const off = (ms) => tzOffsetMinutes(tzid, new Date(ms));
  const start = Date.UTC(year, 0, 1);
  const transitions = [];
  let prev = off(start);
  for (let day = 1; day <= 366; day++) {
    const t = start + day * 864e5;
    const cur = off(t);
    if (cur === prev) continue;
    let lo = t - 864e5;
    let hi = t;
    while (hi - lo > 60000) {
      const mid = Math.floor((lo + hi) / 2 / 60000) * 60000;
      if (off(mid) === prev) lo = mid;
      else hi = mid;
    }
    transitions.push({ at: hi, from: prev, to: cur });
    prev = cur;
  }
  const comp = (name, from, to, dtstart, rrule) => ({
    name,
    items: [`DTSTART:${dtstart}`, `TZOFFSETFROM:${fmtOffset(from)}`, `TZOFFSETTO:${fmtOffset(to)}`, ...(rrule ? [rrule] : [])],
  });
  const tz = { name: 'VTIMEZONE', items: [`TZID:${escapeText(tzid)}`] };
  if (!transitions.length) {
    tz.items.push(comp('STANDARD', prev, prev, '19700101T000000'));
    return tz;
  }
  for (const tr of transitions) {
    const local = new Date(tr.at + tr.from * 60000); // wall clock before the change
    const m = local.getUTCMonth() + 1;
    const d = local.getUTCDate();
    const dow = local.getUTCDay();
    const dim = new Date(Date.UTC(year, m, 0)).getUTCDate();
    const n = d + 7 > dim ? -1 : Math.ceil(d / 7);
    const d1970 = nthWeekdayOfMonth(1970, m, dow, n);
    const time = `${pad(local.getUTCHours())}${pad(local.getUTCMinutes())}00`;
    tz.items.push(
      comp(tr.to > tr.from ? 'DAYLIGHT' : 'STANDARD', tr.from, tr.to, `1970${pad(m)}${pad(d1970)}T${time}`, `RRULE:FREQ=YEARLY;BYMONTH=${m};BYDAY=${n}${WD[(dow + 6) % 7]}`)
    );
  }
  return tz;
}

function ensureVtimezone(cal, style) {
  if (style.kind !== 'tz') return;
  const has = cal.items.some((c) => typeof c === 'object' && c.name === 'VTIMEZONE' && unescapeText(getProp(c, 'TZID')?.value ?? '') === style.tzid);
  if (has) return;
  const at = cal.items.findIndex((c) => typeof c === 'object');
  cal.items.splice(at < 0 ? cal.items.length : at, 0, vtimezone(style.tzid));
}

/** Style for timed values of a new or newly repeating event: the user's zone when known. */
function userStyle(ev) {
  return !ev.allDay && validTz(ev.tz) ? { kind: 'tz', tzid: ev.tz } : ev.allDay ? { kind: 'date' } : { kind: 'utc' };
}

function applyCategories(vevent, categories) {
  if (!categories?.length) return;
  setProp(vevent, 'CATEGORIES', `CATEGORIES:${categories.map((c) => escapeText(c)).join(',')}`);
}

// ---------- public operations -----------------------------------------------------

/** A new calendar object with one VEVENT. Returns { uid, ical }. */
export function newEventIcs(ev) {
  const uid = ev.uid || crypto.randomUUID();
  const cal = {
    name: 'VCALENDAR',
    items: ['VERSION:2.0', 'PRODID:-//Daydeck//Daydeck 1.0//EN', 'CALSCALE:GREGORIAN'],
  };
  const vevent = { name: 'VEVENT', items: [`UID:${uid}`] };
  const style = userStyle(ev);
  applyFields(vevent, ev, style);
  if (ev.repeat) setProp(vevent, 'RRULE', rruleLine(ev.repeat, style));
  applyCategories(vevent, ev.categories);
  const now = utcStamp(Date.now());
  setProp(vevent, 'DTSTAMP', `DTSTAMP:${now}`);
  setProp(vevent, 'CREATED', `CREATED:${now}`);
  setProp(vevent, 'LAST-MODIFIED', `LAST-MODIFIED:${now}`);
  setProp(vevent, 'SEQUENCE', 'SEQUENCE:0');
  ensureVtimezone(cal, style);
  cal.items.push(vevent);
  return { uid, ical: serializeTree(cal) };
}

/** Edit a non-recurring event (the object's only/first VEVENT). */
export function editSingle(ical, ev) {
  const cal = parseTree(ical);
  const vevent = masterOf(cal);
  if (!vevent) throw new Error('Stored object has no VEVENT');
  let style = styleOf(getProp(vevent, 'DTSTART'));
  // Becoming a series: write times in the user's zone so it follows DST.
  if (ev.repeat && !ev.allDay && style.kind !== 'tz' && validTz(ev.tz)) style = { kind: 'tz', tzid: ev.tz };
  applyFields(vevent, ev, style);
  if (ev.repeat) {
    const effective = ev.allDay ? { kind: 'date' } : style.kind === 'date' ? { kind: 'utc' } : style;
    setProp(vevent, 'RRULE', rruleLine(ev.repeat, effective));
    ensureVtimezone(cal, effective);
  }
  applyCategories(vevent, ev.categories);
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

const DAY = 86400000;

/** Replace every value of a DATE/DATE-TIME line with move(instant), keeping its params. */
function moveLine(line, move) {
  const p = splitProp(line);
  const style = styleOf(p);
  const vals = p.value.split(',').map((raw) => {
    const ms = propMs(p, raw.trim());
    return Number.isNaN(ms) ? raw : formatValue(move(ms), style);
  });
  return `${p.head}:${vals.join(',')}`;
}

/**
 * Edit the whole series. The occurrence the user edited (recurrenceMs) moves
 * to ev.startMs; the series start, its weekdays / day of the month (RRULE), its
 * exceptions and overrides move by the same local days and time, so they stay
 * aligned, also across a DST change. Duration comes from the edit.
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
  if (ev.repeat === null) {
    // No longer repeating: a single event at the edited occurrence's time.
    for (const name of ['RRULE', 'RDATE', 'EXDATE', 'EXRULE']) setProp(master, name, null);
    cal.items = cal.items.filter((it) => !(typeof it === 'object' && it.name === 'VEVENT' && it !== master));
    applyFields(master, ev, style);
    touch(master);
    cleanCalendar(cal);
    return serializeTree(cal);
  }
  // Local time as ms "as if UTC", and back.
  const zone = style.tzid || 'UTC';
  const wall = (ms) => {
    const p = tzParts(ms, zone);
    return Date.UTC(p.y, p.mo - 1, p.d, p.hh, p.mi, p.ss);
  };
  const [from, to] = [wall(recurrenceMs), wall(ev.startMs)];
  const move = (ms) => {
    if (from === to) return ms;
    const d = new Date(wall(ms) + to - from);
    return tzInstant(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate(), d.getUTCHours(), d.getUTCMinutes(), d.getUTCSeconds(), zone);
  };
  const newStart = move(masterStart);
  if (ev.repeat) setProp(master, 'RRULE', rruleLine(ev.repeat, style));
  else if (from !== to) {
    const rrule = getProp(master, 'RRULE');
    const dayShift = Math.floor(to / DAY) - Math.floor(from / DAY);
    if (rrule) setProp(master, 'RRULE', `${rrule.head}:${shiftRRule(rrule.value, wall(masterStart), wall(newStart), dayShift, zone)}`);
  }
  applyFields(master, { ...ev, startMs: newStart, endMs: newStart + ev.endMs - ev.startMs }, style);
  if (from !== to) {
    const dated = (it) => typeof it === 'string' && ['EXDATE', 'RDATE'].includes(propName(it)) && splitProp(it).params.VALUE !== 'PERIOD';
    master.items = master.items.map((it) => (dated(it) ? moveLine(it, move) : it));
    for (const v of vevents(cal)) {
      const rid = v.items.findIndex((it) => typeof it === 'string' && propName(it) === 'RECURRENCE-ID');
      if (rid >= 0) v.items[rid] = moveLine(v.items[rid], move);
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
