// better-sqlite3's interface, as far as the server uses it, on top of SQLite
// compiled for the browser. vite.config.js puts this in its place, so
// server/src runs on the phone unchanged.
let sqlite = null;
let openFile = null;
/** worker.js: the SQLite module, and how to open the database file. */
export function useSqlite(module, open) {
  sqlite = module;
  openFile = open;
}

const KEEP = 300; // prepared statements kept ready

export default class Database {
  constructor() {
    this.db = openFile();
    this.ready = new Map();
    this.depth = 0;
  }

  /** Run a statement; `each` gets every row and may return false to stop. */
  query(sql, args, each) {
    let st = this.ready.get(sql);
    if (st) this.ready.delete(sql); // in use: a query inside a query makes its own
    else st = this.db.prepare(sql);
    try {
      if (st.parameterCount) this.bind(st, args);
      while (st.step()) if (each?.(st) === false) break;
    } catch (e) {
      st.finalize();
      throw e;
    }
    st.reset(true);
    if (this.ready.has(sql)) return void st.finalize();
    this.ready.set(sql, st);
    if (this.ready.size > KEEP) {
      const [oldest, old] = this.ready.entries().next().value;
      this.ready.delete(oldest);
      old.finalize();
    }
  }
  bind(st, args) {
    const [first] = args;
    if (args.length === 1 && first && typeof first === 'object' && !Array.isArray(first)) {
      // Named: { title } for @title, :title or $title
      const named = {};
      for (let i = 1; i <= st.parameterCount; i++) {
        const name = sqlite.capi.sqlite3_bind_parameter_name(st.pointer, i);
        named[name] = first[name.slice(1)] ?? null;
      }
      st.bind(named);
    } else {
      const values = args.flat();
      if (values.length < st.parameterCount) throw new RangeError('Too few parameter values were provided');
      st.bind(values.map((v) => (v === undefined ? null : v)));
    }
  }

  prepare(sql) {
    return {
      all: (...args) => {
        const rows = [];
        this.query(sql, args, (st) => void rows.push(st.get({})));
        return rows;
      },
      get: (...args) => {
        let row;
        this.query(sql, args, (st) => ((row = st.get({})), false));
        return row;
      },
      run: (...args) => {
        const before = this.db.changes(true);
        this.query(sql, args);
        // Not counting what triggers did, like better-sqlite3.
        return { changes: this.db.changes(true) === before ? 0 : this.db.changes(), lastInsertRowid: Number(sqlite.capi.sqlite3_last_insert_rowid(this.db.pointer)) };
      },
    };
  }
  exec(sql) {
    this.db.exec(sql);
    return this;
  }
  pragma(text) {
    if (/^journal_mode/i.test(text)) return []; // worker.js chose one
    return this.db.exec({ sql: `PRAGMA ${text}`, rowMode: 'object', returnValue: 'resultRows' });
  }
  function(name, options, fn = options) {
    this.db.createFunction(name, (ctx, ...args) => fn(...args), { arity: -1 });
  }
  /** Transactions inside transactions become savepoints. */
  transaction(fn) {
    return (...args) => {
      const inner = this.depth++ ? `inner${this.depth}` : null;
      this.db.exec(inner ? `SAVEPOINT ${inner}` : 'BEGIN');
      try {
        const result = fn(...args);
        this.db.exec(inner ? `RELEASE ${inner}` : 'COMMIT');
        return result;
      } catch (e) {
        this.db.exec(inner ? `ROLLBACK TO ${inner}; RELEASE ${inner}` : 'ROLLBACK');
        throw e;
      } finally {
        this.depth--;
      }
    };
  }
  close() {
    for (const st of this.ready.values()) st.finalize();
    this.ready.clear();
    this.db.close();
  }
}
