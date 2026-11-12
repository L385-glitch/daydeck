import { db, setting } from '../db.js';

/**
 * Apply a whitelisted partial update.
 * schema: [{ col, cast? }] — column names must be valid identifiers (they are, by construction).
 * Returns the result info of the UPDATE ('changes'), or null if nothing to update.
 */
export function applyUpdate(table, id, body, schema) {
  if (!body || typeof body !== 'object') return null;
  const set = [];
  const params = [];
  for (const { col, cast } of schema) {
    if (col in body) {
      set.push(`${col} = ?`);
      params.push(cast ? cast(body[col]) : body[col]);
    }
  }
  if (!set.length) return null;
  const stmt = db.prepare(`UPDATE ${table} SET ${set.join(', ')} WHERE id = ?`);
  params.push(id);
  return stmt.run(...params);
}

export const nowIso = () => new Date().toISOString();

export const clampInt = (v, min, max) => {
  const n = Number.parseInt(v, 10);
  if (!Number.isFinite(n)) return min;
  return Math.min(max, Math.max(min, n));
};

/** Calendar day ("YYYY-MM-DD") of an instant in the user's timezone (sent by the browser). */
export function userDay(instant = new Date()) {
  let tz = setting('user_tz') || undefined;
  try {
    if (tz) new Intl.DateTimeFormat('en', { timeZone: tz });
  } catch {
    tz = undefined;
  }
  return new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(instant);
}
