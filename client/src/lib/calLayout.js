// Layout math shared by the calendar views and widgets (no DOM, no Svelte).
import { tr } from '../i18n/index.js';
import { addDays, isoDate } from './util.js';

const MIN = 60000;

/** Local midnight (ms) of a YYYY-MM-DD day. */
export function dayStartMs(iso) {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d).getTime();
}

/** Days from a to b (YYYY-MM-DD), DST-safe. */
export function dayDiff(a, b) {
  const [ay, am, ad] = a.split('-').map(Number);
  const [by, bm, bd] = b.split('-').map(Number);
  return Math.round((Date.UTC(by, bm - 1, bd) - Date.UTC(ay, am - 1, ad)) / 864e5);
}

/**
 * First and last day an event covers. All-day events are stored as
 * UTC midnight … 23:59:59 UTC of their last day, so they're read in UTC;
 * timed events are read in local time (an event ending at 00:00 ends the day before).
 */
export function eventDays(ev) {
  if (ev.all_day) {
    const first = String(ev.start).slice(0, 10);
    const last = String(ev.end || ev.start).slice(0, 10);
    return { first, last: last < first ? first : last };
  }
  const s = new Date(ev.start);
  const e = new Date(Math.max(new Date(ev.end || ev.start).getTime() - 1, s.getTime()));
  return { first: isoDate(s), last: isoDate(e) };
}

/** Shown as a bar across days (all-day, or timed and lasting 24h or more). */
export function isBar(ev) {
  if (ev.all_day) return true;
  return new Date(ev.end || ev.start) - new Date(ev.start) >= 24 * 60 * MIN;
}

/**
 * Bars for events spanning days within a run of consecutive days.
 * Returns [{ ev, start, span, lane, clipStart, clipEnd }] where start/span are
 * column indices, lane the row, and clip* say whether it continues beyond the run.
 */
export function layoutBars(events, dayIsos) {
  if (!dayIsos.length) return [];
  const first = dayIsos[0];
  const last = dayIsos[dayIsos.length - 1];
  const bars = [];
  for (const ev of events) {
    if (!isBar(ev)) continue;
    const d = eventDays(ev);
    if (d.last < first || d.first > last) continue;
    const start = Math.max(0, dayDiff(first, d.first));
    const end = Math.min(dayIsos.length - 1, dayDiff(first, d.last));
    bars.push({ ev, start, span: end - start + 1, clipStart: d.first < first, clipEnd: d.last > last });
  }
  // Longer first, then earlier: like Apple, the long bars settle at the top.
  bars.sort((a, b) => a.start - b.start || b.span - a.span || String(a.ev.title).localeCompare(String(b.ev.title)));
  const lanes = []; // lanes[i] = last column occupied
  for (const b of bars) {
    let lane = lanes.findIndex((endCol) => endCol < b.start);
    if (lane === -1) {
      lane = lanes.length;
      lanes.push(-1);
    }
    lanes[lane] = b.start + b.span - 1;
    b.lane = lane;
  }
  return bars;
}

/** Timed events (not bars) that start on a given day, sorted. */
export function dayItems(events, iso) {
  return events
    .filter((ev) => !isBar(ev) && eventDays(ev).first === iso)
    .sort((a, b) => String(a.start).localeCompare(String(b.start)));
}

/**
 * Timed blocks for one day column of a time grid. Events crossing midnight are
 * clipped to the day. Overlapping events share the width in columns (per
 * cluster of overlaps), the way Apple and Google lay out a day.
 * Returns [{ ev, top, height, col, cols }] with top/height in minutes.
 */
export function layoutDay(events, iso, minMinutes = 20) {
  const ds = dayStartMs(iso);
  const de = dayStartMs(isoDate(addDays(new Date(ds), 1)));
  const items = [];
  for (const ev of events) {
    if (isBar(ev)) continue;
    const s = new Date(ev.start).getTime();
    const e = Math.max(new Date(ev.end || ev.start).getTime(), s + 15 * MIN);
    if (e <= ds || s >= de) continue;
    const cs = Math.max(s, ds);
    const ce = Math.min(e, de);
    const top = (cs - ds) / MIN;
    items.push({ ev, top, height: Math.max((ce - cs) / MIN, minMinutes), end: (ce - ds) / MIN });
  }
  items.sort((a, b) => a.top - b.top || b.height - a.height);
  // Clusters of transitively overlapping events; columns within each.
  let cluster = [];
  let clusterEnd = -1;
  const flush = () => {
    const cols = Math.max(1, ...cluster.map((i) => i.col + 1));
    for (const i of cluster) i.cols = cols;
    cluster = [];
  };
  for (const it of items) {
    const visualEnd = it.top + it.height;
    if (cluster.length && it.top >= clusterEnd) flush();
    const colEnds = [];
    for (const c of cluster) colEnds[c.col] = Math.max(colEnds[c.col] ?? -1, c.top + c.height);
    let col = colEnds.findIndex((end) => end === undefined || end <= it.top);
    if (col === -1) col = colEnds.length;
    it.col = col;
    cluster.push(it);
    clusterEnd = Math.max(clusterEnd, visualEnd);
  }
  if (cluster.length) flush();
  return items;
}

/** "in 5 min", "in 2 h", "now" for an upcoming event; null if it's more than 12 h away or over. */
export function untilLabel(ev, nowMs) {
  const s = new Date(ev.start).getTime();
  const e = new Date(ev.end || ev.start).getTime();
  if (ev.all_day) return null;
  if (s <= nowMs && e > nowMs) return 'now';
  const mins = Math.round((s - nowMs) / MIN);
  if (mins < 0 || mins > 12 * 60) return null;
  if (mins < 1) return 'now';
  if (mins < 60) return tr('in {mins} min', { mins });
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return m >= 15 && h < 3 ? tr('in {h} h {m} min', { h, m }) : tr('in {h} h', { h });
}

/** Daydeck tasks with a date are in the calendar too: the link that opens one for editing, else null. */
export const taskLink = (ev) => (/^task-\d+$/.test(String(ev.id)) ? `#/tasks?id=${String(ev.id).slice(5)}` : null);

/** The event's own colour if it has one, else its calendar's. */
export const evColor = (ev) => ev.color || ev.calendar_color || '#818cf8';

/** Colours an event can have (CSS names, stored as the iCalendar COLOR property). */
export const EVENT_COLORS = ['crimson', 'tomato', 'darkorange', 'gold', 'yellowgreen', 'mediumseagreen', 'lightseagreen', 'dodgerblue', 'slateblue', 'mediumorchid', 'hotpink', 'slategray'];

/**
 * Hours [start, end) to show for some days: from the earliest start to the
 * latest end of their timed events (whole hours, at least `minSpan` long).
 * The morning part of an event from the night before doesn't stretch it.
 * `empty` when there are no timed events.
 */
export function fitRange(events, days, opts) {
  let lo = 24 * 60;
  let hi = 0;
  for (const iso of days) {
    for (const it of layoutDay(events, iso)) {
      if (it.top === 0 && new Date(it.ev.start) < new Date(`${iso}T00:00`)) continue;
      lo = Math.min(lo, it.top);
      hi = Math.max(hi, it.top + it.height);
    }
  }
  return hourSpan(lo, hi, opts);
}

/**
 * fitRange for plain blocks ({ start, end } in ms, e.g. the Quests grids):
 * the same rules, the same rounding and the same default for an empty week.
 */
export function fitBlocks(blocks, days, opts) {
  let lo = 24 * 60;
  let hi = 0;
  for (const iso of days) {
    const ds = dayStartMs(iso);
    const de = dayStartMs(isoDate(addDays(new Date(ds), 1)));
    for (const b of blocks) {
      if (b.start < ds || b.start >= de) continue; // not on this day, or the morning part of last night's
      lo = Math.min(lo, (b.start - ds) / MIN);
      hi = Math.max(hi, (Math.min(Math.max(b.end, b.start), de) - ds) / MIN);
    }
  }
  return hourSpan(lo, hi, opts);
}

/** Minutes lo..hi of a day as whole hours [start, end), at least `minSpan` long; `empty` if hi <= lo. */
function hourSpan(lo, hi, { minSpan = 3, empty = [8, 18] } = {}) {
  if (hi <= lo) return empty;
  let s = Math.floor(lo / 60);
  let e = Math.ceil(hi / 60);
  while (e - s < minSpan) {
    if (e < 24) e++;
    else s--;
  }
  return [Math.max(0, s), Math.min(24, e)];
}
