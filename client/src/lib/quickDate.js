// Quick add (components/QuickAdd.svelte): a date written at the end of a task
// title becomes its due date. "Call the dentist tomorrow" → due tomorrow,
// title "Call the dentist". Recognised at the end of the text, optionally
// after "on", "by", "due" or "until":
//   today · tonight · tomorrow / tmrw · day after tomorrow
//   mon … sun, monday … sunday (the next one, never today) · next week (Monday)
//   in 3 days · in 2 weeks
//   12.1. · 12.01. · 12.1.2027 · 2027-01-12
//   heute · morgen · übermorgen · montag … sonntag · am fr · nächste Woche · in 3 Tagen
// A time can follow, or stand alone (then it's today, or tomorrow once it has
// passed): "tomorrow 14:00" · "fri at 9:30" · "morgen 14 Uhr" · "3pm"
import { isoDate, addDays } from './util.js';

const WEEKDAYS = { sun: 0, mon: 1, tue: 2, tues: 2, wed: 3, thu: 4, thur: 4, thurs: 4, fri: 5, sat: 6 };
const FULL = {
  sunday: 0, monday: 1, tuesday: 2, wednesday: 3, thursday: 4, friday: 5, saturday: 6,
  sonntag: 0, montag: 1, dienstag: 2, mittwoch: 3, donnerstag: 4, freitag: 5, samstag: 6,
};
// Only after "am" or "bis": "do", "so" and "mi" are ordinary words too.
const SHORT_DE = { so: 0, mo: 1, di: 2, mi: 3, do: 4, fr: 5, sa: 6 };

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
  if (p === 'next week' || p === 'nächste woche') return nextWeekday(now, 1);
  if (p in FULL) return nextWeekday(now, FULL[p]);
  if (p in WEEKDAYS) return nextWeekday(now, WEEKDAYS[p]);
  let m = p.match(/^(?:am|bis) (so|mo|di|mi|do|fr|sa)\.?$/);
  if (m) return nextWeekday(now, SHORT_DE[m[1]]);
  m = p.match(/^in (\d{1,3}) (day|days|week|weeks|tag|tagen|woche|wochen)$/);
  if (m) return addDays(now, Number(m[1]) * (/^w/.test(m[2]) ? 7 : 1));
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

/** A time at the end of the words → { time: 'HH:MM', words: how many } or null. `loose`: a bare "at 9" too. */
function timeAtEnd(words, loose) {
  const at = (n) => (/^(at|um|@)$/i.test(words[words.length - n - 1] || '') ? n + 1 : n);
  const make = (h, min, n) => (h < 24 && min < 60 ? { time: `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}`, words: n } : null);
  const w = (words.at(-1) || '').toLowerCase().replace(/[,;]$/, '');
  const before = (words.at(-2) || '').toLowerCase();
  let m = w.match(/^(\d{1,2})[:h](\d{2})$/);
  if (m) return make(+m[1], +m[2], at(1));
  const pm = (h, half) => (h >= 1 && h <= 12 ? (h % 12) + (half === 'pm' ? 12 : 0) : 99);
  m = w.match(/^(\d{1,2})(?:[:.](\d{2}))?(am|pm)$/);
  if (m) return make(pm(+m[1], m[3]), +(m[2] || 0), at(1));
  m = before.match(/^(\d{1,2})(?:[:.](\d{2}))?$/);
  if (m && (w === 'am' || w === 'pm')) return make(pm(+m[1], w), +(m[2] || 0), at(2));
  if (m && w === 'uhr') return make(+m[1], +(m[2] || 0), at(2));
  m = w.match(/^(\d{1,2})$/);
  if (loose && m && at(1) === 2) return make(+m[1], 0, 2);
  return null;
}

/** A date phrase at the end of the words → { date, words } or null. */
function dateAtEnd(words, now) {
  // Longest phrase first ("day after tomorrow" before "tomorrow").
  for (let n = Math.min(3, words.length); n >= 1; n--) {
    const date = phraseToDate(words.slice(-n).join(' ').toLowerCase().replace(/[,;]$/, ''), now);
    if (date) return { date, words: n };
  }
  return null;
}

/**
 * "Hand in report fri" → { title: 'Hand in report', due: '2026-12-04' };
 * with a time: due '2026-12-04T14:00'. No date found → { title: text, due: null }.
 * The title is never emptied: "Tomorrow" alone stays a title without a date.
 */
export function parseQuickTask(text, now = new Date()) {
  const raw = String(text || '').trim();
  const words = raw.split(/\s+/);
  const none = { title: raw, due: null };
  // "tomorrow at 9" is a time; "look at 9" isn't, so the bare hour needs a date before it.
  let t = timeAtEnd(words, false);
  if (!t) {
    const loose = timeAtEnd(words, true);
    if (loose && dateAtEnd(words.slice(0, -loose.words), now)) t = loose;
  }
  let rest = t ? words.slice(0, -t.words) : words;
  const d = dateAtEnd(rest, now);
  if (!t && !d) return none;
  let date = now;
  if (d) {
    rest = rest.slice(0, -d.words);
    date = d.date;
  } else {
    const [h, m] = t.time.split(':').map(Number);
    if (h * 60 + m <= now.getHours() * 60 + now.getMinutes()) date = addDays(now, 1);
  }
  if (rest.length > 1 && /^(next|nächsten|kommenden)$/i.test(rest.at(-1))) rest = rest.slice(0, -1);
  if (rest.length > 1 && /^(on|by|due|until|am|bis)$/i.test(rest.at(-1))) rest = rest.slice(0, -1);
  const title = rest.join(' ').replace(/[,;\s-]+$/, '');
  if (!title) return none;
  return { title, due: `${isoDate(date)}${t ? `T${t.time}` : ''}` };
}
