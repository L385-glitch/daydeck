// Full sync: keeps the databases of several devices the same (the plan and the
// rules: "Full sync" in the Daydeck project). This file only knows databases;
// how the changes travel is somebody else's job.
//
//   const sync = createSync(db);
//   sync.enable({ site: 'computer', base: 0 });      once, when the first phone is paired
//   sync.changesFor('phone', since)  → { upTo, rows }  what another device doesn't have yet
//   sync.apply('phone', rows)                          merge what it sent
//
// How it works
//  - Triggers note every insert, change and deletion (sync_pending). collect()
//    turns those notes into the state below, the next time anything is asked.
//  - Every changed field has a clock (time + device). When two devices changed
//    the same field, the later clock wins (sync_cells).
//  - Every row knows which edits it has seen, per device: { site: number }, and
//    a deleted one which edits the deletion knew of (sync_rows). A row is gone
//    only if the deletion knew of all its edits. So an edit made elsewhere at
//    the same time brings it back: "changed wins over deleted".
//  - An edit of something that belongs to a row (a routine's check-in) counts as
//    an edit of that row too. What went with a deleted row comes back with it,
//    and so do links to it (a quest's tasks).
//  - All of this gives the same result in whatever order, and however often, the
//    changes arrive.
//  - A note's text also carries which edits its writer had seen. If a later text
//    replaces mine without having seen it, mine becomes a second note. Only the
//    device it was written on does that, so there's one copy, not one per device.
//  - New rows get their id from the device's own range (ownId), so two devices
//    never give the same number to different things.
//  - Fields a newer version sent and this one doesn't know are kept with their
//    value, passed on, and used after the update (adopt).
import { otherVersion, sameButTicks } from '../modules/notes/versions.js';
import { SYNCED_SETTINGS, TABLES } from './tables.js';

export const RANGE = 100_000_000; // ids per device: computer 1…, first phone 100 000 001…
const NOW = "CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER)";
const q = (name) => `"${name}"`;
const lit = (s) => `'${String(s).replace(/'/g, "''")}'`;
const parse = (s, fallback = null) => (s == null ? fallback : JSON.parse(s));

/** Everything known by either side: { a: 3 } + { a: 1, b: 2 } → { a: 3, b: 2 } */
const merge = (a, b) => {
  const out = { ...a };
  for (const [site, n] of Object.entries(b || {})) if (!(out[site] >= n)) out[site] = n;
  return out;
};
const covers = (all, some) => Object.entries(some || {}).every(([site, n]) => (all?.[site] || 0) >= n);
const later = (a, b) => a[0] > b[0] || (a[0] === b[0] && a[1] > b[1]); // [clock, site]

export function createSync(db, { now = Date.now, tables = TABLES } = {}) {
  let T = null; // tables as they are in this database, see describe()
  const ids = new Map(); // table → last id given out here

  const has = (name) => !!db.prepare("SELECT 1 AS x FROM sqlite_master WHERE type = 'table' AND name = ?").get(name);
  const state = (k) => db.prepare('SELECT v FROM sync_state WHERE k = ?').get(k)?.v ?? null;
  const setState = (k, v) => db.prepare('INSERT INTO sync_state (k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v').run(k, v);
  const enabled = () => has('sync_state') && state('site') !== null;
  const next = (k) => {
    const n = Number(state(k) || 0) + 1;
    setState(k, n);
    return n;
  };
  /** A time that's later than everything seen so far, even if a device's clock is behind. */
  const tick = (at = now()) => {
    const t = Math.max(Math.floor(at), Number(state('clock') || 0) + 1);
    setState('clock', t);
    return t;
  };

  // ---------- the database's own structure ----------

  function describe() {
    T = new Map();
    for (const [name, opt] of Object.entries(tables)) {
      if (!has(name)) continue;
      const info = db.prepare(`PRAGMA table_info(${q(name)})`).all();
      const key = opt.key || ['id'];
      const cols = info.map((c) => c.name).filter((c) => !key.includes(c) && !(opt.skip || []).includes(c));
      const sql = db.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = ?").get(name).sql;
      T.set(name, { name, key, cols, auto: new Set(opt.auto || []), text: opt.text || null, numbered: key[0] === 'id' && /AUTOINCREMENT/i.test(sql), up: [], links: [], down: [], linked: [] });
    }
    for (const t of T.values()) {
      for (const f of db.prepare(`PRAGMA foreign_key_list(${q(t.name)})`).all()) {
        if (!T.has(f.table)) continue;
        const ref = { table: t.name, col: f.from, to: f.table };
        if (f.on_delete === 'CASCADE') {
          t.up.push(ref); // goes with its parent
          T.get(f.table).down.push(ref);
        } else if (f.on_delete === 'SET NULL') {
          t.links.push(ref); // just loses the link
          T.get(f.table).linked.push(ref);
        }
      }
    }
  }
  /** Parents before what belongs to them. */
  function inOrder(names) {
    const depth = (n, seen = []) => (seen.includes(n) ? 0 : 1 + Math.max(0, ...T.get(n).up.map((r) => depth(r.to, [...seen, n]))));
    return [...names].sort((a, b) => depth(a) - depth(b));
  }

  const where = (t) => t.key.map((k) => `${q(k)} = ?`).join(' AND ');
  const keyOf = (pk) => JSON.parse(pk);
  const inTable = (t, pk) => db.prepare(`SELECT ${[...t.key, ...t.cols].map(q).join(', ')} FROM ${q(t.name)} WHERE ${where(t)}`).get(...keyOf(pk));
  const pkOf = (t, row) => JSON.stringify(t.key.map((k) => row[k]));

  // ---------- switching it on ----------

  /**
   * `base` = first id of this device's own range minus one: 0 on the computer,
   * n × RANGE on the n-th phone. Called again (a phone that got a copy of the
   * computer's database): only who this is changes.
   */
  function enable({ site, base = 0 }) {
    db.exec(`
      CREATE TABLE IF NOT EXISTS sync_state (k TEXT PRIMARY KEY, v);
      CREATE TABLE IF NOT EXISTS sync_pending (n INTEGER PRIMARY KEY AUTOINCREMENT, op TEXT NOT NULL, tbl TEXT NOT NULL, pk TEXT NOT NULL, at INTEGER NOT NULL, data TEXT, parent TEXT);
      CREATE TABLE IF NOT EXISTS sync_rows (tbl TEXT NOT NULL, pk TEXT NOT NULL, edits TEXT NOT NULL DEFAULT '{}', deleted TEXT, trash TEXT, rev INTEGER NOT NULL, src TEXT, PRIMARY KEY (tbl, pk)) WITHOUT ROWID;
      CREATE TABLE IF NOT EXISTS sync_cells (tbl TEXT NOT NULL, pk TEXT NOT NULL, col TEXT NOT NULL, clock INTEGER NOT NULL, site TEXT NOT NULL, unknown TEXT, seen TEXT, rev INTEGER NOT NULL, src TEXT, PRIMARY KEY (tbl, pk, col)) WITHOUT ROWID;
      CREATE TABLE IF NOT EXISTS sync_links (tbl TEXT NOT NULL, pk TEXT NOT NULL, col TEXT NOT NULL, value INTEGER NOT NULL, PRIMARY KEY (tbl, pk, col)) WITHOUT ROWID;
      CREATE INDEX IF NOT EXISTS idx_sync_rows_rev ON sync_rows (rev);
      CREATE INDEX IF NOT EXISTS idx_sync_cells_rev ON sync_cells (rev);
    `);
    setState('site', site);
    setState('base', base);
    setState('applying', 0);
    start();
  }

  /** At every start: the triggers fit the tables as they are now (an update may have added columns). */
  function start() {
    if (!enabled()) return false;
    describe();
    db.transaction(() => {
      setState('applying', 0);
      // Usually they're all still right. Making them again takes seconds on a phone.
      const wanted = new Map([...T.values()].flatMap(triggers));
      for (const { name, sql } of db.prepare("SELECT name, sql FROM sqlite_master WHERE type = 'trigger' AND name LIKE 'sync!_%' ESCAPE '!'").all()) {
        if (wanted.get(name) === sql) wanted.delete(name);
        else db.exec(`DROP TRIGGER ${q(name)}`);
      }
      collect();
      for (const sql of wanted.values()) db.exec(sql);
    })();
    loadIds();
    adopt();
    return true;
  }

  /** → [[name, sql], …] */
  function triggers(t) {
    const list = [];
    const add = (kind, sql) => list.push([`sync_${t.name}_${kind}`, `CREATE TRIGGER sync_${t.name}_${kind} ${sql}`]);
    const pk = (r) => `json_array(${t.key.map((k) => `${r}.${q(k)}`).join(', ')})`;
    const mine = "(SELECT v FROM sync_state WHERE k = 'applying') = 0" + (t.name === 'settings' ? ` AND ROW.key IN (${SYNCED_SETTINGS.map(lit).join(', ')})` : '');
    const on = (r) => mine.replace('ROW', r);
    const note = (op, r, data = 'NULL', parent = 'NULL') => `INSERT INTO sync_pending (op, tbl, pk, at, data, parent) SELECT ${lit(op)}, ${lit(t.name)}, ${pk(r)}, ${NOW}, ${data}, ${parent}`;
    const whole = `json_object(${t.cols.map((c) => `${lit(c)}, OLD.${q(c)}`).join(', ')})`;
    const gone = (ref, value) => `NOT EXISTS (SELECT 1 FROM ${q(ref.to)} WHERE id = ${value})`;

    add('i', `AFTER INSERT ON ${q(t.name)} WHEN ${on('NEW')} BEGIN ${note('insert', 'NEW')}; END`);

    // A link that's emptied because its target was deleted isn't an edit: it's
    // noted, so it comes back if the target does.
    const lost = (c) => {
      const ref = t.links.find((l) => l.col === c);
      return ref && `(NEW.${q(c)} IS NULL AND OLD.${q(c)} IS NOT NULL AND ${gone(ref, `OLD.${q(c)}`)})`;
    };
    if (t.cols.length) {
      const changed = t.cols.map((c) => `SELECT ${lit(c)} AS c WHERE OLD.${q(c)} IS NOT NEW.${q(c)}${lost(c) ? ` AND NOT ${lost(c)}` : ''}`).join(' UNION ALL ');
      add('u', `AFTER UPDATE ON ${q(t.name)} WHEN ${on('NEW')} BEGIN
        ${note('update', 'NEW', `(SELECT json_group_array(c) FROM (${changed}))`)} WHERE EXISTS (${changed});
        ${t.links.map((l) => `${note('unlink', 'NEW', `json_object('col', ${lit(l.col)}, 'value', OLD.${q(l.col)})`)} WHERE ${lost(l.col)};`).join('\n')}
      END`);
    }

    // Deleted by itself, or because what it belongs to was deleted?
    const withParent = t.up.map((r) => `OLD.${q(r.col)} IS NOT NULL AND ${gone(r, `OLD.${q(r.col)}`)}`).join(' OR ');
    add('d', `AFTER DELETE ON ${q(t.name)} WHEN ${on('OLD')} BEGIN
      ${note('delete', 'OLD', whole)}${withParent ? ` WHERE NOT (${withParent})` : ''};
      ${withParent ? `${note('fall', 'OLD', whole)} WHERE ${withParent};` : ''}
    END`);
    return list;
  }

  // ---------- ids ----------

  function loadIds() {
    const base = Number(state('base'));
    ids.clear();
    for (const t of T.values()) {
      if (!t.numbered) continue;
      let last = base;
      const see = (n) => n > base && n <= base + RANGE && n > last && (last = n);
      see(db.prepare(`SELECT MAX(id) AS n FROM ${q(t.name)} WHERE id > ? AND id <= ?`).get(base, base + RANGE).n || 0);
      for (const r of db.prepare('SELECT pk FROM sync_rows WHERE tbl = ?').all(t.name)) see(keyOf(r.pk)[0]); // also deleted ones
      see(Number(state(`id ${t.name}`) || 0));
      ids.set(t.name, last);
    }
  }
  /** The id for a new row, or null: let the database count (sync is off, or the table isn't synced). */
  function ownId(table) {
    if (!ids.has(table)) return null;
    ids.set(table, ids.get(table) + 1);
    return ids.get(table);
  }

  // ---------- the state of a row ----------

  const row = (tbl, pk) => {
    const r = db.prepare('SELECT edits, deleted, trash FROM sync_rows WHERE tbl = ? AND pk = ?').get(tbl, pk);
    return { edits: parse(r?.edits, {}), deleted: parse(r?.deleted), trash: parse(r?.trash) };
  };
  const saveRow = (tbl, pk, r, rev, src = null) =>
    db
      .prepare(
        `INSERT INTO sync_rows (tbl, pk, edits, deleted, trash, rev, src) VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(tbl, pk) DO UPDATE SET edits = excluded.edits, deleted = excluded.deleted, trash = excluded.trash, rev = excluded.rev, src = excluded.src`
      )
      .run(tbl, pk, JSON.stringify(r.edits), r.deleted ? JSON.stringify(r.deleted) : null, r.trash ? JSON.stringify(r.trash) : null, rev, src);
  const setTrash = (tbl, pk, trash) => {
    const r = db.prepare('UPDATE sync_rows SET trash = ? WHERE tbl = ? AND pk = ?').run(trash ? JSON.stringify(trash) : null, tbl, pk);
    if (!r.changes && trash) saveRow(tbl, pk, { edits: {}, deleted: null, trash }, 0);
  };
  const setCell = (tbl, pk, col, clock, site, rev, { src = null, unknown = null, seen = null } = {}) =>
    db
      .prepare(
        `INSERT INTO sync_cells (tbl, pk, col, clock, site, unknown, seen, rev, src) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(tbl, pk, col) DO UPDATE SET clock = excluded.clock, site = excluded.site, unknown = excluded.unknown, seen = excluded.seen, rev = excluded.rev, src = excluded.src`
      )
      .run(tbl, pk, col, clock, site, unknown, seen && JSON.stringify(seen), rev, src);
  const linksOf = (tbl, pk) => db.prepare('SELECT col, value FROM sync_links WHERE tbl = ? AND pk = ?').all(tbl, pk);
  const dropLink = (tbl, pk, col) => db.prepare('DELETE FROM sync_links WHERE tbl = ? AND pk = ? AND col = ?').run(tbl, pk, col);
  const keepLink = (tbl, pk, col, value) =>
    db.prepare('INSERT INTO sync_links (tbl, pk, col, value) VALUES (?, ?, ?, ?) ON CONFLICT(tbl, pk, col) DO UPDATE SET value = excluded.value').run(tbl, pk, col, value);

  /** A row's fields as they're meant: from the table or the trash, with links whose target is gone. */
  function content(t, pk) {
    const r = inTable(t, pk) || row(t.name, pk).trash;
    if (!r) return null;
    const out = Object.fromEntries(t.cols.map((c) => [c, r[c] ?? null]));
    for (const l of linksOf(t.name, pk)) if (out[l.col] === null) out[l.col] = l.value;
    return out;
  }
  /** Rows that this one belongs to (goes with when they're deleted). */
  function parents(t, pk, data) {
    const key = Object.fromEntries(t.key.map((k, i) => [k, keyOf(pk)[i]]));
    return t.up.map((r) => ({ t: T.get(r.to), id: key[r.col] ?? data?.[r.col] })).filter((p) => p.id != null).map((p) => ({ t: p.t, pk: JSON.stringify([p.id]) }));
  }
  const dead = (r) => !!r.deleted && covers(r.deleted, r.edits);
  /** Is it there, by the rules? Not when it, or what it belongs to, is deleted. */
  const alive = (t, pk, data) => !dead(row(t.name, pk)) && parents(t, pk, data).every((p) => alive(p.t, p.pk, content(p.t, p.pk)));

  /** An edit made here: of the row, and so of what it belongs to. */
  function touch(t, pk, data, site, seq, rev) {
    const r = row(t.name, pk);
    r.edits = merge(r.edits, { [site]: seq });
    if (inTable(t, pk)) r.trash = null;
    saveRow(t.name, pk, r, rev);
    for (const p of parents(t, pk, data)) touch(p.t, p.pk, content(p.t, p.pk), site, seq, rev);
  }

  // ---------- what happened here ----------

  /** Work through what the triggers noted. */
  function collect() {
    const notes = db.prepare('SELECT * FROM sync_pending ORDER BY n').all();
    if (!notes.length) return;
    const site = state('site');
    // What a row looked like after a note: it's in the table, or it was deleted
    // again since, then the note of that has it. (The trash may hold something
    // older: a planner slot is filled and emptied many times.)
    const after = (t, n) => {
      if (inTable(t, n.pk)) return content(t, n.pk);
      const end = notes.find((x) => x.n > n.n && x.tbl === n.tbl && x.pk === n.pk && (x.op === 'delete' || x.op === 'fall'));
      return end ? JSON.parse(end.data) : content(t, n.pk);
    };
    for (const n of notes) {
      const t = T.get(n.tbl);
      if (!t) continue;
      const clock = tick(n.at);
      const rev = next('rev');
      const data = parse(n.data);
      if (n.op === 'insert' || n.op === 'update') {
        const cols = n.op === 'insert' ? t.cols : data;
        for (const c of cols) {
          setCell(n.tbl, n.pk, c, clock, site, rev);
          dropLink(n.tbl, n.pk, c);
        }
        const real = n.op === 'insert' || cols.some((c) => !t.auto.has(c)) || n.tbl === 'settings';
        if (real) touch(t, n.pk, after(t, n), site, next('seq'), rev);
        else saveRow(n.tbl, n.pk, row(n.tbl, n.pk), rev);
        if (t.text && cols.includes(t.text)) setCell(n.tbl, n.pk, t.text, clock, site, rev, { seen: row(n.tbl, n.pk).edits });
      } else if (n.op === 'delete' || n.op === 'fall') {
        const r = row(n.tbl, n.pk);
        for (const l of linksOf(n.tbl, n.pk)) if (data[l.col] === null) data[l.col] = l.value;
        if (inTable(t, n.pk)) continue; // deleted and made again since
        r.trash = data;
        // Knows of every edit up to now, also those of what belonged to it (touch).
        if (n.op === 'delete') r.deleted = merge(r.deleted, r.edits);
        saveRow(n.tbl, n.pk, r, rev);
      } else if (n.op === 'unlink') keepLink(n.tbl, n.pk, data.col, data.value);
    }
    db.prepare('DELETE FROM sync_pending WHERE n <= ?').run(notes.at(-1).n);
  }

  // ---------- sending ----------

  /** What changed since `since` (an earlier `upTo`), without what `peer` sent itself. */
  const changesFor = db.transaction((peer, since = 0) => {
    collect();
    const upTo = Number(state('rev') || 0);
    const rows = new Map();
    const get = (tbl, pk) => {
      const k = `${tbl} ${pk}`;
      if (!rows.has(k)) rows.set(k, { t: tbl, k: keyOf(pk), pk, c: {} });
      return rows.get(k);
    };
    for (const r of db.prepare('SELECT tbl, pk, edits, deleted FROM sync_rows WHERE rev > ? AND src IS NOT ? ORDER BY rev').all(since, peer)) {
      const out = get(r.tbl, r.pk);
      out.e = JSON.parse(r.edits);
      if (r.deleted) out.d = JSON.parse(r.deleted);
    }
    for (const c of db.prepare('SELECT tbl, pk, col, clock, site, unknown, seen FROM sync_cells WHERE rev > ? AND src IS NOT ? ORDER BY rev').all(since, peer)) {
      const out = get(c.tbl, c.pk);
      const t = T.get(c.tbl);
      if (c.unknown !== null || !t?.cols.includes(c.col)) {
        if (c.unknown !== null) out.c[c.col] = [c.clock, c.site, JSON.parse(c.unknown)];
        continue;
      }
      out.data ??= content(t, c.pk);
      if (out.data) out.c[c.col] = [c.clock, c.site, out.data[c.col], ...(c.seen ? [JSON.parse(c.seen)] : [])];
    }
    return { upTo, rows: [...rows.values()].map(({ pk, data, ...r }) => r) }; // eslint-disable-line no-unused-vars
  });

  // ---------- receiving ----------

  /** Merge rows from changesFor() of another device. Returns how many brought something new. */
  function apply(peer, rows) {
    let news = 0;
    const run = db.transaction(() => {
      collect();
      db.pragma('defer_foreign_keys = ON');
      setState('applying', 1);
      const rev = next('rev');
      const wanted = []; // [t, pk, fields]
      const kept = []; // texts of mine that were replaced unseen
      for (const r of rows) {
        const pk = JSON.stringify(r.k);
        if (r.t === 'settings' && !SYNCED_SETTINGS.includes(r.k[0])) continue;
        const t = T.get(r.t);
        const mine = row(r.t, pk);
        const data = (t && content(t, pk)) || {};
        let changed = false;
        for (const [col, [clock, site, value, seen]] of Object.entries(r.c || {})) {
          const have = db.prepare('SELECT clock, site, seen FROM sync_cells WHERE tbl = ? AND pk = ? AND col = ?').get(r.t, pk, col);
          if (have && !later([clock, site], [have.clock, have.site])) continue;
          if (clock > Number(state('clock') || 0)) setState('clock', clock);
          const known = !!t?.cols.includes(col);
          if (seen && have?.seen && have.site === state('site') && !(seen[have.site] >= JSON.parse(have.seen)[have.site])) kept.push([{ ...data }, value]);
          setCell(r.t, pk, col, clock, site, rev, { src: peer, seen, unknown: known ? null : JSON.stringify(value) });
          if (known) {
            data[col] = value;
            dropLink(r.t, pk, col);
          }
          changed = true;
        }
        const edits = merge(mine.edits, r.e);
        const deleted = r.d || mine.deleted ? merge(mine.deleted, r.d) : null;
        if (!covers(mine.edits, edits) || !!deleted !== !!mine.deleted || !covers(mine.deleted, deleted)) changed = true;
        if (!changed) continue;
        news++;
        // The other one needn't get it back, unless this one knew something more.
        const known = covers(r.e, edits) && !!r.d === !!deleted && covers(r.d, deleted);
        saveRow(r.t, pk, { edits, deleted, trash: mine.trash }, rev, known ? peer : null);
        if (t) wanted.push([t, pk, data]);
      }
      place(wanted);
      setState('applying', 0);
      for (const [mine, value] of kept) keepNote(mine, value);
    });
    run();
    return news;
  }

  /** My version of a note as a note of its own (an ordinary new one, so it syncs like any other). */
  function keepNote(mine, replacedBy) {
    const note = !sameButTicks(mine.body, replacedBy) && otherVersion(mine, replacedBy);
    if (note) db.prepare('INSERT INTO notes (id, title, body, updated_at) VALUES (?, ?, ?, ?)').run(ownId('notes'), note.title, note.body, mine.updated_at || mine.created_at);
  }

  /** Make the tables show what the state says. */
  function place(wanted) {
    const order = inOrder(T.keys());
    wanted.sort((a, b) => order.indexOf(a[0].name) - order.indexOf(b[0].name));
    // First everything into the trash, where alive() and parents() look; then
    // put what's alive where it belongs.
    for (const [t, pk, data] of wanted) if (!inTable(t, pk)) intoTrash(t, pk, data);
    const queue = [...wanted];
    const back = [];
    const written = [];
    while (queue.length) {
      const [t, pk, data] = queue.shift();
      const there = inTable(t, pk);
      if (!alive(t, pk, data)) {
        if (there) remove(t, pk, data);
        else intoTrash(t, pk, data);
      } else {
        write(t, pk, data, !!there);
        written.push([t, pk]);
        if (!there) back.push([t, pk]);
        // What went with it comes back too.
        if (!there) for (const child of fallen(t, pk)) queue.push(child);
      }
    }
    for (const [t, pk] of back) relink(t, pk);
    // Links to something that isn't here (deleted, or never was) are kept aside.
    for (const [t, pk] of written) {
      const r = inTable(t, pk);
      if (!r) continue;
      for (const l of t.links) {
        if (r[l.col] === null || inTable(T.get(l.to), JSON.stringify([r[l.col]]))) continue;
        db.prepare(`UPDATE ${q(t.name)} SET ${q(l.col)} = NULL WHERE ${where(t)}`).run(...keyOf(pk));
        keepLink(t.name, pk, l.col, r[l.col]);
      }
    }
  }
  const full = (t, data) => Object.fromEntries(t.cols.map((c) => [c, data[c] ?? null]));
  /** `data` has the links as they're meant, so what was kept aside is outdated. */
  const intoTrash = (t, pk, data) => {
    for (const l of t.links) dropLink(t.name, pk, l.col);
    setTrash(t.name, pk, full(t, data));
  };

  /** Things in the trash that belong to this row. */
  function fallen(t, pk) {
    const [id] = keyOf(pk);
    const out = [];
    for (const ref of t.down) {
      const child = T.get(ref.table);
      for (const r of db.prepare('SELECT pk, trash FROM sync_rows WHERE tbl = ? AND trash IS NOT NULL').all(child.name)) {
        const data = JSON.parse(r.trash);
        if (parents(child, r.pk, data).some((p) => p.t === t && keyOf(p.pk)[0] === id)) out.push([child, r.pk, data]);
      }
    }
    return out;
  }
  function relink(t, pk) {
    const [id] = keyOf(pk);
    for (const ref of t.linked) {
      const other = T.get(ref.table);
      for (const l of db.prepare('SELECT pk FROM sync_links WHERE tbl = ? AND col = ? AND value = ?').all(ref.table, ref.col, id)) {
        if (!inTable(other, l.pk)) continue;
        db.prepare(`UPDATE ${q(ref.table)} SET ${q(ref.col)} = ? WHERE ${where(other)}`).run(id, ...keyOf(l.pk));
        dropLink(ref.table, l.pk, ref.col);
      }
    }
  }

  function remove(t, pk, data) {
    const [id] = keyOf(pk);
    for (const ref of t.down) {
      const child = T.get(ref.table);
      for (const c of db.prepare(`SELECT * FROM ${q(child.name)} WHERE ${q(ref.col)} = ?`).all(id)) remove(child, pkOf(child, c), content(child, pkOf(child, c)));
    }
    for (const ref of t.linked) {
      const other = T.get(ref.table);
      for (const c of db.prepare(`SELECT * FROM ${q(other.name)} WHERE ${q(ref.col)} = ?`).all(id)) keepLink(other.name, pkOf(other, c), ref.col, id);
    }
    intoTrash(t, pk, data);
    db.prepare(`DELETE FROM ${q(t.name)} WHERE ${where(t)}`).run(...keyOf(pk));
  }

  function write(t, pk, data, there) {
    if (t.name === 'time_entries') data = onlyOneTimer(pk, data);
    // Only fields that have a value: a newer version's required column that
    // didn't come along keeps its default.
    const cols = t.cols.filter((c) => (there ? c in data : data[c] != null));
    if (there) {
      if (cols.length) db.prepare(`UPDATE ${q(t.name)} SET ${cols.map((c) => `${q(c)} = ?`).join(', ')} WHERE ${where(t)}`).run(...cols.map((c) => data[c]), ...keyOf(pk));
    } else {
      const extra = t.name === 'calendars' ? { url: '' } : {};
      const names = [...t.key, ...cols, ...Object.keys(extra)];
      db.prepare(`INSERT INTO ${q(t.name)} (${names.map(q).join(', ')}) VALUES (${names.map(() => '?').join(', ')})`).run(...keyOf(pk), ...cols.map((c) => data[c]), ...Object.values(extra));
      setTrash(t.name, pk, null);
    }
    // place() keeps the ones aside whose target isn't here.
    for (const l of t.links) dropLink(t.name, pk, l.col);
  }

  /**
   * Only one timer runs at a time. Started on two devices: the one started later
   * goes on, the other one ends when it began.
   */
  function onlyOneTimer(pk, data) {
    if (data.ended_at) return data;
    const other = db.prepare('SELECT id, started_at FROM time_entries WHERE ended_at IS NULL').get();
    if (!other || JSON.stringify([other.id]) === pk) return data;
    const [id] = keyOf(pk);
    const mineFirst = data.started_at < other.started_at || (data.started_at === other.started_at && id < other.id);
    const [loser, end] = mineFirst ? [pk, other.started_at] : [JSON.stringify([other.id]), data.started_at];
    const rev = next('rev');
    setCell('time_entries', loser, 'ended_at', tick(), state('site'), rev);
    saveRow('time_entries', loser, row('time_entries', loser), rev);
    if (mineFirst) return { ...data, ended_at: end };
    db.prepare('UPDATE time_entries SET ended_at = ? WHERE id = ?').run(end, other.id);
    return data;
  }

  // ---------- after an update ----------

  /** Fields that arrived before this version knew them. */
  function adopt() {
    const waiting = db.prepare('SELECT tbl, pk, col, unknown FROM sync_cells WHERE unknown IS NOT NULL').all().filter((c) => T.get(c.tbl)?.cols.includes(c.col));
    if (!waiting.length) return;
    db.transaction(() => {
      db.pragma('defer_foreign_keys = ON');
      setState('applying', 1);
      const rows = new Map();
      for (const c of waiting) {
        const k = `${c.tbl} ${c.pk}`;
        if (!rows.has(k)) rows.set(k, [T.get(c.tbl), c.pk, content(T.get(c.tbl), c.pk) || {}]);
        rows.get(k)[2][c.col] = JSON.parse(c.unknown);
        db.prepare('UPDATE sync_cells SET unknown = NULL WHERE tbl = ? AND pk = ? AND col = ?').run(c.tbl, c.pk, c.col);
      }
      place([...rows.values()]);
      setState('applying', 0);
    })();
  }

  /** How far another device has this one's changes (it confirmed them). */
  const acked = (peer) => Number(state(`acked ${peer}`) || 0);
  const setAcked = (peer, rev) => rev > acked(peer) && setState(`acked ${peer}`, rev);

  /** Rows with changes that `peer` hasn't confirmed yet. */
  const waiting = (peer) =>
    db.prepare('SELECT COUNT(*) AS n FROM (SELECT tbl, pk FROM sync_rows WHERE rev > ? AND src IS NOT ? UNION SELECT tbl, pk FROM sync_pending)').get(acked(peer), peer).n;

  return {
    enable,
    start,
    enabled,
    ownId,
    changesFor,
    apply,
    acked,
    setAcked,
    waiting,
    state,
    setState,
    get site() {
      return enabled() ? state('site') : null;
    },
  };
}
