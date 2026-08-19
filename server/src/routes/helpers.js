import { db } from '../db.js';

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
