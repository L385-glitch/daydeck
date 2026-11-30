// Quick add (components/QuickAdd.svelte): a date written at the end of a task
// title becomes its due date. "Call the dentist tomorrow" → due tomorrow,
// title "Call the dentist". Recognised at the end of the text, optionally
// after "on", "by", "due" or "until":
//   today · tonight · tomorrow / tmrw · day after tomorrow
//   mon … sun, monday … sunday (the next one, never today) · next week (Monday)
//   in 3 days · in 2 weeks
//   12.1. · 12.01. · 12.1.2027 · 2027-01-12
//   heute · morgen · übermorgen
import { isoDate, addDays } from './util.js';

const WEEKDAYS = { sun: 0, mon: 1, tue: 2, tues: 2, wed: 3, thu: 4, thur: 4, thurs: 4, fri: 5, sat: 6 };
const FULL = { sunday: 0, monday: 1, tuesday: 2, wednesday: 3, thursday: 4, friday: 5, saturday: 6 };

function nextWeekday(now, wd) {
  const diff = (wd - now.getDay() + 7) % 7 || 7;
  return addDays(now, diff);
}

function validDate(y, m, d) {
  const dt = new Date(y, m - 1, d);
  return dt.getFullYear() === y && dt.getMonth() === m - 1 && dt.getDate() === d ? dt : null;
}

/** One date phrase (already lower-cased, trimmed) → Date, or null. */
function phraseToDate(p, now) {
  if (p === 'today' || p === 'tonight' || p === 'heute') return now;
  if (p === 'tomorrow' || p === 'tmrw' || p === 'tmr' || p === 'morgen') return addDays(now, 1);
  if (p === 'day after tomorrow' || p === 'übermorgen') return addDays(now, 2);
  if (p === 'next week') return nextWeekday(now, 1);
  if (p in FULL) return nextWeekday(now, FULL[p]);
  if (p in WEEKDAYS) return nextWeekday(now, WEEKDAYS[p]);
  let m = p.match(/^in (\d{1,3}) (day|days|week|weeks)$/);
  if (m) return addDays(now, Number(m[1]) * (m[2].startsWith('week') ? 7 : 1));
  m = p.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (m) return validDate(+m[1], +m[2], +m[3]);
  // Day.month. (this year, or next year if that day has passed) or day.month.year
  m = p.match(/^(\d{1,2})\.(\d{1,2})\.(\d{2}|\d{4})?$/);
  if (m) {
    const d = +m[1];
    const mo = +m[2];
    if (m[3]) return validDate(m[3].length === 2 ? 2000 + +m[3] : +m[3], mo, d);
    const thisYear = validDate(now.getFullYear(), mo, d);
    if (!thisYear) return null;
    return isoDate(thisYear) < isoDate(now) ? validDate(now.getFullYear() + 1, mo, d) : thisYear;
  }
  return null;
}

/**
 * "Hand in report fri" → { title: 'Hand in report', due: '2026-12-04' }.
 * No date found → { title: text, due: null }. The title is never emptied:
 * "Tomorrow" alone stays a title without a date.
 */
export function parseQuickTask(text, now = new Date()) {
  const raw = String(text || '').trim();
  const words = raw.split(/\s+/);
  // Longest phrase first ("day after tomorrow" before "tomorrow").
  for (let n = Math.min(3, words.length - 1); n >= 1; n--) {
    const phrase = words.slice(-n).join(' ').toLowerCase().replace(/[,;]$/, '');
    const date = phraseToDate(phrase, now);
    if (!date) continue;
    let rest = words.slice(0, -n);
    if (rest.length > 1 && /^(on|by|due|until|am|bis)$/i.test(rest[rest.length - 1])) rest = rest.slice(0, -1);
    const title = rest.join(' ').replace(/[,;\s-]+$/, '');
    if (!title) break;
    return { title, due: isoDate(date) };
  }
  return { title: raw, due: null };
}
