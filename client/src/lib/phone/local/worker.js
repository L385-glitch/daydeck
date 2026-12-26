// The phone's own Daydeck: the server's code (server/src, unchanged) with its
// own database in the app's private storage. Runs beside the page, so a long
// query doesn't make it stutter. ../link.js talks to it.
import init from '@sqlite.org/sqlite-wasm';
import { makeApp } from './app.js';
import { useSqlite } from './sqlite.js';

// The settings are in vite.config.js.
globalThis.process = { env: {}, versions: {}, platform: 'phone', exit() {}, on() {} };

// Only used where the phone can't do anything anyway (backups, ntfy).
globalThis.Buffer = { from: () => new Uint8Array(0), alloc: (n) => new Uint8Array(n), isBuffer: () => false };

const FILE = '/app.db';
let pool = null;
let daydeck = null; // once there's a database: { request, sync, … }

/** Only one page at a time can have the files. A page that's just closing lets go in a moment. */
async function openStorage(sqlite) {
  for (let i = 0; ; i++) {
    try {
      return await sqlite.installOpfsSAHPoolVfs({ name: 'daydeck', forceReinitIfPreviouslyFailed: true });
    } catch (e) {
      if (i >= 12) throw e;
      await new Promise((r) => setTimeout(r, 250));
    }
  }
}

/** Nobody else uses the file, so SQLite needn't look for other's changes before every query (many times faster here). */
function openDatabase() {
  const db = new pool.OpfsSAHPoolDb(FILE);
  db.exec('PRAGMA locking_mode = EXCLUSIVE; PRAGMA journal_mode = TRUNCATE; PRAGMA cache_size = -16000;');
  return db;
}

async function startDaydeck() {
  const { default: registerRoutes } = await import('../../../../../server/src/routes/index.js');
  const [{ sync }, { applyEvents }, { noteChange }, { bumpCalendarVersion }, { DATA, NEEDS }] = await Promise.all([
    import('../../../../../server/src/sync/index.js'),
    import('../../../../../server/src/sync/events.js'),
    import('../../../../../server/src/changes.js'),
    import('../../../../../server/src/db.js'),
    import('../../../../../server/src/sync/tables.js'),
  ]);
  // The database came from the computer: from here on, changes are noted under
  // the phone's own name.
  if (!sync.start()) throw new Error('not a copy for a phone');
  const { app, request } = makeApp();
  await registerRoutes(app);
  daydeck = { request, sync, applyEvents, noteChange, bumpCalendarVersion, DATA, NEEDS };
}

const computer = () => daydeck.sync.state('computer');
const calls = {
  /** First of all. Which copy is here? `fresh`: a new one is about to come, leave the old one closed. */
  async start({ fresh }) {
    const sqlite = await init();
    pool = await openStorage(sqlite);
    useSqlite(sqlite, openDatabase);
    if (!fresh && pool.getFileNames().includes(FILE)) await startDaydeck();
    return daydeck
      ? { copy: daydeck.sync.state('copy id'), site: daydeck.sync.site, data: daydeck.DATA, needs: daydeck.NEEDS, events: JSON.parse(daydeck.sync.state('events') || '{}') }
      : { copy: null };
  },
  async request(r) {
    const { status, body } = await daydeck.request(r);
    return { status, body: status === 204 || body === undefined ? null : JSON.stringify(body) };
  },
  /** A new copy from the computer (compressed). The worker is started again afterwards. */
  async load({ bytes, copy }) {
    const plain = new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
    await pool.wipeFiles(); // also what an interrupted write left: it doesn't belong to the new file
    await pool.importDb(FILE, plain);
    const db = new pool.OpfsSAHPoolDb(FILE);
    db.exec({ sql: "INSERT INTO sync_state (k, v) VALUES ('copy id', ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v", bind: [copy] });
    db.close();
    return true;
  },
  /** What the computer doesn't have yet. */
  changes() {
    const { sync } = daydeck;
    const m = sync.changesFor(computer(), sync.acked(computer()));
    if (!m.rows.length) sync.setAcked(computer(), m.upTo);
    return m;
  },
  /** For the mailbox: the same, how far the computer's changes are here (`got`), and whether it knows that. */
  letter() {
    const { sync } = daydeck;
    const m = calls.changes();
    return { ...m, got: Number(sync.state('got') || 0), told: Number(sync.state('told') || 0), eventsTold: sync.state('events told') };
  },
  told({ got, events }) {
    const { sync } = daydeck;
    sync.setState('told', got);
    if (events !== undefined) sync.setState('events told', events);
  },
  acked: ({ upTo }) => void daydeck.sync.setAcked(computer(), upTo),
  waiting: () => daydeck.sync.waiting(computer()),
  apply({ rows, upTo }) {
    const { sync } = daydeck;
    const news = sync.apply(computer(), rows);
    if (upTo > Number(sync.state('got') || 0)) sync.setState('got', upTo);
    if (rows.some((r) => r.t === 'calendars')) daydeck.bumpCalendarVersion();
    if (news) daydeck.noteChange();
    return news;
  },
  events(m) {
    daydeck.applyEvents(m);
    daydeck.sync.setState('events', JSON.stringify(m.all));
    daydeck.bumpCalendarVersion();
    daydeck.noteChange();
  },
  /** Everything goes (the phone was disconnected). */
  async clear() {
    await pool?.wipeFiles();
  },
};

// One after the other: a request never sees half of a merge.
let queue = Promise.resolve();
onmessage = ({ data: { id, call, arg } }) => {
  queue = queue.then(async () => {
    try {
      postMessage({ id, result: await calls[call](arg) });
    } catch (e) {
      postMessage({ id, error: e?.message || String(e) });
    }
  });
};
