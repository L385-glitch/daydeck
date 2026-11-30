// Quests groundwork (ROADMAP.md, Phase 4, PR 1): the migration is additive,
// idempotent, upgrades an older database without touching its data, and the
// new tables behave as the later PRs expect (snapshots survive deletes, at most
// one running timer).
// Run from server/: npm run test:quests  (uses a throwaway DATA_DIR)
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import Database from 'better-sqlite3';

const src = process.argv[2] || new URL('../src', import.meta.url).pathname;
const DATA_DIR = process.env.DATA_DIR;
assert.ok(DATA_DIR, 'DATA_DIR must be set (a throwaway directory)');
const dbFile = path.join(DATA_DIR, 'app.db');

// Open db.js (which runs every migration) in a fresh process, like a server start.
function boot() {
  const url = pathToFileURL(path.join(src, 'db.js')).href;
  execFileSync(process.execPath, ['--input-type=module', '-e', `await import(${JSON.stringify(url)})`], {
    env: { ...process.env, DATA_DIR },
    stdio: ['ignore', 'ignore', 'inherit'],
  });
}
const open = () => new Database(dbFile);
const schema = (d) =>
  d.prepare("SELECT type, name, sql FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' ORDER BY type, name").all();
const cols = (d, t) => d.prepare(`PRAGMA table_info(${t})`).all().map((c) => c.name);

let passed = 0;
function t(name, fn) {
  try {
    fn();
    passed++;
    console.log(`  ✓ ${name}`);
  } catch (e) {
    console.log(`  ✗ ${name}\n    ${e.stack.split('\n').slice(0, 3).join('\n    ')}`);
    process.exitCode = 1;
  }
}

// An "old install": the original tasks table with a task in it, before any of
// the later columns existed.
fs.mkdirSync(DATA_DIR, { recursive: true });
{
  const d = open();
  d.exec(`CREATE TABLE tasks (
    id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT NOT NULL, notes TEXT NOT NULL DEFAULT '',
    due TEXT, priority INTEGER NOT NULL DEFAULT 0, done INTEGER NOT NULL DEFAULT 0,
    completed_at TEXT, created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
  )`);
  d.prepare("INSERT INTO tasks (title, notes, due, priority) VALUES ('Old task', 'keep me', '2026-11-30', 2)").run();
  d.close();
}

boot();
const first = (() => {
  const d = open();
  const s = schema(d);
  d.close();
  return s;
})();

t('old database upgrades: quests and time_entries exist', () => {
  const names = first.filter((r) => r.type === 'table').map((r) => r.name);
  assert.ok(names.includes('quests'));
  assert.ok(names.includes('time_entries'));
});

t('tasks gain quest_id and sort_order; existing task is unchanged', () => {
  const d = open();
  assert.ok(cols(d, 'tasks').includes('quest_id'));
  assert.ok(cols(d, 'tasks').includes('sort_order'));
  const row = d.prepare('SELECT * FROM tasks WHERE id = 1').get();
  assert.equal(row.title, 'Old task');
  assert.equal(row.notes, 'keep me');
  assert.equal(row.due, '2026-11-30');
  assert.equal(row.priority, 2);
  assert.equal(row.quest_id, null);
  assert.equal(row.sort_order, 0);
  d.close();
});

t('migration is idempotent (second start changes nothing)', () => {
  boot();
  const d = open();
  assert.deepEqual(schema(d), first);
  assert.equal(d.prepare('SELECT COUNT(*) AS n FROM tasks').get().n, 1);
  d.close();
});

t('deleting a quest unlinks its tasks and keeps its time', () => {
  const d = open();
  d.pragma('foreign_keys = ON');
  const q = d.prepare("INSERT INTO quests (title) VALUES ('Thesis')").run().lastInsertRowid;
  d.prepare('UPDATE tasks SET quest_id = ? WHERE id = 1').run(q);
  d.prepare(
    "INSERT INTO time_entries (task_id, quest_id, title, started_at, ended_at) VALUES (1, ?, 'Old task', '2026-11-30T08:00:00Z', '2026-11-30T09:00:00Z')"
  ).run(q);
  d.prepare('DELETE FROM quests WHERE id = ?').run(q);
  assert.equal(d.prepare('SELECT quest_id FROM tasks WHERE id = 1').get().quest_id, null);
  const e = d.prepare('SELECT * FROM time_entries').get();
  assert.equal(e.quest_id, null);
  assert.equal(e.task_id, 1);
  d.close();
});

t('deleting a task keeps its time entries (with their title)', () => {
  const d = open();
  d.pragma('foreign_keys = ON');
  const id = d.prepare("INSERT INTO tasks (title) VALUES ('Temp')").run().lastInsertRowid;
  d.prepare(
    "INSERT INTO time_entries (task_id, title, started_at, ended_at, source) VALUES (?, 'Temp', '2026-11-30T10:00:00Z', '2026-11-30T10:30:00Z', 'manual')"
  ).run(id);
  d.prepare('DELETE FROM tasks WHERE id = ?').run(id);
  const e = d.prepare("SELECT * FROM time_entries WHERE title = 'Temp'").get();
  assert.ok(e, 'entry kept');
  assert.equal(e.task_id, null);
  assert.equal(e.source, 'manual');
  d.close();
});

t('at most one running timer; any number of finished entries', () => {
  const d = open();
  const ins = d.prepare('INSERT INTO time_entries (title, started_at, ended_at) VALUES (?, ?, ?)');
  ins.run('a', '2026-11-30T11:00:00Z', null);
  assert.throws(() => ins.run('b', '2026-11-30T11:05:00Z', null), /UNIQUE/);
  ins.run('c', '2026-11-30T12:00:00Z', '2026-11-30T12:10:00Z');
  ins.run('d', '2026-11-30T13:00:00Z', '2026-11-30T13:10:00Z');
  d.prepare("UPDATE time_entries SET ended_at = '2026-11-30T11:30:00Z' WHERE title = 'a'").run();
  ins.run('e', '2026-11-30T14:00:00Z', null); // allowed again once the first one stopped
  assert.equal(d.prepare('SELECT COUNT(*) AS n FROM time_entries WHERE ended_at IS NULL').get().n, 1);
  d.close();
});

const { MODULES } = await import(pathToFileURL(path.join(src, 'modules/index.js')).href);
t('the Quests module is registered as opt-in (never switched on by an update)', () => {
  const q = MODULES.find((m) => m.id === 'quests');
  assert.ok(q, 'registered');
  assert.equal(q.core, false);
  assert.equal(q.optIn, true);
});

console.log(`\n${passed} passed${process.exitCode ? ', some failed' : ''}`);
