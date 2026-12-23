// Repeating events: which days a rule (RRULE, RFC 5545) falls on.
//
// Days are worked out as plain calendar days in the event's own time zone and
// only turned into instants inside the wanted window, so an event keeps its
// local time across DST changes and old daily events stay cheap.
//
// Supported: DAILY / WEEKLY / MONTHLY / YEARLY with INTERVAL, COUNT, UNTIL,
// WKST, BYMONTH, BYMONTHDAY (also negative), BYYEARDAY, BYDAY (also "2TH",
// "-1FR"), BYSETPOS, plus RDATE and EXDATE. A rule outside that (HOURLY,
// BYWEEKNO) shows the first event only instead of guessing.
import { tzParts, tzInstant } from './tz.js';

const DAY = 86400000;
export const WEEKDAYS = ['MO', 'TU', 'WE', 'TH', 'FR', 'SA', 'SU'];
const FREQS = ['DAILY', 'WEEKLY', 'MONTHLY', 'YEARLY'];

// Calendar days as whole numbers (days since 1970-01-01).
const dayNum = (y, mo, d) => Math.floor(Date.UTC(y, mo - 1, d) / DAY);
const weekday = (n) => (((n + 3) % 7) + 7) % 7; // 0 = Monday
const daysInMonth = (y, mo) => new Date(Date.UTC(y, mo, 0)).getUTCDate();
const ymd = (n) => {
  const d = new Date(n * DAY);
  return { y: d.getUTCFullYear(), mo: d.getUTCMonth() + 1, d: d.getUTCDate() };
};

export function parseRRule(value) {
  const rule = { freq: null, interval: 1, byday: [], bymonthday: [], byyearday: [], bymonth: [], bysetpos: [], wkst: 0, count: null, until: null, unsupported: false };
  const ints = (v) => v.split(',').map((s) => parseInt(s, 10)).filter((n) => !isNaN(n));
  for (const part of String(value).split(';')) {
    const eq = part.indexOf('=');
    if (eq < 0) continue;
    const key = part.slice(0, eq).toUpperCase().trim();
    const val = part.slice(eq + 1).trim();
    if (key === 'FREQ') rule.freq = val.toUpperCase();
    else if (key === 'INTERVAL') rule.interval = Math.max(1, parseInt(val, 10) || 1);
    else if (key === 'BYDAY') {
      for (const s of val.split(',')) {
        const m = s.trim().toUpperCase().match(/^([+-]?\d+)?(MO|TU|WE|TH|FR|SA|SU)$/);
        if (m) rule.byday.push({ n: m[1] ? parseInt(m[1], 10) : 0, dow: WEEKDAYS.indexOf(m[2]) });
      }
    } else if (key === 'BYMONTHDAY') rule.bymonthday = ints(val);
    else if (key === 'BYYEARDAY') rule.byyearday = ints(val);
    else if (key === 'BYMONTH') rule.bymonth = ints(val);
    else if (key === 'BYSETPOS') rule.bysetpos = ints(val);
    else if (key === 'BYWEEKNO') rule.unsupported = true;
    else if (key === 'WKST') rule.wkst = Math.max(0, WEEKDAYS.indexOf(val.toUpperCase()));
    else if (key === 'COUNT') rule.count = parseInt(val, 10) || null;
    else if (key === 'UNTIL') rule.until = val;
  }
  if (rule.freq && !FREQS.includes(rule.freq)) rule.unsupported = true;
  return rule;
}

/** UNTIL as an instant (ms). A plain date means the end of that day where the event is. */
function untilInstant(value, tz) {
  const m = String(value).trim().match(/^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})(Z?))?$/);
  if (!m) return null;
  const [y, mo, d] = [+m[1], +m[2], +m[3]];
  if (m[4] === undefined) return tzInstant(y, mo, d, 23, 59, 59, tz) + 999;
  return m[7] ? Date.UTC(y, mo - 1, d, +m[4], +m[5], +m[6]) : tzInstant(y, mo, d, +m[4], +m[5], +m[6], tz);
}

/** Days from `first` to `last` that match BYDAY ("2TH" = the 2nd Thursday in that range). */
function weekdaysIn(first, last, byday) {
  const out = [];
  for (const { n, dow } of byday) {
    const from = first + ((dow - weekday(first) + 7) % 7);
    const to = last - ((weekday(last) - dow + 7) % 7);
    if (!n) for (let x = from; x <= to; x += 7) out.push(x);
    else {
      const x = n > 0 ? from + (n - 1) * 7 : to + (n + 1) * 7;
      if (x >= first && x <= last) out.push(x);
    }
  }
  return out;
}

/** The rule's days in one month. A day the month doesn't have (the 31st) is left out. */
function monthDays(y, mo, rule, startDay) {
  const len = daysInMonth(y, mo);
  const first = dayNum(y, mo, 1);
  const last = first + len - 1;
  if (!rule.bymonthday.length) {
    if (rule.byday.length) return weekdaysIn(first, last, rule.byday);
    return startDay <= len ? [first + startDay - 1] : [];
  }
  const days = rule.bymonthday.map((n) => (n > 0 ? n : len + 1 + n)).filter((d) => d >= 1 && d <= len).map((d) => first + d - 1);
  if (!rule.byday.length) return days;
  const wanted = new Set(weekdaysIn(first, last, rule.byday));
  return days.filter((x) => wanted.has(x));
}

function yearDays(y, rule, sp) {
  const first = dayNum(y, 1, 1);
  const last = dayNum(y, 12, 31);
  if (rule.byyearday.length) {
    const len = last - first + 1;
    return rule.byyearday
      .map((n) => (n > 0 ? first + n - 1 : last + 1 + n))
      .filter((x) => x >= first && x < first + len && passes(x, rule));
  }
  if (rule.bymonth.length || rule.bymonthday.length) {
    if (rule.bymonth.length) return rule.bymonth.flatMap((mo) => monthDays(y, mo, rule, sp.d));
    // Without BYMONTH, "2MO" counts within the year.
    const days = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].flatMap((mo) => monthDays(y, mo, { ...rule, byday: [] }, sp.d));
    if (!rule.byday.length) return days;
    const wanted = new Set(weekdaysIn(first, last, rule.byday));
    return days.filter((x) => wanted.has(x));
  }
  if (rule.byday.length) return weekdaysIn(first, last, rule.byday);
  return monthDays(y, sp.mo, rule, sp.d);
}

/** BYMONTH / BYMONTHDAY / BYDAY as filters on a single day. */
function passes(x, rule) {
  const { y, mo, d } = ymd(x);
  if (rule.bymonth.length && !rule.bymonth.includes(mo)) return false;
  if (rule.bymonthday.length && !rule.bymonthday.some((n) => (n > 0 ? n : daysInMonth(y, mo) + 1 + n) === d)) return false;
  return !rule.byday.length || rule.byday.some((b) => b.dow === weekday(x));
}

/**
 * The rule's periods (day, week, month, year): `at(k)` → { first, days } of the
 * k-th one from the start, `near(day)` → which k contains a day.
 */
function periods(rule, sp) {
  const start = dayNum(sp.y, sp.mo, sp.d);
  const step = rule.interval;
  if (rule.freq === 'DAILY') {
    return { near: (x) => Math.floor((x - start) / step), at: (k) => ({ first: start + k * step, days: passes(start + k * step, rule) ? [start + k * step] : [] }) };
  }
  if (rule.freq === 'WEEKLY') {
    const week0 = start - ((weekday(start) - rule.wkst + 7) % 7);
    const dows = rule.byday.length ? rule.byday.map((b) => b.dow) : [weekday(start)];
    return {
      near: (x) => Math.floor((x - week0) / (7 * step)),
      at: (k) => {
        const first = week0 + k * 7 * step;
        const days = dows.map((dow) => first + ((dow - rule.wkst + 7) % 7));
        return { first, days: rule.bymonth.length ? days.filter((x) => rule.bymonth.includes(ymd(x).mo)) : days };
      },
    };
  }
  if (rule.freq === 'MONTHLY') {
    const month0 = sp.y * 12 + sp.mo - 1;
    return {
      near: (x) => Math.floor((ymd(x).y * 12 + ymd(x).mo - 1 - month0) / step),
      at: (k) => {
        const y = Math.floor((month0 + k * step) / 12);
        const mo = ((month0 + k * step) % 12) + 1;
        return { first: dayNum(y, mo, 1), days: rule.bymonth.length && !rule.bymonth.includes(mo) ? [] : monthDays(y, mo, rule, sp.d) };
      },
    };
  }
  return {
    near: (x) => Math.floor((ymd(x).y - sp.y) / step),
    at: (k) => ({ first: dayNum(sp.y + k * step, 1, 1), days: yearDays(sp.y + k * step, rule, sp) }),
  };
}

/** Start instants (ms) of the rule inside [fromMs, toMs]. */
function ruleStarts(rule, startMs, tz, fromMs, toMs) {
  if (rule.unsupported) return startMs >= fromMs && startMs <= toMs ? [startMs] : [];
  const sp = tzParts(startMs, tz);
  const startDay = dayNum(sp.y, sp.mo, sp.d);
  const until = rule.until ? untilInstant(rule.until, tz) : null;
  // Two days of margin: time zones shift a day by up to 14 hours.
  const fromDay = Math.floor(fromMs / DAY) - 2;
  const toDay = Math.floor(toMs / DAY) + 2;
  const p = periods(rule, sp);
  const out = [];
  let total = 0;
  // Counting needs every occurrence from the start, otherwise jump to the window.
  for (let k = rule.count ? 0 : Math.max(0, p.near(fromDay)); ; k++) {
    const { first, days } = p.at(k);
    if (first > toDay) return out;
    let set = [...new Set(days)].sort((a, b) => a - b);
    if (rule.bysetpos.length) set = set.filter((_, i) => rule.bysetpos.includes(i + 1) || rule.bysetpos.includes(i - set.length));
    for (const day of set) {
      if (day < startDay) continue;
      if (rule.count && ++total > rule.count) return out;
      if (day < fromDay) continue;
      const { y, mo, d } = ymd(day);
      const ms = day === startDay ? startMs : tzInstant(y, mo, d, sp.hh, sp.mi, sp.ss, tz);
      if (until != null && ms > until) return out;
      if (ms >= fromMs && ms <= toMs) out.push(ms);
    }
  }
}

/** Whether a parsed event stands for several (a rule and/or extra dates). */
export const isSeries = (ev) => !!(ev.rrule?.freq || ev.rdates?.length);

/** Expand one repeating event into occurrence events within [fromMs, toMs]. */
export function expandRecurrence(base, fromMs, toMs) {
  const startMs = Date.parse(base.start);
  const durationMs = Date.parse(base.end) - startMs;
  const starts = new Set(base.rrule?.freq ? ruleStarts(base.rrule, startMs, base.tz || 'UTC', fromMs, toMs) : [startMs]);
  for (const s of base.rdates || []) starts.add(Date.parse(s));
  // COUNT counts occurrences before EXDATE takes some out (RFC 5545 §3.8.5.3).
  for (const s of base.exdates || []) starts.delete(Date.parse(s));
  return [...starts]
    .filter((ms) => ms >= fromMs && ms <= toMs)
    .sort((a, b) => a - b)
    .map((ms) => ({
      ...base,
      uid: `${base.uid}@${ms}`,
      recurrenceId: new Date(ms).toISOString(),
      start: new Date(ms).toISOString(),
      end: new Date(ms + durationMs).toISOString(),
    }));
}

const err400 = (message) => Object.assign(new Error(message), { status: 400 });

/**
 * The rule of a series that is moved as a whole: `from` → `to` are the first
 * event's old and new local time (ms, read as if UTC), `dayShift` the whole
 * days in between. Weekdays, day of the month and UNTIL move along; parts that
 * don't depend on the day stay as they are.
 */
export function shiftRRule(raw, from, to, dayShift, tz) {
  const parts = String(raw).split(';').filter(Boolean).map((p) => [p.slice(0, p.indexOf('=')).toUpperCase().trim(), p.slice(p.indexOf('=') + 1).trim()]);
  const get = (k) => parts.find(([key]) => key === k)?.[1];
  const set = (k, v) => {
    const at = parts.find(([key]) => key === k);
    if (at) at[1] = v;
    else parts.push([k, v]);
  };
  const turn = (code) => WEEKDAYS[(((WEEKDAYS.indexOf(code) + dayShift) % 7) + 7) % 7];
  if (dayShift) {
    const cannot = () =>
      err400('This event repeats by a rule like “2nd Thursday of the month”, so the whole series can’t be moved to another day here — change this event only, or do it in your calendar app');
    const freq = get('FREQ')?.toUpperCase();
    const byday = get('BYDAY')?.toUpperCase();
    if (get('BYSETPOS') || get('BYYEARDAY') || get('BYWEEKNO')) throw cannot();
    if (freq === 'DAILY' || freq === 'WEEKLY') {
      if (get('BYMONTHDAY') || /\d/.test(byday || '')) throw cannot();
      if (byday) {
        set('BYDAY', byday.split(',').map((d) => turn(d.trim())).join(','));
        // "Every 2 weeks on Mon and Wed": the week has to start later too, or
        // days that cross its border end up in the wrong week.
        if (byday.includes(',') && Number(get('INTERVAL') || 1) > 1) set('WKST', turn(get('WKST')?.toUpperCase() || 'MO'));
      }
    } else {
      const [a, b] = [new Date(from), new Date(to)];
      if (byday) throw cannot();
      if (get('BYMONTHDAY')) {
        if (Number(get('BYMONTHDAY')) !== a.getUTCDate()) throw cannot();
        set('BYMONTHDAY', b.getUTCDate());
      }
      if (freq === 'YEARLY' && get('BYMONTH')) {
        if (Number(get('BYMONTH')) !== a.getUTCMonth() + 1) throw cannot();
        set('BYMONTH', b.getUTCMonth() + 1);
      }
    }
  }
  const until = get('UNTIL');
  if (until && from !== to) {
    const p2 = (n, w = 2) => String(n).padStart(w, '0');
    const stamp = (p) => `${p2(p.y, 4)}${p2(p.mo)}${p2(p.d)}T${p2(p.hh)}${p2(p.mi)}${p2(p.ss)}`;
    if (/^\d{8}$/.test(until)) {
      const d = ymd(dayNum(+until.slice(0, 4), +until.slice(4, 6), +until.slice(6, 8)) + dayShift);
      set('UNTIL', stamp({ ...d, hh: 0, mi: 0, ss: 0 }).slice(0, 8));
    } else {
      const ms = untilInstant(until, tz);
      if (ms != null) {
        const u = tzParts(ms, tz);
        let wall = Date.UTC(u.y, u.mo - 1, u.d, u.hh, u.mi, u.ss);
        const time = (x) => ((x % DAY) + DAY) % DAY;
        // Often exactly the last event's start: a later time must not cut it off.
        const later = time(wall) >= time(from) && time(wall) < time(to) ? time(to) - time(from) : 0;
        wall += dayShift * DAY + later;
        const w = new Date(wall);
        const local = { y: w.getUTCFullYear(), mo: w.getUTCMonth() + 1, d: w.getUTCDate(), hh: w.getUTCHours(), mi: w.getUTCMinutes(), ss: w.getUTCSeconds() };
        set('UNTIL', /Z$/.test(until) ? `${stamp(tzParts(tzInstant(local.y, local.mo, local.d, local.hh, local.mi, local.ss, tz), 'UTC'))}Z` : stamp(local));
      }
    }
  }
  return parts.map(([k, v]) => `${k}=${v}`).join(';');
}
