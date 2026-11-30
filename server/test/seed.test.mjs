// The mock-data seed (scripts/seed-quests.mjs) fills an empty test database and
// refuses to touch one that already has data or no DATA_DIR at all.
// Run from server/: npm run test:quests
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';
import { t, summary } from './harness.mjs';

const script = new URL('../scripts/seed-quests.mjs', import.meta.url).pathname;
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dd-seed-'));
const run = (env) => spawnSync(process.execPath, [script], { env: { ...process.env, DATA_DIR: '', ...env }, encoding: 'utf8' });

await t('without DATA_DIR it refuses', () => {
  const r = run({});
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /DATA_DIR/);
});
await t('fills an empty database and switches Quests on', () => {
  const r = run({ DATA_DIR: dir });
  assert.equal(r.status, 0, r.stderr);
  const db = new Database(path.join(dir, 'app.db'), { readonly: true });
  assert.ok(db.prepare("SELECT COUNT(*) AS n FROM quests WHERE status = 'active'").get().n >= 4);
  assert.ok(db.prepare('SELECT COUNT(*) AS n FROM tasks WHERE quest_id IS NOT NULL').get().n >= 10);
  assert.ok(db.prepare('SELECT COUNT(*) AS n FROM time_entries').get().n >= 20);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM time_entries WHERE ended_at IS NULL').get().n, 0, 'no running timer');
  assert.ok(JSON.parse(db.prepare("SELECT value FROM settings WHERE key = 'enabled_modules'").get().value).includes('quests'));
  db.close();
});
await t('refuses a database that already has tasks', () => {
  const r = run({ DATA_DIR: dir });
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /already has/);
});

summary();
