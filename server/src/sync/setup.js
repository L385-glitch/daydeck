// What full sync needs from the database connection itself, before anything
// else uses it (db.js).

let giveId = () => null;
/** Who hands out ids: engine.js, ownId(). Until then the database counts itself. */
export const setOwnId = (fn) => (giveId = fn);

/**
 * New rows get their id from this device's own range. SQLite would continue
 * after the highest id in the table, which may be another device's. So an
 * INSERT without an id gets one:
 *   INSERT INTO tasks (title) VALUES (?)  →  INSERT INTO tasks (id, title) VALUES (own_id('tasks'), ?)
 * own_id() is NULL while nothing syncs, and then SQLite counts as always.
 */
export function numberInserts(db) {
  db.function('own_id', { deterministic: false }, (table) => giveId(table));
  const numbered = new Map();
  const hasNumber = (table) => {
    // Asked only once the table exists; tables made later are asked again.
    if (!numbered.get(table)) {
      const sql = plain("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = ?").get(table)?.sql || '';
      numbered.set(table, /\bid\s+INTEGER\s+PRIMARY\s+KEY\s+AUTOINCREMENT/i.test(sql));
    }
    return numbered.get(table);
  };
  const plain = db.prepare.bind(db);
  db.prepare = (sql) => plain(withId(sql, hasNumber));
}

export function withId(sql, hasNumber) {
  const m = /^(\s*INSERT\s+(?:OR\s+\w+\s+)?INTO\s+(\w+)\s*\()([^)]*)(\)\s*VALUES\s*\()/i.exec(sql);
  if (!m || /(^|,)\s*"?id"?\s*(,|$)/i.test(m[3]) || !hasNumber(m[2])) return sql;
  return `${m[1]}id, ${m[3]}${m[4]}own_id('${m[2]}'), ${sql.slice(m[0].length)}`;
}

/** Remove everything sync added. The data itself stays as it is. */
export function forgetSync(db) {
  const names = (type) => db.prepare("SELECT name FROM sqlite_master WHERE type = ? AND name LIKE 'sync!_%' ESCAPE '!'").all(type).map((r) => r.name);
  if (!names('table').length) return false;
  for (const n of names('trigger')) db.exec(`DROP TRIGGER "${n}"`);
  for (const n of names('table')) db.exec(`DROP TABLE "${n}"`);
  return true;
}
