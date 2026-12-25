// When a routine is due. Its rule (columns of `routines`):
//   frequency  daily · weekdays · weekend · weekly · monthly · every · custom
//   weekly     days: JSON [0–6], 0 = Sunday. Rows from before v1.32 have only `weekday`.
//   monthly    month_day 1–31 (31 = the last day in shorter months)
//   every      every_n × every_unit (day | week | month), counted from start_on;
//              weeks use `days`, months `month_day`
//   custom     repeat_count times per repeat_period (week | month), on any day
// Dates are YYYY-MM-DD in the user's day. A day that passes is just missed:
// nothing about a routine is ever overdue.
const pad = (n) => String(n).padStart(2, '0');
export const isoOf = (d) => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
const noon = (iso) => new Date(`${iso}T12:00:00Z`);
export const addDays = (iso, n) => isoOf(new Date(noon(iso).getTime() + n * 86400000));
const dayNo = (iso) => Math.round(noon(iso).getTime() / 86400000);
const isDay = (v) => /^\d{4}-\d{2}-\d{2}$/.test(String(v || ''));
/** Monday of the week the day is in. */
export const mondayOf = (iso) => addDays(iso, -((noon(iso).getUTCDay() + 6) % 7));

export const FREQS = new Set(['daily', 'weekdays', 'weekend', 'weekly', 'monthly', 'every', 'custom']);
const UNITS = new Set(['day', 'week', 'month']);

/** The weekdays of a rule. A weekly routine without any is due on Sundays (older versions lost the 0 when editing). */
export function daysOf(r) {
  try {
    const list = JSON.parse(r.days || 'null');
    if (Array.isArray(list) && list.length) return list;
  } catch {
    /* not from us */
  }
  return [Number(r.weekday) || 0];
}
const startOf = (r) => (isDay(r.start_on) ? r.start_on : String(r.created_at || '2024-01-01').slice(0, 10));
const isMonthDay = (d, wanted) => {
  const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  return d.getUTCDate() === Math.min(Number(wanted) || 1, last);
};

/** Is the routine due on this day? "x times a week" is possible every day. */
export function appliesOn(r, iso) {
  const d = noon(iso);
  const wd = d.getUTCDay();
  const n = Math.max(1, Number(r.every_n) || 1);
  switch (r.frequency) {
    case 'weekdays': return wd >= 1 && wd <= 5;
    case 'weekend': return wd === 0 || wd === 6;
    case 'weekly': return daysOf(r).includes(wd);
    case 'monthly': return isMonthDay(d, r.month_day);
    case 'every': {
      const from = startOf(r);
      if (iso < from) return false;
      if (r.every_unit === 'week') return daysOf(r).includes(wd) && (dayNo(mondayOf(iso)) - dayNo(mondayOf(from))) / 7 % n === 0;
      if (r.every_unit === 'month') {
        const f = noon(from);
        return isMonthDay(d, r.month_day) && ((d.getUTCFullYear() - f.getUTCFullYear()) * 12 + d.getUTCMonth() - f.getUTCMonth()) % n === 0;
      }
      return (dayNo(iso) - dayNo(from)) % n === 0;
    }
    default: return true; // daily; custom is counted per period
  }
}

/** The first due day from `iso` on; null for "x times a week" and when there's none within about three years. */
export function nextDue(r, iso) {
  if (r.frequency === 'custom') return null;
  for (let i = 0; i < 1100; i++) if (appliesOn(r, addDays(iso, i))) return addDays(iso, i);
  return null;
}

/** First day of the week (Monday) or month a "x times" routine is counted in. */
export const periodStart = (r, iso) => (r.repeat_period === 'month' ? `${iso.slice(0, 8)}01` : mondayOf(iso));

const int = (v, min, max, fallback) => {
  const n = Math.round(Number(v));
  return Number.isFinite(n) && v !== null && v !== '' ? Math.min(max, Math.max(min, n)) : fallback;
};

/**
 * The rule columns for what a client sent ({ frequency, … }), cleaned; what
 * doesn't belong to the frequency is null. `today` fills in what's missing.
 */
export function cleanRule(body, today) {
  const frequency = FREQS.has(body?.frequency) ? body.frequency : 'daily';
  const every = frequency === 'every';
  const unit = every ? (UNITS.has(body.every_unit) ? body.every_unit : 'week') : null;
  const withDays = frequency === 'weekly' || unit === 'week';
  const withMonthDay = frequency === 'monthly' || unit === 'month';
  const start = every ? (isDay(body.start_on) ? body.start_on : today) : null;
  let days = null;
  if (withDays) {
    const sent = Array.isArray(body.days) ? body.days : typeof body.days === 'string' ? daysOf(body) : [body.weekday];
    days = [...new Set(sent.filter((v) => v !== null && v !== undefined && v !== '').map(Number).filter((n) => Number.isInteger(n) && n >= 0 && n <= 6))];
    if (!days.length) days = [noon(start || today).getUTCDay()];
    days.sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7)); // Monday first
  }
  const period = frequency === 'custom' ? (body.repeat_period === 'month' ? 'month' : 'week') : null;
  return {
    frequency,
    weekday: days ? days[0] : null, // what versions before v1.32 read
    days: days ? JSON.stringify(days) : null,
    month_day: withMonthDay ? int(body.month_day, 1, 31, Number((start || today).slice(8, 10))) : null,
    every_n: every ? int(body.every_n, 1, 99, 2) : null,
    every_unit: unit,
    start_on: start,
    repeat_count: period ? int(body.repeat_count, 1, period === 'month' ? 28 : 7, 1) : null,
    repeat_period: period,
  };
}
export const RULE_FIELDS = ['frequency', 'weekday', 'days', 'month_day', 'every_n', 'every_unit', 'start_on', 'repeat_count', 'repeat_period'];
