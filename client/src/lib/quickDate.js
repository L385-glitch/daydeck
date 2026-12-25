// Dates, times and repeats written in a task, in English or German (always
// both): "Call the dentist tomorrow" → due tomorrow, title "Call the dentist".
// Used by Quick add, the Tasks page and the Tasks widget; the label next to the
// field (components/WhenLabel.svelte) shows what was understood, with a way back.
//
// Understood at the end of the text, in any order, also after "on", "by", "am", "bis", …:
//   today · tonight · tomorrow · day after tomorrow · monday … (the next one, never today)
//   next week (Monday) · next month (the 1st) · end of month · this weekend · in 3 days · in two weeks
//   6. jan · 6 Jan · Jan 6th · 6th of January 2028 · 6.1. · 6. 1. 2027 · 2027-01-06
//   heute (Abend) · morgen · übermorgen · nächsten Montag · am Fr · Ende Monat · am Wochenende
//   in 3 Tagen · in zwei Wochen · am 1. Februar
//   14:00 · at 9:30 · 3pm · um 9 Uhr · noon / mittags (alone: today, or tomorrow once it has passed)
// A repeat makes it a routine (see `routine` below):
//   daily · every weekday · every monday · every Mon and Thu · every month · every 2 weeks (on Monday) · every other day
//   3 times a week · 3x a month · once a month
//   täglich · werktags · jeden Montag · montags · jeden Mo und Do · monatlich · alle 3 Tage · jede zweite Woche · 3x pro Woche · einmal im Monat
// At the start, only what can hardly be anything else: "Am 6. Januar Zahnarzt anrufen".
import { isoDate, addDays } from './util.js';

const MONTHS = {
  jan: 1, january: 1, januar: 1, jänner: 1, feb: 2, february: 2, februar: 2, mar: 3, march: 3, mär: 3, mrz: 3, märz: 3, maerz: 3,
  apr: 4, april: 4, may: 5, mai: 5, jun: 6, june: 6, juni: 6, jul: 7, july: 7, juli: 7, aug: 8, august: 8, sep: 9, sept: 9, september: 9,
  oct: 10, october: 10, okt: 10, oktober: 10, nov: 11, november: 11, dec: 12, december: 12, dez: 12, dezember: 12,
};
const WEEKDAYS = {
  sun: 0, sunday: 0, sonntag: 0, mon: 1, monday: 1, montag: 1, tue: 2, tues: 2, tuesday: 2, dienstag: 2, wed: 3, wednesday: 3, mittwoch: 3,
  thu: 4, thur: 4, thurs: 4, thursday: 4, donnerstag: 4, fri: 5, friday: 5, freitag: 5, sat: 6, saturday: 6, samstag: 6, sonnabend: 6,
};
// Only after "am" or "bis": "do", "so" and "mi" are ordinary words too.
const SHORT_DE = { so: 0, mo: 1, di: 2, mi: 3, do: 4, fr: 5, sa: 6 };
const NUMBERS = { a: 1, an: 1, one: 1, ein: 1, eine: 1, einem: 1, einer: 1, two: 2, zwei: 2, three: 3, drei: 3, four: 4, vier: 4, five: 5, fünf: 5, six: 6, sechs: 6 };
const PREP = /^(on|by|due|until|till|am|bis|den|zum|ab|vom|at|um|@)$/;

const clean = (w) => w.toLowerCase().replace(/[,;]$/, '');
const nextWeekday = (now, wd) => addDays(now, (wd - now.getDay() + 7) % 7 || 7);
function validDate(y, m, d) {
  const dt = new Date(y, m - 1, d);
  return dt.getFullYear() === y && dt.getMonth() === m - 1 && dt.getDate() === d ? dt : null;
}
/** Without a year: this year, or the next one if the day has passed. */
function dayInYear(now, m, d, y) {
  if (y) return validDate(y.length === 2 ? 2000 + Number(y) : Number(y), m, d);
  const x = validDate(now.getFullYear(), m, d);
  return x && isoDate(x) >= isoDate(now) ? x : validDate(now.getFullYear() + 1, m, d);
}
/** The same day n months later (31 Jan + 1 month → 28 Feb). */
function addMonths(now, n) {
  const last = new Date(now.getFullYear(), now.getMonth() + n + 1, 0).getDate();
  return new Date(now.getFullYear(), now.getMonth() + n, Math.min(now.getDate(), last));
}

/** Exactly these words are a date → Date, else null. */
function wordsToDate(words, now) {
  let w = words.map(clean);
  const prep = PREP.test(w[0]);
  while (w.length > 1 && PREP.test(w[0])) w = w.slice(1);
  const p = w.join(' ');
  if (/^(today|tonight|this evening|heute|heute abend)$/.test(p)) return now;
  if (/^(tomorrow|tmrw|tmr|tomorrow (morning|evening)|morgen|morgen (früh|abend))$/.test(p)) return addDays(now, 1);
  if (/^((the )?day after tomorrow|übermorgen)$/.test(p)) return addDays(now, 2);
  if (/^(next week|nächste woche|kommende woche)$/.test(p)) return nextWeekday(now, 1);
  if (/^(the week after next|übernächste woche)$/.test(p)) return addDays(nextWeekday(now, 1), 7);
  if (/^(next month|nächsten monat|nächster monat)$/.test(p)) return new Date(now.getFullYear(), now.getMonth() + 1, 1);
  if (/^(end of (the )?month|ende (des )?monats?|monatsende)$/.test(p)) return new Date(now.getFullYear(), now.getMonth() + 1, 0);
  if (/^(end of (the )?year|ende (des )?jahr(es)?|jahresende)$/.test(p)) return new Date(now.getFullYear(), 11, 31);
  // Alone, "weekend" is a word of the title ("Plan the weekend").
  if (/^(this weekend|dieses wochenende|nächstes wochenende|next weekend)$/.test(p) || (prep && /^((the )?weekend|wochenende)$/.test(p))) {
    return now.getDay() === 6 ? now : nextWeekday(now, 6);
  }
  let m = p.match(/^(?:(?:next|this|nächsten|nächster|kommenden|diesen) )?([a-zäöü]+)\.?$/);
  if (m && Object.hasOwn(WEEKDAYS, m[1])) return nextWeekday(now, WEEKDAYS[m[1]]);
  if (m && prep && w.length === 1 && Object.hasOwn(SHORT_DE, m[1])) return nextWeekday(now, SHORT_DE[m[1]]);
  m = p.match(/^in (\d{1,3}|[a-zäöü]+) (days?|weeks?|months?|years?|tage?n?|wochen?|monate?n?|jahre?n?)$/);
  if (m) {
    const n = /^\d/.test(m[1]) ? Number(m[1]) : Object.hasOwn(NUMBERS, m[1]) ? NUMBERS[m[1]] : 0;
    if (!n) return null;
    if (/^[dt]/.test(m[2])) return addDays(now, n);
    if (/^w/.test(m[2])) return addDays(now, 7 * n);
    return addMonths(now, /^m/.test(m[2]) ? n : 12 * n);
  }
  m = p.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (m) return validDate(+m[1], +m[2], +m[3]);
  // Day.month. — without the last dot only after "am", "by", … ("Read chapter 6.1" is a title).
  m = p.match(/^(\d{1,2})\.\s?(\d{1,2})(\.?)\s?(\d{4}|\d{2})?$/);
  if (m && (m[3] || prep) && !(m[4] && !m[3])) return dayInYear(now, +m[2], +m[1], m[4]);
  m = p.match(/^(\d{1,2})(?:\.|st|nd|rd|th)?(?: of)?\s?([a-zäöü]+)\.?(?: (\d{4}))?$/);
  if (m && Object.hasOwn(MONTHS, m[2])) return dayInYear(now, MONTHS[m[2]], +m[1], m[3]);
  m = p.match(/^([a-zäöü]+)\.? (\d{1,2})(?:\.|st|nd|rd|th)?(?:,? (\d{4}))?$/);
  if (m && Object.hasOwn(MONTHS, m[1])) return dayInYear(now, MONTHS[m[1]], +m[2], m[3]);
  return null;
}

const weekday = (x) => (Object.hasOwn(WEEKDAYS, x) ? WEEKDAYS[x] : null);
/** "monday and thursday", "Mo, Do" → [1, 4], else null. */
function weekdayList(text) {
  const days = text.split(/ and | und |, | \+ | & | /).map((x) => weekday(x) ?? weekday(x.replace(/s$/, '')) ?? (Object.hasOwn(SHORT_DE, x) ? SHORT_DE[x] : null));
  return days.length && days.every((d) => d !== null) ? [...new Set(days)] : null;
}
const TIMES = { once: 1, einmal: 1, twice: 2, zweimal: 2, dreimal: 3, viermal: 4, fünfmal: 5 };
const EACH = { other: 2, second: 2, third: 3, zweiten: 2, zweite: 2, zweites: 2, dritten: 3, dritte: 3, drittes: 3 };

/** Exactly these words are a repeat → { repeat, rule, date? }, else null. rule: how the server stores it. */
function wordsToRepeat(words, now) {
  // "Mon, Thu": the comma separates.
  const p = words.map((w) => w.toLowerCase()).join(' ').replace(/[,;]$/, '');
  if (/^(daily|every day|täglich|jeden tag)$/.test(p)) return { repeat: 'daily', rule: { frequency: 'daily' } };
  if (/^(every weekday|on weekdays|werktags|jeden werktag|an werktagen|unter der woche)$/.test(p)) return { repeat: 'weekdays', rule: { frequency: 'weekdays' } };
  if (/^(every weekend|on weekends|jedes wochenende|an wochenenden)$/.test(p)) return { repeat: 'weekend', rule: { frequency: 'weekend' } };
  if (/^(weekly|every week|wöchentlich|jede woche)$/.test(p)) return { repeat: 'weekly', rule: { frequency: 'weekly' } };
  if (/^(monthly|every month|monatlich|jeden monat)$/.test(p)) return { repeat: 'monthly', rule: { frequency: 'monthly' } };
  let m = p.match(/^(?:every|jeden|jede) (.+)$/) || p.match(/^((?:mon|diens|donners|frei|sams)tags|mittwochs|sonntags)$/);
  const days = m && weekdayList(m[1]);
  if (days) {
    const next = days.map((d) => nextWeekday(now, d)).sort((a, b) => a - b)[0];
    return { repeat: 'weekly', rule: { frequency: 'weekly', days }, date: next };
  }
  m = p.match(/^(?:every|alle|jede|jeden) ([a-zäöü]+|\d{1,2}) (days?|weeks?|months?|tage?n?|wochen?|monate?n?)(?: (?:on|am) (.+))?$/);
  if (m) {
    const n = /^\d/.test(m[1]) ? Number(m[1]) : (EACH[m[1]] ?? NUMBERS[m[1]]);
    const unit = /^[dt]/.test(m[2]) ? 'day' : /^w/.test(m[2]) ? 'week' : 'month';
    const on = m[3] ? weekdayList(m[3]) : null;
    if (n && (!m[3] || (on && unit === 'week'))) return { repeat: 'every', rule: { frequency: 'every', every_n: n, every_unit: unit, ...(on ? { days: on } : {}) } };
  }
  m = p.match(/^(?:(\d{1,2}) ?(?:x|×|times|mal)|(once|twice|einmal|zweimal|dreimal|viermal|fünfmal)|([a-zäöü]+) (?:times|mal)) (?:a|per|pro|im|in der|die) (week|month|woche|monat)$/);
  if (m) {
    const n = m[1] ? Number(m[1]) : m[2] ? TIMES[m[2]] : NUMBERS[m[3]];
    if (n) return { repeat: 'custom', rule: { frequency: 'custom', repeat_count: n, repeat_period: /^w/.test(m[4]) ? 'week' : 'month' } };
  }
  return null;
}

/** A time at the end of the words → { time: 'HH:MM', words: how many } or null. `loose`: a bare "at 9" too. */
function timeAtEnd(words, loose) {
  const at = (n) => (/^(at|um|@)$/i.test(words[words.length - n - 1] || '') ? n + 1 : n);
  const make = (h, min, n) => (h < 24 && min < 60 ? { time: `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}`, words: n } : null);
  const half = (h, x) => (h >= 1 && h <= 12 ? (h % 12) + (x === 'pm' ? 12 : 0) : 99);
  const w = clean(words.at(-1) || '');
  const before = (words.at(-2) || '').toLowerCase();
  let m = w.match(/^(\d{1,2})[:h](\d{2})$/);
  if (m) return make(+m[1], +m[2], at(1));
  m = w.match(/^(\d{1,2})(?:[:.](\d{2}))?(am|pm)$/);
  if (m) return make(half(+m[1], m[3]), +(m[2] || 0), at(1));
  m = before.match(/^(\d{1,2})(?:[:.](\d{2}))?$/);
  if (m && (w === 'am' || w === 'pm')) return make(half(+m[1], w), +(m[2] || 0), at(2));
  if (m && w === 'uhr') return make(+m[1], +(m[2] || 0), at(2));
  if (/^(noon|mittags)$/.test(w)) return make(12, 0, at(1));
  m = w.match(/^(\d{1,2})$/);
  return loose && m && at(1) === 2 ? make(+m[1], 0, 2) : null;
}

/** The longest run of words at the end that `read` understands → { value, words } or null. */
function longestAtEnd(read, words, now) {
  for (let n = Math.min(6, words.length); n >= 1; n--) {
    const value = read(words.slice(-n), now);
    if (value) return { value, words: n };
  }
  return null;
}

/**
 * "Pay rent on 1 Feb 9:00" → { title: 'Pay rent', due: '2027-02-01T09:00', repeat: null, routine: null }.
 * Nothing understood → { title: text, due: null, … }. The title is never
 * emptied: "Tomorrow 14:00" alone stays a title. With a repeat, `routine` is
 * what POST /api/routines takes: { name, frequency, … }. Routines have no time,
 * so one that was written stays in the name ("Training 18:00").
 */
export function parseQuickTask(text, now = new Date()) {
  const raw = String(text || '').trim();
  const none = { title: raw, due: null, repeat: null, routine: null };
  let words = raw.split(/\s+/);
  let date = null;
  let time = null;
  let repeat = null;
  let rule = null;
  let first = null; // the date that was written, for a repeat

  // Date, time and repeat, in whatever order they stand at the end.
  for (let found = true; found && words.length; ) {
    found = false;
    if (!time) {
      let t = timeAtEnd(words, !!date);
      if (!t) {
        // "tomorrow at 9" is a time; "look at 9" isn't, so the bare hour needs a date before it.
        const loose = timeAtEnd(words, true);
        if (loose && longestAtEnd(wordsToDate, words.slice(0, -loose.words), now)) t = loose;
      }
      if (t) {
        time = t.time;
        words = words.slice(0, -t.words);
        found = true;
        continue;
      }
    }
    const r = !repeat && longestAtEnd(wordsToRepeat, words, now);
    if (r) {
      repeat = r.value.repeat;
      rule = r.value.rule;
      first = date;
      date ||= r.value.date || null;
      words = words.slice(0, -r.words);
      found = true;
      continue;
    }
    const d = !date && longestAtEnd(wordsToDate, words, now);
    if (d) {
      date = d.value;
      if (repeat) first = date;
      words = words.slice(0, -d.words);
      found = true;
    }
  }
  // At the start: with a number or a word like "am" ("Am 6. Januar …", "6 Jan …").
  for (let n = Math.min(5, words.length - 1); !date && n >= 2; n--) {
    const head = words.slice(0, n);
    if (!/\d/.test(head.join('')) && !PREP.test(clean(head[0]))) continue;
    date = wordsToDate(head, now);
    if (date) words = words.slice(n);
  }
  if (!date && !time && !repeat) return none;
  while (words.length > 1 && /^(on|by|due|until|till|am|bis|den|at|um)$/i.test(words.at(-1))) words = words.slice(0, -1);
  const title = words.join(' ').replace(/[,;\s-]+$/, '');
  if (!title) return none;

  if (!date) {
    const [h, m] = (time || '24:00').split(':').map(Number);
    date = h * 60 + m <= now.getHours() * 60 + now.getMinutes() ? addDays(now, 1) : now;
  }
  let routine = null;
  if (repeat) {
    const from = first || new Date(now.getFullYear(), now.getMonth(), now.getDate());
    routine = { name: time ? `${title} ${time}` : title, ...rule };
    const unit = rule.frequency === 'every' ? rule.every_unit : rule.frequency;
    if (/^week(ly)?$/.test(unit) && !rule.days) routine.days = [from.getDay()];
    if (/^month(ly)?$/.test(unit)) routine.month_day = from.getDate();
    if (rule.frequency === 'every') routine.start_on = isoDate(from);
  }
  return { title, due: `${isoDate(date)}${time ? `T${time}` : ''}`, repeat, routine };
}
