// Backup export / import (Settings → Data). Run from server/: npm run test:backup
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const src = process.argv[2] || new URL('../src', import.meta.url).pathname;
const imp = (f) => import(pathToFileURL(path.join(src, f)).href);
const { db, DATA_DIR } = await imp('db.js');
const backup = await imp('backup.js');
const { setHost } = await imp('host.js');
const Database = (await import('better-sqlite3')).default;

let restarts = 0;
setHost({ restart: () => restarts++ }); // never exit the test process

const routes = {};
const app = new Proxy(
  { addContentTypeParser: () => {} },
  { get: (t, m) => t[m] || ((url, fn) => (routes[`${m.toUpperCase()} ${url}`] = fn)) }
);
await (await imp('routes/backup.js')).default(app);
function reply() {
  const r = { code: 200, headers: {}, body: undefined };
  r.header = (k, v) => ((r.headers[k] = v), r);
  r.send = (x) => ((r.body = x), r);
  const proxy = { ...r, code: (c) => ((r.code = c), proxy), header: (k, v) => (r.header(k, v), proxy), send: (x) => (r.send(x), proxy) };
  proxy.state = r;
  return proxy;
}

let passed = 0;
async function t(name, fn) {
  try {
    await fn();
    passed++;
    console.log(`  ✓ ${name}`);
  } catch (e) {
    console.log(`  ✗ ${name}\n    ${e.stack.split('\n').slice(0, 3).join('\n    ')}`);
    process.exitCode = 1;
  }
}
const tmpDir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'daydeck-bk-'));

console.log('backup');
db.prepare("INSERT INTO tasks (title) VALUES ('keep me')").run();
db.prepare("INSERT INTO settings (key, value) VALUES ('marker', 'original')").run();

await t('export: a consistent snapshot with the latest writes, as a download', async () => {
  const rep = reply();
  await routes['GET /api/backup']({}, rep);
  const st = rep.state;
  assert.match(st.headers['Content-Disposition'], /attachment; filename="daydeck-\d{4}-\d{2}-\d{2}\.db"/);
  const chunks = [];
  for await (const c of st.body) chunks.push(c);
  const buf = Buffer.concat(chunks);
  assert.equal(buf.length, st.headers['Content-Length']);
  const f = path.join(tmpDir(), 'x.db');
  fs.writeFileSync(f, buf);
  assert.equal(backup.checkDbFile(f), null);
  const copy = new Database(f, { readonly: true });
  assert.equal(copy.prepare("SELECT title FROM tasks WHERE title = 'keep me'").get().title, 'keep me');
  copy.close();
});
await t('import rejects junk, a foreign SQLite DB and a damaged file', async () => {
  const post = async (body) => {
    const rep = reply();
    await routes['POST /api/backup']({ body }, rep);
    return rep;
  };
  const junk = await post(Buffer.alloc(4096, 7));
  assert.equal(junk.state.code, 400);
  assert.match(junk.state.body.error, /not an SQLite/);
  const foreign = path.join(tmpDir(), 'other.db');
  const o = new Database(foreign);
  o.exec('CREATE TABLE photos (id INTEGER PRIMARY KEY, path TEXT)');
  o.close();
  const r2 = await post(fs.readFileSync(foreign));
  assert.equal(r2.state.code, 400);
  assert.match(r2.state.body.error, /not a Daydeck backup/);
  const good = fs.readFileSync(backup.snapshot(db));
  const broken = Buffer.from(good);
  broken.fill(0xab, 4096 * 2, 4096 * 6); // garbage over a few b-tree pages
  const r3 = await post(broken);
  assert.equal(r3.state.code, 400);
  assert.ok(!fs.existsSync(backup.pendingPath(DATA_DIR)), 'nothing staged');
  assert.equal(restarts, 0);
});
await t('import of a valid backup is staged and triggers a restart', async () => {
  const good = fs.readFileSync(backup.snapshot(db));
  const rep = reply();
  const out = await routes['POST /api/backup']({ body: good }, rep);
  assert.deepEqual(out, { ok: true, restarting: true });
  assert.ok(fs.existsSync(backup.pendingPath(DATA_DIR)));
  await new Promise((res) => setTimeout(res, 400));
  assert.equal(restarts, 1);
  fs.rmSync(backup.pendingPath(DATA_DIR));
});
await t('startup swap: import replaces app.db, the old DB (+WAL) is kept', async () => {
  const dir = tmpDir();
  const cur = new Database(path.join(dir, 'app.db'));
  cur.exec("CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT); INSERT INTO settings VALUES ('marker','current')");
  cur.close();
  fs.writeFileSync(path.join(dir, 'app.db-wal'), 'wal');
  fs.copyFileSync(backup.snapshot(db), backup.pendingPath(dir));
  const kept = backup.applyPendingImport(dir);
  assert.ok(kept && fs.existsSync(kept) && fs.existsSync(kept + '-wal'));
  assert.ok(!fs.existsSync(path.join(dir, 'app.db-wal')));
  assert.ok(!fs.existsSync(backup.pendingPath(dir)));
  const now = new Database(path.join(dir, 'app.db'), { readonly: true });
  assert.equal(now.prepare("SELECT value FROM settings WHERE key = 'marker'").get().value, 'original');
  now.close();
  assert.equal(backup.applyPendingImport(dir), null, 'nothing pending → no-op');
});
await t('an older-schema backup is upgraded by the migrations on start', async () => {
  const dir = tmpDir();
  const old = path.join(dir, 'old.db');
  const o = new Database(old);
  o.exec(`CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    CREATE TABLE tasks (id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT NOT NULL, notes TEXT NOT NULL DEFAULT '', due TEXT,
      priority INTEGER NOT NULL DEFAULT 0, done INTEGER NOT NULL DEFAULT 0, completed_at TEXT, created_at TEXT NOT NULL DEFAULT '');
    CREATE TABLE routines (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL);
    CREATE TABLE notes (id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT NOT NULL);
    INSERT INTO tasks (title) VALUES ('from 2025');`);
  o.close();
  fs.copyFileSync(old, backup.pendingPath(dir));
  const child = spawnSync(process.execPath, ['--no-warnings', '--input-type=module', '-e',
    `const { db } = await import(${JSON.stringify(pathToFileURL(path.join(src, 'db.js')).href)});
     const cols = db.prepare("SELECT name FROM pragma_table_info('tasks')").all().map((r) => r.name);
     console.log(JSON.stringify({ title: db.prepare('SELECT title FROM tasks').get().title, cols }));`], { env: { ...process.env, DATA_DIR: dir }, encoding: 'utf8' });
  assert.equal(child.status, 0, child.stderr);
  const out = JSON.parse(child.stdout.trim().split('\n').pop());
  assert.equal(out.title, 'from 2025');
  for (const c of ['repeat', 'kind', 'source', 'course_id']) assert.ok(out.cols.includes(c), `migrated column ${c}`);
});

console.log(`\n${passed} passed${process.exitCode ? ', some FAILED' : ''}`);
