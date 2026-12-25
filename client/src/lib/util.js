const pad = (n) => String(n).padStart(2, '0');

export function isoDate(d = new Date()) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export const todayIso = () => isoDate(new Date());

export function addDays(d, n) {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
}

/** Local-timezone YYYY-MM-DD for any Date */
export function localDayIso(d) {
  return new Date(d).toLocaleDateString('sv-SE');
}

export function fmtTime(iso) {
  return new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

/** Milliseconds as a compact duration, e.g. 31500000 -> "8h 45m", 4500000 -> "75m" */
export function fmtDuration(ms) {
  const totalMin = Math.max(0, Math.round(Number(ms) / 60000));
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  if (h === 0) return `${m}m`;
  if (m === 0) return `${h}h`;
  return `${h}h ${m}m`;
}

/** Number with thousands separators, e.g. 2000 -> "2,000" */
export function fmtNum(n, maxFrac = 0) {
  return Number(n ?? 0).toLocaleString(undefined, { maximumFractionDigits: maxFrac });
}

export function fmtDateTime(iso) {
  const d = new Date(iso);
  return `${fmtDate(d)}, ${fmtTime(iso)}`;
}

export function fmtDate(d) {
  const date = d instanceof Date ? d : new Date(d);
  return date.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
}

export function fmtMonthYear(y, m) {
  return new Date(y, m, 1).toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
}

/** "Today", "Tomorrow", "Wed, Dec 30" for a date, with or without a time ("2026-12-23T14:00"). */
export function relDay(value) {
  const iso = value.slice(0, 10);
  const today = todayIso();
  const t = addDays(new Date(), 1);
  const tm = addDays(new Date(), -1);
  if (iso === today) return 'Today';
  if (iso === localDayIso(t)) return 'Tomorrow';
  if (iso === localDayIso(tm)) return 'Yesterday';
  // Far away, the year matters: "Thu, Jan 6, 2028".
  if (Math.abs(Date.parse(iso) - Date.parse(today)) > 300 * 86400000) {
    return new Date(iso).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });
  }
  return fmtDate(iso);
}

/** relDay inside a sentence: "today", "tomorrow", "Wed, Dec 30". */
export const relDayIn = (value) => relDay(value).replace(/^(Today|Tomorrow|Yesterday)$/, (w) => w.toLowerCase());

/** A task's due date as its chip shows it, with the time when it has one: "Today 14:00". */
export const dueLabel = (due) => (due.length > 10 ? `${relDay(due)} ${due.slice(11, 16)}` : relDay(due));

const EVERY = { daily: 'every day', weekly: 'every week', monthly: 'every month' };
export const repeatLabel = (repeat) => EVERY[repeat] || '';
/** Date, time and repeat in words: "Wed 6 Jan, 14:00, every week". */
export const whenLabel = (due, repeat = null) => [relDay(due), due.slice(11, 16), repeatLabel(repeat)].filter(Boolean).join(', ');

export function fmtFullDate(d = new Date()) {
  return d.toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' });
}

/** 42 cells (6 weeks) covering the given month; each cell: { date, iso, inMonth } */
export function monthGrid(y, m) {
  const first = new Date(y, m, 1);
  // Grid starts on the Monday on/before the 1st, matching the Mon-first WEEKDAYS header.
  const start = addDays(first, -((first.getDay() + 6) % 7));
  const cells = [];
  for (let i = 0; i < 42; i++) {
    const date = addDays(start, i);
    cells.push({ date, iso: isoDate(date), inMonth: date.getMonth() === m });
  }
  return cells;
}

/** The 7 days (Mon–Sun) of the week containing the given date */
export function weekDays(ref = new Date()) {
  const monday = addDays(ref, -((ref.getDay() + 6) % 7));
  return Array.from({ length: 7 }, (_, i) => {
    const date = addDays(monday, i);
    return { date, iso: isoDate(date) };
  });
}

/** ISO 8601 calendar week number (1–53) for a given date */
export function isoWeek(d) {
  const date = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
  const dayNum = date.getUTCDay() || 7; // Mon=1 … Sun=7
  date.setUTCDate(date.getUTCDate() + 4 - dayNum); // Thursday of this week
  const yearStart = new Date(Date.UTC(date.getUTCFullYear(), 0, 1));
  return Math.ceil(((date - yearStart) / 86400000 + 1) / 7);
}

export const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
export const WEEKDAYS_FULL = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/**
 * A task's title as lists show it: study entries carry their course
 * ("Lab report (Physics)"). The server sends it as `display_title`; edit
 * fields keep using the plain `title`.
 */
export const taskTitle = (t) => t?.display_title || t?.title || '';

/** Widest phone layout in px (Tailwind `md` starts at 700px, see index.css). */
export const PHONE_MAX = 699;
export const phoneQuery = () => window.matchMedia(`(max-width: ${PHONE_MAX}px)`);
