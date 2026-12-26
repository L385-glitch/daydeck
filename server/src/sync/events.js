// Calendar events: the computer fetches the calendars, phones get the result.
// One calendar at a time, and only when something in it changed.
import { db } from '../db.js';

const COLS = ['uid', 'title', 'description', 'location', 'start', 'end', 'all_day', 'href', 'readonly', 'recurring', 'recurrence_id', 'rrule', 'color'];

/** Is it the same? 53 bits are plenty for "did this calendar change". */
function fingerprint(text) {
  let a = 0xdeadbeef;
  let b = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    a = Math.imul(a ^ c, 2654435761);
    b = Math.imul(b ^ c, 1597334677);
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36);
}

/**
 * What a phone that has `seen` ({ calendar id: fingerprint }) needs:
 * { all: { id: fingerprint }, changed: [{ id, rows }] }.
 */
export function eventsFor(seen = {}) {
  const all = {};
  const changed = [];
  for (const { id, kind } of db.prepare('SELECT id, kind FROM calendars ORDER BY id').all()) {
    const rows = db.prepare(`SELECT id, ${COLS.map((c) => `"${c}"`).join(', ')} FROM events WHERE calendar_id = ? ORDER BY uid, start, id`).all(id).map((r) => [r.id, ...COLS.map((c) => r[c])]);
    // A feed's events get new ids each time it's fetched. Nothing refers to
    // them (they can't be edited), so that alone is no change.
    all[id] = fingerprint(JSON.stringify(kind === 'caldav' ? rows : rows.map((r) => r.slice(1))));
    if (seen[id] !== all[id]) changed.push({ id, rows });
  }
  return { all, changed };
}

/** On the phone. */
export const applyEvents = db.transaction(({ all, changed }) => {
  for (const { calendar_id: id } of db.prepare('SELECT DISTINCT calendar_id FROM events').all()) if (!(id in all)) db.prepare('DELETE FROM events WHERE calendar_id = ?').run(id);
  const insert = db.prepare(`INSERT OR REPLACE INTO events (id, calendar_id, ${COLS.map((c) => `"${c}"`).join(', ')}) VALUES (?, ?, ${COLS.map(() => '?').join(', ')})`);
  for (const { id } of changed) db.prepare('DELETE FROM events WHERE calendar_id = ?').run(id);
  for (const { id, rows } of changed) for (const [event, ...cols] of rows) insert.run(event, id, ...cols);
});
