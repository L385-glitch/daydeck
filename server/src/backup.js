// Backup of the whole database (Settings → Data).
//
// Export: VACUUM INTO writes a consistent, compact snapshot (the DB runs in WAL
// mode, so copying app.db alone could miss recent writes).
// Import: the uploaded file is validated, then parked as app.db.pending and
// swapped in at the next start (applyPendingImport, called by db.js before the
// DB is opened), so nothing — pollers, CalDAV sync, notifications — is writing
// while the file changes. The current DB is kept as app.db.before-import-<time>.
import Database from 'better-sqlite3';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const SQLITE_HEADER = Buffer.from('SQLite format 3\0', 'latin1');
// Tables every Daydeck DB has had from the start.
const REQUIRED_TABLES = ['settings', 'tasks', 'routines', 'notes'];

export const pendingPath = (dataDir) => path.join(dataDir, 'app.db.pending');

/** Write a consistent snapshot of `db` to a temp file; returns its path. */
export function snapshot(db) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'daydeck-backup-'));
  const file = path.join(dir, 'app.db');
  db.prepare('VACUUM INTO ?').run(file);
  return file;
}

/** Is `file` a healthy Daydeck database? Returns null if yes, else the reason. */
export function checkDbFile(file) {
  let fd;
  try {
    fd = fs.openSync(file, 'r');
    const head = Buffer.alloc(16);
    fs.readSync(fd, head, 0, 16, 0);
    if (!head.equals(SQLITE_HEADER)) return 'This is not an SQLite database file.';
  } catch (e) {
    return `Could not read the file: ${e.message}`;
  } finally {
    if (fd !== undefined) fs.closeSync(fd);
  }
  let probe;
  try {
    probe = new Database(file, { readonly: true, fileMustExist: true });
    const ok = probe.prepare('PRAGMA integrity_check').get();
    if (Object.values(ok || {})[0] !== 'ok') return 'The database file is damaged (integrity check failed).';
    const tables = new Set(probe.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all().map((r) => r.name));
    const missing = REQUIRED_TABLES.filter((t) => !tables.has(t));
    if (missing.length) return 'This is not a Daydeck backup (tables missing: ' + missing.join(', ') + ').';
    return null;
  } catch (e) {
    return `Could not open the database: ${e.message}`;
  } finally {
    probe?.close();
  }
}

/** Validate an uploaded backup and park it for the next start. */
export function stageImport(dataDir, buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 512) return { error: 'This is not an SQLite database file.' };
  const tmp = `${pendingPath(dataDir)}.upload`;
  fs.writeFileSync(tmp, buffer);
  const problem = checkDbFile(tmp);
  if (problem) {
    fs.rmSync(tmp, { force: true });
    return { error: problem };
  }
  fs.renameSync(tmp, pendingPath(dataDir));
  return { ok: true };
}

/**
 * At startup, before app.db is opened: if an import is pending, keep the
 * current DB (+ its WAL/SHM, which may hold its latest writes) as
 * app.db.before-import-<time>, then move the import into place. A pending
 * file that fails the check is set aside as app.db.rejected-<time>.
 */
export function applyPendingImport(dataDir) {
  const pending = pendingPath(dataDir);
  if (!fs.existsSync(pending)) return null;
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const problem = checkDbFile(pending);
  if (problem) {
    fs.renameSync(pending, path.join(dataDir, `app.db.rejected-${stamp}`));
    console.error(`[backup] pending import rejected: ${problem}`);
    return null;
  }
  const current = path.join(dataDir, 'app.db');
  const keep = path.join(dataDir, `app.db.before-import-${stamp}`);
  for (const suffix of ['', '-wal', '-shm']) {
    if (fs.existsSync(current + suffix)) fs.renameSync(current + suffix, keep + suffix);
  }
  fs.renameSync(pending, current);
  console.log(`[backup] imported backup; previous database kept as ${path.basename(keep)}`);
  return keep;
}
